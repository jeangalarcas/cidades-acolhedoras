/**
 * SGA — Fila de processamento das imagens TIFF do município (F067: Luiziana nº 149 a 152) · tabelas da migração 2026-12-28_rasters_processamento.sql
 *
 * Uma imagem por vez, mesmo com mais de um servidor no ar: baixa as partes, chama o GDAL em um processo separado (rasterGdal.js), guarda o COG e os tiles e
 * vai gravando etapa e percentual. O processo separado tem prioridade menor e é o primeiro a cair se faltar memória, para a API continuar atendendo.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const db = require('./db');
const A = require('./armazenamento');
const R = require('./rasters');

const ARM = { bucket: R.BUCKET, timeoutMs: 120000 }, TENTATIVAS = 3, PARADO_MS = 30 * 60 * 1000;
/** [começo, fim] de cada etapa no percentual do todo */
const ETAPAS = { baixando: [0, 10], convertendo: [10, 55], tiles: [55, 85], guardando: [85, 100] };
const percentual = (etapa, feito) => { const [a, b] = ETAPAS[etapa]; return Math.min(99, Math.floor(a + (b - a) * feito)); };          // 100 só quando tudo está gravado
const erroClaro = m => Object.assign(new Error(m), { claro: true });
/** as dependências do processamento são opcionais: diz se foram instaladas */
const disponivel = () => { try { require.resolve('gdal-async'); require.resolve('sharp'); return true; } catch (_) { return false; } };
/** espaço em uso, somando todos os municípios: os arquivos enviados e o que foi gerado deles */
const usado = async q => Number((await q(`SELECT COALESCE(sum(r.tamanho + COALESCE(p.cog_bytes + p.tiles_bytes, 0)), 0) AS n FROM ras_arquivos r LEFT JOIN ras_processos p ON p.raster_id = r.id WHERE r.excluido_em IS NULL`)).rows[0].n);

/** a próxima da fila, já marcada como em processamento; nada, se outra está em processamento */
async function pegar() {
  const cli = await db.connect();
  try {
    await cli.query('BEGIN'); await cli.query("SELECT pg_advisory_xact_lock(hashtext('ras_processos'))");
    await cli.query(`UPDATE ras_processos SET estado = CASE WHEN tentativas >= $1 THEN 'falha' ELSE 'fila' END, erro = 'o servidor foi interrompido durante o processamento',
                            terminado_em = CASE WHEN tentativas >= $1 THEN now() END WHERE estado = 'processando' AND batida_em < now() - interval '2 minutes'`, [TENTATIVAS]);
    const { rows } = await cli.query(`UPDATE ras_processos SET estado = 'processando', etapa = 'baixando', percentual = 0, erro = NULL, tentativas = tentativas + 1, iniciado_em = now(), batida_em = now(), terminado_em = NULL
        WHERE NOT EXISTS (SELECT 1 FROM ras_processos WHERE estado = 'processando')
          AND raster_id = (SELECT p.raster_id FROM ras_processos p WHERE p.estado = 'fila' ORDER BY p.aprovado_em, p.raster_id LIMIT 1) RETURNING raster_id, tentativas`);
    await cli.query('COMMIT'); return rows[0] || null;
  } catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}

/** apaga o que uma tentativa anterior gerou */
async function limparProdutos(q, id) {
  const cs = (await q('SELECT caminho FROM ras_produtos WHERE raster_id = $1', [id])).rows.map(r => r.caminho);
  for (let i = 0; i < cs.length; i += 1000) await A.remover(cs.slice(i, i + 1000), ARM);
  await q('DELETE FROM ras_produtos WHERE raster_id = $1', [id]); await q('DELETE FROM ras_tiles WHERE raster_id = $1', [id]);
}

/** roda o GDAL e devolve o resumo; elevacao: o arquivo é um modelo de elevação (F068). aviso(etapa, feito) a cada passo; quando ele devolve false, o trabalho já não é deste servidor e o processo é encerrado */
function gdal(arquivo, pasta, elevacao, aviso) {
  return new Promise((ok, erro) => {
    const p = spawn(process.execPath, [path.join(__dirname, 'rasterGdal.js'), arquivo, pasta, ...(elevacao ? ['elevacao'] : [])], { env: { PATH: process.env.PATH, TMPDIR: pasta }, stdio: ['ignore', 'pipe', 'ignore'] });
    try { os.setPriority(p.pid, 10); fs.writeFileSync('/proc/' + p.pid + '/oom_score_adj', '1000'); } catch (_) {}
    let fim = null, falha = null, relogio;
    const vigiar = () => { clearTimeout(relogio); relogio = setTimeout(() => { falha = 'o processamento parou de responder'; p.kill('SIGKILL'); }, PARADO_MS); }; vigiar();
    readline.createInterface({ input: p.stdout }).on('line', l => {
      vigiar(); let o; try { o = JSON.parse(l); } catch (_) { return; }          // alguma biblioteca escreveu na saída: não é aviso nosso
      if (o.fim) fim = o.fim; else if (o.erro) falha = o.erro; else if (aviso(o.etapa, o.feito) === false) p.kill('SIGKILL');
    });
    p.on('error', e => { falha = e.message; });
    p.on('close', cod => { clearTimeout(relogio); if (cod === 0 && fim) ok(fim); else erro(erroClaro(falha || 'o processamento foi interrompido; o servidor pode ter ficado sem memória para esta imagem')); });
  });
}

async function fazer({ raster_id: id, tentativas }) {
  const q = db.query.bind(db); let meu = true, ult = -1, vez = Promise.resolve();
  /** grava só enquanto o trabalho é deste servidor: se ele demorou a dar sinal, outro pode ter assumido */
  const gravar = async (campos, ...v) => { const r = await q('UPDATE ras_processos SET batida_em = now()' + campos + " WHERE raster_id = $1 AND tentativas = $2 AND estado = 'processando'", [id, tentativas, ...v]); if (!r.rowCount) meu = false; };
  const sinal = setInterval(() => gravar('').catch(() => {}), 20000);
  const aviso = (etapa, feito) => { const n = percentual(etapa, feito); if (n !== ult) { ult = n; vez = vez.then(() => gravar(', etapa = $3, percentual = $4', etapa, n)).catch(() => {}); } return meu; };
  const conferir = () => { if (!meu) throw erroClaro('outro servidor assumiu este processamento'); };
  // o que um servidor interrompido deixou no disco sai antes: aqui só há um processamento por vez
  for (const d of await fs.promises.readdir(os.tmpdir())) if (/^sga-raster-/.test(d)) await fs.promises.rm(path.join(os.tmpdir(), d), { recursive: true, force: true });
  const pasta = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sga-raster-'));
  try {
    await limparProdutos(q, id);
    const { rows: [arq] } = await q('SELECT cod_ibge, EXISTS (SELECT 1 FROM ras_elevacao WHERE raster_id = $1) AS elevacao FROM ras_arquivos WHERE id = $1 AND excluido_em IS NULL', [id]); if (!arq) throw erroClaro('a imagem foi excluída');
    const { rows: partes } = await q('SELECT caminho FROM ras_partes WHERE raster_id = $1 ORDER BY n', [id]), entrada = path.join(pasta, 'entrada.tif');
    for (const [i, p] of partes.entries()) { await fs.promises.appendFile(entrada, await A.baixar(p.caminho, ARM)); aviso('baixando', (i + 1) / partes.length); conferir(); }
    const r = await gdal(entrada, pasta, arq.elevacao, aviso); conferir(); await fs.promises.rm(entrada);

    // guardar: o COG em partes de 8 MB, como o original, e os pacotes de tiles inteiros
    const cog = path.join(pasta, 'cog.tif'), cogBytes = fs.statSync(cog).size, pacotes = Array.from({ length: r.pacotes }, (_, i) => path.join(pasta, 'tiles-' + (i + 1) + '.bin')), tilesBytes = pacotes.reduce((s, f) => s + fs.statSync(f).size, 0);
    const livre = R.limite() - (await usado(q)), mb = n => Math.ceil(n / R.MB).toLocaleString('pt-BR') + ' MB';
    if (cogBytes + tilesBytes > livre) throw erroClaro('não cabe: o resultado tem ' + mb(cogBytes + tilesBytes) + ' e restam ' + mb(Math.max(0, livre)) + ' dos ' + mb(R.limite()) + ' reservados para imagens');
    aviso('guardando', 0); const total = Math.ceil(cogBytes / R.PARTE) + pacotes.length; let feitos = 0;
    const guardar = async (tipo, n, b) => {
      const caminho = arq.cod_ibge + '/' + id + '/' + tipo + '-' + n + '-' + crypto.randomUUID();
      await q('INSERT INTO ras_produtos (raster_id, tipo, n, caminho, bytes) VALUES ($1, $2, $3, $4, $5)', [id, tipo, n, caminho, b.length]);          // antes do envio: se cair no meio, a próxima tentativa sabe o que apagar
      await A.enviar(caminho, b, 'application/octet-stream', ARM); aviso('guardando', ++feitos / total); conferir();
    };
    const fd = await fs.promises.open(cog);
    try { for (let n = 0; n * R.PARTE < cogBytes; n++) { const b = Buffer.alloc(Math.min(R.PARTE, cogBytes - n * R.PARTE)); await fd.read(b, 0, b.length, n * R.PARTE); await guardar('cog', n + 1, b); } } finally { await fd.close(); }
    for (const [i, f] of pacotes.entries()) await guardar('tiles', i + 1, await fs.promises.readFile(f));
    const indice = JSON.parse(await fs.promises.readFile(path.join(pasta, 'indice.json'), 'utf8'));
    for (let i = 0; i < indice.length; i += 5000) {
      const col = k => indice.slice(i, i + 5000).map(t => t[k]);
      await q('INSERT INTO ras_tiles (raster_id, z, x, y, pacote, pos, tam) SELECT $1, * FROM unnest($2::int[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[])', [id, ...[0, 1, 2, 3, 4, 5].map(col)]);
    }
    if (arq.elevacao) await q('UPDATE ras_elevacao SET minimo = $2, maximo = $3, epsg = $4 WHERE raster_id = $1', [id, r.minimo, r.maximo, r.epsg]);
    await gravar(", estado = 'concluido', etapa = NULL, percentual = 100, terminado_em = now(), oeste = $3, sul = $4, leste = $5, norte = $6, zoom_max = $7, tiles = $8, cog_bytes = $9, tiles_bytes = $10", ...r.limites, r.zoom_max, r.tiles, cogBytes, tilesBytes);
  } catch (e) {
    if (!e.claro) console.error('[rasters] processamento da imagem ' + id + ': ' + e.message);
    await gravar(", estado = 'falha', erro = $3, terminado_em = now()", e.claro || e.status ? e.message : 'falha no servidor ao processar a imagem');
    if (meu) await limparProdutos(q, id).catch(() => {});          // o que sobrar é apagado na próxima tentativa ou na exclusão; se outro servidor assumiu, os produtos já são dele
  } finally { clearInterval(sinal); await fs.promises.rm(pasta, { recursive: true, force: true }); }
}

let rodando = false;
/** processa a fila até acabar; chamado na aprovação e a cada minuto (index.js), para retomar o que um servidor interrompido deixou */
async function seguir() {
  if (rodando || !disponivel()) return;
  rodando = true;
  try { for (let p; (p = await pegar());) await fazer(p); }
  catch (e) { if (e.code !== '42P01') console.error('[rasters] fila de processamento: ' + e.message); }          // 42P01: a migração ainda não foi aplicada
  finally { rodando = false; }
}

module.exports = { ETAPAS, percentual, disponivel, usado, limparProdutos, seguir };

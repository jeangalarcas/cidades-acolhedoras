/**
 * SGA — Imagens TIFF georreferenciadas do município: envio em partes (F066: Luiziana nº 145 a 148) e processamento (F067: nº 149 a 152) · regras em
 * server/rasters.js, fila em server/rasterProcesso.js · tabelas ras_* e bucket privado "rasters" das migrações 2026-12-28_rasters.sql e
 * 2026-12-28_rasters_processamento.sql (sem elas, 503). Só o administrador, como nas camadas base; os tiles, quem tem o endereço.
 *
 * /api/rasters:
 *   GET    /:ibge                          os arquivos do município, com quantas partes chegaram, a situação do processamento e o espaço
 *   POST   /:ibge/verificar                { tamanho, partes } → { raster, cabe }: o arquivo, se já foi enviado (inteiro ou em parte), e se ele cabe
 *   POST   /:ibge                          { nome, tamanho, partes, info } → começa o envio (201) ou devolve o que ficou pela metade (200); já enviado: 409
 *   GET    /:ibge/raster/:id/partes        { enviadas, faltam }: os números das partes
 *   PUT    /:ibge/raster/:id/parte/:n      a parte, em application/octet-stream; repetir uma parte que já chegou não muda nada
 *   DELETE /:ibge/raster/:id               { motivo } — apaga as partes guardadas e o que foi gerado; o registro fica, como excluído
 *   POST   /:ibge/raster/:id/processar     aprova o processamento (ou pede de novo, depois de uma falha): a imagem entra na fila
 *                                          com { elevacao: { tipo, fonte, datum_vertical } }, o arquivo é um modelo de elevação (F068: nº 153 e 154)
 *   PUT    /:ibge/raster/:id/elevacao      { tipo, fonte, datum_vertical, publicado } — publicado: os usuários do município veem o modelo
 *   GET    /:ibge/raster/:id/cog           o COG gerado, inteiro
 *   GET    /tile/:chave/:z/:x/:y.webp      um tile (256 × 256, também em .png e .jpg, para outros programas), sem login: o mapa pede a imagem direto, e a chave do endereço só aparece para quem entra no município.
 *                                          Dos modelos de elevação, só os publicados e só .png, em Terrain-RGB
 *   GET    /cog/:chave.tif                 o COG de um modelo de elevação publicado, inteiro ou em faixas (Range), sem login, como nos tiles: a leitura das cotas
 */
const express = require('express');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const A = require('../armazenamento');
const R = require('../rasters');
const P = require('../rasterProcesso');
const { conferirMotivo } = require('../camadasVetoriais');

const { erroHttp } = R, ARM = { bucket: R.BUCKET, timeoutMs: 120000 };
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const numero = v => (/^[1-9]\d{0,8}$/.test(v) ? Number(v) : 0);
function falha(res, e) {
  if (e && e.status === 503 && /local dos anexos/.test(e.message)) return res.status(503).json({ erro: 'o local das imagens ainda não foi criado neste ambiente; nada foi gravado' });
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados));
  if (e && e.code === '42P01' && /"ras_/.test(e.message)) return res.status(503).json({ erro: 'o envio de imagens ainda não foi habilitado neste ambiente', habilitado: false });
  console.error('[rasters]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar as imagens do município' });
}
const rota = fn => async (req, res) => {
  if (!/^\d{7}$/.test(req.params.ibge)) return res.status(400).json({ erro: 'código IBGE inválido' });
  try { await fn(req, res, Number(req.params.ibge), numero(req.params.id)); } catch (e) { falha(res, e); }
};
async function transacao(fn) {
  const cli = await db.connect();
  try { await cli.query('BEGIN'); const r = await fn(cli.query.bind(cli)); await cli.query('COMMIT'); return r; }
  catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}
const LISTA = `SELECT r.id, r.nome, r.tamanho, r.estado, r.largura, r.altura, r.bandas, r.bits, r.epsg, r.criado_por_email, r.criado_em, r.concluido_em,
                      count(p.n)::int AS n_partes, count(p.enviada_em)::int AS enviadas,
                      (SELECT to_jsonb(s) - 'raster_id' FROM ras_processos s WHERE s.raster_id = r.id) AS processo,
                      (SELECT to_jsonb(e) - 'raster_id' FROM ras_elevacao e WHERE e.raster_id = r.id) AS elevacao
                 FROM ras_arquivos r JOIN ras_partes p ON p.raster_id = r.id WHERE r.cod_ibge = $1 AND r.excluido_em IS NULL`;
const saida = r => Object.assign(r, { id: Number(r.id), tamanho: Number(r.tamanho) });
const porImpressao = async (q, ibge, impressao) => { const r = (await q(LISTA + ' AND r.impressao = $2 GROUP BY r.id', [ibge, impressao])).rows[0]; return r ? saida(r) : null; };
const { usado } = P;
/** as partes do arquivo, na ordem; 404 quando ele não é deste município ou foi excluído */
async function partesDe(q, ibge, id) {
  const { rows } = await q(`SELECT p.n, p.sha256, p.caminho, p.enviada_em, r.estado FROM ras_partes p JOIN ras_arquivos r ON r.id = p.raster_id
                             WHERE r.id = $1 AND r.cod_ibge = $2 AND r.excluido_em IS NULL ORDER BY p.n`, [id, ibge]);
  if (!rows.length) throw erroHttp(404, 'arquivo não encontrado');
  return rows;
}
const andamento = (id, ps) => { const de = ok => ps.filter(p => !!p.enviada_em === ok).map(p => p.n), faltam = de(false); return { id, estado: faltam.length ? 'enviando' : 'completo', n_partes: ps.length, enviadas: de(true), faltam }; };

router.get('/:ibge', exigirAdmin, rota(async (req, res, ibge) => {
  const q = db.query.bind(db), { rows } = await q(LISTA + ' GROUP BY r.id ORDER BY r.id DESC', [ibge]);
  res.set('Cache-Control', 'no-store').json({ habilitado: true, processa: P.disponivel(), parte_bytes: R.PARTE, limite_bytes: R.limite(), usado_bytes: await usado(q), itens: rows.map(saida) });
}));

router.post('/:ibge/verificar', exigirAdmin, rota(async (req, res, ibge) => {
  const c = R.conferirConteudo(req.body), q = db.query.bind(db);
  res.json({ raster: await porImpressao(q, ibge, c.impressao), cabe: (await usado(q)) + c.tamanho <= R.limite() });
}));

router.post('/:ibge', exigirAdmin, rota(async (req, res, ibge) => {
  const c = R.conferirConteudo(req.body), d = R.conferirDescricao(req.body);
  const [status, r] = await transacao(async q => {
    await q("SELECT pg_advisory_xact_lock(hashtext('ras_arquivos'))");          // um começo de envio por vez: o mesmo arquivo não entra duas vezes e o espaço não passa do limite
    const ja = await porImpressao(q, ibge, c.impressao);
    if (ja && ja.estado === 'completo') throw erroHttp(409, 'este arquivo já foi enviado: “' + ja.nome + '”', { raster: ja });
    if (ja) return [200, ja];
    const livre = R.limite() - (await usado(q)), mb = n => Math.floor(n / R.MB).toLocaleString('pt-BR') + ' MB';
    if (c.tamanho > livre) throw erroHttp(409, 'não cabe: o arquivo tem ' + mb(c.tamanho) + ' e restam ' + mb(Math.max(0, livre)) + ' dos ' + mb(R.limite()) + ' reservados para imagens');
    const id = (await q(`INSERT INTO ras_arquivos (cod_ibge, nome, tamanho, parte_bytes, impressao, largura, altura, bandas, bits, epsg, criado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [ibge, d.nome, c.tamanho, R.PARTE, c.impressao, d.largura, d.altura, d.bandas, d.bits, d.epsg, quem(req)])).rows[0].id;
    await q(`INSERT INTO ras_partes (raster_id, n, sha256) SELECT $1, n, s FROM unnest($2::text[]) WITH ORDINALITY AS t (s, n)`, [id, c.partes]);
    return [201, await porImpressao(q, ibge, c.impressao)];
  });
  res.status(status).json(r);
}));

router.get('/:ibge/raster/:id/partes', exigirAdmin, rota(async (req, res, ibge, id) => {
  res.set('Cache-Control', 'no-store').json(andamento(id, await partesDe(db.query.bind(db), ibge, id)));
}));

/** o corpo só é lido depois da conferência do login e da parte */
const receber = (req, res) => new Promise((ok, erro) => express.raw({ type: () => true, limit: R.PARTE })(req, res, e => (!e ? ok(req.body) : erro(e.type === 'entity.too.large' ? erroHttp(413, 'a parte passa de 8 MB') : erroHttp(400, 'a parte não chegou inteira; envie de novo')))));
router.put('/:ibge/raster/:id/parte/:n', exigirAdmin, rota(async (req, res, ibge, id) => {
  const n = numero(req.params.n), q0 = db.query.bind(db), ps = await partesDe(q0, ibge, id), p = ps.find(x => x.n === n);
  if (!p) throw erroHttp(404, 'o arquivo não tem a parte ' + req.params.n);
  const corpo = await receber(req, res);
  if (p.enviada_em) return res.json(andamento(id, ps));
  if (!Buffer.isBuffer(corpo) || R.sha256(corpo) !== p.sha256) throw erroHttp(422, 'a parte ' + n + ' chegou diferente do arquivo; envie de novo');
  if (n === 1 && !R.ehTiff(corpo)) throw erroHttp(415, 'o arquivo não é um TIFF');
  const caminho = ibge + '/' + id + '/' + n + '-' + crypto.randomUUID();
  await A.enviar(caminho, corpo, 'application/octet-stream', ARM);
  let depois, minha = false;
  try {
    depois = await transacao(async q => {
      await q('SELECT 1 FROM ras_arquivos WHERE id = $1 FOR UPDATE', [id]);          // uma parte por vez: a última a chegar conclui o arquivo
      const agora = await partesDe(q, ibge, id);          // o arquivo pode ter sido excluído durante o envio
      if (agora[n - 1].enviada_em) return agora;          // a mesma parte chegou por outro pedido
      await q('UPDATE ras_partes SET caminho = $3, enviada_em = now() WHERE raster_id = $1 AND n = $2', [id, n, caminho]);
      agora[n - 1].enviada_em = true; minha = true;
      if (agora.every(x => x.enviada_em)) await q(`UPDATE ras_arquivos SET estado = 'completo', concluido_em = now() WHERE id = $1`, [id]);
      return agora;
    });
  } catch (e) { minha = false; throw e; }
  finally { if (!minha) await A.remover([caminho], ARM).catch(() => console.error('[rasters] parte sem registro ficou no armazenamento: ' + caminho)); }
  res.json(andamento(id, depois));
}));

router.delete('/:ibge/raster/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const motivo = conferirMotivo((req.body || {}).motivo);
  await transacao(async q => {
    await q('SELECT 1 FROM ras_arquivos WHERE id = $1 FOR UPDATE', [id]);
    const cs = (await partesDe(q, ibge, id)).map(p => p.caminho).filter(Boolean), pr = (await q('SELECT estado FROM ras_processos WHERE raster_id = $1 FOR UPDATE', [id])).rows[0];
    if (pr && pr.estado === 'processando') throw erroHttp(409, 'a imagem está em processamento; espere terminar para excluir');
    await q('UPDATE ras_arquivos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1', [id, quem(req), motivo]);
    const { rows: [t] } = await q('DELETE FROM ras_processos WHERE raster_id = $1 RETURNING chave', [id]);
    await q('DELETE FROM ras_elevacao WHERE raster_id = $1', [id]);
    if (t) await q("DELETE FROM mapa_camadas_base WHERE cod_ibge = $1 AND position('/api/rasters/tile/' || $2 || '/' IN url) > 0", [ibge, t.chave]);          // a camada base que mostrava a imagem
    cs.push(...(await q('DELETE FROM ras_produtos WHERE raster_id = $1 RETURNING caminho', [id])).rows.map(d => d.caminho)); await q('DELETE FROM ras_tiles WHERE raster_id = $1', [id]);
    await q('DELETE FROM ras_partes WHERE raster_id = $1', [id]);
    for (let i = 0; i < cs.length; i += 1000) await A.remover(cs.slice(i, i + 1000), ARM);          // por último: se o armazenamento falhar, o registro continua valendo
  });
  res.json({ excluido: id });
}));

router.post('/:ibge/raster/:id/processar', exigirAdmin, rota(async (req, res, ibge, id) => {
  const ps = await partesDe(db.query.bind(db), ibge, id);
  if (ps.some(p => !p.enviada_em)) throw erroHttp(409, 'o envio da imagem ainda não terminou');
  if (!P.disponivel()) throw erroHttp(503, 'o processamento de imagens não está instalado neste servidor');
  const el = (req.body || {}).elevacao, d = el ? R.conferirElevacao(el) : null;
  await transacao(async q => {
    const { rowCount } = await q(`INSERT INTO ras_processos AS p (raster_id, aprovado_por_email) VALUES ($1, $2)
        ON CONFLICT (raster_id) DO UPDATE SET estado = 'fila', etapa = NULL, percentual = 0, erro = NULL, tentativas = 0, aprovado_por_email = $2, aprovado_em = now(), terminado_em = NULL WHERE p.estado = 'falha'`, [id, quem(req)]);
    if (!rowCount) throw erroHttp(409, 'esta imagem já foi aprovada');
    await q('DELETE FROM ras_elevacao WHERE raster_id = $1', [id]);          // de uma tentativa que falhou
    if (d) await q('INSERT INTO ras_elevacao (raster_id, tipo, fonte, datum_vertical, atualizado_por_email) VALUES ($1, $2, $3, $4, $5)', [id, d.tipo, d.fonte, d.datum_vertical, quem(req)]);
  });
  P.seguir();          // segue depois da resposta; o andamento fica no banco
  res.status(202).json({ id, estado: 'fila' });
}));

router.put('/:ibge/raster/:id/elevacao', exigirAdmin, rota(async (req, res, ibge, id) => {
  const d = R.conferirElevacao(req.body);
  const { rows } = await db.query(`UPDATE ras_elevacao e SET tipo = $3, fonte = $4, datum_vertical = $5, publicado = $6, atualizado_por_email = $7, atualizado_em = now()
                                     FROM ras_arquivos r JOIN ras_processos p ON p.raster_id = r.id WHERE e.raster_id = r.id AND r.id = $1 AND r.cod_ibge = $2 AND p.estado = 'concluido' RETURNING to_jsonb(e) - 'raster_id' AS e`,
    [id, ibge, d.tipo, d.fonte, d.datum_vertical, d.publicado, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'modelo de elevação não encontrado');
  res.json(rows[0].e);
}));

router.get('/:ibge/raster/:id/cog', exigirAdmin, rota(async (req, res, ibge, id) => {
  const { rows } = await db.query(`SELECT d.caminho, p.cog_bytes, r.nome FROM ras_produtos d JOIN ras_processos p USING (raster_id) JOIN ras_arquivos r ON r.id = d.raster_id
                                    WHERE r.id = $1 AND r.cod_ibge = $2 AND p.estado = 'concluido' AND d.tipo = 'cog' ORDER BY d.n`, [id, ibge]);
  if (!rows.length) throw erroHttp(404, 'esta imagem ainda não tem COG');
  const partes = async function* () { for (const p of rows) yield await A.baixar(p.caminho, ARM); };
  const it = partes(), primeira = await it.next();          // se o armazenamento falhar já na primeira, a resposta ainda é um erro legível
  res.set({ 'Content-Type': 'image/tiff', 'Content-Length': rows[0].cog_bytes, 'Cache-Control': 'no-store' }).attachment(rows[0].nome.replace(/\.tif$/, '') + ' COG.tif');
  await pipeline(Readable.from((async function* () { yield primeira.value; yield* it; })()), res).catch(e => console.error('[rasters] envio do COG interrompido: ' + e.message));
}));

/** GET e HEAD: o Express responde o HEAD pela mesma rota, sem o corpo */
router.get('/cog/:chave.tif', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/.test(req.params.chave)) return res.status(404).end();
  try {
    const { rows } = await db.query(`SELECT d.caminho, d.bytes, p.cog_bytes FROM ras_processos p JOIN ras_elevacao e USING (raster_id) JOIN ras_produtos d ON d.raster_id = p.raster_id AND d.tipo = 'cog'
                                      WHERE p.chave::text = $1 AND p.estado = 'concluido' AND e.publicado ORDER BY d.n`, [req.params.chave]);
    if (!rows.length) return res.status(404).end();
    const total = Number(rows[0].cog_bytes), f = R.faixaDe(req.headers.range, total);
    res.set({ 'Content-Type': 'image/tiff', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' });
    if (f === false) return res.status(416).set('Content-Range', 'bytes */' + total).end();
    const [a, b] = f || [0, total - 1]; res.status(f ? 206 : 200).set('Content-Length', b - a + 1); if (f) res.set('Content-Range', 'bytes ' + a + '-' + b + '/' + total);
    if (req.method === 'HEAD') return res.end();
    const pedacos = async function* () { let ini = 0; for (const p of rows) { const x = Math.max(a, ini), y = Math.min(b, ini + p.bytes - 1); if (x <= y) yield await A.baixar(p.caminho, { ...ARM, faixa: [x - ini, y - x + 1] }); ini += p.bytes; } };
    const it = pedacos(), primeira = await it.next();
    await pipeline(Readable.from((async function* () { yield primeira.value; yield* it; })()), res).catch(e => { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[rasters] leitura do modelo interrompida: ' + e.message); });
  } catch (e) { if (!res.headersSent) falha(res, e); else res.destroy(); }
});

const FORMATOS = { webp: ['image/webp', b => b], png: ['image/png', b => require('sharp')(b).png().toBuffer()], jpg: ['image/jpeg', b => require('sharp')(b).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer()] };          // JPEG não tem transparência: fora da imagem fica branco
router.get(Object.keys(FORMATOS).map(f => '/tile/:chave/:z/:x/:y.' + f), async (req, res) => {
  const { chave, z, x, y } = req.params, ext = req.path.slice(req.path.lastIndexOf('.') + 1), [tipo, converte] = FORMATOS[ext] || FORMATOS.webp;
  if (!/^[0-9a-f-]{36}$/.test(chave) || ![z, x, y].every(v => /^\d{1,8}$/.test(v))) return res.status(404).end();
  try {
    const { rows: [t] } = await db.query(`SELECT d.caminho, t.pos, t.tam, e.publicado FROM ras_processos p JOIN ras_tiles t USING (raster_id) LEFT JOIN ras_elevacao e USING (raster_id) JOIN ras_produtos d ON d.raster_id = t.raster_id AND d.tipo = 'tiles' AND d.n = t.pacote
                                           WHERE p.chave::text = $1 AND p.estado = 'concluido' AND t.z = $2 AND t.x = $3 AND t.y = $4`, [chave, z, x, y]);
    const elevacao = t && t.publicado != null;
    if (!t || (elevacao && (ext !== 'png' || !t.publicado))) return res.status(404).end();          // em WebP ou JPEG as altitudes mudariam
    const b = await A.baixar(t.caminho, { ...ARM, faixa: [t.pos, t.tam] }), img = elevacao ? b : await converte(b); res.set({ 'Content-Type': tipo, 'Cache-Control': 'private, max-age=86400' }).send(img);
  } catch (e) { falha(res, e); }
});

module.exports = router;

/**
 * SGA — Imagens TIFF georreferenciadas do município: envio em partes (F066: Luiziana nº 145 a 148) · regras em server/rasters.js · tabelas ras_* e bucket
 * privado "rasters" da migração 2026-12-28_rasters.sql (sem ela, 503). Só o administrador, como nas camadas base.
 *
 * /api/rasters:
 *   GET    /:ibge                          os arquivos do município, com quantas partes chegaram, e o espaço
 *   POST   /:ibge/verificar                { tamanho, partes } → { raster, cabe }: o arquivo, se já foi enviado (inteiro ou em parte), e se ele cabe
 *   POST   /:ibge                          { nome, tamanho, partes, info } → começa o envio (201) ou devolve o que ficou pela metade (200); já enviado: 409
 *   GET    /:ibge/raster/:id/partes        { enviadas, faltam }: os números das partes
 *   PUT    /:ibge/raster/:id/parte/:n      a parte, em application/octet-stream; repetir uma parte que já chegou não muda nada
 *   DELETE /:ibge/raster/:id               { motivo } — apaga as partes guardadas; o registro fica, como excluído
 */
const express = require('express');
const crypto = require('node:crypto');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const A = require('../armazenamento');
const R = require('../rasters');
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
                      count(p.n)::int AS n_partes, count(p.enviada_em)::int AS enviadas
                 FROM ras_arquivos r JOIN ras_partes p ON p.raster_id = r.id WHERE r.cod_ibge = $1 AND r.excluido_em IS NULL`;
const saida = r => Object.assign(r, { id: Number(r.id), tamanho: Number(r.tamanho) });
const porImpressao = async (q, ibge, impressao) => { const r = (await q(LISTA + ' AND r.impressao = $2 GROUP BY r.id', [ibge, impressao])).rows[0]; return r ? saida(r) : null; };
const usado = async q => Number((await q('SELECT COALESCE(sum(tamanho), 0) AS n FROM ras_arquivos WHERE excluido_em IS NULL')).rows[0].n);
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
  res.set('Cache-Control', 'no-store').json({ habilitado: true, parte_bytes: R.PARTE, limite_bytes: R.limite(), usado_bytes: await usado(q), itens: rows.map(saida) });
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
    const cs = (await partesDe(q, ibge, id)).map(p => p.caminho).filter(Boolean);
    await q('UPDATE ras_arquivos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1', [id, quem(req), motivo]);
    await q('DELETE FROM ras_partes WHERE raster_id = $1', [id]);
    for (let i = 0; i < cs.length; i += 1000) await A.remover(cs.slice(i, i + 1000), ARM);          // por último: se o armazenamento falhar, o registro continua valendo
  });
  res.json({ excluido: id });
}));

module.exports = router;

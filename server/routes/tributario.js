/**
 * SGA — Integração com o sistema tributário (server/routes/tributario.js) — F137: Planalto nº 173 a 179, Nova Prata NP48 · regras em server/tributario.js · fila em server/tributarioFila.js
 *
 * /api/tributario — LEITURA (login e a permissão de pesquisa no município):
 *   GET  /:ibge/situacao                       ligada ou não, desde quando e quantos cadastros em cada situação
 *   GET  /:ibge/lista?estado=&prioritario=1&busca=&pagina=&formato=csv
 *   GET  /:ibge/lote/:id                       a situação do lote e os últimos envios
 * /api/tributario — ADMINISTRADOR:
 *   GET|PUT /:ibge/config                      o webservice, os campos, a data de início, a prioridade e se está ligada
 *   POST /:ibge/lote/:id/prever                { modo: envio | consulta } o pedido montado com os dados do lote, sem enviar
 *   POST /:ibge/lote/:id/enviar                envia este lote agora
 *   POST /:ibge/lote/:id/comparar              consulta o sistema tributário e põe os valores dele ao lado dos do cadastro
 *   PUT  /:ibge/prioridade                     { ids (até 2.000), prioritario }
 *   POST /:ibge/pendentes                      { tipo: todos | erro | ids, ids } põe na fila
 *   POST /:ibge/processar                      lê o histórico e envia uma leva agora
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const PERM = require('../permissoes');
const T = require('../tributario');
const F = require('../tributarioFila');
const acessos = require('./acessos');

const erroHttp = (status, m) => Object.assign(new Error(m), { status });
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"trib_/.test(e.message || '')) return res.status(503).json({ erro: 'a integração tributária ainda não foi habilitada neste ambiente', habilitado: false });
  console.error('[tributario]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o pedido da integração tributária' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
const ler = PERM.exigirPermissao('pesquisa');
const chave = c => `upper(regexp_replace(coalesce(${c}, ''), '[^0-9A-Za-z]', '', 'g'))`;
function idsDe(v) {
  if (!Array.isArray(v) || !v.length) throw erroHttp(400, 'informe os lotes'); if (v.length > 2000) throw erroHttp(400, 'até 2.000 lotes por vez');
  const ids = v.map(idDe); if (ids.some(x => x == null)) throw erroHttp(400, 'identificador de lote inválido'); return [...new Set(ids)];
}

router.get('/:ibge/situacao', ler, rota(async (req, res, ibge) => {
  const [c, n] = [await F.config(ibge), (await db.query(`SELECT count(*) FILTER (WHERE estado = 'pendente')::int AS pendente, count(*) FILTER (WHERE estado = 'atualizado')::int AS atualizado, count(*) FILTER (WHERE estado = 'erro')::int AS erro,
      count(*) FILTER (WHERE prioritario)::int AS prioritarios, count(*) FILTER (WHERE prioritario AND estado IN ('pendente', 'erro'))::int AS prioritarios_na_fila, max(enviado_em) AS ultimo_envio FROM trib_cadastros WHERE cod_ibge = $1`, [ibge])).rows[0]];
  res.json(Object.assign({ admin: !!req.usuario.admin, ativo: c.ativo, valendo: !!c.valendo, inicio: c.inicio, prioridade: c.prioridade, envio_pronto: !!c.envio.url, consulta_pronta: !!c.consulta.url, lido_ate: c.varrido_ate }, n));
}));

const POR_PAGINA = 50, MAX_CSV = 60000, NOME = { pendente: 'pendente', atualizado: 'atualizado', erro: 'pendente com erro' };
const csv = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
router.get('/:ibge/lista', ler, rota(async (req, res, ibge) => {
  const est = String(req.query.estado || ''); if (est && !(est in NOME)) throw erroHttp(400, 'situação inválida');
  const busca = String(req.query.busca || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 60), emCsv = req.query.formato === 'csv', pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
  const de = `FROM trib_cadastros t JOIN cad_lotes l ON l.cod_ibge = t.cod_ibge AND l.id = t.lote_id WHERE t.cod_ibge = $1 AND (t.estado IS NOT NULL OR t.prioritario) AND ($2 = '' OR t.estado = $2) AND ($3 = false OR t.prioritario)
    AND ($4 = '' OR ${chave('l.inscricao')} LIKE '%' || $4 || '%' OR ${chave('l.cod_lote')} LIKE '%' || $4 || '%')`, p = [ibge, est, req.query.prioritario === '1', busca];
  const total = (await db.query('SELECT count(*)::int AS n ' + de, p)).rows[0].n;
  const itens = (await db.query(`SELECT t.lote_id, l.inscricao, l.cod_lote, t.estado, t.prioritario, t.desde, t.tentativas, t.proxima_em, t.enviado_em, t.protocolo, t.mensagem ${de} ORDER BY t.prioritario DESC, t.desde DESC, t.lote_id LIMIT $5 OFFSET $6`,
    p.concat(emCsv ? [MAX_CSV, 0] : [POR_PAGINA, (pagina - 1) * POR_PAGINA]))).rows.map(r => Object.assign(r, { lote_id: Number(r.lote_id) }));
  if (!emCsv) return res.json({ total, pagina, por_pagina: POR_PAGINA, itens });
  const d = v => (v ? new Date(v).toISOString() : '');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="tributario-' + ibge + '.csv"' }).send('\ufeff' + [['lote_id', 'inscricao', 'codigo_lote', 'situacao', 'prioritario', 'desde', 'enviado_em', 'protocolo', 'mensagem']]
    .concat(itens.map(r => [r.lote_id, r.inscricao, r.cod_lote, NOME[r.estado] || '', r.prioritario ? 'sim' : 'não', d(r.desde), d(r.enviado_em), r.protocolo, r.mensagem])).map(l => l.map(csv).join(';')).join('\r\n') + '\r\n');
}));

router.get('/:ibge/lote/:id', ler, rota(async (req, res, ibge, id) => {
  const l = (await db.query(`SELECT l.inscricao, t.estado, coalesce(t.prioritario, false) AS prioritario, t.desde, t.tentativas, t.proxima_em, t.enviado_em, t.protocolo, t.mensagem FROM cad_lotes l LEFT JOIN trib_cadastros t ON t.cod_ibge = l.cod_ibge AND t.lote_id = l.id
      WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, id])).rows[0]; if (!l) throw erroHttp(404, 'o lote não existe neste município');
  const c = await F.config(ibge), adm = !!req.usuario.admin;
  const ev = (await db.query(`SELECT evento, http, protocolo, mensagem, em${adm ? ', por_email' : ''} FROM trib_eventos WHERE cod_ibge = $1 AND lote_id = $2 ORDER BY em DESC, id DESC LIMIT 20`, [ibge, id])).rows;
  res.json(Object.assign({ lote_id: id, admin: adm, ativo: c.ativo, envio_pronto: !!c.envio.url, consulta_pronta: !!c.consulta.url, eventos: ev }, l));
}));

/* ── administrador ───────────────────────────────────────────────────────── */
router.get('/:ibge/config', exigirAdmin, rota(async (req, res, ibge) => {
  const [c, bic, at] = await Promise.all([F.config(ibge), F.bicLivres(ibge),
    db.query('SELECT k AS chave, count(*)::int AS n FROM (SELECT atributos FROM cad_lotes WHERE cod_ibge = $1 LIMIT 3000) t, LATERAL jsonb_object_keys(t.atributos) k GROUP BY k ORDER BY n DESC, k LIMIT 80', [ibge])]);
  res.json(Object.assign(c, { credencial: !!T.segredoDe(ibge), variavel: 'TRIBUTARIO_SEGREDO_' + ibge, fontes: { coluna: T.COLUNAS, sga: T.SGA, bic, atributo: at.rows.map(r => r.chave) } }));
}));
router.put('/:ibge/config', exigirAdmin, rota(async (req, res, ibge) => {
  const c = T.conferirConfig(req.body, await F.bicLivres(ibge));
  await db.query(`INSERT INTO trib_config (cod_ibge, ativo, inicio, prioridade, envio, consulta, campos, atualizado_por_email) VALUES ($1, $2, $3::date, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8)
      ON CONFLICT (cod_ibge) DO UPDATE SET ativo = excluded.ativo, inicio = excluded.inicio, prioridade = excluded.prioridade, envio = excluded.envio, consulta = excluded.consulta, campos = excluded.campos, atualizado_por_email = excluded.atualizado_por_email,
        atualizado_em = now(), varrido_ate = CASE WHEN trib_config.inicio IS NOT DISTINCT FROM excluded.inicio THEN trib_config.varrido_ate END`,          // mudou o início: o histórico é lido de novo desde ele
  [ibge, c.ativo, c.inicio, c.prioridade, JSON.stringify(c.envio), JSON.stringify(c.consulta), JSON.stringify(c.campos), req.usuario.email]);
  acessos.registrar(req.usuario, 'tributario_config', 'município ' + ibge + ' · ' + (c.ativo ? 'ligada desde ' + c.inicio : 'desligada'), req);
  res.json(await F.config(ibge));
}));

const textoDoPedido = p => ({ metodo: p.pedido.metodo, url: p.pedido.url, cabecalhos: Object.fromEntries(Object.entries(p.pedido.cabecalhos).map(([k, v]) => [k, T.mascarar(v, p.segredo)])), corpo: p.pedido.corpo && T.mascarar(p.pedido.corpo, p.segredo) });
router.post('/:ibge/lote/:id/prever', exigirAdmin, rota(async (req, res, ibge, id) => {
  const p = await F.preparar(ibge, id, await F.config(ibge), (req.body || {}).modo === 'consulta' ? 'consulta' : 'envio');
  res.json({ inscricao: p.lote.inscricao, valores: p.valores, problemas: p.problemas, pedido: textoDoPedido(p) });
}));
router.post('/:ibge/lote/:id/enviar', exigirAdmin, rota(async (req, res, ibge, id) => {
  const c = await F.config(ibge); if (!c.envio.url) throw erroHttp(409, 'o envio ainda não foi configurado');
  res.json(await F.enviar(ibge, id, c, req.usuario.email));
}));
router.post('/:ibge/lote/:id/comparar', exigirAdmin, rota(async (req, res, ibge, id) => {
  const c = await F.config(ibge), p = await F.preparar(ibge, id, c, 'consulta'); if (p.problemas.length) throw erroHttp(409, p.problemas.join('; '));
  const r = await F.chamar(p), i = T.interpretar(r, c.consulta); if (!i.ok) throw erroHttp(502, i.mensagem);
  res.json({ inscricao: p.lote.inscricao, campos: c.consulta.leitura.map(l => { const la = T.lerCaminho(r.texto, l.caminho), aqui = p.valores[l.campo]; return { campo: l.campo, aqui, la, igual: T.mesmo(aqui, la) }; }), resposta: r.texto.slice(0, 5000) });
}));

router.put('/:ibge/prioridade', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}, ids = idsDe(b.ids); if (typeof b.prioritario !== 'boolean') throw erroHttp(400, 'informe se é prioritário');
  const { rowCount } = await db.query(`WITH m AS (INSERT INTO trib_cadastros AS t (cod_ibge, lote_id, prioritario) SELECT $1, id, $3 FROM cad_lotes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])
      ON CONFLICT (cod_ibge, lote_id) DO UPDATE SET prioritario = excluded.prioritario WHERE t.prioritario <> excluded.prioritario RETURNING lote_id)
    INSERT INTO trib_eventos (cod_ibge, lote_id, evento, por_email) SELECT $1, lote_id, $4, $5 FROM m`, [ibge, ids, b.prioritario, b.prioritario ? 'prioritario' : 'comum', req.usuario.email]);
  res.json({ mudados: rowCount });
}));
router.post('/:ibge/pendentes', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}; if (!['todos', 'erro', 'ids'].includes(b.tipo)) throw erroHttp(400, 'seleção inválida');
  const ids = b.tipo === 'ids' ? idsDe(b.ids) : [], onde = b.tipo === 'ids' ? 'AND l.id = ANY($2::bigint[])' : b.tipo === 'erro' ? `AND $2::bigint[] IS NOT NULL AND EXISTS (SELECT 1 FROM trib_cadastros x WHERE x.cod_ibge = l.cod_ibge AND x.lote_id = l.id AND x.estado = 'erro')` : 'AND $2::bigint[] IS NOT NULL';
  const { rowCount } = await db.query(`WITH m AS (INSERT INTO trib_cadastros AS t (cod_ibge, lote_id, estado) SELECT $1, l.id, 'pendente' FROM cad_lotes l WHERE l.cod_ibge = $1 ${onde}
      ON CONFLICT (cod_ibge, lote_id) DO UPDATE SET estado = 'pendente', desde = now(), tentativas = 0, proxima_em = NULL, mensagem = NULL WHERE t.estado IS DISTINCT FROM 'pendente' RETURNING lote_id)
    INSERT INTO trib_eventos (cod_ibge, lote_id, evento, por_email) SELECT $1, lote_id, 'pendente', $3 FROM m`, [ibge, ids, req.usuario.email]);
  if (b.tipo !== 'ids') acessos.registrar(req.usuario, 'tributario_fila', 'município ' + ibge + ' · ' + rowCount + ' cadastro(s) na fila (' + b.tipo + ')', req);
  res.json({ na_fila: rowCount });
}));
router.post('/:ibge/processar', exigirAdmin, rota(async (req, res, ibge) => { res.json(await F.processar(ibge, req.usuario.email)); }));

module.exports = router;

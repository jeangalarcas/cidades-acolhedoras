/**
 * SGA — API de integração do cadastro (F138; Nova Prata NP49) · regras, lista de operações e documento em server/integracao.js · tabela da migração
 * 2026-12-28_api_integracao.sql (sem ela, 503).
 *
 *   GET /api/integracao/openapi.json              sem chave · o documento OpenAPI 3.1
 *   GET /api/integracao/v1/:ibge/…                com a chave do município em X-SGA-Chave · as operações do documento
 * /api/integracao/:ibge/chaves (login, só administrador):
 *   GET    as chaves, sem a chave em si · POST { sistema, valida_ate, atributos } cria e mostra a chave uma única vez · DELETE /:id revoga
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const N = require('../integracao');
const CAD = require('./cadastro');
const VIA = require('./viabilidade');

const { erroHttp } = N, X = 'extensions.', q0 = (s, p) => db.query(s, p);
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const semTabela = e => e && e.code === '42P01';
const NORM = c => `regexp_replace(upper(coalesce(${c}, '')), '[^0-9A-Z]', '', 'g')`, soChave = v => String(v).toUpperCase().replace(/[^0-9A-Z]/g, '');

function falha(res, e) {
  if (e && e.status) { if (e.espera) res.set('Retry-After', String(e.espera)); return res.status(e.status).json({ erro: e.message }); }
  if (semTabela(e)) return res.status(503).json({ erro: /"int_chaves"/.test(e.message) ? 'a API de integração ainda não foi habilitada neste ambiente' : 'essa camada ainda não foi habilitada neste ambiente', habilitado: false });
  console.error('[integracao]', e && e.message);
  res.status(500).json({ erro: 'falha ao atender o pedido' });
}
function ibgeDe(req) { const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido'); return Number(s); }

router.get('/openapi.json', (req, res) => {
  const h = String(req.get('host') || ''), base = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h) ? 'http://' + h : /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? 'https://' + h : '';
  res.set('Cache-Control', 'public, max-age=300').json(N.openapi(base));
});

/* ── a chave ───────────────────────────────────────────────────────────── */
const porChave = N.limitador(N.POR_MINUTO, 60000), porErro = N.limitador(20, 3600000);
const ipDe = req => String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
const demais = (s, m) => { if (s) throw Object.assign(erroHttp(429, m), { espera: s }); };
async function sistemaDe(req, ibge, limite) {          // limite: o dos geosserviços (routes/ows.js), que pedem uma imagem a cada movimento do mapa
  const c = N.chaveDe(req), r = c && (await q0(`SELECT id, sistema, atributos, to_char(valida_ate, 'YYYY-MM-DD') AS valida_ate FROM int_chaves WHERE chave_hash = $1 AND cod_ibge = $2 AND revogada_em IS NULL`, [N.resumo(c), ibge])).rows[0];
  if (!r || (r.valida_ate && r.valida_ate < hoje())) {
    demais(porErro(ipDe(req), Date.now()), 'muitas tentativas com chave inválida: aguarde');
    throw erroHttp(401, r ? 'a chave venceu em ' + r.valida_ate.split('-').reverse().join('/') : 'chave de integração inválida para este município: envie-a no cabeçalho X-SGA-Chave');
  }
  demais((limite || porChave)(r.id, Date.now()), 'pedidos demais por minuto com esta chave: aguarde');
  const pj = await require('../projeto').estado(ibge); if (pj && pj.status === 'inativo') throw erroHttp(403, 'o projeto deste município está inativo');
  await q0(`UPDATE int_chaves SET usos = usos + 1, ultimo_uso_em = now() WHERE id = $1`, [r.id]);
  return r;
}

/* ── as operações ──────────────────────────────────────────────────────── */
const COLS = (camada, s) => N.CAMPOS[camada].map(c => 't.' + c).concat(['t.id', 't.atualizado_em', X + 'ST_AsGeoJSON(t.geom, 8, 0)::json AS g'], s.atributos ? ['t.atributos'] : []).join(', ');
function feicao(camada, r) {
  const p = {}; N.CAMPOS[camada].forEach(c => { p[c] = r[c]; }); p.atualizado_em = r.atualizado_em; if ('atributos' in r) p.atributos = r.atributos || {};
  return { type: 'Feature', id: Number(r.id), geometry: r.g, properties: p };
}
async function listar(ibge, camada, s, p) {
  const v = [ibge, p.apos, p.limite + 1], onde = ['t.cod_ibge = $1', 't.id > $2'], arg = x => '$' + v.push(x);
  if (p.bbox) onde.push(`t.geom OPERATOR(${X}&&) ${X}ST_MakeEnvelope(${p.bbox.map(arg).join(', ')}, 4674)`, `${X}ST_Intersects(t.geom, ${X}ST_MakeEnvelope($4, $5, $6, $7, 4674))`);
  for (const c of ['inscricao', 'cod_lote']) if (p[c]) { const k = soChave(p[c]); if (!k) throw erroHttp(400, c + ' inválido: informe letras ou números'); onde.push(NORM('t.' + c) + ' = ' + arg(k)); }
  const { rows } = await q0(`SELECT ${COLS(camada, s)} FROM ${CAD.CAMADAS[camada].tabela} t WHERE ${onde.join(' AND ')} ORDER BY t.id LIMIT $3`, v), mais = rows.length > p.limite;
  if (mais) rows.length = p.limite;
  return { type: 'FeatureCollection', features: rows.map(r => feicao(camada, r)), proximo: mais ? Number(rows[rows.length - 1].id) : null };
}
async function lote(ibge, id, s) {
  const r = (await q0(`SELECT ${COLS('lotes', s)} FROM cad_lotes t WHERE t.cod_ibge = $1 AND t.id = $2`, [ibge, id])).rows[0]; if (!r) throw erroHttp(404, 'lote não encontrado');
  const v = await VIA._consultar(ibge, id, {}), f = feicao('lotes', r);
  Object.assign(f.properties, { area_m2: v.lote.area_m2, perimetro_m: v.lote.perimetro_m, epsg_medidas: v.src.epsg, quadra: v.lote.quadra, zonas: v.zonas, testada: v.testada });
  return f;
}
const FAZ = {
  situacao: async (ibge, s) => {
    const n = {}; for (const c of Object.keys(N.CAMPOS)) { try { n[c] = (await q0(`SELECT count(*)::int AS n FROM ${CAD.CAMADAS[c].tabela} WHERE cod_ibge = $1`, [ibge])).rows[0].n; } catch (e) { if (!semTabela(e)) throw e; n[c] = null; } }
    return { sistema: s.sistema, cod_ibge: ibge, valida_ate: s.valida_ate, atributos: s.atributos, feicoes: n };
  },
  loteNoPonto: async (ibge, s, p) => {
    const r = (await q0(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND ${X}ST_Intersects(geom, ${X}ST_SetSRID(${X}ST_MakePoint($2, $3), 4674)) ORDER BY ${X}ST_Area(geom) LIMIT 1`, [ibge, p.lon, p.lat])).rows[0];
    if (!r) throw erroHttp(404, 'nenhum lote do cadastro nesse ponto');
    return lote(ibge, Number(r.id), s);
  },
  obterLote: (ibge, s, p, id) => lote(ibge, id, s),
  viabilidadeDoLote: async (ibge, s, p, id) => {
    const { habilitado, municipio, parametros, src, ...v } = await VIA._consultar(ibge, id, { cnae: p.cnae });
    return Object.assign(v, { epsg_medidas: src.epsg });
  },
  edificacoesDoLote: async (ibge, s, p, id) => {
    if (!(await q0('SELECT 1 FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, id])).rows[0]) throw erroHttp(404, 'lote não encontrado');
    const { rows } = await q0(`SELECT ${COLS('edificacoes', s)} FROM cad_edificacoes t, cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2 AND t.cod_ibge = $1 AND t.geom OPERATOR(${X}&&) l.geom AND ${X}ST_Contains(l.geom, ${X}ST_PointOnSurface(t.geom)) ORDER BY t.id LIMIT 500`, [ibge, id]);
    return { type: 'FeatureCollection', features: rows.map(r => feicao('edificacoes', r)), proximo: null };
  },
};
for (const o of N.OPERACOES) {
  const faz = FAZ[o.id] || ((ibge, s, p) => listar(ibge, o.camada, s, p));
  router.get('/v1/:ibge' + o.caminho.replace('{id}', ':id'), async (req, res) => {
    try {
      const ibge = ibgeDe(req), s = await sistemaDe(req, ibge), p = N.lerParametros(o, req.query); let id = null;
      if (req.params.id !== undefined) { if (!/^[1-9]\d{0,14}$/.test(req.params.id)) throw erroHttp(400, 'id inválido'); id = Number(req.params.id); }
      res.set('Cache-Control', 'no-store').json(await faz(ibge, s, p, id));
    } catch (e) { falha(res, e); }
  });
}
router.use('/v1', (req, res) => res.status(req.method === 'GET' ? 404 : 405).json({ erro: req.method === 'GET' ? 'endereço desconhecido: veja /api/integracao/openapi.json' : 'a API é só de leitura' }));

/* ── gestão das chaves ─────────────────────────────────────────────────── */
const COLK = `id::float8 AS id, sistema, chave_final, atributos, to_char(valida_ate, 'YYYY-MM-DD') AS valida_ate, criada_por_email, criada_em, revogada_em, revogada_por_email, usos::float8 AS usos, ultimo_uso_em`;
const adm = fn => [exigirAdmin, async (req, res) => { try { res.set('Cache-Control', 'no-store'); await fn(req, res, ibgeDe(req)); } catch (e) { falha(res, e); } }];
router.get('/:ibge/chaves', adm(async (req, res, ibge) => {
  res.json({ habilitado: true, hoje: hoje(), por_minuto: N.POR_MINUTO, chaves: (await q0(`SELECT ${COLK} FROM int_chaves WHERE cod_ibge = $1 ORDER BY (revogada_em IS NOT NULL), id DESC LIMIT 200`, [ibge])).rows });
}));
router.post('/:ibge/chaves', adm(async (req, res, ibge) => {
  const d = N.conferirChave(req.body, hoje()), chave = N.novaChave();
  if ((await q0(`SELECT count(*)::int AS n FROM int_chaves WHERE cod_ibge = $1 AND revogada_em IS NULL`, [ibge])).rows[0].n >= N.MAX_CHAVES) throw erroHttp(409, 'limite de ' + N.MAX_CHAVES + ' chaves em uso: revogue uma');
  const r = await q0(`INSERT INTO int_chaves (cod_ibge, sistema, chave_hash, chave_final, atributos, valida_ate, criada_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLK}`, [ibge, d.sistema, N.resumo(chave), chave.slice(-4), d.atributos, d.valida_ate, quem(req)]);
  res.status(201).json(Object.assign(r.rows[0], { chave }));
}));
router.delete('/:ibge/chaves/:id', adm(async (req, res, ibge) => {
  const r = /^[1-9]\d{0,14}$/.test(req.params.id) && (await q0(`UPDATE int_chaves SET revogada_em = now(), revogada_por_email = $3 WHERE cod_ibge = $1 AND id = $2 AND revogada_em IS NULL RETURNING id`, [ibge, req.params.id, quem(req)])).rows[0];
  if (!r) throw erroHttp(404, 'chave não encontrada ou já revogada');
  res.json({ revogada: Number(r.id) });
}));

module.exports = router;
module.exports._h = { sistemaDe };

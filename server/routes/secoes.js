/**
 * SGA — Propor seções (faces de quadra) a partir das quadras e dos eixos de logradouro (server/routes/secoes.js) — só admin
 *
 *   GET /api/cadastro/:ibge/secoes/propor?bbox=o,s,l,n   faces propostas para as quadras da área (até 150 quadras), com o
 *                                                         logradouro de cada uma, o comprimento e se já existe seção igual
 *                                                         (mesma linha, a menos de 1 m) ou com o mesmo código. Não grava nada:
 *                                                         a tela grava as escolhidas pela rota geral (POST /feicoes, camada secoes).
 * Regras: server/secoes.js. Tabela: docs/migracoes/2026-12-19_secoes.sql (sem ela, 503).
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const cad = require('./cadastro');
const S = require('../secoes');

const MAX_QUADRAS = 150, MAX_LADO_GRAUS = 0.05, TOL_EXISTE_M = 1.0;

function caixaDe(q) {
  const b = String(q || '').split(',').map(Number);
  if (b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) return null;
  if (b[2] - b[0] > MAX_LADO_GRAUS || b[3] - b[1] > MAX_LADO_GRAUS) return 'grande';
  return b;
}

router.get('/:ibge/secoes/propor', exigirAdmin, async (req, res) => {
  const ibge = cad._h.ibgeDe(req, res); if (ibge == null) return;
  const bb = caixaDe(req.query.bbox);
  if (!bb) return res.status(400).json({ erro: 'informe a área (bbox=oeste,sul,leste,norte em graus)' });
  if (bb === 'grande') return res.status(400).json({ erro: 'área grande demais: aproxime o mapa (lado de até cerca de 5 km)' });
  try {
    if (!(await cad._temTabela('cad_secoes'))) return res.status(503).json({ erro: 'as seções (faces de quadra) ainda não foram habilitadas neste ambiente', habilitado: false });
    const u = await cad._epsgDoMunicipio(ibge);
    if (!u) return res.status(422).json({ erro: 'município sem quadras no cadastro ou fora dos fusos UTM atendidos' });
    const epsg = u.epsg;
    // anéis externos das quadras da área, no plano UTM
    const q = await db.query(
      `SELECT q.id, q.nome, d.path[1] AS parte, extensions.ST_AsGeoJSON(extensions.ST_ExteriorRing(d.geom), 3)::json AS anel
         FROM (SELECT id, nome, geom FROM cad_quadras WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674)
                ORDER BY id LIMIT ${MAX_QUADRAS + 1}) q,
              LATERAL extensions.ST_Dump(extensions.ST_Transform(q.geom, $6::int)) d
        ORDER BY q.id, d.path[1]`, [ibge, bb[0], bb[1], bb[2], bb[3], epsg]);
    const ids = [...new Set(q.rows.map(r => Number(r.id)))], truncado = ids.length > MAX_QUADRAS, usar = new Set(ids.slice(0, MAX_QUADRAS));
    const aneis = q.rows.filter(r => usar.has(Number(r.id)) && r.anel && Array.isArray(r.anel.coordinates))
      .map(r => ({ quadra_id: Number(r.id), quadra_nome: r.nome, parte: r.parte, pts: S.limpar(r.anel.coordinates) }))
      .filter(a => a.pts.length >= 3);
    if (!aneis.length) return res.json({ epsg, quadras: 0, truncado: false, faces: [] });
    // eixo de logradouro mais próximo do meio de cada lado (até DIST_MAX metros)
    const xs = [], ys = [], dono = [];
    aneis.forEach((a, k) => S.meios(a.pts).forEach((m, i) => { xs.push(m[0]); ys.push(m[1]); dono.push([k, i]); }));
    const n = await db.query(
      `SELECT p.i::int AS i, e.nome, e.d FROM unnest($2::float8[], $3::float8[]) WITH ORDINALITY AS p(x, y, i),
              LATERAL (SELECT x.nome, extensions.ST_Distance(extensions.ST_Transform(x.geom, $4::int), extensions.ST_SetSRID(extensions.ST_MakePoint(p.x, p.y), $4::int)) AS d
                         FROM cad_logradouros x
                        WHERE x.cod_ibge = $1 AND x.nome IS NOT NULL AND btrim(x.nome) <> ''
                          AND x.geom OPERATOR(extensions.&&) extensions.ST_Transform(extensions.ST_Expand(extensions.ST_SetSRID(extensions.ST_MakePoint(p.x, p.y), $4::int), $5::float8), 4674)
                        ORDER BY d LIMIT 1) e`, [ibge, xs, ys, epsg, S.DIST_MAX]);
    aneis.forEach(a => { a.nomes = a.pts.map(() => null); });
    n.rows.forEach(r => { const [k, i] = dono[r.i - 1]; aneis[k].nomes[i] = { nome: r.nome, d: Number(r.d) }; });
    const faces = S.propor(aneis);
    if (!faces.length) return res.json({ epsg, quadras: usar.size, truncado, faces: [] });
    // em graus para o mapa; seção já gravada com a mesma linha (a menos de 1 m) ou com o mesmo código
    const g = await db.query(
      `SELECT f.i::int AS i, extensions.ST_AsGeoJSON(extensions.ST_Transform(f.g, 4674), 9)::json AS geo,
              (SELECT s.id FROM cad_secoes s WHERE s.cod_ibge = $1 AND s.geom OPERATOR(extensions.&&) extensions.ST_Transform(extensions.ST_Expand(f.g, 2), 4674)
                  AND extensions.ST_HausdorffDistance(extensions.ST_Transform(s.geom, $2::int), f.g) <= $4::float8 ORDER BY s.id LIMIT 1) AS igual,
              (SELECT s.id FROM cad_secoes s WHERE s.cod_ibge = $1 AND upper(btrim(s.codigo)) = upper(btrim(f.codigo)) ORDER BY s.id LIMIT 1) AS mesmo_codigo
         FROM (SELECT x.ord AS i, x.v->>'codigo' AS codigo, extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(x.v->>'g'), $2::int) AS g
                 FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(v, ord)) f ORDER BY f.i`,
      [ibge, epsg, JSON.stringify(faces.map(f => ({ codigo: f.codigo, g: JSON.stringify({ type: 'LineString', coordinates: f.pts }) }))), TOL_EXISTE_M]);
    const saida = faces.map((f, k) => {
      const r = g.rows[k], o = { i: k, quadra_id: f.quadra_id, quadra: f.quadra, codigo: f.codigo, logradouro: f.logradouro, comprimento_m: f.comprimento, dist_eixo_m: f.dist_eixo,
        marcar: f.marcar, aviso: f.aviso, existente: r.igual == null ? null : Number(r.igual), codigo_em_uso: r.mesmo_codigo == null ? null : Number(r.mesmo_codigo), geometry: r.geo };
      if (o.existente != null) { o.marcar = false; o.aviso = 'já existe seção com esta linha (nº ' + o.existente + ')'; }
      else if (o.codigo_em_uso != null) { o.marcar = false; o.aviso = 'código já usado pela seção nº ' + o.codigo_em_uso; }
      return o;
    });
    res.set('Cache-Control', 'no-store').json({ epsg, quadras: usar.size, truncado, faces: saida });
  } catch (e) { cad._falha(res, e); }
});

module.exports = router;
module.exports._caixaDe = caixaDe;

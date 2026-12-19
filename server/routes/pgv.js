/**
 * SGA — Planta Genérica de Valores, etapa 1 (server/routes/pgv.js)
 *
 *   GET    /api/pgv/:ibge/amostras?bbox=&de=&ate=&tipo=&situacao=   usuário logado → amostras (GeoJSON), sem as excluídas
 *   POST   /api/pgv/:ibge/amostras                                  só admin · nova amostra (ponto clicado no mapa)
 *   PUT    /api/pgv/:ibge/amostra/:id                               só admin · corrige dados ou posição
 *   DELETE /api/pgv/:ibge/amostra/:id                               só admin · exclusão lógica, com motivo
 *   GET    /api/pgv/:ibge/polos  · POST /polos · PUT/DELETE /polo/:id    polos valorizantes (o mesmo esquema)
 *   POST   /api/pgv/:ibge/calcular                                  usuário logado → equação, amostras com resíduo e
 *                                                                   valor de cada seção (face de quadra); não grava nada.
 *                                                                   Com "homogeneizacao", a regressão usa o valor unitário
 *                                                                   homogeneizado (etapa 2, routes/pgvParametros.js)
 *   GET    /api/pgv/:ibge/modelos · GET /modelo/:id                 usuário logado → cálculos salvos
 *   POST   /api/pgv/:ibge/modelos                                   só admin · salva o cálculo (refeito no servidor)
 *   POST   /api/pgv/:ibge/modelo/:id/aplicado                       só admin · registra o grupo do histórico em que os
 *                                                                   valores foram gravados nas seções (pela mesclagem)
 * Regras do cálculo: server/pgv.js. Tabelas: migração 2026-12-19_pgv.sql (sem ela, 503).
 * A gravação do valor nas seções usa a rota de mesclagem do cadastro (histórico, conferência do estado e desfazer).
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const cad = require('./cadastro');
const P = require('../pgv');
const H = require('../homogeneizacao');
const parametros = require('./pgvParametros');   // etapa 2: homogeneização das amostras antes da regressão

const SITUACOES = ['pendente', 'validada', 'reprovada'], MAX_AMOSTRAS = 5000, MAX_FACES = 20000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.posicao ? { posicao: e.posicao } : {}));
  if (e && e.code === '42P01' && /"pgv_/.test(e.message || '')) return res.status(503).json({ erro: 'a planta de valores ainda não foi habilitada neste ambiente', habilitado: false });
  if (e && e.code === '23503') return res.status(409).json({ erro: 'polo valorizante inexistente' });
  if (e && e.code === '42P01') return cad._falha(res, e);
  console.error('[pgv]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a planta de valores' });
}

/* ── conferência das entradas ─────────────────────────────────────────── */
const texto = (v, max) => { if (v == null) return null; const s = String(v).trim(); return s === '' ? null : s.slice(0, max); };
/** número em reais ou metros: "1.234,56", "1234.56", "R$ 150"; null se vazio ou inválido */
const numero = v => { if (v == null || String(v).trim() === '') return null; const t = cad._valorM2(v); return t == null ? NaN : Number(t); };
function ponto(c) {
  const lon = Number(c.lon), lat = Number(c.lat);
  if (!(lon >= -75 && lon <= -28 && lat >= -35 && lat <= 6)) throw erroHttp(400, 'posição inválida (clique no mapa dentro do Brasil)');
  return [lon, lat];
}
function dataDe(v) {
  const s = String(v || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s + 'T00:00:00Z'))) throw erroHttp(400, 'data inválida (aaaa-mm-dd)');
  if (s > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) throw erroHttp(400, 'data no futuro');
  return s;
}
function caracteristicas(o) {
  if (o == null) return {};
  if (typeof o !== 'object' || Array.isArray(o)) throw erroHttp(400, 'características em formato inválido');
  const r = {}; Object.keys(o).slice(0, 40).forEach(k => { const kk = String(k).trim().slice(0, 60), v = o[k]; if (!kk || v == null || String(v).trim() === '') return; r[kk] = typeof v === 'number' || typeof v === 'boolean' ? v : String(v).trim().slice(0, 200); });
  return r;
}
/** amostra do corpo; parcial = só os campos enviados (para corrigir) */
function amostraDe(c, parcial) {
  const o = {};
  if (!parcial || 'tipo' in c) { o.tipo = texto(c.tipo, 60); if (!o.tipo) throw erroHttp(400, 'informe o tipo do imóvel (lote, casa, apartamento…)'); }
  if (!parcial || 'valor' in c) { o.valor = numero(c.valor); if (!(o.valor > 0)) throw erroHttp(400, 'informe o valor do imóvel, em reais (maior que zero)'); }
  if (!parcial || 'area_m2' in c) { o.area_m2 = numero(c.area_m2); if (!(o.area_m2 > 0)) throw erroHttp(400, 'informe a área, em m² (maior que zero)'); }
  if (!parcial || 'data' in c) o.data = dataDe(c.data);
  if (!parcial || 'situacao' in c) { o.situacao = c.situacao == null || c.situacao === '' ? 'pendente' : String(c.situacao); if (!SITUACOES.includes(o.situacao)) throw erroHttp(400, 'situação inválida (pendente, validada ou reprovada)'); }
  if (!parcial || 'fonte' in c) o.fonte = texto(c.fonte, 200);
  if (!parcial || 'observacao' in c) o.observacao = texto(c.observacao, 500);
  if (!parcial || 'caracteristicas' in c) o.caracteristicas = caracteristicas(c.caracteristicas);
  if (!parcial || 'lon' in c || 'lat' in c) o.ponto = ponto(c);
  return o;
}
function bboxDe(q) {
  if (!q) return null;
  const b = String(q).split(',').map(Number);
  if (b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) throw erroHttp(400, 'área inválida (bbox=oeste,sul,leste,norte)');
  return b;
}
const motivoDe = c => { const m = String((c && c.motivo) || '').trim().slice(0, 500); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)'); return m; };

/* ── amostras ──────────────────────────────────────────────────────────── */
const COLS_AM = `a.id, a.tipo, a.valor, a.area_m2, a.valor_unitario, to_char(a.data, 'YYYY-MM-DD') AS data, a.fonte, a.situacao, a.caracteristicas, a.observacao, a.criado_em, a.atualizado_em`;
const amSaida = r => Object.assign({}, r, { id: Number(r.id), valor: Number(r.valor), area_m2: Number(r.area_m2), valor_unitario: Number(r.valor_unitario) });

/** filtros das amostras (lista e cálculo): data de/até, tipos, situações, faixas de área e de valor unitário */
function filtroAmostras(f, params) {
  const w = [];
  const add = (sql, v) => { params.push(v); w.push(sql.replace('?', '$' + params.length)); };
  if (f.de) add('a.data >= ?::date', dataDe(f.de));
  if (f.ate) add('a.data <= ?::date', dataDe(f.ate));
  const tipos = (Array.isArray(f.tipos) ? f.tipos : f.tipo ? String(f.tipo).split(',') : []).map(t => String(t).trim()).filter(Boolean);
  if (tipos.length) add('lower(a.tipo) = ANY(?::text[])', tipos.map(t => t.toLowerCase()));
  const sits = (Array.isArray(f.situacoes) ? f.situacoes : f.situacao ? String(f.situacao).split(',') : []).filter(s => SITUACOES.includes(s));
  if (sits.length) add('a.situacao = ANY(?::text[])', sits);
  for (const [k, col, op] of [['area_min', 'a.area_m2', '>='], ['area_max', 'a.area_m2', '<='], ['vu_min', 'a.valor_unitario', '>='], ['vu_max', 'a.valor_unitario', '<=']]) {
    if (f[k] != null && f[k] !== '') { const n = numero(f[k]); if (!(n >= 0)) throw erroHttp(400, 'filtro inválido: ' + k); add(`${col} ${op} ?::numeric`, n); }
  }
  return w;
}

router.get('/:ibge/amostras', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const params = [ibge], w = ['a.cod_ibge = $1', 'a.excluida_em IS NULL'].concat(filtroAmostras(req.query, params));
    const b = bboxDe(req.query.bbox);
    if (b) { params.push(b[0], b[1], b[2], b[3]); w.push(`a.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($${params.length - 3}, $${params.length - 2}, $${params.length - 1}, $${params.length}, 4674)`); }
    const { rows } = await db.query(`SELECT ${COLS_AM}, extensions.ST_X(a.geom) AS lon, extensions.ST_Y(a.geom) AS lat FROM pgv_amostras a WHERE ${w.join(' AND ')} ORDER BY a.data DESC, a.id DESC LIMIT ${MAX_AMOSTRAS + 1}`, params);
    const fs = rows.slice(0, MAX_AMOSTRAS).map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [Number(r.lon), Number(r.lat)] }, properties: amSaida(Object.assign({}, r, { lon: undefined, lat: undefined })) }));
    res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', features: fs, truncado: rows.length > MAX_AMOSTRAS });
  } catch (e) { falha(res, e); }
});

router.post('/:ibge/amostras', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const a = amostraDe(req.body || {}, false);
    const { rows } = await db.query(
      `INSERT INTO pgv_amostras AS a (cod_ibge, tipo, valor, area_m2, data, fonte, situacao, caracteristicas, observacao, criado_por_email, geom)
       VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8::jsonb, $9, $10, extensions.ST_SetSRID(extensions.ST_MakePoint($11, $12), 4674)) RETURNING ${COLS_AM}`,
      [ibge, a.tipo, a.valor, a.area_m2, a.data, a.fonte, a.situacao, JSON.stringify(a.caracteristicas), a.observacao, req.usuario && req.usuario.email, a.ponto[0], a.ponto[1]]);
    res.status(201).json(amSaida(rows[0]));
  } catch (e) { falha(res, e); }
});

router.put('/:ibge/amostra/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'amostra inválida' });
  try {
    const a = amostraDe(req.body || {}, true), sets = ['atualizado_em = now()'], params = [ibge, id];
    const col = { tipo: 'tipo', valor: 'valor', area_m2: 'area_m2', data: 'data', fonte: 'fonte', situacao: 'situacao', observacao: 'observacao' };
    Object.keys(col).forEach(k => { if (k in a) { params.push(a[k]); sets.push(`${col[k]} = $${params.length}${k === 'data' ? '::date' : ''}`); } });
    if ('caracteristicas' in a) { params.push(JSON.stringify(a.caracteristicas)); sets.push(`caracteristicas = $${params.length}::jsonb`); }
    if (a.ponto) { params.push(a.ponto[0], a.ponto[1]); sets.push(`geom = extensions.ST_SetSRID(extensions.ST_MakePoint($${params.length - 1}, $${params.length}), 4674)`); }
    if (sets.length === 1) return res.status(400).json({ erro: 'nada para alterar' });
    const { rows } = await db.query(`UPDATE pgv_amostras AS a SET ${sets.join(', ')} WHERE a.cod_ibge = $1 AND a.id = $2 AND a.excluida_em IS NULL RETURNING ${COLS_AM}`, params);
    if (!rows[0]) return res.status(404).json({ erro: 'amostra não encontrada' });
    res.json(amSaida(rows[0]));
  } catch (e) { falha(res, e); }
});

router.delete('/:ibge/amostra/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'amostra inválida' });
  try {
    const motivo = motivoDe(req.body);
    const r = await db.query(`UPDATE pgv_amostras SET excluida_em = now(), excluida_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluida_em IS NULL RETURNING id`, [ibge, id, req.usuario && req.usuario.email, motivo]);
    if (!r.rows[0]) return res.status(404).json({ erro: 'amostra não encontrada' });
    res.json({ id, excluida: true });
  } catch (e) { falha(res, e); }
});

/* ── polos valorizantes ───────────────────────────────────────────────── */
const poloSaida = r => ({ id: Number(r.id), nome: r.nome, observacao: r.observacao, lon: Number(r.lon), lat: Number(r.lat) });
router.get('/:ibge/polos', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const { rows } = await db.query(`SELECT id, nome, observacao, extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat FROM pgv_polos WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY nome, id`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ polos: rows.map(poloSaida) });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/polos', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, nome = texto(c.nome, 120); if (!nome) throw erroHttp(400, 'informe o nome do polo');
    const p = ponto(c);
    const { rows } = await db.query(`INSERT INTO pgv_polos (cod_ibge, nome, observacao, criado_por_email, geom) VALUES ($1, $2, $3, $4, extensions.ST_SetSRID(extensions.ST_MakePoint($5, $6), 4674))
                                     RETURNING id, nome, observacao, extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat`, [ibge, nome, texto(c.observacao, 500), req.usuario && req.usuario.email, p[0], p[1]]);
    res.status(201).json(poloSaida(rows[0]));
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/polo/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'polo inválido' });
  try {
    const c = req.body || {}, sets = ['atualizado_em = now()'], params = [ibge, id];
    if ('nome' in c) { const n = texto(c.nome, 120); if (!n) throw erroHttp(400, 'informe o nome do polo'); params.push(n); sets.push('nome = $' + params.length); }
    if ('observacao' in c) { params.push(texto(c.observacao, 500)); sets.push('observacao = $' + params.length); }
    if ('lon' in c || 'lat' in c) { const p = ponto(c); params.push(p[0], p[1]); sets.push(`geom = extensions.ST_SetSRID(extensions.ST_MakePoint($${params.length - 1}, $${params.length}), 4674)`); }
    if (sets.length === 1) return res.status(400).json({ erro: 'nada para alterar' });
    const { rows } = await db.query(`UPDATE pgv_polos SET ${sets.join(', ')} WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id, nome, observacao, extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat`, params);
    if (!rows[0]) return res.status(404).json({ erro: 'polo não encontrado' });
    res.json(poloSaida(rows[0]));
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/polo/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'polo inválido' });
  try {
    const motivo = motivoDe(req.body);
    const r = await db.query(`UPDATE pgv_polos SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, req.usuario && req.usuario.email, motivo]);
    if (!r.rows[0]) return res.status(404).json({ erro: 'polo não encontrado' });
    res.json({ id, excluido: true });
  } catch (e) { falha(res, e); }
});

/* ── cálculo ──────────────────────────────────────────────────────────── */
/**
 * Corpo: { polo_id, setor_id?, forma, limite_z?, descartar?: [ids], filtros?: { de, ate, tipos, situacoes, area_min, area_max,
 *          vu_min, vu_max, so_no_setor }, homogeneizacao?: { id } | { id, formula } | { formula, fatores, paradigma } }.
 * Sem situações no filtro, entram só as validadas. Com homogeneização, cada amostra ganha o valor homogeneizado; a que não
 * pôde ser homogeneizada (falta característica, categoria ou valor do paradigma) fica fora da equação, com o motivo.
 * Amostras: as do município (ou só as de dentro do setor, com so_no_setor). Faces: as seções do setor (pelo ponto da linha
 * mais ao meio) ou, sem setor, todas as do município. Distâncias no plano UTM do município.
 */
async function calcularDe(ibge, c) {
  const poloId = idDe(c.polo_id); if (poloId == null) throw erroHttp(400, 'escolha o polo valorizante');
  const setorId = c.setor_id == null || c.setor_id === '' ? null : idDe(c.setor_id);
  if (c.setor_id != null && c.setor_id !== '' && setorId == null) throw erroHttp(400, 'setor inválido');
  const forma = String(c.forma || 'linear'); if (!P.FORMAS.includes(forma)) throw erroHttp(400, 'forma inválida (linear ou logaritmica)');
  const limiteZ = c.limite_z == null || c.limite_z === '' ? P.LIMITE_Z_PADRAO : Number(c.limite_z);
  if (!(limiteZ > 0 && limiteZ <= 10)) throw erroHttp(400, 'limite do resíduo padronizado inválido (entre 0 e 10)');
  const descartar = Array.isArray(c.descartar) ? [...new Set(c.descartar.map(idDe).filter(v => v != null))] : [];
  const f = Object.assign({}, c.filtros || {}); if (!f.situacoes || !f.situacoes.length) f.situacoes = ['validada'];
  const u = await cad._epsgDoMunicipio(ibge); if (!u) throw erroHttp(422, 'município sem quadras no cadastro ou fora dos fusos UTM atendidos');
  const polo = await db.query(`SELECT id, nome, extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat FROM pgv_polos WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, poloId]);
  if (!polo.rows[0]) throw erroHttp(404, 'polo valorizante não encontrado');
  let setor = null;
  if (setorId != null) {
    if (!(await cad._temTabela('cad_setores'))) throw erroHttp(503, 'os setores ainda não foram habilitados neste ambiente');
    const s = await db.query(`SELECT id, codigo, nome FROM cad_setores WHERE cod_ibge = $1 AND id = $2`, [ibge, setorId]);
    if (!s.rows[0]) throw erroHttp(404, 'setor não encontrado');
    setor = { id: Number(s.rows[0].id), codigo: s.rows[0].codigo, nome: s.rows[0].nome };
  }
  // amostras com a distância ao polo
  const params = [ibge, poloId, u.epsg], w = ['a.cod_ibge = $1', 'a.excluida_em IS NULL'].concat(filtroAmostras(f, params));
  if (setor && f.so_no_setor) { params.push(setor.id); w.push(`EXISTS (SELECT 1 FROM cad_setores st WHERE st.cod_ibge = $1 AND st.id = $${params.length} AND extensions.ST_Contains(st.geom, a.geom))`); }
  const am = await db.query(
    `SELECT ${COLS_AM}, extensions.ST_Distance(extensions.ST_Transform(a.geom, $3::int), extensions.ST_Transform(p.geom, $3::int)) AS dist
       FROM pgv_amostras a, pgv_polos p WHERE p.id = $2 AND ${w.join(' AND ')} ORDER BY a.id LIMIT ${MAX_AMOSTRAS}`, params);
  const amostras = am.rows.map(r => Object.assign(amSaida(r), { dist: Number(r.dist) }));
  const hom = await parametros.homogeneizacaoDe(ibge, c.homogeneizacao);
  const hres = hom ? new Map(H.homogeneizar(hom, amostras).map(x => [x.id, x])) : null;
  const yDe = a => (hom ? (hres.get(a.id).vh == null ? null : hres.get(a.id).vh) : a.valor_unitario);
  const usaveis = amostras.filter(a => yDe(a) != null);
  const calc = P.calcular({ amostras: usaveis.map(a => ({ id: a.id, x: a.dist, y: yDe(a) })), forma, descartar, limiteZ });
  const calcPorId = new Map(calc.itens.map(i => [Number(i.id), i]));
  const itens = amostras.map(a => {
    const i = calcPorId.get(a.id), hr = hres ? hres.get(a.id) : null;
    return Object.assign({}, a, { valor_calculo: yDe(a), valor_homogeneizado: hr && hr.vh != null ? hr.vh : null, erro_homogeneizacao: hr && hr.erro ? hr.erro : null },
      i ? { previsto: i.previsto, residuo: i.residuo, z: i.z, espuria: !!i.espuria, descartada: i.descartada } : { previsto: null, residuo: null, z: null, espuria: false, descartada: false, fora: true });
  });
  // faces (seções) e o valor de cada uma
  let faces = [], secoes = await cad._temTabela('cad_secoes');
  if (secoes && calc.modelo) {
    const fp = [ibge, poloId, u.epsg]; let sw = 's.cod_ibge = $1';
    if (setor) { fp.push(setor.id); sw += ` AND EXISTS (SELECT 1 FROM cad_setores st WHERE st.cod_ibge = $1 AND st.id = $4 AND extensions.ST_Contains(st.geom, extensions.ST_PointOnSurface(s.geom)))`; }
    const fr = await db.query(
      `SELECT s.id, s.codigo, s.logradouro, s.quadra, s.valor_m2, extensions.ST_AsGeoJSON(s.geom, 7)::json AS geom,
              extensions.ST_Distance(extensions.ST_Transform(extensions.ST_PointOnSurface(s.geom), $3::int), extensions.ST_Transform(p.geom, $3::int)) AS dist
         FROM cad_secoes s, pgv_polos p WHERE p.id = $2 AND ${sw} ORDER BY s.codigo, s.id LIMIT ${MAX_FACES + 1}`, fp);
    const val = P.valorarFaces(calc.modelo, fr.rows.slice(0, MAX_FACES).map(r => ({ id: Number(r.id), x: Number(r.dist) })));
    faces = fr.rows.slice(0, MAX_FACES).map((r, k) => ({ id: Number(r.id), codigo: r.codigo, logradouro: r.logradouro, quadra: r.quadra, valor_atual: r.valor_m2 == null ? null : Number(r.valor_m2),
      dist_m: Math.round(Number(r.dist) * 100) / 100, valor: val[k].valor, aviso: val[k].aviso, geometry: r.geom }));
  }
  const m = calc.modelo;
  return {
    polo: poloSaida(polo.rows[0]), setor, forma, limite_z: calc.limite_z, filtros: f, descartadas: descartar, epsg: u.epsg,
    homogeneizacao: hom ? { id: hom.id, nome: hom.nome, formula: hom.formula, fatores: hom.fatores, paradigma: hom.paradigma, alterada: hom.alterada, nomes: hom.nomes,
                            homogeneizadas: itens.filter(a => a.valor_homogeneizado != null).length, com_erro: itens.filter(a => a.erro_homogeneizacao).length } : null,
    modelo: m ? Object.assign({}, m, { equacao: P.equacao(m, 4) }) : null,
    aviso: m ? null : 'amostras insuficientes para a equação (são precisas pelo menos ' + P.MIN_AMOSTRAS + ' com distâncias diferentes ao polo)',
    amostras: itens, espurias: calc.espurias, usadas: calc.usadas, secoes_habilitadas: secoes, faces,
  };
}
router.post('/:ibge/calcular', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.set('Cache-Control', 'no-store').json(await calcularDe(ibge, req.body || {})); } catch (e) { falha(res, e); }
});

/* ── modelos salvos ───────────────────────────────────────────────────── */
const COLS_MOD = `m.id, m.nome, m.polo_id, m.setor_id, m.forma, m.limite_z, m.filtros, m.descartadas, m.parametros, m.resumo_faces, m.aplicado_grupo, m.aplicado_em, m.aplicado_por_email, m.criado_por_email, m.criado_em`;
const modSaida = r => Object.assign({}, r, { id: Number(r.id), polo_id: Number(r.polo_id), setor_id: r.setor_id == null ? null : Number(r.setor_id), limite_z: Number(r.limite_z), descartadas: (r.descartadas || []).map(Number) });
router.get('/:ibge/modelos', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { const { rows } = await db.query(`SELECT ${COLS_MOD} FROM pgv_modelos m WHERE m.cod_ibge = $1 ORDER BY m.criado_em DESC, m.id DESC LIMIT 200`, [ibge]); res.set('Cache-Control', 'no-store').json({ modelos: rows.map(modSaida) }); }
  catch (e) { falha(res, e); }
});
router.get('/:ibge/modelo/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'modelo inválido' });
  try { const { rows } = await db.query(`SELECT ${COLS_MOD} FROM pgv_modelos m WHERE m.cod_ibge = $1 AND m.id = $2`, [ibge, id]); if (!rows[0]) return res.status(404).json({ erro: 'modelo não encontrado' }); res.json(modSaida(rows[0])); }
  catch (e) { falha(res, e); }
});
router.post('/:ibge/modelos', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, nome = texto(c.nome, 120); if (!nome) throw erroHttp(400, 'informe o nome do cálculo');
    const r = await calcularDe(ibge, c);                                   // refeito aqui: o que se salva é o que o servidor calcula
    if (!r.modelo) throw erroHttp(422, r.aviso);
    const vs = r.faces.filter(f => f.valor != null).map(f => f.valor);
    const resumo = { faces: r.faces.length, com_valor: vs.length, extrapoladas: r.faces.filter(f => f.aviso && f.valor != null).length,
                     minimo: vs.length ? Math.min(...vs) : null, maximo: vs.length ? Math.max(...vs) : null, media: vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length * 100) / 100 : null };
    const par = Object.assign({}, r.modelo, { usadas: r.usadas, espurias: r.espurias, amostras: r.amostras.filter(a => !a.fora).map(a => a.id) },
      r.homogeneizacao ? { homogeneizacao: { id: r.homogeneizacao.id, nome: r.homogeneizacao.nome, formula: r.homogeneizacao.formula, fatores: r.homogeneizacao.fatores,
                                             paradigma: r.homogeneizacao.paradigma, alterada: r.homogeneizacao.alterada,
                                             valores: Object.fromEntries(r.amostras.filter(a => a.valor_homogeneizado != null).map(a => [a.id, a.valor_homogeneizado])) } } : {});
    const { rows } = await db.query(
      `INSERT INTO pgv_modelos AS m (cod_ibge, nome, polo_id, setor_id, forma, limite_z, filtros, descartadas, parametros, resumo_faces, criado_por_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::bigint[], $9::jsonb, $10::jsonb, $11) RETURNING ${COLS_MOD}`,
      [ibge, nome, r.polo.id, r.setor ? r.setor.id : null, r.forma, r.limite_z, JSON.stringify(r.filtros), r.descartadas, JSON.stringify(par), JSON.stringify(resumo), req.usuario && req.usuario.email]);
    res.status(201).json(modSaida(rows[0]));
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/modelo/:id/aplicado', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'modelo inválido' });
  const g = String((req.body && req.body.grupo) || ''); if (!UUID.test(g)) return res.status(400).json({ erro: 'grupo inválido' });
  try {
    const h = await db.query(`SELECT count(*)::int AS n FROM cad_historico WHERE cod_ibge = $1 AND camada = 'secoes' AND grupo = $2::uuid AND operacao = 'alteracao'`, [ibge, g]);
    if (!h.rows[0].n) return res.status(404).json({ erro: 'nenhuma alteração de seção com este grupo no histórico' });
    const { rows } = await db.query(`UPDATE pgv_modelos m SET aplicado_grupo = $3::uuid, aplicado_em = now(), aplicado_por_email = $4 WHERE m.cod_ibge = $1 AND m.id = $2 RETURNING ${COLS_MOD}`, [ibge, id, g, req.usuario && req.usuario.email]);
    if (!rows[0]) return res.status(404).json({ erro: 'modelo não encontrado' });
    res.json(Object.assign(modSaida(rows[0]), { secoes_alteradas: h.rows[0].n }));
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports._amostraDe = amostraDe;
module.exports._filtroAmostras = filtroAmostras;

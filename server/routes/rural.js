/**
 * SGA — Cadastro rural e ITR, etapa 1 (server/routes/rural.js), montado em /api/rural
 *
 *   Imóveis rurais:  GET /:ibge/imoveis (GeoJSON) · GET /:ibge/imoveis/ponto?lon&lat · GET /:ibge/imovel/:id
 *                    POST /:ibge/imoveis · PUT/DELETE /:ibge/imovel/:id                                   (só administrador)
 *   Pessoas:         GET /:ibge/imovel/:id/pessoas (dado pessoal só para administrador e técnicos responsáveis)
 *                    POST /:ibge/imovel/:id/pessoas · DELETE /:ibge/imovel/:id/pessoas/:vid           (técnico ou administrador)
 *   Valor da terra:  GET /:ibge/categorias · POST /:ibge/categorias · PUT/DELETE /:ibge/categoria/:id    (escrita: administrador)
 *   Uso do solo:     GET /:ibge/usos (GeoJSON) · POST /:ibge/usos · PUT/DELETE /:ibge/uso/:id            (escrita: administrador)
 *   Faixas do ITR:   GET /:ibge/itr/config · PUT /:ibge/itr/config                                       (escrita: administrador)
 *   ITR:             GET /:ibge/imovel/:id/itr (pelo imóvel clicado) · POST /:ibge/itr/simular (pelo desenho; nada é gravado)
 *
 * Proprietários: as pessoas do BIC (cad_pessoas), com as mesmas regras e o mesmo registro de acesso a dado pessoal.
 * Áreas no plano UTM do município (SIRGAS 2000). Regras do ITR: server/itr.js.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const cad = require('./cadastro');
const bic = require('./bic');
const P = require('../cadastroPessoas');
const I = require('../itr');
const X = require('../xlsx');

const MAX_FEICOES = 5000, MAX_AREA_M2 = 2e10, SOBREPOSICAO_M2 = 1;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email) || null;
const r2 = v => (v == null ? null : Math.round(Number(v) * 100) / 100), r4 = v => (v == null ? null : Math.round(Number(v) * 1e4) / 1e4);
function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"(rur_|cad_pessoas|cad_acessos)/.test(e.message || '')) return res.status(503).json({ erro: 'o cadastro rural ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: /rur_imoveis/.test(e.constraint || e.message || '') ? 'já existe imóvel rural com este código' : 'já existe uma categoria com este nome' });
  if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(400).json({ erro: 'geometria inválida: desenhe de novo' });
  console.error('[rural]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o cadastro rural' });
}
const texto = (v, max) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const GEO = n => `extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($${n}::text), 4674))`;
/** GeoJSON de polígono (Polygon ou MultiPolygon, ou Feature com um deles) em texto; o banco confere o resto */
function geoDe(g) {
  if (g && g.type === 'Feature') g = g.geometry;
  if (!g || !['Polygon', 'MultiPolygon'].includes(g.type) || !Array.isArray(g.coordinates)) throw erroHttp(400, 'desenhe o polígono no mapa');
  const pts = JSON.stringify(g.coordinates).match(/-?\d+(\.\d+)?(e-?\d+)?/gi) || [];
  if (pts.length > 40000) throw erroHttp(400, 'polígono com vértices demais');
  return JSON.stringify({ type: g.type, coordinates: g.coordinates });
}
async function epsgDe(ibge) { const u = await cad._epsgDoMunicipio(ibge); if (!u) throw erroHttp(422, 'município sem quadras no cadastro ou fora dos fusos UTM atendidos'); return u.epsg; }
/** confere a geometria (válida, com área, sem passar do limite); devolve a área em m² */
async function conferirGeo(q, geo, epsg) {
  const r = await q(`SELECT extensions.ST_IsValid(g) AS valido, extensions.ST_Area(extensions.ST_Transform(g, $2::int)) AS area FROM (SELECT ${GEO(1)} AS g) x`, [geo, epsg]);
  if (!r.rows[0].valido) throw erroHttp(400, 'o polígono se cruza: desenhe de novo');
  const a = Number(r.rows[0].area); if (!(a > 1)) throw erroHttp(400, 'o polígono não tem área');
  if (a > MAX_AREA_M2) throw erroHttp(400, 'polígono grande demais');
  return a;
}
function bboxDe(q, params, col) {
  if (!q.bbox) return '';
  const b = String(q.bbox).split(',').map(Number);
  if (b.length !== 4 || b.some(v => !Number.isFinite(v))) throw erroHttp(400, 'bbox inválido (oeste,sul,leste,norte)');
  params.push(...b); const n = params.length;
  return ` AND ${col} OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($${n - 3}, $${n - 2}, $${n - 1}, $${n}, 4674)`;
}
const q0 = (s, p) => db.query(s, p);

/* ── imóveis rurais ───────────────────────────────────────────────────── */
const CAMPOS_IM = [['codigo', 40], ['denominacao', 200], ['nirf_cib', 40], ['incra_sncr', 40], ['ccir', 40], ['sigef', 80], ['car_codigo', 80], ['car_situacao', 60], ['matricula', 120], ['localidade', 200]];
const COLS_IM = 'i.id, ' + CAMPOS_IM.map(c => 'i.' + c[0]).join(', ') + ', i.area_documental_ha, i.observacao, i.criado_por_email, i.criado_em, i.atualizado_por_email, i.atualizado_em';
function imovelDe(c) {
  const o = {}; CAMPOS_IM.forEach(([k, max]) => { o[k] = texto(c[k], max); });
  if (!o.codigo) throw erroHttp(400, 'informe o código do imóvel rural');
  const a = I.numero(c.area_documental_ha); if (Number.isNaN(a) || (a != null && !(a > 0))) throw erroHttp(400, 'área documental inválida (hectares, maior que zero)');
  o.area_documental_ha = a; o.observacao = c.observacao == null ? null : String(c.observacao).trim().slice(0, 2000) || null;
  return o;
}
const imSaida = r => Object.assign({}, r, { id: Number(r.id), area_documental_ha: r.area_documental_ha == null ? null : Number(r.area_documental_ha) });
async function imovelAtivo(ibge, id) { const r = await db.query(`SELECT 1 FROM rur_imoveis WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id]); return r.rows.length > 0; }
/** imóveis ativos que se sobrepõem à geometria (aviso, não impede: a divisa é do registro de imóveis) */
async function sobrepostos(q, ibge, geo, epsg, menos) {
  const r = await q(`SELECT i.codigo FROM rur_imoveis i, (SELECT ${GEO(1)} AS g) x WHERE i.cod_ibge = $2 AND i.excluido_em IS NULL AND i.id <> $3 AND i.geom OPERATOR(extensions.&&) x.g
                      AND extensions.ST_Area(extensions.ST_Transform(extensions.ST_Intersection(i.geom, x.g), $4::int)) > ${SOBREPOSICAO_M2} ORDER BY i.codigo LIMIT 5`, [geo, ibge, menos || 0, epsg]);
  return r.rows.map(x => x.codigo);
}

router.get('/:ibge/imoveis', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const epsg = await epsgDe(ibge), params = [ibge, epsg], bb = bboxDe(req.query, params, 'i.geom');
    const { rows } = await db.query(`SELECT i.id, i.codigo, i.denominacao, i.car_codigo, i.sigef, extensions.ST_Area(extensions.ST_Transform(i.geom, $2::int)) / 10000 AS area_ha, extensions.ST_AsGeoJSON(i.geom, 7)::json AS geometry
                                       FROM rur_imoveis i WHERE i.cod_ibge = $1 AND i.excluido_em IS NULL${bb} ORDER BY i.codigo LIMIT ${MAX_FEICOES + 1}`, params);
    res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', truncado: rows.length > MAX_FEICOES,
      features: rows.slice(0, MAX_FEICOES).map(r => ({ type: 'Feature', geometry: r.geometry, properties: { id: Number(r.id), codigo: r.codigo, denominacao: r.denominacao, car_codigo: r.car_codigo, sigef: r.sigef, area_ha: r4(r.area_ha) } })) });
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/imoveis/ponto', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const lon = Number(req.query.lon), lat = Number(req.query.lat); if (!(lon >= -75 && lon <= -28 && lat >= -35 && lat <= 6)) throw erroHttp(400, 'posição inválida');
    const { rows } = await db.query(`SELECT id, codigo FROM rur_imoveis WHERE cod_ibge = $1 AND excluido_em IS NULL AND extensions.ST_Contains(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2::float8, $3::float8), 4674))
                                      ORDER BY extensions.ST_Area(geom), id LIMIT 1`, [ibge, lon, lat]);
    if (!rows[0]) return res.status(404).json({ erro: 'nenhum imóvel rural neste ponto' });
    res.json({ id: Number(rows[0].id), codigo: rows[0].codigo });
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/imovel/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    const epsg = await epsgDe(ibge);
    const { rows } = await db.query(`SELECT ${COLS_IM}, extensions.ST_Area(extensions.ST_Transform(i.geom, $3::int)) / 10000 AS area_ha, extensions.ST_Perimeter(extensions.ST_Transform(i.geom, $3::int)) AS perimetro_m,
                                            extensions.ST_AsGeoJSON(i.geom, 7)::json AS geometry,
                                            (SELECT count(*)::int FROM rur_imovel_pessoas v WHERE v.imovel_id = i.id AND v.encerrado_em IS NULL) AS pessoas
                                       FROM rur_imoveis i WHERE i.cod_ibge = $1 AND i.id = $2 AND i.excluido_em IS NULL`, [ibge, id, epsg]);
    if (!rows[0]) return res.status(404).json({ erro: 'imóvel rural não encontrado' });
    const r = rows[0];
    res.set('Cache-Control', 'no-store').json(Object.assign(imSaida(Object.assign({}, r, { area_ha: undefined, perimetro_m: undefined })), { area_ha: r4(r.area_ha), perimetro_m: r2(r.perimetro_m), geometry: r.geometry, pessoas: r.pessoas }));
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/imoveis', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, o = imovelDe(c), geo = geoDe(c.geometry), epsg = await epsgDe(ibge);
    const area = await conferirGeo(q0, geo, epsg), avisos = [];
    const sob = await sobrepostos(q0, ibge, geo, epsg, 0); if (sob.length) avisos.push('o desenho se sobrepõe a: ' + sob.join(', '));
    const { rows } = await db.query(`INSERT INTO rur_imoveis (cod_ibge, ${CAMPOS_IM.map(x => x[0]).join(', ')}, area_documental_ha, observacao, geom, criado_por_email, atualizado_por_email)
                                     VALUES ($1, ${CAMPOS_IM.map((_, i) => '$' + (i + 2)).join(', ')}, $${CAMPOS_IM.length + 2}, $${CAMPOS_IM.length + 3}, ${GEO(CAMPOS_IM.length + 4)}, $${CAMPOS_IM.length + 5}, $${CAMPOS_IM.length + 5}) RETURNING id`,
      [ibge, ...CAMPOS_IM.map(x => o[x[0]]), o.area_documental_ha, o.observacao, geo, quem(req)]);
    res.status(201).json({ id: Number(rows[0].id), codigo: o.codigo, area_ha: r4(area / 10000), avisos });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/imovel/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    const c = req.body || {}, o = imovelDe(c), epsg = await epsgDe(ibge), avisos = [];
    const geo = c.geometry == null ? null : geoDe(c.geometry);
    if (geo) { await conferirGeo(q0, geo, epsg); const sob = await sobrepostos(q0, ibge, geo, epsg, id); if (sob.length) avisos.push('o desenho se sobrepõe a: ' + sob.join(', ')); }
    const n = CAMPOS_IM.length;
    const { rows } = await db.query(`UPDATE rur_imoveis SET ${CAMPOS_IM.map((x, i) => x[0] + ' = $' + (i + 3)).join(', ')}, area_documental_ha = $${n + 3}, observacao = $${n + 4},
                                            geom = COALESCE(${GEO(n + 5)}, geom), atualizado_por_email = $${n + 6}, atualizado_em = now()
                                      WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, ...CAMPOS_IM.map(x => o[x[0]]), o.area_documental_ha, o.observacao, geo, quem(req)]);
    if (!rows[0]) return res.status(404).json({ erro: 'imóvel rural não encontrado' });
    res.json({ id, avisos });
  } catch (e) { falha(res, e); }
});
const motivoDe = c => { const m = String((c && c.motivo) || '').trim().slice(0, 500); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)'); return m; };
router.delete('/:ibge/imovel/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    const m = motivoDe(req.body);
    const { rows } = await db.query(`UPDATE rur_imoveis SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), m]);
    if (!rows[0]) return res.status(404).json({ erro: 'imóvel rural não encontrado' });
    res.json({ id, excluido: true });
  } catch (e) { falha(res, e); }
});

/* ── pessoas do imóvel rural (dado pessoal) ───────────────────────────── */
router.get('/:ibge/imovel/:id/pessoas', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    if (!(await imovelAtivo(ibge, id))) return res.status(404).json({ erro: 'imóvel rural não encontrado' });
    if (!(await bic.vePessoais(req.usuario, ibge))) {
      const n = await db.query(`SELECT count(*)::int AS n FROM rur_imovel_pessoas WHERE cod_ibge = $1 AND imovel_id = $2 AND encerrado_em IS NULL`, [ibge, id]);
      return res.set('Cache-Control', 'no-store').json({ restrito: true, quantidade: n.rows[0].n });
    }
    const r = await db.query(`SELECT v.id AS vinculo_id, v.papel, v.percentual::float8 AS percentual, v.observacao AS vinculo_observacao, ${bic.COLS_PESSOA}
                                FROM rur_imovel_pessoas v JOIN cad_pessoas p ON p.id = v.pessoa_id
                               WHERE v.cod_ibge = $1 AND v.imovel_id = $2 AND v.encerrado_em IS NULL ORDER BY (v.papel = 'proprietario') DESC, v.id`, [ibge, id]);
    if (r.rows.length) await bic.anotar(null, ibge, req.usuario, 'consultou as pessoas do imóvel rural', 'imóvel rural ' + id);
    res.set('Cache-Control', 'no-store').json({ restrito: false, itens: r.rows.map(bic.comDoc) });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/imovel/:id/pessoas', bic.exigirTecnico, async (req, res) => {
  const ibge = req.ibge, id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    const b = req.body || {}, papel = String(b.papel || 'proprietario');
    if (!bic.PAPEIS.includes(papel)) throw erroHttp(400, 'papel inválido');
    let perc = null;
    if (b.percentual != null && b.percentual !== '') { perc = Number(String(b.percentual).replace(',', '.')); if (!Number.isFinite(perc) || perc <= 0 || perc > 100) throw erroHttp(400, 'o percentual vai de 0,001 a 100'); }
    const obs = texto(b.observacao, 300);
    const nova = b.pessoa_id == null ? P.conferirPessoa(b.pessoa) : null, pidPedido = b.pessoa_id == null ? null : idDe(b.pessoa_id);
    if (b.pessoa_id != null && pidPedido == null) throw erroHttp(400, 'pessoa inválida');
    if (!(await imovelAtivo(ibge, id))) throw erroHttp(404, 'imóvel rural não encontrado');
    const r = await cad._h.transacao(async q => {
      let pid = pidPedido;
      if (nova) {
        const ins = await q(`INSERT INTO cad_pessoas (cod_ibge, tipo, nome, cpf_cnpj, email, telefone, endereco, observacao, criado_por_email, atualizado_por_email)
                             VALUES ($1::int, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`, [ibge, nova.tipo, nova.nome, nova.cpf_cnpj, nova.email, nova.telefone, nova.endereco, nova.observacao, req.usuario.email]);
        pid = Number(ins.rows[0].id); await bic.anotar(q, ibge, req.usuario, 'incluiu pessoa', 'pessoa ' + pid);
      } else {
        const ex = await q(`SELECT 1 FROM cad_pessoas WHERE id = $1::bigint AND cod_ibge = $2::int AND excluido_em IS NULL`, [pid, ibge]);
        if (!ex.rows.length) throw erroHttp(404, 'pessoa não encontrada neste município');
      }
      const ja = await q(`SELECT 1 FROM rur_imovel_pessoas WHERE cod_ibge = $1 AND imovel_id = $2 AND pessoa_id = $3 AND papel = $4 AND encerrado_em IS NULL`, [ibge, id, pid, papel]);
      if (ja.rows.length) throw erroHttp(409, 'essa pessoa já está ligada a este imóvel com esse papel');
      if (perc != null && ['proprietario', 'coproprietario'].includes(papel)) {
        const s = await q(`SELECT coalesce(sum(percentual), 0)::float8 AS s FROM rur_imovel_pessoas WHERE cod_ibge = $1 AND imovel_id = $2 AND encerrado_em IS NULL AND papel IN ('proprietario', 'coproprietario')`, [ibge, id]);
        if (s.rows[0].s + perc > 100.0005) throw erroHttp(409, 'a soma dos percentuais dos proprietários passaria de 100% (já há ' + String(s.rows[0].s).replace('.', ',') + '%)');
      }
      const v = await q(`INSERT INTO rur_imovel_pessoas (cod_ibge, imovel_id, pessoa_id, papel, percentual, observacao, criado_por_email) VALUES ($1, $2, $3, $4, $5::numeric, $6, $7) RETURNING id`, [ibge, id, pid, papel, perc, obs, req.usuario.email]);
      await bic.anotar(q, ibge, req.usuario, 'ligou pessoa ao imóvel rural', 'imóvel rural ' + id + ', pessoa ' + pid);
      return { vinculo_id: Number(v.rows[0].id), pessoa_id: pid };
    });
    res.status(201).json(Object.assign({ ok: true }, r));
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/imovel/:id/pessoas/:vid', bic.exigirTecnico, async (req, res) => {
  const ibge = req.ibge, id = idDe(req.params.id), vid = idDe(req.params.vid);
  if (id == null || vid == null) return res.status(400).json({ erro: 'vínculo inválido' });
  try {
    const r = await db.query(`UPDATE rur_imovel_pessoas SET encerrado_em = now(), encerrado_por_email = $4 WHERE id = $1 AND cod_ibge = $2 AND imovel_id = $3 AND encerrado_em IS NULL RETURNING pessoa_id`, [vid, ibge, id, req.usuario.email]);
    if (!r.rows.length) return res.status(404).json({ erro: 'vínculo não encontrado' });
    await bic.anotar(null, ibge, req.usuario, 'retirou pessoa do imóvel rural', 'imóvel rural ' + id + ', pessoa ' + r.rows[0].pessoa_id);
    res.json({ ok: true });
  } catch (e) { falha(res, e); }
});

/* ── categorias (zoneamento do valor da terra nua) ────────────────────── */
const COLS_CAT = `c.id, c.nome, c.vtn_ha, c.tributavel, c.aproveitavel, c.utilizada, c.cor, c.fonte, c.observacao, c.atualizado_por_email, c.atualizado_em`;
const catSaida = r => Object.assign({}, r, { id: Number(r.id), vtn_ha: Number(r.vtn_ha) });
router.get('/:ibge/categorias', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const epsg = await epsgDe(ibge);
    const { rows } = await db.query(`SELECT ${COLS_CAT}, (SELECT count(*)::int FROM rur_usos u WHERE u.categoria_id = c.id AND u.excluido_em IS NULL) AS usos,
                                            (SELECT coalesce(sum(extensions.ST_Area(extensions.ST_Transform(u.geom, $2::int))), 0) / 10000 FROM rur_usos u WHERE u.categoria_id = c.id AND u.excluido_em IS NULL) AS area_ha
                                       FROM rur_categorias c WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL ORDER BY c.nome`, [ibge, epsg]);
    res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => Object.assign(catSaida(r), { area_ha: r4(r.area_ha) })) });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/categorias', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const o = I.conferirCategoria(req.body);
    const { rows } = await db.query(`INSERT INTO rur_categorias (cod_ibge, nome, vtn_ha, tributavel, aproveitavel, utilizada, cor, fonte, observacao, criado_por_email, atualizado_por_email)
                                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`, [ibge, o.nome, o.vtn_ha, o.tributavel, o.aproveitavel, o.utilizada, o.cor, o.fonte, o.observacao, quem(req)]);
    res.status(201).json(Object.assign({ id: Number(rows[0].id) }, o));
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/categoria/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'categoria inválida' });
  try {
    const o = I.conferirCategoria(req.body);
    const { rows } = await db.query(`UPDATE rur_categorias SET nome = $3, vtn_ha = $4, tributavel = $5, aproveitavel = $6, utilizada = $7, cor = $8, fonte = $9, observacao = $10, atualizado_por_email = $11, atualizado_em = now()
                                      WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, o.nome, o.vtn_ha, o.tributavel, o.aproveitavel, o.utilizada, o.cor, o.fonte, o.observacao, quem(req)]);
    if (!rows[0]) return res.status(404).json({ erro: 'categoria não encontrada' });
    res.json(Object.assign({ id }, o));
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/categoria/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'categoria inválida' });
  try {
    const m = motivoDe(req.body);
    const u = await db.query(`SELECT count(*)::int AS n FROM rur_usos WHERE cod_ibge = $1 AND categoria_id = $2 AND excluido_em IS NULL`, [ibge, id]);
    if (u.rows[0].n) throw erroHttp(409, 'há ' + u.rows[0].n + ' geometria(s) de uso do solo nesta categoria: mude ou exclua antes');
    const { rows } = await db.query(`UPDATE rur_categorias SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), m]);
    if (!rows[0]) return res.status(404).json({ erro: 'categoria não encontrada' });
    res.json({ id, excluida: true });
  } catch (e) { falha(res, e); }
});

/* ── geometrias de uso do solo ────────────────────────────────────────── */
async function categoriaAtiva(ibge, id) { const r = await db.query(`SELECT 1 FROM rur_categorias WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id]); return r.rows.length > 0; }
/** os usos do solo não se sobrepõem (cada pedaço de terra numa categoria só) */
async function semSobreporUso(ibge, geo, epsg, menos) {
  const r = await db.query(`SELECT u.id, c.nome FROM rur_usos u JOIN rur_categorias c ON c.id = u.categoria_id, (SELECT ${GEO(1)} AS g) x
                             WHERE u.cod_ibge = $2 AND u.excluido_em IS NULL AND u.id <> $3 AND u.geom OPERATOR(extensions.&&) x.g
                               AND extensions.ST_Area(extensions.ST_Transform(extensions.ST_Intersection(u.geom, x.g), $4::int)) > ${SOBREPOSICAO_M2} ORDER BY u.id LIMIT 1`, [geo, ibge, menos || 0, epsg]);
  if (r.rows[0]) throw erroHttp(409, 'o desenho se sobrepõe ao uso do solo nº ' + r.rows[0].id + ' (' + r.rows[0].nome + '): cada área fica numa categoria só');
}
router.get('/:ibge/usos', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const epsg = await epsgDe(ibge), params = [ibge, epsg], bb = bboxDe(req.query, params, 'u.geom');
    const { rows } = await db.query(`SELECT u.id, u.descricao, c.id AS categoria_id, c.nome, c.cor, c.vtn_ha, c.tributavel, c.aproveitavel, c.utilizada,
                                            extensions.ST_Area(extensions.ST_Transform(u.geom, $2::int)) / 10000 AS area_ha, extensions.ST_AsGeoJSON(u.geom, 7)::json AS geometry
                                       FROM rur_usos u JOIN rur_categorias c ON c.id = u.categoria_id WHERE u.cod_ibge = $1 AND u.excluido_em IS NULL${bb} ORDER BY u.id LIMIT ${MAX_FEICOES + 1}`, params);
    res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', truncado: rows.length > MAX_FEICOES, features: rows.slice(0, MAX_FEICOES).map(r => ({ type: 'Feature', geometry: r.geometry,
      properties: { id: Number(r.id), descricao: r.descricao, categoria_id: Number(r.categoria_id), categoria: r.nome, cor: r.cor, vtn_ha: Number(r.vtn_ha), tributavel: r.tributavel, aproveitavel: r.aproveitavel, utilizada: r.utilizada, area_ha: r4(r.area_ha) } })) });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/usos', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, cid = idDe(c.categoria_id); if (cid == null) throw erroHttp(400, 'escolha a categoria do valor da terra nua');
    const geo = geoDe(c.geometry), epsg = await epsgDe(ibge);
    if (!(await categoriaAtiva(ibge, cid))) throw erroHttp(404, 'categoria não encontrada');
    const area = await conferirGeo(q0, geo, epsg); await semSobreporUso(ibge, geo, epsg, 0);
    const { rows } = await db.query(`INSERT INTO rur_usos (cod_ibge, categoria_id, descricao, geom, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, ${GEO(4)}, $5, $5) RETURNING id`, [ibge, cid, texto(c.descricao, 200), geo, quem(req)]);
    res.status(201).json({ id: Number(rows[0].id), area_ha: r4(area / 10000) });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/uso/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'uso do solo inválido' });
  try {
    const c = req.body || {}, cid = idDe(c.categoria_id); if (cid == null) throw erroHttp(400, 'escolha a categoria do valor da terra nua');
    if (!(await categoriaAtiva(ibge, cid))) throw erroHttp(404, 'categoria não encontrada');
    const geo = c.geometry == null ? null : geoDe(c.geometry), epsg = await epsgDe(ibge);
    if (geo) { await conferirGeo(q0, geo, epsg); await semSobreporUso(ibge, geo, epsg, id); }
    const { rows } = await db.query(`UPDATE rur_usos SET categoria_id = $3, descricao = $4, geom = COALESCE(${GEO(5)}, geom), atualizado_por_email = $6, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`,
      [ibge, id, cid, texto(c.descricao, 200), geo, quem(req)]);
    if (!rows[0]) return res.status(404).json({ erro: 'uso do solo não encontrado' });
    res.json({ id });
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/uso/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'uso do solo inválido' });
  try {
    const m = motivoDe(req.body);
    const { rows } = await db.query(`UPDATE rur_usos SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), m]);
    if (!rows[0]) return res.status(404).json({ erro: 'uso do solo não encontrado' });
    res.json({ id, excluido: true });
  } catch (e) { falha(res, e); }
});

/* ── faixas e alíquotas ───────────────────────────────────────────────── */
async function configDe(ibge) {
  const { rows } = await db.query(`SELECT faixas_area, faixas_gu, aliquotas, valor_minimo, base_legal, observacao, atualizado_por_email, atualizado_em FROM rur_itr_config WHERE cod_ibge = $1`, [ibge]);
  const r = rows[0]; if (!r || !(r.faixas_area || []).length) return null;
  return Object.assign({}, r, { valor_minimo: r.valor_minimo == null ? null : Number(r.valor_minimo) });
}
router.get('/:ibge/itr/config', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.set('Cache-Control', 'no-store').json({ config: await configDe(ibge) }); } catch (e) { falha(res, e); }
});
router.put('/:ibge/itr/config', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const o = I.conferirConfig(req.body);
    await db.query(`INSERT INTO rur_itr_config (cod_ibge, faixas_area, faixas_gu, aliquotas, valor_minimo, base_legal, observacao, atualizado_por_email, atualizado_em) VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6, $7, $8, now())
                    ON CONFLICT (cod_ibge) DO UPDATE SET faixas_area = EXCLUDED.faixas_area, faixas_gu = EXCLUDED.faixas_gu, aliquotas = EXCLUDED.aliquotas, valor_minimo = EXCLUDED.valor_minimo,
                                                         base_legal = EXCLUDED.base_legal, observacao = EXCLUDED.observacao, atualizado_por_email = EXCLUDED.atualizado_por_email, atualizado_em = now()`,
      [ibge, JSON.stringify(o.faixas_area), JSON.stringify(o.faixas_gu), JSON.stringify(o.aliquotas), o.valor_minimo, o.base_legal, o.observacao, quem(req)]);
    res.json({ config: await configDe(ibge) });
  } catch (e) { falha(res, e); }
});

/* ── cálculo do ITR ───────────────────────────────────────────────────── */
/** área e uso do solo dentro da geometria (texto GeoJSON) e o cálculo */
async function itrDaGeo(ibge, geo, epsg) {
  const a = await db.query(`SELECT extensions.ST_Area(extensions.ST_Transform(${GEO(1)}, $2::int)) / 10000 AS ha`, [geo, epsg]);
  const p = await db.query(`WITH x AS (SELECT ${GEO(1)} AS g)
    SELECT c.id, c.nome, c.cor, c.vtn_ha, c.tributavel, c.aproveitavel, c.utilizada,
           sum(extensions.ST_Area(extensions.ST_Transform(extensions.ST_Intersection(u.geom, x.g), $3::int))) / 10000 AS ha
      FROM rur_usos u JOIN rur_categorias c ON c.id = u.categoria_id AND c.excluido_em IS NULL, x
     WHERE u.cod_ibge = $2 AND u.excluido_em IS NULL AND u.geom OPERATOR(extensions.&&) x.g AND extensions.ST_Intersects(u.geom, x.g)
     GROUP BY c.id, c.nome, c.cor, c.vtn_ha, c.tributavel, c.aproveitavel, c.utilizada`, [geo, ibge, epsg]);
  const config = await configDe(ibge);
  const calculo = I.calcular({ area_total_ha: Number(a.rows[0].ha), config,
    partes: p.rows.filter(r => Number(r.ha) > 0).map(r => ({ categoria: { id: Number(r.id), nome: r.nome, cor: r.cor, vtn_ha: Number(r.vtn_ha), tributavel: r.tributavel, aproveitavel: r.aproveitavel, utilizada: r.utilizada }, area_ha: Number(r.ha) })) });
  return { calculo, config: config ? { faixas_area: config.faixas_area, faixas_gu: config.faixas_gu, valor_minimo: config.valor_minimo, base_legal: config.base_legal } : null, calculado_em: new Date().toISOString() };
}
router.get('/:ibge/imovel/:id/itr', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    const epsg = await epsgDe(ibge);
    const im = await db.query(`SELECT id, codigo, denominacao, extensions.ST_AsGeoJSON(geom)::text AS geo FROM rur_imoveis WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id]);
    if (!im.rows[0]) return res.status(404).json({ erro: 'imóvel rural não encontrado' });
    const r = await itrDaGeo(ibge, im.rows[0].geo, epsg);
    res.set('Cache-Control', 'no-store').json(Object.assign({ imovel: { id, codigo: im.rows[0].codigo, denominacao: im.rows[0].denominacao } }, r));
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/itr/simular', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const geo = geoDe((req.body || {}).geometry), epsg = await epsgDe(ibge);
    await conferirGeo(q0, geo, epsg);
    res.set('Cache-Control', 'no-store').json(Object.assign({ simulacao: true, gravado: false }, await itrDaGeo(ibge, geo, epsg)));
  } catch (e) { falha(res, e); }
});

/* ── cálculo em massa (Planalto nº 231) e planilha (nº 232) ───────────── */
const MAX_MASSA = 20000;
/** ITR de todos os imóveis rurais ativos do município, com o resumo por uso do solo e os totais (itr.massa) */
async function massaDe(ibge) {
  const epsg = await epsgDe(ibge);
  const im = await db.query(`SELECT i.id, i.codigo, i.denominacao, i.nirf_cib, i.incra_sncr, i.ccir, i.sigef, i.car_codigo, i.car_situacao, i.localidade,
                                    extensions.ST_Area(extensions.ST_Transform(i.geom, $2::int)) / 10000 AS ha
                               FROM rur_imoveis i WHERE i.cod_ibge = $1 AND i.excluido_em IS NULL ORDER BY lower(i.codigo), i.id LIMIT ${MAX_MASSA + 1}`, [ibge, epsg]);
  if (im.rows.length > MAX_MASSA) throw erroHttp(413, 'mais de ' + MAX_MASSA + ' imóveis rurais: o cálculo em massa vai até ' + MAX_MASSA);
  const p = await db.query(`SELECT i.id AS imovel_id, c.id, c.nome, c.cor, c.vtn_ha, c.tributavel, c.aproveitavel, c.utilizada,
                                   sum(extensions.ST_Area(extensions.ST_Transform(extensions.ST_Intersection(u.geom, i.geom), $2::int))) / 10000 AS ha
                              FROM rur_imoveis i
                              JOIN rur_usos u ON u.cod_ibge = i.cod_ibge AND u.excluido_em IS NULL AND u.geom OPERATOR(extensions.&&) i.geom AND extensions.ST_Intersects(u.geom, i.geom)
                              JOIN rur_categorias c ON c.id = u.categoria_id AND c.excluido_em IS NULL
                             WHERE i.cod_ibge = $1 AND i.excluido_em IS NULL
                             GROUP BY i.id, c.id, c.nome, c.cor, c.vtn_ha, c.tributavel, c.aproveitavel, c.utilizada`, [ibge, epsg]);
  const partes = new Map();
  p.rows.forEach(r => { if (!(Number(r.ha) > 0)) return; const k = Number(r.imovel_id); if (!partes.has(k)) partes.set(k, []);
    partes.get(k).push({ categoria: { id: Number(r.id), nome: r.nome, cor: r.cor, vtn_ha: Number(r.vtn_ha), tributavel: r.tributavel, aproveitavel: r.aproveitavel, utilizada: r.utilizada }, area_ha: Number(r.ha) }); });
  const config = await configDe(ibge);
  const itens = im.rows.map(r => ({ imovel: { id: Number(r.id), codigo: r.codigo, denominacao: r.denominacao, nirf_cib: r.nirf_cib, incra_sncr: r.incra_sncr, ccir: r.ccir, sigef: r.sigef, car_codigo: r.car_codigo, car_situacao: r.car_situacao, localidade: r.localidade },
                                    calculo: I.calcular({ area_total_ha: Number(r.ha), partes: partes.get(Number(r.id)) || [], config }) }));
  const resumo = I.massa(itens), avisos = [];
  if (!config) avisos.push('as faixas e as alíquotas do ITR não foram cadastradas: o imposto não é calculado');
  if (!itens.length) avisos.push('nenhum imóvel rural cadastrado');
  return Object.assign({ cod_ibge: ibge, epsg, calculado_em: new Date().toISOString(), avisos, itens,
    config: config ? { faixas_area: config.faixas_area, faixas_gu: config.faixas_gu, valor_minimo: config.valor_minimo, base_legal: config.base_legal, atualizado_em: config.atualizado_em } : null }, resumo);
}
router.get('/:ibge/itr/massa', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.set('Cache-Control', 'no-store').json(await massaDe(ibge)); } catch (e) { falha(res, e); }
});
const faixaTxt = (f, un) => { if (!f) return ''; const n = v => String(v).replace('.', ','); return f.indice === 0 && f.de === 0 ? (f.ate == null ? 'qualquer' : 'até ' + n(f.ate) + un) : 'mais de ' + n(f.de) + un + (f.ate == null ? '' : ' até ' + n(f.ate) + un); };
/** planilha .xlsx do cálculo em massa: resumo, uso do solo, imóveis e imóveis por uso do solo */
function planilhaMassa(m, quemPediu) {
  const dt = new Date(m.calculado_em), quando = dt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const t = m.totais, cab = ['Cálculo do ITR em massa — SGA', 'Município (código IBGE): ' + m.cod_ibge, 'Calculado em ' + quando + (quemPediu ? ' por ' + quemPediu : ''),
    'Áreas no plano UTM (EPSG:' + m.epsg + '). Definições da Lei nº 9.393/1996, arts. 10 e 11; categorias, faixas e alíquotas cadastradas no SGA' + (m.config && m.config.base_legal ? ' (' + m.config.base_legal + ')' : '') + '.'];
  const num = (v, tipo) => ({ v: v == null ? null : Number(v), tipo });
  const resumo = [['Imóveis rurais', num(t.imoveis, 'int')], ['Com o ITR calculado', num(t.calculados, 'int')], ['Sem cálculo (falta faixa ou alíquota)', num(t.sem_calculo, 'int')],
    ['Com aviso', num(t.com_aviso, 'int')], ['Com o valor mínimo', num(t.minimo_aplicado, 'int')], ['Área total (ha)', num(t.area_total_ha, 'num4')], ['Área tributável (ha)', num(t.area_tributavel_ha, 'num4')],
    ['Área aproveitável (ha)', num(t.area_aproveitavel_ha, 'num4')], ['Área efetivamente utilizada (ha)', num(t.area_utilizada_ha, 'num4')], ['VTN (R$)', num(t.vtn, 'num2')], ['VTN tributável (R$)', num(t.vtnt, 'num2')],
    ['ITR total (R$)', num(t.itr, 'num2')], ['Valor mínimo do imposto (R$)', m.config && m.config.valor_minimo != null ? num(m.config.valor_minimo, 'num2') : 'não cadastrado']]
    .concat((m.avisos || []).map(a => ['Aviso', a]));
  const sim = v => (v == null ? '' : v ? 'sim' : 'não');
  const uso = m.uso_do_solo.map(u => [u.nome, u.vtn_ha, sim(u.tributavel), sim(u.aproveitavel), sim(u.utilizada), u.imoveis, u.area_ha, u.area_tributavel_ha, u.vtn, u.itr_rateado]);
  uso.push(['Total', null, '', '', '', t.imoveis, m.uso_do_solo.reduce((s, u) => s + u.area_ha, 0), t.area_tributavel_ha, t.vtn, t.itr]);
  const imv = m.itens.map(({ imovel: i, calculo: c }) => [i.codigo, i.denominacao, i.nirf_cib, i.incra_sncr, i.car_codigo, i.sigef, c.area_total_ha, c.area_tributavel_ha, c.area_aproveitavel_ha, c.area_utilizada_ha,
    c.gu_pct, c.vtn, c.vtnt, faixaTxt(c.faixa_area, ' ha'), faixaTxt(c.faixa_gu, '%'), c.aliquota_pct, c.itr_calculado, c.itr, c.minimo_aplicado ? 'sim' : 'não', (c.avisos || []).join(' · ')]);
  const det = []; m.itens.forEach(({ imovel: i, calculo: c }) => { (c.por_categoria || []).forEach(x => det.push([i.codigo, x.nome, x.area_ha, x.vtn_ha, x.vtn, sim(x.tributavel), sim(x.aproveitavel), sim(x.utilizada)]));
    if (c.area_sem_uso_ha > 0) det.push([i.codigo, 'sem uso do solo desenhado', c.area_sem_uso_ha, null, null, '', '', '']); });
  return X.planilha({ autor: 'SGA — Cidades Acolhedoras', folhas: [
    { nome: 'Resumo', antes: cab, colunas: [{ titulo: 'Item', largura: 40 }, { titulo: 'Valor', largura: 22 }], linhas: resumo },
    { nome: 'Uso do solo', antes: [cab[0], 'Resumo por uso do solo (categoria do valor da terra nua). O ITR rateado divide o imposto de cada imóvel entre as categorias dele na proporção do VTN de cada uma.'],
      colunas: [{ titulo: 'Uso do solo (categoria)', largura: 30 }, { titulo: 'VTN (R$/ha)', tipo: 'num2', largura: 13 }, { titulo: 'Tributável', largura: 11 }, { titulo: 'Aproveitável', largura: 12 }, { titulo: 'Efetivamente utilizada', largura: 12 },
                { titulo: 'Imóveis', tipo: 'int', largura: 9 }, { titulo: 'Área (ha)', tipo: 'num4', largura: 14 }, { titulo: 'Área tributável (ha)', tipo: 'num4', largura: 14 }, { titulo: 'VTN (R$)', tipo: 'num2', largura: 16 }, { titulo: 'ITR rateado (R$)', tipo: 'num2', largura: 16 }], linhas: uso },
    { nome: 'Imóveis', antes: [cab[0], cab[2]],
      colunas: [{ titulo: 'Código', largura: 14 }, { titulo: 'Denominação', largura: 26 }, { titulo: 'NIRF/CIB', largura: 14 }, { titulo: 'INCRA (SNCR)', largura: 18 }, { titulo: 'CAR', largura: 30 }, { titulo: 'SIGEF', largura: 26 },
                { titulo: 'Área total (ha)', tipo: 'num4' }, { titulo: 'Área tributável (ha)', tipo: 'num4' }, { titulo: 'Área aproveitável (ha)', tipo: 'num4' }, { titulo: 'Área utilizada (ha)', tipo: 'num4' }, { titulo: 'GU', tipo: 'pct2', largura: 10 },
                { titulo: 'VTN (R$)', tipo: 'num2', largura: 16 }, { titulo: 'VTN tributável (R$)', tipo: 'num2', largura: 16 }, { titulo: 'Faixa de área', largura: 18 }, { titulo: 'Faixa de GU', largura: 16 }, { titulo: 'Alíquota', tipo: 'pct2', largura: 10 },
                { titulo: 'ITR calculado (R$)', tipo: 'num2', largura: 15 }, { titulo: 'ITR (R$)', tipo: 'num2', largura: 15 }, { titulo: 'Valor mínimo aplicado', largura: 10 }, { titulo: 'Avisos', largura: 60 }], linhas: imv },
    { nome: 'Imóveis por uso do solo', antes: [cab[0], cab[2]],
      colunas: [{ titulo: 'Código do imóvel', largura: 16 }, { titulo: 'Uso do solo (categoria)', largura: 30 }, { titulo: 'Área (ha)', tipo: 'num4' }, { titulo: 'VTN (R$/ha)', tipo: 'num2' }, { titulo: 'VTN (R$)', tipo: 'num2', largura: 16 },
                { titulo: 'Tributável', largura: 11 }, { titulo: 'Aproveitável', largura: 12 }, { titulo: 'Efetivamente utilizada', largura: 12 }], linhas: det },
  ] });
}
router.get('/:ibge/itr/massa.xlsx', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const m = await massaDe(ibge), buf = planilhaMassa(m, quem(req)), dia = m.calculado_em.slice(0, 10);
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="itr_em_massa_' + ibge + '_' + dia + '.xlsx"', 'Cache-Control': 'no-store',
              'Access-Control-Expose-Headers': 'Content-Disposition' }).send(buf);                 // a tela é de outra origem: sem isto o nome do arquivo não chega a ela
  } catch (e) { falha(res, e); }
});

/* ── croqui de localização (Planalto nº 230) ──────────────────────────── */
/** o imóvel, o uso do solo e os imóveis vizinhos em volta, no plano UTM do município (metros), e o cálculo do ITR */
router.get('/:ibge/imovel/:id/croqui', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'imóvel inválido' });
  try {
    const epsg = await epsgDe(ibge);
    const im = await db.query(`WITH i AS (SELECT * FROM rur_imoveis WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL),
                                    p AS (SELECT i.id, extensions.ST_Transform(i.geom, $3::int) AS g FROM i),
                                    e AS (SELECT extensions.ST_Expand(extensions.ST_Envelope(p.g), greatest(extensions.ST_XMax(p.g) - extensions.ST_XMin(p.g), extensions.ST_YMax(p.g) - extensions.ST_YMin(p.g)) * 0.15 + 20) AS env FROM p)
      SELECT ${COLS_IM}, extensions.ST_Area(p.g) / 10000 AS area_ha, extensions.ST_Perimeter(p.g) AS perimetro_m, extensions.ST_AsGeoJSON(p.g, 2)::text AS geo, extensions.ST_AsGeoJSON(i.geom)::text AS geo4674,
             extensions.ST_X(extensions.ST_PointOnSurface(i.geom)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(i.geom)) AS lat,
             extensions.ST_XMin(e.env) AS x0, extensions.ST_YMin(e.env) AS y0, extensions.ST_XMax(e.env) AS x1, extensions.ST_YMax(e.env) AS y1
        FROM i JOIN p ON p.id = i.id, e`, [ibge, id, epsg]);
    const r = im.rows[0]; if (!r) return res.status(404).json({ erro: 'imóvel rural não encontrado' });
    const env = [Number(r.x0), Number(r.y0), Number(r.x1), Number(r.y1)], tol = Math.max(0.05, Math.hypot(env[2] - env[0], env[3] - env[1]) / 4000);
    const caixa = `extensions.ST_MakeEnvelope($3, $4, $5, $6, $2::int)`, caixa4674 = `extensions.ST_Transform(${caixa}, 4674)`;
    const usos = await db.query(`SELECT u.id, c.id AS categoria_id, c.nome, c.cor, c.vtn_ha,
                                        extensions.ST_AsGeoJSON(extensions.ST_SimplifyPreserveTopology(extensions.ST_Intersection(extensions.ST_Transform(u.geom, $2::int), ${caixa}), $7), 2)::text AS geo
                                   FROM rur_usos u JOIN rur_categorias c ON c.id = u.categoria_id AND c.excluido_em IS NULL
                                  WHERE u.cod_ibge = $1 AND u.excluido_em IS NULL AND u.geom OPERATOR(extensions.&&) ${caixa4674} LIMIT 2000`, [ibge, epsg, ...env, tol]);
    const viz = await db.query(`SELECT i.id, i.codigo, extensions.ST_AsGeoJSON(extensions.ST_SimplifyPreserveTopology(extensions.ST_Intersection(extensions.ST_Transform(i.geom, $2::int), ${caixa}), $7), 2)::text AS geo
                                  FROM rur_imoveis i WHERE i.cod_ibge = $1 AND i.excluido_em IS NULL AND i.id <> $8 AND i.geom OPERATOR(extensions.&&) ${caixa4674} LIMIT 200`, [ibge, epsg, ...env, tol, id]);
    const itr = await itrDaGeo(ibge, r.geo4674, epsg);
    const geo = t => { try { const g = JSON.parse(t); return g && g.coordinates && g.coordinates.length ? g : null; } catch (_) { return null; } };
    res.set('Cache-Control', 'no-store').json(Object.assign({
      epsg, envelope: env, emitido_em: new Date().toISOString(), emitido_por_email: quem(req),
      imovel: Object.assign(imSaida(Object.assign({}, r, { area_ha: undefined, perimetro_m: undefined, geo: undefined, geo4674: undefined, lon: undefined, lat: undefined, x0: undefined, y0: undefined, x1: undefined, y1: undefined })),
                            { area_ha: r4(r.area_ha), perimetro_m: r2(r.perimetro_m), geometry: geo(r.geo), ponto: { lon: Number(r.lon), lat: Number(r.lat) } }),
      usos: usos.rows.map(u => ({ id: Number(u.id), categoria_id: Number(u.categoria_id), nome: u.nome, cor: u.cor, vtn_ha: Number(u.vtn_ha), geometry: geo(u.geo) })).filter(u => u.geometry),
      vizinhos: viz.rows.map(v => ({ id: Number(v.id), codigo: v.codigo, geometry: geo(v.geo) })).filter(v => v.geometry),
    }, itr));
  } catch (e) { falha(res, e); }
});

/* ── importação de arquivo (SIGEF, CAR ou outro): polígonos com os dados de cada imóvel ─────── */
const MAX_IMPORTAR = 200, corpoGrande = express.json({ limit: '8mb' });
/**
 * POST /:ibge/imoveis/importar — só admin. { conferir: true|false, arquivo, feicoes: [{ geometry, campos: { codigo, ... } }] }
 * Cada feição vira um imóvel rural (os campos são os do imóvel; de que coluna vem cada um, quem escolhe é o administrador
 * na tela). Conferir: diz o que seria recusado e por quê, sem gravar. Gravar: inclui as que passam; as demais voltam com o motivo.
 */
router.post('/:ibge/imoveis/importar', exigirAdmin, corpoGrande, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, fs = c.feicoes, conferir = c.conferir !== false;
    if (!Array.isArray(fs) || !fs.length || fs.length > MAX_IMPORTAR) throw erroHttp(400, 'envie de 1 a ' + MAX_IMPORTAR + ' feições por chamada');
    const arquivo = texto(c.arquivo, 120), epsg = await epsgDe(ibge), vistos = new Set(), resultados = [];
    const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i] || {}, out = { indice: i, ok: false, avisos: [] };
      try {
        const o = imovelDe(f.campos || {}); out.codigo = o.codigo;
        const k = o.codigo.trim().toLowerCase(); if (vistos.has(k)) throw erroHttp(409, 'código repetido no arquivo'); vistos.add(k);
        const ja = await db.query(`SELECT 1 FROM rur_imoveis WHERE cod_ibge = $1 AND lower(btrim(codigo)) = $2 AND excluido_em IS NULL`, [ibge, k]);
        if (ja.rows.length) throw erroHttp(409, 'já existe imóvel rural com este código');
        const geo = geoDe(f.geometry), area = await conferirGeo(q0, geo, epsg);
        out.area_ha = r4(area / 10000);
        const sob = await sobrepostos(q0, ibge, geo, epsg, 0); if (sob.length) out.avisos.push('se sobrepõe a: ' + sob.join(', '));
        if (o.area_documental_ha != null && Math.abs(o.area_documental_ha - area / 10000) > Math.max(0.01, o.area_documental_ha * 0.05)) out.avisos.push('a área documental difere mais de 5% da área do desenho');
        if (!conferir) {
          const obs = ['Importado' + (arquivo ? ' do arquivo ' + arquivo : '') + ' em ' + hoje + '.', o.observacao].filter(Boolean).join(' ').slice(0, 2000);
          const { rows } = await db.query(`INSERT INTO rur_imoveis (cod_ibge, ${CAMPOS_IM.map(x => x[0]).join(', ')}, area_documental_ha, observacao, geom, criado_por_email, atualizado_por_email)
                                           VALUES ($1, ${CAMPOS_IM.map((_, j) => '$' + (j + 2)).join(', ')}, $${CAMPOS_IM.length + 2}, $${CAMPOS_IM.length + 3}, ${GEO(CAMPOS_IM.length + 4)}, $${CAMPOS_IM.length + 5}, $${CAMPOS_IM.length + 5}) RETURNING id`,
            [ibge, ...CAMPOS_IM.map(x => o[x[0]]), o.area_documental_ha, obs, geo, quem(req)]);
          out.id = Number(rows[0].id);
        }
        out.ok = true;
      } catch (e) {
        out.erro = e && e.status ? e.message : e && e.code === '23505' ? 'já existe imóvel rural com este código' : e && (e.code === 'XX000' || e.code === '22023') ? 'geometria inválida' : (console.error('[rural importar]', e && e.message), 'falha ao tratar esta feição');
        if (e && e.code === '42P01') throw e;
      }
      resultados.push(out);
    }
    res.json({ conferido: conferir, gravado: !conferir, incluidos: conferir ? 0 : resultados.filter(r => r.ok).length, aceitos: resultados.filter(r => r.ok).length, recusados: resultados.filter(r => !r.ok).length, resultados });
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports._itrDaGeo = itrDaGeo;
module.exports._massaDe = massaDe;
module.exports._planilhaMassa = planilhaMassa;

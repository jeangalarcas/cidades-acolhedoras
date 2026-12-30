/**
 * SGA — Pesquisa configurável do município (F072: Luiziana nº 162 a 165; Treze de Maio nº 152 a 155) · regras em server/pesquisas.js · tabela da migração
 * 2026-12-28_pesquisas.sql (sem ela, 503).
 *
 * /api/pesquisas (login):
 *   GET    /:ibge                    pesquisa · as pesquisas cujas camadas a pessoa vê, e se ela pode configurar
 *   GET    /:ibge/camadas            configuracao · as camadas que podem ser base de consulta, com os campos reais de cada uma
 *   POST   /:ibge                    configuracao · cria: { nome, camada, campos: [{ rotulo, campo, modo }], colunas: [{ rotulo, campo }] }
 *   PUT    /:ibge/pesquisa/:id       configuracao · regrava
 *   DELETE /:ibge/pesquisa/:id       configuracao
 *   POST   /:ibge/pesquisa/:id/buscar   pesquisa · { valores: [texto ou { de, ate }] }, na ordem dos campos → até 200 feições, com as colunas e a geometria
 *
 *   GET    /:ibge/bases             pesquisa · as camadas em que se pode procurar pelo entorno: [{ camada, nome, grupo }]
 *   POST   /:ibge/entorno           pesquisa · { camada, entorno: { geometry, raio (m, 0 a 5.000) } } → até 2.000 feições de qualquer camada, com os campos, a distância no plano UTM
 *                                   e a geometria (F074: Planalto nº 61)
 *
 * As camadas e os campos reais estão em server/camadasConsulta.js.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const P = require('../pesquisas');
const { camadasMun, camposReais, camadasComCampos, origemDe } = require('../camadasConsulta');
const cad = require('./cadastro');
const M = require('../cadastroMemorial');

const { erroHttp } = P, quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const COLS = 'id, nome, camada, campos, colunas, atualizado_por_email, atualizado_em', saida = r => Object.assign(r, { id: Number(r.id) });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cfg_pesquisas"/.test(e.message)) return res.status(503).json({ erro: 'a pesquisa configurável ainda não foi habilitada neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma pesquisa com esse nome neste município' });
  console.error('[pesquisas]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a pesquisa' });
}
const rota = (recurso, fn) => [exigirLogin, async (req, res) => {
  const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = Number(s);
  try {
    if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso));
    res.set('Cache-Control', 'no-store'); await fn(req, res, ibge);
  } catch (e) { falha(res, e); }
}];
const idDe = req => { if (!/^[1-9]\d{0,14}$/.test(req.params.id)) throw erroHttp(404, 'pesquisa não encontrada'); return req.params.id; };

async function daConfig(req, ibge) {
  const camada = P.texto((req.body || {}).camada), reais = await camposReais(ibge, camada, await camadasMun(req, ibge));
  if (!reais) throw erroHttp(400, 'escolha a camada em que a pesquisa procura');
  return P.conferir(Object.assign({}, req.body, { camada }), reais.map(c => c.campo));
}

router.get('/:ibge', rota('pesquisa', async (req, res, ibge) => {
  const mun = await camadasMun(req, ibge), { rows } = await db.query(`SELECT ${COLS} FROM cfg_pesquisas WHERE cod_ibge = $1 ORDER BY lower(nome)`, [ibge]);
  const configura = await PERM.pode(req, ibge, 'configuracao');
  // quem configura recebe também a pesquisa cuja camada foi excluída, para corrigir ou apagar
  res.json({ habilitado: true, configura, maximo: P.MAX_PESQUISAS, pesquisas: rows.map(r => Object.assign(saida(r), { disponivel: !r.camada.startsWith('mun:') || mun.has(r.camada) })).filter(r => configura || r.disponivel) });
}));

router.get('/:ibge/camadas', rota('configuracao', async (req, res, ibge) => {
  res.json({ modos: P.MODOS, max_campos: P.MAX_CAMPOS, max_colunas: P.MAX_COLUNAS, camadas: await camadasComCampos(req, ibge) });
}));

router.post('/:ibge', rota('configuracao', async (req, res, ibge) => {
  const d = await daConfig(req, ibge);
  if ((await db.query('SELECT count(*)::int AS n FROM cfg_pesquisas WHERE cod_ibge = $1', [ibge])).rows[0].n >= P.MAX_PESQUISAS) throw erroHttp(409, 'limite de ' + P.MAX_PESQUISAS + ' pesquisas por município');
  const { rows } = await db.query(`INSERT INTO cfg_pesquisas (cod_ibge, nome, camada, campos, colunas, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING ${COLS}`,
    [ibge, d.nome, d.camada, JSON.stringify(d.campos), JSON.stringify(d.colunas), quem(req)]);
  res.status(201).json(saida(rows[0]));
}));

router.put('/:ibge/pesquisa/:id', rota('configuracao', async (req, res, ibge) => {
  const id = idDe(req), d = await daConfig(req, ibge);
  const { rows } = await db.query(`UPDATE cfg_pesquisas SET nome = $3, camada = $4, campos = $5, colunas = $6, atualizado_por_email = $7, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`,
    [ibge, id, d.nome, d.camada, JSON.stringify(d.campos), JSON.stringify(d.colunas), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'pesquisa não encontrada');
  res.json(saida(rows[0]));
}));

router.delete('/:ibge/pesquisa/:id', rota('configuracao', async (req, res, ibge) => {
  const { rowCount } = await db.query('DELETE FROM cfg_pesquisas WHERE cod_ibge = $1 AND id = $2', [ibge, idDe(req)]);
  if (!rowCount) throw erroHttp(404, 'pesquisa não encontrada');
  res.json({ excluida: Number(req.params.id) });
}));

router.post('/:ibge/pesquisa/:id/buscar', rota('pesquisa', async (req, res, ibge) => {
  const c = (await db.query(`SELECT ${COLS} FROM cfg_pesquisas WHERE cod_ibge = $1 AND id = $2`, [ibge, idDe(req)])).rows[0]; if (!c) throw erroHttp(404, 'pesquisa não encontrada');
  const mun = await camadasMun(req, ibge), reais = await camposReais(ibge, c.camada, mun); if (!reais) throw erroHttp(404, 'a camada desta pesquisa não está disponível');
  // a camada pode ter mudado depois da configuração: um campo que saiu dela não vai para o SQL
  const fora = c.campos.concat(c.colunas).find(x => !reais.some(r => r.campo === x.campo)); if (fora) throw erroHttp(409, 'a camada não tem mais o campo “' + fora.rotulo + '”: a pesquisa precisa ser configurada de novo');
  const params = [ibge], param = v => '$' + params.push(v), { de, expr } = origemDe(c.camada, param);
  const conds = P.condicoes(c.campos, (req.body || {}).valores, expr, param), cols = c.colunas.map((x, i) => `${expr(x.campo)} AS c${i}`);
  const { rows } = await db.query(`SELECT t.id, ${cols.join(', ')}, extensions.ST_AsGeoJSON(t.geom, 7, 0) AS g, count(*) OVER ()::int AS total
      FROM ${de} AND ${conds.join(' AND ')} ORDER BY c0 NULLS LAST, t.id LIMIT ${P.MAX_RESULTADOS}`, params);
  res.json({ camada: c.camada, colunas: c.colunas.map(x => x.rotulo), total: rows.length ? rows[0].total : 0, itens: rows.map(r => ({ id: Number(r.id), valores: c.colunas.map((_, i) => r['c' + i]), geometria: JSON.parse(r.g) })) });
}));

/* ── feições de qualquer camada num entorno ────────────────────────────── */
const MAX_ENTORNO = 2000, MAX_CAMPOS_ENTORNO = 30, X = 'extensions.';
router.get('/:ibge/bases', rota('pesquisa', async (req, res, ibge) => {
  const mun = await camadasMun(req, ibge), camadas = [];
  for (const k of Object.keys(cad.CAMADAS)) if (await cad._temTabela(cad.CAMADAS[k].tabela)) camadas.push({ camada: 'cad:' + k, nome: PERM.CAMADAS_EDICAO[k].replace(/^./, x => x.toUpperCase()), grupo: 'Cadastro' });
  for (const [camada, c] of mun) camadas.push({ camada, nome: c.nome, grupo: 'Camadas do município' });
  res.json({ camadas });
}));
router.post('/:ibge/entorno', rota('pesquisa', async (req, res, ibge) => {
  const camada = P.texto((req.body || {}).camada), reais = await camposReais(ibge, camada, await camadasMun(req, ibge)); if (!reais) throw erroHttp(400, 'escolha a camada em que procurar');
  const ent = cad._h.lerEntorno((req.body || {}).entorno), utm = M.fusoUTM(ent.lon, ent.lat); if (!utm) throw erroHttp(422, 'área fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)');
  const params = [ibge], param = v => '$' + params.push(v), { de, expr } = origemDe(camada, param), campos = reais.slice(0, MAX_CAMPOS_ENTORNO), cols = campos.map((c, i) => `, ${expr(c.campo)} AS c${i}`).join('');
  const alvo = `${X}ST_SetSRID(${X}ST_GeomFromGeoJSON(${param(ent.g)}), 4674)`, epsg = param(utm.epsg) + '::int', raio = param(ent.raio) + '::float8', folga = param(ent.raio / 80000 + 0.00002) + '::float8';          // a folga em graus é só para o índice
  let r;
  try {
    r = (await db.query(`SELECT * FROM (SELECT t.id, ${X}ST_Distance(${X}ST_Transform(t.geom, ${epsg}), ${X}ST_Transform(${alvo}, ${epsg})) AS dist, ${X}ST_X(${X}ST_PointOnSurface(t.geom)) AS lon, ${X}ST_Y(${X}ST_PointOnSurface(t.geom)) AS lat, ${X}ST_AsGeoJSON(t.geom, 9)::json AS geometria${cols}
        FROM ${de} AND t.geom OPERATOR(${X}&&) ${X}ST_Expand(${alvo}, ${folga})) f WHERE dist <= ${raio} ORDER BY dist, id LIMIT ${MAX_ENTORNO + 1}`, params)).rows;
  } catch (e) { if (e.code === 'XX000' || e.code === '22023') throw erroHttp(400, 'entorno inválido: geometria não reconhecida'); throw e; }
  const truncado = r.length > MAX_ENTORNO;
  res.json({ camada, campos: campos.map(c => c.nome), total: Math.min(r.length, MAX_ENTORNO), truncado, limite: MAX_ENTORNO, src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S' },
    itens: r.slice(0, MAX_ENTORNO).map(x => ({ id: Number(x.id), distancia_m: Number(x.dist), lon: Number(x.lon), lat: Number(x.lat), valores: campos.map((_, i) => x['c' + i]), geometria: x.geometria })) });
}));

module.exports = router;

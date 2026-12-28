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
 * As camadas e os campos reais estão em server/camadasConsulta.js.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const P = require('../pesquisas');
const { camadasMun, camposReais, camadasComCampos, origemDe } = require('../camadasConsulta');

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

module.exports = router;

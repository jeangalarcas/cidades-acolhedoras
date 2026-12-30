/**
 * SGA — Painel de indicadores do município (F085 a F089: Luiziana nº 201 a 220; Treze de Maio nº 179 a 197) · regras em server/indicadores.js · tabela da
 * migração 2026-12-28_painel_indicadores.sql (sem ela, 503).
 *
 * /api/indicadores (login):
 *   GET    /:ibge                      pesquisa · as páginas (a principal primeiro), e se a pessoa pode configurar
 *   GET    /:ibge/camadas              configuracao · camadas e campos que um indicador pode usar, com os dos registros vinculados ("registros.<chave>")
 *   POST   /:ibge                      configuracao · cria a página: { nome, principal, secoes }
 *   POST   /:ibge/previa               configuracao · { indicador } → o resultado, sem gravar
 *   GET    /:ibge/pagina/:id           pesquisa · a página com o resultado de cada indicador
 *   PUT    /:ibge/pagina/:id           configuracao · regrava: { nome, principal, secoes, versao } (409 se outra pessoa gravou depois)
 *   DELETE /:ibge/pagina/:id           configuracao
 *   POST   /:ibge/pagina/:id/mapa      pesquisa · { versao, secao, indicador, grupo? } → as feições do resultado filtrado (até 2.000), de um grupo ou de todos
 *
 * Área e comprimento são medidos em SIRGAS 2000 / UTM, no fuso do centro da camada, como nas fichas do cadastro. Área só de polígonos; comprimento só de linhas.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const I = require('../indicadores');
const { NUMERO } = require('../pesquisas');
const { fusoUTM } = require('../cadastroMemorial');
const { camadasMun, camposReais, camadasComCampos, origemDe } = require('../camadasConsulta');

const { erroHttp } = I, quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null), REG = 'registros.';
const COLS = 'id, nome, principal, secoes, versao, atualizado_por_email, atualizado_em', saida = r => Object.assign(r, { id: Number(r.id) });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"pnl_paginas"/.test(e.message)) return res.status(503).json({ erro: 'o painel de indicadores ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: /principal/.test(e.constraint) ? 'outra página acabou de ser marcada como principal; tente de novo' : 'já existe uma página com esse nome neste município' });
  console.error('[indicadores]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o painel de indicadores' });
}
const rota = (recurso, fn) => [exigirLogin, async (req, res) => {
  const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = Number(s);
  try {
    if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso));
    res.set('Cache-Control', 'no-store'); await fn(req, res, ibge);
  } catch (e) { falha(res, e); }
}];
const naoHa = () => erroHttp(404, 'página não encontrada');
const idDe = req => { if (!/^[1-9]\d{0,14}$/.test(req.params.id)) throw naoHa(); return req.params.id; };
async function paginaDe(req, ibge) {
  const p = (await db.query(`SELECT ${COLS} FROM pnl_paginas WHERE cod_ibge = $1 AND id = $2`, [ibge, idDe(req)])).rows[0]; if (!p) throw naoHa();
  return saida(p);
}

/** campos dos registros vinculados às feições da camada do município: [{ campo: 'registros.<chave>', nome }] */
async function camposRegistros(camada) {
  if (!camada.startsWith('mun:')) return [];
  try {
    const { rows } = await db.query('SELECT DISTINCT k FROM cam_registros r CROSS JOIN LATERAL jsonb_object_keys(r.dados) AS k WHERE r.camada_id = $1 ORDER BY k LIMIT 200', [camada.slice(4)]);
    return rows.map(r => ({ campo: REG + r.k, nome: r.k + ' (registros)' }));
  } catch (e) { if (e.code === '42P01') return []; throw e; }
}
/** camposDe(camada): as chaves dos campos, ou null; lê cada camada uma vez por requisição */
async function leitor(req, ibge) {
  const mun = await camadasMun(req, ibge), lidas = new Map();
  return async camada => {
    if (!lidas.has(camada)) { const r = await camposReais(ibge, camada, mun, { bic: true }); lidas.set(camada, r && r.concat(await camposRegistros(camada)).map(c => c.campo)); }
    return lidas.get(camada);
  };
}

const camposDoFiltro = f => (f ? f.itens.flatMap(x => (x.itens ? camposDoFiltro(x) : [x.campo])) : []);
/** as linhas (id, g: grupo, v: valor) do indicador, com os parâmetros; semFiltro: a camada toda */
async function linhasDe(ibge, ind, semFiltro) {
  const params = [ibge], param = v => '$' + params.push(v), o = origemDe(ind.camada, param), m = ind.metrica, filtro = semFiltro ? null : ind.filtro;
  const usados = camposDoFiltro(filtro).concat(ind.grafico ? ind.grafico.grupo : [], m.campo || []), todos = ind.registros === 'todos' && usados.some(c => c.startsWith(REG));
  // todos os registros: uma linha por registro da feição; primeiro: o primeiro registro da feição em que o campo está preenchido
  const expr = c => {
    if (!c.startsWith(REG)) return o.expr(c);
    const k = param(c.slice(REG.length)) + '::text'; if (todos) return `(rg.dados ->> ${k})`;
    return `(SELECT r.dados ->> ${k} FROM cam_registros r WHERE r.feicao_id = t.id AND coalesce(btrim(r.dados ->> ${k}), '') <> '' ORDER BY r.id LIMIT 1)`;
  };
  let v = 'NULL::numeric';
  if (m.de === 'atributo') v = m.op === 'COUNT' ? `nullif(btrim(${expr(m.campo)}), '')` : NUMERO(expr(m.campo));
  if (m.de === 'area' || m.de === 'comprimento') {
    const p2 = [ibge], c = (await db.query(`SELECT extensions.ST_X(c) AS lon, extensions.ST_Y(c) AS lat FROM (SELECT extensions.ST_Centroid(extensions.ST_Extent(t.geom)::extensions.geometry) AS c FROM ${origemDe(ind.camada, x => '$' + p2.push(x)).de}) q`, p2)).rows[0];
    const utm = c && c.lon != null && fusoUTM(c.lon, c.lat); if (c && c.lon != null && !utm) throw erroHttp(422, 'camada fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)');
    const g = `extensions.ST_Transform(t.geom, ${param(utm ? utm.epsg : 31982)}::int)`;
    v = m.de === 'area' ? `CASE WHEN extensions.ST_Dimension(t.geom) = 2 THEN extensions.ST_Area(${g})::numeric END` : `CASE WHEN extensions.ST_Dimension(t.geom) = 1 THEN extensions.ST_Length(${g})::numeric END`;
  }
  const g = ind.grafico ? `nullif(btrim(${expr(ind.grafico.grupo)}), '')` : 'NULL::text', de = todos ? o.de.replace(' WHERE ', ' LEFT JOIN cam_registros rg ON rg.feicao_id = t.id WHERE ') : o.de;
  // uma linha por registro só vale para o valor que está no registro: o que é da feição não pode ser somado ou contado duas vezes
  const repete = todos && !(m.campo || '').startsWith(REG);
  return { sql: `SELECT ${repete ? 'DISTINCT ' : ''}t.id, ${g} AS g, ${v} AS v FROM ${de} AND ${I.filtroSql(filtro, expr, param)}`, params, param };
}
const agregado = m => (m.de === 'contagem' ? 'count(*)' : `${m.op}(v)`), num = v => (v == null ? null : Number(v));
/** card: { valor, feicoes, total? }; gráfico: { grupos: [{ nome, valor, feicoes }], n_grupos, total, feicoes } */
async function calcular(ibge, ind) {
  const m = ind.metrica, l = await linhasDe(ibge, ind);
  if (ind.tipo === 'card') {
    const r = (await db.query(`SELECT ${agregado(m)} AS valor, count(DISTINCT id)::int AS feicoes FROM (${l.sql}) x`, l.params)).rows[0], out = { valor: num(r.valor), feicoes: r.feicoes };
    if (ind.valores === 'percentual') { const s = await linhasDe(ibge, ind, true); out.total = num((await db.query(`SELECT ${agregado(m)} AS valor FROM (${s.sql}) x`, s.params)).rows[0].valor); }
    return out;
  }
  const g = ind.grafico, ordem = { maior: 'valor DESC NULLS LAST, g NULLS LAST', menor: 'valor ASC NULLS LAST, g NULLS LAST', nome: `${NUMERO('g')} NULLS LAST, lower(g) NULLS LAST, g` }[g.ordem];
  const { rows } = await db.query(`WITH x AS (${l.sql}), a AS (SELECT g, ${agregado(m)} AS valor, count(DISTINCT id)::int AS feicoes FROM x GROUP BY g)
      SELECT g, valor, feicoes, count(*) OVER ()::int AS n, sum(valor) OVER () AS total, (SELECT count(DISTINCT id)::int FROM x) AS todas FROM a ORDER BY ${ordem} LIMIT ${g.limite}`, l.params);
  const p = rows[0] || { n: 0, total: null, todas: 0 };
  return { grupos: rows.map(r => ({ nome: r.g, valor: num(r.valor), feicoes: r.feicoes })), n_grupos: p.n, total: m.op === 'COUNT' || m.op === 'SUM' ? num(p.total) : null, feicoes: p.todas };
}
/** o indicador gravado ainda vale? A camada pode ter saído ou mudado de campos depois */
async function conferido(ind, camposDe) {
  const reais = await camposDe(ind.camada); if (!reais) throw erroHttp(404, 'a camada deste indicador não está disponível');
  try { return I.conferirIndicador(ind, reais); } catch (e) { throw e.status ? erroHttp(409, 'a camada mudou e este indicador precisa ser configurado de novo') : e; }
}

router.get('/:ibge', rota('pesquisa', async (req, res, ibge) => {
  const { rows } = await db.query('SELECT id, nome, principal FROM pnl_paginas WHERE cod_ibge = $1 ORDER BY principal DESC, lower(nome)', [ibge]);
  res.json({ habilitado: true, configura: await PERM.pode(req, ibge, 'configuracao'), maximo: I.MAX_PAGINAS, paginas: rows.map(saida) });
}));

router.get('/:ibge/camadas', rota('configuracao', async (req, res, ibge) => {
  const camadas = await camadasComCampos(req, ibge, { bic: true }); for (const c of camadas) c.campos = c.campos.concat(await camposRegistros(c.camada));
  res.json({ operadores: I.OPERADORES, max_secoes: I.MAX_SECOES, max_indicadores: I.MAX_INDICADORES, max_condicoes: I.MAX_CONDICOES, max_grupos: I.MAX_GRUPOS, camadas });
}));

/** grava a página nova (id nulo) ou regrava; uma só principal por município */
async function gravar(req, res, ibge, id) {
  const p = await I.conferirPagina(req.body, await leitor(req, ibge)), cli = await db.connect();
  try {
    await cli.query('BEGIN');
    if (id == null && (await cli.query('SELECT count(*)::int AS n FROM pnl_paginas WHERE cod_ibge = $1', [ibge])).rows[0].n >= I.MAX_PAGINAS) throw erroHttp(409, 'limite de ' + I.MAX_PAGINAS + ' páginas por município');
    if (id != null) {
      const era = (await cli.query('SELECT versao FROM pnl_paginas WHERE cod_ibge = $1 AND id = $2 FOR UPDATE', [ibge, id])).rows[0]; if (!era) throw naoHa();
      if (era.versao !== (req.body || {}).versao) throw erroHttp(409, 'outra pessoa alterou esta página depois que você abriu; abra de novo para não perder a alteração dela');
    }
    if (p.principal) await cli.query('UPDATE pnl_paginas SET principal = false WHERE cod_ibge = $1 AND principal AND id IS DISTINCT FROM $2::bigint', [ibge, id]);
    const v = [ibge, p.nome, p.principal, JSON.stringify(p.secoes), quem(req)];
    const { rows } = id == null
      ? await cli.query(`INSERT INTO pnl_paginas (cod_ibge, nome, principal, secoes, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $5) RETURNING ${COLS}`, v)
      : await cli.query(`UPDATE pnl_paginas SET nome = $2, principal = $3, secoes = $4, atualizado_por_email = $5, atualizado_em = now(), versao = versao + 1 WHERE cod_ibge = $1 AND id = $6 RETURNING ${COLS}`, v.concat(id));
    await cli.query('COMMIT'); res.status(id == null ? 201 : 200).json(saida(rows[0]));
  } catch (e) { await cli.query('ROLLBACK').catch(() => {}); throw e; } finally { cli.release(); }
}
router.post('/:ibge', rota('configuracao', (req, res, ibge) => gravar(req, res, ibge, null)));
router.put('/:ibge/pagina/:id', rota('configuracao', (req, res, ibge) => gravar(req, res, ibge, idDe(req))));

router.post('/:ibge/previa', rota('configuracao', async (req, res, ibge) => {
  const b = (req.body || {}).indicador || {}, camada = I.texto(b.camada), reais = await (await leitor(req, ibge))(camada); if (!reais) throw erroHttp(400, 'escolha a camada do indicador');
  const ind = I.conferirIndicador(Object.assign({}, b, { camada }), reais);
  res.json({ indicador: ind, resultado: await calcular(ibge, ind) });
}));

router.get('/:ibge/pagina/:id', rota('pesquisa', async (req, res, ibge) => {
  const p = await paginaDe(req, ibge), camposDe = await leitor(req, ibge), configura = await PERM.pode(req, ibge, 'configuracao');
  for (const s of p.secoes) for (let k = 0; k < s.indicadores.length; k++) {
    const ind = s.indicadores[k];
    try { s.indicadores[k] = Object.assign({}, ind, { resultado: await calcular(ibge, await conferido(ind, camposDe)) }); }
    catch (e) {
      if (!e.status) console.error('[indicadores]', e.message);
      // quem não configura não recebe a configuração de uma camada que não vê
      s.indicadores[k] = Object.assign(configura ? Object.assign({}, ind) : { tipo: ind.tipo, titulo: ind.titulo }, { erro: e.status ? e.message : 'não foi possível calcular este indicador' });
    }
  }
  res.json(Object.assign(p, { configura }));
}));

router.delete('/:ibge/pagina/:id', rota('configuracao', async (req, res, ibge) => {
  const { rowCount } = await db.query('DELETE FROM pnl_paginas WHERE cod_ibge = $1 AND id = $2', [ibge, idDe(req)]); if (!rowCount) throw naoHa();
  res.json({ excluida: Number(req.params.id) });
}));

router.post('/:ibge/pagina/:id/mapa', rota('pesquisa', async (req, res, ibge) => {
  const p = await paginaDe(req, ibge), b = req.body || {}; if (b.versao !== p.versao) throw erroHttp(409, 'a página mudou; abra de novo');
  const s = Number.isInteger(b.secao) && p.secoes[b.secao], ind = s && Number.isInteger(b.indicador) && s.indicadores[b.indicador]; if (!ind) throw erroHttp(404, 'indicador não encontrado');
  const c = await conferido(ind, await leitor(req, ibge)), l = await linhasDe(ibge, c);
  const grupo = c.grafico && Object.hasOwn(b, 'grupo') ? ` WHERE g IS NOT DISTINCT FROM ${l.param(b.grupo == null ? null : I.texto(b.grupo))}::text` : '';
  const tabela = origemDe(c.camada, () => '').de.split(' ')[0];
  const { rows } = await db.query(`WITH x AS (SELECT DISTINCT id FROM (${l.sql}) y${grupo}) SELECT t.id, extensions.ST_AsGeoJSON(t.geom, 7, 0) AS g, (SELECT count(*)::int FROM x) AS total FROM ${tabela} t JOIN x ON x.id = t.id ORDER BY t.id LIMIT ${I.MAX_NO_MAPA}`, l.params);
  res.json({ titulo: c.titulo, camada: c.camada, total: rows.length ? rows[0].total : 0, itens: rows.map(r => ({ id: Number(r.id), geometria: JSON.parse(r.g) })) });
}));

module.exports = router;

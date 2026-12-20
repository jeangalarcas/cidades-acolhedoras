/**
 * SGA — Planta Genérica de Valores, etapa 2 (server/routes/pgvParametros.js), montado em /api/pgv.
 *
 * Parâmetros informados pelo administrador (o sistema não traz valor nenhum):
 *   GET    /:ibge/cub?referencia=AAAA-MM   · POST /:ibge/cub · PUT/DELETE /:ibge/cub/:id            CUB (R$/m²) e coeficiente
 *   GET    /:ibge/depreciacao             · POST /:ibge/depreciacao · PUT/DELETE /:ibge/depreciacao/:id   coeficientes
 *   GET    /:ibge/homogeneizacoes         · POST /:ibge/homogeneizacoes · PUT/DELETE /:ibge/homogeneizacao/:id   fórmulas
 *          (etapa 4: cada fórmula pode valer para tipos de imóvel — "tipos": [..] —, usada quando o cálculo pede "por tipo")
 *   POST   /:ibge/formula/conferir        confere a fórmula (sintaxe e nomes usados), sem gravar
 *   GET    /:ibge/config · PUT /:ibge/config   de onde vêm o IPTU atual, o uso e os dados das edificações; mês do CUB
 *   POST   /:ibge/iptu/simular            simulação de IPTU (usuário logado); NÃO grava nada nem lança imposto
 *   GET    /:ibge/tipologias              · POST /:ibge/tipologias · PUT/DELETE /:ibge/tipologia/:id   tipologias de amostra e
 *                                         os campos de cada uma (etapa 3; migração 2026-12-19_pgv_etapa3.sql)
 * Leitura com login; gravação só administrador; exclusão lógica com motivo. Tabelas: migração 2026-12-19_pgv_etapa2.sql.
 * Regras: server/formula.js, server/homogeneizacao.js e server/iptu.js.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const cad = require('./cadastro');
const bic = require('./bic');
const F = require('../formula');
const H = require('../homogeneizacao');
const I = require('../iptu');
const T = require('../tipologias');

const MAX_LOTES = 30000;
const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
function falha(res, e) {
  if (e instanceof F.FormulaErro) return res.status(400).json({ erro: 'fórmula: ' + e.message, posicao: e.posicao || null });
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.posicao ? { posicao: e.posicao } : {}));
  if (e && e.code === '42P01' && /"pgv_/.test(e.message || '')) return res.status(503).json({ erro: 'a etapa 2 da planta de valores ainda não foi habilitada neste ambiente', habilitado: false });
  if (e && e.code === '23505' && /pgv_cub_unico/.test(e.message || '')) return res.status(409).json({ erro: 'já existe CUB para este mês, tipologia, estrutura e padrão' });
  if (e && e.code === '42P01') return cad._falha(res, e);
  console.error('[pgv2]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar os parâmetros da planta de valores' });
}
const texto = (v, max) => { if (v == null) return null; const s = String(v).trim(); return s === '' ? null : s.slice(0, max); };
const numero = v => (v == null || String(v).trim() === '' ? null : H.numeroDe(typeof v === 'number' ? v : String(v).replace(/^R\$\s*/, '')));
function motivoDe(c) { const m = texto(c && c.motivo, 300); if (!m || m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)'); return m; }
/** "2026-11" ou "2026-11-01" → "2026-11-01" */
function mesDe(v, obrigatorio) {
  const s = String(v == null ? '' : v).trim();
  if (!s) { if (obrigatorio) throw erroHttp(400, 'informe o mês de referência (aaaa-mm)'); return null; }
  const m = /^(\d{4})-(\d{2})(?:-01)?$/.exec(s);
  if (!m || +m[1] < 2000 || +m[1] > 2100 || +m[2] < 1 || +m[2] > 12) throw erroHttp(400, 'mês de referência inválido (aaaa-mm)');
  return m[1] + '-' + m[2] + '-01';
}
const mesSaida = d => (d == null ? null : (d instanceof Date ? d.toISOString() : String(d)).slice(0, 7));
const quem = req => (req.usuario && req.usuario.email) || null;

/* ── CUB ──────────────────────────────────────────────────────────────── */
const COLS_CUB = `id, referencia, tipologia, estrutura, padrao, valor_m2, coeficiente, fonte, observacao, criado_por_email, criado_em`;
const cubSaida = r => ({ id: Number(r.id), referencia: mesSaida(r.referencia), tipologia: r.tipologia, estrutura: r.estrutura || '', padrao: r.padrao,
  valor_m2: Number(r.valor_m2), coeficiente: Number(r.coeficiente), fonte: r.fonte, observacao: r.observacao, criado_por_email: r.criado_por_email, criado_em: r.criado_em });
function cubDe(c) {
  const o = { referencia: mesDe(c.referencia, true), tipologia: texto(c.tipologia, 60), estrutura: texto(c.estrutura, 60) || '', padrao: texto(c.padrao, 60) };
  if (!o.tipologia) throw erroHttp(400, 'informe a tipologia (residencial, comercial, galpão…)');
  if (!o.padrao) throw erroHttp(400, 'informe o padrão da construção (baixo, normal, alto…)');
  o.valor_m2 = numero(c.valor_m2); if (!(o.valor_m2 > 0) || o.valor_m2 > 1e9) throw erroHttp(400, 'informe o valor do CUB em R$/m² (maior que zero)');
  o.coeficiente = c.coeficiente == null || String(c.coeficiente).trim() === '' ? 1 : numero(c.coeficiente);
  if (!(o.coeficiente > 0 && o.coeficiente <= 100)) throw erroHttp(400, 'coeficiente inválido (maior que zero; 1 = sem ajuste)');
  o.fonte = texto(c.fonte, 200); o.observacao = texto(c.observacao, 500);
  return o;
}
router.get('/:ibge/cub', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const ref = mesDe(req.query.referencia, false), p = [ibge];
    const { rows } = await db.query(`SELECT ${COLS_CUB} FROM pgv_cub WHERE cod_ibge = $1 AND excluido_em IS NULL ${ref ? 'AND referencia = $2' : ''}
                                     ORDER BY referencia DESC, tipologia, estrutura, padrao LIMIT 2000`, ref ? p.concat([ref]) : p);
    const refs = await db.query(`SELECT DISTINCT referencia FROM pgv_cub WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY referencia DESC`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ itens: rows.map(cubSaida), referencias: refs.rows.map(r => mesSaida(r.referencia)) });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/cub', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const o = cubDe(req.body || {});
    const { rows } = await db.query(`INSERT INTO pgv_cub (cod_ibge, referencia, tipologia, estrutura, padrao, valor_m2, coeficiente, fonte, observacao, criado_por_email)
                                     VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${COLS_CUB}`,
      [ibge, o.referencia, o.tipologia, o.estrutura, o.padrao, o.valor_m2, o.coeficiente, o.fonte, o.observacao, quem(req)]);
    res.status(201).json(cubSaida(rows[0]));
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/cub/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'linha do CUB inválida' });
  try {
    const o = cubDe(req.body || {});
    const { rows } = await db.query(`UPDATE pgv_cub SET referencia = $3::date, tipologia = $4, estrutura = $5, padrao = $6, valor_m2 = $7, coeficiente = $8, fonte = $9, observacao = $10
                                      WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_CUB}`,
      [ibge, id, o.referencia, o.tipologia, o.estrutura, o.padrao, o.valor_m2, o.coeficiente, o.fonte, o.observacao]);
    if (!rows[0]) return res.status(404).json({ erro: 'linha do CUB não encontrada' });
    res.json(cubSaida(rows[0]));
  } catch (e) { falha(res, e); }
});

/* ── depreciação ──────────────────────────────────────────────────────── */
const COLS_DEP = `id, conservacao, idade_de, idade_ate, coeficiente, fonte, observacao, criado_por_email, criado_em`;
const depSaida = r => ({ id: Number(r.id), conservacao: r.conservacao, idade_de: Number(r.idade_de), idade_ate: r.idade_ate == null ? null : Number(r.idade_ate),
  coeficiente: Number(r.coeficiente), fonte: r.fonte, observacao: r.observacao, criado_por_email: r.criado_por_email, criado_em: r.criado_em });
function depDe(c) {
  const inteiro = (v, nome) => { const s = String(v == null ? '' : v).trim(); if (!/^\d{1,3}$/.test(s) || +s > 500) throw erroHttp(400, nome + ' inválida (anos, de 0 a 500)'); return +s; };
  const o = { conservacao: texto(c.conservacao, 60) }; if (!o.conservacao) throw erroHttp(400, 'informe o estado de conservação');
  o.idade_de = inteiro(c.idade_de, 'idade inicial');
  o.idade_ate = c.idade_ate == null || String(c.idade_ate).trim() === '' ? null : inteiro(c.idade_ate, 'idade final');
  if (o.idade_ate != null && o.idade_ate < o.idade_de) throw erroHttp(400, 'a idade final é menor que a inicial');
  o.coeficiente = numero(c.coeficiente); if (o.coeficiente == null || !(o.coeficiente >= 0 && o.coeficiente <= 1)) throw erroHttp(400, 'coeficiente de depreciação inválido (de 0 a 1; 1 = sem depreciação)');
  o.fonte = texto(c.fonte, 200); o.observacao = texto(c.observacao, 500);
  return o;
}
async function gravarDep(ibge, o, id, email) {
  return cad._h.transacao(async q => {
    await q(`SELECT pg_advisory_xact_lock(hashtext('pgv_depreciacao'), $1::int)`, [ibge]);     // faixas conferidas sem corrida
    const atual = (await q(`SELECT ${COLS_DEP} FROM pgv_depreciacao WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])).rows.map(depSaida);
    const s = I.sobreposta(atual, o, id);
    if (s) throw erroHttp(409, 'a faixa de idade se sobrepõe à de ' + s.idade_de + (s.idade_ate == null ? ' anos em diante' : ' a ' + s.idade_ate + ' anos') + ' (' + s.conservacao + ')');
    const r = id == null
      ? await q(`INSERT INTO pgv_depreciacao (cod_ibge, conservacao, idade_de, idade_ate, coeficiente, fonte, observacao, criado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLS_DEP}`,
                [ibge, o.conservacao, o.idade_de, o.idade_ate, o.coeficiente, o.fonte, o.observacao, email])
      : await q(`UPDATE pgv_depreciacao SET conservacao = $3, idade_de = $4, idade_ate = $5, coeficiente = $6, fonte = $7, observacao = $8 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_DEP}`,
                [ibge, id, o.conservacao, o.idade_de, o.idade_ate, o.coeficiente, o.fonte, o.observacao]);
    if (!r.rows[0]) throw erroHttp(404, 'linha de depreciação não encontrada');
    return depSaida(r.rows[0]);
  });
}
router.get('/:ibge/depreciacao', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { const { rows } = await db.query(`SELECT ${COLS_DEP} FROM pgv_depreciacao WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY conservacao, idade_de LIMIT 2000`, [ibge]); res.set('Cache-Control', 'no-store').json({ itens: rows.map(depSaida) }); }
  catch (e) { falha(res, e); }
});
router.post('/:ibge/depreciacao', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.status(201).json(await gravarDep(ibge, depDe(req.body || {}), null, quem(req))); } catch (e) { falha(res, e); }
});
router.put('/:ibge/depreciacao/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'linha de depreciação inválida' });
  try { res.json(await gravarDep(ibge, depDe(req.body || {}), id, quem(req))); } catch (e) { falha(res, e); }
});

/* ── homogeneização ───────────────────────────────────────────────────── */
const COLS_HOM = `id, nome, formula, fatores, paradigma, observacao, criado_por_email, criado_em, atualizado_por_email, atualizado_em`;
const homSaida = r => ({ id: Number(r.id), nome: r.nome, formula: r.formula, fatores: r.fatores || {}, paradigma: r.paradigma || {}, observacao: r.observacao,
  criado_por_email: r.criado_por_email, criado_em: r.criado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
/** tipos de imóvel em que a fórmula vale (etapa 4): lista de textos, sem repetição pelo nome sem acento */
function tiposDe(v) {
  if (v == null || v === '') return [];
  const l = Array.isArray(v) ? v : String(v).split(/[;\n]/);
  if (l.length > 30) throw erroHttp(400, 'no máximo 30 tipos de imóvel por homogeneização');
  const out = [], vistos = new Set();
  l.map(x => String(x == null ? '' : x).trim().slice(0, 60)).filter(Boolean).forEach(t => { const k = F.nomeDe(t); if (k && !vistos.has(k)) { vistos.add(k); out.push(t); } });
  return out;
}
/** tipos ligados a cada homogeneização ativa: Map(id → [tipo]); vazio sem a tabela da etapa 4 */
async function tiposPorHom(ibge, q = (sql, p) => db.query(sql, p)) {
  const m = new Map(); if (!(await cad._temTabela('pgv_hom_tipos'))) return m;
  const { rows } = await q(`SELECT t.tipo, t.homogeneizacao_id FROM pgv_hom_tipos t JOIN pgv_homogeneizacoes h ON h.id = t.homogeneizacao_id AND h.excluido_em IS NULL WHERE t.cod_ibge = $1 ORDER BY t.tipo`, [ibge]);
  rows.forEach(r => { const id = Number(r.homogeneizacao_id); if (!m.has(id)) m.set(id, []); m.get(id).push(r.tipo); });
  return m;
}
/** troca os tipos ligados à homogeneização id; 409 se um tipo já usa outra fórmula ativa */
async function gravarTipos(q, ibge, id, tipos, email) {
  const chaves = tipos.map(t => F.nomeDe(t));
  // ligações de fórmulas excluídas não prendem o tipo
  await q(`DELETE FROM pgv_hom_tipos t WHERE t.cod_ibge = $1 AND (t.homogeneizacao_id = $2 OR (t.chave = ANY($3::text[]) AND EXISTS (SELECT 1 FROM pgv_homogeneizacoes h WHERE h.id = t.homogeneizacao_id AND h.excluido_em IS NOT NULL)))`, [ibge, id, chaves]);
  if (!tipos.length) return;
  const c = await q(`SELECT t.tipo, h.nome FROM pgv_hom_tipos t JOIN pgv_homogeneizacoes h ON h.id = t.homogeneizacao_id WHERE t.cod_ibge = $1 AND t.chave = ANY($2::text[]) ORDER BY t.tipo LIMIT 1`, [ibge, chaves]);
  if (c.rows[0]) throw erroHttp(409, 'o tipo "' + c.rows[0].tipo + '" já usa a homogeneização "' + c.rows[0].nome + '"');
  await q(`INSERT INTO pgv_hom_tipos (cod_ibge, tipo, chave, homogeneizacao_id, criado_por_email) SELECT $1, t, c, $2, $5 FROM unnest($3::text[], $4::text[]) AS x(t, c)`, [ibge, id, tipos, chaves, email]);
}
function homDe(c) {
  const nome = texto(c.nome, 120); if (!nome) throw erroHttp(400, 'informe o nome da homogeneização');
  const formula = String(c.formula == null ? '' : c.formula).trim();
  const h = H.preparar({ formula, fatores: c.fatores, paradigma: c.paradigma });        // FormulaErro ou erro 400
  return { nome, formula, fatores: h.fatores, paradigma: h.paradigma, observacao: texto(c.observacao, 500), nomes: h.nomes, tipos: c.tipos === undefined ? undefined : tiposDe(c.tipos) };
}
/** a etapa 4 precisa da tabela pgv_hom_tipos para gravar tipos */
async function exigeTipos(o) { if (o.tipos && o.tipos.length && !(await cad._temTabela('pgv_hom_tipos'))) throw erroHttp(503, 'os tipos de imóvel da homogeneização ainda não foram habilitados neste ambiente'); }
router.get('/:ibge/homogeneizacoes', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const { rows } = await db.query(`SELECT ${COLS_HOM} FROM pgv_homogeneizacoes WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY nome, id LIMIT 200`, [ibge]);
    const tp = await tiposPorHom(ibge);
    res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => Object.assign(homSaida(r), { tipos: tp.get(Number(r.id)) || [] })), tipos_habilitados: await cad._temTabela('pgv_hom_tipos') });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/homogeneizacoes', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const o = homDe(req.body || {}); await exigeTipos(o);
    const r = await cad._h.transacao(async q => {
      const { rows } = await q(`INSERT INTO pgv_homogeneizacoes (cod_ibge, nome, formula, fatores, paradigma, observacao, criado_por_email, atualizado_por_email)
                                VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $7) RETURNING ${COLS_HOM}`,
        [ibge, o.nome, o.formula, JSON.stringify(o.fatores), JSON.stringify(o.paradigma), o.observacao, quem(req)]);
      if (o.tipos && o.tipos.length) await gravarTipos(q, ibge, Number(rows[0].id), o.tipos, quem(req));
      return rows[0];
    });
    res.status(201).json(Object.assign(homSaida(r), { nomes: o.nomes, tipos: o.tipos || [] }));
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/homogeneizacao/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'homogeneização inválida' });
  try {
    const o = homDe(req.body || {}); await exigeTipos(o);
    const r = await cad._h.transacao(async q => {
      const { rows } = await q(`UPDATE pgv_homogeneizacoes SET nome = $3, formula = $4, fatores = $5::jsonb, paradigma = $6::jsonb, observacao = $7, atualizado_por_email = $8, atualizado_em = now()
                                 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_HOM}`,
        [ibge, id, o.nome, o.formula, JSON.stringify(o.fatores), JSON.stringify(o.paradigma), o.observacao, quem(req)]);
      if (!rows[0]) throw erroHttp(404, 'homogeneização não encontrada');
      if (o.tipos !== undefined && await cad._temTabela('pgv_hom_tipos')) await gravarTipos(q, ibge, id, o.tipos, quem(req));      // sem "tipos" no corpo, ficam como estão
      return rows[0];
    });
    const tp = await tiposPorHom(ibge);
    res.json(Object.assign(homSaida(r), { nomes: o.nomes, tipos: tp.get(id) || [] }));
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/formula/conferir', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { const c = F.compilar(String((req.body && req.body.formula) || '')); res.json({ ok: true, nomes: c.nomes }); } catch (e) { falha(res, e); }
});

/* exclusão lógica, com motivo, para as três tabelas */
[['cub', 'pgv_cub', 'linha do CUB'], ['depreciacao', 'pgv_depreciacao', 'linha de depreciação'], ['homogeneizacao', 'pgv_homogeneizacoes', 'homogeneização'], ['tipologia', 'pgv_tipologias', 'tipologia']].forEach(([rota, tabela, nome]) => {
  router.delete('/:ibge/' + rota + '/:id', exigirAdmin, async (req, res) => {
    const ibge = ibgeDe(req, res); if (ibge == null) return;
    const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: nome + ' inválida' });
    try {
      const motivo = motivoDe(req.body);
      const r = await db.query(`UPDATE ${tabela} SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), motivo]);
      if (!r.rows[0]) return res.status(404).json({ erro: nome + ' não encontrada' });
      res.json({ id, excluido: true });
    } catch (e) { falha(res, e); }
  });
});

/* ── tipologias de amostra (etapa 3) ──────────────────────────────────── */
const COLS_TIP = `id, nome, campos, observacao, criado_por_email, criado_em, atualizado_por_email, atualizado_em`;
const tipSaida = r => ({ id: Number(r.id), nome: r.nome, campos: r.campos || [], observacao: r.observacao, criado_por_email: r.criado_por_email, criado_em: r.criado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
async function tipologiasDe(ibge) {
  if (!(await cad._temTabela('pgv_tipologias'))) return [];
  const { rows } = await db.query(`SELECT ${COLS_TIP} FROM pgv_tipologias WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY nome, id`, [ibge]);
  return rows.map(tipSaida);
}
/** características da amostra conferidas pela tipologia do tipo (sem tipologia, ficam como vieram). Usado por routes/pgv.js. */
async function caracteristicasConferidas(ibge, tipo, car) { return T.conferirCaracteristicas(T.tipologiaDoTipo(await tipologiasDe(ibge), tipo), car); }
router.get('/:ibge/tipologias', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { const { rows } = await db.query(`SELECT ${COLS_TIP} FROM pgv_tipologias WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY nome, id`, [ibge]); res.set('Cache-Control', 'no-store').json({ itens: rows.map(tipSaida) }); }
  catch (e) { falha(res, e); }
});
router.post('/:ibge/tipologias', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const o = T.conferirTipologia(req.body || {}), obs = texto((req.body || {}).observacao, 500);
    const { rows } = await db.query(`INSERT INTO pgv_tipologias (cod_ibge, nome, campos, observacao, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3::jsonb, $4, $5, $5) RETURNING ${COLS_TIP}`,
      [ibge, o.nome, JSON.stringify(o.campos), obs, quem(req)]);
    res.status(201).json(tipSaida(rows[0]));
  } catch (e) { if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma tipologia com este nome' }); falha(res, e); }
});
router.put('/:ibge/tipologia/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'tipologia inválida' });
  try {
    const o = T.conferirTipologia(req.body || {}), obs = texto((req.body || {}).observacao, 500);
    const { rows } = await db.query(`UPDATE pgv_tipologias SET nome = $3, campos = $4::jsonb, observacao = $5, atualizado_por_email = $6, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_TIP}`,
      [ibge, id, o.nome, JSON.stringify(o.campos), obs, quem(req)]);
    if (!rows[0]) return res.status(404).json({ erro: 'tipologia não encontrada' });
    res.json(tipSaida(rows[0]));
  } catch (e) { if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma tipologia com este nome' }); falha(res, e); }
});

/** homogeneização para o cálculo: { id } (a salva), { id, formula } (a salva, com a fórmula trocada só neste cálculo)
 *  ou { formula, fatores?, paradigma? } (só neste cálculo). Devolve a base (ainda sem compilar) ou null se não houver. */
async function homBaseDe(ibge, c) {
  if (c == null || c === '' || (typeof c === 'object' && !c.id && !String(c.formula || '').trim())) return null;
  if (typeof c !== 'object' || Array.isArray(c)) throw erroHttp(400, 'homogeneização em formato inválido');
  let base = { nome: 'fórmula deste cálculo', formula: c.formula, fatores: c.fatores, paradigma: c.paradigma, id: null };
  if (c.id != null && c.id !== '') {
    const id = idDe(c.id); if (id == null) throw erroHttp(400, 'homogeneização inválida');
    const { rows } = await db.query(`SELECT ${COLS_HOM} FROM pgv_homogeneizacoes WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id]);
    if (!rows[0]) throw erroHttp(404, 'homogeneização não encontrada');
    const s = homSaida(rows[0]), trocada = c.formula != null && String(c.formula).trim() !== '' && String(c.formula).trim() !== s.formula;
    base = { id: s.id, nome: s.nome + (trocada ? ' (fórmula alterada só neste cálculo)' : ''), formula: trocada ? String(c.formula).trim() : s.formula, fatores: s.fatores, paradigma: s.paradigma, alterada: trocada };
  }
  return base;
}
/** compila a base; extra (os dados do imóvel avaliado) fica por cima do lote paradigma */
function prepararHom(base, extra) {
  try { return Object.assign(H.preparar(Object.assign({}, base, { paradigma: extra ? H.juntarParadigma(base.paradigma, extra) : base.paradigma })), { id: base.id, nome: base.nome, alterada: !!base.alterada }); }
  catch (e) { if (e instanceof F.FormulaErro) throw erroHttp(400, 'fórmula' + (base.id ? ' "' + base.nome + '"' : '') + ': ' + e.message, { posicao: e.posicao }); throw e; }
}
/** homogeneização já compilada (uma fórmula só). null se não houver. Usado por routes/pgv.js. */
async function homogeneizacaoDe(ibge, c) { const b = await homBaseDe(ibge, c); return b ? prepararHom(b) : null; }

/**
 * homogeneizador para o cálculo (etapa 4): uma fórmula só (as formas de homogeneizacaoDe) ou "por tipo de imóvel"
 * ({ por_tipo: true, id? }): cada amostra pela fórmula ligada ao seu tipo; o tipo sem fórmula usa a de id, se dada, ou fica
 * fora com o motivo. opcoes.paradigma: valores do imóvel avaliado, por cima do lote paradigma de cada fórmula.
 * Devolve null (sem homogeneização) ou { descricao, aplicar(amostras) → Map(id → { id, vh | erro, hom_id, hom_nome }) }.
 */
async function homogeneizadorDe(ibge, c, opcoes = {}) {
  const extra = opcoes.paradigma || null;
  if (c && typeof c === 'object' && !Array.isArray(c) && c.por_tipo) {
    if (!(await cad._temTabela('pgv_hom_tipos'))) throw erroHttp(503, 'a homogeneização por tipo de imóvel ainda não foi habilitada neste ambiente');
    const { rows } = await db.query(`SELECT ${COLS_HOM.split(', ').map(k => 'h.' + k).join(', ')}, t.tipo, t.chave FROM pgv_hom_tipos t JOIN pgv_homogeneizacoes h ON h.id = t.homogeneizacao_id
                                      WHERE t.cod_ibge = $1 AND h.cod_ibge = $1 AND h.excluido_em IS NULL ORDER BY h.nome, h.id, t.tipo`, [ibge]);
    const porId = new Map(), porChave = new Map(), tipos = new Map();
    rows.forEach(r => {
      const id = Number(r.id);
      if (!porId.has(id)) { porId.set(id, prepararHom(homSaida(r), extra)); tipos.set(id, []); }
      porChave.set(r.chave, id); tipos.get(id).push(r.tipo);
    });
    const padrao = c.id != null && c.id !== '' ? prepararHom(await homBaseDe(ibge, { id: c.id }), extra) : null;
    const desc = h => ({ id: h.id, nome: h.nome, formula: h.formula, fatores: h.fatores, paradigma: h.paradigma, nomes: h.nomes, tipos: tipos.get(h.id) || [] });
    return {
      descricao: { por_tipo: true, id: padrao ? padrao.id : null, nome: 'por tipo de imóvel' + (padrao ? ' (demais tipos: ' + padrao.nome + ')' : ''), formula: null, fatores: {}, paradigma: extra || {}, alterada: false, nomes: [],
                   formulas: [...porId.values()].map(desc), padrao: padrao ? desc(padrao) : null },
      aplicar(amostras) {
        const out = new Map(), grupos = new Map();
        amostras.forEach(a => { const id = porChave.get(F.nomeDe(a.tipo)); const h = id != null ? porId.get(id) : padrao; const k = h ? h.id : 0; if (!grupos.has(k)) grupos.set(k, { h, l: [] }); grupos.get(k).l.push(a); });
        grupos.forEach(({ h, l }) => {
          if (!h) l.forEach(a => out.set(a.id, { id: a.id, erro: 'não há homogeneização ligada ao tipo "' + a.tipo + '"', hom_id: null, hom_nome: null }));
          else H.homogeneizar(h, l).forEach(x => out.set(x.id, Object.assign(x, { hom_id: h.id, hom_nome: h.nome })));
        });
        return out;
      },
    };
  }
  const base = await homBaseDe(ibge, c); if (!base) return null;
  const h = prepararHom(base, extra);
  return {
    descricao: { por_tipo: false, id: h.id, nome: h.nome, formula: h.formula, fatores: h.fatores, paradigma: h.paradigma, alterada: h.alterada, nomes: h.nomes },
    aplicar: amostras => new Map(H.homogeneizar(h, amostras).map(x => [x.id, Object.assign(x, { hom_id: h.id, hom_nome: h.nome })])),
  };
}

/* ── configuração da simulação de IPTU ────────────────────────────────── */
const ORIGENS = ['bic', 'atributo'], CAMPOS_EDIF = ['tipologia', 'estrutura', 'padrao', 'conservacao', 'idade', 'area'];
async function camposBic(ibge) {
  if (!(await cad._temTabela('cad_bic_campos'))) return { lote: [], edificacao: [] };
  const { rows } = await db.query(`SELECT entidade, chave, rotulo, tipo, sensivel FROM cad_bic_campos WHERE cod_ibge = $1 AND ativo AND entidade IN ('lote', 'edificacao') ORDER BY entidade, ordem, rotulo`, [ibge]);
  const o = { lote: [], edificacao: [] }; rows.forEach(r => o[r.entidade].push({ chave: r.chave, rotulo: r.rotulo, tipo: r.tipo, sensivel: r.sensivel })); return o;
}
function fonteDe(v, nome, campos) {
  if (v == null || v === '' || (typeof v === 'object' && !v.campo)) return null;
  if (typeof v !== 'object' || !ORIGENS.includes(v.origem)) throw erroHttp(400, nome + ': escolha a origem (campo do BIC ou atributo da feição)');
  const campo = String(v.campo).trim().slice(0, 60);
  if (v.origem === 'bic' && !campos.some(c => c.chave === campo)) throw erroHttp(400, nome + ': campo "' + campo + '" não existe (ou está desativado) no BIC');
  if (v.origem === 'atributo' && !/^[A-Za-z0-9_][A-Za-z0-9_ .\-]{0,59}$/.test(campo)) throw erroHttp(400, nome + ': nome de atributo inválido');
  return { origem: v.origem, campo };
}
const cfgSaida = r => (r ? { iptu_atual: r.iptu_atual, uso: r.uso, edificacao: r.edificacao || {}, cub_referencia: mesSaida(r.cub_referencia), atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em }
                         : { iptu_atual: null, uso: null, edificacao: {}, cub_referencia: null, atualizado_por_email: null, atualizado_em: null });
router.get('/:ibge/config', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const { rows } = await db.query(`SELECT * FROM pgv_config WHERE cod_ibge = $1`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ config: cfgSaida(rows[0]), campos: await camposBic(ibge), zonas: await cad._temTabela('cad_zonas'), secoes: await cad._temTabela('cad_secoes') });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/config', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, campos = await camposBic(ibge), e = c.edificacao || {};
    if (typeof e !== 'object' || Array.isArray(e)) throw erroHttp(400, 'dados das edificações em formato inválido');
    const edif = {};
    CAMPOS_EDIF.forEach(k => { const f = fonteDe(e[k], 'edificação, ' + k, campos.edificacao); if (f) edif[k] = f; });
    if (edif.idade) { const como = e.idade_como || (e.idade && e.idade.como) || 'idade'; if (!['idade', 'ano'].includes(como)) throw erroHttp(400, 'a idade vem como idade (anos) ou ano de construção'); edif.idade.como = como; }
    const cfg = { iptu_atual: fonteDe(c.iptu_atual, 'IPTU atual', campos.lote), uso: fonteDe(c.uso, 'uso do lote', campos.lote), edificacao: edif, cub_referencia: mesDe(c.cub_referencia, false) };
    const { rows } = await db.query(
      `INSERT INTO pgv_config (cod_ibge, iptu_atual, uso, edificacao, cub_referencia, atualizado_por_email, atualizado_em) VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::date, $6, now())
       ON CONFLICT (cod_ibge) DO UPDATE SET iptu_atual = excluded.iptu_atual, uso = excluded.uso, edificacao = excluded.edificacao, cub_referencia = excluded.cub_referencia,
         atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now() RETURNING *`,
      [ibge, cfg.iptu_atual ? JSON.stringify(cfg.iptu_atual) : null, cfg.uso ? JSON.stringify(cfg.uso) : null, JSON.stringify(cfg.edificacao), cfg.cub_referencia, quem(req)]);
    res.json({ config: cfgSaida(rows[0]) });
  } catch (e) { falha(res, e); }
});

/* ── simulação de IPTU (não grava nada) ───────────────────────────────── */
/**
 * Corpo: { setor_id?, cub_referencia? (aaaa-mm; sem ele, o da configuração), base_percentual, aliquotas: [{ uso?, zona?, aliquota }],
 *          aliquota_padrao?, limite_aumento?, incluir_edificacoes? }
 * Por lote: área (plano UTM), seção de frente (a de maior testada, ≥ 1 m na faixa de 1 m da linha), valor do m² dela, zona (a menor
 * que contém o ponto interno do lote), uso e IPTU atual (pela configuração) e edificações (ponto interno no lote).
 */
router.post('/:ibge/iptu/simular', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, par = I.conferirParametros(c), incluirEdif = c.incluir_edificacoes !== false;
    const u = await cad._epsgDoMunicipio(ibge); if (!u) throw erroHttp(422, 'município sem quadras no cadastro ou fora dos fusos UTM atendidos');
    const cfgR = await db.query(`SELECT * FROM pgv_config WHERE cod_ibge = $1`, [ibge]), cfg = cfgSaida(cfgR.rows[0]);
    const [temSec, temZon, temBic, temEdif, temSet] = await Promise.all(['cad_secoes', 'cad_zonas', 'cad_bic', 'cad_edificacoes', 'cad_setores'].map(t => cad._temTabela(t)));
    if (!temSec) throw erroHttp(503, 'as seções (faces de quadra) ainda não foram habilitadas neste ambiente: sem elas não há valor do m²');
    // campos sensíveis do BIC só para quem pode vê-los (administrador e técnicos responsáveis)
    const campos = await camposBic(ibge), sens = (ent, f) => f && f.origem === 'bic' && (campos[ent].find(x => x.chave === f.campo) || {}).sensivel;
    const algumSens = sens('lote', cfg.iptu_atual) || sens('lote', cfg.uso) || CAMPOS_EDIF.some(k => sens('edificacao', cfg.edificacao[k]));
    const podeSens = algumSens ? await bic.vePessoais(req.usuario, ibge).catch(() => false) : true;
    const restritos = [];
    const usar = (ent, f, rotulo) => { if (!f) return null; if (sens(ent, f) && !podeSens) { restritos.push(rotulo); return null; } return f; };
    const fIptu = usar('lote', cfg.iptu_atual, 'IPTU atual'), fUso = usar('lote', cfg.uso, 'uso do lote');
    const fEdif = {}; CAMPOS_EDIF.forEach(k => { fEdif[k] = usar('edificacao', cfg.edificacao[k], 'edificação: ' + k); });
    // setor (opcional)
    let setor = null; const p = [ibge, u.epsg]; let filtro = '';
    if (c.setor_id != null && c.setor_id !== '') {
      const sid = idDe(c.setor_id); if (sid == null) throw erroHttp(400, 'setor inválido');
      if (!temSet) throw erroHttp(503, 'os setores ainda não foram habilitados neste ambiente');
      const s = await db.query(`SELECT id, codigo, nome FROM cad_setores WHERE cod_ibge = $1 AND id = $2`, [ibge, sid]); if (!s.rows[0]) throw erroHttp(404, 'setor não encontrado');
      setor = { id: Number(s.rows[0].id), codigo: s.rows[0].codigo, nome: s.rows[0].nome };
      p.push(sid); filtro = `AND EXISTS (SELECT 1 FROM cad_setores st WHERE st.cod_ibge = $1 AND st.id = $3 AND extensions.ST_Contains(st.geom, extensions.ST_PointOnSurface(l.geom)))`;
    }
    const lr = await db.query(
      `WITH l AS (SELECT l.id, l.cod_lote, l.inscricao, l.atributos, l.geom, extensions.ST_Area(extensions.ST_Transform(l.geom, $2::int)) AS area
                    FROM cad_lotes l WHERE l.cod_ibge = $1 ${filtro} ORDER BY l.id LIMIT ${MAX_LOTES + 1})
       SELECT l.id, l.cod_lote, l.inscricao, l.atributos, l.area, sec.id AS secao_id, sec.codigo AS secao_codigo, sec.valor_m2, sec.t AS testada
              ${temZon ? ', zn.sigla AS zona' : ', NULL::text AS zona'}
         FROM l
         LEFT JOIN LATERAL (
           SELECT s.id, s.codigo, s.valor_m2, x.t FROM cad_secoes s,
                  LATERAL (SELECT extensions.ST_Length(extensions.ST_Intersection(extensions.ST_Boundary(extensions.ST_Transform(l.geom, $2::int)),
                                  extensions.ST_Buffer(extensions.ST_Transform(s.geom, $2::int), 1.0, 'endcap=flat'))) AS t) x
            WHERE s.cod_ibge = $1 AND s.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0002) AND x.t >= 1.0
            ORDER BY x.t DESC, s.id LIMIT 1) sec ON true
         ${temZon ? `LEFT JOIN LATERAL (SELECT z.sigla FROM cad_zonas z WHERE z.cod_ibge = $1 AND extensions.ST_Contains(z.geom, extensions.ST_PointOnSurface(l.geom))
                                     ORDER BY extensions.ST_Area(z.geom), z.id LIMIT 1) zn ON true` : ''}
        ORDER BY l.id`, p);
    if (lr.rows.length > MAX_LOTES) throw erroHttp(413, 'mais de ' + MAX_LOTES.toLocaleString('pt-BR') + ' lotes: escolha um setor');
    const ids = lr.rows.map(r => Number(r.id));
    // BIC e atributos
    const bicDe = async (ent, idsF) => {
      const m = new Map(); if (!temBic || !idsF.length) return m;
      const { rows } = await db.query(`SELECT feicao_id, valores FROM cad_bic WHERE cod_ibge = $1 AND entidade = $2 AND feicao_id = ANY($3::bigint[])`, [ibge, ent, idsF]);
      rows.forEach(r => m.set(Number(r.feicao_id), r.valores || {})); return m;
    };
    const valorDe = (f, bicV, atr) => { if (!f) return null; const v = f.origem === 'bic' ? (bicV || {})[f.campo] : (atr || {})[f.campo]; return v == null || String(v).trim() === '' ? null : v; };
    const bicLote = (fIptu && fIptu.origem === 'bic') || (fUso && fUso.origem === 'bic') ? await bicDe('lote', ids) : new Map();
    // edificações
    const edifPorLote = new Map(), anoRef = new Date().getFullYear();
    if (incluirEdif && temEdif && ids.length) {
      const er = await db.query(
        `SELECT DISTINCT ON (e.id) e.id, l.id AS lote_id, e.pavimentos, e.atributos, extensions.ST_Area(extensions.ST_Transform(e.geom, $2::int)) AS area_proj
           FROM cad_edificacoes e JOIN cad_lotes l ON l.cod_ibge = e.cod_ibge AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom))
          WHERE e.cod_ibge = $1 AND l.id = ANY($3::bigint[]) ORDER BY e.id, extensions.ST_Area(l.geom)`, [ibge, u.epsg, ids]);
      const bicE = CAMPOS_EDIF.some(k => fEdif[k] && fEdif[k].origem === 'bic') ? await bicDe('edificacao', er.rows.map(r => Number(r.id))) : new Map();
      er.rows.forEach(r => {
        const id = Number(r.id), bv = bicE.get(id), at = r.atributos || {}, txt = k => { const v = valorDe(fEdif[k], bv, at); return v == null ? null : String(v).trim(); };
        let area = null;
        if (fEdif.area) area = H.numeroDe(String(valorDe(fEdif.area, bv, at) == null ? '' : valorDe(fEdif.area, bv, at)));
        else area = Math.round(Number(r.area_proj) * (r.pavimentos ? parseInt(r.pavimentos, 10) : 1) * 100) / 100;    // projeção × pavimentos
        let idade = null;
        if (fEdif.idade) { const n = H.numeroDe(String(valorDe(fEdif.idade, bv, at) == null ? '' : valorDe(fEdif.idade, bv, at))); if (n != null) idade = fEdif.idade.como === 'ano' ? anoRef - n : n; if (!(idade >= 0)) idade = null; }
        const o = { id, area, tipologia: txt('tipologia'), estrutura: txt('estrutura') || '', padrao: txt('padrao'), conservacao: txt('conservacao'), idade };
        const lid = Number(r.lote_id); if (!edifPorLote.has(lid)) edifPorLote.set(lid, []); edifPorLote.get(lid).push(o);
      });
    }
    // CUB do mês e depreciação
    const ref = mesDe(c.cub_referencia, false) || (cfg.cub_referencia ? cfg.cub_referencia + '-01' : null);
    const cub = ref ? (await db.query(`SELECT ${COLS_CUB} FROM pgv_cub WHERE cod_ibge = $1 AND referencia = $2::date AND excluido_em IS NULL`, [ibge, ref])).rows.map(cubSaida) : [];
    const dep = (await db.query(`SELECT ${COLS_DEP} FROM pgv_depreciacao WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])).rows.map(depSaida);
    const ctx = { cub, depreciacao: dep, base: par.base, regras: par.regras, padrao: par.padrao, limite: par.limite, edificacoes: incluirEdif };
    const itens = lr.rows.map(r => {
      const id = Number(r.id), at = r.atributos || {}, bv = bicLote.get(id);
      const atual = valorDe(fIptu, bv, at), usoV = valorDe(fUso, bv, at);
      const lote = { area: Math.round(Number(r.area) * 100) / 100, valor_m2: r.valor_m2 == null ? null : Number(r.valor_m2), secao_codigo: r.secao_codigo, uso: usoV == null ? null : String(usoV).trim(), zona: r.zona,
                     iptu_atual: atual == null ? null : H.numeroDe(String(atual).replace(/^R\$\s*/, '')), edificacoes: edifPorLote.get(id) || [] };
      const s = I.simularLote(lote, ctx);
      if (atual != null && lote.iptu_atual == null) s.avisos.push('IPTU atual "' + String(atual).slice(0, 20) + '" não é um número');
      return Object.assign({ id, cod_lote: r.cod_lote, inscricao: r.inscricao, area: lote.area, secao: r.secao_codigo, valor_m2: lote.valor_m2, testada: r.testada == null ? null : Math.round(Number(r.testada) * 100) / 100,
                             uso: lote.uso, zona: r.zona, edificacoes: lote.edificacoes.length }, s);
    });
    const avisos = [];
    if (!cfg.iptu_atual) avisos.push('não há valor de IPTU atual configurado: a coluna "IPTU atual" fica vazia e não há comparação nem limite de aumento');
    if (restritos.length) avisos.push('campos restritos ao administrador e aos técnicos responsáveis não foram usados: ' + restritos.join(', '));
    if (incluirEdif && !ref) avisos.push('sem mês de referência do CUB: as edificações não são avaliadas');
    else if (incluirEdif && !cub.length) avisos.push('não há CUB cadastrado para ' + mesSaida(ref) + ': as edificações não são avaliadas');
    if (incluirEdif && !dep.length) avisos.push('não há tabela de depreciação cadastrada: as edificações não são avaliadas');
    if (cfg.uso == null && par.regras.some(x => x.uso)) avisos.push('o uso do lote não está configurado: as alíquotas por uso não se aplicam');
    if (!temZon && par.regras.some(x => x.zona)) avisos.push('o zoneamento não está habilitado: as alíquotas por zona não se aplicam');
    res.set('Cache-Control', 'no-store').json({
      gravado: false, setor, cub_referencia: ref ? mesSaida(ref) : null, parametros: { base_percentual: par.base, aliquotas: par.regras, aliquota_padrao: par.padrao, limite_aumento: par.limite, incluir_edificacoes: incluirEdif },
      config: { iptu_atual: cfg.iptu_atual, uso: cfg.uso, edificacao: cfg.edificacao }, avisos, totais: I.totais(itens), itens,
    });
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports.homogeneizacaoDe = homogeneizacaoDe;
module.exports.homogeneizadorDe = homogeneizadorDe;
module.exports.tipologiasDe = tipologiasDe;
module.exports.caracteristicasConferidas = caracteristicasConferidas;

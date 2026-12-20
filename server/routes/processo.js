/**
 * SGA — Processo digital e fluxos, etapa 1 (server/routes/processo.js) · regras em server/processo.js
 *
 *   GET    /api/processo/:ibge/config                     login · perfis, tipos de campo e máscaras
 *   GET    /api/processo/:ibge/equipes                    login · POST (admin) · PUT/DELETE /equipe/:id (admin)
 *   GET    /api/processo/:ibge/categorias                 login · POST (admin) · PUT/DELETE /categoria/:id (admin)
 *   PUT    /api/processo/:ibge/categoria/:id/icone        admin · corpo PNG ou JPEG (até 200 KB) · DELETE tira o ícone
 *   GET    /api/processo/:ibge/categoria/:id/icone        público · a imagem do ícone
 *   GET    /api/processo/:ibge/publico/categorias         público · categorias não privadas e os fluxos ativos abertos ao cidadão
 *   GET    /api/processo/:ibge/grupos                     login · POST (admin) · PUT/DELETE /grupo/:id (admin)
 *   GET    /api/processo/:ibge/formularios                login · POST (admin) · GET (login) / PUT / DELETE /formulario/:id (admin)
 *   POST   /api/processo/:ibge/formulario/:id/validar     login · confere respostas (não grava): { respostas, obrigatorios? }
 *   GET    /api/processo/:ibge/lote-no-ponto?lon=&lat=    login · o lote do cadastro no ponto (campo "cadastro imobiliário")
 *   GET    /api/processo/:ibge/fluxos                     login · POST (admin)
 *   GET    /api/processo/:ibge/fluxo/:id                  login · rascunho, versão ativa e versões
 *   PUT    /api/processo/:ibge/fluxo/:id                  admin · grava o rascunho (XML BPMN, propriedades e modelo) e confere
 *   POST   /api/processo/:ibge/fluxo/:id/ativar           admin · confere e grava uma versão nova, que passa a ser a ativa
 *   POST   /api/processo/:ibge/fluxo/:id/desativar        admin
 *   GET    /api/processo/:ibge/fluxo/:id/versao/:v        login
 *   DELETE /api/processo/:ibge/fluxo/:id                  admin · { motivo }
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const PERM = require('../permissoes');   // F025: criar equipes e incluir membros conforme o perfil no município
const P = require('../processo');

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email) || null;
const texto = (v, max) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const DUPL = { proc_equipes: 'já existe uma equipe com este nome', proc_categorias: 'já existe uma categoria com este nome neste nível', proc_grupos: 'já existe um grupo com este nome', proc_formularios: 'já existe um formulário com este nome', proc_fluxos: 'já existe um fluxo com este nome' };
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"proc_/.test(e.message || '')) return res.status(503).json({ erro: 'o processo digital ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505') { const t = Object.keys(DUPL).find(k => (e.constraint || e.message || '').includes(k)); return res.status(409).json({ erro: DUPL[t] || 'registro repetido' }); }
  console.error('[processo]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o processo digital' });
}
const motivoDe = c => { const m = String((c && c.motivo) || '').trim().slice(0, 500); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)'); return m; };
const n = r => Object.assign({}, r, { id: Number(r.id) });
/** rota com o ibge e, quando o caminho tem :id, o id conferidos */
const rota = fn => async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, ibge, id); } catch (e) { falha(res, e); }
};
const corpoGrande = express.json({ limit: '2mb' });

router.get('/:ibge/config', exigirLogin, rota(async (req, res) => res.json({ perfis: P.PERFIS, tipos: P.TIPOS, mascaras: P.MASCARAS })));

/* ── equipes ───────────────────────────────────────────────────────────── */
const COLS_EQ = 'id, nome, descricao, membros, atualizado_por_email, atualizado_em';
router.get('/:ibge/equipes', exigirLogin, rota(async (req, res, ibge) => {
  const { rows } = await db.query(`SELECT ${COLS_EQ} FROM proc_equipes WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome)`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(n) });
}));
router.post('/:ibge/equipes', PERM.exigirPermissao('equipes'), rota(async (req, res, ibge) => {
  const o = P.conferirEquipe(req.body);
  const { rows } = await db.query(`INSERT INTO proc_equipes (cod_ibge, nome, descricao, membros, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $5) RETURNING ${COLS_EQ}`, [ibge, o.nome, o.descricao, o.membros, quem(req)]);
  res.status(201).json(n(rows[0]));
}));
router.put('/:ibge/equipe/:id', PERM.exigirPermissao('equipes'), rota(async (req, res, ibge, id) => {
  const o = P.conferirEquipe(req.body);
  const { rows } = await db.query(`UPDATE proc_equipes SET nome = $3, descricao = $4, membros = $5, atualizado_por_email = $6, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_EQ}`,
    [ibge, id, o.nome, o.descricao, o.membros, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'equipe não encontrada'); res.json(n(rows[0]));
}));
/** onde a equipe é usada: etapas dos fluxos (rascunho) e permissões dos formulários */
async function usoDaEquipe(ibge, id) {
  const f = await db.query(`SELECT nome FROM proc_fluxos WHERE cod_ibge = $1 AND excluido_em IS NULL AND EXISTS (SELECT 1 FROM jsonb_each(propriedades) e WHERE e.value->>'equipe_id' = $2) ORDER BY nome LIMIT 5`, [ibge, String(id)]);
  const g = await db.query(`SELECT nome FROM proc_formularios WHERE cod_ibge = $1 AND excluido_em IS NULL AND (permissoes->'ver' ? $2 OR permissoes->'preencher' ? $2) ORDER BY nome LIMIT 5`, [ibge, 'equipe:' + id]);
  return f.rows.map(x => 'fluxo ' + x.nome).concat(g.rows.map(x => 'formulário ' + x.nome));
}
router.delete('/:ibge/equipe/:id', PERM.exigirPermissao('equipes'), rota(async (req, res, ibge, id) => {
  const uso = await usoDaEquipe(ibge, id); if (uso.length) throw erroHttp(409, 'a equipe é usada em: ' + uso.join(', '));
  const { rows } = await db.query(`UPDATE proc_equipes SET excluido_em = now(), excluido_por_email = $3 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'equipe não encontrada'); res.json({ ok: true });
}));

/* ── categorias ────────────────────────────────────────────────────────── */
const COLS_CAT = `c.id, c.nome, c.pai_id, c.cor, c.privada, c.ordem, (c.icone IS NOT NULL) AS tem_icone, c.icone_tipo, c.atualizado_por_email, c.atualizado_em`;
const catSaida = r => Object.assign({}, r, { id: Number(r.id), pai_id: r.pai_id == null ? null : Number(r.pai_id), fluxos: r.fluxos == null ? undefined : Number(r.fluxos) });
router.get('/:ibge/categorias', exigirLogin, rota(async (req, res, ibge) => {
  const { rows } = await db.query(`SELECT ${COLS_CAT}, (SELECT count(*) FROM proc_fluxos f WHERE f.categoria_id = c.id AND f.excluido_em IS NULL)::int AS fluxos
                                     FROM proc_categorias c WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL ORDER BY coalesce(c.pai_id, c.id), c.pai_id NULLS FIRST, c.ordem, lower(c.nome)`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(catSaida) });
}));
/** a categoria principal tem de existir e ser principal (só dois níveis); a própria categoria não pode ser pai dela mesma */
async function conferirPai(ibge, pai, id) {
  if (pai == null) return;
  if (id != null && pai === id) throw erroHttp(400, 'a categoria não pode ficar dentro dela mesma');
  const r = await db.query(`SELECT pai_id FROM proc_categorias WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, pai]);
  if (!r.rows[0]) throw erroHttp(400, 'categoria principal não encontrada');
  if (r.rows[0].pai_id != null) throw erroHttp(400, 'só há dois níveis: a categoria principal escolhida já é uma subcategoria');
  if (id != null) { const f = await db.query(`SELECT 1 FROM proc_categorias WHERE cod_ibge = $1 AND pai_id = $2 AND excluido_em IS NULL LIMIT 1`, [ibge, id]); if (f.rows[0]) throw erroHttp(400, 'esta categoria tem subcategorias: não pode virar subcategoria'); }
}
router.post('/:ibge/categorias', exigirAdmin, rota(async (req, res, ibge) => {
  const o = P.conferirCategoria(req.body); await conferirPai(ibge, o.pai_id, null);
  const { rows } = await db.query(`INSERT INTO proc_categorias (cod_ibge, nome, pai_id, cor, privada, ordem, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
    [ibge, o.nome, o.pai_id, o.cor, o.privada, o.ordem, quem(req)]);
  res.status(201).json({ id: Number(rows[0].id) });
}));
router.put('/:ibge/categoria/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const o = P.conferirCategoria(req.body); await conferirPai(ibge, o.pai_id, id);
  const { rows } = await db.query(`UPDATE proc_categorias SET nome = $3, pai_id = $4, cor = $5, privada = $6, ordem = $7, atualizado_por_email = $8, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`,
    [ibge, id, o.nome, o.pai_id, o.cor, o.privada, o.ordem, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'categoria não encontrada'); res.json({ id });
}));
router.delete('/:ibge/categoria/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const s = await db.query(`SELECT (SELECT count(*) FROM proc_categorias WHERE cod_ibge = $1 AND pai_id = $2 AND excluido_em IS NULL)::int AS subs,
                                   (SELECT count(*) FROM proc_fluxos WHERE cod_ibge = $1 AND categoria_id = $2 AND excluido_em IS NULL)::int AS fluxos`, [ibge, id]);
  if (s.rows[0].subs) throw erroHttp(409, 'a categoria tem ' + s.rows[0].subs + ' subcategoria(s): exclua ou mova antes');
  if (s.rows[0].fluxos) throw erroHttp(409, 'a categoria tem ' + s.rows[0].fluxos + ' fluxo(s): troque a categoria deles antes');
  const { rows } = await db.query(`UPDATE proc_categorias SET excluido_em = now(), excluido_por_email = $3 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'categoria não encontrada'); res.json({ ok: true });
}));
const corpoIcone = express.raw({ type: () => true, limit: '200kb' });
router.put('/:ibge/categoria/:id/icone', exigirAdmin, corpoIcone, rota(async (req, res, ibge, id) => {
  const buf = Buffer.isBuffer(req.body) ? req.body : null, tipo = P.tipoIcone(buf);
  if (!tipo) throw erroHttp(415, 'o ícone tem de ser uma imagem PNG ou JPEG');
  const { rows } = await db.query(`UPDATE proc_categorias SET icone = $3, icone_tipo = $4, atualizado_por_email = $5, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, buf, tipo, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'categoria não encontrada'); res.json({ ok: true, tipo, tamanho: buf.length });
}));
router.delete('/:ibge/categoria/:id/icone', exigirAdmin, rota(async (req, res, ibge, id) => {
  const { rows } = await db.query(`UPDATE proc_categorias SET icone = NULL, icone_tipo = NULL, atualizado_por_email = $3, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'categoria não encontrada'); res.json({ ok: true });
}));
router.get('/:ibge/categoria/:id/icone', rota(async (req, res, ibge, id) => {
  const { rows } = await db.query(`SELECT icone, icone_tipo FROM proc_categorias WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL AND icone IS NOT NULL`, [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'sem ícone');
  res.set({ 'Content-Type': rows[0].icone_tipo, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(rows[0].icone);
}));
/** para o aplicativo: só categorias não privadas (subcategoria de categoria privada também fica de fora) e os fluxos ativos abertos ao cidadão na versão ativa */
router.get('/:ibge/publico/categorias', rota(async (req, res, ibge) => {
  const { rows } = await db.query(`SELECT c.id, c.nome, c.pai_id, c.cor, (c.icone IS NOT NULL) AS tem_icone
                                     FROM proc_categorias c LEFT JOIN proc_categorias p ON p.id = c.pai_id
                                    WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL AND NOT c.privada AND (c.pai_id IS NULL OR (p.excluido_em IS NULL AND NOT p.privada))
                                    ORDER BY coalesce(c.pai_id, c.id), c.pai_id NULLS FIRST, c.ordem, lower(c.nome)`, [ibge]);
  // o que vale é a versão ativa (nome, categoria e perfis dela), não o rascunho
  const fl = await db.query(`SELECT f.id, v.nome, v.categoria_id, f.versao_ativa FROM proc_fluxos f JOIN proc_fluxo_versoes v ON v.fluxo_id = f.id AND v.versao = f.versao_ativa
                              WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL AND 'cidadao' = ANY(v.perfis) ORDER BY lower(v.nome)`, [ibge]);
  const vis = new Set(rows.map(r => Number(r.id)));
  res.set('Cache-Control', 'no-store').json({ categorias: rows.map(catSaida), fluxos: fl.rows.filter(f => f.categoria_id == null || vis.has(Number(f.categoria_id))).map(f => ({ id: Number(f.id), nome: f.nome, categoria_id: f.categoria_id == null ? null : Number(f.categoria_id), versao: f.versao_ativa })) });
}));

/* ── grupos de perguntas ───────────────────────────────────────────────── */
router.get('/:ibge/grupos', exigirLogin, rota(async (req, res, ibge) => {
  const { rows } = await db.query(`SELECT id, nome, descricao, campos, atualizado_por_email, atualizado_em FROM proc_grupos WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome)`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(n) });
}));
router.post('/:ibge/grupos', exigirAdmin, rota(async (req, res, ibge) => {
  const o = P.conferirGrupo(req.body);
  const { rows } = await db.query(`INSERT INTO proc_grupos (cod_ibge, nome, descricao, campos, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4::jsonb, $5, $5) RETURNING id`, [ibge, o.nome, o.descricao, JSON.stringify(o.campos), quem(req)]);
  res.status(201).json({ id: Number(rows[0].id) });
}));
router.put('/:ibge/grupo/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const o = P.conferirGrupo(req.body);
  const { rows } = await db.query(`UPDATE proc_grupos SET nome = $3, descricao = $4, campos = $5::jsonb, atualizado_por_email = $6, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`,
    [ibge, id, o.nome, o.descricao, JSON.stringify(o.campos), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'grupo não encontrado'); res.json({ id });
}));
router.delete('/:ibge/grupo/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const u = await db.query(`SELECT nome FROM proc_formularios WHERE cod_ibge = $1 AND excluido_em IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(itens) x WHERE x->>'grupo_id' = $2) ORDER BY nome LIMIT 5`, [ibge, String(id)]);
  if (u.rows.length) throw erroHttp(409, 'o grupo é usado nos formulários: ' + u.rows.map(x => x.nome).join(', '));
  const { rows } = await db.query(`UPDATE proc_grupos SET excluido_em = now(), excluido_por_email = $3 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'grupo não encontrado'); res.json({ ok: true });
}));

/* ── formulários ───────────────────────────────────────────────────────── */
async function gruposDe(ibge) {
  const { rows } = await db.query(`SELECT id, nome, campos FROM proc_grupos WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge]);
  const o = {}; rows.forEach(r => { o[Number(r.id)] = { nome: r.nome, campos: r.campos }; }); return o;
}
async function equipesIds(ibge) { const { rows } = await db.query(`SELECT id FROM proc_equipes WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge]); return rows.map(r => Number(r.id)); }
router.get('/:ibge/formularios', exigirLogin, rota(async (req, res, ibge) => {
  const { rows } = await db.query(`SELECT id, nome, descricao, jsonb_array_length(itens) AS itens, permissoes, atualizado_por_email, atualizado_em FROM proc_formularios WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome)`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(n) });
}));
async function formularioDe(ibge, id) {
  const { rows } = await db.query(`SELECT id, nome, descricao, itens, permissoes, atualizado_por_email, atualizado_em FROM proc_formularios WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'formulário não encontrado');
  const f = n(rows[0]); f.campos = P.expandir(f, await gruposDe(ibge)); return f;
}
router.get('/:ibge/formulario/:id', exigirLogin, rota(async (req, res, ibge, id) => res.set('Cache-Control', 'no-store').json(await formularioDe(ibge, id))));
router.post('/:ibge/formularios', exigirAdmin, rota(async (req, res, ibge) => {
  const o = P.conferirFormulario(req.body, Object.keys(await gruposDe(ibge)), await equipesIds(ibge));
  const { rows } = await db.query(`INSERT INTO proc_formularios (cod_ibge, nome, descricao, itens, permissoes, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $6) RETURNING id`,
    [ibge, o.nome, o.descricao, JSON.stringify(o.itens), JSON.stringify(o.permissoes), quem(req)]);
  res.status(201).json({ id: Number(rows[0].id) });
}));
router.put('/:ibge/formulario/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const o = P.conferirFormulario(req.body, Object.keys(await gruposDe(ibge)), await equipesIds(ibge));
  const { rows } = await db.query(`UPDATE proc_formularios SET nome = $3, descricao = $4, itens = $5::jsonb, permissoes = $6::jsonb, atualizado_por_email = $7, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`,
    [ibge, id, o.nome, o.descricao, JSON.stringify(o.itens), JSON.stringify(o.permissoes), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'formulário não encontrado'); res.json({ id });
}));
router.delete('/:ibge/formulario/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const u = await db.query(`SELECT nome FROM proc_fluxos WHERE cod_ibge = $1 AND excluido_em IS NULL AND EXISTS (SELECT 1 FROM jsonb_each(propriedades) e WHERE e.value->>'formulario_id' = $2) ORDER BY nome LIMIT 5`, [ibge, String(id)]);
  if (u.rows.length) throw erroHttp(409, 'o formulário é usado nos fluxos: ' + u.rows.map(x => x.nome).join(', '));
  const { rows } = await db.query(`UPDATE proc_formularios SET excluido_em = now(), excluido_por_email = $3 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'formulário não encontrado'); res.json({ ok: true });
}));
/** confere as respostas (não grava nada); o campo de cadastro imobiliário traz a inscrição e o código do lote escolhido */
router.post('/:ibge/formulario/:id/validar', exigirLogin, rota(async (req, res, ibge, id) => {
  const f = await formularioDe(ibge, id), c = req.body || {};
  const r = P.validarRespostas(f.campos, c.respostas, c.obrigatorios && typeof c.obrigatorios === 'object' ? c.obrigatorios : null), imoveis = {};
  for (const k of f.campos.filter(x => x.tipo === 'imovel').map(x => x.chave)) {
    const v = r.valores[k]; if (!v) continue;
    const l = await db.query(`SELECT id, inscricao, cod_lote FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, v.lote_id]);
    if (!l.rows[0]) { r.erros[k] = 'o lote não está no cadastro deste município'; delete r.valores[k]; } else imoveis[k] = n(l.rows[0]);
  }
  res.json({ ok: !Object.keys(r.erros).length, erros: r.erros, valores: r.valores, imoveis });
}));
router.get('/:ibge/lote-no-ponto', exigirLogin, rota(async (req, res, ibge) => {
  const lon = Number(req.query.lon), lat = Number(req.query.lat); if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw erroHttp(400, 'ponto inválido');
  const { rows } = await db.query(`SELECT id, inscricao, cod_lote FROM cad_lotes WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)
                                     AND extensions.ST_Contains(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)) LIMIT 1`, [ibge, lon, lat]);
  if (!rows[0]) throw erroHttp(404, 'nenhum lote neste ponto'); res.json(n(rows[0]));
}));

/* ── fluxos ────────────────────────────────────────────────────────────── */
const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
/** XML do editor: BPMN 2.0, até 1,5 MB, e cada elemento do modelo presente nele */
function conferirXml(xml, modelo) {
  if (xml == null || xml === '') return null;
  const s = String(xml); if (s.length > 1.5e6) throw erroHttp(400, 'diagrama grande demais');
  if (!s.includes(BPMN_NS) || !/<([a-z0-9]+:)?definitions[\s>]/i.test(s)) throw erroHttp(400, 'o diagrama não é BPMN 2.0');
  const faltam = ((modelo || {}).nos || []).concat((modelo || {}).ligacoes || []).map(x => String(x.id)).filter(id => !s.includes('id="' + id + '"'));
  if (faltam.length) throw erroHttp(400, 'o modelo não corresponde ao diagrama (' + faltam.slice(0, 3).join(', ') + ')');
  return s;
}
function modeloDe(m) {
  if (m == null) return { nos: [], ligacoes: [] };
  if (typeof m !== 'object' || !Array.isArray(m.nos) || !Array.isArray(m.ligacoes)) throw erroHttp(400, 'modelo do fluxo inválido');
  const s = x => (x == null ? null : String(x).slice(0, 200));
  return { nos: m.nos.slice(0, 500).map(x => ({ id: s(x.id), tipo: s(x.tipo), nome: texto(x.nome, 200), bpmn: s(x.bpmn), anexo_a: x.anexo_a == null ? null : s(x.anexo_a), duracao: x.duracao == null ? null : s(x.duracao) })),
           ligacoes: m.ligacoes.slice(0, 1000).map(x => ({ id: s(x.id), de: s(x.de), para: s(x.para), nome: texto(x.nome, 200) })) };
}
async function contexto(ibge) {
  const grupos = await gruposDe(ibge), fs = await db.query(`SELECT id, itens FROM proc_formularios WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge]);
  const formularios = {}; fs.rows.forEach(f => { formularios[Number(f.id)] = P.expandir({ itens: f.itens }, grupos).map(c => c.chave); });
  return { equipes: await equipesIds(ibge), formularios };
}
async function categoriaOk(ibge, cid) {
  if (cid == null) return null;
  const r = await db.query(`SELECT 1 FROM proc_categorias WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, cid]); if (!r.rows[0]) throw erroHttp(400, 'categoria não encontrada'); return cid;
}
function camposFluxo(c) {
  const nome = texto(c.nome, 160); if (!nome) throw erroHttp(400, 'informe o nome do fluxo');
  const cid = c.categoria_id == null || c.categoria_id === '' ? null : idDe(c.categoria_id); if (c.categoria_id != null && c.categoria_id !== '' && cid == null) throw erroHttp(400, 'categoria inválida');
  return { nome, descricao: c.descricao == null ? null : String(c.descricao).trim().slice(0, 2000) || null, categoria_id: cid, perfis: P.conferirPerfis(c.perfis) };
}
router.get('/:ibge/fluxos', exigirLogin, rota(async (req, res, ibge) => {
  const { rows } = await db.query(`SELECT f.id, f.nome, f.descricao, f.categoria_id, c.nome AS categoria, f.perfis, f.versao_ativa, f.atualizado_por_email, f.atualizado_em,
                                          (SELECT max(versao) FROM proc_fluxo_versoes v WHERE v.fluxo_id = f.id) AS versoes
                                     FROM proc_fluxos f LEFT JOIN proc_categorias c ON c.id = f.categoria_id WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL ORDER BY lower(f.nome)`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => Object.assign(n(r), { categoria_id: r.categoria_id == null ? null : Number(r.categoria_id), versoes: r.versoes || 0 })) });
}));
async function fluxoDe(ibge, id) {
  const { rows } = await db.query(`SELECT id, nome, descricao, categoria_id, perfis, xml, propriedades, modelo, versao_ativa, criado_por_email, criado_em, atualizado_por_email, atualizado_em
                                     FROM proc_fluxos WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'fluxo não encontrado');
  const f = Object.assign(n(rows[0]), { categoria_id: rows[0].categoria_id == null ? null : Number(rows[0].categoria_id) });
  const v = await db.query(`SELECT versao, nome, ativado_por_email, ativado_em FROM proc_fluxo_versoes WHERE fluxo_id = $1 ORDER BY versao DESC`, [id]);
  f.versoes = v.rows; return f;
}
router.get('/:ibge/fluxo/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const f = await fluxoDe(ibge, id); f.conferencia = P.conferirModelo(f.modelo, f.propriedades, await contexto(ibge));
  res.set('Cache-Control', 'no-store').json(f);
}));
router.post('/:ibge/fluxos', exigirAdmin, corpoGrande, rota(async (req, res, ibge) => {
  const c = req.body || {}, o = camposFluxo(c); await categoriaOk(ibge, o.categoria_id);
  const modelo = modeloDe(c.modelo), xml = conferirXml(c.xml, modelo), props = P.limparPropriedades(modelo, c.propriedades);
  const { rows } = await db.query(`INSERT INTO proc_fluxos (cod_ibge, nome, descricao, categoria_id, perfis, xml, propriedades, modelo, criado_por_email, atualizado_por_email)
                                   VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $9) RETURNING id`, [ibge, o.nome, o.descricao, o.categoria_id, o.perfis, xml, JSON.stringify(props), JSON.stringify(modelo), quem(req)]);
  res.status(201).json({ id: Number(rows[0].id), conferencia: P.conferirModelo(modelo, props, await contexto(ibge)) });
}));
router.put('/:ibge/fluxo/:id', exigirAdmin, corpoGrande, rota(async (req, res, ibge, id) => {
  const c = req.body || {}, o = camposFluxo(c); await categoriaOk(ibge, o.categoria_id);
  const modelo = modeloDe(c.modelo), xml = conferirXml(c.xml, modelo), props = P.limparPropriedades(modelo, c.propriedades);
  const { rows } = await db.query(`UPDATE proc_fluxos SET nome = $3, descricao = $4, categoria_id = $5, perfis = $6, xml = $7, propriedades = $8::jsonb, modelo = $9::jsonb, atualizado_por_email = $10, atualizado_em = now()
                                    WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, o.nome, o.descricao, o.categoria_id, o.perfis, xml, JSON.stringify(props), JSON.stringify(modelo), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'fluxo não encontrado');
  res.json({ id, conferencia: P.conferirModelo(modelo, props, await contexto(ibge)) });
}));
router.post('/:ibge/fluxo/:id/ativar', exigirAdmin, rota(async (req, res, ibge, id) => {
  const f = await fluxoDe(ibge, id), conf = P.conferirModelo(f.modelo, f.propriedades, await contexto(ibge));
  if (!f.xml) throw erroHttp(400, 'desenhe o fluxo antes de ativar');
  if (conf.erros.length) return res.status(422).json({ erro: 'o fluxo tem ' + conf.erros.length + ' erro(s): corrija antes de ativar', conferencia: conf });
  const v = await db.query(`INSERT INTO proc_fluxo_versoes (fluxo_id, versao, nome, categoria_id, perfis, xml, propriedades, modelo, ativado_por_email)
                            SELECT $1, coalesce((SELECT max(versao) FROM proc_fluxo_versoes WHERE fluxo_id = $1), 0) + 1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8 RETURNING versao`,
    [id, f.nome, f.categoria_id, f.perfis, f.xml, JSON.stringify(f.propriedades), JSON.stringify(f.modelo), quem(req)]);
  await db.query(`UPDATE proc_fluxos SET versao_ativa = $3, atualizado_por_email = $4, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2`, [ibge, id, v.rows[0].versao, quem(req)]);
  res.json({ ok: true, versao: v.rows[0].versao, conferencia: conf });
}));
router.post('/:ibge/fluxo/:id/desativar', exigirAdmin, rota(async (req, res, ibge, id) => {
  const { rows } = await db.query(`UPDATE proc_fluxos SET versao_ativa = NULL, atualizado_por_email = $3, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'fluxo não encontrado'); res.json({ ok: true });
}));
router.get('/:ibge/fluxo/:id/versao/:v', exigirLogin, rota(async (req, res, ibge, id) => {
  const v = Number(req.params.v); if (!Number.isInteger(v) || v < 1) throw erroHttp(400, 'versão inválida');
  const { rows } = await db.query(`SELECT v.versao, v.nome, v.categoria_id, v.perfis, v.xml, v.propriedades, v.modelo, v.ativado_por_email, v.ativado_em
                                     FROM proc_fluxo_versoes v JOIN proc_fluxos f ON f.id = v.fluxo_id WHERE f.cod_ibge = $1 AND f.id = $2 AND v.versao = $3`, [ibge, id, v]);
  if (!rows[0]) throw erroHttp(404, 'versão não encontrada'); res.set('Cache-Control', 'no-store').json(rows[0]);
}));
router.delete('/:ibge/fluxo/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const m = motivoDe(req.body);
  const { rows } = await db.query(`UPDATE proc_fluxos SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4, versao_ativa = NULL WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), m]);
  if (!rows[0]) throw erroHttp(404, 'fluxo não encontrado'); res.json({ ok: true });
}));

module.exports = router;
module.exports.formularioDe = formularioDe;   // usados pelas solicitações (routes/solicitacoes.js)
module.exports.gruposDe = gruposDe;

/**
 * SGA — Social e habitacional (F184: Nova Prata NP23) · regras em server/habitacao.js · tabelas da migração 2026-12-29_habitacao.sql (sem ela, 503).
 *
 * /api/habitacao — só o administrador e os técnicos responsáveis indicados para o município: tudo aqui é dado pessoal, em parte de crianças. A lista, a ficha e o mapa
 * ficam no registro de acessos; os gráficos só têm totais. Nada sai na consulta pública nem na API de integração.
 *   GET    /:ibge                               programas, critérios em vigor e o que a pessoa pode fazer
 *   GET    /:ibge/familias?q&programa&situacao&faixa&ordem&pagina   50 por página · com todas=1, até 10.000, para a planilha
 *   POST   /:ibge/familias                      { pessoa_id | pessoa, endereco, observacao, lon, lat }
 *   GET, PUT, DELETE /:ibge/familia/:id         a ficha · { endereco, observacao[, lon, lat | sem_lugar] } · { motivo }
 *   POST   /:ibge/familia/:id/membros · PUT, DELETE /:ibge/membro/:id
 *   POST   /:ibge/familia/:id/avaliacoes        { data, respostas } — com os critérios em vigor · DELETE /:ibge/avaliacao/:id { motivo }
 *   POST   /:ibge/familia/:id/ocorrencias · DELETE /:ibge/ocorrencia/:id { motivo } — as do sistema não se apagam
 *   POST   /:ibge/familia/:id/inscricoes        { programa_id, data }
 *   POST   /:ibge/inscricao/:id/situacao        { situacao, data, motivo } e, para mutuário, os dados do contrato e a unidade
 *   PUT    /:ibge/inscricao/:id                 corrige o contrato e a unidade · DELETE { motivo } — só de candidato, para lançamento errado
 *   POST   /:ibge/programas · PUT, DELETE /:ibge/programa/:id
 *   PUT    /:ibge/criterios                     também precisa da permissão "configuracao" · grava uma versão nova; as avaliações feitas continuam na delas
 *   GET    /:ibge/lote?lon&lat                  o lote naquele ponto e as edificações dele, para o contrato
 *   GET    /:ibge/mapa[?programa]  ·  GET /:ibge/graficos[?programa]
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const BIC = require('./bic');
const PES = require('../cadastroPessoas');
const { norma } = require('../pesquisas');
const H = require('../habitacao');

const { erroHttp } = H, X = 'extensions.', POR_PAGINA = 50, MAX_LISTA = 10000, MAX_MAPA = 5000;
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const q0 = (s, p) => db.query(s, p);
const UNICOS = { hab_programas_nome: 'já existe um programa com esse nome', hab_familias_pessoa: 'essa pessoa já é responsável por uma família', hab_inscricoes_aberta: 'a família já está nesse programa', hab_inscricoes_unidade: 'essa unidade já está no contrato de outra família',
  hab_criterios_versao: 'outra pessoa gravou os critérios ao mesmo tempo: abra de novo', cad_pessoas_doc: 'já existe uma pessoa com esse CPF neste município: use a busca' };

function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"hab_/.test(e.message)) return res.status(503).json({ erro: 'o módulo social e habitacional ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: UNICOS[e.constraint] || 'registro repetido' });
  console.error('[habitacao]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o módulo social e habitacional' });
}
const rota = (fn, recurso) => [exigirLogin, async (req, res) => {
  const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = Number(s);
  try {
    for (const r of ['pesquisa'].concat(recurso || [])) if (!(await PERM.pode(req, ibge, r))) throw erroHttp(403, PERM.texto403(r));
    if (!(await BIC.vePessoais(req.usuario, ibge))) throw erroHttp(403, 'acesso restrito ao administrador e aos técnicos responsáveis indicados para este município');
    res.set('Cache-Control', 'no-store'); await fn(req, res, ibge);
  } catch (e) { falha(res, e); }
}];
const numeroId = v => (/^[1-9]\d{0,14}$/.test(String(v)) ? Number(v) : null);
const idDe = (req, erro) => { const n = numeroId(req.params.id); if (n == null) throw erroHttp(404, erro); return n; };
const motivoDe = b => { const m = String((b || {}).motivo || '').replace(/\s+/g, ' ').trim(); if (m.length < 5 || m.length > 300) throw erroHttp(400, 'informe o motivo (de 5 a 300 caracteres)'); return m; };
async function transacao(fn) {
  const cli = await db.connect();
  try { await cli.query('BEGIN'); const r = await fn(cli.query.bind(cli)); await cli.query('COMMIT'); return r; }
  catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}
const D = c => `to_char(${c}, 'YYYY-MM-DD') AS ${c.replace(/^\w+\./, '')}`;
const acesso = (q, req, ibge, acao, alvo) => BIC.anotar(q, ibge, req.usuario, acao, alvo);
/** o que o sistema registra no histórico da família */
const registrar = (q, req, ibge, fam, insc, data, tipo, descricao) => q(`INSERT INTO hab_ocorrencias (familia_id, inscricao_id, cod_ibge, data, tipo, descricao, sistema, por_email) VALUES ($1, $2, $3, $4, $5, $6, true, $7)`, [fam, insc, ibge, data, tipo, descricao || null, quem(req)]);
/** a família travada: tudo o que muda nela passa por aqui, um de cada vez */
async function familiaDe(q, ibge, id) { const r = (await q(`SELECT id FROM hab_familias WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL FOR UPDATE`, [ibge, id])).rows[0]; if (!r) throw erroHttp(404, 'família não encontrada'); }
/** o registro de uma tabela filha, com a família dele travada */
async function filho(q, ibge, tabela, id, erro) {
  const LER = `SELECT * FROM ${tabela} WHERE cod_ibge = $1 AND id = $2${tabela === 'hab_ocorrencias' ? ' AND excluido_em IS NULL' : ''}`, a = (await q(LER, [ibge, id])).rows[0]; if (!a) throw erroHttp(404, erro);
  await familiaDe(q, ibge, a.familia_id); const b = (await q(LER, [ibge, id])).rows[0]; if (!b) throw erroHttp(404, erro);          // apagado enquanto esperava a trava
  return b;
}
const vigente = async (q, ibge) => (await q(`SELECT id::float8 AS id, versao, definicao, criado_em, criado_por_email FROM hab_criterios WHERE cod_ibge = $1 ORDER BY versao DESC LIMIT 1`, [ibge])).rows[0] || null;
/** a última avaliação de cada família do município ($1), com o nome do grupo: a faixa, "antiga" (critérios anteriores) ou "sem" */
const AVAL = `a AS (SELECT DISTINCT ON (familia_id) familia_id, indice, faixa, criterios_id FROM hab_avaliacoes WHERE cod_ibge = $1 ORDER BY familia_id, data DESC, id DESC),
  v AS (SELECT id FROM hab_criterios WHERE cod_ibge = $1 ORDER BY versao DESC LIMIT 1),
  f AS (SELECT f.*, a.indice, a.faixa, CASE WHEN a.familia_id IS NULL THEN 'sem' WHEN a.criterios_id IS DISTINCT FROM (SELECT id FROM v) THEN 'antiga' ELSE 'atual' END AS avaliacao
          FROM hab_familias f LEFT JOIN a ON a.familia_id = f.id WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL)`;

/* ── consultas ─────────────────────────────────────────────────────────── */
router.get('/:ibge', rota(async (req, res, ibge) => {
  const [p, c, n] = await Promise.all([q0(`SELECT p.id::float8 AS id, p.nome, p.descricao, p.encerrado, (SELECT count(*)::int FROM hab_inscricoes i JOIN hab_familias f ON f.id = i.familia_id AND f.excluido_em IS NULL WHERE i.programa_id = p.id) AS inscricoes FROM hab_programas p WHERE p.cod_ibge = $1 ORDER BY lower(p.nome)`, [ibge]),
    vigente(q0, ibge), q0(`SELECT count(*)::int AS n FROM hab_familias WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])]);
  res.json({ habilitado: true, configura: await PERM.pode(req, ibge, 'configuracao'), hoje: hoje(), situacoes: H.SITUACOES, passos: H.PASSOS, sem_motivo: H.PRA_FRENTE, com_contrato: H.COM_CONTRATO, familias: n.rows[0].n, programas: p.rows, criterios: c });
}));

router.get('/:ibge/familias', rota(async (req, res, ibge) => {
  const p = [ibge], par = v => { p.push(v); return '$' + p.length; }, cs = [], k = req.query, t = String(k.q || '').replace(/\s+/g, ' ').trim().slice(0, 80), todas = k.todas === '1';
  if (t) { const doc = t.replace(/\D/g, ''), ou = [`${norma('p.nome')} LIKE ${norma(par('%' + t.replace(/[\\%_]/g, '\\$&') + '%') + '::text')}`]; if (/^[\d.\-\s]+$/.test(t) && doc.length >= 3) ou.push(`p.cpf_cnpj LIKE ${par(doc + '%')}`); if (numeroId(t) != null) ou.push(`f.id = ${par(numeroId(t))}`); cs.push('(' + ou.join(' OR ') + ')'); }
  if (k.programa || k.situacao) {
    const c = ['i.familia_id = f.id']; if (k.programa) { const n = numeroId(k.programa); if (n == null) throw erroHttp(400, 'programa inválido'); c.push(`i.programa_id = ${par(n)}`); }
    if (k.situacao) { if (!Object.hasOwn(H.SITUACOES, String(k.situacao))) throw erroHttp(400, 'situação inválida'); c.push(`i.situacao = ${par(String(k.situacao))}`); } cs.push(`EXISTS (SELECT 1 FROM hab_inscricoes i WHERE ${c.join(' AND ')})`);
  }
  if (k.faixa) cs.push(k.faixa === '*sem' ? `f.avaliacao = 'sem'` : k.faixa === '*antiga' ? `f.avaliacao = 'antiga'` : `f.avaliacao = 'atual' AND f.faixa = ${par(String(k.faixa).slice(0, 40))}`);
  const pag = /^[1-9]\d{0,5}$/.test(String(k.pagina)) ? Number(k.pagina) : 1, onde = cs.length ? 'WHERE ' + cs.join(' AND ') : '', de = `FROM f JOIN cad_pessoas p ON p.id = f.pessoa_id ${onde}`;
  const total = (await q0(`WITH ${AVAL} SELECT count(*)::int AS n ${de}`, p)).rows[0].n;
  const r = await q0(`WITH ${AVAL} SELECT f.id::float8 AS id, p.nome, p.cpf_cnpj, f.endereco, f.indice::float8 AS indice, f.faixa, f.avaliacao, 1 + (SELECT count(*)::int FROM hab_membros m WHERE m.familia_id = f.id) AS pessoas,
        (SELECT coalesce(json_agg(json_build_object('programa', g.nome, 'situacao', i.situacao) ORDER BY i.id DESC), '[]') FROM hab_inscricoes i JOIN hab_programas g ON g.id = i.programa_id WHERE i.familia_id = f.id) AS inscricoes ${de}
      ORDER BY ${k.ordem === 'indice' ? `(f.avaliacao = 'atual') DESC, f.indice DESC NULLS LAST, ` : k.ordem === 'antigas' ? 'f.criado_em, ' : ''}${norma('p.nome')}, f.id LIMIT ${todas ? MAX_LISTA : POR_PAGINA} OFFSET ${todas ? 0 : (pag - 1) * POR_PAGINA}`, p);
  if (r.rows.length) await acesso(null, req, ibge, todas ? 'exportou a lista de famílias da habitação' : 'consultou a lista de famílias da habitação', r.rows.length + ' de ' + total);          // sem o registro, a lista não sai
  res.json({ total, pagina: pag, por_pagina: POR_PAGINA, itens: r.rows.map(BIC.comDoc) });
}));

router.get('/:ibge/familia/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'família não encontrada');
  const f = (await q0(`SELECT f.id::float8 AS id, f.endereco, f.observacao, ${X}ST_X(f.geom) AS lon, ${X}ST_Y(f.geom) AS lat, f.criado_em, f.criado_por_email, row_to_json(x) AS pessoa FROM hab_familias f JOIN LATERAL (SELECT ${BIC.COLS_PESSOA} FROM cad_pessoas p WHERE p.id = f.pessoa_id) x ON true WHERE f.cod_ibge = $1 AND f.id = $2 AND f.excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!f) throw erroHttp(404, 'família não encontrada'); await acesso(null, req, ibge, 'consultou a ficha de família da habitação', 'família ' + id); const v = await vigente(q0, ibge);
  const [m, a, i, o] = await Promise.all([q0(`SELECT id::float8 AS id, nome, parentesco, ${D('nascimento')} FROM hab_membros WHERE familia_id = $1 ORDER BY nascimento NULLS LAST, id`, [id]),
    q0(`SELECT a.id::float8 AS id, ${D('a.data')}, a.indice::float8 AS indice, a.faixa, a.respostas, a.criado_por_email, k.id::float8 AS criterios_id, k.versao, k.definicao FROM hab_avaliacoes a JOIN hab_criterios k ON k.id = a.criterios_id WHERE a.familia_id = $1 ORDER BY a.data DESC, a.id DESC`, [id]),
    q0(`SELECT i.id::float8 AS id, i.programa_id::float8 AS programa_id, g.nome AS programa, i.situacao, ${D('i.inscrita_em')}, ${D('i.desde')}, i.contrato, ${D('i.contrato_data')}, i.valor::float8 AS valor, i.prazo_meses, i.unidade, i.lote_id::float8 AS lote_id, i.edificacao_id::float8 AS edificacao_id,
          (SELECT ${ROT_LOTE} FROM cad_lotes l WHERE l.id = i.lote_id AND l.cod_ibge = i.cod_ibge) AS lote, (SELECT ${ROT_ED} FROM cad_edificacoes e WHERE e.id = i.edificacao_id AND e.cod_ibge = i.cod_ibge) AS edificacao
          FROM hab_inscricoes i JOIN hab_programas g ON g.id = i.programa_id WHERE i.familia_id = $1 ORDER BY i.id DESC`, [id]),
    q0(`SELECT o.id::float8 AS id, ${D('o.data')}, o.tipo, o.descricao, o.sistema, o.por_email, o.em FROM hab_ocorrencias o WHERE o.familia_id = $1 AND o.excluido_em IS NULL ORDER BY o.data DESC, o.id DESC LIMIT 300`, [id])]);
  res.json(Object.assign(f, { pessoa: BIC.comDoc(f.pessoa), membros: m.rows, inscricoes: i.rows, ocorrencias: o.rows,
    avaliacoes: a.rows.map(({ definicao, respostas, criterios_id, ...x }) => Object.assign(x, { antiga: !v || criterios_id !== v.id, posicoes: respostas, respostas: definicao.criterios.map((c, n) => ({ pergunta: c.texto, resposta: c.opcoes[respostas[n]].texto, pontos: c.opcoes[respostas[n]].pontos })) })) }));
}));

const ROT_LOTE = `coalesce(nullif(l.inscricao, ''), nullif(l.cod_lote, ''), 'id ' || l.id)`, ROT_ED = `coalesce(nullif(concat_ws(' · ', nullif(e.inscricao, ''), 'unidade ' || nullif(e.unidade, ''), 'nº ' || nullif(e.numero_predial, '')), ''), 'id ' || e.id)`;
router.get('/:ibge/lote', rota(async (req, res, ibge) => {
  const [lon, lat] = pontoDe(req.query, true);
  const l = (await q0(`SELECT l.id::float8 AS id, ${ROT_LOTE} AS rotulo FROM cad_lotes l WHERE l.cod_ibge = $1 AND ${X}ST_Intersects(l.geom, ${X}ST_SetSRID(${X}ST_MakePoint($2, $3), 4674)) ORDER BY ${X}ST_Area(l.geom) LIMIT 1`, [ibge, lon, lat])).rows[0]; if (!l) throw erroHttp(404, 'nenhum lote do cadastro nesse ponto');
  l.edificacoes = (await q0(`SELECT e.id::float8 AS id, ${ROT_ED} AS rotulo FROM cad_edificacoes e JOIN cad_lotes l ON l.id = $2 AND l.cod_ibge = $1 WHERE e.cod_ibge = $1 AND ${X}ST_Intersects(l.geom, ${X}ST_PointOnSurface(e.geom)) ORDER BY 2 LIMIT 200`, [ibge, l.id])).rows;
  res.json(l);
}));

const programaPedido = req => { if (!req.query.programa) return null; const n = numeroId(req.query.programa); if (n == null) throw erroHttp(400, 'programa inválido'); return n; };
router.get('/:ibge/mapa', rota(async (req, res, ibge) => {
  const p = programaPedido(req);
  const [f, u] = await Promise.all([q0(`WITH ${AVAL} SELECT f.id::float8 AS id, f.faixa, f.avaliacao, ${X}ST_X(f.geom) AS lon, ${X}ST_Y(f.geom) AS lat FROM f WHERE f.geom IS NOT NULL AND ($2::bigint IS NULL OR EXISTS (SELECT 1 FROM hab_inscricoes i WHERE i.familia_id = f.id AND i.programa_id = $2)) ORDER BY f.id LIMIT ${MAX_MAPA + 1}`, [ibge, p]),
    q0(`SELECT i.familia_id::float8 AS familia_id, i.unidade, g.nome AS programa, ${X}ST_AsGeoJSON(coalesce(e.geom, l.geom), 7, 0)::json AS geometry FROM hab_inscricoes i JOIN hab_familias f ON f.id = i.familia_id AND f.excluido_em IS NULL JOIN hab_programas g ON g.id = i.programa_id
          JOIN cad_lotes l ON l.id = i.lote_id AND l.cod_ibge = i.cod_ibge LEFT JOIN cad_edificacoes e ON e.id = i.edificacao_id AND e.cod_ibge = i.cod_ibge WHERE i.cod_ibge = $1 AND i.situacao = 'mutuario' AND ($2::bigint IS NULL OR i.programa_id = $2) ORDER BY i.id LIMIT ${MAX_MAPA + 1}`, [ibge, p])]);
  if (f.rows.length + u.rows.length) await acesso(null, req, ibge, 'abriu o mapa das famílias da habitação', f.rows.length + ' famílias, ' + u.rows.length + ' unidades');
  res.json({ familias: f.rows.slice(0, MAX_MAPA), unidades: u.rows.slice(0, MAX_MAPA), mais: f.rows.length > MAX_MAPA || u.rows.length > MAX_MAPA });
}));

router.get('/:ibge/graficos', rota(async (req, res, ibge) => {
  const p = programaPedido(req), do_ = `($2::bigint IS NULL OR EXISTS (SELECT 1 FROM hab_inscricoes z WHERE z.familia_id = f.id AND z.programa_id = $2))`;
  const [t, s, g, x, b, o, m] = await Promise.all([
    q0(`SELECT count(*)::int AS familias, coalesce(sum(1 + (SELECT count(*) FROM hab_membros m WHERE m.familia_id = f.id)), 0)::int AS pessoas FROM hab_familias f WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL AND ${do_}`, [ibge, p]),
    q0(`SELECT i.situacao AS nome, count(*)::int AS n FROM hab_inscricoes i JOIN hab_familias f ON f.id = i.familia_id AND f.excluido_em IS NULL WHERE i.cod_ibge = $1 AND ($2::bigint IS NULL OR i.programa_id = $2) GROUP BY 1`, [ibge, p]),
    q0(`SELECT g.nome, count(*)::int AS n FROM hab_inscricoes i JOIN hab_familias f ON f.id = i.familia_id AND f.excluido_em IS NULL JOIN hab_programas g ON g.id = i.programa_id WHERE i.cod_ibge = $1 AND ($2::bigint IS NULL OR i.programa_id = $2) GROUP BY g.id ORDER BY 2 DESC, lower(g.nome)`, [ibge, p]),
    q0(`WITH ${AVAL} SELECT f.avaliacao, CASE WHEN f.avaliacao = 'atual' THEN f.faixa END AS nome, count(*)::int AS n FROM f WHERE ${do_} GROUP BY 1, 2`, [ibge, p]),
    q0(`SELECT b.nome, count(*)::int AS n FROM hab_familias f LEFT JOIN LATERAL (SELECT b.nome FROM cad_bairros b WHERE b.cod_ibge = f.cod_ibge AND ${X}ST_Intersects(b.geom, f.geom) ORDER BY b.id LIMIT 1) b ON true WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL AND ${do_} GROUP BY 1 ORDER BY (b.nome IS NULL), 2 DESC, 1`, [ibge, p]),
    q0(`SELECT o.tipo AS nome, count(*)::int AS n FROM hab_ocorrencias o JOIN hab_familias f ON f.id = o.familia_id AND f.excluido_em IS NULL WHERE o.cod_ibge = $1 AND NOT o.sistema AND o.excluido_em IS NULL AND ${do_} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 15`, [ibge, p]),
    q0(`SELECT to_char(d, 'YYYY-MM') AS nome, (SELECT count(*)::int FROM hab_ocorrencias o JOIN hab_familias f ON f.id = o.familia_id AND f.excluido_em IS NULL WHERE o.cod_ibge = $1 AND NOT o.sistema AND o.excluido_em IS NULL AND o.data >= d AND o.data < d + interval '1 month' AND ${do_}) AS n
          FROM generate_series(date_trunc('month', $3::date) - interval '11 months', date_trunc('month', $3::date), interval '1 month') d ORDER BY d`, [ibge, p, hoje()])]);
  res.json({ familias: t.rows[0].familias, pessoas: t.rows[0].pessoas, situacoes: s.rows, programas: g.rows, faixas: x.rows, bairros: b.rows, ocorrencias: o.rows, meses: m.rows });
}));

/* ── famílias ──────────────────────────────────────────────────────────── */
/** [lon, lat] do corpo ou da consulta; sem os dois, null (ou 400, quando obrigatório) */
function pontoDe(b, obrigatorio) {
  if (!obrigatorio && b.lon == null && b.lat == null) return null;
  const v = [b.lon, b.lat].map(x => (x == null || x === '' ? NaN : Number(x))); if (!(v[0] >= -75 && v[0] <= -28 && v[1] >= -34.5 && v[1] <= 6)) throw erroHttp(400, 'ponto inválido: marque o lugar no mapa'); return v;
}
const PONTO = (a, b) => `${X}ST_SetSRID(${X}ST_MakePoint($${a}::float8, $${b}::float8), 4674)`;
router.post('/:ibge/familias', rota(async (req, res, ibge) => {
  const b = req.body || {}, d = H.conferirFamilia(b), g = pontoDe(b), nova = b.pessoa_id == null ? PES.conferirPessoa(Object.assign({}, b.pessoa, { tipo: 'F' })) : null; let pid = nova ? null : numeroId(b.pessoa_id); if (!nova && pid == null) throw erroHttp(400, 'pessoa inválida');
  const id = await transacao(async q => {
    if ((await q(`SELECT count(*)::int AS n FROM hab_familias WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])).rows[0].n >= H.MAX_FAMILIAS) throw erroHttp(409, 'limite de ' + H.MAX_FAMILIAS + ' famílias por município');
    if (nova) {
      pid = Number((await q(`INSERT INTO cad_pessoas (cod_ibge, tipo, nome, cpf_cnpj, email, telefone, endereco, observacao, criado_por_email, atualizado_por_email) VALUES ($1, 'F', $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id`, [ibge, nova.nome, nova.cpf_cnpj, nova.email, nova.telefone, nova.endereco, nova.observacao, quem(req)])).rows[0].id);
      await acesso(q, req, ibge, 'incluiu pessoa', 'pessoa ' + pid);
    } else {
      const e = (await q(`SELECT tipo FROM cad_pessoas WHERE id = $1 AND cod_ibge = $2 AND excluido_em IS NULL FOR SHARE`, [pid, ibge])).rows[0]; if (!e) throw erroHttp(404, 'pessoa não encontrada neste município'); if (e.tipo !== 'F') throw erroHttp(400, 'o responsável pela família é uma pessoa física');
    }
    const n = Number((await q(`INSERT INTO hab_familias (cod_ibge, pessoa_id, endereco, observacao, geom, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, ${PONTO(5, 6)}, $7, $7) RETURNING id`, [ibge, pid, d.endereco, d.observacao, g && g[0], g && g[1], quem(req)])).rows[0].id);
    await registrar(q, req, ibge, n, null, hoje(), 'Família cadastrada'); await acesso(q, req, ibge, 'cadastrou família na habitação', 'família ' + n); return n;
  });
  res.status(201).json({ id });
}));
router.put('/:ibge/familia/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'família não encontrada'), b = req.body || {}, d = H.conferirFamilia(b), g = pontoDe(b);
  await transacao(async q => {
    await familiaDe(q, ibge, id); const a = (await q(`SELECT endereco, observacao, geom IS NOT NULL AS tem FROM hab_familias WHERE id = $1`, [id])).rows[0], tira = b.sem_lugar === true && !g && a.tem;
    await q(`UPDATE hab_familias SET endereco = $2, observacao = $3, atualizado_por_email = $4, atualizado_em = now() WHERE id = $1`, [id, d.endereco, d.observacao, quem(req)]);
    if (g) await q(`UPDATE hab_familias SET geom = ${PONTO(2, 3)} WHERE id = $1`, [id].concat(g)); if (tira) await q(`UPDATE hab_familias SET geom = NULL WHERE id = $1`, [id]);
    const m = [a.endereco !== d.endereco && 'endereço', a.observacao !== d.observacao && 'observação', (g || tira) && 'lugar no mapa'].filter(Boolean); if (m.length) await registrar(q, req, ibge, id, null, hoje(), 'Dados alterados', m.join(', '));
  });
  res.json({ id });
}));
router.delete('/:ibge/familia/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'família não encontrada'), motivo = motivoDe(req.body);
  await transacao(async q => {
    await familiaDe(q, ibge, id); if ((await q(`SELECT 1 FROM hab_inscricoes WHERE familia_id = $1 AND situacao = 'mutuario' LIMIT 1`, [id])).rows[0]) throw erroHttp(409, 'a família tem contrato em vigor: registre antes a quitação ou a rescisão');
    await q(`UPDATE hab_familias SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]); await acesso(q, req, ibge, 'excluiu família da habitação', 'família ' + id);
  });
  res.json({ excluido: id });
}));

/* ── membros, avaliações e ocorrências ─────────────────────────────────── */
const cheio = async (q, tabela, fam, max, oque) => { if ((await q(`SELECT count(*)::int AS n FROM ${tabela} WHERE familia_id = $1`, [fam])).rows[0].n >= max) throw erroHttp(409, 'limite de ' + max + ' ' + oque + ' por família'); };
router.post('/:ibge/familia/:id/membros', rota(async (req, res, ibge) => {
  const fam = idDe(req, 'família não encontrada'), d = H.conferirMembro(req.body, hoje());
  const id = await transacao(async q => { await familiaDe(q, ibge, fam); await cheio(q, 'hab_membros', fam, H.MAX_MEMBROS, 'pessoas'); const r = await q(`INSERT INTO hab_membros (familia_id, cod_ibge, nome, parentesco, nascimento) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [fam, ibge, d.nome, d.parentesco, d.nascimento]); await registrar(q, req, ibge, fam, null, hoje(), 'Pessoa incluída na família', d.parentesco); return Number(r.rows[0].id); });
  res.status(201).json({ id });
}));
router.put('/:ibge/membro/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'pessoa não encontrada'), d = H.conferirMembro(req.body, hoje());
  await transacao(async q => { const m = await filho(q, ibge, 'hab_membros', id, 'pessoa não encontrada'); await q(`UPDATE hab_membros SET nome = $2, parentesco = $3, nascimento = $4 WHERE id = $1`, [id, d.nome, d.parentesco, d.nascimento]); await registrar(q, req, ibge, m.familia_id, null, hoje(), 'Pessoa da família corrigida', d.parentesco); });
  res.json({ id });
}));
router.delete('/:ibge/membro/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'pessoa não encontrada');          // apaga de vez: não há por que guardar o dado de quem saiu da composição
  await transacao(async q => { const m = await filho(q, ibge, 'hab_membros', id, 'pessoa não encontrada'); await q(`DELETE FROM hab_membros WHERE id = $1`, [id]); await registrar(q, req, ibge, m.familia_id, null, hoje(), 'Pessoa retirada da família', m.parentesco); });
  res.json({ excluido: id });
}));

router.post('/:ibge/familia/:id/avaliacoes', rota(async (req, res, ibge) => {
  const fam = idDe(req, 'família não encontrada'), b = req.body || {}, { data } = H.conferirOcorrencia({ data: b.data, tipo: 'avaliação' }, hoje());
  const r = await transacao(async q => {
    await familiaDe(q, ibge, fam); const v = await vigente(q, ibge); if (!v) throw erroHttp(409, 'o município ainda não cadastrou os critérios do índice'); if (numeroId(b.criterios_id) !== v.id) throw erroHttp(409, 'os critérios mudaram: abra a avaliação de novo');
    const x = H.indice(v.definicao, b.respostas); await cheio(q, 'hab_avaliacoes', fam, H.MAX_AVALIACOES, 'avaliações');
    const n = Number((await q(`INSERT INTO hab_avaliacoes (familia_id, criterios_id, cod_ibge, data, respostas, indice, faixa, criado_por_email) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) RETURNING id`, [fam, v.id, ibge, data, JSON.stringify(b.respostas), x.indice, x.faixa, quem(req)])).rows[0].id);
    await registrar(q, req, ibge, fam, null, data, 'Avaliação de vulnerabilidade', 'índice ' + String(x.indice).replace('.', ',') + ' · ' + x.faixa); return Object.assign({ id: n }, x);
  });
  res.status(201).json(r);
}));
router.delete('/:ibge/avaliacao/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'avaliação não encontrada'), motivo = motivoDe(req.body);
  await transacao(async q => { const a = await filho(q, ibge, 'hab_avaliacoes', id, 'avaliação não encontrada'); await q(`DELETE FROM hab_avaliacoes WHERE id = $1`, [id]); await registrar(q, req, ibge, a.familia_id, null, hoje(), 'Avaliação excluída', 'índice ' + String(Number(a.indice)).replace('.', ',') + ' · ' + motivo); });
  res.json({ excluido: id });
}));

router.post('/:ibge/familia/:id/ocorrencias', rota(async (req, res, ibge) => {
  const fam = idDe(req, 'família não encontrada'), d = H.conferirOcorrencia(req.body, hoje());
  const id = await transacao(async q => { await familiaDe(q, ibge, fam); await cheio(q, 'hab_ocorrencias', fam, H.MAX_OCORRENCIAS, 'ocorrências'); return Number((await q(`INSERT INTO hab_ocorrencias (familia_id, cod_ibge, data, tipo, descricao, por_email) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [fam, ibge, d.data, d.tipo, d.descricao, quem(req)])).rows[0].id); });
  res.status(201).json({ id });
}));
router.delete('/:ibge/ocorrencia/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'ocorrência não encontrada'), motivo = motivoDe(req.body);
  await transacao(async q => { const o = await filho(q, ibge, 'hab_ocorrencias', id, 'ocorrência não encontrada'); if (o.sistema) throw erroHttp(409, 'esse registro é do sistema e não pode ser apagado'); await q(`UPDATE hab_ocorrencias SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]); });
  res.json({ excluido: id });
}));

/* ── inscrições e contratos ────────────────────────────────────────────── */
router.post('/:ibge/familia/:id/inscricoes', rota(async (req, res, ibge) => {
  const fam = idDe(req, 'família não encontrada'), b = req.body || {}, prog = numeroId(b.programa_id), { data } = H.conferirOcorrencia({ data: b.data, tipo: 'inscrição' }, hoje()); if (prog == null) throw erroHttp(400, 'escolha o programa');
  const id = await transacao(async q => {
    await familiaDe(q, ibge, fam); const g = (await q(`SELECT nome, encerrado FROM hab_programas WHERE id = $1 AND cod_ibge = $2 FOR SHARE`, [prog, ibge])).rows[0]; if (!g) throw erroHttp(400, 'escolha o programa'); if (g.encerrado) throw erroHttp(409, 'o programa está encerrado para inscrições');
    const n = Number((await q(`INSERT INTO hab_inscricoes (familia_id, programa_id, cod_ibge, situacao, inscrita_em, desde, criado_por_email) VALUES ($1, $2, $3, 'candidato', $4, $4, $5) RETURNING id`, [fam, prog, ibge, data, quem(req)])).rows[0].id);
    await registrar(q, req, ibge, fam, n, data, 'Inscrição', g.nome); return n;
  });
  res.status(201).json({ id });
}));
/** a unidade do contrato: o lote é do município e a edificação fica nele */
async function unidadeDe(q, ibge, b) {
  if (b.lote_id == null || b.lote_id === '') { if (b.edificacao_id) throw erroHttp(400, 'escolha o lote da edificação'); return [null, null]; }
  const l = numeroId(b.lote_id), e = b.edificacao_id == null || b.edificacao_id === '' ? null : numeroId(b.edificacao_id); if (l == null || !(await q(`SELECT 1 FROM cad_lotes WHERE id = $1 AND cod_ibge = $2`, [l, ibge])).rows[0]) throw erroHttp(400, 'o lote não existe neste município');
  if (b.edificacao_id && (e == null || !(await q(`SELECT 1 FROM cad_edificacoes e JOIN cad_lotes l ON l.id = $2 WHERE e.id = $1 AND e.cod_ibge = $3 AND ${X}ST_Intersects(l.geom, ${X}ST_PointOnSurface(e.geom))`, [e, l, ibge])).rows[0])) throw erroHttp(400, 'a edificação não fica nesse lote');
  return [l, e];
}
const CONTRATO = ['contrato', 'contrato_data', 'valor', 'prazo_meses', 'unidade'];
async function gravarContrato(q, ibge, id, b) {
  const d = H.conferirContrato(b, hoje()), u = await unidadeDe(q, ibge, b);
  await q(`UPDATE hab_inscricoes SET ${CONTRATO.map((k, i) => k + ' = $' + (i + 2)).join(', ')}, lote_id = $7, edificacao_id = $8 WHERE id = $1`, [id].concat(CONTRATO.map(k => d[k]), u));
}
const inscricaoDe = async (q, ibge, id) => { const i = await filho(q, ibge, 'hab_inscricoes', id, 'inscrição não encontrada'), x = (await q(`SELECT ${D('i.desde')}, g.nome AS programa FROM hab_inscricoes i JOIN hab_programas g ON g.id = i.programa_id WHERE i.id = $1`, [id])).rows[0]; return Object.assign(i, x); };
router.post('/:ibge/inscricao/:id/situacao', rota(async (req, res, ibge) => {
  const id = idDe(req, 'inscrição não encontrada'), b = req.body || {};
  await transacao(async q => {
    const i = await inscricaoDe(q, ibge, id), d = H.conferirMudanca(i, b, hoje());
    if (d.situacao === 'mutuario' && !H.COM_CONTRATO.includes(i.situacao)) await gravarContrato(q, ibge, id, b);
    await q(`UPDATE hab_inscricoes SET situacao = $2, desde = $3 WHERE id = $1`, [id, d.situacao, d.data]);
    await registrar(q, req, ibge, i.familia_id, id, d.data, H.SITUACOES[d.situacao], i.programa + (d.motivo ? ' · ' + d.motivo : ''));
  });
  res.json({ id });
}));
router.put('/:ibge/inscricao/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'inscrição não encontrada');
  await transacao(async q => { const i = await inscricaoDe(q, ibge, id); if (!H.COM_CONTRATO.includes(i.situacao)) throw erroHttp(409, 'só o mutuário tem contrato'); await gravarContrato(q, ibge, id, req.body || {}); await registrar(q, req, ibge, i.familia_id, id, hoje(), 'Contrato corrigido', i.programa); });
  res.json({ id });
}));
router.delete('/:ibge/inscricao/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'inscrição não encontrada'), motivo = motivoDe(req.body);
  await transacao(async q => {
    const i = await inscricaoDe(q, ibge, id); if (i.situacao !== 'candidato') throw erroHttp(409, 'só a inscrição de candidato pode ser excluída, para lançamento errado');
    await q(`UPDATE hab_ocorrencias SET inscricao_id = NULL WHERE inscricao_id = $1`, [id]); await q(`DELETE FROM hab_inscricoes WHERE id = $1`, [id]); await registrar(q, req, ibge, i.familia_id, null, hoje(), 'Inscrição excluída', i.programa + ' · ' + motivo);
  });
  res.json({ excluido: id });
}));

/* ── programas e critérios ─────────────────────────────────────────────── */
router.post('/:ibge/programas', rota(async (req, res, ibge) => {
  const d = H.conferirPrograma(req.body); if ((await q0(`SELECT count(*)::int AS n FROM hab_programas WHERE cod_ibge = $1`, [ibge])).rows[0].n >= H.MAX_PROGRAMAS) throw erroHttp(409, 'limite de ' + H.MAX_PROGRAMAS + ' programas por município');
  res.status(201).json({ id: Number((await q0(`INSERT INTO hab_programas (cod_ibge, nome, descricao, encerrado, criado_por_email) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [ibge, d.nome, d.descricao, d.encerrado, quem(req)])).rows[0].id) });
}));
router.put('/:ibge/programa/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'programa não encontrado'), d = H.conferirPrograma(req.body); if (!(await q0(`UPDATE hab_programas SET nome = $3, descricao = $4, encerrado = $5 WHERE cod_ibge = $1 AND id = $2 RETURNING id`, [ibge, id, d.nome, d.descricao, d.encerrado])).rows[0]) throw erroHttp(404, 'programa não encontrado');
  res.json({ id });
}));
router.delete('/:ibge/programa/:id', rota(async (req, res, ibge) => {
  const id = idDe(req, 'programa não encontrado'); if ((await q0(`SELECT 1 FROM hab_inscricoes WHERE programa_id = $1 AND cod_ibge = $2 LIMIT 1`, [id, ibge])).rows[0]) throw erroHttp(409, 'o programa tem inscrições (inclusive de famílias excluídas): encerre em vez de excluir');
  if (!(await q0(`DELETE FROM hab_programas WHERE cod_ibge = $1 AND id = $2 RETURNING id`, [ibge, id])).rows[0]) throw erroHttp(404, 'programa não encontrado');
  res.json({ excluido: id });
}));
router.put('/:ibge/criterios', rota(async (req, res, ibge) => {
  const d = H.conferirCriterios(req.body), v = await vigente(q0, ibge); if ((v ? v.versao : 0) !== Number(req.body.versao || 0)) throw erroHttp(409, UNICOS.hab_criterios_versao);
  if (v && JSON.stringify([v.definicao.criterios.map(c => [c.texto, c.opcoes.map(o => [o.texto, o.pontos])]), v.definicao.faixas.map(f => [f.nome, f.de, f.cor])]) === JSON.stringify([d.criterios.map(c => [c.texto, c.opcoes.map(o => [o.texto, o.pontos])]), d.faixas.map(f => [f.nome, f.de, f.cor])])) return res.json({ versao: v.versao, igual: true });
  const r = await q0(`INSERT INTO hab_criterios (cod_ibge, versao, definicao, criado_por_email) VALUES ($1, $2, $3::jsonb, $4) RETURNING versao`, [ibge, (v ? v.versao : 0) + 1, JSON.stringify(d), quem(req)]);
  res.status(201).json({ versao: r.rows[0].versao });
}, 'configuracao'));

module.exports = router;

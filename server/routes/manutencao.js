/**
 * SGA — Arborização e iluminação pública (F183: Nova Prata NP21; F182: Nova Prata NP20) · regras em server/manutencao.js · tabelas da migração
 * 2026-12-29_manutencao_urbana.sql (sem ela, 503).
 *
 * /api/manutencao/:ibge/:modulo (login; modulo: arborizacao ou iluminacao). Ler pede "pesquisa"; gravar, a permissão do módulo (arborizacao_gravar, iluminacao_gravar):
 *   GET  /                               o módulo (campos, tipos de chamado), o que a pessoa pode e os totais
 *   GET  /itens?bbox=                    até 3.000 itens que tocam a área, em GeoJSON · GET /itens/lista?q&retirados&apos  100 por vez
 *   GET  /perto?lon&lat                  o lote no ponto (ou o mais próximo, até 20 m) e o logradouro mais próximo (até 50 m), para sugerir o vínculo e o endereço
 *   GET  /area?bbox=                     tudo dos itens da área (até 3.000), com os chamados em andamento, para o aplicativo guardar no aparelho
 *   GET, PUT, DELETE /item/:id · POST /itens { codigo, endereco, observacao, dados, lote_id, lon, lat }
 *   GET  /chamados?situacao&tipo · GET /chamado/:id · POST /chamados · PUT /chamado/:id/recusar { motivo }
 *   GET  /ordens?situacao · GET /ordem/:id · POST /ordens { chamados, equipe, prevista_para, observacao } · PUT /ordem/:id/concluir · PUT /ordem/:id/cancelar { motivo }
 *   POST /item/:id/fotos e /chamado/:id/fotos (multipart: arquivo) · GET /foto/:id/link · DELETE /foto/:id
 *   GET, POST /materiais · PUT /material/:id · GET, POST /material/:id/movimentos               só no módulo com estoque
 *   GET  /relatorio?de&ate               itens por espécie ou lâmpada, chamados por tipo e situação, e o tempo médio até o serviço feito
 *
 * Solicitante e contato do chamado são dado pessoal: só o administrador e os técnicos responsáveis informam e veem, e a consulta fica registrada. Nada daqui sai na
 * consulta pública. O aplicativo de campo (F151: Nova Prata NP45) manda em cada gravação o objeto offline { chave, feito_em, forcar }, como no recadastramento: a mesma chave
 * não grava duas vezes, e a correção de um item que mudou no servidor depois de visto_em volta com 409 e conflito. A numeração de chamados e ordens é uma sequência por município e módulo.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const envio = require('../envio');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const BIC = require('./bic');
const { dia } = require('../patrimonio');
const { conferirOffline } = require('../recadastramentoOffline');
const M = require('../manutencao');

const { erroHttp } = M, X = 'extensions.', MAX_MAPA = 3000, PAGINA = 100;
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const q0 = (s, p) => db.query(s, p);
const upload = envio({ files: 1, fileSize: A.TAMANHO_MAX, fields: 3, fieldSize: 500 }).single('arquivo');
const PONTO = (a, b) => `${X}ST_SetSRID(${X}ST_MakePoint($${a}::float8, $${b}::float8), 4674)`;
const LL = t => `${X}ST_X(${t}.geom) AS lon, ${X}ST_Y(${t}.geom) AS lat`, DIA = (c, n) => `to_char(${c}, 'YYYY-MM-DD') AS ${n || c.split('.').pop()}`;

function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.conflito ? { conflito: true } : {}));
  if (e && e.code === '42P01' && /"mnt_/.test(e.message)) return res.status(503).json({ erro: 'este módulo ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: e.constraint === 'mnt_itens_codigo' ? 'já existe um item com esse código' : e.constraint === 'mnt_materiais_nome' ? 'já existe um material com esse nome' : 'registro repetido' });
  console.error('[manutencao]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o pedido' });
}
/** ctx: { ibge, mod, m (chave do módulo), id } */
const rota = (gravar, fn) => [exigirLogin, async (req, res) => {
  try {
    const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido');
    const ibge = Number(s), mod = M.moduloDe(req.params.modulo), rec = gravar ? mod.recurso : 'pesquisa';
    if (!(await PERM.pode(req, ibge, rec))) throw erroHttp(403, PERM.texto403(rec));
    let id = null; if (req.params.id !== undefined) { id = M.id(req.params.id); if (!id) throw erroHttp(404, 'registro não encontrado'); }
    res.set('Cache-Control', 'no-store'); await fn(req, res, { ibge, mod, m: mod.chave, id });
  } catch (e) { falha(res, e); }
}];
async function transacao(fn) {
  const cli = await db.connect();
  try { await cli.query('BEGIN'); const r = await fn(cli.query.bind(cli)); await cli.query('COMMIT'); return r; }
  catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}
const anotar = (q, req, item, acao, detalhe) => q('INSERT INTO mnt_historico (item_id, acao, detalhe, por_email) VALUES ($1, $2, $3, $4)', [item, acao, detalhe || null, quem(req)]);
const doAparelho = o => (o ? 'pelo aplicativo, em ' + new Date(o.feito_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : null);
/** grava uma vez só por chave do aparelho; o reenvio recebe a resposta da primeira vez */
async function umaVez(q, req, c, alvo, off, fazer) {
  if (!off) return fazer();
  const n = await q('INSERT INTO mnt_envios (chave, cod_ibge, modulo, alvo, feito_em, por_email) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (chave) DO NOTHING RETURNING chave', [off.chave, c.ibge, c.m, alvo, off.feito_em, quem(req)]);
  if (!n.rows[0]) {
    const r = (await q('SELECT resposta FROM mnt_envios WHERE chave = $1 AND cod_ibge = $2 AND modulo = $3 AND alvo = $4 AND por_email IS NOT DISTINCT FROM $5', [off.chave, c.ibge, c.m, alvo, quem(req)])).rows[0];
    if (!r) throw erroHttp(409, 'esta chave de envio já foi usada'); return Object.assign({}, r.resposta, { repetido: true });
  }
  const r = await fazer(); await q('UPDATE mnt_envios SET resposta = $2 WHERE chave = $1', [off.chave, JSON.stringify(r)]); return r;
}
const motivoDe = b => { const t = String((b || {}).motivo || '').replace(/\s+/g, ' ').trim(); if (t.length < 5 || t.length > 300) throw erroHttp(400, 'informe o motivo (de 5 a 300 caracteres)'); return t; };
/** próximo número da sequência; a trava dura até o fim da transação */
async function proximo(q, tabela, c) {
  await q('SELECT pg_advisory_xact_lock(hashtext($1))', [tabela + c.ibge + c.m]);
  return (await q(`SELECT coalesce(max(numero), 0) + 1 AS n FROM ${tabela} WHERE cod_ibge = $1 AND modulo = $2`, [c.ibge, c.m])).rows[0].n;
}

/* ── itens ─────────────────────────────────────────────────────────────── */
const ITEM = `i.id::float8 AS id, i.codigo, i.endereco, i.dados, i.lote_id::float8 AS lote_id, ${DIA('i.retirado_em')}, ${LL('i')}`;
async function itemDe(q, c, id, travar) {
  const r = (await q(`SELECT id::float8 AS id, codigo, ${DIA('retirado_em')}, ${X}ST_X(geom) AS lon, ${X}ST_Y(geom) AS lat, endereco FROM mnt_itens WHERE cod_ibge = $1 AND modulo = $2 AND id = $3 AND excluido_em IS NULL${travar ? ' FOR UPDATE' : ''}`, [c.ibge, c.m, id])).rows[0];
  if (!r) throw erroHttp(404, c.mod.item + ' não encontrad' + c.mod.artigo);
  return r;
}
async function loteOk(ibge, v) {
  if (v == null || v === '') return null;
  const id = M.id(v); if (!id || !(await q0('SELECT 1 FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, id])).rows[0]) throw erroHttp(400, 'o lote vinculado não existe neste município');
  return id;
}
async function perto(ibge, lon, lat) {
  const [l, r] = await Promise.all([
    q0(`SELECT id::float8 AS id, coalesce(nullif(inscricao, ''), nullif(cod_lote, ''), 'id ' || id) AS rotulo, round(${X}ST_Distance(geom::${X}geography, ${PONTO(2, 3)}::${X}geography)::numeric, 1)::float8 AS distancia_m
          FROM cad_lotes WHERE cod_ibge = $1 AND geom OPERATOR(${X}&&) ${X}ST_Expand(${PONTO(2, 3)}, 0.0004) AND ${X}ST_DWithin(geom::${X}geography, ${PONTO(2, 3)}::${X}geography, 20) ORDER BY 3, ${X}ST_Area(geom) LIMIT 1`, [ibge, lon, lat]),
    q0(`SELECT btrim(concat_ws(' ', tipo, nome)) AS nome FROM cad_logradouros WHERE cod_ibge = $1 AND nome IS NOT NULL AND geom OPERATOR(${X}&&) ${X}ST_Expand(${PONTO(2, 3)}, 0.001) AND ${X}ST_DWithin(geom::${X}geography, ${PONTO(2, 3)}::${X}geography, 50)
          ORDER BY ${X}ST_Distance(geom::${X}geography, ${PONTO(2, 3)}::${X}geography) LIMIT 1`, [ibge, lon, lat])]);
  return { lote: l.rows[0] || null, logradouro: r.rows[0] ? r.rows[0].nome : null };
}
const loteDoPonto = async (ibge, x, y) => { const l = (await perto(ibge, x, y)).lote; return l ? l.id : null; };
const pontoObrigatorio = b => { const p = M.pontoDe(b || {}); if (!p) throw erroHttp(400, 'marque o lugar no mapa'); return p; };

router.get('/:ibge/:modulo', rota(false, async (req, res, c) => {
  const n = async (s, p) => (await q0(s, p)).rows[0].n, k = [c.ibge, c.m];
  const [itens, abertos, ordens] = await Promise.all([n('SELECT count(*)::int AS n FROM mnt_itens WHERE cod_ibge = $1 AND modulo = $2 AND excluido_em IS NULL AND retirado_em IS NULL', k), n(`SELECT count(*)::int AS n FROM mnt_chamados WHERE cod_ibge = $1 AND modulo = $2 AND situacao = 'aberto'`, k), n(`SELECT count(*)::int AS n FROM mnt_ordens WHERE cod_ibge = $1 AND modulo = $2 AND situacao = 'aberta'`, k)]);
  res.json({ habilitado: true, modulo: c.mod, prioridades: M.PRIORIDADES, sit_chamado: M.SIT_CHAMADO, sit_ordem: M.SIT_ORDEM, max_fotos: M.MAX_FOTOS, hoje: hoje(), grava: await PERM.pode(req, c.ibge, c.mod.recurso), pessoais: await BIC.vePessoais(req.usuario, c.ibge), totais: { itens, abertos, ordens } });
}));
const caixaDe = v => { const b = String(v || '').split(',').map(Number); if (b.length !== 4 || !b.every(Number.isFinite) || !(b[0] < b[2] && b[1] < b[3])) throw erroHttp(400, 'bbox inválido (oeste,sul,leste,norte)'); return b; };
router.get('/:ibge/:modulo/area', rota(false, async (req, res, c) => {
  const { rows } = await q0(`SELECT ${ITEM}, i.observacao, i.atualizado_em, coalesce((SELECT json_agg(json_build_object('numero', h.numero, 'tipo', h.tipo, 'prioridade', h.prioridade, 'situacao', h.situacao, 'descricao', h.descricao) ORDER BY h.id) FROM mnt_chamados h WHERE h.item_id = i.id AND h.situacao IN ('aberto', 'em_ordem')), '[]') AS chamados
      FROM mnt_itens i WHERE i.cod_ibge = $1 AND i.modulo = $2 AND i.excluido_em IS NULL AND i.retirado_em IS NULL AND i.geom OPERATOR(${X}&&) ${X}ST_MakeEnvelope($3, $4, $5, $6, 4674) ORDER BY i.id LIMIT ${MAX_MAPA + 1}`, [c.ibge, c.m, ...caixaDe(req.query.bbox)]);
  const truncado = rows.length > MAX_MAPA; if (truncado) rows.length = MAX_MAPA; res.json({ truncado, itens: rows });
}));
router.get('/:ibge/:modulo/itens', rota(false, async (req, res, c) => {
  const b = caixaDe(req.query.bbox);
  const { rows } = await q0(`SELECT ${ITEM}, (SELECT count(*)::int FROM mnt_chamados h WHERE h.item_id = i.id AND h.situacao IN ('aberto', 'em_ordem')) AS chamados
      FROM mnt_itens i WHERE i.cod_ibge = $1 AND i.modulo = $2 AND i.excluido_em IS NULL AND i.retirado_em IS NULL AND i.geom OPERATOR(${X}&&) ${X}ST_MakeEnvelope($3, $4, $5, $6, 4674) ORDER BY i.id LIMIT ${MAX_MAPA + 1}`, [c.ibge, c.m, ...b]);
  const truncado = rows.length > MAX_MAPA; if (truncado) rows.length = MAX_MAPA;
  res.json({ type: 'FeatureCollection', truncado, features: rows.map(({ lon, lat, ...p }) => ({ type: 'Feature', id: p.id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: p })) });
}));
router.get('/:ibge/:modulo/itens/lista', rota(false, async (req, res, c) => {
  const q = String(req.query.q || '').trim().slice(0, 80), apos = M.id(req.query.apos) || 0, v = [c.ibge, c.m, req.query.retirados === '1'];
  let onde = `i.cod_ibge = $1 AND i.modulo = $2 AND i.excluido_em IS NULL AND (i.retirado_em IS NOT NULL) = $3`;
  if (q) { v.push('%' + q.replace(/[\\%_]/g, '\\$&') + '%'); onde += ` AND (i.codigo ILIKE $4 OR i.endereco ILIKE $4 OR (i.dados->>'${c.mod.grupo}') ILIKE $4${c.m === 'arborizacao' ? ` OR (i.dados->>'especie_cientifica') ILIKE $4` : ''})`; }
  const total = (await q0(`SELECT count(*)::int AS n FROM mnt_itens i WHERE ${onde}`, v)).rows[0].n;
  const { rows } = await q0(`SELECT ${ITEM} FROM mnt_itens i WHERE ${onde} AND i.id > $${v.length + 1} ORDER BY i.id LIMIT ${PAGINA + 1}`, v.concat([apos])), mais = rows.length > PAGINA; if (mais) rows.length = PAGINA;
  res.json({ total, itens: rows, proximo: mais ? rows[rows.length - 1].id : null });
}));
router.get('/:ibge/:modulo/perto', rota(false, async (req, res, c) => { const [x, y] = pontoObrigatorio(req.query); res.json(await perto(c.ibge, x, y)); }));
router.get('/:ibge/:modulo/item/:id', rota(false, async (req, res, c) => {
  const i = (await q0(`SELECT ${ITEM}, i.observacao, i.criado_por_email, i.criado_em, i.atualizado_por_email, i.atualizado_em, (SELECT coalesce(nullif(l.inscricao, ''), nullif(l.cod_lote, ''), 'id ' || l.id) FROM cad_lotes l WHERE l.id = i.lote_id AND l.cod_ibge = i.cod_ibge) AS lote
      FROM mnt_itens i WHERE i.cod_ibge = $1 AND i.modulo = $2 AND i.id = $3 AND i.excluido_em IS NULL`, [c.ibge, c.m, c.id])).rows[0]; if (!i) throw erroHttp(404, c.mod.item + ' não encontrad' + c.mod.artigo);
  const [f, h, k] = await Promise.all([fotosDe('item_id', c.id), q0('SELECT acao, detalhe, por_email, em FROM mnt_historico WHERE item_id = $1 ORDER BY id DESC LIMIT 100', [c.id]), q0(`SELECT id::float8 AS id, numero, tipo, situacao, prioridade, aberto_em FROM mnt_chamados WHERE item_id = $1 ORDER BY id DESC LIMIT 100`, [c.id])]);
  res.json(Object.assign(i, { fotos: f, historico: h.rows, chamados: k.rows }));
}));
router.post('/:ibge/:modulo/itens', rota(true, async (req, res, c) => {
  const d = M.conferirItem(c.mod, req.body, hoje()), [x, y] = pontoObrigatorio(req.body), off = conferirOffline(req.body.offline, Date.now());
  const lote = off && req.body.lote_id === undefined ? await loteDoPonto(c.ibge, x, y) : await loteOk(c.ibge, req.body.lote_id);          // em campo, sem rede, o aparelho não sabe o lote
  const r = await transacao(q => umaVez(q, req, c, 'item', off, async () => {
    const r = await q(`INSERT INTO mnt_itens (cod_ibge, modulo, codigo, endereco, observacao, dados, lote_id, geom, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, ${PONTO(8, 9)}, $10, $10) RETURNING id`, [c.ibge, c.m, d.codigo, d.endereco, d.observacao, JSON.stringify(d.dados), lote, x, y, quem(req)]);
    await anotar(q, req, r.rows[0].id, 'cadastro', doAparelho(off)); return { id: Number(r.rows[0].id) };
  }));
  res.status(201).json(r);
}));
router.put('/:ibge/:modulo/item/:id', rota(true, async (req, res, c) => {
  const d = M.conferirItem(c.mod, req.body, hoje()), p = M.pontoDe(req.body || {}), b = req.body || {}, off = conferirOffline(b.offline, Date.now()), lote = await loteOk(c.ibge, b.lote_id);
  const r = await transacao(q => umaVez(q, req, c, 'correcao', off, async () => {
    await itemDe(q, c, c.id, true);
    const a = (await q('SELECT codigo, endereco, observacao, dados, lote_id::float8 AS lote_id, atualizado_em FROM mnt_itens WHERE id = $1', [c.id])).rows[0];
    if (off && !off.forcar && new Date(b.visto_em || 0).getTime() !== new Date(a.atualizado_em).getTime()) throw Object.assign(erroHttp(409, 'o cadastro mudou no servidor depois que o aparelho o leu'), { conflito: true });
    await q('UPDATE mnt_itens SET codigo = $2, endereco = $3, observacao = $4, dados = $5, lote_id = $6, atualizado_por_email = $7, atualizado_em = now() WHERE id = $1', [c.id, d.codigo, d.endereco, d.observacao, JSON.stringify(d.dados), lote, quem(req)]);
    if (p) await q(`UPDATE mnt_itens SET geom = ${PONTO(2, 3)} WHERE id = $1`, [c.id, p[0], p[1]]);
    const m = [['código', a.codigo, d.codigo], ['endereço', a.endereco, d.endereco], ['observação', a.observacao, d.observacao], ['lote vinculado', a.lote_id, lote]].concat(c.mod.campos.map(k => [k.rotulo, a.dados[k.chave], d.dados[k.chave]])).filter(k => (k[1] == null ? null : k[1]) !== (k[2] == null ? null : k[2])).map(k => k[0]).concat(p ? ['lugar no mapa'] : []);
    if (m.length) await anotar(q, req, c.id, 'dados alterados', [m.join(', '), doAparelho(off)].filter(Boolean).join(' · '));
    return { id: c.id };
  }));
  res.json(r);
}));
router.delete('/:ibge/:modulo/item/:id', rota(true, async (req, res, c) => {
  const motivo = motivoDe(req.body);
  await transacao(async q => {
    await itemDe(q, c, c.id, true);
    if ((await q(`SELECT 1 FROM mnt_chamados WHERE item_id = $1 AND situacao IN ('aberto', 'em_ordem') LIMIT 1`, [c.id])).rows[0]) throw erroHttp(409, 'há chamado em andamento: conclua ou recuse antes');
    await q('UPDATE mnt_itens SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1', [c.id, quem(req), motivo]); await anotar(q, req, c.id, 'excluíd' + c.mod.artigo, motivo);
    const f = (await q('DELETE FROM mnt_fotos WHERE item_id = $1 RETURNING caminho', [c.id])).rows; if (f.length) await A.remover(f.map(x => x.caminho));          // por último: se o armazenamento falhar, nada é excluído
  });
  res.json({ excluido: c.id });
}));

/* ── chamados ──────────────────────────────────────────────────────────── */
const CHAMADO = `h.id::float8 AS id, h.numero, h.tipo, h.item_id::float8 AS item_id, h.endereco, h.especie, h.descricao, h.prioridade, h.situacao, h.motivo, ${DIA('h.fechado_em')}, h.aberto_por_email, h.aberto_em, ${LL('h')}, (SELECT i.codigo FROM mnt_itens i WHERE i.id = h.item_id) AS item_codigo`;
const ORDEM_DO = `(SELECT json_build_object('id', o.id, 'numero', o.numero) FROM mnt_ordem_chamados x JOIN mnt_ordens o ON o.id = x.ordem_id WHERE x.chamado_id = h.id AND (o.situacao = 'aberta' OR x.feito) ORDER BY o.id DESC LIMIT 1) AS ordem`;
const PRIO = `CASE h.prioridade WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END`;
router.get('/:ibge/:modulo/chamados', rota(false, async (req, res, c) => {
  const s = String(req.query.situacao || ''), t = String(req.query.tipo || ''); if ((s && !Object.hasOwn(M.SIT_CHAMADO, s)) || (t && !Object.hasOwn(c.mod.chamados, t))) throw erroHttp(400, 'filtro inválido');
  const { rows } = await q0(`SELECT ${CHAMADO}, ${ORDEM_DO}, count(*) OVER ()::int AS total FROM mnt_chamados h WHERE h.cod_ibge = $1 AND h.modulo = $2 AND ($3 = '' OR h.situacao = $3) AND ($4 = '' OR h.tipo = $4) ORDER BY ${PRIO}, h.id DESC LIMIT 500`, [c.ibge, c.m, s, t]);
  res.json({ total: rows[0] ? rows[0].total : 0, chamados: rows.map(({ total, ...r }) => r) });
}));
router.get('/:ibge/:modulo/chamado/:id', rota(false, async (req, res, c) => {
  const r = (await q0(`SELECT ${CHAMADO}, h.solicitante, h.contato FROM mnt_chamados h WHERE h.cod_ibge = $1 AND h.modulo = $2 AND h.id = $3`, [c.ibge, c.m, c.id])).rows[0]; if (!r) throw erroHttp(404, 'chamado não encontrado');
  const { solicitante, contato, ...h } = r, tem = !!(solicitante || contato), ve = await BIC.vePessoais(req.usuario, c.ibge);
  if (tem && ve) await BIC.anotar(null, c.ibge, req.usuario, 'consultou o solicitante de chamado de ' + c.mod.nome.toLowerCase(), 'chamado ' + h.numero);          // sem o registro da consulta, o nome não sai
  const o = await q0(`SELECT o.id::float8 AS id, o.numero, o.situacao, x.feito, x.nota FROM mnt_ordem_chamados x JOIN mnt_ordens o ON o.id = x.ordem_id WHERE x.chamado_id = $1 ORDER BY o.id DESC`, [c.id]);
  res.json(Object.assign(h, { solicitante: ve ? solicitante : null, contato: ve ? contato : null, solicitante_restrito: tem && !ve, fotos: await fotosDe('chamado_id', c.id), ordens: o.rows }));
}));
router.post('/:ibge/:modulo/chamados', rota(true, async (req, res, c) => {
  const d = M.conferirChamado(c.mod, req.body); if ((d.solicitante || d.contato) && !(await BIC.vePessoais(req.usuario, c.ibge))) throw erroHttp(403, 'só o administrador e os técnicos responsáveis informam o solicitante');
  const rua = d.ponto ? (await perto(c.ibge, d.ponto[0], d.ponto[1])).logradouro : null;
  const off = conferirOffline(req.body.offline, Date.now());
  const r = await transacao(q => umaVez(q, req, c, 'chamado', off, async () => {
    let p = d.ponto, endereco = rua;
    if (d.item_id) { const i = await itemDe(q, c, d.item_id, true); if (i.retirado_em) throw erroHttp(409, 'ess' + (c.mod.artigo === 'a' ? 'a ' : 'e ') + c.mod.item + ' já foi retirad' + c.mod.artigo); p = [i.lon, i.lat]; endereco = i.endereco; }
    const n = await proximo(q, 'mnt_chamados', c);
    const h = await q(`INSERT INTO mnt_chamados (cod_ibge, modulo, numero, tipo, item_id, geom, endereco, especie, descricao, prioridade, solicitante, contato, aberto_por_email) VALUES ($1, $2, $3, $4, $5, ${PONTO(6, 7)}, $8, $9, $10, $11, $12, $13, $14) RETURNING id::float8 AS id, numero`,
      [c.ibge, c.m, n, d.tipo, d.item_id, p[0], p[1], endereco, d.especie, d.descricao, d.prioridade, d.solicitante, d.contato, quem(req)]);
    if (d.solicitante || d.contato) await BIC.anotar(q, c.ibge, req.usuario, 'informou o solicitante de chamado de ' + c.mod.nome.toLowerCase(), 'chamado ' + n);
    if (d.item_id) await anotar(q, req, d.item_id, 'chamado ' + n + ' aberto', [c.mod.chamados[d.tipo], doAparelho(off)].filter(Boolean).join(' · '));
    return h.rows[0];
  }));
  res.status(201).json(r);
}));
router.put('/:ibge/:modulo/chamado/:id/recusar', rota(true, async (req, res, c) => {
  const motivo = motivoDe(req.body);
  await transacao(async q => {
    const h = (await q('SELECT numero, situacao, item_id FROM mnt_chamados WHERE cod_ibge = $1 AND modulo = $2 AND id = $3 FOR UPDATE', [c.ibge, c.m, c.id])).rows[0]; if (!h) throw erroHttp(404, 'chamado não encontrado');
    if (h.situacao !== 'aberto') throw erroHttp(409, h.situacao === 'em_ordem' ? 'o chamado está em uma ordem de serviço: conclua ou cancele a ordem' : 'o chamado já foi encerrado');
    await q(`UPDATE mnt_chamados SET situacao = 'recusado', motivo = $2, fechado_em = $3 WHERE id = $1`, [c.id, motivo, hoje()]);
    if (h.item_id) await anotar(q, req, h.item_id, 'chamado ' + h.numero + ' recusado', motivo);
  });
  res.json({ id: c.id, situacao: 'recusado' });
}));

/* ── ordens de serviço ─────────────────────────────────────────────────── */
const ORDEM = `o.id::float8 AS id, o.numero, o.equipe, ${DIA('o.prevista_para')}, o.observacao, o.situacao, o.motivo, ${DIA('o.concluida_em')}, o.fechada_por_email, o.criada_por_email, o.criada_em`;
router.get('/:ibge/:modulo/ordens', rota(false, async (req, res, c) => {
  const s = String(req.query.situacao || ''); if (s && !Object.hasOwn(M.SIT_ORDEM, s)) throw erroHttp(400, 'filtro inválido');
  res.json({ ordens: (await q0(`SELECT ${ORDEM}, (SELECT count(*)::int FROM mnt_ordem_chamados x WHERE x.ordem_id = o.id) AS chamados FROM mnt_ordens o WHERE o.cod_ibge = $1 AND o.modulo = $2 AND ($3 = '' OR o.situacao = $3) ORDER BY (o.situacao <> 'aberta'), o.id DESC LIMIT 500`, [c.ibge, c.m, s])).rows });
}));
router.get('/:ibge/:modulo/ordem/:id', rota(false, async (req, res, c) => {
  const o = (await q0(`SELECT ${ORDEM} FROM mnt_ordens o WHERE o.cod_ibge = $1 AND o.modulo = $2 AND o.id = $3`, [c.ibge, c.m, c.id])).rows[0]; if (!o) throw erroHttp(404, 'ordem de serviço não encontrada');
  const [h, m] = await Promise.all([q0(`SELECT ${CHAMADO}, x.feito, x.nota, (SELECT i.dados FROM mnt_itens i WHERE i.id = h.item_id) AS item_dados FROM mnt_ordem_chamados x JOIN mnt_chamados h ON h.id = x.chamado_id WHERE x.ordem_id = $1 ORDER BY ${PRIO}, h.numero`, [c.id]),
    q0('SELECT t.nome, t.unidade, (-e.delta)::float8 AS quantidade FROM mnt_estoque e JOIN mnt_materiais t ON t.id = e.material_id WHERE e.ordem_id = $1 ORDER BY lower(t.nome)', [c.id])]);
  res.json(Object.assign(o, { chamados: h.rows, materiais: m.rows }));
}));
router.post('/:ibge/:modulo/ordens', rota(true, async (req, res, c) => {
  const d = M.conferirOrdem(req.body, hoje());
  const r = await transacao(async q => {
    const h = (await q('SELECT id::float8 AS id, numero, situacao FROM mnt_chamados WHERE cod_ibge = $1 AND modulo = $2 AND id = ANY($3::bigint[]) ORDER BY id FOR UPDATE', [c.ibge, c.m, d.chamados])).rows;
    if (h.length !== d.chamados.length) throw erroHttp(404, 'chamado não encontrado'); const ruim = h.filter(x => x.situacao !== 'aberto'); if (ruim.length) throw erroHttp(409, 'já não está aberto: chamado ' + ruim.map(x => x.numero).join(', '));
    const o = (await q('INSERT INTO mnt_ordens (cod_ibge, modulo, numero, equipe, prevista_para, observacao, criada_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::float8 AS id, numero', [c.ibge, c.m, await proximo(q, 'mnt_ordens', c), d.equipe, d.prevista_para, d.observacao, quem(req)])).rows[0];
    await q('INSERT INTO mnt_ordem_chamados (ordem_id, chamado_id) SELECT $1, unnest($2::bigint[])', [o.id, d.chamados]); await q(`UPDATE mnt_chamados SET situacao = 'em_ordem' WHERE id = ANY($1::bigint[])`, [d.chamados]);
    return o;
  });
  res.status(201).json(r);
}));
async function ordemAberta(q, c) {
  const o = (await q(`SELECT numero, situacao, to_char(criada_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS criada FROM mnt_ordens WHERE cod_ibge = $1 AND modulo = $2 AND id = $3 FOR UPDATE`, [c.ibge, c.m, c.id])).rows[0];
  if (!o) throw erroHttp(404, 'ordem de serviço não encontrada'); if (o.situacao !== 'aberta') throw erroHttp(409, 'a ordem já foi ' + M.SIT_ORDEM[o.situacao].toLowerCase());
  return o;
}
router.put('/:ibge/:modulo/ordem/:id/concluir', rota(true, async (req, res, c) => {
  const novos = await transacao(async q => {
    const o = await ordemAberta(q, c), hs = new Map((await q(`SELECT h.id::float8 AS id, h.numero, h.tipo, h.item_id, h.especie, h.endereco, ${LL('h')} FROM mnt_ordem_chamados x JOIN mnt_chamados h ON h.id = x.chamado_id WHERE x.ordem_id = $1`, [c.id])).rows.map(h => [h.id, h]));
    const d = M.conferirConclusao(c.mod, req.body, [...hs.keys()], o.criada, hoje()), criados = [];
    for (const r of d.resultados) {
      const h = hs.get(r.id), faz = r.feito ? M.efeito(c.mod, h.tipo) : null; let item = h.item_id;
      await q('UPDATE mnt_ordem_chamados SET feito = $3, nota = $4 WHERE ordem_id = $1 AND chamado_id = $2', [c.id, r.id, r.feito, r.nota]);
      if (faz === 'cria') {
        item = (await q(`INSERT INTO mnt_itens (cod_ibge, modulo, endereco, dados, geom, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, ${PONTO(5, 6)}, $7, $7) RETURNING id`, [c.ibge, c.m, h.endereco, JSON.stringify({ especie_popular: h.especie, plantada_em: d.data }), h.lon, h.lat, quem(req)])).rows[0].id;
        await anotar(q, req, item, 'cadastro', 'plantio do chamado ' + h.numero); criados.push(Number(item));
      }
      if (faz === 'retira') await q('UPDATE mnt_itens SET retirado_em = $2 WHERE id = $1', [item, d.data]);
      await q(`UPDATE mnt_chamados SET situacao = $2, fechado_em = $3, item_id = $4 WHERE id = $1`, [r.id, r.feito ? 'feito' : 'aberto', r.feito ? d.data : null, item]);
      if (item) await anotar(q, req, item, 'chamado ' + h.numero + (r.feito ? ' feito' : ' não feito'), 'ordem ' + o.numero + ' · ' + c.mod.chamados[h.tipo] + (r.nota ? ' · ' + r.nota : ''));
    }
    for (const x of d.materiais.slice().sort((a, b) => a.id - b.id)) await mover(q, c, x.id, -x.quantidade, 'ordem ' + o.numero, req, c.id);
    await q(`UPDATE mnt_ordens SET situacao = 'concluida', concluida_em = $2, fechada_por_email = $3 WHERE id = $1`, [c.id, d.data, quem(req)]);
    return criados;
  });
  res.json({ id: c.id, situacao: 'concluida', itens_criados: novos });
}));
router.put('/:ibge/:modulo/ordem/:id/cancelar', rota(true, async (req, res, c) => {
  const motivo = motivoDe(req.body);
  await transacao(async q => {
    await ordemAberta(q, c); await q(`UPDATE mnt_ordens SET situacao = 'cancelada', motivo = $2, fechada_por_email = $3 WHERE id = $1`, [c.id, motivo, quem(req)]);
    await q(`UPDATE mnt_chamados SET situacao = 'aberto' WHERE id IN (SELECT chamado_id FROM mnt_ordem_chamados WHERE ordem_id = $1)`, [c.id]);
  });
  res.json({ id: c.id, situacao: 'cancelada' });
}));

/* ── estoque ───────────────────────────────────────────────────────────── */
const comEstoque = c => { if (!c.mod.estoque) throw erroHttp(404, 'este módulo não tem estoque'); };
const arred = v => Math.round(v * 1000) / 1000;
/** grava a entrada ou a saída; o material fica travado, e o saldo não fica negativo */
async function mover(q, c, id, delta, nota, req, ordem) {
  const t = (await q('SELECT nome, unidade FROM mnt_materiais WHERE cod_ibge = $1 AND modulo = $2 AND id = $3 FOR UPDATE', [c.ibge, c.m, id])).rows[0]; if (!t) throw erroHttp(404, 'material não encontrado');
  const saldo = Number((await q('SELECT coalesce(sum(delta), 0) AS s FROM mnt_estoque WHERE material_id = $1', [id])).rows[0].s), d = arred(delta); if (!d) throw erroHttp(400, 'informe a quantidade');
  if (saldo + d < 0) throw erroHttp(409, 'estoque insuficiente de ' + t.nome + ': há ' + String(saldo).replace('.', ',') + ' ' + t.unidade);
  await q('INSERT INTO mnt_estoque (material_id, delta, ordem_id, nota, por_email) VALUES ($1, $2, $3, $4, $5)', [id, d, ordem || null, nota, quem(req)]);
  return arred(saldo + d);
}
router.get('/:ibge/:modulo/materiais', rota(false, async (req, res, c) => {
  comEstoque(c); res.json({ materiais: (await q0('SELECT t.id::float8 AS id, t.nome, t.unidade, t.minimo::float8 AS minimo, coalesce((SELECT sum(e.delta) FROM mnt_estoque e WHERE e.material_id = t.id), 0)::float8 AS saldo FROM mnt_materiais t WHERE t.cod_ibge = $1 AND t.modulo = $2 ORDER BY lower(t.nome)', [c.ibge, c.m])).rows });
}));
router.post('/:ibge/:modulo/materiais', rota(true, async (req, res, c) => {
  comEstoque(c); const d = M.conferirMaterial(req.body); if ((await q0('SELECT count(*)::int AS n FROM mnt_materiais WHERE cod_ibge = $1 AND modulo = $2', [c.ibge, c.m])).rows[0].n >= M.MAX_MATERIAIS) throw erroHttp(409, 'limite de ' + M.MAX_MATERIAIS + ' materiais');
  res.status(201).json((await q0('INSERT INTO mnt_materiais (cod_ibge, modulo, nome, unidade, minimo, criado_por_email) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::float8 AS id', [c.ibge, c.m, d.nome, d.unidade, d.minimo, quem(req)])).rows[0]);
}));
router.put('/:ibge/:modulo/material/:id', rota(true, async (req, res, c) => {
  comEstoque(c); const d = M.conferirMaterial(req.body), r = await q0('UPDATE mnt_materiais SET nome = $4, unidade = $5, minimo = $6 WHERE cod_ibge = $1 AND modulo = $2 AND id = $3 RETURNING id::float8 AS id', [c.ibge, c.m, c.id, d.nome, d.unidade, d.minimo]);
  if (!r.rows[0]) throw erroHttp(404, 'material não encontrado'); res.json(r.rows[0]);
}));
router.get('/:ibge/:modulo/material/:id/movimentos', rota(false, async (req, res, c) => {
  comEstoque(c); if (!(await q0('SELECT 1 FROM mnt_materiais WHERE cod_ibge = $1 AND modulo = $2 AND id = $3', [c.ibge, c.m, c.id])).rows[0]) throw erroHttp(404, 'material não encontrado');
  res.json({ movimentos: (await q0('SELECT delta::float8 AS delta, nota, por_email, em FROM mnt_estoque WHERE material_id = $1 ORDER BY id DESC LIMIT 200', [c.id])).rows });
}));
router.post('/:ibge/:modulo/material/:id/movimentos', rota(true, async (req, res, c) => {
  comEstoque(c); const d = M.conferirMovimento(req.body); res.status(201).json({ saldo: await transacao(q => mover(q, c, c.id, d.delta, d.nota, req)) });
}));

/* ── fotos ─────────────────────────────────────────────────────────────── */
async function fotosDe(coluna, id) { return (await q0(`SELECT id::float8 AS id, nome, enviada_por_email, enviada_em FROM mnt_fotos WHERE ${coluna} = $1 ORDER BY id`, [id])).rows; }
const receber = (req, res) => new Promise((ok, erro) => upload(req, res, e => (!e ? ok() : erro(e.code === 'LIMIT_FILE_SIZE' ? erroHttp(413, 'a foto passa do limite de 10 MB') : erroHttp(400, 'envio inválido: mande a foto no campo "arquivo"')))));
for (const [alvo, coluna, tabela] of [['item', 'item_id', 'mnt_itens'], ['chamado', 'chamado_id', 'mnt_chamados']]) {
  const existe = async (q, c, travar) => { if (!(await q(`SELECT 1 FROM ${tabela} WHERE cod_ibge = $1 AND modulo = $2 AND id = $3${alvo === 'item' ? ' AND excluido_em IS NULL' : ''}${travar ? ' FOR UPDATE' : ''}`, [c.ibge, c.m, c.id])).rows[0]) throw erroHttp(404, 'registro não encontrado'); };
  router.post('/:ibge/:modulo/' + alvo + '/:id/fotos', rota(true, async (req, res, c) => {
    await existe(q0, c); await receber(req, res); const f = req.file; if (!f || !f.size) throw erroHttp(400, 'nenhuma foto recebida');
    const bruto = A.nomeDoEnvio(f.originalname), tipo = A.tipoDoConteudo(f.buffer, bruto); if (!/^image\//.test(tipo || '')) throw erroHttp(415, 'envie uma foto JPEG, PNG ou WebP');
    const fb = req.body || {}, off = conferirOffline(fb.chave ? { chave: fb.chave, feito_em: fb.feito_em } : null, Date.now()), nome = A.nomeLimpo(bruto, tipo), caminho = A.caminhoNovo(c.ibge, c.m, c.id, tipo); await A.enviar(caminho, f.buffer, tipo);
    try {
      const r = await transacao(q => umaVez(q, req, c, 'foto', off, async () => {
        await existe(q, c, true); if ((await q(`SELECT count(*)::int AS n FROM mnt_fotos WHERE ${coluna} = $1`, [c.id])).rows[0].n >= M.MAX_FOTOS) throw erroHttp(409, 'limite de ' + M.MAX_FOTOS + ' fotos');
        const x = await q(`INSERT INTO mnt_fotos (cod_ibge, modulo, ${coluna}, nome, tipo, tamanho, caminho, enviada_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::float8 AS id, nome`, [c.ibge, c.m, c.id, nome, tipo, f.size, caminho, quem(req)]);
        if (alvo === 'item') await anotar(q, req, c.id, 'foto incluída', [nome, doAparelho(off)].filter(Boolean).join(' · ')); return x.rows[0];
      }));
      if (r.repetido) await A.remover([caminho]);          // a imagem já tinha chegado
      res.status(201).json(r);
    } catch (e) { try { await A.remover([caminho]); } catch (_) { console.error('[manutencao] foto sem registro ficou no armazenamento: ' + caminho); } throw e; }
  }));
}
router.get('/:ibge/:modulo/foto/:id/link', rota(false, async (req, res, c) => {
  const f = (await q0('SELECT caminho FROM mnt_fotos WHERE cod_ibge = $1 AND modulo = $2 AND id = $3', [c.ibge, c.m, c.id])).rows[0]; if (!f) throw erroHttp(404, 'foto não encontrada');
  const l = await A.assinar(f.caminho, null); res.json({ url: l.url, expira_em_s: l.expira_em_s });
}));
router.delete('/:ibge/:modulo/foto/:id', rota(true, async (req, res, c) => {
  await transacao(async q => {
    const f = (await q('DELETE FROM mnt_fotos WHERE cod_ibge = $1 AND modulo = $2 AND id = $3 RETURNING caminho, nome, item_id', [c.ibge, c.m, c.id])).rows[0]; if (!f) throw erroHttp(404, 'foto não encontrada');
    if (f.item_id) await anotar(q, req, f.item_id, 'foto excluída', f.nome); await A.remover([f.caminho]);
  });
  res.json({ excluida: c.id });
}));

/* ── relatório ─────────────────────────────────────────────────────────── */
router.get('/:ibge/:modulo/relatorio', rota(false, async (req, res, c) => {
  const ate = req.query.ate ? dia(req.query.ate) : hoje(), de = req.query.de ? dia(req.query.de) : hoje().slice(0, 4) + '-01-01'; if (!de || !ate || de > ate) throw erroHttp(400, 'período inválido');
  const k = [c.ibge, c.m], grupo = g => q0(`SELECT coalesce(dados->>'${g}', 'Não informado') AS nome, count(*)::int AS n FROM mnt_itens WHERE cod_ibge = $1 AND modulo = $2 AND excluido_em IS NULL AND retirado_em IS NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 200`, k);
  const gs = [...new Set([c.mod.grupo, c.mod.cor, c.m === 'arborizacao' ? 'conflito' : 'material'])], DEL = `(aberto_em AT TIME ZONE 'America/Sao_Paulo')::date`;
  const [g, h, t, r] = await Promise.all([Promise.all(gs.map(grupo)), q0(`SELECT tipo, situacao, count(*)::int AS n FROM mnt_chamados WHERE cod_ibge = $1 AND modulo = $2 AND ${DEL} BETWEEN $3 AND $4 GROUP BY 1, 2`, k.concat([de, ate])),
    q0(`SELECT tipo, count(*)::int AS n, round(avg(fechado_em - ${DEL}), 1)::float8 AS dias FROM mnt_chamados WHERE cod_ibge = $1 AND modulo = $2 AND situacao = 'feito' AND fechado_em BETWEEN $3 AND $4 GROUP BY 1`, k.concat([de, ate])),
    q0('SELECT count(*)::int AS n FROM mnt_itens WHERE cod_ibge = $1 AND modulo = $2 AND excluido_em IS NULL AND retirado_em BETWEEN $3 AND $4', k.concat([de, ate]))]);
  res.json({ de, ate, itens: gs.map((x, i) => ({ campo: c.mod.campos.find(y => y.chave === x).rotulo, grupos: g[i].rows })), chamados: h.rows, feitos: t.rows, retirados: r.rows[0].n });
}));

module.exports = router;

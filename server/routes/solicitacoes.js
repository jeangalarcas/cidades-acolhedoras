/**
 * SGA — Processo digital, etapa 2: solicitações (server/routes/solicitacoes.js) · regras em server/solicitacao.js
 *
 *   GET    /api/processo/:ibge/solicitacoes/fluxos          login · fluxos ativos que o usuário pode abrir (pelo perfil)
 *   POST   /api/processo/:ibge/solicitacoes                 login · { fluxo_id, requerente{nome,cpf,telefone,email}, observacoes } → rascunho na 1ª etapa
 *   GET    /api/processo/:ibge/solicitacoes                 login · lista com filtros (Planalto nº 116, 117, 133, 134); formato=xlsx: planilha (nº 138)
 *   GET    /api/processo/:ibge/solicitacao/:id              login · detalhe, formulário da etapa, respostas, arquivos, opções e histórico
 *   PUT    /api/processo/:ibge/solicitacao/:id/respostas    grava as respostas da etapa (confere os tipos; a obrigatoriedade é conferida ao tramitar)
 *   POST   /api/processo/:ibge/solicitacao/:id/arquivo      multipart { arquivo, campo } · PDF ou JPEG até 10 MB (pelo conteúdo)
 *   GET    /api/processo/:ibge/solicitacao/:id/arquivo/:aid/link   endereço assinado de 10 minutos
 *   POST   /api/processo/:ibge/solicitacao/:id/enviar       quem abriu (ou admin) · rascunho → em andamento na 1ª etapa
 *   POST   /api/processo/:ibge/solicitacao/:id/tramitar     { opcao, parecer } · conclui a etapa pela opção escolhida
 *   POST   /api/processo/:ibge/solicitacao/:id/assumir      membro da equipe da etapa
 *   POST   /api/processo/:ibge/solicitacao/:id/encaminhar   { para } · para outro membro da equipe da mesma etapa (nº 113)
 *   POST   /api/processo/:ibge/solicitacao/:id/liberar      deixa sem analista (nº 114)
 *   POST   /api/processo/:ibge/solicitacao/:id/fase         admin · { etapa_id, motivo } · muda a fase à mão (nº 119)
 *   POST   /api/processo/:ibge/solicitacoes/transferir      admin · { de, para, motivo } · as solicitações de um analista para outro (nº 118)
 *
 * Temporizador (nº 97 e 128): antes de cada consulta e a cada minuto no servidor, a solicitação com prazo vencido vai
 * sozinha para a fase ligada à saída do temporizador da etapa.
 */
const express = require('express');
const multer = require('multer');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const P = require('../processo');
const S = require('../solicitacao');
const A = require('../armazenamento');
const X = require('../xlsx');
const proc = require('./processo');

const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const minusc = v => String(v == null ? '' : v).trim().toLowerCase();
const texto = (v, max) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.erros ? { erros: e.erros } : {}));
  if (e && e.code === '42P01' && /"proc_/.test(e.message || '')) return res.status(503).json({ erro: 'as solicitações do processo digital ainda não foram habilitadas neste ambiente', habilitado: false });
  console.error('[solicitacoes]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a solicitação' });
}
const rota = fn => async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, ibge, id); } catch (e) { falha(res, e); }
};

/* ── quem é o usuário: administrador, técnico responsável, equipes ───────── */
async function quemE(req, ibge) {
  const email = minusc(req.usuario && req.usuario.email);
  const eq = await db.query(`SELECT id FROM proc_equipes WHERE cod_ibge = $1 AND excluido_em IS NULL AND $2 = ANY(membros)`, [ibge, email]);
  let tecnico = false;
  try { tecnico = await require('./bic').ehTecnico(req.usuario, ibge); } catch (e) { if (e.code !== '42P01') throw e; }   // sem a tabela de técnicos: ninguém é técnico
  return { admin: !!(req.usuario && req.usuario.admin), tecnico, email, equipes: eq.rows.map(r => Number(r.id)) };
}
/* ── versões, solicitação e evento ────────────────────────────────────── */
async function versaoDe(fluxoId, versao, cache) {
  const k = fluxoId + '/' + versao; if (cache && cache.has(k)) return cache.get(k);
  const { rows } = await db.query(`SELECT fluxo_id, versao, nome, categoria_id, perfis, propriedades, modelo FROM proc_fluxo_versoes WHERE fluxo_id = $1 AND versao = $2`, [fluxoId, versao]);
  if (!rows[0]) throw erroHttp(500, 'versão do fluxo não encontrada');
  if (cache) cache.set(k, rows[0]); return rows[0];
}
const COLS = `s.id, s.cod_ibge, s.fluxo_id, s.versao, s.categoria_id, s.situacao, s.etapa_id, s.etapa_desde, s.equipe_id, s.analista_email, s.prazo_em, s.prazo_destino, s.resultado,
              s.requerente_nome, s.requerente_cpf, s.requerente_telefone, s.requerente_email, s.observacoes, s.aberta_por_email, s.aberta_em, s.enviada_em, s.atualizada_em, s.encerrada_em,
              extensions.ST_X(s.geom) AS lon, extensions.ST_Y(s.geom) AS lat`;
async function solDe(ibge, id) {
  const { rows } = await db.query(`SELECT ${COLS} FROM proc_solicitacoes s WHERE s.cod_ibge = $1 AND s.id = $2`, [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'solicitação não encontrada');
  return Object.assign(rows[0], { id: Number(rows[0].id), fluxo_id: Number(rows[0].fluxo_id), equipe_id: rows[0].equipe_id == null ? null : Number(rows[0].equipe_id) });
}
const AVISAM = new Set(['tramitacao', 'temporizador', 'fase_manual', 'encerramento', 'parecer']);   // aviso no celular do requerente (server/routes/solicitacaoApp.js)
async function evento(sid, tipo, o) {
  o = o || {};
  await db.query(`INSERT INTO proc_solic_eventos (solicitacao_id, tipo, de_etapa, para_etapa, de_analista, para_analista, texto, por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [sid, tipo, o.de_etapa || null, o.para_etapa || null, o.de_analista || null, o.para_analista || null, o.texto ? String(o.texto).slice(0, 2000) : null, o.por || null]);
  if (AVISAM.has(tipo)) setImmediate(() => require('./solicitacaoApp').avisar(sid, tipo));
}
/** muda a etapa (e o que vem com ela); só grava se a solicitação ainda estiver onde se esperava */
async function aplicar(sid, e, deEtapa, extra) {
  const { rows } = await db.query(`UPDATE proc_solicitacoes SET situacao = $3, etapa_id = $4, etapa_desde = now(), equipe_id = $5, analista_email = $6, prazo_em = $7, prazo_destino = $8, resultado = $9,
                                          encerrada_em = CASE WHEN $3 = 'encerrada' THEN now() ELSE NULL END, enviada_em = coalesce(enviada_em, CASE WHEN $3 <> 'rascunho' THEN now() END), atualizada_em = now()
                                    WHERE id = $1 AND etapa_id IS NOT DISTINCT FROM $2 ${extra || ''} RETURNING id`,
    [sid, deEtapa, e.situacao, e.etapa_id, e.equipe_id, e.analista_email, e.prazo_em, e.prazo_destino, e.resultado]);
  if (!rows[0]) throw erroHttp(409, 'a solicitação mudou enquanto isso: abra de novo');
}
const nomeNo = (ver, id) => { const n = S.indice(ver.modelo).nos.get(String(id)); return n ? (n.nome || n.id) : id; };

/* ── temporizador: o que venceu vai sozinho para a fase de destino ─────── */
async function vencidos(ibge) {
  const { rows } = await db.query(`SELECT id, fluxo_id, versao, etapa_id, prazo_destino FROM proc_solicitacoes WHERE cod_ibge = $1 AND situacao = 'andamento' AND prazo_em <= now() ORDER BY prazo_em LIMIT 200`, [ibge]);
  const cache = new Map(); let n = 0;
  for (const r of rows) {
    try {
      const ver = await versaoDe(r.fluxo_id, r.versao, cache), e = S.entrar(ver.modelo, ver.propriedades, r.prazo_destino, new Date());
      await aplicar(r.id, e, r.etapa_id, 'AND situacao = \'andamento\' AND prazo_em <= now()');
      await evento(r.id, e.situacao === 'encerrada' ? 'encerramento' : 'temporizador', { de_etapa: r.etapa_id, para_etapa: e.etapa_id,
        texto: 'prazo da etapa ' + nomeNo(ver, r.etapa_id) + ' vencido: foi sozinha para ' + nomeNo(ver, e.etapa_id) + (e.resultado ? ' (' + e.resultado + ')' : '') });
      n++;
    } catch (e) { if (e.status !== 409) console.error('[solicitacoes] temporizador', r.id, e.message); }
  }
  return n;
}
async function vencidosTodos() {
  try { const { rows } = await db.query(`SELECT DISTINCT cod_ibge FROM proc_solicitacoes WHERE situacao = 'andamento' AND prazo_em <= now()`); for (const r of rows) await vencidos(r.cod_ibge); }
  catch (e) { if (e.code !== '42P01') console.error('[solicitacoes] temporizador', e.message); }
}

/* ── contexto de uma solicitação para quem pede ───────────────────────── */
async function contexto(req, ibge, id, cache) {
  await vencidos(ibge);
  const sol = await solDe(ibge, id), ver = await versaoDe(sol.fluxo_id, sol.versao, cache), quem = await quemE(req, ibge);
  const props = ver.propriedades || {}, pe = props[sol.etapa_id] || {};
  if (!S.podeVer(sol, quem, pe.visualizadores)) throw erroHttp(403, 'você não tem acesso a esta solicitação');
  return { sol, ver, quem, props, pe, pessoais: S.vePessoais(sol, quem) };
}
/** formulário de uma etapa (campos abertos) ou null */
async function formEtapa(ibge, ver, etapaId) {
  const p = (ver.propriedades || {})[etapaId] || {}; if (p.formulario_id == null) return null;
  const f = await proc.formularioDe(ibge, p.formulario_id);
  return { id: f.id, nome: f.nome, campos: f.campos, permissoes: f.permissoes || {}, obrigatorios: p.obrigatorios || {} };
}
/** quem pode mexer nas respostas da etapa: no rascunho, quem abriu (ou admin); depois, quem atua na etapa e pode preencher o formulário */
function podeResponder(c, f) {
  const { sol, quem } = c;
  if (sol.situacao === 'rascunho') return (quem.admin || minusc(sol.aberta_por_email) === quem.email) && (!f || S.podePreencher(f.permissoes, quem));
  return S.atuaNaEtapa(sol, quem) && (!f || S.podePreencher(f.permissoes, quem)) && (!sol.analista_email || quem.admin || minusc(sol.analista_email) === quem.email);
}
async function respostasDe(sid, etapaId) {
  const { rows } = await db.query(`SELECT etapa_id, formulario_id, valores, enviado_por_email, enviado_em, atualizado_em FROM proc_solic_respostas WHERE solicitacao_id = $1 ${etapaId ? 'AND etapa_id = $2' : ''} ORDER BY enviado_em`, etapaId ? [sid, etapaId] : [sid]);
  return rows;
}
/** confere as respostas (tipos; com obrigatoriedade quando pedido) trocando o arquivo pelo que foi enviado e conferindo o lote no município */
async function conferirRespostas(ibge, sid, etapaId, f, valores, comObrigatorios) {
  const v = Object.assign({}, valores || {}), extras = {}, erros = {};
  for (const c of f.campos.filter(x => x.tipo === 'arquivo')) {
    const x = v[c.chave]; if (x == null || x === '') continue;
    const aid = idDe(x && x.arquivo_id);
    const r = aid && await db.query(`SELECT id, nome, tipo, tamanho FROM proc_solic_arquivos WHERE id = $1 AND solicitacao_id = $2 AND etapa_id = $3 AND campo = $4`, [aid, sid, etapaId, c.chave]);
    if (!r || !r.rows[0]) { erros[c.chave] = 'envie o arquivo pelo campo antes de gravar'; delete v[c.chave]; continue; }
    v[c.chave] = { arquivo_id: Number(r.rows[0].id), nome: r.rows[0].nome, tipo: r.rows[0].tipo, tamanho: Number(r.rows[0].tamanho) };
  }
  const obrig = comObrigatorios ? f.obrigatorios : Object.fromEntries(f.campos.map(c => [c.chave, false]));
  const r = P.validarRespostas(f.campos, v, obrig);
  f.campos.filter(c => c.tipo === 'arquivo').forEach(c => { if (r.valores[c.chave] && v[c.chave] && v[c.chave].arquivo_id) r.valores[c.chave] = v[c.chave]; });
  for (const c of f.campos.filter(x => x.tipo === 'imovel')) {
    const x = r.valores[c.chave]; if (!x) continue;
    const l = await db.query(`SELECT id, inscricao, cod_lote FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, x.lote_id]);
    if (!l.rows[0]) { r.erros[c.chave] = 'o lote não está no cadastro deste município'; delete r.valores[c.chave]; } else { extras[c.chave] = [l.rows[0].inscricao, l.rows[0].cod_lote].filter(Boolean).join(' '); }
  }
  Object.assign(r.erros, erros);
  return { erros: r.erros, valores: r.valores, extras };
}
/** posição da solicitação: o primeiro campo de mapa; senão, um ponto dentro do primeiro lote escolhido */
async function atualizarPosicao(ibge, sid) {
  // o local marcado no mapa pelo requerente (aplicativo) vale primeiro
  try {
    const l = await db.query(`UPDATE proc_solicitacoes s SET geom = l.geom FROM proc_solic_locais l WHERE l.solicitacao_id = s.id AND s.id = $1 RETURNING s.id`, [sid]);
    if (l.rows[0]) return;
  } catch (e) { if (e.code !== '42P01') throw e; }
  const rs = await db.query(`SELECT r.valores, r.formulario_id FROM proc_solic_respostas r WHERE r.solicitacao_id = $1 ORDER BY r.enviado_em`, [sid]);
  let pt = null, lote = null;
  for (const r of rs.rows) {
    if (r.formulario_id == null) continue;
    let f; try { f = await proc.formularioDe(ibge, r.formulario_id); } catch (_) { continue; }
    pt = pt || S.pontoDe(f.campos, r.valores);
    const ci = f.campos.find(c => c.tipo === 'imovel' && r.valores[c.chave]); if (!lote && ci) lote = r.valores[ci.chave].lote_id;
  }
  if (pt) await db.query(`UPDATE proc_solicitacoes SET geom = extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674) WHERE id = $1`, [sid, pt.lon, pt.lat]);
  else if (lote) await db.query(`UPDATE proc_solicitacoes SET geom = (SELECT extensions.ST_PointOnSurface(geom) FROM cad_lotes WHERE cod_ibge = $2 AND id = $3) WHERE id = $1`, [sid, ibge, lote]);
}

/* ── fluxos que o usuário pode abrir ───────────────────────────────────── */
router.get('/:ibge/solicitacoes/fluxos', exigirLogin, rota(async (req, res, ibge) => {
  const quem = await quemE(req, ibge);
  const { rows } = await db.query(`SELECT f.id, v.nome, v.versao, v.categoria_id, c.nome AS categoria, v.perfis, v.modelo, v.propriedades FROM proc_fluxos f
                                     JOIN proc_fluxo_versoes v ON v.fluxo_id = f.id AND v.versao = f.versao_ativa LEFT JOIN proc_categorias c ON c.id = v.categoria_id
                                    WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL ORDER BY lower(v.nome)`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.filter(r => S.podeAbrir(r.perfis, quem)).map(r => {
    const ini = S.etapaInicial(r.modelo);
    return { id: Number(r.id), nome: r.nome, versao: r.versao, categoria_id: r.categoria_id == null ? null : Number(r.categoria_id), categoria: r.categoria, etapa_inicial: ini, etapa_nome: ini ? nomeNo(r, ini) : null };
  }) });
}));

/* ── abrir (rascunho na primeira etapa) ───────────────────────────────── */
router.post('/:ibge/solicitacoes', exigirLogin, rota(async (req, res, ibge) => {
  const c = req.body || {}, fid = idDe(c.fluxo_id); if (!fid) throw erroHttp(400, 'escolha o fluxo');
  const f = await db.query(`SELECT f.id, f.versao_ativa FROM proc_fluxos f WHERE f.cod_ibge = $1 AND f.id = $2 AND f.excluido_em IS NULL`, [ibge, fid]);
  if (!f.rows[0]) throw erroHttp(404, 'fluxo não encontrado');
  if (f.rows[0].versao_ativa == null) throw erroHttp(400, 'o fluxo não está ativo');
  const ver = await versaoDe(fid, f.rows[0].versao_ativa), quem = await quemE(req, ibge);
  if (!S.podeAbrir(ver.perfis, quem)) throw erroHttp(403, 'o seu perfil não pode abrir solicitações neste fluxo');
  const ini = S.etapaInicial(ver.modelo); if (!ini) throw erroHttp(422, 'o fluxo ativo não começa por uma tarefa: corrija o desenho e ative de novo');
  const r = S.conferirRequerente(c.requerente);
  const { rows } = await db.query(`INSERT INTO proc_solicitacoes (cod_ibge, fluxo_id, versao, categoria_id, situacao, etapa_id, etapa_desde, requerente_nome, requerente_cpf, requerente_telefone, requerente_email, observacoes, aberta_por_email)
                                   VALUES ($1, $2, $3, $4, 'rascunho', $5, now(), $6, $7, $8, $9, $10, $11) RETURNING id, aberta_em`,
    [ibge, fid, ver.versao, ver.categoria_id, ini, r.nome, r.cpf, r.telefone, r.email, texto(c.observacoes, 2000), quem.email]);
  const sid = Number(rows[0].id); await evento(sid, 'abertura', { para_etapa: ini, texto: 'rascunho aberto no fluxo ' + ver.nome + ' (versão ' + ver.versao + ')', por: quem.email });
  res.status(201).json({ id: sid, codigo: S.codigo(rows[0].aberta_em, sid) });
}));

/* ── lista e pesquisa ─────────────────────────────────────────────────── */
async function lista(req, ibge) {
  await vencidos(ibge);
  const quem = await quemE(req, ibge), q = req.query, w = ['s.cod_ibge = $1'], a = [ibge], p = v => { a.push(v); return '$' + a.length; };
  const pessoais = quem.admin || quem.tecnico;
  if (!S.ehAnalista(quem)) w.push(`(lower(s.aberta_por_email) = ${p(quem.email)} OR coalesce(v.propriedades->s.etapa_id->'visualizadores', '[]'::jsonb) ? ${p(quem.email)})`);
  if (q.codigo) { const i = S.idDoCodigo(q.codigo); w.push(i ? 's.id = ' + p(i) : 'false'); }
  const data = (v, nome) => { if (v == null || v === '') return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || !P.dataValida(v)) throw erroHttp(400, 'data inválida em ' + nome); return v; };
  const dia = (col, de, ate, nome) => { const d1 = data(de, nome), d2 = data(ate, nome);
    if (d1) w.push(`${col} >= (${p(d1)}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`); if (d2) w.push(`${col} < ((${p(d2)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`); };
  dia('s.aberta_em', q.criada_de, q.criada_ate, 'criação'); dia('s.atualizada_em', q.atualizada_de, q.atualizada_ate, 'última atualização');
  if (q.cpf) { if (!pessoais) throw erroHttp(403, 'pesquisa por CPF restrita ao administrador e aos técnicos responsáveis'); const d = String(q.cpf).replace(/\D/g, ''); if (!d) throw erroHttp(400, 'CPF inválido');
    w.push(`(regexp_replace(coalesce(s.requerente_cpf, ''), '\\D', '', 'g') LIKE ${p('%' + d + '%')} OR EXISTS (SELECT 1 FROM proc_solic_respostas r WHERE r.solicitacao_id = s.id AND r.busca_pessoal LIKE ${p('%' + d + '%')}))`); }
  if (q.obs) w.push(`s.observacoes ILIKE ${p('%' + String(q.obs).trim() + '%')}`);
  if (q.resposta) { const t = '%' + String(q.resposta).trim() + '%';
    w.push(`EXISTS (SELECT 1 FROM proc_solic_respostas r WHERE r.solicitacao_id = s.id AND (r.busca ILIKE ${p(t)}${pessoais ? ' OR r.busca_pessoal ILIKE ' + p(t) : ''}))`); }
  if (q.requerente) { const t = '%' + String(q.requerente).trim() + '%', d = String(q.requerente).replace(/\D/g, '');
    w.push(pessoais ? `(s.requerente_nome ILIKE ${p(t)} OR s.requerente_email ILIKE ${p(t)}${d.length >= 4 ? ` OR regexp_replace(coalesce(s.requerente_telefone, ''), '\\D', '', 'g') LIKE ${p('%' + d + '%')}` : ''})` : `s.requerente_nome ILIKE ${p(t)}`); }
  if (q.analista) w.push(`s.analista_email ILIKE ${p('%' + String(q.analista).trim() + '%')}`);
  if (q.sem_analista === '1') w.push(`s.situacao = 'andamento' AND s.analista_email IS NULL`);
  if (q.categoria_id) { const c = idDe(q.categoria_id); if (!c) throw erroHttp(400, 'categoria inválida'); w.push(`s.categoria_id IN (SELECT id FROM proc_categorias WHERE cod_ibge = $1 AND (id = ${p(c)} OR pai_id = $${a.length}))`); }
  if (q.fluxo_id) { const f = idDe(q.fluxo_id); if (!f) throw erroHttp(400, 'fluxo inválido'); w.push('s.fluxo_id = ' + p(f)); }
  if (q.situacao) { if (!['rascunho', 'andamento', 'encerrada'].includes(q.situacao)) throw erroHttp(400, 'situação inválida'); w.push('s.situacao = ' + p(q.situacao)); }
  if (q.resultado) { if (!['deferido', 'indeferido'].includes(q.resultado)) throw erroHttp(400, 'resultado inválido'); w.push('s.resultado = ' + p(q.resultado)); }
  if (q.minhas === '1') w.push(`(lower(s.analista_email) = ${p(quem.email)} OR (s.situacao = 'andamento' AND s.equipe_id = ANY(${p(quem.equipes)}::bigint[])))`);
  const { rows } = await db.query(`SELECT ${COLS}, c.nome AS categoria, v.nome AS fluxo, v.modelo, v.propriedades, e.nome AS equipe
                                     FROM proc_solicitacoes s JOIN proc_fluxo_versoes v ON v.fluxo_id = s.fluxo_id AND v.versao = s.versao
                                     LEFT JOIN proc_categorias c ON c.id = s.categoria_id LEFT JOIN proc_equipes e ON e.id = s.equipe_id
                                    WHERE ${w.join(' AND ')} ORDER BY s.atualizada_em DESC, s.id DESC LIMIT 500`, a);
  return { quem, itens: rows.map(r => {
    const pe = (r.propriedades || {})[r.etapa_id] || {};
    return { id: Number(r.id), codigo: S.codigo(r.aberta_em, r.id), fluxo_id: Number(r.fluxo_id), fluxo: r.fluxo, versao: r.versao, categoria_id: r.categoria_id == null ? null : Number(r.categoria_id), categoria: r.categoria,
             situacao: r.situacao, etapa_id: r.etapa_id, etapa: nomeNo(r, r.etapa_id), cor: pe.cor || null, equipe: r.equipe, analista_email: r.analista_email, resultado: r.resultado,
             requerente: r.requerente_nome, aberta_em: r.aberta_em, atualizada_em: r.atualizada_em, prazo_em: r.prazo_em, observacoes: r.observacoes,
             lon: r.lon == null ? null : Number(r.lon), lat: r.lat == null ? null : Number(r.lat) };
  }) };
}
const SIT = { rascunho: 'Rascunho', andamento: 'Em andamento', encerrada: 'Encerrada' };
router.get('/:ibge/solicitacoes', exigirLogin, rota(async (req, res, ibge) => {
  const { quem, itens } = await lista(req, ibge);
  if (req.query.formato !== 'xlsx') return res.set('Cache-Control', 'no-store').json({ itens, analista: S.ehAnalista(quem), admin: quem.admin, pessoais: quem.admin || quem.tecnico });
  const quando = d => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
  const filtros = Object.keys(req.query).filter(k => k !== 'formato' && req.query[k] !== '').map(k => k + ': ' + req.query[k]).join(' · ');
  const buf = X.planilha({ autor: 'SGA — Cidades Acolhedoras', folhas: [{ nome: 'Solicitações',
    antes: ['Solicitações do processo digital — município (código IBGE) ' + ibge, 'Gerado em ' + quando(new Date()) + ' por ' + quem.email + (filtros ? ' · filtros: ' + filtros : ' · sem filtros')],
    colunas: [{ titulo: 'Código', largura: 13 }, { titulo: 'Fluxo', largura: 28 }, { titulo: 'Categoria', largura: 20 }, { titulo: 'Etapa', largura: 22 }, { titulo: 'Situação', largura: 14 }, { titulo: 'Resultado', largura: 11 },
              { titulo: 'Analista', largura: 26 }, { titulo: 'Requerente', largura: 26 }, { titulo: 'Aberta em', largura: 18 }, { titulo: 'Última atualização', largura: 18 }, { titulo: 'Prazo do temporizador', largura: 18 },
              { titulo: 'Latitude', tipo: 'num4', largura: 12 }, { titulo: 'Longitude', tipo: 'num4', largura: 12 }, { titulo: 'Observações', largura: 40 }],
    linhas: itens.map(i => [i.codigo, i.fluxo, i.categoria, i.etapa, SIT[i.situacao], i.resultado, i.analista_email, i.requerente, quando(i.aberta_em), quando(i.atualizada_em), quando(i.prazo_em),
      i.lat == null ? null : { v: i.lat, tipo: 'num4' }, i.lon == null ? null : { v: i.lon, tipo: 'num4' }, i.observacoes]) }] });
  try { require('./acessos').registrar(req.usuario, 'exportacao', 'solicitações do processo digital (' + itens.length + ')', req); } catch (_) {}
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="solicitacoes_' + ibge + '_' + new Date().toISOString().slice(0, 10) + '.xlsx"',
            'Cache-Control': 'no-store', 'Access-Control-Expose-Headers': 'Content-Disposition' }).send(buf);
}));

/**
 * imóveis escolhidos: cadastro principal (número do lote no cadastro do SGA), identificação do lote (código) e inscrição
 * imobiliária (Planalto nº 109); com dados pessoais (administrador e técnico), também os proprietários (nº 110)
 */
async function imoveisDe(req, ibge, ids, comDono, alvo, publico) {
  const out = {}; if (!ids.length) return out;
  const pub = publico ? await PUB.publicos(ibge, 'lotes') : null;   // sem login: só os campos que o administrador deixou públicos (F019)
  (await db.query(`SELECT id, inscricao, cod_lote FROM cad_lotes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, ids])).rows
    .forEach(l => { const i = { cadastro: Number(l.id), identificacao: l.cod_lote, inscricao: l.inscricao, cod_lote: l.cod_lote };
                    out[Number(l.id)] = Object.assign(pub ? Object.assign({ cadastro: i.cadastro }, PUB.filtrar({ identificacao: i.identificacao, inscricao: i.inscricao, cod_lote: i.cod_lote }, pub, { identificacao: 'cod_lote' })) : i,
                                                      { proprietarios: comDono ? [] : null }); });
  if (!comDono) return out;
  try {
    const r = await db.query(`SELECT v.lote_id, p.nome, v.papel, v.percentual FROM cad_lote_pessoas v JOIN cad_pessoas p ON p.id = v.pessoa_id
                               WHERE v.cod_ibge = $1 AND v.lote_id = ANY($2::bigint[]) AND v.encerrado_em IS NULL AND p.excluido_em IS NULL AND v.papel IN ('proprietario', 'coproprietario')
                               ORDER BY (v.papel = 'proprietario') DESC, v.id`, [ibge, ids]);
    r.rows.forEach(x => { const i = out[Number(x.lote_id)]; if (i) i.proprietarios.push({ nome: x.nome, papel: x.papel, percentual: x.percentual == null ? null : Number(x.percentual) }); });
    if (r.rows.length && !req.usuario.admin) await require('./bic').anotar(null, ibge, req.usuario, 'consultou o proprietário do imóvel', alvo);
  } catch (e) { if (e.code !== '42P01') throw e; }
  return out;
}
/* ── detalhe ──────────────────────────────────────────────────────────── */
router.get('/:ibge/solicitacao/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, ver, quem, props, pe, pessoais } = c;
  const fAtual = sol.situacao !== 'encerrada' ? await formEtapa(ibge, ver, sol.etapa_id) : null;
  const respostas = [], arquivos = [];
  for (const r of await respostasDe(sol.id)) {
    let f = null; if (r.formulario_id != null) { try { const x = await proc.formularioDe(ibge, r.formulario_id); f = { nome: x.nome, campos: x.campos, permissoes: x.permissoes || {} }; } catch (_) { f = null; } }
    if (f && !S.podeVerRespostas(f.permissoes, quem)) { respostas.push({ etapa_id: r.etapa_id, etapa: nomeNo(ver, r.etapa_id), formulario: f.nome, oculta: true }); continue; }
    respostas.push({ etapa_id: r.etapa_id, etapa: nomeNo(ver, r.etapa_id), formulario: f ? f.nome : null, campos: f ? f.campos : [], valores: pessoais || !f ? r.valores : S.mascarar(f.campos, r.valores),
                     enviado_por_email: r.enviado_por_email, enviado_em: r.enviado_em, atualizado_em: r.atualizado_em });
  }
  const visiveis = new Set(respostas.filter(r => !r.oculta).map(r => r.etapa_id));
  if (fAtual && S.podeVerRespostas(fAtual.permissoes, quem)) visiveis.add(sol.etapa_id);
  (await db.query(`SELECT id, etapa_id, campo, nome, tipo, tamanho, enviado_por_email, enviado_em FROM proc_solic_arquivos WHERE solicitacao_id = $1 ORDER BY id`, [sol.id])).rows
    .forEach(x => { if (visiveis.has(x.etapa_id)) arquivos.push(Object.assign(x, { id: Number(x.id) })); });
  // imóveis escolhidos: inscrição e código do lote
  const lotes = new Set(); respostas.forEach(r => (r.campos || []).forEach(cp => { if (cp.tipo === 'imovel' && r.valores && r.valores[cp.chave]) lotes.add(Number(r.valores[cp.chave].lote_id)); }));
  const imoveis = await imoveisDe(req, ibge, [...lotes], quem.admin || quem.tecnico, 'solicitação ' + S.codigo(sol.aberta_em, sol.id));
  const pareceres = await pareceresDe(sol.id), ultimo = S.ultimoParecer(pareceres), ini = S.etapaInicial(ver.modelo);
  const abriu = quem.admin || minusc(sol.aberta_por_email) === quem.email, corrigivel = S.podeCorrigir(sol, ultimo) && abriu;
  let correcao = null;
  if (corrigivel) { const f = await formEtapa(ibge, ver, ini), r = (await respostasDe(sol.id, ini))[0]; if (f) correcao = { etapa_id: ini, nome: f.nome, campos: f.campos, obrigatorios: f.obrigatorios, valores: r ? r.valores : {}, parecer: ultimo }; }
  const ev = (await db.query(`SELECT tipo, de_etapa, para_etapa, de_analista, para_analista, texto, por_email, em FROM proc_solic_eventos WHERE solicitacao_id = $1 ORDER BY id`, [sol.id])).rows;
  const atua = S.atuaNaEtapa(sol, quem), comigo = !sol.analista_email || quem.admin || minusc(sol.analista_email) === quem.email;
  let membros = []; if (atua && sol.equipe_id != null) { const m = await db.query(`SELECT membros FROM proc_equipes WHERE id = $1 AND excluido_em IS NULL`, [sol.equipe_id]); membros = (m.rows[0] && m.rows[0].membros) || []; }
  const eqNome = sol.equipe_id != null ? ((await db.query(`SELECT nome FROM proc_equipes WHERE id = $1`, [sol.equipe_id])).rows[0] || {}).nome : null;
  const cat = sol.categoria_id != null ? ((await db.query(`SELECT nome FROM proc_categorias WHERE id = $1`, [sol.categoria_id])).rows[0] || {}).nome : null;
  const atual = fAtual ? (await respostasDe(sol.id, sol.etapa_id))[0] : null;
  const extras = await require('./solicitacaoApp').extrasDe(sol.id, S.ehAnalista(quem), false, quem.email);
  res.set('Cache-Control', 'no-store').json({
    id: sol.id, codigo: S.codigo(sol.aberta_em, sol.id), fluxo_id: sol.fluxo_id, fluxo: ver.nome, versao: sol.versao, categoria: cat, situacao: sol.situacao, resultado: sol.resultado,
    etapa: { id: sol.etapa_id, nome: nomeNo(ver, sol.etapa_id), cor: pe.cor || null, desde: sol.etapa_desde, tempo_medio: pe.tempo_medio || null },
    equipe: sol.equipe_id != null ? { id: sol.equipe_id, nome: eqNome } : null, analista_email: sol.analista_email,
    prazo: sol.prazo_em ? { vence_em: sol.prazo_em, destino: sol.prazo_destino, destino_nome: nomeNo(ver, sol.prazo_destino) } : null,
    requerente: { nome: sol.requerente_nome, cpf: pessoais ? sol.requerente_cpf : null, telefone: pessoais ? sol.requerente_telefone : null, email: pessoais ? sol.requerente_email : null },
    observacoes: sol.observacoes, lon: sol.lon == null ? null : Number(sol.lon), lat: sol.lat == null ? null : Number(sol.lat),
    aberta_por_email: sol.aberta_por_email, aberta_em: sol.aberta_em, enviada_em: sol.enviada_em, atualizada_em: sol.atualizada_em, encerrada_em: sol.encerrada_em,
    formulario: fAtual && S.podeVerRespostas(fAtual.permissoes, quem) ? { id: fAtual.id, nome: fAtual.nome, campos: fAtual.campos, obrigatorios: fAtual.obrigatorios,
      valores: atual ? (pessoais ? atual.valores : S.mascarar(fAtual.campos, atual.valores)) : {}, pode_preencher: podeResponder(c, fAtual) } : (fAtual ? { id: fAtual.id, nome: fAtual.nome, oculto: true } : null),
    respostas: respostas.filter(r => r.oculta || r.etapa_id !== sol.etapa_id || sol.situacao === 'encerrada'), arquivos, imoveis,
    opcoes: sol.situacao === 'andamento' ? S.opcoes(ver.modelo, sol.etapa_id) : [], fases: quem.admin ? S.fases(ver.modelo, props) : [],
    membros, historico: ev.map(e => Object.assign(e, { de_nome: e.de_etapa ? nomeNo(ver, e.de_etapa) : null, para_nome: e.para_etapa ? nomeNo(ver, e.para_etapa) : null })),
    pode: { atuar: atua && comigo, assumir: atua && minusc(sol.analista_email) !== quem.email, encaminhar: atua && comigo && sol.equipe_id != null, liberar: atua && comigo && !!sol.analista_email,
            enviar: sol.situacao === 'rascunho' && (quem.admin || minusc(sol.aberta_por_email) === quem.email), responder: podeResponder(c, fAtual),
            mudar_fase: quem.admin && sol.situacao !== 'rascunho', admin: quem.admin, corrigir: corrigivel, analista: S.ehAnalista(quem),
            mensagem: sol.situacao !== 'rascunho' && (S.ehAnalista(quem) || abriu),
            parecer: atua && comigo && sol.situacao === 'andamento' && !!ini && respostas.some(r => r.etapa_id === ini) },
    pareceres, parecer: ultimo, etapa_requerente: ini, correcao,
    pessoais, local: extras.local, fotos: extras.fotos, mensagens: extras.mensagens,
  });
}));

/* ── respostas da etapa ───────────────────────────────────────────────── */
/** grava as respostas de uma etapa: confere os tipos (e a obrigatoriedade, quando pedido) e atualiza a pesquisa e a posição */
async function gravarRespostas(ibge, sol, etapaId, f, valores, comObrigatorios, por) {
  // CPF e telefone escondidos (•••) para quem não vê dados pessoais: fica o que já estava gravado
  const vin = Object.assign({}, valores && typeof valores === 'object' ? valores : {}), atual = (await respostasDe(sol.id, etapaId))[0];
  f.campos.filter(S.sensivel).forEach(cp => { if (vin[cp.chave] === '•••') { if (atual && atual.valores[cp.chave] != null) vin[cp.chave] = atual.valores[cp.chave]; else delete vin[cp.chave]; } });
  const r = await conferirRespostas(ibge, sol.id, etapaId, f, vin, comObrigatorios);
  if (Object.keys(r.erros).length) throw erroHttp(400, Object.keys(r.erros).length + ' resposta(s) com problema', { erros: r.erros });
  const bt = S.textosBusca(f.campos, r.valores, r.extras);
  await db.query(`INSERT INTO proc_solic_respostas (solicitacao_id, etapa_id, formulario_id, valores, busca, busca_pessoal, enviado_por_email) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
                  ON CONFLICT (solicitacao_id, etapa_id) DO UPDATE SET formulario_id = EXCLUDED.formulario_id, valores = EXCLUDED.valores, busca = EXCLUDED.busca, busca_pessoal = EXCLUDED.busca_pessoal,
                     enviado_por_email = EXCLUDED.enviado_por_email, atualizado_em = now()`, [sol.id, etapaId, f.id, JSON.stringify(r.valores), bt.busca, bt.busca_pessoal, por]);
  await db.query(`UPDATE proc_solicitacoes SET atualizada_em = now() WHERE id = $1`, [sol.id]);
  await atualizarPosicao(ibge, sol.id);
}
async function pareceresDe(sid) {
  return (await db.query(`SELECT etapa_id, situacao, texto, por_email, em FROM proc_solic_pareceres WHERE solicitacao_id = $1 ORDER BY id`, [sid])).rows;
}
/** a correção do formulário do requerente (o da primeira etapa), com o parecer reprovado: grava conferindo a obrigatoriedade e marca "corrigido" */
async function corrigir(ibge, sol, ver, valores, por, rotulo) {
  const ini = S.etapaInicial(ver.modelo), f = ini ? await formEtapa(ibge, ver, ini) : null;
  if (!f) throw erroHttp(400, 'o fluxo não tem formulário do requerente');
  if (!S.podeCorrigir(sol, S.ultimoParecer(await pareceresDe(sol.id)))) throw erroHttp(409, 'o formulário só pode ser corrigido quando o parecer está reprovado');
  await gravarRespostas(ibge, sol, ini, f, valores, true, por);
  await db.query(`INSERT INTO proc_solic_pareceres (solicitacao_id, etapa_id, situacao, texto, por_email) VALUES ($1, $2, 'corrigido', $3, $4)`, [sol.id, ini, 'corrigido pelo requerente', por]);
  await evento(sol.id, 'correcao', { para_etapa: sol.etapa_id, texto: 'o requerente corrigiu o formulário ' + f.nome + (rotulo ? ' (' + rotulo + ')' : ''), por });
}
router.put('/:ibge/solicitacao/:id/respostas', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, ver, quem } = c, b = req.body || {};
  if (sol.situacao === 'encerrada') throw erroHttp(409, 'a solicitação está encerrada');
  if (b.corrigir === true) {   // quem abriu corrige o formulário reprovado (Planalto nº 111)
    if (!(quem.admin || minusc(sol.aberta_por_email) === quem.email)) throw erroHttp(403, 'só quem abriu a solicitação corrige o formulário dele');
    await corrigir(ibge, sol, ver, b.valores, quem.email);
    return res.json({ ok: true, erros: {} });
  }
  const f = await formEtapa(ibge, ver, sol.etapa_id);
  if (!podeResponder(c, f)) throw erroHttp(403, 'você não pode preencher esta etapa');
  if (b.observacoes !== undefined) await db.query(`UPDATE proc_solicitacoes SET observacoes = $2, atualizada_em = now() WHERE id = $1`, [sol.id, texto(b.observacoes, 2000)]);
  if (!f) return res.json({ ok: true, erros: {} });
  await gravarRespostas(ibge, sol, sol.etapa_id, f, b.valores, false, quem.email);
  res.json({ ok: true, erros: {} });
}));
/** parecer do analista sobre o formulário do requerente: aprovado ou reprovado, com o motivo (Planalto nº 111) */
router.post('/:ibge/solicitacao/:id/parecer', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, ver, quem } = c, b = req.body || {};
  exigirAtuar(c, true);
  const sit = String(b.situacao || ''); if (sit !== 'aprovado' && sit !== 'reprovado') throw erroHttp(400, 'o parecer é aprovado ou reprovado');
  const t = texto(b.texto, 1000); if (sit === 'reprovado' && (!t || t.length < 5)) throw erroHttp(400, 'diga o que precisa ser corrigido (pelo menos 5 caracteres)');
  const ini = S.etapaInicial(ver.modelo); if (!ini || !(await respostasDe(sol.id, ini)).length) throw erroHttp(400, 'o requerente ainda não respondeu o formulário');
  await db.query(`INSERT INTO proc_solic_pareceres (solicitacao_id, etapa_id, situacao, texto, por_email) VALUES ($1, $2, $3, $4, $5)`, [sol.id, ini, sit, t, quem.email]);
  await db.query(`UPDATE proc_solicitacoes SET atualizada_em = now() WHERE id = $1`, [sol.id]);
  await evento(sol.id, 'parecer', { para_etapa: sol.etapa_id, texto: 'formulário do requerente ' + sit + (t ? ': ' + t : ''), por: quem.email });
  res.json({ ok: true, situacao: sit });
}));

/* ── arquivo de um campo (PDF ou JPEG) ────────────────────────────────── */
const upload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: A.TAMANHO_MAX, fields: 4, fieldSize: 200 } });
const receber = (req, res, next) => upload.single('arquivo')(req, res, e => {
  if (!e) return next();
  res.status(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ erro: e.code === 'LIMIT_FILE_SIZE' ? 'arquivo maior que 10 MB' : 'envio inválido' });
});
/** recebe o arquivo de um campo do formulário da etapa: PDF ou JPEG pelo conteúdo, até 10 MB, no bucket privado */
async function receberArquivo(ibge, sol, etapaId, f, req, por) {
  const campo = String((req.body && req.body.campo) || ''), cp = f.campos.find(x => x.chave === campo && x.tipo === 'arquivo');
  if (!cp) throw erroHttp(400, 'campo de arquivo não encontrado no formulário da etapa');
  const arq = req.file; if (!arq || !arq.buffer || !arq.buffer.length) throw erroHttp(400, 'envie o arquivo');
  const tipo = A.tipoDoConteudo(arq.buffer, arq.originalname);
  if (tipo !== 'application/pdf' && tipo !== 'image/jpeg') throw erroHttp(415, 'o arquivo tem de ser PDF ou JPEG');
  const nome = A.nomeLimpo(A.nomeDoEnvio(arq.originalname), tipo), caminho = A.caminhoNovo(ibge, 'processo', sol.id, tipo);
  await A.enviar(caminho, arq.buffer, tipo);
  const { rows } = await db.query(`INSERT INTO proc_solic_arquivos (solicitacao_id, cod_ibge, etapa_id, campo, nome, tipo, tamanho, caminho, enviado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [sol.id, ibge, etapaId, campo, nome, tipo, arq.buffer.length, caminho, por]);
  await evento(sol.id, 'arquivo', { para_etapa: sol.etapa_id, texto: 'arquivo ' + nome + ' no campo ' + cp.rotulo, por });
  return { id: Number(rows[0].id), nome, tipo, tamanho: arq.buffer.length };
}
router.post('/:ibge/solicitacao/:id/arquivo', exigirLogin, receber, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, ver, quem } = c;
  if (sol.situacao === 'encerrada') throw erroHttp(409, 'a solicitação está encerrada');
  if (req.body && req.body.corrigir === '1') {   // arquivo da correção do formulário reprovado
    if (!(quem.admin || minusc(sol.aberta_por_email) === quem.email)) throw erroHttp(403, 'só quem abriu a solicitação corrige o formulário dele');
    if (!S.podeCorrigir(sol, S.ultimoParecer(await pareceresDe(sol.id)))) throw erroHttp(409, 'o formulário só pode ser corrigido quando o parecer está reprovado');
    const ini = S.etapaInicial(ver.modelo), f = ini && await formEtapa(ibge, ver, ini); if (!f) throw erroHttp(400, 'o fluxo não tem formulário do requerente');
    return res.status(201).json(await receberArquivo(ibge, sol, ini, f, req, quem.email));
  }
  const f = await formEtapa(ibge, ver, sol.etapa_id); if (!f) throw erroHttp(400, 'esta etapa não tem formulário');
  if (!podeResponder(c, f)) throw erroHttp(403, 'você não pode preencher esta etapa');
  res.status(201).json(await receberArquivo(ibge, sol, sol.etapa_id, f, req, quem.email));
}));
router.get('/:ibge/solicitacao/:id/arquivo/:aid/link', exigirLogin, rota(async (req, res, ibge, id) => {
  const aid = idDe(req.params.aid); if (!aid) throw erroHttp(400, 'identificador inválido');
  const c = await contexto(req, ibge, id);
  const r = await db.query(`SELECT a.id, a.nome, a.tipo, a.caminho, a.etapa_id, coalesce(rs.formulario_id, ((v.propriedades->a.etapa_id->>'formulario_id'))::bigint) AS formulario_id
                              FROM proc_solic_arquivos a JOIN proc_solicitacoes s ON s.id = a.solicitacao_id JOIN proc_fluxo_versoes v ON v.fluxo_id = s.fluxo_id AND v.versao = s.versao
                              LEFT JOIN proc_solic_respostas rs ON rs.solicitacao_id = a.solicitacao_id AND rs.etapa_id = a.etapa_id WHERE a.id = $1 AND a.solicitacao_id = $2`, [aid, id]);
  if (!r.rows[0]) throw erroHttp(404, 'arquivo não encontrado');
  const a = r.rows[0];
  if (a.formulario_id != null) { const f = await proc.formularioDe(ibge, a.formulario_id).catch(() => null); if (f && !S.podeVerRespostas(f.permissoes || {}, c.quem)) throw erroHttp(403, 'você não pode ver as respostas desta etapa'); }
  const link = await A.assinar(a.caminho, req.query.baixar === '1' ? a.nome : null);
  try { require('./acessos').registrar(req.usuario, 'exportacao', 'arquivo de solicitação ' + a.id + ': ' + a.nome, req); } catch (_) {}
  res.set('Cache-Control', 'no-store').json({ url: link.url, expira_em_s: link.expira_em_s, nome: a.nome, tipo: a.tipo });
}));

/* ── enviar o rascunho ────────────────────────────────────────────────── */
async function exigirFormularioCompleto(ibge, sol, ver) {
  const f = await formEtapa(ibge, ver, sol.etapa_id); if (!f) return;
  const atual = (await respostasDe(sol.id, sol.etapa_id))[0];
  const r = await conferirRespostas(ibge, sol.id, sol.etapa_id, f, atual ? atual.valores : {}, true);
  if (Object.keys(r.erros).length) throw erroHttp(422, 'preencha o formulário da etapa: ' + Object.keys(r.erros).length + ' resposta(s) com problema', { erros: r.erros });
}
router.post('/:ibge/solicitacao/:id/enviar', exigirLogin, rota(async (req, res, ibge, id) => {
  const { sol, ver, quem } = await contexto(req, ibge, id);
  if (sol.situacao !== 'rascunho') throw erroHttp(409, 'a solicitação já foi enviada');
  if (!(quem.admin || minusc(sol.aberta_por_email) === quem.email)) throw erroHttp(403, 'só quem abriu a solicitação pode enviá-la');
  await exigirFormularioCompleto(ibge, sol, ver);
  const e = S.entrar(ver.modelo, ver.propriedades, sol.etapa_id, new Date());
  await aplicar(sol.id, e, sol.etapa_id, `AND situacao = 'rascunho'`);
  await evento(sol.id, 'envio', { para_etapa: e.etapa_id, texto: 'enviada: está na etapa ' + nomeNo(ver, e.etapa_id), por: quem.email });
  res.json({ ok: true, situacao: e.situacao, etapa_id: e.etapa_id, prazo_em: e.prazo_em });
}));

/* ── tramitar, assumir, encaminhar, liberar ───────────────────────────── */
function exigirAtuar(c, comigo) {
  const { sol, quem } = c;
  if (sol.situacao !== 'andamento') throw erroHttp(409, sol.situacao === 'rascunho' ? 'a solicitação ainda é rascunho' : 'a solicitação está encerrada');
  if (!S.atuaNaEtapa(sol, quem)) throw erroHttp(403, 'só a equipe desta etapa (ou o administrador) atua nela');
  if (comigo && sol.analista_email && !quem.admin && minusc(sol.analista_email) !== quem.email) throw erroHttp(409, 'a solicitação está com ' + sol.analista_email + ': peça para encaminhar ou liberar');
}
router.post('/:ibge/solicitacao/:id/tramitar', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, ver, quem } = c, b = req.body || {};
  exigirAtuar(c, true);
  const op = S.opcoes(ver.modelo, sol.etapa_id).find(o => o.id === String(b.opcao || '')); if (!op) throw erroHttp(400, 'escolha uma das opções de tramitação desta etapa');
  await exigirFormularioCompleto(ibge, sol, ver);
  const e = S.entrar(ver.modelo, ver.propriedades, op.destino, new Date());
  await aplicar(sol.id, e, sol.etapa_id, `AND situacao = 'andamento'`);
  const parecer = texto(b.parecer, 2000);
  await evento(sol.id, e.situacao === 'encerrada' ? 'encerramento' : 'tramitacao', { de_etapa: sol.etapa_id, para_etapa: e.etapa_id, de_analista: sol.analista_email,
    texto: op.rotulo + (e.resultado ? ' — ' + e.resultado : '') + (parecer ? ' · parecer: ' + parecer : ''), por: quem.email });
  res.json({ ok: true, situacao: e.situacao, etapa_id: e.etapa_id, resultado: e.resultado, prazo_em: e.prazo_em });
}));
router.post('/:ibge/solicitacao/:id/assumir', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, quem } = c; exigirAtuar(c, false);
  if (sol.analista_email && !quem.admin && minusc(sol.analista_email) !== quem.email) throw erroHttp(409, 'a solicitação está com ' + sol.analista_email + ': peça para encaminhar ou liberar');
  const r = await db.query(`UPDATE proc_solicitacoes SET analista_email = $2, atualizada_em = now() WHERE id = $1 AND situacao = 'andamento' AND etapa_id = $3 RETURNING id`, [sol.id, quem.email, sol.etapa_id]);
  if (!r.rows[0]) throw erroHttp(409, 'a solicitação mudou enquanto isso: abra de novo');
  await evento(sol.id, 'assumiu', { para_etapa: sol.etapa_id, de_analista: sol.analista_email, para_analista: quem.email, por: quem.email });
  res.json({ ok: true, analista_email: quem.email });
}));
router.post('/:ibge/solicitacao/:id/encaminhar', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, quem } = c; exigirAtuar(c, true);
  const para = minusc((req.body || {}).para); if (!EMAIL.test(para)) throw erroHttp(400, 'informe o e-mail do analista');
  if (sol.equipe_id == null) throw erroHttp(400, 'esta etapa não tem equipe: defina a equipe no fluxo para encaminhar');
  const m = await db.query(`SELECT 1 FROM proc_equipes WHERE id = $1 AND excluido_em IS NULL AND $2 = ANY(membros)`, [sol.equipe_id, para]);
  if (!m.rows[0]) throw erroHttp(400, para + ' não é da equipe desta etapa');
  if (minusc(sol.analista_email) === para) throw erroHttp(400, 'a solicitação já está com ' + para);
  const r = await db.query(`UPDATE proc_solicitacoes SET analista_email = $2, atualizada_em = now() WHERE id = $1 AND situacao = 'andamento' AND etapa_id = $3 RETURNING id`, [sol.id, para, sol.etapa_id]);
  if (!r.rows[0]) throw erroHttp(409, 'a solicitação mudou enquanto isso: abra de novo');
  await evento(sol.id, 'encaminhamento', { para_etapa: sol.etapa_id, de_analista: sol.analista_email, para_analista: para, texto: texto((req.body || {}).texto, 500), por: quem.email });
  res.json({ ok: true, analista_email: para });
}));
router.post('/:ibge/solicitacao/:id/liberar', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await contexto(req, ibge, id), { sol, quem } = c; exigirAtuar(c, true);
  if (!sol.analista_email) throw erroHttp(400, 'a solicitação já está sem analista');
  await db.query(`UPDATE proc_solicitacoes SET analista_email = NULL, atualizada_em = now() WHERE id = $1`, [sol.id]);
  await evento(sol.id, 'liberacao', { para_etapa: sol.etapa_id, de_analista: sol.analista_email, por: quem.email });
  res.json({ ok: true });
}));

/* ── administrador: mudar a fase e transferir ─────────────────────────── */
const motivoDe = b => { const m = String((b && b.motivo) || '').trim().slice(0, 500); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)'); return m; };
router.post('/:ibge/solicitacao/:id/fase', exigirAdmin, rota(async (req, res, ibge, id) => {
  const { sol, ver, quem } = await contexto(req, ibge, id), b = req.body || {}, motivo = motivoDe(b);
  if (sol.situacao === 'rascunho') throw erroHttp(409, 'a solicitação ainda é rascunho');
  const destino = String(b.etapa_id || ''); if (destino === sol.etapa_id) throw erroHttp(400, 'a solicitação já está nesta fase');
  const e = S.entrar(ver.modelo, ver.propriedades, destino, new Date());
  await aplicar(sol.id, e, sol.etapa_id);
  await evento(sol.id, 'fase_manual', { de_etapa: sol.etapa_id, para_etapa: e.etapa_id, de_analista: sol.analista_email, texto: 'mudança manual de fase' + (e.resultado ? ' (' + e.resultado + ')' : '') + ' · motivo: ' + motivo, por: quem.email });
  res.json({ ok: true, situacao: e.situacao, etapa_id: e.etapa_id, resultado: e.resultado });
}));
router.post('/:ibge/solicitacoes/transferir', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}, de = minusc(b.de), para = minusc(b.para), motivo = motivoDe(b);
  if (!EMAIL.test(de) || !EMAIL.test(para)) throw erroHttp(400, 'informe os e-mails de quem passa e de quem recebe');
  if (de === para) throw erroHttp(400, 'escolha outra pessoa para receber');
  const { rows } = await db.query(`UPDATE proc_solicitacoes SET analista_email = $3, atualizada_em = now() WHERE cod_ibge = $1 AND situacao = 'andamento' AND lower(analista_email) = $2 RETURNING id, etapa_id`, [ibge, de, para]);
  for (const r of rows) await evento(r.id, 'transferencia', { para_etapa: r.etapa_id, de_analista: de, para_analista: para, texto: 'transferência pelo administrador · motivo: ' + motivo, por: minusc(req.usuario.email) });
  res.json({ ok: true, transferidas: rows.length, ids: rows.map(r => Number(r.id)) });
}));

/* ── indicadores de gestão e relatório entre etapas (Planalto nº 105 e 106) ── */
async function baseIndicadores(req, ibge) {
  const quem = await quemE(req, ibge); if (!S.ehAnalista(quem)) throw erroHttp(403, 'indicadores restritos aos analistas, técnicos e administrador');
  await vencidos(ibge);
  const q = req.query, w = ['s.cod_ibge = $1'], a = [ibge], p = v => { a.push(v); return '$' + a.length; };
  if (q.fluxo_id) { const f = idDe(q.fluxo_id); if (!f) throw erroHttp(400, 'fluxo inválido'); w.push('s.fluxo_id = ' + p(f)); }
  if (q.categoria_id) { const c = idDe(q.categoria_id); if (!c) throw erroHttp(400, 'categoria inválida'); w.push(`s.categoria_id IN (SELECT id FROM proc_categorias WHERE cod_ibge = $1 AND (id = ${p(c)} OR pai_id = $${a.length}))`); }
  const data = (v, nome) => { if (v == null || v === '') return null; if (!P.dataValida(v)) throw erroHttp(400, 'data inválida em ' + nome); return v; };
  const d1 = data(q.criada_de, 'criação'), d2 = data(q.criada_ate, 'criação');
  if (d1) w.push(`s.aberta_em >= (${p(d1)}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`); if (d2) w.push(`s.aberta_em < ((${p(d2)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
  const { rows } = await db.query(`SELECT s.id, s.fluxo_id, s.versao, s.situacao, s.resultado, s.etapa_id, s.categoria_id, c.nome AS categoria, s.aberta_em, s.encerrada_em, v.nome AS fluxo, v.modelo, v.propriedades
                                     FROM proc_solicitacoes s JOIN proc_fluxo_versoes v ON v.fluxo_id = s.fluxo_id AND v.versao = s.versao LEFT JOIN proc_categorias c ON c.id = s.categoria_id
                                    WHERE ${w.join(' AND ')} ORDER BY s.id LIMIT 5000`, a);
  const ev = {}; if (rows.length) (await db.query(`SELECT solicitacao_id, tipo, para_etapa, em FROM proc_solic_eventos WHERE solicitacao_id = ANY($1::bigint[]) ORDER BY solicitacao_id, id`, [rows.map(r => r.id)])).rows
    .forEach(e => { (ev[e.solicitacao_id] || (ev[e.solicitacao_id] = [])).push(e); });
  return { quem, rows, ev };
}
const conta = (lista, chave) => { const m = new Map(); lista.forEach(x => { const k = chave(x); if (k == null) return; const o = m.get(k.id) || Object.assign({}, k, { n: 0 }); o.n++; m.set(k.id, o); }); return [...m.values()].sort((x, y) => y.n - x.n); };
router.get('/:ibge/solicitacoes/indicadores', exigirLogin, rota(async (req, res, ibge) => {
  const { quem, rows, ev } = await baseIndicadores(req, ibge), mes = d => (d ? new Date(d).toISOString().slice(0, 7) : null);
  const out = { total: rows.length,
    por_situacao: { rascunho: 0, andamento: 0, encerrada: 0 }, por_resultado: { deferido: 0, indeferido: 0 },
    por_etapa: conta(rows.filter(r => r.situacao === 'andamento'), r => ({ id: r.fluxo_id + '/' + r.etapa_id, fluxo: r.fluxo, etapa: nomeNo(r, r.etapa_id), cor: ((r.propriedades || {})[r.etapa_id] || {}).cor || null })),
    por_categoria: conta(rows, r => ({ id: String(r.categoria_id), categoria: r.categoria || 'sem categoria' })) };
  rows.forEach(r => { out.por_situacao[r.situacao]++; if (r.resultado) out.por_resultado[r.resultado]++; });
  const meses = new Map(); rows.forEach(r => { [['abertas', mes(r.aberta_em)], ['encerradas', mes(r.encerrada_em)]].forEach(([k, m]) => { if (!m) return; const o = meses.get(m) || { mes: m, abertas: 0, encerradas: 0 }; o[k]++; meses.set(m, o); }); });
  out.por_mes = [...meses.values()].sort((x, y) => x.mes.localeCompare(y.mes)).slice(-12);
  // tempo nas etapas (concluídas), em horas
  const t = new Map();
  rows.forEach(r => S.permanencias(ev[r.id]).forEach(x => { const k = r.fluxo_id + '/' + x.etapa, o = t.get(k) || { id: k, fluxo: r.fluxo, etapa: nomeNo(r, x.etapa), horas: [] }; o.horas.push(x.horas); t.set(k, o); }));
  out.tempo_etapas = [...t.values()].map(o => Object.assign({ id: o.id, fluxo: o.fluxo, etapa: o.etapa }, S.estat(o.horas))).sort((x, y) => (y.media || 0) - (x.media || 0));
  // respostas dos formulários: contagem das opções (Planalto nº 105)
  const ids = rows.map(r => r.id);
  out.formularios = ids.length ? (await db.query(`SELECT DISTINCT r.formulario_id AS id, f.nome FROM proc_solic_respostas r JOIN proc_formularios f ON f.id = r.formulario_id WHERE r.solicitacao_id = ANY($1::bigint[]) ORDER BY f.nome`, [ids])).rows.map(f => ({ id: Number(f.id), nome: f.nome })) : [];
  out.respostas = null;
  if (req.query.formulario_id) {
    const fid = idDe(req.query.formulario_id); if (!fid) throw erroHttp(400, 'formulário inválido');
    const f = await proc.formularioDe(ibge, fid);
    if (!S.podeVerRespostas(f.permissoes || {}, quem)) throw erroHttp(403, 'as respostas deste formulário não estão liberadas para o seu perfil');
    const vs = ids.length ? (await db.query(`SELECT valores FROM proc_solic_respostas WHERE formulario_id = $1 AND solicitacao_id = ANY($2::bigint[])`, [fid, ids])).rows.map(r => r.valores) : [];
    out.respostas = { formulario: f.nome, solicitacoes: vs.length, campos: S.contarOpcoes(f.campos, vs) };
  }
  // fluxos ativos e as fases deles, para o relatório entre etapas
  out.fluxos = (await db.query(`SELECT f.id, v.nome, v.modelo, v.propriedades FROM proc_fluxos f JOIN proc_fluxo_versoes v ON v.fluxo_id = f.id AND v.versao = f.versao_ativa WHERE f.cod_ibge = $1 AND f.excluido_em IS NULL ORDER BY lower(v.nome)`, [ibge])).rows
    .map(f => ({ id: Number(f.id), nome: f.nome, fases: S.fases(f.modelo, f.propriedades).map(x => ({ id: x.id, nome: x.nome || x.id })) }));
  res.set('Cache-Control', 'no-store').json(out);
}));
router.get('/:ibge/solicitacoes/relatorio-etapas', exigirLogin, rota(async (req, res, ibge) => {
  if (!idDe(req.query.fluxo_id)) throw erroHttp(400, 'escolha o fluxo');
  const de = String(req.query.de || ''), ate = String(req.query.ate || ''); if (!de || !ate || de === ate) throw erroHttp(400, 'escolha duas etapas diferentes');
  const { quem, rows, ev } = await baseIndicadores(req, ibge);
  const itens = rows.map(r => ({ r, x: S.entreEtapas(ev[r.id], de, ate) })).filter(o => o.x)
    .map(({ r, x }) => ({ codigo: S.codigo(r.aberta_em, r.id), situacao: r.situacao, etapa_atual: nomeNo(r, r.etapa_id), entrou_em: x.de, chegou_em: x.ate, horas: x.horas }));
  const v0 = rows[0], nome = id => (v0 ? nomeNo(v0, id) : id);
  const out = { fluxo: v0 ? v0.fluxo : null, de: { id: de, nome: nome(de) }, ate: { id: ate, nome: nome(ate) }, passaram: itens.length, chegaram: itens.filter(i => i.horas != null).length,
                sintetico: S.estat(itens.map(i => i.horas).filter(h => h != null)), itens };
  if (req.query.formato !== 'xlsx') return res.set('Cache-Control', 'no-store').json(out);
  const quando = d => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''), h = x => (x == null ? null : { v: x, tipo: 'num2' });
  const cab = 'Tempo entre etapas — ' + (out.fluxo || '') + ': de "' + out.de.nome + '" até "' + out.ate.nome + '"', gerado = 'Gerado em ' + quando(new Date()) + ' por ' + quem.email + ' · tempos em horas';
  const buf = X.planilha({ autor: 'SGA — Cidades Acolhedoras', folhas: [
    { nome: 'Sintético', antes: [cab, gerado], colunas: [{ titulo: 'Item', largura: 40 }, { titulo: 'Valor', largura: 16 }],
      linhas: [['Solicitações que passaram pela etapa inicial', { v: out.passaram, tipo: 'int' }], ['Chegaram à etapa final', { v: out.chegaram, tipo: 'int' }], ['Média (h)', h(out.sintetico.media)],
               ['Mediana (h)', h(out.sintetico.mediana)], ['Mínimo (h)', h(out.sintetico.min)], ['Máximo (h)', h(out.sintetico.max)]] },
    { nome: 'Analítico', antes: [cab, gerado], colunas: [{ titulo: 'Código', largura: 13 }, { titulo: 'Situação', largura: 14 }, { titulo: 'Etapa atual', largura: 22 }, { titulo: 'Entrou na etapa inicial', largura: 20 },
                                                         { titulo: 'Chegou à etapa final', largura: 20 }, { titulo: 'Horas', tipo: 'num2', largura: 10 }],
      linhas: out.itens.map(i => [i.codigo, SIT[i.situacao], i.etapa_atual, quando(i.entrou_em), quando(i.chegou_em), h(i.horas)]) }] });
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="tempo_entre_etapas_' + ibge + '_' + new Date().toISOString().slice(0, 10) + '.xlsx"',
            'Cache-Control': 'no-store', 'Access-Control-Expose-Headers': 'Content-Disposition' }).send(buf);
}));

/* ── portal do cidadão (aplicativo, sem login): código da solicitação + chave de acesso (Planalto nº 107 a 111) ── */
const POR_APP = 'requerente (aplicativo)';
const limites = new Map();
/** limite simples por endereço: n ações por hora */
function limite(req, tipo, n) {
  // atrás do proxy do Render, req.ip é o do proxy: vale o primeiro endereço de X-Forwarded-For
  const ip = String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
  const k = tipo + '|' + ip, agora = Date.now(), l = (limites.get(k) || []).filter(t => agora - t < 3600e3);
  if (l.length >= n) throw erroHttp(429, 'muitas tentativas: aguarde e tente de novo mais tarde');
  l.push(agora); limites.set(k, l);
  if (limites.size > 5000) limites.clear();
}
/** fluxo ativo aberto ao cidadão, com o formulário da primeira etapa liberado para ele */
async function fluxoCidadao(ibge, fid) {
  const f = await db.query(`SELECT f.id, f.versao_ativa FROM proc_fluxos f WHERE f.cod_ibge = $1 AND f.id = $2 AND f.excluido_em IS NULL AND f.versao_ativa IS NOT NULL`, [ibge, fid]);
  if (!f.rows[0]) throw erroHttp(404, 'serviço não encontrado');
  const ver = await versaoDe(fid, f.rows[0].versao_ativa);
  if (!S.podeAbrir(ver.perfis, { cidadao: true })) throw erroHttp(404, 'serviço não encontrado');
  const ini = S.etapaInicial(ver.modelo); if (!ini) throw erroHttp(422, 'serviço indisponível no momento');
  const form = await formEtapa(ibge, ver, ini);
  if (form && !S.podePreencher(form.permissoes, { cidadao: true })) throw erroHttp(404, 'serviço não encontrado');
  return { ver, ini, form };
}
const PUB = require('../publicoCadastro');
const naoAchou = () => erroHttp(404, 'solicitação não encontrada ou chave de acesso incorreta');
/** conta de cidadão do aplicativo (F147) da requisição, ou null; usuário do painel não conta aqui */
async function contaCidadao(req) {
  const auth = require('../auth');
  if (!auth.tokenDe(req)) return null;
  const u = await auth.usuarioDaRequisicao(req);
  return u && u.cidadao ? u : null;
}
/** o pedido está ligado à conta? (sem a tabela da conta, não) */
async function ligadoAConta(u, id, ibge) {
  try { return (await db.query(`SELECT 1 FROM cid_solicitacoes WHERE usuario_id = $1 AND solicitacao_id = $2 AND cod_ibge = $3`, [String(u.id), id, ibge])).rows.length > 0; }
  catch (e) { if (e.code === '42P01') return false; throw e; }
}
/** a solicitação do código, se a chave (cabeçalho X-Chave-Acesso) confere ou, sem chave, se o pedido está ligado à conta de
 *  cidadão que fez a requisição (F147: "Minhas solicitações" em outro aparelho). `soChave`: só a chave serve (para ligar o pedido à conta). */
async function acessoPublico(req, ibge, op) {
  const id = S.idDoCodigo(req.params.codigo), chave = req.get('X-Chave-Acesso');
  if (!id) throw naoAchou();
  if (!chave) {
    const u = op && op.soChave ? null : await contaCidadao(req);
    if (!u || !(await ligadoAConta(u, id, ibge))) throw naoAchou();
  } else {
    const a = await db.query(`SELECT a.chave_hash FROM proc_solic_acessos a JOIN proc_solicitacoes s ON s.id = a.solicitacao_id WHERE a.solicitacao_id = $1 AND s.cod_ibge = $2`, [id, ibge]);
    if (!a.rows[0] || !S.chaveConfere(chave, a.rows[0].chave_hash)) { limite(req, 'chave', 30); throw naoAchou(); }
  }
  const sol = await solDe(ibge, id), ver = await versaoDe(sol.fluxo_id, sol.versao);
  if (S.codigo(sol.aberta_em, sol.id) !== String(req.params.codigo).trim() && !/^\d+$/.test(String(req.params.codigo).trim())) throw naoAchou();
  return { sol, ver };
}
const rotaPub = fn => async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.set('Cache-Control', 'no-store'); await fn(req, res, ibge); } catch (e) { falha(res, e); }
};
router.get('/:ibge/publico/fluxo/:fid', rotaPub(async (req, res, ibge) => {
  const fid = idDe(req.params.fid); if (!fid) throw erroHttp(400, 'identificador inválido');
  const { ver, ini, form } = await fluxoCidadao(ibge, fid);
  const cat = ver.categoria_id != null ? ((await db.query(`SELECT nome, cor FROM proc_categorias WHERE id = $1 AND excluido_em IS NULL`, [ver.categoria_id])).rows[0] || null) : null;
  res.json({ id: fid, nome: ver.nome, versao: ver.versao, categoria: cat, etapa_inicial: nomeNo(ver, ini),
             formulario: form ? { nome: form.nome, campos: form.campos, obrigatorios: form.obrigatorios } : null });
}));
router.post('/:ibge/publico/solicitacoes', rotaPub(async (req, res, ibge) => {
  const b = req.body || {}, fid = idDe(b.fluxo_id); if (!fid) throw erroHttp(400, 'escolha o serviço');
  if (b.consentimento !== true) throw erroHttp(400, 'é preciso autorizar o uso dos dados para o atendimento (LGPD)');
  const { ver, ini } = await fluxoCidadao(ibge, fid), r = S.conferirRequerente(b.requerente);
  if (!r.telefone && !r.email) throw erroHttp(400, 'informe um telefone ou e-mail para contato');
  limite(req, 'abrir', 20);
  const chave = S.novaChave();
  const { rows } = await db.query(`INSERT INTO proc_solicitacoes (cod_ibge, fluxo_id, versao, categoria_id, situacao, etapa_id, etapa_desde, requerente_nome, requerente_cpf, requerente_telefone, requerente_email, observacoes)
                                   VALUES ($1, $2, $3, $4, 'rascunho', $5, now(), $6, $7, $8, $9, $10) RETURNING id, aberta_em`,
    [ibge, fid, ver.versao, ver.categoria_id, ini, r.nome, r.cpf, r.telefone, r.email, texto(b.observacoes, 2000)]);
  const sid = Number(rows[0].id);
  await db.query(`INSERT INTO proc_solic_acessos (solicitacao_id, chave_hash, consentimento_em) VALUES ($1, $2, now())`, [sid, S.resumoChave(chave)]);
  await evento(sid, 'abertura', { para_etapa: ini, texto: 'rascunho aberto pelo aplicativo no serviço ' + ver.nome, por: POR_APP });
  // aberto com a conta de cidadão deste município (F147): o pedido já fica ligado à conta, para aparecer em outro aparelho
  const conta = await contaCidadao(req); let ligado = false;
  if (conta && conta.municipio === ibge) {
    try { await db.query(`INSERT INTO cid_solicitacoes (usuario_id, solicitacao_id, cod_ibge) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [String(conta.id), sid, ibge]); ligado = true; }
    catch (e) { if (e.code !== '42P01') throw e; }
  }
  res.status(201).json({ codigo: S.codigo(rows[0].aberta_em, sid), chave, ligado_a_conta: ligado });
}));
/** o que o requerente vê: etapa, situação, histórico sem dados de outras pessoas, o formulário dele, o parecer e o imóvel */
router.get('/:ibge/publico/solicitacao/:codigo', rotaPub(async (req, res, ibge) => {
  await vencidos(ibge);
  const { sol, ver } = await acessoPublico(req, ibge), ini = S.etapaInicial(ver.modelo), form = ini ? await formEtapa(ibge, ver, ini) : null;
  const r = ini ? (await respostasDe(sol.id, ini))[0] : null, valores = r ? r.valores : {}, pareceres = await pareceresDe(sol.id), ultimo = S.ultimoParecer(pareceres);
  const lotes = form ? form.campos.filter(c => c.tipo === 'imovel' && valores[c.chave]).map(c => Number(valores[c.chave].lote_id)) : [];
  const ev = (await db.query(`SELECT tipo, para_etapa, em FROM proc_solic_eventos WHERE solicitacao_id = $1 AND tipo IN ('abertura', 'envio', 'tramitacao', 'temporizador', 'fase_manual', 'encerramento', 'parecer', 'correcao') ORDER BY id`, [sol.id])).rows;
  const cat = sol.categoria_id != null ? ((await db.query(`SELECT nome FROM proc_categorias WHERE id = $1`, [sol.categoria_id])).rows[0] || {}).nome : null;
  const editavel = sol.situacao === 'rascunho' ? 'rascunho' : S.podeCorrigir(sol, ultimo) ? 'correcao' : null;
  const arquivos = (await db.query(`SELECT id, campo, nome, tipo, tamanho FROM proc_solic_arquivos WHERE solicitacao_id = $1 AND etapa_id = $2 ORDER BY id`, [sol.id, ini])).rows.map(a => Object.assign(a, { id: Number(a.id) }));
  const extras = await require('./solicitacaoApp').extrasDe(sol.id, false, true);
  res.json({ codigo: S.codigo(sol.aberta_em, sol.id), servico: ver.nome, categoria: cat, situacao: sol.situacao, resultado: sol.resultado,
             etapa: { nome: nomeNo(ver, sol.etapa_id), cor: ((ver.propriedades || {})[sol.etapa_id] || {}).cor || null, desde: sol.etapa_desde },
             aberta_em: sol.aberta_em, enviada_em: sol.enviada_em, encerrada_em: sol.encerrada_em, requerente: { nome: sol.requerente_nome },
             historico: ev.map(e => ({ tipo: e.tipo, etapa: e.para_etapa ? nomeNo(ver, e.para_etapa) : null, em: e.em })),
             parecer: ultimo ? { situacao: ultimo.situacao, texto: ultimo.situacao === 'reprovado' ? ultimo.texto : null, em: ultimo.em } : null,
             formulario: form ? { nome: form.nome, campos: form.campos, obrigatorios: form.obrigatorios, valores, editavel } : null,
             imoveis: await imoveisDe(req, ibge, lotes, false, null, true), arquivos,
             local: extras.local, fotos: extras.fotos, mensagens: extras.mensagens, ultima_da_prefeitura: extras.ultima_da_prefeitura,
             pode: { local: editavel != null, fotos: editavel != null, mensagem: sol.situacao !== 'rascunho' } });
}));
async function podeMexerPublico(req, ibge) {
  const { sol, ver } = await acessoPublico(req, ibge), ini = S.etapaInicial(ver.modelo), f = ini ? await formEtapa(ibge, ver, ini) : null;
  if (!f) throw erroHttp(400, 'este serviço não tem formulário');
  const modo = sol.situacao === 'rascunho' ? 'rascunho' : S.podeCorrigir(sol, S.ultimoParecer(await pareceresDe(sol.id))) ? 'correcao' : null;
  if (!modo) throw erroHttp(409, sol.situacao === 'encerrada' ? 'a solicitação está encerrada' : 'a solicitação já foi enviada: só o formulário reprovado pode ser corrigido');
  return { sol, ver, ini, f, modo };
}
router.put('/:ibge/publico/solicitacao/:codigo/respostas', rotaPub(async (req, res, ibge) => {
  const { sol, ver, ini, f, modo } = await podeMexerPublico(req, ibge), b = req.body || {};
  if (modo === 'correcao') await corrigir(ibge, sol, ver, b.valores, POR_APP);
  else await gravarRespostas(ibge, sol, ini, f, b.valores, false, POR_APP);
  res.json({ ok: true, erros: {}, modo });
}));
router.post('/:ibge/publico/solicitacao/:codigo/arquivo', receber, rotaPub(async (req, res, ibge) => {
  const { sol, ini, f } = await podeMexerPublico(req, ibge);
  res.status(201).json(await receberArquivo(ibge, sol, ini, f, req, POR_APP));
}));
router.post('/:ibge/publico/solicitacao/:codigo/enviar', rotaPub(async (req, res, ibge) => {
  const { sol, ver } = await acessoPublico(req, ibge);
  if (sol.situacao !== 'rascunho') throw erroHttp(409, 'a solicitação já foi enviada');
  await exigirFormularioCompleto(ibge, sol, ver);
  const e = S.entrar(ver.modelo, ver.propriedades, sol.etapa_id, new Date());
  await aplicar(sol.id, e, sol.etapa_id, `AND situacao = 'rascunho'`);
  await evento(sol.id, 'envio', { para_etapa: e.etapa_id, texto: 'enviada pelo aplicativo: está na etapa ' + nomeNo(ver, e.etapa_id), por: POR_APP });
  res.json({ ok: true, situacao: e.situacao, etapa: nomeNo(ver, e.etapa_id) });
}));
/** lote para o campo de imóvel do aplicativo: número no cadastro e, se o administrador deixou públicos, identificação e inscrição (F019) */
const lotePublico = (l, pub) => Object.assign({ id: Number(l.id), cadastro: Number(l.id) }, PUB.filtrar({ identificacao: l.cod_lote, inscricao: l.inscricao }, pub, { identificacao: 'cod_lote' }));
router.get('/:ibge/publico/lote-no-ponto', rotaPub(async (req, res, ibge) => {
  const lon = Number(req.query.lon), lat = Number(req.query.lat); if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw erroHttp(400, 'ponto inválido');
  const { rows } = await db.query(`SELECT id, inscricao, cod_lote FROM cad_lotes WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)
                                     AND extensions.ST_Contains(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)) LIMIT 1`, [ibge, lon, lat]);
  if (!rows[0]) throw erroHttp(404, 'nenhum lote neste ponto');
  res.json(lotePublico(rows[0], await PUB.publicos(ibge, 'lotes')));
}));
/** pesquisa só pelos campos públicos: campo fechado pelo administrador não serve para achar o lote */
router.get('/:ibge/publico/lotes', rotaPub(async (req, res, ibge) => {
  const pub = await PUB.publicos(ibge, 'lotes'), porInsc = pub.has('inscricao'), porCod = pub.has('cod_lote');
  if (!porInsc && !porCod) throw erroHttp(403, 'a pesquisa de imóveis pelo aplicativo não está aberta neste município: marque o imóvel no mapa');
  const q = String(req.query.q || '').replace(/[^0-9A-Za-z.\-\/]/g, '').trim();
  if (q.length < 6) throw erroHttp(400, 'digite pelo menos 6 caracteres ' + (porInsc && porCod ? 'da inscrição ou do código do lote' : porInsc ? 'da inscrição' : 'do código do lote'));
  limite(req, 'lotes', 120);
  const cond = [porInsc ? 'inscricao LIKE $2' : null, porCod ? 'cod_lote LIKE $2' : null].filter(Boolean).join(' OR ');
  const { rows } = await db.query(`SELECT id, inscricao, cod_lote FROM cad_lotes WHERE cod_ibge = $1 AND (${cond}) ORDER BY ${porInsc ? 'inscricao' : 'cod_lote'}, id LIMIT 8`, [ibge, q.replace(/[%_]/g, '') + '%']);
  res.json({ lotes: rows.map(l => lotePublico(l, pub)) });
}));

module.exports = router;
module.exports.vencidos = vencidos;
module.exports.vencidosTodos = vencidosTodos;
module.exports.POR_APP = POR_APP;
// usados pelas rotas do aplicativo (local, fotos e mensagens: server/routes/solicitacaoApp.js)
module.exports.h = { rota, rotaPub, contexto, acessoPublico, evento, limite, receber, erroHttp, idDe, atualizarPosicao, pareceresDe, versaoDe, nomeNo };

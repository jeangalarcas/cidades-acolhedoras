/**
 * SGA — Aplicativo do cidadão, etapa 1: local no mapa, fotos e mensagens das solicitações (server/routes/solicitacaoApp.js)
 * Regras em server/solicitacaoApp.js; o resto das solicitações em server/routes/solicitacoes.js.
 *
 * Com login (SGA):
 *   POST   /api/processo/:ibge/solicitacao/:id/foto                multipart { arquivo } · JPEG ou PNG até 10 MB (pelo conteúdo)
 *   DELETE /api/processo/:ibge/solicitacao/:id/foto/:fid           retira (exclusão lógica) a foto que a pessoa enviou
 *   GET    /api/processo/:ibge/solicitacao/:id/foto/:fid/link      endereço assinado de 10 minutos
 *   POST   /api/processo/:ibge/solicitacao/:id/mensagem            { texto, privada } · privada: só entre analistas (nº 158)
 *   GET    /api/processo/:ibge/endereco-no-ponto?lon&lat           logradouro mais próximo e bairro, pelo cadastro do município
 * Aplicativo (sem login, com o código e a chave de acesso no cabeçalho X-Chave-Acesso):
 *   PUT    /api/processo/:ibge/publico/solicitacao/:codigo/local   { lon, lat, endereco, origem } · rascunho ou correção (nº 144, 147)
 *   POST   /api/processo/:ibge/publico/solicitacao/:codigo/foto    multipart { arquivo } · rascunho ou correção (nº 145, 146, 161)
 *   DELETE /api/processo/:ibge/publico/solicitacao/:codigo/foto/:fid   só no rascunho, só as fotos enviadas pelo aplicativo
 *   GET    /api/processo/:ibge/publico/solicitacao/:codigo/foto/:fid/link
 *   POST   /api/processo/:ibge/publico/solicitacao/:codigo/mensagem    { texto } · depois de enviada, também encerrada (nº 157, 159)
 *   GET    /api/processo/:ibge/publico/endereco-no-ponto?lon&lat   sem dado pessoal
 *   POST   /api/processo/:ibge/publico/solicitacao/:codigo/avisos  { inscricao } · aviso no celular (Web Push) deste pedido
 *   DELETE /api/processo/:ibge/publico/solicitacao/:codigo/avisos  { endpoint } · para de avisar este aparelho
 * Avisos: quando a solicitação muda de etapa, é encerrada, recebe parecer ou mensagem da prefeitura, os aparelhos inscritos
 * recebem só o código e a etapa ou o resultado (sem dado pessoal).
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const S = require('../solicitacao');
const R = require('../solicitacaoApp');
const A = require('../armazenamento');
const SOL = require('./solicitacoes');
const H = SOL.h;
const push = require('../push');
const PUB = require('../publicoCadastro');
const fs = require('fs');

const minusc = v => String(v == null ? '' : v).trim().toLowerCase();
const PONTO = `extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)`;

/* ── o que acompanha o detalhe da solicitação: local, fotos e mensagens ──── */
async function extrasDe(sid, analista, publico, email) {
  try {
    const l = (await db.query(`SELECT extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat, endereco, endereco_origem, atualizado_em FROM proc_solic_locais WHERE solicitacao_id = $1`, [sid])).rows[0];
    const fotos = (await db.query(`SELECT id, nome, tipo, tamanho, largura, altura, enviado_por_email, enviado_em FROM proc_solic_fotos WHERE solicitacao_id = $1 AND excluido_em IS NULL ORDER BY id`, [sid])).rows;
    const msgs = (await db.query(`SELECT id, autor, autor_email, privada, texto, em FROM proc_solic_mensagens WHERE solicitacao_id = $1 ORDER BY id`, [sid])).rows;
    return {
      local: l ? { lon: Number(l.lon), lat: Number(l.lat), endereco: l.endereco, origem: l.endereco_origem, atualizado_em: l.atualizado_em } : null,
      fotos: fotos.map(f => Object.assign({ id: Number(f.id), nome: f.nome, tipo: f.tipo, tamanho: f.tamanho, largura: f.largura, altura: f.altura, enviado_em: f.enviado_em },
        publico ? { do_requerente: f.enviado_por_email === SOL.POR_APP } : { enviado_por_email: f.enviado_por_email, minha: !!email && minusc(f.enviado_por_email) === minusc(email) })),
      mensagens: R.mensagensPara(msgs, analista).map(m => Object.assign({ id: Number(m.id), autor: m.autor, privada: m.privada, texto: m.texto, em: m.em }, publico ? {} : { autor_email: m.autor_email })),
      ultima_da_prefeitura: R.ultimaDaPrefeitura(msgs),
    };
  } catch (e) {
    if (e.code === '42P01') return { local: null, fotos: [], mensagens: [], ultima_da_prefeitura: null, habilitado: false };   // sem a migração
    throw e;
  }
}

/* ── endereço de referência pelo cadastro do município (logradouro a até 80 m e bairro) ── */
async function enderecoNoPonto(ibge, lon, lat, publico) {
  let logradouro = null, bairro = null, distancia = null;
  // sem login, nome de logradouro e de bairro só se o administrador os deixou públicos (F019; padrão: públicos)
  const abreRua = !publico || (await PUB.publicos(ibge, 'logradouros')).has('nome'), abreBairro = !publico || (await PUB.publicos(ibge, 'bairros')).has('nome');
  if (!abreRua && !abreBairro) throw H.erroHttp(404, 'o endereço de referência pelo cadastro não está aberto ao público neste município: digite o endereço');
  try {
    const r = await db.query(`SELECT nome, extensions.ST_Distance(geom::extensions.geography, ${PONTO}::extensions.geography) AS d FROM cad_logradouros
                               WHERE cod_ibge = $1 AND nome IS NOT NULL AND btrim(nome) <> '' AND geom OPERATOR(extensions.&&) extensions.ST_Expand(${PONTO}, 0.0015)
                                 AND extensions.ST_DWithin(geom::extensions.geography, ${PONTO}::extensions.geography, 80)
                               ORDER BY d LIMIT 1`, [ibge, lon, lat]);
    if (r.rows[0] && abreRua) { logradouro = r.rows[0].nome; distancia = Math.round(Number(r.rows[0].d)); }
  } catch (e) { if (e.code !== '42P01') throw e; }
  try {
    const r = await db.query(`SELECT nome FROM cad_bairros WHERE cod_ibge = $1 AND nome IS NOT NULL AND geom OPERATOR(extensions.&&) ${PONTO} AND extensions.ST_Contains(geom, ${PONTO})
                               ORDER BY extensions.ST_Area(geom) LIMIT 1`, [ibge, lon, lat]);
    if (r.rows[0] && abreBairro) bairro = r.rows[0].nome;
  } catch (e) { if (e.code !== '42P01') throw e; }
  const texto = R.enderecoTexto(logradouro, bairro);
  if (!texto) throw H.erroHttp(404, 'o cadastro do município não tem logradouro perto deste ponto: digite o endereço');
  return { endereco: texto, logradouro, bairro, distancia_m: distancia, fonte: 'cadastro de logradouros e bairros do município' };
}
const pontoDaConsulta = q => { const lon = Number(q.lon), lat = Number(q.lat); if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw H.erroHttp(400, 'ponto inválido'); return { lon, lat }; };

/* ── local, fotos e mensagens: gravações comuns ao SGA e ao aplicativo ──── */
async function gravarLocal(ibge, sol, b, por) {
  const l = R.conferirLocal(b);
  await db.query(`INSERT INTO proc_solic_locais (solicitacao_id, geom, endereco, endereco_origem, atualizado_por) VALUES ($1, extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674), $4, $5, $6)
                  ON CONFLICT (solicitacao_id) DO UPDATE SET geom = EXCLUDED.geom, endereco = EXCLUDED.endereco, endereco_origem = EXCLUDED.endereco_origem, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`,
    [sol.id, l.lon, l.lat, l.endereco, l.origem, por]);
  await db.query(`UPDATE proc_solicitacoes SET atualizada_em = now() WHERE id = $1`, [sol.id]);
  await H.atualizarPosicao(ibge, sol.id);
  await H.evento(sol.id, 'local', { para_etapa: sol.etapa_id, texto: 'local da solicitação marcado no mapa' + (l.endereco ? ': ' + l.endereco : ''), por });
  return l;
}
async function receberFoto(ibge, sol, req, por) {
  const arq = req.file; if (!arq || !arq.buffer || !arq.buffer.length) throw H.erroHttp(400, 'envie a foto');
  const tipo = A.tipoDoConteudo(arq.buffer, arq.originalname);
  if (tipo !== 'image/jpeg' && tipo !== 'image/png') throw H.erroHttp(415, 'a foto tem de ser JPEG ou PNG');
  const n = Number((await db.query(`SELECT count(*) AS n FROM proc_solic_fotos WHERE solicitacao_id = $1 AND excluido_em IS NULL`, [sol.id])).rows[0].n);
  if (n >= R.MAX_FOTOS) throw H.erroHttp(409, 'a solicitação já tem ' + R.MAX_FOTOS + ' fotos: retire uma para enviar outra');
  const dim = R.dimensoes(arq.buffer, tipo) || {};
  const nome = A.nomeLimpo(A.nomeDoEnvio(arq.originalname), tipo), caminho = A.caminhoNovo(ibge, 'processo', sol.id, tipo);
  await A.enviar(caminho, arq.buffer, tipo);
  const { rows } = await db.query(`INSERT INTO proc_solic_fotos (solicitacao_id, cod_ibge, nome, tipo, tamanho, largura, altura, caminho, enviado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [sol.id, ibge, nome, tipo, arq.buffer.length, dim.largura || null, dim.altura || null, caminho, por]);
  await db.query(`UPDATE proc_solicitacoes SET atualizada_em = now() WHERE id = $1`, [sol.id]);
  await H.evento(sol.id, 'foto', { para_etapa: sol.etapa_id, texto: 'foto ' + nome + ' enviada', por });
  return { id: Number(rows[0].id), nome, tipo, tamanho: arq.buffer.length, largura: dim.largura || null, altura: dim.altura || null };
}
async function fotoDe(sid, fid) {
  const r = await db.query(`SELECT id, nome, tipo, caminho, enviado_por_email, excluido_em FROM proc_solic_fotos WHERE id = $1 AND solicitacao_id = $2`, [fid, sid]);
  if (!r.rows[0] || r.rows[0].excluido_em) throw H.erroHttp(404, 'foto não encontrada');
  return r.rows[0];
}
async function retirarFoto(sol, fid, por) {
  const { rowCount } = await db.query(`UPDATE proc_solic_fotos SET excluido_em = now(), excluido_por = $3 WHERE id = $1 AND solicitacao_id = $2 AND excluido_em IS NULL`, [fid, sol.id, por]);
  if (!rowCount) throw H.erroHttp(404, 'foto não encontrada');
  await H.evento(sol.id, 'foto', { para_etapa: sol.etapa_id, texto: 'foto retirada', por });
}
async function gravarMensagem(ibge, sol, m, autor, por) {
  const { rows } = await db.query(`INSERT INTO proc_solic_mensagens (solicitacao_id, cod_ibge, autor, autor_email, privada, texto) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, em`,
    [sol.id, ibge, autor, por, m.privada, m.texto]);
  await H.evento(sol.id, 'mensagem', { para_etapa: sol.etapa_id, texto: m.privada ? 'mensagem interna dos analistas' : autor === 'requerente' ? 'mensagem do requerente' : 'mensagem da prefeitura ao requerente', por });
  if (autor === 'analista' && !m.privada) setImmediate(() => avisar(sol.id, 'mensagem'));
  return { id: Number(rows[0].id), em: rows[0].em, autor, privada: m.privada };
}

/* ── SGA (com login) ──────────────────────────────────────────────────── */
/** papel de quem mexe nas fotos no SGA: quem abriu (no rascunho ou na correção) ou o analista que atua na etapa */
async function papelFotosSGA(c) {
  const { sol, quem } = c, abriu = quem.admin || minusc(sol.aberta_por_email) === quem.email;
  const comigo = !sol.analista_email || quem.admin || minusc(sol.analista_email) === quem.email;
  if (sol.situacao === 'andamento' && S.atuaNaEtapa(sol, quem) && comigo) return { papel: 'analista', modo: null };
  if (abriu) {
    const modo = sol.situacao === 'rascunho' ? 'rascunho' : S.podeCorrigir(sol, S.ultimoParecer(await H.pareceresDe(sol.id))) ? 'correcao' : null;
    return { papel: 'requerente', modo };
  }
  return { papel: null, modo: null };
}
router.post('/:ibge/solicitacao/:id/foto', exigirLogin, H.receber, H.rota(async (req, res, ibge, id) => {
  const c = await H.contexto(req, ibge, id), p = await papelFotosSGA(c);
  if (!R.podeMexerFotos(c.sol, p.papel, p.modo)) throw H.erroHttp(403, 'você não pode enviar fotos nesta solicitação agora');
  res.status(201).json(await receberFoto(ibge, c.sol, req, c.quem.email));
}));
router.delete('/:ibge/solicitacao/:id/foto/:fid', exigirLogin, H.rota(async (req, res, ibge, id) => {
  const fid = H.idDe(req.params.fid); if (!fid) throw H.erroHttp(400, 'identificador inválido');
  const c = await H.contexto(req, ibge, id), p = await papelFotosSGA(c), f = await fotoDe(id, fid);
  if (!R.podeRetirarFoto(c.sol, f, p.papel, c.quem.email)) throw H.erroHttp(403, 'só quem enviou a foto a retira, enquanto a solicitação permite');
  await retirarFoto(c.sol, fid, c.quem.email);
  res.json({ ok: true });
}));
router.get('/:ibge/solicitacao/:id/foto/:fid/link', exigirLogin, H.rota(async (req, res, ibge, id) => {
  const fid = H.idDe(req.params.fid); if (!fid) throw H.erroHttp(400, 'identificador inválido');
  await H.contexto(req, ibge, id);
  const f = await fotoDe(id, fid), link = await A.assinar(f.caminho, req.query.baixar === '1' ? f.nome : null);
  res.set('Cache-Control', 'no-store').json({ url: link.url, expira_em_s: link.expira_em_s, nome: f.nome, tipo: f.tipo });
}));
router.post('/:ibge/solicitacao/:id/mensagem', exigirLogin, H.rota(async (req, res, ibge, id) => {
  const c = await H.contexto(req, ibge, id), { sol, quem } = c, analista = S.ehAnalista(quem);
  if (sol.situacao === 'rascunho') throw H.erroHttp(409, 'a solicitação ainda é rascunho: envie-a antes de trocar mensagens');
  const m = R.conferirMensagem(req.body, analista);
  if (!analista && minusc(sol.aberta_por_email) !== quem.email) throw H.erroHttp(403, 'só quem abriu a solicitação e os analistas trocam mensagens');
  res.status(201).json(await gravarMensagem(ibge, sol, m, analista ? 'analista' : 'requerente', quem.email));
}));
router.get('/:ibge/endereco-no-ponto', exigirLogin, H.rota(async (req, res, ibge) => {
  const p = pontoDaConsulta(req.query);
  res.set('Cache-Control', 'no-store').json(await enderecoNoPonto(ibge, p.lon, p.lat));
}));

/* ── aplicativo (código + chave) ──────────────────────────────────────── */
/** rascunho, ou correção quando o último parecer é reprovado; senão null */
async function modoPublico(sol) {
  return sol.situacao === 'rascunho' ? 'rascunho' : S.podeCorrigir(sol, S.ultimoParecer(await H.pareceresDe(sol.id))) ? 'correcao' : null;
}
router.put('/:ibge/publico/solicitacao/:codigo/local', H.rotaPub(async (req, res, ibge) => {
  const { sol } = await H.acessoPublico(req, ibge);
  if (!(await modoPublico(sol))) throw H.erroHttp(409, sol.situacao === 'encerrada' ? 'a solicitação está encerrada' : 'a solicitação já foi enviada: o local não muda mais');
  res.json(Object.assign({ ok: true }, await gravarLocal(ibge, sol, req.body, SOL.POR_APP)));
}));
router.post('/:ibge/publico/solicitacao/:codigo/foto', H.receber, H.rotaPub(async (req, res, ibge) => {
  const { sol } = await H.acessoPublico(req, ibge);
  if (!R.podeMexerFotos(sol, 'requerente', await modoPublico(sol))) throw H.erroHttp(409, 'a solicitação já foi enviada: fotos só no rascunho ou na correção');
  H.limite(req, 'foto', 60);
  res.status(201).json(await receberFoto(ibge, sol, req, SOL.POR_APP));
}));
router.delete('/:ibge/publico/solicitacao/:codigo/foto/:fid', H.rotaPub(async (req, res, ibge) => {
  const fid = H.idDe(req.params.fid); if (!fid) throw H.erroHttp(400, 'identificador inválido');
  const { sol } = await H.acessoPublico(req, ibge), f = await fotoDe(sol.id, fid);
  if (!R.podeRetirarFoto(sol, f, 'requerente', SOL.POR_APP)) throw H.erroHttp(409, 'a foto só pode ser retirada antes de enviar o pedido');
  await retirarFoto(sol, fid, SOL.POR_APP);
  res.json({ ok: true });
}));
router.get('/:ibge/publico/solicitacao/:codigo/foto/:fid/link', H.rotaPub(async (req, res, ibge) => {
  const fid = H.idDe(req.params.fid); if (!fid) throw H.erroHttp(400, 'identificador inválido');
  const { sol } = await H.acessoPublico(req, ibge), f = await fotoDe(sol.id, fid), link = await A.assinar(f.caminho, null);
  res.json({ url: link.url, expira_em_s: link.expira_em_s, nome: f.nome, tipo: f.tipo });
}));
router.post('/:ibge/publico/solicitacao/:codigo/mensagem', H.rotaPub(async (req, res, ibge) => {
  const { sol } = await H.acessoPublico(req, ibge);
  if (!R.requerenteEscreve(sol)) throw H.erroHttp(409, 'envie o pedido antes de mandar mensagem');
  const m = R.conferirMensagem(req.body, false);
  H.limite(req, 'mensagem', 30);
  res.status(201).json(await gravarMensagem(ibge, sol, m, 'requerente', SOL.POR_APP));
}));
router.get('/:ibge/publico/endereco-no-ponto', H.rotaPub(async (req, res, ibge) => {
  const p = pontoDaConsulta(req.query);
  H.limite(req, 'endereco', 120);
  res.json(await enderecoNoPonto(ibge, p.lon, p.lat, true));
}));

/* ── avisos no celular ────────────────────────────────────────────────── */
/** envia o aviso a um aparelho; nos testes locais (SGA_AVISOS_TESTE), grava no arquivo em vez de chamar o serviço de notificação */
async function enviarAviso(insc, payload) {
  const arq = process.env.SGA_AVISOS_TESTE;
  if (arq) { fs.appendFileSync(arq, JSON.stringify({ endpoint: insc.endpoint, payload }) + '\n'); return /\/expirada/.test(insc.endpoint) ? 'expirada' : 'ok'; }
  return push.enviar(insc, payload);
}
/** avisa os aparelhos inscritos na solicitação; nunca lança (aviso não pode derrubar a operação) */
async function avisar(sid, tipo) {
  try {
    const ins = (await db.query(`SELECT endpoint, p256dh, auth FROM proc_solic_avisos WHERE solicitacao_id = $1`, [sid])).rows;
    if (!ins.length) return 0;
    const r = (await db.query(`SELECT cod_ibge, id, aberta_em, situacao, etapa_id, resultado, fluxo_id, versao FROM proc_solicitacoes WHERE id = $1`, [sid])).rows[0];
    if (!r) return 0;
    const ver = await H.versaoDe(r.fluxo_id, r.versao), ultimo = tipo === 'parecer' ? S.ultimoParecer(await H.pareceresDe(sid)) : null;
    const aviso = R.montarAviso(tipo, { ibge: r.cod_ibge, codigo: S.codigo(r.aberta_em, r.id), situacao: r.situacao, etapa: H.nomeNo(ver, r.etapa_id), resultado: r.resultado, parecer: ultimo && ultimo.situacao });
    if (!aviso) return 0;
    let n = 0;
    for (const i of ins) {
      const x = await enviarAviso(i, aviso);
      if (x === 'expirada') await db.query(`DELETE FROM proc_solic_avisos WHERE solicitacao_id = $1 AND endpoint = $2`, [sid, i.endpoint]); else if (x === 'ok') n++;
    }
    return n;
  } catch (e) { if (e.code !== '42P01') console.error('[avisos] solicitação', sid, e.message); return 0; }
}
router.post('/:ibge/publico/solicitacao/:codigo/avisos', H.rotaPub(async (req, res, ibge) => {
  const { sol } = await H.acessoPublico(req, ibge), i = R.conferirInscricao((req.body || {}).inscricao, push.endpointValido);
  H.limite(req, 'avisos', 30);
  const n = Number((await db.query(`SELECT count(*) AS n FROM proc_solic_avisos WHERE solicitacao_id = $1 AND endpoint <> $2`, [sol.id, i.endpoint])).rows[0].n);
  if (n >= R.MAX_AVISOS) throw H.erroHttp(409, 'esta solicitação já avisa ' + R.MAX_AVISOS + ' aparelhos');
  await db.query(`INSERT INTO proc_solic_avisos (solicitacao_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
                  ON CONFLICT (solicitacao_id, endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`, [sol.id, i.endpoint, i.p256dh, i.auth]);
  res.status(201).json({ ok: true, aparelhos: n + 1 });
}));
router.delete('/:ibge/publico/solicitacao/:codigo/avisos', H.rotaPub(async (req, res, ibge) => {
  const { sol } = await H.acessoPublico(req, ibge), endpoint = String((req.body || {}).endpoint || '');
  if (!push.endpointValido(endpoint)) throw H.erroHttp(400, 'inscrição de notificação inválida');
  const { rowCount } = await db.query(`DELETE FROM proc_solic_avisos WHERE solicitacao_id = $1 AND endpoint = $2`, [sol.id, endpoint]);
  res.json({ ok: true, retirado: rowCount > 0 });
}));

module.exports = router;
module.exports.extrasDe = extrasDe;
module.exports.avisar = avisar;

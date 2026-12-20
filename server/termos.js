/**
 * SGA — Termos de uso e aceite da consulta pública (F008; Luiziana nº 13 e 14).
 *
 * A consulta pública do município só funciona aberta pelo administrador e com termos de uso publicados (texto do próprio município).
 * Quem não está logado aceita a versão em vigor e recebe uma chave aleatória, guardada no navegador; o servidor guarda só o resumo
 * SHA-256 dela, com a versão, a data e o endereço IP. Cada rota pública de consulta confere o aceite (exigirAceite). Usuário logado e
 * autorizado no município (administrador ou com alguma permissão no perfil) é dispensado. Versão nova dos termos pede novo aceite.
 */
const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const P = require('./permissoes');

const GUARDADO = 'Para registrar o aceite, o SGA guarda a data e a hora, a versão dos termos e o endereço de internet (IP) de onde ele foi feito. ' +
  'No seu navegador fica uma chave que comprova o aceite; o servidor guarda só um resumo dela, que não permite refazê-la.';
const hash = c => crypto.createHash('sha256').update(String(c)).digest('hex');
const CHAVE = /^[0-9a-f]{64}$/;

/** { aberta, termos: { versao, texto, publicado_em, publicado_por } | null } */
async function situacao(ibge, q = db) {
  const t = (await q.query(`SELECT versao, texto, publicado_em, publicado_por FROM seg_termos WHERE cod_ibge = $1 ORDER BY versao DESC LIMIT 1`, [ibge])).rows[0] || null;
  const c = (await q.query(`SELECT aberta FROM seg_consulta_publica WHERE cod_ibge = $1`, [ibge])).rows[0];
  return { aberta: !!(c && c.aberta && t), termos: t };
}
/** usuário logado e autorizado no município: não precisa aceitar */
async function dispensado(req, ibge) {
  if (!auth.tokenDe(req)) return false;
  const u = await auth.usuarioDaRequisicao(req);
  if (!u) return false;
  if (u.admin) return true;
  return (await P.acessoDe(u, ibge)).recursos.length > 0;
}
async function aceiteValido(ibge, chave, versao) {
  if (!CHAVE.test(String(chave || ''))) return false;
  const r = await db.query(`SELECT 1 FROM seg_termos_aceites WHERE cod_ibge = $1 AND chave_hash = $2 AND versao = $3`, [ibge, hash(chave), versao]);
  return r.rows.length > 0;
}
const ibgeDe = req => { const s = String(req.params.ibge || ''); return /^\d{7}$/.test(s) ? parseInt(s, 10) : null; };

/** middleware das rotas públicas de consulta: consulta aberta e aceite da versão em vigor, ou usuário autorizado */
async function exigirAceite(req, res, next) {
  const ibge = ibgeDe(req); if (ibge == null) return res.status(400).json({ erro: 'código IBGE inválido' });
  try {
    if (await dispensado(req, ibge)) return next();
    const s = await situacao(ibge);
    if (!s.aberta) return res.status(403).json({ erro: 'a consulta pública deste município não está aberta', aberta: false });
    if (await aceiteValido(ibge, req.get('x-aceite-termos'), s.termos.versao)) return next();
    res.status(403).json({ erro: 'aceite os termos de uso da consulta pública para continuar', aceite: false, versao: s.termos.versao });
  } catch (e) {
    if (e.code === '42P01') return res.status(503).json({ erro: 'a consulta pública ainda não foi habilitada neste ambiente' });
    console.error('[termos]', e.message); res.status(500).json({ erro: 'falha ao conferir o aceite dos termos' });
  }
}
/** registra o aceite da versão em vigor e devolve a chave (só aqui ela aparece) */
async function registrarAceite(ibge, versao, ip) {
  const chave = crypto.randomBytes(32).toString('hex');
  await db.query(`INSERT INTO seg_termos_aceites (cod_ibge, versao, chave_hash, ip) VALUES ($1, $2, $3, $4)`, [ibge, versao, hash(chave), ip ? String(ip).slice(0, 64) : null]);
  return chave;
}

module.exports = { GUARDADO, situacao, dispensado, aceiteValido, exigirAceite, registrarAceite, _t: { hash, CHAVE } };

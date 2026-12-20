/**
 * SGA — Perfis e permissões do município (F018). Regras em server/permissoes.js.
 *
 *   GET    /api/cadastro/:ibge/acesso/eu        (login) o que eu posso neste município: { admin, perfil, recursos }
 *   GET    /api/cadastro/:ibge/perfis           (admin) recursos, perfis com membros e as ligações de usuários
 *   POST   /api/cadastro/:ibge/perfis           (admin) { nome, descricao, permissoes: { recurso: true|false } }
 *   PUT    /api/cadastro/:ibge/perfil/:id       (admin) idem
 *   DELETE /api/cadastro/:ibge/perfil/:id       (admin) só sem usuários ligados (exclusão lógica)
 *   PUT    /api/cadastro/:ibge/acesso/usuario   (admin) { email, perfil_id | null } liga, troca ou tira o perfil de um usuário
 * Tudo vale na requisição seguinte do usuário: o servidor lê o banco a cada requisição.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const P = require('../permissoes');

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;
const rota = fn => async (req, res) => {
  try { await fn(req, res, P.ibgeDe(req)); }
  catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    if (e.code === '42P01') return res.status(503).json({ erro: 'os perfis e permissões ainda não foram habilitados neste ambiente', habilitado: false });
    if (e.code === '23505') return res.status(409).json({ erro: 'já existe um perfil com este nome neste município' });
    console.error('[perfis]', e.message); res.status(500).json({ erro: 'falha nos perfis' });
  }
};
const perfilDe = async (ibge, id) => {
  const r = (await db.query(`SELECT id, nome FROM seg_perfis WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!r) throw P.erroHttp(404, 'perfil não encontrado'); return r;
};
const idDe = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw P.erroHttp(400, 'identificador inválido'); return n; };

router.get('/:ibge/acesso/eu', exigirLogin, rota(async (req, res, ibge) => {
  const a = await P.acessoDe(req.usuario, ibge);
  res.set('Cache-Control', 'no-store').json(Object.assign(a, { rotulos: Object.fromEntries(a.recursos.map(k => [k, P.RECURSOS[k]])) }));
}));
router.get('/:ibge/perfis', exigirAdmin, rota(async (req, res, ibge) => {
  const perfis = (await db.query(`SELECT id, nome, descricao, permissoes, atualizado_por, atualizado_em FROM seg_perfis WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome)`, [ibge])).rows;
  const lig = (await db.query(`SELECT u.usuario_email AS email, u.perfil_id, p.nome AS perfil, u.concedido_por, u.concedido_em, u.usuario_id IS NOT NULL AS ja_acessou FROM seg_usuario_perfis u JOIN seg_perfis p ON p.id = u.perfil_id
                                WHERE u.cod_ibge = $1 AND u.revogado_em IS NULL ORDER BY lower(u.usuario_email)`, [ibge])).rows;
  res.set('Cache-Control', 'no-store').json({
    recursos: P.TODOS.map(k => ({ chave: k, rotulo: P.RECURSOS[k] })), sem_perfil: P.SEM_PERFIL,
    perfis: perfis.map(p => ({ id: Number(p.id), nome: p.nome, descricao: p.descricao, permissoes: P.TODOS.filter(k => (p.permissoes || {})[k] === true),
                               membros: lig.filter(l => Number(l.perfil_id) === Number(p.id)).map(l => l.email), atualizado_por: p.atualizado_por, atualizado_em: p.atualizado_em })),
    usuarios: lig.map(l => ({ email: l.email, perfil_id: Number(l.perfil_id), perfil: l.perfil, concedido_por: l.concedido_por, concedido_em: l.concedido_em, ja_acessou: !!l.ja_acessou })) });
}));
router.post('/:ibge/perfis', exigirAdmin, rota(async (req, res, ibge) => {
  const p = P.conferirPerfil(req.body), quem = String(req.usuario.email || '').toLowerCase();
  const r = (await db.query(`INSERT INTO seg_perfis (cod_ibge, nome, descricao, permissoes, criado_por, atualizado_por) VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
    [ibge, p.nome, p.descricao, JSON.stringify(p.permissoes), quem])).rows[0];
  res.status(201).json({ ok: true, id: Number(r.id) });
}));
router.put('/:ibge/perfil/:id', exigirAdmin, rota(async (req, res, ibge) => {
  const id = idDe(req.params.id); await perfilDe(ibge, id);
  const p = P.conferirPerfil(req.body);
  await db.query(`UPDATE seg_perfis SET nome = $3, descricao = $4, permissoes = $5, atualizado_por = $6, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2`,
    [ibge, id, p.nome, p.descricao, JSON.stringify(p.permissoes), String(req.usuario.email || '').toLowerCase()]);
  res.json({ ok: true, id });
}));
router.delete('/:ibge/perfil/:id', exigirAdmin, rota(async (req, res, ibge) => {
  const id = idDe(req.params.id); await perfilDe(ibge, id);
  const n = (await db.query(`SELECT count(*)::int AS n FROM seg_usuario_perfis WHERE cod_ibge = $1 AND perfil_id = $2 AND revogado_em IS NULL`, [ibge, id])).rows[0].n;
  if (n) throw P.erroHttp(409, 'o perfil tem ' + n + ' usuário(s): mude o perfil deles antes de excluir');
  await db.query(`UPDATE seg_perfis SET excluido_em = now(), excluido_por = $3 WHERE cod_ibge = $1 AND id = $2`, [ibge, id, String(req.usuario.email || '').toLowerCase()]);
  res.json({ ok: true });
}));
router.put('/:ibge/acesso/usuario', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}, email = String(b.email || '').trim().toLowerCase(), quem = String(req.usuario.email || '').toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw P.erroHttp(400, 'e-mail de login inválido');
  const pid = b.perfil_id == null ? null : idDe(b.perfil_id);
  const perfil = pid ? await perfilDe(ibge, pid) : null;
  const atual = (await db.query(`SELECT perfil_id FROM seg_usuario_perfis WHERE cod_ibge = $1 AND lower(usuario_email) = $2 AND revogado_em IS NULL`, [ibge, email])).rows[0];
  if ((atual ? Number(atual.perfil_id) : null) === pid) return res.json({ ok: true, mudou: false, perfil: perfil ? perfil.nome : null });
  const cli = await db.connect();   // troca numa transação: nunca fica com dois perfis nem sem o registro de quem tirou
  try {
    await cli.query('BEGIN');
    await cli.query(`UPDATE seg_usuario_perfis SET revogado_em = now(), revogado_por = $3 WHERE cod_ibge = $1 AND lower(usuario_email) = $2 AND revogado_em IS NULL`, [ibge, email, quem]);
    if (pid) await cli.query(`INSERT INTO seg_usuario_perfis (cod_ibge, usuario_email, perfil_id, concedido_por) VALUES ($1, $2, $3, $4)`, [ibge, email, pid, quem]);
    await cli.query('COMMIT');
  } catch (e) { await cli.query('ROLLBACK').catch(() => {}); throw e; }
  finally { cli.release(); }
  res.json({ ok: true, mudou: true, perfil: perfil ? perfil.nome : null });
}));

module.exports = router;

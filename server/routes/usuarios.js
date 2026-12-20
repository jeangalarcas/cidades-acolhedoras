/**
 * SGA — Gestão de usuários (F022 a F024; Luiziana nº 40 a 46, Treze de Maio nº 59 a 61 e 66, Planalto nº 17). Só perfil admin.
 *
 * Usa a API administrativa do Supabase Auth, só pelo servidor, com a chave de serviço (SUPABASE_SERVICE_KEY; nunca no navegador):
 *   GET  /auth/v1/admin/users?page&per_page   lista (total no cabeçalho x-total-count)
 *   PUT  /auth/v1/admin/users/:id             ban_duration ("876000h" inativa; "none" reativa), app_metadata, user_metadata
 *   POST /auth/v1/invite?redirect_to=…        convite por e-mail com link para a própria pessoa criar a senha
 * Nenhuma senha passa pelo SGA. Inativar é reversível (é um bloqueio); o SGA não apaga usuários.
 *
 *   GET /api/usuarios                         usuários, com perfis por município e indicação de técnico responsável
 *   POST /api/usuarios/convite                { email, nome }
 *   PUT /api/usuarios/:id/situacao            { ativo }   (não vale para si mesmo)
 *   PUT /api/usuarios/:id/admin               { admin }   (ninguém tira o próprio perfil de administrador)
 *   PUT /api/usuarios/:id/nome                { nome }
 *   PUT /api/usuarios/:id/liberar             tira a restrição do autocadastro (F017): passa a ser usuário comum, sem ficar preso a um município
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../auth');
const { exigirAdmin } = auth;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;
const POR_PAGINA = 200, MAX_PAGINAS = 50;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });

function config() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), chave = process.env.SUPABASE_SERVICE_KEY || '';
  if (!url || !chave) throw erroHttp(503, 'a gestão de usuários precisa da chave de serviço do Supabase no servidor (SUPABASE_SERVICE_KEY)');
  return { url, chave };
}
/** chamada à API administrativa do Supabase Auth; devolve { status, corpo, cab } */
async function admin(metodo, caminho, corpo) {
  const c = config();
  let r;
  try {
    r = await fetch(c.url + '/auth/v1' + caminho, { method: metodo, signal: AbortSignal.timeout(20000),
      headers: Object.assign({ apikey: c.chave, Authorization: 'Bearer ' + c.chave }, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  } catch (_) { throw erroHttp(503, 'o serviço de usuários do Supabase não respondeu'); }
  const j = await r.json().catch(() => null);
  return { status: r.status, corpo: j, cab: r.headers };
}
const msgSupa = j => (j && (j.msg || j.message || j.error_description || j.error)) || '';
const usuarioSaida = u => ({
  id: u.id, email: u.email || '', nome: (u.user_metadata && (u.user_metadata.nome || u.user_metadata.name)) || null,
  criado_em: u.created_at || null, ultimo_acesso: u.last_sign_in_at || null, convidado_em: u.invited_at || null, confirmado: !!(u.email_confirmed_at || u.confirmed_at),
  inativo: !!(u.banned_until && Date.parse(u.banned_until) > Date.now()), admin: !!(u.app_metadata && u.app_metadata.role === 'admin'),
  autocadastro: u.app_metadata && u.app_metadata.origem === 'autocadastro' ? (parseInt(u.app_metadata.municipio, 10) || 0) : null,   // F017: município do autocadastro
});
async function todos() {
  const out = [];
  for (let pg = 1; pg <= MAX_PAGINAS; pg++) {
    const r = await admin('GET', '/admin/users?page=' + pg + '&per_page=' + POR_PAGINA);
    if (r.status !== 200) throw erroHttp(502, 'o Supabase recusou a lista de usuários (' + r.status + (msgSupa(r.corpo) ? ': ' + msgSupa(r.corpo) : '') + ')');
    const lista = (r.corpo && r.corpo.users) || [];
    out.push(...lista);
    if (lista.length < POR_PAGINA) break;
  }
  return out;
}
const idDe = req => { const id = String(req.params.id || ''); if (!UUID.test(id)) throw erroHttp(400, 'usuário inválido'); return id; };
async function atualizar(id, attrs) {
  const r = await admin('PUT', '/admin/users/' + id, attrs);
  if (r.status === 404) throw erroHttp(404, 'usuário não encontrado');
  if (r.status !== 200) throw erroHttp(502, 'o Supabase recusou a alteração (' + r.status + (msgSupa(r.corpo) ? ': ' + msgSupa(r.corpo) : '') + ')');
  auth.limparCacheDoUsuario(id);      // vale na próxima requisição do usuário, sem esperar o cache de validação
  return usuarioSaida(r.corpo || {});
}
const rota = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { if (e.status) return res.status(e.status).json({ erro: e.message }); console.error('[usuarios]', e.message); res.status(500).json({ erro: 'falha na gestão de usuários' }); }
};

router.get('/', exigirAdmin, rota(async (req, res) => {
  const lista = (await todos()).map(usuarioSaida);
  let perfis = [], tecnicos = [];
  try { perfis = (await db.query(`SELECT lower(u.usuario_email) AS email, u.cod_ibge, p.nome FROM seg_usuario_perfis u JOIN seg_perfis p ON p.id = u.perfil_id WHERE u.revogado_em IS NULL AND p.excluido_em IS NULL`)).rows; }
  catch (e) { if (e.code !== '42P01') throw e; }
  try { tecnicos = (await db.query(`SELECT lower(usuario_email) AS email, cod_ibge FROM cad_permissoes WHERE revogado_em IS NULL`)).rows; }
  catch (e) { if (e.code !== '42P01') throw e; }
  lista.forEach(u => { const e = u.email.toLowerCase();
    u.perfis = perfis.filter(p => p.email === e).map(p => ({ cod_ibge: p.cod_ibge, perfil: p.nome }));
    u.tecnico_em = tecnicos.filter(t => t.email === e).map(t => t.cod_ibge); });
  lista.sort((a, b) => a.email.localeCompare(b.email));
  res.set('Cache-Control', 'no-store').json({ total: lista.length, eu: req.usuario.id, usuarios: lista,
    aviso_email: 'Sem servidor de e-mail próprio (SMTP), o Supabase envia no máximo 2 e-mails por hora, somando convites e recuperação de senha.' });
}));
router.post('/convite', exigirAdmin, rota(async (req, res) => {
  const b = req.body || {}, email = String(b.email || '').trim().toLowerCase(), nome = String(b.nome || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!EMAIL.test(email) || email.length > 254) throw erroHttp(400, 'e-mail inválido');
  const volta = (process.env.SGA_FRONT_URL || 'https://cidades-acolhedoras.vercel.app').replace(/\/$/, '') + '/login.html';
  const r = await admin('POST', '/invite?redirect_to=' + encodeURIComponent(volta), { email, data: nome ? { nome } : {} });
  if (r.status === 422 || r.status === 409) throw erroHttp(409, 'já existe um usuário com este e-mail');
  if (r.status === 429) throw erroHttp(429, 'o Supabase atingiu o limite de e-mails por hora: tente mais tarde ou configure um servidor de e-mail próprio (SMTP)');
  if (r.status !== 200) throw erroHttp(502, 'o Supabase recusou o convite (' + r.status + (msgSupa(r.corpo) ? ': ' + msgSupa(r.corpo) : '') + ')');
  res.status(201).json({ ok: true, usuario: usuarioSaida(r.corpo || { email }) });
}));
router.put('/:id/situacao', exigirAdmin, rota(async (req, res) => {
  const id = idDe(req), ativo = (req.body || {}).ativo;
  if (typeof ativo !== 'boolean') throw erroHttp(400, 'informe ativo: verdadeiro ou falso');
  if (id === req.usuario.id) throw erroHttp(400, 'você não pode inativar o próprio usuário');
  res.json({ ok: true, usuario: await atualizar(id, { ban_duration: ativo ? 'none' : '876000h' }) });
}));
router.put('/:id/admin', exigirAdmin, rota(async (req, res) => {
  const id = idDe(req), adm = (req.body || {}).admin;
  if (typeof adm !== 'boolean') throw erroHttp(400, 'informe admin: verdadeiro ou falso');
  if (id === req.usuario.id && !adm) throw erroHttp(400, 'você não pode tirar o próprio perfil de administrador');
  res.json({ ok: true, usuario: await atualizar(id, { app_metadata: { role: adm ? 'admin' : 'usuario' } }) });
}));
router.put('/:id/liberar', exigirAdmin, rota(async (req, res) => {
  const id = idDe(req);
  res.json({ ok: true, usuario: await atualizar(id, { app_metadata: { origem: null, municipio: null } }) });   // chave nula: o Supabase Auth apaga a chave do app_metadata
}));
router.put('/:id/nome', exigirAdmin, rota(async (req, res) => {
  const id = idDe(req), nome = String((req.body || {}).nome || '').trim().replace(/\s+/g, ' ');
  if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome tem de 2 a 120 caracteres');
  res.json({ ok: true, usuario: await atualizar(id, { user_metadata: { nome } }) });
}));

module.exports = router;
module.exports._t = { usuarioSaida, EMAIL, UUID };

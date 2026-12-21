/**
 * SGA — Autocadastro de usuários por município (F017; Luiziana nº 12 e 21, Planalto nº 14 e 16).
 *
 *   GET  /api/autocadastro/abertos                 (público) municípios com o autocadastro aberto
 *   GET  /api/cadastro/:ibge/autocadastro          (público) { habilitado, limite_por_ip, periodo_dias }
 *   POST /api/cadastro/:ibge/autocadastro          (público) { email, nome }  → convite por e-mail
 *   GET  /api/cadastro/:ibge/autocadastro/config   (admin) configuração e últimos pedidos
 *   PUT  /api/cadastro/:ibge/autocadastro/config   (admin) { habilitado, perfil_id, limite_por_ip, periodo_dias }
 *
 * Nenhuma senha passa pelo SGA: o servidor cria o usuário sem senha conhecida pela API administrativa oficial do Supabase Auth
 * (POST /admin/users, com app_metadata { origem: 'autocadastro', municipio }) e manda o convite (POST /invite), cujo link leva a
 * pessoa a criar a própria senha. O app_metadata só é gravado com a chave de serviço; server/auth.js prende o acesso desse
 * usuário ao município do cadastro, e o perfil padrão do município (seg_usuario_perfis) diz o que ele pode fazer lá.
 * Limite por endereço IP (primeiro endereço de X-Forwarded-For, como na auditoria) e por município, conferido no servidor dentro
 * de uma trava do banco. A resposta é a mesma para e-mail novo e para e-mail que já tem cadastro (não revela quem é usuário).
 */
const express = require('express');
const router = express.Router();
const abertos = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const P = require('../permissoes');
const AUD = require('../auditoria');
const PJ = require('../projeto');

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;
const PADRAO = { habilitado: false, perfil_id: null, limite_por_ip: 1, periodo_dias: 30 };   // 1 a cada 30 dias: Luiziana nº 21
const GUARDA_DIAS = 400;          // pedidos mais antigos que isso são apagados (o maior período aceito é 365 dias)
const TENTATIVAS_HORA = 10;       // tentativas por IP por hora, antes de qualquer conferência (contra envio em massa)
const RESPOSTA = 'Pronto. Se este e-mail ainda não tem cadastro no SGA, chegará um convite com o link para você criar a sua senha. Confira também a caixa de spam.';

const rota = fn => async (req, res) => {
  try { await fn(req, res, P.ibgeDe(req)); }
  catch (e) {
    if (e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.extra || {}));
    if (e.code === '42P01') return res.status(503).json({ erro: 'o autocadastro ainda não foi habilitado neste ambiente' });
    console.error('[autocadastro]', e.message); res.status(500).json({ erro: 'falha no autocadastro' });
  }
};
async function config(ibge, q = db) {
  const r = (await q.query(`SELECT a.habilitado, a.perfil_id, a.limite_por_ip, a.periodo_dias, a.atualizado_por, a.atualizado_em, p.nome AS perfil
                              FROM seg_autocadastro a LEFT JOIN seg_perfis p ON p.id = a.perfil_id AND p.excluido_em IS NULL WHERE a.cod_ibge = $1`, [ibge])).rows[0];
  if (!r) return Object.assign({ definido: false, perfil: null }, PADRAO);
  return { definido: true, habilitado: !!r.habilitado && r.perfil != null, perfil_id: r.perfil == null ? null : Number(r.perfil_id), perfil: r.perfil,
           limite_por_ip: r.limite_por_ip, periodo_dias: r.periodo_dias, atualizado_por: r.atualizado_por, atualizado_em: r.atualizado_em };
}
function conferirConfig(b) {
  b = b || {};
  if (typeof b.habilitado !== 'boolean') throw P.erroHttp(400, 'informe se o autocadastro fica aberto (verdadeiro ou falso)');
  const lim = Number(b.limite_por_ip), dias = Number(b.periodo_dias);
  if (!Number.isInteger(lim) || lim < 1 || lim > 100) throw P.erroHttp(400, 'cadastros por endereço IP: um número inteiro de 1 a 100');
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw P.erroHttp(400, 'período: um número inteiro de dias, de 1 a 365');
  const pid = b.perfil_id == null || b.perfil_id === '' ? null : Number(b.perfil_id);
  if (pid != null && (!Number.isInteger(pid) || pid < 1)) throw P.erroHttp(400, 'perfil inválido');
  if (b.habilitado && pid == null) throw P.erroHttp(400, 'escolha o perfil que quem se cadastrar vai receber');
  return { habilitado: b.habilitado, perfil_id: pid, limite_por_ip: lim, periodo_dias: dias };
}
/** chamada à API administrativa do Supabase Auth, só pelo servidor */
async function auth(metodo, caminho, corpo) {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), chave = process.env.SUPABASE_SERVICE_KEY || '';
  if (!url || !chave) throw P.erroHttp(503, 'o autocadastro precisa da chave de serviço do Supabase no servidor');
  let r;
  try {
    r = await fetch(url + '/auth/v1' + caminho, { method: metodo, signal: AbortSignal.timeout(20000),
      headers: { apikey: chave, Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch (_) { return { status: 503, corpo: null }; }
  return { status: r.status, corpo: await r.json().catch(() => null) };
}
const dataBr = d => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

abertos.get('/abertos', async (req, res) => {
  const sql = nomes => `SELECT a.cod_ibge${nomes ? ', m.nome' : ''} FROM seg_autocadastro a JOIN seg_perfis p ON p.id = a.perfil_id AND p.excluido_em IS NULL
                         ${nomes ? 'LEFT JOIN municipios m ON m.cod_ibge = a.cod_ibge' : ''} WHERE a.habilitado ORDER BY a.cod_ibge`;
  try {
    let r;
    try { r = await db.query(sql(true)); } catch (e) { if (e.code !== '42P01' || !/municipios/.test(e.message)) throw e; r = await db.query(sql(false)); }
    const ativos = [];
    for (const x of r.rows) { const pj = await PJ.estado(x.cod_ibge); if (!pj || pj.status !== 'inativo') ativos.push(x); }   // projeto inativo (F006) fica de fora
    res.set('Cache-Control', 'no-store').json({ municipios: ativos.map(x => ({ cod_ibge: x.cod_ibge, nome: x.nome || null })) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ municipios: [] });
    console.error('[autocadastro]', e.message); res.status(500).json({ erro: 'falha no autocadastro' });
  }
});

router.get('/:ibge/autocadastro', rota(async (req, res, ibge) => {
  const c = await config(ibge);
  res.set('Cache-Control', 'no-store').json({ habilitado: c.habilitado, limite_por_ip: c.limite_por_ip, periodo_dias: c.periodo_dias });
}));

router.post('/:ibge/autocadastro', rota(async (req, res, ibge) => {
  require('./solicitacoes').h.limite(req, 'autocadastro', TENTATIVAS_HORA);
  const b = req.body || {}, email = String(b.email || '').trim().toLowerCase(), nome = String(b.nome || '').trim().replace(/\s+/g, ' ');
  if (!EMAIL.test(email) || email.length > 254) throw P.erroHttp(400, 'e-mail inválido');
  if (nome.length < 2 || nome.length > 120) throw P.erroHttp(400, 'informe o seu nome (2 a 120 caracteres)');
  const ip = AUD._t.ipDe(req) || 'desconhecido';
  const cli = await db.connect();
  try {
    await cli.query('BEGIN');
    await cli.query(`SELECT pg_advisory_xact_lock(hashtext('autocadastro|' || $1 || '|' || $2))`, [ibge, ip]);   // dois pedidos do mesmo IP não passam juntos
    const c = await config(ibge, cli);
    if (!c.habilitado) throw P.erroHttp(403, 'o autocadastro não está aberto neste município: peça o acesso à prefeitura');
    await cli.query(`DELETE FROM seg_autocadastro_pedidos WHERE criado_em < now() - make_interval(days => $1)`, [GUARDA_DIAS]);
    const usados = (await cli.query(`SELECT count(*)::int AS n, min(criado_em) AS primeiro FROM seg_autocadastro_pedidos
                                      WHERE cod_ibge = $1 AND ip = $2 AND resultado IN ('convidado', 'existente') AND criado_em > now() - make_interval(days => $3)`,
                                     [ibge, ip, c.periodo_dias])).rows[0];
    if (usados.n >= c.limite_por_ip) {
      const libera = new Date(new Date(usados.primeiro).getTime() + c.periodo_dias * 86400e3);
      throw Object.assign(P.erroHttp(429, 'Este endereço de internet já fez ' + usados.n + ' cadastro(s) neste município nos últimos ' + c.periodo_dias +
        ' dias (limite: ' + c.limite_por_ip + '). Um novo cadastro por este endereço será aceito a partir de ' + dataBr(libera) + '.'), { extra: { libera_em: libera.toISOString() } });
    }
    const registrar = (resultado, detalhe) => cli.query(`INSERT INTO seg_autocadastro_pedidos (cod_ibge, email, ip, resultado, detalhe) VALUES ($1, $2, $3, $4, $5)`,
                                                        [ibge, email, ip, resultado, detalhe ? String(detalhe).slice(0, 300) : null]);
    // 1) usuário sem senha conhecida, com a origem gravada pelo servidor; 422 = o e-mail já tem cadastro
    const criar = await auth('POST', '/admin/users', { email, email_confirm: false, user_metadata: { nome }, app_metadata: { origem: 'autocadastro', municipio: ibge } });
    if (criar.status !== 200 && criar.status !== 422) {
      await registrar('falha', 'criar usuário: ' + criar.status); await cli.query('COMMIT');
      throw P.erroHttp(502, 'não foi possível fazer o cadastro agora; tente mais tarde');
    }
    // 2) convite (também reenvia a quem ainda não confirmou); 422 = já confirmado: mesma resposta, sem convite
    const conv = await auth('POST', '/invite?redirect_to=' + encodeURIComponent((process.env.SGA_FRONT_URL || 'https://cidades-acolhedoras.vercel.app').replace(/\/$/, '') + '/login.html'), { email });
    if (conv.status === 422 || (criar.status === 422 && conv.status === 200 && !((conv.corpo || {}).app_metadata || {}).origem)) {
      await registrar('existente', conv.status === 422 ? 'já confirmado' : 'convite reenviado a cadastro feito pela prefeitura'); await cli.query('COMMIT');
      return res.json({ ok: true, mensagem: RESPOSTA });
    }
    if (conv.status === 429) {
      await registrar('falha', 'limite de e-mails do Supabase'); await cli.query('COMMIT');
      throw P.erroHttp(429, 'o limite de e-mails por hora do sistema foi atingido: tente de novo mais tarde');
    }
    if (conv.status !== 200) {
      await registrar('falha', 'convite: ' + conv.status); await cli.query('COMMIT');
      throw P.erroHttp(502, 'não foi possível enviar o convite agora; tente mais tarde');
    }
    // 3) perfil padrão do município, se o e-mail ainda não tem perfil aqui (só para o usuário criado pelo autocadastro deste município)
    const am = (conv.corpo || {}).app_metadata || {};
    if (am.origem === 'autocadastro' && parseInt(am.municipio, 10) === ibge)
      await cli.query(`INSERT INTO seg_usuario_perfis (cod_ibge, usuario_email, perfil_id, concedido_por)
                       SELECT $1, $2, $3, 'autocadastro' WHERE NOT EXISTS (SELECT 1 FROM seg_usuario_perfis WHERE cod_ibge = $1 AND lower(usuario_email) = $2 AND revogado_em IS NULL)`,
                      [ibge, email, c.perfil_id]);
    await registrar(criar.status === 422 ? 'existente' : 'convidado', criar.status === 422 ? 'convite reenviado' : null);
    await cli.query('COMMIT');
    res.json({ ok: true, mensagem: RESPOSTA });
  } catch (e) { await cli.query('ROLLBACK').catch(() => {}); throw e; }
  finally { cli.release(); }
}));

router.get('/:ibge/autocadastro/config', exigirAdmin, rota(async (req, res, ibge) => {
  const c = await config(ibge);
  const ped = (await db.query(`SELECT email, ip, resultado, detalhe, criado_em FROM seg_autocadastro_pedidos WHERE cod_ibge = $1 ORDER BY id DESC LIMIT 50`, [ibge])).rows;
  res.set('Cache-Control', 'no-store').json(Object.assign(c, { padrao: PADRAO, pedidos: ped,
    aviso_email: 'Sem servidor de e-mail próprio (SMTP), o Supabase envia no máximo 2 e-mails por hora, somando convites e recuperação de senha: com o autocadastro aberto, esse limite é dividido com o público.' }));
}));
router.put('/:ibge/autocadastro/config', exigirAdmin, rota(async (req, res, ibge) => {
  const c = conferirConfig(req.body);
  if (c.perfil_id != null) {
    const p = (await db.query(`SELECT id FROM seg_perfis WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, c.perfil_id])).rows[0];
    if (!p) throw P.erroHttp(404, 'perfil não encontrado neste município');
  }
  await db.query(`INSERT INTO seg_autocadastro (cod_ibge, habilitado, perfil_id, limite_por_ip, periodo_dias, atualizado_por, atualizado_em) VALUES ($1, $2, $3, $4, $5, $6, now())
                  ON CONFLICT (cod_ibge) DO UPDATE SET habilitado = $2, perfil_id = $3, limite_por_ip = $4, periodo_dias = $5, atualizado_por = $6, atualizado_em = now()`,
    [ibge, c.habilitado, c.perfil_id, c.limite_por_ip, c.periodo_dias, String(req.usuario.email || '').toLowerCase()]);
  res.json(Object.assign({ ok: true }, await config(ibge)));
}));

module.exports = router;
module.exports.abertos = abertos;
module.exports._t = { conferirConfig, PADRAO, RESPOSTA };

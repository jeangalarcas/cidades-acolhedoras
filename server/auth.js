/**
 * SGA — Autenticação da API.
 *
 * O painel faz login no Supabase Auth e envia o token em
 *   Authorization: Bearer <access_token>
 * Aqui o token é validado perguntando ao próprio Supabase (GET /auth/v1/user):
 * funciona com chave simétrica ou assimétrica e não exige guardar segredo novo.
 *
 * Perfil admin: app_metadata.role === 'admin' no cadastro do usuário.
 * app_metadata só é alterável pelo servidor/SQL (user_metadata o próprio usuário edita,
 * por isso NÃO é usado). Ver docs/migracoes/2026-12-07_acessos_log.sql.
 *
 * Variáveis: SUPABASE_URL e SUPABASE_ANON_KEY (ou SUPABASE_SERVICE_KEY, já usada
 * no envio de fotos dos relatos).
 */
const TTL_MS = 60 * 1000;          // validade do cache de validação
const MAX_CACHE = 500;
const _cache = new Map();          // token -> { usuario, ate }

function config() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const chave = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY || '';
  return url && chave ? { url, chave } : null;
}

function tokenDe(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (m && m[1].trim().startsWith('sgaloc_')) return null;   // chave de integração da REDESIM (routes/locacional.js): não é sessão e nunca vai ao Supabase Auth
  return m ? m[1].trim() : null;
}

/** Devolve { id, email, admin } ou null (token inválido). Lança erro se não deu para conferir. */
async function usuarioDoToken(token) {
  if (!token) return null;
  const agora = Date.now();
  const c = _cache.get(token);
  if (c && c.ate > agora) return c.usuario;

  const cfg = config();
  if (!cfg) { const e = new Error('autenticação não configurada no servidor'); e.status = 503; throw e; }

  let r;
  try {
    r = await fetch(cfg.url + '/auth/v1/user', {
      headers: { apikey: cfg.chave, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000),
    });
  } catch (_) {
    const e = new Error('serviço de autenticação indisponível'); e.status = 503; throw e;
  }
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) { const e = new Error('serviço de autenticação indisponível'); e.status = 503; throw e; }

  const u = await r.json().catch(() => null);
  if (!u || !u.id) return null;
  if (u.banned_until && Date.parse(u.banned_until) > agora) return null;   // usuário inativado pelo administrador (F022): token ainda válido não serve mais
  const usuario = {
    id: u.id,
    email: u.email || '',
    admin: !!(u.app_metadata && u.app_metadata.role === 'admin'),
  };
  // autocadastro (F017): app_metadata só é gravado pelo servidor (chave de serviço); o acesso fica preso ao município do cadastro
  if (!usuario.admin && u.app_metadata && u.app_metadata.origem === 'autocadastro') {
    usuario.autocadastro = true;
    const m = parseInt(u.app_metadata.municipio, 10); usuario.municipio = m > 0 ? m : null;
  }
  // conta de cidadão do aplicativo (F147): também marcada só pelo servidor; não é usuário do painel e só entra nas rotas /api/app
  if (!usuario.admin && u.app_metadata && u.app_metadata.origem === 'cidadao') {
    usuario.cidadao = true;
    const m = parseInt(u.app_metadata.municipio, 10); usuario.municipio = m > 0 ? m : null;
  }
  if (_cache.size >= MAX_CACHE) _cache.delete(_cache.keys().next().value);
  _cache.set(token, { usuario, ate: agora + TTL_MS });
  return usuario;
}

/** Usuário da requisição ou null; nunca lança (uso em rotas que aceitam outro meio de acesso). */
async function usuarioDaRequisicao(req) {
  try { return await usuarioDoToken(tokenDe(req)); } catch (_) { return null; }
}

/** Usuário do autocadastro: só rotas do município em que se cadastrou (parâmetro :ibge) e o registro de acessos do painel. */
const ROTAS_SEM_MUNICIPIO_AUTOCADASTRO = ['/api/acessos', '/api/aparencia', '/api/estilos', '/api/app'];   // aparência e estilos do mapa são só do próprio usuário (F007, F008); /api/app/conta diz ao aplicativo que a sessão não é de conta de cidadão (F147)
function autocadastroPode(req, u) {
  const ibge = req.params && req.params.ibge;
  if (ibge !== undefined) return /^\d{7}$/.test(String(ibge)) && u.municipio != null && parseInt(ibge, 10) === u.municipio;
  return ROTAS_SEM_MUNICIPIO_AUTOCADASTRO.includes(req.baseUrl);
}

/** Conta de cidadão do aplicativo (F147): só as rotas /api/app e, nas que têm município, só o da conta. */
function cidadaoPode(req, u) {
  if (req.baseUrl !== '/api/app') return false;
  const ibge = req.params && req.params.ibge;
  return ibge === undefined || (/^\d{7}$/.test(String(ibge)) && u.municipio != null && parseInt(ibge, 10) === u.municipio);
}
/** usuário do painel (servidor da prefeitura): nem autocadastro, nem conta de cidadão */
const ehServidor = u => !!u && !u.autocadastro && !u.cidadao;

/** Projeto do município da rota (F006, server/projeto.js): inativo → só o administrador; restrito → só quem tem perfil no município. */
async function recusaDoProjeto(req, u) {
  const ibge = req.params && req.params.ibge;
  if (u.admin || ibge === undefined || !/^\d{7}$/.test(String(ibge))) return null;
  return require('./projeto').recusaDoProjeto(u, parseInt(ibge, 10));
}

/** login (e, com `projeto`, a regra do projeto do município da rota) */
function entrar(projeto) {
  return async (req, res, next) => {
    try {
      const u = await usuarioDoToken(tokenDe(req));
      if (!u) return res.status(401).json({ erro: 'login necessário' });
      if (u.autocadastro && !autocadastroPode(req, u)) return res.status(403).json({ erro: 'o seu cadastro vale só no município em que foi feito' });
      if (u.cidadao && !cidadaoPode(req, u)) return res.status(403).json({ erro: 'esta é uma conta de cidadão do aplicativo: ela não dá acesso ao painel nem a outro município', cidadao: true });
      const recusa = projeto ? await recusaDoProjeto(req, u) : null;
      if (recusa) return res.status(403).json({ erro: recusa, projeto: true });
      req.usuario = u;
      next();
    } catch (e) {
      res.status(e.status || 500).json({ erro: e.status ? e.message : 'falha na autenticação' });
    }
  };
}
const exigirLogin = entrar(true);
const _loginSemProjeto = entrar(false);
/** rotas da conta do aplicativo (/api/app): login sem a regra de projeto restrito, que é dos usuários do painel (o projeto inativo fecha o aplicativo em server/projeto.js) */
const exigirConta = _loginSemProjeto;

/** administrador: conferido antes de qualquer leitura do banco (o projeto não restringe o administrador) */
function exigirAdmin(req, res, next) {
  _loginSemProjeto(req, res, () => {
    if (!req.usuario.admin) return res.status(403).json({ erro: 'acesso restrito ao perfil admin' });
    next();
  });
}

/** esquece as validações em cache de um usuário (inativado, perfil mudado): a próxima requisição dele confere de novo */
function limparCacheDoUsuario(id) { for (const [t, c] of _cache) if (c.usuario && c.usuario.id === id) _cache.delete(t); }

module.exports = { exigirLogin, exigirAdmin, exigirConta, ehServidor, usuarioDaRequisicao, usuarioDoToken, tokenDe, limparCacheDoUsuario, _cache, _autocadastroPode: autocadastroPode, _cidadaoPode: cidadaoPode };

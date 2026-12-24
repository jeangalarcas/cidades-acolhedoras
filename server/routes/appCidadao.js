/**
 * SGA — Aplicativo do cidadão: conta, perfil e camadas (F147; Planalto nº 139 a 142 e 151; Nova Prata NP35 a NP37).
 * Regras em server/appCidadao.js. Montado em /api/app.
 *
 * Públicas:
 *   GET  /abertos                              municípios com a criação de conta aberta
 *   GET  /:ibge/situacao                       { conta_aberta, tem_camadas }
 *   POST /:ibge/conta                          { nome, email, consentimento } → convite por e-mail para a pessoa criar a senha
 * Conta (login; o cidadão só entra nestas rotas — server/auth.js):
 *   GET  /conta                                tipo da conta e, para o cidadão, o perfil
 *   PUT  /conta                                { nome, nascimento, celular }   (e-mail e senha: direto no Supabase Auth, pelo aplicativo)
 *   GET  /minhas                               pedidos de serviço ligados à conta
 *   POST /:ibge/solicitacao/:codigo/vincular   liga à conta um pedido deste aparelho (com a chave em X-Chave-Acesso)
 * Camadas (cidadão do município, ou usuário do painel com a permissão de pesquisa):
 *   GET  /:ibge/camadas                        camadas escolhidas pelo administrador (a camada base vai com o seu base_id, que não muda quando a
 *                                              lista é gravada de novo: o aplicativo conta por ele o fundo do mapa guardado no aparelho — F145)
 *   GET  /:ibge/camada/:id/feicoes?bbox=       feições da área, só com os campos abertos ao público
 * Configuração (permissão "configuração" do perfil, ou administrador):
 *   GET  /:ibge/config    PUT /:ibge/config    PUT /:ibge/config/camadas
 *
 * Nenhuma senha passa pelo SGA: o servidor cria o usuário sem senha conhecida pela API administrativa oficial do Supabase Auth
 * (POST /admin/users, com app_metadata { origem: 'cidadao', municipio }) e manda o convite (POST /invite); o link leva a pessoa a
 * criar a própria senha. A resposta é a mesma para e-mail novo e para e-mail que já tem cadastro (não revela quem é usuário).
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirConta } = require('../auth');
const PERM = require('../permissoes');
const PUB = require('../publicoCadastro');
const AUD = require('../auditoria');
const A = require('../appCidadao');

const GUARDA_DIAS = 400, TENTATIVAS_HORA = 10;
const RESPOSTA = 'Pronto. Se este e-mail ainda não tem cadastro, chegará um convite com o link para você criar a sua senha. Confira também a caixa de spam.';
const AVISO_EMAIL = 'Sem servidor de e-mail próprio (SMTP), o Supabase envia no máximo 2 e-mails por hora, somando convites e recuperação de senha: com a conta do aplicativo aberta, esse limite é dividido com o público.';
const FRONT = () => (process.env.SGA_FRONT_URL || 'https://cidades-acolhedoras.vercel.app').replace(/\/$/, '');
const erroHttp = A.erroHttp;
const ibgeDe = req => { const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido'); return parseInt(s, 10); };
const limite = (req, tipo, n) => require('./solicitacoes').h.limite(req, 'app-' + tipo, n);
const dataBr = d => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

const rota = (fn, semIbge) => async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); await fn(req, res, semIbge ? null : ibgeDe(req)); }
  catch (e) {
    if (e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.extra || {}));
    if (e.code === '42P01' && /"(cid_|app_camadas)/.test(e.message || '')) return res.status(503).json({ erro: 'a conta e as camadas do aplicativo ainda não foram habilitadas neste ambiente', habilitado: false });
    console.error('[app-cidadao]', e.message); res.status(500).json({ erro: 'falha no aplicativo do cidadão' });
  }
};
/** só a conta de cidadão passa (o usuário do painel usa a área do servidor do aplicativo) */
const soCidadao = (req, res, next) => (req.usuario && req.usuario.cidadao ? next() : res.status(403).json({ erro: 'esta área é da conta de cidadão do aplicativo' }));

async function config(ibge, q = db) {
  const r = (await q.query(`SELECT conta_aberta, limite_por_ip, periodo_dias, atualizado_por, atualizado_em FROM cid_config WHERE cod_ibge = $1`, [ibge])).rows[0];
  return r ? Object.assign({ definido: true }, r) : Object.assign({ definido: false }, A.PADRAO);
}
/** camadas base do município que o aplicativo sabe desenhar (blocos e WMS, ativas) */
async function basesDoMunicipio(ibge) {
  try {
    return (await db.query(`SELECT id, nome, tipo, url, wms_camadas, wms_formato, wms_versao, transparente, oeste, sul, leste, norte, zoom_min, zoom_max, zoom_nativo_max, opacidade, atribuicao
                              FROM mapa_camadas_base WHERE cod_ibge = $1 AND ativo AND tipo = ANY($2) ORDER BY ordem, id`, [ibge, A.TIPOS_BASE])).rows.map(b => Object.assign(b, { id: Number(b.id) }));
  } catch (e) { if (e.code === '42P01') return []; throw e; }
}
/** camadas do aplicativo no município, na ordem; a camada base que saiu do cadastro (ou foi desativada) fica de fora */
async function camadasDoApp(ibge) {
  const l = (await db.query(`SELECT id, tipo, camada, base_id, nome, ligada FROM app_camadas WHERE cod_ibge = $1 ORDER BY ordem, id`, [ibge])).rows;
  const bases = l.some(c => c.tipo === 'base') ? new Map((await basesDoMunicipio(ibge)).map(b => [b.id, b])) : new Map();
  return l.map(c => Object.assign(c, { id: Number(c.id), base_id: c.base_id == null ? null : Number(c.base_id), base: c.tipo === 'base' ? bases.get(Number(c.base_id)) || null : null }))
          .filter(c => c.tipo === 'cadastro' ? !!A.CAMADAS[c.camada] : !!c.base);
}
const caixas = new Map();      // área ocupada pelos lotes do município, para o mapa do aplicativo abrir no lugar (10 minutos)
async function caixa(ibge) {
  const c = caixas.get(ibge); if (c && c.ate > Date.now()) return c.v;
  let v = null;
  try {
    const r = (await db.query(`SELECT extensions.ST_XMin(e) AS w, extensions.ST_YMin(e) AS s, extensions.ST_XMax(e) AS l, extensions.ST_YMax(e) AS n
                                 FROM (SELECT extensions.ST_Extent(geom) AS e FROM cad_lotes WHERE cod_ibge = $1) x`, [ibge])).rows[0];
    if (r && r.w != null) v = [Number(r.w), Number(r.s), Number(r.l), Number(r.n)];
  } catch (e) { if (e.code !== '42P01') throw e; }
  caixas.set(ibge, { v, ate: Date.now() + 600e3 }); return v;
}
/** quem vê as camadas do aplicativo: o cidadão do município (server/auth.js já prende a conta ao município dela) e quem pesquisa o cadastro pelo painel */
async function podeVerCamadas(req, ibge) {
  const u = req.usuario;
  if (u.cidadao) return u.municipio === ibge;
  return u.admin || (await PERM.acessoDe(u, ibge)).recursos.includes('pesquisa');
}
/** chamada à API administrativa do Supabase Auth, só pelo servidor */
async function auth(metodo, caminho, corpo) {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), chave = process.env.SUPABASE_SERVICE_KEY || '';
  if (!url || !chave) throw erroHttp(503, 'a criação de conta precisa da chave de serviço do Supabase no servidor');
  let r;
  try {
    r = await fetch(url + '/auth/v1' + caminho, { method: metodo, signal: AbortSignal.timeout(20000),
      headers: { apikey: chave, Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch (_) { return { status: 503, corpo: null }; }
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

/* ── públicas ─────────────────────────────────────────────────────────── */
router.get('/abertos', async (req, res) => {
  const sql = nomes => `SELECT c.cod_ibge${nomes ? ', m.nome' : ''} FROM cid_config c ${nomes ? 'LEFT JOIN municipios m ON m.cod_ibge = c.cod_ibge' : ''} WHERE c.conta_aberta ORDER BY c.cod_ibge`;
  try {
    let r;
    try { r = await db.query(sql(true)); } catch (e) { if (e.code !== '42P01' || !/municipios/.test(e.message)) throw e; r = await db.query(sql(false)); }
    const ativos = [];
    for (const x of r.rows) { const pj = await require('../projeto').estado(x.cod_ibge); if (!pj || pj.status !== 'inativo') ativos.push(x); }   // projeto inativo (F006) fica de fora
    res.set('Cache-Control', 'no-store').json({ municipios: ativos.map(x => ({ cod_ibge: x.cod_ibge, nome: x.nome || null })) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ municipios: [] });
    console.error('[app-cidadao]', e.message); res.status(500).json({ erro: 'falha no aplicativo do cidadão' });
  }
});
router.get('/:ibge/situacao', rota(async (req, res, ibge) => {
  const c = await config(ibge), n = (await db.query(`SELECT count(*)::int AS n FROM app_camadas WHERE cod_ibge = $1`, [ibge])).rows[0].n;
  res.json({ conta_aberta: !!c.conta_aberta, tem_camadas: n > 0 });
}));
router.post('/:ibge/conta', rota(async (req, res, ibge) => {
  limite(req, 'conta', TENTATIVAS_HORA);
  const { email, nome } = A.conferirConta(req.body);
  const ip = AUD._t.ipDe(req) || 'desconhecido';
  const cli = await db.connect();
  try {
    await cli.query('BEGIN');
    await cli.query(`SELECT pg_advisory_xact_lock(hashtext('app-conta|' || $1 || '|' || $2))`, [ibge, ip]);   // dois pedidos do mesmo IP não passam juntos
    const c = await config(ibge, cli);
    if (!c.conta_aberta) throw erroHttp(403, 'a criação de conta pelo aplicativo não está aberta neste município');
    await cli.query(`DELETE FROM cid_pedidos WHERE criado_em < now() - make_interval(days => $1)`, [GUARDA_DIAS]);
    const usados = (await cli.query(`SELECT count(*)::int AS n, min(criado_em) AS primeiro FROM cid_pedidos
                                      WHERE cod_ibge = $1 AND ip = $2 AND resultado IN ('convidado', 'existente') AND criado_em > now() - make_interval(days => $3)`, [ibge, ip, c.periodo_dias])).rows[0];
    if (usados.n >= c.limite_por_ip) {
      const libera = new Date(new Date(usados.primeiro).getTime() + c.periodo_dias * 86400e3);
      throw Object.assign(erroHttp(429, 'Este endereço de internet já pediu ' + usados.n + ' conta(s) neste município nos últimos ' + c.periodo_dias +
        ' dias (limite: ' + c.limite_por_ip + '). Um novo pedido por este endereço será aceito a partir de ' + dataBr(libera) + '.'), { extra: { libera_em: libera.toISOString() } });
    }
    const registrar = (resultado, detalhe) => cli.query(`INSERT INTO cid_pedidos (cod_ibge, email, ip, resultado, detalhe) VALUES ($1, $2, $3, $4, $5)`, [ibge, email, ip, resultado, detalhe ? String(detalhe).slice(0, 300) : null]);
    // 1) usuário sem senha conhecida, marcado como conta de cidadão pelo servidor; 422 = o e-mail já tem cadastro
    const criar = await auth('POST', '/admin/users', { email, email_confirm: false, user_metadata: { nome }, app_metadata: { origem: 'cidadao', municipio: ibge } });
    if (criar.status !== 200 && criar.status !== 422) {
      await registrar('falha', 'criar usuário: ' + criar.status); await cli.query('COMMIT');
      throw erroHttp(502, 'não foi possível criar a conta agora; tente mais tarde');
    }
    // 2) convite (também reenvia a quem ainda não confirmou); 422 = já confirmado: mesma resposta, sem convite
    const conv = await auth('POST', '/invite?redirect_to=' + encodeURIComponent(FRONT() + '/login.html?volta=conta'), { email });
    if (conv.status === 422) { await registrar('existente', 'já confirmado'); await cli.query('COMMIT'); return res.json({ ok: true, mensagem: RESPOSTA }); }
    if (conv.status === 429) { await registrar('falha', 'limite de e-mails do Supabase'); await cli.query('COMMIT'); throw erroHttp(429, 'o limite de e-mails por hora do sistema foi atingido: tente de novo mais tarde'); }
    if (conv.status !== 200) { await registrar('falha', 'convite: ' + conv.status); await cli.query('COMMIT'); throw erroHttp(502, 'não foi possível enviar o convite agora; tente mais tarde'); }
    // 3) perfil com o nome informado, só para a conta de cidadão deste município (e-mail de usuário do painel não vira conta de cidadão)
    const u = conv.corpo || {}, am = u.app_metadata || {}, daqui = am.origem === 'cidadao' && parseInt(am.municipio, 10) === ibge && u.id;
    if (daqui) await cli.query(`INSERT INTO cid_perfis (usuario_id, cod_ibge, nome) VALUES ($1, $2, $3) ON CONFLICT (usuario_id) DO NOTHING`, [String(u.id), ibge, nome]);
    await registrar(criar.status === 422 || !daqui ? 'existente' : 'convidado', criar.status === 422 ? (daqui ? 'convite reenviado' : 'e-mail de outro tipo de cadastro') : null);
    await cli.query('COMMIT');
    res.json({ ok: true, mensagem: RESPOSTA });
  } catch (e) { await cli.query('ROLLBACK').catch(() => {}); throw e; }
  finally { cli.release(); }
}));

/* ── conta ────────────────────────────────────────────────────────────── */
async function perfilDe(u) {
  const p = (await db.query(`SELECT nome, to_char(nascimento, 'YYYY-MM-DD') AS nascimento, celular, atualizado_em FROM cid_perfis WHERE usuario_id = $1`, [String(u.id)])).rows[0] || null;
  let nome = null;
  if (u.municipio) { try { const m = (await db.query(`SELECT nome FROM municipios WHERE cod_ibge = $1`, [u.municipio])).rows[0]; nome = m ? m.nome : null; } catch (e) { if (e.code !== '42P01') throw e; } }
  let senhaMin = 8;
  try { const s = (await db.query(`SELECT senha_min FROM seg_politica WHERE id = 1`)).rows[0]; if (s && s.senha_min) senhaMin = s.senha_min; } catch (e) { if (e.code !== '42P01' && e.code !== '42703') throw e; }
  return { tipo: 'cidadao', email: u.email, cod_ibge: u.municipio, municipio: nome, perfil: p, senha_min: senhaMin };
}
router.get('/conta', exigirConta, rota(async (req, res) => {
  const u = req.usuario;
  if (!u.cidadao) return res.json({ tipo: 'servidor', email: u.email });
  res.json(await perfilDe(u));
}, true));
router.put('/conta', exigirConta, soCidadao, rota(async (req, res) => {
  const u = req.usuario, p = A.conferirPerfil(req.body);
  if (!u.municipio) throw erroHttp(409, 'esta conta não está ligada a um município: peça o acesso à prefeitura');
  await db.query(`INSERT INTO cid_perfis (usuario_id, cod_ibge, nome, nascimento, celular) VALUES ($1, $2, $3, $4, $5)
                  ON CONFLICT (usuario_id) DO UPDATE SET nome = $3, nascimento = $4, celular = $5, atualizado_em = now()`, [String(u.id), u.municipio, p.nome, p.nascimento, p.celular]);
  res.json(Object.assign({ ok: true }, await perfilDe(u)));
}, true));
router.get('/minhas', exigirConta, soCidadao, rota(async (req, res) => {
  const S = require('../solicitacao');
  const { rows } = await db.query(`SELECT c.solicitacao_id, s.cod_ibge, s.aberta_em, f.nome AS servico FROM cid_solicitacoes c JOIN proc_solicitacoes s ON s.id = c.solicitacao_id
                                     LEFT JOIN proc_fluxos f ON f.id = s.fluxo_id WHERE c.usuario_id = $1 ORDER BY c.vinculada_em DESC, c.solicitacao_id DESC LIMIT ${A.MAX_VINCULOS}`, [String(req.usuario.id)]);
  res.json({ itens: rows.map(r => ({ ibge: r.cod_ibge, codigo: S.codigo(r.aberta_em, Number(r.solicitacao_id)), servico: r.servico || 'Solicitação' })) });
}, true));
router.post('/:ibge/solicitacao/:codigo/vincular', exigirConta, soCidadao, rota(async (req, res, ibge) => {
  const { sol } = await require('./solicitacoes').h.acessoPublico(req, ibge, { soChave: true });     // só com a chave do pedido
  const n = (await db.query(`SELECT count(*)::int AS n FROM cid_solicitacoes WHERE usuario_id = $1`, [String(req.usuario.id)])).rows[0].n;
  if (n >= A.MAX_VINCULOS) throw erroHttp(409, 'a conta já tem ' + A.MAX_VINCULOS + ' pedidos ligados');
  const r = await db.query(`INSERT INTO cid_solicitacoes (usuario_id, solicitacao_id, cod_ibge) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [String(req.usuario.id), sol.id, ibge]);
  res.status(r.rowCount ? 201 : 200).json({ ok: true, novo: r.rowCount > 0 });
}));

/* ── camadas ──────────────────────────────────────────────────────────── */
router.get('/:ibge/camadas', exigirConta, rota(async (req, res, ibge) => {
  if (!(await podeVerCamadas(req, ibge))) throw erroHttp(403, 'as camadas do aplicativo são para as contas deste município');
  const l = await camadasDoApp(ibge), out = [];
  for (const c of l) {
    if (c.tipo === 'base') { out.push({ id: c.id, tipo: 'base', base_id: c.base_id, nome: c.nome, ligada: c.ligada, base: A.baseParaApp(c.base) }); continue; }
    const def = A.CAMADAS[c.camada], campos = A.camposDa(c.camada, def.publica ? await PUB.publicos(ibge, c.camada) : null);
    out.push({ id: c.id, tipo: 'cadastro', camada: c.camada, nome: c.nome, ligada: c.ligada, zoom_min: def.zoom_min, linha: !!def.linha, campos: campos.map(k => ({ campo: k, rotulo: A.ROTULO_CAMPO[k] || k })) });
  }
  res.json({ camadas: out, caixa: out.length ? await caixa(ibge) : null });
}));
router.get('/:ibge/camada/:id/feicoes', exigirConta, rota(async (req, res, ibge) => {
  if (!(await podeVerCamadas(req, ibge))) throw erroHttp(403, 'as camadas do aplicativo são para as contas deste município');
  const id = /^[1-9]\d{0,14}$/.test(String(req.params.id)) ? Number(req.params.id) : null;
  const c = id ? (await db.query(`SELECT camada FROM app_camadas WHERE cod_ibge = $1 AND id = $2 AND tipo = 'cadastro'`, [ibge, id])).rows[0] : null;
  const def = c && A.CAMADAS[c.camada];
  if (!def) throw erroHttp(404, 'camada não encontrada no aplicativo deste município');
  const b = A.conferirArea(req.query.bbox, def);
  limite(req, 'feicoes', 1200);
  const campos = A.camposDa(c.camada, def.publica ? await PUB.publicos(ibge, c.camada) : null);
  let rows;
  try {
    rows = (await db.query(`SELECT id${campos.map(k => ', ' + k).join('')}, extensions.ST_AsGeoJSON(geom, 7)::json AS g FROM ${def.tabela}
                             WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674) ORDER BY id LIMIT ${def.limite + 1}`, [ibge, ...b])).rows;
  } catch (e) { if (e.code === '42P01') return res.json({ type: 'FeatureCollection', features: [] }); throw e; }     // a camada ainda não existe neste ambiente
  if (rows.length > def.limite) return res.json({ type: 'FeatureCollection', features: [], excesso: true });
  res.json({ type: 'FeatureCollection', features: rows.map(r => {
    const p = { id: Number(r.id) }; campos.forEach(k => { if (r[k] != null && r[k] !== '') p[k] = r[k]; });
    return { type: 'Feature', id: Number(r.id), properties: p, geometry: r.g };
  }) });
}));

/* ── configuração ─────────────────────────────────────────────────────── */
router.get('/:ibge/config', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const c = await config(ibge), bases = await basesDoMunicipio(ibge), l = await camadasDoApp(ibge);
  const ped = (await db.query(`SELECT email, ip, resultado, detalhe, criado_em FROM cid_pedidos WHERE cod_ibge = $1 ORDER BY id DESC LIMIT 50`, [ibge])).rows;
  const contas = (await db.query(`SELECT count(*)::int AS n FROM cid_perfis WHERE cod_ibge = $1`, [ibge])).rows[0].n;
  const opc = [];
  for (const k of Object.keys(A.CAMADAS)) {
    const def = A.CAMADAS[k], campos = A.camposDa(k, def.publica ? await PUB.publicos(ibge, k) : null);
    opc.push({ camada: k, rotulo: def.rotulo, zoom_min: def.zoom_min, segue_publico: !!def.publica, campos: campos.map(x => A.ROTULO_CAMPO[x] || x) });
  }
  res.json(Object.assign({}, c, { padrao: A.PADRAO, contas, pedidos: ped, aviso_email: AVISO_EMAIL, max_camadas: A.MAX_CAMADAS,
    camadas: l.map(x => ({ id: x.id, tipo: x.tipo, camada: x.camada, base_id: x.base_id, nome: x.nome, ligada: x.ligada })),
    opcoes: { cadastro: opc, base: bases.map(b => ({ id: b.id, nome: b.nome, tipo: b.tipo })) } }));
}));
router.put('/:ibge/config', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const c = A.conferirConfig(req.body);
  await db.query(`INSERT INTO cid_config (cod_ibge, conta_aberta, limite_por_ip, periodo_dias, atualizado_por, atualizado_em) VALUES ($1, $2, $3, $4, $5, now())
                  ON CONFLICT (cod_ibge) DO UPDATE SET conta_aberta = $2, limite_por_ip = $3, periodo_dias = $4, atualizado_por = $5, atualizado_em = now()`,
    [ibge, c.conta_aberta, c.limite_por_ip, c.periodo_dias, String(req.usuario.email || '').toLowerCase()]);
  res.json(Object.assign({ ok: true }, await config(ibge)));
}));
router.put('/:ibge/config/camadas', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const lista = A.conferirCamadas((req.body || {}).camadas, await basesDoMunicipio(ibge)), por = String(req.usuario.email || '').toLowerCase();
  const cli = await db.connect();
  try {
    await cli.query('BEGIN');
    await cli.query(`SELECT pg_advisory_xact_lock(hashtext('app-camadas|' || $1))`, [ibge]);
    await cli.query(`DELETE FROM app_camadas WHERE cod_ibge = $1`, [ibge]);
    for (const c of lista)
      await cli.query(`INSERT INTO app_camadas (cod_ibge, ordem, tipo, camada, base_id, nome, ligada, criado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [ibge, c.ordem, c.tipo, c.camada, c.base_id, c.nome, c.ligada, por]);
    await cli.query('COMMIT');
  } catch (e) { await cli.query('ROLLBACK').catch(() => {}); throw e; }
  finally { cli.release(); }
  res.json({ ok: true, camadas: (await camadasDoApp(ibge)).map(x => ({ id: x.id, tipo: x.tipo, camada: x.camada, base_id: x.base_id, nome: x.nome, ligada: x.ligada })) });
}));

module.exports = router;
module.exports._t = { RESPOSTA, AVISO_EMAIL };

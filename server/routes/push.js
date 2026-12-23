/**
 * SGA — Avisos oficiais no celular (Web Push).
 *
 *   GET  /api/push/chave-publica             chave pública para o aparelho se inscrever
 *   POST /api/push/inscrever  { inscricao, cod_ibge }   aberto (o cidadão não tem login); limitado por IP
 *   POST /api/push/cancelar   { endpoint }
 *   GET  /api/push/resumo                    usuário logado — números reais para "Canais de Emissão"
 *   POST /api/push/avaliar?chave=…[&simular=1]  robô (mesma chave dos demais robôs)
 *
 * O aparelho informa só o MUNICÍPIO escolhido; a coordenada não chega ao servidor.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const push = require('../push');
const { avaliar } = require('../pushAvaliar');
const { exigirLogin, usuarioDaRequisicao, ehServidor } = require('../auth');

const LIMITE_POR_HORA = 10;
const _porIp = new Map();                    // ip -> [timestamps]
function limitado(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const agora = Date.now();
  const lista = (_porIp.get(ip) || []).filter(t => agora - t < 3600 * 1000);
  if (lista.length >= LIMITE_POR_HORA) { _porIp.set(ip, lista); return true; }
  lista.push(agora);
  if (_porIp.size > 5000) _porIp.clear();
  _porIp.set(ip, lista);
  return false;
}

router.get('/chave-publica', async (req, res) => {
  try { res.json({ chave: (await push.vapid()).publica }); }
  catch (e) { console.error('[push] chave:', e.message); res.status(503).json({ erro: 'avisos indisponíveis no momento' }); }
});

router.post('/inscrever', async (req, res) => {
  try {
    if (limitado(req)) return res.status(429).json({ erro: 'muitas tentativas; tente mais tarde' });
    const b = req.body || {};
    const i = b.inscricao || {};
    const chaves = i.keys || {};
    if (!push.endpointValido(i.endpoint) || typeof chaves.p256dh !== 'string' || typeof chaves.auth !== 'string' ||
        chaves.p256dh.length > 200 || chaves.auth.length > 100)
      return res.status(400).json({ erro: 'inscrição inválida' });
    const cod = parseInt(b.cod_ibge, 10);
    if (!cod) return res.status(400).json({ erro: 'município obrigatório' });
    const m = await db.query(`SELECT nome FROM municipios WHERE cod_ibge = $1`, [cod]);
    if (!m.rows.length) return res.status(400).json({ erro: 'município desconhecido' });

    const usuario = await usuarioDaRequisicao(req);          // gestor = quem está logado no painel
    const publico = ehServidor(usuario) ? 'gestor' : 'cidadao';   // autocadastro (F017) e conta de cidadão do aplicativo (F147) não recebem avisos de gestor
    await db.query(
      `INSERT INTO sga_privado.push_inscricoes (endpoint, p256dh, auth, cod_ibge, municipio_nome, publico)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
         cod_ibge = EXCLUDED.cod_ibge, municipio_nome = EXCLUDED.municipio_nome,
         publico = EXCLUDED.publico, atualizado_em = now(), falhas = 0`,
      [i.endpoint, chaves.p256dh, chaves.auth, cod, m.rows[0].nome, publico]);

    // confirmação imediata: prova de ponta a ponta para quem acabou de ativar
    const r = await push.enviar({ endpoint: i.endpoint, p256dh: chaves.p256dh, auth: chaves.auth }, {
      titulo: 'Avisos ativados — ' + m.rows[0].nome,
      corpo: 'Você receberá os avisos oficiais do INMET e das cotas dos rios (SGB/SACE) para este município.',
      tag: 'sga-confirmacao', url: '/app/' });
    res.json({ ok: true, municipio: m.rows[0].nome, publico, confirmacao: r });
  } catch (e) {
    console.error('[push] inscrever:', e.message);
    res.status(500).json({ erro: 'não foi possível ativar os avisos' });
  }
});

router.post('/cancelar', async (req, res) => {
  try {
    const endpoint = (req.body || {}).endpoint;
    if (!push.endpointValido(endpoint)) return res.status(400).json({ erro: 'inscrição inválida' });
    await db.query(`DELETE FROM sga_privado.push_inscricoes WHERE endpoint = $1`, [endpoint]);
    res.json({ ok: true });
  } catch (e) {
    console.error('[push] cancelar:', e.message);
    res.status(500).json({ erro: 'não foi possível cancelar' });
  }
});

router.get('/resumo', exigirLogin, async (req, res) => {
  try {
    const [insc, env, ult] = await Promise.all([
      db.query(`SELECT count(*)::int AS aparelhos,
                       count(*) FILTER (WHERE publico = 'cidadao')::int AS cidadaos,
                       count(*) FILTER (WHERE publico = 'gestor')::int AS gestores,
                       count(DISTINCT cod_ibge)::int AS municipios
                  FROM sga_privado.push_inscricoes`),
      db.query(`SELECT count(*)::int AS avisos, coalesce(sum(entregues),0)::int AS entregues
                  FROM public.push_envios WHERE criado_em >= now() - interval '30 days'`),
      db.query(`SELECT criado_em, municipio_nome, fonte, nivel, titulo, destinatarios, entregues
                  FROM public.push_envios ORDER BY criado_em DESC LIMIT 10`),
    ]);
    res.json({ ...insc.rows[0], avisos_30d: env.rows[0].avisos, entregues_30d: env.rows[0].entregues, ultimos: ult.rows });
  } catch (e) {
    console.error('[push] resumo:', e.message);
    res.status(500).json({ erro: 'resumo indisponível' });
  }
});

router.post('/avaliar', async (req, res) => {
  const chave = req.headers['x-sga-chave'] || req.query.chave;
  if (!process.env.ANA_SYNC_TOKEN || chave !== process.env.ANA_SYNC_TOKEN)
    return res.status(403).json({ erro: 'chave inválida' });
  try { res.json(await avaliar({ simular: req.query.simular === '1' })); }
  catch (e) { console.error('[push] avaliar:', e.message); res.status(500).json({ erro: 'avaliação falhou' }); }
});

module.exports = router;

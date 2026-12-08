/**
 * SGA — Envio de notificações (Web Push, padrão W3C).
 *
 * O par de chaves VAPID é gerado pelo próprio servidor na primeira vez e fica em
 * sga_privado.push_config (esquema fora da API do Supabase e fora do backup público).
 * Nenhuma chave passa por variável de ambiente nem pelo repositório.
 */
const webpush = require('web-push');
const db = require('./db');

const CONTATO = process.env.PUSH_CONTATO || 'https://cidades-acolhedoras.vercel.app';
const SQL_CHAVES = `SELECT chave, valor FROM sga_privado.push_config WHERE chave IN ('vapid_publica','vapid_privada')`;
let _vapid = null;

async function vapid() {
  if (_vapid) return _vapid;
  let r = await db.query(SQL_CHAVES);
  if (r.rows.length < 2) {
    const k = webpush.generateVAPIDKeys();
    // um único INSERT com as duas linhas: se outra instância gravar antes, vale o par dela
    await db.query(
      `INSERT INTO sga_privado.push_config (chave, valor)
       VALUES ('vapid_publica', $1), ('vapid_privada', $2) ON CONFLICT (chave) DO NOTHING`,
      [k.publicKey, k.privateKey]);
    r = await db.query(SQL_CHAVES);
  }
  const m = {};
  r.rows.forEach(x => { m[x.chave] = x.valor; });
  if (!m.vapid_publica || !m.vapid_privada) throw new Error('chaves de notificação indisponíveis');
  _vapid = { publica: m.vapid_publica, privada: m.vapid_privada };
  return _vapid;
}

/** Só serviços de push conhecidos: o servidor nunca chama endereço arbitrário enviado pelo cliente. */
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)mozilla\.com$/,
               /(^|\.)notify\.windows\.com$/, /(^|\.)mozaws\.net$/];
function endpointValido(endpoint) {
  try {
    const u = new URL(String(endpoint));
    return u.protocol === 'https:' && String(endpoint).length <= 1000 && HOSTS.some(h => h.test(u.hostname));
  } catch (_) { return false; }
}

/** Envia a um aparelho. Devolve 'ok' | 'expirada' (inscrição removida) | 'falha'. */
async function enviar(insc, payload) {
  const v = await vapid();
  try {
    await webpush.sendNotification(
      { endpoint: insc.endpoint, keys: { p256dh: insc.p256dh, auth: insc.auth } },
      JSON.stringify(payload),
      { vapidDetails: { subject: CONTATO, publicKey: v.publica, privateKey: v.privada },
        TTL: 6 * 3600, urgency: 'high', timeout: 10000 });
    return 'ok';
  } catch (e) {
    if (e && (e.statusCode === 404 || e.statusCode === 410)) {      // aparelho cancelou/expirou
      await db.query(`DELETE FROM sga_privado.push_inscricoes WHERE endpoint = $1`, [insc.endpoint]).catch(() => {});
      return 'expirada';
    }
    await db.query(`UPDATE sga_privado.push_inscricoes SET falhas = falhas + 1 WHERE endpoint = $1`,
      [insc.endpoint]).catch(() => {});
    return 'falha';
  }
}

module.exports = { vapid, enviar, endpointValido };

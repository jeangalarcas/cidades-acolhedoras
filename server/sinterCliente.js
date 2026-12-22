/**
 * SGA — SINTER / CIB: chamadas à API de Unidades Imobiliárias do Sinter (F140) · regras e fontes em server/sinter.js
 *
 * Só fala com os dois endereços oficiais (Testes Prefeituras e Produção). Segue o manual:
 * • token (Apêndice 1): POST …/v1/keycloak/oidc/token, application/x-www-form-urlencoded, grant_type=client_credentials,
 *   client_id e client_secret; o token vale pouco (60 s no exemplo): guardado só na memória, até pouco antes de vencer;
 * • chamadas: Authorization: Bearer <token>; 401 → gera outro token e repete uma vez;
 * • nova tentativa só para erro 5xx ou tempo esgotado, no máximo 3 tentativas (página "Fluxo de Integração");
 * • 429: os serviços de uma UI são para chamadas pontuais; o manual não informa espera nem limite — a chamada para e avisa.
 *
 * Credenciais: o Sinter entrega client_id e client_secret ao transmissor habilitado pelo município. Elas ficam SÓ nas
 * variáveis de ambiente do servidor, postas por quem administra o servidor: SINTER_CLIENT_ID_<IBGE> e
 * SINTER_CLIENT_SECRET_<IBGE> (de um município) ou SINTER_CLIENT_ID e SINTER_CLIENT_SECRET (do transmissor, para todos).
 * O SGA nunca grava, mostra nem registra o segredo ou o token.
 */
const S = require('./sinter');

const _t = { ambientes: S.AMBIENTES, tempoMs: 30000, esperaMs: 800, fetch: null };   // trocados só nos testes
const tokens = new Map();                                                           // ambiente|client_id → { token, ate }
const erro = (m, status, extra) => Object.assign(new Error(m), { status: status || 502, sinter: true }, extra || {});
const dorme = ms => new Promise(r => setTimeout(r, ms));

function credenciais(ibge) {
  const e = process.env, id = e['SINTER_CLIENT_ID_' + ibge] || e.SINTER_CLIENT_ID, seg = e['SINTER_CLIENT_SECRET_' + ibge] || e.SINTER_CLIENT_SECRET;
  return id && seg ? { id: String(id), segredo: String(seg) } : null;
}
const temCredenciais = ibge => !!credenciais(ibge);

async function pedir(url, opcoes) {
  const ctrl = new AbortController(), relogio = setTimeout(() => ctrl.abort(), _t.tempoMs);
  try { return await (_t.fetch || fetch)(url, Object.assign({ signal: ctrl.signal, redirect: 'error' }, opcoes)); }
  catch (e) { throw erro(e && e.name === 'AbortError' ? 'o Sinter não respondeu a tempo' : 'não foi possível falar com o Sinter', 504, { rede: true }); }
  finally { clearTimeout(relogio); }
}
async function tokenDe(ambiente, cred, novo) {
  const amb = _t.ambientes[ambiente], k = ambiente + '|' + cred.id, g = tokens.get(k);
  if (!novo && g && g.ate > Date.now()) return g.token;
  tokens.delete(k);
  const r = await pedir(amb.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cred.id, client_secret: cred.segredo }).toString() });
  let j = null; try { j = await r.json(); } catch (_) {}
  if (!r.ok || !j || typeof j.access_token !== 'string' || !j.access_token) {
    throw erro(r.status === 400 || r.status === 401 || r.status === 403 ? 'o Sinter recusou as credenciais do servidor (client_id e client_secret): confira com quem administra o servidor'
      : 'o Sinter não entregou o token de acesso (HTTP ' + r.status + ')', 502, { credencial: r.status === 400 || r.status === 401 || r.status === 403 });
  }
  const vale = Number(j.expires_in) > 0 ? Number(j.expires_in) : 60;
  tokens.set(k, { token: j.access_token, ate: Date.now() + Math.max(0, vale - 10) * 1000 });
  return j.access_token;
}
/**
 * Uma chamada à API. → { status, corpo } para qualquer resposta HTTP que não seja 401, 5xx nem falha de rede depois das tentativas.
 * op: { metodo, caminho, corpo (texto), tipo (Content-Type) }
 */
async function chamar(ambiente, ibge, op) {
  if (!_t.ambientes[ambiente]) throw erro('ambiente do Sinter inválido', 400);
  const cred = credenciais(ibge);
  if (!cred) throw erro('o servidor não tem as credenciais do Sinter para este município', 409, { sem_credenciais: true });
  const url = _t.ambientes[ambiente].base + op.caminho;
  let renovou = false, ultimo = null;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    let r;
    try {
      const token = await tokenDe(ambiente, cred, false);
      const cab = { Accept: 'application/json', Authorization: 'Bearer ' + token }; if (op.tipo) cab['Content-Type'] = op.tipo;
      r = await pedir(url, { method: op.metodo, headers: cab, body: op.corpo });
    } catch (e) { if (!e.rede) throw e; ultimo = e; if (tentativa < 3) await dorme(_t.esperaMs * tentativa); continue; }
    if (r.status === 401 && !renovou) { renovou = true; tentativa--; await tokenDe(ambiente, cred, true); continue; }       // token vencido: outro token, mesma tentativa
    if (r.status >= 500) { ultimo = erro('o Sinter respondeu com erro interno (HTTP ' + r.status + ')', 502); if (tentativa < 3) await dorme(_t.esperaMs * tentativa); continue; }
    let corpo = null; const texto = await r.text(); try { corpo = texto ? JSON.parse(texto) : null; } catch (_) { corpo = null; }
    return { status: r.status, corpo };
  }
  throw ultimo;
}
const J = 'application/json';
/** inclusão de uma única UI: POST /api/v1/{codigoIbge}/ui */
const incluirUma = (ambiente, ibge, ui) => chamar(ambiente, ibge, { metodo: 'POST', caminho: '/api/v1/' + ibge + '/ui', corpo: JSON.stringify(ui), tipo: J });
/** inclusão de múltiplas UIs (até 200): POST /api/v1/{codigoIbge}/uis, corpo NDJSON */
const incluirVarias = (ambiente, ibge, uis) => chamar(ambiente, ibge, { metodo: 'POST', caminho: '/api/v1/' + ibge + '/uis', corpo: S.ndjson(uis), tipo: 'application/ndjson' });
/** consulta de uma UI pelo município e pela inscrição: GET /api/v1/{codigoIbge}/ui/{inscricaoImobiliaria} */
const consultarPorInscricao = (ambiente, ibge, inscricao) => chamar(ambiente, ibge, { metodo: 'GET', caminho: '/api/v1/' + ibge + '/ui/' + encodeURIComponent(inscricao) });
/** consulta de uma UI pelo CIB: GET /api/v1/ui/{cib} */
const consultarPorCib = (ambiente, ibge, cib) => chamar(ambiente, ibge, { metodo: 'GET', caminho: '/api/v1/ui/' + encodeURIComponent(cib) });

module.exports = { credenciais, temCredenciais, chamar, incluirUma, incluirVarias, consultarPorInscricao, consultarPorCib, _t, _tokens: tokens };

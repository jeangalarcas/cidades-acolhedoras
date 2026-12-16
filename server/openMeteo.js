/**
 * SGA — Endereço da previsão Open-Meteo (server/openMeteo.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * A API gratuita (api.open-meteo.com) é só para uso NÃO comercial
 * (https://open-meteo.com/en/terms). Com o plano comercial, a mesma consulta vai
 * para customer-api.open-meteo.com com &apikey=… (https://open-meteo.com/en/pricing).
 * Para ligar: defina OPEN_METEO_API_KEY no Render. Sem a variável, nada muda.
 */
const LIVRE = 'https://api.open-meteo.com/v1/forecast';
const COMERCIAL = 'https://customer-api.open-meteo.com/v1/forecast';

function urlPrevisao(consulta, chave = process.env.OPEN_METEO_API_KEY) {
  const q = String(consulta || '').replace(/^\?/, '');
  return chave
    ? COMERCIAL + '?' + q + '&apikey=' + encodeURIComponent(chave)
    : LIVRE + '?' + q;
}

module.exports = { urlPrevisao, LIVRE, COMERCIAL };

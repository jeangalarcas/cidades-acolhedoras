/**
 * SGA — Limpeza do cache da CDN das fotos dos relatos (correção C03).
 * ─────────────────────────────────────────────────────────────────────────────
 * O bucket "relatos" era público e passou a privado em 15/12/2026. A CDN do
 * Supabase guarda cópia do que já foi aberto pelo endereço público e continua a
 * servi-la: tornar o bucket privado não apaga essas cópias. A limpeza é feita
 * pela API do Storage (DELETE /storage/v1/cdn/{bucket}), que exige a chave de
 * serviço e, segundo a documentação do Supabase, o plano Pro ou superior.
 * Roda uma vez a cada subida da API; o resultado aparece em GET /health.
 * Depois de confirmado que os endereços públicos antigos não abrem mais, esta
 * chamada pode sair de index.js.
 */
const BUCKET = 'relatos';
let ultimo = { feito: false };

async function purgarCacheRelatos(opts = {}) {
  const base = (opts.base || process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const chave = opts.chave || process.env.SUPABASE_SERVICE_KEY;
  const fetchFn = opts.fetch || fetch;
  const em = new Date().toISOString();
  if (!base || !chave) return (ultimo = { feito: true, ok: false, motivo: 'SUPABASE_URL/SUPABASE_SERVICE_KEY não configurados', em });
  try {
    const resp = await fetchFn(base + '/storage/v1/cdn/' + BUCKET, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + chave, apikey: chave },
      signal: AbortSignal.timeout(20000),
    });
    let detalhe = '';
    try { detalhe = String(await resp.text()).slice(0, 200); } catch (e) {}
    ultimo = { feito: true, ok: !!resp.ok, status: resp.status, em };
    console.log('[fotos] limpeza do cache da CDN do bucket ' + BUCKET + ': HTTP ' + resp.status + (resp.ok ? '' : ' — ' + detalhe));
  } catch (e) {
    ultimo = { feito: true, ok: false, motivo: 'falha de rede', em };
    console.warn('[fotos] limpeza do cache da CDN falhou:', e.message);
  }
  return ultimo;
}

/** Resumo sem dado sensível, para o /health. */
function estadoPurga() { return ultimo; }

module.exports = { purgarCacheRelatos, estadoPurga };

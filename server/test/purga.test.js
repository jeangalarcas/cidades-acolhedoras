/**
 * Limpeza do cache da CDN das fotos (node --test). Sem rede: fetch simulado.
 */
const test = require('node:test');
const assert = require('node:assert');
const { purgarCacheRelatos, estadoPurga } = require('../purgaCacheFotos');

test('chama DELETE /storage/v1/cdn/relatos com a chave de serviço', async () => {
  const pedidos = [];
  const r = await purgarCacheRelatos({ base: 'https://exemplo.supabase.co/', chave: 'CHAVE',
    fetch: async (url, op) => { pedidos.push({ url, op }); return { ok: true, status: 200, text: async () => '{"message":"success"}' }; } });
  assert.strictEqual(pedidos.length, 1);
  assert.strictEqual(pedidos[0].url, 'https://exemplo.supabase.co/storage/v1/cdn/relatos');
  assert.strictEqual(pedidos[0].op.method, 'DELETE');
  assert.strictEqual(pedidos[0].op.headers.apikey, 'CHAVE');
  assert.strictEqual(pedidos[0].op.headers.Authorization, 'Bearer CHAVE');
  assert.deepStrictEqual({ ok: r.ok, status: r.status }, { ok: true, status: 200 });
  assert.strictEqual(estadoPurga().ok, true);
});

test('recusa do Supabase (plano sem a função) vira ok=false, sem lançar erro e sem expor a resposta', async () => {
  const r = await purgarCacheRelatos({ base: 'https://exemplo.supabase.co', chave: 'CHAVE',
    fetch: async () => ({ ok: false, status: 403, text: async () => '{"error":"feature not enabled"}' }) });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.status, 403);
  assert.ok(!JSON.stringify(estadoPurga()).includes('CHAVE'));
  assert.ok(!('resposta' in r));
});

test('sem configuração ou sem rede: não lança erro', async () => {
  const a = await purgarCacheRelatos({ base: '', chave: '', fetch: async () => { throw new Error('não devia chamar'); } });
  assert.strictEqual(a.ok, false);
  const b = await purgarCacheRelatos({ base: 'https://x.supabase.co', chave: 'K', fetch: async () => { throw new Error('ECONNRESET'); } });
  assert.strictEqual(b.ok, false);
  assert.strictEqual(b.motivo, 'falha de rede');
});

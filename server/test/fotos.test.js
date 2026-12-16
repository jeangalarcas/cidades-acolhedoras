/**
 * Fotos dos relatos com URL assinada (node --test). Sem rede: fetch simulado.
 */
const test = require('node:test');
const assert = require('node:assert');
const { assinarFotos, caminhoDaFoto } = require('../fotosAssinadas');

const BASE = 'https://exemplo.supabase.co';

test('caminho vem do campo caminho ou da URL pública antiga', () => {
  assert.strictEqual(caminhoDaFoto({ caminho: 'SGA-2026-000001/1.jpg' }), 'SGA-2026-000001/1.jpg');
  assert.strictEqual(caminhoDaFoto({ url: BASE + '/storage/v1/object/public/relatos/SGA-2026-000002/3.jpg' }), 'SGA-2026-000002/3.jpg');
  assert.strictEqual(caminhoDaFoto({ url: 'https://outro.site/foto.jpg' }), null);
  assert.strictEqual(caminhoDaFoto(null), null);
});

test('troca a URL pública pela assinada, num único pedido ao Storage', async () => {
  const pedidos = [];
  const fakeFetch = async (url, op) => {
    pedidos.push({ url, op, corpo: JSON.parse(op.body) });
    return { ok: true, json: async () => JSON.parse(op.body).paths.map(p => ({ path: p, signedURL: '/object/sign/relatos/' + p + '?token=T', error: null })) };
  };
  const rows = [
    { protocolo: 'SGA-2026-000001', fotos: [{ url: BASE + '/storage/v1/object/public/relatos/SGA-2026-000001/1.jpg', lat: -29.9 }] },
    { protocolo: 'SGA-2026-000002', fotos: [{ caminho: 'SGA-2026-000002/1.jpg', url: 'x' }, { caminho: 'SGA-2026-000002/2.jpg' }] },
    { protocolo: 'SGA-2026-000003', fotos: [] },
  ];
  await assinarFotos(rows, { base: BASE, chave: 'srv', fetch: fakeFetch });
  assert.strictEqual(pedidos.length, 1);
  assert.strictEqual(pedidos[0].url, BASE + '/storage/v1/object/sign/relatos');
  assert.deepStrictEqual(pedidos[0].corpo.paths, ['SGA-2026-000001/1.jpg', 'SGA-2026-000002/1.jpg', 'SGA-2026-000002/2.jpg']);
  assert.strictEqual(rows[0].fotos[0].url, BASE + '/storage/v1/object/sign/relatos/SGA-2026-000001/1.jpg?token=T');
  assert.strictEqual(rows[0].fotos[0].lat, -29.9);                       // mantém os metadados
  assert.strictEqual(rows[1].fotos[1].url, BASE + '/storage/v1/object/sign/relatos/SGA-2026-000002/2.jpg?token=T');
});

test('se o Storage falhar, mantém as URLs atuais (nada quebra)', async () => {
  const antiga = BASE + '/storage/v1/object/public/relatos/SGA-2026-000004/1.jpg';
  const rows = [{ fotos: [{ url: antiga }] }];
  await assinarFotos(rows, { base: BASE, chave: 'srv', fetch: async () => ({ ok: false, status: 500 }) });
  assert.strictEqual(rows[0].fotos[0].url, antiga);
  await assinarFotos(rows, { base: BASE, chave: 'srv', fetch: async () => { throw new Error('rede'); } });
  assert.strictEqual(rows[0].fotos[0].url, antiga);
});

test('sem SUPABASE_URL ou service key não chama nada', async () => {
  let chamou = false;
  const rows = [{ fotos: [{ caminho: 'a/1.jpg' }] }];
  await assinarFotos(rows, { base: '', chave: '', fetch: async () => { chamou = true; } });
  assert.strictEqual(chamou, false);
});

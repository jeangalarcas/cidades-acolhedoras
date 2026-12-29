const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

const dbPath = require.resolve('../db'); const consultas = [];
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async (q, v) => { consultas.push([q, v]); return { rows: [{ n: 7 }] }; } } };
const envio = require('../envio');

async function com(app, fn) { const s = app.listen(0); try { return await fn('http://127.0.0.1:' + s.address().port); } finally { s.closeAllConnections(); s.close(); } }
const mandar = async (url, campos, fotos = []) => { const f = new FormData(); campos.forEach(([k, v]) => f.append(k, v)); fotos.forEach(b => f.append('fotos', new Blob([b], { type: 'image/jpeg' }), 'f.jpg')); const r = await fetch(url, { method: 'POST', body: f, signal: AbortSignal.timeout(5000) }); return [r.status, await r.json()]; };

test('nome de campo com colchetes é recusado antes de virar vetor: um índice enorme travaria a API ao ser convertido em texto', async () => {
  const app = express(); app.post('/', (req, res) => envio({ files: 1, fileSize: 10 }).single('arquivo')(req, res, e => (e ? res.status(400).json({ codigo: e.code }) : res.json({ corpo: req.body }))));
  await com(app, async u => {
    for (const n of ['a[4294967290]', 'a[0]', 'a[b]', 'a[]']) assert.deepStrictEqual(await mandar(u, [[n, 'x']]), [400, { codigo: 'LIMIT_FIELD_NESTING' }], n);
    assert.deepStrictEqual(await mandar(u, [['nome', 'x[1]']]), [200, { corpo: { nome: 'x[1]' } }], 'no valor, colchete é texto');
  });
});

test('todas as rotas que recebem arquivo usam o envio comum', () => {
  const dir = path.join(__dirname, '../routes'), usam = [];
  for (const f of fs.readdirSync(dir)) { const s = fs.readFileSync(path.join(dir, f), 'utf8'); assert.ok(!/require\('multer'\)/.test(s), f + ' usa o multer direto'); if (/require\('\.\.\/envio'\)/.test(s)) usam.push(f); }
  assert.strictEqual(usam.length, 10, usam.join(', '));
});

test('relato do cidadão (rota pública): o ataque pelo nome do campo, foto grande e fotos demais recebem resposta clara; o relato normal passa', async () => {
  process.env.SUPABASE_URL = 'http://armazenamento.invalid'; process.env.SUPABASE_SERVICE_KEY = 'k';
  const fetch0 = globalThis.fetch; globalThis.fetch = (u, o) => (String(u).startsWith('http://armazenamento.invalid') ? Promise.resolve(new Response('{}')) : fetch0(u, o));
  const app = express(); app.use('/', require('../routes/cidadao'));
  const base = [['consentimento', 'sim'], ['nome', 'Pessoa Fictícia'], ['telefone', '51999990000'], ['tipo', 'inundacao'], ['foto_meta', '[{"lat":-29.2}]']], foto = Buffer.from('foto');
  try {
    await com(app, async u => {
      for (const n of ['foto_meta', 'nome', 'descricao']) { const t = Date.now(), r = await mandar(u + '/relato', base.filter(c => c[0] !== n).concat([[n + '[4294967290]', 'x']]), [foto]); assert.deepStrictEqual(r, [400, { erro: 'envio inválido' }], n); assert.ok(Date.now() - t < 2000); }
      assert.deepStrictEqual(consultas, [], 'nada chegou ao banco');
      assert.deepStrictEqual(await mandar(u + '/relato', base, [Buffer.alloc(4 * 1024 * 1024 + 1)]), [413, { erro: 'cada foto pode ter até 4 MB' }]);
      assert.deepStrictEqual(await mandar(u + '/relato', base, [foto, foto, foto, foto]), [400, { erro: 'envie até 3 fotos' }]);
      const muitos = Array.from({ length: 41 }, (_, i) => ['c' + i, 'x']); assert.deepStrictEqual(await mandar(u + '/relato', muitos, [foto]), [400, { erro: 'envio inválido' }]);
      const f = new FormData(); base.forEach(([k, v]) => f.append(k, v)); f.append('fotos', new Blob(['x'], { type: 'text/html' }), 'f.html'); const h = await fetch(u + '/relato', { method: 'POST', body: f }); assert.deepStrictEqual([h.status, (await h.json()).erro], [400, 'envie ao menos 1 foto (recomendado: 3)'], 'só imagem conta como foto');
      const r = await mandar(u + '/relato', base, [foto, foto, foto]); assert.strictEqual(r[0], 201); assert.match(r[1].protocolo, /^SGA-\d{4}-000007$/);
      assert.deepStrictEqual(JSON.parse(consultas.at(-1)[1][13]).map(f => f.lat), [-29.2, null, null]);
    });
  } finally { globalThis.fetch = fetch0; }
});

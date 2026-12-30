/** Street View em janela flutuante (node --test): só com login, e só uma chave bem formada chega ao painel. */
const test = require('node:test');
const assert = require('node:assert');
const auth = require('../auth');
let usuario = null;
auth.exigirLogin = (req, res, next) => (usuario ? next() : res.status(401).json({ erro: 'faça login' }));
const express = require('express');
const app = express().use('/api/street-view', require('../routes/streetView'));

test('sem login, 401; sem chave ou com chave malformada, null; com chave, a chave', async () => {
  const s = app.listen(0); await new Promise(r => s.once('listening', r));
  const pede = async () => { const r = await fetch('http://127.0.0.1:' + s.address().port + '/api/street-view'); return [r.status, await r.json()]; };
  try {
    delete process.env.GOOGLE_MAPS_EMBED_KEY; assert.strictEqual((await pede())[0], 401); usuario = {};
    assert.deepStrictEqual(await pede(), [200, { chave: null }]);
    process.env.GOOGLE_MAPS_EMBED_KEY = 'a"onload=x '.repeat(3); assert.deepStrictEqual(await pede(), [200, { chave: null }]);
    process.env.GOOGLE_MAPS_EMBED_KEY = ' chave-ficticia-de-teste_123 '; assert.deepStrictEqual(await pede(), [200, { chave: 'chave-ficticia-de-teste_123' }]);
  } finally { delete process.env.GOOGLE_MAPS_EMBED_KEY; s.close(); }
});

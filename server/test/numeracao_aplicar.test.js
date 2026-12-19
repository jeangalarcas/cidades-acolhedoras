/**
 * Numeração predial — aplicar ao cadastro e desfazer (node --test). Sem rede e sem banco.
 * Aqui ficam as regras do que muda e o controle de acesso; a gravação (BIC, edificações e históricos) é conferida no
 * teste de integração com o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const N = require('../numeracaoPredial');

test('mesmo número: compara como inteiro; texto que não é só número nunca é igual', () => {
  for (const [a, n, r] of [['12', 12, true], [' 012 ', 12, true], [12, 12, true], ['12A', 12, false], ['13', 12, false], [null, 12, false], ['', 12, false], ['12.0', 12, false]]) assert.strictEqual(N.mesmoNumero(a, n), r, JSON.stringify(a));
});

const ITENS = [
  { lote_id: 1, numero: 5, edificacoes: [{ id: 101, numero: 5 }, { id: 102, numero: 9 }] },
  { lote_id: 2, numero: 17, edificacoes: [] },
  { lote_id: 3, numero: 12, edificacoes: [{ id: 103, numero: 12 }, { id: 104, numero: 14 }] },
  { lote_id: 4, numero: 38 },
];

test('aplicar: só entra o que está diferente; igual não é tocado; retirado do cadastro fica de fora', () => {
  const lotes = new Map([[1, '10'], [2, '017'], [3, null]]);                 // o lote 4 saiu do cadastro
  const eds = new Map([[101, null], [102, '9'], [103, ' 14 ']]);              // a edificação 104 saiu do cadastro
  const p = N.planoAplicar(ITENS, lotes, eds);
  assert.deepStrictEqual(p.lotes, [{ id: 1, numero: 5, antes: '10' }, { id: 3, numero: 12, antes: null }]);
  assert.deepStrictEqual(p.edificacoes, [{ id: 101, numero: 5, antes: null }, { id: 103, numero: 12, antes: '14' }]);
  assert.deepStrictEqual(p.resumo, { lotes: { gravar: 2, iguais: 1, retirados: 1 }, edificacoes: { gravar: 2, iguais: 1, retiradas: 1 } });
});

test('aplicar: município sem o campo no BIC não mexe em lote nenhum, mas as edificações entram', () => {
  const p = N.planoAplicar(ITENS, null, new Map([[101, null], [102, '9'], [103, null], [104, '14']]));
  assert.deepStrictEqual(p.lotes, []); assert.deepStrictEqual(p.resumo.lotes, { gravar: 0, iguais: 0, retirados: 0 });
  assert.deepStrictEqual(p.edificacoes.map(e => e.id), [101, 103]); assert.deepStrictEqual(p.resumo.edificacoes, { gravar: 2, iguais: 2, retiradas: 0 });
});

test('aplicar: valor anterior guardado como estava (texto ou número); vazio vira nulo', () => {
  const p = N.planoAplicar([{ lote_id: 1, numero: 5 }, { lote_id: 2, numero: 7 }, { lote_id: 3, numero: 9 }], new Map([[1, 10], [2, '  '], [3, '9B']]), new Map());
  assert.deepStrictEqual(p.lotes, [{ id: 1, numero: 5, antes: 10 }, { id: 2, numero: 7, antes: null }, { id: 3, numero: 9, antes: '9B' }]);
});

test('desfazer: só volta o que ainda está com o número aplicado; alterado depois e retirado ficam como estão', () => {
  const aplicada = { lotes: [[1, 5, '10'], [3, 12, null], [4, 38, null], [5, 40, '2']], edificacoes: [[101, 5, null], [103, 12, '14'], [104, 14, null]] };
  const p = N.planoDesfazer(aplicada, new Map([[1, '5'], [3, '12'], [4, '40']]), new Map([[101, '5'], [103, '99']]));
  assert.deepStrictEqual(p.lotes, [{ id: 1, numero: 5, antes: '10' }, { id: 3, numero: 12, antes: null }]);
  assert.deepStrictEqual(p.edificacoes, [{ id: 101, numero: 5, antes: null }]);
  assert.deepStrictEqual(p.resumo, { lotes: { voltar: 2, alterados_depois: 1, retirados: 1 }, edificacoes: { voltar: 1, alterados_depois: 1, retiradas: 1 } });
  // sem o campo no BIC (retirado depois da aplicação): nenhum lote volta
  assert.deepStrictEqual(N.planoDesfazer(aplicada, null, new Map()).resumo.lotes, { voltar: 0, alterados_depois: 0, retirados: 4 });
  assert.deepStrictEqual(N.planoDesfazer(null, new Map(), new Map()).lotes, []);
});

/* ── rotas: acesso e entrada ───────────────────────────────────────────── */
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = [];
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => { const s = sql.replace(/\s+/g, ' ').trim(); consultas.push({ sql: s, params }); if (/to_regclass/.test(s)) return { rows: [{ bic: true, edif: true, hist: true }] }; return { rows: [] }; };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder, connect: async () => ({ query: responder, release() {} }) } };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const app = express(); app.use(express.json()); app.use('/api/cadastro', require('../routes/numeracao'));
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/4307906'; ok(); }); }));
test.after(() => server.close());
async function chamar(caminho, token, corpo) {
  const r = await fetchReal(raiz + caminho, { method: 'POST', headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, { 'Content-Type': 'application/json' }), body: JSON.stringify(corpo || {}) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}

test('rotas: aplicar e desfazer são só do administrador, exigem motivo e nada chega ao banco antes disso', async () => {
  for (const acao of ['aplicar', 'desfazer']) {
    consultas.length = 0;
    assert.strictEqual((await chamar('/numeracao/7/' + acao, null, { motivo: 'teste de acesso' })).status, 401);
    assert.strictEqual((await chamar('/numeracao/7/' + acao, 'tok-comum', { motivo: 'teste de acesso' })).status, 403);
    assert.strictEqual((await chamar('/numeracao/7/' + acao, 'tok-admin', { motivo: 'abc' })).status, 400);
    assert.strictEqual((await chamar('/numeracao/7/' + acao, 'tok-admin', {})).status, 400);
    assert.strictEqual((await chamar('/numeracao/abc/' + acao, 'tok-admin', { motivo: 'teste de acesso' })).status, 400);
    assert.strictEqual(consultas.length, 0, acao);
    // numeração que não existe: abre e desfaz a transação, sem gravar nada
    const r = await chamar('/numeracao/7/' + acao, 'tok-admin', { motivo: 'teste de acesso' });
    assert.strictEqual(r.status, 404);
    assert.deepStrictEqual(consultas.map(c => c.sql.split(' ')[0]).filter(v => v !== 'SELECT'), ['BEGIN', 'ROLLBACK']);
  }
});

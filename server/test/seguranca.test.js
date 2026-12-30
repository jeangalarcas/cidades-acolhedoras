/** Segurança (F020, F021): cabeçalhos da API e do painel, auditoria das dependências e o destino da prova de restauração. */
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const RAIZ = path.join(__dirname, '..', '..'), C = require('../cabecalhos'), { separar, ACEITAS } = require('../../scripts/auditoria-dependencias');

test('API: os cabeçalhos vão em toda resposta, também no erro e na rota que não existe', async () => {
  const app = require('express')(); app.use(C); app.get('/ok', (q, r) => r.json({})); app.get('/erro', () => { throw new Error('x'); }); app.use((e, q, r, n) => r.status(500).end());
  const s = app.listen(0, '127.0.0.1'); await new Promise(o => s.once('listening', o));
  try { for (const [u, n] of [['/ok', 200], ['/erro', 500], ['/nada', 404]]) { const r = await fetch('http://127.0.0.1:' + s.address().port + u); assert.strictEqual(r.status, n); assert.strictEqual(r.headers.get('strict-transport-security'), 'max-age=63072000; includeSubDomains'); assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff'); assert.strictEqual(r.headers.get('x-frame-options'), 'DENY'); assert.strictEqual(r.headers.get('referrer-policy'), 'no-referrer'); } } finally { s.closeAllConnections(); s.close(); }
  const i = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8'); assert.ok(i.indexOf("require('./cabecalhos')") > 0 && i.indexOf("require('./cabecalhos')") < i.indexOf('app.use(cors())'));
});
test('painel: o que não pode ser aberto dentro de outro site e o que pode', () => {
  const v = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8')), de = u => Object.assign({}, ...v.headers.filter(h => new RegExp('^' + h.source + '$').test(u)).map(h => Object.fromEntries(h.headers.map(x => [x.key, x.value]))));
  for (const u of ['/', '/index.html', '/login.html', '/selecionar.html', '/app/index.html']) assert.strictEqual(de(u)['X-Frame-Options'], 'SAMEORIGIN', u); assert.strictEqual(de('/consulta.html')['X-Frame-Options'], undefined); assert.strictEqual(de('/consulta.html')['X-Content-Type-Options'], 'nosniff'); assert.match(de('/')['Permissions-Policy'], /geolocation=\(self\), camera=\(self\)/); assert.strictEqual(de('/')['Referrer-Policy'], 'strict-origin-when-cross-origin');
});
test('dependências: só alta e crítica fora da lista de aceitas derrubam a rotina', () => {
  const k = Object.keys(ACEITAS)[0], r = separar({ vulnerabilities: { tar: { severity: 'critical', nodes: [k, 'node_modules/x/node_modules/tar'] }, a: { severity: 'high', nodes: ['node_modules/a'] }, b: { severity: 'moderate', nodes: ['node_modules/b'] }, constructor: { severity: 'high', nodes: ['constructor'] } } });
  assert.deepStrictEqual(r.novas.map(x => x.caminho), ['node_modules/x/node_modules/tar', 'node_modules/a', 'constructor']); assert.deepStrictEqual(r.aceitas.map(x => x.caminho), [k]); assert.deepStrictEqual(separar({}), { novas: [], aceitas: [] }); assert.ok(Object.values(ACEITAS).every(m => m.length > 30));
});
test('prova de restauração: recusa banco que não seja desta máquina', () => {
  for (const u of ['postgres://postgres:x@db.exemplo.supabase.co:5432/postgres', 'postgres://postgres:x@127.0.0.1.exemplo.com/x', 'postgres://a@b@localhost/x', 'postgres://postgres:x@localhost:5432/x?host=db.exemplo.co', '']) { const r = spawnSync('bash', [path.join(RAIZ, 'scripts', 'testar-restauracao.sh'), 'nada.sql.gz', u], { encoding: 'utf8' }); assert.notStrictEqual(r.status, 0, u); assert.match(r.stderr, /descartável/, u); }
});

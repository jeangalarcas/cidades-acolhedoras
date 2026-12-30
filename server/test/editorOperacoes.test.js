// Quadra em lotes (F109): só a geometria, sem mapa; e o pedido de edição de camada (F096), sem banco
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public/src/services/editorOperacoes.js'), 'utf8'), { window: w, EditorMapa: {} });
const G = w.GeomSubdivisao, areas = (r, o) => { const c = G.caixas(r, o); return JSON.parse(JSON.stringify(c.lotes.map(x => [x.fileira, +G.area(G.corta(G.corta(c.v, 0, x.caixa[0], x.caixa[2]), 1, x.caixa[1], x.caixa[3])).toFixed(6)]))); };

test('uma e duas fileiras, por quantidade: as áreas são iguais, nos dois sentidos do polígono e com a quadra girada', () => {
  const q = [[0, 0], [100, 0], [100, 60], [0, 60]];
  assert.deepStrictEqual(areas(q, { aresta: 0, fileiras: 1, n: 4 }), [[1, 1500], [1, 1500], [1, 1500], [1, 1500]].map(x => [...x]));
  for (const r of [q, q.slice().reverse()]) for (let i = 0; i < 4; i++) assert.deepStrictEqual([...areas(r, { aresta: i, fileiras: 2, n: 5 })].map(x => x[1]), Array(10).fill(600));
  const t = [[0, 0], [100, 0], [80, 60], [0, 60]], g = t.map(([x, y]) => [600000 + x * 0.8 - y * 0.6, 6700000 + x * 0.6 + y * 0.8]);
  areas(g, { aresta: 0, fileiras: 2, n: 3 }).forEach(x => assert.ok(Math.abs(x[1] - 900) < 1e-3, x));
});

test('a frente é a fileira 1, e a segunda numera de volta', () => {
  for (const r of [[[0, 0], [100, 0], [100, 60], [0, 60]], [[0, 60], [100, 60], [100, 0], [0, 0]]]) {
    const c = G.caixas(r, { aresta: 0, fileiras: 2, n: 2 }), meio = c.lotes.map(x => { const s = Math.max(1, Math.min(99, (x.caixa[0] + x.caixa[2]) / 2)), t = (Math.max(x.caixa[1], Math.min(...c.v.map(p => p[1]))) + Math.min(x.caixa[3], Math.max(...c.v.map(p => p[1])))) / 2; return c.volta([s, t]).map(v => Math.round(v)); });
    const y = r[0][1]; assert.ok(Math.abs(meio[0][1] - y) < 30 && Math.abs(meio[1][1] - y) < 30 && Math.abs(meio[2][1] - y) > 30 && Math.abs(meio[3][1] - y) > 30, JSON.stringify(meio)); assert.ok(meio[0][0] < meio[1][0] && meio[2][0] > meio[3][0], JSON.stringify(meio));
  }
});

test('por testada: a sobra fica no último lote; a testada maior que a quadra dá um lote só', () => {
  const q = [[0, 0], [100, 0], [100, 30], [0, 30]];
  assert.deepStrictEqual([...areas(q, { aresta: 0, fileiras: 1, testada: 12 })].map(x => x[1]), [360, 360, 360, 360, 360, 360, 360, 480]); assert.strictEqual(areas(q, { aresta: 0, fileiras: 1, testada: 25 }).length, 4); assert.strictEqual(areas(q, { aresta: 0, fileiras: 1, testada: 500 }).length, 1);
  assert.throws(() => G.caixas([[0, 0], [0, 0], [1, 1]], { aresta: 0, fileiras: 1, n: 2 }), /comprimento/);
});

test('quadra em L: a soma dos lotes é a área dela', () => {
  const l = [[0, 0], [100, 0], [100, 40], [40, 40], [40, 90], [0, 90]], a = areas(l, { aresta: 0, fileiras: 2, n: 4 }); assert.ok(Math.abs(a.reduce((s, x) => s + x[1], 0) - 6000) < 1e-3); a.forEach(x => assert.ok(Math.abs(x[1] - 750) < 1e-3));
});

test('pedido de edição da camada: referências, repetição, motivo e limite', () => {
  const C = require('../routes/camadasEdicao').conferirEdicao, v = 'a'.repeat(32), P = { type: 'Point', coordinates: [-51, -29] }, st = b => { try { C(b); return 200; } catch (e) { return e.status; } };
  const o = C({ incluir: [{ type: 'Feature', properties: { a: 1 }, geometry: P }], alterar: [{ id: 3, versao: v, geometry: P }], excluir: [{ id: '4', versao: v }], motivo: 'retirado' }); assert.deepStrictEqual([o.incluir.length, o.alterar[0].id, o.alterar[0].tipo, o.excluir, o.motivo], [1, 3, 'ponto', [{ id: 4, versao: v }], 'retirado']);
  assert.deepStrictEqual([{}, { excluir: [{ id: 1, versao: v }] }, { excluir: [{ id: 1, versao: 'x' }], motivo: 'retirado' }, { alterar: [{ id: 1, versao: v, geometry: P }], excluir: [{ id: 1, versao: v }], motivo: 'retirado' }, { alterar: 'x' }, { alterar: [{ id: 1, versao: v, geometry: {} }] }, { alterar: [{ id: 1, versao: v, geometry: P }], motivo: 'x' }].map(st), [400, 400, 400, 400, 400, 422, 400]);
});

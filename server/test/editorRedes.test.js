// Redes no editor (F097): só a geometria, sem mapa
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public/src/services/editorRedes.js'), 'utf8'), { window: w, EditorMapa: {} });
const R = w.GeomRede, J = x => JSON.parse(JSON.stringify(x)), E = 600000, N = 6700000, em = ls => ls.map(l => l.map(([x, y]) => [E + x, N + y])), volta = ls => J(ls).map(l => l.map(([x, y]) => [+(x - E).toFixed(3), +(y - N).toFixed(3)]));
const resumo = (ls, ate) => { const c = R.conferir(em(ls), ate); return [c.nos.length, c.partes, c.soltas.length, c.quase.length, c.cruzam.length]; };

test('nós: pontas até 2 cm são o mesmo nó, também na divisa da grade; a rede ligada é uma parte só', () => {
  const y = [[[0, 0], [10, 0]], [[9.99, 0], [20, 5]], [[10, -0.015], [10, -10]]];
  assert.deepStrictEqual(resumo(y, 0), [4, 1, 3, 0, 0]);
  const r = R.nos(em(y)); assert.deepStrictEqual(J([r.de, r.para]), [[0, 1, 1], [1, 2, 3]]); assert.deepStrictEqual(J(r.nos[1].pontas), [[0, 1], [1, 0], [2, 0]]);
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0]], [[10.05, 0], [20, 0]]], 0), [4, 2, 4, 0, 0]);
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0], [10, 10], [0, 0]]], 1), [3 - 2, 1, 0, 0, 0], 'anel: um nó, sem ponta solta');
});

test('conferência: ponta que quase toca um nó ou o meio de um trecho; nó em cima de trecho não dividido; cruzamento sem nó', () => {
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0]], [[10.3, 0], [20, 0]]], 0.5), [4, 2, 4, 2, 0]);
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0]], [[5, 0.3], [5, 10]]], 0.5), [4, 2, 4, 1, 0]);
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0]], [[5, 0.6], [5, 10]]], 0.5), [4, 2, 4, 0, 0]);
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0]], [[5, 0], [5, 10]], [[5, 0], [5, -10]]], 0), [5, 2, 4, 1, 0]);
  assert.deepStrictEqual(resumo([[[0, 0], [10, 0]], [[5, 5], [5, -5]]], 0.5), [4, 2, 4, 0, 1]);
  assert.deepStrictEqual(resumo([[[0, 0], [5, 0], [10, 0]], [[5, 5], [5, -5]]], 0.5), [4, 2, 4, 0, 1], 'no vértice, um cruzamento só');
  assert.deepStrictEqual(resumo([[[0, 0], [0.3, 0]], [[50, 0], [60, 0]]], 0.5), [4, 2, 4, 0, 0], 'o trecho curto não se liga a ele mesmo');
});

test('ligar: a ponta vai até o nó; no meio, o trecho é dividido; as pontas de um nó vão juntas; o que está longe não muda', () => {
  const liga = (ls, ate) => { const r = R.ligar(em(ls), ate); return [r.ligadas, ...r.linhas.map(volta)]; };
  assert.deepStrictEqual(liga([[[0, 0], [10, 0]], [[10.3, 0], [20, 0]]], 0.5), [1, [[[0, 0], [10.3, 0]]], [[[10.3, 0], [20, 0]]]]);
  assert.deepStrictEqual(liga([[[0, 0], [4, 0], [10, 0]], [[5, 0.3], [5, 10]], [[8, -0.2], [8, -9]]], 0.5), [2, [[[0, 0], [4, 0], [5, 0]], [[5, 0], [8, 0]], [[8, 0], [10, 0]]], [[[5, 0], [5, 10]]], [[[8, 0], [8, -9]]]]);
  const t = liga([[[0, 0], [10, 0]], [[5, 0.01], [5, 10]], [[5, 0.01], [5, -10]]], 0); assert.strictEqual(t[0], 1); assert.deepStrictEqual(t[1], [[[0, 0], [5, 0]], [[5, 0], [10, 0]]]); assert.deepStrictEqual([t[2][0][0], t[3][0][0]], [[5, 0], [5, 0]]);
  assert.deepStrictEqual(liga([[[0, 0], [10, 0]], [[11, 0], [20, 0]]], 0.5), [0, [[[0, 0], [10, 0]]], [[[11, 0], [20, 0]]]]);
  assert.deepStrictEqual(liga([[[0, 0], [10, 0]], [[9.7, 0.3], [9.7, 9]]], 0.5), [1, [[[0, 0], [9.7, 0.3]]], [[[9.7, 0.3], [9.7, 9]]]], 'o nó vale mais que o meio, mesmo um pouco mais longe');
  assert.strictEqual(R.conferir(R.ligar(em([[[0, 0], [10, 0]], [[5, 0.3], [5, 10]]]), 0.5).linhas.flat(), 0).partes, 1);
});

test('dividir: num vértice, ele não se repete; na ponta, não divide', () => {
  const l = [[0, 0], [5, 0], [10, 0]], d = p => { const r = R.dividir(l, R.perto(l, p), p); return r && J(r); };
  assert.deepStrictEqual(d([5, 0]), [[[0, 0], [5, 0]], [[5, 0], [10, 0]]]); assert.deepStrictEqual(d([7, 0]), [[[0, 0], [5, 0], [7, 0]], [[7, 0], [10, 0]]]); assert.strictEqual(d([10, 0]), null); assert.strictEqual(d([0.01, 0]), null);
});

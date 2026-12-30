// Precisão do editor (F101 a F105): encaixe, rastreamento, aresta paralela, beiral, medida da aresta e trecho — só a geometria, sem mapa
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public/src/services/editorPrecisao.js'), 'utf8'), { window: w, EditorMapa: {} });
const G = w.GeomPrecisao, T = 10, TODOS = { vertice: true, meio: true, intersecao: true, perpendicular: true, aresta: true };
const j = x => JSON.parse(JSON.stringify(x));
const perto = (a, b, tol = 1e-6) => { assert.ok(a, 'nada devolvido'); assert.strictEqual(a.length, b.length); a.forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(v - b[i][k]) <= tol, JSON.stringify(j(a)) + ' ≠ ' + JSON.stringify(b)))); };
const alvo = (p, segs, o) => { const r = G.alvo(p, segs, Object.assign({ tol: T, modos: TODOS }, o)); return r && [r.tipo, +r.p[0].toFixed(4), +r.p[1].toFixed(4)]; };
const S = (...n) => ({ a: [n[0], n[1]], b: [n[2], n[3]] });

test('encaixe: vértice, meio, interseção, perpendicular e aresta, o mais perto dentro da tolerância', () => {
  const h = S(0, 0, 100, 0), v = S(30, -50, 30, 70);
  assert.deepStrictEqual(alvo([3, 4], [h]), ['vertice', 0, 0]);
  assert.deepStrictEqual(alvo([52, 5], [h]), ['meio', 50, 0]);
  assert.deepStrictEqual(alvo([33, 3], [h, v]), ['intersecao', 30, 0]);
  assert.deepStrictEqual(alvo([75, 6], [h]), ['aresta', 75, 0]);
  assert.deepStrictEqual(alvo([75, 6], [h], { ultimo: [72, 80] }), ['perpendicular', 72, 0]);
  assert.strictEqual(alvo([75, 6], [h], { ultimo: [150, 80] })[0], 'aresta');          // o pé da perpendicular cai fora do segmento
  assert.strictEqual(alvo([75, 10.5], [h]), null);
  assert.deepStrictEqual(alvo([75, 10], [h]), ['aresta', 75, 0]);
  assert.strictEqual(alvo([-11, 0], [h]), null);
  assert.deepStrictEqual(alvo([5, 5], [], { pontos: [[1, 1], [6, 6]] }), ['vertice', 6, 6]);
  assert.strictEqual(alvo([30, 3], [h, S(30, 40, 30, 90)])[0], 'aresta');          // as retas se cruzariam, os segmentos não
  assert.strictEqual(alvo([4, 4], [h, S(0, 0, 0, 100)])[0], 'vertice');          // dois lados do mesmo canto: é vértice
  assert.deepStrictEqual(alvo([34, 3], [h, S(30, 8, 30, 90)]), ['vertice', 30, 8]);          // perto dos dois, mas eles não se cruzam
  assert.deepStrictEqual(alvo([103, 1], [h], { ultimo: [103, 50] }), ['vertice', 100, 0]);          // o pé da perpendicular passou da ponta
  assert.deepStrictEqual(alvo([75, 6], [h, S(0, 9, 200, 9)]), ['aresta', 75, 9]);          // das duas, a mais próxima
  assert.strictEqual(alvo([50, 3], [h, S(20, 1, 80, 1)])[0], 'meio');          // paralelos não se cruzam
});

test('encaixe: cada modo pode ser desligado', () => {
  const h = S(0, 0, 100, 0), v = S(30, -50, 30, 100), sem = k => ({ modos: Object.assign({}, TODOS, { [k]: false }) });
  assert.strictEqual(alvo([3, 4], [h], sem('vertice'))[0], 'aresta'); assert.strictEqual(alvo([52, 5], [h], sem('meio'))[0], 'aresta');
  assert.strictEqual(alvo([33, 3], [h, v], sem('intersecao'))[0], 'aresta'); assert.strictEqual(alvo([75, 6], [h], Object.assign({ ultimo: [72, 80] }, sem('perpendicular')))[0], 'aresta');
  assert.strictEqual(alvo([75, 6], [h], sem('aresta')), null);
  assert.strictEqual(alvo([5, 5], [], Object.assign({ pontos: [[6, 6]] }, sem('vertice'))), null);
});

test('rastreamento: alinha com o ponto guardado, no cruzamento de dois alinhamentos e no do alinhamento com uma aresta', () => {
  const E = [1, 0], N = [0, 1], tr = [{ p: [0, 0], dirs: [E, N] }, { p: [200, 90], dirs: [E, N] }];
  assert.deepStrictEqual(alvo([60, 4], [], { rastros: tr }), ['alinhado', 60, 0]);
  assert.deepStrictEqual(alvo([-5, 60], [], { rastros: tr }), ['alinhado', 0, 60]);
  assert.deepStrictEqual(alvo([196, 5], [], { rastros: tr }), ['cruzamento', 200, 0]);
  assert.deepStrictEqual(alvo([63, 5], [S(60, -40, 60, 100)], { rastros: tr }), ['cruzamento', 60, 0]);
  assert.strictEqual(alvo([63, 45], [S(60, -40, 60, 100)], { rastros: tr })[0], 'aresta');
  assert.strictEqual(alvo([60, 30], [], { rastros: tr }), null);
  assert.deepStrictEqual(alvo([61, 58], [], { rastros: [{ p: [0, 0], dirs: [[Math.SQRT1_2, Math.SQRT1_2]] }] }), ['alinhado', 59.5, 59.5]);
});

test('aresta paralela: os lados vizinhos deslizam nas próprias direções', () => {
  const q = [[0, 0], [10, 0], [10, 10], [0, 10]];          // anti-horário
  perto(G.moverAresta(q, 1, 2, true), [[0, 0], [12, 0], [12, 10], [0, 10]]);
  perto(G.moverAresta(q, 1, -3, true), [[0, 0], [7, 0], [7, 10], [0, 10]]);
  perto(G.moverAresta(q, 3, 1, true), [[-1, 0], [10, 0], [10, 10], [-1, 10]]);
  perto(G.moverAresta(q.slice().reverse(), 0, 2, true), [[0, 12], [10, 12], [10, 0], [0, 0]]);          // no sentido horário, positivo também é para fora
  perto(G.moverAresta([[0, 0], [10, 0], [14, 4], [0, 4]], 2, 2, true), [[0, 0], [10, 0], [16, 6], [0, 6]]);          // o vizinho inclinado se prolonga
  perto(G.moverAresta([[0, 0], [10, 0], [10, 5]], 0, 1, false), [[0, -1], [10, -1], [10, 5]]);          // ponta de linha: vai na perpendicular
  perto(G.moverAresta([[0, 0], [5, 0], [10, 0]], 0, 1, false), [[0, -1], [5, -1], [10, 0]]);          // vizinho alinhado
  perto(G.moverAresta([[0, 0], [5, 0], [10, 0.05]], 0, 1, false), [[0, -1], [5, -1], [10, 0.05]], 0.02);          // quase alinhado: não escorrega para longe
  assert.throws(() => G.moverAresta(q, 1, -10, true), /demais/); assert.throws(() => G.moverAresta(q, 1, -12, true), /demais/);
});

test('recuo e beiral: cantos vivos, para dentro e para fora; recuo que consome a forma é recusado', () => {
  const L_ = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  perto(G.recuar(L_, -1), [[1, 1], [9, 1], [9, 3], [3, 3], [3, 9], [1, 9]]);
  perto(G.recuar(L_, 1), [[-1, -1], [11, -1], [11, 5], [5, 5], [5, 11], [-1, 11]]);
  perto(G.recuar(L_.slice().reverse(), -1), [[1, 9], [3, 9], [3, 3], [9, 3], [9, 1], [1, 1]]);
  perto(G.recuar([[0, 0], [5, 0], [10, 0], [10, 10], [0, 10]], -1), [[1, 1], [5, 1], [9, 1], [9, 9], [1, 9]]);          // vértice no meio do lado
  for (const d of [-2, -2.5]) assert.throws(() => G.recuar(L_, d), /demais/);
  assert.throws(() => G.recuar([[0, 0], [20, 0], [20, 10], [11, 10], [11, 1], [9, 1], [9, 10], [0, 10]], -0.6), /demais/);          // o corredor de 1 m some sem que nenhum lado inverta
});

test('medida da aresta: muda só a ponta escolhida, na direção da aresta', () => {
  const r = [[0, 0], [3, 4], [10, 4]];
  perto(G.medirAresta(r, 0, 10, 'b'), [[0, 0], [6, 8], [10, 4]]);
  perto(G.medirAresta(r, 0, 10, 'a'), [[-3, -4], [3, 4], [10, 4]]);
  perto(G.medirAresta([[0, 0], [10, 0], [10, 10], [0, 10]], 3, 4, 'b'), [[0, 6], [10, 0], [10, 10], [0, 10]]);          // o último lado do polígono volta ao primeiro vértice
});

test('trecho de uma feição: entre dois pontos dela, pelo caminho mais curto ou pelo outro', () => {
  const lin = [[0, 0], [10, 0], [10, 10]], q = [[0, 0], [10, 0], [10, 10], [0, 10]];
  perto(G.trecho(lin, { i: 0, t: 0.5 }, { i: 1, t: 0.5 }, false), [[5, 0], [10, 0], [10, 5]]);
  perto(G.trecho(lin, { i: 1, t: 0.5 }, { i: 0, t: 0.5 }, false), [[10, 5], [10, 0], [5, 0]]);          // no sentido dos cliques
  perto(G.trecho(lin, { i: 0, t: 0.2 }, { i: 0, t: 0.6 }, false), [[2, 0], [6, 0]]);
  perto(G.trecho(lin, { i: 0, t: 1 }, { i: 1, t: 1 }, false), [[10, 0], [10, 10]]);          // clique no próprio vértice: sem ponto repetido
  perto(G.trecho(q, { i: 3, t: 0.5 }, { i: 0, t: 0.5 }, true), [[0, 5], [0, 0], [5, 0]]);
  perto(G.trecho(q, { i: 3, t: 0.5 }, { i: 0, t: 0.5 }, true, true), [[0, 5], [0, 10], [10, 10], [10, 0], [5, 0]]);
  perto(G.trecho(q, { i: 0, t: 0.6 }, { i: 0, t: 0.2 }, true), [[6, 0], [2, 0]]);
  assert.throws(() => G.trecho(lin, { i: 0, t: 1 }, { i: 1, t: 0 }, false), /mesmo lugar/);
});

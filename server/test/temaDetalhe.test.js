// Mapa temático: estilo das classes e condições do mapa de calor (F090 e F095) — o que o servidor aceita gravar, e as regras da tela, sem mapa
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const T = require('../routes/temas');
const S = path.join(__dirname, '../../public/src/services/');
const M = vm.runInNewContext(fs.readFileSync(S + 'tematicoMapa.js', 'utf8') + ';' + fs.readFileSync(S + 'tematicoDetalhe.js', 'utf8') + ';TematicoMapa', { window: {}, document: {} });
const base = { id: 'mun:1', camadaNome: 'Postes', campo: 'a', classes: [{ cor: '#112233' }] }, E = { herdar: false, borda: '#000000', espessura: 1, traco: 'solida', opacidade: 0.5, raio: 6, simbolo: 'estrela' };
const tema = x => T.conferir({ nome: 'Teste', tema: Object.assign({}, base, x) }).config;

test('servidor: estilo, símbolo das classes e condições dentro do que a tela oferece', () => {
  assert.deepStrictEqual(tema({ estilo: E, classes: [{ cor: '#112233', simbolo: 'cruz', qtd: 3 }], fora: 2 }), Object.assign({}, base, { modo: 'classes', estilo: E, classes: [{ cor: '#112233', simbolo: 'cruz' }] }));
  assert.deepStrictEqual(tema({ estilo: { herdar: true } }).estilo, { herdar: true });
  for (const m of [{ borda: 'red' }, { borda: '#fff" x="' }, { espessura: 13 }, { espessura: '1' }, { traco: 'x' }, { opacidade: 2 }, { raio: 0 }, { simbolo: 'x' }]) assert.throws(() => tema({ estilo: Object.assign({}, E, m) }), { status: 400 }, JSON.stringify(m));
  for (const e of [5, 'a', {}]) assert.throws(() => tema({ estilo: e }), { status: 400 });
  assert.throws(() => tema({ classes: [{ cor: '#112233', simbolo: 'x' }] }), { status: 400 });
  const k = { liga: 'e', campo: 'a', op: 'maior', valor: '3' }, calor = c => tema({ modo: 'calor', condicoes: c });
  assert.deepStrictEqual(calor([k]).condicoes, [k]);
  for (const c of [5, [null], [Object.assign({}, k, { liga: 'x' })], [Object.assign({}, k, { op: 'x' })], [Object.assign({}, k, { campo: '' })], [Object.assign({}, k, { valor: 3 })], [Object.assign({}, k, { valor: 'x'.repeat(201) })], Array(11).fill(k)]) assert.throws(() => calor(c), { status: 400 });
});

test('condições: comparação de texto e de número, e E antes de OU', () => {
  const v = (x, op, valor) => M._vale(x, { op, valor });
  assert.ok(v('Praça', 'igual', ' praca ')); assert.ok(v(10, 'igual', '10,0')); assert.ok(v('1.000', 'igual', '1000')); assert.ok(!v('a', 'igual', 'b')); assert.ok(v('a', 'diferente', 'b')); assert.ok(!v(2, 'diferente', '2')); assert.ok(v(null, 'diferente', '2'));
  assert.ok(v(3, 'maior', '2,5')); assert.ok(!v(3, 'maior', '3')); assert.ok(v(3, 'maiorigual', '3')); assert.ok(v(2, 'menor', '3')); assert.ok(!v(3, 'menor', '3')); assert.ok(v(3, 'menorigual', '3')); assert.ok(!v('abc', 'maior', '1')); assert.ok(!v(null, 'menor', '1'));
  assert.ok(v('Rua das Flôres', 'contem', 'flores')); assert.ok(!v(null, 'contem', 'a')); assert.ok(v(null, 'vazio')); assert.ok(!v(0, 'vazio')); assert.ok(v(0, 'preenchido')); assert.ok(!v(null, 'preenchido')); assert.ok(!v(1, 'outra', '1'));
  const l = p => ({ feature: { properties: p } }), k = (liga, campo, valor) => ({ liga, campo, op: 'igual', valor }), cs = [k('ou', 'a', '1'), k('e', 'b', '1'), k('ou', 'c', '1')];
  assert.deepStrictEqual([{ a: 1, b: 1 }, { a: 1 }, { b: 1 }, { c: 1 }, { a: 1, c: 1 }, {}].map(p => M._passa(l(p), cs)), [true, false, false, true, true, false]);
  assert.ok(M._passa(l({}), [])); assert.ok(M._passa(l({}), null));
  assert.strictEqual(M._textoCondicoes([{ campo: 'a', op: 'maior', valor: '3', campoNome: 'Área' }, { liga: 'ou', campo: 'b', op: 'vazio', valor: '' }]), 'Área é maior que 3 OU b está vazio');
});

test('limites digitados das classes', () => {
  assert.deepStrictEqual(Array.from(M._cortes('100; 250,5;1.000')), [100, 250.5, 1000]);
  for (const t of ['', ' ; ', 'a; 2', '2; 1', '1; 1', '1;2;3;4;5;6;7;8;9']) assert.throws(() => M._cortes(t), { message: /limites/ }, t);
});

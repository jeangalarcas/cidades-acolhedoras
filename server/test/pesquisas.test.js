const test = require('node:test');
const assert = require('node:assert');
const P = require('../pesquisas');

const REAIS = ['insc_imob', 'area', 'dono'];
const C = (k = {}) => Object.assign({ nome: ' Imóveis ', camada: 'mun:1', campos: [{ rotulo: 'Inscrição', campo: 'insc_imob', modo: 'igual' }], colunas: [{ campo: 'area' }] }, k);
const erro = (f, status, trecho) => assert.throws(f, e => e.status === status && e.message.includes(trecho) || assert.fail(e.status + ' ' + e.message));

test('configuração: campo de busca ligado ao campo real; sem nome na tela, vale o do campo', () => {
  assert.deepStrictEqual(P.conferir(C(), REAIS), { nome: 'Imóveis', camada: 'mun:1', campos: [{ rotulo: 'Inscrição', campo: 'insc_imob', modo: 'igual' }], colunas: [{ rotulo: 'area', campo: 'area' }] });
  assert.strictEqual(P.conferir(C({ colunas: [{ campo: 'atributos.x' }] }), ['insc_imob', 'atributos.x']).colunas[0].rotulo, 'x');
});

test('configuração: recusa o que não está na camada, o modo desconhecido e as listas vazias ou longas', () => {
  const cp = C().campos[0], n = (q, v) => Array.from({ length: q }, () => v);
  for (const x of ['', 'x', 'y'.repeat(81), null, {}, { toString: 1 }]) erro(() => P.conferir(C({ nome: x }), REAIS), 400, 'nome de 2 a 80');
  erro(() => P.conferir(null, REAIS), 400, 'nome de 2 a 80');
  for (const x of [undefined, [], 'x', {}]) { erro(() => P.conferir(C({ campos: x }), REAIS), 400, 'pelo menos um campo de busca'); erro(() => P.conferir(C({ colunas: x }), REAIS), 400, 'pelo menos um campo no resultado'); }
  for (const x of [null, 'insc_imob', {}, { campo: 'outro' }, { campo: ['insc_imob'] }, { campo: "area' or 1=1" }]) { erro(() => P.conferir(C({ campos: [Object(x) === x ? Object.assign({ modo: 'igual' }, x) : x] }), REAIS), 400, 'a camada não tem o campo'); erro(() => P.conferir(C({ colunas: [x] }), REAIS), 400, 'a camada não tem o campo'); }
  for (const m of [undefined, 'x', 'toString', ['igual', 'x']]) erro(() => P.conferir(C({ campos: [{ campo: 'area', modo: m }] }), REAIS), 400, 'modo de busca inválido em “area”');
  assert.strictEqual(P.conferir(C({ campos: n(10, cp), colunas: n(12, cp) }), REAIS).colunas.length, 12);
  erro(() => P.conferir(C({ campos: n(11, cp) }), REAIS), 400, 'até 10 campos'); erro(() => P.conferir(C({ colunas: n(13, cp) }), REAIS), 400, 'até 12 campos');
});

test('condições: os valores vão por parâmetro, o vazio não filtra e % e _ são texto', () => {
  const roda = (campos, valores) => { const ps = []; const cs = P.condicoes(campos, valores, c => 't.' + c, v => '$' + ps.push(v)); return [cs, ps]; };
  const F = (...ms) => ms.map((modo, i) => ({ rotulo: 'R' + i, campo: 'c' + i, modo }));
  assert.deepStrictEqual(roda(F('igual', 'contem', 'comeca'), [' a_%\\ ', 'a_%\\', 'a_%\\'])[1], ['a_%\\', '%a\\_\\%\\\\%', 'a\\_\\%\\\\%']);
  const [cs, ps] = roda(F('contem', 'faixa', 'igual'), ['', { de: '1.234,5', ate: '2000.5' }, 'X']);
  assert.deepStrictEqual([cs.length, ps], [3, [1234.5, 2000.5, 'X']]); assert.ok(cs[0].endsWith('>= $1::numeric') && cs[1].endsWith('<= $2::numeric'), cs.join(' | '));
  assert.deepStrictEqual(roda(F('faixa'), [{ ate: 0 }])[1], [0]);
  assert.deepStrictEqual(['1.000', '1.234.567', '1.5', '1.0005', '-1.000', '0.500', 1.234].map(P.numero), [1000, 1234567, 1.5, 1.0005, -1000, 0.5, 1.234], 'ponto a cada três algarismos é milhar, como na tela');
  const pedidos = []; P.condicoes(F('contem', 'faixa', 'igual'), ['', {}, 'x'], c => pedidos.push(c) && c, () => '$1'); assert.deepStrictEqual(pedidos, ['c2'], 'campo vazio não entra no SQL: um parâmetro sem uso é erro no PostgreSQL');
  for (const v of [['', {}], [null, null], [' ', { de: '', ate: ' ' }], [{ a: 1 }, 'x']]) erro(() => roda(F('contem', 'faixa'), v), 400, 'preencha pelo menos um campo');
  for (const v of [undefined, 'a', [], ['a', 'b']]) erro(() => roda(F('contem'), v), 400, 'a pesquisa mudou');
  erro(() => roda(F('faixa'), [{ de: '3', ate: '2' }]), 400, 'em “R0”, o valor inicial é maior'); erro(() => roda(F('faixa'), [{ de: 'abc' }]), 400, 'número inválido: abc');
});

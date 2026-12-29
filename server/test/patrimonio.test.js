const test = require('node:test');
const assert = require('node:assert');
const P = require('../patrimonio');

const HOJE = '2026-12-28', erro = (f, trecho) => assert.throws(f, e => (e.status === 400 && e.message.includes(trecho)) || assert.fail(e.status + ' ' + e.message));
let n = 0; const ev = (tipo, data, k) => Object.assign({ id: ++n, tipo, data, fim: null, encerrado_em: null }, k);

test('bem: campos conferidos, com as recusas', () => {
  const b = P.conferirBem({ nome: '  Escola   Central ', finalidade_id: '3', categoria: 'uso_especial', codigo: ' 12 ', area_documental_m2: '1.234,5', matricula: '' });
  assert.deepStrictEqual(b, { nome: 'Escola Central', finalidade_id: 3, categoria: 'uso_especial', codigo: '12', matricula: null, endereco: null, area_documental_m2: 1234.5, observacao: null });
  assert.strictEqual(P.conferirBem({ nome: 'ab', finalidade_id: 1 }).categoria, null);
  for (const [k, m] of [[{ nome: 'x' }, 'nome do bem'], [{ nome: 'x'.repeat(121) }, 'nome do bem'], [{ finalidade_id: 0 }, 'finalidade'], [{ finalidade_id: '1a' }, 'finalidade'], [{ categoria: 'particular' }, 'categoria'],
    [{ area_documental_m2: '-1' }, 'área'], [{ area_documental_m2: 'abc' }, 'área'], [{ codigo: 'x'.repeat(41) }, 'código'], [{ matricula: 'x'.repeat(121) }, 'matrícula'], [{ endereco: 'x'.repeat(201) }, 'endereço'], [{ observacao: 'x'.repeat(2001) }, 'observação']])
    erro(() => P.conferirBem(Object.assign({ nome: 'ab', finalidade_id: 1 }, k)), m);
  erro(() => P.conferirBem(null), 'nome do bem');
});

test('evento: campos conferidos; prazo só na utilidade pública e na concessão', () => {
  const e = P.conferirEvento({ tipo: 'concessao', data: '2026-01-10', fim: '2036-01-09', forma: ' Concessão de uso ', ato: 'Contrato 5/2026', valor: '1500', parte: ' Fulano ' }, HOJE);
  assert.deepStrictEqual(e, { tipo: 'concessao', data: '2026-01-10', fim: '2036-01-09', forma: 'Concessão de uso', ato: 'Contrato 5/2026', valor: 1500, parte: 'Fulano', observacao: null });
  assert.strictEqual(P.conferirEvento({ tipo: 'incorporacao', data: HOJE, ato: 'Lei 1' }, HOJE).fim, null);
  for (const [b, m] of [[null, 'tipo do registro'], [{ tipo: 'venda' }, 'tipo do registro'], [{ tipo: 'incorporacao' }, 'data'], [{ tipo: 'incorporacao', data: '2026-02-30' }, 'data'], [{ tipo: 'incorporacao', data: '2026-12-29' }, 'futuro'], [{ tipo: 'incorporacao', data: '1499-12-31' }, 'data'],
    [{ tipo: 'incorporacao', data: HOJE }, 'ato'], [{ tipo: 'incorporacao', data: HOJE, ato: 'Lei', fim: '2027-01-01' }, 'prazo'], [{ tipo: 'concessao', data: HOJE, ato: 'C', fim: '2026-12-27' }, 'prazo'], [{ tipo: 'concessao', data: HOJE, ato: 'C', fim: 'x' }, 'prazo'], [{ tipo: 'concessao', data: HOJE, ato: 'C', valor: 'x' }, 'valor']])
    erro(() => P.conferirEvento(b, HOJE), m);
});

test('situação: sai da ordem das datas, não da ordem do registro', () => {
  const s = (...l) => P.situacaoDe(l, HOJE);
  assert.deepStrictEqual(s(), { situacao: 'sem_registro', concedido: false, vence_em: null });
  assert.strictEqual(s(ev('incorporacao', '2000-01-01')).situacao, 'incorporado');
  assert.strictEqual(s(ev('desincorporacao', '2010-01-01'), ev('incorporacao', '2000-01-01')).situacao, 'desincorporado');
  assert.strictEqual(s(ev('incorporacao', '2000-01-01'), ev('desincorporacao', '2010-01-01'), ev('incorporacao', '2020-01-01')).situacao, 'incorporado');
  assert.strictEqual(s(ev('utilidade_publica', '2026-01-01', { fim: '2031-01-01' })).situacao, 'utilidade_publica');
  assert.strictEqual(s(ev('utilidade_publica', '2020-01-01', { fim: '2025-01-01' })).situacao, 'sem_registro');            // venceu
  assert.strictEqual(s(ev('utilidade_publica', '2020-01-01', { encerrado_em: '2021-01-01' })).situacao, 'sem_registro');   // revogada
  assert.strictEqual(s(ev('utilidade_publica', '2020-01-01'), ev('incorporacao', '2021-01-01')).situacao, 'incorporado');  // declarada e depois desapropriada
  assert.strictEqual(s(ev('utilidade_publica', '2020-01-01'), ev('incorporacao', '2021-01-01'), ev('desincorporacao', '2022-01-01')).situacao, 'desincorporado');   // a declaração já cumpriu o fim dela
  assert.strictEqual(s(ev('incorporacao', '2000-01-01'), ev('desincorporacao', '2010-01-01'), ev('utilidade_publica', '2020-01-01')).situacao, 'utilidade_publica');
});

test('concessão: vale até o prazo, inclusive no último dia, ou até ser encerrada', () => {
  const inc = ev('incorporacao', '2000-01-01'), s = (...l) => P.situacaoDe([inc, ...l], HOJE);
  assert.deepStrictEqual(s(ev('concessao', '2020-01-01', { fim: HOJE })), { situacao: 'incorporado', concedido: true, vence_em: HOJE });
  assert.deepStrictEqual(s(ev('concessao', '2020-01-01', { fim: '2026-12-27' })), { situacao: 'incorporado', concedido: false, vence_em: null });
  assert.deepStrictEqual(s(ev('concessao', '2020-01-01')), { situacao: 'incorporado', concedido: true, vence_em: null });
  assert.strictEqual(s(ev('concessao', '2020-01-01', { encerrado_em: HOJE })).concedido, false);
  assert.strictEqual(s(ev('concessao', '2020-01-01', { fim: '2030-01-01' }), ev('concessao', '2021-01-01', { fim: '2028-01-01' })).vence_em, '2028-01-01');   // a que vence antes
});

test('sequência: registros que se contradizem são recusados', () => {
  const inc = ev('incorporacao', '2000-01-01'), v = (...l) => () => P.situacaoDe(l, HOJE);
  erro(v(inc, ev('incorporacao', '2001-01-01')), 'já estava incorporado');
  erro(v(ev('desincorporacao', '2001-01-01')), 'não estava incorporado');
  erro(v(ev('concessao', '1999-01-01'), inc), 'não estava incorporado');
  erro(v(inc, ev('utilidade_publica', '2001-01-01')), 'já estava incorporado');
  erro(v(inc, ev('concessao', '2005-01-01', { fim: '2015-01-01' }), ev('desincorporacao', '2010-01-01')), 'concessão');
  P.situacaoDe([inc, ev('concessao', '2005-01-01', { fim: '2015-01-01', encerrado_em: '2010-01-01' }), ev('desincorporacao', '2010-01-01')], HOJE);
  P.situacaoDe([inc, ev('desincorporacao', '2000-01-01')], HOJE);              // no mesmo dia vale a ordem do registro
});

test('finalidade e geometria', () => {
  assert.deepStrictEqual(P.conferirFinalidade({ nome: ' Saúde ', cor: '#AB12cd' }), { nome: 'Saúde', cor: '#ab12cd' });
  erro(() => P.conferirFinalidade({ nome: 'x', cor: '#000000' }), 'nome da finalidade'); erro(() => P.conferirFinalidade({ nome: 'Saúde', cor: 'red' }), 'cor');
  const pol = { type: 'Polygon', coordinates: [[[-51, -29], [-51, -28.9], [-50.9, -28.9], [-51, -29]]] };
  assert.strictEqual(P.geoDe({ type: 'Feature', geometry: pol, properties: { x: 1 } }), JSON.stringify(pol)); assert.strictEqual(P.geoDe({ type: 'Point', coordinates: [-51, -29], extra: 1 }), '{"type":"Point","coordinates":[-51,-29]}');
  for (const g of [null, {}, { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, { type: 'Point', coordinates: 'x' }, { type: 'Point', coordinates: ['a', 1] }]) erro(() => P.geoDe(g), 'no mapa');
  erro(() => P.geoDe({ type: 'Polygon', coordinates: [Array(20001).fill([1, 2])] }), 'vértices demais');
});

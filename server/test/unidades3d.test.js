/**
 * Unidades por pavimento e cena 3D (F058) — regras (node --test). Sem banco: as rotas são conferidas no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const U = require('../unidades3d');

test('pavimento: 1 é o térreo; subsolos negativos; zero e fora da faixa recusados', () => {
  assert.strictEqual(U.conferirPavimento('3'), 3);
  assert.strictEqual(U.conferirPavimento(-2), -2);
  assert.strictEqual(U.conferirPavimento(99), 99);
  for (const v of [0, '0', 100, -6, 2.5, '', null, 'térreo']) assert.throws(() => U.conferirPavimento(v), /pavimento inválido/);
  assert.deepStrictEqual([1, 4, -1].map(U.nomePavimento), ['térreo', '4º pavimento', '1º subsolo']);
});

test('conferirUnidade: campos, limpeza e recusas; parcial só o que veio', () => {
  assert.deepStrictEqual(U.conferirUnidade({ pavimento: '5', identificacao: '  Apto   501 ', tipo: 'apartamento', inscricao: ' 01.02.0003 ', area_privativa_m2: '72,5', observacao: '' }),
    { pavimento: 5, identificacao: 'Apto 501', tipo: 'apartamento', inscricao: '01.02.0003', area_privativa_m2: 72.5, observacao: null });
  assert.deepStrictEqual(U.conferirUnidade({ tipo: 'loja' }, true), { tipo: 'loja' });
  assert.deepStrictEqual(U.conferirUnidade({ area_privativa_m2: '' }, true), { area_privativa_m2: null });
  for (const [c, m] of [[{ pavimento: 1, identificacao: '', tipo: 'loja' }, /identificação/], [{ pavimento: 1, identificacao: 'x'.repeat(41), tipo: 'loja' }, /identificação/],
                        [{ pavimento: 1, identificacao: 'A', tipo: 'hotel' }, /tipo/], [{ pavimento: 1, identificacao: 'A', tipo: 'loja', area_privativa_m2: 0 }, /área/],
                        [{ pavimento: 1, identificacao: 'A', tipo: 'loja', inscricao: '9'.repeat(41) }, /inscrição/], [{ pavimento: 1, identificacao: 'A', tipo: 'loja', observacao: 'x'.repeat(501) }, /observação/]])
    assert.throws(() => U.conferirUnidade(c), m);
});

test('conferirGeometria: polígono ou multipolígono válido em graus; vazio é sem contorno próprio', () => {
  const q = [[[-51.1, -29.1], [-51.09, -29.1], [-51.09, -29.09], [-51.1, -29.1]]];
  assert.strictEqual(U.conferirGeometria(null), null);
  assert.strictEqual(U.conferirGeometria(''), null);
  assert.deepStrictEqual(JSON.parse(U.conferirGeometria({ type: 'Polygon', coordinates: q })), { type: 'Polygon', coordinates: q });
  assert.strictEqual(JSON.parse(U.conferirGeometria({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [q] } })).type, 'MultiPolygon');
  assert.strictEqual(JSON.parse(U.conferirGeometria(JSON.stringify({ type: 'Polygon', coordinates: q }))).type, 'Polygon');
  for (const [g, m] of [[{ type: 'LineString', coordinates: q[0] }, /polígono/], [{ type: 'Polygon', coordinates: [[[0, 0], [1, 1], [0, 0]]] }, /3 vértices/],
                        [{ type: 'Polygon', coordinates: [[[0, 0], [200, 1], [1, 2], [0, 0]]] }, /coordenada/], ['{x', /GeoJSON/],
                        [{ type: 'Polygon', coordinates: [Array.from({ length: 2001 }, (_, i) => [i / 1e4, Math.sin(i) / 1e3])] }, /vértices/]])
    assert.throws(() => U.conferirGeometria(g), m);
});

test('altura do pavimento e faixa de cada pavimento na cena', () => {
  assert.strictEqual(U.conferirAltura('2,85'), 2.85);
  for (const v of ['', 1.9, 10.5, 'alto']) assert.throws(() => U.conferirAltura(v), /altura do pavimento/);
  assert.deepStrictEqual(U.faixa(1, 3), { base: 0, topo: 3 });
  assert.deepStrictEqual(U.faixa(4, 2.85), { base: 8.55, topo: 11.4 });
  assert.strictEqual(U.faixa(-1, 3), null);
  assert.strictEqual(U.pavimentosDe('12', null), 12);
  assert.strictEqual(U.pavimentosDe(null, null), 1);
  assert.strictEqual(U.pavimentosDe('3', 5), 5, 'unidade acima do número cadastrado: a cena mostra até ela');
});

test('gerar unidades em série pelo modelo', () => {
  const l = U.gerar({ pav_de: 2, pav_ate: 4, por_pavimento: 2, modelo: 'Apto {p}{nn}', tipo: 'apartamento' }, 4);
  assert.deepStrictEqual(l.map(u => u.pavimento + ':' + u.identificacao), ['2:Apto 201', '2:Apto 202', '3:Apto 301', '3:Apto 302', '4:Apto 401', '4:Apto 402']);
  assert.ok(l.every(u => u.tipo === 'apartamento'));
  assert.deepStrictEqual(U.gerar({ pav_de: -1, pav_ate: 1, por_pavimento: 1, modelo: 'Box {p}-{n}', tipo: 'garagem' }, 3).map(u => u.identificacao), ['Box S1-1', 'Box 1-1']);
  assert.deepStrictEqual(U.gerar({ pav_de: 1, pav_ate: 1, por_pavimento: 3, tipo: 'loja' }, 1).map(u => u.identificacao), ['101', '102', '103']);
  for (const [b, m] of [[{ pav_de: 3, pav_ate: 2, por_pavimento: 1, tipo: 'loja' }, /final/], [{ pav_de: 1, pav_ate: 5, por_pavimento: 1, tipo: 'loja' }, /tem 4 pavimento/],
                        [{ pav_de: 1, pav_ate: 2, por_pavimento: 0, tipo: 'loja' }, /por pavimento/], [{ pav_de: 1, pav_ate: 2, por_pavimento: 2, tipo: 'loja', modelo: 'Sala' }, /\{n\}/],
                        [{ pav_de: 1, pav_ate: 1, por_pavimento: 2, tipo: 'loja', modelo: 'Sala {p}' }, /\{n\}/], [{ pav_de: 1, pav_ate: 2, por_pavimento: 1, tipo: 'x' }, /tipo/]])
    assert.throws(() => U.gerar(b, 4), m);
  assert.throws(() => U.gerar({ pav_de: 1, pav_ate: 99, por_pavimento: 6, tipo: 'loja', modelo: '{p}-{n}' }, 99), /no máximo 500/);
  assert.strictEqual(U.gerar({ pav_de: 1, pav_ate: 2, por_pavimento: 2, tipo: 'loja', modelo: 'Sala {n}' }, 4).length, 4, 'mesmo nome em pavimentos diferentes é aceito');
});

test('grupos de uso: três cores e todo tipo num grupo', () => {
  assert.strictEqual(Object.keys(U.GRUPOS).length, 3);
  Object.keys(U.TIPOS).forEach(t => assert.ok(Object.values(U.GRUPOS).some(g => g.tipos.includes(t)), t));
  assert.deepStrictEqual(['apartamento', 'loja', 'garagem'].map(U.grupoDe), ['residencial', 'comercial', 'outros']);
});

test('plano 3D: cada pavimento desenhado uma vez, sem sobreposição', () => {
  const r = t => t.map(x => [x.tipo, x.de, x.ate, x.base, x.topo, x.unidades.map(u => u.id).join(','), x.resto]);
  assert.deepStrictEqual(r(U.planoDaEdificacao(3, 3, [])), [['vazio', 1, 3, 0, 9, '', false]], 'sem unidade: um bloco só');
  assert.deepStrictEqual(r(U.planoDaEdificacao(6, 3, [
    { id: 1, pavimento: 2, propria: false }, { id: 2, pavimento: 2, propria: false }, { id: 3, pavimento: 3, propria: true },
    { id: 4, pavimento: 4, propria: true }, { id: 5, pavimento: 4, propria: false }, { id: 6, pavimento: -1, propria: false }])), [
    ['vazio', 1, 1, 0, 3, '', false], ['fatia', 2, 2, 3, 6, '1,2', false], ['propria', 3, 3, 6, 9, '3', false], ['vazio', 3, 3, 6, 9, '', true],
    ['propria', 4, 4, 9, 12, '4', false], ['fatia', 4, 4, 9, 12, '5', true], ['vazio', 5, 6, 12, 18, '', false]]);
  assert.deepStrictEqual(r(U.planoDaEdificacao(1, 2.85, [{ id: 7, pavimento: -2, propria: false }])), [['vazio', 1, 1, 0, 2.85, '', false]], 'subsolo não aparece');
});

test('limites que as rotas usam', () => {
  assert.strictEqual(U.conferirUnidade({ area_privativa_m2: '10,126' }, true).area_privativa_m2, 10.13);
  assert.throws(() => U.conferirGeometria({ type: 'Polygon', coordinates: [[[-51, 90.5], [-51, -29], [-50, -29], [-51, 90.5]]] }), /coordenada inválida/);
  assert.strictEqual(U.ALTURA_PADRAO, 3, 'altura de partida, só para desenhar');
  assert.strictEqual(U.faixa(0, 3), null);
  assert.strictEqual(U.pavimentosDe('100', null), 1, 'texto fora de 1..99 vale 1');
  assert.throws(() => U.gerar({ pav_de: 1, pav_ate: 1, por_pavimento: 51, tipo: 'loja' }, 4), /de 1 a 50/);
  assert.throws(() => U.gerar({ pav_de: 1, pav_ate: 1, por_pavimento: 1, tipo: 'loja', modelo: 'Sala {p}' }, 4), /\{n\}/);
  assert.deepStrictEqual(U.gerar({ pav_de: 1, pav_ate: 1, por_pavimento: 1, tipo: 'loja', modelo: 'Loja {n}' }, 1), [{ pavimento: 1, tipo: 'loja', identificacao: 'Loja 1' }]);
});

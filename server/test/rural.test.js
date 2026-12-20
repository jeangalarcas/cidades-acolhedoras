// Cadastro rural e ITR (server/itr.js): faixas, alíquotas, categorias do VTN e o cálculo (Lei nº 9.393/1996, arts. 10 e 11)
const test = require('node:test');
const assert = require('node:assert');
const I = require('../itr');

const e400 = (fn, re) => assert.throws(fn, x => x.status === 400 && re.test(x.message), 'esperava erro 400 ' + re);
const perto = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, a + ' ≠ ' + b);
// faixas e alíquotas de EXEMPLO, só para o teste (o sistema não traz tabela nenhuma)
const CFG = I.conferirConfig({ faixas_area: [{ de: 0, ate: 50 }, { de: 50, ate: 200 }, { de: 200, ate: null }], faixas_gu: [{ de: 0, ate: 30 }, { de: 30, ate: 80 }, { de: 80, ate: 100 }],
  aliquotas: [['1', '0,5', '0,1'], ['2', '1', '0,2'], ['3', '1,5', null]], valor_minimo: '10', base_legal: ' Lei de teste ' });
const CAT = { lav: { id: 1, nome: 'Lavoura', vtn_ha: 20000, tributavel: true, aproveitavel: true, utilizada: true },
              pas: { id: 2, nome: 'Pastagem nativa sem uso', vtn_ha: 10000, tributavel: true, aproveitavel: true, utilizada: false },
              app: { id: 3, nome: 'APP', vtn_ha: 5000, tributavel: false, aproveitavel: false, utilizada: false },
              ben: { id: 4, nome: 'Benfeitorias', vtn_ha: 0, tributavel: true, aproveitavel: false, utilizada: false } };

test('faixas: contíguas, começando em 0, só a última sem fim', () => {
  assert.deepStrictEqual(CFG.faixas_area, [{ de: 0, ate: 50 }, { de: 50, ate: 200 }, { de: 200, ate: null }]);
  assert.deepStrictEqual(CFG.aliquotas, [[1, 0.5, 0.1], [2, 1, 0.2], [3, 1.5, null]]);
  assert.strictEqual(CFG.valor_minimo, 10); assert.strictEqual(CFG.base_legal, 'Lei de teste');
  e400(() => I.conferirFaixas([], 'área'), /ao menos uma/);
  e400(() => I.conferirFaixas([{ de: 1, ate: 5 }], 'área'), /começa em 0/);
  e400(() => I.conferirFaixas([{ de: 0, ate: 50 }, { de: 60, ate: 100 }], 'área'), /seguidas/);
  e400(() => I.conferirFaixas([{ de: 0, ate: null }, { de: 50, ate: 100 }], 'área'), /só a última/);
  e400(() => I.conferirFaixas([{ de: 0, ate: 0 }], 'área'), /maior que o início/);
  e400(() => I.conferirFaixas([{ de: 0, ate: 120 }], 'grau de utilização', 100), /passa de 100/);
  e400(() => I.conferirConfig(Object.assign({}, CFG, { aliquotas: [['101']] })), /alíquota inválida/);
  e400(() => I.conferirConfig(Object.assign({}, CFG, { valor_minimo: '-1' })), /valor mínimo/);
});

test('faixa de um valor: mais de "de" até "ate"; a primeira inclui o 0', () => {
  const f = CFG.faixas_gu;
  assert.deepStrictEqual([0, 30, 30.01, 80, 80.5, 100].map(v => I.faixaDe(v, f)), [0, 0, 1, 1, 2, 2]);
  assert.strictEqual(I.faixaDe(101, f), -1); assert.strictEqual(I.faixaDe(null, f), -1);
  assert.deepStrictEqual([0, 50, 50.0001, 200, 99999].map(v => I.faixaDe(v, CFG.faixas_area)), [0, 0, 1, 1, 2]);
});

test('categoria: VTN por hectare e utilizada ⇒ aproveitável ⇒ tributável', () => {
  assert.deepStrictEqual(I.conferirCategoria({ nome: ' Lavoura  temporária ', vtn_ha: '15.000,50', tributavel: true, aproveitavel: true, utilizada: true, cor: '#33aa33' }),
    { nome: 'Lavoura temporária', vtn_ha: 15000.5, tributavel: true, aproveitavel: true, utilizada: true, cor: '#33aa33', fonte: null, observacao: null });
  e400(() => I.conferirCategoria({ nome: 'x', vtn_ha: '10', tributavel: false, aproveitavel: true }), /aproveitável tem de ser tributável/);
  e400(() => I.conferirCategoria({ nome: 'x', vtn_ha: '10', tributavel: true, utilizada: true }), /utilizada tem de ser aproveitável/);
  e400(() => I.conferirCategoria({ nome: 'x' }), /valor da terra nua/);
  e400(() => I.conferirCategoria({ nome: '', vtn_ha: 1 }), /nome/);
  e400(() => I.conferirCategoria({ nome: 'x', vtn_ha: 1, cor: 'verde' }), /cor/);
});

test('cálculo: áreas, GU, VTN, VTNt, alíquota e imposto', () => {
  // 100 ha: 40 lavoura, 30 pastagem sem uso, 20 APP, 10 benfeitorias
  const r = I.calcular({ area_total_ha: 100, partes: [{ categoria: CAT.lav, area_ha: 25 }, { categoria: CAT.pas, area_ha: 30 }, { categoria: CAT.app, area_ha: 20 }, { categoria: CAT.ben, area_ha: 10 }, { categoria: CAT.lav, area_ha: 15 }], config: CFG });
  const vtn = 40 * 20000 + 30 * 10000 + 20 * 5000;           // 1.200.000
  assert.strictEqual(r.area_tributavel_ha, 80); assert.strictEqual(r.area_aproveitavel_ha, 70); assert.strictEqual(r.area_utilizada_ha, 40);
  perto(r.gu_pct, 57.14); assert.strictEqual(r.vtn, vtn); assert.strictEqual(r.vtnt, vtn * 80 / 100);
  assert.deepStrictEqual([r.faixa_area.indice, r.faixa_gu.indice, r.aliquota_pct], [1, 1, 1]);         // 100 ha e GU 57%
  assert.strictEqual(r.itr, 9600); assert.strictEqual(r.minimo_aplicado, false); assert.deepStrictEqual(r.avisos, []);
  assert.deepStrictEqual(r.por_categoria.map(c => [c.nome, c.area_ha, c.vtn]), [['Lavoura', 40, 800000], ['Pastagem nativa sem uso', 30, 300000], ['APP', 20, 100000], ['Benfeitorias', 10, 0]]);
});

test('cálculo: sem área aproveitável, sem uso do solo, mínimo e configuração faltando', () => {
  // só APP: sem área aproveitável → faixa de GU mais alta; alíquota 0,1% em até 50 ha
  const s = I.calcular({ area_total_ha: 10, partes: [{ categoria: CAT.app, area_ha: 10 }], config: CFG });
  assert.strictEqual(s.gu_pct, null); assert.strictEqual(s.faixa_gu.indice, 2); assert.strictEqual(s.vtnt, 0); assert.strictEqual(s.itr_calculado, 0);
  assert.strictEqual(s.itr, 10); assert.strictEqual(s.minimo_aplicado, true);
  assert.match(s.avisos.join(' '), /art\. 11, § 1º/); assert.match(s.avisos.join(' '), /valor mínimo/);
  // parte do imóvel sem uso do solo
  const p = I.calcular({ area_total_ha: 50, partes: [{ categoria: CAT.lav, area_ha: 30 }], config: CFG });
  assert.strictEqual(p.area_sem_uso_ha, 20); assert.match(p.avisos[0], /^20 ha do imóvel não têm uso do solo/);
  assert.strictEqual(p.vtnt, 30 * 20000 * 30 / 50); assert.strictEqual(p.gu_pct, 100); assert.strictEqual(p.aliquota_pct, 0.1);
  // faixa sem alíquota
  const n = I.calcular({ area_total_ha: 300, partes: [{ categoria: CAT.lav, area_ha: 300 }], config: CFG });
  assert.strictEqual(n.aliquota_pct, null); assert.strictEqual(n.itr, null); assert.match(n.avisos.join(' '), /não há alíquota cadastrada/);
  // sem configuração
  const z = I.calcular({ area_total_ha: 10, partes: [{ categoria: CAT.lav, area_ha: 10 }], config: null });
  assert.strictEqual(z.vtn, 200000); assert.strictEqual(z.itr, null); assert.match(z.avisos.join(' '), /não foram cadastradas/);
  // sem mínimo cadastrado, vale o calculado
  const m = I.calcular({ area_total_ha: 10, partes: [{ categoria: CAT.app, area_ha: 10 }], config: Object.assign({}, CFG, { valor_minimo: null }) });
  assert.strictEqual(m.itr, 0); assert.strictEqual(m.minimo_aplicado, false);
});

// Planta de Valores, etapa 5: potencial construtivo e outorga onerosa (server/potencial.js); coeficiente básico na zona (viabilidade.js)
const test = require('node:test');
const assert = require('node:assert');
const PT = require('../potencial');
const V = require('../viabilidade');

const e400 = (fn, re) => assert.throws(fn, x => x.status === 400 && re.test(x.message), 'esperava erro 400 ' + re);

test('potencial construtivo: áreas, área passível de aquisição e pavimentos', () => {
  const p = PT.potencial(400, { coef_aproveitamento_basico: 1, coef_aproveitamento: 2.5, taxa_ocupacao_pct: 60, pavimentos_max: 8, altura_max_m: 24 });
  assert.deepStrictEqual(p, { area_lote: 400, ca_basico: 1, ca_maximo: 2.5, taxa_ocupacao_pct: 60, area_basica: 400, area_maxima: 1000, area_adquirivel: 600, projecao_max: 240,
                              pavimentos_estimados: 5, pavimentos_limitado: false, pavimentos_max: 8, altura_max_m: 24, avisos: [] });   // 1000 ÷ 240 = 4,17 → 5
  // divisão exata não sobe um pavimento
  assert.strictEqual(PT.potencial(500, { coef_aproveitamento: 3, taxa_ocupacao_pct: 50 }).pavimentos_estimados, 6);
  // limitado ao máximo da zona
  const l = PT.potencial(400, { coef_aproveitamento: 4, taxa_ocupacao_pct: 50, pavimentos_max: 6 });
  assert.strictEqual(l.pavimentos_estimados, 6); assert.strictEqual(l.pavimentos_limitado, true); assert.match(l.avisos.join(' '), /limitado ao máximo da zona \(6\)/);
  // exatamente o máximo da zona: não é limitado
  const ig = PT.potencial(400, { coef_aproveitamento: 3, taxa_ocupacao_pct: 50, pavimentos_max: 6 });
  assert.strictEqual(ig.pavimentos_estimados, 6); assert.strictEqual(ig.pavimentos_limitado, false); assert.deepStrictEqual(ig.avisos, ['a zona não tem coeficiente de aproveitamento básico cadastrado']);
  // básico maior que o máximo nunca dá área negativa
  assert.strictEqual(PT.potencial(100, { coef_aproveitamento_basico: 2, coef_aproveitamento: 1 }).area_adquirivel, 0);
  // sem parâmetro: avisa e não calcula
  const s = PT.potencial(300, { coef_aproveitamento: 2 });
  assert.strictEqual(s.area_basica, null); assert.strictEqual(s.area_adquirivel, null); assert.strictEqual(s.area_maxima, 600); assert.strictEqual(s.pavimentos_estimados, null);
  assert.deepStrictEqual(s.avisos, ['a zona não tem coeficiente de aproveitamento básico cadastrado', 'a zona não tem taxa de ocupação cadastrada: os pavimentos não são estimados']);
  assert.match(PT.potencial(null, {}).avisos[0], /sem a área do lote/);
  assert.strictEqual(PT.potencial(300, null).avisos.length, 3);
});

test('outorga: confere a fórmula e os nomes permitidos', () => {
  const o = PT.conferirOutorga({ formula: 'area_adquirivel × vu × 0,3', base_legal: ' Lei nº 1/2020 ', observacao: '' });
  assert.deepStrictEqual(o, { formula: 'area_adquirivel × vu × 0,3', base_legal: 'Lei nº 1/2020', observacao: null, nomes: ['area_adquirivel', 'vu'] });
  e400(() => PT.conferirOutorga({ formula: 'area_adquirivel × fator_x' }), /nome que não existe: fator_x/);
  e400(() => PT.conferirOutorga({ formula: 'vu × (2' }), /fórmula:/);
  e400(() => PT.conferirOutorga({ formula: '  ' }), /informe a fórmula/);
  e400(() => PT.conferirOutorga(null), /envie/);
});

test('outorga: valor pela fórmula; sem fórmula ou sem valor, o motivo', () => {
  const v = { area_lote: 400, ca_basico: 1, ca_maximo: 2.5, area_basica: 400, area_maxima: 1000, area_adquirivel: 600, vu: 3066.67, valor_total: 1226666.67, valor_secao: null };
  assert.deepStrictEqual(PT.calcularOutorga({ formula: 'area_adquirivel × vu ÷ ca_basico × 0,5' }, v), { valor: 920001, aviso: null });   // 600 × 3066,67 ÷ 1 × 0,5
  assert.deepStrictEqual(PT.calcularOutorga({ formula: 'min(area_adquirivel; 100) × 10' }, v), { valor: 1000, aviso: null });
  assert.match(PT.calcularOutorga(null, v).aviso, /não foi configurada/);
  assert.match(PT.calcularOutorga({ formula: 'area_adquirivel × valor_secao' }, v).aviso, /falta o valor de valor do m² da seção/);
  assert.match(PT.calcularOutorga({ formula: 'area_adquirivel × vu' }, Object.assign({}, v, { area_adquirivel: null })).aviso, /área passível de aquisição/);
  assert.match(PT.calcularOutorga({ formula: 'vu − valor_total' }, v).aviso, /negativo/);
  assert.match(PT.calcularOutorga({ formula: 'vu ÷ (ca_basico − 1)' }, v).aviso, /divisão por zero/);
});

test('zona: coeficiente de aproveitamento básico, nunca maior que o máximo', () => {
  assert.ok(V.PARAMETROS.some(d => d.chave === 'coef_aproveitamento_basico'));
  assert.deepStrictEqual(V.conferirRegra({ sigla: 'zc', parametros: { coef_aproveitamento: '3', coef_aproveitamento_basico: '1,5' } }).parametros, { coef_aproveitamento: 3, coef_aproveitamento_basico: 1.5 });
  assert.deepStrictEqual(V.conferirRegra({ sigla: 'zc', parametros: { coef_aproveitamento_basico: '1' } }).parametros, { coef_aproveitamento_basico: 1 });
  assert.throws(() => V.conferirRegra({ sigla: 'zc', parametros: { coef_aproveitamento: '1', coef_aproveitamento_basico: '2' } }), /básico não pode ser maior que o máximo/);
});

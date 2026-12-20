// Planta de Valores, etapa 4: avaliação de imóvel (server/avaliacao.js) e o paradigma do avaliando (server/homogeneizacao.js)
const test = require('node:test');
const assert = require('node:assert');
const A = require('../avaliacao');
const H = require('../homogeneizacao');

const e400 = (fn, re) => assert.throws(fn, x => x.status === 400 && re.test(x.message), 'esperava erro 400 ' + re);
const perto = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, a + ' ≠ ' + b);

test('limites: padrão, critérios e faixas', () => {
  assert.deepStrictEqual(A.conferirLimite(null), { criterio: 'desvios', k: 2 });
  assert.deepStrictEqual(A.conferirLimite({ criterio: 'percentual', k: '30' }), { criterio: 'percentual', k: 30 });
  assert.deepStrictEqual(A.conferirLimite({ criterio: 'desvios', k: '1,5' }), { criterio: 'desvios', k: 1.5 });
  e400(() => A.conferirLimite({ criterio: 'mediana', k: 2 }), /critério/);
  e400(() => A.conferirLimite({ criterio: 'desvios', k: 0 }), /desvios padrão/);
  e400(() => A.conferirLimite({ criterio: 'desvios', k: 11 }), /desvios padrão/);
  e400(() => A.conferirLimite({ criterio: 'percentual', k: 101 }), /percentual/);
  e400(() => A.conferirLimite([1]), /formato/);
});

test('estatística: média, desvio amostral, coeficiente de variação e limites', () => {
  // 100, 110, 90, 200 → média 125; desvio = √(7700/3)
  const vs = [{ id: 1, v: 100 }, { id: 2, v: 110 }, { id: 3, v: 90 }, { id: 4, v: 200 }];
  const e = A.estatistica(vs, { criterio: 'desvios', k: 1 }), s = Math.sqrt(7700 / 3);
  assert.strictEqual(e.n, 4); perto(e.media, 125); perto(e.desvio, s); perto(e.cv, s / 125);
  perto(e.li, 125 - s); perto(e.ls, 125 + s); assert.strictEqual(e.minimo, 90); assert.strictEqual(e.maximo, 200);
  assert.deepStrictEqual(e.fora, [4]);
  const e2 = A.estatistica(vs, { criterio: 'desvios', k: 2 }); assert.deepStrictEqual(e2.fora, []);
  const p = A.estatistica(vs, { criterio: 'percentual', k: 20 });            // 100 a 150
  perto(p.li, 100); perto(p.ls, 150); assert.deepStrictEqual(p.fora, [3, 4]);   // 90 abaixo, 200 acima; 100 no limite fica
  const um = A.estatistica([{ id: 9, v: 50 }], null); assert.strictEqual(um.desvio, 0); assert.deepStrictEqual(um.fora, []);
  assert.strictEqual(A.estatistica([], null), null);
  assert.strictEqual(A.estatistica([{ id: 1, v: NaN }], null), null);
});

test('perímetro: raio e polígono', () => {
  assert.deepStrictEqual(A.conferirPerimetro({ tipo: 'raio', raio_m: '250' }), { tipo: 'raio', raio_m: 250 });
  e400(() => A.conferirPerimetro({ tipo: 'raio', raio_m: 5 }), /raio/);
  e400(() => A.conferirPerimetro({ tipo: 'raio', raio_m: 5001 }), /raio/);
  const q = [[-51, -29], [-51, -29.01], [-51.01, -29.01]];
  assert.deepStrictEqual(A.conferirPerimetro({ tipo: 'poligono', coordenadas: q }).coordenadas, q.concat([q[0]]));        // fecha
  assert.deepStrictEqual(A.conferirPerimetro({ tipo: 'poligono', coordenadas: q.concat([q[0]]) }).coordenadas, q.concat([q[0]])); // já fechado
  assert.deepStrictEqual(A.conferirPerimetro({ tipo: 'poligono', coordenadas: [q[0], q[0], q[1], q[2]] }).coordenadas, q.concat([q[0]])); // repetido
  e400(() => A.conferirPerimetro({ tipo: 'poligono', coordenadas: [q[0], q[1], q[1]] }), /3 vértices/);
  e400(() => A.conferirPerimetro({ tipo: 'poligono', coordenadas: [[-51, -29], [200, -29], [-51, -30]] }), /coordenada/);
  e400(() => A.conferirPerimetro({ tipo: 'circulo' }), /tipo de perímetro/);
  e400(() => A.conferirPerimetro(null), /perímetro/);
});

test('imóvel avaliado: tipo, área e características', () => {
  const a = A.conferirAvaliando({ tipo: ' Casa ', area_m2: '1.234,5', caracteristicas: { 'Idade aparente': 8, vazio: '', nulo: null, 'Conservação': ' Bom ' } });
  assert.deepStrictEqual(a, { tipo: 'Casa', area_m2: 1234.5, caracteristicas: { 'Idade aparente': 8, 'Conservação': 'Bom' }, observacao: null });
  e400(() => A.conferirAvaliando({ area_m2: 10 }), /tipo/);
  e400(() => A.conferirAvaliando({ tipo: 'lote', area_m2: 0 }), /área/);
  e400(() => A.conferirAvaliando({ tipo: 'lote', area_m2: 'x' }), /área/);
  e400(() => A.conferirAvaliando({ tipo: 'lote', area_m2: 10, caracteristicas: [1] }), /características/);
});

test('cálculo: quem entra, espúrias, descarte, valor e tendência', () => {
  const am = [
    { id: 1, situacao: 'validada', valor_unitario: 1000, vh: 1100, no_calculo: true },
    { id: 2, situacao: 'validada', valor_unitario: 1200, vh: 1200, no_calculo: true },
    { id: 3, situacao: 'validada', valor_unitario: 1400, vh: 1300, no_calculo: true },
    { id: 4, situacao: 'validada', valor_unitario: 3000, vh: 2600, no_calculo: true },     // fora de ±1 desvio
    { id: 5, situacao: 'pendente', valor_unitario: 900, vh: 950, no_calculo: false },     // fora do cálculo, com pendência
    { id: 6, situacao: 'validada', valor_unitario: 800, vh: null, erro_homogeneizacao: 'a amostra não tem "testada"', no_calculo: true },
    { id: 7, situacao: 'validada', valor_unitario: 1250, vh: 1250, no_calculo: true, problemas_tipologia: 'a amostra do tipo "Casa": "Idade aparente" é obrigatório' },
  ];
  const r = A.calcular({ amostras: am, limite: { criterio: 'desvios', k: 1 }, area_m2: 300 });
  assert.strictEqual(r.usadas, 5);                                                       // 1, 2, 3, 4, 7
  const v = [1100, 1200, 1300, 2600, 1250], m = v.reduce((a, b) => a + b) / 5;
  perto(r.estatistica.media, m); assert.deepStrictEqual(r.espurias, [4]);
  assert.strictEqual(r.valor_unitario, Math.round(m * 100) / 100); assert.strictEqual(r.valor_total, Math.round(m * 300 * 100) / 100);
  const it = id => r.itens.find(i => i.id === id);
  assert.strictEqual(it(5).usada, false); assert.strictEqual(it(6).usada, false); assert.strictEqual(it(4).espuria, true);
  assert.deepStrictEqual(it(5).pendencias.map(p => p.tipo), ['verificar']); assert.match(it(5).pendencias[0].texto, /fora do cálculo/);
  assert.deepStrictEqual(it(6).pendencias.map(p => p.tipo), ['homogeneizacao']);
  assert.deepStrictEqual(it(7).pendencias.map(p => p.tipo), ['campos']);
  assert.deepStrictEqual(it(4).pendencias.map(p => p.tipo), ['espuria']);
  assert.deepStrictEqual(r.pendencias.map(p => p.id), [4, 5, 6, 7]);
  // tendência dos homogeneizados pelos observados (as usadas)
  const xs = [1000, 1200, 1400, 3000, 1250], mx = xs.reduce((a, b) => a + b) / 5;
  const b = xs.reduce((s, x, i) => s + (x - mx) * (v[i] - m), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  perto(r.tendencia.b, b, 1e-9); perto(r.tendencia.a, m - b * mx, 1e-6); assert.strictEqual(r.tendencia.n, 5);

  // descartada a espúria: sai da estatística, continua listada e mostra que estava fora dos limites
  const d = A.calcular({ amostras: am, limite: { criterio: 'desvios', k: 1 }, area_m2: 300, descartar: [4] });
  assert.strictEqual(d.usadas, 4); perto(d.estatistica.media, (1100 + 1200 + 1300 + 1250) / 4);
  assert.strictEqual(d.itens.find(i => i.id === 4).descartada, true); assert.strictEqual(d.itens.find(i => i.id === 4).espuria, false);
  assert.strictEqual(d.itens.find(i => i.id === 4).fora_dos_limites, true); assert.deepStrictEqual(d.itens.find(i => i.id === 4).pendencias, []);
  // pendente escolhida para o cálculo: entra e a pendência diz só "valide ou reprove"
  const p = A.calcular({ amostras: am.map(a => (a.id === 5 ? Object.assign({}, a, { no_calculo: true }) : a)), area_m2: 300 });
  assert.strictEqual(p.usadas, 6); assert.doesNotMatch(p.itens.find(i => i.id === 5).pendencias[0].texto, /fora do cálculo/);
  // sem homogeneização: usa o R$/m² da amostra e não traça tendência
  const s = A.calcular({ amostras: am, area_m2: 300, homogeneizada: false });
  assert.strictEqual(s.usadas, 6); assert.strictEqual(s.tendencia, null); assert.strictEqual(s.itens.find(i => i.id === 6).valor_calculo, 800);
  // fora do cálculo, o erro de homogeneização não vira pendência (só a verificação)
  const o = A.calcular({ amostras: [{ id: 8, situacao: 'pendente', valor_unitario: 900, vh: null, erro_homogeneizacao: 'sem testada', no_calculo: false }], area_m2: 300 });
  assert.deepStrictEqual(o.itens[0].pendencias.map(x => x.tipo), ['verificar']);
  // nada no cálculo
  const z = A.calcular({ amostras: [am[4]], area_m2: 300 });
  assert.strictEqual(z.estatistica, null); assert.strictEqual(z.valor_unitario, null); assert.strictEqual(z.valor_total, null);
});

test('homogeneização: o imóvel avaliado fica por cima do lote paradigma', () => {
  const j = H.juntarParadigma({ 'Idade aparente': 10, testada: 12, Topografia: 'plano' }, { idade_aparente: 5, Topografia: '', area: 360 });
  assert.deepStrictEqual(j, { testada: 12, Topografia: 'plano', idade_aparente: 5, area: 360 });
  assert.deepStrictEqual(H.juntarParadigma(null, null), {});
  // a fórmula vê o avaliando como paradigma (p_testada e p_area)
  const h = H.preparar({ formula: 'vu × (p_testada ÷ testada)^0,5 × p_area ÷ area', paradigma: H.juntarParadigma({ testada: 10 }, { testada: 16, area: 400 }) });
  const r = H.homogeneizar(h, [{ id: 1, valor_unitario: 1000, area_m2: 200, caracteristicas: { testada: 4 } }]);
  assert.deepStrictEqual(r, [{ id: 1, vh: 4000 }]);                                     // 1000 × √(16/4) × 400/200
});

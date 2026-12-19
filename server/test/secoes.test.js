// Seções (faces de quadra): proposta a partir dos lados da quadra (server/secoes.js) e conferência dos campos da camada
const test = require('node:test');
const assert = require('node:assert');
const S = require('../secoes');
const cad = require('../routes/cadastro');
const { _caixaDe } = require('../routes/secoes');

// quadra retangular 100 × 60 m, vértices em sentido anti-horário a partir do canto sudoeste
const Q = [[0, 0], [100, 0], [100, 60], [0, 60], [0, 0]];
const R = (nome, d = 8) => ({ nome, d });

test('quatro lados para quatro ruas: quatro faces, começando pela de início mais ao norte', () => {
  const f = S.agruparAnel(S.limpar(Q), [R('Rua Sul'), R('Rua Leste'), R('Rua Norte'), R('Rua Oeste')]);
  assert.deepStrictEqual(f.map(x => [x.logradouro, Math.round(x.comprimento)]), [['Rua Oeste', 60], ['Rua Sul', 100], ['Rua Leste', 60], ['Rua Norte', 100]]);
  assert.deepStrictEqual(f[0].pts, [[0, 60], [0, 0]]);
});

test('anel começando no meio de um lado: a última parte emenda na primeira', () => {
  // o lado sul foi digitado em dois pedaços, e o anel começa no meio dele
  const anel = [[50, 0], [100, 0], [100, 60], [0, 60], [0, 0], [50, 0]];
  const f = S.agruparAnel(S.limpar(anel), [R('Rua Sul'), R('Rua Leste'), R('Rua Norte'), R('Rua Oeste'), R('Rua Sul')]);
  const sul = f.find(x => x.logradouro === 'Rua Sul');
  assert.strictEqual(f.length, 4); assert.strictEqual(Math.round(sul.comprimento), 100); assert.deepStrictEqual(sul.pts, [[0, 0], [50, 0], [100, 0]]);
});

test('a mesma rua dos dois lados de uma esquina: a quina divide a face', () => {
  const f = S.agruparAnel(S.limpar(Q), [R('Rua A'), R('Rua A'), R('Rua B'), R('Rua B')]);
  assert.deepStrictEqual(f.map(x => [x.logradouro, Math.round(x.comprimento)]), [['Rua B', 60], ['Rua A', 100], ['Rua A', 60], ['Rua B', 100]]);
  const semQuina = S.agruparAnel(S.limpar(Q), [R('Rua A'), R('Rua A'), R('Rua B'), R('Rua B')], { quinaGraus: 120 });
  assert.strictEqual(semQuina.length, 2);
});

test('degrau curto no meio de um lado não divide a face; lado sem eixo próximo fica sem logradouro', () => {
  // lado sul com um degrau de 0,5 m no meio
  const anel = [[0, 0], [50, 0], [50, 0.5], [100, 0.5], [100, 60], [0, 60], [0, 0]];
  const f = S.agruparAnel(S.limpar(anel), [R('Rua Sul'), R('Rua Sul'), R('Rua Sul'), R('Rua Leste'), R('Rua Norte', 45), R('Rua Oeste')]);
  assert.deepStrictEqual(f.map(x => [x.logradouro, Math.round(x.comprimento * 10) / 10]), [['Rua Oeste', 60], ['Rua Sul', 100.5], ['Rua Leste', 59.5], [null, 100]]);
});

test('propostas: código pela quadra e ordem, faces sem logradouro ou curtas não vêm marcadas', () => {
  const p = S.propor([{ quadra_id: 7, quadra_nome: '012', pts: Q, nomes: [R('Rua Sul'), R('Rua Leste'), R('Rua Norte', 99), R('Rua Oeste')] },
                      { quadra_id: 8, quadra_nome: null, pts: [[200, 0], [200.5, 0], [200.5, 0.5], [200, 0]], nomes: [R('Rua X'), R('Rua X'), R('Rua X')] }]);
  assert.deepStrictEqual(p.map(x => [x.codigo, x.logradouro, x.marcar]), [['012-1', 'Rua Oeste', true], ['012-2', 'Rua Sul', true], ['012-3', 'Rua Leste', true], ['012-4', null, false], ['Q8-1', 'Rua X', false]]);
  assert.match(p[3].aviso, /sem eixo/); assert.match(p[4].aviso, /menos de 2 m/);
  assert.strictEqual(p[0].dist_eixo, 8);
});

test('meio de cada lado e mudança de direção', () => {
  assert.deepStrictEqual(S.meios(Q), [[50, 0], [100, 30], [50, 60], [0, 30]]);
  assert.strictEqual(Math.round(S.giro([0, 0], [10, 0], [10, 10])), 90);
  assert.strictEqual(Math.round(S.giro([0, 0], [10, 0], [20, 0])), 0);
});

test('campos da seção: código obrigatório, lado par/ímpar, valor do m² em reais', () => {
  const d = cad.CAMADAS.secoes, c = x => d.confere(Object.assign({ codigo: 'S1', logradouro: null, quadra: null, lado: null, valor_m2: null, observacao: null }, x));
  assert.deepStrictEqual([c({ lado: 'Ímpar' }).lado, c({ lado: 'P' }).lado], ['impar', 'par']);
  assert.deepStrictEqual(['1.234,56', 'R$ 150', '150.50', '1.234', '2.000.000'].map(v => c({ valor_m2: v }).valor_m2), ['1234.56', '150', '150.5', '1234', '2000000']);
  assert.throws(() => c({ codigo: null }), /código da seção/);
  assert.throws(() => c({ lado: 'esquerdo' }), /lado inválido/);
  assert.throws(() => c({ valor_m2: '-3' }), /valor do m²/);
  assert.strictEqual(d.extrai, 2);
});

test('área pedida para propor seções', () => {
  assert.deepStrictEqual(_caixaDe('-51.35,-29.23,-51.34,-29.22'), [-51.35, -29.23, -51.34, -29.22]);
  assert.strictEqual(_caixaDe('-51.4,-29.3,-51.3,-29.2'), 'grande');
  assert.strictEqual(_caixaDe('1,2,3'), null); assert.strictEqual(_caixaDe('2,2,1,3'), null);
});

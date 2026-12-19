// Planta Genérica de Valores, etapa 1 (server/pgv.js): regressão conferida contra numpy.polyfit, espúrias, recálculo e valor das faces
const test = require('node:test');
const assert = require('node:assert');
const P = require('../pgv');

// 8 amostras quase alinhadas (y ≈ 1500 − 0,6·x) e uma espúria (x = 500, y = 2500); referências: numpy.polyfit
const X = [100, 250, 400, 600, 800, 1000, 1300, 1600, 500], Y = [1450, 1340, 1260, 1150, 1010, 900, 760, 560, 2500];
const AM = X.map((x, i) => ({ id: i + 1, x, y: Y[i] }));
const perto = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), a + ' ≠ ' + b);

test('linear com as 9 amostras: igual ao numpy', () => {
  const m = P.ajustar(AM, 'linear');
  perto(m.a, 1747.1127755794); perto(m.b, -0.7319106840); perto(m.r2, 0.4202288889); perto(m.s, 455.5510603145);
  assert.deepStrictEqual([m.n, m.x_min, m.x_max], [9, 100, 1600]);
});

test('espúria apontada pelo resíduo padronizado e recálculo sem ela', () => {
  const c = P.calcular({ amostras: AM, forma: 'linear' });
  assert.deepStrictEqual(c.espurias, [9]); perto(c.itens[8].z, 2.456020, 1e-5);
  const d = P.calcular({ amostras: AM, forma: 'linear', descartar: [9] });
  perto(d.modelo.a, 1493.5720137637); perto(d.modelo.b, -0.5815828281); perto(d.modelo.r2, 0.9979840315); perto(d.modelo.s, 14.7371234055);
  assert.strictEqual(d.usadas, 8); assert.deepStrictEqual(d.espurias, []);
  assert.strictEqual(d.itens[8].descartada, true); assert.ok(d.itens[8].z > 60);       // a descartada continua com o resíduo calculado
  perto(d.itens[7].z, -0.206247, 1e-5);
  perto(Math.max(...d.itens.slice(0, 8).map(i => Math.abs(i.z))), 1.525784, 1e-5); assert.ok(Math.abs(d.itens[6].z) > 1.52);
  assert.deepStrictEqual(P.calcular({ amostras: AM, forma: 'linear', limiteZ: 3 }).espurias, []);
});

test('logarítmica: igual ao numpy, com e sem a espúria', () => {
  const m = P.ajustar(AM, 'logaritmica');
  perto(m.a, 3310.0449702595); perto(m.b, -331.6413734201); perto(m.r2, 0.2643929592); perto(m.s, 513.1350905596);
  const d = P.calcular({ amostras: AM, forma: 'logaritmica', descartar: [9] });
  perto(d.modelo.a, 2999.0979733623); perto(d.modelo.b, -307.2293080665); perto(d.modelo.r2, 0.8777637392);
  perto(P.prever(d.modelo, 0.5), 2999.0979733623);                                     // abaixo de 1 m conta como 1 m
});

test('sem amostras suficientes ou todas à mesma distância: sem equação', () => {
  assert.strictEqual(P.ajustar(AM.slice(0, 2)), null);
  assert.strictEqual(P.ajustar([{ x: 5, y: 1 }, { x: 5, y: 2 }, { x: 5, y: 3 }]), null);
  assert.throws(() => P.ajustar(AM, 'cubica'), /forma inválida/);
  assert.strictEqual(P.calcular({ amostras: AM.slice(0, 2) }).modelo, null);
});

test('valor das faces pela equação: arredondado, sem valor negativo e com aviso de extrapolação', () => {
  const m = P.ajustar(AM.slice(0, 8), 'linear');
  const f = P.valorarFaces(m, [{ id: 'a', x: 500 }, { id: 'b', x: 50 }, { id: 'c', x: 3000 }]);
  assert.strictEqual(f[0].valor, Math.round((1493.5720137637 - 0.5815828281 * 500) * 100) / 100); assert.strictEqual(f[0].aviso, null);
  assert.match(f[1].aviso, /extrapolação/); assert.ok(f[1].valor > 0);
  assert.strictEqual(f[2].valor, null); assert.match(f[2].aviso, /zero ou negativo/);
  assert.strictEqual(P.equacao(m, 2), 'V = 1493,57 − 0,58 × d');
  assert.strictEqual(P.equacao(P.ajustar(AM.slice(0, 8), 'logaritmica'), 1), 'V = 2999,1 − 307,2 × ln(d)');
});

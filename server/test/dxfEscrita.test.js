// DXF das camadas (F118): medidas, azimutes e atributos em camadas próprias
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public/src/services/dxfEscrita.js'), 'utf8'), { window: w });
const D = w.DxfEscrita;
/** as entidades: [tipo, { código: valor }] e os nomes das camadas da tabela */
function le(t) {
  const l = t.split('\r\n'), pares = []; for (let i = 0; i + 1 < l.length; i += 2) pares.push([l[i], l[i + 1]]);
  const ent = [], cams = []; let sec = null, at = null;
  pares.forEach(([c, v], i) => { if (c === '0' && v === 'SECTION') sec = pares[i + 1][1]; else if (c === '0') { at = [v, {}]; if (sec === 'ENTITIES' && v !== 'ENDSEC') ent.push(at); if (v === 'LAYER' && sec === 'TABLES') cams.push(pares[i + 1][1]); } else if (at) at[1][c] = v; });
  return { ent, cams, textos: cam => ent.filter(e => e[0] === 'TEXT' && e[1]['8'] === cam).map(e => [e[1]['1'], +e[1]['50'], +e[1]['10'], +e[1]['20']]) };
}
const pol = (x, y, a, b, p) => ({ properties: p, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + a, y], [x + a, y + b], [x, y + b], [x, y]]] } });

test('dois lotes vizinhos: a divisa comum é medida uma vez; azimutes pelo norte; o texto nunca fica de cabeça para baixo', () => {
  const r = le(D.camadas([pol(500000, 6700000, 10, 25), pol(500010, 6700000, 12.5, 25)], 'Lotes de Ação', { medidas: true, azimutes: true, altura: 0.5 }));
  assert.deepStrictEqual(r.cams, ['LOTES_DE_ACAO', 'MEDIDAS', 'AZIMUTES']);
  assert.deepStrictEqual(r.textos('MEDIDAS').map(t => t[0]).sort(), ['10,00', '10,00', '12,50', '12,50', '25,00', '25,00', '25,00']);
  const az = r.textos('AZIMUTES'); assert.strictEqual(az.length, 7); assert.deepStrictEqual(az[0].slice(0, 2), ['90°00\'00"', 0]); assert.deepStrictEqual(az[1].slice(0, 2), ['0°00\'00"', 90]); assert.deepStrictEqual(az[2].slice(0, 2), ['270°00\'00"', 0]);
  assert.ok(r.ent.filter(e => e[0] === 'TEXT').every(e => +e[1]['50'] > -90 && +e[1]['50'] <= 90 && e[1]['40'] === '0.5'));
  assert.strictEqual(D.azimute(-1e-9, 1), '0°00\'00"');
});

test('atributos: uma camada para cada, com nome válido e sem repetir; vazio não é escrito; código do DXF no valor é desarmado', () => {
  const r = le(D.camadas([pol(0, 0, 10, 10, { 'nº do lote': '12%%d', 'n° do lote': 3.5, vazio: '', obj: {}, y: 'a\r\n0\r\nLINE' })], 'c', { atributos: ['nº do lote', 'n° do lote', 'vazio', 'obj', 'y'] }));
  assert.strictEqual(new Set(r.cams).size, 6); assert.ok(r.cams.every(c => /^[A-Z0-9_$-]{1,31}$/.test(c)));
  assert.deepStrictEqual(r.textos(r.cams[1]).map(t => t[0]), ['12% %d']); assert.deepStrictEqual(r.textos(r.cams[2]).map(t => t[0]), ['3,5']); assert.deepStrictEqual(r.textos(r.cams[3]), []); assert.deepStrictEqual(r.textos(r.cams[4]), []);
  assert.deepStrictEqual(r.textos(r.cams[5]).map(t => t[0]), ['a 0 LINE']); assert.ok(!r.ent.some(e => e[0] === 'LINE'));
});

test('o texto fica dentro do polígono, também no côncavo e no que tem furo; na linha, no meio do comprimento', () => {
  const l = f => JSON.parse(JSON.stringify(D._lugar(f)));
  assert.deepStrictEqual(l({ type: 'Polygon', coordinates: [[[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [0, 10], [0, 0]]] }), [25, 15]);
  assert.deepStrictEqual(l({ type: 'Polygon', coordinates: [[[0, 0], [30, 0], [30, 10], [0, 10], [0, 0]], [[2, 2], [10, 2], [10, 8], [2, 8], [2, 2]]] }), [20, 5]);
  assert.deepStrictEqual(l({ type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]], [[[50, 0], [60, 0], [60, 10], [50, 10], [50, 0]]]] }), [55, 5]);
  assert.deepStrictEqual(l({ type: 'MultiLineString', coordinates: [[[0, 0], [1, 0]], [[0, 5], [10, 5], [10, 15], [10, 25]]] }), [10, 10]);
});

test('sem opções, só a geometria; em graus não há unidade de metro; acentos em ANSI_1252', () => {
  const t = D.camadas([{ geometry: { type: 'Point', coordinates: [-51.123456789, -29.5] } }], '', { graus: true }), r = le(t);
  assert.ok(!t.includes('$INSUNITS')); assert.ok(D.documento([], [], true).includes('$INSUNITS')); assert.deepStrictEqual(r.cams, ['CAMADA']); assert.strictEqual(r.ent[0][1]['10'], '-51.12345679');
  assert.deepStrictEqual([...D.bytes('é€')], [0xE9, 63]);
});

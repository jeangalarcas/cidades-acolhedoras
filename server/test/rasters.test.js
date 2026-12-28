const test = require('node:test');
const assert = require('node:assert');
const R = require('../rasters');

const S = 'a'.repeat(64), recusa = (f, texto) => assert.throws(f, e => e.status === 400 && texto.test(e.message));

test('conteúdo do TIFF (F066): uma parte de 8 MB por vez, e a impressão muda com o tamanho, com as partes e com a ordem', () => {
  const T = 'b'.repeat(64), c = (tamanho, partes) => R.conferirConteudo({ tamanho, partes }).impressao;
  assert.strictEqual(c(10, [S]), R.sha256('10\n' + S));
  assert.strictEqual(new Set([c(10, [S]), c(11, [S]), c(10, [T]), c(R.PARTE + 1, [S, T]), c(R.PARTE + 1, [T, S])]).size, 5);
  assert.ok(c(R.PARTE, [S]) && c(2 * R.PARTE, [S, T]));
  for (const t of [undefined, 0, -1, 1.5, '10']) recusa(() => R.conferirConteudo({ tamanho: t, partes: [S] }), /tamanho do arquivo/);
  for (const p of [undefined, S, [], [S, S], [S.toUpperCase()], [S + 'a'], [null]]) recusa(() => R.conferirConteudo({ tamanho: 10, partes: p }), /SHA-256 de cada parte/);
  recusa(() => R.conferirConteudo(undefined), /tamanho do arquivo/);
});

test('descrição do TIFF: o nome sem caminho e o que foi lido do cabeçalho', () => {
  const i = { largura: 10, altura: 20, bandas: 3, bits: 8, epsg: 31982 }, nome = n => R.conferirDescricao({ nome: n, info: i }).nome;
  assert.deepStrictEqual(R.conferirDescricao({ nome: 'a.TIF', info: i }), Object.assign({ nome: 'a.tif' }, i));
  assert.deepStrictEqual(['C:\\x\\orto 1.tiff', '/a/b/Orto\u0000 <2>.tif', 'x'.repeat(300)].map(nome), ['orto 1.tif', 'Orto 2.tif', 'x'.repeat(120) + '.tif']);
  for (const n of ['', '.tif', '  ', undefined]) recusa(() => nome(n), /nome do arquivo/);
  for (const m of [{ largura: 0 }, { altura: 1.5 }, { bandas: '3' }, { bits: undefined }]) recusa(() => R.conferirDescricao({ nome: 'a', info: Object.assign({}, i, m) }), /largura, altura, bandas e bits/);
  assert.strictEqual(R.conferirDescricao({ nome: 'a', info: Object.assign({}, i, { epsg: null }) }).epsg, null);
  assert.deepStrictEqual([1024, 32766].map(e => R.conferirDescricao({ nome: 'a', info: Object.assign({}, i, { epsg: e }) }).epsg), [1024, 32766]);
  for (const e of [1023, 32767, '31982', undefined]) recusa(() => R.conferirDescricao({ nome: 'a', info: Object.assign({}, i, { epsg: e }) }), /EPSG/);
  recusa(() => R.conferirDescricao({ nome: 'a' }), /largura/);
});

test('TIFF e BigTIFF, nas duas ordens de bytes; o espaço vem do ambiente', () => {
  const t = s => R.ehTiff(Buffer.from(s + 'xxxx', 'latin1'));
  assert.deepStrictEqual(['II*\0', 'II+\0', 'MM\0*', 'MM\0+', 'II\0*', 'MM*\0', 'IM*\0', '%PDF', ''].map(t), [true, true, true, true, false, false, false, false, false]);
  const antes = process.env.RASTER_TOTAL_MB;
  delete process.env.RASTER_TOTAL_MB; assert.strictEqual(R.limite(), 500 * R.MB);
  process.env.RASTER_TOTAL_MB = '2000'; assert.strictEqual(R.limite(), 2000 * R.MB);
  if (antes === undefined) delete process.env.RASTER_TOTAL_MB; else process.env.RASTER_TOTAL_MB = antes;
});

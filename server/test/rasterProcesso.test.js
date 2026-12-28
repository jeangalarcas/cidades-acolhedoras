const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('../rasterGdal');
const P = require('../rasterProcesso');
const A = require('../armazenamento');

test('percentual do processamento (F067): cada etapa na sua faixa, sem voltar atrás, e 100 só no fim', () => {
  const es = Object.keys(P.ETAPAS), v = es.flatMap(e => [0, 0.5, 1].map(f => P.percentual(e, f)));
  assert.deepStrictEqual(es, ['baixando', 'convertendo', 'tiles', 'guardando']);
  assert.deepStrictEqual(v, [0, 5, 10, 10, 32, 55, 55, 70, 85, 85, 92, 99]);
});

test('tiles: do maior zoom ao 0, só os que tocam os limites da imagem', () => {
  const t = [...G.tilesDe([-51.5146, -29.2451, -51.5109, -29.2428], 18)], z = n => t.filter(x => x[0] === n);
  assert.deepStrictEqual([t[0][0], t[t.length - 1]], [18, [0, 0, 0]]);
  // conta de conferência: https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames
  const X = (lon, n) => Math.floor((lon + 180) / 360 * 2 ** n), Y = (lat, n) => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** n);
  for (const n of [0, 7, 15, 18]) {
    const xs = z(n).map(a => a[1]), ys = z(n).map(a => a[2]);
    assert.deepStrictEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [X(-51.5146, n), X(-51.5109, n), Y(-29.2428, n), Y(-29.2451, n)]);
    assert.strictEqual(z(n).length, (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1));
  }
});

test('cores: três bandas ou uma só repetida, com a transparência; fora dos 8 bits, a faixa de valores vira 0 a 255', () => {
  const b = (n, type, min, max) => Array.from({ length: n }, () => ({ type, min, max })), op = (x, a) => G.opcoesDeCor(x, a).join(' ');
  assert.strictEqual(op(b(3, 'Byte'), 4), '-b 1 -b 2 -b 3 -b 4');
  assert.strictEqual(op(b(4, 'Byte'), 5), '-b 1 -b 2 -b 3 -b 5');
  assert.strictEqual(op(b(1, 'Byte'), 'mask'), '-b 1 -b 1 -b 1 -b mask');
  assert.strictEqual(op(b(1, 'Float32', 12.5, 800), 2), '-b 1 -b 1 -b 1 -b 2 -ot Byte -scale_1 12.5 800 0 255 -scale_2 12.5 800 0 255 -scale_3 12.5 800 0 255 -scale_4 0 255 0 255');
  assert.match(op([{ type: 'UInt16', min: 5, max: 9 }, { type: 'UInt16', min: 1, max: 7 }, { type: 'UInt16', min: 3, max: 20 }], 4), /-scale_1 1 20 0 255/);
  assert.match(op(b(1, 'Int16', 7, 7), 2), /-scale_1 7 8 0 255/, 'imagem de um valor só');
});

test('erros do GDAL em palavras de quem enviou', () => {
  assert.match(G.explicar(new Error('/tmp/x/entrada.tif: Cannot open TIFF file due to missing codec ZSTD.')), /^a compressão ZSTD deste TIFF não é aceita/);
  assert.match(G.explicar(new Error('write: No space left on device')), /^faltou espaço em disco/);
  assert.match(G.explicar(Object.assign(new Error('ENOSPC: no space'), { code: 'ENOSPC' })), /^faltou espaço em disco/);
  assert.strictEqual(G.explicar(new Error('/tmp/x/entrada.tif: ruim\noutra linha')), 'o GDAL não conseguiu processar a imagem: entrada.tif: ruim');
  assert.strictEqual(G.explicar(Object.assign(new Error('do SGA: missing codec X'), { pronto: true })), 'do SGA: missing codec X');
});

test('leitura de um trecho do arquivo guardado, com o armazenamento respondendo o trecho ou o arquivo inteiro', async () => {
  const b = Buffer.from('0123456789'), pedidos = [], ler = status => A.baixar('c', { base: 'http://x', chave: 'k', bucket: 'b', faixa: [3, 4], fetch: async (u, o) => { pedidos.push(o.headers.Range); return new Response(status === 206 ? b.subarray(3, 7) : b, { status }); } });
  assert.deepStrictEqual([String(await ler(206)), String(await ler(200)), pedidos], ['3456', '3456', ['bytes=3-6', 'bytes=3-6']]);
  await A.baixar('c', { base: 'http://x', chave: 'k', bucket: 'b', fetch: async (u, o) => { assert.strictEqual(o.headers.Range, undefined); return new Response(b); } });
});

test('GDAL de verdade: COG em Web Mercator, tiles WebP nos pacotes e o índice que os encontra', { skip: !P.disponivel() && 'gdal-async e sharp não estão instalados' }, async () => {
  const gdal = require('gdal-async'), sharp = require('sharp'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'sga-teste-')), f = path.join(d, 'e.tif'), avisos = [];
  try {
    const ds = gdal.open(f, 'w', 'GTiff', 300, 200, 3, gdal.GDT_Byte); ds.srs = gdal.SpatialReference.fromEPSG(31982); ds.geoTransform = [450000, 0.5, 0, 6765000, 0, -0.5];
    [200, 100, 50].forEach((v, i) => ds.bands.get(i + 1).fill(v)); ds.close();
    const r = await G.processar(f, d, a => avisos.push(a)), ix = JSON.parse(fs.readFileSync(path.join(d, 'indice.json'))), c = gdal.open(path.join(d, 'cog.tif'));
    assert.deepStrictEqual([c.srs.getAuthorityCode(null), c.getMetadata('IMAGE_STRUCTURE').LAYOUT, r.tiles, r.pacotes, r.zoom_max], ['3857', 'COG', ix.length, 1, 18]); c.close();
    const [, , , n, pos, tam] = ix.find(t => t[0] === 14), webp = fs.readFileSync(path.join(d, 'tiles-' + n + '.bin')).subarray(pos, pos + tam), m = await sharp(webp).metadata();
    assert.deepStrictEqual([m.format, m.width, m.height, m.hasAlpha], ['webp', 256, 256, true]);
    assert.deepStrictEqual([...new Set(avisos.map(a => a.etapa))], ['convertendo', 'tiles']); assert.strictEqual(avisos.at(-1).feito, 1);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

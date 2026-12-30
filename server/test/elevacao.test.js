const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const G = require('../rasterGdal');
const R = require('../rasters');
const P = require('../rasterProcesso');

const ler = (r, g, b) => -10000 + (r * 65536 + g * 256 + b) * 0.1;          // a leitura, como a documentação da Mapbox a descreve

test('Terrain-RGB: a altitude volta com a precisão de 0,1 m, e o ponto sem dado recebe a altitude pedida', () => {
  const alt = [0, -10000, 8848.8, 12.34, -3.26, NaN, 0.05, 1e9], v = G.terrainRgb(alt, 7, Buffer.alloc(24)), z = i => ler(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
  [0, -10000, 8848.8, 12.3, -3.3, 7].forEach((h, i) => assert.ok(Math.abs(z(i) - h) < 1e-6, h + ' ≠ ' + z(i)));
  assert.deepStrictEqual([v[0], v[1], v[2]], [1, 134, 160]);          // 100000 = 1 × 65536 + 134 × 256 + 160
  assert.deepStrictEqual([v[21], v[22], v[23]], [255, 255, 255]);
});

test('dados do modelo de elevação: tipo obrigatório, textos limpos e curtos, publicado só com true', () => {
  assert.deepStrictEqual(R.conferirElevacao({ tipo: 'MDT', fonte: '  voo   de 2024 ', datum_vertical: '', publicado: 'sim' }), { tipo: 'MDT', fonte: 'voo de 2024', datum_vertical: null, publicado: false });
  assert.strictEqual(R.conferirElevacao({ tipo: 'MDS', publicado: true }).publicado, true);
  for (const b of [null, {}, { tipo: 'imagem' }, { tipo: 'MDT', fonte: 'x'.repeat(201) }, { tipo: 'MDT', datum_vertical: 'x'.repeat(81) }]) assert.throws(() => R.conferirElevacao(b), e => e.status === 400);
});

test('leitura por partes: as três formas da faixa, o corte no fim do arquivo e as que não existem', () => {
  assert.strictEqual(R.faixaDe(undefined, 100), null);
  assert.deepStrictEqual(['bytes=0-9', 'bytes=90-500', 'bytes=40-', 'bytes=-30', 'bytes=-500'].map(f => R.faixaDe(f, 100)), [[0, 9], [90, 99], [40, 99], [70, 99], [0, 99]]);
  for (const f of ['bytes=100-', 'bytes=9-3', 'bytes=-', 'bytes=0-1,4-5', 'itens=0-1', 'bytes=-0']) assert.strictEqual(R.faixaDe(f, 100), false, f);
});

const semGdal = { skip: !P.disponivel() && 'gdal-async e sharp não estão instalados' };
/** um plano inclinado: altitude = 100 + 0,05 × leste + 0,02 × sul (m), a partir do canto; as 20 primeiras colunas sem dado */
const cota = (e, s) => 100 + 0.05 * e + 0.02 * s, W = 300, H = 200, X0 = 450000, Y0 = 6765000, LADO = 2;
function modelo(gdal, f, op = {}) {
  const n = op.bandas || 1, ds = gdal.open(f, 'w', 'GTiff', W, H, n, op.tipo || gdal.GDT_Float32); ds.srs = gdal.SpatialReference.fromEPSG(op.epsg || 31982); ds.geoTransform = op.gt || [X0, LADO, 0, Y0, 0, -LADO];
  const a = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = x < 20 || op.vazio ? -9999 : (op.soma || 0) + cota((x + 0.5) * LADO, (y + 0.5) * LADO);
  for (let i = 1; i <= n; i++) { const b = ds.bands.get(i); b.noDataValue = -9999; if (op.unidade) b.unitType = op.unidade; b.pixels.write(0, 0, W, H, a); }
  ds.close();
}
async function com(fn) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sga-elev-')); try { return await fn(d, path.join(d, 'e.tif'), require('gdal-async')); } finally { fs.rmSync(d, { recursive: true, force: true }); } }

test('modelo de elevação: o COG guarda as cotas do arquivo e os tiles PNG devolvem o plano, com o sem dado na menor altitude', semGdal, () => com(async (d, f, gdal) => {
  modelo(gdal, f); const avisos = [], r = await G.processarElevacao(f, d, a => avisos.push(a)), ix = JSON.parse(fs.readFileSync(path.join(d, 'indice.json'))), sharp = require('sharp');
  const c = gdal.open(path.join(d, 'cog.tif')), o = gdal.open(f), px = x => Array.from(x.bands.get(1).pixels.read(0, 0, W, H));
  assert.deepStrictEqual([c.srs.getAuthorityCode(null), c.getMetadata('IMAGE_STRUCTURE').LAYOUT, c.bands.get(1).noDataValue, r.epsg, r.tiles], ['31982', 'COG', -9999, 31982, ix.length]);
  assert.deepStrictEqual(px(c), px(o)); c.close(); o.close();
  assert.ok(Math.abs(r.minimo - cota(41, 1)) < 0.001 && Math.abs(r.maximo - cota(599, 399)) < 0.001);
  const paraUtm = new gdal.CoordinateTransformation(gdal.SpatialReference.fromEPSG(3857), gdal.SpatialReference.fromEPSG(31982)), M = 2 * Math.PI * 6378137; let vistos = 0, vazios = 0;
  for (const [z, x, y, n, pos, tam] of ix.filter(t => t[0] === r.zoom_max)) {
    const png = fs.readFileSync(path.join(d, 'tiles-' + n + '.bin')).subarray(pos, pos + tam), m = await sharp(png).metadata(), { data: v } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    assert.deepStrictEqual([m.format, m.width, m.height, m.channels], ['png', 256, 256, 3]);
    for (let j = 8; j < 256; j += 16) for (let i = 8; i < 256; i += 16) {
      const L = M / 2 ** z, u = paraUtm.transformPoint(x * L - M / 2 + (i + 0.5) / 256 * L, M / 2 - y * L - (j + 0.5) / 256 * L), e = u.x - X0, s = Y0 - u.y, k = (j * 256 + i) * 3, h = ler(v[k], v[k + 1], v[k + 2]);
      if (e > 44 && e < 596 && s > 4 && s < 396) { vistos++; assert.ok(Math.abs(h - cota(e, s)) < 0.2, [e, s, h, cota(e, s)].join(' ')); }
      if (e < 34 || e > 606 || s < -6 || s > 406) { vazios++; assert.ok(Math.abs(h - r.minimo) < 0.06, [e, s, h].join(' ')); }
    }
  }
  assert.ok(vistos > 150 && vazios > 50, vistos + ' ' + vazios);
  assert.deepStrictEqual([[...new Set(avisos.map(a => a.etapa))], avisos.every((a, i) => !i || a.etapa !== avisos[i - 1].etapa || a.feito >= avisos[i - 1].feito)], [['convertendo', 'tiles'], true]);
}));

test('modelo em sistema que a leitura de cotas não aceita, ou inclinado: o COG vai para SIRGAS 2000 em graus', semGdal, () => com(async (d, f, gdal) => {
  for (const op of [{ epsg: 29192 }, { gt: [X0, 1.9, 0.3, Y0, 0.3, -1.9] }]) {
    modelo(gdal, f, op); const r = await G.processarElevacao(f, d, () => {}), c = gdal.open(path.join(d, 'cog.tif'));
    assert.deepStrictEqual([r.epsg, c.srs.getAuthorityCode(null), c.geoTransform[2], c.geoTransform[4]], [4674, '4674', 0, 0]);
    const v = Array.from(c.bands.get(1).pixels.read(0, 0, c.rasterSize.x, c.rasterSize.y)).filter(x => !Number.isNaN(x)); assert.ok(Math.min(...v) >= r.minimo - 0.01 && Math.max(...v) <= r.maximo + 0.01 && v.length > 40000); c.close(); fs.rmSync(f);
  }
}));

test('modelo em SIRGAS 2000, em graus: o COG é o do arquivo, sem reamostrar', semGdal, () => com(async (d, f, gdal) => {
  modelo(gdal, f, { epsg: 4674, gt: [-51.5, 0.00002, 0, -29.2, 0, -0.00002] }); const r = await G.processarElevacao(f, d, () => {}), px = x => Array.from(x.bands.get(1).pixels.read(0, 0, W, H)), c = gdal.open(path.join(d, 'cog.tif')), o = gdal.open(f);
  assert.deepStrictEqual([r.epsg, c.bands.get(1).noDataValue], [4674, -9999]); assert.deepStrictEqual(px(c), px(o)); c.close(); o.close();
}));

test('o que não é modelo de elevação é recusado, em palavras de quem enviou', semGdal, () => com(async (d, f, gdal) => {
  for (const [op, m] of [[{ bandas: 2 }, /uma banda só/], [{ unidade: 'ft' }, /precisam estar em metros; o arquivo diz “ft”/], [{ vazio: true }, /nenhum ponto com dado/], [{ soma: 50000 }, /não são de um terreno \(de 50102/]]) {
    modelo(gdal, f, op); await assert.rejects(G.processarElevacao(f, d, () => {}), e => m.test(G.explicar(e)) && / e envie de novo$/.test(e.message)); fs.rmSync(f);
  }
  modelo(gdal, f, { unidade: 'metre' }); const p = spawnSync(process.execPath, [path.join(__dirname, '..', 'rasterGdal.js'), f, d, 'elevacao'], { encoding: 'utf8' }), fim = JSON.parse(p.stdout.trim().split('\n').pop()).fim;
  assert.deepStrictEqual([p.status, fim.epsg], [0, 31982]);
}));

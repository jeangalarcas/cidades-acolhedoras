/**
 * SGA — Processamento de uma imagem TIFF com o GDAL (F067: Luiziana nº 150 a 152) · chamado por server/rasterProcesso.js, em um processo separado:
 *   node rasterGdal.js <arquivo.tif> <pasta de saída>
 *
 * Grava na pasta: cog.tif (GeoTIFF otimizado para a nuvem, em Web Mercator, EPSG:3857) e tiles-1.bin, tiles-2.bin… (os tiles WebP de 256 × 256, um depois do
 * outro, em pacotes de até 8 MB) e indice.json, com [z, x, y, pacote, posição, tamanho] de cada tile. Na saída padrão, uma linha JSON por aviso:
 * { etapa, feito } durante o trabalho (feito de 0 a 1; na conversão, o que o GDAL informa), { fim } com o resumo ou { erro }.
 *
 * GDAL pelo gdal-async (Apache 2.0), que já traz a biblioteca; o WebP é do sharp (Apache 2.0), porque esse GDAL vem sem ele. As duas dependências são
 * opcionais no package.json: sem elas a API funciona e só o processamento fica indisponível. Este processo não recebe senha nem chave nenhuma.
 */
const fs = require('node:fs');
const path = require('node:path');

const LADO = 256, PACOTE = 8 * 1024 * 1024, ZOOM_MAX = 24, QUALIDADE = 80, RAIO = 6378137, MUNDO = 2 * Math.PI * RAIO;
const paraX = lon => lon * Math.PI / 180 * RAIO, paraY = lat => RAIO * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));

/** as opções do GDAL que levam as bandas da imagem a vermelho, verde, azul e transparência em 8 bits; bandas: as do original, sem a
 * transparência; alfa: a banda do COG com a transparência, ou 'mask' quando ela é uma máscara (COG em JPEG) */
function opcoesDeCor(bandas, alfa) {
  const usar = bandas.length >= 3 ? [1, 2, 3] : [1, 1, 1], o = usar.concat(alfa).flatMap(b => ['-b', String(b)]);
  if (bandas[0].type === 'Byte') return o;
  // fora dos 8 bits, a faixa de valores da imagem é levada a 0–255; na transparência, 255 ou mais é opaco
  const min = Math.min(...usar.map(b => bandas[b - 1].min)), max = Math.max(...usar.map(b => bandas[b - 1].max));
  return o.concat(['-ot', 'Byte'], usar.flatMap((_, i) => ['-scale_' + (i + 1), String(min), String(max > min ? max : min + 1), '0', '255']), ['-scale_4', '0', '255', '0', '255']);
}
/** de cada zoom, do maior ao 0, os tiles que tocam os limites [oeste, sul, leste, norte], em graus */
function* tilesDe(lim, zmax) {
  const x0 = paraX(lim[0]) + MUNDO / 2, x1 = paraX(lim[2]) + MUNDO / 2, y0 = MUNDO / 2 - paraY(lim[3]), y1 = MUNDO / 2 - paraY(lim[1]);
  for (let z = zmax; z >= 0; z--) {
    const L = MUNDO / 2 ** z;
    for (let y = Math.floor(y0 / L); y <= Math.floor(y1 / L); y++) for (let x = Math.floor(x0 / L); x <= Math.floor(x1 / L); x++) yield [z, x, y];
  }
}
const recusar = m => Object.assign(new Error(m + ' e envie de novo'), { pronto: true });
/** o erro em palavras de quem enviou a imagem */
function explicar(e) {
  const m = String((e && e.message) || e), c = /missing codec (\w+)/.exec(m);
  if (e && e.pronto) return m;
  if (c) return 'a compressão ' + c[1] + ' deste TIFF não é aceita; exporte a imagem com LZW, DEFLATE ou JPEG e envie de novo';
  if (/ENOSPC|No space left/i.test(m)) return 'faltou espaço em disco no servidor para processar a imagem';
  return 'o GDAL não conseguiu processar a imagem: ' + m.split('\n')[0].replace(/^.*\//, '').slice(0, 300);
}

async function processar(entrada, pasta, avisar) {
  const gdal = require('gdal-async'), sharp = require('sharp');
  Object.entries({ GDAL_CACHEMAX: '64', GDAL_NUM_THREADS: '1', GDAL_PAM_ENABLED: 'NO', CPL_TMPDIR: pasta }).forEach(([k, v]) => gdal.config.set(k, v)); sharp.concurrency(1); sharp.cache(false);

  const src = gdal.open(entrada), info = JSON.parse(gdal.info(src, ['-json']));
  if (!info.coordinateSystem || !info.coordinateSystem.wkt) throw recusar('o arquivo não informa o sistema de coordenadas; exporte a imagem com ele');
  if (info.bands[0].colorInterpretation === 'Palette') throw recusar('a imagem usa paleta de cores; exporte em RGB');
  const pts = ((info.wgs84Extent || {}).coordinates || []).flat(), eixo = i => pts.map(p => p[i]), lim = [Math.min(...eixo(0)), Math.min(...eixo(1)), Math.max(...eixo(0)), Math.max(...eixo(1))];
  if (!(lim[0] >= -180 && lim[2] < 180 && lim[1] > -85 && lim[3] < 85 && lim[0] < lim[2] && lim[1] < lim[3])) throw recusar('não foi possível localizar a imagem no mapa; confira o sistema de coordenadas');
  const bandas = info.bands.filter(b => b.colorInterpretation !== 'Alpha');
  if (bandas[0].type !== 'Byte') JSON.parse(gdal.info(src, ['-json', '-stats'])).bands.forEach((b, i) => { if (bandas[i]) Object.assign(bandas[i], { min: b.minimum, max: b.maximum }); });

  // reprojeção e COG de uma vez: blocos alinhados à grade dos mapas da web, com as visões reduzidas. Sem perda, a não ser que o original já seja JPEG:
  // aí o COG também é, porque sem perda ele ficaria várias vezes maior que o arquivo enviado
  const jpeg = /JPEG/.test(((info.metadata || {}).IMAGE_STRUCTURE || {}).COMPRESSION || '') && [1, 3].includes(bandas.length), cog = path.join(pasta, 'cog.tif');
  const aCada = etapa => { let ult = 0; avisar({ etapa, feito: 0 }); return f => { if (f - ult >= 0.01) { ult = f; avisar({ etapa, feito: f }); } }; };
  gdal.warp(cog, null, [src], ['-of', 'COG', '-t_srs', 'EPSG:3857', '-r', 'bilinear', '-dstalpha', '-wm', '32', '-co', 'TILING_SCHEME=GoogleMapsCompatible', '-co', 'BIGTIFF=IF_SAFER',
    ...(jpeg ? ['-co', 'COMPRESS=JPEG'] : ['-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=YES'])], { progress_cb: aCada('convertendo') }).close();
  src.close();

  const andar = aCada('tiles'), ds = gdal.open(cog), cor = opcoesDeCor(bandas, jpeg ? 'mask' : ds.bands.count()), zoom = Math.min(ZOOM_MAX, Math.round(Math.log2(MUNDO / LADO / ds.geoTransform[1]))), lista = [...tilesDe(lim, zoom)], indice = [];
  const novo = k => fs.openSync(path.join(pasta, 'tiles-' + k + '.bin'), 'w'), px = Buffer.alloc(LADO * LADO * 4); let n = 1, pos = 0, arq = novo(n);
  for (const [i, [z, x, y]] of lista.entries()) {
    const L = MUNDO / 2 ** z, w = x * L - MUNDO / 2, t = MUNDO / 2 - y * L;
    const d = gdal.translate('', ds, ['-of', 'MEM', ...cor, '-r', 'bilinear', '-outsize', String(LADO), String(LADO), '-projwin', String(w), String(t), String(w + L), String(t - L)]);
    for (let b = 0; b < 4; b++) d.bands.get(b + 1).pixels.read(0, 0, LADO, LADO, px, { pixel_space: 4, line_space: 4 * LADO, offset: b });
    d.close();
    const webp = await sharp(px, { raw: { width: LADO, height: LADO, channels: 4 } }).webp({ quality: QUALIDADE }).toBuffer();
    if (pos && pos + webp.length > PACOTE) { fs.closeSync(arq); arq = novo(++n); pos = 0; }
    fs.writeSync(arq, webp); indice.push([z, x, y, n, pos, webp.length]); pos += webp.length;
    andar((i + 1) / lista.length);
  }
  fs.closeSync(arq); ds.close();
  fs.writeFileSync(path.join(pasta, 'indice.json'), JSON.stringify(indice));
  return { limites: lim, zoom_max: zoom, tiles: indice.length, pacotes: n };
}

module.exports = { opcoesDeCor, tilesDe, explicar, processar };
if (require.main === module) {
  const avisar = o => fs.writeSync(1, JSON.stringify(o) + '\n');          // escrita direta: durante a conversão o processo não volta ao laço de eventos
  processar(process.argv[2], process.argv[3], avisar).then(fim => { avisar({ fim }); process.exit(0); }, e => { avisar({ erro: explicar(e) }); process.exit(1); });
}

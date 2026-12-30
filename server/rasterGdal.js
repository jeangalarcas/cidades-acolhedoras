/**
 * SGA — Processamento de uma imagem TIFF com o GDAL (F067: Luiziana nº 150 a 152) · chamado por server/rasterProcesso.js, em um processo separado:
 *   node rasterGdal.js <arquivo.tif> <pasta de saída> [elevacao]
 *
 * Grava na pasta: cog.tif (GeoTIFF otimizado para a nuvem, em Web Mercator, EPSG:3857) e tiles-1.bin, tiles-2.bin… (os tiles WebP de 256 × 256, um depois do
 * outro, em pacotes de até 8 MB) e indice.json, com [z, x, y, pacote, posição, tamanho] de cada tile. Na saída padrão, uma linha JSON por aviso:
 * { etapa, feito } durante o trabalho (feito de 0 a 1; na conversão, o que o GDAL informa), { fim } com o resumo ou { erro }.
 *
 * Com "elevacao" (F068: Luiziana nº 153 e 154), o arquivo é um modelo de elevação: cog.tif guarda as altitudes, sem reamostrar quando o sistema de
 * coordenadas é um dos que a leitura de cotas aceita, e os tiles são PNG de 256 × 256 em Terrain-RGB.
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

/** as bibliotecas, com os limites deste processo */
function bibliotecas(pasta) {
  const gdal = require('gdal-async'), sharp = require('sharp');
  Object.entries({ GDAL_CACHEMAX: '64', GDAL_NUM_THREADS: '1', GDAL_PAM_ENABLED: 'NO', CPL_TMPDIR: pasta }).forEach(([k, v]) => gdal.config.set(k, v)); sharp.concurrency(1); sharp.cache(false);
  return { gdal, sharp };
}
/** abre o arquivo e diz onde ele fica: { src, info, lim: [oeste, sul, leste, norte], em graus } */
function abrir(gdal, entrada) {
  const src = gdal.open(entrada), info = JSON.parse(gdal.info(src, ['-json']));
  if (!info.coordinateSystem || !info.coordinateSystem.wkt) throw recusar('o arquivo não informa o sistema de coordenadas; exporte a imagem com ele');
  if (info.bands[0].colorInterpretation === 'Palette') throw recusar('a imagem usa paleta de cores; exporte em RGB');
  const pts = ((info.wgs84Extent || {}).coordinates || []).flat(), eixo = i => pts.map(p => p[i]), lim = [Math.min(...eixo(0)), Math.min(...eixo(1)), Math.max(...eixo(0)), Math.max(...eixo(1))];
  if (!(lim[0] >= -180 && lim[2] < 180 && lim[1] > -85 && lim[3] < 85 && lim[0] < lim[2] && lim[1] < lim[3])) throw recusar('não foi possível localizar a imagem no mapa; confira o sistema de coordenadas');
  return { src, info, lim };
}
/** avisa o começo da etapa e, depois, a cada 1% */
const andamento = avisar => etapa => { let ult = 0; avisar({ etapa, feito: 0 }); return f => { if (f - ult >= 0.01) { ult = f; avisar({ etapa, feito: f }); } }; };
/** os tiles da lista, um depois do outro, nos pacotes de até 8 MB, e o índice; feito([z, x, y], limites do tile em Web Mercator) devolve o tile */
async function empacotar(pasta, lista, andar, feito) {
  const novo = k => fs.openSync(path.join(pasta, 'tiles-' + k + '.bin'), 'w'), indice = []; let n = 1, pos = 0, arq = novo(n);
  for (const [i, [z, x, y]] of lista.entries()) {
    const L = MUNDO / 2 ** z, w = x * L - MUNDO / 2, t = MUNDO / 2 - y * L, b = await feito([w, t, w + L, t - L]);
    if (pos && pos + b.length > PACOTE) { fs.closeSync(arq); arq = novo(++n); pos = 0; }
    fs.writeSync(arq, b); indice.push([z, x, y, n, pos, b.length]); pos += b.length;
    andar((i + 1) / lista.length);
  }
  fs.closeSync(arq); fs.writeFileSync(path.join(pasta, 'indice.json'), JSON.stringify(indice));
  return { tiles: indice.length, pacotes: n };
}
const zoomDe = ds => Math.min(ZOOM_MAX, Math.round(Math.log2(MUNDO / LADO / ds.geoTransform[1])));
const recorte = lim => ['-outsize', String(LADO), String(LADO), '-projwin', ...lim.map(String)];

async function processar(entrada, pasta, avisar) {
  const { gdal, sharp } = bibliotecas(pasta), { src, info, lim } = abrir(gdal, entrada);
  const bandas = info.bands.filter(b => b.colorInterpretation !== 'Alpha');
  if (bandas[0].type !== 'Byte') JSON.parse(gdal.info(src, ['-json', '-stats'])).bands.forEach((b, i) => { if (bandas[i]) Object.assign(bandas[i], { min: b.minimum, max: b.maximum }); });

  // reprojeção e COG de uma vez: blocos alinhados à grade dos mapas da web, com as visões reduzidas. Sem perda, a não ser que o original já seja JPEG:
  // aí o COG também é, porque sem perda ele ficaria várias vezes maior que o arquivo enviado
  const jpeg = /JPEG/.test(((info.metadata || {}).IMAGE_STRUCTURE || {}).COMPRESSION || '') && [1, 3].includes(bandas.length), cog = path.join(pasta, 'cog.tif');
  const aCada = andamento(avisar);
  gdal.warp(cog, null, [src], ['-of', 'COG', '-t_srs', 'EPSG:3857', '-r', 'bilinear', '-dstalpha', '-wm', '32', '-co', 'TILING_SCHEME=GoogleMapsCompatible', '-co', 'BIGTIFF=IF_SAFER',
    ...(jpeg ? ['-co', 'COMPRESS=JPEG'] : ['-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=YES'])], { progress_cb: aCada('convertendo') }).close();
  src.close();

  const andar = aCada('tiles'), ds = gdal.open(cog), cor = opcoesDeCor(bandas, jpeg ? 'mask' : ds.bands.count()), zoom = zoomDe(ds), px = Buffer.alloc(LADO * LADO * 4);
  const r = await empacotar(pasta, [...tilesDe(lim, zoom)], andar, async q => {
    const d = gdal.translate('', ds, ['-of', 'MEM', ...cor, '-r', 'bilinear', ...recorte(q)]);
    for (let b = 0; b < 4; b++) d.bands.get(b + 1).pixels.read(0, 0, LADO, LADO, px, { pixel_space: 4, line_space: 4 * LADO, offset: b });
    d.close();
    return sharp(px, { raw: { width: LADO, height: LADO, channels: 4 } }).webp({ quality: QUALIDADE }).toBuffer();
  });
  ds.close();
  return { limites: lim, zoom_max: zoom, ...r };
}

/** altitudes (m) em Terrain-RGB, a codificação da Mapbox: altitude = −10000 + (R × 65536 + G × 256 + B) × 0,1; o que não tem dado recebe a altitude "semDado" */
function terrainRgb(alt, semDado, saida) {
  for (let i = 0; i < alt.length; i++) {
    const h = Number.isNaN(alt[i]) ? semDado : alt[i], v = Math.min(16777215, Math.max(0, Math.round((h + 10000) * 10)));
    saida[i * 3] = v >> 16; saida[i * 3 + 1] = (v >> 8) & 255; saida[i * 3 + 2] = v & 255;
  }
  return saida;
}
/** os sistemas de coordenadas que a leitura de cotas aceita (relevoMapa.js): SIRGAS 2000 e WGS 84, em graus ou em UTM sul */
const lido = e => e === 4674 || e === 4326 || (e >= 31978 && e <= 31985) || (e >= 32718 && e <= 32725);

/** modelo de elevação: o COG com as altitudes do arquivo e os tiles PNG em Terrain-RGB */
async function processarElevacao(entrada, pasta, avisar) {
  const { gdal, sharp } = bibliotecas(pasta), { src, info, lim } = abrir(gdal, entrada), b = info.bands[0];
  if (info.bands.length !== 1) throw recusar('um modelo de elevação tem uma banda só, a das altitudes; exporte assim');
  if (b.unit && !/^(m|metres?|meters?|metros?)$/i.test(b.unit)) throw recusar('as altitudes precisam estar em metros; o arquivo diz “' + b.unit + '”: converta');
  let min, max; try { ({ minimum: min, maximum: max } = JSON.parse(gdal.info(src, ['-json', '-stats'])).bands[0]); } catch (_) {}
  if (!(min >= -10000 && max <= 10000)) throw recusar('as altitudes do arquivo não são de um terreno (' + (min == null ? 'nenhum ponto com dado' : 'de ' + min + ' a ' + max) + '); confira a unidade e o valor de “sem dado”, corrija');
  const aCada = andamento(avisar), cog = path.join(pasta, 'cog.tif'), mapa = path.join(pasta, 'mapa.tif'), co = ['-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=YES', '-co', 'BIGTIFF=IF_SAFER', '-co', 'OVERVIEW_RESAMPLING=AVERAGE'];
  const cod = Number((/ID\["EPSG",(\d+)\]\]$/.exec(info.coordinateSystem.wkt) || [])[1]), g = src.geoTransform, reto = !g[2] && !g[4] && g[1] > 0 && g[5] < 0, epsg = lido(cod) && reto ? cod : 4674, conv = aCada('convertendo'), prog = ini => ({ progress_cb: f => conv(ini + f / 2) });
  // as cotas são lidas do COG: sem reamostrar, elas são as do arquivo. A cópia em Web Mercator serve só aos tiles
  if (epsg === cod) gdal.translate(cog, src, ['-of', 'COG', ...co], prog(0)).close();
  else gdal.warp(cog, null, [src], ['-of', 'COG', '-t_srs', 'EPSG:4674', '-ot', 'Float32', '-r', 'bilinear', '-dstnodata', 'nan', '-wm', '32', ...co], prog(0)).close();
  gdal.warp(mapa, null, [src], ['-of', 'COG', '-t_srs', 'EPSG:3857', '-ot', 'Float32', '-r', 'bilinear', '-dstnodata', 'nan', '-wm', '32', '-co', 'TILING_SCHEME=GoogleMapsCompatible', ...co], prog(0.5)).close();
  src.close();

  const andar = aCada('tiles'), ds = gdal.open(mapa), zoom = zoomDe(ds), rgb = Buffer.alloc(LADO * LADO * 3);
  const r = await empacotar(pasta, [...tilesDe(lim, zoom)], andar, async q => {
    const d = gdal.translate('', ds, ['-of', 'MEM', '-r', 'bilinear', ...recorte(q)]), alt = d.bands.get(1).pixels.read(0, 0, LADO, LADO); d.close();
    return sharp(terrainRgb(alt, min, rgb), { raw: { width: LADO, height: LADO, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer();          // sem perda: um tom a mais já seria outra altitude
  });
  ds.close();
  return { limites: lim, zoom_max: zoom, ...r, minimo: min, maximo: max, epsg };
}

module.exports = { opcoesDeCor, tilesDe, explicar, processar, terrainRgb, processarElevacao };
if (require.main === module) {
  const avisar = o => fs.writeSync(1, JSON.stringify(o) + '\n');          // escrita direta: durante a conversão o processo não volta ao laço de eventos
  (process.argv[4] === 'elevacao' ? processarElevacao : processar)(process.argv[2], process.argv[3], avisar).then(fim => { avisar({ fim }); process.exit(0); }, e => { avisar({ erro: explicar(e) }); process.exit(1); });
}

/**
 * Imagens 360° (F079) — regras e leitura dos metadados do arquivo (node --test). Sem banco: as rotas são conferidas no teste
 * de API contra o banco local. Os arquivos de teste são montados aqui, byte a byte (EXIF/TIFF, XMP, JPEG, PNG e WebP).
 */
const test = require('node:test');
const assert = require('node:assert');
const I = require('../imagens360');

/* ── montagem de arquivos de teste ────────────────────────────────────── */
const TAM = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };
/** TIFF com IFD0 → GPS (0x8825) e Exif (0x8769); entradas { tag: [tipo, valores] }; valores ASCII como texto */
function tiff(gps, exif, be) {
  const ifds = [{}, gps || null, exif || null];
  if (gps) ifds[0][0x8825] = [4, [0]];
  if (exif) ifds[0][0x8769] = [4, [0]];
  const tamIfd = o => 2 + 12 * Object.keys(o).length + 4;
  const bytesDe = ([tipo, v]) => (tipo === 2 ? Buffer.byteLength(v + '\0', 'latin1') : TAM[tipo] * (tipo === 5 ? v.length / 2 : v.length));
  const ini = []; let pos = 8;
  ifds.forEach((o, k) => { if (!o) return; ini[k] = pos; pos += tamIfd(o); Object.values(o).forEach(e => { const n = bytesDe(e); if (n > 4) pos += n + (n % 2); }); });
  if (gps) ifds[0][0x8825][1] = [ini[1]];
  if (exif) ifds[0][0x8769][1] = [ini[2]];
  const b = Buffer.alloc(pos);
  const w16 = (v, p) => (be ? b.writeUInt16BE(v, p) : b.writeUInt16LE(v, p)), w32 = (v, p) => (be ? b.writeUInt32BE(v, p) : b.writeUInt32LE(v, p));
  b.write(be ? 'MM' : 'II', 0, 'latin1'); w16(42, 2); w32(8, 4);
  const escrever = (tipo, v, p) => {
    if (tipo === 2) b.write(v + '\0', p, 'latin1');
    else v.forEach((x, i) => { if (tipo === 1) b[p + i] = x; else if (tipo === 3) w16(x, p + 2 * i); else w32(x, p + 4 * i); });
  };
  ifds.forEach((o, k) => {
    if (!o) return;
    const tags = Object.keys(o).map(Number).sort((x, y) => x - y);
    let p = ini[k], dados = ini[k] + tamIfd(o);
    w16(tags.length, p); p += 2;
    for (const t of tags) {
      const [tipo, v] = o[t], n = bytesDe(o[t]);
      w16(t, p); w16(tipo, p + 2); w32(tipo === 2 ? n : tipo === 5 ? v.length / 2 : v.length, p + 4);
      if (n <= 4) escrever(tipo, v, p + 8); else { w32(dados, p + 8); escrever(tipo, v, dados); dados += n + (n % 2); }
      p += 12;
    }
    w32(0, p);
  });
  return b;
}
const gms = g => { const a = Math.abs(g), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60 * 1000); return [d, 1, m, 1, s, 1000]; };
function gpsDe(lat, lon, extra) {
  return Object.assign({ 1: [2, lat < 0 ? 'S' : 'N'], 2: [5, gms(lat)], 3: [2, lon < 0 ? 'W' : 'E'], 4: [5, gms(lon)] }, extra || {});
}
const seg = (marca, dados) => { const c = Buffer.alloc(4); c[0] = 0xFF; c[1] = marca; c.writeUInt16BE(dados.length + 2, 2); return Buffer.concat([c, dados]); };
function jpeg(w, h, { tiffBuf, xmp } = {}) {
  const sof = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xFF, 0xD8]),
    tiffBuf ? seg(0xE1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiffBuf])) : Buffer.alloc(0),
    xmp ? seg(0xE1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), Buffer.from(xmp, 'utf8')])) : Buffer.alloc(0),
    seg(0xC0, sof), seg(0xDA, Buffer.from([1, 1, 0, 0, 0x3F, 0])), Buffer.from([0x00, 0xFF, 0xD9])]);
}
const xmpAttr = o => '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" ' +
  Object.entries(o).map(([k, v]) => 'GPano:' + k + '="' + v + '"').join(' ') + '/></rdf:RDF></x:xmpmeta>';
const xmpElem = o => '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/">' +
  Object.entries(o).map(([k, v]) => '<GPano:' + k + '>' + v + '</GPano:' + k + '>').join('') + '</rdf:Description></rdf:RDF></x:xmpmeta>';
function png(w, h, tiffBuf) {
  const bloco = (tipo, d) => { const c = Buffer.alloc(8); c.writeUInt32BE(d.length, 0); c.write(tipo, 4, 'latin1'); return Buffer.concat([c, d, Buffer.alloc(4)]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), bloco('IHDR', ihdr), tiffBuf ? bloco('eXIf', tiffBuf) : Buffer.alloc(0), bloco('IEND', Buffer.alloc(0))]);
}
function webp(blocos) {
  const corpo = Buffer.concat(blocos.map(([tipo, d]) => { const c = Buffer.alloc(8); c.write(tipo, 0, 'latin1'); c.writeUInt32LE(d.length, 4); return Buffer.concat([c, d, Buffer.alloc(d.length % 2)]); }));
  const cab = Buffer.alloc(12); cab.write('RIFF', 0, 'latin1'); cab.writeUInt32LE(corpo.length + 4, 4); cab.write('WEBP', 8, 'latin1');
  return Buffer.concat([cab, corpo]);
}
const perto = (a, b, tol) => assert.ok(Math.abs(a - b) <= (tol || 1e-6), a + ' ≠ ' + b);

/* ── regras ───────────────────────────────────────────────────────────── */
test('conferirCamada: campos, raio sugerido pelo tipo e recusas', () => {
  assert.deepStrictEqual(I.conferirCamada({ nome: '  Ruas   do Centro ', tipo: 'terrestre', acesso: 'logado' }),
    { nome: 'Ruas do Centro', tipo: 'terrestre', acesso: 'logado', raio_busca_m: I.RAIO_PADRAO.terrestre, descricao: null });
  assert.strictEqual(I.conferirCamada({ nome: 'Voo 2026', tipo: 'aerea', acesso: 'publico' }).raio_busca_m, I.RAIO_PADRAO.aerea);
  assert.strictEqual(I.conferirCamada({ nome: 'Voo', tipo: 'aerea', acesso: 'perfil', raio_busca_m: '120,55' }).raio_busca_m, 120.6);
  assert.deepStrictEqual(I.conferirCamada({ acesso: 'publico' }, true), { acesso: 'publico' });
  for (const [c, m] of [[{ nome: 'a', tipo: 'terrestre', acesso: 'perfil' }, /nome/], [{ nome: 'ab', tipo: 'drone', acesso: 'perfil' }, /tipo/],
                        [{ nome: 'ab', tipo: 'aerea', acesso: 'todos' }, /acesso/], [{ nome: 'ab', tipo: 'aerea', acesso: 'perfil', raio_busca_m: 0 }, /raio/],
                        [{ nome: 'ab', tipo: 'aerea', acesso: 'perfil', raio_busca_m: I.RAIO_MAX + 1 }, /raio/], [{ nome: 'ab', tipo: 'aerea', acesso: 'perfil', descricao: 'x'.repeat(1001) }, /descrição/]])
    assert.throws(() => I.conferirCamada(c), m);
  assert.throws(() => I.conferirCamada({ raio_busca_m: '' }, true), /informe o raio/);
});

test('direção e posição informadas', () => {
  assert.strictEqual(I.conferirDirecao(''), null);
  assert.strictEqual(I.conferirDirecao('45,5'), 45.5);
  assert.strictEqual(I.conferirDirecao(360), 0);
  assert.throws(() => I.conferirDirecao(-1), /0 a 360/);
  assert.throws(() => I.conferirDirecao('norte'), /0 a 360/);
  assert.strictEqual(I.conferirPosicao('', null), null);
  assert.deepStrictEqual(I.conferirPosicao('-51,2', '-29.9'), { lon: -51.2, lat: -29.9 });
  assert.throws(() => I.conferirPosicao(-51, ''), /juntas/);
  assert.throws(() => I.conferirPosicao(-200, 10), /juntas/);
  assert.throws(() => I.conferirPosicao(0, 0), /0, 0/);
});

/* ── metadados ────────────────────────────────────────────────────────── */
test('JPEG: dimensões, GPS (sul e oeste), altitude, direção do norte verdadeiro e data da câmera — TIFF II e MM', () => {
  for (const be of [false, true]) {
    const t = tiff(gpsDe(-29.6845, -51.1309, { 5: [1, [0]], 6: [5, [12345, 100]], 0x10: [2, 'T'], 0x11: [5, [9050, 100]] }), { 0x9003: [2, '2026:11:30 14:05:09'] }, be);
    const m = I.metadados(jpeg(4096, 2048, { tiffBuf: t }));
    assert.strictEqual(m.tipo, 'image/jpeg');
    assert.deepStrictEqual([m.largura, m.altura], [4096, 2048]);
    perto(m.gps.lat, -29.6845, 1e-6); perto(m.gps.lon, -51.1309, 1e-6);
    perto(m.altitude, 123.45); perto(m.direcao_exif, 90.5);
    assert.strictEqual(m.data, '2026-11-30 14:05:09');
  }
  const abaixo = I.metadados(jpeg(4000, 2000, { tiffBuf: tiff(gpsDe(10, 20, { 5: [1, [1]], 6: [5, [5, 1]], 0x10: [2, 'M'], 0x11: [5, [10, 1]] }), { 0x9003: [2, '2026:02:30 10:00:00'] }) }));
  assert.strictEqual(abaixo.altitude, -5);
  assert.strictEqual(abaixo.direcao_exif, null, 'norte magnético não vale como direção');
  assert.strictEqual(abaixo.data, null, '30 de fevereiro não existe');
  const sem = I.metadados(jpeg(4000, 2000));
  assert.strictEqual(sem.gps, null); assert.strictEqual(sem.data, null); assert.deepStrictEqual(sem.gpano, {});
});

test('XMP GPano: atributos ou elementos; precedência da posição e da direção', () => {
  const g = { ProjectionType: 'equirectangular', PoseHeadingDegrees: '271.5', FullPanoWidthPixels: 8000, FullPanoHeightPixels: 4000 };
  for (const x of [xmpAttr(g), xmpElem(g)]) {
    const m = I.metadados(jpeg(8000, 4000, { xmp: x, tiffBuf: tiff(gpsDe(-29.7, -51.1, { 0x10: [2, 'T'], 0x11: [5, [45, 1]] })) }));
    assert.strictEqual(m.gpano.ProjectionType, 'equirectangular');
    assert.strictEqual(m.gpano.PoseHeadingDegrees, 271.5);
    const pd = I.posicaoEDirecao(m, {});
    assert.deepStrictEqual([pd.posicao_origem, pd.direcao, pd.direcao_origem], ['exif', 271.5, 'gpano']);
    const man = I.posicaoEDirecao(m, { lon: '-51.2', lat: '-29.8', direcao: '10' });
    assert.deepStrictEqual([man.posicao, man.posicao_origem, man.direcao, man.direcao_origem], [{ lon: -51.2, lat: -29.8 }, 'manual', 10, 'manual']);
  }
  const soExif = I.posicaoEDirecao(I.metadados(jpeg(4000, 2000, { tiffBuf: tiff(gpsDe(-29.7, -51.1, { 0x10: [2, 'T'], 0x11: [5, [45, 1]] })) })), {});
  assert.deepStrictEqual([soExif.direcao, soExif.direcao_origem], [45, 'exif']);
  const nada = I.posicaoEDirecao(I.metadados(jpeg(4000, 2000)), {});
  assert.deepStrictEqual([nada.posicao, nada.direcao], [null, null]);
  const zero = I.posicaoEDirecao(I.metadados(jpeg(4000, 2000, { tiffBuf: tiff({ 1: [2, 'N'], 2: [5, [0, 1, 0, 1, 0, 1]], 3: [2, 'E'], 4: [5, [0, 1, 0, 1, 0, 1]] }) })), {});
  assert.strictEqual(zero.posicao, null, 'GPS 0, 0 é posição ausente');
});

test('conferirPanorama: esfera inteira, recorte GPano e recusas', () => {
  assert.strictEqual(I.conferirPanorama({ largura: 4096, altura: 2048, gpano: {} }), null);
  assert.strictEqual(I.conferirPanorama({ largura: 5376, altura: 2688, gpano: { ProjectionType: 'equirectangular' } }), null);
  const rec = I.conferirPanorama({ largura: 8000, altura: 2000, gpano: { FullPanoWidthPixels: 8000, FullPanoHeightPixels: 4000, CroppedAreaImageWidthPixels: 8000,
    CroppedAreaImageHeightPixels: 2000, CroppedAreaLeftPixels: 0, CroppedAreaTopPixels: 1000 } });
  assert.deepStrictEqual(rec, { haov: 360, vaov: 90, voffset: 0 });
  const alto = I.conferirPanorama({ largura: 4000, altura: 1000, gpano: { FullPanoWidthPixels: 8000, FullPanoHeightPixels: 4000, CroppedAreaImageWidthPixels: 8000,
    CroppedAreaImageHeightPixels: 2000, CroppedAreaLeftPixels: 0, CroppedAreaTopPixels: 0 } });
  assert.deepStrictEqual(alto, { haov: 360, vaov: 90, voffset: 45 }, 'metade de cima da esfera, imagem reduzida à metade');
  assert.strictEqual(I.conferirPanorama({ largura: 8000, altura: 4000, gpano: { FullPanoWidthPixels: 8000, FullPanoHeightPixels: 4000, CroppedAreaImageWidthPixels: 8000,
    CroppedAreaImageHeightPixels: 4000, CroppedAreaLeftPixels: 0, CroppedAreaTopPixels: 0 } }), null);
  for (const [m, re] of [[{ largura: 6000, altura: 2000, gpano: {} }, /dobro da altura/], [{ largura: 1000, altura: 500, gpano: {} }, /largura/],
                         [{ largura: 4096, altura: 2048, gpano: { ProjectionType: 'cylindrical' } }, /cylindrical/], [{ largura: null, altura: null, gpano: {} }, /dimensões/],
                         [{ largura: 8000, altura: 2000, gpano: { FullPanoWidthPixels: 8000, FullPanoHeightPixels: 4000, CroppedAreaImageWidthPixels: 8000, CroppedAreaImageHeightPixels: 2000, CroppedAreaTopPixels: 3000 } }, /sai do panorama/],
                         [{ largura: 8000, altura: 3000, gpano: { FullPanoWidthPixels: 8000, FullPanoHeightPixels: 4000, CroppedAreaImageWidthPixels: 8000, CroppedAreaImageHeightPixels: 2000, CroppedAreaTopPixels: 0 } }, /não conferem/]])
    assert.throws(() => I.conferirPanorama(m), re);
});

test('PNG (IHDR e eXIf) e WebP (VP8X com EXIF, VP8L e VP8)', () => {
  const p = I.metadados(png(4096, 2048, tiff(gpsDe(-29.1, -51.3))));
  assert.deepStrictEqual([p.tipo, p.largura, p.altura], ['image/png', 4096, 2048]);
  perto(p.gps.lat, -29.1, 1e-6);
  const vp8x = Buffer.alloc(10); vp8x[0] = 0x08; vp8x.writeUIntLE(5375, 4, 3); vp8x.writeUIntLE(2687, 7, 3);
  const w = I.metadados(webp([['VP8X', vp8x], ['EXIF', Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff(gpsDe(-28.5, -50.5), { 0x9003: [2, '2025:01:02 03:04:05'] }, true)])]]));
  assert.deepStrictEqual([w.tipo, w.largura, w.altura, w.data], ['image/webp', 5376, 2688, '2025-01-02 03:04:05']);
  perto(w.gps.lon, -50.5, 1e-6);
  const l = Buffer.alloc(5); l[0] = 0x2F; l.writeUInt32LE((4096 - 1) | ((2048 - 1) << 14), 1);
  const wl = I.metadados(webp([['VP8L', l]]));
  assert.deepStrictEqual([wl.largura, wl.altura], [4096, 2048]);
  const v = Buffer.alloc(10); v[3] = 0x9D; v[4] = 0x01; v[5] = 0x2A; v.writeUInt16LE(2048, 6); v.writeUInt16LE(1024, 8);
  const wv = I.metadados(webp([['VP8 ', v]]));
  assert.deepStrictEqual([wv.largura, wv.altura], [2048, 1024]);
});

test('arquivos estranhos não derrubam a leitura', () => {
  assert.strictEqual(I.metadados(Buffer.from('não é imagem nenhuma, só texto')).tipo, null);
  assert.strictEqual(I.metadados(Buffer.alloc(3)).tipo, null);
  const t = tiff(gpsDe(-29, -51), { 0x9003: [2, '2026:11:30 14:05:09'] });
  for (let n = 0; n < t.length; n += 7) {
    const m = I.metadados(jpeg(4096, 2048, { tiffBuf: t.subarray(0, n) }));
    assert.strictEqual(m.tipo, 'image/jpeg');
  }
  const ruim = Buffer.from(t); ruim.writeUInt32LE(0xFFFFFF00, 4);
  assert.strictEqual(I.metadados(jpeg(4096, 2048, { tiffBuf: ruim })).gps, null);
  const cortado = jpeg(4096, 2048, { tiffBuf: t }).subarray(0, 30);
  assert.strictEqual(I.metadados(cortado).largura, null);
});

/* ── geometria ────────────────────────────────────────────────────────── */
test('azimute e ângulo do visualizador para olhar o ponto', () => {
  perto(I.azimute(0, 0, 0, 1), 0); perto(I.azimute(0, 0, 1, 0), 90); perto(I.azimute(0, 0, 0, -1), 180); perto(I.azimute(0, 0, -1, 0), 270);
  perto(I.azimute(-51.13, -29.68, -51.13, -29.67), 0, 1e-6);
  assert.strictEqual(I.yawPara(90, 30), 60);
  assert.strictEqual(I.yawPara(10, 350), 20);
  assert.strictEqual(I.yawPara(200, 0), -160);
  assert.strictEqual(I.yawPara(180, 0), 180);
  assert.strictEqual(I.yawPara(90, null), null);
  assert.strictEqual(I.yawPara(null, 10), null);
});

test('vizinhas: a mais próxima de cada rumo, com o ângulo na imagem aberta (F083)', () => {
  const O = { lon: -51.3, lat: -29.2, direcao: 90, aerea: false }, m = 1 / 111320, P = (n, norte, leste) => ({ n, lat: O.lat + norte * m, lon: O.lon + leste * m / Math.cos(O.lat * Math.PI / 180), dist: Math.hypot(norte, leste) });
  const l = [P('mesma', 0.2, 0), P('L', 0, 10), P('L longe', 1, 20), P('NE', 20, 20), P('S', -40, 0)], v = I.escolherVizinhas(l, O);
  assert.deepStrictEqual(v.map(x => [x.n, Math.round(x.azimute), Math.round(x.yaw), Math.round(x.pitch)]), [['L', 90, 0, -14], ['NE', 45, -45, -5], ['S', 180, 90, -4]]);
  assert.deepStrictEqual(I.escolherVizinhas(l, { ...O, direcao: null, aerea: true }).map(x => [x.yaw, x.pitch]), [[null, 0], [null, 0], [null, 0]]);
  assert.strictEqual(I.escolherVizinhas([P('a', 0.5, 0)], O).length, 1);
});

test('versão da camada: conjunto e nome conferidos; os dois vazios tiram a camada do conjunto (F084)', () => {
  assert.deepStrictEqual(I.conferirVersao({ conjunto: ' Centro ', versao: ' 2026 ', data_ref: '2026-02-28' }), { conjunto: 'Centro', versao: '2026', data_ref: '2026-02-28' });
  for (const b of [null, {}, { conjunto: ' ', versao: '', data_ref: '2026-01-01' }]) assert.strictEqual(I.conferirVersao(b), null);
  for (const [b, m] of [[{ versao: '1' }, 'conjunto'], [{ conjunto: 'C', versao: '1' }, 'conjunto'], [{ conjunto: 'C'.repeat(81), versao: '1' }, 'conjunto'], [{ conjunto: 'Centro' }, 'versão'], [{ conjunto: 'Centro', versao: 'v'.repeat(61) }, 'versão'], ...['2026-02-30', '26-01-01', 'x'].map(d => [{ conjunto: 'Centro', versao: '1', data_ref: d }, 'data'])])
    assert.throws(() => I.conferirVersao(b), e => e.status === 400 && e.message.includes(m), JSON.stringify(b));
});

test('configuração da camada (F082): nome da foto, orientação que vale, altura e recusas', () => {
  const C = require('../imagens360');
  for (const s of ['C:\\fotos\\Pano_01.JPG', 'fotos/pano_01', ' PANO_01.jpeg ', 'pano_01']) assert.strictEqual(C.chaveNome(s), 'pano_01', s);
  assert.strictEqual(C.chaveNome('foto.2026 parte dois'), 'foto.2026 parte dois'); assert.strictEqual(C.chaveNome(null), '');
  const o = (p, c, f) => { const r = C.orientacao(p, c && { correcao_graus: c }, f); return [r.direcao, r.inclinacao, r.rotacao, r.daFeicao]; };
  assert.deepStrictEqual(o(90), [90, null, null, false]); assert.deepStrictEqual(o(null, 5), [null, null, null, false]); assert.deepStrictEqual(o(350, 15), [5, null, null, false]); assert.deepStrictEqual(o(5, -10), [355, null, null, false]);
  assert.deepStrictEqual(o(90, 0, { direcao: '45,5', inclinacao: '-2.5', rotacao: ' 3 ' }), [45.5, -2.5, 3, true]); assert.deepStrictEqual(o(90, 1, { direcao: '1e3', inclinacao: 91, rotacao: 'x' }), [91, null, null, false]);
  assert.strictEqual(o(359.999, 0)[0], 0);
  const v = (de, d) => C.escolherVizinhas([{ dist: d, lon: 0, lat: 0.001 }], Object.assign({ lon: 0, lat: 0 }, de))[0].pitch;
  assert.ok(Math.abs(v({}, 2.5) + 45) < 1e-9); assert.ok(Math.abs(v({ altura: 10 }, 10) + 45) < 1e-9); assert.strictEqual(v({ aerea: true }, 10), 0); assert.ok(Math.abs(v({ aerea: true, altura: 10 }, 10) + 45) < 1e-9);
  assert.deepStrictEqual(C.conferirConfig({ correcao_graus: '1,5', altura_m: '' }), { vetorial_id: null, campo_imagem: null, campo_direcao: null, campo_inclinacao: null, campo_rotacao: null, correcao_graus: 1.5, altura_m: null });
  for (const b of [{ correcao_graus: 180.5 }, { correcao_graus: 'x' }, { altura_m: 0 }, { altura_m: 1001 }]) assert.throws(() => C.conferirConfig(b), { status: 400 });
  assert.throws(() => C.conferirConfig({ vetorial_id: 1 }, ['a']), /nome da foto/); assert.throws(() => C.conferirConfig({ vetorial_id: 1, campo_imagem: 'a', campo_rotacao: 'b' }, ['a']), /rotação/);
});

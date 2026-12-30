/**
 * SGA — Arquivos para baixar: CSV, KML e Shapefile, das feições do WFS (F012; Nova Prata NP55 "downloads")
 *
 * Entram campos [{ nome, rotulo }] e feições [{ id, valores, g }] com g em GeoJSON (longitude ou leste primeiro). Shapefile: "ESRI Shapefile Technical Description" (1998),
 * com um conjunto de arquivos por tipo de geometria, .prj no formato da ESRI e .cpg em UTF-8.
 */
const { zip } = require('./xlsx');

const X = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }, esc = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ' ').replace(/[&<>"']/g, c => X[c]);

/* ── CSV ───────────────────────────────────────────────────────────────── */
/** ponto e vírgula e UTF-8 com BOM, que é como o Excel em português abre; texto que começaria uma fórmula ganha um apóstrofo */
const celula = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s; return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const par = p => p[0] + ' ' + p[1], anel = r => '(' + r.map(par).join(', ') + ')', poli = p => '(' + p.map(anel).join(', ') + ')';
const WKT = { Point: c => 'POINT (' + par(c) + ')', MultiPoint: c => 'MULTIPOINT ' + anel(c), LineString: c => 'LINESTRING ' + anel(c), MultiLineString: c => 'MULTILINESTRING ' + poli(c), Polygon: c => 'POLYGON ' + poli(c), MultiPolygon: c => 'MULTIPOLYGON (' + c.map(poli).join(', ') + ')' };
const wkt = g => (!g ? '' : g.type === 'GeometryCollection' ? 'GEOMETRYCOLLECTION (' + g.geometries.map(wkt).join(', ') + ')' : WKT[g.type](g.coordinates));
const csv = (campos, feicoes) => '\ufeff' + [['id', ...campos.map(c => c.nome), 'geom_wkt'], ...feicoes.map(f => [f.id, ...campos.map(c => f.valores[c.nome]), wkt(f.g)])].map(l => l.map(celula).join(';')).join('\r\n') + '\r\n';

/* ── KML ───────────────────────────────────────────────────────────────── */
const cs = co => '<coordinates>' + co.map(p => p[0] + ',' + p[1]).join(' ') + '</coordinates>', varios = l => '<MultiGeometry>' + l.join('') + '</MultiGeometry>';
const poligono = r => '<Polygon><outerBoundaryIs><LinearRing>' + cs(r[0]) + '</LinearRing></outerBoundaryIs>' + r.slice(1).map(i => '<innerBoundaryIs><LinearRing>' + cs(i) + '</LinearRing></innerBoundaryIs>').join('') + '</Polygon>', linha = l => '<LineString>' + cs(l) + '</LineString>', ponto = p => '<Point>' + cs([p]) + '</Point>';
const KML = { Point: ponto, LineString: linha, Polygon: poligono, MultiPoint: c => varios(c.map(ponto)), MultiLineString: c => varios(c.map(linha)), MultiPolygon: c => varios(c.map(poligono)) };
const geoKml = g => (!g ? '' : g.type === 'GeometryCollection' ? varios(g.geometries.map(geoKml)) : KML[g.type](g.coordinates));
/** a primeira cor do KML é a opacidade, e a ordem é azul, verde, vermelho */
const corKml = (c, op) => Math.round(op * 255).toString(16).padStart(2, '0') + c.slice(5, 7) + c.slice(3, 5) + c.slice(1, 3);
function kml(titulo, campos, feicoes, cor) {
  const c = /^#[0-9a-f]{6}$/i.test(cor || '') ? cor.toLowerCase() : '#1f5fa8';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + esc(titulo) + '</name><Style id="s"><IconStyle><color>' + corKml(c, 1) + '</color></IconStyle><LineStyle><color>' + corKml(c, 1) + '</color><width>2</width></LineStyle><PolyStyle><color>' + corKml(c, 0.2) + '</color></PolyStyle></Style>' +
    feicoes.map(f => { const v = campos.filter(k => f.valores[k.nome] != null && f.valores[k.nome] !== ''); return '<Placemark id="f' + f.id + '"><name>' + esc(v.length ? f.valores[v[0].nome] : f.id) + '</name><styleUrl>#s</styleUrl>' + (v.length ? '<ExtendedData>' + v.map(k => '<Data name="' + esc(k.nome) + '"><displayName>' + esc(k.rotulo) + '</displayName><value>' + esc(f.valores[k.nome]) + '</value></Data>').join('') + '</ExtendedData>' : '') + geoKml(f.g) + '</Placemark>'; }).join('') + '</Document></kml>\n';
}

/* ── Shapefile ─────────────────────────────────────────────────────────── */
const GEOGCS = 'GEOGCS["GCS_SIRGAS_2000",DATUM["D_SIRGAS_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
/** só SIRGAS 2000: em graus ou UTM 17S a 25S; nulo: o sistema não tem .prj aqui */
function prj(srid) {
  if (srid === 4674) return GEOGCS; const z = srid - 31960; if (z < 17 || z > 25) return null;
  return 'PROJCS["SIRGAS_2000_UTM_Zone_' + z + 'S",' + GEOGCS + ',PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",10000000.0],PARAMETER["Central_Meridian",' + (6 * z - 183) + '.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
}
/** nomes de até 10 caracteres, sem repetir */
function nomesDbf(nomes) { const u = new Set(); return nomes.map(n => { const b = n.replace(/[^A-Za-z0-9_]/g, '_'); let x = b.slice(0, 10); for (let i = 2; u.has(x.toUpperCase()); i++) x = b.slice(0, 10 - String(i).length - 1) + '_' + i; u.add(x.toUpperCase()); return x; }); }
/** corta em 254 bytes sem partir uma letra acentuada */
function bytes(v) { let b = Buffer.from(v == null ? '' : String(v).replace(/[\r\n\t]+/g, ' ')); if (b.length > 254) { let n = 254; while ((b[n] & 0xc0) === 0x80) n--; b = b.subarray(0, n); } return b; }
function dbf(campos, feicoes, data) {
  const nomes = nomesDbf(['id', ...campos.map(c => c.nome)]), linhas = feicoes.map(f => [f.id, ...campos.map(c => f.valores[c.nome])].map(bytes)), larg = nomes.map((n, i) => linhas.reduce((m, l) => Math.max(m, l[i].length), 1)), tam = 1 + larg.reduce((a, b) => a + b, 0), cab = 33 + 32 * nomes.length, b = Buffer.alloc(cab + tam * linhas.length + 1, 0x20);
  b.fill(0, 0, cab); b[0] = 3; b[1] = data.getFullYear() - 1900; b[2] = data.getMonth() + 1; b[3] = data.getDate(); b.writeUInt32LE(linhas.length, 4); b.writeUInt16LE(cab, 8); b.writeUInt16LE(tam, 10);
  nomes.forEach((n, i) => { const p = 32 + 32 * i; b.write(n, p, 'latin1'); b[p + 11] = 0x43; b[p + 16] = larg[i]; }); b[cab - 1] = 0x0d;
  linhas.forEach((l, k) => { let p = cab + tam * k + 1; l.forEach((v, i) => { v.copy(b, p); p += larg[i]; }); }); b[b.length - 1] = 0x1a; return b;
}
const area2 = r => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a; };
/** o contorno de fora gira no sentido do relógio, e o de dentro, ao contrário */
const giro = (r, relogio) => ((area2(r) < 0) === relogio ? r : r.slice().reverse()), poligonoShp = p => p.map((r, i) => giro(r, i === 0));
/** partes de uma geometria por tipo do Shapefile: { 1: pontos, 3: linhas, 5: anéis } */
function partes(g, o = { 1: [], 3: [], 5: [] }) {
  if (!g) return o; const c = g.coordinates;
  if (g.type === 'GeometryCollection') g.geometries.forEach(x => partes(x, o)); else if (g.type === 'Point') o[1].push(c); else if (g.type === 'MultiPoint') o[1].push(...c); else if (g.type === 'LineString') o[3].push(c); else if (g.type === 'MultiLineString') o[3].push(...c); else if (g.type === 'Polygon') o[5].push(...poligonoShp(c)); else o[5].push(...c.flatMap(poligonoShp));
  return o;
}
const limites = ps => ps.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
/** tipo 1 (um ponto por feição), 8 (vários), 3 ou 5; regs: por feição, a lista de pontos ou de partes */
function shp(tipo, regs) {
  const corpo = regs.map(r => {
    if (tipo === 1) { const b = Buffer.alloc(20); b.writeInt32LE(1, 0); b.writeDoubleLE(r[0][0], 4); b.writeDoubleLE(r[0][1], 12); return b; }
    const ps = tipo === 8 ? r : r.flat(), n = tipo === 8 ? 0 : r.length, ini = tipo === 8 ? 40 : 44 + 4 * n, b = Buffer.alloc(ini + 16 * ps.length); b.writeInt32LE(tipo, 0); limites(ps).forEach((v, i) => b.writeDoubleLE(v, 4 + 8 * i));
    if (tipo === 8) b.writeInt32LE(ps.length, 36); else { b.writeInt32LE(n, 36); b.writeInt32LE(ps.length, 40); let k = 0; r.forEach((x, i) => { b.writeInt32LE(k, 44 + 4 * i); k += x.length; }); }
    ps.forEach((p, i) => { b.writeDoubleLE(p[0], ini + 16 * i); b.writeDoubleLE(p[1], ini + 16 * i + 8); }); return b;
  });
  const cab = total => { const h = Buffer.alloc(100); h.writeInt32BE(9994, 0); h.writeInt32BE(total / 2, 24); h.writeInt32LE(1000, 28); h.writeInt32LE(tipo, 32); if (regs.length) limites(tipo === 1 || tipo === 8 ? regs.flat() : regs.flat(2)).forEach((v, i) => h.writeDoubleLE(v, 36 + 8 * i)); return h; };
  let pos = 100; const dados = [], ind = []; corpo.forEach((b, i) => { const h = Buffer.alloc(8), x = Buffer.alloc(8); h.writeInt32BE(i + 1, 0); h.writeInt32BE(b.length / 2, 4); x.writeInt32BE(pos / 2, 0); x.writeInt32BE(b.length / 2, 4); dados.push(h, b); ind.push(x); pos += 8 + b.length; });
  return { shp: Buffer.concat([cab(pos), ...dados]), shx: Buffer.concat([cab(100 + 8 * corpo.length), ...ind]) };
}
const SUFIXO = { 1: '_pontos', 3: '_linhas', 5: '_poligonos' };
/** o .zip com .shp, .shx, .dbf, .prj e .cpg; camada com mais de um tipo de geometria dá um conjunto para cada tipo */
function shapefile(nome, campos, feicoes, srid, data = new Date()) {
  const sep = feicoes.map(f => partes(f.g)), tipos = [1, 3, 5].filter(t => sep.some(p => p[t].length)), arq = [];
  for (const t of tipos.length ? tipos : [5]) {
    const quais = feicoes.map((f, i) => i).filter(i => sep[i][t].length), regs = quais.map(i => sep[i][t]), tipo = t === 1 && regs.some(r => r.length > 1) ? 8 : t, s = shp(tipo, regs), base = nome + (tipos.length > 1 ? SUFIXO[t] : '');
    arq.push({ nome: base + '.shp', conteudo: s.shp }, { nome: base + '.shx', conteudo: s.shx }, { nome: base + '.dbf', conteudo: dbf(campos, quais.map(i => feicoes[i]), data) }, { nome: base + '.prj', conteudo: Buffer.from(prj(srid)) }, { nome: base + '.cpg', conteudo: Buffer.from('UTF-8') });
  }
  return zip(arq, data);
}

module.exports = { csv, wkt, kml, shapefile, prj, nomesDbf, bytes, giro };

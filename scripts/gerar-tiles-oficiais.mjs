#!/usr/bin/env node
/**
 * SGA — gera os blocos vetoriais (tiles MVT/PBF) das camadas oficiais do mapa (F005; Luiziana nº 7, Treze de Maio nº 18).
 *
 *   node scripts/gerar-tiles-oficiais.mjs             grava public/data/tiles/<camada>/<z>/<x>/<y>.pbf e o indice.json
 *   node scripts/gerar-tiles-oficiais.mjs --conferir  gera na memória e compara com o que está gravado (sai com 1 se diferir)
 *
 * De onde saem: os mesmos arquivos que o painel já servia inteiros em GeoJSON (public/data/geo/, IBGE Malha 2022, Bairros
 * CD2022 + Censo 2022 e BC250 v2025) e a lista de municípios das "Zonas de risco" (public/src/assets/data/municipios_rs.json).
 * Nada é editado: cada feição leva todos os campos do arquivo de origem e, como identificador, a posição dela no arquivo
 * (a primeira é 1), porque os arquivos não trazem identificador próprio.
 *
 * Formato: Mapbox Vector Tile 2.1 (github.com/mapbox/vector-tile-spec), um arquivo por bloco da grade XYZ em Web Mercator
 * (EPSG:3857), a mesma grade dos blocos do cadastro (server/tilesVetoriais.js). O recorte, a simplificação por zoom e a
 * margem em volta do bloco são do geojson-vt (Mapbox, licença ISC); a gravação em PBF, do vt-pbf (Mapbox, licença MIT).
 * No maior zoom de cada camada a geometria vai sem simplificação; acima dele o painel amplia o bloco desse zoom.
 *
 * Só são gravados os blocos que tocam a janela do Rio Grande do Sul (JANELA): a base de massas d'água traz polígonos do
 * oceano que vão muito além do estado.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEO = path.join(RAIZ, 'public/data/geo');
const SAIDA = path.join(RAIZ, 'public/data/tiles');
const EXTENT = 4096, MARGEM = 64, TOLERANCIA = 3;      // os mesmos extent e margem dos blocos do cadastro
const JANELA = [-58.2, -34.3, -49.2, -26.6];           // oeste, sul, leste, norte (graus): o RS com folga

/* Rios: nos zooms pequenos um bloco cobre o estado inteiro e levaria os 16.631 trechos. Ali entram só os rios mais
   compridos: a soma, em km, dos trechos de mesmo nome nesta base (trecho sem nome conta sozinho). A partir do zoom 9, todos. */
const RIOS_KM = { 4: 200, 5: 200, 6: 100, 7: 50, 8: 20 };

const CAMADAS = {
  uf:      { arq: 'uf_rs.geojson',           nome: 'Limite RS',     fonte: 'IBGE, Malha Territorial 2022',                       zmin: 4, zmax: 9 },
  mun:     { arq: 'municipios_rs.geojson',   nome: 'Municípios',    fonte: 'IBGE, Malha Municipal 2022',                         zmin: 4, zmax: 10 },
  bairros: { arq: 'bairros_rs.geojson',      nome: 'Bairros',       fonte: 'IBGE, Malha de Bairros CD2022 e Censo 2022',         zmin: 8, zmax: 12 },
  rios:    { arq: 'hidro_rios_rs.geojson',   nome: 'Rios BC250',    fonte: 'IBGE, BC250 v2025 (trechos de drenagem com nome)',   zmin: 4, zmax: 10, selecaoKm: RIOS_KM },
  massas:  { arq: 'hidro_massas_rs.geojson', nome: 'Massas d’água', fonte: 'IBGE, BC250 v2025 (massa_dagua)',                    zmin: 4, zmax: 10 },
  risco:   { arq: null,                      nome: 'Zonas de risco', fonte: 'SGA, risco base de protótipo por município (valores sintéticos)', zmin: 4, zmax: 9 },
};

/* ── grade XYZ ──────────────────────────────────────────────────────────── */
const colX = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const linY = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
function faixa(z, caixa) {
  const o = Math.max(caixa[0], JANELA[0]), s = Math.max(caixa[1], JANELA[1]), l = Math.min(caixa[2], JANELA[2]), n = Math.min(caixa[3], JANELA[3]);
  if (!(o < l && s < n)) return null;
  const m = 2 ** z - 1, lim = v => Math.max(0, Math.min(m, v));
  return { x0: lim(colX(o, z)), x1: lim(colX(l, z)), y0: lim(linY(n, z)), y1: lim(linY(s, z)) };
}
function caixaDe(feicoes) {
  let o = Infinity, s = Infinity, l = -Infinity, n = -Infinity;
  const anda = c => { if (typeof c[0] === 'number') { if (c[0] < o) o = c[0]; if (c[0] > l) l = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(anda); };
  feicoes.forEach(f => anda(f.geometry.coordinates));
  return [o, s, l, n];
}

/* ── fontes ─────────────────────────────────────────────────────────────── */
function lerGeo(arq) {
  const fc = JSON.parse(fs.readFileSync(path.join(GEO, arq), 'utf8'));
  return fc.features.map((f, i) => ({ type: 'Feature', id: i + 1, properties: f.properties || {}, geometry: f.geometry }));
}
/** círculo de raio em metros em volta de (lon, lat), em 64 lados: a mesma forma que o mapa desenhava com L.circle */
function circulo(lon, lat, raio) {
  const dLat = raio / 111320, dLon = raio / (111320 * Math.cos(lat * Math.PI / 180)), anel = [];
  for (let i = 0; i < 64; i++) { const a = 2 * Math.PI * i / 64; anel.push([+(lon + dLon * Math.cos(a)).toFixed(6), +(lat + dLat * Math.sin(a)).toFixed(6)]); }
  anel.push(anel[0]);
  return { type: 'Polygon', coordinates: [anel] };
}
function lerRisco() {
  const ms = JSON.parse(fs.readFileSync(path.join(RAIZ, 'public/src/assets/data/municipios_rs.json'), 'utf8'));
  return ms.map((m, i) => {
    const r = m.risco || {}, nivel = r.nivel == null ? 1 : r.nivel;
    return { type: 'Feature', id: i + 1, geometry: circulo(m.lng, m.lat, 3000 + nivel * 2000),       // o raio que o mapa já usava: 3 km + 2 km por nível
      properties: { nome: m.nome, cod_ibge: m.cod_ibge, nivel, nivel_str: r.nivel_str == null ? null : r.nivel_str, score: r.score_ia == null ? null : r.score_ia,
        cor: r.cor || '#4BAF82', populacao: m.populacao == null ? null : m.populacao, bacia: m.bacia_hidrografica || null } };
  });
}
/** comprimento em km de uma linha em graus (aproximação plana local, suficiente para escolher os rios por tamanho) */
function km(coords) {
  let t = 0;
  for (let i = 1; i < coords.length; i++) {
    const lat = (coords[i][1] + coords[i - 1][1]) / 2 * Math.PI / 180;
    t += Math.hypot((coords[i][0] - coords[i - 1][0]) * 111.32 * Math.cos(lat), (coords[i][1] - coords[i - 1][1]) * 110.57);
  }
  return t;
}
function kmPorRio(feicoes) {
  const soma = new Map(), de = f => f.geometry.type === 'LineString' ? km(f.geometry.coordinates) : f.geometry.coordinates.reduce((a, l) => a + km(l), 0);
  feicoes.forEach(f => { const n = f.properties.nome; if (n) soma.set(n, (soma.get(n) || 0) + de(f)); });
  return f => { const n = f.properties.nome; return n ? soma.get(n) : de(f); };
}

/* ── geração ────────────────────────────────────────────────────────────── */
/** Nos zooms pequenos a simplificação deixa anéis sem área (três pontos em linha) e linhas de um ponto só, que a especificação
    do MVT não aceita num polígono ou numa linha: saem do bloco, e a feição que fica sem geometria sai junto. */
function limpar(t) {
  if (!t) return t;
  const area2 = a => { let s = 0; for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j][0] - a[i][0]) * (a[j][1] + a[i][1]); return s; };
  const distintos = a => new Set(a.map(p => p[0] + ',' + p[1])).size;
  const feicoes = [];
  for (const f of t.features) {
    let g = f.geometry;
    if (f.type === 3) g = g.filter(a => a.length >= 4 && area2(a) !== 0);
    else if (f.type === 2) g = g.filter(a => distintos(a) >= 2);
    if (g.length) feicoes.push(g.length === f.geometry.length ? f : Object.assign({}, f, { geometry: g }));
  }
  return Object.assign({}, t, { features: feicoes });
}

function gerarCamada(k) {
  const def = CAMADAS[k], feicoes = def.arq ? lerGeo(def.arq) : lerRisco(), caixa = caixaDe(feicoes);
  const indice = fs0 => geojsonvt({ type: 'FeatureCollection', features: fs0 }, { maxZoom: def.zmax, indexMaxZoom: Math.min(5, def.zmax), tolerance: TOLERANCIA, extent: EXTENT, buffer: MARGEM });
  const indices = new Map();           // um índice por seleção (limite de km); sem seleção, um só
  const comp = def.selecaoKm ? kmPorRio(feicoes) : null;
  const para = z => {
    const lim = def.selecaoKm && def.selecaoKm[z] != null ? def.selecaoKm[z] : 0;
    if (!indices.has(lim)) indices.set(lim, indice(lim ? feicoes.filter(f => comp(f) >= lim) : feicoes));
    return indices.get(lim);
  };
  const blocos = [];
  for (let z = def.zmin; z <= def.zmax; z++) {
    const fx = faixa(z, caixa); if (!fx) continue;
    const ix = para(z);
    for (let x = fx.x0; x <= fx.x1; x++) for (let y = fx.y0; y <= fx.y1; y++) {
      const t = limpar(ix.getTile(z, x, y));
      if (!t || !t.features.length) continue;
      blocos.push({ z, x, y, n: t.features.length, pbf: Buffer.from(vtpbf.fromGeojsonVt({ [k]: t }, { version: 2, extent: EXTENT })) });
    }
  }
  const campos = [...new Set(feicoes.flatMap(f => Object.keys(f.properties)))];
  return { def, feicoes: feicoes.length, campos, blocos };
}

function resumoCamada(k, g) {
  const mapa = {};
  g.blocos.forEach(b => { ((mapa[b.z] = mapa[b.z] || {})[b.x] = mapa[b.z][b.x] || []).push(b.y); });
  const o = { nome: g.def.nome, fonte: g.def.fonte, arquivo: g.def.arq || 'src/assets/data/municipios_rs.json', zmin: g.def.zmin, zmax: g.def.zmax, extent: EXTENT, margem: MARGEM,
    feicoes: g.feicoes, campos: g.campos, nBlocos: g.blocos.length, bytes: g.blocos.reduce((a, b) => a + b.pbf.length, 0), blocos: mapa };
  if (g.def.selecaoKm) o.selecaoKm = g.def.selecaoKm;
  return o;
}

const conferir = process.argv.includes('--conferir');
const geradas = {}, hash = crypto.createHash('sha256');
for (const k of Object.keys(CAMADAS)) {
  geradas[k] = gerarCamada(k);
  geradas[k].blocos.forEach(b => hash.update(`${k}/${b.z}/${b.x}/${b.y}:`).update(b.pbf));
}
const indice = { formato: 'Mapbox Vector Tile 2.1 (PBF)', grade: 'XYZ em Web Mercator (EPSG:3857)', endereco: 'data/tiles/{camada}/{z}/{x}/{y}.pbf',
  gerador: 'scripts/gerar-tiles-oficiais.mjs', versao: hash.digest('hex').slice(0, 12), janela: JANELA, camadas: {} };
for (const k of Object.keys(geradas)) indice.camadas[k] = resumoCamada(k, geradas[k]);
const textoIndice = JSON.stringify(indice) + '\n';

if (conferir) {
  const dif = [];
  let gravado = null; try { gravado = fs.readFileSync(path.join(SAIDA, 'indice.json'), 'utf8'); } catch (_) {}
  if (gravado !== textoIndice) dif.push('indice.json');
  for (const k of Object.keys(geradas)) for (const b of geradas[k].blocos) {
    const arq = path.join(SAIDA, k, String(b.z), String(b.x), b.y + '.pbf');
    let d = null; try { d = fs.readFileSync(arq); } catch (_) {}
    if (!d || !d.equals(b.pbf)) dif.push(path.relative(SAIDA, arq));
  }
  const esperados = new Set(Object.keys(geradas).flatMap(k => geradas[k].blocos.map(b => `${k}/${b.z}/${b.x}/${b.y}.pbf`)));
  const anda = (dir, rel) => { for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) { const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) anda(path.join(dir, e.name), r); else if (r.endsWith('.pbf') && !esperados.has(r)) dif.push('sobrando: ' + r); } };
  anda(SAIDA, '');
  if (dif.length) { console.error('Blocos diferentes das fontes (' + dif.length + '): ' + dif.slice(0, 10).join(', ') + (dif.length > 10 ? '…' : '') + '\nRode: node scripts/gerar-tiles-oficiais.mjs'); process.exit(1); }
  console.log('Blocos conferem com as fontes: versão ' + indice.versao);
} else {
  for (const k of Object.keys(geradas)) {
    fs.rmSync(path.join(SAIDA, k), { recursive: true, force: true });
    for (const b of geradas[k].blocos) {
      const dir = path.join(SAIDA, k, String(b.z), String(b.x));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, b.y + '.pbf'), b.pbf);
    }
  }
  fs.mkdirSync(SAIDA, { recursive: true });
  fs.writeFileSync(path.join(SAIDA, 'indice.json'), textoIndice);
}
for (const k of Object.keys(geradas)) {
  const g = geradas[k], porZ = {};
  g.blocos.forEach(b => { const p = porZ[b.z] = porZ[b.z] || { n: 0, bytes: 0, maior: 0 }; p.n++; p.bytes += b.pbf.length; if (b.pbf.length > p.maior) p.maior = b.pbf.length; });
  console.log(k.padEnd(8), String(g.feicoes).padStart(6) + ' feições', String(g.blocos.length).padStart(5) + ' blocos', (indice.camadas[k].bytes / 1024).toFixed(0).padStart(6) + ' KB |',
    Object.keys(porZ).map(z => `z${z}: ${porZ[z].n} (maior ${(porZ[z].maior / 1024).toFixed(0)} KB)`).join(' · '));
}
console.log('versão', indice.versao);

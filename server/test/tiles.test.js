/**
 * Blocos vetoriais (MVT/PBF) do cadastro — F005 (node --test). Sem banco e sem rede: o banco (db) e o Supabase Auth
 * (fetch) são simulados. O conteúdo dos blocos gerados pelo PostGIS é conferido no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';

const estado = { consultas: [], probe: 53, tabelas: true, mvt: Buffer.alloc(0), erro: null };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    estado.consultas.push({ sql: s, params });
    if (/'teste', 4096/.test(s)) { if (estado.probe instanceof Error) throw estado.probe; return { rows: [{ n: estado.probe }] }; }
    if (/to_regclass/.test(s)) return { rows: [{ tem: estado.tabelas }] };
    if (/AS mvt$/.test(s)) { if (estado.erro) throw estado.erro; return { rows: [{ mvt: estado.mvt }] }; }
    return { rows: [] };
  },
} };
const USUARIOS = {
  'tok-comum': { id: '1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-auto': { id: '2', email: 'cidadao@exemplo.com', app_metadata: { origem: 'autocadastro', municipio: 4307906 } },
};
global.fetch = async (url, opts) => {
  const tok = ((opts && opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '');
  const u = USUARIOS[tok];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};

const TV = require('../tilesVetoriais');
const cad = require('../routes/cadastro');
const L = TV.LIMITE;

/* ── regras ─────────────────────────────────────────────────────────────── */
test('retângulo do bloco na grade XYZ do Web Mercator (o mesmo do ST_TileEnvelope)', () => {
  assert.deepStrictEqual(TV.envelope(0, 0, 0), [-L, -L, L, L]);
  assert.deepStrictEqual(TV.envelope(1, 0, 0), [-L, 0, 0, L], 'x = 0, y = 0: canto superior esquerdo (y para baixo)');
  assert.deepStrictEqual(TV.envelope(1, 1, 1), [0, -L, L, 0]);
  const t = 2 * L / 65536, b = TV.envelope(16, 23420, 38335);
  assert.ok(Math.abs(b[0] - (-L + 23420 * t)) < 1e-6 && Math.abs(b[3] - (L - 38335 * t)) < 1e-6);
  assert.ok(Math.abs(b[2] - b[0] - t) < 1e-6 && Math.abs(b[3] - b[1] - t) < 1e-6, 'bloco quadrado');
});

test('pedido conferido: zoom, x, y na grade, camadas conhecidas e sem repetição, em ordem fixa', () => {
  const C = cad.CAMADAS, ok = (p, q) => TV.conferir(p, q, C);
  assert.deepStrictEqual(ok({ z: '16', x: '23420', y: '38335' }, { camadas: 'logradouros,lotes,quadras' }),
    { z: 16, x: 23420, y: 38335, camadas: ['quadras', 'lotes', 'logradouros'] }, 'ordem de desenho fixa, não a do pedido');
  const erro = (p, q, re) => assert.throws(() => ok(p, q), e => e.status === 400 && re.test(e.message), re.source);
  erro({ z: '23', x: '0', y: '0' }, { camadas: 'lotes' }, /zoom inválido/);
  erro({ z: '-1', x: '0', y: '0' }, { camadas: 'lotes' }, /zoom inválido/);
  erro({ z: '2', x: '4', y: '0' }, { camadas: 'lotes' }, /fora da grade/);
  erro({ z: '2', x: '0', y: '4' }, { camadas: 'lotes' }, /fora da grade/);
  erro({ z: '2', x: '1.5', y: '0' }, { camadas: 'lotes' }, /fora da grade/);
  erro({ z: '16', x: '1', y: '1' }, {}, /informe as camadas/);
  erro({ z: '16', x: '1', y: '1' }, { camadas: 'lotes,pessoas' }, /camada desconhecida: pessoas/);
  erro({ z: '16', x: '1', y: '1' }, { camadas: 'lotes,lotes' }, /camada repetida/);
  erro({ z: '16', x: '1', y: '1' }, { camadas: 'lotes,'.repeat(11) + 'lotes' }, /camadas demais/);
  assert.deepStrictEqual(TV.noZoom(['quadras', 'lotes', 'logradouros'], 12), { dentro: ['quadras', 'logradouros'], fora: ['lotes'] });
  assert.deepStrictEqual(TV.noZoom(['quadras', 'lotes'], 13), { dentro: ['quadras', 'lotes'], fora: [] });
});

test('consulta: uma camada do MVT por camada do cadastro, com o id e os campos da rota GeoJSON, só do município', () => {
  const s = TV.sql(['quadras', 'lotes'], cad.CAMADAS).replace(/\s+/g, ' ');
  assert.match(s, /ST_AsMVT\(q\.\*, 'quadras', 4096, 'geom', 'id'\)/);
  assert.match(s, /ST_AsMVT\(q\.\*, 'lotes', 4096, 'geom', 'id'\)/);
  assert.match(s, /t\.inscricao::text AS inscricao, t\.cod_lote::text AS cod_lote/);
  assert.match(s, /FROM cad_lotes t, e, c WHERE t\.cod_ibge = \$1 AND t\.geom OPERATOR\(extensions\.&&\) c\.caixa/);
  assert.match(s, /ST_AsMVTGeom\(extensions\.ST_Transform\(t\.geom, 3857\), e\.env::extensions\.box2d, 4096, 64, true\)/);
  assert.match(s, /ST_MakeEnvelope\(\$2, \$3, \$4, \$5, 3857\)/);
  assert.match(s, /ST_Transform\(extensions\.ST_Expand\(e\.env, \$6\), 4674\)/);
  assert.strictEqual((s.match(/ \|\| /g) || []).length, 1, 'as duas camadas concatenadas');
  const v = TV.valores(4307906, 16, 23420, 38335), b = TV.envelope(16, 23420, 38335);
  assert.deepStrictEqual(v.slice(0, 5), [4307906].concat(b));
  assert.ok(Math.abs(v[5] - (b[2] - b[0]) * 64 / 4096) < 1e-9, 'margem = 64 unidades do bloco, em metros');
});

test('o banco gera MVT? confirmado uma vez vale para sempre; sem confirmação, confere de novo depois de um minuto', async () => {
  const db = require('../db');
  TV._reiniciar(); estado.consultas = []; estado.probe = 53;
  assert.strictEqual(await TV.disponivel(db), true);
  assert.strictEqual(await TV.disponivel(db), true);
  assert.strictEqual(estado.consultas.length, 1, 'sim fica guardado');
  TV._reiniciar(); estado.consultas = []; estado.probe = 0;
  assert.strictEqual(await TV.disponivel(db), false, 'bloco vazio: não gera');
  estado.probe = 53;
  assert.strictEqual(await TV.disponivel(db), false, 'o não fica guardado por um minuto');
  assert.strictEqual(estado.consultas.length, 1);
  TV._reiniciar(); estado.probe = Object.assign(new Error('Missing libprotobuf-c'), { code: 'XX000' });
  assert.strictEqual(await TV.disponivel(db), false, 'PostGIS sem protobuf');
  TV._reiniciar(); estado.probe = 53;
});

/* ── rota ───────────────────────────────────────────────────────────────── */
const express = require('express');
const app = express();
app.use('/api/cadastro', require('../routes/tiles'));
let server, porta;
test.before(() => new Promise(ok => { server = app.listen(0, () => { porta = server.address().port; ok(); }); }));
test.after(() => server.close());
const get = (rota, cab = {}) => new Promise((ok, erro) => http.get({ host: '127.0.0.1', port: porta, path: rota, headers: cab }, r => {
  const b = []; r.on('data', d => b.push(d)); r.on('end', () => ok({ status: r.statusCode, h: r.headers, corpo: Buffer.concat(b) }));
}).on('error', erro));
const T = '/api/cadastro/4307906/tiles/16/23420/38335.pbf?camadas=lotes,quadras';
const COMUM = { Authorization: 'Bearer tok-comum' };

test('rota: login exigido; bloco binário com o tipo do MVT, cache só no navegador e parâmetros do retângulo', async () => {
  TV._reiniciar(); estado.probe = 53; estado.erro = null; estado.mvt = Buffer.from([0x1a, 0x02, 0x08, 0x01]);
  assert.strictEqual((await get(T)).status, 401);
  estado.consultas = [];
  const r = await get(T, Object.assign({ 'Accept-Encoding': 'identity' }, COMUM));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.h['content-type'], 'application/vnd.mapbox-vector-tile');
  assert.strictEqual(r.h['cache-control'], 'private, max-age=30');
  assert.match(r.h.vary, /Authorization/);
  assert.ok(r.corpo.equals(estado.mvt));
  const q = estado.consultas.find(c => /AS mvt$/.test(c.sql));
  assert.deepStrictEqual(q.params, TV.valores(4307906, 16, 23420, 38335));
  assert.match(q.sql, /'quadras'.*'lotes'/, 'quadras antes dos lotes');
});

test('rota: bloco grande vai comprimido (gzip) para quem aceita; pequeno ou sem gzip vai como está', async () => {
  estado.mvt = Buffer.alloc(4000, 7);
  const r = await get(T, Object.assign({ 'Accept-Encoding': 'gzip, deflate' }, COMUM));
  assert.strictEqual(r.h['content-encoding'], 'gzip');
  assert.ok(zlib.gunzipSync(r.corpo).equals(estado.mvt));
  const s = await get(T, Object.assign({ 'Accept-Encoding': 'identity' }, COMUM));
  assert.strictEqual(s.h['content-encoding'], undefined); assert.ok(s.corpo.equals(estado.mvt));
  estado.mvt = Buffer.alloc(100, 7);
  const p = await get(T, Object.assign({ 'Accept-Encoding': 'gzip' }, COMUM));
  assert.strictEqual(p.h['content-encoding'], undefined, 'até 512 bytes não compensa');
});

test('rota: 204 sem consulta abaixo do zoom mínimo; 204 com bloco vazio; recusas de pedido inválido', async () => {
  estado.consultas = [];
  const z = await get('/api/cadastro/4307906/tiles/12/1463/2395.pbf?camadas=lotes', COMUM);
  assert.strictEqual(z.status, 204);
  assert.strictEqual(estado.consultas.filter(c => /AS mvt$/.test(c.sql)).length, 0, 'nada consultado');
  estado.mvt = Buffer.alloc(0);
  assert.strictEqual((await get(T, COMUM)).status, 204);
  assert.strictEqual((await get('/api/cadastro/43079/tiles/16/1/1.pbf?camadas=lotes', COMUM)).status, 400);
  assert.strictEqual((await get('/api/cadastro/4307906/tiles/16/70000/1.pbf?camadas=lotes', COMUM)).status, 400);
  assert.strictEqual((await get('/api/cadastro/4307906/tiles/16/1/1.pbf?camadas=senhas', COMUM)).status, 400);
});

test('rota: camada de tabela ainda não criada fica de fora; banco sem MVT responde 503; cadastro não instalado, 503', async () => {
  cad._reiniciarEdif(); estado.tabelas = false; estado.consultas = []; estado.mvt = Buffer.from([0x1a, 0x00]);
  assert.strictEqual((await get('/api/cadastro/4307906/tiles/16/23420/38335.pbf?camadas=edificacoes', COMUM)).status, 204);
  await get('/api/cadastro/4307906/tiles/16/23420/38335.pbf?camadas=lotes,edificacoes', COMUM);
  const q = estado.consultas.find(c => /AS mvt$/.test(c.sql));
  assert.ok(q && !/cad_edificacoes/.test(q.sql) && /cad_lotes/.test(q.sql));
  cad._reiniciarEdif(); estado.tabelas = true;
  TV._reiniciar(); estado.probe = 0;
  const r = await get(T, COMUM);
  assert.strictEqual(r.status, 503); assert.match(JSON.parse(r.corpo).erro, /não gera blocos vetoriais/);
  TV._reiniciar(); estado.probe = 53;
  estado.erro = Object.assign(new Error('relation "cad_lotes" does not exist'), { code: '42P01' });
  const s = await get(T, COMUM);
  assert.strictEqual(s.status, 503); assert.match(JSON.parse(s.corpo).erro, /não instalado/);
  estado.erro = null;
});

test('rota: quem se autocadastrou só vê os blocos do próprio município', async () => {
  estado.mvt = Buffer.from([0x1a, 0x00]);
  const AUTO = { Authorization: 'Bearer tok-auto', 'Accept-Encoding': 'identity' };
  assert.strictEqual((await get(T, AUTO)).status, 200);
  const r = await get('/api/cadastro/4300000/tiles/16/23420/38335.pbf?camadas=lotes', AUTO);
  assert.strictEqual(r.status, 403);
});

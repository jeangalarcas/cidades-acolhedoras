/**
 * Modelos de elevação do município (node --test). Sem rede e sem banco: login e banco simulados.
 * A leitura das altitudes é do navegador e é conferida no teste de tela com arquivos de superfície conhecida.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const M = require('../modelosElevacao');

const TIF = { nome: ' MDT  2024 ', tipo: 'MDT', formato: 'geotiff', url: 'https://dados.prefeitura.rs.gov.br/mdt/mdt_2024.tif', fonte: 'Aerolevantamento 2024', datum_vertical: 'Imbituba' };
const BLO = { nome: 'MDS blocos', tipo: 'MDS', formato: 'blocos', url: 'https://tiles.exemplo.com/mds/{z}/{x}/{y}.png', codificacao: 'mapbox', zoom: 15 };

test('modelo: cadastro de arquivo GeoTIFF e de blocos conferidos e limpos', () => {
  assert.deepStrictEqual(M.conferirModelo(TIF), { nome: 'MDT 2024', tipo: 'MDT', formato: 'geotiff', url: TIF.url, codificacao: null, zoom: null, fonte: 'Aerolevantamento 2024', datum_vertical: 'Imbituba', observacao: null, ativo: true, ordem: 0 });
  assert.deepStrictEqual(M.conferirModelo(Object.assign({}, BLO, { ativo: false, ordem: '3' })), { nome: 'MDS blocos', tipo: 'MDS', formato: 'blocos', url: BLO.url, codificacao: 'mapbox', zoom: 15, fonte: null, datum_vertical: null, observacao: null, ativo: false, ordem: 3 });
  // num arquivo, codificação e zoom não são guardados mesmo que venham
  assert.deepStrictEqual([M.conferirModelo(Object.assign({}, TIF, { codificacao: 'mapbox', zoom: 14 })).codificacao, M.conferirModelo(Object.assign({}, TIF, { zoom: 14 })).zoom], [null, null]);
});

test('modelo: entradas recusadas', () => {
  const com = (base, x) => () => M.conferirModelo(Object.assign({}, base, x));
  assert.throws(com(TIF, { nome: 'M' }), /nome de 2 a 80/); assert.throws(com(TIF, { nome: 'x'.repeat(81) }), /nome de 2 a 80/);
  assert.throws(com(TIF, { tipo: 'MDE' }), /tipo inválido/); assert.throws(com(TIF, { formato: 'ecw' }), /formato inválido/);
  assert.throws(com(TIF, { url: '' }), /informe o endereço/); assert.throws(com(TIF, { url: 'http://dados.gov.br/mdt.tif' }), /https/);
  assert.throws(com(TIF, { url: 'javascript:alert(1)' }), /https/); assert.throws(com(TIF, { url: 'https://usuario:senha@dados.gov.br/mdt.tif' }), /usuário e senha/);
  assert.throws(com(TIF, { url: 'https://dados.gov.br/m dt.tif' }), /caracteres não aceitos/); assert.throws(com(TIF, { url: 'https://dados.gov.br/"><script>' }), /caracteres não aceitos/);
  assert.throws(com(TIF, { url: 'https://dados.gov.br/' + 'a'.repeat(600) }), /muito longo/); assert.throws(com(TIF, { url: 'https://dados.gov.br/{z}/{x}/{y}.png' }), /sem \{z\}/);
  assert.throws(com(BLO, { url: 'https://tiles.exemplo.com/mds/{z}/{x}.png' }), /precisa ter \{z\}, \{x\} e \{y\}/); assert.throws(com(BLO, { url: 'https://tiles.exemplo.com/{s}/{z}/{x}/{y}.png' }), /só aceita as marcas/);
  assert.throws(com(BLO, { codificacao: 'rgb' }), /codificação/); assert.throws(com(BLO, { zoom: 4 }), /zoom/); assert.throws(com(BLO, { zoom: 12.5 }), /zoom/); assert.throws(com(BLO, { zoom: undefined }), /zoom/);
  assert.throws(com(TIF, { ordem: -1 }), /ordem/); assert.throws(() => M.conferirModelo(null), /envie os dados/);
});

/* ── rotas ─────────────────────────────────────────────────────────────── */
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let temTabela = true, quantos = 1, repetido = false;
const LINHA = { id: '7', nome: 'MDT 2024', tipo: 'MDT', formato: 'geotiff', url: TIF.url, codificacao: null, zoom: null, fonte: null, datum_vertical: null, observacao: null, ativo: true, ordem: 0, atualizado_em: '2026-12-19T09:00:00Z' };
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: [] };   // projeto do município (F006): consulta fixa pelo código IBGE, sem projeto
  consultas.push({ sql: s, params });
  if (!temTabela) { const e = new Error('relation "mapa_modelos_elevacao" does not exist'); e.code = '42P01'; throw e; }
  if (/^SELECT count/.test(s)) return { rows: [{ n: quantos }] };
  if (/^INSERT/.test(s)) { if (repetido) { const e = new Error('duplicate key'); e.code = '23505'; throw e; } return { rows: [LINHA] }; }
  if (/^UPDATE/.test(s)) return { rows: params[1] === 7 ? [LINHA] : [] };
  if (/^DELETE/.test(s)) return { rows: params[1] === 7 ? [{ id: '7', nome: 'MDT 2024' }] : [] };
  if (/^SELECT id, nome/.test(s)) return { rows: [Object.assign({}, LINHA, /criado_por_email/.test(s) ? { criado_por_email: 'jean@jm.eng', atualizado_por_email: 'jean@jm.eng' } : {})] };
  return { rows: [] };
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder } };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const app = express(); app.use(express.json()); app.use('/api/relevo', require('../routes/relevo'));
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/relevo/'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo, ibge) {
  const r = await fetchReal(raiz + (ibge || '4307906') + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}

test('rotas: ler exige login; cadastrar, alterar e excluir exigem o administrador', async () => {
  assert.strictEqual((await chamar('GET', '/modelos')).status, 401);
  consultas.length = 0;
  assert.strictEqual((await chamar('POST', '/modelos', 'tok-comum', TIF)).status, 403);
  assert.strictEqual((await chamar('PUT', '/modelo/7', 'tok-comum', TIF)).status, 403);
  assert.strictEqual((await chamar('DELETE', '/modelo/7', 'tok-comum')).status, 403);
  assert.strictEqual((await chamar('POST', '/modelos', null, TIF)).status, 401);
  assert.strictEqual(consultas.length, 0, 'nada chega ao banco sem o perfil');
});

test('rotas: usuário comum recebe só os modelos ativos, sem os campos de gestão; o administrador recebe todos', async () => {
  consultas.length = 0;
  const c = await chamar('GET', '/modelos', 'tok-comum');
  assert.strictEqual(c.status, 200); assert.strictEqual(c.corpo.admin, false); assert.ok(/AND ativo/.test(consultas[0].sql)); assert.ok(!/criado_por_email/.test(consultas[0].sql));
  assert.deepStrictEqual(Object.keys(c.corpo.modelos[0]).sort(), ['atualizado_em', 'codificacao', 'datum_vertical', 'fonte', 'formato', 'id', 'nome', 'observacao', 'tipo', 'url', 'zoom']);
  consultas.length = 0;
  const a = await chamar('GET', '/modelos', 'tok-admin');
  assert.strictEqual(a.corpo.admin, true); assert.ok(!/AND ativo/.test(consultas[0].sql)); assert.strictEqual(a.corpo.modelos[0].ativo, true); assert.strictEqual(a.corpo.modelos[0].criado_por_email, 'jean@jm.eng');
});

test('rotas: administrador cadastra, altera e exclui; entrada ruim, nome repetido e limite são recusados', async () => {
  consultas.length = 0; quantos = 1; repetido = false;
  const r = await chamar('POST', '/modelos', 'tok-admin', TIF);
  assert.strictEqual(r.status, 201); assert.strictEqual(r.corpo.id, 7);
  const ins = consultas.find(c => /^INSERT/.test(c.sql));
  assert.deepStrictEqual(ins.params, [4307906, 'MDT 2024', 'MDT', 'geotiff', TIF.url, null, null, 'Aerolevantamento 2024', 'Imbituba', null, true, 0, 'jean@jm.eng']);
  consultas.length = 0;
  assert.strictEqual((await chamar('POST', '/modelos', 'tok-admin', Object.assign({}, TIF, { url: 'http://x.gov.br/a.tif' }))).status, 400);
  assert.strictEqual((await chamar('PUT', '/modelo/abc', 'tok-admin', TIF)).status, 400);
  assert.strictEqual((await chamar('GET', '/modelos', 'tok-admin', null, '43')).status, 400);
  assert.strictEqual(consultas.length, 0);
  quantos = M.MAX_MODELOS; const lim = await chamar('POST', '/modelos', 'tok-admin', TIF); assert.strictEqual(lim.status, 409); assert.ok(/limite de 20/.test(lim.corpo.erro)); quantos = 1;
  repetido = true; const rep = await chamar('POST', '/modelos', 'tok-admin', TIF); assert.strictEqual(rep.status, 409); assert.ok(/já existe/.test(rep.corpo.erro)); repetido = false;
  assert.strictEqual((await chamar('PUT', '/modelo/7', 'tok-admin', BLO)).status, 200);
  assert.strictEqual((await chamar('PUT', '/modelo/8', 'tok-admin', BLO)).status, 404);
  assert.deepStrictEqual((await chamar('DELETE', '/modelo/7', 'tok-admin')).corpo, { excluido: 7, nome: 'MDT 2024' });
  assert.strictEqual((await chamar('DELETE', '/modelo/8', 'tok-admin')).status, 404);
});

test('rotas: ambiente sem a tabela responde 503 com habilitado:false', async () => {
  temTabela = false;
  try {
    for (const [m, c, t, b] of [['GET', '/modelos', 'tok-comum'], ['POST', '/modelos', 'tok-admin', TIF], ['DELETE', '/modelo/7', 'tok-admin']]) { const r = await chamar(m, c, t, b); assert.strictEqual(r.status, 503, c); assert.strictEqual(r.corpo.habilitado, false); }
  } finally { temTabela = true; }
});

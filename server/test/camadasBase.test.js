/**
 * Camadas base do município (node --test). Sem rede e sem banco: login e banco simulados.
 * O desenho das camadas é do navegador e é conferido no teste de tela com imagens sintéticas.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const C = require('../camadasBase');

const XYZ = { nome: ' Ortofoto  2024 ', tipo: 'xyz', url: 'https://tiles.prefeitura.rs.gov.br/orto2024/{z}/{x}/{y}.jpg' };
const WMS = { nome: 'Ortofoto WMS', grupo: 'Ortofotos', tipo: 'wms', url: 'https://geo.prefeitura.rs.gov.br/geoserver/wms', wms_camadas: 'cadastro:orto_2019 , cadastro:ruas' };
const TIF = { nome: 'Mosaico drone', tipo: 'geotiff', url: 'https://dados.prefeitura.rs.gov.br/orto/mosaico.tif' };
const PADRAO = { wms_camadas: null, wms_formato: null, wms_versao: null, transparente: false, oeste: null, sul: null, leste: null, norte: null, zoom_min: 0, zoom_max: 22, zoom_nativo_max: null,
  opacidade: 1, brilho: 1, contraste: 1, saturacao: 1, atribuicao: null, observacao: null, ativo: true, ordem: 0 };

test('camada base: cadastros de blocos, WMS e GeoTIFF conferidos e limpos', () => {
  assert.deepStrictEqual(C.conferirCamada(XYZ), Object.assign({ nome: 'Ortofoto 2024', grupo: 'Imagens do município', tipo: 'xyz', url: XYZ.url }, PADRAO));
  assert.deepStrictEqual(C.conferirCamada(Object.assign({}, XYZ, { tipo: 'tms', oeste: '-51,5', sul: -29.4, leste: '-51.2', norte: -29, zoom_min: '12', zoom_max: 21, zoom_nativo_max: 19,
    opacidade: '0,8', brilho: 1.234, contraste: '1.5', saturacao: 0, atribuicao: ' Prefeitura  2024 ', ativo: false, ordem: '4' })),
    Object.assign({ nome: 'Ortofoto 2024', grupo: 'Imagens do município', tipo: 'tms', url: XYZ.url }, PADRAO, { oeste: -51.5, sul: -29.4, leste: -51.2, norte: -29, zoom_min: 12, zoom_max: 21, zoom_nativo_max: 19,
      opacidade: 0.8, brilho: 1.23, contraste: 1.5, saturacao: 0, atribuicao: 'Prefeitura 2024', ativo: false, ordem: 4 }));
  assert.deepStrictEqual(C.conferirCamada(WMS), Object.assign({ nome: 'Ortofoto WMS', grupo: 'Ortofotos', tipo: 'wms', url: WMS.url }, PADRAO, { wms_camadas: 'cadastro:orto_2019,cadastro:ruas', wms_formato: 'image/jpeg', wms_versao: '1.1.1' }));
  const t = C.conferirCamada(Object.assign({}, WMS, { transparente: true, wms_versao: '1.3.0' }));
  assert.deepStrictEqual([t.transparente, t.wms_formato, t.wms_versao], [true, 'image/png', '1.3.0']);
  // dados de WMS e o maior zoom do serviço não são guardados num arquivo GeoTIFF, mesmo que venham
  assert.deepStrictEqual(C.conferirCamada(Object.assign({}, TIF, { wms_camadas: 'x', wms_formato: 'image/png', zoom_nativo_max: 18 })), Object.assign({ nome: 'Mosaico drone', grupo: 'Imagens do município', tipo: 'geotiff', url: TIF.url }, PADRAO));
});

test('camada base: entradas recusadas', () => {
  const com = (base, x) => () => C.conferirCamada(Object.assign({}, base, x));
  assert.throws(com(XYZ, { nome: 'M' }), /nome de 2 a 80/); assert.throws(com(XYZ, { nome: 'x'.repeat(81) }), /nome de 2 a 80/); assert.throws(com(XYZ, { grupo: 'x'.repeat(61) }), /grupo/);
  assert.throws(com(XYZ, { tipo: 'wmts' }), /tipo inválido/); assert.throws(() => C.conferirCamada(null), /envie os dados/);
  assert.throws(com(XYZ, { url: '' }), /informe o endereço/); assert.throws(com(XYZ, { url: 'http://tiles.gov.br/{z}/{x}/{y}.png' }), /https/);
  assert.throws(com(TIF, { url: 'javascript:alert(1)' }), /https/); assert.throws(com(TIF, { url: 'https://usuario:senha@dados.gov.br/o.tif' }), /usuário e senha/);
  assert.throws(com(TIF, { url: 'https://dados.gov.br/o rto.tif' }), /caracteres não aceitos/); assert.throws(com(TIF, { url: 'https://dados.gov.br/"><script>' }), /caracteres não aceitos/);
  assert.throws(com(TIF, { url: 'https://dados.gov.br/' + 'a'.repeat(600) }), /muito longo/); assert.throws(com(TIF, { url: 'https://dados.gov.br/{z}/{x}/{y}.png' }), /sem \{z\}/);
  assert.throws(com(XYZ, { url: 'https://tiles.gov.br/{z}/{x}.png' }), /precisa ter \{z\}, \{x\} e \{y\}/); assert.throws(com(XYZ, { url: 'https://tiles.gov.br/{z}/{x}/{y}/{chave}.png' }), /só aceita as marcas/);
  assert.strictEqual(C.conferirCamada(Object.assign({}, XYZ, { url: 'https://{s}.tiles.gov.br/{z}/{x}/{y}.png' })).url, 'https://{s}.tiles.gov.br/{z}/{x}/{y}.png');
  assert.throws(com(WMS, { url: 'https://geo.gov.br/wms/{z}/{x}/{y}' }), /endereço é o do serviço/); assert.throws(com(WMS, { url: 'https://geo.gov.br/wms?service=WMS&request=GetMap' }), /só o endereço do serviço/);
  assert.strictEqual(C.conferirCamada(Object.assign({}, WMS, { url: 'https://geo.gov.br/ows?map=/dados/orto.map' })).url, 'https://geo.gov.br/ows?map=/dados/orto.map');
  assert.throws(com(WMS, { wms_camadas: '' }), /nome da camada/); assert.throws(com(WMS, { wms_camadas: 'orto&request=GetCapabilities' }), /inválidos/); assert.throws(com(WMS, { wms_camadas: 'a,,b' }), /inválidos/);
  assert.throws(com(WMS, { wms_formato: 'image/gif' }), /formato WMS/); assert.throws(com(WMS, { transparente: true, wms_formato: 'image/jpeg' }), /transparente/); assert.throws(com(WMS, { wms_versao: '1.0.0' }), /versão WMS/);
  assert.throws(com(XYZ, { oeste: -51.5 }), /quatro limites/); assert.throws(com(XYZ, { oeste: -51, sul: -29.4, leste: -51.5, norte: -29 }), /oeste precisa ser menor/);
  assert.throws(com(XYZ, { oeste: -51.5, sul: -29, leste: -51, norte: -29.4 }), /sul precisa ser menor/); assert.throws(com(XYZ, { oeste: -181, sul: -29.4, leste: -51, norte: -29 }), /fora da faixa/);
  assert.throws(com(XYZ, { oeste: 'a', sul: -29.4, leste: -51, norte: -29 }), /limites inválidos/);
  assert.throws(com(XYZ, { zoom_min: 25 }), /zoom mínimo/); assert.throws(com(XYZ, { zoom_min: 18, zoom_max: 12 }), /não pode ser maior/); assert.throws(com(XYZ, { zoom_nativo_max: 1.5 }), /maior zoom/);
  assert.throws(com(XYZ, { opacidade: 0 }), /opacidade/); assert.throws(com(XYZ, { brilho: 2 }), /brilho/); assert.throws(com(XYZ, { contraste: 'x' }), /contraste/); assert.throws(com(XYZ, { saturacao: 2.1 }), /saturacao/);
  assert.throws(com(XYZ, { ordem: -1 }), /ordem/);
});

/* ── rotas ─────────────────────────────────────────────────────────────── */
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let temTabela = true, quantos = 1, repetido = false;
const LINHA = Object.assign({ id: '7', nome: 'Ortofoto 2024', grupo: 'Imagens do município', tipo: 'xyz', url: XYZ.url }, PADRAO, { observacao: 'entregue pelo contrato 12/2024', atualizado_em: '2026-12-19T10:00:00Z' });
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: [] };   // projeto do município (F006): consulta fixa pelo código IBGE, sem projeto
  consultas.push({ sql: s, params });
  if (!temTabela) { const e = new Error('relation "mapa_camadas_base" does not exist'); e.code = '42P01'; throw e; }
  if (/^SELECT count/.test(s)) return { rows: [{ n: quantos }] };
  if (/^SELECT/.test(s)) return { rows: /AND ativo/.test(s) ? [LINHA] : [LINHA, Object.assign({}, LINHA, { id: '8', nome: 'Ortofoto 2010', ativo: false })] };
  if (/^(INSERT|UPDATE)/.test(s)) { if (repetido) { const e = new Error('duplicate key'); e.code = '23505'; throw e; } return { rows: params[1] === 999 ? [] : [LINHA] }; }
  if (/^DELETE/.test(s)) return { rows: params[1] === 999 ? [] : [{ id: '7', nome: 'Ortofoto 2024' }] };
  return { rows: [] };
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder, connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) } };   // a transação que acerta a ordem é conferida no banco
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const app = express(); app.use(express.json()); app.use('/api/camadas-base', require('../routes/camadasBase'));
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/camadas-base'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo) {
  const r = await fetchReal(raiz + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}

test('rotas: leitura exige login; usuário comum só recebe as ativas, sem a observação interna', async () => {
  assert.strictEqual((await chamar('GET', '/4307906')).status, 401);
  assert.strictEqual((await chamar('GET', '/43079', 'tok-comum')).status, 400);
  consultas.length = 0;
  const c = await chamar('GET', '/4307906', 'tok-comum');
  assert.strictEqual(c.status, 200); assert.strictEqual(c.corpo.admin, false);
  assert.deepStrictEqual(c.corpo.camadas.map(m => [m.id, m.nome, 'ativo' in m, 'ordem' in m, 'observacao' in m, 'criado_por_email' in m]), [[7, 'Ortofoto 2024', false, false, false, false]]);
  assert.match(consultas[0].sql, /WHERE cod_ibge = \$1 AND ativo ORDER BY ordem, grupo, id/); assert.deepStrictEqual(consultas[0].params, [4307906]);
  consultas.length = 0;
  const a = await chamar('GET', '/4307906', 'tok-admin');
  assert.deepStrictEqual(a.corpo.camadas.map(m => [m.id, m.ativo, m.observacao != null]), [[7, true, true], [8, false, true]]);
  assert.doesNotMatch(consultas[0].sql, /AND ativo/); assert.strictEqual(a.corpo.maximo, 40);
});

test('rotas: cadastrar, alterar e excluir são só do administrador; entrada inválida não chega ao banco', async () => {
  for (const [m, c] of [['POST', '/4307906'], ['PUT', '/4307906/7'], ['DELETE', '/4307906/7']]) {
    consultas.length = 0;
    assert.strictEqual((await chamar(m, c, null, XYZ)).status, 401); assert.strictEqual((await chamar(m, c, 'tok-comum', XYZ)).status, 403);
    assert.strictEqual(consultas.length, 0, m);
  }
  assert.strictEqual((await chamar('POST', '/4307906', 'tok-admin', Object.assign({}, XYZ, { url: 'http://x.gov.br/{z}/{x}/{y}.png' }))).status, 400);
  assert.strictEqual((await chamar('PUT', '/4307906/abc', 'tok-admin', XYZ)).status, 400); assert.strictEqual(consultas.length, 0);
  const n = await chamar('POST', '/4307906', 'tok-admin', Object.assign({}, XYZ, { oeste: -51.5, sul: -29.4, leste: -51.2, norte: -29 }));
  assert.strictEqual(n.status, 201); assert.strictEqual(n.corpo.id, 7);
  const ins = consultas.find(c => /^INSERT/.test(c.sql));
  assert.strictEqual(ins.params.length, C.CAMPOS.length + 2);
  assert.deepStrictEqual([ins.params[0], ins.params[1], ins.params[C.CAMPOS.indexOf('oeste') + 1], ins.params[ins.params.length - 1]], [4307906, 'Ortofoto 2024', -51.5, 'jean@jm.eng']);
  consultas.length = 0;
  assert.strictEqual((await chamar('PUT', '/4307906/7', 'tok-admin', XYZ)).status, 200);
  const up = consultas[0]; assert.match(up.sql, /WHERE cod_ibge = \$1 AND id = \$2/); assert.deepStrictEqual(up.params.slice(0, 3), [4307906, 7, 'Ortofoto 2024']);
  assert.strictEqual(up.params.length, C.CAMPOS.length + 3);
  assert.strictEqual((await chamar('PUT', '/4307906/999', 'tok-admin', XYZ)).status, 404); assert.strictEqual((await chamar('DELETE', '/4307906/999', 'tok-admin')).status, 404);
  assert.deepStrictEqual((await chamar('DELETE', '/4307906/7', 'tok-admin')).corpo, { excluido: 7, nome: 'Ortofoto 2024' });
});

test('rotas: nome repetido e limite por município respondem 409; sem a tabela, 503', async () => {
  repetido = true; assert.strictEqual((await chamar('POST', '/4307906', 'tok-admin', XYZ)).status, 409); assert.strictEqual((await chamar('PUT', '/4307906/7', 'tok-admin', XYZ)).status, 409); repetido = false;
  quantos = 40; const l = await chamar('POST', '/4307906', 'tok-admin', XYZ); assert.strictEqual(l.status, 409); assert.match(l.corpo.erro, /limite de 40/); quantos = 1;
  temTabela = false;
  const s = await chamar('GET', '/4307906', 'tok-comum'); assert.strictEqual(s.status, 503); assert.strictEqual(s.corpo.habilitado, false);
  assert.strictEqual((await chamar('POST', '/4307906', 'tok-admin', XYZ)).status, 503); temTabela = true;
});

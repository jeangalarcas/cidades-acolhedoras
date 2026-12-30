/**
 * Área de gestão das entidades e divisões territoriais (node --test). Sem rede e sem banco: login e banco simulados.
 * As medidas e a ligação espacial são conferidas no teste de integração com o PostGIS local.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let temDivisoes = true, temSecoes = true, total = 3, temLote = true;
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim(); consultas.push({ sql: s, params });
  if (/to_regclass/.test(s)) return { rows: [{ tem: (temDivisoes || !/cad_(bairros|distritos|setores|loteamentos)/.test(s)) && (temSecoes || !/cad_secoes/.test(s)) }] };
  if (/FROM cad_lotes l, cad_secoes s/.test(s)) return { rows: [{ id: '31', codigo: 'S-1', logradouro: 'RUA A', quadra: '012', lado: 'par', valor_m2: '150.50', testada: '12.345' }] };
  if (/FROM cad_secoes s, cad_lotes l/.test(s)) return { rows: [{ id: '7', cod_lote: '0007', inscricao: '123', testada: '12.345' }, { id: '8', cod_lote: '0008', inscricao: null, testada: '9' }] };
  if (/FROM cad_secoes t, LATERAL/.test(s)) return { rows: [{ id: '31', codigo: 'S-1', logradouro: 'RUA A', quadra: '012', lado: 'par', valor_m2: '150.50', observacao: null, w: 1, s: 2, e: 3, n: 4, comprimento_m: '22.5', origem: 'x', atualizado_em: 'x', geom: { type: 'MultiLineString', coordinates: [] } }] };
  if (/^SELECT count\(\*\)::int AS n FROM/.test(s)) return { rows: [{ n: total }] };
  if (/ST_Centroid\(extensions.ST_Extent/.test(s)) return { rows: [{ lon: -51.35, lat: -29.2 }] };
  if (/^SELECT 1 FROM cad_lotes/.test(s)) return { rows: temLote ? [{}] : [] };
  if (/FROM cad_bairros t, LATERAL/.test(s)) return { rows: [{ id: '4', codigo: '07', nome: 'Centro', w: -51.4, s: -29.3, e: -51.3, n: -29.2, area_m2: '1234.5', perimetro_m: '150.25', origem: 'Edição no SGA', atualizado_em: 'x', geom: { type: 'MultiPolygon', coordinates: [] } }] };
  if (/FROM cad_logradouros t, LATERAL/.test(s)) return { rows: [{ id: '9', nome: 'RUA A', tipo: 'RUA', situacao: null, w: 1, s: 2, e: 3, n: 4, comprimento_m: '88.8' }] };
  if (/AS trechos, sum/.test(s)) return { rows: [{ trechos: 3, m: '250.456' }] };
  if (/AS lotes/.test(s)) return { rows: [{ lotes: 12, area_lotes_m2: '900.5', quadras: 2, logradouros: 3, edificacoes: 5 }] };
  if (/ST_PointOnSurface\(geom\) AS p FROM cad_lotes/.test(s)) return { rows: /cad_bairros/.test(s) ? [{ id: '4', codigo: '07', nome: 'Centro' }] : [] };
  return { rows: [] };
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder } };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const cad = require('../routes/cadastro'), T = require('../routes/territorios');
const app = express(); app.use(express.json()); app.use('/api/cadastro', T);
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/4307906'; ok(); }); }));
test.after(() => server.close());
async function chamar(caminho, token) {
  const r = await fetchReal(raiz + caminho, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}

test('camadas: as quatro divisões entram no cadastro com nome obrigatório; loteamento confere a situação', () => {
  assert.deepStrictEqual(cad.DIVISOES, ['bairros', 'distritos', 'setores', 'loteamentos']);
  for (const k of cad.DIVISOES) { assert.strictEqual(cad.CAMADAS[k].extrai, 3); assert.throws(() => cad.CAMADAS[k].confere({ codigo: '1', nome: null }), /informe o nome/); assert.throws(() => cad.CAMADAS[k].confere({ nome: 'x'.repeat(121) }), /informe o nome/); }
  assert.deepStrictEqual(cad.CAMADAS.bairros.confere({ codigo: null, nome: 'Centro' }), { codigo: null, nome: 'Centro' });
  assert.throws(() => cad.CAMADAS.loteamentos.confere({ nome: 'Jardim A', situacao: 'aprovado' }), /situação inválida/);
  assert.strictEqual(cad.CAMADAS.loteamentos.confere({ nome: 'Jardim A', situacao: 'em_aprovacao' }).situacao, 'em_aprovacao');
});

test('busca: sem acento, em minúsculas, com os curingas digitados tratados como texto', () => {
  assert.strictEqual(T._busca(' São  José '), '%sao  jose%'); assert.strictEqual(T._busca('50%_a\\'), '%50\\%\\_a\\\\%'); assert.strictEqual(T._busca(''), null); assert.strictEqual(T._busca(null), null);
  assert.strictEqual(T._busca('x'.repeat(200)).length, 82);
});

test('lista: exige login; pagina, filtra no município e devolve medidas e enquadramento', async () => {
  assert.strictEqual((await chamar('/entidades/bairros')).status, 401);
  assert.strictEqual((await chamar('/entidades/pessoas', 'tok-comum')).status, 404);
  consultas.length = 0;
  const r = await chamar('/entidades/bairros?busca=C%C3%A9ntro&pagina=2&por=1', 'tok-comum');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.corpo, { camada: 'bairros', rotulo: 'bairro', campos: ['codigo', 'nome'], geometria: 'poligono', total: 3, pagina: 2, por: 1, paginas: 3,
    itens: [{ id: 4, codigo: '07', nome: 'Centro', area_m2: 1234.5, perimetro_m: 150.25, bbox: [-51.4, -29.3, -51.3, -29.2] }] });
  const lst = consultas.find(c => /LATERAL/.test(c.sql));
  assert.match(lst.sql, /WHERE t\.cod_ibge = \$1 AND .*ORDER BY t\.nome NULLS LAST, t\.id LIMIT \$5 OFFSET \$6/); assert.deepStrictEqual(lst.params, [4307906, '%centro%', null, 31982, 1, 1]);
  // número digitado também procura pelo id; limite de itens por página
  consultas.length = 0; await chamar('/entidades/logradouros?busca=15559&por=9999', 'tok-comum');
  const l2 = consultas.find(c => /LATERAL/.test(c.sql)); assert.deepStrictEqual(l2.params.slice(1, 3).concat(l2.params.slice(4)), ['%15559%', 15559, 200, 0]); assert.match(l2.sql, /ST_Length/);
  // sem nada encontrado não mede nada
  total = 0; consultas.length = 0; const v = await chamar('/entidades/bairros', 'tok-comum'); total = 3;
  assert.deepStrictEqual([v.corpo.total, v.corpo.paginas, v.corpo.itens], [0, 1, []]); assert.ok(!consultas.some(c => /LATERAL/.test(c.sql)));
});

test('entidade: dados, contorno e o que há dentro (pela posição); linha não tem "dentro"', async () => {
  assert.strictEqual((await chamar('/entidade/bairros/4')).status, 401);
  assert.strictEqual((await chamar('/entidade/bairros/abc', 'tok-comum')).status, 400);
  const r = await chamar('/entidade/bairros/4', 'tok-comum');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.corpo.id, r.corpo.nome, r.corpo.area_m2, r.corpo.rotulo, r.corpo.epsg, r.corpo.geometry.type], [4, 'Centro', 1234.5, 'bairro', 31982, 'MultiPolygon']);
  assert.deepStrictEqual(r.corpo.dentro, { lotes: 12, area_lotes_m2: 900.5, quadras: 2, logradouros: 3, edificacoes: 5 });
  consultas.length = 0; const l = await chamar('/entidade/logradouros/9', 'tok-comum');
  assert.strictEqual(l.corpo.comprimento_m, 88.8); assert.deepStrictEqual(l.corpo.via, { trechos: 3, comprimento_m: 250.46 }); assert.ok(!('dentro' in l.corpo)); assert.ok(!consultas.some(c => /AS lotes/.test(c.sql)));
});

test('divisões do lote: uma por tipo, a menor que contém o ponto interno; sem as tabelas, diz que não está habilitado', async () => {
  assert.strictEqual((await chamar('/lote/7/divisoes')).status, 401);
  consultas.length = 0;
  const r = await chamar('/lote/7/divisoes', 'tok-comum');
  const sec = [{ id: 31, codigo: 'S-1', logradouro: 'RUA A', quadra: '012', lado: 'par', valor_m2: 150.5, testada_m: 12.35 }];
  assert.deepStrictEqual(r.corpo, { habilitado: true, secoes: sec, bairros: { id: 4, codigo: '07', nome: 'Centro' }, distritos: null, setores: null, loteamentos: null });
  const qs = consultas.find(c => /FROM cad_lotes l, cad_secoes s/.test(c.sql));
  assert.match(qs.sql, /ST_Buffer\(extensions\.ST_Transform\(s\.geom, \$3::int\), \$4::float8, 'endcap=flat'\)/); assert.match(qs.sql, /x\.testada >= \$5::float8/); assert.deepStrictEqual(qs.params, [4307906, 7, 31982, 1, 1]);
  const q = consultas.filter(c => /ST_PointOnSurface\(geom\) AS p/.test(c.sql)); assert.strictEqual(q.length, 4);
  assert.match(q[0].sql, /ST_Contains\(t\.geom, l\.p\) ORDER BY extensions\.ST_Area\(t\.geom\), t\.id LIMIT 1/); assert.deepStrictEqual(q[0].params, [4307906, 7]);
  temLote = false; assert.strictEqual((await chamar('/lote/7/divisoes', 'tok-comum')).status, 404); temLote = true;
  temDivisoes = false; cad._reiniciarEdif(); consultas.length = 0;
  assert.deepStrictEqual((await chamar('/lote/7/divisoes', 'tok-comum')).corpo, { habilitado: false, secoes: sec }); assert.ok(!consultas.some(c => /cad_bairros t/.test(c.sql)));
  temSecoes = false; cad._reiniciarEdif(); consultas.length = 0;
  assert.deepStrictEqual((await chamar('/lote/7/divisoes', 'tok-comum')).corpo, { habilitado: false }); assert.ok(!consultas.some(c => /cad_secoes s/.test(c.sql)));
  temDivisoes = true; temSecoes = true; cad._reiniciarEdif();
});

test('seção: lotes de frente com a testada de cada um', async () => {
  const r = await chamar('/entidade/secoes/31', 'tok-comum');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.corpo.codigo, r.corpo.rotulo, r.corpo.comprimento_m, r.corpo.geometry.type], ['S-1', 'seção', 22.5, 'MultiLineString']);
  assert.deepStrictEqual(r.corpo.lotes_de_frente, [{ id: 7, cod_lote: '0007', inscricao: '123', testada_m: 12.35 }, { id: 8, cod_lote: '0008', inscricao: null, testada_m: 9 }]);
  assert.ok(!('dentro' in r.corpo));
});

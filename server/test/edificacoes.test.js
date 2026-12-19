/**
 * Edificações (node --test). Sem rede e sem banco: login e banco simulados.
 * Pontos centrais: sem a tabela nova nada do que já funciona quebra; dados da edificação são conferidos antes de gravar.
 * As medidas e a ligação com o lote (PostGIS) são conferidas no teste de integração com o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let temTabela = false;
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim(); consultas.push({ sql: s, params });
  if (/to_regclass\('public.cad_edificacoes'\)/.test(s)) return { rows: [{ tem: temTabela }] };
  if (/cad_edificacoes/.test(s) && !temTabela) { const e = new Error('relation "cad_edificacoes" does not exist'); e.code = '42P01'; throw e; }
  if (/^SELECT \(SELECT count\(\*\) FROM cad_lotes/.test(s)) return { rows: [{ lotes: 10, quadras: 2, logradouros: 3, caixa: 'BOX(-51.5 -29.3,-51.2 -29.0)' }] };
  if (/^SELECT count\(\*\)::int AS n FROM cad_edificacoes/.test(s)) return { rows: [{ n: 7 }] };
  if (/FROM cad_historico h/.test(s)) return { rows: [] };
  if (/^SELECT 1 FROM cad_historico/.test(s)) return { rows: [{}] };
  if (/FROM cad_bic_campos/.test(s)) return { rows: [] };
  if (/^SELECT valores, atualizado_por_email/.test(s)) return { rows: [] };
  if (/FROM cad_permissoes/.test(s)) return { rows: [] };
  return { rows: [] };
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder, connect: async () => ({ query: responder, release() {} }) } };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const cadastro = require('../routes/cadastro');
const app = express(); app.use(express.json()); app.use('/api/cadastro', require('../routes/bic')); app.use('/api/cadastro', cadastro);
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo, ibge) {
  const r = await fetchReal(raiz + (ibge || '4307906') + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}
const QUADRADO = { type: 'Polygon', coordinates: [[[-51.3, -29.2], [-51.2999, -29.2], [-51.2999, -29.1999], [-51.3, -29.1999], [-51.3, -29.2]]] };
const novo = props => ({ camada: 'edificacoes', motivo: 'vetorização de teste', feicoes: [{ geometry: QUADRADO, properties: props || {} }] });

test('sem a tabela de edificações: resumo e histórico seguem funcionando e não citam a tabela', async () => {
  temTabela = false; cadastro._reiniciarEdif(); consultas.length = 0;
  const r = await chamar('GET', '/resumo', null, null, '4307907');
  assert.strictEqual(r.status, 200); assert.strictEqual(r.corpo.disponivel, true); assert.strictEqual(r.corpo.lotes, 10); assert.strictEqual(r.corpo.edificacoes, null, 'null = ainda não habilitadas');
  const h = await chamar('GET', '/historico', 'tok-comum');
  assert.strictEqual(h.status, 200); assert.strictEqual(h.corpo.instalado, true);
  assert.ok(!consultas.some(c => /FROM cad_edificacoes|cad_edificacoes x/.test(c.sql)), 'nenhuma consulta toca a tabela que não existe');
  const c = await chamar('GET', '/camada/edificacoes?bbox=-51.4,-29.3,-51.2,-29.1', 'tok-comum');
  assert.strictEqual(c.status, 503); assert.strictEqual(c.corpo.habilitado, false);
  for (const cam of ['/edificacao/1', '/edificacoes', '/lote/1/edificacoes']) assert.strictEqual((await chamar('GET', cam, null)).status, 401, cam);
});
test('com a tabela: o resumo conta as edificações e o histórico sabe dizer se a edificação ainda existe', async () => {
  temTabela = true; cadastro._reiniciarEdif(); consultas.length = 0;
  const r = await chamar('GET', '/resumo', null, null, '4307908');
  assert.strictEqual(r.corpo.edificacoes, 7); assert.strictEqual(r.corpo.zoomMinimo.edificacoes, 17);
  await chamar('GET', '/historico?camada=edificacoes&id=5', 'tok-comum');
  const q = consultas.find(c => /FROM cad_historico h/.test(c.sql));
  assert.match(q.sql, /WHEN 'edificacoes' THEN EXISTS \(SELECT 1 FROM cad_edificacoes x/); assert.deepStrictEqual(q.params.slice(0, 3), [4307906, 'edificacoes', 5]);
});
test('gravar edificação: só admin, com motivo, e com situação e pavimentos conferidos antes do banco', async () => {
  temTabela = true; cadastro._reiniciarEdif();
  assert.strictEqual((await chamar('POST', '/feicoes', 'tok-comum', novo())).status, 403);
  assert.strictEqual((await chamar('POST', '/feicoes', 'tok-admin', Object.assign(novo(), { motivo: 'x' }))).status, 400);
  for (const [p, re] of [[{ situacao: 'clandestina' }, /situação inválida/], [{ pavimentos: '0' }, /pavimentos inválido/], [{ pavimentos: '100' }, /pavimentos inválido/], [{ pavimentos: 'dois' }, /pavimentos inválido/]]) {
    consultas.length = 0;
    const r = await chamar('POST', '/feicoes', 'tok-admin', novo(p));
    assert.strictEqual(r.status, 400, JSON.stringify(p)); assert.match(r.corpo.erro, re);
    assert.ok(!consultas.some(c => /^INSERT INTO cad_edificacoes/.test(c.sql)), 'nada foi inserido');
  }
  assert.strictEqual((await chamar('POST', '/feicoes', 'tok-admin', Object.assign(novo(), { feicoes: [{ geometry: { type: 'LineString', coordinates: QUADRADO.coordinates[0] }, properties: {} }] }))).status, 400, 'edificação é polígono');
  const camErrada = await chamar('POST', '/feicoes', 'tok-admin', Object.assign(novo(), { camada: 'predios' }));
  assert.strictEqual(camErrada.status, 400); assert.match(camErrada.corpo.erro, /edificacoes/);
});
test('BIC da edificação usa a entidade própria; o modelo sugerido é válido', async () => {
  const P = require('../cadastroPessoas');
  const m = P.conferirCampos(P.MODELO_EDIFICACAO);
  assert.strictEqual(m.length, 12); assert.strictEqual(m[0].chave, 'area_construida_m'); assert.ok(m.every(c => /^[a-z][a-z0-9_]{1,39}$/.test(c.chave) && !c.sensivel));
  consultas.length = 0;
  const r = await chamar('GET', '/bic/edificacao/9', 'tok-comum');
  assert.strictEqual(r.status, 200);
  assert.ok(consultas.some(c => /FROM cad_bic WHERE cod_ibge = \$1::int AND entidade = 'edificacao'/.test(c.sql)), 'lê os valores da entidade edificacao');
  assert.ok(consultas.some(c => /FROM cad_bic_campos/.test(c.sql) && c.params[1] === 'edificacao'), 'e os campos da entidade edificacao');
  assert.strictEqual((await chamar('GET', '/bic/modelo/edificacao', 'tok-admin')).corpo.campos.length, 12);
  assert.strictEqual((await chamar('GET', '/bic/predio/9', 'tok-comum')).status, 404, 'entidade desconhecida não tem rota');
});

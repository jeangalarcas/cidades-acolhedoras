/**
 * Login real na API e registro de acessos (node --test). Sem rede e sem banco:
 * o Supabase Auth (fetch) e o banco (db) são simulados.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
process.env.ANA_SYNC_TOKEN = 'chave-antiga';

// banco simulado: guarda o que foi consultado/gravado
const consultas = [];
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    consultas.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    if (/INSERT INTO alertas_emitidos/.test(sql)) return { rows: [{ id: 1, criado_em: new Date() }] };
    if (/FROM alertas_emitidos/.test(sql)) return { rows: [] };          // sem duplicado
    return { rows: [] };
  },
} };

// Supabase Auth simulado
let authFora = false;
const USUARIOS = {
  'tok-comum': { id: '11111111-1111-1111-1111-111111111111', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-admin': { id: '22222222-2222-2222-2222-222222222222', email: 'jean@jm.eng', app_metadata: { role: 'admin' } },
  // quem tenta se promover pelo campo que o próprio usuário edita NÃO vira admin
  'tok-esperto': { id: '33333333-3333-3333-3333-333333333333', email: 'x@y.z', app_metadata: {}, user_metadata: { role: 'admin' } },
};
global.fetch = async (url, opts) => {
  if (authFora) throw new Error('rede');
  assert.ok(String(url).endsWith('/auth/v1/user'));
  const tok = (opts.headers.Authorization || '').replace('Bearer ', '');
  const u = USUARIOS[tok];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};

const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/registro', require('../routes/registro'));
app.use('/api/acessos', require('../routes/acessos'));
app.use('/api/cidadao', require('../routes/cidadao'));
let server, porta;
test.before(() => new Promise(ok => { server = app.listen(0, () => { porta = server.address().port; ok(); }); }));
test.after(() => server.close());

function chamar(metodo, rota, { token, corpo } = {}) {
  return new Promise((ok, erro) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const req = http.request({ host: '127.0.0.1', port: porta, path: rota, method: metodo, headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) } : {}),
    } }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => ok({ status: r.statusCode, corpo: b ? JSON.parse(b) : null })); });
    req.on('error', erro); if (dados) req.write(dados); req.end();
  });
}
const ALERTA = { titulo: 'Teste', nivel: 'laranja', cod_ibge: 4312401, municipio_nome: 'Montenegro' };
const gravou = (tabela) => consultas.some(c => c.sql.startsWith('INSERT INTO ' + tabela));

test('gravar alerta: sem login 401, token inválido 401, logado grava', async () => {
  consultas.length = 0;
  assert.strictEqual((await chamar('POST', '/api/registro/alerta', { corpo: ALERTA })).status, 401);
  assert.strictEqual((await chamar('POST', '/api/registro/alerta', { token: 'falso', corpo: ALERTA })).status, 401);
  assert.strictEqual(gravou('alertas_emitidos'), false, 'nada pode ser gravado sem login');
  const r = await chamar('POST', '/api/registro/alerta', { token: 'tok-comum', corpo: ALERTA });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(gravou('alertas_emitidos'), true);
});

test('gravar ocorrência exige login; leitura do histórico continua pública', async () => {
  assert.strictEqual((await chamar('POST', '/api/registro/ocorrencia', { corpo: { descricao: 'x' } })).status, 401);
  assert.strictEqual((await chamar('GET', '/api/registro/alertas')).status, 200);
});

test('evento de acesso: usuário vem do token, não do corpo', async () => {
  consultas.length = 0;
  const r = await chamar('POST', '/api/acessos/evento', { token: 'tok-comum',
    corpo: { evento: 'tela', alvo: 'alertas', email: 'outro@forjado', user_id: 'forjado' } });
  assert.deepStrictEqual(r.corpo, { ok: true, gravado: true });
  const ins = consultas.find(c => c.sql.startsWith('INSERT INTO acessos_log'));
  assert.deepStrictEqual(ins.params.slice(0, 4), [USUARIOS['tok-comum'].id, 'operador@prefeitura.rs', 'tela', 'alertas']);
  // repetição imediata do mesmo evento não é regravada
  assert.strictEqual((await chamar('POST', '/api/acessos/evento', { token: 'tok-comum', corpo: { evento: 'tela', alvo: 'alertas' } })).corpo.gravado, false);
  assert.strictEqual((await chamar('POST', '/api/acessos/evento', { token: 'tok-comum', corpo: { evento: 'apagar_tudo' } })).status, 400);
  assert.strictEqual((await chamar('POST', '/api/acessos/evento', { corpo: { evento: 'tela' } })).status, 401);
});

test('relatório de acessos: só admin (app_metadata), nunca user_metadata', async () => {
  assert.strictEqual((await chamar('GET', '/api/acessos/resumo')).status, 401);
  assert.strictEqual((await chamar('GET', '/api/acessos/resumo', { token: 'tok-comum' })).status, 403);
  assert.strictEqual((await chamar('GET', '/api/acessos/resumo', { token: 'tok-esperto' })).status, 403);
  assert.strictEqual((await chamar('GET', '/api/acessos/eventos', { token: 'tok-comum' })).status, 403);
  const r = await chamar('GET', '/api/acessos/resumo?dias=7', { token: 'tok-admin' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.dias, 7);
  assert.deepStrictEqual((await chamar('GET', '/api/acessos/eu', { token: 'tok-admin' })).corpo, { email: 'jean@jm.eng', admin: true });
  assert.strictEqual((await chamar('GET', '/api/acessos/eu', { token: 'tok-comum' })).corpo.admin, false);
});

test('relatos (dados pessoais): login ou chave antiga; consulta com login fica registrada', async () => {
  consultas.length = 0;
  assert.strictEqual((await chamar('GET', '/api/cidadao/relatos')).status, 403);
  assert.strictEqual((await chamar('GET', '/api/cidadao/relatos?chave=errada')).status, 403);
  assert.strictEqual((await chamar('GET', '/api/cidadao/relatos?chave=chave-antiga')).status, 200);
  assert.strictEqual(gravou('acessos_log'), false, 'acesso por chave não identifica ninguém');
  assert.strictEqual((await chamar('GET', '/api/cidadao/relatos?ibge=4312401', { token: 'tok-comum' })).status, 200);
  await new Promise(r => setTimeout(r, 20));
  const ins = consultas.find(c => c.sql.startsWith('INSERT INTO acessos_log'));
  assert.strictEqual(ins.params[1], 'operador@prefeitura.rs');
  assert.strictEqual(ins.params[2], 'relatos_consulta');
});

test('Supabase fora do ar: 503 (não 401) e nada é gravado', async () => {
  require('../auth')._cache.clear();
  authFora = true; consultas.length = 0;
  const r = await chamar('POST', '/api/registro/alerta', { token: 'tok-comum', corpo: ALERTA });
  authFora = false;
  assert.strictEqual(r.status, 503);
  assert.strictEqual(gravou('alertas_emitidos'), false);
});

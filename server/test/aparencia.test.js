/**
 * Aparência e layout do painel por usuário e por município — F007 (node --test). Sem banco e sem rede: o banco (db) e o
 * Supabase Auth (fetch) são simulados; a gravação de verdade é conferida no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';

const estado = { linhas: [], consultas: [], erro: null };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim(); estado.consultas.push({ sql: s, params });
    if (estado.erro) throw estado.erro;
    if (/^SELECT escopo/.test(s)) return { rows: estado.linhas.filter(l => (l.escopo === 'usuario' && l.chave === params[0]) || (l.escopo === 'municipio' && l.chave === params[1])) };
    if (/^INSERT INTO public\.cfg_aparencia/.test(s)) {
      estado.linhas = estado.linhas.filter(l => !(l.escopo === params[0] && l.chave === params[1]));
      const l = { escopo: params[0], chave: params[1], preferencias: JSON.parse(params[2]), atualizado_por: params[3], atualizado_em: '2026-12-21T10:00:00Z' };
      estado.linhas.push(l); return { rows: [{ preferencias: l.preferencias, atualizado_em: l.atualizado_em }] };
    }
    if (/^DELETE FROM public\.cfg_aparencia/.test(s)) { const e = /'usuario'/.test(s) ? 'usuario' : 'municipio'; estado.linhas = estado.linhas.filter(l => !(l.escopo === e && l.chave === params[0])); return { rows: [] }; }
    return { rows: [] };
  },
} };
const USUARIOS = {
  'tok-comum': { id: 'u-1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-outro': { id: 'u-3', email: 'outro@prefeitura.rs', app_metadata: {} },
  'tok-admin': { id: 'u-9', email: 'admin@prefeitura.rs', app_metadata: { role: 'admin' } },
  'tok-auto': { id: 'u-2', email: 'cidadao@exemplo.com', app_metadata: { origem: 'autocadastro', municipio: 4307906 } },
};
global.fetch = async (url, opts) => {
  const tok = ((opts && opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '');
  const u = USUARIOS[tok];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};

const AP = require('../routes/aparencia');

test('opções aceitas e padrão: o painel como era antes (escuro, verde, menu aberto, barra fixa, largura toda)', () => {
  assert.deepStrictEqual(AP.PADRAO, { tema: 'escuro', cor: 'verde', estilo: 'padrao', menu: 'expandido', barra: 'fixa', conteudo: 'largo' });
  for (const k in AP.PADRAO) assert.ok(AP.OPCOES[k].includes(AP.PADRAO[k]), k);
  assert.deepStrictEqual(AP.OPCOES.tema, ['escuro', 'claro', 'sistema']);
  assert.deepStrictEqual(AP.OPCOES.barra, ['fixa', 'rola', 'oculta']);
});

test('conferência: só campos e valores aceitos; objeto vazio vale', () => {
  assert.deepStrictEqual(AP.conferir({ tema: 'claro', menu: 'recolhido' }), { tema: 'claro', menu: 'recolhido' });
  assert.deepStrictEqual(AP.conferir({}), {});
  const erro = (p, re) => assert.throws(() => AP.conferir(p), e => e.status === 400 && re.test(e.message), re.source);
  erro(null, /objeto/); erro([], /objeto/); erro('claro', /objeto/);
  erro({ tema: 'rosa' }, /valor não aceito em tema/);
  erro({ tema: 'claro', fonte: 'grande' }, /opção desconhecida: fonte/);
  erro({ cor: '#ff0000' }, /valor não aceito em cor/);
  erro({ menu: ['recolhido'] }, /valor não aceito em menu/);
  erro({ __proto__: { tema: 'claro' }, conteudo: 'enorme' }, /valor não aceito em conteudo/);
});

test('o que vale: padrão do sistema ← do município ← do usuário', () => {
  assert.deepStrictEqual(AP.resolver(null, null), AP.PADRAO);
  assert.deepStrictEqual(AP.resolver({ tema: 'claro', cor: 'azul' }, { cor: 'roxo' }), Object.assign({}, AP.PADRAO, { tema: 'claro', cor: 'roxo' }));
});

/* ── rota ───────────────────────────────────────────────────────────────── */
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/aparencia', AP);
let server, porta;
test.before(() => new Promise(ok => { server = app.listen(0, () => { porta = server.address().port; ok(); }); }));
test.after(() => server.close());
const pedir = (metodo, rota, tok, corpo) => new Promise((ok, erro) => {
  const dados = corpo == null ? null : Buffer.from(JSON.stringify(corpo));
  const h = {}; if (tok) h.Authorization = 'Bearer ' + tok; if (dados) { h['Content-Type'] = 'application/json'; h['Content-Length'] = dados.length; }
  const r = http.request({ host: '127.0.0.1', port: porta, path: rota, method: metodo, headers: h }, res => {
    const b = []; res.on('data', d => b.push(d)); res.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(b)); } catch (_) {} ok({ status: res.statusCode, h: res.headers, j }); });
  }); r.on('error', erro); if (dados) r.write(dados); r.end();
});

test('rota: login exigido; cada usuário grava e lê só as suas escolhas; padrão do município pelo admin', async () => {
  estado.linhas = []; estado.erro = null;
  assert.strictEqual((await pedir('GET', '/api/aparencia?ibge=4307906')).status, 401);
  assert.strictEqual((await pedir('PUT', '/api/aparencia/usuario', null, { preferencias: { tema: 'claro' } })).status, 401);
  let r = await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-comum');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.j.habilitado, r.j.usuario, r.j.municipio, r.j.valendo, r.j.podeMunicipio, r.j.ibge], [true, null, null, AP.PADRAO, false, '4307906']);
  assert.strictEqual(r.h['cache-control'], 'private, no-store');

  r = await pedir('PUT', '/api/aparencia/usuario', 'tok-comum', { preferencias: { tema: 'claro', menu: 'recolhido' } });
  assert.deepStrictEqual([r.status, r.j.preferencias], [200, { tema: 'claro', menu: 'recolhido' }]);
  const ins = estado.consultas.filter(c => /^INSERT/.test(c.sql)).pop();
  assert.deepStrictEqual(ins.params.slice(0, 2), ['usuario', 'u-1'], 'a chave é o id do usuário do token, não o que vier no corpo');
  assert.strictEqual(ins.params[3], 'operador@prefeitura.rs');
  assert.strictEqual((await pedir('PUT', '/api/aparencia/usuario', 'tok-comum', { preferencias: { tema: 'neon' } })).status, 400);
  assert.strictEqual((await pedir('PUT', '/api/aparencia/usuario', 'tok-comum', { preferencias: { tema: 'claro' }, chave: 'u-3' })).status, 200);
  assert.ok(!estado.linhas.some(l => l.chave === 'u-3'), 'campo "chave" no corpo é ignorado');

  // outro usuário não vê as escolhas do primeiro
  r = await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-outro');
  assert.deepStrictEqual([r.j.usuario, r.j.valendo.tema], [null, 'escuro']);

  // padrão do município: só o admin grava; vale para quem não escolheu aquele campo
  assert.strictEqual((await pedir('PUT', '/api/aparencia/municipio/4307906', 'tok-comum', { preferencias: { cor: 'azul' } })).status, 403);
  assert.strictEqual((await pedir('PUT', '/api/aparencia/municipio/430790', 'tok-admin', { preferencias: { cor: 'azul' } })).status, 400);
  r = await pedir('PUT', '/api/aparencia/municipio/4307906', 'tok-admin', { preferencias: { cor: 'azul', tema: 'sistema' } });
  assert.strictEqual(r.status, 200);
  r = await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-comum');
  assert.deepStrictEqual([r.j.municipio, r.j.usuario, r.j.valendo.cor, r.j.valendo.tema, r.j.valendo.menu], [{ cor: 'azul', tema: 'sistema' }, { tema: 'claro' }, 'azul', 'claro', 'expandido']);
  r = await pedir('GET', '/api/aparencia?ibge=4314902', 'tok-comum');
  assert.deepStrictEqual([r.j.municipio, r.j.valendo.cor], [null, 'verde'], 'o padrão vale só para o seu município');
  assert.strictEqual((await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-admin')).j.podeMunicipio, true);

  // voltar ao padrão
  assert.strictEqual((await pedir('DELETE', '/api/aparencia/usuario', 'tok-comum')).status, 200);
  r = await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-comum');
  assert.deepStrictEqual([r.j.usuario, r.j.valendo.tema], [null, 'sistema']);
  assert.strictEqual((await pedir('DELETE', '/api/aparencia/municipio/4307906', 'tok-comum')).status, 403);
  assert.strictEqual((await pedir('DELETE', '/api/aparencia/municipio/4307906', 'tok-admin')).status, 200);
  assert.strictEqual((await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-comum')).j.municipio, null);
});

test('rota: autocadastro grava as próprias escolhas e só lê o padrão do seu município', async () => {
  estado.linhas = [{ escopo: 'municipio', chave: '4314902', preferencias: { cor: 'roxo' }, atualizado_em: 'x' },
                   { escopo: 'municipio', chave: '4307906', preferencias: { cor: 'azul' }, atualizado_em: 'x' }];
  const r = await pedir('GET', '/api/aparencia?ibge=4314902', 'tok-auto');
  assert.deepStrictEqual([r.status, r.j.ibge, r.j.municipio], [200, '4307906', { cor: 'azul' }]);
  assert.strictEqual((await pedir('PUT', '/api/aparencia/usuario', 'tok-auto', { preferencias: { tema: 'claro' } })).status, 200);
  assert.strictEqual((await pedir('PUT', '/api/aparencia/municipio/4307906', 'tok-auto', { preferencias: { tema: 'claro' } })).status, 403);
});

test('rota: valor gravado que deixou de ser aceito fica de fora; tabela ainda não criada não quebra o painel', async () => {
  estado.linhas = [{ escopo: 'usuario', chave: 'u-1', preferencias: { tema: 'claro', cor: 'magenta', antigo: 1 }, atualizado_em: 'x' }];
  let r = await pedir('GET', '/api/aparencia', 'tok-comum');
  assert.deepStrictEqual([r.j.usuario, r.j.valendo.cor, r.j.ibge], [{ tema: 'claro' }, 'verde', null]);
  estado.erro = Object.assign(new Error('relation "public.cfg_aparencia" does not exist'), { code: '42P01' });
  r = await pedir('GET', '/api/aparencia?ibge=4307906', 'tok-comum');
  assert.deepStrictEqual([r.status, r.j.habilitado, r.j.valendo], [200, false, AP.PADRAO]);
  r = await pedir('PUT', '/api/aparencia/usuario', 'tok-comum', { preferencias: { tema: 'claro' } });
  assert.deepStrictEqual([r.status, r.j.erro], [503, 'a aparência por usuário ainda não foi habilitada neste ambiente']);
  estado.erro = Object.assign(new Error('conexão caiu'), { code: 'ECONNRESET' });
  r = await pedir('PUT', '/api/aparencia/usuario', 'tok-comum', { preferencias: { tema: 'claro' } });
  assert.deepStrictEqual([r.status, r.j.erro], [500, 'falha ao gravar a aparência']);
  estado.erro = null;
});

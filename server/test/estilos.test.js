/**
 * Estilos do mapa por usuário — F008 (node --test). Sem banco e sem rede: o banco (db) e o Supabase Auth (fetch) são
 * simulados; a gravação de verdade é conferida no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';

const estado = { linhas: {}, consultas: [], erro: null };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim(); estado.consultas.push({ sql: s, params });
    if (estado.erro) throw estado.erro;
    if (/^SELECT camadas, mapa_base/.test(s)) { const l = estado.linhas[params[0]]; return { rows: l ? [l] : [] }; }
    if (/^INSERT INTO public\.cfg_estilos_mapa/.test(s)) {
      const l = { camadas: JSON.parse(params[1]), mapa_base: params[2] == null ? null : JSON.parse(params[2]), atualizado_em: '2026-12-21T10:00:00Z' };
      estado.linhas[params[0]] = l; return { rows: [l] };
    }
    if (/^DELETE FROM public\.cfg_estilos_mapa/.test(s)) { delete estado.linhas[params[0]]; return { rows: [] }; }
    return { rows: [] };
  },
} };
const USUARIOS = {
  'tok-comum': { id: 'u-1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-outro': { id: 'u-3', email: 'outro@prefeitura.rs', app_metadata: {} },
  'tok-auto': { id: 'u-2', email: 'cidadao@exemplo.com', app_metadata: { origem: 'autocadastro', municipio: 4307906 } },
};
global.fetch = async (url, opts) => {
  const tok = ((opts && opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '');
  const u = USUARIOS[tok];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};

const ES = require('../routes/estilos');

test('conferência: só camadas e opções aceitas, números da tela viram número, cor em minúsculas', () => {
  assert.deepStrictEqual(ES.conferir({}), { camadas: {}, base: null });
  assert.deepStrictEqual(ES.conferir({ camadas: null, base: null }), { camadas: {}, base: null });
  assert.deepStrictEqual(ES.conferir({ camadas: { 'cad:lotes': { cor: '#AABBCC', espessura: '2.5', traco: 'tracejada', zmin: '12', zmax: 19, rotulo: 'inscricao' } },
    base: { opacidade: 0.5, brilho: '1.2' } }),
  { camadas: { 'cad:lotes': { cor: '#aabbcc', espessura: 2.5, traco: 'tracejada', zmin: 12, zmax: 19, rotulo: 'inscricao' } }, base: { opacidade: 0.5, brilho: 1.2 } });
  assert.deepStrictEqual(ES.conferir({ camadas: { 'of:municipio': {} }, base: {} }), { camadas: {}, base: null }, 'estilo vazio não é guardado');
  for (const id of ['of:a', 'cad:lotes', 'ed:x.y-z_1', 'of:' + 'a'.repeat(60)]) assert.ok(ES.conferir({ camadas: { [id]: { raio: 4 } } }).camadas[id], id);
  for (const [k, v] of [['espessura', 0], ['espessura', 12], ['opacPreench', 0], ['opacPreench', 1], ['raio', 1], ['raio', 30], ['rotuloZoom', 1], ['rotuloZoom', 19]])
    assert.strictEqual(ES.conferir({ camadas: { 'of:a': { [k]: v } } }).camadas['of:a'][k], v, k + '=' + v);
  for (const [k, v] of [['opacidade', 0.1], ['opacidade', 1], ['brilho', 0.4], ['brilho', 1.6], ['contraste', 0.4], ['contraste', 1.8], ['saturacao', 0], ['saturacao', 2]])
    assert.strictEqual(ES.conferir({ base: { [k]: v } }).base[k], v, k + '=' + v);
  assert.strictEqual(ES.conferir({ camadas: { 'of:a': { zmin: 10, zmax: 10 } } }).camadas['of:a'].zmax, 10, 'faixa de um nível só vale');
  assert.deepStrictEqual(ES.conferir({ camadas: { 'cb:12': { opacidade: '0.5', brilho: 1.6, contraste: 0.4, saturacao: 0 }, 'cb:999999999999': { opacidade: 1 }, 'cb:7': {} } }).camadas,
    { 'cb:12': { opacidade: 0.5, brilho: 1.6, contraste: 0.4, saturacao: 0 }, 'cb:999999999999': { opacidade: 1 } }, 'ajustes da camada base');
  const muitas = {}; for (let i = 0; i < ES.MAX_CAMADAS; i++) muitas['of:c' + i] = { raio: 3 };
  assert.strictEqual(Object.keys(ES.conferir({ camadas: muitas }).camadas).length, ES.MAX_CAMADAS);
});

test('conferência: recusa (400) com o motivo', () => {
  const erro = (p, re) => assert.throws(() => ES.conferir(p), e => e.status === 400 && re.test(e.message), re.source + ' ' + JSON.stringify(p));
  erro(null, /objeto/); erro([], /objeto/); erro('x', /objeto/);
  erro({ camadas: {}, extra: 1 }, /campo desconhecido: extra/);
  erro({ camadas: [] }, /camadas: envie um objeto/); erro({ camadas: 'x' }, /camadas: envie um objeto/);
  erro({ camadas: { 'lotes': { raio: 3 } } }, /camada inválida/);
  erro({ camadas: { 'xx:lotes': { raio: 3 } } }, /camada inválida/);
  erro({ camadas: { 'of:': { raio: 3 } } }, /camada inválida/);
  erro({ camadas: { ['of:' + 'a'.repeat(61)]: { raio: 3 } } }, /camada inválida/);
  erro({ camadas: { 'of:a b': { raio: 3 } } }, /camada inválida/);
  erro({ camadas: { 'imp:1': { raio: 3 } } }, /camada inválida/);      // importada não tem identidade estável: não é guardada
  for (const id of ['cb:0', 'cb:01', 'cb:x', 'cb:1000000000000', 'cb:', 'cb:1.5', 'cb:-1']) erro({ camadas: { [id]: { opacidade: 0.5 } } }, /camada inválida/);
  erro({ camadas: { 'cb:3': { cor: '#ffffff' } } }, /ajuste da camada base desconhecido: cor/);
  erro({ camadas: { 'cb:3': { opacidade: 0.05 } } }, /opacidade/); erro({ camadas: { 'cb:3': { brilho: 1.61 } } }, /brilho/);
  erro({ camadas: { 'cb:3': { contraste: 0.39 } } }, /contraste/); erro({ camadas: { 'cb:3': { saturacao: 2.01 } } }, /saturacao/);
  erro({ camadas: { 'cb:3': null } }, /envie um objeto/); erro({ camadas: { 'cb:3': { constructor: 1 } } }, /ajuste da camada base desconhecido/);
  erro({ camadas: { 'of:a': null } }, /envie um objeto/); erro({ camadas: { 'of:a': [] } }, /envie um objeto/);
  erro({ camadas: { 'of:a': { cor: 'red' } } }, /cor não aceita em cor/);
  erro({ camadas: { 'of:a': { cor: '#abc' } } }, /cor não aceita/);
  erro({ camadas: { 'of:a': { preench: '#12345g' } } }, /cor não aceita em preench/);
  erro({ camadas: { 'of:a': { traco: 'ondulada' } } }, /traço não aceito/);
  erro({ camadas: { 'of:a': { rotulo: '' } } }, /rótulo inválido/);
  erro({ camadas: { 'of:a': { rotulo: 'a'.repeat(201) } } }, /rótulo inválido/);
  assert.strictEqual(ES.conferir({ camadas: { 'of:a': { rotulo: 'a'.repeat(200) } } }).camadas['of:a'].rotulo.length, 200);
  erro({ camadas: { 'of:a': { rotulo: 'a\nb' } } }, /rótulo inválido/);
  erro({ camadas: { 'of:a': { rotulo: 3 } } }, /rótulo inválido/);
  erro({ camadas: { 'of:a': { espessura: 13 } } }, /valor não aceito em espessura \(de 0 a 12\)/);
  erro({ camadas: { 'of:a': { espessura: -0.1 } } }, /espessura/);
  erro({ camadas: { 'of:a': { opacPreench: 1.01 } } }, /opacPreench/);
  erro({ camadas: { 'of:a': { raio: 0.5 } } }, /raio/); erro({ camadas: { 'of:a': { raio: 31 } } }, /raio/);
  erro({ camadas: { 'of:a': { zmin: 12.5 } } }, /zmin \(de 1 a 19, inteiro\)/);
  erro({ camadas: { 'of:a': { zmax: 20 } } }, /zmax/); erro({ camadas: { 'of:a': { zmax: 12.5 } } }, /zmax \(de 1 a 19, inteiro\)/);
  erro({ camadas: { 'of:a': { espessura: '0x5' } } }, /espessura/); erro({ camadas: { 'of:a': { espessura: '1e1' } } }, /espessura/); erro({ camadas: { 'of:a': { espessura: '' } } }, /espessura/); erro({ camadas: { 'of:a': { rotuloZoom: 0 } } }, /rotuloZoom/);
  erro({ camadas: { 'of:a': { espessura: '2px' } } }, /espessura/); erro({ camadas: { 'of:a': { espessura: true } } }, /espessura/);
  erro({ camadas: { 'of:a': { espessura: 'NaN' } } }, /espessura/); erro({ camadas: { 'of:a': { espessura: null } } }, /espessura/);
  erro({ camadas: { 'of:a': { zmin: 15, zmax: 12 } } }, /faixa de zoom invertida/);
  erro({ camadas: { 'of:a': { fonte: 'Arial' } } }, /opção de estilo desconhecida: fonte/);
  erro({ camadas: { 'of:a': { constructor: 1 } } }, /opção de estilo desconhecida/);
  erro({ base: [] }, /base: envie um objeto/); erro({ base: 'x' }, /base: envie um objeto/);
  erro({ base: { opacidade: 0.05 } }, /opacidade/); erro({ base: { brilho: 1.7 } }, /brilho/);
  erro({ base: { contraste: 1.9 } }, /contraste/); erro({ base: { saturacao: 2.1 } }, /saturacao/);
  erro({ base: { matiz: 1 } }, /ajuste do mapa base desconhecido: matiz/);
  erro({ base: { toString: 1 } }, /ajuste do mapa base desconhecido/);
  const demais = {}; for (let i = 0; i <= ES.MAX_CAMADAS; i++) demais['of:c' + i] = { raio: 3 };
  erro({ camadas: demais }, /no máximo 300 camadas/);
});

/* ── rota ───────────────────────────────────────────────────────────────── */
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/estilos', ES);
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

test('rota: sem login 401 e nada é lido; cada usuário só vê e grava os próprios estilos', async () => {
  estado.linhas = {}; estado.consultas = []; estado.erro = null;
  for (const [m, c] of [['GET'], ['PUT', { camadas: {} }], ['DELETE']]) {
    assert.strictEqual((await pedir(m, '/api/estilos', null, c)).status, 401, m);
    assert.strictEqual((await pedir(m, '/api/estilos', 'tok-falso', c)).status, 401, m + ' token falso');
  }
  assert.strictEqual(estado.consultas.length, 0, 'sem login não chega ao banco');

  let r = await pedir('GET', '/api/estilos', 'tok-comum');
  assert.strictEqual(r.status, 200); assert.match(r.h['cache-control'], /no-store/);
  assert.deepStrictEqual(r.j, { habilitado: true, gravado: false, camadas: null, base: null, atualizado_em: null });

  r = await pedir('PUT', '/api/estilos', 'tok-comum', { camadas: { 'cad:lotes': { cor: '#FF0000', espessura: '3' } }, base: { opacidade: 0.6 } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.j.camadas, { 'cad:lotes': { cor: '#ff0000', espessura: 3 } }); assert.deepStrictEqual(r.j.base, { opacidade: 0.6 });
  const ins = estado.consultas.find(c => /^INSERT/.test(c.sql));
  assert.strictEqual(ins.params[0], 'u-1', 'a chave é o id do token');

  r = await pedir('PUT', '/api/estilos', 'tok-outro', { camadas: { 'of:uf': { raio: 5 } }, usuario_id: 'u-1' });
  assert.strictEqual(r.status, 400, 'id no corpo é recusado'); assert.match(r.j.erro, /campo desconhecido: usuario_id/);
  r = await pedir('PUT', '/api/estilos', 'tok-outro', { camadas: { 'of:uf': { raio: 5 } } });
  assert.strictEqual(r.status, 200);

  r = await pedir('GET', '/api/estilos', 'tok-comum');
  assert.strictEqual(r.j.gravado, true); assert.deepStrictEqual(r.j.camadas, { 'cad:lotes': { cor: '#ff0000', espessura: 3 } }); assert.deepStrictEqual(r.j.base, { opacidade: 0.6 });
  r = await pedir('GET', '/api/estilos', 'tok-outro');
  assert.deepStrictEqual(r.j.camadas, { 'of:uf': { raio: 5 } }); assert.strictEqual(r.j.base, null);

  r = await pedir('PUT', '/api/estilos', 'tok-comum', { camadas: { 'cad:lotes': { cor: 'vermelho' } } });
  assert.strictEqual(r.status, 400); assert.match(r.j.erro, /cor não aceita/);
  assert.deepStrictEqual(estado.linhas['u-1'].camadas, { 'cad:lotes': { cor: '#ff0000', espessura: 3 } }, 'recusado não muda o gravado');

  r = await pedir('DELETE', '/api/estilos', 'tok-comum'); assert.strictEqual(r.status, 200);
  assert.strictEqual(estado.linhas['u-1'], undefined); assert.ok(estado.linhas['u-3'], 'o do outro fica');
  assert.strictEqual((await pedir('GET', '/api/estilos', 'tok-comum')).j.gravado, false);
});

test('rota: usuário do autocadastro também tem os seus estilos (rota sem município)', async () => {
  estado.linhas = {}; estado.consultas = []; estado.erro = null;
  let r = await pedir('PUT', '/api/estilos', 'tok-auto', { camadas: { 'of:municipio': { cor: '#00aa00' } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(estado.linhas['u-2'].camadas['of:municipio'].cor, '#00aa00');
  r = await pedir('GET', '/api/estilos', 'tok-auto'); assert.strictEqual(r.status, 200); assert.strictEqual(r.j.gravado, true);
});

test('rota: gravado que deixou de ser aceito começa do padrão; sem a tabela, desabilitado (GET) ou 503', async () => {
  estado.linhas = { 'u-1': { camadas: { 'cad:lotes': { cor: 'antiga' } }, mapa_base: { opacidade: 9 }, atualizado_em: 'x' } }; estado.erro = null;
  let r = await pedir('GET', '/api/estilos', 'tok-comum');
  assert.strictEqual(r.status, 200); assert.strictEqual(r.j.gravado, true); assert.deepStrictEqual(r.j.camadas, {}); assert.strictEqual(r.j.base, null);

  estado.erro = Object.assign(new Error('relation "public.cfg_estilos_mapa" does not exist'), { code: '42P01' });
  r = await pedir('GET', '/api/estilos', 'tok-comum');
  assert.deepStrictEqual(r.j, { habilitado: false, gravado: false, camadas: null, base: null });
  for (const [m, c] of [['PUT', { camadas: {} }], ['DELETE']]) {
    r = await pedir(m, '/api/estilos', 'tok-comum', c);
    assert.strictEqual(r.status, 503, m); assert.match(r.j.erro, /ainda não foram habilitados/);
  }
  estado.erro = new Error('conexão caiu: senha=xyz');
  for (const [m, c] of [['GET'], ['PUT', { camadas: {} }], ['DELETE']]) {
    r = await pedir(m, '/api/estilos', 'tok-comum', c);
    assert.strictEqual(r.status, 500, m); assert.doesNotMatch(JSON.stringify(r.j), /senha|conexão/, 'erro interno não vaza');
  }
  estado.erro = null;
});

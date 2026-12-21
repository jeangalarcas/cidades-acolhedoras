/**
 * Importar arquivo para o cadastro (node --test). Sem rede e sem banco: login e banco simulados.
 * A gravação de verdade (geometrias, duplicadas, histórico, desfazer) é conferida contra o PostGIS local.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let dupDe = null, vazia = false, quebra = false, inclusoes = 3, comHistorico = true;

/** consultas com os dados do pedido (fora a leitura do perfil do usuário no município, F018) */
const dados = () => consultas.filter(c => !/seg_usuario_perfis/.test(c.sql));
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: [] };   // projeto do município (F006): consulta fixa pelo código IBGE, sem projeto
  consultas.push({ sql: s, params });
  if (/to_regclass/.test(s)) return { rows: [{ tem: true }] };
  if (/ST_Centroid\(extensions.ST_Extent/.test(s)) return { rows: [{ lon: -51.35, lat: -29.2 }] };
  if (/^SELECT 1 FROM cad_historico/.test(s)) { if (!comHistorico) { const e = new Error('relation "cad_historico" does not exist'); e.code = '42P01'; throw e; } return { rows: [{}] }; }
  if (/AS vazia/.test(s)) { if (quebra) { const e = new Error('GEOSIntersects: TopologyException'); e.code = 'XX000'; throw e; } return { rows: [{ vazia, dup: /HausdorffDistance/.test(s) ? dupDe : null }] }; }
  if (/^INSERT INTO cad_bairros AS t/.test(s)) { if (quebra) { const e = new Error('invalid geometry'); e.code = 'XX000'; throw e; } return { rows: vazia ? [] : [{ id: '41', estado: { nome: params[4] } }] }; }
  if (/^SELECT count\(\*\)::int AS n FROM cad_historico/.test(s)) return { rows: [{ n: inclusoes }] };
  if (/^WITH alvo AS/.test(s)) return { rows: [{ retiradas: 2, incluidas: 3, alteradas_depois: 1 }] };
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
const I = require('../routes/importacao'), cad = require('../routes/cadastro');
const app = express(); app.use('/api/cadastro', I);
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/4307906/importacao/'; ok(); }); }));
test.after(() => server.close());
async function chamar(acao, token, corpo) {
  const r = await fetchReal(raiz + acao, { method: 'POST', headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, { 'Content-Type': 'application/json' }), body: JSON.stringify(corpo || {}) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}
const QUAD = { type: 'Polygon', coordinates: [[[-51.35, -29.2], [-51.349, -29.2], [-51.349, -29.199], [-51.35, -29.199], [-51.35, -29.2]]] };
const F = (campos, g) => ({ geometry: g || QUAD, campos, atributos: { NOME_ORIG: campos.nome, AREA: 12.5 } });

test('conferir feição: motivo de cada recusa, sem ir ao banco', () => {
  const C = cad.CAMADAS;
  assert.deepStrictEqual(I._conferirFeicao(F({ nome: ' Centro ', codigo: 7 }), C.bairros), { campos: { codigo: '7', nome: 'Centro' } });
  assert.match(I._conferirFeicao(F({ nome: 'X' }, { type: 'Point', coordinates: [-51, -29] }), C.bairros).erro, /Point; esta camada aceita só polígonos/);
  assert.match(I._conferirFeicao(F({ nome: 'X' }), C.logradouros).erro, /aceita só linhas/);
  assert.match(I._conferirFeicao(F({ nome: 'X' }, { type: 'Polygon', coordinates: [[[430000, 6800000], [430010, 6800000], [430010, 6800010], [430000, 6800000]]] }), C.bairros).erro, /fora da faixa de graus/);
  const grande = { type: 'Polygon', coordinates: [Array.from({ length: 20001 }, (_, k) => [-51 + k * 1e-6, -29])] };
  assert.match(I._conferirFeicao(F({ nome: 'X' }, grande), C.bairros).erro, /mais de 20\.000 vértices \(20001\)/);
  assert.match(I._conferirFeicao(F({ nome: '' }), C.bairros).erro, /informe o nome do bairro/);
  assert.match(I._conferirFeicao(F({ sigla: null }), C.zonas).erro, /sigla da zona/);
  assert.match(I._conferirFeicao(F({ nome: 'L', situacao: 'aprovado' }), C.loteamentos).erro, /situação inválida/);
  assert.match(I._conferirFeicao(null, C.bairros).erro, /feição vazia/);
  assert.match(I._conferirFeicao({ campos: { nome: 'x' } }, C.bairros).erro, /sem geometria/);
});

test('atributos do arquivo: só valores simples e com limites', () => {
  const a = { A: 'x'.repeat(400), B: 2.5, C: NaN, D: null, E: true, F: { x: 1 } };
  Array.from({ length: 70 }, (_, k) => { a['Z' + k] = k; });
  const o = I._atributosDe(a);
  assert.strictEqual(o.A.length, 300); assert.strictEqual(o.B, 2.5); assert.strictEqual(o.C, null); assert.ok(!('D' in o)); assert.strictEqual(o.E, true); assert.strictEqual(o.F, '[object Object]');
  assert.strictEqual(Object.keys(o).length, 59); assert.deepStrictEqual(I._atributosDe(null), {}); assert.deepStrictEqual(I._atributosDe([1]), {});
});

test('acesso e entrada: só administrador; nada chega ao banco antes da conferência', async () => {
  for (const acao of ['conferir', 'gravar', 'desfazer']) {
    consultas.length = 0;
    assert.strictEqual((await chamar(acao, null, { camada: 'bairros' })).status, 401);
    assert.strictEqual((await chamar(acao, 'tok-comum', { camada: 'bairros' })).status, 403);
    assert.strictEqual((await chamar(acao, 'tok-admin', { camada: 'pessoas', feicoes: [F({ nome: 'x' })] })).status, 400);
    assert.strictEqual(dados().length, 0, acao);
  }
  assert.strictEqual((await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga', feicoes: [] })).status, 400);
  assert.strictEqual((await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga', feicoes: Array(201).fill(F({ nome: 'x' })) })).status, 400);
  assert.strictEqual((await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'abc', feicoes: [F({ nome: 'x' })] })).status, 400);
  assert.strictEqual((await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga do arquivo', grupo: 'x; drop', feicoes: [F({ nome: 'x' })] })).status, 400);
  assert.strictEqual((await chamar('desfazer', 'tok-admin', { camada: 'bairros', motivo: 'desfazer carga' })).status, 400);
  assert.strictEqual(dados().length, 0);
});

test('conferir: inválidas sem consulta; válidas com a geometria corrigida e a duplicada apontada', async () => {
  consultas.length = 0; dupDe = '9';
  const r = await chamar('conferir', 'tok-admin', { camada: 'bairros', feicoes: [F({ nome: '' }), F({ nome: 'A' }), F({ nome: 'B' }, { type: 'LineString', coordinates: [[-51, -29], [-51.1, -29]] })] });
  dupDe = null;
  assert.deepStrictEqual(r.corpo, { camada: 'bairros', conferidas: 3, validas: 1, duplicadas: 1,
    itens: [{ i: 0, ok: false, erro: 'informe o nome do bairro (até 120 caracteres)' }, { i: 1, ok: true, duplicada_de: 9 }, { i: 2, ok: false, erro: 'geometria do tipo LineString; esta camada aceita só polígonos' }] });
  const q = consultas.find(c => /AS vazia/.test(c.sql)); assert.match(q.sql, /ST_HausdorffDistance\(.*\) <= 0\.05/); assert.deepStrictEqual(q.params.slice(1), [4307906, 31982]);
  assert.ok(!consultas.some(c => /^(INSERT|DELETE|UPDATE|BEGIN)/.test(c.sql)), 'conferir não grava');
  vazia = true; const v = await chamar('conferir', 'tok-admin', { camada: 'bairros', feicoes: [F({ nome: 'A' })] }); vazia = false;
  assert.match(v.corpo.itens[0].erro, /polígono sem área depois da correção \(menos de 0,01 m²\)/); assert.match(consultas.find(c => /AS vazia/.test(c.sql)).sql, /ST_Area\(extensions\.geography\(extensions\.ST_SetSRID\(g\.geom, 4326\)\)\) < 0\.01/);
  quebra = true; const g = await chamar('conferir', 'tok-admin', { camada: 'bairros', feicoes: [F({ nome: 'A' })] }); quebra = false;
  assert.deepStrictEqual(g.corpo.itens[0], { i: 0, ok: false, erro: 'geometria inválida' });
});

test('gravar: cada feição no seu ponto de salvamento; recusadas não impedem as demais; histórico com o grupo', async () => {
  consultas.length = 0;
  const grupo = '0b6f9a2e-5c1d-4e7a-9f00-1234567890ab';
  const r = await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga do arquivo de bairros', origem: 'Importação: bairros.zip\u0007', grupo: grupo.toUpperCase(), feicoes: [F({ nome: '' }), F({ nome: 'Centro', codigo: '01' })] });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.corpo, { camada: 'bairros', grupo, gravadas: [{ i: 1, id: 41 }], recusadas: [{ i: 0, erro: 'informe o nome do bairro (até 120 caracteres)' }] });
  const seq = consultas.map(c => c.sql.split(' ')[0] + (/SAVEPOINT/.test(c.sql) ? ' ' + c.sql.split(' ').slice(0, 2).join(' ') : ''));
  assert.deepStrictEqual(consultas.filter(c => /^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(c.sql)).map(c => c.sql), ['BEGIN', 'SAVEPOINT umaf', 'RELEASE SAVEPOINT umaf', 'COMMIT']);
  const ins = consultas.find(c => /^INSERT INTO cad_bairros/.test(c.sql)); assert.deepStrictEqual([ins.params[0], JSON.parse(ins.params[1]), ins.params[2], ins.params[4], ins.params[5]], [4307906, { NOME_ORIG: 'Centro', AREA: 12.5 }, 'Importação: bairros.zip', '01', 'Centro']);
  const h = consultas.find(c => /^INSERT INTO cad_historico/.test(c.sql)); assert.deepStrictEqual([h.params[1], h.params[3], h.params[4], h.params[6], h.params[7]], ['bairros', 'inclusao', 'carga do arquivo de bairros', 'jean@jm.eng', grupo]);
  assert.ok(seq.length > 0);
  // duplicada pulada (padrão) e incluída quando o administrador desliga o pulo
  dupDe = '9'; consultas.length = 0;
  const d = await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga do arquivo de bairros', feicoes: [F({ nome: 'Centro' })] });
  assert.deepStrictEqual([d.corpo.gravadas, d.corpo.recusadas], [[], [{ i: 0, erro: 'já existe no cadastro (nº 9, mesma geometria)', duplicada_de: 9 }]]); assert.ok(!consultas.some(c => /^INSERT INTO cad_bairros/.test(c.sql)));
  const d2 = await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga do arquivo de bairros', pular_duplicadas: false, feicoes: [F({ nome: 'Centro' })] }); dupDe = null;
  assert.deepStrictEqual(d2.corpo.gravadas, [{ i: 0, id: 41 }]); assert.match(d2.corpo.grupo, /^[0-9a-f-]{36}$/);
  // geometria que o banco recusa: volta ao ponto de salvamento e segue
  quebra = true; consultas.length = 0;
  const q = await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga do arquivo de bairros', pular_duplicadas: false, feicoes: [F({ nome: 'A' }), F({ nome: 'B' })] }); quebra = false;
  assert.deepStrictEqual(q.corpo.recusadas, [{ i: 0, erro: 'geometria inválida' }, { i: 1, erro: 'geometria inválida' }]); assert.strictEqual(consultas.filter(c => c.sql === 'ROLLBACK TO SAVEPOINT umaf').length, 2);
  assert.ok(consultas.some(c => c.sql === 'COMMIT'));
  // sem a tabela de histórico nada é gravado
  comHistorico = false; consultas.length = 0;
  const s = await chamar('gravar', 'tok-admin', { camada: 'bairros', motivo: 'carga do arquivo de bairros', feicoes: [F({ nome: 'A' })] }); comHistorico = true;
  assert.strictEqual(s.status, 503); assert.ok(!consultas.some(c => /^INSERT/.test(c.sql)));
});

test('desfazer: retira só o que a importação incluiu e não foi mexido depois; sem inclusões, 404', async () => {
  consultas.length = 0; const grupo = '0b6f9a2e-5c1d-4e7a-9f00-1234567890ab';
  const r = await chamar('desfazer', 'tok-admin', { camada: 'bairros', grupo, motivo: 'importação errada' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.corpo.incluidas, r.corpo.retiradas, r.corpo.alteradas_depois, r.corpo.ja_fora, r.corpo.grupo], [3, 2, 1, 0, grupo]); assert.notStrictEqual(r.corpo.grupo_exclusao, grupo);
  const w = consultas.find(c => /^WITH alvo/.test(c.sql));
  assert.match(w.sql, /h2\.id > a\.id/); assert.match(w.sql, /NOT EXISTS \(SELECT 1 FROM mexidas/); assert.match(w.sql, /DELETE FROM cad_bairros AS t/);
  assert.deepStrictEqual(w.params.slice(0, 4), [4307906, 'bairros', grupo, 'importação errada']);
  inclusoes = 0; const n = await chamar('desfazer', 'tok-admin', { camada: 'bairros', grupo, motivo: 'importação errada' }); inclusoes = 3;
  assert.strictEqual(n.status, 404);
});

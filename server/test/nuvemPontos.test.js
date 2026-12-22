/**
 * Nuvens de pontos 3D do município (node --test). Sem rede e sem banco: login e banco simulados.
 * A leitura dos pontos é do navegador e é conferida nos testes do leitor COPC e de tela, com nuvens de medidas conhecidas.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const N = require('../nuvemPontos');

const NUV = { nome: '  Aerolevantamento   2026 ', descricao: ' Centro,  voo de drone ', url: 'https://dados.prefeitura.rs.gov.br/nuvens/centro.copc.laz' };
const INFO = { pontos: 40431, formato: 7, epsg_arquivo: 31982, min: [467100, 6766000, 700], max: [467220, 6766080, 714], espacamento: 4, blocos: 89 };

test('nuvem: cadastro conferido e limpo, com os valores de partida', () => {
  assert.deepStrictEqual(N.conferirNuvem(NUV), { nome: 'Aerolevantamento 2026', descricao: 'Centro, voo de drone', url: NUV.url, epsg: null, z_base: null, cor: 'rgb', tamanho_ponto: 2, ativa: true, ordem: 0, info: {} });
  assert.deepStrictEqual(N.conferirNuvem(Object.assign({}, NUV, { epsg: '31982', z_base: '699,5', cor: 'elevacao', tamanho_ponto: '3,26', ativa: false, ordem: '7', info: INFO })),
    { nome: 'Aerolevantamento 2026', descricao: 'Centro, voo de drone', url: NUV.url, epsg: 31982, z_base: 699.5, cor: 'elevacao', tamanho_ponto: 3.3, ativa: false, ordem: 7, info: INFO });
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { z_base: 0 })).z_base, 0, 'altitude de base zero é guardada');
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { z_base: 700.12349 })).z_base, 700.123);
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { descricao: '   ' })).descricao, null);
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { descricao: 'x'.repeat(600) })).descricao.length, 500);
});

test('nuvem: sistemas de referência aceitos são os UTM sul do SIRGAS 2000 e do WGS 84', () => {
  for (const e of [31978, 31982, 31985, 32718, 32722, 32725]) assert.strictEqual(N.epsgAceito(e), true, String(e));
  for (const e of [31977, 31986, 32717, 32726, 4674, 4326, 3857, 29192, 31982.5, '31982', null]) assert.strictEqual(N.epsgAceito(e), false, String(e));
  assert.deepStrictEqual(N.CORES, ['rgb', 'elevacao', 'intensidade', 'classificacao']);
});

test('nuvem: entradas recusadas', () => {
  const com = x => () => N.conferirNuvem(Object.assign({}, NUV, x));
  assert.throws(com({ nome: 'N' }), /nome de 2 a 80/); assert.throws(com({ nome: 'x'.repeat(81) }), /nome de 2 a 80/); assert.throws(com({ nome: null }), /nome de 2 a 80/);
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { nome: 'x'.repeat(80) })).nome.length, 80); assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { nome: 'NP' })).nome, 'NP');
  assert.throws(com({ url: '' }), /informe o endereço/); assert.throws(com({ url: 'http://dados.gov.br/n.copc.laz' }), /https/);
  assert.throws(com({ url: 'javascript:alert(1)' }), /https/); assert.throws(com({ url: 'https://usuario:senha@dados.gov.br/n.copc.laz' }), /usuário e senha/);
  assert.throws(com({ url: 'https://usuario@dados.gov.br/n.copc.laz' }), /usuário e senha/);
  assert.throws(com({ url: 'https://dados.gov.br/n uvem.laz' }), /caracteres não aceitos/); assert.throws(com({ url: 'https://dados.gov.br/"><script>' }), /caracteres não aceitos/);
  assert.throws(com({ url: 'https://dados.gov.br/' + 'a'.repeat(600) }), /muito longo/); assert.throws(com({ url: 'https://' }), /endereço inválido/);
  assert.strictEqual(N.conferirUrl('https://dados.gov.br/' + 'a'.repeat(579)).length, 600, 'até 600 caracteres');
  assert.throws(() => N.conferirUrl('https://dados.gov.br/' + 'a'.repeat(580)), /muito longo/, '601 caracteres já não');
  assert.throws(com({ epsg: 4674 }), /sistema de referência não aceito/); assert.throws(com({ epsg: 'utm22' }), /sistema de referência não aceito/); assert.throws(com({ epsg: 31982.5 }), /não aceito/);
  assert.throws(com({ z_base: 'chão' }), /altitude de base/); assert.throws(com({ z_base: -501 }), /altitude de base/); assert.throws(com({ z_base: 9001 }), /altitude de base/); assert.throws(com({ z_base: true }), /altitude de base/);
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { z_base: -500 })).z_base, -500); assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { z_base: 9000 })).z_base, 9000);
  assert.throws(com({ cor: 'arco-iris' }), /cor inválida/);
  assert.throws(com({ tamanho_ponto: 0.5 }), /tamanho do ponto/); assert.throws(com({ tamanho_ponto: 10.5 }), /tamanho do ponto/); assert.throws(com({ tamanho_ponto: 'grande' }), /tamanho do ponto/);
  assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { tamanho_ponto: 1 })).tamanho_ponto, 1); assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { tamanho_ponto: 10 })).tamanho_ponto, 10);
  assert.throws(com({ ordem: -1 }), /ordem/); assert.throws(com({ ordem: 1000 }), /ordem/); assert.throws(com({ ordem: 1.5 }), /ordem/); assert.strictEqual(N.conferirNuvem(Object.assign({}, NUV, { ordem: 999 })).ordem, 999);
  assert.throws(() => N.conferirNuvem(null), /envie os dados/); assert.throws(() => N.conferirNuvem([NUV]), /envie os dados/); assert.throws(() => N.conferirNuvem('x'), /envie os dados/);
  assert.throws(com({ info: 'texto' }), /resumo da leitura/); assert.throws(com({ info: [1] }), /resumo da leitura/);
  try { N.conferirNuvem(null); } catch (e) { assert.strictEqual(e.status, 400); }
});

test('nuvem: do resumo da leitura só ficam os campos conhecidos e plausíveis', () => {
  assert.deepStrictEqual(N.conferirInfo(null), {}); assert.deepStrictEqual(N.conferirInfo(undefined), {});
  assert.deepStrictEqual(N.conferirInfo(Object.assign({ wkt: 'PROJCS[…]', '<script>': 1, url: 'x' }, INFO)), INFO);
  assert.deepStrictEqual(N.conferirInfo({ pontos: -1, formato: 3, epsg_arquivo: 'x', min: [1, 2], max: [1, 2, 3], espacamento: 0, blocos: 0 }), {});
  assert.deepStrictEqual(N.conferirInfo({ pontos: 1.5, formato: '8', epsg_arquivo: 0, espacamento: '0,5', blocos: 2.5 }), { formato: 8, espacamento: 0.5 });
  assert.deepStrictEqual(N.conferirInfo({ min: [5, 5, 5], max: [4, 6, 6] }), {}, 'mínimo acima do máximo é descartado');
  assert.deepStrictEqual(N.conferirInfo({ min: [1, 2, 3], max: [1, 2, 3], pontos: 0 }), { pontos: 0, min: [1, 2, 3], max: [1, 2, 3] });
  assert.deepStrictEqual(N.conferirInfo({ min: [1, 2, 'x'], max: [4, 5, 6], epsg_arquivo: 1000000 }), {});
  assert.deepStrictEqual(N.conferirInfo({ pontos: 1e13, blocos: 1e9, epsg_arquivo: 999999 }), { pontos: 1e13, epsg_arquivo: 999999, blocos: 1e9 });
  assert.deepStrictEqual(N.conferirInfo({ pontos: 1e13 + 2, blocos: 1e9 + 1, min: [-1e8 - 1, 0, 0], max: [0, 0, 0] }), {});
});

test('migração: os limites do banco são os mesmos das regras', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'migracoes', '2026-12-22_nuvens_pontos.sql'), 'utf8');
  assert.ok(/char_length\(btrim\(nome\)\) between 2 and 80/.test(sql)); assert.ok(/char_length\(descricao\) <= 500/.test(sql)); assert.ok(/url ~ '\^https:\/\/' and char_length\(url\) <= 600/.test(sql));
  assert.ok(/epsg between 31978 and 31985 or epsg between 32718 and 32725/.test(sql)); assert.ok(/z_base between -500 and 9000/.test(sql));
  assert.ok(new RegExp("cor in \\(" + N.CORES.map(c => "'" + c + "'").join(', ') + "\\)").test(sql)); assert.ok(/tamanho_ponto between 1 and 10/.test(sql)); assert.ok(/ordem between 0 and 999/.test(sql));
  assert.ok(/enable row level security/.test(sql)); assert.ok(/revoke all on table public\.pc_nuvens from anon, authenticated/.test(sql));
  assert.ok(!/\b(drop|delete|truncate|update|alter table public\.(?!pc_nuvens))\b/i.test(sql.replace(/--.*$/gm, '')), 'só cria');
  assert.strictEqual(N.MAX_NUVENS, 30);
});

/* ── rotas ─────────────────────────────────────────────────────────────── */
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let temTabela = true, quantos = 1, repetido = false, projeto = null;
const LINHA = { id: '7', nome: 'Aerolevantamento 2026', descricao: null, url: NUV.url, epsg: 31982, z_base: '699.500', cor: 'rgb', tamanho_ponto: '2.0', ativa: true, ordem: 0, info: INFO, atualizado_em: '2026-12-22T09:00:00Z', criado_por_email: 'jean@jm.eng', atualizado_por_email: 'jean@jm.eng' };
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: projeto ? [projeto] : [] };
  if (/FROM seg_usuario_perfis u JOIN seg_perfis p/.test(s)) {                // perfil do usuário no município
    const e = String(params[1]);
    if (e === 'semver@prefeitura.rs') return { rows: [{ id: 3, nome: 'Sem pesquisa', permissoes: { arquivos: true }, ligacao: 1, usuario_id: 'u3' }] };
    if (e === 'tecnico@prefeitura.rs') return { rows: [{ id: 4, nome: 'Técnico', permissoes: { pesquisa: true }, ligacao: 2, usuario_id: 'u4' }] };
    return { rows: [] };
  }
  consultas.push({ sql: s, params });
  if (!temTabela) { const e = new Error('relation "pc_nuvens" does not exist'); e.code = '42P01'; throw e; }
  if (/^SELECT count/.test(s)) return { rows: [{ n: quantos }] };
  if (/^INSERT/.test(s)) { if (repetido) { const e = new Error('duplicate key'); e.code = '23505'; throw e; } return { rows: [LINHA] }; }
  if (/^UPDATE/.test(s)) { if (repetido) { const e = new Error('duplicate key'); e.code = '23505'; throw e; } return { rows: params[1] === 7 ? [LINHA] : [] }; }
  if (/^DELETE/.test(s)) return { rows: params[1] === 7 ? [{ id: '7', nome: LINHA.nome }] : [] };
  if (/^SELECT id, nome/.test(s)) return { rows: [LINHA, Object.assign({}, LINHA, { id: '8', nome: 'Sem base', z_base: null, epsg: null, info: null })] };
  return { rows: [] };
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder } };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } },
  'tok-semver': { id: 'u3', email: 'semver@prefeitura.rs', app_metadata: {} }, 'tok-tecnico': { id: 'u4', email: 'tecnico@prefeitura.rs', app_metadata: {} } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const app = express(); app.use(express.json()); app.use('/api/nuvens', require('../routes/nuvemPontos'));
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/nuvens/'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo, ibge) {
  const r = await fetchReal(raiz + (ibge || '4307906') + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j, cache: r.headers.get('cache-control') };
}

test('rotas: ler exige login e a permissão de pesquisa; cadastrar, alterar e excluir exigem o administrador', async () => {
  consultas.length = 0;
  assert.strictEqual((await chamar('GET', '/nuvens')).status, 401);
  assert.strictEqual((await chamar('GET', '/nuvens', 'tok-falso')).status, 401);
  const sv = await chamar('GET', '/nuvens', 'tok-semver'); assert.strictEqual(sv.status, 403); assert.ok(sv.corpo.erro);
  for (const t of ['tok-comum', 'tok-tecnico', 'tok-semver']) {
    const p = await chamar('POST', '/nuvens', t, NUV); assert.strictEqual(p.status, 403, t); assert.ok(/só o administrador/.test(p.corpo.erro));
    assert.strictEqual((await chamar('PUT', '/nuvem/7', t, NUV)).status, 403); assert.strictEqual((await chamar('DELETE', '/nuvem/7', t)).status, 403);
  }
  assert.strictEqual((await chamar('POST', '/nuvens', null, NUV)).status, 401); assert.strictEqual((await chamar('PUT', '/nuvem/7', null, NUV)).status, 401); assert.strictEqual((await chamar('DELETE', '/nuvem/7')).status, 401);
  assert.strictEqual(consultas.length, 0, 'nada chega à tabela sem o perfil');
});

test('rotas: projeto inativo fecha a leitura; projeto restrito exige perfil', async () => {
  const PJ = require('../projeto');                          // o estado do projeto fica 30 s em memória: esquecido a cada troca
  try {
    projeto = { status: 'inativo', acesso: 'aberto' }; PJ.esquecer(); assert.strictEqual((await chamar('GET', '/nuvens', 'tok-tecnico')).status, 403);
    projeto = { status: 'ativo', acesso: 'restrito' }; PJ.esquecer(); assert.strictEqual((await chamar('GET', '/nuvens', 'tok-comum')).status, 403); assert.strictEqual((await chamar('GET', '/nuvens', 'tok-tecnico')).status, 200);
    assert.strictEqual((await chamar('GET', '/nuvens', 'tok-admin')).status, 200);
  } finally { projeto = null; PJ.esquecer(); }
});

test('rotas: usuário recebe só as nuvens ativas, sem os campos de gestão; o administrador recebe todas', async () => {
  consultas.length = 0;
  const c = await chamar('GET', '/nuvens', 'tok-comum');
  assert.strictEqual(c.status, 200); assert.strictEqual(c.corpo.habilitado, true); assert.strictEqual(c.corpo.admin, false); assert.strictEqual(c.cache, 'no-store');
  assert.deepStrictEqual(consultas[0].params, [4307906, false]); assert.ok(/WHERE cod_ibge = \$1 AND \(ativa OR \$2::boolean\) ORDER BY ordem, lower\(nome\), id$/.test(consultas[0].sql));
  assert.deepStrictEqual(Object.keys(c.corpo.nuvens[0]).sort(), ['cor', 'descricao', 'epsg', 'id', 'info', 'nome', 'tamanho_ponto', 'url', 'z_base']);
  assert.deepStrictEqual(c.corpo.nuvens[0], { id: 7, nome: 'Aerolevantamento 2026', descricao: null, url: NUV.url, epsg: 31982, z_base: 699.5, cor: 'rgb', tamanho_ponto: 2, info: INFO });
  assert.deepStrictEqual([c.corpo.nuvens[1].z_base, c.corpo.nuvens[1].epsg, c.corpo.nuvens[1].info], [null, null, {}]);
  assert.deepStrictEqual([c.corpo.maximo, c.corpo.cores], [30, N.CORES]);
  consultas.length = 0;
  const a = await chamar('GET', '/nuvens', 'tok-admin');
  assert.strictEqual(a.corpo.admin, true); assert.deepStrictEqual(consultas[0].params, [4307906, true]);
  assert.deepStrictEqual([a.corpo.nuvens[0].ativa, a.corpo.nuvens[0].ordem, a.corpo.nuvens[0].criado_por_email, a.corpo.nuvens[0].atualizado_por_email, a.corpo.nuvens[0].atualizado_em], [true, 0, 'jean@jm.eng', 'jean@jm.eng', LINHA.atualizado_em]);
  assert.strictEqual((await chamar('GET', '/nuvens', 'tok-tecnico')).corpo.admin, false);
});

test('rotas: administrador cadastra, altera e exclui; entrada ruim, nome repetido e limite são recusados', async () => {
  consultas.length = 0; quantos = 1; repetido = false;
  const r = await chamar('POST', '/nuvens', 'tok-admin', Object.assign({}, NUV, { epsg: 31982, z_base: 699.5, cor: 'classificacao', tamanho_ponto: 3, ordem: 2, info: INFO }));
  assert.strictEqual(r.status, 201); assert.strictEqual(r.corpo.id, 7); assert.strictEqual(r.corpo.ativa, true);
  const ins = consultas.find(c => /^INSERT/.test(c.sql));
  assert.deepStrictEqual(ins.params, [4307906, 'Aerolevantamento 2026', 'Centro, voo de drone', NUV.url, 31982, 699.5, 'classificacao', 3, true, 2, JSON.stringify(INFO), 'jean@jm.eng']);
  assert.deepStrictEqual(consultas.find(c => /^SELECT count/.test(c.sql)).params, [4307906]); assert.ok(/FROM pc_nuvens WHERE cod_ibge = \$1$/.test(consultas.find(c => /^SELECT count/.test(c.sql)).sql), 'o limite conta só as nuvens do município');
  consultas.length = 0;
  assert.strictEqual((await chamar('POST', '/nuvens', 'tok-admin', Object.assign({}, NUV, { url: 'http://x.gov.br/a.laz' }))).status, 400);
  assert.strictEqual((await chamar('PUT', '/nuvem/7', 'tok-admin', Object.assign({}, NUV, { epsg: 4326 }))).status, 400);
  for (const id of ['abc', '0', '-1', '1.5', '1'.repeat(16)]) { assert.strictEqual((await chamar('PUT', '/nuvem/' + id, 'tok-admin', NUV)).status, 400, id); assert.strictEqual((await chamar('DELETE', '/nuvem/' + id, 'tok-admin')).status, 400, id); }
  assert.strictEqual((await chamar('GET', '/nuvens', 'tok-admin', null, '43')).status, 400); assert.strictEqual((await chamar('GET', '/nuvens', 'tok-admin', null, '43079061')).status, 400);
  assert.strictEqual(consultas.length, 0);
  quantos = N.MAX_NUVENS; const lim = await chamar('POST', '/nuvens', 'tok-admin', NUV); assert.strictEqual(lim.status, 409); assert.ok(/limite de 30/.test(lim.corpo.erro)); assert.ok(!consultas.some(c => /^INSERT/.test(c.sql)));
  quantos = N.MAX_NUVENS - 1; assert.strictEqual((await chamar('POST', '/nuvens', 'tok-admin', NUV)).status, 201); quantos = 1;
  repetido = true; const rep = await chamar('POST', '/nuvens', 'tok-admin', NUV); assert.strictEqual(rep.status, 409); assert.ok(/já existe/.test(rep.corpo.erro));
  assert.strictEqual((await chamar('PUT', '/nuvem/7', 'tok-admin', NUV)).status, 409); repetido = false;
  consultas.length = 0;
  const u = await chamar('PUT', '/nuvem/7', 'tok-admin', Object.assign({}, NUV, { ativa: false })); assert.strictEqual(u.status, 200); assert.strictEqual(u.corpo.id, 7);
  assert.deepStrictEqual(consultas[0].params, [4307906, 7, 'Aerolevantamento 2026', 'Centro, voo de drone', NUV.url, null, null, 'rgb', 2, false, 0, '{}', 'jean@jm.eng']);
  assert.ok(/WHERE cod_ibge = \$1 AND id = \$2 RETURNING/.test(consultas[0].sql)); assert.ok(/atualizado_em = now\(\)/.test(consultas[0].sql));
  assert.strictEqual((await chamar('PUT', '/nuvem/8', 'tok-admin', NUV)).status, 404);
  consultas.length = 0;
  assert.deepStrictEqual((await chamar('DELETE', '/nuvem/7', 'tok-admin')).corpo, { excluido: 7, nome: 'Aerolevantamento 2026' });
  assert.deepStrictEqual(consultas[0].params, [4307906, 7]); assert.ok(/^DELETE FROM pc_nuvens WHERE cod_ibge = \$1 AND id = \$2 /.test(consultas[0].sql));
  assert.strictEqual((await chamar('DELETE', '/nuvem/8', 'tok-admin')).status, 404);
});

test('rotas: ambiente sem a tabela responde 503 com habilitado:false', async () => {
  temTabela = false;
  try {
    for (const [m, c, t, b] of [['GET', '/nuvens', 'tok-comum'], ['POST', '/nuvens', 'tok-admin', NUV], ['PUT', '/nuvem/7', 'tok-admin', NUV], ['DELETE', '/nuvem/7', 'tok-admin']]) { const r = await chamar(m, c, t, b); assert.strictEqual(r.status, 503, c); assert.strictEqual(r.corpo.habilitado, false); }
  } finally { temTabela = true; }
});

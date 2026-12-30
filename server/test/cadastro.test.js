/**
 * Cadastro imobiliário: cálculo do memorial descritivo e regras de acesso das rotas
 * (node --test). Sem rede e sem banco: o Supabase Auth (fetch) e o banco (db) são simulados.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const M = require('../cadastroMemorial');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';

/* ── cálculo ────────────────────────────────────────────────────────────── */
const E0 = 467000, N0 = 6766000;                      // ordem de grandeza real (Farroupilha, fuso 22S)
const q = (x, y) => [E0 + x, N0 + y];

test('ângulos, rumos e números no padrão brasileiro', () => {
  assert.strictEqual(M.gms(101.26027), "101°15'37\"");
  assert.strictEqual(M.gms(0), "0°00'00\"");
  assert.strictEqual(M.rumo(45), "N 45°00'00\" E");
  assert.strictEqual(M.rumo(101.26027), "S 78°44'23\" E");
  assert.strictEqual(M.rumo(189.86111), "S 9°51'40\" W");
  assert.strictEqual(M.rumo(284.42806), "N 75°34'19\" W");
  assert.strictEqual(M.num(6766081.378, 3), '6.766.081,378');
  assert.strictEqual(M.num(13.1, 2), '13,10');
});

test('fuso UTM do SIRGAS 2000 pela posição', () => {
  assert.deepStrictEqual(M.fusoUTM(-51.34, -29.22), { fuso: 22, epsg: 31982, meridianoCentral: -51 });
  assert.deepStrictEqual(M.fusoUTM(-54.10, -29.70), { fuso: 21, epsg: 31981, meridianoCentral: -57 });
  assert.strictEqual(M.fusoUTM(-60.0, 2.8), null, 'hemisfério norte não é atendido');
});

test('perímetro: começa no vértice mais ao norte, sentido horário, sem colineares', () => {
  // retângulo 20 x 10 dado no sentido anti-horário, com o ponto final repetido e um ponto no meio de um lado
  const anel = [q(0, 0), q(10, 0), q(20, 0), q(20, 10), q(0, 10), q(0, 0)];
  const p = M.perimetro(anel, {});
  assert.strictEqual(p.vertices.length, 4);
  assert.strictEqual(p.removidosColineares, 1);
  assert.deepStrictEqual([p.vertices[0].e, p.vertices[0].n], q(0, 10), 'mais ao norte; no empate, o mais a oeste');
  assert.deepStrictEqual(p.lados.map(l => Math.round(l.azimute)), [90, 180, 270, 0]);
  assert.deepStrictEqual(p.lados.map(l => l.distancia), [20, 10, 20, 10]);
  assert.deepStrictEqual(p.vertices.map(v => v.nome), ['P1', 'P2', 'P3', 'P4']);
  assert.ok(Math.abs(p.area - 200) < 1e-6, 'área exata mesmo com coordenadas na casa dos milhões: ' + p.area);
  assert.strictEqual(p.perimetro, 60);
});

test('perímetro: opções de sentido, ponto inicial, numeração e manter colineares', () => {
  const anel = [q(0, 0), q(10, 0), q(20, 0), q(20, 10), q(0, 10)];
  const anti = M.perimetro(anel, { sentido: 'anti' });
  assert.deepStrictEqual(anti.lados.map(l => Math.round(l.azimute)), [180, 90, 0, 270]);
  const sul = M.perimetro(anel, { inicio: 'sul' });
  assert.deepStrictEqual([sul.vertices[0].e, sul.vertices[0].n], q(0, 0));
  const terceiro = M.perimetro(anel, { inicio: '3' });
  assert.deepStrictEqual([terceiro.vertices[0].e, terceiro.vertices[0].n], q(20, 0), '3º vértice da numeração que começa ao norte');
  const nomes = M.perimetro(anel, { prefixo: 'M-', primeiro: 10 }).vertices.map(v => v.nome);
  assert.deepStrictEqual(nomes, ['M-10', 'M-11', 'M-12', 'M-13']);
  assert.strictEqual(M.perimetro(anel, { colineares: false }).vertices.length, 5);
});

test('azimute quase 360° é escrito como 0°, nunca como 360°', () => {
  const p = M.perimetro([q(0, 0), q(-0.00001, 100), q(50, 100), q(50, 0)], { inicio: 'sul' });
  const sobe = p.lados.find(l => l.distancia > 99 && l.azimute > 359);
  assert.ok(sobe, 'há um lado subindo com azimute logo abaixo de 360°');
  assert.strictEqual(sobe.azimuteTxt, "0°00'00\"");
});

test('maior polígono de um lote com mais de uma parte; furos contados', () => {
  const g = { type: 'MultiPolygon', coordinates: [
    [[q(100, 100), q(101, 100), q(101, 101), q(100, 101), q(100, 100)]],
    [[q(0, 0), q(20, 0), q(20, 10), q(0, 10), q(0, 0)], [q(5, 5), q(6, 5), q(6, 6), q(5, 6), q(5, 5)]],
  ] };
  const a = M.anelPrincipal(g);
  assert.strictEqual(a.partes, 2); assert.strictEqual(a.furos, 1); assert.strictEqual(a.anel.length, 4);
  assert.strictEqual(M.anelPrincipal({ type: 'Point', coordinates: [0, 0] }), null);
});

test('confrontantes: lote vizinho na divisa, rua à frente, dois vizinhos no mesmo lado, lado sem base', () => {
  const per = M.perimetro([q(0, 0), q(20, 0), q(20, 10), q(0, 10)], {});       // P1 = (0,10); lados: norte, leste, sul, oeste
  const poli = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[q(x0, y0), q(x1, y0), q(x1, y1), q(x0, y1), q(x0, y0)]] });
  const vizinhos = [
    { id: 7, rotulo: 'o lote 0007', geom: poli(20.05, 0, 40, 10) },           // leste, com 5 cm de folga
    { id: 8, rotulo: 'o lote 0008', geom: poli(0, -15, 8, 0) },               // sul, metade oeste
    { id: 9, rotulo: 'o lote 0009', geom: poli(8, -15, 20, 0) },              // sul, metade leste
    { id: 5, rotulo: 'o lote 0005', geom: poli(-30, 3, -1.5, 8) },            // a 1,5 m: não encosta
  ];
  const eixos = [
    { nome: 'RUA DO NORTE', geom: { type: 'LineString', coordinates: [q(-50, 18), q(70, 18)] } },
    { nome: 'RUA DE DENTRO', geom: { type: 'LineString', coordinates: [q(-50, 5), q(70, 5)] } },   // passa por dentro: nunca é frente
    { nome: 'RUA LONGE', geom: { type: 'LineString', coordinates: [q(-60, -50), q(-60, 50)] } },   // a 60 m do lado oeste
  ];
  const c = M.confrontantes(per, vizinhos, eixos);
  assert.deepStrictEqual(c[0].itens.map(i => i.rotulo), ['RUA DO NORTE']);
  assert.deepStrictEqual(c[1].itens.map(i => i.rotulo), ['o lote 0007']);
  assert.deepStrictEqual(c[2].itens.map(i => i.rotulo), ['o lote 0009', 'o lote 0008'], 'na ordem em que aparecem ao percorrer o lado (de leste para oeste)');
  assert.ok(Math.abs(c[2].itens[0].extensao - 12) < 0.6 && Math.abs(c[2].itens[1].extensao - 8) < 0.6);
  assert.strictEqual(c[3].semBase, true, 'oeste: vizinho afastado e rua fora do alcance');
  assert.strictEqual(M.textoConfrontante(c[3]), 'área sem confrontante identificado na base cadastral');
  assert.strictEqual(M.textoConfrontante(c[2]), 'o lote 0009 e o lote 0008');
  assert.strictEqual(M.textoConfrontante(c[0]), 'a RUA DO NORTE');
});

test('confrontantes da camada auxiliar (F132): antes dos lotes ou só onde não há lote; linha ou polígono; partes de mesmo nome; antes da rua; fora do alcance não vale', () => {
  const per = M.perimetro([q(0, 0), q(20, 0), q(20, 10), q(0, 10)], {}), poli = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[q(x0, y0), q(x1, y0), q(x1, y1), q(x0, y1), q(x0, y0)]] });
  const lotes = [{ id: 7, rotulo: 'o lote 0007', geom: poli(20.05, 0, 40, 10) }], eixos = [{ nome: 'RUA DO NORTE', geom: { type: 'LineString', coordinates: [q(-50, 18), q(70, 18)] } }];
  const auxiliares = [{ rotulo: 'Arroio', geom: { type: 'LineString', coordinates: [q(-0.8, -5), q(-0.8, 15)] } }, { rotulo: 'Gleba X', geom: poli(20.3, -5, 60, 4) }, { rotulo: 'Faixa', geom: poli(-5, 10.5, 9, 20) }, { rotulo: 'Faixa', geom: poli(9, 10.5, 30, 20) }, { rotulo: 'Longe', geom: poli(0, -20, 20, -3) }];
  const nomes = (op, l) => M.confrontantes(per, l || lotes, eixos, Object.assign({ auxiliares }, op)).map(c => c.itens.map(i => i.tipo + ':' + i.rotulo));
  assert.deepStrictEqual(nomes({ alcanceAuxiliar: 1, auxiliarAntes: true }), [['auxiliar:Faixa'], ['lote:o lote 0007', 'auxiliar:Gleba X'], [], ['auxiliar:Arroio']]);
  assert.deepStrictEqual(nomes({ alcanceAuxiliar: 1, auxiliarAntes: false }), [['auxiliar:Faixa'], ['lote:o lote 0007'], [], ['auxiliar:Arroio']]);
  assert.deepStrictEqual(nomes({ alcanceAuxiliar: 0.4, auxiliarAntes: false }), [['logradouro:RUA DO NORTE'], ['lote:o lote 0007'], [], []]);
  assert.deepStrictEqual(nomes({ alcanceAuxiliar: 3.5, auxiliarAntes: false }, [])[2], ['auxiliar:Longe']);
  auxiliares[0].geom.coordinates = [q(0.2, -5), q(0.2, 15)]; assert.deepStrictEqual(nomes({ alcanceAuxiliar: 1, auxiliarAntes: false })[3], ['auxiliar:Arroio'], 'desenhada um pouco para dentro do lote');
  assert.strictEqual(M.textoConfrontante({ itens: [{ tipo: 'auxiliar', rotulo: 'Arroio' }] }), 'Arroio');
});

test('redação do memorial: começa em P1, fecha em P1 e declara datum, fuso e meridiano', () => {
  const per = M.perimetro([q(0, 0), q(20, 0), q(20, 10), q(0, 10)], {});
  const t = M.texto(per, M.confrontantes(per, [], []), M.fusoUTM(-51.34, -29.22));
  assert.ok(t.startsWith('Inicia-se a descrição deste perímetro no vértice P1, de coordenadas N 6.766.010,000 m e E 467.000,000 m;'));
  assert.ok(t.includes("com azimute de 90°00'00\" e distância de 20,00 m, até o vértice P2"));
  assert.ok(t.includes('até o vértice P1, ponto inicial da descrição deste perímetro.'));
  assert.ok(t.includes('Meridiano Central 51° WGr, fuso 22S, tendo como datum o SIRGAS 2000'));
  assert.strictEqual((t.match(/deste segue/g) || []).length, 4);
});

/* ── rotas ──────────────────────────────────────────────────────────────── */
const consultas = [];
/** consultas com os dados do pedido (fora a leitura do perfil do usuário no município, F018) */
const dados = () => consultas.filter(c => !/seg_usuario_perfis/.test(c.sql));

let semTabela = false, semHistorico = false;
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    consultas.push({ sql: s, params });
    if (semTabela) { const e = new Error('relation "cad_lotes" does not exist'); e.code = '42P01'; throw e; }
    if (semHistorico && /cad_historico/.test(s)) { const e = new Error('relation "cad_historico" does not exist'); e.code = '42P01'; throw e; }
    if (/^INSERT INTO cad_/.test(s)) return { rows: [], rowCount: JSON.parse(params[2]).length };
    if (/^DELETE FROM cad_/.test(s)) return { rows: [], rowCount: 3 };
    if (/count\(\*\)::int AS n/.test(s)) return { rows: [{ n: 42 }] };
    if (/AS lotes/.test(s)) return { rows: [{ lotes: 2, quadras: 1, logradouros: 0, caixa: 'BOX(-51.4 -29.3,-51.2 -29.1)' }] };
    return { rows: [] };
  },
} };
const USUARIOS = {
  'tok-comum': { id: '1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-admin': { id: '2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } },
};
global.fetch = async (url, opts) => {
  const tok = (opts.headers.Authorization || '').replace('Bearer ', '');
  const u = USUARIOS[tok];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};

const express = require('express');
const app = express();
const jsonPadrao = express.json();                      // mesma regra do index.js
app.use((req, res, next) =>
  (req.method === 'POST' && /^\/api\/cadastro\/\d+\/importar\/?$/.test(req.path)) ? next() : jsonPadrao(req, res, next));
const rota = require('../routes/cadastro');
app.use('/api/cadastro', rota);
let server, porta;
test.before(() => new Promise(ok => { server = app.listen(0, () => { porta = server.address().port; ok(); }); }));
test.after(() => server.close());

function chamar(metodo, caminho, { token, corpo } = {}) {
  return new Promise((ok, erro) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) } : {}),
    } }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => ok({ status: r.statusCode, corpo: b ? JSON.parse(b) : null })); });
    req.on('error', erro); if (dados) req.write(dados); req.end();
  });
}
const B = '/api/cadastro/4307906';

test('resumo é público e diz "não disponível" quando as tabelas ainda não existem', async () => {
  rota._resumo.clear(); semTabela = true;
  const r = await chamar('GET', B + '/resumo');
  assert.strictEqual(r.status, 200); assert.strictEqual(r.corpo.disponivel, false);
  rota._resumo.clear(); semTabela = false;
  const ok = await chamar('GET', B + '/resumo');
  assert.strictEqual(ok.corpo.disponivel, true);
  assert.deepStrictEqual(ok.corpo.bbox, [-51.4, -29.3, -51.2, -29.1]);
  assert.strictEqual((await chamar('GET', '/api/cadastro/43079/resumo')).status, 400, 'código IBGE precisa ter 7 dígitos');
});

test('feições, busca, ficha e memorial exigem login', async () => {
  assert.strictEqual((await chamar('POST', B + '/memorial', { corpo: { geometria: { type: 'Polygon', coordinates: [] } } })).status, 401, 'memorial de polígono');
  assert.strictEqual((await chamar('POST', B + '/memorial', { token: 'tok-comum', corpo: { geometria: { type: 'Point', coordinates: [0, 0] } } })).status, 400);
  assert.strictEqual((await chamar('POST', B + '/memorial', { token: 'tok-comum', corpo: { geometria: { type: 'Polygon', coordinates: [[[200, 0], [1, 0], [1, 1], [200, 0]]] } } })).status, 400, 'longitude fora da faixa');
  for (const c of ['/camada/lotes?bbox=-51.36,-29.23,-51.34,-29.21', '/busca?q=1802', '/lote/1', '/lote/1/memorial']) {
    assert.strictEqual((await chamar('GET', B + c)).status, 401, c);
    assert.strictEqual((await chamar('GET', B + c, { token: 'falso' })).status, 401, c);
  }
  const r = await chamar('GET', B + '/camada/lotes?bbox=-51.36,-29.23,-51.34,-29.21', { token: 'tok-comum' });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.corpo.type, 'FeatureCollection'); assert.strictEqual(r.corpo.truncado, false);
});

test('camada: nome e bbox conferidos antes de ir ao banco', async () => {
  consultas.length = 0;
  assert.strictEqual((await chamar('GET', B + '/camada/usuarios?bbox=-51.36,-29.23,-51.34,-29.21', { token: 'tok-comum' })).status, 404);
  assert.strictEqual((await chamar('GET', B + '/camada/lotes?bbox=1,2,3', { token: 'tok-comum' })).status, 400);
  assert.strictEqual((await chamar('GET', B + '/camada/lotes?bbox=-51.34,-29.23,-51.36,-29.21', { token: 'tok-comum' })).status, 400, 'oeste maior que leste');
  assert.strictEqual((await chamar('GET', B + '/busca?q=a', { token: 'tok-comum' })).status, 400);
  assert.strictEqual(dados().length, 0);
});

test('importar: só o perfil admin; corpo grande aceito; campos do arquivo mapeados', async () => {
  const feicao = (i) => ({ geometry: { type: 'Polygon', coordinates: [[[467000, 6766000], [467010, 6766000], [467010, 6766010], [467000, 6766000]]] },
                           properties: { insct: '18022303' + i, cod_lote: '0325', obs: 'x'.repeat(60) } });
  const corpo = { camada: 'lotes', src: 31982, substituir: true, campos: { inscricao: 'insct' }, feicoes: Array.from({ length: 900 }, (_, i) => feicao(i)) };
  assert.ok(JSON.stringify(corpo).length > 150 * 1024, 'corpo acima do limite padrão de 100 kB');
  consultas.length = 0;
  assert.strictEqual((await chamar('POST', B + '/importar', { corpo })).status, 401);
  assert.strictEqual((await chamar('POST', B + '/importar', { token: 'tok-comum', corpo })).status, 403);
  assert.strictEqual(consultas.length, 0, 'nada vai ao banco sem o perfil admin');
  const r = await chamar('POST', B + '/importar', { token: 'tok-admin', corpo });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.gravadas, 900); assert.strictEqual(r.corpo.apagadas, 3); assert.strictEqual(r.corpo.totalNoMunicipio, 42);
  const ins = consultas.find(c => c.sql.startsWith('INSERT INTO cad_lotes'));
  const linhas = JSON.parse(ins.params[2]);
  assert.strictEqual(linhas[0].inscricao, '180223030'); assert.strictEqual(linhas[0].cod_lote, '0325');
  assert.deepStrictEqual(Object.keys(linhas[0].atributos), ['obs'], 'o que não é coluna própria vai para "atributos"');
  assert.strictEqual(ins.params[3], 31982);
  assert.deepStrictEqual(consultas.map(c => c.sql.split(' ')[0]), ['BEGIN', 'DELETE', 'INSERT', 'SELECT', 'COMMIT']);
});

test('importar: recusa camada, sistema de coordenadas e volume fora do combinado', async () => {
  const f = [{ geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} }];
  assert.strictEqual((await chamar('POST', B + '/importar', { token: 'tok-admin', corpo: { camada: 'usuarios', feicoes: f } })).status, 400);
  assert.strictEqual((await chamar('POST', B + '/importar', { token: 'tok-admin', corpo: { camada: 'lotes', src: 3857, feicoes: f } })).status, 400);
  assert.strictEqual((await chamar('POST', B + '/importar', { token: 'tok-admin', corpo: { camada: 'lotes', feicoes: [] } })).status, 400);
  const muitas = Array.from({ length: 5001 }, () => f[0]);
  assert.strictEqual((await chamar('POST', B + '/importar', { token: 'tok-admin', corpo: { camada: 'lotes', feicoes: muitas } })).status, 413);
});

test('edição do cadastro: só admin, motivo obrigatório e nada gravado sem a tabela de histórico', async () => {
  const pol = { type: 'Polygon', coordinates: [[[-51.33, -29.24], [-51.3299, -29.24], [-51.3299, -29.2399], [-51.33, -29.24]]] };
  const novo = { camada: 'lotes', motivo: 'Inclusão de teste', feicoes: [{ geometry: pol, properties: { cod_lote: 'T1' } }] };
  consultas.length = 0;
  assert.strictEqual((await chamar('POST', B + '/feicoes', { corpo: novo })).status, 401);
  assert.strictEqual((await chamar('POST', B + '/feicoes', { token: 'tok-comum', corpo: novo })).status, 403);
  assert.strictEqual((await chamar('PUT', B + '/feicao/lotes/1', { token: 'tok-comum', corpo: { motivo: 'Correção de teste', properties: { cod_lote: 'X' } } })).status, 403);
  assert.strictEqual((await chamar('DELETE', B + '/feicao/lotes/1', { token: 'tok-comum', corpo: { motivo: 'Exclusão de teste' } })).status, 403);
  assert.strictEqual((await chamar('POST', B + '/historico/1/restaurar', { token: 'tok-comum', corpo: { motivo: 'Restauração de teste' } })).status, 403);
  assert.strictEqual(dados().length, 0, 'nada vai ao banco sem a permissão de edição');
  assert.ok(consultas.some(c => /seg_usuario_perfis/.test(c.sql)), 'a recusa vem do perfil do usuário no município');
  for (const motivo of [undefined, '', 'abc ']) {
    assert.strictEqual((await chamar('POST', B + '/feicoes', { token: 'tok-admin', corpo: Object.assign({}, novo, { motivo }) })).status, 400, 'motivo: ' + motivo);
    assert.strictEqual((await chamar('PUT', B + '/feicao/lotes/1', { token: 'tok-admin', corpo: { motivo, properties: { cod_lote: 'X' } } })).status, 400);
    assert.strictEqual((await chamar('DELETE', B + '/feicao/lotes/1', { token: 'tok-admin', corpo: { motivo } })).status, 400);
  }
  assert.strictEqual((await chamar('POST', B + '/feicoes', { token: 'tok-admin', corpo: Object.assign({}, novo, { camada: 'logradouros' }) })).status, 400, 'polígono não entra em camada de linha');
  assert.strictEqual((await chamar('POST', B + '/feicoes', { token: 'tok-admin', corpo: Object.assign({}, novo, { feicoes: [{ geometry: { type: 'Polygon', coordinates: [[[500, 0], [1, 0], [1, 1], [500, 0]]] } }] }) })).status, 400);
  assert.strictEqual(dados().length, 0, 'pedido inválido não chega ao banco');
  semHistorico = true;
  const r = await chamar('POST', B + '/feicoes', { token: 'tok-admin', corpo: novo });
  assert.strictEqual(r.status, 503); assert.match(r.corpo.erro, /nada foi gravado/);
  assert.ok(!consultas.some(c => /^INSERT INTO cad_lotes/.test(c.sql)), 'sem histórico, não insere');
  assert.ok(consultas.some(c => c.sql === 'ROLLBACK'));
  assert.strictEqual((await chamar('DELETE', B + '/feicao/lotes/1', { token: 'tok-admin', corpo: { motivo: 'Exclusão de teste' } })).status, 503);
  const h = await chamar('GET', B + '/historico', { token: 'tok-comum' });
  assert.strictEqual(h.status, 200); assert.strictEqual(h.corpo.instalado, false);
  assert.strictEqual((await chamar('GET', B + '/historico')).status, 401, 'histórico exige login');
  semHistorico = false;
});

test('consulta de lotes: login, pelo menos um critério e entorno conferido antes de ir ao banco', async () => {
  const U = B + '/consulta/lotes', pt = { type: 'Point', coordinates: [-51.345, -29.2125] };
  assert.strictEqual((await chamar('POST', U, { corpo: { quadra: '223' } })).status, 401);
  consultas.length = 0;
  const ruins = [
    {},                                                                     // nenhum critério
    { entorno: { geometry: pt } },                                           // ponto sem raio
    { entorno: { geometry: pt, raio: 6000 } },                               // raio acima do máximo
    { entorno: { geometry: { type: 'Point', coordinates: [200, 0] }, raio: 50 } },
    { entorno: { geometry: { type: 'GeometryCollection', geometries: [] }, raio: 50 } },
    { quadra: '223', areaMin: -1 },
    { logradouro: 'Rua X', alcance: 900 },
  ];
  for (const corpo of ruins) assert.strictEqual((await chamar('POST', U, { token: 'tok-comum', corpo })).status, 400, JSON.stringify(corpo));
  assert.strictEqual(dados().length, 0, 'nada foi ao banco');
  const r = await chamar('POST', U, { token: 'tok-comum', corpo: { entorno: { geometry: pt, raio: 50 }, quadra: "22'3", areaMin: '100,5' } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.corpo.total, 0); assert.strictEqual(r.corpo.src.epsg, 31982);
  const q = consultas[consultas.length - 1];
  assert.ok(!/22'3/.test(q.sql), 'valores do usuário vão como parâmetro, não no texto da consulta');
  assert.ok(q.params.includes("22'3") && q.params.includes(100.5) && q.params.includes(50));
});

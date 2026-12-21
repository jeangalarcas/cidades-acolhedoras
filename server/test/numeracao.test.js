/**
 * Numeração predial (node --test). Sem rede e sem banco: login e banco simulados.
 * As medições contra o PostGIS (lado, testada, lote de frente) são conferidas no teste de integração com o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const N = require('../numeracaoPredial');

test('encadear: junta trechos pela ponta, em qualquer ordem e sentido', () => {
  const a = [[0, 0], [100, 0]], b = [[200, 0], [100, 0]], c = [[200, 0], [200, 50]];
  for (const [ordem, ini] of [[[a, b, c], 0], [[c, a, b], 1], [[b, c, a], 2], [[b, a, c], 0]]) {
    const r = N.encadear(ordem, 3, ini);
    assert.strictEqual(r.usadas, 3); assert.strictEqual(r.fora, 0); assert.strictEqual(r.comprimento, 250);
    assert.strictEqual(r.linha.length, 4, 'pontas comuns não se repetem');
    const pontas = [r.linha[0].join(), r.linha[3].join()].sort(); assert.deepStrictEqual(pontas, ['0,0', '200,50']);
  }
});
test('encadear: emenda com folga pequena; trecho longe ou ramal fica de fora', () => {
  const r = N.encadear([[[0, 0], [50, 0]], [[52, 0], [100, 0]], [[300, 300], [310, 300]]], 3, 0);
  assert.strictEqual(r.usadas, 2); assert.strictEqual(r.fora, 1); assert.strictEqual(r.linha.length, 4); assert.strictEqual(r.comprimento, 100);
  // bifurcação: da ponta (100,0) saem um ramal curto e a continuação longa, à mesma distância → segue pela mais longa
  const y = N.encadear([[[0, 0], [100, 0]], [[100, 0], [100, 20]], [[100, 0], [300, 0]]], 3, 0);
  assert.strictEqual(y.comprimento, 300); assert.strictEqual(y.fora, 1);
  assert.strictEqual(N.encadear([[[0, 0], [10, 0]], [[0, 0], [0, 500]]]).comprimento, 510, 'sem inicial: parte da linha mais longa');
  assert.throws(() => N.encadear([]), e => e.status === 422);
});

const EIXO = { type: 'LineString', coordinates: [[-51.35, -29.21], [-51.34, -29.21]] };
const base = () => ({
  logradouro: ' Rua  das Flores ', tipo: 'RUA', comprimento_m: 300.456, eixo: JSON.parse(JSON.stringify(EIXO)),
  parametros: { inicio: 'A', pares_na: 'D', par0: 0, impar0: 1, referencia: 'meio', alcance_m: 25 },
  itens: [{ lote_id: 10, inscricao: '123', cod_lote: '0001', lado: 'par', posicao_m: 12.345, testada_m: 12, faixa: [8, 18], numero: 12 },
          { lote_id: 11, cod_lote: '0002', lado: 'impar', posicao_m: 30, testada_m: 10, faixa: [25, 35], numero: 41, escolhido: true }],
  excluidos: [12, 10, 'x', 12], observacao: '  teste  ',
});
test('conferir: aceita e limpa a numeração', () => {
  const d = N.conferir(base());
  assert.strictEqual(d.logradouro, 'Rua das Flores'); assert.strictEqual(d.comprimento_m, 300.46); assert.strictEqual(d.observacao, 'teste');
  assert.deepStrictEqual(d.itens[0], { lote_id: 10, inscricao: '123', cod_lote: '0001', lado: 'par', posicao_m: 12.35, testada_m: 12, faixa: [8, 18], numero: 12, escolhido: false, fora_da_faixa: false, edificacoes: [] });
  // edificações do lote: cada uma com o seu número, na paridade do lado
  const ce = base(); ce.itens[0].edificacoes = [{ id: 5, unidade: ' A ', numero: 12 }, { id: 6, numero: 14 }];
  assert.deepStrictEqual(N.conferir(ce).itens[0].edificacoes, [{ id: 5, unidade: 'A', inscricao: null, numero: 12 }, { id: 6, unidade: null, inscricao: null, numero: 14 }]);
  for (const ruim of [[{ id: 5, numero: 13 }], [{ id: 5, numero: 12 }, { id: 5, numero: 14 }], [{ id: 0, numero: 12 }], 'x', Array.from({ length: N.MAX_EDIF_POR_LOTE + 1 }, (_, i) => ({ id: i + 1, numero: 12 }))]) {
    const b = base(); b.itens[0].edificacoes = ruim; assert.throws(() => N.conferir(b), e => e.status === 400, JSON.stringify(ruim).slice(0, 60));
  }
  assert.strictEqual(d.itens[1].fora_da_faixa, true, 'número escolhido fora da faixa é aceito, mas fica marcado');
  assert.deepStrictEqual(d.excluidos, [12], 'excluídos: sem repetição, sem lote que está na numeração, sem lixo');
  assert.deepStrictEqual(d.repetidos, []);
  const rep = base(); rep.itens.push({ lote_id: 13, lado: 'par', posicao_m: 14, testada_m: 4, faixa: [12, 16], numero: 12 });
  assert.deepStrictEqual(N.conferir(rep).repetidos, [12], 'número repetido é apontado');
});
test('conferir: recusa o que não fecha', () => {
  const muda = f => { const b = base(); f(b); return b; };
  const ruins = [
    null, muda(b => { b.logradouro = ' '; }), muda(b => { b.comprimento_m = 0; }), muda(b => { b.eixo = { type: 'Point', coordinates: [0, 0] }; }), muda(b => { b.eixo.coordinates = [[-51, -29]]; }),
    muda(b => { b.parametros.inicio = 'C'; }), muda(b => { b.parametros.pares_na = 'X'; }), muda(b => { b.parametros.par0 = 3; }), muda(b => { b.parametros.impar0 = 2; }),
    muda(b => { b.parametros.referencia = 'fim'; }), muda(b => { b.parametros.alcance_m = 500; }), muda(b => { b.itens = []; }),
    muda(b => { b.itens[0].numero = 13; }),                    // ímpar no lado par
    muda(b => { b.itens[1].numero = 40; }),                    // par no lado ímpar
    muda(b => { b.itens[0].numero = 0; }), muda(b => { b.itens[0].numero = 1.5; }), muda(b => { b.itens[0].numero = '12; drop'; }),
    muda(b => { b.itens[1].lote_id = 10; }),                   // lote repetido
    muda(b => { b.itens[0].lado = 'direito'; }), muda(b => { b.itens[0].posicao_m = 999; }), muda(b => { b.itens[0].faixa = [18, 8]; }),
    muda(b => { b.itens = Array.from({ length: N.MAX_ITENS + 1 }, (_, i) => ({ lote_id: i + 1, lado: 'par', posicao_m: 1, testada_m: 1, faixa: [2, 2], numero: 2 })); }),
  ];
  for (const r of ruins) assert.throws(() => N.conferir(r), e => e.status === 400, JSON.stringify(r).slice(0, 90));
});

/* ── rotas: quem pode o quê ─────────────────────────────────────────────── */
const consultas = []; let semTabela = false, lotesDoMunicipio = 2;
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: [] };   // projeto do município (F006): consulta fixa pelo código IBGE, sem projeto
    consultas.push({ sql: s, params });
    if (/cad_numeracoes/.test(s) && semTabela) { const e = new Error('relation "cad_numeracoes" does not exist'); e.code = '42P01'; throw e; }
    if (/^SELECT count\(\*\)::int AS n FROM cad_lotes/.test(s)) return { rows: [{ n: lotesDoMunicipio }] };
    if (/^INSERT INTO cad_numeracoes/.test(s)) return { rows: [{ id: '7', criado_em: '2026-12-19T10:00:00Z' }] };
    if (/^SELECT id, logradouro, tipo, comprimento_m, qtd_itens/.test(s)) return { rows: [{ id: '7', logradouro: 'Rua das Flores', tipo: 'RUA', comprimento_m: '300.46', qtd_itens: 2, observacao: null, criado_por_email: 'jean@jm.eng', criado_em: '2026-12-19' }] };
    if (/^SELECT id, logradouro, tipo, comprimento_m, extensions.ST_AsGeoJSON\(eixo/.test(s)) return { rows: params[1] === 7 ? [{ id: '7', logradouro: 'Rua das Flores', tipo: 'RUA', comprimento_m: '300.46', eixo: EIXO,
      parametros: base().parametros, itens: [{ lote_id: 10, lado: 'par', numero: 12 }, { lote_id: 11, lado: 'impar', numero: 41 }, { lote_id: 14, lado: 'par', numero: 50 }, { lote_id: 15, lado: 'par', numero: 60 }], excluidos: [], observacao: null, criado_por_email: 'jean@jm.eng', criado_em: '2026-12-19' }] : [] };
    if (/^SELECT 1 FROM cad_bic_campos/.test(s)) return { rows: [{}] };
    if (/^SELECT feicao_id, valores->>'numero_predial'/.test(s)) return { rows: [{ feicao_id: '10', n: ' 12 ' }, { feicao_id: '11', n: '45-A' }, { feicao_id: '14', n: '  ' }] };
    if (/^SELECT id, extensions.ST_AsGeoJSON\(geom, 7\)::json AS g FROM cad_lotes/.test(s)) return { rows: [{ id: '10', g: {} }, { id: '11', g: {} }, { id: '14', g: {} }] };   // o lote 15 foi retirado do cadastro
    if (/^DELETE FROM cad_numeracoes/.test(s)) return { rows: params[1] === 7 ? [{ id: '7' }] : [] };
    return { rows: [] };
  },
} };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } } };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const app = express();
const jsonPadrao = express.json();
app.use((req, res, next) => (req.method === 'POST' && /^\/api\/cadastro\/\d+\/(importar|numeracoes|numeracao\/medir)\/?$/.test(req.path)) ? next() : jsonPadrao(req, res, next));   // como no index.js
app.use('/api/cadastro', require('../routes/numeracao'));
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/4307906'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo) {
  const r = await fetchReal(raiz + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j, texto: t };
}

test('sem login nada responde; salvar e excluir são só do administrador', async () => {
  for (const [m, c] of [['GET', '/numeracao/eixo?lat=-29.2&lon=-51.3'], ['POST', '/numeracao/medir'], ['GET', '/numeracoes'], ['GET', '/numeracao/7'], ['POST', '/numeracoes'], ['DELETE', '/numeracao/7']])
    assert.strictEqual((await chamar(m, c, null, m === 'POST' ? {} : null)).status, 401, m + ' ' + c);
  const antes = consultas.length;
  assert.strictEqual((await chamar('POST', '/numeracoes', 'tok-comum', base())).status, 403);
  assert.strictEqual((await chamar('DELETE', '/numeracao/7', 'tok-comum')).status, 403);
  assert.strictEqual(consultas.length, antes, 'recusado antes de tocar no banco');
});
test('entrada conferida antes do banco', async () => {
  const antes = consultas.length;
  assert.strictEqual((await chamar('GET', '/numeracao/eixo', 'tok-comum')).status, 400);
  assert.strictEqual((await chamar('GET', '/numeracao/eixo?lat=-29.2&lon=-51.3&alcance=500', 'tok-comum')).status, 400);
  assert.strictEqual((await chamar('GET', '/numeracao/eixo?lat=10&lon=-51.3', 'tok-comum')).status, 422, 'hemisfério norte: fora dos fusos atendidos');
  assert.strictEqual((await chamar('POST', '/numeracao/medir', 'tok-comum', { eixo: EIXO })).status, 400);
  assert.strictEqual((await chamar('POST', '/numeracao/medir', 'tok-comum', { eixo: { type: 'LineString', coordinates: [[1, 2]] }, ponto: [-51.3, -29.2] })).status, 400);
  assert.strictEqual((await chamar('GET', '/numeracao/abc', 'tok-comum')).status, 400);
  assert.strictEqual((await chamar('POST', '/numeracoes', 'tok-admin', Object.assign(base(), { itens: [] }))).status, 400);
  assert.strictEqual(consultas.length, antes);
  assert.strictEqual((await fetchReal(raiz.replace('4307906', '43079') + '/numeracoes', { headers: { Authorization: 'Bearer tok-comum' } })).status, 400);
});
test('salvar: confere se os lotes são do município, grava quem salvou e devolve os avisos', async () => {
  lotesDoMunicipio = 1;
  const r0 = await chamar('POST', '/numeracoes', 'tok-admin', base());
  assert.strictEqual(r0.status, 400); assert.match(r0.corpo.erro, /não pertence ao cadastro deste município/);
  lotesDoMunicipio = 2;
  const r = await chamar('POST', '/numeracoes', 'tok-admin', base());
  assert.strictEqual(r.status, 201); assert.deepStrictEqual(r.corpo, { id: 7, criado_em: '2026-12-19T10:00:00Z', qtd_itens: 2, repetidos: [], fora_da_faixa: 1 });
  const ins = consultas.filter(c => /^INSERT INTO cad_numeracoes/.test(c.sql)).pop();
  assert.strictEqual(ins.params[0], 4307906); assert.strictEqual(ins.params[1], 'Rua das Flores'); assert.strictEqual(ins.params[10], 'u2'); assert.strictEqual(ins.params[11], 'jean@jm.eng');
  assert.strictEqual(JSON.parse(ins.params[6]).length, 2);
  // corpo grande (acima do limite padrão de 100 kB) passa nesta rota
  const grande = base(); grande.itens = Array.from({ length: 1500 }, (_, i) => ({ lote_id: i + 1, inscricao: '1234567890123', cod_lote: '0001', lado: 'par', posicao_m: 10, testada_m: 5, faixa: [8, 12], numero: 10 + 2 * i }));
  assert.ok(JSON.stringify(grande).length > 100 * 1024); lotesDoMunicipio = 1500;
  assert.strictEqual((await chamar('POST', '/numeracoes', 'tok-admin', grande)).status, 201);
});
test('numeração salva: lista, abre com a comparação contra o número atual do cadastro, exclui', async () => {
  const l = await chamar('GET', '/numeracoes', 'tok-comum');
  assert.strictEqual(l.status, 200); assert.strictEqual(l.corpo.numeracoes[0].id, 7); assert.strictEqual(l.corpo.numeracoes[0].comprimento_m, 300.46);
  const a = await chamar('GET', '/numeracao/7', 'tok-comum');
  assert.strictEqual(a.status, 200);
  assert.deepStrictEqual(a.corpo.itens.map(i => [i.lote_id, i.numero, i.atual, i.situacao]), [[10, 12, '12', 'igual'], [11, 41, '45-A', 'diferente'], [14, 50, null, 'sem_numero_atual'], [15, 60, null, 'lote_retirado']]);
  assert.deepStrictEqual(a.corpo.comparacao, { campo_no_cadastro: true, resumo: { iguais: 1, diferentes: 1, sem_numero_atual: 1, lote_retirado: 1 }, edificacoes: null });
  assert.strictEqual((await chamar('GET', '/numeracao/8', 'tok-comum')).status, 404);
  assert.strictEqual((await chamar('DELETE', '/numeracao/8', 'tok-admin')).status, 404);
  assert.deepStrictEqual((await chamar('DELETE', '/numeracao/7', 'tok-admin')).corpo, { excluida: 7 });
});
test('sem a migração: salvar e listar avisam que não está habilitado', async () => {
  semTabela = true; lotesDoMunicipio = 2;
  try {
    for (const r of [await chamar('GET', '/numeracoes', 'tok-comum'), await chamar('POST', '/numeracoes', 'tok-admin', base()), await chamar('GET', '/numeracao/7', 'tok-comum')]) {
      assert.strictEqual(r.status, 503); assert.strictEqual(r.corpo.habilitado, false);
    }
  } finally { semTabela = false; lotesDoMunicipio = 2; }
});

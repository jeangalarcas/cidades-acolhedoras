/**
 * Testes de GET /api/ana/chuva-municipio/:cod_ibge (node --test).
 * Sem rede e sem banco: fetch e db são simulados; a data de "hoje" é fixada.
 *  - soma por dia civil; dia sem leitura válida fica nulo (nunca zero)
 *  - 30 dias terminando hoje + acumulado do mês corrente (dia 1º até hoje)
 *  - estação sem sensor de chuva → usa a próxima; ANA fora do ar → 502
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.ANA_IDENTIFICADOR = 'teste';
process.env.ANA_SENHA = 'teste';

let candidatas;          // pluviômetros mais próximos da sede
let regua = [];          // estação do card Rio / Cota (mesma consulta de /cota-municipio)
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql) => ({ rows: /tipo='Fluviometrica'/.test(sql) ? regua : candidatas }),
} };

let comportamento, pedidos;
global.fetch = async (url, opts) => {
  const u = decodeURIComponent(String(url));
  if (u.includes('/OAUth/')) return new Response(JSON.stringify({ items: { tokenautenticacao: 't' } }), { status: 200 });
  const q = Object.fromEntries(new URL(String(url)).searchParams);
  const pedido = { codigo: q['Código da Estação'], data: q['Data de Busca (yyyy-MM-dd)'], range: q['Range Intervalo de busca'] };
  pedidos.push(pedido);
  return comportamento(pedido, opts || {});
};
const itens = (ls) => new Response(JSON.stringify({ items: ls }), { status: 200 });
const L = (dh, chuva) => ({ Data_Hora_Medicao: dh, Chuva_Adotada: chuva, Cota_Adotada: '100.00' });

const express = require('express');
const rotaAna = require('../routes/ana');
const app = express();
app.use('/api/ana', rotaAna);
let server, base;
test.before(() => new Promise(ok => { server = app.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; ok(); }); }));
test.after(() => server.close());
const get = (rota) => new Promise((ok, erro) => http.get(base + rota, r => {
  let b = ''; r.on('data', d => b += d); r.on('end', () => ok({ status: r.statusCode, corpo: JSON.parse(b) }));
}).on('error', erro));

const EST1 = { codigo: '2951080', nome: 'PASSO MONTENEGRO', municipio_nome: 'MONTENEGRO', operadora_sigla: 'SGB-CPRM', dist_km: '3.3' };
const EST2 = { codigo: '2951161', nome: 'MONTENEGRO', municipio_nome: 'MONTENEGRO', operadora_sigla: 'DCRS', dist_km: '4.1' };
const REGUA = { codigo: '87270000', nome: 'PASSO MONTENEGRO', rio_nome: 'RIO CAÍ', municipio_nome: 'MONTENEGRO', operadora_sigla: 'SGB-CPRM', dist_km: '3.3' };
const reinicia = (hoje) => { rotaAna._limparCache(); rotaAna._setHoje(hoje); pedidos = []; regua = []; };

test('agregação: soma por dia, ignora leitura repetida e não transforma falta de dado em zero', () => {
  const m = rotaAna._agregarChuvaDiaria([
    L('2026-12-06 00:00:00.0', '0.20'), L('2026-12-06 00:15:00.0', '34.60'),
    L('2026-12-06 00:15:00.0', '34.60'),                       // repetida: conta uma vez
    L('2026-12-07 10:00:00.0', null), L('2026-12-07 10:15:00.0', ''),   // dia só com leituras vazias
    L('2026-12-08 09:45:00.0', '0.00'),
  ]);
  assert.deepStrictEqual(m.get('2026-12-06'), { mm: 34.8, leituras: 2 });
  assert.deepStrictEqual(m.get('2026-12-07'), { mm: 0, leituras: 0 });
  assert.deepStrictEqual(m.get('2026-12-08'), { mm: 0, leituras: 1 });
});

test('agregação: horário repetido com uma linha vazia e outra com chuva → conta a que tem chuva', () => {
  // visto em produção (Passo São Borja, 08/12/2026): a ANA repete o horário, uma das linhas sem chuva
  const m = rotaAna._agregarChuvaDiaria([
    L('2026-12-07 17:00:00.0', null), L('2026-12-07 17:00:00.0', '2.40'),
    L('2026-12-07 18:00:00.0', '1.00'), L('2026-12-07 18:00:00.0', null),
  ]);
  assert.deepStrictEqual(m.get('2026-12-07'), { mm: 3.4, leituras: 2 });
});

test('30 dias terminando hoje, acumulado do mês corrente e dia sem dado como nulo', async () => {
  reinicia('2026-12-08');
  candidatas = [EST1, EST2];
  comportamento = () => itens([
    L('2026-11-08 10:15:00.0', '9.00'),    // dia parcial, fora da janela de 30 dias
    L('2026-11-09 08:00:00.0', '0.20'),    // 1º dia da janela
    L('2026-11-20 08:00:00.0', '6.80'),
    L('2026-12-01 08:00:00.0', '2.60'),
    L('2026-12-06 08:00:00.0', '30.00'), L('2026-12-06 08:15:00.0', '4.80'),
    L('2026-12-07 08:00:00.0', '7.40'),
    L('2026-12-08 09:45:00.0', '3.00'),
  ]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  const c = r.corpo;
  assert.deepStrictEqual(c.estacao, { codigo: '2951080', nome: 'PASSO MONTENEGRO', municipio: 'MONTENEGRO', operadora: 'SGB-CPRM', dist_km: 3.3, mesma_da_cota: false });
  assert.strictEqual(c.dias.length, 30);
  assert.strictEqual(c.dias[0].data, '2026-11-09');
  assert.strictEqual(c.dias[29].data, '2026-12-08');
  assert.deepStrictEqual(c.dias[0], { data: '2026-11-09', mm: 0.2, leituras: 1 });
  assert.deepStrictEqual(c.dias[1], { data: '2026-11-10', mm: null, leituras: 0 }, 'dia sem leitura → nulo');
  assert.deepStrictEqual(c.dias[27], { data: '2026-12-06', mm: 34.8, leituras: 2 });
  assert.strictEqual(c.total_30d_mm, 54.8);             // 0,2 + 6,8 + 2,6 + 34,8 + 7,4 + 3,0
  assert.deepStrictEqual(c.mes, { ref: '2026-12', inicio: '2026-12-01', fim: '2026-12-08', acumulado_mm: 47.8, dias_com_dado: 4, dias_sem_dado: 4 });
  assert.strictEqual(c.ultima_leitura, '2026-12-08 09:45');
  assert.strictEqual(c.hoje, '2026-12-08');
  assert.match(c.fonte, /ANA/);
  assert.deepStrictEqual(pedidos, [{ codigo: '2951080', data: '2026-12-08', range: 'DIAS_30' }], 'uma única consulta à ANA');
});

test('resposta fica em cache: a segunda chamada não consulta a ANA de novo', async () => {
  const antes = pedidos.length;
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(pedidos.length, antes);
});

test('dia 31: o dia 1º (parcial na janela da ANA) é buscado inteiro numa consulta extra', async () => {
  reinicia('2026-12-31');
  candidatas = [EST1];
  comportamento = (p) => p.range === 'HORA_24'
    ? itens([L('2026-12-01 00:15:00.0', '5.00'), L('2026-12-01 23:45:00.0', '1.00')])
    : itens([L('2026-12-01 22:00:00.0', '0.40'), L('2026-12-31 09:00:00.0', '2.00')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(pedidos, [
    { codigo: '2951080', data: '2026-12-31', range: 'DIAS_30' },
    { codigo: '2951080', data: '2026-12-01', range: 'HORA_24' },
  ]);
  assert.strictEqual(r.corpo.dias[0].data, '2026-12-02');
  assert.strictEqual(r.corpo.mes.inicio, '2026-12-01');
  assert.strictEqual(r.corpo.mes.acumulado_mm, 8);       // 5 + 1 (dia 1º inteiro) + 2 (dia 31)
});

test('virada de mês: no dia 1º o acumulado do mês conta só o próprio dia', async () => {
  reinicia('2027-01-01');
  candidatas = [EST1];
  comportamento = () => itens([L('2026-12-31 23:45:00.0', '12.00'), L('2027-01-01 00:15:00.0', '1.20')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.deepStrictEqual(r.corpo.mes, { ref: '2027-01', inicio: '2027-01-01', fim: '2027-01-01', acumulado_mm: 1.2, dias_com_dado: 1, dias_sem_dado: 0 });
  assert.strictEqual(r.corpo.dias[0].data, '2026-12-03');
  assert.strictEqual(r.corpo.total_30d_mm, 13.2);
});

test('estação mais próxima sem sensor de chuva → usa a seguinte', async () => {
  reinicia('2026-12-08');
  candidatas = [EST1, EST2];
  comportamento = (p) => p.codigo === '2951080'
    ? itens([L('2026-12-08 09:45:00.0', null)])
    : itens([L('2026-12-08 09:50:00.0', '0.40')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.corpo.estacao.codigo, '2951161');
  assert.strictEqual(r.corpo.estacao.operadora, 'DCRS');
  assert.strictEqual(r.corpo.dias[29].mm, 0.4);
});

test('nenhuma estação próxima com chuva medida → 200 sem estação e com aviso', async () => {
  reinicia('2026-12-08');
  candidatas = [EST1];
  comportamento = () => itens([]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.estacao, null);
  assert.deepStrictEqual(r.corpo.dias, []);
  assert.strictEqual(r.corpo.mes, null);
  assert.ok(r.corpo.aviso);
});

test('ANA fora do ar → 502 com mensagem padrão (sem detalhe interno)', async () => {
  reinicia('2026-12-08');
  candidatas = [EST1, EST2];
  comportamento = () => new Response('erro', { status: 503 });
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 502);
  assert.strictEqual(r.corpo.erro, 'Fonte ANA indisponível no momento');
});

test('uma estação falha na ANA e a seguinte responde → usa a que respondeu', async () => {
  reinicia('2026-12-08');
  candidatas = [EST1, EST2];
  comportamento = (p) => p.codigo === '2951080'
    ? new Response('erro', { status: 503 })
    : itens([L('2026-12-08 09:50:00.0', '1.00')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.estacao.codigo, '2951161');
});

test('município inexistente → 404; código que não é do RS → 400', async () => {
  reinicia('2026-12-08');
  candidatas = [];
  assert.strictEqual((await get('/api/ana/chuva-municipio/4399999')).status, 404);
  assert.strictEqual((await get('/api/ana/chuva-municipio/abc')).status, 400);
  assert.strictEqual((await get('/api/ana/chuva-municipio/3550308')).status, 400);
  assert.strictEqual(pedidos.length, 0, 'não consulta a ANA sem município válido');
});

/* ── estação do card Rio / Cota tem prioridade até 20 km da sede (decisão do Jean, 08/12/2026) ── */
test('régua do card Rio / Cota a até 20 km e com chuva → é a estação do gráfico', async () => {
  reinicia('2026-12-08');
  regua = [REGUA]; candidatas = [EST2];                    // EST2 (1,8 km) está mais perto, mas a régua tem prioridade
  comportamento = (p) => itens([L('2026-12-06 08:00:00.0', p.codigo === '87270000' ? '34.80' : '6.20')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.corpo.estacao, { codigo: '87270000', nome: 'PASSO MONTENEGRO', municipio: 'MONTENEGRO', operadora: 'SGB-CPRM', dist_km: 3.3, mesma_da_cota: true });
  assert.strictEqual(r.corpo.dias[27].mm, 34.8);
  assert.deepStrictEqual(pedidos, [{ codigo: '87270000', data: '2026-12-08', range: 'DIAS_30' }]);
});

test('régua exatamente a 20 km entra; a 20,1 km não entra (usa o pluviômetro mais próximo)', async () => {
  reinicia('2026-12-08');
  regua = [Object.assign({}, REGUA, { dist_km: '20.0' })]; candidatas = [EST2];
  comportamento = () => itens([L('2026-12-06 08:00:00.0', '1.00')]);
  assert.strictEqual((await get('/api/ana/chuva-municipio/4312401')).corpo.estacao.codigo, '87270000');

  reinicia('2026-12-08');
  regua = [Object.assign({}, REGUA, { dist_km: '20.1' })]; candidatas = [EST2];
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.corpo.estacao.codigo, '2951161');
  assert.strictEqual(r.corpo.estacao.mesma_da_cota, false);
  assert.deepStrictEqual(pedidos.map(p => p.codigo), ['2951161'], 'a régua distante nem é consultada');
});

test('régua perto mas sem pluviômetro → continua valendo o pluviômetro mais próximo', async () => {
  reinicia('2026-12-08');
  regua = [REGUA]; candidatas = [EST2];
  comportamento = (p) => p.codigo === '87270000'
    ? itens([L('2026-12-08 09:45:00.0', null)])              // só cota, sem chuva
    : itens([L('2026-12-08 09:50:00.0', '0.40')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.corpo.estacao.codigo, '2951161');
  assert.strictEqual(r.corpo.estacao.mesma_da_cota, false);
  assert.deepStrictEqual(pedidos.map(p => p.codigo), ['87270000', '2951161']);
});

test('régua e pluviômetro com o mesmo código não são consultados duas vezes', async () => {
  reinicia('2026-12-08');
  regua = [REGUA]; candidatas = [Object.assign({}, EST1, { codigo: '87270000' }), EST2];
  comportamento = (p) => p.codigo === '87270000' ? itens([]) : itens([L('2026-12-08 09:50:00.0', '0.40')]);
  await get('/api/ana/chuva-municipio/4312401');
  assert.deepStrictEqual(pedidos.map(p => p.codigo), ['87270000', '2951161']);
});

test('município com régua mas sem pluviômetro cadastrado ainda responde (não vira 404)', async () => {
  reinicia('2026-12-08');
  regua = [REGUA]; candidatas = [];
  comportamento = () => itens([L('2026-12-08 09:45:00.0', '2.00')]);
  const r = await get('/api/ana/chuva-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.estacao.mesma_da_cota, true);
});

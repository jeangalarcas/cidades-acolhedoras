/**
 * Última leitura VÁLIDA da ANA (node --test). Sem rede e sem banco.
 * Defeito visto em produção em 08/12/2026 (Uruguaiana, Estrela, Passo São Borja):
 * a ANA entrega as linhas mais novas ainda sem valor adotado e, em algumas
 * estações, fora de ordem e com horário repetido. O servidor usava a última
 * posição do vetor → cota nula → card "N/D" e cota vazia gravada no banco.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.ANA_IDENTIFICADOR = 'teste';
process.env.ANA_SENHA = 'teste';
delete process.env.ANA_SYNC_TOKEN;

const REGUA = { codigo: '75780000', nome: 'PASSO SÃO BORJA', rio_nome: 'RIO URUGUAI', municipio_nome: 'SÃO BORJA', operadora_sigla: 'SGB-CPRM',
  dist_km: '2.0', ultima_cota_cm: 469, ultima_medicao_em: '2026-12-08T08:45:00.000Z',
  cota_atencao_cm: null, cota_alerta_cm: null, cota_inundacao_cm: 900, ref_fonte: 'SGB/SACE (teste)' };
const gravados = [];
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    if (/^\s*UPDATE estacoes_ana/i.test(sql)) { gravados.push(params); return { rowCount: 1, rows: [] }; }
    if (/SELECT codigo FROM estacoes_ana/i.test(sql)) return { rows: [{ codigo: '75780000' }] };
    if (/count\(\*\)::int n/i.test(sql)) return { rows: [{ n: 1 }] };
    return { rows: [REGUA] };
  },
} };

let nova, publica;      // respostas simuladas: API nova (itens) e serviço público (XML)
let chamouPublica;
global.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/OAUth/')) return new Response(JSON.stringify({ items: { tokenautenticacao: 't' } }), { status: 200 });
  if (u.includes('telemetriaws1')) { chamouPublica++; return publica == null ? new Response('erro', { status: 503 }) : new Response(publica, { status: 200 }); }
  return nova == null ? new Response('erro', { status: 503 }) : new Response(JSON.stringify({ items: nova }), { status: 200 });
};
const L = (dh, cota, chuva, atualizado) => ({ Data_Hora_Medicao: dh, Cota_Adotada: cota, Chuva_Adotada: chuva, Vazao_Adotada: null, Data_Atualizacao: atualizado || null });
const bloco = (dh, nivel, chuva) => '<DadosHidrometereologicos><CodEstacao>75780000</CodEstacao><DataHora>' + dh + ' </DataHora>'
  + (nivel == null ? '<Nivel />' : '<Nivel>' + nivel + '</Nivel>') + (chuva == null ? '<Chuva />' : '<Chuva>' + chuva + '</Chuva>') + '</DadosHidrometereologicos>';

const express = require('express');
const rotaAna = require('../routes/ana');
const app = express();
app.use('/api/ana', rotaAna);
let server, base;
test.before(() => new Promise(ok => { server = app.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; ok(); }); }));
test.after(() => server.close());
const pedir = (metodo, rota) => new Promise((ok, erro) => {
  const r = http.request(base + rota, { method: metodo }, res => {
    let b = ''; res.on('data', d => b += d); res.on('end', () => ok({ status: res.statusCode, corpo: JSON.parse(b) }));
  }); r.on('error', erro); r.end();
});
const reinicia = () => { nova = null; publica = null; chamouPublica = 0; gravados.length = 0; };

// O caso real de Passo São Borja às 11h03: lote das 10h00–10h45 chegou sem valor adotado
const SAO_BORJA = [
  L('2026-12-08 09:30:00.0', '469.00', '0.00'), L('2026-12-08 09:45:00.0', '468.00', '0.00'),
  L('2026-12-08 10:00:00.0', null, null), L('2026-12-08 10:15:00.0', null, null),
  L('2026-12-08 10:30:00.0', null, null), L('2026-12-08 10:45:00.0', null, null),
];

test('resumo: linhas mais novas sem valor → vale a leitura mais recente que TEM cota', () => {
  assert.deepStrictEqual(rotaAna._resumirLeituras(SAO_BORJA), {
    medEm: '2026-12-08 09:45:00.0', cotaCm: 468, chuvaMm: 0,
    cotaEm: '2026-12-08 09:45:00.0', chuvaEm: '2026-12-08 09:45:00.0', ultimaEm: '2026-12-08 09:45:00.0',
  });
});

test('resumo: vetor fora de ordem → decide pelo horário, não pela posição', () => {
  const r = rotaAna._resumirLeituras([
    L('2026-12-08 10:30:00.0', '498.90', '0.00'), L('2026-12-08 09:45:00.0', '499.90', '0.00'),
    L('2026-12-08 10:15:00.0', '499.60', '0.20'),
  ]);
  assert.strictEqual(r.cotaCm, 498.9);
  assert.strictEqual(r.medEm, '2026-12-08 10:30:00.0');
});

test('resumo: cota e chuva podem vir de horários diferentes; cada uma com o seu', () => {
  const r = rotaAna._resumirLeituras([
    L('2026-12-08 09:45:00.0', '468.00', '0.00'), L('2026-12-08 10:00:00.0', null, '1.20'),
  ]);
  assert.strictEqual(r.cotaCm, 468); assert.strictEqual(r.cotaEm, '2026-12-08 09:45:00.0');
  assert.strictEqual(r.chuvaMm, 1.2); assert.strictEqual(r.chuvaEm, '2026-12-08 10:00:00.0');
  assert.strictEqual(r.medEm, '2026-12-08 09:45:00.0', 'horário informado é o da cota');
  assert.strictEqual(r.ultimaEm, '2026-12-08 10:00:00.0', 'a estação transmitiu até as 10h00');
});

test('resumo: horário repetido → prefere a linha completa (cota e chuva)', () => {
  const r = rotaAna._resumirLeituras([
    L('2026-12-08 07:00:00.0', '468.00', null), L('2026-12-08 07:00:00.0', '470.00', '0.00'),
  ]);
  assert.strictEqual(r.cotaCm, 470);
  const invertido = rotaAna._resumirLeituras([
    L('2026-12-08 07:00:00.0', '470.00', '0.00'), L('2026-12-08 07:00:00.0', '468.00', null),
  ]);
  assert.strictEqual(invertido.cotaCm, 470);
});

test('resumo: régua que só manda chuva (Itaqui, Iraí) → cota nula de verdade', () => {
  const r = rotaAna._resumirLeituras([L('2026-12-08 10:00:00.0', null, '0.00'), L('2026-12-08 10:15:00.0', '', '0.00')]);
  assert.strictEqual(r.cotaCm, null); assert.strictEqual(r.cotaEm, null);
  assert.strictEqual(r.chuvaMm, 0); assert.strictEqual(r.medEm, '2026-12-08 10:15:00.0');
  assert.strictEqual(rotaAna._resumirLeituras([L('2026-12-08 10:00:00.0', null, null)]), null);
  assert.strictEqual(rotaAna._resumirLeituras([]), null);
});

test('card Rio / Cota: com as linhas novas vazias, mostra a última cota válida e o horário dela', async () => {
  reinicia(); nova = SAO_BORJA;
  const r = await pedir('GET', '/api/ana/cota-municipio/4318002');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.online, true);
  assert.strictEqual(r.corpo.cota_m, 4.68);
  assert.strictEqual(r.corpo.medido_em, '2026-12-08 09:45:00.0');
  assert.strictEqual(r.corpo.fonte, 'ANA HidroWebService');
  assert.strictEqual(r.corpo.cache, null);
  assert.strictEqual(chamouPublica, 0);
});

test('API nova só com linhas vazias → consulta o serviço público, também pela última leitura com nível', async () => {
  reinicia();
  nova = [L('2026-12-08 10:00:00.0', null, null), L('2026-12-08 10:15:00.0', null, null)];
  publica = '<x>' + bloco('2026-12-08 10:15:00', null, null) + bloco('2026-12-08 09:45:00', '468.00', '0.00') + bloco('2026-12-08 09:30:00', '469.00', '0.00') + '</x>';
  const r = await pedir('GET', '/api/ana/cota-municipio/4318002');
  assert.strictEqual(chamouPublica, 1);
  assert.strictEqual(r.corpo.cota_m, 4.68);
  assert.strictEqual(r.corpo.medido_em, '2026-12-08T09:45:00');
  assert.strictEqual(r.corpo.fonte, 'ANA telemetria (público)');
});

test('nenhuma leitura com cota em lugar nenhum → cota nula e última do banco no campo cache', async () => {
  reinicia();
  nova = [L('2026-12-08 10:15:00.0', null, '0.00')];
  const r = await pedir('GET', '/api/ana/cota-municipio/4318002');
  assert.strictEqual(r.corpo.cota_m, null);
  assert.strictEqual(r.corpo.online, false);
  assert.deepStrictEqual(r.corpo.cache, { cota_m: 4.69, medido_em: '2026-12-08T08:45:00.000Z', fonte: 'ANA — última leitura em cache do banco' });
});

test('robô de status: grava a última cota válida (antes gravava vazio) e mantém a estação ativa', async () => {
  reinicia();
  const p = n => ('0' + n).slice(-2);
  const fmt = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':00.0'; };
  const agora = Date.now();
  const t75 = fmt(agora - 75 * 60e3), t15 = fmt(agora - 15 * 60e3);
  nova = [L(t75, '468.00', '0.00'), L(t15, null, null)];
  const r = await pedir('POST', '/api/ana/enriquecer-status?limite=1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.ativas, 1);
  assert.strictEqual(gravados.length, 1);
  const [codigo, medEm, cota, chuva, categoria] = gravados[0];
  assert.strictEqual(codigo, '75780000');
  assert.strictEqual(cota, 468);
  assert.strictEqual(chuva, 0);
  assert.strictEqual(medEm, t75, 'horário gravado é o da cota');
  assert.strictEqual(categoria, 'ativa');
});

test('/serie: devolve as leituras em ordem de horário e sem as linhas totalmente vazias', async () => {
  reinicia();
  nova = [
    L('2026-12-08 10:30:00.0', '498.90', '0.00'), L('2026-12-08 09:45:00.0', '499.90', '0.00'),
    L('2026-12-08 10:45:00.0', null, null), L('2026-12-08 10:15:00.0', null, '0.20'),
  ];
  const r = await pedir('GET', '/api/ana/serie/77150000?range=HORA_6');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.corpo.leituras.map(l => l.Data_Hora_Medicao.slice(11, 16)), ['09:45', '10:15', '10:30']);
  assert.strictEqual(r.corpo.total, 3);
  const ult = r.corpo.leituras[r.corpo.leituras.length - 1];
  assert.strictEqual(ult.Cota_Adotada, '498.90', 'a última posição volta a ser a leitura mais recente com dado');
});

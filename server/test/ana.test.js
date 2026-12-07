/**
 * Testes da rota ANA (node --test). Sem rede e sem banco: fetch e db são simulados.
 *  1) token recusado (401) → o servidor renova o token e tenta uma vez
 *  2) fonte ao vivo e plano B fora do ar → cota_m fica nula (alertas não mudam)
 *     e a última leitura do banco vem no campo separado `cache`
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.ANA_IDENTIFICADOR = 'teste';
process.env.ANA_SENHA = 'teste';

// banco simulado: uma estação com limiar oficial e leitura em cache
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async () => ({ rows: [{
    codigo: '87270000', nome: 'PASSO MONTENEGRO', rio_nome: 'RIO CAÍ', dist_km: '3.3',
    ultima_cota_cm: 212, ultima_medicao_em: '2026-12-07T09:30:00.000Z',
    cota_atencao_cm: 300, cota_alerta_cm: 400, cota_inundacao_cm: 600, ref_fonte: 'SGB/SACE (teste)',
  }] }),
} };

let chamadas;           // { oauth, dados }
let comportamento;      // função (url, opts) → Response
global.fetch = async (url, opts) => comportamento(String(url), opts || {});
const json = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

const express = require('express');
const app = express();
app.use('/api/ana', require('../routes/ana'));
let server, base;
test.before(() => new Promise(ok => { server = app.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; ok(); }); }));
test.after(() => server.close());
const get = (rota) => new Promise((ok, erro) => http.get(base + rota, r => {
  let b = ''; r.on('data', d => b += d); r.on('end', () => ok({ status: r.statusCode, corpo: JSON.parse(b) }));
}).on('error', erro));

test('401 da ANA: renova o token e tenta de novo uma vez', async () => {
  chamadas = { oauth: 0, dados: 0 };
  comportamento = (url, opts) => {
    if (url.includes('/OAUth/')) { chamadas.oauth++; return json(200, { items: { tokenautenticacao: 'tok' + chamadas.oauth } }); }
    chamadas.dados++;
    if (opts.headers.Authorization === 'Bearer tok1') return json(401, {});          // token antigo recusado
    return json(200, { items: [{ Data_Hora_Medicao: '2026-12-07 10:00:00.0', Cota_Adotada: '250' }] });
  };
  const r = await get('/api/ana/serie/87270000?range=HORA_6');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.total, 1);
  assert.strictEqual(chamadas.oauth, 2, 'deve pedir um token novo após o 401');
  assert.strictEqual(chamadas.dados, 2, 'deve repetir a consulta uma única vez');
});

test('fonte ao vivo fora do ar: cota_m nula e última leitura em `cache`', async () => {
  comportamento = (url) => {
    if (url.includes('/OAUth/')) return json(200, { items: { tokenautenticacao: 'x' } });
    if (url.includes('telemetriaws1')) return new Response('erro', { status: 503 });   // plano B também falha
    return json(401, {});                                                                // ANA recusa sempre
  };
  const r = await get('/api/ana/cota-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.cota_m, null, 'cache não pode virar leitura atual');
  assert.strictEqual(r.corpo.online, false);
  assert.strictEqual(r.corpo.nivel_referencia, null, 'sem leitura atual não há classificação de nível');
  assert.deepStrictEqual(r.corpo.cache, {
    cota_m: 2.12, medido_em: '2026-12-07T09:30:00.000Z', fonte: 'ANA — última leitura em cache do banco',
  });
});

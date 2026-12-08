/**
 * Testes de /api/ana/resumo e dos campos de estação em /api/ana/cota-municipio
 * (node --test). Sem rede e sem banco: fetch e db são simulados.
 *  1) chuva máx = acumulado de 24 h de estação CEMADEN, com estação e cidade
 *  2) "maior cota" = régua ativa com maior % da cota de inundação oficial
 *  3) sem linhas no banco → campos nulos (nunca número inventado)
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.ANA_IDENTIFICADOR = 'teste';
process.env.ANA_SENHA = 'teste';

let banco;   // { chuva: [...], cota: [...], contagem: [...], municipio: [...] }
const consultas = [];
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql) => {
    consultas.push(sql);
    if (/ORDER BY\s+ultima_chuva_mm\s+DESC/i.test(sql)) return { rows: banco.chuva };
    if (/ultima_cota_cm\s*\/\s*cr\.cota_inundacao_cm/i.test(sql)) return { rows: banco.cota };
    if (/FROM municipios m/i.test(sql)) return { rows: banco.municipio };
    return { rows: banco.contagem };
  },
} };

global.fetch = async (url) => {
  if (String(url).includes('/OAUth/')) return new Response(JSON.stringify({ items: { tokenautenticacao: 't' } }), { status: 200 });
  return new Response(JSON.stringify({ items: [{ Data_Hora_Medicao: '2026-12-08 09:45:00.0', Cota_Adotada: '139' }] }), { status: 200 });
};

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

const CONTAGEM = [{ estacoes_ativas: 886, silenciosas: 306, telemetricas: 1192, municipios_monitorados: 242 }];

test('resumo: chuva máx de 24 h (CEMADEN) e régua com maior % do limiar oficial', async () => {
  rotaAna._limparCache();
  banco = {
    contagem: CONTAGEM,
    chuva: [{ codigo: '2951110', nome: 'CRUZEIRO DO SUL_Secretaria da Agricultura',
              municipio_nome: 'CRUZEIRO DO SUL', cod_ibge: 4306205, ultima_chuva_mm: '123' }],
    cota: [{ codigo: '77150000', nome: 'URUGUAIANA', rio_nome: 'RIO URUGUAI', municipio_nome: 'URUGUAIANA',
             cod_ibge: 4322400, ultima_cota_cm: '501.2', ultima_medicao_em: '2026-12-08T08:30:00.000Z',
             cota_inundacao_cm: '850', fonte: 'SGB/SACE — Boletim SAH Rio Uruguai de 21/10/2025' }],
  };
  const r = await get('/api/ana/resumo');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.estacoes_ativas, 886);
  assert.deepStrictEqual(r.corpo.chuva_max, {
    mm: 123, janela: '24h', estacao: 'Secretaria da Agricultura', municipio: 'CRUZEIRO DO SUL',
    cod_ibge: 4306205, codigo: '2951110', rede: 'CEMADEN',
  });
  assert.deepStrictEqual(r.corpo.cota_critica, {
    cota_m: 5.01, pct_inundacao: 59, inundacao_m: 8.5, estacao: 'URUGUAIANA', rio: 'RIO URUGUAI',
    municipio: 'URUGUAIANA', cod_ibge: 4322400, codigo: '77150000',
    medido_em: '2026-12-08T08:30:00.000Z', fonte: 'SGB/SACE — Boletim SAH Rio Uruguai de 21/10/2025',
  });
  assert.strictEqual('cota_max' in r.corpo, false, 'maior cota absoluta não é mais devolvida');
});

test('resumo: a chuva máx só considera estações CEMADEN e a cota só réguas ativas', async () => {
  const sqlChuva = consultas.find(s => /ORDER BY\s+ultima_chuva_mm\s+DESC/i.test(s));
  const sqlCota = consultas.find(s => /ultima_cota_cm\s*\/\s*cr\.cota_inundacao_cm/i.test(s));
  assert.match(sqlChuva, /responsavel_sigla\s*=\s*'CEMADEN'/);
  assert.match(sqlChuva, /categoria\s*=\s*'ativa'/);
  assert.match(sqlCota, /categoria\s*=\s*'ativa'/);
});

test('resumo: sem estação com dado → campos nulos, nunca zero', async () => {
  rotaAna._limparCache();
  banco = { contagem: CONTAGEM, chuva: [], cota: [] };
  const r = await get('/api/ana/resumo');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.chuva_max, null);
  assert.strictEqual(r.corpo.cota_critica, null);
});

test('resumo: estação CEMADEN sem "_" no nome usa o nome inteiro', async () => {
  rotaAna._limparCache();
  banco = { contagem: CONTAGEM, cota: [],
    chuva: [{ codigo: '1', nome: 'Centro', municipio_nome: 'CANOAS', cod_ibge: 4304606, ultima_chuva_mm: 14.6 }] };
  const r = await get('/api/ana/resumo');
  assert.strictEqual(r.corpo.chuva_max.estacao, 'Centro');
  assert.strictEqual(r.corpo.chuva_max.mm, 14.6);
});

test('cota-municipio: devolve estação, rio e cidade em campos separados', async () => {
  banco = { municipio: [{
    codigo: '87270000', nome: 'PASSO MONTENEGRO', rio_nome: 'RIO CAÍ', municipio_nome: 'MONTENEGRO', dist_km: '3.3',
    ultima_cota_cm: 139, ultima_medicao_em: '2026-12-08T09:15:00.000Z',
    cota_atencao_cm: 300, cota_alerta_cm: 400, cota_inundacao_cm: 600, ref_fonte: 'SGB/SACE (teste)',
  }] };
  const r = await get('/api/ana/cota-municipio/4312401');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.cota_m, 1.39);
  assert.strictEqual(r.corpo.estacao, 'PASSO MONTENEGRO');
  assert.strictEqual(r.corpo.rio, 'RIO CAÍ');
  assert.strictEqual(r.corpo.municipio, 'MONTENEGRO');
  assert.strictEqual(r.corpo.nome, 'PASSO MONTENEGRO · RIO CAÍ', 'campo antigo continua igual');
});

/**
 * Testes das partes do painel (front) que são função pura — carregadas com vm,
 * como em escala.test.js. Sem rede.
 *  - a previsão Open-Meteo é lida na HORA ATUAL (antes: posição 0 = 0h do dia)
 *  - textos de origem dos cards (estação, rio, cidade, fonte)
 *  - gráfico de chuva diária (30 dias)
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', '..', 'public', 'src');
const carregar = (rel, extra) => {
  const ctx = Object.assign({ window: {}, console: { log() {}, warn() {} } }, extra || {});
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(SRC, rel), 'utf8').replace(/^﻿/, ''), ctx);
  return ctx;
};

/* ── previsão: hora atual ─────────────────────────────────────────────── */
// série de 72 h em que o valor de cada hora é o próprio índice (0h→0, 10h→10, …)
const p2 = n => ('0' + n).slice(-2);
const TIMES = Array.from({ length: 72 }, (_, i) => `2026-12-${p2(8 + Math.floor(i / 24))}T${p2(i % 24)}:00`);
const idx = Array.from({ length: 72 }, (_, i) => i);
const RESPOSTA = {
  hourly: { time: TIMES, precipitation: idx, precipitation_probability: idx, temperature_2m: idx,
            windspeed_10m: idx, wind_gusts_10m: idx, relative_humidity_2m: idx, cape: idx,
            soil_moisture_0_to_1cm: idx.map(v => v / 100) },
  daily: { time: ['2026-12-08'], precipitation_sum: [1], precipitation_hours: [1], precipitation_probability_max: [1],
           windspeed_10m_max: [1], temperature_2m_max: [1], temperature_2m_min: [1] },
};
const novoDS = (status) => {
  const ctx = carregar('services/dataService.js', {
    fetch: async () => new Response(JSON.stringify(RESPOSTA), { status: status || 200 }),
    AbortSignal,
  });
  return ctx.window.DataService;
};

test('índice da hora atual na série horária', () => {
  const D = novoDS();
  assert.strictEqual(D._indiceHora(TIMES, '2026-12-08T10:00'), 10);
  assert.strictEqual(D._indiceHora(TIMES, '2026-12-08T23:00'), 23);
  assert.strictEqual(D._indiceHora(TIMES, '2026-12-07T10:00'), 0, 'hora fora da série → posição 0, sem estourar');
  assert.strictEqual(D._indiceHora(undefined, '2026-12-08T10:00'), 0);
  assert.match(D._agoraRS(), /^\d{4}-\d{2}-\d{2}T\d{2}:00$/);
});

test('às 10h: "agora" é a previsão das 10h e o acumulado soma 10h–15h (não 0h–5h)', async () => {
  const D = novoDS(); D._agoraRS = () => '2026-12-08T10:00';
  const p = await D.buscarPrevisao(-29.68, -51.46);
  assert.strictEqual(p.online, true);
  assert.strictEqual(p.agora.precipitacao_mmh, 10);
  assert.strictEqual(p.agora.hora, '2026-12-08T10:00');
  assert.strictEqual(p.agora.cape_jkg, 10);
  assert.strictEqual(p.proximas6h.precip_acum_mm, 75);          // 10+11+12+13+14+15
  assert.strictEqual(p.proximas6h.ate, '2026-12-08T16:00');
  assert.strictEqual(p.proximas24h.precip_acum_mm, 516);        // 10..33
  assert.strictEqual(p.serie_horaria.length, 24);
  assert.strictEqual(p.serie_horaria[0].hora, '2026-12-08T10:00');
});

test('às 23h: as 6 h seguintes atravessam a meia-noite', async () => {
  const D = novoDS(); D._agoraRS = () => '2026-12-08T23:00';
  const p = await D.buscarPrevisao(-29.68, -51.46);
  assert.strictEqual(p.agora.precipitacao_mmh, 23);
  assert.strictEqual(p.proximas6h.precip_acum_mm, 153);         // 23+24+25+26+27+28
  assert.strictEqual(p.proximas6h.ate, '2026-12-09T05:00');
});

test('score e alertas usam a hora atual: chuva forte só de madrugada não dispara às 10h', async () => {
  const chuva = idx.map(i => (i < 6 ? 50 : 0));                  // 50 mm/h entre 0h e 5h, seco depois
  const ctx = carregar('services/dataService.js', {
    fetch: async () => new Response(JSON.stringify({ hourly: Object.assign({}, RESPOSTA.hourly, { precipitation: chuva, cape: idx.map(() => 0), soil_moisture_0_to_1cm: idx.map(() => 0) }), daily: RESPOSTA.daily }), { status: 200 }),
    AbortSignal,
  });
  const D = ctx.window.DataService; D._agoraRS = () => '2026-12-08T10:00';
  const p = await D.buscarPrevisao(-30, -51);
  assert.strictEqual(D.gerarAlertas({ nome: 'Teste' }, p, null).length, 0);
  assert.strictEqual(D.calcularScore(p, null), 0);
  D._cache = {}; D._agoraRS = () => '2026-12-08T02:00';          // durante a chuva, dispara
  const p2h = await D.buscarPrevisao(-30, -51);
  assert.strictEqual(D.gerarAlertas({ nome: 'Teste' }, p2h, null)[0].nivel, 'Alto');
});

test('Open-Meteo fora do ar: online=false (os cards mostram "—", não zero)', async () => {
  const p = await novoDS(500).buscarPrevisao(-29.68, -51.46);
  assert.strictEqual(p.online, false);
});

/* ── textos de origem dos cards ───────────────────────────────────────── */
const Fmt = carregar('utils/formatters.js').window.Fmt;

test('nomes em maiúsculas da ANA viram nome próprio', () => {
  assert.strictEqual(Fmt.nome('PASSO MONTENEGRO'), 'Passo Montenegro');
  assert.strictEqual(Fmt.nome('RIO CAÍ'), 'Rio Caí');
  assert.strictEqual(Fmt.nome('SÃO FRANCISCO DE PAULA-CAMBARÁ DO SUL'), 'São Francisco de Paula-Cambará do Sul');
  assert.strictEqual(Fmt.nome('MONTENEGRO/NOVA SANTA RITA'), 'Montenegro/Nova Santa Rita');
  assert.strictEqual(Fmt.nome('UHE DONA FRANCISCA'), 'UHE Dona Francisca');
  assert.strictEqual(Fmt.nome(null), '');
  assert.strictEqual(Fmt.esc('<b>"x"&</b>'), '&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;');
});

test('origem da cota: estação, rio, cidade, distância e fonte', () => {
  assert.strictEqual(
    Fmt.origemCota({ estacao: 'PASSO MONTENEGRO', rio: 'RIO CAÍ', municipio: 'MONTENEGRO', dist_km: 3.3, fonte: 'ANA HidroWebService' }),
    'Estação Passo Montenegro · Rio Caí — Montenegro · 3.3 km da sede · ANA');
  // API antiga (sem os campos novos): usa o campo `nome`, sem inventar cidade
  assert.strictEqual(Fmt.origemCota({ nome: 'PASSO MONTENEGRO · RIO CAÍ', dist_km: 3.3 }), 'Estação Passo Montenegro · Rio Caí · 3.3 km da sede · ANA');
  // com leitura ao vivo, mostra o horário dela (pode não ser a linha mais nova da ANA)
  assert.strictEqual(
    Fmt.origemCota({ estacao: 'PASSO SÃO BORJA', rio: 'RIO URUGUAI', municipio: 'SÃO BORJA', dist_km: 2, cota_m: 4.68, medido_em: '2026-12-08 09:45:00.0' }),
    'Estação Passo São Borja · Rio Uruguai — São Borja · 2 km da sede · ANA · leitura 08/12 09:45');
  assert.match(Fmt.origemCota({ estacao: 'X', cota_m: 1, medido_em: '2026-12-08T09:45:00' }), /leitura 08\/12 09:45$/);
  assert.doesNotMatch(Fmt.origemCota({ estacao: 'X', cota_m: null, medido_em: '2026-12-08 10:15:00.0' }), /leitura/, 'sem cota ao vivo não mostra horário');
  assert.strictEqual(Fmt.origemCota({ online: false, cota_m: null }), '');
  assert.strictEqual(Fmt.origemCota(null), '');
});

test('origem da previsão: modelo, hora, sede do município e "sem estação"', () => {
  const p = { online: true, agora: { hora: '2026-12-08T10:00' }, proximas6h: { ate: '2026-12-08T16:00' } };
  assert.strictEqual(Fmt.origemPrevisao(p, { nome: 'Montenegro' }, 'agora'),
    'Previsão Open-Meteo (modelo) p/ 10h · sede de Montenegro · sem estação');
  assert.strictEqual(Fmt.origemPrevisao(p, { nome: 'Montenegro' }, '6h'),
    'Previsão Open-Meteo (modelo), 10h–16h · sede de Montenegro · sem estação');
  assert.strictEqual(Fmt.origemPrevisao({ online: false }, { nome: 'Montenegro' }, 'agora'),
    'Open-Meteo indisponível no momento');
});

/* ── mesma correção no score calculado pela API (/api/municipio/:ibge/dados) ── */
test('API: o score usa a hora atual da previsão, não a 0h do dia', () => {
  const dbPath = path.join(__dirname, '..', 'db.js');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async () => ({ rows: [] }) } };
  const { _calcScore } = require('../routes/municipio');
  const previsao = { hourly: { time: TIMES, precipitation: idx.map(i => (i < 6 ? 120 : 0)),
                               soil_moisture_0_to_1cm: idx.map(() => 0), cape: idx.map(() => 0) } };
  assert.strictEqual(_calcScore(previsao, null, '2026-12-08T10:00'), 0, 'às 10h a chuva da madrugada não conta');
  assert.strictEqual(_calcScore(previsao, null, '2026-12-08T00:00'), 0.6, '0h: 120 mm/h (0,35) + 6 h saturadas (0,25)');
});

/* ── gráfico de chuva diária (30 dias) ────────────────────────────────── */
const CD = carregar('components/chuvaDiaria.js', { Fmt }).window.ChuvaDiaria;
const somaDia = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DADOS = (() => {
  const mm = { '2026-11-20': 6.8, '2026-12-01': 2.6, '2026-12-06': 34.8, '2026-12-07': 7.4, '2026-12-08': 3 };
  const dias = [];
  for (let i = 29; i >= 0; i--) {
    const data = somaDia('2026-12-08', -i);
    dias.push(data === '2026-11-15' ? { data, mm: null, leituras: 0 } : { data, mm: mm[data] || 0, leituras: 96 });
  }
  return {
    estacao: { codigo: '2951080', nome: 'PASSO MONTENEGRO', municipio: 'MONTENEGRO', operadora: 'SGB-CPRM', dist_km: 3.3 },
    dias, total_30d_mm: 54.6, hoje: '2026-12-08', ultima_leitura: '2026-12-08 09:45',
    mes: { ref: '2026-12', inicio: '2026-12-01', fim: '2026-12-08', acumulado_mm: 47.8, dias_com_dado: 8, dias_sem_dado: 0 },
    fonte: 'ANA HidroWebService — telemetria (chuva adotada)', convencao: 'dia civil',
  };
})();

test('gráfico: 30 barras, acumulado do mês, estação e cidade', () => {
  const h = CD.html(DADOS);
  assert.strictEqual((h.match(/class="cd-dia[ "]/g) || []).length, 30);
  assert.match(h, /Acumulado dez\/2026/);
  assert.match(h, /01\/12 a 08\/12/);
  assert.match(h, /47\.8<span[^>]*> mm/);
  assert.match(h, /Passo Montenegro/);
  assert.match(h, /SGB-CPRM/);
  assert.match(h, /— Montenegro/);
  assert.match(h, /3\.3 km da sede/);
  assert.match(h, /ANA/);
  assert.match(h, /cd-rolagem/, 'área com rolagem horizontal');
});

test('gráfico: altura proporcional ao maior dia; dia sem dado não vira barra zero', () => {
  const h = CD.html(DADOS);
  assert.match(h, /title="06\/12\/2026: 34\.8 mm[^"]*"[^]*?height:100%/, 'o maior dia ocupa a altura toda');
  const sd = h.match(/<div class="cd-dia[^"]*cd-sd[^"]*"[^>]*title="([^"]*)"/);
  assert.ok(sd, 'o dia sem leitura tem marcação própria');
  assert.match(sd[1], /15\/11\/2026: sem dado/);
  assert.strictEqual((h.match(/cd-sd[ "]/g) || []).length, 1);
  assert.strictEqual((h.match(/cd-atual/g) || []).length, 8, 'os 8 dias de dezembro ficam destacados');
  assert.match(h, /cd-hoje/);
  assert.match(h, /parcial/);
});

test('gráfico: mês com dia sem dado avisa no acumulado', () => {
  const d = JSON.parse(JSON.stringify(DADOS)); d.mes.dias_sem_dado = 2;
  assert.match(CD.html(d), /2 dias sem dado/);
});

test('gráfico: sem estação ou fonte fora do ar → mensagem, nunca barras vazias', () => {
  const semEst = CD.html({ estacao: null, dias: [], mes: null, aviso: 'Nenhuma estação com chuva medida.' });
  assert.match(semEst, /Nenhuma estação com chuva medida\./);
  assert.doesNotMatch(semEst, /cd-dia/);
  assert.match(CD.html(null), /indisponível/);
  assert.doesNotMatch(CD.html(null), /cd-dia/);
});

test('gráfico: 30 dias sem chuva não divide por zero', () => {
  const d = JSON.parse(JSON.stringify(DADOS));
  d.dias.forEach(x => { x.mm = 0; }); d.mes.acumulado_mm = 0; d.total_30d_mm = 0;
  const h = CD.html(d);
  assert.doesNotMatch(h, /NaN|Infinity/);
  assert.match(h, /0<span[^>]*> mm/);
});

test('gráfico: avisa quando a estação é a mesma do card Rio / Cota', () => {
  const d = JSON.parse(JSON.stringify(DADOS));
  assert.doesNotMatch(CD.html(d), /mesma do card Rio \/ Cota/);
  d.estacao.mesma_da_cota = true;
  assert.match(CD.html(d), /3\.3 km da sede · mesma do card Rio \/ Cota/);
});

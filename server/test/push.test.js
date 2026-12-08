/**
 * Avisos no celular (node --test). Sem rede, sem banco e sem serviço de push:
 * web-push, fetch e db são simulados.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.ANA_SYNC_TOKEN = 'chave-robo';
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon';

// ── web-push simulado ──
const enviados = [];
let falhaPara = {};                                        // endpoint -> statusCode
const wpPath = require.resolve('web-push');
require.cache[wpPath] = { id: wpPath, filename: wpPath, loaded: true, exports: {
  generateVAPIDKeys: () => ({ publicKey: 'PUB', privateKey: 'PRIV' }),
  sendNotification: async (sub, corpo) => {
    if (falhaPara[sub.endpoint]) { const e = new Error('x'); e.statusCode = falhaPara[sub.endpoint]; throw e; }
    enviados.push({ endpoint: sub.endpoint, ...JSON.parse(corpo) });
  },
} };

// ── banco simulado (só o que as rotas usam) ──
const B = { config: [], insc: [], envios: [], cotas: [] };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async (sql, p = []) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (s.startsWith('SELECT chave, valor FROM sga_privado.push_config')) return { rows: B.config };
  if (s.startsWith('INSERT INTO sga_privado.push_config')) {
    if (!B.config.length) B.config.push({ chave: 'vapid_publica', valor: p[0] }, { chave: 'vapid_privada', valor: p[1] });
    return { rows: [] };
  }
  if (s.startsWith('SELECT nome FROM municipios')) return { rows: p[0] === 4304606 ? [{ nome: 'Canoas' }] : p[0] === 4312401 ? [{ nome: 'Montenegro' }] : [] };
  if (s.startsWith('INSERT INTO sga_privado.push_inscricoes')) {
    B.insc = B.insc.filter(x => x.endpoint !== p[0]);
    B.insc.push({ endpoint: p[0], p256dh: p[1], auth: p[2], cod_ibge: p[3], municipio_nome: p[4], publico: p[5] });
    return { rows: [] };
  }
  if (s.startsWith('DELETE FROM sga_privado.push_inscricoes')) { B.insc = B.insc.filter(x => x.endpoint !== p[0]); return { rows: [] }; }
  if (s.startsWith('UPDATE sga_privado.push_inscricoes')) return { rows: [] };
  if (s.startsWith('SELECT cod_ibge, max(municipio_nome)')) {
    const m = new Map(); B.insc.forEach(x => m.set(x.cod_ibge, { cod_ibge: x.cod_ibge, nome: x.municipio_nome, aparelhos: 1 }));
    return { rows: [...m.values()] };
  }
  if (s.startsWith('SELECT DISTINCT ON (m.cod_ibge)')) return { rows: B.cotas.filter(c => p[0].includes(c.cod_ibge)) };
  if (s.startsWith('SELECT 1 FROM public.push_envios')) return { rows: B.envios.filter(e => e.chave === p[0] && e.cod === p[1]) };
  if (s.startsWith('INSERT INTO public.push_envios')) {
    if (B.envios.some(e => e.chave === p[0] && e.cod === p[1])) return { rows: [] };
    B.envios.push({ id: B.envios.length + 1, chave: p[0], cod: p[1], titulo: p[5] }); return { rows: [{ id: B.envios.length }] };
  }
  if (s.startsWith('SELECT endpoint, p256dh, auth FROM sga_privado.push_inscricoes')) return { rows: B.insc.filter(x => x.cod_ibge === p[0]) };
  if (s.startsWith('UPDATE public.push_envios')) { Object.assign(B.envios.find(e => e.id === p[0]), { dest: p[1], ok: p[2], falhas: p[3] }); return { rows: [] }; }
  return { rows: [{}] };
} } };

// ── INMET e Supabase Auth simulados ──
let avisosInmet = [];
global.fetch = async (url) => {
  url = String(url);
  if (url.includes('inmet.gov.br')) return new Response(JSON.stringify({ hoje: avisosInmet, futuro: [] }), { status: 200 });
  if (url.endsWith('/auth/v1/user')) return new Response('{}', { status: 401 });
  throw new Error('rede não esperada: ' + url);
};

const express = require('express');
const app = express(); app.use(express.json());
app.use('/api/push', require('../routes/push'));
const { alertasInmet } = require('../pushAvaliar');
const inmet = require('../routes/inmet');
let server, porta;
test.before(() => new Promise(ok => { server = app.listen(0, () => { porta = server.address().port; ok(); }); }));
test.after(() => server.close());
function chamar(metodo, rota, corpo) {
  return new Promise((ok, erro) => {
    const d = corpo ? JSON.stringify(corpo) : null;
    const r = http.request({ host: '127.0.0.1', port: porta, path: rota, method: metodo,
      headers: d ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) } : {} },
      x => { let b = ''; x.on('data', c => b += c); x.on('end', () => ok({ status: x.statusCode, corpo: JSON.parse(b) })); });
    r.on('error', erro); if (d) r.write(d); r.end();
  });
}
const sub = (n) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/aparelho-' + n, keys: { p256dh: 'k' + n, auth: 'a' + n } });
const AVISO = { id_aviso: 28832, id_sequencia: 1, severidade: 'Perigo', descricao: 'Tempestade', encerrado: false,
  inicio: '2099-01-01 00:00', fim: '2099-01-01 23:59', geocodes: '4304606,3550308', estados: 'Rio Grande do Sul,São Paulo' };

test('chave pública é gerada uma vez e reaproveitada', async () => {
  assert.strictEqual((await chamar('GET', '/api/push/chave-publica')).corpo.chave, 'PUB');
  assert.strictEqual(B.config.length, 2);
});

test('inscrição: recusa endereço fora dos serviços de push e município inexistente', async () => {
  const mal = { endpoint: 'https://servidor-interno.exemplo/qualquer', keys: { p256dh: 'k', auth: 'a' } };
  assert.strictEqual((await chamar('POST', '/api/push/inscrever', { inscricao: mal, cod_ibge: 4304606 })).status, 400);
  assert.strictEqual((await chamar('POST', '/api/push/inscrever', { inscricao: sub(0), cod_ibge: 9999999 })).status, 400);
  assert.strictEqual((await chamar('POST', '/api/push/inscrever', { inscricao: sub(0) })).status, 400);
  assert.strictEqual(B.insc.length, 0);
});

test('inscrição válida grava o município e envia a confirmação', async () => {
  enviados.length = 0;
  const r = await chamar('POST', '/api/push/inscrever', { inscricao: sub(1), cod_ibge: 4304606, lat: -29.9, lng: -51.1 });
  assert.deepStrictEqual(r.corpo, { ok: true, municipio: 'Canoas', publico: 'cidadao', confirmacao: 'ok' });
  assert.deepStrictEqual(Object.keys(B.insc[0]).sort(), ['auth', 'cod_ibge', 'endpoint', 'municipio_nome', 'p256dh', 'publico'],
    'nenhuma coordenada é guardada');
  assert.strictEqual(enviados[0].titulo, 'Avisos ativados — Canoas');
  await chamar('POST', '/api/push/inscrever', { inscricao: sub(2), cod_ibge: 4312401 });   // Montenegro
});

test('avaliar exige a chave do robô', async () => {
  assert.strictEqual((await chamar('POST', '/api/push/avaliar')).status, 403);
  assert.strictEqual((await chamar('POST', '/api/push/avaliar?chave=errada')).status, 403);
});

test('aviso do INMET: vai só ao município citado, uma única vez', async () => {
  avisosInmet = [AVISO]; inmet._limparCache(); enviados.length = 0;
  const sim = (await chamar('POST', '/api/push/avaliar?chave=chave-robo&simular=1')).corpo;
  assert.strictEqual(sim.novos, 1); assert.strictEqual(enviados.length, 0, 'simulação não envia');
  const r1 = (await chamar('POST', '/api/push/avaliar?chave=chave-robo')).corpo;
  assert.strictEqual(r1.novos, 1); assert.strictEqual(r1.entregues, 1);
  assert.strictEqual(enviados.length, 1);
  assert.strictEqual(enviados[0].endpoint, sub(1).endpoint, 'Montenegro não está no aviso');
  assert.strictEqual(enviados[0].titulo, 'INMET — Perigo: Tempestade');
  assert.match(enviados[0].corpo, /Canoas · de 01\/01 00:00 até 01\/01 23:59\. Fonte: INMET\./);
  assert.strictEqual(enviados[0].nivel, 'laranja');
  const r2 = (await chamar('POST', '/api/push/avaliar?chave=chave-robo')).corpo;
  assert.strictEqual(r2.novos, 0); assert.strictEqual(enviados.length, 1, 'não repete o mesmo aviso');
});

test('aviso vencido ou encerrado não é enviado', () => {
  const mun = [{ cod_ibge: 4304606, nome: 'Canoas' }];
  const agora = new Date('2026-12-07T23:00:00-03:00');
  assert.strictEqual(alertasInmet([{ ...AVISO, fim: '2026-12-07 22:00' }], mun, agora).length, 0);
  assert.strictEqual(alertasInmet([{ ...AVISO, encerrado: true }], mun, agora).length, 0);
  assert.strictEqual(alertasInmet([{ ...AVISO, fim: '2026-12-08 23:59' }], mun, agora).length, 1);
});

test('cota em limiar oficial: avisa com o nível certo; sem leitura recente ou sem limiar, não avisa', async () => {
  avisosInmet = []; inmet._limparCache(); enviados.length = 0;
  B.cotas = [
    { cod_ibge: 4312401, codigo: '87270000', nome: 'PASSO MONTENEGRO', rio_nome: 'RIO CAÍ', ultima_cota_cm: 455,
      medido: '2026-12-07 18:30', recente: true, cota_atencao_cm: 300, cota_alerta_cm: 400, cota_inundacao_cm: 600 },
    { cod_ibge: 4304606, codigo: '1', nome: 'X', rio_nome: 'RIO Y', ultima_cota_cm: 900, medido: '2026-12-01 10:00', recente: false,
      cota_atencao_cm: 100, cota_alerta_cm: 200, cota_inundacao_cm: 300 },
  ];
  const r = (await chamar('POST', '/api/push/avaliar?chave=chave-robo')).corpo;
  assert.strictEqual(r.novos, 1);
  assert.strictEqual(enviados[0].endpoint, sub(2).endpoint);
  assert.strictEqual(enviados[0].titulo, 'RIO CAÍ em cota de ALERTA');
  assert.strictEqual(enviados[0].nivel, 'laranja');
  assert.match(enviados[0].corpo, /4,55 m \(limiar 4,00 m\), medido 07\/12 18:30\. Fontes: ANA \(leitura\) e SGB\/SACE \(limiar\)\./);
  B.cotas[0].cota_atencao_cm = B.cotas[0].cota_alerta_cm = B.cotas[0].cota_inundacao_cm = null;   // régua sem limiar oficial
  B.envios.length = 0; enviados.length = 0;
  assert.strictEqual((await chamar('POST', '/api/push/avaliar?chave=chave-robo')).corpo.novos, 0);
});

test('aparelho que cancelou (410) é removido da lista', async () => {
  avisosInmet = [{ ...AVISO, id_aviso: 30000 }]; inmet._limparCache(); B.cotas = []; enviados.length = 0;
  falhaPara[sub(1).endpoint] = 410;
  const r = (await chamar('POST', '/api/push/avaliar?chave=chave-robo')).corpo;
  falhaPara = {};
  assert.strictEqual(r.falhas, 1);
  assert.strictEqual(B.insc.some(x => x.endpoint === sub(1).endpoint), false);
});

test('cancelar remove a inscrição', async () => {
  assert.strictEqual((await chamar('POST', '/api/push/cancelar', { endpoint: sub(2).endpoint })).corpo.ok, true);
  assert.strictEqual(B.insc.length, 0);
});

test('resumo exige login', async () => {
  assert.strictEqual((await chamar('GET', '/api/push/resumo')).status, 401);
});

/**
 * Consulta de viabilidade (node --test). Sem rede e sem banco.
 * Aqui ficam as regras de cálculo (server/viabilidade.js) e o controle de acesso das rotas;
 * as medidas pelo PostGIS são conferidas no teste de integração com o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const V = require('../viabilidade');

test('número: aceita vírgula ou ponto decimal; vazio é "não informado"; texto estranho é inválido', () => {
  assert.strictEqual(V.numero('60'), 60); assert.strictEqual(V.numero('2,5'), 2.5); assert.strictEqual(V.numero(' 1.75 '), 1.75); assert.strictEqual(V.numero(12), 12);
  assert.strictEqual(V.numero(''), null); assert.strictEqual(V.numero(null), null); assert.strictEqual(V.numero('  '), null);
  for (const ruim of ['1.234,5', 'abc', '-3', '1e3', '12m', Infinity]) assert.ok(Number.isNaN(V.numero(ruim)), String(ruim));
});

test('tipo da via: nome normalizado, só os parâmetros preenchidos e as mesmas faixas da zona', () => {
  assert.strictEqual(V.classeLimpa('  via   coletora '), 'VIA COLETORA'); assert.strictEqual(V.classeLimpa('   '), null); assert.strictEqual(V.classeLimpa(null), null);
  assert.deepStrictEqual(V.conferirVia({ sigla: ' zr1 ', classe: ' via coletora', parametros: { pavimentos_max: '4', taxa_ocupacao_pct: '', estranho: 1 }, base_legal: 'Lei de teste' }), { sigla: 'ZR1', classe: 'VIA COLETORA', parametros: { pavimentos_max: 4 }, base_legal: 'Lei de teste' });
  assert.throws(() => V.conferirVia({ sigla: 'ZR1', parametros: { pavimentos_max: 4 } }), /tipo da via/); assert.throws(() => V.conferirVia({ sigla: 'ZR1', classe: 'x', parametros: { taxa_ocupacao_pct: 120 } }), /Taxa de ocupação/); assert.throws(() => V.conferirVia(null), /tipo de via/);
});

test('número de pavimentos: confere o maior das edificações; sem o dado, não é avaliado; sem edificação, não aparece', () => {
  const item = (existentes, max = 3) => V.avaliarEdificacao({ area: 300, testada: 10 }, existentes, { pavimentos_max: max }).conferencia.find(c => c.chave === 'pavimentos_max');
  const e = (quantidade, pavimentos) => ({ quantidade, pavimentos, projecao: 0, construida: 0 });
  assert.strictEqual(item(e(2, 4)).situacao, 'nao_atende'); assert.strictEqual(item(e(1, 3)).situacao, 'atende'); assert.strictEqual(item(e(1, null)).situacao, 'sem_dado'); assert.strictEqual(item(e(0, null)), undefined);
});

test('regra da zona: só entram os parâmetros preenchidos; fora da faixa é recusado', () => {
  const r = V.conferirRegra({ sigla: ' zr1 ', nome: '  Zona   Residencial 1 ', parametros: { taxa_ocupacao_pct: '60', coef_aproveitamento: '1,5', recuo_frontal_m: '', pavimentos_max: 4, campo_estranho: 9 }, base_legal: 'Lei de teste' });
  assert.deepStrictEqual(r, { sigla: 'ZR1', nome: 'Zona Residencial 1', parametros: { taxa_ocupacao_pct: 60, coef_aproveitamento: 1.5, pavimentos_max: 4 }, base_legal: 'Lei de teste', observacao: null });
  assert.throws(() => V.conferirRegra({ sigla: 'ZR1', parametros: { taxa_ocupacao_pct: 120 } }), /Taxa de ocupação/);
  assert.throws(() => V.conferirRegra({ sigla: 'ZR1', parametros: { pavimentos_max: 2.5 } }), /pavimentos/);
  assert.throws(() => V.conferirRegra({ sigla: 'ZR1', parametros: { altura_max_m: 'alto' } }), /Altura/);
  assert.throws(() => V.conferirRegra({ sigla: '', parametros: {} }), /sigla/);
  assert.throws(() => V.conferirRegra({ sigla: 'X'.repeat(21), parametros: {} }), /sigla/);
  assert.deepStrictEqual(V.conferirRegra({ sigla: 'zc' }).parametros, {});
});

test('CNAE: fica só com os dígitos e só nos tamanhos de divisão, grupo, classe e subclasse', () => {
  assert.strictEqual(V.cnaeLimpo('47.11-3/02'), '4711302'); assert.strictEqual(V.cnaeLimpo('4711-3'), '47113'); assert.strictEqual(V.cnaeLimpo('47'), '47'); assert.strictEqual(V.cnaeLimpo(471), '471'); assert.strictEqual(V.cnaeLimpo('4711'), '4711');
  for (const ruim of ['', '4', '471130', '47113021', 'abc', null]) assert.strictEqual(V.cnaeLimpo(ruim), null, String(ruim));
  assert.strictEqual(V.cnaeFormatado('4711302'), '4711-3/02'); assert.strictEqual(V.cnaeFormatado('47113'), '4711-3'); assert.strictEqual(V.cnaeFormatado('47'), '47');
});

test('tabela de atividades: confere código, situação e repetição', () => {
  const t = V.conferirAtividades([{ cnae: '47', situacao: 'permitido' }, { cnae: '47.11-3/02', descricao: ' Supermercados ', situacao: 'permissivel', condicao: 'estudo de impacto' }]);
  assert.deepStrictEqual(t, [{ cnae: '47', descricao: null, situacao: 'permitido', condicao: null }, { cnae: '4711302', descricao: 'Supermercados', situacao: 'permissivel', condicao: 'estudo de impacto' }]);
  assert.throws(() => V.conferirAtividades([{ cnae: '4', situacao: 'permitido' }]), /linha 1: código CNAE inválido/);
  assert.throws(() => V.conferirAtividades([{ cnae: '47', situacao: 'talvez' }]), /situação inválida/);
  assert.throws(() => V.conferirAtividades([{ cnae: '47', situacao: 'permitido' }, { cnae: '47', situacao: 'proibido' }]), /linha 2: código 47 repetido/);
  assert.throws(() => V.conferirAtividades('x'), /lista/);
  assert.throws(() => V.conferirAtividades(new Array(V.MAX_ATIVIDADES + 1).fill({ cnae: '47', situacao: 'permitido' })), /mais de/);
});

test('atividade: vale a regra do código mais específico; sem regra, a tabela não prevê', () => {
  const tabela = [{ cnae: '47', situacao: 'permitido' }, { cnae: '4711302', situacao: 'proibido' }, { cnae: '471', situacao: 'permissivel' }, { cnae: '56', situacao: 'proibido' }];
  assert.strictEqual(V.regraDaAtividade(tabela, '4711302').situacao, 'proibido');      // a subclasse vence
  assert.strictEqual(V.regraDaAtividade(tabela, '4711301').situacao, 'permissivel');   // o grupo 471 vence a divisão 47
  assert.strictEqual(V.regraDaAtividade(tabela, '4721102').situacao, 'permitido');     // só a divisão
  assert.strictEqual(V.regraDaAtividade(tabela, '5611201').situacao, 'proibido');
  assert.strictEqual(V.regraDaAtividade(tabela, '6201501'), null);
  assert.strictEqual(V.regraDaAtividade([], '4711302'), null);
});

test('edificação: limites pelo que a zona tem cadastrado, e nada mais', () => {
  const p = { taxa_ocupacao_pct: 60, coef_aproveitamento: 1.5, taxa_permeabilidade_pct: 20, lote_minimo_m2: 360, testada_minima_m: 12 };
  const r = V.avaliarEdificacao({ area: 450, testada: 15 }, { projecao: 96, construida: 156 }, p);
  assert.deepStrictEqual(r.limites, { area_max_projecao_m2: 270, area_max_construida_m2: 675, area_permeavel_min_m2: 90 });
  assert.deepStrictEqual(r.saldo, { projecao_m2: 174, construida_m2: 519, ocupacao_atual_pct: 21.33, aproveitamento_atual: 0.347 });
  assert.deepStrictEqual(r.conferencia.map(c => [c.chave, c.situacao]), [['lote_minimo_m2', 'atende'], ['testada_minima_m', 'atende'], ['taxa_ocupacao_pct', 'atende'], ['coef_aproveitamento', 'atende']]);
  assert.deepStrictEqual(r.nao_configurados, ['coef_aproveitamento_basico', 'altura_max_m', 'pavimentos_max', 'recuo_frontal_m', 'recuo_lateral_m', 'recuo_fundos_m']);
  // acima do permitido e lote menor que o mínimo
  const r2 = V.avaliarEdificacao({ area: 300, testada: 10 }, { projecao: 200, construida: 500 }, p);
  assert.deepStrictEqual(r2.conferencia.map(c => c.situacao), ['nao_atende', 'nao_atende', 'nao_atende', 'nao_atende']);
  assert.strictEqual(r2.saldo.projecao_m2, -20); assert.strictEqual(r2.saldo.construida_m2, -50);
  // sem testada conhecida: fica sem avaliação, não vira "atende"
  assert.strictEqual(V.avaliarEdificacao({ area: 450, testada: null }, null, p).conferencia.find(c => c.chave === 'testada_minima_m').situacao, 'sem_dado');
  // zona sem parâmetro nenhum: nada é avaliado
  const r3 = V.avaliarEdificacao({ area: 450, testada: 15 }, { projecao: 96, construida: 156 }, {});
  assert.deepStrictEqual(r3.limites, { area_max_projecao_m2: null, area_max_construida_m2: null, area_permeavel_min_m2: null });
  assert.deepStrictEqual(r3.conferencia, []); assert.strictEqual(r3.nao_configurados.length, V.PARAMETROS.length);
  // sem cadastro de edificações no ambiente: não há saldo
  assert.strictEqual(V.avaliarEdificacao({ area: 450, testada: 15 }, null, p).saldo, null);
});

test('parcelamento: quantos lotes cabem pela área e pela testada mínimas', () => {
  const p = { lote_minimo_m2: 360, testada_minima_m: 12 };
  const r = V.avaliarParcelamento({ area: 1500, testada: 30 }, p, null);
  assert.deepStrictEqual([r.max_por_area, r.max_por_testada, r.max_lotes, r.divisivel], [4, 2, 2, true]);
  assert.strictEqual(V.avaliarParcelamento({ area: 700, testada: 30 }, p, null).divisivel, false);          // 700/360 = 1
  assert.strictEqual(V.avaliarParcelamento({ area: 720, testada: 24 }, p, null).max_lotes, 2);              // no limite exato
  const pr = V.avaliarParcelamento({ area: 1500, testada: 30 }, p, 3).pretendido;
  assert.deepStrictEqual(pr, { lotes: 3, area_media_m2: 500, testada_media_m: 10, atende_area: true, atende_testada: false, situacao: 'nao_atende' });
  assert.strictEqual(V.avaliarParcelamento({ area: 1500, testada: 30 }, p, 2).pretendido.situacao, 'atende');
  // testada desconhecida: a área decide o máximo, mas o pedido fica sem dado
  const s = V.avaliarParcelamento({ area: 1500, testada: null }, p, 2);
  assert.deepStrictEqual([s.max_por_testada, s.max_lotes, s.testada_desconhecida, s.pretendido.situacao], [null, 4, true, 'sem_dado']);
  // só área mínima cadastrada
  assert.strictEqual(V.avaliarParcelamento({ area: 1500, testada: null }, { lote_minimo_m2: 360 }, 4).pretendido.situacao, 'atende');
  assert.strictEqual(V.avaliarParcelamento({ area: 1500, testada: 30 }, {}, 2).avaliavel, false);
  assert.throws(() => V.avaliarParcelamento({ area: 1500, testada: 30 }, p, 1), /pretendido inválido/);
  assert.throws(() => V.avaliarParcelamento({ area: 1500, testada: 30 }, p, 2.5), /pretendido inválido/);
});

/* ── rotas: acesso e ambiente sem as tabelas ───────────────────────────── */
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const consultas = []; let temTabelas = true;
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: [] };   // projeto do município (F006): consulta fixa pelo código IBGE, sem projeto
  consultas.push({ sql: s, params });
  if (/cad_zona/.test(s) && !temTabelas) { const e = new Error('relation "cad_zonas" does not exist'); e.code = '42P01'; throw e; }
  if (/^DELETE FROM cad_zona_regras/.test(s)) return { rows: params[1] === 'ZR1' ? [{ id: 1 }] : [] };
  if (/^DELETE FROM cad_zona_atividades/.test(s)) return { rows: [], rowCount: 0 };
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
const app = express(); app.use(express.json()); app.use('/api/cadastro', require('../routes/viabilidade'));
let server, raiz;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo, ibge) {
  const r = await fetchReal(raiz + (ibge || '4307906') + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j };
}

test('rotas: sem login, 401; alterar regra ou atividades só o administrador', async () => {
  for (const c of ['/zoneamento/regras', '/zoneamento/atividades?sigla=ZR1', '/viabilidade/lote/5', '/viabilidade/ponto?lat=-29.2&lon=-51.3']) assert.strictEqual((await chamar('GET', c)).status, 401, c);
  consultas.length = 0;
  assert.strictEqual((await chamar('PUT', '/zoneamento/regra', 'tok-comum', { sigla: 'ZR1', parametros: {} })).status, 403);
  assert.strictEqual((await chamar('DELETE', '/zoneamento/regra?sigla=ZR1', 'tok-comum')).status, 403);
  assert.strictEqual((await chamar('PUT', '/zoneamento/atividades', 'tok-comum', { sigla: 'ZR1', atividades: [] })).status, 403);
  assert.strictEqual(consultas.length, 0, 'nada chega ao banco sem o perfil');
});

test('rotas: administrador grava a regra conferida; entrada ruim é recusada antes do banco', async () => {
  consultas.length = 0;
  const r = await chamar('PUT', '/zoneamento/regra', 'tok-admin', { sigla: 'zr1', nome: 'Residencial', parametros: { taxa_ocupacao_pct: '60', coef_aproveitamento: '1,5' } });
  assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.corpo, { ok: true, sigla: 'ZR1', parametros: { taxa_ocupacao_pct: 60, coef_aproveitamento: 1.5 } });
  const ins = consultas.find(c => /^INSERT INTO cad_zona_regras/.test(c.sql));
  assert.deepStrictEqual(ins.params, [4307906, 'ZR1', 'Residencial', '{"taxa_ocupacao_pct":60,"coef_aproveitamento":1.5}', null, null, 'jean@jm.eng']);
  consultas.length = 0;
  assert.strictEqual((await chamar('PUT', '/zoneamento/regra', 'tok-admin', { sigla: 'ZR1', parametros: { taxa_ocupacao_pct: 150 } })).status, 400);
  assert.strictEqual((await chamar('PUT', '/zoneamento/atividades', 'tok-admin', { sigla: 'ZR1', atividades: [{ cnae: '4', situacao: 'permitido' }] })).status, 400);
  assert.strictEqual((await chamar('GET', '/zoneamento/atividades', 'tok-comum')).status, 400);
  assert.strictEqual((await chamar('GET', '/viabilidade/lote/abc', 'tok-comum')).status, 400);
  assert.strictEqual((await chamar('GET', '/viabilidade/ponto?lat=95&lon=-51', 'tok-comum')).status, 400);
  assert.strictEqual((await chamar('GET', '/zoneamento/regras', 'tok-comum', null, '43')).status, 400);
  assert.strictEqual(consultas.length, 0);
  const a = await chamar('PUT', '/zoneamento/atividades', 'tok-admin', { sigla: 'zr1', atividades: [{ cnae: '47.11-3/02', situacao: 'permitido' }] });
  assert.deepStrictEqual([a.status, a.corpo], [200, { ok: true, sigla: 'ZR1', atividades: 1 }]);
  assert.deepStrictEqual(consultas.map(c => c.sql.split(' ').slice(0, 3).join(' ')), ['BEGIN', 'DELETE FROM cad_zona_atividades', 'INSERT INTO cad_zona_atividades', 'COMMIT']);
  assert.strictEqual((await chamar('DELETE', '/zoneamento/regra?sigla=ZR1', 'tok-admin')).status, 200);
  assert.strictEqual((await chamar('DELETE', '/zoneamento/regra?sigla=ZX9', 'tok-admin')).status, 404);
  assert.strictEqual((await chamar('GET', '/viabilidade/lote/5', 'tok-comum')).status, 404);        // lote que não existe
  assert.strictEqual((await chamar('GET', '/viabilidade/ponto?lat=-29.2&lon=-51.3', 'tok-comum')).status, 404);
});

test('rotas: ambiente sem as tabelas de zoneamento responde 503 com habilitado:false', async () => {
  temTabelas = false;
  try {
    for (const [m, c, t, b] of [['GET', '/zoneamento/regras', 'tok-comum'], ['GET', '/zoneamento/atividades?sigla=ZR1', 'tok-comum'], ['PUT', '/zoneamento/regra', 'tok-admin', { sigla: 'ZR1', parametros: {} }]]) {
      const r = await chamar(m, c, t, b); assert.strictEqual(r.status, 503, c); assert.strictEqual(r.corpo.habilitado, false);
    }
  } finally { temTabelas = true; }
});

/**
 * Blocos vetoriais (MVT/PBF) das camadas do monitoramento — F005 (node --test). Sem banco e sem rede: o banco (db) é
 * simulado. O conteúdo dos blocos gerados pelo PostGIS é conferido no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');

const estado = { consultas: [], probe: 53, mvt: Buffer.alloc(0), linha: null, erro: null };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    estado.consultas.push({ sql: s, params });
    if (/'teste', 4096/.test(s)) return { rows: [{ n: estado.probe }] };
    if (estado.erro) throw estado.erro;
    if (/AS mvt FROM/.test(s)) return { rows: [{ mvt: estado.mvt }] };
    return { rows: estado.linha ? [estado.linha] : [] };
  },
} };

const TV = require('../tilesVetoriais');
const TM = require('../tilesMonitoramento');
const express = require('express');
const app = express().use('/api/monitoramento', require('../routes/monitoramentoTiles'));
let srv, base;
test.before(() => new Promise(ok => { srv = http.createServer(app).listen(0, '127.0.0.1', () => { base = 'http://127.0.0.1:' + srv.address().port + '/api/monitoramento'; ok(); }); }));
test.after(() => new Promise(ok => srv.close(ok)));
const pedir = (c, cab) => new Promise((ok, erro) => http.get(base + c, { headers: cab || {} }, r => { const p = []; r.on('data', d => p.push(d)); r.on('end', () => ok({ status: r.statusCode, cab: r.headers, corpo: Buffer.concat(p) })); }).on('error', erro));
const limpar = () => { estado.consultas.length = 0; estado.erro = null; estado.linha = null; estado.mvt = Buffer.alloc(0); estado.probe = 53; TV._reiniciar(); };

test('monitoramento: a grade do bloco e a identificação da mancha são conferidas antes de chegar ao banco', () => {
  assert.deepStrictEqual(TM.conferirBloco({ z: '9', x: '180', y: '300' }), { z: 9, x: 180, y: 300 });
  for (const p of [{ z: '23', x: '0', y: '0' }, { z: '3', x: '8', y: '0' }, { z: '3', x: '0', y: '-1' }, { z: 'a', x: '0', y: '0' }, { z: '3', x: '1.5', y: '0' }, { z: '', x: '0', y: '0' }])
    assert.throws(() => TM.conferirBloco(p), e => e.status === 400, JSON.stringify(p));
  assert.deepStrictEqual(TM.identificar('mancha', { estacao: '87270000', cota: '600' }), ['87270000', 600]);
  assert.deepStrictEqual(TM.identificar('simulada', { regiao: 'CANOAS_REGIAO', dh: '3' }), ['CANOAS_REGIAO', 3]);
  assert.deepStrictEqual(TM.identificar('escoamento', {}), []);
  for (const p of [{ estacao: "8727'0000", cota: '1' }, { estacao: '', cota: '1' }, { estacao: '1', cota: '' }, { estacao: '1', cota: '6000' }, { estacao: '1', cota: '1.5' }, { estacao: '1; drop', cota: '1' }, { estacao: 'x'.repeat(21), cota: '1' }])
    assert.throws(() => TM.identificar('mancha', p), e => e.status === 400, JSON.stringify(p));
  for (const p of [{ regiao: 'CANOAS REGIAO', dh: '1' }, { regiao: 'A', dh: '-1' }, { regiao: 'A', dh: '101' }, { regiao: 'A', dh: 'x' }, { regiao: '', dh: '1' }])
    assert.throws(() => TM.identificar('simulada', p), e => e.status === 400, JSON.stringify(p));
});

test('monitoramento: a consulta de cada camada lê só a tabela dela, com os valores como parâmetros', () => {
  const tabelas = { escoamento: 'public.hidrografia_trechos', bacias: 'public.bacias_rs', mancha: 'public.manchas_inundacao', simulada: 'public.manchas_simuladas' };
  for (const [camada, tabela] of Object.entries(tabelas)) {
    const s = TM.sql(camada).replace(/\s+/g, ' ');
    assert.ok(s.includes(tabela), camada);
    assert.strictEqual((s.match(/public\.\w+/g) || []).filter(t => t !== tabela).length, 0, camada + ' não lê outra tabela');
    assert.match(s, new RegExp("ST_AsMVT\\(q\\.\\*, '" + camada + "', 4096, 'geom', 'id'\\)"));
    assert.match(s, /ST_AsMVTGeom\(.*3857.*4096, 64, true\)/);
    assert.doesNotMatch(s, /\b(insert|update|delete|drop|alter|truncate|grant)\b/i);
  }
  assert.match(TM.sql('escoamento'), /nustrahler >= 2/);                              // o nível 1 nunca é pedido pelo painel
  assert.match(TM.sql('mancha').replace(/\s+/g, ' '), /cod_estacao = \$6 AND t\.cota_cm = \$7/);
  assert.match(TM.sql('simulada').replace(/\s+/g, ' '), /ST_Union\(u\.geom\).*regiao = \$6 AND u\.dh_m = \$7/);
  assert.match(TM.sql('bacias').replace(/\s+/g, ' '), /row_number\(\) OVER \(\) AS ordem FROM public\.bacias_rs b OFFSET 0/);
  assert.throws(() => TM.sql('lotes'), e => e.status === 400);
  const v = TM.valores(1, 0, 1, ['87270000', 600]), L = TV.LIMITE;
  assert.deepStrictEqual(v.slice(0, 4), [-L, -L, 0, 0]);
  assert.ok(Math.abs(v[4] - L * 64 / 4096) < 1e-6);
  assert.deepStrictEqual(v.slice(5), ['87270000', 600]);
});

test('monitoramento: os dados da mancha dizem o mesmo que a função mancha_para_cota, sem a geometria', () => {
  assert.deepStrictEqual(TM.dadosMancha({ cmin: null, cmax: null }, 300), { disponivel: false, motivo: 'estação sem manchas mapeadas' });
  assert.deepStrictEqual(TM.dadosMancha({ cmin: 250, cmax: 1000, id: null }, 100), { disponivel: false, motivo: 'cota 100 cm abaixo da menor mancha mapeada (250 cm)', faixa_mapeada_cm: [250, 1000] });
  const l = { cmin: 250, cmax: 1000, id: '8', municipio: 'MONTENEGRO', cod_estacao: '87270000', cota_cm: 600, fonte: 'SGB', area_km2: 15.36, o: -51.4, s_: -29.7, l: -51.3, n: -29.6 };
  assert.deepStrictEqual(TM.dadosMancha(l, 620), { disponivel: true, municipio: 'MONTENEGRO', cod_estacao: '87270000', cota_solicitada_cm: 620, cota_mancha_cm: 600,
    acima_da_faixa_mapeada: false, faixa_mapeada_cm: [250, 1000], fonte: 'SGB', area_km2: 15.36, caixa: [-51.4, -29.7, -51.3, -29.6] });
  assert.strictEqual(TM.dadosMancha({ ...l, cota_cm: 1000 }, 1200).acima_da_faixa_mapeada, true);
  assert.deepStrictEqual(TM.dadosSimulada({ n: 0 }), { disponivel: false, motivo: 'região/profundidade sem simulação' });
  assert.deepStrictEqual(TM.dadosSimulada({ n: 1, regiao: 'CANOAS_REGIAO', dh_m: 3, fonte: 'F', area_km2: 304.9, o: 1, s_: 2, l: 3, n_: 4 }),
    { disponivel: true, simulacao: true, regiao: 'CANOAS_REGIAO', dh_m: 3, fonte: 'F', aviso: TM.AVISO_SIMULADA, area_km2: 304.9, caixa: [1, 2, 3, 4] });
});

test('monitoramento: as rotas dos blocos respondem sem login, com o tipo e o cache certos, e comprimem a pedido', async () => {
  limpar(); estado.mvt = Buffer.alloc(2000, 7);
  let r = await pedir('/tiles/mancha/87270000/600/13/2926/4819.pbf');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.cab['content-type'], 'application/vnd.mapbox-vector-tile');
  assert.strictEqual(r.cab['cache-control'], 'public, max-age=3600');
  assert.ok(r.corpo.equals(estado.mvt));
  const c = estado.consultas.find(q => /AS mvt FROM/.test(q.sql));
  assert.deepStrictEqual(c.params.slice(5), ['87270000', 600]);
  assert.deepStrictEqual(c.params.slice(0, 4), TV.envelope(13, 2926, 4819));
  r = await pedir('/tiles/escoamento/8/90/150.pbf', { 'Accept-Encoding': 'gzip' });
  assert.strictEqual(r.cab['content-encoding'], 'gzip');
  assert.ok(zlib.gunzipSync(r.corpo).equals(estado.mvt));
  estado.mvt = Buffer.alloc(0);
  for (const c of ['/tiles/bacias/6/22/37.pbf', '/tiles/simulada/CANOAS_REGIAO/3/11/732/1204.pbf']) assert.strictEqual((await pedir(c)).status, 204, c);
});

test('monitoramento: pedido inválido é recusado sem consultar o banco; falha do banco não vaza o erro', async () => {
  limpar();
  for (const c of ['/tiles/escoamento/23/0/0.pbf', '/tiles/bacias/3/8/0.pbf', "/tiles/mancha/8727'0000/600/5/1/1.pbf", '/tiles/mancha/87270000/abc/5/1/1.pbf', '/tiles/simulada/CANOAS_REGIAO/999/5/1/1.pbf', '/mancha?estacao=87270000', '/simulada?regiao=A&dh=x']) {
    const r = await pedir(c);
    assert.strictEqual(r.status, 400, c);
    assert.ok(JSON.parse(r.corpo).erro);
  }
  assert.strictEqual(estado.consultas.length, 0);
  assert.strictEqual((await pedir('/tiles/lotes/5/1/1.pbf')).status, 404);
  estado.erro = new Error('relation "public.manchas_inundacao" does not exist, senha=segredo');
  for (const c of ['/tiles/mancha/87270000/600/13/2926/4819.pbf', '/mancha?estacao=87270000&cota=600', '/simulada?regiao=A&dh=1']) {
    const r = await pedir(c);
    assert.strictEqual(r.status, 500, c);
    assert.doesNotMatch(r.corpo.toString(), /segredo|relation|manchas_inundacao/);
  }
  limpar(); estado.probe = 0;                                          // PostGIS sem suporte a MVT
  assert.strictEqual((await pedir('/tiles/bacias/6/22/37.pbf')).status, 503);
});

test('monitoramento: as rotas de dados devolvem o que o banco diz, com a caixa', async () => {
  limpar();
  estado.linha = { cmin: 250, cmax: 1000, id: '8', municipio: 'MONTENEGRO', cod_estacao: '87270000', cota_cm: 600, fonte: 'SGB', area_km2: 15.36, o: -51.4, s_: -29.7, l: -51.3, n: -29.6 };
  let r = await pedir('/mancha?estacao=87270000&cota=620');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.cab['cache-control'], 'public, max-age=300');
  const j = JSON.parse(r.corpo);
  assert.deepStrictEqual([j.disponivel, j.cota_solicitada_cm, j.cota_mancha_cm, j.caixa.length, 'geometry' in j], [true, 620, 600, 4, false]);
  assert.deepStrictEqual(estado.consultas[0].params, ['87270000', 620]);
  estado.linha = { n: 0 };
  r = await pedir('/simulada?regiao=CANOAS_REGIAO&dh=9');
  assert.deepStrictEqual(JSON.parse(r.corpo), { disponivel: false, motivo: 'região/profundidade sem simulação' });
});

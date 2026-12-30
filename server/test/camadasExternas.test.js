const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const B = require('../buscaExterna');
const C = require('../camadasExternas');

const recusa = (f, re) => assert.throws(f, e => e.status === 400 && re.test(e.message));
const P = u => Object.fromEntries(new URL(u).searchParams);
const wms = (o = {}) => Object.assign({ nome: 'Geologia', tipo: 'wms', url: 'https://mapas.exemplo.gov.br/geoserver/wms', camadas: 'geo:litologia' }, o);

test('camadas externas: só endereço https da internet pública é aceito', () => {
  for (const ip of ['8.8.8.8', '200.160.2.3', '2001:12ff::10', '172.32.0.1', '100.128.0.1']) assert.strictEqual(B.ipPublico(ip), true, ip);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '192.0.2.1', '198.18.0.1', '198.51.100.7', '203.0.113.9', '192.0.0.8', '192.88.99.1',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '2002:0a00:0001::1', '2001:db8::1', '2001:0:1::1', '64:ff9b::a00:1', 'nada', '']) assert.strictEqual(B.ipPublico(ip), false, ip);
  assert.strictEqual(B.conferir('https://mapas.exemplo.gov.br:8443/wms?map=/a.map').hostname, 'mapas.exemplo.gov.br');
  assert.strictEqual(B.conferir('https://[2001:12ff::10]/wms').protocol, 'https:'); recusa(() => B.conferir('http://mapas.exemplo.gov.br/wms'), /https/); recusa(() => B.conferir('ftp://a.b/c'), /https/); recusa(() => B.conferir('nada'), /inválido/);
  recusa(() => B.conferir('https://u:s@mapas.exemplo.gov.br/'), /usuário e senha/); recusa(() => B.conferir('https://u@mapas.exemplo.gov.br/'), /usuário e senha/);
  for (const h of ['127.0.0.1', '[::1]', 'localhost', 'x.localhost', 'servidor', '169.254.169.254', '2130706433', '0x7f.1', '[::ffff:7f00:1]']) recusa(() => B.conferir('https://' + h + '/wms'), /rede interna/);
});

test('camadas externas: servidor interno só quando a instalação o declara, com a porta', () => {
  const antes = process.env.SERVIDORES_INTERNOS;
  try {
    process.env.SERVIDORES_INTERNOS = ' GeoServer:8080, 10.0.0.5 ';
    assert.strictEqual(B.conferir('http://geoserver:8080/geoserver/wms').port, '8080'); assert.strictEqual(B.conferir('http://10.0.0.5/wms').hostname, '10.0.0.5'); assert.strictEqual(B.conferir('https://10.0.0.5/wms').protocol, 'https:');
    recusa(() => B.conferir('http://geoserver/wms'), /https/); recusa(() => B.conferir('https://geoserver:5432/'), /rede interna/); recusa(() => B.conferir('http://10.0.0.5:5432/'), /https/); recusa(() => B.conferir('http://10.0.0.6/'), /https/);
    process.env.SERVIDORES_INTERNOS = '10.0.0.5:80'; assert.strictEqual(B.interno(new URL('http://10.0.0.5/')), true); assert.strictEqual(B.interno(new URL('https://10.0.0.5/')), false);
    process.env.SERVIDORES_INTERNOS = '10.0.0.5:443'; assert.strictEqual(B.interno(new URL('https://10.0.0.5/')), true);
    process.env.SERVIDORES_INTERNOS = ''; assert.strictEqual(B.interno(new URL('http://10.0.0.5/')), false);
  } finally { if (antes == null) delete process.env.SERVIDORES_INTERNOS; else process.env.SERVIDORES_INTERNOS = antes; }
});

test('camadas externas: o nome que resolve para a rede interna é recusado na conexão', async () => {
  const dns = require('node:dns'), real = dns.lookup;
  const pede = op => new Promise(ok => B.resolver('mapas.exemplo.gov.br', op, (e, a, f) => ok(e ? e.message : [a, f])));
  try {
    dns.lookup = (n, op, v) => v(null, [{ address: '8.8.8.8', family: 4 }]);
    assert.deepStrictEqual(await pede({}), ['8.8.8.8', 4]); assert.deepStrictEqual((await pede({ all: true }))[0], [{ address: '8.8.8.8', family: 4 }]);
    dns.lookup = (n, op, v) => v(null, [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }]); assert.match(await pede({}), /rede interna/); assert.match(await pede({ all: true }), /rede interna/);
    dns.lookup = (n, op, v) => v(null, []); assert.match(await pede({}), /rede interna/);
    dns.lookup = (n, op, v) => v(new Error('ENOTFOUND')); assert.match(await pede({}), /ENOTFOUND/);
    dns.lookup = (n, op, v) => v(null, [{ address: '127.0.0.1', family: 4 }]); await assert.rejects(B.buscar('https://mapas.exemplo.gov.br/wms'), e => e.status === 400 && /rede interna/.test(e.message));
  } finally { dns.lookup = real; }
});

test('camadas externas: a busca limita tamanho, tempo e redirecionamentos e acerta a codificação', async () => {
  const srv = http.createServer((q, r) => {
    const u = q.url;
    if (u === '/ok') { r.setHeader('Content-Type', 'Text/XML; charset=utf-8'); return r.end('<a>Praça</a>'); }
    if (u === '/latin') return r.end(Buffer.from('Praça', 'latin1'));
    if (u === '/xml') return r.end(Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a>Ã§</a>', 'latin1'));
    if (u === '/estranha') { r.setHeader('Content-Type', 'text/plain; charset=inexistente'); return r.end('Praça'); }
    if (u === '/grande') return r.end(Buffer.alloc(2000, 97));
    if (u === '/justo') return r.end(Buffer.alloc(1000, 97));
    if (u === '/500') { r.statusCode = 500; return r.end('x'); }
    if (u === '/lento') { r.write('a'); return undefined; }
    if (u === '/corta') { r.setHeader('Content-Length', '100'); r.write('a'); return setTimeout(() => q.socket.destroy(), 20); }
    if (u.startsWith('/r')) { const n = +u.slice(2); r.statusCode = 302; r.setHeader('Location', n > 1 ? '/r' + (n - 1) : '/ok'); return r.end(); }
    if (u === '/fora') { r.statusCode = 301; r.setHeader('Location', 'http://127.0.0.1:1/'); return r.end(); }
    return r.end(u);
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const h = 'http://127.0.0.1:' + srv.address().port, antes = process.env.SERVIDORES_INTERNOS;
  try {
    process.env.SERVIDORES_INTERNOS = '127.0.0.1:' + srv.address().port;
    assert.deepStrictEqual(await B.buscar(h + '/ok'), { texto: '<a>Praça</a>', tipo: 'text/xml', status: 200 });
    assert.strictEqual((await B.buscar(h + '/latin')).texto, 'Praça'); assert.match((await B.buscar(h + '/xml')).texto, /<a>Ã§<\/a>/); assert.strictEqual((await B.buscar(h + '/estranha')).texto, 'Praça');
    assert.strictEqual((await B.buscar(h + '/justo', { max: 1000 })).texto.length, 1000);
    await assert.rejects(B.buscar(h + '/grande', { max: 1000 }), e => e.status === 502 && /grande demais/.test(e.message));
    await assert.rejects(B.buscar(h + '/500'), e => e.status === 502 && /erro 500/.test(e.message));
    await assert.rejects(B.buscar(h + '/lento', { prazo: 200 }), e => e.status === 504);
    await assert.rejects(B.buscar(h + '/corta'), e => e.status === 502 && /interrompida/.test(e.message));
    assert.strictEqual((await B.buscar(h + '/r3')).tipo, 'text/xml'); await assert.rejects(B.buscar(h + '/r4'), e => e.status === 502 && /vezes demais/.test(e.message));
    await assert.rejects(B.buscar(h + '/fora'), e => e.status === 502 && /não aceito/.test(e.message));
    process.env.SERVIDORES_INTERNOS += ',127.0.0.1:1'; await assert.rejects(B.buscar('http://127.0.0.1:1/'), e => e.status === 502 && /ECONNREFUSED/.test(e.message));
  } finally { if (antes == null) delete process.env.SERVIDORES_INTERNOS; else process.env.SERVIDORES_INTERNOS = antes; srv.closeAllConnections(); srv.close(); }
});

test('camadas externas: cadastro limpo, com os parâmetros do pedido fora do endereço', () => {
  const c = C.conferirCamada(wms({ nome: '  Geologia   do  RS ', url: 'https://mapas.exemplo.gov.br/cgi?map=/a.map&SERVICE=WMS&Request=GetCapabilities&layers=x#y', camadas: ' a , b,a', cor: '#AABBCC', opacidade: '0,456', ordem: '3', atribuicao: ' SGB ' }));
  assert.deepStrictEqual(c, { nome: 'Geologia do RS', tipo: 'wms', url: 'https://mapas.exemplo.gov.br/cgi?map=%2Fa.map', camadas: 'a,b', versao: '1.3.0', oeste: null, sul: null, leste: null, norte: null, cor: '#aabbcc', opacidade: 0.46, zoom_min: 0, zoom_max: 24, atribuicao: 'SGB', observacao: null, ativo: true, ordem: 3 });
  assert.deepStrictEqual(Object.keys(c).sort(), C.CAMPOS.slice().sort());
  assert.strictEqual(C.conferirCamada(wms({ url: 'https://a.gov.br/wms?service=WMS' })).url, 'https://a.gov.br/wms'); assert.strictEqual(C.conferirCamada(wms({ versao: '1.1.1' })).versao, '1.1.1');
  const w = C.conferirCamada(wms({ tipo: 'wfs', camadas: 'ns:Áreas verdes', ativo: false })); assert.deepStrictEqual([w.versao, w.zoom_min, w.camadas, w.ativo, w.cor, w.opacidade], ['2.0.0', 14, 'ns:Áreas verdes', false, '#1f5fa8', 1]); assert.strictEqual(C.conferirCamada(wms({ tipo: 'wfs', zoom_min: 0 })).zoom_min, 0);
  const x = C.conferirCamada({ nome: 'Blocos', tipo: 'xyz', url: 'https://t.exemplo.gov.br/{z}/{x}/{y}.png', camadas: 'lixo', versao: 'lixo' }); assert.deepStrictEqual([x.camadas, x.versao, x.url], [null, null, 'https://t.exemplo.gov.br/{z}/{x}/{y}.png']);
  assert.deepStrictEqual(C.conferirCamada(wms({ oeste: '-51,5', sul: -30, leste: -51, norte: -29 })).oeste, -51.5);
  recusa(() => C.conferirCamada(null), /dados/); recusa(() => C.conferirCamada(wms({ nome: 'a' })), /nome/); recusa(() => C.conferirCamada(wms({ nome: 'a'.repeat(81) })), /nome/); recusa(() => C.conferirCamada(wms({ tipo: 'google' })), /tipo/);
  recusa(() => C.conferirCamada(wms({ url: '' })), /informe/); recusa(() => C.conferirCamada(wms({ url: 'https://a.gov.br/' + 'a'.repeat(600) })), /longo/); recusa(() => C.conferirCamada(wms({ url: 'https://a.gov.br/<b>' })), /caracteres/); recusa(() => C.conferirCamada(wms({ url: 'https://10.0.0.1/wms' })), /interna/);
  recusa(() => C.conferirCamada({ nome: 'Blocos', tipo: 'xyz', url: 'https://10.0.0.1/{z}/{x}/{y}.png' }), /interna/); recusa(() => C.conferirCamada({ nome: 'Blocos', tipo: 'tms', url: 'https://t.gov.br/a.png' }), /\{z\}/);
  recusa(() => C.conferirCamada(wms({ camadas: '' })), /ao menos uma/); recusa(() => C.conferirCamada(wms({ camadas: 'a,,b' })), /inválido/); recusa(() => C.conferirCamada(wms({ camadas: 'a&b=1' })), /inválido/); recusa(() => C.conferirCamada(wms({ camadas: 'a'.repeat(301) })), /demais/); recusa(() => C.conferirCamada(wms({ versao: '2.0.0' })), /versão/);
  recusa(() => C.conferirCamada(wms({ tipo: 'wfs', camadas: 'a,b' })), /uma camada/); recusa(() => C.conferirCamada(wms({ tipo: 'wfs', camadas: '' })), /escolha a camada/);
  recusa(() => C.conferirCamada(wms({ cor: 'red' })), /cor/); recusa(() => C.conferirCamada(wms({ opacidade: 0.05 })), /opacidade/); recusa(() => C.conferirCamada(wms({ opacidade: 1.1 })), /opacidade/); recusa(() => C.conferirCamada(wms({ opacidade: 'x' })), /opacidade/);
  recusa(() => C.conferirCamada(wms({ zoom_min: 15, zoom_max: 10 })), /maior/); recusa(() => C.conferirCamada(wms({ zoom_min: 1.5 })), /zoom mínimo/); recusa(() => C.conferirCamada(wms({ zoom_max: 25 })), /zoom máximo/); recusa(() => C.conferirCamada(wms({ ordem: 1000 })), /ordem/); recusa(() => C.conferirCamada(wms({ atribuicao: 'a'.repeat(201) })), /crédito/); recusa(() => C.conferirCamada(wms({ observacao: 'a'.repeat(501) })), /observação/);
});

test('camadas externas: endereço e camadas do ArcGIS', () => {
  const a = (url, tipo = 'arcgis_mapa', camadas) => C.conferirCamada({ nome: 'Risco', tipo, url, camadas });
  let c = a('https://s.gov.br/server/rest/services/x/risco/MapServer/2?f=json&token=abc'); assert.deepStrictEqual([c.url, c.camadas, c.versao, c.zoom_min], ['https://s.gov.br/server/rest/services/x/risco/MapServer?token=abc', '2', null, 0]);
  c = a('https://s.gov.br/rest/services/x/mapserver/', 'arcgis_mapa', '0,3'); assert.deepStrictEqual([c.url, c.camadas], ['https://s.gov.br/rest/services/x/mapserver', '0,3']); assert.strictEqual(a('https://s.gov.br/x/MapServer/2', 'arcgis_mapa', '5').camadas, '5');
  c = a('https://s.gov.br/rest/services/x/FeatureServer/7', 'arcgis_feicoes'); assert.deepStrictEqual([c.camadas, c.zoom_min], ['7', 14]); assert.strictEqual(a('https://s.gov.br/x/MapServer/1', 'arcgis_feicoes').camadas, '1');
  recusa(() => a('https://s.gov.br/rest/services/x'), /MapServer/); recusa(() => a('https://s.gov.br/x/FeatureServer/7'), /feições/); recusa(() => a('https://s.gov.br/x/MapServer', 'arcgis_mapa', 'lotes'), /número/); recusa(() => a('https://s.gov.br/x/MapServer'), /ao menos uma/); recusa(() => a('https://s.gov.br/x/FeatureServer', 'arcgis_feicoes', '1,2'), /uma camada/);
});

test('camadas externas: pedidos no plano do mapa', () => {
  const d = C.pedidoDescobrir({ tipo: 'wms', url: 'https://a.gov.br/cgi?map=/a.map&layers=z' }); assert.deepStrictEqual(P(d.pedido), { map: '/a.map', service: 'WMS', request: 'GetCapabilities', version: '1.3.0' }); assert.strictEqual(P(C.pedidoDescobrir({ tipo: 'wfs', url: 'https://a.gov.br/w', versao: '1.1.0' }).pedido).version, '1.1.0');
  const e = C.pedidoDescobrir({ tipo: 'arcgis_feicoes', url: 'https://a.gov.br/x/MapServer/4' }); assert.deepStrictEqual([e.url, e.camada, e.pedido], ['https://a.gov.br/x/MapServer', '4', 'https://a.gov.br/x/MapServer?f=json']);
  recusa(() => C.pedidoDescobrir({ tipo: 'xyz', url: 'https://a.gov.br' }), /lista/); recusa(() => C.pedidoDescobrir(null), /lista/); recusa(() => C.pedidoDescobrir({ tipo: 'wms', url: 'https://a.gov.br/w', versao: '9' }), /versão/); recusa(() => C.pedidoDescobrir({ tipo: 'wms', url: 'https://127.0.0.1/w' }), /interna/);
  const W = C.conferirCamada(wms({ tipo: 'wfs', camadas: 'ns:a' })), area = '-5715000.123,-3400000,-5714000,-3399000';
  assert.deepStrictEqual(P(C.pedidoFeicoes(W, area)), { service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: 'ns:a', srsName: 'EPSG:3857', bbox: '-5715000.12,-3400000.00,-5714000.00,-3399000.00,EPSG:3857', count: '2001' });
  const w1 = P(C.pedidoFeicoes(Object.assign({}, W, { versao: '1.1.0' }), area)); assert.deepStrictEqual([w1.typeName, w1.maxFeatures, w1.typeNames, w1.count], ['ns:a', '2001', undefined, undefined]);
  const F = { tipo: 'arcgis_feicoes', url: 'https://a.gov.br/x/MapServer?token=a', camadas: '4' }, f = C.pedidoFeicoes(Object.assign({}, F, { url: 'https://a.gov.br/x/MapServer' }), area); assert.strictEqual(new URL(f).pathname, '/x/MapServer/4/query'); assert.deepStrictEqual([P(f).inSR, P(f).outSR, P(f).f, P(f).geometry], ['3857', '4326', 'geojson', '-5715000.12,-3400000.00,-5714000.00,-3399000.00']);
  const ft = new URL(C.pedidoFeicoes(F, area)); assert.deepStrictEqual([ft.pathname, ft.searchParams.get('token')], ['/x/MapServer/4/query', 'a']);
  recusa(() => C.pedidoFeicoes(C.conferirCamada(wms()), area), /imagens/);
  for (const v of ['', null, '1,2,3', '1,2,3,4,5', '3,2,1,4', '1,4,3,2', '-1,-2,,4', 'a,b,c,d', '0,0,99999999,1']) recusa(() => C.conferirArea(v), /área/);
  const M = C.conferirCamada(wms()), [j, t] = C.pedidoPonto(M, { x: '-5714500', y: '-3399500', res: '2' }).map(P);
  assert.deepStrictEqual([j.info_format, t.info_format, j.crs, j.i, j.j, j.x, j.width, j.height, j.query_layers, j.bbox], ['application/json', 'text/plain', 'EPSG:3857', '50', '50', undefined, '101', '101', 'geo:litologia', '-5714601.0000,-3399601.0000,-5714399.0000,-3399399.0000']);
  const v1 = P(C.pedidoPonto(Object.assign({}, M, { versao: '1.1.1' }), { x: 0, y: 0, res: 1 })[0]); assert.deepStrictEqual([v1.srs, v1.x, v1.y, v1.crs, v1.i], ['EPSG:3857', '50', '50', undefined, undefined]);
  const A = { tipo: 'arcgis_mapa', url: 'https://a.gov.br/x/MapServer', camadas: '0,2' }, i = C.pedidoPonto(A, { x: '10', y: '20', res: '1' }); assert.strictEqual(i.length, 1); assert.deepStrictEqual([new URL(i[0]).pathname, P(i[0]).layers, P(i[0]).geometry, P(i[0]).sr], ['/x/MapServer/identify', 'visible:0,2', '10.0000,20.0000', '3857']);
  for (const q of [{}, { x: '', y: 1, res: 1 }, { x: 'a', y: 1, res: 1 }, { x: 1, y: 1, res: 0 }, { x: 1, y: 1, res: -1 }, { x: 9e9, y: 1, res: 1 }, { x: 1, y: 9e9, res: 1 }, { x: 1, y: 1, res: 1e6 }]) recusa(() => C.pedidoPonto(M, q), /ponto/);
  recusa(() => C.pedidoPonto(W, { x: 1, y: 1, res: 1 }), /cliques/);
  assert.strictEqual(C.pedidoLegenda(A), 'https://a.gov.br/x/MapServer/legend?f=json'); assert.strictEqual(C.pedidoLegenda(Object.assign({}, A, { url: A.url + '?token=a' })), 'https://a.gov.br/x/MapServer/legend?token=a&f=json'); recusa(() => C.pedidoLegenda(M), /legenda/);
});

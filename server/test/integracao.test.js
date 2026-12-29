const test = require('node:test');
const assert = require('node:assert');
const N = require('../integracao');

const erro = (f, trecho) => assert.throws(f, e => (e.status === 400 && e.message.includes(trecho)) || assert.fail(e.status + ' ' + e.message));

test('chave: formato, resumo e de onde ela é lida; nunca da consulta', () => {
  const c = N.novaChave(); assert.match(c, /^sgaapi_[A-Za-z0-9_-]{43}$/); assert.notStrictEqual(c, N.novaChave()); assert.match(N.resumo(c), /^[0-9a-f]{64}$/);
  assert.strictEqual(N.chaveDe({ headers: { 'x-sga-chave': ' ' + c + ' ' } }), c); assert.strictEqual(N.chaveDe({ headers: { authorization: 'Bearer ' + c } }), c);
  for (const h of [{}, { 'x-sga-chave': 'x' }, { 'x-sga-chave': c + 'a' }, { authorization: 'Bearer eyJhbGciOi' }, { authorization: c }]) assert.strictEqual(N.chaveDe({ headers: h, query: { chave: c } }), null);
});

test('cadastro da chave: sistema, validade e atributos', () => {
  assert.deepStrictEqual(N.conferirChave({ sistema: '  Aprovação  Digital ', valida_ate: '2027-12-31', atributos: 'sim' }, '2026-12-28'), { sistema: 'Aprovação Digital', valida_ate: '2027-12-31', atributos: false });
  assert.deepStrictEqual(N.conferirChave({ sistema: 'ab', atributos: true, valida_ate: '' }, '2026-12-28'), { sistema: 'ab', valida_ate: null, atributos: true });
  for (const [b, m] of [[null, 'nome do sistema'], [{ sistema: 'x' }, 'nome do sistema'], [{ sistema: 'x'.repeat(81) }, 'nome do sistema'], [{ sistema: 'ab', valida_ate: '2026-12-27' }, 'validade'], [{ sistema: 'ab', valida_ate: '2026-02-30' }, 'validade']]) erro(() => N.conferirChave(b, '2026-12-28'), m);
});

test('parâmetros da consulta', () => {
  const op = N.OPERACOES.find(o => o.caminho === '/lotes');
  assert.deepStrictEqual(N.lerParametros(op, {}), { limite: 100, apos: 0 });
  assert.deepStrictEqual(N.lerParametros(op, { limite: '500', apos: '12', bbox: '-51.5,-29.3,-51.3,-29.1', inscricao: ' 01.02-3a ' }), { limite: 500, apos: 12, bbox: [-51.5, -29.3, -51.3, -29.1], inscricao: '01.02-3a' });
  for (const [q, m] of [[{ limite: '0' }, 'limite'], [{ limite: '501' }, 'limite'], [{ limite: '1e2' }, 'limite'], [{ apos: '-1' }, 'apos'], [{ bbox: '1,2,3' }, 'bbox'], [{ bbox: '3,1,2,4' }, 'bbox'], [{ bbox: '1,4,2,3' }, 'bbox'], [{ bbox: 'a,b,c,d' }, 'bbox'], [{ bbox: '-181,0,1,1' }, 'bbox'],
    [{ inscricao: ['a', 'b'] }, 'inscricao'], [{ inscricao: 'x'.repeat(61) }, 'inscricao'], [{ quadra: '1' }, 'desconhecido'], [{ chave: 'x' }, 'desconhecido']]) erro(() => N.lerParametros(op, q), m);
  const p = N.OPERACOES.find(o => o.caminho === '/lotes/ponto'); assert.deepStrictEqual(N.lerParametros(p, { lon: '-51.4', lat: '-29.2' }), { lon: -51.4, lat: -29.2 });
  erro(() => N.lerParametros(p, { lon: '-51.4' }), 'lat'); erro(() => N.lerParametros(p, { lon: '200', lat: '1' }), 'lon'); erro(() => N.lerParametros(p, { lon: '', lat: '1' }), 'lon');
});

test('limite por minuto: conta por chave e libera quando o minuto passa', () => {
  const l = N.limitador(3, 60000); let t = 1000;
  assert.deepStrictEqual([l(1, t), l(1, t + 1), l(1, t + 2), l(1, t + 3), l(2, t + 3)], [0, 0, 0, 60, 0]); assert.strictEqual(l(1, t + 59000), 1); assert.strictEqual(l(1, t + 61000), 0);
});

test('documento OpenAPI: todas as operações, com chave, parâmetros e respostas; as referências existem', () => {
  const d = N.openapi('https://api.exemplo'), txt = JSON.stringify(d);
  assert.strictEqual(d.openapi, '3.1.0'); assert.deepStrictEqual(Object.keys(d.paths), N.OPERACOES.map(o => o.caminho)); assert.strictEqual(d.servers[0].url, 'https://api.exemplo/api/integracao/v1/{ibge}');
  assert.deepStrictEqual([d.components.securitySchemes.chave.type, d.components.securitySchemes.chave.in, d.components.securitySchemes.chave.name], ['apiKey', 'header', 'X-SGA-Chave']); assert.ok(d.security.length);
  for (const m of txt.matchAll(/"\$ref":"#\/components\/([a-zA-Z]+)\/([A-Za-z0-9]+)"/g)) assert.ok(d.components[m[1]][m[2]], m[0]);
  const ids = Object.values(d.paths).map(p => p.get.operationId); assert.strictEqual(new Set(ids).size, ids.length);
  for (const p of Object.values(d.paths)) assert.ok(p.get.summary && p.get.responses['200'] && p.get.responses['401'] && p.get.responses['429']);
});

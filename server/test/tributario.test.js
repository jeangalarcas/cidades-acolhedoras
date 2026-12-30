const test = require('node:test');
const assert = require('node:assert');
const T = require('../tributario');
const recusa = (f, re) => assert.throws(f, e => e.status === 400 && re.test(e.message));
const campo = (nome, fonte = 'coluna', chave = 'inscricao', o = {}) => Object.assign({ nome, fonte, chave }, o);
const NOMES = new Set(['inscricao', 'area']);
const env = (o = {}) => Object.assign({ url: 'https://trib.exemplo.gov.br/api/imoveis', corpo: '{"i":"{{inscricao}}","a":{{area}}}' }, o);

test('tributário: campos com nome, origem e tipo conferidos', () => {
  const bic = [{ chave: 'uso' }], c = l => T.conferirCampos(l, bic);
  assert.deepStrictEqual(c([campo(' inscricao '), campo('uso', 'bic', 'uso', { tipo: 'inteiro', obrigatorio: true, depara: { ' Residência ': ' 1 ' } }), campo('area', 'sga', 'area_edificada', { tipo: 'numero' }), campo('fixo', 'fixo', 'SGA'), campo('at', 'atributo', 'Rua X')])[1],
    { nome: 'uso', fonte: 'bic', chave: 'uso', tipo: 'inteiro', obrigatorio: true, depara: { RESIDENCIA: '1' } });
  recusa(() => c(null), /campos/); recusa(() => c(Array(61).fill(campo('a'))), /até 60/); recusa(() => c([campo('1a')]), /nome de campo/); recusa(() => c([campo('área')]), /nome de campo/); recusa(() => c([campo('')]), /vazio/); recusa(() => c([campo('Segredo')]), /reservado/); recusa(() => c([campo('a'), campo('a')]), /duas vezes/);
  recusa(() => c([campo('a', 'coluna', 'geom')]), /de onde/); recusa(() => c([campo('a', 'coluna', 'toString')]), /de onde/); recusa(() => c([campo('a', 'sga', 'cib')]), /de onde/); recusa(() => c([campo('a', 'bic', 'cpf')]), /restrito/); recusa(() => c([campo('a', 'fixo', ' ')]), /de onde/); recusa(() => c([campo('a', 'banco', 'x')]), /de onde/); recusa(() => c([campo('a', 'coluna', 'inscricao', { tipo: 'data' })]), /tipo/); recusa(() => c([campo('a', 'coluna', 'inscricao', { depara: { ' ': '1' } })]), /de\/para/);
  recusa(() => c([campo('a', 'coluna', 'inscricao', { depara: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [i, i])) })]), /200/);
});

test('tributário: o pedido só aceita campos conhecidos, endereço da internet e corpo que fica válido', () => {
  const p = (o, consulta) => T.conferirPedido(env(o), NOMES, consulta);
  assert.deepStrictEqual(p({ cabecalhos: [{ nome: 'Authorization', valor: 'Bearer {{segredo}}' }], sucesso: '"ok":true', protocolo: 'dados.itens[0].n', erro: 'erro' }), { url: 'https://trib.exemplo.gov.br/api/imoveis', metodo: 'POST', cabecalhos: [{ nome: 'Authorization', valor: 'Bearer {{segredo}}' }], tipo: 'json', corpo: '{"i":"{{inscricao}}","a":{{area}}}', sucesso: '"ok":true', protocolo: 'dados.itens[0].n', erro: 'erro' });
  assert.deepStrictEqual(T.conferirPedido({}, NOMES), {}); assert.strictEqual(p({ url: 'https://t.gov.br/{{inscricao}}?a={{ area }}', metodo: 'get' }, true).corpo, undefined); assert.strictEqual(p({ corpo: '<a>{{segredo}}</a>', tipo: 'xml', metodo: 'put' }).metodo, 'PUT');
  recusa(() => p({ metodo: 'GET' }), /método/); recusa(() => p({ metodo: 'DELETE' }, true), /método/); recusa(() => p({ url: 'http://trib.gov.br' }), /https/); recusa(() => p({ url: 'https://10.0.0.1/' }), /interna/); recusa(() => p({ url: 'https://{{inscricao}}.gov.br/' }), /depois do nome/); recusa(() => p({ url: 'https://t.gov.br/?t={{segredo}}' }), /credencial/); recusa(() => p({ url: 'https://t.gov.br/{{cpf}}' }), /cpf/); recusa(() => p({ url: 'https://t.gov.br/' + 'a'.repeat(600) }), /600/);
  recusa(() => p({ corpo: ' ', tipo: 'xml' }), /escreva o corpo/); recusa(() => p({ corpo: '{"a":{{cpf}}}' }), /cpf/); recusa(() => p({ corpo: '{"a":{{area}}' }), /JSON válido/); recusa(() => p({ corpo: '{"a":"{{area}"}' }), /mal escrita/); recusa(() => p({ corpo: '{"a":"{{á}}"}' }), /mal escrita/); recusa(() => p({ tipo: 'yaml' }), /tipo de corpo/); recusa(() => p({ corpo: '"' + 'a'.repeat(20000) + '"' }), /20000/);
  for (const nome of ['Host', 'content-length', 'Transfer-Encoding', '', 'a b', 'a:b']) recusa(() => p({ cabecalhos: [{ nome, valor: 'x' }] }), /cabeçalho não aceito/); recusa(() => p({ cabecalhos: [{ nome: 'X', valor: 'a\nb' }] }), /uma linha/); recusa(() => p({ cabecalhos: [{ nome: 'X', valor: '{{cpf}}' }] }), /cpf/); recusa(() => p({ cabecalhos: Array(16).fill({ nome: 'X', valor: 'a' }) }), /15/);
  recusa(() => p({ protocolo: 'a..b' }), /caminho/); recusa(() => p({ erro: '<a>' }), /caminho/);
});

test('tributário: ligar exige início e envio; a leitura da consulta usa os campos da lista', () => {
  const c = (o = {}) => T.conferirConfig(Object.assign({ ativo: true, inicio: '2027-01-04', campos: [campo('inscricao'), campo('area', 'sga', 'area_lote', { tipo: 'numero' })], envio: env() }, o), []);
  assert.deepStrictEqual([c().ativo, c().inicio, c().prioridade, c({ prioridade: 'somente' }).prioridade, c().consulta], [true, '2027-01-04', 'primeiro', 'somente', {}]);
  assert.deepStrictEqual(c({ consulta: { url: 'https://t.gov.br/{{inscricao}}', metodo: 'GET', leitura: [{ campo: 'area', caminho: 'a.b' }] } }).consulta.leitura, [{ campo: 'area', caminho: 'a.b' }]); assert.deepStrictEqual(T.conferirConfig({}, []), { ativo: false, inicio: null, prioridade: 'primeiro', envio: {}, consulta: {}, campos: [] });
  recusa(() => c({ inicio: '' }), /data de início/); recusa(() => c({ inicio: '2027-02-30' }), /data de início/); recusa(() => c({ inicio: '04/01/2027' }), /data de início/); recusa(() => c({ envio: {} }), /configure o envio/); recusa(() => c({ prioridade: 'x' }), /prioridade/);
  recusa(() => c({ consulta: { url: 'https://t.gov.br/', metodo: 'GET', leitura: [{ campo: 'x', caminho: 'a' }] } }), /desconhecido/); recusa(() => c({ consulta: { url: 'https://t.gov.br/', metodo: 'GET', leitura: [{ campo: 'area', caminho: '' }] } }), /caminho/); recusa(() => c({ consulta: { url: 'https://t.gov.br/', metodo: 'GET', leitura: Array(61).fill({ campo: 'area', caminho: 'a' }) } }), /até 60/);
});

test('tributário: valores do lote no tipo pedido, com o que falta apontado', () => {
  const lote = { inscricao: ' 01.02 ', cod_lote: null, atributos: { uso: 'Residência', piscina: 'Não', muro: 'Sim', area: '1.234,567', x: 'abc', n: '3,5', q: 7 }, bic: {}, sga: { area_lote: 360.4567, edificacoes: 2 } }, v = l => T.valoresDoLote(lote, l);
  assert.deepStrictEqual(v([campo('i'), campo('u', 'atributo', 'uso', { tipo: 'inteiro', depara: { RESIDENCIA: '1' } }), campo('p', 'atributo', 'piscina', { tipo: 'booleano' }), campo('w', 'atributo', 'muro', { tipo: 'booleano' }), campo('a', 'atributo', 'area', { tipo: 'numero' }), campo('m', 'sga', 'area_lote', { tipo: 'numero' }), campo('e', 'sga', 'edificacoes', { tipo: 'inteiro' }), campo('f', 'fixo', 'SGA'), campo('c', 'coluna', 'cod_lote'), campo('q', 'atributo', 'q')].map(c => Object.assign({ tipo: 'texto' }, c))),
    { valores: { i: '01.02', u: 1, p: false, w: true, a: 1234.57, m: 360.46, e: 2, f: 'SGA', c: null, q: '7' }, problemas: [] });
  const r = v([campo('c', 'coluna', 'cod_lote', { tipo: 'texto', obrigatorio: true }), campo('x', 'atributo', 'x', { tipo: 'numero' }), campo('n', 'atributo', 'n', { tipo: 'inteiro' }), campo('b', 'atributo', 'x', { tipo: 'booleano' }), campo('u', 'atributo', 'uso', { tipo: 'texto', depara: { COMERCIO: '2' } })]);
  assert.deepStrictEqual(r.valores, { c: null, x: null, n: null, b: null, u: null }); assert.deepStrictEqual(r.problemas.map(p => p.split(':')[0]), ['c', 'x', 'n', 'b', 'u']); assert.match(r.problemas[4], /Residência.*de\/para/);
});

test('tributário: cada valor entra escrito como o lugar pede', () => {
  const de = n => ({ t: 'Rua "A" \\ <b> & \'c\'\n', n: 1.5, b: true, z: null }[n]);
  assert.deepStrictEqual(JSON.parse(T.preencher('{"a":"x \\" {{t}}","b":{{t}},"c":{{n}},"d":{{b}},"e":{{z}},"f":"{{z}}","g":"{{n}}"}', de, 'json')), { a: 'x " ' + de('t'), b: de('t'), c: 1.5, d: true, e: null, f: '', g: '1.5' });
  assert.strictEqual(T.preencher('<a>{{t}}</a><b>{{z}}</b>', de, 'xml'), '<a>Rua &quot;A&quot; \\ &lt;b&gt; &amp; &apos;c&apos;\n</a><b></b>'); assert.strictEqual(T.preencher('a={{t}}&b={{ n }}', de, 'form'), 'a=' + encodeURIComponent(de('t')) + '&b=1.5'); assert.strictEqual(T.preencher('{{t}}', () => 'a\r\nX: 1 çã', 'cabecalho'), 'a  X: 1 çã');
  const p = T.conferirPedido({ url: 'https://t.gov.br/{{inscricao}}', cabecalhos: [{ nome: 'X-Chave', valor: '{{segredo}}' }], corpo: '<a>{{area}}{{segredo}}</a>', tipo: 'xml' }, NOMES), m = T.montarPedido(p, { inscricao: 'a/b', area: 2 }, 's<1');
  assert.deepStrictEqual(m, { metodo: 'POST', url: 'https://t.gov.br/a%2Fb', cabecalhos: { 'X-Chave': 's<1', 'Content-Type': 'text/xml; charset=utf-8' }, corpo: '<a>2s&lt;1</a>' });
  assert.strictEqual(T.montarPedido(Object.assign({}, p, { cabecalhos: [{ nome: 'content-type', valor: 'application/soap+xml' }] }), {}, '').cabecalhos['Content-Type'], undefined);
  assert.strictEqual(T.usaSegredo(p), true); assert.strictEqual(T.usaSegredo(T.conferirPedido(env(), NOMES)), false); assert.strictEqual(T.usaSegredo({}), false); assert.strictEqual(T.usaSegredo(T.conferirPedido(env({ corpo: '"{{segredo}}"' }), NOMES)), true); assert.strictEqual(T.usaSegredo(T.conferirPedido(env({ cabecalhos: [{ nome: 'X', valor: '{{segredo}}' }] }), NOMES)), true);
  assert.strictEqual(T.mascarar('a s<1 b s&lt;1 c s%3C1 d', 's<1'), 'a •••••• b •••••• c •••••• d'); assert.strictEqual(T.mascarar('xy', ''), 'xy');
});

test('tributário: leitura da resposta em JSON e em XML', () => {
  const j = '{"dados":{"itens":[{"n":7},{"n":"B"}],"nada":null,"o":{}},"ok":false}';
  assert.deepStrictEqual(['dados.itens[1].n', 'dados.itens[0].n', 'ok', 'dados.nada', 'dados.o', 'dados.x.y', 'toString', 'ok.length', ''].map(c => T.lerCaminho(j, c)), ['B', 7, false, null, null, null, null, null, null]); assert.strictEqual(T.lerCaminho('{x', 'a'), null);
  const x = '<?xml version="1.0"?><s:Envelope xmlns:s="s"><s:Body><r a="1>2"/><protocoloAntigo>0</protocoloAntigo><ret tipo="x"><protocolo>1&amp;2 &#231;&#xE7;</protocolo><protocolo>9</protocolo><vazio/><cd><![CDATA[a <b>]]></cd></ret></s:Body></s:Envelope>';
  assert.deepStrictEqual(['protocolo', 'ret.protocolo[1]', 'Body.ret.protocolo', 'vazio', 'cd', 'ret', 'nada', 'ret.nada', 'protocolo[5]'].map(c => T.lerCaminho(x, c)), ['1&2 çç', '9', '1&2 çç', '', 'a <b>', null, null, null, null]); assert.strictEqual(T.lerCaminho('texto', 'a'), null); assert.strictEqual(T.lerCaminho('<a>x&#9999999;y</a>', 'a'), 'x y');
});

test('tributário: o que é sucesso, erro do pedido e serviço fora do ar', () => {
  const i = (status, texto, e = {}) => T.interpretar({ status, texto }, e);
  assert.deepStrictEqual(i(201, '{"p":12}', { protocolo: 'p' }), { ok: true, transitorio: false, protocolo: '12', mensagem: null }); assert.strictEqual(i(200, '{"ok":true}', { sucesso: '"ok":true' }).ok, true);
  assert.deepStrictEqual(i(200, '{"ok":false,"m":"inscrição  desconhecida"}', { sucesso: '"ok":true', erro: 'm' }), { ok: false, transitorio: false, protocolo: null, mensagem: 'inscrição desconhecida' }); assert.match(i(200, 'x', { sucesso: 'y' }).mensagem, /indica sucesso/);
  assert.deepStrictEqual([i(400, ''), i(500, ''), i(503, ''), i(429, ''), i(408, ''), i(302, '')].map(r => [r.ok, r.transitorio]), [[false, false], [false, true], [false, true], [false, true], [false, true], [false, false]]); assert.match(i(401, '').mensagem, /credencial/); assert.match(i(404, '').mensagem, /404/);
  const f = i(500, '<s:Envelope><s:Body><s:Fault><faultcode>x</faultcode><faultstring>Lote bloqueado</faultstring></s:Fault></s:Body></s:Envelope>'); assert.deepStrictEqual([f.ok, f.transitorio, f.mensagem], [false, false, 'Lote bloqueado']); assert.strictEqual(i(200, '<e:Fault><e:Reason><e:Text xml:lang="pt">Sem acesso</e:Text></e:Reason></e:Fault>').mensagem, 'Sem acesso'); assert.strictEqual(i(200, '<Fault>x</Fault>').ok, false); assert.strictEqual(i(200, '<Faultless/>').ok, true);
  assert.deepStrictEqual([1, 2, 3, 5, 6].map(T.espera), [5, 15, 45, 405, null]);
  assert.deepStrictEqual([T.mesmo(360.46, '360,46'), T.mesmo('Rua A', 'RUA  a'), T.mesmo(null, ''), T.mesmo(1, null), T.mesmo(1, 1.01), T.mesmo('a', 'b')], [true, true, true, false, false, false]);
});

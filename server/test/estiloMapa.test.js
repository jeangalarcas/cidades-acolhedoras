// Símbolos dos pontos e rótulos das camadas (F047, F049 e F050) — regras, sem banco e sem rede
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const M = require('../estiloMapa');
const C = require('../camadasVetoriais');
const E = require('../routes/estilos');
const OWS = require('../ows');

const FRENTE = path.join(__dirname, '../../public/src/services/');
const frente = arq => { const w = {}; vm.runInNewContext(fs.readFileSync(FRENTE + arq, 'utf8') + ';window.S = typeof SimboloCamada === "undefined" ? RotulosMapa : SimboloCamada', { window: w, document: { addEventListener() {} } }); return w.S; };
const BASE = { cor: '#112233', espessura: 2, traco: 'solida', preench: '#445566', opacPreench: 0.5, raio: 5 };
const PROPRIO = { quadro: [0, 0, 48, 24], d: 'M0 0L48 0L48 24Z' };

test('símbolo: do conjunto, de um arquivo ou nenhum; o resto é recusado', () => {
  assert.strictEqual(M.conferirSimbolo(null), null);
  assert.strictEqual(M.conferirSimbolo(undefined), null);
  for (const k of ['circulo', 'estrela']) assert.strictEqual(M.conferirSimbolo(k), k);
  assert.deepStrictEqual(M.conferirSimbolo(Object.assign({ mais: 1 }, PROPRIO)), PROPRIO);          // só o quadro e o caminho são guardados
  for (const s of ['', 'nada', 'constructor', 'toString', 5, [], {}, { d: 'M0 0' }, { quadro: [0, 0, 24, 24] }, { quadro: [0, 0, 24], d: 'M0 0' }, { quadro: [0, 0, 24, 24, 1], d: 'M0 0' }, { quadro: [0, 0, 0, 24], d: 'M0 0' }, { quadro: [0, 0, 24, -1], d: 'M0 0' },
    { quadro: ['0', 0, 24, 24], d: 'M0 0' }, { quadro: [NaN, 0, 24, 24], d: 'M0 0' }, { quadro: [0, 0, 1e6, 24], d: 'M0 0' }, { quadro: [0, 0, 24, 24], d: 'L0 0' }, { quadro: [0, 0, 24, 24], d: 'M0 0"/><script>' },
    { quadro: [0, 0, 24, 24], d: 'M0 0' + ' 1'.repeat(4000) }, { quadro: [0, 0, 24, 24], d: 5 }]) assert.throws(() => M.conferirSimbolo(s), { status: 400 }, JSON.stringify(s));
});

test('forma: o caminho e o quadro do símbolo; no círculo e no que não vale, nada', () => {
  assert.deepStrictEqual(M.forma('quadrado'), { d: M.SIMBOLOS.quadrado[1], cx: 12, cy: 12, lado: 24 });
  assert.deepStrictEqual(M.forma(PROPRIO), { d: PROPRIO.d, cx: 24, cy: 12, lado: 48 });
  for (const s of [null, undefined, 'circulo', 'nada', 'constructor', { quadro: [0, 0, 1, 1], d: '"' }]) assert.strictEqual(M.forma(s), null);
  for (const [k, [nome, d]] of Object.entries(M.SIMBOLOS)) { assert.ok(nome, k); if (k !== 'circulo') assert.ok(M.forma(k), k + ': ' + d); }
});

test('os símbolos e as opções de rótulo da tela são os mesmos do servidor', () => {
  const S = frente('simboloCamada.js'), R = frente('rotulosMapa.js'), igual = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  igual(S.SIMBOLOS, M.SIMBOLOS);
  for (const s of ['estrela', 'circulo', 'nada', PROPRIO, null]) igual(S.forma(s), M.forma(s));
  igual(Object.keys(R.PADRAO).sort(), Object.keys(M.ROTULO).filter(k => k !== 'campo').sort());
  igual(M.conferirRotulo(Object.assign({ campo: 'nome' }, R.PADRAO)), Object.assign({ campo: 'nome' }, JSON.parse(JSON.stringify(R.PADRAO))));          // o padrão da tela é aceito inteiro
  igual(Object.keys(R.FONTES), M.ROTULO.familia); igual(Object.keys(R.ANCORAS), M.ROTULO.ancora);
});

test('rótulo: campo obrigatório, só opções conhecidas e dentro dos limites', () => {
  assert.strictEqual(M.conferirRotulo(null), null);
  const r = { campo: 'nome', cor: '#AABBCC', contorno: '#ffffff', contornoLargura: 2, fundo: false, tamanho: 12, familia: 'serifa', negrito: true, italico: false, alinhar: 'direita', ancora: 'baixo', giro: 'linha', angulo: -45,
    largura: 120, letras: 1.5, linhas: 1.2, dx: -10, dy: 8, zmin: 12, zmax: 18, colisao: 'sobrepor' };
  assert.deepStrictEqual(M.conferirRotulo(r), Object.assign({}, r, { cor: '#aabbcc' }));
  assert.deepStrictEqual(M.conferirRotulo({ campo: 'x' }), { campo: 'x' });
  assert.deepStrictEqual(M.conferirRotulo({ tamanho: 9 }, true), { tamanho: 9 });
  const ruins = { campo: ['', 5, 'a\n', 'x'.repeat(201)], cor: ['red', 5], contorno: ['#fff'], contornoLargura: [-1, 7, '2'], fundo: [1, 'true'], tamanho: [5, 41], familia: ['Comic', 'constructor'], negrito: [0], italico: ['x'], alinhar: ['meio'],
    ancora: ['norte'], giro: ['mapa'], angulo: [-181, 181], largura: [-1, 401], letras: [-3, 21], linhas: [0.5, 3.5], dx: [-201, 201], dy: [NaN], zmin: [-1, 25, 1.5], zmax: [25], colisao: [true] };
  for (const [k, vs] of Object.entries(ruins)) for (const v of vs) assert.throws(() => M.conferirRotulo({ campo: 'a', [k]: v }), { status: 400 }, k + '=' + v);
  for (const x of [5, 'a', [], {}, { cor: '#000000' }, { campo: 'a', outro: 1 }, { campo: 'a', zmin: 15, zmax: 14 }]) assert.throws(() => M.conferirRotulo(x), { status: 400 });
  for (const x of [{ campo: 'a' }, [], null]) assert.throws(() => M.conferirRotulo(x, true), { status: 400 });          // sem campo, o campo não entra
  assert.deepStrictEqual(M.conferirRotulo({ campo: 'a', zmin: 14, zmax: 14 }), { campo: 'a', zmin: 14, zmax: 14 });
});

test('estilo da camada e da feição: o símbolo é opcional e o rótulo da camada só muda quando vem', () => {
  assert.deepStrictEqual(C.conferirEstilo(BASE), BASE);          // gravado antes dos símbolos
  assert.deepStrictEqual(C.conferirEstilo(Object.assign({ simbolo: null }, BASE)), BASE);
  assert.deepStrictEqual(C.conferirEstilo(Object.assign({ simbolo: 'estrela' }, BASE)), Object.assign({}, BASE, { simbolo: 'estrela' }));
  assert.deepStrictEqual(C.conferirEstilo(Object.assign({ simbolo: 'circulo' }, BASE)), BASE);
  assert.throws(() => C.conferirEstilo(Object.assign({ simbolo: 'x' }, BASE)), { status: 400 });
  assert.throws(() => C.conferirEstilo(Object.assign({ outro: 1 }, BASE)), { status: 400 });
  const b = { geral: null, zooms: [] };
  assert.ok(!('rotulo' in C.conferirEstilos(b)));
  assert.deepStrictEqual(C.conferirEstilos(Object.assign({ rotulo: { campo: 'n' } }, b), ['n']).rotulo, { campo: 'n' });
  assert.strictEqual(C.conferirEstilos(Object.assign({ rotulo: null }, b), ['n']).rotulo, null);
  assert.throws(() => C.conferirEstilos(Object.assign({ rotulo: { campo: 'z' } }, b), ['n']), { status: 400, message: /não tem o campo/ });
  const com = C.estiloComEstilos({ nomes: { a: 'b' } }, Object.assign({ rotulo: { campo: 'n' } }, b));
  assert.deepStrictEqual(com, { nomes: { a: 'b' }, rotulo: { campo: 'n' } });
  assert.deepStrictEqual(C.estiloComEstilos(com, b), com);
  assert.deepStrictEqual(C.estiloComEstilos(com, Object.assign({ rotulo: null }, b)), { nomes: { a: 'b' } });
  assert.deepStrictEqual(C.estilosDe(com).rotulo, { campo: 'n' });
  assert.strictEqual(C.estilosDe(null).rotulo, null);
});

test('estilos por usuário: símbolo e aparência do rótulo', () => {
  const c = e => E.conferir({ camadas: { 'cad:lotes': e } }).camadas['cad:lotes'];
  assert.deepStrictEqual(c({ simbolo: 'cruz', rotulo: 'n', rotuloEstilo: { tamanho: 14, zmax: 18 } }), { simbolo: 'cruz', rotulo: 'n', rotuloEstilo: { tamanho: 14, zmax: 18 } });
  for (const e of [{ simbolo: 'x' }, { simbolo: null }, { rotuloEstilo: null }, { rotuloEstilo: { campo: 'a' } }, { rotuloEstilo: { tamanho: 99 } }]) assert.throws(() => c(e), { status: 400 }, JSON.stringify(e));
});

test('WMS: o ponto sai com o símbolo, centrado e no tamanho do raio', () => {
  const m = { largura: 100, altura: 50, escala: 1000, fundo: null }, com = s => OWS.svg(m, [{ camada: { estilo: Object.assign({}, BASE, { raio: 10, simbolo: s }) }, linhas: [{ dim: 0, pt: [[30, -20]] }] }]);
  assert.match(com('quadrado'), /<path transform="translate\(30 20\) scale\(1\) translate\(-12 -12\)" [^>]*stroke-width="2"[^>]* d="M/);
  assert.match(com(PROPRIO), /scale\(0\.5\) translate\(-24 -12\)" [^>]*stroke-width="4"/);
  assert.match(com('circulo'), /<circle cx="30" cy="20" r="10"/);
  assert.match(OWS.legenda({ geometria: 'ponto', estilo: Object.assign({}, BASE, { simbolo: 'estrela' }) }), /<path transform="translate\(12 12\)/);
  assert.match(OWS.legenda({ geometria: 'linha', estilo: Object.assign({}, BASE, { simbolo: 'estrela' }) }), /M3 19/);
});

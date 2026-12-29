/** Modelos de documento (F125, F126, F127): regras do modelo e PDF — node --test */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const D = require('../documentos');
const { gerar, escalaDe } = require('../documentoPdf');

const CAMPOS = ['inscricao', 'area_m2', 'atributos.Área (m²)', 'atributos.data'];
const T = (texto, k) => Object.assign({ tipo: 'texto', x: 10, y: 10, l: 100, a: 20, texto }, k);
const lay = (els, k) => Object.assign({ pagina: { formato: 'A4', orientacao: 'retrato' }, paginas: [{ elementos: els }] }, k);
const erro = (f, t) => assert.throws(f, e => e.status === 400 && e.message.includes(t), t);
const conf = (l, imgs) => D.conferirLayout(l, CAMPOS, imgs || [7]);

test('layout: completa os padrões e guarda só o que conhece', () => {
  const l = conf(lay([T('Lote {{inscricao}}', { negrito: true, alinhamento: 'centro', lixo: 1 })]));
  assert.deepStrictEqual(l.pagina, { formato: 'A4', orientacao: 'retrato', margem: { topo: 15, direita: 15, baixo: 15, esquerda: 15 }, fundo: '#ffffff' });
  const e = l.paginas[0].elementos[0]; assert.strictEqual(e.lixo, undefined);
  assert.deepStrictEqual(e, { tipo: 'texto', x: 10, y: 10, l: 100, a: 20, texto: 'Lote {{inscricao}}', fonte: 'sans', tamanho: 11, cor: '#000000', alinhamento: 'centro', vertical: 'topo', entrelinha: 1.15, negrito: true, italico: false, sublinhado: false, fundo: null, borda: 0, borda_cor: '#000000', raio: 0, padding: 0, opacidade: 1, sombra: false });
  assert.deepStrictEqual(conf(l), l); assert.strictEqual(l.vazio, '—');
});
test('layout: recusas com o motivo', () => {
  for (const [l, t] of [[null, 'página'], [lay([]), 'vazio'], [{ paginas: [] }, 'página'], [lay([T('a')], { pagina: { formato: 'A9' } }), 'formato'], [lay([T('a')], { pagina: { formato: 'A4', orientacao: 'x' } }), 'orientação'], [lay([T('a')], { pagina: { formato: 'A4', margem: { topo: 200 } } }), 'margem'], [lay([T('a')], { pagina: { formato: 'A4', fundo: 'red' } }), 'cor'],
    [lay([{ tipo: 'x', x: 0, y: 0, l: 1, a: 1 }]), 'elemento'], [lay([T('a', { x: -5 })]), 'fora da página'], [lay([T('a', { x: 150 })]), 'fora da página'], [lay([T('a', { y: 290 })]), 'fora da página'], [lay([T('a', { l: 0 })]), 'largura'], [lay([T('a', { l: 'x' })]), 'largura'], [lay([T('a', { cor: '#12' })]), 'cor'], [lay([T('a', { tamanho: 3 })]), 'tamanho'], [lay([T('a', { fonte: 'x' })]), 'fonte'],
    [lay([T('a', { alinhamento: 'x' })]), 'alinhamento'], [lay([T('a', { opacidade: 2 })]), 'opacidade'], [lay([T('a', { raio: 90 })]), 'raio'], [lay([T('a', { padding: 11 })]), 'espaço interno'], [lay([T('{{nada}}')]), 'nada'], [lay([T('{{inscricao|x}}')]), 'formato'], [lay([T('x'.repeat(6001))]), '6.000'], [lay([{ tipo: 'imagem', x: 0, y: 0, l: 10, a: 10, imagem: 8 }]), 'imagem'],
    [lay(Array.from({ length: 81 }, () => T('a'))), '80'], [{ pagina: { formato: 'A4' }, paginas: Array.from({ length: 11 }, () => ({ elementos: [T('a')] })) }, '10 páginas'], [lay([{ tipo: 'tabela', x: 0, y: 0, l: 50, a: 20, colunas: [], linhas: [['a']] }]), 'coluna'], [lay([{ tipo: 'tabela', x: 0, y: 0, l: 50, a: 20, colunas: [{ largura: 1 }], linhas: [['a', 'b']] }]), 'linha'],
    [lay([{ tipo: 'tabela', x: 0, y: 0, l: 50, a: 20, colunas: [{ largura: 1 }], linhas: [['{{nada}}']] }]), 'nada'], [lay([{ tipo: 'mapa', x: 0, y: 0, l: 50, a: 50, escala: 5 }]), 'escala']]) erro(() => conf(l), t);
  assert.strictEqual(conf(lay([{ tipo: 'linha', x: 5, y: 5, l: 50, a: 0 }])).paginas[0].elementos[0].a, 0); erro(() => conf(lay([{ tipo: 'linha', x: 5, y: 5, l: 0, a: 0 }])), 'comprimento');
  assert.strictEqual(conf(lay([T('a', { x: 200, l: 90 })], { pagina: { formato: 'A4', orientacao: 'paisagem' } })).paginas[0].elementos[0].x, 200);
});
test('variáveis: campos usados, formatos, vazio e texto que não é variável', () => {
  assert.deepStrictEqual(D.variaveis('a {{inscricao}} {{ atributos.Área (m²) | numero:2 }} {{#data}} {x} {{}}').map(v => [v.campo, v.formato, v.casas]), [['inscricao', null, null], ['atributos.Área (m²)', 'numero', 2], ['#data', null, null]]);
  assert.deepStrictEqual(D.camposUsados(conf(lay([T('{{inscricao}} {{#data}}'), { tipo: 'tabela', x: 0, y: 0, l: 50, a: 20, colunas: [{ largura: 1 }], linhas: [['{{area_m2}}']] }]))), ['inscricao', 'area_m2']);
  const v = { inscricao: 'ab-1', area_m2: '1234.5', 'atributos.data': '2026-12-29', 'atributos.Área (m²)': null, '#data': '29/12/2026', x: '{{inscricao}}' }, s = t => D.compor(t, v, '—');
  assert.strictEqual(s('L {{inscricao|maiusculas}} · {{area_m2|numero:2}} m² · {{area_m2|numero}} · {{atributos.data|data}} · {{atributos.Área (m²)}} · {{#data}}'), 'L AB-1 · 1.234,50 m² · 1.234,5 · 29/12/2026 · — · 29/12/2026');
  assert.strictEqual(s('{{inscricao|numero:2}} {{inscricao|data}}'), 'ab-1 ab-1'); assert.strictEqual(s('{{x}}'), '{{inscricao}}'); assert.strictEqual(D.compor('{{inscricao}}', { inscricao: '  ' }, ''), '');
});
test('dados do modelo: nome, botão, camada', () => {
  assert.deepStrictEqual(D.conferirModelo({ nome: '  Certidão  ', botao: '', camada: 'cad:lotes', publico: true, ativo: false }), { nome: 'Certidão', botao: 'Certidão', camada: 'cad:lotes', publico: true, ativo: false });
  assert.strictEqual(D.conferirModelo({ nome: 'Certidão', botao: 'Emitir', camada: 'cad:lotes' }).ativo, true); assert.strictEqual(D.conferirModelo({ nome: 'Certidão', camada: 'cad:lotes', publico: 'sim' }).publico, false);
  for (const [b, t] of [[null, 'nome'], [{ nome: 'x' }, 'nome'], [{ nome: 'x'.repeat(81) }, 'nome'], [{ nome: 'Certidão', botao: 'x'.repeat(41) }, 'botão']]) erro(() => D.conferirModelo(b), t);
});
test('texto do PDF: o que a fonte não tem vira equivalente ou "?"', () => {
  const tem = c => c < 0x2000 || c === 0x2265, p = t => D.paraPdf(t, tem); assert.strictEqual(p('Área ≥ 5 m² ☐ nº 3º\u0000\tç\u200b'), 'Área ≥ 5 m² [ ] nº 3º ç'); assert.strictEqual(p('漢\u{1F333}a\u0301'), '??á'); assert.strictEqual(p('a\r\nb'), 'a\nb');
});
test('escala do mapa: a menor da lista em que a feição cabe com folga', () => {
  assert.strictEqual(escalaDe(20, 10, 100, 100), 250); assert.strictEqual(escalaDe(10, 20, 100, 100), 250); assert.strictEqual(escalaDe(0, 0, 100, 100), 500); assert.strictEqual(escalaDe(5000, 1, 100, 100), 75000); assert.strictEqual(escalaDe(1e9, 1, 100, 100), null);
});

const PNG = (() => { const crc = b => { let c, r = ~0; for (const x of b) { c = (r ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; r = c ^ (r >>> 8); } return ~r >>> 0; }, bl = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(4); h.writeUInt32BE(2, 4); h[8] = 8; h[9] = 2; return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bl('IHDR', h), bl('IDAT', zlib.deflateSync(Buffer.alloc(2 * 13, 90))), bl('IEND', Buffer.alloc(0))]); })();
const QUAD = { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]]] };
test('PDF: páginas, texto composto, tabela, imagem, linha e mapa', async () => {
  const l = conf({ pagina: { formato: 'A4', orientacao: 'retrato' }, paginas: [{ elementos: [T('Lote {{inscricao}} – área {{area_m2|numero:2}} m²', { fundo: '#eeeeee', borda: 0.5, raio: 2, padding: 2, opacidade: 0.8, sombra: true, sublinhado: true }), { tipo: 'imagem', x: 10, y: 40, l: 30, a: 20, imagem: 7 }, { tipo: 'linha', x: 10, y: 70, l: 100, a: 0, tracejada: true },
    { tipo: 'tabela', x: 10, y: 80, l: 100, a: 40, colunas: [{ largura: 1 }, { largura: 2, alinhamento: 'direita' }], cabecalho: true, linhas: [['Campo', 'Valor'], ['Inscrição', '{{inscricao}}']] }, { tipo: 'mapa', x: 10, y: 130, l: 80, a: 80 }] }, { elementos: [T('Página {{#pagina}} de {{#paginas}}')] }] });
  const r = await gerar(l, { valores: { inscricao: 'ABC-9', area_m2: 200 }, imagens: new Map([[7, PNG]]), mapa: { feicao: QUAD, vizinhas: [QUAD], vias: [{ nome: 'RUA TESTE', g: { type: 'LineString', coordinates: [[-50, -5], [50, -5]] } }] }, titulo: 'Teste' });
  assert.deepStrictEqual(r.avisos, []); const p = await pdfParse(r.pdf); assert.strictEqual(p.numpages, 2);
  for (const t of ['Lote ABC-9 – área 200,00 m²', 'Inscrição', 'Página 2 de 2', 'RUA TESTE', 'Escala 1:500']) assert.ok(p.text.replace(/\s+/g, ' ').includes(t) || p.text.replace(/\s+/g, '').includes(t.replace(/\s+/g, '')), t);
});
test('PDF: o que não coube, a imagem que falta e o mapa sem geometria viram aviso', async () => {
  const l = conf(lay([T('palavra '.repeat(200), { a: 10 }), { tipo: 'imagem', x: 10, y: 40, l: 30, a: 20, imagem: 7 }, { tipo: 'mapa', x: 10, y: 130, l: 80, a: 80 }, { tipo: 'tabela', x: 10, y: 80, l: 100, a: 8, colunas: [{ largura: 1 }], linhas: [['a'], ['b'], ['c'], ['d']] }]));
  const r = await gerar(l, { valores: {}, imagens: new Map(), mapa: null, titulo: 'x' }); assert.strictEqual(r.avisos.length, 4); for (const t of ['texto', 'imagem', 'mapa', 'tabela']) assert.ok(r.avisos.some(a => a.includes(t)), t); assert.ok(r.avisos[0].includes('página 1'));
});
test('imagem enviada: PNG e JPEG com medidas; estragada, grande demais ou outra coisa é recusada', () => {
  assert.deepStrictEqual(D.conferirImagem(PNG), { tipo: 'image/png', largura: 4, altura: 2 });
  const jpg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0000b080010002001011100ffda0008010100003f00d2ffd9', 'hex'); assert.deepStrictEqual(D.conferirImagem(jpg), { tipo: 'image/jpeg', largura: 32, altura: 16 });
  const crc = PNG.subarray(0, 33), com = (w, h, dados) => { const b = Buffer.from(PNG); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); if (!dados) return b; const n = Buffer.alloc(12 + dados.length); n.writeUInt32BE(dados.length); n.write('IDAT', 4); dados.copy(n, 8); return Buffer.concat([b.subarray(0, 33), n, PNG.subarray(PNG.length - 12)]); };
  for (const [b, t] of [[Buffer.from('%PDF-1.4'), 'PNG ou JPEG'], [Buffer.alloc(0), 'PNG ou JPEG'], [com(3000, 10), '2.500'], [com(0, 10), 'estragada'], [PNG.subarray(0, 50), 'estragada'], [com(4, 2, Buffer.from('lixo')), 'estragada'], [com(4, 2, zlib.deflateSync(Buffer.alloc(50e6))), 'estragada'], [com(400, 200), 'estragada'], [jpg.subarray(0, 20), 'estragada'], [crc, 'estragada']]) erro(() => D.conferirImagem(b), t);
});
test('PDF: a escala escolhida vale no mapa, e a feição que passa do quadro vira aviso', async () => {
  const pdf = async escala => { const r = await gerar(conf(lay([{ tipo: 'mapa', x: 10, y: 130, l: 80, a: 80, escala }])), { valores: {}, imagens: new Map(), mapa: { feicao: QUAD, vizinhas: [], vias: [] }, titulo: 'x' }); return [r.avisos.length, (await pdfParse(r.pdf)).text.replace(/\s+/g, '')]; };
  const [a, t] = await pdf(1000); assert.strictEqual(a, 0); assert.ok(t.includes('Escala1:1.000')); assert.strictEqual((await pdf(100))[0], 1);
});
test('layout: cantos maiores que o elemento e margens que tomam a folha são recusados', () => {
  erro(() => conf(lay([T('a', { raio: 11 })])), 'raio'); conf(lay([T('a', { raio: 10 })]));
  const m = (topo, direita, baixo, esquerda) => () => conf(lay([T('a', { l: 50 })], { pagina: { formato: 'A5', margem: { topo, direita, baixo, esquerda } } })); erro(m(10, 74, 10, 74), 'margens'); erro(() => conf(lay([T('a', { l: 50 })], { pagina: { formato: 'A5', orientacao: 'paisagem', margem: { topo: 74, baixo: 74 } } })), 'margens'); m(10, 73, 10, 74)();
});

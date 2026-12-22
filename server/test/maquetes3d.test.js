/**
 * Maquete digital (F060) — regras (node --test). Sem banco: as rotas são conferidas no teste de API contra o banco local.
 * Os arquivos GLB daqui são montados no próprio teste (cabeçalho, bloco JSON e bloco BIN da especificação glTF 2.0).
 */
const test = require('node:test');
const assert = require('node:assert');
const M = require('../maquetes3d');

const pad = (b, c) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, c)]);
function glb(json, bin, opc) {
  opc = opc || {};
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20), b = bin ? pad(bin, 0) : null;
  const ch = (dados, tipo) => { const h = Buffer.alloc(8); h.writeUInt32LE(dados.length, 0); h.writeUInt32LE(tipo, 4); return Buffer.concat([h, dados]); };
  const corpo = Buffer.concat([ch(j, opc.tipoJson || 0x4E4F534A)].concat(b ? [ch(b, 0x004E4942)] : []));
  const cab = Buffer.alloc(12); cab.write(opc.magia || 'glTF', 0, 'latin1'); cab.writeUInt32LE(opc.versao || 2, 4); cab.writeUInt32LE(opc.total || 12 + corpo.length, 8);
  return Buffer.concat([cab, corpo]);
}
const tri = () => {                                   // um triângulo: 3 vértices, sem índices
  const bin = Buffer.alloc(36); [0, 0, 0, 1, 0, 0, 0, 0, 1].forEach((v, i) => bin.writeFloatLE(v, i * 4));
  return { json: { asset: { version: '2.0', generator: 'teste' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 0, 1] }] }, bin };
};
const com = f => { const t = tri(); f(t.json); return glb(t.json, t.bin); };

test('GLB válido: o que é lido do arquivo', () => {
  const t = tri(), i = M.lerGlb(glb(t.json, t.bin));
  assert.deepStrictEqual(i, { gerador: 'teste', malhas: 1, nos: 1, materiais: 0, texturas: 0, triangulos: 1, binario_bytes: 36, extensoes: [], compressao: [] });
  const d = M.lerGlb(com(j => { j.extensionsUsed = ['KHR_draco_mesh_compression', 'EXT_inventada']; j.extensionsRequired = ['KHR_draco_mesh_compression']; }));
  assert.deepStrictEqual(d.compressao, ['KHR_draco_mesh_compression'], 'Draco é aceito; extensão só "usada" (não obrigatória) não impede');
  assert.strictEqual(M.lerGlb(com(j => { j.images = [{ uri: 'data:image/png;base64,AAAA' }]; })).malhas, 1, 'imagem embutida (data:) é aceita');
  assert.strictEqual(M.lerGlb(glb(tri().json, null)).binario_bytes, 0, 'sem bloco BIN');
  assert.strictEqual(M.lerGlb(com(j => { j.meshes[0].primitives[0].mode = 1; })).triangulos, 0, 'linhas não contam triângulos');
});

test('GLB recusado, com a razão', () => {
  const t = tri(), ok = glb(t.json, t.bin);
  const casos = [
    [Buffer.from('nao e glb nem de longe, so texto'), 415, /não é GLB/],
    [glb(t.json, t.bin, { magia: 'glTx' }), 415, /não é GLB/],
    [glb(t.json, t.bin, { versao: 1 }), 422, /versão 1/],
    [ok.subarray(0, ok.length - 4), 422, /incompleto/],
    [glb(t.json, t.bin, { total: ok.length + 4 }), 422, /incompleto/],
    [glb(t.json, t.bin, { tipoJson: 0x004E4942 }), 422, /bloco JSON/],
    [com(j => { j.asset.version = '1.0'; }), 422, /glTF 2.0/],
    [com(j => { delete j.asset; }), 422, /glTF 2.0/],
    [com(j => { j.extensionsRequired = ['KHR_texture_basisu']; }), 422, /KTX2/],
    [com(j => { j.extensionsRequired = ['EXT_inventada', 'KHR_draco_mesh_compression']; }), 422, /não desenha: EXT_inventada$/],
    [com(j => { j.buffers.push({ byteLength: 4, uri: 'dados.bin' }); }), 422, /arquivo externo \(dados\.bin\)/],
    [com(j => { j.images = [{ uri: 'http://x.invalid/t.png' }]; }), 422, /arquivo externo/],
    [com(j => { delete j.meshes; }), 422, /nenhuma malha/],
    [com(j => { j.meshes = []; }), 422, /nenhuma malha/],
  ];
  casos.forEach(([b, st, re], i) => assert.throws(() => M.lerGlb(b), e => e.status === st && re.test(e.message), 'caso ' + i));
  const j = Buffer.alloc(8, 0x20); j.write('{x', 0);
  const ruim = Buffer.concat([Buffer.from('glTF'), Buffer.from([2, 0, 0, 0, 28, 0, 0, 0, 8, 0, 0, 0]), Buffer.from([0x4A, 0x53, 0x4F, 0x4E]), j]);
  assert.throws(() => M.lerGlb(ruim), /JSON do arquivo GLB é inválido/);
});

test('extensões aceitas: as do GLTFLoader do three.js 0.188.0, menos KTX2 e glTF 1.0', () => {
  assert.strictEqual(M.EXTENSOES_ACEITAS.size, 22);
  ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_materials_unlit', 'KHR_mesh_quantization'].forEach(x => assert.ok(M.EXTENSOES_ACEITAS.has(x), x));
  ['KHR_texture_basisu', 'KHR_binary_glTF'].forEach(x => assert.ok(!M.EXTENSOES_ACEITAS.has(x), x));
});

test('maquete: nome, acesso e perfis', () => {
  assert.deepStrictEqual(M.conferirMaquete({ nome: '  Centro   histórico ', descricao: ' ', acesso: 'perfis', perfis: ['7', 3, 7] }),
    { nome: 'Centro histórico', descricao: null, acesso: 'perfis', perfis: [3, 7] });
  assert.deepStrictEqual(M.conferirMaquete({ acesso: 'todos' }, true), { acesso: 'todos' });
  [[{ nome: 'x', acesso: 'todos' }, /2 a 120/], [{ nome: 'x'.repeat(121), acesso: 'todos' }, /2 a 120/], [{ nome: 'Ok', acesso: 'publico' }, /acesso inválido/],
   [{ nome: 'Ok', acesso: 'todos', perfis: [0] }, /perfis inválida/], [{ nome: 'Ok', acesso: 'todos', perfis: 'abc' }, /perfis inválida/],
   [{ nome: 'Ok', acesso: 'todos', perfis: Array.from({ length: 101 }, (_, i) => i + 1) }, /perfis inválida/],
   [{ nome: 'Ok', acesso: 'todos', descricao: 'd'.repeat(1001) }, /1000/]].forEach(([b, re]) => assert.throws(() => M.conferirMaquete(b), re));
  assert.deepStrictEqual(M.conferirMaquete({ nome: 'Ok', acesso: 'todos' }).perfis, [], 'sem perfis: lista vazia');
});

test('elemento: posição e atributos de posicionamento (altura, escala, rumo, inclinação, rotação)', () => {
  assert.deepStrictEqual(M.conferirElemento({ nome: 'Torre', lon: '-51,3', lat: -29.2, altura_m: '12,345', escala: '0,5', rumo_graus: -90, inclinacao_graus: 10, rotacao_graus: -180, ancora: 'origem', visivel: false }),
    { nome: 'Torre', lon: -51.3, lat: -29.2, altura_m: 12.35, escala: 0.5, rumo_graus: 270, inclinacao_graus: 10, rotacao_graus: -180, ancora: 'origem', visivel: false });
  assert.deepStrictEqual([360, 725, -0.004, 359.999, 0].map(M.conferirRumo), [0, 5, 0, 0, 0], 'rumo de 0 a 360 (exclusive)');
  assert.deepStrictEqual(M.conferirElemento({ escala: 2 }, true), { escala: 2 });
  [[{ altura_m: 9001 }, /altura/], [{ altura_m: -501 }, /altura/], [{ escala: 0 }, /escala/], [{ escala: 1001 }, /escala/], [{ inclinacao_graus: 91 }, /inclinação/],
   [{ rotacao_graus: 181 }, /rotação/], [{ rumo_graus: 'x' }, /rumo/], [{ ancora: 'meio' }, /referência/], [{ visivel: 'sim' }, /visível/],
   [{ lon: -51 }, /longitude e a latitude juntas/], [{ lon: 181, lat: 0 }, /longitude/], [{ nome: '' }, /1 a 120/]].forEach(([b, re]) => assert.throws(() => M.conferirElemento(b, true), re));
  assert.throws(() => M.conferirElemento({ escala: '0,0000004' }, true), /escala/);
  assert.strictEqual(M.conferirElemento({ escala: '0,001' }, true).escala, 0.001);
});

test('quem vê a maquete (Planalto nº 237)', () => {
  const todos = { acesso: 'todos', perfis: [] }, restrita = { acesso: 'perfis', perfis: ['5', 9] };
  const comum = { admin: false, gravar: false, perfil: null }, p5 = { admin: false, gravar: false, perfil: { id: 5 } }, p6 = { admin: false, gravar: false, perfil: { id: 6 } };
  assert.deepStrictEqual([comum, p5, p6].map(a => M.podeVer(todos, a)), [true, true, true]);
  assert.deepStrictEqual([comum, p5, p6, { admin: true, gravar: true, perfil: null }, { admin: false, gravar: true, perfil: { id: 6 } }].map(a => M.podeVer(restrita, a)),
    [false, true, false, true, true]);
});

test('bordas do GLB e dos atributos', () => {
  const t = tri(), ok = glb(t.json, t.bin);
  assert.throws(() => M.lerGlb(Buffer.concat([Buffer.from('glTF'), Buffer.from([2, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0])])), e => e.status === 415, 'arquivo curto demais');
  assert.throws(() => M.lerGlb(glb(t.json, t.bin, { total: ok.length - 4 })), /incompleto/, 'tamanho do cabeçalho menor que o arquivo');
  const comInd = tri(); comInd.json.meshes[0].primitives[0].indices = 1; comInd.json.accessors.push({ bufferView: 0, componentType: 5125, count: 6, type: 'SCALAR' });
  assert.strictEqual(M.lerGlb(glb(comInd.json, comInd.bin)).triangulos, 2, 'com índices, conta os índices');
  const extra = Buffer.concat([ok, (() => { const h = Buffer.alloc(12); h.writeUInt32LE(4, 0); h.writeUInt32LE(0x12345678, 4); return h; })()]);
  extra.writeUInt32LE(extra.length, 8);
  const semBin = glb(t.json, null), outro = Buffer.concat([semBin, (() => { const h = Buffer.alloc(12); h.writeUInt32LE(4, 0); h.writeUInt32LE(0x12345678, 4); return h; })()]);
  outro.writeUInt32LE(outro.length, 8);
  assert.strictEqual(M.lerGlb(outro).binario_bytes, 0, 'segundo bloco que não é BIN não conta');
  assert.strictEqual(M.lerGlb(extra).binario_bytes, 36);
  assert.strictEqual(M.conferirPosicao(-51, 90.5), null);
  assert.deepStrictEqual(M.conferirPosicao(-180, -90), { lon: -180, lat: -90 });
  assert.throws(() => M.conferirElemento({ inclinacao_graus: -90.5 }, true), /inclinação/);
  assert.throws(() => M.conferirElemento({ lat: -29 }, true), /juntas/);
  assert.strictEqual(M.conferirElemento({ escala: '0,1234567' }, true).escala, 0.123457);
});

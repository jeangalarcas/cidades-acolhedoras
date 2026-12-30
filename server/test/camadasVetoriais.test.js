// Camadas vetoriais do município (F035: Luiziana nº 48 a 51, Treze de Maio nº 67 a 70) — regras, sem banco e sem rede
const test = require('node:test');
const assert = require('node:assert');
const C = require('../camadasVetoriais');

test('propriedades da camada: nome de 2 a 120, descrição até 1.000', () => {
  assert.deepStrictEqual(C.conferirCamada({ nome: '  Rede   de água \n', descricao: '  trechos  ' }), { nome: 'Rede de água', descricao: 'trechos' });
  assert.deepStrictEqual(C.conferirCamada({ nome: 'ab' }), { nome: 'ab', descricao: null });
  assert.strictEqual(C.conferirCamada({ nome: 'x'.repeat(120), descricao: 'd'.repeat(1000) }).descricao.length, 1000);
  assert.strictEqual(C.conferirCamada({ nome: 'ab', descricao: '   ' }).descricao, null);
  for (const c of [null, undefined, 'texto', [], {}, { nome: 'a' }, { nome: ' a ' }, { nome: 'x'.repeat(121) }]) assert.throws(() => C.conferirCamada(c), { status: 400, message: /2 a 120/ });
  assert.throws(() => C.conferirCamada({ nome: 'ab', descricao: 'd'.repeat(1001) }), { status: 400, message: /1\.000/ });
});

test('arquivo de origem: só o nome, sem pasta, até 200', () => {
  assert.strictEqual(C.conferirArquivo('C:\\dados\\rede.geojson'), 'rede.geojson');
  assert.strictEqual(C.conferirArquivo('/tmp/a/b/rede.zip'), 'rede.zip');
  assert.strictEqual(C.conferirArquivo('  rede  agua.geojson '), 'rede agua.geojson');
  assert.strictEqual(C.conferirArquivo(null), null);
  assert.strictEqual(C.conferirArquivo('pasta/'), null);
  assert.strictEqual(C.conferirArquivo('y'.repeat(300)).length, 200);
});

test('feição: tipos aceitos, coordenadas em graus e limite de vértices', () => {
  const p = C.conferirFeicao({ type: 'Feature', geometry: { type: 'Point', coordinates: [-51.4, -29.2, 700] }, properties: { a: 1 } });
  assert.deepStrictEqual(p, { geo: '{"type":"Point","coordinates":[-51.4,-29.2]}', tipo: 'ponto', propriedades: { a: 1 } });          // a altitude sai
  // só o tipo e as coordenadas seguem para o banco: "bbox", "crs" e o que mais vier na geometria ficam de fora
  assert.strictEqual(C.conferirFeicao({ geometry: { type: 'LineString', bbox: [0, 0, 1, 1], crs: { x: 1 }, coordinates: [[-51, -29, 5, 'm'], [-51.1, -29.1]] } }).geo, '{"type":"LineString","coordinates":[[-51,-29],[-51.1,-29.1]]}');
  const tipos = { Point: [[-51, -29], 'ponto'], MultiPoint: [[[-51, -29]], 'ponto'], LineString: [[[-51, -29], [-51.1, -29.1]], 'linha'], MultiLineString: [[[[-51, -29], [-51.1, -29.1]]], 'linha'],
    Polygon: [[[[-51, -29], [-51.1, -29], [-51.1, -29.1], [-51, -29]]], 'poligono'], MultiPolygon: [[[[[-51, -29], [-51.1, -29], [-51.1, -29.1], [-51, -29]]]], 'poligono'] };
  for (const t of Object.keys(tipos)) assert.strictEqual(C.conferirFeicao({ geometry: { type: t, coordinates: tipos[t][0] } }).tipo, tipos[t][1]);
  assert.deepStrictEqual(C.conferirFeicao({ geometry: { type: 'Point', coordinates: [-180, 90] } }).propriedades, {});
  for (const f of [null, undefined, 'x', [], 7]) assert.deepStrictEqual(C.conferirFeicao(f), { erro: 'feição vazia' });
  for (const f of [{}, { geometry: null }, { geometry: 'x' }]) assert.deepStrictEqual(C.conferirFeicao(f), { erro: 'feição sem geometria' });
  assert.deepStrictEqual(C.conferirFeicao({ geometry: { type: 'GeometryCollection', geometries: [] } }), { erro: 'tipo de geometria não aceito: GeometryCollection' });
  assert.match(C.conferirFeicao({ geometry: { type: 'Circulo'.repeat(20), coordinates: [] } }).erro, /^tipo de geometria não aceito: .{40}$/);
  for (const co of [[-180.01, 0], [180.01, 0], [0, -90.01], [0, 90.01], [1], [], ['a', 2], [1, 'a'], ['1', 2], [1, '2'], [NaN, 2], [1, NaN], [Infinity, 2], [1, Infinity], [null, 2], [1, null], [[1, 2]], 'x', null, undefined, 7, {}])
    assert.match(C.conferirFeicao({ geometry: { type: 'Point', coordinates: co } }).erro, /malformadas ou fora da faixa/, JSON.stringify(co));
  assert.match(C.conferirFeicao({ geometry: { type: 'LineString', coordinates: [[-51, -29], [500000, 6700000]] } }).erro, /fora da faixa/);      // arquivo em metros (UTM) não entra
  assert.deepStrictEqual(C.conferirFeicao({ geometry: { type: 'LineString', coordinates: [] } }), { erro: 'geometria sem vértices' });
  assert.deepStrictEqual(C.conferirFeicao({ geometry: { type: 'MultiPolygon', coordinates: [[[]], []] } }), { erro: 'geometria sem vértices' });
  // as listas têm de ter a profundidade do tipo: um a mais ou um a menos é arquivo malformado
  const par = [-51, -29], ERRADAS = { Point: [[par]], MultiPoint: [par, [[par]]], LineString: [par, [[par, par]]], MultiLineString: [[par, par], [[[par, par]]]], Polygon: [[par, par], [[[par, par]]]], MultiPolygon: [[[par, par]], [[[[par, par]]]]] };
  for (const t of Object.keys(ERRADAS)) for (const co of ERRADAS[t]) assert.match(C.conferirFeicao({ geometry: { type: t, coordinates: co } }).erro, /malformadas/, t + ' ' + JSON.stringify(co));
  const linha = n => ({ geometry: { type: 'LineString', coordinates: Array.from({ length: n }, (_, i) => [-51 + i * 1e-6, -29]) } });
  assert.strictEqual(C.conferirFeicao(linha(C.MAX_VERTICES)).tipo, 'linha');
  assert.deepStrictEqual(C.conferirFeicao(linha(C.MAX_VERTICES + 1)), { erro: 'mais de 20.000 vértices na feição' });
});

test('atributos: valores simples ficam, listas e objetos viram texto, limites de quantidade e tamanho', () => {
  assert.deepStrictEqual(C.conferirPropriedades(null), { valores: {} });
  assert.deepStrictEqual(C.conferirPropriedades(undefined), { valores: {} });
  assert.deepStrictEqual(C.conferirPropriedades({ a: 1, b: 'x', c: true, d: false, e: null, f: [1, 2], g: { h: 1 }, i: NaN, j: 0, k: '' }).valores,
    { a: 1, b: 'x', c: true, d: false, e: null, f: '[1,2]', g: '{"h":1}', i: null, j: 0, k: '' });
  assert.deepStrictEqual(C.conferirPropriedades({ '  nome   do campo ': 1, '   ': 2 }).valores, { 'nome do campo': 1 });
  assert.strictEqual(Object.keys(C.conferirPropriedades({ ['c'.repeat(90)]: 1 }).valores)[0].length, 60);
  assert.strictEqual(C.conferirPropriedades({ t: 'z'.repeat(C.MAX_TEXTO + 5) }).valores.t.length, C.MAX_TEXTO);
  assert.strictEqual(C.conferirPropriedades({ t: Array(3000).fill(1) }).valores.t.length, C.MAX_TEXTO);
  for (const p of ['texto', 7, [1], true]) assert.deepStrictEqual(C.conferirPropriedades(p), { erro: 'os atributos da feição não são um objeto' });
  const muitos = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ['c' + i, i]));
  assert.strictEqual(Object.keys(C.conferirPropriedades(muitos(C.MAX_CAMPOS)).valores).length, 80);
  assert.deepStrictEqual(C.conferirPropriedades(muitos(C.MAX_CAMPOS + 1)), { erro: 'mais de 80 atributos na feição' });
  // um atributo do arquivo chamado "erro" não é confundido com recusa
  assert.deepStrictEqual(C.conferirFeicao({ geometry: { type: 'Point', coordinates: [-51, -29] }, properties: { erro: 'campo do arquivo' } }).propriedades, { erro: 'campo do arquivo' });
  assert.deepStrictEqual(C.conferirFeicao({ geometry: { type: 'Point', coordinates: [-51, -29] }, properties: [1] }), { erro: 'os atributos da feição não são um objeto' });
});

test('tipo da camada pelas contagens e lista de campos sem repetir', () => {
  assert.strictEqual(C.geometriaDe({ ponto: 3, linha: 0, poligono: 0 }), 'ponto');
  assert.strictEqual(C.geometriaDe({ ponto: 0, linha: 2, poligono: 0 }), 'linha');
  assert.strictEqual(C.geometriaDe({ poligono: 1 }), 'poligono');
  assert.strictEqual(C.geometriaDe({ ponto: 1, poligono: 1 }), 'mista');
  assert.strictEqual(C.geometriaDe({ ponto: 0, linha: 0, poligono: 0 }), 'mista');
  assert.strictEqual(C.geometriaDe({ mista: 4, outro: 2 }), 'mista');
  assert.strictEqual(C.geometriaDe(null), 'mista');
  assert.strictEqual(C.geometriaDe({ linha: 1, outro: 9 }), 'linha');
  assert.strictEqual(C.geometriaDe({ ponto: 1, linha: 1, poligono: 1 }), 'mista');
  assert.deepStrictEqual(C.juntarCampos(['a'], [{ b: 1, a: 2 }, null, { c: 3, b: 4 }]), ['a', 'b', 'c']);
  assert.deepStrictEqual(C.juntarCampos(null, [{ z: 1 }, { a: 1 }]), ['z', 'a']);
  assert.deepStrictEqual(C.juntarCampos(['a', 7, null, 'b'], []), ['a', 'b']);
  const cheio = Array.from({ length: C.MAX_CAMPOS }, (_, i) => 'c' + i);
  assert.deepStrictEqual(C.juntarCampos(cheio, [{ novo: 1 }]), cheio);
  assert.strictEqual(C.juntarCampos(cheio.slice(0, 79), [{ n1: 1, n2: 2 }]).length, 80);
  assert.strictEqual(C.juntarCampos(cheio.concat(['a', 'b']), []).length, 80);
});

test('motivo da exclusão, nome do arquivo exportado e área', () => {
  assert.strictEqual(C.conferirMotivo('  camada   errada '), 'camada errada');
  assert.strictEqual(C.conferirMotivo('m'.repeat(300)).length, 300);
  for (const m of [null, undefined, '', 'abcd', '  abcd  ', 'm'.repeat(301)]) assert.throws(() => C.conferirMotivo(m), { status: 400, message: /5 a 300/ });
  assert.strictEqual(C.nomeArquivo('Rede de Água (2026)'), 'Rede_de_Agua_2026.geojson');
  assert.strictEqual(C.nomeArquivo('ção'), 'cao.geojson');
  assert.strictEqual(C.nomeArquivo('!!!'), 'camada.geojson');
  assert.strictEqual(C.nomeArquivo(null), 'camada.geojson');
  assert.strictEqual(C.nomeArquivo('n'.repeat(90)), 'n'.repeat(60) + '.geojson');
  assert.strictEqual(C.nomeArquivo('a"b\r\nc/d'), 'a_b_c_d.geojson');                       // nada que quebre o cabeçalho do download
  assert.strictEqual(C.conferirBbox(undefined), null);
  assert.strictEqual(C.conferirBbox(''), null);
  assert.deepStrictEqual(C.conferirBbox('-51.5,-29.3,-51.4,-29.2'), [-51.5, -29.3, -51.4, -29.2]);
  assert.deepStrictEqual(C.conferirBbox('-180,-90,180,90'), [-180, -90, 180, 90]);
  for (const b of ['1,2,3', '1,2,3,4,5', 'a,2,3,4', '-51,-29,-52,-28', '-51,-29,-51,-28', '-51,-28,-50,-29', '-51,-28,-50,-28', '-181,0,1,1', '0,0,181,1', '0,-91,1,1', '0,0,1,91'])
    assert.throws(() => C.conferirBbox(b), { status: 400, message: /área inválida/ }, b);
});

test('publicação: estados aceitos, visibilidade inicial e só o que veio no pedido', () => {
  assert.deepStrictEqual(C.ESTADOS, ['rascunho', 'pendente', 'privado', 'publicado']);
  assert.deepStrictEqual(C.ESTADOS_DO_LEITOR, ['privado', 'publicado']);
  for (const b of [null, undefined, 'x', {}, { nome: 'ab' }]) assert.deepStrictEqual(C.conferirPublicacao(b), {});
  for (const e of C.ESTADOS) assert.deepStrictEqual(C.conferirPublicacao({ estado: e }), { estado: e });
  assert.deepStrictEqual(C.conferirPublicacao({ visivel_inicial: true }), { visivel_inicial: true });
  assert.deepStrictEqual(C.conferirPublicacao({ visivel_inicial: false, estado: 'publicado', outra: 1 }), { estado: 'publicado', visivel_inicial: false });
  for (const e of ['Publicado', 'publico', '', null, 1, ['publicado']]) assert.throws(() => C.conferirPublicacao({ estado: e }), { status: 400, message: /estado de publicação inválido \(rascunho, pendente, privado, publicado\)/ });
  for (const v of ['true', 1, 0, null, 'sim']) assert.throws(() => C.conferirPublicacao({ visivel_inicial: v }), { status: 400, message: /verdadeiro ou falso/ });
});

test('faixas de zoom (F037): inteiros de 0 a 24, vazio para não limitar, e só o que veio no pedido', () => {
  assert.strictEqual(C.ZOOM_MAX, 24);
  for (const b of [null, undefined, 'x', {}, { nome: 'ab', zoom: 3 }]) assert.deepStrictEqual(C.conferirZoom(b), {});
  assert.deepStrictEqual(C.conferirZoom({ zoom_min: 0, zoom_max: 24, zoom_fonte_min: 10, zoom_fonte_max: 16, outra: 1 }), { zoom_min: 0, zoom_max: 24, zoom_fonte_min: 10, zoom_fonte_max: 16 });
  assert.deepStrictEqual(C.conferirZoom({ zoom_max: null }), { zoom_max: null });
  assert.deepStrictEqual(C.conferirZoom({ zoom_fonte_min: null, zoom_min: 12 }), { zoom_min: 12, zoom_fonte_min: null });
  for (const k of ['zoom_min', 'zoom_max', 'zoom_fonte_min', 'zoom_fonte_max'])
    for (const v of [-1, 25, 12.5, '12', '', true, [12], {}, NaN, Infinity])
      assert.throws(() => C.conferirZoom({ [k]: v }), { status: 400, message: 'zoom inválido: número inteiro de 0 a 24, ou vazio para não limitar' }, k + ' = ' + String(v));
});

test('faixas de zoom: o que veio se junta ao que está gravado, e o mínimo não passa do máximo', () => {
  const VAZIO = { zoom_min: null, zoom_max: null, zoom_fonte_min: null, zoom_fonte_max: null };
  assert.deepStrictEqual(C.juntarZoom({}, {}), VAZIO);
  assert.deepStrictEqual(C.juntarZoom({ zoom_min: 12, zoom_max: 18, zoom_fonte_min: 10, zoom_fonte_max: 16 }, {}), { zoom_min: 12, zoom_max: 18, zoom_fonte_min: 10, zoom_fonte_max: 16 });
  assert.deepStrictEqual(C.juntarZoom({ zoom_min: 12, zoom_max: 18, zoom_fonte_min: 10, zoom_fonte_max: 16 }, { zoom_max: null, zoom_fonte_min: 0 }), { zoom_min: 12, zoom_max: null, zoom_fonte_min: 0, zoom_fonte_max: 16 });
  assert.deepStrictEqual(C.juntarZoom({ zoom_min: '12', zoom_max: undefined }, { zoom_max: 12 }), { zoom_min: 12, zoom_max: 12, zoom_fonte_min: null, zoom_fonte_max: null });       // o banco pode devolver texto; iguais valem
  assert.deepStrictEqual(C.juntarZoom({ zoom_min: 0, zoom_fonte_max: 0 }, {}), { zoom_min: 0, zoom_max: null, zoom_fonte_min: null, zoom_fonte_max: 0 });       // zero é um zoom, não é "vazio"
  assert.deepStrictEqual(C.juntarZoom({ zoom_min: 13, zoom_fonte_min: 9 }, {}), { zoom_min: 13, zoom_max: null, zoom_fonte_min: 9, zoom_fonte_max: null });       // só o mínimo: nada a comparar
  assert.deepStrictEqual(C.juntarZoom({ zoom_max: 3, zoom_fonte_max: 4 }, {}), { zoom_min: null, zoom_max: 3, zoom_fonte_min: null, zoom_fonte_max: 4 });          // só o máximo
  // as duas faixas são independentes: a dos dados pode começar depois da do desenho
  assert.deepStrictEqual(C.juntarZoom({}, { zoom_min: 5, zoom_max: 8, zoom_fonte_min: 10, zoom_fonte_max: 12 }), { zoom_min: 5, zoom_max: 8, zoom_fonte_min: 10, zoom_fonte_max: 12 });
  const CAM = { status: 400, message: 'o zoom mínimo da camada não pode ser maior que o máximo' }, FON = { status: 400, message: 'o zoom mínimo da fonte de dados não pode ser maior que o máximo' };
  assert.throws(() => C.juntarZoom({}, { zoom_min: 13, zoom_max: 12 }), CAM);
  assert.throws(() => C.juntarZoom({ zoom_max: 12 }, { zoom_min: 13 }), CAM);          // contra o que já estava gravado
  assert.throws(() => C.juntarZoom({ zoom_min: 13 }, { zoom_max: 12 }), CAM);
  assert.throws(() => C.juntarZoom({}, { zoom_fonte_min: 13, zoom_fonte_max: 12 }), FON);
  assert.throws(() => C.juntarZoom({ zoom_fonte_max: 12 }, { zoom_fonte_min: 13 }), FON);
  assert.throws(() => C.juntarZoom({ zoom_fonte_min: 1 }, { zoom_fonte_max: 0 }), FON);
});

test('faixas de zoom: a da fonte de dados fica no estilo da camada, sem mexer no resto dele', () => {
  assert.deepStrictEqual(C.zoomFonte({ fonte: { zoom_min: 10, zoom_max: 16 }, cor: '#123' }), { zoom_fonte_min: 10, zoom_fonte_max: 16 });
  assert.deepStrictEqual(C.zoomFonte({ fonte: { zoom_min: 0 } }), { zoom_fonte_min: 0, zoom_fonte_max: null });
  for (const e of [null, undefined, {}, 'x', [], { fonte: null }, { fonte: 'x' }, { fonte: { zoom_min: '10', zoom_max: 12.5 } }, { fonte: { zoom_min: -1, zoom_max: 25 } }])
    assert.deepStrictEqual(C.zoomFonte(e), { zoom_fonte_min: null, zoom_fonte_max: null }, JSON.stringify(e));
  const antes = { cor: '#123', fonte: { zoom_min: 1, zoom_max: 2 } };
  assert.deepStrictEqual(C.estiloComFonte(antes, { zoom_fonte_min: 10, zoom_fonte_max: null }), { cor: '#123', fonte: { zoom_min: 10, zoom_max: null } });
  assert.deepStrictEqual(antes, { cor: '#123', fonte: { zoom_min: 1, zoom_max: 2 } });          // o objeto recebido não é alterado
  assert.deepStrictEqual(C.estiloComFonte(antes, { zoom_fonte_min: null, zoom_fonte_max: 0 }), { cor: '#123', fonte: { zoom_min: null, zoom_max: 0 } });
  assert.deepStrictEqual(C.estiloComFonte(antes, { zoom_fonte_min: null, zoom_fonte_max: null }), { cor: '#123' });          // sem faixa, a chave sai
  for (const e of [null, undefined, 'x', [1]]) assert.deepStrictEqual(C.estiloComFonte(e, { zoom_fonte_min: 3, zoom_fonte_max: 4 }), { fonte: { zoom_min: 3, zoom_max: 4 } });
  assert.deepStrictEqual(C.estiloComFonte({}, { zoom_fonte_min: null, zoom_fonte_max: null }), {});
});

test('nomes de apresentação dos campos (F038): por chave da camada, sem mudar as chaves; vazio tira', () => {
  const CAMPOS = ['nome', 'cod_uso', 'area m2'];
  assert.strictEqual(C.conferirNomes(undefined, CAMPOS), undefined);          // não veio no pedido: fica como está
  assert.deepStrictEqual(C.conferirNomes({}, CAMPOS), {});
  assert.deepStrictEqual(C.conferirNomes({ cod_uso: '  Uso   do solo ', 'area m2': 'Área (m²)' }, CAMPOS), { cod_uso: 'Uso do solo', 'area m2': 'Área (m²)' });
  assert.deepStrictEqual(C.conferirNomes({ nome: '', cod_uso: null, 'area m2': '   ' }, CAMPOS), {});
  assert.strictEqual(C.conferirNomes({ nome: 'x'.repeat(80) }, CAMPOS).nome.length, 80);
  const FORMA = { status: 400, message: 'os nomes de apresentação vêm como { chave do campo: nome }' };
  for (const v of [null, 'x', 1, true, [], [['nome', 'N']]]) assert.throws(() => C.conferirNomes(v, CAMPOS), FORMA, JSON.stringify(v));
  assert.throws(() => C.conferirNomes({ nome: 'Nome', outra: 'X' }, CAMPOS), { status: 400, message: 'campo desconhecido nesta camada: outra' });
  assert.throws(() => C.conferirNomes({ Nome: 'X' }, CAMPOS), { status: 400, message: 'campo desconhecido nesta camada: Nome' });          // a chave é exata
  assert.throws(() => C.conferirNomes({ ['k'.repeat(100)]: 'X' }, CAMPOS), { status: 400, message: 'campo desconhecido nesta camada: ' + 'k'.repeat(60) });
  const TEXTO = { status: 400, message: 'o nome de apresentação é um texto de até 80 caracteres' };
  for (const v of [1, true, {}, ['a'], 'x'.repeat(81)]) assert.throws(() => C.conferirNomes({ nome: v }, CAMPOS), TEXTO, JSON.stringify(v));
});

test('nomes de apresentação: ficam no estilo da camada, sem mexer no resto dele', () => {
  assert.deepStrictEqual(C.nomesDe({ nomes: { a: 'A', b: 'B' }, cor: '#123' }), { a: 'A', b: 'B' });
  for (const e of [null, undefined, {}, 'x', [], { nomes: null }, { nomes: 'x' }, { nomes: ['A'] }]) assert.deepStrictEqual(C.nomesDe(e), {}, JSON.stringify(e));
  assert.deepStrictEqual(C.nomesDe({ nomes: { a: 'A', b: 1, c: '', d: null, e: { x: 1 } } }), { a: 'A' });          // o que não for texto com conteúdo não vale
  const antes = { cor: '#123', fonte: { zoom_min: 1, zoom_max: 2 }, nomes: { a: 'A' } };
  assert.deepStrictEqual(C.estiloComNomes(antes, { b: 'B' }), { cor: '#123', fonte: { zoom_min: 1, zoom_max: 2 }, nomes: { b: 'B' } });
  assert.deepStrictEqual(antes, { cor: '#123', fonte: { zoom_min: 1, zoom_max: 2 }, nomes: { a: 'A' } });          // o objeto recebido não é alterado
  assert.deepStrictEqual(C.estiloComNomes(antes, {}), { cor: '#123', fonte: { zoom_min: 1, zoom_max: 2 } });          // sem nomes, a chave sai
  for (const e of [null, undefined, 'x', [1]]) assert.deepStrictEqual(C.estiloComNomes(e, { a: 'A' }), { nomes: { a: 'A' } });
  // as duas partes do estilo convivem
  assert.deepStrictEqual(C.estiloComFonte(C.estiloComNomes({}, { a: 'A' }), { zoom_fonte_min: 3, zoom_fonte_max: null }), { nomes: { a: 'A' }, fonte: { zoom_min: 3, zoom_max: null } });
});

test('edição de atributos da feição (F038): só as chaves que vieram, que têm de ser campos da camada', () => {
  const CAMPOS = ['nome', 'n', 'ok', 'obs'], ATUAIS = { nome: 'Praça', n: 3, ok: true, fora: 'x' };
  assert.deepStrictEqual(C.alterarPropriedades(ATUAIS, { nome: 'Praça Nova' }, CAMPOS), { propriedades: { nome: 'Praça Nova', n: 3, ok: true, fora: 'x' }, mudou: true });
  assert.deepStrictEqual(ATUAIS, { nome: 'Praça', n: 3, ok: true, fora: 'x' });          // o objeto recebido não é alterado
  assert.deepStrictEqual(C.alterarPropriedades(ATUAIS, { n: 4.5, ok: false, obs: null }, CAMPOS), { propriedades: { nome: 'Praça', n: 4.5, ok: false, fora: 'x', obs: null }, mudou: true });
  assert.deepStrictEqual(C.alterarPropriedades(ATUAIS, { nome: 'Praça', n: 3 }, CAMPOS), { propriedades: ATUAIS, mudou: false });          // os mesmos valores: nada muda
  assert.strictEqual(C.alterarPropriedades(ATUAIS, { n: '3' }, CAMPOS).mudou, true);          // texto "3" não é o número 3
  assert.deepStrictEqual(C.alterarPropriedades(null, { nome: 'A' }, CAMPOS), { propriedades: { nome: 'A' }, mudou: true });
  assert.deepStrictEqual(C.alterarPropriedades(ATUAIS, { obs: { a: 1 } }, CAMPOS).propriedades.obs, '{"a":1}');          // como na importação: lista e objeto viram texto
  assert.strictEqual(C.alterarPropriedades(ATUAIS, { obs: 'x'.repeat(3000) }, CAMPOS).propriedades.obs.length, 2000);
  assert.strictEqual(C.alterarPropriedades(ATUAIS, { n: Infinity }, CAMPOS).propriedades.n, null);
  const FORMA = { status: 400, message: 'informe os atributos a alterar: { chave do campo: valor }' };
  for (const v of [null, undefined, 'x', 1, [], [{ nome: 'A' }], {}]) assert.throws(() => C.alterarPropriedades(ATUAIS, v, CAMPOS), FORMA, JSON.stringify(v));
  assert.throws(() => C.alterarPropriedades(ATUAIS, { nome: 'A', fora: 'y' }, CAMPOS), { status: 400, message: 'campo desconhecido nesta camada: fora' });          // está na feição, mas não é campo da camada
  assert.throws(() => C.alterarPropriedades(ATUAIS, { Nome: 'A' }, CAMPOS), { status: 400, message: 'campo desconhecido nesta camada: Nome' });
});

test('registro vinculado a uma feição (F038, Luiziana nº 59): identificação e atributos', () => {
  assert.deepStrictEqual(C.conferirRegistro({ rotulo: '  Unidade   101 ', dados: { ' area ': 55.3, uso: 'residencial', ok: true, vazio: null, '': 'x', lista: [1, 'a'] } }),
    { rotulo: 'Unidade 101', dados: { area: 55.3, uso: 'residencial', ok: true, lista: '[1,"a"]' } });          // atributo sem valor não entra no registro
  assert.deepStrictEqual(C.conferirRegistro({ rotulo: 101 }), { rotulo: '101', dados: {} });
  assert.deepStrictEqual(C.conferirRegistro({ rotulo: 'A', dados: null }), { rotulo: 'A', dados: {} });
  assert.strictEqual(C.conferirRegistro({ rotulo: 'x'.repeat(120) }).rotulo.length, 120);
  assert.strictEqual(C.conferirRegistro({ rotulo: 'A', dados: { t: 'x'.repeat(3000) } }).dados.t.length, 2000);
  assert.strictEqual(Object.keys(C.conferirRegistro({ rotulo: 'A', dados: { ['k'.repeat(70)]: 1 } }).dados)[0].length, 60);
  const ROT = { status: 400, message: 'a identificação do registro tem de 1 a 120 caracteres' };
  for (const v of [null, undefined, 'x', [], {}, { rotulo: '' }, { rotulo: '   ' }, { rotulo: null }, { rotulo: 'x'.repeat(121) }, { rotulo: { a: 1 } }, { rotulo: ['A'] }, { rotulo: true }])
    assert.throws(() => C.conferirRegistro(v), ROT, JSON.stringify(v));
  const DAD = { status: 400, message: 'os atributos do registro vêm como { chave: valor }, com até 80 chaves' };
  const muitas = {}, oitenta = {};
  for (let i = 0; i < 81; i++) { muitas['c' + i] = i; if (i < 80) oitenta['c' + i] = i; }
  for (const v of ['x', 1, true, [], [{ a: 1 }], muitas]) assert.throws(() => C.conferirRegistro({ rotulo: 'A', dados: v }), DAD, JSON.stringify(v));
  assert.strictEqual(Object.keys(C.conferirRegistro({ rotulo: 'A', dados: oitenta }).dados).length, 80);
  assert.strictEqual(C.MAX_REGISTROS, 200);
});

test('o que mudou numa feição, para o histórico (F043, Luiziana nº 73): só os campos diferentes, antes e depois', () => {
  assert.deepStrictEqual(C.diferencas({ a: 1, b: 'x', c: null }, { a: 2, b: 'x', c: null }), { antes: { a: 1 }, depois: { a: 2 } });
  assert.deepStrictEqual(C.diferencas({ a: 1 }, { a: '1' }), { antes: { a: 1 }, depois: { a: '1' } });          // o tipo também é mudança
  assert.deepStrictEqual(C.diferencas({ a: 1 }, { b: 2 }), { antes: { a: 1 }, depois: { b: 2 } });          // campo que saiu e campo que entrou
  assert.deepStrictEqual(C.diferencas({ a: 1 }, { a: 1, b: null }), { antes: {}, depois: { b: null } });
  assert.strictEqual(C.diferencas({ a: 1, b: null }, { b: null, a: 1 }), null);          // nada mudou (a ordem das chaves não conta)
  assert.strictEqual(C.diferencas({}, {}), null);
});

test('estilo próprio da feição (F043): os seis campos, nas faixas aceitas; as cores saem em minúsculas', () => {
  const s = { cor: '#FF00aa', espessura: 2.5, traco: 'pontilhada', preench: '#000000', opacPreench: 0, raio: 5 };
  assert.deepStrictEqual(C.conferirEstilo(s), Object.assign({}, s, { cor: '#ff00aa' }));
  const recusa = (muda, texto) => assert.throws(() => C.conferirEstilo(Object.assign({}, s, muda)), e => e.status === 400 && texto.test(e.message));
  recusa({ cor: 'red' }, /cor não aceita em cor/); recusa({ preench: ['#000000'] }, /cor não aceita em preench/); recusa({ traco: 'toString' }, /traço não aceito/);
  recusa({ espessura: '2' }, /espessura \(de 0 a 12\)/); recusa({ opacPreench: 1.01 }, /opacPreench \(de 0 a 1\)/); recusa({ raio: NaN }, /raio \(de 1 a 30\)/); recusa({ raio: 0.9 }, /raio/);
  recusa({ outro: 1 }, /envie o estilo da feição/); assert.throws(() => C.conferirEstilo(null), /envie o estilo da feição: cor, espessura, traco, preench, opacPreench e raio/);
});

test('camadas territoriais (F044): o tipo e a cor ficam no estilo da camada, sem mexer no resto', () => {
  assert.deepStrictEqual(C.TERRITORIAIS.map(t => t.nome), ['Perímetro urbano', 'Faixas de domínio', 'Passeios', 'Rede de água', 'Rede de esgoto', 'Rede de drenagem', 'Rede elétrica', 'Iluminação pública', 'Ciclovias']);
  assert.deepStrictEqual([undefined, null, '', 'passeios'].map(C.conferirTerritorial), [undefined, null, null, 'passeios']);
  for (const v of ['ferrovia', 'toString', 7, ['passeios'], {}, false]) assert.throws(() => C.conferirTerritorial(v), e => e.status === 400 && /tipo de camada territorial inválido/.test(e.message));
  const e = { nomes: { a: 'A' }, territorial: 'passeios' };
  assert.deepStrictEqual([undefined, null, 'ciclovias'].map(t => C.estiloComTerritorial(e, t)), [e, { nomes: { a: 'A' } }, { nomes: { a: 'A' }, territorial: 'ciclovias' }]);
  assert.deepStrictEqual(e, { nomes: { a: 'A' }, territorial: 'passeios' });
  assert.deepStrictEqual([C.territorialDe(e), C.territorialDe({}), C.territorialDe(null), C.territorialDe({ territorial: 'outro' })],
    [{ territorial: 'passeios', cor: C.TERRITORIAIS[2].cor }].concat(Array(3).fill({ territorial: null, cor: null })));
});

test('estilos da camada (F048): o geral e os das faixas de zoom, em ordem e sem se sobrepor', () => {
  const s = { cor: '#ff00aa', espessura: 2, traco: 'solida', preench: '#000000', opacPreench: 0, raio: 5 }, f = (de, ate) => ({ de, ate, estilo: s });
  assert.deepStrictEqual(C.conferirEstilos({ geral: s, zooms: [f(11, 24), f(0, 10)] }), { geral: s, zooms: [f(0, 10), f(11, 24)] });
  assert.deepStrictEqual(C.conferirEstilos({ geral: null, zooms: [] }), { geral: null, zooms: [] });
  const recusa = (b, texto) => assert.throws(() => C.conferirEstilos(b), e => e.status === 400 && texto.test(e.message));
  for (const b of [undefined, null, {}, { zooms: [] }, { geral: null }, { geral: null, zooms: 'x' }]) recusa(b, /envie geral/);
  for (const z of [f(-1, 2), f(0, 25), f(3, 2), f(1.5, 2), f('1', 2), null]) recusa({ geral: null, zooms: [z] }, /faixa de zoom inválida/);
  recusa({ geral: null, zooms: [f(0, 10), f(10, 12)] }, /sobrepor/); recusa({ geral: null, zooms: [{ de: 1, ate: 2 }] }, /envie o estilo/); recusa({ geral: {}, zooms: [] }, /envie o estilo/);
  const e = { nomes: { a: 'A' }, geral: s, zooms: [f(0, 1)] };
  assert.deepStrictEqual(C.estiloComEstilos(e, { geral: null, zooms: [] }), { nomes: { a: 'A' } });
  assert.deepStrictEqual(C.estiloComEstilos({ nomes: { a: 'A' } }, { geral: s, zooms: [f(0, 1)] }), e);
  assert.deepStrictEqual([C.estilosDe(e), C.estilosDe({}), C.estilosDe(null)], [{ estilo_geral: s, estilos_zoom: [f(0, 1)], rotulo: null }].concat(Array(2).fill({ estilo_geral: null, estilos_zoom: [], rotulo: null })));
});

test('limites publicados', () => {
  assert.deepStrictEqual([C.MAX_CAMADAS, C.MAX_FEICOES, C.MAX_POR_CHAMADA, C.MAX_VERTICES, C.MAX_CAMPOS, C.MAX_TEXTO], [200, 50000, 500, 20000, 80, 2000]);
});

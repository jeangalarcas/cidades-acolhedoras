/**
 * SGA — Camadas vetoriais do município (F035: Luiziana nº 48 a 51, Treze de Maio nº 67 a 70) — regras.
 *
 * Uma camada é criada pela importação de um arquivo (GeoJSON; o painel também lê Shapefile .zip e o converte), fica gravada no
 * PostGIS (tabelas da migração 2026-12-25_camadas_vetoriais.sql), pode ter as propriedades alteradas (nome e descrição),
 * ser exportada e ser excluída. Cada feição pode ter registros de atributos vinculados (tabela da migração 2026-12-26_camadas_registros.sql).
 * Os limites abaixo são escolha técnica, para caber no banco e no navegador; não vêm dos editais.
 */
const MAX_CAMADAS = 200;           // camadas por município
const MAX_FEICOES = 50000;         // feições por camada
const MAX_POR_CHAMADA = 500;       // feições por envio (a importação manda o arquivo em partes)
const MAX_VERTICES = 20000;        // vértices por feição (o mesmo da importação para o cadastro)
const MAX_CAMPOS = 80;             // atributos por feição
const MAX_CHAVE = 60, MAX_TEXTO = 2000;
const MAX_NOME_CAMPO = 80;         // nome de apresentação de um campo (F038)
const MAX_REGISTROS = 200;         // registros vinculados por feição (F038, Luiziana nº 59)
const MAX_ROTULO = 120;            // identificação de um registro vinculado
const TIPOS = { Point: 'ponto', MultiPoint: 'ponto', LineString: 'linha', MultiLineString: 'linha', Polygon: 'poligono', MultiPolygon: 'poligono' };
const ESTADOS = ['rascunho', 'pendente', 'privado', 'publicado'];          // F036 (Luiziana nº 54, Treze de Maio nº 78)
const ESTADOS_DO_LEITOR = ['privado', 'publicado'];                          // o que vê quem não grava camadas; sem login (consulta pública), só 'publicado'
const ZOOM_MAX = 24;                                                         // F037: os níveis de zoom vão de 0 a 24 (o mesmo limite das colunas zoom_min e zoom_max)
const ZOOM_CHAVES = ['zoom_min', 'zoom_max', 'zoom_fonte_min', 'zoom_fonte_max'];          // desenho (Layer) e fonte de dados (Source)
const PROFUNDIDADE = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };      // listas dentro de listas até chegar ao par de coordenadas
const MAPA = require('./estiloMapa');
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const limpo = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

/** propriedades da camada: nome (2 a 120) e descrição (até 1.000) */
function conferirCamada(b) {
  const c = b && typeof b === 'object' ? b : {};
  const nome = limpo(c.nome, 200);
  if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome da camada tem de 2 a 120 caracteres');
  const d = String(c.descricao == null ? '' : c.descricao).trim();
  if (d.length > 1000) throw erroHttp(400, 'a descrição tem até 1.000 caracteres');
  return { nome, descricao: d || null };
}

/** publicação da camada (F036): estado e "ligada ao abrir o mapa"; só o que veio no pedido entra na resposta (o que não veio fica como está) */
function conferirPublicacao(b) {
  const c = b && typeof b === 'object' ? b : {}, out = {};
  if (c.estado !== undefined) {
    if (!ESTADOS.includes(c.estado)) throw erroHttp(400, 'estado de publicação inválido (' + ESTADOS.join(', ') + ')');
    out.estado = c.estado;
  }
  if (c.visivel_inicial !== undefined) {
    if (typeof c.visivel_inicial !== 'boolean') throw erroHttp(400, 'informe se a camada começa ligada no mapa: verdadeiro ou falso');
    out.visivel_inicial = c.visivel_inicial;
  }
  return out;
}

/** faixas de zoom da camada (F037: Luiziana nº 55 a 57; Treze de Maio nº 73, 74 e 79): a do desenho (zoom_min, zoom_max) e a da fonte de
 *  dados (zoom_fonte_min, zoom_fonte_max). Inteiro de 0 a 24, ou null para não limitar; só o que veio no pedido entra na resposta */
function conferirZoom(b) {
  const c = b || {}, out = {};
  for (const k of ZOOM_CHAVES) {
    if (c[k] === undefined) continue;
    if (c[k] !== null && !(Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= ZOOM_MAX)) throw erroHttp(400, 'zoom inválido: número inteiro de 0 a ' + ZOOM_MAX + ', ou vazio para não limitar');
    out[k] = c[k];
  }
  return out;
}

/** junta o que veio no pedido ao que está gravado e confere cada faixa: o mínimo não passa do máximo. As duas faixas não dependem uma da outra */
function juntarZoom(atual, novo) {
  const z = {};
  for (const k of ZOOM_CHAVES) z[k] = novo[k] !== undefined ? novo[k] : (atual[k] == null ? null : Number(atual[k]));
  // sem máximo não há o que comparar (e um mínimo vazio nunca é maior que nada)
  if (z.zoom_max != null && z.zoom_min > z.zoom_max) throw erroHttp(400, 'o zoom mínimo da camada não pode ser maior que o máximo');
  if (z.zoom_fonte_max != null && z.zoom_fonte_min > z.zoom_fonte_max) throw erroHttp(400, 'o zoom mínimo da fonte de dados não pode ser maior que o máximo');
  return z;
}

/** a faixa da fonte de dados fica dentro do estilo da camada (estilo.fonte), como num estilo de mapa; o que não for um zoom válido vale como vazio */
function zoomFonte(estilo) {
  const f = (estilo && estilo.fonte) || {}, z = v => (Number.isInteger(v) && v >= 0 && v <= ZOOM_MAX ? v : null);
  return { zoom_fonte_min: z(f.zoom_min), zoom_fonte_max: z(f.zoom_max) };
}

/** o estilo da camada com a faixa da fonte de dados trocada; o resto dele fica como está, e sem faixa a chave sai */
function estiloComFonte(estilo, z) {
  const e = typeof estilo === 'object' && !Array.isArray(estilo) ? Object.assign({}, estilo) : {};
  if (z.zoom_fonte_min == null && z.zoom_fonte_max == null) delete e.fonte;
  else e.fonte = { zoom_min: z.zoom_fonte_min, zoom_max: z.zoom_fonte_max };
  return e;
}

/** nomes de apresentação dos campos (F038: Luiziana nº 60): { chave do campo: nome }. As chaves são as da camada e não mudam;
 *  nome vazio ou nulo tira o nome daquele campo. Devolve a lista nova inteira, ou undefined quando não veio no pedido (fica como está) */
function conferirNomes(v, campos) {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw erroHttp(400, 'os nomes de apresentação vêm como { chave do campo: nome }');
  const out = {};
  for (const k of Object.keys(v)) {
    if (!campos.includes(k)) throw erroHttp(400, 'campo desconhecido nesta camada: ' + limpo(k, MAX_CHAVE));
    if (v[k] == null) continue;
    const n = typeof v[k] === 'string' ? limpo(v[k], MAX_NOME_CAMPO + 1) : null;
    if (n == null || n.length > MAX_NOME_CAMPO) throw erroHttp(400, 'o nome de apresentação é um texto de até ' + MAX_NOME_CAMPO + ' caracteres');
    if (n) out[k] = n;
  }
  return out;
}

/** os nomes de apresentação ficam no estilo da camada (estilo.nomes); o que não for texto com conteúdo não vale */
function nomesDe(estilo) {
  const n = estilo && estilo.nomes, out = {};
  if (n && typeof n === 'object' && !Array.isArray(n)) for (const k of Object.keys(n)) if (typeof n[k] === 'string' && n[k]) out[k] = n[k];
  return out;
}

/** o estilo da camada com os nomes de apresentação trocados; o resto dele fica como está, e sem nomes a chave sai */
function estiloComNomes(estilo, nomes) {
  const e = typeof estilo === 'object' && !Array.isArray(estilo) ? Object.assign({}, estilo) : {};
  if (Object.keys(nomes).length) e.nomes = nomes; else delete e.nomes;
  return e;
}

/** edição dos atributos de uma feição (F038: Luiziana nº 58, Treze de Maio nº 75): só as chaves que vieram mudam, e têm de ser campos
 *  da camada; os valores são tratados como na importação. Devolve { propriedades (as da feição, já alteradas), mudou } */
function alterarPropriedades(atuais, novas, campos) {
  if (!novas || typeof novas !== 'object' || Array.isArray(novas) || !Object.keys(novas).length) throw erroHttp(400, 'informe os atributos a alterar: { chave do campo: valor }');
  for (const k of Object.keys(novas)) if (!campos.includes(k)) throw erroHttp(400, 'campo desconhecido nesta camada: ' + limpo(k, MAX_CHAVE));
  const propriedades = Object.assign({}, atuais, conferirPropriedades(novas).valores);
  return { propriedades, mudou: JSON.stringify(propriedades) !== JSON.stringify(atuais) };
}

/** o que mudou de um conjunto de atributos para outro, para o histórico da feição (F043): { antes, depois } só com os campos diferentes; null se nada mudou */
function diferencas(a, d) {
  const antes = {}, depois = {}, igual = k => k in a && k in d && JSON.stringify(a[k]) === JSON.stringify(d[k]);
  for (const k of Object.keys(a)) if (!igual(k)) antes[k] = a[k];
  for (const k of Object.keys(d)) if (!igual(k)) depois[k] = d[k];
  return Object.keys(antes).length + Object.keys(depois).length ? { antes, depois } : null;
}

/** camadas territoriais (F044: Nova Prata NP16) que o cadastro não tem: o tipo da camada, guardado em estilo.territorial, e a cor com que ela é desenhada (escolha do
 *  SGA, só para distinguir umas das outras). Logradouros, bairros e zoneamento são camadas do cadastro (routes/cadastro.js) */
const TERRITORIAIS = [['perimetro_urbano', 'Perímetro urbano', '#d32f2f'], ['faixas_dominio', 'Faixas de domínio', '#8d6e63'], ['passeios', 'Passeios', '#78909c'], ['rede_agua', 'Rede de água', '#1e88e5'],
  ['rede_esgoto', 'Rede de esgoto', '#6d4c41'], ['rede_drenagem', 'Rede de drenagem', '#00acc1'], ['rede_eletrica', 'Rede elétrica', '#f9a825'], ['iluminacao', 'Iluminação pública', '#fb8c00'],
  ['ciclovias', 'Ciclovias', '#43a047']].map(([chave, nome, cor]) => ({ chave, nome, cor }));
/** o tipo que veio no pedido; nulo: nenhum; undefined: não veio */
function conferirTerritorial(v) {
  if (v === undefined || v === null) return v;
  if (v !== '' && !TERRITORIAIS.some(t => t.chave === v)) throw erroHttp(400, 'tipo de camada territorial inválido');
  return v || null;
}
/** { territorial, cor } da camada; nulos quando ela não é territorial */
function territorialDe(estilo) {
  const t = TERRITORIAIS.find(x => x.chave === (estilo || {}).territorial);
  return { territorial: t ? t.chave : null, cor: t ? t.cor : null };
}
/** o estilo com o tipo no lugar do que havia; undefined: fica como está */
function estiloComTerritorial(estilo, t) {
  const e = Object.assign({}, estilo);
  if (t) e.territorial = t; else if (t === null) delete e.territorial;
  return e;
}

/** estilo próprio de uma feição (F043; Luiziana nº 74 e 75): os seis campos, com as faixas dos estilos do mapa (routes/estilos.js), e o símbolo do ponto, opcional (F047); senão, 400 */
const ESTILO = { cor: null, espessura: [0, 12], traco: null, preench: null, opacPreench: [0, 1], raio: [1, 30] };
function conferirEstilo(e) {
  const ks = Object.keys(ESTILO);
  if (!e || typeof e !== 'object' || Object.keys(e).filter(k => k !== 'simbolo').length !== ks.length) throw erroHttp(400, 'envie o estilo da feição: ' + ks.slice(0, -1).join(', ') + ' e raio');
  const o = {};
  for (const k of ks) {
    const v = e[k];
    if (k === 'traco') { if (!['solida', 'tracejada', 'pontilhada'].includes(v)) throw erroHttp(400, 'traço não aceito (use solida, tracejada ou pontilhada)'); o[k] = v; }
    else if (!ESTILO[k]) { if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw erroHttp(400, 'cor não aceita em ' + k + ' (use #rrggbb)'); o[k] = v.toLowerCase(); }
    else { const [min, max] = ESTILO[k]; if (typeof v !== 'number' || !(v >= min && v <= max)) throw erroHttp(400, 'valor não aceito em ' + k + ' (de ' + min + ' a ' + max + ')'); o[k] = v; }
  }
  const s = MAPA.conferirSimbolo(e.simbolo);
  if (s && s !== 'circulo') o.simbolo = s;
  return o;
}
/** os estilos da camada (F048): o geral (ou nulo) e os das faixas de zoom, que não se sobrepõem; ficam em estilo.geral e estilo.zooms. Vale o da feição, depois o da faixa, depois o geral.
 * O rótulo (F049 e F050) fica em estilo.rotulo: sem ele no pedido, o gravado não muda; nulo, a camada fica sem rótulo. campos: os da camada */
function conferirEstilos(b, campos = []) {
  if (!b || b.geral === undefined || !Array.isArray(b.zooms)) throw erroHttp(400, 'envie geral (o estilo ou nulo) e zooms (a lista de faixas, com de, ate e estilo)');
  const z = v => Number.isInteger(v) && v >= 0 && v <= ZOOM_MAX;
  const zooms = b.zooms.map(x => {
    if (!x || !z(x.de) || !z(x.ate) || x.de > x.ate) throw erroHttp(400, 'faixa de zoom inválida: de e até são inteiros de 0 a 24, e o de não passa do até');
    return { de: x.de, ate: x.ate, estilo: conferirEstilo(x.estilo) };
  }).sort((x, y) => x.de - y.de);
  if (zooms.some((x, i) => i && x.de <= zooms[i - 1].ate)) throw erroHttp(400, 'as faixas de zoom não podem se sobrepor');
  const e = { geral: b.geral && conferirEstilo(b.geral), zooms };
  if (b.rotulo !== undefined) e.rotulo = MAPA.conferirRotulo(b.rotulo);
  if (e.rotulo && !campos.includes(e.rotulo.campo)) throw erroHttp(400, 'a camada não tem o campo escolhido para o rótulo');
  return e;
}
function estilosDe(estilo) { const e = estilo || {}; return { estilo_geral: e.geral || null, estilos_zoom: e.zooms || [], rotulo: e.rotulo || null }; }
function estiloComEstilos(estilo, { geral, zooms, rotulo }) {
  const e = Object.assign({}, estilo, { geral, zooms });
  if (!geral) delete e.geral;
  if (!zooms.length) delete e.zooms;
  if (rotulo) e.rotulo = rotulo; else if (rotulo === null) delete e.rotulo;
  return e;
}

/** nome do arquivo de origem (só o nome, sem pasta), ou null */
function conferirArquivo(v) {
  const s = limpo(v, 400).split(/[\\/]/).pop();
  return s ? s.slice(0, 200) : null;
}

/** copia as coordenadas só com longitude e latitude (a altitude e o que mais vier saem) e conta os vértices: { co, n };
 *  null quando algo não é coordenada em graus ou as listas não têm a profundidade do tipo */
function limparCoordenadas(co, prof) {
  if (!Array.isArray(co)) return null;
  if (prof === 0) {
    const [x, y] = co;
    return typeof x === 'number' && typeof y === 'number' && x >= -180 && x <= 180 && y >= -90 && y <= 90 ? { co: [x, y], n: 1 } : null;
  }
  const out = []; let n = 0;
  for (const p of co) { const r = limparCoordenadas(p, prof - 1); if (!r) return null; out.push(r.co); n += r.n; }
  return { co: out, n };
}

/** atributos da feição: valores simples ficam como estão; listas e objetos viram texto JSON; texto cortado em MAX_TEXTO.
 *  Devolve { valores } ou { erro } (um atributo do arquivo pode se chamar "erro": por isso os valores vêm à parte) */
function conferirPropriedades(p) {
  if (p == null) return { valores: {} };
  if (typeof p !== 'object' || Array.isArray(p)) return { erro: 'os atributos da feição não são um objeto' };
  const chaves = Object.keys(p);
  if (chaves.length > MAX_CAMPOS) return { erro: 'mais de ' + MAX_CAMPOS + ' atributos na feição' };
  const out = {};
  for (const k0 of chaves) {
    const k = limpo(k0, MAX_CHAVE); if (!k) continue;
    const v = p[k0];
    if (v == null) out[k] = null;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number') out[k] = Number.isFinite(v) ? v : null;
    else out[k] = (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, MAX_TEXTO);
  }
  return { valores: out };
}

/** uma feição do GeoJSON: { geo (texto para o PostGIS), tipo, propriedades } ou { erro } */
function conferirFeicao(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return { erro: 'feição vazia' };
  const g = f.geometry;
  if (!g || typeof g !== 'object') return { erro: 'feição sem geometria' };
  const tipo = TIPOS[g.type];
  if (!tipo) return { erro: 'tipo de geometria não aceito: ' + limpo(g.type, 40) };
  const c = limparCoordenadas(g.coordinates, PROFUNDIDADE[g.type]);
  if (!c) return { erro: 'coordenadas malformadas ou fora da faixa (em graus: longitude de -180 a 180, latitude de -90 a 90)' };
  if (c.n === 0) return { erro: 'geometria sem vértices' };
  if (c.n > MAX_VERTICES) return { erro: 'mais de ' + MAX_VERTICES.toLocaleString('pt-BR') + ' vértices na feição' };
  const p = conferirPropriedades(f.properties);
  if (p.erro) return { erro: p.erro };
  return { geo: JSON.stringify({ type: g.type, coordinates: c.co }), tipo, propriedades: p.valores };
}

/** registro vinculado a uma feição (F038, Luiziana nº 59: "associar múltiplos registros de atributos a uma mesma feição"): a identificação
 *  (1 a 120) e os atributos dele, tratados como os da importação; atributo sem valor não entra no registro */
function conferirRegistro(b) {
  const c = b || {};
  const rotulo = typeof c.rotulo === 'string' || typeof c.rotulo === 'number' ? limpo(c.rotulo, MAX_ROTULO + 1) : '';
  if (!rotulo || rotulo.length > MAX_ROTULO) throw erroHttp(400, 'a identificação do registro tem de 1 a ' + MAX_ROTULO + ' caracteres');
  const p = conferirPropriedades(c.dados);
  if (p.erro) throw erroHttp(400, 'os atributos do registro vêm como { chave: valor }, com até ' + MAX_CAMPOS + ' chaves');
  const dados = {};
  for (const k of Object.keys(p.valores)) if (p.valores[k] != null) dados[k] = p.valores[k];
  return { rotulo, dados };
}

/** tipo de geometria da camada pelas contagens por tipo ({ ponto: n, linha: n, poligono: n }): um só tipo, ou "mista" */
function geometriaDe(contagens) {
  const com = ['ponto', 'linha', 'poligono'].filter(k => contagens && contagens[k] > 0);
  return com.length === 1 ? com[0] : 'mista';
}

/** junta os nomes de atributos novos à lista da camada, na ordem em que aparecem, sem repetir (até MAX_CAMPOS) */
function juntarCampos(atuais, feicoes) {
  const out = Array.isArray(atuais) ? atuais.filter(k => typeof k === 'string').slice(0, MAX_CAMPOS) : [], tem = new Set(out);
  for (const p of feicoes) for (const k of Object.keys(p || {})) { if (out.length >= MAX_CAMPOS) return out; if (!tem.has(k)) { tem.add(k); out.push(k); } }
  return out;
}

/** motivo da exclusão: obrigatório (5 a 300) */
function conferirMotivo(v) {
  const m = limpo(v, 400);
  if (m.length < 5 || m.length > 300) throw erroHttp(400, 'informe o motivo da exclusão (de 5 a 300 caracteres)');
  return m;
}

/** nome do arquivo de exportação: sem acentos nem sinais */
function nomeArquivo(nome) {
  return (String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'camada') + '.geojson';
}

/** bbox=oeste,sul,leste,norte em graus → [w, s, l, n], ou null quando não veio; malformado lança 400 */
function conferirBbox(v) {
  if (v == null || v === '') return null;
  const p = String(v).split(',').map(Number);
  if (p.length !== 4 || p.some(x => !Number.isFinite(x)) || p[0] >= p[2] || p[1] >= p[3] || p[0] < -180 || p[2] > 180 || p[1] < -90 || p[3] > 90) throw erroHttp(400, 'área inválida (bbox=oeste,sul,leste,norte)');
  return p;
}

module.exports = { MAX_CAMADAS, MAX_FEICOES, MAX_POR_CHAMADA, MAX_VERTICES, MAX_CAMPOS, MAX_TEXTO, MAX_REGISTROS, ESTADOS, ESTADOS_DO_LEITOR, ZOOM_MAX, erroHttp,
  conferirCamada, conferirPublicacao, conferirZoom, juntarZoom, zoomFonte, estiloComFonte, conferirNomes, nomesDe, estiloComNomes, alterarPropriedades, diferencas, TERRITORIAIS, conferirTerritorial, territorialDe, estiloComTerritorial, conferirEstilo, conferirEstilos, estilosDe, estiloComEstilos, conferirArquivo, conferirPropriedades, conferirFeicao, conferirRegistro, geometriaDe, juntarCampos, conferirMotivo, nomeArquivo, conferirBbox };

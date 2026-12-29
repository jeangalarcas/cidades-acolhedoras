/**
 * SGA — Modelos de documento (F125, F126 e F127: Luiziana nº 333 a 347; Treze de Maio nº 300 a 311): regras sem banco · o PDF é escrito em documentoPdf.js ·
 * rotas em routes/documentos.js
 *
 * O modelo é um arquivo de parametrização em JSON: o formato da página, as margens e, em cada página, os elementos (texto, imagem, tabela, linha, retângulo e mapa),
 * com posição e tamanho em milímetros. As margens são guias do editor; o elemento pode passar delas, mas não da página. No texto e nas células, {{campo}} vira o valor da
 * feição: um campo real da camada ou um dos valores do sistema (ESPECIAIS, com #). {{campo|numero:2}}, {{campo|data}}, {{campo|maiusculas}} e {{campo|minusculas}} formatam.
 */
const zlib = require('zlib');
const erroHttp = (status, msg) => Object.assign(new Error(msg), { status });
const FORMATOS = { A3: [297, 420], A4: [210, 297], A5: [148, 210], carta: [215.9, 279.4], oficio: [216, 330] };
const FONTES = { sans: 'Sem serifa (como Arial)', serifa: 'Com serifa (como Times)', mono: 'Largura fixa (como Courier)' };
const ALINHAMENTOS = ['esquerda', 'centro', 'direita', 'justificado'], VERTICAIS = ['topo', 'meio', 'base'], AJUSTES = ['conter', 'cobrir', 'esticar'], TIPOS = ['texto', 'imagem', 'tabela', 'linha', 'retangulo', 'mapa'], VAR_FORMATOS = ['numero', 'data', 'maiusculas', 'minusculas'];
const ESPECIAIS = { '#municipio': 'Município', '#camada': 'Nome da camada', '#data': 'Data da emissão', '#hora': 'Hora da emissão', '#area_m2': 'Área medida (m²)', '#perimetro_m': 'Perímetro ou comprimento medido (m)', '#latitude': 'Latitude do centro', '#longitude': 'Longitude do centro', '#emissor': 'Quem emitiu', '#pagina': 'Número da página', '#paginas': 'Total de páginas' };
const MAX = { modelos: 60, paginas: 10, elementos: 80, texto: 6000, colunas: 12, linhas: 80, celula: 500, imagens: 40, imagem_bytes: 2 * 1024 * 1024, imagem_lado: 2500 };

const texto = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const limpo = v => texto(v).normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function num(v, padrao, min, max, oque) {
  if (v == null || v === '') { if (padrao == null) throw erroHttp(400, oque + ': informe um número'); return padrao; }
  const n = Math.round(Number(v) * 100) / 100; if (typeof v === 'boolean' || !Number.isFinite(n) || n < min || n > max) throw erroHttp(400, oque + ': use um número de ' + String(min).replace('.', ',') + ' a ' + String(max).replace('.', ',')); return n;
}
function cor(v, padrao, oque) { if (v == null || v === '') return padrao; if (!/^#[0-9a-f]{6}$/i.test(v)) throw erroHttp(400, oque + ': cor inválida'); return String(v).toLowerCase(); }
function um(v, lista, padrao, oque) { if (v == null || v === '') return padrao; if (!lista.includes(v)) throw erroHttp(400, oque + ' inválido: ' + limpo(v).slice(0, 30)); return v; }

const VARIAVEL = /\{\{\s*([^{}|]+?)\s*(?:\|\s*([a-z]+)\s*(?::\s*(\d)\s*)?)?\}\}/g;
const variaveis = t => [...texto(t).matchAll(VARIAVEL)].map(m => ({ campo: m[1], formato: m[2] || null, casas: m[3] == null ? null : +m[3] }));
function conferirTexto(t, max, reais, onde) {
  const s = texto(t).normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' '); if (s.length > max) throw erroHttp(400, onde + ': até ' + max.toLocaleString('pt-BR') + ' caracteres');
  for (const v of variaveis(s)) {
    if (!reais.includes(v.campo) && !Object.hasOwn(ESPECIAIS, v.campo)) throw erroHttp(400, onde + ': a camada não tem o campo “' + limpo(v.campo).slice(0, 60) + '”');
    if (v.formato && !VAR_FORMATOS.includes(v.formato)) throw erroHttp(400, onde + ': formato desconhecido na variável “' + limpo(v.campo).slice(0, 60) + '”');
  }
  return s;
}

const caixa = (e, onde) => ({ fundo: cor(e.fundo, null, onde + ', fundo'), borda: num(e.borda, 0, 0, 5, onde + ', borda (mm)'), borda_cor: cor(e.borda_cor, '#000000', onde + ', borda'), raio: num(e.raio, 0, 0, 50, onde + ', raio (mm)'), padding: num(e.padding, 0, 0, 50, onde + ', espaço interno (mm)'), opacidade: num(e.opacidade, 1, 0, 1, onde + ', opacidade'), sombra: e.sombra === true });
const letra = (e, onde) => ({ fonte: um(e.fonte, Object.keys(FONTES), 'sans', onde + ', fonte'), tamanho: num(e.tamanho, 11, 5, 96, onde + ', tamanho da letra'), cor: cor(e.cor, '#000000', onde + ', letra') });
function conferirElemento(e, W, H, reais, imagens, onde) {
  e = obj(e); if (!TIPOS.includes(e.tipo)) throw erroHttp(400, onde + ': tipo de elemento desconhecido');
  const linha = e.tipo === 'linha', x = num(e.x, 0, -W, 2 * W, onde + ', posição horizontal'), y = num(e.y, 0, -H, 2 * H, onde + ', posição vertical'), l = num(e.l, null, linha ? 0 : 1, 1000, onde + ', largura (mm)'), a = num(e.a, null, linha ? 0 : 1, 1000, onde + ', altura (mm)');
  if (x < 0 || y < 0 || x + l > W + 0.05 || y + a > H + 0.05) throw erroHttp(400, onde + ' está fora da página');
  const o = { tipo: e.tipo, x, y, l, a }, cx = () => { const c = caixa(e, onde); if (c.raio > Math.min(l, a) / 2 + 0.01) throw erroHttp(400, onde + ': o raio passa da metade do lado menor'); if (c.padding * 2 >= Math.min(l, a)) throw erroHttp(400, onde + ': o espaço interno não cabe no elemento'); return c; };
  if (e.tipo === 'texto') return Object.assign(o, { texto: conferirTexto(e.texto, MAX.texto, reais, onde) }, letra(e, onde), { alinhamento: um(e.alinhamento, ALINHAMENTOS, 'esquerda', onde + ', alinhamento'), vertical: um(e.vertical, VERTICAIS, 'topo', onde + ', alinhamento vertical'), entrelinha: num(e.entrelinha, 1.15, 0.8, 3, onde + ', entrelinha'), negrito: e.negrito === true, italico: e.italico === true, sublinhado: e.sublinhado === true }, cx());
  if (e.tipo === 'imagem') { const id = Number(e.imagem); if (!imagens.includes(id)) throw erroHttp(400, onde + ': escolha uma imagem do município'); return Object.assign(o, { imagem: id, ajuste: um(e.ajuste, AJUSTES, 'conter', onde + ', ajuste') }, cx()); }
  if (e.tipo === 'retangulo') return Object.assign(o, cx());
  if (linha) { if (!l && !a) throw erroHttp(400, onde + ': a linha não tem comprimento'); return Object.assign(o, { cor: cor(e.cor, '#000000', onde), espessura: num(e.espessura, 0.3, 0.05, 5, onde + ', espessura (mm)'), tracejada: e.tracejada === true, sobe: e.sobe === true, opacidade: num(e.opacidade, 1, 0, 1, onde + ', opacidade') }); }
  if (e.tipo === 'mapa') return Object.assign(o, { escala: e.escala == null || e.escala === '' || e.escala === 'auto' ? 'auto' : Math.round(num(e.escala, null, 50, 1e6, onde + ', escala')), vizinhas: e.vizinhas !== false, vias: e.vias !== false, norte: e.norte !== false, barra: e.barra !== false, cor: cor(e.cor, '#c62828', onde) }, cx());
  // tabela
  const cols = Array.isArray(e.colunas) ? e.colunas : [], lins = Array.isArray(e.linhas) ? e.linhas : [];
  if (!cols.length || cols.length > MAX.colunas) throw erroHttp(400, onde + ': a tabela tem de 1 a ' + MAX.colunas + ' colunas'); if (!lins.length || lins.length > MAX.linhas) throw erroHttp(400, onde + ': a tabela tem de 1 a ' + MAX.linhas + ' linhas');
  return Object.assign(o, letra(Object.assign({ tamanho: 9 }, e), onde), {
    colunas: cols.map((c, i) => ({ largura: num(obj(c).largura, 1, 0.1, 100, onde + ', largura da coluna ' + (i + 1)), alinhamento: um(obj(c).alinhamento, ALINHAMENTOS.slice(0, 3), 'esquerda', onde + ', alinhamento da coluna') })),
    linhas: lins.map((r, i) => { if (!Array.isArray(r) || r.length !== cols.length) throw erroHttp(400, onde + ': a linha ' + (i + 1) + ' não tem uma célula por coluna'); return r.map(c => conferirTexto(c, MAX.celula, reais, onde + ', linha ' + (i + 1))); }),
    cabecalho: e.cabecalho === true, cabecalho_fundo: cor(e.cabecalho_fundo, '#e8ecea', onde + ', cabeçalho'), cabecalho_cor: cor(e.cabecalho_cor, '#000000', onde + ', cabeçalho'), zebra: cor(e.zebra, null, onde + ', linhas alternadas'), grade: num(e.grade, 0.2, 0, 2, onde + ', grade (mm)'), grade_cor: cor(e.grade_cor, '#888888', onde + ', grade'), celula: num(e.celula, 1, 0, 10, onde + ', espaço da célula (mm)') }, cx());
}
const medidas = p => { const [w, h] = FORMATOS[p.formato]; return p.orientacao === 'paisagem' ? [h, w] : [w, h]; };
/** reais: os campos da camada; imagens: os ids das imagens do município */
function conferirLayout(b, reais, imagens) {
  b = obj(b); const p = obj(b.pagina), pags = Array.isArray(b.paginas) ? b.paginas : [];
  if (!pags.length) throw erroHttp(400, 'o modelo precisa de pelo menos uma página'); if (pags.length > MAX.paginas) throw erroHttp(400, 'o modelo tem até ' + MAX.paginas + ' páginas');
  const pagina = { formato: um(p.formato, Object.keys(FORMATOS), 'A4', 'formato da página'), orientacao: um(p.orientacao, ['retrato', 'paisagem'], 'retrato', 'orientação') }, [W, H] = medidas(pagina), m = obj(p.margem);
  pagina.margem = {}; for (const k of ['topo', 'direita', 'baixo', 'esquerda']) pagina.margem[k] = num(m[k], 15, 0, 100, 'margem (' + k + ')'); pagina.fundo = cor(p.fundo, '#ffffff', 'fundo da página');
  if (pagina.margem.topo + pagina.margem.baixo >= H || pagina.margem.esquerda + pagina.margem.direita >= W) throw erroHttp(400, 'as margens não deixam espaço na página');
  const paginas = pags.map((pg, i) => { const els = obj(pg).elementos; if (els != null && !Array.isArray(els)) throw erroHttp(400, 'página ' + (i + 1) + ' inválida'); if ((els || []).length > MAX.elementos) throw erroHttp(400, 'a página ' + (i + 1) + ' passa de ' + MAX.elementos + ' elementos'); return { elementos: (els || []).map((e, j) => conferirElemento(e, W, H, reais, imagens, 'página ' + (i + 1) + ', elemento ' + (j + 1))) }; });
  if (!paginas.some(x => x.elementos.length)) throw erroHttp(400, 'o modelo está vazio');
  const vazio = b.vazio == null ? '—' : limpo(b.vazio); if (vazio.length > 40) throw erroHttp(400, 'o texto para campo vazio tem até 40 caracteres');
  return { v: 1, pagina, paginas, vazio };
}
const elementos = l => l.paginas.flatMap(p => p.elementos);
const variaveisUsadas = l => [...new Set(elementos(l).flatMap(e => (e.tipo === 'texto' ? [e.texto] : e.tipo === 'tabela' ? e.linhas.flat() : [])).flatMap(variaveis).map(v => v.campo))];
const camposUsados = l => variaveisUsadas(l).filter(c => !Object.hasOwn(ESPECIAIS, c));
const imagensUsadas = l => [...new Set(elementos(l).filter(e => e.tipo === 'imagem').map(e => e.imagem))];

const NUM = /^\s*-?\d+([.,]\d+)?\s*$/;
function formatar(v, f, casas) {
  if (f === 'numero') return NUM.test(v) ? Number(v.replace(',', '.')).toLocaleString('pt-BR', casas == null ? { maximumFractionDigits: 6 } : { minimumFractionDigits: casas, maximumFractionDigits: casas }) : v;
  if (f === 'data') { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); return m ? m[3] + '/' + m[2] + '/' + m[1] : v; }
  return f === 'maiusculas' ? v.toLocaleUpperCase('pt-BR') : f === 'minusculas' ? v.toLocaleLowerCase('pt-BR') : v;
}
/** troca as variáveis numa passada só: o valor de um campo que pareça uma variável sai como está */
const compor = (t, valores, vazio) => texto(t).replace(VARIAVEL, (_, c, f, n) => { const v = Object.hasOwn(valores, c) ? limpo(valores[c]) : ''; return v ? formatar(v, f, n == null ? null : +n) : vazio; });

/** o texto só com o que a fonte desenha (tem: o código do caractere está nela?); o resto vira um equivalente ou "?" */
const TROCA = { '\u2009': ' ', '\u202f': ' ', '\u200b': '', '\ufeff': '', '‐': '-', '‑': '-', '−': '-', '☐': '[ ]', '☑': '[x]', '☒': '[x]' };
const paraPdf = (t, tem) => [...texto(t).normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]+/g, ' ')].map(c => (c === '\n' || tem(c.codePointAt(0)) ? c : Object.hasOwn(TROCA, c) ? TROCA[c] : '?')).join('');

/** PNG ou JPEG com as medidas; o PNG é descomprimido aqui, com limite, para um arquivo estragado ou feito para travar não chegar ao gerador */
function conferirImagem(b) {
  const ruim = () => erroHttp(400, 'a imagem está estragada ou incompleta: salve de novo como PNG ou JPEG'), pronta = (tipo, largura, altura) => { if (!largura || !altura) throw ruim(); if (Math.max(largura, altura) > MAX.imagem_lado) throw erroHttp(400, 'a imagem tem até ' + MAX.imagem_lado.toLocaleString('pt-BR') + ' pixels de lado (esta tem ' + largura + ' × ' + altura + ')'); return { tipo, largura, altura }; };
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) {
    if (b.length < 33) throw ruim(); const r = pronta('image/png', b.readUInt32BE(16), b.readUInt32BE(20)), canais = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[b[25]], idat = []; let p = 8, fim = false; if (!canais) throw ruim();
    while (!fim && p + 12 <= b.length) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8); if (p + 12 + n > b.length) throw ruim(); if (t === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + n)); fim = t === 'IEND'; p += 12 + n; }
    const linhas = r.altura * (1 + Math.ceil(r.largura * canais * b[24] / 8)); let u; try { u = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: linhas * 2 + 4096 }); } catch (_) { throw ruim(); }
    if (!fim || u.length < linhas) throw ruim(); return r;
  }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) {
    for (let p = 2; p + 9 < b.length;) { if (b[p] !== 0xff) throw ruim(); const m = b[p + 1]; if (m === 0xff) { p++; continue; } if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return pronta('image/jpeg', b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)); p += 2 + b.readUInt16BE(p + 2); }
    throw ruim();
  }
  throw erroHttp(400, 'envie a imagem em PNG ou JPEG');
}
function conferirModelo(b) {
  b = obj(b); const nome = limpo(b.nome), botao = limpo(b.botao) || nome; if (nome.length < 2 || nome.length > 80) throw erroHttp(400, 'o nome do modelo tem de 2 a 80 caracteres');
  if (limpo(b.botao).length > 40) throw erroHttp(400, 'o texto do botão tem até 40 caracteres');
  return { nome, botao: botao.slice(0, 40), camada: texto(b.camada), publico: b.publico === true, ativo: b.ativo !== false };
}

module.exports = { FORMATOS, FONTES, ALINHAMENTOS, VERTICAIS, AJUSTES, ESPECIAIS, VAR_FORMATOS, MAX, erroHttp, medidas, variaveis, conferirLayout, variaveisUsadas, camposUsados, imagensUsadas, compor, paraPdf, conferirModelo, conferirImagem };

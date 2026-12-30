/**
 * SGA — Geosserviços OGC do município: WMS 1.1.1 e 1.3.0, WFS 1.1.0 e 2.0.0 (F031; Treze de Maio nº 39 a 41) · rotas e banco em routes/ows.js
 *
 * Aqui só há regra, sem banco: leitura do pedido (KVP), sistemas de coordenadas e ordem dos eixos, documentos XML e o desenho em SVG.
 * Normas: WMS 06-042 (1.3.0) e 01-068r3 (1.1.1); WFS 09-025r2 (2.0.0) e 04-094 (1.1.0). O WFS atende GetFeature com BBOX, RESOURCEID, FILTER
 * (comparações, e/ou/não, área e identificador), paginação e a consulta guardada GetFeatureById. SORTBY e gravação (WFS-T) não são atendidos, e a resposta diz isso.
 */
const MAPA = require('./estiloMapa');
const NS = 'https://cidades-acolhedoras.vercel.app/ows', MAX_LADO = 2048, MAX_CAMADAS = 20, MAX_DESENHO = 20000, MAX_FEICOES = 5000, MAX_ARQUIVO = 30000, MAX_INFO = 50;
const METRO_PIXEL = 0.00028, METRO_GRAU = 111319.49079327358, ESCALA_Z0 = 559082264.0287178;

const esc = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ' ').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const erro = (codigo, mensagem, onde) => Object.assign(new Error(mensagem), { ows: true, codigo, onde: onde || null });

/* ── o pedido ──────────────────────────────────────────────────────────── */
/** nomes de parâmetro sem diferença entre maiúsculas e minúsculas; repetido, vale o primeiro */
function kvp(q) {
  const o = Object.create(null);
  for (const [k, v] of Object.entries(q || {})) { const n = k.toLowerCase(), x = Array.isArray(v) ? v[0] : v; if (!(n in o) && typeof x === 'string') o[n] = x.trim(); }
  return o;
}
const lista = v => (v ? v.split(',').map(x => x.trim()) : []);
function inteiro(v, nome, min, max) {
  if (!/^\d{1,9}$/.test(v || '') || +v < min || +v > max) throw erro('InvalidParameterValue', nome + ' tem de ser um número de ' + min + ' a ' + max, nome.toLowerCase());
  return +v;
}

/* ── sistemas de coordenadas ───────────────────────────────────────────── */
/** norte: na norma, o primeiro eixo é a latitude */
const SRS = { 4674: { graus: true }, 4326: { graus: true }, 3857: {} };
for (let z = 31977; z <= 31985; z++) SRS[z] = {};
const SRS_LISTA = [4674, 4326, 3857, 31977, 31978, 31979, 31980, 31981, 31982, 31983, 31984, 31985];
/** { srid, latLon } a partir de EPSG:4674, urn:ogc:def:crs:EPSG::4674, http://www.opengis.net/def/crs/EPSG/0/4674 ou CRS:84. latLon: a latitude vem antes. curto: no WMS 1.3.0 a forma curta também segue a norma */
function lerSrs(v, curtoLatLon, codigo) {
  const s = String(v || '').trim(); let m;
  if (/^(CRS:84|urn:ogc:def:crs:OGC:(1\.3)?:CRS84|https?:\/\/www\.opengis\.net\/def\/crs\/OGC\/1\.3\/CRS84)$/i.test(s)) return { srid: 4326, latLon: false, nome: s };
  if ((m = /^EPSG:(\d{4,5})$/i.exec(s))) { if (SRS[m[1]]) return { srid: +m[1], latLon: !!(curtoLatLon && SRS[m[1]].graus), nome: 'EPSG:' + m[1] }; }
  else if ((m = /^(?:urn:ogc:def:crs:EPSG:[\d.]*:|https?:\/\/www\.opengis\.net\/def\/crs\/EPSG\/[\d.]+\/)(\d{4,5})$/i.exec(s)) && SRS[m[1]]) return { srid: +m[1], latLon: !!SRS[m[1]].graus, nome: s };
  throw erro(codigo || 'InvalidParameterValue', 'sistema de coordenadas não atendido: ' + s.slice(0, 80) + '. Use ' + SRS_LISTA.map(x => 'EPSG:' + x).join(', ') + ' ou CRS:84', 'srsname');
}
/** [oeste, sul, leste, norte] na ordem x, y, qualquer que seja a do pedido */
function lerCaixa(partes, latLon) {
  const n = partes.map(x => (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d{1,2})?$/.test(x) ? Number(x) : NaN));
  if (n.length !== 4 || n.some(x => !Number.isFinite(x) || Math.abs(x) > 1e9)) throw erro('InvalidParameterValue', 'BBOX inválido: são quatro números separados por vírgula', 'bbox');
  const b = latLon ? [n[1], n[0], n[3], n[2]] : n;
  if (b[0] >= b[2] || b[1] >= b[3]) throw erro('InvalidParameterValue', 'BBOX inválido: o mínimo tem de vir antes do máximo' + (latLon ? ' (neste sistema a latitude vem antes da longitude)' : ''), 'bbox');
  return b;
}

/* ── WMS ───────────────────────────────────────────────────────────────── */
const versaoWms = p => (/^1\.(0|1)\b/.test(p.version || p.wmtver || '') ? '1.1.1' : '1.3.0');
const FORMATOS = { 'image/png': 'png', 'image/jpeg': 'jpeg' }, INFOS = ['text/plain', 'application/json'];
function acharCamadas(nomes, camadas, onde) {
  if (!nomes.length || nomes.length > MAX_CAMADAS) throw erro('LayerNotDefined', 'informe de 1 a ' + MAX_CAMADAS + ' camadas em ' + onde.toUpperCase(), onde);
  return nomes.map(n => { const c = camadas.find(x => x.nome === n.replace(/^sga:/, '')); if (!c) throw erro('LayerNotDefined', 'camada desconhecida: ' + n.slice(0, 80), onde); return c; });
}
function quadroWms(p) {
  const v = versaoWms(p), srs = lerSrs(v === '1.3.0' ? p.crs : p.srs, v === '1.3.0', v === '1.3.0' ? 'InvalidCRS' : 'InvalidSRS'), caixa = lerCaixa(lista(p.bbox), srs.latLon);
  const largura = inteiro(p.width, 'WIDTH', 1, MAX_LADO), altura = inteiro(p.height, 'HEIGHT', 1, MAX_LADO);
  return { versao: v, srid: srs.srid, caixa, largura, altura, escala: ((caixa[2] - caixa[0]) / largura) * (SRS[srs.srid].graus ? METRO_GRAU : 1) / METRO_PIXEL };
}
function lerMapa(p, camadas) {
  const q = quadroWms(p), l = acharCamadas(lista(p.layers), camadas, 'layers'), est = lista(p.styles), formato = (p.format || 'image/png').toLowerCase().split(';')[0].trim();
  if (est.length > l.length || est.some(s => s && s !== 'default')) throw erro('StyleNotDefined', 'só há o estilo "default"', 'styles');
  if (!Object.hasOwn(FORMATOS, formato)) throw erro('InvalidFormat', 'formato não atendido: use ' + Object.keys(FORMATOS).join(' ou '), 'format');
  const cor = p.bgcolor ? /^(?:0x|#)([0-9a-f]{6})$/i.exec(p.bgcolor) : [0, 'ffffff']; if (!cor) throw erro('InvalidParameterValue', 'BGCOLOR inválido: use 0xRRGGBB', 'bgcolor');
  return Object.assign(q, { camadas: l, formato, tipo: FORMATOS[formato], fundo: formato === 'image/png' && /^true$/i.test(p.transparent || '') ? null : '#' + cor[1].toLowerCase() });
}
function lerInfo(p, camadas) {
  const q = quadroWms(p), [ki, kj] = q.versao === '1.3.0' ? ['i', 'j'] : ['x', 'y'], l = acharCamadas(lista(p.query_layers), camadas, 'query_layers');
  const formato = (p.info_format || 'text/plain').toLowerCase().split(';')[0].trim(); if (!INFOS.includes(formato)) throw erro('InvalidFormat', 'formato não atendido: use ' + INFOS.join(' ou '), 'info_format');
  const ponto = k => { if (!/^\d{1,5}(\.\d+)?$/.test(p[k] || '') || +p[k] > (k === ki ? q.largura : q.altura)) throw erro('InvalidPoint', 'o ponto (' + ki.toUpperCase() + ', ' + kj.toUpperCase() + ') tem de estar dentro da imagem', k); return +p[k]; };
  const i = ponto(ki), j = ponto(kj), px = (q.caixa[2] - q.caixa[0]) / q.largura, py = (q.caixa[3] - q.caixa[1]) / q.altura, x = q.caixa[0] + i * px, y = q.caixa[3] - j * py, T = 4;
  return Object.assign(q, { camadas: l, formato, quantas: p.feature_count ? Math.min(MAX_INFO, inteiro(p.feature_count, 'FEATURE_COUNT', 1, 1e8)) : 1, area: [x - T * px, y - T * py, x + T * px, y + T * py] });
}
/** a camada aparece nesta escala? O limite de cima não entra (WMS 1.3.0, 7.2.4.6.9) */
const naEscala = (c, escala) => (c.escalaMax == null || escala < c.escalaMax) && (c.escalaMin == null || escala >= c.escalaMin);
/** limites de escala de uma camada com faixa de zoom do mapa: meio nível de folga para cada lado */
const escalas = (zmin, zmax) => ({ escalaMax: zmin ? ESCALA_Z0 / 2 ** (zmin - 0.5) : null, escalaMin: zmax == null ? null : ESCALA_Z0 / 2 ** (zmax + 0.5) });
const zoomDe = escala => Math.round(Math.log2(ESCALA_Z0 / escala));

/** o estilo de cada feição: o dela, o da faixa de zoom, o geral da camada */
function estiloEm(c, zoom, proprio) {
  if (proprio) return proprio;
  const z = (c.estilosZoom || []).find(x => zoom >= x.de && zoom <= x.ate);
  return z ? z.estilo : c.estilo;
}
const TRACO = { tracejada: '8 6', pontilhada: '2 6' };
/** atributos SVG de um estilo; as cores e os números já passaram pela conferência de quem gravou, e aqui o que não for cor vira a padrão */
function atributosSvg(e, dim) {
  const cor = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null), n = (v, p) => (typeof v === 'number' && Number.isFinite(v) ? v : p), enche = dim !== 1 && cor(e.preench);
  return 'stroke="' + (cor(e.cor) || '#1f5fa8') + '" stroke-width="' + n(e.espessura, 1) + '" fill="' + (enche || 'none') + '"' + (enche ? ' fill-opacity="' + n(e.opacPreench, 1) + '"' : '') + (TRACO[e.traco] ? ' stroke-dasharray="' + TRACO[e.traco] + '"' : '') + ' stroke-linejoin="round"';
}
/** um ponto: o círculo ou o símbolo escolhido (F047), do tamanho do raio; o traço não cresce com o símbolo */
function pontoSvg(e, x, y, raio) {
  const f = MAPA.forma(e.simbolo), k = f && 2.4 * raio / f.lado;
  if (!f) return '<circle cx="' + x + '" cy="' + y + '" r="' + raio + '" ' + atributosSvg(e, 0) + '/>';
  return '<path transform="translate(' + x + ' ' + y + ') scale(' + k + ') translate(' + -f.cx + ' ' + -f.cy + ')" fill-rule="evenodd" ' + atributosSvg(Object.assign({}, e, { espessura: (typeof e.espessura === 'number' ? e.espessura : 1) / k, traco: null }), 0) + ' d="' + f.d + '"/>';
}
/** partes: por camada, as linhas do banco { dim, d (caminho SVG) ou pt ([[x, y]…], y para cima), estilo } já em pixels */
function svg(m, partes) {
  const z = zoomDe(m.escala);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + m.largura + '" height="' + m.altura + '" viewBox="0 0 ' + m.largura + ' ' + m.altura + '">' + (m.fundo ? '<rect width="100%" height="100%" fill="' + m.fundo + '"/>' : '') +
    partes.map(({ camada, linhas }) => '<g>' + linhas.map(l => {
      const e = estiloEm(camada, z, l.estilo), a = atributosSvg(e, l.dim);
      if (l.dim > 0) return l.d ? '<path fill-rule="evenodd" ' + a + ' d="' + l.d + '"/>' : '';
      return l.pt.map(([x, y]) => pontoSvg(e, x, -y, e.raio || 6)).join('');
    }).join('') + '</g>').join('') + '</svg>';
}
/** o símbolo da camada, 24 × 24 */
function legenda(c) {
  const e = c.estilo, a = d => atributosSvg(e, d), f = { ponto: pontoSvg(e, 12, 12, Math.min(9, e.raio || 6)), linha: '<path ' + a(1) + ' d="M3 19 L10 9 L14 14 L21 5"/>', poligono: '<path ' + a(2) + ' d="M4 5 H20 V19 H4 Z"/>' };
  return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' + (f[c.geometria] || f.poligono) + '</svg>';
}
function infoTexto(achadas) {
  const l = achadas.flatMap(({ camada, feicoes }) => feicoes.map(f => camada.titulo + ' (' + camada.nome + '.' + f.id + ')\n' + camada.campos.filter(c => f.valores[c.nome] != null && f.valores[c.nome] !== '').map(c => '  ' + c.rotulo + ': ' + String(f.valores[c.nome]).replace(/\s+/g, ' ') + '\n').join('')));
  return l.length ? l.join('\n') : 'Nada neste ponto.\n';
}

/* ── documentos do WMS ─────────────────────────────────────────────────── */
const XLINK = 'xmlns:xlink="http://www.w3.org/1999/xlink"', num = (v, c) => String(+Number(v).toFixed(c));
const TERMO = 'Uso conforme os termos do município.';
/** s: { titulo, resumo, url, restricoes, contato } */
function capacidadesWms(v, s, camadas) {
  const novo = v === '1.3.0', url = esc(s.url + '?'), rec = '<OnlineResource ' + XLINK + ' xlink:type="simple" xlink:href="' + url + '"/>', K = novo ? 'CRS' : 'SRS';
  const op = (nome, formatos) => '<' + nome + '>' + formatos.map(f => '<Format>' + f + '</Format>').join('') + '<DCPType><HTTP><Get>' + rec + '</Get></HTTP></DCPType></' + nome + '>';
  const caixa = b => (novo ? '<EX_GeographicBoundingBox><westBoundLongitude>' + num(b[0], 7) + '</westBoundLongitude><eastBoundLongitude>' + num(b[2], 7) + '</eastBoundLongitude><southBoundLatitude>' + num(b[1], 7) + '</southBoundLatitude><northBoundLatitude>' + num(b[3], 7) + '</northBoundLatitude></EX_GeographicBoundingBox>' +
      '<BoundingBox CRS="CRS:84" minx="' + num(b[0], 7) + '" miny="' + num(b[1], 7) + '" maxx="' + num(b[2], 7) + '" maxy="' + num(b[3], 7) + '"/><BoundingBox CRS="EPSG:4674" minx="' + num(b[1], 7) + '" miny="' + num(b[0], 7) + '" maxx="' + num(b[3], 7) + '" maxy="' + num(b[2], 7) + '"/>'
    : '<LatLonBoundingBox minx="' + num(b[0], 7) + '" miny="' + num(b[1], 7) + '" maxx="' + num(b[2], 7) + '" maxy="' + num(b[3], 7) + '"/><BoundingBox SRS="EPSG:4674" minx="' + num(b[0], 7) + '" miny="' + num(b[1], 7) + '" maxx="' + num(b[2], 7) + '" maxy="' + num(b[3], 7) + '"/>');
  const leg = c => '<Style><Name>default</Name><Title>Padrão</Title><LegendURL width="24" height="24"><Format>image/png</Format><OnlineResource ' + XLINK + ' xlink:type="simple" xlink:href="' + url + esc('SERVICE=WMS&VERSION=' + v + '&REQUEST=GetLegendGraphic&FORMAT=image/png&LAYER=' + c.nome) + '"/></LegendURL></Style>';
  const esca = c => (novo ? (c.escalaMin != null ? '<MinScaleDenominator>' + num(c.escalaMin, 2) + '</MinScaleDenominator>' : '') + (c.escalaMax != null ? '<MaxScaleDenominator>' + num(c.escalaMax, 2) + '</MaxScaleDenominator>' : '')
    : c.escalaMin != null || c.escalaMax != null ? '<ScaleHint min="' + num((c.escalaMin || 0) * METRO_PIXEL * Math.SQRT2, 4) + '" max="' + num((c.escalaMax || 1e12) * METRO_PIXEL * Math.SQRT2, 4) + '"/>' : '');
  const comCaixa = camadas.filter(c => c.caixa), tudo = comCaixa.length ? [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...comCaixa.map(c => c.caixa[i]))) : null, sis = [...SRS_LISTA.map(x => 'EPSG:' + x), ...(novo ? ['CRS:84'] : [])].map(x => '<' + K + '>' + x + '</' + K + '>').join('');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + (novo ? '<WMS_Capabilities version="1.3.0" xmlns="http://www.opengis.net/wms" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.opengis.net/wms http://schemas.opengis.net/wms/1.3.0/capabilities_1_3_0.xsd">'
      : '<!DOCTYPE WMT_MS_Capabilities SYSTEM "http://schemas.opengis.net/wms/1.1.1/WMS_MS_Capabilities.dtd">\n<WMT_MS_Capabilities version="1.1.1">') +
    '<Service><Name>' + (novo ? 'WMS' : 'OGC:WMS') + '</Name><Title>' + esc(s.titulo) + '</Title><Abstract>' + esc(s.resumo) + '</Abstract>' + rec + '<ContactInformation><ContactPersonPrimary><ContactPerson/><ContactOrganization>' + esc(s.contato) + '</ContactOrganization></ContactPersonPrimary></ContactInformation><Fees>none</Fees><AccessConstraints>' + esc(s.restricoes || TERMO) + '</AccessConstraints>' +
    (novo ? '<LayerLimit>' + MAX_CAMADAS + '</LayerLimit><MaxWidth>' + MAX_LADO + '</MaxWidth><MaxHeight>' + MAX_LADO + '</MaxHeight>' : '') + '</Service><Capability><Request>' + op('GetCapabilities', [novo ? 'text/xml' : 'application/vnd.ogc.wms_xml']) + op('GetMap', Object.keys(FORMATOS)) + op('GetFeatureInfo', INFOS) + '</Request><Exception><Format>' + (novo ? 'XML' : 'application/vnd.ogc.se_xml') + '</Format></Exception>' +
    '<Layer><Title>' + esc(s.titulo) + '</Title>' + sis + (tudo ? caixa(tudo) : '') + camadas.map(c => '<Layer queryable="1"><Name>' + c.nome + '</Name><Title>' + esc(c.titulo) + '</Title>' + (c.resumo ? '<Abstract>' + esc(c.resumo) + '</Abstract>' : '') + (c.caixa ? caixa(c.caixa) : '') + leg(c) + esca(c) + '</Layer>').join('') + '</Layer></Capability></' + (novo ? 'WMS_Capabilities' : 'WMT_MS_Capabilities') + '>\n';
}

/* ── WFS ───────────────────────────────────────────────────────────────── */
const GML32 = 'application/gml+xml; version=3.2', GML31 = 'text/xml; subtype=gml/3.1.1', JSONF = 'application/json', KMLF = 'application/vnd.google-earth.kml+xml', CSVF = 'text/csv', SHPF = 'SHAPE-ZIP', ARQUIVOS = [KMLF, CSVF, SHPF], POR_ID = 'urn:ogc:def:query:OGC-WFS::GetFeatureById';
/* o filtro (FES 2.0, 09-026r2; Filter 1.1, 04-095): vem em XML, no endereço. A leitura é própria e curta: sem DTD nem entidades além das cinco do XML */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }, desc = s => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (m, n, d, h) => { if (n) return ENT[n.toLowerCase()]; const k = d ? +d : parseInt(h, 16); return k <= 0x10ffff ? String.fromCodePoint(k) : ' '; });
const filtroRuim = m => erro('InvalidParameterValue', 'FILTER inválido: ' + m, 'filter');
/** { nome (sem prefixo), at, filhos, texto } */
function lerXml(x) {
  if (x.length > 20000) throw filtroRuim('é grande demais'); if (/<!/.test(x.replace(/<!--[\s\S]*?-->/g, ''))) throw filtroRuim('DTD e CDATA não são aceitos');
  const raiz = { filhos: [], texto: '' }, pilha = [raiz], r = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)|</g; let m;
  while ((m = r.exec(x))) {
    const topo = pilha[pilha.length - 1];
    if (m[5] !== undefined) topo.texto += desc(m[5]);
    else if (m[2] && m[1]) { if (topo.nome !== m[2]) throw filtroRuim('o elemento ' + m[2].slice(0, 40) + ' fecha fora do lugar'); pilha.pop(); }
    else if (m[2]) { const n = { nome: m[2], at: {}, filhos: [], texto: '' }; for (const a of m[3].matchAll(/(?:[\w.-]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.at[a[1]] = desc(a[2] === undefined ? a[3] : a[2]); topo.filhos.push(n); if (!m[4]) pilha.push(n); if (pilha.length > 20) throw filtroRuim('há elementos demais, um dentro do outro'); }
    else if (m[0] === '<') throw filtroRuim('o XML está malformado');
  }
  if (pilha.length !== 1 || raiz.filhos.length !== 1 || raiz.texto.trim()) throw filtroRuim('o XML está incompleto');
  return raiz.filhos[0];
}
const COMPARA = { PropertyIsEqualTo: '=', PropertyIsNotEqualTo: '<>', PropertyIsLessThan: '<', PropertyIsGreaterThan: '>', PropertyIsLessThanOrEqualTo: '<=', PropertyIsGreaterThanOrEqualTo: '>=' };
/** árvore de condições: { op: 'AND' | 'OR', de } · { op: 'NOT', de } · { op: 'area', srid, b } · { op: 'ids', ids } · { op: '=' …, campo, valor, caixa } · { op: 'LIKE', campo, valor, caixa } · { op: 'nulo', campo } */
function lerFiltro(texto, camada) {
  const f = lerXml(texto.trim().replace(/^\((.*)\)$/s, '$1').trim()); if (f.nome !== 'Filter' || !f.filhos.length) throw filtroRuim('falta a condição dentro de Filter'); let n = 0;
  const um = (no, nomes) => no.filhos.find(x => nomes.includes(x.nome)), campo = no => { const r = um(no, ['ValueReference', 'PropertyName']), k = r && r.texto.trim().replace(/^.*[/:]/, ''), c = camada.campos.find(x => x.nome === k); if (!c) throw filtroRuim('campo desconhecido: ' + String(k || '').slice(0, 60)); return c; };
  const literal = no => { const l = um(no, ['Literal']); if (!l || l.filhos.length) throw filtroRuim(no.nome + ' precisa de um campo e de um valor (Literal)'); return l.texto; }, caixaAlta = no => /^(false|0)$/.test(no.at.matchCase || '');
  const numeros = s => s.trim().split(/[\s,]+/);
  const area = no => {
    const e = um(no, ['Envelope', 'Box']); if (!e) throw filtroRuim('BBOX precisa de um Envelope'); const s = lerSrs(e.at.srsName || 'urn:ogc:def:crs:EPSG::4674', false), g = k => (um(e, [k]) || { texto: '' }).texto;
    const v = um(e, ['coordinates']) ? numeros(g('coordinates')) : [...numeros(g('lowerCorner')), ...numeros(g('upperCorner'))]; return { op: 'area', srid: s.srid, b: lerCaixa(v, s.latLon) };
  };
  const le = no => {
    if (++n > 100) throw filtroRuim('há condições demais');
    if (no.nome === 'And' || no.nome === 'Or') { if (!no.filhos.length) throw filtroRuim(no.nome + ' vazio'); return { op: no.nome.toUpperCase(), de: no.filhos.map(le) }; }
    if (no.nome === 'Not') { if (no.filhos.length !== 1) throw filtroRuim('Not precisa de uma condição'); return { op: 'NOT', de: [le(no.filhos[0])] }; }
    if (no.nome === 'BBOX') return area(no);
    if (Object.hasOwn(COMPARA, no.nome)) { const c = campo(no); return { op: COMPARA[no.nome], campo: c, valor: literal(no), caixa: caixaAlta(no) }; }
    if (no.nome === 'PropertyIsNull') return { op: 'nulo', campo: campo(no) };
    if (no.nome === 'PropertyIsLike') {
      const c = campo(no), [w, s, e] = [no.at.wildCard || '*', no.at.singleChar || '?', no.at.escapeChar || no.at.escape || '!'], t = literal(no); let o = '';
      for (let i = 0; i < t.length; i++) { const k = t[i]; if (k === e && i + 1 < t.length) o += t[++i].replace(/[\\%_]/g, '\\$&'); else o += k === w ? '%' : k === s ? '_' : k.replace(/[\\%_]/g, '\\$&'); }
      return { op: 'LIKE', campo: c, valor: o, caixa: caixaAlta(no) };
    }
    if (['ResourceId', 'FeatureId', 'GmlObjectId'].includes(no.nome)) { const m = /^(?:sga:)?([a-z0-9_]{1,40})\.([1-9]\d{0,14})$/.exec(no.at.rid || no.at.fid || no.at.id || ''); return { op: 'ids', ids: m && m[1] === camada.nome ? [+m[2]] : [] }; }
    throw erro('OperationProcessingFailed', 'condição não atendida em FILTER: ' + no.nome.slice(0, 40), 'filter');
  };
  const c = f.filhos.map(le); return c.length === 1 ? c[0] : { op: c.every(x => x.op === 'ids') ? 'OR' : 'AND', de: c };
}
function versaoWfs(p) {
  const pede = p.acceptversions ? lista(p.acceptversions) : p.version ? [p.version] : [], capac = /^getcapabilities$/i.test(p.request || '');
  if (!pede.length) return '2.0.0';
  for (const v of pede) if (v === '2.0.0' || v === '1.1.0') return v;
  if (capac && !p.acceptversions) return '2.0.0';
  throw erro(p.acceptversions ? 'VersionNegotiationFailed' : 'InvalidParameterValue', 'versão não atendida: use 2.0.0 ou 1.1.0', p.acceptversions ? 'acceptversions' : 'version');
}
function lerFeicoes(p, camadas, v) {
  if (p.sortby) throw erro('OperationProcessingFailed', 'SORTBY não é atendido por este serviço: as feições saem na ordem do identificador', 'sortby');
  let nomes = lista(p.typenames || p.typename), ids = lista(p.resourceid || p.featureid), umaSo = false;
  if (p.storedquery_id) { if (p.storedquery_id !== POR_ID) throw erro('InvalidParameterValue', 'consulta guardada desconhecida', 'storedquery_id'); if (!p.id) throw erro('MissingParameterValue', 'informe ID, como lotes.123', 'id'); ids = [p.id]; umaSo = true; }
  if (ids.length > 100) throw erro('InvalidParameterValue', 'até 100 feições por pedido em RESOURCEID', 'resourceid');
  const lidos = ids.map(x => { const m = /^([a-z0-9_]{1,40})\.([1-9]\d{0,14})$/.exec(x.replace(/^sga:/, '')); if (!m) throw erro(umaSo ? 'NotFound' : 'InvalidParameterValue', 'identificador inválido: ' + x.slice(0, 60), umaSo ? 'id' : 'resourceid'); return m; });
  if (lidos.length) { if (new Set(lidos.map(m => m[1])).size > 1) throw erro('OperationProcessingFailed', 'peça as feições de uma camada por vez', 'resourceid'); if (nomes.length && nomes[0].replace(/^\w+:/, '') !== lidos[0][1]) throw erro('InvalidParameterValue', 'o identificador não é da camada pedida', 'resourceid'); nomes = [lidos[0][1]]; }
  if (!nomes.length || !nomes[0]) throw erro('MissingParameterValue', 'informe a camada em TYPENAMES', 'typenames');
  if (nomes.length > 1) throw erro('OperationProcessingFailed', 'peça uma camada por vez', 'typenames');
  const camada = camadas.find(c => c.nome === nomes[0].replace(/^\w+:/, '')); if (!camada) throw erro(umaSo ? 'NotFound' : 'InvalidParameterValue', 'camada desconhecida: ' + nomes[0].slice(0, 80), umaSo ? 'id' : 'typenames');
  const f = (p.outputformat || '').toLowerCase().replace(/\s+/g, ''), formato = !f || (/^hits$/i.test(p.resulttype || '') && !/json|gml/.test(f)) ? (v === '2.0.0' ? GML32 : GML31) : /json/.test(f) ? JSONF : /3\.?2/.test(f) ? GML32 : /kml/.test(f) ? KMLF : /csv/.test(f) ? CSVF : /^(shape-?zip|shp)$/.test(f) ? SHPF : /gml/.test(f) || f === 'text/xml' ? (/3\.?1/.test(f) || v === '1.1.0' ? GML31 : GML32) : null;
  if (!formato) throw erro('InvalidParameterValue', 'formato não atendido: use ' + [GML32, GML31, JSONF, ...ARQUIVOS].join(' ou '), 'outputformat');
  const arquivo = ARQUIVOS.includes(formato), teto = arquivo || formato === JSONF ? MAX_ARQUIVO : MAX_FEICOES, srs = lerSrs(p.srsname || (arquivo ? 'EPSG:4674' : 'urn:ogc:def:crs:EPSG::4674'), false), b = lista(p.bbox);
  if (arquivo) srs.latLon = false;          // nos arquivos, a longitude vem antes, como os programas esperam
  if (formato === KMLF) Object.assign(srs, { srid: 4326, nome: 'EPSG:4326' }); if (formato === SHPF && [4326, 3857].includes(srs.srid)) throw erro('InvalidParameterValue', 'o Shapefile sai em SIRGAS 2000: use EPSG:4674 ou UTM, de EPSG:31977 a EPSG:31985', 'srsname'); let caixa = null;
  if (b.length) { if (lidos.length) throw erro('InvalidParameterValue', 'use BBOX ou RESOURCEID, não os dois', 'bbox'); const s = lerSrs(b.length === 5 ? b.pop() : 'urn:ogc:def:crs:EPSG::4674', false); caixa = { srid: s.srid, b: lerCaixa(b, s.latLon) }; }
  if (p.filter && lidos.length) throw erro('InvalidParameterValue', 'use FILTER ou RESOURCEID, não os dois', 'filter');
  const conta = p.count || p.maxfeatures, campos = p.propertyname ? lista(p.propertyname.replace(/[()]/g, '')).map(x => x.replace(/^\w+:/, '')).filter(x => x !== 'geom' && x !== '*') : null;
  if (campos) for (const c of campos) if (!camada.campos.some(x => x.nome === c)) throw erro('InvalidParameterValue', 'campo desconhecido na camada: ' + c.slice(0, 60), 'propertyname');
  if (p.resulttype && !/^(hits|results)$/i.test(p.resulttype)) throw erro('InvalidParameterValue', 'RESULTTYPE tem de ser results ou hits', 'resulttype');
  return { camada, formato, arquivo, srs, caixa, filtro: p.filter ? lerFiltro(p.filter, camada) : null, ids: lidos.map(m => +m[2]), umaSo, soConta: /^hits$/i.test(p.resulttype || ''), limite: conta ? Math.min(teto, inteiro(conta, p.count ? 'COUNT' : 'MAXFEATURES', 0, 999999999)) : arquivo ? teto : MAX_FEICOES, parcial: !!(conta || p.startindex), inicio: p.startindex ? inteiro(p.startindex, 'STARTINDEX', 0, 999999999) : 0,
    campos: campos && campos.length ? camada.campos.filter(c => campos.includes(c.nome)) : camada.campos };
}
/** nomes de elemento XML para os atributos do arquivo, que podem ter espaço, acento e símbolo; repetido ganha número */
function nomesXml(chaves, usados) {
  const u = new Set(usados || []);
  return chaves.map(k => { let n = String(k).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'campo'; if (/^(\d|xml)/i.test(n)) n = 'c_' + n; let x = n; for (let i = 2; u.has(x.toLowerCase()); i++) x = n + '_' + i; u.add(x.toLowerCase()); return x; });
}
const PROP = { poligono: 'MultiSurfacePropertyType', linha: 'MultiCurvePropertyType' };
const GMLNS = v => (v === GML31 ? 'http://www.opengis.net/gml' : 'http://www.opengis.net/gml/3.2'), GMLXSD = v => (v === GML31 ? 'http://schemas.opengis.net/gml/3.1.1/base/gml.xsd' : 'http://schemas.opengis.net/gml/3.2.1/gml.xsd');
function esquema(gml, camadas) {
  const abst = gml === GML31 ? 'gml:_Feature' : 'gml:AbstractFeature';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="' + GMLNS(gml) + '" xmlns:sga="' + NS + '" targetNamespace="' + NS + '" elementFormDefault="qualified"><xsd:import namespace="' + GMLNS(gml) + '" schemaLocation="' + GMLXSD(gml) + '"/>' +
    camadas.map(c => '<xsd:complexType name="' + c.nome + 'Type"><xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>' + c.campos.map(x => '<xsd:element name="' + x.nome + '" type="xsd:string" minOccurs="0" nillable="true"/>').join('') + '<xsd:element name="geom" type="gml:' + (PROP[c.geometria] || 'GeometryPropertyType') + '" minOccurs="0" nillable="true"/></xsd:sequence></xsd:extension></xsd:complexContent></xsd:complexType><xsd:element name="' + c.nome + '" type="sga:' + c.nome + 'Type" substitutionGroup="' + abst + '"/>').join('') + '</xsd:schema>\n';
}
/** no GML 3.2 toda geometria tem de ter gml:id; o PostGIS só põe o da de fora */
function comIds(gml, id) { let n = 0; return gml.replace(/<gml:(MultiSurface|MultiCurve|MultiPoint|MultiGeometry|Polygon|LineString|Point|Curve|Surface)(?=[\s>])/g, (m, g) => '<gml:' + g + ' gml:id="' + id + '.g' + ++n + '"'); }
function feicaoGml(q, f) {
  const id = q.camada.nome + '.' + f.id;
  return '<sga:' + q.camada.nome + ' gml:id="' + id + '">' + q.campos.map(c => (f.valores[c.nome] == null ? '' : '<sga:' + c.nome + '>' + esc(f.valores[c.nome]) + '</sga:' + c.nome + '>')).join('') + (f.g ? '<sga:geom>' + (q.formato === GML32 ? comIds(f.g, id) : f.g) + '</sga:geom>' : '') + '</sga:' + q.camada.nome + '>';
}
/** r: { total, feicoes: [{ id, valores, g }] }; url: o endereço do serviço; proximo: o da página seguinte */
function colecaoGml(v, q, r, url, proximo, agora) {
  const g = q.formato, ns = 'xmlns:gml="' + GMLNS(g) + '" xmlns:sga="' + NS + '" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"', desc = esc(url + '?SERVICE=WFS&VERSION=' + v + '&REQUEST=DescribeFeatureType&TYPENAMES=sga:' + q.camada.nome + '&TYPENAME=sga:' + q.camada.nome + '&OUTPUTFORMAT=' + encodeURIComponent(g));
  if (q.umaSo) return '<?xml version="1.0" encoding="UTF-8"?>\n' + feicaoGml(q, r.feicoes[0]).replace(/ gml:id=/, ' ' + ns + ' xsi:schemaLocation="' + NS + ' ' + desc + '" gml:id=') + '\n';
  if (v === '1.1.0') return '<?xml version="1.0" encoding="UTF-8"?>\n<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs" ' + ns + ' numberOfFeatures="' + (q.soConta ? r.total : r.feicoes.length) + '" timeStamp="' + agora + '" xsi:schemaLocation="http://www.opengis.net/wfs http://schemas.opengis.net/wfs/1.1.0/wfs.xsd ' + NS + ' ' + desc + '">' + (r.feicoes.length ? '<gml:featureMembers>' + r.feicoes.map(f => feicaoGml(q, f)).join('') + '</gml:featureMembers>' : '') + '</wfs:FeatureCollection>\n';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" ' + ns + ' numberMatched="' + r.total + '" numberReturned="' + r.feicoes.length + '" timeStamp="' + agora + '"' + (proximo ? ' next="' + esc(proximo) + '"' : '') + ' xsi:schemaLocation="http://www.opengis.net/wfs/2.0 http://schemas.opengis.net/wfs/2.0/wfs.xsd ' + NS + ' ' + desc + '">' + r.feicoes.map(f => '<wfs:member>' + feicaoGml(q, f) + '</wfs:member>').join('') + '</wfs:FeatureCollection>\n';
}
function colecaoJson(q, r, agora) {
  const fs = r.feicoes.map(f => ({ type: 'Feature', id: q.camada.nome + '.' + f.id, geometry: f.g ? JSON.parse(f.g) : null, properties: Object.fromEntries(q.campos.map(c => [c.nome, f.valores[c.nome] == null ? null : f.valores[c.nome]])) }));
  return q.umaSo ? fs[0] : { type: 'FeatureCollection', name: q.camada.nome, crs: { type: 'name', properties: { name: q.srs.nome.startsWith('EPSG:') ? 'urn:ogc:def:crs:EPSG::' + q.srs.srid : q.srs.nome } }, numberMatched: r.total, numberReturned: fs.length, timeStamp: agora, features: fs };
}
function capacidadesWfs(v, s, camadas) {
  const dois = v === '2.0.0', url = esc(s.url), ows = dois ? 'http://www.opengis.net/ows/1.1' : 'http://www.opengis.net/ows', wfs = dois ? 'http://www.opengis.net/wfs/2.0' : 'http://www.opengis.net/wfs', fes = dois ? 'http://www.opengis.net/fes/2.0' : 'http://www.opengis.net/ogc', saidas = [...(dois ? [GML32, GML31] : [GML31, GML32]), JSONF, ...ARQUIVOS];
  const val = (nome, vs, tag) => '<ows:' + (tag || 'Parameter') + ' name="' + nome + '">' + (dois ? '<ows:AllowedValues>' : '') + vs.map(x => '<ows:Value>' + esc(x) + '</ows:Value>').join('') + (dois ? '</ows:AllowedValues>' : '') + '</ows:' + (tag || 'Parameter') + '>';
  const op = (n, ps) => '<ows:Operation name="' + n + '"><ows:DCP><ows:HTTP><ows:Get xlink:href="' + url + '?"/></ows:HTTP></ows:DCP>' + (ps || '') + '</ows:Operation>', diz = (n, x) => '<ows:Constraint name="' + n + '"><ows:NoValues/><ows:DefaultValue>' + x + '</ows:DefaultValue></ows:Constraint>';
  const ops = op('GetCapabilities', val('AcceptVersions', ['2.0.0', '1.1.0'])) + op('DescribeFeatureType', val('outputFormat', saidas.slice(0, 2))) + op('GetFeature', val('resultType', ['results', 'hits']) + val('outputFormat', saidas)) + (dois ? op('ListStoredQueries') + op('DescribeStoredQueries') + '<ows:Parameter name="version"><ows:AllowedValues><ows:Value>2.0.0</ows:Value><ows:Value>1.1.0</ows:Value></ows:AllowedValues></ows:Parameter>' +
    [['ImplementsBasicWFS', 'FALSE'], ['ImplementsTransactionalWFS', 'FALSE'], ['ImplementsLockingWFS', 'FALSE'], ['KVPEncoding', 'TRUE'], ['XMLEncoding', 'FALSE'], ['SOAPEncoding', 'FALSE'], ['ImplementsInheritance', 'FALSE'], ['ImplementsRemoteResolve', 'FALSE'], ['ImplementsResultPaging', 'TRUE'], ['ImplementsStandardJoins', 'FALSE'], ['ImplementsSpatialJoins', 'FALSE'], ['ImplementsTemporalJoins', 'FALSE'], ['ImplementsFeatureVersioning', 'FALSE'], ['ManageStoredQueries', 'FALSE'], ['PagingIsTransactionSafe', 'FALSE'], ['CountDefault', MAX_FEICOES]].map(x => diz(...x)).join('') : '');
  const C = dois ? 'CRS' : 'SRS', tipo = c => '<FeatureType><Name>sga:' + c.nome + '</Name><Title>' + esc(c.titulo) + '</Title>' + (c.resumo ? '<Abstract>' + esc(c.resumo) + '</Abstract>' : '') + '<Default' + C + '>urn:ogc:def:crs:EPSG::4674</Default' + C + '>' + SRS_LISTA.slice(1).map(x => '<Other' + C + '>urn:ogc:def:crs:EPSG::' + x + '</Other' + C + '>').join('') +
    '<OutputFormats>' + saidas.map(f => '<Format>' + f + '</Format>').join('') + '</OutputFormats>' + (c.caixa ? '<ows:WGS84BoundingBox><ows:LowerCorner>' + num(c.caixa[0], 7) + ' ' + num(c.caixa[1], 7) + '</ows:LowerCorner><ows:UpperCorner>' + num(c.caixa[2], 7) + ' ' + num(c.caixa[3], 7) + '</ows:UpperCorner></ows:WGS84BoundingBox>' : '') + '</FeatureType>';
  const filtro = dois ? '<fes:Filter_Capabilities><fes:Conformance>' + [['ImplementsQuery', 'TRUE'], ['ImplementsAdHocQuery', 'TRUE'], ['ImplementsFunctions', 'FALSE'], ['ImplementsResourceId', 'TRUE'], ['ImplementsMinStandardFilter', 'TRUE'], ['ImplementsStandardFilter', 'TRUE'], ['ImplementsMinSpatialFilter', 'TRUE'], ['ImplementsSpatialFilter', 'FALSE'], ['ImplementsMinTemporalFilter', 'FALSE'], ['ImplementsTemporalFilter', 'FALSE'], ['ImplementsVersionNav', 'FALSE'], ['ImplementsSorting', 'FALSE'], ['ImplementsExtendedOperators', 'FALSE'], ['ImplementsMinimumXPath', 'FALSE'], ['ImplementsSchemaElementFunc', 'FALSE']].map(([n, x]) => '<fes:Constraint name="' + n + '"><ows:NoValues/><ows:DefaultValue>' + x + '</ows:DefaultValue></fes:Constraint>').join('') + '</fes:Conformance><fes:Id_Capabilities><fes:ResourceIdentifier name="fes:ResourceId"/></fes:Id_Capabilities><fes:Scalar_Capabilities><fes:LogicalOperators/><fes:ComparisonOperators>' + [...Object.keys(COMPARA), 'PropertyIsLike', 'PropertyIsNull'].map(x => '<fes:ComparisonOperator name="' + x + '"/>').join('') + '</fes:ComparisonOperators></fes:Scalar_Capabilities><fes:Spatial_Capabilities><fes:GeometryOperands><fes:GeometryOperand name="gml:Envelope"/></fes:GeometryOperands><fes:SpatialOperators><fes:SpatialOperator name="BBOX"/></fes:SpatialOperators></fes:Spatial_Capabilities></fes:Filter_Capabilities>'
    : '<fes:Filter_Capabilities><fes:Spatial_Capabilities><fes:GeometryOperands><fes:GeometryOperand>gml:Envelope</fes:GeometryOperand></fes:GeometryOperands><fes:SpatialOperators><fes:SpatialOperator name="BBOX"/></fes:SpatialOperators></fes:Spatial_Capabilities><fes:Scalar_Capabilities><fes:LogicalOperators/><fes:ComparisonOperators>' + ['LessThan', 'GreaterThan', 'LessThanEqualTo', 'GreaterThanEqualTo', 'EqualTo', 'NotEqualTo', 'Like', 'NullCheck'].map(x => '<fes:ComparisonOperator>' + x + '</fes:ComparisonOperator>').join('') + '</fes:ComparisonOperators></fes:Scalar_Capabilities><fes:Id_Capabilities><fes:FID/></fes:Id_Capabilities></fes:Filter_Capabilities>';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<wfs:WFS_Capabilities version="' + v + '" xmlns="' + wfs + '" xmlns:wfs="' + wfs + '" xmlns:ows="' + ows + '" xmlns:fes="' + fes + '" xmlns:gml="' + GMLNS(dois ? GML32 : GML31) + '" xmlns:sga="' + NS + '" ' + XLINK + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="' + wfs + ' http://schemas.opengis.net/wfs/' + (dois ? '2.0' : '1.1.0') + '/wfs.xsd">' +
    '<ows:ServiceIdentification><ows:Title>' + esc(s.titulo) + '</ows:Title><ows:Abstract>' + esc(s.resumo) + '</ows:Abstract><ows:ServiceType>WFS</ows:ServiceType><ows:ServiceTypeVersion>' + v + '</ows:ServiceTypeVersion><ows:Fees>NONE</ows:Fees><ows:AccessConstraints>' + esc(s.restricoes || TERMO) + '</ows:AccessConstraints></ows:ServiceIdentification><ows:ServiceProvider><ows:ProviderName>' + esc(s.contato) + '</ows:ProviderName><ows:ServiceContact/></ows:ServiceProvider>' +
    '<ows:OperationsMetadata>' + ops + '</ows:OperationsMetadata><FeatureTypeList>' + (dois ? '' : '<Operations><Operation>Query</Operation></Operations>') + camadas.map(tipo).join('') + '</FeatureTypeList>' + filtro + '</wfs:WFS_Capabilities>\n';
}
const consultas = (descreve, camadas) => '<?xml version="1.0" encoding="UTF-8"?>\n<wfs:' + (descreve ? 'Describe' : 'List') + 'StoredQueriesResponse xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:sga="' + NS + '" xmlns:xsd="http://www.w3.org/2001/XMLSchema">' +
  (descreve ? '<wfs:StoredQueryDescription id="' + POR_ID + '"><wfs:Title>Uma feição pelo identificador</wfs:Title><wfs:Parameter name="ID" type="xsd:string"/><wfs:QueryExpressionText isPrivate="true" language="urn:ogc:def:queryLanguage:OGC-WFS::WFSQueryExpression" returnFeatureTypes=""/></wfs:StoredQueryDescription>'
    : '<wfs:StoredQuery id="' + POR_ID + '"><wfs:Title>Uma feição pelo identificador</wfs:Title>' + camadas.map(c => '<wfs:ReturnFeatureType>sga:' + c.nome + '</wfs:ReturnFeatureType>').join('') + '</wfs:StoredQuery>') + '</wfs:' + (descreve ? 'Describe' : 'List') + 'StoredQueriesResponse>\n';

/* ── erro ──────────────────────────────────────────────────────────────── */
const DO_WMS = new Set(['InvalidFormat', 'InvalidCRS', 'InvalidSRS', 'LayerNotDefined', 'StyleNotDefined', 'InvalidPoint', 'OperationNotSupported']);
/** { status, tipo, corpo }: no WMS a exceção vai com 200, como é costume e como os programas esperam; no WFS, com o código HTTP */
function excecao(servico, versao, e) {
  const X = '<?xml version="1.0" encoding="UTF-8"?>\n';
  if (servico === 'WMS') {
    const c = DO_WMS.has(e.codigo) ? ' code="' + e.codigo + '"' : '', novo = versao !== '1.1.1';
    return { status: e.status || 200, tipo: novo ? 'text/xml' : 'application/vnd.ogc.se_xml', corpo: X + '<ServiceExceptionReport version="' + (novo ? '1.3.0" xmlns="http://www.opengis.net/ogc' : '1.1.1') + '"><ServiceException' + c + '>' + esc(e.message) + '</ServiceException></ServiceExceptionReport>\n' };
  }
  const dois = versao !== '1.1.0';
  return { status: e.status || (e.codigo === 'NotFound' ? 404 : 400), tipo: 'text/xml', corpo: X + '<ows:ExceptionReport version="' + (dois ? '2.0.0' : '1.0.0') + '" xmlns:ows="http://www.opengis.net/ows' + (dois ? '/1.1' : '') + '"><ows:Exception exceptionCode="' + esc(e.codigo || 'NoApplicableCode') + '"' + (e.onde ? ' locator="' + esc(e.onde) + '"' : '') + '><ows:ExceptionText>' + esc(e.message) + '</ows:ExceptionText></ows:Exception></ows:ExceptionReport>\n' };
}

module.exports = { NS, MAX_LADO, MAX_DESENHO, MAX_FEICOES, MAX_ARQUIVO, SRS_LISTA, GML32, GML31, JSONF, KMLF, CSVF, SHPF, POR_ID, esc, erro, kvp, lerSrs, lerCaixa, versaoWms, acharCamadas, lerMapa, lerInfo, naEscala, escalas, zoomDe, estiloEm, svg, legenda, infoTexto, capacidadesWms,
  lerXml, lerFiltro, versaoWfs, lerFeicoes, nomesXml, esquema, comIds, colecaoGml, colecaoJson, capacidadesWfs, consultas, excecao };

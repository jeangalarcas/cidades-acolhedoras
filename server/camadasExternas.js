/**
 * SGA — Camadas externas: conferência do cadastro e montagem dos pedidos (server/camadasExternas.js) — F032: Planalto nº 79
 *
 * O servidor guarda onde está o serviço e o que pedir dele. As imagens (WMS, MapServer do ArcGIS, blocos) o navegador busca direto na origem;
 * as feições, os dados do ponto clicado, a legenda do ArcGIS e a lista de camadas do serviço passam pela API (server/buscaExterna.js), com o pedido
 * montado aqui: da tela vêm só números (área, ponto), nunca um endereço, a não ser o que o administrador está cadastrando.
 *
 * Tudo é pedido em Web Mercator (EPSG:3857), o plano do mapa. Nele x é sempre o leste e y o norte, nas três versões do WFS e nas duas do WMS;
 * em graus, a ordem muda conforme a versão e o servidor (https://docs.geoserver.org/main/en/user/services/wfs/axis_order/).
 */
const { conferirLimites, conferirUrl } = require('./camadasBase');
const { conferir } = require('./buscaExterna');

const TIPOS = ['wms', 'wfs', 'arcgis_mapa', 'arcgis_feicoes', 'xyz', 'tms'];
const VERSOES = { wms: ['1.3.0', '1.1.1'], wfs: ['2.0.0', '1.1.0'] };
const CAMPOS = ['nome', 'tipo', 'url', 'camadas', 'versao', 'cor', 'opacidade', 'oeste', 'sul', 'leste', 'norte', 'zoom_min', 'zoom_max', 'atribuicao', 'observacao', 'ativo', 'ordem'];
const MAX_CAMADAS = 60, MAX_FEICOES = 2000, LADO = 101, MERC = 20037508.342789244;

function erro(msg) { const e = new Error(msg); e.status = 400; return e; }
const txt = (v, max, nome) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); if (s.length > max) throw erro(nome + ' muito longo (até ' + max + ' caracteres)'); return s || null; };
const vazio = v => v == null || v === '';
const inteiro = (v, padrao, min, max, nome) => { if (vazio(v)) return padrao; const n = Number(v); if (!(Number.isInteger(n) && n >= min && n <= max)) throw erro(nome + ' inválido (inteiro de ' + min + ' a ' + max + ')'); return n; };
const PARAMETROS = /^(service|request|version|layers?|styles?|typenames?|bbox|width|height|srs|crs|srsname|format|outputformat|info_format|transparent|query_layers|count|maxfeatures|f)$/i;

/** endereço do serviço: sem os parâmetros do pedido, que são do SGA; no ArcGIS, o número da camada no fim do endereço é separado */
function conferirServico(v, tipo) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw erro('informe o endereço do serviço');
  if (s.length > 600) throw erro('endereço muito longo (até 600 caracteres)');
  if (/[\s<>"'`\\{}]/.test(s)) throw erro('o endereço tem caracteres não aceitos');
  const u = conferir(s); u.hash = '';
  [...u.searchParams.keys()].forEach(k => { if (PARAMETROS.test(k)) u.searchParams.delete(k); });
  if (tipo === 'wms' || tipo === 'wfs') return { url: u.href.replace(/\?$/, ''), camada: null };
  const m = /^(.*\/(MapServer|FeatureServer))(?:\/(\d{1,6}))?\/?$/i.exec(u.pathname);
  if (!m) throw erro('para ArcGIS, o endereço termina em /MapServer ou /FeatureServer');
  if (tipo === 'arcgis_mapa' && !/mapserver$/i.test(m[2])) throw erro('este é um serviço de feições (FeatureServer): escolha o tipo “ArcGIS: feições”');
  u.pathname = m[1];
  return { url: u.href.replace(/\?$/, ''), camada: m[3] || null };
}

/** nomes ou números das camadas pedidas ao serviço */
function conferirNomes(v, tipo) {
  const s = v == null ? '' : String(v).trim();
  if (!s) throw erro(tipo === 'wfs' || tipo === 'arcgis_feicoes' ? 'escolha a camada do serviço' : 'escolha ao menos uma camada do serviço');
  const l = [...new Set(s.split(',').map(x => x.trim()))];
  if (l.join(',').length > 300) throw erro('são camadas demais (até 300 caracteres na lista de nomes)');
  const arc = tipo.startsWith('arcgis');
  if (l.some(x => !(arc ? /^\d{1,6}$/ : /^[^\s,<>"'&?#=][^,<>"'&?#=]*$/).test(x))) throw erro(arc ? 'as camadas do ArcGIS são indicadas pelo número' : 'nome de camada inválido');
  if ((tipo === 'wfs' || tipo === 'arcgis_feicoes') && l.length > 1) throw erro('neste tipo é uma camada por cadastro');
  return l.join(',');
}

/** Confere e limpa o cadastro. Lança Error com status 400. */
function conferirCamada(c) {
  if (!c || typeof c !== 'object') throw erro('envie os dados da camada');
  const nome = txt(c.nome, 80, 'nome');
  if (!nome || nome.length < 2) throw erro('dê à camada um nome de 2 a 80 caracteres');
  if (!TIPOS.includes(c.tipo)) throw erro('tipo de serviço inválido');
  const o = Object.assign({ nome, tipo: c.tipo, url: null, camadas: null, versao: null }, conferirLimites(c));
  if (c.tipo === 'xyz' || c.tipo === 'tms') { o.url = conferirUrl(c.url, c.tipo); conferir(o.url.replace(/\{[zxy]\}/g, '0').replace(/\{s\}/g, 'a')); }
  else {
    const s = conferirServico(c.url, c.tipo);
    o.url = s.url; o.camadas = conferirNomes(vazio(c.camadas) ? s.camada : c.camadas, c.tipo);
    if (VERSOES[c.tipo]) { o.versao = vazio(c.versao) ? VERSOES[c.tipo][0] : c.versao; if (!VERSOES[c.tipo].includes(o.versao)) throw erro('versão inválida (' + VERSOES[c.tipo].join(' ou ') + ')'); }
  }
  o.cor = vazio(c.cor) ? '#1f5fa8' : String(c.cor).toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(o.cor)) throw erro('cor inválida');
  const op = vazio(c.opacidade) ? 1 : Number(String(c.opacidade).replace(',', '.'));
  if (!(op >= 0.1 && op <= 1)) throw erro('opacidade inválida (de 0,1 a 1)');
  o.opacidade = Math.round(op * 100) / 100;
  // feições vêm uma a uma pela rede: sem indicação, só com o mapa aproximado
  o.zoom_min = inteiro(c.zoom_min, feicoes(c) ? 14 : 0, 0, 24, 'zoom mínimo'); o.zoom_max = inteiro(c.zoom_max, 24, 0, 24, 'zoom máximo');
  if (o.zoom_min > o.zoom_max) throw erro('o zoom mínimo não pode ser maior que o máximo');
  o.atribuicao = txt(c.atribuicao, 200, 'crédito'); o.observacao = txt(c.observacao, 500, 'observação');
  o.ativo = c.ativo !== false; o.ordem = inteiro(c.ordem, 0, 0, 999, 'ordem');
  return o;
}
const feicoes = c => c.tipo === 'wfs' || c.tipo === 'arcgis_feicoes';

/* ── pedidos ─────────────────────────────────────────────────────────────── */
/** o endereço do serviço com os parâmetros do pedido e, no ArcGIS, o caminho da operação */
function com(url, p, caminho = '') { const u = new URL(url); u.pathname += caminho; Object.keys(p).forEach(k => u.searchParams.set(k, p[k])); return u.href; }
const r2 = v => v.map(n => n.toFixed(2)).join(',');

/** a lista de camadas do serviço (GetCapabilities, ou o JSON do ArcGIS) */
function pedidoDescobrir(c) {
  if (!['wms', 'wfs', 'arcgis_mapa', 'arcgis_feicoes'].includes(c && c.tipo)) throw erro('este tipo não tem lista de camadas');
  const { url, camada } = conferirServico(c.url, c.tipo);
  if (c.tipo.startsWith('arcgis')) return { url, camada, pedido: com(url, { f: 'json' }) };
  return { url, camada, pedido: com(url, { service: c.tipo.toUpperCase(), request: 'GetCapabilities', version: vazio(c.versao) ? VERSOES[c.tipo][0] : VERSOES[c.tipo].includes(c.versao) ? c.versao : (() => { throw erro('versão inválida'); })() }) };
}

/** área em Web Mercator "x0,y0,x1,y1", vinda da tela */
function conferirArea(v) {
  const n = String(v || '').split(',').map(x => (x.trim() === '' ? NaN : Number(x)));
  if (n.length !== 4 || !n.every(x => Number.isFinite(x) && Math.abs(x) <= MERC * 2) || !(n[0] < n[2] && n[1] < n[3])) throw erro('área inválida');
  return n;
}
/** as feições de uma área; uma a mais que o limite, para a tela saber que há mais */
function pedidoFeicoes(c, area) {
  const b = conferirArea(area);
  if (c.tipo === 'arcgis_feicoes') return com(c.url, { where: '1=1', geometry: r2(b), geometryType: 'esriGeometryEnvelope', inSR: '3857', spatialRel: 'esriSpatialRelIntersects', outFields: '*', outSR: '4326', returnGeometry: 'true', f: 'geojson' }, '/' + c.camadas + '/query');
  if (c.tipo !== 'wfs') throw erro('esta camada é de imagens');
  const v2 = c.versao === '2.0.0';
  return com(c.url, { service: 'WFS', version: c.versao, request: 'GetFeature', [v2 ? 'typeNames' : 'typeName']: c.camadas, srsName: 'EPSG:3857', bbox: r2(b) + ',EPSG:3857', [v2 ? 'count' : 'maxFeatures']: String(MAX_FEICOES + 1) });
}

/** o que o serviço de imagens tem no ponto clicado: uma janela de 101 × 101 pontos com o clique no meio, na escala da tela */
function pedidoPonto(c, q) {
  const x = Number(q.x), y = Number(q.y), res = Number(q.res);
  if ([q.x, q.y, q.res].some(vazio) || ![x, y, res].every(Number.isFinite) || Math.abs(x) > MERC * 2 || Math.abs(y) > MERC * 2 || !(res > 0 && res < 200000)) throw erro('ponto inválido');
  const m = res * LADO / 2, b = [x - m, y - m, x + m, y + m], bb = b.map(n => n.toFixed(4)).join(',');
  if (c.tipo === 'arcgis_mapa') return [com(c.url, { geometry: x.toFixed(4) + ',' + y.toFixed(4), geometryType: 'esriGeometryPoint', sr: '3857', layers: 'visible:' + c.camadas, tolerance: '4', mapExtent: bb, imageDisplay: LADO + ',' + LADO + ',96', returnGeometry: 'false', f: 'json' }, '/identify')];
  if (c.tipo !== 'wms') throw erro('esta camada não responde a cliques');
  const v3 = c.versao === '1.3.0', meio = String((LADO - 1) / 2);
  // JSON primeiro (GeoServer, QGIS Server); quem não tem responde em texto simples, que todo servidor tem (MapServer)
  return ['application/json', 'text/plain'].map(f => com(c.url, { service: 'WMS', version: c.versao, request: 'GetFeatureInfo', layers: c.camadas, query_layers: c.camadas, styles: '', [v3 ? 'crs' : 'srs']: 'EPSG:3857', bbox: bb,
    width: String(LADO), height: String(LADO), format: 'image/png', info_format: f, feature_count: '10', [v3 ? 'i' : 'x']: meio, [v3 ? 'j' : 'y']: meio }));
}
function pedidoLegenda(c) { if (c.tipo !== 'arcgis_mapa') throw erro('esta camada não tem legenda pela API'); return com(c.url, { f: 'json' }, '/legend'); }

module.exports = { TIPOS, VERSOES, CAMPOS, MAX_CAMADAS, MAX_FEICOES, conferirServico, conferirNomes, conferirCamada, conferirArea, pedidoDescobrir, pedidoFeicoes, pedidoPonto, pedidoLegenda };

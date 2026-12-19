/**
 * SGA — Camadas base do município: conferência do cadastro (server/camadasBase.js)
 *
 * O servidor só guarda ONDE está cada camada (endereço https) e como mostrá-la; quem busca as imagens é o navegador.
 *   tipo 'xyz' / 'tms' → serviço de blocos, endereço com {z}, {x} e {y} ('tms' conta o y de baixo para cima);
 *   tipo 'wms'         → serviço WMS: endereço do serviço (sem os parâmetros da requisição) + nomes das camadas;
 *   tipo 'geotiff'     → arquivo GeoTIFF (de preferência em blocos e com visões reduzidas, "COG"), lido por partes.
 * Limites geográficos (oeste, sul, leste, norte), quando informados, restringem os pedidos de blocos àquela área.
 */
const TIPOS = ['xyz', 'tms', 'wms', 'geotiff'];
const MAX_CAMADAS = 40, GRUPO_PADRAO = 'Imagens do município';
const AJUSTES = { opacidade: [0.1, 1], brilho: [0.4, 1.6], contraste: [0.4, 1.8], saturacao: [0, 2] };

function erro(msg) { const e = new Error(msg); e.status = 400; return e; }
const txt = (v, max) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const vazio = v => v == null || v === '';

/** Confere o endereço: https, sem usuário e senha embutidos; marcas {z}/{x}/{y} (e {s}) só nos serviços de blocos. */
function conferirUrl(v, tipo) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw erro('informe o endereço (https) da camada');
  if (s.length > 600) throw erro('endereço muito longo (até 600 caracteres)');
  if (/[\s<>"'`\\]/.test(s)) throw erro('o endereço tem caracteres não aceitos');
  const blocos = tipo === 'xyz' || tipo === 'tms';
  let u; try { u = new URL(s.replace(/\{[zxy]\}/g, '0').replace(/\{s\}/g, 'a')); } catch (_) { throw erro('endereço inválido'); }
  if (u.protocol !== 'https:') throw erro('o endereço precisa começar com https://');
  if (u.username || u.password) throw erro('o endereço não pode trazer usuário e senha');
  const marcas = ['{z}', '{x}', '{y}'].filter(m => s.includes(m)).length;
  if (blocos && marcas !== 3) throw erro('para serviço de blocos, o endereço precisa ter {z}, {x} e {y}');
  if (!blocos && (marcas || s.includes('{s}'))) throw erro(tipo === 'wms' ? 'para WMS, o endereço é o do serviço (sem {z}, {x}, {y})' : 'para arquivo GeoTIFF, o endereço é o do arquivo (sem {z}, {x}, {y})');
  if (/\{[^}]*\}/.test(s.replace(/\{[zxys]\}/g, ''))) throw erro('o endereço só aceita as marcas {z}, {x}, {y} e {s}');
  if (tipo === 'wms' && /[?&](service|request|layers|bbox|width|height|srs|crs|format|styles|version|transparent)=/i.test(s))
    throw erro('para WMS, informe só o endereço do serviço; camadas, formato e versão vão nos campos próprios');
  return s;
}

function inteiro(v, min, max, nome) { const n = Number(v); if (!(Number.isInteger(n) && n >= min && n <= max)) throw erro(nome + ' inválido (inteiro de ' + min + ' a ' + max + ')'); return n; }

/** Limites geográficos: os quatro ou nenhum; oeste < leste e sul < norte. Devolve { oeste, sul, leste, norte } (nulos quando não há). */
function conferirLimites(c) {
  const k = ['oeste', 'sul', 'leste', 'norte'], dados = k.map(n => c[n]);
  if (dados.every(vazio)) return { oeste: null, sul: null, leste: null, norte: null };
  if (dados.some(vazio)) throw erro('informe os quatro limites (oeste, sul, leste e norte) ou nenhum');
  const [o, s, l, n] = dados.map(v => Number(String(v).replace(',', '.')));
  if (![o, s, l, n].every(Number.isFinite)) throw erro('limites inválidos (graus decimais)');
  if (o < -180 || l > 180 || s < -90 || n > 90) throw erro('limites fora da faixa (longitude de −180 a 180, latitude de −90 a 90)');
  if (!(o < l)) throw erro('o limite oeste precisa ser menor que o leste');
  if (!(s < n)) throw erro('o limite sul precisa ser menor que o norte');
  return { oeste: o, sul: s, leste: l, norte: n };
}

/** Confere e limpa o cadastro de uma camada base. Lança Error com status 400. */
function conferirCamada(c) {
  if (!c || typeof c !== 'object') throw erro('envie os dados da camada');
  const nome = txt(c.nome, 200);
  if (!nome || nome.length < 2 || nome.length > 80) throw erro('dê à camada um nome de 2 a 80 caracteres');
  const grupo = txt(c.grupo, 200) || GRUPO_PADRAO;
  if (grupo.length < 2 || grupo.length > 60) throw erro('o nome do grupo precisa ter de 2 a 60 caracteres');
  if (!TIPOS.includes(c.tipo)) throw erro('tipo inválido (xyz, tms, wms ou geotiff)');
  const o = Object.assign({ nome, grupo, tipo: c.tipo, url: conferirUrl(c.url, c.tipo), wms_camadas: null, wms_formato: null, wms_versao: null,
    transparente: c.transparente === true }, conferirLimites(c), { zoom_min: 0, zoom_max: 22, zoom_nativo_max: null,
    opacidade: 1, brilho: 1, contraste: 1, saturacao: 1, atribuicao: txt(c.atribuicao, 200), observacao: txt(c.observacao, 500), ativo: c.ativo !== false, ordem: 0 });
  if (c.tipo === 'wms') {
    const cam = txt(c.wms_camadas, 400);
    if (!cam) throw erro('para WMS, informe o nome da camada (ou das camadas, separadas por vírgula)');
    if (cam.length > 300 || !/^[\w.:\- ]+(,[\w.:\- ]+)*$/.test(cam)) throw erro('nomes de camada WMS inválidos (letras, números, ponto, dois-pontos, hífen e sublinhado, separados por vírgula)');
    o.wms_camadas = cam.split(',').map(s => s.trim()).join(',');
    o.wms_formato = vazio(c.wms_formato) ? (o.transparente ? 'image/png' : 'image/jpeg') : c.wms_formato;
    if (!['image/png', 'image/jpeg'].includes(o.wms_formato)) throw erro('formato WMS inválido (image/png ou image/jpeg)');
    if (o.transparente && o.wms_formato !== 'image/png') throw erro('fundo transparente no WMS exige o formato image/png');
    o.wms_versao = vazio(c.wms_versao) ? '1.1.1' : c.wms_versao;
    if (!['1.1.1', '1.3.0'].includes(o.wms_versao)) throw erro('versão WMS inválida (1.1.1 ou 1.3.0)');
  }
  if (!vazio(c.zoom_min)) o.zoom_min = inteiro(c.zoom_min, 0, 24, 'zoom mínimo');
  if (!vazio(c.zoom_max)) o.zoom_max = inteiro(c.zoom_max, 0, 24, 'zoom máximo');
  if (o.zoom_min > o.zoom_max) throw erro('o zoom mínimo não pode ser maior que o máximo');
  if (!vazio(c.zoom_nativo_max) && (c.tipo === 'xyz' || c.tipo === 'tms')) o.zoom_nativo_max = inteiro(c.zoom_nativo_max, 0, 24, 'maior zoom que o serviço tem');
  for (const k of Object.keys(AJUSTES)) if (!vazio(c[k])) {
    const n = Number(String(c[k]).replace(',', '.')), [min, max] = AJUSTES[k];
    if (!(Number.isFinite(n) && n >= min && n <= max)) throw erro(k + ' inválido (de ' + min + ' a ' + max + ')');
    o[k] = Math.round(n * 100) / 100;
  }
  if (!vazio(c.ordem)) o.ordem = inteiro(c.ordem, 0, 999, 'ordem');
  return o;
}

const CAMPOS = ['nome', 'grupo', 'tipo', 'url', 'wms_camadas', 'wms_formato', 'wms_versao', 'transparente', 'oeste', 'sul', 'leste', 'norte', 'zoom_min', 'zoom_max', 'zoom_nativo_max',
  'opacidade', 'brilho', 'contraste', 'saturacao', 'atribuicao', 'observacao', 'ativo', 'ordem'];

module.exports = { TIPOS, MAX_CAMADAS, GRUPO_PADRAO, AJUSTES, CAMPOS, conferirUrl, conferirLimites, conferirCamada };

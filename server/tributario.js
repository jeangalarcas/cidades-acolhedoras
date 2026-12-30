/**
 * SGA — Integração com o sistema tributário: regras que não dependem do banco (server/tributario.js) — F137: Planalto nº 173 a 179, Nova Prata NP48
 *
 * Cada prefeitura tem um fornecedor de sistema tributário, e não há leiaute nacional para o webservice dele. Por isso nada de fornecedor está embutido aqui:
 * o administrador copia do manual do fornecedor o endereço, o método, os cabeçalhos e o corpo do pedido (JSON, XML/SOAP ou formulário), marca com {{nome}} onde entra
 * cada dado e diz de onde o dado sai no cadastro. A resposta é lida por um texto que indica sucesso e pelo caminho do protocolo e da mensagem de erro.
 *
 * A credencial entra como {{segredo}} e fica só na variável de ambiente TRIBUTARIO_SEGREDO_<código IBGE> do servidor: a tela só sabe se ela existe.
 */
const { conferir } = require('./buscaExterna');
const SI = require('./sinter');

const METODOS = ['POST', 'PUT', 'PATCH'], CORPOS = { json: 'application/json; charset=utf-8', xml: 'text/xml; charset=utf-8', form: 'application/x-www-form-urlencoded; charset=utf-8' };
const TIPOS = ['texto', 'numero', 'inteiro', 'booleano'];
const COLUNAS = SI.COLUNAS;
const SGA = { area_lote: SI.SGA.area_lote, logradouro_nome: SI.SGA.logradouro_nome, logradouro_tipo: SI.SGA.logradouro_tipo, bairro_nome: SI.SGA.bairro_nome,
  edificacoes: 'Quantidade de edificações cadastradas sobre o lote', area_edificada: 'Soma das áreas em projeção das edificações sobre o lote, no plano UTM (sem multiplicar pelos pavimentos)' };
const MAX_CAMPOS = 60, MAX_CORPO = 20000, MARCA = /\{\{\s*([A-Za-z_]\w*)\s*\}\}/g;

const erro = m => Object.assign(new Error(m), { status: 400 });
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const txt = (v, max, nome) => { const s = v == null ? '' : String(v).trim(); if (s.length > max) throw erro(nome + ': até ' + max + ' caracteres'); return s; };
const vazio = v => v == null || (typeof v === 'string' && v.trim() === '');

/* ── configuração ────────────────────────────────────────────────────────── */
function conferirCampos(l, bic) {
  if (!Array.isArray(l)) throw erro('informe os campos');
  if (l.length > MAX_CAMPOS) throw erro('até ' + MAX_CAMPOS + ' campos');
  const livres = new Set((bic || []).map(c => c.chave)), vistos = new Set();
  return l.map(bruto => {
    const c = obj(bruto), nome = txt(c.nome, 40, 'nome do campo'), fonte = String(c.fonte || ''), chave = txt(c.chave, 300, nome), tipo = c.tipo || 'texto';
    if (!/^[A-Za-z_]\w*$/.test(nome)) throw erro('nome de campo inválido: ' + (nome || '(vazio)') + ' (letras sem acento, números e sublinhado, começando por letra)');
    if (nome.toLowerCase() === 'segredo') throw erro('“segredo” é o nome reservado da credencial');
    if (vistos.has(nome)) throw erro('o campo “' + nome + '” aparece duas vezes'); vistos.add(nome);
    if (!TIPOS.includes(tipo)) throw erro(nome + ': tipo inválido');
    if (fonte === 'coluna' ? !Object.hasOwn(COLUNAS, chave) : fonte === 'sga' ? !Object.hasOwn(SGA, chave) : fonte === 'bic' ? !livres.has(chave) : !['atributo', 'fixo'].includes(fonte) || !chave)
      throw erro(nome + (fonte === 'bic' ? ': campo do BIC inexistente, desativado ou restrito (campo restrito não é enviado)' : ': escolha de onde vem o valor'));
    const o = { nome, fonte, chave, tipo, obrigatorio: c.obrigatorio === true }, dp = Object.entries(obj(c.depara));
    if (dp.length > 200) throw erro(nome + ': de/para com mais de 200 linhas');
    if (dp.length) { o.depara = {}; dp.forEach(([k, v]) => { const de = SI.chaveDePara(k); if (!de) throw erro(nome + ': linha do de/para sem o valor do cadastro'); o.depara[de] = txt(v, 100, nome); }); }
    return o;
  });
}
const PROIBIDOS = /^(host|content-length|transfer-encoding|connection|accept-encoding|upgrade|te|trailer)$/i;
/** o pedido ao webservice: endereço, cabeçalhos e corpo, com as marcas conferidas */
function conferirPedido(bruto, nomes, consulta) {
  const p = obj(bruto), url = txt(p.url, 600, 'endereço'), o = {};
  if (!url) return {};
  const usa = (t, onde, segredo) => { for (const [, n] of t.matchAll(MARCA)) if (n === 'segredo' ? !segredo : !nomes.has(n)) throw erro(onde + (n === 'segredo' ? ': a credencial não vai no endereço, que fica gravado nos registros do servidor' : ': o campo {{' + n + '}} não está na lista de campos')); if (/\{\{|\}\}/.test(t.replace(MARCA, ''))) throw erro(onde + ': marca de campo mal escrita (use {{nome}})'); };
  usa(url, 'endereço', false); conferir(url.replace(MARCA, '1')); o.url = url;
  if (/\{\{/.test(url.replace(/^https?:\/\/[^/?#]*/i, '')) !== /\{\{/.test(url)) throw erro('endereço: os campos só entram depois do nome do servidor');
  o.metodo = String(p.metodo || 'POST').toUpperCase();
  if (!METODOS.concat(consulta ? ['GET'] : []).includes(o.metodo)) throw erro('método inválido');
  const cs = Array.isArray(p.cabecalhos) ? p.cabecalhos : []; if (cs.length > 15) throw erro('até 15 cabeçalhos');
  o.cabecalhos = cs.map(c => { const nome = txt(obj(c).nome, 80, 'cabeçalho'), valor = txt(obj(c).valor, 500, nome);
    if (!/^[A-Za-z0-9-]+$/.test(nome) || PROIBIDOS.test(nome)) throw erro('cabeçalho não aceito: ' + (nome || '(vazio)')); if (/[\r\n]/.test(valor)) throw erro(nome + ': o valor fica em uma linha'); usa(valor, nome, true); return { nome, valor }; });
  if (o.metodo !== 'GET') {
    o.tipo = p.tipo || 'json'; if (!Object.hasOwn(CORPOS, o.tipo)) throw erro('tipo de corpo inválido');
    o.corpo = txt(p.corpo, MAX_CORPO, 'corpo'); if (!o.corpo) throw erro('escreva o corpo do pedido');
    usa(o.corpo, 'corpo', true);
    if (o.tipo === 'json') { try { JSON.parse(preencher(o.corpo, () => 'x', 'json')); } catch (e) { throw erro('o corpo não é um JSON válido depois de preenchido: ' + e.message.slice(0, 120)); } }
  }
  ['sucesso', 'protocolo', 'erro'].forEach(k => { const v = txt(p[k], 200, k); if (v) o[k] = v; });
  ['protocolo', 'erro'].forEach(k => { if (o[k] && !CAMINHO.test(o[k])) throw erro('caminho inválido na resposta: ' + o[k]); });
  return o;
}
const CAMINHO = /^[^\s.[\]<>]+(\[\d{1,4}\])*(\.[^\s.[\]<>]+(\[\d{1,4}\])*)*$/;
function conferirConfig(b, bic) {
  const c = obj(b), campos = conferirCampos(c.campos || [], bic), nomes = new Set(campos.map(x => x.nome));
  const envio = conferirPedido(c.envio, nomes, false), consulta = conferirPedido(c.consulta, nomes, true), ativo = c.ativo === true;
  if (consulta.url) {
    const l = Array.isArray(obj(c.consulta).leitura) ? c.consulta.leitura : []; if (l.length > MAX_CAMPOS) throw erro('até ' + MAX_CAMPOS + ' campos na leitura');
    consulta.leitura = l.map(x => { const campo = String(obj(x).campo || ''), caminho = txt(obj(x).caminho, 200, campo); if (!nomes.has(campo)) throw erro('leitura da consulta: campo desconhecido'); if (!CAMINHO.test(caminho)) throw erro(campo + ': caminho inválido na resposta'); return { campo, caminho }; });
  }
  const inicio = vazio(c.inicio) ? null : String(c.inicio);
  if (inicio && (!/^20\d\d-\d\d-\d\d$/.test(inicio) || new Date(inicio + 'T12:00:00Z').toISOString().slice(0, 10) !== inicio)) throw erro('data de início inválida');
  if (!['primeiro', 'somente'].includes(c.prioridade || 'primeiro')) throw erro('prioridade inválida');
  if (ativo && !inicio) throw erro('informe a data de início da integração');
  if (ativo && !envio.url) throw erro('configure o envio antes de ligar a integração');
  return { ativo, inicio, prioridade: c.prioridade || 'primeiro', envio, consulta, campos };
}

/* ── valores do lote ─────────────────────────────────────────────────────── */
function converter(c, v) {
  if (c.depara) { const k = SI.chaveDePara(v); if (!Object.hasOwn(c.depara, k)) return { erro: '“' + String(v).slice(0, 40) + '” não está no de/para' }; v = c.depara[k]; }
  if (c.tipo === 'texto') return { valor: typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'sim' : 'não') : String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() };
  if (c.tipo === 'booleano') { const k = SI.chaveDePara(v); return ['TRUE', 'SIM', 'S', '1', 'VERDADEIRO'].includes(k) ? { valor: true } : ['FALSE', 'NAO', 'N', '0', 'FALSO'].includes(k) ? { valor: false } : { erro: 'não é sim nem não' }; }
  const n = SI.numero(v); if (!Number.isFinite(n)) return { erro: 'não é um número' };
  return c.tipo === 'inteiro' ? (Number.isInteger(n) ? { valor: n } : { erro: 'não é um número inteiro' }) : { valor: Math.round(n * 100) / 100 };
}
/** { valores: { nome: valor|null }, problemas: [texto] } */
function valoresDoLote(lote, campos) {
  const valores = {}, problemas = [];
  campos.forEach(c => {
    const v = SI.bruto(lote, c); valores[c.nome] = null;
    if (vazio(v)) { if (c.obrigatorio) problemas.push(c.nome + ': sem valor no cadastro'); return; }
    const r = converter(c, v); if (r.erro) problemas.push(c.nome + ': ' + r.erro); else valores[c.nome] = r.valor;
  });
  return { valores, problemas };
}

/* ── o pedido preenchido ─────────────────────────────────────────────────── */
const XML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
/** troca cada {{nome}} pelo valor, escrito como o lugar pede: dentro de aspas no JSON entra como texto; fora, como número, texto, sim/não ou nulo */
function preencher(modelo, de, modo) {
  return modelo.replace(MARCA, (m, n, pos) => {
    const v = de(n), s = v == null ? '' : String(v);
    if (modo === 'json') { const aspas = (modelo.slice(0, pos).replace(/\\./g, '').match(/"/g) || []).length % 2; return aspas ? JSON.stringify(s).slice(1, -1) : JSON.stringify(v == null ? null : v); }
    if (modo === 'xml') return s.replace(/[&<>"']/g, c => XML[c]);
    if (modo === 'url' || modo === 'form') return encodeURIComponent(s);
    return s.replace(/[^\x20-\x7e\xa0-\xff]/g, ' ');          // cabeçalho
  });
}
function montarPedido(p, valores, segredo) {
  const de = n => (n === 'segredo' ? segredo : valores[n]), h = {};
  p.cabecalhos.forEach(c => { h[c.nome] = preencher(c.valor, de, 'cabecalho'); });
  if (p.corpo && !Object.keys(h).some(k => k.toLowerCase() === 'content-type')) h['Content-Type'] = CORPOS[p.tipo];
  return { metodo: p.metodo, url: preencher(p.url, de, 'url'), cabecalhos: h, corpo: p.corpo ? preencher(p.corpo, de, p.tipo) : null };
}
const usaSegredo = p => !!p.url && p.cabecalhos.map(c => c.valor).concat(p.corpo || '').some(t => [...t.matchAll(MARCA)].some(m => m[1] === 'segredo'));
const segredoDe = ibge => process.env['TRIBUTARIO_SEGREDO_' + ibge] || process.env.TRIBUTARIO_SEGREDO || '';          // a segunda, na instalação de um município só
/** a credencial nunca sai numa resposta, nem se o sistema tributário a repetir */
const mascarar = (t, segredo) => { if (!segredo) return t; let r = String(t); [segredo, JSON.stringify(segredo).slice(1, -1), segredo.replace(/[&<>"']/g, c => XML[c]), encodeURIComponent(segredo)].forEach(s => { r = r.split(s).join('••••••'); }); return r; };

/* ── a resposta ──────────────────────────────────────────────────────────── */
const DESFAZ = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** valor de um caminho: no JSON, "dados.lista[0].numero"; no XML, os nomes dos elementos, um dentro do outro ("resposta.protocolo" ou só "protocolo") */
function lerCaminho(texto, caminho) {
  if (!caminho) return null;
  const t = String(texto).trim();
  if (/^[[{]/.test(t)) {
    let v; try { v = JSON.parse(t); } catch (_) { return null; }
    for (const p of caminho.match(/[^.[\]]+/g)) { if (v == null || !Object.prototype.hasOwnProperty.call(Object(v), p)) return null; v = v[p]; }
    return v == null || typeof v === 'object' ? null : v;
  }
  let resto = t;
  for (const p of caminho.split('.')) {
    const [, nome, n] = /^([^[]+)(?:\[(\d+)\])?/.exec(p), fecha = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), abre = new RegExp('<(?:[\\w-]+:)?' + fecha + '(?:\\s[^<>]*)?(/?)>', 'g');
    let m = null; for (let i = 0; i <= Number(n || 0); i++) { m = abre.exec(resto); if (!m) return null; }
    if (m[1]) return '';
    const fim = new RegExp('</(?:[\\w-]+:)?' + fecha + '\\s*>', 'g'); fim.lastIndex = abre.lastIndex; const f = fim.exec(resto); if (!f) return null;
    resto = resto.slice(abre.lastIndex, f.index);
  }
  const cd = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(resto); if (cd) return cd[1].trim();
  return /</.test(resto) ? null : resto.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (x, nm, d, h) => { if (nm) return DESFAZ[nm.toLowerCase()]; const k = d ? +d : parseInt(h, 16); return k <= 0x10ffff ? String.fromCodePoint(k) : ' '; }).trim();
}
/** { ok, transitorio, protocolo, mensagem } */
function interpretar(r, envio) {
  const curto = v => (v == null || v === '' ? null : String(v).replace(/\s+/g, ' ').trim().slice(0, 300)), falhaSoap = /<(?:[\w-]+:)?Fault[\s>]/.test(r.texto) ? lerCaminho(r.texto, 'faultstring') || lerCaminho(r.texto, 'Reason.Text') || 'falha sem explicação' : null;
  const http = r.status >= 200 && r.status < 300, ok = http && !falhaSoap && (!envio.sucesso || r.texto.includes(envio.sucesso)), dito = curto(lerCaminho(r.texto, envio.erro)) || curto(falhaSoap);
  const p = curto(lerCaminho(r.texto, envio.protocolo));
  if (ok) return { ok, transitorio: false, protocolo: p && p.slice(0, 200), mensagem: null };
  return { ok, transitorio: !falhaSoap && (r.status >= 500 || r.status === 429 || r.status === 408), protocolo: p && p.slice(0, 200),
    mensagem: dito || (http ? 'a resposta não trouxe o texto que indica sucesso' : r.status === 401 || r.status === 403 ? 'o sistema tributário recusou o acesso (HTTP ' + r.status + '): confira a credencial' : 'o sistema tributário respondeu com o erro HTTP ' + r.status) };
}
/** espera até a próxima tentativa automática, em minutos; depois da quinta, só por comando ou mudança no cadastro */
const espera = tentativas => (tentativas > 5 ? null : 5 * Math.pow(3, tentativas - 1));
const mesmo = (a, b) => { if (vazio(a) || vazio(b)) return vazio(a) && vazio(b); const x = SI.numero(a), y = SI.numero(b); return Number.isFinite(x) && Number.isFinite(y) ? Math.abs(x - y) < 0.005 : SI.chaveDePara(a) === SI.chaveDePara(b); };

module.exports = { METODOS, CORPOS, TIPOS, COLUNAS, SGA, conferirCampos, conferirPedido, conferirConfig, valoresDoLote, preencher, montarPedido, usaSegredo, segredoDe, mascarar, lerCaminho, interpretar, espera, mesmo };

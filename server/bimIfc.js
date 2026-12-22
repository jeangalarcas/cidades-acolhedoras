/**
 * SGA — Projetos BIM (IFC) e regras de verificação (IDS) — F061: Planalto nº 233 a 235 · regras, sem banco · rotas em server/routes/bimIfc.js
 *
 * • Projeto BIM: arquivo IFC no formato de troca ISO 10303-21 (STEP, texto), nos esquemas que o visualizador lê com segurança
 *   (web-ifc 0.0.81, That Open Company): IFC2X3, IFC4, IFC4X3 e IFC4X3_ADD2. O servidor confere o cabeçalho (ISO-10303-21;,
 *   HEADER, FILE_SCHEMA) e o fim (END-ISO-10303-21;) e guarda o que o cabeçalho diz (FILE_NAME e FILE_DESCRIPTION). Arquivo
 *   compactado (.ifczip) e ifcXML ainda não são aceitos. O tipo gravado no armazenamento é application/p21 (registro da IANA para
 *   arquivos ISO 10303-21).
 * • Regra de verificação: arquivo IDS 1.0 da buildingSMART (XML, até 2 MB), com o elemento principal <ids> no espaço de nomes
 *   http://standards.buildingsmart.org/IDS e pelo menos uma <specification>. A verificação em si roda no navegador
 *   (public/src/services/verificadorIfc.js).
 */
const BUCKET = 'projetos-bim';
const TIPO = 'application/p21';                      // IANA: ISO 10303-21 (formato de troca STEP)
const TAMANHO_MAX = 50 * 1024 * 1024;                // limite do bucket (o plano gratuito do Supabase aceita até 50 MB por arquivo)
const TAMANHO_MAX_IDS = 2 * 1024 * 1024;
const NS_IDS = 'http://standards.buildingsmart.org/IDS';
/* esquemas que o web-ifc 0.0.81 trata como compatíveis (LookupSchemaId: o nome canônico de cada grupo e o IFC4X3_ADD2) */
const ESQUEMAS = { IFC2X3: 'IFC2X3', IFC4: 'IFC4', IFC4X3: 'IFC4X3_ADD2', IFC4X3_ADD2: 'IFC4X3_ADD2' };

const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
const txt = (v, max) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };

/** decodifica um texto STEP ('...' com '' e \X2\...\X0\, \X\hh e \S\c) */
function textoStep(s) {
  let o = '', i = 0;
  while (i < s.length) {
    if (s.startsWith("''", i)) { o += "'"; i += 2; continue; }
    if (s.startsWith('\\X2\\', i)) {
      const f = s.indexOf('\\X0\\', i + 4); if (f < 0) { o += s.slice(i); break; }
      const hex = s.slice(i + 4, f);
      for (let k = 0; k + 4 <= hex.length; k += 4) o += String.fromCharCode(parseInt(hex.slice(k, k + 4), 16));
      i = f + 4; continue;
    }
    if (s.startsWith('\\X\\', i) && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 3, i + 5))) { o += String.fromCharCode(parseInt(s.slice(i + 3, i + 5), 16)); i += 5; continue; }
    if (s.startsWith('\\S\\', i) && i + 3 < s.length) { o += String.fromCharCode(s.charCodeAt(i + 3) + 128); i += 4; continue; }
    if (s.startsWith('\\\\', i)) { o += '\\'; i += 2; continue; }
    o += s[i]; i++;
  }
  return o;
}
/** argumentos de uma entidade do cabeçalho: textos, listas de textos e $ */
function argumentosStep(corpo) {
  const out = []; let i = 0;
  const lerValor = () => {
    while (i < corpo.length && /\s/.test(corpo[i])) i++;
    const c = corpo[i];
    if (c === "'") {
      let j = i + 1, s = '';
      while (j < corpo.length) { if (corpo[j] === "'" && corpo[j + 1] === "'") { s += "''"; j += 2; continue; } if (corpo[j] === "'") break; s += corpo[j]; j++; }
      i = j + 1; return textoStep(s);
    }
    if (c === '(') { i++; const l = []; while (i < corpo.length) { while (/\s/.test(corpo[i] || '')) i++; if (corpo[i] === ')') { i++; break; } l.push(lerValor()); while (/\s/.test(corpo[i] || '')) i++; if (corpo[i] === ',') i++; } return l; }
    let j = i; while (j < corpo.length && !/[,)]/.test(corpo[j])) j++;
    const t = corpo.slice(i, j).trim(); i = j; return t === '$' || t === '*' ? null : t;
  };
  while (i < corpo.length) { out.push(lerValor()); while (/\s/.test(corpo[i] || '')) i++; if (corpo[i] === ',') i++; else break; }
  return out;
}
function entidadeDoCabecalho(cab, nome) {
  const m = new RegExp('\\b' + nome + '\\s*\\(', 'i').exec(cab);
  if (!m) return null;
  let i = m.index + m[0].length, nivel = 1, emTexto = false;
  for (; i < cab.length; i++) {
    const c = cab[i];
    if (emTexto) { if (c === "'") { if (cab[i + 1] === "'") { i++; continue; } emTexto = false; } continue; }
    if (c === "'") emTexto = true; else if (c === '(') nivel++; else if (c === ')') { nivel--; if (!nivel) break; }
  }
  return nivel ? null : argumentosStep(cab.slice(m.index + m[0].length, i));
}

/** confere o arquivo IFC e devolve o esquema e o que o cabeçalho diz; 415 quando não é IFC, 422 quando é IFC que o sistema não lê */
function lerIfc(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 20) throw erroHttp(415, 'o arquivo não é IFC: envie o arquivo .ifc exportado do programa de projeto');
  if (buf[0] === 0x50 && buf[1] === 0x4B) throw erroHttp(415, 'o arquivo é compactado (.ifczip ou .zip): descompacte e envie o .ifc');
  const bom = buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF ? 3 : 0;
  const ini = buf.toString('latin1', bom, Math.min(buf.length, 65536)).replace(/^\s+/, '');
  if (/^<\?xml|^</.test(ini)) throw erroHttp(415, 'o arquivo é ifcXML: o sistema aceita o IFC no formato de texto (.ifc, ISO 10303-21)');
  if (!/^ISO-10303-21\s*;/.test(ini)) throw erroHttp(415, 'o arquivo não é IFC (não começa por ISO-10303-21;): envie o arquivo .ifc');
  const hl = /HEADER\s*;([\s\S]*?)ENDSEC\s*;/i.exec(ini);
  if (!hl) throw erroHttp(422, 'o cabeçalho do arquivo IFC está incompleto (HEADER ... ENDSEC)');
  /* o cabeçalho deveria vir só em ASCII com os códigos de escape do STEP, mas há programas que gravam acentos direto em UTF-8 */
  let cab = hl[1];
  try { cab = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(hl[1], 'latin1')); } catch (_) { cab = hl[1]; }
  const h = [null, cab];
  const fs = entidadeDoCabecalho(h[1], 'FILE_SCHEMA');
  const lista = fs && Array.isArray(fs[0]) ? fs[0].filter(x => typeof x === 'string') : [];
  if (!lista.length) throw erroHttp(422, 'o cabeçalho do arquivo IFC não informa o esquema (FILE_SCHEMA)');
  const declarado = String(lista[0]).trim().toUpperCase(), esquema = ESQUEMAS[declarado];
  if (!esquema) throw erroHttp(422, 'o arquivo está no esquema ' + declarado + ', que o visualizador não lê com segurança: exporte em IFC2X3, IFC4 ou IFC4X3_ADD2');
  const fim = buf.toString('latin1', Math.max(0, buf.length - 4096));
  if (!/END-ISO-10303-21\s*;\s*$/.test(fim)) throw erroHttp(422, 'o arquivo IFC está incompleto (não termina por END-ISO-10303-21;): envie de novo');
  const fn = entidadeDoCabecalho(h[1], 'FILE_NAME') || [], fd = entidadeDoCabecalho(h[1], 'FILE_DESCRIPTION') || [];
  const lst = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).map(x => txt(x, 200)).slice(0, 10) : []);
  const info = { esquema_arquivo: declarado, nome_arquivo: txt(fn[0], 200), data: txt(fn[1], 40), autores: lst(fn[2]), organizacoes: lst(fn[3]),
    preprocessador: txt(fn[4], 200), sistema_origem: txt(fn[5], 200), autorizacao: txt(fn[6], 200), descricao: lst(fd[0]) };
  for (const k of Object.keys(info)) if (info[k] == null || (Array.isArray(info[k]) && !info[k].length)) delete info[k];
  return { esquema, info };
}

/** confere o texto de um arquivo IDS; 415 quando não é IDS, 422 quando o IDS está incompleto */
function lerIdsTexto(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw erroHttp(400, 'nenhum arquivo recebido');
  if (buf.length > TAMANHO_MAX_IDS) throw erroHttp(413, 'o arquivo IDS passa do limite de ' + Math.round(TAMANHO_MAX_IDS / 1048576) + ' MB');
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { throw erroHttp(422, 'o arquivo IDS não está em UTF-8'); }
  t = t.replace(/^\uFEFF/, '');
  if (/<!DOCTYPE/i.test(t) || /<!ENTITY/i.test(t)) throw erroHttp(422, 'o arquivo IDS não pode ter DOCTYPE nem ENTITY');
  const m = /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<([A-Za-z_][\w.-]*:)?ids[\s>]/.exec(t);
  if (!m) throw erroHttp(415, 'o arquivo não é IDS: o elemento principal tem de ser <ids> (Information Delivery Specification, buildingSMART)');
  if (!t.includes(NS_IDS)) throw erroHttp(415, 'o arquivo não declara o espaço de nomes do IDS (' + NS_IDS + ')');
  const n = (t.match(/<([A-Za-z_][\w.-]*:)?specification[\s>]/g) || []).length;
  if (!n) throw erroHttp(422, 'o IDS não tem nenhuma especificação (<specification>)');
  if (!/<\/([A-Za-z_][\w.-]*:)?ids\s*>\s*$/.test(t)) throw erroHttp(422, 'o arquivo IDS está incompleto (não termina por </ids>)');
  const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const campo = nome => { const r = new RegExp('<(?:[A-Za-z_][\\w.-]*:)?info[\\s>][\\s\\S]*?<(?:[A-Za-z_][\\w.-]*:)?' + nome + '>([\\s\\S]*?)</', 'i').exec(t); return r ? txt(ent(r[1]), 300) : null; };
  const info = { titulo: campo('title'), versao: campo('version'), especificacoes: n };
  if (!info.titulo) delete info.titulo; if (!info.versao) delete info.versao;
  return { conteudo: t, info };
}

function conferirModelo(b, parcial) {
  b = b || {}; const o = {};
  if (!parcial || 'nome' in b) { const n = txt(b.nome, 200); if (!n || n.length < 2 || n.length > 120) throw erroHttp(400, 'o nome do projeto tem de ter de 2 a 120 caracteres'); o.nome = n; }
  if ('descricao' in b) { const d = b.descricao == null ? null : String(b.descricao).trim(); if (d && d.length > 1000) throw erroHttp(400, 'a descrição tem de ter até 1.000 caracteres'); o.descricao = d || null; }
  return o;
}
function conferirRegra(b, parcial) {
  b = b || {}; const o = conferirModelo(b, parcial);
  if ('ativa' in b) { const a = b.ativa; if (a === true || a === 'true' || a === '1' || a === 1) o.ativa = true; else if (a === false || a === 'false' || a === '0' || a === 0) o.ativa = false; else throw erroHttp(400, 'ativa tem de ser verdadeiro ou falso'); }
  return o;
}

module.exports = { BUCKET, TIPO, TAMANHO_MAX, TAMANHO_MAX_IDS, NS_IDS, ESQUEMAS, erroHttp, txt, textoStep, argumentosStep, lerIfc, lerIdsTexto, conferirModelo, conferirRegra };

/**
 * SGA — Planilha .xlsx (Office Open XML, ECMA-376) sem dependência externa (server/xlsx.js)
 *
 * Gera um arquivo .xlsx de verdade: pacote ZIP (deflate) com o tipo de conteúdo, as relações, o livro, os estilos e uma folha
 * por planilha. Texto vai como "inlineStr" (nunca vira fórmula); números como número, com formato de 0, 2 ou 4 casas ou %.
 *
 *   planilha({ folhas: [{ nome, colunas: [{ titulo, largura?, tipo? }], linhas: [[valor, ...]], antes?: [[texto]] }] }) → Buffer
 *   tipo: 'texto' (padrão) | 'int' | 'num2' | 'num4' | 'pct2' (valor em %, ex.: 57,14 → mostra 57,14%)
 *   antes: linhas de texto acima do cabeçalho (título, data, observações); a primeira fica em negrito.
 *   célula: valor, ou { v, tipo } para dar à célula um formato diferente do da coluna.
 */
const zlib = require('node:zlib');

/* ── ZIP ─────────────────────────────────────────────────────────────── */
const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TAB[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(arquivos, data = new Date()) {
  const dosT = (data.getHours() << 11) | (data.getMinutes() << 5) | (data.getSeconds() >> 1);
  const dosD = ((Math.max(1980, data.getFullYear()) - 1980) << 9) | ((data.getMonth() + 1) << 5) | data.getDate();
  const locais = [], central = []; let pos = 0;
  arquivos.forEach(({ nome, conteudo }) => {
    const n = Buffer.from(nome, 'utf8'), dados = Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(conteudo, 'utf8');
    const comp = zlib.deflateRawSync(dados, { level: 9 }), crc = crc32(dados);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(dosT, 10); h.writeUInt16LE(dosD, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(dados.length, 22); h.writeUInt16LE(n.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(dosT, 12); c.writeUInt16LE(dosD, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(dados.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42);
    locais.push(h, n, comp); central.push(c, n); pos += 30 + n.length + comp.length;
  });
  const cd = Buffer.concat(central), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10); fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...locais, cd, fim]);
}

/* ── planilha ────────────────────────────────────────────────────────── */
const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// estilos: 0 normal · 1 cabeçalho · 2 inteiro · 3 duas casas · 4 quatro casas · 5 % duas casas · 6 título (negrito)
const ESTILO = { texto: 0, int: 2, num2: 3, num4: 4, pct2: 5 };
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.0000"/><numFmt numFmtId="166" formatCode="#,##0.00&quot;%&quot;"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6ECE9"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>' +
  '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function nomeFolha(s, usados) {
  let n = String(s || 'Planilha').replace(/[\[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Planilha', b = n, i = 2;
  while (usados.has(n.toLowerCase())) { const suf = ' (' + i++ + ')'; n = b.slice(0, 31 - suf.length) + suf; }
  usados.add(n.toLowerCase()); return n;
}
function celula(ref, v, estilo) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return Number.isFinite(v) ? '<c r="' + ref + '"' + (estilo ? ' s="' + estilo + '"' : '') + '><v>' + v + '</v></c>' : '';
  if (typeof v === 'boolean') v = v ? 'sim' : 'não';
  return '<c r="' + ref + '" t="inlineStr"' + (estilo ? ' s="' + estilo + '"' : '') + '><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
}
function folhaXml(f) {
  const cols = f.colunas || [], antes = f.antes || [], linhas = f.linhas || [];
  let r = 0; const rows = [];
  antes.forEach((l, i) => { r++; rows.push('<row r="' + r + '">' + (Array.isArray(l) ? l : [l]).map((v, j) => celula(col(j) + r, v, i === 0 ? 6 : 0)).join('') + '</row>'); });
  if (antes.length) r++;                                               // uma linha em branco antes do cabeçalho
  const cab = r + 1;
  r++; rows.push('<row r="' + r + '">' + cols.map((c, j) => celula(col(j) + r, c.titulo, 1)).join('') + '</row>');
  // célula: valor, ou { v, tipo } para um formato só dela (ex.: folha de resumo com número de 2 e de 4 casas na mesma coluna)
  const val = v => (typeof v === 'number' || v == null || typeof v === 'boolean' ? v : String(v));
  linhas.forEach(l => { r++; rows.push('<row r="' + r + '">' + l.map((v, j) => (v && typeof v === 'object' && 'v' in v)
    ? celula(col(j) + r, val(v.v), ESTILO[v.tipo] || 0) : celula(col(j) + r, val(v), ESTILO[(cols[j] || {}).tipo] || 0)).join('') + '</row>'); });
  const larg = cols.length ? '<cols>' + cols.map((c, j) => '<col min="' + (j + 1) + '" max="' + (j + 1) + '" width="' + (c.largura || 14) + '" customWidth="1"/>').join('') + '</cols>' : '';
  const pane = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + cab + '" topLeftCell="A' + (cab + 1) + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  const filtro = cols.length && linhas.length ? '<autoFilter ref="A' + cab + ':' + col(cols.length - 1) + (cab + linhas.length) + '"/>' : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    pane + larg + '<sheetData>' + rows.join('') + '</sheetData>' + filtro + '</worksheet>';
}
function planilha({ folhas, autor }) {
  if (!Array.isArray(folhas) || !folhas.length) throw new Error('planilha sem folhas');
  const usados = new Set(), nomes = folhas.map(f => nomeFolha(f.nome, usados)), agora = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const arq = [
    { nome: '[Content_Types].xml', conteudo: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      nomes.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>' },
    { nome: '_rels/.rels', conteudo: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
    { nome: 'docProps/core.xml', conteudo: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:creator>' + esc(autor || 'SGA') + '</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + agora + '</dcterms:created></cp:coreProperties>' },
    { nome: 'xl/workbook.xml', conteudo: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      nomes.map((n, i) => '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets>' +
      // filtro de cada folha: nome definido _xlnm._FilterDatabase (o Excel o recria se faltar, mas assim abre sem reparo)
      '<definedNames>' + folhas.map((f, i) => {
        const cols = (f.colunas || []).length, lin = (f.linhas || []).length; if (!cols || !lin) return '';
        const cab = (f.antes || []).length ? f.antes.length + 2 : 1;
        return '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + esc(nomes[i]).replace(/'/g, "''") + '\'!$A$' + cab + ':$' + col(cols - 1) + '$' + (cab + lin) + '</definedName>';
      }).join('') + '</definedNames></workbook>' },
    { nome: 'xl/_rels/workbook.xml.rels', conteudo: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      nomes.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
      '<Relationship Id="rId' + (nomes.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { nome: 'xl/styles.xml', conteudo: STYLES },
    ...folhas.map((f, i) => ({ nome: 'xl/worksheets/sheet' + (i + 1) + '.xml', conteudo: folhaXml(f) })),
  ];
  return zip(arq);
}

module.exports = { planilha, zip, crc32, col };

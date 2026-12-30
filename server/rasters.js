/**
 * SGA — Imagens TIFF georreferenciadas do município: regras do envio em partes (F066: Luiziana nº 145 a 148) · rotas em routes/rasters.js
 *
 * O arquivo é cortado em partes de 8 MB. Quem envia manda primeiro o SHA-256 de cada parte; a impressão do arquivo sai deles e do tamanho, e diz se ele
 * já foi enviado. O tamanho da parte faz parte dessa conta: mudar PARTE muda a impressão dos arquivos novos.
 */
const crypto = require('node:crypto');

const BUCKET = 'rasters', MB = 1024 * 1024, PARTE = 8 * MB;
/**
 * Espaço reservado para as imagens, somando todos os municípios. Quando o projeto passa da cota de armazenamento do plano, o Supabase recusa os envios e
 * também as leituras (402) de TODOS os arquivos, fotos e anexos inclusive; por isso há um teto. RASTER_TOTAL_MB muda o valor (no servidor).
 */
const limite = () => (Number(process.env.RASTER_TOTAL_MB) || 500) * MB;

function erroHttp(status, msg, dados) { return Object.assign(new Error(msg), { status, dados }); }
const inteiro = (v, min) => Number.isInteger(v) && v >= min;
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

/** { tamanho, partes: [sha256 de cada parte] } → com a impressão do arquivo */
function conferirConteudo(b) {
  const { tamanho, partes } = b || {};
  if (!inteiro(tamanho, 1)) throw erroHttp(400, 'informe o tamanho do arquivo, em bytes');
  if (!Array.isArray(partes) || partes.length !== Math.ceil(tamanho / PARTE) || !partes.every(p => /^[0-9a-f]{64}$/.test(p))) throw erroHttp(400, 'informe o SHA-256 de cada parte de 8 MB do arquivo, na ordem');
  return { tamanho, partes, impressao: sha256(tamanho + '\n' + partes.join('\n')) };
}
/** o nome, sem caminho nem sinais que não servem a nome de arquivo, e o que foi lido do cabeçalho do TIFF */
function conferirDescricao(b) {
  const nome = String(b.nome || '').normalize('NFC').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, ' ').replace(/\.tiff?$/i, '').replace(/\s+/g, ' ').trim().slice(0, 120).trim();
  if (!nome) throw erroHttp(400, 'informe o nome do arquivo');
  const i = b.info || {};
  if (!['largura', 'altura', 'bandas', 'bits'].every(k => inteiro(i[k], 1))) throw erroHttp(400, 'informe largura, altura, bandas e bits por banda da imagem');
  if (i.epsg !== null && !(inteiro(i.epsg, 1024) && i.epsg <= 32766)) throw erroHttp(400, 'código EPSG inválido');          // 1024 a 32766: a faixa dos códigos EPSG no GeoTIFF
  return { nome: nome + '.tif', largura: i.largura, altura: i.altura, bandas: i.bandas, bits: i.bits, epsg: i.epsg };
}
/** { tipo, fonte, datum_vertical, publicado } de um modelo de elevação (F068) */
function conferirElevacao(b) {
  const txt = (v, max) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); if (s.length > max) throw erroHttp(400, 'texto muito longo: até ' + max + ' caracteres'); return s || null; };
  if (!b || !['MDT', 'MDS'].includes(b.tipo)) throw erroHttp(400, 'diga se o modelo é MDT (terreno) ou MDS (superfície)');
  return { tipo: b.tipo, fonte: txt(b.fonte, 200), datum_vertical: txt(b.datum_vertical, 80), publicado: b.publicado === true };
}
/** "bytes=a-b", "bytes=a-" ou "bytes=-n" → [começo, fim], no máximo de um arquivo com total bytes; null: sem faixa; false: a faixa não existe */
function faixaDe(cabecalho, total) {
  if (!cabecalho) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecalho); if (!m || (!m[1] && !m[2])) return false;
  const a = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2])), b = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  return a <= b ? [a, b] : false;
}
/** os quatro primeiros bytes de um TIFF (42) ou BigTIFF (43), nas duas ordens de bytes */
const ehTiff = b => /^(II[*+]\0|MM\0[*+])$/.test(b.subarray(0, 4).toString('latin1'));

module.exports = { BUCKET, MB, PARTE, limite, erroHttp, sha256, conferirConteudo, conferirDescricao, conferirElevacao, faixaDe, ehTiff };

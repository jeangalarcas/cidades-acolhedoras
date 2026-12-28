/**
 * SGA — Arquivos anexos no Supabase Storage (server/armazenamento.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Os anexos do cadastro ficam no bucket PRIVADO "cadastro-anexos". Só esta API,
 * com a chave de serviço, grava, apaga e gera o endereço assinado de validade
 * curta que o usuário logado recebe para abrir o arquivo. A chave de serviço
 * nunca vai para o navegador.
 *
 * Também confere o TIPO do arquivo pelo conteúdo (assinatura dos primeiros bytes),
 * e não pelo nome nem pelo tipo que o navegador informou.
 */
const crypto = require('node:crypto');

const BUCKET = 'cadastro-anexos';
const TAMANHO_MAX = 10 * 1024 * 1024;      // igual ao limite do bucket
const VALIDADE_S = 10 * 60;                // endereço assinado: 10 minutos

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const EXT_DO_TIPO = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', [DOCX]: 'docx', [XLSX]: 'xlsx' };

/** Tipo do arquivo pelo conteúdo; null quando não é um dos aceitos. */
function tipoDoConteudo(buf, nome) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const ini = (...b) => b.every((v, i) => buf[i] === v);
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (ini(0xFF, 0xD8, 0xFF)) return 'image/jpeg';
  if (ini(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (ini(0x50, 0x4B, 0x03, 0x04)) {                           // pacote ZIP: só os do Office, reconhecidos pela pasta interna
    const txt = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1') + buf.subarray(Math.max(0, buf.length - 65536)).toString('latin1');
    const ext = String(nome || '').toLowerCase().split('.').pop();
    if (ext === 'docx' && txt.includes('word/')) return DOCX;
    if (ext === 'xlsx' && txt.includes('xl/')) return XLSX;
  }
  return null;
}

/**
 * O navegador manda o nome do arquivo em UTF-8, mas a leitura do multipart o entrega como Latin-1 (acentos trocados).
 * Refaz em UTF-8; se o nome já veio certo (tem caractere fora do Latin-1) ou a conversão não fecha, fica como veio.
 */
function nomeDoEnvio(n) {
  n = String(n || '');
  if (/[^\u0000-\u00ff]/.test(n)) return n;
  const u = Buffer.from(n, 'latin1').toString('utf8');
  return u.includes('\ufffd') ? n : u;
}

/** Nome para guardar e mostrar: sem caminho, sem caracteres de controle, até 120 caracteres, com a extensão do tipo conferido. */
function nomeLimpo(nome, tipo) {
  let n = String(nome || '').normalize('NFC').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  const ext = EXT_DO_TIPO[tipo];
  const base = n.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/^\.+/, '').trim().slice(0, 120 - (ext ? ext.length + 1 : 0)).trim() || 'arquivo';
  return ext ? base + '.' + ext : base;
}

/** Pasta dos arquivos gerais: até 3 níveis, nomes simples; '' = raiz. Devolve null se inválida. */
function pastaLimpa(p) {
  if (p == null || String(p).trim() === '') return '';
  const partes = String(p).normalize('NFC').split('/').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!partes.length) return '';
  if (partes.length > 3 || partes.some(s => s.length > 40 || !/^[\p{L}\p{N} ._-]+$/u.test(s) || /^\.+$/.test(s))) return null;
  return partes.join('/');
}

/** Caminho no bucket: município/camada/feição/aleatório.ext — o nome original NÃO entra no caminho. */
function caminhoNovo(ibge, camada, feicaoId, tipo) {
  return ibge + '/' + camada + '/' + (camada === 'projeto' ? 'geral' : String(feicaoId)) + '/' + crypto.randomUUID() + '.' + EXT_DO_TIPO[tipo];
}

function cfg(opts) {
  const base = ((opts && opts.base) || process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const chave = (opts && opts.chave) || process.env.SUPABASE_SERVICE_KEY || '';
  if (!base || !chave) { const e = new Error('armazenamento de arquivos não configurado no servidor'); e.status = 503; throw e; }
  return { base, chave, fetchFn: (opts && opts.fetch) || fetch, bucket: (opts && opts.bucket) || BUCKET };   // bucket: outro bucket privado (ex.: imagens-360)
}
const cab = (chave, extra) => Object.assign({ Authorization: 'Bearer ' + chave, apikey: chave }, extra);
const codPath = c => String(c).split('/').map(encodeURIComponent).join('/');
function erroArm(msg, status) { const e = new Error(msg); e.status = status || 502; return e; }

async function enviar(caminho, buffer, tipo, opts) {
  const { base, chave, fetchFn, bucket } = cfg(opts);
  let r;
  try {
    r = await fetchFn(base + '/storage/v1/object/' + bucket + '/' + codPath(caminho), {
      method: 'POST', headers: cab(chave, { 'Content-Type': tipo, 'x-upsert': 'false' }), body: buffer, signal: AbortSignal.timeout((opts && opts.timeoutMs) || 60000),
    });
  } catch (_) { throw erroArm('o armazenamento de arquivos não respondeu; nada foi gravado'); }
  if (!r.ok) {
    let det = ''; try { const j = await r.json(); det = (j && (j.message || j.error)) || ''; } catch (_) {}
    if (/bucket not found/i.test(det)) throw erroArm('o local dos anexos ainda não foi criado neste ambiente; nada foi gravado', 503);
    console.error('[anexos] envio recusado pelo armazenamento: HTTP ' + r.status + ' ' + det);
    throw erroArm('o armazenamento de arquivos recusou o envio; nada foi gravado');
  }
  return true;
}

/** Endereço assinado (validade curta) para abrir ou baixar o arquivo com o nome original. */
async function assinar(caminho, nomeDownload, opts) {
  const { base, chave, fetchFn, bucket } = cfg(opts);
  const validade = (opts && opts.validade) || VALIDADE_S;
  let lista;
  try {
    const r = await fetchFn(base + '/storage/v1/object/sign/' + bucket, {
      method: 'POST', headers: cab(chave, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: validade, paths: [caminho] }), signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    lista = await r.json();
  } catch (e) { console.error('[anexos] assinatura falhou:', e.message); throw erroArm('não foi possível gerar o endereço do arquivo agora'); }
  const it = Array.isArray(lista) ? lista.find(x => x && x.path === caminho) : null;
  if (!it || !it.signedURL || it.error) throw erroArm('o arquivo não foi encontrado no armazenamento', 404);
  const rel = String(it.signedURL);
  const abs = /^https?:\/\//.test(rel) ? rel : encodeURI(base + '/storage/v1' + (rel.startsWith('/') ? '' : '/') + rel);
  return { url: abs + (nomeDownload ? '&download=' + encodeURIComponent(nomeDownload) : ''), expira_em_s: validade };
}

/** Conteúdo do arquivo, lido com a chave de serviço (rota oficial de leitura de bucket privado: /object/authenticated/…). opts.faixa: [início, tamanho], para ler só um trecho. */
async function baixar(caminho, opts) {
  const { base, chave, fetchFn, bucket } = cfg(opts), [ini, tam] = (opts && opts.faixa) || [];
  let r;
  try {
    r = await fetchFn(base + '/storage/v1/object/authenticated/' + bucket + '/' + codPath(caminho), { headers: cab(chave, tam ? { Range: 'bytes=' + ini + '-' + (ini + tam - 1) } : {}), signal: AbortSignal.timeout((opts && opts.timeoutMs) || 15000) });
  } catch (_) { throw erroArm('o armazenamento de arquivos não respondeu'); }
  if (r.status === 400 || r.status === 404) throw erroArm('o arquivo não foi encontrado no armazenamento', 404);
  if (!r.ok) { console.error('[anexos] leitura recusada pelo armazenamento: HTTP ' + r.status); throw erroArm('o armazenamento de arquivos recusou a leitura'); }
  const b = Buffer.from(await r.arrayBuffer());
  return tam && r.status === 200 ? b.subarray(ini, ini + tam) : b;          // 200: o armazenamento mandou o arquivo inteiro, e não o trecho
}

async function remover(caminhos, opts) {
  const { base, chave, fetchFn, bucket } = cfg(opts);
  let r;
  try {
    r = await fetchFn(base + '/storage/v1/object/' + bucket, {
      method: 'DELETE', headers: cab(chave, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: caminhos }), signal: AbortSignal.timeout(20000),
    });
  } catch (_) { throw erroArm('o armazenamento de arquivos não respondeu; nada foi excluído'); }
  if (!r.ok) { console.error('[anexos] exclusão recusada pelo armazenamento: HTTP ' + r.status); throw erroArm('o armazenamento de arquivos recusou a exclusão; nada foi excluído'); }
  return true;
}

module.exports = { BUCKET, TAMANHO_MAX, VALIDADE_S, EXT_DO_TIPO, tipoDoConteudo, nomeDoEnvio, nomeLimpo, pastaLimpa, caminhoNovo, enviar, assinar, baixar, remover };

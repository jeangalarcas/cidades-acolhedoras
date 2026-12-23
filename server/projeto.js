/**
 * SGA — Projeto por município (F006: Luiziana nº 3 a 6, 10 e 11; Treze de Maio nº 7 a 10).
 *
 * Um projeto é uma prefeitura atendida pelo SGA, identificada pelo código IBGE do município. Os dados do cadastro já são
 * separados por município (coluna cod_ibge em todas as tabelas do cadastro, do PGV, do cadastro rural, do processo digital e
 * dos perfis; as tabelas filhas seguem a mãe), e toda rota com login confere o município da rota. Aqui ficam:
 *   • a configuração do projeto: nome, status (ativo, em implantação ou inativo), descrição, apelido da URL, regra de acesso,
 *     logotipo e banner da tela de login;
 *   • a regra de acesso que o projeto impõe (conferida em server/auth.js e em server/permissoes.js):
 *       inativo  → só o administrador do SGA entra no município; os canais públicos (consulta pública, autocadastro e
 *                  aplicativo do cidadão) também deixam de atender;
 *       restrito → só quem tem perfil ativo no município (os demais usuários logados deixam de ver o cadastro dele);
 *       aberto   → como antes: todo usuário logado pesquisa, vê anexos e o histórico; o resto depende do perfil.
 *   • a conferência das imagens (PNG, JPEG ou WebP, tipo e tamanho em pixels lidos do próprio conteúdo).
 * O estado do projeto fica em memória por 30 s (cada instância da API); uma gravação nesta instância vale na hora.
 */
const db = require('./db');
const A = require('./armazenamento');

const STATUS = ['ativo', 'implantacao', 'inativo'];
const ACESSO = ['aberto', 'restrito'];
const ROTULO_STATUS = { ativo: 'Ativo', implantacao: 'Em implantação', inativo: 'Inativo' };
const APELIDO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CAMPOS = ['apelido', 'nome', 'status', 'descricao', 'acesso'];
const IMAGENS = {
  logo:   { rotulo: 'logotipo', bytes: 1024 * 1024,     min: [32, 32],  max: [2000, 2000] },
  banner: { rotulo: 'banner',   bytes: 3 * 1024 * 1024, min: [300, 60], max: [4000, 4000] },
};
const TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp'];
const VALIDADE_MS = 30 * 1000;

const erroHttp = (status, message) => Object.assign(new Error(message), { status });

/** confere o corpo do PUT: só os campos conhecidos, com os valores aceitos; lança 400 */
function conferir(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw erroHttp(400, 'envie os dados do projeto (objeto)');
  for (const k of Object.keys(b)) if (!CAMPOS.includes(k)) throw erroHttp(400, 'campo desconhecido: ' + String(k).slice(0, 30));
  const nome = typeof b.nome === 'string' ? b.nome.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome do projeto tem de 2 a 120 caracteres');
  const status = b.status == null ? 'ativo' : b.status;
  if (!STATUS.includes(status)) throw erroHttp(400, 'status não aceito (use ' + STATUS.join(', ') + ')');
  const acesso = b.acesso == null ? 'aberto' : b.acesso;
  if (!ACESSO.includes(acesso)) throw erroHttp(400, 'acesso não aceito (use ' + ACESSO.join(' ou ') + ')');
  if (b.descricao != null && typeof b.descricao !== 'string') throw erroHttp(400, 'a descrição é um texto');
  const descricao = String(b.descricao || '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (descricao.length > 1000) throw erroHttp(400, 'a descrição tem no máximo 1000 caracteres');
  let apelido = b.apelido == null || b.apelido === '' ? null : b.apelido;
  if (apelido !== null && (typeof apelido !== 'string' || apelido.length > 60 || !APELIDO.test(apelido)))
    throw erroHttp(400, 'apelido inválido: use letras minúsculas sem acento, números e hífen (até 60)');
  return { apelido, nome, status, descricao: descricao || null, acesso };
}

/** largura e altura lidas do conteúdo (PNG, JPEG ou WebP); null se o cabeçalho não fecha */
function dimensoes(buf, tipo) {
  if (!Buffer.isBuffer(buf)) return null;
  const par = (w, h) => (w > 0 && h > 0 ? { largura: w, altura: h } : null);
  if (tipo === 'image/png') {
    if (buf.length < 24 || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
    return par(buf.readUInt32BE(16), buf.readUInt32BE(20));
  }
  if (tipo === 'image/jpeg') {
    let i = 2;
    while (i + 3 < buf.length) {
      if (buf[i] !== 0xFF) return null;
      const m = buf[i + 1];
      if (m === 0xFF) { i++; continue; }                                         // bytes de preenchimento
      if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }           // marcadores sem tamanho
      if (m === 0xD9 || m === 0xDA) return null;                                  // fim ou dados antes do quadro
      const tam = buf.readUInt16BE(i + 2);
      if (tam < 2) return null;
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        if (i + 9 > buf.length) return null;
        return par(buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5));             // SOFn: P, altura, largura
      }
      i += 2 + tam;
    }
    return null;
  }
  if (tipo === 'image/webp') {
    if (buf.length < 30) return null;
    const ch = buf.toString('latin1', 12, 16);
    if (ch === 'VP8 ') {
      if (buf[23] !== 0x9D || buf[24] !== 0x01 || buf[25] !== 0x2A) return null;
      return par(buf.readUInt16LE(26) & 0x3FFF, buf.readUInt16LE(28) & 0x3FFF);
    }
    if (ch === 'VP8L') {
      if (buf[20] !== 0x2F) return null;
      const b = buf.readUInt32LE(21);
      return par((b & 0x3FFF) + 1, ((b >>> 14) & 0x3FFF) + 1);
    }
    if (ch === 'VP8X') return par(1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3));
  }
  return null;
}

/** confere a imagem enviada: tipo pelo conteúdo, bytes e pixels; devolve { tipo, bytes, largura, altura } ou lança 400/413 */
function conferirImagem(qual, buf) {
  const L = Object.prototype.hasOwnProperty.call(IMAGENS, qual) ? IMAGENS[qual] : null;
  if (!L) throw erroHttp(404, 'imagem desconhecida');
  if (!Buffer.isBuffer(buf) || !buf.length) throw erroHttp(400, 'envie a imagem no campo "arquivo"');
  if (buf.length > L.bytes) throw erroHttp(413, 'o ' + L.rotulo + ' passa do limite de ' + (L.bytes / 1048576) + ' MB');
  const tipo = A.tipoDoConteudo(buf, '');
  if (!TIPOS_IMAGEM.includes(tipo)) throw erroHttp(400, 'o ' + L.rotulo + ' precisa ser uma imagem PNG, JPEG ou WebP (conferido pelo conteúdo do arquivo)');
  const d = dimensoes(buf, tipo);
  if (!d) throw erroHttp(400, 'não foi possível ler o tamanho da imagem: o arquivo parece danificado');
  if (d.largura < L.min[0] || d.altura < L.min[1] || d.largura > L.max[0] || d.altura > L.max[1])
    throw erroHttp(400, 'o ' + L.rotulo + ' tem ' + d.largura + ' × ' + d.altura + ' px; o aceito vai de ' + L.min.join(' × ') + ' a ' + L.max.join(' × ') + ' px');
  return { tipo, bytes: buf.length, largura: d.largura, altura: d.altura };
}

/* ── estado do projeto (status e acesso), em memória por 30 s ── */
const _cache = new Map();
async function estado(ibge) {
  const c = _cache.get(ibge);
  if (c && c.ate > Date.now()) return c.v;
  let v = null;
  try {
    const r = await db.query('SELECT status, acesso FROM public.cfg_projeto WHERE cod_ibge = $1', [ibge]);
    v = r.rows[0] ? { status: r.rows[0].status, acesso: r.rows[0].acesso } : null;
  } catch (e) {
    if (e.code !== '42P01') { console.error('[projeto]', e.message); throw erroHttp(500, 'falha ao conferir o projeto do município'); }
  }
  _cache.set(ibge, { v, ate: Date.now() + VALIDADE_MS });
  return v;
}
function esquecer(ibge) { if (ibge == null) _cache.clear(); else _cache.delete(ibge); }

const TEXTO_INATIVO = 'o projeto deste município está inativo: só o administrador do SGA tem acesso';
const TEXTO_RESTRITO = 'o projeto deste município é restrito aos usuários com perfil no município: peça o acesso ao administrador';

/** recusa (texto) do projeto para o usuário logado no município, ou null quando pode seguir; o administrador sempre segue */
async function recusaDoProjeto(usuario, ibge) {
  if (!usuario || usuario.admin) return null;
  const e = await estado(ibge);
  if (!e) return null;
  if (e.status === 'inativo') return TEXTO_INATIVO;
  if (e.acesso === 'restrito') {
    const a = await require('./permissoes').acessoDe(usuario, ibge);
    if (!a.perfil) return TEXTO_RESTRITO;
  }
  return null;
}

/** canais públicos do município (sem login): consulta pública, ficha pública, autocadastro e aplicativo do cidadão.
 *  A configuração (…/publico/campos, …/autocadastro/config, /api/app/…/config) segue com o administrador. */
const PUBLICO = [/^\/api\/publico\/(\d{7})(?:\/|$)/, /^\/api\/processo\/(\d{7})\/publico\//,
                 /^\/api\/cadastro\/(\d{7})\/(?:publico\/(?:lote|edificacao)\/|autocadastro\/?$)/,
                 /^\/api\/app\/(\d{7})\/(?:situacao|conta|camadas?|solicitacao)(?:\/|$)/];   // conta e camadas do aplicativo (F147)
function bloqueioPublico() {
  return async (req, res, next) => {
    let m = null;
    for (const re of PUBLICO) { m = re.exec(req.path); if (m) break; }
    if (!m) return next();
    try {
      const e = await estado(parseInt(m[1], 10));
      if (e && e.status === 'inativo') return res.status(403).json({ erro: 'o projeto deste município está inativo', projeto: 'inativo' });
      next();
    } catch (e) { res.status(e.status || 500).json({ erro: e.message }); }
  };
}

module.exports = { STATUS, ACESSO, ROTULO_STATUS, APELIDO, CAMPOS, IMAGENS, TIPOS_IMAGEM, VALIDADE_MS, TEXTO_INATIVO, TEXTO_RESTRITO,
                   conferir, dimensoes, conferirImagem, estado, esquecer, recusaDoProjeto, bloqueioPublico, _cache };

/**
 * SGA — Projeto por município (F006: Luiziana nº 3 a 6, 10 e 11; Treze de Maio nº 7 a 10). Regras em server/projeto.js.
 *
 *   GET    /api/projetos/publico/:chave            (público) identidade da tela de login: nome, status, descrição, imagens e cor
 *                                                  — chave = código IBGE ou apelido do projeto (o da URL login.html?projeto=…)
 *   GET    /api/projetos/publico/:ibge/logo|banner (público) a imagem (lida do bucket privado pela API; nunca o endereço do bucket)
 *   GET    /api/projetos/:ibge                     (admin)   configuração completa e limites das imagens
 *   PUT    /api/projetos/:ibge                     (admin)   { apelido, nome, status, descricao, acesso } — grava (cria na primeira vez)
 *   PUT    /api/projetos/:ibge/logo|banner         (admin)   multipart, campo "arquivo": troca a imagem
 *   DELETE /api/projetos/:ibge/logo|banner         (admin)   retira a imagem
 *
 * As imagens ficam no bucket privado "cadastro-anexos", em <IBGE>/identidade/<logo|banner>/<aleatório>.<ext>; o tipo e o tamanho
 * em pixels são conferidos pelo conteúdo. A tela de login só recebe o que é público por natureza (nome, status, descrição,
 * imagens e cor principal do município); a regra de acesso e quem alterou ficam só para o administrador.
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const db = require('../db');
const { exigirAdmin } = require('../auth');
const A = require('../armazenamento');
const P = require('../projeto');
const AP = require('./aparencia');

const ibgeOk = s => /^\d{7}$/.test(String(s || ''));
const semTabela = e => e && e.code === '42P01';
function falha(res, e) {
  if (e && e.status && e.status < 500) return res.status(e.status).json({ erro: e.message });
  if (semTabela(e)) return res.status(503).json({ erro: 'o projeto por município ainda não foi habilitado neste ambiente' });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'este apelido já é usado pelo projeto de outro município' });
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  console.error('[projetos]', e && e.message);
  res.status(500).json({ erro: 'falha no projeto do município' });
}
const LISTA = ['cod_ibge', 'apelido', 'nome', 'status', 'descricao', 'acesso', 'logo', 'banner', 'criado_em', 'atualizado_por', 'atualizado_em'];
const COLS = LISTA.join(', '), COLS_P = LISTA.map(c => 'p.' + c).join(', ');
const ehImagem = q => Object.prototype.hasOwnProperty.call(P.IMAGENS, q);
const versaoDe = img => (img && img.caminho ? String(img.caminho).split('/').pop().split('.')[0] : null);
const imgPublica = (ibge, qual, img) => (img && img.caminho ? { url: '/api/projetos/publico/' + ibge + '/' + qual + '?v=' + versaoDe(img), largura: img.largura, altura: img.altura } : null);
const imgAdmin = (ibge, qual, img) => (img && img.caminho ? Object.assign(imgPublica(ibge, qual, img), { tipo: img.tipo, bytes: img.bytes, enviado_em: img.enviado_em || null }) : null);
function paraAdmin(r) {
  return { cod_ibge: r.cod_ibge, apelido: r.apelido, nome: r.nome, status: r.status, descricao: r.descricao, acesso: r.acesso,
           logo: imgAdmin(r.cod_ibge, 'logo', r.logo), banner: imgAdmin(r.cod_ibge, 'banner', r.banner),
           criado_em: r.criado_em, atualizado_por: r.atualizado_por, atualizado_em: r.atualizado_em };
}
const LIMITES = Object.fromEntries(Object.entries(P.IMAGENS).map(([k, L]) => [k, { bytes: L.bytes, min: L.min, max: L.max, tipos: P.TIPOS_IMAGEM }]));

/* ── público: identidade da tela de login ── */
router.get('/publico/:chave', async (req, res) => {
  const c = String(req.params.chave || '');
  const porIbge = ibgeOk(c);
  if (!porIbge && (c.length > 60 || !P.APELIDO.test(c))) return res.status(400).json({ erro: 'projeto inválido' });
  try {
    const r = await db.query(`SELECT ${COLS} FROM public.cfg_projeto WHERE ${porIbge ? 'cod_ibge = $1' : 'apelido = $1'}`, [porIbge ? parseInt(c, 10) : c]);
    const p = r.rows[0];
    res.set('Cache-Control', 'public, max-age=60');
    if (!p) return res.status(404).json({ erro: 'projeto não encontrado' });
    let cor = null;
    try {
      const a = await db.query(`SELECT preferencias FROM public.cfg_aparencia WHERE escopo = 'municipio' AND chave = $1`, [String(p.cod_ibge)]);
      const v = a.rows[0] && a.rows[0].preferencias && a.rows[0].preferencias.cor;
      if (AP.OPCOES.cor.includes(v)) cor = v;
    } catch (e) { if (!semTabela(e)) throw e; }
    res.json({ cod_ibge: p.cod_ibge, apelido: p.apelido, nome: p.nome, status: p.status, status_rotulo: P.ROTULO_STATUS[p.status],
               descricao: p.descricao, logo: imgPublica(p.cod_ibge, 'logo', p.logo), banner: imgPublica(p.cod_ibge, 'banner', p.banner), cor });
  } catch (e) {
    if (semTabela(e)) return res.status(404).json({ erro: 'projeto não encontrado' });
    falha(res, e);
  }
});

/* imagens: o caminho no bucket é imutável (nome aleatório); com ?v= da versão atual o navegador guarda por um ano */
const _imagens = new Map();       // caminho → Buffer, até 24 MB nesta instância
let _bytesImagens = 0;
function guardarImagem(caminho, buf) {
  if (buf.length > 4 * 1024 * 1024) return;
  _imagens.set(caminho, buf); _bytesImagens += buf.length;
  for (const [k, v] of _imagens) { if (_bytesImagens <= 24 * 1024 * 1024) break; _imagens.delete(k); _bytesImagens -= v.length; }
}
router.get('/publico/:ibge/:qual', async (req, res) => {
  const { ibge, qual } = req.params;
  if (!ibgeOk(ibge) || !ehImagem(qual)) return res.status(404).json({ erro: 'imagem não encontrada' });
  try {
    const r = await db.query(`SELECT ${qual} AS img FROM public.cfg_projeto WHERE cod_ibge = $1`, [parseInt(ibge, 10)]);
    const img = r.rows[0] && r.rows[0].img;
    if (!img || !img.caminho || !P.TIPOS_IMAGEM.includes(img.tipo)) return res.status(404).json({ erro: 'imagem não encontrada' });
    const v = versaoDe(img), etag = '"' + v + '"';
    res.set({ 'ETag': etag, 'Cache-Control': req.query.v === v ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
              'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Security-Policy': "default-src 'none'" });
    if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(etag)) return res.status(304).end();
    let buf = _imagens.get(img.caminho);
    if (!buf) { buf = await A.baixar(img.caminho); guardarImagem(img.caminho, buf); }
    res.type(img.tipo).send(buf);
  } catch (e) {
    if (semTabela(e)) return res.status(404).json({ erro: 'imagem não encontrada' });
    falha(res, e);
  }
});

/* ── administrador ── */
const exigirIbge = (req, res, next) => (ibgeOk(req.params.ibge) ? next() : res.status(400).json({ erro: 'código IBGE inválido' }));

router.get('/:ibge', exigirIbge, exigirAdmin, async (req, res) => {
  const ibge = parseInt(req.params.ibge, 10);
  res.set('Cache-Control', 'private, no-store');
  try {
    const r = await db.query(`SELECT ${COLS} FROM public.cfg_projeto WHERE cod_ibge = $1`, [ibge]);
    res.json({ habilitado: true, cod_ibge: ibge, projeto: r.rows[0] ? paraAdmin(r.rows[0]) : null, limites: LIMITES, status: P.ROTULO_STATUS });
  } catch (e) {
    if (semTabela(e)) return res.json({ habilitado: false, cod_ibge: ibge, projeto: null, limites: LIMITES, status: P.ROTULO_STATUS });
    falha(res, e);
  }
});

router.put('/:ibge', exigirIbge, exigirAdmin, async (req, res) => {
  const ibge = parseInt(req.params.ibge, 10);
  try {
    const d = P.conferir(req.body);
    const r = await db.query(`INSERT INTO public.cfg_projeto (cod_ibge, apelido, nome, status, descricao, acesso, atualizado_por, atualizado_em)
        VALUES ($1, $2, $3, $4, $5, $6, $7, now())
        ON CONFLICT (cod_ibge) DO UPDATE SET apelido = EXCLUDED.apelido, nome = EXCLUDED.nome, status = EXCLUDED.status, descricao = EXCLUDED.descricao,
          acesso = EXCLUDED.acesso, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()
        RETURNING ${COLS}`, [ibge, d.apelido, d.nome, d.status, d.descricao, d.acesso, req.usuario.email || null]);
    P.esquecer(ibge);
    res.json(paraAdmin(r.rows[0]));
  } catch (e) { falha(res, e); }
});

/** troca (ou retira, com null) a imagem e devolve a linha nova com a imagem que estava em `velho`; null se não há projeto.
 *  FOR UPDATE: duas trocas ao mesmo tempo esperam uma pela outra, e a segunda recebe como "velho" a imagem da primeira. */
async function trocar(ibge, qual, json, quem) {
  const r = await db.query(`WITH antes AS (SELECT cod_ibge, ${qual} AS velho FROM public.cfg_projeto WHERE cod_ibge = $1 FOR UPDATE)
      UPDATE public.cfg_projeto p SET ${qual} = $2::jsonb, atualizado_por = $3, atualizado_em = now() FROM antes WHERE p.cod_ibge = antes.cod_ibge
      RETURNING ${COLS_P}, antes.velho`, [ibge, json, quem]);
  return r.rows[0] || null;
}

/* o corpo (até 3 MB) só é lido depois de conferido o perfil admin */
const MAIOR = Math.max(...Object.values(P.IMAGENS).map(L => L.bytes));
const upload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: MAIOR, fields: 2, fieldSize: 200 } });
const receber = (req, res, next) => upload.single('arquivo')(req, res, err => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'a imagem passa do limite de ' + (MAIOR / 1048576) + ' MB' });
  res.status(400).json({ erro: 'envio inválido: mande a imagem no campo "arquivo"' });
});
const exigirImagem = (req, res, next) => (ehImagem(req.params.qual) ? next() : res.status(404).json({ erro: 'imagem desconhecida (use logo ou banner)' }));

router.put('/:ibge/:qual', exigirIbge, exigirImagem, exigirAdmin, receber, async (req, res) => {
  const ibge = parseInt(req.params.ibge, 10), qual = req.params.qual;
  let novo = null;
  try {
    const info = P.conferirImagem(qual, req.file && req.file.buffer);
    const existe = await db.query('SELECT 1 FROM public.cfg_projeto WHERE cod_ibge = $1', [ibge]);
    if (!existe.rows[0]) throw Object.assign(new Error('grave primeiro o nome do projeto; depois envie o ' + P.IMAGENS[qual].rotulo), { status: 409 });
    novo = A.caminhoNovo(ibge, 'identidade', qual, info.tipo);
    await A.enviar(novo, req.file.buffer, info.tipo);
    const img = Object.assign({ caminho: novo }, info, { enviado_em: new Date().toISOString() });
    const r = await trocar(ibge, qual, JSON.stringify(img), req.usuario.email || null);    // a imagem que estava é lida na mesma trava da troca
    if (!r) throw Object.assign(new Error('projeto não encontrado'), { status: 404 });
    novo = null;
    const velho = r.velho;
    if (velho && velho.caminho && velho.caminho !== img.caminho) A.remover([velho.caminho]).catch(e => console.error('[projetos] imagem antiga ficou no armazenamento:', e.message));
    res.json(paraAdmin(r));
  } catch (e) {
    if (novo) A.remover([novo]).catch(() => {});      // gravou o arquivo mas não o registro: não deixa sobra
    falha(res, e);
  }
});

router.delete('/:ibge/:qual', exigirIbge, exigirImagem, exigirAdmin, async (req, res) => {
  const ibge = parseInt(req.params.ibge, 10), qual = req.params.qual;
  try {
    const r = await trocar(ibge, qual, null, req.usuario.email || null);
    if (!r) return res.status(404).json({ erro: 'projeto não encontrado' });
    if (r.velho && r.velho.caminho) A.remover([r.velho.caminho]).catch(e => console.error('[projetos] imagem retirada ficou no armazenamento:', e.message));
    res.json(paraAdmin(r));
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports.LIMITES = LIMITES;
module.exports._imagens = _imagens;

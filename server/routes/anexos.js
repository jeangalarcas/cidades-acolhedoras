/**
 * SGA — Anexos do cadastro imobiliário (server/routes/anexos.js)
 *
 *   GET    /api/cadastro/:ibge/anexos?camada=&id=     usuário logado → anexos de uma feição; sem filtro, todos (árvore de arquivos). No logradouro, os de todos os trechos de mesmo nome
 *   GET    /api/cadastro/:ibge/anexo/:aid/link        usuário logado → endereço assinado de 10 minutos para abrir o arquivo (?baixar=1: para baixar com o nome original)
 *   POST   /api/cadastro/:ibge/anexos                 só admin · multipart: arquivo, camada, id | pasta, descricao
 *   DELETE /api/cadastro/:ibge/anexo/:aid             só admin · { motivo } — apaga o arquivo e mantém o registro, marcado como excluído
 *
 * O arquivo fica no bucket privado "cadastro-anexos" (server/armazenamento.js); a tabela cad_anexos
 * guarda quem enviou, quando, e quem excluiu e por quê. O tipo é conferido pelo conteúdo do arquivo.
 * Sem a migração 2026-12-18_temas_e_anexos.sql as rotas respondem 503 e nada é gravado.
 */
const express = require('express');
const envio = require('../envio');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const PERM = require('../permissoes');   // F018: ver e gravar arquivos conforme o perfil no município
const A = require('../armazenamento');

const TABELAS = { lotes: 'cad_lotes', quadras: 'cad_quadras', logradouros: 'cad_logradouros', edificacoes: 'cad_edificacoes', secoes: 'cad_secoes', rural: 'rur_imoveis' };
const MAX_POR_FEICAO = 30;
const upload = envio({ files: 1, fileSize: A.TAMANHO_MAX, fields: 8, fieldSize: 2000 });

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v || '')) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cad_anexos"/.test(e.message || ''))
    return res.status(503).json({ erro: 'os anexos ainda não foram habilitados neste ambiente', habilitado: false });
  console.error('[anexos]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o anexo' });
}
const erroHttp = (status, message) => Object.assign(new Error(message), { status });

const COLUNAS = `a.id, a.camada, a.feicao_id, a.pasta, a.nome, a.tipo, a.tamanho, a.descricao, a.enviado_por_email, a.enviado_em`;

router.get('/:ibge/anexos', PERM.exigirPermissao('arquivos'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const camada = req.query.camada ? String(req.query.camada) : null;
    if (camada) {
      if (camada !== 'projeto' && !TABELAS[camada]) return res.status(400).json({ erro: 'camada inválida' });
      const id = camada === 'projeto' ? null : idDe(req.query.id);
      if (camada !== 'projeto' && id == null) return res.status(400).json({ erro: 'informe o id da feição' });
      // o logradouro é guardado em trechos: os documentos de qualquer trecho valem para a via inteira (F124: Planalto nº 60)
      const via = camada === 'logradouros' ? ` OR a.feicao_id IN (SELECT x.id FROM cad_logradouros x JOIN cad_logradouros y ON y.cod_ibge = x.cod_ibge AND y.nome = x.nome WHERE y.cod_ibge = $1::int AND y.id = $3::bigint)` : '';
      const r = await db.query(
        `SELECT ${COLUNAS} FROM cad_anexos a
          WHERE a.cod_ibge = $1::int AND a.camada = $2 AND a.excluido_em IS NULL AND ($3::bigint IS NULL OR a.feicao_id = $3::bigint${via})
          ORDER BY a.enviado_em DESC, a.id DESC LIMIT 200`, [ibge, camada, id]);
      return res.json({ habilitado: true, itens: r.rows });
    }
    // árvore de arquivos do município: com o rótulo da feição, quando ela ainda existe (a seção só entra quando a tabela dela existe)
    const secoes = await require('./cadastro')._temTabela('cad_secoes');
    const r = await db.query(
      `SELECT ${COLUNAS},
              CASE a.camada WHEN 'lotes' THEN (SELECT coalesce(nullif(l.cod_lote, ''), nullif(l.inscricao, '')) FROM cad_lotes l WHERE l.id = a.feicao_id AND l.cod_ibge = a.cod_ibge)
                            WHEN 'quadras' THEN (SELECT q.nome FROM cad_quadras q WHERE q.id = a.feicao_id AND q.cod_ibge = a.cod_ibge)
                            WHEN 'logradouros' THEN (SELECT g.nome FROM cad_logradouros g WHERE g.id = a.feicao_id AND g.cod_ibge = a.cod_ibge)${secoes ? `
                            WHEN 'secoes' THEN (SELECT 'Seção ' || s.codigo FROM cad_secoes s WHERE s.id = a.feicao_id AND s.cod_ibge = a.cod_ibge)` : ''} END AS rotulo
         FROM cad_anexos a
        WHERE a.cod_ibge = $1::int AND a.excluido_em IS NULL
        ORDER BY a.camada, a.pasta NULLS FIRST, a.feicao_id, a.nome LIMIT 2000`, [ibge]);
    res.json({ habilitado: true, itens: r.rows });
  } catch (e) { falha(res, e); }
});

router.get('/:ibge/anexo/:aid/link', PERM.exigirPermissao('arquivos'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const aid = idDe(req.params.aid); if (aid == null) return res.status(400).json({ erro: 'anexo inválido' });
  try {
    const r = await db.query(`SELECT id, nome, tipo, caminho FROM cad_anexos WHERE id = $1::bigint AND cod_ibge = $2::int AND excluido_em IS NULL`, [aid, ibge]);
    if (!r.rows.length) return res.status(404).json({ erro: 'anexo não encontrado' });
    const a = r.rows[0], link = await A.assinar(a.caminho, req.query.baixar === '1' ? a.nome : null);   // sem baixar=1 o arquivo abre no navegador
    try { require('./acessos').registrar(req.usuario, 'exportacao', 'anexo ' + a.id + ': ' + a.nome, req); } catch (_) {}
    res.set('Cache-Control', 'no-store').json({ url: link.url, expira_em_s: link.expira_em_s, nome: a.nome, tipo: a.tipo });
  } catch (e) { falha(res, e); }
});

/* o corpo (até 10 MB) só é lido depois de conferido o perfil admin */
const receber = (req, res, next) => upload.single('arquivo')(req, res, err => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'o arquivo passa do limite de 10 MB' });
  res.status(400).json({ erro: 'envio inválido: mande um arquivo no campo "arquivo"' });
});

router.post('/:ibge/anexos', PERM.exigirPermissao('arquivos_gravar'), receber, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  let caminho = null, enviado = false;
  try {
    const b = req.body || {}, f = req.file;
    const camada = String(b.camada || '');
    if (camada !== 'projeto' && !TABELAS[camada]) throw erroHttp(400, 'camada inválida');
    const id = camada === 'projeto' ? null : idDe(b.id);
    if (camada !== 'projeto' && id == null) throw erroHttp(400, 'informe o id da feição');
    const pasta = camada === 'projeto' ? A.pastaLimpa(b.pasta) : null;
    if (camada === 'projeto' && pasta === null) throw erroHttp(400, 'pasta inválida: use até 3 níveis, com letras, números, espaço, ponto, hífen e sublinhado');
    if (!f || !f.buffer || !f.buffer.length) throw erroHttp(400, 'nenhum arquivo recebido');
    const nomeBruto = A.nomeDoEnvio(f.originalname);
    const tipo = A.tipoDoConteudo(f.buffer, nomeBruto);
    if (!tipo) throw erroHttp(415, 'tipo de arquivo não aceito: envie PDF, JPEG, PNG, WebP, DOCX ou XLSX');
    const nome = A.nomeLimpo(nomeBruto, tipo);
    const descricao = String(b.descricao || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;

    if (camada !== 'projeto') {
      const ex = await db.query(`SELECT 1 FROM ${TABELAS[camada]} WHERE id = $1::bigint AND cod_ibge = $2::int`, [id, ibge]);
      if (!ex.rows.length) throw erroHttp(404, 'a feição não existe neste município');
    }
    const qt = await db.query(
      `SELECT count(*)::int AS n FROM cad_anexos WHERE cod_ibge = $1::int AND camada = $2 AND excluido_em IS NULL AND feicao_id IS NOT DISTINCT FROM $3::bigint
          AND ($2 <> 'projeto' OR coalesce(pasta, '') = $4)`, [ibge, camada, id, pasta || '']);
    if (qt.rows[0].n >= MAX_POR_FEICAO) throw erroHttp(409, 'limite de ' + MAX_POR_FEICAO + ' anexos atingido' + (camada === 'projeto' ? ' nesta pasta' : ' nesta feição'));

    caminho = A.caminhoNovo(ibge, camada, id, tipo);
    await A.enviar(caminho, f.buffer, tipo); enviado = true;
    const r = await db.query(
      `INSERT INTO cad_anexos (cod_ibge, camada, feicao_id, pasta, nome, tipo, tamanho, caminho, descricao, enviado_por_id, enviado_por_email)
       VALUES ($1::int, $2, $3::bigint, $4, $5, $6, $7::int, $8, $9, $10, $11)
       RETURNING id, camada, feicao_id, pasta, nome, tipo, tamanho, descricao, enviado_por_email, enviado_em`,
      [ibge, camada, id, camada === 'projeto' ? (pasta || null) : null, nome, tipo, f.buffer.length, caminho, descricao, req.usuario.id, req.usuario.email]);
    res.status(201).json({ ok: true, anexo: r.rows[0] });
  } catch (e) {
    if (enviado && caminho) { try { await A.remover([caminho]); } catch (_) { console.error('[anexos] arquivo sem registro ficou no armazenamento: ' + caminho); } }
    falha(res, e);
  }
});

router.delete('/:ibge/anexo/:aid', PERM.exigirPermissao('arquivos_gravar'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const aid = idDe(req.params.aid); if (aid == null) return res.status(400).json({ erro: 'anexo inválido' });
  const motivo = String((req.body && req.body.motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (motivo.length < 5) return res.status(400).json({ erro: 'informe o motivo da exclusão (pelo menos 5 caracteres)' });
  try {
    const r = await db.query(`SELECT id, caminho FROM cad_anexos WHERE id = $1::bigint AND cod_ibge = $2::int AND excluido_em IS NULL`, [aid, ibge]);
    if (!r.rows.length) return res.status(404).json({ erro: 'anexo não encontrado' });
    await A.remover([r.rows[0].caminho]);                       // primeiro o arquivo: se falhar, o registro continua valendo
    await db.query(`UPDATE cad_anexos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1::bigint AND excluido_em IS NULL`, [aid, req.usuario.email, motivo]);
    res.json({ ok: true });
  } catch (e) { falha(res, e); }
});

module.exports = router;

/**
 * SGA — Anexos das feições das camadas vetoriais do município (F043, parte 2: Luiziana nº 73; Treze de Maio nº 82, "painel lateral com edição de
 * atributos, anexos e histórico de alterações") · tabela cam_anexos, da migração 2026-12-27_camadas_painel.sql (sem ela, 503) · os arquivos ficam no
 * bucket privado "cadastro-anexos" (server/armazenamento.js), como os do cadastro (routes/anexos.js).
 *
 * /api/camadas (login):
 *   GET    /:ibge/camada/:id/feicao/:fid/anexos            arquivos ou camadas_gravar · os anexos da feição, do mais recente para o mais antigo
 *   POST   /:ibge/camada/:id/feicao/:fid/anexos            arquivos_gravar ou camadas_gravar · multipart: arquivo[, descricao] — até 30 por feição
 *   GET    /:ibge/camada/:id/anexo/:aid/link[?baixar=1]    arquivos ou camadas_gravar · endereço assinado de 10 minutos
 *   DELETE /:ibge/camada/:id/anexo/:aid                    arquivos_gravar ou camadas_gravar · { motivo } — apaga o arquivo; o registro fica, como excluído
 *
 * Vale sempre só para as camadas que a pessoa vê (pesquisa, e o estado de publicação). Cada inclusão e exclusão entra no histórico da feição, na mesma
 * transação. Excluir a camada apaga os arquivos dela (routes/camadasVetoriais.js). Não saem na consulta pública nem na exportação.
 */
const express = require('express');
const multer = require('multer');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const C = require('../camadasVetoriais');
const { rota, numero, quem, exigirLer, camadaDe, feicaoDe, anotar, transacao, podeArquivos } = require('./camadasVetoriais')._h;

const { erroHttp } = C;
const MAX_POR_FEICAO = 30;          // o mesmo limite dos anexos do cadastro
const upload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: A.TAMANHO_MAX, fields: 4, fieldSize: 2000 } }).single('arquivo');
const COLS = 'id, nome, tipo, tamanho, descricao, enviado_por_email, enviado_em';
const saida = r => Object.assign(r, { id: Number(r.id) });

/** confere a permissão dos arquivos e se a pessoa vê a camada; devolve os estados de publicação que ela vê */
async function conferir(req, ibge, id, recurso) {
  const estados = await exigirLer(req, ibge);
  if (!(await podeArquivos(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso));
  await camadaDe(db.query.bind(db), ibge, id, false, estados);
  return estados;
}
/** o arquivo (até 10 MB) só é lido depois da conferência */
const receber = (req, res) => new Promise((ok, erro) => upload(req, res, e => (!e ? ok() : erro(e.code === 'LIMIT_FILE_SIZE' ? erroHttp(413, 'o arquivo passa do limite de 10 MB') : erroHttp(400, 'envio inválido: mande um arquivo no campo "arquivo"')))));
async function anexoDe(q, id, aid) {
  const r = (await q(`SELECT feicao_id, nome, tipo, caminho FROM cam_anexos WHERE camada_id = $1 AND id = $2 AND excluido_em IS NULL`, [id, aid])).rows[0];
  if (!r) throw erroHttp(404, 'anexo não encontrado');
  return r;
}

router.get('/:ibge/camada/:id/feicao/:fid/anexos', exigirLogin, rota(async (req, res, ibge, id) => {
  const fid = numero(req.params.fid, 'feição inválida'), q = db.query.bind(db);
  await conferir(req, ibge, id, 'arquivos');
  await feicaoDe(q, id, fid);
  const { rows } = await q(`SELECT ${COLS} FROM cam_anexos WHERE feicao_id = $1 AND excluido_em IS NULL ORDER BY id DESC`, [fid]);
  res.set('Cache-Control', 'no-store').json({ feicao: fid, limite: MAX_POR_FEICAO, anexos: rows.map(saida) });
}));

router.post('/:ibge/camada/:id/feicao/:fid/anexos', exigirLogin, rota(async (req, res, ibge, id) => {
  const fid = numero(req.params.fid, 'feição inválida'), estados = await conferir(req, ibge, id, 'arquivos_gravar');
  await feicaoDe(db.query.bind(db), id, fid);
  await receber(req, res);
  const f = req.file;
  if (!f || !f.size) throw erroHttp(400, 'nenhum arquivo recebido');
  const bruto = A.nomeDoEnvio(f.originalname), tipo = A.tipoDoConteudo(f.buffer, bruto);
  if (!tipo) throw erroHttp(415, 'tipo de arquivo não aceito: envie PDF, JPEG, PNG, WebP, DOCX ou XLSX');
  const nome = A.nomeLimpo(bruto, tipo), descricao = String((req.body || {}).descricao || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  const caminho = A.caminhoNovo(ibge, 'camadas', fid, tipo);
  await A.enviar(caminho, f.buffer, tipo);
  let a;
  try {
    a = await transacao(async q => {
      // a linha da camada fica travada até o fim: o limite vale também para dois envios ao mesmo tempo, e a camada não é excluída no meio
      await camadaDe(q, ibge, id, true, estados);
      const n = (await q(`SELECT count(*)::int AS n FROM cam_anexos WHERE feicao_id = $1 AND excluido_em IS NULL`, [fid])).rows[0].n;
      if (n >= MAX_POR_FEICAO) throw erroHttp(409, 'limite de ' + MAX_POR_FEICAO + ' anexos por feição');
      const ins = await q(`INSERT INTO cam_anexos (camada_id, feicao_id, cod_ibge, nome, tipo, tamanho, caminho, descricao, enviado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${COLS}`,
        [id, fid, ibge, nome, tipo, f.size, caminho, descricao, quem(req)]);
      await anotar(q, req, ibge, id, fid, 'anexo_incluido', nome, { antes: {}, depois: descricao ? { 'descrição': descricao } : {} });
      return ins.rows[0];
    });
  } catch (e) {
    try { await A.remover([caminho]); } catch (_) { console.error('[camadas] arquivo sem registro ficou no armazenamento: ' + caminho); }
    throw e;
  }
  res.status(201).json(saida(a));
}));

router.get('/:ibge/camada/:id/anexo/:aid/link', exigirLogin, rota(async (req, res, ibge, id) => {
  const aid = numero(req.params.aid, 'anexo inválido');
  await conferir(req, ibge, id, 'arquivos');
  const a = await anexoDe(db.query.bind(db), id, aid), l = await A.assinar(a.caminho, req.query.baixar === '1' ? a.nome : null);          // sem baixar=1 o arquivo abre no navegador
  require('./acessos').registrar(req.usuario, 'exportacao', 'anexo de camada ' + aid + ': ' + a.nome, req);
  res.set('Cache-Control', 'no-store').json({ url: l.url, expira_em_s: l.expira_em_s, nome: a.nome, tipo: a.tipo });
}));

router.delete('/:ibge/camada/:id/anexo/:aid', exigirLogin, rota(async (req, res, ibge, id) => {
  const aid = numero(req.params.aid, 'anexo inválido'), estados = await conferir(req, ibge, id, 'arquivos_gravar'), motivo = C.conferirMotivo((req.body || {}).motivo);
  await transacao(async q => {
    await camadaDe(q, ibge, id, true, estados);
    const a = await anexoDe(q, id, aid);
    await q(`UPDATE cam_anexos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [aid, quem(req), motivo]);
    await anotar(q, req, ibge, id, a.feicao_id, 'anexo_excluido', a.nome, { antes: {}, depois: { motivo } });
    await A.remover([a.caminho]);          // por último: se o armazenamento falhar, o registro continua valendo
  });
  res.json({ excluido: aid });
}));

module.exports = router;

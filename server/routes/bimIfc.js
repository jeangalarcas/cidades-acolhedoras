/**
 * SGA — Projetos BIM (IFC) e regras de verificação (IDS) — F061: Planalto nº 233 a 235 · regras em server/bimIfc.js · tabelas da
 * migração 2026-12-22_projetos_bim.sql e bucket privado "projetos-bim" (sem a migração, as rotas respondem 503).
 *
 * /api/bim (login; ver = permissão de pesquisa no município; gravar = administrador ou bim_gravar):
 *   GET    /:ibge/config                    o que o usuário pode e os limites
 *   GET    /:ibge/modelos                   projetos BIM do município
 *   POST   /:ibge/modelos                   gravar · multipart: arquivo (IFC), [nome], [descricao]
 *   PUT    /:ibge/modelo/:id                gravar · { nome, descricao }
 *   DELETE /:ibge/modelo/:id                gravar · { motivo } — apaga o arquivo e mantém o registro, marcado como excluído
 *   GET    /:ibge/modelo/:id/link[?baixar=1]  endereço assinado de 10 minutos para o visualizador (ou para baixar, com o nome)
 *   GET    /:ibge/regras                    regras IDS do município (quem não grava vê só as ativas)
 *   GET    /:ibge/regra/:id                 a regra com o texto do IDS (para a verificação no navegador)
 *   POST   /:ibge/regras                    gravar · multipart: arquivo (IDS), [nome], [descricao]
 *   PUT    /:ibge/regra/:id                 gravar · { nome, descricao, ativa }
 *   DELETE /:ibge/regra/:id                 gravar · { motivo } — exclusão lógica
 */
const express = require('express');
const multer = require('multer');
const crypto = require('node:crypto');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const B = require('../bimIfc');

const { erroHttp } = B;
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const ARM = { bucket: B.BUCKET, timeoutMs: 180000 };
function falha(res, e) {
  if (e && e.status === 503 && /local dos anexos/.test(e.message || '')) return res.status(503).json({ erro: 'o local dos projetos BIM ainda não foi criado neste ambiente; nada foi gravado' });
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}));
  if (e && e.code === '42P01' && /"bim_/.test(e.message || '')) return res.status(503).json({ erro: 'os projetos BIM ainda não foram habilitados neste ambiente', habilitado: false });
  console.error('[bim]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar os projetos BIM' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
async function nivel(req, ibge) {
  const a = await PERM.acessoDe(req.usuario, ibge), r = a.recursos;
  const gravar = a.admin || r.includes('bim_gravar');
  return { admin: a.admin, gravar, ver: gravar || r.includes('pesquisa') };
}
async function leitor(req, ibge) { const n = await nivel(req, ibge); if (!n.ver) throw erroHttp(403, PERM.texto403('pesquisa')); return n; }
async function exigirGravar(req, ibge) { const n = await nivel(req, ibge); if (!n.gravar) throw erroHttp(403, PERM.texto403('bim_gravar')); return n; }
const motivoDe = req => { const m = B.txt(req.body && req.body.motivo, 500) || ''; if (m.length < 5) throw erroHttp(400, 'informe o motivo da exclusão (pelo menos 5 caracteres)'); return m; };

const COLS_MOD = `id, nome, descricao, tamanho, esquema, info, enviado_por_email, enviado_em, atualizado_por_email, atualizado_em`;
const modSaida = (r, gravar) => {
  const o = { id: Number(r.id), nome: r.nome, descricao: r.descricao, tamanho: Number(r.tamanho), esquema: r.esquema, info: r.info || {}, enviado_em: r.enviado_em };
  if (gravar) Object.assign(o, { enviado_por_email: r.enviado_por_email, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
  return o;
};
const COLS_REG = `id, nome, descricao, info, ativa, criado_por_email, criado_em, atualizado_por_email, atualizado_em`;
const regSaida = (r, gravar) => {
  const o = { id: Number(r.id), nome: r.nome, descricao: r.descricao, info: r.info || {}, ativa: !!r.ativa, criado_em: r.criado_em };
  if (gravar) Object.assign(o, { criado_por_email: r.criado_por_email, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
  if (r.conteudo !== undefined) o.conteudo = r.conteudo;
  return o;
};
async function modDe(ibge, id) {
  const r = (await db.query(`SELECT ${COLS_MOD}, caminho FROM bim_modelos WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!r) throw erroHttp(404, 'projeto não encontrado');
  return r;
}
async function regDe(ibge, id, n, comTexto) {
  const r = (await db.query(`SELECT ${COLS_REG}${comTexto ? ', conteudo' : ''} FROM bim_regras WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL AND (ativa OR $3::boolean)`,
    [ibge, id, !!n.gravar])).rows[0];
  if (!r) throw erroHttp(404, 'regra não encontrada');
  return r;
}

/* o corpo só é lido depois de conferida a permissão */
const receber = (limite, campos) => {
  const up = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: limite, fields: campos, fieldSize: 2000 } });
  return (req, res, next) => up.single('arquivo')(req, res, err => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'o arquivo passa do limite de ' + Math.round(limite / 1048576) + ' MB' });
    res.status(400).json({ erro: 'envio inválido: mande um arquivo no campo "arquivo"' });
  });
};

/* ── configuração ─────────────────────────────────────────────────────── */
router.get('/:ibge/config', exigirLogin, rota(async (req, res, ibge) => {
  const n = await leitor(req, ibge);
  res.set('Cache-Control', 'no-store').json({ gravar: n.gravar, admin: n.admin, tamanho_max: B.TAMANHO_MAX, tamanho_max_ids: B.TAMANHO_MAX_IDS,
    esquemas: ['IFC2X3', 'IFC4', 'IFC4X3_ADD2'] });
}));

/* ── projetos (IFC) ───────────────────────────────────────────────────── */
router.get('/:ibge/modelos', exigirLogin, rota(async (req, res, ibge) => {
  const n = await leitor(req, ibge);
  const { rows } = await db.query(`SELECT ${COLS_MOD} FROM bim_modelos WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome), id`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => modSaida(r, n.gravar)) });
}));

router.post('/:ibge/modelos', PERM.exigirPermissao('bim_gravar'), receber(B.TAMANHO_MAX, 6), rota(async (req, res, ibge) => {
  await exigirGravar(req, ibge);
  const f = req.file, b = req.body || {};
  if (!f || !f.buffer || !f.buffer.length) throw erroHttp(400, 'nenhum arquivo recebido');
  const lido = B.lerIfc(f.buffer);
  const nomeArq = A.nomeDoEnvio(f.originalname).replace(/\.ifc$/i, '');
  const o = B.conferirModelo({ nome: B.txt(b.nome, 200) || B.txt(nomeArq, 120) || 'projeto', descricao: b.descricao }, false);
  const caminho = ibge + '/' + crypto.randomUUID() + '.ifc';
  await A.enviar(caminho, f.buffer, B.TIPO, ARM);
  try {
    const { rows } = await db.query(`INSERT INTO bim_modelos (cod_ibge, nome, descricao, caminho, tamanho, esquema, info, enviado_por_email)
                                     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) RETURNING ${COLS_MOD}`,
      [ibge, o.nome, o.descricao || null, caminho, f.buffer.length, lido.esquema, JSON.stringify(lido.info), quem(req)]);
    res.status(201).json({ ok: true, modelo: modSaida(rows[0], true) });
  } catch (e) {
    try { await A.remover([caminho], ARM); } catch (_) { console.error('[bim] arquivo sem registro ficou no armazenamento: ' + caminho); }
    throw e;
  }
}));

router.put('/:ibge/modelo/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigirGravar(req, ibge);
  const atual = await modDe(ibge, id);
  const o = B.conferirModelo(req.body, true), campos = Object.keys(o);
  if (!campos.length) return res.json({ ok: true, nada: true, modelo: modSaida(atual, true) });
  const sets = campos.map((k, i) => k + ' = $' + (i + 3));
  const { rows } = await db.query(`UPDATE bim_modelos SET ${sets.join(', ')}, atualizado_por_email = $${campos.length + 3}, atualizado_em = now()
                                    WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_MOD}`, [ibge, id, ...campos.map(k => o[k]), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'projeto não encontrado');
  res.json({ ok: true, modelo: modSaida(rows[0], true) });
}));

router.delete('/:ibge/modelo/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigirGravar(req, ibge);
  const motivo = motivoDe(req);
  const r = await modDe(ibge, id);
  await A.remover([r.caminho], ARM);                         // primeiro o arquivo: se falhar, o registro continua valendo
  await db.query(`UPDATE bim_modelos SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`,
    [ibge, id, quem(req), motivo]);
  res.json({ ok: true });
}));

router.get('/:ibge/modelo/:id/link', exigirLogin, rota(async (req, res, ibge, id) => {
  await leitor(req, ibge);
  const r = await modDe(ibge, id), baixar = req.query.baixar === '1';
  const l = await A.assinar(r.caminho, baixar ? r.nome.replace(/[\\/:*?"<>|]+/g, '_') + '.ifc' : null, ARM);
  if (baixar) { try { require('./acessos').registrar(req.usuario, 'exportacao', 'projeto BIM ' + r.id + ': ' + r.nome, req); } catch (_) {} }
  res.set('Cache-Control', 'no-store').json({ url: l.url, expira_em_s: l.expira_em_s, nome: r.nome, tamanho: Number(r.tamanho), esquema: r.esquema });
}));

/* ── regras de verificação (IDS) ──────────────────────────────────────── */
router.get('/:ibge/regras', exigirLogin, rota(async (req, res, ibge) => {
  const n = await leitor(req, ibge);
  const { rows } = await db.query(`SELECT ${COLS_REG} FROM bim_regras WHERE cod_ibge = $1 AND excluido_em IS NULL AND (ativa OR $2::boolean) ORDER BY lower(nome), id`, [ibge, !!n.gravar]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => regSaida(r, n.gravar)) });
}));

router.get('/:ibge/regra/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await leitor(req, ibge);
  res.set('Cache-Control', 'no-store').json({ regra: regSaida(await regDe(ibge, id, n, true), n.gravar) });
}));

router.post('/:ibge/regras', PERM.exigirPermissao('bim_gravar'), receber(B.TAMANHO_MAX_IDS, 6), rota(async (req, res, ibge) => {
  await exigirGravar(req, ibge);
  const f = req.file, b = req.body || {};
  if (!f || !f.buffer || !f.buffer.length) throw erroHttp(400, 'nenhum arquivo recebido');
  const lido = B.lerIdsTexto(f.buffer);
  const nomeArq = A.nomeDoEnvio(f.originalname).replace(/\.(ids|xml)$/i, '');
  const o = B.conferirRegra({ nome: B.txt(b.nome, 200) || lido.info.titulo && B.txt(lido.info.titulo, 120) || B.txt(nomeArq, 120) || 'regras', descricao: b.descricao }, false);
  const { rows } = await db.query(`INSERT INTO bim_regras (cod_ibge, nome, descricao, conteudo, info, criado_por_email) VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING ${COLS_REG}`,
    [ibge, o.nome, o.descricao || null, lido.conteudo, JSON.stringify(lido.info), quem(req)]);
  res.status(201).json({ ok: true, regra: regSaida(rows[0], true) });
}));

router.put('/:ibge/regra/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const atual = await regDe(ibge, id, n, false);
  const o = B.conferirRegra(req.body, true), campos = Object.keys(o);
  if (!campos.length) return res.json({ ok: true, nada: true, regra: regSaida(atual, true) });
  const sets = campos.map((k, i) => k + ' = $' + (i + 3));
  const { rows } = await db.query(`UPDATE bim_regras SET ${sets.join(', ')}, atualizado_por_email = $${campos.length + 3}, atualizado_em = now()
                                    WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING ${COLS_REG}`, [ibge, id, ...campos.map(k => o[k]), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'regra não encontrada');
  res.json({ ok: true, regra: regSaida(rows[0], true) });
}));

router.delete('/:ibge/regra/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const motivo = motivoDe(req);
  await regDe(ibge, id, n, false);
  await db.query(`UPDATE bim_regras SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`,
    [ibge, id, quem(req), motivo]);
  res.json({ ok: true });
}));

module.exports = router;

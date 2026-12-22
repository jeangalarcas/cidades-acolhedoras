/**
 * SGA — Nuvens de pontos 3D do município (F059: Planalto nº 11 e 12; Nova Prata NP34) · regras em server/nuvemPontos.js
 *
 * /api/nuvens (login; ver = permissão de pesquisa no município; cadastrar e configurar = administrador):
 *   GET    /:ibge/nuvens       nuvens do município (o administrador vê também as desativadas)
 *   POST   /:ibge/nuvens       só administrador · { nome, descricao, url, epsg, z_base, cor, tamanho_ponto, ativa, ordem, info }
 *   PUT    /:ibge/nuvem/:id    só administrador · regrava o cadastro
 *   DELETE /:ibge/nuvem/:id    só administrador
 *
 * O servidor guarda só o endereço do arquivo COPC e a configuração; os pontos são lidos pelo navegador direto da origem.
 * Tabela: migração 2026-12-22_nuvens_pontos.sql — sem ela as rotas respondem 503.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const N = require('../nuvemPontos');

const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"pc_nuvens"/.test(e.message || '')) return res.status(503).json({ erro: 'as nuvens de pontos ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma nuvem com esse nome neste município' });
  console.error('[nuvens]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a nuvem de pontos' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'nuvem inválida' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
async function nivel(req, ibge) { const a = await PERM.acessoDe(req.usuario, ibge); return { admin: !!a.admin, ver: !!a.admin || a.recursos.includes('pesquisa') }; }
async function leitor(req, ibge) { const n = await nivel(req, ibge); if (!n.ver) throw erroHttp(403, PERM.texto403('pesquisa')); return n; }
async function exigirAdm(req, ibge) { const n = await nivel(req, ibge); if (!n.admin) throw erroHttp(403, 'só o administrador cadastra e configura as nuvens de pontos'); return n; }

const COLS = 'id, nome, descricao, url, epsg, z_base, cor, tamanho_ponto, ativa, ordem, info, atualizado_em';
const saida = (r, adm) => {
  const o = { id: Number(r.id), nome: r.nome, descricao: r.descricao, url: r.url, epsg: r.epsg, z_base: r.z_base == null ? null : Number(r.z_base), cor: r.cor, tamanho_ponto: Number(r.tamanho_ponto), info: r.info || {} };
  if (adm) Object.assign(o, { ativa: !!r.ativa, ordem: r.ordem, atualizado_em: r.atualizado_em, criado_por_email: r.criado_por_email, atualizado_por_email: r.atualizado_por_email });
  return o;
};
const valores = (d, email) => [d.nome, d.descricao, d.url, d.epsg, d.z_base, d.cor, d.tamanho_ponto, d.ativa, d.ordem, JSON.stringify(d.info), email];

router.get('/:ibge/nuvens', exigirLogin, rota(async (req, res, ibge) => {
  const n = await leitor(req, ibge);
  const { rows } = await db.query(`SELECT ${COLS}, criado_por_email, atualizado_por_email FROM pc_nuvens WHERE cod_ibge = $1 AND (ativa OR $2::boolean) ORDER BY ordem, lower(nome), id`, [ibge, n.admin]);
  res.set('Cache-Control', 'no-store').json({ habilitado: true, admin: n.admin, maximo: N.MAX_NUVENS, cores: N.CORES, nuvens: rows.map(r => saida(r, n.admin)) });
}));

router.post('/:ibge/nuvens', exigirLogin, rota(async (req, res, ibge) => {
  await exigirAdm(req, ibge);
  const d = N.conferirNuvem(req.body);
  const c = await db.query('SELECT count(*)::int AS n FROM pc_nuvens WHERE cod_ibge = $1', [ibge]);
  if (c.rows[0] && c.rows[0].n >= N.MAX_NUVENS) throw erroHttp(409, 'limite de ' + N.MAX_NUVENS + ' nuvens por município');
  const { rows } = await db.query(
    `INSERT INTO pc_nuvens (cod_ibge, nome, descricao, url, epsg, z_base, cor, tamanho_ponto, ativa, ordem, info, criado_por_email, atualizado_por_email)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $12) RETURNING ${COLS}, criado_por_email, atualizado_por_email`,
    [ibge, ...valores(d, req.usuario.email || null)]);
  res.status(201).json(saida(rows[0], true));
}));

router.put('/:ibge/nuvem/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigirAdm(req, ibge);
  const d = N.conferirNuvem(req.body);
  const { rows } = await db.query(
    `UPDATE pc_nuvens SET nome = $3, descricao = $4, url = $5, epsg = $6, z_base = $7, cor = $8, tamanho_ponto = $9, ativa = $10, ordem = $11, info = $12::jsonb,
            atualizado_por_email = $13, atualizado_em = now()
      WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}, criado_por_email, atualizado_por_email`,
    [ibge, id, ...valores(d, req.usuario.email || null)]);
  if (!rows[0]) throw erroHttp(404, 'nuvem não encontrada');
  res.json(saida(rows[0], true));
}));

router.delete('/:ibge/nuvem/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigirAdm(req, ibge);
  const { rows } = await db.query('DELETE FROM pc_nuvens WHERE cod_ibge = $1 AND id = $2 RETURNING id, nome', [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'nuvem não encontrada');
  res.json({ excluido: Number(rows[0].id), nome: rows[0].nome });
}));

module.exports = router;

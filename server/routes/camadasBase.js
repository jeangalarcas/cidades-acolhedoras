/**
 * SGA — Camadas base do município (server/routes/camadasBase.js)
 *
 *   GET    /api/camadas-base/:ibge        usuário logado → camadas do município (o admin vê também as desativadas)
 *   POST   /api/camadas-base/:ibge        só admin · cadastra (campos em server/camadasBase.js)
 *   PUT    /api/camadas-base/:ibge/:id    só admin · regrava o cadastro
 *   DELETE /api/camadas-base/:ibge/:id    só admin
 *
 * O servidor guarda só o endereço e as propriedades; as imagens são buscadas pelo navegador direto na origem
 * (public/src/services/camadasBase.js). Tabela: migração 2026-12-19_camadas_base.sql — sem ela as rotas respondem 503
 * e o mapa segue com os mapas de fundo que já vêm no sistema.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const C = require('../camadasBase');

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v || '')) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"mapa_camadas_base"/.test(e.message || ''))
    return res.status(503).json({ erro: 'as camadas base do município ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma camada base com esse nome neste município' });
  console.error('[camadas-base]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a camada base' });
}
const COLS = 'id, ' + C.CAMPOS.join(', ') + ', atualizado_em';
const saida = (r, admin) => Object.assign({}, r, { id: Number(r.id) }, admin ? {} : { ativo: undefined, ordem: undefined, observacao: undefined });

router.get('/:ibge', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const adm = !!req.usuario.admin;
    const { rows } = await db.query(`SELECT ${COLS}${adm ? ', criado_por_email, atualizado_por_email' : ''} FROM mapa_camadas_base WHERE cod_ibge = $1 ${adm ? '' : 'AND ativo'} ORDER BY ordem, grupo, id`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, admin: adm, maximo: C.MAX_CAMADAS, grupo_padrao: C.GRUPO_PADRAO, camadas: rows.map(r => saida(r, adm)) });
  } catch (e) { falha(res, e); }
});

router.post('/:ibge', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const d = C.conferirCamada(req.body);
    const n = await db.query('SELECT count(*)::int AS n FROM mapa_camadas_base WHERE cod_ibge = $1', [ibge]);
    if (n.rows[0] && n.rows[0].n >= C.MAX_CAMADAS) return res.status(409).json({ erro: 'limite de ' + C.MAX_CAMADAS + ' camadas base por município' });
    const { rows } = await db.query(
      `INSERT INTO mapa_camadas_base (cod_ibge, ${C.CAMPOS.join(', ')}, criado_por_email, atualizado_por_email)
       VALUES ($1, ${C.CAMPOS.map((_, i) => '$' + (i + 2)).join(', ')}, $${C.CAMPOS.length + 2}, $${C.CAMPOS.length + 2}) RETURNING ${COLS}`,
      [ibge].concat(C.CAMPOS.map(k => d[k]), [req.usuario.email || null]));
    await require('./camadasPastas')._h.arrumar(ibge);          // em pastas, a ordem acompanha a árvore (F040)
    res.status(201).json(saida(rows[0], true));
  } catch (e) { falha(res, e); }
});

router.put('/:ibge/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'camada inválida' });
  try {
    const d = C.conferirCamada(req.body);
    const { rows } = await db.query(
      `UPDATE mapa_camadas_base SET ${C.CAMPOS.map((k, i) => k + ' = $' + (i + 3)).join(', ')}, atualizado_por_email = $${C.CAMPOS.length + 3}, atualizado_em = now()
        WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`,
      [ibge, id].concat(C.CAMPOS.map(k => d[k]), [req.usuario.email || null]));
    if (!rows[0]) return res.status(404).json({ erro: 'camada base não encontrada' });
    await require('./camadasPastas')._h.arrumar(ibge);
    res.json(saida(rows[0], true));
  } catch (e) { falha(res, e); }
});

router.delete('/:ibge/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'camada inválida' });
  try {
    const { rows } = await db.query('DELETE FROM mapa_camadas_base WHERE cod_ibge = $1 AND id = $2 RETURNING id, nome', [ibge, id]);
    if (!rows[0]) return res.status(404).json({ erro: 'camada base não encontrada' });
    res.json({ excluido: Number(rows[0].id), nome: rows[0].nome });
  } catch (e) { falha(res, e); }
});

module.exports = router;

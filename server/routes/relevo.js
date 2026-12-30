/**
 * SGA — Modelos de elevação do município (server/routes/relevo.js)
 *
 *   GET    /api/relevo/:ibge/modelos       usuário logado → modelos do município (o admin vê também os desativados)
 *   POST   /api/relevo/:ibge/modelos       só admin · cadastra { nome, tipo, formato, url, codificacao, zoom, fonte, datum_vertical, observacao, ativo, ordem }
 *   PUT    /api/relevo/:ibge/modelo/:id    só admin · regrava o cadastro
 *   DELETE /api/relevo/:ibge/modelo/:id    só admin
 *
 * Desses, o servidor guarda só o endereço e os dados do modelo; as altitudes são lidas pelo navegador direto da origem
 * (public/src/services/relevoMapa.js). Tabela: migração 2026-12-19_modelos_elevacao.sql — sem ela as rotas
 * respondem 503 e as ferramentas de cota e perfil seguem com o modelo global.
 *
 * A lista traz também os modelos guardados no SGA (F068): TIFF enviado em “Imagens TIFF do município” (routes/rasters.js), processado e publicado.
 * Eles vêm com id "r<número>", interno: true e endereços relativos à API: url, o COG, e blocos, os tiles em Terrain-RGB.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const M = require('../modelosElevacao');

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v || '')) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"mapa_modelos_elevacao"/.test(e.message || ''))
    return res.status(503).json({ erro: 'os modelos de elevação do município ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe um modelo com esse nome neste município' });
  console.error('[relevo]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o modelo de elevação' });
}
const COLS = 'id, nome, tipo, formato, url, codificacao, zoom, fonte, datum_vertical, observacao, ativo, ordem, atualizado_em';
const internos = async ibge => {
  try {
    const { rows } = await db.query(`SELECT r.id, r.nome, e.tipo, e.fonte, e.datum_vertical, e.minimo, e.maximo, p.chave, p.zoom_max, p.oeste, p.sul, p.leste, p.norte
        FROM ras_elevacao e JOIN ras_arquivos r ON r.id = e.raster_id JOIN ras_processos p ON p.raster_id = r.id WHERE r.cod_ibge = $1 AND r.excluido_em IS NULL AND p.estado = 'concluido' AND e.publicado ORDER BY r.id`, [ibge]);
    return rows.map(r => ({ id: 'r' + r.id, interno: true, nome: r.nome.replace(/\.tif$/, ''), tipo: r.tipo, formato: 'geotiff', url: '/api/rasters/cog/' + r.chave + '.tif', blocos: '/api/rasters/tile/' + r.chave + '/{z}/{x}/{y}.png', zoom: r.zoom_max,
      limites: [r.oeste, r.sul, r.leste, r.norte], minimo: r.minimo, maximo: r.maximo, fonte: r.fonte, datum_vertical: r.datum_vertical, ativo: true }));
  } catch (e) { if (e.code === '42P01') return []; throw e; }          // sem a migração 2026-12-30_elevacao.sql
};
const saida = (r, admin) => Object.assign({}, r, { id: Number(r.id) }, admin ? {} : { ativo: undefined, ordem: undefined });

router.get('/:ibge/modelos', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const adm = !!req.usuario.admin;
    const { rows } = await db.query(`SELECT ${COLS}${adm ? ', criado_por_email, atualizado_por_email' : ''} FROM mapa_modelos_elevacao WHERE cod_ibge = $1 ${adm ? '' : 'AND ativo'} ORDER BY ordem, id`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, admin: adm, maximo: M.MAX_MODELOS, modelos: rows.map(r => saida(r, adm)).concat(await internos(ibge)) });
  } catch (e) { falha(res, e); }
});

router.post('/:ibge/modelos', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const d = M.conferirModelo(req.body);
    const n = await db.query('SELECT count(*)::int AS n FROM mapa_modelos_elevacao WHERE cod_ibge = $1', [ibge]);
    if (n.rows[0] && n.rows[0].n >= M.MAX_MODELOS) return res.status(409).json({ erro: 'limite de ' + M.MAX_MODELOS + ' modelos por município' });
    const { rows } = await db.query(
      `INSERT INTO mapa_modelos_elevacao (cod_ibge, nome, tipo, formato, url, codificacao, zoom, fonte, datum_vertical, observacao, ativo, ordem, criado_por_email, atualizado_por_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) RETURNING ${COLS}`,
      [ibge, d.nome, d.tipo, d.formato, d.url, d.codificacao, d.zoom, d.fonte, d.datum_vertical, d.observacao, d.ativo, d.ordem, req.usuario.email || null]);
    res.status(201).json(saida(rows[0], true));
  } catch (e) { falha(res, e); }
});

router.put('/:ibge/modelo/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'modelo inválido' });
  try {
    const d = M.conferirModelo(req.body);
    const { rows } = await db.query(
      `UPDATE mapa_modelos_elevacao SET nome = $3, tipo = $4, formato = $5, url = $6, codificacao = $7, zoom = $8, fonte = $9, datum_vertical = $10, observacao = $11, ativo = $12, ordem = $13,
              atualizado_por_email = $14, atualizado_em = now()
        WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`,
      [ibge, id, d.nome, d.tipo, d.formato, d.url, d.codificacao, d.zoom, d.fonte, d.datum_vertical, d.observacao, d.ativo, d.ordem, req.usuario.email || null]);
    if (!rows[0]) return res.status(404).json({ erro: 'modelo não encontrado' });
    res.json(saida(rows[0], true));
  } catch (e) { falha(res, e); }
});

router.delete('/:ibge/modelo/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'modelo inválido' });
  try {
    const { rows } = await db.query('DELETE FROM mapa_modelos_elevacao WHERE cod_ibge = $1 AND id = $2 RETURNING id, nome', [ibge, id]);
    if (!rows[0]) return res.status(404).json({ erro: 'modelo não encontrado' });
    res.json({ excluido: Number(rows[0].id), nome: rows[0].nome });
  } catch (e) { falha(res, e); }
});

module.exports = router;

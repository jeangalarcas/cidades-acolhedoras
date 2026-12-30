/**
 * SGA — Camadas externas (server/routes/camadasExternas.js) — F032: Planalto nº 79, Treze de Maio nº 38 a 40
 *
 *   GET    /api/camadas-externas/:ibge                 usuário logado → camadas do município (o admin vê também as desativadas)
 *   POST   /api/camadas-externas/:ibge                 só admin · cadastra (campos em server/camadasExternas.js)
 *   POST   /api/camadas-externas/:ibge/descobrir       só admin · { tipo, url } → a resposta do serviço com a lista de camadas dele
 *   PUT    /api/camadas-externas/:ibge/:id             só admin · regrava o cadastro
 *   DELETE /api/camadas-externas/:ibge/:id             só admin
 *   GET    /api/camadas-externas/:ibge/:id/feicoes     ?area=x0,y0,x1,y1 (EPSG:3857) → feições como o serviço mandou (GeoJSON ou GML)
 *   GET    /api/camadas-externas/:ibge/:id/ponto       ?x=&y=&res= → o que há no ponto clicado (WMS GetFeatureInfo ou identify do ArcGIS)
 *   GET    /api/camadas-externas/:ibge/:id/legenda     legenda de um MapServer do ArcGIS
 *
 * As respostas dos serviços saem como texto simples: quem interpreta é a tela, que mostra tudo como texto.
 * Tabela: migração 2026-12-30_camadas_externas.sql; sem ela as rotas respondem 503.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const C = require('../camadasExternas');
const { buscar } = require('../buscaExterna');

const COLS = 'id, ' + C.CAMPOS.join(', ') + ', atualizado_em';
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"mapa_camadas_externas"/.test(e.message || '')) return res.status(503).json({ erro: 'as camadas externas ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma camada externa com esse nome neste município' });
  console.error('[camadas-externas]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a camada externa' });
}
const rota = f => async (req, res) => {
  if (!/^\d{7}$/.test(String(req.params.ibge))) return res.status(400).json({ erro: 'código IBGE inválido' });
  if (req.params.id != null && !/^[1-9]\d{0,14}$/.test(req.params.id)) return res.status(400).json({ erro: 'camada inválida' });
  try { await f(req, res, parseInt(req.params.ibge, 10), req.params.id && Number(req.params.id)); } catch (e) { falha(res, e); }
};
const saida = (r, adm) => Object.assign({}, r, { id: Number(r.id) }, adm ? {} : { ativo: undefined, observacao: undefined });
const naoHa = res => res.status(404).json({ erro: 'camada externa não encontrada' });
const texto = (res, t) => res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).type('text/plain; charset=utf-8').send(t);

router.get('/:ibge', exigirLogin, rota(async (req, res, ibge) => {
  const adm = !!req.usuario.admin;
  const { rows } = await db.query(`SELECT ${COLS} FROM mapa_camadas_externas WHERE cod_ibge = $1 ${adm ? '' : 'AND ativo'} ORDER BY ordem, id`, [ibge]);
  res.set('Cache-Control', 'no-store').json({ admin: adm, maximo: C.MAX_CAMADAS, max_feicoes: C.MAX_FEICOES, camadas: rows.map(r => saida(r, adm)) });
}));

router.post('/:ibge', exigirAdmin, rota(async (req, res, ibge) => {
  const d = C.conferirCamada(req.body);
  if ((await db.query('SELECT count(*)::int AS n FROM mapa_camadas_externas WHERE cod_ibge = $1', [ibge])).rows[0].n >= C.MAX_CAMADAS) return res.status(409).json({ erro: 'limite de ' + C.MAX_CAMADAS + ' camadas externas por município' });
  const n = C.CAMPOS.length + 2;
  const { rows } = await db.query(`INSERT INTO mapa_camadas_externas (cod_ibge, ${C.CAMPOS.join(', ')}, criado_por_email, atualizado_por_email)
    VALUES ($1, ${C.CAMPOS.map((_, i) => '$' + (i + 2)).join(', ')}, $${n}, $${n}) RETURNING ${COLS}`, [ibge].concat(C.CAMPOS.map(k => d[k]), [req.usuario.email || null]));
  res.status(201).json(saida(rows[0], true));
}));

router.post('/:ibge/descobrir', exigirAdmin, rota(async (req, res) => {
  const p = C.pedidoDescobrir(req.body), r = await buscar(p.pedido);
  res.json({ url: p.url, camada: p.camada, texto: r.texto });
}));

router.put('/:ibge/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const d = C.conferirCamada(req.body);
  const { rows } = await db.query(`UPDATE mapa_camadas_externas SET ${C.CAMPOS.map((k, i) => k + ' = $' + (i + 3)).join(', ')}, atualizado_por_email = $${C.CAMPOS.length + 3}, atualizado_em = now()
    WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`, [ibge, id].concat(C.CAMPOS.map(k => d[k]), [req.usuario.email || null]));
  if (!rows[0]) return naoHa(res);
  res.json(saida(rows[0], true));
}));

router.delete('/:ibge/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const { rows } = await db.query('DELETE FROM mapa_camadas_externas WHERE cod_ibge = $1 AND id = $2 RETURNING id, nome', [ibge, id]);
  if (!rows[0]) return naoHa(res);
  res.json({ excluido: Number(rows[0].id), nome: rows[0].nome });
}));

/** a camada, para os pedidos ao serviço; a desativada só responde ao administrador */
const camada = async (req, ibge, id) => (await db.query(`SELECT ${COLS} FROM mapa_camadas_externas WHERE cod_ibge = $1 AND id = $2 ${req.usuario.admin ? '' : 'AND ativo'}`, [ibge, id])).rows[0];

router.get('/:ibge/:id/feicoes', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await camada(req, ibge, id); if (!c) return naoHa(res);
  const p = C.pedidoFeicoes(c, req.query.area);
  if (c.tipo === 'arcgis_feicoes') return texto(res, (await buscar(p)).texto);
  // GeoJSON quando o servidor tem; sem ele (MapServer na configuração padrão), a resposta padrão da norma, em GML
  let r = null; try { r = await buscar(p + '&outputFormat=application%2Fjson'); } catch (e) { if (e.status === 504) throw e; }
  if (!r || !/^\s*\{/.test(r.texto)) r = await buscar(p);
  texto(res, r.texto);
}));

router.get('/:ibge/:id/ponto', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await camada(req, ibge, id); if (!c) return naoHa(res);
  const ps = C.pedidoPonto(c, req.query); let r = null;
  for (const [i, p] of ps.entries()) {
    try { r = await buscar(p, { max: 1024 * 1024 }); } catch (e) { if (i === ps.length - 1 || e.status === 504) throw e; continue; }
    if (/^\s*\{/.test(r.texto)) break;
  }
  texto(res, r.texto);
}));

router.get('/:ibge/:id/legenda', exigirLogin, rota(async (req, res, ibge, id) => {
  const c = await camada(req, ibge, id); if (!c) return naoHa(res);
  texto(res, (await buscar(C.pedidoLegenda(c))).texto);
}));

module.exports = router;

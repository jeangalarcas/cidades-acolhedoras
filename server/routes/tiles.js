/**
 * SGA — Blocos vetoriais (tiles MVT/PBF) do cadastro (F005). Regras e consulta em server/tilesVetoriais.js.
 *
 *   GET /api/cadastro/:ibge/tiles/:z/:x/:y.pbf?camadas=lotes,quadras,logradouros   (login)
 *       → application/vnd.mapbox-vector-tile, uma camada do MVT por camada do cadastro, com o id da feição e os mesmos
 *         campos da rota /camada/:camada (GeoJSON). 204 quando o bloco não tem nada (ou o zoom é menor que o mínimo
 *         de todas as camadas pedidas). Mesma regra de acesso da rota GeoJSON: login, e o autocadastro só no seu município.
 */
const express = require('express');
const zlib = require('node:zlib');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const cad = require('./cadastro');
const TV = require('../tilesVetoriais');

const NOVAS = new Set(['edificacoes', 'zonas', 'bairros', 'distritos', 'setores', 'loteamentos', 'secoes']);   // tabelas de migrações posteriores

router.get('/:ibge/tiles/:z/:x/:y.pbf', exigirLogin, async (req, res) => {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = parseInt(s, 10);
  let p;
  try { p = TV.conferir(req.params, req.query, cad.CAMADAS); } catch (e) { return res.status(e.status || 400).json({ erro: e.message }); }
  const { dentro } = TV.noZoom(p.camadas, p.z);
  const camadas = [];
  for (const c of dentro) if (!NOVAS.has(c) || await cad._temTabela(cad.CAMADAS[c].tabela)) camadas.push(c);   // tabela ainda não criada: a camada fica de fora
  res.set('Cache-Control', 'private, max-age=30');
  res.set('Vary', 'Authorization, Accept-Encoding');
  if (!camadas.length) return res.status(204).end();
  try {
    if (!(await TV.disponivel(db))) return res.status(503).json({ erro: 'o banco deste ambiente não gera blocos vetoriais (MVT)' });
    const r = await db.query(TV.sql(camadas, cad.CAMADAS), TV.valores(ibge, p.z, p.x, p.y));
    const mvt = r.rows[0] && r.rows[0].mvt;
    if (!mvt || !mvt.length) return res.status(204).end();
    res.type('application/vnd.mapbox-vector-tile');
    if (mvt.length > 512 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      const gz = await new Promise((ok, erro) => zlib.gzip(mvt, { level: 6 }, (e, b) => e ? erro(e) : ok(b)));
      res.set('Content-Encoding', 'gzip');
      return res.send(gz);
    }
    res.send(mvt);
  } catch (e) { cad._falha(res, e); }
});

module.exports = router;

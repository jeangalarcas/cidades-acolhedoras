/**
 * SGA — /api/monitoramento: blocos vetoriais (MVT/PBF) das camadas do monitoramento que vêm do banco (F005).
 *
 *   GET /api/monitoramento/tiles/escoamento/:z/:x/:y.pbf
 *   GET /api/monitoramento/tiles/bacias/:z/:x/:y.pbf
 *   GET /api/monitoramento/tiles/mancha/:estacao/:cota/:z/:x/:y.pbf        (cota mapeada, em cm)
 *   GET /api/monitoramento/tiles/simulada/:regiao/:dh/:z/:x/:y.pbf         (profundidade, em m)
 *   GET /api/monitoramento/mancha?estacao=&cota=      o que a função mancha_para_cota diz, sem a geometria, mais a caixa
 *   GET /api/monitoramento/simulada?regiao=&dh=       o que a função mancha_simulada diz, sem a geometria, mais a caixa
 *
 * Sem login: são os mesmos dados públicos que o painel já lê em GeoJSON. Só leitura. Bloco sem feição: 204.
 */
const express = require('express');
const zlib = require('node:zlib');
const router = express.Router();
const db = require('../db');
const TV = require('../tilesVetoriais');
const TM = require('../tilesMonitoramento');

const falha = (res, e) => {
  if (e && e.status === 400) return res.status(400).json({ erro: e.message });
  console.error('[monitoramento/tiles]', e && e.message);
  res.status(500).json({ erro: 'não foi possível ler a camada' });
};

async function bloco(camada, req, res) {
  let p, ident;
  try { p = TM.conferirBloco(req.params); ident = TM.identificar(camada, req.params); } catch (e) { return falha(res, e); }
  try {
    if (!(await TV.disponivel(db))) return res.status(503).json({ erro: 'o banco deste ambiente não gera blocos vetoriais (MVT)' });
    const r = await db.query(TM.sql(camada), TM.valores(p.z, p.x, p.y, ident));
    const mvt = r.rows[0] && r.rows[0].mvt;
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('Vary', 'Accept-Encoding');
    if (!mvt || !mvt.length) return res.status(204).end();
    res.type('application/vnd.mapbox-vector-tile');
    if (mvt.length > 512 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      const gz = await new Promise((ok, erro) => zlib.gzip(mvt, { level: 6 }, (e, b) => e ? erro(e) : ok(b)));
      res.set('Content-Encoding', 'gzip');
      return res.send(gz);
    }
    res.send(mvt);
  } catch (e) { falha(res, e); }
}

router.get('/tiles/escoamento/:z/:x/:y.pbf', (req, res) => bloco('escoamento', req, res));
router.get('/tiles/bacias/:z/:x/:y.pbf', (req, res) => bloco('bacias', req, res));
router.get('/tiles/mancha/:estacao/:cota/:z/:x/:y.pbf', (req, res) => bloco('mancha', req, res));
router.get('/tiles/simulada/:regiao/:dh/:z/:x/:y.pbf', (req, res) => bloco('simulada', req, res));

router.get('/mancha', async (req, res) => {
  let ident;
  try { ident = TM.identificar('mancha', req.query); } catch (e) { return falha(res, e); }
  try {
    const r = await db.query(TM.SQL_MANCHA, ident);
    res.set('Cache-Control', 'public, max-age=300');
    res.json(TM.dadosMancha(r.rows[0], ident[1]));
  } catch (e) { falha(res, e); }
});

router.get('/simulada', async (req, res) => {
  let ident;
  try { ident = TM.identificar('simulada', req.query); } catch (e) { return falha(res, e); }
  try {
    const r = await db.query(TM.SQL_SIMULADA, ident);
    res.set('Cache-Control', 'public, max-age=300');
    res.json(TM.dadosSimulada(r.rows[0]));
  } catch (e) { falha(res, e); }
});

module.exports = router;

/**
 * SGA — Street View em janela flutuante (F078: Luiziana nº 184, Planalto nº 74, Nova Prata NP33).
 *
 *   GET /api/street-view   login · { chave } da Maps Embed API do Google, ou { chave: null }: o painel abre então o Street View em outra janela
 *
 * A chave é da conta Google de quem instala e fica em GOOGLE_MAPS_EMBED_KEY. Ela vai no endereço da moldura (iframe), à vista do navegador:
 * por isso tem de estar restrita, no console do Google, ao endereço do painel e à Maps Embed API.
 * https://developers.google.com/maps/documentation/embed/embedding-map
 */
const express = require('express');
const router = express.Router();
const { exigirLogin } = require('../auth');

router.get('/', exigirLogin, (req, res) => {
  const c = String(process.env.GOOGLE_MAPS_EMBED_KEY || '').trim();
  res.set('Cache-Control', 'no-store').json({ chave: /^[\w-]{20,100}$/.test(c) ? c : null });
});
module.exports = router;

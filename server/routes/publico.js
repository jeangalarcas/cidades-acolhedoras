/**
 * SGA — Informações do cadastro abertas ao público (F019). Regras em server/publicoCadastro.js.
 *
 *   GET /api/cadastro/:ibge/publico/campos            (admin) campos de cada camada e se são públicos; o que nunca é público
 *   PUT /api/cadastro/:ibge/publico/campos            (admin) { escolhas: { lotes: { inscricao: true, 'bic.uso': false, … }, … } }
 *   GET /api/cadastro/:ibge/publico/lote/:id          (sem login, com o aceite dos termos — F008) ficha pública do lote: só os campos abertos
 *   GET /api/cadastro/:ibge/publico/edificacao/:id    (sem login) ficha pública da edificação
 */
const express = require('express');
const router = express.Router();
const PERM = require('../permissoes');   // F018: configurar o que é público conforme o perfil
const P = require('../publicoCadastro');
const M = require('../cadastroMemorial');
const T = require('../termos');   // F008: a ficha pública exige o aceite dos termos de uso (ou usuário autorizado)

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const ibgeDe = req => { const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido'); return parseInt(s, 10); };
const rota = fn => async (req, res) => {
  try { await fn(req, res, ibgeDe(req)); }
  catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    if (e.code === '42P01') return res.status(503).json({ erro: 'a configuração do acesso público ainda não foi habilitada neste ambiente', habilitado: false });
    console.error('[publico]', e.message); res.status(500).json({ erro: 'falha na consulta' });
  }
};
const limite = (req, n) => require('./solicitacoes').h.limite(req, 'cadastro-publico', n);

router.get('/:ibge/publico/campos', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const camadas = [];
  for (const k of Object.keys(P.CAMADAS)) { const c = await P.catalogo(ibge, k); if (c) camadas.push({ camada: k, rotulo: P.CAMADAS[k].rotulo, campos: c }); }
  res.set('Cache-Control', 'no-store').json({ camadas, nunca: P.NUNCA });
}));
router.put('/:ibge/publico/campos', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const mudaram = await P.gravar(ibge, (req.body || {}).escolhas, String(req.usuario.email || '').toLowerCase());
  res.json({ ok: true, mudaram });
}));
const fichaPublica = camada => rota(async (req, res, ibge) => {
  const id = parseInt(req.params.id, 10); if (!(id > 0) || String(id) !== String(req.params.id)) throw erroHttp(400, 'identificador inválido');
  limite(req, 240);
  res.set('Cache-Control', 'no-store').json(await P.ficha(ibge, camada, id, M.fusoUTM));
});
router.get('/:ibge/publico/lote/:id', T.exigirAceite, fichaPublica('lotes'));
router.get('/:ibge/publico/edificacao/:id', T.exigirAceite, fichaPublica('edificacoes'));

module.exports = router;

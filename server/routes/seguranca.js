/**
 * SGA — Política de senha (F014; Luiziana nº 18, Treze de Maio nº 53).
 *
 *   GET /api/seguranca/politica          (sem login) { senha_min, padrao } — a tela de login e a troca de senha mostram e conferem a regra
 *   GET /api/seguranca/politica/admin    (admin) também quem definiu e quando
 *   PUT /api/seguranca/politica          (admin) { senha_min } de 6 a 64
 *
 * A senha em si nunca passa por aqui: o navegador fala direto com o Supabase Auth. Para a regra valer também em trocas feitas
 * fora do SGA, o mesmo tamanho mínimo precisa estar nas configurações de senha do Supabase Auth.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');

const PADRAO = 8;           // o que o SGA já exigia na nova senha (PR #18); Treze de Maio nº 53 pede pelo menos 6
const MIN = 6, MAX = 64;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
async function politica() {
  try { const r = (await db.query(`SELECT senha_min, atualizado_por, atualizado_em FROM seg_politica WHERE id = 1`)).rows[0]; if (r) return Object.assign({ definido: true }, r); }
  catch (e) { if (e.code !== '42P01') throw e; }
  return { senha_min: PADRAO, definido: false, atualizado_por: null, atualizado_em: null };
}
const rota = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    if (e.code === '42P01') return res.status(503).json({ erro: 'a política de senha ainda não foi habilitada neste ambiente', habilitado: false });
    console.error('[seguranca]', e.message); res.status(500).json({ erro: 'falha na política de senha' });
  }
};
router.get('/politica', rota(async (req, res) => { const p = await politica(); res.set('Cache-Control', 'no-store').json({ senha_min: p.senha_min, padrao: PADRAO }); }));
router.get('/politica/admin', exigirAdmin, rota(async (req, res) => res.set('Cache-Control', 'no-store').json(Object.assign({ padrao: PADRAO, minimo: MIN, maximo: MAX }, await politica()))));
router.put('/politica', exigirAdmin, rota(async (req, res) => {
  const n = Number((req.body || {}).senha_min);
  if (!Number.isInteger(n) || n < MIN || n > MAX) throw erroHttp(400, 'o tamanho mínimo da senha é um número inteiro de ' + MIN + ' a ' + MAX);
  await db.query(`INSERT INTO seg_politica (id, senha_min, atualizado_por) VALUES (1, $1, $2)
                  ON CONFLICT (id) DO UPDATE SET senha_min = EXCLUDED.senha_min, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`, [n, String(req.usuario.email || '').toLowerCase()]);
  res.json({ ok: true, senha_min: n });
}));

module.exports = router;
module.exports.PADRAO = PADRAO;

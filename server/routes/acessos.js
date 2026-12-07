/**
 * SGA — Registro de acessos e uso (tabela acessos_log).
 *
 *   POST /api/acessos/evento   { evento, alvo }   usuário logado
 *   GET  /api/acessos/eu                          usuário logado → { email, admin }
 *   GET  /api/acessos/resumo?dias=30              só admin
 *   GET  /api/acessos/eventos?dias=30&limite=1000 só admin (para CSV)
 *
 * Quem é o usuário vem SEMPRE do token validado, nunca do corpo da requisição.
 * Não guarda IP. Guarda só "celular" ou "computador".
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');

const EVENTOS = ['login', 'tela', 'municipio', 'relatos_consulta', 'relato_status', 'exportacao'];
const JANELA_MS = 30 * 1000;       // o mesmo evento do mesmo usuário não é regravado nesse intervalo
const _recentes = new Map();       // "user|evento|alvo" -> timestamp

const aparelhoDe = (req) => /Mobi|Android|iPhone|iPad/i.test(req.headers['user-agent'] || '') ? 'celular' : 'computador';

/** Grava um evento. Nunca lança: registrar acesso não pode derrubar a operação. */
async function registrar(usuario, evento, alvo, req) {
  try {
    if (!usuario || !EVENTOS.includes(evento)) return false;
    const a = alvo == null ? null : String(alvo).slice(0, 120);
    const k = usuario.id + '|' + evento + '|' + (a || '');
    const agora = Date.now();
    if (agora - (_recentes.get(k) || 0) < JANELA_MS) return false;
    if (_recentes.size > 2000) _recentes.clear();
    _recentes.set(k, agora);
    await db.query(
      `INSERT INTO acessos_log (user_id, email, evento, alvo, aparelho) VALUES ($1, $2, $3, $4, $5)`,
      [usuario.id, usuario.email, evento, a, req ? aparelhoDe(req) : null]);
    return true;
  } catch (e) {
    console.error('[acessos] falha ao registrar:', e.message);
    return false;
  }
}

router.post('/evento', exigirLogin, async (req, res) => {
  const { evento, alvo } = req.body || {};
  if (!EVENTOS.includes(evento)) return res.status(400).json({ erro: 'evento inválido' });
  const gravado = await registrar(req.usuario, evento, alvo, req);
  res.json({ ok: true, gravado });
});

router.get('/eu', exigirLogin, (req, res) =>
  res.json({ email: req.usuario.email, admin: req.usuario.admin }));

const diasDe = (req) => Math.min(Math.max(parseInt(req.query.dias || '30', 10) || 30, 1), 365);
const DESDE = `criado_em >= now() - make_interval(days => $1)`;

router.get('/resumo', exigirAdmin, async (req, res) => {
  try {
    const dias = diasDe(req);
    const [porDia, usuarios, telas, municipios, pessoais] = await Promise.all([
      db.query(
        `SELECT to_char((criado_em AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS dia,
                count(*) FILTER (WHERE evento = 'login')::int AS logins,
                count(DISTINCT user_id)::int AS usuarios
           FROM acessos_log WHERE ${DESDE} GROUP BY 1 ORDER BY 1`, [dias]),
      db.query(
        `SELECT email, max(criado_em) AS ultimo_acesso,
                count(*) FILTER (WHERE evento = 'login')::int AS logins,
                count(*) FILTER (WHERE evento = 'tela')::int AS telas,
                count(*) FILTER (WHERE evento IN ('relatos_consulta','relato_status'))::int AS dados_pessoais
           FROM acessos_log WHERE ${DESDE} GROUP BY email ORDER BY 2 DESC`, [dias]),
      db.query(
        `SELECT alvo, count(*)::int AS n FROM acessos_log
          WHERE ${DESDE} AND evento = 'tela' GROUP BY alvo ORDER BY n DESC LIMIT 20`, [dias]),
      db.query(
        `SELECT alvo, count(*)::int AS n FROM acessos_log
          WHERE ${DESDE} AND evento = 'municipio' GROUP BY alvo ORDER BY n DESC LIMIT 20`, [dias]),
      db.query(
        `SELECT criado_em, email, evento, alvo FROM acessos_log
          WHERE ${DESDE} AND evento IN ('relatos_consulta','relato_status')
          ORDER BY criado_em DESC LIMIT 50`, [dias]),
    ]);
    res.json({
      dias,
      total_logins: porDia.rows.reduce((s, r) => s + r.logins, 0),
      usuarios_ativos: usuarios.rows.length,
      por_dia: porDia.rows,
      usuarios: usuarios.rows,
      telas: telas.rows,
      municipios: municipios.rows,
      dados_pessoais: pessoais.rows,
    });
  } catch (e) {
    console.error('[acessos] resumo:', e.message);
    res.status(500).json({ erro: 'não foi possível montar o resumo de acessos' });
  }
});

router.get('/eventos', exigirAdmin, async (req, res) => {
  try {
    const limite = Math.min(Math.max(parseInt(req.query.limite || '1000', 10) || 1000, 1), 5000);
    const { rows } = await db.query(
      `SELECT criado_em, email, evento, alvo, aparelho FROM acessos_log
        WHERE ${DESDE} ORDER BY criado_em DESC LIMIT $2`, [diasDe(req), limite]);
    registrar(req.usuario, 'exportacao', 'acessos', req);
    res.json({ total: rows.length, eventos: rows });
  } catch (e) {
    console.error('[acessos] eventos:', e.message);
    res.status(500).json({ erro: 'não foi possível listar os acessos' });
  }
});

module.exports = router;
module.exports.registrar = registrar;
module.exports.EVENTOS = EVENTOS;

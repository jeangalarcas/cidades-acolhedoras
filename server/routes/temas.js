/**
 * SGA — Mapas temáticos guardados no servidor (server/routes/temas.js)
 *
 *   GET    /api/temas/:ibge          usuário logado → temas do município (o admin vê também os desativados)
 *   POST   /api/temas/:ibge          só admin · { nome, tema } — grava; com um nome que já existe, substitui (edição)
 *   PATCH  /api/temas/:ibge/:id      só admin · { ativo: true|false }
 *   DELETE /api/temas/:ibge/:id      só admin
 *
 * O tema é a definição que a tela "Mapa temático" monta (tipo, camada, atributo, classes e cores, ou raio,
 * intensidade e opacidade). O servidor guarda e devolve; quem classifica e pinta é o navegador.
 * Sem a migração 2026-12-18_temas_e_anexos.sql as rotas respondem 503 e a tela segue só com os temas do navegador.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const { conferirSimbolo } = require('../estiloMapa');

const MODOS = new Set(['classes', 'calor', 'agrupamento', 'gradiente', 'superficie', 'cartograma']);
const MAX_TEMAS = 100, MAX_BYTES = 30000;

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v || '')) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"mapa_temas"/.test(e.message || ''))
    return res.status(503).json({ erro: 'os temas no servidor ainda não foram habilitados neste ambiente', habilitado: false });
  console.error('[temas]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o tema' });
}

const OPS = ['igual', 'diferente', 'maior', 'maiorigual', 'menor', 'menorigual', 'contem', 'vazio', 'preenchido'];
const condicaoCerta = k => !!k && ['e', 'ou'].includes(k.liga) && OPS.includes(k.op) && [k.campo, k.valor].every(x => typeof x === 'string' && x.length <= 200) && !!k.campo;
function conferirEstilo(e) {
  const n = (v, a, b) => typeof v === 'number' && v >= a && v <= b, ok = e && typeof e === 'object' && (e.herdar === true || (/^#[0-9a-f]{6}$/i.test(e.borda || '') && n(e.espessura, 0, 12) && ['solida', 'tracejada', 'pontilhada'].includes(e.traco) && n(e.opacidade, 0, 1) && n(e.raio, 1, 30)));
  if (!ok) throw Object.assign(new Error('estilo do tema inválido'), { status: 400 });
  conferirSimbolo(e.simbolo);
}
/** Confere e limpa a definição do tema. Devolve { nome, camadaId, camadaNome, config } ou lança Error com status 400. */
function conferir(corpo) {
  const erro = m => Object.assign(new Error(m), { status: 400 });
  const nome = String((corpo && corpo.nome) || '').replace(/\s+/g, ' ').trim();
  if (nome.length < 2 || nome.length > 80) throw erro('dê ao tema um nome de 2 a 80 caracteres');
  const t = corpo && corpo.tema;
  if (!t || typeof t !== 'object' || Array.isArray(t)) throw erro('tema inválido');
  const modo = t.modo == null ? 'classes' : String(t.modo);
  if (!MODOS.has(modo)) throw erro('tipo de tema inválido');
  const camadaId = String(t.id || '').trim(), camadaNome = String(t.camadaNome || '').trim();
  if (!camadaId || camadaId.length > 120 || !camadaNome || camadaNome.length > 120) throw erro('o tema precisa dizer a que camada se aplica');
  if (modo === 'classes') {
    if (!Array.isArray(t.classes) || !t.classes.length || t.classes.length > 12) throw erro('o tema por classes precisa de 1 a 12 classes');
    if (!t.classes.every(k => k && typeof k === 'object' && /^#[0-9a-fA-F]{6}$/.test(String(k.cor || '')))) throw erro('classe com cor inválida');
    if (!String(t.campo || '').trim()) throw erro('o tema por classes precisa do atributo');
  }
  // F092 e F093: gradiente, superfície interpolada e cartograma
  if ((modo === 'gradiente' || modo === 'superficie') && (!String(t.campo || '').trim() || !Number.isFinite(t.min) || !Number.isFinite(t.max))) throw erro('o tema precisa do atributo e dos limites da escala');
  if (modo === 'cartograma' && (!Array.isArray(t.atributos) || !t.atributos.length || t.atributos.length > 6 || !t.atributos.every(a => a && String(a.campo || '').trim() && /^#[0-9a-fA-F]{6}$/.test(String(a.cor || ''))) || !(t.max > 0))) throw erro('o cartograma precisa de 1 a 6 atributos, com cor, e do maior valor');
  // F090 e F095: estilo das classes, peso e condições do mapa de calor
  if (t.estilo != null) conferirEstilo(t.estilo);
  if (modo === 'classes') t.classes.forEach(k => conferirSimbolo(k.simbolo));
  if (t.condicoes != null && (!Array.isArray(t.condicoes) || t.condicoes.length > 10 || !t.condicoes.every(condicaoCerta))) throw erro('condição inválida no mapa de calor');
  const config = JSON.parse(JSON.stringify(t));
  ['nome', 'salvoEm', 'qtd', 'fora', 'grupos', 'semClasse', 'servidorId'].forEach(k => { delete config[k]; });
  (Array.isArray(config.classes) ? config.classes : []).forEach(k => { if (k && typeof k === 'object') delete k.qtd; });
  config.modo = modo;
  if (Buffer.byteLength(JSON.stringify(config), 'utf8') > MAX_BYTES) throw erro('tema grande demais');
  return { nome, camadaId, camadaNome, config };
}

router.get('/:ibge', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const adm = !!req.usuario.admin;
    const r = await db.query(
      `SELECT id, nome, camada_id, camada_nome, config, ativo, atualizado_em${adm ? ', criado_por_email, atualizado_por_email' : ''}
         FROM mapa_temas WHERE cod_ibge = $1::int ${adm ? '' : 'AND ativo'} ORDER BY lower(nome) LIMIT ${MAX_TEMAS}`, [ibge]);
    res.json({ habilitado: true, admin: adm, itens: r.rows });
  } catch (e) { falha(res, e); }
});

router.post('/:ibge', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const t = conferir(req.body);
    const ja = await db.query(`SELECT count(*)::int AS n, bool_or(lower(nome) = lower($2)) AS existe FROM mapa_temas WHERE cod_ibge = $1::int`, [ibge, t.nome]);
    if (!ja.rows[0].existe && ja.rows[0].n >= MAX_TEMAS) return res.status(409).json({ erro: 'limite de ' + MAX_TEMAS + ' temas por município atingido' });
    const r = await db.query(
      `INSERT INTO mapa_temas (cod_ibge, nome, camada_id, camada_nome, config, criado_por_id, criado_por_email, atualizado_por_email)
       VALUES ($1::int, $2, $3, $4, $5::jsonb, $6, $7, $7)
       ON CONFLICT (cod_ibge, lower(nome)) DO UPDATE
         SET nome = excluded.nome, camada_id = excluded.camada_id, camada_nome = excluded.camada_nome, config = excluded.config,
             atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()
       RETURNING id, nome, camada_id, camada_nome, config, ativo, atualizado_em, (xmax = 0) AS novo`,
      [ibge, t.nome, t.camadaId, t.camadaNome, JSON.stringify(t.config), req.usuario.id, req.usuario.email]);
    res.status(r.rows[0].novo ? 201 : 200).json({ ok: true, substituiu: !r.rows[0].novo, tema: r.rows[0] });
  } catch (e) { falha(res, e); }
});

router.patch('/:ibge/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'tema inválido' });
  if (!req.body || typeof req.body.ativo !== 'boolean') return res.status(400).json({ erro: 'informe ativo: true ou false' });
  try {
    const r = await db.query(`UPDATE mapa_temas SET ativo = $3::boolean, atualizado_por_email = $4, atualizado_em = now() WHERE id = $1::bigint AND cod_ibge = $2::int RETURNING id, ativo`,
      [id, ibge, req.body.ativo, req.usuario.email]);
    if (!r.rows.length) return res.status(404).json({ erro: 'tema não encontrado' });
    res.json({ ok: true, tema: r.rows[0] });
  } catch (e) { falha(res, e); }
});

router.delete('/:ibge/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'tema inválido' });
  try {
    const r = await db.query(`DELETE FROM mapa_temas WHERE id = $1::bigint AND cod_ibge = $2::int RETURNING id`, [id, ibge]);
    if (!r.rows.length) return res.status(404).json({ erro: 'tema não encontrado' });
    res.json({ ok: true });
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports.conferir = conferir;

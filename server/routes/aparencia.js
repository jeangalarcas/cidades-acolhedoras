/**
 * SGA — Aparência e layout do painel (F007: Luiziana nº 124; Treze de Maio nº 128 e 175 a 178).
 *
 *   GET    /api/aparencia?ibge=<IBGE>        login · padrão do sistema, opções aceitas, padrão do município e as escolhas do usuário
 *   PUT    /api/aparencia/usuario            login · grava as escolhas do próprio usuário { preferencias: {campo: valor} }
 *   DELETE /api/aparencia/usuario            login · volta ao padrão (apaga as escolhas do usuário)
 *   PUT    /api/aparencia/municipio/:ibge    admin · grava o padrão do município
 *   DELETE /api/aparencia/municipio/:ibge    admin · apaga o padrão do município
 *
 * Só se guardam as opções escolhidas; o painel aplica, nesta ordem, o padrão do sistema, o do município e o do usuário.
 * Os valores aceitos são os de OPCOES: qualquer outro campo ou valor é recusado (400). Nada aqui é dado pessoal além do
 * vínculo com o id do usuário. Usuário do autocadastro: grava as próprias escolhas e só lê o padrão do seu município.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');

const OPCOES = {
  tema: ['escuro', 'claro', 'sistema'],
  cor: ['verde', 'azul', 'roxo', 'laranja', 'grafite'],
  estilo: ['padrao', 'bordas'],
  menu: ['expandido', 'recolhido'],
  barra: ['fixa', 'rola', 'oculta'],
  conteudo: ['largo', 'compacto'],
};
// o painel como era antes desta tela: tema escuro, verde, menu aberto, barra fixa, conteúdo na largura toda
const PADRAO = { tema: 'escuro', cor: 'verde', estilo: 'padrao', menu: 'expandido', barra: 'fixa', conteudo: 'largo' };

/** confere as escolhas: devolve só campos e valores aceitos, ou lança { status: 400 } */
function conferir(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw Object.assign(new Error('envie as escolhas em "preferencias" (objeto)'), { status: 400 });
  const out = {};
  for (const k of Object.keys(p)) {
    if (!OPCOES[k]) throw Object.assign(new Error('opção desconhecida: ' + String(k).slice(0, 30)), { status: 400 });
    if (!OPCOES[k].includes(p[k])) throw Object.assign(new Error('valor não aceito em ' + k + ' (use ' + OPCOES[k].join(', ') + ')'), { status: 400 });
    out[k] = p[k];
  }
  return out;
}
/** o que vale para o usuário: padrão do sistema ← do município ← do usuário */
function resolver(municipio, usuario) { return Object.assign({}, PADRAO, municipio || {}, usuario || {}); }

const semTabela = e => e && e.code === '42P01';
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (semTabela(e)) return res.status(503).json({ erro: 'a aparência por usuário ainda não foi habilitada neste ambiente' });
  console.error('[aparencia]', e && e.message);
  res.status(500).json({ erro: 'falha ao gravar a aparência' });
}
const ibgeOk = s => /^\d{7}$/.test(String(s || ''));

router.get('/', exigirLogin, async (req, res) => {
  const u = req.usuario;
  let ibge = ibgeOk(req.query.ibge) ? String(req.query.ibge) : null;
  if (u.autocadastro) ibge = u.municipio ? String(u.municipio) : null;           // só o padrão do município em que se cadastrou
  try {
    const r = await db.query(`SELECT escopo, preferencias, atualizado_em FROM public.cfg_aparencia
                               WHERE (escopo = 'usuario' AND chave = $1) OR (escopo = 'municipio' AND chave = $2)`, [String(u.id), ibge || '-']);
    const lin = e => r.rows.find(x => x.escopo === e);
    const mun = lin('municipio'), usu = lin('usuario');
    // o que estiver gravado e não for mais aceito (opção retirada) fica de fora, sem quebrar o painel
    const limpo = p => { const o = {}; for (const k in (p || {})) if (OPCOES[k] && OPCOES[k].includes(p[k])) o[k] = p[k]; return o; };
    const municipio = mun ? limpo(mun.preferencias) : null, usuario = usu ? limpo(usu.preferencias) : null;
    res.set('Cache-Control', 'private, no-store');
    res.json({ habilitado: true, padrao: PADRAO, opcoes: OPCOES, ibge, municipio, usuario, valendo: resolver(municipio, usuario),
               atualizado_em: usu ? usu.atualizado_em : null, podeMunicipio: !!u.admin });
  } catch (e) {
    if (semTabela(e)) return res.json({ habilitado: false, padrao: PADRAO, opcoes: OPCOES, ibge, municipio: null, usuario: null, valendo: PADRAO, podeMunicipio: false });
    falha(res, e);
  }
});

async function gravar(escopo, chave, prefs, quem) {
  const r = await db.query(`INSERT INTO public.cfg_aparencia (escopo, chave, preferencias, atualizado_por, atualizado_em) VALUES ($1, $2, $3::jsonb, $4, now())
      ON CONFLICT (escopo, chave) DO UPDATE SET preferencias = EXCLUDED.preferencias, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()
      RETURNING preferencias, atualizado_em`, [escopo, chave, JSON.stringify(prefs), quem]);
  return r.rows[0];
}

router.put('/usuario', exigirLogin, async (req, res) => {
  try {
    const p = conferir((req.body || {}).preferencias);
    const r = await gravar('usuario', String(req.usuario.id), p, req.usuario.email || null);
    res.json({ preferencias: r.preferencias, atualizado_em: r.atualizado_em });
  } catch (e) { falha(res, e); }
});
router.delete('/usuario', exigirLogin, async (req, res) => {
  try { await db.query(`DELETE FROM public.cfg_aparencia WHERE escopo = 'usuario' AND chave = $1`, [String(req.usuario.id)]); res.json({ ok: true }); }
  catch (e) { falha(res, e); }
});
router.put('/municipio/:ibge', exigirAdmin, async (req, res) => {
  if (!ibgeOk(req.params.ibge)) return res.status(400).json({ erro: 'código IBGE inválido' });
  try {
    const p = conferir((req.body || {}).preferencias);
    const r = await gravar('municipio', String(req.params.ibge), p, req.usuario.email || null);
    res.json({ preferencias: r.preferencias, atualizado_em: r.atualizado_em });
  } catch (e) { falha(res, e); }
});
router.delete('/municipio/:ibge', exigirAdmin, async (req, res) => {
  if (!ibgeOk(req.params.ibge)) return res.status(400).json({ erro: 'código IBGE inválido' });
  try { await db.query(`DELETE FROM public.cfg_aparencia WHERE escopo = 'municipio' AND chave = $1`, [String(req.params.ibge)]); res.json({ ok: true }); }
  catch (e) { falha(res, e); }
});

module.exports = router;
module.exports.OPCOES = OPCOES;
module.exports.PADRAO = PADRAO;
module.exports.conferir = conferir;
module.exports.resolver = resolver;

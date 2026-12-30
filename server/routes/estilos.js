/**
 * SGA — Estilos do mapa por usuário (F008: Luiziana nº 15 — salvamento automático de configurações, atributos e estilos).
 *
 *   GET    /api/estilos    login · os estilos do usuário: camadas (cor, traço, preenchimento, símbolo, rótulo, faixa de zoom) e ajustes do mapa base
 *   PUT    /api/estilos    login · grava { camadas: { id: {...} }, base: { opacidade, brilho, contraste, saturacao } | null }
 *                                  (id "cb:<n>" = ajustes da camada base nº n do município: opacidade, brilho, contraste, saturação)
 *   DELETE /api/estilos    login · volta ao padrão
 *
 * O painel "Camadas e estilos" grava sozinho a cada mudança (public/src/services/camadasMapa.js), e o estilo vale em qualquer
 * computador em que o usuário entrar. Só se guarda o que foi mudado; campos e valores fora dos aceitos são recusados (400).
 * A chave é o id do usuário do token (nunca o que vier no corpo). Nada aqui é dado pessoal além desse vínculo.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const MAPA = require('../estiloMapa');

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const ID_CAMADA = /^(of|cad|ed):[A-Za-z0-9_.-]{1,60}$/;          // camadas oficiais do IBGE, do cadastro e do desenho (as de identidade estável)
const ID_BASE = /^cb:[1-9][0-9]{0,11}$/;                          // camada base do município (id de mapa_camadas_base): só os ajustes da imagem
const COR = /^#[0-9a-fA-F]{6}$/;
const NUM = { espessura: [0, 12], opacPreench: [0, 1], raio: [1, 30], rotuloZoom: [1, 19], zmin: [1, 19], zmax: [1, 19] };
const INTEIRO = ['rotuloZoom', 'zmin', 'zmax'];
const BASE = { opacidade: [0.1, 1], brilho: [0.4, 1.6], contraste: [0.4, 1.8], saturacao: [0, 2] };
const MAX_CAMADAS = 300;
const MAX_ROTULO = 200;       // nome do campo (propriedade) usado no rótulo

function numero(v, k, [min, max], inteiro) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > max || (inteiro && !Number.isInteger(n))) throw erroHttp(400, 'valor não aceito em ' + k + ' (de ' + min + ' a ' + max + (inteiro ? ', inteiro' : '') + ')');
  return n;
}
/** confere e normaliza: só campos e valores aceitos; números vindos dos campos da tela (texto) viram número */
function conferir(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw erroHttp(400, 'envie os estilos (objeto)');
  for (const k of Object.keys(b)) if (k !== 'camadas' && k !== 'base') throw erroHttp(400, 'campo desconhecido: ' + String(k).slice(0, 30));
  const cam = b.camadas == null ? {} : b.camadas;
  if (typeof cam !== 'object' || Array.isArray(cam)) throw erroHttp(400, 'camadas: envie um objeto');
  const ids = Object.keys(cam);
  if (ids.length > MAX_CAMADAS) throw erroHttp(400, 'no máximo ' + MAX_CAMADAS + ' camadas');
  const camadas = {};
  for (const id of ids) {
    const base = ID_BASE.test(id);
    if (!base && !ID_CAMADA.test(id)) throw erroHttp(400, 'camada inválida: ' + id.slice(0, 40));
    const e = cam[id];
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw erroHttp(400, 'estilo da camada ' + id + ': envie um objeto');
    const o = {};
    if (base) {                      // opacidade, brilho, contraste e saturação da camada base, nas mesmas faixas do mapa base
      for (const k of Object.keys(e)) {
        if (!Object.prototype.hasOwnProperty.call(BASE, k)) throw erroHttp(400, 'ajuste da camada base desconhecido: ' + String(k).slice(0, 30));
        o[k] = numero(e[k], k, BASE[k], false);
      }
      if (Object.keys(o).length) camadas[id] = o;
      continue;
    }
    for (const k of Object.keys(e)) {
      const v = e[k];
      if (k === 'cor' || k === 'preench') { if (typeof v !== 'string' || !COR.test(v)) throw erroHttp(400, 'cor não aceita em ' + k + ' (use #rrggbb)'); o[k] = v.toLowerCase(); }
      else if (k === 'traco') { if (!['solida', 'tracejada', 'pontilhada'].includes(v)) throw erroHttp(400, 'traço não aceito (use solida, tracejada ou pontilhada)'); o[k] = v; }
      else if (k === 'rotulo') { if (typeof v !== 'string' || !v.length || v.length > MAX_ROTULO || /[\u0000-\u001f]/.test(v)) throw erroHttp(400, 'campo do rótulo inválido'); o[k] = v; }
      else if (k === 'simbolo') { if (!(o[k] = MAPA.conferirSimbolo(v))) throw erroHttp(400, 'símbolo inválido'); }
      else if (k === 'rotuloEstilo') o[k] = MAPA.conferirRotulo(v, true);
      else if (Object.prototype.hasOwnProperty.call(NUM, k)) o[k] = numero(v, k, NUM[k], INTEIRO.includes(k));
      else throw erroHttp(400, 'opção de estilo desconhecida: ' + String(k).slice(0, 30));
    }
    if (o.zmin != null && o.zmax != null && o.zmin > o.zmax) throw erroHttp(400, 'faixa de zoom invertida na camada ' + id);
    if (Object.keys(o).length) camadas[id] = o;
  }
  let base = null;
  if (b.base != null) {
    if (typeof b.base !== 'object' || Array.isArray(b.base)) throw erroHttp(400, 'base: envie um objeto');
    base = {};
    for (const k of Object.keys(b.base)) {
      if (!Object.prototype.hasOwnProperty.call(BASE, k)) throw erroHttp(400, 'ajuste do mapa base desconhecido: ' + String(k).slice(0, 30));
      base[k] = numero(b.base[k], k, BASE[k], false);
    }
    if (!Object.keys(base).length) base = null;
  }
  return { camadas, base };
}

const semTabela = e => e && e.code === '42P01';
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (semTabela(e)) return res.status(503).json({ erro: 'os estilos por usuário ainda não foram habilitados neste ambiente' });
  console.error('[estilos]', e && e.message);
  res.status(500).json({ erro: 'falha ao gravar os estilos' });
}

router.get('/', exigirLogin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const r = await db.query('SELECT camadas, mapa_base, atualizado_em FROM public.cfg_estilos_mapa WHERE usuario_id = $1', [String(req.usuario.id)]);
    const l = r.rows[0];
    let camadas = null, base = null;
    if (l) { try { const c = conferir({ camadas: l.camadas || {}, base: l.mapa_base }); camadas = c.camadas; base = c.base; } catch (_) { camadas = {}; base = null; } }   // gravado e não mais aceito: começa do padrão
    res.json({ habilitado: true, gravado: !!l, camadas, base, atualizado_em: l ? l.atualizado_em : null });
  } catch (e) {
    if (semTabela(e)) return res.json({ habilitado: false, gravado: false, camadas: null, base: null });
    falha(res, e);
  }
});
router.put('/', exigirLogin, async (req, res) => {
  try {
    const d = conferir(req.body);
    const r = await db.query(`INSERT INTO public.cfg_estilos_mapa (usuario_id, camadas, mapa_base, atualizado_em) VALUES ($1, $2::jsonb, $3::jsonb, now())
        ON CONFLICT (usuario_id) DO UPDATE SET camadas = EXCLUDED.camadas, mapa_base = EXCLUDED.mapa_base, atualizado_em = now()
        RETURNING camadas, mapa_base, atualizado_em`, [String(req.usuario.id), JSON.stringify(d.camadas), d.base ? JSON.stringify(d.base) : null]);
    res.json({ camadas: r.rows[0].camadas, base: r.rows[0].mapa_base, atualizado_em: r.rows[0].atualizado_em });
  } catch (e) { falha(res, e); }
});
router.delete('/', exigirLogin, async (req, res) => {
  try { await db.query('DELETE FROM public.cfg_estilos_mapa WHERE usuario_id = $1', [String(req.usuario.id)]); res.json({ ok: true }); }
  catch (e) { falha(res, e); }
});

module.exports = router;
module.exports.conferir = conferir;
module.exports.MAX_CAMADAS = MAX_CAMADAS;

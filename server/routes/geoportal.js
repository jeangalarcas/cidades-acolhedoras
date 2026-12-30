/**
 * SGA — Geoportal da IDE municipal (F012; Nova Prata NP55: "acesso à IDE, emissão de documentos automatizados, geoserviços, downloads, metadados, tutorial e documentação
 * técnica") · página public/geoportal.html · metadados em server/metadadosGeo.js · migração 2026-12-30_geoportal.sql
 *
 * Públicas, quando o administrador abriu os geosserviços sem chave (routes/ows.js): só as camadas que ele escolheu, com os campos abertos ao público (F019).
 *   GET /api/geoportal/:ibge                              município, contato, serviços, camadas com campos, quantidade, data e metadados
 *   GET /api/geoportal/:ibge/metadados/:camada.xml        o metadado no Perfil MGB 2.0
 * Administrador:
 *   GET /api/geoportal/:ibge/metadados                    o que está escrito e o que falta em cada camada · PUT /metadados/:camada (ou /metadados/geral)
 * Os downloads são os do WFS (GeoJSON, GML, KML, CSV e Shapefile). Os documentos são os modelos que o município abriu ao público (F125), emitidos na consulta pública.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const M = require('../metadadosGeo');
const T = require('../termos');
const OWS = require('./ows')._h;

const erroHttp = (status, message) => Object.assign(new Error(message), { status }), semTabela = e => e && e.code === '42P01', FRONT = () => (process.env.SGA_FRONT_URL || 'https://cidades-acolhedoras.vercel.app').replace(/\/$/, '');
const rota = fn => async (req, res) => {
  try { if (!/^\d{7}$/.test(req.params.ibge)) throw erroHttp(400, 'código IBGE inválido'); await fn(req, res, Number(req.params.ibge)); }
  catch (e) { if (e.espera) res.set('Retry-After', String(e.espera)); if (e.status) return res.status(e.status).json({ erro: e.message }); if (semTabela(e)) return res.status(503).json({ erro: 'os metadados do geoportal ainda não foram habilitados neste ambiente' }); console.error('[geoportal]', e && e.message); res.status(500).json({ erro: 'falha ao atender o pedido' }); }
};
/** Map camada → linha; vazio sem a tabela */
async function gravados(ibge) {
  try { return new Map((await db.query('SELECT camada, id, dados, criado_em, atualizado_em FROM geo_metadados WHERE cod_ibge = $1', [ibge])).rows.map(r => [r.camada, r])); }
  catch (e) { if (semTabela(e)) return Object.assign(new Map(), { falta: true }); throw e; }
}
const dadosDe = (g, k) => (g.get(k) || {}).dados || {};
/** as camadas abertas, ou 404 */
async function abertas(req, ibge) {
  const s = OWS.porIp(OWS.ipDe(req), Date.now()); if (s) throw Object.assign(erroHttp(429, 'pedidos demais: aguarde'), { espera: s });
  const c = await OWS.config(ibge), pj = c.aberto && await require('../projeto').estado(ibge); if (!c.aberto || (pj && pj.status === 'inativo')) throw erroHttp(404, 'o geoportal deste município não está aberto');
  return OWS.comCaixas(await OWS.camadasDe(ibge, null, c.camadas));
}
async function nomeDe(ibge) { try { return ((await db.query('SELECT nome FROM municipios WHERE cod_ibge = $1', [ibge])).rows[0] || {}).nome || null; } catch (e) { if (semTabela(e)) return null; throw e; } }
const tamanho = async c => { const r = (await db.query(`SELECT count(*)::int AS n${c.proprio ? '' : ', max(t.atualizado_em) AS em'} FROM ${c.tabela} t WHERE ${c.onde}`, [c.chave])).rows[0]; if (c.proprio) r.em = ((await db.query('SELECT atualizado_em FROM cam_camadas WHERE id = $1', [c.chave])).rows[0] || {}).atualizado_em; return r; };

router.get('/:ibge', rota(async (req, res, ibge) => {
  const cs = await abertas(req, ibge), g = await gravados(ibge), geral = dadosDe(g, '*'), camadas = [];
  for (const c of cs) { const t = await tamanho(c), d = dadosDe(g, c.nome); camadas.push({ nome: c.nome, titulo: c.titulo, geometria: c.geometria, feicoes: t.n, atualizado_em: t.em || null, caixa: c.caixa, campos: c.campos.map(f => ({ nome: f.nome, rotulo: f.rotulo })), metadados: Object.assign(M.resumo(c, d, geral), { completo: !!g.get(c.nome) && !M.faltas(c, d, geral).length }) }); }
  let consulta = false; try { consulta = !!(await T.situacao(ibge)).aberta; } catch (e) { if (!semTabela(e)) throw e; }
  let documentos = []; if (consulta) try { documentos = (await db.query(`SELECT botao FROM doc_modelos WHERE cod_ibge = $1 AND publico AND ativo ORDER BY botao LIMIT 50`, [ibge])).rows.map(r => r.botao); } catch (e) { if (!['42P01', '42703'].includes(e.code)) throw e; }
  res.set('Cache-Control', 'public, max-age=60').json({ cod_ibge: ibge, nome: await nomeDe(ibge), contato: { organizacao: geral.organizacao || null, email: geral.email || null, telefone: geral.telefone || null }, servico: OWS.enderecoDe(req), consulta, documentos, camadas });
}));
router.get('/:ibge/metadados/:camada.xml', rota(async (req, res, ibge) => {
  const c = (await abertas(req, ibge)).find(x => x.nome === req.params.camada); if (!c) throw erroHttp(404, 'camada não encontrada');
  const g = await gravados(ibge), m = g.get(c.nome), d = dadosDe(g, c.nome), geral = dadosDe(g, '*'), f = m ? M.faltas(c, d, geral) : ['os metadados desta camada']; if (f.length) throw erroHttp(409, 'os metadados desta camada ainda não estão completos: falta ' + f.join(', '));
  const iso = t => new Date(t).toISOString().slice(0, 19) + 'Z'; res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Content-Disposition': (req.query.baixar ? 'attachment' : 'inline') + '; filename="metadados_' + c.nome + '.xml"' })
    .send(M.xml(c, d, geral, { id: m.id, criado_em: iso(m.criado_em), atualizado_em: iso(m.atualizado_em) }, { ows: OWS.enderecoDe(req), pagina: FRONT() + '/geoportal.html?m=' + ibge }));
}));

/* ── o que o administrador escreve ─────────────────────────────────────── */
async function situacao(ibge) {
  const g = await gravados(ibge), cs = await OWS.comCaixas(await OWS.camadasDe(ibge, null)), geral = dadosDe(g, '*'), aberta = await OWS.config(ibge);
  return { habilitado: !g.falta, aberto: aberta.aberto, endereco: FRONT() + '/geoportal.html?m=' + ibge, listas: M.LISTAS, geral, camadas: cs.map(c => ({ nome: c.nome, titulo: c.titulo, aberta: aberta.camadas.includes(c.nome), resumo_padrao: c.resumo || null, categoria_padrao: M.CATEGORIA_DE[c.nome] || null, dados: dadosDe(g, c.nome), faltam: M.faltas(c, dadosDe(g, c.nome), geral) })) };
}
router.get('/:ibge/metadados', exigirAdmin, rota(async (req, res, ibge) => res.set('Cache-Control', 'no-store').json(await situacao(ibge))));
router.put('/:ibge/metadados/:camada', exigirAdmin, rota(async (req, res, ibge) => {
  const k = req.params.camada === 'geral' ? '*' : req.params.camada; if (k !== '*' && !(await OWS.camadasDe(ibge, null)).some(c => c.nome === k)) throw erroHttp(404, 'camada não encontrada ou não publicada');
  const d = k === '*' ? M.conferirGeral(req.body) : M.conferirCamada(req.body);
  await db.query(`INSERT INTO geo_metadados (cod_ibge, camada, dados, atualizado_por_email) VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT (cod_ibge, camada) DO UPDATE SET dados = excluded.dados, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [ibge, k, JSON.stringify(d), req.usuario.email ? String(req.usuario.email).toLowerCase() : null]);
  res.set('Cache-Control', 'no-store').json(await situacao(ibge));
}));

module.exports = router;

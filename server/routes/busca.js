/**
 * SGA — Barra de pesquisa geral do mapa (F070: Planalto nº 7 a 9, Nova Prata NP13; F069: Planalto nº 195, obrigatório, Luiziana nº 156 a 159).
 *
 *   POST /api/busca/:ibge   pesquisa · { q } → { q, grupos: [{ cat, itens: [{ nome, sub, abre: { t, id, k }, geom }] }] }
 *
 * Procura de uma vez em tudo o que tem dado associado: lotes (inscrição, código, quadra e lote), endereço (logradouro e número), edificações, quadras, logradouros,
 * bairros, loteamentos, distritos, setores, zonas, seções e as camadas do município que a pessoa pode ver. Até 8 itens por categoria, cada um com a geometria.
 * CPF ou CNPJ só inteiro, e só para o administrador e os técnicos responsáveis, com o registro da consulta. É POST para o que se digita não ficar no endereço.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const PERM = require('../permissoes');
const B = require('../buscaGeral');
const C = require('../camadasVetoriais');
const BIC = require('./bic');
const { exigirLogin } = require('../auth');

const X = 'extensions.', MAX = 8, erroHttp = PERM.erroHttp;
const SA = c => `translate(lower(coalesce(${c}, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
const GEO = g => `${X}ST_AsGeoJSON(${g}, 6)::json AS geom`;
/** as entidades com nome e código: [categoria, tabela, coluna do nome, coluna do código, tipo] */
const ENTIDADES = [['Bairros', 'bairros', 'nome', 'codigo'], ['Loteamentos', 'loteamentos', 'nome', 'codigo'], ['Zonas', 'zonas', 'nome', 'sigla'], ['Distritos', 'distritos', 'nome', 'codigo'], ['Setores', 'setores', 'nome', 'codigo'], ['Seções', 'secoes', 'logradouro', 'codigo']];

const lote = (r, sub) => ({ nome: 'Lote ' + (r.cod_lote || 'sem código'), sub: [sub, r.inscricao ? 'inscrição ' + r.inscricao : null].filter(Boolean).join(' · '), abre: { t: 'lote', id: Number(r.id) }, geom: r.geom });

async function procurar(req, ibge, p) {
  const grupos = [], poe = (cat, itens) => { if (itens.length) grupos.push({ cat, itens }); }, q = async (sql, ps) => (await db.query(sql, ps)).rows;
  if (p.documento) {
    if (!(await BIC.vePessoais(req.usuario, ibge))) throw erroHttp(403, 'a busca por CPF ou CNPJ é restrita ao administrador e aos técnicos responsáveis indicados para este município');
    const r = await q(`SELECT l.id, l.inscricao, l.cod_lote, v.papel, ${GEO('l.geom')} FROM cad_pessoas s JOIN cad_lote_pessoas v ON v.pessoa_id = s.id AND v.encerrado_em IS NULL JOIN cad_lotes l ON l.id = v.lote_id AND l.cod_ibge = $1
                       WHERE s.cod_ibge = $1 AND s.excluido_em IS NULL AND s.cpf_cnpj = $2 ORDER BY l.inscricao, l.id LIMIT 50`, [ibge, p.documento]);
    await BIC.anotar(null, ibge, req.usuario, 'buscou imóveis por CPF ou CNPJ', r.length + ' resultado(s)');
    poe('Imóveis da pessoa', r.map(x => lote(x, x.papel)));
    if ((await q(`SELECT to_regclass('public.cad_edificacao_pessoas') IS NOT NULL AS t`))[0].t) poe('Edificações e unidades da pessoa', (await q(`SELECT e.id, e.cadastro, e.inscricao, v.papel, u.identificacao, ${GEO('e.geom')}
        FROM cad_pessoas s JOIN cad_edificacao_pessoas v ON v.pessoa_id = s.id AND v.encerrado_em IS NULL JOIN cad_edificacoes e ON e.id = v.edificacao_id AND e.cod_ibge = $1 LEFT JOIN cad_unidades u ON u.id = v.unidade_id
       WHERE s.cod_ibge = $1 AND s.excluido_em IS NULL AND s.cpf_cnpj = $2 ORDER BY e.id, u.identificacao LIMIT 50`, [ibge, p.documento]))
      .map(x => ({ nome: 'Edificação ' + (x.cadastro || x.id) + (x.identificacao ? ', ' + x.identificacao : ''), sub: [x.papel, x.inscricao ? 'inscrição ' + x.inscricao : null].filter(Boolean).join(' · '), abre: { t: 'edificacao', id: Number(x.id) }, geom: x.geom })));
  }
  if (p.quadraLote) {
    const k = p.quadraLote;
    poe('Lotes', (await q(`SELECT DISTINCT ON (l.id) l.id, l.inscricao, l.cod_lote, u.nome AS quadra, ${GEO('l.geom')} FROM cad_quadras u JOIN cad_lotes l ON l.cod_ibge = $1 AND ${X}ST_Intersects(u.geom, l.geom) AND ${X}ST_Contains(u.geom, ${X}ST_PointOnSurface(l.geom))
        WHERE u.cod_ibge = $1 AND lower(u.nome) = lower($2) AND (lower(l.cod_lote) = lower($3) OR ltrim(lower(l.cod_lote), '0') = ltrim(lower($3), '0'))
          AND ($4 = '' OR EXISTS (SELECT 1 FROM cad_loteamentos o WHERE o.cod_ibge = $1 AND ${SA('o.nome')} LIKE '%' || ${SA('$4')} || '%' AND ${X}ST_Intersects(o.geom, ${X}ST_PointOnSurface(l.geom)))) ORDER BY l.id LIMIT ${MAX}`, [ibge, k.quadra, k.lote, k.loteamento])).map(x => lote(x, 'quadra ' + x.quadra)));
  } else {
    // inscrição: começa com o que foi digitado; com 4 dígitos ou mais, também em qualquer posição. Código do lote e número interno: iguais (o mesmo da busca do cadastro)
    const comeca = (p.digitos || p.like) + '%', contem = p.digitos.length >= 4 ? '%' + p.digitos + '%' : comeca, soNumero = /^[\d.\-/ ]+$/.test(p.q);
    if (soNumero || !p.digitos) poe('Lotes', (await q(`SELECT id, inscricao, cod_lote, ${GEO('geom')} FROM cad_lotes WHERE cod_ibge = $1 AND (inscricao LIKE $2 OR inscricao LIKE $3 OR lower(cod_lote) = lower($4) OR id = $5::bigint)
        ORDER BY (inscricao = $4) DESC, (lower(cod_lote) = lower($4)) DESC, (id = $5::bigint) DESC, (inscricao LIKE $2) DESC NULLS LAST, inscricao NULLS LAST LIMIT ${MAX}`, [ibge, comeca, contem, p.q, p.id])).map(x => lote(x)));
  }
  if (p.endereco) {          // o número predial da edificação ou do BIC do lote, perto do eixo (60 m) do logradouro com esse nome
    const rua = `EXISTS (SELECT 1 FROM cad_logradouros g WHERE g.cod_ibge = $1 AND ${SA('g.nome')} LIKE '%' || ${SA('$2')} || '%' AND ${X}ST_DWithin(g.geom, l.geom, 0.0006))`;
    poe('Endereço', (await q(`SELECT DISTINCT ON (l.id) l.id, l.inscricao, l.cod_lote, (SELECT g.nome FROM cad_logradouros g WHERE g.cod_ibge = $1 AND ${SA('g.nome')} LIKE '%' || ${SA('$2')} || '%' ORDER BY ${X}ST_Distance(g.geom, l.geom) LIMIT 1) AS rua, ${GEO('l.geom')}
        FROM (SELECT x.id FROM cad_edificacoes e JOIN cad_lotes x ON x.cod_ibge = $1 AND ${X}ST_Intersects(x.geom, ${X}ST_PointOnSurface(e.geom)) WHERE e.cod_ibge = $1 AND lower(e.numero_predial) = lower($3)
              UNION SELECT b.feicao_id FROM cad_bic b WHERE b.cod_ibge = $1 AND b.entidade = 'lote' AND lower(b.valores->>'numero_predial') = lower($3)) n JOIN cad_lotes l ON l.id = n.id AND l.cod_ibge = $1 WHERE ${rua} ORDER BY l.id LIMIT ${MAX}`, [ibge, p.endereco.rua, p.endereco.numero])).map(x => Object.assign(lote(x), { nome: x.rua + ', ' + p.endereco.numero, sub: lote(x).nome + (x.inscricao ? ' · inscrição ' + x.inscricao : '') })));
  }
  const ruas = t => q(`SELECT nome, min(id)::int AS id, count(*)::int AS n, ${GEO(`${X}ST_CollectionHomogenize(${X}ST_Collect(geom))`)} FROM cad_logradouros WHERE cod_ibge = $1 AND nome IS NOT NULL AND ${SA('nome')} LIKE '%' || ${SA('$2')} || '%' GROUP BY nome ORDER BY nome LIMIT ${MAX}`, [ibge, t]);
  let vias = p.id == null && !p.quadraLote ? await ruas(p.like) : [], semNumero = false; if (!vias.length && p.endereco) { vias = await ruas(p.endereco.rua); semNumero = true; }
  poe('Logradouros', vias.map(x => ({ nome: x.nome, sub: x.n + (x.n === 1 ? ' trecho' : ' trechos') + (semNumero && !grupos.some(g => g.cat === 'Endereço') ? ' · o número não está no cadastro' : ''), abre: { t: 'logradouro', id: x.id }, geom: x.geom })));
  poe('Quadras', (await q(`SELECT id, nome, situacao, ${GEO('geom')} FROM cad_quadras WHERE cod_ibge = $1 AND lower(nome) = lower($2) ORDER BY id LIMIT ${MAX}`, [ibge, p.quadraLote ? p.quadraLote.quadra : p.q.replace(/^quadra\s+/i, '')])).map(x => ({ nome: 'Quadra ' + x.nome, sub: x.situacao || '', abre: { t: 'quadra', id: Number(x.id) }, geom: x.geom })));
  for (const [cat, k, nome, cod] of ENTIDADES) poe(cat, (await q(`SELECT id, ${nome} AS nome, ${cod} AS cod, ${GEO('geom')} FROM cad_${k} WHERE cod_ibge = $1 AND (lower(${cod}) = lower($3) OR ($4 AND ${SA(nome)} LIKE '%' || ${SA('$2')} || '%')) ORDER BY ${nome}, id LIMIT ${MAX}`, [ibge, p.like, p.q, p.id == null]))
    .map(x => ({ nome: x.nome || x.cod || 'sem nome', sub: x.nome && x.cod ? x.cod : '', abre: { t: 'entidade', k, id: Number(x.id) }, geom: x.geom })));
  poe('Edificações', (await q(`SELECT id, inscricao, cadastro, unidade, ${GEO('geom')} FROM cad_edificacoes WHERE cod_ibge = $1 AND (inscricao LIKE $2 OR lower(cadastro) = lower($3)) ORDER BY inscricao, id LIMIT ${MAX}`, [ibge, (p.digitos || p.like) + '%', p.q]))
    .map(x => ({ nome: 'Edificação ' + (x.cadastro || x.id), sub: [x.unidade ? 'unidade ' + x.unidade : null, x.inscricao ? 'inscrição ' + x.inscricao : null].filter(Boolean).join(' · '), abre: { t: 'edificacao', id: Number(x.id) }, geom: x.geom })));
  const estados = (await PERM.pode(req, ibge, 'camadas_gravar')) ? null : C.ESTADOS_DO_LEITOR;
  poe('Camadas do município', (await q(`SELECT f.id, f.camada_id, c.nome AS camada, c.estilo->'nomes' AS nomes, a.key, a.value, ${GEO('f.geom')} FROM cam_camadas c JOIN cam_feicoes f ON f.camada_id = c.id
        CROSS JOIN LATERAL (SELECT key, value FROM jsonb_each_text(f.propriedades) v WHERE ${SA('v.value')} LIKE '%' || ${SA('$2')} || '%' ORDER BY length(v.value) LIMIT 1) a
      WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL AND ($3::text[] IS NULL OR c.estado = ANY($3)) ORDER BY length(a.value), c.nome, f.id LIMIT ${MAX}`, [ibge, p.like, estados])).map(x => ({ nome: x.value.slice(0, 120), sub: x.camada + ' · ' + ((x.nomes || {})[x.key] || x.key), abre: { t: 'camada', k: Number(x.camada_id), id: Number(x.id) }, geom: x.geom })));
  return grupos;
}

router.post('/:ibge', exigirLogin, async (req, res) => {
  try {
    if (!/^\d{7}$/.test(req.params.ibge)) throw erroHttp(400, 'código IBGE inválido');
    const ibge = Number(req.params.ibge), p = B.entender((req.body || {}).q);
    if (!(await PERM.pode(req, ibge, 'pesquisa'))) throw erroHttp(403, PERM.texto403('pesquisa'));
    if (p.q.length < 2) throw erroHttp(400, 'digite pelo menos 2 caracteres');
    res.set('Cache-Control', 'no-store').json({ q: p.q, grupos: await procurar(req, ibge, p) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error('[busca]', e.message); res.status(500).json({ erro: 'falha na busca' });
  }
});

module.exports = router;

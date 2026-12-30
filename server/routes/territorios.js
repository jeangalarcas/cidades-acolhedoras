/**
 * SGA — Área de gestão das entidades do cadastro e divisões territoriais (server/routes/territorios.js)
 *
 *   GET /api/cadastro/:ibge/entidades/:camada?busca=&pagina=&por=   usuário logado → lista paginada de uma entidade, com medidas e enquadramento
 *   GET /api/cadastro/:ibge/entidade/:camada/:id                    usuário logado → dados, medidas, contorno e, nos polígonos, o que há dentro
 *   GET /api/cadastro/:ibge/lote/:id/divisoes                       usuário logado → bairro, distrito, setor e loteamento em que o lote está
 *
 * Entidades: as camadas do cadastro (lotes, quadras, logradouros, edificacoes, zonas, bairros, distritos, setores, loteamentos).
 * Incluir, alterar, excluir e restaurar seguem pelas rotas gerais de routes/cadastro.js (só admin, com motivo e histórico).
 * A ligação entre as entidades é espacial: um lote pertence à divisão que contém o seu ponto interno.
 * Medidas no plano UTM do município (SIRGAS 2000). Tabelas das divisões: migração 2026-12-19_territorios.sql.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const cad = require('./cadastro');
const M = require('../cadastroMemorial');
const { CAMADAS, DIVISOES } = cad;

const POR_PADRAO = 50, POR_MAX = 200;
const ROTULOS = { lotes: 'lote', quadras: 'quadra', logradouros: 'trecho de logradouro', edificacoes: 'edificação', zonas: 'zona', bairros: 'bairro', distritos: 'distrito', setores: 'setor', loteamentos: 'loteamento', secoes: 'seção' };
/** lote "de frente" para uma seção: o contorno dele corre dentro da faixa de 1 m em volta da linha da seção (sem passar das pontas) por pelo menos 1 m.
 *  A testada assim medida é aproximada: inclui o pedaço das divisas laterais que cai dentro da faixa (até cerca de 1 m em cada ponta). */
const TOL_SECAO_M = 1.0, TESTADA_MIN_M = 1.0;
const ORDEM = { lotes: 'inscricao', quadras: 'nome', logradouros: 'nome', edificacoes: 'inscricao', zonas: 'sigla', bairros: 'nome', distritos: 'nome', setores: 'nome', loteamentos: 'nome', secoes: 'codigo' };

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
/** texto de busca sem acento e em minúsculas, pronto para o LIKE (os curingas digitados viram texto) */
function busca(v) {
  const s = String(v == null ? '' : v).trim().slice(0, 80).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s ? '%' + s.replace(/[\\%_]/g, '\\$&') + '%' : null;
}
const SEM_ACENTO = c => `translate(lower(coalesce(${c}, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
const pagina = q => ({ pagina: Math.max(1, parseInt(q.pagina, 10) || 1), por: Math.min(POR_MAX, Math.max(1, parseInt(q.por, 10) || POR_PADRAO)) });
/** EPSG do plano UTM: o do município (pelas quadras) ou, sem quadras, o da própria tabela */
async function epsgDe(ibge, def) {
  const u = await cad._epsgDoMunicipio(ibge); if (u) return u.epsg;
  const r = await db.query(`SELECT extensions.ST_X(c) AS lon, extensions.ST_Y(c) AS lat FROM (SELECT extensions.ST_Centroid(extensions.ST_Extent(geom)) AS c FROM ${def.tabela} WHERE cod_ibge = $1) t`, [ibge]);
  const f = r.rows[0] && r.rows[0].lon != null ? M.fusoUTM(Number(r.rows[0].lon), Number(r.rows[0].lat)) : null;
  return f ? f.epsg : null;
}
const medidas = (def, g) => def.extrai === 3
  ? `extensions.ST_Area(${g}) AS area_m2, extensions.ST_Perimeter(${g}) AS perimetro_m`
  : `extensions.ST_Length(${g}) AS comprimento_m`;
const caixa = a => `extensions.ST_XMin(${a}.geom) AS w, extensions.ST_YMin(${a}.geom) AS s, extensions.ST_XMax(${a}.geom) AS e, extensions.ST_YMax(${a}.geom) AS n`;
function linha(def, r) {
  const o = { id: Number(r.id) }; def.campos.forEach(k => { o[k] = r[k]; });
  if (def.extrai === 3) { o.area_m2 = Number(r.area_m2); o.perimetro_m = Number(r.perimetro_m); } else o.comprimento_m = Number(r.comprimento_m);
  o.bbox = [Number(r.w), Number(r.s), Number(r.e), Number(r.n)];
  return o;
}

router.get('/:ibge/entidades/:camada', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const def = CAMADAS[req.params.camada];
  if (!def) return res.status(404).json({ erro: 'entidade desconhecida' });
  const { pagina: pg, por } = pagina(req.query), q = busca(req.query.busca), idBusca = /^[1-9]\d{0,11}$/.test(String(req.query.busca || '').trim()) ? Number(String(req.query.busca).trim()) : null;
  try {
    const filtro = `t.cod_ibge = $1 AND ($2::text IS NULL OR t.id = $3::bigint OR ${def.campos.map(k => `${SEM_ACENTO('t.' + k + '::text')} LIKE $2`).join(' OR ')})`;
    const tot = await db.query(`SELECT count(*)::int AS n FROM ${def.tabela} t WHERE ${filtro}`, [ibge, q, idBusca]);
    const total = tot.rows[0].n;
    let itens = [];
    if (total) {
      const epsg = await epsgDe(ibge, def);
      if (!epsg) return res.status(422).json({ erro: 'município fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });
      const { rows } = await db.query(
        `SELECT t.id, ${def.campos.map(k => 't.' + k).join(', ')}, ${caixa('t')}, ${medidas(def, 'u.g')}
           FROM ${def.tabela} t, LATERAL (SELECT extensions.ST_Transform(t.geom, $4::int) AS g) u
          WHERE ${filtro}
          ORDER BY t.${ORDEM[req.params.camada]} NULLS LAST, t.id LIMIT $5 OFFSET $6`, [ibge, q, idBusca, epsg, por, (pg - 1) * por]);
      itens = rows.map(r => linha(def, r));
    }
    res.set('Cache-Control', 'no-store').json({ camada: req.params.camada, rotulo: ROTULOS[req.params.camada], campos: def.campos, geometria: def.extrai === 3 ? 'poligono' : 'linha', total, pagina: pg, por, paginas: Math.max(1, Math.ceil(total / por)), itens });
  } catch (e) { cad._falha(res, e); }
});

router.get('/:ibge/entidade/:camada/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const nome = req.params.camada, def = CAMADAS[nome];
  if (!def) return res.status(404).json({ erro: 'entidade desconhecida' });
  const id = /^[1-9]\d{0,14}$/.test(String(req.params.id)) ? Number(req.params.id) : null;
  if (id == null) return res.status(400).json({ erro: 'identificador inválido' });
  try {
    const epsg = await epsgDe(ibge, def);
    if (!epsg) return res.status(422).json({ erro: 'município fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });
    const { rows } = await db.query(
      `SELECT t.id, ${def.campos.map(k => 't.' + k).join(', ')}, t.origem, t.atualizado_em, ${caixa('t')}, ${medidas(def, 'u.g')}, extensions.ST_AsGeoJSON(t.geom, 9)::json AS geom
         FROM ${def.tabela} t, LATERAL (SELECT extensions.ST_Transform(t.geom, $3::int) AS g) u WHERE t.cod_ibge = $1 AND t.id = $2`, [ibge, id, epsg]);
    if (!rows[0]) return res.status(404).json({ erro: ROTULOS[nome] + ' não encontrado no cadastro' });
    const o = Object.assign(linha(def, rows[0]), { camada: nome, rotulo: ROTULOS[nome], origem: rows[0].origem, atualizado_em: rows[0].atualizado_em, epsg, geometry: rows[0].geom });
    // o que há dentro (pela posição): só para as divisões, as zonas e as quadras
    if (DIVISOES.includes(nome) || nome === 'zonas' || nome === 'quadras') {
      const partes = [`(SELECT count(*) FROM cad_lotes l WHERE l.cod_ibge = $1 AND l.geom OPERATOR(extensions.&&) a.geom AND extensions.ST_Contains(a.geom, extensions.ST_PointOnSurface(l.geom)))::int AS lotes`,
        `(SELECT coalesce(sum(extensions.ST_Area(extensions.ST_Transform(l.geom, $3::int))), 0) FROM cad_lotes l WHERE l.cod_ibge = $1 AND l.geom OPERATOR(extensions.&&) a.geom AND extensions.ST_Contains(a.geom, extensions.ST_PointOnSurface(l.geom))) AS area_lotes_m2`];
      if (nome !== 'quadras') partes.push(`(SELECT count(*) FROM cad_quadras x WHERE x.cod_ibge = $1 AND x.geom OPERATOR(extensions.&&) a.geom AND extensions.ST_Contains(a.geom, extensions.ST_PointOnSurface(x.geom)))::int AS quadras`,
        `(SELECT count(DISTINCT x.nome) FROM cad_logradouros x WHERE x.cod_ibge = $1 AND x.nome IS NOT NULL AND x.geom OPERATOR(extensions.&&) a.geom AND extensions.ST_Intersects(a.geom, x.geom))::int AS logradouros`);
      if (await cad._temTabela('cad_edificacoes')) partes.push(`(SELECT count(*) FROM cad_edificacoes x WHERE x.cod_ibge = $1 AND x.geom OPERATOR(extensions.&&) a.geom AND extensions.ST_Contains(a.geom, extensions.ST_PointOnSurface(x.geom)))::int AS edificacoes`);
      const d = await db.query(`SELECT ${partes.join(', ')} FROM ${def.tabela} a WHERE a.cod_ibge = $1 AND a.id = $2`, [ibge, id, epsg]);
      o.dentro = Object.assign({}, d.rows[0], { area_lotes_m2: Number(d.rows[0].area_lotes_m2) });
    }
    // logradouro: o cadastro guarda trechos; os de mesmo nome formam a via
    if (nome === 'logradouros' && o.nome) {
      const v = (await db.query(`SELECT count(*)::int AS trechos, sum(extensions.ST_Length(extensions.ST_Transform(x.geom, $3::int))) AS m FROM cad_logradouros x WHERE x.cod_ibge = $1 AND x.nome = $2`, [ibge, o.nome, epsg])).rows[0];
      o.via = { trechos: v.trechos, comprimento_m: Math.round(Number(v.m) * 100) / 100 };
    }
    // seção: lotes de frente (o contorno do lote acompanha a linha da seção por pelo menos 1 m, numa faixa de 1 m)
    if (nome === 'secoes') {
      const f = await db.query(
        `SELECT l.id, l.cod_lote, l.inscricao, x.testada FROM cad_secoes s, cad_lotes l,
                LATERAL (SELECT extensions.ST_Length(extensions.ST_Intersection(extensions.ST_Boundary(extensions.ST_Transform(l.geom, $3::int)),
                                extensions.ST_Buffer(extensions.ST_Transform(s.geom, $3::int), $4::float8, 'endcap=flat'))) AS testada) x
          WHERE s.cod_ibge = $1 AND s.id = $2 AND l.cod_ibge = $1 AND l.geom OPERATOR(extensions.&&) extensions.ST_Expand(s.geom, 0.0002) AND x.testada >= $5::float8
          ORDER BY x.testada DESC, l.id LIMIT 200`, [ibge, id, epsg, TOL_SECAO_M, TESTADA_MIN_M]);
      o.lotes_de_frente = f.rows.map(r => ({ id: Number(r.id), cod_lote: r.cod_lote, inscricao: r.inscricao, testada_m: Math.round(Number(r.testada) * 100) / 100 }));
    }
    res.set('Cache-Control', 'no-store').json(o);
  } catch (e) { cad._falha(res, e); }
});

router.get('/:ibge/lote/:id/divisoes', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = /^[1-9]\d{0,14}$/.test(String(req.params.id)) ? Number(req.params.id) : null;
  if (id == null) return res.status(400).json({ erro: 'lote inválido' });
  try {
    const temDiv = await cad._temTabela('cad_loteamentos'), temSec = await cad._temTabela('cad_secoes');
    if (!temDiv && !temSec) return res.json({ habilitado: false });
    const l = await db.query('SELECT 1 FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, id]);
    if (!l.rows[0]) return res.status(404).json({ erro: 'lote não encontrado' });
    const o = { habilitado: temDiv, secoes: null };
    if (temSec) {
      // seções de frente para o lote, com a testada do lote em cada uma (mesmo critério da ficha da seção)
      const epsg = await epsgDe(ibge, CAMADAS.secoes);
      if (epsg) {
        const r = await db.query(
          `SELECT s.id, s.codigo, s.logradouro, s.quadra, s.lado, s.valor_m2, x.testada FROM cad_lotes l, cad_secoes s,
                  LATERAL (SELECT extensions.ST_Length(extensions.ST_Intersection(extensions.ST_Boundary(extensions.ST_Transform(l.geom, $3::int)),
                                  extensions.ST_Buffer(extensions.ST_Transform(s.geom, $3::int), $4::float8, 'endcap=flat'))) AS testada) x
            WHERE l.cod_ibge = $1 AND l.id = $2 AND s.cod_ibge = $1 AND s.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0002) AND x.testada >= $5::float8
            ORDER BY x.testada DESC, s.id LIMIT 20`, [ibge, id, epsg, TOL_SECAO_M, TESTADA_MIN_M]);
        o.secoes = r.rows.map(x => ({ id: Number(x.id), codigo: x.codigo, logradouro: x.logradouro, quadra: x.quadra, lado: x.lado, valor_m2: x.valor_m2 == null ? null : Number(x.valor_m2), testada_m: Math.round(Number(x.testada) * 100) / 100 }));
      }
    }
    for (const k of temDiv ? DIVISOES : []) {
      const def = CAMADAS[k];
      // se houver mais de uma (sobreposição), fica a menor: é a mais específica
      const r = await db.query(
        `SELECT t.id, ${def.campos.map(c => 't.' + c).join(', ')} FROM ${def.tabela} t, (SELECT extensions.ST_PointOnSurface(geom) AS p FROM cad_lotes WHERE cod_ibge = $1 AND id = $2) l
          WHERE t.cod_ibge = $1 AND t.geom OPERATOR(extensions.&&) l.p AND extensions.ST_Contains(t.geom, l.p) ORDER BY extensions.ST_Area(t.geom), t.id LIMIT 1`, [ibge, id]);
      o[k] = r.rows[0] ? Object.assign({}, r.rows[0], { id: Number(r.rows[0].id) }) : null;
    }
    res.set('Cache-Control', 'no-store').json(o);
  } catch (e) { cad._falha(res, e); }
});

module.exports = router;
module.exports._busca = busca;

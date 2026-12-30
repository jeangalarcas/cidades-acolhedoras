/**
 * SGA — Unidades por pavimento e cena 3D do cadastro (F058: Planalto nº 10) · regras em server/unidades3d.js · tabelas da migração
 * 2026-12-21_unidades_3d.sql (sem ela, as rotas respondem 503). Montado em /api/cadastro, antes das rotas gerais do cadastro.
 *
 *   GET    /:ibge/3d/config                     pesquisa · altura do pavimento, tipos de unidade, cores e o que o usuário pode
 *   PUT    /:ibge/3d/config                     configuração · { altura_pavimento_m }
 *   GET    /:ibge/3d/cena?bbox=o,s,l,n          pesquisa · edificações da área com a altura (pavimentos × altura do pavimento) e as
 *                                               unidades por pavimento (contorno próprio, ou a projeção da edificação no pavimento)
 *   GET    /:ibge/edificacao/:id/unidades       pesquisa · unidades da edificação, por pavimento
 *   POST   /:ibge/edificacao/:id/unidades       edição de edificações · { pavimento, identificacao, tipo, inscricao, area_privativa_m2,
 *                                               observacao, geometria (GeoJSON, opcional, dentro da projeção da edificação) }
 *   POST   /:ibge/edificacao/:id/unidades/gerar edição de edificações · { pav_de, pav_ate, por_pavimento, modelo, tipo } (as que já existem ficam)
 *   PUT    /:ibge/unidade/:id                   edição de edificações · corrige qualquer campo (geometria: null tira o contorno próprio)
 *   DELETE /:ibge/unidade/:id                   edição de edificações · { motivo } — exclusão lógica
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const PERM = require('../permissoes');
const U = require('../unidades3d');

const { erroHttp } = U;
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const MAX_GRAU = 0.025, MAX_EDIF = 4000, MAX_UNID = 30000;
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}));
  if (e && e.code === '42P01' && /"(cad_unidades|cad_3d_config|cad_edificacoes)"/.test(e.message || '')) return res.status(503).json({ erro: 'as unidades por pavimento e o 3D ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '23505' && /cad_unidades_unica/.test((e.constraint || '') + (e.message || ''))) return res.status(409).json({ erro: 'já existe uma unidade com essa identificação nesse pavimento da edificação' });
  console.error('[unidades3d]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar as unidades e o 3D' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};

async function altura(ibge) {
  const r = (await db.query(`SELECT altura_pavimento_m::float8 AS h, atualizado_por_email, atualizado_em FROM cad_3d_config WHERE cod_ibge = $1`, [ibge])).rows[0];
  return r ? { h: Number(r.h), padrao: false, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em } : { h: U.ALTURA_PADRAO, padrao: true };
}
/** a edificação do município: { id, pavimentos (número; vazio = 1) } */
async function edificacaoDe(ibge, id) {
  const r = (await db.query(`SELECT id, pavimentos FROM cad_edificacoes WHERE cod_ibge = $1 AND id = $2`, [ibge, id])).rows[0];
  if (!r) throw erroHttp(404, 'edificação não encontrada');
  return { id: Number(r.id), pavimentos: /^[1-9][0-9]?$/.test(String(r.pavimentos || '')) ? Number(r.pavimentos) : 1, pavimentos_informado: r.pavimentos != null };
}
function limitePavimento(ed, pav) {
  if (pav > ed.pavimentos) throw erroHttp(400, 'a edificação tem ' + ed.pavimentos + ' pavimento(s)' + (ed.pavimentos_informado ? '' : ' (o número de pavimentos não foi informado: vale 1)') +
    ': corrija o número de pavimentos dela antes de pôr unidade no ' + U.nomePavimento(pav));
}
/** confere o contorno: polígono válido e dentro da projeção da edificação (com tolerância de 0,5 m) */
async function conferirContorno(ibge, edId, texto) {
  const r = (await db.query(
    `WITH u AS (SELECT extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($3), 4674) AS g)
     SELECT extensions.ST_IsValid(u.g) AS valido, extensions.ST_IsValidReason(u.g) AS motivo,
            extensions.ST_Covers(extensions.ST_Buffer(e.geom::extensions.geography, $4::float8)::extensions.geometry, u.g) AS dentro,
            extensions.ST_Area(u.g::extensions.geography) AS area
       FROM cad_edificacoes e, u WHERE e.cod_ibge = $1 AND e.id = $2`, [ibge, edId, texto, U.TOLERANCIA_M])).rows[0];
  if (!r) throw erroHttp(404, 'edificação não encontrada');
  if (!r.valido) throw erroHttp(400, /self-intersection/i.test(r.motivo || '') ? 'contorno inválido: as linhas do contorno se cruzam' : 'contorno inválido (' + String(r.motivo || '').replace(/\[.*\]/, '').trim() + ')');
  if (!r.dentro) throw erroHttp(400, 'o contorno da unidade sai da projeção da edificação (tolerância de ' + String(U.TOLERANCIA_M).replace('.', ',') + ' m)');
  if (!(Number(r.area) > 0.05)) throw erroHttp(400, 'o contorno da unidade tem área quase nula');
}

/** área no plano UTM do fuso do contorno (SIRGAS 2000 / UTM sul, fusos 18 a 25), como a área de projeção da ficha da edificação */
const AREA_UTM = g => `CASE WHEN extensions.ST_Y(extensions.ST_PointOnSurface(${g})) < 0 AND floor((extensions.ST_X(extensions.ST_PointOnSurface(${g})) + 180) / 6) + 1 BETWEEN 18 AND 25
  THEN extensions.ST_Area(extensions.ST_Transform(${g}, (31960 + floor((extensions.ST_X(extensions.ST_PointOnSurface(${g})) + 180) / 6) + 1)::int))
  ELSE extensions.ST_Area(${g}::extensions.geography) END`;
const COLS = `u.id, u.edificacao_id, u.pavimento, u.identificacao, u.tipo, u.inscricao, u.area_privativa_m2::float8 AS area_privativa_m2, u.observacao,
              (u.geom IS NOT NULL) AS propria, ${AREA_UTM('u.geom')} AS area_contorno_m2, extensions.ST_AsGeoJSON(u.geom, 9)::json AS geometria,
              u.criado_por_email, u.criado_em, u.atualizado_por_email, u.atualizado_em`;
const saida = r => ({ id: Number(r.id), edificacao_id: Number(r.edificacao_id), pavimento: Number(r.pavimento), pavimento_nome: U.nomePavimento(Number(r.pavimento)),
  identificacao: r.identificacao, tipo: r.tipo, inscricao: r.inscricao, area_privativa_m2: r.area_privativa_m2 == null ? null : Number(r.area_privativa_m2),
  observacao: r.observacao, propria: !!r.propria, area_contorno_m2: r.area_contorno_m2 == null ? null : Math.round(Number(r.area_contorno_m2) * 100) / 100,
  geometria: r.geometria || null, criado_por_email: r.criado_por_email, criado_em: r.criado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });

/* ── configuração ──────────────────────────────────────────────────────── */
router.get('/:ibge/3d/config', PERM.exigirPermissao('pesquisa'), rota(async (req, res, ibge) => {
  const a = await PERM.acessoDe(req.usuario, ibge), h = await altura(ibge);
  res.set('Cache-Control', 'no-store').json({ altura_pavimento_m: h.h, padrao: h.padrao, atualizado_por_email: h.atualizado_por_email || null, atualizado_em: h.atualizado_em || null,
    altura_min: U.ALTURA_MIN, altura_max: U.ALTURA_MAX, pav_min: U.PAV_MIN, pav_max: U.PAV_MAX, max_gerar: U.MAX_GERAR, tolerancia_m: U.TOLERANCIA_M,
    tipos: U.TIPOS, grupos: U.GRUPOS, pode_editar: a.recursos.includes('edicao:edificacoes'), pode_configurar: a.recursos.includes('configuracao') });
}));
router.put('/:ibge/3d/config', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const h = U.conferirAltura((req.body || {}).altura_pavimento_m);
  await db.query(`INSERT INTO cad_3d_config (cod_ibge, altura_pavimento_m, atualizado_por_email, atualizado_em) VALUES ($1, $2, $3, now())
                  ON CONFLICT (cod_ibge) DO UPDATE SET altura_pavimento_m = excluded.altura_pavimento_m, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [ibge, h, quem(req)]);
  res.json({ ok: true, altura_pavimento_m: h });
}));

/* ── cena 3D ───────────────────────────────────────────────────────────── */
router.get('/:ibge/3d/cena', PERM.exigirPermissao('pesquisa'), rota(async (req, res, ibge) => {
  const b = String(req.query.bbox || '').split(',').map(Number);
  if (b.length !== 4 || b.some(x => !Number.isFinite(x)) || b[0] >= b[2] || b[1] >= b[3] || Math.abs(b[0]) > 180 || Math.abs(b[2]) > 180 || Math.abs(b[1]) > 90 || Math.abs(b[3]) > 90)
    throw erroHttp(400, 'área inválida (oeste, sul, leste, norte)');
  if (b[2] - b[0] > MAX_GRAU || b[3] - b[1] > MAX_GRAU) throw erroHttp(400, 'aproxime o mapa para ver as edificações em 3D');
  const { h } = await altura(ibge);
  const ed = (await db.query(
    `SELECT e.id, e.inscricao, e.unidade, e.pavimentos, e.situacao, extensions.ST_AsGeoJSON(e.geom, 9)::json AS g
       FROM cad_edificacoes e WHERE e.cod_ibge = $1 AND e.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674)
      ORDER BY e.id LIMIT ${MAX_EDIF + 1}`, [ibge, ...b])).rows;
  const excessoEd = ed.length > MAX_EDIF; ed.length = Math.min(ed.length, MAX_EDIF);
  const ids = ed.map(r => Number(r.id));
  const un = ids.length ? (await db.query(
    `SELECT u.id, u.edificacao_id, u.pavimento, u.identificacao, u.tipo, u.inscricao, u.area_privativa_m2::float8 AS area, extensions.ST_AsGeoJSON(u.geom, 9)::json AS g
       FROM cad_unidades u WHERE u.cod_ibge = $1 AND u.excluido_em IS NULL AND u.edificacao_id = ANY($2::bigint[])
      ORDER BY u.edificacao_id, u.pavimento, u.identificacao, u.id LIMIT ${MAX_UNID + 1}`, [ibge, ids])).rows : [];
  const excessoUn = un.length > MAX_UNID; un.length = Math.min(un.length, MAX_UNID);
  const porEd = new Map(); un.forEach(u => { const k = Number(u.edificacao_id); if (!porEd.has(k)) porEd.set(k, []); porEd.get(k).push(u); });
  // o resto de cada pavimento que tem unidade com contorno próprio: a projeção menos esses contornos (sem lascas de menos de 0,5 m²)
  const restos = new Map();
  if (un.some(u => u.g)) (await db.query(
    `SELECT r.edificacao_id, r.pavimento, CASE WHEN r.g IS NULL OR extensions.ST_IsEmpty(r.g) OR ${AREA_UTM('r.g')} < 0.5 THEN NULL ELSE extensions.ST_AsGeoJSON(r.g, 9)::json END AS g
       FROM (SELECT u.edificacao_id, u.pavimento, extensions.ST_Multi(extensions.ST_CollectionExtract(extensions.ST_MakeValid(
                    extensions.ST_Difference(e.geom, extensions.ST_Union(u.geom))), 3)) AS g
               FROM cad_unidades u JOIN cad_edificacoes e ON e.id = u.edificacao_id AND e.cod_ibge = u.cod_ibge
              WHERE u.cod_ibge = $1 AND u.excluido_em IS NULL AND u.geom IS NOT NULL AND u.edificacao_id = ANY($2::bigint[])
              GROUP BY u.edificacao_id, u.pavimento, e.geom) r`, [ibge, ids])).rows.forEach(r => restos.set(Number(r.edificacao_id) + '|' + Number(r.pavimento), r.g));
  const edificacoes = [], unidades = [];
  for (const e of ed) {
    const id = Number(e.id), lista = porEd.get(id) || [];
    const maior = lista.length ? Math.max(...lista.map(u => Number(u.pavimento))) : null;
    const pav = U.pavimentosDe(e.pavimentos, maior);
    edificacoes.push({ type: 'Feature', id, geometry: e.g, properties: { id, inscricao: e.inscricao, unidade: e.unidade, situacao: e.situacao, pavimentos: pav,
      pavimentos_cadastro: e.pavimentos, altura_m: Math.round(pav * h * 100) / 100, n_unidades: lista.length, subsolos: lista.filter(u => Number(u.pavimento) < 0).length } });
    // pavimento a pavimento, sem sobreposição (ver U.planoDaEdificacao): contornos próprios, o resto do pavimento e os pavimentos sem unidade
    const dado = u => ({ id: Number(u.id), identificacao: u.identificacao, tipo: u.tipo, inscricao: u.inscricao, area_privativa_m2: u.area == null ? null : Number(u.area) });
    for (const t of U.planoDaEdificacao(pav, h, lista.map(u => Object.assign({}, u, { propria: !!u.g })))) {
      const geo = t.tipo === 'propria' ? t.unidades[0].g : t.resto ? restos.get(id + '|' + t.de) : e.g;
      if (!geo) continue;                        // os contornos próprios ocupam o pavimento todo
      const grupos = new Set(t.unidades.map(u => U.grupoDe(u.tipo)));
      unidades.push({ type: 'Feature', geometry: geo, properties: {
        chave: t.tipo === 'propria' ? 'u' + t.unidades[0].id : 'e' + id + (t.tipo === 'vazio' ? 'v' : 'p') + t.de, edificacao_id: id, pavimento: t.de, pavimento_ate: t.ate,
        propria: t.tipo === 'propria', base_m: t.base, topo_m: t.topo, grupo: t.tipo === 'vazio' ? 'vazio' : grupos.size === 1 ? [...grupos][0] : 'misto', unidades: t.unidades.map(dado) } });
    }
  }
  res.set('Cache-Control', 'no-store').json({ altura_pavimento_m: h, edificacoes: { type: 'FeatureCollection', features: edificacoes },
    unidades: { type: 'FeatureCollection', features: unidades }, excesso: excessoEd || excessoUn });
}));

/* ── unidades de uma edificação ────────────────────────────────────────── */
router.get('/:ibge/edificacao/:id/unidades', PERM.exigirPermissao('pesquisa'), rota(async (req, res, ibge, id) => {
  const ed = await edificacaoDe(ibge, id);
  const { rows } = await db.query(`SELECT ${COLS} FROM cad_unidades u WHERE u.cod_ibge = $1 AND u.edificacao_id = $2 AND u.excluido_em IS NULL
                                    ORDER BY u.pavimento DESC, u.identificacao, u.id`, [ibge, id]);
  res.set('Cache-Control', 'no-store').json({ edificacao: ed, itens: rows.map(saida) });
}));

router.post('/:ibge/edificacao/:id/unidades', PERM.exigirPermissao('edicao:edificacoes'), rota(async (req, res, ibge, id) => {
  const ed = await edificacaoDe(ibge, id), b = req.body || {};
  const o = U.conferirUnidade(b);
  limitePavimento(ed, o.pavimento);
  const geo = U.conferirGeometria(b.geometria);
  if (geo) await conferirContorno(ibge, id, geo);
  const { rows } = await db.query(
    `INSERT INTO cad_unidades AS u (cod_ibge, edificacao_id, pavimento, identificacao, tipo, inscricao, area_privativa_m2, observacao, geom, criado_por_email)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::text IS NULL THEN NULL ELSE extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($9::text), 4674)) END, $10)
     RETURNING ${COLS}`, [ibge, id, o.pavimento, o.identificacao, o.tipo, o.inscricao, o.area_privativa_m2, o.observacao, geo, quem(req)]);
  res.status(201).json({ ok: true, unidade: saida(rows[0]) });
}));

router.post('/:ibge/edificacao/:id/unidades/gerar', PERM.exigirPermissao('edicao:edificacoes'), rota(async (req, res, ibge, id) => {
  const ed = await edificacaoDe(ibge, id);
  const lista = U.gerar(req.body, ed.pavimentos);
  const { rows } = await db.query(
    `INSERT INTO cad_unidades (cod_ibge, edificacao_id, pavimento, identificacao, tipo, criado_por_email)
     SELECT $1, $2, x.p, x.i, x.t, $3 FROM unnest($4::smallint[], $5::text[], $6::text[]) AS x(p, i, t)
     ON CONFLICT (edificacao_id, pavimento, lower(identificacao)) WHERE excluido_em IS NULL DO NOTHING
     RETURNING id`, [ibge, id, quem(req), lista.map(u => u.pavimento), lista.map(u => u.identificacao), lista.map(u => u.tipo)]);
  res.status(201).json({ ok: true, criadas: rows.length, ja_existiam: lista.length - rows.length });
}));

router.put('/:ibge/unidade/:id', PERM.exigirPermissao('edicao:edificacoes'), rota(async (req, res, ibge, id) => {
  const b = req.body || {};
  const atual = (await db.query(`SELECT ${COLS} FROM cad_unidades u WHERE u.cod_ibge = $1 AND u.id = $2 AND u.excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!atual) throw erroHttp(404, 'unidade não encontrada');
  const ed = await edificacaoDe(ibge, Number(atual.edificacao_id));
  const o = U.conferirUnidade(b, true);
  if ('pavimento' in o) limitePavimento(ed, o.pavimento);
  const sets = [], p = [ibge, id];
  for (const k of Object.keys(o)) { p.push(o[k]); sets.push(k + ' = $' + p.length); }
  if ('geometria' in b) {
    const geo = U.conferirGeometria(b.geometria);
    if (geo) { await conferirContorno(ibge, ed.id, geo); p.push(geo); sets.push(`geom = extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($${p.length}::text), 4674))`); }
    else sets.push('geom = NULL');
  }
  if (!sets.length) return res.json({ ok: true, nada: true, unidade: saida(atual) });
  p.push(quem(req));
  const { rows } = await db.query(`UPDATE cad_unidades u SET ${sets.join(', ')}, atualizado_por_email = $${p.length}, atualizado_em = now()
                                    WHERE u.cod_ibge = $1 AND u.id = $2 AND u.excluido_em IS NULL RETURNING ${COLS}`, p);
  if (!rows[0]) throw erroHttp(404, 'unidade não encontrada');
  res.json({ ok: true, unidade: saida(rows[0]) });
}));

router.delete('/:ibge/unidade/:id', PERM.exigirPermissao('edicao:edificacoes'), rota(async (req, res, ibge, id) => {
  const motivo = String((req.body && req.body.motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da exclusão (pelo menos 5 caracteres)');
  if ((await db.query(`SELECT to_regclass('public.cad_edificacao_pessoas') IS NOT NULL AS t`)).rows[0].t) {
    const n = (await db.query(`SELECT count(*)::int AS n FROM cad_edificacao_pessoas WHERE cod_ibge = $1 AND unidade_id = $2 AND encerrado_em IS NULL`, [ibge, id])).rows[0].n;
    if (n) throw erroHttp(409, 'a unidade tem ' + n + (n === 1 ? ' pessoa ligada' : ' pessoas ligadas') + ': retire os vínculos na ficha da edificação antes de excluir');
  }
  const r = await db.query(`UPDATE cad_unidades SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4
                             WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), motivo]);
  if (!r.rows[0]) throw erroHttp(404, 'unidade não encontrada');
  res.json({ ok: true });
}));

module.exports = router;

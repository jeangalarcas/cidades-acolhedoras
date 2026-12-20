/**
 * SGA — Planta de Valores, etapa 4: avaliação de imóvel pelas amostras de mercado (server/routes/pgvAvaliacao.js)
 *
 *   POST   /:ibge/avaliar                  calcula sem gravar (qualquer usuário logado)
 *   GET    /:ibge/avaliacoes               avaliações gravadas · GET /:ibge/avaliacao/:id (com as versões)
 *   GET    /:ibge/avaliacao/:id/versao/:v  uma versão gravada, como ficou
 *   POST   /:ibge/avaliacoes               grava uma avaliação nova (versão 1)          — só administrador
 *   PUT    /:ibge/avaliacao/:id            grava a avaliação alterada como nova versão  — só administrador
 *   DELETE /:ibge/avaliacao/:id            exclusão lógica, com motivo                  — só administrador
 *   GET    /:ibge/avaliacao/:id/versao/:v/laudo   dados do laudo completo e da ficha resumida de uma versão (etapa 5)
 *   GET    /:ibge/outorga · PUT /:ibge/outorga    fórmula da outorga onerosa (a gravação é só do administrador)
 *
 * Corpo do cálculo: { ponto: { lon, lat }, avaliando: { tipo, area_m2, caracteristicas, observacao },
 *   perimetro: { tipo: "raio", raio_m } | { tipo: "poligono", coordenadas: [[lon, lat], …] },
 *   filtros?: (os da lista de amostras; situacoes = as que entram no cálculo, só validadas se não vier),
 *   homogeneizacao?: (as do cálculo da planta, inclusive { por_tipo: true, id? }), paradigma_avaliando? (padrão: sim),
 *   limite?: { criterio: "desvios" | "percentual", k }, descartar?: [id] }.
 * Entram as amostras dentro do perímetro; as de situação fora do cálculo aparecem na lista, com as pendências.
 * Regras do cálculo: server/avaliacao.js. Nada de critério de norma técnica: o limite é informado por quem avalia.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const cad = require('./cadastro');
const pgv = require('./pgv');
const parametros = require('./pgvParametros');
const A = require('../avaliacao');
const T = require('../tipologias');
const PT = require('../potencial');

const MAX_AMOSTRAS = 2000, MAX_AREA_M2 = 500e6, SITUACOES = ['pendente', 'validada', 'reprovada'];
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email) || null;
const r2 = v => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.posicao ? { posicao: e.posicao } : {}));
  if (e && e.code === '42P01' && /"pgv_avaliac/.test(e.message || '')) return res.status(503).json({ erro: 'a avaliação de imóveis ainda não foi habilitada neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"pgv_/.test(e.message || '')) return res.status(503).json({ erro: 'a planta de valores ainda não foi habilitada neste ambiente', habilitado: false });
  if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(400).json({ erro: 'perímetro inválido: desenhe o polígono de novo' });
  console.error('[pgv avaliação]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a avaliação' });
}
function pontoDe(c) {
  const p = c && c.ponto, lon = Number(p && p.lon), lat = Number(p && p.lat);
  if (!(lon >= -75 && lon <= -28 && lat >= -35 && lat <= 6)) throw erroHttp(400, 'escolha o imóvel avaliado no mapa');
  return [lon, lat];
}
function idsDe(v) { return Array.isArray(v) ? [...new Set(v.map(idDe).filter(x => x != null))].slice(0, MAX_AMOSTRAS) : []; }

/* ── cálculo ──────────────────────────────────────────────────────────── */
async function avaliarDe(ibge, c) {
  c = c || {};
  const [lon, lat] = pontoDe(c), avaliando = A.conferirAvaliando(c.avaliando), per = A.conferirPerimetro(c.perimetro);
  const limite = A.conferirLimite(c.limite), descartar = idsDe(c.descartar), usarAvaliando = c.paradigma_avaliando !== false;
  const f = Object.assign({}, c.filtros || {});
  const situacoes = (Array.isArray(f.situacoes) ? f.situacoes : []).filter(x => SITUACOES.includes(x)), noCalculo = situacoes.length ? situacoes : ['validada'];
  delete f.situacoes; delete f.situacao; delete f.so_no_setor;
  const u = await cad._epsgDoMunicipio(ibge); if (!u) throw erroHttp(422, 'município sem quadras no cadastro ou fora dos fusos UTM atendidos');
  const pt = `extensions.ST_SetSRID(extensions.ST_MakePoint($1::float8, $2::float8), 4674)`;

  // perímetro: raio em volta do imóvel (no plano UTM) ou o polígono desenhado
  const geoSql = per.tipo === 'raio'
    ? `extensions.ST_Multi(extensions.ST_Transform(extensions.ST_Buffer(extensions.ST_Transform(${pt}, $3::int), $4::float8, 32), 4674))`
    : `extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($4::text), 4674))`;
  const gp = await db.query(`SELECT extensions.ST_IsValid(g) AS valido, extensions.ST_Area(extensions.ST_Transform(g, $3::int)) AS area, extensions.ST_AsGeoJSON(g, 7)::json AS geojson,
                                    extensions.ST_AsEWKT(g) AS ewkt, extensions.ST_Contains(g, ${pt}) AS dentro FROM (SELECT ${geoSql} AS g) x`,
    [lon, lat, u.epsg, per.tipo === 'raio' ? per.raio_m : JSON.stringify({ type: 'Polygon', coordinates: [per.coordenadas] })]);
  const g = gp.rows[0];
  if (!g.valido) throw erroHttp(400, 'o polígono do perímetro se cruza: desenhe de novo');
  if (!(Number(g.area) > 0)) throw erroHttp(400, 'o perímetro não tem área');
  if (Number(g.area) > MAX_AREA_M2) throw erroHttp(400, 'perímetro grande demais (até 500 km²)');

  // imóvel avaliado: o menor lote que contém o ponto
  const lr = await db.query(`SELECT l.id, l.cod_lote, l.inscricao, extensions.ST_Area(extensions.ST_Transform(l.geom, $3::int)) AS area FROM cad_lotes l
                              WHERE l.cod_ibge = $4 AND extensions.ST_Contains(l.geom, ${pt}) ORDER BY extensions.ST_Area(l.geom), l.id LIMIT 1`, [lon, lat, u.epsg, ibge]);
  const lote = lr.rows[0] ? { id: Number(lr.rows[0].id), cod_lote: lr.rows[0].cod_lote, inscricao: lr.rows[0].inscricao, area_m2: r2(Number(lr.rows[0].area)) } : null;

  // tipologias: confere os campos do avaliando e de cada amostra (o que falta vira pendência, não erro)
  const tips = await parametros.tipologiasDe(ibge), problemas = (tipo, car) => { try { T.conferirCaracteristicas(T.tipologiaDoTipo(tips, tipo), car); return null; } catch (e) { if (e && e.status === 400) return e.message; throw e; } };
  const avProb = problemas(avaliando.tipo, avaliando.caracteristicas);

  // amostras dentro do perímetro (os filtros da lista, menos a situação, que decide só quem entra no cálculo)
  const params = [ibge, g.ewkt, u.epsg, lon, lat], w = ['a.cod_ibge = $1', 'a.excluida_em IS NULL', 'extensions.ST_Intersects(a.geom, extensions.ST_GeomFromEWKT($2))'].concat(pgv._filtroAmostras(f, params));
  const am = await db.query(
    `SELECT a.id, a.tipo, a.valor, a.area_m2, a.valor_unitario, to_char(a.data, 'YYYY-MM-DD') AS data, a.fonte, a.situacao, a.caracteristicas, a.observacao,
            extensions.ST_X(a.geom) AS lon, extensions.ST_Y(a.geom) AS lat,
            extensions.ST_Distance(extensions.ST_Transform(a.geom, $3::int), extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint($4::float8, $5::float8), 4674), $3::int)) AS dist
       FROM pgv_amostras a WHERE ${w.join(' AND ')} ORDER BY dist, a.id LIMIT ${MAX_AMOSTRAS + 1}`, params);
  const base = am.rows.slice(0, MAX_AMOSTRAS).map(r => ({ id: Number(r.id), tipo: r.tipo, valor: Number(r.valor), area_m2: Number(r.area_m2), valor_unitario: Number(r.valor_unitario), data: r.data,
    fonte: r.fonte, situacao: r.situacao, caracteristicas: r.caracteristicas || {}, observacao: r.observacao, lon: Number(r.lon), lat: Number(r.lat), dist_m: Math.round(Number(r.dist) * 10) / 10 }));

  // homogeneização: o imóvel avaliado é o lote paradigma (seus valores ficam por cima do paradigma de cada fórmula)
  const extra = usarAvaliando ? Object.assign({}, avaliando.caracteristicas, { area: avaliando.area_m2 }) : null;
  const homz = await parametros.homogeneizadorDe(ibge, c.homogeneizacao, { paradigma: extra });
  const hres = homz ? homz.aplicar(base) : null;
  const calc = A.calcular({
    amostras: base.map(a => { const h = hres ? hres.get(a.id) : null; return Object.assign({}, a, { vh: h && h.vh != null ? h.vh : null, erro_homogeneizacao: h && h.erro ? h.erro : null,
      homogeneizacao_nome: h ? h.hom_nome : null, problemas_tipologia: problemas(a.tipo, a.caracteristicas), no_calculo: noCalculo.includes(a.situacao) }); }),
    descartar, limite, area_m2: avaliando.area_m2, homogeneizada: !!homz });
  const est = calc.estatistica;
  const avisos = [];
  if (!g.dentro) avisos.push('o imóvel avaliado está fora do perímetro de interesse');
  if (!lote) avisos.push('não há lote do cadastro no ponto escolhido');
  if (!base.length) avisos.push('nenhuma amostra dentro do perímetro com estes filtros');
  else if (calc.usadas < 3) avisos.push('só ' + calc.usadas + ' amostra(s) no cálculo');
  if (am.rows.length > MAX_AMOSTRAS) avisos.push('mais de ' + MAX_AMOSTRAS + ' amostras no perímetro: só as ' + MAX_AMOSTRAS + ' mais próximas entraram');
  const hd = homz ? homz.descricao : null;
  return {
    gravado: false, ponto: { lon, lat }, lote, avaliando, avaliando_pendencias: avProb ? [avProb.replace(/^a amostra do tipo/, 'o imóvel avaliado, do tipo')] : [],
    perimetro: Object.assign({}, per, { area_m2: r2(Number(g.area)), geometry: g.geojson, avaliando_dentro: !!g.dentro }),
    filtros: Object.assign({}, f, { situacoes: noCalculo }), paradigma_avaliando: usarAvaliando, limite: calc.limite, descartadas: descartar,
    homogeneizacao: hd ? Object.assign({}, hd, { homogeneizadas: calc.itens.filter(i => i.vh != null).length, com_erro: calc.itens.filter(i => i.no_calculo && i.erro_homogeneizacao).length }) : null,
    estatistica: est ? { n: est.n, media: r2(est.media), desvio: r2(est.desvio), cv: est.cv == null ? null : Math.round(est.cv * 1e4) / 1e4, minimo: r2(est.minimo), maximo: r2(est.maximo), li: r2(est.li), ls: r2(est.ls) } : null,
    valor_unitario: calc.valor_unitario, valor_total: calc.valor_total, tendencia: calc.tendencia, usadas: calc.usadas, espurias: calc.espurias,
    amostras: calc.itens, pendencias: calc.pendencias, total_pendencias: calc.pendencias.reduce((s, p) => s + p.pendencias.length, 0) + (avProb ? 1 : 0), avisos,
  };
}
router.post('/:ibge/avaliar', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.set('Cache-Control', 'no-store').json(await avaliarDe(ibge, req.body || {})); } catch (e) { falha(res, e); }
});

/* ── avaliações gravadas ──────────────────────────────────────────────── */
/** o que se guarda: a entrada (para refazer o cálculo) e o resumo do resultado */
function paraGravar(c, r) {
  const dados = { avaliando: r.avaliando, perimetro: r.perimetro.tipo === 'raio' ? { tipo: 'raio', raio_m: r.perimetro.raio_m } : { tipo: 'poligono', coordenadas: r.perimetro.coordenadas },
                  filtros: r.filtros, homogeneizacao: c.homogeneizacao || null, paradigma_avaliando: r.paradigma_avaliando, limite: r.limite, descartar: r.descartadas, observacao: (c.observacao == null ? null : String(c.observacao).trim().slice(0, 1000)) || null };
  const resultado = { estatistica: r.estatistica, valor_unitario: r.valor_unitario, valor_total: r.valor_total, tendencia: r.tendencia, usadas: r.usadas, espurias: r.espurias,
    total_pendencias: r.total_pendencias, avisos: r.avisos, lote: r.lote, perimetro_area_m2: r.perimetro.area_m2, homogeneizacao: r.homogeneizacao,
    amostras: r.amostras.map(a => ({ id: a.id, tipo: a.tipo, situacao: a.situacao, valor_unitario: a.valor_unitario, valor_calculo: a.valor_calculo, dist_m: a.dist_m, usada: a.usada, espuria: a.espuria, descartada: a.descartada, pendencias: a.pendencias.map(p => p.texto),
      // etapa 5: o laudo mostra a amostra como estava na gravação
      data: a.data, fonte: a.fonte, valor: a.valor, area_m2: a.area_m2, caracteristicas: a.caracteristicas, observacao: a.observacao, lon: a.lon, lat: a.lat, vh: a.vh, erro_homogeneizacao: a.erro_homogeneizacao, homogeneizacao_nome: a.homogeneizacao_nome })) };
  return { dados, resultado };
}
const titulo = c => { const t = String((c && c.titulo) || '').trim().slice(0, 120); if (!t) throw erroHttp(400, 'informe o título da avaliação'); return t; };
const COLS_AV = `a.id, a.titulo, a.lote_id, a.versao, a.dados, a.resultado, extensions.ST_X(a.ponto) AS lon, extensions.ST_Y(a.ponto) AS lat, extensions.ST_AsGeoJSON(a.perimetro, 7)::json AS perimetro,
                 a.criado_por_email, a.criado_em, a.atualizado_por_email, a.atualizado_em`;
const avSaida = r => ({ id: Number(r.id), titulo: r.titulo, lote_id: r.lote_id == null ? null : Number(r.lote_id), versao: Number(r.versao), dados: r.dados, resultado: r.resultado,
  ponto: { lon: Number(r.lon), lat: Number(r.lat) }, perimetro: r.perimetro, criado_por_email: r.criado_por_email, criado_em: r.criado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });

router.get('/:ibge/avaliacoes', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const { rows } = await db.query(`SELECT a.id, a.titulo, a.lote_id, a.versao, a.dados->'avaliando' AS avaliando, a.resultado->'valor_unitario' AS valor_unitario, a.resultado->'valor_total' AS valor_total,
                                            a.resultado->'total_pendencias' AS pendencias, l.cod_lote, a.atualizado_por_email, a.atualizado_em
                                       FROM pgv_avaliacoes a LEFT JOIN cad_lotes l ON l.id = a.lote_id WHERE a.cod_ibge = $1 AND a.excluido_em IS NULL ORDER BY a.atualizado_em DESC, a.id DESC LIMIT 500`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => ({ id: Number(r.id), titulo: r.titulo, lote_id: r.lote_id == null ? null : Number(r.lote_id), cod_lote: r.cod_lote, versao: Number(r.versao),
      tipo: r.avaliando && r.avaliando.tipo, area_m2: r.avaliando && r.avaliando.area_m2, valor_unitario: r.valor_unitario, valor_total: r.valor_total, pendencias: r.pendencias, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em })) });
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/avaliacao/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'avaliação inválida' });
  try {
    const { rows } = await db.query(`SELECT ${COLS_AV} FROM pgv_avaliacoes a WHERE a.cod_ibge = $1 AND a.id = $2 AND a.excluido_em IS NULL`, [ibge, id]);
    if (!rows[0]) return res.status(404).json({ erro: 'avaliação não encontrada' });
    const v = await db.query(`SELECT versao, titulo, resultado->'valor_unitario' AS valor_unitario, resultado->'valor_total' AS valor_total, criado_por_email, criado_em FROM pgv_avaliacao_versoes WHERE avaliacao_id = $1 ORDER BY versao DESC`, [id]);
    res.set('Cache-Control', 'no-store').json(Object.assign(avSaida(rows[0]), { versoes: v.rows.map(x => ({ versao: Number(x.versao), titulo: x.titulo, valor_unitario: x.valor_unitario, valor_total: x.valor_total, criado_por_email: x.criado_por_email, criado_em: x.criado_em })) }));
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/avaliacao/:id/versao/:v', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id), ve = idDe(req.params.v); if (id == null || ve == null) return res.status(400).json({ erro: 'versão inválida' });
  try {
    const { rows } = await db.query(`SELECT v.avaliacao_id AS id, v.titulo, v.lote_id, v.versao, v.dados, v.resultado, extensions.ST_X(v.ponto) AS lon, extensions.ST_Y(v.ponto) AS lat,
                                            extensions.ST_AsGeoJSON(v.perimetro, 7)::json AS perimetro, v.criado_por_email, v.criado_em, v.criado_por_email AS atualizado_por_email, v.criado_em AS atualizado_em
                                       FROM pgv_avaliacao_versoes v JOIN pgv_avaliacoes a ON a.id = v.avaliacao_id AND a.excluido_em IS NULL WHERE v.cod_ibge = $1 AND v.avaliacao_id = $2 AND v.versao = $3`, [ibge, id, ve]);
    if (!rows[0]) return res.status(404).json({ erro: 'versão não encontrada' });
    res.set('Cache-Control', 'no-store').json(avSaida(rows[0]));
  } catch (e) { falha(res, e); }
});
/** grava a versão nova (na transação q) a partir do cálculo refeito pelo servidor */
async function gravarVersao(q, ibge, id, versao, t, r, g, email) {
  await q(`INSERT INTO pgv_avaliacao_versoes (avaliacao_id, cod_ibge, versao, titulo, lote_id, dados, resultado, ponto, perimetro, criado_por_email)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, extensions.ST_SetSRID(extensions.ST_MakePoint($8::float8, $9::float8), 4674),
                   extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($10::text), 4674)), $11)`,
    [id, ibge, versao, t, r.lote ? r.lote.id : null, JSON.stringify(g.dados), JSON.stringify(g.resultado), r.ponto.lon, r.ponto.lat, JSON.stringify(r.perimetro.geometry), email]);
}
router.post('/:ibge/avaliacoes', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const c = req.body || {}, t = titulo(c), r = await avaliarDe(ibge, c), g = paraGravar(c, r), email = quem(req);   // o que se grava é o que o servidor calcula
    const id = await cad._h.transacao(async q => {
      const { rows } = await q(`INSERT INTO pgv_avaliacoes (cod_ibge, titulo, lote_id, versao, dados, resultado, ponto, perimetro, criado_por_email, atualizado_por_email)
                                VALUES ($1, $2, $3, 1, $4::jsonb, $5::jsonb, extensions.ST_SetSRID(extensions.ST_MakePoint($6::float8, $7::float8), 4674),
                                        extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($8::text), 4674)), $9, $9) RETURNING id`,
        [ibge, t, r.lote ? r.lote.id : null, JSON.stringify(g.dados), JSON.stringify(g.resultado), r.ponto.lon, r.ponto.lat, JSON.stringify(r.perimetro.geometry), email]);
      const nid = Number(rows[0].id); await gravarVersao(q, ibge, nid, 1, t, r, g, email); return nid;
    });
    res.status(201).json({ id, versao: 1, titulo: t, valor_unitario: r.valor_unitario, valor_total: r.valor_total, total_pendencias: r.total_pendencias });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/avaliacao/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'avaliação inválida' });
  try {
    const c = req.body || {}, t = titulo(c), r = await avaliarDe(ibge, c), g = paraGravar(c, r), email = quem(req);
    const versao = await cad._h.transacao(async q => {
      const a = await q(`SELECT versao FROM pgv_avaliacoes WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL FOR UPDATE`, [ibge, id]);
      if (!a.rows[0]) throw erroHttp(404, 'avaliação não encontrada');
      const v = Number(a.rows[0].versao) + 1;
      await q(`UPDATE pgv_avaliacoes SET titulo = $3, lote_id = $4, versao = $5, dados = $6::jsonb, resultado = $7::jsonb, ponto = extensions.ST_SetSRID(extensions.ST_MakePoint($8::float8, $9::float8), 4674),
                      perimetro = extensions.ST_Multi(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($10::text), 4674)), atualizado_por_email = $11, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2`,
        [ibge, id, t, r.lote ? r.lote.id : null, v, JSON.stringify(g.dados), JSON.stringify(g.resultado), r.ponto.lon, r.ponto.lat, JSON.stringify(r.perimetro.geometry), email]);
      await gravarVersao(q, ibge, id, v, t, r, g, email); return v;
    });
    res.json({ id, versao, titulo: t, valor_unitario: r.valor_unitario, valor_total: r.valor_total, total_pendencias: r.total_pendencias });
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/avaliacao/:id', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'avaliação inválida' });
  try {
    const m = String((req.body && req.body.motivo) || '').trim().slice(0, 500); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)');
    const { rows } = await db.query(`UPDATE pgv_avaliacoes SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL RETURNING id`, [ibge, id, quem(req), m]);
    if (!rows[0]) return res.status(404).json({ erro: 'avaliação não encontrada' });
    res.json({ id, excluida: true });
  } catch (e) { falha(res, e); }
});

/* ── outorga onerosa (etapa 5) ────────────────────────────────────────── */
const outSaida = r => (r ? { formula: r.formula, base_legal: r.base_legal, observacao: r.observacao, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em } : null);
async function outorgaDe(ibge) {
  if (!(await cad._temTabela('pgv_outorga'))) return { habilitado: false, config: null };
  const { rows } = await db.query(`SELECT formula, base_legal, observacao, atualizado_por_email, atualizado_em FROM pgv_outorga WHERE cod_ibge = $1`, [ibge]);
  return { habilitado: true, config: outSaida(rows[0]) };
}
router.get('/:ibge/outorga', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { res.set('Cache-Control', 'no-store').json(Object.assign(await outorgaDe(ibge), { nomes: PT.NOMES_OUTORGA.map(([nome, rotulo]) => ({ nome, rotulo })) })); } catch (e) { falha(res, e); }
});
router.put('/:ibge/outorga', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const o = PT.conferirOutorga(req.body || {});
    if (!(await cad._temTabela('pgv_outorga'))) throw erroHttp(503, 'a outorga onerosa ainda não foi habilitada neste ambiente');
    const { rows } = await db.query(`INSERT INTO pgv_outorga (cod_ibge, formula, base_legal, observacao, atualizado_por_email, atualizado_em) VALUES ($1, $2, $3, $4, $5, now())
                                     ON CONFLICT (cod_ibge) DO UPDATE SET formula = EXCLUDED.formula, base_legal = EXCLUDED.base_legal, observacao = EXCLUDED.observacao, atualizado_por_email = EXCLUDED.atualizado_por_email, atualizado_em = now()
                                     RETURNING formula, base_legal, observacao, atualizado_por_email, atualizado_em`, [ibge, o.formula, o.base_legal, o.observacao, quem(req)]);
    res.json(Object.assign(outSaida(rows[0]), { nomes_usados: o.nomes }));
  } catch (e) { falha(res, e); }
});

/* ── laudo de uma versão (etapa 5) ────────────────────────────────────── */
/**
 * Tudo o que o laudo completo e a ficha resumida mostram, de uma versão gravada: a avaliação como foi gravada (imóvel,
 * perímetro, amostras, homogeneização, estatística, pendências, quem gravou e quando) e, na data da emissão, o lote do
 * cadastro, a zona e seus parâmetros, o potencial construtivo e a outorga onerosa pela fórmula configurada.
 */
router.get('/:ibge/avaliacao/:id/versao/:v/laudo', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id), ve = idDe(req.params.v); if (id == null || ve == null) return res.status(400).json({ erro: 'versão inválida' });
  try {
    const vr = await db.query(`SELECT v.avaliacao_id AS id, v.titulo, v.lote_id, v.versao, v.dados, v.resultado, extensions.ST_X(v.ponto) AS lon, extensions.ST_Y(v.ponto) AS lat,
                                      extensions.ST_AsGeoJSON(v.perimetro, 7)::json AS perimetro, v.criado_por_email, v.criado_em, a.versao AS versao_atual
                                 FROM pgv_avaliacao_versoes v JOIN pgv_avaliacoes a ON a.id = v.avaliacao_id AND a.excluido_em IS NULL WHERE v.cod_ibge = $1 AND v.avaliacao_id = $2 AND v.versao = $3`, [ibge, id, ve]);
    const v = vr.rows[0]; if (!v) return res.status(404).json({ erro: 'versão não encontrada' });
    const r = v.resultado || {}, d = v.dados || {}, avisos = [];
    const u = await cad._epsgDoMunicipio(ibge); if (!u) throw erroHttp(422, 'município sem quadras no cadastro ou fora dos fusos UTM atendidos');
    // o lote, hoje
    let lote = null;
    if (v.lote_id != null) {
      const lr = await db.query(`SELECT id, cod_lote, inscricao, extensions.ST_Area(extensions.ST_Transform(geom, $3::int)) AS area, extensions.ST_AsGeoJSON(geom, 7)::json AS geometry
                                   FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, v.lote_id, u.epsg]);
      if (lr.rows[0]) lote = { id: Number(lr.rows[0].id), cod_lote: lr.rows[0].cod_lote, inscricao: lr.rows[0].inscricao, area_m2: r2(Number(lr.rows[0].area)), geometry: lr.rows[0].geometry };
      else avisos.push('o lote da avaliação não está mais no cadastro');
    }
    // a zona (a que cobre a maior parte do lote, como na viabilidade; sem lote, a do ponto) e seus parâmetros
    let zona = null;
    if (await cad._temTabela('cad_zonas')) {
      const zr = lote
        ? await db.query(`SELECT upper(btrim(z.sigla)) AS sigla, max(z.nome) AS nome, sum(extensions.ST_Area(extensions.ST_Intersection(extensions.ST_Transform(z.geom, $3::int), extensions.ST_Transform(l.geom, $3::int)))) AS area
                              FROM cad_zonas z, cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2 AND z.cod_ibge = $1 AND z.sigla IS NOT NULL AND z.geom OPERATOR(extensions.&&) l.geom AND extensions.ST_Intersects(z.geom, l.geom)
                             GROUP BY 1 ORDER BY 3 DESC LIMIT 2`, [ibge, lote.id, u.epsg])
        : await db.query(`SELECT upper(btrim(sigla)) AS sigla, nome FROM cad_zonas WHERE cod_ibge = $1 AND sigla IS NOT NULL AND extensions.ST_Contains(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2::float8, $3::float8), 4674)) ORDER BY extensions.ST_Area(geom) LIMIT 1`, [ibge, v.lon, v.lat]);
      if (zr.rows[0]) {
        zona = { sigla: zr.rows[0].sigla, nome: zr.rows[0].nome, parametros: {}, base_legal: null, regra: false };
        if (zr.rows.length > 1) avisos.push('o lote está em mais de uma zona: o potencial usa a que cobre a maior parte dele (' + zona.sigla + ')');
        if (await cad._temTabela('cad_zona_regras')) {
          const rg = await db.query(`SELECT nome, parametros, base_legal FROM cad_zona_regras WHERE cod_ibge = $1 AND sigla = $2`, [ibge, zona.sigla]);
          if (rg.rows[0]) Object.assign(zona, { nome: rg.rows[0].nome || zona.nome, parametros: rg.rows[0].parametros || {}, base_legal: rg.rows[0].base_legal, regra: true });
        }
        if (!zona.regra) avisos.push('a zona ' + zona.sigla + ' não tem parâmetros cadastrados na viabilidade');
      } else avisos.push('o imóvel não está em nenhuma zona cadastrada');
    } else avisos.push('o zoneamento não está habilitado neste ambiente');
    // valor do m² da seção de frente, na planta de valores de hoje
    let secao = null;
    if (lote && await cad._temTabela('cad_secoes')) {
      const sr = await db.query(
        `SELECT s.codigo, s.logradouro, s.valor_m2, x.t FROM cad_lotes l, cad_secoes s,
                LATERAL (SELECT extensions.ST_Length(extensions.ST_Intersection(extensions.ST_Boundary(extensions.ST_Transform(l.geom, $3::int)),
                                extensions.ST_Buffer(extensions.ST_Transform(s.geom, $3::int), 1.0, 'endcap=flat'))) AS t) x
          WHERE l.cod_ibge = $1 AND l.id = $2 AND s.cod_ibge = $1 AND s.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0002) AND x.t >= 1.0 ORDER BY x.t DESC, s.id LIMIT 1`, [ibge, lote.id, u.epsg]);
      if (sr.rows[0]) secao = { codigo: sr.rows[0].codigo, logradouro: sr.rows[0].logradouro, valor_m2: sr.rows[0].valor_m2 == null ? null : Number(sr.rows[0].valor_m2) };
    }
    // amostras: como foram gravadas; versões antigas sem os detalhes recebem os de hoje (marcados)
    const am = Array.isArray(r.amostras) ? r.amostras : [];
    const semDet = am.filter(a => a.data === undefined).map(a => a.id);
    if (semDet.length) {
      const dr = await db.query(`SELECT id, to_char(data, 'YYYY-MM-DD') AS data, fonte, valor, area_m2, caracteristicas, observacao, extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat, excluida_em
                                   FROM pgv_amostras WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, semDet]);
      const det = new Map(dr.rows.map(x => [Number(x.id), x]));
      am.forEach(a => { const x = det.get(a.id); if (a.data !== undefined) return;
        Object.assign(a, x ? { data: x.data, fonte: x.fonte, valor: Number(x.valor), area_m2: Number(x.area_m2), caracteristicas: x.caracteristicas || {}, observacao: x.observacao, lon: Number(x.lon), lat: Number(x.lat), detalhes_de_hoje: true, excluida: !!x.excluida_em } : { detalhes_de_hoje: true, excluida: true }); });
      avisos.push('esta versão foi gravada antes da etapa 5: data, fonte e características das amostras são as de hoje');
    }
    // potencial construtivo e outorga onerosa
    const pot = PT.potencial(lote ? lote.area_m2 : null, zona ? zona.parametros : null);
    const out = await outorgaDe(ibge);
    const valores = { area_lote: pot.area_lote, ca_basico: pot.ca_basico, ca_maximo: pot.ca_maximo, area_basica: pot.area_basica, area_maxima: pot.area_maxima, area_adquirivel: pot.area_adquirivel,
                      vu: r.valor_unitario, valor_total: r.valor_total, valor_secao: secao ? secao.valor_m2 : null };
    const oc = out.habilitado ? PT.calcularOutorga(out.config, valores) : { valor: null, aviso: 'a outorga onerosa ainda não foi habilitada neste ambiente' };
    res.set('Cache-Control', 'no-store').json({
      id: Number(v.id), titulo: v.titulo, versao: Number(v.versao), versao_atual: Number(v.versao_atual), gravado_por_email: v.criado_por_email, gravado_em: v.criado_em,
      emitido_em: new Date().toISOString(), emitido_por_email: quem(req), ponto: { lon: Number(v.lon), lat: Number(v.lat) }, perimetro: v.perimetro, dados: d,
      resultado: Object.assign({}, r, { amostras: am }), lote, zona, secao, potencial: pot,
      outorga: { config: out.config, valor: oc.valor, aviso: oc.aviso, valores }, avisos,
    });
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports._avaliarDe = avaliarDe;

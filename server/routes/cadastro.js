/**
 * SGA — Cadastro imobiliário (server/routes/cadastro.js)
 * Lotes, quadras e eixos de logradouro por município; ficha do lote e memorial descritivo.
 * Tabelas: docs/migracoes/2026-12-17_cadastro_imobiliario.sql
 *
 * ROTAS:
 *   GET  /api/cadastro/:ibge/resumo                 → o município tem cadastro? contagens e área coberta (sem login)
 *   GET  /api/cadastro/:ibge/camada/:camada?bbox=   → feições da área pedida, em GeoJSON (login)
 *   GET  /api/cadastro/:ibge/busca?q=               → lotes por inscrição/código, quadras e logradouros por nome (login)
 *   GET  /api/cadastro/:ibge/lote/:id               → ficha do lote (login)
 *   GET  /api/cadastro/:ibge/lote/:id/memorial      → memorial descritivo calculado (login)
 *   POST /api/cadastro/:ibge/importar               → grava feições no cadastro (perfil admin)
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const M = require('../cadastroMemorial');
const crypto = require('node:crypto');

/* CHAVE TEMPORÁRIA DE CARGA — autorizada por Jean em 17/12/2026 para a carga inicial de Farroupilha.
 * Vale só para POST /importar deste município e só até a data abaixo; aqui fica apenas o SHA-256
 * da chave (a chave em si não está no repositório). Remover este bloco depois da carga. */
const CARGA = { sha256: 'eee68dc39cae2909a19bd97d5c7def68bdcc1c47acc4c387508216250baf1114', ate: Date.parse('2026-12-20T04:00:00Z'), ibge: 4307906 };
function exigirAdminOuCarga(req, res, next) {
  const t = req.headers['x-carga-token'];
  if (typeof t === 'string' && t.length >= 32 && t.length <= 200 && Date.now() < CARGA.ate && String(req.params.ibge) === String(CARGA.ibge)) {
    const h = crypto.createHash('sha256').update(t).digest();
    const ref = Buffer.from(CARGA.sha256, 'hex');
    if (h.length === ref.length && crypto.timingSafeEqual(h, ref)) {
      req.usuario = { id: 'carga-temporaria', email: 'carga-temporaria', admin: true };
      return next();
    }
  }
  return exigirAdmin(req, res, next);
}

const CAMADAS = {
  lotes:       { tabela: 'cad_lotes',       campos: ['inscricao', 'cod_lote'],        extrai: 3, limite: 6000 },
  quadras:     { tabela: 'cad_quadras',     campos: ['nome', 'situacao'],             extrai: 3, limite: 3000 },
  logradouros: { tabela: 'cad_logradouros', campos: ['nome', 'tipo', 'situacao'],     extrai: 2, limite: 6000 },
};
const SRC_ACEITOS = new Set([4674, 4326, 31978, 31979, 31980, 31981, 31982, 31983, 31984, 31985]);
const MAX_FEICOES_POR_ENVIO = 5000;
const SEM_ACENTO = "translate(lower(%s), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')";

const _resumo = new Map();                 // ibge -> { ate, dados }
const TTL_RESUMO = 5 * 60 * 1000;

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
function falha(res, e) {
  if (e && e.code === '42P01' && /"cad_(lotes|quadras|logradouros)"/.test(e.message || '')) return res.status(503).json({ erro: 'cadastro imobiliário ainda não instalado neste ambiente' });
  console.error('[cadastro]', e && e.message);
  res.status(500).json({ erro: 'falha ao consultar o cadastro' });
}
function rotuloLote(l) {
  const cod = l.cod_lote ? 'o lote ' + l.cod_lote : 'o lote sem código';
  return cod + (l.inscricao ? ' (inscrição ' + l.inscricao + ')' : '');
}

/* GET /:ibge/resumo — público: só diz se há cadastro e quanto */
router.get('/:ibge/resumo', async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const c = _resumo.get(ibge);
  if (c && c.ate > Date.now()) return res.json(c.dados);
  try {
    const { rows } = await db.query(`
      SELECT (SELECT count(*) FROM cad_lotes       WHERE cod_ibge = $1)::int AS lotes,
             (SELECT count(*) FROM cad_quadras     WHERE cod_ibge = $1)::int AS quadras,
             (SELECT count(*) FROM cad_logradouros WHERE cod_ibge = $1)::int AS logradouros,
             (SELECT extensions.ST_Extent(g)::text FROM (
                SELECT geom g FROM cad_lotes       WHERE cod_ibge = $1 UNION ALL
                SELECT geom   FROM cad_quadras     WHERE cod_ibge = $1 UNION ALL
                SELECT geom   FROM cad_logradouros WHERE cod_ibge = $1) t) AS caixa`, [ibge]);
    const r = rows[0] || {};
    const m = /BOX\(([-\d.]+) ([-\d.]+),([-\d.]+) ([-\d.]+)\)/.exec(r.caixa || '');
    const dados = {
      disponivel: !!(r.lotes || r.quadras || r.logradouros),
      lotes: r.lotes || 0, quadras: r.quadras || 0, logradouros: r.logradouros || 0,
      bbox: m ? [+m[1], +m[2], +m[3], +m[4]] : null,
      zoomMinimo: { lotes: 16, quadras: 14, logradouros: 14 },
    };
    _resumo.set(ibge, { ate: Date.now() + TTL_RESUMO, dados });
    res.json(dados);
  } catch (e) {
    if (e && e.code === '42P01' && /"cad_(lotes|quadras|logradouros)"/.test(e.message || '')) return res.json({ disponivel: false, lotes: 0, quadras: 0, logradouros: 0, bbox: null });
    falha(res, e);
  }
});

/* GET /:ibge/camada/:camada?bbox=o,s,l,n — feições que tocam a área (GeoJSON, EPSG:4674) */
router.get('/:ibge/camada/:camada', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const def = CAMADAS[req.params.camada];
  if (!def) return res.status(404).json({ erro: 'camada desconhecida' });
  const b = String(req.query.bbox || '').split(',').map(Number);
  if (b.length !== 4 || b.some(v => !Number.isFinite(v)) || !(b[0] < b[2]) || !(b[1] < b[3]) ||
      b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90)
    return res.status(400).json({ erro: 'bbox inválido (use oeste,sul,leste,norte em graus)' });
  try {
    const { rows } = await db.query(
      `SELECT id, ${def.campos.join(', ')}, extensions.ST_AsGeoJSON(geom, 9) AS g
         FROM ${def.tabela}
        WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674)
        LIMIT $6`, [ibge, b[0], b[1], b[2], b[3], def.limite + 1]);
    const truncado = rows.length > def.limite;
    if (truncado) rows.length = def.limite;
    const feicoes = rows.map(r => {
      const p = {}; def.campos.forEach(k => { p[k] = r[k]; }); p.id = Number(r.id);
      return '{"type":"Feature","id":' + Number(r.id) + ',"properties":' + JSON.stringify(p) + ',"geometry":' + r.g + '}';
    });
    res.type('application/json').send('{"type":"FeatureCollection","camada":' + JSON.stringify(req.params.camada) +
      ',"total":' + feicoes.length + ',"truncado":' + truncado + ',"features":[' + feicoes.join(',') + ']}');
  } catch (e) { falha(res, e); }
});

/* GET /:ibge/busca?q= */
router.get('/:ibge/busca', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.status(400).json({ erro: 'digite pelo menos 2 caracteres' });
  const like = q.replace(/[\\%_]/g, '\\$&');
  const digitos = q.replace(/\D/g, '');
  try {
    const centro = `extensions.ST_X(extensions.ST_PointOnSurface(geom)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(geom)) AS lat`;
    // inscrição: começa com o que foi digitado; com 4 dígitos ou mais, também em qualquer posição. Código do lote: igual.
    const comeca = (digitos || like) + '%';
    const contem = digitos.length >= 4 ? '%' + digitos + '%' : comeca;
    const lotes = await db.query(
      `SELECT id, inscricao, cod_lote, ${centro}
         FROM cad_lotes
        WHERE cod_ibge = $1 AND (inscricao LIKE $2 OR inscricao LIKE $3 OR cod_lote = $4)
        ORDER BY (inscricao = $4) DESC, (inscricao LIKE $2) DESC, inscricao NULLS LAST
        LIMIT 15`, [ibge, comeca, contem, q]);
    const quadras = await db.query(
      `SELECT id, nome, situacao, ${centro}
         FROM cad_quadras WHERE cod_ibge = $1 AND lower(nome) = lower($2) ORDER BY id LIMIT 10`, [ibge, q]);
    const nomeNorm = SEM_ACENTO.replace('%s', 'nome'), qNorm = SEM_ACENTO.replace('%s', '$2');
    const ruas = await db.query(
      `SELECT nome, count(*)::int AS trechos, extensions.ST_Extent(geom)::text AS caixa
         FROM cad_logradouros
        WHERE cod_ibge = $1 AND nome IS NOT NULL AND ${nomeNorm} LIKE '%' || ${qNorm} || '%'
        GROUP BY nome ORDER BY nome LIMIT 12`, [ibge, like]);
    const caixa = t => { const m = /BOX\(([-\d.]+) ([-\d.]+),([-\d.]+) ([-\d.]+)\)/.exec(t || ''); return m ? [+m[1], +m[2], +m[3], +m[4]] : null; };
    res.json({
      q,
      lotes: lotes.rows.map(r => ({ id: Number(r.id), inscricao: r.inscricao, cod_lote: r.cod_lote, lon: r.lon, lat: r.lat })),
      quadras: quadras.rows.map(r => ({ id: Number(r.id), nome: r.nome, situacao: r.situacao, lon: r.lon, lat: r.lat })),
      logradouros: ruas.rows.map(r => ({ nome: r.nome, trechos: r.trechos, bbox: caixa(r.caixa) })),
    });
  } catch (e) { falha(res, e); }
});

/* dados do lote usados na ficha e no memorial */
async function carregarLote(ibge, id) {
  const { rows } = await db.query(
    `SELECT l.id, l.inscricao, l.cod_lote, l.atributos, l.origem, l.atualizado_em,
            extensions.ST_X(c.p) AS lon, extensions.ST_Y(c.p) AS lat,
            extensions.ST_NumGeometries(l.geom) AS partes
       FROM cad_lotes l, LATERAL (SELECT extensions.ST_PointOnSurface(l.geom) AS p) c
      WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, id]);
  return rows[0] || null;
}
async function quadraDoLote(ibge, id) {
  const { rows } = await db.query(
    `SELECT q.id, q.nome, q.situacao
       FROM cad_quadras q, cad_lotes l
      WHERE l.cod_ibge = $1 AND l.id = $2 AND q.cod_ibge = $1
        AND extensions.ST_Contains(q.geom, extensions.ST_PointOnSurface(l.geom))
      ORDER BY extensions.ST_Area(q.geom) LIMIT 1`, [ibge, id]);
  return rows[0] ? { id: Number(rows[0].id), nome: rows[0].nome, situacao: rows[0].situacao } : null;
}
async function municipioDe(ibge) {
  try {
    const { rows } = await db.query('SELECT nome FROM municipios WHERE cod_ibge = $1', [ibge]);
    return { cod_ibge: ibge, nome: rows[0] ? rows[0].nome : null, uf: String(ibge).startsWith('43') ? 'RS' : null };
  } catch (_) { return { cod_ibge: ibge, nome: null, uf: String(ibge).startsWith('43') ? 'RS' : null }; }
}

/* GET /:ibge/lote/:id — ficha */
router.get('/:ibge/lote/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10);
  if (!(id > 0)) return res.status(400).json({ erro: 'lote inválido' });
  try {
    const l = await carregarLote(ibge, id);
    if (!l) return res.status(404).json({ erro: 'lote não encontrado' });
    const utm = M.fusoUTM(l.lon, l.lat);
    if (!utm) return res.status(422).json({ erro: 'lote fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });
    const med = await db.query(
      `SELECT extensions.ST_Area(g) AS area, extensions.ST_Perimeter(g) AS perimetro,
              extensions.ST_X(extensions.ST_PointOnSurface(g)) AS e, extensions.ST_Y(extensions.ST_PointOnSurface(g)) AS n,
              extensions.ST_AsGeoJSON(l.geom, 9)::json AS geometria
         FROM cad_lotes l, LATERAL (SELECT extensions.ST_Transform(l.geom, $3::int) AS g) t
        WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, id, utm.epsg]);
    const ruas = await db.query(
      `SELECT e.nome, e.tipo, min(extensions.ST_Distance(extensions.ST_Transform(e.geom, $3::int), extensions.ST_Transform(l.geom, $3::int))) AS dist
         FROM cad_logradouros e, cad_lotes l
        WHERE l.cod_ibge = $1 AND l.id = $2 AND e.cod_ibge = $1 AND e.nome IS NOT NULL
          AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0006)
        GROUP BY e.nome, e.tipo
       HAVING min(extensions.ST_Distance(extensions.ST_Transform(e.geom, $3::int), extensions.ST_Transform(l.geom, $3::int))) <= $4
        ORDER BY dist LIMIT 5`, [ibge, id, utm.epsg, M.ALCANCE_EIXO_M]);
    const m = med.rows[0];
    res.json({
      id: Number(l.id), cod_ibge: ibge, inscricao: l.inscricao, cod_lote: l.cod_lote,
      quadra: await quadraDoLote(ibge, id),
      area_m2: m.area, perimetro_m: m.perimetro, partes: l.partes,
      centro: { lat: l.lat, lon: l.lon, e: m.e, n: m.n },
      src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S', meridianoCentral: utm.meridianoCentral },
      logradouros: ruas.rows.map(r => ({ nome: r.nome, tipo: r.tipo, distancia_m: r.dist })),
      atributos: l.atributos || {}, origem: l.origem, atualizado_em: l.atualizado_em,
      geometria: m.geometria,
    });
  } catch (e) { falha(res, e); }
});

/* GET /:ibge/lote/:id/memorial?sentido=horario|anti&inicio=norte|sul|leste|oeste|k&colineares=1|0&prefixo=P&primeiro=1 */
router.get('/:ibge/lote/:id/memorial', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10);
  if (!(id > 0)) return res.status(400).json({ erro: 'lote inválido' });
  const opcoes = {
    sentido: req.query.sentido === 'anti' ? 'anti' : 'horario',
    inicio: /^(norte|sul|leste|oeste|\d{1,3})$/.test(String(req.query.inicio || '')) ? String(req.query.inicio) : 'norte',
    colineares: req.query.colineares !== '0',
    prefixo: /^[A-Za-z]{0,4}-?$/.test(String(req.query.prefixo == null ? 'P' : req.query.prefixo)) ? String(req.query.prefixo == null ? 'P' : req.query.prefixo) : 'P',
    primeiro: /^\d{1,4}$/.test(String(req.query.primeiro || '')) ? parseInt(req.query.primeiro, 10) : 1,
    // afastamento máximo (m) para tratar um vértice como colinear: de 1 mm a 10 cm; padrão 1 mm
    tolColinear: Math.min(0.10, Math.max(0.001, parseFloat(req.query.tolerancia) || 0.001)),
  };
  try {
    const l = await carregarLote(ibge, id);
    if (!l) return res.status(404).json({ erro: 'lote não encontrado' });
    const utm = M.fusoUTM(l.lon, l.lat);
    if (!utm) return res.status(422).json({ erro: 'lote fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });

    const alvo = await db.query(
      `SELECT extensions.ST_AsGeoJSON(extensions.ST_Transform(geom, $3::int), 4)::json AS g
         FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, id, utm.epsg]);
    const principal = M.anelPrincipal(alvo.rows[0].g);
    if (!principal) return res.status(422).json({ erro: 'o lote não tem polígono válido para o memorial' });

    const viz = await db.query(
      `SELECT v.id, v.inscricao, v.cod_lote, extensions.ST_AsGeoJSON(extensions.ST_Transform(v.geom, $3::int), 4)::json AS g
         FROM cad_lotes v, cad_lotes a
        WHERE a.cod_ibge = $1 AND a.id = $2 AND v.cod_ibge = $1 AND v.id <> a.id
          AND v.geom OPERATOR(extensions.&&) extensions.ST_Expand(a.geom, LEAST(0.003, GREATEST(0.0006,
                2.4 * GREATEST(extensions.ST_XMax(a.geom) - extensions.ST_XMin(a.geom), extensions.ST_YMax(a.geom) - extensions.ST_YMin(a.geom)))))
        LIMIT 1500`, [ibge, id, utm.epsg]);
    const eix = await db.query(
      `SELECT e.id, e.nome, extensions.ST_AsGeoJSON(extensions.ST_Transform(e.geom, $3::int), 2)::json AS g
         FROM cad_logradouros e, cad_lotes a
        WHERE a.cod_ibge = $1 AND a.id = $2 AND e.cod_ibge = $1
          AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(a.geom, LEAST(0.003, GREATEST(0.0009,
                2.4 * GREATEST(extensions.ST_XMax(a.geom) - extensions.ST_XMin(a.geom), extensions.ST_YMax(a.geom) - extensions.ST_YMin(a.geom)))))
        LIMIT 600`, [ibge, id, utm.epsg]);

    const per = M.perimetro(principal.anel, opcoes);
    const areaBase = Math.abs(M.areaAssinada(M.semRepeticao(principal.anel)));     // polígono como está na base
    const vizinhos = viz.rows.map(v => ({ id: Number(v.id), rotulo: rotuloLote(v), curto: v.cod_lote || '', geom: v.g }));
    const eixos = eix.rows.map(e => ({ id: Number(e.id), nome: e.nome, geom: e.g }));
    const confs = M.confrontantes(per, vizinhos, eixos);

    const geo = await db.query(
      `SELECT t.i, extensions.ST_X(p.g) AS lon, extensions.ST_Y(p.g) AS lat
         FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS t(e, n, i),
              LATERAL (SELECT extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(t.e, t.n), $3::int), 4674) AS g) p
        ORDER BY t.i`, [per.vertices.map(v => v.e), per.vertices.map(v => v.n), utm.epsg]);
    per.vertices.forEach((v, i) => { v.lat = geo.rows[i].lat; v.lon = geo.rows[i].lon; });

    const avisos = ['Confrontantes identificados automaticamente a partir da base cadastral carregada no sistema: conferir antes de usar em documento oficial.'];
    if (principal.partes > 1) avisos.push('O lote tem ' + principal.partes + ' partes na base; o memorial descreve a maior delas.');
    if (principal.furos > 0) avisos.push('O polígono do lote tem área interna excluída (furo), que não é descrita neste memorial.');
    const semBase = confs.filter(c => c.semBase).length;
    if (semBase) avisos.push(semBase + (semBase === 1 ? ' lado ficou' : ' lados ficaram') + ' sem confrontante identificado na base.');
    if (per.removidosColineares) avisos.push(per.removidosColineares + (per.removidosColineares === 1 ? ' vértice colinear foi eliminado' : ' vértices colineares foram eliminados') + ' da descrição (tolerância de ' + M.num(opcoes.tolColinear * 100, 1) + ' cm).');
    if (Math.abs(per.area - areaBase) >= 0.005)
      avisos.push('Sem os vértices colineares, a área descrita difere ' + M.num(Math.abs(per.area - areaBase), 2) + ' m² da área do polígono na base (' + M.num(areaBase, 2) + ' m²).');

    const usados = new Set(); confs.forEach(c => c.itens.forEach(i => { if (i.tipo === 'lote') usados.add(i.id); }));
    res.json({
      lote: { id: Number(l.id), inscricao: l.inscricao, cod_lote: l.cod_lote, quadra: await quadraDoLote(ibge, id) },
      municipio: await municipioDe(ibge),
      src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S', meridianoCentral: utm.meridianoCentral },
      opcoes,
      area_m2: per.area, perimetro_m: per.perimetro, area_base_m2: areaBase,
      vertices: per.vertices,
      lados: per.lados.map((s, i) => Object.assign({}, s, { confrontantes: confs[i].itens, confrontanteTxt: M.textoConfrontante(confs[i]) })),
      texto: M.texto(per, confs, utm),
      avisos,
      croqui: {
        vizinhos: vizinhos.map(v => ({ id: v.id, curto: v.curto, confronta: usados.has(v.id), geom: v.geom })),
        eixos: eixos.map(e => ({ nome: e.nome, geom: e.geom })),
      },
      geradoEm: new Date().toISOString(),
    });
  } catch (e) { falha(res, e); }
});

/* POST /:ibge/importar — perfil admin.
 * Corpo: { camada, src, origem, substituir, campos: { <coluna>: <nome no arquivo> }, feicoes: [{ geometry, properties }] }
 * O corpo grande é lido só depois de conferir o perfil (ver index.js). */
router.post('/:ibge/importar', exigirAdminOuCarga, express.json({ limit: '8mb' }), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {};
  const def = CAMADAS[c.camada];
  if (!def) return res.status(400).json({ erro: 'camada inválida (lotes, quadras ou logradouros)' });
  const src = parseInt(c.src || 4674, 10);
  if (!SRC_ACEITOS.has(src)) return res.status(400).json({ erro: 'sistema de coordenadas não aceito (EPSG ' + [...SRC_ACEITOS].join(', ') + ')' });
  if (!Array.isArray(c.feicoes) || !c.feicoes.length) return res.status(400).json({ erro: 'nenhuma feição enviada' });
  if (c.feicoes.length > MAX_FEICOES_POR_ENVIO) return res.status(413).json({ erro: 'envie no máximo ' + MAX_FEICOES_POR_ENVIO + ' feições por vez' });
  const mapa = c.campos && typeof c.campos === 'object' ? c.campos : {};
  const origem = String(c.origem || '').slice(0, 200) || null;

  const linhas = [];
  let semGeometria = 0;
  c.feicoes.forEach(f => {
    const g = f && f.geometry, p = (f && f.properties) || {};
    if (!g || !g.type || !g.coordinates) { semGeometria++; return; }
    const linha = { geometria: g, atributos: {} };
    const usados = new Set();
    def.campos.forEach(col => {
      const nomeArq = mapa[col] || col;
      usados.add(nomeArq);
      const v = p[nomeArq];
      linha[col] = v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, 300);
    });
    Object.keys(p).forEach(k => { if (!usados.has(k)) linha.atributos[k] = p[k]; });
    linhas.push(linha);
  });

  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try {
    await q('BEGIN');
    let apagadas = 0;
    if (c.substituir === true) {
      const d = await q(`DELETE FROM ${def.tabela} WHERE cod_ibge = $1`, [ibge]);
      apagadas = d.rowCount || 0;
    }
    let gravadas = 0;
    if (linhas.length) {
      const cols = def.campos.join(', ');
      const tipos = def.campos.map(k => k + ' text').join(', ');
      const r = await q(
        `INSERT INTO ${def.tabela} (cod_ibge, ${cols}, atributos, origem, geom)
         SELECT $1, ${def.campos.map(k => 'x.' + k).join(', ')}, coalesce(x.atributos, '{}'::jsonb), $2, g.geom
           FROM jsonb_to_recordset($3::jsonb) AS x(${tipos}, atributos jsonb, geometria jsonb),
                LATERAL (SELECT extensions.ST_Multi(extensions.ST_CollectionExtract(extensions.ST_MakeValid(
                           extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_Force2D(
                             extensions.ST_GeomFromGeoJSON(x.geometria::text)), $4::int), 4674)), $5::int)) AS geom) g
          WHERE NOT extensions.ST_IsEmpty(g.geom)`,
        [ibge, origem, JSON.stringify(linhas), src, def.extrai]);
      gravadas = r.rowCount || 0;
    }
    const t = await q(`SELECT count(*)::int AS n FROM ${def.tabela} WHERE cod_ibge = $1`, [ibge]);
    await q('COMMIT');
    _resumo.delete(ibge);
    console.log('[cadastro] importação', c.camada, ibge, 'por', req.usuario && req.usuario.email, '→', gravadas, 'gravadas');
    res.json({ camada: c.camada, recebidas: c.feicoes.length, gravadas,
               descartadas: c.feicoes.length - gravadas, semGeometria, apagadas, totalNoMunicipio: t.rows[0].n });
  } catch (e) {
    try { await q('ROLLBACK'); } catch (_) {}
    if (e && (e.code === 'XX000' || e.code === '22023' || /geojson|geometry/i.test(e.message || '')))
      return res.status(422).json({ erro: 'geometria inválida no envio: ' + String(e.message).slice(0, 160) });
    falha(res, e);
  } finally { if (cli) cli.release(); }
});

module.exports = router;
module.exports._resumo = _resumo;
module.exports.CAMADAS = CAMADAS;
module.exports._CARGA = CARGA;

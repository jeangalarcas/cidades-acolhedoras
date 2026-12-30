/**
 * SGA — Cadastro imobiliário (server/routes/cadastro.js)
 * Lotes, quadras e eixos de logradouro por município; ficha do lote e memorial descritivo.
 * Tabelas: docs/migracoes/2026-12-17_cadastro_imobiliario.sql
 *
 * ROTAS:
 *   GET  /api/cadastro/:ibge/resumo                 → o município tem cadastro? contagens e área coberta (sem login)
 *   GET  /api/cadastro/:ibge/camada/:camada?bbox=   → feições da área pedida, em GeoJSON (login)
 *   (blocos vetoriais MVT das mesmas camadas: routes/tiles.js)
 *   GET  /api/cadastro/:ibge/busca?q=               → lotes por inscrição/código, quadras e logradouros por nome (login)
 *   GET  /api/cadastro/:ibge/lote/:id               → ficha do lote (login)
 *   GET  /api/cadastro/:ibge/lote/:id/memorial      → memorial descritivo calculado (login)
 *   POST /api/cadastro/:ibge/importar               → grava feições no cadastro (perfil admin)
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const PERM = require('../permissoes');   // F018: pesquisa e edição por camada conforme o perfil no município
const M = require('../cadastroMemorial');
const TV = require('../tilesVetoriais');   // F005: o resumo diz se o banco gera blocos vetoriais (MVT) e o zoom mínimo de cada camada neles

const CAMADAS = {
  lotes:       { tabela: 'cad_lotes',       campos: ['inscricao', 'cod_lote'],        extrai: 3, limite: 6000 },
  quadras:     { tabela: 'cad_quadras',     campos: ['nome', 'situacao'],             extrai: 3, limite: 3000 },
  logradouros: { tabela: 'cad_logradouros', campos: ['nome', 'tipo', 'situacao'],     extrai: 2, limite: 6000 },
  // edificações (unidades imobiliárias): tabela da migração 2026-12-19_edificacoes.sql; sem ela, a camada responde 503
  edificacoes: { tabela: 'cad_edificacoes', campos: ['inscricao', 'cadastro', 'unidade', 'face_quadra', 'numero_predial', 'situacao', 'pavimentos', 'observacao'], extrai: 3, limite: 8000,
                 confere(c) {
                   if (c.situacao != null && !SITUACOES_EDIF.includes(c.situacao)) throw Object.assign(new Error('situação inválida (regular, irregular ou em_regularizacao)'), { status: 400 });
                   if (c.pavimentos != null && !/^[1-9][0-9]?$/.test(c.pavimentos)) throw Object.assign(new Error('número de pavimentos inválido (1 a 99)'), { status: 400 });
                   return c;
                 } },
  // zoneamento: tabela da migração 2026-12-19_zoneamento_viabilidade.sql; os parâmetros de cada zona ficam em cad_zona_regras (routes/viabilidade.js)
  zonas:       { tabela: 'cad_zonas', campos: ['sigla', 'nome'], extrai: 3, limite: 3000,
                 confere(c) {
                   if (c.sigla == null || c.sigla.length > 20) throw Object.assign(new Error('informe a sigla da zona (até 20 caracteres)'), { status: 400 });
                   c.sigla = c.sigla.toUpperCase(); return c;
                 } },
  // divisões territoriais: tabelas da migração 2026-12-19_territorios.sql; a ligação com lotes, quadras e edificações é pela posição (routes/territorios.js)
  bairros:     { tabela: 'cad_bairros',     campos: ['codigo', 'nome'], extrai: 3, limite: 2000, confere: comNome('do bairro') },
  distritos:   { tabela: 'cad_distritos',   campos: ['codigo', 'nome'], extrai: 3, limite: 500,  confere: comNome('do distrito') },
  setores:     { tabela: 'cad_setores',     campos: ['codigo', 'nome'], extrai: 3, limite: 2000, confere: comNome('do setor') },
  loteamentos: { tabela: 'cad_loteamentos', campos: ['codigo', 'nome', 'situacao', 'ato', 'observacao'], extrai: 3, limite: 2000,
                 confere(c) {
                   comNome('do loteamento')(c);
                   if (c.situacao != null && !SITUACOES_LOTEAMENTO.includes(c.situacao)) throw Object.assign(new Error('situação inválida (regular, em_aprovacao, irregular ou clandestino)'), { status: 400 });
                   return c;
                 } },
  // seções (faces de quadra): tabela da migração 2026-12-19_secoes.sql; a ligação com lotes e edificações é pela proximidade (routes/territorios.js)
  secoes:      { tabela: 'cad_secoes', campos: ['codigo', 'logradouro', 'quadra', 'lado', 'valor_m2', 'observacao'], extrai: 2, limite: 8000, tipos: { valor_m2: 'numeric' },
                 confere(c) {
                   if (c.codigo == null || c.codigo.length > 40) throw Object.assign(new Error('informe o código da seção (até 40 caracteres)'), { status: 400 });
                   if (c.lado != null) {
                     const l = String(c.lado).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                     c.lado = l === 'par' || l === 'p' ? 'par' : l === 'impar' || l === 'i' ? 'impar' : null;
                     if (c.lado == null) throw Object.assign(new Error('lado inválido (par ou ímpar)'), { status: 400 });
                   }
                   if (c.valor_m2 != null) {
                     const v = valorM2(c.valor_m2);
                     if (v == null) throw Object.assign(new Error('valor do m² inválido (número, ex.: 150,00)'), { status: 400 });
                     c.valor_m2 = v;
                   }
                   return c;
                 } },
};
/** valor em reais aceito como "1.234,56", "1234.56" ou "R$ 150"; devolve o texto do número com até 2 casas (como o banco o entrega), ou null */
function valorM2(x) {
  let t = String(x).replace(/R\$|\s/g, '');
  if (/,/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');        // "1.234": ponto de milhar, como se escreve no Brasil
  if (!/^\d{1,12}(\.\d+)?$/.test(t)) return null;
  return String(Math.round(Number(t) * 100) / 100);
}
const DIVISOES = ['bairros', 'distritos', 'setores', 'loteamentos'], SITUACOES_LOTEAMENTO = ['regular', 'em_aprovacao', 'irregular', 'clandestino'];
function comNome(deQue) { return c => { if (c.nome == null || c.nome.length > 120) throw Object.assign(new Error('informe o nome ' + deQue + ' (até 120 caracteres)'), { status: 400 }); return c; }; }
/** camadas cujas tabelas vieram em migrações posteriores à primeira: só entram nas consultas quando a tabela existe */
const CAMADAS_NOVAS = ['edificacoes', 'zonas'].concat(DIVISOES, ['secoes']);
const SITUACOES_EDIF = ['regular', 'irregular', 'em_regularizacao'];
const NOMES_CAMADAS = 'lotes, quadras, logradouros, edificacoes, zonas, bairros, distritos, setores, loteamentos ou secoes';
/** A tabela (de uma migração mais nova) já existe neste banco? Confirmado uma vez, vale para sempre; enquanto não existe, confere de novo a cada minuto. */
const _tem = {};
async function temTabela(nome) {
  const c = _tem[nome] || (_tem[nome] = { sim: false, ate: 0 });
  if (c.sim || c.ate > Date.now()) return c.sim;
  try { const r = await db.query(`SELECT to_regclass('public.${nome}') IS NOT NULL AS tem`); c.sim = !!(r.rows[0] && r.rows[0].tem); } catch (_) { c.sim = false; }
  c.ate = Date.now() + 60000;
  return c.sim;
}
const temEdificacoes = () => temTabela('cad_edificacoes'), temZonas = () => temTabela('cad_zonas');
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
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cad_edificacoes"/.test(e.message || '')) return res.status(503).json({ erro: 'as edificações ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cad_zona/.test(e.message || '')) return res.status(503).json({ erro: 'o zoneamento ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cad_(bairros|distritos|setores|loteamentos)"/.test(e.message || '')) return res.status(503).json({ erro: 'as divisões territoriais (bairros, distritos, setores e loteamentos) ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cad_secoes"/.test(e.message || '')) return res.status(503).json({ erro: 'as seções (faces de quadra) ainda não foram habilitadas neste ambiente', habilitado: false });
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
    let edif = null;                                                       // null = edificações ainda não habilitadas neste banco
    if (await temEdificacoes()) { try { edif = (await db.query(`SELECT count(*)::int AS n FROM cad_edificacoes WHERE cod_ibge = $1`, [ibge])).rows[0].n; } catch (_) { edif = null; } }
    let zonas = null;                                                      // null = zoneamento ainda não habilitado neste banco
    if (await temZonas()) { try { zonas = (await db.query(`SELECT count(*)::int AS n FROM cad_zonas WHERE cod_ibge = $1`, [ibge])).rows[0].n; } catch (_) { zonas = null; } }
    let divisoes = null;                                                   // null = divisões territoriais ainda não habilitadas neste banco
    if (await temTabela('cad_loteamentos')) { try { divisoes = (await db.query(`SELECT ${DIVISOES.map(d => `(SELECT count(*) FROM ${CAMADAS[d].tabela} WHERE cod_ibge = $1)::int AS ${d}`).join(', ')}`, [ibge])).rows[0]; } catch (_) { divisoes = null; } }
    let secoes = null;                                                     // null = seções ainda não habilitadas neste banco
    if (await temTabela('cad_secoes')) { try { secoes = (await db.query(`SELECT count(*)::int AS n FROM cad_secoes WHERE cod_ibge = $1`, [ibge])).rows[0].n; } catch (_) { secoes = null; } }
    const dados = {
      disponivel: !!(r.lotes || r.quadras || r.logradouros),
      lotes: r.lotes || 0, quadras: r.quadras || 0, logradouros: r.logradouros || 0, edificacoes: edif, zonas, divisoes, secoes,
      bbox: m ? [+m[1], +m[2], +m[3], +m[4]] : null,
      zoomMinimo: { lotes: 16, quadras: 14, logradouros: 14, edificacoes: 17, zonas: 12, bairros: 12, distritos: 10, setores: 12, loteamentos: 13, secoes: 15 },
      tiles: await TV.disponivel(db), zoomMinimoTiles: TV.ZMIN,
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
        ORDER BY geom OPERATOR(extensions.<->) extensions.ST_SetSRID(extensions.ST_MakePoint(($2::float8 + $4::float8) / 2, ($3::float8 + $5::float8) / 2), 4674)
        LIMIT $6`, [ibge, b[0], b[1], b[2], b[3], def.limite + 1]);   // se passar do limite, ficam as mais próximas do centro da tela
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
router.get('/:ibge/busca', PERM.exigirPermissao('pesquisa'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.status(400).json({ erro: 'digite pelo menos 2 caracteres' });
  const like = q.replace(/[\\%_]/g, '\\$&');
  const digitos = q.replace(/\D/g, '');
  const idBusca = /^[1-9]\d{0,11}$/.test(q) ? q : null;        // o número interno do lote (o "id" que o histórico mostra)
  try {
    const centro = `extensions.ST_X(extensions.ST_PointOnSurface(geom)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(geom)) AS lat`;
    // inscrição: começa com o que foi digitado; com 4 dígitos ou mais, também em qualquer posição. Código do lote: igual.
    const comeca = (digitos || like) + '%';
    const contem = digitos.length >= 4 ? '%' + digitos + '%' : comeca;
    const lotes = await db.query(
      `SELECT id, inscricao, cod_lote, ${centro}
         FROM cad_lotes
        WHERE cod_ibge = $1 AND (inscricao LIKE $2 OR inscricao LIKE $3 OR cod_lote = $4 OR id = $5::bigint)
        ORDER BY (inscricao = $4) DESC, (cod_lote = $4) DESC, (id = $5::bigint) DESC, (inscricao LIKE $2) DESC, inscricao NULLS LAST
        LIMIT 15`, [ibge, comeca, contem, q, idBusca]);
    // número que não é de nenhum lote do cadastro, mas é de um lote que já esteve nele: avisa, em vez de "nada encontrado"
    let retirado = null;
    if (idBusca != null && !lotes.rows.some(r => String(r.id) === idBusca)) {
      try {
        const h = await db.query(
          `SELECT id, operacao, feito_em, (depois IS NULL) AS fora FROM cad_historico
            WHERE cod_ibge = $1 AND camada = 'lotes' AND feicao_id = $2::bigint ORDER BY id DESC LIMIT 1`, [ibge, idBusca]);
        if (h.rows[0] && h.rows[0].fora) retirado = { camada: 'lotes', id: Number(idBusca), registro: Number(h.rows[0].id), em: h.rows[0].feito_em };
      } catch (e) { if (e.code !== '42P01') throw e; }                 // sem a tabela de histórico, só não há o aviso
    }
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
      retirado,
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

/* ── memorial descritivo (de um lote do cadastro ou de um polígono enviado) ── */
function lerOpcoes(o) {
  o = o || {};
  const prefixo = String(o.prefixo == null ? 'P' : o.prefixo);
  return {
    sentido: o.sentido === 'anti' ? 'anti' : 'horario',
    inicio: /^(norte|sul|leste|oeste|\d{1,3})$/.test(String(o.inicio || '')) ? String(o.inicio) : 'norte',
    colineares: !(o.colineares === '0' || o.colineares === 0 || o.colineares === false),
    prefixo: /^[A-Za-z]{0,4}-?$/.test(prefixo) ? prefixo : 'P',
    primeiro: /^\d{1,4}$/.test(String(o.primeiro == null ? '' : o.primeiro)) ? parseInt(o.primeiro, 10) : 1,
    // afastamento máximo (m) para tratar um vértice como colinear: de 1 mm a 10 cm; padrão 1 mm
    tolColinear: Math.min(0.10, Math.max(0.001, parseFloat(o.tolerancia) || 0.001)),
  };
}

/* camada auxiliar de confrontantes (F132) · sem a migração 2026-12-30_confrontantes.sql, só os lotes e os eixos */
const auxiliarDe = async ibge => (!(await temTabela('mem_confrontantes')) ? null : (await db.query(
  `SELECT m.vetorial_id::int AS vetorial_id, m.campo, m.alcance_m::float8 AS alcance_m, m.antes_dos_lotes, c.nome, (c.excluido_em IS NULL AND c.estado <> 'rascunho') AS vale
     FROM mem_confrontantes m JOIN cam_camadas c ON c.id = m.vetorial_id WHERE m.cod_ibge = $1`, [ibge])).rows[0] || null);

/**
 * alvo: { geo: <GeoJSON em EPSG:4674, texto>, lon, lat, idLote: número ou null }
 * Devolve o corpo da resposta ou lança { status, message }.
 */
async function montarMemorial(ibge, alvo, opcoes) {
  const erro = (status, message) => Object.assign(new Error(message), { status });
  const utm = M.fusoUTM(alvo.lon, alvo.lat);
  if (!utm) throw erro(422, 'polígono fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)');
  const G = 'extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($2), 4674)';
  const raio = c => `LEAST(0.003, GREATEST(${c}, 2.4 * GREATEST(extensions.ST_XMax(a.g) - extensions.ST_XMin(a.g), extensions.ST_YMax(a.g) - extensions.ST_YMin(a.g))))`;

  const proprio = await db.query(
    `SELECT extensions.ST_AsGeoJSON(extensions.ST_Transform(${G}, $1::int), 4)::json AS g`, [utm.epsg, alvo.geo]);
  const principal = M.anelPrincipal(proprio.rows[0].g);
  if (!principal) throw erro(422, 'não há polígono válido para o memorial');

  const viz = await db.query(
    `SELECT v.id, v.inscricao, v.cod_lote,
            extensions.ST_AsGeoJSON(extensions.ST_Transform(v.geom, $3::int), 4)::json AS g,
            extensions.ST_Contains(a.g, extensions.ST_PointOnSurface(v.geom)) AS dentro,
            extensions.ST_Intersects(v.geom, a.g) AND extensions.ST_Area(extensions.ST_Intersection(v.geom, a.g)) > 5e-11 AS sobrepoe   -- mais de ~0,5 m² em comum
       FROM cad_lotes v, (SELECT ${G} AS g) a
      WHERE v.cod_ibge = $1 AND ($4::bigint IS NULL OR v.id <> $4::bigint)
        AND v.geom OPERATOR(extensions.&&) extensions.ST_Expand(a.g, ${raio('0.0006')})
      LIMIT 1500`, [ibge, alvo.geo, utm.epsg, alvo.idLote]);
  const eix = await db.query(
    `SELECT e.id, e.nome, extensions.ST_AsGeoJSON(extensions.ST_Transform(e.geom, $3::int), 2)::json AS g
       FROM cad_logradouros e, (SELECT ${G} AS g) a
      WHERE e.cod_ibge = $1
        AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(a.g, ${raio('0.0009')})
      LIMIT 600`, [ibge, alvo.geo, utm.epsg]);

  // da camada auxiliar não entram o polígono que está dentro do descrito nem o que o contém (ex.: a gleba de que ele faz parte)
  const aux = await auxiliarDe(ibge), usaAux = !!(aux && aux.vale);
  const auxiliares = !usaAux ? [] : (await db.query(
    `SELECT left(btrim(f.propriedades ->> $5), 200) AS nome, extensions.ST_AsGeoJSON(extensions.ST_Transform(f.geom, $3::int), 4)::json AS g
       FROM cam_feicoes f, (SELECT ${G} AS g) a
      WHERE f.cod_ibge = $1 AND f.camada_id = $4 AND f.geom OPERATOR(extensions.&&) extensions.ST_Expand(a.g, ${raio('0.0006')})
        AND btrim(coalesce(f.propriedades ->> $5, '')) <> '' AND extensions.ST_Dimension(f.geom) > 0
        AND NOT (extensions.ST_Dimension(f.geom) = 2 AND (extensions.ST_Contains(a.g, extensions.ST_PointOnSurface(f.geom)) OR extensions.ST_Contains(f.geom, extensions.ST_PointOnSurface(a.g))))
      LIMIT 1500`, [ibge, alvo.geo, utm.epsg, aux.vetorial_id, aux.campo])).rows.map(r => ({ rotulo: r.nome, geom: r.g }));

  const per = M.perimetro(principal.anel, opcoes);
  const areaBase = Math.abs(M.areaAssinada(M.semRepeticao(principal.anel)));     // polígono como foi recebido
  // lote que fica DENTRO do polígono descrito (ex.: os lotes de origem de uma unificação) não é confrontante
  const todos = viz.rows.map(v => ({ id: Number(v.id), rotulo: rotuloLote(v), curto: v.cod_lote || '', geom: v.g, dentro: v.dentro, sobrepoe: v.sobrepoe }));
  const vizinhos = todos.filter(v => !v.dentro);
  const eixos = eix.rows.map(e => ({ id: Number(e.id), nome: e.nome, geom: e.g }));
  const confs = M.confrontantes(per, vizinhos, eixos, { auxiliares, alcanceAuxiliar: usaAux ? aux.alcance_m : 0, auxiliarAntes: usaAux && aux.antes_dos_lotes });

  const geo = await db.query(
    `SELECT t.i, extensions.ST_X(p.g) AS lon, extensions.ST_Y(p.g) AS lat
       FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS t(e, n, i),
            LATERAL (SELECT extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(t.e, t.n), $3::int), 4674) AS g) p
      ORDER BY t.i`, [per.vertices.map(v => v.e), per.vertices.map(v => v.n), utm.epsg]);
  per.vertices.forEach((v, i) => { v.lat = geo.rows[i].lat; v.lon = geo.rows[i].lon; });

  const avisos = ['Confrontantes identificados automaticamente a partir da base cadastral carregada no sistema: conferir antes de usar em documento oficial.'];
  if (aux && !aux.vale) avisos.push('A camada auxiliar de confrontantes (' + aux.nome + ') foi excluída ou voltou a rascunho, e não foi usada.');
  const deAux = new Set(confs.flatMap(c => c.itens.filter(i => i.tipo === 'auxiliar').map(i => i.rotulo)));
  if (deAux.size) avisos.push(deAux.size + (deAux.size === 1 ? ' confrontante veio' : ' confrontantes vieram') + ' da camada auxiliar “' + aux.nome + '”.');
  if (!todos.length && !eixos.length && !deAux.size) avisos.push('Não há lotes nem eixos de logradouro do cadastro perto deste polígono: os confrontantes precisam ser informados à parte.');
  const nSobre = todos.filter(v => v.sobrepoe).length;
  if (nSobre && alvo.idLote == null) avisos.push('O polígono se sobrepõe a ' + nSobre + (nSobre === 1 ? ' lote' : ' lotes') + ' do cadastro (' + todos.filter(v => v.dentro).length +
    ' com o centro dentro dele). Onde a divisa corta lotes em vez de acompanhá-los, o lado sai sem confrontante.');
  if (principal.partes > 1) avisos.push('O polígono tem ' + principal.partes + ' partes; o memorial descreve a maior delas.');
  if (principal.furos > 0) avisos.push('O polígono tem área interna excluída (furo), que não é descrita neste memorial.');
  const semBase = confs.filter(c => c.semBase).length;
  if (semBase) avisos.push(semBase + (semBase === 1 ? ' lado ficou' : ' lados ficaram') + ' sem confrontante identificado na base.');
  if (per.removidosColineares) avisos.push(per.removidosColineares + (per.removidosColineares === 1 ? ' vértice colinear foi eliminado' : ' vértices colineares foram eliminados') + ' da descrição (tolerância de ' + M.num(opcoes.tolColinear * 100, 1) + ' cm).');
  if (Math.abs(per.area - areaBase) >= 0.005)
    avisos.push('Sem os vértices colineares, a área descrita difere ' + M.num(Math.abs(per.area - areaBase), 2) + ' m² da área do polígono de origem (' + M.num(areaBase, 2) + ' m²).');

  const usados = new Set(); confs.forEach(c => c.itens.forEach(i => { if (i.tipo === 'lote') usados.add(i.id); }));
  return {
    municipio: await municipioDe(ibge),
    src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S', meridianoCentral: utm.meridianoCentral },
    opcoes,
    area_m2: per.area, perimetro_m: per.perimetro, area_base_m2: areaBase,
    vertices: per.vertices,
    lados: per.lados.map((s, i) => Object.assign({}, s, { confrontantes: confs[i].itens, confrontanteTxt: M.textoConfrontante(confs[i]) })),
    texto: M.texto(per, confs, utm),
    avisos,
    croqui: {
      vizinhos: todos.map(v => ({ id: v.id, curto: v.curto, confronta: usados.has(v.id), dentro: !!v.dentro, geom: v.geom })),
      eixos: eixos.map(e => ({ nome: e.nome, geom: e.geom })),
      auxiliares: auxiliares.filter(a => deAux.has(a.rotulo)).map(a => ({ nome: a.rotulo, geom: a.geom })),
    },
    geradoEm: new Date().toISOString(),
  };
}

/* GET /:ibge/lote/:id/memorial?sentido=horario|anti&inicio=norte|sul|leste|oeste|k&colineares=1|0&tolerancia=&prefixo=P&primeiro=1 */
router.get('/:ibge/lote/:id/memorial', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10);
  if (!(id > 0)) return res.status(400).json({ erro: 'lote inválido' });
  try {
    const l = await carregarLote(ibge, id);
    if (!l) return res.status(404).json({ erro: 'lote não encontrado' });
    const g = await db.query(`SELECT extensions.ST_AsGeoJSON(geom, 12) AS g FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, id]);
    const corpo = await montarMemorial(ibge, { geo: g.rows[0].g, lon: l.lon, lat: l.lat, idLote: id }, lerOpcoes(req.query));
    corpo.lote = { id: Number(l.id), inscricao: l.inscricao, cod_lote: l.cod_lote, quadra: await quadraDoLote(ibge, id) };
    res.json(corpo);
  } catch (e) { if (e && e.status) return res.status(e.status).json({ erro: e.message }); falha(res, e); }
});

/* GET e PUT /:ibge/memorial/auxiliar (admin) — a camada auxiliar de confrontantes · corpo: { vetorial_id, campo, alcance_m, antes_dos_lotes }, ou { vetorial_id: null } para deixar de usar */
router.get('/:ibge/memorial/auxiliar', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    if (!(await temTabela('mem_confrontantes'))) return res.status(503).json({ erro: 'a camada auxiliar de confrontantes ainda não foi habilitada neste ambiente' });
    const mun = await require('../camadasConsulta').camadasMun(req, ibge);
    res.set('Cache-Control', 'no-store').json({ auxiliar: await auxiliarDe(ibge), camadas: [...mun.values()].filter(c => c.estado !== 'rascunho' && c.geometria !== 'ponto').map(c => ({ id: Number(c.id), nome: c.nome, campos: c.campos || [] })) });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/memorial/auxiliar', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const b = req.body || {}, ruim = m => res.status(400).json({ erro: m });
  try {
    if (!(await temTabela('mem_confrontantes'))) return res.status(503).json({ erro: 'a camada auxiliar de confrontantes ainda não foi habilitada neste ambiente' });
    if (b.vetorial_id == null || b.vetorial_id === '') { await db.query('DELETE FROM mem_confrontantes WHERE cod_ibge = $1', [ibge]); return res.json({ ok: true, auxiliar: null }); }
    const c = (await require('../camadasConsulta').camadasMun(req, ibge)).get('mun:' + b.vetorial_id), alcance = Number(String(b.alcance_m == null || b.alcance_m === '' ? 1 : b.alcance_m).replace(',', '.'));
    if (!c || c.estado === 'rascunho' || c.geometria === 'ponto') return ruim('escolha uma camada de linhas ou polígonos deste município, que não seja rascunho');
    if (!(c.campos || []).includes(b.campo)) return ruim('escolha o campo com o nome do confrontante');
    if (!(alcance >= 0.05 && alcance <= 50)) return ruim('a distância até a divisa tem de ser de 0,05 a 50 m');
    await db.query(`INSERT INTO mem_confrontantes (cod_ibge, vetorial_id, campo, alcance_m, antes_dos_lotes, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (cod_ibge) DO UPDATE SET vetorial_id = excluded.vetorial_id, campo = excluded.campo, alcance_m = excluded.alcance_m, antes_dos_lotes = excluded.antes_dos_lotes,
        atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [ibge, Number(c.id), b.campo, alcance, b.antes_dos_lotes !== false, req.usuario.email]);
    res.json({ ok: true, auxiliar: await auxiliarDe(ibge) });
  } catch (e) { falha(res, e); }
});

/* POST /:ibge/memorial — memorial de um polígono enviado (gleba, lote desenhado, unificação, parte de um desmembramento).
 * Corpo: { geometria: <Polygon|MultiPolygon em graus, SIRGAS 2000/WGS 84>, nome, opcoes: { ...as mesmas do GET } } */
router.post('/:ibge/memorial', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {}, g = c.geometria;
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates))
    return res.status(400).json({ erro: 'envie um polígono (Polygon ou MultiPolygon) em graus' });
  const pts = g.coordinates.flat(g.type === 'Polygon' ? 1 : 2);
  if (pts.length < 4 || pts.length > 5000 || pts.some(p => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) ||
      p[0] < -180 || p[0] > 180 || p[1] < -90 || p[1] > 90))
    return res.status(400).json({ erro: 'polígono inválido: use longitude e latitude em graus, com 3 a 5.000 vértices' });
  const limpa = { type: g.type, coordinates: g.type === 'Polygon' ? g.coordinates.map(r => r.map(p => [p[0], p[1]]))
                                                                  : g.coordinates.map(pl => pl.map(r => r.map(p => [p[0], p[1]]))) };
  try {
    const geo = JSON.stringify(limpa);
    const v = await db.query(
      `SELECT extensions.ST_IsValid(a.g) AS valido, extensions.ST_X(extensions.ST_PointOnSurface(a.g)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(a.g)) AS lat
         FROM (SELECT extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($1), 4674) AS g) a`, [geo]);
    if (!v.rows[0] || !v.rows[0].valido) return res.status(422).json({ erro: 'o polígono se cruza ou está aberto; corrija o desenho antes de gerar o memorial' });
    const corpo = await montarMemorial(ibge, { geo, lon: v.rows[0].lon, lat: v.rows[0].lat, idLote: null }, lerOpcoes(c.opcoes));
    corpo.lote = null;
    corpo.imovel = { nome: String(c.nome || '').trim().slice(0, 120) || 'Polígono desenhado' };
    res.json(corpo);
  } catch (e) {
    if (e && e.status) return res.status(e.status).json({ erro: e.message });
    if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(422).json({ erro: 'geometria inválida' });
    falha(res, e);
  }
});

/* POST /:ibge/importar — perfil admin.
 * Corpo: { camada, src, origem, substituir, campos: { <coluna>: <nome no arquivo> }, feicoes: [{ geometry, properties }] }
 * O corpo grande é lido só depois de conferir o perfil (ver index.js). */
router.post('/:ibge/importar', exigirAdmin, express.json({ limit: '8mb' }), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {};
  const def = CAMADAS[c.camada];
  if (!def) return res.status(400).json({ erro: 'camada inválida (' + NOMES_CAMADAS + ')' });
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
      const tipos = def.campos.map(k => k + ' ' + ((def.tipos || {})[k] || 'text')).join(', ');       // colunas que não são texto (ex.: valor do m² da seção) vêm com o tipo delas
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

/* ══ EDIÇÃO DO CADASTRO COM HISTÓRICO (F113–F115) ═════════════════════════
 * Toda gravação exige perfil admin e motivo, e registra em cad_historico o estado antes e depois.
 * Tabela: docs/migracoes/2026-12-17_cadastro_historico.sql — sem ela, nada é gravado (503). */
const crypto = require('node:crypto');
const GEOM_ENTRADA = (p, extrai) =>
  `extensions.ST_Multi(extensions.ST_CollectionExtract(extensions.ST_MakeValid(extensions.ST_SetSRID(extensions.ST_Force2D(extensions.ST_GeomFromGeoJSON(${p})), 4674)), ${extrai}))`;
const estadoSQL = (def, alias) =>
  `jsonb_build_object(${def.campos.map(k => `'${k}', ${alias}.${k}`).join(', ')}, 'atributos', ${alias}.atributos, 'origem', ${alias}.origem, 'geom', extensions.ST_AsGeoJSON(${alias}.geom, 12)::jsonb)`;

function motivoDe(req, res) {
  const m = String((req.body && req.body.motivo) || '').trim().slice(0, 500);
  if (m.length < 5) { res.status(400).json({ erro: 'informe o motivo da alteração (pelo menos 5 caracteres)' }); return null; }
  return m;
}
/** por que a geometria não serve para a camada (texto), ou null se serve */
function motivoGeometria(g, def) {
  if (!g || typeof g.type !== 'string' || !Array.isArray(g.coordinates)) return 'sem geometria';
  if (!(def.extrai === 3 ? /^(Multi)?Polygon$/ : /^(Multi)?LineString$/).test(g.type))
    return 'geometria do tipo ' + g.type + '; esta camada aceita só ' + (def.extrai === 3 ? 'polígonos' : 'linhas');
  let pts; try { pts = g.coordinates.flat(g.type === 'LineString' ? 0 : g.type === 'MultiPolygon' ? 2 : 1); } catch (_) { return 'coordenadas malformadas'; }
  if (pts.length < 2) return 'geometria com menos de 2 vértices';
  if (pts.length > 20000) return 'mais de 20.000 vértices (' + pts.length + ')';
  if (!pts.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return 'coordenadas malformadas';
  if (!pts.every(p => p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90)) return 'coordenadas fora da faixa de graus (o arquivo precisa estar em graus, ou ser reprojetado)';
  return null;
}
const geometriaOk = (g, def) => motivoGeometria(g, def) == null;
function camposDe(def, props) {
  const out = {}; props = props || {};
  def.campos.forEach(k => { const v = props[k]; out[k] = v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, 300); });
  return out;
}
/** roda fn(q) numa transação; devolve o que fn devolver */
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}
function falhaEdicao(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cad_historico"/.test(e.message || ''))
    return res.status(503).json({ erro: 'o histórico do cadastro ainda não foi instalado neste ambiente; nada foi gravado' });
  if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(422).json({ erro: 'geometria inválida' });
  falha(res, e);
}
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const registrar = (q, ibge, camada, id, operacao, motivo, u, grupo, antes, depois) => q(
  `INSERT INTO cad_historico (cod_ibge, camada, feicao_id, operacao, motivo, usuario_id, usuario_email, grupo, antes, depois)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb)`,
  [ibge, camada, id, operacao, motivo, u && u.id, u && u.email, grupo, antes == null ? null : JSON.stringify(antes), depois == null ? null : JSON.stringify(depois)]);

/* POST /:ibge/feicoes — inclui feições; "substitui" retira, na mesma ação, as feições de origem (unificação, desmembramento).
 * Corpo: { camada, motivo, feicoes: [{ geometry (graus), properties }], substitui: [ids] } */
router.post('/:ibge/feicoes', PERM.exigirPermissao(req => 'edicao:' + String((req.body || {}).camada || '')), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {}, def = CAMADAS[c.camada];
  if (!def) return res.status(400).json({ erro: 'camada inválida (' + NOMES_CAMADAS + ')' });
  const motivo = motivoDe(req, res); if (motivo == null) return;
  if (!Array.isArray(c.feicoes) || !c.feicoes.length || c.feicoes.length > 200) return res.status(400).json({ erro: 'envie de 1 a 200 feições' });
  if (c.feicoes.some(f => !f || !geometriaOk(f.geometry, def))) return res.status(400).json({ erro: 'geometria inválida ou de tipo diferente do da camada (use graus)' });
  const sub = Array.isArray(c.substitui) ? [...new Set(c.substitui.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 200) : [];
  try {
    const r = await transacao(async q => {
      await q('SELECT 1 FROM cad_historico LIMIT 1');                       // sem histórico, não grava
      const grupo = crypto.randomUUID(), criadas = [], retiradas = [];
      for (const f of c.feicoes) {
        const campos = camposDe(def, f.properties); if (def.confere) def.confere(campos);
        const extras = {}; Object.keys(f.properties || {}).forEach(k => { if (!def.campos.includes(k) && !/^(cad_id|cad_origem|origem)$/.test(k)) extras[k] = f.properties[k]; });
        const ins = await q(
          `INSERT INTO ${def.tabela} AS t (cod_ibge, ${def.campos.join(', ')}, atributos, origem, geom)
           SELECT $1, ${def.campos.map((k, i) => '$' + (i + 5)).join(', ')}, $2::jsonb, $3, g.geom
             FROM (SELECT ${GEOM_ENTRADA('$4', def.extrai)} AS geom) g WHERE NOT extensions.ST_IsEmpty(g.geom)
           RETURNING t.id, ${estadoSQL(def, 't')} AS estado`,
          [ibge, JSON.stringify(extras), 'Edição no SGA', JSON.stringify(f.geometry), ...def.campos.map(k => campos[k])]);
        if (!ins.rows[0]) throw erroHttp(422, 'uma das geometrias ficou vazia depois da validação; nada foi gravado');
        await registrar(q, ibge, c.camada, ins.rows[0].id, 'inclusao', motivo, req.usuario, grupo, null, ins.rows[0].estado);
        criadas.push(Number(ins.rows[0].id));
      }
      for (const id of sub) {
        const d = await q(`DELETE FROM ${def.tabela} AS t WHERE t.cod_ibge = $1 AND t.id = $2 RETURNING ${estadoSQL(def, 't')} AS estado`, [ibge, id]);
        if (!d.rows[0]) throw erroHttp(409, 'a feição de origem ' + id + ' não existe mais no cadastro; nada foi gravado');
        await registrar(q, ibge, c.camada, id, 'exclusao', motivo, req.usuario, grupo, d.rows[0].estado, null);
        retiradas.push(id);
      }
      return { camada: c.camada, criadas, retiradas, grupo };
    });
    _resumo.delete(ibge);
    res.json(r);
  } catch (e) { falhaEdicao(res, e); }
});

/* PUT /:ibge/feicao/:camada/:id — altera dados e/ou geometria. Corpo: { motivo, properties?, geometry? } */
router.put('/:ibge/feicao/:camada/:id', PERM.exigirPermissao(req => 'edicao:' + req.params.camada), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const def = CAMADAS[req.params.camada], id = parseInt(req.params.id, 10), c = req.body || {};
  if (!def || !(id > 0)) return res.status(400).json({ erro: 'camada ou feição inválida' });
  const motivo = motivoDe(req, res); if (motivo == null) return;
  if (c.geometry != null && !geometriaOk(c.geometry, def)) return res.status(400).json({ erro: 'geometria inválida ou de tipo diferente do da camada (use graus)' });
  if (c.geometry == null && !c.properties) return res.status(400).json({ erro: 'nada para alterar' });
  try {
    const r = await transacao(async q => {
      await q('SELECT 1 FROM cad_historico LIMIT 1');
      const a = await q(`SELECT ${estadoSQL(def, 't')} AS estado, extensions.ST_AsGeoJSON(t.geom, 9) AS g9 FROM ${def.tabela} t WHERE t.cod_ibge = $1 AND t.id = $2 FOR UPDATE`, [ibge, id]);
      if (!a.rows[0]) throw erroHttp(404, 'feição não encontrada');
      const antes = a.rows[0].estado, campos = c.properties ? camposDe(def, Object.assign({}, antes, c.properties)) : null;
      if (campos && def.confere) def.confere(campos);
      const sets = ['atualizado_em = now()'], params = [ibge, id];
      if (campos) def.campos.forEach(k => { params.push(campos[k]); sets.push(k + ' = $' + params.length); });
      if (c.geometry != null) { params.push(JSON.stringify(c.geometry)); sets.push('geom = ' + GEOM_ENTRADA('$' + params.length, def.extrai)); }
      const u = await q(`UPDATE ${def.tabela} AS t SET ${sets.join(', ')} WHERE t.cod_ibge = $1 AND t.id = $2
                         RETURNING ${estadoSQL(def, 't')} AS estado, extensions.ST_IsEmpty(t.geom) AS vazia, extensions.ST_AsGeoJSON(t.geom, 9) AS g9`, params);
      if (u.rows[0].vazia) throw erroHttp(422, 'a geometria ficou vazia depois da validação; nada foi gravado');
      // Gravar os mesmos dados não é alteração: não entra no histórico (a transação é desfeita). A geometria é comparada
      // com 9 casas (cerca de 0,1 mm), a precisão em que o sistema a entrega; diferença menor que isso não é edição.
      const depois = u.rows[0].estado;
      const igual = def.campos.every(k => (antes[k] == null ? null : antes[k]) === (depois[k] == null ? null : depois[k])) && a.rows[0].g9 === u.rows[0].g9;
      if (igual) throw erroHttp(409, 'nada foi alterado: os dados informados são iguais aos que já estão no cadastro');
      await registrar(q, ibge, req.params.camada, id, 'alteracao', motivo, req.usuario, null, antes, depois);
      return { id, camada: req.params.camada };
    });
    _resumo.delete(ibge);
    res.json(r);
  } catch (e) { falhaEdicao(res, e); }
});

/* DELETE /:ibge/feicao/:camada/:id — exclui (o estado fica no histórico e pode ser restaurado). Corpo: { motivo } */
router.delete('/:ibge/feicao/:camada/:id', PERM.exigirPermissao(req => 'edicao:' + req.params.camada), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const def = CAMADAS[req.params.camada], id = parseInt(req.params.id, 10);
  if (!def || !(id > 0)) return res.status(400).json({ erro: 'camada ou feição inválida' });
  const motivo = motivoDe(req, res); if (motivo == null) return;
  try {
    await transacao(async q => {
      await q('SELECT 1 FROM cad_historico LIMIT 1');
      const d = await q(`DELETE FROM ${def.tabela} AS t WHERE t.cod_ibge = $1 AND t.id = $2 RETURNING ${estadoSQL(def, 't')} AS estado`, [ibge, id]);
      if (!d.rows[0]) throw erroHttp(404, 'feição não encontrada');
      await registrar(q, ibge, req.params.camada, id, 'exclusao', motivo, req.usuario, null, d.rows[0].estado, null);
    });
    _resumo.delete(ibge);
    res.json({ id, camada: req.params.camada, excluida: true });
  } catch (e) { falhaEdicao(res, e); }
});

/* GET /:ibge/historico?camada=&id=&limite= — alterações (sem as geometrias); login */
router.get('/:ibge/historico', PERM.exigirPermissao('auditoria'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const camada = CAMADAS[req.query.camada] ? req.query.camada : null, id = parseInt(req.query.id, 10) || null;
  const limite = Math.min(200, Math.max(1, parseInt(req.query.limite, 10) || 50));
  try {
    const novas = []; for (const k of CAMADAS_NOVAS) if (await temTabela(CAMADAS[k].tabela)) novas.push(k);   // a consulta só cita as tabelas mais novas quando elas existem
    const { rows } = await db.query(
      `SELECT h.id, h.camada, h.feicao_id, h.operacao, h.motivo, h.usuario_email, h.feito_em, h.grupo,
              coalesce(h.depois, h.antes) - 'geom' - 'atributos' AS dados,
              (h.antes IS NOT NULL) AS tem_antes, (h.depois IS NOT NULL) AS tem_depois,
              CASE h.camada WHEN 'lotes'   THEN EXISTS (SELECT 1 FROM cad_lotes x       WHERE x.cod_ibge = h.cod_ibge AND x.id = h.feicao_id)
                            WHEN 'quadras' THEN EXISTS (SELECT 1 FROM cad_quadras x     WHERE x.cod_ibge = h.cod_ibge AND x.id = h.feicao_id)
                            ${novas.map(k => `WHEN '${k}' THEN EXISTS (SELECT 1 FROM ${CAMADAS[k].tabela} x WHERE x.cod_ibge = h.cod_ibge AND x.id = h.feicao_id)`).join(' ')}
                            ELSE                EXISTS (SELECT 1 FROM cad_logradouros x WHERE x.cod_ibge = h.cod_ibge AND x.id = h.feicao_id) END AS existe
         FROM cad_historico h
        WHERE h.cod_ibge = $1 AND ($2::text IS NULL OR h.camada = $2) AND ($3::bigint IS NULL OR h.feicao_id = $3)
        ORDER BY h.feito_em DESC, h.id DESC LIMIT $4`, [ibge, camada, id, limite]);
    res.json({ instalado: true, itens: rows.map(r => Object.assign(r, { id: Number(r.id), feicao_id: Number(r.feicao_id) })) });
  } catch (e) {
    if (e && e.code === '42P01' && /"cad_historico"/.test(e.message || '')) return res.json({ instalado: false, itens: [] });
    falha(res, e);
  }
});

/* GET /:ibge/historico/:hid — uma alteração com o antes e o depois (dados e geometria); login */
router.get('/:ibge/historico/:hid', PERM.exigirPermissao('auditoria'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const hid = parseInt(req.params.hid, 10); if (!(hid > 0)) return res.status(400).json({ erro: 'registro inválido' });
  try {
    const { rows } = await db.query(
      `SELECT id, camada, feicao_id, operacao, motivo, usuario_email, feito_em, grupo, antes, depois FROM cad_historico WHERE cod_ibge = $1 AND id = $2`, [ibge, hid]);
    if (!rows[0]) return res.status(404).json({ erro: 'registro não encontrado' });
    res.json(Object.assign(rows[0], { id: Number(rows[0].id), feicao_id: Number(rows[0].feicao_id) }));
  } catch (e) { falhaEdicao(res, e); }
});

/* POST /:ibge/historico/:hid/restaurar — volta a feição ao estado de ANTES daquela alteração. Corpo: { motivo }
 *   alteração → regrava os dados e a geometria anteriores;  exclusão → recria a feição com o mesmo id;
 *   inclusão  → retira a feição incluída.  A restauração também fica no histórico. */
router.post('/:ibge/historico/:hid/restaurar', PERM.exigirPermissao('*edicao'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const hid = parseInt(req.params.hid, 10); if (!(hid > 0)) return res.status(400).json({ erro: 'registro inválido' });
  const motivo = motivoDe(req, res); if (motivo == null) return;
  try {   // a permissão é a de editar a camada do registro
    const cam = (await db.query(`SELECT camada FROM cad_historico WHERE cod_ibge = $1 AND id = $2`, [ibge, hid])).rows[0];
    if (cam && !(await PERM.pode(req, ibge, 'edicao:' + cam.camada))) return res.status(403).json({ erro: PERM.texto403('edicao:' + cam.camada) });
  } catch (e) { return falhaEdicao(res, e); }
  try {
    const r = await transacao(async q => {
      const h = await q(`SELECT camada, feicao_id, operacao, antes FROM cad_historico WHERE cod_ibge = $1 AND id = $2`, [ibge, hid]);
      if (!h.rows[0]) throw erroHttp(404, 'registro não encontrado');
      const { camada, operacao, antes } = h.rows[0], id = Number(h.rows[0].feicao_id), def = CAMADAS[camada];
      const at = await q(`SELECT ${estadoSQL(def, 't')} AS estado FROM ${def.tabela} t WHERE t.cod_ibge = $1 AND t.id = $2 FOR UPDATE`, [ibge, id]);
      const atual = at.rows[0] ? at.rows[0].estado : null;
      let depois = null;
      if (!antes) {                                                    // desfazer uma inclusão
        if (!atual) throw erroHttp(409, 'a feição incluída já não existe no cadastro');
        await q(`DELETE FROM ${def.tabela} WHERE cod_ibge = $1 AND id = $2`, [ibge, id]);
      } else {
        const campos = camposDe(def, antes), vals = def.campos.map(k => campos[k]);
        const base = [ibge, id, JSON.stringify(antes.atributos || {}), antes.origem || null, JSON.stringify(antes.geom)];
        const g = 'extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($5), 4674)';
        const u = atual
          ? await q(`UPDATE ${def.tabela} AS t SET ${def.campos.map((k, i) => k + ' = $' + (i + 6)).join(', ')}, atributos = $3::jsonb, origem = $4, geom = ${g}, atualizado_em = now()
                      WHERE t.cod_ibge = $1 AND t.id = $2 RETURNING ${estadoSQL(def, 't')} AS estado`, [...base, ...vals])
          : await q(`INSERT INTO ${def.tabela} AS t (id, cod_ibge, ${def.campos.join(', ')}, atributos, origem, geom) OVERRIDING SYSTEM VALUE
                     VALUES ($2, $1, ${def.campos.map((k, i) => '$' + (i + 6)).join(', ')}, $3::jsonb, $4, ${g}) RETURNING ${estadoSQL(def, 't')} AS estado`, [...base, ...vals]);
        depois = u.rows[0].estado;
      }
      await registrar(q, ibge, camada, id, 'restauracao', motivo + ' (restaura o estado anterior ao registro nº ' + hid + ', ' + operacao + ')', req.usuario, null, atual, depois);
      return { id, camada, restaurada: true, existe: !!depois };
    });
    _resumo.delete(ibge);
    res.json(r);
  } catch (e) { falhaEdicao(res, e); }
});

/* ══ EDIFICAÇÕES (unidades imobiliárias) — F134, F135, F136 ═══════════════════
 * A edificação pertence ao lote que contém o seu ponto interno (ligação espacial; acompanha unificações e desmembramentos).
 * Medidas no plano UTM do fuso da edificação. Área construída estimada = área de projeção × pavimentos.
 *   GET /:ibge/edificacao/:id            ficha (login)
 *   GET /:ibge/lote/:id/edificacoes      edificações de um lote (login)
 *   GET /:ibge/edificacoes?situacao=     lista para gestão e notificações, sem geometria (login)
 * Incluir, alterar, excluir e restaurar: rotas gerais /feicoes e /feicao, camada "edificacoes" (admin, com motivo e histórico). */
const COLS_EDIF = CAMADAS.edificacoes.campos.map(k => 'e.' + k).join(', ');
const edifSaida = r => {
  const o = { id: Number(r.id) }; CAMADAS.edificacoes.campos.forEach(k => { o[k] = r[k]; });
  const pav = r.pavimentos ? parseInt(r.pavimentos, 10) : 1, area = r.area == null ? null : Number(r.area);
  o.area_projecao_m2 = area == null ? null : Math.round(area * 100) / 100;
  o.area_construida_estimada_m2 = area == null ? null : Math.round(area * pav * 100) / 100;
  if (r.lon != null) { o.lon = Number(r.lon); o.lat = Number(r.lat); }
  return o;
};
const loteDaEdif = `(SELECT jsonb_build_object('id', l.id, 'cod_lote', l.cod_lote, 'inscricao', l.inscricao) FROM cad_lotes l
                      WHERE l.cod_ibge = e.cod_ibge AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom)) ORDER BY extensions.ST_Area(l.geom) LIMIT 1)`;

router.get('/:ibge/edificacao/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10); if (!(id > 0)) return res.status(400).json({ erro: 'edificação inválida' });
  try {
    const p = await db.query(`SELECT extensions.ST_X(c) AS lon, extensions.ST_Y(c) AS lat FROM (SELECT extensions.ST_PointOnSurface(geom) AS c FROM cad_edificacoes WHERE cod_ibge = $1 AND id = $2) t`, [ibge, id]);
    if (!p.rows[0]) return res.status(404).json({ erro: 'edificação não encontrada' });
    const utm = M.fusoUTM(Number(p.rows[0].lon), Number(p.rows[0].lat));
    if (!utm) return res.status(422).json({ erro: 'edificação fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });
    const { rows } = await db.query(
      `SELECT e.id, ${COLS_EDIF}, e.origem, e.criado_em, e.atualizado_em, extensions.ST_Area(g.u) AS area, extensions.ST_Perimeter(g.u) AS perimetro,
              $4::float8 AS lon, $5::float8 AS lat, ${loteDaEdif} AS lote, extensions.ST_AsGeoJSON(e.geom, 9)::json AS geometria,
              (SELECT extensions.ST_Area(extensions.ST_Intersection(g.u, extensions.ST_Transform(l.geom, $3::int)))
                 FROM cad_lotes l WHERE l.cod_ibge = e.cod_ibge AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom)) ORDER BY extensions.ST_Area(l.geom) LIMIT 1) AS area_no_lote
         FROM cad_edificacoes e, LATERAL (SELECT extensions.ST_Transform(e.geom, $3::int) AS u) g
        WHERE e.cod_ibge = $1 AND e.id = $2`, [ibge, id, utm.epsg, Number(p.rows[0].lon), Number(p.rows[0].lat)]);
    const r = rows[0], o = edifSaida(r), lote = r.lote ? { id: Number(r.lote.id), cod_lote: r.lote.cod_lote, inscricao: r.lote.inscricao } : null;
    const fora = r.area_no_lote == null ? null : Math.max(0, Number(r.area) - Number(r.area_no_lote));
    // seção (face de quadra): a de mesmo código que o campo "face de quadra"; sem código, a sugerida é a de maior testada do lote
    let secao = null, secaoSugerida = null;
    if (await temTabela('cad_secoes')) {
      const sx = x => ({ id: Number(x.id), codigo: x.codigo, logradouro: x.logradouro, quadra: x.quadra, valor_m2: x.valor_m2 == null ? null : Number(x.valor_m2) });
      if (o.face_quadra) {
        const a = await db.query(`SELECT id, codigo, logradouro, quadra, valor_m2 FROM cad_secoes WHERE cod_ibge = $1 AND upper(btrim(codigo)) = upper(btrim($2)) ORDER BY id LIMIT 2`, [ibge, o.face_quadra]);
        secao = a.rows.length === 1 ? sx(a.rows[0]) : a.rows.length > 1 ? { repetida: true, codigo: o.face_quadra } : { encontrada: false, codigo: o.face_quadra };
      } else if (lote) {
        const a = await db.query(
          `SELECT s.id, s.codigo, s.logradouro, s.quadra, s.valor_m2, x.t FROM cad_lotes l, cad_secoes s,
                  LATERAL (SELECT extensions.ST_Length(extensions.ST_Intersection(extensions.ST_Boundary(extensions.ST_Transform(l.geom, $3::int)),
                                  extensions.ST_Buffer(extensions.ST_Transform(s.geom, $3::int), 1.0, 'endcap=flat'))) AS t) x
            WHERE l.cod_ibge = $1 AND l.id = $2 AND s.cod_ibge = $1 AND s.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0002) AND x.t >= 1.0
            ORDER BY x.t DESC, s.id LIMIT 1`, [ibge, lote.id, utm.epsg]);
        if (a.rows[0]) secaoSugerida = Object.assign(sx(a.rows[0]), { testada_m: Math.round(Number(a.rows[0].t) * 100) / 100 });
      }
    }
    res.set('Cache-Control', 'no-store').json(Object.assign(o, { secao, secao_sugerida: secaoSugerida,
      cod_ibge: ibge, municipio: await municipioDe(ibge), origem: r.origem, criado_em: r.criado_em, atualizado_em: r.atualizado_em,
      perimetro_m: Math.round(Number(r.perimetro) * 100) / 100, lote, quadra: lote ? await quadraDoLote(ibge, lote.id) : null,
      area_fora_do_lote_m2: fora == null ? null : Math.round(fora * 100) / 100,
      src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S' }, geometria: r.geometria }));
  } catch (e) { falha(res, e); }
});

router.get('/:ibge/lote/:id/edificacoes', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10); if (!(id > 0)) return res.status(400).json({ erro: 'lote inválido' });
  try {
    const l = await carregarLote(ibge, id); if (!l) return res.status(404).json({ erro: 'lote não encontrado' });
    const utm = M.fusoUTM(Number(l.lon), Number(l.lat)); if (!utm) return res.status(422).json({ erro: 'lote fora dos fusos UTM atendidos' });
    const { rows } = await db.query(
      `SELECT e.id, ${COLS_EDIF}, extensions.ST_Area(extensions.ST_Transform(e.geom, $3::int)) AS area
         FROM cad_edificacoes e, cad_lotes l
        WHERE l.cod_ibge = $1 AND l.id = $2 AND e.cod_ibge = $1 AND e.geom OPERATOR(extensions.&&) l.geom
          AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom))
        ORDER BY e.unidade NULLS LAST, e.id LIMIT 500`, [ibge, id, utm.epsg]);
    const itens = rows.map(edifSaida);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, lote_id: id, edificacoes: itens,
      totais: { quantidade: itens.length, area_projecao_m2: Math.round(itens.reduce((s, x) => s + x.area_projecao_m2, 0) * 100) / 100,
                area_irregular_m2: Math.round(itens.filter(x => x.situacao === 'irregular').reduce((s, x) => s + x.area_construida_estimada_m2, 0) * 100) / 100 } });
  } catch (e) { falha(res, e); }
});

router.get('/:ibge/edificacoes', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const sit = req.query.situacao ? String(req.query.situacao) : null;
  if (sit && sit !== 'sem_situacao' && !SITUACOES_EDIF.includes(sit)) return res.status(400).json({ erro: 'situação inválida' });
  const limite = Math.min(2000, Math.max(1, parseInt(req.query.limite, 10) || 500));
  try {
    const utm = await epsgDoMunicipio(ibge); if (!utm) return res.status(422).json({ erro: 'município sem cadastro ou fora dos fusos UTM atendidos' });
    const { rows } = await db.query(
      `SELECT e.id, ${COLS_EDIF}, extensions.ST_Area(extensions.ST_Transform(e.geom, $2::int)) AS area,
              extensions.ST_X(extensions.ST_PointOnSurface(e.geom)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(e.geom)) AS lat, ${loteDaEdif} AS lote
         FROM cad_edificacoes e
        WHERE e.cod_ibge = $1 AND ($3::text IS NULL OR ($3::text = 'sem_situacao' AND e.situacao IS NULL) OR e.situacao = $3::text)
        ORDER BY e.atualizado_em DESC, e.id DESC LIMIT $4`, [ibge, utm.epsg, sit, limite + 1]);
    const cortado = rows.length > limite; if (cortado) rows.length = limite;
    const tot = await db.query(`SELECT coalesce(situacao, 'sem_situacao') AS s, count(*)::int AS n FROM cad_edificacoes WHERE cod_ibge = $1 GROUP BY 1`, [ibge]);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, cortado, por_situacao: Object.fromEntries(tot.rows.map(t => [t.s, t.n])),
      edificacoes: rows.map(r => Object.assign(edifSaida(r), { lote: r.lote ? { id: Number(r.lote.id), cod_lote: r.lote.cod_lote, inscricao: r.lote.inscricao } : null })) });
  } catch (e) { falha(res, e); }
});

/* ── consulta de lotes: por entorno (buffer) e por filtros — base da seleção no mapa e dos relatórios ─────────
 * POST /:ibge/consulta/lotes   (com login)
 * Corpo: { entorno: { geometry: <GeoJSON em graus: ponto, linha ou polígono, simples ou múltiplo>, raio: <m, 0 a 5000> },
 *          quadra, logradouro, alcance (m do eixo, padrão 25), areaMin, areaMax (m²), inscricao (início),
 *          geometria: true para devolver o contorno, limite (padrão 2000, máx. 5000) }
 * Pelo menos um critério é obrigatório. Medidas (área, perímetro, distância) no plano UTM do fuso do município. */
const TIPOS_ENTORNO = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);
const _epsgMun = new Map();
function posicoes(c, out, nivel) {          // junta as posições [lon, lat] de qualquer geometria; falha → null
  if (!Array.isArray(c) || nivel > 4) return null;
  if (typeof c[0] === 'number') { if (c.length < 2 || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return null; out.push(c); return out; }
  for (const x of c) if (!posicoes(x, out, nivel + 1)) return null;
  return out;
}
/** o entorno do pedido, conferido: { g (GeoJSON em texto), raio (m), lon, lat (de um vértice) }; lança { status: 400 } */
function lerEntorno(e) {
  const nao = m => { throw Object.assign(new Error(m), { status: 400 }); }, num = v => (v == null || v === '' ? 0 : Number(String(v).replace(',', '.')));
  const g = e && e.geometry, raio = num(e && e.raio), pts = g && TIPOS_ENTORNO.has(g.type) ? posicoes(g.coordinates, [], 0) : null;
  if (!pts || !pts.length || pts.length > 5000 || pts.some(p => p[0] < -180 || p[0] > 180 || p[1] < -90 || p[1] > 90)) nao('entorno inválido: informe um ponto, linha ou polígono em graus');
  if (!Number.isFinite(raio) || raio < 0 || raio > 5000) nao('raio do entorno deve ficar entre 0 e 5.000 m');
  if (!/Polygon$/.test(g.type) && !(raio > 0)) nao('para ponto ou linha, informe o raio do entorno (m)');
  // "Encostar" tem tolerância de 1 cm: a geometria chega arredondada (9 casas) e, com raio zero exato, vizinhos de divisa comum ficavam de fora
  return { g: JSON.stringify({ type: g.type, coordinates: g.coordinates }), raio: Math.max(raio, 0.01), lon: pts[0][0], lat: pts[0][1] };
}
async function epsgDoMunicipio(ibge) {
  if (_epsgMun.has(ibge)) return _epsgMun.get(ibge);
  const r = await db.query(
    `SELECT extensions.ST_X(c) AS lon, extensions.ST_Y(c) AS lat
       FROM (SELECT extensions.ST_Centroid(extensions.ST_Extent(geom)) AS c FROM cad_quadras WHERE cod_ibge = $1) t`, [ibge]);
  const u = r.rows[0] && r.rows[0].lon != null ? M.fusoUTM(Number(r.rows[0].lon), Number(r.rows[0].lat)) : null;
  if (u) _epsgMun.set(ibge, u);
  return u;
}
router.post('/:ibge/consulta/lotes', PERM.exigirPermissao('pesquisa'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {}, num = v => (v == null || v === '' ? null : Number(String(v).replace(',', '.')));
  const quadra = String(c.quadra || '').trim().slice(0, 80), rua = String(c.logradouro || '').trim().slice(0, 120), insc = String(c.inscricao || '').replace(/\D/g, '').slice(0, 40);
  const areaMin = num(c.areaMin), areaMax = num(c.areaMax), alcance = num(c.alcance) == null ? 25 : num(c.alcance);
  const limite = Math.min(5000, Math.max(1, parseInt(c.limite, 10) || 2000));
  let ent = null; if (c.entorno != null) try { ent = lerEntorno(c.entorno); } catch (e) { return res.status(400).json({ erro: e.message }); }
  if ([areaMin, areaMax].some(v => v != null && (!Number.isFinite(v) || v < 0))) return res.status(400).json({ erro: 'área mínima e máxima devem ser números em m²' });
  if (!Number.isFinite(alcance) || alcance < 0 || alcance > 200) return res.status(400).json({ erro: 'alcance do logradouro deve ficar entre 0 e 200 m' });
  if (!ent && !quadra && !rua && !insc && areaMin == null && areaMax == null)
    return res.status(400).json({ erro: 'informe um entorno ou pelo menos um filtro (quadra, logradouro, inscrição ou área)' });
  try {
    const utm = ent ? M.fusoUTM(ent.lon, ent.lat) : await epsgDoMunicipio(ibge);
    if (!utm) return res.status(422).json({ erro: 'área fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul) ou município sem cadastro' });
    const p = [ibge, utm.epsg], cond = [], n = v => { p.push(v); return '$' + p.length; };
    let dist = 'NULL::float8';
    if (ent) {
      const gj = n(ent.g), r = n(ent.raio), graus = n(ent.raio / 80000 + 0.00002);     // margem em graus só para o índice; a medida é no plano
      const alvo = `extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(${gj}), 4674)`;
      cond.push(`l.geom OPERATOR(extensions.&&) extensions.ST_Expand(${alvo}, ${graus}::float8)`);
      cond.push(`extensions.ST_DWithin(u.g, extensions.ST_Transform(${alvo}, $2::int), ${r}::float8)`);
      dist = `extensions.ST_Distance(u.g, extensions.ST_Transform(${alvo}, $2::int))`;
    }
    if (quadra) cond.push(`EXISTS (SELECT 1 FROM cad_quadras q WHERE q.cod_ibge = $1 AND lower(q.nome) = lower(${n(quadra)}) AND extensions.ST_Intersects(q.geom, pt.p))`);
    if (rua) {
      const nome = n(rua), al = n(alcance);
      cond.push(`EXISTS (SELECT 1 FROM cad_logradouros e WHERE e.cod_ibge = $1 AND e.nome IS NOT NULL
                   AND ${SEM_ACENTO.replace('%s', 'e.nome')} = ${SEM_ACENTO.replace('%s', nome)}
                   AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.003)
                   AND extensions.ST_DWithin(extensions.ST_Transform(e.geom, $2::int), u.g, ${al}::float8))`);
    }
    if (insc) cond.push(`l.inscricao LIKE ${n(insc + '%')}`);
    if (areaMin != null) cond.push(`extensions.ST_Area(u.g) >= ${n(areaMin)}::float8`);
    if (areaMax != null) cond.push(`extensions.ST_Area(u.g) <= ${n(areaMax)}::float8`);
    const geo = c.geometria ? ', extensions.ST_AsGeoJSON(l.geom, 9)::json AS geometria' : '';
    const { rows } = await db.query(
      `SELECT l.id, l.inscricao, l.cod_lote, extensions.ST_Area(u.g) AS area, extensions.ST_Perimeter(u.g) AS perimetro,
              extensions.ST_X(pt.p) AS lon, extensions.ST_Y(pt.p) AS lat, ${dist} AS dist,
              (SELECT q.nome FROM cad_quadras q WHERE q.cod_ibge = $1 AND extensions.ST_Intersects(q.geom, pt.p) ORDER BY q.id LIMIT 1) AS quadra${geo}
         FROM cad_lotes l
        CROSS JOIN LATERAL (SELECT extensions.ST_Transform(l.geom, $2::int) AS g) u
        CROSS JOIN LATERAL (SELECT extensions.ST_PointOnSurface(l.geom) AS p) pt
        WHERE l.cod_ibge = $1 AND ${cond.join(' AND ')}
        ORDER BY ${ent ? 'dist, ' : ''}quadra NULLS LAST, l.cod_lote NULLS LAST, l.id
        LIMIT ${n(limite + 1)}`, p);
    const truncado = rows.length > limite, itens = (truncado ? rows.slice(0, limite) : rows).map(r => Object.assign({
      id: Number(r.id), inscricao: r.inscricao, cod_lote: r.cod_lote, quadra: r.quadra, area_m2: Number(r.area), perimetro_m: Number(r.perimetro),
      lon: Number(r.lon), lat: Number(r.lat) }, ent ? { distancia_m: Number(r.dist) } : {}, c.geometria ? { geometria: r.geometria } : {}));
    res.json({ total: itens.length, truncado, limite, area_total_m2: itens.reduce((a, i) => a + i.area_m2, 0),
               src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S' }, itens });
  } catch (e) {
    if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(400).json({ erro: 'entorno inválido: geometria não reconhecida' });
    falha(res, e);
  }
});

module.exports = router;
module.exports._resumo = _resumo;
module.exports.CAMADAS = CAMADAS;
module.exports.DIVISOES = DIVISOES;
module.exports._temTabela = temTabela;
module.exports._epsgDoMunicipio = epsgDoMunicipio;
module.exports._falha = falha;
module.exports._valorM2 = valorM2;
// usados pela importação de arquivo para o cadastro (routes/importacao.js)
module.exports._h = { motivoGeometria, camposDe, GEOM_ENTRADA, estadoSQL, lerEntorno, registrar, transacao, falhaEdicao, motivoDe, ibgeDe, limparResumo: ibge => _resumo.delete(ibge) };
module.exports._estadoSQL = estadoSQL;                 // usado pela aplicação da numeração predial (routes/numeracao.js)
module.exports._reiniciarEdif = () => { Object.keys(_tem).forEach(k => delete _tem[k]); };   // só para os testes

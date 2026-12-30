/**
 * SGA — Geosserviços OGC do município: WMS e WFS (F031; Treze de Maio nº 39 a 41) · regras e documentos em server/ows.js · migração 2026-12-30_geosservicos.sql
 *
 *   GET /api/ows/:ibge?SERVICE=WMS&REQUEST=GetCapabilities | GetMap | GetFeatureInfo | GetLegendGraphic
 *   GET /api/ows/:ibge?SERVICE=WFS&REQUEST=GetCapabilities | DescribeFeatureType | GetFeature | ListStoredQueries | DescribeStoredQueries
 *   GET /api/ows/:ibge/config   (login, só administrador) o que está aberto e as camadas que podem ser · PUT { aberto, camadas } muda
 *
 * Quem lê:
 *   com a chave da API de integração (senha do acesso HTTP básico, com qualquer usuário, ou o cabeçalho X-SGA-Chave): as camadas do cadastro, com os campos da API de
 *   integração, e as camadas do município em estado "publicado";
 *   sem chave: só se o administrador abriu, só as camadas que ele escolheu, e delas só os campos que ele abriu ao público (F019).
 * Nunca saem proprietários, campos do BIC nem anexos.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const O = require('../ows');
const N = require('../integracao');
const A = require('../arquivosGeo');
const PUB = require('../publicoCadastro');
const CV = require('../camadasVetoriais');
const CAD = require('./cadastro');
const INT = require('./integracao')._h;

const X = 'extensions.', erroHttp = (status, message) => Object.assign(new Error(message), { status }), semTabela = e => e && e.code === '42P01';
/** as camadas do cadastro que saem: o desenho é o do mapa do SGA; lote e edificação, só de perto */
const DO_CADASTRO = {
  zonas:       { titulo: 'Zoneamento', geometria: 'poligono', estilo: { cor: '#6a1b9a', espessura: 2, preench: '#6a1b9a', opacPreench: 0.08 } },
  bairros:     { titulo: 'Bairros', geometria: 'poligono', estilo: { cor: '#00695c', espessura: 2, preench: null, traco: 'tracejada' } },
  quadras:     { titulo: 'Quadras', geometria: 'poligono', estilo: { cor: '#8d4a00', espessura: 2, preench: '#ffb74d', opacPreench: 0.04 } },
  lotes:       { titulo: 'Lotes', geometria: 'poligono', estilo: { cor: '#ad1457', espessura: 1, preench: '#f48fb1', opacPreench: 0.12 }, zmin: 14 },
  edificacoes: { titulo: 'Edificações', geometria: 'poligono', estilo: { cor: '#1f2a26', espessura: 1.5, preench: '#90a4ae', opacPreench: 0.55 }, zmin: 14 },
  logradouros: { titulo: 'Eixos de logradouro', geometria: 'linha', estilo: { cor: '#37474f', espessura: 2, traco: 'tracejada' } },
};
const CAMPOS = Object.assign({ bairros: ['nome', 'codigo'] }, N.CAMPOS), ROTULO = { sigla: 'Sigla', nome: 'Nome', codigo: 'Código', cod_lote: 'Código do lote', inscricao: 'Inscrição imobiliária', tipo: 'Tipo', situacao: 'Situação' };
const PADRAO_CAM = { cor: '#1f5fa8', espessura: 2, preench: '#1f5fa8', opacPreench: 0.2, raio: 6 };

/* ── camadas de quem pede ──────────────────────────────────────────────── */
async function config(ibge) {
  try { return (await db.query('SELECT aberto, camadas FROM geo_servicos WHERE cod_ibge = $1', [ibge])).rows[0] || { aberto: false, camadas: [] }; }
  catch (e) { if (semTabela(e)) return { aberto: false, camadas: [], falta: true }; throw e; }
}
async function atributosDe(tabela, ibge) {
  return (await db.query(`SELECT DISTINCT k FROM ${tabela}, LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(atributos) = 'object' THEN atributos ELSE '{}'::jsonb END) k WHERE cod_ibge = $1 ORDER BY k LIMIT 200`, [ibge])).rows.map(r => r.k);
}
/** sis: a chave usada, ou nulo (sem chave). As camadas saem na ordem de desenho: de baixo para cima */
async function camadasDe(ibge, sis, escolhidas) {
  const out = [];
  for (const [nome, d] of Object.entries(DO_CADASTRO)) {
    if (escolhidas && !escolhidas.includes(nome)) continue;
    const tabela = CAD.CAMADAS[nome].tabela; if (!(await CAD._temTabela(tabela))) continue;
    let cols = CAMPOS[nome], ats = [];
    if (sis) ats = sis.atributos ? await atributosDe(tabela, ibge) : [];
    else if (PUB.CAMADAS[nome]) { const p = await PUB.publicos(ibge, nome); cols = cols.filter(c => p.has(c)); ats = [...p].filter(c => c.startsWith('atributos.')).map(c => c.slice(10)); }
    const nx = O.nomesXml(ats, [...cols, 'geom']);
    out.push(Object.assign({ nome, tabela, onde: 't.cod_ibge = $1', chave: ibge, titulo: d.titulo, geometria: d.geometria, estilo: d.estilo, json: 'atributos', colunas: cols,
      campos: cols.map(c => ({ nome: c, rotulo: ((PUB.CAMADAS[nome] || {}).campos || {})[c] || ROTULO[c] || c })).concat(ats.map((k, i) => ({ nome: nx[i], rotulo: k, chave: k }))) }, O.escalas(d.zmin, null)));
  }
  let vs = [];
  try { vs = await require('./camadasVetoriais')._h.listar(ibge, ['publicado']); } catch (e) { if (!semTabela(e)) throw e; }
  for (const c of vs) {
    const nome = 'camada_' + c.id; if (escolhidas && !escolhidas.includes(nome)) continue;
    const chaves = (c.campos || []).map(x => (typeof x === 'string' ? x : x.nome)), nx = O.nomesXml(chaves, ['geom']), nomes = c.nomes_campos || {};
    out.push(Object.assign({ nome, tabela: 'cam_feicoes', onde: 't.camada_id = $1', chave: c.id, titulo: c.nome, resumo: c.descricao, geometria: c.geometria, json: 'propriedades', colunas: [], proprio: true,
      estilo: c.estilo_geral || Object.assign({}, PADRAO_CAM, c.cor ? { cor: c.cor, preench: c.cor } : null), estilosZoom: c.estilos_zoom, campos: chaves.map((k, i) => ({ nome: nx[i], rotulo: nomes[k] || k, chave: k })), caixa: c.area || null }, O.escalas(c.zoom_min, c.zoom_max)));
  }
  return out;
}
/** oeste, sul, leste, norte da camada, em graus */
async function comCaixas(cs) {
  for (const c of cs) if (!c.proprio) { const r = (await db.query(`SELECT ${X}ST_XMin(e) AS w, ${X}ST_YMin(e) AS s, ${X}ST_XMax(e) AS l, ${X}ST_YMax(e) AS n FROM (SELECT ${X}ST_Extent(t.geom) AS e FROM ${c.tabela} t WHERE ${c.onde}) x`, [c.chave])).rows[0]; c.caixa = r.w == null ? null : [r.w, r.s, r.l, r.n].map(Number); }
  return cs;
}
const colunas = c => [...c.colunas.map(k => 't.' + k), ...(c.campos.some(f => f.chave) ? ['t.' + c.json + ' AS j'] : [])].map(x => ', ' + x).join('');
const valores = (c, r) => Object.fromEntries(c.campos.map(f => { const v = f.chave === undefined ? r[f.nome] : (r.j || {})[f.chave]; return [f.nome, v != null && typeof v === 'object' ? JSON.stringify(v) : v]; }));

/* ── desenho ───────────────────────────────────────────────────────────── */
let desenhando = 0; const espera = [];
/** duas imagens por vez: o servidor é pequeno e o desenho usa processador */
async function comVez(faz) {
  if (desenhando >= 2) { if (espera.length >= 30) throw Object.assign(O.erro('NoApplicableCode', 'servidor ocupado: tente de novo em instantes'), { status: 503 }); await new Promise(ok => espera.push(ok)); } else desenhando++;
  try { return await faz(); } finally { const p = espera.shift(); if (p) p(); else desenhando--; }
}
function imagem() { try { return require('sharp'); } catch (_) { throw Object.assign(O.erro('NoApplicableCode', 'este servidor não tem o componente que desenha imagens (sharp)'), { status: 501 }); } }
async function linhasDe(m, c) {
  const [w, s, l, n] = m.caixa, sx = m.largura / (l - w), sy = m.altura / (n - s), F = 60;
  const { rows } = await db.query(`WITH q AS (SELECT ${X}ST_Expand(e, (${X}ST_XMax(e) - ${X}ST_XMin(e)) * 0.03) AS e FROM (SELECT ${`${X}ST_Envelope(${X}ST_Transform(${X}ST_Segmentize(${X}ST_MakeEnvelope($2, $3, $4, $5, $6::int), ($4::float8 - $2::float8) / 20), 4674))`} AS e) z),
     p AS (SELECT t.id, ${X}ST_Dimension(t.geom) AS dim, ${X}ST_ClipByBox2D(${X}ST_TransScale(${X}ST_Transform(t.geom, $6::int), -$2::float8, -$5::float8, $7::float8, $8::float8), ${X}ST_MakeEnvelope(${-F}, ${-m.altura - F}, ${m.largura + F}, ${F})::${X}box2d) AS g
             FROM ${c.tabela} t, q WHERE ${c.onde} AND t.geom OPERATOR(${X}&&) q.e ORDER BY t.id LIMIT ${O.MAX_DESENHO + 1})
     SELECT p.dim, CASE WHEN dim > 0 THEN ${X}ST_AsSVG(${X}ST_CollectionExtract(g, dim + 1), 0, 1) END AS d, CASE WHEN dim = 0 THEN (SELECT json_agg(json_build_array(round(${X}ST_X(k.geom)::numeric, 1), round(${X}ST_Y(k.geom)::numeric, 1))) FROM ${X}ST_DumpPoints(g) k) END AS pt${c.proprio ? ', e.estilo' : ''}
       FROM p${c.proprio ? ' LEFT JOIN cam_estilos e ON e.feicao_id = p.id' : ''} WHERE g IS NOT NULL AND NOT ${X}ST_IsEmpty(g) ORDER BY p.dim DESC, p.id`, [c.chave, w, s, l, n, m.srid, sx, sy]);
  if (rows.length > O.MAX_DESENHO) throw O.erro('NoApplicableCode', 'há feições demais nesta área na camada ' + c.titulo + ': aproxime o mapa');
  return rows.map(r => ({ dim: r.dim, d: r.d, pt: r.pt || [], estilo: r.estilo }));
}
async function mapa(p, cs, res) {
  const m = O.lerMapa(p, cs), sharp = imagem();
  const img = await comVez(async () => {
    const partes = []; for (const c of m.camadas) if (O.naEscala(c, m.escala)) partes.push({ camada: c, linhas: await linhasDe(m, c) });
    return sharp(Buffer.from(O.svg(m, partes)), { unlimited: true })[m.tipo](m.tipo === 'jpeg' ? { quality: 85 } : { compressionLevel: 6 }).toBuffer();
  });
  res.type(m.formato).send(img);
}
async function info(p, cs, res) {
  const m = O.lerInfo(p, cs), achadas = []; let resta = m.quantas;
  for (const c of m.camadas) {
    if (!resta || !O.naEscala(c, m.escala)) continue;
    const { rows } = await db.query(`WITH q AS (SELECT ${X}ST_Transform(${X}ST_MakeEnvelope($2, $3, $4, $5, $6::int), 4674) AS g) SELECT t.id, ${X}ST_AsGeoJSON(t.geom, 8, 0)::json AS g${colunas(c)} FROM ${c.tabela} t, q WHERE ${c.onde} AND t.geom OPERATOR(${X}&&) q.g AND ${X}ST_Intersects(t.geom, q.g) ORDER BY ${X}ST_Distance(t.geom, ${X}ST_Centroid(q.g)), t.id LIMIT $7`, [c.chave, ...m.area, m.srid, resta]);
    resta -= rows.length; if (rows.length) achadas.push({ camada: c, feicoes: rows.map(r => ({ id: r.id, g: r.g, valores: valores(c, r) })) });
  }
  if (m.formato === 'text/plain') return res.type('text/plain; charset=utf-8').send(O.infoTexto(achadas));
  res.json({ type: 'FeatureCollection', features: achadas.flatMap(({ camada, feicoes }) => feicoes.map(f => ({ type: 'Feature', id: camada.nome + '.' + f.id, geometry: f.g, properties: f.valores }))) });
}

/* ── WFS: feições ──────────────────────────────────────────────────────── */
/** a árvore do filtro em SQL: nome de coluna só da lista da camada; todo valor vai como parâmetro. Valor que é número se compara como número */
const NUMERO = "'^-?[0-9]{1,15}([.][0-9]{1,10})?$'";
function condicao(c, f, arg) {
  if (f.op === 'AND' || f.op === 'OR') return '(' + f.de.map(x => condicao(c, x, arg)).join(' ' + f.op + ' ') + ')';
  if (f.op === 'NOT') return '(' + condicao(c, f.de[0], arg) + ') IS NOT TRUE';
  if (f.op === 'ids') return 't.id = ANY(' + arg(f.ids) + '::bigint[])';
  if (f.op === 'area') { const e = `${X}ST_Transform(${X}ST_MakeEnvelope(${f.b.map(v => arg(v) + '::float8').join(', ')}, ${arg(f.srid)}::int), 4674)`; return `(t.geom OPERATOR(${X}&&) ${e} AND ${X}ST_Intersects(t.geom, ${e}))`; }
  const v = f.campo.chave === undefined ? 't.' + f.campo.nome + '::text' : `(t.${c.json}->>${arg(f.campo.chave)}::text)`;
  if (f.op === 'nulo') return v + ' IS NULL';
  const m = x => (f.caixa ? 'lower(' + x + ')' : x), texto = m(v) + ' ' + f.op + ' ' + m(arg(f.valor) + '::text');
  if (f.op === 'LIKE' || !/^-?\d{1,15}(\.\d{1,10})?$/.test(f.valor.trim())) return texto;
  return `CASE WHEN ${v} ~ ${NUMERO} THEN (${v})::numeric ${f.op} ${arg(f.valor.trim())}::numeric ELSE ${texto} END`;
}
async function feicoes(q) {
  const c = q.camada, par = [c.chave], onde = [c.onde], arg = v => '$' + par.push(v);
  if (q.ids.length) onde.push('t.id = ANY(' + arg(q.ids) + '::bigint[])');
  if (q.caixa) onde.push(condicao(c, { op: 'area', srid: q.caixa.srid, b: q.caixa.b }, arg));
  if (q.filtro) onde.push(condicao(c, q.filtro, arg));
  const W = onde.join(' AND '), total = (await db.query(`SELECT count(*)::int AS n FROM ${c.tabela} t WHERE ${W}`, par)).rows[0].n;
  if (q.soConta || !q.limite) return { total, feicoes: [] };
  if (q.arquivo && !q.parcial && total > q.limite) throw O.erro('OperationProcessingFailed', 'a camada tem ' + total + ' feições, mais que as ' + q.limite + ' de um arquivo: peça por partes, com BBOX ou com COUNT e STARTINDEX', 'outputformat');
  const casas = [4674, 4326].includes(q.srs.srid) ? 8 : 3, multi = ['poligono', 'linha'].includes(c.geometria) ? `${X}ST_Multi(t.geom)` : 't.geom', g = q.srs.srid === 4674 ? multi : `${X}ST_Transform(${multi}, ${arg(q.srs.srid)}::int)`;
  const saida = q.arquivo || q.formato === O.JSONF ? `${X}ST_AsGeoJSON(${q.srs.latLon ? `${X}ST_FlipCoordinates(${g})` : g}, ${casas}, 0)` : `replace(${X}ST_AsGML(3, ${g}, ${casas}, ${q.srs.latLon ? 20 : 4}), 'srsName="EPSG:${q.srs.srid}"', 'srsName="' || ${arg(q.srs.nome)}::text || '"')`;
  const { rows } = await db.query(`SELECT t.id, ${saida} AS g${colunas(c)} FROM ${c.tabela} t WHERE ${W} ORDER BY t.id LIMIT ${arg(q.limite)} OFFSET ${arg(q.inicio)}`, par);
  return { total, feicoes: rows.map(r => ({ id: r.id, g: r.g, valores: valores(c, r) })) };
}

/** o arquivo para baixar: nome sem acento, conteúdo e tipo */
function arquivo(q, fs) {
  const c = q.camada, nome = (O.nomesXml([c.titulo])[0] || c.nome).toLowerCase();
  if (q.formato === O.KMLF) return { nome: nome + '.kml', tipo: O.KMLF, corpo: Buffer.from(A.kml(c.titulo, q.campos, fs, c.estilo.cor)) };
  if (q.formato === O.CSVF) return { nome: nome + '.csv', tipo: 'text/csv; charset=utf-8', corpo: Buffer.from(A.csv(q.campos, fs)) };
  return { nome: nome + '_shp.zip', tipo: 'application/zip', corpo: A.shapefile(nome, q.campos, fs, q.srs.srid) };
}
/** o Express não aceita a barra sem aspas de "subtype=gml/3.1.1", que é como a norma e os programas escrevem: vai direto no cabeçalho */
const gmlPara = (res, tipo, texto) => { res.setHeader('Content-Type', tipo); res.send(Buffer.from(texto)); };

/* ── o endereço único ──────────────────────────────────────────────────── */
const porChave = N.limitador(600, 60000), porIp = N.limitador(300, 60000), ipDe = req => String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
const enderecoDe = req => { const h = String(req.get('host') || ''); return (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h) ? 'http://' : 'https://') + (/^[a-z0-9.-]+(:\d+)?$/i.test(h) ? h : 'localhost') + '/api/ows/' + req.params.ibge; };
async function quemPede(req, ibge) {
  if (req.headers.authorization || req.headers['x-sga-chave']) { const s = await INT.sistemaDe(req, ibge, porChave); return { sis: s, cs: await camadasDe(ibge, s) }; }
  const c = await config(ibge); if (!c.aberto) throw erroHttp(401, 'este município só atende com chave: use a chave da API de integração como senha, com qualquer usuário');
  const s = porIp(ipDe(req), Date.now()); if (s) throw Object.assign(erroHttp(429, 'pedidos demais: aguarde'), { espera: s });
  const pj = await require('../projeto').estado(ibge); if (pj && pj.status === 'inativo') throw erroHttp(403, 'o projeto deste município está inativo');
  return { sis: null, cs: await camadasDe(ibge, null, c.camadas) };
}
async function servico(req, ibge, sis) {
  let nome = null; try { nome = ((await db.query('SELECT nome FROM municipios WHERE cod_ibge = $1', [ibge])).rows[0] || {}).nome; } catch (e) { if (!semTabela(e)) throw e; }
  const m = nome || 'código IBGE ' + ibge;
  return { titulo: 'Geosserviços do Município — ' + m, resumo: 'Cadastro territorial e camadas publicadas do município, em SIRGAS 2000, pelo SGA.' + (sis ? '' : ' Acesso sem chave: só as camadas e os campos abertos ao público.'), url: enderecoDe(req), contato: 'Município — ' + m, restricoes: sis ? 'Acesso com chave, para ' + sis.sistema + '.' : null };
}
const FAZ = {
  WMS: {
    getcapabilities: async (p, cs, res, srv, v) => res.type(v === '1.1.1' ? 'application/vnd.ogc.wms_xml' : 'text/xml').send(O.capacidadesWms(v, await srv(), await comCaixas(cs))),
    getmap: (p, cs, res) => mapa(p, cs, res),
    getfeatureinfo: (p, cs, res) => info(p, cs, res),
    getlegendgraphic: async (p, cs, res) => res.type('png').send(await imagem()(Buffer.from(O.legenda(O.acharCamadas([p.layer || ''], cs, 'layer')[0]))).png().toBuffer()),
  },
  WFS: {
    getcapabilities: async (p, cs, res, srv, v) => res.type('text/xml').send(O.capacidadesWfs(v, await srv(), await comCaixas(cs))),
    describefeaturetype: async (p, cs, res, srv, v) => {
      const ns = (p.typenames || p.typename || '').split(',').map(x => x.trim().replace(/^\w+:/, '')).filter(Boolean), l = ns.map(n => { const c = cs.find(x => x.nome === n); if (!c) throw O.erro('InvalidParameterValue', 'camada desconhecida: ' + n.slice(0, 80), 'typenames'); return c; });
      const gml = /3\.?1/.test(p.outputformat || '') || (v === '1.1.0' && !/3\.?2/.test(p.outputformat || '')) ? O.GML31 : O.GML32; gmlPara(res, gml, O.esquema(gml, l.length ? l : cs));
    },
    getfeature: async (p, cs, res, srv, v, req) => {
      const q = O.lerFeicoes(p, cs, v), pesado = q.arquivo || q.limite > O.MAX_FEICOES; let r;
      if (pesado) { r = await comVez(async () => { const x = await feicoes(q); if (q.arquivo && !q.soConta) x.arquivo = arquivo(q, x.feicoes.map(f => Object.assign(f, { g: f.g && JSON.parse(f.g) }))); return x; }); } else r = await feicoes(q);
      const agora = new Date().toISOString(), url = enderecoDe(req);
      if (r.arquivo) return res.set({ 'Content-Type': r.arquivo.tipo, 'Content-Disposition': 'attachment; filename="' + r.arquivo.nome + '"' }).send(r.arquivo.corpo);
      if (q.umaSo && !r.feicoes.length) throw O.erro('NotFound', 'feição não encontrada', 'id');
      if (q.formato === O.JSONF) return res.type('application/json; charset=utf-8').send(JSON.stringify(O.colecaoJson(q, r, agora)));
      const seg = q.inicio + r.feicoes.length, prox = !q.soConta && !q.ids.length && r.feicoes.length && seg < r.total ? url + '?' + new URLSearchParams(Object.assign({}, p, { startindex: seg, count: q.limite })) : null;
      gmlPara(res, q.formato, O.colecaoGml(v, q, r, url, prox, agora));
    },
    liststoredqueries: async (p, cs, res) => res.type('text/xml').send(O.consultas(false, cs)),
    describestoredqueries: async (p, cs, res) => res.type('text/xml').send(O.consultas(true, cs)),
  },
};
router.get('/:ibge', async (req, res) => {
  const p = O.kvp(req.query), op = (p.request || '').toLowerCase(), serv = (p.service || (['getmap', 'getfeatureinfo', 'getlegendgraphic'].includes(op) ? 'WMS' : '')).toUpperCase() === 'WFS' ? 'WFS' : 'WMS'; let v = serv === 'WMS' ? O.versaoWms(p) : p.version === '1.1.0' ? '1.1.0' : '2.0.0';
  try {
    if (!/^\d{7}$/.test(req.params.ibge)) throw erroHttp(400, 'código IBGE inválido');
    const ibge = Number(req.params.ibge), { sis, cs } = await quemPede(req, ibge); res.set({ 'Cache-Control': sis ? 'no-store' : 'public, max-age=60', Vary: 'Authorization, X-SGA-Chave' });
    if (p.service && !/^(wms|wfs)$/i.test(p.service)) throw O.erro('InvalidParameterValue', 'SERVICE tem de ser WMS ou WFS', 'service');
    if (!p.service && (serv === 'WFS' || !FAZ.WMS[op] || op === 'getcapabilities')) throw O.erro('MissingParameterValue', 'informe SERVICE=WMS ou SERVICE=WFS', 'service');
    if (serv === 'WFS') v = O.versaoWfs(p);
    const faz = Object.hasOwn(FAZ[serv], op) && FAZ[serv][op]; if (!faz) throw O.erro(serv === 'WMS' ? 'OperationNotSupported' : op ? 'OperationNotSupported' : 'MissingParameterValue', op ? 'operação não atendida: ' + p.request.slice(0, 60) : 'informe REQUEST', 'request');
    await faz(p, cs, res, () => servico(req, ibge, sis), v, req);
  } catch (e) {
    if (!e.ows && !e.status) { console.error('[ows]', e && e.message); e = { ows: true, codigo: 'NoApplicableCode', message: 'falha ao atender o pedido', status: 500 }; }
    if (e.status === 401) res.set('WWW-Authenticate', 'Basic realm="SGA", charset="UTF-8"'); if (e.espera) res.set('Retry-After', String(e.espera));
    const x = O.excecao(serv, v, e); res.status(x.status).set({ 'Cache-Control': 'no-store', 'Content-Type': x.tipo + '; charset=utf-8' }).send(x.corpo);
  }
});

/* ── o que sai sem chave ───────────────────────────────────────────────── */
const adm = fn => [exigirAdmin, async (req, res) => {
  try { if (!/^\d{7}$/.test(req.params.ibge)) throw erroHttp(400, 'código IBGE inválido'); res.set('Cache-Control', 'no-store'); await fn(req, res, Number(req.params.ibge)); }
  catch (e) { if (e.status) return res.status(e.status).json({ erro: e.message }); if (semTabela(e)) return res.status(503).json({ erro: 'a abertura dos geosserviços ainda não foi habilitada neste ambiente' }); console.error('[ows]', e.message); res.status(500).json({ erro: 'falha ao atender o pedido' }); }
}];
async function situacao(req, ibge) {
  const c = await config(ibge), cs = await camadasDe(ibge, null);
  return { habilitado: !c.falta, aberto: c.aberto, endereco: enderecoDe(req), camadas: cs.map(x => ({ nome: x.nome, titulo: x.titulo, aberta: c.camadas.includes(x.nome), campos: x.campos.map(f => f.rotulo) })) };
}
router.get('/:ibge/config', adm(async (req, res, ibge) => res.json(await situacao(req, ibge))));
router.put('/:ibge/config', adm(async (req, res, ibge) => {
  const b = req.body || {}; if (typeof b.aberto !== 'boolean' || !Array.isArray(b.camadas)) throw erroHttp(400, 'informe aberto (verdadeiro ou falso) e a lista de camadas');
  const ha = new Set((await camadasDe(ibge, null)).map(c => c.nome)), cs = [...new Set(b.camadas)]; for (const c of cs) if (!ha.has(c)) throw erroHttp(400, 'camada desconhecida ou não publicada: ' + String(c).slice(0, 60));
  if (b.aberto && !cs.length) throw erroHttp(400, 'escolha ao menos uma camada para abrir');
  await db.query(`INSERT INTO geo_servicos (cod_ibge, aberto, camadas, atualizado_por_email) VALUES ($1, $2, $3, $4) ON CONFLICT (cod_ibge) DO UPDATE SET aberto = excluded.aberto, camadas = excluded.camadas, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [ibge, b.aberto, cs, req.usuario.email ? String(req.usuario.email).toLowerCase() : null]);
  res.json(await situacao(req, ibge));
}));

module.exports = router;
module.exports._h = { camadasDe, comCaixas, config, enderecoDe, porIp, ipDe };

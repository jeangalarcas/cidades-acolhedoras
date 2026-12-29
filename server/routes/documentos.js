/**
 * SGA — Modelos de documento e emissão em PDF (F125, F126 e F127: Luiziana nº 333 a 347; Treze de Maio nº 300 a 311) · regras em server/documentos.js e PDF em
 * server/documentoPdf.js · tabelas da migração 2026-12-29_modelos_documento.sql (sem ela, 503).
 *
 * /api/documentos/:ibge (login):
 *   GET    /botoes?camada               pesquisa · os modelos ativos da camada, na ordem: [{ id, nome, botao }]
 *   POST   /emitir                      pesquisa · { modelo_id, feicao_id } → { pdf (base64), nome, avisos }
 *   GET    /editor                      configuracao · os modelos, as camadas com os campos, as imagens e as opções do editor
 *   GET, PUT, DELETE /modelo/:id · POST /modelos · PUT /ordem { camada, ids }      configuracao · o PUT leva a versão que a pessoa abriu
 *   POST   /previa                      configuracao · { camada, layout, apos? } → o PDF com a feição seguinte a "apos", sem gravar nada
 *   POST   /imagens (multipart: arquivo) · DELETE /imagem/:id                      configuracao
 * /api/publico/:ibge (aceite dos termos): GET /documentos?camada · GET /documento/:id/feicao/:fid
 *
 * Os campos são os mesmos da ficha (server/camadasConsulta.js): dado pessoal do BIC não entra em modelo nenhum. O modelo público só usa campo aberto ao público, e isso é
 * conferido ao gravar e de novo a cada emissão, porque o município pode fechar um campo depois.
 */
const express = require('express');
const router = express.Router(), publico = express.Router();
const db = require('../db');
const envio = require('../envio');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const T = require('../termos');
const PUB = require('../publicoCadastro');
const { fusoUTM } = require('../cadastroMemorial');
const { camadasMun, camposReais, camadasComCampos, origemDe } = require('../camadasConsulta');
const D = require('../documentos');
const { gerar, escalaDe } = require('../documentoPdf');
const { nomeMunicipio } = require('./consultaPublica')._t;

const { erroHttp } = D, X = 'extensions.', MAX_VIZINHAS = 1500;
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const idDe = (v, oque) => { if (!/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v))) throw erroHttp(404, oque + ' não encontrad' + (oque === 'modelo' ? 'o' : 'a')); return Number(v); };
const upload = envio({ files: 1, fileSize: D.MAX.imagem_bytes, fields: 1, fieldSize: 200 }).single('arquivo');
const COLS = 'id::float8 AS id, camada, nome, botao, ativo, publico, ordem, versao, atualizado_por_email, atualizado_em';

function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"doc_/.test(e.message)) return res.status(503).json({ erro: 'os modelos de documento ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe um modelo com esse nome nesta camada' });
  console.error('[documentos]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o documento' });
}
const ibgeDe = req => { const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido'); return Number(s); };
const rota = (recurso, fn) => [exigirLogin, async (req, res) => {
  try { const ibge = ibgeDe(req); if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso)); res.set('Cache-Control', 'no-store'); await fn(req, res, ibge); } catch (e) { falha(res, e); }
}];

/** o modelo pode passar dos 100 kB do corpo padrão: é lido aqui, depois de conferir o perfil */
const lerCorpo = (req, res) => new Promise((ok, erro) => express.json({ limit: '1mb' })(req, res, e => (!e ? ok() : erro(erroHttp(e.type === 'entity.too.large' ? 413 : 400, e.type === 'entity.too.large' ? 'o modelo passa de 1 MB' : 'pedido inválido')))));
const imagensDe = async ibge => (await db.query('SELECT id::float8 AS id, nome, tipo, largura, altura, bytes, caminho FROM doc_imagens WHERE cod_ibge = $1 ORDER BY lower(nome), id', [ibge])).rows;
/** as camadas publicadas, como quem não tem login vê */
async function camadasPublicas(ibge) { try { return new Map((await db.query(`SELECT id, nome, campos, estilo FROM cam_camadas WHERE cod_ibge = $1 AND excluido_em IS NULL AND estado = 'publicado'`, [ibge])).rows.map(r => ['mun:' + r.id, r])); } catch (e) { if (e.code === '42P01') return new Map(); throw e; } }
/** os campos do modelo que não estão abertos ao público; null: a camada inteira não está (do cadastro, a consulta pública só abre a ficha do lote). A área medida
 * do lote segue a escolha do município para o campo “Área (m²)” */
async function fechados(ibge, camada, layout) {
  const usa = D.camposUsados(layout); if (camada.startsWith('mun:')) return (await camadasPublicas(ibge)).has(camada) ? [] : null;
  if (camada !== 'cad:lotes') return null; const abertos = await PUB.publicos(ibge, camada.slice(4)); return usa.filter(c => !abertos.has(c)).concat(D.variaveisUsadas(layout).includes('#area_m2') && !abertos.has('area_m2') ? ['Área medida'] : []);
}

/** SIRGAS 2000 / UTM do fuso do ponto; ao norte do Equador (Roraima, Amapá e parte do Amazonas e do Pará), os fusos 18N a 22N */
const sridDe = (lon, lat) => { const f = fusoUTM(lon, lat), n = Math.floor((lon + 180) / 6) + 1; if (f) return f.epsg; if (lat >= 0 && n >= 18 && n <= 22) return 31954 + n; throw erroHttp(409, 'a feição está fora dos fusos UTM do Brasil'); };

/* ── o documento de uma feição ─────────────────────────────────────────── */
/** camada: já conferida; reais: os campos dela; alvo: { id } ou { apos } (a feição seguinte, para a prévia) */
async function documento(ibge, camada, reais, layout, alvo, extra) {
  const falta = D.camposUsados(layout).find(c => !reais.some(r => r.campo === c)); if (falta) throw erroHttp(409, 'a camada não tem mais o campo “' + falta.replace(/^atributos\./, '') + '”: o modelo precisa ser corrigido');
  const params = [ibge], param = v => '$' + params.push(v), { de, expr } = origemDe(camada, param), usa = D.camposUsados(layout), cols = usa.map((c, i) => `, ${expr(c)} AS c${i}`).join('');
  const onde = alvo.id ? `t.id = ${param(alvo.id)}` : `t.id > ${param(alvo.apos || 0)} ORDER BY t.id LIMIT 1`;
  const f = (await db.query(`SELECT t.id::float8 AS id, ${X}ST_X(${X}ST_Centroid(t.geom)) AS lon, ${X}ST_Y(${X}ST_Centroid(t.geom)) AS lat${cols} FROM ${de} AND t.geom IS NOT NULL AND ${onde}`, params)).rows[0];
  if (!f) { if (!alvo.id && alvo.apos) return documento(ibge, camada, reais, layout, { apos: 0 }, extra); throw erroHttp(404, alvo.id ? 'feição não encontrada' : 'a camada ainda não tem feições para a prévia'); }
  const valores = {}, srid = sridDe(f.lon, f.lat), p2 = [f.id, srid], tab = camada.startsWith('mun:') ? 'cam_feicoes' : 'cad_' + camada.slice(4), UTM = g => `${X}ST_Transform(${g}, $2::int)`; usa.forEach((c, i) => { valores[c] = f['c' + i]; });
  const m = (await db.query(`SELECT ${X}ST_Area(g) AS area, CASE WHEN ${X}ST_Dimension(g) = 2 THEN ${X}ST_Perimeter(g) ELSE ${X}ST_Length(g) END AS perimetro, ${X}ST_XMin(g) AS x0, ${X}ST_YMin(g) AS y0, ${X}ST_XMax(g) AS x1, ${X}ST_YMax(g) AS y1 FROM (SELECT ${UTM('geom')} AS g FROM ${tab} WHERE id = $1) t`, p2)).rows[0];
  const agora = new Date(), br = o => agora.toLocaleString('pt-BR', Object.assign({ timeZone: 'America/Sao_Paulo' }, o)), num = v => (Number(v) ? Number(v).toFixed(2) : null);
  Object.assign(valores, { '#municipio': await nomeMunicipio(ibge), '#camada': extra.camada, '#data': br({ dateStyle: 'short' }), '#hora': br({ timeStyle: 'short' }), '#area_m2': num(m.area), '#perimetro_m': num(m.perimetro), '#latitude': f.lat.toFixed(6), '#longitude': f.lon.toFixed(6), '#emissor': extra.emissor });
  const mapas = layout.paginas.flatMap(p => p.elementos).filter(e => e.tipo === 'mapa'), imagens = new Map(), usadas = D.imagensUsadas(layout), avisos = []; let mapa = null;
  if (mapas.length) mapa = await desenho(ibge, camada, tab, p2, m, mapas, extra.nomesVias !== false);
  if (usadas.length) await Promise.all((await imagensDe(ibge)).filter(i => usadas.includes(i.id)).map(async i => { try { imagens.set(i.id, await A.baixar(i.caminho)); } catch (e) { console.error('[documentos] imagem ' + i.id + ':', e.message); } }));
  const r = await gerar(layout, { valores, imagens, mapa, titulo: extra.titulo }); return { pdf: r.pdf.toString('base64'), avisos: avisos.concat(r.avisos), feicao_id: f.id, nome: (extra.titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'documento') + '-' + f.id + '.pdf' };
}
/** a geometria do mapa em metros: a feição, as vizinhas da mesma camada e os logradouros da área que cabe no maior quadro */
async function desenho(ibge, camada, tab, p2, m, mapas, comNomes) {
  let L = 0, A_ = 0, esc = Infinity; const w = m.x1 - m.x0, h = m.y1 - m.y0;
  for (const e of mapas) { const s = e.escala === 'auto' ? escalaDe(w, h, e.l, Math.max(1, e.a - 8)) : e.escala; if (!s) continue; esc = Math.min(esc, s); L = Math.max(L, e.l * s / 1000); A_ = Math.max(A_, e.a * s / 1000); }
  if (!L) return null; const cx = (m.x0 + m.x1) / 2, cy = (m.y0 + m.y1) / 2, fx = [cx - L * 0.55, cy - A_ * 0.55, cx + L * 0.55, cy + A_ * 0.55], tol = esc * 0.0001;          // 0,1 mm no papel
  const g = x => `${X}ST_AsGeoJSON(${X}ST_SimplifyPreserveTopology(${x}, ${tol}), 2, 0)`, env = `${X}ST_MakeEnvelope(${fx.join(', ')}, $2::int)`, corta = `${X}ST_ClipByBox2D(${X}ST_Transform(geom, $2::int), ${env}::${X}box2d)`, perto = `geom OPERATOR(${X}&&) ${X}ST_Transform(${env}, 4674)`;
  const cam = tab === 'cam_feicoes' ? ` AND camada_id = ${Number(camada.slice(4))}` : '', le = r => (r.g ? JSON.parse(r.g) : null), cheio = x => x && (x.coordinates || x.geometries).length;
  const [fe, vz, vi] = await Promise.all([db.query(`SELECT ${g(`${X}ST_Transform(geom, $2::int)`)} AS g FROM ${tab} WHERE id = $1`, p2),
    mapas.some(e => e.vizinhas) ? db.query(`SELECT ${g(corta)} AS g FROM ${tab} WHERE cod_ibge = $3${cam} AND id <> $1 AND ${perto} LIMIT ${MAX_VIZINHAS}`, p2.concat([ibge])) : { rows: [] },
    mapas.some(e => e.vias) && camada !== 'cad:logradouros' ? db.query(`SELECT btrim(CASE WHEN lower(nome) LIKE lower(tipo) || ' %' THEN nome ELSE concat_ws(' ', tipo, nome) END) AS nome, ${g(corta)} AS g FROM cad_logradouros WHERE cod_ibge = $3 AND $1::bigint IS NOT NULL AND ${perto} LIMIT ${MAX_VIZINHAS}`, p2.concat([ibge])).catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; }) : { rows: [] }]);
  return { feicao: le(fe.rows[0]), vizinhas: vz.rows.map(le).filter(cheio), vias: vi.rows.map(r => ({ nome: comNomes ? r.nome : '', g: le(r) })).filter(v => cheio(v.g)) };
}

/* ── quem usa ──────────────────────────────────────────────────────────── */
const nomeCamada = (camada, mun) => (mun.has(camada) ? mun.get(camada).nome : PERM.CAMADAS_EDICAO[camada.slice(4)] || camada);
router.get('/:ibge/botoes', rota('pesquisa', async (req, res, ibge) => {
  const camada = String(req.query.camada || ''); if (!(await camposReais(ibge, camada, await camadasMun(req, ibge)))) throw erroHttp(404, 'camada não encontrada');
  res.json({ modelos: (await db.query('SELECT id::float8 AS id, nome, botao FROM doc_modelos WHERE cod_ibge = $1 AND camada = $2 AND ativo ORDER BY ordem, id', [ibge, camada])).rows });
}));
router.post('/:ibge/emitir', rota('pesquisa', async (req, res, ibge) => {
  const b = req.body || {}, m = (await db.query('SELECT camada, nome, layout FROM doc_modelos WHERE cod_ibge = $1 AND id = $2 AND ativo', [ibge, idDe(b.modelo_id, 'modelo')])).rows[0]; if (!m) throw erroHttp(404, 'modelo não encontrado');
  const mun = await camadasMun(req, ibge), reais = await camposReais(ibge, m.camada, mun); if (!reais) throw erroHttp(404, 'a camada deste modelo não está disponível');
  res.json(await documento(ibge, m.camada, reais, m.layout, { id: idDe(b.feicao_id, 'feição') }, { camada: nomeCamada(m.camada, mun), emissor: quem(req), titulo: m.nome }));
}));

/* ── quem configura ────────────────────────────────────────────────────── */
router.get('/:ibge/editor', rota('configuracao', async (req, res, ibge) => {
  const [camadas, modelos, imgs] = [await camadasComCampos(req, ibge), (await db.query(`SELECT ${COLS} FROM doc_modelos WHERE cod_ibge = $1 ORDER BY camada, ordem, id`, [ibge])).rows, await imagensDe(ibge)];
  for (const c of camadas) { const pub = c.camada.startsWith('mun:') ? null : c.camada === 'cad:lotes' ? await PUB.publicos(ibge, 'lotes') : new Set(); const rot = (PUB.CAMADAS[c.camada.slice(4)] || {}).campos || {}; c.campos = c.campos.map(k => Object.assign({}, k, { nome: (c.camada.startsWith('cad:') && rot[k.campo]) || k.nome, publico: !pub || pub.has(k.campo) })); }
  const imagens = await Promise.all(imgs.map(async ({ caminho, ...i }) => Object.assign(i, { url: await A.assinar(caminho, null).then(l => l.url, () => null) })));
  res.json({ habilitado: true, camadas, modelos, imagens, formatos: D.FORMATOS, fontes: D.FONTES, especiais: D.ESPECIAIS, max: D.MAX });
}));
async function doPedido(req, ibge) {
  const b = req.body || {}, m = D.conferirModelo(b), mun = await camadasMun(req, ibge), reais = await camposReais(ibge, m.camada, mun); if (!reais) throw erroHttp(400, 'escolha a camada do modelo');
  m.layout = D.conferirLayout(b.layout, reais.map(c => c.campo), (await imagensDe(ibge)).map(i => i.id));
  if (m.publico) { const f = await fechados(ibge, m.camada, m.layout); if (!f) throw erroHttp(400, 'para o modelo ser público, a camada precisa ser a de lotes ou uma camada do município já publicada'); if (f.length) throw erroHttp(400, 'para o modelo ser público, tire ou abra ao público: ' + f.map(c => c.replace(/^atributos\./, '')).join(', ')); }
  return Object.assign(m, { reais, nomeCam: nomeCamada(m.camada, mun) });
}
router.get('/:ibge/modelo/:id', rota('configuracao', async (req, res, ibge) => {
  const m = (await db.query(`SELECT ${COLS}, layout FROM doc_modelos WHERE cod_ibge = $1 AND id = $2`, [ibge, idDe(req.params.id, 'modelo')])).rows[0]; if (!m) throw erroHttp(404, 'modelo não encontrado'); res.json(m);
}));
router.post('/:ibge/modelos', rota('configuracao', async (req, res, ibge) => {
  await lerCorpo(req, res); const m = await doPedido(req, ibge); if ((await db.query('SELECT count(*)::int AS n FROM doc_modelos WHERE cod_ibge = $1', [ibge])).rows[0].n >= D.MAX.modelos) throw erroHttp(409, 'limite de ' + D.MAX.modelos + ' modelos por município');
  res.status(201).json((await db.query(`INSERT INTO doc_modelos (cod_ibge, camada, nome, botao, ativo, publico, layout, ordem, criado_por_email, atualizado_por_email)
      VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT coalesce(max(ordem), 0) + 1 FROM doc_modelos WHERE cod_ibge = $1 AND camada = $2), $8, $8) RETURNING ${COLS}`, [ibge, m.camada, m.nome, m.botao, m.ativo, m.publico, JSON.stringify(m.layout), quem(req)])).rows[0]);
}));
router.put('/:ibge/modelo/:id', rota('configuracao', async (req, res, ibge) => {
  await lerCorpo(req, res); const id = idDe(req.params.id, 'modelo'), m = await doPedido(req, ibge), r = (await db.query(`UPDATE doc_modelos SET camada = $3, nome = $4, botao = $5, ativo = $6, publico = $7, layout = $8, versao = versao + 1, atualizado_por_email = $9, atualizado_em = now()
      WHERE cod_ibge = $1 AND id = $2 AND versao = $10 RETURNING ${COLS}`, [ibge, id, m.camada, m.nome, m.botao, m.ativo, m.publico, JSON.stringify(m.layout), quem(req), Number((req.body || {}).versao) || 0])).rows[0];
  if (!r) throw (await db.query('SELECT 1 FROM doc_modelos WHERE cod_ibge = $1 AND id = $2', [ibge, id])).rows[0] ? erroHttp(409, 'outra pessoa gravou este modelo depois que você o abriu: abra de novo') : erroHttp(404, 'modelo não encontrado');
  res.json(r);
}));
router.delete('/:ibge/modelo/:id', rota('configuracao', async (req, res, ibge) => {
  const id = idDe(req.params.id, 'modelo'); if (!(await db.query('DELETE FROM doc_modelos WHERE cod_ibge = $1 AND id = $2', [ibge, id])).rowCount) throw erroHttp(404, 'modelo não encontrado'); res.json({ excluido: id });
}));
router.put('/:ibge/ordem', rota('configuracao', async (req, res, ibge) => {
  const b = req.body || {}, ids = (Array.isArray(b.ids) ? b.ids : []).map(v => idDe(v, 'modelo')), da = (await db.query('SELECT id::float8 AS id FROM doc_modelos WHERE cod_ibge = $1 AND camada = $2', [ibge, String(b.camada || '')])).rows.map(r => r.id);
  if (!ids.length || new Set(ids).size !== ids.length || ids.length !== da.length || !ids.every(i => da.includes(i))) throw erroHttp(409, 'a lista de modelos mudou: abra de novo');
  await db.query('UPDATE doc_modelos m SET ordem = o.n FROM unnest($2::bigint[]) WITH ORDINALITY o(id, n) WHERE m.cod_ibge = $1 AND m.id = o.id', [ibge, ids]); res.json({ ok: true });
}));
router.post('/:ibge/previa', rota('configuracao', async (req, res, ibge) => {
  await lerCorpo(req, res); const m = await doPedido(Object.assign(Object.create(req), { body: Object.assign({}, req.body, { nome: (req.body || {}).nome || 'Prévia', publico: false }) }), ibge);
  res.json(await documento(ibge, m.camada, m.reais, m.layout, { apos: Number((req.body || {}).apos) || 0 }, { camada: m.nomeCam, emissor: quem(req), titulo: m.nome }));
}));

router.post('/:ibge/imagens', rota('configuracao', async (req, res, ibge) => {
  await new Promise((ok, erro) => upload(req, res, e => (!e ? ok() : erro(e.code === 'LIMIT_FILE_SIZE' ? erroHttp(413, 'a imagem passa do limite de 2 MB') : erroHttp(400, 'envio inválido: mande a imagem no campo "arquivo"')))));
  if (!req.file || !req.file.size) throw erroHttp(400, 'nenhuma imagem recebida'); const i = D.conferirImagem(req.file.buffer), nome = A.nomeLimpo(A.nomeDoEnvio(req.file.originalname), i.tipo);
  if ((await imagensDe(ibge)).length >= D.MAX.imagens) throw erroHttp(409, 'limite de ' + D.MAX.imagens + ' imagens por município');
  const caminho = A.caminhoNovo(ibge, 'documentos', 'imagens', i.tipo); await A.enviar(caminho, req.file.buffer, i.tipo);
  try { const r = (await db.query('INSERT INTO doc_imagens (cod_ibge, nome, tipo, largura, altura, bytes, caminho, enviada_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::float8 AS id, nome, tipo, largura, altura, bytes', [ibge, nome, i.tipo, i.largura, i.altura, req.file.size, caminho, quem(req)])).rows[0]; res.status(201).json(Object.assign(r, { url: (await A.assinar(caminho, null)).url })); }
  catch (e) { try { await A.remover([caminho]); } catch (_) { console.error('[documentos] imagem sem registro ficou no armazenamento: ' + caminho); } throw e; }
}));
router.delete('/:ibge/imagem/:id', rota('configuracao', async (req, res, ibge) => {
  const id = idDe(req.params.id, 'imagem'), usa = (await db.query('SELECT nome, layout FROM doc_modelos WHERE cod_ibge = $1', [ibge])).rows.filter(m => D.imagensUsadas(m.layout).includes(id)); if (usa.length) throw erroHttp(409, 'a imagem é usada em: ' + usa.map(m => m.nome).join(', '));
  const r = (await db.query('DELETE FROM doc_imagens WHERE cod_ibge = $1 AND id = $2 RETURNING caminho', [ibge, id])).rows[0]; if (!r) throw erroHttp(404, 'imagem não encontrada'); await A.remover([r.caminho]); res.json({ excluida: id });
}));

/* ── consulta pública ──────────────────────────────────────────────────── */
const rotaPub = (n, fn) => [T.exigirAceite, async (req, res) => { try { const ibge = ibgeDe(req); require('./solicitacoes').h.limite(req, 'documentos' + n, n); res.set('Cache-Control', 'no-store'); await fn(req, res, ibge); } catch (e) { falha(res, e); } }];
publico.get('/:ibge/documentos', ...rotaPub(300, async (req, res, ibge) => {
  const { rows } = await db.query('SELECT id::float8 AS id, botao, camada, layout FROM doc_modelos WHERE cod_ibge = $1 AND camada = $2 AND ativo AND publico ORDER BY ordem, id', [ibge, String(req.query.camada || '')]), modelos = [];
  for (const m of rows) { const f = await fechados(ibge, m.camada, m.layout); if (f && !f.length) modelos.push({ id: m.id, botao: m.botao }); } res.json({ modelos });
}));
publico.get('/:ibge/documento/:id/feicao/:fid', ...rotaPub(60, async (req, res, ibge) => {
  const m = (await db.query('SELECT camada, nome, layout FROM doc_modelos WHERE cod_ibge = $1 AND id = $2 AND ativo AND publico', [ibge, idDe(req.params.id, 'modelo')])).rows[0], f = m && await fechados(ibge, m.camada, m.layout); if (!f || f.length) throw erroHttp(404, 'modelo não encontrado');
  const mun = await camadasPublicas(ibge), reais = await camposReais(ibge, m.camada, mun); if (!reais) throw erroHttp(404, 'modelo não encontrado');
  const r = await documento(ibge, m.camada, reais, m.layout, { id: idDe(req.params.fid, 'feição') }, { camada: nomeCamada(m.camada, mun), emissor: 'consulta pública', titulo: m.nome, nomesVias: (await PUB.publicos(ibge, 'logradouros')).has('nome') }); res.json(r);
}));

router.publico = publico;
module.exports = router;

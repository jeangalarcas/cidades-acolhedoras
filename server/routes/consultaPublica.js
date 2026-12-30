/**
 * SGA — Consulta pública do mapa por URL, com aceite dos termos de uso (F009; Luiziana nº 13 e 14). Regras em server/termos.js.
 *
 * Públicas (/api/publico):
 *   GET  /:ibge                 situação: aberta, termos em vigor, o que o aceite guarda, área do cadastro; dispensado (logado e autorizado)
 *   POST /:ibge/aceite          { versao } → { chave }  (a chave fica no navegador e vai no cabeçalho X-Aceite-Termos)
 *   GET  /:ibge/lotes?bbox=     contornos dos lotes da área (sem atributos: a ficha pública diz o que é aberto)   — exige aceite
 *   GET  /:ibge/busca?q=        pesquisa só pelos campos públicos do lote                                          — exige aceite
 *   GET  /:ibge/camadas         camadas vetoriais do município em estado "publicado" (F036), sem quem criou ou alterou      — exige aceite
 *   GET  /:ibge/camada/:id/feicoes[?bbox=]  feições de uma camada publicada (até 5.000 por resposta)                      — exige aceite
 *   A ficha pública do lote e da edificação (/api/cadastro/:ibge/publico/lote|edificacao/:id, PR #63) também exige o aceite.
 *   Anexos, fotos e documentos nunca são públicos (F019), então a consulta pública não serve imagens nem documentos.
 * Administração (/api/cadastro, permissão "configuração" do perfil, ou administrador):
 *   GET  /:ibge/termos          termos em vigor, versões com o número de aceites, consulta aberta, endereço público
 *   POST /:ibge/termos          { texto } publica uma versão nova (quem aceitou a anterior aceita de novo)
 *   PUT  /:ibge/consulta-publica { aberta } abre ou fecha (só abre com termos publicados)
 */
const express = require('express');
const publico = express.Router();
const admin = express.Router();
const db = require('../db');
const T = require('../termos');
const PERM = require('../permissoes');
const PUB = require('../publicoCadastro');
const AUD = require('../auditoria');
const CV = require('../camadasVetoriais');
const CAM = require('./camadasVetoriais')._h;
const PASTAS = require('./camadasPastas')._h;

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const ibgeDe = req => { const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido'); return parseInt(s, 10); };
const rota = fn => async (req, res) => {
  try { await fn(req, res, ibgeDe(req)); }
  catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    if (e.code === '42P01') return res.status(503).json({ erro: 'a consulta pública ainda não foi habilitada neste ambiente' });
    console.error('[consulta-publica]', e.message); res.status(500).json({ erro: 'falha na consulta pública' });
  }
};
const limite = (req, tipo, n) => require('./solicitacoes').h.limite(req, 'consulta-' + tipo, n);
const FRONT = () => (process.env.SGA_FRONT_URL || 'https://cidades-acolhedoras.vercel.app').replace(/\/$/, '');
const MAX_GRAU = 0.03, MAX_LOTES = 3000, TEXTO_MIN = 20, TEXTO_MAX = 20000, MAX_FEICOES_CAMADA = 5000;
const caixas = new Map();      // área ocupada pelos lotes do município (10 minutos)
async function caixa(ibge) {
  const c = caixas.get(ibge); if (c && c.ate > Date.now()) return c.v;
  let v = null;
  try {
    const r = (await db.query(`SELECT extensions.ST_XMin(e) AS w, extensions.ST_YMin(e) AS s, extensions.ST_XMax(e) AS l, extensions.ST_YMax(e) AS n
                                 FROM (SELECT extensions.ST_Extent(geom) AS e FROM cad_lotes WHERE cod_ibge = $1) x`, [ibge])).rows[0];
    if (r && r.w != null) v = [Number(r.w), Number(r.s), Number(r.l), Number(r.n)];
  } catch (e) { if (e.code !== '42P01') throw e; }
  caixas.set(ibge, { v, ate: Date.now() + 600e3 }); return v;
}
async function nomeMunicipio(ibge) {
  try { const r = (await db.query(`SELECT nome FROM municipios WHERE cod_ibge = $1`, [ibge])).rows[0]; return r ? r.nome : null; }
  catch (e) { if (e.code === '42P01') return null; throw e; }
}

publico.get('/:ibge', rota(async (req, res, ibge) => {
  const s = await T.situacao(ibge), disp = await T.dispensado(req, ibge);
  res.set('Cache-Control', 'no-store').json({ cod_ibge: ibge, nome: await nomeMunicipio(ibge), aberta: s.aberta, dispensado: disp,
    termos: s.aberta ? { versao: s.termos.versao, texto: s.termos.texto, publicado_em: s.termos.publicado_em } : null,
    guardado: T.GUARDADO, caixa: (s.aberta || disp) ? await caixa(ibge) : null, geoportal: (await require('./ows')._h.config(ibge)).aberto });
}));
publico.post('/:ibge/aceite', rota(async (req, res, ibge) => {
  limite(req, 'aceite', 20);
  const s = await T.situacao(ibge);
  if (!s.aberta) throw erroHttp(403, 'a consulta pública deste município não está aberta');
  const v = Number((req.body || {}).versao);
  if (v !== s.termos.versao) throw erroHttp(409, 'os termos de uso mudaram: leia a versão em vigor');
  const chave = await T.registrarAceite(ibge, v, AUD._t.ipDe(req));
  res.status(201).json({ chave, versao: v });
}));
publico.get('/:ibge/lotes', T.exigirAceite, rota(async (req, res, ibge) => {
  const b = String(req.query.bbox || '').split(',').map(Number);
  if (b.length !== 4 || b.some(x => !Number.isFinite(x)) || b[0] >= b[2] || b[1] >= b[3] || Math.abs(b[0]) > 180 || Math.abs(b[2]) > 180 || Math.abs(b[1]) > 90 || Math.abs(b[3]) > 90)
    throw erroHttp(400, 'área inválida (oeste, sul, leste, norte)');
  if (b[2] - b[0] > MAX_GRAU || b[3] - b[1] > MAX_GRAU) throw erroHttp(400, 'aproxime o mapa para ver os lotes');
  limite(req, 'lotes', 600);
  const { rows } = await db.query(`SELECT id, extensions.ST_AsGeoJSON(geom, 7)::json AS g FROM cad_lotes
                                    WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674) ORDER BY id LIMIT ${MAX_LOTES + 1}`, [ibge, ...b]);
  if (rows.length > MAX_LOTES) return res.json({ type: 'FeatureCollection', features: [], excesso: true });
  res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', features: rows.map(r => ({ type: 'Feature', id: Number(r.id), properties: { id: Number(r.id) }, geometry: r.g })) });
}));
publico.get('/:ibge/busca', T.exigirAceite, rota(async (req, res, ibge) => {
  const pub = await PUB.publicos(ibge, 'lotes'), porInsc = pub.has('inscricao'), porCod = pub.has('cod_lote');
  if (!porInsc && !porCod) throw erroHttp(403, 'a pesquisa de lotes não está aberta ao público neste município');
  const q = String(req.query.q || '').replace(/[^0-9A-Za-z.\-\/]/g, '').trim();
  if (q.length < 6) throw erroHttp(400, 'digite pelo menos 6 caracteres ' + (porInsc && porCod ? 'da inscrição ou do código do lote' : porInsc ? 'da inscrição' : 'do código do lote'));
  limite(req, 'busca', 120);
  const cond = [porInsc ? 'inscricao LIKE $2' : null, porCod ? 'cod_lote LIKE $2' : null].filter(Boolean).join(' OR ');
  const { rows } = await db.query(`SELECT id, inscricao, cod_lote, extensions.ST_X(extensions.ST_PointOnSurface(geom)) AS x, extensions.ST_Y(extensions.ST_PointOnSurface(geom)) AS y
                                     FROM cad_lotes WHERE cod_ibge = $1 AND (${cond}) ORDER BY ${porInsc ? 'inscricao' : 'cod_lote'}, id LIMIT 10`, [ibge, q.replace(/[%_]/g, '') + '%']);
  res.json({ lotes: rows.map(l => Object.assign({ id: Number(l.id), centro: [Number(l.x), Number(l.y)] }, PUB.filtrar({ inscricao: l.inscricao, cod_lote: l.cod_lote }, pub))) });
}));
/* camadas vetoriais publicadas (F036; Luiziana nº 52 a 54, Treze de Maio nº 71, 72 e 78): só o estado "publicado" sai daqui */
publico.get('/:ibge/camadas', T.exigirAceite, rota(async (req, res, ibge) => {
  limite(req, 'camadas', 300);
  const cs = await CAM.listar(ibge, ['publicado']), ap = await PASTAS.publicas(ibge, cs.map(c => c.id));          // em lista ou em pastas, como o município escolheu (F039)
  res.set('Cache-Control', 'no-store').json({ modo: ap.modo, pastas: ap.pastas, camadas: cs.map(c => ({ id: c.id, nome: c.nome, pasta_id: ap.pastaDe[c.id] || null, descricao: c.descricao, geometria: c.geometria, n_feicoes: c.n_feicoes, campos: c.campos, nomes_campos: c.nomes_campos, cor: c.cor, estilo_geral: c.estilo_geral, estilos_zoom: c.estilos_zoom, rotulo: c.rotulo,
    visivel_inicial: c.visivel_inicial, zoom_min: c.zoom_min, zoom_max: c.zoom_max, zoom_fonte_min: c.zoom_fonte_min, zoom_fonte_max: c.zoom_fonte_max, area: c.area || null })) });
}));
publico.get('/:ibge/camada/:id/feicoes', T.exigirAceite, rota(async (req, res, ibge) => {
  if (!/^[1-9]\d{0,14}$/.test(String(req.params.id))) throw erroHttp(400, 'camada inválida');
  const bbox = CV.conferirBbox(req.query.bbox);
  limite(req, 'feicoes', 600);
  const c = await CAM.colecao(ibge, Number(req.params.id), bbox, MAX_FEICOES_CAMADA, ['publicado']);
  res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', cortou: c.cortou, features: c.features });
}));

admin.get('/:ibge/termos', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const s = await T.situacao(ibge);
  const versoes = (await db.query(`SELECT t.versao, t.publicado_em, t.publicado_por, (SELECT count(*)::int FROM seg_termos_aceites a WHERE a.cod_ibge = t.cod_ibge AND a.versao = t.versao) AS aceites
                                     FROM seg_termos t WHERE t.cod_ibge = $1 ORDER BY t.versao DESC LIMIT 50`, [ibge])).rows;
  const c = (await db.query(`SELECT aberta, atualizado_por, atualizado_em FROM seg_consulta_publica WHERE cod_ibge = $1`, [ibge])).rows[0] || null;
  res.set('Cache-Control', 'no-store').json({ aberta: s.aberta, marcada_aberta: !!(c && c.aberta), atualizado_por: c && c.atualizado_por, atualizado_em: c && c.atualizado_em,
    termos: s.termos, versoes, endereco: FRONT() + '/consulta.html?m=' + ibge, guardado: T.GUARDADO, texto_min: TEXTO_MIN, texto_max: TEXTO_MAX });
}));
admin.post('/:ibge/termos', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const texto = String((req.body || {}).texto || '').replace(/\r\n/g, '\n').trim();
  if (texto.length < TEXTO_MIN || texto.length > TEXTO_MAX) throw erroHttp(400, 'os termos de uso têm de ' + TEXTO_MIN + ' a ' + TEXTO_MAX.toLocaleString('pt-BR') + ' caracteres');
  const cli = await db.connect();
  try {
    await cli.query('BEGIN');
    await cli.query(`SELECT pg_advisory_xact_lock(hashtext('termos|' || $1))`, [ibge]);
    const atual = (await cli.query(`SELECT versao, texto FROM seg_termos WHERE cod_ibge = $1 ORDER BY versao DESC LIMIT 1`, [ibge])).rows[0];
    if (atual && atual.texto === texto) throw erroHttp(409, 'o texto é igual ao da versão em vigor');
    const v = atual ? atual.versao + 1 : 1;
    await cli.query(`INSERT INTO seg_termos (cod_ibge, versao, texto, publicado_por) VALUES ($1, $2, $3, $4)`, [ibge, v, texto, String(req.usuario.email || '').toLowerCase()]);
    await cli.query('COMMIT');
    res.status(201).json({ ok: true, versao: v });
  } catch (e) { await cli.query('ROLLBACK').catch(() => {}); throw e; }
  finally { cli.release(); }
}));
admin.put('/:ibge/consulta-publica', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const aberta = (req.body || {}).aberta;
  if (typeof aberta !== 'boolean') throw erroHttp(400, 'informe aberta: verdadeiro ou falso');
  if (aberta && !(await T.situacao(ibge)).termos) throw erroHttp(400, 'publique os termos de uso antes de abrir a consulta pública');
  await db.query(`INSERT INTO seg_consulta_publica (cod_ibge, aberta, atualizado_por, atualizado_em) VALUES ($1, $2, $3, now())
                  ON CONFLICT (cod_ibge) DO UPDATE SET aberta = $2, atualizado_por = $3, atualizado_em = now()`, [ibge, aberta, String(req.usuario.email || '').toLowerCase()]);
  res.json({ ok: true, aberta: (await T.situacao(ibge)).aberta });
}));

module.exports = publico;
module.exports.admin = admin;
module.exports._t = { nomeMunicipio, MAX_GRAU, MAX_LOTES, TEXTO_MIN, TEXTO_MAX, MAX_FEICOES_CAMADA };

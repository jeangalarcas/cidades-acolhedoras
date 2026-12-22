/**
 * SGA — Consultas locacionais da REDESIM (F139: Planalto nº 180 a 191; Nova Prata NP54) · regras em server/locacional.js
 *
 * /api/redesim — INTEGRADOR (sem login do SGA; chave de integração no cabeçalho X-SGA-Chave ou Authorization: Bearer sgaloc_…):
 *   POST /:ibge/consultas             recebe a consulta, responde na hora (deferido, indeferido ou em análise) · nº 181 e 182
 *   GET  /:ibge/consulta/:protocolo   situação atual de uma consulta já recebida (as "em análise" mudam quando o analista decide);
 *                                     também GET /:ibge/consulta?protocolo=…, para protocolo com barra
 *   GET  /:ibge/imovel?inscricao=|cadastro=   endereço do imóvel pela inscrição ou pelo cadastro imobiliário · nº 191
 *
 * /api/redesim — PAINEL (login; ver = permissão "locacionais"; decidir = "locacionais_decidir"; configurar = administrador):
 *   GET  /:ibge/painel/consultas?protocolo=&de=&ate=&solicitante=&status=&pagina=&formato=csv   lista com os filtros · nº 183 a 186
 *   GET  /:ibge/painel/consulta/:id                 dados, análise e histórico
 *   POST /:ibge/painel/consultas                    registra uma consulta recebida por outro meio (mesma análise automática)
 *   POST /:ibge/painel/consulta/:id/decisao         { decisao: deferir|indeferir, motivo, orientacoes } só nas "em análise" · nº 187 e 188
 *   POST /:ibge/painel/consulta/:id/reabrir         só administrador · { motivo } volta para "em análise"
 *   PUT  /:ibge/painel/consulta/:id/lote            { lote_id } ou { ponto: [lon, lat] } vincula o lote de uma consulta "em análise" e refaz a análise
 *   GET  /:ibge/painel/mapa?bbox=&status=           pontos das consultas para a camada do mapa (sem dado pessoal) · nº 189 e 190
 *   GET  /:ibge/painel/integracao                   só administrador · situação do recebimento
 *   PUT  /:ibge/painel/integracao                   só administrador · { ativa, resposta_automatica }
 *   POST /:ibge/painel/integracao/chave             só administrador · gera a chave (mostrada uma vez; a anterior deixa de valer)
 *   DELETE /:ibge/painel/integracao/chave           só administrador · revoga a chave
 *
 * Dados pessoais do solicitante: CPF, e-mail e telefone só para o administrador e os técnicos responsáveis (regra da BIC),
 * com registro do acesso; o nome e o CNPJ aparecem para quem pode ver as consultas. A resposta ao integrador não leva dado pessoal.
 * Tabelas: migração 2026-12-22_consultas_locacionais.sql — sem ela as rotas respondem 503.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const M = require('../cadastroMemorial');
const L = require('../locacional');
const P = require('../cadastroPessoas');
const V = require('../viabilidade');
const bic = require('./bic');

const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}));
  if (e && e.type === 'entity.too.large') return res.status(413).json({ erro: 'consulta grande demais' });
  if (e && e.code === '42P01' && /"loc_/.test(e.message || '')) return res.status(503).json({ erro: 'as consultas locacionais ainda não foram habilitadas neste ambiente', habilitado: false });
  console.error('[locacional]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a consulta locacional' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'consulta inválida' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}
const semTabela = (e, re) => e && e.code === '42P01' && re.test(e.message || '');
const NORM = c => `upper(regexp_replace(coalesce(${c}, ''), '[^0-9A-Za-z]', '', 'g'))`;
const SEM_ACENTO = c => `translate(lower(coalesce(${c}, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
const semAcento = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const likeSeguro = s => s.replace(/[\\%_]/g, c => '\\' + c);

/* ── quem pode o quê ────────────────────────────────────────────────────── */
async function nivel(req, ibge) {
  const a = await PERM.acessoDe(req.usuario, ibge), decidir = !!a.admin || a.recursos.includes('locacionais_decidir');
  let pessoais = !!req.usuario.admin;
  if (!pessoais) { try { pessoais = await bic.vePessoais(req.usuario, ibge); } catch (e) { if (e.code !== '42P01') throw e; } }
  return { admin: !!a.admin, ver: decidir || a.recursos.includes('locacionais'), decidir, pessoais };
}
async function leitor(req, ibge) { const n = await nivel(req, ibge); if (!n.ver) throw erroHttp(403, PERM.texto403('locacionais')); return n; }
async function decisor(req, ibge) { const n = await nivel(req, ibge); if (!n.decidir) throw erroHttp(403, PERM.texto403('locacionais_decidir')); return n; }
async function exigirAdm(req, ibge) { const n = await nivel(req, ibge); if (!n.admin) throw erroHttp(403, 'só o administrador configura o recebimento das consultas da REDESIM'); return n; }

/* ── chave de integração ────────────────────────────────────────────────── */
const tentativas = new Map();
/** chaves erradas por endereço na última hora (atrás do proxy vale o primeiro endereço de X-Forwarded-For) */
const ipDe = req => String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
const errosDe = ip => (tentativas.get(ip) || []).filter(t => Date.now() - t < 3600e3);
function contarErro(req) { const ip = ipDe(req), l = errosDe(ip); l.push(Date.now()); tentativas.set(ip, l); if (tentativas.size > 5000) tentativas.clear(); }
const MAX_ERROS = 20;
async function integrador(req, ibge) {
  if (errosDe(ipDe(req)).length >= MAX_ERROS) throw erroHttp(429, 'muitas tentativas com chave inválida: aguarde e tente de novo mais tarde');
  const { rows } = await db.query('SELECT ativa, resposta_automatica, chave_hash FROM loc_integracao WHERE cod_ibge = $1', [ibge]);
  const cfg = rows[0], chave = L.chaveDaRequisicao(req);
  if (!cfg || !cfg.chave_hash || !L.chaveConfere(chave, cfg.chave_hash)) { contarErro(req); throw erroHttp(401, 'chave de integração inválida'); }
  if (!cfg.ativa) throw erroHttp(403, 'o recebimento de consultas está desligado neste município');
  const pj = await require('../projeto').estado(ibge);
  if (pj && pj.status === 'inativo') throw erroHttp(403, 'o projeto deste município está inativo');
  return cfg;
}
const rotaInt = fn => rota(async (req, res, ibge, id) => { const cfg = await integrador(req, ibge); res.set('Cache-Control', 'no-store'); await fn(req, res, ibge, cfg, id); });

/* ── o imóvel no cadastro ───────────────────────────────────────────────── */
/** lotes que casam com o imóvel informado: { n, id } (id só quando é um só) */
async function localizar(ibge, im) {
  if (im.lote_id != null) {
    const r = await db.query('SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, im.lote_id]);
    return { n: r.rows.length, id: r.rows[0] ? Number(r.rows[0].id) : null, por: 'lote_id' };
  }
  const ids = new Set(), insc = L.soChave(im.inscricao), cad = L.soChave(im.cadastro);
  const porEdif = async (col, v) => {
    try {
      const r = await db.query(
        `SELECT DISTINCT l.id FROM cad_edificacoes e JOIN cad_lotes l ON l.cod_ibge = $1 AND l.geom OPERATOR(extensions.&&) e.geom AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom))
          WHERE e.cod_ibge = $1 AND ${NORM('e.' + col)} = $2 LIMIT 3`, [ibge, v]);
      r.rows.forEach(x => ids.add(Number(x.id)));
    } catch (e) { if (!semTabela(e, /cad_edificacoes/)) throw e; }
  };
  if (insc) {
    const r = await db.query(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND ${NORM('inscricao')} = $2 LIMIT 3`, [ibge, insc]);
    r.rows.forEach(x => ids.add(Number(x.id)));
    if (!ids.size) await porEdif('inscricao', insc);
  }
  if (!ids.size && cad) await porEdif('cadastro', cad);
  return { n: ids.size, id: ids.size === 1 ? [...ids][0] : null, por: insc ? 'inscricao' : cad ? 'cadastro' : null };
}
/** o lote, a área no plano UTM e as zonas que o tocam, com a base legal e a tabela de atividades de cada uma */
async function contexto(ibge, loteId, comTabela) {
  const lt = await db.query(
    `SELECT l.id, l.inscricao, l.cod_lote, extensions.ST_X(c.p) AS lon, extensions.ST_Y(c.p) AS lat
       FROM cad_lotes l, LATERAL (SELECT extensions.ST_PointOnSurface(l.geom) AS p) c WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, loteId]);
  const l = lt.rows[0]; if (!l) return null;
  const utm = M.fusoUTM(Number(l.lon), Number(l.lat)); if (!utm) throw erroHttp(422, 'lote fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)');
  const a = await db.query(`SELECT extensions.ST_Area(extensions.ST_Transform(geom, $3::int)) AS area FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, loteId, utm.epsg]);
  const lote = { id: Number(l.id), inscricao: l.inscricao, cod_lote: l.cod_lote, lon: Number(l.lon), lat: Number(l.lat), area_m2: Number(a.rows[0].area) };
  let zonas = [];
  try {
    const zs = await db.query(
      `SELECT upper(btrim(z.sigla)) AS sigla, max(z.nome) AS nome,
              sum(extensions.ST_Area(extensions.ST_Intersection(extensions.ST_Transform(z.geom, $3::int), extensions.ST_Transform(l.geom, $3::int)))) AS area
         FROM cad_zonas z, cad_lotes l
        WHERE l.cod_ibge = $1 AND l.id = $2 AND z.cod_ibge = $1 AND z.sigla IS NOT NULL AND z.geom OPERATOR(extensions.&&) l.geom AND extensions.ST_Intersects(z.geom, l.geom)
        GROUP BY 1 ORDER BY 3 DESC`, [ibge, loteId, utm.epsg]);
    zonas = zs.rows.map(z => ({ sigla: z.sigla, nome: z.nome, area_m2: Number(z.area), base_legal: null, tabela: [] }));
    if (zonas.length) {
      const siglas = zonas.map(z => z.sigla);
      const [rg, at] = await Promise.all([
        db.query(`SELECT sigla, nome, base_legal FROM cad_zona_regras WHERE cod_ibge = $1 AND sigla = ANY($2::text[])`, [ibge, siglas]),
        comTabela ? db.query(`SELECT sigla, cnae, descricao, situacao, condicao FROM cad_zona_atividades WHERE cod_ibge = $1 AND sigla = ANY($2::text[])`, [ibge, siglas]) : { rows: [] },
      ]);
      const por = new Map(zonas.map(z => [z.sigla, z]));
      rg.rows.forEach(r => { const z = por.get(r.sigla); if (z) { z.base_legal = r.base_legal && r.base_legal.trim() ? r.base_legal.trim() : null; z.nome = r.nome || z.nome; } });
      at.rows.forEach(r => { const z = por.get(r.sigla); if (z) z.tabela.push({ cnae: r.cnae, descricao: r.descricao, situacao: r.situacao, condicao: r.condicao }); });
    }
  } catch (e) { if (!semTabela(e, /cad_zona/)) throw e; zonas = []; }
  return { lote, zonas };
}
/** análise completa de uma consulta conferida: localiza o imóvel e decide */
async function analisar(ibge, d, automatica, loteForcado) {
  const loc = loteForcado != null ? { n: 1, id: loteForcado } : await localizar(ibge, d.imovel);
  const ctx = loc.id != null ? await contexto(ibge, loc.id, true) : null;
  const r = L.decidir({ automatica, lotes: loc.n, lote: ctx ? ctx.lote : null, zonas: ctx ? ctx.zonas : [], atividades: d.atividades });
  if (ctx) r.analise.lote = { id: ctx.lote.id, inscricao: ctx.lote.inscricao, cod_lote: ctx.lote.cod_lote, area_m2: Math.round(ctx.lote.area_m2 * 100) / 100 };
  return { r, lote: ctx ? ctx.lote : null };
}
/** endereço do lote pelo cadastro do município (nº 191): logradouro mais próximo (até 80 m), número predial, bairro e quadra */
async function enderecoDoLote(ibge, loteId) {
  const lt = await db.query(
    `SELECT l.id, l.inscricao, l.cod_lote, extensions.ST_X(c.p) AS lon, extensions.ST_Y(c.p) AS lat
       FROM cad_lotes l, LATERAL (SELECT extensions.ST_PointOnSurface(l.geom) AS p) c WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, loteId]);
  const l = lt.rows[0]; if (!l) return null;
  const o = { lote_id: Number(l.id), inscricao: l.inscricao, cod_lote: l.cod_lote, quadra: null, logradouro: null, numero: null, bairro: null, cep: null, lat: Number(l.lat), lon: Number(l.lon) };
  const tenta = async (re, fn) => { try { await fn(); } catch (e) { if (!semTabela(e, re)) throw e; } };
  await tenta(/cad_logradouros/, async () => {
    const r = await db.query(
      `SELECT e.nome FROM cad_logradouros e, cad_lotes l
        WHERE l.cod_ibge = $1 AND l.id = $2 AND e.cod_ibge = $1 AND e.nome IS NOT NULL AND btrim(e.nome) <> '' AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0015)
          AND extensions.ST_DWithin(e.geom::extensions.geography, l.geom::extensions.geography, 80)
        ORDER BY extensions.ST_Distance(e.geom::extensions.geography, l.geom::extensions.geography) LIMIT 1`, [ibge, loteId]);
    if (r.rows[0]) o.logradouro = r.rows[0].nome;
  });
  await tenta(/cad_bic/, async () => {
    const r = await db.query(
      `SELECT b.valores->>'numero_predial' AS n FROM cad_bic b
        WHERE b.cod_ibge = $1 AND b.entidade = 'lote' AND b.feicao_id = $2
          AND EXISTS (SELECT 1 FROM cad_bic_campos c WHERE c.cod_ibge = $1 AND c.entidade = 'lote' AND c.chave = 'numero_predial' AND c.ativo AND NOT c.sensivel)`, [ibge, loteId]);
    if (r.rows[0] && r.rows[0].n != null && String(r.rows[0].n).trim() !== '') o.numero = String(r.rows[0].n).trim();
  });
  if (o.numero == null) await tenta(/cad_edificacoes/, async () => {
    const r = await db.query(
      `SELECT DISTINCT btrim(e.numero_predial) AS n FROM cad_edificacoes e, cad_lotes l
        WHERE l.cod_ibge = $1 AND l.id = $2 AND e.cod_ibge = $1 AND e.numero_predial IS NOT NULL AND btrim(e.numero_predial) <> ''
          AND e.geom OPERATOR(extensions.&&) l.geom AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom)) LIMIT 2`, [ibge, loteId]);
    if (r.rows.length === 1) o.numero = r.rows[0].n;      // edificações do lote com números diferentes: não dá para dizer qual
  });
  await tenta(/cad_bairros/, async () => {
    const r = await db.query(`SELECT b.nome FROM cad_bairros b, cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2 AND b.cod_ibge = $1 AND b.nome IS NOT NULL
                                 AND extensions.ST_Contains(b.geom, extensions.ST_PointOnSurface(l.geom)) ORDER BY extensions.ST_Area(b.geom) LIMIT 1`, [ibge, loteId]);
    if (r.rows[0]) o.bairro = r.rows[0].nome;
  });
  await tenta(/cad_quadras/, async () => {
    const r = await db.query(`SELECT q.nome FROM cad_quadras q, cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2 AND q.cod_ibge = $1
                                 AND extensions.ST_Contains(q.geom, extensions.ST_PointOnSurface(l.geom)) ORDER BY extensions.ST_Area(q.geom) LIMIT 1`, [ibge, loteId]);
    if (r.rows[0]) o.quadra = r.rows[0].nome;
  });
  return o;
}

/* ── gravação ───────────────────────────────────────────────────────────── */
const COLS = `id, protocolo, origem, tipo, recebida_em, solicitante_nome, solicitante_documento, solicitante_email, solicitante_telefone, nome_empresarial, inscricao_imobiliaria, cadastro_imobiliario,
              endereco, atividades, area_m2, observacao, lote_id, status, automatica, motivo, orientacoes, analise, decidida_em, decidida_por_email, registrada_por_email,
              extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat`;
const evento = (q, cid, ibge, tipo, o) => q(
  `INSERT INTO loc_eventos (consulta_id, cod_ibge, tipo, de_status, para_status, motivo, automatico, por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [cid, ibge, tipo, o.de || null, o.para || null, o.motivo || null, !!o.automatico, o.por || null]);
/** recebe (ou reconhece a repetição de) uma consulta; devolve { linha, repetida } */
async function receber(ibge, d, origem, automatica, por) {
  const resumo = L.resumoPedido(d);
  const ja = await db.query(`SELECT ${COLS}, resumo_pedido FROM loc_consultas WHERE cod_ibge = $1 AND protocolo = $2`, [ibge, d.protocolo]);
  if (ja.rows[0]) {
    if (ja.rows[0].resumo_pedido !== resumo) throw erroHttp(409, 'o protocolo ' + d.protocolo + ' já foi recebido com outros dados');
    return { linha: ja.rows[0], repetida: true };
  }
  const { r, lote } = await analisar(ibge, d, automatica);
  const decidida = r.status !== 'em_analise';
  try {
    const linha = await transacao(async q => {
      const ins = await q(
        `INSERT INTO loc_consultas (cod_ibge, protocolo, origem, tipo, solicitante_nome, solicitante_documento, solicitante_email, solicitante_telefone, nome_empresarial, inscricao_imobiliaria,
                                    cadastro_imobiliario, endereco, atividades, area_m2, observacao, lote_id, geom, status, automatica, motivo, orientacoes, analise, decidida_em, resumo_pedido, registrada_por_email)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16,
                 CASE WHEN $17::float8 IS NULL THEN NULL ELSE extensions.ST_SetSRID(extensions.ST_MakePoint($17::float8, $18::float8), 4674) END,
                 $19, $20, $21, $22, $23::jsonb, CASE WHEN $20 THEN now() ELSE NULL END, $24, $25)
         RETURNING ${COLS}`,
        [ibge, d.protocolo, origem, d.tipo, d.solicitante.nome, d.solicitante.documento, d.solicitante.email, d.solicitante.telefone, d.nome_empresarial, d.imovel.inscricao, d.imovel.cadastro,
         JSON.stringify(d.imovel.endereco), JSON.stringify(d.atividades), d.area_m2, d.observacao, lote ? lote.id : null, lote ? lote.lon : null, lote ? lote.lat : null,
         r.status, decidida, r.motivo, r.orientacoes, JSON.stringify(r.analise), resumo, por]);
      const c = ins.rows[0];
      await evento(q, c.id, ibge, 'recebida', { para: 'em_analise', por, motivo: origem === 'manual' ? 'registrada no SGA' : 'recebida do integrador' });
      await evento(q, c.id, ibge, 'resposta_automatica', { de: 'em_analise', para: r.status, motivo: r.motivo, automatico: true });
      return c;
    });
    return { linha, repetida: false };
  } catch (e) {
    if (e && e.code === '23505') {      // duas entregas do mesmo protocolo ao mesmo tempo: vale a que gravou primeiro
      const de = await db.query(`SELECT ${COLS}, resumo_pedido FROM loc_consultas WHERE cod_ibge = $1 AND protocolo = $2`, [ibge, d.protocolo]);
      if (de.rows[0] && de.rows[0].resumo_pedido === resumo) return { linha: de.rows[0], repetida: true };
      throw erroHttp(409, 'o protocolo ' + d.protocolo + ' já foi recebido com outros dados');
    }
    throw e;
  }
}

/* ── INTEGRADOR ─────────────────────────────────────────────────────────── */
router.post('/:ibge/consultas', rotaInt(async (req, res, ibge, cfg) => {
  const d = L.conferirConsulta(req.body);
  const { linha, repetida } = await receber(ibge, d, 'redesim', !!cfg.resposta_automatica, null);
  res.status(repetida ? 200 : 201).json(Object.assign(L.respostaIntegrador(linha), { repetida }));
}));
const situacao = rotaInt(async (req, res, ibge) => {
  const p = L.conferirProtocolo(req.params.protocolo !== undefined ? req.params.protocolo : req.query.protocolo);
  const { rows } = await db.query(`SELECT ${COLS} FROM loc_consultas WHERE cod_ibge = $1 AND protocolo = $2`, [ibge, p]);
  if (!rows[0]) throw erroHttp(404, 'protocolo não encontrado');
  res.json(L.respostaIntegrador(rows[0]));
});
router.get('/:ibge/consulta/:protocolo', situacao);
router.get('/:ibge/consulta', situacao);          // ?protocolo=… para protocolo com barra, que nem todo servidor intermediário deixa passar no caminho
router.get('/:ibge/imovel', rotaInt(async (req, res, ibge) => {
  const im = { lote_id: null, inscricao: req.query.inscricao, cadastro: req.query.cadastro };
  if (!L.soChave(im.inscricao) && !L.soChave(im.cadastro)) throw erroHttp(400, 'informe a inscrição imobiliária (inscricao) ou o cadastro imobiliário (cadastro)');
  const loc = await localizar(ibge, im);
  if (!loc.n) throw erroHttp(404, 'imóvel não encontrado no cadastro do município');
  if (loc.id == null) throw erroHttp(409, 'há mais de um lote no cadastro com essa identificação');
  const e = await enderecoDoLote(ibge, loc.id);
  let municipio = null; try { const mu = await db.query('SELECT nome FROM municipios WHERE cod_ibge = $1', [ibge]); municipio = mu.rows[0] ? mu.rows[0].nome : null; } catch (_) {}
  res.json({ encontrado: true, imovel: Object.assign(e, { municipio, cod_ibge: ibge }), fonte: 'cadastro imobiliário do município no SGA (o CEP não consta do cadastro)' });
}));

/* ── PAINEL ─────────────────────────────────────────────────────────────── */
function saida(r, n, completo) {
  const doc = L.documentoVisivel(r.solicitante_documento, n.pessoais);
  const o = {
    id: Number(r.id), protocolo: r.protocolo, origem: r.origem, tipo: r.tipo, recebida_em: r.recebida_em, status: r.status, status_texto: L.STATUS[r.status], automatica: !!r.automatica,
    solicitante: { nome: r.solicitante_nome, documento: doc.documento, documento_restrito: doc.restrito }, nome_empresarial: r.nome_empresarial,
    inscricao_imobiliaria: r.inscricao_imobiliaria, cadastro_imobiliario: r.cadastro_imobiliario, lote_id: r.lote_id == null ? null : Number(r.lote_id),
    atividades: (r.atividades || []).map(a => ({ cnae: a.cnae, cnae_formatado: V.cnaeFormatado(a.cnae), principal: !!a.principal, descricao: a.descricao || null })),
    decidida_em: r.decidida_em, motivo: r.motivo,
  };
  if (completo) {
    Object.assign(o, { endereco: r.endereco || {}, area_m2: r.area_m2 == null ? null : Number(r.area_m2), observacao: r.observacao, orientacoes: r.orientacoes, analise: r.analise || {},
                       lat: r.lat == null ? null : Number(r.lat), lon: r.lon == null ? null : Number(r.lon), decidida_por: r.automatica ? null : r.decidida_por_email, registrada_por: r.registrada_por_email });
    const temContato = !!(r.solicitante_email || r.solicitante_telefone);
    if (n.pessoais) Object.assign(o.solicitante, { email: r.solicitante_email, telefone: r.solicitante_telefone });
    else o.solicitante.contato_restrito = temContato;
  }
  return o;
}
const temPessoal = r => !!((r.solicitante_documento && r.solicitante_documento.length === 11) || r.solicitante_email || r.solicitante_telefone);
/** registra o acesso a dado pessoal; se o registro falhar, o dado não é entregue (não há acesso sem registro) */
async function comRegistro(req, ibge, n, acao, alvo) {
  if (!n.pessoais) return n;
  try { await bic.anotar(null, ibge, req.usuario, acao, alvo); return n; }
  catch (e) { console.error('[locacional] registro de acesso', e && e.message); return Object.assign({}, n, { pessoais: false }); }
}
function filtros(q, ibge, n) {
  const onde = ['cod_ibge = $1'], par = [ibge], add = v => { par.push(v); return '$' + par.length; };
  const data = (v, nome) => { if (v == null || v === '') return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || isNaN(Date.parse(v + 'T00:00:00Z'))) throw erroHttp(400, 'data ' + nome + ' inválida (use AAAA-MM-DD)'); return String(v); };
  const prot = String(q.protocolo || '').trim().slice(0, 60);
  if (prot) onde.push(`lower(protocolo) LIKE ${add('%' + likeSeguro(prot.toLowerCase()) + '%')} ESCAPE '\\'`);
  const de = data(q.de, 'inicial'), ate = data(q.ate, 'final');
  if (de && ate && de > ate) throw erroHttp(400, 'a data inicial é depois da final');
  if (de) onde.push(`recebida_em >= (${add(de)}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`);
  if (ate) onde.push(`recebida_em < ((${add(ate)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
  const sol = String(q.solicitante || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (sol) {
    const t = add('%' + likeSeguro(semAcento(sol)) + '%'), partes = [`${SEM_ACENTO('solicitante_nome')} LIKE ${t} ESCAPE '\\'`, `${SEM_ACENTO('nome_empresarial')} LIKE ${t} ESCAPE '\\'`];
    const doc = P.soDoc(sol);
    if (doc.length >= 3 && /^[0-9A-Z.\/ -]+$/i.test(sol) && /\d/.test(sol))     // só documento: o CPF entra na busca apenas de quem vê dados pessoais
      partes.push(`(solicitante_documento LIKE ${add(likeSeguro(doc) + '%')} ESCAPE '\\' AND (char_length(solicitante_documento) = 14 OR ${add(!!n.pessoais)}::boolean))`);
    onde.push('(' + partes.join(' OR ') + ')');
  }
  const st = String(q.status || '').split(',').map(s => s.trim()).filter(Boolean);
  if (st.length) { if (st.some(s => !L.STATUS[s])) throw erroHttp(400, 'status inválido (em_analise, deferido ou indeferido)'); onde.push(`status = ANY(${add(st)}::text[])`); }
  return { onde: onde.join(' AND '), par };
}
const POR_PAGINA = 50, MAX_CSV = 5000;
/** campo do CSV: texto que começa com sinal de fórmula ganha apóstrofo (a planilha não o executa); aspas quando tem separador, aspas ou quebra de linha */
const csvCampo = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const dataBR = d => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

router.get('/:ibge/painel/consultas', exigirLogin, rota(async (req, res, ibge) => {
  let n = await leitor(req, ibge);
  const f = filtros(req.query, ibge, n);
  if (req.query.formato === 'csv') {
    const { rows } = await db.query(`SELECT ${COLS} FROM loc_consultas WHERE ${f.onde} ORDER BY recebida_em DESC, id DESC LIMIT ${MAX_CSV + 1}`, f.par);
    if (rows.length > MAX_CSV) throw erroHttp(413, 'mais de ' + MAX_CSV + ' consultas: use os filtros para exportar em partes');
    if (rows.some(temPessoal)) n = await comRegistro(req, ibge, n, 'consultas locacionais: exportação com dados do solicitante', rows.length + ' consulta(s)');
    const linhas = [['Protocolo', 'Recebida em', 'Origem', 'Solicitante', 'Documento', 'Nome empresarial', 'Inscrição imobiliária', 'Lote (id)', 'Atividades (CNAE)', 'Status', 'Resposta', 'Decidida em', 'Motivo']];
    rows.forEach(r => { const d = L.documentoVisivel(r.solicitante_documento, n.pessoais);
      linhas.push([r.protocolo, dataBR(r.recebida_em), r.origem === 'manual' ? 'registrada no SGA' : 'REDESIM', r.solicitante_nome, d.restrito ? 'restrito' : d.documento, r.nome_empresarial, r.inscricao_imobiliaria, r.lote_id,
                   (r.atividades || []).map(a => V.cnaeFormatado(a.cnae)).join(', '), L.STATUS[r.status], r.status === 'em_analise' ? '' : r.automatica ? 'automática' : 'analista', dataBR(r.decidida_em), r.motivo]); });
    return res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="consultas-locacionais-' + ibge + '.csv"', 'Cache-Control': 'no-store', 'Access-Control-Expose-Headers': 'Content-Disposition' })
      .send('\ufeff' + linhas.map(l => l.map(csvCampo).join(';')).join('\r\n') + '\r\n');
  }
  const pagina = Math.max(1, Math.min(100000, parseInt(req.query.pagina, 10) || 1));
  const [tot, lst, geral] = await Promise.all([
    db.query(`SELECT count(*)::int AS n FROM loc_consultas WHERE ${f.onde}`, f.par),
    db.query(`SELECT ${COLS} FROM loc_consultas WHERE ${f.onde} ORDER BY recebida_em DESC, id DESC LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`, f.par),
    db.query(`SELECT status, count(*)::int AS n FROM loc_consultas WHERE cod_ibge = $1 GROUP BY status`, [ibge]),
  ]);
  const por = { em_analise: 0, deferido: 0, indeferido: 0 }; geral.rows.forEach(r => { por[r.status] = r.n; });
  res.set('Cache-Control', 'no-store').json({ habilitado: true, admin: n.admin, decidir: n.decidir, pessoais: n.pessoais, status: L.STATUS, por_status: por, total: tot.rows[0].n, pagina, por_pagina: POR_PAGINA,
                                              consultas: lst.rows.map(r => saida(r, n, false)) });
}));

async function consultaDe(q, ibge, id, travar) {
  const { rows } = await q(`SELECT ${COLS} FROM loc_consultas WHERE cod_ibge = $1 AND id = $2${travar ? ' FOR UPDATE' : ''}`, [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'consulta não encontrada'); return rows[0];
}
router.get('/:ibge/painel/consulta/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  let n = await leitor(req, ibge);
  const r = await consultaDe((s, p) => db.query(s, p), ibge, id);
  if (temPessoal(r)) n = await comRegistro(req, ibge, n, 'consulta locacional: dados do solicitante', 'consulta ' + id);
  const ev = await db.query(`SELECT tipo, de_status, para_status, motivo, automatico, por_email, feito_em FROM loc_eventos WHERE consulta_id = $1 ORDER BY id`, [id]);
  res.set('Cache-Control', 'no-store').json({ admin: n.admin, decidir: n.decidir, consulta: saida(r, n, true),
    eventos: ev.rows.map(e => ({ tipo: e.tipo, de: e.de_status, para: e.para_status, motivo: e.motivo, automatico: !!e.automatico, por: e.automatico ? null : e.por_email, feito_em: e.feito_em })) });
}));

router.post('/:ibge/painel/consultas', exigirLogin, rota(async (req, res, ibge) => {
  const n = await decisor(req, ibge);
  const d = L.conferirConsulta(req.body);
  let auto = true; { const c = await db.query('SELECT resposta_automatica FROM loc_integracao WHERE cod_ibge = $1', [ibge]); if (c.rows[0]) auto = !!c.rows[0].resposta_automatica; }
  const { linha, repetida } = await receber(ibge, d, 'manual', auto, req.usuario.email || null);
  if (repetida) throw Object.assign(erroHttp(409, 'o protocolo ' + d.protocolo + ' já está registrado'), { dados: { id: Number(linha.id) } });
  res.status(201).json({ consulta: saida(linha, n, true) });
}));

router.post('/:ibge/painel/consulta/:id/decisao', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await decisor(req, ibge);
  const d = L.conferirDecisao(req.body), por = req.usuario.email || null;
  const r = await transacao(async q => {
    const c = await consultaDe(q, ibge, id, true);
    if (c.status !== 'em_analise') throw erroHttp(409, 'só as consultas em análise podem ser deferidas ou indeferidas (esta está ' + L.STATUS[c.status].toLowerCase() + ')');
    const u = await q(`UPDATE loc_consultas SET status = $3, automatica = false, motivo = $4, orientacoes = $5, decidida_em = now(), decidida_por_email = $6 WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`,
      [ibge, id, d.status, d.motivo, d.orientacoes, por]);
    await evento(q, id, ibge, d.status === 'deferido' ? 'deferida' : 'indeferida', { de: 'em_analise', para: d.status, motivo: d.motivo, por });
    return u.rows[0];
  });
  res.json({ consulta: saida(r, n, true) });
}));

router.post('/:ibge/painel/consulta/:id/reabrir', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirAdm(req, ibge);
  const motivo = L.conferirMotivo(req.body && req.body.motivo, 'da reabertura'), por = req.usuario.email || null;
  const r = await transacao(async q => {
    const c = await consultaDe(q, ibge, id, true);
    if (c.status === 'em_analise') throw erroHttp(409, 'a consulta já está em análise');
    const u = await q(`UPDATE loc_consultas SET status = 'em_analise', automatica = false, motivo = NULL, orientacoes = NULL, decidida_em = NULL, decidida_por_email = NULL WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`, [ibge, id]);
    await evento(q, id, ibge, 'reaberta', { de: c.status, para: 'em_analise', motivo, por });
    return u.rows[0];
  });
  res.json({ consulta: saida(r, n, true) });
}));

router.put('/:ibge/painel/consulta/:id/lote', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await decisor(req, ibge);
  const b = req.body || {}, pt = b.ponto;
  let loteId = idDe(b.lote_id);
  const comPonto = loteId == null && Array.isArray(pt) && pt.length === 2 && pt.every(v => typeof v === 'number' && Number.isFinite(v)) && Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90;
  if (loteId == null && !comPonto) throw erroHttp(400, 'informe o lote (lote_id) ou um ponto dentro dele (ponto: [longitude, latitude])');
  const atual = await consultaDe((s, p) => db.query(s, p), ibge, id);      // o status é conferido mais abaixo, com a linha travada
  if (comPonto) {
    const r = await db.query(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND extensions.ST_Intersects(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2::float8, $3::float8), 4674)) ORDER BY extensions.ST_Area(geom) LIMIT 1`, [ibge, pt[0], pt[1]]);
    if (!r.rows[0]) throw erroHttp(404, 'nenhum lote do cadastro neste ponto');
    loteId = Number(r.rows[0].id);
  } else {
    const ok = await db.query('SELECT 1 FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, loteId]);
    if (!ok.rows[0]) throw erroHttp(404, 'lote não encontrado no cadastro');
  }
  const { r, lote } = await analisar(ibge, { imovel: {}, atividades: atual.atividades || [] }, true, loteId);
  const por = req.usuario.email || null;
  const lin = await transacao(async q => {
    const c = await consultaDe(q, ibge, id, true);
    if (c.status !== 'em_analise') throw erroHttp(409, 'só dá para vincular o lote de uma consulta em análise');
    const u = await q(`UPDATE loc_consultas SET lote_id = $3, geom = extensions.ST_SetSRID(extensions.ST_MakePoint($4::float8, $5::float8), 4674), analise = $6::jsonb WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`,
      [ibge, id, lote.id, lote.lon, lote.lat, JSON.stringify(r.analise)]);
    await evento(q, id, ibge, 'lote_vinculado', { de: 'em_analise', para: 'em_analise', motivo: 'lote ' + lote.id + ' vinculado; pela tabela de atividades o resultado seria: ' + L.STATUS[r.status].toLowerCase(), por });
    return u.rows[0];
  });
  res.json({ consulta: saida(lin, n, true), sugestao: { status: r.status, status_texto: L.STATUS[r.status], motivo: r.motivo, orientacoes: r.orientacoes } });
}));

const MAX_MAPA = 2000;
router.get('/:ibge/painel/mapa', exigirLogin, rota(async (req, res, ibge) => {
  await leitor(req, ibge);
  const onde = ['cod_ibge = $1', 'geom IS NOT NULL'], par = [ibge];
  if (req.query.bbox != null && req.query.bbox !== '') {
    const b = String(req.query.bbox).split(',').map(Number);
    if (b.length !== 4 || b.some(v => !Number.isFinite(v)) || !(b[0] < b[2] && b[1] < b[3]) || Math.abs(b[0]) > 180 || Math.abs(b[2]) > 180 || Math.abs(b[1]) > 90 || Math.abs(b[3]) > 90) throw erroHttp(400, 'área inválida (bbox = oeste,sul,leste,norte)');
    par.push(b[0], b[1], b[2], b[3]); onde.push('geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674)');
  }
  const st = String(req.query.status || '').split(',').map(s => s.trim()).filter(Boolean);
  if (st.length) { if (st.some(s => !L.STATUS[s])) throw erroHttp(400, 'status inválido (em_analise, deferido ou indeferido)'); par.push(st); onde.push(`status = ANY($${par.length}::text[])`); }
  const { rows } = await db.query(`SELECT id, protocolo, recebida_em, status, lote_id, extensions.ST_X(geom) AS lon, extensions.ST_Y(geom) AS lat FROM loc_consultas
                                    WHERE ${onde.join(' AND ')} ORDER BY recebida_em DESC, id DESC LIMIT ${MAX_MAPA + 1}`, par);
  const cortado = rows.length > MAX_MAPA;
  res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', cortado, maximo: MAX_MAPA, status: L.STATUS,
    features: rows.slice(0, MAX_MAPA).map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [Number(r.lon), Number(r.lat)] },
      properties: { id: Number(r.id), protocolo: r.protocolo, recebida_em: r.recebida_em, status: r.status, status_texto: L.STATUS[r.status], lote_id: r.lote_id == null ? null : Number(r.lote_id) } })) });
}));

/* ── integração (administrador) ─────────────────────────────────────────── */
const cfgSaida = (c, ibge) => ({ habilitado: true, ativa: !!(c && c.ativa), resposta_automatica: c ? !!c.resposta_automatica : true, tem_chave: !!(c && c.chave_hash), chave_final: c ? c.chave_final : null,
  chave_criada_em: c ? c.chave_criada_em : null, chave_criada_por: c ? c.chave_criada_por_email : null, atualizado_em: c ? c.atualizado_em : null,
  rotas: { receber: 'POST /api/redesim/' + ibge + '/consultas', situacao: 'GET /api/redesim/' + ibge + '/consulta/{protocolo}', imovel: 'GET /api/redesim/' + ibge + '/imovel?inscricao={inscrição}' },
  cabecalho: 'X-SGA-Chave' });
const CFG = 'ativa, resposta_automatica, chave_hash, chave_final, chave_criada_em, chave_criada_por_email, atualizado_em';
router.get('/:ibge/painel/integracao', exigirLogin, rota(async (req, res, ibge) => {
  await exigirAdm(req, ibge);
  const { rows } = await db.query(`SELECT ${CFG} FROM loc_integracao WHERE cod_ibge = $1`, [ibge]);
  res.set('Cache-Control', 'no-store').json(cfgSaida(rows[0], ibge));
}));
router.put('/:ibge/painel/integracao', exigirLogin, rota(async (req, res, ibge) => {
  await exigirAdm(req, ibge);
  const b = req.body || {};
  if (typeof b.ativa !== 'boolean' || typeof b.resposta_automatica !== 'boolean') throw erroHttp(400, 'informe ativa e resposta_automatica (verdadeiro ou falso)');
  if (b.ativa) { const c = await db.query('SELECT chave_hash FROM loc_integracao WHERE cod_ibge = $1', [ibge]); if (!c.rows[0] || !c.rows[0].chave_hash) throw erroHttp(409, 'gere a chave de integração antes de ligar o recebimento'); }
  const { rows } = await db.query(
    `INSERT INTO loc_integracao (cod_ibge, ativa, resposta_automatica, atualizado_por_email) VALUES ($1, $2, $3, $4)
     ON CONFLICT (cod_ibge) DO UPDATE SET ativa = excluded.ativa, resposta_automatica = excluded.resposta_automatica, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()
     RETURNING ${CFG}`, [ibge, b.ativa, b.resposta_automatica, req.usuario.email || null]);
  res.json(cfgSaida(rows[0], ibge));
}));
router.post('/:ibge/painel/integracao/chave', exigirLogin, rota(async (req, res, ibge) => {
  await exigirAdm(req, ibge);
  const chave = L.novaChave(), email = req.usuario.email || null;
  const { rows } = await db.query(
    `INSERT INTO loc_integracao (cod_ibge, chave_hash, chave_final, chave_criada_em, chave_criada_por_email, atualizado_por_email) VALUES ($1, $2, $3, now(), $4, $4)
     ON CONFLICT (cod_ibge) DO UPDATE SET chave_hash = excluded.chave_hash, chave_final = excluded.chave_final, chave_criada_em = now(), chave_criada_por_email = excluded.chave_criada_por_email,
                                         atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()
     RETURNING ${CFG}`, [ibge, L.resumoChave(chave), chave.slice(-4), email]);
  res.set('Cache-Control', 'no-store').status(201).json(Object.assign(cfgSaida(rows[0], ibge), { chave, aviso: 'Guarde a chave agora: ela não é mostrada de novo. A chave anterior deixou de valer.' }));
}));
router.delete('/:ibge/painel/integracao/chave', exigirLogin, rota(async (req, res, ibge) => {
  await exigirAdm(req, ibge);
  const { rows } = await db.query(
    `UPDATE loc_integracao SET chave_hash = NULL, chave_final = NULL, chave_criada_em = NULL, chave_criada_por_email = NULL, ativa = false, atualizado_por_email = $2, atualizado_em = now()
      WHERE cod_ibge = $1 RETURNING ${CFG}`, [ibge, req.usuario.email || null]);
  res.json(cfgSaida(rows[0], ibge));
}));

module.exports = router;
module.exports._t = { tentativas, MAX_ERROS };

/**
 * SGA — SINTER / CIB (F140: Planalto nº 216 e 217; Nova Prata NP53) · regras em server/sinter.js · chamadas em server/sinterCliente.js
 *
 * /api/sinter — LEITURA (login e a permissão de pesquisa no município):
 *   GET  /:ibge/situacao                 quantos lotes têm CIB, ambiente em uso, se a correspondência está pronta
 *   GET  /:ibge/lote/:id                 o CIB do lote (produção e, à parte, o de testes), com o histórico · nº 216
 *   GET  /:ibge/lista?situacao=com|sem&busca=&pagina=&formato=csv   lotes com e sem CIB
 *
 * /api/sinter — ADMINISTRADOR:
 *   GET|PUT /:ibge/config                ambiente (teste ou produção) e correspondência dos campos
 *   POST /:ibge/selecao                  { tipo: sem_cib | com_cib | todos } → ids dos lotes (para a tela percorrer em partes)
 *   POST /:ibge/conferir                 { ids (até 2.000) } monta a UI de cada lote e confere as regras do manual; não envia nada
 *   POST /:ibge/arquivo                  { tipo: sem_cib | ids, ids } → .zip com o NDJSON de inclusão, para "Enviar Arquivo de Imóveis" na tela do Sinter
 *   POST /:ibge/enviar                   { ids (até 200) } envia ao Sinter (1 lote: inclusão de uma UI; mais: inclusão de múltiplas UIs)
 *                                        e grava no cadastro o CIB devolvido · nº 217
 *   POST /:ibge/consultar                { ids (até 50) } consulta no Sinter, pela inscrição, as UIs já cadastradas e grava o CIB · NP53
 *   GET  /:ibge/lote/:id/comparar        a UI montada pelo SGA ao lado do que o Sinter devolve para o mesmo imóvel · nº 216
 *   PUT  /:ibge/lote/:id/cib             { cib, ambiente, motivo, mesmo_assim } grava o CIB digitado
 *   DELETE /:ibge/lote/:id/cib           { ambiente, motivo } tira o CIB do lote
 *   POST /:ibge/cibs                     { itens: [{ inscricao, cib }] (até 2.000), ambiente, motivo, mesmo_assim } grava os CIBs de uma planilha
 *   GET  /:ibge/envios?pagina=  ·  GET /:ibge/envio/:id      envios feitos e o resultado de cada lote
 *
 * O envio leva só dados do imóvel (dados gerais, áreas e endereço): nenhum dado de pessoa sai do SGA.
 * Sem as credenciais do Sinter nas variáveis de ambiente do servidor, enviar, consultar e comparar respondem 409 e o resto funciona
 * (arquivo para a tela do Sinter e CIB digitado ou por planilha). Tabelas: migração 2026-12-22_sinter_cib.sql — sem ela, 503.
 */
const express = require('express');
const crypto = require('node:crypto');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const PERM = require('../permissoes');
const S = require('../sinter');
const C = require('../sinterCliente');
const X = require('../xlsx');
const acessos = require('./acessos');

const erroHttp = (status, message, dados) => Object.assign(new Error(message), { status, dados });
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}, e.sem_credenciais ? { sem_credenciais: true } : {}));
  if (e && e.code === '42P01' && /"cib_/.test(e.message || '')) return res.status(503).json({ erro: 'o SINTER/CIB ainda não foi habilitado neste ambiente', habilitado: false });
  console.error('[sinter]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o pedido do SINTER/CIB' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}
const ler = PERM.exigirPermissao('pesquisa');
const NORM = c => `upper(regexp_replace(coalesce(${c}, ''), '[^0-9A-Za-z]', '', 'g'))`;
const soChave = v => String(v == null ? '' : v).replace(/[^0-9A-Za-z]/g, '').toUpperCase();
const motivoDe = b => String((b && b.motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
const ambienteDe = (v, padrao) => (v == null || v === '' ? padrao : v in S.AMBIENTES ? v : null);
function idsDe(v, max) {
  if (!Array.isArray(v) || !v.length) throw erroHttp(400, 'informe os lotes');
  if (v.length > max) throw erroHttp(400, 'até ' + max.toLocaleString('pt-BR') + ' lotes por vez');
  const ids = v.map(idDe); if (ids.some(x => x == null)) throw erroHttp(400, 'identificador de lote inválido');
  return [...new Set(ids)];
}

/* ── configuração ────────────────────────────────────────────────────────── */
async function config(ibge, q) {
  const r = await (q || ((s, p) => db.query(s, p)))('SELECT ambiente, correspondencia, atualizado_por_email, atualizado_em FROM cib_config WHERE cod_ibge = $1', [ibge]);
  return r.rows[0] || { ambiente: 'teste', correspondencia: {}, atualizado_por_email: null, atualizado_em: null };
}
/** campos ativos e não restritos do BIC do lote: só eles podem ser fonte de um campo enviado */
async function bicLivres(ibge) {
  try { return (await db.query(`SELECT chave, rotulo, tipo FROM cad_bic_campos WHERE cod_ibge = $1 AND entidade = 'lote' AND ativo AND NOT sensivel ORDER BY ordem, id`, [ibge])).rows; }
  catch (e) { if (e.code === '42P01') return []; throw e; }
}
/** a correspondência gravada, sem as fontes do BIC que deixaram de existir ou viraram restritas */
function corrValida(corr, livres) {
  const ok = new Set(livres.map(c => c.chave)), sai = {};
  Object.entries(corr || {}).forEach(([k, e]) => { if (S.POR_CAMPO[k] && (e.fonte !== 'bic' || ok.has(e.chave))) sai[k] = e; });
  sai.inscricaoImobiliaria = { fonte: 'coluna', chave: 'inscricao' };          // a UI é sempre identificada pela inscrição do lote
  return sai;
}
async function pronta(ibge) {
  const [cfg, livres] = await Promise.all([config(ibge), bicLivres(ibge)]);
  const corr = corrValida(cfg.correspondencia, livres), faltas = S.faltasDaCorrespondencia(corr);
  if (faltas.length) throw erroHttp(409, 'a correspondência dos campos ainda não está pronta: falta a fonte de ' + faltas.map(f => S.POR_CAMPO[f].rotulo).join(', '), { faltas });
  return { ambiente: cfg.ambiente, corr, livres };
}

/* ── os lotes e os valores de cada fonte ─────────────────────────────────── */
const FUSO = `(floor((extensions.ST_X(extensions.ST_PointOnSurface(l.geom)) + 180) / 6)::int + 1)`;
/** dados brutos de cada lote pedido, só com as fontes que a correspondência usa */
async function brutos(ibge, ids, corr, ambiente, livres) {
  const u = S.fontesUsadas(corr), rua = u.sga.has('logradouro_nome') || u.sga.has('logradouro_tipo'), bairro = u.sga.has('bairro_nome') || u.sga.has('tem_bairro');
  const { rows } = await db.query(
    `SELECT l.id, l.inscricao, l.cod_lote, ${u.atributos ? 'l.atributos' : 'NULL::jsonb AS atributos'}, ${u.bic ? 'b.valores' : 'NULL::jsonb'} AS bic,
            ${u.sga.has('area_lote') ? `CASE WHEN ${FUSO} BETWEEN 18 AND 25 AND extensions.ST_Y(extensions.ST_PointOnSurface(l.geom)) < 0
                                             THEN extensions.ST_Area(extensions.ST_Transform(l.geom, 31960 + ${FUSO})) END` : 'NULL::float8'} AS area_lote,
            ${rua ? 'lg.nome' : 'NULL::text'} AS logradouro_nome, ${rua ? 'lg.tipo' : 'NULL::text'} AS logradouro_tipo, ${bairro ? 'ba.nome' : 'NULL::text'} AS bairro_nome,
            CASE WHEN l.inscricao IS NULL OR btrim(l.inscricao) = '' THEN 0
                 ELSE (SELECT count(*) FROM cad_lotes x WHERE x.cod_ibge = l.cod_ibge AND x.inscricao = l.inscricao)::int END AS repetida,
            c.cib, c.situacao, c.dv_ok
       FROM cad_lotes l
       ${u.bic ? `LEFT JOIN cad_bic b ON b.cod_ibge = l.cod_ibge AND b.entidade = 'lote' AND b.feicao_id = l.id` : ''}
       LEFT JOIN cib_imoveis c ON c.cod_ibge = l.cod_ibge AND c.lote_id = l.id AND c.ambiente = $3
       ${rua ? `LEFT JOIN LATERAL (SELECT e.nome, e.tipo FROM cad_logradouros e
                  WHERE e.cod_ibge = l.cod_ibge AND e.nome IS NOT NULL AND btrim(e.nome) <> '' AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0015)
                    AND extensions.ST_DWithin(e.geom::extensions.geography, l.geom::extensions.geography, 80)
                  ORDER BY extensions.ST_Distance(e.geom::extensions.geography, l.geom::extensions.geography), e.id LIMIT 1) lg ON true` : ''}
       ${bairro ? `LEFT JOIN LATERAL (SELECT bb.nome FROM cad_bairros bb
                  WHERE bb.cod_ibge = l.cod_ibge AND bb.nome IS NOT NULL AND btrim(bb.nome) <> '' AND extensions.ST_Contains(bb.geom, extensions.ST_PointOnSurface(l.geom))
                  ORDER BY extensions.ST_Area(bb.geom), bb.id LIMIT 1) ba ON true` : ''}
      WHERE l.cod_ibge = $1 AND l.id = ANY($2::bigint[]) ORDER BY l.id`, [ibge, ids, ambiente]);
  const ok = new Set(livres.map(c => c.chave));
  return rows.map(r => ({ id: Number(r.id), inscricao: r.inscricao == null ? null : String(r.inscricao).trim() || null, cod_lote: r.cod_lote, atributos: r.atributos || {},
    bic: Object.fromEntries(Object.entries(r.bic || {}).filter(([k]) => ok.has(k))), repetida: r.repetida,
    sga: { area_lote: r.area_lote == null ? null : Number(r.area_lote), logradouro_nome: r.logradouro_nome, logradouro_tipo: r.logradouro_tipo, bairro_nome: r.bairro_nome, tem_bairro: bairro ? r.bairro_nome != null : null },
    cib: r.cib, situacao: r.situacao, dv_ok: r.dv_ok }));
}
/** cada lote com a UI montada e o que impede o envio */
async function montados(ibge, ids, p) {
  return (await brutos(ibge, ids, p.corr, p.ambiente, p.livres)).map(l => {
    const m = S.montarUi(l, p.corr);
    return { lote_id: l.id, inscricao: l.inscricao, cod_lote: l.cod_lote, cib: l.cib, ui: m.ui, problemas: m.problemas, avisos: m.avisos };
  });
}

/* ── gravação do CIB no lote ─────────────────────────────────────────────── */
/**
 * Grava (ou troca) o CIB de um lote num ambiente, com o evento no histórico. → 'gravado' | 'alterado' | 'igual'
 * Lança 409 quando o CIB já está em outro lote do município.
 */
async function gravarCib(q, ibge, ambiente, loteId, d, usuario) {
  const outro = await q('SELECT lote_id FROM cib_imoveis WHERE cod_ibge = $1 AND ambiente = $2 AND cib = $3 AND lote_id <> $4', [ibge, ambiente, d.cib, loteId]);
  if (outro.rows[0]) throw erroHttp(409, 'o CIB ' + S.cibFormatado(d.cib) + ' já está gravado em outro lote do município (id ' + outro.rows[0].lote_id + ')', { outro_lote: Number(outro.rows[0].lote_id) });
  const at = await q('SELECT cib, situacao FROM cib_imoveis WHERE cod_ibge = $1 AND lote_id = $2 AND ambiente = $3 FOR UPDATE', [ibge, loteId, ambiente]);
  const antes = at.rows[0] ? at.rows[0].cib : null;
  if (antes === d.cib) {             // mesmo CIB: só a situação informada pelo Sinter se atualiza; CIB digitado ou de planilha não mexe no que veio do Sinter
    if ((d.origem === 'envio' || d.origem === 'consulta') && (at.rows[0].situacao || null) !== (d.situacao || null)) {
      await q('UPDATE cib_imoveis SET situacao = $4, atualizado_em = now() WHERE cod_ibge = $1 AND lote_id = $2 AND ambiente = $3', [ibge, loteId, ambiente, d.situacao || null]);
    }
    return 'igual';
  }
  await q(`INSERT INTO cib_imoveis (cod_ibge, lote_id, ambiente, inscricao, cib, dv_ok, situacao, origem, envio_id, atualizado_por_email)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (cod_ibge, lote_id, ambiente) DO UPDATE SET inscricao = excluded.inscricao, cib = excluded.cib, dv_ok = excluded.dv_ok, situacao = excluded.situacao,
             origem = excluded.origem, envio_id = excluded.envio_id, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`,
    [ibge, loteId, ambiente, d.inscricao || null, d.cib, !!d.dv_ok, d.situacao || null, d.origem, d.envio_id || null, usuario.email]);
  await q('INSERT INTO cib_eventos (cod_ibge, lote_id, ambiente, evento, antes, depois, origem, motivo, por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
    [ibge, loteId, ambiente, antes ? 'alterado' : 'gravado', antes, d.cib, d.origem, d.motivo || null, usuario.email]);
  return antes ? 'alterado' : 'gravado';
}
/** CIB digitado: formato sempre; dígito verificador, a não ser que o administrador confirme */
function cibDigitado(v, mesmoAssim) {
  const c = S.cibConferido(v);
  if (!c) throw erroHttp(400, 'CIB inválido: são 7 caracteres (letras e números, sem I, L, O e U) e 1 dígito verificador, como AAAAAAA-D');
  if (!c.dv_ok && !mesmoAssim) throw erroHttp(400, 'o dígito verificador do CIB ' + S.cibFormatado(c.cib) + ' não confere com a regra da Receita Federal: confira a digitação', { dv: false });
  return c;
}

/* ── leitura ─────────────────────────────────────────────────────────────── */
router.get('/:ibge/situacao', ler, rota(async (req, res, ibge) => {
  const [cfg, livres] = await Promise.all([config(ibge), bicLivres(ibge)]);
  const corr = corrValida(cfg.correspondencia, livres), faltas = S.faltasDaCorrespondencia(corr);
  const n = await db.query(
    `SELECT count(DISTINCT l.id)::int AS lotes, count(DISTINCT l.id) FILTER (WHERE l.inscricao IS NULL OR btrim(l.inscricao) = '')::int AS sem_inscricao,
            count(c.id) FILTER (WHERE c.ambiente = 'producao')::int AS com_cib, count(c.id) FILTER (WHERE c.ambiente = 'teste')::int AS com_cib_teste
       FROM cad_lotes l LEFT JOIN cib_imoveis c ON c.cod_ibge = l.cod_ibge AND c.lote_id = l.id WHERE l.cod_ibge = $1`, [ibge]);
  const admin = !!req.usuario.admin;
  res.json(Object.assign({ habilitado: true, admin, ambiente: cfg.ambiente, ambiente_nome: S.AMBIENTES[cfg.ambiente].nome, correspondencia_pronta: !faltas.length, faltas,
    consulta_oficial: S.CONSULTA_OFICIAL, manual: S.MANUAL, tela_sinter: S.AMBIENTES[cfg.ambiente].tela }, n.rows[0], admin ? { credenciais: C.temCredenciais(ibge) } : {}));
}));

const VISTA = c => ({ cib: c.cib, formatado: S.cibFormatado(c.cib), dv_ok: c.dv_ok, situacao: c.situacao, origem: c.origem, atualizado_em: c.atualizado_em, ambiente: c.ambiente, ambiente_nome: S.AMBIENTES[c.ambiente].nome });
router.get('/:ibge/lote/:id', ler, rota(async (req, res, ibge, id) => {
  const lt = await db.query('SELECT id, inscricao FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, id]);
  if (!lt.rows[0]) throw erroHttp(404, 'o lote não existe neste município');
  const [c, ev] = await Promise.all([
    db.query('SELECT cib, dv_ok, situacao, origem, atualizado_em, ambiente FROM cib_imoveis WHERE cod_ibge = $1 AND lote_id = $2', [ibge, id]),
    db.query('SELECT ambiente, evento, antes, depois, origem, motivo, em FROM cib_eventos WHERE cod_ibge = $1 AND lote_id = $2 ORDER BY em DESC, id DESC LIMIT 20', [ibge, id])]);
  const de = a => { const x = c.rows.find(r => r.ambiente === a); return x ? VISTA(x) : null; };
  res.json({ habilitado: true, lote_id: id, inscricao: lt.rows[0].inscricao, cib: de('producao'), cib_teste: de('teste'), consulta_oficial: S.CONSULTA_OFICIAL, admin: !!req.usuario.admin,
    historico: ev.rows.map(e => Object.assign({}, e, { antes: e.antes && S.cibFormatado(e.antes), depois: e.depois && S.cibFormatado(e.depois), ambiente_nome: S.AMBIENTES[e.ambiente].nome })) });
}));

const csvCampo = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const POR_PAGINA = 50, MAX_CSV = 60000;
router.get('/:ibge/lista', ler, rota(async (req, res, ibge) => {
  const cfg = await config(ibge), amb = ambienteDe(req.query.ambiente, 'producao'); if (!amb) throw erroHttp(400, 'ambiente inválido');
  const sit = String(req.query.situacao || 'com'); if (!['com', 'sem', 'todos'].includes(sit)) throw erroHttp(400, 'situação inválida');
  const busca = soChave(String(req.query.busca || '').slice(0, 60)), csv = req.query.formato === 'csv';
  const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
  const onde = `l.cod_ibge = $1 AND ${sit === 'com' ? 'c.id IS NOT NULL' : sit === 'sem' ? 'c.id IS NULL' : 'true'}
                AND ($3 = '' OR ${NORM('l.inscricao')} LIKE '%' || $3 || '%' OR ${NORM('l.cod_lote')} LIKE '%' || $3 || '%' OR coalesce(c.cib, '') LIKE '%' || $3 || '%')`;
  const de = `FROM cad_lotes l LEFT JOIN cib_imoveis c ON c.cod_ibge = l.cod_ibge AND c.lote_id = l.id AND c.ambiente = $2`;
  const tot = (await db.query(`SELECT count(*)::int AS n ${de} WHERE ${onde}`, [ibge, amb, busca])).rows[0].n;
  const { rows } = await db.query(
    `SELECT l.id AS lote_id, l.inscricao, l.cod_lote, c.cib, c.dv_ok, c.situacao, c.origem, c.atualizado_em ${de} WHERE ${onde}
      ORDER BY l.inscricao NULLS LAST, l.id LIMIT $4 OFFSET $5`, [ibge, amb, busca, csv ? MAX_CSV : POR_PAGINA, csv ? 0 : (pagina - 1) * POR_PAGINA]);
  const itens = rows.map(r => Object.assign(r, { lote_id: Number(r.lote_id), formatado: r.cib ? S.cibFormatado(r.cib) : null }));
  if (csv) {
    const linhas = [['lote_id', 'inscricao', 'codigo_lote', 'cib', 'digito_confere', 'situacao', 'origem', 'gravado_em'].join(';')]
      .concat(itens.map(r => [r.lote_id, r.inscricao, r.cod_lote, r.formatado, r.cib ? (r.dv_ok ? 'sim' : 'não') : '', r.situacao, r.origem, r.atualizado_em ? new Date(r.atualizado_em).toISOString() : ''].map(csvCampo).join(';')));
    return res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="cib-' + ibge + '-' + amb + '.csv"' }).send('\ufeff' + linhas.join('\r\n') + '\r\n');
  }
  res.json({ habilitado: true, ambiente: amb, ambiente_em_uso: cfg.ambiente, situacao: sit, total: tot, pagina, por_pagina: POR_PAGINA, itens });
}));

/* ── configuração (administrador) ────────────────────────────────────────── */
router.get('/:ibge/config', exigirAdmin, rota(async (req, res, ibge) => {
  const [cfg, livres, at] = await Promise.all([config(ibge), bicLivres(ibge),
    db.query(`SELECT k AS chave, count(*)::int AS n FROM (SELECT atributos FROM cad_lotes WHERE cod_ibge = $1 LIMIT 3000) t, LATERAL jsonb_object_keys(t.atributos) k GROUP BY k ORDER BY n DESC, k LIMIT 80`, [ibge])]);
  const corr = corrValida(cfg.correspondencia, livres);
  let tipos = [];
  try { tipos = (await db.query(`SELECT DISTINCT btrim(tipo) AS t FROM cad_logradouros WHERE cod_ibge = $1 AND tipo IS NOT NULL AND btrim(tipo) <> '' ORDER BY 1 LIMIT 200`, [ibge])).rows.map(r => r.t); }
  catch (e) { if (e.code !== '42P01') throw e; }
  res.json({ habilitado: true, ambiente: cfg.ambiente, correspondencia: corr, faltas: S.faltasDaCorrespondencia(corr), atualizado_em: cfg.atualizado_em, atualizado_por_email: cfg.atualizado_por_email,
    credenciais: C.temCredenciais(ibge), campos: S.CAMPOS, dominios: S.DOMINIOS, lido_em: S.LIDO_EM, manual: S.MANUAL,
    ambientes: Object.fromEntries(Object.entries(S.AMBIENTES).map(([k, a]) => [k, { nome: a.nome, tela: a.tela }])),
    fontes: { coluna: S.COLUNAS, sga: S.SGA, bic: livres, atributo: at.rows.map(r => r.chave) }, tipos_logradouro: tipos });
}));
router.put('/:ibge/config', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}, amb = ambienteDe(b.ambiente, null); if (!amb) throw erroHttp(400, 'escolha o ambiente do Sinter: testes ou produção');
  const livres = await bicLivres(ibge), corr = S.conferirCorrespondencia(b.correspondencia, livres);
  await db.query(`INSERT INTO cib_config (cod_ibge, ambiente, correspondencia, atualizado_por_email) VALUES ($1, $2, $3::jsonb, $4)
                  ON CONFLICT (cod_ibge) DO UPDATE SET ambiente = excluded.ambiente, correspondencia = excluded.correspondencia, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`,
    [ibge, amb, JSON.stringify(corr), req.usuario.email]);
  acessos.registrar(req.usuario, 'sinter_config', 'município ' + ibge + ' · ambiente ' + amb, req);
  res.json({ ok: true, ambiente: amb, correspondencia: corr, faltas: S.faltasDaCorrespondencia(corr) });
}));

/* ── seleção e conferência (administrador) ───────────────────────────────── */
const MAX_SELECAO = 60000;
async function selecao(ibge, tipo, ambiente) {
  if (!['sem_cib', 'com_cib', 'todos'].includes(tipo)) throw erroHttp(400, 'seleção inválida');
  const { rows } = await db.query(
    `SELECT l.id FROM cad_lotes l LEFT JOIN cib_imoveis c ON c.cod_ibge = l.cod_ibge AND c.lote_id = l.id AND c.ambiente = $2
      WHERE l.cod_ibge = $1 AND ${tipo === 'sem_cib' ? 'c.id IS NULL' : tipo === 'com_cib' ? 'c.id IS NOT NULL' : 'true'} ORDER BY l.id LIMIT $3`, [ibge, ambiente, MAX_SELECAO + 1]);
  return { ids: rows.slice(0, MAX_SELECAO).map(r => Number(r.id)), cortada: rows.length > MAX_SELECAO };
}
router.post('/:ibge/selecao', exigirAdmin, rota(async (req, res, ibge) => {
  const cfg = await config(ibge), s = await selecao(ibge, String((req.body || {}).tipo || ''), cfg.ambiente);
  res.json({ ambiente: cfg.ambiente, total: s.ids.length, cortada: s.cortada, ids: s.ids });
}));
const MAX_CONFERIR = 2000, MAX_DETALHE = 200;
router.post('/:ibge/conferir', exigirAdmin, rota(async (req, res, ibge) => {
  const ids = idsDe((req.body || {}).ids, MAX_CONFERIR), p = await pronta(ibge), m = await montados(ibge, ids, p);
  const prob = m.filter(x => x.problemas.length), porCampo = {};
  prob.forEach(x => new Set(x.problemas.map(y => y.campo)).forEach(c => { porCampo[c] = (porCampo[c] || 0) + 1; }));
  const detalhe = (req.body || {}).detalhe === 'problemas' ? prob : m;
  const prontos = m.filter(x => !x.problemas.length && !x.cib);
  res.json({ ambiente: p.ambiente, pedidos: ids.length, encontrados: m.length, prontos: prontos.length, prontos_ids: prontos.map(x => x.lote_id), com_cib: m.filter(x => x.cib).length,
    com_problema: prob.length, problemas_por_campo: Object.entries(porCampo).map(([campo, n]) => ({ campo, rotulo: S.POR_CAMPO[campo].rotulo, n })).sort((a, b) => b.n - a.n),
    itens: detalhe.slice(0, MAX_DETALHE).map(x => Object.assign({}, x, { cib: x.cib && S.cibFormatado(x.cib) })), itens_cortados: detalhe.length > MAX_DETALHE });
}));

/* ── arquivo para a tela do Sinter (administrador) ───────────────────────── */
const MAX_ARQUIVO_IDS = 10000;
router.post('/:ibge/arquivo', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}, p = await pronta(ibge);
  const ids = b.tipo === 'ids' ? idsDe(b.ids, MAX_ARQUIVO_IDS) : b.tipo === 'sem_cib' ? (await selecao(ibge, 'sem_cib', p.ambiente)).ids : null;
  if (!ids) throw erroHttp(400, 'seleção inválida');
  const linhas = []; let problema = 0, comCib = 0;
  for (let i = 0; i < ids.length; i += MAX_CONFERIR) {
    for (const x of await montados(ibge, ids.slice(i, i + MAX_CONFERIR), p)) {
      if (x.cib) comCib++; else if (x.problemas.length) problema++; else linhas.push(S.linhaArquivo(x.ui));
    }
  }
  if (!linhas.length) throw erroHttp(409, 'nenhum lote da seleção está pronto para o arquivo: ' + problema.toLocaleString('pt-BR') + ' com problema na conferência e ' + comCib.toLocaleString('pt-BR') + ' já com CIB', { com_problema: problema, com_cib: comCib });
  const carimbo = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15), nome = 'sinter-ui-' + ibge + '-' + carimbo;
  const zip = X.zip([{ nome: nome + '.ndjson', conteudo: Buffer.from(linhas.join('\n') + '\n', 'utf8') }]);
  const sha = crypto.createHash('sha256').update(zip).digest('hex');
  const e = await db.query(`INSERT INTO cib_envios (cod_ibge, ambiente, modo, quantidade, arquivo_nome, arquivo_sha256, observacao, por_email) VALUES ($1, $2, 'arquivo', $3, $4, $5, $6, $7) RETURNING id`,
    [ibge, p.ambiente, linhas.length, nome + '.zip', sha, 'Arquivo gerado para envio pela tela do Sinter; ' + problema + ' lote(s) com problema e ' + comCib + ' já com CIB ficaram de fora.', req.usuario.email]);
  acessos.registrar(req.usuario, 'sinter_arquivo', 'município ' + ibge + ' · ' + linhas.length + ' unidade(s) · ' + nome + '.zip', req);
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + nome + '.zip"', 'Access-Control-Expose-Headers': 'X-SGA-Unidades, X-SGA-Com-Problema, X-SGA-Com-Cib, X-SGA-Envio, Content-Disposition',
    'X-SGA-Unidades': String(linhas.length), 'X-SGA-Com-Problema': String(problema), 'X-SGA-Com-Cib': String(comCib), 'X-SGA-Envio': String(e.rows[0].id) }).send(zip);
}));

/* ── envio ao Sinter e gravação do CIB devolvido (administrador) ─────────── */
function recusaDoSinter(r) {
  if (r.status === 401 || r.status === 403) return erroHttp(502, 'o Sinter recusou o acesso (HTTP ' + r.status + '): confira se a credencial do servidor está habilitada como transmissor deste município');
  if (r.status === 429) return erroHttp(429, 'o Sinter está recusando chamadas no momento (HTTP 429). Aguarde e tente de novo; para muitos imóveis, gere o arquivo e envie pela tela do Sinter');
  return null;
}
const MAX_CONSULTAS_NO_ENVIO = 20;
/** consulta uma UI pela inscrição → { cib, dv_ok, situacao } | null (não localizada); confere se a inscrição devolvida é a pedida */
async function consultarUi(ambiente, ibge, inscricao) {
  const r = await C.consultarPorInscricao(ambiente, ibge, inscricao), rec = recusaDoSinter(r); if (rec) throw rec;
  if (r.status === 404) return null;
  if (r.status !== 200) throw erroHttp(502, 'o Sinter respondeu HTTP ' + r.status + ' à consulta da inscrição ' + inscricao);
  const c = S.lerConsulta(r.corpo);
  if (!c) return null;
  if (c.inscricao != null && soChave(c.inscricao) !== soChave(inscricao)) throw erroHttp(502, 'o Sinter devolveu outra inscrição (' + c.inscricao + ') na consulta da inscrição ' + inscricao);
  return c;
}
router.post('/:ibge/enviar', exigirAdmin, rota(async (req, res, ibge) => {
  const ids = idsDe((req.body || {}).ids, S.MAX_POR_CHAMADA), p = await pronta(ibge);
  if (!C.temCredenciais(ibge)) throw erroHttp(409, 'o servidor não tem as credenciais do Sinter para este município: use o arquivo para a tela do Sinter, ou peça a quem administra o servidor que as configure', { sem_credenciais: true });
  const m = await montados(ibge, ids, p), fora = [], vai = [];
  m.forEach(x => (x.cib ? fora.push({ lote_id: x.lote_id, inscricao: x.inscricao, resultado: 'ja_tem_cib', cib: S.cibFormatado(x.cib) })
    : x.problemas.length ? fora.push({ lote_id: x.lote_id, inscricao: x.inscricao, resultado: 'com_problema', problemas: x.problemas }) : vai.push(x)));
  if (!vai.length) return res.json({ ambiente: p.ambiente, enviados: 0, efetivados: 0, rejeitados: 0, ja_cadastrados: 0, itens: fora, envio_id: null });
  const r = vai.length === 1 ? await C.incluirUma(p.ambiente, ibge, vai[0].ui) : await C.incluirVarias(p.ambiente, ibge, vai.map(x => x.ui));
  const rec = recusaDoSinter(r); if (rec) throw rec;
  let lidos;
  if (vai.length === 1 && r.status === 409) lidos = [{ efetivado: false, ja_cadastrada: true, falhas: [], mensagem: 'UI já cadastrada no Sinter' }];
  else if (r.corpo && typeof r.corpo === 'object' && (r.status === 200 || r.status === 201 || r.status === 207 || r.status === 400 || r.status === 422)) lidos = S.lerInclusao(r.corpo);
  else throw erroHttp(502, 'o Sinter respondeu HTTP ' + r.status + ' sem um resultado que o SGA saiba ler; nada foi gravado. Confira o envio na tela do Sinter antes de repetir');
  // liga cada resposta ao lote: pela inscrição devolvida; a que veio sem inscrição (rejeitada), pela posição, quando a ordem da lista confere
  const porInsc = new Map(vai.map(x => [soChave(x.inscricao), x])), resultado = new Map();
  // a posição só vale quando a lista tem o tamanho do envio e toda resposta que traz inscrição está no lugar do lote dela
  const mesmaOrdem = lidos.length === vai.length && lidos.every((it, i) => it.inscricao == null || porInsc.get(soChave(it.inscricao)) === vai[i]);
  lidos.forEach((it, i) => {
    const alvo = it.inscricao != null ? porInsc.get(soChave(it.inscricao)) : mesmaOrdem ? vai[i] : null;
    if (alvo && !resultado.has(alvo.lote_id)) resultado.set(alvo.lote_id, it);
  });
  // resposta única para um envio de vários (o Sinter recusou o pedido inteiro): a mensagem dele vai para cada lote
  const geral = !mesmaOrdem && lidos.length === 1 && lidos[0].inscricao == null ? lidos[0] : null;
  // "UI já cadastrada": o CIB já existe no Sinter — consulta pela inscrição e grava (até MAX_CONSULTAS_NO_ENVIO por chamada)
  let consultas = 0;
  for (const x of vai) {
    const it = resultado.get(x.lote_id);
    if (!it || !it.ja_cadastrada || it.efetivado || consultas >= MAX_CONSULTAS_NO_ENVIO) continue;
    consultas++;
    try { const c = await consultarUi(p.ambiente, ibge, x.inscricao); if (c) Object.assign(it, { consulta: c }); } catch (e) { it.erro_consulta = e.message; }
  }
  const itens = [], cont = { efetivados: 0, rejeitados: 0, ja_cadastrados: 0 };
  const envioId = await transacao(async q => {
    const e = await q(`INSERT INTO cib_envios (cod_ibge, ambiente, modo, quantidade, por_email) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [ibge, p.ambiente, vai.length === 1 ? 'unico' : 'lote', vai.length, req.usuario.email]);
    const eid = Number(e.rows[0].id);
    for (const x of vai) {
      const it = resultado.get(x.lote_id), item = { lote_id: x.lote_id, inscricao: x.inscricao, resultado: 'sem_resposta', cib: null, falhas: [], mensagem: null };
      if (it) {
        item.falhas = it.falhas || []; item.mensagem = it.mensagem || null;
        const d = it.efetivado ? it : it.consulta || null;
        if (d) {
          try {
            await q('SAVEPOINT g'); await gravarCib(q, ibge, p.ambiente, x.lote_id, { cib: d.cib, dv_ok: d.dv_ok, situacao: d.situacao, inscricao: x.inscricao, origem: it.efetivado ? 'envio' : 'consulta', envio_id: eid }, req.usuario); await q('RELEASE SAVEPOINT g');
            item.resultado = it.efetivado ? 'efetivado' : 'ja_cadastrada'; item.cib = d.cib; item.dv_ok = d.dv_ok; item.situacao = d.situacao;
          } catch (err) { await q('ROLLBACK TO SAVEPOINT g'); if (!err.status) throw err; item.resultado = 'rejeitado'; item.mensagem = 'O Sinter devolveu o CIB ' + S.cibFormatado(d.cib) + ', mas ele não foi gravado: ' + err.message; }
        } else if (it.ja_cadastrada) { item.resultado = 'ja_cadastrada'; item.mensagem = it.erro_consulta || (consultas >= MAX_CONSULTAS_NO_ENVIO ? 'Já cadastrada no Sinter: use "Consultar no Sinter" para trazer o CIB.' : 'Já cadastrada no Sinter, mas a consulta pela inscrição não trouxe o CIB.'); }
        else { item.resultado = 'rejeitado'; if (it.cib_recusado) item.mensagem = 'O Sinter devolveu um código fora do formato do CIB ("' + it.cib_recusado + '"); nada foi gravado.'; }
      } else if (geral) { item.falhas = geral.falhas || []; item.mensagem = 'O Sinter recusou o envio inteiro (HTTP ' + r.status + ')' + (geral.mensagem ? ': ' + geral.mensagem : '') + '.'; }
      else item.mensagem = 'O Sinter não devolveu resultado para este lote: confira na tela do Sinter antes de enviar de novo.';
      cont[item.resultado === 'efetivado' ? 'efetivados' : item.resultado === 'ja_cadastrada' ? 'ja_cadastrados' : 'rejeitados']++;
      await q('INSERT INTO cib_envio_itens (envio_id, lote_id, inscricao, resultado, cib, falhas, mensagem) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)',
        [eid, x.lote_id, x.inscricao, item.resultado, item.cib, JSON.stringify(item.falhas), item.mensagem && item.mensagem.slice(0, 400)]);
      itens.push(Object.assign(item, { cib: item.cib && S.cibFormatado(item.cib) }));
    }
    await q('UPDATE cib_envios SET efetivados = $2, rejeitados = $3, ja_cadastrados = $4 WHERE id = $1', [eid, cont.efetivados, cont.rejeitados, cont.ja_cadastrados]);
    return eid;
  });
  acessos.registrar(req.usuario, 'sinter_envio', 'município ' + ibge + ' · ' + S.AMBIENTES[p.ambiente].nome + ' · ' + vai.length + ' unidade(s) · envio ' + envioId, req);
  res.json(Object.assign({ ambiente: p.ambiente, envio_id: envioId, enviados: vai.length, http: r.status, itens: itens.concat(fora) }, cont));
}));

const MAX_CONSULTAR = 50;
router.post('/:ibge/consultar', exigirAdmin, rota(async (req, res, ibge) => {
  const ids = idsDe((req.body || {}).ids, MAX_CONSULTAR), cfg = await config(ibge);
  if (!C.temCredenciais(ibge)) throw erroHttp(409, 'o servidor não tem as credenciais do Sinter para este município', { sem_credenciais: true });
  const { rows } = await db.query(`SELECT l.id, l.inscricao, (SELECT count(*) FROM cad_lotes x WHERE x.cod_ibge = l.cod_ibge AND x.inscricao = l.inscricao)::int AS repetida
                                     FROM cad_lotes l WHERE l.cod_ibge = $1 AND l.id = ANY($2::bigint[]) ORDER BY l.id`, [ibge, ids]);
  const achados = [];
  for (const l of rows) {
    const insc = l.inscricao == null ? '' : String(l.inscricao).trim(), item = { lote_id: Number(l.id), inscricao: insc || null, resultado: 'nao_localizada', cib: null, mensagem: null };
    if (!insc) item.mensagem = 'Lote sem inscrição imobiliária.';
    else if (l.repetida > 1) item.mensagem = 'A inscrição está em ' + l.repetida + ' lotes do cadastro: o CIB não foi ligado a nenhum.';
    else { const c = await consultarUi(cfg.ambiente, ibge, insc); if (c) item.consulta = c; else item.mensagem = 'O Sinter não tem unidade com esta inscrição neste município.'; }
    achados.push(item);
  }
  let gravados = 0;
  const envioId = await transacao(async q => {
    const e = await q(`INSERT INTO cib_envios (cod_ibge, ambiente, modo, quantidade, por_email) VALUES ($1, $2, 'consulta', $3, $4) RETURNING id`, [ibge, cfg.ambiente, achados.length, req.usuario.email]);
    const eid = Number(e.rows[0].id);
    for (const item of achados) {
      const c = item.consulta; delete item.consulta;
      if (c) {
        try { await q('SAVEPOINT g'); await gravarCib(q, ibge, cfg.ambiente, item.lote_id, { cib: c.cib, dv_ok: c.dv_ok, situacao: c.situacao, inscricao: item.inscricao, origem: 'consulta', envio_id: eid }, req.usuario); await q('RELEASE SAVEPOINT g');
          Object.assign(item, { resultado: 'ja_cadastrada', cib: c.cib, dv_ok: c.dv_ok, situacao: c.situacao }); gravados++; }
        catch (err) { await q('ROLLBACK TO SAVEPOINT g'); if (!err.status) throw err; item.resultado = 'rejeitado'; item.mensagem = 'O Sinter devolveu o CIB ' + S.cibFormatado(c.cib) + ', mas ele não foi gravado: ' + err.message; }
      }
      await q('INSERT INTO cib_envio_itens (envio_id, lote_id, inscricao, resultado, cib, mensagem) VALUES ($1, $2, $3, $4, $5, $6)', [eid, item.lote_id, item.inscricao, item.resultado, item.cib, item.mensagem && item.mensagem.slice(0, 400)]);
      item.cib = item.cib && S.cibFormatado(item.cib);
    }
    await q('UPDATE cib_envios SET ja_cadastrados = $2, rejeitados = $3 WHERE id = $1', [eid, gravados, achados.length - gravados]);
    return eid;
  });
  acessos.registrar(req.usuario, 'sinter_consulta', 'município ' + ibge + ' · ' + S.AMBIENTES[cfg.ambiente].nome + ' · ' + achados.length + ' lote(s)', req);
  res.json({ ambiente: cfg.ambiente, envio_id: envioId, consultados: achados.length, gravados, itens: achados });
}));

router.get('/:ibge/lote/:id/comparar', exigirAdmin, rota(async (req, res, ibge, id) => {
  const p = await pronta(ibge), m = (await montados(ibge, [id], p))[0];
  if (!m) throw erroHttp(404, 'o lote não existe neste município');
  if (!C.temCredenciais(ibge)) throw erroHttp(409, 'o servidor não tem as credenciais do Sinter para este município: compare pelo visualizador da Receita Federal', { sem_credenciais: true, consulta_oficial: S.CONSULTA_OFICIAL });
  if (!m.cib && !m.inscricao) throw erroHttp(409, 'o lote não tem CIB nem inscrição para consultar no Sinter');
  const r = m.cib ? await C.consultarPorCib(p.ambiente, ibge, m.cib) : await C.consultarPorInscricao(p.ambiente, ibge, m.inscricao), rec = recusaDoSinter(r); if (rec) throw rec;
  if (r.status === 404) throw erroHttp(404, 'o Sinter não tem este imóvel no ambiente ' + S.AMBIENTES[p.ambiente].nome);
  const c = r.status === 200 ? S.lerConsulta(r.corpo) : null;
  if (!c) throw erroHttp(502, 'o Sinter respondeu HTTP ' + r.status + ' sem os dados do imóvel');
  const linhas = S.comparar(m.ui, c.dados);
  res.json({ ambiente: p.ambiente, ambiente_nome: S.AMBIENTES[p.ambiente].nome, lote_id: id, inscricao: m.inscricao, cib_sga: m.cib && S.cibFormatado(m.cib), cib_sinter: S.cibFormatado(c.cib), situacao_sinter: c.situacao,
    mesmo_cib: !m.cib || m.cib === c.cib, mesma_inscricao: c.inscricao == null || soChave(c.inscricao) === soChave(m.inscricao), inscricao_sinter: c.inscricao,
    linhas, diferentes: linhas.filter(l => !l.igual).length, problemas: m.problemas, consulta_oficial: S.CONSULTA_OFICIAL });
}));

/* ── CIB digitado e por planilha (administrador) ─────────────────────────── */
router.put('/:ibge/lote/:id/cib', exigirAdmin, rota(async (req, res, ibge, id) => {
  const b = req.body || {}, amb = ambienteDe(b.ambiente, 'producao'), motivo = motivoDe(b); if (!amb) throw erroHttp(400, 'ambiente inválido');
  const c = cibDigitado(b.cib, b.mesmo_assim === true);
  if (motivo.length < 5) throw erroHttp(400, 'informe de onde veio o CIB (pelo menos 5 caracteres)');
  const lt = await db.query('SELECT inscricao FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, id]);
  if (!lt.rows[0]) throw erroHttp(404, 'o lote não existe neste município');
  const feito = await transacao(q => gravarCib(q, ibge, amb, id, { cib: c.cib, dv_ok: c.dv_ok, situacao: null, inscricao: lt.rows[0].inscricao, origem: 'manual', motivo }, req.usuario));
  if (feito === 'igual') throw erroHttp(409, 'nada foi alterado: o lote já tem este CIB');
  acessos.registrar(req.usuario, 'sinter_cib_manual', 'lote ' + id + ' · ' + S.AMBIENTES[amb].nome, req);
  res.json({ ok: true, resultado: feito, cib: c.cib, formatado: S.cibFormatado(c.cib), dv_ok: c.dv_ok, ambiente: amb });
}));
router.delete('/:ibge/lote/:id/cib', exigirAdmin, rota(async (req, res, ibge, id) => {
  const b = req.body || {}, amb = ambienteDe(b.ambiente || req.query.ambiente, 'producao'), motivo = motivoDe(b); if (!amb) throw erroHttp(400, 'ambiente inválido');
  if (motivo.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)');
  await transacao(async q => {
    const r = await q('DELETE FROM cib_imoveis WHERE cod_ibge = $1 AND lote_id = $2 AND ambiente = $3 RETURNING cib, origem', [ibge, id, amb]);
    if (!r.rows[0]) throw erroHttp(404, 'o lote não tem CIB gravado neste ambiente');
    await q(`INSERT INTO cib_eventos (cod_ibge, lote_id, ambiente, evento, antes, depois, origem, motivo, por_email) VALUES ($1, $2, $3, 'removido', $4, NULL, 'manual', $5, $6)`, [ibge, id, amb, r.rows[0].cib, motivo, req.usuario.email]);
  });
  acessos.registrar(req.usuario, 'sinter_cib_removido', 'lote ' + id + ' · ' + S.AMBIENTES[amb].nome, req);
  res.json({ ok: true });
}));
const MAX_PLANILHA = 2000;
router.post('/:ibge/cibs', exigirAdmin, rota(async (req, res, ibge) => {
  const b = req.body || {}, amb = ambienteDe(b.ambiente, 'producao'), motivo = motivoDe(b); if (!amb) throw erroHttp(400, 'ambiente inválido');
  if (!Array.isArray(b.itens) || !b.itens.length) throw erroHttp(400, 'informe as linhas (inscrição e CIB)');
  if (b.itens.length > MAX_PLANILHA) throw erroHttp(400, 'até ' + MAX_PLANILHA.toLocaleString('pt-BR') + ' linhas por vez');
  if (motivo.length < 5) throw erroHttp(400, 'informe de onde vieram os CIBs (pelo menos 5 caracteres)');
  const linhas = b.itens.map((it, i) => ({ linha: i + 1, inscricao: String((it && it.inscricao) == null ? '' : it.inscricao).trim().slice(0, 60), bruto: String((it && it.cib) == null ? '' : it.cib).trim().slice(0, 20), chave: soChave(it && it.inscricao) }));
  const chaves = [...new Set(linhas.map(l => l.chave).filter(Boolean))];
  const lt = await db.query(`SELECT id, inscricao, ${NORM('inscricao')} AS chave FROM cad_lotes WHERE cod_ibge = $1 AND ${NORM('inscricao')} = ANY($2::text[])`, [ibge, chaves]);
  const porChave = new Map(); lt.rows.forEach(r => { const a = porChave.get(r.chave) || []; a.push(r); porChave.set(r.chave, a); });
  const vistas = new Map(), cibs = new Map(), cont = { gravados: 0, alterados: 0, iguais: 0, recusados: 0 };
  const itens = await transacao(async q => {
    const sai = [];
    for (const l of linhas) {
      const item = { linha: l.linha, inscricao: l.inscricao, cib: l.bruto, resultado: 'recusado', mensagem: null };
      const lotes = porChave.get(l.chave) || [], c = S.cibConferido(l.bruto);
      if (!l.chave) item.mensagem = 'Linha sem inscrição.';
      else if (!c) item.mensagem = 'CIB fora do formato (7 caracteres e 1 dígito verificador).';
      else if (!c.dv_ok && b.mesmo_assim !== true) item.mensagem = 'O dígito verificador do CIB não confere.';
      else if (!lotes.length) item.mensagem = 'Nenhum lote do cadastro tem esta inscrição.';
      else if (lotes.length > 1) item.mensagem = 'A inscrição está em ' + lotes.length + ' lotes do cadastro.';
      else if (vistas.has(l.chave)) item.mensagem = 'Inscrição repetida na planilha (linha ' + vistas.get(l.chave) + ').';
      else if (cibs.has(c.cib)) item.mensagem = 'CIB repetido na planilha (linha ' + cibs.get(c.cib) + ').';
      else {
        try {
          await q('SAVEPOINT g'); const feito = await gravarCib(q, ibge, amb, Number(lotes[0].id), { cib: c.cib, dv_ok: c.dv_ok, situacao: null, inscricao: lotes[0].inscricao, origem: 'planilha', motivo }, req.usuario); await q('RELEASE SAVEPOINT g');
          Object.assign(item, { resultado: feito, lote_id: Number(lotes[0].id), cib: S.cibFormatado(c.cib), dv_ok: c.dv_ok });
          vistas.set(l.chave, l.linha); cibs.set(c.cib, l.linha);                       // só o que entrou conta como repetição nas linhas seguintes
        } catch (err) { await q('ROLLBACK TO SAVEPOINT g'); if (!err.status) throw err; item.mensagem = err.message.charAt(0).toUpperCase() + err.message.slice(1) + '.'; }
      }
      cont[item.resultado === 'gravado' ? 'gravados' : item.resultado === 'alterado' ? 'alterados' : item.resultado === 'igual' ? 'iguais' : 'recusados']++;
      sai.push(item);
    }
    return sai;
  });
  acessos.registrar(req.usuario, 'sinter_cib_planilha', 'município ' + ibge + ' · ' + S.AMBIENTES[amb].nome + ' · ' + linhas.length + ' linha(s)', req);
  res.json(Object.assign({ ok: true, ambiente: amb, linhas: linhas.length, itens }, cont));
}));

/* ── envios feitos (administrador) ───────────────────────────────────────── */
router.get('/:ibge/envios', exigirAdmin, rota(async (req, res, ibge) => {
  const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
  const tot = (await db.query('SELECT count(*)::int AS n FROM cib_envios WHERE cod_ibge = $1', [ibge])).rows[0].n;
  const { rows } = await db.query(`SELECT id, ambiente, modo, quantidade, efetivados, rejeitados, ja_cadastrados, arquivo_nome, arquivo_sha256, observacao, por_email, criado_em
                                     FROM cib_envios WHERE cod_ibge = $1 ORDER BY criado_em DESC, id DESC LIMIT $2 OFFSET $3`, [ibge, POR_PAGINA, (pagina - 1) * POR_PAGINA]);
  res.json({ total: tot, pagina, por_pagina: POR_PAGINA, itens: rows.map(r => Object.assign(r, { id: Number(r.id), ambiente_nome: S.AMBIENTES[r.ambiente].nome })) });
}));
router.get('/:ibge/envio/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const e = await db.query('SELECT id, ambiente, modo, quantidade, efetivados, rejeitados, ja_cadastrados, arquivo_nome, arquivo_sha256, observacao, por_email, criado_em FROM cib_envios WHERE cod_ibge = $1 AND id = $2', [ibge, id]);
  if (!e.rows[0]) throw erroHttp(404, 'envio não encontrado neste município');
  const it = await db.query('SELECT lote_id, inscricao, resultado, cib, falhas, mensagem FROM cib_envio_itens WHERE envio_id = $1 ORDER BY id LIMIT 2000', [id]);
  res.json(Object.assign(e.rows[0], { id: Number(e.rows[0].id), ambiente_nome: S.AMBIENTES[e.rows[0].ambiente].nome,
    itens: it.rows.map(r => Object.assign(r, { lote_id: Number(r.lote_id), cib: r.cib && S.cibFormatado(r.cib) })) }));
}));

module.exports = router;

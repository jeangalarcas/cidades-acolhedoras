/**
 * SGA — Auditoria de requisições (só perfil admin). Registro em server/auditoria.js.
 *
 *   GET  /api/auditoria/requisicoes?de&ate&email&ip&metodo&status&recurso&autenticado&limite[&formato=csv]
 *        de/ate: AAAA-MM-DD (dia em Brasília); status: código (404) ou classe (2xx, 4xx…); recurso: trecho do caminho;
 *        autenticado: sim | nao; limite até 5.000 (CSV até 50.000)
 *   GET  /api/auditoria/resumo?dias=7     totais, por classe de status, por dia e recursos mais lentos
 *   GET  /api/auditoria/config            prazo de guarda e limite de registros vigentes, os padrões e o espaço ocupado
 *   PUT  /api/auditoria/config            { retencao_dias (1 a 3.650), max_linhas (10 mil a 50 milhões) } · o que faltar fica como está;
 *                                         apaga na hora o que passou do novo prazo ou do novo limite
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirAdmin } = require('../auth');
const AUD = require('../auditoria');

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const falha = (res, e) => {
  if (e.status) return res.status(e.status).json({ erro: e.message });
  if (e.code === '42P01') return res.status(503).json({ erro: 'a auditoria de requisições ainda não foi habilitada neste ambiente', habilitado: false });
  console.error('[auditoria]', e.message); res.status(500).json({ erro: 'falha na auditoria' });
};
const rota = fn => async (req, res) => { try { await fn(req, res); } catch (e) { falha(res, e); } };
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const trecho = v => '%' + String(v).trim().slice(0, 200).replace(/[%_\\]/g, m => '\\' + m) + '%';   // texto do filtro, sem curinga do usuário

/** filtros da consulta → { where, args } (tudo por parâmetro) */
function filtros(q) {
  const w = [], a = [], p = v => { a.push(v); return '$' + a.length; };
  const dia = (v, nome) => { if (v == null || v === '') return null; if (!DIA.test(String(v)) || isNaN(Date.parse(v + 'T00:00:00Z'))) throw erroHttp(400, 'data inválida em ' + nome); return String(v); };
  const de = dia(q.de, 'de'), ate = dia(q.ate, 'até');
  if (de) w.push(`em >= (${p(de)}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`);
  if (ate) w.push(`em < ((${p(ate)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
  if (q.email) w.push(`email ILIKE ${p(trecho(q.email))}`);
  if (q.ip) w.push(`ip = ${p(String(q.ip).trim().slice(0, 64))}`);
  if (q.metodo) { const m = String(q.metodo).toUpperCase(); if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(m)) throw erroHttp(400, 'método inválido'); w.push(`metodo = ${p(m)}`); }
  if (q.status) {
    const s = String(q.status).toLowerCase();
    if (/^[1-5]xx$/.test(s)) w.push(`status BETWEEN ${p(+s[0] * 100)} AND ${p(+s[0] * 100 + 99)}`);
    else if (/^[1-5]\d\d$/.test(s)) w.push(`status = ${p(+s)}`);
    else throw erroHttp(400, 'status inválido (use o código, como 404, ou a classe, como 4xx)');
  }
  if (q.recurso) w.push(`recurso ILIKE ${p(trecho(q.recurso))}`);
  if (q.autenticado === 'sim') w.push('autenticado'); else if (q.autenticado === 'nao') w.push('NOT autenticado');
  else if (q.autenticado) throw erroHttp(400, 'autenticado: sim ou nao');
  return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', args: a };
}
/** CSV para planilha: separador ";", texto entre aspas e sem começar fórmula */
const celula = v => { let t = v == null ? '' : v instanceof Date ? v.toISOString() : String(v); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };

router.get('/requisicoes', exigirAdmin, rota(async (req, res) => {
  await AUD.gravarAgora();
  const { where, args } = filtros(req.query), csv = req.query.formato === 'csv';
  const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || (csv ? 50000 : 500), 1), csv ? 50000 : 5000);
  const { rows } = await db.query(`SELECT em, ip, ip_cadeia, metodo, recurso, duracao_ms, status, autenticado, email FROM aud_requisicoes ${where} ORDER BY em DESC, id DESC LIMIT ${limite}`, args);
  if (!csv) return res.set('Cache-Control', 'no-store').json({ total: rows.length, limite, itens: rows });
  try { require('./acessos').registrar(req.usuario, 'exportacao', 'auditoria de requisições (' + rows.length + ')', req); } catch (_) {}
  const cab = ['data e hora (UTC)', 'IP', 'método', 'recurso', 'duração (ms)', 'status HTTP', 'acesso', 'e-mail', 'cadeia (X-Forwarded-For | conexão)'];
  const corpo = '\ufeff' + [cab.map(celula).join(';')].concat(rows.map(r => [r.em, r.ip, r.metodo, r.recurso, r.duracao_ms, r.status, r.autenticado ? 'autenticado' : 'público', r.email, r.ip_cadeia].map(celula).join(';'))).join('\r\n') + '\r\n';
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="auditoria_requisicoes_' + new Date().toISOString().slice(0, 10) + '.csv"',
            'Cache-Control': 'no-store', 'Access-Control-Expose-Headers': 'Content-Disposition' }).send(corpo);
}));

router.get('/resumo', exigirAdmin, rota(async (req, res) => {
  await AUD.gravarAgora();
  const dias = Math.min(Math.max(parseInt(req.query.dias, 10) || 7, 1), 3650);
  const D = `em >= now() - make_interval(days => $1)`;
  const [tot, porDia, lentos] = await Promise.all([
    db.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE autenticado)::int AS autenticadas, count(*) FILTER (WHERE NOT autenticado)::int AS publicas,
                     count(*) FILTER (WHERE status < 300)::int AS s2xx, count(*) FILTER (WHERE status BETWEEN 300 AND 399)::int AS s3xx,
                     count(*) FILTER (WHERE status BETWEEN 400 AND 499)::int AS s4xx, count(*) FILTER (WHERE status >= 500)::int AS s5xx,
                     count(DISTINCT email)::int AS usuarios, count(DISTINCT ip)::int AS ips FROM aud_requisicoes WHERE ${D}`, [dias]),
    db.query(`SELECT to_char((em AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS dia, count(*)::int AS n, count(*) FILTER (WHERE status >= 400)::int AS erros
                FROM aud_requisicoes WHERE ${D} GROUP BY 1 ORDER BY 1`, [dias]),
    // recurso agrupado: números do caminho viram :n (o mesmo recurso para ids diferentes)
    db.query(`SELECT metodo, regexp_replace(recurso, '/[0-9]+(?=/|$)', '/:n', 'g') AS recurso, count(*)::int AS n, round(avg(duracao_ms))::int AS media_ms, max(duracao_ms) AS max_ms
                FROM aud_requisicoes WHERE ${D} GROUP BY 1, 2 ORDER BY media_ms DESC, n DESC LIMIT 10`, [dias])]);
  res.set('Cache-Control', 'no-store').json(Object.assign({ dias }, tot.rows[0], { por_dia: porDia.rows, mais_lentos: lentos.rows, retencao_dias: await AUD.retencao() }));
}));

router.get('/config', exigirAdmin, rota(async (req, res) => {
  await AUD.gravarAgora();
  const c = await AUD.configuracao();
  const t = (await db.query(`SELECT count(*)::int AS linhas, min(em) AS mais_antiga, pg_total_relation_size('aud_requisicoes') AS bytes_tabela, pg_database_size(current_database()) AS bytes_banco FROM aud_requisicoes`)).rows[0];
  res.set('Cache-Control', 'no-store').json({ retencao_dias: c.retencao_dias, max_linhas: c.max_linhas, definido: c.definido, atualizado_por: c.atualizado_por, atualizado_em: c.atualizado_em,
    padrao: AUD.RETENCAO_PADRAO, padrao_max_linhas: AUD.MAX_LINHAS_PADRAO,
    base_do_padrao: 'Lei nº 12.965/2014 (Marco Civil da Internet), art. 15: 6 meses para os provedores de aplicação constituídos como pessoa jurídica com fins econômicos',
    linhas: t.linhas, mais_antiga: t.mais_antiga, bytes_tabela: Number(t.bytes_tabela), bytes_banco: Number(t.bytes_banco) });
}));
router.put('/config', exigirAdmin, rota(async (req, res) => {
  const b = req.body || {}, atual = await AUD.configuracao();
  if (b.retencao_dias === undefined && b.max_linhas === undefined) throw erroHttp(400, 'informe o prazo de guarda (retencao_dias) ou o limite de registros (max_linhas)');
  const d = b.retencao_dias === undefined ? atual.retencao_dias : Number(b.retencao_dias), m = b.max_linhas === undefined ? atual.max_linhas : Number(b.max_linhas);
  if (!Number.isInteger(d) || d < 1 || d > 3650) throw erroHttp(400, 'o prazo de guarda é um número inteiro de dias, de 1 a 3.650');
  if (!Number.isInteger(m) || m < 10000 || m > 50000000) throw erroHttp(400, 'o limite de registros é um número inteiro, de 10.000 a 50.000.000');
  await AUD.gravarAgora();
  await db.query(`INSERT INTO aud_configuracao (id, retencao_dias, max_linhas, atualizado_por) VALUES (1, $1, $2, $3)
                  ON CONFLICT (id) DO UPDATE SET retencao_dias = EXCLUDED.retencao_dias, max_linhas = EXCLUDED.max_linhas, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`, [d, m, String(req.usuario.email || '').toLowerCase()]);
  const removidas = await AUD.limpar();
  res.json({ ok: true, retencao_dias: d, max_linhas: m, removidas });
}));

module.exports = router;
module.exports._filtros = filtros;
module.exports._celula = celula;

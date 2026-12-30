/**
 * SGA — Integração com o sistema tributário: quem está pendente e o envio (server/tributarioFila.js) — F137
 *
 * Um lote fica pendente quando ele, o boletim dele ou uma edificação sobre ele muda depois da data de início. A descoberta lê os históricos que o cadastro já grava; nada
 * precisa avisar a integração. O envio é de um lote por pedido, os prioritários antes, e o relógio da API (a cada minuto) segue sozinho enquanto a integração estiver ligada.
 */
const db = require('./db');
const T = require('./tributario');
const { buscar } = require('./buscaExterna');

const POR_VEZ = 20, X = 'extensions.';
const erroHttp = (status, m, dados) => Object.assign(new Error(m), { status, dados });

async function config(ibge) {
  const r = (await db.query(`SELECT ativo, to_char(inicio, 'YYYY-MM-DD') AS inicio, prioridade, envio, consulta, campos, varrido_ate, atualizado_por_email, atualizado_em,
      ativo AND inicio <= (now() AT TIME ZONE 'America/Sao_Paulo')::date AS valendo FROM trib_config WHERE cod_ibge = $1`, [ibge])).rows[0];
  return r || { ativo: false, valendo: false, inicio: null, prioridade: 'primeiro', envio: {}, consulta: {}, campos: [], varrido_ate: null, atualizado_por_email: null, atualizado_em: null };
}
/** campos ativos e não restritos do BIC do lote: só eles podem ser enviados */
async function bicLivres(ibge) {
  try { return (await db.query(`SELECT chave, rotulo, tipo FROM cad_bic_campos WHERE cod_ibge = $1 AND entidade = 'lote' AND ativo AND NOT sensivel ORDER BY ordem, id`, [ibge])).rows; }
  catch (e) { if (e.code === '42P01') return []; throw e; }
}

/** marca como pendentes os lotes que mudaram desde a última leitura do histórico; dez minutos de sobra cobrem gravações que terminaram depois da leitura anterior */
async function varrer(ibge) {
  const agora = (await db.query('SELECT now() AS t')).rows[0].t;
  const { rowCount } = await db.query(
    `WITH c AS (SELECT greatest(inicio::timestamp AT TIME ZONE 'America/Sao_Paulo', varrido_ate - interval '10 minutes') AS de FROM trib_config WHERE cod_ibge = $1),
     h AS (SELECT camada, feicao_id, feito_em, antes, depois FROM cad_historico, c WHERE cod_ibge = $1 AND camada IN ('lotes', 'edificacoes') AND feito_em >= c.de),
     b AS (SELECT entidade, feicao_id, feito_em FROM cad_bic_historico, c WHERE cod_ibge = $1 AND entidade IN ('lote', 'edificacao') AND feito_em >= c.de),
     g AS (SELECT h.feito_em, ${X}ST_SetSRID(${X}ST_GeomFromGeoJSON(j.g::text), 4674) AS geom FROM h, LATERAL (VALUES (h.antes->'geom'), (h.depois->'geom')) j(g) WHERE h.camada = 'edificacoes' AND jsonb_typeof(j.g) = 'object'
           UNION ALL SELECT b.feito_em, e.geom FROM b JOIN cad_edificacoes e ON e.cod_ibge = $1 AND e.id = b.feicao_id WHERE b.entidade = 'edificacao'),
     m AS (SELECT feicao_id AS lote, feito_em FROM h WHERE camada = 'lotes' UNION ALL SELECT feicao_id, feito_em FROM b WHERE entidade = 'lote'
           UNION ALL SELECT l.id, g.feito_em FROM g JOIN cad_lotes l ON l.cod_ibge = $1 AND ${X}ST_Intersects(l.geom, ${X}ST_PointOnSurface(g.geom)))
     INSERT INTO trib_cadastros AS t (cod_ibge, lote_id, estado, desde)
     SELECT $1, m.lote, 'pendente', max(m.feito_em) FROM m JOIN cad_lotes l ON l.cod_ibge = $1 AND l.id = m.lote GROUP BY m.lote
     ON CONFLICT (cod_ibge, lote_id) DO UPDATE SET estado = 'pendente', desde = excluded.desde, tentativas = 0, proxima_em = NULL, mensagem = NULL
      WHERE t.estado IS NULL OR (t.estado = 'atualizado' AND excluded.desde > t.enviado_em) OR (t.estado = 'erro' AND excluded.desde > t.desde)`, [ibge]);
  await db.query('UPDATE trib_config SET varrido_ate = $2 WHERE cod_ibge = $1', [ibge, agora]);
  return rowCount;
}

const FUSO = g => `(floor((${X}ST_X(${X}ST_PointOnSurface(${g})) + 180) / 6)::int + 1)`;
/** o lote com o que os campos podem pedir */
async function lerLote(ibge, id, livres) {
  const r = (await db.query(
    `SELECT l.id, l.inscricao, l.cod_lote, l.atributos, b.valores AS bic, ${X}ST_Area(${X}ST_Transform(l.geom, 31960 + ${FUSO('l.geom')})) AS area_lote, lg.nome AS rua, lg.tipo AS rua_tipo, ba.nome AS bairro, ed.n, ed.area
       FROM cad_lotes l LEFT JOIN cad_bic b ON b.cod_ibge = l.cod_ibge AND b.entidade = 'lote' AND b.feicao_id = l.id
       LEFT JOIN LATERAL (SELECT e.nome, e.tipo FROM cad_logradouros e WHERE e.cod_ibge = l.cod_ibge AND btrim(coalesce(e.nome, '')) <> '' AND ${X}ST_DWithin(e.geom::${X}geography, l.geom::${X}geography, 80)
              AND e.geom OPERATOR(${X}&&) ${X}ST_Expand(l.geom, 0.0015) ORDER BY ${X}ST_Distance(e.geom::${X}geography, l.geom::${X}geography), e.id LIMIT 1) lg ON true
       LEFT JOIN LATERAL (SELECT x.nome FROM cad_bairros x WHERE x.cod_ibge = l.cod_ibge AND ${X}ST_Contains(x.geom, ${X}ST_PointOnSurface(l.geom)) ORDER BY ${X}ST_Area(x.geom), x.id LIMIT 1) ba ON true
       LEFT JOIN LATERAL (SELECT count(*)::int AS n, sum(${X}ST_Area(${X}ST_Transform(e.geom, 31960 + ${FUSO('e.geom')}))) AS area FROM cad_edificacoes e WHERE e.cod_ibge = l.cod_ibge AND ${X}ST_Intersects(l.geom, ${X}ST_PointOnSurface(e.geom))) ed ON true
      WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, id])).rows[0];
  if (!r) return null;
  const ok = new Set(livres.map(c => c.chave));
  return { id: Number(r.id), inscricao: r.inscricao, cod_lote: r.cod_lote, atributos: r.atributos || {}, bic: Object.fromEntries(Object.entries(r.bic || {}).filter(([k]) => ok.has(k))),
    sga: { area_lote: r.area_lote, logradouro_nome: r.rua, logradouro_tipo: r.rua_tipo, bairro_nome: r.bairro, edificacoes: r.n, area_edificada: r.area == null ? 0 : r.area } };
}
/** valores e pedido de um lote. `modo`: 'envio' ou 'consulta' */
async function preparar(ibge, id, cfg, modo) {
  const p = cfg[modo]; if (!p || !p.url) throw erroHttp(409, modo === 'envio' ? 'o envio ainda não foi configurado' : 'a consulta ao sistema tributário ainda não foi configurada');
  const livres = await bicLivres(ibge), lote = await lerLote(ibge, id, livres); if (!lote) throw erroHttp(404, 'o lote não existe neste município');
  const bic = new Set(livres.map(c => c.chave)), v = T.valoresDoLote(lote, cfg.campos.filter(c => c.fonte !== 'bic' || bic.has(c.chave)));
  cfg.campos.filter(c => c.fonte === 'bic' && !bic.has(c.chave)).forEach(c => { v.valores[c.nome] = null; v.problemas.push(c.nome + ': o campo do BIC foi desativado ou virou restrito'); });
  const segredo = T.segredoDe(ibge); if (T.usaSegredo(p) && !segredo) v.problemas.push('a credencial do webservice não está no servidor (TRIBUTARIO_SEGREDO_' + ibge + ')');
  return { lote, valores: v.valores, problemas: v.problemas, segredo, pedido: T.montarPedido(p, v.valores, segredo) };
}
async function chamar(p) {
  const r = await buscar(p.pedido.url, { metodo: p.pedido.metodo, cabecalhos: p.pedido.cabecalhos, corpo: p.pedido.corpo, qualquerStatus: true, max: 1024 * 1024, prazo: 30000, quem: 'sistema tributário' });
  return { status: r.status, texto: T.mascarar(r.texto, p.segredo) };
}

/** separa um lote para envio por dois minutos, para dois processos não mandarem o mesmo */
async function separar(ibge, id) {
  const r = await db.query(`INSERT INTO trib_cadastros AS t (cod_ibge, lote_id, em_envio_ate) VALUES ($1, $2, now() + interval '2 minutes')
    ON CONFLICT (cod_ibge, lote_id) DO UPDATE SET em_envio_ate = excluded.em_envio_ate WHERE t.em_envio_ate IS NULL OR t.em_envio_ate < now() RETURNING tentativas, now() AS lido_em`, [ibge, id]);
  if (!r.rows[0]) throw erroHttp(409, 'este cadastro já está sendo enviado');
  return r.rows[0];
}
/** envia um lote e grava o resultado. `quem` é o e-mail de quem mandou, ou nulo no envio automático */
async function enviar(ibge, id, cfg, quem) {
  if (!(await db.query('SELECT 1 FROM cad_lotes WHERE cod_ibge = $1 AND id = $2', [ibge, id])).rows[0]) {          // saiu do cadastro depois de entrar na fila
    await db.query('DELETE FROM trib_cadastros WHERE cod_ibge = $1 AND lote_id = $2', [ibge, id]); throw erroHttp(404, 'o lote não existe neste município');
  }
  const s = await separar(ibge, id); let r, http = null;
  try {
    const p = await preparar(ibge, id, cfg, 'envio');
    if (p.problemas.length) r = { ok: false, transitorio: false, protocolo: null, mensagem: ('não enviado: ' + p.problemas.join('; ')).slice(0, 400) };
    else { const a = await chamar(p); http = a.status; r = T.interpretar(a, cfg.envio); }
  } catch (e) {
    if (!e.status || e.status < 500) { await db.query('UPDATE trib_cadastros SET em_envio_ate = NULL WHERE cod_ibge = $1 AND lote_id = $2', [ibge, id]); throw e; }
    r = { ok: false, transitorio: true, protocolo: null, mensagem: e.message.slice(0, 400) };
  }
  const n = s.tentativas + 1, min = r.transitorio ? T.espera(n) : null;
  // uma mudança no cadastro durante o envio deixa o lote pendente de novo na próxima leitura do histórico, porque é posterior a lido_em
  await db.query(`UPDATE trib_cadastros SET estado = $3, tentativas = $4, proxima_em = now() + make_interval(mins => $5::int), enviado_em = CASE WHEN $3 = 'atualizado' THEN $6::timestamptz ELSE enviado_em END,
      protocolo = CASE WHEN $3 = 'atualizado' THEN $7 ELSE protocolo END, mensagem = $8, desde = CASE WHEN $3 = 'erro' AND estado = 'erro' THEN desde ELSE $6::timestamptz END, em_envio_ate = NULL WHERE cod_ibge = $1 AND lote_id = $2`,
  [ibge, id, r.ok ? 'atualizado' : 'erro', r.ok ? 0 : n, min, s.lido_em, r.protocolo, r.mensagem]);
  await db.query('INSERT INTO trib_eventos (cod_ibge, lote_id, evento, http, protocolo, mensagem, por_email) VALUES ($1, $2, $3, $4, $5, $6, $7)', [ibge, id, r.ok ? 'enviado' : 'erro', http, r.protocolo, r.mensagem, quem || null]);
  return Object.assign(r, { http, proxima_min: min });
}
/** a próxima leva da fila: prioritários antes (ou só eles), depois os que esperam há mais tempo */
async function proximos(ibge, cfg, n) {
  return (await db.query(`SELECT lote_id FROM trib_cadastros WHERE cod_ibge = $1 AND (estado = 'pendente' OR (estado = 'erro' AND proxima_em <= now())) AND (em_envio_ate IS NULL OR em_envio_ate < now()) ${cfg.prioridade === 'somente' ? 'AND prioritario' : ''}
     ORDER BY prioritario DESC, desde, lote_id LIMIT $2`, [ibge, n])).rows.map(r => Number(r.lote_id));
}
/** lê o histórico e envia uma leva; para na primeira falha do servidor do fornecedor, para não insistir com ele fora do ar */
async function processar(ibge, quem) {
  const cfg = await config(ibge); if (!cfg.valendo) throw erroHttp(409, cfg.ativo ? 'a integração começa em ' + cfg.inicio.split('-').reverse().join('/') : 'a integração está desligada');
  const novos = await varrer(ibge), sai = { novos, enviados: 0, erros: 0, parou: null };
  for (const id of await proximos(ibge, cfg, POR_VEZ)) {
    let r; try { r = await enviar(ibge, id, cfg, quem); } catch (e) { if (e.status === 404 || e.status === 409) continue; throw e; }
    if (r.ok) sai.enviados++; else { sai.erros++; if (r.transitorio) { sai.parou = r.mensagem; break; } }
  }
  return sai;
}
let rodando = false;
/** o relógio da API */
async function seguir() {
  if (rodando) return; rodando = true;
  try {
    const l = (await db.query(`SELECT cod_ibge FROM trib_config WHERE ativo AND inicio <= (now() AT TIME ZONE 'America/Sao_Paulo')::date ORDER BY cod_ibge`)).rows;
    for (const { cod_ibge: ibge } of l) { try { await processar(ibge, null); } catch (e) { console.error('[tributario]', ibge, e.message); } }
  } catch (e) { if (e.code !== '42P01') console.error('[tributario]', e.message); } finally { rodando = false; }
}

module.exports = { POR_VEZ, config, bicLivres, varrer, preparar, chamar, enviar, processar, seguir };

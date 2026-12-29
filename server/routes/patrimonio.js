/**
 * SGA — Patrimônio público imobiliário (F181: Planalto nº 76 e 77; Nova Prata NP22) · regras em server/patrimonio.js · tabelas da migração
 * 2026-12-28_patrimonio_publico.sql (sem ela, 503).
 *
 * /api/patrimonio (login):
 *   GET    /:ibge                              pesquisa · finalidades (com o número de bens), os bens em GeoJSON com a situação de hoje e o que a pessoa pode fazer
 *   GET    /:ibge/bem/:id                      pesquisa · a ficha: dados, medidas, registros, histórico e, com permissão de arquivos, os documentos
 *   GET    /:ibge/lote?lon&lat                 patrimonio_gravar · o lote do cadastro naquele ponto, para cadastrar o bem com o contorno dele
 *   POST   /:ibge/bens                         patrimonio_gravar · { nome, finalidade_id, …, geometry | lote_id }
 *   PUT    /:ibge/bem/:id                      patrimonio_gravar · os mesmos dados; sem geometry nem lote_id, o contorno fica como está
 *   DELETE /:ibge/bem/:id                      patrimonio_gravar · { motivo } — para cadastro errado; apaga também os documentos. Bem que saiu do município: desincorporação
 *   POST   /:ibge/bem/:id/eventos              patrimonio_gravar · incorporação, desincorporação, utilidade pública ou concessão
 *   PUT    /:ibge/evento/:id/encerrar          patrimonio_gravar · { data, motivo } — revogação da utilidade pública ou fim da concessão
 *   DELETE /:ibge/evento/:id                   patrimonio_gravar · { motivo }
 *   POST   /:ibge/finalidades · PUT, DELETE /:ibge/finalidade/:id    patrimonio_gravar
 *   POST   /:ibge/bem/:id/documentos           patrimonio_gravar · multipart: arquivo[, descricao] — até 30 por bem
 *   GET    /:ibge/documento/:id/link[?baixar=1]   arquivos ou patrimonio_gravar · endereço assinado de 10 minutos
 *   DELETE /:ibge/documento/:id                patrimonio_gravar · { motivo } — apaga o arquivo; o registro fica
 *
 * A outra parte do ato (quem vendeu, doou ou recebeu a concessão) pode ser dado pessoal: só o administrador e os técnicos responsáveis informam e veem, e a
 * consulta fica registrada. Para os demais, a ficha só diz que há outra parte informada. O histórico não guarda esse nome. Nada daqui sai na consulta pública.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const envio = require('../envio');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const BIC = require('./bic');
const P = require('../patrimonio');

const { erroHttp } = P, GRAVAR = 'patrimonio_gravar', X = 'extensions.';
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const upload = envio({ files: 1, fileSize: A.TAMANHO_MAX, fields: 4, fieldSize: 2000 }).single('arquivo');
const q0 = (s, p) => db.query(s, p);

function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"pat_/.test(e.message)) return res.status(503).json({ erro: 'o patrimônio público ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505') {
    const c = e.constraint || '';
    return res.status(409).json({ erro: c === 'pat_bens_codigo' ? 'já existe um bem com esse código' : c === 'pat_bens_lote' ? 'esse lote já está no patrimônio público' : 'já existe uma finalidade com esse nome' });
  }
  if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(400).json({ erro: 'geometria inválida: desenhe de novo' });
  console.error('[patrimonio]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o patrimônio público' });
}
const rota = (recurso, fn) => [exigirLogin, async (req, res) => {
  const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = Number(s);
  try {
    if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso));
    res.set('Cache-Control', 'no-store'); await fn(req, res, ibge);
  } catch (e) { falha(res, e); }
}];
const idDe = (req, oque) => { if (!/^[1-9]\d{0,14}$/.test(req.params.id)) throw erroHttp(404, oque + ' não encontrado'); return Number(req.params.id); };
const motivoDe = b => { const m = String((b || {}).motivo || '').replace(/\s+/g, ' ').trim(); if (m.length < 5 || m.length > 300) throw erroHttp(400, 'informe o motivo (de 5 a 300 caracteres)'); return m; };
async function transacao(fn) {
  const cli = await db.connect();
  try { await cli.query('BEGIN'); const r = await fn(cli.query.bind(cli)); await cli.query('COMMIT'); return r; }
  catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}
const podeArquivos = async (req, ibge) => (await PERM.pode(req, ibge, 'arquivos')) || PERM.pode(req, ibge, GRAVAR);
const anotar = (q, req, ibge, bem, acao, detalhe) => q(`INSERT INTO pat_historico (bem_id, cod_ibge, acao, detalhe, por_email) VALUES ($1, $2, $3, $4, $5)`, [bem, ibge, acao, detalhe || null, quem(req)]);

/* ── consultas ─────────────────────────────────────────────────────────── */
const EV = `id::float8 AS id, bem_id::float8 AS bem_id, tipo, to_char(data, 'YYYY-MM-DD') AS data, to_char(fim, 'YYYY-MM-DD') AS fim, forma, ato, valor::float8 AS valor, parte, observacao,
  to_char(encerrado_em, 'YYYY-MM-DD') AS encerrado_em, motivo_encerramento, criado_por_email, criado_em`;
const eventosDe = async (q, bem) => (await q(`SELECT ${EV} FROM pat_eventos WHERE bem_id = $1 AND excluido_em IS NULL ORDER BY data, id`, [bem])).rows;
/** a linha do bem, travada quando vai mudar: dois registros ao mesmo tempo não se contradizem */
async function bemDe(q, ibge, id, travar) {
  const r = (await q(`SELECT id, nome, codigo FROM pat_bens WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL${travar ? ' FOR UPDATE' : ''}`, [ibge, id])).rows[0];
  if (!r) throw erroHttp(404, 'bem não encontrado');
  return r;
}
/** a situação já gravada nunca derruba a leitura: registros que se contradigam (corrigidos direto no banco) aparecem como "sem_registro" */
function situacao(eventos) { try { return P.situacaoDe(eventos, hoje()); } catch (_) { return { situacao: 'sem_registro', concedido: false, vence_em: null }; } }

router.get('/:ibge', rota('pesquisa', async (req, res, ibge) => {
  const [fs, bs, es] = await Promise.all([
    q0(`SELECT f.id::float8 AS id, f.nome, f.cor, (SELECT count(*)::int FROM pat_bens b WHERE b.finalidade_id = f.id AND b.excluido_em IS NULL) AS bens FROM pat_finalidades f WHERE f.cod_ibge = $1 ORDER BY lower(f.nome)`, [ibge]),
    q0(`SELECT id::float8 AS id, nome, codigo, categoria, endereco, finalidade_id::float8 AS finalidade_id, lote_id::float8 AS lote_id, ${X}ST_AsGeoJSON(geom, 7, 0)::json AS g
          FROM pat_bens WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome), id LIMIT ${P.MAX_BENS}`, [ibge]),
    q0(`SELECT id::float8 AS id, bem_id::float8 AS bem_id, tipo, to_char(data, 'YYYY-MM-DD') AS data, to_char(fim, 'YYYY-MM-DD') AS fim, to_char(encerrado_em, 'YYYY-MM-DD') AS encerrado_em FROM pat_eventos WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])]);
  const por = new Map(); es.rows.forEach(e => { if (!por.has(e.bem_id)) por.set(e.bem_id, []); por.get(e.bem_id).push(e); });
  res.json({ habilitado: true, grava: await PERM.pode(req, ibge, GRAVAR), pessoais: await BIC.vePessoais(req.usuario, ibge), categorias: P.CATEGORIAS, situacoes: P.SITUACOES, eventos: P.EVENTOS, hoje: hoje(), finalidades: fs.rows,
    bens: { type: 'FeatureCollection', features: bs.rows.map(({ g, ...p }) => ({ type: 'Feature', id: p.id, geometry: g, properties: Object.assign(p, situacao(por.get(p.id) || [])) })) } });
}));

router.get('/:ibge/bem/:id', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'bem');
  // área e perímetro no fuso UTM do próprio bem (SIRGAS 2000 / UTM sul: EPSG 31977 a 31985, fusos 17 a 25)
  const b = (await q0(`SELECT b.id::float8 AS id, b.nome, b.codigo, b.categoria, b.matricula, b.endereco, b.area_documental_m2::float8 AS area_documental_m2, b.observacao, b.lote_id::float8 AS lote_id, b.finalidade_id::float8 AS finalidade_id,
        f.nome AS finalidade, f.cor, b.criado_por_email, b.criado_em, b.atualizado_por_email, b.atualizado_em, ${X}ST_AsGeoJSON(b.geom, 7, 0)::json AS geometry,
        CASE WHEN ${X}ST_Dimension(b.geom) = 2 THEN round(${X}ST_Area(u.g)::numeric, 2)::float8 END AS area_m2, CASE WHEN ${X}ST_Dimension(b.geom) = 2 THEN round(${X}ST_Perimeter(u.g)::numeric, 2)::float8 END AS perimetro_m,
        (SELECT coalesce(nullif(l.inscricao, ''), nullif(l.cod_lote, '')) FROM cad_lotes l WHERE l.id = b.lote_id AND l.cod_ibge = b.cod_ibge) AS lote
      FROM pat_bens b JOIN pat_finalidades f ON f.id = b.finalidade_id
      CROSS JOIN LATERAL (SELECT ${X}ST_Transform(b.geom, 31961 + floor((${X}ST_X(${X}ST_Centroid(b.geom)) + 180) / 6)::int) AS g) u
     WHERE b.cod_ibge = $1 AND b.id = $2 AND b.excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!b) throw erroHttp(404, 'bem não encontrado');
  const ev = await eventosDe(q0, id), pessoais = await BIC.vePessoais(req.usuario, ibge), arquivos = await podeArquivos(req, ibge);
  if (pessoais && ev.some(e => e.parte)) await BIC.anotar(null, ibge, req.usuario, 'consultou a outra parte de atos do patrimônio público', 'bem ' + id);          // sem o registro da consulta, o nome não sai
  const [h, d] = await Promise.all([q0(`SELECT acao, detalhe, por_email, em FROM pat_historico WHERE bem_id = $1 ORDER BY id DESC LIMIT 100`, [id]),
    arquivos ? q0(`SELECT id::float8 AS id, nome, tipo, tamanho, descricao, enviado_por_email, enviado_em FROM pat_documentos WHERE bem_id = $1 AND excluido_em IS NULL ORDER BY id DESC`, [id]) : null]);
  res.json(Object.assign(b, situacao(ev), { registros: ev.map(({ parte, bem_id, ...e }) => Object.assign(e, { parte: pessoais ? parte : null, parte_restrita: !pessoais && !!parte })), documentos: d && d.rows, historico: h.rows }));
}));

router.get('/:ibge/lote', rota(GRAVAR, async (req, res, ibge) => {
  const lon = Number(req.query.lon), lat = Number(req.query.lat); if (!(req.query.lon && req.query.lat && Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) throw erroHttp(400, 'ponto inválido');
  const l = (await q0(`SELECT id::float8 AS id, coalesce(nullif(inscricao, ''), nullif(cod_lote, ''), 'id ' || id) AS rotulo FROM cad_lotes
     WHERE cod_ibge = $1 AND ${X}ST_Intersects(geom, ${X}ST_SetSRID(${X}ST_MakePoint($2, $3), 4674)) ORDER BY ${X}ST_Area(geom) LIMIT 1`, [ibge, lon, lat])).rows[0];
  if (!l) throw erroHttp(404, 'nenhum lote do cadastro nesse ponto');
  res.json(l);
}));

/* ── bens ──────────────────────────────────────────────────────────────── */
async function finalidadeOk(q, ibge, id) { if (!(await q(`SELECT 1 FROM pat_finalidades WHERE cod_ibge = $1 AND id = $2 FOR SHARE`, [ibge, id])).rows[0]) throw erroHttp(400, 'escolha a finalidade do bem'); }
/** o contorno do pedido: { geo, lote } — de um lote do cadastro, copiado pelo servidor, ou desenhado; null quando não veio */
async function contornoDe(q, ibge, b) {
  if (b.lote_id != null && b.lote_id !== '') {
    if (!/^[1-9]\d{0,14}$/.test(String(b.lote_id))) throw erroHttp(400, 'lote inválido');
    const l = (await q(`SELECT ${X}ST_AsGeoJSON(geom, 9, 0) AS g FROM cad_lotes WHERE cod_ibge = $1 AND id = $2`, [ibge, b.lote_id])).rows[0];
    if (!l) throw erroHttp(404, 'o lote não existe neste município');
    return { geo: l.g, lote: Number(b.lote_id) };
  }
  if (b.geometry == null) return null;
  const geo = P.geoDe(b.geometry);
  const r = (await q(`SELECT ${X}ST_IsValid(g) AS valida, ${X}ST_Dimension(g) AS dim, ${X}ST_Area(g::${X}geography) AS area, ${X}ST_XMin(g) AS x0, ${X}ST_XMax(g) AS x1, ${X}ST_YMin(g) AS y0, ${X}ST_YMax(g) AS y1
    FROM (SELECT ${X}ST_SetSRID(${X}ST_Force2D(${X}ST_GeomFromGeoJSON($1::text)), 4326) AS g) t`, [geo])).rows[0];
  if (!r.valida) throw erroHttp(400, 'o polígono se cruza: desenhe de novo');
  if (!(r.x0 >= -75 && r.x1 <= -28 && r.y0 >= -34.5 && r.y1 <= 6)) throw erroHttp(400, 'as coordenadas estão fora do Brasil');
  if (r.dim === 2 && !(r.area > 1)) throw erroHttp(400, 'o polígono não tem área');
  return { geo, lote: null };
}
const GEOM = n => `${X}ST_SetSRID(${X}ST_Force2D(${X}ST_GeomFromGeoJSON($${n}::text)), 4674)`;

router.post('/:ibge/bens', rota(GRAVAR, async (req, res, ibge) => {
  const d = P.conferirBem(req.body);
  const id = await transacao(async q => {
    await finalidadeOk(q, ibge, d.finalidade_id);
    const c = await contornoDe(q, ibge, req.body || {}); if (!c) throw erroHttp(400, 'marque o bem no mapa: um lote, um desenho ou um ponto');
    if ((await q(`SELECT count(*)::int AS n FROM pat_bens WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])).rows[0].n >= P.MAX_BENS) throw erroHttp(409, 'limite de ' + P.MAX_BENS + ' bens por município');
    const r = await q(`INSERT INTO pat_bens (cod_ibge, finalidade_id, nome, codigo, categoria, matricula, endereco, area_documental_m2, observacao, lote_id, geom, criado_por_email, atualizado_por_email)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, ${GEOM(11)}, $12, $12) RETURNING id`, [ibge, d.finalidade_id, d.nome, d.codigo, d.categoria, d.matricula, d.endereco, d.area_documental_m2, d.observacao, c.lote, c.geo, quem(req)]);
    await anotar(q, req, ibge, r.rows[0].id, 'bem cadastrado', d.nome);
    return Number(r.rows[0].id);
  });
  res.status(201).json({ id });
}));

const ROTULO = { nome: 'nome', codigo: 'código', categoria: 'categoria', matricula: 'matrícula', endereco: 'endereço', area_documental_m2: 'área documental', observacao: 'observação', finalidade_id: 'finalidade' };
router.put('/:ibge/bem/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'bem'), d = P.conferirBem(req.body);
  await transacao(async q => {
    await bemDe(q, ibge, id, true); await finalidadeOk(q, ibge, d.finalidade_id);
    const antes = (await q(`SELECT nome, codigo, categoria, matricula, endereco, area_documental_m2::float8 AS area_documental_m2, observacao, finalidade_id::float8 AS finalidade_id FROM pat_bens WHERE id = $1`, [id])).rows[0];
    const c = await contornoDe(q, ibge, req.body || {});
    await q(`UPDATE pat_bens SET finalidade_id = $2, nome = $3, codigo = $4, categoria = $5, matricula = $6, endereco = $7, area_documental_m2 = $8, observacao = $9, atualizado_por_email = $10, atualizado_em = now() WHERE id = $1`,
      [id, d.finalidade_id, d.nome, d.codigo, d.categoria, d.matricula, d.endereco, d.area_documental_m2, d.observacao, quem(req)]);
    if (c) await q(`UPDATE pat_bens SET geom = ${GEOM(2)}, lote_id = $3 WHERE id = $1`, [id, c.geo, c.lote]);
    const mudou = Object.keys(ROTULO).filter(k => antes[k] !== d[k]).map(k => ROTULO[k]).concat(c ? ['contorno'] : []);
    if (mudou.length) await anotar(q, req, ibge, id, 'dados alterados', mudou.join(', '));
  });
  res.json({ id });
}));

router.delete('/:ibge/bem/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'bem'), motivo = motivoDe(req.body);
  await transacao(async q => {
    await bemDe(q, ibge, id, true);
    const d = (await q(`UPDATE pat_documentos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE bem_id = $1 AND excluido_em IS NULL RETURNING caminho`, [id, quem(req), motivo])).rows;
    await q(`UPDATE pat_bens SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]);
    await anotar(q, req, ibge, id, 'bem excluído', motivo);
    if (d.length) await A.remover(d.map(x => x.caminho));          // por último: se o armazenamento falhar, nada é excluído
  });
  res.json({ excluido: id });
}));

/* ── registros: incorporação, desincorporação, utilidade pública e concessão ── */
router.post('/:ibge/bem/:id/eventos', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'bem'), d = P.conferirEvento(req.body, hoje());
  if (d.parte && !(await BIC.vePessoais(req.usuario, ibge))) throw erroHttp(403, 'só o administrador e os técnicos responsáveis informam a outra parte do ato');
  const r = await transacao(async q => {
    await bemDe(q, ibge, id, true);
    const l = await eventosDe(q, id); if (l.length >= P.MAX_EVENTOS) throw erroHttp(409, 'limite de ' + P.MAX_EVENTOS + ' registros por bem');
    const s = P.situacaoDe(l.concat([Object.assign({ id: Infinity, encerrado_em: null }, d)]), hoje());
    const e = await q(`INSERT INTO pat_eventos (bem_id, cod_ibge, tipo, data, fim, forma, ato, valor, parte, observacao, criado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [id, ibge, d.tipo, d.data, d.fim, d.forma, d.ato, d.valor, d.parte, d.observacao, quem(req)]);
    if (d.parte) await BIC.anotar(q, ibge, req.usuario, 'informou a outra parte de ato do patrimônio público', 'bem ' + id);
    await anotar(q, req, ibge, id, P.EVENTOS[d.tipo].toLowerCase(), d.ato);
    return Object.assign({ id: Number(e.rows[0].id) }, s);
  });
  res.status(201).json(r);
}));
/** trava o bem do registro e devolve o registro e os do bem */
async function eventoDe(q, ibge, id) {
  const e = (await q(`SELECT bem_id FROM pat_eventos WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id])).rows[0]; if (!e) throw erroHttp(404, 'registro não encontrado');
  await bemDe(q, ibge, e.bem_id, true);
  const l = await eventosDe(q, e.bem_id), este = l.find(x => x.id === id); if (!este) throw erroHttp(404, 'registro não encontrado');       // excluído enquanto esperava a trava
  return [este, l];
}
router.put('/:ibge/evento/:id/encerrar', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'registro'), data = P.dia((req.body || {}).data), motivo = motivoDe(req.body);
  if (!data || data > hoje()) throw erroHttp(400, 'informe a data do encerramento, até hoje');
  const s = await transacao(async q => {
    const [e, l] = await eventoDe(q, ibge, id);
    if (!P.COM_PRAZO.includes(e.tipo)) throw erroHttp(400, 'só a utilidade pública e a concessão são encerradas');
    if (e.encerrado_em) throw erroHttp(409, 'esse registro já foi encerrado');
    if (data < e.data) throw erroHttp(400, 'o encerramento não pode ser antes do ato');
    e.encerrado_em = data; const r = P.situacaoDe(l, hoje());
    await q(`UPDATE pat_eventos SET encerrado_em = $2, motivo_encerramento = $3 WHERE id = $1`, [id, data, motivo]);
    await anotar(q, req, ibge, e.bem_id, P.EVENTOS[e.tipo].toLowerCase() + ': encerrada', e.ato + ' · ' + motivo);
    return r;
  });
  res.json(s);
}));
router.delete('/:ibge/evento/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'registro'), motivo = motivoDe(req.body);
  const s = await transacao(async q => {
    const [e, l] = await eventoDe(q, ibge, id); let r;
    try { r = P.situacaoDe(l.filter(x => x !== e), hoje()); } catch (x) { throw erroHttp(409, 'sem este registro os outros se contradizem (' + x.message + '): exclua antes os que dependem dele'); }
    await q(`UPDATE pat_eventos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]);
    await anotar(q, req, ibge, e.bem_id, P.EVENTOS[e.tipo].toLowerCase() + ': registro excluído', e.ato + ' · ' + motivo);
    return r;
  });
  res.json(s);
}));

/* ── finalidades ───────────────────────────────────────────────────────── */
router.post('/:ibge/finalidades', rota(GRAVAR, async (req, res, ibge) => {
  const d = P.conferirFinalidade(req.body);
  if ((await q0(`SELECT count(*)::int AS n FROM pat_finalidades WHERE cod_ibge = $1`, [ibge])).rows[0].n >= P.MAX_FINALIDADES) throw erroHttp(409, 'limite de ' + P.MAX_FINALIDADES + ' finalidades por município');
  const r = await q0(`INSERT INTO pat_finalidades (cod_ibge, nome, cor, criado_por_email) VALUES ($1, $2, $3, $4) RETURNING id::float8 AS id, nome, cor`, [ibge, d.nome, d.cor, quem(req)]);
  res.status(201).json(r.rows[0]);
}));
router.put('/:ibge/finalidade/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'item'), d = P.conferirFinalidade(req.body);
  const r = await q0(`UPDATE pat_finalidades SET nome = $3, cor = $4 WHERE cod_ibge = $1 AND id = $2 RETURNING id::float8 AS id, nome, cor`, [ibge, id, d.nome, d.cor]);
  if (!r.rows[0]) throw erroHttp(404, 'finalidade não encontrada');
  res.json(r.rows[0]);
}));
router.delete('/:ibge/finalidade/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'item');
  // o bem excluído guarda a finalidade dele: a chave estrangeira também impede apagar
  if ((await q0(`SELECT 1 FROM pat_bens WHERE cod_ibge = $1 AND finalidade_id = $2 LIMIT 1`, [ibge, id])).rows[0]) throw erroHttp(409, 'há bens com essa finalidade (inclusive excluídos): mude o nome dela em vez de excluir');
  const r = await q0(`DELETE FROM pat_finalidades WHERE cod_ibge = $1 AND id = $2 RETURNING id`, [ibge, id]);
  if (!r.rows[0]) throw erroHttp(404, 'finalidade não encontrada');
  res.json({ excluido: id });
}));

/* ── documentos ────────────────────────────────────────────────────────── */
const receber = (req, res) => new Promise((ok, erro) => upload(req, res, e => (!e ? ok() : erro(e.code === 'LIMIT_FILE_SIZE' ? erroHttp(413, 'o arquivo passa do limite de 10 MB') : erroHttp(400, 'envio inválido: mande um arquivo no campo "arquivo"')))));
router.post('/:ibge/bem/:id/documentos', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'bem'); await bemDe(q0, ibge, id);
  await receber(req, res);                                              // o arquivo só é lido depois da conferência
  const f = req.file; if (!f || !f.size) throw erroHttp(400, 'nenhum arquivo recebido');
  const bruto = A.nomeDoEnvio(f.originalname), tipo = A.tipoDoConteudo(f.buffer, bruto);
  if (!tipo) throw erroHttp(415, 'tipo de arquivo não aceito: envie PDF, JPEG, PNG, WebP, DOCX ou XLSX');
  const nome = A.nomeLimpo(bruto, tipo), descricao = String((req.body || {}).descricao || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null, caminho = A.caminhoNovo(ibge, 'patrimonio', id, tipo);
  await A.enviar(caminho, f.buffer, tipo);
  let d;
  try {
    d = await transacao(async q => {
      await bemDe(q, ibge, id, true);
      if ((await q(`SELECT count(*)::int AS n FROM pat_documentos WHERE bem_id = $1 AND excluido_em IS NULL`, [id])).rows[0].n >= P.MAX_DOCUMENTOS) throw erroHttp(409, 'limite de ' + P.MAX_DOCUMENTOS + ' documentos por bem');
      const r = await q(`INSERT INTO pat_documentos (bem_id, cod_ibge, nome, tipo, tamanho, caminho, descricao, enviado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::float8 AS id, nome, tipo, tamanho, descricao`,
        [id, ibge, nome, tipo, f.size, caminho, descricao, quem(req)]);
      await anotar(q, req, ibge, id, 'documento incluído', nome);
      return r.rows[0];
    });
  } catch (e) {
    try { await A.remover([caminho]); } catch (_) { console.error('[patrimonio] arquivo sem registro ficou no armazenamento: ' + caminho); }
    throw e;
  }
  res.status(201).json(d);
}));
const documentoDe = async (q, ibge, id) => {
  const d = (await q(`SELECT d.bem_id, d.nome, d.tipo, d.caminho FROM pat_documentos d WHERE d.cod_ibge = $1 AND d.id = $2 AND d.excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!d) throw erroHttp(404, 'documento não encontrado');
  return d;
};
router.get('/:ibge/documento/:id/link', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'documento'); if (!(await podeArquivos(req, ibge))) throw erroHttp(403, PERM.texto403('arquivos'));
  const d = await documentoDe(q0, ibge, id), l = await A.assinar(d.caminho, req.query.baixar === '1' ? d.nome : null);
  require('./acessos').registrar(req.usuario, 'exportacao', 'documento do patrimônio público ' + id + ': ' + d.nome, req);
  res.json({ url: l.url, expira_em_s: l.expira_em_s, nome: d.nome, tipo: d.tipo });
}));
router.delete('/:ibge/documento/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'documento'), motivo = motivoDe(req.body);
  await transacao(async q => {
    const d = await documentoDe(q, ibge, id); await bemDe(q, ibge, d.bem_id, true);
    if (!(await q(`UPDATE pat_documentos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1 AND excluido_em IS NULL RETURNING id`, [id, quem(req), motivo])).rows[0]) throw erroHttp(404, 'documento não encontrado');
    await anotar(q, req, ibge, d.bem_id, 'documento excluído', d.nome + ' · ' + motivo);
    await A.remover([d.caminho]);
  });
  res.json({ excluido: id });
}));

module.exports = router;

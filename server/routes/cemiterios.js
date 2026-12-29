/**
 * SGA — Cemitérios (F185: Nova Prata NP25) · regras em server/cemiterios.js · tabelas da migração 2026-12-29_cemiterios.sql (sem ela, 503).
 *
 * /api/cemiterios (login):
 *   GET    /:ibge                              pesquisa · os cemitérios em GeoJSON, com o número de jazigos e de sepultados, e o que a pessoa pode fazer
 *   GET    /:ibge/cemiterio/:id                pesquisa · as quadras e os jazigos em GeoJSON, com a situação de hoje
 *   GET    /:ibge/jazigo/:id                   pesquisa · a ficha: dados, sepultamentos e histórico
 *   GET    /:ibge/busca?q=[&por=titular]       pesquisa · falecidos pelo nome; por titular, só o administrador e os técnicos responsáveis
 *   POST   /:ibge/cemiterios · PUT, DELETE /:ibge/cemiterio/:id          cemiterios_gravar · { nome, tipo, endereco, observacao, geometry } · { motivo }
 *   POST   /:ibge/cemiterio/:id/quadras · PUT, DELETE /:ibge/quadra/:id  cemiterios_gravar · { nome[, geometry] }
 *   POST   /:ibge/cemiterio/:id/jazigos · PUT, DELETE /:ibge/jazigo/:id  cemiterios_gravar · quadra_id: número, vazio ou "mapa" (a quadra em que ele está)
 *   POST   /:ibge/cemiterio/:id/fileiras       cemiterios_gravar · cria os jazigos em fileiras a partir de dois pontos; com conferir, só devolve o desenho
 *   POST   /:ibge/jazigo/:id/sepultamentos     cemiterios_gravar · jazigo lotado ou interditado: 409 com { confirmar }, e só grava com { confirmado: true }
 *   PUT, DELETE /:ibge/sepultamento/:id        cemiterios_gravar · corrige (em todos os jazigos por onde a pessoa passou) · { motivo }
 *   POST, DELETE /:ibge/sepultamento/:id/saida cemiterios_gravar · exumação: { data, destino, detalhe, jazigo_id } · desfazer: { motivo }
 *   GET, POST /:ibge/jazigo/:id/titulares · DELETE /:ibge/titular/:id    administrador e técnicos responsáveis · proprietário, concessionário ou responsável
 *
 * O titular do jazigo é pessoa do cadastro (cad_pessoas): só o administrador e os técnicos responsáveis veem, e a consulta fica registrada; os demais só sabem quantos são.
 * A LGPD não alcança o falecido (ANPD, Nota Técnica nº 3/2023/CGF), mas a certidão de óbito traz dados da família: ela segue a regra do titular. Nada sai na consulta pública.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const BIC = require('./bic');
const PES = require('../cadastroPessoas');
const { norma } = require('../pesquisas');
const C = require('../cemiterios');

const { erroHttp } = C, GRAVAR = 'cemiterios_gravar', X = 'extensions.';
const quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const q0 = (s, p) => db.query(s, p);
const UNICOS = { cem_cemiterios_nome: 'já existe um cemitério com esse nome', cem_quadras_nome: 'já existe uma quadra com essa identificação neste cemitério', cem_jazigos_numero: 'já existe jazigo com esse número nessa quadra',
  cem_titulares_vinculo: 'essa pessoa já está ligada a este jazigo com esse papel' };

function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.confirmar ? { confirmar: true } : {}));
  if (e && e.code === '42P01' && /"cem_/.test(e.message)) return res.status(503).json({ erro: 'os cemitérios ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: UNICOS[e.constraint] || (/cad_pessoas_doc/.test(e.constraint || e.message) ? 'já existe uma pessoa com esse CPF/CNPJ neste município: use a busca' : 'registro repetido') });
  if (e && (e.code === 'XX000' || e.code === '22023')) return res.status(400).json({ erro: 'geometria inválida: desenhe de novo' });
  console.error('[cemiterios]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar os cemitérios' });
}
const rota = (recurso, fn) => [exigirLogin, async (req, res) => {
  const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = Number(s);
  try {
    if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso));
    res.set('Cache-Control', 'no-store'); await fn(req, res, ibge);
  } catch (e) { falha(res, e); }
}];
const soPessoais = async (req, ibge) => { if (!(await BIC.vePessoais(req.usuario, ibge))) throw erroHttp(403, 'acesso restrito ao administrador e aos técnicos responsáveis indicados para este município'); };
const numeroId = v => (/^[1-9]\d{0,14}$/.test(String(v)) ? Number(v) : null);
const idDe = (req, oque) => { const n = numeroId(req.params.id); if (n == null) throw erroHttp(404, oque); return n; };
const motivoDe = b => { const m = String((b || {}).motivo || '').replace(/\s+/g, ' ').trim(); if (m.length < 5 || m.length > 300) throw erroHttp(400, 'informe o motivo (de 5 a 300 caracteres)'); return m; };
async function transacao(fn) {
  const cli = await db.connect();
  try { await cli.query('BEGIN'); const r = await fn(cli.query.bind(cli)); await cli.query('COMMIT'); return r; }
  catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}
const anotar = (q, req, ibge, cem, jaz, acao, detalhe) => q(`INSERT INTO cem_historico (cemiterio_id, jazigo_id, cod_ibge, acao, detalhe, por_email) VALUES ($1, $2, $3, $4, $5, $6)`, [cem, jaz, ibge, acao, detalhe || null, quem(req)]);
const mudancas = (antes, d, rotulos) => Object.keys(rotulos).filter(k => antes[k] !== d[k]).map(k => rotulos[k]);

/* ── geometria ─────────────────────────────────────────────────────────── */
const GEOM = n => `${X}ST_SetSRID(${X}ST_Force2D(${X}ST_GeomFromGeoJSON($${n}::text)), 4674)`;
async function conferirGeo(q, geo) {
  const r = (await q(`SELECT ${X}ST_IsValid(g) AS valida, ${X}ST_Dimension(g) AS dim, ${X}ST_XMin(g) AS x0, ${X}ST_XMax(g) AS x1, ${X}ST_YMin(g) AS y0, ${X}ST_YMax(g) AS y1 FROM (SELECT ${GEOM(1)} AS g) t`, [geo])).rows[0];
  if (!r.valida) throw erroHttp(400, 'o contorno se cruza: desenhe de novo');
  if (!(r.x0 >= -75 && r.x1 <= -28 && r.y0 >= -34.5 && r.y1 <= 6)) throw erroHttp(400, 'as coordenadas estão fora do Brasil');
  if (r.dim === 2 && !((await q(`SELECT ${X}ST_Area(${GEOM(1)}::${X}geography) AS a`, [geo])).rows[0].a > 0.01)) throw erroHttp(400, 'o contorno não tem área');
}
/** o cemitério com contorno contém as suas partes: a quadra ou o jazigo que nem toca nele está no lugar errado */
const FORA = g => `(${X}ST_Dimension(c.geom) = 2 AND NOT ${X}ST_Intersects(c.geom, ${g}))`;
async function dentroDo(q, cem, geo, oque) {
  if ((await q(`SELECT ${FORA(GEOM(2))} AS fora FROM cem_cemiterios c WHERE c.id = $1`, [cem, geo])).rows[0].fora) throw erroHttp(400, oque + ' está fora do contorno do cemitério: corrija um dos dois');
}

/* ── consultas ─────────────────────────────────────────────────────────── */
const ENTERRADOS = `(SELECT count(*)::int FROM cem_sepultamentos s WHERE s.jazigo_id = j.id AND s.excluido_em IS NULL AND s.saiu_em IS NULL)`;
const D = c => `to_char(${c}, 'YYYY-MM-DD') AS ${c.replace(/^\w\./, '')}`;
/** a linha travada quando vai mudar */
async function linha(q, tabela, ibge, id, erro, travar) {
  const r = (await q(`SELECT * FROM ${tabela} WHERE cod_ibge = $1 AND id = $2${tabela === 'cem_quadras' ? '' : ' AND excluido_em IS NULL'}${travar ? ' FOR UPDATE' : ''}`, [ibge, id])).rows[0];
  if (!r) throw erroHttp(404, erro);
  return r;
}
const cemiterioDe = (q, ibge, id, t) => linha(q, 'cem_cemiterios', ibge, id, 'cemitério não encontrado', t);
const jazigoDe = (q, ibge, id, t) => linha(q, 'cem_jazigos', ibge, id, 'jazigo não encontrado', t);

router.get('/:ibge', rota('pesquisa', async (req, res, ibge) => {
  const r = await q0(`SELECT c.id::float8 AS id, c.nome, c.tipo, c.endereco, c.observacao, ${X}ST_AsGeoJSON(c.geom, 7, 0)::json AS g, count(j.id)::int AS jazigos, coalesce(sum(${ENTERRADOS}), 0)::int AS sepultados
      FROM cem_cemiterios c LEFT JOIN cem_jazigos j ON j.cemiterio_id = c.id AND j.excluido_em IS NULL WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL GROUP BY c.id ORDER BY lower(c.nome)`, [ibge]);
  res.json({ habilitado: true, grava: await PERM.pode(req, ibge, GRAVAR), pessoais: await BIC.vePessoais(req.usuario, ibge), hoje: hoje(), tipos: C.TIPOS_CEMITERIO, concessoes: C.CONCESSOES, papeis: C.PAPEIS, destinos: C.DESTINOS, situacoes: C.SITUACOES,
    cemiterios: { type: 'FeatureCollection', features: r.rows.map(({ g, ...p }) => ({ type: 'Feature', id: p.id, geometry: g, properties: p })) } });
}));

router.get('/:ibge/cemiterio/:id', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'cemitério não encontrado'); await cemiterioDe(q0, ibge, id);
  const [qs, js] = await Promise.all([
    q0(`SELECT id::float8 AS id, nome, ${X}ST_AsGeoJSON(geom, 8, 0)::json AS geometry, (SELECT count(*)::int FROM cem_jazigos j WHERE j.quadra_id = k.id AND j.excluido_em IS NULL) AS jazigos FROM cem_quadras k WHERE cemiterio_id = $1`, [id]),
    q0(`SELECT j.id::float8 AS id, j.numero, j.quadra_id::float8 AS quadra_id, j.tipo, j.capacidade, j.interditado, j.concessao, ${D('j.concessao_ate')}, ${ENTERRADOS} AS sepultados, ${X}ST_AsGeoJSON(j.geom, 8, 0)::json AS g
          FROM cem_jazigos j WHERE j.cemiterio_id = $1 AND j.excluido_em IS NULL`, [id])]);
  res.json({ id, quadras: qs.rows, jazigos: { type: 'FeatureCollection', features: js.rows.map(({ g, interditado, ...p }) => ({ type: 'Feature', id: p.id, geometry: g, properties: Object.assign(p, C.situacaoDe(Object.assign({ interditado }, p), p.sepultados, hoje())) })) } });
}));

router.get('/:ibge/jazigo/:id', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'jazigo não encontrado');
  // área no fuso UTM do próprio jazigo (SIRGAS 2000 / UTM sul: EPSG 31977 a 31985, fusos 17 a 25)
  const j = (await q0(`SELECT j.id::float8 AS id, j.cemiterio_id::float8 AS cemiterio_id, c.nome AS cemiterio, j.quadra_id::float8 AS quadra_id, k.nome AS quadra, j.numero, j.tipo, j.capacidade, j.interditado, j.concessao, j.concessao_ato, ${D('j.concessao_desde')}, ${D('j.concessao_ate')},
        j.observacao, ${X}ST_AsGeoJSON(j.geom, 8, 0)::json AS geometry, (SELECT count(*)::int FROM cem_titulares t WHERE t.jazigo_id = j.id AND t.encerrado_em IS NULL) AS titulares, ${ENTERRADOS} AS sepultados,
        CASE WHEN ${X}ST_Dimension(j.geom) = 2 THEN round(${X}ST_Area(${X}ST_Transform(j.geom, 31961 + floor((${X}ST_X(${X}ST_Centroid(j.geom)) + 180) / 6)::int))::numeric, 2)::float8 END AS area_m2
      FROM cem_jazigos j JOIN cem_cemiterios c ON c.id = j.cemiterio_id LEFT JOIN cem_quadras k ON k.id = j.quadra_id WHERE j.cod_ibge = $1 AND j.id = $2 AND j.excluido_em IS NULL`, [ibge, id])).rows[0];
  if (!j) throw erroHttp(404, 'jazigo não encontrado');
  const pessoais = await BIC.vePessoais(req.usuario, ibge), onde = a => `(SELECT concat_ws(' · ', c.nome, 'quadra ' || k.nome, 'jazigo ' || jj.numero) FROM cem_jazigos jj JOIN cem_cemiterios c ON c.id = jj.cemiterio_id LEFT JOIN cem_quadras k ON k.id = jj.quadra_id WHERE jj.id = ${a}.jazigo_id)`;
  const [s, h] = await Promise.all([
    q0(`SELECT s.id::float8 AS id, s.nome, ${D('s.nascimento')}, ${D('s.falecimento')}, ${D('s.sepultamento')}, s.lugar, s.certidao, s.observacao, ${D('s.saiu_em')}, s.destino, s.destino_detalhe, p.jazigo_id::float8 AS para_id, ${onde('p')} AS para, v.jazigo_id::float8 AS veio_id, ${onde('v')} AS veio
          FROM cem_sepultamentos s LEFT JOIN cem_sepultamentos p ON p.id = s.foi_para LEFT JOIN cem_sepultamentos v ON v.foi_para = s.id AND v.excluido_em IS NULL WHERE s.jazigo_id = $1 AND s.excluido_em IS NULL ORDER BY (s.saiu_em IS NOT NULL), s.sepultamento DESC, s.id DESC`, [id]),
    q0(`SELECT acao, detalhe, por_email, em FROM cem_historico WHERE jazigo_id = $1 ORDER BY id DESC LIMIT 100`, [id])]);
  if (pessoais && s.rows.some(x => x.certidao)) await BIC.anotar(null, ibge, req.usuario, 'consultou certidões de óbito de um jazigo', 'jazigo ' + id);          // sem o registro da consulta, a certidão não sai
  res.json(Object.assign(j, C.situacaoDe(j, j.sepultados, hoje()), { sepultamentos: s.rows.map(({ certidao, ...x }) => Object.assign(x, { certidao: pessoais ? certidao : null, certidao_restrita: !pessoais && !!certidao })), historico: h.rows }));
}));

const LIMITE_BUSCA = 100;
router.get('/:ibge/busca', rota('pesquisa', async (req, res, ibge) => {
  const t = String(req.query.q || '').replace(/\s+/g, ' ').trim().slice(0, 80), titular = req.query.por === 'titular'; if (t.length < 3) throw erroHttp(400, 'digite pelo menos 3 letras do nome');
  if (titular) await soPessoais(req, ibge);
  const r = await q0(`SELECT j.id::float8 AS jazigo_id, j.cemiterio_id::float8 AS cemiterio_id, c.nome AS cemiterio, k.nome AS quadra, j.numero, ${titular ? 'p.nome, x.papel' : `x.nome, ${D('x.falecimento')}, ${D('x.sepultamento')}, ${D('x.saiu_em')}`}
      FROM ${titular ? 'cem_titulares x JOIN cad_pessoas p ON p.id = x.pessoa_id' : 'cem_sepultamentos x'} JOIN cem_jazigos j ON j.id = x.jazigo_id JOIN cem_cemiterios c ON c.id = j.cemiterio_id LEFT JOIN cem_quadras k ON k.id = j.quadra_id
     WHERE x.cod_ibge = $1 AND ${titular ? 'x.encerrado_em' : 'x.excluido_em'} IS NULL AND ${norma(titular ? 'p.nome' : 'x.nome')} LIKE ${norma('$2::text')} ORDER BY lower(${titular ? 'p.nome' : 'x.nome'}), x.id LIMIT ${LIMITE_BUSCA + 1}`, [ibge, '%' + t.replace(/[\\%_]/g, '\\$&') + '%']);
  if (titular) await BIC.anotar(null, ibge, req.usuario, 'buscou titulares de jazigos', r.rows.length + ' resultado(s)');
  res.json({ itens: r.rows.slice(0, LIMITE_BUSCA), mais: r.rows.length > LIMITE_BUSCA });
}));

/* ── cemitérios ────────────────────────────────────────────────────────── */
router.post('/:ibge/cemiterios', rota(GRAVAR, async (req, res, ibge) => {
  const d = C.conferirCemiterio(req.body), geo = C.geoDe((req.body || {}).geometry, true);
  const id = await transacao(async q => {
    await conferirGeo(q, geo);
    if ((await q(`SELECT count(*)::int AS n FROM cem_cemiterios WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge])).rows[0].n >= C.MAX_CEMITERIOS) throw erroHttp(409, 'limite de ' + C.MAX_CEMITERIOS + ' cemitérios por município');
    const r = await q(`INSERT INTO cem_cemiterios (cod_ibge, nome, tipo, endereco, observacao, geom, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, ${GEOM(6)}, $7, $7) RETURNING id`, [ibge, d.nome, d.tipo, d.endereco, d.observacao, geo, quem(req)]);
    await anotar(q, req, ibge, r.rows[0].id, null, 'cemitério cadastrado', d.nome);
    return Number(r.rows[0].id);
  });
  res.status(201).json({ id });
}));
router.put('/:ibge/cemiterio/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'cemitério não encontrado'), d = C.conferirCemiterio(req.body), g = (req.body || {}).geometry, geo = g == null ? null : C.geoDe(g, true);
  await transacao(async q => {
    const antes = await cemiterioDe(q, ibge, id, true);
    await q(`UPDATE cem_cemiterios SET nome = $2, tipo = $3, endereco = $4, observacao = $5, atualizado_por_email = $6, atualizado_em = now() WHERE id = $1`, [id, d.nome, d.tipo, d.endereco, d.observacao, quem(req)]);
    if (geo) {
      await conferirGeo(q, geo); await q(`UPDATE cem_cemiterios SET geom = ${GEOM(2)} WHERE id = $1`, [id, geo]);
      const n = (await q(`SELECT (SELECT count(*)::int FROM cem_jazigos p WHERE p.cemiterio_id = c.id AND p.excluido_em IS NULL AND ${FORA('p.geom')}) AS jazigos, (SELECT count(*)::int FROM cem_quadras p WHERE p.cemiterio_id = c.id AND p.geom IS NOT NULL AND ${FORA('p.geom')}) AS quadras FROM cem_cemiterios c WHERE c.id = $1`, [id])).rows[0];
      if (n.jazigos + n.quadras) throw erroHttp(409, 'o novo contorno deixaria de fora ' + n.jazigos + ' jazigo(s) e ' + n.quadras + ' quadra(s)');
    }
    const m = mudancas(antes, d, { nome: 'nome', tipo: 'tipo', endereco: 'endereço', observacao: 'observação' }).concat(geo ? ['contorno'] : []);
    if (m.length) await anotar(q, req, ibge, id, null, 'cemitério alterado', m.join(', '));
  });
  res.json({ id });
}));
router.delete('/:ibge/cemiterio/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'cemitério não encontrado'), motivo = motivoDe(req.body);
  await transacao(async q => {
    await cemiterioDe(q, ibge, id, true);
    const n = (await q(`SELECT count(*)::int AS n FROM cem_jazigos WHERE cemiterio_id = $1 AND excluido_em IS NULL`, [id])).rows[0].n; if (n) throw erroHttp(409, 'o cemitério tem ' + n + ' jazigo(s): exclua-os antes');
    await q(`UPDATE cem_cemiterios SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]); await anotar(q, req, ibge, id, null, 'cemitério excluído', motivo);
  });
  res.json({ excluido: id });
}));

/* ── quadras ───────────────────────────────────────────────────────────── */
router.post('/:ibge/cemiterio/:id/quadras', rota(GRAVAR, async (req, res, ibge) => {
  const cem = idDe(req, 'cemitério não encontrado'), d = C.conferirQuadra(req.body), g = req.body.geometry, geo = g == null ? null : C.geoDe(g, false);
  const id = await transacao(async q => {
    await cemiterioDe(q, ibge, cem, true); if (geo) { await conferirGeo(q, geo); await dentroDo(q, cem, geo, 'a quadra'); }
    if ((await q(`SELECT count(*)::int AS n FROM cem_quadras WHERE cemiterio_id = $1`, [cem])).rows[0].n >= C.MAX_QUADRAS) throw erroHttp(409, 'limite de ' + C.MAX_QUADRAS + ' quadras por cemitério');
    const r = await q(`INSERT INTO cem_quadras (cemiterio_id, cod_ibge, nome, geom, criado_por_email) VALUES ($1, $2, $3, ${GEOM(4)}, $5) RETURNING id`, [cem, ibge, d.nome, geo, quem(req)]);
    await anotar(q, req, ibge, cem, null, 'quadra cadastrada', d.nome); return Number(r.rows[0].id);
  });
  res.status(201).json({ id });
}));
router.put('/:ibge/quadra/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'quadra não encontrada'), d = C.conferirQuadra(req.body), g = req.body.geometry, geo = g == null ? null : C.geoDe(g, false);
  await transacao(async q => {
    const a = await linha(q, 'cem_quadras', ibge, id, 'quadra não encontrada', true); await cemiterioDe(q, ibge, a.cemiterio_id);
    if (geo) { await conferirGeo(q, geo); await dentroDo(q, a.cemiterio_id, geo, 'a quadra'); await q(`UPDATE cem_quadras SET geom = ${GEOM(2)} WHERE id = $1`, [id, geo]); }
    await q(`UPDATE cem_quadras SET nome = $2 WHERE id = $1`, [id, d.nome]);
    if (geo || a.nome !== d.nome) await anotar(q, req, ibge, a.cemiterio_id, null, 'quadra alterada', a.nome === d.nome ? a.nome : a.nome + ' → ' + d.nome);
  });
  res.json({ id });
}));
router.delete('/:ibge/quadra/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'quadra não encontrada');
  await transacao(async q => {
    const a = await linha(q, 'cem_quadras', ibge, id, 'quadra não encontrada', true);
    // o jazigo excluído guarda a quadra dele: a chave estrangeira também impede apagar
    if ((await q(`SELECT 1 FROM cem_jazigos WHERE quadra_id = $1 LIMIT 1`, [id])).rows[0]) throw erroHttp(409, 'há jazigos nessa quadra (inclusive excluídos): mude a identificação dela em vez de excluir');
    await q(`DELETE FROM cem_quadras WHERE id = $1`, [id]); await anotar(q, req, ibge, a.cemiterio_id, null, 'quadra excluída', a.nome);
  });
  res.json({ excluido: id });
}));

/* ── jazigos ───────────────────────────────────────────────────────────── */
/** a quadra pedida: null, um id deste cemitério ou, com "mapa", a que contém o meio do jazigo */
async function quadraDe(q, cem, v, geo) {
  if (v == null || v === '') return null;
  if (v === 'mapa') { const r = (await q(`SELECT id FROM cem_quadras WHERE cemiterio_id = $1 AND ${X}ST_Intersects(geom, ${X}ST_PointOnSurface(${GEOM(2)})) ORDER BY ${X}ST_Area(geom), id LIMIT 1`, [cem, geo])).rows[0]; return r ? Number(r.id) : null; }
  const n = numeroId(v); if (n == null || !(await q(`SELECT 1 FROM cem_quadras WHERE id = $1 AND cemiterio_id = $2 FOR SHARE`, [n, cem])).rows[0]) throw erroHttp(400, 'a quadra não é deste cemitério');
  return n;
}
async function cabemMais(q, cem, n) { if ((await q(`SELECT count(*)::int AS n FROM cem_jazigos WHERE cemiterio_id = $1 AND excluido_em IS NULL`, [cem])).rows[0].n + n > C.MAX_JAZIGOS) throw erroHttp(409, 'limite de ' + C.MAX_JAZIGOS + ' jazigos por cemitério'); }
const COLUNAS = ['numero', 'tipo', 'capacidade', 'interditado', 'concessao', 'concessao_ato', 'concessao_desde', 'concessao_ate', 'observacao'];
const incluirJazigo = async (q, req, ibge, cem, quadra, d, geo) => Number((await q(`INSERT INTO cem_jazigos (cemiterio_id, cod_ibge, quadra_id, ${COLUNAS.join(', ')}, geom, criado_por_email, atualizado_por_email)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, ${GEOM(13)}, $14, $14) RETURNING id`, [cem, ibge, quadra].concat(COLUNAS.map(k => d[k]), [geo, quem(req)]))).rows[0].id);

router.post('/:ibge/cemiterio/:id/jazigos', rota(GRAVAR, async (req, res, ibge) => {
  const cem = idDe(req, 'cemitério não encontrado'), d = C.conferirJazigo(req.body), geo = C.geoDe(req.body.geometry, true);
  const id = await transacao(async q => {
    await cemiterioDe(q, ibge, cem, true); await conferirGeo(q, geo); await dentroDo(q, cem, geo, 'o jazigo'); await cabemMais(q, cem, 1);
    const n = await incluirJazigo(q, req, ibge, cem, await quadraDe(q, cem, req.body.quadra_id, geo), d, geo);
    await anotar(q, req, ibge, cem, n, 'jazigo cadastrado', d.numero); return n;
  });
  res.status(201).json({ id });
}));

const parDe = (p, t) => { if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) throw erroHttp(400, t); return p; };
router.post('/:ibge/cemiterio/:id/fileiras', rota(GRAVAR, async (req, res, ibge) => {
  const cem = idDe(req, 'cemitério não encontrado'), b = req.body || {}, g = C.conferirGrade(b), a = parDe(b.a, 'marque o canto do primeiro jazigo'), z = parDe(b.b, 'marque a direção da fileira');
  const d = C.conferirJazigo({ numero: 'x', tipo: b.tipo, capacidade: b.capacidade }), epsg = 31961 + Math.floor((a[0] + 180) / 6);
  const r = await transacao(async q => {
    await cemiterioDe(q, ibge, cem, !b.conferir);
    if (epsg < 31977 || epsg > 31985) throw erroHttp(400, 'as coordenadas estão fora do Brasil');
    const m = (await q(`SELECT ${X}ST_X(p) AS x, ${X}ST_Y(p) AS y FROM (SELECT o, ${X}ST_Transform(${X}ST_SetSRID(${X}ST_MakePoint(x, y), 4674), $5::int) AS p FROM (VALUES (1, $1::float8, $2::float8), (2, $3::float8, $4::float8)) v(o, x, y)) t ORDER BY o`, [a[0], a[1], z[0], z[1], epsg])).rows;
    const l = C.fileiras(g, [m[0].x, m[0].y], [m[1].x, m[1].y]);
    const fs = (await q(`SELECT x.n, ${X}ST_AsGeoJSON(${X}ST_Transform(${X}ST_SetSRID(${X}ST_GeomFromGeoJSON(x.g), $2::int), 4674), 9, 0) AS g FROM unnest($1::text[]) WITH ORDINALITY x(g, n) ORDER BY x.n`, [l.map(f => JSON.stringify({ type: 'Polygon', coordinates: [f.anel] })), epsg])).rows.map((f, i) => ({ numero: l[i].numero, geo: f.g }));
    if (b.conferir) return { jazigos: { type: 'FeatureCollection', features: fs.map(f => ({ type: 'Feature', geometry: JSON.parse(f.geo), properties: { numero: f.numero } })) } };
    await cabemMais(q, cem, fs.length); const ids = [];
    for (const f of fs) { await dentroDo(q, cem, f.geo, 'o jazigo ' + f.numero); ids.push(await incluirJazigo(q, req, ibge, cem, await quadraDe(q, cem, b.quadra_id, f.geo), Object.assign({}, d, { numero: C.conferirJazigo({ numero: f.numero }).numero }), f.geo)); }
    await anotar(q, req, ibge, cem, null, 'jazigos cadastrados em fileiras', fs[0].numero + ' a ' + fs[fs.length - 1].numero + ' (' + fs.length + ')');
    return { incluidos: ids.length, ids };
  });
  res.status(b.conferir ? 200 : 201).json(r);
}));

const ROTULOS = { numero: 'número', tipo: 'tipo', capacidade: 'capacidade', interditado: 'interdição', concessao: 'concessão', concessao_ato: 'ato da concessão', concessao_desde: 'início da concessão', concessao_ate: 'prazo da concessão', observacao: 'observação', quadra_id: 'quadra' };
router.put('/:ibge/jazigo/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'jazigo não encontrado'), d = C.conferirJazigo(req.body), g = req.body.geometry, novo = g == null ? null : C.geoDe(g, true);
  await transacao(async q => {
    const j = await jazigoDe(q, ibge, id, true), cem = j.cemiterio_id;
    const antes = (await q(`SELECT numero, tipo, capacidade, interditado, concessao, concessao_ato, ${D('concessao_desde')}, ${D('concessao_ate')}, observacao, quadra_id::float8 AS quadra_id, ${X}ST_AsGeoJSON(geom, 9, 0) AS geo FROM cem_jazigos WHERE id = $1`, [id])).rows[0];
    if (novo) { await conferirGeo(q, novo); await dentroDo(q, cem, novo, 'o jazigo'); await q(`UPDATE cem_jazigos SET geom = ${GEOM(2)} WHERE id = $1`, [id, novo]); }
    const quadra = await quadraDe(q, cem, req.body.quadra_id, novo || antes.geo);
    await q(`UPDATE cem_jazigos SET quadra_id = $2, ${COLUNAS.map((k, i) => k + ' = $' + (i + 3)).join(', ')}, atualizado_por_email = $12, atualizado_em = now() WHERE id = $1`, [id, quadra].concat(COLUNAS.map(k => d[k]), [quem(req)]));
    const m = mudancas(antes, Object.assign({ quadra_id: quadra }, d), ROTULOS).concat(novo ? ['lugar no mapa'] : []);
    if (m.length) await anotar(q, req, ibge, cem, id, 'jazigo alterado', m.join(', '));
  });
  res.json({ id });
}));
router.delete('/:ibge/jazigo/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'jazigo não encontrado'), motivo = motivoDe(req.body);
  await transacao(async q => {
    const j = await jazigoDe(q, ibge, id, true);
    const n = (await q(`SELECT (SELECT count(*)::int FROM cem_sepultamentos WHERE jazigo_id = $1 AND excluido_em IS NULL) AS s, (SELECT count(*)::int FROM cem_titulares WHERE jazigo_id = $1 AND encerrado_em IS NULL) AS t`, [id])).rows[0];
    if (n.s) throw erroHttp(409, 'o jazigo tem ' + n.s + ' sepultamento(s) no registro: ele não pode ser excluído'); if (n.t) throw erroHttp(409, 'o jazigo tem titular: retire o vínculo antes');
    await q(`UPDATE cem_jazigos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]); await anotar(q, req, ibge, j.cemiterio_id, id, 'jazigo excluído', j.numero + ' · ' + motivo);
  });
  res.json({ excluido: id });
}));

/* ── sepultamentos ─────────────────────────────────────────────────────── */
/** trava os jazigos, sempre na mesma ordem, e devolve um Map */
async function travar(q, ibge, ids) { const m = new Map(); for (const i of [...new Set(ids.map(Number))].sort((a, b) => a - b)) m.set(i, await jazigoDe(q, ibge, i, true)); return m; }
/** o jazigo recebe mais um? interditado ou lotado, só com a confirmação de quem registra (o livro antigo pode mostrar isso); devolve o que foi confirmado */
async function cabe(q, j, confirmado) {
  const n = (await q(`SELECT ${ENTERRADOS} AS n, (SELECT count(*)::int FROM cem_sepultamentos s WHERE s.jazigo_id = j.id AND s.excluido_em IS NULL) AS t FROM cem_jazigos j WHERE j.id = $1`, [j.id])).rows[0];
  if (n.t >= C.MAX_SEPULTADOS) throw erroHttp(409, 'limite de ' + C.MAX_SEPULTADOS + ' registros por jazigo');
  const p = j.interditado ? 'o jazigo ' + j.numero + ' está interditado' : j.capacidade && n.n >= j.capacidade ? 'o jazigo ' + j.numero + ' está lotado (' + n.n + ' de ' + j.capacidade + ')' : null;
  if (p && confirmado !== true) throw Object.assign(erroHttp(409, p), { confirmar: true });
  return p ? ' · confirmado: ' + p : '';
}
async function certidaoOk(req, ibge, d) { if (d.certidao) await soPessoais(req, ibge); }
const SEP = ['nome', 'nascimento', 'falecimento', 'sepultamento', 'lugar', 'certidao', 'observacao'];
const incluirSep = async (q, req, ibge, jaz, d) => Number((await q(`INSERT INTO cem_sepultamentos (jazigo_id, cod_ibge, ${SEP.join(', ')}, criado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`, [jaz, ibge].concat(SEP.map(k => d[k]), [quem(req)]))).rows[0].id);

router.post('/:ibge/jazigo/:id/sepultamentos', rota(GRAVAR, async (req, res, ibge) => {
  const jaz = idDe(req, 'jazigo não encontrado'), d = C.conferirSepultamento(req.body, hoje()); await certidaoOk(req, ibge, d);
  const id = await transacao(async q => {
    const j = await jazigoDe(q, ibge, jaz, true), obs = await cabe(q, j, req.body.confirmado), n = await incluirSep(q, req, ibge, jaz, d);
    await anotar(q, req, ibge, j.cemiterio_id, jaz, 'sepultamento registrado', d.nome + obs); return n;
  });
  res.status(201).json({ id });
}));
/** o sepultamento com o jazigo travado: { s, j, veio } — veio: o registro do jazigo de onde os restos vieram */
async function sepultamentoDe(q, ibge, id, outros) {
  const LER = `SELECT s.*, ${D('s.nascimento')}, ${D('s.falecimento')}, ${D('s.sepultamento')}, ${D('s.saiu_em')} FROM cem_sepultamentos s WHERE s.cod_ibge = $1 AND s.id = $2 AND s.excluido_em IS NULL`;
  const p = (await q(LER, [ibge, id])).rows[0]; if (!p) throw erroHttp(404, 'sepultamento não encontrado');
  const js = await travar(q, ibge, [p.jazigo_id].concat(outros || [], p.foi_para ? (await q(`SELECT jazigo_id FROM cem_sepultamentos WHERE id = $1`, [p.foi_para])).rows.map(x => x.jazigo_id) : []));
  const s = (await q(LER, [ibge, id])).rows[0]; if (!s || String(s.foi_para) !== String(p.foi_para)) throw erroHttp(409, 'o registro mudou enquanto você gravava: abra a ficha de novo');
  return { s, js, j: js.get(Number(s.jazigo_id)), veio: (await q(`SELECT id FROM cem_sepultamentos WHERE foi_para = $1 AND excluido_em IS NULL`, [id])).rows[0] };
}
router.put('/:ibge/sepultamento/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'sepultamento não encontrado'), d = C.conferirSepultamento(req.body, hoje()), pessoais = await BIC.vePessoais(req.usuario, ibge); await certidaoOk(req, ibge, d);
  await transacao(async q => {
    const { s, j, veio } = await sepultamentoDe(q, ibge, id); if (!pessoais) d.certidao = s.certidao;          // quem não vê a certidão também não a apaga
    if (s.saiu_em && d.sepultamento > s.saiu_em) throw erroHttp(400, 'o sepultamento ficaria depois da saída, em ' + s.saiu_em.split('-').reverse().join('/'));
    if (veio && d.sepultamento !== s.sepultamento) throw erroHttp(409, 'esta data é a da saída do jazigo anterior: desfaça a saída lá para mudá-la');
    await q(`UPDATE cem_sepultamentos SET sepultamento = $2, lugar = $3, observacao = $4 WHERE id = $1`, [id, d.sepultamento, d.lugar, d.observacao]);
    // a identificação vale para todos os jazigos por onde os restos passaram
    const rede = (await q(`WITH RECURSIVE r(id) AS (SELECT $1::bigint UNION SELECT n.id FROM r JOIN cem_sepultamentos a ON a.id = r.id JOIN cem_sepultamentos n ON (n.foi_para = a.id OR n.id = a.foi_para) AND n.excluido_em IS NULL)
      SELECT s.id, ${D('s.sepultamento')} FROM r JOIN cem_sepultamentos s ON s.id = r.id ORDER BY s.sepultamento`, [id])).rows;
    if ((d.falecimento || d.nascimento || '') > rede[0].sepultamento) throw erroHttp(400, 'a pessoa já estava sepultada em ' + rede[0].sepultamento.split('-').reverse().join('/') + ', no jazigo anterior');
    await q(`UPDATE cem_sepultamentos SET nome = $2, nascimento = $3, falecimento = $4, certidao = $5 WHERE id = ANY($1::bigint[])`, [rede.map(x => x.id), d.nome, d.nascimento, d.falecimento, d.certidao]);
    const m = mudancas(s, d, { nome: 'nome', nascimento: 'nascimento', falecimento: 'falecimento', sepultamento: 'data do sepultamento', lugar: 'lugar', certidao: 'certidão', observacao: 'observação' });
    if (m.length) await anotar(q, req, ibge, j.cemiterio_id, s.jazigo_id, 'sepultamento corrigido', d.nome + ' · ' + m.join(', '));
  });
  res.json({ id });
}));
router.delete('/:ibge/sepultamento/:id', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'sepultamento não encontrado'), motivo = motivoDe(req.body);
  await transacao(async q => {
    const { s, j, veio } = await sepultamentoDe(q, ibge, id);
    if (veio) throw erroHttp(409, 'este registro veio de outro jazigo: desfaça a saída lá'); if (s.foi_para) throw erroHttp(409, 'os restos foram para outro jazigo: desfaça a saída antes');
    await q(`UPDATE cem_sepultamentos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [id, quem(req), motivo]); await anotar(q, req, ibge, j.cemiterio_id, s.jazigo_id, 'sepultamento excluído', s.nome + ' · ' + motivo);
  });
  res.json({ excluido: id });
}));
router.post('/:ibge/sepultamento/:id/saida', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'sepultamento não encontrado'), b = req.body || {};
  const para = await transacao(async q => {
    const alvo = b.destino === 'jazigo' ? numeroId(b.jazigo_id) : null, { s, j, js } = await sepultamentoDe(q, ibge, id, alvo ? [alvo] : []);
    if (s.saiu_em) throw erroHttp(409, 'a saída já foi registrada');
    const d = C.conferirSaida(b, s.sepultamento, hoje()); let novo = null;
    if (d.jazigo_id) {
      const t = js.get(d.jazigo_id); if (d.jazigo_id === Number(s.jazigo_id)) throw erroHttp(400, 'o jazigo de destino é o mesmo');
      const obs = await cabe(q, t, b.confirmado); novo = await incluirSep(q, req, ibge, d.jazigo_id, Object.assign({}, s, { sepultamento: d.data, lugar: null, observacao: null }));
      await anotar(q, req, ibge, t.cemiterio_id, d.jazigo_id, 'restos recebidos de outro jazigo', s.nome + ' · do jazigo ' + j.numero + obs);
    }
    await q(`UPDATE cem_sepultamentos SET saiu_em = $2, destino = $3, destino_detalhe = $4, foi_para = $5 WHERE id = $1`, [id, d.data, d.destino, d.detalhe, novo]);
    await anotar(q, req, ibge, j.cemiterio_id, s.jazigo_id, 'saída registrada', s.nome + ' · ' + (d.jazigo_id ? 'para o jazigo ' + js.get(d.jazigo_id).numero : C.DESTINOS[d.destino].toLowerCase())); return novo;
  });
  res.status(201).json({ id, foi_para: para });
}));
router.delete('/:ibge/sepultamento/:id/saida', rota(GRAVAR, async (req, res, ibge) => {
  const id = idDe(req, 'sepultamento não encontrado'), motivo = motivoDe(req.body);
  await transacao(async q => {
    const { s, j } = await sepultamentoDe(q, ibge, id); if (!s.saiu_em) throw erroHttp(409, 'não há saída registrada');
    if (s.foi_para) {
      const t = (await q(`SELECT jazigo_id, saiu_em, (SELECT cemiterio_id FROM cem_jazigos WHERE id = jazigo_id) AS cem FROM cem_sepultamentos WHERE id = $1`, [s.foi_para])).rows[0];
      if (t.saiu_em) throw erroHttp(409, 'os restos já saíram também do jazigo de destino: desfaça antes a saída de lá');
      await q(`UPDATE cem_sepultamentos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1`, [s.foi_para, quem(req), motivo]); await anotar(q, req, ibge, t.cem, t.jazigo_id, 'recebimento desfeito', s.nome + ' · ' + motivo);
    }
    const obs = await cabe(q, j, req.body.confirmado);
    await q(`UPDATE cem_sepultamentos SET saiu_em = NULL, destino = NULL, destino_detalhe = NULL, foi_para = NULL WHERE id = $1`, [id]); await anotar(q, req, ibge, j.cemiterio_id, s.jazigo_id, 'saída desfeita', s.nome + ' · ' + motivo + obs);
  });
  res.json({ id });
}));

/* ── titulares (dado pessoal) ──────────────────────────────────────────── */
router.get('/:ibge/jazigo/:id/titulares', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'jazigo não encontrado'); await soPessoais(req, ibge); await jazigoDe(q0, ibge, id);
  const r = await q0(`SELECT v.id::float8 AS vinculo_id, v.papel, v.criado_em, v.encerrado_em, ${BIC.COLS_PESSOA} FROM cem_titulares v JOIN cad_pessoas p ON p.id = v.pessoa_id WHERE v.jazigo_id = $1 ORDER BY (v.encerrado_em IS NOT NULL), v.id`, [id]);
  if (r.rows.length) await BIC.anotar(null, ibge, req.usuario, 'consultou os titulares do jazigo', 'jazigo ' + id);
  res.json({ itens: r.rows.map(BIC.comDoc) });
}));
router.post('/:ibge/jazigo/:id/titulares', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'jazigo não encontrado'), b = req.body || {}, papel = String(b.papel || ''); await soPessoais(req, ibge);
  if (!Object.hasOwn(C.PAPEIS, papel)) throw erroHttp(400, 'escolha se é proprietário, concessionário ou responsável');
  const nova = b.pessoa_id == null ? PES.conferirPessoa(b.pessoa) : null; let pid = nova ? null : numeroId(b.pessoa_id); if (!nova && pid == null) throw erroHttp(400, 'pessoa inválida');
  const r = await transacao(async q => {
    const j = await jazigoDe(q, ibge, id, true);
    if (nova) {
      pid = Number((await q(`INSERT INTO cad_pessoas (cod_ibge, tipo, nome, cpf_cnpj, email, telefone, endereco, observacao, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`,
        [ibge, nova.tipo, nova.nome, nova.cpf_cnpj, nova.email, nova.telefone, nova.endereco, nova.observacao, quem(req)])).rows[0].id);
      await BIC.anotar(q, ibge, req.usuario, 'incluiu pessoa', 'pessoa ' + pid);
    } else if (!(await q(`SELECT 1 FROM cad_pessoas WHERE id = $1 AND cod_ibge = $2 AND excluido_em IS NULL FOR SHARE`, [pid, ibge])).rows[0]) throw erroHttp(404, 'pessoa não encontrada neste município');
    const v = await q(`INSERT INTO cem_titulares (jazigo_id, pessoa_id, cod_ibge, papel, criado_por_email) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [id, pid, ibge, papel, quem(req)]);
    await BIC.anotar(q, ibge, req.usuario, 'ligou pessoa ao jazigo', 'jazigo ' + id + ', pessoa ' + pid); await anotar(q, req, ibge, j.cemiterio_id, id, 'titular incluído', C.PAPEIS[papel]);
    return { vinculo_id: Number(v.rows[0].id), pessoa_id: pid };
  });
  res.status(201).json(r);
}));
router.delete('/:ibge/titular/:id', rota('pesquisa', async (req, res, ibge) => {
  const id = idDe(req, 'vínculo não encontrado'); await soPessoais(req, ibge);
  await transacao(async q => {
    const v = (await q(`UPDATE cem_titulares t SET encerrado_em = now(), encerrado_por_email = $3 FROM cem_jazigos j WHERE t.id = $1 AND t.cod_ibge = $2 AND t.encerrado_em IS NULL AND j.id = t.jazigo_id RETURNING t.jazigo_id, t.pessoa_id, t.papel, j.cemiterio_id`, [id, ibge, quem(req)])).rows[0];
    if (!v) throw erroHttp(404, 'vínculo não encontrado');
    await BIC.anotar(q, ibge, req.usuario, 'retirou pessoa do jazigo', 'jazigo ' + v.jazigo_id + ', pessoa ' + v.pessoa_id); await anotar(q, req, ibge, v.cemiterio_id, v.jazigo_id, 'titular retirado', C.PAPEIS[v.papel]);
  });
  res.json({ encerrado: id });
}));

module.exports = router;

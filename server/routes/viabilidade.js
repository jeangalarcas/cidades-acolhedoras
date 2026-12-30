/**
 * SGA — Zoneamento e consulta de viabilidade (server/routes/viabilidade.js)
 *
 *   GET    /api/cadastro/:ibge/zoneamento/regras              login · zonas do município (polígonos e regras cadastradas)
 *   PUT    /api/cadastro/:ibge/zoneamento/regra               admin · { sigla, nome, parametros, base_legal, observacao }
 *   DELETE /api/cadastro/:ibge/zoneamento/regra?sigla=        admin · apaga a regra, os parâmetros por tipo de via e a tabela de atividades da zona
 *   PUT    /api/cadastro/:ibge/zoneamento/vias                admin · { campo } — o campo do logradouro que diz o tipo da via (F161; migração 2026-12-30_viabilidade_vias.sql)
 *   PUT    /api/cadastro/:ibge/zoneamento/regra-via           admin · { sigla, classe, parametros, base_legal } — o que muda na zona para um tipo de via; sem parâmetro, apaga
 *   GET    /api/cadastro/:ibge/zoneamento/atividades?sigla=   login · tabela de atividades (CNAE) da zona
 *   PUT    /api/cadastro/:ibge/zoneamento/atividades          admin · { sigla, atividades: [{ cnae, descricao, situacao, condicao }] } (troca a tabela toda)
 *   GET    /api/cadastro/:ibge/viabilidade/lote/:id?lotes=&cnae=   login · consulta de viabilidade do lote
 *   GET    /api/cadastro/:ibge/viabilidade/ponto?lat=&lon=&…       login · idem, para o lote que contém o ponto
 *   POST   /api/cadastro/:ibge/viabilidade/lote/:id/emitir    login · { lotes, cnae } → refaz a consulta, guarda e numera (F164)
 *   GET    /api/cadastro/:ibge/viabilidade/emitidas?q=        login · as 200 últimas; q: número (12 ou 12/2026), inscrição (a partir de 4 dígitos) ou código do lote
 *   GET    /api/cadastro/:ibge/viabilidade/emitida/:id        login · a consulta como foi emitida (migração 2026-12-30_edificacao_pessoas_consultas.sql)
 *
 * Os polígonos das zonas são a camada "zonas" das rotas gerais do cadastro (routes/cadastro.js), com histórico.
 * A zona do lote é a que cobre a maior parte da sua área (medida no plano UTM); as demais vêm listadas com a sua parcela.
 * Testada: campo "Testada principal (m)" do BIC do lote, se preenchido; senão, estimada pela geometria (projeção do
 * contorno de frente no eixo de logradouro mais próximo, a até 40 m). Tabelas: migração 2026-12-19_zoneamento_viabilidade.sql.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const M = require('../cadastroMemorial');
const V = require('../viabilidade');

const corpoGrande = express.json({ limit: '1mb' });
function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"(cfg_vias|cad_zona_vias)"/.test(e.message || '')) return res.status(503).json({ erro: 'os parâmetros por tipo de via ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cad_zona/.test(e.message || '')) return res.status(503).json({ erro: 'o zoneamento ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cad_consultas_previas"/.test(e.message || '')) return res.status(503).json({ erro: 'o registro das consultas emitidas ainda não foi habilitado neste ambiente', habilitado: false });
  console.error('[viabilidade]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a consulta de viabilidade' });
}
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}
const r2 = v => Math.round(Number(v) * 100) / 100;

/* ── tipo da via (F161) ─────────────────────────────────────────────────── */
/** o que está configurado: { campo, regras: [{ sigla, classe, parametros, base_legal }] }; null sem a migração */
async function viasDe(ibge) {
  try {
    const [c, r] = await Promise.all([db.query('SELECT campo FROM cfg_vias WHERE cod_ibge = $1', [ibge]), db.query('SELECT sigla, classe, parametros, base_legal FROM cad_zona_vias WHERE cod_ibge = $1 ORDER BY sigla, classe', [ibge])]);
    return { campo: c.rows[0] ? c.rows[0].campo : null, regras: r.rows };
  } catch (e) { if (e.code === '42P01') return null; throw e; }
}
/** o tipo da via no eixo e, em SQL; campo já conferido com camposDaVia; $n: o parâmetro com o nome do atributo */
const classeSql = (campo, n) => `nullif(upper(btrim(regexp_replace(${campo.startsWith('atributos.') ? `e.atributos ->> $${n}::text` : 'e.tipo'}, '\\s+', ' ', 'g'))), '')`;
const parDaClasse = campo => (campo.startsWith('atributos.') ? [campo.slice(10)] : []);
async function camposDaVia(ibge) {
  const { rows } = await db.query(`SELECT DISTINCT k FROM cad_logradouros, LATERAL jsonb_object_keys(atributos) k WHERE cod_ibge = $1 ORDER BY k LIMIT 200`, [ibge]);
  return ['tipo'].concat(rows.map(r => 'atributos.' + r.k));
}
router.put('/:ibge/zoneamento/vias', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const campo = String((req.body || {}).campo || ''); if (campo && !(await camposDaVia(ibge)).includes(campo)) throw erroHttp(400, 'os logradouros não têm esse campo');
    if (campo) await db.query(`INSERT INTO cfg_vias (cod_ibge, campo, atualizado_por_email) VALUES ($1, $2, $3) ON CONFLICT (cod_ibge) DO UPDATE SET campo = excluded.campo, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [ibge, campo, req.usuario.email || null]);
    else await db.query('DELETE FROM cfg_vias WHERE cod_ibge = $1', [ibge]);
    res.json({ ok: true, campo: campo || null });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/zoneamento/regra-via', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const d = V.conferirVia(req.body);
    if (!Object.keys(d.parametros).length) { await db.query('DELETE FROM cad_zona_vias WHERE cod_ibge = $1 AND sigla = $2 AND classe = $3', [ibge, d.sigla, d.classe]); return res.json({ ok: true, sigla: d.sigla, classe: d.classe, apagada: true }); }
    await db.query(`INSERT INTO cad_zona_vias (cod_ibge, sigla, classe, parametros, base_legal, atualizado_por_email) VALUES ($1, $2, $3, $4::jsonb, $5, $6)
      ON CONFLICT (cod_ibge, sigla, classe) DO UPDATE SET parametros = excluded.parametros, base_legal = excluded.base_legal, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`,
      [ibge, d.sigla, d.classe, JSON.stringify(d.parametros), d.base_legal, req.usuario.email || null]);
    res.json({ ok: true, sigla: d.sigla, classe: d.classe, parametros: d.parametros });
  } catch (e) { falha(res, e); }
});
/** os logradouros a até 40 m do lote, do mais perto ao mais longe: [{ nome, classe, dist }] */
async function viasDoLote(ibge, id, epsg, campo) {
  const { rows } = await db.query(
    `SELECT nome, classe, min(dist)::float8 AS dist FROM (SELECT coalesce(e.nome, 'sem nome') AS nome, ${classeSql(campo, 4)} AS classe, extensions.ST_Distance(extensions.ST_Transform(e.geom, $3::int), extensions.ST_Transform(l.geom, $3::int)) AS dist
        FROM cad_logradouros e, cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2 AND e.cod_ibge = $1 AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0006)) x WHERE dist <= 40 GROUP BY nome, classe ORDER BY dist, nome`, [ibge, id, epsg, ...parDaClasse(campo)]);
  return rows;
}

/* ── regras das zonas ───────────────────────────────────────────────────── */
router.get('/:ibge/zoneamento/regras', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const [pol, reg, ati] = await Promise.all([
      db.query(`SELECT upper(btrim(sigla)) AS sigla, max(nome) AS nome, count(*)::int AS poligonos, sum(extensions.ST_Area(geom::extensions.geography)) AS area
                  FROM cad_zonas WHERE cod_ibge = $1 AND sigla IS NOT NULL GROUP BY 1`, [ibge]),
      db.query(`SELECT sigla, nome, parametros, base_legal, observacao, atualizado_por_email, atualizado_em FROM cad_zona_regras WHERE cod_ibge = $1`, [ibge]),
      db.query(`SELECT sigla, count(*)::int AS n FROM cad_zona_atividades WHERE cod_ibge = $1 GROUP BY sigla`, [ibge]),
    ]);
    const zonas = new Map();
    const z = s => { if (!zonas.has(s)) zonas.set(s, { sigla: s, nome: null, poligonos: 0, area_ha: null, regra: null, atividades: 0 }); return zonas.get(s); };
    pol.rows.forEach(p => Object.assign(z(p.sigla), { nome: p.nome, poligonos: p.poligonos, area_ha: Math.round(Number(p.area) / 100) / 100 }));
    reg.rows.forEach(r => { const o = z(r.sigla); o.nome = r.nome || o.nome; o.regra = { parametros: r.parametros || {}, base_legal: r.base_legal, observacao: r.observacao, atualizado_em: r.atualizado_em, atualizado_por: req.usuario.admin ? r.atualizado_por_email : undefined }; });
    ati.rows.forEach(a => { z(a.sigla).atividades = a.n; });
    const vias = await viasDe(ibge); let tipos = [];
    if (vias) {
      vias.regras.forEach(v => { const o = z(v.sigla); (o.vias = o.vias || []).push({ classe: v.classe, parametros: v.parametros || {}, base_legal: v.base_legal }); });
      if (vias.campo) tipos = (await db.query(`SELECT ${classeSql(vias.campo, 2)} AS classe, count(*)::int AS trechos FROM cad_logradouros e WHERE e.cod_ibge = $1 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 100`, [ibge, ...parDaClasse(vias.campo)])).rows.filter(t => t.classe);
    }
    res.set('Cache-Control', 'no-store').json({ habilitado: true, admin: !!req.usuario.admin, parametros: V.PARAMETROS, vias: vias && { campo: vias.campo, campos: req.usuario.admin ? await camposDaVia(ibge) : undefined, tipos }, zonas: [...zonas.values()].sort((a, b) => a.sigla.localeCompare(b.sigla, 'pt-BR')) });
  } catch (e) { falha(res, e); }
});

router.put('/:ibge/zoneamento/regra', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const d = V.conferirRegra(req.body);
    await db.query(
      `INSERT INTO cad_zona_regras (cod_ibge, sigla, nome, parametros, base_legal, observacao, atualizado_por_email)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
       ON CONFLICT (cod_ibge, sigla) DO UPDATE SET nome = excluded.nome, parametros = excluded.parametros, base_legal = excluded.base_legal, observacao = excluded.observacao,
                                                   atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`,
      [ibge, d.sigla, d.nome, JSON.stringify(d.parametros), d.base_legal, d.observacao, req.usuario.email || null]);
    res.json({ ok: true, sigla: d.sigla, parametros: d.parametros });
  } catch (e) { falha(res, e); }
});

router.delete('/:ibge/zoneamento/regra', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const sigla = V.siglaLimpa(req.query.sigla);
    const r = await transacao(async q => {
      const a = await q(`DELETE FROM cad_zona_atividades WHERE cod_ibge = $1 AND sigla = $2`, [ibge, sigla]);
      if ((await q(`SELECT to_regclass('public.cad_zona_vias') IS NOT NULL AS t`)).rows[0]?.t) await q(`DELETE FROM cad_zona_vias WHERE cod_ibge = $1 AND sigla = $2`, [ibge, sigla]);
      const b = await q(`DELETE FROM cad_zona_regras WHERE cod_ibge = $1 AND sigla = $2 RETURNING id`, [ibge, sigla]);
      return { regra: b.rows.length, atividades: a.rowCount || 0 };
    });
    if (!r.regra && !r.atividades) return res.status(404).json({ erro: 'a zona ' + sigla + ' não tem regra cadastrada' });
    res.json({ excluida: sigla, atividades_excluidas: r.atividades });
  } catch (e) { falha(res, e); }
});

router.get('/:ibge/zoneamento/atividades', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const sigla = V.siglaLimpa(req.query.sigla);
    const r = await db.query(`SELECT cnae, descricao, situacao, condicao FROM cad_zona_atividades WHERE cod_ibge = $1 AND sigla = $2 ORDER BY cnae`, [ibge, sigla]);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, sigla, atividades: r.rows });
  } catch (e) { falha(res, e); }
});

router.put('/:ibge/zoneamento/atividades', exigirAdmin, corpoGrande, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const sigla = V.siglaLimpa(req.body && req.body.sigla), lista = V.conferirAtividades(req.body && req.body.atividades);
    await transacao(async q => {
      await q(`DELETE FROM cad_zona_atividades WHERE cod_ibge = $1 AND sigla = $2`, [ibge, sigla]);
      if (lista.length) await q(
        `INSERT INTO cad_zona_atividades (cod_ibge, sigla, cnae, descricao, situacao, condicao)
         SELECT $1, $2, x.cnae, x.descricao, x.situacao, x.condicao FROM jsonb_to_recordset($3::jsonb) AS x(cnae text, descricao text, situacao text, condicao text)`, [ibge, sigla, JSON.stringify(lista)]);
    });
    res.json({ ok: true, sigla, atividades: lista.length });
  } catch (e) { falha(res, e); }
});

/* ── consulta de viabilidade de um lote ─────────────────────────────────── */
async function consultar(ibge, id, query) {
  const lt = await db.query(
    `SELECT l.id, l.inscricao, l.cod_lote, extensions.ST_X(c.p) AS lon, extensions.ST_Y(c.p) AS lat
       FROM cad_lotes l, LATERAL (SELECT extensions.ST_PointOnSurface(l.geom) AS p) c WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, id]);
  const l = lt.rows[0]; if (!l) throw erroHttp(404, 'lote não encontrado');
  const utm = M.fusoUTM(Number(l.lon), Number(l.lat)); if (!utm) throw erroHttp(422, 'lote fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)');
  // pedidos opcionais: número de lotes pretendido e atividades
  let n = null;
  if (query.lotes != null && query.lotes !== '') { n = Number(query.lotes); if (!(Number.isInteger(n) && n >= 2 && n <= V.MAX_LOTES_PRETENDIDOS)) throw erroHttp(400, 'número de lotes pretendido inválido (de 2 a ' + V.MAX_LOTES_PRETENDIDOS + ')'); }
  const pedidos = String(query.cnae || '').split(',').map(s => s.trim()).filter(Boolean);
  if (pedidos.length > V.MAX_CONSULTA_CNAE) throw erroHttp(400, 'consulte até ' + V.MAX_CONSULTA_CNAE + ' atividades por vez');
  const cnaes = pedidos.map(c => { const x = V.cnaeLimpo(c); if (!x || x.length !== 7) throw erroHttp(400, 'código CNAE inválido: ' + c.slice(0, 20) + ' (informe a subclasse, com 7 dígitos)'); return x; });

  const med = await db.query(
    `SELECT extensions.ST_Area(extensions.ST_Transform(l.geom, $3::int)) AS area, extensions.ST_Perimeter(extensions.ST_Transform(l.geom, $3::int)) AS perimetro,
            extensions.ST_AsGeoJSON(l.geom, 8)::json AS geometria
       FROM cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2`, [ibge, id, utm.epsg]);
  const area = Number(med.rows[0].area);
  const zs = await db.query(
    `SELECT upper(btrim(z.sigla)) AS sigla, max(z.nome) AS nome,
            sum(extensions.ST_Area(extensions.ST_Intersection(extensions.ST_Transform(z.geom, $3::int), extensions.ST_Transform(l.geom, $3::int)))) AS area
       FROM cad_zonas z, cad_lotes l
      WHERE l.cod_ibge = $1 AND l.id = $2 AND z.cod_ibge = $1 AND z.sigla IS NOT NULL AND z.geom OPERATOR(extensions.&&) l.geom AND extensions.ST_Intersects(z.geom, l.geom)
      GROUP BY 1 ORDER BY 3 DESC`, [ibge, id, utm.epsg]);
  const zonas = zs.rows.map(z => ({ sigla: z.sigla, nome: z.nome, area_m2: r2(z.area), pct: area > 0 ? Math.round(Number(z.area) / area * 1000) / 10 : 0 })).filter(z => z.area_m2 >= 0.01);
  const avisos = [];
  const coberto = zonas.reduce((s, z) => s + z.area_m2, 0);
  if (!zonas.length) avisos.push('O lote não está dentro de nenhuma zona cadastrada.');
  else {
    if (zonas.length > 1) avisos.push('O lote está em mais de uma zona. A consulta usa a zona que cobre a maior parte do lote (' + zonas[0].sigla + ', ' + String(zonas[0].pct).replace('.', ',') + '%); a lei municipal define qual regra vale em cada caso.');
    if (area - coberto > Math.max(0.5, area * 0.005)) avisos.push('Parte do lote (' + String(r2(area - coberto)).replace('.', ',') + ' m²) está fora das zonas cadastradas.');
  }
  const principal = zonas[0] || null;
  let regra = null, tabela = [];
  if (principal) {
    const [rg, at] = await Promise.all([
      db.query(`SELECT nome, parametros, base_legal, observacao FROM cad_zona_regras WHERE cod_ibge = $1 AND sigla = $2`, [ibge, principal.sigla]),
      cnaes.length ? db.query(`SELECT cnae, descricao, situacao, condicao FROM cad_zona_atividades WHERE cod_ibge = $1 AND sigla = $2`, [ibge, principal.sigla]) : { rows: [] },
    ]);
    regra = rg.rows[0] || null; tabela = at.rows;
  }
  // testada: BIC, se houver; senão, geometria
  let testada = { valor_m: null, origem: null, logradouro: null };
  try {
    const b = await db.query(
      `SELECT b.valores->>'testada_principal_m' AS t FROM cad_bic b
        WHERE b.cod_ibge = $1 AND b.entidade = 'lote' AND b.feicao_id = $2
          AND EXISTS (SELECT 1 FROM cad_bic_campos c WHERE c.cod_ibge = $1 AND c.entidade = 'lote' AND c.chave = 'testada_principal_m' AND c.ativo AND NOT c.sensivel)`, [ibge, id]);
    const t = b.rows[0] ? Number(b.rows[0].t) : NaN;
    if (t > 0) testada = { valor_m: r2(t), origem: 'bic', logradouro: null };
  } catch (e) { if (!(e && e.code === '42P01')) throw e; }
  if (testada.valor_m == null) {
    const g = await db.query(
      `WITH l AS (SELECT geom, extensions.ST_Transform(geom, $3::int) AS u FROM cad_lotes WHERE cod_ibge = $1 AND id = $2),
            perto AS (SELECT e.nome, extensions.ST_Transform(e.geom, $3::int) AS g FROM cad_logradouros e, l
                       WHERE e.cod_ibge = $1 AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(l.geom, 0.0006)),
            n AS (SELECT p.nome FROM perto p, l ORDER BY extensions.ST_Distance(p.g, l.u) LIMIT 1),
            -- os trechos de mesmo nome são emendados, para a frente de um lote não ser cortada na emenda de dois trechos
            m AS (SELECT n.nome, d.geom AS linha FROM n, LATERAL extensions.ST_Dump(extensions.ST_LineMerge(
                         (SELECT extensions.ST_Collect(p.g) FROM perto p WHERE p.nome IS NOT DISTINCT FROM n.nome))) d),
            r AS (SELECT m.nome, m.linha, extensions.ST_Distance(m.linha, l.u) AS dist FROM m, l ORDER BY dist LIMIT 1)
       SELECT r.nome, r.dist, (max(extensions.ST_LineLocatePoint(r.linha, p.geom)) - min(extensions.ST_LineLocatePoint(r.linha, p.geom))) * extensions.ST_Length(r.linha) AS testada
         FROM r, l, LATERAL extensions.ST_DumpPoints(extensions.ST_Intersection(extensions.ST_Boundary(l.u), extensions.ST_Buffer(r.linha, r.dist + 5))) p
        WHERE r.dist <= 40 GROUP BY r.nome, r.dist, r.linha`, [ibge, id, utm.epsg]);
    if (g.rows[0] && Number(g.rows[0].testada) > 0.5) testada = { valor_m: r2(g.rows[0].testada), origem: 'geometria', logradouro: g.rows[0].nome || null };
  }
  if (testada.origem === 'geometria') avisos.push('A testada foi estimada pela geometria (projeção da frente do lote no eixo do logradouro mais próximo). Preencha a “Testada principal” no BIC do lote para usar a medida oficial.');
  if (testada.valor_m == null) avisos.push('Não foi possível obter a testada do lote: o que depende dela fica sem avaliação.');
  // edificações já cadastradas no lote
  let existentes = null;
  try {
    const e = await db.query(
      `SELECT count(*)::int AS n, coalesce(sum(a.m2), 0) AS projecao, coalesce(sum(a.m2 * coalesce(nullif(e.pavimentos, '')::int, 1)), 0) AS construida, max(nullif(e.pavimentos, '')::int) AS pavimentos
         FROM cad_edificacoes e, cad_lotes l, LATERAL (SELECT extensions.ST_Area(extensions.ST_Transform(e.geom, $3::int)) AS m2) a
        WHERE l.cod_ibge = $1 AND l.id = $2 AND e.cod_ibge = $1 AND e.geom OPERATOR(extensions.&&) l.geom AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom))`, [ibge, id, utm.epsg]);
    existentes = { quantidade: e.rows[0].n, projecao: Number(e.rows[0].projecao), construida: Number(e.rows[0].construida), pavimentos: e.rows[0].pavimentos == null ? null : Number(e.rows[0].pavimentos) };
  } catch (e) { if (!(e && e.code === '42P01')) throw e; }
  // o tipo da via da frente (o logradouro mais perto) pode mudar parâmetros da zona
  let via = null, daVia = {};
  const cfg = principal ? await viasDe(ibge) : null;
  if (cfg && cfg.campo) {
    const vs = await viasDoLote(ibge, id, utm.epsg, cfg.campo), regraDa = c => cfg.regras.find(x => x.sigla === principal.sigla && x.classe === c);
    if (!vs.length) { if (cfg.regras.some(x => x.sigla === principal.sigla)) avisos.push('Nenhum logradouro a até 40 m do lote: os parâmetros que dependem do tipo da via não foram aplicados.'); }
    else {
      const rv = regraDa(vs[0].classe); daVia = rv ? rv.parametros || {} : {};
      via = { nome: vs[0].nome, classe: vs[0].classe, parametros: Object.keys(daVia), base_legal: rv ? rv.base_legal : null };
      // esquina: outro logradouro quase à mesma distância, de um tipo com outra regra
      const outra = vs.find(v => v.nome !== vs[0].nome && v.dist <= vs[0].dist * 1.5 + 2 && (regraDa(v.classe) || rv) && v.classe !== vs[0].classe);
      if (outra) avisos.push('O lote pode ter frente também para ' + outra.nome + ' (' + (outra.classe || 'tipo de via não informado') + '), com outros parâmetros. A consulta usa a via mais próxima, ' + vs[0].nome + '; a lei municipal define qual vale na esquina.');
    }
  }
  const temRegra = !!regra || Object.keys(daVia).length > 0;
  if (principal && !temRegra) avisos.push('A zona ' + principal.sigla + ' ainda não tem parâmetros cadastrados: a consulta mostra só as medidas do lote.');
  const p = Object.assign({}, regra && regra.parametros, daVia), lote = { area, testada: testada.valor_m };
  const atividades = cnaes.map(c => {
    const r = principal ? V.regraDaAtividade(tabela, c) : null;
    return { cnae: c, cnae_formatado: V.cnaeFormatado(c), situacao: r ? r.situacao : 'nao_previsto', regra_cnae: r ? V.cnaeFormatado(r.cnae) : null, descricao_na_tabela: r ? r.descricao : null, condicao: r ? r.condicao : null };
  });
  if (cnaes.length && principal && !tabela.length) avisos.push('A zona ' + principal.sigla + ' ainda não tem tabela de atividades cadastrada.');
  let quadra = null;
  try { const q = await db.query(`SELECT q.nome FROM cad_quadras q, cad_lotes l WHERE l.cod_ibge = $1 AND l.id = $2 AND q.cod_ibge = $1 AND extensions.ST_Contains(q.geom, extensions.ST_PointOnSurface(l.geom)) ORDER BY extensions.ST_Area(q.geom) LIMIT 1`, [ibge, id]); quadra = q.rows[0] ? q.rows[0].nome : null; } catch (_) {}
  let municipio = null;
  try { const mu = await db.query('SELECT nome FROM municipios WHERE cod_ibge = $1', [ibge]); municipio = mu.rows[0] ? mu.rows[0].nome : null; } catch (_) {}
  return {
    habilitado: true, emitida_em: new Date().toISOString(), municipio: { cod_ibge: ibge, nome: municipio, uf: String(ibge).startsWith('43') ? 'RS' : null },
    lote: { id: Number(l.id), cod_lote: l.cod_lote, inscricao: l.inscricao, quadra, area_m2: r2(area), perimetro_m: r2(med.rows[0].perimetro), lat: Number(l.lat), lon: Number(l.lon), geometria: med.rows[0].geometria },
    src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S' },
    zonas, zona: principal ? { sigla: principal.sigla, nome: (regra && regra.nome) || principal.nome, regra_cadastrada: temRegra, parametros: p, base_legal: regra ? regra.base_legal : null, observacao: regra ? regra.observacao : null } : null,
    parametros: V.PARAMETROS, via, testada,
    edificacoes: existentes ? { quantidade: existentes.quantidade, projecao_m2: r2(existentes.projecao), construida_estimada_m2: r2(existentes.construida) } : null,
    edificacao: principal && temRegra ? V.avaliarEdificacao(lote, existentes, p) : null,
    parcelamento: principal && temRegra ? V.avaliarParcelamento(lote, p, n) : null,
    atividades, avisos,
  };
}

router.get('/:ibge/viabilidade/lote/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10); if (!(id > 0)) return res.status(400).json({ erro: 'lote inválido' });
  try { res.set('Cache-Control', 'no-store').json(await consultar(ibge, id, req.query)); } catch (e) { falha(res, e); }
});
router.get('/:ibge/viabilidade/ponto', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (req.query.lat == null || req.query.lon == null || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return res.status(400).json({ erro: 'informe o ponto (lat e lon)' });
  try {
    const r = await db.query(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND extensions.ST_Intersects(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2::float8, $3::float8), 4674)) ORDER BY extensions.ST_Area(geom) LIMIT 1`, [ibge, lon, lat]);
    if (!r.rows[0]) return res.status(404).json({ erro: 'nenhum lote do cadastro neste ponto' });
    res.set('Cache-Control', 'no-store').json(await consultar(ibge, Number(r.rows[0].id), req.query));
  } catch (e) { falha(res, e); }
});

/* ── consultas prévias emitidas: número por ano e o resultado como saiu ─── */
const NUM = "numero || '/' || ano";
router.post('/:ibge/viabilidade/lote/:id/emitir', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = parseInt(req.params.id, 10); if (!(id > 0)) return res.status(400).json({ erro: 'lote inválido' });
  try {
    const dados = await consultar(ibge, id, req.body || {}), por = req.usuario.email ? String(req.usuario.email).toLowerCase() : null;
    const r = await transacao(async q => {
      await q(`SELECT pg_advisory_xact_lock(hashtext('cad_consultas_previas'), $1::int)`, [ibge]);          // uma emissão por vez no município: a numeração não repete nem pula
      const { rows } = await q(`INSERT INTO cad_consultas_previas (cod_ibge, ano, numero, lote_id, inscricao, dados, emitida_por_email, emitida_em)
        SELECT $1::int, a.ano, coalesce((SELECT max(numero) FROM cad_consultas_previas c WHERE c.cod_ibge = $1::int AND c.ano = a.ano), 0) + 1, $2::bigint, $3, $4::jsonb, $5, $6::timestamptz
          FROM (SELECT extract(year FROM $6::timestamptz AT TIME ZONE 'America/Sao_Paulo')::int AS ano) a RETURNING id, ${NUM} AS numero`, [ibge, id, dados.lote.inscricao, JSON.stringify(dados), por, dados.emitida_em]);
      return rows[0];
    });
    res.status(201).json(Object.assign(dados, { emissao: { id: Number(r.id), numero: r.numero, por } }));
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/viabilidade/emitidas', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const q = String(req.query.q || '').trim().slice(0, 60), m = /^(\d{1,9})(?:\/(\d{4}))?$/.exec(q);
  try {
    const { rows } = await db.query(`SELECT id, ${NUM} AS numero, lote_id, inscricao, dados->'lote'->>'cod_lote' AS cod_lote, dados->'lote'->>'quadra' AS quadra, dados->'zona'->>'sigla' AS zona, emitida_por_email, emitida_em FROM cad_consultas_previas
        WHERE cod_ibge = $1 AND ($2 = '' OR (numero = $3::int AND ($4::int IS NULL OR ano = $4::int)) OR (length($2) > 3 AND left(inscricao, length($2)) = $2) OR lower(dados->'lote'->>'cod_lote') = lower($2)) ORDER BY ano DESC, numero DESC LIMIT 200`, [ibge, q, m ? m[1] : null, m && m[2] ? m[2] : null]);
    res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => Object.assign(r, { id: Number(r.id), lote_id: Number(r.lote_id) })) });
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/viabilidade/emitida/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  if (!/^[1-9]\d{0,14}$/.test(req.params.id)) return res.status(400).json({ erro: 'consulta inválida' });
  try {
    const { rows: [r] } = await db.query(`SELECT id, ${NUM} AS numero, emitida_por_email AS por, dados FROM cad_consultas_previas WHERE cod_ibge = $1 AND id = $2`, [ibge, req.params.id]);
    if (!r) throw erroHttp(404, 'consulta não encontrada');
    res.set('Cache-Control', 'no-store').json(Object.assign(r.dados, { emissao: { id: Number(r.id), numero: r.numero, por: r.por } }));
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports._consultar = consultar;                // usado pela API de integração (routes/integracao.js)

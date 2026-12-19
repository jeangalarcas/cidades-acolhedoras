/**
 * SGA — Numeração predial (server/routes/numeracao.js)
 *
 *   GET    /api/cadastro/:ibge/numeracao/eixo?lat=&lon=&alcance=   login · o logradouro mais perto do ponto, seu eixo contínuo e os
 *                                                                  lotes de frente para ele (lado, posição e testada ao longo do eixo)
 *   POST   /api/cadastro/:ibge/numeracao/medir                     login · { eixo, ponto:[lon,lat] } — mede, contra o eixo, o lote que
 *                                                                  contém o ponto (para incluir um lote pelo mapa)
 *   GET    /api/cadastro/:ibge/numeracoes                          login · numerações salvas
 *   GET    /api/cadastro/:ibge/numeracao/:nid                      login · uma numeração salva, com o número atual do cadastro para comparar
 *   POST   /api/cadastro/:ibge/numeracoes                          admin · salva a numeração definida na tela (não altera o cadastro)
 *   DELETE /api/cadastro/:ibge/numeracao/:nid                      admin
 *   POST   /api/cadastro/:ibge/numeracao/:nid/aplicar              admin · { motivo } — grava no cadastro os números da numeração salva
 *   POST   /api/cadastro/:ibge/numeracao/:nid/desfazer             admin · { motivo } — volta ao que havia antes da última aplicação
 *
 * COMO OS LOTES SÃO IDENTIFICADOS (tudo medido em metros, no plano UTM SIRGAS 2000 do fuso do ponto):
 *   1. Entram os lotes a até `alcance` metros do eixo (padrão 25 m) cuja ligação até o eixo, tirada em frente ao meio da testada,
 *      não cruza outro lote (lote de frente; os de fundo ficam de fora).
 *   2. O lado (esquerdo ou direito) é o do ponto interno do lote em relação ao sentido do eixo, de A para B.
 *   3. A testada é a projeção, sobre o eixo, da parte do contorno do lote que fica nos primeiros 5 m a partir da frente.
 *   4. Lote além da ponta do eixo vem marcado (ponta); lote que também está de frente para outro logradouro (a até 6 m além da
 *      distância que o separa deste eixo) vem marcado (esquina): quem decide é o usuário.
 * A numeração em si (lado par/ímpar, extremidade inicial, números iniciais) é montada na tela.
 * Sem a migração 2026-12-19_numeracao_predial.sql, salvar e listar respondem 503; gerar funciona.
 *
 * APLICAR AO CADASTRO: o número de cada lote vai para o campo "Número predial" do BIC do lote (só se o município tem esse
 * campo ativo, não restrito e de texto ou número; o sistema não cria o campo) e o de cada edificação para o número predial
 * dela. Só muda o que está diferente; tudo numa transação, com motivo, registrado no histórico do BIC e no do cadastro.
 * O que havia antes fica guardado na numeração, para o administrador poder desfazer.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const M = require('../cadastroMemorial');
const N = require('../numeracaoPredial');

const corpoGrande = express.json({ limit: '1mb' });

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v || '')) ? Number(v) : null);
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cad_numeracoes"/.test(e.message || ''))
    return res.status(503).json({ erro: 'salvar a numeração predial ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cad_(lotes|quadras|logradouros)"/.test(e.message || '')) return res.status(503).json({ erro: 'cadastro imobiliário ainda não instalado neste ambiente' });
  console.error('[numeracao]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a numeração predial' });
}
const r2 = v => Math.round(v * 100) / 100;

/** Mede lotes contra o eixo (GeoJSON LineString em UTM). modo: { alcance, nome } (automático) ou { ponto:[lon,lat] } (um lote). */
async function medirLotes(ibge, epsg, eixoUtm, modo) {
  const comp = N.comprimento(eixoUtm.coordinates);
  const p = [ibge, JSON.stringify(eixoUtm), epsg], n = v => { p.push(v); return '$' + p.length; };
  const alcance = modo.ponto ? 300 : modo.alcance;
  const graus = n((alcance + 15) / 90000), alc = n(alcance), faixa = n(N.FAIXA_FRENTE_M), delta = n(Math.min(0.5, 1 / comp)), nome = n(modo.nome == null ? null : modo.nome);
  const filtro = modo.ponto
    ? `AND extensions.ST_Intersects(l.geom, extensions.ST_SetSRID(extensions.ST_MakePoint(${n(modo.ponto[0])}::float8, ${n(modo.ponto[1])}::float8), 4674))`
    : `AND l.geom OPERATOR(extensions.&&) extensions.ST_Expand(extensions.ST_Transform(eixo.g, 4674), ${graus}::float8)
       AND extensions.ST_DWithin(extensions.ST_Transform(l.geom, $3::int), eixo.g, ${alc}::float8)`;
  const r = await db.query(
    `WITH eixo AS (SELECT extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($2), $3::int) AS g),
     cand AS (
       SELECT l.id, l.inscricao, l.cod_lote, l.geom, extensions.ST_Transform(l.geom, $3::int) AS gu
         FROM cad_lotes l, eixo
        WHERE l.cod_ibge = $1 ${filtro}
        ORDER BY l.id LIMIT ${N.MAX_ITENS + 1}
     ),
     m AS (
       SELECT c.*, e.g AS eixo, extensions.ST_Distance(c.gu, e.g) AS dist, extensions.ST_PointOnSurface(c.gu) AS pc
         FROM cand c, eixo e
     ),
     f AS (
       SELECT m.*, extensions.ST_LineLocatePoint(m.eixo, m.pc) AS fc, t.f1, t.f2
         FROM m, LATERAL (
           SELECT min(extensions.ST_LineLocatePoint(m.eixo, q.geom)) AS f1, max(extensions.ST_LineLocatePoint(m.eixo, q.geom)) AS f2
             FROM extensions.ST_DumpPoints(extensions.ST_Intersection(extensions.ST_Boundary(m.gu), extensions.ST_Buffer(m.eixo, m.dist + ${faixa}::float8))) q
         ) t
     ),
     v AS (   -- visada: do lote até o ponto do eixo em frente ao MEIO da sua testada (pelo canto, a linha correria na divisa entre dois vizinhos e não acusaria o lote da frente)
       SELECT f.*, extensions.ST_ShortestLine(f.gu, extensions.ST_LineInterpolatePoint(f.eixo, (coalesce(f.f1, f.fc) + coalesce(f.f2, f.fc)) / 2)) AS visada FROM f
     )
     SELECT f.id, f.inscricao, f.cod_lote, f.dist, f.f1, f.f2, f.fc,
            extensions.ST_X(f.pc) AS cx, extensions.ST_Y(f.pc) AS cy,
            extensions.ST_X(d.p1) AS x1, extensions.ST_Y(d.p1) AS y1, extensions.ST_X(d.p2) AS x2, extensions.ST_Y(d.p2) AS y2,
            NOT EXISTS (SELECT 1 FROM cad_lotes o
                         WHERE o.cod_ibge = $1 AND o.id <> f.id AND o.geom OPERATOR(extensions.&&) extensions.ST_Transform(f.visada, 4674)
                           AND extensions.ST_Length(extensions.ST_Intersection(extensions.ST_Transform(o.geom, $3::int), f.visada)) > 0.5) AS livre,
            EXISTS (SELECT 1 FROM cad_logradouros o
                     WHERE o.cod_ibge = $1 AND o.nome IS DISTINCT FROM ${nome}::text AND o.geom OPERATOR(extensions.&&) extensions.ST_Expand(f.geom, ${graus}::float8)
                       AND extensions.ST_DWithin(extensions.ST_Transform(o.geom, $3::int), f.gu, least(f.dist + 6, ${alc}::float8))) AS esquina,
            extensions.ST_AsGeoJSON(f.geom, 7)::json AS geometria
       FROM v f, LATERAL (SELECT extensions.ST_LineInterpolatePoint(f.eixo, greatest(f.fc - ${delta}::float8, 0)) AS p1,
                               extensions.ST_LineInterpolatePoint(f.eixo, least(f.fc + ${delta}::float8, 1)) AS p2) d
      ORDER BY f.f1, f.id`, p);
  const limite = r.rows.length > N.MAX_ITENS;
  const lotes = r.rows.slice(0, N.MAX_ITENS).filter(x => modo.ponto || x.livre).map(x => {
    const f1 = x.f1 == null ? Number(x.fc) : Number(x.f1), f2 = x.f2 == null ? Number(x.fc) : Number(x.f2);
    const cruz = (Number(x.x2) - Number(x.x1)) * (Number(x.cy) - Number(x.y1)) - (Number(x.y2) - Number(x.y1)) * (Number(x.cx) - Number(x.x1));
    const d1 = f1 * comp, d2 = f2 * comp;
    return { id: Number(x.id), inscricao: x.inscricao, cod_lote: x.cod_lote, lado: cruz > 0 ? 'E' : 'D', d1: r2(d1), d2: r2(d2), dist: r2(Number(x.dist)),
             esquina: !!x.esquina, ponta: d2 - d1 < 0.5 && (f2 < 1e-6 || f1 > 1 - 1e-6), geometria: x.geometria };
  });
  await juntarEdificacoes(ibge, lotes);
  return { lotes, limite, comprimento: comp };
}
/** Põe em cada lote as suas edificações (unidades): id, unidade, inscrição e o número predial que consta hoje. Sem a tabela, fica vazio. */
async function juntarEdificacoes(ibge, lotes) {
  lotes.forEach(l => { l.edificacoes = []; });
  if (!lotes.length) return;
  try {
    const r = await db.query(
      `SELECT l.id AS lote_id, e.id, e.unidade, e.inscricao, e.numero_predial, e.situacao
         FROM cad_lotes l JOIN cad_edificacoes e ON e.cod_ibge = l.cod_ibge AND e.geom OPERATOR(extensions.&&) l.geom
              AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom))
        WHERE l.cod_ibge = $1 AND l.id = ANY($2::bigint[])
        ORDER BY l.id, e.unidade NULLS LAST, e.id`, [ibge, lotes.map(l => l.id)]);
    const por = new Map(lotes.map(l => [l.id, l]));
    r.rows.forEach(x => { const l = por.get(Number(x.lote_id)); if (l && l.edificacoes.length < N.MAX_EDIF_POR_LOTE) l.edificacoes.push({ id: Number(x.id), unidade: x.unidade, inscricao: x.inscricao, numero_predial: x.numero_predial, situacao: x.situacao }); });
  } catch (e) { if (!(e && e.code === '42P01')) throw e; }
}

/* GET /:ibge/numeracao/eixo?lat=&lon=&alcance= */
router.get('/:ibge/numeracao/eixo', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || req.query.lat == null || req.query.lon == null) return res.status(400).json({ erro: 'informe o ponto (lat e lon)' });
  const alcance = req.query.alcance == null || req.query.alcance === '' ? N.ALCANCE_PADRAO_M : Number(req.query.alcance);
  if (!(alcance >= N.ALCANCE_MIN_M && alcance <= N.ALCANCE_MAX_M)) return res.status(400).json({ erro: 'alcance entre ' + N.ALCANCE_MIN_M + ' e ' + N.ALCANCE_MAX_M + ' metros' });
  const utm = M.fusoUTM(lon, lat);
  if (!utm) return res.status(422).json({ erro: 'ponto fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });
  try {
    const perto = await db.query(
      `SELECT e.id, e.nome, e.tipo, extensions.ST_Distance(extensions.ST_Transform(e.geom, $4::int), extensions.ST_Transform(pt.g, $4::int)) AS dist,
              extensions.ST_X(extensions.ST_Transform(pt.g, $4::int)) AS px, extensions.ST_Y(extensions.ST_Transform(pt.g, $4::int)) AS py
         FROM cad_logradouros e, (SELECT extensions.ST_SetSRID(extensions.ST_MakePoint($2::float8, $3::float8), 4674) AS g) pt
        WHERE e.cod_ibge = $1 AND e.geom OPERATOR(extensions.&&) extensions.ST_Expand(pt.g, 0.0008)
        ORDER BY dist LIMIT 1`, [ibge, lon, lat, utm.epsg]);
    const s = perto.rows[0];
    if (!s || Number(s.dist) > N.BUSCA_EIXO_M) return res.status(404).json({ erro: 'nenhum eixo de logradouro a até ' + N.BUSCA_EIXO_M + ' m do ponto clicado' });
    // trechos do mesmo nome que formam um conjunto contínuo com o trecho clicado (sem nome: só o próprio trecho)
    const tr = await db.query(
      `WITH s AS (SELECT id, extensions.ST_Transform(geom, $3::int) AS g FROM cad_logradouros
                   WHERE cod_ibge = $1 AND (id = $2::bigint OR ($4::text IS NOT NULL AND nome = $4::text))),
            c AS (SELECT id, g, extensions.ST_ClusterDBSCAN(g, $5::float8, 1) OVER () AS k FROM s),
            meu AS (SELECT k FROM c WHERE id = $2::bigint)
       SELECT (SELECT count(*) FROM c)::int AS total, (SELECT count(*) FROM c, meu WHERE c.k = meu.k)::int AS no_conjunto,
              (SELECT json_agg(extensions.ST_AsGeoJSON(d.geom, 3)::json)
                 FROM (SELECT (extensions.ST_Dump(extensions.ST_LineMerge(extensions.ST_Union(c.g)))).geom FROM c, meu WHERE c.k = meu.k) d) AS linhas`,
      [ibge, s.id, utm.epsg, s.nome, N.TOL_EMENDA_M]);
    const linhas = ((tr.rows[0] && tr.rows[0].linhas) || []).filter(g => g && g.type === 'LineString').map(g => g.coordinates);
    if (!linhas.length) return res.status(422).json({ erro: 'logradouro sem geometria de linha' });
    // a linha mais perto do clique é a que dá a partida ao eixo
    const px = Number(s.px), py = Number(s.py);
    const dSeg = (a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], q = vx * vx + vy * vy, t = q ? Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / q)) : 0; return Math.hypot(px - a[0] - t * vx, py - a[1] - t * vy); };
    let ini = 0, melhor = Infinity;
    linhas.forEach((l, i) => { for (let k = 1; k < l.length; k++) { const d = dSeg(l[k - 1], l[k]); if (d < melhor) { melhor = d; ini = i; } } });
    const enc = N.encadear(linhas, N.TOL_EMENDA_M, ini);
    const eixoUtm = { type: 'LineString', coordinates: enc.linha };
    const [geo, med] = await Promise.all([
      db.query(`SELECT extensions.ST_AsGeoJSON(extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($1), $2::int), 4674), 8)::json AS g`, [JSON.stringify(eixoUtm), utm.epsg]),
      medirLotes(ibge, utm.epsg, eixoUtm, { alcance, nome: s.nome }),
    ]);
    const eixo = geo.rows[0].g;
    res.json({
      logradouro: { nome: s.nome || null, tipo: s.tipo || null, id_trecho: Number(s.id) },
      trechos: { no_local: Number(tr.rows[0].no_conjunto), fora_do_eixo: enc.fora, mesmo_nome_em_outro_local: Number(tr.rows[0].total) - Number(tr.rows[0].no_conjunto) },   // fora_do_eixo: linhas que não emendam (ramal, pista paralela)
      comprimento_m: r2(enc.comprimento), eixo, extremidades: { A: eixo.coordinates[0], B: eixo.coordinates[eixo.coordinates.length - 1] },
      src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S' }, alcance_m: alcance, faixa_frente_m: N.FAIXA_FRENTE_M,
      lotes: med.lotes, limite: med.limite,
    });
  } catch (e) { falha(res, e); }
});

/* POST /:ibge/numeracao/medir — { eixo: LineString (SIRGAS 2000, graus), ponto: [lon, lat] } */
router.post('/:ibge/numeracao/medir', exigirLogin, corpoGrande, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const b = req.body || {}, c = b.eixo && b.eixo.type === 'LineString' && Array.isArray(b.eixo.coordinates) ? b.eixo.coordinates : null, pt = b.ponto;
  const ok = q => Array.isArray(q) && typeof q[0] === 'number' && typeof q[1] === 'number' && Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90;
  if (!c || c.length < 2 || c.length > 20000 || !c.every(ok)) return res.status(400).json({ erro: 'eixo inválido' });
  if (!ok(pt)) return res.status(400).json({ erro: 'ponto inválido' });
  const utm = M.fusoUTM(c[0][0], c[0][1]);
  if (!utm) return res.status(422).json({ erro: 'eixo fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)' });
  try {
    const g = await db.query(`SELECT extensions.ST_AsGeoJSON(extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($1), 4674), $2::int), 3)::json AS g`,
      [JSON.stringify({ type: 'LineString', coordinates: c.map(q => [q[0], q[1]]) }), utm.epsg]);
    const med = await medirLotes(ibge, utm.epsg, g.rows[0].g, { ponto: [pt[0], pt[1]], nome: typeof b.nome === 'string' ? b.nome.slice(0, 160) : null });
    if (!med.lotes.length) return res.status(404).json({ erro: 'nenhum lote do cadastro neste ponto' });
    if (med.lotes[0].dist > 300) return res.status(422).json({ erro: 'esse lote fica a mais de 300 m do eixo' });
    res.json({ lote: med.lotes[0], comprimento_m: r2(med.comprimento) });
  } catch (e) { falha(res, e); }
});

/* GET /:ibge/numeracoes */
router.get('/:ibge/numeracoes', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const r = await db.query(
      `SELECT id, logradouro, tipo, comprimento_m, qtd_itens, observacao, criado_por_email, criado_em, parametros->'aplicada'->>'em' AS aplicada_em
         FROM cad_numeracoes WHERE cod_ibge = $1 ORDER BY criado_em DESC, id DESC LIMIT 300`, [ibge]);
    res.json({ habilitado: true, numeracoes: r.rows.map(x => ({ id: Number(x.id), logradouro: x.logradouro, tipo: x.tipo, comprimento_m: Number(x.comprimento_m), qtd_itens: x.qtd_itens,
      observacao: x.observacao, criado_por: x.criado_por_email, criado_em: x.criado_em, aplicada_em: x.aplicada_em || null })) });
  } catch (e) { falha(res, e); }
});

/** Número que consta hoje no cadastro: campo "Número predial" do BIC do lote, se o município o usa e ele não é restrito. */
async function numerosAtuais(ibge, ids) {
  if (!ids.length) return { campo: false, valores: new Map() };
  try {
    const c = await db.query(`SELECT 1 FROM cad_bic_campos WHERE cod_ibge = $1 AND entidade = 'lote' AND chave = 'numero_predial' AND ativo AND NOT sensivel LIMIT 1`, [ibge]);
    if (!c.rows.length) return { campo: false, valores: new Map() };
    const r = await db.query(`SELECT feicao_id, valores->>'numero_predial' AS n FROM cad_bic WHERE cod_ibge = $1 AND entidade = 'lote' AND feicao_id = ANY($2::bigint[])`, [ibge, ids]);
    return { campo: true, valores: new Map(r.rows.filter(x => x.n != null && String(x.n).trim() !== '').map(x => [Number(x.feicao_id), String(x.n).trim()])) };
  } catch (e) { if (e && e.code === '42P01') return { campo: false, valores: new Map() }; throw e; }
}

/* GET /:ibge/numeracao/:nid — com a comparação contra o número atual do cadastro */
router.get('/:ibge/numeracao/:nid', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const nid = idDe(req.params.nid); if (!nid) return res.status(400).json({ erro: 'numeração inválida' });
  try {
    const r = await db.query(
      `SELECT id, logradouro, tipo, comprimento_m, extensions.ST_AsGeoJSON(eixo, 8)::json AS eixo, parametros, itens, excluidos, observacao, criado_por_email, criado_em
         FROM cad_numeracoes WHERE cod_ibge = $1 AND id = $2`, [ibge, nid]);
    const x = r.rows[0]; if (!x) return res.status(404).json({ erro: 'numeração não encontrada' });
    const itens = x.itens || [], ids = itens.map(i => Number(i.lote_id));
    const idsEd = itens.flatMap(i => (i.edificacoes || []).map(e => Number(e.id)));
    const [atuais, vivos, eds] = await Promise.all([
      numerosAtuais(ibge, ids),
      db.query(`SELECT id, extensions.ST_AsGeoJSON(geom, 7)::json AS g FROM cad_lotes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, ids]),
      idsEd.length ? db.query(`SELECT id, numero_predial FROM cad_edificacoes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, idsEd]).catch(e => { if (e && e.code === '42P01') return { rows: [] }; throw e; }) : { rows: [] },
    ]);
    const edAtual = new Map(eds.rows.map(e => [Number(e.id), e.numero_predial == null || String(e.numero_predial).trim() === '' ? null : String(e.numero_predial).trim()]));
    const resumoEd = { iguais: 0, diferentes: 0, sem_numero_atual: 0, edificacao_retirada: 0 };
    const compararEd = e => {
      const id = Number(e.id), existe = edAtual.has(id), atual = existe ? edAtual.get(id) : null;
      const situacao = !existe ? 'edificacao_retirada' : atual == null ? 'sem_numero_atual' : (/^\d+$/.test(atual) && parseInt(atual, 10) === Number(e.numero) ? 'igual' : 'diferente');
      resumoEd[situacao === 'igual' ? 'iguais' : situacao === 'diferente' ? 'diferentes' : situacao]++;
      return Object.assign({}, e, { atual, situacao });
    };
    const geo = new Map(vivos.rows.map(v => [Number(v.id), v.g]));
    const resumo = { iguais: 0, diferentes: 0, sem_numero_atual: 0, lote_retirado: 0 };
    const saida = itens.map(i => {
      const id = Number(i.lote_id), atual = atuais.valores.get(id) || null, existe = geo.has(id);
      const situacao = !existe ? 'lote_retirado' : atual == null ? 'sem_numero_atual' : (/^\d+$/.test(atual) && parseInt(atual, 10) === Number(i.numero) ? 'igual' : 'diferente');
      resumo[situacao === 'igual' ? 'iguais' : situacao === 'diferente' ? 'diferentes' : situacao]++;
      return Object.assign({}, i, { atual, situacao, geometria: geo.get(id) || null, edificacoes: (i.edificacoes || []).map(compararEd) });
    });
    const pr = Object.assign({}, x.parametros), ap = pr.aplicada, df = pr.desfeita; delete pr.aplicada; delete pr.desfeita;
    res.json({ id: Number(x.id), logradouro: x.logradouro, tipo: x.tipo, comprimento_m: Number(x.comprimento_m), eixo: x.eixo, parametros: pr, itens: saida, excluidos: x.excluidos || [],
      aplicada: ap ? { em: ap.em, por: ap.por, motivo: ap.motivo, lotes: (ap.lotes || []).length, edificacoes: (ap.edificacoes || []).length } : null, desfeita: df || null,
      observacao: x.observacao, criado_por: x.criado_por_email, criado_em: x.criado_em, comparacao: { campo_no_cadastro: atuais.campo, resumo, edificacoes: idsEd.length ? resumoEd : null } });
  } catch (e) { falha(res, e); }
});

/* POST /:ibge/numeracoes — salva (só admin). O corpo só é lido depois de conferido o perfil. */
router.post('/:ibge/numeracoes', exigirAdmin, corpoGrande, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const d = N.conferir(req.body);
    const ids = d.itens.map(i => i.lote_id);
    const ok = await db.query(`SELECT count(*)::int AS n FROM cad_lotes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, ids]);
    if (ok.rows[0].n !== ids.length) throw erroHttp(400, 'há lote na numeração que não pertence ao cadastro deste município');
    const r = await db.query(
      `INSERT INTO cad_numeracoes (cod_ibge, logradouro, tipo, comprimento_m, eixo, parametros, itens, excluidos, qtd_itens, observacao, criado_por_id, criado_por_email)
       VALUES ($1, $2, $3, $4, extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON($5), 4674), $6::jsonb, $7::jsonb, $8::jsonb, $9, $10, $11, $12)
       RETURNING id, criado_em`,
      [ibge, d.logradouro, d.tipo, d.comprimento_m, JSON.stringify(d.eixo), JSON.stringify(d.parametros), JSON.stringify(d.itens), JSON.stringify(d.excluidos), d.itens.length, d.observacao,
       req.usuario.id || null, req.usuario.email || null]);
    res.status(201).json({ id: Number(r.rows[0].id), criado_em: r.rows[0].criado_em, qtd_itens: d.itens.length, repetidos: d.repetidos, fora_da_faixa: d.itens.filter(i => i.fora_da_faixa).length });
  } catch (e) { falha(res, e); }
});

/* DELETE /:ibge/numeracao/:nid — só admin */
router.delete('/:ibge/numeracao/:nid', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const nid = idDe(req.params.nid); if (!nid) return res.status(400).json({ erro: 'numeração inválida' });
  try {
    const r = await db.query(`DELETE FROM cad_numeracoes WHERE cod_ibge = $1 AND id = $2 RETURNING id`, [ibge, nid]);
    if (!r.rows.length) return res.status(404).json({ erro: 'numeração não encontrada' });
    res.json({ excluida: Number(r.rows[0].id) });
  } catch (e) { falha(res, e); }
});

/* ── aplicar ao cadastro e desfazer ──────────────────────────────────────── */
const crypto = require('node:crypto');
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}
const motivoDe = req => String((req.body && req.body.motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
/** estado do cadastro para os itens de uma numeração, lido dentro da transação (com as linhas travadas) */
async function estadoAtual(q, ibge, itens, tem) {
  const ids = itens.map(i => Number(i.lote_id)), idsEd = itens.flatMap(i => (i.edificacoes || []).map(e => Number(e.id)));
  let campo = null;                                    // tipo do campo "Número predial" do BIC, se o município o usa
  if (tem.bic) { const c = await q(`SELECT tipo FROM cad_bic_campos WHERE cod_ibge = $1 AND entidade = 'lote' AND chave = 'numero_predial' AND ativo AND NOT sensivel LIMIT 1`, [ibge]); campo = c.rows[0] ? c.rows[0].tipo : null; }
  const serve = campo === 'texto' || campo === 'numero';
  let lotes = null;
  if (serve) {
    const [v, b] = [await q(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, ids]),
                    await q(`SELECT feicao_id, valores->'numero_predial' AS n FROM cad_bic WHERE cod_ibge = $1 AND entidade = 'lote' AND feicao_id = ANY($2::bigint[]) FOR UPDATE`, [ibge, ids])];
    const at = new Map(b.rows.map(x => [Number(x.feicao_id), x.n]));
    lotes = new Map(v.rows.map(x => [Number(x.id), at.has(Number(x.id)) ? at.get(Number(x.id)) : null]));
  }
  let eds = new Map();
  if (tem.edif && idsEd.length) { const e = await q(`SELECT id, numero_predial FROM cad_edificacoes WHERE cod_ibge = $1 AND id = ANY($2::bigint[]) FOR UPDATE`, [ibge, idsEd]); eds = new Map(e.rows.map(x => [Number(x.id), x.numero_predial])); }
  return { campo, serve, lotes, eds };
}
/** grava no BIC dos lotes ({ id, v }: v nulo retira o campo) e registra no histórico do BIC */
const gravarLotes = (q, ibge, lista, motivo, u) => q(
  `WITH x AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(id bigint, v jsonb)),
        antes AS (SELECT x.id, b.valores FROM x LEFT JOIN cad_bic b ON b.cod_ibge = $1 AND b.entidade = 'lote' AND b.feicao_id = x.id),
        up AS (INSERT INTO cad_bic (cod_ibge, entidade, feicao_id, valores, atualizado_por_email)
               SELECT $1, 'lote', x.id, CASE WHEN x.v IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('numero_predial', x.v) END, $3 FROM x
               ON CONFLICT (cod_ibge, entidade, feicao_id) DO UPDATE
                 SET valores = CASE WHEN excluded.valores = '{}'::jsonb THEN cad_bic.valores - 'numero_predial' ELSE cad_bic.valores || excluded.valores END,
                     atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()
               RETURNING feicao_id AS id, valores)
   INSERT INTO cad_bic_historico (cod_ibge, entidade, feicao_id, motivo, usuario_id, usuario_email, antes, depois)
   SELECT $1, 'lote', u.id, $4, $5, $3, a.valores, u.valores FROM up u JOIN antes a ON a.id = u.id`,
  [ibge, JSON.stringify(lista), u.email || null, motivo, u.id == null ? null : String(u.id)]);
/** grava o número predial das edificações ({ id, n }: n nulo limpa) e registra no histórico do cadastro, numa mesma ação */
const gravarEdificacoes = (q, ibge, lista, motivo, u) => {
  const def = require('./cadastro').CAMADAS.edificacoes, estado = a => require('./cadastro')._estadoSQL(def, a);
  return q(
    `WITH x AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(id bigint, n text)),
          antes AS (SELECT t.id, ${estado('t')} AS estado FROM cad_edificacoes t JOIN x ON x.id = t.id WHERE t.cod_ibge = $1),
          up AS (UPDATE cad_edificacoes AS t SET numero_predial = x.n, atualizado_em = now() FROM x WHERE t.cod_ibge = $1 AND t.id = x.id RETURNING t.id, ${estado('t')} AS estado)
     INSERT INTO cad_historico (cod_ibge, camada, feicao_id, operacao, motivo, usuario_id, usuario_email, grupo, antes, depois)
     SELECT $1, 'edificacoes', u.id, 'alteracao', $3, $4, $5, $6, a.estado, u.estado FROM up u JOIN antes a ON a.id = u.id`,
    [ibge, JSON.stringify(lista), motivo, u.id == null ? null : String(u.id), u.email || null, crypto.randomUUID()]);
};
const tabelas = async () => { const r = await db.query(`SELECT to_regclass('public.cad_bic_campos') IS NOT NULL AS bic, to_regclass('public.cad_edificacoes') IS NOT NULL AS edif, to_regclass('public.cad_historico') IS NOT NULL AS hist`); return r.rows[0] || {}; };

for (const ACAO of ['aplicar', 'desfazer']) {
  router.post('/:ibge/numeracao/:nid/' + ACAO, exigirAdmin, async (req, res) => {
    const ibge = ibgeDe(req, res); if (ibge == null) return;
    const nid = idDe(req.params.nid); if (!nid) return res.status(400).json({ erro: 'numeração inválida' });
    const motivo = motivoDe(req); if (motivo.length < 5) return res.status(400).json({ erro: 'informe o motivo (pelo menos 5 caracteres)' });
    try {
      const tem = await tabelas();
      const r = await transacao(async q => {
        const n = await q(`SELECT id, logradouro, parametros, itens FROM cad_numeracoes WHERE cod_ibge = $1 AND id = $2 FOR UPDATE`, [ibge, nid]);
        const x = n.rows[0]; if (!x) throw erroHttp(404, 'numeração não encontrada');
        const feita = x.parametros && x.parametros.aplicada;
        if (ACAO === 'aplicar' && feita) throw erroHttp(409, 'esta numeração já foi aplicada ao cadastro em ' + new Date(feita.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + '; desfaça antes de aplicar de novo');
        if (ACAO === 'desfazer' && !feita) throw erroHttp(409, 'esta numeração não tem aplicação a desfazer');
        const at = await estadoAtual(q, ibge, x.itens || [], tem);
        const plano = ACAO === 'aplicar' ? N.planoAplicar(x.itens || [], at.lotes, at.eds) : N.planoDesfazer(feita, at.lotes, at.eds);
        if (!plano.lotes.length && !plano.edificacoes.length) throw erroHttp(409, ACAO === 'aplicar'
          ? (at.serve || plano.resumo.edificacoes.iguais ? 'nada a aplicar: os números do cadastro já são os desta numeração' : 'nada a aplicar: o município não tem o campo “Número predial” no BIC do lote (ativo, não restrito, de texto ou número) e a numeração não tem edificações')
          : 'nada a desfazer: os números aplicados já foram alterados depois ou os lotes e edificações saíram do cadastro');
        if (plano.edificacoes.length && !tem.hist) throw erroHttp(503, 'o histórico do cadastro ainda não foi instalado neste ambiente; nada foi gravado');
        const valor = v => (v == null ? null : at.campo === 'numero' ? Number(v) : String(v));
        if (plano.lotes.length) await gravarLotes(q, ibge, plano.lotes.map(l => ({ id: l.id, v: ACAO === 'aplicar' ? valor(l.numero) : l.antes })), motivo, req.usuario);
        if (plano.edificacoes.length) await gravarEdificacoes(q, ibge, plano.edificacoes.map(e => ({ id: e.id, n: ACAO === 'aplicar' ? String(e.numero) : e.antes })), motivo, req.usuario);
        const agora = new Date().toISOString(), quem = req.usuario.email || null;
        if (ACAO === 'aplicar') await q(`UPDATE cad_numeracoes SET parametros = (parametros - 'desfeita') || jsonb_build_object('aplicada', $3::jsonb) WHERE cod_ibge = $1 AND id = $2`,
          [ibge, nid, JSON.stringify({ em: agora, por: quem, motivo, lotes: plano.lotes.map(l => [l.id, l.numero, l.antes]), edificacoes: plano.edificacoes.map(e => [e.id, e.numero, e.antes]) })]);
        else await q(`UPDATE cad_numeracoes SET parametros = (parametros - 'aplicada') || jsonb_build_object('desfeita', $3::jsonb) WHERE cod_ibge = $1 AND id = $2`, [ibge, nid, JSON.stringify({ em: agora, por: quem, motivo })]);
        return { resumo: plano.resumo, campo: at.campo, serve: at.serve };
      });
      console.log('[numeracao]', ACAO, nid, ibge, 'por', req.usuario.email, JSON.stringify(r.resumo));
      res.json({ ok: true, acao: ACAO, numeracao: nid, campo_no_cadastro: r.serve, tipo_do_campo: r.campo, resumo: r.resumo });
    } catch (e) { falha(res, e); }
  });
}

module.exports = router;
module.exports.medirLotes = medirLotes;

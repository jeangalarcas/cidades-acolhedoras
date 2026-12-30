/**
 * SGA — Edição da geometria das camadas do município pelo editor do mapa (F096: Luiziana nº 252 e 253; Treze de Maio nº 225; Planalto nº 80, obrigatório) e gravação das
 * operações espaciais na camada (F112: Luiziana nº 323; Treze de Maio nº 290) · tabela da migração 2026-12-30_camadas_edicao.sql (sem ela, 503).
 *
 *   GET  /api/camadas/:ibge/camada/:id/edicao?bbox= ou ?feicao=   camadas_gravar · as feições para editar (até 500), cada uma com a versão dela
 *   POST /api/camadas/:ibge/camada/:id/edicao                     camadas_gravar · { incluir: [Feature], alterar: [{ id, versao, geometry }], excluir: [{ id, versao }], motivo }
 *
 * Tudo entra junto ou nada entra. Só geometria do tipo da camada (a mista aceita os três; a vazia, o primeiro que vier); a feição que outra pessoa mudou depois de aberta
 * é recusada (409). A alteração fica no histórico da feição, e a feição de antes, em cam_versoes. A exclusão pede o motivo e leva junto os registros e os anexos.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const A = require('../armazenamento');
const C = require('../camadasVetoriais');
const { idDe, quem, exigir, transacao, camadaDe, anotar, rota, falha, DIM, saida, COLS } = require('./camadasVetoriais')._h;

const { erroHttp } = C, X = 'extensions.', MAX = 500, NOME = { ponto: 'pontos', linha: 'linhas', poligono: 'polígonos' };
const VERSAO = g => `md5(encode(${X}ST_AsEWKB(${g}), 'hex'))`;
const semTabela = (res, e) => (e && e.code === '42P01' && /"cam_versoes"/.test(e.message || '') ? res.status(503).json({ erro: 'a edição das camadas no mapa ainda não foi habilitada neste ambiente', habilitado: false }) : falha(res, e));

router.get('/:ibge/camada/:id/edicao', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar'); const q = db.query.bind(db), c = await camadaDe(q, ibge, id), par = [id]; let onde;
  if (req.query.feicao !== undefined) { const f = idDe(req.query.feicao); if (f == null) throw erroHttp(400, 'feição inválida'); par.push(f); onde = 'id = $2'; }
  else { const b = C.conferirBbox(req.query.bbox); if (!b) throw erroHttp(400, 'informe a área ou a feição'); par.push(...b); onde = `geom OPERATOR(${X}&&) ${X}ST_MakeEnvelope($2, $3, $4, $5, 4674)`; }
  const { rows } = await q(`SELECT id, propriedades, ${X}ST_AsGeoJSON(geom, 10, 0) AS g, ${VERSAO('geom')} AS versao FROM cam_feicoes WHERE camada_id = $1 AND ${onde} ORDER BY id LIMIT ${MAX + 1}`, par);
  res.set('Cache-Control', 'no-store').json({ camada: { id: Number(c.id), nome: c.nome, geometria: Number(c.n_feicoes) ? c.geometria : 'mista', campos: c.campos || [] }, cortou: rows.length > MAX, limite: MAX,
    features: rows.slice(0, MAX).map(r => ({ type: 'Feature', id: Number(r.id), versao: r.versao, properties: r.propriedades, geometry: JSON.parse(r.g) })) });
}));

/** o pedido conferido: { incluir: [{ geo, tipo, propriedades }], alterar: [{ id, versao, geo, tipo }], excluir: [{ id, versao }], motivo } */
function conferirEdicao(b) {
  const l = k => { const v = (b || {})[k]; if (v == null) return []; if (!Array.isArray(v)) throw erroHttp(400, 'edição malformada'); return v; }, inc = l('incluir'), alt = l('alterar'), exc = l('excluir'), n = inc.length + alt.length + exc.length;
  if (!n) throw erroHttp(400, 'nada a gravar'); if (n > MAX) throw erroHttp(400, 'grave até ' + MAX + ' feições por vez');
  const vistos = new Set(), ref = (x, oque) => { const id = idDe((x || {}).id), versao = String((x || {}).versao || ''); if (id == null || !/^[0-9a-f]{32}$/.test(versao)) throw erroHttp(400, 'feição sem identificação para ' + oque); if (vistos.has(id)) throw erroHttp(400, 'a feição nº ' + id + ' veio duas vezes'); vistos.add(id); return { id, versao }; };
  const feicao = (f, rot) => { const r = C.conferirFeicao(f); if (r.erro) throw erroHttp(422, rot + ': ' + r.erro); return r; };
  const o = { incluir: inc.map((f, i) => feicao(f, 'nova feição ' + (i + 1))), alterar: alt.map(x => { const r = ref(x, 'alterar'), f = feicao({ type: 'Feature', properties: {}, geometry: x.geometry }, 'feição nº ' + r.id); return Object.assign(r, { geo: f.geo, tipo: f.tipo }); }), excluir: exc.map(x => ref(x, 'excluir')), motivo: null };
  if (o.excluir.length || String((b || {}).motivo || '').trim()) o.motivo = C.conferirMotivo((b || {}).motivo);
  return o;
}
const GEO = (geo, dim) => `${X}ST_CollectionExtract(${X}ST_MakeValid(${X}ST_SetSRID(${X}ST_GeomFromGeoJSON(${geo}), 4674)), ${dim})`;
/** o que mudou na geometria, em palavras: "polígono, 5 vértices, 200,00 m²" */
const RESUMO = g => `(SELECT CASE WHEN ${X}ST_Dimension(${g}) = 0 THEN 'ponto' WHEN ${X}ST_Dimension(${g}) = 1 THEN 'linha' ELSE 'polígono' END || ', ' || ${X}ST_NPoints(${g}) - CASE WHEN ${X}ST_Dimension(${g}) = 2 THEN ${X}ST_NRings(${g}) ELSE 0 END || ' vértice(s)' ||
  CASE ${X}ST_Dimension(${g}) WHEN 2 THEN ', ' || replace(round(${X}ST_Area(${g}::${X}geography)::numeric, 2)::text, '.', ',') || ' m²' WHEN 1 THEN ', ' || replace(round(${X}ST_Length(${g}::${X}geography)::numeric, 2)::text, '.', ',') || ' m' ELSE ', ' || round(${X}ST_Y(${X}ST_Centroid(${g}))::numeric, 7) || ', ' || round(${X}ST_X(${X}ST_Centroid(${g}))::numeric, 7) END)`;

const corpo = express.json({ limit: '12mb' });
router.post('/:ibge/camada/:id/edicao', exigirLogin, async (req, res, next) => {          // o corpo grande só é lido depois de conferir o perfil
  try { if (!/^\d{7}$/.test(req.params.ibge)) throw erroHttp(400, 'código IBGE inválido'); await exigir(req, Number(req.params.ibge), 'camadas_gravar'); } catch (e) { return falha(res, e); }
  corpo(req, res, e => (e ? falha(res, e) : next()));
}, async (req, res) => {
  try {
    const ibge = Number(req.params.ibge), id = idDe(req.params.id); if (id == null) throw erroHttp(400, 'camada inválida'); const e = conferirEdicao(req.body);
    const r = await transacao(async q => {
      const cam = await camadaDe(q, ibge, id, true); await q('SELECT 1 FROM cam_versoes LIMIT 0');
      if (Number(cam.n_feicoes) + e.incluir.length - e.excluir.length > C.MAX_FEICOES) throw erroHttp(409, 'limite de ' + C.MAX_FEICOES.toLocaleString('pt-BR') + ' feições por camada');
      const vem = [...e.incluir, ...e.alterar], tipo = Number(cam.n_feicoes) ? cam.geometria : (vem[0] || {}).tipo; if (tipo && tipo !== 'mista' && vem.some(x => x.tipo !== tipo)) throw erroHttp(422, 'esta camada é de ' + NOME[tipo] + ': as outras geometrias não entram nela');
      const antes = async (x, operacao) => {          // a feição como está no banco, travada, e a cópia dela em cam_versoes
        const f = (await q(`SELECT ${VERSAO('geom')} AS versao FROM cam_feicoes WHERE camada_id = $1 AND id = $2 FOR UPDATE`, [id, x.id])).rows[0]; if (!f) throw erroHttp(409, 'a feição nº ' + x.id + ' não está mais na camada: abra as feições de novo');
        if (f.versao !== x.versao) throw erroHttp(409, 'a feição nº ' + x.id + ' foi mudada por outra pessoa depois de aberta: abra as feições de novo');
        await q(`INSERT INTO cam_versoes (camada_id, feicao_id, cod_ibge, operacao, geom, propriedades, registros, estilo, motivo, usuario_email)
          SELECT f.camada_id, f.id, f.cod_ibge, $3, f.geom, f.propriedades, coalesce((SELECT jsonb_agg(jsonb_build_object('rotulo', r.rotulo, 'dados', r.dados) ORDER BY r.id) FROM cam_registros r WHERE r.feicao_id = f.id), '[]'::jsonb), (SELECT s.estilo FROM cam_estilos s WHERE s.feicao_id = f.id), $4, $5
            FROM cam_feicoes f WHERE f.camada_id = $1 AND f.id = $2`, [id, x.id, operacao, e.motivo, quem(req)]);
      };
      const vazia = rot => erroHttp(422, rot + ': a geometria ficou vazia depois da correção (polígono sem área ou linha sem comprimento)'); let alteradas = 0; const novas = [];
      for (const x of e.alterar) {
        const g = (await q(`SELECT ${X}ST_IsEmpty(n.g) AS vazia, ${X}ST_Equals(n.g, f.geom) AND ${X}ST_NPoints(n.g) = ${X}ST_NPoints(f.geom) AS igual, ${RESUMO('f.geom')} AS antes, ${RESUMO('n.g')} AS depois FROM cam_feicoes f, (SELECT ${GEO('$3', '$4::int')} AS g) n WHERE f.camada_id = $1 AND f.id = $2`, [id, x.id, x.geo, DIM[x.tipo]])).rows[0];
        if (g && g.vazia) throw vazia('feição nº ' + x.id); if (g && g.igual) continue;
        await antes(x, 'alterada'); await q(`UPDATE cam_feicoes SET geom = ${GEO('$2', '$3::int')} WHERE id = $1`, [x.id, x.geo, DIM[x.tipo]]);
        await anotar(q, req, ibge, id, x.id, 'geometria', e.motivo, { antes: { geometria: g.antes }, depois: { geometria: g.depois } }); alteradas++;
      }
      const anexos = [];
      for (const x of e.excluir) {
        await antes(x, 'excluida'); anexos.push(...(await q(`UPDATE cam_anexos SET excluido_em = now(), excluido_por_email = $3, motivo_exclusao = $4 WHERE camada_id = $1 AND feicao_id = $2 AND excluido_em IS NULL RETURNING caminho`, [id, x.id, quem(req), ('feição excluída: ' + e.motivo).slice(0, 300)])).rows.map(y => y.caminho));
        await q('DELETE FROM cam_feicoes WHERE camada_id = $1 AND id = $2', [id, x.id]);
      }
      for (const [i, f] of e.incluir.entries()) {
        const n = (await q(`INSERT INTO cam_feicoes (camada_id, cod_ibge, geom, propriedades) SELECT $1, $2, g, $5::jsonb FROM (SELECT ${GEO('$3', '$4::int')} AS g) x WHERE NOT ${X}ST_IsEmpty(g) RETURNING id, ${RESUMO('geom')} AS resumo`, [id, ibge, f.geo, DIM[f.tipo], JSON.stringify(f.propriedades)])).rows[0];
        if (!n) throw vazia('nova feição ' + (i + 1)); await anotar(q, req, ibge, id, Number(n.id), 'feicao_incluida', e.motivo, { antes: {}, depois: { geometria: n.resumo } }); novas.push(Number(n.id));
      }
      const t = (await q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE ${X}ST_Dimension(geom) = 0)::int AS ponto, count(*) FILTER (WHERE ${X}ST_Dimension(geom) = 1)::int AS linha, count(*) FILTER (WHERE ${X}ST_Dimension(geom) = 2)::int AS poligono FROM cam_feicoes WHERE camada_id = $1`, [id])).rows[0];
      const up = (await q(`UPDATE cam_camadas AS c SET n_feicoes = $2, geometria = $3, campos = $4::jsonb, atualizado_por_email = $5, atualizado_em = now() WHERE c.id = $1 RETURNING ${COLS}`, [id, t.total, t.total ? C.geometriaDe(t) : cam.geometria, JSON.stringify(C.juntarCampos(cam.campos, e.incluir.map(f => f.propriedades))), quem(req)])).rows[0];
      for (let i = 0; i < anexos.length; i += 500) await A.remover(anexos.slice(i, i + 500));          // por último: se o armazenamento falhar, nada é gravado
      return { incluidas: novas, alteradas, iguais: e.alterar.length - alteradas, excluidas: e.excluir.length, anexos_apagados: anexos.length, camada: saida(up) };
    });
    res.json(r);
  } catch (e) { semTabela(res, e); }
});

module.exports = router;
module.exports.conferirEdicao = conferirEdicao;

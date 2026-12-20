/**
 * SGA — Importar arquivo para o cadastro, com conferência prévia, histórico e desfazer (server/routes/importacao.js)
 *
 *   POST /api/cadastro/:ibge/importacao/conferir   só admin · confere até 200 feições sem gravar nada: o que seria recusado e por quê,
 *                                                  e quais já existem no cadastro (mesma geometria, a menos de 5 cm)
 *   POST /api/cadastro/:ibge/importacao/gravar     só admin · inclui até 200 feições por chamada, cada uma com o seu registro de
 *                                                  inclusão no histórico; todas as chamadas de uma importação usam o mesmo "grupo";
 *                                                  o que não passa é recusado com o motivo e não impede as demais
 *   POST /api/cadastro/:ibge/importacao/desfazer   só admin · retira do cadastro o que uma importação incluiu (pelo grupo), menos o que
 *                                                  foi alterado depois; cada retirada entra no histórico
 *
 * Feição: { geometry (GeoJSON em graus, SIRGAS 2000/WGS 84), campos: { campo da camada: valor }, atributos: { colunas do arquivo } }.
 * Nada é apagado nem substituído ao importar. Camadas, campos e conferências: routes/cadastro.js (CAMADAS).
 */
const express = require('express');
const crypto = require('node:crypto');
const router = express.Router();
const db = require('../db');
const PERM = require('../permissoes');   // F018: quem tem permissão de editar a camada
const semPermissao = async (req, res, ibge, camada) => { if (await PERM.pode(req, ibge, 'edicao:' + camada)) return false; res.status(403).json({ erro: PERM.texto403('edicao:' + camada) }); return true; };
const cad = require('./cadastro');
const { CAMADAS } = cad;
const H = cad._h;

const MAX_POR_CHAMADA = 200, TOL_DUPLICADA_M = 0.05, MIN_AREA_M2 = 0.01, MIN_COMPR_M = 0.01;
const MSG_VAZIA = def => def.extrai === 3 ? 'polígono sem área depois da correção (menos de 0,01 m²)' : 'linha sem comprimento depois da correção (menos de 1 cm)';
const corpo = express.json({ limit: '8mb' });             // lido só depois de conferir o perfil (index.js deixa estas rotas sem o leitor padrão)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });

/** confere a camada e o lote de feições do corpo; devolve { def, feicoes } ou responde o erro */
function entrada(req, res) {
  const c = req.body || {}, def = CAMADAS[c.camada];
  if (!def) { res.status(400).json({ erro: 'camada inválida (' + Object.keys(CAMADAS).join(', ') + ')' }); return null; }
  if (!Array.isArray(c.feicoes) || !c.feicoes.length || c.feicoes.length > MAX_POR_CHAMADA) { res.status(400).json({ erro: 'envie de 1 a ' + MAX_POR_CHAMADA + ' feições por chamada' }); return null; }
  return { def, feicoes: c.feicoes };
}
/** o que torna a feição inaceitável antes de ir ao banco (texto), ou null; devolve também os campos limpos */
function conferirFeicao(f, def) {
  if (!f || typeof f !== 'object') return { erro: 'feição vazia' };
  const mg = H.motivoGeometria(f.geometry, def); if (mg) return { erro: mg };
  const campos = H.camposDe(def, f.campos);
  if (def.confere) { try { def.confere(campos); } catch (e) { return { erro: e.message }; } }
  return { campos };
}
/** atributos do arquivo: só valores simples, até 60 colunas e 300 caracteres cada */
function atributosDe(a) {
  const o = {}; if (!a || typeof a !== 'object' || Array.isArray(a)) return o;
  Object.keys(a).slice(0, 60).forEach(k => {
    const v = a[k], kk = String(k).slice(0, 80);
    if (v == null) return;
    if (typeof v === 'number' || typeof v === 'boolean') o[kk] = Number.isFinite(v) || typeof v === 'boolean' ? v : null;
    else o[kk] = String(v).slice(0, 300);
  });
  return o;
}
async function epsgDe(ibge, g) {
  const u = await cad._epsgDoMunicipio(ibge); if (u) return u.epsg;
  const pts = []; (function andar(c) { if (typeof c[0] === 'number') pts.push(c); else c.forEach(andar); })(g.coordinates);
  const M = require('../cadastroMemorial'), p = pts[0], f = p && M.fusoUTM(p[0], p[1]);
  return f ? f.epsg : null;
}
/** SQL: geometria normalizada ($1 = GeoJSON); "vazia" também quando sobra só uma lasca (área ou comprimento elipsoidal mínimos);
 *  e a feição já existente com a mesma geometria (até 5 cm), se houver */
const SQL_GEOM = (def, comDup) => `
  SELECT (extensions.ST_IsEmpty(g.geom) OR extensions.${def.extrai === 3 ? 'ST_Area' : 'ST_Length'}(extensions.geography(extensions.ST_SetSRID(g.geom, 4326))) < ${def.extrai === 3 ? MIN_AREA_M2 : MIN_COMPR_M}) AS vazia,
         ${comDup ? `(SELECT t.id FROM ${def.tabela} t WHERE t.cod_ibge = $2 AND t.geom OPERATOR(extensions.&&) g.geom
     AND extensions.ST_HausdorffDistance(extensions.ST_Transform(t.geom, $3::int), extensions.ST_Transform(g.geom, $3::int)) <= ${TOL_DUPLICADA_M}
     ORDER BY t.id LIMIT 1)` : 'NULL::bigint'} AS dup
    FROM (SELECT ${H.GEOM_ENTRADA('$1', def.extrai)} AS geom) g`;

router.post('/:ibge/importacao/conferir', PERM.exigirPermissao('*edicao'), corpo, async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const e = entrada(req, res); if (!e) return;
  if (await semPermissao(req, res, ibge, req.body.camada)) return;
  try {
    const itens = [];
    let epsg = null;
    for (let i = 0; i < e.feicoes.length; i++) {
      const f = e.feicoes[i], c = conferirFeicao(f, e.def);
      if (c.erro) { itens.push({ i, ok: false, erro: c.erro }); continue; }
      if (epsg == null) epsg = await epsgDe(ibge, f.geometry);
      try {
        const r = await db.query(SQL_GEOM(e.def, !!epsg), epsg ? [JSON.stringify(f.geometry), ibge, epsg] : [JSON.stringify(f.geometry)]);
        if (r.rows[0].vazia) itens.push({ i, ok: false, erro: MSG_VAZIA(e.def) });
        else itens.push(Object.assign({ i, ok: true }, r.rows[0].dup != null ? { duplicada_de: Number(r.rows[0].dup) } : {}));
      } catch (x) {
        if (x && (x.code === 'XX000' || x.code === '22023')) itens.push({ i, ok: false, erro: 'geometria inválida' });
        else throw x;
      }
    }
    res.json({ camada: req.body.camada, conferidas: itens.length, validas: itens.filter(x => x.ok).length, duplicadas: itens.filter(x => x.duplicada_de != null).length, itens });
  } catch (x) { H.falhaEdicao(res, x); }
});

router.post('/:ibge/importacao/gravar', PERM.exigirPermissao('*edicao'), corpo, async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const e = entrada(req, res); if (!e) return;
  if (await semPermissao(req, res, ibge, req.body.camada)) return;
  const motivo = H.motivoDe(req, res); if (motivo == null) return;
  const c = req.body, def = e.def;
  if (c.grupo != null && !UUID.test(String(c.grupo))) return res.status(400).json({ erro: 'grupo da importação inválido' });
  const origem = String(c.origem || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) || 'Importação no SGA';
  const pular = c.pular_duplicadas !== false;
  try {
    const r = await H.transacao(async q => {
      await q('SELECT 1 FROM cad_historico LIMIT 1');                       // sem histórico, não grava
      const grupo = c.grupo ? String(c.grupo).toLowerCase() : crypto.randomUUID();
      const gravadas = [], recusadas = [];
      let epsg = null;
      for (let i = 0; i < e.feicoes.length; i++) {
        const f = e.feicoes[i], cf = conferirFeicao(f, def);
        if (cf.erro) { recusadas.push({ i, erro: cf.erro }); continue; }
        if (epsg == null) epsg = await epsgDe(ibge, f.geometry);
        await q('SAVEPOINT umaf');
        try {
          const g = JSON.stringify(f.geometry);
          const comDup = !!(pular && epsg), d = await q(SQL_GEOM(def, comDup), comDup ? [g, ibge, epsg] : [g]);
          if (d.rows[0].vazia) { await q('RELEASE SAVEPOINT umaf'); recusadas.push({ i, erro: MSG_VAZIA(def) }); continue; }
          if (d.rows[0].dup != null) { await q('RELEASE SAVEPOINT umaf'); recusadas.push({ i, erro: 'já existe no cadastro (nº ' + d.rows[0].dup + ', mesma geometria)', duplicada_de: Number(d.rows[0].dup) }); continue; }
          const ins = await q(
            `INSERT INTO ${def.tabela} AS t (cod_ibge, ${def.campos.join(', ')}, atributos, origem, geom)
             SELECT $1, ${def.campos.map((k, j) => '$' + (j + 5)).join(', ')}, $2::jsonb, $3, g.geom
               FROM (SELECT ${H.GEOM_ENTRADA('$4', def.extrai)} AS geom) g WHERE NOT extensions.ST_IsEmpty(g.geom)
             RETURNING t.id, ${H.estadoSQL(def, 't')} AS estado`,
            [ibge, JSON.stringify(atributosDe(f.atributos)), origem, g, ...def.campos.map(k => cf.campos[k])]);
          if (!ins.rows[0]) { await q('ROLLBACK TO SAVEPOINT umaf'); recusadas.push({ i, erro: MSG_VAZIA(def) }); continue; }
          await H.registrar(q, ibge, c.camada, ins.rows[0].id, 'inclusao', motivo, req.usuario, grupo, null, ins.rows[0].estado);
          await q('RELEASE SAVEPOINT umaf');
          gravadas.push({ i, id: Number(ins.rows[0].id) });
        } catch (x) {
          if (x && (x.code === 'XX000' || x.code === '22023' || x.code === '22P02')) { await q('ROLLBACK TO SAVEPOINT umaf'); recusadas.push({ i, erro: 'geometria inválida' }); continue; }
          throw x;
        }
      }
      return { camada: c.camada, grupo, gravadas, recusadas };
    });
    H.limparResumo(ibge);
    res.json(r);
  } catch (x) { H.falhaEdicao(res, x); }
});

router.post('/:ibge/importacao/desfazer', PERM.exigirPermissao('*edicao'), corpo, async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {}, def = CAMADAS[c.camada];
  if (!def) return res.status(400).json({ erro: 'camada inválida' });
  if (!UUID.test(String(c.grupo || ''))) return res.status(400).json({ erro: 'informe o grupo da importação' });
  if (await semPermissao(req, res, ibge, c.camada)) return;
  const motivo = H.motivoDe(req, res); if (motivo == null) return;
  try {
    const r = await H.transacao(async q => {
      const grupo = String(c.grupo).toLowerCase(), novo = crypto.randomUUID();
      const alvo = await q(`SELECT count(*)::int AS n FROM cad_historico WHERE cod_ibge = $1 AND camada = $2 AND grupo = $3::uuid AND operacao = 'inclusao'`, [ibge, c.camada, grupo]);
      if (!alvo.rows[0].n) throw erroHttp(404, 'nenhuma inclusão desta importação no histórico');
      // o que foi alterado, excluído ou restaurado depois da importação fica como está
      const r = await q(
        `WITH alvo AS (SELECT h.feicao_id, h.id FROM cad_historico h WHERE h.cod_ibge = $1 AND h.camada = $2 AND h.grupo = $3::uuid AND h.operacao = 'inclusao'),
              mexidas AS (SELECT DISTINCT a.feicao_id FROM alvo a JOIN cad_historico h2 ON h2.cod_ibge = $1 AND h2.camada = $2 AND h2.feicao_id = a.feicao_id AND h2.id > a.id),
              del AS (DELETE FROM ${def.tabela} AS t USING alvo a
                       WHERE t.cod_ibge = $1 AND t.id = a.feicao_id AND NOT EXISTS (SELECT 1 FROM mexidas m WHERE m.feicao_id = a.feicao_id)
                       RETURNING t.id, ${H.estadoSQL(def, 't')} AS estado),
              reg AS (INSERT INTO cad_historico (cod_ibge, camada, feicao_id, operacao, motivo, usuario_id, usuario_email, grupo, antes, depois)
                       SELECT $1, $2, d.id, 'exclusao', $4, $5, $6, $7::uuid, d.estado, NULL FROM del d RETURNING feicao_id)
         SELECT (SELECT count(*) FROM reg)::int AS retiradas, (SELECT count(*) FROM alvo)::int AS incluidas, (SELECT count(*) FROM mexidas)::int AS alteradas_depois`,
        [ibge, c.camada, grupo, motivo, req.usuario && req.usuario.id, req.usuario && req.usuario.email, novo]);
      const o = r.rows[0];
      return { camada: c.camada, grupo, grupo_exclusao: novo, incluidas: o.incluidas, retiradas: o.retiradas, alteradas_depois: o.alteradas_depois, ja_fora: o.incluidas - o.retiradas - o.alteradas_depois };
    });
    H.limparResumo(ibge);
    res.json(r);
  } catch (x) { H.falhaEdicao(res, x); }
});

module.exports = router;
module.exports._conferirFeicao = conferirFeicao;
module.exports._atributosDe = atributosDe;

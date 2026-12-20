/**
 * SGA — Mesclar atributos de planilha (CSV/XLSX) numa camada do cadastro, por chave (server/routes/mesclagem.js) — só admin
 *
 *   GET  /api/cadastro/:ibge/mesclagem/campos/:camada   campos da camada e atributos mais comuns (para escolher a chave e os destinos)
 *   POST /api/cadastro/:ibge/mesclagem/conferir         confere o arquivo inteiro (até 50.000 linhas) sem gravar: pares, sem par,
 *                                                       chaves repetidas, recusadas, o que muda e as feições sem linha no arquivo
 *   POST /api/cadastro/:ibge/mesclagem/gravar           grava até 1.000 linhas por chamada; cada feição alterada entra no histórico
 *                                                       ("alteracao", com antes e depois), todas as chamadas com o mesmo grupo
 *   POST /api/cadastro/:ibge/mesclagem/desfazer         volta os campos e atributos de cada feição do grupo ao que eram, menos as
 *                                                       que foram mexidas depois; cada volta entra no histórico
 *
 * Corpo de conferir e gravar: { camada, chave_banco ('id', campo ou 'atr:<nome>'), mascara: { alnum, zeros, caixa },
 *   modo ('incremental' | 'completa'), destinos: [destino de cada valor], linhas: [[chave, valor1, valor2, …]] }.
 * Nada é excluído; a geometria não muda. Regras: server/mesclagem.js.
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
const ML = require('../mesclagem');

const MAX_CONFERIR = 50000, MAX_GRAVAR = 1000, AMOSTRA = 200;
const corpo = express.json({ limit: '8mb' });             // lido só depois de conferir o perfil (index.js deixa estas rotas sem o leitor padrão)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });

const objSQL = (def, a) => `jsonb_build_object(${def.campos.map(k => `'${k}', ${a}.${k}`).join(', ')}, 'atributos', ${a}.atributos)`;

/** pedido de conferir/gravar: camada, chave, máscara, modo e linhas já como [{ chave, valores }] */
function pedido(req, res, max) {
  const c = req.body || {}, def = CAMADAS[c.camada];
  if (!def) { res.status(400).json({ erro: 'camada inválida (' + Object.keys(CAMADAS).join(', ') + ')' }); return null; }
  const destinos = Array.isArray(c.destinos) ? c.destinos.map(String) : [];
  if (!Array.isArray(c.linhas) || c.linhas.length > max) { res.status(400).json({ erro: 'envie de 1 a ' + max.toLocaleString('pt-BR') + ' linhas por chamada' }); return null; }
  if (new Set(destinos).size !== destinos.length) { res.status(400).json({ erro: 'cada campo ou atributo só pode receber uma coluna' }); return null; }
  const linhas = c.linhas.map(l => {
    const v = {}; if (Array.isArray(l)) destinos.forEach((d, j) => { v[d] = l[j + 1] == null ? null : l[j + 1]; });
    return { chave: Array.isArray(l) ? l[0] : null, valores: v };
  });
  const m = c.mascara || {}, p = { def, camada: c.camada, chave: String(c.chave_banco || ''), modo: c.modo, linhas,
    mascara: { alnum: !!m.alnum, zeros: !!m.zeros, caixa: !!m.caixa } };
  const erro = ML.conferirPedido(def, { chave_banco: p.chave, modo: p.modo, linhas: linhas.length ? [{ valores: Object.fromEntries(destinos.map(d => [d, 1])) }] : [] });
  if (erro) { res.status(400).json({ erro }); return null; }
  return p;
}
/** feições da camada no município: { id, est (campos e atributos), h (md5 do estado, conferido ao gravar) } */
async function registros(q, ibge, p) {
  const { def } = p;
  let filtro = '', params = [ibge];
  if (p.chave === 'id') {                                  // pela chave id, só as feições citadas no arquivo
    const ids = [...new Set(p.linhas.map(l => ML.normalizarChave(l.chave, p.mascara)).filter(k => /^\d{1,15}$/.test(k || '')).map(Number))];
    filtro = ' AND t.id = ANY($2::bigint[])'; params.push(ids);
  }
  const r = await q(`SELECT t.id, ${objSQL(def, 't')} AS est, md5(${objSQL(def, 't')}::text) AS h FROM ${def.tabela} t WHERE t.cod_ibge = $1${filtro}`, params);
  return r.rows.map(x => ({ id: Number(x.id), est: x.est, h: x.h }));
}

router.get('/:ibge/mesclagem/campos/:camada', PERM.exigirPermissao(req => 'edicao:' + req.params.camada), async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const def = CAMADAS[req.params.camada]; if (!def) return res.status(400).json({ erro: 'camada inválida' });
  try {
    const n = await db.query(`SELECT count(*)::int AS n FROM ${def.tabela} WHERE cod_ibge = $1`, [ibge]);
    const a = await db.query(
      `SELECT k, count(*)::int AS n FROM (SELECT atributos FROM ${def.tabela} WHERE cod_ibge = $1 AND atributos IS NOT NULL LIMIT 5000) s,
              LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(s.atributos) = 'object' THEN s.atributos ELSE '{}'::jsonb END) k
        GROUP BY k ORDER BY n DESC, k LIMIT 200`, [ibge]);
    res.json({ camada: req.params.camada, campos: def.campos, atributos: a.rows, feicoes: n.rows[0].n });
  } catch (e) { H.falhaEdicao(res, e); }
});

router.post('/:ibge/mesclagem/conferir', PERM.exigirPermissao('*edicao'), corpo, async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const p = pedido(req, res, MAX_CONFERIR); if (!p) return;
  if (await semPermissao(req, res, ibge, req.body.camada)) return;
  try {
    const regs = await registros((s, v) => db.query(s, v), ibge, p);
    const pl = ML.planejar({ def: p.def, linhas: p.linhas, registros: regs, chave: p.chave, mascara: p.mascara, modo: p.modo });
    const porId = new Map(regs.map(r => [r.id, r]));
    res.json({
      camada: p.camada, linhas: p.linhas.length, feicoes_no_cadastro: regs.length, conta: pl.conta, por_destino: pl.por_destino,
      repetidas_cadastro: pl.repetidas_cadastro,
      situacoes: pl.itens.map(x => x.situacao), ids: pl.itens.map(x => x.id == null ? null : x.id),
      motivos: Object.fromEntries(pl.itens.filter(x => x.motivo).map(x => [x.i, x.motivo])),
      amostra: pl.mudancas.slice(0, AMOSTRA).map(m => ({ i: m.i, id: m.id, campos: m.campos })),
      sem_par_cadastro: { n: pl.sem_par_cadastro.length,
        amostra: pl.sem_par_cadastro.slice(0, AMOSTRA).map(id => ({ id, chave: ML.chaveDoRegistro(porId.get(id), p.chave) })) },
    });
  } catch (e) { H.falhaEdicao(res, e); }
});

router.post('/:ibge/mesclagem/gravar', PERM.exigirPermissao('*edicao'), corpo, async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const p = pedido(req, res, MAX_GRAVAR); if (!p) return;
  if (await semPermissao(req, res, ibge, req.body.camada)) return;
  const motivo = H.motivoDe(req, res); if (motivo == null) return;
  const c = req.body || {};
  if (c.grupo != null && !UUID.test(String(c.grupo))) return res.status(400).json({ erro: 'grupo inválido' });
  const { def } = p;
  try {
    const r = await H.transacao(async q => {
      const grupo = c.grupo ? String(c.grupo).toLowerCase() : crypto.randomUUID();
      const regs = await registros(q, ibge, p);
      const pl = ML.planejar({ def, linhas: p.linhas, registros: regs, chave: p.chave, mascara: p.mascara, modo: p.modo });
      let gravadas = [];
      if (pl.mudancas.length) {
        // uma instrução para a parte inteira: só grava a feição cujo estado ainda é o lido (md5), e o histórico guarda antes e depois
        const dados = pl.mudancas.map(m => ({ id: m.id, h: m.h, patch: m.patch, atr_set: m.atr_set, atr_del: m.atr_del }));
        const u = await q(
          `WITH d AS (SELECT * FROM jsonb_to_recordset($3::jsonb) AS x(id bigint, h text, patch jsonb, atr_set jsonb, atr_del text[])),
                a AS (SELECT t.id, ${H.estadoSQL(def, 't')} AS estado FROM ${def.tabela} t JOIN d ON d.id = t.id WHERE t.cod_ibge = $1),
                u AS (UPDATE ${def.tabela} AS t
                         SET (${def.campos.join(', ')}, atributos, atualizado_em) =
                             (SELECT ${def.campos.map(k => 'r.' + k).join(', ')},
                                     (COALESCE(t.atributos, '{}'::jsonb) || COALESCE(d.atr_set, '{}'::jsonb)) - COALESCE(d.atr_del, '{}'::text[]), now()
                                FROM jsonb_populate_record(t, COALESCE(d.patch, '{}'::jsonb)) r)
                        FROM d WHERE t.cod_ibge = $1 AND t.id = d.id AND md5(${objSQL(def, 't')}::text) = d.h
                    RETURNING t.id, ${H.estadoSQL(def, 't')} AS estado),
                reg AS (INSERT INTO cad_historico (cod_ibge, camada, feicao_id, operacao, motivo, usuario_id, usuario_email, grupo, antes, depois)
                        SELECT $1, $2, u.id, 'alteracao', $4, $5, $6, $7::uuid, a.estado, u.estado FROM u JOIN a ON a.id = u.id RETURNING feicao_id)
           SELECT COALESCE(array_agg(feicao_id), '{}') AS ids FROM reg`,
          [ibge, p.camada, JSON.stringify(dados), motivo, req.usuario && req.usuario.id, req.usuario && req.usuario.email, grupo]);
        gravadas = (u.rows[0].ids || []).map(Number);
      }
      const ok = new Set(gravadas), out = { camada: p.camada, grupo, gravadas: [], iguais: [], sem_par: [], repetidas: [], sem_chave: [], recusadas: [], alteradas_no_meio: [] };
      pl.itens.forEach(x => {
        if (x.situacao === 'muda') (ok.has(x.id) ? out.gravadas : out.alteradas_no_meio).push({ i: x.i, id: x.id, destinos: x.destinos });
        else if (x.situacao === 'igual') out.iguais.push(x.i);
        else if (x.situacao === 'sem_par') out.sem_par.push(x.i);
        else if (x.situacao === 'sem_chave') out.sem_chave.push(x.i);
        else if (x.situacao === 'recusada') out.recusadas.push({ i: x.i, id: x.id, motivo: x.motivo });
        else out.repetidas.push(x.i);
      });
      return out;
    });
    H.limparResumo(ibge);
    res.json(r);
  } catch (x) { H.falhaEdicao(res, x); }
});

router.post('/:ibge/mesclagem/desfazer', PERM.exigirPermissao('*edicao'), corpo, async (req, res) => {
  const ibge = H.ibgeDe(req, res); if (ibge == null) return;
  const c = req.body || {}, def = CAMADAS[c.camada];
  if (!def) return res.status(400).json({ erro: 'camada inválida' });
  if (!UUID.test(String(c.grupo || ''))) return res.status(400).json({ erro: 'informe o grupo da mesclagem' });
  if (await semPermissao(req, res, ibge, c.camada)) return;
  const motivo = H.motivoDe(req, res); if (motivo == null) return;
  try {
    const r = await H.transacao(async q => {
      const grupo = String(c.grupo).toLowerCase(), novo = crypto.randomUUID();
      const alvo = await q(`SELECT count(*)::int AS n FROM cad_historico WHERE cod_ibge = $1 AND camada = $2 AND grupo = $3::uuid AND operacao = 'alteracao'`, [ibge, c.camada, grupo]);
      if (!alvo.rows[0].n) throw erroHttp(404, 'nenhuma alteração desta mesclagem no histórico');
      // volta campos e atributos ao "antes"; a geometria não muda. O que foi mexido depois (alterado, excluído, restaurado) fica como está.
      const r = await q(
        `WITH alvo AS (SELECT h.id AS hid, h.feicao_id, h.antes, h.depois FROM cad_historico h
                        WHERE h.cod_ibge = $1 AND h.camada = $2 AND h.grupo = $3::uuid AND h.operacao = 'alteracao'),
              mexidas AS (SELECT DISTINCT a.feicao_id FROM alvo a JOIN cad_historico h2
                            ON h2.cod_ibge = $1 AND h2.camada = $2 AND h2.feicao_id = a.feicao_id AND h2.id > a.hid),
              ok AS (SELECT a.* FROM alvo a WHERE NOT EXISTS (SELECT 1 FROM mexidas m WHERE m.feicao_id = a.feicao_id)),
              ant AS (SELECT t.id, ${H.estadoSQL(def, 't')} AS estado FROM ${def.tabela} t JOIN ok ON ok.feicao_id = t.id WHERE t.cod_ibge = $1),
              u AS (UPDATE ${def.tabela} AS t
                       SET (${def.campos.join(', ')}, atributos, atualizado_em) =
                           (SELECT ${def.campos.map(k => 'r.' + k).join(', ')}, ok.antes->'atributos', now()
                              FROM jsonb_populate_record(t, ok.antes - 'geom' - 'origem' - 'atributos') r)
                      FROM ok WHERE t.cod_ibge = $1 AND t.id = ok.feicao_id AND ${objSQL(def, 't')} = (ok.depois - 'geom' - 'origem')
                  RETURNING t.id, ${H.estadoSQL(def, 't')} AS estado),
              reg AS (INSERT INTO cad_historico (cod_ibge, camada, feicao_id, operacao, motivo, usuario_id, usuario_email, grupo, antes, depois)
                      SELECT $1, $2, u.id, 'alteracao', $4, $5, $6, $7::uuid, ant.estado, u.estado FROM u JOIN ant ON ant.id = u.id RETURNING feicao_id)
         SELECT (SELECT count(*) FROM reg)::int AS desfeitas, (SELECT count(*) FROM alvo)::int AS alteradas, (SELECT count(*) FROM mexidas)::int AS mexidas_depois`,
        [ibge, c.camada, grupo, motivo, req.usuario && req.usuario.id, req.usuario && req.usuario.email, novo]);
      const o = r.rows[0];
      return { camada: c.camada, grupo, grupo_desfazer: novo, alteradas: o.alteradas, desfeitas: o.desfeitas, mexidas_depois: o.mexidas_depois,
               fora: o.alteradas - o.desfeitas - o.mexidas_depois };
    });
    H.limparResumo(ibge);
    res.json(r);
  } catch (x) { H.falhaEdicao(res, x); }
});

module.exports = router;
module.exports._pedido = pedido;

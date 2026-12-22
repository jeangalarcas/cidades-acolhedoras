/**
 * SGA — Maquete digital georreferenciada (F060: Planalto nº 236 e 237) · regras em server/maquetes3d.js · tabelas da migração
 * 2026-12-22_maquetes_3d.sql e bucket privado "maquetes-3d" (sem a migração, as rotas respondem 503).
 *
 * /api/maquetes (login):
 *   GET    /:ibge/config                     o que o usuário pode, as opções e, para quem grava, os perfis do município
 *   GET    /:ibge/maquetes                   maquetes que o usuário pode ver, com o número de elementos e a área que ocupam
 *   POST   /:ibge/maquetes                   maquetes_gravar · { nome, descricao, acesso, perfis }
 *   PUT    /:ibge/maquete/:id                maquetes_gravar · corrige qualquer campo
 *   DELETE /:ibge/maquete/:id                maquetes_gravar · { motivo } — apaga os arquivos e marca a maquete e os elementos como excluídos
 *   GET    /:ibge/maquete/:id/elementos      elementos da maquete, com a posição e os atributos de posicionamento
 *   POST   /:ibge/maquete/:id/elementos      maquetes_gravar · multipart: arquivo (GLB), lon, lat, [nome]
 *   PUT    /:ibge/elemento/:id               maquetes_gravar · { nome, lon, lat, altura_m, escala, rumo_graus, inclinacao_graus, rotacao_graus, ancora, visivel }
 *   DELETE /:ibge/elemento/:id               maquetes_gravar · { motivo } — apaga o arquivo e mantém o registro, marcado como excluído
 *   GET    /:ibge/elemento/:id/link[?baixar=1]   endereço assinado de 10 minutos para o visualizador (ou para baixar, com o nome)
 *
 * Quem vê (Planalto nº 237): maquete "todos" — quem tem pesquisa no município; "perfis" — só os perfis escolhidos. O administrador
 * e quem tem maquetes_gravar veem todas. Maquete que o usuário não vê responde 404, como se não existisse.
 */
const express = require('express');
const multer = require('multer');
const crypto = require('node:crypto');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const M = require('../maquetes3d');

const { erroHttp } = M;
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const ARM = { bucket: M.BUCKET, timeoutMs: 180000 };
function falha(res, e) {
  if (e && e.status === 503 && /local dos anexos/.test(e.message || '')) return res.status(503).json({ erro: 'o local das maquetes ainda não foi criado neste ambiente; nada foi gravado' });
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}));
  if (e && e.code === '42P01' && /"m3d_/.test(e.message || '')) return res.status(503).json({ erro: 'as maquetes digitais ainda não foram habilitadas neste ambiente', habilitado: false });
  console.error('[maquetes3d]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar as maquetes digitais' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};

/** o que o usuário pode: ver (pesquisa), gravar (maquetes_gravar) e o perfil, para as maquetes de acesso "perfis" */
async function nivel(req, ibge) {
  const a = await PERM.acessoDe(req.usuario, ibge), r = a.recursos;
  const gravar = a.admin || r.includes('maquetes_gravar');
  return { admin: a.admin, gravar, ver: gravar || r.includes('pesquisa'), perfil: a.perfil };
}
async function leitor(req, ibge) {
  const n = await nivel(req, ibge);
  if (!n.ver) throw erroHttp(403, PERM.texto403('pesquisa'));
  return n;
}
async function exigirGravar(req, ibge) {
  const n = await nivel(req, ibge);
  if (!n.gravar) throw erroHttp(403, PERM.texto403('maquetes_gravar'));
  return n;
}
/* filtro de visibilidade em SQL ($k = ver todas, $k+1 = id do perfil) */
const VISIVEL = k => `(m.acesso = 'todos' OR $${k}::boolean OR ($${k + 1}::bigint IS NOT NULL AND $${k + 1}::bigint = ANY(m.perfis)))`;
const visivelPar = n => [n.admin || n.gravar, n.perfil ? n.perfil.id : null];

const COLS_MAQ = `m.id, m.nome, m.descricao, m.acesso, m.perfis, m.criado_por_email, m.criado_em, m.atualizado_por_email, m.atualizado_em`;
const maqSaida = (r, gravar) => {
  const o = { id: Number(r.id), nome: r.nome, descricao: r.descricao, acesso: r.acesso };
  if (r.n_elementos !== undefined) o.n_elementos = Number(r.n_elementos);
  if (r.w != null) o.area = [Number(r.w), Number(r.s), Number(r.l), Number(r.n)];
  if (gravar) Object.assign(o, { perfis: (r.perfis || []).map(Number), criado_por_email: r.criado_por_email, criado_em: r.criado_em,
    atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
  return o;
};
const COLS_EL = `e.id, e.maquete_id, e.nome, e.tamanho, e.info, extensions.ST_X(e.geom) AS lon, extensions.ST_Y(e.geom) AS lat, e.altura_m::float8 AS altura_m,
  e.escala::float8 AS escala, e.rumo_graus::float8 AS rumo_graus, e.inclinacao_graus::float8 AS inclinacao_graus, e.rotacao_graus::float8 AS rotacao_graus,
  e.ancora, e.visivel, e.enviado_por_email, e.enviado_em, e.atualizado_por_email, e.atualizado_em`;
const elSaida = (r, gravar) => {
  const o = { id: Number(r.id), maquete_id: Number(r.maquete_id), nome: r.nome, tamanho: Number(r.tamanho), info: r.info || {}, lon: Number(r.lon), lat: Number(r.lat),
    altura_m: Number(r.altura_m), escala: Number(r.escala), rumo_graus: Number(r.rumo_graus), inclinacao_graus: Number(r.inclinacao_graus),
    rotacao_graus: Number(r.rotacao_graus), ancora: r.ancora, visivel: !!r.visivel };
  if (gravar) Object.assign(o, { enviado_por_email: r.enviado_por_email, enviado_em: r.enviado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
  return o;
};

async function maqDe(ibge, id, n) {
  const r = (await db.query(`SELECT ${COLS_MAQ} FROM m3d_maquetes m WHERE m.cod_ibge = $1 AND m.id = $2 AND m.excluido_em IS NULL AND ${VISIVEL(3)}`,
    [ibge, id, ...visivelPar(n)])).rows[0];
  if (!r) throw erroHttp(404, 'maquete não encontrada');
  return r;
}
async function elDe(ibge, id, n) {
  const r = (await db.query(`SELECT ${COLS_EL}, e.caminho FROM m3d_elementos e JOIN m3d_maquetes m ON m.id = e.maquete_id
                              WHERE e.cod_ibge = $1 AND e.id = $2 AND e.excluido_em IS NULL AND m.excluido_em IS NULL AND ${VISIVEL(3)}`, [ibge, id, ...visivelPar(n)])).rows[0];
  if (!r) throw erroHttp(404, 'elemento não encontrado');
  return r;
}
/** os perfis escolhidos têm de ser do próprio município */
async function conferirPerfis(ibge, ids) {
  if (!ids || !ids.length) return;
  const { rows } = await db.query(`SELECT id FROM seg_perfis WHERE cod_ibge = $1 AND excluido_em IS NULL AND id = ANY($2::bigint[])`, [ibge, ids]);
  const achados = new Set(rows.map(r => Number(r.id))), fora = ids.filter(i => !achados.has(i));
  if (fora.length) throw erroHttp(400, 'perfil que não é deste município: ' + fora.join(', '));
}

/* ── configuração e maquetes ───────────────────────────────────────────── */
router.get('/:ibge/config', exigirLogin, rota(async (req, res, ibge) => {
  const n = await leitor(req, ibge);
  const o = { gravar: n.gravar, admin: n.admin, acessos: M.ACESSOS, ancoras: M.ANCORAS, limites: M.LIMITES, tamanho_max: M.TAMANHO_MAX, max_elementos: M.MAX_ELEMENTOS };
  if (n.gravar) o.perfis = (await db.query(`SELECT id, nome FROM seg_perfis WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY lower(nome), id`, [ibge])).rows.map(r => ({ id: Number(r.id), nome: r.nome }));
  res.set('Cache-Control', 'no-store').json(o);
}));

router.get('/:ibge/maquetes', exigirLogin, rota(async (req, res, ibge) => {
  const n = await leitor(req, ibge);
  const { rows } = await db.query(
    `SELECT ${COLS_MAQ}, count(e.id) AS n_elementos, min(extensions.ST_X(e.geom)) AS w, min(extensions.ST_Y(e.geom)) AS s, max(extensions.ST_X(e.geom)) AS l, max(extensions.ST_Y(e.geom)) AS n
       FROM m3d_maquetes m LEFT JOIN m3d_elementos e ON e.maquete_id = m.id AND e.excluido_em IS NULL
      WHERE m.cod_ibge = $1 AND m.excluido_em IS NULL AND ${VISIVEL(2)}
      GROUP BY m.id ORDER BY lower(m.nome), m.id`, [ibge, ...visivelPar(n)]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => maqSaida(r, n.gravar)) });
}));

router.post('/:ibge/maquetes', exigirLogin, rota(async (req, res, ibge) => {
  await exigirGravar(req, ibge);
  const o = M.conferirMaquete(req.body);
  await conferirPerfis(ibge, o.perfis);
  const { rows } = await db.query(`INSERT INTO m3d_maquetes AS m (cod_ibge, nome, descricao, acesso, perfis, criado_por_email) VALUES ($1, $2, $3, $4, $5::bigint[], $6) RETURNING ${COLS_MAQ}`,
    [ibge, o.nome, o.descricao, o.acesso, o.perfis, quem(req)]);
  res.status(201).json({ ok: true, maquete: maqSaida(Object.assign(rows[0], { n_elementos: 0 }), true) });
}));

router.put('/:ibge/maquete/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const atual = await maqDe(ibge, id, n);
  const o = M.conferirMaquete(req.body, true), campos = Object.keys(o);
  if ('perfis' in o) await conferirPerfis(ibge, o.perfis);
  if (!campos.length) return res.json({ ok: true, nada: true, maquete: maqSaida(atual, true) });
  const sets = campos.map((k, i) => k + ' = $' + (i + 3) + (k === 'perfis' ? '::bigint[]' : ''));
  const { rows } = await db.query(`UPDATE m3d_maquetes m SET ${sets.join(', ')}, atualizado_por_email = $${campos.length + 3}, atualizado_em = now()
                                    WHERE m.cod_ibge = $1 AND m.id = $2 AND m.excluido_em IS NULL RETURNING ${COLS_MAQ}`, [ibge, id, ...campos.map(k => o[k]), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'maquete não encontrada');
  res.json({ ok: true, maquete: maqSaida(rows[0], true) });
}));

router.delete('/:ibge/maquete/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const motivo = M.txt(req.body && req.body.motivo, 500) || '';
  if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da exclusão (pelo menos 5 caracteres)');
  await maqDe(ibge, id, n);
  const { rows } = await db.query(`SELECT id, caminho FROM m3d_elementos WHERE maquete_id = $1 AND excluido_em IS NULL ORDER BY id`, [id]);
  let apagados = 0;
  for (let k = 0; k < rows.length; k += 500) {           // primeiro os arquivos, em lotes; cada lote apagado é marcado logo em seguida
    const lote = rows.slice(k, k + 500);
    await A.remover(lote.map(r => r.caminho), ARM);
    await db.query(`UPDATE m3d_elementos SET excluido_em = now(), excluido_por_email = $2, excluido_motivo = $3 WHERE id = ANY($1::bigint[]) AND excluido_em IS NULL`,
      [lote.map(r => Number(r.id)), quem(req), 'maquete excluída: ' + motivo]);
    apagados += lote.length;
  }
  await db.query(`UPDATE m3d_maquetes SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id, quem(req), motivo]);
  res.json({ ok: true, elementos_excluidos: apagados });
}));

/* ── elementos ─────────────────────────────────────────────────────────── */
router.get('/:ibge/maquete/:id/elementos', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await leitor(req, ibge);
  await maqDe(ibge, id, n);
  const { rows } = await db.query(`SELECT ${COLS_EL} FROM m3d_elementos e WHERE e.maquete_id = $1 AND e.excluido_em IS NULL ORDER BY lower(e.nome), e.id`, [id]);
  res.set('Cache-Control', 'no-store').json({ itens: rows.map(r => elSaida(r, n.gravar)) });
}));

/* o corpo (até 50 MB) só é lido depois de conferida a permissão */
const upload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: M.TAMANHO_MAX, fields: 8, fieldSize: 2000 } });
const receber = (req, res, next) => upload.single('arquivo')(req, res, err => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'o arquivo passa do limite de ' + Math.round(M.TAMANHO_MAX / 1048576) + ' MB' });
  res.status(400).json({ erro: 'envio inválido: mande um arquivo no campo "arquivo"' });
});
router.post('/:ibge/maquete/:id/elementos', PERM.exigirPermissao('maquetes_gravar'), receber, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  await maqDe(ibge, id, n);
  const b = req.body || {}, f = req.file;
  if (!f || !f.buffer || !f.buffer.length) throw erroHttp(400, 'nenhum arquivo recebido');
  const pos = M.conferirPosicao(b.lon, b.lat);
  if (!pos) throw erroHttp(400, 'informe a longitude e a latitude do elemento, em graus decimais');
  const qt = (await db.query(`SELECT count(*)::int AS n FROM m3d_elementos WHERE maquete_id = $1 AND excluido_em IS NULL`, [id])).rows[0].n;
  if (qt >= M.MAX_ELEMENTOS) throw erroHttp(409, 'limite de ' + M.MAX_ELEMENTOS + ' elementos atingido nesta maquete');
  const info = M.lerGlb(f.buffer);
  const nomeArq = A.nomeDoEnvio(f.originalname).replace(/\.glb$/i, '');
  const nome = M.txt(b.nome, 120) || M.txt(nomeArq, 120) || 'elemento';
  const caminho = ibge + '/' + id + '/' + crypto.randomUUID() + '.glb';
  await A.enviar(caminho, f.buffer, M.TIPO, ARM);
  try {
    const { rows } = await db.query(
      `INSERT INTO m3d_elementos AS e (maquete_id, cod_ibge, nome, caminho, tamanho, info, geom, enviado_por_email)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, extensions.ST_SetSRID(extensions.ST_MakePoint($7::float8, $8::float8), 4326), $9) RETURNING ${COLS_EL}`,
      [id, ibge, nome, caminho, f.buffer.length, JSON.stringify(info), pos.lon, pos.lat, quem(req)]);
    res.status(201).json({ ok: true, elemento: elSaida(rows[0], true) });
  } catch (e) {
    try { await A.remover([caminho], ARM); } catch (_) { console.error('[maquetes3d] arquivo sem registro ficou no armazenamento: ' + caminho); }
    throw e;
  }
}));

router.put('/:ibge/elemento/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const atual = await elDe(ibge, id, n);
  const o = M.conferirElemento(req.body, true), sets = [], p = [ibge, id];
  const add = (sql, ...v) => { const base = p.length; p.push(...v); sets.push(sql.replace(/\$(\d)/g, (_, k) => '$' + (base + Number(k)))); };
  for (const k of ['nome', 'altura_m', 'escala', 'rumo_graus', 'inclinacao_graus', 'rotacao_graus', 'ancora', 'visivel']) if (k in o) add(k + ' = $1', o[k]);
  if ('lon' in o) add(`geom = extensions.ST_SetSRID(extensions.ST_MakePoint($1::float8, $2::float8), 4326)`, o.lon, o.lat);
  if (!sets.length) return res.json({ ok: true, nada: true, elemento: elSaida(atual, true) });
  p.push(quem(req));
  const { rows } = await db.query(`UPDATE m3d_elementos e SET ${sets.join(', ')}, atualizado_por_email = $${p.length}, atualizado_em = now()
                                    WHERE e.cod_ibge = $1 AND e.id = $2 AND e.excluido_em IS NULL RETURNING ${COLS_EL}`, p);
  if (!rows[0]) throw erroHttp(404, 'elemento não encontrado');
  res.json({ ok: true, elemento: elSaida(rows[0], true) });
}));

router.delete('/:ibge/elemento/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const motivo = M.txt(req.body && req.body.motivo, 500) || '';
  if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da exclusão (pelo menos 5 caracteres)');
  const r = await elDe(ibge, id, n);
  await A.remover([r.caminho], ARM);                         // primeiro o arquivo: se falhar, o registro continua valendo
  await db.query(`UPDATE m3d_elementos SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id, quem(req), motivo]);
  res.json({ ok: true });
}));

router.get('/:ibge/elemento/:id/link', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await leitor(req, ibge);
  const r = await elDe(ibge, id, n), baixar = req.query.baixar === '1';
  const l = await A.assinar(r.caminho, baixar ? r.nome.replace(/[\\/:*?"<>|]+/g, '_') + '.glb' : null, ARM);
  if (baixar) { try { require('./acessos').registrar(req.usuario, 'exportacao', 'elemento de maquete ' + r.id + ': ' + r.nome, req); } catch (_) {} }
  res.set('Cache-Control', 'no-store').json({ url: l.url, expira_em_s: l.expira_em_s, nome: r.nome });
}));

module.exports = router;

/**
 * SGA — Pastas e subpastas das camadas do município (F039: Luiziana nº 64 a 67; Treze de Maio nº 77) · regras em server/camadasPastas.js ·
 * tabelas da migração 2026-12-26_camadas_pastas.sql (sem ela, só estas rotas respondem 503; as camadas seguem funcionando).
 *
 * /api/camadas (login):
 *   GET    /:ibge/pastas[?tipo=vetorial|base]   pesquisa ou camadas_gravar · o modo de apresentação do município, as pastas da árvore pedida e, na
 *                                               das vetoriais, a pasta de cada camada que a pessoa vê
 *   PUT    /:ibge/apresentacao                  camadas_gravar · { modo: 'lista' | 'pastas' }
 *   POST   /:ibge/pastas                        camadas_gravar · { nome[, pai_id, tipo] } — pasta na raiz, ou subpasta de pai_id
 *   PUT    /:ibge/pasta/:pid                    camadas_gravar · { nome } renomeia; { pai_id } move (null: para a raiz); os dois juntos também
 *   DELETE /:ibge/pasta/:pid                    camadas_gravar · exclui a pasta; as subpastas e as camadas dela passam para a pasta de cima (ou
 *                                               ficam sem pasta); nenhuma camada é excluída (Luiziana nº 66)
 *   PUT    /:ibge/camada/:id/pasta              camadas_gravar · { pasta_id } — põe a camada vetorial numa pasta (null: tira da pasta)
 *
 * Uma pasta nunca vai para dentro dela mesma nem de uma subpasta dela (Luiziana nº 67). As mudanças na árvore de um município entram uma de cada
 * vez (trava do banco), para dois pedidos ao mesmo tempo não fecharem uma volta. Pasta de outro município ou de outra árvore responde 404.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const C = require('../camadasVetoriais');
const P = require('../camadasPastas');
const { idDe, quem, exigir, exigirLer, transacao } = require('./camadasVetoriais')._h;

const { erroHttp } = C;
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cam_(pastas|apresentacao)"/.test(e.message || '')) return res.status(503).json({ erro: 'as pastas das camadas ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma pasta com esse nome neste lugar' });
  console.error('[pastas]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar as pastas das camadas' });
}
/** confere o município e o número que vem no endereço (a pasta, ou a camada), e trata as falhas */
const rota = (oque, fn) => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let n = null; if (oque) { n = idDe(req.params.n); if (n == null) return res.status(400).json({ erro: oque + ' inválida' }); }
  try { await fn(req, res, parseInt(s, 10), n); } catch (e) { falha(res, e); }
};
const PCOLS = `id, nome, pai_id, ordem, tipo`;
const pasta = r => ({ id: Number(r.id), nome: r.nome, pai_id: r.pai_id == null ? null : Number(r.pai_id), ordem: r.ordem, tipo: r.tipo });
/** as pastas de uma árvore do município */
async function pastasDe(q, ibge, tipo) {
  return (await q(`SELECT ${PCOLS} FROM cam_pastas WHERE cod_ibge = $1 AND tipo = $2 ORDER BY ordem, lower(nome), id`, [ibge, tipo])).rows.map(pasta);
}
/** uma mudança na árvore do município de cada vez */
const mudar = (ibge, fn) => transacao(async q => { await q(`SELECT pg_advisory_xact_lock(hashtext('cam_pastas'), $1::int)`, [ibge]); return fn(q); });
async function pastaDe(q, ibge, pid) {
  const r = (await q(`SELECT ${PCOLS} FROM cam_pastas WHERE cod_ibge = $1 AND id = $2`, [ibge, pid])).rows[0];
  if (!r) throw erroHttp(404, 'pasta não encontrada');
  return pasta(r);
}

router.get('/:ibge/pastas', exigirLogin, rota(null, async (req, res, ibge) => {
  const estados = await exigirLer(req, ibge), tipo = P.conferirTipo(req.query.tipo), q = db.query.bind(db);
  const pastas = await pastasDe(q, ibge, tipo), m = (await q(`SELECT modo FROM cam_apresentacao WHERE cod_ibge = $1`, [ibge])).rows[0];
  // a pasta de cada camada vetorial que a pessoa vê; pasta que não está mais na árvore não conta (a coluna não tem chave estrangeira)
  const cs = tipo !== 'vetorial' ? [] : (await q(`SELECT id, pasta_id FROM cam_camadas WHERE cod_ibge = $1 AND excluido_em IS NULL AND pasta_id IS NOT NULL AND ($2::text[] IS NULL OR estado = ANY($2)) ORDER BY id`, [ibge, estados])).rows;
  res.set('Cache-Control', 'no-store').json({ habilitado: true, modo: m ? m.modo : P.MODOS[0], tipo, limites: { pastas: P.MAX_PASTAS, niveis: P.MAX_NIVEIS },
    pastas: pastas.map(x => ({ id: x.id, nome: x.nome, pai_id: x.pai_id, ordem: x.ordem })),
    camadas: cs.map(c => ({ id: Number(c.id), pasta_id: Number(c.pasta_id) })).filter(c => pastas.some(x => x.id === c.pasta_id)) });
}));

router.put('/:ibge/apresentacao', exigirLogin, rota(null, async (req, res, ibge) => {
  await exigir(req, ibge, 'camadas_gravar');
  const modo = P.conferirModo((req.body || {}).modo);
  await db.query(`INSERT INTO cam_apresentacao (cod_ibge, modo, atualizado_por_email) VALUES ($1, $2, $3)
                  ON CONFLICT (cod_ibge) DO UPDATE SET modo = EXCLUDED.modo, atualizado_por_email = EXCLUDED.atualizado_por_email, atualizado_em = now()`, [ibge, modo, quem(req)]);
  res.json({ modo });
}));

router.post('/:ibge/pastas', exigirLogin, rota(null, async (req, res, ibge) => {
  await exigir(req, ibge, 'camadas_gravar');
  const b = req.body || {}, nome = P.conferirNome(b.nome), pai = P.conferirPai(b.pai_id), tipo = P.conferirTipo(b.tipo);
  const r = await mudar(ibge, async q => {
    const ps = await pastasDe(q, ibge, tipo);
    if (ps.length >= P.MAX_PASTAS) throw erroHttp(409, 'limite de ' + P.MAX_PASTAS + ' pastas por município');
    P.conferirLugar(ps, null, pai);
    return (await q(`INSERT INTO cam_pastas (cod_ibge, tipo, nome, pai_id, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $5) RETURNING ${PCOLS}`, [ibge, tipo, nome, pai == null ? null : pai, quem(req)])).rows[0];
  });
  res.status(201).json(pasta(r));
}));

router.put('/:ibge/pasta/:n', exigirLogin, rota('pasta', async (req, res, ibge, pid) => {
  await exigir(req, ibge, 'camadas_gravar');
  const b = req.body || {}, pai = P.conferirPai(b.pai_id);
  if (b.nome === undefined && pai === undefined) throw erroHttp(400, 'informe o nome novo ou a pasta de destino');
  const nome = b.nome === undefined ? null : P.conferirNome(b.nome);
  const r = await mudar(ibge, async q => {
    const p = await pastaDe(q, ibge, pid);
    if (pai !== undefined) P.conferirLugar(await pastasDe(q, ibge, p.tipo), pid, pai);
    return (await q(`UPDATE cam_pastas SET nome = COALESCE($2, nome), pai_id = $3, atualizado_por_email = $4, atualizado_em = now() WHERE id = $1 RETURNING ${PCOLS}`,
      [pid, nome, pai === undefined ? p.pai_id : pai, quem(req)])).rows[0];
  });
  res.json(pasta(r));
}));

router.delete('/:ibge/pasta/:n', exigirLogin, rota('pasta', async (req, res, ibge, pid) => {
  await exigir(req, ibge, 'camadas_gravar');
  const r = await mudar(ibge, async q => {
    const p = await pastaDe(q, ibge, pid);
    // o que estava na pasta passa para a pasta de cima (ou fica sem pasta): nenhuma camada é excluída
    let sub;
    try { sub = await q(`UPDATE cam_pastas SET pai_id = $2 WHERE pai_id = $1`, [pid, p.pai_id]); }
    catch (e) {
      if (e.code !== '23505') throw e;
      throw erroHttp(409, 'uma subpasta desta pasta tem o mesmo nome de outra pasta do lugar para onde iria: renomeie uma delas antes de excluir');
    }
    const cam = await q(`UPDATE cam_camadas SET pasta_id = $2 WHERE pasta_id = $1 AND cod_ibge = $3`, [pid, p.pai_id, ibge]);
    await q(`DELETE FROM cam_pastas WHERE id = $1`, [pid]);
    return { excluida: pid, para: p.pai_id, subpastas: sub.rowCount, camadas: cam.rowCount };
  });
  res.json(r);
}));

router.put('/:ibge/camada/:n/pasta', exigirLogin, rota('camada', async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const destino = P.conferirPai((req.body || {}).pasta_id);
  if (destino === undefined) throw erroHttp(400, 'informe a pasta da camada, ou vazio para tirá-la da pasta');
  await mudar(ibge, async q => {
    if (destino != null && (await pastaDe(q, ibge, destino)).tipo !== 'vetorial') throw erroHttp(404, 'pasta não encontrada');
    const up = await q(`UPDATE cam_camadas SET pasta_id = $3 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id, destino]);
    if (!up.rowCount) throw erroHttp(404, 'camada não encontrada');
  });
  res.json({ id, pasta_id: destino });
}));

module.exports = router;

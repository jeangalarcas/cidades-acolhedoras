/**
 * SGA — Pastas e subpastas das camadas do município (F039: Luiziana nº 64 a 67; Treze de Maio nº 77) · regras em server/camadasPastas.js ·
 * tabelas da migração 2026-12-26_camadas_pastas.sql (sem ela, só estas rotas respondem 503; as camadas seguem funcionando).
 *
 * /api/camadas (login):
 *   GET    /:ibge/pastas[?tipo=vetorial|base]   pesquisa ou camadas_gravar · o modo de apresentação do município, as pastas da árvore pedida e, na
 *                                               das vetoriais, a pasta de cada camada que a pessoa vê; na das base, todas as camadas base
 *                                               que ela vê (id, nome, grupo, ativo e pasta, ou nulo)
 *   PUT    /:ibge/apresentacao                  camadas_gravar · { modo: 'lista' | 'pastas' }
 *   POST   /:ibge/pastas                        camadas_gravar · { nome[, pai_id, tipo] } — pasta na raiz, ou subpasta de pai_id
 *   PUT    /:ibge/pasta/:pid                    camadas_gravar · { nome } renomeia; { pai_id } move (null: para a raiz); os dois juntos também
 *   DELETE /:ibge/pasta/:pid                    camadas_gravar · exclui a pasta; as subpastas e as camadas dela passam para a pasta de cima (ou
 *                                               ficam sem pasta); nenhuma camada é excluída (Luiziana nº 66)
 *   PUT    /:ibge/camada/:id/pasta              camadas_gravar · { pasta_id } — põe a camada vetorial numa pasta (null: tira da pasta)
 *   PUT    /:ibge/base/:id/pasta                camadas_gravar · { pasta_id } — o mesmo para uma camada base (a desativada, só o administrador)
 *   PUT    /:ibge/ordem                         camadas_gravar · { camada | pasta[, tipo, pasta_id, antes] } — ordem de sobreposição (F040; Luiziana nº 68,
 *                                               Treze de Maio nº 80): põe a camada ou a pasta em pasta_id (nulo: na raiz; sem o campo: onde está), logo
 *                                               antes de `antes` (outra camada, ou outra pasta, do mesmo lugar; vazio: no fim)
 *
 * A coluna ordem das camadas acompanha sempre a lista: em lista simples, a ordem escolhida; em pastas, a da árvore (toda mudança a acerta).
 * A primeira da lista é desenhada por cima. Na consulta pública, o modo e as pastas saem por /api/publico/:ibge/camadas (publicas(), abaixo).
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
  if (e && e.code === '42P01' && /"cam_(pastas|apresentacao|pasta_bases)"/.test(e.message || '')) return res.status(503).json({ erro: 'as pastas das camadas ainda não foram habilitadas neste ambiente', habilitado: false });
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
const TABELA = { pasta: 'cam_pastas', vetorial: 'cam_camadas', base: 'mapa_camadas_base' };
/** grava a posição de cada um na lista (1, 2, 3...), só onde mudou */
const gravarOrdem = (q, tabela, ids) => q(`UPDATE ${tabela} t SET ordem = x.n FROM unnest($1::bigint[]) WITH ORDINALITY x(id, n) WHERE t.id = x.id AND t.ordem IS DISTINCT FROM x.n::int`, [ids]);
/** todas as camadas de uma árvore, na ordem da lista: { id, pasta_id } */
async function camadasDe(q, ibge, tipo) {
  const { rows } = await q(tipo === 'base' ? `SELECT b.id, p.pasta_id FROM mapa_camadas_base b LEFT JOIN cam_pasta_bases p ON p.base_id = b.id WHERE b.cod_ibge = $1 ORDER BY b.ordem, b.grupo, b.id`
    : `SELECT id, pasta_id FROM cam_camadas WHERE cod_ibge = $1 AND excluido_em IS NULL ORDER BY ordem, lower(nome), id`, [ibge]);
  return rows.map(c => ({ id: Number(c.id), pasta_id: c.pasta_id == null ? null : Number(c.pasta_id) }));
}
/** em pastas, a ordem das camadas passa a ser a da árvore */
async function acertarOrdem(q, ibge) {
  const m = (await q(`SELECT modo FROM cam_apresentacao WHERE cod_ibge = $1`, [ibge])).rows[0];
  if (!m || m.modo !== 'pastas') return;
  for (const tipo of P.TIPOS) await gravarOrdem(q, TABELA[tipo], P.achatar(await pastasDe(q, ibge, tipo), await camadasDe(q, ibge, tipo)));
}
/** uma mudança na árvore do município de cada vez; no fim, a ordem das camadas acompanha a árvore */
const mudar = (ibge, fn) => transacao(async q => {
  await q(`SELECT pg_advisory_xact_lock(hashtext('cam_pastas'), $1::int)`, [ibge]);
  const r = await fn(q);
  await acertarOrdem(q, ibge);
  return r;
});
/** depois de incluir ou alterar uma camada por outra rota: a camada já está gravada, então uma falha aqui não vira erro para a pessoa */
const arrumar = ibge => mudar(ibge, () => null).catch(e => { if (e.code !== '42P01') console.error('[pastas] ordem', e.message); });
async function pastaDe(q, ibge, pid) {
  const r = (await q(`SELECT ${PCOLS} FROM cam_pastas WHERE cod_ibge = $1 AND id = $2`, [ibge, pid])).rows[0];
  if (!r) throw erroHttp(404, 'pasta não encontrada');
  return pasta(r);
}

/** as camadas base do município (a desativada, só para o administrador), cada uma com a pasta dela */
async function basesDe(q, ibge, admin, pastas) {
  const { rows } = await q(`SELECT b.id, b.nome, b.grupo, b.ativo, p.pasta_id FROM mapa_camadas_base b LEFT JOIN cam_pasta_bases p ON p.base_id = b.id
                             WHERE b.cod_ibge = $1 AND (b.ativo OR $2) ORDER BY b.ordem, b.grupo, b.id`, [ibge, admin]);
  return rows.map(b => ({ id: Number(b.id), nome: b.nome, grupo: b.grupo, ativo: b.ativo, pasta_id: pastas.some(x => x.id === Number(b.pasta_id)) ? Number(b.pasta_id) : null }));
}
/** para a consulta pública: o modo do município e, em pastas, só as que levam a uma das camadas `ids`, com a pasta de cada uma.
 *  Em lista simples nenhum nome de pasta sai. Sem as tabelas das pastas, vale a lista */
async function publicas(ibge, ids) {
  const q = db.query.bind(db), lista = { modo: P.MODOS[0], pastas: [], pastaDe: {} };
  try {
    const m = (await q(`SELECT modo FROM cam_apresentacao WHERE cod_ibge = $1`, [ibge])).rows[0];
    if (!m || m.modo !== 'pastas') return lista;
    const ps = await pastasDe(q, ibge, 'vetorial'), pastaDe = {};
    (await q(`SELECT id, pasta_id FROM cam_camadas WHERE id = ANY($1)`, [ids])).rows.forEach(c => { if (ps.some(x => x.id === Number(c.pasta_id))) pastaDe[c.id] = Number(c.pasta_id); });
    return { modo: m.modo, pastas: P.comCamadas(ps, Object.values(pastaDe)).map(x => ({ id: x.id, nome: x.nome, pai_id: x.pai_id })), pastaDe };
  } catch (e) { if (e.code !== '42P01') throw e; return lista; }
}

router.get('/:ibge/pastas', exigirLogin, rota(null, async (req, res, ibge) => {
  const estados = await exigirLer(req, ibge), tipo = P.conferirTipo(req.query.tipo), q = db.query.bind(db);
  const pastas = await pastasDe(q, ibge, tipo), m = (await q(`SELECT modo FROM cam_apresentacao WHERE cod_ibge = $1`, [ibge])).rows[0];
  // a pasta de cada camada vetorial que a pessoa vê; pasta que não está mais na árvore não conta (a coluna não tem chave estrangeira)
  const cs = tipo === 'base' ? await basesDe(q, ibge, !!req.usuario.admin, pastas) : (await q(`SELECT id, pasta_id FROM cam_camadas WHERE cod_ibge = $1 AND excluido_em IS NULL AND pasta_id IS NOT NULL AND ($2::text[] IS NULL OR estado = ANY($2)) ORDER BY id`, [ibge, estados])).rows;
  res.set('Cache-Control', 'no-store').json({ habilitado: true, modo: m ? m.modo : P.MODOS[0], tipo, limites: { pastas: P.MAX_PASTAS, niveis: P.MAX_NIVEIS },
    pastas: pastas.map(x => ({ id: x.id, nome: x.nome, pai_id: x.pai_id, ordem: x.ordem })),
    camadas: tipo === 'base' ? cs : cs.map(c => ({ id: Number(c.id), pasta_id: Number(c.pasta_id) })).filter(c => pastas.some(x => x.id === c.pasta_id)) });
}));

router.put('/:ibge/apresentacao', exigirLogin, rota(null, async (req, res, ibge) => {
  await exigir(req, ibge, 'camadas_gravar');
  const modo = P.conferirModo((req.body || {}).modo);
  await mudar(ibge, q => q(`INSERT INTO cam_apresentacao (cod_ibge, modo, atualizado_por_email) VALUES ($1, $2, $3)
                  ON CONFLICT (cod_ibge) DO UPDATE SET modo = EXCLUDED.modo, atualizado_por_email = EXCLUDED.atualizado_por_email, atualizado_em = now()`, [ibge, modo, quem(req)]));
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
    const destino = pai === undefined ? p.pai_id : pai;
    // levada para outro lugar, vai para o fim das pastas de lá, se alguém já as pôs em ordem
    const ordem = destino === p.pai_id ? p.ordem : (await q(`SELECT COALESCE(NULLIF(max(ordem), 0) + 1, 0) AS n FROM cam_pastas WHERE cod_ibge = $1 AND tipo = $2 AND pai_id IS NOT DISTINCT FROM $3`, [ibge, p.tipo, destino])).rows[0].n;
    return (await q(`UPDATE cam_pastas SET nome = COALESCE($2, nome), pai_id = $3, ordem = $5, atualizado_por_email = $4, atualizado_em = now() WHERE id = $1 RETURNING ${PCOLS}`,
      [pid, nome, destino, quem(req), ordem])).rows[0];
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
    // a ligação da camada base sai com a pasta (exclusão em cascata): só fica a que sobe para a pasta de cima
    const cam = p.tipo === 'vetorial' ? await q(`UPDATE cam_camadas SET pasta_id = $2 WHERE pasta_id = $1 AND cod_ibge = $3`, [pid, p.pai_id, ibge])
      : p.pai_id == null ? await q(`DELETE FROM cam_pasta_bases WHERE pasta_id = $1`, [pid]) : await q(`UPDATE cam_pasta_bases SET pasta_id = $2 WHERE pasta_id = $1`, [pid, p.pai_id]);
    await q(`DELETE FROM cam_pastas WHERE id = $1`, [pid]);
    return { excluida: pid, para: p.pai_id, subpastas: sub.rowCount, camadas: cam.rowCount };
  });
  res.json(r);
}));

/** a pasta que vem no pedido (nulo: tirar da pasta) */
const destinoDe = req => {
  const d = P.conferirPai((req.body || {}).pasta_id);
  if (d === undefined) throw erroHttp(400, 'informe a pasta da camada, ou vazio para tirá-la da pasta');
  return d;
};
/** a camada (vetorial ou base) que a pessoa pode mover: a base desativada, só o administrador */
async function exigirCamada(q, req, ibge, tipo, id) {
  const r = tipo === 'base' ? await q(`SELECT 1 FROM mapa_camadas_base WHERE cod_ibge = $1 AND id = $2 AND (ativo OR $3) FOR UPDATE`, [ibge, id, !!req.usuario.admin])
    : await q(`SELECT 1 FROM cam_camadas WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL FOR UPDATE`, [ibge, id]);
  if (!r.rowCount) throw erroHttp(404, tipo === 'base' ? 'camada base não encontrada' : 'camada não encontrada');
}
/** põe a camada numa pasta da árvore dela (nulo: tira da pasta) */
async function porNaPasta(q, req, ibge, tipo, id, destino) {
  if (destino != null && (await pastaDe(q, ibge, destino)).tipo !== tipo) throw erroHttp(404, 'pasta não encontrada');
  await exigirCamada(q, req, ibge, tipo, id);
  if (tipo === 'vetorial') await q(`UPDATE cam_camadas SET pasta_id = $2 WHERE id = $1`, [id, destino]);
  else if (destino == null) await q(`DELETE FROM cam_pasta_bases WHERE base_id = $1`, [id]);
  else await q(`INSERT INTO cam_pasta_bases (base_id, pasta_id, cod_ibge) VALUES ($1, $2, $3) ON CONFLICT (base_id) DO UPDATE SET pasta_id = EXCLUDED.pasta_id`, [id, destino, ibge]);
}
router.put('/:ibge/camada/:n/pasta', exigirLogin, rota('camada', async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const destino = destinoDe(req);
  await mudar(ibge, q => porNaPasta(q, req, ibge, 'vetorial', id, destino));
  res.json({ id, pasta_id: destino });
}));

router.put('/:ibge/base/:n/pasta', exigirLogin, rota('camada base', async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const destino = destinoDe(req);
  await mudar(ibge, q => porNaPasta(q, req, ibge, 'base', id, destino));
  res.json({ id, pasta_id: destino });
}));

router.put('/:ibge/ordem', exigirLogin, rota(null, async (req, res, ibge) => {
  await exigir(req, ibge, 'camadas_gravar');
  const b = req.body || {}, item = P.conferirItem(b), tipo = P.conferirTipo(b.tipo), destino = P.conferirPai(b.pasta_id), antes = P.conferirAntes(b.antes);
  await mudar(ibge, async q => {
    if (item.oque === 'pasta') {
      const ps = await pastasDe(q, ibge, tipo), p = ps.find(x => x.id === item.id);
      if (!p) throw erroHttp(404, 'pasta não encontrada');
      const pai = destino === undefined ? p.pai_id : destino;
      P.conferirLugar(ps, p.id, pai);
      const irmas = P.mover(ps.filter(x => x.pai_id === pai).map(x => x.id), p.id, antes);
      await q(`UPDATE cam_pastas SET pai_id = $2, atualizado_por_email = $3, atualizado_em = now() WHERE id = $1`, [p.id, pai, quem(req)]);
      return gravarOrdem(q, TABELA.pasta, irmas);
    }
    if (destino === undefined) await exigirCamada(q, req, ibge, tipo, item.id); else await porNaPasta(q, req, ibge, tipo, item.id, destino);
    const cs = await camadasDe(q, ibge, tipo);
    // com a pasta no pedido, a posição é entre as camadas dela
    if (destino !== undefined) P.mover(cs.filter(c => c.pasta_id === destino).map(c => c.id), item.id, antes);
    return gravarOrdem(q, TABELA[tipo], P.mover(cs.map(c => c.id), item.id, antes));
  });
  res.json({ ok: true });
}));

module.exports = router;
module.exports._h = { publicas, arrumar };

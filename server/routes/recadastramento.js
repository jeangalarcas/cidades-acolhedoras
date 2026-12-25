/**
 * SGA — Recadastramento, etapa 1: plano de trabalho por recadastrador (F142: Planalto nº 44, 45, 46 e 56) · regras em
 * server/recadastramento.js · tabelas da migração 2026-12-21_recadastramento.sql (sem elas, as rotas respondem 503).
 *
 *   GET    /api/recadastramento/:ibge/config                 login · etapas (nome e cor), se é administrador e o e-mail de login
 *   GET    /api/recadastramento/:ibge/planos[?meus=1]        login · administrador: todos; os demais: os planos em que são o recadastrador
 *   POST   /api/recadastramento/:ibge/planos                 admin · { nome, descricao, recadastrador_email, prazo, lote_ids, pular_ocupados }
 *   GET    /api/recadastramento/:ibge/plano/:id              admin ou o recadastrador · dados, resumo por etapa, lotes, andamento por dia e eventos
 *   PUT    /api/recadastramento/:ibge/plano/:id              admin · corrige nome, descrição, recadastrador, prazo e situação (aberto/concluído)
 *   DELETE /api/recadastramento/:ibge/plano/:id              admin · { motivo } — exclusão lógica; os lotes ficam livres para outro plano
 *   POST   /api/recadastramento/:ibge/plano/:id/lotes        admin · { lote_ids } ou { ponto: [lon, lat] }, { pular_ocupados } — inclui lotes
 *   DELETE /api/recadastramento/:ibge/plano/:id/lote/:lid    admin · tira o lote do plano (fica no histórico)
 *   PUT    /api/recadastramento/:ibge/plano/:id/lote/:lid    admin ou o recadastrador · { etapa, observacao, lon, lat, precisao_m }
 *   GET    /api/recadastramento/:ibge/plano/:id/geojson      admin ou o recadastrador · os lotes do plano com a etapa (camada do mapa)
 *   GET    /api/recadastramento/:ibge/camada?bbox=o,s,l,n    login · lotes dos planos abertos na área (admin: todos; os demais: os seus)
 *
 * Etapa 2 — campos do BIC que o aplicativo preenche (F143: Planalto nº 47) · regras em server/recadastramentoBic.js · tabelas da
 * migração 2026-12-23_recadastramento_bic_app.sql (sem elas, só estas quatro rotas respondem 503):
 *   GET    /api/recadastramento/:ibge/bic-app                configuração · campos ativos do BIC do lote e da edificação e quais vão ao aplicativo
 *   PUT    /api/recadastramento/:ibge/bic-app                configuração · { lote: [chaves], edificacao: [chaves] }
 *   GET    /api/recadastramento/:ibge/plano/:id/lote/:lid/bic admin ou o recadastrador · campos do aplicativo e valores do lote e das edificações dele
 *   PUT    /api/recadastramento/:ibge/plano/:id/lote/:lid/bic admin ou o recadastrador · { entidade, feicao_id, valores, observacao, lon, lat, precisao_m }
 * O recadastrador só preenche os campos marcados, nos lotes do plano aberto dele; campo sensível, só quem vê dados pessoais
 * (administrador e técnico responsável). Cada gravação vai a cad_bic, a cad_bic_historico (com o motivo) e a rec_bic_envios.
 *
 * Etapa 3 — trajeto do aparelho durante o preenchimento do BIC (F144: Planalto nº 75; Nova Prata NP44) · regras em
 * server/recadastramentoTrajeto.js · tabela da migração 2026-12-23_recadastramento_trajeto.sql (sem ela, só estas rotas respondem 503):
 *   POST   /api/recadastramento/:ibge/plano/:id/lote/:lid/trajeto admin ou o recadastrador · { pontos: [{ lon, lat, precisao_m, em }] } (plano aberto)
 *   GET    /api/recadastramento/:ibge/plano/:id/trajetos[?lote=&de=&ate=] admin: de todos; o recadastrador: só os dele · visitas e gravações do BIC com posição
 *   DELETE /api/recadastramento/:ibge/plano/:id/trajetos         admin · { motivo, lote } — apaga os pontos do plano (ou de um lote dele)
 * O trajeto é dado de localização de uma pessoa: fora o administrador, cada um só lê o próprio.
 *
 * Etapa 4 — fotos tiradas pelo aplicativo e ligadas ao cadastro (F146: Planalto nº 55) · regras em server/recadastramentoFotos.js ·
 * tabela da migração 2026-12-23_recadastramento_fotos.sql (sem ela, só estas rotas respondem 503):
 *   GET    /api/recadastramento/:ibge/plano/:id/lote/:lid/fotos          admin ou o recadastrador · fotos do lote e das edificações dele
 *   POST   /api/recadastramento/:ibge/plano/:id/lote/:lid/fotos          idem, plano aberto · multipart: arquivo, entidade, feicao_id, descricao, lon, lat, precisao_m
 *                                                                         (e offline_chave, offline_feito_em quando a foto foi tirada sem sinal — F145)
 *   GET    /api/recadastramento/:ibge/plano/:id/lote/:lid/foto/:fid/link idem · endereço assinado de 10 minutos para abrir a foto
 *   DELETE /api/recadastramento/:ibge/plano/:id/lote/:lid/foto/:fid      admin, ou quem enviou (pelo mesmo plano, aberto) · { motivo }
 * A foto é um anexo do cadastro (cad_anexos, bucket privado): aparece também na ficha do lote ou da edificação, no painel.
 *
 * Sem sinal (F145: Planalto nº 49; Nova Prata NP43) · regras em server/recadastramentoOffline.js · tabela da migração
 * 2026-12-24_recadastramento_offline.sql:
 *   PUT    …/plano/:id/lote/:lid e …/plano/:id/lote/:lid/bic aceitam { offline: { chave, feito_em, forcar } }: o que foi feito sem rede
 *          chega depois, com a hora do aparelho; a mesma chave não grava duas vezes; se o lote (ou o BIC) foi alterado depois
 *          dessa hora, a resposta é 409 com { conflito: true } e só `forcar` grava por cima
 *   POST   …/plano/:id/lote/:lid/fotos aceita offline_chave e offline_feito_em (foto tirada sem rede): a hora da foto é a do aparelho e
 *          a mesma chave não guarda a foto duas vezes (não há conflito: a foto só acrescenta)
 *          e aceita chave (foto enviada com rede): se a resposta se perde e o aplicativo reenvia pela fila, a mesma chave não guarda de novo
 *   GET    /api/recadastramento/:ibge/plano/:id/bic-pacote   admin ou o recadastrador · o BIC do plano inteiro para guardar no aparelho,
 *          SEM os campos sensíveis (dado pessoal não fica guardado no aparelho); traz também as edificações de cada lote
 *
 * Conferência do fiscal (F145: Nova Prata NP50 — "versão para fiscais auditarem o trabalho, online e offline") · regras em
 * server/recadastramentoAuditoria.js · tabela da migração 2026-12-24_recadastramento_auditoria.sql (sem ela, só as duas rotas
 * novas respondem 503). Fiscal é o administrador ou quem tem no perfil a permissão "recadastramento_fiscal":
 *   GET    /api/recadastramento/:ibge/planos?fiscal=1                     fiscal · os planos dos outros recadastradores, com o resumo das conferências
 *   GET    /api/recadastramento/:ibge/plano/:id/lote/:lid/auditorias      quem vê o plano · as conferências do lote (as mais recentes)
 *   POST   /api/recadastramento/:ibge/plano/:id/lote/:lid/auditoria       fiscal · { resultado, observacao, lon, lat, precisao_m, chave, offline: { chave, feito_em } }
 *          (chave: gerada no aparelho; a mesma chave não grava duas vezes — serve para repetir o envio quando a resposta se perde.
 *           offline: a conferência foi feita sem sinal; a hora que vale é a do aparelho)
 * O fiscal só lê o plano (dados, contornos, BIC sem os campos restritos, pacote do BIC, fotos): não marca etapa, não preenche
 * o BIC e não envia foto. A conferência só acrescenta (a que vale é a mais recente), é aceita também com o plano concluído e
 * não pode ser feita por quem é o recadastrador do plano. O trajeto do aparelho segue só do administrador e da própria pessoa.
 *
 * Regras: um lote fica em um só plano aberto por vez (o banco garante); plano concluído ou excluído não aceita mudança de etapa
 * nem de lotes; o recadastrador é conferido pelo e-mail de login a cada requisição (trocar o recadastrador vale na hora).
 * Lote retirado do cadastro continua no plano e vem marcado. Tudo o que muda entra em rec_eventos, com quem e quando.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const R = require('../recadastramento');
const B = require('../recadastramentoBic');
const T = require('../recadastramentoTrajeto');
const F = require('../recadastramentoFotos');
const A = require('../armazenamento');
const multer = require('multer');
const PERM = require('../permissoes');
const OFF = require('../recadastramentoOffline');
const AU = require('../recadastramentoAuditoria');
const { vePessoais, anotar } = require('./bic');     // a mesma regra de dados pessoais do BIC: administrador e técnico responsável

const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email) || null;
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}));
  if (e && e.code === '42P01' && /"(rec_|cad_lotes|cad_bic|cad_edificacoes|cad_acessos_pessoais)/.test(e.message || '')) return res.status(503).json({ erro: 'o recadastramento ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '23505' && /rec_plano_lotes_ativo/.test((e.constraint || '') + (e.message || ''))) return res.status(409).json({ erro: 'algum lote entrou em outro plano aberto ao mesmo tempo: confira e tente de novo' });
  console.error('[recadastramento]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o recadastramento' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, p) => (cli || db).query(sql, p);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}

const COLS = `p.id, p.nome, p.descricao, p.recadastrador_email, to_char(p.prazo, 'YYYY-MM-DD') AS prazo, p.situacao, p.criado_por_email, p.criado_em,
              p.atualizado_por_email, p.atualizado_em`;
const planoSaida = r => Object.assign({}, r, { id: Number(r.id) });
async function contagens(ids) {
  if (!ids.length) return {};
  const { rows } = await db.query(`SELECT plano_id, etapa, count(*)::int AS n FROM rec_plano_lotes WHERE plano_id = ANY($1::bigint[]) GROUP BY 1, 2`, [ids]);
  const o = {}; rows.forEach(r => { (o[r.plano_id] = o[r.plano_id] || []).push(r); }); return o;
}
/** fiscal do recadastramento no município: o administrador, ou quem tem a permissão no perfil (F145, NP50) */
const fiscalDe = (req, ibge) => PERM.pode(req, ibge, 'recadastramento_fiscal');          // o administrador tem todas as permissões
/** quem já pôde abrir o plano (administrador, recadastrador ou fiscal) pode registrar a conferência nele se não for o recadastrador:
 *  quem não é o recadastrador nem o administrador só abriu o plano por ser fiscal */
const podeAuditar = (req, p) => !R.mesmoEmail(p.recadastrador_email, quem(req));
/** o plano (não excluído) e se quem pede pode mexer nele: o administrador ou o recadastrador do plano.
 *  Com `ver`, basta poder ler: entra também o fiscal (p.dono diz se quem pede é o administrador ou o recadastrador). */
async function planoDe(req, ibge, id, q, ver) {
  q = q || db.query.bind(db);
  const { rows } = await q(`SELECT ${COLS} FROM rec_planos p WHERE p.cod_ibge = $1 AND p.id = $2 AND p.excluido_em IS NULL`, [ibge, id]);
  if (!rows[0]) throw erroHttp(404, 'plano não encontrado');
  const p = planoSaida(rows[0]), dono = !!req.usuario.admin || R.mesmoEmail(p.recadastrador_email, quem(req));
  if (!dono && !(ver && await fiscalDe(req, ibge))) throw erroHttp(403, 'este plano é de outro recadastrador');
  return Object.defineProperty(p, 'dono', { value: dono, enumerable: false });          // não vai para a resposta
}
/** a conferência mais recente de cada lote que ainda está no plano, por plano: { <plano>: [linhas] }; nulo se a tabela ainda não existe */
async function ultimasDe(ids) {
  if (!ids.length) return {};
  try {
    const { rows } = await db.query(`SELECT DISTINCT ON (a.plano_id, a.lote_id) a.plano_id, a.lote_id, a.resultado, a.observacao, a.em, a.por_email, a.sem_sinal
                                       FROM rec_auditorias a JOIN rec_plano_lotes pl ON pl.plano_id = a.plano_id AND pl.lote_id = a.lote_id
                                      WHERE a.plano_id = ANY($1::bigint[]) ORDER BY a.plano_id, a.lote_id, a.em DESC, a.id DESC`, [ids]);
    const o = {}; ids.forEach(i => { o[i] = []; }); rows.forEach(r => { o[r.plano_id].push(r); }); return o;
  } catch (e) { if (e.code === '42P01') return null; throw e; }
}
const aberto = p => { if (p.situacao !== 'aberto') throw erroHttp(409, 'o plano está concluído: reabra antes de mudar'); };

/** inclui lotes no plano: só os do cadastro do município; os que estão em outro plano aberto são recusados (ou pulados) */
async function incluir(q, ibge, plano, ids, pular, email) {
  const ex = await q(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND id = ANY($2::bigint[])`, [ibge, ids]);
  const existem = new Set(ex.rows.map(r => Number(r.id))), faltam = ids.filter(i => !existem.has(i));
  if (faltam.length) throw erroHttp(400, (faltam.length === 1 ? 'lote não encontrado no cadastro deste município: ' : faltam.length + ' lotes não encontrados no cadastro deste município: ') + faltam.slice(0, 10).join(', '));
  const oc = await q(`SELECT pl.lote_id, pl.plano_id, p.nome FROM rec_plano_lotes pl JOIN rec_planos p ON p.id = pl.plano_id
                       WHERE pl.cod_ibge = $1 AND pl.ativo AND pl.lote_id = ANY($2::bigint[])`, [ibge, ids]);
  const ja = oc.rows.filter(r => Number(r.plano_id) === plano), outros = oc.rows.filter(r => Number(r.plano_id) !== plano);
  if (outros.length && !pular) throw erroHttp(409, outros.length + (outros.length === 1 ? ' lote já está' : ' lotes já estão') + ' em outro plano aberto', {
    dados: { ocupados: outros.length, exemplos: outros.slice(0, 20).map(r => ({ lote_id: Number(r.lote_id), plano_id: Number(r.plano_id), plano: r.nome })) } });
  const fora = new Set(oc.rows.map(r => Number(r.lote_id))), novos = ids.filter(i => !fora.has(i));
  if (novos.length) {
    await q(`INSERT INTO rec_plano_lotes (plano_id, lote_id, cod_ibge, atualizado_por_email) SELECT $1, x, $2, $3 FROM unnest($4::bigint[]) x`, [plano, ibge, email, novos]);
    await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, etapa_nova, por_email) SELECT $1, x, 'inclusao', 'pendente', $2 FROM unnest($3::bigint[]) x`, [plano, email, novos]);
  }
  return { incluidos: novos.length, ja_no_plano: ja.length, pulados: outros.length };
}

router.get('/:ibge/config', exigirLogin, rota(async (req, res) => res.json({ etapas: R.ETAPAS, admin: !!req.usuario.admin, email: quem(req), max_lotes: R.MAX_LOTES,
  fiscal: await fiscalDe(req, parseInt(req.params.ibge, 10)), conferencias: AU.RESULTADOS.concat([AU.SEM]), conferencia_obs: { min: AU.OBS_MIN, max: AU.OBS_MAX } })));

router.get('/:ibge/planos', exigirLogin, rota(async (req, res, ibge) => {
  // ?fiscal=1 (F145, NP50): os planos dos outros recadastradores, para o fiscal conferir — quem é o recadastrador não confere o próprio plano
  const fiscal = req.query.fiscal === '1';
  if (fiscal && !(await fiscalDe(req, ibge))) throw erroHttp(403, PERM.texto403('recadastramento_fiscal'));
  const so = !fiscal && (!req.usuario.admin || req.query.meus === '1');
  const { rows } = await db.query(`SELECT ${COLS} FROM rec_planos p WHERE p.cod_ibge = $1 AND p.excluido_em IS NULL
                                           ${fiscal ? 'AND lower(p.recadastrador_email) <> lower($2)' : so ? 'AND lower(p.recadastrador_email) = lower($2)' : ''}
                                    ORDER BY p.situacao, p.criado_em DESC, p.id DESC`, fiscal || so ? [ibge, quem(req) || ''] : [ibge]);
  const ids = rows.map(r => Number(r.id)), c = await contagens(ids), u = fiscal ? await ultimasDe(ids) : null;
  res.set('Cache-Control', 'no-store').json({ admin: !!req.usuario.admin, itens: rows.map(r => {
    const resumo = R.resumo(c[r.id]);
    return Object.assign(planoSaida(r), { resumo }, fiscal ? { conferencias: u ? AU.resumo(u[r.id], resumo.total) : null } : {});
  }) });
}));

router.post('/:ibge/planos', exigirAdmin, rota(async (req, res, ibge) => {
  const o = R.conferirPlano(Object.assign({}, req.body, { situacao: 'aberto' })), ids = R.idsDe((req.body || {}).lote_ids), email = quem(req);
  const r = await transacao(async q => {
    const p = await q(`INSERT INTO rec_planos (cod_ibge, nome, descricao, recadastrador_email, prazo, criado_por_email, atualizado_por_email)
                       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`, [ibge, o.nome, o.descricao, o.recadastrador_email, o.prazo, email]);
    const id = Number(p.rows[0].id), inc = await incluir(q, ibge, id, ids, !!(req.body || {}).pular_ocupados, email);
    if (!inc.incluidos) throw erroHttp(409, 'nenhum lote livre para o plano: todos já estão em outro plano aberto');
    await q(`INSERT INTO rec_eventos (plano_id, tipo, observacao, por_email) VALUES ($1, 'plano', $2, $3)`, [id, 'plano criado com ' + inc.incluidos + ' lote(s) para ' + o.recadastrador_email, email]);
    return Object.assign({ id }, inc);
  });
  res.status(201).json(r);
}));

router.get('/:ibge/plano/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const p = await planoDe(req, ibge, id, null, true);
  const l = await db.query(`SELECT pl.lote_id, pl.etapa, pl.observacao, pl.atualizado_em, pl.atualizado_por_email, l.inscricao, l.cod_lote, (l.id IS NULL) AS retirado,
                                   extensions.ST_X(extensions.ST_PointOnSurface(l.geom)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(l.geom)) AS lat
                              FROM rec_plano_lotes pl LEFT JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge
                             WHERE pl.plano_id = $1 ORDER BY l.inscricao NULLS LAST, l.cod_lote NULLS LAST, pl.lote_id`, [id]);
  // primeira vez que cada lote (ainda no plano) saiu de pendente e chegou a recadastrado: base do gráfico de andamento
  const s = await db.query(`SELECT e.lote_id, min(e.em) FILTER (WHERE e.etapa_nova <> 'pendente') AS iniciado_em, min(e.em) FILTER (WHERE e.etapa_nova = 'recadastrado') AS recadastrado_em
                              FROM rec_eventos e JOIN rec_plano_lotes pl ON pl.plano_id = e.plano_id AND pl.lote_id = e.lote_id
                             WHERE e.plano_id = $1 AND e.tipo = 'etapa' GROUP BY e.lote_id`, [id]);
  const ev = await db.query(`SELECT id, lote_id, tipo, etapa_anterior, etapa_nova, observacao, lon, lat, precisao_m, por_email, em FROM rec_eventos WHERE plano_id = $1 ORDER BY em DESC, id DESC LIMIT 100`, [id]);
  // envios adiados (F145): quando o servidor recebeu o que foi marcado sem sinal (a tabela pode ainda não existir neste ambiente)
  const adiado = {};
  try {
    (await db.query(`SELECT evento_id, recebido_em FROM rec_offline_envios WHERE plano_id = $1 AND evento_id = ANY($2::bigint[])`, [id, ev.rows.map(e => e.id)])).rows.forEach(x => { adiado[x.evento_id] = x.recebido_em; });
  } catch (e) { if (e.code !== '42P01') throw e; }
  // conferências do fiscal (F145, NP50): a mais recente de cada lote; e, no histórico, as que foram feitas sem sinal
  const ult = (await ultimasDe([id])), conf = {};
  if (ult) {
    ult[id].forEach(a => { conf[a.lote_id] = a; });
    (await db.query(`SELECT evento_id, recebido_em FROM rec_auditorias WHERE plano_id = $1 AND sem_sinal AND evento_id = ANY($2::bigint[])`, [id, ev.rows.map(e => e.id)])).rows.forEach(x => { adiado[x.evento_id] = x.recebido_em; });
  }
  const lotes = l.rows.map(r => { const a = conf[r.lote_id]; return { lote_id: Number(r.lote_id), etapa: r.etapa, observacao: r.observacao, atualizado_em: r.atualizado_em, atualizado_por_email: r.atualizado_por_email,
    inscricao: r.inscricao, cod_lote: r.cod_lote, retirado: r.retirado, lon: r.lon == null ? null : Number(r.lon), lat: r.lat == null ? null : Number(r.lat),
    conferencia: a ? { resultado: a.resultado, observacao: a.observacao, em: a.em, por_email: a.por_email, sem_sinal: a.sem_sinal, desatualizada: AU.desatualizada(r.atualizado_em, a.em) } : null }; });
  const cont = {}; lotes.forEach(x => { cont[x.etapa] = (cont[x.etapa] || 0) + 1; });
  res.set('Cache-Control', 'no-store').json(Object.assign(p, {
    resumo: R.resumo(Object.keys(cont).map(k => ({ etapa: k, n: cont[k] }))), lotes,
    serie: R.serie(s.rows, p.criado_em, new Date()),
    eventos: ev.rows.map(e => Object.assign({}, e, { id: Number(e.id), lote_id: e.lote_id == null ? null : Number(e.lote_id), recebido_em: adiado[e.id] || null })),
    pode_editar: !!req.usuario.admin, pode_marcar: p.dono && p.situacao === 'aberto',
    conferencias: ult ? AU.resumo(ult[id], lotes.length) : null, pode_auditar: !!ult && podeAuditar(req, p) }));
}));

router.put('/:ibge/plano/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const o = R.conferirPlano(req.body), email = quem(req);
  await transacao(async q => {
    const p = await planoDe(req, ibge, id, q);
    await q(`UPDATE rec_planos SET nome = $2, descricao = $3, recadastrador_email = $4, prazo = $5, situacao = $6, atualizado_por_email = $7, atualizado_em = now() WHERE id = $1`,
      [id, o.nome, o.descricao, o.recadastrador_email, o.prazo, o.situacao, email]);
    if (o.situacao !== p.situacao) {
      if (o.situacao === 'concluido') await q(`UPDATE rec_plano_lotes SET ativo = false WHERE plano_id = $1`, [id]);
      else {
        // reabrir: os lotes voltam a ficar presos a este plano, desde que nenhum tenha entrado em outro plano aberto
        const oc = await q(`SELECT a.lote_id, p.nome FROM rec_plano_lotes a JOIN rec_plano_lotes b ON b.cod_ibge = a.cod_ibge AND b.lote_id = a.lote_id AND b.ativo AND b.plano_id <> a.plano_id
                             JOIN rec_planos p ON p.id = b.plano_id WHERE a.plano_id = $1 LIMIT 20`, [id]);
        if (oc.rows.length) throw erroHttp(409, 'não dá para reabrir: lotes deste plano estão agora em outro plano aberto (' + oc.rows.slice(0, 3).map(r => 'lote ' + r.lote_id + ' em “' + r.nome + '”').join(', ') + ')');
        await q(`UPDATE rec_plano_lotes SET ativo = true WHERE plano_id = $1`, [id]);
      }
      await q(`INSERT INTO rec_eventos (plano_id, tipo, observacao, por_email) VALUES ($1, 'plano', $2, $3)`, [id, o.situacao === 'concluido' ? 'plano concluído' : 'plano reaberto', email]);
    }
    if (!R.mesmoEmail(o.recadastrador_email, p.recadastrador_email))
      await q(`INSERT INTO rec_eventos (plano_id, tipo, observacao, por_email) VALUES ($1, 'plano', $2, $3)`, [id, 'recadastrador trocado: ' + p.recadastrador_email + ' → ' + o.recadastrador_email, email]);
  });
  res.json({ id, situacao: o.situacao });
}));

router.delete('/:ibge/plano/:id', exigirAdmin, rota(async (req, res, ibge, id) => {
  const m = String(((req.body || {}).motivo) || '').trim().slice(0, 500); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)');
  await transacao(async q => {
    await planoDe(req, ibge, id, q);
    await q(`UPDATE rec_planos SET excluido_em = now(), excluido_por_email = $2, excluido_motivo = $3 WHERE id = $1`, [id, quem(req), m]);
    await q(`UPDATE rec_plano_lotes SET ativo = false WHERE plano_id = $1`, [id]);
    await q(`INSERT INTO rec_eventos (plano_id, tipo, observacao, por_email) VALUES ($1, 'plano', $2, $3)`, [id, 'plano excluído: ' + m, quem(req)]);
  });
  res.json({ ok: true });
}));

router.post('/:ibge/plano/:id/lotes', exigirAdmin, rota(async (req, res, ibge, id) => {
  const c = req.body || {};
  const r = await transacao(async q => {
    const p = await planoDe(req, ibge, id, q); aberto(p);
    let ids;
    if (Array.isArray(c.ponto)) {
      const lon = Number(c.ponto[0]), lat = Number(c.ponto[1]); if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw erroHttp(400, 'ponto inválido');
      const l = await q(`SELECT id FROM cad_lotes WHERE cod_ibge = $1 AND geom OPERATOR(extensions.&&) extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)
                           AND extensions.ST_Contains(geom, extensions.ST_SetSRID(extensions.ST_MakePoint($2, $3), 4674)) ORDER BY id LIMIT 1`, [ibge, lon, lat]);
      if (!l.rows[0]) throw erroHttp(404, 'nenhum lote neste ponto');
      ids = [Number(l.rows[0].id)];
    } else ids = R.idsDe(c.lote_ids);
    const n = await q(`SELECT count(*)::int AS n FROM rec_plano_lotes WHERE plano_id = $1`, [id]);
    if (n.rows[0].n + ids.length > R.MAX_LOTES) throw erroHttp(400, 'o plano passaria de ' + R.MAX_LOTES.toLocaleString('pt-BR') + ' lotes');
    const inc = await incluir(q, ibge, id, ids, !!c.pular_ocupados, quem(req));
    return Object.assign({ lote_ids: ids }, inc);
  });
  res.json(r);
}));

router.delete('/:ibge/plano/:id/lote/:lid', exigirAdmin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  await transacao(async q => {
    const p = await planoDe(req, ibge, id, q); aberto(p);
    const d = await q(`DELETE FROM rec_plano_lotes WHERE plano_id = $1 AND lote_id = $2 RETURNING etapa`, [id, lid]);
    if (!d.rows[0]) throw erroHttp(404, 'o lote não está neste plano');
    await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, etapa_anterior, por_email) VALUES ($1, $2, 'retirada', $3, $4)`, [id, lid, d.rows[0].etapa, quem(req)]);
  });
  res.json({ ok: true });
}));

router.put('/:ibge/plano/:id/lote/:lid', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  // envio adiado (F145): o que foi marcado sem sinal chega depois, com a chave e a hora do aparelho
  const o = R.conferirEtapa(req.body), off = OFF.conferirOffline(req.body && req.body.offline, Date.now()), email = quem(req);
  const r = await transacao(async q => {
    const p = await planoDe(req, ibge, id, q); aberto(p);
    const a = await q(`SELECT etapa, observacao, atualizado_em, atualizado_por_email FROM rec_plano_lotes WHERE plano_id = $1 AND lote_id = $2 FOR UPDATE`, [id, lid]);
    if (!a.rows[0]) throw erroHttp(404, 'o lote não está neste plano');
    let conflito = false;
    if (off) {
      const ja = await q(`SELECT plano_id, lote_id, tipo, resultado FROM rec_offline_envios WHERE chave = $1`, [off.chave]);
      if (ja.rows[0]) {
        if (Number(ja.rows[0].plano_id) !== id || Number(ja.rows[0].lote_id) !== lid || ja.rows[0].tipo !== 'etapa') throw erroHttp(409, 'a chave deste envio já foi usada em outro lote');
        return Object.assign({}, ja.rows[0].resultado, { repetido: true });
      }
      conflito = OFF.conflito(a.rows[0].atualizado_em, off.feito_em);
      if (conflito && !off.forcar) {
        throw erroHttp(409, 'o lote foi alterado depois desta marcação' + (a.rows[0].atualizado_por_email ? ', por ' + a.rows[0].atualizado_por_email : ''),
          { dados: { conflito: true, etapa_atual: a.rows[0].etapa, atualizado_em: a.rows[0].atualizado_em, atualizado_por_email: a.rows[0].atualizado_por_email } });
      }
    }
    const nada = a.rows[0].etapa === o.etapa && (a.rows[0].observacao || null) === o.observacao;
    // a hora do fato é a do aparelho; gravado por cima de uma alteração mais nova ("enviar mesmo assim"), vale a hora em que chegou
    const em = off && !conflito ? off.feito_em : null;
    let evento = null;
    if (!nada) {
      await q(`UPDATE rec_plano_lotes SET etapa = $3, observacao = $4, atualizado_por_email = $5, atualizado_em = COALESCE($6::timestamptz, now()) WHERE plano_id = $1 AND lote_id = $2`, [id, lid, o.etapa, o.observacao, email, em]);
      evento = (await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, etapa_anterior, etapa_nova, observacao, lon, lat, precisao_m, por_email, em)
                         VALUES ($1, $2, 'etapa', $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, now())) RETURNING id`,
        [id, lid, a.rows[0].etapa, o.etapa, o.observacao, o.lon, o.lat, o.precisao_m, email, em])).rows[0].id;
    }
    const resp = nada ? { nada: true, etapa: o.etapa } : { etapa: o.etapa, anterior: a.rows[0].etapa };
    if (off) await q(`INSERT INTO rec_offline_envios (cod_ibge, plano_id, lote_id, tipo, chave, feito_em, por_email, evento_id, resultado) VALUES ($1, $2, $3, 'etapa', $4, $5, $6, $7, $8)`,
      [ibge, id, lid, off.chave, off.feito_em, email, evento, JSON.stringify(resp)]);
    return resp;
  });
  res.json(r);
}));

router.get('/:ibge/plano/:id/geojson', exigirLogin, rota(async (req, res, ibge, id) => {
  const p = await planoDe(req, ibge, id, null, true);
  const { rows } = await db.query(`SELECT pl.lote_id, pl.etapa, l.inscricao, l.cod_lote, extensions.ST_AsGeoJSON(l.geom, 7)::json AS g
                                     FROM rec_plano_lotes pl JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge WHERE pl.plano_id = $1`, [id]);
  res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', plano: { id: p.id, nome: p.nome, situacao: p.situacao },
    features: rows.map(r => ({ type: 'Feature', id: Number(r.lote_id), geometry: r.g, properties: { lote_id: Number(r.lote_id), etapa: r.etapa, inscricao: r.inscricao, cod_lote: r.cod_lote } })) });
}));

router.get('/:ibge/camada', exigirLogin, rota(async (req, res, ibge) => {
  const b = String(req.query.bbox || '').split(',').map(Number);
  if (b.length !== 4 || b.some(v => !Number.isFinite(v)) || b[0] >= b[2] || b[1] >= b[3]) throw erroHttp(400, 'bbox inválido (oeste,sul,leste,norte)');
  const so = !req.usuario.admin, p = [ibge, b[0], b[1], b[2], b[3]];
  if (so) p.push(quem(req) || '');
  const { rows } = await db.query(`SELECT pl.lote_id, pl.etapa, pl.plano_id, pp.nome AS plano, extensions.ST_AsGeoJSON(l.geom, 7)::json AS g
                                     FROM rec_plano_lotes pl JOIN rec_planos pp ON pp.id = pl.plano_id
                                     JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge
                                    WHERE pl.cod_ibge = $1 AND pl.ativo AND l.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674)
                                      ${so ? 'AND lower(pp.recadastrador_email) = lower($6)' : ''}
                                    LIMIT 6001`, p);
  res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', truncado: rows.length > 6000,
    features: rows.slice(0, 6000).map(r => ({ type: 'Feature', id: Number(r.lote_id), geometry: r.g, properties: { lote_id: Number(r.lote_id), etapa: r.etapa, plano_id: Number(r.plano_id), plano: r.plano } })) });
}));

/* ── etapa 2: campos do BIC que o aplicativo preenche (F143) ─────────────────────────────────────────────────────── */
const consulta = q => q || db.query.bind(db);
/** definição dos campos do BIC do lote e da edificação (ativos e desativados), na ordem da ficha */
async function camposBic(ibge, q) {
  const { rows } = await consulta(q)(`SELECT entidade, chave, rotulo, grupo, tipo, opcoes, obrigatorio, sensivel, ativo FROM cad_bic_campos
                                       WHERE cod_ibge = $1 AND entidade = ANY($2::text[]) ORDER BY ordem, id`, [ibge, B.ENTIDADES]);
  const o = {}; B.ENTIDADES.forEach(e => { o[e] = []; });
  rows.forEach(r => { const { entidade, ...c } = r; o[entidade].push(c); });
  return o;
}
/** chaves marcadas para o aplicativo, por entidade */
async function marcadasDe(ibge, q) {
  const { rows } = await consulta(q)(`SELECT entidade, chave FROM rec_bic_campos WHERE cod_ibge = $1 AND no_app`, [ibge]);
  const o = {}; B.ENTIDADES.forEach(e => { o[e] = []; });
  rows.forEach(r => { if (o[r.entidade]) o[r.entidade].push(r.chave); });
  return o;
}
/** o que a tela de configuração mostra: os campos ativos de cada entidade, com a marca, e o uso pelo aplicativo */
async function configBic(ibge, q) {
  const campos = await camposBic(ibge, q), marcadas = await marcadasDe(ibge, q);
  const u = await consulta(q)(`SELECT atualizado_por_email, atualizado_em FROM rec_bic_campos WHERE cod_ibge = $1 ORDER BY atualizado_em DESC LIMIT 1`, [ibge]);
  const e = await consulta(q)(`SELECT count(*)::int AS n, max(em) AS ultimo FROM rec_bic_envios WHERE cod_ibge = $1`, [ibge]);
  const entidades = {}, marcados = {};
  B.ENTIDADES.forEach(ent => {
    const m = new Set(marcadas[ent]);
    entidades[ent] = campos[ent].filter(c => c.ativo).map(c => ({ chave: c.chave, rotulo: c.rotulo, grupo: c.grupo, tipo: c.tipo, obrigatorio: c.obrigatorio, sensivel: c.sensivel, no_app: m.has(c.chave) }));
    marcados[ent] = entidades[ent].filter(c => c.no_app).length;
  });
  return { entidades, marcados, envios: e.rows[0].n, ultimo_envio: e.rows[0].ultimo, atualizado_por: u.rows[0] ? u.rows[0].atualizado_por_email : null, atualizado_em: u.rows[0] ? u.rows[0].atualizado_em : null };
}
const SQL_EDIF_DO_LOTE = `FROM cad_edificacoes e JOIN cad_lotes l ON l.cod_ibge = e.cod_ibge AND l.geom OPERATOR(extensions.&&) e.geom
                            AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom)) WHERE l.cod_ibge = $1 AND l.id = $2`;
const MAX_EDIF = 50;          // edificações mostradas por lote no aplicativo

router.get('/:ibge/bic-app', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => res.set('Cache-Control', 'no-store').json(await configBic(ibge))));

router.put('/:ibge/bic-app', PERM.exigirPermissao('configuracao'), rota(async (req, res, ibge) => {
  const email = quem(req);
  const r = await transacao(async q => {
    const campos = await camposBic(ibge, q), esc = B.conferirEscolha(req.body, campos);
    let mudou = 0;
    for (const ent of B.ENTIDADES) {
      const a = await q(`INSERT INTO rec_bic_campos (cod_ibge, entidade, chave, no_app, atualizado_por_email) SELECT $1, $2, x, true, $3 FROM unnest($4::text[]) x
                         ON CONFLICT (cod_ibge, entidade, chave) DO UPDATE SET no_app = true, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()
                          WHERE NOT rec_bic_campos.no_app`, [ibge, ent, email, esc[ent]]);
      // desmarca só entre os campos ativos: a marca de um campo desativado fica como estava (volta junto se ele for reativado)
      const d = await q(`UPDATE rec_bic_campos SET no_app = false, atualizado_por_email = $3, atualizado_em = now()
                          WHERE cod_ibge = $1 AND entidade = $2 AND no_app AND chave = ANY($4::text[]) AND NOT (chave = ANY($5::text[]))`,
        [ibge, ent, email, campos[ent].filter(c => c.ativo).map(c => c.chave), esc[ent]]);
      mudou += a.rowCount + d.rowCount;
    }
    return Object.assign(await configBic(ibge, q), { mudou });
  });
  res.json(r);
}));

router.get('/:ibge/plano/:id/lote/:lid/bic', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const p = await planoDe(req, ibge, id, null, true);
  const pl = await db.query(`SELECT pl.etapa, (l.id IS NULL) AS retirado FROM rec_plano_lotes pl LEFT JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge
                              WHERE pl.plano_id = $1 AND pl.lote_id = $2`, [id, lid]);
  if (!pl.rows[0]) throw erroHttp(404, 'o lote não está neste plano');
  const tec = await vePessoais(req.usuario, ibge), campos = await camposBic(ibge), marcadas = await marcadasDe(ibge);
  const vl = B.camposDoApp(campos.lote, marcadas.lote, tec), ve = B.camposDoApp(campos.edificacao, marcadas.edificacao, tec);
  let edif = [];
  if (!pl.rows[0].retirado && (ve.campos.length || ve.restritos))
    edif = (await db.query(`SELECT e.id, e.inscricao, e.unidade, e.numero_predial ${SQL_EDIF_DO_LOTE} ORDER BY e.id LIMIT ${MAX_EDIF + 1}`, [ibge, lid])).rows;
  const truncado = edif.length > MAX_EDIF; edif = edif.slice(0, MAX_EDIF);
  const v = await db.query(`SELECT entidade, feicao_id, valores, atualizado_em FROM cad_bic
                             WHERE cod_ibge = $1 AND ((entidade = 'lote' AND feicao_id = $2) OR (entidade = 'edificacao' AND feicao_id = ANY($3::bigint[])))`, [ibge, lid, edif.map(e => e.id)]);
  const de = (ent, fid) => v.rows.find(r => r.entidade === ent && Number(r.feicao_id) === Number(fid)) || { valores: {}, atualizado_em: null };
  const bl = de('lote', lid);
  const itens = edif.map(e => { const b = de('edificacao', e.id); return { id: Number(e.id), inscricao: e.inscricao, unidade: e.unidade, numero_predial: e.numero_predial, valores: B.valoresVistos(ve.campos, b.valores), atualizado_em: b.atualizado_em }; });
  const sens = (cs, vals) => cs.some(c => c.sensivel && vals[c.chave] != null);
  if (tec && (sens(vl.campos, bl.valores) || edif.some(e => sens(ve.campos, de('edificacao', e.id).valores)))) await anotar(null, ibge, req.usuario, 'consultou campos sensíveis do BIC', 'lote ' + lid + ' (aplicativo)');
  const ev = await db.query(`SELECT em, por_email, entidade, feicao_id, cardinality(campos) AS campos FROM rec_bic_envios WHERE plano_id = $1 AND lote_id = $2 ORDER BY em DESC, id DESC LIMIT 5`, [id, lid]);
  res.set('Cache-Control', 'no-store').json({ plano_id: p.id, lote_id: lid, etapa: pl.rows[0].etapa, retirado: pl.rows[0].retirado, pessoais: tec, pode_preencher: p.dono && p.situacao === 'aberto' && !pl.rows[0].retirado,
    lote: { campos: vl.campos, valores: B.valoresVistos(vl.campos, bl.valores), restritos: vl.restritos, atualizado_em: bl.atualizado_em },
    edificacoes: { campos: ve.campos, restritos: ve.restritos, itens, truncado },
    envios: ev.rows.map(e => ({ em: e.em, por_email: e.por_email, entidade: e.entidade, feicao_id: Number(e.feicao_id), campos: e.campos })) });
}));

/* O BIC do plano inteiro, para o aplicativo guardar no aparelho e preencher sem sinal (F145): os campos liberados para o
   aplicativo e os valores atuais de cada lote do plano e das edificações de cada um. Os campos sensíveis NÃO entram,
   seja quem for que peça: dado pessoal não fica guardado no aparelho (com rede, quem pode continua vendo pela rota do lote). */
router.get('/:ibge/plano/:id/bic-pacote', exigirLogin, rota(async (req, res, ibge, id) => {
  const p = await planoDe(req, ibge, id, null, true);
  const campos = await camposBic(ibge), marcadas = await marcadasDe(ibge);
  const vl = B.camposDoApp(campos.lote, marcadas.lote, false), ve = B.camposDoApp(campos.edificacao, marcadas.edificacao, false);
  const lt = await db.query(`SELECT pl.lote_id FROM rec_plano_lotes pl JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge WHERE pl.plano_id = $1 ORDER BY pl.lote_id`, [id]);
  // as edificações de cada lote vão sempre (sem rede, a foto precisa saber de qual edificação é — F145); o BIC delas, só quando há campos liberados
  const edTodas = (await db.query(`SELECT l.id AS lote_id, e.id, e.inscricao, e.unidade, e.numero_predial
       FROM rec_plano_lotes pl JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge
       JOIN cad_edificacoes e ON e.cod_ibge = l.cod_ibge AND l.geom OPERATOR(extensions.&&) e.geom AND extensions.ST_Contains(l.geom, extensions.ST_PointOnSurface(e.geom))
      WHERE pl.plano_id = $1 ORDER BY l.id, e.id`, [id])).rows;
  const ed = ve.campos.length ? edTodas : [], doLote = {};
  edTodas.forEach(e => { const k = Number(e.lote_id), l = doLote[k] = doLote[k] || []; if (l.length < MAX_EDIF) l.push({ id: Number(e.id), inscricao: e.inscricao, unidade: e.unidade, numero_predial: e.numero_predial }); });
  const ids = lt.rows.map(r => Number(r.lote_id));
  const v = await db.query(`SELECT entidade, feicao_id, valores, atualizado_em FROM cad_bic
                             WHERE cod_ibge = $1 AND ((entidade = 'lote' AND feicao_id = ANY($2::bigint[])) OR (entidade = 'edificacao' AND feicao_id = ANY($3::bigint[])))`, [ibge, ids, ed.map(e => e.id)]);
  const bic = {}; v.rows.forEach(r => { bic[r.entidade + ':' + r.feicao_id] = r; });
  const de = (ent, fid, vistos) => { const b = bic[ent + ':' + fid]; return { valores: B.valoresVistos(vistos, b ? b.valores : {}), atualizado_em: b ? b.atualizado_em : null }; };
  const lotes = {};
  ids.forEach(l => { lotes[l] = Object.assign(de('lote', l, vl.campos), { edificacoes: [], truncado: false }); });
  ed.forEach(e => {
    const x = lotes[Number(e.lote_id)];
    if (x.edificacoes.length >= MAX_EDIF) { x.truncado = true; return; }
    x.edificacoes.push(Object.assign({ id: Number(e.id), inscricao: e.inscricao, unidade: e.unidade, numero_predial: e.numero_predial }, de('edificacao', e.id, ve.campos)));
  });
  res.set('Cache-Control', 'no-store').json({ plano_id: p.id, gerado_em: new Date().toISOString(),
    lote: { campos: vl.campos, restritos: vl.restritos }, edificacao: { campos: ve.campos, restritos: ve.restritos }, lotes, edificacoes: doLote });
}));

router.put('/:ibge/plano/:id/lote/:lid/bic', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const c = req.body || {}, alvo = B.alvoDe(c, lid), pos = R.conferirPosicao(c), email = quem(req);
  const off = OFF.conferirOffline(c.offline, Date.now());          // preenchido sem sinal e enviado depois (F145): chave e hora do aparelho
  const tec = await vePessoais(req.usuario, ibge);
  const r = await transacao(async q => {
    const p = await planoDe(req, ibge, id, q); aberto(p);
    const pl = await q(`SELECT (l.id IS NULL) AS retirado FROM rec_plano_lotes pl LEFT JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge WHERE pl.plano_id = $1 AND pl.lote_id = $2 FOR UPDATE OF pl`, [id, lid]);
    if (!pl.rows[0]) throw erroHttp(404, 'o lote não está neste plano');
    if (off) {
      const ja = await q(`SELECT plano_id, lote_id, tipo, resultado FROM rec_offline_envios WHERE chave = $1`, [off.chave]);
      if (ja.rows[0]) {
        if (Number(ja.rows[0].plano_id) !== id || Number(ja.rows[0].lote_id) !== lid || ja.rows[0].tipo !== 'bic') throw erroHttp(409, 'a chave deste envio já foi usada em outro lote');
        return Object.assign({}, ja.rows[0].resultado, { repetido: true });
      }
    }
    if (pl.rows[0].retirado) throw erroHttp(409, 'o lote foi retirado do cadastro: o BIC dele não pode mais ser preenchido');
    if (alvo.entidade === 'edificacao' && !(await q(`SELECT 1 ${SQL_EDIF_DO_LOTE} AND e.id = $3`, [ibge, lid, alvo.feicao_id])).rows[0]) throw erroHttp(404, 'a edificação não é deste lote');
    const campos = (await camposBic(ibge, q))[alvo.entidade], marcadas = (await marcadasDe(ibge, q))[alvo.entidade];
    const at = await q(`SELECT valores, atualizado_em, atualizado_por_email FROM cad_bic WHERE cod_ibge = $1 AND entidade = $2 AND feicao_id = $3 FOR UPDATE`, [ibge, alvo.entidade, alvo.feicao_id]);
    const conflito = !!off && !!at.rows[0] && OFF.conflito(at.rows[0].atualizado_em, off.feito_em);
    if (conflito && !off.forcar) {
      throw erroHttp(409, 'o BIC foi alterado depois deste preenchimento' + (at.rows[0].atualizado_por_email ? ', por ' + at.rows[0].atualizado_por_email : ''),
        { dados: { conflito: true, atualizado_em: at.rows[0].atualizado_em, atualizado_por_email: at.rows[0].atualizado_por_email } });
    }
    const em = off && !conflito ? off.feito_em : null;          // a hora do fato é a do aparelho; gravado por cima de uma alteração mais nova, vale a do recebimento
    const antes = at.rows[0] ? at.rows[0].valores : null;
    let v;
    try { v = B.valoresDoApp(campos, marcadas, c.valores, antes, tec); }
    catch (e) {
      // envio adiado que não muda nada (o BIC já está com esses valores): fica registrado e sai da fila do aparelho, sem gravar no BIC
      if (!off || !e.nada) throw e;
      const nada = { ok: true, entidade: alvo.entidade, feicao_id: alvo.feicao_id, com_posicao: false, nada: true, alteradas: [] };
      await q(`INSERT INTO rec_offline_envios (cod_ibge, plano_id, lote_id, tipo, chave, feito_em, por_email, resultado) VALUES ($1, $2, $3, 'bic', $4, $5, $6, $7)`, [ibge, id, lid, off.chave, off.feito_em, email, JSON.stringify(nada)]);
      return nada;
    }
    const { depois, alteradas } = v;
    await q(`INSERT INTO cad_bic (cod_ibge, entidade, feicao_id, valores, atualizado_por_email, atualizado_em) VALUES ($1, $2, $3, $4::jsonb, $5, COALESCE($6::timestamptz, now()))
             ON CONFLICT (cod_ibge, entidade, feicao_id) DO UPDATE SET valores = excluded.valores, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = excluded.atualizado_em`,
      [ibge, alvo.entidade, alvo.feicao_id, JSON.stringify(depois), email, em]);
    await q(`INSERT INTO cad_bic_historico (cod_ibge, entidade, feicao_id, motivo, usuario_id, usuario_email, antes, depois) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
      [ibge, alvo.entidade, alvo.feicao_id, B.motivoDe(p.nome, c.observacao, off ? off.feito_em : null), String(req.usuario.id), email, antes == null ? null : JSON.stringify(antes), JSON.stringify(depois)]);
    await q(`INSERT INTO rec_bic_envios (cod_ibge, plano_id, lote_id, entidade, feicao_id, campos, lon, lat, precisao_m, por_email, em) VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9, $10, COALESCE($11::timestamptz, now()))`,
      [ibge, id, lid, alvo.entidade, alvo.feicao_id, alteradas, pos.lon, pos.lat, pos.precisao_m, email, em]);
    // o registro do envio adiado guarda só o que mudou (as chaves), nunca os valores
    if (off) await q(`INSERT INTO rec_offline_envios (cod_ibge, plano_id, lote_id, tipo, chave, feito_em, por_email, resultado) VALUES ($1, $2, $3, 'bic', $4, $5, $6, $7)`,
      [ibge, id, lid, off.chave, off.feito_em, email, JSON.stringify({ ok: true, entidade: alvo.entidade, feicao_id: alvo.feicao_id, com_posicao: pos.lat != null, alteradas })]);
    if (campos.some(x => x.sensivel && alteradas.includes(x.chave))) await anotar(q, ibge, req.usuario, 'alterou campos sensíveis do BIC', (alvo.entidade === 'lote' ? 'lote ' : 'edificação ') + alvo.feicao_id + ' (aplicativo)');
    return { valores: B.valoresVistos(B.camposDoApp(campos, marcadas, tec).campos, depois), alteradas };
  });
  res.json(Object.assign({ ok: true, entidade: alvo.entidade, feicao_id: alvo.feicao_id, com_posicao: pos.lat != null }, r));
}));

/* ── etapa 3: trajeto do aparelho durante o preenchimento do BIC (F144) ──────────────────────────────────────────── */
router.post('/:ibge/plano/:id/lote/:lid/trajeto', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const email = String(quem(req) || '').trim().toLowerCase(); if (!email) throw erroHttp(403, 'usuário sem e-mail de login');
  const p = await planoDe(req, ibge, id); aberto(p);
  if (!(await db.query(`SELECT 1 FROM rec_plano_lotes WHERE plano_id = $1 AND lote_id = $2`, [id, lid])).rows[0]) throw erroHttp(404, 'o lote não está neste plano');
  const u = await db.query(`SELECT max(em) AS ultimo, (count(*) FILTER (WHERE em > now() - interval '24 hours'))::int AS dia
                              FROM rec_trajeto_pontos WHERE plano_id = $1 AND lote_id = $2 AND lower(por_email) = $3`, [id, lid, email]);
  const enviados = (req.body || {}).pontos, { pontos } = T.conferirPontos(enviados, new Date(), u.rows[0].ultimo ? new Date(u.rows[0].ultimo).getTime() : null);
  const gravar = pontos.slice(0, Math.max(0, T.MAX_DIA - u.rows[0].dia));
  if (gravar.length) await db.query(`INSERT INTO rec_trajeto_pontos (cod_ibge, plano_id, lote_id, por_email, lon, lat, precisao_m, em)
                                     SELECT $1, $2, $3, $4, x.lon, x.lat, x.precisao_m, x.em FROM jsonb_to_recordset($5::jsonb) AS x(lon float8, lat float8, precisao_m float8, em timestamptz)`,
    [ibge, id, lid, email, JSON.stringify(gravar)]);
  res.json({ gravados: gravar.length, ignorados: enviados.length - gravar.length, limite: gravar.length < pontos.length });
}));

router.get('/:ibge/plano/:id/trajetos', exigirLogin, rota(async (req, res, ibge, id) => {
  const p = await planoDe(req, ibge, id), f = T.filtros(req.query), so = !req.usuario.admin;
  // as mesmas condições valem para os pontos do trajeto e para as gravações do BIC com posição
  const par = [id], cond = ['plano_id = $1'];
  const mais = (sql, v) => { par.push(v); cond.push(sql.replace('?', '$' + par.length)); };
  if (f.lote != null) mais('lote_id = ?', f.lote);
  if (f.de) mais('em >= ?', f.de);
  if (f.ate) mais('em < ?', f.ate);
  if (so) mais('lower(por_email) = ?', String(quem(req) || '').trim().toLowerCase());
  const onde = cond.join(' AND ');
  const t = await db.query(`SELECT lote_id, por_email, lon, lat, precisao_m, em FROM rec_trajeto_pontos WHERE ${onde} ORDER BY em DESC, id DESC LIMIT ${T.MAX_LEITURA + 1}`, par);
  const e = await db.query(`SELECT lote_id, entidade, feicao_id, cardinality(campos) AS campos, lon, lat, precisao_m, por_email, em FROM rec_bic_envios
                             WHERE ${onde} AND lat IS NOT NULL ORDER BY em DESC, id DESC LIMIT 2000`, par);
  const linhas = t.rows.slice(0, T.MAX_LEITURA);
  res.set('Cache-Control', 'no-store').json({ plano: { id: p.id, nome: p.nome, situacao: p.situacao }, visitas: T.visitas(linhas), pontos: linhas.length, truncado: t.rows.length > T.MAX_LEITURA,
    envios: e.rows.map(x => ({ lote_id: Number(x.lote_id), entidade: x.entidade, feicao_id: Number(x.feicao_id), campos: x.campos, lon: x.lon, lat: x.lat, precisao_m: x.precisao_m, por_email: x.por_email, em: x.em })),
    so_os_meus: so, pode_apagar: !!req.usuario.admin, pausa_min: T.PAUSA_VISITA_MS / 60000 });
}));

router.delete('/:ibge/plano/:id/trajetos', exigirAdmin, rota(async (req, res, ibge, id) => {
  const c = req.body || {}, m = String(c.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 300); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)');
  let lote = null; if (c.lote != null) { lote = idDe(c.lote); if (lote == null) throw erroHttp(400, 'lote inválido'); }
  const n = await transacao(async q => {
    await planoDe(req, ibge, id, q);
    const d = await q(`DELETE FROM rec_trajeto_pontos WHERE plano_id = $1 AND ($2::bigint IS NULL OR lote_id = $2::bigint)`, [id, lote]);
    if (d.rowCount) await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, observacao, por_email) VALUES ($1, $2, 'plano', $3, $4)`, [id, lote, 'trajeto do aparelho apagado (' + d.rowCount + ' ponto(s)): ' + m, quem(req)]);
    return d.rowCount;
  });
  res.json({ ok: true, apagados: n });
}));

/* ── etapa 4: fotos tiradas pelo aplicativo e ligadas ao cadastro (F146) ─────────────────────────────────────────── */
const uploadFoto = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: A.TAMANHO_MAX, fields: 10, fieldSize: 2000 } });
/** o lote do plano (e se foi retirado do cadastro); 404 se não está no plano */
async function loteDoPlano(id, lid, q = db.query.bind(db)) {
  const { rows } = await q(`SELECT (l.id IS NULL) AS retirado FROM rec_plano_lotes pl LEFT JOIN cad_lotes l ON l.id = pl.lote_id AND l.cod_ibge = pl.cod_ibge WHERE pl.plano_id = $1 AND pl.lote_id = $2`, [id, lid]);
  if (!rows[0]) throw erroHttp(404, 'o lote não está neste plano');
  return rows[0];
}
/** antes de ler o corpo (até 10 MB): o plano é de quem pede, está aberto e o lote está nele e no cadastro */
const antesDaFoto = rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const p = await planoDe(req, ibge, id); aberto(p);
  if ((await loteDoPlano(id, lid)).retirado) throw erroHttp(409, 'o lote foi retirado do cadastro: não recebe mais fotos');
  await new Promise((ok, nao) => uploadFoto.single('arquivo')(req, res, err => (!err ? ok()
    : nao(err.code === 'LIMIT_FILE_SIZE' ? erroHttp(413, 'a foto passa do limite de 10 MB') : erroHttp(400, 'envio inválido: mande a foto no campo "arquivo"')))));
  req.proxima();
});
const SQL_FOTO = `SELECT f.id, f.plano_id, f.entidade, f.feicao_id, f.lon, f.lat, f.precisao_m, f.por_email, f.em, a.id AS anexo_id, a.nome, a.tipo, a.tamanho, a.descricao, a.caminho
                    FROM rec_fotos f JOIN cad_anexos a ON a.id = f.anexo_id WHERE f.lote_id = $1 AND a.excluido_em IS NULL`;          // o lote já foi conferido no plano do município

router.get('/:ibge/plano/:id/lote/:lid/fotos', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const p = await planoDe(req, ibge, id, null, true), pl = await loteDoPlano(id, lid);
  const edif = pl.retirado ? [] : (await db.query(`SELECT e.id, e.inscricao, e.unidade, e.numero_predial ${SQL_EDIF_DO_LOTE} ORDER BY e.id LIMIT ${MAX_EDIF}`, [ibge, lid])).rows;
  const f = await db.query(`${SQL_FOTO} ORDER BY f.em DESC, f.id DESC LIMIT ${F.MAX_LISTA}`, [lid]);
  res.set('Cache-Control', 'no-store').json({ plano_id: p.id, lote_id: lid, pode_enviar: p.dono && p.situacao === 'aberto' && !pl.retirado, max_por_alvo: F.MAX_POR_ALVO, tipos: F.TIPOS, tamanho_max: A.TAMANHO_MAX,
    edificacoes: edif.map(e => ({ id: Number(e.id), inscricao: e.inscricao, unidade: e.unidade, numero_predial: e.numero_predial })),
    fotos: f.rows.map(x => ({ id: Number(x.id), plano_id: Number(x.plano_id), entidade: x.entidade, feicao_id: Number(x.feicao_id), nome: x.nome, tipo: x.tipo, tamanho: x.tamanho, descricao: x.descricao,
      lon: x.lon, lat: x.lat, precisao_m: x.precisao_m, por_email: x.por_email, em: x.em, pode_excluir: F.podeExcluir(x, req.usuario, p) })) });
}));

router.post('/:ibge/plano/:id/lote/:lid/fotos', exigirLogin, (req, res, next) => { req.proxima = next; antesDaFoto(req, res); }, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid), c = req.body || {}, arq = req.file, email = quem(req);
  // foto tirada sem sinal e enviada depois (F145): a chave e a hora do aparelho vêm nos campos offline_chave e offline_feito_em
  const off = OFF.conferirOffline(F.offlineDoEnvio(c), Date.now());
  // foto enviada com rede: o aplicativo manda a chave no campo "chave"; se a resposta se perder, o reenvio pela fila do aparelho leva a mesma chave
  const chave = off ? off.chave : OFF.conferirChave(c.chave);
  const jaFoi = async q => {          // a mesma chave não guarda a foto duas vezes: devolve o que foi respondido da primeira vez
    const ja = await q(`SELECT plano_id, lote_id, tipo, resultado FROM rec_offline_envios WHERE chave = $1`, [chave]);
    if (!ja.rows[0]) return null;
    if (Number(ja.rows[0].plano_id) !== id || Number(ja.rows[0].lote_id) !== lid || ja.rows[0].tipo !== 'foto') throw erroHttp(409, 'a chave deste envio já foi usada em outro lote');
    return Object.assign({}, ja.rows[0].resultado, { repetido: true });
  };
  if (chave) { const r0 = await jaFoi(db.query.bind(db)); if (r0) return res.json(r0); }
  if (!arq || !arq.buffer || !arq.buffer.length) throw erroHttp(400, 'nenhuma foto recebida');
  const tipo = F.conferirTipo(A.tipoDoConteudo(arq.buffer, 'foto')), alvo = B.alvoDe(c, lid), pos = R.conferirPosicao(F.posicaoDoEnvio(c)), descricao = F.descricaoDe(c.descricao);
  if (alvo.entidade === 'edificacao' && !(await db.query(`SELECT 1 ${SQL_EDIF_DO_LOTE} AND e.id = $3`, [ibge, lid, alvo.feicao_id])).rows[0]) throw erroHttp(404, 'a edificação não é deste lote');
  const camada = alvo.entidade === 'edificacao' ? 'edificacoes' : 'lotes';
  const n = await db.query(`SELECT count(*)::int AS n FROM cad_anexos WHERE cod_ibge = $1 AND camada = $2 AND feicao_id = $3 AND excluido_em IS NULL`, [ibge, camada, alvo.feicao_id]);
  if (n.rows[0].n >= F.MAX_POR_ALVO) throw erroHttp(409, 'limite de ' + F.MAX_POR_ALVO + ' arquivos atingido ' + (alvo.entidade === 'edificacao' ? 'nesta edificação' : 'neste lote'));
  await db.query(`SELECT 1 FROM rec_fotos LIMIT 0`);          // sem a tabela das fotos, nada vai para o armazenamento
  const caminho = A.caminhoNovo(ibge, camada, alvo.feicao_id, tipo);
  await A.enviar(caminho, arq.buffer, tipo);
  const tirar = async () => { try { await A.remover([caminho]); } catch (_) { console.error('[recadastramento] foto sem registro ficou no armazenamento: ' + caminho); } };
  const em = off ? off.feito_em : null;          // a hora da foto é a do aparelho; sem envio adiado, a da transação (a mesma do anexo)
  let r;
  try {
    r = await transacao(async q => {
      if (chave) {          // dois envios da mesma chave ao mesmo tempo: o segundo espera o primeiro e recebe a resposta dele
        await q(`SELECT 1 FROM rec_plano_lotes WHERE plano_id = $1 AND lote_id = $2 FOR UPDATE`, [id, lid]);
        const r0 = await jaFoi(q); if (r0) return r0;
      }
      const a = await q(`INSERT INTO cad_anexos (cod_ibge, camada, feicao_id, nome, tipo, tamanho, caminho, descricao, enviado_por_id, enviado_por_email)
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, nome, enviado_em`,
        [ibge, camada, alvo.feicao_id, F.nomeDaFoto(alvo, em ? new Date(em) : new Date(), tipo), tipo, arq.buffer.length, caminho, descricao, req.usuario.id, email]);
      const f = await q(`INSERT INTO rec_fotos (cod_ibge, plano_id, lote_id, entidade, feicao_id, anexo_id, lon, lat, precisao_m, por_email, em) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::timestamptz, now())) RETURNING id, em`,
        [ibge, id, lid, alvo.entidade, alvo.feicao_id, a.rows[0].id, pos.lon, pos.lat, pos.precisao_m, email, em]);
      const ev = await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, observacao, lon, lat, precisao_m, por_email, em) VALUES ($1, $2, 'plano', $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now())) RETURNING id`,
        [id, lid, 'foto pelo aplicativo: ' + (alvo.entidade === 'edificacao' ? 'edificação ' + alvo.feicao_id : 'lote'), pos.lon, pos.lat, pos.precisao_m, email, em]);
      const resp = { ok: true, entidade: alvo.entidade, feicao_id: alvo.feicao_id, tamanho: arq.buffer.length, tipo, com_posicao: pos.lat != null, id: Number(f.rows[0].id), nome: a.rows[0].nome, em: f.rows[0].em };
      // o registro da chave: da foto tirada sem sinal, com a hora do aparelho e o evento (o histórico diz "sem sinal");
      // da foto enviada com rede, com a hora do servidor e sem o evento (o histórico não a mostra como "sem sinal")
      if (chave) await q(`INSERT INTO rec_offline_envios (cod_ibge, plano_id, lote_id, tipo, chave, feito_em, por_email, evento_id, resultado) VALUES ($1, $2, $3, 'foto', $4, COALESCE($5::timestamptz, now()), $6, $7, $8)`,
        [ibge, id, lid, chave, off ? off.feito_em : null, email, off ? ev.rows[0].id : null, JSON.stringify(resp)]);
      return resp;
    });
  } catch (e) { await tirar(); throw e; }
  if (r.repetido) { await tirar(); return res.json(r); }          // a foto já tinha sido guardada pelo outro envio: este arquivo sai do armazenamento
  res.status(201).json(r);
}));

/** a foto do lote (de qualquer plano), para quem pode ver o plano pedido (`ver`: também o fiscal, que só olha) */
async function fotoDe(req, ibge, id, ver) {
  const lid = idDe(req.params.lid), fid = idDe(req.params.fid); if (lid == null || fid == null) throw erroHttp(400, 'foto inválida');
  const p = await planoDe(req, ibge, id, null, ver); await loteDoPlano(id, lid);
  const { rows } = await db.query(`${SQL_FOTO} AND f.id = $2`, [lid, fid]);
  if (!rows[0]) throw erroHttp(404, 'foto não encontrada');
  return { p, lid, f: rows[0] };
}

router.get('/:ibge/plano/:id/lote/:lid/foto/:fid/link', exigirLogin, rota(async (req, res, ibge, id) => {
  const { f } = await fotoDe(req, ibge, id, true), link = await A.assinar(f.caminho, null);
  res.set('Cache-Control', 'no-store').json({ url: link.url, expira_em_s: link.expira_em_s, nome: f.nome, tipo: f.tipo });
}));

router.delete('/:ibge/plano/:id/lote/:lid/foto/:fid', exigirLogin, rota(async (req, res, ibge, id) => {
  const m = String(((req.body || {}).motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 300); if (m.length < 5) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)');
  const { p, lid, f } = await fotoDe(req, ibge, id);
  if (!F.podeExcluir(f, req.usuario, p)) throw erroHttp(403, 'só o administrador ou quem enviou a foto, com o plano aberto, pode excluí-la');
  await A.remover([f.caminho]);                       // primeiro o arquivo: se falhar, o registro continua valendo
  await transacao(async q => {
    await q(`UPDATE cad_anexos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE id = $1 AND excluido_em IS NULL`, [f.anexo_id, quem(req), m]);
    await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, observacao, por_email) VALUES ($1, $2, 'plano', $3, $4)`, [id, lid, 'foto excluída (' + f.nome + '): ' + m, quem(req)]);
  });
  res.json({ ok: true });
}));

/* ── conferência do fiscal (F145: Nova Prata NP50 — "versão para fiscais auditarem o trabalho, online e offline") ── */
router.get('/:ibge/plano/:id/lote/:lid/auditorias', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const p = await planoDe(req, ibge, id, null, true); await loteDoPlano(id, lid);
  const { rows } = await db.query(`SELECT id, resultado, observacao, etapa_vista, lon, lat, precisao_m, por_email, em, recebido_em, sem_sinal FROM rec_auditorias
                                    WHERE plano_id = $1 AND lote_id = $2 ORDER BY em DESC, id DESC LIMIT ${AU.MAX_LISTA}`, [id, lid]);
  res.set('Cache-Control', 'no-store').json({ plano_id: p.id, lote_id: lid, pode_auditar: podeAuditar(req, p),
    itens: rows.map(x => ({ id: Number(x.id), resultado: x.resultado, observacao: x.observacao, etapa_vista: x.etapa_vista, lon: x.lon, lat: x.lat, precisao_m: x.precisao_m,
      por_email: x.por_email, em: x.em, recebido_em: x.recebido_em, sem_sinal: x.sem_sinal })) });
}));

router.post('/:ibge/plano/:id/lote/:lid/auditoria', exigirLogin, rota(async (req, res, ibge, id) => {
  const lid = idDe(req.params.lid); if (lid == null) throw erroHttp(400, 'lote inválido');
  const email = String(quem(req) || '').trim(); if (!email) throw erroHttp(403, 'usuário sem e-mail de login');
  if (!(await fiscalDe(req, ibge))) throw erroHttp(403, PERM.texto403('recadastramento_fiscal'));
  // conferência feita sem sinal e enviada depois: a chave e a hora do aparelho. Com rede, a chave vem solta e só evita gravar duas vezes
  const o = AU.conferir(req.body), off = OFF.conferirOffline(req.body.offline, Date.now()), chave = off ? off.chave : AU.conferirChave(req.body.chave);
  const r = await transacao(async q => {
    const p = await planoDe(req, ibge, id, q, true);
    if (R.mesmoEmail(p.recadastrador_email, email)) throw erroHttp(403, 'o recadastrador do plano não confere o próprio trabalho');
    const a = await q(`SELECT etapa FROM rec_plano_lotes WHERE plano_id = $1 AND lote_id = $2 FOR UPDATE`, [id, lid]);
    if (!a.rows[0]) throw erroHttp(404, 'o lote não está neste plano');
    if (chave) {          // a mesma chave não grava duas vezes: devolve o que foi respondido da primeira vez
      const ja = await q(`SELECT plano_id, lote_id, resultado_envio FROM rec_auditorias WHERE chave = $1`, [chave]);
      if (ja.rows[0]) {
        if (Number(ja.rows[0].plano_id) !== id || Number(ja.rows[0].lote_id) !== lid) throw erroHttp(409, 'a chave deste envio já foi usada em outro lote');
        return Object.assign({}, ja.rows[0].resultado_envio, { repetido: true });
      }
    }
    const em = off ? off.feito_em : null;          // a hora do fato é a do aparelho; com rede, a do servidor
    const ev = await q(`INSERT INTO rec_eventos (plano_id, lote_id, tipo, observacao, lon, lat, precisao_m, por_email, em) VALUES ($1, $2, 'plano', $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now())) RETURNING id`,
      [id, lid, AU.textoEvento(o), o.lon, o.lat, o.precisao_m, email, em]);
    const n = await q(`INSERT INTO rec_auditorias (cod_ibge, plano_id, lote_id, resultado, observacao, etapa_vista, lon, lat, precisao_m, por_email, em, sem_sinal, chave, evento_id)
                       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::timestamptz, now()), $12, $13, $14) RETURNING id, em`,
      [ibge, id, lid, o.resultado, o.observacao, a.rows[0].etapa, o.lon, o.lat, o.precisao_m, email, em, !!off, chave, ev.rows[0].id]);
    const resp = { ok: true, id: Number(n.rows[0].id), resultado: o.resultado, observacao: o.observacao, etapa_vista: a.rows[0].etapa, com_posicao: o.lat != null, em: n.rows[0].em, por_email: email };
    if (chave) await q(`UPDATE rec_auditorias SET resultado_envio = $2::jsonb WHERE id = $1`, [resp.id, JSON.stringify(resp)]);
    return resp;
  });
  res.status(r.repetido ? 200 : 201).json(r);
}));

module.exports = router;

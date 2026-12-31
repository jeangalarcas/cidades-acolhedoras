/**
 * SGA — Carga em massa do boletim cadastral (BIC) e das pessoas por planilha (server/routes/cargaBoletim.js) — montado em /api/cadastro
 *
 * ACESSO: administrador ou técnico responsável indicado para o município (a mesma regra dos dados pessoais, server/routes/bic.js).
 * Cada chamada que consulta ou grava fica em cad_acessos_pessoais (sem o dado em si). Criar campos do boletim pede a permissão
 * de configuração, como na tela do boletim.
 *
 *   POST /:ibge/carga-boletim/campos     { campos: [...] } → cria no boletim do lote só os campos que faltam; nada do que existe muda
 *   POST /:ibge/carga-boletim/conferir   até 500 linhas, sem gravar: o que casa com lote, o que muda, pessoas novas e o que seria recusado
 *   POST /:ibge/carga-boletim/gravar     até 500 linhas por chamada, todas com a mesma carga (uuid) e o mesmo motivo
 *   GET  /:ibge/carga-boletim/historico  as últimas cargas do município
 *   POST /:ibge/carga-boletim/desfazer   { carga, motivo } → volta o boletim de cada lote ao que era (menos os mexidos depois),
 *                                        encerra os vínculos e exclui as pessoas que a carga criou e que não têm outro vínculo
 *
 * Corpo de conferir e gravar: { chave_banco ('inscricao' | 'cod_lote' | 'id'), mascara: { alnum, zeros, caixa }, sem_documento,
 *   linhas: [{ n, chave, bic: { campo: valor }, pessoas: [{ nome, cpf_cnpj, tipo, email, telefone, endereco, observacao, papel, percentual }] }] }.
 * Só o que vem preenchido é gravado; nada é apagado; a geometria não muda. Regras: server/cargaBoletim.js.
 * Sem a migração 2026-12-31_carga_boletim.sql as rotas respondem 503 e nada é gravado.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const PERM = require('../permissoes');
const B = require('./bic');
const C = require('../cargaBoletim');
const ML = require('../mesclagem');

const corpo = express.json({ limit: '8mb' });             // lido só depois de conferir o acesso (index.js deixa estas rotas sem o leitor padrão)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PROBLEMAS = 2000;
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const motivoDe = b => String((b && b.motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 240);
function falha(res, e) {
  if (e && e.code === '42P01' && /cad_cargas_boletim/.test(e.message || '')) return res.status(503).json({ erro: 'a carga em massa do boletim ainda não foi habilitada neste ambiente', habilitado: false });
  return B.falha(res, e);
}

/** lotes do município pela chave normalizada: Map(chave → [id]) */
async function lotesPorChave(q, ibge, p) {
  const m = new Map(), poe = (k, id) => { if (k == null) return; const a = m.get(k); if (a) a.push(id); else m.set(k, [id]); };
  if (p.chave_banco === 'id') {
    const ids = [...new Set(p.linhas.map(l => String(l.chave == null ? '' : l.chave).trim()).filter(k => /^[1-9]\d{0,14}$/.test(k)).map(Number))];
    const r = await q(`SELECT id FROM cad_lotes WHERE cod_ibge = $1::int AND id = ANY($2::bigint[])`, [ibge, ids]);
    r.rows.forEach(x => poe(String(x.id), Number(x.id)));
    return { mapa: m, chave: l => { const k = String(l.chave == null ? '' : l.chave).trim(); return /^[1-9]\d{0,14}$/.test(k) ? k : null; } };
  }
  const col = p.chave_banco === 'cod_lote' ? 'cod_lote' : 'inscricao';
  const r = await q(`SELECT id, ${col} AS k FROM cad_lotes WHERE cod_ibge = $1::int AND ${col} IS NOT NULL`, [ibge]);
  r.rows.forEach(x => poe(ML.normalizarChave(x.k, p.mascara), Number(x.id)));
  return { mapa: m, chave: l => ML.normalizarChave(l.chave, p.mascara) };
}

/**
 * Monta o plano da chamada sem gravar: para cada linha, o lote, o boletim antes e depois e as pessoas a criar ou a ligar.
 * Com travar = true, as linhas de cad_bic dos lotes ficam travadas até o fim da transação.
 */
async function planejar(q, ibge, p, travar) {
  const campos = await B.camposDe(ibge, 'lote', q);
  const problemas = [], prob = (l, parte, motivo) => problemas.push({ n: l.n, chave: l.chave, parte, motivo });
  const prontas = p.linhas.map(l => C.prepararLinha(campos, l, { sem_documento: p.sem_documento }));
  prontas.forEach(l => problemas.push(...l.problemas));
  const { mapa, chave } = await lotesPorChave(q, ibge, p);
  const vistos = new Set(), itens = [];
  let sem_par = 0, ambiguas = 0, repetidas = 0;
  for (const l of prontas) {
    if (l.chave == null || (!l.bic && !l.pessoas.length)) continue;
    const k = chave(l), ids = k == null ? null : mapa.get(k);
    if (!ids) { sem_par++; prob(l, 'linha', 'nenhum lote do cadastro tem essa chave'); continue; }
    if (ids.length > 1) { ambiguas++; prob(l, 'linha', 'a chave aparece em ' + ids.length + ' lotes do cadastro'); continue; }
    if (vistos.has(ids[0])) { repetidas++; prob(l, 'linha', 'chave repetida no arquivo: só a primeira linha do lote é usada'); continue; }
    vistos.add(ids[0]); itens.push({ n: l.n, chave: l.chave, lote_id: ids[0], bic: l.bic, pessoas: l.pessoas, antes: null, depois: null, ligar: [] });
  }
  const lotes = itens.map(i => i.lote_id);
  // boletim: antes e depois
  const at = await q(`SELECT feicao_id, valores FROM cad_bic WHERE cod_ibge = $1::int AND entidade = 'lote' AND feicao_id = ANY($2::bigint[])${travar ? ' FOR UPDATE' : ''}`, [ibge, lotes]);
  const atual = new Map(at.rows.map(x => [Number(x.feicao_id), x.valores]));
  let bic_mudam = 0, bic_iguais = 0;
  for (const i of itens) {
    if (!i.bic) continue;
    i.antes = atual.has(i.lote_id) ? atual.get(i.lote_id) : null;
    const depois = C.juntar(i.antes, i.bic);
    if (C.igual(i.antes, depois)) bic_iguais++; else { i.depois = depois; bic_mudam++; }
  }
  // pessoas: as que já existem pelo documento; sem documento, só a que já está ligada ao mesmo lote com o mesmo nome
  const docs = [...new Set(itens.flatMap(i => i.pessoas.map(x => x.pessoa.cpf_cnpj).filter(Boolean)))];
  const pd = docs.length ? await q(`SELECT id, cpf_cnpj FROM cad_pessoas WHERE cod_ibge = $1::int AND excluido_em IS NULL AND cpf_cnpj = ANY($2::text[])`, [ibge, docs]) : { rows: [] };
  const porDoc = new Map(pd.rows.map(x => [x.cpf_cnpj, Number(x.id)]));
  const vs = lotes.length ? await q(`SELECT v.lote_id, v.pessoa_id, v.papel, v.percentual::float8 AS percentual, p.nome, p.cpf_cnpj FROM cad_lote_pessoas v JOIN cad_pessoas p ON p.id = v.pessoa_id
                                     WHERE v.cod_ibge = $1::int AND v.lote_id = ANY($2::bigint[]) AND v.encerrado_em IS NULL AND p.excluido_em IS NULL`, [ibge, lotes]) : { rows: [] };
  const doLote = new Map(); vs.rows.forEach(x => { const k = Number(x.lote_id); (doLote.get(k) || doLote.set(k, []).get(k)).push(x); });
  const novas = new Map();                                   // pessoas a criar: chave interna → { pessoa, id }
  let vinculos_novos = 0, vinculos_existentes = 0;
  for (const i of itens) {
    const ja = doLote.get(i.lote_id) || [];
    let soma = ja.filter(x => ['proprietario', 'coproprietario'].includes(x.papel)).reduce((s, x) => s + (x.percentual || 0), 0);
    for (const x of i.pessoas) {
      const doc = x.pessoa.cpf_cnpj, nome = C.semAcento(x.pessoa.nome);
      let pid = doc ? porDoc.get(doc) : (ja.find(v => !v.cpf_cnpj && C.semAcento(v.nome) === nome) || {}).pessoa_id;
      pid = pid == null ? null : Number(pid);
      if (pid != null && ja.some(v => Number(v.pessoa_id) === pid && v.papel === x.papel)) { vinculos_existentes++; continue; }
      if (x.percentual != null && ['proprietario', 'coproprietario'].includes(x.papel)) {
        if (soma + x.percentual > 100.0005) { prob(i, 'pessoa', 'a soma dos percentuais dos proprietários do lote passaria de 100%'); continue; }
        soma += x.percentual;
      }
      let ref = null;
      if (pid == null) { ref = doc ? 'd:' + doc : 'l:' + i.lote_id + ':' + nome; if (!novas.has(ref)) novas.set(ref, { pessoa: x.pessoa, id: null }); }
      i.ligar.push({ pid, ref, papel: x.papel, percentual: x.percentual }); vinculos_novos++;
    }
  }
  const pessoasNoArquivo = new Set(itens.flatMap(i => i.ligar.map(x => x.pid != null ? 'p:' + x.pid : x.ref)));
  return { itens, novas, problemas,
    resumo: { linhas: p.linhas.length, pares: itens.length, sem_par, ambiguas, repetidas, bic_mudam, bic_iguais, pessoas_novas: novas.size,
      pessoas_existentes: [...pessoasNoArquivo].filter(k => k.startsWith('p:')).length, vinculos_novos, vinculos_existentes, problemas: problemas.length } };
}
const resposta = (plano, extra) => Object.assign({ ok: true }, plano.resumo, { lista_problemas: plano.problemas.slice(0, MAX_PROBLEMAS), problemas_cortados: Math.max(0, plano.problemas.length - MAX_PROBLEMAS) }, extra);

/* ── campos do boletim que faltam ─────────────────────────────────────────────────────────────────── */
router.post('/:ibge/carga-boletim/campos', PERM.exigirPermissao('configuracao'), corpo, async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = parseInt(s, 10);
  try {
    const r = await B.transacao(async q => {
      const existentes = await B.camposDe(ibge, 'lote', q), n = C.camposNovos(existentes, req.body && req.body.campos);
      for (const c of n.novos) {
        await q(`INSERT INTO cad_bic_campos (cod_ibge, entidade, chave, rotulo, grupo, tipo, opcoes, obrigatorio, sensivel, ordem, ativo, atualizado_por_email)
                 VALUES ($1::int, 'lote', $2, $3, $4, $5, $6::jsonb, $7::boolean, $8::boolean, $9::int, true, $10)`,
          [ibge, c.chave, c.rotulo, c.grupo, c.tipo, JSON.stringify(c.opcoes), c.obrigatorio, c.sensivel, c.ordem, req.usuario.email]);
      }
      return { criados: n.novos.map(c => c.chave), ja_existiam: n.ja_existiam, total: existentes.length + n.novos.length };
    });
    res.json(Object.assign({ ok: true }, r));
  } catch (e) { falha(res, e); }
});

/* ── conferir ─────────────────────────────────────────────────────────────────────────────────────── */
router.post('/:ibge/carga-boletim/conferir', B.exigirTecnico, corpo, async (req, res) => {
  const ibge = req.ibge;
  try {
    const p = C.conferirPedido(req.body, C.MAX_CONFERIR);
    const plano = await planejar((s, a) => db.query(s, a), ibge, p, false);
    await B.anotar(null, ibge, req.usuario, 'conferiu carga em massa do boletim e das pessoas', plano.resumo.linhas + ' linhas');
    res.set('Cache-Control', 'no-store').json(resposta(plano));
  } catch (e) { falha(res, e); }
});

/* ── gravar ───────────────────────────────────────────────────────────────────────────────────────── */
router.post('/:ibge/carga-boletim/gravar', B.exigirTecnico, corpo, async (req, res) => {
  const ibge = req.ibge, u = req.usuario, b = req.body || {};
  try {
    const p = C.conferirPedido(b, C.MAX_GRAVAR), motivo = motivoDe(b), carga = String(b.carga || '').toLowerCase();
    if (!UUID.test(carga)) throw erroHttp(400, 'carga inválida');
    if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da carga (pelo menos 5 caracteres)');
    const r = await B.transacao(async q => {
      const c0 = await q(`SELECT cod_ibge, usuario_id, desfeita_em FROM cad_cargas_boletim WHERE id = $1::uuid FOR UPDATE`, [carga]);
      if (c0.rows.length && (c0.rows[0].cod_ibge !== ibge || String(c0.rows[0].usuario_id) !== String(u.id))) throw erroHttp(409, 'essa carga é de outro usuário ou de outro município');
      if (c0.rows.length && c0.rows[0].desfeita_em) throw erroHttp(409, 'essa carga já foi desfeita');
      const plano = await planejar(q, ibge, p, true);
      const nada = !plano.novas.size && !plano.itens.some(i => i.depois || i.ligar.length);              // chamada sem efeito não abre carga no histórico
      if (!c0.rows.length && !nada) await q(`INSERT INTO cad_cargas_boletim (id, cod_ibge, motivo, usuario_id, usuario_email) VALUES ($1::uuid, $2::int, $3, $4, $5)`, [carga, ibge, motivo, String(u.id), u.email]);
      if (nada) return resposta(plano, { carga, gravados: { boletins: 0, pessoas: 0, vinculos: 0 } });
      // 1) pessoas novas
      for (const n of plano.novas.values()) {
        const x = n.pessoa, ins = await q(`INSERT INTO cad_pessoas (cod_ibge, tipo, nome, cpf_cnpj, email, telefone, endereco, observacao, criado_por_email, atualizado_por_email)
                                          VALUES ($1::int, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`, [ibge, x.tipo, x.nome, x.cpf_cnpj, x.email, x.telefone, x.endereco, x.observacao, u.email]);
        n.id = Number(ins.rows[0].id);
      }
      // 2) boletim e histórico, em lote
      const mudam = plano.itens.filter(i => i.depois);
      const hist = new Map();
      if (mudam.length) {
        const dados = JSON.stringify(mudam.map(i => ({ id: i.lote_id, a: i.antes, d: i.depois })));
        await q(`INSERT INTO cad_bic (cod_ibge, entidade, feicao_id, valores, atualizado_por_email)
                 SELECT $1::int, 'lote', x.id, x.d, $2 FROM jsonb_to_recordset($3::jsonb) AS x(id bigint, d jsonb)
                 ON CONFLICT (cod_ibge, entidade, feicao_id) DO UPDATE SET valores = excluded.valores, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [ibge, u.email, dados]);
        const h = await q(`INSERT INTO cad_bic_historico (cod_ibge, entidade, feicao_id, motivo, usuario_id, usuario_email, antes, depois)
                           SELECT $1::int, 'lote', x.id, $2, $3, $4, nullif(x.a, 'null'::jsonb), x.d FROM jsonb_to_recordset($5::jsonb) AS x(id bigint, a jsonb, d jsonb)
                           RETURNING id, feicao_id`, [ibge, ('Carga em massa: ' + motivo).slice(0, 300), String(u.id), u.email, dados]);
        h.rows.forEach(x => hist.set(Number(x.feicao_id), Number(x.id)));
      }
      // 3) vínculos
      const ligar = plano.itens.flatMap(i => i.ligar.map(x => ({ l: i.lote_id, p: x.pid != null ? x.pid : plano.novas.get(x.ref).id, papel: x.papel, perc: x.percentual })));
      const vinc = new Map();
      if (ligar.length) {
        const v = await q(`INSERT INTO cad_lote_pessoas (cod_ibge, lote_id, pessoa_id, papel, percentual, observacao, criado_por_email)
                           SELECT $1::int, x.l, x.p, x.papel, x.perc, 'carga em massa', $2 FROM jsonb_to_recordset($3::jsonb) AS x(l bigint, p bigint, papel text, perc numeric)
                           RETURNING id, lote_id`, [ibge, u.email, JSON.stringify(ligar)]);
        v.rows.forEach(x => { const k = Number(x.lote_id); (vinc.get(k) || vinc.set(k, []).get(k)).push(Number(x.id)); });
      }
      // 4) o que a carga fez em cada lote (para desfazer) e os totais
      const criadasDe = i => [...new Set(i.ligar.filter(x => x.pid == null).map(x => plano.novas.get(x.ref).id))];
      const feitos = plano.itens.filter(i => i.depois || i.ligar.length).map(i => ({ l: i.lote_id, h: hist.get(i.lote_id) || null, p: criadasDe(i), v: vinc.get(i.lote_id) || [] }));
      if (feitos.length) {
        await q(`INSERT INTO cad_cargas_boletim_itens (carga_id, cod_ibge, lote_id, historico_id, pessoas_criadas, vinculos_criados)
                 SELECT $1::uuid, $2::int, x.l, x.h, coalesce((SELECT array_agg(e::bigint) FROM jsonb_array_elements_text(x.p) e), '{}'), coalesce((SELECT array_agg(e::bigint) FROM jsonb_array_elements_text(x.v) e), '{}')
                 FROM jsonb_to_recordset($3::jsonb) AS x(l bigint, h bigint, p jsonb, v jsonb)`, [carga, ibge, JSON.stringify(feitos)]);
      }
      await q(`UPDATE cad_cargas_boletim SET linhas = linhas + $2::int, boletins = boletins + $3::int, pessoas = pessoas + $4::int, vinculos = vinculos + $5::int, atualizado_em = now() WHERE id = $1::uuid`,
        [carga, p.linhas.length, mudam.length, plano.novas.size, ligar.length]);
      await B.anotar(q, ibge, u, 'gravou carga em massa do boletim e das pessoas', 'carga ' + carga + ': ' + mudam.length + ' boletins, ' + plano.novas.size + ' pessoas, ' + ligar.length + ' vínculos');
      return resposta(plano, { carga, gravados: { boletins: mudam.length, pessoas: plano.novas.size, vinculos: ligar.length } });
    });
    res.json(r);
  } catch (e) { falha(res, e); }
});

/* ── histórico ────────────────────────────────────────────────────────────────────────────────────── */
router.get('/:ibge/carga-boletim/historico', B.exigirTecnico, async (req, res) => {
  try {
    const r = await db.query(`SELECT id, motivo, usuario_email, criado_em, atualizado_em, linhas, boletins, pessoas, vinculos, desfeita_em, desfeita_por_email, desfeita_motivo
                              FROM cad_cargas_boletim WHERE cod_ibge = $1::int ORDER BY criado_em DESC LIMIT 50`, [req.ibge]);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, cargas: r.rows });
  } catch (e) { falha(res, e); }
});

/* ── desfazer ─────────────────────────────────────────────────────────────────────────────────────── */
router.post('/:ibge/carga-boletim/desfazer', B.exigirTecnico, corpo, async (req, res) => {
  const ibge = req.ibge, u = req.usuario, b = req.body || {};
  try {
    const carga = String(b.carga || '').toLowerCase(), motivo = motivoDe(b);
    if (!UUID.test(carga)) throw erroHttp(400, 'carga inválida');
    if (motivo.length < 5) throw erroHttp(400, 'informe o motivo para desfazer (pelo menos 5 caracteres)');
    const r = await B.transacao(async q => {
      const c0 = await q(`SELECT cod_ibge, desfeita_em FROM cad_cargas_boletim WHERE id = $1::uuid FOR UPDATE`, [carga]);
      if (!c0.rows.length || c0.rows[0].cod_ibge !== ibge) throw erroHttp(404, 'carga não encontrada neste município');
      if (c0.rows[0].desfeita_em) throw erroHttp(409, 'essa carga já foi desfeita');
      // boletim: por lote, o "antes" do primeiro item e o "depois" do último; só volta o que continua como a carga deixou
      const alvo = `SELECT DISTINCT ON (i.lote_id) i.lote_id,
                      first_value(h.antes) OVER w AS antes, last_value(h.depois) OVER w AS depois
                    FROM cad_cargas_boletim_itens i JOIN cad_bic_historico h ON h.id = i.historico_id
                    WHERE i.carga_id = $1::uuid AND i.cod_ibge = $2::int
                    WINDOW w AS (PARTITION BY i.lote_id ORDER BY i.id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)`;
      const tot = await q(`SELECT count(*)::int AS n FROM (${alvo}) a`, [carga, ibge]);
      const volta = await q(`WITH a AS (${alvo}),
          ok AS (SELECT a.lote_id, coalesce(a.antes, '{}'::jsonb) AS antes, b.valores AS agora FROM a JOIN cad_bic b ON b.cod_ibge = $2::int AND b.entidade = 'lote' AND b.feicao_id = a.lote_id WHERE b.valores = a.depois),
          h AS (INSERT INTO cad_bic_historico (cod_ibge, entidade, feicao_id, motivo, usuario_id, usuario_email, antes, depois)
                SELECT $2::int, 'lote', ok.lote_id, $3, $4, $5, ok.agora, ok.antes FROM ok RETURNING feicao_id),
          up AS (UPDATE cad_bic b SET valores = ok.antes, atualizado_por_email = $5, atualizado_em = now() FROM ok WHERE b.cod_ibge = $2::int AND b.entidade = 'lote' AND b.feicao_id = ok.lote_id RETURNING b.feicao_id)
        SELECT (SELECT count(*) FROM up)::int AS n, (SELECT count(*) FROM h)::int AS nh`, [carga, ibge, ('Carga em massa desfeita: ' + motivo).slice(0, 300), String(u.id), u.email]);
      const v = await q(`UPDATE cad_lote_pessoas SET encerrado_em = now(), encerrado_por_email = $3
                         WHERE cod_ibge = $2::int AND encerrado_em IS NULL AND id IN (SELECT unnest(vinculos_criados) FROM cad_cargas_boletim_itens WHERE carga_id = $1::uuid)`, [carga, ibge, u.email]);
      const pe = await q(`UPDATE cad_pessoas p SET excluido_em = now(), excluido_por_email = $3
                          WHERE p.cod_ibge = $2::int AND p.excluido_em IS NULL AND p.id IN (SELECT unnest(pessoas_criadas) FROM cad_cargas_boletim_itens WHERE carga_id = $1::uuid)
                            AND NOT EXISTS (SELECT 1 FROM cad_lote_pessoas x WHERE x.pessoa_id = p.id AND x.encerrado_em IS NULL)
                            AND NOT EXISTS (SELECT 1 FROM cad_edificacao_pessoas x WHERE x.pessoa_id = p.id AND x.encerrado_em IS NULL)`, [carga, ibge, u.email]);
      await q(`UPDATE cad_cargas_boletim SET desfeita_em = now(), desfeita_por_email = $2, desfeita_motivo = $3, atualizado_em = now() WHERE id = $1::uuid`, [carga, u.email, motivo]);
      await B.anotar(q, ibge, u, 'desfez carga em massa do boletim e das pessoas', 'carga ' + carga);
      return { boletins_voltaram: volta.rows[0].n, boletins_mantidos: tot.rows[0].n - volta.rows[0].n, vinculos_encerrados: v.rowCount, pessoas_excluidas: pe.rowCount };
    });
    res.json(Object.assign({ ok: true, carga }, r));
  } catch (e) { falha(res, e); }
});

module.exports = router;

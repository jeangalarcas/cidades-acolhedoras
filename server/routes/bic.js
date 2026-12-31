/**
 * SGA — BIC, pessoas e técnicos responsáveis (server/routes/bic.js) — montado em /api/cadastro
 *
 * REGRA DE ACESSO A DADOS PESSOAIS
 *   Pessoas, vínculos de pessoa com lote e campos do BIC marcados como sensíveis só são entregues ao
 *   ADMINISTRADOR (sempre, decisão de Jean em 19/12/2026) e ao TÉCNICO RESPONSÁVEL indicado para o município
 *   (tabela cad_permissoes). O admin indica e revoga técnicos e configura o BIC.
 *   A indicação é conferida no banco a cada requisição: indicar ou revogar vale na hora.
 *   Toda consulta ou alteração de dado pessoal é registrada em cad_acessos_pessoais (sem o dado em si).
 *
 *   GET    /:ibge/permissoes/eu                 logado → { admin, tecnico, pessoais } (pessoais: vê dados pessoais = admin ou técnico)
 *   GET    /:ibge/permissoes                    admin  → técnicos indicados (ativos e revogados recentes)
 *   POST   /:ibge/permissoes                    admin  · { email, observacao }
 *   DELETE /:ibge/permissoes/:pid               admin  → revoga
 *   GET    /:ibge/acessos-pessoais              admin  → últimas consultas a dados pessoais
 *   GET    /:ibge/bic/campos/:entidade          logado → definição dos campos (o admin vê também os desativados)
 *   PUT    /:ibge/bic/campos/:entidade          admin  · { campos: [...] }
 *   GET    /:ibge/bic/modelo/:entidade          admin  → modelo sugerido de campos
 *   GET    /:ibge/bic/lote/:id                  logado → valores (sem os sensíveis para quem não é técnico)
 *   PUT    /:ibge/bic/lote/:id                  admin ou técnico · { valores, motivo }
 *   …      /:ibge/bic/edificacao/:id e /:ibge/bic/secao/:id   o mesmo, para a edificação e para a seção (face de quadra)
 *   GET    /:ibge/lote/:id/pessoas              logado → admin ou técnico: lista; demais: { restrito, quantidade }
 *   POST   /:ibge/lote/:id/pessoas              admin ou técnico · { pessoa_id | pessoa: {...}, papel, percentual, observacao }
 *   DELETE /:ibge/lote/:id/pessoas/:vid         admin ou técnico
 *   …      /:ibge/edificacao/:id/pessoas[/:vid]  o mesmo para a edificação; com unidade_id, para uma unidade dela (F135)
 *   GET    /:ibge/pessoas?q=                    admin ou técnico → busca por nome ou CPF/CNPJ
 *   PUT    /:ibge/pessoas/:pid                  admin ou técnico
 *   DELETE /:ibge/pessoas/:pid                  admin ou técnico (só sem vínculo ativo)
 *
 * Sem a migração 2026-12-18_bic_pessoas_permissoes.sql as rotas respondem 503 e nada é gravado.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin, exigirAdmin } = require('../auth');
const PERM = require('../permissoes');   // F018: configurar os campos do BIC conforme o perfil
const P = require('../cadastroPessoas');

const PAPEIS = ['proprietario', 'coproprietario', 'possuidor', 'usufrutuario', 'responsavel'];
const TABELAS_NOVAS = /"(cad_edificacoes|cad_permissoes|cad_pessoas|cad_lote_pessoas|cad_edificacao_pessoas|cad_bic_campos|cad_bic|cad_bic_historico|cad_acessos_pessoais)"/;

function ibgeDe(req, res) {
  const s = String(req.params.ibge || '');
  if (!/^\d{7}$/.test(s)) { res.status(400).json({ erro: 'código IBGE inválido' }); return null; }
  return parseInt(s, 10);
}
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v || '')) ? Number(v) : null);
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && TABELAS_NOVAS.test(e.message || ''))
    return res.status(503).json({ erro: 'o BIC e os proprietários ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: /cad_pessoas_doc/.test(e.message || '') ? 'já existe uma pessoa com esse CPF/CNPJ neste município' : 'registro repetido' });
  console.error('[bic]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar o cadastro' });
}
async function transacao(fn) {
  const cli = db.connect ? await db.connect() : null;
  const q = (sql, params) => (cli || db).query(sql, params);
  try { await q('BEGIN'); const r = await fn(q); await q('COMMIT'); return r; }
  catch (e) { try { await q('ROLLBACK'); } catch (_) {} throw e; }
  finally { if (cli) cli.release(); }
}

/** O usuário é técnico responsável deste município? Consulta o banco a cada vez (efeito imediato). */
async function ehTecnico(usuario, ibge) {
  const email = String(usuario.email || '').trim().toLowerCase(); if (!email) return false;
  const r = await db.query(`SELECT id, usuario_id FROM cad_permissoes WHERE cod_ibge = $1::int AND usuario_email = $2 AND nivel = 'tecnico' AND revogado_em IS NULL LIMIT 1`, [ibge, email]);
  if (!r.rows.length) return false;
  const p = r.rows[0];
  if (p.usuario_id == null) {            // primeiro acesso de quem entrou com esse e-mail: a indicação passa a valer para este usuário
    await db.query(`UPDATE cad_permissoes SET usuario_id = $2 WHERE id = $1::bigint AND usuario_id IS NULL`, [p.id, String(usuario.id)]);
    return true;
  }
  return String(p.usuario_id) === String(usuario.id);
}
/** Pode ver e alterar dados pessoais deste município: o administrador, sempre; os demais, só se indicados como técnico responsável. */
async function vePessoais(usuario, ibge) { return usuario.admin ? true : ehTecnico(usuario, ibge); }
const exigirTecnico = (req, res, next) => exigirLogin(req, res, async () => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    if (!(await vePessoais(req.usuario, ibge))) return res.status(403).json({ erro: 'acesso restrito ao administrador e aos técnicos responsáveis indicados para este município' });
    req.ibge = ibge; next();
  } catch (e) { falha(res, e); }
});
/** Registra consulta ou alteração de dado pessoal. Se o registro falhar, a operação é recusada (não há acesso sem registro). */
const anotar = (q, ibge, u, acao, alvo) => (q || ((s, p) => db.query(s, p)))(
  `INSERT INTO cad_acessos_pessoais (cod_ibge, usuario_id, usuario_email, acao, alvo) VALUES ($1::int, $2, $3, $4, $5)`, [ibge, String(u.id), u.email, acao, alvo == null ? null : String(alvo).slice(0, 120)]);
async function loteExiste(ibge, id) {
  const r = await db.query(`SELECT 1 FROM cad_lotes WHERE id = $1::bigint AND cod_ibge = $2::int`, [id, ibge]);
  return r.rows.length > 0;
}
async function edificacaoExiste(ibge, id) {
  const r = await db.query(`SELECT 1 FROM cad_edificacoes WHERE id = $1::bigint AND cod_ibge = $2::int`, [id, ibge]);
  return r.rows.length > 0;
}

async function secaoExiste(ibge, id) {
  const r = await db.query(`SELECT 1 FROM cad_secoes WHERE id = $1::bigint AND cod_ibge = $2::int`, [id, ibge]);
  return r.rows.length > 0;
}

/* ── técnicos responsáveis ──────────────────────────────────────────────── */
router.get('/:ibge/permissoes/eu', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try { const tecnico = await ehTecnico(req.usuario, ibge), configurar = await PERM.pode(req, ibge, 'configuracao');
        res.json({ habilitado: true, admin: !!req.usuario.admin, tecnico, pessoais: !!req.usuario.admin || tecnico, configurar }); } catch (e) { falha(res, e); }
});
router.get('/:ibge/permissoes', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const r = await db.query(
      `SELECT id, usuario_email, (usuario_id IS NOT NULL) AS ja_acessou, observacao, concedido_por_email, concedido_em, revogado_em, revogado_por_email
         FROM cad_permissoes WHERE cod_ibge = $1::int AND nivel = 'tecnico' ORDER BY (revogado_em IS NULL) DESC, coalesce(revogado_em, concedido_em) DESC LIMIT 200`, [ibge]);
    res.json({ habilitado: true, itens: r.rows });
  } catch (e) { falha(res, e); }
});
router.post('/:ibge/permissoes', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: 'informe o e-mail de login do técnico' });
  const observacao = String((req.body && req.body.observacao) || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  try {
    const ja = await db.query(`SELECT 1 FROM cad_permissoes WHERE cod_ibge = $1::int AND usuario_email = $2 AND nivel = 'tecnico' AND revogado_em IS NULL`, [ibge, email]);
    if (ja.rows.length) return res.status(409).json({ erro: 'esse e-mail já está indicado como técnico responsável deste município' });
    // se esse e-mail já foi usado por um usuário em outra indicação, a nova já nasce ligada ao mesmo usuário
    const r = await db.query(`INSERT INTO cad_permissoes (cod_ibge, usuario_email, nivel, observacao, concedido_por_email, usuario_id)
                              VALUES ($1::int, $2, 'tecnico', $3, $4, (SELECT usuario_id FROM cad_permissoes WHERE usuario_email = $2 AND usuario_id IS NOT NULL ORDER BY id DESC LIMIT 1))
                              RETURNING id, usuario_email, concedido_em`, [ibge, email, observacao, req.usuario.email]);
    await anotar(null, ibge, req.usuario, 'indicou técnico responsável', email);
    res.status(201).json({ ok: true, permissao: r.rows[0] });
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/permissoes/:pid', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const pid = idDe(req.params.pid); if (pid == null) return res.status(400).json({ erro: 'indicação inválida' });
  try {
    const r = await db.query(`UPDATE cad_permissoes SET revogado_em = now(), revogado_por_email = $3 WHERE id = $1::bigint AND cod_ibge = $2::int AND revogado_em IS NULL RETURNING usuario_email`, [pid, ibge, req.usuario.email]);
    if (!r.rows.length) return res.status(404).json({ erro: 'indicação não encontrada' });
    await anotar(null, ibge, req.usuario, 'revogou técnico responsável', r.rows[0].usuario_email);
    res.json({ ok: true });
  } catch (e) { falha(res, e); }
});
router.get('/:ibge/acessos-pessoais', exigirAdmin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  try {
    const r = await db.query(`SELECT feito_em, usuario_email, acao, alvo FROM cad_acessos_pessoais WHERE cod_ibge = $1::int ORDER BY id DESC LIMIT 200`, [ibge]);
    res.json({ habilitado: true, itens: r.rows });
  } catch (e) { falha(res, e); }
});

/* ── BIC: campos ────────────────────────────────────────────────────────── */
const entidadeDe = (req, res) => { const e = String(req.params.entidade || ''); if (!P.ENTIDADES.includes(e)) { res.status(400).json({ erro: 'entidade inválida' }); return null; } return e; };
const COLS_CAMPO = `chave, rotulo, grupo, tipo, opcoes, obrigatorio, sensivel, ordem, ativo`;
const camposDe = (ibge, entidade, q) => (q || ((s, p) => db.query(s, p)))(`SELECT ${COLS_CAMPO} FROM cad_bic_campos WHERE cod_ibge = $1::int AND entidade = $2 ORDER BY ordem, id`, [ibge, entidade]).then(r => r.rows);

router.get('/:ibge/bic/campos/:entidade', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return; const ent = entidadeDe(req, res); if (!ent) return;
  try { const c = await camposDe(ibge, ent); res.json({ habilitado: true, entidade: ent, campos: req.usuario.admin ? c : c.filter(x => x.ativo) }); } catch (e) { falha(res, e); }
});
router.get('/:ibge/bic/modelo/:entidade', PERM.exigirPermissao('configuracao'), (req, res) => {
  const ent = entidadeDe(req, res); if (!ent) return;
  res.json({ entidade: ent, campos: ent === 'lote' ? P.conferirCampos(P.MODELO_LOTE) : P.conferirCampos(ent === 'edificacao' ? P.MODELO_EDIFICACAO : P.MODELO_SECAO) });
});
router.put('/:ibge/bic/campos/:entidade', PERM.exigirPermissao('configuracao'), async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return; const ent = entidadeDe(req, res); if (!ent) return;
  try {
    const lista = P.conferirCampos(req.body && req.body.campos);
    const campos = await transacao(async q => {
      // o que não veio na lista é desativado, nunca apagado: os valores já gravados continuam com significado
      await q(`UPDATE cad_bic_campos SET ativo = false, atualizado_por_email = $3, atualizado_em = now() WHERE cod_ibge = $1::int AND entidade = $2 AND ativo AND NOT (chave = ANY($4::text[]))`,
        [ibge, ent, req.usuario.email, lista.map(c => c.chave)]);
      for (const c of lista) {
        await q(`INSERT INTO cad_bic_campos (cod_ibge, entidade, chave, rotulo, grupo, tipo, opcoes, obrigatorio, sensivel, ordem, ativo, atualizado_por_email)
                 VALUES ($1::int, $2, $3, $4, $5, $6, $7::jsonb, $8::boolean, $9::boolean, $10::int, $11::boolean, $12)
                 ON CONFLICT (cod_ibge, entidade, chave) DO UPDATE SET rotulo = excluded.rotulo, grupo = excluded.grupo, tipo = excluded.tipo, opcoes = excluded.opcoes,
                   obrigatorio = excluded.obrigatorio, sensivel = excluded.sensivel, ordem = excluded.ordem, ativo = excluded.ativo, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`,
          [ibge, ent, c.chave, c.rotulo, c.grupo, c.tipo, JSON.stringify(c.opcoes), c.obrigatorio, c.sensivel, c.ordem, c.ativo, req.usuario.email]);
      }
      return camposDe(ibge, ent, q);
    });
    res.json({ ok: true, entidade: ent, campos });
  } catch (e) { falha(res, e); }
});

/* ── BIC: valores do lote, da edificação e da seção ───────────────────────────────────────────────── */
for (const [ENT, NOME, A_O, existe] of [['lote', 'lote', 'o lote', loteExiste], ['edificacao', 'edificação', 'a edificação', edificacaoExiste], ['secao', 'seção', 'a seção', secaoExiste]]) {
router.get('/:ibge/bic/' + ENT + '/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: NOME + (ENT === 'lote' ? ' inválido' : ' inválida') });
  try {
    const [todos, v, tec] = await Promise.all([camposDe(ibge, ENT), db.query(`SELECT valores, atualizado_por_email, atualizado_em FROM cad_bic WHERE cod_ibge = $1::int AND entidade = '${ENT}' AND feicao_id = $2::bigint`, [ibge, id]), vePessoais(req.usuario, ibge)]);
    const ativos = todos.filter(c => c.ativo), valores = (v.rows[0] && v.rows[0].valores) || {};
    const visto = tec ? { campos: ativos, valores: Object.fromEntries(ativos.filter(c => valores[c.chave] != null).map(c => [c.chave, valores[c.chave]])), restritos: 0 } : P.semSensiveis(ativos, valores);
    if (tec && ativos.some(c => c.sensivel && valores[c.chave] != null)) await anotar(null, ibge, req.usuario, 'consultou campos sensíveis do BIC', NOME + ' ' + id);
    res.set('Cache-Control', 'no-store').json({ habilitado: true, campos: visto.campos, valores: visto.valores, restritos: visto.restritos, pessoais: tec, podeEditar: tec,
      atualizado_em: v.rows[0] ? v.rows[0].atualizado_em : null, atualizado_por_email: tec && v.rows[0] ? v.rows[0].atualizado_por_email : undefined });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/bic/' + ENT + '/:id', exigirLogin, async (req, res) => {
  const ibge = ibgeDe(req, res); if (ibge == null) return;
  const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: NOME + (ENT === 'lote' ? ' inválido' : ' inválida') });
  const motivo = String((req.body && req.body.motivo) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  try {
    const tec = await vePessoais(req.usuario, ibge);
    if (!tec) throw erroHttp(403, 'só o administrador ou um técnico responsável altera o BIC');
    if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da alteração (pelo menos 5 caracteres)');
    if (!(await existe(ibge, id))) throw erroHttp(404, A_O + ' não existe neste município');
    const campos = await camposDe(ibge, ENT);
    if (!campos.some(c => c.ativo)) throw erroHttp(409, 'o BIC deste município ainda não tem campos configurados');
    const r = await transacao(async q => {
      const at = await q(`SELECT valores FROM cad_bic WHERE cod_ibge = $1::int AND entidade = '${ENT}' AND feicao_id = $2::bigint FOR UPDATE`, [ibge, id]);
      const antes = at.rows[0] ? at.rows[0].valores : null;
      const depois = P.conferirValores(campos, req.body && req.body.valores, antes || {}, tec);
      // valores de campos desativados ficam guardados como estão
      Object.keys(antes || {}).forEach(k => { if (!(k in depois) && !campos.some(c => c.ativo && c.chave === k)) depois[k] = antes[k]; });
      const canon = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));          // o banco devolve as chaves em outra ordem
      if (canon(antes || {}) === canon(depois)) throw erroHttp(409, 'nada foi alterado: os valores informados são iguais aos que já estão no BIC');
      await q(`INSERT INTO cad_bic (cod_ibge, entidade, feicao_id, valores, atualizado_por_email) VALUES ($1::int, '${ENT}', $2::bigint, $3::jsonb, $4)
               ON CONFLICT (cod_ibge, entidade, feicao_id) DO UPDATE SET valores = excluded.valores, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`,
        [ibge, id, JSON.stringify(depois), req.usuario.email]);
      await q(`INSERT INTO cad_bic_historico (cod_ibge, entidade, feicao_id, motivo, usuario_id, usuario_email, antes, depois) VALUES ($1::int, '${ENT}', $2::bigint, $3, $4, $5, $6::jsonb, $7::jsonb)`,
        [ibge, id, motivo, String(req.usuario.id), req.usuario.email, antes == null ? null : JSON.stringify(antes), JSON.stringify(depois)]);
      if (tec && campos.some(c => c.ativo && c.sensivel && (antes || {})[c.chave] !== depois[c.chave])) await anotar(q, ibge, req.usuario, 'alterou campos sensíveis do BIC', NOME + ' ' + id);
      return depois;
    });
    const visto = tec ? r : P.semSensiveis(campos.filter(c => c.ativo), r).valores;
    res.json({ ok: true, valores: visto });
  } catch (e) { falha(res, e); }
});
}

/* ── pessoas e vínculo com o lote (dados pessoais: só técnico responsável) ── */
const COLS_PESSOA = `p.id, p.tipo, p.nome, p.cpf_cnpj, p.email, p.telefone, p.endereco, p.observacao`;
const comDoc = p => Object.assign(p, { cpf_cnpj_formatado: P.formatarDoc(p.cpf_cnpj) });

/** o que recebe pessoas: o lote e a edificação; nesta, também cada unidade (apartamento, sala…) */
const ALVOS = [{ tabela: 'cad_lote_pessoas', col: 'lote_id', nome: 'lote', o: 'o', do: 'do lote', ao: 'ao lote', existe: loteExiste },
               { tabela: 'cad_edificacao_pessoas', col: 'edificacao_id', nome: 'edificação', o: 'a', do: 'da edificação', ao: 'à edificação', existe: edificacaoExiste, unidade: true }];
ALVOS.forEach(A => {
  const rotaP = A.unidade ? '/:ibge/edificacao/:id/pessoas' : '/:ibge/lote/:id/pessoas';
  router.get(rotaP, exigirLogin, async (req, res) => {
    const ibge = ibgeDe(req, res); if (ibge == null) return;
    const id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: A.nome + ' inválid' + A.o });
    try {
      const tec = await vePessoais(req.usuario, ibge);
      if (!tec) {
        const n = await db.query(`SELECT count(*)::int AS n FROM ${A.tabela} WHERE cod_ibge = $1::int AND ${A.col} = $2::bigint AND encerrado_em IS NULL`, [ibge, id]);
        return res.set('Cache-Control', 'no-store').json({ habilitado: true, restrito: true, quantidade: n.rows[0].n, admin: !!req.usuario.admin });
      }
      const r = await db.query(
        `SELECT v.id AS vinculo_id, v.papel, v.percentual::float8 AS percentual, v.observacao AS vinculo_observacao, ${A.unidade ? 'v.unidade_id, (SELECT u.identificacao FROM cad_unidades u WHERE u.id = v.unidade_id) AS unidade, ' : ''}${COLS_PESSOA}
           FROM ${A.tabela} v JOIN cad_pessoas p ON p.id = v.pessoa_id
          WHERE v.cod_ibge = $1::int AND v.${A.col} = $2::bigint AND v.encerrado_em IS NULL ORDER BY (v.papel = 'proprietario') DESC, v.id`, [ibge, id]);
      if (r.rows.length) await anotar(null, ibge, req.usuario, 'consultou as pessoas ' + A.do, A.nome + ' ' + id);
      res.set('Cache-Control', 'no-store').json({ habilitado: true, restrito: false, itens: r.rows.map(comDoc) });
    } catch (e) { falha(res, e); }
  });
  router.post(rotaP, exigirTecnico, async (req, res) => {
    const ibge = req.ibge, id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: A.nome + ' inválid' + A.o });
    try {
      const b = req.body || {}, papel = String(b.papel || 'proprietario');
      if (!PAPEIS.includes(papel)) throw erroHttp(400, 'papel inválido');
      let perc = null;
      if (b.percentual != null && b.percentual !== '') { perc = Number(String(b.percentual).replace(',', '.')); if (!Number.isFinite(perc) || perc <= 0 || perc > 100) throw erroHttp(400, 'o percentual vai de 0,001 a 100'); }
      const un = A.unidade ? [null] : [], daUnidade = n => (A.unidade ? ` AND unidade_id IS NOT DISTINCT FROM $${n}::bigint` : '');          // na edificação, cada unidade tem os seus proprietários
      const obs = String(b.observacao || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
      const nova = b.pessoa_id == null ? P.conferirPessoa(b.pessoa) : null, pidPedido = b.pessoa_id == null ? null : idDe(b.pessoa_id);
      if (b.pessoa_id != null && pidPedido == null) throw erroHttp(400, 'pessoa inválida');
      if (!(await A.existe(ibge, id))) throw erroHttp(404, A.o + ' ' + A.nome + ' não existe neste município');
      if (A.unidade && b.unidade_id != null && b.unidade_id !== '') {
        const u = idDe(b.unidade_id); if (u == null || !(await db.query(`SELECT 1 FROM cad_unidades WHERE id = $1::bigint AND cod_ibge = $2::int AND edificacao_id = $3::bigint AND excluido_em IS NULL`, [u, ibge, id])).rows.length) throw erroHttp(404, 'a unidade não existe nesta edificação');
        un[0] = u;
      }
      const r = await transacao(async q => {
        let pid = pidPedido;
        if (nova) {
          const ins = await q(`INSERT INTO cad_pessoas (cod_ibge, tipo, nome, cpf_cnpj, email, telefone, endereco, observacao, criado_por_email, atualizado_por_email)
                               VALUES ($1::int, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`, [ibge, nova.tipo, nova.nome, nova.cpf_cnpj, nova.email, nova.telefone, nova.endereco, nova.observacao, req.usuario.email]);
          pid = Number(ins.rows[0].id);
          await anotar(q, ibge, req.usuario, 'incluiu pessoa', 'pessoa ' + pid);
        } else {
          const ex = await q(`SELECT 1 FROM cad_pessoas WHERE id = $1::bigint AND cod_ibge = $2::int AND excluido_em IS NULL`, [pid, ibge]);
          if (!ex.rows.length) throw erroHttp(404, 'pessoa não encontrada neste município');
        }
        const ja = await q(`SELECT 1 FROM ${A.tabela} WHERE cod_ibge = $1::int AND ${A.col} = $2::bigint AND pessoa_id = $3::bigint AND papel = $4 AND encerrado_em IS NULL${daUnidade(5)}`, [ibge, id, pid, papel, ...un]);
        if (ja.rows.length) throw erroHttp(409, 'essa pessoa já está ligada a est' + (A.o === 'o' ? 'e ' : 'a ') + (un[0] ? 'unidade' : A.nome) + ' com esse papel');
        if (perc != null) {
          const soma = await q(`SELECT coalesce(sum(percentual), 0)::float8 AS s FROM ${A.tabela} WHERE cod_ibge = $1::int AND ${A.col} = $2::bigint AND encerrado_em IS NULL AND papel IN ('proprietario', 'coproprietario')${daUnidade(3)}`, [ibge, id, ...un]);
          if (['proprietario', 'coproprietario'].includes(papel) && soma.rows[0].s + perc > 100.0005) throw erroHttp(409, 'a soma dos percentuais dos proprietários passaria de 100% (já há ' + String(soma.rows[0].s).replace('.', ',') + '%)');
        }
        const v = await q(`INSERT INTO ${A.tabela} (cod_ibge, ${A.col}, pessoa_id, papel, percentual, observacao, criado_por_email${A.unidade ? ', unidade_id' : ''}) VALUES ($1::int, $2::bigint, $3::bigint, $4, $5::numeric, $6, $7${A.unidade ? ', $8::bigint' : ''}) RETURNING id`,
          [ibge, id, pid, papel, perc, obs, req.usuario.email, ...un]);
        await anotar(q, ibge, req.usuario, 'ligou pessoa ' + A.ao, A.nome + ' ' + id + ', pessoa ' + pid);
        return { vinculo_id: Number(v.rows[0].id), pessoa_id: pid };
      });
      res.status(201).json(Object.assign({ ok: true }, r));
    } catch (e) { falha(res, e); }
  });
  router.delete(rotaP + '/:vid', exigirTecnico, async (req, res) => {
    const ibge = req.ibge, id = idDe(req.params.id), vid = idDe(req.params.vid);
    if (id == null || vid == null) return res.status(400).json({ erro: 'vínculo inválido' });
    try {
      const r = await db.query(`UPDATE ${A.tabela} SET encerrado_em = now(), encerrado_por_email = $4 WHERE id = $1::bigint AND cod_ibge = $2::int AND ${A.col} = $3::bigint AND encerrado_em IS NULL RETURNING pessoa_id`, [vid, ibge, id, req.usuario.email]);
      if (!r.rows.length) return res.status(404).json({ erro: 'vínculo não encontrado' });
      await anotar(null, ibge, req.usuario, 'retirou pessoa ' + A.do, A.nome + ' ' + id + ', pessoa ' + r.rows[0].pessoa_id);
      res.json({ ok: true });
    } catch (e) { falha(res, e); }
  });
});

router.get('/:ibge/pessoas', exigirTecnico, async (req, res) => {
  const ibge = req.ibge, q = String(req.query.q || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (q.length < 3) return res.status(400).json({ erro: 'digite pelo menos 3 caracteres do nome ou do CPF/CNPJ' });
  try {
    const doc = P.soDoc(q), porDoc = /\d/.test(q) && doc.length >= 3 ? doc + '%' : null, like = '%' + q.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%';
    const r = await db.query(
      `SELECT ${COLS_PESSOA}, (SELECT count(*)::int FROM cad_lote_pessoas v WHERE v.pessoa_id = p.id AND v.encerrado_em IS NULL) AS lotes
         FROM cad_pessoas p WHERE p.cod_ibge = $1::int AND p.excluido_em IS NULL AND (lower(p.nome) LIKE $2 OR ($3::text IS NOT NULL AND p.cpf_cnpj LIKE $3::text))
        ORDER BY lower(p.nome) LIMIT 20`, [ibge, like, porDoc]);
    await anotar(null, ibge, req.usuario, 'buscou pessoas', r.rows.length + ' resultado(s)');
    res.set('Cache-Control', 'no-store').json({ itens: r.rows.map(comDoc) });
  } catch (e) { falha(res, e); }
});
router.put('/:ibge/pessoas/:pid', exigirTecnico, async (req, res) => {
  const ibge = req.ibge, pid = idDe(req.params.pid); if (pid == null) return res.status(400).json({ erro: 'pessoa inválida' });
  try {
    const p = P.conferirPessoa(req.body);
    const r = await db.query(`UPDATE cad_pessoas SET tipo = $3, nome = $4, cpf_cnpj = $5, email = $6, telefone = $7, endereco = $8, observacao = $9, atualizado_por_email = $10, atualizado_em = now()
                               WHERE id = $1::bigint AND cod_ibge = $2::int AND excluido_em IS NULL RETURNING id`, [pid, ibge, p.tipo, p.nome, p.cpf_cnpj, p.email, p.telefone, p.endereco, p.observacao, req.usuario.email]);
    if (!r.rows.length) return res.status(404).json({ erro: 'pessoa não encontrada neste município' });
    await anotar(null, ibge, req.usuario, 'alterou pessoa', 'pessoa ' + pid);
    res.json({ ok: true });
  } catch (e) { falha(res, e); }
});
router.delete('/:ibge/pessoas/:pid', exigirTecnico, async (req, res) => {
  const ibge = req.ibge, pid = idDe(req.params.pid); if (pid == null) return res.status(400).json({ erro: 'pessoa inválida' });
  try {
    const v = await db.query(`SELECT count(*)::int AS n FROM cad_lote_pessoas WHERE pessoa_id = $1::bigint AND cod_ibge = $2::int AND encerrado_em IS NULL`, [pid, ibge]);
    if (v.rows[0].n > 0) return res.status(409).json({ erro: 'a pessoa ainda está ligada a ' + v.rows[0].n + (v.rows[0].n === 1 ? ' lote' : ' lotes') + ': retire os vínculos antes' });
    // outros módulos usam as mesmas pessoas; cada tabela só existe depois da migração do módulo
    for (const [tabela, ativo, um, varios] of [['cad_edificacao_pessoas', 'encerrado_em IS NULL', 'a pessoa ainda está ligada a 1 edificação ou unidade', 'a pessoa ainda está ligada a # edificações ou unidades'], ['rur_imovel_pessoas', 'encerrado_em IS NULL', 'a pessoa ainda está ligada a 1 imóvel rural', 'a pessoa ainda está ligada a # imóveis rurais'],
      ['cem_titulares', 'encerrado_em IS NULL', 'a pessoa ainda é titular de 1 jazigo', 'a pessoa ainda é titular de # jazigos'], ['hab_familias', 'excluido_em IS NULL', 'a pessoa é responsável por 1 família da habitação', 'a pessoa é responsável por # famílias da habitação']]) {
      if (!(await db.query(`SELECT to_regclass('public.${tabela}') IS NOT NULL AS t`)).rows[0].t) continue;
      const n = (await db.query(`SELECT count(*)::int AS n FROM ${tabela} WHERE pessoa_id = $1::bigint AND cod_ibge = $2::int AND ${ativo}`, [pid, ibge])).rows[0].n;
      if (n > 0) return res.status(409).json({ erro: (n === 1 ? um : varios.replace('#', n)) + ': retire os vínculos antes' });
    }
    const r = await db.query(`UPDATE cad_pessoas SET excluido_em = now(), excluido_por_email = $3 WHERE id = $1::bigint AND cod_ibge = $2::int AND excluido_em IS NULL RETURNING id`, [pid, ibge, req.usuario.email]);
    if (!r.rows.length) return res.status(404).json({ erro: 'pessoa não encontrada neste município' });
    await anotar(null, ibge, req.usuario, 'excluiu pessoa', 'pessoa ' + pid);
    res.json({ ok: true });
  } catch (e) { falha(res, e); }
});

module.exports = router;
module.exports.ehTecnico = ehTecnico;
module.exports.vePessoais = vePessoais;
// usados pelo cadastro rural (routes/rural.js): proprietários dos imóveis rurais com as mesmas pessoas e as mesmas regras
module.exports.exigirTecnico = exigirTecnico;
module.exports.anotar = anotar;
module.exports.PAPEIS = PAPEIS;
module.exports.COLS_PESSOA = COLS_PESSOA;
module.exports.comDoc = comDoc;
module.exports.falha = falha;             // usados pela carga em massa (server/routes/cargaBoletim.js)
module.exports.transacao = transacao;
module.exports.camposDe = camposDe;

/**
 * SGA — carga em massa do boletim cadastral (BIC) e das pessoas por planilha: regras sem banco (server/cargaBoletim.js)
 *
 * Cada linha do arquivo traz a chave do lote (inscrição, código ou id), valores de campos do boletim e pessoas a ligar ao lote.
 * - Só o que vem preenchido é gravado: valor vazio não apaga o que já está no boletim.
 * - Os valores passam pelas mesmas regras do boletim digitado (server/cadastroPessoas.js); aqui só se aceitam as grafias de planilha
 *   (1.234,5 ou 1234.5; 31/12/2020; S, N, 1, 0; opção de lista sem acento ou em outra caixa).
 * - Um valor que não serve (número com letra, opção fora da lista) fica de fora e aparece nos avisos; os demais campos da linha entram.
 * - Pessoa: o tipo sai do documento (14 caracteres = jurídica); documento que não confere recusa a pessoa, a não ser que o pedido
 *   diga para incluí-la sem documento, e aí o que veio fica na observação.
 * Rotas: server/routes/cargaBoletim.js. Dado pessoal: só administrador e técnico responsável, com registro de acesso.
 */
const P = require('./cadastroPessoas');

const MAX_CONFERIR = 500, MAX_GRAVAR = 500, MAX_PESSOAS_LINHA = 10;      // por chamada: uma linha com 200 campos passa de 5 kB
const CHAVES = ['inscricao', 'cod_lote', 'id'];
const PAPEIS = ['proprietario', 'coproprietario', 'possuidor', 'usufrutuario', 'responsavel'];
const erro = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const eObjeto = o => !!o && typeof o === 'object' && !Array.isArray(o);
const semAcento = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const vazio = v => v == null || (typeof v === 'string' && v.trim() === '');

/** Confere a forma do corpo de conferir e de gravar. Devolve o pedido limpo ou lança Error (400). */
function conferirPedido(b, max) {
  b = b || {};
  if (!CHAVES.includes(b.chave_banco)) throw erro('escolha a chave do lote: ' + CHAVES.join(', '));
  if (!Array.isArray(b.linhas) || !b.linhas.length || b.linhas.length > max) throw erro('envie de 1 a ' + max + ' linhas por chamada');
  const m = b.mascara || {};
  const linhas = b.linhas.map((l, i) => {
    if (!eObjeto(l) || (l.bic != null && !eObjeto(l.bic)) || (l.pessoas != null && !Array.isArray(l.pessoas))) throw erro('linha ' + (i + 1) + ' inválida');
    const pessoas = l.pessoas || [];
    if (pessoas.length > MAX_PESSOAS_LINHA) throw erro('linha ' + (i + 1) + ': até ' + MAX_PESSOAS_LINHA + ' pessoas por linha');
    const n = Number.isInteger(l.n) && l.n > 0 && l.n < 1e9 ? l.n : i + 1;
    return { n, chave: l.chave == null ? null : String(l.chave).slice(0, 120), bic: l.bic || {}, pessoas };
  });
  return { chave_banco: b.chave_banco, mascara: { alnum: !!m.alnum, zeros: !!m.zeros, caixa: !!m.caixa }, sem_documento: b.sem_documento === true, linhas };
}

/** número de planilha: com vírgula é pt-BR (1.234,5); sem vírgula, o ponto é decimal (1234.5) */
function numeroDe(v) {
  if (typeof v === 'number') return v;
  const s = String(v).trim().replace(/\s/g, '');
  if (!/^-?[\d.]*,?\d*$/.test(s) || !/\d/.test(s)) return NaN;
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
}
const SIM = new Set(['sim', 's', '1', 'true', 'x']), NAO = new Set(['nao', 'n', '0', 'false']);

/**
 * Valida os valores do boletim de uma linha contra os campos ativos. Devolve { chave: valor } só com o que veio preenchido
 * ou lança Error (400) no primeiro valor que não serve.
 */
function validarBic(campos, bic) {
  const porChave = new Map(campos.filter(c => c.ativo !== false).map(c => [c.chave, c])), out = {};
  for (const k of Object.keys(bic || {})) {
    const c = porChave.get(k); if (!c) throw erro('campo desconhecido no boletim: ' + String(k).slice(0, 40));
    let v = bic[k]; if (vazio(v)) continue;
    if (c.tipo === 'numero') { v = numeroDe(v); if (!Number.isFinite(v)) throw erro('“' + c.rotulo + '”: informe um número'); }
    else if (c.tipo === 'simnao') { const s = semAcento(v); v = v === true || SIM.has(s) ? true : (v === false || NAO.has(s) ? false : v); }
    else if (c.tipo === 'lista') { const s = semAcento(v), o = (c.opcoes || []).find(x => semAcento(x) === s); if (o != null) v = o; }
    else if (c.tipo === 'data') { const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v).trim()); if (d) v = d[3] + '-' + d[2] + '-' + d[1]; }
    const r = P.conferirValores([Object.assign({}, c, { obrigatorio: false, ativo: true })], { [k]: v }, {}, true);
    if (Object.prototype.hasOwnProperty.call(r, k)) out[k] = r[k];
  }
  return out;
}

/** Confere uma pessoa da linha. Devolve { pessoa, papel, percentual, aviso } ou lança Error (400). */
function prepararPessoa(p, opcoes) {
  p = eObjeto(p) ? p : {};
  const doc = P.soDoc(p.cpf_cnpj), t = String(p.tipo || '').toUpperCase();
  const tipo = t === 'F' || t === 'J' ? t : (doc.length === 14 ? 'J' : 'F');
  const papel = vazio(p.papel) ? 'proprietario' : semAcento(p.papel);
  if (!PAPEIS.includes(papel)) throw erro('papel inválido (' + PAPEIS.join(', ') + ')');
  let percentual = null;
  if (!vazio(p.percentual)) { percentual = numeroDe(p.percentual); if (!Number.isFinite(percentual) || percentual <= 0 || percentual > 100) throw erro('o percentual vai de 0,001 a 100'); }
  const base = { tipo, nome: p.nome, cpf_cnpj: doc || null, email: p.email, telefone: p.telefone, endereco: p.endereco, observacao: p.observacao };
  try { return { pessoa: P.conferirPessoa(base), papel, percentual, aviso: null }; }
  catch (e) {
    if (!(opcoes && opcoes.sem_documento) || !doc || !/^(CPF|CNPJ) inválido/.test(e.message)) throw e;
    const obs = ('Documento informado na carga, que não confere: ' + doc + '.' + (vazio(p.observacao) ? '' : ' ' + String(p.observacao))).slice(0, 500);
    return { pessoa: P.conferirPessoa(Object.assign({}, base, { cpf_cnpj: null, observacao: obs })), papel, percentual, aviso: 'documento não confere: incluída sem documento' };
  }
}

/** Prepara uma linha: o boletim validado (ou null), as pessoas aceitas e a lista do que foi recusado, com o motivo. */
function prepararLinha(campos, linha, opcoes) {
  const problemas = [], prob = (parte, motivo) => problemas.push({ n: linha.n, chave: linha.chave, parte, motivo });
  if (vazio(linha.chave)) { prob('linha', 'linha sem a chave do lote'); return { n: linha.n, chave: null, bic: null, pessoas: [], problemas }; }
  const v = {};                                              // campo a campo: o valor que não serve fica de fora e é dito; os demais entram
  for (const k of Object.keys(linha.bic || {})) { try { Object.assign(v, validarBic(campos, { [k]: linha.bic[k] })); } catch (e) { prob('boletim', e.message); } }
  const bic = Object.keys(v).length ? v : null;
  const pessoas = [], vistas = new Set();
  (linha.pessoas || []).forEach((p, i) => {
    if (eObjeto(p) && vazio(p.nome) && vazio(p.cpf_cnpj)) return;                 // colunas de pessoa vazias nesta linha
    try {
      const r = prepararPessoa(p, opcoes), id = (r.pessoa.cpf_cnpj || 'n:' + semAcento(r.pessoa.nome)) + '|' + r.papel;
      if (vistas.has(id)) return prob('pessoa ' + (i + 1), 'pessoa repetida na linha com o mesmo papel');
      vistas.add(id); pessoas.push(r); if (r.aviso) prob('pessoa ' + (i + 1), r.aviso);
    } catch (e) { prob('pessoa ' + (i + 1), e.message); }
  });
  if (!bic && !pessoas.length && !problemas.length) prob('linha', 'linha sem valor do boletim e sem pessoa');
  return { n: linha.n, chave: linha.chave, bic, pessoas, problemas };
}

const juntar = (atuais, novos) => Object.assign({}, atuais || {}, novos || {});
const canon = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k]]));
const igual = (a, b) => canon(a) === canon(b);

/** Dos campos pedidos, os que ainda não existem no boletim (pela chave), com a ordem a seguir dos existentes. Nada do que existe muda. */
function camposNovos(existentes, pedido) {
  if (!Array.isArray(pedido) || !pedido.length) throw erro('envie a lista de campos');
  const tem = new Set(existentes.map(c => c.chave)), ja = [], faltam = [];
  for (const c of pedido) {
    const chave = c && (c.chave ? String(c.chave) : P.chaveDe(c.rotulo));
    if (chave && tem.has(chave)) ja.push(chave); else faltam.push(c);
  }
  if (existentes.length + faltam.length > P.MAX_CAMPOS) throw erro('o boletim aceita até ' + P.MAX_CAMPOS + ' campos por entidade (já há ' + existentes.length + ' e viriam mais ' + faltam.length + ')');
  const novos = faltam.length ? P.conferirCampos(faltam).map((c, i) => Object.assign(c, { ordem: existentes.length + i + 1 })) : [];
  return { novos, ja_existiam: ja };
}

module.exports = { MAX_CONFERIR, MAX_GRAVAR, MAX_PESSOAS_LINHA, CHAVES, PAPEIS, conferirPedido, numeroDe, validarBic, prepararPessoa, prepararLinha, juntar, igual, canon, camposNovos, semAcento };

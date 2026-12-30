/**
 * SGA — Pesquisa configurável (F072: Luiziana nº 162 a 165; Treze de Maio nº 152 a 155): regras · rotas em routes/pesquisas.js
 *
 * O administrador escolhe a camada base (do cadastro ou das camadas vetoriais do município) e liga cada campo de busca a um campo real dela.
 */
const MAX_PESQUISAS = 30, MAX_CAMPOS = 10, MAX_COLUNAS = 12, MAX_RESULTADOS = 200;
const MODOS = { contem: 'contém', comeca: 'começa com', igual: 'igual a', faixa: 'de … até (número)' };

const erroHttp = (status, msg) => Object.assign(new Error(msg), { status });
const texto = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const limpo = (v, max) => texto(v).normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** a configuração: { nome, camada, campos, colunas }; reais: os campos que a camada tem (chaves) */
function conferir(b, reais) {
  const nome = limpo((b || {}).nome, 200); if (nome.length < 2 || nome.length > 80) throw erroHttp(400, 'dê à pesquisa um nome de 2 a 80 caracteres');
  const lista = (v, max, oque) => { if (!Array.isArray(v) || !v.length) throw erroHttp(400, 'escolha pelo menos um campo ' + oque); if (v.length > max) throw erroHttp(400, 'até ' + max + ' campos ' + oque); return v; };
  const um = c => {
    const campo = texto((c || {}).campo); if (!reais.includes(campo)) throw erroHttp(400, 'a camada não tem o campo “' + limpo(campo, 60) + '”');
    return { rotulo: limpo(c.rotulo, 60) || campo.replace(/^(atributos|bic)\./, ''), campo };
  };
  const campos = lista(b.campos, MAX_CAMPOS, 'de busca').map(c => { const o = um(c); if (!Object.hasOwn(MODOS, c.modo)) throw erroHttp(400, 'modo de busca inválido em “' + o.rotulo + '”'); return Object.assign(o, { modo: c.modo }); });
  return { nome, camada: b.camada, campos, colunas: lista(b.colunas, MAX_COLUNAS, 'no resultado').map(um) };
}

const SEM_ACENTO = "translate(lower(%s), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')";
const norma = x => SEM_ACENTO.replace('%s', x);
/** número digitado: vírgula decimal, ponto de milhar (1.234.567) ou ponto decimal (1.5); vazio = null; o resto, 400 */
const numero = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = texto(v).trim(); if (!s) return null;
  const n = Number(s.includes(',') || /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s);
  if (!Number.isFinite(n)) throw erroHttp(400, 'número inválido: ' + limpo(s, 30)); return n;
};
/** o valor de um texto como número (ponto ou vírgula decimal), em SQL; nulo quando não é número */
const NUMERO = e => `(CASE WHEN ${e} ~ '^\\s*-?[0-9]+([.,][0-9]+)?\\s*$' THEN replace(${e}, ',', '.')::numeric END)`;
/**
 * as condições da busca. campos: os da configuração; valores: um por campo, na ordem (texto, ou { de, ate } na faixa), e o vazio não filtra;
 * expr(campo): a expressão SQL do campo real, em texto; param(v): guarda o valor e devolve $n
 */
function condicoes(campos, valores, expr, param) {
  if (!Array.isArray(valores) || valores.length !== campos.length) throw erroHttp(400, 'a pesquisa mudou; feche e abra de novo');
  const cs = [];
  campos.forEach((c, i) => {
    const v = valores[i];          // o campo só vai para o SQL quando tem valor: parâmetro sem uso é erro no PostgreSQL
    if (c.modo === 'faixa') {
      const de = numero((v || {}).de), ate = numero((v || {}).ate); if (de == null && ate == null) return;
      const e = expr(c.campo), n = NUMERO(e);
      if (de != null && ate != null && de > ate) throw erroHttp(400, 'em “' + c.rotulo + '”, o valor inicial é maior que o final');
      if (de != null) cs.push(`${n} >= ${param(de)}::numeric`); if (ate != null) cs.push(`${n} <= ${param(ate)}::numeric`);
      return;
    }
    const t = limpo(v, 120); if (!t) return;
    const e = expr(c.campo), p = c.modo === 'igual' ? t : t.replace(/[\\%_]/g, '\\$&') + '%';
    cs.push(c.modo === 'igual' ? `${norma(`btrim(${e})`)} = ${norma(param(p) + '::text')}` : `${norma(e)} LIKE ${norma(param((c.modo === 'contem' ? '%' : '') + p) + '::text')}`);
  });
  if (!cs.length) throw erroHttp(400, 'preencha pelo menos um campo');
  return cs;
}

module.exports = { MAX_PESQUISAS, MAX_CAMPOS, MAX_COLUNAS, MAX_RESULTADOS, MODOS, erroHttp, texto, limpo, norma, numero, NUMERO, conferir, condicoes };

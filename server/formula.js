/**
 * SGA — avaliador de fórmulas (server/formula.js), usado na homogeneização da Planta de Valores.
 *
 * Avaliador próprio, sem eval, sem Function e sem acesso a nada além dos valores passados. Aceita só:
 *   números (decimal com vírgula ou ponto: 0,25 ou 0.25), nomes (letras, números e _; sem acento e sem diferença de
 *   maiúsculas: "Idade aparente" e idade_aparente são o mesmo nome), + − × ÷ ^ (também * / e o sinal −),
 *   parênteses e as funções min(a; b; …) e max(a; b; …), com os argumentos separados por ponto e vírgula.
 * Dentro de min e max o decimal é com ponto (min(1.5; x)), porque "1,5" ali seria ambíguo.
 * Precedência: ^ (à direita: 2^3^2 = 2^9) > sinal (−2^2 = −4) > × ÷ > + −.
 * Erros: FormulaErro com codigo 'sintaxe' (e posicao, 1 = primeiro caractere), 'nome' (nome sem valor), 'divisao'
 * (divisão por zero) ou 'invalido' (resultado que não é número, como raiz par de negativo).
 */
const MAX_TEXTO = 1000, MAX_TOKENS = 400, MAX_PROF = 40, FUNCOES = ['min', 'max'];

class FormulaErro extends Error {
  constructor(codigo, message, extra) { super(message); this.codigo = codigo; Object.assign(this, extra || {}); }
}

/** nome normalizado: minúsculas, sem acento, espaços e sinais viram _ */
function nomeDe(s) {
  const t = String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return /^[0-9]/.test(t) ? '_' + t : t;
}

function tokens(txt) {
  const s = String(txt == null ? '' : txt);
  if (!s.trim()) throw new FormulaErro('sintaxe', 'fórmula vazia', { posicao: 1 });
  if (s.length > MAX_TEXTO) throw new FormulaErro('sintaxe', 'fórmula longa demais (até ' + MAX_TEXTO + ' caracteres)', { posicao: MAX_TEXTO + 1 });
  const out = []; let i = 0;
  const OPS = { '+': '+', '-': '-', '\u2212': '-', '*': '*', '\u00d7': '*', '\u00b7': '*', '/': '/', '\u00f7': '/', '^': '^', '(': '(', ')': ')', ';': ';' };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    let m = /^\d+(?:[.,]\d+)?/.exec(s.slice(i));
    if (m) { out.push({ k: 'n', v: Number(m[0].replace(',', '.')), p: i + 1, virgula: m[0].includes(',') }); i += m[0].length; continue; }
    m = /^[A-Za-z_\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff][A-Za-z0-9_\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff]*/.exec(s.slice(i));   // letras com acento, sem × (d7) e ÷ (f7)
    if (m) { out.push({ k: 'id', v: nomeDe(m[0]), p: i + 1 }); i += m[0].length; continue; }
    if (OPS[c]) { out.push({ k: OPS[c], p: i + 1 }); i++; continue; }
    if (c === ',') throw new FormulaErro('sintaxe', 'vírgula fora de número na posição ' + (i + 1) + ': use ponto e vírgula para separar os argumentos de min e max', { posicao: i + 1 });
    throw new FormulaErro('sintaxe', 'caractere não permitido "' + c + '" na posição ' + (i + 1), { posicao: i + 1 });
  }
  if (out.length > MAX_TOKENS) throw new FormulaErro('sintaxe', 'fórmula longa demais (até ' + MAX_TOKENS + ' termos)', { posicao: out[MAX_TOKENS].p });
  return out;
}

/** compila o texto em árvore; devolve { arvore, nomes: [nomes usados, sem repetir] } */
function compilar(txt) {
  const tk = tokens(txt); let i = 0, prof = 0, emFuncao = 0; const nomes = new Set();
  const fim = String(txt).length + 1;
  const ver = () => tk[i], pos = () => (tk[i] ? tk[i].p : fim);
  const espera = (k, msg) => { if (!tk[i] || tk[i].k !== k) throw new FormulaErro('sintaxe', msg + ' na posição ' + pos(), { posicao: pos() }); i++; };
  const entra = () => { if (++prof > MAX_PROF) throw new FormulaErro('sintaxe', 'parênteses ou sinais aninhados demais', { posicao: pos() }); };
  function expr() {
    entra(); let a = termo();
    while (ver() && (ver().k === '+' || ver().k === '-')) { const op = tk[i++].k; a = { t: 'b', op, a, b: termo() }; }
    prof--; return a;
  }
  function termo() {
    let a = unario();
    while (ver() && (ver().k === '*' || ver().k === '/')) { const op = tk[i++].k; a = { t: 'b', op, a, b: unario() }; }
    return a;
  }
  function unario() {
    if (ver() && (ver().k === '-' || ver().k === '+')) { const op = tk[i++].k; entra(); const a = unario(); prof--; return op === '-' ? { t: 'u', a } : a; }
    return potencia();
  }
  function potencia() {
    const a = primario();
    if (ver() && ver().k === '^') { i++; entra(); const b = unario(); prof--; return { t: 'b', op: '^', a, b }; }
    return a;
  }
  function primario() {
    const t = ver();
    if (!t) throw new FormulaErro('sintaxe', 'a fórmula termina sem completar a conta', { posicao: fim });
    if (t.k === 'n') {
      // dentro de min e max, "1,5" seria ambíguo (1,5 ou os argumentos 1 e 5): ali o decimal é com ponto
      if (t.virgula && emFuncao) throw new FormulaErro('sintaxe', 'dentro de min e max escreva o decimal com ponto (1.5) e separe os argumentos com ponto e vírgula (posição ' + t.p + ')', { posicao: t.p });
      i++; return { t: 'n', v: t.v };
    }
    if (t.k === 'id') {
      i++;
      if (ver() && ver().k === '(') {
        if (!FUNCOES.includes(t.v)) throw new FormulaErro('sintaxe', 'função "' + t.v + '" não permitida na posição ' + t.p + ' (só min e max)', { posicao: t.p });
        i++; emFuncao++; const args = [expr()];
        while (ver() && ver().k === ';') { i++; args.push(expr()); }
        espera(')', 'falta fechar o parêntese de ' + t.v); emFuncao--;
        return { t: 'f', nome: t.v, args };
      }
      nomes.add(t.v); return { t: 'v', nome: t.v };
    }
    if (t.k === '(') { i++; const a = expr(); espera(')', 'falta fechar o parêntese'); return a; }
    if (t.k === ';') throw new FormulaErro('sintaxe', 'ponto e vírgula fora de min ou max na posição ' + t.p, { posicao: t.p });
    throw new FormulaErro('sintaxe', 'sinal "' + t.k + '" fora do lugar na posição ' + t.p, { posicao: t.p });
  }
  const arvore = expr();
  if (i < tk.length) {
    const t = tk[i];
    throw new FormulaErro('sintaxe', (t.k === ')' ? 'parêntese fechado sem ter sido aberto' : t.k === ';' ? 'ponto e vírgula fora de min ou max' : 'falta um sinal de conta antes do termo') + ' na posição ' + t.p, { posicao: t.p });
  }
  return { arvore, nomes: [...nomes] };
}

/** avalia a árvore; valor(nome) devolve o número do nome (ou lança FormulaErro 'nome') */
function avaliar(no, valor) {
  const num = x => { if (typeof x !== 'number' || !isFinite(x)) throw new FormulaErro('invalido', 'a conta não dá um número válido'); return x; };
  function ev(n) {
    switch (n.t) {
      case 'n': return n.v;
      case 'v': {
        const v = valor(n.nome);
        if (typeof v !== 'number' || !isFinite(v)) throw new FormulaErro('nome', 'sem valor numérico para "' + n.nome + '"', { nome: n.nome });
        return v;
      }
      case 'u': return -ev(n.a);
      case 'f': { const vs = n.args.map(ev); return n.nome === 'min' ? Math.min(...vs) : Math.max(...vs); }
      case 'b': {
        const a = ev(n.a), b = ev(n.b);
        if (n.op === '+') return num(a + b);
        if (n.op === '-') return num(a - b);
        if (n.op === '*') return num(a * b);
        if (n.op === '/') { if (b === 0) throw new FormulaErro('divisao', 'divisão por zero'); return num(a / b); }
        return num(Math.pow(a, b));
      }
    }
    throw new FormulaErro('invalido', 'fórmula inválida');
  }
  return num(ev(no));
}

module.exports = { compilar, avaliar, nomeDe, FormulaErro, MAX_TEXTO };

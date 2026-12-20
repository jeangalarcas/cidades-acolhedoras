/**
 * SGA — homogeneização das amostras da Planta de Valores (server/homogeneizacao.js). Funções puras; sem banco.
 *
 * A fórmula (server/formula.js) é escrita pelo administrador e dá o valor unitário homogeneizado de cada amostra.
 * Nomes que ela pode usar:
 *   vu     valor unitário da amostra (R$/m²)        valor   valor total (R$)        area   área da amostra (m²)
 *   <c>    característica numérica da amostra (ex.: testada, idade_aparente — o nome sem acento, com _ no lugar de espaço)
 *   p_<c>  a mesma característica no lote paradigma
 *   f_<t>  número da tabela de fatores <t> para a categoria que a amostra tem na característica <t> (ex.: topografia: aclive)
 *   pf_<t> número da tabela <t> para a categoria do lote paradigma
 * Exemplo: vu × (pf_topografia ÷ f_topografia) × (p_testada ÷ testada)^0,25
 * Nada é suposto: falta de característica, de categoria na tabela ou de valor no paradigma é informada e a amostra fica
 * de fora do cálculo (com o motivo).
 */
const F = require('./formula');

const RESERVADOS = ['vu', 'valor', 'area'];
const MAX_TABELAS = 30, MAX_CATEGORIAS = 100, MAX_PARADIGMA = 40;
const erro400 = m => Object.assign(new Error(m), { status: 400 });

/** número escrito como "12", "12,5", "1.234,5" ou número; null se não for número */
function numeroDe(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'));
  return null;
}

/** tabelas de fatores: { tabela: { categoria: número > 0 } }; nomes guardados como digitados, comparados sem acento */
function conferirFatores(o) {
  if (o == null) return {};
  if (typeof o !== 'object' || Array.isArray(o)) throw erro400('tabelas de fatores em formato inválido');
  const ks = Object.keys(o); if (ks.length > MAX_TABELAS) throw erro400('no máximo ' + MAX_TABELAS + ' tabelas de fatores');
  const r = {}, vistos = new Set();
  for (const k of ks) {
    const t = String(k).trim().slice(0, 60), n = F.nomeDe(t);
    if (!n) throw erro400('tabela de fatores sem nome');
    if (vistos.has(n)) throw erro400('tabela de fatores repetida: ' + t); vistos.add(n);
    const c = o[k]; if (c == null || typeof c !== 'object' || Array.isArray(c)) throw erro400('tabela "' + t + '" em formato inválido');
    const cs = Object.keys(c); if (!cs.length) throw erro400('tabela "' + t + '" sem categorias');
    if (cs.length > MAX_CATEGORIAS) throw erro400('tabela "' + t + '" com mais de ' + MAX_CATEGORIAS + ' categorias');
    const tc = {}, cv = new Set();
    for (const cat of cs) {
      const cc = String(cat).trim().slice(0, 80), nc = F.nomeDe(cc), v = numeroDe(c[cat]);
      if (!nc) throw erro400('categoria sem nome na tabela "' + t + '"');
      if (cv.has(nc)) throw erro400('categoria repetida na tabela "' + t + '": ' + cc); cv.add(nc);
      if (!(v > 0)) throw erro400('fator inválido para "' + cc + '" na tabela "' + t + '" (número maior que zero)');
      tc[cc] = v;
    }
    r[t] = tc;
  }
  return r;
}
/** lote paradigma: { característica: valor (número ou categoria) } */
function conferirParadigma(o) {
  if (o == null) return {};
  if (typeof o !== 'object' || Array.isArray(o)) throw erro400('lote paradigma em formato inválido');
  const ks = Object.keys(o); if (ks.length > MAX_PARADIGMA) throw erro400('no máximo ' + MAX_PARADIGMA + ' características no lote paradigma');
  const r = {}, vistos = new Set();
  for (const k of ks) {
    const t = String(k).trim().slice(0, 60), n = F.nomeDe(t), v = o[k];
    if (!n) throw erro400('característica do paradigma sem nome');
    if (vistos.has(n)) throw erro400('característica repetida no paradigma: ' + t); vistos.add(n);
    if (v == null || String(v).trim() === '') throw erro400('informe o valor de "' + t + '" no lote paradigma');
    r[t] = typeof v === 'number' ? v : String(v).trim().slice(0, 80);
  }
  return r;
}

/** prepara a homogeneização: compila a fórmula (lança FormulaErro de sintaxe) e indexa fatores e paradigma */
function preparar({ formula, fatores, paradigma }) {
  const c = F.compilar(formula);
  const fat = conferirFatores(fatores), par = conferirParadigma(paradigma);
  const tabs = new Map(Object.keys(fat).map(t => [F.nomeDe(t), { nome: t, cats: new Map(Object.keys(fat[t]).map(k => [F.nomeDe(k), fat[t][k]])) }]));
  const parN = new Map(Object.keys(par).map(k => [F.nomeDe(k), { nome: k, v: par[k] }]));
  return { formula: String(formula), fatores: fat, paradigma: par, arvore: c.arvore, nomes: c.nomes, tabs, parN };
}

/** valor de cada nome para uma amostra { valor, area_m2, valor_unitario, caracteristicas } */
function resolvedor(h, a) {
  const car = new Map(Object.keys(a.caracteristicas || {}).map(k => [F.nomeDe(k), a.caracteristicas[k]]));
  const erro = m => { throw new F.FormulaErro('nome', m); };
  const categoria = (t, v, quem) => {
    const tab = h.tabs.get(t);
    if (v == null || String(v).trim() === '') erro(quem + ' sem a característica "' + tab.nome + '"');
    const f = tab.cats.get(F.nomeDe(v));
    if (f == null) erro('a tabela "' + tab.nome + '" não tem a categoria "' + v + '" (' + quem + ')');
    return f;
  };
  return nome => {
    if (nome === 'vu') return Number(a.valor_unitario);
    if (nome === 'valor') return Number(a.valor);
    if (nome === 'area') return Number(a.area_m2);
    if (car.has(nome)) { const v = numeroDe(car.get(nome)); if (v == null) erro('a característica "' + nome + '" da amostra não é um número'); return v; }
    let m = /^pf_(.+)$/.exec(nome);
    if (m && h.tabs.has(m[1])) { const p = h.parN.get(m[1]); return categoria(m[1], p && p.v, 'lote paradigma'); }
    m = /^f_(.+)$/.exec(nome);
    if (m && h.tabs.has(m[1])) return categoria(m[1], car.get(m[1]), 'amostra');
    m = /^p_(.+)$/.exec(nome);
    if (m) {
      const p = h.parN.get(m[1]);
      if (!p) erro('o lote paradigma não tem "' + m[1] + '"');
      const v = numeroDe(p.v); if (v == null) erro('"' + p.nome + '" do lote paradigma não é um número'); return v;
    }
    erro('a amostra não tem a característica "' + nome + '"');
  };
}

/** homogeneíza as amostras; cada item { id, vh } ou { id, erro } (vh maior que zero, arredondado a centavos) */
function homogeneizar(h, amostras) {
  return amostras.map(a => {
    try {
      const v = F.avaliar(h.arvore, resolvedor(h, a));
      if (!(v > 0)) return { id: a.id, erro: 'a fórmula dá valor zero ou negativo para esta amostra' };
      return { id: a.id, vh: Math.round(v * 100) / 100 };
    } catch (e) {
      if (e instanceof F.FormulaErro) return { id: a.id, erro: e.message };
      throw e;
    }
  });
}

/** paradigma da fórmula com os valores do imóvel avaliado por cima (nomes comparados sem acento; valor vazio não substitui) */
function juntarParadigma(base, extra) {
  const ex = Object.keys(extra || {}).filter(k => extra[k] != null && String(extra[k]).trim() !== '');
  const chaves = new Set(ex.map(k => F.nomeDe(k))), out = {};
  Object.keys(base || {}).forEach(k => { if (!chaves.has(F.nomeDe(k))) out[k] = base[k]; });
  ex.forEach(k => { out[k] = extra[k]; });
  return out;
}

module.exports = { preparar, homogeneizar, conferirFatores, conferirParadigma, juntarParadigma, numeroDe, RESERVADOS };

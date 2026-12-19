/**
 * SGA — simulação de IPTU com os valores da Planta de Valores (server/iptu.js). Funções puras; sem banco.
 *
 *   valor do terreno    = área do lote (m², plano UTM) × valor do m² da seção (face de quadra) de frente
 *   valor da edificação = CUB (R$/m²) × coeficiente do CUB × área construída × coeficiente de depreciação
 *   valor venal         = terreno + edificações que puderam ser avaliadas
 *   IPTU simulado       = valor venal × (percentual da base ÷ 100) × (alíquota ÷ 100)
 *   IPTU sugerido       = o simulado, limitado a IPTU atual × (1 + limite ÷ 100) quando há limite e IPTU atual
 * CUB, depreciação e alíquotas vêm do que o administrador e o usuário informam; nada é suposto. A simulação não grava nada.
 */
const { nomeDe } = require('./formula');
const H = require('./homogeneizacao');

const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
const igual = (a, b) => nomeDe(a) === nomeDe(b);

/** linha do CUB para a edificação (tipologia, estrutura, padrão; estrutura vazia no CUB vale para qualquer estrutura) */
function cubDe(tabela, tipologia, estrutura, padrao) {
  if (!tipologia || !padrao) return null;
  const c = tabela.filter(x => igual(x.tipologia, tipologia) && igual(x.padrao, padrao));
  return c.find(x => x.estrutura && estrutura && igual(x.estrutura, estrutura)) || c.find(x => !x.estrutura) || null;
}
/** coeficiente de depreciação pela conservação e pela idade (faixa idade_de a idade_ate; sem idade_ate, sem limite) */
function depreciacaoDe(tabela, conservacao, idade) {
  if (conservacao == null || String(conservacao).trim() === '' || typeof idade !== 'number' || !(idade >= 0)) return null;   // null >= 0 é verdadeiro em JS
  return tabela.find(x => igual(x.conservacao, conservacao) && idade >= x.idade_de && (x.idade_ate == null || idade <= x.idade_ate)) || null;
}
/** faixas de idade que se sobrepõem na mesma conservação (para recusar ao cadastrar) */
function sobreposta(tabela, nova, ignorarId) {
  const fim = x => (x.idade_ate == null ? Infinity : x.idade_ate);
  return tabela.find(x => x.id !== ignorarId && igual(x.conservacao, nova.conservacao) && nova.idade_de <= fim(x) && x.idade_de <= fim(nova)) || null;
}

/** alíquota (%): a regra que casa com uso e zona e diz mais coisas (uso e zona > só um > nenhum); empate: a primeira */
function aliquotaDe(regras, uso, zona, padrao) {
  let melhor = null, pts = -1;
  regras.forEach(r => {
    const okU = !r.uso || (uso != null && igual(r.uso, uso)), okZ = !r.zona || (zona != null && igual(r.zona, zona));
    if (!okU || !okZ) return;
    const p = (r.uso ? 1 : 0) + (r.zona ? 1 : 0);
    if (p > pts) { pts = p; melhor = r; }
  });
  return melhor ? { aliquota: melhor.aliquota, regra: melhor } : padrao != null ? { aliquota: padrao, regra: null } : null;
}

/** confere os parâmetros da simulação (números em %); lança erro 400 */
function conferirParametros(c) {
  const e = m => Object.assign(new Error(m), { status: 400 });
  const pct = (v, nome, max) => { if (v == null || v === '') return null; const n = H.numeroDe(typeof v === 'number' ? v : String(v)); if (n == null || !(n >= 0) || n > max) throw e(nome + ' inválido (de 0 a ' + max + ')'); return n; };
  const base = pct(c.base_percentual, 'percentual do valor venal', 100); if (base == null) throw e('informe o percentual do valor venal usado como base (de 0 a 100)');
  const regras = (Array.isArray(c.aliquotas) ? c.aliquotas : []).slice(0, 200).map((r, i) => {
    const a = pct(r && r.aliquota, 'alíquota da linha ' + (i + 1), 100); if (a == null) throw e('informe a alíquota da linha ' + (i + 1));
    const uso = r.uso == null ? '' : String(r.uso).trim().slice(0, 80), zona = r.zona == null ? '' : String(r.zona).trim().slice(0, 40);
    if (!uso && !zona) throw e('a linha ' + (i + 1) + ' das alíquotas precisa de uso ou zona (para todos, use a alíquota padrão)');
    return { uso, zona, aliquota: a };
  });
  const padrao = pct(c.aliquota_padrao, 'alíquota padrão', 100);
  if (!regras.length && padrao == null) throw e('informe pelo menos uma alíquota (por uso, por zona ou a padrão)');
  return { base, regras, padrao, limite: pct(c.limite_aumento, 'limite de aumento', 10000) };
}

/**
 * simula um lote. lote: { area, valor_m2, uso, zona, iptu_atual, edificacoes: [{ id, area, tipologia, estrutura, padrao,
 * conservacao, idade }] }; ctx: { cub, depreciacao, base, regras, padrao, limite, edificacoes (true: avaliar) }
 */
function simularLote(lote, ctx) {
  const o = { avisos: [] };
  o.valor_terreno = lote.valor_m2 != null && lote.area != null ? r2(lote.area * lote.valor_m2) : null;
  if (o.valor_terreno == null) o.avisos.push(lote.secao_codigo ? 'seção de frente sem valor do m²' : 'sem seção (face de quadra) de frente');
  o.valor_edificacoes = 0; o.edificacoes_avaliadas = 0; o.edificacoes_sem_valor = 0;
  if (ctx.edificacoes) (lote.edificacoes || []).forEach(e => {
    const falta = [];
    const cub = cubDe(ctx.cub, e.tipologia, e.estrutura, e.padrao), dep = depreciacaoDe(ctx.depreciacao, e.conservacao, e.idade);
    if (!(e.area > 0)) falta.push('área construída');
    if (!cub) falta.push(!e.tipologia || !e.padrao ? 'tipologia ou padrão' : 'CUB para ' + e.tipologia + ' / ' + (e.estrutura || '—') + ' / ' + e.padrao);
    if (!dep) falta.push(e.conservacao == null || typeof e.idade !== 'number' || !(e.idade >= 0) ? 'conservação ou idade' : 'depreciação para ' + e.conservacao + ', ' + e.idade + ' anos');
    if (falta.length) { o.edificacoes_sem_valor++; o.avisos.push('edificação ' + e.id + ' sem ' + falta.join(', ')); return; }
    o.valor_edificacoes += cub.valor_m2 * cub.coeficiente * e.area * dep.coeficiente; o.edificacoes_avaliadas++;
  });
  o.valor_edificacoes = r2(o.valor_edificacoes);
  o.valor_venal = o.valor_terreno == null ? null : r2(o.valor_terreno + o.valor_edificacoes);
  const al = aliquotaDe(ctx.regras, lote.uso, lote.zona, ctx.padrao);
  o.aliquota = al ? al.aliquota : null;
  if (!al) o.avisos.push('nenhuma alíquota para este uso e zona');
  o.iptu_simulado = o.valor_venal != null && al ? r2(o.valor_venal * ctx.base / 100 * al.aliquota / 100) : null;
  o.iptu_atual = lote.iptu_atual == null ? null : lote.iptu_atual;
  o.iptu_sugerido = o.iptu_simulado;
  o.limitado = false;
  if (o.iptu_simulado != null && ctx.limite != null && o.iptu_atual != null && o.iptu_atual > 0) {
    const teto = r2(o.iptu_atual * (1 + ctx.limite / 100));
    if (o.iptu_simulado > teto) { o.iptu_sugerido = teto; o.limitado = true; }
  }
  o.diferenca = o.iptu_sugerido != null && o.iptu_atual != null ? r2(o.iptu_sugerido - o.iptu_atual) : null;
  return o;
}

/** somas: só entram nas comparações os lotes que têm os dois valores */
function totais(itens) {
  const s = k => r2(itens.reduce((t, x) => t + (x[k] == null ? 0 : x[k]), 0));
  const ambos = itens.filter(x => x.iptu_sugerido != null && x.iptu_atual != null);
  return {
    lotes: itens.length, com_iptu_simulado: itens.filter(x => x.iptu_simulado != null).length, com_iptu_atual: itens.filter(x => x.iptu_atual != null).length,
    limitados: itens.filter(x => x.limitado).length, valor_venal: s('valor_venal'), iptu_simulado: s('iptu_simulado'), iptu_sugerido: s('iptu_sugerido'),
    comparaveis: ambos.length, atual_comparaveis: r2(ambos.reduce((t, x) => t + x.iptu_atual, 0)), sugerido_comparaveis: r2(ambos.reduce((t, x) => t + x.iptu_sugerido, 0)),
  };
}

module.exports = { cubDe, depreciacaoDe, sobreposta, aliquotaDe, conferirParametros, simularLote, totais };

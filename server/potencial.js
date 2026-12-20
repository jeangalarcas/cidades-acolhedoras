/**
 * SGA — Planta de Valores, etapa 5: potencial construtivo do lote e outorga onerosa (server/potencial.js). Funções puras.
 *
 * Os parâmetros são os da regra da zona, cadastrados pelo administrador na viabilidade (server/viabilidade.js), conforme a
 * lei do município; o sistema não traz valor nenhum. Parâmetro não cadastrado sai com aviso e o que depende dele não é
 * calculado:
 *   área básica  = área do lote × coeficiente de aproveitamento básico
 *   área máxima  = área do lote × coeficiente de aproveitamento máximo          (potencial construtivo máximo)
 *   área passível de aquisição = área máxima − área básica (nunca negativa)
 *   projeção máxima = área do lote × taxa de ocupação
 *   pavimentos para usar todo o potencial = área máxima ÷ projeção máxima, arredondado para cima, limitado ao número
 *   máximo de pavimentos da zona (se cadastrado). É uma estimativa aritmética, não um projeto.
 * Outorga onerosa: a fórmula é escrita pelo administrador (server/formula.js), com os nomes de NOMES_OUTORGA. Sem fórmula,
 * ou faltando um valor que ela usa, não há valor (e sai o motivo).
 */
const F = require('./formula');

const NOMES_OUTORGA = [
  ['area_lote', 'área do lote (m²)'], ['ca_basico', 'coeficiente de aproveitamento básico'], ['ca_maximo', 'coeficiente de aproveitamento máximo'],
  ['area_basica', 'área básica (m²)'], ['area_maxima', 'área máxima (m²)'], ['area_adquirivel', 'área passível de aquisição (m²)'],
  ['vu', 'valor do m² da avaliação (R$/m²)'], ['valor_total', 'valor da avaliação (R$)'], ['valor_secao', 'valor do m² da seção de frente na planta (R$/m²)'],
];
const NOMES = NOMES_OUTORGA.map(n => n[0]);
const erro400 = (m, extra) => Object.assign(new Error(m), { status: 400 }, extra || {});
const r2 = v => Math.round(v * 100) / 100;
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** potencial construtivo de um lote de area m² pelos parâmetros p da zona */
function potencial(area, p) {
  p = p || {};
  const A = num(area), cb = num(p.coef_aproveitamento_basico), cm = num(p.coef_aproveitamento), to = num(p.taxa_ocupacao_pct), pm = num(p.pavimentos_max), h = num(p.altura_max_m);
  const avisos = [];
  if (!(A > 0)) return { area_lote: null, avisos: ['sem a área do lote: o potencial construtivo não é calculado'] };
  if (cb == null) avisos.push('a zona não tem coeficiente de aproveitamento básico cadastrado');
  if (cm == null) avisos.push('a zona não tem coeficiente de aproveitamento máximo cadastrado');
  if (to == null) avisos.push('a zona não tem taxa de ocupação cadastrada: os pavimentos não são estimados');
  const basica = cb == null ? null : r2(A * cb), maxima = cm == null ? null : r2(A * cm);
  const adquirivel = basica == null || maxima == null ? null : r2(Math.max(0, A * cm - A * cb));
  const projecao = to == null ? null : r2(A * to / 100);
  let pav = null, limitado = false;
  if (maxima != null && projecao != null && projecao > 0) {
    pav = Math.max(1, Math.ceil(A * cm / (A * to / 100) - 1e-9));
    if (pm != null && pav > pm) { pav = pm; limitado = true; avisos.push('o número de pavimentos fica limitado ao máximo da zona (' + pm + '): o potencial máximo não cabe com a taxa de ocupação'); }
  }
  return { area_lote: r2(A), ca_basico: cb, ca_maximo: cm, taxa_ocupacao_pct: to, area_basica: basica, area_maxima: maxima, area_adquirivel: adquirivel, projecao_max: projecao,
           pavimentos_estimados: pav, pavimentos_limitado: limitado, pavimentos_max: pm, altura_max_m: h, avisos };
}

/** configuração da outorga: { formula, base_legal, observacao }; a fórmula só pode usar os nomes de NOMES_OUTORGA */
function conferirOutorga(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw erro400('envie a fórmula da outorga onerosa');
  const formula = String(c.formula == null ? '' : c.formula).trim();
  if (!formula) throw erro400('informe a fórmula da outorga onerosa');
  let comp;
  try { comp = F.compilar(formula); } catch (e) { if (e instanceof F.FormulaErro) throw erro400('fórmula: ' + e.message, { posicao: e.posicao }); throw e; }
  const fora = comp.nomes.filter(n => !NOMES.includes(n));
  if (fora.length) throw erro400('a fórmula usa nome que não existe: ' + fora.join(', ') + ' (use: ' + NOMES.join(', ') + ')');
  const t = (v, max) => { const s = v == null ? '' : String(v).trim(); return s ? s.slice(0, max) : null; };
  return { formula, base_legal: t(c.base_legal, 500), observacao: t(c.observacao, 1000), nomes: comp.nomes };
}

/** valor da outorga pela fórmula configurada; valores: os de NOMES (null quando não há) */
function calcularOutorga(cfg, valores) {
  if (!cfg || !cfg.formula) return { valor: null, aviso: 'a fórmula da outorga onerosa não foi configurada (Parâmetros → Outorga onerosa)' };
  let comp; try { comp = F.compilar(cfg.formula); } catch (e) { if (e instanceof F.FormulaErro) return { valor: null, aviso: 'a fórmula da outorga tem erro: ' + e.message }; throw e; }
  const faltam = comp.nomes.filter(n => !(typeof valores[n] === 'number' && Number.isFinite(valores[n])));
  if (faltam.length) return { valor: null, aviso: 'falta o valor de ' + faltam.map(n => (NOMES_OUTORGA.find(x => x[0] === n) || [n, n])[1]).join(', ') + ' para calcular a outorga' };
  try {
    const v = F.avaliar(comp.arvore, n => valores[n]);
    if (!Number.isFinite(v)) return { valor: null, aviso: 'a fórmula da outorga não dá um número' };
    if (v < 0) return { valor: null, aviso: 'a fórmula da outorga dá valor negativo' };
    return { valor: r2(v), aviso: null };
  } catch (e) { if (e instanceof F.FormulaErro) return { valor: null, aviso: 'a fórmula da outorga não pôde ser calculada: ' + e.message }; throw e; }
}

module.exports = { potencial, conferirOutorga, calcularOutorga, NOMES_OUTORGA, NOMES };

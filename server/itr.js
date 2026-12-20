/**
 * SGA — Cadastro rural e ITR: regras que não dependem do banco (server/itr.js)
 *
 * Definições do art. 10, § 1º, e do art. 11 da Lei nº 9.393/1996 (texto em planalto.gov.br/ccivil_03/leis/l9393.htm):
 *   VTNt = VTN × área tributável ÷ área total;  GU = área efetivamente utilizada ÷ área aproveitável (em %);
 *   imposto = VTNt × alíquota da faixa de área total e da faixa de GU; sem área aproveitável, vale a alíquota da faixa de GU
 *   mais alta (§ 1º do art. 11, "GU superior a 80%" na tabela da lei).
 * O sistema NÃO traz tabela de alíquotas, faixa, valor mínimo nem VTN: tudo é cadastrado pelo administrador. O que falta sai
 * em aviso e o que depende dele não é calculado.
 * Áreas por categoria de uso do solo: cada categoria diz se a área é tributável, aproveitável e efetivamente utilizada
 * (utilizada ⇒ aproveitável ⇒ tributável) e o VTN por hectare. Área do imóvel sem uso do solo desenhado fica fora dessas
 * contas (e no aviso).
 */
const MAX_FAIXAS = 20;
const erro400 = m => Object.assign(new Error(m), { status: 400 });
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
/** número de "12", "12,5", "1.234,5" ou número; '' ou null → null; inválido → NaN */
function numero(v) {
  if (v == null || (typeof v === 'string' && v.trim() === '')) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v).trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
}
const fmt = v => String(v).replace('.', ',');

/**
 * faixas contíguas [{ de, ate }]: a primeira começa em 0 e inclui o 0; cada faixa vale para "mais de de até ate" (ate
 * incluído); a seguinte começa onde a anterior acaba; só a última pode ficar sem limite (ate null). maxAte: teto (100 no GU).
 */
function conferirFaixas(lista, nome, maxAte) {
  if (!Array.isArray(lista) || !lista.length) throw erro400('cadastre ao menos uma faixa de ' + nome);
  if (lista.length > MAX_FAIXAS) throw erro400('no máximo ' + MAX_FAIXAS + ' faixas de ' + nome);
  const out = lista.map((f, i) => {
    const de = numero(f && f.de), ate = numero(f && f.ate);
    if (de == null || Number.isNaN(de) || de < 0) throw erro400('faixa ' + (i + 1) + ' de ' + nome + ': início inválido');
    if (Number.isNaN(ate)) throw erro400('faixa ' + (i + 1) + ' de ' + nome + ': fim inválido');
    if (ate != null && !(ate > de)) throw erro400('faixa ' + (i + 1) + ' de ' + nome + ': o fim tem de ser maior que o início');
    if (maxAte != null && ate != null && ate > maxAte) throw erro400('faixa ' + (i + 1) + ' de ' + nome + ': o fim passa de ' + maxAte);
    return { de, ate };
  });
  if (out[0].de !== 0) throw erro400('a primeira faixa de ' + nome + ' começa em 0');
  for (let i = 1; i < out.length; i++) {
    if (out[i - 1].ate == null) throw erro400('só a última faixa de ' + nome + ' pode ficar sem fim');
    if (out[i].de !== out[i - 1].ate) throw erro400('as faixas de ' + nome + ' têm de ser seguidas: a faixa ' + (i + 1) + ' começa em ' + fmt(out[i].de) + ', mas a anterior acaba em ' + fmt(out[i - 1].ate));
  }
  return out;
}
/** índice da faixa de v (ou -1): mais de "de" até "ate"; a primeira inclui o início */
function faixaDe(v, faixas) {
  if (!(typeof v === 'number' && Number.isFinite(v))) return -1;
  return faixas.findIndex((f, i) => (v > f.de || (i === 0 && v >= f.de)) && (f.ate == null || v <= f.ate));
}
/** configuração do ITR: faixas de área (ha) e de GU (%), alíquotas [área][GU] em % (null = sem alíquota), valor mínimo */
function conferirConfig(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw erro400('envie as faixas e as alíquotas');
  const fa = conferirFaixas(c.faixas_area, 'área', null), fg = conferirFaixas(c.faixas_gu, 'grau de utilização', 100);
  const al = Array.isArray(c.aliquotas) ? c.aliquotas : [];
  const aliquotas = fa.map((_, i) => fg.map((__, j) => {
    const v = numero(Array.isArray(al[i]) ? al[i][j] : null);
    if (v == null) return null;
    if (Number.isNaN(v) || v < 0 || v > 100) throw erro400('alíquota inválida na faixa de área ' + (i + 1) + ' e de grau de utilização ' + (j + 1) + ' (de 0 a 100%)');
    return v;
  }));
  const vm = numero(c.valor_minimo); if (Number.isNaN(vm) || (vm != null && vm < 0)) throw erro400('valor mínimo inválido');
  const t = (v, max) => { const s = v == null ? '' : String(v).trim(); return s ? s.slice(0, max) : null; };
  return { faixas_area: fa, faixas_gu: fg, aliquotas, valor_minimo: vm, base_legal: t(c.base_legal, 500), observacao: t(c.observacao, 1000) };
}
/** categoria do valor da terra nua: nome, VTN por hectare e o que a área é (utilizada ⇒ aproveitável ⇒ tributável) */
function conferirCategoria(c) {
  if (!c || typeof c !== 'object') throw erro400('envie a categoria');
  const nome = String(c.nome == null ? '' : c.nome).replace(/\s+/g, ' ').trim().slice(0, 120); if (!nome) throw erro400('informe o nome da categoria');
  const vtn = numero(c.vtn_ha); if (vtn == null || Number.isNaN(vtn) || vtn < 0) throw erro400('informe o valor da terra nua por hectare (R$/ha)');
  const b = v => v === true || v === 'true' || v === 1 || v === '1' || v === 'sim';
  const tributavel = b(c.tributavel), aproveitavel = b(c.aproveitavel), utilizada = b(c.utilizada);
  if (aproveitavel && !tributavel) throw erro400('área aproveitável tem de ser tributável (art. 10, § 1º, IV, da Lei nº 9.393/1996)');
  if (utilizada && !aproveitavel) throw erro400('área efetivamente utilizada tem de ser aproveitável');
  const cor = c.cor == null || c.cor === '' ? null : String(c.cor).trim(); if (cor != null && !/^#[0-9a-fA-F]{6}$/.test(cor)) throw erro400('cor inválida (#rrggbb)');
  const t = (v, max) => { const s = v == null ? '' : String(v).trim(); return s ? s.slice(0, max) : null; };
  return { nome, vtn_ha: r2(vtn), tributavel, aproveitavel, utilizada, cor, fonte: t(c.fonte, 300), observacao: t(c.observacao, 1000) };
}

/**
 * ITR de uma área (imóvel ou desenho). area_total_ha: área da geometria; partes: [{ categoria: { id, nome, vtn_ha, tributavel,
 * aproveitavel, utilizada }, area_ha }] (o uso do solo dentro dela); config: a de conferirConfig, ou null.
 */
function calcular({ area_total_ha, partes, config }) {
  const A = Number(area_total_ha) || 0, avisos = [];
  const cats = new Map();
  (partes || []).forEach(p => { const c = p.categoria, k = c.id; if (!cats.has(k)) cats.set(k, Object.assign({}, c, { area_ha: 0 })); cats.get(k).area_ha += Number(p.area_ha) || 0; });
  const por = [...cats.values()].map(c => Object.assign(c, { area_ha: r4(c.area_ha), vtn: r2(c.area_ha * c.vtn_ha) })).sort((a, b) => b.area_ha - a.area_ha);
  const soma = f => por.filter(f).reduce((s, c) => s + c.area_ha, 0);
  const coberta = soma(() => true), semUso = Math.max(0, A - coberta);
  if (!(A > 0)) avisos.push('a área do imóvel é zero');
  if (semUso > Math.max(0.01, A * 1e-4)) avisos.push(fmt(r4(semUso)) + ' ha do imóvel não têm uso do solo desenhado: ficam fora do VTN e das áreas tributável, aproveitável e utilizada');
  const vtn = por.reduce((s, c) => s + c.area_ha * c.vtn_ha, 0);
  const At = soma(c => c.tributavel), Aa = soma(c => c.aproveitavel), Au = soma(c => c.utilizada);
  const gu = Aa > 0 ? Au / Aa * 100 : null;
  const vtnt = A > 0 ? vtn * At / A : 0;
  const o = { area_total_ha: r4(A), area_com_uso_ha: r4(coberta), area_sem_uso_ha: r4(semUso), area_tributavel_ha: r4(At), area_aproveitavel_ha: r4(Aa), area_utilizada_ha: r4(Au),
              gu_pct: gu == null ? null : r2(gu), vtn: r2(vtn), vtnt: r2(vtnt), faixa_area: null, faixa_gu: null, aliquota_pct: null, itr_calculado: null, itr: null, minimo_aplicado: false, por_categoria: por, avisos };
  if (!config) { avisos.push('as faixas e as alíquotas do ITR não foram cadastradas: o imposto não é calculado'); return o; }
  const ia = faixaDe(A, config.faixas_area);
  let ig = gu == null ? -1 : faixaDe(gu, config.faixas_gu);
  if (gu == null && A > 0) {
    ig = config.faixas_gu.length - 1;
    avisos.push('não há área aproveitável: vale a alíquota da faixa de grau de utilização mais alta (art. 11, § 1º, da Lei nº 9.393/1996)');
  }
  if (ia < 0) avisos.push('a área total não cabe em nenhuma faixa de área cadastrada');
  if (ig < 0 && gu != null) avisos.push('o grau de utilização não cabe em nenhuma faixa cadastrada');
  o.faixa_area = ia < 0 ? null : Object.assign({ indice: ia }, config.faixas_area[ia]);
  o.faixa_gu = ig < 0 ? null : Object.assign({ indice: ig }, config.faixas_gu[ig]);
  const al = ia >= 0 && ig >= 0 ? (config.aliquotas[ia] || [])[ig] : null;
  if (ia >= 0 && ig >= 0 && (al == null)) avisos.push('não há alíquota cadastrada para esta faixa de área e de grau de utilização');
  if (al != null) {
    o.aliquota_pct = al; o.itr_calculado = r2(vtnt * al / 100); o.itr = o.itr_calculado;
    if (config.valor_minimo != null && o.itr < config.valor_minimo) { o.itr = r2(config.valor_minimo); o.minimo_aplicado = true; avisos.push('o imposto calculado fica abaixo do valor mínimo cadastrado: vale o mínimo'); }
  }
  return o;
}

/**
 * Resumo do cálculo em massa. itens: [{ imovel: { id, codigo, ... }, calculo: saída de calcular }].
 * Por uso do solo (categoria): área dentro dos imóveis, área tributável, VTN e o ITR rateado. O rateio divide o ITR de cada
 * imóvel entre as categorias dele na proporção do VTN de cada uma (o imposto é proporcional ao VTN); se o VTN do imóvel
 * for zero (só categorias de VTN zero, com valor mínimo), na proporção da área. ITR de imóvel sem uso do solo fica na linha
 * "sem uso do solo desenhado". Totais: imóveis, calculados, sem cálculo, áreas, VTN, VTNt e ITR.
 */
function massa(itens) {
  const cats = new Map(), SEM = 'sem';
  const t = { imoveis: 0, calculados: 0, sem_calculo: 0, com_aviso: 0, minimo_aplicado: 0, area_total_ha: 0, area_tributavel_ha: 0, area_aproveitavel_ha: 0, area_utilizada_ha: 0, vtn: 0, vtnt: 0, itr: 0 };
  const linha = c => {
    const k = c ? c.id : SEM;
    if (!cats.has(k)) cats.set(k, c ? { id: c.id, nome: c.nome, cor: c.cor || null, vtn_ha: c.vtn_ha, tributavel: !!c.tributavel, aproveitavel: !!c.aproveitavel, utilizada: !!c.utilizada, imoveis: 0, area_ha: 0, area_tributavel_ha: 0, vtn: 0, itr_rateado: 0 }
                                     : { id: null, nome: 'sem uso do solo desenhado', cor: null, vtn_ha: null, tributavel: null, aproveitavel: null, utilizada: null, imoveis: 0, area_ha: 0, area_tributavel_ha: 0, vtn: 0, itr_rateado: 0 });
    return cats.get(k);
  };
  (itens || []).forEach(({ calculo: c }) => {
    t.imoveis++;
    if (c.avisos && c.avisos.length) t.com_aviso++;
    if (c.itr == null) t.sem_calculo++; else { t.calculados++; t.itr += c.itr; if (c.minimo_aplicado) t.minimo_aplicado++; }
    t.area_total_ha += c.area_total_ha; t.area_tributavel_ha += c.area_tributavel_ha; t.area_aproveitavel_ha += c.area_aproveitavel_ha; t.area_utilizada_ha += c.area_utilizada_ha;
    t.vtn += c.vtn; t.vtnt += c.vtnt;
    const por = c.por_categoria || [], somaVtn = por.reduce((s, x) => s + x.vtn, 0), somaArea = por.reduce((s, x) => s + x.area_ha, 0);
    por.forEach(x => {
      const l = linha(x); l.imoveis++; l.area_ha += x.area_ha; if (x.tributavel) l.area_tributavel_ha += x.area_ha; l.vtn += x.vtn;
      if (c.itr != null) l.itr_rateado += somaVtn > 0 ? c.itr * x.vtn / somaVtn : somaArea > 0 ? c.itr * x.area_ha / somaArea : 0;
    });
    if (c.area_sem_uso_ha > 0 || !por.length) { const l = linha(null); l.imoveis++; l.area_ha += c.area_sem_uso_ha; if (c.itr != null && !por.length) l.itr_rateado += c.itr; }
  });
  const uso = [...cats.values()].map(l => Object.assign(l, { area_ha: r4(l.area_ha), area_tributavel_ha: r4(l.area_tributavel_ha), vtn: r2(l.vtn), itr_rateado: r2(l.itr_rateado) }))
    .sort((a, b) => (a.id == null) - (b.id == null) || b.area_ha - a.area_ha);
  ['area_total_ha', 'area_tributavel_ha', 'area_aproveitavel_ha', 'area_utilizada_ha'].forEach(k => { t[k] = r4(t[k]); });
  ['vtn', 'vtnt', 'itr'].forEach(k => { t[k] = r2(t[k]); });
  return { uso_do_solo: uso, totais: t };
}

module.exports = { numero, conferirFaixas, faixaDe, conferirConfig, conferirCategoria, calcular, massa, MAX_FAIXAS };

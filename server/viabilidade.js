/**
 * SGA — Consulta de viabilidade: regras que não dependem do banco (server/viabilidade.js)
 *
 * O sistema NÃO traz parâmetro urbanístico nenhum: tudo vem do que o administrador cadastrou para a zona, conforme a
 * lei de uso e ocupação do solo do município. Parâmetro não cadastrado sai como "não configurado" e não é avaliado.
 * A consulta é prévia e informativa: confere números (áreas, testadas, índices); não substitui a análise do setor técnico.
 */
const PARAMETROS = [
  { chave: 'taxa_ocupacao_pct',       rotulo: 'Taxa de ocupação máxima',              unidade: '%',  min: 0, max: 100 },
  { chave: 'coef_aproveitamento',     rotulo: 'Coeficiente de aproveitamento máximo', unidade: '',   min: 0, max: 50 },
  { chave: 'coef_aproveitamento_basico', rotulo: 'Coeficiente de aproveitamento básico', unidade: '', min: 0, max: 50 },   // potencial construtivo e outorga (PGV, etapa 5)
  { chave: 'taxa_permeabilidade_pct', rotulo: 'Taxa de permeabilidade mínima',        unidade: '%',  min: 0, max: 100 },
  { chave: 'altura_max_m',            rotulo: 'Altura máxima',                        unidade: 'm',  min: 0, max: 500 },
  { chave: 'pavimentos_max',          rotulo: 'Número máximo de pavimentos',          unidade: '',   min: 1, max: 200, inteiro: true },
  { chave: 'recuo_frontal_m',         rotulo: 'Recuo frontal mínimo',                 unidade: 'm',  min: 0, max: 200 },
  { chave: 'recuo_lateral_m',         rotulo: 'Recuo lateral mínimo',                 unidade: 'm',  min: 0, max: 200 },
  { chave: 'recuo_fundos_m',          rotulo: 'Recuo de fundos mínimo',               unidade: 'm',  min: 0, max: 200 },
  { chave: 'lote_minimo_m2',          rotulo: 'Lote mínimo',                          unidade: 'm²', min: 0, max: 10000000 },
  { chave: 'testada_minima_m',        rotulo: 'Testada mínima',                       unidade: 'm',  min: 0, max: 10000 },
];
const SITUACOES = ['permitido', 'permissivel', 'proibido'];
const TAMANHOS_CNAE = [2, 3, 4, 5, 7];      // divisão, grupo, classe (com ou sem o dígito) e subclasse
const MAX_ATIVIDADES = 2000, MAX_CONSULTA_CNAE = 30, MAX_LOTES_PRETENDIDOS = 500;

function erro(msg, status) { const e = new Error(msg); e.status = status || 400; return e; }
const txt = (v, max) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const r2 = v => Math.round(v * 100) / 100;
/** número (ou texto com vírgula ou ponto decimal); '' ou null → null; inválido → NaN */
function numero(v) {
  if (v == null || (typeof v === 'string' && v.trim() === '')) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v).trim().replace(',', '.');                       // sem separador de milhar: "1.234,5" é recusado, para não haver dúvida
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
function siglaLimpa(v) {
  const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim().toUpperCase();
  if (!s || s.length > 20) throw erro('informe a sigla da zona (até 20 caracteres)');
  return s;
}
/** Confere a regra de uma zona. Só entram os parâmetros preenchidos; fora da faixa → erro 400. */
function conferirRegra(c) {
  if (!c || typeof c !== 'object') throw erro('envie a regra da zona');
  return { sigla: siglaLimpa(c.sigla), nome: txt(c.nome, 120), parametros: conferirParametros(c), base_legal: txt(c.base_legal, 500), observacao: txt(c.observacao, 1000) };
}
function conferirParametros(c) {
  const p = c.parametros && typeof c.parametros === 'object' ? c.parametros : {}, parametros = {};
  for (const d of PARAMETROS) {
    const v = numero(p[d.chave]); if (v == null) continue;
    if (!(v >= d.min && v <= d.max) || (d.inteiro && !Number.isInteger(v))) throw erro(d.rotulo + ': valor inválido (de ' + d.min + ' a ' + d.max + (d.inteiro ? ', inteiro' : '') + ')');
    parametros[d.chave] = v;
  }
  if (parametros.coef_aproveitamento_basico != null && parametros.coef_aproveitamento != null && parametros.coef_aproveitamento_basico > parametros.coef_aproveitamento)
    throw erro('o coeficiente de aproveitamento básico não pode ser maior que o máximo');
  return parametros;
}
/** o tipo da via como o sistema compara: sem espaço sobrando e em maiúsculas ("Via  Coletora" e "VIA COLETORA" são o mesmo) */
const classeLimpa = v => (txt(v, 80) || '').toUpperCase() || null;
/** Confere os parâmetros que mudam na zona para um tipo de via. */
function conferirVia(c) {
  if (!c || typeof c !== 'object') throw erro('envie os parâmetros do tipo de via');
  const classe = classeLimpa(c.classe); if (!classe) throw erro('informe o tipo da via (até 80 caracteres)');
  return { sigla: siglaLimpa(c.sigla), classe, parametros: conferirParametros(c), base_legal: txt(c.base_legal, 500) };
}
/** Código CNAE só com os dígitos ("47.11-3/02" → "4711302"). Tamanho fora de divisão/grupo/classe/subclasse → null. */
function cnaeLimpo(v) {
  const s = String(v == null ? '' : v).replace(/\D/g, '');
  return TAMANHOS_CNAE.includes(s.length) ? s : null;
}
function cnaeFormatado(c) {
  return c.length === 7 ? c.slice(0, 4) + '-' + c[4] + '/' + c.slice(5) : c.length === 5 ? c.slice(0, 4) + '-' + c[4] : c;
}
/** Confere a tabela de atividades de uma zona. */
function conferirAtividades(lista) {
  if (!Array.isArray(lista)) throw erro('envie a lista de atividades');
  if (lista.length > MAX_ATIVIDADES) throw erro('lista com mais de ' + MAX_ATIVIDADES + ' atividades');
  const vistos = new Set();
  return lista.map((a, i) => {
    const onde = 'linha ' + (i + 1) + ': ', cnae = cnaeLimpo(a && a.cnae);
    if (!cnae) throw erro(onde + 'código CNAE inválido (use a divisão, o grupo, a classe ou a subclasse)');
    if (vistos.has(cnae)) throw erro(onde + 'código ' + cnaeFormatado(cnae) + ' repetido'); vistos.add(cnae);
    if (!SITUACOES.includes(a.situacao)) throw erro(onde + 'situação inválida (permitido, permissivel ou proibido)');
    return { cnae, descricao: txt(a.descricao, 300), situacao: a.situacao, condicao: txt(a.condicao, 500) };
  });
}
/** Regra que vale para uma subclasse: a do código mais específico que seja início dela. Sem regra → null (a tabela da zona não prevê). */
function regraDaAtividade(tabela, cnae) {
  let melhor = null;
  for (const r of tabela || []) if (cnae.startsWith(r.cnae) && (!melhor || r.cnae.length > melhor.cnae.length)) melhor = r;
  return melhor;
}

/**
 * Viabilidade de edificação. lote: { area, testada (ou null) }; existentes: { quantidade, projecao, construida, pavimentos (o maior; null se nenhuma informa) } ou null; p: parâmetros da zona.
 * Devolve os limites calculados e a conferência do que dá para conferir. Nada é avaliado sem parâmetro cadastrado.
 */
function avaliarEdificacao(lote, existentes, p) {
  p = p || {}; const A = lote.area, tem = k => typeof p[k] === 'number';
  const lim = {
    area_max_projecao_m2: tem('taxa_ocupacao_pct') ? r2(A * p.taxa_ocupacao_pct / 100) : null,
    area_max_construida_m2: tem('coef_aproveitamento') ? r2(A * p.coef_aproveitamento) : null,
    area_permeavel_min_m2: tem('taxa_permeabilidade_pct') ? r2(A * p.taxa_permeabilidade_pct / 100) : null,
  };
  const conf = [];
  const item = (chave, exigido, encontrado, ok, texto) => conf.push({ chave, rotulo: PARAMETROS.find(d => d.chave === chave).rotulo, exigido, encontrado, situacao: ok == null ? 'sem_dado' : ok ? 'atende' : 'nao_atende', texto });
  if (tem('lote_minimo_m2')) item('lote_minimo_m2', p.lote_minimo_m2, r2(A), A >= p.lote_minimo_m2 - 0.005, 'área do lote');
  if (tem('testada_minima_m')) item('testada_minima_m', p.testada_minima_m, lote.testada == null ? null : r2(lote.testada), lote.testada == null ? null : lote.testada >= p.testada_minima_m - 0.005, 'testada do lote');
  let saldo = null;
  if (existentes) {
    if (lim.area_max_projecao_m2 != null) item('taxa_ocupacao_pct', lim.area_max_projecao_m2, r2(existentes.projecao), existentes.projecao <= lim.area_max_projecao_m2 + 0.005, 'área de projeção das edificações cadastradas');
    if (lim.area_max_construida_m2 != null) item('coef_aproveitamento', lim.area_max_construida_m2, r2(existentes.construida), existentes.construida <= lim.area_max_construida_m2 + 0.005, 'área construída estimada das edificações cadastradas');
    if (tem('pavimentos_max') && existentes.quantidade) item('pavimentos_max', p.pavimentos_max, existentes.pavimentos == null ? null : existentes.pavimentos, existentes.pavimentos == null ? null : existentes.pavimentos <= p.pavimentos_max, 'maior número de pavimentos das edificações cadastradas');
    saldo = { projecao_m2: lim.area_max_projecao_m2 == null ? null : r2(lim.area_max_projecao_m2 - existentes.projecao), construida_m2: lim.area_max_construida_m2 == null ? null : r2(lim.area_max_construida_m2 - existentes.construida),
              ocupacao_atual_pct: A > 0 ? r2(existentes.projecao / A * 100) : null, aproveitamento_atual: A > 0 ? Math.round(existentes.construida / A * 1000) / 1000 : null };
  }
  return { limites: lim, conferencia: conf, saldo, nao_configurados: PARAMETROS.filter(d => !tem(d.chave)).map(d => d.chave) };
}

/**
 * Viabilidade de parcelamento ou desmembramento, em números: quantos lotes cabem pela área mínima e pela testada mínima,
 * supondo lotes iguais com frente para o mesmo logradouro. n = número de lotes pretendido (opcional).
 */
function avaliarParcelamento(lote, p, n) {
  p = p || {}; const A = lote.area, T = lote.testada, temA = typeof p.lote_minimo_m2 === 'number' && p.lote_minimo_m2 > 0, temT = typeof p.testada_minima_m === 'number' && p.testada_minima_m > 0;
  if (!temA && !temT) return { avaliavel: false, motivo: 'a zona não tem lote mínimo nem testada mínima cadastrados' };
  const porArea = temA ? Math.floor((A + 0.005) / p.lote_minimo_m2) : null, porTestada = temT && T != null ? Math.floor((T + 0.005) / p.testada_minima_m) : null;
  const limites = [porArea, porTestada].filter(v => v != null), max = limites.length ? Math.min(...limites) : null;
  const o = { avaliavel: true, lote_minimo_m2: temA ? p.lote_minimo_m2 : null, testada_minima_m: temT ? p.testada_minima_m : null, max_por_area: porArea, max_por_testada: porTestada, max_lotes: max,
              divisivel: max == null ? null : max >= 2, testada_desconhecida: temT && T == null };
  if (n != null) {
    if (!(Number.isInteger(n) && n >= 2 && n <= MAX_LOTES_PRETENDIDOS)) throw erro('número de lotes pretendido inválido (de 2 a ' + MAX_LOTES_PRETENDIDOS + ')');
    const am = A / n, tm = T == null ? null : T / n;
    const okA = temA ? am >= p.lote_minimo_m2 - 0.005 : null, okT = temT ? (tm == null ? null : tm >= p.testada_minima_m - 0.005) : null;
    o.pretendido = { lotes: n, area_media_m2: r2(am), testada_media_m: tm == null ? null : r2(tm), atende_area: okA, atende_testada: okT,
                     situacao: okA === false || okT === false ? 'nao_atende' : (temT && okT == null) ? 'sem_dado' : 'atende' };
  }
  return o;
}

module.exports = { PARAMETROS, SITUACOES, MAX_ATIVIDADES, MAX_CONSULTA_CNAE, MAX_LOTES_PRETENDIDOS, numero, siglaLimpa, classeLimpa, conferirRegra, conferirVia, cnaeLimpo, cnaeFormatado, conferirAtividades, regraDaAtividade, avaliarEdificacao, avaliarParcelamento };

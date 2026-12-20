/**
 * SGA — Planta de Valores, etapa 4: avaliação de um imóvel pelas amostras de mercado (server/avaliacao.js). Funções puras.
 *
 * • Avaliando: tipo, área e características do imóvel avaliado (as mesmas da amostra), que servem de lote paradigma na
 *   homogeneização: cada amostra é levada às características do avaliando pela fórmula e pelos fatores do administrador.
 * • Perímetro de interesse: um raio em volta do avaliando ou um polígono desenhado no mapa; entram as amostras de dentro.
 * • Estatística das amostras homogeneizadas que ficam no cálculo: n, média, desvio padrão (amostral), coeficiente de
 *   variação, mínimo, máximo e os limites inferior e superior admissíveis, pelo critério que o técnico escolhe:
 *     "desvios":   média ± k × desvio padrão            "percentual": média × (1 ± k/100)
 *   As amostras fora dos limites são apontadas (espúrias); quem decide descartar ou manter é o usuário, e tudo é recalculado.
 *   Nenhum critério de norma técnica é embutido: o limite e o k são informados por quem avalia.
 * • Tendência dos valores observados (R$/m² da amostra) × homogeneizados, por mínimos quadrados.
 * • Pendências de cada amostra (o que o usuário precisa resolver antes de concluir).
 */
const P = require('./pgv');
const H = require('./homogeneizacao');

const CRITERIOS = ['desvios', 'percentual'];
const LIMITE_PADRAO = { criterio: 'desvios', k: 2 };
const RAIO_MIN = 10, RAIO_MAX = 5000, MAX_VERTICES = 500, MAX_CARACTERISTICAS = 40;
const erro400 = m => Object.assign(new Error(m), { status: 400 });
const num = v => { const x = H.numeroDe(v); return x == null ? NaN : x; };          // "12", "12,5", "1.234,5" ou número

/** critério dos limites: { criterio: desvios|percentual, k } (k > 0; até 10 desvios ou 100%) */
function conferirLimite(l) {
  if (l == null || l === '') return Object.assign({}, LIMITE_PADRAO);
  if (typeof l !== 'object' || Array.isArray(l)) throw erro400('limites em formato inválido');
  const criterio = String(l.criterio || 'desvios');
  if (!CRITERIOS.includes(criterio)) throw erro400('critério dos limites inválido (desvios ou percentual)');
  const k = num(l.k);
  if (criterio === 'desvios' && !(k > 0 && k <= 10)) throw erro400('número de desvios padrão inválido (maior que 0 e até 10)');
  if (criterio === 'percentual' && !(k > 0 && k <= 100)) throw erro400('percentual dos limites inválido (maior que 0 e até 100)');
  return { criterio, k };
}

/** dados do imóvel avaliado: { tipo, area_m2, caracteristicas, observacao } */
function conferirAvaliando(a) {
  if (a == null || typeof a !== 'object' || Array.isArray(a)) throw erro400('informe os dados do imóvel avaliado');
  const tipo = String(a.tipo == null ? '' : a.tipo).trim().slice(0, 60); if (!tipo) throw erro400('informe o tipo do imóvel avaliado');
  const area = num(a.area_m2); if (!(area > 0 && area < 1e9)) throw erro400('informe a área do imóvel avaliado (m², maior que zero)');
  const c = a.caracteristicas == null ? {} : a.caracteristicas;
  if (typeof c !== 'object' || Array.isArray(c)) throw erro400('características do imóvel avaliado em formato inválido');
  const ks = Object.keys(c); if (ks.length > MAX_CARACTERISTICAS) throw erro400('no máximo ' + MAX_CARACTERISTICAS + ' características do imóvel avaliado');
  const car = {};
  ks.forEach(k => {
    const n = String(k).trim().slice(0, 60), v = c[k];
    if (!n || v == null || String(v).trim() === '') return;
    car[n] = typeof v === 'number' ? v : String(v).trim().slice(0, 200);
  });
  const obs = a.observacao == null ? null : String(a.observacao).trim().slice(0, 1000) || null;
  return { tipo, area_m2: Math.round(area * 100) / 100, caracteristicas: car, observacao: obs };
}

/** perímetro de interesse: { tipo: "raio", raio_m } (em volta do avaliando) ou { tipo: "poligono", coordenadas: [[lon, lat], …] } */
function conferirPerimetro(p) {
  if (p == null || typeof p !== 'object' || Array.isArray(p)) throw erro400('informe o perímetro de interesse (raio ou polígono)');
  if (p.tipo === 'raio') {
    const r = num(p.raio_m); if (!(r >= RAIO_MIN && r <= RAIO_MAX)) throw erro400('raio inválido (de ' + RAIO_MIN + ' a ' + RAIO_MAX.toLocaleString('pt-BR') + ' m)');
    return { tipo: 'raio', raio_m: Math.round(r * 10) / 10 };
  }
  if (p.tipo === 'poligono') {
    const c = p.coordenadas; if (!Array.isArray(c)) throw erro400('polígono em formato inválido');
    const pts = c.map(q => (Array.isArray(q) && q.length >= 2 ? [Number(q[0]), Number(q[1])] : [NaN, NaN]));
    if (pts.some(([x, y]) => !(x >= -180 && x <= 180 && y >= -90 && y <= 90))) throw erro400('polígono com coordenada inválida');
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();     // fechado ou não
    const dist = pts.filter((q, i) => i === 0 || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]);
    if (dist.length < 3) throw erro400('o polígono precisa de pelo menos 3 vértices');
    if (dist.length > MAX_VERTICES) throw erro400('no máximo ' + MAX_VERTICES + ' vértices no polígono');
    return { tipo: 'poligono', coordenadas: dist.concat([dist[0]]) };
  }
  throw erro400('tipo de perímetro inválido (raio ou poligono)');
}

/** estatística dos valores [{ id, v }]; null se não há valores */
function estatistica(valores, limite) {
  const l = conferirLimite(limite), vs = valores.filter(x => Number.isFinite(x.v)), n = vs.length;
  if (!n) return null;
  const media = vs.reduce((s, x) => s + x.v, 0) / n;
  const desvio = n > 1 ? Math.sqrt(vs.reduce((s, x) => s + (x.v - media) ** 2, 0) / (n - 1)) : 0;
  const li = l.criterio === 'desvios' ? media - l.k * desvio : media * (1 - l.k / 100);
  const ls = l.criterio === 'desvios' ? media + l.k * desvio : media * (1 + l.k / 100);
  const tol = 1e-9 * Math.max(1, Math.abs(media));
  const fora = vs.filter(x => x.v < li - tol || x.v > ls + tol).map(x => x.id);
  return { n, media, desvio, cv: media !== 0 ? desvio / media : null, minimo: Math.min(...vs.map(x => x.v)), maximo: Math.max(...vs.map(x => x.v)),
           limite: l, li, ls, fora };
}

/** reta dos homogeneizados pelos observados (y = a + b·x); null com menos de 3 pontos ou observados todos iguais */
function tendencia(pontos) {
  const m = P.ajustar(pontos.filter(q => Number.isFinite(q.x) && Number.isFinite(q.y)), 'linear');
  return m ? { a: m.a, b: m.b, r2: m.r2, n: m.n, x_min: m.x_min, x_max: m.x_max } : null;
}

/**
 * pendências de uma amostra no cálculo. a: { situacao, problemas_tipologia, erro_homogeneizacao, espuria, descartada, no_calculo }
 *   no_calculo: a situação da amostra está entre as escolhidas para o cálculo
 */
function pendenciasDe(a) {
  const p = [];
  if (a.situacao === 'pendente') p.push({ tipo: 'verificar', texto: 'amostra pendente de verificação: valide ou reprove' + (a.no_calculo ? '' : ' (fora do cálculo até ser validada)') });
  if (a.problemas_tipologia) p.push({ tipo: 'campos', texto: a.problemas_tipologia });
  if (a.erro_homogeneizacao && a.no_calculo) p.push({ tipo: 'homogeneizacao', texto: 'não foi homogeneizada: ' + a.erro_homogeneizacao });
  if (a.espuria && !a.descartada) p.push({ tipo: 'espuria', texto: 'fora dos limites admissíveis: descarte a amostra ou mantenha-a (e registre o motivo na observação)' });
  return p;
}

/**
 * cálculo da avaliação. amostras: [{ id, situacao, valor_unitario, vh (homogeneizado ou null), erro_homogeneizacao,
 * problemas_tipologia, no_calculo }]; descartar: [id]; limite; area_m2 do avaliando.
 * Entram na estatística as amostras no_calculo, com valor (homogeneizado, ou o R$/m² quando não há homogeneização) e
 * não descartadas.
 */
function calcular({ amostras, descartar = [], limite, area_m2, homogeneizada = true }) {
  const fora = new Set(descartar.map(Number)), l = conferirLimite(limite);
  const valorDe = a => (homogeneizada ? a.vh : a.valor_unitario);
  const usadas = amostras.filter(a => a.no_calculo && valorDe(a) != null && !fora.has(Number(a.id)));
  const est = estatistica(usadas.map(a => ({ id: a.id, v: Number(valorDe(a)) })), l);
  const foraLim = new Set(est ? est.fora : []);
  const itens = amostras.map(a => {
    const o = Object.assign({}, a, { valor_calculo: valorDe(a) == null ? null : Number(valorDe(a)), descartada: fora.has(Number(a.id)) });
    o.usada = !!(a.no_calculo && o.valor_calculo != null && !o.descartada);
    o.espuria = o.usada && foraLim.has(a.id);
    if (o.descartada && est && o.valor_calculo != null) o.fora_dos_limites = o.valor_calculo < est.li || o.valor_calculo > est.ls;
    o.pendencias = pendenciasDe(o);
    return o;
  });
  const valorTotal = est && area_m2 > 0 ? Math.round(est.media * area_m2 * 100) / 100 : null;
  return {
    limite: l, estatistica: est, usadas: usadas.length, espurias: itens.filter(i => i.espuria).map(i => i.id),
    valor_unitario: est ? Math.round(est.media * 100) / 100 : null, valor_total: valorTotal,
    tendencia: homogeneizada ? tendencia(itens.filter(i => i.usada).map(i => ({ x: Number(i.valor_unitario), y: i.valor_calculo }))) : null,
    itens, pendencias: itens.filter(i => i.pendencias.length).map(i => ({ id: i.id, pendencias: i.pendencias })),
  };
}

module.exports = { conferirLimite, conferirAvaliando, conferirPerimetro, estatistica, tendencia, pendenciasDe, calcular, CRITERIOS, LIMITE_PADRAO, RAIO_MIN, RAIO_MAX };

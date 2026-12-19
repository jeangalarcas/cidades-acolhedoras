/**
 * SGA — Planta Genérica de Valores, etapa 1: regressão do valor unitário pela distância ao polo (server/pgv.js)
 *
 * Regras puras, sem banco (as rotas estão em routes/pgv.js). Nada de CUB, depreciação ou fatores: tudo sai das amostras.
 *   • forma "linear":      y = a + b·x
 *   • forma "logaritmica": y = a + b·ln(x)      (x em metros; distâncias abaixo de 1 m contam como 1 m)
 *   x = distância da amostra (ou do meio da face de quadra) ao polo valorizante, no plano UTM; y = valor unitário (R$/m²).
 * Mínimos quadrados ordinários; R², erro padrão da estimativa (s, com n − 2 graus de liberdade) e resíduo padronizado de
 * cada amostra (resíduo / s). Amostra com |resíduo padronizado| acima do limite é apontada como espúria; o recálculo é
 * feito sem as descartadas, que continuam listadas e podem ser restauradas.
 */
const FORMAS = ['linear', 'logaritmica'];
const MIN_AMOSTRAS = 3, LIMITE_Z_PADRAO = 2;

const transf = (forma, x) => forma === 'logaritmica' ? Math.log(Math.max(1, x)) : x;

/** ajuste por mínimos quadrados de pontos [{ x, y }] na forma pedida; null se não há como ajustar */
function ajustar(pontos, forma = 'linear') {
  if (!FORMAS.includes(forma)) throw Object.assign(new Error('forma inválida (linear ou logaritmica)'), { status: 400 });
  const p = pontos.filter(q => Number.isFinite(q.x) && Number.isFinite(q.y));
  const n = p.length; if (n < MIN_AMOSTRAS) return null;
  const u = p.map(q => transf(forma, q.x)), y = p.map(q => q.y);
  const mu = u.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let suu = 0, suy = 0, syy = 0;
  for (let i = 0; i < n; i++) { suu += (u[i] - mu) ** 2; suy += (u[i] - mu) * (y[i] - my); syy += (y[i] - my) ** 2; }
  if (suu <= 1e-12) return null;                                    // todas as amostras à mesma distância: sem inclinação
  const b = suy / suu, a = my - b * mu;
  let sse = 0; for (let i = 0; i < n; i++) sse += (y[i] - (a + b * u[i])) ** 2;
  const r2 = syy > 0 ? 1 - sse / syy : 1, s = n > 2 ? Math.sqrt(sse / (n - 2)) : 0;
  const r = syy > 0 ? Math.sign(b) * Math.sqrt(Math.max(0, r2)) : 0;
  return { forma, a, b, r2, r, s, n, x_min: Math.min(...p.map(q => q.x)), x_max: Math.max(...p.map(q => q.x)), media_y: my };
}

/** valor previsto pela equação na distância x (metros) */
const prever = (m, x) => m.a + m.b * transf(m.forma, x);

/** equação em texto, com o número de casas pedido (vírgula decimal) */
function equacao(m, casas = 4) {
  const f = v => v.toFixed(casas).replace('.', ',');
  const t = m.forma === 'logaritmica' ? 'ln(d)' : 'd';
  return 'V = ' + f(m.a) + (m.b < 0 ? ' − ' : ' + ') + f(Math.abs(m.b)) + ' × ' + t;
}

/**
 * Cálculo completo: ajusta com as amostras não descartadas, marca as espúrias (|z| > limite) entre as usadas e
 * calcula o resíduo padronizado de todas (as descartadas também, para o administrador decidir se restaura).
 *   amostras: [{ id, x (distância ao polo, m), y (valor unitário) }]; descartar: [id]; limiteZ: número > 0
 */
function calcular({ amostras, forma = 'linear', descartar = [], limiteZ = LIMITE_Z_PADRAO }) {
  const fora = new Set(descartar.map(Number));
  const usadas = amostras.filter(a => !fora.has(Number(a.id)));
  const m = ajustar(usadas, forma);
  const lim = Number(limiteZ) > 0 ? Number(limiteZ) : LIMITE_Z_PADRAO;
  const itens = amostras.map(a => {
    const o = { id: a.id, x: a.x, y: a.y, descartada: fora.has(Number(a.id)) };
    if (m) { o.previsto = prever(m, a.x); o.residuo = a.y - o.previsto; o.z = m.s > 0 ? o.residuo / m.s : 0; o.espuria = !o.descartada && Math.abs(o.z) > lim; }
    return o;
  });
  return { modelo: m, limite_z: lim, itens, espurias: itens.filter(i => i.espuria).map(i => i.id), usadas: usadas.length };
}

/** valor de cada face (seção) pela equação; não grava nada. faces: [{ id, x (distância do meio da face ao polo) }] */
function valorarFaces(m, faces, casas = 2) {
  const k = 10 ** casas;
  return faces.map(f => {
    const v = prever(m, f.x), o = { id: f.id, x: f.x, valor: Math.round(v * k) / k, aviso: null };
    if (!(v > 0)) { o.valor = null; o.aviso = 'a equação dá valor zero ou negativo nesta distância'; }
    else if (f.x < m.x_min || f.x > m.x_max) o.aviso = 'fora da faixa de distâncias das amostras (' + Math.round(m.x_min) + ' a ' + Math.round(m.x_max) + ' m): extrapolação';
    return o;
  });
}

module.exports = { ajustar, prever, equacao, calcular, valorarFaces, FORMAS, MIN_AMOSTRAS, LIMITE_Z_PADRAO };

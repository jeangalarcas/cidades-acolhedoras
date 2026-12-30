/**
 * SGA — Memorial descritivo de lote (cálculo).
 *
 * Tudo aqui trabalha no plano UTM (E, N em metros): azimutes e distâncias são
 * os do plano de projeção, como nos memoriais municipais. Funções puras, sem
 * banco e sem rede; o que vem do banco (lote, vizinhos, eixos) entra pronto.
 *
 * Convenções:
 *   • anel = lista de [E, N] SEM repetir o primeiro ponto no fim;
 *   • azimute = ângulo a partir do Norte da quadrícula, no sentido horário (0–360°);
 *   • sentido 'horario' (padrão) ou 'anti';
 *   • ponto inicial: 'norte' (padrão), 'sul', 'leste', 'oeste' ou um número k
 *     (o k-ésimo vértice da numeração que começa no ponto mais ao norte).
 */

const TOL_COLINEAR_M = 0.001;    // afastamento máximo para tratar um vértice como colinear
const TOL_VIZINHO_M = 0.40;      // distância máxima entre a divisa do lote e a do vizinho
const ALCANCE_EIXO_M = 40;       // até onde procurar o eixo de logradouro à frente do lado

/* ── geometria básica ───────────────────────────────────────────────────── */
function areaAssinada(anel) {          // > 0 = anti-horário
  if (!anel.length) return 0;
  // coordenadas UTM são números grandes (N na casa dos milhões): calcular a partir de uma
  // origem local evita perder os centímetros quadrados na subtração
  const ox = anel[0][0], oy = anel[0][1];
  let s = 0;
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i], b = anel[(i + 1) % anel.length];
    s += (a[0] - ox) * (b[1] - oy) - (b[0] - ox) * (a[1] - oy);
  }
  return s / 2;
}

function distPontoSegmento(p, a, b) {  // distância e ponto mais próximo
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const c2 = dx * dx + dy * dy;
  let t = c2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / c2 : 0;
  t = Math.max(0, Math.min(1, t));
  const q = [a[0] + t * dx, a[1] + t * dy];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q };
}

function semRepeticao(anel) {          // tira o fechamento e pontos repetidos em sequência
  const out = [];
  anel.forEach(p => {
    const u = out[out.length - 1];
    if (!u || Math.hypot(u[0] - p[0], u[1] - p[1]) > 1e-6) out.push([+p[0], +p[1]]);
  });
  if (out.length > 1) {
    const a = out[0], z = out[out.length - 1];
    if (Math.hypot(a[0] - z[0], a[1] - z[1]) <= 1e-6) out.pop();
  }
  return out;
}

/** Maior polígono de uma geometria GeoJSON (Polygon/MultiPolygon): anel externo e nº de partes/furos. */
function anelPrincipal(geom) {
  if (!geom) return null;
  const polis = geom.type === 'Polygon' ? [geom.coordinates]
              : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let melhor = null, maior = -1;
  polis.forEach(p => {
    if (!p || !p[0]) return;
    const anel = semRepeticao(p[0]);
    if (anel.length < 3) return;
    const a = Math.abs(areaAssinada(anel));
    if (a > maior) { maior = a; melhor = { anel, furos: p.length - 1 }; }
  });
  if (!melhor) return null;
  return { anel: melhor.anel, furos: melhor.furos, partes: polis.length };
}

function semColineares(anel, tol) {
  tol = tol == null ? TOL_COLINEAR_M : tol;
  let pts = anel.slice(), mudou = true;
  while (mudou && pts.length > 3) {
    mudou = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      if (distPontoSegmento(b, a, c).d <= tol) { pts.splice(i, 1); mudou = true; break; }
    }
  }
  return pts;
}

function orientar(anel, sentido) {
  const anti = areaAssinada(anel) > 0;
  const querAnti = sentido === 'anti';
  return anti === querAnti ? anel.slice() : anel.slice().reverse();
}

function indiceInicial(anel, inicio) {
  const escolhe = (melhorQue) => anel.reduce((m, p, i) => (melhorQue(p, anel[m]) ? i : m), 0);
  const norte = escolhe((p, q) => p[1] > q[1] + 1e-9 || (Math.abs(p[1] - q[1]) <= 1e-9 && p[0] < q[0]));
  if (inicio === 'sul')   return escolhe((p, q) => p[1] < q[1] - 1e-9 || (Math.abs(p[1] - q[1]) <= 1e-9 && p[0] < q[0]));
  if (inicio === 'leste') return escolhe((p, q) => p[0] > q[0] + 1e-9 || (Math.abs(p[0] - q[0]) <= 1e-9 && p[1] > q[1]));
  if (inicio === 'oeste') return escolhe((p, q) => p[0] < q[0] - 1e-9 || (Math.abs(p[0] - q[0]) <= 1e-9 && p[1] > q[1]));
  const k = parseInt(inicio, 10);
  if (k >= 1 && k <= anel.length) return (norte + k - 1) % anel.length;
  return norte;
}

/* ── ângulos e números ──────────────────────────────────────────────────── */
function azimute(a, b) {
  const az = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
  return (az + 360) % 360;
}

function gms(graus) {                  // 123°45'06"
  let seg = Math.round(Math.abs(graus) * 3600);
  const g = Math.floor(seg / 3600); seg -= g * 3600;
  const m = Math.floor(seg / 60);   seg -= m * 60;
  return g + '°' + String(m).padStart(2, '0') + "'" + String(seg).padStart(2, '0') + '"';
}

function rumo(az) {                    // N 45°00'00" E
  const a = ((az % 360) + 360) % 360;
  if (a <= 90)  return 'N ' + gms(a) + ' E';
  if (a <= 180) return 'S ' + gms(180 - a) + ' E';
  if (a <= 270) return 'S ' + gms(a - 180) + ' W';
  return 'N ' + gms(360 - a) + ' W';
}

function num(v, casas) {               // 1.234.567,89
  const s = Number(v).toFixed(casas == null ? 2 : casas).split('.');
  s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return s.join(',');
}

/** Fuso UTM e EPSG (SIRGAS 2000 / UTM, hemisfério sul) a partir da longitude e latitude. */
function fusoUTM(lon, lat) {
  const fuso = Math.floor((lon + 180) / 6) + 1;
  if (!(lat < 0) || fuso < 18 || fuso > 25) return null;       // SIRGAS 2000 / UTM sul: fusos 18 a 25
  return { fuso, epsg: 31960 + fuso, meridianoCentral: -183 + 6 * fuso };
}

/* ── perímetro ──────────────────────────────────────────────────────────── */
/**
 * anelBruto: [[E,N],...] do lote.  opts: { sentido, inicio, colineares (true = eliminar), prefixo, primeiro }
 */
function perimetro(anelBruto, opts) {
  opts = opts || {};
  let anel = semRepeticao(anelBruto);
  const original = anel.length;
  if (opts.colineares !== false) anel = semColineares(anel, opts.tolColinear);
  anel = orientar(anel, opts.sentido === 'anti' ? 'anti' : 'horario');
  const ini = indiceInicial(anel, opts.inicio || 'norte');
  anel = anel.slice(ini).concat(anel.slice(0, ini));

  const prefixo = (opts.prefixo == null ? 'P' : String(opts.prefixo)).slice(0, 6);
  const primeiro = Number.isInteger(opts.primeiro) && opts.primeiro >= 0 ? opts.primeiro : 1;
  const vertices = anel.map((p, i) => ({ nome: prefixo + (primeiro + i), e: p[0], n: p[1] }));
  const lados = vertices.map((v, i) => {
    const w = vertices[(i + 1) % vertices.length];
    const az = azimute([v.e, v.n], [w.e, w.n]);
    const azTxt = gms(az >= 360 - 0.5 / 3600 ? 0 : az);            // 359°59'59,6" vira 0°00'00", não 360°
    return { de: v.nome, para: w.nome, azimute: az, azimuteTxt: azTxt, rumo: rumo(az),
             distancia: Math.hypot(w.e - v.e, w.n - v.n) };
  });
  return {
    vertices, lados,
    area: Math.abs(areaAssinada(anel)),
    perimetro: lados.reduce((s, l) => s + l.distancia, 0),
    sentido: opts.sentido === 'anti' ? 'anti' : 'horario',
    removidosColineares: original - anel.length,
  };
}

/* ── confrontantes ──────────────────────────────────────────────────────── */
function aneisDe(geom) {               // todos os anéis (externos e furos) de Polygon/MultiPolygon
  if (!geom) return [];
  const polis = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  const out = [];
  polis.forEach(p => (p || []).forEach(r => { const a = semRepeticao(r); if (a.length >= 2) out.push(a); }));
  return out;
}
function linhasDe(geom) {              // partes de LineString/MultiLineString
  if (!geom) return [];
  return geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
}
function distAnel(p, anel, fechado) {
  let m = { d: Infinity, q: null };
  const n = fechado ? anel.length : anel.length - 1;
  for (let i = 0; i < n; i++) {
    const r = distPontoSegmento(p, anel[i], anel[(i + 1) % anel.length]);
    if (r.d < m.d) m = r;
  }
  return m;
}

/**
 * Para cada lado do perímetro, quem está do outro lado da divisa.
 *   per      : retorno de perimetro()
 *   vizinhos : [{ id, rotulo, geom (GeoJSON em UTM) }]  — outros lotes
 *   eixos    : [{ nome, geom (GeoJSON em UTM) }]        — eixos de logradouro
 *   opts.auxiliares : [{ rotulo, geom (linha ou polígono, em UTM) }] — a camada auxiliar (F132), até opts.alcanceAuxiliar metros da divisa; com
 *                     opts.auxiliarAntes, ela vale mais que o lote; sem, só onde não há lote. As partes de mesmo nome contam como uma só.
 * Devolve, na ordem dos lados, [{ itens:[{tipo:'lote'|'auxiliar'|'logradouro', rotulo, id?, extensao?}], semBase }]
 */
function confrontantes(per, vizinhos, eixos, opts) {
  opts = opts || {};
  const tol = opts.tolVizinho == null ? TOL_VIZINHO_M : opts.tolVizinho;
  const alcance = opts.alcanceEixo == null ? ALCANCE_EIXO_M : opts.alcanceEixo;
  const V = (vizinhos || []).map(v => ({ v, tipo: 'lote', aneis: aneisDe(v.geom), linhas: [] })), nLotes = V.length;
  const porNome = new Map();
  (opts.auxiliares || []).forEach(a => {
    if (!porNome.has(a.rotulo)) { porNome.set(a.rotulo, V.length); V.push({ v: a, tipo: 'auxiliar', aneis: [], linhas: [] }); }
    const x = V[porNome.get(a.rotulo)]; x.aneis.push(...aneisDe(a.geom)); x.linhas.push(...linhasDe(a.geom));
  });
  const E = (eixos || []).map(e => ({ e, linhas: linhasDe(e.geom) }));
  const horario = per.sentido !== 'anti';

  return per.vertices.map((a, i) => {
    const b = per.vertices[(i + 1) % per.vertices.length];
    const A = [a.e, a.n], B = [b.e, b.n];
    const comp = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const n = Math.max(5, Math.min(200, Math.ceil(comp / 0.5)));
    const d = [(B[0] - A[0]) / (comp || 1), (B[1] - A[1]) / (comp || 1)], fora = horario ? [-d[1], d[0]] : [d[1], -d[0]];   // normal que aponta para fora do lote
    const dono = [];                                   // vizinho de cada amostra (ou -1)
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, p = [A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])];
      const perto = (de, ate, dmin) => {
        let melhor = -1;
        for (let ix = de; ix < ate; ix++) {
          const x = V[ix], m = x.aneis.map(an => distAnel(p, an, true)).concat(x.linhas.map(l => distAnel(p, l, false))).reduce((a, b) => (b.d < a.d ? b : a), { d: Infinity });
          // mais longe que a tolerância dos lotes, tem de estar em frente ao lado: a que só passa da esquina é do outro lado
          if (m.d <= dmin && (m.d <= tol || ((m.q[0] - p[0]) * fora[0] + (m.q[1] - p[1]) * fora[1]) >= 0.7 * m.d)) { dmin = m.d; melhor = ix; }
        }
        return melhor;
      };
      const lote = perto(0, nLotes, tol), aux = opts.auxiliarAntes || lote < 0 ? perto(nLotes, V.length, opts.alcanceAuxiliar || 0) : -1;
      dono.push(aux >= 0 ? aux : lote);
    }
    const itens = [];
    const vistos = new Map();
    dono.forEach(ix => { if (ix >= 0) vistos.set(ix, (vistos.get(ix) || 0) + 1); });
    [...vistos.keys()].sort((x, y) => dono.indexOf(x) - dono.indexOf(y)).forEach(ix => {
      const ext = vistos.get(ix) / n * comp;
      if (ext >= Math.min(0.5, comp * 0.5) && vistos.get(ix) / n >= 0.1)
        itens.push({ tipo: V[ix].tipo, id: V[ix].v.id, rotulo: V[ix].v.rotulo, extensao: ext });
    });
    const livre = dono.filter(ix => ix < 0).length / n;

    if (livre >= 0.5 || !itens.length) {               // lado (ou a maior parte dele) sem lote vizinho: procurar a rua
      const meio = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      let melhor = null;
      E.forEach(x => x.linhas.forEach(l => {
        const r = distAnel(meio, l, false);
        if (!r.q || r.d > alcance) return;
        const lado = (r.q[0] - meio[0]) * fora[0] + (r.q[1] - meio[1]) * fora[1];
        if (lado <= 0) return;                         // o eixo está para dentro do lote: não é a frente
        if (!melhor || r.d < melhor.d) melhor = { d: r.d, nome: x.e.nome };
      }));
      if (melhor && melhor.nome) itens.push({ tipo: 'logradouro', rotulo: melhor.nome, distanciaEixo: melhor.d });
      else if (melhor) itens.push({ tipo: 'logradouro', rotulo: 'logradouro sem denominação na base', distanciaEixo: melhor.d });
    }
    return { itens, semBase: !itens.length };
  });
}

function textoConfrontante(c) {
  if (!c || !c.itens.length) return 'área sem confrontante identificado na base cadastral';
  return c.itens.map(i => i.tipo === 'logradouro' ? 'a ' + i.rotulo : i.rotulo).join(' e ');
}

/* ── texto ──────────────────────────────────────────────────────────────── */
/**
 * Redação corrida do perímetro.
 * ident: { fuso, meridianoCentral }.
 */
function texto(per, confs, ident) {
  const coord = v => 'N ' + num(v.n, 3) + ' m e E ' + num(v.e, 3) + ' m';
  const v0 = per.vertices[0];
  let t = 'Inicia-se a descrição deste perímetro no vértice ' + v0.nome + ', de coordenadas ' + coord(v0) + '; ';
  per.lados.forEach((l, i) => {
    const w = per.vertices[(i + 1) % per.vertices.length];
    const ultimo = i === per.lados.length - 1;
    t += 'deste segue confrontando com ' + textoConfrontante(confs && confs[i]) +
         ', com azimute de ' + l.azimuteTxt + ' e distância de ' + num(l.distancia, 2) + ' m, até o vértice ' + w.nome +
         (ultimo ? ', ponto inicial da descrição deste perímetro. '
                 : ', de coordenadas ' + coord(w) + '; ');
  });
  const mc = Math.abs(ident.meridianoCentral) + '° ' + (ident.meridianoCentral < 0 ? 'WGr' : 'EGr');
  t += 'Todas as coordenadas aqui descritas estão georreferenciadas ao Sistema Geodésico Brasileiro e ' +
       'encontram-se representadas no Sistema UTM, referenciadas ao Meridiano Central ' + mc + ', fuso ' + ident.fuso +
       'S, tendo como datum o SIRGAS 2000. Todos os azimutes e distâncias, a área e o perímetro foram calculados ' +
       'no plano de projeção UTM.';
  return t;
}

module.exports = {
  areaAssinada, distPontoSegmento, semRepeticao, anelPrincipal, semColineares, orientar, indiceInicial,
  azimute, gms, rumo, num, fusoUTM, perimetro, confrontantes, textoConfrontante, texto,
  TOL_COLINEAR_M, TOL_VIZINHO_M, ALCANCE_EIXO_M,
};

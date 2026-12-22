/**
 * SGA — Medidas sobre nuvens de pontos 3D (F059: Planalto nº 12) · usado por nuvemPontos.js
 *
 * Contas puras, no plano do sistema de referência da nuvem (UTM, metros) e na altitude do arquivo; sem tela e sem rede.
 * Um ponto é [E, N, Z]; um anel é uma lista de [E, N] (fechado ou não); uma área é uma lista de polígonos, cada polígono
 * uma lista de anéis (o primeiro é o contorno, os demais são vazios).
 *   • distâncias: horizontal, inclinada (no espaço), desnível e declividade de cada trecho e do caminho;
 *   • áreas: em planta (fórmula de Gauss no plano E, N) e inclinada (metade do módulo do vetor de Newell: é a área do polígono
 *     no plano dos vértices; exata quando os vértices são coplanares);
 *   • plano de base por mínimos quadrados (z = a + b·ΔE + c·ΔN em torno do centro dos pontos);
 *   • volume por grade: células quadradas; a altura de cada célula é a média (ou a máxima) das alturas dos pontos que caem
 *     nela, cada ponto medido acima da base no seu próprio lugar; entram as células com o centro dentro do polígono; célula
 *     sem ponto não entra e é contada à parte;
 *   • perfil: pontos a até meia largura de cada trecho da linha, com a distância ao longo da linha e o afastamento;
 *   • resumo de um conjunto de pontos (quantidade, altitudes, classes, intensidade).
 */
(function (raiz) {
  'use strict';
  /** ponto dentro do anel (regra par-ímpar; ponto sobre a borda pode cair de um lado ou de outro) */
  function dentroAnel(anel, x, y) {
    let d = false;
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const xi = anel[i][0], yi = anel[i][1], xj = anel[j][0], yj = anel[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  const dentroPoligono = (pol, x, y) => { if (!pol.length || !dentroAnel(pol[0], x, y)) return false; for (let k = 1; k < pol.length; k++) if (dentroAnel(pol[k], x, y)) return false; return true; };
  const dentroArea = (area, x, y) => { for (const p of area) if (dentroPoligono(p, x, y)) return true; return false; };
  function caixaArea(area) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const p of area) for (const an of p) for (const v of an) { if (v[0] < a) a = v[0]; if (v[0] > c) c = v[0]; if (v[1] < b) b = v[1]; if (v[1] > d) d = v[1]; }
    return [a, b, c, d];
  }
  const cruz = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  /** os segmentos AB e CD se tocam (inclui encostar numa ponta) */
  function segmentosTocam(ax, ay, bx, by, cx, cy, dx, dy) {
    const d1 = cruz(cx, cy, dx, dy, ax, ay), d2 = cruz(cx, cy, dx, dy, bx, by), d3 = cruz(ax, ay, bx, by, cx, cy), d4 = cruz(ax, ay, bx, by, dx, dy);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    const sobre = (px, py, qx, qy, rx, ry) => Math.min(px, qx) <= rx && rx <= Math.max(px, qx) && Math.min(py, qy) <= ry && ry <= Math.max(py, qy);
    return (d1 === 0 && sobre(cx, cy, dx, dy, ax, ay)) || (d2 === 0 && sobre(cx, cy, dx, dy, bx, by)) || (d3 === 0 && sobre(ax, ay, bx, by, cx, cy)) || (d4 === 0 && sobre(ax, ay, bx, by, dx, dy));
  }
  /** o retângulo [x0, y0, x1, y1] está contido na área ou é interceptado por ela (bloco "contido ou interceptado") */
  function retanguloTocaArea(area, x0, y0, x1, y1) {
    const cantos = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (const pol of area) {
      const ext = pol[0]; if (!ext || ext.length < 3) continue;
      for (const v of ext) if (v[0] >= x0 && v[0] <= x1 && v[1] >= y0 && v[1] <= y1) return true;                    // vértice da área dentro do retângulo
      for (let k = 0; k < pol.length; k++) { const an = pol[k];                                                      // borda da área cruza a do retângulo
        for (let i = 0, j = an.length - 1; i < an.length; j = i++) for (let c = 0; c < 4; c++) { const p = cantos[c], q = cantos[(c + 1) % 4];
          if (segmentosTocam(an[j][0], an[j][1], an[i][0], an[i][1], p[0], p[1], q[0], q[1])) return true; } }
      if (dentroPoligono(pol, x0, y0)) return true;                                                                  // retângulo inteiro dentro da área
    }
    return false;
  }

  const hip = (a, b, c) => Math.sqrt(a * a + b * b + (c || 0) * (c || 0));
  /** caminho por pontos [E, N, Z]: cada trecho e os totais */
  function distancias(pts) {
    const trechos = []; let h = 0, s = 0, sub = 0, des = 0;
    for (let i = 1; i < pts.length; i++) {
      const de = pts[i][0] - pts[i - 1][0], dn = pts[i][1] - pts[i - 1][1], dz = pts[i][2] - pts[i - 1][2], hor = hip(de, dn), inc = hip(de, dn, dz);
      let az = Math.atan2(de, dn) * 180 / Math.PI; if (az < 0) az += 360;
      trechos.push({ horizontal: hor, inclinada: inc, desnivel: dz, declividade_pct: hor > 0 ? dz / hor * 100 : null, azimute: hor > 0 ? az : null });
      h += hor; s += inc; if (dz > 0) sub += dz; else des -= dz;
    }
    return { trechos, horizontal: h, inclinada: s, desnivel: pts.length > 1 ? pts[pts.length - 1][2] - pts[0][2] : 0, subida: sub, descida: des };
  }
  /** polígono fechado pelos pontos [E, N, Z]: área em planta, área inclinada e perímetros */
  function areas(pts) {
    const n = pts.length; if (n < 3) return { planta: 0, inclinada: 0, perimetro_horizontal: 0, perimetro_inclinado: 0 };
    const o = pts[0]; let a2 = 0, nx = 0, ny = 0, nz = 0, ph = 0, pi = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n], px = p[0] - o[0], py = p[1] - o[1], pz = p[2] - o[2], qx = q[0] - o[0], qy = q[1] - o[1], qz = q[2] - o[2];
      a2 += px * qy - qx * py;
      nx += (py - qy) * (pz + qz); ny += (pz - qz) * (px + qx); nz += (px - qx) * (py + qy);
      ph += hip(qx - px, qy - py); pi += hip(qx - px, qy - py, qz - pz);
    }
    return { planta: Math.abs(a2) / 2, inclinada: hip(nx, ny, nz) / 2, perimetro_horizontal: ph, perimetro_inclinado: pi };
  }
  /** plano z = a + b·(E − e0) + c·(N − n0) que melhor passa pelos pontos (mínimos quadrados); null se estão alinhados */
  function planoMinimosQuadrados(pts) {
    const n = pts.length; if (n < 3) return null;
    let e0 = 0, n0 = 0, z0 = 0; for (const p of pts) { e0 += p[0]; n0 += p[1]; z0 += p[2]; } e0 /= n; n0 /= n; z0 /= n;
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
    for (const p of pts) { const x = p[0] - e0, y = p[1] - n0, z = p[2] - z0; sxx += x * x; sxy += x * y; syy += y * y; sxz += x * z; syz += y * z; }
    const det = sxx * syy - sxy * sxy;
    if (!(det > 1e-9 * Math.max(1, sxx * syy))) return null;
    return { a: z0, b: (sxz * syy - syz * sxy) / det, c: (syz * sxx - sxz * sxy) / det, e0, n0 };
  }
  const cotaDoPlano = (pl, e, n) => pl.a + pl.b * (e - pl.e0) + pl.c * (n - pl.n0);

  /** Volume entre a superfície dos pontos e a base, dentro do anel.
   *  P: { n, x, y, z } (vetores); base: { cota } ou um plano de planoMinimosQuadrados; celula em metros; modo 'media' | 'maxima'.
   *  A grade começa meia célula antes do canto sudoeste do retângulo que envolve o anel. */
  function volume(P, anel, base, celula, modo) {
    const c = Number(celula); if (!(c > 0) || anel.length < 3) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of anel) { if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0]; if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1]; }
    x0 -= c / 2; y0 -= c / 2;
    const nx = Math.floor((x1 - x0) / c) + 1, ny = Math.floor((y1 - y0) / c) + 1;
    if (!(nx > 0 && ny > 0) || nx * ny > 4e6) return { erro: 'grade grande demais (mais de 4 milhões de células): aumente a célula ou diminua o polígono' };
    const soma = new Float64Array(nx * ny), cont = new Uint32Array(nx * ny), maxima = modo === 'maxima', plano = base.cota == null;
    if (maxima) soma.fill(-Infinity);
    for (let i = 0; i < P.n; i++) {
      const ix = Math.floor((P.x[i] - x0) / c), iy = Math.floor((P.y[i] - y0) / c);
      if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) continue;
      const k = iy * nx + ix, h = P.z[i] - (plano ? cotaDoPlano(base, P.x[i], P.y[i]) : base.cota); cont[k]++;       // altura do ponto acima da base, no lugar do ponto
      if (maxima) { if (h > soma[k]) soma[k] = h; } else soma[k] += h;
    }
    let corte = 0, aterro = 0, cel = 0, vazias = 0, usados = 0;
    for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      const cx = x0 + (ix + 0.5) * c, cy = y0 + (iy + 0.5) * c;
      if (!dentroAnel(anel, cx, cy)) continue;
      const k = iy * nx + ix;
      if (!cont[k]) { vazias++; continue; }
      const h = maxima ? soma[k] : soma[k] / cont[k];
      if (h > 0) corte += h * c * c; else aterro -= h * c * c;
      cel++; usados += cont[k];
    }
    return { acima_m3: corte, abaixo_m3: aterro, liquido_m3: corte - aterro, celulas: cel, celulas_vazias: vazias, area_medida_m2: cel * c * c, pontos: usados, celula: c, modo: maxima ? 'maxima' : 'media' };
  }

  /** Perfil: pontos a até meia largura de algum trecho da linha [[E, N], …]. Devolve, em ordem de distância, { i, d, afast, z }
   *  (i = posição do ponto em P; afastamento positivo à esquerda de quem caminha). Um ponto que serve a dois trechos fica no mais próximo. */
  function perfil(P, linha, largura) {
    const meia = Number(largura) / 2, segs = []; let acum = 0;
    for (let k = 1; k < linha.length; k++) { const ax = linha[k - 1][0], ay = linha[k - 1][1], dx = linha[k][0] - ax, dy = linha[k][1] - ay, L = hip(dx, dy); if (L > 0) { segs.push({ ax, ay, ux: dx / L, uy: dy / L, L, d0: acum }); acum += L; } }
    const saida = [];
    if (!(meia > 0) || !segs.length) return { pontos: saida, comprimento: acum };
    for (let i = 0; i < P.n; i++) {
      let melhor = null;
      for (const s of segs) {
        const rx = P.x[i] - s.ax, ry = P.y[i] - s.ay, t = rx * s.ux + ry * s.uy; if (t < 0 || t > s.L) continue;
        const af = s.ux * ry - s.uy * rx; if (Math.abs(af) > meia) continue;
        if (!melhor || Math.abs(af) < Math.abs(melhor.afast)) melhor = { i, d: s.d0 + t, afast: af, z: P.z[i] };
      }
      if (melhor) saida.push(melhor);
    }
    saida.sort((a, b) => a.d - b.d || a.i - b.i);
    return { pontos: saida, comprimento: acum };
  }
  /** corredor do perfil: retângulo que envolve a linha alargada de meia largura (para escolher os blocos a ler) */
  function caixaDaLinha(linha, largura) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; const m = Number(largura) / 2;
    for (const v of linha) { if (v[0] < a) a = v[0]; if (v[0] > c) c = v[0]; if (v[1] < b) b = v[1]; if (v[1] > d) d = v[1]; }
    return [a - m, b - m, c + m, d + m];
  }

  /** resumo de um conjunto de pontos: quantidade, altitudes, classes e intensidade */
  function resumo(P) {
    const r = { pontos: P.n, z_min: null, z_max: null, z_media: null, classes: {}, intensidade_min: null, intensidade_max: null };
    if (!P.n) return r;
    let a = Infinity, b = -Infinity, s = 0, ia = Infinity, ib = -Infinity;
    for (let i = 0; i < P.n; i++) {
      const z = P.z[i]; if (z < a) a = z; if (z > b) b = z; s += z;
      if (P.classe) r.classes[P.classe[i]] = (r.classes[P.classe[i]] || 0) + 1;
      if (P.intensidade) { const t = P.intensidade[i]; if (t < ia) ia = t; if (t > ib) ib = t; }
    }
    r.z_min = a; r.z_max = b; r.z_media = s / P.n;
    if (P.intensidade) { r.intensidade_min = ia; r.intensidade_max = ib; }
    return r;
  }

  const API = { dentroAnel, dentroPoligono, dentroArea, caixaArea, segmentosTocam, retanguloTocaArea, distancias, areas, planoMinimosQuadrados, cotaDoPlano, volume, perfil, caixaDaLinha, resumo };
  raiz.NuvemMedidas = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);

/* SGA — escrita de DXF R12 (AC1009): usada no memorial (cadastroMapa.js) e na exportação das camadas (camadasMapa.js)
 *
 * F118 (Luiziana nº 300 a 302; Treze de Maio nº 267 a 269): além da geometria, a exportação de uma camada leva, em camadas separadas do DXF, as medidas dos
 * lados (MEDIDAS), os azimutes (AZIMUTES) e uma camada de texto para cada atributo escolhido (ATR_<campo>). Medida e azimute são do plano UTM, como no memorial.
 */
window.DxfEscrita = {
  n(v) { return String(Number((+v).toFixed(8))); },
  /** o documento: camadas [[nome, cor]], corpo (os códigos das entidades), em metros ou não */
  documento(camadas, corpo, metros) {
    const o = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$DWGCODEPAGE', '3', 'ANSI_1252'].concat(metros ? ['9', '$INSUNITS', '70', '6'] : [], ['0', 'ENDSEC',
      '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', String(camadas.length)]);
    camadas.forEach(c => o.push('0', 'LAYER', '2', c[0], '70', '0', '62', String(c[1]), '6', 'CONTINUOUS'));
    o.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'); corpo.forEach(x => o.push(x)); o.push('0', 'ENDSEC', '0', 'EOF');
    return o.join('\r\n') + '\r\n';
  },
  /** o texto em ANSI_1252; o que não existe nesse alfabeto vira "?" (os acentos do português existem) */
  bytes(t) { const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); b[i] = c < 256 ? c : 63; } return b; },
  /** nome de camada: até 31 letras maiúsculas, números, _, $ e - */
  camada(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9_$-]+/g, '_').slice(0, 31) || 'CAMADA'; },
  ponto(o, cam, p) { o.push('0', 'POINT', '8', cam, '10', this.n(p[0]), '20', this.n(p[1]), '30', '0'); },
  linha(o, cam, co, fechada) {
    let v = co; if (fechada && v.length > 1 && v[0][0] === v[v.length - 1][0] && v[0][1] === v[v.length - 1][1]) v = v.slice(0, -1);
    if (v.length < 2) return;
    o.push('0', 'POLYLINE', '8', cam, '66', '1', '70', fechada ? '1' : '0'); v.forEach(p => o.push('0', 'VERTEX', '8', cam, '10', this.n(p[0]), '20', this.n(p[1]), '30', '0')); o.push('0', 'SEQEND', '8', cam);
  },
  /** uma linha de texto; "%%" abre um código especial no DXF, por isso é separado */
  texto(o, cam, x, y, t, rot, alt, centro) {
    o.push('0', 'TEXT', '8', cam, '10', this.n(x), '20', this.n(y), '30', '0', '40', this.n(alt), '1', String(t).replace(/\s+/g, ' ').replace(/%(?=%)/g, '% ').slice(0, 250), '50', this.n(rot || 0));
    if (centro) o.push('72', '1', '11', this.n(x), '21', this.n(y), '31', '0');
  },
  /** giro do texto que acompanha o lado, sem ficar de cabeça para baixo */
  giro(de, dn) { let r = Math.atan2(dn, de) * 180 / Math.PI; if (r > 90) r -= 180; if (r <= -90) r += 180; return r; },
  azimute(de, dn) { const s = Math.round((((Math.atan2(de, dn) * 180 / Math.PI) + 360) % 360) * 3600) % 1296000, p = v => String(v).padStart(2, '0'); return Math.floor(s / 3600) + '°' + p(Math.floor(s / 60) % 60) + "'" + p(s % 60) + '"'; },

  /** as feições (coordenadas já no sistema de saída) · op: { medidas, azimutes, atributos: [campos], altura (m) } */
  camadas(fs, nome, op) {
    op = op || {}; const base = this.camada(nome), h = op.altura || 1, o = [], cams = [[base, 7]], vistos = new Set(), usados = new Set([base, 'MEDIDAS', 'AZIMUTES']), br = (v, c) => v.toFixed(c).replace('.', ',');
    if (op.medidas) cams.push(['MEDIDAS', 3]); if (op.azimutes) cams.push(['AZIMUTES', 5]);
    const atr = (op.atributos || []).map((k, i) => { let c = this.camada('ATR_' + k); for (let j = 2; usados.has(c); j++) c = this.camada('ATR_' + k).slice(0, 27) + '_' + j; usados.add(c); cams.push([c, [1, 2, 4, 6, 30, 140][i % 6]]); return [k, c]; });
    const lados = co => { for (let i = 0; i < co.length - 1; i++) {
      const a = co[i], b = co[i + 1], de = b[0] - a[0], dn = b[1] - a[1], L = Math.hypot(de, dn); if (L < 0.005) continue;
      const k = [a, b].map(p => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).sort().join('|'); if (vistos.has(k)) continue; vistos.add(k);          // a divisa comum a dois lotes é escrita uma vez
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, g = this.giro(de, dn), r = g * Math.PI / 180, nx = -Math.sin(r), ny = Math.cos(r);          // para cima do texto
      if (op.medidas) this.texto(o, 'MEDIDAS', mx + nx * h * 0.4, my + ny * h * 0.4, br(L, 2), g, h, true);
      if (op.azimutes) this.texto(o, 'AZIMUTES', mx - nx * h * 1.4, my - ny * h * 1.4, this.azimute(de, dn), g, h, true);
    } };
    const linha = l => { this.linha(o, base, l, false); if (op.medidas || op.azimutes) lados(l); }, anel = r => { this.linha(o, base, r, true); if (op.medidas || op.azimutes) lados(r); };
    fs.forEach(f => {
      const ge = f.geometry, c = ge.coordinates;
      if (ge.type === 'Point') this.ponto(o, base, c); else if (ge.type === 'MultiPoint') c.forEach(p => this.ponto(o, base, p));
      else if (ge.type === 'LineString') linha(c); else if (ge.type === 'MultiLineString') c.forEach(linha);
      else if (ge.type === 'Polygon') c.forEach(anel); else if (ge.type === 'MultiPolygon') c.forEach(p => p.forEach(anel));
      const v = atr.map(([k, cam]) => [cam, (f.properties || {})[k]]).filter(x => x[1] != null && x[1] !== '' && typeof x[1] !== 'object'); if (!v.length) return;
      const p = this._lugar(ge); v.forEach(([cam, t], i) => this.texto(o, cam, p[0], p[1] + ((v.length - 1) / 2 - i) * h * 1.6 - h / 2, typeof t === 'number' ? String(t).replace('.', ',') : t, 0, h, true));
    });
    return this.documento(cams, o, !op.graus);
  },
  /** onde escrever: dentro do polígono maior, no meio da linha mais comprida ou no ponto */
  _lugar(g) {
    if (/Point/.test(g.type)) return g.type === 'Point' ? g.coordinates : g.coordinates[0];
    if (/Line/.test(g.type)) {
      const comp = l => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0), l = (g.type === 'LineString' ? [g.coordinates] : g.coordinates).reduce((a, b) => (comp(b) > comp(a) ? b : a));
      let falta = comp(l) / 2; for (let i = 1; i < l.length; i++) { const d = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (d >= falta && d > 0) return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * falta / d, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * falta / d]; falta -= d; } return l[0];
    }
    // o meio do trecho interno mais largo, na horizontal que passa pelo centro da caixa: fica dentro também no polígono côncavo ou com furo
    const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + (p[0] - r[0][0]) * (q[1] - r[0][1]) - (q[0] - r[0][0]) * (p[1] - r[0][1]); }, 0)), pol = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).reduce((a, b) => (area(b[0]) > area(a[0]) ? b : a));
    const ys = pol[0].map(p => p[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2, xs = [];
    pol.forEach(r => r.forEach((a, i) => { const b = r[(i + 1) % r.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); })); xs.sort((a, b) => a - b);
    let m = [pol[0][0][0], 0]; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > m[1]) m = [(xs[i] + xs[i + 1]) / 2, xs[i + 1] - xs[i]];
    return [m[0], y];
  },
};

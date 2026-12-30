/* SGA — editor: precisão (F101 a F105; Planalto nº 81 a 84, obrigatórios; Nova Prata NP29)
 *
 * Complementa o EditorMapa (mesma camada "Desenho"):
 *   • encaixe em vértice, meio, interseção, pé da perpendicular e aresta, em todas as ferramentas (nas de cliques e nas do Leaflet-Geoman), com o nome do
 *     encaixe ao lado do cursor e tolerância em pixels (Luiziana nº 270 e 271);
 *   • rastreamento: parar o cursor num encaixe guarda o ponto, e o cursor passa a se alinhar com ele (leste, norte e o prolongamento das arestas) (nº 272);
 *   • arrastar uma aresta em paralelo, recuo com cantos vivos na própria feição ou em outra, e a faixa do beiral (nº 266 a 269);
 *   • guia paralela a um segmento, a uma distância digitada (nº 276); comprimento de uma aresta pela medida digitada (nº 278); copiar um trecho (nº 287).
 * O encaixe é procurado na projeção do mapa, em pixels sem arredondar (no meio de um lado de 100 m, a diferença para o plano UTM é de 0,1 mm); o que tem
 * medida em metros é calculado no plano UTM.
 */
const GeomPrecisao = {
  _pe(p, s) { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], L2 = dx * dx + dy * dy, t = L2 ? ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / L2 : 0; return { t, p: [s.a[0] + t * dx, s.a[1] + t * dy] }; },
  _d(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); },
  /** cruzamento das retas p + s·u e q + t·v; nulo quando são paralelas */
  _cruza(p, u, q, v) { const k = u[0] * v[1] - u[1] * v[0]; if (Math.abs(k) < 1e-9 * Math.hypot(...u) * Math.hypot(...v)) return null; const x = q[0] - p[0], y = q[1] - p[1], s = (x * v[1] - y * v[0]) / k; return { s, t: (x * u[1] - y * u[0]) / k, p: [p[0] + s * u[0], p[1] + s * u[1]] }; },
  /** o encaixe do ponto p: { tipo, p, segs }. segs: [{ a, b }]; o: { tol, modos, pontos, ultimo (de onde sai a perpendicular), rastros: [{ p, dirs }] } */
  alvo(p, segs, o) {
    const M = o.modos, cand = [], poe = (tipo, q, ss) => { const d = this._d(p, q); if (d <= o.tol) cand.push({ tipo, p: q, d, segs: ss || [] }); };
    const pes = segs.map(s => { const f = this._pe(p, s), q = f.t <= 0 ? s.a : f.t >= 1 ? s.b : f.p; return { s, q, d: this._d(p, q) }; }).filter(x => x.d <= o.tol), perto = pes.map(x => x.s);
    const primeiro = () => cand.reduce((m, c) => (!m || c.d < m.d - 1e-9 ? c : m), null);          // no empate, vale a ordem em que foram postos
    if (M.vertice) { (o.pontos || []).forEach(q => poe('vertice', q)); perto.forEach(s => { poe('vertice', s.a, [s]); poe('vertice', s.b, [s]); }); }
    const cruzes = (a, b, du) => { const c = this._cruza(a.a, [a.b[0] - a.a[0], a.b[1] - a.a[1]], b.p || b.a, du || [b.b[0] - b.a[0], b.b[1] - b.a[1]]); return c && c.s >= 0 && c.s <= 1 && (du || (c.t >= 0 && c.t <= 1)) ? c.p : null; };
    if (M.intersecao) perto.forEach((a, i) => perto.slice(i + 1).forEach(b => { const c = cruzes(a, b); if (c) poe('intersecao', c, [a, b]); }));
    if (M.meio) perto.forEach(s => poe('meio', [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], [s]));
    if (M.perpendicular && o.ultimo) perto.forEach(s => { const f = this._pe(o.ultimo, s); if (f.t > 0 && f.t < 1 && this._d(f.p, o.ultimo) > 1e-6) poe('perpendicular', f.p, [s]); });
    if (cand.length) return primeiro();
    const retas = (o.rastros || []).flatMap(r => r.dirs.map(u => ({ p: r.p, u })));
    retas.forEach((a, i) => { retas.slice(i + 1).forEach(b => { const c = this._cruza(a.p, a.u, b.p, b.u); if (c) poe('cruzamento', c.p); }); if (M.aresta) perto.forEach(s => { const c = cruzes(s, a, a.u); if (c) poe('cruzamento', c); }); });
    if (cand.length) return primeiro();
    if (M.aresta && pes.length) { const m = pes.reduce((x, y) => (y.d < x.d ? y : x)); return { tipo: 'aresta', p: m.q, d: m.d, segs: [m.s] }; }
    retas.forEach(r => poe('alinhado', this._pe(p, { a: r.p, b: [r.p[0] + r.u[0], r.p[1] + r.u[1]] }).p));
    return primeiro();
  },

  area(r) { return r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + (a[0] - r[0][0]) * (b[1] - r[0][1]) - (b[0] - r[0][0]) * (a[1] - r[0][1]); }, 0) / 2; },
  /** a aresta i deslocada d para a direita do sentido dos vértices */
  _aresta(r, i, d) { const a = r[i], b = r[(i + 1) % r.length], L = this._d(a, b), n = [(b[1] - a[1]) / L * d, (a[0] - b[0]) / L * d]; return { a: [a[0] + n[0], a[1] + n[1]], b: [b[0] + n[0], b[1] + n[1]], u: [b[0] - a[0], b[1] - a[1]] }; },
  /** confere o resultado: nenhum lado some, inverte ou cruza outro */
  _confere(r, n, fechado) {
    const N = r.length, L = fechado ? N : N - 1, E = k => ({ a: n[k], b: n[(k + 1) % N] }), ruim = () => { throw new Error('Deslocamento grande demais para esta feição: um dos lados sumiria ou cruzaria outro.'); };
    for (let k = 0; k < L; k++) {
      const v = E(k), o = r[(k + 1) % N]; if (((v.b[0] - v.a[0]) * (o[0] - r[k][0]) + (v.b[1] - v.a[1]) * (o[1] - r[k][1])) / this._d(o, r[k]) < 0.001) ruim();          // lado de menos de 1 mm
      for (let q = k + 2; q < L; q++) { if (fechado && k === 0 && q === N - 1) continue; const w = E(q), c = this._cruza(v.a, [v.b[0] - v.a[0], v.b[1] - v.a[1]], w.a, [w.b[0] - w.a[0], w.b[1] - w.a[1]]); if (c && c.s >= 0 && c.s <= 1 && c.t >= 0 && c.t <= 1) ruim(); }
    }
    return n;
  },
  /** r: vértices (no polígono, sem repetir o primeiro). Desloca a aresta i em paralelo; d positivo: para fora do polígono, ou para a direita da linha */
  moverAresta(r, i, d, fechado) {
    const N = r.length, s = this._aresta(r, i, fechado && this.area(r) < 0 ? -d : d), n = r.map(p => p.slice(0, 2));
    const desliza = (p, viz, q) => {          // o vértice anda pela direção do lado vizinho; sem vizinho, ou com ele alinhado, vai na perpendicular
      if (!viz) return q;
      const v = [p[0] - viz[0], p[1] - viz[1]], sen = Math.abs(v[0] * s.u[1] - v[1] * s.u[0]) / (Math.hypot(...v) * Math.hypot(...s.u)), c = sen > 0.02 && this._cruza(viz, v, s.a, s.u);
      return c ? c.p : q;
    };
    const k = (i + 1) % N; n[i] = desliza(r[i], fechado || i > 0 ? r[(i + N - 1) % N] : null, s.a); n[k] = desliza(r[k], fechado || k < N - 1 ? r[(k + 1) % N] : null, s.b);
    return this._confere(r, n, fechado);
  },
  /** o polígono com todos os lados deslocados d (positivo: para fora), com os cantos vivos */
  recuar(r, d) {
    const N = r.length, D = this.area(r) < 0 ? -d : d, es = r.map((_, i) => this._aresta(r, i, D));
    return this._confere(r, r.map((_, i) => { const a = es[(i + N - 1) % N], b = es[i], sen = Math.abs(a.u[0] * b.u[1] - a.u[1] * b.u[0]) / (Math.hypot(...a.u) * Math.hypot(...b.u)), c = sen > 1e-4 && this._cruza(a.a, a.u, b.a, b.u); return c ? c.p : b.a; }), true);
  },
  /** a aresta i com o comprimento c: anda só a ponta escolhida ('a' ou 'b') */
  medirAresta(r, i, c, ponta) {
    const n = r.map(p => p.slice(0, 2)), k = (i + 1) % r.length, a = r[i], b = r[k], f = c / this._d(a, b);
    if (ponta === 'a') n[i] = [b[0] + (a[0] - b[0]) * f, b[1] + (a[1] - b[1]) * f]; else n[k] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    return n;
  },
  /** o trecho entre dois pontos da feição, A e B = { i: aresta, t: fração dela }, no sentido de A para B; no polígono, o mais curto, ou o outro */
  trecho(r, A, B, fechado, outro) {
    const N = r.length, em = q => { const a = r[q.i], b = r[(q.i + 1) % N]; return [a[0] + (b[0] - a[0]) * q.t, a[1] + (b[1] - a[1]) * q.t]; };
    const vai = (a, b) => {          // no sentido dos vértices
      const x = a.i + a.t; let y = b.i + b.t; if (y < x) y += N; const o = [em(a)];
      for (let k = Math.floor(x) + 1; k < y; k++) o.push(r[k % N].slice(0, 2)); o.push(em(b));
      return o.filter((p, k) => !k || this._d(p, o[k - 1]) > 1e-6);
    };
    const comp = o => o.slice(1).reduce((s, p, k) => s + this._d(p, o[k]), 0);
    if (this._d(em(A), em(B)) < 1e-6) throw new Error('Os dois pontos ficaram no mesmo lugar.');
    if (!fechado) return A.i + A.t <= B.i + B.t ? vai(A, B) : vai(B, A).reverse();
    const a = vai(A, B), b = vai(B, A).reverse(), curto = comp(a) <= comp(b);
    return curto !== !!outro ? a : b;
  },
};
window.GeomPrecisao = GeomPrecisao;

Object.assign(EditorMapa, {
  modosEncaixe: { vertice: true, meio: true, intersecao: true, perpendicular: true, aresta: true }, rastrear: true,
  NOMES_ENCAIXE: { vertice: 'vértice', meio: 'meio', intersecao: 'interseção', perpendicular: 'perpendicular', aresta: 'aresta', alinhado: 'alinhado', cruzamento: 'cruzamento' },
  ESPERA_RASTRO: 350,          // ms parado num encaixe para guardar o ponto

  _htmlEncaixe() {
    const cx = (k, on, nome) => '<label><input type="checkbox" data-encaixe="' + k + '"' + (on ? ' checked' : '') + ' onchange="EditorMapa._opEncaixe()"> ' + nome + '</label>';
    return '<div class="edm-linha" id="edp-modos"' + (this.encaixe ? '' : ' hidden') + '>' + Object.keys(this.modosEncaixe).map(k => cx(k, this.modosEncaixe[k], this.NOMES_ENCAIXE[k])).join('') +
      '<label title="Pare o cursor num encaixe para guardar o ponto: depois o cursor se alinha com ele (leste, norte e prolongamento das arestas)"><input type="checkbox" data-encaixe="rastrear"' + (this.rastrear ? ' checked' : '') + ' onchange="EditorMapa._opEncaixe()"> rastrear</label></div>';
  },
  _htmlPrecisao(B, on, V, sel, nPol) {
    return '<h4>Arestas, recuo e beiral</h4><div class="edm-linha">' +
        B('⇕ Arrastar aresta', 'arrastarAresta()', 'Arraste uma aresta do desenho: ela anda em paralelo e os lados vizinhos se ajustam. Com a distância preenchida, basta clicar na aresta', on('aresta')) +
        '<label>ou clique e desloque <input type="text" id="edp-ar" value="' + V('edp-ar', '') + '" placeholder="livre"> m</label></div>' +
      '<div class="edm-linha">' + B('↔ Medida da aresta', 'medirAresta()', 'Clique numa aresta, perto da ponta que deve andar; depois digite a medida', on('medida')) +
        '<label><input type="text" id="edp-med" value="' + V('edp-med', '') + '"' + (this._alvoMedida ? '' : ' disabled') + '> m</label>' + B('Aplicar', 'aplicarMedida()', 'A ponta marcada anda na direção da aresta até a medida digitada', '', !!this._alvoMedida) + '</div>' +
      '<div class="edm-linha"><label>Recuo <input type="text" id="edp-bei" value="' + V('edp-bei', '0,60') + '"> m</label>' +
        B('Para dentro', "recuar('dentro')", 'Encolhe o próprio polígono, com cantos vivos', '', nPol > 0) + B('Para fora', "recuar('fora')", 'Aumenta o próprio polígono, com cantos vivos', '', nPol > 0) +
        B('Recuo em nova feição', "recuar('nova')", 'Cria o polígono recuado para dentro (a parede, a partir do telhado) e mantém o original', '', nPol > 0) +
        B('Faixa do beiral', "recuar('beiral')", 'Cria a faixa entre o polígono e o recuo dele', '', nPol > 0) + '</div>' +
      '<div class="edm-linha">' + B('✂ Copiar trecho', 'copiarTrecho()', 'Dois cliques sobre a mesma feição (do desenho ou de uma camada ligada): o trecho entre eles vira uma linha nova', on('trecho')) +
        '<label><input type="checkbox" id="edp-outro"' + (this._vals['edp-outro'] ? ' checked' : '') + '> pelo caminho mais longo</label></div>' +
      '<div class="edm-linha">' + B('∥ Guia a distância', 'guiaDistancia()', 'Clique ao lado de um segmento: a guia sai paralela a ele, à distância digitada, do lado do clique', on('guiaDist')) +
        '<label><input type="text" id="edp-gd" value="' + V('edp-gd', '5') + '"> m</label></div>';
  },

  /* ── encaixe e rastreamento ─────────────────────────────────────────── */
  /** as camadas com feições que estão no mapa, menos o que é só apoio da tela */
  _camadasVetor(m) { const o = []; m.eachLayer(l => { if ((l instanceof L.Polyline || l instanceof L.CircleMarker) && l.feature && l.feature.geometry) o.push(l); }); return o; },
  /** o encaixe para o lugar `ll`: { ll, tipo, segs } ou nulo. camadas: onde procurar; ultimo: o último vértice posto */
  _alvo(ll, camadas, ultimo) {
    const m = this._map, z = m.getZoom(), P = x => { const p = m.project(x, z); return [p.x, p.y]; }, p = P(ll), t = this.tolEncaixe + 2, segs = [], pontos = [];
    const caixa = L.latLngBounds(m.unproject([p[0] - t, p[1] + t], z), m.unproject([p[0] + t, p[1] - t], z));
    const linha = (v, fechada) => { if (Array.isArray(v[0])) return v.forEach(x => linha(x, fechada)); const q = v.map(P); q.forEach((b, i) => { const a = i ? q[i - 1] : fechada && q[q.length - 1]; if (a) segs.push({ a, b }); }); };
    camadas.forEach(l => {
      if (l.options.rotulo) return;
      if (l instanceof L.Polyline) { if (l.getBounds().isValid() && caixa.intersects(l.getBounds())) linha(l.getLatLngs(), l instanceof L.Polygon); }
      else if (l.getLatLng && caixa.contains(l.getLatLng())) pontos.push(P(l.getLatLng()));
    });
    const r = GeomPrecisao.alvo(p, segs, { tol: this.tolEncaixe, modos: this.modosEncaixe, pontos, ultimo: ultimo && P(ultimo), rastros: this.rastrear ? this._rastros(P, ultimo) : [] });
    return r && { ll: m.unproject(r.p, z), tipo: r.tipo, segs: r.segs };
  },
  /** os pontos guardados e o último vértice, com as direções leste e norte do plano UTM naquele lugar (e a das arestas do ponto) */
  _rastros(P, ultimo) {
    if (!window.proj4) return [];
    return (this._rastro || []).concat(ultimo ? [{ ll: ultimo, dirs: [] }] : []).map(r => {
      const u = this._utmFuso(Math.floor((r.ll.lng + 180) / 6) + 1), c = u.ida([r.ll.lng, r.ll.lat]), p = P(r.ll), dir = (x, y) => { const k = u.volta([c[0] + x, c[1] + y]), q = P(L.latLng(k[1], k[0])); return [q[0] - p[0], q[1] - p[1]]; };
      return { p, dirs: [dir(100, 0), dir(0, 100)].concat(r.dirs) };
    });
  },
  /** mostra o encaixe ao lado do cursor e, parado nele, guarda o ponto para o rastreamento */
  _mostrarAlvo(a) {
    const m = this._map; this._indic = this._indic || L.layerGroup(); this._indic.clearLayers(); clearTimeout(this._tRastro);
    if (!m.hasLayer(this._indic)) this._indic.addTo(m);
    const sinal = (ll, cor) => L.circleMarker(ll, { radius: 5, color: cor, weight: 2, fill: false, interactive: false, pmIgnore: true, snapIgnore: true }).addTo(this._indic);
    (this._rastro || []).forEach(r => sinal(r.ll, '#2e7d32'));
    if (!a) return;
    sinal(a.ll, '#d81b60'); L.marker(a.ll, { interactive: false, pmIgnore: true, snapIgnore: true, icon: L.divIcon({ className: 'edp-encaixe', iconSize: null, html: this.NOMES_ENCAIXE[a.tipo] }) }).addTo(this._indic);
    if (this.rastrear && a.segs && a.tipo !== 'aresta') this._tRastro = setTimeout(() => {
      this._rastro = (this._rastro || []).filter(r => !r.ll.equals(a.ll)).concat([{ ll: a.ll, dirs: a.segs.map(s => [s.b[0] - s.a[0], s.b[1] - s.a[1]]) }]).slice(-3); sinal(a.ll, '#2e7d32');
    }, this.ESPERA_RASTRO);
  },
  _apagarAlvo() { clearTimeout(this._tRastro); this._rastro = []; if (this._indic) this._indic.remove(); },
  _alvoCaptura(ll) { const c = this._cap, v = c && c.pts && c.pts.length ? c.pts[c.pts.length - 1] : null; return this.encaixe ? this._alvo(ll, this._camadasVetor(this._map), v) : null; },
  _encaixar(ll) { const a = this._alvoCaptura(ll); return a ? a.ll : ll; },

  /* ── arestas ────────────────────────────────────────────────────────── */
  /** as sequências de vértices de uma geometria: { pai, k, fechado }, em que pai[k] é a lista de coordenadas */
  _seqs(g) {
    const o = [], poe = (pai, fechado) => pai.forEach((_, k) => o.push({ pai, k, fechado }));
    if (g.type === 'LineString') o.push({ pai: g, k: 'coordinates', fechado: false }); else if (g.type === 'MultiLineString') poe(g.coordinates, false);
    else if (g.type === 'Polygon') poe(g.coordinates, true); else if (g.type === 'MultiPolygon') g.coordinates.forEach(p => poe(p, true));
    return o;
  },
  /** a aresta mais perto de ll, até `px` pixels, entre as camadas: { l, g (cópia da geometria), q (a sequência), i, t (fração), r (vértices no plano UTM), u } */
  _arestaEm(ll, camadas, px) {
    const u = this._utmFuso(Math.floor((ll.lng + 180) / 6) + 1), p = u.ida([ll.lng, ll.lat]); let m = null;
    camadas.forEach(l => {
      if (!(l instanceof L.Polyline)) return;
      const g = l.toGeoJSON(10).geometry;
      this._seqs(g).forEach(q => {
        const r = q.pai[q.k].map(c => u.ida(c)); if (q.fechado) r.pop();
        for (let i = 0; i < (q.fechado ? r.length : r.length - 1); i++) {
          const a = r[i], b = r[(i + 1) % r.length], f = GeomPrecisao._pe(p, { a, b }), t = Math.max(0, Math.min(1, f.t)), d = GeomPrecisao._d(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
          if (!m || d < m.d) m = { l, g, q, i, t, r, u, d };
        }
      });
    });
    return m && m.d <= px * this._mPorPx() ? m : null;
  },
  /** a geometria com os vértices novos na sequência da aresta */
  _comVertices(x, n) { const c = n.map(p => x.u.volta(p)); x.q.pai[x.q.k] = x.q.fechado ? c.concat([c[0]]) : c; return x.g; },
  /** troca a geometria de uma feição do desenho, com os atributos e a seleção dela */
  _trocar(l, g) {
    const sel = this._sel.delete(L.stamp(l)), f = { type: 'Feature', properties: Object.assign({}, l.feature.properties), geometry: g }; this._fg.removeLayer(l);
    const antes = new Set(this._fg.getLayers()); this._fg.addData(f); const n = this._fg.getLayers().find(x => !antes.has(x)); if (sel) this._sel.add(L.stamp(n));
    this._realcar(); this._registrar(); this._desenhar(); return n;
  },
  _editaveis() { const s = this._selecionadas(); return (s.length ? s : this._fg.getLayers()).filter(l => !(l.feature.properties || {}).guia); },

  /** ferramenta em que o botão é apertado, arrastado e solto sobre o mapa; serve para mouse e toque */
  async arrastarAresta() {
    if (this._modoCurva === 'aresta') return this._pararCaptura(true);
    if (this._modo) this._encerrarModo(true);
    this._pararCaptura(); await this._utm(this._map.getCenter().lng);
    const m = this._map, alvoEl = m.getContainer(), marcas = L.layerGroup().addTo(m); let x = null, d = 0, erro = null, nova = null;
    const calcula = v => { d = v; erro = nova = null; try { nova = GeomPrecisao.moverAresta(x.r, x.i, v, x.q.fechado); } catch (e) { erro = e.message; } };
    const aperta = ev => {
      if (x || ev.button || ev.target.closest('.edm-painel,.leaflet-control')) return;
      x = this._arestaEm(m.mouseEventToLatLng(ev), this._editaveis(), Math.max(12, this.tolEncaixe)); if (!x) return this._status('Aperte sobre uma aresta do desenho.', true);
      ev.preventDefault(); m.dragging.disable(); d = 0; nova = null;
    };
    const anda = ev => {
      if (!x) return;
      const c = m.mouseEventToLatLng(ev), s = this.encaixe && this._alvo(c, this._camadasVetor(m).filter(l => l !== x.l)), ll = s ? s.ll : c; this._mostrarAlvo(s || null);
      const a = x.r[x.i], b = x.r[(x.i + 1) % x.r.length], p = x.u.ida([ll.lng, ll.lat]), lado = ((b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1])) / GeomPrecisao._d(a, b);
      calcula(x.q.fechado && GeomPrecisao.area(x.r) < 0 ? -lado : lado); marcas.clearLayers();
      if (nova) { const v = nova.map(q => x.u.volta(q)).map(q => [q[1], q[0]]); L.polyline(x.q.fechado ? v.concat([v[0]]) : v, { color: '#0d47a1', weight: 2, dashArray: '5 5', interactive: false }).addTo(marcas); }
      this._status(erro || 'Deslocamento: ' + this.num(d, 2) + ' m' + (x.q.fechado ? (d < 0 ? ' (para dentro)' : ' (para fora)') : '') + '. Solte para gravar.', !!erro);
    };
    const solta = () => {
      if (!x) return;
      const y = x; m.dragging.enable(); marcas.clearLayers(); this._mostrarAlvo(null);
      if (Math.abs(d) < 0.005) { const v = this._n('edp-ar', 0); if (!v) { x = null; return this._status(v === 0 ? 'Arraste a aresta, ou preencha a distância e clique nela.' : 'A distância não é um número.', true); } calcula(v); }
      const n = nova, de = d, e = erro; x = null;
      if (e) return this._status(e, true);
      this._trocar(y.l, this._comVertices(y, n)); this._status('Aresta deslocada ' + this.num(Math.abs(de), 2) + ' m' + (y.q.fechado ? (de < 0 ? ' para dentro.' : ' para fora.') : '.'));
    };
    const larga = () => { if (x) { x = null; m.dragging.enable(); marcas.clearLayers(); } }, tecla = e => { if (e.key === 'Escape') this._pararCaptura(true); }, toque = alvoEl.style.touchAction;
    const liga = f => { alvoEl[f]('pointerdown', aperta, true); window[f]('pointermove', anda); window[f]('pointerup', solta); window[f]('pointercancel', larga); };
    liga('addEventListener'); document.addEventListener('keydown', tecla, true); alvoEl.style.cursor = 'move'; alvoEl.style.touchAction = 'none';
    if (window.CadastroMapa) CadastroMapa._captura = true;
    this._cap = { clique() {}, tecla, marcas, fim() { liga('removeEventListener'); larga(); alvoEl.style.touchAction = toque; } }; this._modoCurva = 'aresta';
    this._status('Aperte sobre uma aresta e arraste. Esc termina.'); this._desenhar();
  },
  async medirAresta() {
    this._limparMedida(); await this._utm(this._map.getCenter().lng);
    this._capturar('medida', 1, () => 'Clique numa aresta do desenho, perto da ponta que deve andar.', async pts => {
      const x = this._arestaEm(pts[0], this._editaveis(), Math.max(12, this.tolEncaixe)); if (!x) throw new Error('Não há aresta do desenho nesse ponto.');
      this._marcarMedida(x, x.t < 0.5 ? 'a' : 'b'); this._status('Aresta de ' + this.num(this._alvoMedida.c, 3) + ' m. Digite a medida e clique em Aplicar: anda a ponta marcada.');
    }, true);
  },
  _marcarMedida(x, ponta) {
    const a = x.r[x.i], b = x.r[(x.i + 1) % x.r.length], ll = p => { const c = x.u.volta(p); return [c[1], c[0]]; }; this._limparMedida();
    const marca = L.layerGroup([L.polyline([ll(a), ll(b)], { color: '#d81b60', weight: 4, interactive: false, pmIgnore: true }), L.circleMarker(ll(ponta === 'a' ? a : b), { radius: 7, color: '#d81b60', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false, pmIgnore: true })]).addTo(this._map);
    this._alvoMedida = { x, ponta, marca, c: GeomPrecisao._d(a, b) }; delete this._vals['edp-med']; const e = document.getElementById('edp-med'); if (e) e.removeAttribute('id'); this._vals['edp-med'] = this._alvoMedida.c.toFixed(3).replace('.', ','); this._desenhar();
  },
  _limparMedida() { if (this._alvoMedida) { this._alvoMedida.marca.remove(); this._alvoMedida = null; } },
  aplicarMedida() {
    const A = this._alvoMedida, c = this._n('edp-med', NaN); if (!A) return;
    if (!(c >= 0.01)) return this._status('Informe a medida em metros (pelo menos 0,01).', true);
    if (!this._fg.hasLayer(A.x.l)) { this._limparMedida(); this._desenhar(); return this._status('A feição mudou: escolha a aresta de novo.', true); }
    const x = A.x, n = GeomPrecisao.medirAresta(x.r, x.i, c, A.ponta), l = this._trocar(x.l, this._comVertices(x, n));
    this._marcarMedida(Object.assign({}, x, { l, r: n }), A.ponta); this._status('Aresta com ' + this.num(c, 3) + ' m.');
  },

  /* ── recuo e beiral ─────────────────────────────────────────────────── */
  async recuar(como) {
    const v = this._n('edp-bei', NaN), sel = this._selecionadas().filter(l => this._tipo(l) === 'poligono'); if (!(v > 0)) return this._status('Informe o recuo em metros (maior que zero).', true);
    if (!sel.length) return this._status('Selecione um polígono.', true);
    const u = await this._utm(this._lonDe(sel[0])), d = como === 'fora' ? v : -v, feitas = [];
    try {
      sel.forEach(l => {
        const g = l.toGeoJSON(10).geometry, orig = JSON.parse(JSON.stringify(g));
        // o contorno anda d para fora; os vazios, d para dentro deles
        const anel = (c, k) => { const n = GeomPrecisao.recuar(c.slice(0, -1).map(x => u.ida(x)), k ? -d : d).map(x => u.volta(x)); return n.concat([n[0]]); };
        g.coordinates = g.type === 'Polygon' ? g.coordinates.map(anel) : g.coordinates.map(p => p.map(anel)); feitas.push({ l, g, orig });
      });
    } catch (e) { return this._status(e.message, true); }
    const m = this.num(v, 2) + ' m', s = feitas.length === 1 ? '' : 's';
    if (como === 'dentro' || como === 'fora') { feitas.forEach(f => this._trocar(f.l, f.g)); return this._status('Polígono' + s + ' com ' + m + ' de recuo para ' + como + '.'); }
    this._sel.clear();
    this._incluir(feitas.map(f => ({ type: 'Feature', properties: { origem: (como === 'nova' ? 'recuo de ' : 'beiral de ') + m }, geometry: como === 'nova' ? f.g : turf.difference(turf.featureCollection([turf.feature(f.orig), turf.feature(f.g)])).geometry })), true);
    this._status((como === 'nova' ? 'Recuo' : 'Faixa do beiral') + ' de ' + m + ' em nova feição.');
  },

  /* ── trecho e guia a distância ──────────────────────────────────────── */
  async copiarTrecho() {
    await this._utm(this._map.getCenter().lng); const outro = !!(document.getElementById('edp-outro') || {}).checked;
    this._capturar('trecho', 2, k => ['Copiar trecho: clique o início, sobre a feição.', 'Clique o fim, sobre a mesma feição.'][k], async pts => {
      const s = this._selecionadas(), onde = s.length ? s : this._camadasVetor(this._map), px = Math.max(12, this.tolEncaixe), A = this._arestaEm(pts[0], onde, px), B = A && this._arestaEm(pts[1], [A.l], px);
      if (!A || !B || A.q.k !== B.q.k || A.r.length !== B.r.length) throw new Error('Os dois cliques precisam ser sobre o contorno da mesma feição.');
      const t = GeomPrecisao.trecho(A.r, A, B, A.q.fechado, outro), c = t.slice(1).reduce((n, p, i) => n + GeomPrecisao._d(p, t[i]), 0);
      this._sel.clear(); this._incluir([this._linha(A.u, t, { origem: 'trecho copiado' })], true); this._status('Trecho copiado: ' + this.num(c, 2) + ' m.');
    }, true);
  },
  async guiaDistancia() {
    const v = this._n('edp-gd', NaN); if (!(v > 0)) return this._status('Informe a distância da guia, em metros (maior que zero).', true);
    await this._utm(this._map.getCenter().lng);
    this._capturar('guiaDist', 1, () => 'Clique ao lado do segmento: a guia sai a ' + this.num(v, 2) + ' m dele, desse lado.', async pts => {
      const s = this._selecionadas(), x = this._arestaEm(pts[0], s.length ? s : this._camadasVetor(this._map), Infinity); if (!x) throw new Error('Não há segmento de referência: selecione uma linha ou polígono, ou ligue os lotes.');
      const a = x.r[x.i], b = x.r[(x.i + 1) % x.r.length], p = x.u.ida([pts[0].lng, pts[0].lat]), lado = (b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1]) < 0 ? -1 : 1, e = GeomPrecisao._aresta([a, b], 0, lado * v);
      this._incluir([this._guiaPor(x.u, e.a, Math.atan2(e.u[1], e.u[0]), 'guia paralela a ' + this.num(v, 2) + ' m')], false); this._status('Guia criada a ' + this.num(v, 2) + ' m do segmento.');
    }, true);
  },
});

/* o encaixe do Leaflet-Geoman, enquanto uma ferramenta do editor está em uso, passa a ser o de cima; nas demais telas nada muda */
if (window.L && L.PM) [L.PM.Draw, L.PM.Edit].forEach(C => {
  const antes = C.prototype._calcClosestLayer; if (!antes) return;
  C.prototype._calcClosestLayer = function (latlng, layers) {
    const E = EditorMapa; if (!E._modo) return antes.call(this, latlng, layers);
    const v = this._layer && this._layer.getLatLngs && this.enabled && this instanceof L.PM.Draw ? this._layer.getLatLngs() : [], a = E._alvo(latlng, layers.filter(l => l !== this._layer), v.length && v[v.length - 1].lat != null ? v[v.length - 1] : null);
    E._mostrarAlvo(a);
    return a ? { latlng: a.ll, distance: 0, layer: L.circleMarker(a.ll) } : { latlng, distance: Infinity, layer: L.circleMarker(latlng) };
  };
});

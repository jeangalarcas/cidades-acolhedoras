/* SGA — editor: curvas, arcos, linhas guia e desenho ortogonal
 *
 * Complementa o EditorMapa (mesma camada "Desenho"). Tudo é calculado no plano UTM do fuso do lugar e só então
 * volta para graus, de modo que raios, ângulos e esquadros valem em metros.
 *   • arco por três pontos; arco por dois pontos e raio; curva de Bézier com 3 ou 4 pontos de controle;
 *   • linhas guia (tracejadas, só de apoio): por dois pontos, por um ponto e um azimute (0°, 45°, 90° ou digitado),
 *     paralela ou ortogonal ao segmento mais próximo de uma feição; servem de alvo para o encaixe;
 *   • desenho ortogonal: linha ou polígono em que cada lado fica a 90° (ou 45°) do primeiro, com comprimento opcional digitado.
 * As curvas viram linhas de muitos vértices (flecha máxima de 2 cm), que é como o cadastro e o DXF as guardam.
 */
const GeomCurvas = {
  FLECHA: 0.02,
  _varrer(c, r, a0, varredura) {                       // pontos do arco, do ângulo a0 por "varredura" radianos (sinal = sentido)
    const passo = 2 * Math.acos(Math.max(-1, 1 - this.FLECHA / r)), n = Math.min(720, Math.max(8, Math.ceil(Math.abs(varredura) / (passo || 0.01))));
    return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + varredura * i / n; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]; });
  },
  /** arco que sai de p1, passa por p2 e chega em p3 → { pontos, centro, raio, varredura } */
  arco3(p1, p2, p3) {
    const ax = p1[0], ay = p1[1], bx = p2[0] - ax, by = p2[1] - ay, cx = p3[0] - ax, cy = p3[1] - ay, d = 2 * (bx * cy - by * cx);
    if (Math.abs(d) < 1e-9 * (Math.hypot(bx, by) * Math.hypot(cx, cy) || 1)) throw new Error('Os três pontos estão alinhados: não definem um arco.');
    const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
    const c = [ax + ux, ay + uy], r = Math.hypot(ux, uy), ang = p => Math.atan2(p[1] - c[1], p[0] - c[0]), T = 2 * Math.PI, pos = x => ((x % T) + T) % T;
    const a1 = ang(p1), d12 = pos(ang(p2) - a1), d13 = pos(ang(p3) - a1), varredura = d12 <= d13 ? d13 : d13 - T;
    const pontos = this._varrer(c, r, a1, varredura); pontos[0] = p1.slice(0, 2); pontos[pontos.length - 1] = p3.slice(0, 2);
    return { pontos, centro: c, raio: r, varredura };
  },
  /** arco menor de p1 a p2 com raio r; lado = +1 centro à esquerda de p1→p2, −1 à direita */
  arco2r(p1, p2, r, lado) {
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1], d = Math.hypot(dx, dy);
    if (!(d > 0)) throw new Error('Os dois pontos coincidem.');
    if (!(r >= d / 2 - 1e-9)) throw new Error('O raio precisa ser de pelo menos ' + (d / 2).toFixed(2).replace('.', ',') + ' m (metade da distância entre os pontos).');
    const h = Math.sqrt(Math.max(0, r * r - d * d / 4)), s = lado < 0 ? -1 : 1, c = [(p1[0] + p2[0]) / 2 - s * h * dy / d, (p1[1] + p2[1]) / 2 + s * h * dx / d];
    const a1 = Math.atan2(p1[1] - c[1], p1[0] - c[0]); let v = Math.atan2(p2[1] - c[1], p2[0] - c[0]) - a1;
    while (v > Math.PI) v -= 2 * Math.PI; while (v <= -Math.PI) v += 2 * Math.PI;
    const pontos = this._varrer(c, r, a1, v); pontos[0] = p1.slice(0, 2); pontos[pontos.length - 1] = p2.slice(0, 2);
    return { pontos, centro: c, raio: r, varredura: v };
  },
  /** Bézier quadrática (3 pontos) ou cúbica (4): o primeiro e o último são as pontas, os do meio puxam a curva */
  bezier(P, n) {
    if (P.length !== 3 && P.length !== 4) throw new Error('A curva de Bézier usa 3 ou 4 pontos.');
    n = n || 64;
    return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t;
      const w = P.length === 3 ? [u * u, 2 * u * t, t * t] : [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      return [P.reduce((s, p, k) => s + w[k] * p[0], 0), P.reduce((s, p, k) => s + w[k] * p[1], 0)]; });
  },
  /** ponto mais próximo de p na direção permitida a partir de "de": múltiplos de passoGraus em relação ao ângulo base (rad) */
  restringir(de, baseRad, p, passoGraus, comprimento) {
    const passo = passoGraus * Math.PI / 180, vx = p[0] - de[0], vy = p[1] - de[1];
    const a = baseRad + Math.round((Math.atan2(vy, vx) - baseRad) / passo) * passo, ux = Math.cos(a), uy = Math.sin(a);
    const L = comprimento > 0 ? comprimento : Math.max(0, vx * ux + vy * uy);
    return [de[0] + L * ux, de[1] + L * uy];
  },
  /** segmento [a, b] mais próximo de p entre os anéis/linhas dados → { a, b, dist } */
  segmentoProximo(seqs, p) {
    let m = null;
    seqs.forEach(s => { for (let i = 0; i + 1 < s.length; i++) { const a = s[i], b = s[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (!L2) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)), d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      if (!m || d < m.dist) m = { a, b, dist: d }; } });
    return m;
  },
};
window.GeomCurvas = GeomCurvas;

Object.assign(EditorMapa, {
  GUIA: { color: '#455a64', weight: 1.3, dashArray: '7 6', opacity: 0.95, fillOpacity: 0 },
  ALCANCE_GUIA: 400,                 // metros para cada lado

  _htmlCurvas(B, on, V, sel) {
    const guias = this._guias().length, cap = this._cap;
    return '<h4>Curvas e arcos</h4><div class="edm-linha">' +
        B('◠ Arco 3 pontos', 'arco3()', 'Três cliques: início, um ponto por onde o arco passa e fim', on('arco3')) +
        B('◠ Arco 2 pontos + raio', 'arco2()', 'Dois cliques (início e fim) e o raio digitado ao lado', on('arco2')) +
        B('∿ Bézier', 'bezier()', 'Cliques: início, um ou dois pontos de controle (conforme a opção) e fim', on('bezier')) + '</div>' +
      '<div class="edm-linha"><label>Raio <input type="text" id="edc-raio" value="' + V('edc-raio', '20') + '"> m</label>' +
        '<label><input type="checkbox" id="edc-lado"' + (this._vals['edc-lado'] ? ' checked' : '') + '> centro do outro lado</label>' +
        '<label>Bézier com <select id="edc-bz"><option value="3"' + (String(this._vals['edc-bz']) === '4' ? '' : ' selected') + '>3 pontos</option><option value="4"' + (String(this._vals['edc-bz']) === '4' ? ' selected' : '') + '>4 pontos</option></select></label></div>' +
      '<h4>Linhas guia e desenho ortogonal</h4><div class="edm-linha">' +
        B('┄ Guia por 2 pontos', 'guia2()', 'Linha de apoio que passa pelos dois pontos clicados', on('guia2')) +
        B('┄ Guia por ângulo', 'guiaAngulo()', 'Um clique: linha de apoio no azimute informado, passando pelo ponto', on('guiaAng')) +
        B('∥ Guia paralela', "guiaRelativa('par')", 'Um clique: guia paralela ao segmento mais próximo (da feição selecionada, ou de qualquer uma), passando pelo ponto', on('guiaPar')) +
        B('⊥ Guia ortogonal', "guiaRelativa('ort')", 'Um clique: guia perpendicular ao segmento mais próximo, passando pelo ponto', on('guiaOrt')) +
        B('Apagar guias', 'apagarGuias()', 'Remove todas as linhas guia', '', guias > 0) + '</div>' +
      '<div class="edm-linha"><label>Azimute <input type="text" id="edc-az" value="' + V('edc-az', '0') + '">°</label>' +
        ['0', '45', '90', '135'].map(a => '<button class="edm-b" onclick="document.getElementById(\'edc-az\').value=\'' + a + '\'">' + a + '°</button>').join('') + '</div>' +
      '<div class="edm-linha">' +
        B('⌐ Linha ortogonal', "ortogonal('linha')", 'Cada lado fica em esquadro com o primeiro. Duplo clique (ou Concluir) termina; Esc cancela', on('ortoL')) +
        B('⌐ Polígono ortogonal', "ortogonal('poligono')", 'Cada lado fica em esquadro com o primeiro. Duplo clique (ou Concluir) fecha; Esc cancela', on('ortoP')) +
        (cap && cap.orto ? B('✓ Concluir', 'ortoConcluir()', 'Termina o desenho ortogonal', ' edm-pri') : '') +
        (cap ? B('✕ Cancelar', '_pararCaptura(true)', 'Cancela a ferramenta em uso') : '') + '</div>' +
      '<div class="edm-linha"><label>Ângulos de <select id="edc-passo"><option value="90"' + (String(this._vals['edc-passo']) === '45' ? '' : ' selected') + '>90°</option><option value="45"' + (String(this._vals['edc-passo']) === '45' ? ' selected' : '') + '>45°</option></select></label>' +
        '<label>próximo lado <input type="text" id="edc-len" value="' + V('edc-len', '') + '" placeholder="livre"> m</label></div>';
  },

  _guias() { const g = []; this._fg.eachLayer(l => { if (l.feature && l.feature.properties && l.feature.properties.guia) g.push(l); }); return g; },
  apagarGuias() { const g = this._guias(); g.forEach(l => { this._sel.delete(L.stamp(l)); this._fg.removeLayer(l); }); this._registrar(); this._status(g.length + (g.length === 1 ? ' guia removida.' : ' guias removidas.')); this._desenhar(); },

  /* encaixe simples nos vértices do desenho e dos lotes carregados, dentro da tolerância em pixels do editor */
  _encaixar(ll) {
    if (!this.encaixe) return ll;
    const m = this._map, p0 = m.latLngToContainerPoint(ll); let melhor = null, dm = this.tolEncaixe;
    const ver = l => { const g = l.feature && l.feature.geometry; if (!g) return;
      const anda = c => { if (typeof c[0] === 'number') { const d = p0.distanceTo(m.latLngToContainerPoint([c[1], c[0]])); if (d < dm) { dm = d; melhor = L.latLng(c[1], c[0]); } } else c.forEach(anda); };
      anda(g.coordinates); };
    this._fg.eachLayer(ver);
    const C = window.CadastroMapa; if (C && C._c && C._c.lotes && m.hasLayer(C._c.lotes.camada)) { const b = m.getBounds(); C._c.lotes.camada.eachLayer(l => { if (!l.getBounds || b.intersects(l.getBounds())) ver(l); }); }
    return melhor || ll;
  },
  _pararCaptura(avisar) {
    const c = this._cap; if (!c) return;
    const m = this._map; m.off('click', c.clique); if (c.mover) m.off('mousemove', c.mover); if (c.duplo) m.off('dblclick', c.duplo);
    if (c.tecla) document.removeEventListener('keydown', c.tecla, true);
    m.removeLayer(c.marcas); m.getContainer().style.cursor = '';
    if (c.dcz) m.doubleClickZoom.enable();
    if (window.CadastroMapa) CadastroMapa._captura = null;
    this._cap = null; this._modoCurva = null;
    if (avisar) this._status('Ferramenta cancelada.');
    this._desenhar();
  },
  /** pede n cliques no mapa; dica(k) = texto depois de k pontos; feito(pontos LatLng[]) */
  _capturar(modo, n, dica, feito) {
    if (this._modo) this._encerrarModo(true);
    this._pararCaptura();
    const m = this._map, pts = [], marcas = L.layerGroup().addTo(m);
    if (!m.hasLayer(this._fg)) this._fg.addTo(m);
    const clique = e => {
      const ll = this._encaixar(e.latlng); pts.push(ll);
      setTimeout(() => m.closePopup(), 0);
      L.circleMarker(ll, { radius: 4, color: '#0d47a1', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(marcas);
      if (pts.length >= n) { this._pararCaptura(); Promise.resolve(feito(pts)).catch(e2 => this._status(e2.message, true)); }
      else this._status(dica(pts.length));
    };
    const tecla = e => { if (e.key === 'Escape') this._pararCaptura(true); };
    m.on('click', clique); document.addEventListener('keydown', tecla, true);
    m.getContainer().style.cursor = 'crosshair';
    if (window.CadastroMapa) CadastroMapa._captura = true;        // clique sobre um lote não abre a ficha durante a ferramenta
    this._cap = { clique, tecla, marcas, pts }; this._modoCurva = modo;
    this._status(dica(0)); this._desenhar();
  },
  async _planoDe(pts) { const u = await this._utm(pts[0].lng); return { u, xy: pts.map(p => u.ida([p.lng, p.lat])) }; },
  _linha(u, xy, props) { return { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: xy.map(p => u.volta(p)) } }; },

  arco3() {
    this._capturar('arco3', 3, k => ['Arco: clique o ponto inicial.', 'Arco: clique um ponto por onde ele passa.', 'Arco: clique o ponto final.'][k], async pts => {
      const { u, xy } = await this._planoDe(pts), a = GeomCurvas.arco3(xy[0], xy[1], xy[2]);
      this._sel.clear(); this._incluir([this._linha(u, a.pontos, { origem: 'arco por 3 pontos', raio_m: +a.raio.toFixed(3) })], true);
      this._status('Arco criado: raio ' + this.num(a.raio, 2) + ' m, desenvolvimento ' + this.num(Math.abs(a.varredura) * a.raio, 2) + ' m.');
    });
  },
  arco2() {
    const r = this._n('edc-raio', NaN), lado = (document.getElementById('edc-lado') || {}).checked ? -1 : 1;
    if (!Number.isFinite(r) || r <= 0) return this._status('Informe o raio do arco, em metros.', true);
    this._capturar('arco2', 2, k => ['Arco de raio ' + this.num(r, 2) + ' m: clique o ponto inicial.', 'Clique o ponto final.'][k], async pts => {
      const { u, xy } = await this._planoDe(pts), a = GeomCurvas.arco2r(xy[0], xy[1], r, lado);
      this._sel.clear(); this._incluir([this._linha(u, a.pontos, { origem: 'arco por 2 pontos e raio', raio_m: +r.toFixed(3) })], true);
      this._status('Arco criado: raio ' + this.num(r, 2) + ' m, desenvolvimento ' + this.num(Math.abs(a.varredura) * r, 2) + ' m.');
    });
  },
  bezier() {
    const n = String((document.getElementById('edc-bz') || {}).value) === '4' ? 4 : 3;
    this._capturar('bezier', n, k => (k === 0 ? 'Bézier: clique o ponto inicial.' : k === n - 1 ? 'Clique o ponto final.' : 'Clique o ponto de controle ' + k + (n === 4 ? ' de 2' : '') + '.'), async pts => {
      const { u, xy } = await this._planoDe(pts), c = GeomCurvas.bezier(xy);
      let comp = 0; for (let i = 1; i < c.length; i++) comp += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
      this._sel.clear(); this._incluir([this._linha(u, c, { origem: 'curva de Bézier (' + n + ' pontos)' })], true);
      this._status('Curva criada: comprimento ' + this.num(comp, 2) + ' m.');
    });
  },

  _guiaPor(u, p, ang, origem) {
    const A = this.ALCANCE_GUIA, d = [Math.cos(ang), Math.sin(ang)];
    return this._linha(u, [[p[0] - A * d[0], p[1] - A * d[1]], [p[0], p[1]], [p[0] + A * d[0], p[1] + A * d[1]]], { guia: true, origem });
  },
  guia2() {
    this._capturar('guia2', 2, k => ['Guia: clique o primeiro ponto.', 'Clique o segundo ponto.'][k], async pts => {
      const { u, xy } = await this._planoDe(pts);
      if (Math.hypot(xy[1][0] - xy[0][0], xy[1][1] - xy[0][1]) < 1e-6) throw new Error('Os dois pontos coincidem.');
      this._incluir([this._guiaPor(u, xy[0], Math.atan2(xy[1][1] - xy[0][1], xy[1][0] - xy[0][0]), 'guia por 2 pontos')], false); this._status('Guia criada.');
    });
  },
  guiaAngulo() {
    const az = this._n('edc-az', NaN);
    if (!Number.isFinite(az)) return this._status('Informe o azimute da guia, em graus.', true);
    this._capturar('guiaAng', 1, () => 'Guia no azimute ' + this.num(az, 2) + '°: clique o ponto por onde ela passa.', async pts => {
      const { u, xy } = await this._planoDe(pts);
      this._incluir([this._guiaPor(u, xy[0], Math.PI / 2 - az * Math.PI / 180, 'guia no azimute ' + az + '°')], false); this._status('Guia criada no azimute ' + this.num(az, 2) + '°.');   // azimute: a partir do norte, sentido horário
    });
  },
  guiaRelativa(tipo) {
    this._capturar(tipo === 'par' ? 'guiaPar' : 'guiaOrt', 1, () => 'Clique o ponto por onde a guia ' + (tipo === 'par' ? 'paralela' : 'ortogonal') + ' passa (perto do segmento de referência).', async pts => {
      const { u, xy } = await this._planoDe(pts), sel = this._selecionadas(), seqs = [];
      const junta = l => this._aneis(l.toGeoJSON(10).geometry).forEach(s => seqs.push(s.map(c => u.ida(c))));
      if (sel.length) sel.forEach(junta);
      else { this._fg.eachLayer(junta);
             const C = window.CadastroMapa, b = this._map.getBounds(); if (C && C._c && C._c.lotes && this._map.hasLayer(C._c.lotes.camada)) C._c.lotes.camada.eachLayer(l => { if (b.intersects(l.getBounds())) junta(l); }); }
      const s = GeomCurvas.segmentoProximo(seqs, xy[0]);
      if (!s) throw new Error('Não há segmento de referência: selecione uma linha ou polígono, ou ligue os lotes.');
      const ang = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) + (tipo === 'par' ? 0 : Math.PI / 2);
      this._incluir([this._guiaPor(u, xy[0], ang, tipo === 'par' ? 'guia paralela' : 'guia ortogonal')], false);
      this._status('Guia ' + (tipo === 'par' ? 'paralela' : 'ortogonal') + ' criada (referência a ' + this.num(s.dist, 2) + ' m do ponto).');
    });
  },

  /* desenho ortogonal: o primeiro lado é livre e define o eixo; os demais ficam em múltiplos de 90° (ou 45°) dele */
  async ortogonal(tipo) {
    if (this._modo) this._encerrarModo(true);
    this._pararCaptura();
    const m = this._map, marcas = L.layerGroup().addTo(m), u = await this._utm(m.getCenter().lng), xy = [];
    if (!m.hasLayer(this._fg)) this._fg.addTo(m);
    const previa = L.polyline([], { color: '#0d47a1', weight: 2, dashArray: '5 5', interactive: false }).addTo(marcas);
    const passo = () => (String((document.getElementById('edc-passo') || {}).value) === '45' ? 45 : 90);
    const alvo = ll => {                                   // posição do próximo vértice, já restrita
      const p = u.ida([ll.lng, ll.lat]), len = this._n('edc-len', 0);
      if (xy.length === 0) return p;
      if (xy.length === 1) { if (len > 0) { const a = Math.atan2(p[1] - xy[0][1], p[0] - xy[0][0]); return [xy[0][0] + len * Math.cos(a), xy[0][1] + len * Math.sin(a)]; } return p; }
      return GeomCurvas.restringir(xy[xy.length - 1], Math.atan2(xy[1][1] - xy[0][1], xy[1][0] - xy[0][0]), p, passo(), len > 0 ? len : 0);
    };
    const ll2 = p => { const c = u.volta(p); return L.latLng(c[1], c[0]); };
    const clique = e => {
      const p = alvo(xy.length < 2 ? this._encaixar(e.latlng) : e.latlng);
      setTimeout(() => m.closePopup(), 0);
      if (xy.length && Math.hypot(p[0] - xy[xy.length - 1][0], p[1] - xy[xy.length - 1][1]) < 0.005) return;     // clique repetido (o segundo do duplo clique)
      xy.push(p); L.circleMarker(ll2(p), { radius: 4, color: '#0d47a1', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(marcas);
      const campo = document.getElementById('edc-len'); if (campo && campo.value) { campo.value = ''; this._vals['edc-len'] = ''; }
      this._status(xy.length === 1 ? 'Clique o segundo ponto: ele define a direção do primeiro lado.' : xy.length + ' vértices. Continue clicando; duplo clique ou Concluir termina.');
    };
    const mover = e => { if (xy.length) previa.setLatLngs(xy.map(ll2).concat([ll2(alvo(e.latlng))])); };
    const duplo = e => { L.DomEvent.stop(e); this.ortoConcluir(); };
    const tecla = e => { if (e.key === 'Escape') this._pararCaptura(true); else if (e.key === 'Enter' && document.activeElement && document.activeElement.id !== 'edc-len') this.ortoConcluir(); };
    const dcz = m.doubleClickZoom.enabled(); if (dcz) m.doubleClickZoom.disable();
    m.on('click', clique); m.on('mousemove', mover); m.on('dblclick', duplo); document.addEventListener('keydown', tecla, true);
    m.getContainer().style.cursor = 'crosshair';
    if (window.CadastroMapa) CadastroMapa._captura = true;
    this._cap = { clique, mover, duplo, tecla, marcas, dcz, orto: { tipo, xy, u } }; this._modoCurva = tipo === 'linha' ? 'ortoL' : 'ortoP';
    this._status('Desenho ortogonal: clique o primeiro ponto.'); this._desenhar();
  },
  ortoConcluir() {
    const c = this._cap; if (!c || !c.orto) return;
    const { tipo, xy, u } = c.orto, min = tipo === 'linha' ? 2 : 3;
    if (xy.length < min) return this._status('Faltam vértices: ' + (tipo === 'linha' ? 'a linha precisa de 2' : 'o polígono precisa de 3') + '.', true);
    this._pararCaptura();
    const co = xy.map(p => u.volta(p));
    const f = tipo === 'linha' ? { type: 'Feature', properties: { origem: 'linha ortogonal' }, geometry: { type: 'LineString', coordinates: co } }
                               : { type: 'Feature', properties: { origem: 'polígono ortogonal' }, geometry: { type: 'Polygon', coordinates: [co.concat([co[0]])] } };
    this._sel.clear(); this._incluir([f], true);
    this._status((tipo === 'linha' ? 'Linha' : 'Polígono') + ' ortogonal com ' + xy.length + ' vértices.');
  },
});

/* as guias têm estilo próprio (tracejado) e não entram na gravação do cadastro */
(function () {
  const realcar = EditorMapa._realcar, gravar = EditorMapa.gravarCadastro;
  EditorMapa._realcar = function () {
    realcar.call(this);
    this._guias().forEach(l => { if (!this._sel.has(L.stamp(l)) && l.setStyle) l.setStyle(this.GUIA); });
  };
  EditorMapa.gravarCadastro = function () {
    if (this._selecionadas().some(l => (l.feature.properties || {}).guia)) { this._status('Linhas guia são só de apoio e não são gravadas no cadastro: tire-as da seleção.', true); return Promise.resolve(); }
    return gravar.apply(this, arguments);
  };
})();

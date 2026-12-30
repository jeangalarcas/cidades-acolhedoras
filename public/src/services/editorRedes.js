/* SGA — editor: redes (F097: Luiziana nº 254; Treze de Maio nº 226 — "feições pontuais, lineares, poligonais e redes")
 *
 * Uma rede (água, esgoto, drenagem, energia, vias) é um conjunto de trechos que se encontram em nós. A ligação está na geometria: dois trechos estão ligados quando a
 * ponta de um fica no mesmo lugar da ponta do outro. Aqui estão as ferramentas que mantêm isso:
 *   • Rede: cada clique põe um nó e o trecho até ele; sobre um nó, o trecho se liga a ele; no meio de um trecho, o trecho é dividido ali;
 *   • Mover nó: o nó anda e leva as pontas de todos os trechos ligados;
 *   • Conferir: nós, partes separadas, pontas soltas, pontas que quase se tocam e cruzamentos sem nó, marcados no mapa; e a tabela de trechos com os nós de cada um;
 *   • Ligar as pontas: as que estão até a distância digitada de um nó ou de um trecho são levadas até ele.
 */
const GeomRede = {
  TOL: 0.02,          // m: pontas até esta distância são o mesmo nó
  _d(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); },
  /** os nós de linhas [[p, ...]]: { nos: [{ p, pontas: [[linha, 0 no início ou 1 no fim]] }], de: [nó], para: [nó] } */
  nos(ls) {
    const T = this.TOL, grade = new Map(), nos = [], c = v => Math.floor(v / T), de = [], para = [];
    const acha = p => {
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const k of grade.get((c(p[0]) + i) + ' ' + (c(p[1]) + j)) || []) if (this._d(nos[k].p, p) <= T) return k;
      const g = c(p[0]) + ' ' + c(p[1]); if (!grade.has(g)) grade.set(g, []); grade.get(g).push(nos.length); nos.push({ p, pontas: [] }); return nos.length - 1;
    };
    ls.forEach((l, i) => { de[i] = acha(l[0]); para[i] = acha(l[l.length - 1]); nos[de[i]].pontas.push([i, 0]); nos[para[i]].pontas.push([i, 1]); });
    return { nos, de, para };
  },
  /** o lugar da linha mais perto de p: { d, seg, t, q } */
  perto(l, p) {
    let m = { d: Infinity };
    for (let i = 0; i < l.length - 1; i++) { const a = l[i], b = l[i + 1], x = b[0] - a[0], y = b[1] - a[1], L2 = x * x + y * y, t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / L2)) : 0, q = [a[0] + t * x, a[1] + t * y], d = this._d(p, q); if (d < m.d) m = { d, seg: i, t, q }; }
    return m;
  },
  /** a linha em duas, no lugar r (de `perto`), que passa a ser p; nulo quando r é uma ponta dela */
  dividir(l, r, p) {
    if (this._d(p, l[0]) <= this.TOL || this._d(p, l[l.length - 1]) <= this.TOL) return null;
    const fora = q => this._d(q, p) > this.TOL;          // o vértice que já está no lugar não fica repetido
    return [l.slice(0, r.seg + 1).filter(fora).concat([p]), [p].concat(l.slice(r.seg + 1).filter(fora))];
  },
  /** a conferência; ate: até que distância (m) uma ponta solta "quase" toca outra parte da rede */
  conferir(ls, ate) {
    const r = this.nos(ls), pai = r.nos.map((_, i) => i), raiz = i => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i; }, caixas = ls.map(l => { const x = l.map(p => p[0]), y = l.map(p => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; });
    ls.forEach((_, i) => { pai[raiz(r.de[i])] = raiz(r.para[i]); });
    const soltas = [], quase = [], cruzam = [];
    r.nos.forEach((n, k) => {
      const solta = n.pontas.length === 1, minhas = new Set(n.pontas.map(x => x[0])), A = solta ? ate : this.TOL; let m = null; if (solta) soltas.push(k);
      ls.forEach((l, i) => {
        const c = caixas[i]; if (minhas.has(i) || n.p[0] < c[0] - A || n.p[0] > c[2] + A || n.p[1] < c[1] - A || n.p[1] > c[3] + A) return;
        // um nó vale mais que o meio do trecho; o nó já ligado só conta quando está em cima de um trecho que não foi dividido ali
        if (solta) [r.de[i], r.para[i]].forEach(o => { const d = this._d(r.nos[o].p, n.p); if (d <= A && (!m || m.no == null || d < m.d)) m = { d, no: o }; });
        if (m && m.no != null) return; const x = this.perto(l, n.p); if (x.d <= A && (!m || x.d < m.d)) m = { d: x.d, linha: i, r: x };
      });
      if (m) quase.push(Object.assign({ de: k }, m));
    });
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
      const a = caixas[i], b = caixas[j]; if (a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3]) continue;
      for (let s = 0; s < ls[i].length - 1; s++) for (let t = 0; t < ls[j].length - 1; t++) {
        const p = ls[i][s], q = ls[i][s + 1], u = ls[j][t], v = ls[j][t + 1], w = (q[0] - p[0]) * (v[1] - u[1]) - (q[1] - p[1]) * (v[0] - u[0]); if (!w) continue;
        const f = ((u[0] - p[0]) * (v[1] - u[1]) - (u[1] - p[1]) * (v[0] - u[0])) / w, g = ((u[0] - p[0]) * (q[1] - p[1]) - (u[1] - p[1]) * (q[0] - p[0])) / w; if (f < 0 || f > 1 || g < 0 || g > 1) continue;
        const x = [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])], ponta = l => this._d(x, l[0]) <= Math.max(this.TOL, ate) || this._d(x, l[l.length - 1]) <= Math.max(this.TOL, ate);
        if (!ponta(ls[i]) && !ponta(ls[j]) && !cruzam.some(c => this._d(c, x) <= this.TOL)) cruzam.push(x);
      }
    }
    return { nos: r.nos, de: r.de, para: r.para, partes: new Set(r.nos.map((_, i) => raiz(i))).size, soltas, quase, cruzam };
  },
  /** leva as pontas que quase se tocam até o nó ou o trecho: { linhas: [novas linhas de cada uma], ligadas } */
  ligar(ls, ate) {
    const c = this.conferir(ls, ate), n = ls.map(l => l.slice()), corte = ls.map(() => []), mexidos = new Set(); let ligadas = 0;
    c.quase.forEach(q => {
      if (mexidos.has(q.de) || (q.no != null && mexidos.has(q.no))) return;          // duas pontas que se aproximam: uma vai até a outra
      const destino = q.no != null ? c.nos[q.no].p : q.r.q; c.nos[q.de].pontas.forEach(([i, f]) => { n[i][f ? n[i].length - 1 : 0] = destino.slice(); }); mexidos.add(q.de); ligadas++;
      if (q.no == null) corte[q.linha].push(destino);
    });
    const linhas = n.map((l, i) => corte[i].reduce((o, p) => { for (let k = 0; k < o.length; k++) { const x = this.perto(o[k], p); if (x.d <= this.TOL) { const d = this.dividir(o[k], x, p); if (d) o.splice(k, 1, ...d); return o; } } return o; }, [l]));
    return { linhas, ligadas };
  },
};
window.GeomRede = GeomRede;

Object.assign(EditorMapa, {
  _htmlRede(B, on, V, nLin) {
    const r = this._rede || {}, c = this._redeConf, q = (n, um, mais) => n + ' ' + (n === 1 ? um : mais);
    return '<h4>Redes</h4><div class="edm-linha">' + B('⑂ Rede', 'rede()', 'Cada clique põe um nó e o trecho até ele. Clique num nó para ligar ou num trecho para dividi-lo. Enter começa outro ramo; Esc termina', on('rede'), this._aceita('linha')) +
        (this._modoCurva === 'rede' ? B('Outro ramo', 'redeRamo()', 'O próximo clique não se liga ao último nó (Enter)', '', !!r.no) : '') +
        B('✥ Mover nó', 'moverNo()', 'Clique num nó e depois no lugar novo: os trechos ligados a ele vão junto', on('moverNo'), nLin > 0) + '</div>' +
      '<div class="edm-linha">' + B('Conferir a rede', 'conferirRede()', 'Todas as linhas do desenho', '', nLin > 0) + '<label>pontas até <input type="text" id="edr-ate" value="' + V('edr-ate', '0,50') + '"> m</label></div>' +
      (c ? '<div class="edm-caixa" id="edr-conf"><div class="edm-nota">' + q(c.trechos, 'trecho', 'trechos') + ', ' + this.num(c.comp, 2) + ' m · ' + q(c.nos.length, 'nó', 'nós') + ' · ' + (c.partes === 1 ? 'tudo ligado' : c.partes + ' partes separadas') + ' · ' + q(c.soltas.length, 'ponta solta', 'pontas soltas') +
          ' · ' + q(c.quase.length, 'ponta quase toca a rede', 'pontas quase tocam a rede') + ' · ' + q(c.cruzam.length, 'cruzamento sem nó', 'cruzamentos sem nó') + '. No mapa: laranja, ponta solta; vermelho, quase toca; roxo, cruzamento sem nó.</div>' +
        '<div class="edm-linha">' + B('Ligar as pontas', 'ligarPontas()', 'Leva cada ponta marcada de vermelho até o nó ou o trecho mais perto', ' edm-pri', c.quase.length > 0) + B('⬇ Trechos (CSV)', 'redeCsv()', 'Cada trecho, com o nó do início, o do fim e o comprimento') + B('Fechar', 'fecharRede()', '') + '</div></div>' : '');
  },
  /** as linhas simples do desenho, menos as guias, no plano UTM: { l: camada, xy } */
  _linhasRede(u) {
    return this._fg.getLayers().filter(l => l.toGeoJSON().geometry.type === 'LineString' && !(l.feature.properties || {}).guia).map(l => ({ l, xy: l.toGeoJSON(10).geometry.coordinates.map(c => u.ida(c)) })).filter(x => x.xy.length > 1);
  },
  _trechoNovo(xy, u, props) { return { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: xy.map(p => u.volta(p)) } }; },
  /** a linha da camada vira outra ou outras; a primeira fica com o vínculo dela, as demais são novas */
  _trocarLinhas(trocas, u) {
    trocas.forEach(([l, partes]) => {
      const p = l.feature.properties, sel = this._sel.delete(L.stamp(l)); this._fg.removeLayer(l);
      partes.forEach((xy, i) => { const antes = new Set(this._fg.getLayers()); this._fg.addData(this._trechoNovo(xy, u, Object.assign({}, i ? this._semVinculos(p) : p))); if (sel || i) this._fg.getLayers().filter(x => !antes.has(x)).forEach(x => this._sel.add(L.stamp(x))); });
    });
  },
  /** o nó do lugar do clique, no plano UTM: o que já existe, o que nasce da divisão de um trecho, ou um novo */
  _noEm(p, u) {
    const T = GeomRede.TOL, ls = this._linhasRede(u); let m = null;
    ls.forEach(x => [x.xy[0], x.xy[x.xy.length - 1]].forEach(q => { const d = GeomRede._d(p, q); if (d <= T && (!m || d < m.d)) m = { d, q }; })); if (m) return { p: m.q };
    const no = this._fg.getLayers().filter(l => this._tipo(l) === 'ponto' && l.getLatLng).map(l => u.ida([l.getLatLng().lng, l.getLatLng().lat])).find(q => GeomRede._d(p, q) <= T); if (no) return { p: no };
    const c = ls.map(x => ({ x, r: GeomRede.perto(x.xy, p) })).filter(k => k.r.d <= T).sort((a, b) => a.r.d - b.r.d)[0], partes = c && GeomRede.dividir(c.x.xy, c.r, c.r.q);
    if (partes) { this._trocarLinhas([[c.x.l, partes]], u); return { p: c.r.q, dividiu: true }; }
    return { p, novo: true };
  },
  async rede() {
    if (this._modoCurva === 'rede') return this._pararCaptura(true);
    if (this._modo) this._encerrarModo(true); this._pararCaptura(); this.fecharRede();
    const m = this._map, marcas = L.layerGroup().addTo(m), u = await this._utm(m.getCenter().lng); if (!m.hasLayer(this._fg)) this._fg.addTo(m); this._sel.clear();
    const previa = L.polyline([], { color: '#0d47a1', weight: 2, dashArray: '5 5', interactive: false, pmIgnore: true }).addTo(marcas), ll = p => { const c = u.volta(p); return L.latLng(c[1], c[0]); }, R = this._rede = { no: null, trechos: 0 };
    const alvo = e => { const a = this.encaixe ? this._alvo(e.latlng, this._camadasVetor(m), R.no && ll(R.no)) : null; this._mostrarAlvo(a); return a ? a.ll : e.latlng; };
    const clique = e => {
      setTimeout(() => m.closePopup(), 0); const k = alvo(e), x = this._noEm(u.ida([k.lng, k.lat]), u), de = R.no; if (de && GeomRede._d(de, x.p) <= GeomRede.TOL) return;          // o segundo do duplo clique
      const novas = []; if (de) { novas.push(this._trechoNovo([de, x.p], u, { rede: 'trecho' })); R.trechos++; }
      const temNo = q => this._fg.getLayers().some(l => this._tipo(l) === 'ponto' && l.getLatLng && GeomRede._d(q, u.ida([l.getLatLng().lng, l.getLatLng().lat])) <= GeomRede.TOL);
      if (this._aceita('ponto') && !temNo(x.p)) { const c = u.volta(x.p); novas.push({ type: 'Feature', properties: { rede: 'nó' }, geometry: { type: 'Point', coordinates: c } }); }
      R.no = x.p; previa.setLatLngs([]); if (novas.length) this._incluir(novas, true); else { this._realcar(); this._registrar(); this._desenhar(); }
      this._status((x.dividiu ? 'Trecho dividido no nó. ' : x.novo ? '' : 'Ligado ao nó. ') + (R.trechos ? R.trechos + (R.trechos === 1 ? ' trecho. ' : ' trechos. ') : '') + 'Continue clicando; Enter começa outro ramo; Esc termina.');
    };
    const mover = e => { const k = alvo(e); previa.setLatLngs(R.no ? [ll(R.no), k] : []); };
    const tecla = e => { if (e.key === 'Escape') this._pararCaptura(true); else if (e.key === 'Enter' && !/^(INPUT|SELECT|BUTTON|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')) this.redeRamo(); };
    const dcz = m.doubleClickZoom.enabled(); if (dcz) m.doubleClickZoom.disable();
    m.on('click', clique); m.on('mousemove', mover); document.addEventListener('keydown', tecla, true); m.getContainer().style.cursor = 'crosshair'; if (window.CadastroMapa) CadastroMapa._captura = true;
    this._cap = { clique, mover, tecla, marcas, dcz, fim: () => { this._rede = null; } }; this._modoCurva = 'rede'; this._status('Rede: clique o primeiro nó.'); this._desenhar();
  },
  redeRamo() { if (!this._rede) return; this._rede.no = null; this._status('Outro ramo: clique o nó de partida.'); this._desenhar(); },
  async moverNo() {
    this.fecharRede(); await this._utm(this._map.getCenter().lng); let achado = null;
    this._capturar('moverNo', 2, k => (k ? 'Clique o lugar novo do nó.' : 'Clique no nó que vai andar.'), async pts => {
      const u = await this._utm(pts[0].lng), a = u.ida([pts[0].lng, pts[0].lat]), b = u.ida([pts[1].lng, pts[1].lat]), px = Math.max(12, this.tolEncaixe) * this._mPorPx(), ls = this._linhasRede(u);
      ls.forEach(x => [x.xy[0], x.xy[x.xy.length - 1]].forEach(q => { const d = GeomRede._d(a, q); if (d <= px && (!achado || d < achado.d)) achado = { d, q }; })); if (!achado) throw new Error('Não há nó no primeiro clique: clique na ponta de um trecho.');
      const T = GeomRede.TOL, no = p => GeomRede._d(p, achado.q) <= T, trocas = [];
      for (const x of ls) { const n = x.xy.map((p, i) => ((i === 0 || i === x.xy.length - 1) && no(p) ? b : p)); if (n.some((p, i) => p !== x.xy[i])) { if (n.length === 2 && GeomRede._d(n[0], n[1]) <= T) throw new Error('O trecho entre os dois nós ficaria sem comprimento.'); trocas.push([x.l, [n]]); } }
      const c = u.volta(b); this._fg.getLayers().forEach(l => { if (this._tipo(l) === 'ponto' && l.setLatLng && no(u.ida([l.getLatLng().lng, l.getLatLng().lat]))) l.setLatLng([c[1], c[0]]); });
      this._trocarLinhas(trocas, u); this._realcar(); this._registrar(); this._desenhar(); this._status('Nó movido ' + this.num(GeomRede._d(achado.q, b), 2) + ' m, com ' + trocas.length + (trocas.length === 1 ? ' trecho.' : ' trechos.'));
    });
  },
  _ateRede() { const v = this._n('edr-ate', NaN); if (!(v >= 0 && v <= 50)) { this._status('Informe até que distância as pontas são ligadas, de 0 a 50 m.', true); return null; } return v; },
  async conferirRede() {
    const ate = this._ateRede(); if (ate == null) return; this.fecharRede(); const u = await this._utm(this._map.getCenter().lng), ls = this._linhasRede(u);
    if (!ls.length) return this._status('Não há linhas simples no desenho.', true); if (ls.length > 3000) return this._status('A conferência vai até 3.000 trechos por vez: deixe no desenho uma parte da rede.', true);
    const c = this._redeConf = Object.assign(GeomRede.conferir(ls.map(x => x.xy), ate), { ls, u, trechos: ls.length, comp: ls.reduce((s, x) => s + this._comp(x.xy), 0), marcas: L.layerGroup().addTo(this._map) });
    const quase = new Set(c.quase.map(q => q.de)), marca = (p, cor) => { const k = u.volta(p); L.circleMarker([k[1], k[0]], { radius: 8, color: cor, weight: 3, fill: false, interactive: false, pmIgnore: true }).addTo(c.marcas); };
    c.soltas.forEach(k => marca(c.nos[k].p, quase.has(k) ? '#d32f2f' : '#ef6c00')); c.cruzam.forEach(p => marca(p, '#6a1b9a')); this._status('Rede conferida.'); this._desenhar();
  },
  fecharRede() { if (this._redeConf) { this._redeConf.marcas.remove(); this._redeConf = null; this._desenhar(); } },
  async ligarPontas() {
    const c = this._redeConf, ate = this._ateRede(); if (!c || ate == null) return;
    const r = GeomRede.ligar(c.ls.map(x => x.xy), ate), trocas = c.ls.map((x, i) => [x.l, r.linhas[i]]).filter(([, n], i) => n.length > 1 || n[0].some((p, k) => p[0] !== c.ls[i].xy[k][0] || p[1] !== c.ls[i].xy[k][1]));
    this._trocarLinhas(trocas, c.u); this._realcar(); this._registrar(); await this.conferirRede(); this._status(r.ligadas + (r.ligadas === 1 ? ' ponta ligada.' : ' pontas ligadas.'));
  },
  redeCsv() {
    const c = this._redeConf; if (!c) return; const br = v => v.toFixed(3).replace('.', ','), no = k => [k + 1, br(c.nos[k].p[0]), br(c.nos[k].p[1])], cel = v => { let s = String(v == null ? '' : v).replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const t = '\ufeff' + [['trecho', 'nome', 'no_inicio', 'e_inicio_m', 'n_inicio_m', 'no_fim', 'e_fim_m', 'n_fim_m', 'comprimento_m'].join(';')].concat(c.ls.map((x, i) => [i + 1, cel((x.l.feature.properties || {}).nome)].concat(no(c.de[i]), no(c.para[i]), [br(this._comp(x.xy))]).join(';'))).join('\r\n') + '\r\n';
    CamadasMapa._baixar(new Blob([t], { type: 'text/csv;charset=utf-8' }), 'rede_trechos.csv'); if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'tabela de trechos da rede (' + c.ls.length + ')');
  },
});

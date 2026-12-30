/**
 * SGA — Edição cartográfica no mapa (fase 3).
 *
 * Camada de trabalho "Desenho": fica no navegador (guardada por município), entra no painel
 * "Camadas e estilos" (estilo, rótulos, exportação em GeoJSON/KML/Shapefile/DXF) e serve de
 * entrada para o memorial descritivo de um polígono desenhado.
 *
 *   • desenhar ponto, linha, polígono e retângulo, com encaixe nas camadas do mapa (editorPrecisao.js);
 *   • criar por coordenadas (UTM SIRGAS 2000 ou graus) e por azimute e distância, com prévia e validação;
 *   • editar vértices, arrastar e girar com o mouse; mover por deslocamento (dE, dN), girar por ângulo, espelhar;
 *   • duplicar, excluir, selecionar várias feições; desfazer e refazer;
 *   • buffer, linha paralela, pontos ao longo de uma linha (por distância ou por nº de partes);
 *   • unir, subtrair, interseção, envoltório e dividir polígono por uma linha;
 *   • limpeza: remover vértices colineares (tolerância em cm) e orientar o polígono.
 *
 * Desenho e encaixe: Leaflet-Geoman (MIT). Operações: Turf e, para o que é medido em metros,
 * o plano UTM do SIRGAS 2000 (proj4), o mesmo do memorial.
 */
const EditorMapa = {
  _map: null, _fg: null, _sel: new Set(), _hist: [], _pos: -1, _modo: null, _previa: null, _ibge: null,
  encaixe: true, tolEncaixe: 15,
  BASE: { color: '#e65100', weight: 2, fillColor: '#ffb74d', fillOpacity: 0.25, opacity: 1 },
  SELEC: { color: '#ffd600', weight: 4 },

  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, casas) {
    const s = Number(v).toFixed(casas == null ? 2 : casas).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return s.join(',');
  },

  /* ── início ─────────────────────────────────────────────────────────── */
  iniciar(m) {
    if (!m || this._map === m) return;
    this._map = m; this._sel = new Set(); this._hist = []; this._pos = -1; this._modo = null;
    this._css();
    const self = this;
    this._fg = L.geoJSON(null, {
      style: () => Object.assign({}, self.BASE),
      pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ radius: 6 }, self.BASE, { fillOpacity: 0.9 })),
      onEachFeature(f, l) { l.on('click', e => { if (self._modo || self._cap) return; L.DomEvent.stopPropagation(e); self._alternar(l); }); },
    });
    if (m.pm) {
      try { m.pm.setLang('pt_br'); } catch (e) {}
      m.on('pm:create', e => this._criada(e));
    }
    this._carregarGuardado();
  },
  _pronto() { return !!(this._map && this._map.pm && window.turf); },
  _chave() { const i = window.SGA && SGA.config && SGA.config.codIBGE; return 'sga_desenho_' + (i || 'geral'); },
  _carregarGuardado() {
    this._ibge = this._chave();
    this._fg.clearLayers();
    try {
      const g = JSON.parse(localStorage.getItem(this._ibge) || 'null');
      if (g && g.features && g.features.length) { this._fg.addData(g); this._fg.addTo(this._map); }
    } catch (e) {}
    this._hist = [this._estado()]; this._pos = 0;
  },
  _estado() { return JSON.stringify(this._fg.toGeoJSON(10)); },
  /** grava o estado atual no histórico (desfazer/refazer) e no navegador */
  _registrar() {
    const e = this._estado();
    if (e === this._hist[this._pos]) return;
    this._hist = this._hist.slice(0, this._pos + 1); this._hist.push(e);
    if (this._hist.length > 60) this._hist.shift();
    this._pos = this._hist.length - 1;
    try { if (e.length < 2000000) localStorage.setItem(this._ibge, e); } catch (x) {}
    if (window.CamadasMapa && CamadasMapa._agendar) CamadasMapa._agendar();
    this._desenhar();
  },
  _restaurar(i) {
    if (i < 0 || i >= this._hist.length) return;
    this._encerrarModo(true); this._limparMedida();
    this._pos = i; this._sel.clear();
    this._fg.clearLayers(); this._fg.addData(JSON.parse(this._hist[i]));
    try { localStorage.setItem(this._ibge, this._hist[i]); } catch (x) {}
    this._realcar(); this._desenhar();
  },
  desfazer() { this._restaurar(this._pos - 1); },
  refazer() { this._restaurar(this._pos + 1); },

  /* ── painel ─────────────────────────────────────────────────────────── */
  abrir() {
    if (!this._map) return;
    if (this._ibge !== this._chave()) this._carregarGuardado();     // município trocado sem recarregar a página
    let p = document.getElementById('edm-painel');
    if (p) { this.fechar(); return; }
    if (!this._pronto()) { alert('As ferramentas de edição não carregaram (biblioteca de desenho indisponível). Recarregue a página.'); return; }
    const outro = document.querySelector('.cm-painel'); if (outro && window.CamadasMapa && CamadasMapa.fechar) CamadasMapa.fechar();
    p = document.createElement('div'); p.id = 'edm-painel'; p.className = 'edm-painel';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    if (!this._map.hasLayer(this._fg)) this._fg.addTo(this._map);
    const b = document.getElementById('wg-editar'); if (b) b.className = 'layer-btn on-blue';
    this._desenhar();
  },
  fechar() {
    this._encerrarModo(true); if (this._cap) this._pararCaptura(); this._limparMedida(); this._limparPrevia();
    const p = document.getElementById('edm-painel'); if (p) p.remove();
    const b = document.getElementById('wg-editar'); if (b) b.className = 'layer-btn';
  },
  _status(t, alerta) { this._msg = { t: t || '', alerta: !!alerta }; const s = document.getElementById('edm-status'); if (s) { s.textContent = this._msg.t; s.className = 'edm-status' + (alerta ? ' edm-alerta' : ''); } },

  _desenhar() {
    const p = document.getElementById('edm-painel'); if (!p) return;
    const rol = p.scrollTop;
    // o que o usuário digitou e a caixa de coordenadas sobrevivem ao redesenho do painel
    this._vals = this._vals || {};
    const chaveSel = [...this._sel].sort().join(',');                 // seleção mudou: inscrição e lote digitados não valem para a nova
    if (chaveSel !== this._chaveSel) { this._chaveSel = chaveSel; ['edg-insc', 'edg-cod'].forEach(i => { delete this._vals[i]; const e = document.getElementById(i); if (e) e.removeAttribute('id'); }); }
    ['edm-de', 'edm-dn', 'edm-ang', 'edm-dist', 'edm-passo', 'edm-partes', 'edm-col', 'edg-cam', 'edg-mot', 'edg-insc', 'edg-cod', 'edg-sit', 'edg-pav', 'edg-dn', 'edg-dc', 'edg-ls', 'edg-la', 'edg-sc', 'edg-sl', 'edg-sq', 'edg-sla', 'edg-sv', 'edc-raio', 'edc-az', 'edc-len', 'edc-bz', 'edc-passo', 'edp-ar', 'edp-med', 'edp-bei', 'edp-gd'].forEach(i => { const e = document.getElementById(i); if (e) this._vals[i] = e.value; });
    ['edc-lado', 'edp-outro'].forEach(i => { const e = document.getElementById(i); if (e) this._vals[i] = e.checked; });
    const V = (i, pad) => this.esc(i in this._vals ? this._vals[i] : pad);
    const cx = document.getElementById('edm-coord'), caixa = cx && cx.firstChild ? cx.removeChild(cx.firstChild) : null;
    const n = this._fg.getLayers().length, sel = this._selecionadas();
    const tipos = sel.map(l => this._tipo(l));
    const nPol = tipos.filter(t => t === 'poligono').length, nLin = tipos.filter(t => t === 'linha').length;
    const on = k => (this._modo === k ? ' edm-on' : ''), des = c => (c ? '' : ' disabled');
    const B = (rot, acao, tit, cls, hab) => '<button class="edm-b' + (cls || '') + '" onclick="EditorMapa.' + acao + '" title="' + this.esc(tit || '') + '"' + des(hab !== false) + '>' + rot + '</button>';
    const imp = ((window.FerramentasMapa && FerramentasMapa._importadas) || []);
    const um = sel.length === 1 ? sel[0] : null;
    p.innerHTML =
      '<button class="edm-x" onclick="EditorMapa.fechar()" title="Fechar">×</button>' +
      '<h3>Edição cartográfica</h3>' +
      '<div class="edm-nota">Camada ativa: <b>Desenho</b> · ' + n + (n === 1 ? ' feição' : ' feições') + ' · ' + sel.length + ' selecionada' + (sel.length === 1 ? '' : 's') +
        '. Clique numa feição para selecionar (vale mais de uma).</div>' +
      '<h4>Desenhar</h4><div class="edm-linha">' +
        B('● Ponto', "desenhar('CircleMarker')", 'Clique no mapa para criar o ponto', on('CircleMarker')) +
        B('╱ Linha', "desenhar('Line')", 'Cliques criam os vértices; clique no último ponto para terminar', on('Line')) +
        B('▱ Polígono', "desenhar('Polygon')", 'Cliques criam os vértices; clique no primeiro ponto para fechar', on('Polygon')) +
        B('▭ Retângulo', "desenhar('Rectangle')", 'Dois cliques: cantos opostos', on('Rectangle')) +
        B('⌨ Coordenadas', 'abrirCoordenadas()', 'Criar digitando coordenadas (UTM ou graus) ou azimute e distância') + '</div>' +
      '<div id="edm-coord"></div>' +
      (this._htmlCurvas ? this._htmlCurvas(B, k => (this._modoCurva === k ? ' edm-on' : ''), V, sel) : '') +
      '<h4>Editar com o mouse</h4><div class="edm-linha">' +
        B('◇ Vértices', "modo('vertices')", 'Mover, incluir (arrastando o ponto do meio da aresta) e remover vértices (clique com o botão direito)', on('vertices'), n > 0) +
        B('✥ Arrastar', "modo('arrastar')", 'Arrastar a feição inteira', on('arrastar'), n > 0) +
        B('⟳ Girar', "modo('girar')", 'Girar a feição pela alça', on('girar'), n > 0) +
        (this._modo ? B('✓ Concluir', '_encerrarModo()', 'Encerra o modo atual e registra a alteração', ' edm-pri') : '') + '</div>' +
      '<div class="edm-linha"><label><input type="checkbox" id="edm-snap"' + (this.encaixe ? ' checked' : '') + ' onchange="EditorMapa._opEncaixe()"> encaixar</label>' +
        '<label>tolerância <input type="number" id="edm-tol" min="3" max="50" value="' + this.tolEncaixe + '" onchange="EditorMapa._opEncaixe()"> px</label></div>' +
      this._htmlEncaixe() + this._htmlPrecisao(B, k => (this._modoCurva === k ? ' edm-on' : ''), V, sel, nPol) +
      '<h4>Seleção</h4><div class="edm-linha">' +
        B('Selecionar tudo', 'selecionarTudo()', '', '', n > 0) + B('Limpar', 'limparSelecao()', '', '', sel.length > 0) +
        B('⧉ Duplicar', 'duplicar()', 'Cria uma cópia deslocada', '', sel.length > 0) + B('🗑 Excluir', 'excluir()', '', '', sel.length > 0) + '</div>' +
      '<div class="edm-linha"><label>Mover: dE <input type="text" id="edm-de" value="' + V('edm-de', '0') + '"> dN <input type="text" id="edm-dn" value="' + V('edm-dn', '0') + '"> m</label>' + B('Aplicar', 'mover()', 'Desloca a seleção no plano UTM', '', sel.length > 0) + '</div>' +
      '<div class="edm-linha"><label>Girar <input type="text" id="edm-ang" value="' + V('edm-ang', '90') + '">° (horário)</label>' + B('Aplicar', 'girar()', 'Gira a seleção em torno do centro dela', '', sel.length > 0) +
        B('⇋', "espelhar('h')", 'Espelhar na horizontal (troca leste e oeste)', '', sel.length > 0) + B('⥮', "espelhar('v')", 'Espelhar na vertical (troca norte e sul)', '', sel.length > 0) + '</div>' +
      '<div class="edm-linha"><label>Nome <input type="text" id="edm-nome" style="width:150px" maxlength="80" value="' + this.esc(um && um.feature && um.feature.properties ? (um.feature.properties.nome || '') : '') + '"></label>' +
        B('Gravar', 'nomear()', 'Grava o nome como atributo da feição selecionada', '', !!um) + '</div>' +
      '<h4>Construir</h4>' +
      '<div class="edm-linha"><label>Distância <input type="text" id="edm-dist" value="' + V('edm-dist', '5') + '"> m</label>' +
        B('Buffer', 'buffer()', 'Polígono a essa distância da seleção (valor negativo encolhe um polígono)', '', sel.length > 0) +
        B('Paralela', 'paralela()', 'Linha paralela a essa distância (positivo: à direita do sentido da linha)', '', nLin > 0) + '</div>' +
      '<div class="edm-linha"><label>Pontos na linha: a cada <input type="text" id="edm-passo" value="' + V('edm-passo', '10') + '"> m ou em <input type="text" id="edm-partes" value="' + V('edm-partes', '') + '"> partes</label>' +
        B('Gerar', 'pontosNaLinha()', 'Cria pontos ao longo da linha selecionada', '', nLin === 1 && sel.length === 1) + '</div>' +
      '<h4>Polígonos</h4><div class="edm-linha">' +
        B('Unir', "operar('unir')", 'Une os polígonos selecionados (unificação)', '', nPol >= 2) +
        B('Subtrair', "operar('subtrair')", 'Tira do primeiro selecionado a área dos demais', '', nPol >= 2) +
        B('Interseção', "operar('intersecao')", 'Área comum aos polígonos selecionados', '', nPol >= 2) +
        B('Envoltório', "operar('envoltorio')", 'Menor polígono convexo que contém a seleção', '', sel.length > 0) +
        B('Dividir por linha', 'dividir()', 'Selecione um polígono e uma linha que o atravesse (desmembramento)', '', nPol === 1 && nLin === 1 && sel.length === 2) + '</div>' +
      '<div class="edm-linha"><label>Colineares até <input type="text" id="edm-col" value="' + V('edm-col', '1') + '"> cm</label>' + B('Remover', 'limparColineares()', 'Remove vértices que ficam no alinhamento entre o anterior e o seguinte', '', nPol + nLin > 0) +
        B('Orientar', 'orientar()', 'Vértices do polígono no sentido horário', '', nPol > 0) + '</div>' +
      '<h4>Trazer para o desenho</h4><div class="edm-linha">' +
        B('Lote da ficha', 'trazerLote()', 'Copia o lote aberto na ficha do cadastro', '', !!(window.CadastroMapa && CadastroMapa._ficha)) +
        (imp.length ? '<select id="edm-imp">' + imp.map((c, i) => '<option value="' + i + '">' + this.esc(c.nome) + '</option>').join('') + '</select>' + B('Copiar camada', 'trazerImportada()', 'Copia as feições da camada importada') : '') + '</div>' +
      '<h4>Saídas</h4><div class="edm-linha">' +
        B('📐 Memorial do polígono', 'memorial()', 'Memorial descritivo do polígono selecionado, com confrontantes do cadastro', ' edm-pri', nPol === 1 && sel.length === 1) +
        B('↶ Desfazer', 'desfazer()', '', '', this._pos > 0) + B('↷ Refazer', 'refazer()', '', '', this._pos < this._hist.length - 1) + '</div>' +
      this._htmlGravar(sel, um) +
      '<div class="edm-nota" id="edm-med"></div>' +
      '<div class="edm-nota">Para exportar o desenho (GeoJSON, KML, Shapefile, DXF), use “Camadas e estilos”. O desenho fica guardado neste navegador.</div>' +
      '<div id="edm-status" class="edm-status"></div>';
    if (caixa) document.getElementById('edm-coord').appendChild(caixa);
    p.scrollTop = rol;
    if (this._msg) this._status(this._msg.t, this._msg.alerta);
    this._medidas();
  },

  /* ── seleção ────────────────────────────────────────────────────────── */
  _selecionadas() { const out = []; this._fg.eachLayer(l => { if (this._sel.has(L.stamp(l))) out.push(l); }); return out; },
  _tipo(l) { const t = (l.toGeoJSON().geometry || {}).type || ''; return /Point/.test(t) ? 'ponto' : /Line/.test(t) ? 'linha' : 'poligono'; },
  _alternar(l) { const id = L.stamp(l); if (this._sel.has(id)) this._sel.delete(id); else this._sel.add(id); this._realcar(); this._desenhar(); },
  selecionarTudo() { this._fg.eachLayer(l => this._sel.add(L.stamp(l))); this._realcar(); this._desenhar(); },
  limparSelecao() { this._sel.clear(); this._realcar(); this._desenhar(); },
  _realcar() {
    this._fg.eachLayer(l => { if (l.setStyle) l.setStyle(Object.assign({}, this.BASE, l instanceof L.CircleMarker ? { fillOpacity: 0.9 } : {})); });
    if (window.CamadasMapa && CamadasMapa._est && CamadasMapa._est['ed:desenho']) CamadasMapa._aplicarEstilo('ed:desenho');
    this._selecionadas().forEach(l => { if (l.setStyle) l.setStyle(this.SELEC); if (l.bringToFront) l.bringToFront(); });
  },
  async _medidas() {
    const el = document.getElementById('edm-med'); if (!el) return;
    const sel = this._selecionadas(); if (!sel.length) { el.textContent = ''; return; }
    try {
      const u = await this._utm(sel[0].getBounds ? sel[0].getBounds().getCenter().lng : sel[0].getLatLng().lng);
      let area = 0, comp = 0, np = 0;
      sel.forEach(l => {
        const g = l.toGeoJSON(10).geometry;
        this._aneis(g).forEach(a => { const r = a.map(u.ida); if (g.type.includes('Polygon')) { area += Math.abs(this._area(r)); comp += this._comp(r, true); } else comp += this._comp(r, false); });
        if (g.type === 'Point') np++;
      });
      if (document.getElementById('edm-med') !== el) return;
      el.innerHTML = 'Seleção: ' + (area ? 'área ' + this.num(area, 2) + ' m² · perímetro/comprimento ' : comp ? 'comprimento ' : '') + (comp ? this.num(comp, 2) + ' m' : '') +
        (np ? (comp ? ' · ' : '') + np + (np === 1 ? ' ponto' : ' pontos') : '') + ' <span style="color:#888">(plano UTM ' + u.fuso + 'S, SIRGAS 2000)</span>';
    } catch (e) { el.textContent = ''; }
  },

  /* ── desenho e edição com o mouse (Leaflet-Geoman) ──────────────────── */
  _opEncaixe() {
    this.encaixe = !!(document.getElementById('edm-snap') || {}).checked;
    document.querySelectorAll('[data-encaixe]').forEach(i => { if (i.dataset.encaixe === 'rastrear') this.rastrear = i.checked; else this.modosEncaixe[i.dataset.encaixe] = i.checked; });
    const mo = document.getElementById('edp-modos'); if (mo) mo.hidden = !this.encaixe;
    this.tolEncaixe = Math.min(50, Math.max(3, parseInt((document.getElementById('edm-tol') || {}).value, 10) || 15));
  },
  _opPm() { return { snappable: this.encaixe, snapDistance: this.tolEncaixe, allowSelfIntersection: true, snapSegment: true }; },
  desenhar(forma) {
    const m = this._map;
    if (this._modo === forma) { this._encerrarModo(); return; }
    this._encerrarModo(true);
    this._modo = forma;
    m.pm.enableDraw(forma, Object.assign(this._opPm(), { continueDrawing: false, pathOptions: Object.assign({}, this.BASE), templineStyle: { color: '#e65100' }, hintlineStyle: { color: '#e65100', dashArray: '5 5' }, tooltips: true }));
    this._status('Desenhando: clique no mapa. Clique de novo no botão para cancelar.');
    this._desenhar();
  },
  _criada(e) {
    const f = e.layer.toGeoJSON(10);
    this._map.removeLayer(e.layer);
    f.properties = {};
    this._fg.addData(f);
    if (!this._map.hasLayer(this._fg)) this._fg.addTo(this._map);
    this._modo = null; this._apagarAlvo(); try { this._map.pm.disableDraw(); } catch (x) {}
    this._status('Feição criada.'); this._registrar(); this._desenhar();
  },
  modo(k) {
    if (this._modo === k) { this._encerrarModo(); return; }
    this._encerrarModo(true);
    const alvo = this._selecionadas().length ? this._selecionadas() : this._fg.getLayers();
    if (!alvo.length) return;
    this._modo = k; this._emEdicao = alvo;
    alvo.forEach(l => { if (!l.pm) return;
      if (k === 'vertices') l.pm.enable(this._opPm());
      else if (k === 'arrastar') l.pm.enableLayerDrag();
      else if (k === 'girar' && l.pm.enableRotate) l.pm.enableRotate();
    });
    this._status(k === 'vertices' ? 'Arraste os vértices; o ponto do meio da aresta cria um vértice; botão direito remove. Clique em Concluir.' :
                 k === 'arrastar' ? 'Arraste a feição. Clique em Concluir.' : 'Gire pela alça. Clique em Concluir.');
    this._desenhar();
  },
  _encerrarModo(silencioso) {
    const m = this._map; if (!m || !m.pm) return;
    const k = this._modo; if (!k) return;
    try { m.pm.disableDraw(); } catch (e) {}
    (this._emEdicao || []).forEach(l => { if (!l.pm) return; try { l.pm.disable(); if (l.pm.disableLayerDrag) l.pm.disableLayerDrag(); if (l.pm.disableRotate) l.pm.disableRotate(); } catch (e) {} });
    this._emEdicao = null; this._modo = null; this._apagarAlvo();
    if (k === 'vertices' || k === 'arrastar' || k === 'girar') { this._registrar(); if (!silencioso) this._status('Alteração registrada.'); }
    else if (!silencioso) this._status('');
    this._realcar(); this._desenhar();
  },

  /* ── geometria: apoio ───────────────────────────────────────────────── */
  async _utm(lon) {
    if (!window.proj4) await CamadasMapa._script('https://unpkg.com/proj4@2.15.0/dist/proj4.js', 'proj4');
    const fuso = Math.floor((lon + 180) / 6) + 1;
    return this._utmFuso(fuso);
  },
  _utmFuso(fuso) {
    const tr = window.proj4('EPSG:4326', '+proj=utm +zone=' + fuso + ' +south +ellps=GRS80 +units=m +no_defs');
    return { fuso, epsg: 31960 + fuso, ida: c => tr.forward([c[0], c[1]]), volta: c => tr.inverse([c[0], c[1]]) };
  },
  _aneis(g) {                       // todas as sequências de coordenadas da geometria
    if (!g) return [];
    switch (g.type) {
      case 'Point': return []; case 'MultiPoint': return [];
      case 'LineString': return [g.coordinates]; case 'MultiLineString': return g.coordinates;
      case 'Polygon': return g.coordinates; case 'MultiPolygon': return g.coordinates.flat(1);
      default: return [];
    }
  },
  _mapear(g, fn) {                  // aplica fn a cada coordenada
    const rec = c => (typeof c[0] === 'number' ? fn(c) : c.map(rec));
    return { type: g.type, coordinates: rec(g.coordinates) };
  },
  _area(r) { let s = 0; const o = r[0]; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += (a[0] - o[0]) * (b[1] - o[1]) - (b[0] - o[0]) * (a[1] - o[1]); } return s / 2; },
  _comp(r, fechado) { let s = 0; for (let i = 0; i < r.length - 1; i++) s += Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); return s; },
  _n(id, padrao) {                  // número digitado, aceitando vírgula decimal
    const v = String((document.getElementById(id) || {}).value || '').trim().replace(/\s/g, '');
    if (v === '') return padrao;
    const x = Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v);
    return Number.isFinite(x) ? x : NaN;
  },
  /** troca as feições selecionadas pelo resultado de fn(feature, utm) → feature | [features] | null */
  async _transformar(fn, manterSelecao) {
    const sel = this._selecionadas(); if (!sel.length) return 0;
    this._encerrarModo(true);
    const c = sel[0].getBounds ? sel[0].getBounds().getCenter() : sel[0].getLatLng();
    const u = await this._utm(c.lng);
    let n = 0; const novas = [];
    for (const l of sel) {
      const f = l.toGeoJSON(10); f.properties = Object.assign({}, (l.feature && l.feature.properties) || {});
      const r = fn(f, u);
      if (r === undefined) continue;
      this._sel.delete(L.stamp(l)); this._fg.removeLayer(l);
      (Array.isArray(r) ? r : r ? [r] : []).forEach(x => novas.push(x)); n++;
    }
    this._incluir(novas, manterSelecao !== false);
    return n;
  },
  _incluir(feats, selecionar) {
    const antes = new Set(this._fg.getLayers().map(l => L.stamp(l)));
    feats.forEach(f => { if (f && f.geometry) { f.properties = f.properties || {}; this._fg.addData(f); } });
    if (selecionar) this._fg.eachLayer(l => { if (!antes.has(L.stamp(l))) this._sel.add(L.stamp(l)); });
    if (!this._map.hasLayer(this._fg)) this._fg.addTo(this._map);
    this._realcar(); this._registrar(); this._desenhar();
  },
  _centroSel(u) {                   // centro (UTM) da caixa da seleção
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    this._selecionadas().forEach(l => { const b = l.getBounds ? l.getBounds() : L.latLngBounds([l.getLatLng(), l.getLatLng()]);
      [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]].forEach(c => { const p = u.ida(c); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); });
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  },

  /* ── operações sobre a seleção ──────────────────────────────────────── */
  excluir() { const n = this._selecionadas().length; this._selecionadas().forEach(l => this._fg.removeLayer(l)); this._sel.clear(); this._registrar(); this._status(n + (n === 1 ? ' feição excluída.' : ' feições excluídas.')); this._desenhar(); },
  async duplicar() {
    const sel = this._selecionadas(); if (!sel.length) return;
    const u = await this._utm((sel[0].getBounds ? sel[0].getBounds().getCenter() : sel[0].getLatLng()).lng);
    const d = 20 * this._mPorPx();                                  // 20 pixels de afastamento, para a cópia aparecer
    const semVinculo = o => { const x = Object.assign({}, o); delete x.cad_id; delete x.cad_origem; return x; };
    const novas = sel.map(l => { const f = l.toGeoJSON(10); return { type: 'Feature', properties: semVinculo((l.feature && l.feature.properties) || {}), geometry: this._mapear(f.geometry, c => { const p = u.ida(c); return u.volta([p[0] + d, p[1] - d]); }) }; });
    this._sel.clear(); this._incluir(novas, true); this._status('Cópia criada e selecionada.');
  },
  _mPorPx() { const m = this._map, c = m.getCenter(), p = m.latLngToContainerPoint(c); return m.distance(c, m.containerPointToLatLng([p.x + 1, p.y])); },
  async mover() {
    const de = this._n('edm-de', 0), dn = this._n('edm-dn', 0);
    if (!Number.isFinite(de) || !Number.isFinite(dn)) return this._status('Informe dE e dN em metros.', true);
    if (!de && !dn) return this._status('Deslocamento zero: nada a mover.', true);
    await this._transformar((f, u) => { f.geometry = this._mapear(f.geometry, c => { const p = u.ida(c); return u.volta([p[0] + de, p[1] + dn]); }); return f; });
    this._status('Seleção deslocada ' + this.num(de, 3) + ' m (E) e ' + this.num(dn, 3) + ' m (N).');
  },
  async girar() {
    const ang = this._n('edm-ang', NaN);
    if (!Number.isFinite(ang) || ang === 0) return this._status('Informe o ângulo em graus (positivo gira no sentido horário).', true);
    const sel = this._selecionadas(); if (!sel.length) return;
    const u0 = await this._utm((sel[0].getBounds ? sel[0].getBounds().getCenter() : sel[0].getLatLng()).lng), c = this._centroSel(u0);
    const a = -ang * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    await this._transformar((f, u) => { f.geometry = this._mapear(f.geometry, k => { const p = u.ida(k), x = p[0] - c[0], y = p[1] - c[1]; return u.volta([c[0] + x * cs - y * sn, c[1] + x * sn + y * cs]); }); return f; });
    this._status('Seleção girada ' + this.num(ang, 4) + '° no sentido horário.');
  },
  async espelhar(eixo) {
    const sel = this._selecionadas(); if (!sel.length) return;
    const u0 = await this._utm((sel[0].getBounds ? sel[0].getBounds().getCenter() : sel[0].getLatLng()).lng), c = this._centroSel(u0);
    await this._transformar((f, u) => { f.geometry = this._mapear(f.geometry, k => { const p = u.ida(k); return u.volta(eixo === 'h' ? [2 * c[0] - p[0], p[1]] : [p[0], 2 * c[1] - p[1]]); }); return f; });
    this._status('Seleção espelhada na ' + (eixo === 'h' ? 'horizontal.' : 'vertical.'));
  },
  nomear() {
    const sel = this._selecionadas(); if (sel.length !== 1) return;
    const v = String((document.getElementById('edm-nome') || {}).value || '').trim().slice(0, 80);
    const l = sel[0]; l.feature = l.feature || { type: 'Feature', properties: {} }; l.feature.properties = l.feature.properties || {};
    if (v) l.feature.properties.nome = v; else delete l.feature.properties.nome;
    this._registrar(); this._status(v ? 'Nome gravado.' : 'Nome removido.');
  },
  /** Roda uma função do Turf no plano UTM: a feição vai para "graus planos" (metros do plano ÷ metros por grau da esfera
   *  do Turf, em torno de uma origem local), de modo que as distâncias em metros valham no plano de projeção, como no memorial. */
  _emPlano(f, u, fn) {
    const K = 111195.0802;                                         // metros por grau na esfera do Turf (R = 6.371.008,8 m)
    let o = null; this._mapear(f.geometry, c => { if (!o) o = u.ida(c); return c; });
    const ida = c => { const q = u.ida(c); return [(q[0] - o[0]) / K, (q[1] - o[1]) / K]; }, volta = c => u.volta([c[0] * K + o[0], c[1] * K + o[1]]);
    const r = fn({ type: 'Feature', properties: {}, geometry: this._mapear(f.geometry, ida) });
    const conv = x => (x && x.geometry ? this._mapear(x.geometry, volta) : null);
    return Array.isArray(r) ? r.map(conv) : conv(r);
  },
  _lonDe(l) { return (l.getBounds ? l.getBounds().getCenter() : l.getLatLng()).lng; },
  async buffer() {
    const d = this._n('edm-dist', NaN); if (!Number.isFinite(d) || d === 0) return this._status('Informe a distância em metros.', true);
    const sel = this._selecionadas(); if (!sel.length) return;
    const u = await this._utm(this._lonDe(sel[0])), novas = [];
    sel.forEach(l => { const f = l.toGeoJSON(10); if (d < 0 && !/Polygon/.test(f.geometry.type)) return;
      const g = this._emPlano(f, u, x => turf.buffer(x, d, { units: 'meters', steps: 16 })); if (g) novas.push({ type: 'Feature', properties: { origem: 'buffer ' + d + ' m' }, geometry: g }); });
    if (!novas.length) return this._status('Nada gerado: distância negativa só vale para polígono, e ele precisa ser maior que o recuo.', true);
    this._sel.clear(); this._incluir(novas, true); this._status(novas.length + (novas.length === 1 ? ' polígono criado' : ' polígonos criados') + ' a ' + this.num(Math.abs(d), 2) + ' m.');
  },
  async paralela() {
    const d = this._n('edm-dist', NaN); if (!Number.isFinite(d) || d === 0) return this._status('Informe a distância em metros.', true);
    const sel = this._selecionadas().filter(l => /LineString/.test(l.toGeoJSON().geometry.type));
    if (!sel.length) return this._status('Selecione uma linha.', true);
    const u = await this._utm(this._lonDe(sel[0])), novas = [];
    sel.forEach(l => { const g = this._emPlano(l.toGeoJSON(10), u, x => turf.lineOffset(x, d, { units: 'meters' })); if (g) novas.push({ type: 'Feature', properties: { origem: 'paralela ' + d + ' m' }, geometry: g }); });
    this._sel.clear(); this._incluir(novas, true); this._status('Linha paralela criada a ' + this.num(Math.abs(d), 2) + ' m.');
  },
  async pontosNaLinha() {
    const sel = this._selecionadas(); if (sel.length !== 1 || sel[0].toGeoJSON().geometry.type !== 'LineString') return this._status('Selecione uma linha simples.', true);
    const u = await this._utm(this._lonDe(sel[0])), r = sel[0].toGeoJSON(10).geometry.coordinates.map(u.ida), total = this._comp(r, false);
    const partes = this._n('edm-partes', 0), passo = this._n('edm-passo', 0);
    const dist = [];
    if (partes >= 1 && Number.isInteger(partes)) { if (partes > 2000) return this._status('No máximo 2.000 partes.', true); for (let i = 0; i <= partes; i++) dist.push(total * i / partes); }
    else if (passo > 0) { if (total / passo > 2000) return this._status('Passo curto demais para esta linha (mais de 2.000 pontos).', true); for (let k = 0; k * passo <= total + 1e-9; k++) dist.push(Math.min(k * passo, total)); }
    else return this._status('Informe o passo em metros ou o número de partes.', true);
    const em = x => { let ac = 0; for (let i = 0; i < r.length - 1; i++) { const seg = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]);
        if (x <= ac + seg || i === r.length - 2) { const t = seg ? Math.min(1, Math.max(0, (x - ac) / seg)) : 0; return [r[i][0] + t * (r[i + 1][0] - r[i][0]), r[i][1] + t * (r[i + 1][1] - r[i][1])]; } ac += seg; } return r[r.length - 1]; };
    const novas = dist.map((x, i) => ({ type: 'Feature', properties: { ordem: i + 1, distancia_m: Math.round(x * 1000) / 1000 }, geometry: { type: 'Point', coordinates: u.volta(em(x)) } }));
    this._incluir(novas, false); this._status(novas.length + ' pontos criados ao longo de ' + this.num(total, 2) + ' m.');
  },
  operar(op) {
    const sel = this._selecionadas();
    const pols = sel.filter(l => this._tipo(l) === 'poligono').map(l => l.toGeoJSON(10));
    let r = null;
    try {
      if (op === 'envoltorio') r = turf.convex(turf.featureCollection(sel.map(l => l.toGeoJSON(10))));
      else if (pols.length < 2) return this._status('Selecione dois polígonos ou mais.', true);
      else if (op === 'unir') r = turf.union(turf.featureCollection(pols));
      else if (op === 'subtrair') r = turf.difference(turf.featureCollection(pols));
      else if (op === 'intersecao') r = turf.intersect(turf.featureCollection(pols));
    } catch (e) { return this._status('A operação falhou: ' + e.message, true); }
    if (!r || !r.geometry) return this._status(op === 'intersecao' ? 'Os polígonos não têm área em comum.' : 'A operação não gerou polígono.', true);
    const nome = { unir: 'união', subtrair: 'subtração', intersecao: 'interseção', envoltorio: 'envoltório' }[op];
    const origem = op === 'envoltorio' ? [] : this._origens(sel.filter(l => this._tipo(l) === 'poligono'));
    if (op !== 'envoltorio') sel.filter(l => this._tipo(l) === 'poligono').forEach(l => { this._sel.delete(L.stamp(l)); this._fg.removeLayer(l); });
    this._sel.clear(); this._incluir([{ type: 'Feature', properties: Object.assign({ origem: nome }, origem.length ? { cad_origem: origem } : {}), geometry: r.geometry }], true);
    this._status('Resultado da ' + nome + ' criado' + (op === 'envoltorio' ? '.' : '; os polígonos de origem saíram do desenho (Desfazer recupera).'));
  },
  async limparColineares() {
    const tol = this._n('edm-col', NaN) / 100; if (!(tol > 0) || tol > 1) return this._status('Informe a tolerância em centímetros (até 100).', true);
    let tirados = 0;
    const limpa = (r, fechado) => { let pts = r.slice(); if (fechado) pts.pop(); let mudou = true; const min = fechado ? 3 : 2;
      while (mudou && pts.length > min) { mudou = false; const ini = fechado ? 0 : 1, fim = fechado ? pts.length : pts.length - 1;
        for (let i = ini; i < fim; i++) { const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
          const dx = c[0] - a[0], dy = c[1] - a[1], c2 = dx * dx + dy * dy; let t = c2 ? ((b[0] - a[0]) * dx + (b[1] - a[1]) * dy) / c2 : 0; t = Math.max(0, Math.min(1, t));
          if (Math.hypot(b[0] - (a[0] + t * dx), b[1] - (a[1] + t * dy)) <= tol) { pts.splice(i, 1); tirados++; mudou = true; break; } } }
      if (fechado) pts.push(pts[0].slice()); return pts; };
    await this._transformar((f, u) => { const g = f.geometry, pol = /Polygon/.test(g.type); if (g.type === 'Point') return undefined;
      const ap = r => limpa(r.map(u.ida), pol).map(u.volta);
      f.geometry = { type: g.type, coordinates: g.type === 'LineString' ? ap(g.coordinates) : g.type === 'Polygon' || g.type === 'MultiLineString' ? g.coordinates.map(ap) : g.coordinates.map(p => p.map(ap)) }; return f; });
    this._status(tirados ? tirados + (tirados === 1 ? ' vértice colinear removido.' : ' vértices colineares removidos.') : 'Nenhum vértice colinear dentro da tolerância.');
  },
  async orientar() {
    await this._transformar(f => { if (!/Polygon/.test(f.geometry.type)) return undefined; return turf.rewind(f, { reverse: true }); });
    this._status('Polígonos orientados no sentido horário.');
  },

  /* dividir um polígono por uma linha que o atravessa (desmembramento) */
  async dividir() {
    const sel = this._selecionadas();
    const lp = sel.find(l => this._tipo(l) === 'poligono'), ll = sel.find(l => this._tipo(l) === 'linha');
    if (!lp || !ll || sel.length !== 2) return this._status('Selecione um polígono e uma linha que o atravesse.', true);
    const gp = lp.toGeoJSON(10).geometry, gl = ll.toGeoJSON(10).geometry;
    if (gp.type !== 'Polygon' || gp.coordinates.length !== 1 || gl.type !== 'LineString') return this._status('A divisão atende polígono simples (sem furo e de uma parte só) e linha simples.', true);
    const u = await this._utm(lp.getBounds().getCenter().lng);
    const anel = gp.coordinates[0].slice(0, -1).map(u.ida), corte = gl.coordinates.map(u.ida);
    const cruz = [];                                               // cruzamentos: { p, i (aresta do anel), t, j (trecho do corte), s }
    for (let j = 0; j < corte.length - 1; j++) for (let i = 0; i < anel.length; i++) {
      const a = anel[i], b = anel[(i + 1) % anel.length], c = corte[j], d = corte[j + 1];
      const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0];
      if (Math.abs(den) < 1e-12) continue;
      const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den, s = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
      if (t >= 0 && t < 1 && s >= 0 && s <= 1) cruz.push({ p: [a[0] + t * r[0], a[1] + t * r[1]], i, t, j, s });
    }
    cruz.sort((x, y) => (x.j + x.s) - (y.j + y.s));
    const unicos = cruz.filter((x, k) => k === 0 || Math.hypot(x.p[0] - cruz[k - 1].p[0], x.p[1] - cruz[k - 1].p[1]) > 1e-4);
    if (unicos.length !== 2) return this._status('A linha precisa cruzar a divisa do polígono exatamente duas vezes (cruzou ' + unicos.length + ').', true);
    const A = unicos[0], Bc = unicos[1];
    const meio = [A.p]; for (let j = A.j + 1; j <= Bc.j; j++) meio.push(corte[j]); meio.push(Bc.p);       // caminho do corte por dentro
    const lado = (de, ate) => { const pts = [de.p]; let i = de.i;                                           // pela divisa, de um cruzamento ao outro
      if (de.i === ate.i && ate.t > de.t) { pts.push(ate.p); return pts; }
      do { i = (i + 1) % anel.length; pts.push(anel[i]); } while (i !== ate.i); pts.push(ate.p); return pts; };
    const semRep = r => r.filter((p, k) => k === 0 || Math.hypot(p[0] - r[k - 1][0], p[1] - r[k - 1][1]) > 1e-6);
    const fecha = r => { const x = semRep(r); if (Math.hypot(x[0][0] - x[x.length - 1][0], x[0][1] - x[x.length - 1][1]) > 1e-6) x.push(x[0]); else x[x.length - 1] = x[0]; return x; };
    const p1 = fecha(lado(A, Bc).concat(meio.slice(1, -1).reverse())), p2 = fecha(lado(Bc, A).concat(meio.slice(1, -1)));
    const a1 = Math.abs(this._area(p1.slice(0, -1))), a2 = Math.abs(this._area(p2.slice(0, -1))), a0 = Math.abs(this._area(anel));
    if (p1.length < 4 || p2.length < 4 || a1 < 1e-4 || a2 < 1e-4 || Math.abs(a1 + a2 - a0) > Math.max(0.01, a0 * 1e-6))
      return this._status('Não foi possível dividir com esta linha (confira se ela atravessa o polígono de um lado ao outro).', true);
    const props = Object.assign({}, (lp.feature && lp.feature.properties) || {});
    const origem = this._origens([lp]); delete props.cad_id; if (origem.length) props.cad_origem = origem;
    const nome = props.nome || '';
    this._encerrarModo(true);
    [lp, ll].forEach(l => { this._sel.delete(L.stamp(l)); this._fg.removeLayer(l); });
    this._sel.clear();
    this._incluir([p1, p2].map((r, k) => ({ type: 'Feature', properties: Object.assign({}, props, { nome: (nome ? nome + ' — ' : '') + 'parte ' + (k + 1), origem: 'divisão' }), geometry: { type: 'Polygon', coordinates: [r.map(u.volta)] } })), true);
    this._status('Polígono dividido: ' + this.num(a1, 2) + ' m² e ' + this.num(a2, 2) + ' m² (soma ' + this.num(a1 + a2, 2) + ' m²). A linha de corte saiu do desenho.');
  },

  /* ── trazer feições ─────────────────────────────────────────────────── */
  trazerLote() {
    const f = window.CadastroMapa && CadastroMapa._ficha; if (!f || !f.geometria) return this._status('Abra a ficha de um lote do cadastro primeiro.', true);
    const nome = 'Lote ' + (f.cod_lote || 's/ código') + (f.quadra ? ', Quadra ' + f.quadra.nome : '');
    const g = f.geometria, partes = g.type === 'MultiPolygon' && g.coordinates.length === 1 ? { type: 'Polygon', coordinates: g.coordinates[0] } : g;
    this._incluir([{ type: 'Feature', properties: { nome, inscricao: f.inscricao || '', cod_lote: f.cod_lote || '', cad_id: f.id }, geometry: partes }], true);
    this._status(nome + ' copiado para o desenho (o cadastro não é alterado).');
  },
  trazerImportada() {
    const i = +((document.getElementById('edm-imp') || {}).value || 0), c = ((window.FerramentasMapa && FerramentasMapa._importadas) || [])[i];
    if (!c) return;
    const feats = c.camada.toGeoJSON(10).features;
    if (feats.length > 3000) return this._status('Camada grande demais para editar aqui (' + feats.length + ' feições; o limite é 3.000).', true);
    this._incluir(feats.map(f => ({ type: 'Feature', properties: Object.assign({}, f.properties || {}), geometry: f.geometry })), false);
    this._status(feats.length + ' feições copiadas de “' + c.nome + '”.');
  },

  /* ── memorial do polígono selecionado ───────────────────────────────── */
  memorial() {
    const sel = this._selecionadas(); if (sel.length !== 1 || this._tipo(sel[0]) !== 'poligono') return this._status('Selecione um polígono.', true);
    if (!window.CadastroMapa) return;
    const f = sel[0].toGeoJSON(10);
    const nome = (sel[0].feature && sel[0].feature.properties && sel[0].feature.properties.nome) || 'Polígono desenhado';
    CadastroMapa.abrirMemorial({ geometria: f.geometry, nome });
  },

  /* ── gravar no cadastro (perfil admin; fica no histórico, com motivo) ── */
  _origens(layers) {                // ids dos lotes do cadastro de onde vieram as feições
    const s = new Set();
    layers.forEach(l => { const p = (l.feature && l.feature.properties) || {}; if (p.cad_id) s.add(+p.cad_id); (p.cad_origem || []).forEach(i => s.add(+i)); });
    return [...s].filter(n => n > 0);
  },
  _htmlGravar(sel, um) {
    if (!(window.CadastroMapa && CadastroMapa._logado())) return '';
    const V = (i, pad) => this.esc(this._vals && i in this._vals ? this._vals[i] : pad), cam = (this._vals && this._vals['edg-cam']) || 'lotes';
    const p1 = um && um.feature && um.feature.properties || {};
    // os lotes de origem só são retirados quando o que se grava são lotes (unificação, desmembramento); em outra camada os ids não valem
    const atualiza = !!(um && p1.cad_id && cam === 'lotes'), origem = atualiza || cam !== 'lotes' ? [] : this._origens(sel);
    const edif = cam === 'edificacoes', temEdif = !!(window.EdificacoesCadastro && EdificacoesCadastro.habilitado());
    const zon = cam === 'zonas', temZon = !!(window.ViabilidadeCadastro && ViabilidadeCadastro.habilitado());
    const DV = window.TerritoriosCadastro && TerritoriosCadastro.habilitado() ? TerritoriosCadastro.DIV : null, div = !!(DV && DV[cam]);
    const SEC = !!(window.TerritoriosCadastro && TerritoriosCadastro.habilitadoSec && TerritoriosCadastro.habilitadoSec()), sec = SEC && cam === 'secoes';
    // a seleção é uma feição trazida do cadastro (ficha da entidade → Levar ao editor) e a camada escolhida é a dela: a gravação atualiza a geometria
    const reGrava = !!(um && p1.cad_feicao && p1.cad_camada === cam);
    const op = (v, t) => '<option value="' + v + '"' + (cam === v ? ' selected' : '') + '>' + t + '</option>';
    return '<h4>Gravar no cadastro (conforme o seu perfil)</h4><div class="edm-caixa">' +
      '<div class="edm-linha"><label>Camada <select id="edg-cam" onchange="EditorMapa._desenhar()">' + op('lotes', 'Lotes') + op('quadras', 'Quadras') + op('logradouros', 'Eixos de logradouro') + (temEdif ? op('edificacoes', 'Edificações') : '') + (temZon ? op('zonas', 'Zoneamento') : '') + (DV ? Object.keys(DV).map(k => op(k, DV[k].rotulo)).join('') : '') + (SEC ? op('secoes', 'Seções (faces de quadra)') : '') + '</select></label></div>' +
      (div && !reGrava ? '<div class="edm-linha"><label>Nome <input type="text" id="edg-dn" style="width:150px" maxlength="120" value="' + V('edg-dn', '') + '"></label>' +
        '<label>Código <input type="text" id="edg-dc" style="width:70px" maxlength="40" value="' + V('edg-dc', '') + '"></label></div>' +
        (cam === 'loteamentos' ? '<div class="edm-linha"><label>Situação <select id="edg-ls"><option value="">Não informada</option>' + TerritoriosCadastro.SIT_LOT.map(o => '<option value="' + o[0] + '"' + (V('edg-ls', '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
          '<label>Ato <input type="text" id="edg-la" style="width:130px" maxlength="300" placeholder="decreto, alvará…" value="' + V('edg-la', '') + '"></label></div>' : '') +
        '<div class="edm-nota">Cada polígono vira um registro de ' + DV[cam].rotulo.toLowerCase() + '. Com o nome em branco, vale a coluna “nome” (ou “' + DV[cam].um.toLowerCase() + '”) de cada feição copiada de arquivo importado; o código, a coluna “codigo”.</div>' : '') +
      (sec && !reGrava ? '<div class="edm-linha"><label>Código <input type="text" id="edg-sc" style="width:80px" maxlength="40" value="' + V('edg-sc', '') + '"></label>' +
        '<label>Logradouro <input type="text" id="edg-sl" style="width:150px" maxlength="200" value="' + V('edg-sl', '') + '"></label></div>' +
        '<div class="edm-linha"><label>Quadra <input type="text" id="edg-sq" style="width:60px" maxlength="60" value="' + V('edg-sq', '') + '"></label>' +
        '<label>Lado <select id="edg-sla"><option value="">—</option>' + TerritoriosCadastro.LADOS.map(o => '<option value="' + o[0] + '"' + (V('edg-sla', '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
        '<label>R$/m² <input type="text" id="edg-sv" style="width:70px" maxlength="20" placeholder="ex.: 150,00" value="' + V('edg-sv', '') + '"></label></div>' +
        '<div class="edm-nota">Cada linha vira uma seção (face de quadra). Com uma linha só, use os campos acima; com várias, deixe o código em branco: valem as colunas “codigo”, “logradouro”, “quadra”, “lado” e “valor” de cada feição copiada de arquivo importado. Para propor as faces pelas quadras, use “Divisões e seções” → Propor seções nesta área.</div>' : '') +
      (zon ? '<div class="edm-linha"><label>Sigla <input type="text" id="edg-zs" style="width:80px" maxlength="20" placeholder="ex.: ZR1" value="' + V('edg-zs', '') + '"></label>' +
        '<label>Nome <input type="text" id="edg-zn" style="width:150px" maxlength="120" value="' + V('edg-zn', '') + '"></label></div>' +
        '<div class="edm-nota">Cada polígono vira um polígono da zona. Com a sigla em branco, vale a coluna “sigla” (ou “zona”) de cada feição copiada de arquivo importado. Os parâmetros da zona são cadastrados em “Zonas e regras”.</div>' : '') +
      (edif ? '<div class="edm-linha"><label>Situação <select id="edg-sit">' + [['irregular', 'Irregular'], ['em_regularizacao', 'Em regularização'], ['regular', 'Regular'], ['', 'Não informada']].map(o => '<option value="' + o[0] + '"' + (((this._vals && 'edg-sit' in this._vals) ? this._vals['edg-sit'] : 'irregular') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
        '<label>Pavimentos <input type="number" id="edg-pav" min="1" max="99" step="1" style="width:56px" value="' + V('edg-pav', '1') + '"></label></div>' +
        '<div class="edm-nota">A área de projeção é a medida mostrada em “Seleção”, no plano UTM. Cada polígono vira uma edificação, ligada ao lote que a contém; os demais dados são preenchidos na ficha dela.</div>' : '') +
      (cam === 'lotes' && um ? '<div class="edm-linha"><label>Inscrição <input type="text" id="edg-insc" style="width:120px" maxlength="40" value="' + V('edg-insc', p1.inscricao || '') + '"></label>' +
        '<label>Lote <input type="text" id="edg-cod" style="width:60px" maxlength="40" value="' + V('edg-cod', p1.cod_lote || '') + '"></label></div>' : '') +
      '<div class="edm-linha"><label>Motivo <input type="text" id="edg-mot" style="width:230px" maxlength="300" placeholder="obrigatório" value="' + V('edg-mot', '') + '"></label></div>' +
      (origem.length ? '<div class="edm-linha"><label><input type="checkbox" id="edg-sub" checked> retirar do cadastro ' + (origem.length === 1 ? 'o lote de origem' : 'os ' + origem.length + ' lotes de origem') + ' (id ' + origem.join(', ') + ')</label></div>' : '') +
      '<div class="edm-nota">' + (atualiza ? 'A seleção é o lote id ' + p1.cad_id + ' do cadastro: a gravação <b>atualiza</b> a geometria e os dados dele.' :
        reGrava ? 'A seleção veio do cadastro (' + this.esc(p1.nome || cam) + ', nº ' + p1.cad_feicao + '): a gravação <b>atualiza só a geometria</b> dela; os dados se corrigem na ficha.' :
        sel.length ? 'A gravação <b>inclui</b> ' + sel.length + (sel.length === 1 ? ' feição nova' : ' feições novas') + ' na camada escolhida.' : 'Selecione as feições que vão para o cadastro.') + ' Tudo fica no histórico e pode ser restaurado.</div>' +
      '<div class="edm-linha"><button class="edm-b edm-pri" onclick="EditorMapa.gravarCadastro()"' + (sel.length ? '' : ' disabled') + '>💾 Gravar no cadastro</button></div></div>';
  },
  async gravarCadastro() {
    const sel = this._selecionadas(); if (!sel.length || !window.CadastroMapa) return;
    const v = id => String((document.getElementById(id) || {}).value || '').trim();
    const cam = v('edg-cam') || 'lotes', motivo = v('edg-mot');
    if (motivo.length < 5) return this._status('Informe o motivo da alteração (pelo menos 5 caracteres).', true);
    const linhas = cam === 'logradouros' || cam === 'secoes', tipoOk = l => (linhas ? this._tipo(l) === 'linha' : this._tipo(l) === 'poligono');
    if (!sel.every(tipoOk)) return this._status(linhas ? 'Para eixos de logradouro e seções, selecione só linhas.' : 'Para lotes, quadras, edificações, zoneamento e divisões territoriais, selecione só polígonos.', true);
    if (sel.length > 200) return this._status('Grave no máximo 200 feições por vez.', true);
    const um = sel.length === 1 ? sel[0] : null, p1 = (um && um.feature && um.feature.properties) || {};
    // zoneamento: sigla e nome do formulário; em branco, os da própria feição (coluna do arquivo importado, com qualquer caixa)
    const doArq = (l, nomes) => { const p = (l.feature && l.feature.properties) || {}, k = Object.keys(p).find(x => nomes.includes(x.toLowerCase()) && p[x] != null && String(p[x]).trim() !== ''); return k ? String(p[k]).trim() : ''; };
    const zona = l => ({ sigla: (v('edg-zs') || doArq(l, ['sigla', 'zona', 'zoneamento'])).toUpperCase(), nome: v('edg-zn') || doArq(l, ['nome', 'descricao', 'descrição']) || null });
    if (cam === 'zonas') { const sem = sel.filter(l => { const s = zona(l).sigla; return !s || s.length > 20; }).length; if (sem) return this._status(sem === sel.length ? 'Informe a sigla da zona (até 20 caracteres).' : sem + ' das feições selecionadas não têm sigla: informe a sigla ou selecione só as que têm.', true); }
    const DV = window.TerritoriosCadastro ? TerritoriosCadastro.DIV : {}, div = !!DV[cam];
    const divisao = l => { const um1 = (DV[cam] && DV[cam].um.toLowerCase()) || ''; const o = { nome: v('edg-dn') || doArq(l, ['nome', um1, um1.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), 'name']) || null, codigo: v('edg-dc') || doArq(l, ['codigo', 'código', 'cod']) || null };
      if (cam === 'loteamentos') Object.assign(o, { situacao: v('edg-ls') || null, ato: v('edg-la') || null }); return o; };
    const reGrava = !!(um && p1.cad_feicao && p1.cad_camada === cam), sec = cam === 'secoes';
    const secao = l => ({ codigo: v('edg-sc') || doArq(l, ['codigo', 'código', 'cod', 'secao', 'seção', 'face']) || null, logradouro: v('edg-sl') || doArq(l, ['logradouro', 'rua', 'nomelogr', 'nome']) || null,
      quadra: v('edg-sq') || doArq(l, ['quadra', 'qd']) || null, lado: v('edg-sla') || doArq(l, ['lado', 'paridade']) || null, valor_m2: v('edg-sv') || doArq(l, ['valor_m2', 'valor', 'vlm2', 'pgv']) || null });
    if (sec && !reGrava) {
      if (sel.length > 1 && v('edg-sc')) return this._status('Com mais de uma linha, deixe o código em branco: vale a coluna “codigo” de cada feição (ou grave uma linha por vez).', true);
      const sem = sel.filter(l => { const c = secao(l).codigo; return !c || c.length > 40; }).length;
      if (sem) return this._status(sem === sel.length ? 'Informe o código da seção (até 40 caracteres).' : sem + ' das linhas selecionadas não têm código: informe ou selecione só as que têm.', true);
    }
    if (div && !reGrava) { const sem = sel.filter(l => { const n = divisao(l).nome; return !n || n.length > 120; }).length; if (sem) return this._status(sem === sel.length ? 'Informe o nome (até 120 caracteres).' : sem + ' das feições selecionadas não têm nome: informe o nome ou selecione só as que têm.', true); }
    const props = l => { if (cam === 'edificacoes') return { situacao: v('edg-sit') || null, pavimentos: v('edg-pav') || null };
      if (div) return divisao(l);
      if (sec) return secao(l);
      if (cam === 'zonas') return zona(l);
      const p = Object.assign({}, (l.feature && l.feature.properties) || {}); if (um && cam === 'lotes') { p.inscricao = v('edg-insc'); p.cod_lote = v('edg-cod'); } return p; };
    this._encerrarModo(true);
    try {
      if (um && p1.cad_id && cam === 'lotes') {
        if (!window.confirm('Atualizar no cadastro o lote id ' + p1.cad_id + ' com a geometria e os dados do desenho?')) return;
        await CadastroMapa._enviar('PUT', '/feicao/lotes/' + p1.cad_id, { motivo, geometry: um.toGeoJSON(10).geometry, properties: { inscricao: v('edg-insc'), cod_lote: v('edg-cod') } });
        this._status('Lote id ' + p1.cad_id + ' atualizado no cadastro.');
      } else if (reGrava) {
        if (!window.confirm('Atualizar no cadastro a geometria de “' + (p1.nome || cam) + '” (nº ' + p1.cad_feicao + ') com a do desenho?')) return;
        await CadastroMapa._enviar('PUT', '/feicao/' + cam + '/' + p1.cad_feicao, { motivo, geometry: um.toGeoJSON(10).geometry });
        this._status('Geometria de “' + (p1.nome || cam) + '” atualizada no cadastro.');
      } else {
        const sub = cam === 'lotes' && (document.getElementById('edg-sub') || {}).checked ? this._origens(sel) : [];
        if (!window.confirm('Incluir ' + sel.length + (sel.length === 1 ? ' feição' : ' feições') + ' no cadastro' + (sub.length ? ' e retirar ' + sub.length + (sub.length === 1 ? ' lote de origem' : ' lotes de origem') : '') + '?')) return;
        const r = await CadastroMapa._enviar('POST', '/feicoes', { camada: cam, motivo, substitui: sub, feicoes: sel.map(l => ({ geometry: l.toGeoJSON(10).geometry, properties: props(l) })) });
        sel.forEach((l, i) => { l.feature = l.feature || { type: 'Feature', properties: {} }; const p = l.feature.properties = cam === 'edificacoes' || cam === 'zonas' || div || sec ? Object.assign({}, l.feature.properties) : props(l); delete p.cad_origem; if (cam === 'lotes') p.cad_id = r.criadas[i]; else delete p.cad_id; });
        this._status(r.criadas.length + (r.criadas.length === 1 ? ' feição incluída' : ' feições incluídas') + ' no cadastro' + (r.retiradas.length ? '; ' + r.retiradas.length + ' de origem retirada(s)' : '') + '.');
      }
      if (this._vals) delete this._vals['edg-mot'];
      const m = document.getElementById('edg-mot'); if (m) m.value = '';
      this._registrar(); CadastroMapa.recarregar(); if (cam === 'edificacoes' && window.EdificacoesCadastro) EdificacoesCadastro.aposGravar();
      if (cam === 'zonas' && window.ViabilidadeCadastro) ViabilidadeCadastro.aposGravar();
      if (div && window.TerritoriosCadastro) TerritoriosCadastro.aposGravar(cam);
      if (sec && window.TerritoriosCadastro) TerritoriosCadastro.aposGravar('secoes', reGrava ? 0 : sel.length);
      if (CadastroMapa._resumo && !CadastroMapa._resumo.disponivel) { CadastroMapa._ibge = null; CadastroMapa.verificar(); }
      this._desenhar();
    } catch (e) { this._status(e.message, true); }
  },

  /* ── criar por coordenadas ou por azimute e distância ───────────────── */
  abrirCoordenadas() {
    const c = document.getElementById('edm-coord'); if (!c) return;
    if (c.firstChild) { c.innerHTML = ''; this._limparPrevia(); return; }
    const ctr = this._map.getCenter(), fuso = Math.floor((ctr.lng + 180) / 6) + 1;
    const op = (v, t) => '<option value="' + v + '"' + (String(v) === String(fuso) ? ' selected' : '') + '>' + t + '</option>';
    c.innerHTML = '<div class="edm-caixa">' +
      '<div class="edm-linha"><label>Criar <select id="edc-tipo"><option value="poligono">polígono</option><option value="linha">linha</option><option value="ponto">pontos</option></select></label>' +
      '<label>por <select id="edc-modo" onchange="EditorMapa._dicaCoord()"><option value="lista">lista de vértices</option><option value="azimute">azimute e distância</option></select></label></div>' +
      '<div class="edm-linha"><label>Sistema <select id="edc-src" onchange="EditorMapa._dicaCoord()">' + op(21, 'UTM 21S · SIRGAS 2000') + op(22, 'UTM 22S · SIRGAS 2000') + op(23, 'UTM 23S · SIRGAS 2000') +
        '<option value="geo">graus decimais (latitude longitude)</option></select></label></div>' +
      '<div class="edm-nota" id="edc-dica"></div>' +
      '<textarea id="edc-txt" rows="6" spellcheck="false"></textarea>' +
      '<div class="edm-linha">' + '<button class="edm-b" onclick="EditorMapa.previaCoordenadas()">👁 Prévia</button><button class="edm-b edm-pri" onclick="EditorMapa.criarCoordenadas()">Criar</button>' +
        '<button class="edm-b" onclick="EditorMapa.abrirCoordenadas()">Fechar</button></div>' +
      '<div id="edc-msg" class="edm-nota"></div></div>';
    this._dicaCoord();
  },
  _dicaCoord() {
    const modo = (document.getElementById('edc-modo') || {}).value, src = (document.getElementById('edc-src') || {}).value, d = document.getElementById('edc-dica'); if (!d) return;
    const par = src === 'geo' ? 'latitude longitude (ex.: -29,2336395 -51,3379570)' : 'E N em metros (ex.: 467157,210 6766081,378)';
    d.innerHTML = modo === 'lista' ? 'Um vértice por linha: ' + par + '. Separe os dois valores por espaço, tabulação ou ponto e vírgula.'
      : 'Primeira linha: ponto inicial, ' + par + '. Demais linhas: azimute e distância (ex.: 101°15\'37" 13,10 ou 101,2603 13,10). Azimute a partir do norte da quadrícula, sentido horário.';
  },
  _numTxt(t, utm) {
    let v = String(t).trim().replace(/[;,]$/, '');
    if (v === '') return NaN;
    if (v.includes(',') && v.includes('.')) v = v.replace(/\./g, '').replace(',', '.');
    else if (v.includes(',')) v = v.replace(',', '.');
    else if (utm && /^-?\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
    return Number(v);
  },
  _angTxt(t) {                      // 101°15'37" | 101 15 37 | 101,2603
    const m = /^(-?\d+)[°ºd\s]+(\d+)['′m\s]+(\d+(?:[.,]\d+)?)["″s]?$/.exec(String(t).trim());
    if (m) return Math.abs(+m[1]) + (+m[2]) / 60 + Number(m[3].replace(',', '.')) / 3600;
    return this._numTxt(t, false);
  },
  async _lerCoordenadas() {
    const v = id => (document.getElementById(id) || {}).value || '';
    const tipo = v('edc-tipo'), modo = v('edc-modo'), src = v('edc-src'), erros = [], avisos = [];
    const linhas = v('edc-txt').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!window.proj4) await CamadasMapa._script('https://unpkg.com/proj4@2.15.0/dist/proj4.js', 'proj4');
    const geo = src === 'geo';
    let u = geo ? null : this._utmFuso(+src);
    const pts = [];                                                 // sempre em [lon, lat]
    const par = (s, n) => {
      const t = s.split(/[\s;]+/).filter(Boolean);
      if (t.length !== 2) { erros.push('Linha ' + n + ': esperados dois valores, vieram ' + t.length + '.'); return null; }
      const a = this._numTxt(t[0], !geo), b = this._numTxt(t[1], !geo);
      if (!Number.isFinite(a) || !Number.isFinite(b)) { erros.push('Linha ' + n + ': valor que não é número.'); return null; }
      if (geo) { if (a < -90 || a > 90 || b < -180 || b > 180) { erros.push('Linha ' + n + ': latitude ou longitude fora da faixa.'); return null; } return [b, a]; }
      if (a < 100000 || a > 900000 || b < 1000000 || b > 10000000) { erros.push('Linha ' + n + ': E deve ficar entre 100.000 e 900.000 e N entre 1.000.000 e 10.000.000.'); return null; }
      return u.volta([a, b]);
    };
    if (modo === 'lista') linhas.forEach((s, i) => { const p = par(s, i + 1); if (p) pts.push(p); });
    else if (linhas.length) {
      const p0 = par(linhas[0], 1);
      if (p0) {
        if (geo) u = this._utmFuso(Math.floor((p0[0] + 180) / 6) + 1);
        let at = u.ida(p0); pts.push(p0);
        linhas.slice(1).forEach((s, i) => {
          const t = s.split(/\s{2,}|[;\t]+|\s+(?=[\d.,]+$)/).map(x => x.trim()).filter(Boolean);
          if (t.length !== 2) { erros.push('Linha ' + (i + 2) + ': esperados azimute e distância.'); return; }
          const az = this._angTxt(t[0]), d = this._numTxt(t[1], false);
          if (!Number.isFinite(az) || az < 0 || az >= 360) { erros.push('Linha ' + (i + 2) + ': azimute deve ficar entre 0 e 360°.'); return; }
          if (!(d > 0)) { erros.push('Linha ' + (i + 2) + ': distância deve ser maior que zero.'); return; }
          at = [at[0] + d * Math.sin(az * Math.PI / 180), at[1] + d * Math.cos(az * Math.PI / 180)]; pts.push(u.volta(at));
        });
      }
    }
    if (!linhas.length) erros.push('Digite as coordenadas.');
    let feats = [];
    if (!erros.length) {
      const dif = pts.filter((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) > 1e-10 || Math.abs(p[1] - pts[i - 1][1]) > 1e-10);
      if (pts.some(p => p[1] > 6 || p[1] < -34.5 || p[0] < -74.5 || p[0] > -34)) avisos.push('Há ponto fora do território brasileiro: confira o sistema e o fuso.');
      if (tipo === 'ponto') feats = dif.map((p, i) => ({ type: 'Feature', properties: { ordem: i + 1 }, geometry: { type: 'Point', coordinates: p } }));
      else if (tipo === 'linha') { if (dif.length < 2) erros.push('Uma linha precisa de pelo menos 2 vértices diferentes.'); else feats = [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: dif } }]; }
      else {
        const r = dif.slice(); if (r.length > 1 && Math.abs(r[0][0] - r[r.length - 1][0]) < 1e-10 && Math.abs(r[0][1] - r[r.length - 1][1]) < 1e-10) r.pop();
        if (modo === 'azimute' && r.length > 3) {                   // erro de fechamento do caminhamento
          const uu = u || this._utmFuso(Math.floor((r[0][0] + 180) / 6) + 1), a = uu.ida(pts[0]), z = uu.ida(pts[pts.length - 1]), e = Math.hypot(a[0] - z[0], a[1] - z[1]);
          if (e > 0.0005) avisos.push('O caminhamento não fecha no ponto inicial: faltam ' + this.num(e, 3) + ' m. O polígono é fechado ligando o último vértice ao primeiro.');
        }
        if (r.length < 3) erros.push('Um polígono precisa de pelo menos 3 vértices diferentes.');
        else { const f = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [r.concat([r[0]])] } };
          if (turf.kinks(f).features.length) erros.push('Os lados do polígono se cruzam: confira a ordem dos vértices.'); else feats = [f]; }
      }
    }
    return { feats, erros, avisos };
  },
  _limparPrevia() { if (this._previa && this._map) { this._map.removeLayer(this._previa); this._previa = null; } },
  _msgCoord(r, ok) {
    const m = document.getElementById('edc-msg'); if (!m) return;
    m.innerHTML = r.erros.map(e => '<div class="edm-alerta">✖ ' + this.esc(e) + '</div>').join('') + r.avisos.map(e => '<div style="color:#8a5a00">⚠ ' + this.esc(e) + '</div>').join('') + (ok ? '<div style="color:#1f6f43">✓ ' + this.esc(ok) + '</div>' : '');
  },
  async previaCoordenadas() {
    const r = await this._lerCoordenadas(); this._limparPrevia();
    if (r.feats.length) {
      this._previa = L.geoJSON(r.feats, { style: { color: '#1565c0', weight: 2, dashArray: '6 5', fillOpacity: 0.1 }, pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 5, color: '#1565c0' }), interactive: false }).addTo(this._map);
      const b = this._previa.getBounds(); if (b.isValid()) this._map.fitBounds(b, { maxZoom: 19, padding: [60, 60] });
    }
    this._msgCoord(r, r.feats.length ? 'Prévia no mapa (tracejado azul). Clique em Criar para confirmar.' : '');
    return r;
  },
  async criarCoordenadas() {
    const r = await this._lerCoordenadas();
    if (!r.feats.length) { this._msgCoord(r); return; }
    this._limparPrevia(); this._sel.clear();
    this._incluir(r.feats, true);
    const b = L.geoJSON(r.feats).getBounds(); if (b.isValid()) this._map.fitBounds(b, { maxZoom: 19, padding: [60, 60] });
    this._msgCoord(r, r.feats.length + (r.feats.length === 1 ? ' feição criada.' : ' feições criadas.'));
    this._status('Criado por coordenadas.');
  },

  _css() {
    if (document.getElementById('edm-css')) return;
    const st = document.createElement('style'); st.id = 'edm-css';
    st.textContent = `
      .edm-painel{position:absolute;left:54px;top:10px;width:366px;max-height:calc(100% - 50px);overflow:auto;z-index:1100;
        background:#fff;color:#222;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.35);font:12px/1.45 var(--font,system-ui);padding:9px 11px}
      .edm-painel h3{margin:0 18px 4px 0;font-size:14px;color:#111}
      .edm-painel h4{margin:9px 0 3px;font-size:11px;text-transform:uppercase;color:#555;letter-spacing:.3px}
      .edm-x{position:absolute;right:6px;top:4px;border:0;background:none;font-size:17px;cursor:pointer;color:#555}
      .edm-linha{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;margin:3px 0}
      .edm-linha label{display:flex;align-items:center;gap:4px;color:#333}
      .edm-b{border:1px solid #bbb;background:#f6f6f6;color:#222;border-radius:4px;cursor:pointer;padding:3px 7px;font-size:12px}
      .edm-b:hover:not(:disabled){background:#e9f2ec}.edm-b:disabled{opacity:.45;cursor:default}
      .edm-b.edm-on{background:#1565c0;border-color:#1565c0;color:#fff}.edm-b.edm-pri{background:#1f6f43;border-color:#1f6f43;color:#fff}
      .edm-painel input[type=text],.edm-painel input[type=number],.edm-painel select,.edm-painel textarea{
        background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:2px 4px;font-size:12px}
      .edm-painel input[type=text]{width:58px}.edm-painel input[type=number]{width:48px}
      .edm-painel textarea{width:100%;box-sizing:border-box;font-family:ui-monospace,Consolas,monospace;font-size:11.5px}
      .edm-caixa{background:#f7f9f8;border:1px solid #dde5e0;border-radius:5px;padding:6px 8px;margin:4px 0}
      .edm-nota{color:#666;font-size:10.5px;margin:3px 0}
      #edp-modos[hidden]{display:none}.edp-encaixe{white-space:nowrap;margin:10px 0 0 10px;font:11px system-ui,sans-serif;color:#fff;background:#d81b60;border-radius:3px;padding:0 4px;width:auto!important;height:auto!important}
      .edm-status{margin-top:6px;font-size:11.5px;color:#1f6f43;min-height:16px}.edm-alerta{color:#b23b00!important}
    `;
    document.head.appendChild(st);
  },
};
window.EditorMapa = EditorMapa;

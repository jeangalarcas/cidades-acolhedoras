/**
 * SGA — Camadas Oficiais IBGE + Análise Espacial (public/src/services/geoOficial.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Camadas vetoriais de FONTES OFICIAIS, servidas como GeoJSON estático
 * (processadas da fonte primária, sem edição de conteúdo):
 *   • Limite estadual RS ....... IBGE, Malha Territorial 2022 (EPSG:4674)
 *   • Municípios RS (499*) ..... IBGE, Malha Municipal 2022 (*inclui Lagoa dos
 *                                Patos e Lagoa Mirim, presentes na malha oficial)
 *   • Bairros (RS inteiro) ..... IBGE, Malha de Bairros CD2022 + Agregados por
 *                                bairros do Censo 2022 (v0001 pessoas, v0002
 *                                domicílios, v0007 ocupados — dicionário oficial).
 *                                2.240 bairros em 162 municípios; os demais 335
 *                                municípios (incl. Quaraí) NÃO têm bairro
 *                                delimitado no CD2022 (lacuna do próprio IBGE).
 *   • Rios (BC250) ............. IBGE BC250 v2025, trechos de drenagem COM NOME
 *                                (16.631 trechos no RS; atributos nome, tipo,
 *                                regime, largura média quando publicada)
 *   • Lagos/Massas d'água ...... IBGE BC250 v2025, massa_dagua (5.658 no RS)
 * Geometrias simplificadas p/ web (Douglas-Peucker via mapshaper) — para uso
 * cartográfico de visualização; medições oficiais devem usar a fonte primária.
 * Todas as camadas iniciam DESLIGADAS; labels conforme zoom.
 *
 * Desenho (F005; Luiziana nº 7, Treze de Maio nº 18): por padrão as camadas são desenhadas por blocos vetoriais MVT/PBF
 * gravados em public/data/tiles (gerados dos mesmos arquivos por scripts/gerar-tiles-oficiais.mjs), com o leitor e a
 * grade de tilesVetoriais.js: só os blocos da tela são baixados, em vez do arquivo inteiro. As "Zonas de risco" do mapa
 * (círculo por município) seguem o mesmo caminho. O botão "🧩 Blocos vetoriais (MVT)" da barra IBGE volta ao GeoJSON
 * inteiro (a escolha fica neste navegador); sem o índice dos blocos, o GeoJSON entra sozinho. A Análise Espacial, a
 * exportação e as demais contas continuam lendo o GeoJSON, que tem a geometria sem o arredondamento para a grade do bloco.
 */
/* Valores do Censo por bairro: o IBGE publica "." quando não há dado ou há sigilo
 * (ex.: Ilha das Graças/Canoas, Industrial/Esteio). Esses valores não são zero:
 * ficam como "sem dado" e fora dos totais, para não virar NaN. */
const _numIBGE = v => { if (v == null || v === '') return null; const n = Number(String(v).trim()); return Number.isFinite(n) ? n : null; };
const _fmtIBGE = (v, semDado) => { const n = _numIBGE(v); return n == null ? (semDado || '—') : n.toLocaleString('pt-BR'); };

const GeoOficial = {
  _defs: {
    uf:      { arq: 'uf_rs.geojson',           rotulo: 'Limite RS',       geometria: 'poligono', estilo: { color: '#e8f0ec', weight: 2.5, fillOpacity: 0, dashArray: '2 6' } },
    mun:     { arq: 'municipios_rs.geojson',   rotulo: 'Municípios',      geometria: 'poligono', estilo: { color: '#8aa79b', weight: 1, fillOpacity: 0.02, fillColor: '#8aa79b' } },
    bairros: { arq: 'bairros_rs.geojson',      rotulo: 'Bairros',         geometria: 'poligono', estilo: { color: '#E8A23A', weight: 1.4, fillOpacity: 0.10, fillColor: '#E8A23A' } },
    rios:    { arq: 'hidro_rios_rs.geojson',   rotulo: 'Rios BC250',      geometria: 'linha',    estilo: { color: '#3C8DBC', opacity: 0.85 } },          // a espessura segue a largura do rio
    massas:  { arq: 'hidro_massas_rs.geojson', rotulo: 'Massas d’água',   geometria: 'poligono', estilo: { color: '#1B6B8C', weight: 1, fillColor: '#2980B9', fillOpacity: 0.28 } },
  },
  _dados: {}, _layers: {}, _carregando: {},

  _mapa() {
    return (window.SGA_MAPAS || []).find(m => m._container && m._container.id === 'leaflet-map')
        || (window.SGA_MAPAS || [])[0] || null;
  },

  async dados(id) {
    if (this._dados[id]) return this._dados[id];
    const r = await fetch('/data/geo/' + this._defs[id].arq);
    if (!r.ok) throw new Error(this._defs[id].arq + ' HTTP ' + r.status);
    this._dados[id] = await r.json();
    return this._dados[id];
  },

  async toggle(id) {
    const mapa = this._mapa(); const btn = document.getElementById('lg-' + id);
    if (!mapa || this._carregando[id]) return;
    if (this._layers[id] && this._layers[id]._mapaDe && this._layers[id]._mapaDe !== mapa) delete this._layers[id];     // camada por blocos feita para outro mapa
    if (this._layers[id] && mapa.hasLayer(this._layers[id])) {
      mapa.removeLayer(this._layers[id]);
      if (btn) btn.className = 'layer-btn';
      return;
    }
    if (!this._layers[id]) {
      this._carregando[id] = true;
      if (btn) btn.textContent = '⏳ ' + this._defs[id].rotulo;
      try {
        const ind = await this.indiceTiles();
        this._layers[id] = ind && ind.camadas[id] ? this._construirTiles(id, mapa) : this._construir(id, await this.dados(id), mapa);
      } catch (e) { console.warn('[GeoOficial]', id, e.message); }
      this._carregando[id] = false;
      if (btn) btn.textContent = this._btnRotulo(id);
    }
    if (this._layers[id]) {
      this._layers[id].addTo(mapa);
      if (btn) btn.className = 'layer-btn on-blue';
    }
  },

  _btnRotulo(id) {
    return { uf: '🗺 Limite RS', mun: '🔲 Municípios', bairros: '🏘 Bairros',
             rios: '〰 Rios BC250', massas: '🔵 Lagos/Massas' }[id] || this._defs[id].rotulo;
  },

  _construir(id, gj, mapa) {
    const T = { sticky: true }, E = this._defs[id].estilo;
    if (id === 'uf') {
      return L.geoJSON(gj, {
        style: E,
        onEachFeature: (f, ly) => ly.bindTooltip('<b>Rio Grande do Sul</b><br>IBGE · Malha Territorial 2022', T),
      });
    }
    if (id === 'mun') {
      const ly = L.geoJSON(gj, {
        style: E,
        onEachFeature: (f, l) => {
          const p = f.properties;
          l.bindTooltip('<b>' + p.NM_MUN + '</b><br>IBGE ' + p.CD_MUN + ' · ' +
                        (+p.AREA_KM2).toLocaleString('pt-BR') + ' km²<br>Fonte: IBGE Malha Municipal 2022', T);
        },
      });
      this._labelsPorZoom(mapa, ly, 'NM_MUN', 10, 'geo-label');
      return ly;
    }
    if (id === 'bairros') {
      const ly = L.geoJSON(gj, {
        style: E,
        onEachFeature: (f, l) => {
          const p = f.properties;
          l.bindPopup('<b>' + p.NM_BAIRRO + '</b> · ' + p.NM_MUN +
            '<br>População: <b>' + _fmtIBGE(p.pessoas, 'sem dado (IBGE)') + '</b>' + (_numIBGE(p.pessoas) != null ? ' pessoas' : '') +
            '<br>Domicílios: <b>' + _fmtIBGE(p.domicilios, 'sem dado (IBGE)') + '</b>' +
            ' (' + _fmtIBGE(p.dom_ocupados) + ' ocupados)' +
            '<br>Área: ' + (_numIBGE(p.area_km2) != null ? _numIBGE(p.area_km2).toFixed(2) : '—') + ' km² · Densidade: ' +
            _fmtIBGE(p.dens_hab_km2) + ' hab/km²' +
            '<br><span style="opacity:.65">Censo 2022 (IBGE) · Agregados por bairros</span>');
        },
      });
      this._labelsPorZoom(mapa, ly, 'NM_BAIRRO', 12, 'geo-label geo-label-amber');
      return ly;
    }
    if (id === 'rios') {
      return L.geoJSON(gj, {
        style: f => Object.assign({}, E, { weight: (f.properties.larguramed || 0) > 100 ? 2.4 : (f.properties.larguramed || 0) > 30 ? 1.6 : 1 }),
        onEachFeature: (f, l) => {
          const p = f.properties;
          l.bindTooltip('<b>' + (p.nome || '—') + '</b>' +
            '<br>Classe: ' + (p.tipotrecho || '—') + ' · Regime: ' + (p.regime || '—') +
            (p.larguramed != null ? '<br>Largura média: ' + p.larguramed + ' m' : '') +
            '<br><span style="opacity:.65">IBGE BC250 v2025 · vazão não publicada nesta base</span>', T);
        },
      });
    }
    if (id === 'massas') {
      return L.geoJSON(gj, {
        style: E,
        onEachFeature: (f, l) => {
          const p = f.properties;
          l.bindTooltip('<b>' + (p.nome || 'Massa d’água sem nome') + '</b>' +
            '<br>Tipo: ' + (p.tipomassad || '—') + ' · Regime: ' + (p.regime || '—') +
            '<br><span style="opacity:.65">IBGE BC250 v2025</span>', T);
        },
      });
    }
  },

  /* ── blocos vetoriais (MVT/PBF) gravados em public/data/tiles ───────────── */
  _modoTiles: null, _ind: undefined, _indP: null, _tiles: {}, _cacheTiles: new Map(), _dica: null,
  ROTULOS: { mun: { campo: 'NM_MUN', zmin: 10, classe: 'geo-rot' }, bairros: { campo: 'NM_BAIRRO', zmin: 12, classe: 'geo-rot geo-rot-amber' } },

  /** os blocos estão ligados? (padrão: sim; "geojson" guardado neste navegador desliga) */
  modoTiles() {
    if (this._modoTiles == null) { let v = null; try { v = localStorage.getItem('sga_oficiais_modo'); } catch (_) {} this._modoTiles = v !== 'geojson'; }
    return this._modoTiles;
  },
  /** o índice dos blocos (public/data/tiles/indice.json) ou null: modo GeoJSON, arquivo ausente ou ilegível */
  async indiceTiles() {
    if (!this.modoTiles() || !window.TilesVetoriais) { this._botaoTiles(); return null; }
    if (this._ind !== undefined) { this._botaoTiles(); return this._ind; }
    if (!this._indP) this._indP = fetch('/data/tiles/indice.json').then(r => { if (!r.ok) throw new Error('indice.json HTTP ' + r.status); return r.json(); })
      .then(j => { if (!j || !j.camadas || !j.versao) throw new Error('índice dos blocos inválido'); return j; })
      .catch(e => { console.warn('[GeoOficial] blocos vetoriais indisponíveis, usando GeoJSON:', e.message); return null; })
      .then(j => { this._ind = j; this._indP = null; this._botaoTiles(); return j; });
    return this._indP;
  },
  camposDe(id) { const c = this._ind && this._ind.camadas[id]; return c && this._tiles[id] ? c.campos.slice() : null; },
  _botaoTiles() {
    const b = document.getElementById('of-tiles'); if (!b) return;
    const on = this.modoTiles() && this._ind !== null;
    b.className = on ? 'layer-btn on-blue' : 'layer-btn';
    const st = document.getElementById('of-status');
    if (st) st.textContent = this.modoTiles() && this._ind === null ? 'Blocos vetoriais indisponíveis: camadas em GeoJSON.' : '';
  },
  /** liga ou desliga o desenho por blocos; as camadas ligadas continuam ligadas, só muda a forma de desenhar */
  async alternarTiles(forcar) {
    const ligar = forcar == null ? !this.modoTiles() : !!forcar, mapa = this._mapa();
    if (ligar === this.modoTiles() && !(ligar && this._ind === null)) return;
    this._modoTiles = ligar; this._ind = undefined;
    try { localStorage.setItem('sga_oficiais_modo', ligar ? 'tiles' : 'geojson'); } catch (_) {}
    const ligadas = Object.keys(this._defs).filter(k => this._layers[k] && mapa && mapa.hasLayer(this._layers[k]));
    Object.keys(this._layers).forEach(k => { if (mapa && mapa.hasLayer(this._layers[k])) mapa.removeLayer(this._layers[k]); delete this._layers[k]; });
    this._tiles = {}; this._esconderDica();
    await this.indiceTiles(); this._botaoTiles();
    for (const k of ligadas) await this.toggle(k);                       // volta a ligar, agora no outro modo
    // as camadas que vêm do banco (escoamento, manchas, simulação e bacias) seguem a mesma escolha
    try { if (typeof CamadasCheia !== 'undefined' && CamadasCheia.aoTrocarModo) CamadasCheia.aoTrocarModo(); } catch (e) { console.warn('GeoOficial: camadas de cheia', e); }
    try { if (typeof BaciasCamada !== 'undefined' && BaciasCamada.aoTrocarModo) BaciasCamada.aoTrocarModo(); } catch (e) { console.warn('GeoOficial: bacias', e); }
    if (window.MapUtils && MapUtils.refazerRisco) MapUtils.refazerRisco();
  },

  _css() {
    if (document.getElementById('geo-tiles-css')) return;
    const st = document.createElement('style'); st.id = 'geo-tiles-css';
    st.textContent = '.tv-rot{background:none;border:none}.tv-rot>span{position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;display:inline-block;cursor:pointer}' +
      '.tv-rot>span.geo-rot{color:#000;font:700 10px/1.2 var(--font,system-ui);padding:0 2px;pointer-events:none;text-shadow:0 1px 3px rgba(255,255,255,.95),0 0 6px rgba(255,255,255,.8)}' +
      '.tv-rot>span.geo-rot-amber{color:#6B4A00}.tv-rot>span.geo-rot-risco{font-size:9px;text-shadow:0 0 3px #fff}';
    document.head.appendChild(st);
  },
  /** o estilo do Leaflet (o padrão da camada ou o escolhido em "Camadas e estilos") nos campos do desenho por blocos */
  _estiloTiles(id, props, atual) {
    const d = this._defs[id] ? this._defs[id].estilo : {}, e = atual || d;
    const traco = e.dashArray ? String(e.dashArray).split(/[ ,]+/).map(Number).filter(n => n >= 0) : null;
    let larg = e.weight;
    if (id === 'rios' && !atual) larg = (props.larguramed || 0) > 100 ? 2.4 : (props.larguramed || 0) > 30 ? 1.6 : 1;     // a espessura segue a largura do rio
    const linha = this._defs[id] && this._defs[id].geometria === 'linha';
    return { cor: e.color || '#3388ff', larg: larg == null ? 2 : larg, traco, opacLinha: e.opacity == null ? 1 : e.opacity,
      preench: linha || !(e.fillOpacity > 0) ? null : e.fillColor || e.color || '#3388ff', opac: e.fillOpacity };
  },
  /** texto da dica (ao passar o mouse) e da janela (ao clicar), iguais aos do modo GeoJSON */
  _dicaHtml(id, p) {
    const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    if (id === 'uf') return '<b>Rio Grande do Sul</b><br>IBGE · Malha Territorial 2022';
    if (id === 'mun') return '<b>' + E(p.NM_MUN) + '</b><br>IBGE ' + E(p.CD_MUN) + ' · ' + (+p.AREA_KM2).toLocaleString('pt-BR') + ' km²<br>Fonte: IBGE Malha Municipal 2022';
    if (id === 'rios') return '<b>' + E(p.nome || '—') + '</b><br>Classe: ' + E(p.tipotrecho || '—') + ' · Regime: ' + E(p.regime || '—') +
      (p.larguramed != null ? '<br>Largura média: ' + E(p.larguramed) + ' m' : '') + '<br><span style="opacity:.65">IBGE BC250 v2025 · vazão não publicada nesta base</span>';
    if (id === 'massas') return '<b>' + E(p.nome || 'Massa d’água sem nome') + '</b><br>Tipo: ' + E(p.tipomassad || '—') + ' · Regime: ' + E(p.regime || '—') + '<br><span style="opacity:.65">IBGE BC250 v2025</span>';
    if (id === 'risco') return '<b>' + E(p.nome) + '</b><br>Risco base (protótipo): ' + E(p.nivel_str || 'N/D') + '<br>Valor base (sintético): ' + (p.score == null ? 'N/D' : (+p.score).toFixed(3)) +
      '<br>Pop: ' + (p.populacao == null ? 'N/D' : (+p.populacao).toLocaleString('pt-BR')) + '<br>Bacia: ' + E(p.bacia || 'N/D');
    return '';
  },
  _janelaBairro(p) {
    const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return '<b>' + E(p.NM_BAIRRO) + '</b> · ' + E(p.NM_MUN) +
      '<br>População: <b>' + _fmtIBGE(p.pessoas, 'sem dado (IBGE)') + '</b>' + (_numIBGE(p.pessoas) != null ? ' pessoas' : '') +
      '<br>Domicílios: <b>' + _fmtIBGE(p.domicilios, 'sem dado (IBGE)') + '</b>' + ' (' + _fmtIBGE(p.dom_ocupados) + ' ocupados)' +
      '<br>Área: ' + (_numIBGE(p.area_km2) != null ? _numIBGE(p.area_km2).toFixed(2) : '—') + ' km² · Densidade: ' + _fmtIBGE(p.dens_hab_km2) + ' hab/km²' +
      '<br><span style="opacity:.65">Censo 2022 (IBGE) · Agregados por bairros</span>';
  },
  /** o rótulo da camada nos blocos: o campo escolhido em "Camadas e estilos" (com a aparência de lá) ou o nome, a partir do zoom de sempre */
  _rotuloTiles(id, mapa) {
    const z = mapa.getZoom(), cm = window.CamadasMapa, c = cm && cm._map === mapa && cm._por ? cm._por((id === 'risco' ? 'op:' : 'of:') + id) : null;
    const r = c && typeof RotulosMapa !== 'undefined' ? cm.rotuloDe(c) : null;
    // dentro da faixa de zoom do rótulo escolhido no painel, vale ele; fora dela, o nome de sempre
    if (r && r.campo && z >= r.zmin && z <= r.zmax) return { texto: p => p[r.campo] == null ? '' : p[r.campo], classe: 'cm-rot', estilo: RotulosMapa.css(r, r.angulo), fonte: (r.negrito ? '700 ' : '400 ') + r.tamanho + 'px sans-serif', alt: r.tamanho * r.linhas + 4 };
    if (id === 'risco') return { texto: p => p.nome, classe: 'geo-rot geo-rot-risco', fonte: '700 9px sans-serif', alt: 13, folga: 6, estilo: p => 'color:' + (/^#[0-9a-fA-F]{3,8}$/.test(p.cor || '') ? p.cor : '#4BAF82') };
    const d = this.ROTULOS[id];
    return d && z >= d.zmin ? { texto: p => p[d.campo], classe: d.classe, fonte: '700 10px sans-serif', alt: 14, folga: 6 } : null;
  },
  /** a camada `id` desenhada pelos blocos: um grupo do Leaflet que o painel "Camadas e estilos" trata como as demais */
  _construirTiles(id, mapa) {
    const self = this, def = this._ind.camadas[id], v = this._ind.versao;
    if (!mapa.getPane('oficTiles')) { const p = mapa.createPane('oficTiles'); p.style.zIndex = 380; p.style.pointerEvents = 'none'; }      // abaixo dos blocos do cadastro e dos vetores
    if (!mapa.getPane('oficTilesRot')) { const p = mapa.createPane('oficTilesRot'); p.style.zIndex = 640; p.style.pointerEvents = 'none'; }
    this._css();
    const grupo = new (this._Grupo())();
    const grade = TilesVetoriais.camada({
      pane: 'oficTiles', paneRotulos: 'oficTilesRot', zmin: { [id]: def.zmin }, zNativo: def.zmax, maxNativeZoom: 22, cache: this._cacheTiles,
      camadas: () => [id],
      existe: (z, x, y) => { const c = def.blocos[z] && def.blocos[z][x]; return !!c && c.includes(y); },
      url: c => '/data/tiles/' + id + '/' + c.z + '/' + c.x + '/' + c.y + '.pbf?v=' + v,
      estilo: (n, p) => (id === 'risco' ? self._estiloRisco(p, grupo._atual) : self._estiloTiles(id, p, grupo._atual)),
      rotulos: () => self._rotuloTiles(id, mapa),
      aoErro: (st, msg) => console.warn('[GeoOficial] bloco de ' + id + ':', st, msg),
    });
    grupo._mapaDe = mapa;
    grupo.preparar(grade, id === 'risco' ? { color: '#B83A2E', weight: 1.2, fillColor: '#B83A2E', fillOpacity: 0.3 } : this._defs[id].estilo);
    this._tiles[id] = { grade, grupo };
    this._ouvir(mapa);
    return grupo;
  },
  _estiloRisco(p, atual) {
    if (atual) return this._estiloTiles('risco', p, atual);
    const cor = /^#[0-9a-fA-F]{3,8}$/.test(p.cor || '') ? p.cor : '#4BAF82', sc = p.score == null ? 0.1 : +p.score;
    return { cor, larg: 1.2, preench: cor, opac: 0.15 + sc * 0.35 };               // o mesmo traço e a mesma opacidade dos círculos
  },
  /** grupo do Leaflet que desenha por uma camada de blocos. Para o painel "Camadas e estilos": uma feição de faz de conta guarda
      o estilo (padrão ou escolhido) e manda redesenhar; as linhas dos blocos na tela servem ao encaixe (snap) da medição.
      getLayers() devolve lista vazia: o Leaflet-Geoman a percorre ao criar qualquer grupo e espera feições de verdade. */
  _Grupo() {
    if (this._ClasseGrupo) return this._ClasseGrupo;
    return (this._ClasseGrupo = L.LayerGroup.extend({
      preparar(grade, padrao) {
        const g = this;
        this._grade = grade; this._atual = null; this.options.style = padrao;
        this._estilo = { options: padrao, getLatLngs: () => [], setStyle(st) { g._atual = st || null; if (g._map) g._grade.redraw(); return this; } };
        return this;
      },
      onAdd(map) { map.addLayer(this._grade); },
      onRemove(map) { map.removeLayer(this._grade); },
      resetStyle() { if (this._atual) { this._atual = null; if (this._map) this._grade.redraw(); } return this; },
      setStyle(st) { this._estilo.setStyle(st); return this; },
      bringToFront() { if (this._map) this._grade.bringToFront(); return this; },
      bringToBack() { if (this._map) this._grade.bringToBack(); return this; },
      toGeoJSON() { return { type: 'FeatureCollection', features: [] }; },
      getLayers() { return []; },
      eachLayer(fn, ctx) { if (!this._estilo) return this; fn.call(ctx, this._estilo); if (this._map) GeoOficial._linhasDosBlocos(this._grade).forEach(l => fn.call(ctx, l)); return this; },
    }));
  },
  /** as linhas e os anéis dos blocos que estão na tela, como objetos com getBounds() e getLatLngs(): é o que o encaixe lê */
  _linhasDosBlocos(g) {
    const m = g._map, z = g._tileZoom, vistos = new Set(), out = [];
    if (!m || z == null) return out;
    const tam = g.getTileSize();
    for (const key in g._tiles) {
      const tl = g._tiles[key], t = tl.el; if (!tl.current || !t || !t._mvt || tl.coords.z !== z) continue;
      const tr = t._tr || { esc: 1, fx: 0, fy: 0 }, bx = tl.coords.x - tr.fx, by = tl.coords.y - tr.fy, ch = bx + ':' + by + ':' + tr.esc;
      if (vistos.has(ch)) continue; vistos.add(ch);                    // pedaços do mesmo bloco ampliado: uma vez só
      for (const nome in t._mvt) {
        const c = t._mvt[nome], s = tam.x * tr.esc / c.extent;
        c.feicoes.forEach(f => { if (f.tipo !== 2 && f.tipo !== 3) return;
          let lls = null;
          const ler = () => lls || (lls = f.geom.map(a => a.filter(p => p[0] >= 0 && p[0] <= c.extent && p[1] >= 0 && p[1] <= c.extent)      // a margem do bloco não é da feição
            .map(p => m.unproject([bx * tam.x + p[0] * s, by * tam.y + p[1] * s], z))).filter(a => a.length > 1));
          // feição que só toca a margem do bloco não tem ponto aqui: o retângulo dela fica longe de qualquer clique
          out.push({ getLatLngs: ler, getBounds: () => { const p = [].concat(...ler()); return L.latLngBounds(p.length ? p : [[-89, -179], [-89, -179]]); } });
        });
      }
    }
    return out;
  },
  /** dica ao passar o mouse e janela do bairro ao clicar: uma vez por mapa, para todas as camadas desenhadas por blocos */
  _ouvir(mapa) {
    if (mapa._geoTilesOuvindo) return; mapa._geoTilesOuvindo = true;
    let pend = null;
    mapa.on('mousemove', e => { pend = e; if (this._rAF) return; this._rAF = requestAnimationFrame(() => { this._rAF = 0; this._passar(mapa, pend); }); });
    mapa.on('mouseout movestart zoomstart', () => this._esconderDica());
    mapa.on('click', e => this._clicar(mapa, e));
  },
  /** a feição de cima sob o ponto, entre as camadas desenhadas por blocos que estão no mapa */
  feicaoTilesEm(mapa, latlng) {
    const ativas = Object.keys(this._tiles).filter(k => mapa.hasLayer(this._tiles[k].grupo)).sort((a, b) => (this._tiles[b].grade.options.zIndex || 0) - (this._tiles[a].grade.options.zIndex || 0));
    for (const k of ativas) { const f = this._tiles[k].grade.feicaoEm(latlng); if (f) return f; }
    return null;
  },
  _sobreVetor(e) { const t = e.originalEvent && e.originalEvent.target; return !!(t && t.closest && t.closest('.leaflet-interactive, .leaflet-marker-icon, .leaflet-popup, .leaflet-control, .cm-painel')); },
  _esconderDica() { const m = this._mapa(); if (this._dica && m && m.hasLayer(this._dica)) m.removeLayer(this._dica); },
  _passar(mapa, e) {
    if (!e || this._sobreVetor(e) || (mapa.dragging && mapa.dragging.moving && mapa.dragging.moving())) return this._esconderDica();
    const f = this.feicaoTilesEm(mapa, e.latlng), html = f && f.camada !== 'bairros' ? this._dicaHtml(f.camada, f.props) : '';
    if (!html) return this._esconderDica();
    if (!this._dica) this._dica = L.tooltip({ sticky: true, direction: 'auto', offset: [12, 0], className: 'geo-dica' });
    this._dica.setLatLng(e.latlng).setContent(html);
    if (!mapa.hasLayer(this._dica)) this._dica.addTo(mapa);
  },
  _clicar(mapa, e) {
    if (this._sobreVetor(e) || (window.MedirMapa && MedirMapa._modo) || (mapa.pm && mapa.pm.globalDrawModeEnabled && mapa.pm.globalDrawModeEnabled())) return;
    const C = window.CadastroMapa;
    if (C && (C._captura || (C._modoTiles && C._tv && mapa.hasLayer(C._tv) && C._tv.feicaoEm(e.latlng)))) return;      // o clique é do cadastro
    const f = this.feicaoTilesEm(mapa, e.latlng);
    if (f && f.camada === 'bairros') L.popup().setLatLng(e.latlng).setContent(this._janelaBairro(f.props)).openOn(mapa);
  },
  /** os rótulos das camadas por blocos são refeitos (mudou o rótulo no painel "Camadas e estilos") */
  aoRotular() { Object.keys(this._tiles).forEach(k => { const g = this._tiles[k].grade; if (g._map && g._rotAgendar) g._rotAgendar(); }); },
  /** as "Zonas de risco" por blocos, ou null quando os blocos não estão ligados (o mapa desenha os círculos) */
  camadaRisco(mapa) { return this._ind && this._ind.camadas.risco && mapa ? this._construirTiles('risco', mapa) : null; },

  /* Labels permanentes só a partir de um zoom mínimo (senão 499 nomes = ruído) */
  _labelsPorZoom(mapa, layer, campo, minZoom, cls) {
    // Ligar ou tirar um rótulo dispara layeradd/layerremove, que chamaria esta função
    // de novo para cada feição (2.240 bairros estouravam a pilha ao mudar o zoom).
    let ocupado = false;
    const aplica = () => {
      if (ocupado) return;
      ocupado = true;
      try { aplicaTodos(); } finally { ocupado = false; }
    };
    const aplicaTodos = () => {
      const mostrar = mapa.getZoom() >= minZoom && mapa.hasLayer(layer);
      layer.eachLayer(l => {
        const nome = l.feature && l.feature.properties[campo];
        if (!nome) return;
        const tem = l.getTooltip() && l.getTooltip().options.permanent;
        if (mostrar && !tem) {
          l.unbindTooltip();
          l.bindTooltip(nome, { permanent: true, direction: 'center', className: cls });
        } else if (!mostrar && tem) {
          l.unbindTooltip();
        }
      });
    };
    mapa.on('zoomend layeradd layerremove', aplica);
  },
};
window.GeoOficial = GeoOficial;


/**
 * SGA — Ferramentas Web GIS de medição (turf.js) no mapa principal.
 * 📏 Distância: cliques adicionam vértices; duplo clique encerra.
 * ⬛ Área: cliques desenham o polígono; duplo clique fecha e mede.
 * Medição geodésica (WGS84) via turf.distance / turf.area: comprimento de cada
 * trecho, total ou perímetro, e área em m², hectares e km².
 */
const MedirMapa = {
  _modo: null, _pts: [], _layer: null, _click: null, _dbl: null,

  distancia() { this._iniciar('dist'); },
  area()      { this._iniciar('area'); },

  _mapa() {
    return (window.SGA_MAPAS || []).find(m => m._container && m._container.id === 'leaflet-map')
        || (window.SGA_MAPAS || [])[0] || null;
  },

  _iniciar(modo) {
    const mapa = this._mapa();
    if (!mapa || !window.turf) return;
    this.limpar();
    this._modo = modo; this._pts = [];
    mapa._container.style.cursor = 'crosshair';
    mapa.doubleClickZoom.disable();
    // Clique lido direto do contêiner (fase de captura): camadas com popup, como os
    // bairros, seguram o clique e o mapa não o recebia — não dava para medir sobre elas.
    this._click = (ev) => {
      if (ev.target.closest && ev.target.closest('.leaflet-control, .cm-painel, .cm-div')) return;   // controles do mapa
      if (mapa.dragging && mapa.dragging.moved && mapa.dragging.moved()) return;                     // fim de um arrasto
      ev.stopPropagation();                                                                          // medindo: não abre popup
      const bruto = mapa.mouseEventToLatLng(ev);
      const ll = window.CamadasMapa && CamadasMapa._map === mapa ? CamadasMapa.encaixar(bruto) : bruto;   // encaixe nos vértices
      const p = [ll.lng, ll.lat], u = this._pts[this._pts.length - 1];
      // o duplo clique também dispara cliques: ignora o vértice repetido
      if (u && Math.abs(u[0] - p[0]) < 1e-9 && Math.abs(u[1] - p[1]) < 1e-9) return;
      this._pts.push(p); this._desenhar();
    };
    this._dbl   = () => this._finalizar();
    mapa.getContainer().addEventListener('click', this._click, true);
    mapa.on('dblclick', this._dbl);
    const btn = document.getElementById(modo === 'dist' ? 'wg-dist' : 'wg-area');
    if (btn) btn.className = 'layer-btn on-amber';
  },

  // formatos: m até 1 km; área em m², ha e km²
  _fmtDist(km) { return km >= 1 ? km.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + ' km'
                                : Math.round(km * 1000).toLocaleString('pt-BR') + ' m'; },
  _fmtArea(m2) {
    const f = (v, d) => v.toLocaleString('pt-BR', { maximumFractionDigits: d });
    return f(m2, 0) + ' m² · ' + f(m2 / 1e4, 4) + ' ha' + (m2 >= 1e5 ? ' · ' + f(m2 / 1e6, 3) + ' km²' : '');
  },

  // Calcula a medição atual (também usada nos testes)
  medir(pts, modo) {
    const segs = [];
    for (let i = 1; i < pts.length; i++) segs.push(turf.distance(pts[i - 1], pts[i], { units: 'kilometers' }));
    const fechar = modo === 'area' && pts.length >= 3;
    if (fechar) segs.push(turf.distance(pts[pts.length - 1], pts[0], { units: 'kilometers' }));
    const total = segs.reduce((a, b) => a + b, 0);
    const area = fechar ? turf.area(turf.polygon([[...pts, pts[0]]])) : null;
    return { segmentosKm: segs, totalKm: total, areaM2: area };
  },

  _desenhar(fechado) {
    const mapa = this._mapa();
    if (!mapa) return;
    if (this._layer) mapa.removeLayer(this._layer);
    this._layer = null;
    if (this._pts.length < 1 || !this._modo) return;
    const latlngs = this._pts.map(p => [p[1], p[0]]);
    const r = this.medir(this._pts, this._modo);
    const g = L.featureGroup();
    const ehArea = this._modo === 'area' && this._pts.length >= 3;
    if (ehArea) g.addLayer(L.polygon(latlngs, { color: '#E8A23A', weight: 2, fillOpacity: 0.12 }));
    else if (this._pts.length >= 2) g.addLayer(L.polyline(latlngs, { color: '#E8A23A', weight: 3, dashArray: fechado ? null : '6 4' }));
    latlngs.forEach(ll => g.addLayer(L.circleMarker(ll, { radius: 3, color: '#E8A23A', weight: 2, fillOpacity: 1 })));
    // comprimento de cada segmento no meio dele
    const anel = ehArea ? [...latlngs, latlngs[0]] : latlngs;
    if (r.segmentosKm.length > 1) {
      r.segmentosKm.forEach((km, i) => {
        const a = anel[i], b = anel[i + 1];
        g.addLayer(L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], {
          interactive: false,
          icon: L.divIcon({ className: 'medir-seg', html: '<span>' + this._fmtDist(km) + '</span>', iconSize: null }),
        }));
      });
    }
    let rotulo = '';
    if (ehArea) rotulo = '📐 Área: ' + this._fmtArea(r.areaM2) + '<br>Perímetro: ' + this._fmtDist(r.totalKm);
    else if (this._pts.length >= 2) rotulo = '📏 Total: ' + this._fmtDist(r.totalKm) + (r.segmentosKm.length > 1 ? ' · ' + r.segmentosKm.length + ' trechos' : '');
    if (rotulo) {
      const alvo = ehArea ? L.polygon(latlngs).getBounds().getCenter() : latlngs[latlngs.length - 1];
      g.addLayer(L.tooltip({ permanent: true, direction: 'top', className: 'medir-total' })
        .setLatLng(alvo).setContent(rotulo + (fechado ? '' : '<br><span style="opacity:.7">duplo clique encerra</span>')));
    }
    if (!document.getElementById('medir-css')) {
      const st = document.createElement('style');
      st.id = 'medir-css';
      st.textContent = '.medir-seg span{background:rgba(255,255,255,.9);border:1px solid #E8A23A;border-radius:3px;' +
        'padding:0 4px;font-size:10px;white-space:nowrap;color:#5a3a06;transform:translate(-50%,-50%);display:inline-block}' +
        '.medir-total{font-size:12px;font-weight:600}';
      document.head.appendChild(st);
    }
    this._ultimo = r;
    this._layer = g.addTo(mapa);
  },

  _finalizar() {
    const mapa = this._mapa();
    this._desenhar(true);
    if (mapa) {
      if (this._click) mapa.getContainer().removeEventListener('click', this._click, true);
      mapa.off('dblclick', this._dbl);
      mapa._container.style.cursor = ''; mapa.doubleClickZoom.enable();
    }
    ['wg-dist', 'wg-area'].forEach(id => { const b = document.getElementById(id); if (b) b.className = 'layer-btn'; });
    this._modo = null;
  },

  limpar() {
    const mapa = this._mapa();
    if (mapa && this._layer) mapa.removeLayer(this._layer);
    this._layer = null;
    this._pts = [];   // antes, o ✕ redesenhava a medição ao encerrar
    this._finalizar();
  },
};
window.MedirMapa = MedirMapa;


/**
 * SGA — Análise Espacial (página) — população/imóveis na faixa de influência
 * Método (dasimetria simples, DECLARADO na tela): buffer de X m sobre a
 * hidrografia BC250 dentro do município; para cada bairro, estima-se
 * pessoas/domicílios na faixa multiplicando os totais do Censo 2022 pela
 * FRAÇÃO DA ÁREA do bairro intersectada. É estimativa proporcional à área
 * (assume distribuição uniforme dentro do bairro) — não é contagem exata.
 */
const AnaliseEspacialPage = {
  _ord: { col: 'pessoas', desc: true },

  render() {
    return `
    <div class="page" id="p-analise">
      <div class="page-header">
        <div>
          <div class="page-title">Análise Espacial — Bairros & Hidrografia</div>
          <div class="page-sub">IBGE Censo 2022 + BC250 · estimativa proporcional à área (método declarado abaixo)</div>
        </div>
        <div class="page-actions"><span class="ds-badge ds-ibge">IBGE oficial</span></div>
      </div>
      <div class="page-body">
        <div class="card">
          <div class="card-body" style="padding:10px 14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <select id="ae-mun" class="msel-select" style="width:210px"></select>
            <select id="ae-dist" class="msel-select" style="width:170px">
              <option value="50">Faixa de 50 m</option>
              <option value="100" selected>Faixa de 100 m</option>
              <option value="200">Faixa de 200 m</option>
              <option value="500">Faixa de 500 m</option>
            </select>
            <button class="btn btn-primary" onclick="AnaliseEspacialPage.analisar()">📐 Analisar população na faixa</button>
            <span id="ae-status" style="font-size:11px;color:var(--text-3)"></span>
          </div>
        </div>
        <div id="ae-resultado"></div>
        <div class="card">
          <div class="card-header"><div class="card-title">📋 Tabela de atributos — Bairros (Censo 2022)</div></div>
          <div class="card-body" style="padding:0;overflow:auto">
            <table class="data-table" id="ae-tabela"><thead></thead><tbody>
              <tr><td style="padding:16px;color:var(--text-3)">Carregando bairros…</td></tr>
            </tbody></table>
          </div>
        </div>
        <div class="card">
          <div class="card-body" style="font-size:12px;color:var(--text-2);line-height:1.7;padding:10px 14px">
            <b style="color:var(--text-1)">Fontes e método:</b> bairros e atributos do IBGE (Malha de Bairros CD2022 +
            Agregados por bairros do Censo 2022; dicionário oficial: v0001 pessoas, v0002 domicílios, v0007 ocupados);
            hidrografia IBGE BC250 v2025 (trechos nomeados e massas d'água — vazão não é publicada nesta base).
            A análise gera um buffer da distância escolhida sobre a hidrografia dentro do município e estima
            pessoas/domicílios na faixa pela <b>fração da área</b> de cada bairro intersectada (dasimetria simples —
            assume distribuição uniforme; é estimativa de planejamento, não contagem). Cobertura: <b>2.240 bairros
            em 162 municípios do RS</b> — os demais 335 municípios (incluindo Quaraí) não têm bairro delimitado no
            CD2022 (lacuna do próprio IBGE). Em municípios grandes a análise pode levar até ~1 minuto.
            Geometrias simplificadas para web.
          </div>
        </div>
      </div>
    </div>`;
  },

  async carregar() {
    const sel = document.getElementById('ae-mun');
    if (!sel) return;
    try {
      const gj = await GeoOficial.dados('bairros');
      if (!sel.options.length) {
        const muns = {};
        gj.features.forEach(f => { muns[f.properties.CD_MUN] = f.properties.NM_MUN; });
        sel.innerHTML = Object.entries(muns).sort((a, b) => a[1].localeCompare(b[1]))
          .map(([cd, nm]) => `<option value="${cd}">${nm}</option>`).join('');
        const ativo = window.SGA && SGA.config.municipioAtivo;
        if (ativo && muns[String(ativo.cod_ibge)]) sel.value = String(ativo.cod_ibge);
      }
      this._tabela(gj.features.map(f => f.properties));
    } catch (e) {
      const tb = document.querySelector('#ae-tabela tbody');
      if (tb) tb.innerHTML = '<tr><td style="padding:16px;color:var(--amber)">Falha ao carregar bairros: ' + e.message + '</td></tr>';
    }
  },

  _tabela(props) {
    const o = this._ord;
    // sort robusto: numérico quando ambos os valores forem números (mesmo se
    // vierem como string do GeoJSON); senão, alfabético pt-BR; null no fim
    const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
    props = [...props].sort((a, b) => {
      const x = num(a[o.col]), y = num(b[o.col]);
      let r;
      if (x != null && y != null) r = x - y;
      else if (x == null && y == null) r = String(a[o.col] ?? '').localeCompare(String(b[o.col] ?? ''), 'pt');
      else return x == null ? 1 : -1;   // null sempre no fim
      return r * (o.desc ? -1 : 1);
    });
    const COLS = [['NM_BAIRRO','Bairro'],['NM_MUN','Município'],['pessoas','Pessoas'],['domicilios','Domicílios'],
                  ['dom_ocupados','Ocupados'],['media_moradores','Média morad.'],['area_km2','Área km²'],['dens_hab_km2','Dens. hab/km²']];
    const thead = document.querySelector('#ae-tabela thead');
    const tbody = document.querySelector('#ae-tabela tbody');
    if (!thead || !tbody) return;
    thead.innerHTML = '<tr>' + COLS.map(([c, t]) =>
      `<th style="cursor:pointer" onclick="AnaliseEspacialPage._ordenar('${c}')">${t}${this._ord.col === c ? (this._ord.desc ? ' ↓' : ' ↑') : ''}</th>`).join('') + '<th>Mapa</th></tr>';
    tbody.innerHTML = props.map(p => `
      <tr>
        <td><b>${p.NM_BAIRRO}</b></td><td style="font-size:11px">${p.NM_MUN}</td>
        <td class="mono">${_fmtIBGE(p.pessoas, 'sem dado')}</td>
        <td class="mono">${_fmtIBGE(p.domicilios, 'sem dado')}</td>
        <td class="mono">${_fmtIBGE(p.dom_ocupados)}</td>
        <td class="mono">${_numIBGE(p.media_moradores) != null ? p.media_moradores : '—'}</td>
        <td class="mono">${_numIBGE(p.area_km2) != null ? _numIBGE(p.area_km2).toFixed(2) : '—'}</td>
        <td class="mono">${_fmtIBGE(p.dens_hab_km2)}</td>
        <td><button class="btn btn-outline" style="font-size:10px;padding:2px 8px"
          onclick="AnaliseEspacialPage.verNoMapa('${p.CD_BAIRRO}')">🗺</button></td>
      </tr>`).join('');
  },

  async _ordenar(col) {
    if (this._ord.col === col) this._ord.desc = !this._ord.desc;
    else this._ord = { col, desc: true };
    const gj = await GeoOficial.dados('bairros');
    this._tabela(gj.features.map(f => f.properties));
  },

  async verNoMapa(cdBairro) {
    const gj = await GeoOficial.dados('bairros');
    const f = gj.features.find(x => String(x.properties.CD_BAIRRO) === String(cdBairro));
    if (!f) return;
    if (window.Router) Router.go('mapa');
    setTimeout(async () => {
      const mapa = GeoOficial._mapa(); if (!mapa) return;
      if (!GeoOficial._layers.bairros || !mapa.hasLayer(GeoOficial._layers.bairros)) await GeoOficial.toggle('bairros');
      try { mapa.fitBounds(L.geoJSON(f).getBounds(), { padding: [30, 30] }); } catch (_) {}
    }, 500);
  },

  async analisar() {
    const st = document.getElementById('ae-status');
    const out = document.getElementById('ae-resultado');
    if (!window.turf) { if (st) st.textContent = 'turf.js não carregou — recarregue a página.'; return; }
    const cd = document.getElementById('ae-mun').value;
    const dist = +document.getElementById('ae-dist').value;
    if (st) st.textContent = 'Carregando camadas…';
    try {
      const [bj, rj, mj] = await Promise.all([
        GeoOficial.dados('bairros'), GeoOficial.dados('rios'), GeoOficial.dados('massas')]);
      const bairros = bj.features.filter(f => String(f.properties.CD_MUN) === String(cd));
      if (!bairros.length) { if (st) st.textContent = 'Município sem bairros no piloto.'; return; }
      const bboxMun = turf.bbox({ type: 'FeatureCollection', features: bairros });
      const bboxPol = turf.bboxPolygon(turf.bbox(turf.buffer(turf.bboxPolygon(bboxMun), dist / 1000 + 0.3, { units: 'kilometers' })));
      const dentro = fc => fc.features.filter(f => { try { return turf.booleanIntersects(f, bboxPol); } catch (_) { return false; } });
      const hidro = [...dentro(rj), ...dentro(mj)];
      if (st) st.textContent = 'Gerando buffer de ' + dist + ' m sobre ' + hidro.length + ' feições de hidrografia…';
      await new Promise(r => setTimeout(r, 30));  // deixa a UI respirar

      // buffers individuais → união incremental (dissolve) p/ não contar sobreposição
      let uni = null, falhas = 0;
      for (const h of hidro) {
        try {
          const b = turf.buffer(h, dist / 1000, { units: 'kilometers' });
          uni = uni ? turf.union(turf.featureCollection([uni, b])) : b;
        } catch (_) { falhas++; }
      }
      if (!uni) { if (st) st.textContent = 'Sem hidrografia BC250 na área do município.'; return; }

      if (st) st.textContent = 'Intersectando com ' + bairros.length + ' bairros…';
      await new Promise(r => setTimeout(r, 30));
      const linhas = [];
      const semDado = [];
      let totP = 0, totD = 0;
      for (const f of bairros) {
        const p = f.properties;
        let fra = 0;
        try {
          const inter = turf.intersect(turf.featureCollection([f, uni]));
          if (inter) fra = turf.area(inter) / turf.area(f);
        } catch (_) { /* geometria degenerada após simplificação */ }
        const pes = _numIBGE(p.pessoas), dom = _numIBGE(p.domicilios);
        const eP = pes == null ? null : Math.round(pes * fra);
        const eD = dom == null ? null : Math.round(dom * fra);
        if (eP != null) totP += eP;
        if (eD != null) totD += eD;
        if ((pes == null || dom == null) && fra > 0) semDado.push(p.NM_BAIRRO);
        linhas.push({ nome: p.NM_BAIRRO, pessoas: pes, domicilios: dom,
                      fra: +(fra * 100).toFixed(1), eP, eD });
      }
      linhas.sort((a, b) => (b.eP == null ? -1 : b.eP) - (a.eP == null ? -1 : a.eP));
      const nomeMun = bairros[0].properties.NM_MUN;
      if (st) st.textContent = '';
      out.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">📐 ${nomeMun} — estimativa na faixa de ${dist} m da hidrografia BC250</div>
            <span class="pill pill-amber">~${totP.toLocaleString('pt-BR')} pessoas · ~${totD.toLocaleString('pt-BR')} domicílios</span>
          </div>
          <div class="card-body" style="padding:0;overflow:auto">
            <table class="data-table">
              <thead><tr><th>Bairro</th><th>% área na faixa</th><th>Pessoas (est.)</th><th>Domicílios (est.)</th><th>Pop. total</th></tr></thead>
              <tbody>${linhas.map(l => `
                <tr>
                  <td><b>${l.nome}</b></td>
                  <td class="mono" style="color:${l.fra > 50 ? 'var(--red)' : l.fra > 20 ? 'var(--amber)' : 'var(--text-2)'}">${l.fra}%</td>
                  <td class="mono">${l.eP == null ? 'sem dado' : '~' + l.eP.toLocaleString('pt-BR')}</td>
                  <td class="mono">${l.eD == null ? 'sem dado' : '~' + l.eD.toLocaleString('pt-BR')}</td>
                  <td class="mono" style="color:var(--text-3)">${l.pessoas == null ? 'sem dado' : l.pessoas.toLocaleString('pt-BR')}</td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
          <div class="card-body" style="font-size:11px;color:var(--text-3);border-top:1px solid var(--border)">
            Estimativa proporcional à área (dasimetria simples) sobre Censo 2022 + BC250 simplificada${falhas ? ' · ' + falhas + ' feições de hidrografia ignoradas por erro de geometria' : ''}.
            ${semDado.length ? '<br><b>Sem dado do IBGE</b> (fora do total): ' + semDado.join(', ') + ' — o Censo 2022 publica "." para esses bairros.<br>' : ''}
            Não substitui mancha de inundação modelada — a faixa é distância euclidiana da hidrografia, não cota atingida.
          </div>
        </div>`;
    } catch (e) {
      if (st) st.textContent = 'Falha na análise: ' + e.message;
    }
  },
};
window.AnaliseEspacialPage = AnaliseEspacialPage;

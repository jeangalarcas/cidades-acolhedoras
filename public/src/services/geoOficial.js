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
    if (this._layers[id] && mapa.hasLayer(this._layers[id])) {
      mapa.removeLayer(this._layers[id]);
      if (btn) btn.className = 'layer-btn';
      return;
    }
    if (!this._layers[id]) {
      this._carregando[id] = true;
      if (btn) btn.textContent = '⏳ ' + this._defs[id].rotulo;
      try { this._layers[id] = this._construir(id, await this.dados(id), mapa); }
      catch (e) { console.warn('[GeoOficial]', id, e.message); }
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

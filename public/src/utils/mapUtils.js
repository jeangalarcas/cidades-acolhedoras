/**
 * SGA v3 — Map Utilities
 * Mapa OSM com TODOS os 497 municipios do RS
 * Dados de risco, sensores e abrigos dinamicos
 */
const MapUtils = {

  initMainMap() {
    if (SGA.ui.mapInited) return;
    SGA.ui.mapInited = true;
    setTimeout(async function() {
      var center = SGA.config.mapCenter || [-29.5, -53.0];
      var zoom   = SGA.config.mapZoom   || 7;
      var m = L.map('leaflet-map', { zoomControl:true }).setView(center, zoom);

      // ── BASE MAPS — seletor no canto superior direito ──────────────────
      // As camadas em blocos vetoriais levam o mapa até o zoom 22. O serviço de cada fundo só tem imagens até o zoom nativo dele
      // (maxNativeZoom); daí em diante as imagens desse zoom são ampliadas, em vez de o fundo sumir.
      var ZOOM_MAPA = 22;
      var baseOSM = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap | CPRM · ANA HidroWeb · Cidades Acolhedoras / JM Engenharia e Consultoria Ambiental',
        maxNativeZoom: 18, maxZoom: ZOOM_MAPA,
      }).addTo(m);
      var baseMaps = {
        '🗺 Padrão (OSM)': baseOSM,
        '🛰 Satélite (Esri World Imagery)': L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          { attribution: 'Esri · Maxar · Earthstar Geographics', maxNativeZoom: 19, maxZoom: ZOOM_MAPA }),
        '⛰ Topográfico (OpenTopoMap)': L.tileLayer(
          'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
          { attribution: '© OpenStreetMap · SRTM | © OpenTopoMap (CC-BY-SA)', maxNativeZoom: 17, maxZoom: ZOOM_MAPA }),
        '🏔 Terreno/Relevo (Esri World Topo)': L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
          { attribution: 'Esri · USGS · NOAA', maxNativeZoom: 19, maxZoom: ZOOM_MAPA }),
        '💧 Claro/hídrico (CARTO Voyager)': L.tileLayer(
          'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
          { attribution: '© OpenStreetMap © CARTO', maxNativeZoom: 19, maxZoom: ZOOM_MAPA }),
      };
      L.control.layers(baseMaps, null, { position: 'topright', collapsed: true }).addTo(m);

      // o quadro do mapa muda de altura quando as barras de ferramentas ganham linhas: sem este aviso o Leaflet seguia com o tamanho antigo
      if (window.ResizeObserver) new ResizeObserver(function() { m.invalidateSize({ animate: false, pan: false }); }).observe(m.getContainer());
      SGA.maps.main = m;
      SGA.maps.baseMaps = baseMaps; SGA.maps.baseAtual = baseOSM;   // usados pelo painel de camadas
      if (window.FerramentasMapa) FerramentasMapa.iniciar(m);   // escala, vista, coordenadas, busca, importar
      if (window.CamadasMapa) CamadasMapa.iniciar(m);           // painel de camadas, estilos, legenda, exportação
      if (window.CamadasBase) CamadasBase.iniciar(m);           // camadas base do município (ortofotos, WMS, GeoTIFF)
      if (window.CamadasExternas) CamadasExternas.iniciar(m);   // WMS, WFS e ArcGIS de outros servidores (F032)
      if (window.CadastroMapa) CadastroMapa.iniciar(m);         // cadastro imobiliário: lotes, quadras, logradouros, ficha e memorial
      if (window.CamadasMunicipio) CamadasMunicipio.iniciar();  // camadas do município marcadas "ligada ao abrir o mapa" (F036)
      if (window.EditorMapa) EditorMapa.iniciar(m);             // edição cartográfica: camada de desenho

      // Carregar TODOS os 497 municípios
      var todos = await MapUtils._carregarTodosMunicipios();
      if (window.GeoOficial && GeoOficial.indiceTiles) { try { await GeoOficial.indiceTiles(); } catch (e) {} }   // blocos vetoriais (F005): as Zonas de risco saem deles
      MapUtils._buildAllLayers(m, todos);

      ['risco','pluvio','hidrov'].forEach(function(id) {
        if (SGA.maps.layerGroups[id]) SGA.maps.layerGroups[id].addTo(m);
      });
    }, 150);
  },

  initMiniMap() {
    if (SGA.ui.miniMapInited) return;
    SGA.ui.miniMapInited = true;
    var el = document.getElementById('mini-map');
    if (!el) return;

    var center = SGA.config.mapCenter || [-29.5, -53.0];
    var m = L.map('mini-map', {
      zoomControl:false, attributionControl:false,
      dragging:true, scrollWheelZoom:false,
    }).setView(center, SGA.config.municipioAtivo ? 10 : 7);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:18}).addTo(m);

    // Carregar municípios para o mini-mapa
    MapUtils._carregarTodosMunicipios().then(function(todos) {
      // Se tem município ativo, mostrar apenas a região; senão, todo o RS
      var lista = SGA.config.municipioAtivo
        ? todos.filter(function(mu){ return mu.risco && mu.risco.nivel >= 3; })
        : todos;

      lista.forEach(function(mu) {
        var cor = mu.risco ? mu.risco.cor : '#4BAF82';
        L.circle([mu.lat, mu.lng], {
          radius: 4000 + (mu.risco ? mu.risco.nivel * 1500 : 1000),
          color: cor, fillColor: cor,
          fillOpacity: 0.30, weight: 1,
        })
        .bindTooltip('<b>'+mu.nome+'</b><br>'+(mu.risco ? mu.risco.nivel_str : 'N/D'), {sticky:true})
        .addTo(m);
      });
    });

    SGA.maps.mini = m;
  },

  async _carregarTodosMunicipios() {
    if (SGA._municipiosCache) return SGA._municipiosCache;
    try {
      var r = await fetch('/src/assets/data/municipios_rs.json');
      SGA._municipiosCache = await r.json();
      return SGA._municipiosCache;
    } catch(e) {
      return SGA.municipios || [];
    }
  },

  /** as Zonas de risco desenhadas uma a uma (círculo e nome por município): o modo sem blocos vetoriais */
  _riscoCirculos(todos) {
    var lg = { risco: L.layerGroup() };
    todos.forEach(function(mu) {
      var cor = mu.risco ? mu.risco.cor : '#4BAF82';
      var nivel = mu.risco ? mu.risco.nivel : 1;
      var score = mu.risco ? mu.risco.score_ia : 0.1;
      L.circle([mu.lat, mu.lng], {
        radius: 3000 + nivel * 2000,
        color: cor, fillColor: cor,
        fillOpacity: 0.15 + score * 0.35,
        weight: 1.2,
      })
      .bindTooltip(
        '<b>'+mu.nome+'</b><br>'
        +'Risco base (protótipo): '+(mu.risco ? mu.risco.nivel_str : 'N/D')+'<br>'
        +'Valor base (sintético): '+(mu.risco ? mu.risco.score_ia.toFixed(3) : 'N/D')+'<br>'
        +'Pop: '+mu.populacao.toLocaleString('pt-BR')+'<br>'
        +'Bacia: '+(mu.bacia_hidrografica||'N/D'),
        {sticky:true}
      ).addTo(lg.risco);

      // Label do município (visível só no zoom > 10)
      L.marker([mu.lat, mu.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div style="font-size:9px;font-weight:700;color:'+cor+';white-space:nowrap;text-shadow:0 0 3px #fff">'+mu.nome+'</div>',
          iconSize: [0,0],
        }),
        pane: 'tooltipPane',
      }).addTo(lg.risco);
    });
    return lg.risco;
  },

  /** o modo de desenho mudou (blocos vetoriais ligados ou desligados): refaz as Zonas de risco no modo novo */
  refazerRisco() {
    var m = SGA.maps.main, lg = SGA.maps.layerGroups;
    if (!m || !lg || !MapUtils._todosRisco) return;
    var ligada = lg.risco && m.hasLayer(lg.risco);
    if (ligada) m.removeLayer(lg.risco);
    lg.risco = (window.GeoOficial && GeoOficial.camadaRisco && GeoOficial.camadaRisco(m)) || MapUtils._riscoCirculos(MapUtils._todosRisco);
    if (ligada) lg.risco.addTo(m);
  },

  _buildAllLayers(m, todos) {
    var lg = SGA.maps.layerGroups;

    // ZONAS DE RISCO — todos os 497 municípios. Com os blocos vetoriais ligados (F005), os mesmos círculos e nomes saem dos
    // blocos MVT/PBF (public/data/tiles/risco); sem eles, são desenhados um a um, como abaixo.
    MapUtils._todosRisco = todos;
    lg.risco = (window.GeoOficial && GeoOficial.camadaRisco && GeoOficial.camadaRisco(m)) || MapUtils._riscoCirculos(todos);

    // (Camada "Hidrografia" removida — hidrografia oficial disponível via
    //  IBGE: Rios BC250 e Lagos/Massas d'água, em GeoOficial)

  // ── ESTAÇÕES ANA — estado inteiro (GeoJSON do backend, pontos reais) ──
    // 🟢 ativa (12h) · 🟡 silenciosa · ⚫ convencional
    lg.hidrov = L.layerGroup();   // botão "Réguas ANA"  → fluviométricas
    lg.pluvio = L.layerGroup();   // botão "Pluviômetros" → pluviométricas
    var API = (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com';
    fetch(API + '/api/ana/estacoes-geojson')
      .then(function(r){ return r.json(); })
      .then(function(fc){
        (fc.features || []).forEach(function(f){
          var p = f.properties, c = f.geometry.coordinates; // GeoJSON = [lng, lat]
          var alvo = (p.tipo === 'Pluviometrica') ? lg.pluvio : lg.hidrov;
          var tip = '<b>' + p.codigo + '</b> — ' + p.nome +
                    (p.rio ? '<br>' + p.rio : '') +
                    '<br>' + (p.municipio || '') +
                    '<br>Status: ' + p.categoria +
                    (p.ultima_cota_cm  != null ? '<br>Cota: ' + (p.ultima_cota_cm/100).toFixed(2) + ' m' : '') +
                    (p.ultima_chuva_mm != null ? '<br>Chuva: ' + p.ultima_chuva_mm + ' mm' : '') +
                    (p.ultima_medicao_em ? '<br>Medição: ' + String(p.ultima_medicao_em).slice(0,16).replace('T',' ') : '');
          L.circleMarker([c[1], c[0]], {
            radius: p.categoria === 'ativa' ? 6 : 4,
            color: '#fff', weight: 1,
            fillColor: p.cor || '#8E8E8E', fillOpacity: 0.9, legenda: p.categoria
          }).bindTooltip(tip, {sticky:true}).addTo(alvo);
        });
      })
      .catch(function(e){ console.warn('[mapa] estacoes-geojson:', e.message); });

    // SGB/CPRM — Setorização de Risco Geológico (serviço OFICIAL do SGB, ArcGIS,
    // camada 0). Polígonos dos setores de risco alto e muito alto mapeados em
    // campo; clique num setor mostra os atributos oficiais.
    lg.cprm = L.layerGroup([MapUtils._camadaSetoresSGB()]);
    m.on('click', MapUtils._consultarSetorSGB);

    // ABRIGOS — pontos reais (base estadual OSM, mesma da página "Abrigos & Rotas"),
    // filtrados pelo município ativo. Construção dinâmica em _construirAbrigos().
    lg.abrigo = L.layerGroup();

    // ROTAS DE FUGA — sede do município → abrigos candidatos mais próximos,
    // traçado real pelas vias (OSRM/OSM). Construção dinâmica em _construirRotas().
    lg.rota = L.layerGroup();
  },

  // ── ABRIGOS & ROTAS dinâmicos por município ──────────────────────────────
  // Fonte: /data/geo/abrigos_rs.geojson (locais OSM com cod. IBGE — mesma
  // base da AbrigosPage). HONESTIDADE: capacidade não é inventada; rota OSRM
  // NÃO considera alagamentos — navegação ao vivo é via Waze/Google Maps.

  _abrigosIbge: undefined,  // município da última construção da camada abrigo
  _rotasIbge:   undefined,  // idem para rotas

  _ABRIGO_TIPOS: {
    shelter:          ['Abrigo mapeado',      '🏠'],
    community_centre: ['Centro comunitário',  '🏢'],
    sports_centre:    ['Ginásio / esportivo', '🏟'],
    school:           ['Escola',              '🏫'],
  },

  _distKm(la1, lo1, la2, lo2) {
    var R = 6371, dLa = (la2-la1)*Math.PI/180, dLo = (lo2-lo1)*Math.PI/180;
    var a = Math.sin(dLa/2)*Math.sin(dLa/2) +
            Math.cos(la1*Math.PI/180)*Math.cos(la2*Math.PI/180)*Math.sin(dLo/2)*Math.sin(dLo/2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  },

  async _baseAbrigos() {
    if (SGA._abrigosBaseCache) return SGA._abrigosBaseCache;
    try {
      var r = await fetch('/data/geo/abrigos_rs.geojson', { signal: AbortSignal.timeout(15000) });
      if (r.ok) {
        var gj = await r.json();
        SGA._abrigosBaseCache = gj.features || [];
        return SGA._abrigosBaseCache;
      }
    } catch(e) { console.warn('[mapa] base de abrigos:', e.message); }
    return [];
  },

  // Mesma regra da AbrigosPage: município (cod IBGE) + vizinhança de 12 km
  _abrigosDoMunicipio(base, m) {
    var self = this, ibge = String(m.cod_ibge);
    return base
      .map(function(f) {
        var c = f.geometry.coordinates, p = f.properties || {};
        return { nome: p.nome, tipoRaw: p.tipo, ibge: p.ibge, lat: c[1], lng: c[0],
                 dist_km: +self._distKm(m.lat, m.lng, c[1], c[0]).toFixed(1) };
      })
      .filter(function(l){ return l.ibge === ibge || l.dist_km <= 12; })
      .map(function(l){
        var t = self._ABRIGO_TIPOS[l.tipoRaw] || ['Local', '📍'];
        return { nome: l.nome, tipo: t[0], icone: t[1], lat: l.lat, lng: l.lng, dist_km: l.dist_km };
      })
      .sort(function(a,b){ return a.dist_km - b.dist_km; })
      .slice(0, 40);
  },

  _linksNavegacao(lat, lng) {
    var gmaps = 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng + '&travelmode=driving';
    var waze  = 'https://www.waze.com/ul?ll=' + lat + '%2C' + lng + '&navigate=yes';
    return '<div style="margin-top:6px;display:flex;gap:10px;flex-wrap:wrap;font-weight:700">' +
           '<a href="' + gmaps + '" target="_blank" rel="noopener">🧭 Google Maps</a>' +
           '<a href="' + waze  + '" target="_blank" rel="noopener">🚙 Waze</a></div>';
  },

  _avisoMapa(titulo, msg) {
    if (!SGA.maps.main) return;
    L.popup({ maxWidth: 280 })
      .setLatLng(SGA.maps.main.getCenter())
      .setContent('<b>' + titulo + '</b><br>' + msg)
      .openOn(SGA.maps.main);
  },

  async _construirAbrigos() {
    var lg = SGA.maps.layerGroups;
    if (!lg.abrigo) return;
    var m = SGA.config.municipioAtivo;
    lg.abrigo.clearLayers();
    this._abrigosIbge = m ? m.cod_ibge : null;
    if (!m || m.lat == null) {
      this._avisoMapa('🏠 Abrigos', 'Selecione um município para ver os locais candidatos a abrigo (fonte OpenStreetMap).');
      return;
    }
    var locais = this._abrigosDoMunicipio(await this._baseAbrigos(), m);
    locais.forEach(function(l) {
      var pop = '<b>' + l.icone + ' ' + l.nome + '</b><br>' +
        'Tipo: ' + l.tipo + '<br>' +
        'Distância da sede: ' + l.dist_km + ' km<br>' +
        'Coordenadas: ' + l.lat.toFixed(5) + ', ' + l.lng.toFixed(5) + '<br>' +
        'Capacidade: não publicada — designação é da Defesa Civil' +
        MapUtils._linksNavegacao(l.lat, l.lng) +
        '<div style="margin-top:4px;font-size:10px;color:#444">Fonte: OpenStreetMap · a rota nos apps usa condições ao vivo (trânsito/bloqueios)</div>';
      L.marker([l.lat, l.lng], {
        icon: L.divIcon({
          className:'',
          html:'<div style="width:18px;height:18px;border-radius:4px;background:#2D7A5C;border:2px solid #fff;color:#fff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.4)">A</div>',
          iconSize:[18,18], iconAnchor:[9,9],
        })
      })
      .bindTooltip('<b>' + l.nome + '</b><br>' + l.tipo + ' · ' + l.dist_km + ' km da sede', {sticky:true})
      .bindPopup(pop, { maxWidth: 300 })
      .addTo(lg.abrigo);
    });
    if (!locais.length) {
      this._avisoMapa('🏠 Abrigos', 'Nenhum local candidato com nome mapeado no OSM em ' + m.nome +
        ' nem num raio de 12 km — lacuna do mapeamento comunitário, não ausência de abrigos. Consulte a Defesa Civil (199).');
    }
  },

  async _construirRotas() {
    var lg = SGA.maps.layerGroups;
    if (!lg.rota) return;
    var m = SGA.config.municipioAtivo;
    lg.rota.clearLayers();
    this._rotasIbge = m ? m.cod_ibge : null;
    if (!m || m.lat == null) {
      this._avisoMapa('🟢 Rotas de fuga', 'Selecione um município para traçar as rotas (sede → abrigos candidatos mais próximos).');
      return;
    }
    var destinos = this._abrigosDoMunicipio(await this._baseAbrigos(), m)
      .filter(function(l){ return l.dist_km >= 0.3; })   // ignora locais colados na sede
      .slice(0, 3);
    if (!destinos.length) {
      this._avisoMapa('🟢 Rotas de fuga', 'Sem abrigos candidatos mapeados para traçar rotas em ' + m.nome + '. Consulte a Defesa Civil (199).');
      return;
    }
    var aviso = '<div style="margin-top:4px;font-size:10px;color:#8a5a00"><b>Atenção:</b> traçado pelas vias (OSRM/OpenStreetMap) — ' +
                'NÃO considera alagamentos, pontes caídas ou interdições em tempo real. ' +
                'Para condições ao vivo, abra a rota no Waze ou Google Maps.</div>';
    await Promise.all(destinos.map(async function(l) {
      var pop = '<b>🟢 Rota de fuga → ' + l.nome + '</b><br>' + 'Tipo: ' + l.tipo + '<br>';
      try {
        var osrm = (SGA.config && SGA.config.osrmUrl) || 'https://router.project-osrm.org';
        var url = osrm.replace(/\/$/, '') + '/route/v1/driving/' +
                  m.lng + ',' + m.lat + ';' + l.lng + ',' + l.lat +
                  '?overview=full&geometries=geojson&alternatives=false';
        var r = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var j = await r.json();
        if (!j.routes || !j.routes.length) throw new Error('sem rota');
        var rt = j.routes[0];
        var latlngs = rt.geometry.coordinates.map(function(c){ return [c[1], c[0]]; });
        pop += 'Distância pela via: ' + (rt.distance/1000).toFixed(1) + ' km<br>' +
               'Tempo estimado (sem trânsito): ' + Math.round(rt.duration/60) + ' min' +
               MapUtils._linksNavegacao(l.lat, l.lng) + aviso;
        L.polyline(latlngs, { color:'#2D7A5C', weight:3.5, opacity:.85, legenda:'pelas vias' })
          .bindTooltip('Rota de fuga → ' + l.nome + ' · ' + (rt.distance/1000).toFixed(1) + ' km (OSRM)', {sticky:true})
          .bindPopup(pop, { maxWidth: 300 })
          .addTo(lg.rota);
      } catch(e) {
        // Fallback honesto: linha reta tracejada, claramente marcada como aproximação
        console.warn('[mapa] OSRM indisponível para ' + l.nome + ':', e.message);
        pop += 'Distância em linha reta: ' + l.dist_km + ' km<br>' +
               '<span style="color:#8a5a00">Roteador OSRM indisponível — traçado aproximado (linha reta).</span>' +
               MapUtils._linksNavegacao(l.lat, l.lng) + aviso;
        L.polyline([[m.lat, m.lng], [l.lat, l.lng]], { color:'#2D7A5C', weight:2.5, opacity:.7, dashArray:'8 5', legenda:'linha reta (aproximada)' })
          .bindTooltip('Rota aproximada → ' + l.nome + ' (OSRM indisponível)', {sticky:true})
          .bindPopup(pop, { maxWidth: 300 })
          .addTo(lg.rota);
      }
    }));
  },

  // ── Setorização de Risco Geológico — SGB/CPRM (serviço oficial) ──────────
  SGB_RISCO: 'https://geoportal.sgb.gov.br/server/rest/services/gestaoterritorial/risco/MapServer',

  /* Tiles 256×256 pedidos ao /export do ArcGIS do SGB (Web Mercator) */
  _camadaSetoresSGB() {
    var base = MapUtils.SGB_RISCO;
    var Camada = L.TileLayer.extend({
      getTileUrl: function(c) {
        var t = this.getTileSize();
        var nw = this._map.unproject(c.scaleBy(t), c.z);
        var se = this._map.unproject(c.scaleBy(t).add(t), c.z);
        var a = L.CRS.EPSG3857.project(nw), b = L.CRS.EPSG3857.project(se);
        return base + '/export?bbox=' + [a.x, b.y, b.x, a.y].join(',') +
          '&bboxSR=3857&imageSR=3857&size=' + t.x + ',' + t.y +
          '&format=png32&transparent=true&layers=show:0&dpi=96&f=image';
      },
    });
    return new Camada('', { opacity: 0.75, maxZoom: 19, zIndex: 450,
      attribution: 'Setorização de Risco Geológico · <a href="https://geosgb.sgb.gov.br" target="_blank" rel="noopener">SGB/CPRM</a>' });
  },

  /* Clique no mapa com a camada ligada: consulta o setor oficial no ponto */
  _consultarSetorSGB(ev) {
    if (!SGA.ui.mapLayers || !SGA.ui.mapLayers.cprm) return;
    if (window.MedirMapa && MedirMapa._modo) return;       // não atrapalha a medição
    var mapa = SGA.maps.main;
    var url = MapUtils.SGB_RISCO + '/0/query?geometry=' + ev.latlng.lng + ',' + ev.latlng.lat +
      '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects' +
      '&outFields=municipio,num_setor,data_setor,local,tipolo_g1,tipolo_g2,grau_risco,grau_vulne,num_edif,num_domi,num_pess,sug_interv' +
      '&returnGeometry=false&f=json';
    fetch(url, { signal: AbortSignal.timeout(15000) })
      .then(function(r){ return r.json(); })
      .then(function(j){
        var f = j && j.features && j.features[0];
        if (!f) return;                                    // fora de setor: não abre nada
        var a = f.attributes, esc = function(v){ return v == null ? '—' : String(v).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
        var tip = [a.tipolo_g1, a.tipolo_g2].filter(Boolean).map(esc).join(' · ');
        L.popup({ maxWidth: 320 }).setLatLng(ev.latlng).setContent(
          '<b>Setor ' + esc(a.num_setor) + '</b><br>' + esc(a.municipio) +
          '<br>Local: ' + esc(a.local) +
          '<br>Tipologia: ' + (tip || '—') +
          '<br>Grau de risco: <b>' + esc(a.grau_risco) + '</b> · vulnerabilidade: ' + esc(a.grau_vulne) +
          '<br>Edificações: ' + esc(a.num_edif) + ' · domicílios: ' + esc(a.num_domi) + ' · pessoas: ' + esc(a.num_pess) +
          '<br>Data da setorização: ' + esc(a.data_setor) +
          (a.sug_interv ? '<br><span style="opacity:.8">Sugestão de intervenção: ' + esc(a.sug_interv) + '</span>' : '') +
          '<br><span style="opacity:.65">Fonte: Serviço Geológico do Brasil (SGB/CPRM), Setorização de Risco Geológico</span>'
        ).openOn(mapa);
      })
      .catch(function(e){ console.warn('[mapa] setor SGB:', e.message); });
  },

  toggleLayer(id) {
    if (!SGA.maps.main) return;
    var state = SGA.ui.mapLayers;
    state[id] = !state[id];
    var lg = SGA.maps.layerGroups[id];
    if (lg) {
      if (state[id]) {
        // Abrigos e Rotas são dinâmicos: (re)constrói se o município mudou
        var ibgeAtual = SGA.config.municipioAtivo ? SGA.config.municipioAtivo.cod_ibge : null;
        if (id === 'abrigo' && MapUtils._abrigosIbge !== ibgeAtual) MapUtils._construirAbrigos();
        if (id === 'rota'   && MapUtils._rotasIbge   !== ibgeAtual) MapUtils._construirRotas();
        lg.addTo(SGA.maps.main);
      }
      else SGA.maps.main.removeLayer(lg);
    }
    var btn = document.getElementById('lb-' + id);
    if (btn) {
      var classes = {risco:' on',pluvio:' on-amber',hidrov:' on-blue',cprm:' on',abrigo:' on',rota:' on'};
      btn.className = 'layer-btn' + (state[id] ? (classes[id]||' on') : '');
    }
  },

  _addMuniCircle(target, mu) {
    var cor = mu.risco ? mu.risco.cor : '#4BAF82';
    var score = mu.risco ? mu.risco.score_ia : 0.1;
    L.circle([mu.lat, mu.lng], {
      radius: 3000 + score * 6000,
      color: cor, fillColor: cor,
      fillOpacity: 0.20 + score * 0.40,
      weight: 1.5,
    })
    .bindTooltip('<b>'+mu.nome+'</b><br>Risco base (protótipo): '+(mu.risco?mu.risco.nivel_str:'N/D'), {sticky:true})
    .addTo(target);
  },

  // Centralizar mapa no município ativo
  centralizarMunicipio(municipio) {
    if (SGA.maps.main && municipio) {
      SGA.maps.main.setView([municipio.lat, municipio.lng], 11);
      // Camadas dinâmicas acompanham o filtro de município
      var st = SGA.ui.mapLayers;
      if (st.abrigo) MapUtils._construirAbrigos();
      if (st.rota)   MapUtils._construirRotas();
    }
    if (SGA.maps.mini && municipio) {
      SGA.maps.mini.setView([municipio.lat, municipio.lng], 10);
    }
  },
};

window.MapUtils  = MapUtils;
window.toggleLayer = function(id) { MapUtils.toggleLayer(id); };

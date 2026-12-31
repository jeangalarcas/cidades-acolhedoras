/**
 * SGA — Modo Bacia (public/src/services/baciaMode.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Ativado por index.html?bacia=G040 (códigos oficiais SEMA — Decreto 53.885/2018).
 * O que faz:
 *   1. Busca o detalhe da bacia (municípios membros + estações dentro do
 *      polígono) e o polígono oficial;
 *   2. Desenha o polígono e enquadra a bacia em QUALQUER mapa Leaflet que a
 *      aplicação criar (via L.Map.addInitHook — sem acoplamento por página);
 *   3. Atualiza a topbar e injeta um banner com os agregados da bacia;
 *   4. Expõe SGA.config.baciaAtiva (com Set de IBGEs e de estações) para as
 *      páginas filtrarem quando quiserem.
 */
const BaciaMode = {
  _API: 'https://sga-api-1705.onrender.com',
  _dados: null,
  _feature: null,

  async iniciar(codigo) {
    try {
      const cod = String(codigo || '').toUpperCase();
      const [det, feat] = await Promise.all([
        fetch(this._API + '/api/bacias/' + cod).then(r => r.json()),
        fetch(this._API + '/api/bacias/' + cod + '/geojson').then(r => r.json()),
      ]);
      if (det.erro) { console.warn('[BaciaMode]', det.erro); return; }
      this._dados = det;
      this._feature = feat;

      window.SGA = window.SGA || {}; SGA.config = SGA.config || {};
      SGA.config.baciaAtiva = {
        codigo: det.codigo, nome: det.nome_curto, regiao: det.regiao,
        // Sets normalizados para String — cod_ibge pode vir number (JSON local)
        // ou string (Postgres); comparar sempre via temMunicipio/temEstacao.
        ibges: new Set(det.municipios.map(m => String(m.cod_ibge))),
        estacoes: new Set(det.estacoes.map(e => String(e.codigo))),
        temMunicipio(v) { return v != null && this.ibges.has(String(v)); },
        temEstacao(v)   { return v != null && this.estacoes.has(String(v)); },
      };

      // Topbar
      const t = document.getElementById('tb-titulo') || document.querySelector('.tb-title');
      if (t) t.textContent = 'SGA — Bacia ' + det.nome_curto;
      const st = document.querySelector('.tb-sub') || document.getElementById('tb-sub');
      if (st) st.textContent = det.regiao + ' · ' + det.total_municipios + ' municípios · '
                             + det.estacoes_ativas + ' estações ativas';

      this._banner(det);
      // mapas já criados + futuros (initHook cuida dos futuros)
      (window.SGA_MAPAS || []).forEach(m => this._aplicarNoMapa(m));

      // Fase 2 — re-filtra listas que possam ter carregado ANTES da bacia chegar
      // (corrida: MunicipiosPage.iniciar roda ~1.2s após o load; AnaSensores é
      //  disparado pelo municipioInit; esta chamada garante o filtro nos 2 casos)
      if (window.MunicipiosPage && MunicipiosPage.aplicarBacia) MunicipiosPage.aplicarBacia();
      if (window.AnaSensores) AnaSensores.carregar(SGA.config.codIBGE);
      console.log('[BaciaMode] ativa:', det.codigo, det.nome_curto,
                  '·', det.total_municipios, 'municípios ·', det.total_estacoes, 'estações');
    } catch (e) { console.warn('[BaciaMode] falha:', e.message); }
  },

  _aplicarNoMapa(mapa) {
    if (!this._feature || !mapa || mapa.__baciaAplicada) return;
    try {
      const CORES = { 'Guaíba': '#2A5A8C', 'Uruguai': '#7A5C2D', 'Litoral': '#1B6B8C' };
      const ly = L.geoJSON(this._feature, {
        style: { color: CORES[this._dados.regiao] || '#2D7A5C',
                 weight: 3, fillOpacity: 0.06, dashArray: '6 4' },
        interactive: false,
      }).addTo(mapa);
      mapa.fitBounds(ly.getBounds(), { padding: [20, 20] });
      mapa.__baciaAplicada = true;
    } catch (e) { /* mapa pode não estar pronto; initHook tentará no próximo */ }
  },

  _banner(d) {
    if (document.getElementById('bacia-banner')) return;
    const alvo = document.querySelector('.page.active .page-body')
              || document.querySelector('.content') || document.body;
    const div = document.createElement('div');
    div.id = 'bacia-banner';
    div.style.cssText = 'margin:0 0 12px;padding:10px 14px;border:1px solid var(--border,#2a3f36);' +
      'border-left:4px solid #2A5A8C;border-radius:8px;background:var(--card,#12201a);' +
      'font-size:12px;color:var(--text-2,#b8c8c0);display:flex;gap:18px;flex-wrap:wrap;align-items:center';
    const reguas = d.estacoes.filter(e => e.cota_inundacao_cm != null).length;
    div.innerHTML =
      '<b style="color:var(--text-1,#e8f0ec);font-size:13px">🌊 Bacia ' + d.nome_curto + '</b>' +
      '<span>Região ' + d.regiao + '</span>' +
      '<span><b>' + d.total_municipios + '</b> municípios</span>' +
      '<span><b>' + (d.populacao_total || 0).toLocaleString('pt-BR') + '</b> hab. (sede na bacia)</span>' +
      '<span><b>' + d.estacoes_ativas + '</b>/' + d.total_estacoes + ' estações ativas</span>' +
      '<span><b>' + reguas + '</b> réguas com limiar oficial SGB</span>' +
      '<span style="opacity:.65">Fonte: ' + (d.fonte || 'SEMA/DRHS') + '</span>';
    alvo.prepend(div);
  },
};
window.BaciaMode = BaciaMode;

/* Registro universal de mapas Leaflet: qualquer mapa criado pela aplicação
   entra em SGA_MAPAS e, se houver bacia ativa, recebe polígono + enquadramento */
if (window.L && L.Map && L.Map.addInitHook) {
  L.Map.addInitHook(function () {
    (window.SGA_MAPAS = window.SGA_MAPAS || []).push(this);
    const self = this;
    setTimeout(function () {
      if (window.BaciaMode && BaciaMode._feature) BaciaMode._aplicarNoMapa(self);
    }, 400);
  });
}


/* ── Camada estadual das 25 bacias (toggle na toolbar do Mapa) ─────────── */
const BaciasCamada = {
  _layer: null, _carregando: false,
  _mapa() {
    return (window.SGA_MAPAS || []).find(m => m._container && m._container.id === 'leaflet-map')
        || (window.SGA_MAPAS || [])[0] || null;
  },
  _cor(i) { return 'hsl(' + Math.round((i * 137.508) % 360) + ',60%,52%)'; },
  _curto(nome) { return String(nome || '').replace(/^Bacia Hidrográfica (do |dos |da |de )?/, ''); },

  /* Blocos vetoriais (MVT/PBF, F005): com "Blocos vetoriais (MVT)" ligado na barra IBGE (o padrão), as bacias são
     desenhadas pelos blocos de /api/monitoramento/tiles/bacias, com a mesma cor (pela posição na lista) e o mesmo nome.
     Se um bloco falhar, a camada volta ao GeoJSON. */
  _emBlocos() {
    return !this._blocosFalha && typeof TilesVetoriais !== 'undefined' && typeof GeoOficial !== 'undefined' &&
      !!GeoOficial.modoTiles && GeoOficial.modoTiles();
  },
  _camadaBlocos(mapa) {
    if (!mapa.getPane('ccBlocos')) { const p = mapa.createPane('ccBlocos'); p.style.zIndex = 390; p.style.pointerEvents = 'none'; }
    const g = TilesVetoriais.camada({
      pane: 'ccBlocos', camadas: () => ['bacias'], zmin: { bacias: 0 }, zNativo: 12, cache: new Map(),
      url: c => BaciaMode._API + '/api/monitoramento/tiles/bacias/' + c.z + '/' + c.x + '/' + c.y + '.pbf',
      estilo: (n, p) => ({ cor: this._cor(+p.ordem), larg: 2, preench: this._cor(+p.ordem), opac: 0.07 }),
      rotulos: () => ({ texto: p => this._curto(p.nome), classe: 'bacia-label-dark', fonte: '800 11px sans-serif', folga: 6 }),
      paneRotulos: 'tooltipPane',                                        // o mesmo painel dos nomes em GeoJSON
      aoErro: (st, msg) => {
        if (this._blocosFalha) return;
        console.warn('[BaciasCamada] blocos falharam, segue em GeoJSON:', st, msg);
        this._blocosFalha = true;
        const visivel = mapa.hasLayer(g);
        if (visivel) mapa.removeLayer(g);
        if (this._layer === g) this._layer = null;
        if (visivel) this.toggle();
      },
    });
    g._emBlocos = true;
    return g;
  },
  /** a escolha "Blocos vetoriais (MVT)" mudou: refaz a camada no outro modo */
  aoTrocarModo() {
    const mapa = this._mapa(), visivel = !!(this._layer && mapa && mapa.hasLayer(this._layer));
    if (visivel) mapa.removeLayer(this._layer);
    this._layer = null; this._blocosFalha = false;
    if (visivel) this.toggle();
  },

  async toggle() {
    const mapa = this._mapa(); const btn = document.getElementById('lb-bacias');
    if (!mapa) return;
    if (this._layer && mapa.hasLayer(this._layer)) {
      mapa.removeLayer(this._layer);
      if (btn) btn.className = 'layer-btn';
      return;
    }
    if (!this._layer && !this._carregando && this._emBlocos()) this._layer = this._camadaBlocos(mapa);
    if (!this._layer && !this._carregando) {
      this._carregando = true;
      try {
        const g = await (await fetch(BaciaMode._API + '/api/bacias/geojson')).json();
        const cor = {}; g.features.forEach((f, i) => { cor[f.properties.codigo] = this._cor(i); });
        this._layer = L.geoJSON(g, {
          style: f => ({ color: cor[f.properties.codigo], weight: 2,
                         fillColor: cor[f.properties.codigo], fillOpacity: 0.07 }),
          onEachFeature: (f, ly) => {
            const curto = this._curto(f.properties.nome);
            ly.bindTooltip(curto, { permanent: true, direction: 'center', className: 'bacia-label-dark' });
          },
        });
      } catch (e) { console.warn('[BaciasCamada]', e.message); }
      this._carregando = false;
    }
    if (this._layer) {
      this._layer.addTo(mapa);
      if (btn) btn.className = 'layer-btn on-blue';
    }
  },
};
window.BaciasCamada = BaciasCamada;

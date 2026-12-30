/**
 * SGA — Mapa 3D do cadastro e unidades por pavimento (F058: Planalto nº 10) · servidor: server/routes/unidades3d.js
 *
 * • Botão "🧊 3D" na barra do mapa: troca o mapa principal pela vista 3D (MapLibre GL JS 5.24.2, licença BSD-3, carregado do unpkg
 *   só quando o 3D abre) no mesmo lugar e na mesma área; "2D" volta, no mesmo centro e na mesma escala.
 * • Edificações levantadas pela altura (pavimentos × altura do pavimento do município) e as unidades (apartamentos, salas, lojas…)
 *   desenhadas no pavimento delas: com o contorno próprio, quando vetorizado, ou na projeção da edificação. Cor pelo uso (três grupos,
 *   sempre com o nome ao lado); clicar mostra a unidade, o pavimento e a edificação. "Mostrar até o pavimento" corta a cena para ver
 *   dentro dos prédios. Navegação: arrastar, girar e inclinar (botão direito ou Ctrl + arrastar; dois dedos no celular), zoom.
 * • Na ficha da edificação: as unidades por pavimento, com incluir, gerar em série, corrigir (grava sozinho) e excluir com motivo, para
 *   quem tem a permissão de editar edificações; o contorno próprio vem do polígono selecionado no editor ("Editar / desenhar").
 * • Inclinação, modo globo e céu/atmosfera (F056: Luiziana nº 126 a 128, Treze de Maio nº 125 a 127): "De cima" e "Inclinar" (até 85°);
 *   "Modo globo" troca a projeção do mapa (setProjection do MapLibre: esfera até o zoom 11, plano a partir do 12) e afasta para a
 *   esfera aparecer; "Céu e atmosfera" liga o céu acima do horizonte e o clarão em volta do globo (setSky), e fica guardado no navegador.
 */
window.Mapa3D = {
  ML: 'https://unpkg.com/maplibre-gl@5.24.2/dist/',
  CORES: { misto: '#7a7f88', edificacao: '#c9ced6' },
  _mapa: null, _cfg: null, _lib: null, _dados: new Map(), _t: null, _corte: null, _maxPav: 1, _seq: 0, _popup: null, _destaque: null,
  /* F056 — céu: propriedades da especificação de estilo do MapLibre (sky); as cores são escolha do SGA. O clarão da atmosfera some entre os zooms 10 e 12 */
  CEU: { 'sky-color': '#5aa9ee', 'sky-horizon-blend': 0.6, 'horizon-color': '#eaf4fd', 'horizon-fog-blend': 0.6, 'fog-color': '#eaf4fd', 'fog-ground-blend': 0.3,
         'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 12, 0] },
  ESPACO: '#0b1026', ZOOM_GLOBO: 2, ZOOM_PLANO: 12, _antesGlobo: null,          // projeção "globe" do MapLibre: plana a partir do zoom 12
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, d) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d == null ? 2 : d }); },
  _base() { const C = this._C(); return C._API + '/api/cadastro/' + C._ibge; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  _carregarLib() {
    if (window.maplibregl) return Promise.resolve();
    if (this._lib) return this._lib;
    this._lib = new Promise((ok, falhou) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = this.ML + 'maplibre-gl.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = this.ML + 'maplibre-gl.js';
      s.onload = () => ok(); s.onerror = () => { this._lib = null; falhou(new Error('não foi possível carregar o mapa 3D (sem internet?)')); };
      document.head.appendChild(s);
    });
    return this._lib;
  },
  _webgl() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (_) { return false; } },
  async config(forcar) { if (!this._cfg || forcar) this._cfg = await this._req('GET', '/3d/config'); return this._cfg; },
  _cor(grupo) { return (this._cfg.grupos[grupo] && this._cfg.grupos[grupo].cor) || this.CORES.misto; },
  _css() {
    if (document.getElementById('m3d-css')) return;
    const s = document.createElement('style'); s.id = 'm3d-css';
    s.textContent = ['#mapa3d{flex:1;position:relative;min-height:320px;background:#dfe6e2}', '#mapa3d .maplibregl-map{position:absolute;inset:0}',
      '#m3d-painel{position:absolute;left:10px;top:10px;z-index:5;max-height:calc(100% - 20px);overflow:auto;box-sizing:border-box;background:rgba(255,255,255,.96);color:#1b2a22;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.25);padding:8px 10px;font-size:12.5px;max-width:300px;line-height:1.4}',
      '#m3d-painel b.t{font-size:13.5px}', '#m3d-painel .lin{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:5px 0}',
      '#m3d-painel button{font:inherit;font-size:12px;padding:3px 8px;border-radius:5px;border:1px solid #b9c6bf;background:#fff;color:#1b2a22;cursor:pointer}', '#m3d-painel button.pri{background:#1d6b4a;border-color:#1d6b4a;color:#fff}',
      '#m3d-painel input[type=number]{width:70px;padding:2px 4px;border:1px solid #bbb;border-radius:4px;font:inherit}', '#m3d-painel input[type=range]{width:150px}',
      '.m3d-cor{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:5px;vertical-align:middle;border:1px solid rgba(0,0,0,.25)}', '#m3d-status{color:#556;min-height:16px}',
      '.m3d-pop{font-size:12.5px;color:#1b2a22;max-width:260px}', '.m3d-pop table{border-collapse:collapse}', '.m3d-pop td{padding:1px 4px;vertical-align:top}', '.m3d-pop button{font:inherit;font-size:12px;margin-top:4px}',
      '#u3d table{border-collapse:collapse;width:100%;font-size:12.5px}', '#u3d th,#u3d td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:middle}', '#u3d th{background:#f4f6f5}',
      '#u3d .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}', '#u3d input,#u3d select{padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222}',
      '#u3d .cx{border:1px solid #d5dbd8;border-radius:6px;padding:6px 8px;margin:6px 0;background:#fbfcfb}', '#u3d .err{color:#b23b00}', '#u3d .ok{color:#1f6f43}'].join('');
    document.head.appendChild(s);
  },

  /* ── vista 3D no lugar do mapa principal ─────────────────────────────── */
  aberto() { return !!this._mapa; },
  alternar() { if (this._mapa && !document.body.contains(this._mapa.getContainer())) this._fecharMapa(); return this._mapa ? this.fechar() : this.abrir(); },
  /** op: { lat, lon, edificacao (id para destacar) } */
  async abrir(op) {
    const C = this._C(), m = this._m(); op = op || {};
    if (!C || !m || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para ver o cadastro em 3D.', true);
    try { await this.config(true); }
    catch (e) { return C._status(e.status === 503 ? 'O 3D ainda não foi habilitado neste ambiente.' : '3D: ' + e.message, true); }
    if (!this._webgl()) return C._status('Este navegador não mostra mapas 3D (sem WebGL).', true);
    try { await this._carregarLib(); } catch (e) { return C._status('3D: ' + e.message, true); }
    if (this._mapa) this._fecharMapa();
    this._css();
    const div0 = m.getContainer(), d = document.createElement('div'); d.id = 'mapa3d';
    div0.parentNode.insertBefore(d, div0.nextSibling); div0.style.display = 'none';
    [...div0.parentNode.children].forEach(x => { if (x !== div0 && x !== d && x.style.display !== 'none') { x.dataset.m3dOculto = '1'; x.style.display = 'none'; } });   // legendas do mapa 2D
    if (window.innerWidth < 700) d.scrollIntoView({ block: 'start' });
    const bt = document.getElementById('wg-3d'); if (bt) { bt.classList.add('on'); bt.textContent = '🗺 2D'; }
    const c = op.lat != null ? { lng: op.lon, lat: op.lat } : m.getCenter(), z = Math.max(m.getZoom(), op.lat != null ? 19 : 16) - 1;   // zoom do MapLibre = zoom do Leaflet − 1
    this._destaque = op.edificacao || null; this._corte = null; this._dados = new Map();
    this._opMaq = op.maquete ? { maquete: op.maquete, elemento: op.elemento || null } : null;   // maquete digital (F060) já ligada
    this._opNuv = op.nuvem ? { nuvem: op.nuvem } : null;                                          // nuvem de pontos (F059) já ligada
    const ml = window.maplibregl;
    this._mapa = new ml.Map({ container: d, center: [c.lng, c.lat], zoom: z, pitch: 60, bearing: -20, maxPitch: 85, attributionControl: { compact: false },
      style: { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© colaboradores do OpenStreetMap' } },
               layers: [{ id: 'osm', type: 'raster', source: 'osm' }] } });
    const mp = this._mapa;
    mp.addControl(new ml.NavigationControl({ visualizePitch: true }), 'top-right');
    mp.addControl(new ml.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this._painel(d);
    mp.on('load', () => {
      const vazio = { type: 'FeatureCollection', features: [] };
      mp.addSource('lotes', { type: 'geojson', data: vazio });
      mp.addSource('edif', { type: 'geojson', data: vazio, promoteId: 'id' });
      mp.addSource('unid', { type: 'geojson', data: vazio });
      mp.addLayer({ id: 'lotes-linha', type: 'line', source: 'lotes', paint: { 'line-color': '#c2410c', 'line-width': 1, 'line-opacity': 0.7 } });
      mp.addLayer({ id: 'edif-chao', type: 'line', source: 'edif', paint: { 'line-color': ['case', ['boolean', ['feature-state', 'destaque'], false], '#d11', '#4b5563'], 'line-width': ['case', ['boolean', ['feature-state', 'destaque'], false], 3, 1] } });
      // um pavimento é desenhado uma vez só (as unidades na cor do uso, o que não tem unidade em cinza): sem paredes sobrepostas
      mp.addLayer({ id: 'unid-3d', type: 'fill-extrusion', source: 'unid', paint: { 'fill-extrusion-color': this._corExpr(),
        'fill-extrusion-opacity': 0.92, 'fill-extrusion-base': ['get', 'base_m'], 'fill-extrusion-height': this._alturaExpr() } });
      mp.on('mouseenter', 'unid-3d', () => { mp.getCanvas().style.cursor = 'pointer'; }); mp.on('mouseleave', 'unid-3d', () => { mp.getCanvas().style.cursor = ''; });
      mp.on('click', e => this._clique(e));
      mp.on('moveend', () => { clearTimeout(this._t); this._t = setTimeout(() => this.carregar(), 300); });
      this.carregar();
      ['m3d-globo', 'm3d-ceu'].forEach(i => { const e = document.getElementById(i); if (e) e.disabled = false; });
      if (this._ceuGuardado()) this._ceu(true);
      if (window.Relevo3D) Relevo3D.ligar(mp, document.getElementById('m3d-rel'));
      if (window.Maquetes3D) Maquetes3D.ligar(mp, document.getElementById('m3d-maq'), this._opMaq);
      if (window.NuvemPontos) NuvemPontos.ligar(mp, document.getElementById('m3d-nuv'), this._opNuv);
    });
    if (window.Auth && Auth.registrar) Auth.registrar('tela', 'mapa 3d');
  },
  /* ── modo globo e céu/atmosfera (F056) ── */
  _ceuGuardado() { try { return localStorage.getItem('sga_m3d_ceu') === '1'; } catch (_) { return false; } },
  /** o céu do MapLibre (acima do horizonte e, no globo, o clarão da atmosfera); com ele, o fundo do quadro fica escuro, para o clarão aparecer em volta da esfera */
  _ceu(liga) {
    const mp = this._mapa; if (!mp) return;
    mp.setSky(liga ? this.CEU : undefined);
    mp.getContainer().style.background = liga ? this.ESPACO : '';
  },
  /** liga: troca a projeção e, se o mapa está de perto (plano), guarda a vista e afasta até a esfera aparecer.
   *  desliga: volta à projeção plana e, se o mapa ainda está afastado, à vista guardada */
  _globo(liga) {
    const mp = this._mapa; if (!mp) return;
    mp.setProjection({ type: liga ? 'globe' : 'mercator' });
    const perto = mp.getZoom() >= this.ZOOM_PLANO, m = document.getElementById('m3d-gmsg');
    if (liga && perto) {
      this._antesGlobo = { center: mp.getCenter(), zoom: mp.getZoom(), pitch: mp.getPitch(), bearing: mp.getBearing() };
      mp.easeTo({ zoom: this.ZOOM_GLOBO, pitch: 0, bearing: 0, duration: 1500 });
    }
    if (!liga) { if (this._antesGlobo && !perto) mp.easeTo(Object.assign({ duration: 1500 }, this._antesGlobo)); this._antesGlobo = null; }
    if (m) m.textContent = liga ? 'Modo globo ligado: afastado, o mapa é uma esfera; a partir do zoom ' + this.ZOOM_PLANO + ' ele volta a ser plano, e é aí que aparecem as edificações, as maquetes e as nuvens de pontos.' : '';
  },
  /** topo de cada peça, 0,15 m abaixo do pavimento de cima (marca os pavimentos); com o corte, nada passa do pavimento escolhido */
  _alturaExpr() {
    const t = ['get', 'topo_m'];
    return ['-', this._corte ? ['min', t, Math.round(this._corte * this._cfg.altura_pavimento_m * 100) / 100] : t, 0.15];
  },
  _corExpr() {
    return ['match', ['get', 'grupo'], 'residencial', this._cor('residencial'), 'comercial', this._cor('comercial'), 'outros', this._cor('outros'),
      'vazio', ['case', ['==', ['get', 'edificacao_id'], this._destaque == null ? -1 : this._destaque], '#f2c4c4', this.CORES.edificacao], this.CORES.misto];
  },
  _painel(d) {
    const cfg = this._cfg, E = x => this.esc(x), p = document.createElement('div'); p.id = 'm3d-painel';
    p.innerHTML = '<div class="lin" style="margin-top:0"><b class="t">🧊 Cadastro em 3D</b><button id="m3d-rec" aria-expanded="true" title="Recolher o painel e ver o mapa inteiro" style="margin-left:auto">▴</button></div><div id="m3d-corpo">' +
      '<div class="lin"><button class="pri" id="m3d-2d" title="Volta ao mapa 2D no mesmo lugar">🗺 Voltar ao 2D</button><button id="m3d-cima" title="Olhar de cima">⬇ De cima</button><button id="m3d-incl" title="Inclinar a vista">◢ Inclinar</button></div>' +
      '<div class="lin"><label title="Mostra o planeta como uma esfera: afasta o mapa; de perto (a partir do zoom 12) o mapa é plano"><input type="checkbox" id="m3d-globo" disabled> 🌐 Modo globo</label>' +
        '<label title="Mostra o céu acima do horizonte, com o mapa bem inclinado, e o clarão da atmosfera em volta do globo"><input type="checkbox" id="m3d-ceu" disabled> 🌤 Céu e atmosfera</label></div>' +
      '<div id="m3d-gmsg" style="color:#556"></div>' +
      '<div class="lin"><label for="m3d-corte">Mostrar até o pavimento</label> <input type="range" id="m3d-corte" min="1" max="1" value="1" disabled> <b id="m3d-corte-v">todos</b></div>' +
      '<div>' + Object.keys(cfg.grupos).map(g => '<div><i class="m3d-cor" style="background:' + cfg.grupos[g].cor + '"></i>' + E(cfg.grupos[g].nome) + '</div>').join('') +
        '<div><i class="m3d-cor" style="background:' + this.CORES.misto + '"></i>Pavimento com mais de um uso</div><div><i class="m3d-cor" style="background:' + this.CORES.edificacao + '"></i>Sem unidade cadastrada</div></div>' +
      '<div class="lin" id="m3d-alt">Altura do pavimento: ' + (cfg.pode_configurar ? '<input type="number" id="m3d-h" min="' + cfg.altura_min + '" max="' + cfg.altura_max + '" step="0.05" value="' + cfg.altura_pavimento_m + '"> m <span id="m3d-hest" style="color:#556"></span>'
        : '<b>' + this.num(cfg.altura_pavimento_m) + ' m</b>') + '</div>' +
      (cfg.padrao ? '<div style="color:#556">Altura de partida, só para desenhar: o administrador escolhe a do município.</div>' : '') +
      '<div id="m3d-rel"></div><div id="m3d-maq"></div><div id="m3d-nuv"></div></div><div id="m3d-status">Carregando…</div>';
    d.appendChild(p);
    const rec = p.querySelector('#m3d-rec');                   // recolher: fica o título e a linha de estado (útil no celular)
    rec.onclick = () => { const c = p.querySelector('#m3d-corpo'), ab = c.hidden; c.hidden = !ab; rec.textContent = ab ? '▴' : '▾'; rec.setAttribute('aria-expanded', String(ab)); rec.title = ab ? 'Recolher o painel e ver o mapa inteiro' : 'Abrir o painel'; };
    ['mousedown', 'wheel', 'touchstart', 'dblclick', 'click'].forEach(ev => p.addEventListener(ev, e => e.stopPropagation()));
    p.querySelector('#m3d-2d').onclick = () => this.fechar();
    p.querySelector('#m3d-cima').onclick = () => this._mapa.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    p.querySelector('#m3d-incl').onclick = () => this._mapa.easeTo({ pitch: 60, bearing: -20, duration: 500 });
    const gb = p.querySelector('#m3d-globo'), ceu = p.querySelector('#m3d-ceu');
    gb.onchange = () => this._globo(gb.checked);
    ceu.checked = this._ceuGuardado();
    ceu.onchange = () => { this._ceu(ceu.checked); try { localStorage.setItem('sga_m3d_ceu', ceu.checked ? '1' : '0'); } catch (_) {} };
    const r = p.querySelector('#m3d-corte');
    r.oninput = () => { const v = +r.value; this._corte = v >= this._maxPav ? null : v; p.querySelector('#m3d-corte-v').textContent = this._corte ? v + (v === 1 ? ' (térreo)' : '') : 'todos'; this._aplicarCorte(); };
    if (cfg.pode_configurar && window.SalvamentoAutomatico) {
      SalvamentoAutomatico.formulario({ raiz: p.querySelector('#m3d-alt'), estado: p.querySelector('#m3d-hest'), ler: () => ({ dados: { altura_pavimento_m: p.querySelector('#m3d-h').value } }),
        salvar: dd => this._req('PUT', '/3d/config', dd), aoSalvo: r2 => { this._cfg.altura_pavimento_m = r2.altura_pavimento_m; this._cfg.padrao = false; this._aplicarCorte(); this.carregar(); } });
    }
  },
  _aplicarCorte() {
    const mp = this._mapa; if (!mp || !mp.getLayer('unid-3d')) return;
    mp.setPaintProperty('unid-3d', 'fill-extrusion-height', this._alturaExpr());
    mp.setFilter('unid-3d', this._corte ? ['<=', ['get', 'pavimento'], this._corte] : null);
  },
  _status(t) { const s = document.getElementById('m3d-status'); if (s) s.textContent = t || ''; },
  /** busca a cena da área da tela (limitada a um quadrado em volta do centro quando a vista inclinada pega muita área) */
  async carregar() {
    const mp = this._mapa; if (!mp || !mp.getSource('edif')) return;
    const b = mp.getBounds(), c = mp.getCenter(), lado = 0.012;
    const w = Math.max(b.getWest(), c.lng - lado), s = Math.max(b.getSouth(), c.lat - lado), l = Math.min(b.getEast(), c.lng + lado), n = Math.min(b.getNorth(), c.lat + lado);
    if (mp.getZoom() < 14) { ['edif', 'unid', 'lotes'].forEach(k => mp.getSource(k).setData({ type: 'FeatureCollection', features: [] })); return this._status('Aproxime o mapa para ver as edificações em 3D.'); }
    const seq = ++this._seq, bbox = [w, s, l, n].map(x => x.toFixed(6)).join(','), C = this._C();
    this._status('Carregando…');
    try {
      const [cena, lotes] = await Promise.all([this._req('GET', '/3d/cena?bbox=' + bbox),
        mp.getZoom() >= 15 ? fetch(C._API + '/api/cadastro/' + C._ibge + '/camada/lotes?bbox=' + bbox, { headers: C._cab() }).then(r => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null)]);
      if (seq !== this._seq || !this._mapa) return;
      this._dados = new Map();
      cena.edificacoes.features.forEach(f => this._dados.set('e' + f.properties.id, f.properties));
      cena.unidades.features.forEach(f => this._dados.set(f.properties.chave, f.properties));
      mp.getSource('edif').setData(cena.edificacoes);
      mp.getSource('unid').setData({ type: 'FeatureCollection', features: cena.unidades.features.map(f => ({ type: 'Feature', geometry: f.geometry,
        properties: { chave: f.properties.chave, edificacao_id: f.properties.edificacao_id, pavimento: f.properties.pavimento, pavimento_ate: f.properties.pavimento_ate,
          grupo: f.properties.grupo, base_m: f.properties.base_m, topo_m: f.properties.topo_m } })) });
      mp.getSource('lotes').setData(lotes && lotes.type === 'FeatureCollection' ? lotes : { type: 'FeatureCollection', features: [] });
      this._maxPav = Math.max(1, ...cena.edificacoes.features.map(f => f.properties.pavimentos));
      const r = document.getElementById('m3d-corte');
      if (r) { r.max = String(this._maxPav); r.disabled = this._maxPav < 2; if (!this._corte) r.value = String(this._maxPav); }
      if (this._destaque != null) { try { mp.setFeatureState({ source: 'edif', id: this._destaque }, { destaque: true }); } catch (_) {} }
      const nU = cena.unidades.features.reduce((a, f) => a + f.properties.unidades.length, 0);
      this._status(cena.edificacoes.features.length + ' edificação(ões) e ' + nU + ' unidade(s) nesta área' + (cena.excesso ? ' (há mais: aproxime o mapa)' : '') + '. Clique numa edificação ou unidade.');
    } catch (e) { if (seq === this._seq) this._status(e.message); }
  },
  _clique(e) {
    if (window.Maquetes3D && Maquetes3D.cliqueNoMapa(e)) return;   // posicionando um elemento da maquete
    if (window.NuvemPontos && NuvemPontos.cliqueNoMapa(e)) return;  // ferramenta da nuvem de pontos (medir, perfil, área de interesse)
    const mp = this._mapa, E = x => this.esc(x);
    const fs = mp.queryRenderedFeatures(e.point, { layers: ['unid-3d'] });
    if (this._popup) { this._popup.remove(); this._popup = null; }
    if (!fs.length) return;
    const u = this._dados.get(fs[0].properties.chave); if (!u) return;
    const ed = this._dados.get('e' + u.edificacao_id);
    let html = '<div class="m3d-pop">';
    if (u.grupo === 'vazio') {
      const pav = u.pavimento === u.pavimento_ate ? this._nomePav(u.pavimento) : (u.pavimento === 1 ? 'Térreo' : u.pavimento + 'º') + ' ao ' + u.pavimento_ate + 'º pavimento';
      html += '<b>' + E(pav) + '</b><div>' + (u.pavimento === u.pavimento_ate && ed && ed.n_unidades && this._temPropria(u) ? 'Resto do pavimento, sem' : 'Sem') + ' unidade cadastrada</div>';
    } else html += '<b>' + E(this._nomePav(u.pavimento)) + '</b>' + (u.propria ? ' · contorno próprio' : '') + '<table>' +
        u.unidades.map(x => '<tr><td><b>' + E(x.identificacao) + '</b></td><td>' + E(this._cfg.tipos[x.tipo] || x.tipo) + (x.inscricao ? '<br>inscrição ' + E(x.inscricao) : '') +
          (x.area_privativa_m2 != null ? '<br>' + this.num(x.area_privativa_m2) + ' m² privativos' : '') + '</td></tr>').join('') + '</table>';
    if (ed) html += '<div style="margin-top:4px;color:#445">Edificação nº ' + ed.id + (ed.inscricao ? ' · inscrição ' + E(ed.inscricao) : '') + ' · ' + ed.pavimentos + ' pavimento(s), ' + this.num(ed.altura_m, 1) + ' m · ' +
      ed.n_unidades + ' unidade(s)' + (ed.subsolos ? ' (' + ed.subsolos + ' no subsolo, não desenhadas)' : '') + '</div><button id="m3d-ficha">Abrir a ficha da edificação</button>';
    html += '</div>';
    this._popup = new window.maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(html).addTo(mp);
    const b = document.getElementById('m3d-ficha');
    if (b && ed) b.onclick = () => { if (window.EdificacoesCadastro) EdificacoesCadastro.abrir(ed.id); };
  },
  _temPropria(u) { for (const [, v] of this._dados) if (v.propria && v.edificacao_id === u.edificacao_id && v.pavimento === u.pavimento) return true; return false; },
  _nomePav(p) { return p === 1 ? 'Térreo' : p < 0 ? (-p) + 'º subsolo' : p + 'º pavimento'; },
  _fecharMapa() {
    if (window.Relevo3D) Relevo3D.desligar();
    if (window.Maquetes3D) Maquetes3D.desligar();
    if (window.NuvemPontos) NuvemPontos.desligar();
    clearTimeout(this._t);
    if (this._popup) { this._popup.remove(); this._popup = null; }
    if (this._mapa) { try { this._mapa.remove(); } catch (_) {} this._mapa = null; }
    this._antesGlobo = null;
    const d = document.getElementById('mapa3d');
    if (d) { if (d.parentNode) d.parentNode.querySelectorAll('[data-m3d-oculto]').forEach(x => { x.style.display = ''; delete x.dataset.m3dOculto; }); d.remove(); }
  },
  /** volta ao 2D no mesmo centro e na mesma escala */
  fechar() {
    const m = this._m(), mp = this._mapa;
    let c = null, z = null;
    if (mp) { c = mp.getCenter(); z = mp.getZoom() + 1; }
    this._fecharMapa();
    const bt = document.getElementById('wg-3d'); if (bt) { bt.classList.remove('on'); bt.textContent = '🧊 3D'; }
    if (m) { m.getContainer().style.display = ''; m.invalidateSize(); if (c) m.setView([c.lat, c.lng], Math.round(z), { animate: false }); }
  },

  /* ── unidades na ficha da edificação ─────────────────────────────────── */
  /** aberto: 'incluir' ou 'gerar' deixa essa parte aberta, com o aviso (para continuar incluindo) */
  async naEdificacao(el, f, aberto, aviso) {
    if (!el) return;
    this._css();
    const E = x => this.esc(x);
    let cfg, r;
    try { [cfg, r] = await Promise.all([this.config(), this._req('GET', '/edificacao/' + f.id + '/unidades')]); }
    catch (e) { el.innerHTML = e.status === 503 ? '' : '<div class="cdt-aviso">Unidades: ' + E(e.message) + '</div>'; return; }
    const pode = cfg.pode_editar, itens = r.itens, porPav = {};
    itens.forEach(u => { (porPav[u.pavimento] = porPav[u.pavimento] || []).push(u); });
    const pavs = Object.keys(porPav).map(Number).sort((a, b) => b - a);
    const opTipos = sel => Object.keys(cfg.tipos).map(k => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + E(cfg.tipos[k]) + '</option>').join('');
    el.innerHTML = '<div id="u3d"><h3 style="margin:10px 0 4px">Unidades por pavimento <span class="cdt-cinza">(' + itens.length + ')</span></h3>' +
      '<div class="lin"><button class="cdt-b" id="u3d-ver">🧊 Ver em 3D</button><span class="cdt-cinza">' + E(r.edificacao.pavimentos) + ' pavimento(s)' +
        (r.edificacao.pavimentos_informado ? '' : ' (número de pavimentos não informado: vale 1)') + ' · 1 = térreo; −1, −2 = subsolos</span></div>' +
      (itens.length ? '<table><thead><tr><th>Pavimento</th><th>Unidade</th><th>Tipo</th><th>Inscrição</th><th>Área privativa</th><th>Contorno</th>' + (pode ? '<th></th>' : '') + '</tr></thead><tbody>' +
        pavs.map(p => porPav[p].map(u => '<tr data-uid="' + u.id + '"><td>' + E(u.pavimento_nome) + '</td><td><b>' + E(u.identificacao) + '</b>' + (u.observacao ? '<div class="cdt-cinza">' + E(u.observacao) + '</div>' : '') + '</td><td>' + E(cfg.tipos[u.tipo]) +
          '</td><td>' + E(u.inscricao || '—') + '</td><td>' + (u.area_privativa_m2 == null ? '—' : this.num(u.area_privativa_m2) + ' m²') + '</td><td>' + (u.propria ? 'próprio (' + this.num(u.area_contorno_m2) + ' m²)' : 'projeção da edificação') + '</td>' +
          (pode ? '<td style="white-space:nowrap"><button class="cdt-b" data-ued="' + u.id + '">Corrigir</button><button class="cdt-b" data-uex="' + u.id + '">Excluir</button></td>' : '') + '</tr>' +
          (pode ? '<tr data-uform="' + u.id + '" style="display:none"><td colspan="7"></td></tr>' : '')).join('')).join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhuma unidade cadastrada nesta edificação.</div>') +
      (pode ? '<details class="cx" data-parte="incluir"><summary><b>Incluir unidade</b></summary><div class="lin"><label>Pavimento <input type="number" id="u3d-pav" min="' + cfg.pav_min + '" max="' + cfg.pav_max + '" value="1" style="width:64px"></label>' +
          '<label>Unidade <input type="text" id="u3d-id" maxlength="40" placeholder="Apto 301" style="width:110px"></label><label>Tipo <select id="u3d-tipo">' + opTipos('apartamento') + '</select></label>' +
          '<label>Inscrição <input type="text" id="u3d-insc" maxlength="40" style="width:120px"></label><label>Área privativa (m²) <input type="text" id="u3d-area" style="width:70px"></label></div>' +
          '<div class="lin"><label><input type="checkbox" id="u3d-geo"> Contorno próprio: o polígono selecionado no editor (“Editar / desenhar”)</label></div>' +
          '<div class="lin"><button class="cdt-b cdt-pri" id="u3d-incluir">Incluir</button><span id="u3d-imsg"></span></div></details>' +
        '<details class="cx" data-parte="gerar"><summary><b>Gerar unidades em série</b></summary><div class="lin"><label>Do pavimento <input type="number" id="u3d-gde" value="2" style="width:56px"></label><label>ao <input type="number" id="u3d-gate" value="' + E(r.edificacao.pavimentos) + '" style="width:56px"></label>' +
          '<label>Unidades por pavimento <input type="number" id="u3d-gpor" min="1" max="50" value="4" style="width:56px"></label><label>Modelo <input type="text" id="u3d-gmod" value="Apto {p}{nn}" maxlength="30" style="width:120px" title="{p} = pavimento; {n} = número da unidade; {nn} = com dois dígitos"></label>' +
          '<label>Tipo <select id="u3d-gtipo">' + opTipos('apartamento') + '</select></label></div><div class="cdt-cinza">{p} = pavimento, {nn} = número da unidade com dois dígitos: “Apto {p}{nn}” dá Apto 301, Apto 302… As que já existem ficam como estão.</div>' +
          '<div class="lin"><button class="cdt-b cdt-pri" id="u3d-gerar">Gerar</button><span id="u3d-gmsg"></span></div></details>' : '') + '</div>';
    const q = x => el.querySelector(x);
    q('#u3d-ver').onclick = () => { const md = document.getElementById('ed-modal'); if (md) md.remove(); this.abrir({ lat: f.lat, lon: f.lon, edificacao: f.id }); };
    if (!pode) return;
    if (aberto) { const dt = el.querySelector('[data-parte="' + aberto + '"]'), m = q(aberto === 'gerar' ? '#u3d-gmsg' : '#u3d-imsg'); if (dt) dt.open = true; if (m && aviso) { m.className = 'ok'; m.textContent = aviso; } }
    q('#u3d-incluir').onclick = async () => {
      const m = q('#u3d-imsg'), c = { pavimento: q('#u3d-pav').value, identificacao: q('#u3d-id').value, tipo: q('#u3d-tipo').value, inscricao: q('#u3d-insc').value, area_privativa_m2: q('#u3d-area').value };
      try {
        if (q('#u3d-geo').checked) c.geometria = this._geoDoEditor();
        await this._req('POST', '/edificacao/' + f.id + '/unidades', c); this.naEdificacao(el, f, 'incluir', 'Unidade “' + c.identificacao.trim().replace(/\s+/g, ' ') + '” incluída.');
      } catch (e) { m.className = 'err'; m.textContent = e.message; }
    };
    q('#u3d-gerar').onclick = async () => {
      const m = q('#u3d-gmsg');
      try { const g = await this._req('POST', '/edificacao/' + f.id + '/unidades/gerar', { pav_de: q('#u3d-gde').value, pav_ate: q('#u3d-gate').value, por_pavimento: q('#u3d-gpor').value, modelo: q('#u3d-gmod').value, tipo: q('#u3d-gtipo').value });
        this.naEdificacao(el, f, 'gerar', g.criadas + ' unidade(s) criada(s)' + (g.ja_existiam ? '; ' + (g.ja_existiam === 1 ? '1 já existia e ficou como estava' : g.ja_existiam + ' já existiam e ficaram como estavam') : '') + '.'); }
      catch (e) { m.className = 'err'; m.textContent = e.message; }
    };
    el.querySelectorAll('[data-ued]').forEach(b => { b.onclick = () => this._corrigir(el, f, itens.find(u => u.id === +b.dataset.ued), opTipos); });
    el.querySelectorAll('[data-uex]').forEach(b => { b.onclick = () => this._excluir(el, f, itens.find(u => u.id === +b.dataset.uex)); });
  },
  /** o polígono selecionado no editor de desenho (um só), em GeoJSON */
  _geoDoEditor() {
    const Ed = window.EditorMapa, sel = Ed && Ed._fg ? Ed._selecionadas() : [];
    const pol = sel.filter(l => { const g = l.toGeoJSON(10).geometry; return g && (g.type === 'Polygon' || g.type === 'MultiPolygon'); });
    if (pol.length !== 1) throw new Error('selecione um único polígono no editor (“Editar / desenhar”) para usar como contorno da unidade');
    return pol[0].toGeoJSON(10).geometry;   // 10 casas, como o editor grava (o padrão do Leaflet, 6 casas, tira até ~10 cm do contorno)
  },
  _corrigir(el, f, u, opTipos) {
    const linha = el.querySelector('[data-uform="' + u.id + '"]'), td = linha.firstElementChild, E = x => this.esc(x);
    if (linha.style.display === '') { linha.style.display = 'none'; td.innerHTML = ''; return this.naEdificacao(el, f); }
    linha.style.display = '';
    td.innerHTML = '<div class="lin" data-uf><label>Pavimento <input type="number" data-k="pavimento" value="' + u.pavimento + '" style="width:60px"></label>' +
      '<label>Unidade <input type="text" data-k="identificacao" maxlength="40" value="' + E(u.identificacao) + '" style="width:110px"></label><label>Tipo <select data-k="tipo">' + opTipos(u.tipo) + '</select></label>' +
      '<label>Inscrição <input type="text" data-k="inscricao" maxlength="40" value="' + E(u.inscricao || '') + '" style="width:120px"></label>' +
      '<label>Área privativa (m²) <input type="text" data-k="area_privativa_m2" value="' + (u.area_privativa_m2 == null ? '' : String(u.area_privativa_m2).replace('.', ',')) + '" style="width:70px"></label>' +
      '<label>Observação <input type="text" data-k="observacao" maxlength="500" value="' + E(u.observacao || '') + '" style="width:180px"></label></div>' +
      '<div class="lin"><button class="cdt-b" data-ugeo>Usar o polígono selecionado no editor</button>' + (u.propria ? '<button class="cdt-b" data-usem>Tirar o contorno próprio</button>' : '') + '<span data-uest class="cdt-cinza"></span></div>';
    const fm = td.querySelector('[data-uf]'), est = td.querySelector('[data-uest]');
    SalvamentoAutomatico.formulario({ raiz: fm, estado: est, ler: () => { const o = {}; fm.querySelectorAll('[data-k]').forEach(i => { o[i.dataset.k] = i.value; }); return { dados: o }; },
      salvar: dd => this._req('PUT', '/unidade/' + u.id, dd) });
    const geo = async g => { try { await this._req('PUT', '/unidade/' + u.id, { geometria: g }); est.className = 'ok'; est.textContent = g ? 'Contorno próprio gravado.' : 'Contorno próprio retirado: vale a projeção da edificação.'; }
      catch (e) { est.className = 'err'; est.textContent = e.message; } };
    td.querySelector('[data-ugeo]').onclick = () => { try { geo(this._geoDoEditor()); } catch (e) { est.className = 'err'; est.textContent = e.message; } };
    if (td.querySelector('[data-usem]')) td.querySelector('[data-usem]').onclick = () => geo(null);
  },
  _excluir(el, f, u) {
    const linha = el.querySelector('[data-uform="' + u.id + '"]'), td = linha.firstElementChild;
    linha.style.display = '';
    td.innerHTML = '<div class="lin cdt-aviso">Excluir a unidade “' + this.esc(u.identificacao) + '” (' + this.esc(u.pavimento_nome) + '). <label>Motivo <input type="text" data-xmot maxlength="500" style="width:240px"></label>' +
      '<button class="cdt-b cdt-pri" data-xok>Excluir</button><button class="cdt-b" data-xno>Cancelar</button><span data-xmsg class="err"></span></div>';
    td.querySelector('[data-xno]').onclick = () => { linha.style.display = 'none'; td.innerHTML = ''; };
    td.querySelector('[data-xok]').onclick = async () => {
      try { await this._req('DELETE', '/unidade/' + u.id, { motivo: td.querySelector('[data-xmot]').value }); this.naEdificacao(el, f); }
      catch (e) { td.querySelector('[data-xmsg]').textContent = e.message; }
    };
  },
};

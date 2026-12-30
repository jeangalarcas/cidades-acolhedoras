/**
 * SGA — Relevo no mapa 3D (F068: Luiziana nº 154 e 155) · seção "Relevo" do painel de mapa3d.js
 *
 * • Seis modos: plano, relevo sombreado, sombreado multidirecional, 3D, 3D sombreado e 3D sombreado multidirecional. O sombreado e o terreno são do
 *   MapLibre GL JS (camada hillshade e setTerrain), a partir de tiles PNG de elevação em Terrain-RGB ou terrarium.
 * • Modelos: os guardados no SGA e publicados pelo administrador (rastersMunicipio.js), os serviços de blocos cadastrados e o modelo global de
 *   relevoMapa.js. Arquivo GeoTIFF de fora do SGA não tem tiles: serve às ferramentas de cota e perfil, não a esta vista.
 * • Exagero de 1 a 3 vezes, para terreno plano; 1 é a altura real. Nada é gravado: o modo volta a "plano" quando o 3D é aberto de novo.
 */
const Relevo3D = {
  MODOS: { plano: ['Plano', 0, null], sombra: ['Relevo sombreado', 0, 'standard'], multi: ['Relevo sombreado multidirecional', 0, 'multidirectional'],
           '3d': ['3D', 1, null], '3d-sombra': ['3D sombreado', 1, 'standard'], '3d-multi': ['3D sombreado multidirecional', 1, 'multidirectional'] },
  /* luz do noroeste, como nas cartas; no multidirecional, quatro luzes, de oeste a nordeste: aparecem também as encostas que ficam de lado para a do noroeste */
  TINTA: { standard: { 'hillshade-exaggeration': 0.6, 'hillshade-shadow-color': '#2b2f36', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#3b4048' },
           multidirectional: { 'hillshade-exaggeration': 0.4, 'hillshade-illumination-direction': [270, 315, 0, 45], 'hillshade-illumination-altitude': [30, 30, 30, 30],
             'hillshade-shadow-color': ['#2b2f36', '#2b2f36', '#2b2f36', '#2b2f36'], 'hillshade-highlight-color': ['#ffffff', '#ffffff', '#ffffff', '#ffffff'] } },
  _mp: null, _el: null, _modo: 'plano', _mod: null, _exagero: 1, _mods: [],

  esc(x) { return Mapa3D.esc(x); },
  /** a fonte de elevação do MapLibre para um modelo; null quando ele não tem tiles */
  fonte(m) {
    const url = m.blocos || (m.formato === 'blocos' ? m.url : null); if (!url) return null;
    const f = { type: 'raster-dem', tiles: [url], tileSize: 256, maxzoom: m.zoom, encoding: m.blocos ? 'mapbox' : m.codificacao, attribution: this.esc('Relevo: ' + (m.fonte || m.nome)) };
    if (m.limites) f.bounds = m.limites;
    return f;
  },
  async ligar(mp, el) {
    this._mp = mp; this._el = el; this._modo = 'plano'; this._exagero = 1; this._mod = null; if (!el || !window.RelevoMapa) return;
    let lista = []; try { lista = (await RelevoMapa._carregarModelos()).lista; } catch (_) {}
    if (this._mp !== mp) return;
    const todos = lista.filter(m => m.ativo !== false); this._mods = todos.filter(m => this.fonte(m)).concat(RelevoMapa._modGlobal()); this._mod = this._mods[0];
    const E = x => this.esc(x), op = (v, t) => '<option value="' + E(v) + '">' + E(t) + '</option>', fora = todos.length - this._mods.length + 1;
    el.innerHTML = '<div style="border-top:1px solid #dde4e0;margin-top:6px;padding-top:4px"><b>⛰ Relevo</b><div class="lin"><label>Modo <select id="r3d-modo">' + Object.keys(this.MODOS).map(k => op(k, this.MODOS[k][0])).join('') + '</select></label></div>' +
      '<div class="lin"><label>Modelo <select id="r3d-mod" style="max-width:190px">' + this._mods.map((m, i) => op(i, RelevoMapa._rotMod(m))).join('') + '</select></label></div>' +
      '<div class="lin" id="r3d-ex" hidden><label>Exagero <input type="range" id="r3d-exagero" min="1" max="3" step="0.5" value="1"></label> <b id="r3d-exv"></b></div><div id="r3d-msg" role="status" style="color:#556"></div>' +
      (fora ? '<div style="color:#556">' + fora + (fora === 1 ? ' modelo em arquivo externo não aparece' : ' modelos em arquivo externo não aparecem') + ' aqui: o relevo precisa de tiles.</div>' : '') + '</div>';
    const q = i => el.querySelector('#' + i);
    q('r3d-modo').onchange = e => {
      this._modo = e.target.value; this.aplicar();
      const d = this.MODOS[this._modo][1], v = mp.getPitch(); if (d ? v < 30 : v) mp.easeTo({ pitch: d ? 65 : 0, duration: 600 });          // plano se olha de cima; em 3D, a inclinação que já serve fica
    };
    q('r3d-mod').onchange = e => { this._mod = this._mods[+e.target.value]; this.aplicar(); };
    q('r3d-exagero').oninput = e => { this._exagero = +e.target.value; this.aplicar(); };
    this._aoErrar = e => { if (/^r3d-/.test(e.sourceId || '')) this._msg('O modelo “' + this._mod.nome + '” não respondeu em parte desta área.'); }; mp.on('error', this._aoErrar);
    this.aplicar();
  },
  _msg(t) { const m = this._el && this._el.querySelector('#r3d-msg'); if (m) m.textContent = t; },
  /** refaz o relevo no modo, no modelo e com o exagero escolhidos; terreno e sombra têm cada um a sua fonte, como a documentação do MapLibre recomenda */
  aplicar() {
    const mp = this._mp, [, tresD, metodo] = this.MODOS[this._modo], q = i => this._el.querySelector('#' + i); if (!mp) return;
    this.limpar();
    if (metodo) {
      mp.addSource('r3d-sombra', this.fonte(this._mod));
      mp.addLayer({ id: 'r3d-sombra', type: 'hillshade', source: 'r3d-sombra', paint: Object.assign({ 'hillshade-method': metodo }, this.TINTA[metodo]) }, mp.getLayer('lotes-linha') ? 'lotes-linha' : undefined);
    }
    if (tresD) { mp.addSource('r3d-terreno', this.fonte(this._mod)); mp.setTerrain({ source: 'r3d-terreno', exaggeration: this._exagero }); }
    q('r3d-ex').hidden = !tresD; q('r3d-exv').textContent = this._exagero.toLocaleString('pt-BR') + '×' + (this._exagero === 1 ? ' (altura real)' : '');
    const m = this._mod, L = m.limites, b = mp.getBounds(), fora = this._modo !== 'plano' && L && (b.getEast() < L[0] || b.getWest() > L[2] || b.getNorth() < L[1] || b.getSouth() > L[3]);
    this._msg(fora ? 'O modelo “' + m.nome + '” não cobre esta área.' : tresD ? 'Maquetes e nuvens de pontos ficam na altura do plano do mapa e podem sumir sob o terreno: para vê-las, use um modo sem 3D.' : '');
  },
  limpar() {
    const mp = this._mp; if (!mp) return;
    if (mp.getTerrain()) mp.setTerrain(null);
    if (mp.getLayer('r3d-sombra')) mp.removeLayer('r3d-sombra');
    ['r3d-sombra', 'r3d-terreno'].forEach(s => { if (mp.getSource(s)) mp.removeSource(s); });
  },
  desligar() { this._mp = null; this._el = null; },
};
window.Relevo3D = Relevo3D;

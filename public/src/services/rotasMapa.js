/**
 * SGA — Rota por vários pontos no mapa (public/src/services/rotasMapa.js) — F062: Nova Prata NP09
 * ─────────────────────────────────────────────────────────────────────────────
 * A pessoa marca a origem, as paradas e o destino no mapa e recebe a rota pelas vias: cada segmento, com o passo a passo, a distância
 * total e o tempo estimado, e as rotas sugeridas: as alternativas do servidor e, com duas paradas ou mais, a melhor ordem delas.
 * O cálculo é do servidor de rotas OSRM (SGA.config.osrmUrl), nos serviços route e trip da API documentada em
 * https://github.com/Project-OSRM/osrm-backend/blob/master/docs/http.md. Nada é gravado; os pontos vão só para esse servidor.
 * O servidor público de demonstração pede no máximo um pedido por segundo, o crédito e o link para corrigir o mapa
 * (https://map.project-osrm.org/about.html), e não serve para produção: o município precisa de um servidor próprio.
 */
const RotasMapa = {
  MAX: 25, PAUSA: 1100, LONGE: 100,          // pontos por rota; ms entre dois pedidos; metros até a via a partir dos quais a tela avisa (escolhas do SGA)
  _pts: [], _sug: [], _sel: 0, _notas: [], _vez: 0, _ultimo: 0, _marcando: false,

  _m() { return window.CamadasMapa && CamadasMapa._map; },
  esc(x) { return CamadasMapa.esc(x); },
  _base() { return SGA.config.osrmUrl.replace(/\/$/, ''); },
  dist(m) { return Math.round(m) < 1000 ? Math.round(m) + ' m' : (m / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km'; },
  tempo(s) { const m = Math.round(s / 60), h = Math.floor(m / 60); return m < 1 ? 'menos de 1 min' : (h ? h + ' h' : '') + (h && m % 60 ? ' ' : '') + (m % 60 ? m % 60 + ' min' : ''); },

  /* ── servidor de rotas ──────────────────────────────────────────────── */
  _url(servico, pts, extra) {
    return this._base() + '/' + servico + '/v1/driving/' + pts.map(p => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';') + '?steps=true&overview=full&geometries=geojson' + extra;
  },
  ERROS: { NoRoute: 'Não há rota pelas vias entre esses pontos.', NoSegment: 'Um dos pontos está longe demais de uma via.', TooBig: 'São pontos demais para o servidor de rotas.' },
  async _pedir(servico, pts, extra) {
    const vez = this._vez, espera = this._ultimo + this.PAUSA - Date.now(); this._ultimo = Date.now() + Math.max(0, espera);
    if (espera > 0) await new Promise(ok => setTimeout(ok, espera));
    if (vez !== this._vez) throw new Error('os pontos mudaram durante a pausa');          // o pedido não sai; quem chamou descarta
    let j;
    try { j = await (await fetch(this._url(servico, pts, extra), { signal: AbortSignal.timeout(15000) })).json(); }
    catch (_) { throw new Error('O servidor de rotas não respondeu. Tente de novo em instantes.'); }
    if (j.code !== 'Ok') throw new Error(this.ERROS[j.code] || 'O servidor de rotas recusou o pedido (' + j.code + ').');
    return j;
  },
  async calcular() {
    const vez = ++this._vez, pts = this._pts.slice(), marcada = pts.map((_, i) => i);
    this._parar(); this._sug = []; this._notas = []; this._calculando = true; this._pintar(); this._msg('Calculando…');
    try {
      const j = await this._pedir('route', pts, '&alternatives=true');
      if (vez !== this._vez) return;
      this._sug = j.routes.map((rota, i) => ({ nome: i ? 'Alternativa ' + i : pts.length > 2 ? 'Na ordem marcada' : 'Rota sugerida', rota, ordem: marcada }));
      this._sel = 0;
      j.waypoints.forEach((w, i) => { if (w.distance >= this.LONGE) this._notas.push('O ponto ' + (i + 1) + ' está a ' + this.dist(w.distance) + ' da via mais próxima: a rota ' + (i ? 'passa pela' : 'começa na') + ' via.'); });
    } catch (e) { if (vez === this._vez) { this._calculando = false; this._pintar(); this._msg(e.message, true); } return; }
    this._calculando = false; this._pintar(); this._msg(''); this._enquadrar(this._sug[0].rota.geometry.coordinates);
    if (pts.length < 4) return;          // com uma parada só, não há outra ordem
    try {
      const t = await this._pedir('trip', pts, '&roundtrip=false&source=first&destination=last');
      if (vez !== this._vez) return;
      const ordem = marcada.slice().sort((a, b) => t.waypoints[a].waypoint_index - t.waypoints[b].waypoint_index);
      if (ordem.some((k, i) => k !== i)) this._sug.push({ nome: 'Melhor ordem das paradas: ' + ordem.map(k => k + 1).join(', '), rota: t.trips[0], ordem });
      else this._notas.push('A ordem marcada já é a melhor que o servidor de rotas encontrou.');
    } catch (_) { if (vez !== this._vez) return; this._notas.push('Não foi possível calcular a melhor ordem das paradas.'); }
    this._pintar();
  },

  /* ── o texto de cada manobra (StepManeuver da API); tipo desconhecido é tratado como curva, como a documentação pede ── */
  LADO: { uturn: 'faça o retorno', 'sharp right': 'vire acentuadamente à direita', right: 'vire à direita', 'slight right': 'vire levemente à direita', straight: 'siga em frente',
    'slight left': 'vire levemente à esquerda', left: 'vire à esquerda', 'sharp left': 'vire acentuadamente à esquerda' },
  instrucao(passo, ponto) {
    const { type, modifier, exit } = passo.maneuver, via = passo.name ? passo.name + (passo.ref ? ' (' + passo.ref + ')' : '') : passo.ref || 'via sem nome';
    const mao = /right/.test(modifier) ? 'à direita' : /left/.test(modifier) ? 'à esquerda' : '', vire = this.LADO[modifier] || this.LADO.straight, reto = vire === this.LADO.straight, M = t => t[0].toUpperCase() + t.slice(1);
    switch (type) {
      case 'depart': return 'Siga por ' + via;
      case 'arrive': return 'Chegada ao ponto ' + ponto + (mao && ', ' + mao);
      case 'new name': case 'notification': return 'Continue por ' + via;
      case 'continue': return reto ? 'Continue por ' + via : M(vire) + (modifier === 'uturn' ? ' em ' : ' para continuar em ') + via;
      case 'merge': return 'Entre em ' + via;
      case 'on ramp': return 'Pegue o acesso a ' + via;
      case 'off ramp': return 'Pegue a saída para ' + via;
      case 'fork': return 'Na bifurcação, ' + (mao ? 'mantenha-se ' + mao : vire) + ' por ' + via;
      case 'end of road': return 'No fim da via, ' + vire + ' em ' + via;
      case 'roundabout': case 'rotary': return exit ? 'Na rotatória, pegue a ' + exit + 'ª saída para ' + via : 'Entre na rotatória';
      case 'roundabout turn': return 'Na rotatória, ' + vire + ' em ' + via;
      case 'exit roundabout': case 'exit rotary': return 'Saia da rotatória em ' + via;
      default: return M(vire) + (reto ? ' por ' : ' em ') + via;
    }
  },

  /* ── marcar os pontos ───────────────────────────────────────────────── */
  abrir() {
    const m = this._m(); if (!m) return;
    if (document.getElementById('rt-painel')) return this.fechar();
    this._css();
    const p = document.createElement('div'); p.id = 'rt-painel';
    p.innerHTML = '<button id="rt-x" title="Fechar e limpar" aria-label="Fechar e limpar">×</button><h4>🧭 Rota por vários pontos</h4>' +
      '<div id="rt-dica">Clique no mapa para marcar a origem, as paradas e o destino, nessa ordem. Arraste um ponto para mudar de lugar.</div><ol id="rt-pontos"></ol>' +
      '<div class="rt-bt"><button class="cdt-b cdt-pri" id="rt-calc">Calcular rota</button><button class="cdt-b" id="rt-marcar">＋ Marcar pontos</button><button class="cdt-b" id="rt-limpar">Limpar</button></div>' +
      '<div id="rt-msg" role="status" aria-live="polite"></div><div id="rt-res"></div>' +
      '<div id="rt-credito">Tempo estimado sem trânsito; a rota não considera alagamentos nem interdições. Os pontos marcados são enviados ao servidor de rotas (' + this.esc(new URL(this._base()).host) + ').<br>' +
      'Rotas: OSRM, com dados © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">colaboradores do OpenStreetMap</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Corrigir o mapa</a></div>';
    document.querySelector('#p-mapa .map-wrap').appendChild(p);
    p.querySelector('#rt-x').onclick = () => this.fechar();
    p.querySelector('#rt-calc').onclick = () => this.calcular();
    p.querySelector('#rt-marcar').onclick = () => (this._marcando ? this._parar() : this._marcar());
    p.querySelector('#rt-limpar').onclick = () => { this._mudou([]); this._marcar(); };
    p.querySelector('#rt-pontos').onclick = e => {
      const b = e.target.closest('[data-rt]'); if (!b) return;
      const i = [...p.querySelectorAll('#rt-pontos li')].indexOf(b.closest('li')), q = this._pts.slice(), [x] = q.splice(i, 1);
      if (b.dataset.rt !== 'tira') q.splice(i + (b.dataset.rt === 'sobe' ? -1 : 1), 0, x);
      this._mudou(q);
    };
    p.querySelector('#rt-res').onclick = e => {
      const s = e.target.closest('[data-sug]'), k = e.target.closest('[data-passo]');
      if (s) { this._sel = +s.dataset.sug; this._pintar(); }
      if (k) { const [a, b] = k.dataset.passo.split(',').map(Number), c = this._sug[this._sel].rota.legs[a].steps[b].maneuver.location; m.setView([c[1], c[0]], Math.max(m.getZoom(), 17)); }
      if (e.target.id === 'rt-usar') {          // os pontos passam para a ordem sugerida; a rota é a mesma, sem outro pedido
        const g = this._sug[this._sel]; this._mudou(g.ordem.map(i => this._pts[i]));
        this._sug = [{ nome: 'Na ordem marcada', rota: g.rota, ordem: g.ordem.map((_, i) => i) }]; this._sel = 0; this._pintar();
      }
    };
    this._grp = L.layerGroup().addTo(m);
    document.getElementById('wg-rota').className = 'layer-btn on-blue';
    this._mudou([]); this._marcar();
  },
  fechar() {
    this._parar(); this._vez++; this._pts = []; this._sug = []; this._notas = []; this._calculando = false;
    if (this._grp) this._grp.remove();
    const p = document.getElementById('rt-painel'), b = document.getElementById('wg-rota');
    if (p) p.remove(); if (b) b.className = 'layer-btn';
  },
  _marcar() {
    const m = this._m(), c = m.getContainer(); if (this._marcando) return;
    this._marcando = true; c.style.cursor = 'crosshair'; m.doubleClickZoom.disable();
    // lido no contêiner, na fase de captura, como na medição: uma camada com balão ou ficha não segura o clique
    this._clique = e => {
      if (e.target.closest('.leaflet-control, .rt-pt') || m.dragging.moved()) return;
      e.stopPropagation();
      const u = this._pts[this._pts.length - 1], q = m.mouseEventToContainerPoint(e);
      if (u && m.latLngToContainerPoint(u).distanceTo(q) < 3) return;          // o segundo clique de um duplo clique
      if (this._pts.length >= this.MAX) return this._msg('São até ' + this.MAX + ' pontos por rota.', true);
      this._mudou(this._pts.concat(m.containerPointToLatLng(q)));
    };
    this._tecla = e => { if (e.key === 'Escape') this._parar(); };
    this._outra = e => { if (e.target.closest('.map-toolbar button')) this._parar(); };          // outra ferramenta do mapa vai usar o clique
    c.addEventListener('click', this._clique, true); document.addEventListener('keydown', this._tecla); document.addEventListener('click', this._outra, true);
    this._botao();
  },
  _parar() {
    if (!this._marcando) return;
    const m = this._m(), c = m.getContainer();
    this._marcando = false; c.style.cursor = ''; m.doubleClickZoom.enable();
    c.removeEventListener('click', this._clique, true); document.removeEventListener('keydown', this._tecla); document.removeEventListener('click', this._outra, true);
    this._botao();
  },
  _botao() { const b = document.getElementById('rt-marcar'); if (b) { b.textContent = this._marcando ? '✓ Marcando pontos' : '＋ Marcar pontos'; b.setAttribute('aria-pressed', this._marcando); } },
  /** pontos novos: a rota calculada, e a que estiver a caminho, deixa de valer */
  _mudou(pts) { this._pts = pts; this._vez++; this._sug = []; this._notas = []; this._calculando = false; this._msg(''); this._pintar(); },

  /* ── tela ───────────────────────────────────────────────────────────── */
  _msg(t, erro) { const e = document.getElementById('rt-msg'); if (e) { e.textContent = t; e.className = erro ? 'erro' : ''; } },
  _enquadrar(cs) { this._m().fitBounds(L.latLngBounds(cs.map(c => [c[1], c[0]])), { padding: [50, 50], maxZoom: 17 }); },
  _pintar() {
    const n = this._pts.length, E = x => this.esc(x), q = s => document.querySelector('#rt-painel ' + s);
    q('#rt-calc').disabled = n < 2 || this._calculando;
    q('#rt-pontos').innerHTML = this._pts.map((p, i) => '<li><b>' + (i + 1) + '</b> <span>' + (i === 0 ? 'Origem' : i === n - 1 ? 'Destino' : 'Parada') + ' <small>' + p.lat.toFixed(5) + ', ' + p.lng.toFixed(5) + '</small></span>' +
      [['sobe', '▲', 'Antes', i === 0], ['desce', '▼', 'Depois', i === n - 1], ['tira', '✕', 'Tirar', false]].map(b => '<button data-rt="' + b[0] + '" title="' + b[2] + '" aria-label="' + b[2] + ': ponto ' + (i + 1) + '"' + (b[3] ? ' disabled' : '') + '>' + b[1] + '</button>').join('') + '</li>').join('');
    const g = this._sug[this._sel], r = g && g.rota;
    q('#rt-res').innerHTML = !g ? '' : '<div id="rt-sug">' + this._sug.map((s, i) => '<button data-sug="' + i + '" aria-pressed="' + (i === this._sel) + '"><b>' + E(s.nome) + '</b> ' + this.dist(s.rota.distance) + ' · ' + this.tempo(s.rota.duration) + '</button>').join('') + '</div>' +
      '<div id="rt-total">Distância total: <b>' + this.dist(r.distance) + '</b> · Tempo estimado: <b>' + this.tempo(r.duration) + '</b></div>' +
      (g.ordem.some((k, i) => k !== i) ? '<button class="cdt-b" id="rt-usar">Usar esta ordem</button>' : '') + (this._notas.length ? '<div id="rt-notas">' + this._notas.map(E).join('<br>') + '</div>' : '') +
      '<div id="rt-seg">' + r.legs.map((l, a) => '<details><summary>' + (g.ordem[a] + 1) + ' → ' + (g.ordem[a + 1] + 1) + ': <b>' + this.dist(l.distance) + ' · ' + this.tempo(l.duration) + '</b>' + (l.summary ? ' por ' + E(l.summary) : '') + '</summary><ol>' +
        l.steps.map((s, b) => '<li><button data-passo="' + a + ',' + b + '" title="Ver no mapa">' + E(this.instrucao(s, g.ordem[a + 1] + 1)) + '</button>' + (s.distance ? ' <small>' + this.dist(s.distance) + '</small>' : '') + '</li>').join('') + '</ol></details>').join('') + '</div>';
    // no mapa: as sugestões em cinza, a escolhida por cima, e os pontos numerados
    this._grp.clearLayers();
    const linha = (s, i, op) => L.polyline(s.rota.geometry.coordinates.map(c => [c[1], c[0]]), op).on('click', e => { L.DomEvent.stop(e); this._sel = i; this._pintar(); }).addTo(this._grp);
    this._sug.forEach((s, i) => { if (i !== this._sel) linha(s, i, { color: '#7d8a99', weight: 4, opacity: 0.8 }); });
    if (g) linha(g, this._sel, { color: '#1f5fa8', weight: 6, opacity: 0.85 });
    this._pts.forEach((p, i) => L.marker(p, { draggable: true, zIndexOffset: 1000, icon: L.divIcon({ className: 'rt-pt', html: String(i + 1), iconSize: [24, 24] }) })
      .on('dragend', e => this._mudou(this._pts.map((x, k) => (k === i ? e.target.getLatLng() : x)))).addTo(this._grp));
  },
  _css() {
    if (document.getElementById('rt-css')) return;
    const st = document.createElement('style'); st.id = 'rt-css';
    st.textContent = '#rt-painel{position:absolute;left:54px;bottom:26px;z-index:1100;box-sizing:border-box;width:350px;max-width:calc(100% - 66px);max-height:calc(100% - 60px);overflow:auto;background:#fff;color:#222;border:1px solid #cfd6d2;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);padding:10px 12px;font:12px/1.4 Inter,system-ui,sans-serif}' +
      '#rt-painel h4{margin:0 26px 6px 0;font-size:13px;color:#222}#rt-x{position:absolute;right:8px;top:6px;border:0;background:none;font-size:18px;cursor:pointer;color:#555}#rt-dica,#rt-notas{color:#555}#rt-notas{margin-top:4px}' +
      '#rt-pontos{list-style:none;margin:6px 0;padding:0}#rt-pontos li{display:flex;align-items:center;gap:4px;padding:2px 0}#rt-pontos li span{flex:1;min-width:0}#rt-pontos small,#rt-seg small{color:#666}#rt-pontos button{border:1px solid #cfd6d2;background:#fff;color:#222;border-radius:4px;min-width:26px;height:24px;cursor:pointer}#rt-pontos button:disabled{opacity:.35;cursor:default}' +
      '#rt-pontos b,.rt-pt{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:22px;height:22px;border-radius:50%;background:#1f5fa8;color:#fff;font:700 11px Inter,system-ui,sans-serif}.rt-pt{border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45)}' +
      '#rt-painel .rt-bt{display:flex;flex-wrap:wrap;gap:6px}#rt-msg{color:#555;min-height:16px;margin-top:4px}#rt-msg.erro{color:#b23b00}#rt-sug button{display:block;width:100%;text-align:left;margin:0 0 4px;padding:5px 8px;border:1px solid #cfd6d2;border-radius:6px;background:#fff;color:#222;font:inherit;cursor:pointer}#rt-sug button[aria-pressed=true]{border-color:#1f5fa8;background:#eaf1f9}' +
      '#rt-total{margin:6px 0;font-size:13px}#rt-seg{margin-top:6px}#rt-seg summary{cursor:pointer;padding:3px 0}#rt-seg ol{margin:2px 0 6px;padding-left:22px}#rt-seg li button{border:0;background:none;padding:0;color:#1f5fa8;font:inherit;text-align:left;cursor:pointer}#rt-credito{margin-top:8px;color:#666;font-size:10.5px}#rt-credito a{color:#1f5fa8}';
    document.head.appendChild(st);
  },
};
window.RotasMapa = RotasMapa;

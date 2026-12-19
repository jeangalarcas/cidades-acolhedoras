/* SGA — cota do terreno, desnível e perfil altimétrico
 *
 * FONTE DAS ALTITUDES: Terrain Tiles (Mapzen, dados abertos hospedados na AWS), formato "terrarium":
 *   altitude em metros = (vermelho × 256 + verde + azul ÷ 256) − 32768.
 * No Brasil a origem é o SRTM, com cerca de 30 m entre pontos (dados cortesia do U.S. Geological Survey).
 * É um modelo global do terreno: serve para leitura geral do relevo e NÃO substitui levantamento topográfico.
 * As leituras são feitas no navegador, no zoom 12 dos blocos (compatível com a resolução da origem), com
 * interpolação bilinear entre os quatro pontos vizinhos.
 *
 *   • Cota e desnível: 1º clique = cota do ponto; 2º clique = desnível, distância horizontal e inclinação.
 *   • Perfil: cliques marcam o trajeto, duplo clique conclui; gráfico com a posição sincronizada com o mapa,
 *     estatísticas, tabela e CSV.
 */
const RelevoMapa = {
  Z: 12,
  URL: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  FONTE: 'Terrain Tiles (Mapzen, dados abertos na AWS); SRTM, cortesia do U.S. Geological Survey',
  PASSO: 30,            // metros entre leituras do perfil (resolução da origem)
  MAX_PONTOS: 800,
  _blocos: new Map(),   // 'x/y' → Promise<Uint8ClampedArray | null>
  _map: null, _grp: null, _modo: null, _pts: [], _perfil: null,

  init(map) { this._map = map; },
  _C() { return window.CadastroMapa; },
  _m() { return this._map || (window.CamadasMapa && CamadasMapa._map) || (window.SGA && SGA.maps && SGA.maps.main) || null; },

  /* ── leitura das altitudes ─────────────────────────────────────────────── */
  /** posição em pixels no mosaico do zoom Z (256 px por bloco) */
  _px(lat, lon) {
    const n = Math.pow(2, this.Z) * 256, s = Math.sin(lat * Math.PI / 180);
    return { x: (lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
  },
  _bloco(tx, ty) {
    const k = tx + '/' + ty;
    if (!this._blocos.has(k)) this._blocos.set(k, new Promise(ok => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); ok(g.getImageData(0, 0, 256, 256).data); } catch (_) { ok(null); } };
      im.onerror = () => { this._blocos.delete(k); ok(null); };
      im.src = this.URL.replace('{z}', this.Z).replace('{x}', tx).replace('{y}', ty);
    }));
    return this._blocos.get(k);
  },
  /** altitude (m) do pixel inteiro (ix, iy) do mosaico; null se o bloco não veio */
  async _alt(ix, iy) {
    const tx = Math.floor(ix / 256), ty = Math.floor(iy / 256), d = await this._bloco(tx, ty);
    if (!d) return null;
    const i = ((iy - ty * 256) * 256 + (ix - tx * 256)) * 4;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  },
  /** Cota do terreno (m) num ponto, por interpolação bilinear; null se a fonte não respondeu. */
  async cota(lat, lon) {
    const p = this._px(lat, lon), gx = p.x - 0.5, gy = p.y - 0.5, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    const [a, b, c, d] = await Promise.all([this._alt(x0, y0), this._alt(x0 + 1, y0), this._alt(x0, y0 + 1), this._alt(x0 + 1, y0 + 1)]);
    if ([a, b, c, d].some(v => v == null)) return null;
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  },
  /** Pontos do trajeto a cada PASSO metros (os vértices sempre entram), com distância acumulada e cota. */
  async perfil(latlngs) {
    if (!latlngs || latlngs.length < 2) throw new Error('Marque pelo menos dois pontos.');
    const linha = turf.lineString(latlngs.map(p => [p.lng, p.lat])), total = turf.length(linha, { units: 'meters' });
    if (!(total > 0)) throw new Error('O trajeto não tem comprimento.');
    const passo = Math.max(this.PASSO, total / this.MAX_PONTOS), ds = new Set([0, total]);
    for (let d = passo; d < total; d += passo) ds.add(d);
    let ac = 0; for (let i = 1; i < latlngs.length - 1; i++) { ac += turf.distance([latlngs[i - 1].lng, latlngs[i - 1].lat], [latlngs[i].lng, latlngs[i].lat], { units: 'meters' }); ds.add(ac); }
    const lista = [...ds].sort((a, b) => a - b).filter((d, i, arr) => i === 0 || d - arr[i - 1] > 0.5 || i === arr.length - 1);
    const pts = await Promise.all(lista.map(async d => { const c = turf.along(linha, d, { units: 'meters' }).geometry.coordinates; return { d, lat: c[1], lon: c[0], z: await this.cota(c[1], c[0]) }; }));
    if (pts.some(p => p.z == null)) throw new Error('A fonte das altitudes não respondeu para parte do trajeto. Tente de novo em instantes.');
    return { pontos: pts, passo, total };
  },
  /** Resumo do perfil. Subida e descida somam todas as variações entre leituras vizinhas. */
  estatisticas(pts) {
    let min = Infinity, max = -Infinity, sub = 0, des = 0, decMax = 0;
    pts.forEach((p, i) => { min = Math.min(min, p.z); max = Math.max(max, p.z);
      if (i) { const dz = p.z - pts[i - 1].z, dd = p.d - pts[i - 1].d; if (dz > 0) sub += dz; else des -= dz; if (dd > 0) decMax = Math.max(decMax, Math.abs(dz) / dd * 100); } });
    const total = pts[pts.length - 1].d, dz = pts[pts.length - 1].z - pts[0].z;
    return { comprimento: total, min, max, inicio: pts[0].z, fim: pts[pts.length - 1].z, desnivel: dz, subida: sub, descida: des, declMedia: total > 0 ? dz / total * 100 : 0, declMax: decMax };
  },
  desnivel(a, b) {
    const dist = turf.distance([a.lon, a.lat], [b.lon, b.lat], { units: 'meters' }), dz = b.z - a.z;
    return { distancia: dist, desnivel: dz, inclPct: dist > 0 ? dz / dist * 100 : null, inclGraus: dist > 0 ? Math.atan2(dz, dist) * 180 / Math.PI : null, rampa: Math.hypot(dist, dz) };
  },

  /* ── tela ──────────────────────────────────────────────────────────────── */
  _css() {
    if (document.getElementById('rl-css')) return;
    const st = document.createElement('style'); st.id = 'rl-css';
    st.textContent = '#rl-painel{position:absolute;left:54px;right:12px;bottom:26px;z-index:1100;background:#fff;color:#222;border:1px solid #cfd6d2;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);padding:10px 12px;font:12px/1.4 Inter,system-ui,sans-serif;max-height:62%;overflow:auto}' +
      '#rl-painel.estreito{right:auto;width:330px;max-width:calc(100% - 66px)}#rl-painel h4{margin:0 26px 6px 0;font-size:13px;color:#222}#rl-painel .rl-x{position:absolute;right:8px;top:6px;border:0;background:none;font-size:18px;cursor:pointer;color:#555}' +
      '#rl-painel .rl-n{color:#666;font-size:10.5px;margin-top:6px}#rl-painel .rl-msg{color:#555;min-height:14px}#rl-painel .rl-msg.erro{color:#b23b00}' +
      '#rl-painel table{border-collapse:collapse;width:100%}#rl-painel th{text-align:left;color:#555;font-weight:500;padding:2px 8px 2px 0;white-space:nowrap}#rl-painel td{padding:2px 0;font-variant-numeric:tabular-nums;color:#222}' +
      '#rl-painel .rl-st{display:flex;flex-wrap:wrap;gap:4px 18px;margin:6px 0}#rl-painel .rl-st span{color:#555}#rl-painel .rl-st b{color:#222;font-variant-numeric:tabular-nums}' +
      '#rl-graf{position:relative;margin-top:4px}#rl-graf svg{display:block;width:100%;height:190px}#rl-dica{position:absolute;pointer-events:none;background:#222;color:#fff;border-radius:4px;padding:3px 7px;font-size:11px;white-space:nowrap;transform:translate(-50%,-100%);display:none}' +
      '.rl-rot{background:#fff;border:1px solid #1f5fa8;border-radius:4px;padding:1px 5px;font:600 11px Inter,system-ui,sans-serif;color:#222;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.3)}' +
      '#rl-painel .rl-tab{max-height:180px;overflow:auto;margin-top:4px}#rl-painel .rl-tab th,#rl-painel .rl-tab td{padding:2px 12px 2px 0;border-bottom:1px solid #eee}';
    document.head.appendChild(st);
  },
  _grupo() { const m = this._m(); if (!this._grp) this._grp = L.layerGroup(); if (!m.hasLayer(this._grp)) this._grp.addTo(m); return this._grp; },
  _credito(liga) { const m = this._m(), a = m && m.attributionControl; if (!a) return; const t = 'Relevo: ' + this.FONTE; if (liga && !this._cred) { a.addAttribution(t); this._cred = true; } else if (!liga && this._cred) { a.removeAttribution(t); this._cred = false; } },
  _painel(titulo, estreito) {
    this._css();
    const m = this._m(); let p = document.getElementById('rl-painel'); if (p) p.remove();
    p = document.createElement('div'); p.id = 'rl-painel'; if (estreito) p.className = 'estreito';
    (document.querySelector('#p-mapa .map-wrap') || m.getContainer().parentNode).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    p.innerHTML = '<button class="rl-x" title="Fechar e limpar">×</button><h4>' + titulo + '</h4><div id="rl-corpo"></div><div class="rl-msg" id="rl-msg"></div>' +
      '<div class="rl-n">Altitudes de um modelo global do terreno (' + this._C().esc(this.FONTE) + '), com cerca de 30 m entre pontos. Não substituem levantamento topográfico.</div>';
    p.querySelector('.rl-x').onclick = () => this.fechar();
    return p;
  },
  _msg(t, erro) { const e = document.getElementById('rl-msg'); if (e) { e.textContent = t || ''; e.classList.toggle('erro', !!erro); } },
  _num(v, c) { return this._C().num(v, c); },
  _botoes(modo) { ['cota', 'perfil'].forEach(k => { const b = document.getElementById('wg-' + k); if (b) b.classList.toggle('on', modo === k); }); },
  _parar() {
    const m = this._m(); if (!m) return;
    if (this._aoClicar) { m.off('click', this._aoClicar); this._aoClicar = null; }
    if (this._aoDuplo) { m.off('dblclick', this._aoDuplo); this._aoDuplo = null; }
    if (this._aoTecla) { document.removeEventListener('keydown', this._aoTecla); this._aoTecla = null; }
    if (this._dcz) { m.doubleClickZoom.enable(); this._dcz = false; }
    m.getContainer().style.cursor = ''; const C = this._C(); if (C && C._captura === 'relevo') C._captura = null;
    this._modo = null; this._botoes(null);
  },
  fechar() { this._parar(); if (this._grp) this._grp.clearLayers(); const p = document.getElementById('rl-painel'); if (p) p.remove(); this._pts = []; this._perfil = null; this._credito(false); },
  _capturar(modo) {
    const m = this._m(), C = this._C();
    this._parar(); this._modo = modo; this._botoes(modo); this._credito(true);
    m.getContainer().style.cursor = 'crosshair'; if (C) C._captura = 'relevo';          // clique sobre lote não abre a ficha durante a captura
    this._aoTecla = e => { if (e.key === 'Escape') this.fechar(); }; document.addEventListener('keydown', this._aoTecla);
  },
  _rotulo(latlng, texto) {
    const g = this._grupo();
    L.circleMarker(latlng, { radius: 5, color: '#fff', weight: 2, fillColor: '#1f5fa8', fillOpacity: 1, interactive: false }).addTo(g);
    L.marker(latlng, { interactive: false, icon: L.divIcon({ className: '', html: '<span class="rl-rot">' + texto + '</span>', iconSize: [0, 0], iconAnchor: [-9, 9] }) }).addTo(g);
  },

  /* cota de um ponto; com o segundo ponto, desnível e inclinação */
  cotaNoMapa() {
    const m = this._m(); if (!m) return;
    if (this._modo === 'cota') return this.fechar();
    this.fechar(); this._capturar('cota'); this._pts = [];
    const p = this._painel('⛰ Cota do terreno e desnível', true);
    p.querySelector('#rl-corpo').innerHTML = '<div id="rl-res">Clique num ponto do mapa para ler a cota. Um segundo clique dá o desnível entre os dois pontos.</div>';
    this._aoClicar = async e => {
      setTimeout(() => m.closePopup(), 0);
      if (this._pts.length >= 2) { this._pts = []; this._grupo().clearLayers(); }
      this._msg('Lendo a altitude…');
      const z = await this.cota(e.latlng.lat, e.latlng.lng);
      if (this._modo !== 'cota') return;
      if (z == null) return this._msg('A fonte das altitudes não respondeu. Tente de novo em instantes.', true);
      this._msg('');
      const pt = { lat: e.latlng.lat, lon: e.latlng.lng, z }; this._pts.push(pt);
      this._rotulo(e.latlng, (this._pts.length === 1 ? 'A · ' : 'B · ') + this._num(z, 1) + ' m');
      const res = document.getElementById('rl-res'), N = (v, c) => this._num(v, c), co = q => N(q.lat, 6) + ', ' + N(q.lon, 6);
      if (this._pts.length === 1) res.innerHTML = '<table><tr><th>Ponto A</th><td><b>' + N(z, 1) + ' m</b></td></tr><tr><th>Coordenadas</th><td>' + co(pt) + '</td></tr></table><div class="rl-n">Clique em outro ponto para o desnível.</div>';
      else {
        const a = this._pts[0], r = this.desnivel(a, pt);
        L.polyline([[a.lat, a.lon], [pt.lat, pt.lon]], { color: '#1f5fa8', weight: 2, dashArray: '5 4', interactive: false }).addTo(this._grupo());
        res.innerHTML = '<table><tr><th>Ponto A</th><td>' + N(a.z, 1) + ' m</td></tr><tr><th>Ponto B</th><td>' + N(pt.z, 1) + ' m</td></tr>' +
          '<tr><th>Desnível (B − A)</th><td><b>' + (r.desnivel > 0 ? '+' : '') + N(r.desnivel, 1) + ' m</b></td></tr><tr><th>Distância horizontal</th><td>' + N(r.distancia, 1) + ' m</td></tr>' +
          '<tr><th>Distância na rampa</th><td>' + N(r.rampa, 1) + ' m</td></tr><tr><th>Inclinação</th><td>' + (r.inclPct == null ? '—' : N(r.inclPct, 1) + ' % · ' + N(r.inclGraus, 1) + '°') + '</td></tr></table>' +
          '<div class="rl-n">Clique de novo para começar outra leitura.</div>';
      }
    };
    m.on('click', this._aoClicar);
  },

  /* perfil altimétrico de um trajeto marcado por cliques */
  perfilNoMapa() {
    const m = this._m(); if (!m) return;
    if (this._modo === 'perfil') return this.fechar();
    this.fechar(); this._capturar('perfil'); this._pts = [];
    const p = this._painel('📈 Perfil altimétrico', true);
    p.querySelector('#rl-corpo').innerHTML = '<div>Clique no mapa para marcar o trajeto. Duplo clique no último ponto, ou o botão abaixo, conclui.</div>' +
      '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><button class="cdt-b cdt-pri" id="rl-ok" disabled>Concluir trajeto</button><button class="cdt-b" id="rl-desf" disabled>Desfazer ponto</button></div>';
    const linha = L.polyline([], { color: '#1f5fa8', weight: 3, interactive: false }).addTo(this._grupo());
    const atual = () => { linha.setLatLngs(this._pts); p.querySelector('#rl-ok').disabled = this._pts.length < 2; p.querySelector('#rl-desf').disabled = !this._pts.length;
      this._msg(this._pts.length ? this._pts.length + (this._pts.length === 1 ? ' ponto' : ' pontos') + (this._pts.length > 1 ? ' · ' + this._num(turf.length(turf.lineString(this._pts.map(q => [q.lng, q.lat])), { units: 'meters' }), 0) + ' m' : '') : ''); };
    this._dcz = m.doubleClickZoom.enabled(); if (this._dcz) m.doubleClickZoom.disable();
    this._aoClicar = e => { setTimeout(() => m.closePopup(), 0); const u = this._pts[this._pts.length - 1]; if (u && m.latLngToContainerPoint(u).distanceTo(e.containerPoint) < 3) return; this._pts.push(e.latlng); atual(); };
    this._aoDuplo = () => { if (this._pts.length >= 2) this._concluirPerfil(); };
    m.on('click', this._aoClicar); m.on('dblclick', this._aoDuplo);
    p.querySelector('#rl-ok').onclick = () => this._concluirPerfil();
    p.querySelector('#rl-desf').onclick = () => { this._pts.pop(); atual(); };
  },
  async _concluirPerfil() {
    const pts = this._pts.slice(); this._parar(); this._credito(true);
    this._msg('Lendo as altitudes ao longo do trajeto…');
    let r; try { r = await this.perfil(pts); } catch (e) { return this._msg(e.message, true); }
    this._perfil = r; this._mostrarPerfil(r, pts);
  },
  _mostrarPerfil(r, vertices) {
    const C = this._C(), N = (v, c) => this._num(v, c), P = r.pontos, e = this.estatisticas(P), g = this._grupo();
    g.clearLayers(); L.polyline(vertices, { color: '#1f5fa8', weight: 3, interactive: false }).addTo(g);
    this._rotulo(vertices[0], 'Início · ' + N(e.inicio, 0) + ' m'); this._rotulo(vertices[vertices.length - 1], 'Fim · ' + N(e.fim, 0) + ' m');
    const cursor = L.circleMarker(vertices[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#d9480f', fillOpacity: 1, interactive: false, opacity: 0 }).addTo(g);
    const p = this._painel('📈 Perfil altimétrico', false);
    // gráfico: uma série, um eixo; área clara + linha de 2 px; grade discreta; rótulos em tinta de texto
    const W = 1000, H = 190, mE = 52, mD = 14, mT = 10, mB = 24, iw = W - mE - mD, ih = H - mT - mB;
    const folga = Math.max(2, (e.max - e.min) * 0.08), y0 = Math.floor((e.min - folga)), y1 = Math.ceil(e.max + folga);
    const X = d => mE + d / e.comprimento * iw, Y = z => mT + (1 - (z - y0) / (y1 - y0)) * ih;
    const passoY = (() => { const alvo = (y1 - y0) / 5, pot = Math.pow(10, Math.floor(Math.log10(alvo))); return [1, 2, 2.5, 5, 10].map(k => k * pot).find(v => v >= alvo) || alvo; })();
    const ty = []; for (let v = Math.ceil(y0 / passoY) * passoY; v <= y1; v += passoY) ty.push(v);
    const passoX = (() => { const alvo = e.comprimento / 6, pot = Math.pow(10, Math.floor(Math.log10(alvo))); return [1, 2, 5, 10].map(k => k * pot).find(v => v >= alvo) || alvo; })();
    const tx = []; for (let v = 0; v <= e.comprimento + 1e-6; v += passoX) tx.push(v);
    const caminho = P.map((q, i) => (i ? 'L' : 'M') + X(q.d).toFixed(1) + ' ' + Y(q.z).toFixed(1)).join(' ');
    const dist = v => e.comprimento >= 3000 ? N(v / 1000, 1) + ' km' : N(v, 0) + ' m';
    const svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Perfil altimétrico: altitude em metros ao longo do trajeto de ' + dist(e.comprimento) + '">' +
      ty.map(v => '<line x1="' + mE + '" x2="' + (W - mD) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="#e6e9e7" stroke-width="1" vector-effect="non-scaling-stroke"/>').join('') +
      '<path d="' + caminho + ' L' + X(e.comprimento).toFixed(1) + ' ' + (mT + ih) + ' L' + mE + ' ' + (mT + ih) + ' Z" fill="#1f5fa8" fill-opacity="0.12"/>' +
      '<path d="' + caminho + '" fill="none" stroke="#1f5fa8" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      '<line x1="' + mE + '" x2="' + (W - mD) + '" y1="' + (mT + ih) + '" y2="' + (mT + ih) + '" stroke="#9aa39e" stroke-width="1" vector-effect="non-scaling-stroke"/>' +
      '<line id="rl-fio" x1="0" x2="0" y1="' + mT + '" y2="' + (mT + ih) + '" stroke="#222" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" visibility="hidden"/></svg>';
    // os rótulos dos eixos ficam em HTML por cima do SVG, para não esticarem com a largura do painel
    const rot = ty.map(v => '<span style="position:absolute;left:0;width:' + (mE / W * 100 - 0.8) + '%;text-align:right;top:' + (Y(v) / H * 100) + '%;transform:translateY(-50%);color:#555;font-size:10.5px">' + N(v, 0) + ' m</span>').join('') +
      tx.map(v => '<span style="position:absolute;left:' + (X(v) / W * 100) + '%;bottom:2px;transform:translateX(-50%);color:#555;font-size:10.5px;white-space:nowrap">' + dist(v) + '</span>').join('');
    const salto = Math.max(1, Math.ceil(P.length / 60));
    p.querySelector('#rl-corpo').innerHTML =
      '<div class="rl-st"><span>Comprimento <b>' + dist(e.comprimento) + '</b></span><span>Cota mínima <b>' + N(e.min, 0) + ' m</b></span><span>Cota máxima <b>' + N(e.max, 0) + ' m</b></span>' +
        '<span>Desnível início–fim <b>' + (e.desnivel > 0 ? '+' : '') + N(e.desnivel, 0) + ' m</b></span><span>Subida acumulada <b>' + N(e.subida, 0) + ' m</b></span><span>Descida acumulada <b>' + N(e.descida, 0) + ' m</b></span>' +
        '<span>Declividade média <b>' + N(e.declMedia, 1) + ' %</b></span><span>Declividade máxima <b>' + N(e.declMax, 1) + ' %</b></span></div>' +
      '<div id="rl-graf">' + svg + rot + '<div id="rl-dica"></div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center"><button class="cdt-b" id="rl-csv">⬇ CSV</button><button class="cdt-b" id="rl-novo">Novo trajeto</button>' +
        '<span class="rl-n" style="margin:0 0 0 6px">Leitura aproximada (modelo global, cerca de 30 m entre pontos): não substitui levantamento topográfico.</span></div>' +
      '<details><summary style="cursor:pointer;margin-top:6px">Tabela (' + P.length + ' leituras a cada ' + N(r.passo, 0) + ' m' + (salto > 1 ? '; mostrando 1 a cada ' + salto : '') + ')</summary><div class="rl-tab"><table><thead><tr><th>Distância (m)</th><th>Cota (m)</th><th>Latitude</th><th>Longitude</th></tr></thead><tbody>' +
        P.filter((q, i) => i % salto === 0 || i === P.length - 1).map(q => '<tr><td>' + N(q.d, 0) + '</td><td>' + N(q.z, 1) + '</td><td>' + N(q.lat, 6) + '</td><td>' + N(q.lon, 6) + '</td></tr>').join('') + '</tbody></table></div></details>';
    this._msg('');
    // posição sincronizada: o ponto sob o cursor do gráfico aparece no mapa
    const graf = p.querySelector('#rl-graf'), fio = p.querySelector('#rl-fio'), dica = p.querySelector('#rl-dica');
    const mover = ev => {
      const b = graf.getBoundingClientRect(), fx = (ev.clientX - b.left) / b.width * W, d = Math.min(e.comprimento, Math.max(0, (fx - mE) / iw * e.comprimento));
      let i = 0, melhor = Infinity; P.forEach((q, k) => { const df = Math.abs(q.d - d); if (df < melhor) { melhor = df; i = k; } });
      const q = P[i], ant = P[Math.max(0, i - 1)], decl = i && q.d > ant.d ? (q.z - ant.z) / (q.d - ant.d) * 100 : 0;
      fio.setAttribute('x1', X(q.d)); fio.setAttribute('x2', X(q.d)); fio.setAttribute('visibility', 'visible');
      dica.style.display = 'block'; dica.style.left = Math.min(92, Math.max(8, X(q.d) / W * 100)) + '%'; dica.style.top = (Y(q.z) / H * 100) + '%';
      dica.textContent = dist(q.d) + ' · ' + N(q.z, 1) + ' m · ' + (decl > 0 ? '+' : '') + N(decl, 1) + ' %';
      cursor.setLatLng([q.lat, q.lon]); cursor.setStyle({ opacity: 1, fillOpacity: 1 }); this._sob = i;
    };
    graf.addEventListener('pointermove', mover); graf.addEventListener('pointerdown', mover);
    graf.addEventListener('pointerleave', () => { fio.setAttribute('visibility', 'hidden'); dica.style.display = 'none'; cursor.setStyle({ opacity: 0, fillOpacity: 0 }); this._sob = null; });
    p.querySelector('#rl-novo').onclick = () => this.perfilNoMapa();
    p.querySelector('#rl-csv').onclick = () => {
      const f = (v, c) => v.toFixed(c).replace('.', ',');
      const txt = '\ufeff' + ['distancia_m;cota_m;latitude;longitude'].concat(P.map(q => [f(q.d, 1), f(q.z, 1), f(q.lat, 7), f(q.lon, 7)].join(';'))).join('\r\n') +
        '\r\n# Fonte das altitudes: ' + this.FONTE + '. Modelo global com cerca de 30 m entre pontos; nao substitui levantamento topografico.\r\n';
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = 'perfil-altimetrico.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'perfil altimétrico (CSV)');
    };
  },
};
window.RelevoMapa = RelevoMapa;

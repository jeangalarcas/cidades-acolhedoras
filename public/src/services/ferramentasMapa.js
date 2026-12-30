/**
 * SGA — Ferramentas do mapa (public/src/services/ferramentasMapa.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Funções pedidas nas provas de conceito de SIGWEB, sobre o mapa Leaflet do SGA:
 *   • escala gráfica e tela cheia
 *   • voltar e avançar a vista (histórico de zoom e posição)
 *   • coordenadas do cursor em graus decimais e em UTM (SIRGAS 2000), com cópia
 *     (botão direito no mapa copia a coordenada do ponto)
 *   • minha localização (geolocalização do navegador)
 *   • imprimir o mapa
 *   • busca geral: municípios, bairros (IBGE) e abrigos, com destaque no mapa
 *   • importar camada GeoJSON ou Shapefile (.zip) para ver no mapa, com
 *     reprojeção pelo sistema de referência do arquivo (só nesta sessão)
 *   • ligar e desligar um grupo inteiro de camadas (clique no rótulo da linha)
 * Tudo roda no navegador; nada é gravado no banco.
 */

/* ── UTM a partir de latitude/longitude ─────────────────────────────────────
 * Elipsoide GRS80 (SIRGAS 2000). Série de Krüger usual (precisão sub-métrica
 * dentro do fuso). Hemisfério sul: norte com falso norte de 10.000.000 m. */
const UTMConv = {
  paraUTM(lat, lon) {
    const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996;
    const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const zona = Math.floor((lon + 180) / 6) + 1;
    const lon0 = ((zona - 1) * 6 - 180 + 3) * Math.PI / 180;
    const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180;
    const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
    const N = a / Math.sqrt(1 - e2 * s * s);
    const T = t * t, C = ep2 * c * c, A = c * (lam - lon0);
    const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi
      - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
      + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
      - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
    const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
    let No = k0 * (M + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    if (lat < 0) No += 10000000;
    return { zona, hemisferio: lat < 0 ? 'S' : 'N', E, N: No };
  },
  texto(lat, lng) {
    const u = this.paraUTM(lat, lng);
    const f = v => Math.round(v).toLocaleString('pt-BR');
    return 'UTM ' + u.zona + u.hemisferio + ' · E ' + f(u.E) + ' · N ' + f(u.N);
  },
};
window.UTMConv = UTMConv;

const FerramentasMapa = {
  _map: null,
  _hist: [], _pos: -1, _navegando: false,
  _importadas: [],

  iniciar(m) {
    if (!m || this._map === m) return;
    this._map = m;
    this._css();
    L.control.scale({ imperial: false, position: 'bottomleft', maxWidth: 160 }).addTo(m);
    this._controleVista(m);
    this._controleCoordenadas(m);
    this._controleBusca(m);
    m.on('contextmenu', e => this.copiarCoordenada(e.latlng));
    document.addEventListener('fullscreenchange', () => setTimeout(() => m.invalidateSize(), 150));
    this._gruposClicaveis();
    this._barrasRecolhiveis();
  },

  _css() {
    if (document.getElementById('fm-css')) return;
    const st = document.createElement('style');
    st.id = 'fm-css';
    st.textContent = `
      .fm-ctl{background:#fff;color:#222;border-radius:4px;box-shadow:0 1px 4px rgba(0,0,0,.3);font:12px/1.4 var(--font,system-ui)}
      .fm-ctl button{border:0;background:#fff;cursor:pointer;width:30px;height:30px;font-size:15px;display:block;border-bottom:1px solid #ddd}
      .fm-ctl button:last-child{border-bottom:0}
      .fm-ctl button:disabled{opacity:.35;cursor:default}
      .fm-coord{padding:4px 8px;color:#222;cursor:pointer;white-space:nowrap}
      .fm-busca{width:270px}
      .leaflet-container .fm-busca input{width:100%;box-sizing:border-box;border:0!important;padding:7px 9px;font-size:12px;border-radius:4px;outline:none;background:#fff!important;color:#222!important}
      .leaflet-container .fm-busca input::placeholder{color:#777}
      .fm-res{max-height:320px;overflow:auto;border-top:1px solid #eee}
      .fm-res .fm-cat.fm-aviso{text-transform:none;font-weight:400;font-size:11.5px;color:#8a4b00}
      .fm-res .fm-cat{font-size:10px;font-weight:700;color:#777;padding:5px 9px 2px;text-transform:uppercase}
      .fm-res .fm-it{padding:5px 9px;cursor:pointer;color:#222}
      .fm-res .fm-it:hover{background:#eef5f0}
      .fm-res .fm-it small{color:#888}
      .fm-imp{padding:6px 8px;max-width:260px}
      .fm-imp .fm-l{display:flex;gap:6px;align-items:center;justify-content:space-between;font-size:11px}
      .fm-toast{position:absolute;left:50%;bottom:64px;transform:translateX(-50%);background:#1B3A2D;color:#fff;
        padding:6px 12px;border-radius:6px;font-size:12px;z-index:1000;pointer-events:none}
      .map-toolbar .fm-grupo{cursor:pointer;text-decoration:underline dotted}
      .map-toolbar .bm-seta{font-size:11px;font-weight:600;line-height:1;min-width:26px;min-height:24px;padding:3px 7px;border:1px solid transparent;border-radius:6px;background:none;color:var(--text-2);cursor:pointer}
      .map-toolbar .bm-seta:hover{border-color:var(--border);background:var(--bg-2)}
      .map-toolbar.bm-recolhida{padding-top:3px;padding-bottom:3px}
      .map-toolbar.bm-recolhida .bm-seta{border-color:var(--border)}
      .map-toolbar.bm-recolhida > *:not(span):not(.bm-seta):not(.on):not(.on-red):not(.on-blue):not(.on-amber){display:none!important}
      @media print{
        body.fm-imprimindo *{visibility:hidden}
        body.fm-imprimindo #p-mapa, body.fm-imprimindo #p-mapa *{visibility:visible}
        body.fm-imprimindo #p-mapa{position:absolute;inset:0;display:flex!important}
        body.fm-imprimindo #p-mapa .map-toolbar, body.fm-imprimindo #p-mapa .page-actions,
        body.fm-imprimindo .leaflet-control-zoom, body.fm-imprimindo .fm-ctl, body.fm-imprimindo .fm-toast{display:none!important}
      }
      /* a moldura do mapa toma o tamanho da folha (A4 deitada, margem de 10 mm) ainda na tela, para o mapa carregar tudo o que vai sair no papel */
      body.fm-imprimindo #leaflet-map{flex:0 0 auto!important;width:277mm!important;height:186mm!important}`;
    document.head.appendChild(st);
  },

  /* Pequeno aviso sobre o mapa */
  _aviso(txt) {
    this._map.getContainer().querySelectorAll('.fm-toast').forEach(t => t.remove());
    const el = document.createElement('div');
    el.className = 'fm-toast'; el.textContent = txt;
    this._map.getContainer().appendChild(el);
    setTimeout(() => el.remove(), 2600);
  },

  /* ── voltar/avançar, tela cheia, minha localização, imprimir ─────────── */
  _controleVista(m) {
    const self = this;
    const Ctl = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const d = L.DomUtil.create('div', 'fm-ctl leaflet-bar');
        d.innerHTML =
          '<button id="fm-voltar" title="Voltar à vista anterior">◀</button>' +
          '<button id="fm-avancar" title="Avançar para a próxima vista">▶</button>' +
          '<button id="fm-tela" title="Tela cheia">⛶</button>' +
          '<button id="fm-local" title="Minha localização">◎</button>' +
          '<button id="fm-print" title="Imprimir o mapa">🖨</button>';
        L.DomEvent.disableClickPropagation(d);
        d.querySelector('#fm-voltar').onclick = () => self.voltar();
        d.querySelector('#fm-avancar').onclick = () => self.avancar();
        d.querySelector('#fm-tela').onclick = () => self.telaCheia();
        d.querySelector('#fm-local').onclick = () => self.minhaLocalizacao();
        d.querySelector('#fm-print').onclick = () => self.imprimir();
        return d;
      },
    });
    new Ctl().addTo(m);
    m.on('moveend', () => this._guardarVista());
    this._guardarVista();
  },

  _guardarVista() {
    if (this._navegando) { this._navegando = false; this._botoesVista(); return; }
    const v = { c: this._map.getCenter(), z: this._map.getZoom() };
    const at = this._hist[this._pos];
    if (at && at.z === v.z && at.c.distanceTo(v.c) < 1) return;
    this._hist = this._hist.slice(0, this._pos + 1);
    this._hist.push(v);
    if (this._hist.length > 50) this._hist.shift();
    this._pos = this._hist.length - 1;
    this._botoesVista();
  },
  _irPara(i) {
    if (i < 0 || i >= this._hist.length) return;
    this._pos = i; this._navegando = true;
    this._map.setView(this._hist[i].c, this._hist[i].z);
    this._botoesVista();
  },
  voltar() { this._irPara(this._pos - 1); },
  avancar() { this._irPara(this._pos + 1); },
  _botoesVista() {
    const v = document.getElementById('fm-voltar'), a = document.getElementById('fm-avancar');
    if (v) v.disabled = this._pos <= 0;
    if (a) a.disabled = this._pos >= this._hist.length - 1;
  },

  telaCheia() {
    const el = this._map.getContainer().closest('.map-wrap') || this._map.getContainer();
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => this._aviso('Tela cheia não permitida neste navegador'));
  },

  minhaLocalizacao() {
    const m = this._map;
    if (!navigator.geolocation) return this._aviso('Este navegador não informa a localização');
    this._aviso('Buscando sua localização…');
    m.once('locationfound', e => {
      if (this._local) m.removeLayer(this._local);
      this._local = L.featureGroup([
        L.circle(e.latlng, { radius: e.accuracy, color: '#2B6CB0', weight: 1, fillOpacity: 0.12 }),
        L.circleMarker(e.latlng, { radius: 6, color: '#fff', weight: 2, fillColor: '#2B6CB0', fillOpacity: 1 }),
      ]).bindPopup('Você está aqui<br>' + e.latlng.lat.toFixed(6) + ', ' + e.latlng.lng.toFixed(6) +
        '<br>' + UTMConv.texto(e.latlng.lat, e.latlng.lng) + '<br>Precisão: ±' + Math.round(e.accuracy) + ' m').addTo(m);
    });
    m.once('locationerror', () => this._aviso('Localização não autorizada ou indisponível'));
    m.locate({ setView: true, maxZoom: 16, enableHighAccuracy: true, timeout: 15000 });
  },

  /* ── impressão: título, subtítulo e brasão/logotipo no cabeçalho ───────── */
  _impChave() { return 'sga_impressao_' + ((SGA.config && SGA.config.codIBGE) || 'geral'); },
  imprimir() {
    const mun = (SGA.config && SGA.config.municipioAtivo) ? SGA.config.municipioAtivo.nome : 'Rio Grande do Sul';
    let salvo = {}; try { salvo = JSON.parse(localStorage.getItem(this._impChave()) || '{}'); } catch (e) {}
    const E = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let d = document.getElementById('fm-imp-dlg'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'fm-imp-dlg';
    d.style.cssText = 'position:fixed;inset:0;z-index:6000;background:rgba(20,28,24,.55);display:flex;align-items:center;justify-content:center;padding:14px';
    const C = 'style="display:block;width:100%;box-sizing:border-box;margin-top:3px;padding:6px 8px;border:1px solid #bbb;border-radius:4px;background:#fff;color:#222;font:13px system-ui,Arial"';
    d.innerHTML = '<div style="background:#fff;color:#222;border-radius:8px;padding:16px 18px;width:min(470px,100%);font:13px/1.4 system-ui,Arial,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.4)">' +
      '<b style="font-size:15px">Imprimir o mapa</b><div style="color:#555;margin:2px 0 10px">O cabeçalho sai acima do mapa, na impressão ou no PDF.</div>' +
      '<label style="display:block;margin-bottom:8px">Título <input id="fm-imp-tit" type="text" maxlength="120" value="' + E(salvo.titulo || ('Mapa de ' + mun)) + '" ' + C + '></label>' +
      '<label style="display:block;margin-bottom:8px">Subtítulo <input id="fm-imp-sub" type="text" maxlength="160" value="' + E(salvo.subtitulo || '') + '" placeholder="ex.: Cadastro imobiliário — lotes e quadras" ' + C + '></label>' +
      '<label style="display:block;margin-bottom:6px">Brasão ou logotipo (imagem PNG, JPG ou SVG, até 400 kB) <input id="fm-imp-logo" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" ' + C + '></label>' +
      '<div id="fm-imp-prev" style="min-height:8px;margin-bottom:6px"></div>' +
      '<label style="display:flex;gap:6px;align-items:center;margin-bottom:12px"><input id="fm-imp-lembrar" type="checkbox" checked> lembrar neste navegador para as próximas impressões</label>' +
      '<div id="fm-imp-msg" style="color:#b23b00;min-height:16px"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button id="fm-imp-nao" style="padding:7px 12px;border:1px solid #bbb;background:#f4f4f4;color:#222;border-radius:5px;cursor:pointer">Cancelar</button>' +
      '<button id="fm-imp-ok" style="padding:7px 14px;border:0;background:#1b7a3d;color:#fff;font-weight:700;border-radius:5px;cursor:pointer">🖨 Imprimir</button></div></div>';
    document.body.appendChild(d);
    let logo = salvo.logo || '';
    const prev = () => { d.querySelector('#fm-imp-prev').innerHTML = logo ? '<img src="' + E(logo) + '" alt="" style="max-height:54px;max-width:160px;vertical-align:middle"> <button id="fm-imp-tirar" style="margin-left:8px;border:1px solid #bbb;background:#f4f4f4;color:#222;border-radius:4px;cursor:pointer;padding:2px 8px">Tirar a imagem</button>' : '';
      const b = d.querySelector('#fm-imp-tirar'); if (b) b.onclick = () => { logo = ''; d.querySelector('#fm-imp-logo').value = ''; prev(); }; };
    prev();
    d.querySelector('#fm-imp-logo').onchange = e => {
      const f = e.target.files && e.target.files[0], msg = d.querySelector('#fm-imp-msg'); msg.textContent = '';
      if (!f) return;
      if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(f.type)) { msg.textContent = 'Use uma imagem PNG, JPG, SVG ou WebP.'; e.target.value = ''; return; }
      if (f.size > 400 * 1024) { msg.textContent = 'A imagem tem ' + Math.round(f.size / 1024) + ' kB; o limite é 400 kB.'; e.target.value = ''; return; }
      const r = new FileReader(); r.onload = () => { logo = String(r.result); prev(); }; r.readAsDataURL(f);
    };
    d.querySelector('#fm-imp-nao').onclick = () => d.remove();
    d.querySelector('#fm-imp-ok').onclick = () => {
      const o = { titulo: d.querySelector('#fm-imp-tit').value.trim() || ('Mapa de ' + mun), subtitulo: d.querySelector('#fm-imp-sub').value.trim(), logo };
      try { if (d.querySelector('#fm-imp-lembrar').checked) localStorage.setItem(this._impChave(), JSON.stringify(o)); else localStorage.removeItem(this._impChave()); } catch (e) {}
      d.remove(); this._imprimirCom(o);
    };
    d.querySelector('#fm-imp-tit').focus();
  },
  _imprimirCom(o) {
    const m = this._map, pag = document.getElementById('p-mapa'), wrap = pag && pag.querySelector('.map-wrap');
    const E = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    if (!document.getElementById('fm-imp-css')) { const st = document.createElement('style'); st.id = 'fm-imp-css';
      // o cabeçalho vai dentro da moldura do mapa, numa faixa branca no topo: onde o mapa sair na folha, o cabeçalho sai junto
      st.textContent = '#fm-imp-cab{display:none}@media print{body.fm-imprimindo #p-mapa .page-header{display:none!important}' +
        'body.fm-imprimindo #fm-imp-cab{display:flex!important;position:absolute;left:0;right:0;top:0;z-index:2000;box-sizing:border-box;align-items:center;gap:12px;padding:2mm 3mm;border-bottom:1.5px solid #222;color:#000;background:#fff}' +
        'body.fm-imprimindo #fm-imp-cab img{height:18mm;width:auto;max-width:40mm;flex:0 0 auto}body.fm-imprimindo #fm-imp-cab h1{margin:0;font:700 16pt Arial,sans-serif;color:#000}' +
        'body.fm-imprimindo #fm-imp-cab p{margin:2px 0 0;font:11pt Arial,sans-serif;color:#222}body.fm-imprimindo #fm-imp-cab small{font:8.5pt Arial,sans-serif;color:#333;text-align:right;white-space:nowrap}}';
      document.head.appendChild(st); }
    const antigo = document.getElementById('fm-imp-cab'); if (antigo) antigo.remove();
    const cab = document.createElement('div'); cab.id = 'fm-imp-cab';
    cab.innerHTML = (o.logo ? '<img src="' + E(o.logo) + '" alt="">' : '') + '<div style="flex:1"><h1>' + E(o.titulo) + '</h1>' + (o.subtitulo ? '<p>' + E(o.subtitulo) + '</p>' : '') + '</div>' +
      '<small>' + E(new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + '<br>SGA · SIRGAS 2000</small>';
    m.getContainer().appendChild(cab);
    let pagina = document.getElementById('fm-imp-pag');
    if (!pagina) { pagina = document.createElement('style'); pagina.id = 'fm-imp-pag'; pagina.textContent = '@page{size:A4 landscape;margin:10mm}'; document.head.appendChild(pagina); }
    document.body.classList.add('fm-imprimindo');
    m.invalidateSize({ animate: false });
    this._aviso('Preparando a impressão…');
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'impressão do mapa: ' + o.titulo.slice(0, 80));
    // espera o fundo do mapa e as camadas terminarem de carregar no tamanho da folha (no máximo 8 s)
    const self = this, t0 = Date.now();
    const carregando = () => { let c = false; m.eachLayer(l => { if (l instanceof L.TileLayer && l.isLoading && l.isLoading()) c = true; }); return c; };
    const tentar = () => {
      const dt = Date.now() - t0;
      if ((dt < 1500 || carregando()) && dt < 8000) { setTimeout(tentar, 250); return; }
      let feito = false;
      const fim = () => { if (feito) return; feito = true; window.removeEventListener('afterprint', fim); self._fimImpressao(cab); };
      window.addEventListener('afterprint', fim);
      const antes = Date.now();
      window.print();
      // onde a janela de impressão segura a página (computador), ao voltar já terminou; no celular ela volta na hora e o aviso "afterprint" encerra
      if (Date.now() - antes > 500) fim(); else setTimeout(fim, 60000);
    };
    setTimeout(tentar, 400);
  },
  _fimImpressao(cab) {
    document.body.classList.remove('fm-imprimindo');
    if (cab) cab.remove();
    const pagina = document.getElementById('fm-imp-pag'); if (pagina) pagina.remove();
    this._map.invalidateSize({ animate: false });
  },

  /* ── coordenadas do cursor ──────────────────────────────────────────── */
  _controleCoordenadas(m) {
    const self = this;
    const Ctl = L.Control.extend({
      options: { position: 'bottomright' },   // o canto esquerdo é da legenda de risco
      onAdd() {
        const d = L.DomUtil.create('div', 'fm-ctl fm-coord');
        d.title = 'Clique para copiar · botão direito no mapa copia o ponto clicado · escala numérica aproximada (tela de 96 dpi)';
        d.innerHTML = '<span id="fm-escala"></span> · <span id="fm-xy">Passe o mouse no mapa</span>';
        L.DomEvent.disableClickPropagation(d);
        d.onclick = () => { if (self._ult) self.copiarCoordenada(self._ult); };
        self._elCoord = d.querySelector('#fm-xy');
        self._elEscala = d.querySelector('#fm-escala');
        return d;
      },
    });
    new Ctl().addTo(m);
    m.on('mousemove', e => {
      this._ult = e.latlng;
      if (this._elCoord) this._elCoord.textContent = this._textoCoord(e.latlng);
    });
    m.on('zoomend moveend', () => this._atualizarEscala());
    this._atualizarEscala();
  },

  // Escala numérica 1:n no centro do mapa (Web Mercator; tela suposta de 96 dpi)
  escalaNumerica() {
    const m = this._map, lat = m.getCenter().lat;
    const mPorPx = 40075016.686 * Math.cos(lat * Math.PI / 180) / Math.pow(2, m.getZoom() + 8);
    return mPorPx * 96 / 0.0254;
  },
  _atualizarEscala() {
    if (!this._elEscala) return;
    const n = this.escalaNumerica();
    const arred = n >= 1000 ? Math.round(n / 100) * 100 : Math.round(n);
    this._elEscala.textContent = 'Escala ≈ 1:' + arred.toLocaleString('pt-BR');
  },
  _textoCoord(ll) {
    return ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6) + '  ·  ' + UTMConv.texto(ll.lat, ll.lng) + ' (SIRGAS 2000)';
  },
  copiarCoordenada(ll) {
    const u = UTMConv.paraUTM(ll.lat, ll.lng);
    const txt = ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6) + '\tUTM ' + u.zona + u.hemisferio +
      ' E ' + u.E.toFixed(2) + ' N ' + u.N.toFixed(2) + ' (SIRGAS 2000)';
    const ok = () => this._aviso('Coordenada copiada: ' + ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, () => this._aviso(txt));
    else this._aviso(txt);
  },

  /* ── busca geral ────────────────────────────────────────────────────── */
  _norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); },

  _controleBusca(m) {
    const self = this;
    const Ctl = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const d = L.DomUtil.create('div', 'fm-ctl fm-busca');
        d.innerHTML = '<input id="fm-busca" type="search" placeholder="Buscar lote, rua, bairro, município…" autocomplete="off">' +
                      '<div class="fm-res" id="fm-res" style="display:none"></div>';
        L.DomEvent.disableClickPropagation(d);
        L.DomEvent.disableScrollPropagation(d);
        let tmr = null;
        d.querySelector('input').addEventListener('input', ev => {
          clearTimeout(tmr);
          tmr = setTimeout(() => self.buscar(ev.target.value), 250);
        });
        return d;
      },
    });
    new Ctl().addTo(m);
  },

  async _indice() {
    if (this._idx) return this._idx;
    const idx = [];
    try {
      const muns = await MapUtils._carregarTodosMunicipios();
      muns.forEach(mu => idx.push({ cat: 'Municípios', nome: mu.nome, sub: mu.bacia_hidrografica || '', lat: mu.lat, lng: mu.lng, z: 12 }));
    } catch (e) {}
    try {
      const gj = await GeoOficial.dados('bairros');
      gj.features.forEach(f => idx.push({ cat: 'Bairros (IBGE)', nome: f.properties.NM_BAIRRO, sub: f.properties.NM_MUN, feicao: f }));
    } catch (e) {}
    try {
      const ab = await MapUtils._baseAbrigos();
      ab.forEach(f => { const p = f.properties || {}, c = f.geometry.coordinates;
        if (p.nome) idx.push({ cat: 'Abrigos (OSM)', nome: p.nome, sub: '', lat: c[1], lng: c[0], z: 17 }); });
    } catch (e) {}
    idx.forEach(i => { i.k = this._norm(i.nome + ' ' + i.sub); });
    this._idx = idx;
    return idx;
  },

  /** o cadastro e as camadas do município aberto (F070: Planalto nº 7 a 9), pela API; vazio sem login, sem município ou sem permissão de pesquisa */
  async _noCadastro(q) {
    const i = window.SGA && SGA.config && SGA.config.codIBGE, C = window.CadastroMapa; if (!C || !C._logado() || !/^\d{7}$/.test(String(i || ''))) return {};
    try {
      const r = await fetch(C._API + '/api/busca/' + i, { method: 'POST', headers: Auth.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ q }) }), j = await r.json();
      return r.ok ? { grupos: j.grupos || [] } : { aviso: r.status === 403 || r.status === 400 ? j.erro : 'A busca no cadastro falhou agora.' };
    } catch (e) { return { aviso: 'A busca no cadastro falhou agora.' }; }
  },
  async buscar(q) {
    const box = document.getElementById('fm-res');
    if (!box) return;
    const t = this._norm(q).trim(), vez = this._vezBusca = (this._vezBusca || 0) + 1;
    if (t.length < 2) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = 'block';
    box.innerHTML = '<div class="fm-cat">Buscando…</div>';
    const [idx, cad] = await Promise.all([this._indice(), this._noCadastro(q)]);
    if (vez !== this._vezBusca) return;          // a pessoa continuou a digitar
    const partes = t.split(/\s+/), porCat = {}, esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    (cad.grupos || []).forEach(g => { porCat[g.cat] = g.itens; });
    idx.filter(i => partes.every(p => i.k.includes(p))).forEach(i => { (porCat[i.cat] = porCat[i.cat] || []).length < 8 && porCat[i.cat].push(i); });
    const aviso = cad.aviso ? '<div class="fm-cat fm-aviso">' + esc(cad.aviso) + '</div>' : '', cats = Object.keys(porCat);
    if (!cats.length) { box.innerHTML = aviso + '<div class="fm-cat">Nada encontrado</div>'; return; }
    this._ultResultados = [];
    box.innerHTML = aviso + cats.map(c => '<div class="fm-cat">' + esc(c) + ' (' + porCat[c].length + ')</div>' + porCat[c].map(i => {
      const n = this._ultResultados.push(Object.assign({ cat: c }, i)) - 1;
      return '<div class="fm-it" data-i="' + n + '">' + esc(i.nome) + (i.sub ? ' <small>· ' + esc(i.sub) + '</small>' : '') + '</div>';
    }).join('')).join('');
    box.querySelectorAll('.fm-it').forEach(el => el.onclick = () => this._abrir(this._ultResultados[+el.dataset.i]));
  },

  _abrir(i) {
    const m = this._map;
    const box = document.getElementById('fm-res');
    if (box) box.style.display = 'none';
    if (this._destaque) { m.removeLayer(this._destaque); this._destaque = null; }
    const esc = s => this._esc ? this._esc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    if (i.geom) {          // do cadastro ou de uma camada do município: a geometria em destaque e a ficha, quando há
      const E = { color: '#E8A23A', weight: 5, fillOpacity: 0.15, interactive: false };
      this._destaque = L.geoJSON(i.geom, { style: E, pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ radius: 12 }, E)) }).addTo(m);
      m.fitBounds(this._destaque.getBounds(), { maxZoom: 19, padding: [60, 60], animate: false });
      const a = i.abre, C = CadastroMapa;
      if (a.t === 'lote') { C.toggle('lotes', true); C.abrirLote(a.id); }
      else if (a.t === 'edificacao' && window.EdificacoesCadastro) EdificacoesCadastro.abrir(a.id);
      else if (a.t === 'entidade' && window.TerritoriosCadastro && TerritoriosCadastro._def(a.k)) TerritoriosCadastro.abrirEntidade(a.k, a.id);
      else {
        if (a.t === 'quadra') C.toggle('quadras', true); else if (a.t === 'logradouro') C.toggle('logradouros', true);
        L.popup().setLatLng(this._destaque.getBounds().getCenter()).setContent('<b>' + esc(i.nome) + '</b>' + (i.sub ? '<br>' + esc(i.sub) : '') + '<br><span style="opacity:.65">' + esc(i.cat) + '</span>').openOn(m);
        if (a.t === 'camada' && window.CamadasMunicipio) CamadasMunicipio.mostrarFeicao(a.k, a.id);
      }
    } else if (i.feicao) {
      const p = i.feicao.properties;
      this._destaque = L.geoJSON(i.feicao, { style: { color: '#E8A23A', weight: 3, fillOpacity: 0.15 } }).addTo(m);
      m.fitBounds(this._destaque.getBounds(), { maxZoom: 15 });
      this._destaque.bindPopup('<b>' + esc(p.NM_BAIRRO) + '</b> · ' + esc(p.NM_MUN) +
        (typeof _fmtIBGE === 'function' ? '<br>População: ' + _fmtIBGE(p.pessoas, 'sem dado (IBGE)') : '') +
        '<br><span style="opacity:.65">IBGE · Censo 2022</span>').openPopup();
    } else {
      m.setView([i.lat, i.lng], i.z);
      this._destaque = L.circleMarker([i.lat, i.lng], { radius: 10, color: '#E8A23A', weight: 3, fillOpacity: 0.2 })
        .bindPopup('<b>' + esc(i.nome) + '</b>' + (i.sub ? '<br>' + esc(i.sub) : '') + '<br><span style="opacity:.65">' + esc(i.cat) + '</span>')
        .addTo(m).openPopup();
    }
  },

  /* ── importar GeoJSON ou Shapefile ──────────────────────────────────── */
  _script(url, global) {
    if (window[global]) return Promise.resolve(window[global]);
    return new Promise((ok, falha) => {
      const s = document.createElement('script');
      s.src = url; s.onload = () => ok(window[global]); s.onerror = () => falha(new Error('não carregou ' + url));
      document.head.appendChild(s);
    });
  },
  // sistemas de referência comuns em dados municipais do Sul
  _DEFS: {
    'EPSG:4674': '+proj=longlat +ellps=GRS80 +no_defs',
    'EPSG:31981': '+proj=utm +zone=21 +south +ellps=GRS80 +units=m +no_defs',
    'EPSG:31982': '+proj=utm +zone=22 +south +ellps=GRS80 +units=m +no_defs',
    'EPSG:31983': '+proj=utm +zone=23 +south +ellps=GRS80 +units=m +no_defs',
    'EPSG:29192': '+proj=utm +zone=22 +south +ellps=aust_SA +towgs84=-67.35,3.88,-38.22,0,0,0,0 +units=m +no_defs',
    'EPSG:29193': '+proj=utm +zone=23 +south +ellps=aust_SA +towgs84=-67.35,3.88,-38.22,0,0,0,0 +units=m +no_defs',
  },

  abrirImportacao() {
    let inp = document.getElementById('fm-arquivo');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'file'; inp.id = 'fm-arquivo'; inp.accept = '.geojson,.json,.zip'; inp.style.display = 'none';
      inp.onchange = () => { if (inp.files[0]) this.importar(inp.files[0]); inp.value = ''; };
      document.body.appendChild(inp);
    }
    inp.click();
  },

  /** lê um GeoJSON ou Shapefile (.zip) e devolve { gj, src } em graus (WGS 84); usado também pela importação para o cadastro */
  async lerArquivo(arquivo) {
    const nome = arquivo.name;
    let gj, src = 'WGS 84 (padrão do GeoJSON)';
    if (/\.zip$/i.test(nome)) {
      await this._script('https://unpkg.com/shpjs@6.2.0/dist/shp.js', 'shp');
      const buf = await arquivo.arrayBuffer();
      gj = await window.shp(buf);                       // usa o .prj do arquivo para reprojetar
      if (Array.isArray(gj)) gj = { type: 'FeatureCollection', features: gj.flatMap(c => c.features || []) };
      src = 'do arquivo .prj (reprojetado para WGS 84)';
    } else {
      gj = JSON.parse(await arquivo.text());
      const crs = gj && gj.crs && gj.crs.properties && gj.crs.properties.name;
      const mt = crs && String(crs).match(/EPSG:{1,2}(\d+)/i);
      if (mt && !['4326', '4674', 'CRS84'].includes(mt[1])) {
        const cod = 'EPSG:' + mt[1];
        if (!this._DEFS[cod]) throw new Error('sistema ' + cod + ' não reconhecido; exporte em WGS 84 ou SIRGAS 2000');
        await this._script('https://unpkg.com/proj4@2.15.0/dist/proj4.js', 'proj4');
        const tr = window.proj4(this._DEFS[cod], 'EPSG:4326');
        const conv = co => typeof co[0] === 'number' ? tr.forward([co[0], co[1]]) : co.map(conv);
        (gj.features || [gj]).forEach(f => { if (f.geometry) f.geometry.coordinates = conv(f.geometry.coordinates); });
        src = cod + ' (reprojetado para WGS 84)';
      } else if (mt) src = 'EPSG:' + mt[1];
    }
    if (gj && gj.type === 'Feature') gj = { type: 'FeatureCollection', features: [gj] };
    return { gj, src };
  },

  async importar(arquivo) {
    const nome = arquivo.name;
    try {
      const { gj, src } = await this.lerArquivo(arquivo);
      const n = (gj.features || []).length;
      if (!n) throw new Error('nenhuma feição no arquivo');
      const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
      const camada = L.geoJSON(gj, {
        style: { color: '#7F55CC', weight: 2, fillOpacity: 0.15 },
        pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 5, color: '#7F55CC', weight: 2, fillOpacity: 0.6 }),
        onEachFeature: (f, l) => {
          const pr = f.properties || {};
          const linhas = Object.keys(pr).slice(0, 25).map(k => '<tr><td style="color:#777;padding-right:6px">' + esc(k) + '</td><td>' + esc(pr[k]) + '</td></tr>').join('');
          l.bindPopup('<b>' + esc(nome) + '</b>' + (linhas ? '<table style="font-size:11px;margin-top:4px">' + linhas + '</table>' : ''), { maxWidth: 320 });
        },
      }).addTo(this._map);
      this._map.fitBounds(camada.getBounds(), { maxZoom: 17 });
      this._importadas.push({ nome, camada, n, src });
      this._listaImportadas();
      this._aviso(n + (n === 1 ? ' feição importada' : ' feições importadas') + ' · SRC ' + src);
    } catch (e) {
      this._aviso('Não foi possível importar ' + nome + ': ' + e.message);
      console.warn('[importar]', e);
    }
  },

  _listaImportadas() {
    const m = this._map, self = this;
    if (!this._ctlImp) {
      const Ctl = L.Control.extend({
        options: { position: 'bottomright' },
        onAdd() { const d = L.DomUtil.create('div', 'fm-ctl fm-imp'); L.DomEvent.disableClickPropagation(d); return d; },
      });
      this._ctlImp = new Ctl().addTo(m);
    }
    const el = this._ctlImp.getContainer();
    if (!this._importadas.length) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.innerHTML = '<div style="font-weight:700;font-size:11px;margin-bottom:3px">Camadas importadas (só nesta sessão)</div>' +
      this._importadas.map((c, i) => '<div class="fm-l"><span title="SRC ' + c.src + '">' + c.nome.replace(/</g, '&lt;') + ' · ' + c.n + '</span>' +
        '<button data-i="' + i + '" title="Remover" style="width:auto;height:auto;border:0;background:none;cursor:pointer">✕</button></div>').join('');
    el.querySelectorAll('button').forEach(b => b.onclick = () => {
      const c = self._importadas.splice(+b.dataset.i, 1)[0];
      if (c) m.removeLayer(c.camada);
      self._listaImportadas();
    });
  },

  /* ── grupos de camadas: clique no rótulo da linha liga/desliga todas ──── */
  _gruposClicaveis() {
    document.querySelectorAll('#p-mapa .map-toolbar').forEach(bar => {
      const rot = bar.querySelector('span');
      if (!rot || rot.classList.contains('fm-grupo')) return;
      rot.classList.add('fm-grupo');
      rot.title = (rot.title ? rot.title + ' · ' : '') + 'Clique para ligar ou desligar todas as camadas desta linha';
      rot.addEventListener('click', () => this.alternarGrupo(bar));
    });
  },

  /* ── barras recolhíveis: a seta esconde os botões da linha e devolve a altura ao mapa ──
     O que está ligado continua à vista, para poder desligar. A escolha fica neste navegador;
     sem escolha, a tela estreita começa recolhida, porque ali os botões empurram o mapa para fora da tela. */
  _BARRAS: 'sga_mapa_barras',
  _barrasGuardadas() {
    try { const v = JSON.parse(localStorage.getItem(this._BARRAS)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
  },
  _barrasRecolhiveis() {
    const guardadas = this._barrasGuardadas(), estreita = window.innerWidth <= 768;
    document.querySelectorAll('#p-mapa .map-toolbar').forEach(bar => {
      const rot = bar.querySelector('span');
      if (!rot || bar.querySelector('.bm-seta')) return;
      const nome = rot.textContent.replace(':', '').trim();
      const seta = document.createElement('button');
      seta.type = 'button'; seta.className = 'bm-seta';
      bar.prepend(seta);
      const pintar = rec => {
        bar.classList.toggle('bm-recolhida', rec);
        seta.textContent = rec ? '▸ Mostrar' : '▾';
        seta.setAttribute('aria-expanded', String(!rec));
        seta.title = (rec ? 'Mostrar' : 'Recolher') + ' os botões de ' + nome;
        seta.setAttribute('aria-label', seta.title);
      };
      seta.onclick = () => {
        const rec = !bar.classList.contains('bm-recolhida');
        pintar(rec);
        const v = this._barrasGuardadas(); v[nome] = rec ? 'recolhida' : 'aberta';
        try { localStorage.setItem(this._BARRAS, JSON.stringify(v)); } catch (e) { /* sem armazenamento: vale só nesta tela */ }
      };
      pintar(guardadas[nome] ? guardadas[nome] === 'recolhida' : estreita);
    });
  },
  _ligado(b) { return /\bon(-|\b)/.test(b.className); },
  alternarGrupo(bar) {
    const bts = [...bar.querySelectorAll('button.layer-btn')].filter(b => /^(lb|lg|lc)-/.test(b.id));
    if (!bts.length) return;
    const ligar = bts.some(b => !this._ligado(b));
    bts.forEach(b => { if (this._ligado(b) !== ligar) b.click(); });
  },
};
window.FerramentasMapa = FerramentasMapa;

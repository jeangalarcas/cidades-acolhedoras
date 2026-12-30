/**
 * SGA — Camadas externas (F032: Planalto nº 79, Treze de Maio nº 38 a 40) · servidor: server/routes/camadasExternas.js
 *
 * Serviços de mapa de outros servidores por cima do mapa: WMS e WFS (GeoServer, MapServer, QGIS Server), ArcGIS e blocos prontos. O administrador cadastra o endereço,
 * lê a lista de camadas que o serviço oferece e escolhe; cada pessoa liga, desliga e ajusta a opacidade na sua tela.
 * As imagens vêm direto da origem para o navegador. As feições (WFS e ArcGIS) e os dados do ponto clicado passam pela API, porque os servidores de mapas
 * em geral não deixam outra página ler a resposta deles. Nada é copiado para o SGA, e tudo o que vem de fora é mostrado como texto.
 */
window.CamadasExternas = {
  TIPOS: { wms: 'WMS (imagens)', wfs: 'WFS (feições)', arcgis_mapa: 'ArcGIS: mapa (imagens)', arcgis_feicoes: 'ArcGIS: feições', xyz: 'Blocos XYZ', tms: 'Blocos TMS' },
  MERC: /(^|:)(3857|900913|102100|102113|3785)$/, PERTO: 7,          // PERTO: pontos da tela em volta do clique em que uma linha ou um ponto conta
  _lista: [], _lig: {}, _est: { lig: [], op: {} }, _sit: {}, _ped: {}, _legAberta: {}, _admin: false, _max: 60, _maxFeicoes: 2000, _aviso: '', _consultando: false,

  _C() { return window.CadastroMapa; },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c)) ? String(c) : null; },
  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _M(t) { return t.charAt(0).toUpperCase() + t.slice(1); },
  _chave() { return 'sga_externas_' + this._ibge(); },
  _guardar() { try { localStorage.setItem(this._chave(), JSON.stringify(this._est)); } catch (_) { /* sem armazenamento: vale só nesta tela */ } },
  _def(id) { return this._lista.find(c => c.id === +id); },
  _feicoes(d) { return d.tipo === 'wfs' || d.tipo === 'arcgis_feicoes'; },
  /** resposta da API: JSON nas rotas do cadastro; texto do serviço nas demais */
  async _req(metodo, caminho, corpo, texto, sinal) {
    const C = this._C(); let r;
    try { r = await fetch(C._API + '/api/camadas-externas/' + this._ibge() + caminho, { method: metodo, signal: sinal, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (e) { throw e.name === 'AbortError' ? e : new Error('sem conexão com o servidor'); }
    if (r.ok && texto) return r.text();
    let j = null; try { j = await r.json(); } catch (_) { /* resposta sem JSON */ }
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || 'erro ' + r.status), { status: r.status });
    return j;
  },

  /* ── início ─────────────────────────────────────────────────────────── */
  async iniciar(m) {
    if (this._map === m) return;
    this._map = m;
    [['sgaExtImg', 330], ['sgaExtVet', 390]].forEach(([n, z]) => { const p = m.createPane(n); p.style.zIndex = z; p.style.pointerEvents = 'none'; });          // sobre as imagens de fundo e sob o cadastro
    m.on('moveend', () => { clearTimeout(this._espera); this._espera = setTimeout(() => this._lista.forEach(d => { if (this._lig[d.id]) this._atualizar(d); }), 250); });
    try { const e = JSON.parse(localStorage.getItem(this._chave())); if (e && Array.isArray(e.lig)) this._est = { lig: e.lig, op: Object.assign({}, e.op) }; } catch (_) { /* guardado estragado: começa do zero */ }
    await this.carregar();
  },
  async carregar() {
    const C = this._C(); this._aviso = '';
    if (!this._ibge() || !C._logado()) { this._aviso = 'Entre com o seu usuário para ver as camadas externas do município.'; return this._mudou(); }
    try { const j = await this._req('GET', ''); if (!Array.isArray(j.camadas)) throw new Error('as camadas externas não puderam ser lidas'); this._lista = j.camadas; this._admin = j.admin; this._max = j.maximo; this._maxFeicoes = j.max_feicoes; }
    catch (e) { this._aviso = this._M(e.message) + '.'; return this._mudou(); }
    Object.keys(this._lig).forEach(id => this._tirar(id));
    this._lista.forEach(d => { if (d.ativo !== false && this._est.lig.includes(d.id)) this._por(d); });
    this._mudou();
  },

  /* ── camadas no mapa ────────────────────────────────────────────────── */
  _limites(d) { return d.oeste == null ? null : L.latLngBounds([d.sul, d.oeste], [d.norte, d.leste]); },
  _op(d) { const v = this._est.op[d.id]; return v >= 0.1 && v <= 1 ? v : d.opacidade; },
  _criar(d) {
    const o = { minZoom: d.zoom_min, maxZoom: d.zoom_max, opacity: this._op(d), attribution: this.esc(d.atribuicao || ''), pane: 'sgaExtImg' }, b = this._limites(d); if (b) o.bounds = b;
    if (this._feicoes(d)) {
      const s = { color: d.cor, weight: 2.5, opacity: o.opacity, fillColor: d.cor, fillOpacity: 0.25 * o.opacity, pane: 'sgaExtVet', interactive: false };
      return L.geoJSON(null, { pane: 'sgaExtVet', interactive: false, attribution: o.attribution, style: () => s, pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({}, s, { radius: 6, fillOpacity: 0.8 * o.opacity })) });
    }
    let c;
    if (d.tipo === 'wms') c = L.tileLayer.wms(d.url, Object.assign(o, { layers: d.camadas, styles: '', format: 'image/png', transparent: true, version: d.versao }));
    else if (d.tipo === 'arcgis_mapa') c = new (L.TileLayer.extend({ getTileUrl: p => this._urlExport(d, p) }))('', o);
    else c = L.tileLayer(d.url, Object.assign(o, { tms: d.tipo === 'tms' }));
    let ruins = 0, boas = 0;
    c.on('loading', () => { ruins = boas = 0; this._situacao(d, 'carregando…'); }).on('tileload', () => { boas++; }).on('tileerror', () => { ruins++; })
      .on('load', () => this._situacao(d, ruins ? (boas ? 'parte das imagens não veio' : 'o serviço não devolveu imagem para esta área') : '', !!ruins));
    return c;
  },
  /** pedido "export" do MapServer do ArcGIS para um bloco do mapa, em Web Mercator */
  _urlExport(d, p) {
    const lado = 2 * 20037508.342789244 / Math.pow(2, p.z), x = p.x * lado - 20037508.342789244, y = 20037508.342789244 - p.y * lado, u = new URL(d.url); u.pathname += '/export';
    const q = { bbox: [x, y - lado, x + lado, y].map(n => n.toFixed(3)).join(','), bboxSR: 3857, imageSR: 3857, size: '256,256', format: 'png32', transparent: true, layers: 'show:' + d.camadas, dpi: 96, f: 'image' };
    Object.keys(q).forEach(k => u.searchParams.set(k, q[k]));
    return u.href;
  },
  _por(d) { this._tirar(d.id); const c = this._lig[d.id] = this._criar(d); if (c.setZIndex) c.setZIndex(1000 - this._lista.indexOf(d)); c.addTo(this._map); this._atualizar(d); },          // a primeira da lista fica por cima
  _parar(id) { if (this._ped[id]) this._ped[id].abort(); },          // o pedido de feições que estiver a caminho deixa de valer
  _tirar(id) { this._parar(id); delete this._sit[id]; if (this._lig[id]) { this._lig[id].remove(); delete this._lig[id]; } },
  alternar(id, ligar) {
    const d = this._def(id); this._est.lig = this._est.lig.filter(x => x !== d.id);
    if (ligar) { this._est.lig.push(d.id); this._por(d); } else this._tirar(d.id);
    this._guardar(); this._mudou();
  },
  opacidade(id, v) { const d = this._def(id); this._est.op[d.id] = v; this._guardar(); const c = this._lig[d.id]; if (c && c.setOpacity) c.setOpacity(v); else if (c) c.setStyle({ opacity: v, fillOpacity: (/point/i.test(d._geo) ? 0.8 : 0.25) * v }); },
  _situacao(d, t, ruim) { this._sit[d.id] = { t, ruim: !!ruim }; const e = document.querySelector('#ex-painel [data-sit="' + d.id + '"]'); if (e) { e.textContent = t; e.className = 'ex-sit' + (ruim ? ' erro' : ''); } },
  /** fora da faixa de zoom avisa; feições são pedidas de novo para a área da tela */
  async _atualizar(d) {
    const m = this._map, z = m.getZoom(), fora = z < d.zoom_min || z > d.zoom_max, c = this._lig[d.id];
    if (this._feicoes(d)) this._parar(d.id);
    const b = this._limites(d), v = m.getBounds(), aviso = z < d.zoom_min ? 'aproxime o mapa até o zoom ' + d.zoom_min + ' (agora ' + z + ')' : fora ? 'afaste o mapa até o zoom ' + d.zoom_max + ' (agora ' + z + ')' : b && !b.intersects(v) ? 'fora da área desta camada' : '';
    if (aviso) { if (this._feicoes(d)) { c.clearLayers(); d._fs = []; } return this._situacao(d, aviso); }
    if (!this._feicoes(d)) { if (/zoom|fora da área/.test((this._sit[d.id] || {}).t)) this._situacao(d, ''); return; }          // o andamento das imagens vem do próprio Leaflet
    const P = L.CRS.EPSG3857, a = P.project(v.getSouthWest()), e = P.project(v.getNorthEast()), corta = this._ped[d.id] = new AbortController();
    this._situacao(d, 'carregando…');
    try {
      const r = this.lerFeicoes(await this._req('GET', '/' + d.id + '/feicoes?area=' + [a.x, a.y, e.x, e.y].map(n => n.toFixed(2)).join(','), null, true, corta.signal));
      const mais = r.mais || r.features.length > this._maxFeicoes, fs = r.features.slice(0, this._maxFeicoes);
      c.clearLayers(); c.addData({ type: 'FeatureCollection', features: fs }); d._fs = fs; d._geo = fs.length ? fs[0].geometry.type : '';
      this._situacao(d, fs.length ? fs.length.toLocaleString('pt-BR') + (fs.length === 1 ? ' feição' : ' feições') + (mais ? ' nesta tela, e há mais: aproxime o mapa' : '') : 'nada nesta área', mais);
    } catch (x) { if (x.name === 'AbortError') return; c.clearLayers(); d._fs = []; this._situacao(d, this._M(x.message), true); }
  },

  /* ── leitura das respostas ──────────────────────────────────────────── */
  _xml(t) { const x = new DOMParser().parseFromString(t, 'text/xml'); return x.getElementsByTagName('parsererror').length ? null : x; },
  _t(n, nome) { const e = [...n.children].find(c => c.localName === nome); return e ? e.textContent.trim() : ''; },
  _todos(n, nome) { return [...n.getElementsByTagNameNS('*', nome)]; },
  /** mensagem de erro do serviço, nos formatos do OGC */
  _excecao(x) { const e = this._todos(x, 'ExceptionText')[0] || this._todos(x, 'ServiceException')[0]; return e || /Exception/.test(x.documentElement.localName) ? 'o serviço respondeu: ' + ((e || x.documentElement).textContent.replace(/\s+/g, ' ').trim().slice(0, 300) || 'erro sem explicação') : ''; },
  _erroArc(j) { return 'o serviço respondeu: ' + (j.error.message || 'erro ' + j.error.code) + ([498, 499].includes(j.error.code) ? ' (ele exige autenticação, que o SGA não envia)' : ''); },
  /** GeoJSON ou GML → { features (em graus), mais }. Lança o erro que o serviço explicou. */
  lerFeicoes(t) {
    if (/^\s*\{/.test(t)) {
      let j; try { j = JSON.parse(t); } catch (_) { throw new Error('a resposta do serviço veio incompleta'); }
      if (j.error) throw new Error(this._erroArc(j));
      const fs = (j.features || []).filter(f => f && f.geometry && f.geometry.coordinates && f.geometry.coordinates.length);
      return { features: fs.map(f => ({ type: 'Feature', properties: f.properties || {}, geometry: { type: f.geometry.type, coordinates: this._graus(f.geometry.coordinates) } })), mais: !!(j.exceededTransferLimit || (j.properties && j.properties.exceededTransferLimit)) };
    }
    const x = this._xml(t); if (!x) throw new Error('a resposta do serviço não é de feições');
    const er = this._excecao(x); if (er) throw new Error(er);
    const fs = this._todos(x, 'member').concat(this._todos(x, 'featureMember'), this._todos(x, 'featureMembers')).flatMap(m => [...m.children]);
    return { features: fs.map(f => this._deGml(f)).filter(Boolean), mais: false };
  },
  /** metros do plano do mapa → graus; o que já está em graus fica como está */
  _graus(c) { if (typeof c[0] !== 'number') return c.map(k => this._graus(k)); if (Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90) return [c[0], c[1]]; const g = L.CRS.EPSG3857.unproject(L.point(c[0], c[1])); return [g.lng, g.lat]; },
  _GEO: ['Point', 'LineString', 'Curve', 'Polygon', 'PolygonPatch'],
  _deGml(f) {
    const props = {}; let g = null;
    [...f.children].forEach(c => { if (c.localName === 'boundedBy') return; const geo = this._GEO.some(n => this._todos(c, n).length); if (geo) g = g || c; else if (!c.children.length) props[c.localName] = c.textContent; });
    if (!g) return null;
    const pol = this._todos(g, 'Polygon').concat(this._todos(g, 'PolygonPatch')), lin = this._todos(g, 'LineString').concat(this._todos(g, 'Curve')), tipo = (n, cs) => (cs.length > 1 ? { type: 'Multi' + n, coordinates: cs } : { type: n, coordinates: cs[0] });
    const aneis = p => [...p.children].filter(c => /^(exterior|outerBoundaryIs)$/.test(c.localName)).concat([...p.children].filter(c => /^(interior|innerBoundaryIs)$/.test(c.localName))).map(a => this._pontos(a));
    return { type: 'Feature', properties: props, geometry: pol.length ? tipo('Polygon', pol.map(aneis)) : lin.length ? tipo('LineString', lin.map(l => this._pontos(l))) : tipo('Point', this._todos(g, 'Point').map(p => this._pontos(p)[0])) };
  },
  /** os vértices escritos em pos, posList (GML 3) ou coordinates (GML 2) */
  _pontos(n) {
    const o = [], par = (v, k) => { for (let i = 0; i + 1 < v.length; i += k) o.push(this._graus([v[i], v[i + 1]])); };
    this._todos(n, 'coordinates').forEach(e => e.textContent.trim().split(/\s+/).forEach(p => par(p.split(',').map(Number), 9)));
    this._todos(n, 'pos').concat(this._todos(n, 'posList')).forEach(e => { const v = e.textContent.trim().split(/\s+/).map(Number), dim = e.closest('[srsDimension]'); par(v, dim ? +dim.getAttribute('srsDimension') : 2); });
    return o;
  },
  /** a lista de camadas do serviço: { titulo, camadas: [{ nome, titulo, plano, lim }], blocos } */
  lerServico(tipo, t) {
    if (tipo.startsWith('arcgis')) {
      let j; try { j = JSON.parse(t); } catch (_) { throw new Error('a resposta não é de um serviço do ArcGIS'); }
      if (j.error) throw new Error(this._erroArc(j));
      if (!Array.isArray(j.layers)) throw new Error('a resposta não é de um serviço do ArcGIS');
      const sr = (j.tileInfo && j.tileInfo.spatialReference) || {}, so = j.singleFusedMapCache && !/(^|,)\s*Map\s*(,|$)/.test(j.capabilities || '');
      return { titulo: j.mapName || '', blocos: tipo === 'arcgis_mapa' && so && [sr.wkid, sr.latestWkid].some(k => this.MERC.test(String(k))),
        camadas: j.layers.filter(l => tipo === 'arcgis_mapa' || !(l.subLayerIds && l.subLayerIds.length)).map(l => ({ nome: String(l.id), titulo: l.name, plano: true, lim: null })) };
    }
    const x = this._xml(t); if (!x) throw new Error('a resposta não é de um serviço ' + tipo.toUpperCase());
    const er = this._excecao(x); if (er) throw new Error(er);
    const num = v => (v.length === 4 && v.every(Number.isFinite) && v[0] < v[2] && v[1] < v[3] ? v : null), plano = l => l.some(s => s.split(/\s+/).some(k => this.MERC.test(k)));
    const sv = this._todos(x, 'ServiceIdentification')[0] || this._todos(x, 'Service')[0], titulo = sv ? this._t(sv, 'Title') : '';
    let cs;
    if (tipo === 'wfs') cs = this._todos(x, 'FeatureType').map(f => { const b = this._todos(f, 'WGS84BoundingBox')[0]; return { nome: this._t(f, 'Name'), titulo: this._t(f, 'Title'),
      plano: plano([...f.children].filter(c => /^(Default|Other)(CRS|SRS)$/.test(c.localName)).map(c => c.textContent.trim())), lim: b ? num((this._t(b, 'LowerCorner') + ' ' + this._t(b, 'UpperCorner')).split(/\s+/).map(Number)) : null }; });
    else cs = this._todos(x, 'Layer').map(l => {
      const linha = []; for (let n = l; n && n.localName === 'Layer'; n = n.parentElement) linha.push(n);          // o sistema de referência e a área são herdados da camada de cima
      const cx = linha.map(n => [...n.children].find(c => c.localName === 'EX_GeographicBoundingBox' || c.localName === 'LatLonBoundingBox')).find(Boolean);
      const lim = !cx ? null : num(cx.localName === 'LatLonBoundingBox' ? ['minx', 'miny', 'maxx', 'maxy'].map(k => parseFloat(cx.getAttribute(k))) : ['westBoundLongitude', 'southBoundLatitude', 'eastBoundLongitude', 'northBoundLatitude'].map(k => parseFloat(this._t(cx, k))));
      return { nome: this._t(l, 'Name'), titulo: this._t(l, 'Title'), plano: plano(linha.flatMap(n => [...n.children]).filter(c => c.localName === 'CRS' || c.localName === 'SRS').map(c => c.textContent.trim())), lim };
    });
    cs = cs.filter(c => c.nome);
    if (!cs.length) throw new Error('o serviço respondeu, mas sem nenhuma camada');
    return { titulo, camadas: cs, blocos: false };
  },

  /* ── o que há no ponto ──────────────────────────────────────────────── */
  /** resposta do serviço de imagens → [{ titulo, dados: [[campo, valor]] }] ou texto; vazio quando não há nada */
  lerPonto(t) {
    if (/^\s*\{/.test(t)) {
      let j; try { j = JSON.parse(t); } catch (_) { throw new Error('a resposta do serviço veio incompleta'); }
      if (j.error) throw new Error(this._erroArc(j));
      const par = o => Object.entries(o || {}).filter(([, v]) => v != null && v !== '' && typeof v !== 'object');
      return (j.results || []).map(r => ({ titulo: r.layerName, dados: par(r.attributes) })).concat((j.features || []).map(f => ({ titulo: String(f.id || '').replace(/\.[^.]*$/, ''), dados: par(f.properties) })));
    }
    if (/^\s*</.test(t)) { const x = this._xml(t), er = x && this._excecao(x); throw new Error(er || 'o serviço não informa os dados do ponto em um formato que o SGA lê'); }
    return !t.trim() || /returned no results|no features were found/i.test(t) ? [] : t.trim().slice(0, 5000);
  },
  /** as feições já desenhadas que passam pelo ponto */
  _noPonto(d, ll) {
    const m = this._map, p = [ll.lng, ll.lat], perto = 40075016.686 * Math.cos(ll.lat * Math.PI / 180) / Math.pow(2, m.getZoom() + 8) * this.PERTO / 1000;
    return (d._fs || []).filter(f => {
      let k = false; turf.flattenEach(f, g => { const t = g.geometry.type; k = k || (t === 'Polygon' ? turf.booleanPointInPolygon(p, g) : t === 'LineString' ? turf.pointToLineDistance(p, g) <= perto : turf.distance(p, g) <= perto); });
      return k;
    }).slice(0, 10).map(f => ({ titulo: '', dados: Object.entries(f.properties).filter(([, v]) => v != null && v !== '' && typeof v !== 'object') }));
  },
  async consultar(ll) {
    const m = this._map, ligadas = this._lista.filter(d => this._lig[d.id]), vez = this._vezPonto = (this._vezPonto || 0) + 1, z = m.getZoom(), q = L.CRS.EPSG3857.project(ll), res = 40075016.686 / Math.pow(2, z + 8), out = document.getElementById('ex-res');
    if (this._marca) this._marca.remove(); this._marca = L.circleMarker(ll, { radius: 5, color: '#fff', weight: 2, fillColor: '#b23b00', fillOpacity: 1, interactive: false }).addTo(m);
    out.innerHTML = '<div class="ex-nota">Consultando…</div>';
    const r = await Promise.all(ligadas.map(async d => {
      if (z < d.zoom_min || z > d.zoom_max) return [d, null, 'fora da faixa de zoom da camada'];
      if (d.tipo === 'xyz' || d.tipo === 'tms') return [d, null, 'blocos prontos são só imagem: não têm dados para consultar'];
      try { return [d, this._feicoes(d) ? this._noPonto(d, ll) : this.lerPonto(await this._req('GET', '/' + d.id + '/ponto?x=' + q.x.toFixed(3) + '&y=' + q.y.toFixed(3) + '&res=' + res, null, true))]; }
      catch (e) { return [d, null, e.message]; }
    }));
    if (vez !== this._vezPonto || !out.isConnected) return;
    const E = x => this.esc(x);
    out.innerHTML = r.map(([d, v, er]) => '<div class="ex-cam"><b>' + E(d.nome) + '</b>' + (er ? '<div class="ex-nota' + (/faixa de zoom|só imagem/.test(er) ? '' : ' erro') + '">' + E(this._M(er)) + '.</div>' : !v.length ? '<div class="ex-nota">Nada neste ponto.</div>' : typeof v === 'string' ? '<pre>' + E(v) + '</pre>' :
      v.map(i => (i.titulo ? '<div class="ex-nota">' + E(i.titulo) + '</div>' : '') + (i.dados.length ? '<table>' + i.dados.map(([k, x]) => '<tr><th>' + E(k) + '</th><td>' + E(x) + '</td></tr>').join('') + '</table>' : '<div class="ex-nota">Sem atributos.</div>')).join('')) + '</div>').join('') || '<div class="ex-nota">Ligue ao menos uma camada para consultar.</div>';
  },
  _marcar(sim) {
    const m = this._map, c = m.getContainer(); if (sim === this._consultando) return;
    this._consultando = sim; c.style.cursor = sim ? 'crosshair' : '';
    if (!this._clique) {
      this._clique = e => { if (e.target.closest('.leaflet-control') || m.dragging.moved()) return; e.stopPropagation(); this.consultar(m.mouseEventToLatLng(e)); };          // lido antes das camadas: um lote embaixo do clique não abre a ficha
      this._tecla = e => { if (e.key === 'Escape') this._marcar(false); };
      this._outra = e => { if (e.target.closest('.map-toolbar button')) this._marcar(false); };          // outra ferramenta do mapa vai usar o clique
    }
    const f = sim ? 'addEventListener' : 'removeEventListener';
    c[f]('click', this._clique, true); document[f]('keydown', this._tecla); document[f]('click', this._outra, true);
    const b = document.getElementById('ex-consultar'); if (b) { b.setAttribute('aria-pressed', String(sim)); b.textContent = sim ? '✓ Clique no mapa' : '🔎 Consultar no mapa'; }
    if (!sim && this._marca) { this._marca.remove(); this._marca = null; }
  },

  /* ── painel ─────────────────────────────────────────────────────────── */
  abrir() {
    if (document.getElementById('ex-painel')) return this.fechar();
    this._css();
    const p = document.createElement('div'); p.id = 'ex-painel';
    p.innerHTML = '<button id="ex-x" title="Fechar o quadro" aria-label="Fechar o quadro">×</button><h4>🌐 Camadas externas</h4><div id="ex-lista"></div><div class="ex-bt"><button class="cdt-b" id="ex-consultar" aria-pressed="false">🔎 Consultar no mapa</button>' +
      '<button class="cdt-b" id="ex-gerenciar" style="display:none">⚙ Gerenciar</button></div><div id="ex-res" aria-live="polite"></div>' +
      '<div class="ex-nota" id="ex-rodape">Os dados vêm de outros servidores, na hora, e são de responsabilidade de quem os publica. Fechar este quadro não desliga as camadas.</div>';
    this._map.getContainer().closest('.map-wrap').appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    const q = s => p.querySelector(s);
    q('#ex-x').onclick = () => this.fechar();
    q('#ex-consultar').onclick = () => this._marcar(!this._consultando);
    q('#ex-gerenciar').onclick = () => this.gerenciar();
    q('#ex-lista').addEventListener('change', e => { if (e.target.dataset.lig) this.alternar(e.target.dataset.lig, e.target.checked); });
    q('#ex-lista').addEventListener('input', e => { if (e.target.dataset.op) this.opacidade(e.target.dataset.op, +e.target.value); });
    q('#ex-lista').addEventListener('click', e => { const b = e.target.closest('[data-leg],[data-enq]'); if (!b) return; if (b.dataset.enq) return this._map.fitBounds(this._limites(this._def(b.dataset.enq))); this._legAberta[b.dataset.leg] = !this._legAberta[b.dataset.leg]; this._pintar(); });
    this._pintar();
  },
  fechar() { this._marcar(false); const p = document.getElementById('ex-painel'); if (p) p.remove(); },
  /** o botão da barra e o quadro acompanham o que está ligado; a legenda do mapa se refaz quando o botão muda (CamadasMapa) */
  _mudou() {
    const b = document.getElementById('wg-ext'); if (b) b.className = 'layer-btn' + (Object.keys(this._lig).length ? ' on-blue' : '');
    this._pintar();
  },
  ligadas() { return this._lista.filter(d => this._lig[d.id]); },
  _pintar() {
    const l = document.getElementById('ex-lista'), E = x => this.esc(x); if (!l) return;
    document.getElementById('ex-gerenciar').style.display = this._admin ? '' : 'none';
    const vs = this._lista.filter(d => d.ativo !== false);
    l.innerHTML = this._aviso ? '<div class="ex-nota">' + E(this._aviso) + '</div>' : !vs.length ? '<div class="ex-nota">Nenhuma camada externa cadastrada para este município.' + (this._admin ? ' Use “Gerenciar” para cadastrar.' : '') + '</div>' : vs.map(d => {
      const on = !!this._lig[d.id], s = this._sit[d.id] || { t: '' };
      return '<div class="ex-item"><label><input type="checkbox" data-lig="' + d.id + '"' + (on ? ' checked' : '') + '> <b>' + E(d.nome) + '</b></label> <span class="ex-tipo">' + E(this.TIPOS[d.tipo]) + '</span>' + (!on ? '' :
        '<div class="ex-sit' + (s.ruim ? ' erro' : '') + '" data-sit="' + d.id + '" role="status">' + E(s.t) + '</div><div class="ex-aj"><label>Opacidade <input type="range" min="0.1" max="1" step="0.05" value="' + this._op(d) + '" data-op="' + d.id + '"></label>' +
        (/^(xyz|tms)$/.test(d.tipo) ? '' : '<button class="ex-l" data-leg="' + d.id + '" aria-expanded="' + !!this._legAberta[d.id] + '">Legenda</button>') + (d.oeste != null ? '<button class="ex-l" data-enq="' + d.id + '">Ver a área toda</button>' : '') + '</div>' + (this._legAberta[d.id] ? '<div class="ex-leg" data-legde="' + d.id + '"></div>' : '')) + '</div>';
    }).join('');
    l.querySelectorAll('[data-legde]').forEach(e => this._legenda(e, this._def(e.dataset.legde)));
  },
  async _legenda(e, d) {
    const E = x => this.esc(x), nada = '<div class="ex-nota">O serviço não tem legenda desta camada.</div>';
    if (this._feicoes(d)) { e.innerHTML = '<span class="ex-cor" style="background:' + E(d.cor) + '"></span> ' + E(d.nome); return; }
    if (d.tipo === 'wms') {
      const u = new URL(d.url), q = { service: 'WMS', request: 'GetLegendGraphic', version: d.versao, format: 'image/png', sld_version: '1.1.0' }; Object.keys(q).forEach(k => u.searchParams.set(k, q[k]));
      e.innerHTML = d.camadas.split(',').map(n => { u.searchParams.set('layer', n); return '<div><img alt="Legenda de ' + E(n) + '" src="' + E(u.href) + '"></div>'; }).join('');
      e.querySelectorAll('img').forEach(i => { i.onerror = () => { i.parentElement.innerHTML = nada; }; });
      return;
    }
    try {
      const j = d._leg || (d._leg = JSON.parse(await this._req('GET', '/' + d.id + '/legenda', null, true))), pede = d.camadas.split(',');
      const h = (j.layers || []).filter(l => pede.includes(String(l.layerId))).map(l => '<div class="ex-nota">' + E(l.layerName) + '</div>' + (l.legend || []).filter(i => /^image\/(png|jpeg|gif)$/.test(i.contentType) && /^[A-Za-z0-9+/=]+$/.test(i.imageData)).map(i => '<div><img alt="" src="data:' + i.contentType + ';base64,' + i.imageData + '"> ' + E(i.label || l.layerName) + '</div>').join('')).join('');
      e.innerHTML = h || nada;
    } catch (_) { e.innerHTML = nada; }
  },

  /* ── administração ──────────────────────────────────────────────────── */
  gerenciar(aviso, editar) {
    const E = x => this.esc(x); this._css();
    let m = document.getElementById('ex-modal'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'ex-modal'; m.className = 'cdt-modal'; document.body.appendChild(m);
    const c = editar === 'nova' ? { tipo: 'wms', ativo: true, opacidade: 1, cor: '#1f5fa8' } : editar != null ? this._def(editar) : null, v = k => E(c[k] == null ? '' : c[k]);
    const sel = (id, ops, at) => '<select id="' + id + '">' + ops.map(([k, t]) => '<option value="' + k + '"' + (k === at ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select>';
    m.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Camadas externas do município</b><span style="flex:1"></span><button class="cdt-b" id="exm-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="cdt-nota">Serviços de mapa publicados por outros órgãos ou pela própria prefeitura. O SGA guarda só o endereço e o que pedir dele. Todos os usuários do município veem as camadas ativas e o endereço delas: não cadastre endereço com chave ou senha.</div>' +
      '<div id="exm-msg" role="status">' + E(aviso || '') + '</div>' + (c ? '' : this._lista.length ? '<div class="ex-rol"><table id="exm-lista"><thead><tr><th>Nome</th><th>Tipo</th><th>Endereço e camadas</th><th>Zoom</th><th>Situação</th><th></th></tr></thead><tbody>' + this._lista.map((d, i) =>
        '<tr data-id="' + d.id + '"><td><b>' + E(d.nome) + '</b>' + (d.observacao ? '<div class="ex-nota">' + E(d.observacao) + '</div>' : '') + '</td><td>' + E(this.TIPOS[d.tipo]) + '</td><td class="ex-url">' + E(d.url) + (d.camadas ? '<div class="ex-nota">' + E(d.camadas) + '</div>' : '') + '</td><td>' + d.zoom_min + ' a ' + d.zoom_max + '</td><td>' + (d.ativo ? 'ativa' : 'desativada') +
        '</td><td class="ex-ac"><button class="cdt-b" data-sobe="' + d.id + '" title="Desenhar antes da de cima"' + (i ? '' : ' disabled') + '>▲</button> <button class="cdt-b" data-alt="' + d.id + '">Alterar</button> <button class="cdt-b" data-exc="' + d.id + '">Excluir</button></td></tr>').join('') + '</tbody></table></div>' : '<div class="cdt-nota">Nenhuma camada externa cadastrada.</div>') +
      (!c ? '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="exm-nova"' + (this._lista.length >= this._max ? ' disabled title="Limite de camadas atingido"' : '') + '>Nova camada externa</button></div>' :
        '<h4>' + (c.id ? 'Alterar “' + E(c.nome) + '”' : 'Nova camada externa') + '</h4><div class="ex-form"><label>Tipo de serviço ' + sel('exm-tipo', Object.entries(this.TIPOS), c.tipo) + '</label>' +
        '<label data-so="wms">Versão ' + sel('exm-vwms', [['1.3.0', '1.3.0'], ['1.1.1', '1.1.1']], c.versao) + '</label><label data-so="wfs">Versão ' + sel('exm-vwfs', [['2.0.0', '2.0.0'], ['1.1.0', '1.1.0']], c.versao) + '</label>' +
        '<label class="ex-largo">Endereço do serviço <input id="exm-url" maxlength="600" value="' + v('url') + '" placeholder="https://"></label><div class="ex-largo" data-so="wms wfs arcgis_mapa arcgis_feicoes"><button class="cdt-b" id="exm-ler">Ler as camadas do serviço</button><div id="exm-camadas"></div></div>' +
        '<label class="ex-largo" data-so="wms wfs arcgis_mapa arcgis_feicoes"><span id="exm-rot"></span> <input id="exm-cam" maxlength="300" value="' + v('camadas') + '"></label><label>Nome no SGA <input id="exm-nome" maxlength="80" value="' + v('nome') + '"></label><label>Crédito (aparece no mapa) <input id="exm-atr" maxlength="200" value="' + v('atribuicao') + '"></label>' +
        '<label data-so="wfs arcgis_feicoes">Cor <input type="color" id="exm-cor" value="' + v('cor') + '"></label><label>Opacidade (0,1 a 1) <input id="exm-op" inputmode="decimal" value="' + E(String(c.opacidade).replace('.', ',')) + '"></label>' +
        '<label>Mostrar do zoom <input id="exm-zmin" type="number" min="0" max="24" value="' + v('zoom_min') + '" placeholder="automático"></label><label>até o zoom <input id="exm-zmax" type="number" min="0" max="24" value="' + v('zoom_max') + '" placeholder="24"></label>' +
        ['oeste', 'sul', 'leste', 'norte'].map(k => '<label>Limite ' + k + ' (graus) <input id="exm-' + k + '" inputmode="decimal" value="' + E(c[k] == null ? '' : String(c[k]).replace('.', ',')) + '"></label>').join('') +
        '<label class="ex-largo">Observação (só o administrador vê) <input id="exm-obs" maxlength="500" value="' + v('observacao') + '"></label><label class="ex-marca"><input type="checkbox" id="exm-ativo"' + (c.ativo ? ' checked' : '') + '> Ativa (aparece para os usuários)</label></div>' +
        '<div class="cdt-nota">Fora dos limites e da faixa de zoom, nada é pedido ao serviço. Deixe os quatro limites em branco para não limitar.</div><div class="cdt-acoes"><button class="cdt-b cdt-pri" id="exm-gravar">Gravar</button><button class="cdt-b" id="exm-cancelar">Cancelar</button></div>') + '</div></div>';
    const g = id => m.querySelector('#exm-' + id), msg = (t, erro) => { const e = g('msg'); e.textContent = t; e.className = erro ? 'erro' : ''; };
    g('fechar').onclick = () => m.remove();
    const depois = async t => { await this.carregar(); this.gerenciar(t); };
    m.querySelectorAll('[data-alt]').forEach(b => { b.onclick = () => this.gerenciar('', b.dataset.alt); });
    m.querySelectorAll('[data-exc]').forEach(b => { b.onclick = async () => { const d = this._def(b.dataset.exc); if (!window.confirm('Excluir a camada externa “' + d.nome + '”? Os usuários deixam de vê-la. Nada muda no servidor de origem.')) return;
      try { await this._req('DELETE', '/' + d.id); await depois('“' + d.nome + '” excluída.'); } catch (e) { msg(this._M(e.message) + '.', true); } }; });
    m.querySelectorAll('[data-sobe]').forEach(b => { b.onclick = async () => {          // a ordem é regravada inteira: as camadas podem ter o mesmo número
      const l = this._lista.slice(), i = l.indexOf(this._def(b.dataset.sobe)); l.splice(i - 1, 0, l.splice(i, 1)[0]); b.disabled = true;
      try { for (const [n, d] of l.entries()) if (d.ordem !== n) await this._req('PUT', '/' + d.id, Object.assign({}, d, { ordem: n })); await depois('Ordem alterada: a primeira da lista fica por cima.'); } catch (e) { msg(this._M(e.message) + '.', true); } }; });
    if (!c) { g('nova').onclick = () => this.gerenciar('', 'nova'); return; }
    const tipo = () => g('tipo').value, uma = () => /^(wfs|arcgis_feicoes)$/.test(tipo());
    const arruma = () => { m.querySelectorAll('[data-so]').forEach(e => { e.style.display = e.dataset.so.split(' ').includes(tipo()) ? '' : 'none'; }); g('rot').textContent = uma() ? 'Camada' : 'Camadas, separadas por vírgula'; g('camadas').innerHTML = '';
      g('url').placeholder = { wms: 'https://servidor/geoserver/wms', wfs: 'https://servidor/geoserver/wfs', arcgis_mapa: 'https://servidor/arcgis/rest/services/pasta/servico/MapServer', arcgis_feicoes: 'https://servidor/arcgis/rest/services/pasta/servico/FeatureServer' }[tipo()] || 'https://servidor/{z}/{x}/{y}.png'; };
    g('tipo').onchange = arruma; arruma();
    const ler = () => { const o = { nome: g('nome').value, tipo: tipo(), url: g('url').value, camadas: g('cam').value, versao: tipo() === 'wms' ? g('vwms').value : g('vwfs').value, cor: g('cor').value, opacidade: g('op').value, zoom_min: g('zmin').value, zoom_max: g('zmax').value, atribuicao: g('atr').value, observacao: g('obs').value, ativo: g('ativo').checked, ordem: c.id ? c.ordem : Math.min(999, this._lista.length) };
      ['oeste', 'sul', 'leste', 'norte'].forEach(k => { o[k] = g(k).value.trim(); }); return o; };
    g('ler').onclick = async () => {
      const cx = g('camadas'), o = ler(); cx.innerHTML = ''; msg('Lendo o serviço…'); g('ler').disabled = true;
      try {
        const r = await this._req('POST', '/descobrir', { tipo: o.tipo, url: o.url, versao: /^w/.test(o.tipo) ? o.versao : undefined }), s = this.lerServico(o.tipo, r.texto); if (!cx.isConnected) return;
        g('url').value = r.url; if (r.camada && !g('cam').value) g('cam').value = r.camada;
        const ja = g('cam').value.split(',').map(x => x.trim());
        cx.innerHTML = '<div class="ex-nota">' + (s.titulo ? E(s.titulo) + ': ' : '') + s.camadas.length + (s.camadas.length === 1 ? ' camada' : ' camadas') + '. Escolha ' + (uma() ? 'uma' : 'uma ou mais') + '.</div>' + (s.camadas.length > 12 ? '<input type="search" id="exm-filtro" placeholder="Filtrar camadas" aria-label="Filtrar camadas">' : '') +
          '<div class="ex-escolha">' + s.camadas.map((k, i) => '<label><input type="' + (uma() ? 'radio' : 'checkbox') + '" name="exm-c" value="' + i + '"' + (ja.includes(k.nome) ? ' checked' : '') + '> ' + E(k.titulo || k.nome) + (k.titulo && k.titulo !== k.nome ? ' <span class="ex-tipo">' + E(k.nome) + '</span>' : '') + (k.plano ? '' : ' <span class="ex-aviso">não informa o plano do mapa (EPSG:3857)</span>') + '</label>').join('') + '</div>' +
          (s.blocos ? '<div class="ex-nota">Este serviço só entrega blocos prontos. <button class="cdt-b" id="exm-blocos">Usar os blocos</button></div>' : '');
        msg('');
        if (g('filtro')) g('filtro').oninput = () => { const t = g('filtro').value.toLowerCase(); cx.querySelectorAll('.ex-escolha label').forEach(l => { l.style.display = l.textContent.toLowerCase().includes(t) ? '' : 'none'; }); };
        if (g('blocos')) g('blocos').onclick = () => { const u = new URL(r.url); g('tipo').value = 'xyz'; arruma(); g('url').value = u.origin + u.pathname + '/tile/{z}/{y}/{x}' + u.search; msg('Endereço dos blocos preenchido. Confira e grave.'); };
        cx.querySelector('.ex-escolha').onchange = () => {
          const l = [...cx.querySelectorAll('[name=exm-c]:checked')].map(i => s.camadas[+i.value]); g('cam').value = l.map(k => k.nome).join(',');
          if (l.length && (!g('nome').value || g('nome').dataset.auto)) { g('nome').value = (l.length > 1 ? s.titulo || l[0].titulo : l[0].titulo || l[0].nome).slice(0, 80); g('nome').dataset.auto = '1'; }
          const b = l.every(k => k.lim) && l.length ? [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...l.map(k => k.lim[i]))) : null; ['oeste', 'sul', 'leste', 'norte'].forEach((k, i) => { g(k).value = b ? String(Math[i < 2 ? 'floor' : 'ceil'](b[i] * 1e5) / 1e5).replace('.', ',') : ''; });
        };
      } catch (e) { msg(this._M(e.message) + '.', true); } finally { g('ler').disabled = false; }
    };
    g('nome').oninput = () => { delete g('nome').dataset.auto; };
    g('cancelar').onclick = () => this.gerenciar();
    g('gravar').onclick = async () => {
      g('gravar').disabled = true;
      try { const r = await this._req(c.id ? 'PUT' : 'POST', c.id ? '/' + c.id : '', ler()); if (r.ativo && !this._est.lig.includes(r.id)) { this._est.lig.push(r.id); this._guardar(); } await depois('“' + r.nome + '” gravada' + (r.ativo ? ' e ligada no seu mapa: confira se ela aparece.' : '.')); }
      catch (e) { g('gravar').disabled = false; msg(this._M(e.message) + '.', true); }
    };
  },
  _css() {
    if (document.getElementById('ex-css')) return;
    const st = document.createElement('style'), X = this._C().escopo; st.id = 'ex-css';
    const comum = ['.ex-nota{color:#666;font-size:11px}', '.ex-nota.erro,.ex-sit.erro{color:#b23b00}', '.ex-tipo{font-size:10px;border:1px solid #c9cfcc;border-radius:8px;padding:0 5px;color:#555}'];
    st.textContent = '#ex-painel{position:absolute;left:54px;bottom:26px;z-index:1100;box-sizing:border-box;width:350px;max-width:calc(100% - 66px);max-height:calc(100% - 60px);overflow:auto;background:#fff;color:#222;border:1px solid #cfd6d2;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);padding:10px 12px;font:12px/1.4 Inter,system-ui,sans-serif}' +
      X('#ex-painel', comum.concat(['h4{margin:0 26px 6px 0;font-size:13px;color:#222}', '#ex-x{position:absolute;right:8px;top:6px;border:0;background:none;font-size:18px;cursor:pointer;color:#555}', '.ex-item{padding:5px 0;border-bottom:1px solid #eceeed}', '.ex-item label,.ex-cam b{overflow-wrap:anywhere}', '.ex-sit{color:#555;font-size:11px;min-height:15px}', '.ex-aj{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}', '.ex-aj label{display:flex;align-items:center;gap:4px}', '.ex-aj input{width:80px}',
        '.ex-l{border:0;background:none;color:#1f5fa8;font:inherit;text-decoration:underline;padding:3px 0;cursor:pointer}', '.ex-leg{padding:4px 0;max-height:220px;overflow:auto}', '.ex-leg img{vertical-align:middle;max-width:100%}', '.ex-cor{display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:middle}', '.ex-bt{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}', '[aria-pressed=true]{background:#1f5fa8;color:#fff}', '.ex-cam{padding:5px 0;border-top:1px solid #eceeed}', 'table{border-collapse:collapse;width:100%;margin:3px 0 6px}', 'th,td{text-align:left;vertical-align:top;padding:2px 5px;border-bottom:1px solid #eceeed;overflow-wrap:anywhere}', 'th{width:38%;color:#555;font-weight:600}', 'pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;margin:4px 0}'])) +
      X('#ex-modal', comum.concat(['h4{margin:12px 0 6px;font-size:14px}', '#exm-msg{min-height:18px;margin:6px 0;font-size:12.5px;color:#1f6f43}', '#exm-msg.erro{color:#b23b00}', '.ex-rol{overflow:auto}', 'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:5px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}', '.ex-url{overflow-wrap:anywhere;min-width:160px}', '.ex-ac{white-space:nowrap}', '.ex-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px 12px}', '.ex-form>label{display:flex;flex-direction:column;gap:3px;font-size:12px}', '.ex-form .ex-largo{grid-column:1/-1}', '.ex-form select,.ex-form input:not([type=checkbox]):not([type=radio]):not([type=color]){box-sizing:border-box;width:100%;padding:5px 7px;border:1px solid #c9cfcc;border-radius:5px;background:#fff;color:#222;font:inherit}', '.ex-form>.ex-marca{flex-direction:row;align-items:center}',
        '.ex-escolha{max-height:230px;overflow:auto;border:1px solid #d5dbd8;border-radius:6px;padding:4px 8px;margin:4px 0}', '.ex-escolha label{display:block;padding:3px 0;font-size:12.5px;overflow-wrap:anywhere}', '.ex-aviso{color:#8a5a00;font-size:11px}']));
    document.head.appendChild(st);
  },
};

/**
 * SGA — Camadas base do município (public/src/services/camadasBase.js)
 *
 * Ortofotos e mapas de fundo cadastrados pelo administrador (itens F063 e F064):
 *   • serviço de blocos (XYZ ou TMS), serviço WMS, ou arquivo GeoTIFF lido por partes direto da origem;
 *   • grupos: dentro de um grupo só uma camada fica ligada por vez (ou nenhuma);
 *   • limites geográficos (oeste, sul, leste, norte): fora deles nenhum bloco é pedido;
 *   • propriedades: faixa de zoom, opacidade, brilho, contraste e saturação (padrão do cadastro; cada usuário ajusta o seu);
 *   • qualquer usuário pode abrir um GeoTIFF do próprio computador (vale só nesta sessão; nada é enviado).
 * As camadas ficam logo acima do mapa de fundo e abaixo dos vetores; entram no comparador (cortina) e no PNG.
 * Quando o município escolheu a apresentação em pastas (F039; Luiziana nº 64, Treze de Maio nº 77), o painel mostra as camadas na árvore de pastas
 *   delas, em vez dos grupos; a regra de uma camada ligada por grupo continua. As pastas são montadas na janela "Camadas do município".
 * O servidor guarda só o endereço e as propriedades (server/routes/camadasBase.js); as imagens vêm da origem.
 * GeoTIFF: biblioteca geotiff.js (MIT), carregada só quando um arquivo é usado. Aceita graus (EPSG:4674/4326),
 * UTM sul (EPSG:31978 a 31985, 32718 a 32725) e Web Mercator (EPSG:3857), sem rotação. Arquivo grande precisa ter
 * visões reduzidas (overviews, como num COG); sem elas, só aparece com o mapa aproximado.
 */
window.CamadasBase = {
  PANE: 'sgaBaseMun', Z: 210, MAX_JANELA: 4e6, GRADE: 16,
  GEOTIFF_JS: 'https://unpkg.com/geotiff@2.1.3/dist-browser/geotiff.js', PROJ4_JS: 'https://unpkg.com/proj4@2.15.0/dist/proj4.js',
  MAX_ARQ_INTEIRO: 60 * 1024 * 1024, VAZIO: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
  AJ: { opacidade: [0.1, 1, 'Opacidade'], brilho: [0.4, 1.6, 'Brilho'], contraste: [0.4, 1.8, 'Contraste'], saturacao: [0, 2, 'Saturação'] },
  TIPOS: { xyz: 'Blocos XYZ', tms: 'Blocos TMS', wms: 'WMS', geotiff: 'GeoTIFF' },
  LOCAIS: 'Arquivos deste computador',
  _lista: [], _locais: [], _lig: {}, _est: { ativas: {}, aj: {} }, _admin: false, _habilitado: false, _seqLocal: 0,
  _pastas: null,       // { pastas, da: { id da camada: pasta } } quando o município apresenta as camadas em pastas
  _fechadas: {},       // pastas recolhidas no painel: id → true

  _C() { return window.CadastroMapa; },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c)) ? String(c) : null; },
  _script(url, nome) { return window[nome] ? Promise.resolve() : CamadasMapa._script(url, nome); },
  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _chave() { return 'sga_bases_mun_' + (this._ibge() || 'x'); },
  _guardar() { try { localStorage.setItem(this._chave(), JSON.stringify(this._est)); } catch (_) {} },
  _todas() { return this._lista.filter(c => c.ativo !== false).concat(this._locais); },
  _def(id) { return this._todas().find(c => String(c.id) === String(id)) || null; },
  _redesenhar() { if (window.CamadasMapa && CamadasMapa._painel) CamadasMapa._desenhar(); },
  _aviso(t) { if (window.FerramentasMapa && FerramentasMapa._aviso) FerramentasMapa._aviso(t); },

  /* ── início e carga ────────────────────────────────────────────────────── */
  async iniciar(m) {
    if (!m || this._map === m) return;
    this._map = m;
    if (!m.getPane(this.PANE)) { const pn = m.createPane(this.PANE); pn.style.zIndex = this.Z; pn.style.pointerEvents = 'none'; }
    try { const e = JSON.parse(localStorage.getItem(this._chave()) || 'null'); if (e && typeof e === 'object') this._est = { ativas: e.ativas || {}, aj: e.aj || {} }; } catch (_) {}
    m.on('zoomend', () => { const f = Object.keys(this._lig).filter(id => { const d = this._def(id); return d && this._foraDoZoom(d); }).join(','); if (f !== (this._foraAntes || '')) { this._foraAntes = f; this._redesenhar(); } });
    await this.carregar();
  },
  /** Lê as camadas do município e religa as que o usuário deixou ligadas. */
  async carregar() {
    const C = this._C(), ibge = this._ibge();
    this._lista = []; this._admin = false; this._habilitado = false;
    if (C && ibge && C._logado && C._logado()) {
      try {
        const r = await fetch(C._API + '/api/camadas-base/' + ibge, { headers: C._cab() });
        if (r.ok) { const j = await r.json(); this._lista = j.camadas || []; this._admin = !!j.admin; this._habilitado = true; this._grupoPadrao = j.grupo_padrao; this._maximo = j.maximo; }
      } catch (_) {}
    }
    // desliga o que saiu do cadastro e religa o que estava ligado
    Object.keys(this._lig).forEach(id => this._desligar(id));
    Object.keys(this._est.ativas).forEach(g => { const d = this._def(this._est.ativas[g]); if (d && d.grupo === g) this._ligar(d, true); else delete this._est.ativas[g]; });
    this._redesenhar();
    if (this._lista.length) await this.lerPastas();
  },
  /** o modo de apresentação do município e a árvore de pastas das camadas base; sem resposta (ou em lista simples), ficam os grupos */
  async lerPastas() {
    const C = this._C(), ibge = this._ibge(); let p = null;
    try { const r = await fetch(C._API + '/api/camadas/' + ibge + '/pastas?tipo=base', { headers: C._cab() }); p = await r.json(); } catch (_) {}
    if (ibge !== this._ibge()) return;
    if (p && Array.isArray(p.camadas)) {          // a ordem gravada pode ter mudado desde que a lista foi lida
      const pos = Object.fromEntries(p.camadas.map((c, i) => [c.id, i]));
      this._lista.sort((a, b) => pos[a.id] - pos[b.id]);
      this._lista.forEach(d => { if (this._lig[d.id]) this._lig[d.id].setZIndex(this._z(d)); });
    }
    this._pastas = p && p.modo === 'pastas' && Array.isArray(p.pastas) && Array.isArray(p.camadas) ? { pastas: p.pastas, da: Object.fromEntries(p.camadas.map(c => [c.id, c.pasta_id])) } : null;
    this._redesenhar();
  },
  recolher(id) { this._fechadas[id] = !this._fechadas[id]; this._redesenhar(); },
  grupos() {
    const g = [], por = {};
    this._todas().forEach(c => { if (!por[c.grupo]) { por[c.grupo] = { nome: c.grupo, camadas: [] }; g.push(por[c.grupo]); } por[c.grupo].camadas.push(c); });
    return g;
  },
  ativa(grupo) { const id = this._est.ativas[grupo]; return id != null && this._lig[id] ? this._def(id) : null; },

  /* ── criação das camadas ───────────────────────────────────────────────── */
  _limites(d) { return d.oeste != null && d.sul != null && d.leste != null && d.norte != null ? L.latLngBounds([d.sul, d.oeste], [d.norte, d.leste]) : null; },
  _opcoes(d, extra) {
    const o = { pane: this.PANE, minZoom: d.zoom_min != null ? d.zoom_min : 0, maxZoom: d.zoom_max != null ? d.zoom_max : 22, attribution: d.atribuicao ? this.esc(d.atribuicao) : '' };
    const b = this._limites(d); if (b) o.bounds = b;
    return Object.assign(o, extra || {});
  },
  /** Camada Leaflet de um cadastro. `extra` troca o plano e a opacidade (comparador). */
  criar(d, extra) {
    if (d.tipo === 'wms') return L.tileLayer.wms(d.url, this._opcoes(d, Object.assign({ layers: d.wms_camadas, format: d.wms_formato || 'image/jpeg', transparent: !!d.transparente, version: d.wms_versao || '1.1.1' }, extra)));
    if (d.tipo === 'geotiff') return this._camadaTiff(d, this._opcoes(d, extra));
    const o = this._opcoes(d, Object.assign({ tms: d.tipo === 'tms' }, extra));
    if (d.zoom_nativo_max != null) o.maxNativeZoom = Math.min(d.zoom_nativo_max, o.maxZoom);
    return L.tileLayer(d.url, o);
  },
  ROTULO_CMP: 'Município: ',
  nomesComparar() { return this._todas().map(c => this.ROTULO_CMP + c.nome); },
  criarPorNome(nome, extra) {
    if (String(nome || '').indexOf(this.ROTULO_CMP) !== 0) return null;
    const d = this._todas().find(c => c.nome === nome.slice(this.ROTULO_CMP.length));
    return d ? this.criar(d, extra) : null;
  },

  /* ── ligar, desligar e ajustar ─────────────────────────────────────────── */
  _ligar(d, quieto) {
    if (this._lig[d.id]) return;
    let l; try { l = this.criar(d); } catch (e) { if (!quieto) this._aviso('Não foi possível ligar “' + d.nome + '”: ' + e.message); return; }
    l.setZIndex(this._z(d));
    l.on('add', () => this._aplicar(d.id)); l.on('load', () => this._aplicar(d.id));
    l.addTo(this._map); this._lig[d.id] = l; this._aplicar(d.id);
  },
  /** a primeira da lista fica por cima (F040); os arquivos abertos do computador, por cima de todas */
  _z(d) { const n = this._lista.length, i = this._lista.indexOf(d); return i < 0 ? n + 1 + this._locais.indexOf(d) : n - i; },
  _desligar(id) { const l = this._lig[id]; if (l) { this._map.removeLayer(l); delete this._lig[id]; } },
  /** Liga uma camada do grupo (as demais do grupo saem) ou, com id vazio, deixa o grupo sem nenhuma. */
  ativar(grupo, id) {
    const antes = this._est.ativas[grupo];
    if (antes != null) this._desligar(antes);
    const d = id === '' || id == null ? null : this._def(id);
    if (d && d.grupo === grupo) { this._est.ativas[grupo] = d.id; this._ligar(d); } else delete this._est.ativas[grupo];
    this._guardar(); this._redesenhar();
  },
  /* a pasta inteira de uma vez (F041; Luiziana nº 70): como só uma camada por grupo fica ligada, a pasta está toda visível quando cada grupo que há nela
     (e nas subpastas) tem uma das camadas dela ligada */
  _naPasta(pid) { return ArvoreOrdem.dentro({ pastas: this._pastas.pastas, da: this._pastas.da, camadas: this._lista }, pid); },
  /** [grupos com uma camada da pasta ligada, grupos que há na pasta] */
  _partePasta(pid) {
    const cs = this._naPasta(pid);
    return [cs.filter(c => this._lig[c.id]).length, new Set(cs.map(c => c.grupo)).size];
  },
  /** liga a primeira camada de cada grupo que ainda não tem uma da pasta, ou desliga todas as da pasta */
  ligarPasta(pid, ligar) {
    const cs = this._naPasta(pid), tem = c => cs.some(x => x.grupo === c.grupo && this._lig[x.id]);
    cs.forEach(c => { if (!ligar || !tem(c)) this.ativar(c.grupo, ligar ? c.id : ''); });
  },
  /** depois de pintar o painel: o estado das caixas das pastas, que não cabe no HTML */
  marcarPastas(painel) { painel.querySelectorAll('[data-cb-parte]').forEach(e => { const [n, t] = e.dataset.cbParte.split(',').map(Number); ArvoreOrdem.marcarCaixa(e.querySelector('[data-cb-mpasta]'), n, t); }); },
  /** Ajustes em vigor: os do usuário sobre os padrões do cadastro. */
  ajustes(id) {
    const d = this._def(id) || {}, u = this._est.aj[id] || {}, o = {};
    Object.keys(this.AJ).forEach(k => { o[k] = u[k] != null ? u[k] : (d[k] != null ? +d[k] : 1); });
    return o;
  },
  ajustar(id, k, v) {
    if (!this.AJ[k]) return;
    const n = Math.max(this.AJ[k][0], Math.min(this.AJ[k][1], +v)); if (!Number.isFinite(n)) return;
    (this._est.aj[id] = this._est.aj[id] || {})[k] = n; this._guardar(); this._aplicar(id); this._avisarMudanca(id);
  },
  padrao(id) { delete this._est.aj[id]; this._guardar(); this._aplicar(id); this._redesenhar(); this._avisarMudanca(id); },
  /** F008: os ajustes de cada usuário são gravados no servidor com os estilos do mapa (CamadasMapa, /api/estilos, "cb:<id>") */
  _avisarMudanca(id) { if (window.CamadasMapa && CamadasMapa._mudouBase) CamadasMapa._mudouBase(id); },
  /** os ajustes gravados no servidor substituem os das camadas do município guardados neste navegador (os de arquivos deste
   *  computador ficam); `manter` = ids mudados nesta tela antes da resposta do servidor, que valem como estão */
  receberAjustes(aj, manter) {
    Object.keys(this._est.aj).forEach(id => { if (/^[1-9][0-9]*$/.test(id) && !(manter && manter.has(id))) delete this._est.aj[id]; });
    Object.keys(aj || {}).forEach(id => { if (!(manter && manter.has(id))) this._est.aj[id] = Object.assign({}, aj[id]); });
    this._guardar();
    Object.keys(this._lig).forEach(id => this._aplicar(id));
    this._redesenhar();
  },
  _aplicar(id) {
    const l = this._lig[id], el = l && l.getContainer && l.getContainer(); if (!el) return;
    const a = this.ajustes(id);
    if (l.options.opacity !== a.opacidade) l.setOpacity(a.opacidade);      // pelo Leaflet: ele regrava a opacidade do plano a cada bloco que chega
    el.style.filter = [a.brilho !== 1 ? 'brightness(' + a.brilho + ')' : '', a.contraste !== 1 ? 'contrast(' + a.contraste + ')' : '', a.saturacao !== 1 ? 'saturate(' + a.saturacao + ')' : ''].filter(Boolean).join(' ');
  },
  enquadrar(id) {
    const d = this._def(id); if (!d) return;
    const b = this._limites(d);
    if (b) return this._map.fitBounds(b, { maxZoom: Math.min(d.zoom_max != null ? d.zoom_max : 22, 19) });
    if (d.tipo === 'geotiff') this._tiff(d).then(T => this._map.fitBounds(L.latLngBounds([T.geo[1], T.geo[0]], [T.geo[3], T.geo[2]]))).catch(e => this._aviso(e.message));
  },
  _foraDoZoom(d) { const z = this._map.getZoom(); return z < (d.zoom_min != null ? d.zoom_min : 0) || z > (d.zoom_max != null ? d.zoom_max : 22); },

  /* ── GeoTIFF: leitura por partes e desenho em blocos ───────────────────── */
  _tiff(d) {
    if (d._t) return d._t;
    const p = (async () => {
      await this._script(this.GEOTIFF_JS, 'GeoTIFF');
      let tiff;
      if (d.arquivo) tiff = await GeoTIFF.fromBlob(d.arquivo);
      else {
        try { tiff = await GeoTIFF.fromUrl(d.url, { allowFullFile: false }); await tiff.getImage(0); }
        catch (e) {
          let tam = null, ok = false; try { const h = await fetch(d.url, { method: 'HEAD' }); ok = h.ok; tam = Number(h.headers.get('content-length')) || null; } catch (_) {}
          if (!ok) throw new Error('não foi possível abrir o arquivo (endereço fora do ar ou sem permissão de leitura pelo navegador, CORS)');
          if (!(tam && tam <= this.MAX_ARQ_INTEIRO)) throw new Error('a origem do arquivo não aceita leitura por partes (Range) e o arquivo é grande demais para baixar inteiro');
          tiff = await GeoTIFF.fromUrl(d.url, { allowFullFile: true });
        }
      }
      let im; try { im = await tiff.getImage(0); } catch (e) { throw new Error('o arquivo não é um GeoTIFF legível'); }
      const fd = im.fileDirectory || {}, gk = im.getGeoKeys() || {};
      if (!fd.ModelPixelScale || !fd.ModelTiepoint) throw new Error('o arquivo não traz georreferenciamento simples (origem e tamanho do ponto); arquivos com rotação não são aceitos');
      const org = im.getOrigin(), res = im.getResolution(), geo = gk.GTModelTypeGeoKey === 2, epsg = geo ? gk.GeographicTypeGeoKey : gk.ProjectedCSTypeGeoKey;
      let crs, fuso = null;
      if (geo && (epsg === 4674 || epsg === 4326)) crs = 'geo';
      else if (!geo && epsg === 3857) crs = 'merc';
      else if (!geo && epsg >= 31978 && epsg <= 31985) { crs = 'utm'; fuso = epsg - 31960; }
      else if (!geo && epsg >= 32718 && epsg <= 32725) { crs = 'utm'; fuso = epsg - 32700; }
      else throw new Error('sistema de referência do arquivo não aceito (' + (epsg ? 'EPSG:' + epsg : 'não informado') + '); use graus (EPSG:4674 ou 4326), UTM sul SIRGAS 2000 (EPSG:31978 a 31985) ou WGS 84 (EPSG:32718 a 32725), ou Web Mercator (EPSG:3857)');
      let tr = null;
      if (crs === 'utm') { await this._script(this.PROJ4_JS, 'proj4'); tr = window.proj4('EPSG:4326', '+proj=utm +zone=' + fuso + ' +south +ellps=GRS80 +units=m +no_defs'); }
      const W = im.getWidth(), H = im.getHeight(), rx = Math.abs(res[0]), ry = Math.abs(res[1]), ponto = gk.GTRasterTypeGeoKey === 2;
      if (!(rx > 0 && ry > 0 && W > 1 && H > 1)) throw new Error('tamanho do ponto ou dimensões do arquivo inválidos');
      const bandas = im.getSamplesPerPixel(), bits = fd.BitsPerSample ? fd.BitsPerSample[0] : 8, fmt = fd.SampleFormat ? fd.SampleFormat[0] : 1;
      if (bits !== 8 || fmt !== 1) throw new Error('o arquivo não é uma imagem de 8 bits por banda (parece um modelo de elevação ou imagem de 16 bits); para modelos de elevação use “Cota / desnível”');
      const x0 = org[0] - (ponto ? rx / 2 : 0), y1 = org[1] + (ponto ? ry / 2 : 0), lim = [x0, y1 - H * ry, x0 + W * rx, y1];
      // visões reduzidas (overviews): páginas seguintes do arquivo, menores, sem máscara
      const n = await tiff.getImageCount(), ims = [{ im, w: W, h: H, f: 1 }];
      for (let i = 1; i < n && i < 16; i++) { try { const o = await tiff.getImage(i), fo = o.fileDirectory || {}; if ((fo.NewSubfileType & 4) || o.getSamplesPerPixel() !== bandas) continue;
        const w = o.getWidth(), h = o.getHeight(); if (w < W && Math.abs(W / w - H / h) < 0.05 * (W / w)) ims.push({ im: o, w, h, f: W / w }); } catch (_) {} }
      ims.sort((a, b) => a.f - b.f);
      const paraGeo = (x, y) => crs === 'geo' ? [x, y] : crs === 'merc' ? [x / 6378137 * 180 / Math.PI, (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI] : tr.inverse([x, y]);
      const cantos = [paraGeo(lim[0], lim[1]), paraGeo(lim[2], lim[1]), paraGeo(lim[2], lim[3]), paraGeo(lim[0], lim[3])];
      const nd = im.getGDALNoData();
      const T = { tiff, ims, W, H, rx, ry, x0, y1, crs, tr, epsg, bandas, visoes: ims.length - 1, nodata: nd == null || Number.isNaN(nd) ? null : nd,
        geo: [Math.min(...cantos.map(c => c[0])), Math.min(...cantos.map(c => c[1])), Math.max(...cantos.map(c => c[0])), Math.max(...cantos.map(c => c[1]))] };
      d._info = T; return T;
    })();
    d._t = p; p.catch(() => { if (d._t === p) d._t = null; });
    return p;
  },
  /** Coordenadas do arquivo de um ponto em metros Web Mercator. */
  _doMercator(T, mx, my) {
    if (T.crs === 'merc') return [mx, my];
    const lon = mx / 6378137 * 180 / Math.PI, lat = (2 * Math.atan(Math.exp(my / 6378137)) - Math.PI / 2) * 180 / Math.PI;
    return T.crs === 'geo' ? [lon, lat] : T.tr.forward([lon, lat]);
  },
  /** Desenha um bloco do mapa a partir do arquivo. Devolve um endereço de imagem (blob) ou null quando o bloco fica fora do arquivo. */
  async _bloco(d, coords, n) {
    const T = await this._tiff(d), G = this.GRADE, tot = 2 * Math.PI * 6378137, lado = tot / Math.pow(2, coords.z), mx0 = coords.x * lado - tot / 2, my1 = tot / 2 - coords.y * lado;
    // grade de pontos do bloco em coordenadas de ponto (pixel) do arquivo; entre os nós a posição é interpolada
    const gx = new Float64Array((G + 1) * (G + 1)), gy = new Float64Array((G + 1) * (G + 1));
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) {
      const c = this._doMercator(T, mx0 + i / G * lado, my1 - j / G * lado), px = (c[0] - T.x0) / T.rx, py = (T.y1 - c[1]) / T.ry, k = j * (G + 1) + i;
      gx[k] = px; gy[k] = py; if (px < minx) minx = px; if (px > maxx) maxx = px; if (py < miny) miny = py; if (py > maxy) maxy = py;
    }
    if (!(maxx > 0 && minx < T.W && maxy > 0 && miny < T.H)) return null;
    // visão reduzida mais leve que ainda dá pelo menos um ponto do arquivo por ponto da tela
    const razao = Math.max((maxx - minx) / n, (maxy - miny) / n);
    let V = T.ims[0]; for (const v of T.ims) if (v.f <= razao * 1.001) V = v;
    const wx0 = Math.max(0, Math.floor(minx / V.f)), wy0 = Math.max(0, Math.floor(miny / V.f)), wx1 = Math.min(V.w, Math.ceil(maxx / V.f) + 1), wy1 = Math.min(V.h, Math.ceil(maxy / V.f) + 1);
    const ww = wx1 - wx0, wh = wy1 - wy0; if (ww <= 0 || wh <= 0) return null;
    if (ww * wh > this.MAX_JANELA) { const e = new Error('o arquivo não tem visões reduzidas (overviews): aproxime o mapa para vê-lo'); e.semVisoes = true; throw e; }
    const fx = T.W / V.w, fy = T.H / V.h;
    const dados = await V.im.readRGB({ window: [wx0, wy0, wx1, wy1], interleave: true, enableAlpha: true });
    const canais = Math.round(dados.length / (ww * wh)); if (canais !== 3 && canais !== 4) throw new Error('formato de cores do arquivo não reconhecido');
    const cv = document.createElement('canvas'); cv.width = cv.height = n;
    const cx = cv.getContext('2d'), img = cx.createImageData(n, n), o = img.data, nd = T.nodata; let algum = false;
    for (let v = 0; v < n; v++) {
      const tj = (v + 0.5) / n * G, j = Math.min(G - 1, Math.floor(tj)), b = tj - j;
      for (let u = 0; u < n; u++) {
        const ti = (u + 0.5) / n * G, i = Math.min(G - 1, Math.floor(ti)), a = ti - i, k = j * (G + 1) + i;
        const px = (gx[k] * (1 - a) + gx[k + 1] * a) * (1 - b) + (gx[k + G + 1] * (1 - a) + gx[k + G + 2] * a) * b;
        const py = (gy[k] * (1 - a) + gy[k + 1] * a) * (1 - b) + (gy[k + G + 1] * (1 - a) + gy[k + G + 2] * a) * b;
        if (px < 0 || py < 0 || px >= T.W || py >= T.H) continue;
        const sx = Math.floor(px / fx) - wx0, sy = Math.floor(py / fy) - wy0; if (sx < 0 || sy < 0 || sx >= ww || sy >= wh) continue;
        const q = (sy * ww + sx) * canais, r = dados[q], g = dados[q + 1], bl = dados[q + 2], al = canais === 4 ? dados[q + 3] : 255;
        if (al === 0 || (nd != null && r === nd && g === nd && bl === nd)) continue;
        const z = (v * n + u) * 4; o[z] = r; o[z + 1] = g; o[z + 2] = bl; o[z + 3] = al; algum = true;
      }
    }
    if (!algum) return null;
    cx.putImageData(img, 0, 0);
    return await new Promise(ok => cv.toBlob(bl => ok(bl ? URL.createObjectURL(bl) : null), 'image/png'));
  },
  _camadaTiff(d, opcoes) {
    const self = this;
    const Cam = L.GridLayer.extend({
      createTile(coords, done) {
        const t = document.createElement('img'); t.alt = ''; t.setAttribute('role', 'presentation');
        self._bloco(d, coords, this.getTileSize().x).then(url => {
          if (url && (d._semVisoes || d._erro)) { d._semVisoes = false; d._erro = null; self._redesenhar(); }
          t.onload = () => done(null, t); t.onerror = () => done(new Error('bloco'), t);
          if (url) { t._blob = url; t.src = url; } else t.src = self.VAZIO;
        }).catch(e => {
          if (e.semVisoes) { if (!d._semVisoes) { d._semVisoes = true; self._aviso('“' + d.nome + '”: ' + e.message); self._redesenhar(); } }
          else if (d._erro !== e.message) { d._erro = e.message; self._aviso('“' + d.nome + '”: ' + e.message); self._redesenhar(); console.warn('[camada base]', e); }
          t.src = self.VAZIO; done(e, t);
        });
        return t;
      },
    });
    const l = new Cam(Object.assign({ tileSize: 256, updateWhenZooming: false, keepBuffer: 1 }, opcoes));
    l.on('tileunload', e => { if (e.tile && e.tile._blob) { URL.revokeObjectURL(e.tile._blob); e.tile._blob = null; } });
    return l;
  },
  /** Abre um GeoTIFF do computador como camada (só nesta sessão; nada é enviado ao servidor). */
  abrirArquivo() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.tif,.tiff,image/tiff'; inp.id = 'cb-file'; inp.style.display = 'none'; document.body.appendChild(inp);
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
      const d = { id: 'local' + (++this._seqLocal), nome: f.name.slice(0, 80), grupo: this.LOCAIS, tipo: 'geotiff', arquivo: f, local: true, zoom_min: 0, zoom_max: 22 };
      try { const T = await this._tiff(d); this._locais.push(d); this.ativar(this.LOCAIS, d.id); this._map.fitBounds(L.latLngBounds([T.geo[1], T.geo[0]], [T.geo[3], T.geo[2]])); this._aviso('“' + d.nome + '” aberto só neste computador'); }
      catch (e) { this._aviso('Não foi possível abrir o arquivo: ' + e.message); this._redesenhar(); }
    };
    inp.click(); return inp;
  },
  fecharArquivo(id) {
    if (this._est.ativas[this.LOCAIS] === id) { this._desligar(id); delete this._est.ativas[this.LOCAIS]; this._guardar(); }
    this._locais = this._locais.filter(c => c.id !== id); this._redesenhar();
  },

  /* ── bloco no painel "Camadas e estilos" ───────────────────────────────── */
  htmlPainel() {
    const E = x => this.esc(x), gs = this.grupos();
    const q = v => E(JSON.stringify(String(v)));
    const reg = (id, k, v) => '<label>' + this.AJ[k][2] + ' <input type="range" data-cb-aj="' + k + '" min="' + this.AJ[k][0] + '" max="' + this.AJ[k][1] + '" step="0.05" value="' + v +
      '" oninput="CamadasBase.ajustar(' + q(id) + ',\'' + k + '\',this.value)" style="width:150px"></label>';
    // a linha de uma camada: o botão de escolha do grupo (nomeR) ou, na árvore de pastas, uma caixa de marcar, com o nome do grupo ao lado
    const linha = (c, lig, nomeR) => '<label style="justify-content:flex-start" title="' + E(c.atribuicao || '') + '"><input type="' + (nomeR ? 'radio" name="' + nomeR : 'checkbox') + '" data-cb-id="' + E(c.id) + '" ' + (lig ? 'checked' : '') +
          ' onchange="CamadasBase.ativar(' + q(c.grupo) + ',this.checked?' + q(c.id) + ':\'\')"> <span class="cb-nome">' +
          E(c.nome) + '</span> <span class="cb-tipo">' + this.TIPOS[c.tipo] + '</span>' + (nomeR ? '' : ' <span class="cb-tipo cb-grupo" title="Uma camada ligada por vez em cada grupo">' + E(c.grupo) + '</span>') +
          (lig && this._foraDoZoom(c) ? ' <span class="cb-fora">fora da faixa de zoom (' + c.zoom_min + ' a ' + c.zoom_max + ')</span>' : '') +
          (lig && c._semVisoes ? ' <span class="cb-fora">sem visões reduzidas: aproxime o mapa</span>' : '') + (lig && c._erro ? ' <span class="cb-fora">' + E(c._erro) + '</span>' : '') +
          (c.local ? ' <button class="cm-b" title="Fechar o arquivo" onclick="CamadasBase.fecharArquivo(' + q(c.id) + ')">✕</button>' : '') + '</label>';
    const ajustes = at => { const a = this.ajustes(at.id);
      return '<div class="cb-aj">' + Object.keys(this.AJ).map(k => reg(at.id, k, a[k])).join('') +
          '<button class="cm-b" onclick="CamadasBase.padrao(' + q(at.id) + ')">Voltar ao padrão</button> ' +
          (this._limites(at) || at.tipo === 'geotiff' ? '<button class="cm-b" onclick="CamadasBase.enquadrar(' + q(at.id) + ')">Enquadrar</button>' : '') + '</div>'; };
    const grupo = g => {
      const at = this.ativa(g.nome), nomeR = 'cb-g-' + gs.indexOf(g);
      return '<div class="cm-caixa" data-cb-grupo="' + E(g.nome) + '"><b>' + E(g.nome) + '</b>' +
        '<label style="justify-content:flex-start"><input type="radio" name="' + nomeR + '" data-cb-id="" ' + (at ? '' : 'checked') + ' onchange="CamadasBase.ativar(' + q(g.nome) + ',\'\')"> <i>nenhuma</i></label>' +
        g.camadas.map(c => linha(c, !!at && at.id === c.id, nomeR)).join('') + (at ? ajustes(at) : '') + '</div>';
    };
    // em pastas: cada pasta que leva a uma camada, as subpastas dela e depois as camadas; no fim, as camadas sem pasta
    const arvore = () => {
      const P = this._pastas, cs = gs.filter(g => g.nome !== this.LOCAIS).flatMap(g => g.camadas), dentro = id => cs.filter(c => (P.da[c.id] || null) === id);
      const tem = p => dentro(p.id).length > 0 || P.pastas.some(f => f.pai_id === p.id && tem(f));
      const camada = c => { const at = this.ativa(c.grupo), lig = !!at && at.id === c.id; return '<div data-cb-arv="' + c.id + '">' + linha(c, lig, null) + (lig ? ajustes(c) : '') + '</div>'; };
      const desce = pai => P.pastas.filter(p => p.pai_id === pai && tem(p)).map(p => { const n = dentro(p.id).length, fechada = this._fechadas[p.id];
        return '<div data-cb-pasta="' + p.id + '"><button class="cm-b" title="Recolher ou abrir a pasta" onclick="CamadasBase.recolher(' + p.id + ')">' + (fechada ? '▸' : '▾') + '</button> <span data-cb-parte="' + this._partePasta(p.id).join() + '">' + ArvoreOrdem.caixa('onchange="CamadasBase.ligarPasta(' + p.id + ',this.checked)" data-cb-mpasta', p.id, E(p.nome)) + ' 📁 <b>' + E(p.nome) + '</b>' + ArvoreOrdem.parte + '</span> <span class="cb-n">' +
          (n ? n + (n === 1 ? ' camada' : ' camadas') : 'sem camadas') + '</span></div>' + (fechada ? '' : '<div class="cb-dentro">' + desce(p.id) + dentro(p.id).map(camada).join('') + '</div>'); }).join('');
      return '<div class="cm-caixa">' + desce(null) + dentro(null).map(camada).join('') + '</div>' + gs.filter(g => g.nome === this.LOCAIS).map(grupo).join('');
    };
    return '<h4>Imagens e mapas do município</h4>' +
      (gs.length ? (this._pastas ? arvore() : gs.map(grupo).join('')) : '<div class="cm-nota">' + (this._habilitado ? 'Nenhuma camada base cadastrada para este município.' : 'Camadas base do município: entre com o seu usuário para ver as cadastradas.') + '</div>') +
      '<div class="cm-nota">Em cada grupo, uma camada por vez. Elas ficam sobre o mapa de fundo e sob os vetores.</div>' +
      '<button class="cm-b" id="cb-abrir" onclick="CamadasBase.abrirArquivo()" title="Mostra um GeoTIFF do seu computador como imagem de fundo; vale só nesta sessão e nada é enviado">📁 Abrir GeoTIFF do computador</button> ' +
      (this._admin ? '<button class="cm-b" id="cb-gerenciar" onclick="CamadasBase.gerenciar()">⚙ Gerenciar camadas base</button> <button class="cm-b" id="cb-raster" onclick="RastersMunicipio.abrir()" title="Envia para o servidor uma imagem TIFF georreferenciada, em partes, com retomada se a conexão cair">⬆ Enviar TIFF do município</button>' : '') +
      '<style>.cb-tipo{font-size:10px;border:1px solid #c9cfcc;border-radius:8px;padding:0 5px;color:#555}.cb-fora{font-size:10.5px;color:#8f2f00}.cb-n{font-size:10.5px;color:#666}.cb-dentro{margin-left:18px}.cb-aj{margin-top:4px;padding-top:4px;border-top:1px dashed #d5dbd8}</style>';
  },

  /* ── administração ─────────────────────────────────────────────────────── */
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(C._API + '/api/camadas-base/' + this._ibge() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error((j && j.erro) || ('falha ' + r.status)), { status: r.status });
    return j;
  },
  /** Confere se a camada responde: um bloco no centro dos limites (ou da vista), ou a leitura do cabeçalho do arquivo. */
  async testar(d) {
    if (d.tipo === 'geotiff') {
      const T = await this._tiff(Object.assign({}, d, { _t: null }));
      return { ok: true, texto: 'Arquivo lido: ' + T.W + ' × ' + T.H + ' pontos, ' + T.bandas + ' banda(s), EPSG:' + T.epsg + ', ' + (T.visoes ? T.visoes + ' visão(ões) reduzida(s)' : 'SEM visões reduzidas (só aparece com o mapa aproximado)') + '.', geo: T.geo };
    }
    const b = this._limites(d), c = b ? b.getCenter() : this._map.getCenter();
    const z = Math.max(d.zoom_min || 0, Math.min(d.zoom_nativo_max != null ? d.zoom_nativo_max : (d.zoom_max != null ? d.zoom_max : 22), Math.max(this._map.getZoom(), 12)));
    const url = this.enderecoDoBloco(d, c, z);
    const ok = await new Promise(fim => { const im = new Image(); const t = setTimeout(() => fim(false), 12000);
      im.onload = () => { clearTimeout(t); fim(im.naturalWidth > 0); }; im.onerror = () => { clearTimeout(t); fim(false); }; im.src = url; });
    return { ok, url, texto: ok ? 'O serviço respondeu com uma imagem (bloco do zoom ' + z + ').' : 'O serviço NÃO devolveu imagem para o bloco testado (zoom ' + z + ', centro ' + (b ? 'dos limites' : 'da vista') + '). Confira o endereço, a faixa de zoom e os limites.' };
  },
  /** Endereço da imagem do bloco que contém o ponto, no zoom dado (blocos XYZ/TMS ou pedido GetMap do WMS). */
  enderecoDoBloco(d, latlng, z) {
    const n = Math.pow(2, z), x = Math.floor((latlng.lng + 180) / 360 * n), r = latlng.lat * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    if (d.tipo !== 'wms') return d.url.replace(/\{s\}/g, 'a').replace(/\{z\}/g, z).replace(/\{x\}/g, x).replace(/\{y\}/g, d.tipo === 'tms' ? n - 1 - y : y);
    const tot = 2 * Math.PI * 6378137, lado = tot / n, x0 = x * lado - tot / 2, y1 = tot / 2 - y * lado, v = d.wms_versao || '1.1.1';
    return d.url + (d.url.indexOf('?') < 0 ? '?' : (/[?&]$/.test(d.url) ? '' : '&')) + 'service=WMS&request=GetMap&version=' + v + '&layers=' + encodeURIComponent(d.wms_camadas || '') + '&styles=&format=' +
      encodeURIComponent(d.wms_formato || (d.transparente ? 'image/png' : 'image/jpeg')) + '&transparent=' + (d.transparente ? 'true' : 'false') + '&width=256&height=256&' + (v === '1.3.0' ? 'crs' : 'srs') + '=EPSG%3A3857&bbox=' +
      [x0, y1 - lado, x0 + lado, y1].map(k => k.toFixed(3)).join(',');
  },
  async gerenciar(aviso, editar) {
    const C = this._C(), E = x => this.esc(x); if (window.RelevoMapa && RelevoMapa._css) RelevoMapa._css();
    let d = document.getElementById('cb-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'cb-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Camadas base do município (ortofotos e mapas de fundo)</b><span style="flex:1"></span><button class="cdt-b" id="cbm-fechar">Fechar</button></div><div class="cdt-folha" id="cbm-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    const folha = d.querySelector('#cbm-folha');
    d.querySelector('#cbm-fechar').onclick = () => { d.remove(); this._redesenhar(); };
    await this.carregar();
    if (!this._habilitado || !this._admin) { folha.innerHTML = '<div class="cdt-aviso">' + (this._habilitado ? 'Só o administrador gerencia as camadas base.' : 'As camadas base do município ainda não foram habilitadas neste ambiente.') + '</div>'; return; }
    const e = editar === 'nova' ? {} : (editar != null ? this._lista.find(c => c.id === editar) : null);
    const lim = c => c.oeste != null ? [c.oeste, c.sul, c.leste, c.norte].map(v => (+v).toFixed(4)).join(' · ') : 'sem limite';
    const tabela = this._lista.length
      ? '<table class="rl-lista" id="cbm-lista"><thead><tr><th>Nome</th><th>Grupo</th><th>Tipo</th><th>Endereço</th><th>Limites (O · S · L · N)</th><th>Zoom</th><th>Situação</th><th></th></tr></thead><tbody>' +
        this._lista.map(c => '<tr data-id="' + c.id + '"><td><b>' + E(c.nome) + '</b>' + (c.observacao ? '<div style="color:#666">' + E(c.observacao) + '</div>' : '') + '</td><td>' + E(c.grupo) + '</td><td>' + this.TIPOS[c.tipo] +
          (c.tipo === 'wms' ? '<div style="color:#666">' + E(c.wms_camadas) + '</div>' : '') + '</td><td style="word-break:break-all;max-width:260px">' + E(c.url) + '</td><td>' + lim(c) + '</td><td>' + c.zoom_min + ' a ' + c.zoom_max + '</td><td>' +
          (c.ativo ? 'ativa' : '<span style="color:#8f2f00">desativada</span>') + '</td><td style="white-space:nowrap"><button class="cdt-b" data-alt="' + c.id + '">Alterar</button> <button class="cdt-b" data-exc="' + c.id + '">Excluir</button></td></tr>').join('') + '</tbody></table>'
      : '<div class="cdt-nota">Nenhuma camada base cadastrada.</div>';
    const v = (k, pad) => E(e && e[k] != null ? e[k] : (pad != null ? pad : ''));
    const sel = (id, ops, at) => '<select id="' + id + '">' + ops.map(o => '<option value="' + E(o[0]) + '"' + (String(at) === String(o[0]) ? ' selected' : '') + '>' + E(o[1]) + '</option>').join('') + '</select>';
    const grupos = [...new Set(this._lista.map(c => c.grupo).concat([this._grupoPadrao || 'Imagens do município']))];
    const form = e ? '<h3 style="margin:14px 0 6px">' + (e.id ? 'Alterar “' + E(e.nome) + '”' : 'Nova camada base') + '</h3><div class="rl-form" id="cbm-form">' +
      '<label>Nome <input id="cbm-nome" maxlength="80" value="' + v('nome') + '" placeholder="ex.: Ortofoto 2024"></label>' +
      '<label>Grupo (uma camada ligada por grupo) <input id="cbm-grupo" maxlength="60" list="cbm-grupos" value="' + v('grupo', this._grupoPadrao) + '"><datalist id="cbm-grupos">' + grupos.map(g => '<option value="' + E(g) + '">').join('') + '</datalist></label>' +
      '<label>Tipo ' + sel('cbm-tipo', [['xyz', 'Serviço de blocos XYZ ({z}/{x}/{y})'], ['tms', 'Serviço de blocos TMS (y de baixo para cima)'], ['wms', 'Serviço WMS'], ['geotiff', 'Arquivo GeoTIFF (endereço do arquivo)']], e.tipo || 'xyz') + '</label>' +
      '<label style="grid-column:1/-1">Endereço (https) <input id="cbm-url" maxlength="600" value="' + v('url') + '" placeholder="https://…"></label>' +
      '<label data-so="wms">Camada(s) WMS, separadas por vírgula <input id="cbm-wcam" maxlength="300" value="' + v('wms_camadas') + '"></label>' +
      '<label data-so="wms">Formato WMS ' + sel('cbm-wfmt', [['', 'automático'], ['image/jpeg', 'image/jpeg'], ['image/png', 'image/png']], e.wms_formato || '') + '</label>' +
      '<label data-so="wms">Versão WMS ' + sel('cbm-wver', [['1.1.1', '1.1.1'], ['1.3.0', '1.3.0']], e.wms_versao || '1.1.1') + '</label>' +
      '<label data-so="wms" style="flex-direction:row;align-items:center"><input type="checkbox" id="cbm-transp" ' + (e.transparente ? 'checked' : '') + '> Fundo transparente</label>' +
      '<label>Limite oeste (longitude) <input id="cbm-oeste" inputmode="decimal" value="' + v('oeste') + '"></label><label>Limite sul (latitude) <input id="cbm-sul" inputmode="decimal" value="' + v('sul') + '"></label>' +
      '<label>Limite leste (longitude) <input id="cbm-leste" inputmode="decimal" value="' + v('leste') + '"></label><label>Limite norte (latitude) <input id="cbm-norte" inputmode="decimal" value="' + v('norte') + '"></label>' +
      '<label>Zoom mínimo <input id="cbm-zmin" type="number" min="0" max="24" value="' + v('zoom_min', 0) + '"></label><label>Zoom máximo <input id="cbm-zmax" type="number" min="0" max="24" value="' + v('zoom_max', 22) + '"></label>' +
      '<label data-so="xyz tms">Maior zoom que o serviço tem (acima dele a imagem é ampliada) <input id="cbm-znat" type="number" min="0" max="24" value="' + v('zoom_nativo_max') + '"></label>' +
      Object.keys(this.AJ).map(k => '<label>' + this.AJ[k][2] + ' padrão (' + this.AJ[k][0] + ' a ' + this.AJ[k][1] + ') <input id="cbm-' + k + '" type="number" step="0.05" min="' + this.AJ[k][0] + '" max="' + this.AJ[k][1] + '" value="' + v(k, 1) + '"></label>').join('') +
      '<label>Crédito da imagem (aparece no mapa) <input id="cbm-atr" maxlength="200" value="' + v('atribuicao') + '"></label>' +
      '<label>Ordem na lista (0 a 999) <input id="cbm-ordem" type="number" min="0" max="999" value="' + v('ordem', 0) + '"></label>' +
      '<label style="grid-column:1/-1">Observação (só o administrador vê) <input id="cbm-obs" maxlength="500" value="' + v('observacao') + '"></label>' +
      '<label style="flex-direction:row;align-items:center"><input type="checkbox" id="cbm-ativo" ' + (e.ativo === false ? '' : 'checked') + '> Ativa (aparece para os usuários)</label></div>' +
      '<div class="cdt-nota">Limites: fora deles o sistema não pede imagem nenhuma à origem. Deixe os quatro em branco para não limitar.</div>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="cbm-vista">Usar a vista atual do mapa como limites</button><button class="cdt-b" id="cbm-testar">Testar</button><button class="cdt-b cdt-pri" id="cbm-gravar">Gravar</button><button class="cdt-b" id="cbm-cancelar">Cancelar</button></div>'
      : '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cbm-nova"' + (this._lista.length >= (this._maximo || 40) ? ' disabled title="Limite de camadas atingido"' : '') + '>Nova camada base</button></div>';
    folha.innerHTML = '<style>#cb-modal .rl-msg{font-size:12px;color:#1f6f43;min-height:15px;margin:4px 0}#cb-modal .rl-msg.erro{color:#b23b00}</style><div class="cdt-nota">O sistema guarda só o endereço e as propriedades de cada camada; as imagens são buscadas pelo navegador de cada usuário direto na origem. O endereço fica visível para os usuários logados: não use endereço com chave ou senha.</div>' +
      '<div class="rl-msg' + (aviso && aviso.erro ? ' erro' : '') + '" id="cbm-msg">' + E(aviso ? (aviso.texto || aviso) : '') + '</div>' + tabela + form;
    const msg = (t, erro) => { const m = folha.querySelector('#cbm-msg'); m.textContent = t; m.className = 'rl-msg' + (erro ? ' erro' : ''); };
    const g = id => folha.querySelector('#' + id);
    folha.querySelectorAll('[data-alt]').forEach(b => { b.onclick = () => this.gerenciar(null, +b.dataset.alt); });
    folha.querySelectorAll('[data-exc]').forEach(b => { b.onclick = async () => { const c = this._lista.find(x => x.id === +b.dataset.exc);
      if (!window.confirm('Excluir a camada base “' + c.nome + '”? Os usuários deixam de vê-la.')) return;
      try { await this._req('DELETE', '/' + c.id); this.gerenciar('Camada “' + c.nome + '” excluída.'); } catch (er) { msg(er.message.charAt(0).toUpperCase() + er.message.slice(1) + '.', true); } }; });
    if (g('cbm-nova')) g('cbm-nova').onclick = () => this.gerenciar(null, 'nova');
    if (!e) return;
    const porTipo = () => { const t = g('cbm-tipo').value; folha.querySelectorAll('[data-so]').forEach(l => { l.style.display = l.dataset.so.split(' ').includes(t) ? '' : 'none'; }); };
    g('cbm-tipo').onchange = porTipo; porTipo();
    const ler = () => { const t = g('cbm-tipo').value, o = { nome: g('cbm-nome').value, grupo: g('cbm-grupo').value, tipo: t, url: g('cbm-url').value.trim(), oeste: g('cbm-oeste').value.trim(), sul: g('cbm-sul').value.trim(), leste: g('cbm-leste').value.trim(), norte: g('cbm-norte').value.trim(),
        zoom_min: g('cbm-zmin').value, zoom_max: g('cbm-zmax').value, atribuicao: g('cbm-atr').value, observacao: g('cbm-obs').value, ordem: g('cbm-ordem').value, ativo: g('cbm-ativo').checked };
      Object.keys(this.AJ).forEach(k => { o[k] = g('cbm-' + k).value; });
      if (t === 'wms') Object.assign(o, { wms_camadas: g('cbm-wcam').value, wms_formato: g('cbm-wfmt').value, wms_versao: g('cbm-wver').value, transparente: g('cbm-transp').checked });
      if (t === 'xyz' || t === 'tms') o.zoom_nativo_max = g('cbm-znat').value;
      return o; };
    const por = geo => { ['oeste', 'sul', 'leste', 'norte'].forEach((k, i) => { g('cbm-' + k).value = (+geo[i]).toFixed(5); }); };
    let ed = null;
    g('cbm-vista').onclick = () => { const b = this._map.getBounds(); por([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); msg(ed ? 'Limites preenchidos com a vista atual do mapa.' : 'Limites preenchidos com a vista atual do mapa. Grave para valer.'); if (ed) ed.mudou(); };
    g('cbm-cancelar').onclick = () => this.gerenciar();
    g('cbm-testar').onclick = async () => {
      const o = ler(), num = k => (o[k] === '' ? null : +String(o[k]).replace(',', '.'));
      if (!/^https:\/\//.test(o.url)) return msg('Informe o endereço, começando com https://.', true);
      msg('Testando…'); g('cbm-testar').disabled = true;
      try { const r = await this.testar(Object.assign({}, o, { nome: o.nome || 'camada', oeste: num('oeste'), sul: num('sul'), leste: num('leste'), norte: num('norte'), zoom_min: +o.zoom_min || 0, zoom_max: o.zoom_max === '' ? 22 : +o.zoom_max, zoom_nativo_max: o.zoom_nativo_max ? +o.zoom_nativo_max : null }));
        msg(r.texto + (r.geo && o.oeste === '' ? ' Limites preenchidos com os do arquivo.' : ''), !r.ok); if (r.geo && o.oeste === '') { por(r.geo); if (ed) ed.mudou(); } }
      catch (er) { msg('Teste: ' + er.message + '.', true); }
      g('cbm-testar').disabled = false;
    };
    if (e.id) {          // F008: alterar uma camada já cadastrada grava sozinho a cada mudança; Concluir grava o que faltar
      ed = SalvamentoAutomatico.edicao({ raiz: g('cbm-gravar').closest('.cdt-acoes').parentElement, ok: g('cbm-gravar'), nao: g('cbm-cancelar'), ler: () => ({ dados: ler() }),
        salvar: async d => { const r = await this._req('PUT', '/' + e.id, d); const a = this._lista.find(c => c.id === r.id); if (a) a._t = null; return r; },
        concluir: (gravou, r) => this.gerenciar(gravou ? 'Camada “' + r.nome + '” alterada.' : null) });
      return;
    }
    g('cbm-gravar').onclick = async () => {
      g('cbm-gravar').disabled = true;
      try { const r = await this._req('POST', '', ler()); this.gerenciar('Camada “' + r.nome + '” cadastrada.'); }
      catch (er) { g('cbm-gravar').disabled = false; msg(er.message.charAt(0).toUpperCase() + er.message.slice(1) + '.', true); }
    };
  },
};

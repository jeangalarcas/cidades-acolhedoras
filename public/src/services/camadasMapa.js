/**
 * SGA — Painel de camadas do mapa (public/src/services/camadasMapa.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Funções pedidas nas provas de conceito de SIGWEB para as camadas vetoriais do
 * mapa (camadas oficiais do IBGE e camadas importadas na sessão):
 *   • lista das camadas com liga/desliga, ordem de sobreposição e símbolo
 *   • estilo: cor, espessura e tipo de traço, preenchimento e opacidade, raio
 *     dos pontos; faixa de zoom em que a camada aparece; rótulo por um campo
 *   • legenda das camadas ligadas (F042: Luiziana nº 71): símbolo pela geometria, no estilo atual, e a faixa de zoom em que
 *     a camada aparece; fora dela, a linha fica apagada. Nas camadas operacionais o símbolo sai do que está desenhado
 *   • exportação em GeoJSON, KML, Shapefile (.zip), DXF, XLSX e CSV, com
 *     escolha do sistema de referência e dos atributos
 *   • mapa base: opacidade, brilho, contraste e saturação; comparador (cortina)
 *     entre dois mapas base
 *   • exportação da vista atual em PNG
 *   • encaixe (snap) da medição nos vértices e nas arestas das camadas ligadas
 * Tudo roda no navegador. Os estilos das camadas oficiais, do cadastro e do desenho e os
 * ajustes do mapa base ficam guardados neste navegador (localStorage) e, com login, são
 * gravados sozinhos no servidor por usuário (F008: /api/estilos, salvamento automático com
 * os estados salvando, salvo e erro e novas tentativas), valendo em qualquer computador.
 */
const CamadasMapa = {
  _map: null,
  _est: {},            // id → estilo escolhido pelo usuário
  _ordem: [],          // ids, de baixo para cima
  _ocultaZoom: {},     // id → true quando a faixa de zoom tirou a camada do mapa
  _nImp: 0,
  encaixeLigado: true,
  TOL_PX: 12,

  SRC: {
    'EPSG:4674':  { nome: 'SIRGAS 2000 — graus (EPSG:4674)', geo: true,
      prj: 'GEOGCS["GCS_SIRGAS_2000",DATUM["D_SIRGAS_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]' },
    'EPSG:4326':  { nome: 'WGS 84 — graus (EPSG:4326)', geo: true,
      prj: 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]' },
    'EPSG:31981': { nome: 'SIRGAS 2000 / UTM 21S (EPSG:31981)', def: '+proj=utm +zone=21 +south +ellps=GRS80 +units=m +no_defs', mc: -57 },
    'EPSG:31982': { nome: 'SIRGAS 2000 / UTM 22S (EPSG:31982)', def: '+proj=utm +zone=22 +south +ellps=GRS80 +units=m +no_defs', mc: -51 },
    'EPSG:31983': { nome: 'SIRGAS 2000 / UTM 23S (EPSG:31983)', def: '+proj=utm +zone=23 +south +ellps=GRS80 +units=m +no_defs', mc: -45 },
  },
  _prjUTM(zona, mc) {
    return 'PROJCS["SIRGAS_2000_UTM_Zone_' + zona + 'S",GEOGCS["GCS_SIRGAS_2000",DATUM["D_SIRGAS_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],' +
      'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],' +
      'PARAMETER["False_Northing",10000000.0],PARAMETER["Central_Meridian",' + mc.toFixed(1) + '],PARAMETER["Scale_Factor",0.9996],' +
      'PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
  },

  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },

  iniciar(m) {
    if (!m || this._map === m) return;
    this._map = m;
    try { this._est = JSON.parse(localStorage.getItem('sga_estilos_camadas') || '{}') || {}; } catch (e) { this._est = {}; }
    try { this._base = JSON.parse(localStorage.getItem('sga_mapa_base') || 'null') || null; } catch (e) { this._base = null; }
    this._css();
    this._inicio = JSON.parse(JSON.stringify({ camadas: this._persistentes(), base: this._base || {} }));   // para saber o que mudou antes da resposta do servidor
    this._carregarServidor();
    this._lgRot = L.layerGroup().addTo(m);
    m.on('zoomend', () => {
      this._aplicarZoom(); this._rotular();
      this.lista().forEach(c => { if (c.camada && (c.porZoom || null) !== (c.camada._cmZoom || null)) this._aplicarEstilo(c.id); });          // outra faixa de zoom, outro estilo (F048)
    });
    m.on('moveend', () => this._rotular());
    m.on('layeradd layerremove', e => { if (!(e.layer && e.layer.options && e.layer.options.rotulo)) this._agendar(); });          // os rótulos entram e saem a cada desenho
    m.on('baselayerchange', e => { if (window.SGA && SGA.maps) SGA.maps.baseAtual = e.layer; this._aplicarBase(); });
    m.on('move zoom resize', () => this._recortar());
    // as camadas oficiais são criadas no primeiro clique: aplica o estilo guardado depois dele
    if (window.GeoOficial && !GeoOficial._cmEmbrulhado) {
      const orig = GeoOficial.toggle.bind(GeoOficial), self = this;
      GeoOficial._cmEmbrulhado = true;
      GeoOficial.toggle = async function (id) {
        const cid = 'of:' + id;
        if (self._ocultaZoom[cid]) {            // estava fora da faixa de zoom: o clique desliga
          delete self._ocultaZoom[cid];
          const b = document.getElementById('lg-' + id); if (b) b.className = 'layer-btn';
          self._agendar(); return;
        }
        await orig(id);
        self._aplicarEstilo(cid); self._aplicarZoom(); self._reordenar(); self._agendar();
      };
    }
    const obs = new MutationObserver(() => this._agendar());   // botões das camadas mudam de classe ao ligar/desligar
    document.querySelectorAll('#p-mapa .map-toolbar').forEach(tb => obs.observe(tb, { subtree: true, attributes: true, attributeFilter: ['class'] }));
    setTimeout(() => this._aplicarBase(), 900);                  // ajustes guardados do mapa base
    this._agendar();
  },

  _css() {
    if (document.getElementById('cm-css')) return;
    const st = document.createElement('style');
    st.id = 'cm-css';
    st.textContent = `
      .cm-painel{position:absolute;left:54px;top:10px;width:318px;max-height:calc(100% - 50px);overflow:auto;z-index:1100;
        background:#fff;color:#222;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.35);font:12px/1.45 var(--font,system-ui);padding:8px 10px}
      .cm-painel h4{margin:8px 0 4px;font-size:11px;text-transform:uppercase;color:#555;letter-spacing:.3px}
      .cm-painel .cm-x{position:absolute;right:6px;top:4px;border:0;background:none;font-size:16px;cursor:pointer;color:#555}
      .cm-linha{display:flex;align-items:center;gap:5px;padding:3px 0;border-bottom:1px solid #eee}
      .cm-linha .cm-cel{flex:1;min-width:0;line-height:1.25}
      .cm-linha .cm-nome{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .cm-faixa{color:#666;font-size:10px}#cm-legenda.cm-duas{display:grid;grid-template-columns:auto auto;column-gap:12px}#cm-legenda.cm-duas .map-legend-title{grid-column:1/3}#cm-legenda .cm-faixa{color:inherit;opacity:.75}#cm-legenda .cm-fora{opacity:.5}
      .cm-painel button.cm-b{border:1px solid #ccc;background:#f6f6f6;color:#222;border-radius:4px;cursor:pointer;padding:1px 5px;font-size:11px}
      .cm-painel button.cm-b:hover{background:#e9f2ec}
      .cm-caixa{background:#f7f9f8;border:1px solid #dde5e0;border-radius:5px;padding:6px 8px;margin:4px 0 6px}
      .cm-caixa label{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:3px 0}
      .cm-painel input[type=number],.cm-painel select,.cm-painel input[type=text]{
        background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:1px 3px;font-size:11px;max-width:150px}
      .cm-painel input[type=number]{width:58px}
      .cm-attrs{max-height:90px;overflow:auto;border:1px solid #ddd;background:#fff;padding:2px 5px;margin:3px 0}
      .cm-attrs label{justify-content:flex-start}
      .cm-nota{color:#666;font-size:10.5px;margin:3px 0}
      .cm-nota.cm-ok{color:#1f6e4a}.cm-nota.cm-erro{color:#b23b00}
      #cm-estado:empty{display:none}
      #cm-ro summary{cursor:pointer;margin:3px 0}
      .cm-div{position:absolute;top:0;bottom:0;width:4px;margin-left:-2px;background:#fff;box-shadow:0 0 4px rgba(0,0,0,.6);z-index:650;cursor:ew-resize;touch-action:none}
      .cm-div.cm-h{left:0;right:0;top:auto;bottom:auto;width:auto;height:4px;margin:-2px 0 0;cursor:ns-resize}
      .cm-div.cm-h:after{content:'▲ ▼'}
      .cm-div:after{content:'◀ ▶';position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:#fff;color:#222;
        border-radius:12px;padding:2px 6px;font-size:10px;white-space:nowrap;box-shadow:0 0 4px rgba(0,0,0,.5)}
      #cm-legenda{position:absolute;left:calc(100% + 6px);bottom:-1px;background:inherit;border:inherit;border-radius:inherit;
        padding:8px 10px;white-space:nowrap;max-height:230px;overflow:hidden}
      #cm-legenda svg{flex:0 0 auto}`;
    document.head.appendChild(st);
  },

  /* ── inventário das camadas vetoriais ───────────────────────────────── */
  lista() {
    const m = this._map, out = [];
    if (window.GeoOficial) {
      Object.keys(GeoOficial._defs).forEach(k => {
        const camada = GeoOficial._layers[k] || null;
        out.push({ id: 'of:' + k, chave: k, tipo: 'oficial', nome: GeoOficial._defs[k].rotulo + ' (IBGE)', camada, geometria: GeoOficial._defs[k].geometria,
          estiloPadrao: camada ? null : GeoOficial._defs[k].estilo,          // ligada, vale o estilo do que está desenhado
          ativa: !!(camada && m.hasLayer(camada)), fora: !!this._ocultaZoom['of:' + k] });
      });
    }
    ((window.FerramentasMapa && FerramentasMapa._importadas) || []).forEach(c => {
      if (!c._cmId) c._cmId = 'imp:' + (++this._nImp);
      out.push({ id: c._cmId, tipo: 'importada', nome: c.nome, camada: c.camada, imp: c,
        ativa: m.hasLayer(c.camada), fora: !!this._ocultaZoom[c._cmId] });
    });
    if (window.CamadasMunicipio) CamadasMunicipio.paraPainel().forEach(c => {     // camadas vetoriais gravadas do município (F035), enquanto ligadas
      out.push({ id: 'mun:' + c.id, tipo: 'importada', nome: c.nome, camada: c.camada, geometria: c.geometria, estiloPadrao: c.estilo, zoom: c.zoom, proprio: c.proprio, proprias: c.proprias, porZoom: c.porZoom, rotulo: c.rotulo, nomes: c.nomes,
        ativa: m.hasLayer(c.camada), fora: !!this._ocultaZoom['mun:' + c.id] || c.fora });
    });
    if (window.CadastroMapa) CadastroMapa.camadasParaPainel().forEach(c => {     // cadastro imobiliário do município
      out.push({ id: 'cad:' + c.chave, chave: c.chave, tipo: 'cadastro', nome: c.nome, camada: c.camada, geometria: c.geometria, estiloPadrao: c.estilo, zoom: [c.zmin, Infinity],
        ativa: m.hasLayer(c.camada), ligada: c.ligada, fora: !!this._ocultaZoom['cad:' + c.chave] });
    });
    if (window.EditorMapa && EditorMapa._fg && (EditorMapa._fg.getLayers().length || m.hasLayer(EditorMapa._fg)))     // camada de desenho (edição)
      out.push({ id: 'ed:desenho', tipo: 'desenho', nome: 'Desenho (edição)', camada: EditorMapa._fg, estiloPadrao: EditorMapa.BASE,
        ativa: m.hasLayer(EditorMapa._fg), fora: !!this._ocultaZoom['ed:desenho'] });
    out.forEach(c => { if (!this._ordem.includes(c.id)) this._ordem.push(c.id); });
    return out;
  },
  _por(id) { return this.lista().find(c => c.id === id) || null; },

  _feicoes(c) {
    if (c.tipo === 'oficial') { const d = GeoOficial._dados[c.chave]; return d ? d.features : []; }
    return c.camada ? c.camada.toGeoJSON(10).features : [];     // 10 casas: o padrão do Leaflet (6) arredonda perto de 10 cm
  },
  /** o tipo de um desenho do mapa; nulo no que não é traço (rótulo, imagem) */
  _tipo(l) { return l instanceof L.CircleMarker || l instanceof L.Marker ? 'ponto' : l instanceof L.Polygon ? 'poligono' : l instanceof L.Polyline ? 'linha' : null; },
  /** ponto, linha, poligono ou mista: o que a camada informa ou, nas demais, o que está desenhado nela */
  _geom(c) {
    if (c.geometria) return c.geometria;
    const ts = new Set(), ver = l => { if (l.eachLayer) l.eachLayer(ver); else ts.add(this._tipo(l)); };
    if (c.camada) ver(c.camada);
    ts.delete(null);
    return ts.size > 1 ? 'mista' : [...ts][0] || 'poligono';
  },
  /** a faixa de zoom que vale: a mais apertada entre a da própria camada e a escolhida no painel */
  _faixa(c) {
    const e = this._est[c.id] || {}, [de, ate] = c.zoom || [-Infinity, Infinity];
    return [Math.max(de, e.zmin == null ? -Infinity : +e.zmin), Math.min(ate, e.zmax == null ? Infinity : +e.zmax)];
  },
  _campos(c) {
    const dosBlocos = c.tipo === 'oficial' && window.GeoOficial && GeoOficial.camposDe ? GeoOficial.camposDe(c.chave) : null;      // camada desenhada por blocos vetoriais: os campos vêm do índice
    if (dosBlocos) return dosBlocos;
    const s = new Set();
    this._feicoes(c).slice(0, 200).forEach(f => Object.keys(f.properties || {}).forEach(k => s.add(k)));
    return [...s];
  },

  /* ── estilo ─────────────────────────────────────────────────────────── */
  _padrao(c) {     // estilo de fábrica da camada, lido da primeira feição desenhada
    let o = c.estiloPadrao || null;     // camadas do sistema informam o próprio estilo; nas demais, vale o da primeira feição
    if (!o && c.camada) c.camada.eachLayer(l => { if (!o && l.options) o = l.options; });
    return this._deOpcoes(o || {});
  },
  _deOpcoes(o) {   // o estilo do Leaflet nos campos desta tela
    return { cor: o.color || '#3388ff', espessura: o.weight != null ? o.weight : 2, traco: !o.dashArray ? 'solida' : parseFloat(o.dashArray) >= 5 ? 'tracejada' : 'pontilhada',
      preench: o.fillColor || o.color || '#3388ff', opacPreench: o.fillOpacity != null ? o.fillOpacity : 0.2, raio: o.radius || 5, simbolo: o.simbolo || null };
  },
  /** o estilo geral da camada: o padrão dela com o que foi escolhido nesta tela */
  _geral(c) { return Object.assign({}, this._padraoDe(c), this._est[c.id] || {}); },
  /** o que vale agora: o da faixa de zoom em que o mapa está (F048), quando a camada tem um, ou o geral */
  estilo(c) { return Object.assign(this._geral(c), c.porZoom ? Object.assign({ simbolo: null }, c.porZoom) : {}); },
  _padraoDe(c) {   // só guarda o padrão quando há de onde ler: camada ainda vazia não fixa o azul genérico
    if (!c.camada || c.estiloPadrao) return this._padrao(c);          // o que a camada informa vale sempre: o estilo gravado dela pode mudar (F048)
    // o padrão das demais é lido uma vez, antes de qualquer mudança de estilo
    if (c.camada._cmPadrao) return c.camada._cmPadrao;
    const p = this._padrao(c);
    if (c.camada.getLayers && c.camada.getLayers().length) c.camada._cmPadrao = p;
    return p;
  },
  _hex(cor) {      // o seletor de cor do navegador só aceita #rrggbb
    if (/^#[0-9a-f]{6}$/i.test(cor)) return cor;
    if (/^#[0-9a-f]{3}$/i.test(cor)) return '#' + cor.slice(1).split('').map(x => x + x).join('');
    const cx = document.createElement('canvas').getContext('2d'); cx.fillStyle = cor; return cx.fillStyle;
  },
  _aplicarEstilo(id) {
    const c = this._por(id), e = this._est[id] || {};
    if (!c || !c.camada) return;
    c.camada._cmZoom = c.porZoom;
    if (!c.camada._cmOrig) c.camada._cmOrig = { style: c.camada.options.style };
    this._padraoDe(c);
    if (!c.porZoom && !Object.keys(e).some(k => !/^(zmin|zmax|rotulo|rotuloZoom|rotuloEstilo)$/.test(k))) {
      if (c.camada.resetStyle && c.camada._cmEstilizada) { c.camada.eachLayer(l => c.camada.resetStyle(l)); c.camada._cmEstilizada = false; }
      return;
    }
    const s = this.estilo(c);
    const st = { color: s.cor, weight: +s.espessura, dashArray: SimboloCamada.TRACO[s.traco] || null, fillColor: s.preench, fillOpacity: +s.opacPreench, opacity: 1, simbolo: s.simbolo };
    // a feição com estilo próprio (F043) fica com o dela
    c.camada.eachLayer(l => { const p = c.proprio && c.proprio(l); if (l.setStyle) l.setStyle(p || st); if (l.setRadius && s.raio && !p) l.setRadius(+s.raio); });
    c.camada._cmEstilizada = true;
  },
  // limites dos campos numéricos: os mesmos da tela e do servidor (/api/estilos); [mín, máx, inteiro]
  _LIM: { espessura: [0, 12], opacPreench: [0, 1], raio: [1, 30], rotuloZoom: [1, 19, 1], zmin: [1, 19, 1], zmax: [1, 19, 1] },
  _LIM_BASE: { opacidade: [0.1, 1], brilho: [0.4, 1.6], contraste: [0.4, 1.8], saturacao: [0, 2] },
  definir(id, campo, valor) {
    const e = this._est[id] = this._est[id] || {}, L = this._LIM[campo];
    if (campo === 'simbolo') valor = SimboloCamada.ler(valor);
    if (L && valor !== '' && valor != null) {          // número digitado fora da faixa fica no limite (o campo mostra o valor que vale)
      let n = Number(String(valor).replace(',', '.'));
      if (!Number.isFinite(n)) valor = ''; else { n = Math.min(L[1], Math.max(L[0], n)); valor = L[2] ? Math.round(n) : n; }
    }
    if (valor === '' || valor == null) delete e[campo]; else e[campo] = valor;
    if ((campo === 'zmin' || campo === 'zmax') && e.zmin != null && e.zmax != null && e.zmin > e.zmax) e[campo === 'zmin' ? 'zmax' : 'zmin'] = valor;   // faixa nunca invertida
    this._guardar();
    if (campo === 'zmin' || campo === 'zmax') this._aplicarZoom();
    else if (campo === 'rotulo' || campo === 'rotuloZoom') this._rotular();
    else this._aplicarEstilo(id);
    if (id.startsWith('cad:') && window.CadastroMapa && CadastroMapa._modoTiles && CadastroMapa._tv) CadastroMapa._tv.redraw();   // blocos vetoriais: redesenha com o estilo novo
    this._legenda(); this._desenhar();
  },
  /** a aparência dos rótulos escolhida no formulário `el`: só se guarda o que difere do gravado na camada (ou do padrão) */
  definirRotulo(id, el) {
    const e = this._est[id] = this._est[id] || {}, base = RotulosMapa.completo(this._por(id).rotulo), r = RotulosMapa.ler(el);
    Object.keys(r).forEach(k => { if (r[k] === base[k]) delete r[k]; });
    if (Object.keys(r).length) e.rotuloEstilo = r; else delete e.rotuloEstilo;
    this._guardar(); this._rotular(); this._desenhar();
  },
  /** o rótulo que vale para a camada: o gravado nela (F049) com o que foi escolhido nesta tela; '!' é a escolha de não mostrar o gravado */
  rotuloDe(c) {
    const e = this._est[c.id] || {}, g = c.rotulo || {};
    return RotulosMapa.completo(Object.assign({}, g, e.rotuloEstilo, { campo: e.rotulo === '!' ? '' : e.rotulo || g.campo }, e.rotuloZoom != null ? { zmin: +e.rotuloZoom } : {}));
  },
  redefinir(id) {
    delete this._est[id]; this._guardar();
    const c = this._por(id);
    if (c && c.camada && c.camada.resetStyle) {
      const pad = this._padraoDe(c);
      c.camada.eachLayer(l => { c.camada.resetStyle(l); if (l.setRadius && pad && pad.raio && !(c.proprio && c.proprio(l))) l.setRadius(pad.raio); });
      c.camada._cmEstilizada = false;
      if (c.porZoom) this._aplicarEstilo(id);
    }
    this._aplicarZoom(); this._rotular(); this._legenda(); this._desenhar();
  },
  _persistentes() {   // só as camadas oficiais, do cadastro e do desenho têm identidade estável entre sessões
    const o = {}; Object.keys(this._est).forEach(k => { if ((k.startsWith('of:') || k.startsWith('cad:') || k.startsWith('ed:')) && Object.keys(this._est[k] || {}).length) o[k] = this._est[k]; });
    return o;
  },
  _guardar() {
    try { localStorage.setItem('sga_estilos_camadas', JSON.stringify(this._persistentes())); } catch (e) {}
    this._gravarServidor();
  },

  /* ── gravação no servidor por usuário (F008): o servidor guarda; o navegador guarda uma cópia para abrir já com o estilo ── */
  _api() { return (window.Auth && Auth._API) || 'https://sga-api-1705.onrender.com'; },
  _podeServidor() { return !!(window.Auth && Auth.token() && this._srv && this._srv.habilitado); },
  // os ajustes das camadas base também saem daqui: ver _paraServidor e _mudouBase
  async _req(metodo, corpo) {
    let r;
    try { r = await fetch(this._api() + '/api/estilos', { method: metodo, headers: Auth.headers(corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined, cache: 'no-store' }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (r.ok) return j;
    const msg = r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status);
    throw Object.assign(new Error(msg), { status: r.status, definitivo: r.status === 401 || (r.status === 503 && /habilitados/.test(msg)) });
  },
  _eu() { try { return String(((Auth.sessao && Auth.sessao()) || {}).email || '').toLowerCase(); } catch (_) { return ''; } },
  async _carregarServidor() {
    if (!window.Auth || !Auth.token()) return;
    let j; try { j = await this._req('GET'); } catch (_) { return; }
    this._srv = j;
    if (!j.habilitado) return this._mostrarEstado();
    // a cópia deste navegador é de quem? (outro usuário no mesmo navegador não herda os estilos dele)
    let dono = null; try { dono = localStorage.getItem('sga_estilos_dono'); localStorage.setItem('sga_estilos_dono', this._eu()); } catch (_) {}
    const doOutro = !!dono && dono !== this._eu();
    if (!j.gravado && !doOutro) {
      // primeira vez com o servidor: leva o que já estava guardado neste navegador (de antes da gravação no servidor)
      if (this._mudouAntes || Object.keys(this._persistentes()).length || this._base) { this._mudouAntes = false; this._gravarServidor(); }
      return;
    }
    // vale o do servidor (ou o padrão, se a cópia deste navegador é de outro usuário); o que a pessoa mudou nesta tela
    // antes da resposta chegar vale por cima e é gravado
    let alvo = j.gravado ? { camadas: Object.assign({}, j.camadas || {}), base: j.base || null } : { camadas: {}, base: null };
    const cb = {};                       // ajustes das camadas base do município (cb:<id>) ficam com o CamadasBase
    Object.keys(alvo.camadas).forEach(k => { if (k.startsWith('cb:')) { cb[k.slice(3)] = alvo.camadas[k]; delete alvo.camadas[k]; } });
    const mudou = this._mudouAntes, basesMudadas = this._basesMudadas || new Set(); this._mudouAntes = false; this._basesMudadas = null;
    if (mudou) alvo = this._comMudancas(alvo);
    this._trocar(alvo.camadas, alvo.base);
    if (window.CamadasBase && CamadasBase.receberAjustes) CamadasBase.receberAjustes(cb, basesMudadas);
    if (mudou) this._gravarServidor();
  },
  /** CamadasBase avisa que o usuário mudou o ajuste de uma camada base (F008): grava junto com os estilos */
  _mudouBase(id) {
    if (!/^[1-9][0-9]{0,11}$/.test(String(id))) return;          // arquivo deste computador: fica só na sessão
    if (window.Auth && Auth.token() && !this._srv) { (this._basesMudadas = this._basesMudadas || new Set()).add(String(id)); this._mudouAntes = true; return; }
    this._gravarServidor();
  },
  _comMudancas(b) {       // aplica sobre `b` só o que mudou nesta tela desde a abertura (campo a campo; apagar também é mudança)
    const ini = this._inicio || { camadas: {}, base: {} }, agora = this._persistentes(), igual = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    const camadas = JSON.parse(JSON.stringify(b.camadas || {})), base = Object.assign({}, b.base || {});
    new Set(Object.keys(ini.camadas).concat(Object.keys(agora))).forEach(id => {
      const a = ini.camadas[id] || {}, d = agora[id] || {};
      new Set(Object.keys(a).concat(Object.keys(d))).forEach(k => {
        if (igual(a[k], d[k])) return;
        camadas[id] = camadas[id] || {};
        if (d[k] === undefined) delete camadas[id][k]; else camadas[id][k] = d[k];
      });
      if (camadas[id] && !Object.keys(camadas[id]).length) delete camadas[id];
    });
    const bi = ini.base || {}, ba = this._base || {};
    new Set(Object.keys(bi).concat(Object.keys(ba))).forEach(k => { if (!igual(bi[k], ba[k])) { if (ba[k] === undefined) delete base[k]; else base[k] = ba[k]; } });
    return { camadas, base: Object.keys(base).length ? base : null };
  },
  _trocar(camadas, base) {         // troca os estilos guardados (oficiais, cadastro, desenho) e os ajustes do mapa base pelos do servidor
    const antes = Object.keys(this._est);
    Object.keys(this._est).forEach(k => { if (/^(of|cad|ed):/.test(k)) delete this._est[k]; });
    Object.assign(this._est, camadas);
    this._base = base;
    try { localStorage.setItem('sga_estilos_camadas', JSON.stringify(this._persistentes())); localStorage.setItem('sga_mapa_base', JSON.stringify(this._base)); } catch (e) {}
    new Set(antes.concat(Object.keys(this._est))).forEach(id => { if (this._por(id)) this._aplicarEstilo(id); });
    this._aplicarZoom(); this._rotular(); this._aplicarBase();
    if (window.CadastroMapa && CadastroMapa._modoTiles && CadastroMapa._tv) CadastroMapa._tv.redraw();
    this._legenda(); this._htmlAnt = null; this._desenhar();
  },
  _gravarServidor() {
    if (window.Auth && Auth.token() && !this._srv) { this._mudouAntes = true; return; }   // a leitura do servidor ainda não voltou
    if (!this._podeServidor()) return;
    if (!this._svEst) this._svEst = SalvamentoAutomatico.criar({
      salvar: d => this._req('PUT', d),
      aoEstado: (e, info) => { this._estadoSv = { e, info }; this._mostrarEstado(); },
    });
    this._estadoSv = { e: 'salvando', info: {} }; this._mostrarEstado();
    this._svEst.mudou(this._paraServidor());
  },
  _paraServidor() {      // só o que o servidor aceita: cópias antigas deste navegador (de antes da conferência) podem ter outros valores
    const camadas = {}, numero = (v, L) => { const n = Number(v); return Number.isFinite(n) && n >= L[0] && n <= L[1] && (!L[2] || Number.isInteger(n)) ? n : undefined; };
    Object.entries(this._persistentes()).slice(0, 300).forEach(([id, e]) => {
      if (!/^(of|cad|ed):[A-Za-z0-9_.-]{1,60}$/.test(id)) return;
      const o = {};
      Object.keys(e).forEach(k => {
        const v = e[k];
        if (k === 'cor' || k === 'preench') { if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) o[k] = v; }
        else if (k === 'traco') { if (['solida', 'tracejada', 'pontilhada'].includes(v)) o[k] = v; }
        else if (k === 'rotulo') { if (typeof v === 'string' && v.length && v.length <= 200 && !/[\u0000-\u001f]/.test(v)) o[k] = v; }
        else if (k === 'simbolo') { if (v === 'circulo' || SimboloCamada.forma(v)) o[k] = v; }
        else if (k === 'rotuloEstilo') { if (v && Object.keys(v).length) o[k] = v; }
        else if (this._LIM[k]) { const n = numero(v, this._LIM[k]); if (n !== undefined) o[k] = n; }
      });
      if (o.zmin != null && o.zmax != null && o.zmin > o.zmax) delete o.zmax;
      if (Object.keys(o).length) camadas[id] = o;
    });
    const ajustes = a => { const o = {}; Object.keys(a || {}).forEach(k => { if (this._LIM_BASE[k]) { const n = numero(a[k], this._LIM_BASE[k]); if (n !== undefined) o[k] = n; } }); return o; };
    const aj = (window.CamadasBase && CamadasBase._est && CamadasBase._est.aj) || {};
    Object.keys(aj).filter(id => /^[1-9][0-9]{0,11}$/.test(id)).slice(0, Math.max(0, 300 - Object.keys(camadas).length)).forEach(id => {
      const o = ajustes(aj[id]); if (Object.keys(o).length) camadas['cb:' + id] = o;
    });
    const base = ajustes(this._base);
    return { camadas, base: Object.keys(base).length ? base : null };
  },
  _mostrarEstado() {
    const el = this._painel && this._painel.querySelector('#cm-estado'), bt = this._painel && this._painel.querySelector('#cm-tentar'); if (!el) return;
    const s = this._estadoSv;
    if (!s) { el.textContent = this._srv && this._srv.habilitado === false ? 'Neste ambiente o servidor ainda não grava os estilos: ficam só neste navegador.' : ''; el.className = 'cm-nota'; if (bt) bt.hidden = true; return; }
    const t = SalvamentoAutomatico.texto(s.e, s.info);
    el.textContent = 'Estilos: ' + t.texto.charAt(0).toLowerCase() + t.texto.slice(1); el.className = 'cm-nota' + (t.classe ? ' cm-' + t.classe : ''); el.dataset.estado = s.e;
    if (bt) bt.hidden = !t.tentar;
  },

  /* ── liga/desliga, ordem e faixa de zoom ────────────────────────────── */
  alternar(id) {
    const c = this._por(id); if (!c) return;
    if (c.tipo === 'oficial') return GeoOficial.toggle(c.chave);
    if (c.tipo === 'cadastro') { CadastroMapa.toggle(c.chave); this._agendar(); return; }
    delete this._ocultaZoom[id];
    if (this._map.hasLayer(c.camada)) this._map.removeLayer(c.camada); else { c.camada.addTo(this._map); this._reordenar(); }
    this._agendar();
  },
  mover(id, d) {   // d = +1 sobe (fica por cima), −1 desce
    this.lista();
    const i = this._ordem.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= this._ordem.length) return;
    [this._ordem[i], this._ordem[j]] = [this._ordem[j], this._ordem[i]];
    this._reordenar(); this._desenhar();
  },
  /** redesenha na ordem; com `acimaDe`, só as que ficam por cima dessa camada (basta quando foi ela que recebeu feições) */
  _reordenar(acimaDe) {
    const cs = this.lista();
    this._ordem.slice(this._ordem.indexOf(acimaDe) + 1).forEach(id => { const c = cs.find(x => x.id === id); if (c && c.ativa && c.camada.bringToFront) c.camada.bringToFront(); });
  },
  /* a ordem gravada das camadas do município (F040); `ids`: os números delas, de cima para baixo, como na janela "Camadas do município" */
  /** a camada que vai ser ligada pela primeira vez entra logo abaixo das que a cobrem; sem nenhuma ligada antes, por cima de tudo */
  entrarMunicipio(id, ids) {
    if (this._ordem.includes('mun:' + id)) return;
    const acima = ids.slice(0, ids.indexOf(id)), i = this._ordem.findIndex(x => acima.some(n => x === 'mun:' + n));
    this._ordem.splice(i < 0 ? this._ordem.length : i, 0, 'mun:' + id);
  },
  /** a ordem gravada mudou: vale nos lugares que as camadas do município ocupam entre as demais, que não se mexem */
  ordenarMunicipio(ids) {
    const novas = ids.map(n => 'mun:' + n).filter(x => this._ordem.includes(x));
    let i = novas.length;
    this._ordem = this._ordem.map(x => (novas.includes(x) ? novas[--i] : x));
    this._reordenar(); this._desenhar();
  },
  _aplicarZoom() {
    const m = this._map, z = m.getZoom();
    this.lista().forEach(c => {
      const e = this._est[c.id] || {}, tem = e.zmin != null || e.zmax != null;
      const dentro = (e.zmin == null || z >= +e.zmin) && (e.zmax == null || z <= +e.zmax);
      if (!c.camada) return;
      if (tem && !dentro && m.hasLayer(c.camada)) { m.removeLayer(c.camada); this._ocultaZoom[c.id] = true; }
      else if (this._ocultaZoom[c.id] && (dentro || !tem)) { delete this._ocultaZoom[c.id]; c.camada.addTo(m); this._aplicarEstilo(c.id); this._reordenar(); }
    });
    this._agendar();
  },

  /* ── rótulos por campo, só na área visível (rotulosMapa.js) ─────────── */
  _rotular() {
    if (this._lgRot) RotulosMapa.desenhar(this._map, this._lgRot, this.lista().filter(c => c.ativa && c.camada).map(c => ({ r: this.rotuloDe(c), camadas: [c.camada] })));
    if (window.GeoOficial && GeoOficial.aoRotular) GeoOficial.aoRotular();          // camadas desenhadas por blocos vetoriais: o rótulo sai dos blocos
  },

  /* ── legenda das camadas ligadas ────────────────────────────────────── */
  /** o símbolo de cada estilo diferente que há nos desenhos das camadas `ls`, até quatro: [{ svg, rot (o que ele quer dizer, quando o desenho informa) }] */
  _amostras(ls) {
    const vistos = new Map();
    const ver = l => {
      if (vistos.size > 3) return;
      if (l.eachLayer) return l.eachLayer(ver);
      const g = this._tipo(l);
      const s = this._deOpcoes(l.options), k = [g, s.cor, s.preench, s.traco].join('|');
      if (!vistos.has(k)) vistos.set(k, { svg: SimboloCamada.svg(g, s), rot: l.options.legenda || '' });
    };
    ls.filter(Boolean).forEach(ver);
    return [...vistos.values()];
  },
  /** a linha da legenda de uma camada operacional (réguas, rotas, bacias, cheias…), pelo botão dela: o símbolo sai do que está desenhado */
  _operacional(b) {
    const G = (SGA.maps && SGA.maps.layerGroups) || {}, ch = window.CamadasCheia || {}, T = t => '<span style="font-size:10px">' + this.esc(t) + '</span>', nome = b.textContent.replace(/^[^\p{L}]+/u, '');
    // o abrigo é um ícone, e os setores do SGB são uma imagem pronta do serviço deles
    if (b.id === 'lb-abrigo') return '<svg width="18" height="12" aria-hidden="true"><rect x="3" y="0.5" width="12" height="11" rx="2.5" fill="#2D7A5C" stroke="#fff"/><text x="9" y="9" font-size="8" font-weight="700" text-anchor="middle" fill="#fff">A</text></svg> ' + T(nome);
    if (b.id === 'lb-cprm') return T(b.textContent + ' (imagem, com as cores do SGB)');
    const a = this._amostras({ 'lb-hidrov': [G.hidrov], 'lb-pluvio': [G.pluvio], 'lb-rota': [G.rota], 'lb-bacias': [window.BaciasCamada && BaciasCamada._layer],
      'lc-fluxo': ch._fluxoLayers || [], 'lc-manchas': [ch._manchaLayer], 'lc-hand': [ch._handLayer] }[b.id] || []);
    if (!a.length) return T(b.textContent);
    if (a.some(x => x.rot)) return T(nome) + a.map(x => ' ' + x.svg + T(x.rot)).join('');
    return a.slice(0, 3).map(x => x.svg).join('') + (a.length > 3 ? T('…') : '') + ' ' + T(nome);
  },
  _agendar() { clearTimeout(this._t); this._t = setTimeout(() => { this._rotular(); this._legenda(); if (this._painel) this._desenhar(true); }, 120); },
  _legenda() {
    const leg = document.querySelector('#p-mapa .map-legend'); if (!leg) return;
    let el = document.getElementById('cm-legenda');
    if (!el) { el = document.createElement('div'); el.id = 'cm-legenda'; leg.appendChild(el); }
    const linhas = [], cs = this.lista(), z = this._map.getZoom();
    const linha = c => {
      const [de, ate] = this._faixa(c), f = SimboloCamada.faixa(de, ate);
      linhas.push('<div class="legend-row' + (z < de || z > ate ? ' cm-fora' : '') + '">' + SimboloCamada.svg(this._geom(c), this.estilo(c)) + '<span style="font-size:10px">' + this.esc(c.nome) + '</span>' + (f ? ' <span class="cm-faixa">' + f + '</span>' : '') + (c.proprias ? ' <span class="cm-faixa">' + c.proprias + ' com estilo próprio</span>' : '') + '</div>');
    };
    document.querySelectorAll('#p-mapa .map-toolbar button.layer-btn').forEach(b => {
      if (!/^(lb|lg|lc)-/.test(b.id) || !/\bon(-|\b)/.test(b.className) || b.id === 'lb-risco') return;
      const c = b.id.startsWith('lg-') ? cs.find(x => x.id === 'of:' + b.id.slice(3)) : null;
      if (c && c.camada) linha(c); else linhas.push('<div class="legend-row">' + this._operacional(b) + '</div>');
    });
    cs.filter(c => c.tipo !== 'oficial' && (c.ativa || c.fora || c.ligada)).forEach(linha);
    if (window.CamadasExternas) CamadasExternas.ligadas().forEach(d => linhas.push('<div class="legend-row"><span style="font-size:10px">🌐 ' + this.esc(d.nome) + '</span></div>'));
    const html = linhas.length ? '<div class="map-legend-title">CAMADAS LIGADAS</div>' + linhas.join('') : '';
    if (el.innerHTML !== html) el.innerHTML = html;
    el.classList.toggle('cm-duas', linhas.length > 10);          // muitas camadas: em duas colunas, para caber
    el.style.display = linhas.length ? '' : 'none';
  },

  /* ── painel ─────────────────────────────────────────────────────────── */
  abrir() {
    if (this._painel) return this.fechar();
    const p = this._painel = document.createElement('div');
    p.className = 'cm-painel';
    // fica na moldura do mapa (onde está a legenda), por cima dela e também na tela cheia
    (this._map.getContainer().closest('.map-wrap') || this._map.getContainer()).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    p.addEventListener('contextmenu', e => e.stopPropagation());
    const b = document.getElementById('wg-camadas'); if (b) b.className = 'layer-btn on-amber';
    this._desenhar();
  },
  fechar() {
    if (this._painel) this._painel.remove();
    this._painel = null; this._aberta = null;
    const b = document.getElementById('wg-camadas'); if (b) b.className = 'layer-btn';
  },
  detalhe(id, qual) { const k = qual + '|' + id; this._aberta = this._aberta === k ? null : k; this._desenhar(); },

  _desenhar(soSeMudou) {
    const p = this._painel; if (!p) return;
    const cs = this.lista(), E = s => this.esc(s);
    const ordem = this._ordem.slice().reverse().map(id => cs.find(c => c.id === id)).filter(Boolean);
    const linha = c => {
      const a = "'" + c.id + "'", f = SimboloCamada.faixa(...this._faixa(c));
      return '<div class="cm-linha">' +
        '<input type="checkbox" ' + (c.ativa || c.fora ? 'checked' : '') + ' onchange="CamadasMapa.alternar(' + a + ')" title="Ligar ou desligar">' +
        SimboloCamada.svg(this._geom(c), this.estilo(c)) +
        '<span class="cm-cel"><span class="cm-nome" title="' + E(c.nome) + (c.fora ? ' — fora da faixa de zoom' : '') + '">' + E(c.nome) + (c.fora ? ' <i style="color:#a60">(zoom)</i>' : '') + '</span>' + (f ? '<span class="cm-faixa">' + f + '</span>' : '') + '</span>' +
        '<button class="cm-b" title="Trazer para cima" onclick="CamadasMapa.mover(' + a + ',1)">▲</button>' +
        '<button class="cm-b" title="Levar para baixo" onclick="CamadasMapa.mover(' + a + ',-1)">▼</button>' +
        '<button class="cm-b" title="Estilo, rótulo e faixa de zoom" ' + (c.camada ? '' : 'disabled') + ' onclick="CamadasMapa.detalhe(' + a + ',\'estilo\')">🎨</button>' +
        '<button class="cm-b" title="Exportar a camada" onclick="CamadasMapa.detalhe(' + a + ',\'exportar\')">⬇</button>' +
        '</div>' + (this._aberta === 'estilo|' + c.id ? this._formEstilo(c) : this._aberta === 'exportar|' + c.id ? this._formExportar(c) : '');
    };
    const bm = (window.SGA && SGA.maps && SGA.maps.baseMaps) || {}, B = this._base || {};
    const reg = (k, rot, min, max, passo, pad) => '<label>' + rot + ' <input type="range" min="' + min + '" max="' + max + '" step="' + passo + '" value="' +
      (B[k] != null ? B[k] : pad) + '" oninput="CamadasMapa.base(\'' + k + '\',this.value)" style="width:150px"></label>';
    const html =
      '<button class="cm-x" onclick="CamadasMapa.fechar()" title="Fechar">✕</button>' +
      '<h4 style="margin-top:0">Camadas vetoriais <span style="font-weight:400;text-transform:none">(a de cima cobre as de baixo)</span></h4>' +
      '<div class="cm-nota" id="cm-estado" role="status" aria-live="polite"></div><button class="cm-b" id="cm-tentar" hidden onclick="CamadasMapa._svEst && CamadasMapa._svEst.agora()">Tentar agora</button>' +
      (ordem.length ? ordem.map(linha).join('') : '<div class="cm-nota">Nenhuma camada.</div>') +
      '<div class="cm-nota">Camadas importadas entram aqui (botão “📂 Importar camada”).</div>' +
      '<h4>Medição</h4><label><input type="checkbox" ' + (this.encaixeLigado ? 'checked' : '') +
      ' onchange="CamadasMapa.encaixeLigado=this.checked"> 🧲 Encaixar nos vértices e nas arestas das camadas ligadas</label>' +
      (window.CamadasBase ? CamadasBase.htmlPainel() : '') +
      '<h4>Mapa base</h4><div class="cm-caixa">' +
      reg('opacidade', 'Opacidade', 0.1, 1, 0.05, 1) + reg('brilho', 'Brilho', 0.4, 1.6, 0.05, 1) +
      reg('contraste', 'Contraste', 0.4, 1.8, 0.05, 1) + reg('saturacao', 'Saturação', 0, 2, 0.05, 1) +
      '<button class="cm-b" onclick="CamadasMapa.base(null)">Voltar ao normal</button></div>' +
      '<div class="cm-caixa"><label>Comparar com <select onchange="CamadasMapa.comparar(this.value)"><option value="">— desligado —</option>' +
      Object.keys(bm).concat(window.CamadasBase ? CamadasBase.nomesComparar() : []).map(n => '<option value="' + E(n) + '"' + (this._cmpNome === n ? ' selected' : '') + '>' + E(n) + '</option>').join('') + '</select></label>' +
      '<label>Opacidade da comparação <input type="range" min="0.1" max="1" step="0.05" value="' + (this._cmpOpac || 1) +
      '" oninput="CamadasMapa.opacidadeComparacao(this.value)" style="width:110px"></label>' +
      '<label>Cortina <select onchange="CamadasMapa.orientarComparacao(this.value)"><option value="v"' + (this._cmpOrient !== 'h' ? ' selected' : '') + '>Vertical (ajusta a largura)</option>' +
      '<option value="h"' + (this._cmpOrient === 'h' ? ' selected' : '') + '>Horizontal (ajusta a altura)</option></select></label>' +
      '<label style="justify-content:flex-start"><input type="checkbox" ' + (this._cmpOculta ? 'checked' : '') + ' onchange="CamadasMapa.ocultarComparacao(this.checked)"> Ocultar a comparação por enquanto</label>' +
      '<div class="cm-nota">Arraste a barra branca no mapa: depois dela (à direita ou abaixo) aparece o mapa escolhido.</div></div>' +
      '<button class="cm-b" onclick="CamadasMapa.exportarPNG()">🖼 Exportar a vista em PNG</button>';
    if (soSeMudou && this._htmlAnt === html) return;
    // não redesenha enquanto a pessoa digita ou arrasta um controle do painel
    if (soSeMudou && p.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;
    this._htmlAnt = html; p.innerHTML = html;
    if (window.CamadasBase) CamadasBase.marcarPastas(p);
    this._mostrarEstado();
  },

  _formEstilo(c) {
    const aberto = document.getElementById('cm-ro'); if (aberto) this._roAberto = aberto.open;          // a aparência dos rótulos fica como a pessoa deixou
    const s = this._geral(c), e = this._est[c.id] || {}, ro = this.rotuloDe(c), g = this._geom(c), a = "'" + c.id + "'", E = x => this.esc(x);
    const cor = (k, rot) => '<label>' + rot + ' <input type="color" value="' + this._hex(s[k]) + '" onchange="CamadasMapa.definir(' + a + ',\'' + k + '\',this.value)"></label>';
    const num = (k, rot, min, max, passo, v) => '<label>' + rot + ' <input type="number" min="' + min + '" max="' + max + '" step="' + passo + '" value="' + (v != null ? v : '') +
      '" onchange="CamadasMapa.definir(' + a + ',\'' + k + '\',this.value)"></label>';
    return '<div class="cm-caixa">' + (c.porZoom ? '<div class="cm-nota">Neste zoom vale o estilo da faixa gravada na camada; o que mudar aqui aparece nos demais.</div>' : '') +
      cor('cor', g === 'poligono' ? 'Cor da borda' : g === 'linha' ? 'Cor da linha' : 'Cor do contorno') +
      num('espessura', 'Espessura (px)', 0, 12, 0.5, s.espessura) +
      '<label>Traço <select onchange="CamadasMapa.definir(' + a + ',\'traco\',this.value)">' +
      ['solida', 'tracejada', 'pontilhada'].map(t => '<option value="' + t + '"' + (s.traco === t ? ' selected' : '') + '>' + { solida: 'Sólida', tracejada: 'Tracejada', pontilhada: 'Pontilhada' }[t] + '</option>').join('') + '</select></label>' +
      (g !== 'linha' ? cor('preench', 'Cor de preenchimento') + num('opacPreench', 'Opacidade do preenchimento (0 a 1)', 0, 1, 0.05, s.opacPreench) : '') +
      (g === 'ponto' || g === 'mista' ? num('raio', 'Raio do ponto (px)', 1, 30, 1, s.raio) + '<label>Símbolo do ponto ' + SimboloCamada.campo(s.simbolo, 'data-simbolo="1" onchange="CamadasMapa.definir(' + a + ',\'simbolo\',this.value)"') + '</label>' : '') +
      '<label>Rótulo pelo campo <select onchange="CamadasMapa.definir(' + a + ',\'rotulo\',this.value)">' + (c.rotulo ? '<option value="">O gravado na camada</option><option value="!"' + (e.rotulo === '!' ? ' selected' : '') + '>— sem rótulo —</option>' : '<option value="">— sem rótulo —</option>') +
      this._campos(c).map(k => '<option value="' + E(k) + '"' + (e.rotulo === k ? ' selected' : '') + '>' + E((c.nomes || {})[k] || k) + '</option>').join('') + '</select></label>' +
      num('rotuloZoom', 'Rótulo a partir do zoom', 1, 19, 1, ro.zmin) +
      (ro.campo ? '<details id="cm-ro"' + (this._roAberto ? ' open' : '') + '><summary>Aparência dos rótulos</summary><div onchange="CamadasMapa.definirRotulo(' + a + ',this)">' + RotulosMapa.form(ro, true) + '</div></details>' : '') +
      num('zmin', 'Mostrar a camada do zoom', 1, 19, 1, e.zmin) + num('zmax', '… até o zoom', 1, 19, 1, e.zmax) +
      '<div class="cm-nota">Zoom atual: ' + this._map.getZoom() + '. Rótulos: até ' + RotulosMapa.MAX.toLocaleString('pt-BR') + ' na área visível.</div>' +
      '<button class="cm-b" onclick="CamadasMapa.redefinir(' + a + ')">Redefinir estilo</button></div>';
  },

  _formExportar(c) {
    const a = "'" + c.id + "'", E = x => this.esc(x), campos = c.camada || c.tipo === 'oficial' ? this._campos(c) : [];
    const carregada = this._feicoes(c).length > 0;
    return '<div class="cm-caixa" id="cm-exp">' +
      (carregada ? '' : '<div class="cm-nota">A camada ainda não foi carregada; ela será lida ao exportar.</div>') +
      '<label>Formato <select id="cm-fmt" onchange="CamadasMapa._opDxf()"><option value="geojson">GeoJSON</option><option value="kml">KML</option><option value="shp">Shapefile (.zip)</option>' +
      '<option value="dxf">DXF</option><option value="xlsx">Atributos em XLSX</option><option value="csv">Atributos em CSV</option></select></label>' +
      '<label>Sistema de referência <select id="cm-src" onchange="CamadasMapa._opDxf()">' + Object.keys(this.SRC).map(k => '<option value="' + k + '">' + this.SRC[k].nome + '</option>').join('') + '</select></label>' +
      '<label style="justify-content:flex-start"><input type="checkbox" id="cm-vis" ' + (c.tipo === 'oficial' ? 'checked' : '') + '> Só as feições da área visível</label>' +
      (campos.length ? 'Atributos:<div class="cm-attrs">' + campos.map(k => '<label><input type="checkbox" class="cm-at" value="' + E(k) + '" checked> ' + E(k) + '</label>').join('') + '</div>' : '') +
      '<div id="cm-dxf" hidden><div class="cm-nota" id="cm-dxf-n">Medidas, azimutes e textos no desenho pedem um sistema em metros: escolha o UTM do município.</div><fieldset id="cm-dxf-f" style="border:0;padding:0;margin:0">' +
        '<label style="justify-content:flex-start"><input type="checkbox" id="cm-dxf-med"> Medidas dos lados (camada MEDIDAS)</label><label style="justify-content:flex-start"><input type="checkbox" id="cm-dxf-az"> Azimutes dos lados (camada AZIMUTES)</label>' +
        '<label style="justify-content:flex-start"><input type="checkbox" id="cm-dxf-atr"> Atributos marcados, como texto (uma camada para cada)</label><label>Altura do texto (m) <input type="number" id="cm-dxf-h" value="1" min="0.1" max="100" step="0.1" style="width:70px"></label></fieldset></div>' +
      '<div class="cm-nota">KML sai sempre em WGS 84. No Shapefile, os nomes dos campos têm até 10 caracteres.</div>' +
      (c.tipo === 'cadastro' ? '<div class="cm-nota">No cadastro, a exportação leva as feições carregadas na área do mapa.</div>' : '') +
      '<button class="cm-b" onclick="CamadasMapa.exportar(' + a + ')">⬇ Baixar</button> <span id="cm-exp-msg" class="cm-nota"></span></div>';
  },

  /** F118: medidas, azimutes e atributos no DXF, só em sistema plano */
  _opDxf() {
    const g = i => document.getElementById(i), dxf = g('cm-fmt').value === 'dxf', plano = !this.SRC[g('cm-src').value].geo;
    g('cm-dxf').hidden = !dxf; g('cm-dxf-n').hidden = plano; g('cm-dxf-f').disabled = !plano;
  },

  /* ── exportação ─────────────────────────────────────────────────────── */
  _script(url, global) { return FerramentasMapa._script(url, global); },
  _baixar(blob, nome) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  },
  _nomeArq(c) { return (c.nome || 'camada').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\.(geojson|json|zip)$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'camada'; },

  // Monta a coleção a exportar: recorte pela vista, atributos escolhidos e reprojeção
  async preparar(id, op) {
    const c = this._por(id); if (!c) throw new Error('camada não encontrada');
    if (c.tipo === 'oficial' && !GeoOficial._dados[c.chave]) await GeoOficial.dados(c.chave);
    let fs = this._feicoes(c);
    if (op.soVisivel) {
      const b = this._map.getBounds(), w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
      fs = fs.filter(f => { if (!f.geometry) return false; const bb = turf.bbox(f); return bb[0] <= e && bb[2] >= w && bb[1] <= n && bb[3] >= s; });
    }
    const src = this.SRC[op.src] || this.SRC['EPSG:4674'];
    let tr = null;
    if (!src.geo) { await this._script('https://unpkg.com/proj4@2.15.0/dist/proj4.js', 'proj4'); tr = window.proj4('EPSG:4326', src.def); }
    const conv = co => typeof co[0] === 'number' ? (tr ? tr.forward([co[0], co[1]]) : [co[0], co[1]]) : co.map(conv);
    const feicoes = fs.filter(f => f.geometry).map(f => {
      const p = {}; (op.campos || Object.keys(f.properties || {})).forEach(k => { p[k] = (f.properties || {})[k]; });
      return { type: 'Feature', properties: p, geometry: { type: f.geometry.type, coordinates: conv(f.geometry.coordinates) } };
    });
    return { c, src, cod: op.src, feicoes };
  },

  async exportar(id) {
    const msg = t => { const el = document.getElementById('cm-exp-msg'); if (el) el.textContent = t; };
    const op = { formato: document.getElementById('cm-fmt').value, src: document.getElementById('cm-src').value,
      soVisivel: document.getElementById('cm-vis').checked, campos: [...document.querySelectorAll('#cm-exp .cm-at')].filter(x => x.checked).map(x => x.value) };
    if (!document.querySelector('#cm-exp .cm-at')) op.campos = null;
    if (op.formato === 'dxf' && !this.SRC[op.src].geo) { const v = i => document.getElementById(i).checked; op.dxf = { medidas: v('cm-dxf-med'), azimutes: v('cm-dxf-az'), textos: v('cm-dxf-atr'), altura: Number(document.getElementById('cm-dxf-h').value.replace(',', '.')) }; }
    try {
      msg('Preparando…');
      const r = await this.gerar(id, op);
      this._baixar(r.blob, r.nome);
      msg(r.n + (r.n === 1 ? ' feição' : ' feições') + ' · ' + r.nome);
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'camada ' + r.camada + ' (' + op.formato + ', ' + r.n + ')');
    } catch (e) { msg('Não foi possível exportar: ' + e.message); console.warn('[exportar camada]', e); }
  },

  // Gera o arquivo (também usada nos testes). Devolve { blob, nome, n, camada }.
  async gerar(id, op) {
    if (op.formato === 'kml') op = Object.assign({}, op, { src: 'EPSG:4326' });
    const d = await this.preparar(id, op), base = this._nomeArq(d.c), n = d.feicoes.length;
    if (!n) throw new Error('nenhuma feição para exportar (confira a área visível)');
    const fim = (blob, ext) => ({ blob, nome: base + ext, n, camada: d.c.nome });
    if (op.formato === 'geojson') {
      const gj = { type: 'FeatureCollection', name: base, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::' + d.cod.split(':')[1] } }, features: d.feicoes };
      return fim(new Blob([JSON.stringify(gj)], { type: 'application/geo+json' }), '.geojson');
    }
    if (op.formato === 'kml') return fim(new Blob([this._kml(d.feicoes, base)], { type: 'application/vnd.google-earth.kml+xml' }), '.kml');
    if (op.formato === 'dxf') return fim(new Blob([DxfEscrita.bytes(this._dxf(d, base, op))], { type: 'application/dxf' }), '_' + d.cod.replace(':', '') + '.dxf');
    if (op.formato === 'csv' || op.formato === 'xlsx') {
      const cols = op.campos || [...new Set(d.feicoes.flatMap(f => Object.keys(f.properties)))];
      if (op.formato === 'csv') {
        const cel = v => { if (v == null) return ''; let s = String(v).replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s; return /[;"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
        const txt = '﻿' + cols.map(cel).join(';') + '\r\n' + d.feicoes.map(f => cols.map(k => cel(typeof f.properties[k] === 'number' ? String(f.properties[k]).replace('.', ',') : f.properties[k])).join(';')).join('\r\n') + '\r\n';
        return fim(new Blob([txt], { type: 'text/csv;charset=utf-8' }), '.csv');
      }
      await this._script('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'XLSX');
      const linhas = d.feicoes.map(f => { const o = {}; cols.forEach(k => { const v = f.properties[k]; o[k] = typeof v === 'string' && /^[=+\-@]/.test(v) && isNaN(Number(v)) ? "'" + v : v; }); return o; });
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas, { header: cols }), 'Atributos');
      return fim(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), '.xlsx');
    }
    if (op.formato === 'shp') {
      await this._script('https://unpkg.com/@mapbox/shp-write@0.4.3/shpwrite.js', 'shpwrite');
      const prj = d.src.prj || this._prjUTM(d.cod.slice(-2) === '81' ? 21 : d.cod.slice(-2) === '82' ? 22 : 23, d.src.mc);
      // O DBF não guarda nulo nem objeto (viram texto) e sai em Latin-1: o que não existe
      // nesse alfabeto é trocado por um sinal próximo, e um .cpg declara a codificação.
      const latin = s => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x00-\xff]/g, '?');
      d.feicoes.forEach(f => Object.keys(f.properties).forEach(k => { let v = f.properties[k];
        if (v == null) v = ''; else if (typeof v === 'object') v = JSON.stringify(v);
        f.properties[k] = typeof v === 'string' ? latin(v) : v; }));
      // A biblioteca grava polígonos simples e multipartes em arquivos de mesmo nome (um apaga o
      // outro): tudo vai como multiparte, o que o formato Shapefile já trata como um tipo só.
      d.feicoes.forEach(f => { const g = f.geometry;
        if (g.type === 'Polygon') f.geometry = { type: 'MultiPolygon', coordinates: [g.coordinates] };
        else if (g.type === 'LineString') f.geometry = { type: 'MultiLineString', coordinates: [g.coordinates] }; });
      const blob = await window.shpwrite.zip({ type: 'FeatureCollection', features: d.feicoes },
        { folder: base, filename: base, outputType: 'blob', compression: 'DEFLATE', prj, types: { point: base + '_pontos', polygon: base + '_poligonos', polyline: base + '_linhas' } });
      await this._script('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', 'JSZip');
      const zip = await window.JSZip.loadAsync(blob);
      Object.keys(zip.files).filter(n => /\.dbf$/i.test(n)).forEach(n => {
        zip.file(n.replace(/\.dbf$/i, '.cpg'), 'ISO-8859-1');
        zip.file(n.replace(/\.dbf$/i, '.prj'), prj);          // garante o sistema de referência escolhido
      });
      return fim(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), '_' + d.cod.replace(':', '') + '_shp.zip');
    }
    throw new Error('formato desconhecido');
  },

  _dxf(d, base, op) {
    const x = op.dxf || {}, plano = !d.src.geo; if (x.altura != null && !(x.altura >= 0.1 && x.altura <= 100)) throw new Error('a altura do texto tem de ser de 0,1 a 100 m');
    return DxfEscrita.camadas(d.feicoes, base, { graus: !plano, medidas: plano && x.medidas, azimutes: plano && x.azimutes, altura: x.altura, atributos: plano && x.textos ? op.campos || [...new Set(d.feicoes.flatMap(f => Object.keys(f.properties)))] : [] });
  },
  _kml(fs, nome) {
    const E = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const cs = co => co.map(p => p[0] + ',' + p[1] + ',0').join(' ');
    const pol = r => '<Polygon><outerBoundaryIs><LinearRing><coordinates>' + cs(r[0]) + '</coordinates></LinearRing></outerBoundaryIs>' +
      r.slice(1).map(i => '<innerBoundaryIs><LinearRing><coordinates>' + cs(i) + '</coordinates></LinearRing></innerBoundaryIs>').join('') + '</Polygon>';
    const g = ge => ({
      Point: () => '<Point><coordinates>' + ge.coordinates[0] + ',' + ge.coordinates[1] + ',0</coordinates></Point>',
      LineString: () => '<LineString><coordinates>' + cs(ge.coordinates) + '</coordinates></LineString>',
      Polygon: () => pol(ge.coordinates),
      MultiPoint: () => '<MultiGeometry>' + ge.coordinates.map(p => '<Point><coordinates>' + p[0] + ',' + p[1] + ',0</coordinates></Point>').join('') + '</MultiGeometry>',
      MultiLineString: () => '<MultiGeometry>' + ge.coordinates.map(l => '<LineString><coordinates>' + cs(l) + '</coordinates></LineString>').join('') + '</MultiGeometry>',
      MultiPolygon: () => '<MultiGeometry>' + ge.coordinates.map(pol).join('') + '</MultiGeometry>',
    }[ge.type] || (() => ''))();
    return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + E(nome) + '</name>\n' +
      fs.map(f => { const p = f.properties, k = Object.keys(p), rot = p.nome || p.NM_BAIRRO || p.NM_MUN || p.NOME || p.name || (k.length ? p[k[0]] : '');
        return '<Placemark><name>' + E(rot) + '</name><ExtendedData>' + k.map(x => '<Data name="' + E(x).replace(/"/g, '&quot;') + '"><value>' + E(p[x]) + '</value></Data>').join('') +
          '</ExtendedData>' + g(f.geometry) + '</Placemark>'; }).join('\n') + '\n</Document></kml>\n';
  },

  /* ── mapa base: ajustes de imagem e comparador ──────────────────────── */
  _baseAtual() {
    if (window.SGA && SGA.maps && SGA.maps.baseAtual && this._map.hasLayer(SGA.maps.baseAtual)) return SGA.maps.baseAtual;
    let b = null; const bm = (window.SGA && SGA.maps && SGA.maps.baseMaps) || {};
    Object.keys(bm).forEach(k => { if (this._map.hasLayer(bm[k])) b = bm[k]; });
    return b;
  },
  base(k, v) {
    if (k == null) this._base = null; else { this._base = this._base || {}; this._base[k] = +v; }
    try { localStorage.setItem('sga_mapa_base', JSON.stringify(this._base)); } catch (e) {}
    this._gravarServidor();
    this._aplicarBase(); if (k == null) this._desenhar();
  },
  _aplicarBase() {
    const l = this._baseAtual(), el = l && l.getContainer && l.getContainer(); if (!el) return;
    const B = this._base || {};
    // a opacidade vai pelo Leaflet: ele regrava a do plano a cada bloco que chega, e o valor posto direto no estilo se perdia ao mover o mapa
    const op = B.opacidade != null ? +B.opacidade : 1; if (l.setOpacity && l.options.opacity !== op) l.setOpacity(op);
    const f = [B.brilho != null && B.brilho !== 1 ? 'brightness(' + B.brilho + ')' : '', B.contraste != null && B.contraste !== 1 ? 'contrast(' + B.contraste + ')' : '',
      B.saturacao != null && B.saturacao !== 1 ? 'saturate(' + B.saturacao + ')' : ''].filter(Boolean).join(' ');
    el.style.filter = f;
  },
  comparar(nome) {
    const m = this._map, bm = (window.SGA && SGA.maps && SGA.maps.baseMaps) || {};
    if (this._cmpCamada) { m.removeLayer(this._cmpCamada); this._cmpCamada = null; }
    if (this._cmpDiv) { this._cmpDiv.remove(); this._cmpDiv = null; }
    this._cmpNome = nome || null;
    if (!m.getPane('cmComparar')) { const pn = m.createPane('cmComparar'); pn.style.zIndex = 250; pn.style.pointerEvents = 'none'; }
    // camada base do município (ortofoto, WMS, GeoTIFF) também entra na comparação
    const mun = nome && !bm[nome] && window.CamadasBase ? CamadasBase.criarPorNome(nome, { pane: 'cmComparar', opacity: +(this._cmpOpac || 1) }) : null;
    if (!nome || (!bm[nome] && !mun)) { this._cmpNome = null; this._cmpOculta = false; return; }
    const o = bm[nome];
    this._cmpCamada = mun ? mun.addTo(m) : L.tileLayer(o._url, Object.assign({}, o.options, { pane: 'cmComparar', opacity: +(this._cmpOpac || 1) })).addTo(m);
    if (this._cmpFrac == null) this._cmpFrac = 0.5;
    const d = this._cmpDiv = document.createElement('div');
    const hz = this._cmpOrient === 'h';
    d.className = 'cm-div' + (hz ? ' cm-h' : ''); d.title = 'Arraste para comparar os mapas base';
    m.getContainer().appendChild(d);
    L.DomEvent.disableClickPropagation(d);
    const mover = ev => { const r = m.getContainer().getBoundingClientRect();
      this._cmpFrac = Math.max(0.02, Math.min(0.98, hz ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width)); this._recortar(); };
    d.addEventListener('pointerdown', ev => { d.setPointerCapture(ev.pointerId); m.dragging.disable();
      const fim = () => { d.removeEventListener('pointermove', mover); d.removeEventListener('pointerup', fim); m.dragging.enable(); };
      d.addEventListener('pointermove', mover); d.addEventListener('pointerup', fim); });
    this.ocultarComparacao(!!this._cmpOculta);
    this._recortar();
  },
  orientarComparacao(v) { this._cmpOrient = v === 'h' ? 'h' : 'v'; if (this._cmpNome) this.comparar(this._cmpNome); },
  ocultarComparacao(sim) {      // esconde sem sair do modo: a escolha e a posição da barra ficam guardadas
    this._cmpOculta = !!sim;
    const pn = this._map.getPane('cmComparar');
    if (pn) pn.style.display = sim ? 'none' : '';
    if (this._cmpDiv) this._cmpDiv.style.display = sim ? 'none' : '';
  },
  opacidadeComparacao(v) { this._cmpOpac = +v; if (this._cmpCamada) this._cmpCamada.setOpacity(+v); },
  _recortar() {
    if (!this._cmpCamada || !this._cmpDiv) return;
    const m = this._map, t = m.getSize(), hz = this._cmpOrient === 'h';
    const x = hz ? 0 : t.x * this._cmpFrac, y = hz ? t.y * this._cmpFrac : 0;
    this._cmpDiv.style.left = hz ? '' : x + 'px'; this._cmpDiv.style.top = hz ? y + 'px' : '';
    const nw = m.containerPointToLayerPoint([x, y]), se = m.containerPointToLayerPoint([t.x, t.y]);
    m.getPane('cmComparar').style.clip = 'rect(' + nw.y + 'px,' + se.x + 'px,' + se.y + 'px,' + nw.x + 'px)';
  },

  /* ── exportar a vista em PNG ────────────────────────────────────────── */
  // Desenha a vista num canvas, plano por plano, na posição em que cada peça está na
  // tela: imagens dos mapas base (com os ajustes e o comparador), vetores (SVG ou
  // canvas do Leaflet), marcadores e rótulos. Controles e popups ficam fora.
  // op (croqui de localização): k = pontos da imagem por ponto da tela; semFaixa = sem a faixa de título e créditos
  async gerarPNG(op) {
    op = op || {};
    const m = this._map, el = m.getContainer(), R = el.getBoundingClientRect();
    const k = op.k || Math.min(2, window.devicePixelRatio || 1), W = Math.round(R.width), H = Math.round(R.height), faixa = op.semFaixa ? 0 : 34;
    const cv = document.createElement('canvas'); cv.width = W * k; cv.height = (H + faixa) * k;
    const cx = cv.getContext('2d'); cx.scale(k, k);
    cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, W, H + faixa);
    const img = src => new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
    const fora = r => !r.width || !r.height || r.right < R.left || r.left > R.right || r.bottom < R.top || r.top > R.bottom;
    const visivel = s => s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity !== 0;
    const claro = cor => { const n = (cor.match(/[\d.]+/g) || []).map(Number); return (0.299 * n[0] + 0.587 * n[1] + 0.114 * n[2]) > 150; };

    const caixa = (e, prof) => {      // marcadores e rótulos feitos em HTML: fundo, borda e texto
      const r = e.getBoundingClientRect(), s = getComputedStyle(e);
      if (fora(r) || !visivel(s)) return;
      const x = r.left - R.left, y = r.top - R.top, bg = s.backgroundColor, bw = parseFloat(s.borderTopWidth) || 0;
      const temBg = bg && bg !== 'transparent' && !/,\s*0\)$/.test(bg);
      cx.save(); cx.globalAlpha *= +s.opacity;
      if (temBg || bw) {
        const rad = Math.min(parseFloat(s.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
        cx.beginPath(); if (cx.roundRect) cx.roundRect(x, y, r.width, r.height, rad); else cx.rect(x, y, r.width, r.height);
        if (temBg) { cx.fillStyle = bg; cx.fill(); }
        if (bw) { cx.strokeStyle = s.borderTopColor; cx.lineWidth = bw; cx.stroke(); }
      }
      const txt = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
      if (txt) {
        cx.font = s.fontStyle + ' ' + s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
        cx.textAlign = 'center'; cx.textBaseline = 'middle';
        if (!temBg && s.textShadow && s.textShadow !== 'none') { cx.lineWidth = 3; cx.lineJoin = 'round'; cx.strokeStyle = claro(s.color) ? 'rgba(0,0,0,.75)' : 'rgba(255,255,255,.85)'; cx.strokeText(txt, x + r.width / 2, y + r.height / 2); }
        cx.fillStyle = s.color; cx.fillText(txt, x + r.width / 2, y + r.height / 2);
      }
      cx.restore();
      if (prof < 3) [...e.children].forEach(c => { if (c.tagName !== 'svg' && c.tagName !== 'IMG') caixa(c, prof + 1); });
    };

    cx.save(); cx.beginPath(); cx.rect(0, 0, W, H); cx.clip();
    const planos = [...el.querySelectorAll('.leaflet-map-pane > .leaflet-pane')]
      .sort((a, b) => (+getComputedStyle(a).zIndex || 0) - (+getComputedStyle(b).zIndex || 0));
    for (const pn of planos) {
      const sp = getComputedStyle(pn);
      if (!visivel(sp)) continue;
      cx.save(); cx.globalAlpha = +sp.opacity || 1;
      if (pn.classList.contains('leaflet-cmComparar-pane') && this._cmpCamada) { const hz = this._cmpOrient === 'h', x = hz ? 0 : W * this._cmpFrac, y = hz ? H * this._cmpFrac : 0;
        cx.beginPath(); cx.rect(x, y, W - x, H - y); cx.clip(); }
      // imagens dos mapas base e das camadas em imagem
      for (const cam of pn.querySelectorAll('.leaflet-layer')) {
        const sc = getComputedStyle(cam);
        if (!visivel(sc)) continue;
        const ts = [...cam.querySelectorAll('img.leaflet-tile')].filter(t => t.complete && t.naturalWidth && !fora(t.getBoundingClientRect()) && +getComputedStyle(t).opacity > 0);
        const ims = await Promise.all(ts.map(t => img(t.src)));
        cx.save(); cx.globalAlpha *= +sc.opacity || 1; cx.filter = sc.filter && sc.filter !== 'none' ? sc.filter : 'none';
        ts.forEach((t, i) => { if (!ims[i]) return; const r = t.getBoundingClientRect(); cx.drawImage(ims[i], r.left - R.left, r.top - R.top, r.width, r.height); });
        // blocos vetoriais (MVT) desenhados em canvas: cadastro e camadas oficiais
        cam.querySelectorAll('canvas.tv-bloco').forEach(t => { const r = t.getBoundingClientRect(); if (!fora(r) && t.width && +getComputedStyle(t).opacity > 0) cx.drawImage(t, r.left - R.left, r.top - R.top, r.width, r.height); });
        cx.restore();
      }
      // vetores
      for (const s of pn.querySelectorAll(':scope > svg, :scope > canvas')) {
        const r = s.getBoundingClientRect(); if (fora(r)) continue;
        if (s.tagName === 'CANVAS') { cx.drawImage(s, r.left - R.left, r.top - R.top, r.width, r.height); continue; }
        const c = s.cloneNode(true); c.removeAttribute('style'); c.removeAttribute('class');
        c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', r.width); c.setAttribute('height', r.height);
        const im = await img('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c)));
        if (im) cx.drawImage(im, r.left - R.left, r.top - R.top, r.width, r.height);
      }
      // marcadores com imagem, depois marcadores e rótulos em HTML
      for (const mk of pn.querySelectorAll('img.leaflet-marker-icon, img.leaflet-marker-shadow')) {
        const r = mk.getBoundingClientRect(); if (fora(r)) continue;
        const im = await img(mk.src); if (im) cx.drawImage(im, r.left - R.left, r.top - R.top, r.width, r.height);
      }
      pn.querySelectorAll('div.leaflet-marker-icon, .leaflet-tooltip').forEach(e => caixa(e, 0));
      cx.restore();
    }
    if (this._cmpCamada && !this._cmpOculta) { cx.fillStyle = '#ffffff';
      if (this._cmpOrient === 'h') cx.fillRect(0, H * this._cmpFrac - 1.5, W, 3); else cx.fillRect(W * this._cmpFrac - 1.5, 0, 3, H); }
    cx.restore();

    // faixa com título, data, escala e créditos dos mapas base
    if (!op.semFaixa) {
    cx.fillStyle = '#1b2a22'; cx.textAlign = 'left'; cx.textBaseline = 'middle';
    const mun = (window.SGA && SGA.config && SGA.config.municipioAtivo) ? SGA.config.municipioAtivo.nome : 'Rio Grande do Sul';
    const esc = window.FerramentasMapa && FerramentasMapa._map ? Math.round(FerramentasMapa.escalaNumerica() / 100) * 100 : null;
    cx.font = 'bold 12px system-ui, sans-serif';
    cx.fillText('SGA — Mapa de ' + mun + ' · ' + new Date().toLocaleString('pt-BR') + (esc ? ' · escala na tela ≈ 1:' + esc.toLocaleString('pt-BR') : ''), 8, H + faixa * 0.32);
    const creditos = [this._baseAtual(), this._cmpCamada].filter(Boolean).map(b => (b.options.attribution || '').replace(/<[^>]+>/g, '')).filter(Boolean).join(' · ');
    cx.font = '10px system-ui, sans-serif'; cx.fillStyle = '#555';
    cx.fillText(creditos.slice(0, Math.floor(W / 5.2)), 8, H + faixa * 0.74);
    }
    return await new Promise((ok, falha) => {
      try { cv.toBlob(bl => bl ? ok(bl) : falha(new Error('o navegador não gerou a imagem')), 'image/png'); }
      catch (e) { falha(new Error('um dos mapas base não permite cópia da imagem')); }
    });
  },
  async exportarPNG() {
    const av = t => window.FerramentasMapa && FerramentasMapa._aviso(t);
    try {
      av('Gerando a imagem…');
      const blob = await this.gerarPNG(), d = new Date(), z = x => ('0' + x).slice(-2);
      this._baixar(blob, 'mapa-sga-' + d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + '.png');
      av('Imagem PNG baixada');
    } catch (e) { av('Não foi possível gerar o PNG: ' + e.message); console.warn('[png]', e); }
  },

  /* ── encaixe (snap) nos vértices e nas arestas das camadas ligadas ───── */
  encaixar(latlng) {
    if (!this.encaixeLigado) return latlng;
    const m = this._map, p0 = m.latLngToContainerPoint(latlng), tol = this.TOL_PX;
    const marg = m.containerPointToLatLng([p0.x + tol, p0.y + tol]), dLat = Math.abs(marg.lat - latlng.lat), dLng = Math.abs(marg.lng - latlng.lng);
    let melhor = null, dMin = tol;
    const testa = ll => { if (Math.abs(ll.lat - latlng.lat) > dLat || Math.abs(ll.lng - latlng.lng) > dLng) return;
      const d = m.latLngToContainerPoint(ll).distanceTo(p0); if (d <= dMin) { dMin = d; melhor = ll; } };
    const aneis = [];      // sequências de vértices das feições próximas, para o encaixe em arestas
    const colhe = (a, fechado) => { if (!Array.isArray(a) || !a.length) return;
      if (a[0] && a[0].lat != null) { aneis.push({ pts: a, fechado }); a.forEach(testa); } else a.forEach(x => colhe(x, fechado)); };
    this.lista().filter(c => c.ativa).forEach(c => c.camada.eachLayer(l => {
      if (l.getLatLng) return testa(l.getLatLng());
      if (!l.getBounds || !l.getLatLngs) return;
      const b = l.getBounds();
      if (latlng.lat < b.getSouth() - dLat || latlng.lat > b.getNorth() + dLat || latlng.lng < b.getWest() - dLng || latlng.lng > b.getEast() + dLng) return;
      colhe(l.getLatLngs(), l instanceof L.Polygon);
    }));
    if (!melhor) {         // sem vértice por perto: ponto mais próximo sobre uma aresta
      let pMin = null;
      aneis.forEach(an => { const n = an.pts.length, fim = an.fechado ? n : n - 1;
        for (let i = 0; i < fim; i++) {
          const A = an.pts[i], B = an.pts[(i + 1) % n];
          if (Math.max(A.lat, B.lat) < latlng.lat - dLat || Math.min(A.lat, B.lat) > latlng.lat + dLat ||
              Math.max(A.lng, B.lng) < latlng.lng - dLng || Math.min(A.lng, B.lng) > latlng.lng + dLng) continue;
          const a = m.latLngToContainerPoint(A), b = m.latLngToContainerPoint(B), vx = b.x - a.x, vy = b.y - a.y, c2 = vx * vx + vy * vy;
          if (!c2) continue;
          const t = Math.max(0, Math.min(1, ((p0.x - a.x) * vx + (p0.y - a.y) * vy) / c2)), q = L.point(a.x + t * vx, a.y + t * vy), d = q.distanceTo(p0);
          if (d <= dMin) { dMin = d; pMin = q; }
        } });
      if (pMin) melhor = m.containerPointToLatLng(pMin);
    }
    if (!melhor) return latlng;
    const marca = L.circleMarker(melhor, { radius: 7, color: '#E8A23A', weight: 2, fillOpacity: 0, interactive: false }).addTo(m);
    setTimeout(() => m.removeLayer(marca), 700);
    return L.latLng(melhor.lat, melhor.lng);
  },
};
window.CamadasMapa = CamadasMapa;

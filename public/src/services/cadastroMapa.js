/**
 * SGA — Cadastro imobiliário no mapa (fase 3).
 *
 * Para o município aberto, quando ele tem cadastro carregado no banco:
 *   • camadas Quadras, Lotes e Eixos de logradouro, trazidas da API só para a área
 *     que está na tela (os lotes aparecem a partir do zoom 16);
 *   • busca por inscrição imobiliária, código do lote, quadra ou nome de logradouro;
 *   • ficha do lote (clique no lote): inscrição, quadra, área, perímetro, logradouros;
 *   • memorial descritivo do lote: vértices em UTM (SIRGAS 2000), azimutes, distâncias,
 *     confrontantes e croqui, com opções de ponto inicial, sentido, numeração e
 *     eliminação de colineares; imprime/salva em PDF e baixa os vértices em CSV.
 *
 * Os dados exigem login (API /api/cadastro). As camadas entram no painel
 * "Camadas e estilos" (estilo, rótulos, ordem, exportação) com o prefixo "cad:".
 *
 * Blocos vetoriais (F005): com o botão "Blocos vetoriais (MVT)", as camadas ligadas do cadastro (lotes, quadras, eixos,
 * edificações, zoneamento, bairros, distritos, setores, loteamentos e seções) passam a ser desenhadas a partir de blocos
 * MVT/PBF gerados pelo PostGIS (tilesVetoriais.js), a partir de zooms menores e sem o limite de feições por tela. O clique
 * no lote segue abrindo a ficha; zonas, divisões e seções não tomam o clique e abrem pelo rótulo, como no modo normal.
 * O modo normal (GeoJSON) continua o padrão: o modo não muda sozinho com o zoom; abaixo do zoom mínimo do modo normal,
 * a mensagem "aproxime o mapa" lembra que os blocos mostram a camada já naquele zoom.
 */
const CadastroMapa = {
  _API: (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com',
  _map: null, _ibge: null, _resumo: null, _c: {}, _sel: null, _ficha: null, _mem: null, _t: null, _relogio: null,
  _modoTiles: false, _tv: null, _vTiles: 0, _tvNomes: '', _tvErro: 0,

  _defs: {
    quadras:     { rotulo: 'Quadras',             nome: 'Quadras (cadastro)',             geometria: 'poligono', zmin: 14, estilo: { color: '#8d4a00', weight: 2, fillColor: '#ffb74d', fillOpacity: 0.04 } },
    lotes:       { rotulo: 'Lotes',               nome: 'Lotes (cadastro)',               geometria: 'poligono', zmin: 16, estilo: { color: '#ad1457', weight: 1, fillColor: '#f48fb1', fillOpacity: 0.12 } },
    logradouros: { rotulo: 'Eixos de logradouro', nome: 'Eixos de logradouro (cadastro)', geometria: 'linha',    zmin: 14, estilo: { color: '#37474f', weight: 2, dashArray: '8 6' } },
  },

  /** junta as regras de estilo de uma janela, com o prefixo dela em cada seletor (também depois da vírgula), para o estilo não vazar para o painel */
  escopo(id, regras) { return regras.map(r => r.replace(/^[^{]+/, s => s.split(',').map(x => id + ' ' + x.trim()).join(','))).join(''); },
  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, casas) {
    const s = Number(v).toFixed(casas == null ? 2 : casas).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return s.join(',');
  },
  gmsGeo(graus, eixo) {             // 29°14'01,4520" S
    const a = Math.abs(graus); let g = Math.floor(a), m = Math.floor((a - g) * 60);
    let s = ((a - g) * 60 - m) * 60;
    if (s >= 59.99995) { s = 0; m++; } if (m >= 60) { m = 0; g++; }
    return g + '°' + String(m).padStart(2, '0') + "'" + s.toFixed(4).replace('.', ',').padStart(7, '0') + '" ' +
           (eixo === 'lat' ? (graus < 0 ? 'S' : 'N') : (graus < 0 ? 'W' : 'E'));
  },
  _cab() { return (window.Auth && Auth.headers) ? Auth.headers() : {}; },
  _logado() { return !!(window.Auth && Auth.token && Auth.token()); },

  async _get(caminho) {
    const r = await fetch(this._API + '/api/cadastro/' + this._ibge + caminho, { headers: this._cab() });
    if (r.status === 401) { const e = new Error('Entre com seu usuário para consultar o cadastro.'); e.status = 401; throw e; }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error((j && j.erro) || ('erro ' + r.status)); e.status = r.status; throw e; }
    return j;
  },

  /* ── início e município ─────────────────────────────────────────────── */
  iniciar(m) {
    if (!m || this._map === m) return;
    this._map = m; this._c = {}; this._sel = null; this._ibge = null; this._resumo = null;
    this._css(); this._vigiarBusca();
    m.on('moveend', () => { clearTimeout(this._t); this._t = setTimeout(() => this._atualizar(), 250); });
    m.on('click', e => this._cliqueTiles(e));
    this._modoTiles = false; this._tv = null;
    clearInterval(this._relogio);
    this._relogio = setInterval(() => this.verificar(), 4000);     // o município pode ser trocado sem recarregar a página
    this.verificar();
  },

  async verificar() {
    const ibge = window.SGA && SGA.config && SGA.config.codIBGE;
    const barra = document.getElementById('cad-toolbar');
    if (!ibge || !/^\d{7}$/.test(String(ibge))) { if (barra) barra.style.display = 'none'; return; }
    if (String(ibge) === String(this._ibge)) { if (barra && this._resumo) barra.style.display = this._resumo.disponivel ? '' : 'none'; return; }
    this._desligarTudo();
    this._ibge = String(ibge); this._resumo = null;
    try {
      const r = await fetch(this._API + '/api/cadastro/' + this._ibge + '/resumo');
      const j = r.ok ? await r.json() : { disponivel: false };
      if (String(ibge) !== this._ibge) return;                     // trocou de novo enquanto esperava
      this._resumo = j; if (window.StreetViewJanela) StreetViewJanela.preparar();
    } catch (e) { this._resumo = { disponivel: false }; this._ibge = null; }   // sem rede: tenta de novo na próxima volta
    const b = document.getElementById('cad-toolbar');
    if (b) {
      b.style.display = this._resumo && this._resumo.disponivel ? '' : 'none';
      const r = this._resumo || {};
      b.title = r.disponivel ? ('Cadastro carregado: ' + this.num(r.lotes, 0) + ' lotes, ' + this.num(r.quadras, 0) + ' quadras e ' +
                                this.num(r.logradouros, 0) + ' trechos de logradouro') : '';
    }
    const bt = document.getElementById('cad-tiles');
    if (bt) bt.style.display = this._resumo && this._resumo.disponivel && this._resumo.tiles ? '' : 'none';
  },

  _desligarTudo() {
    const m = this._map; if (!m) return;
    Object.keys(this._c).forEach(k => { const c = this._c[k]; if (c.ctrl) c.ctrl.abort(); if (m.hasLayer(c.camada)) m.removeLayer(c.camada); this._botao(k, false); });
    this._c = {};
    if (this._tv) { if (m.hasLayer(this._tv)) m.removeLayer(this._tv); this._tv = null; }
    if (this._modoTiles) {                                  // zonas e divisões voltam ao modo normal (carregam no próximo movimento)
      if (window.TerritoriosCadastro && TerritoriosCadastro.aoMudarModo) TerritoriosCadastro.aoMudarModo(false, false);
      if (window.ViabilidadeCadastro && ViabilidadeCadastro.aoMudarModo) ViabilidadeCadastro.aoMudarModo(false, false);
    }
    this._modoTiles = false; this._tvNomes = ''; this._botaoTiles();
    if (this._sel) { m.removeLayer(this._sel); this._sel = null; }
    this.fecharFicha(); this._status('');
    const res = document.getElementById('cad-res'); if (res) res.remove();
  },

  /* ── camadas ────────────────────────────────────────────────────────── */
  _camada(k) {
    if (this._c[k]) return this._c[k];
    const def = this._defs[k], self = this;
    const camada = L.geoJSON(null, {
      style: () => Object.assign({}, def.estilo),
      onEachFeature(f, l) {
        if (k === 'lotes') l.on('click', e => { if (self._captura) return; L.DomEvent.stopPropagation(e); self.abrirLote(f.properties.id); });
        if (k === 'logradouros') l.on('click', e => { if (self._ocupado()) return; L.DomEvent.stopPropagation(e); TerritoriosCadastro.abrirEntidade('logradouros', f.properties.id); });
        if (k !== 'lotes') l.bindTooltip(() => self.esc(k === 'quadras' ? 'Quadra ' + (f.properties.nome || 's/ nº') : (f.properties.nome || 'Logradouro sem denominação')), { sticky: true });
      },
    });
    return (this._c[k] = { camada, ligada: false, caixa: null, ctrl: null });
  },
  /** usado pelo painel "Camadas e estilos" */
  /* A busca do cadastro não é campo de login: o navegador às vezes a preenche sozinho com o e-mail salvo.
     O que aparecer nela sem o campo estar em uso (sem foco) não foi digitado e é apagado. */
  _vigiarBusca() {
    if (this._vigiaBusca) return; this._vigiaBusca = true;
    const campo = () => document.getElementById('cad-q');
    const emUso = el => document.activeElement === el;
    document.addEventListener('input', e => { const el = e.target; if (el && el.id === 'cad-q') { if (emUso(el)) this._qUsuario = el.value; else if (el.value) el.value = this._qUsuario || ''; } }, true);
    setInterval(() => { const el = campo(); if (el && !emUso(el) && el.value && el.value !== (this._qUsuario || '')) el.value = this._qUsuario || ''; }, 1500);
  },
  camadasParaPainel() {
    if (!this._map || !this._resumo || !this._resumo.disponivel) return [];
    const zt = (this._modoTiles && this._resumo.zoomMinimoTiles) || {};          // nos blocos vetoriais, o zoom mínimo é outro
    return Object.keys(this._defs).map(k => { const d = this._defs[k], c = this._camada(k); return { chave: k, nome: d.nome, camada: c.camada, ligada: c.ligada, estilo: d.estilo, geometria: d.geometria, zmin: zt[k] == null ? d.zmin : zt[k] }; });
  },
  _botao(k, on) { const b = document.getElementById('cad-' + k); if (b) b.className = on ? 'layer-btn on-blue' : 'layer-btn'; },
  _status(t, alerta) {
    const s = document.getElementById('cad-status'); if (!s) return;
    s.textContent = t || ''; s.style.color = alerta ? '#b23b00' : '';
  },

  toggle(k, forcar) {
    const m = this._map; if (!m || !this._defs[k]) return;
    if (!this._resumo || !this._resumo.disponivel) return;
    const c = this._camada(k);
    const ligar = forcar == null ? !c.ligada : !!forcar;
    if (ligar && !this._logado()) { this._status('Entre com seu usuário para ver o cadastro.', true); return; }
    c.ligada = ligar;
    if (ligar && !this._modoTiles) { if (!m.hasLayer(c.camada)) c.camada.addTo(m); }
    else { if (c.ctrl) c.ctrl.abort(); m.removeLayer(c.camada); c.camada.clearLayers(); c.caixa = null; }
    this._botao(k, ligar);
    this._atualizar();
  },

  _atualizar() {
    const m = this._map; if (!m || !this._resumo || !this._resumo.disponivel) return;
    if (this._modoTiles) return this._sincTiles();
    const z = m.getZoom(), falta = [];
    Object.keys(this._c).forEach(k => {
      const c = this._c[k], def = this._defs[k];
      if (!c.ligada) return;
      if (z < def.zmin) {
        if (c.caixa) { c.camada.clearLayers(); c.caixa = null; }
        falta.push(def.rotulo.toLowerCase() + ' a partir do zoom ' + def.zmin);
        return;
      }
      this._carregar(k);
    });
    const dica = falta.length ? Object.keys(this._c).filter(k => this._c[k].ligada && z < this._defs[k].zmin).map(k => this._dicaTiles(k)).find(Boolean) || '' : '';
    this._msgZoom = falta.length ? 'Aproxime o mapa: ' + falta.join('; ') + ' (zoom atual ' + z + ').' + dica : '';
    if (this._msgZoom || /^Aproxime/.test((document.getElementById('cad-status') || {}).textContent || '')) this._status(this._msgZoom);
  },

  async _carregar(k) {
    const m = this._map, c = this._c[k], def = this._defs[k];
    const vista = m.getBounds();
    if (c.caixa && c.caixa.contains(vista)) return;                // a área da tela já está carregada
    const area = vista.pad(0.25);
    if (c.ctrl) c.ctrl.abort();
    const ctrl = c.ctrl = new AbortController();
    const bbox = [area.getWest(), area.getSouth(), area.getEast(), area.getNorth()].map(v => v.toFixed(6)).join(',');
    try {
      const r = await fetch(this._API + '/api/cadastro/' + this._ibge + '/camada/' + k + '?bbox=' + bbox, { headers: this._cab(), signal: ctrl.signal });
      if (r.status === 401) { this._status('Sessão encerrada: entre de novo para ver o cadastro.', true); return; }
      if (!r.ok) { this._status('Não foi possível carregar ' + def.rotulo.toLowerCase() + ' agora.', true); return; }
      let fc = await r.json(), carregada = area;
      if (ctrl.signal.aborted || !c.ligada) return;
      if (fc.truncado) {
        // A área pedida inclui uma margem em volta da tela (para arrastar sem recarregar). Se com a margem não coube,
        // pede só o que está na tela: em monitor largo, a tela cabe no limite e a margem é que passava dele.
        const bboxTela = [vista.getWest(), vista.getSouth(), vista.getEast(), vista.getNorth()].map(v => v.toFixed(6)).join(',');
        const r2 = await fetch(this._API + '/api/cadastro/' + this._ibge + '/camada/' + k + '?bbox=' + bboxTela, { headers: this._cab(), signal: ctrl.signal });
        if (r2.ok) { const fc2 = await r2.json(); if (ctrl.signal.aborted || !c.ligada) return; if (!fc2.truncado) { fc = fc2; carregada = vista; } }
      }
      c.camada.clearLayers(); c.camada.addData(fc);
      c.caixa = fc.truncado ? null : carregada;
      if (window.CamadasMapa && CamadasMapa._est && CamadasMapa._est['cad:' + k]) CamadasMapa._aplicarEstilo('cad:' + k);
      if (window.TematicoMapa) TematicoMapa.reaplicar('cad:' + k);      // o tema vale também para as feições que acabaram de chegar
      if (window.CamadasMapa && CamadasMapa._reordenar) CamadasMapa._reordenar();
      if (this._sel) this._sel.bringToFront();
      this._status(fc.truncado ? ('Há mais ' + def.rotulo.toLowerCase() + ' nesta área do que cabe de uma vez (' + this.num(fc.total, 0) + ' mostrados): aproxime o mapa.') : (this._msgZoom || this._avisoTiles || ''), fc.truncado || !!(!this._msgZoom && this._avisoTiles));
    } catch (e) {
      if (e.name !== 'AbortError') this._status('Não foi possível carregar ' + def.rotulo.toLowerCase() + ' agora.', true);
    }
  },

  /* ── busca ──────────────────────────────────────────────────────────── */
  async buscar() {
    const campo = document.getElementById('cad-q'); if (!campo) return;
    const q = campo.value.trim();
    let caixa = document.getElementById('cad-res');
    if (q.length < 2) { if (caixa) caixa.remove(); this._status('Digite pelo menos 2 caracteres para buscar.', true); return; }
    if (!this._logado()) { this._status('Entre com seu usuário para buscar no cadastro.', true); return; }
    if (!caixa) {
      caixa = document.createElement('div'); caixa.id = 'cad-res'; caixa.className = 'cdt-res';
      (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(caixa);
    }
    caixa.innerHTML = '<div class="cdt-nota">Buscando…</div>';
    try {
      const r = await this._get('/busca?q=' + encodeURIComponent(q));
      this._status('');
      const E = x => this.esc(x), linhas = [];
      r.lotes.forEach(l => linhas.push('<button class="cdt-item" data-t="lote" data-id="' + l.id + '" data-lat="' + l.lat + '" data-lon="' + l.lon + '">' +
        '<b>Lote ' + E(l.cod_lote || 's/ código') + '</b> · inscrição ' + E(l.inscricao || 'não informada') + (String(l.id) === q || !l.cod_lote ? ' · id ' + l.id : '') + '</button>'));
      r.quadras.forEach(x => linhas.push('<button class="cdt-item" data-t="quadra" data-lat="' + x.lat + '" data-lon="' + x.lon + '"><b>Quadra ' + E(x.nome) + '</b>' +
        (x.situacao ? ' · ' + E(x.situacao) : '') + '</button>' +
        (window.AnexosCadastro ? '<button class="cdt-b" data-anx="' + x.id + '" data-nome="' + E(x.nome) + '" style="margin:0 0 6px 8px" title="Arquivos anexados a esta quadra">📎 Anexos da quadra ' + E(x.nome) + '</button>' : '')));
      r.logradouros.forEach(x => linhas.push('<button class="cdt-item" data-t="rua" data-bbox="' + (x.bbox || []).join(',') + '"><b>' + E(x.nome) + '</b> · ' +
        x.trechos + (x.trechos === 1 ? ' trecho' : ' trechos') + '</button>'));
      caixa.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h4>Resultado da busca por “' + E(q) + '”</h4>' +
        (r.retirado ? '<div class="cdt-nota">O lote id ' + r.retirado.id + ' não está mais no cadastro: foi retirado em ' +
          E(new Date(r.retirado.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + '. <button class="cdt-b" data-hist="' + r.retirado.id + '">Ver histórico</button></div>' : '') +
        (linhas.length ? linhas.join('') : (r.retirado ? '' : '<div class="cdt-nota">Nada encontrado no cadastro deste município.</div>'));
      caixa.querySelector('.cdt-x').onclick = () => caixa.remove();
      caixa.querySelectorAll('[data-hist]').forEach(b => { b.onclick = () => this.abrirHistorico({ camada: 'lotes', id: +b.dataset.hist, titulo: 'Lote ' + b.dataset.hist }); });
      caixa.querySelectorAll('.cdt-item').forEach(b => { b.onclick = () => this._irPara(b.dataset); });
      caixa.querySelectorAll('[data-anx]').forEach(b => { b.onclick = () => AnexosCadastro.abrirFeicao('quadras', +b.dataset.anx, 'Quadra ' + b.dataset.nome + ' — anexos'); });
    } catch (e) { caixa.remove(); this._status(e.message, true); }
  },
  _irPara(d) {
    const m = this._map;
    if (d.t === 'lote') { this.toggle('lotes', true); m.setView([+d.lat, +d.lon], Math.max(m.getZoom(), 19)); this.abrirLote(+d.id); }
    else if (d.t === 'quadra') { this.toggle('quadras', true); m.setView([+d.lat, +d.lon], Math.max(m.getZoom(), 18)); }
    else if (d.t === 'rua' && d.bbox) {
      const b = d.bbox.split(',').map(Number);
      this.toggle('logradouros', true);
      m.fitBounds([[b[1], b[0]], [b[3], b[2]]], { maxZoom: 18, padding: [30, 30] });
    }
  },

  /* ── ficha do lote ──────────────────────────────────────────────────── */
  async abrirLote(id) {
    const m = this._map; if (!m) return;
    if (window.CamadasMunicipio) CamadasMunicipio.fecharPainel();          // ocupa o mesmo lugar
    let p = document.getElementById('cad-ficha');
    if (!p) {
      p = document.createElement('div'); p.id = 'cad-ficha'; p.className = 'cdt-painel';
      (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p);
      L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    }
    p.innerHTML = '<div class="cdt-nota">Carregando a ficha do lote…</div>';
    if (window.Visualizador360) Visualizador360.fichaAberta();
    try {
      const f = this._ficha = await this._get('/lote/' + id);
      if (this._sel) m.removeLayer(this._sel);
      this._sel = L.geoJSON(f.geometria, { style: { color: '#ffd600', weight: 4, fillColor: '#ffd600', fillOpacity: 0.18 }, interactive: false }).addTo(m);
      const E = x => this.esc(x), N = (v, c) => this.num(v, c);
      const linha = (rot, val) => '<tr><th>' + rot + '</th><td>' + val + '</td></tr>';
      const extras = Object.keys(f.atributos || {}).filter(k => f.atributos[k] != null && f.atributos[k] !== '');
      p.innerHTML =
        '<button class="cdt-x" title="Fechar">×</button>' +
        '<h3>Lote ' + E(f.cod_lote || 's/ código') + (f.quadra ? ' · Quadra ' + E(f.quadra.nome) : '') + '</h3>' +
        '<table class="cdt-tab">' +
          linha('Inscrição imobiliária', f.inscricao ? E(f.inscricao) : '<i>não informada na base</i>') +
          linha('Quadra', f.quadra ? E(f.quadra.nome) + (f.quadra.situacao ? ' (' + E(f.quadra.situacao) + ')' : '') : '<i>não identificada</i>') +
          linha('Área', N(f.area_m2, 2) + ' m²') +
          linha('Perímetro', N(f.perimetro_m, 2) + ' m') +
          linha('Logradouros', f.logradouros.length ? f.logradouros.map(r => E(r.nome) + ' <span class="cdt-cinza">(eixo a ' + N(r.distancia_m, 1) + ' m)</span>').join('<br>') : '<i>nenhum eixo a até 40 m</i>') +
          linha('Centro (UTM ' + E(f.src.fuso) + ')', 'E ' + N(f.centro.e, 2) + ' m<br>N ' + N(f.centro.n, 2) + ' m') +
          linha('Centro (geográfica)', this.gmsGeo(f.centro.lat, 'lat') + '<br>' + this.gmsGeo(f.centro.lon, 'lon')) +
        '</table>' +
        (f.partes > 1 ? '<div class="cdt-aviso">Este lote tem ' + f.partes + ' partes na base.</div>' : '') +
        (extras.length ? '<details><summary>Outros dados do arquivo de origem (' + extras.length + ')</summary><table class="cdt-tab">' +
          extras.map(k => linha(E(k), E(typeof f.atributos[k] === 'object' ? JSON.stringify(f.atributos[k]) : f.atributos[k]))).join('') + '</table></details>' : '') +
        '<div class="cdt-nota">Datum ' + E(f.src.datum) + ' · área e perímetro no plano UTM (EPSG:' + f.src.epsg + ')' +
          (f.origem ? ' · origem: ' + E(f.origem) : '') + '</div>' +
        '<div class="cdt-acoes">' +
          '<button class="cdt-b cdt-pri" id="cdt-mem">📐 Memorial descritivo</button>' +
          (window.CroquiLocalizacao ? '<button class="cdt-b" id="cdt-croqui" title="Croqui de localização para imprimir ou salvar em PDF: o mapa com as camadas ligadas, na posição e na escala que você escolher, e os dados do lote, das unidades e dos boletins">🗺 Croqui</button>' : '') +
          '<button class="cdt-b" id="cdt-zoom">🔍 Aproximar</button>' +
          '<button class="cdt-b" id="cdt-sv" title="Abre o Street View do Google no ponto central do lote, em outra janela">🚶 Street View</button>' +
          (window.Imagens360 ? '<button class="cdt-b" id="cdt-360" title="Abre a imagem 360° mais próxima do centro do lote (das camadas que você pode ver), olhando para ele">🌐 360°</button>' : '') +
          '<button class="cdt-b" id="cdt-hist" title="Alterações registradas deste lote">🕘 Histórico</button>' +
          (window.ViabilidadeCadastro && ViabilidadeCadastro.habilitado() ? '<button class="cdt-b" id="cdt-viab" title="Consulta de viabilidade deste lote pelo zoneamento: edificação, parcelamento e atividades (CNAE), com a consulta prévia para imprimir">✅ Viabilidade</button>' : '') +
        '</div><div id="cdt-docs"></div><div id="cdt-adm"></div><div id="cdt-cib"></div><div id="cdt-trib"></div><div id="cdt-div"></div><div id="cdt-edif"></div><div id="cdt-bic"></div><div id="cdt-anexos"></div>';
      p.querySelector('.cdt-x').onclick = () => this.fecharFicha();
      p.querySelector('#cdt-zoom').onclick = () => m.fitBounds(this._sel.getBounds(), { maxZoom: 20, padding: [60, 60] });
      p.querySelector('#cdt-mem').onclick = () => this.abrirMemorial(f.id);
      if (p.querySelector('#cdt-croqui')) p.querySelector('#cdt-croqui').onclick = () => CroquiLocalizacao.abrir(f.id);
      p.querySelector('#cdt-sv').onclick = () => this.streetView(f.centro.lat, f.centro.lon);
      if (p.querySelector('#cdt-360')) p.querySelector('#cdt-360').onclick = () => Imagens360.melhorNoPonto(f.centro.lat, f.centro.lon, 'do centro do lote');
      p.querySelector('#cdt-hist').onclick = () => this.abrirHistorico({ camada: 'lotes', id: f.id, titulo: 'Lote ' + (f.cod_lote || f.id) });
      if (p.querySelector('#cdt-viab')) p.querySelector('#cdt-viab').onclick = () => ViabilidadeCadastro.abrirConsulta(f.id);
      if (window.DocumentosModelos) DocumentosModelos.naFeicao(p.querySelector('#cdt-docs'), 'cad:lotes', f.id);
      if (window.SinterCib) SinterCib.naFichaDoLote(p.querySelector('#cdt-cib'), f.id);
      if (window.TributarioCadastro) TributarioCadastro.naFichaDoLote(p.querySelector('#cdt-trib'), f.id);
      if (window.TerritoriosCadastro) TerritoriosCadastro.naFichaDoLote(p.querySelector('#cdt-div'), f.id);
      if (window.EdificacoesCadastro) EdificacoesCadastro.naFichaDoLote(p.querySelector('#cdt-edif'), f.id);
      if (window.BicCadastro) BicCadastro.naFicha(p.querySelector('#cdt-bic'), f.id);
      if (window.AnexosCadastro) AnexosCadastro.naFeicao(p.querySelector('#cdt-anexos'), 'lotes', f.id);
      this._pode('edicao:lotes').then(adm => { const a = document.getElementById('cdt-adm'); if (!a || !adm || !this._ficha || this._ficha.id !== f.id) return;
        a.innerHTML = '<div class="cdt-acoes"><button class="cdt-b" id="cdt-corr">✎ Corrigir dados</button><button class="cdt-b" id="cdt-exc">🗑 Excluir do cadastro</button></div><div id="cdt-form"></div>';
        a.querySelector('#cdt-corr').onclick = () => this._formFicha('corrigir');
        a.querySelector('#cdt-exc').onclick = () => this._formFicha('excluir'); });
    } catch (e) { p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><div class="cdt-aviso">' + this.esc(e.message) + '</div>'; p.querySelector('.cdt-x').onclick = () => this.fecharFicha(); }
  },
  fecharFicha() {
    const p = document.getElementById('cad-ficha'); if (p) p.remove();
    if (this._sel && this._map) { this._map.removeLayer(this._sel); this._sel = null; }
    this._ficha = null;
  },

  /* ── memorial descritivo ────────────────────────────────────────────── */
  _opMem: { sentido: 'horario', inicio: 'norte', colineares: '1', tolerancia: '0.001', prefixo: 'P', primeiro: '1', quadro: 'medio', resp: '', registro: '' },

  /** alvo: id de um lote do cadastro, ou { geometria, nome } de um polígono desenhado */
  async abrirMemorial(alvo) {
    const id = alvo; this._memAlvo = alvo;
    if (!this._ibge) await this.verificar();
    let d = document.getElementById('cad-mem');
    if (!d) {
      d = document.createElement('div'); d.id = 'cad-mem'; d.className = 'cdt-modal';
      document.body.appendChild(d);
    }
    const o = this._opMem, sel = (v, a) => (String(v) === String(a) ? ' selected' : '');
    d.innerHTML =
      '<div class="cdt-jan"><div class="cdt-barra">' +
        '<b>Memorial descritivo</b>' +
        '<label>Sentido <select id="cdm-sentido"><option value="horario"' + sel(o.sentido, 'horario') + '>horário</option><option value="anti"' + sel(o.sentido, 'anti') + '>anti-horário</option></select></label>' +
        '<label>Ponto inicial <select id="cdm-inicio"></select></label>' +
        '<label>Numeração <input id="cdm-prefixo" type="text" maxlength="5" value="' + this.esc(o.prefixo) + '" style="width:44px" title="Prefixo dos vértices (até 4 letras e hífen)">' +
          '<input id="cdm-primeiro" type="number" min="0" max="9999" value="' + this.esc(o.primeiro) + '" style="width:56px" title="Número do primeiro vértice"></label>' +
        '<label title="Vértices que ficam no alinhamento entre o anterior e o seguinte"><input id="cdm-col" type="checkbox"' + (o.colineares === '1' ? ' checked' : '') + '> eliminar colineares até ' +
          '<select id="cdm-tol"><option value="0.001"' + sel(o.tolerancia, '0.001') + '>1 mm</option><option value="0.01"' + sel(o.tolerancia, '0.01') + '>1 cm</option>' +
          '<option value="0.02"' + sel(o.tolerancia, '0.02') + '>2 cm</option><option value="0.05"' + sel(o.tolerancia, '0.05') + '>5 cm</option><option value="0.1"' + sel(o.tolerancia, '0.1') + '>10 cm</option></select></label>' +
        '<label>Croqui <select id="cdm-quadro"><option value="proximo"' + sel(o.quadro, 'proximo') + '>próximo</option><option value="medio"' + sel(o.quadro, 'medio') + '>médio</option><option value="amplo"' + sel(o.quadro, 'amplo') + '>amplo</option></select></label>' +
        '<label>Responsável técnico <input id="cdm-resp" type="text" maxlength="80" value="' + this.esc(o.resp) + '" style="width:170px"></label>' +
        '<label>Registro <input id="cdm-reg" type="text" maxlength="40" value="' + this.esc(o.registro) + '" style="width:110px" placeholder="CREA/CAU/CFT nº"></label>' +
        '<span style="flex:1"></span>' +
        '<button class="cdt-b cdt-pri" id="cdm-print">🖨 Imprimir / salvar em PDF</button>' +
        '<button class="cdt-b" id="cdm-copiar">📋 Copiar a descrição</button>' +
        '<button class="cdt-b" id="cdm-csv">⬇ Vértices (CSV)</button>' +
        '<button class="cdt-b" id="cdm-dxf" title="Perímetro, vértices, medidas, azimutes e confrontantes em camadas separadas, em coordenadas UTM">⬇ DXF</button>' +
        '<button class="cdt-b" id="cdm-aux" hidden title="De onde saem os confrontantes que não estão no cadastro: rio, faixa, gleba, divisa informada à mão">Camada auxiliar</button>' +
        '<button class="cdt-b" id="cdm-fechar">Fechar</button>' +
      '</div><div id="cdm-auxf"></div><div class="cdt-folha" id="cdm-folha"><div class="cdt-nota">Calculando…</div></div></div>';
    const refaz = () => this._calcularMemorial(id);
    ['cdm-sentido', 'cdm-inicio', 'cdm-col', 'cdm-tol', 'cdm-prefixo', 'cdm-primeiro'].forEach(i => { d.querySelector('#' + i).onchange = refaz; });
    ['cdm-quadro', 'cdm-resp', 'cdm-reg'].forEach(i => { d.querySelector('#' + i).onchange = () => { this._lerOpcoes(); this._desenharMemorial(); }; });
    d.querySelector('#cdm-fechar').onclick = () => d.remove();
    d.querySelector('#cdm-print').onclick = () => this.imprimirMemorial();
    d.querySelector('#cdm-copiar').onclick = () => this._copiar();
    d.querySelector('#cdm-csv').onclick = () => this._csv();
    d.querySelector('#cdm-dxf').onclick = () => this._baixarDxf();
    const aux = d.querySelector('#cdm-aux'); this._admin().then(a => { aux.hidden = !a; }); aux.onclick = () => this._auxiliar(d.querySelector('#cdm-auxf'), refaz);
    this._opcoesInicio(0);
    await this._calcularMemorial(id);
  },
  /** F132: o administrador escolhe a camada auxiliar de confrontantes do município */
  async _auxiliar(el, refaz) {
    if (el.innerHTML) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="cdt-caixa cdt-nota">Lendo as camadas…</div>'; const E = x => this.esc(x);
    let r; try { r = await this._get('/memorial/auxiliar'); } catch (e) { el.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const a = r.auxiliar || {}, cs = r.camadas || [], op = (v, t, s) => '<option value="' + E(v) + '"' + (String(v) === String(s) ? ' selected' : '') + '>' + E(t) + '</option>';
    el.innerHTML = '<div class="cdt-barra"><span class="cdt-nota" style="flex-basis:100%">Os confrontantes que não estão no cadastro podem sair de uma camada de linhas ou polígonos do município. O texto do campo escolhido vai para o memorial de qualquer usuário.</span>' +
      '<label>Camada <select id="cda-cam">' + op('', cs.length ? 'nenhuma' : 'nenhuma camada de linhas ou polígonos', a.vetorial_id || '') + cs.map(c => op(c.id, c.nome, a.vetorial_id)).join('') + '</select></label> ' +
      '<label>Campo com o nome <select id="cda-campo"></select></label> <label>Até <input id="cda-alc" type="text" inputmode="decimal" value="' + this.num(a.alcance_m || 1, 2) + '" style="width:56px"> m da divisa</label> ' +
      '<label>Usar <select id="cda-ord">' + op('1', 'antes dos lotes vizinhos', a.antes_dos_lotes === false ? '0' : '1') + op('0', 'só onde não há lote vizinho', a.antes_dos_lotes === false ? '0' : '1') + '</select></label> ' +
      '<button class="cdt-b cdt-pri" id="cda-ok">Gravar</button> <span class="cdt-nota" id="cda-msg"></span></div>';
    const g = i => el.querySelector('#' + i), campos = () => { const c = cs.find(x => String(x.id) === g('cda-cam').value); g('cda-campo').innerHTML = c ? c.campos.map(k => op(k, k, a.campo)).join('') : ''; g('cda-campo').disabled = !c; };
    g('cda-cam').onchange = campos; campos();
    g('cda-ok').onclick = async () => {
      try { await this._enviar('PUT', '/memorial/auxiliar', { vetorial_id: g('cda-cam').value || null, campo: g('cda-campo').value, alcance_m: g('cda-alc').value, antes_dos_lotes: g('cda-ord').value === '1' }); g('cda-msg').textContent = 'Gravado.'; await refaz(); }
      catch (e) { g('cda-msg').textContent = e.message; }
    };
  },
  _opcoesInicio(n) {
    const s = document.getElementById('cdm-inicio'); if (!s) return;
    const o = this._opMem;
    let h = [['norte', 'vértice mais ao norte'], ['sul', 'mais ao sul'], ['leste', 'mais a leste'], ['oeste', 'mais a oeste']]
      .map(x => '<option value="' + x[0] + '"' + (o.inicio === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('');
    for (let k = 2; k <= n; k++) h += '<option value="' + k + '"' + (o.inicio === String(k) ? ' selected' : '') + '>' + k + 'º vértice a partir do norte</option>';
    s.innerHTML = h;
    if (!s.value) { s.value = 'norte'; o.inicio = 'norte'; }
  },
  _lerOpcoes() {
    const v = i => { const e = document.getElementById(i); return e ? e.value : ''; }, o = this._opMem;
    o.sentido = v('cdm-sentido') || 'horario'; o.inicio = v('cdm-inicio') || 'norte';
    o.colineares = document.getElementById('cdm-col') && document.getElementById('cdm-col').checked ? '1' : '0';
    o.tolerancia = v('cdm-tol') || '0.001';
    o.prefixo = /^[A-Za-z]{0,4}-?$/.test(v('cdm-prefixo')) ? v('cdm-prefixo') : 'P';
    o.primeiro = /^\d{1,4}$/.test(v('cdm-primeiro')) ? v('cdm-primeiro') : '1';
    o.quadro = v('cdm-quadro') || 'medio'; o.resp = v('cdm-resp').trim(); o.registro = v('cdm-reg').trim();
    return o;
  },
  async _calcularMemorial(id) {
    const o = this._lerOpcoes(), folha = document.getElementById('cdm-folha'); if (!folha) return;
    folha.innerHTML = '<div class="cdt-nota">Calculando…</div>';
    try {
      const qs = 'sentido=' + o.sentido + '&inicio=' + encodeURIComponent(o.inicio) + '&colineares=' + o.colineares + '&tolerancia=' + o.tolerancia +
                 '&prefixo=' + encodeURIComponent(o.prefixo) + '&primeiro=' + o.primeiro;
      if (id && typeof id === 'object') {
        if (!this._logado()) throw new Error('Entre com seu usuário para gerar o memorial.');
        const r = await fetch(this._API + '/api/cadastro/' + this._ibge + '/memorial', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, this._cab()),
          body: JSON.stringify({ geometria: id.geometria, nome: id.nome, opcoes: { sentido: o.sentido, inicio: o.inicio, colineares: o.colineares, tolerancia: o.tolerancia, prefixo: o.prefixo, primeiro: o.primeiro } }) });
        let j = null; try { j = await r.json(); } catch (_) {}
        if (!r.ok) throw new Error(r.status === 401 ? 'Sessão encerrada: entre de novo para gerar o memorial.' : (j && j.erro) || ('erro ' + r.status));
        this._mem = j;
      } else this._mem = await this._get('/lote/' + id + '/memorial?' + qs);
      const nNorte = this._mem.vertices.length;
      this._opcoesInicio(nNorte);
      this._desenharMemorial();
    } catch (e) { this._mem = null; folha.innerHTML = '<div class="cdt-aviso">' + this.esc(e.message) + '</div>'; }
  },

  /* documento do memorial (HTML usado na tela e na impressão) */
  _documento() {
    const d = this._mem, o = this._opMem, E = x => this.esc(x), N = (v, c) => this.num(v, c);
    const mun = d.municipio && d.municipio.nome ? d.municipio.nome + (d.municipio.uf ? '/' + d.municipio.uf : '') : 'código IBGE ' + d.municipio.cod_ibge;
    const imovel = d.lote ? 'Lote ' + (d.lote.cod_lote || 'sem código') + (d.lote.quadra ? ', Quadra ' + d.lote.quadra.nome : '') : ((d.imovel && d.imovel.nome) || 'Polígono desenhado');
    const mc = Math.abs(d.src.meridianoCentral) + '° ' + (d.src.meridianoCentral < 0 ? 'W' : 'E');
    const quando = new Date(d.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    let tab = '';
    d.vertices.forEach((v, i) => {
      const l = d.lados[i];
      tab += '<tr><td>' + E(v.nome) + '</td><td class="n">' + N(v.e, 3) + '</td><td class="n">' + N(v.n, 3) + '</td>' +
        '<td class="g">' + this.gmsGeo(v.lat, 'lat') + '</td><td class="g">' + this.gmsGeo(v.lon, 'lon') + '</td>' +
        '<td class="g">' + E(l.de) + '–' + E(l.para) + '</td><td class="g">' + E(l.azimuteTxt) + '</td><td class="g">' + E(l.rumo) + '</td><td class="n">' + N(l.distancia, 2) + '</td>' +
        '<td>' + E(l.confrontanteTxt.charAt(0).toUpperCase() + l.confrontanteTxt.slice(1)) + '</td></tr>';
    });
    return '<div class="doc">' +
      '<h1>MEMORIAL DESCRITIVO</h1>' +
      '<table class="id">' +
        '<tr><th>Imóvel</th><td>' + E(imovel) + '</td><th>Município</th><td>' + E(mun) + '</td></tr>' +
        '<tr><th>Inscrição imobiliária</th><td>' + (!d.lote ? 'não se aplica (polígono desenhado)' : d.lote.inscricao ? E(d.lote.inscricao) : 'não informada na base') + '</td><th>Sistema de referência</th><td>SIRGAS 2000 · UTM fuso ' + E(d.src.fuso) + ' · MC ' + mc + ' (EPSG:' + d.src.epsg + ')</td></tr>' +
        '<tr><th>Área</th><td>' + N(d.area_m2, 2) + ' m²</td><th>Perímetro</th><td>' + N(d.perimetro_m, 2) + ' m</td></tr>' +
      '</table>' +
      '<h2>Descrição do perímetro</h2><p class="txt">' + E(d.texto) + '</p>' +
      '<h2>Vértices, lados e confrontantes</h2>' +
      '<table class="v"><thead><tr><th>Vértice</th><th>E (m)</th><th>N (m)</th><th>Latitude</th><th>Longitude</th><th>Lado</th><th>Azimute</th><th>Rumo</th><th>Distância (m)</th><th>Confrontante</th></tr></thead><tbody>' + tab + '</tbody></table>' +
      '<div class="bloco"><h2>Croqui de localização</h2><div class="croqui">' + this._croqui(d, o.quadro) + '</div></div>' +
      '<h2>Observações</h2><ul class="obs">' + d.avisos.map(a => '<li>' + E(a) + '</li>').join('') +
        '<li>Azimutes, distâncias, área e perímetro calculados no plano de projeção UTM; o norte do croqui é o da quadrícula.</li></ul>' +
      '<div class="ass"><div>______________________________________<br>' + (o.resp ? E(o.resp) : 'Responsável técnico') + '<br>' + (o.registro ? E(o.registro) : 'Registro profissional nº ____________') + '</div></div>' +
      '<div class="rod">Gerado pelo SGA em ' + E(quando) + ' a partir da base cadastral carregada no sistema.</div>' +
    '</div>';
  },
  _cssDoc() {
    return '.doc{font:12px/1.5 "Segoe UI",Arial,sans-serif;color:#111}' +
      '.doc h1{font-size:17px;text-align:center;margin:0 0 12px;letter-spacing:.5px}.doc h2{font-size:12.5px;margin:14px 0 5px;border-bottom:1px solid #999;padding-bottom:2px}' +
      '.doc table{border-collapse:collapse;width:100%}.doc th,.doc td{border:1px solid #888;padding:3px 6px;text-align:left;vertical-align:top}' +
      '.doc table.id th{background:#eee;width:16%;white-space:nowrap}.doc table.v{font-size:10px}.doc table.v th{background:#eee}.doc td.n,.doc td.g{white-space:nowrap}.doc td.n{text-align:right}.doc table.v th,.doc table.v td{padding:3px 4px}' +
      '.doc .txt{text-align:justify;margin:0}.doc .croqui{text-align:center}.doc .croqui svg{max-width:100%;height:auto;border:1px solid #888}' +
      '.doc .obs{margin:4px 0 0 18px;padding:0;font-size:11px}.doc .ass{margin-top:44px;text-align:center}.doc .rod{margin-top:14px;font-size:9.5px;color:#555;text-align:right}' +
      '.doc tr,.doc .bloco,.doc .ass{page-break-inside:avoid;break-inside:avoid}.doc h2{page-break-after:avoid;break-after:avoid}';
  },
  _desenharMemorial() {
    const folha = document.getElementById('cdm-folha'); if (!folha || !this._mem) return;
    folha.innerHTML = '<style>' + this._cssDoc() + '</style>' + this._documento();
  },

  /* croqui em SVG, no plano UTM (norte da quadrícula para cima) */
  _croqui(d, quadro) {
    const E = x => this.esc(x);
    const pts = d.vertices.map(v => [v.e, v.n]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const fator = quadro === 'proximo' ? 0.30 : quadro === 'amplo' ? 2.2 : 0.9;
    const folga = Math.max(8, Math.max(x1 - x0, y1 - y0) * fator);
    x0 -= folga; x1 += folga; y0 -= folga; y1 += folga;
    const W = 720, H = 500;
    const esc = Math.min(W / (x1 - x0), H / (y1 - y0));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const X = e => (W / 2 + (e - cx) * esc), Y = n => (H / 2 - (n - cy) * esc);
    const P = p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1);
    const dentro = (x, y, m) => x > m && x < W - m && y > m && y < H - m;
    const centro = an => { let sx = 0, sy = 0; an.forEach(p => { sx += p[0]; sy += p[1]; }); return [sx / an.length, sy / an.length]; };
    const aneis = g => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).map(p => p[0]).filter(Boolean);
    const linhas = g => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="Arial, sans-serif">' +
      '<defs><clipPath id="cdq"><rect x="0" y="0" width="' + W + '" height="' + H + '"/></clipPath></defs><rect width="' + W + '" height="' + H + '" fill="#fff"/><g clip-path="url(#cdq)">';
    // lotes vizinhos: primeiro os contornos, depois os códigos; código que cairia sobre outro não é escrito
    // (com centenas de lotes na folha, entram os dos confrontantes e os que couberem)
    const viz = (d.croqui.vizinhos || []), muitos = viz.length > 80, rot = [], caixas = [];
    viz.forEach(v => aneis(v.geom).forEach(an => {
      s += '<polygon points="' + an.map(P).join(' ') + '" fill="' + (v.confronta ? '#efefef' : '#fafafa') + '" stroke="' + (muitos && !v.confronta ? '#c4c4c4' : '#9a9a9a') + '" stroke-width="' + (muitos && !v.confronta ? 0.5 : 0.8) + '"/>';
      const c = centro(an); rot.push({ v, x: X(c[0]), y: Y(c[1]) });
    }));
    rot.sort((a, b) => (b.v.confronta ? 1 : 0) - (a.v.confronta ? 1 : 0)).forEach(r => {
      if (!r.v.curto || r.v.dentro || !dentro(r.x, r.y, 14)) return;
      const w = String(r.v.curto).length * 5.6 + 4, h = 12, cx0 = r.x - w / 2, cy0 = r.y - h / 2;
      if (caixas.some(k => cx0 < k[0] + k[2] && cx0 + w > k[0] && cy0 < k[1] + k[3] && cy0 + h > k[1])) return;
      caixas.push([cx0, cy0, w, h]);
      s += '<text x="' + r.x.toFixed(1) + '" y="' + r.y.toFixed(1) + '" font-size="9.5" fill="' + (r.v.confronta ? '#333' : '#777') + '" text-anchor="middle" dominant-baseline="middle">' + E(r.v.curto) + '</text>';
    });
    // eixos de logradouro e confrontantes da camada auxiliar, com o nome uma vez para cada
    const nomeados = new Set();
    (d.croqui.eixos || []).concat(d.croqui.auxiliares || []).forEach(e => linhas(e.geom).concat(aneis(e.geom)).forEach(l => {
      s += '<polyline points="' + l.map(P).join(' ') + '" fill="none" stroke="#777" stroke-width="1" stroke-dasharray="7 5"/>';
      if (!e.nome || nomeados.has(e.nome)) return;
      for (let i = 0; i < l.length - 1; i++) {
        const a = l[i], b = l[i + 1], mx = X((a[0] + b[0]) / 2), my = Y((a[1] + b[1]) / 2);
        const comp = Math.hypot(X(b[0]) - X(a[0]), Y(b[1]) - Y(a[1]));
        if (!dentro(mx, my, 40) || comp < e.nome.length * 5.2) continue;
        let ang = Math.atan2(Y(b[1]) - Y(a[1]), X(b[0]) - X(a[0])) * 180 / Math.PI;
        if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        s += '<text transform="translate(' + mx.toFixed(1) + ',' + my.toFixed(1) + ') rotate(' + ang.toFixed(1) + ')" y="-4" font-size="10" fill="#333" text-anchor="middle">' + E(e.nome) + '</text>';
        nomeados.add(e.nome); break;
      }
    }));
    // o lote
    s += '<polygon points="' + pts.map(P).join(' ') + '" fill="#ffe9a8" fill-opacity="0.75" stroke="#111" stroke-width="2"/>';
    const c0 = centro(pts);
    d.lados.forEach((l, i) => {
      const a = pts[i], b = pts[(i + 1) % pts.length], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (Math.hypot(X(b[0]) - X(a[0]), Y(b[1]) - Y(a[1])) < 34) return;          // lado curto demais no desenho: a medida fica só na tabela
      let ang = Math.atan2(Y(b[1]) - Y(a[1]), X(b[0]) - X(a[0])) * 180 / Math.PI;
      if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      const vx = c0[0] - mx, vy = c0[1] - my, vn = Math.hypot(vx, vy) || 1;      // puxa a medida para dentro do lote
      const tx = X(mx) + (vx / vn) * 9, ty = Y(my) - (vy / vn) * 9;
      s += '<text transform="translate(' + tx.toFixed(1) + ',' + ty.toFixed(1) + ') rotate(' + ang.toFixed(1) + ')" font-size="9.5" fill="#111" text-anchor="middle" dominant-baseline="middle">' + this.num(l.distancia, 2) + '</text>';
    });
    d.vertices.forEach((v, i) => {
      const p = pts[i], vx = p[0] - c0[0], vy = p[1] - c0[1], vn = Math.hypot(vx, vy) || 1;
      const px = X(p[0]), py = Y(p[1]);
      s += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="2.8" fill="#111"/>' +
           '<text x="' + (px + (vx / vn) * 13).toFixed(1) + '" y="' + (py - (vy / vn) * 13).toFixed(1) + '" font-size="10.5" font-weight="bold" fill="#000" text-anchor="middle" dominant-baseline="middle" ' +
           'stroke="#fff" stroke-width="2.5" paint-order="stroke">' + E(v.nome) + '</text>';
    });
    s += '</g>';
    // norte da quadrícula e escala gráfica
    s += '<g transform="translate(' + (W - 36) + ',44)"><polygon points="0,-26 8,6 0,0 -8,6" fill="#111"/><text y="20" font-size="10" text-anchor="middle" fill="#111">NQ</text></g>';
    const alvo = 110 / esc, passos = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    const barra = passos.reduce((m, p) => (Math.abs(p - alvo) < Math.abs(m - alvo) ? p : m), passos[0]), bw = barra * esc;
    s += '<g transform="translate(16,' + (H - 18) + ')"><rect x="-6" y="-20" width="' + (bw + 60).toFixed(0) + '" height="30" fill="#fff" fill-opacity="0.85"/>' +
         '<rect x="0" y="-6" width="' + (bw / 2).toFixed(1) + '" height="5" fill="#111"/><rect x="' + (bw / 2).toFixed(1) + '" y="-6" width="' + (bw / 2).toFixed(1) + '" height="5" fill="#fff" stroke="#111" stroke-width="0.8"/>' +
         '<rect x="0" y="-6" width="' + bw.toFixed(1) + '" height="5" fill="none" stroke="#111" stroke-width="0.8"/>' +
         '<text x="0" y="-10" font-size="9.5" fill="#111">0</text><text x="' + bw.toFixed(1) + '" y="-10" font-size="9.5" fill="#111" text-anchor="middle">' + barra + ' m</text></g>';
    return s + '</svg>';
  },

  imprimirMemorial() {
    if (!this._mem) return;
    const antigo = document.getElementById('cad-print'); if (antigo) antigo.remove();
    const f = document.createElement('iframe'); f.id = 'cad-print';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const lt = this._mem.lote;
    const titulo = 'Memorial descritivo - ' + (lt ? 'lote ' + (lt.cod_lote || lt.id) + (lt.quadra ? ' - quadra ' + lt.quadra.nome : '') : ((this._mem.imovel && this._mem.imovel.nome) || 'polígono'));
    const doc = f.contentWindow.document;
    doc.open();
    doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + this.esc(titulo) + '</title><style>@page{size:A4;margin:16mm 14mm}body{margin:0}' +
      this._cssDoc() + '</style></head><body>' + this._documento() + '</body></html>');
    doc.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { window.print(); } }, 250);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', lt ? 'memorial lote ' + lt.id : 'memorial de polígono desenhado');
  },
  async _copiar() {
    if (!this._mem) return;
    const b = document.getElementById('cdm-copiar');
    try { await navigator.clipboard.writeText(this._mem.texto); if (b) { b.textContent = '✓ Copiado'; setTimeout(() => { b.textContent = '📋 Copiar a descrição'; }, 1800); } }
    catch (e) { window.prompt('Copie a descrição:', this._mem.texto); }
  },
  /* ── Street View do Google a partir de um ponto ─────────────────────────
   * Usa o endereço oficial "Maps URLs" (map_action=pano&viewpoint=lat,lon), que não exige chave e mostra o panorama
   * mais próximo do ponto. Abre numa janela à parte: o Google não permite embutir essa página em outro site.
   * Com a chave da Maps Embed API configurada na API do SGA, abre em janela flutuante sobre o mapa (streetViewJanela.js). */
  urlStreetView(lat, lon) { return 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + Number(lat).toFixed(7) + ',' + Number(lon).toFixed(7); },
  streetView(lat, lon) {
    const url = this.urlStreetView(lat, lon);
    const dentro = !!(window.StreetViewJanela && StreetViewJanela.abrir(lat, lon, url));
    const w = dentro ? null : window.open(url, 'sga-streetview', 'popup=yes,width=980,height=640,noopener=no');
    if (dentro) this._status('Street View aberto na janela flutuante (panorama mais próximo de ' + Number(lat).toFixed(6) + ', ' + Number(lon).toFixed(6) + ').');
    else if (!w) this._status('O navegador bloqueou a janela do Street View. Libere pop-ups para este site ou abra: ' + url, true);
    else { try { w.focus(); } catch (e) {} this._status('Street View aberto em outra janela (panorama mais próximo de ' + Number(lat).toFixed(6) + ', ' + Number(lon).toFixed(6) + ').'); }
    if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'street view ' + Number(lat).toFixed(5) + ',' + Number(lon).toFixed(5));
    return url;
  },
  /** botão do mapa: o próximo clique no mapa abre o Street View naquele ponto */
  streetViewNoMapa() {
    const m = this._map; if (!m) return;
    if (window.StreetViewJanela) StreetViewJanela.preparar();
    const bt = document.getElementById('wg-sv');
    if (this._svOn) { m.off('click', this._svOn); this._svOn = null; this._captura = null; m.getContainer().style.cursor = ''; if (bt) bt.classList.remove('on'); return; }
    m.getContainer().style.cursor = 'crosshair'; if (bt) bt.classList.add('on');
    this._captura = true;               // clique sobre um lote não abre a ficha enquanto se escolhe o ponto
    this._svOn = e => { m.off('click', this._svOn); this._svOn = null; this._captura = null; m.getContainer().style.cursor = ''; if (bt) bt.classList.remove('on'); setTimeout(() => m.closePopup(), 0); this.streetView(e.latlng.lat, e.latlng.lng); };
    m.on('click', this._svOn);
  },

  /* ── memorial em DXF ─────────────────────────────────────────────────────
   * DXF R12 (AC1009), em metros no plano UTM do memorial. Camadas: PERIMETRO, VERTICES, VERTICES_NOME, MEDIDAS,
   * AZIMUTES e CONFRONTANTES. Os textos dos lados acompanham a direção do lado, sem ficar de cabeça para baixo. */
  _dxfMemorial(d) {
    const V = d.vertices, Ld = d.lados, D = window.DxfEscrita, o = [];
    const xs = V.map(v => v.e), ys = V.map(v => v.n);
    const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const h = Math.min(5, Math.max(0.2, diag / 90));                      // altura do texto proporcional ao imóvel
    const cam = [['PERIMETRO', 7], ['VERTICES', 1], ['VERTICES_NOME', 1], ['MEDIDAS', 3], ['AZIMUTES', 5], ['CONFRONTANTES', 6]];
    const texto = (camada, x, y, t, rot, alt, centro) => D.texto(o, camada, x, y, t, rot, alt, centro);
    D.linha(o, 'PERIMETRO', V.map(v => [v.e, v.n]), true);
    V.forEach(v => { D.ponto(o, 'VERTICES', [v.e, v.n]); texto('VERTICES_NOME', v.e + h * 0.6, v.n + h * 0.6, v.nome, 0, h * 1.1); });
    // sentido do contorno, para saber qual lado da linha fica para fora do imóvel
    let a2 = 0; V.forEach((v, i) => { const w = V[(i + 1) % V.length]; a2 += (v.e - V[0].e) * (w.n - V[0].n) - (w.e - V[0].e) * (v.n - V[0].n); });
    const horario = a2 < 0;
    V.forEach((v, i) => {
      const w = V[(i + 1) % V.length], l = Ld[i], de = w.e - v.e, dn = w.n - v.n, L = Math.hypot(de, dn) || 1;
      const mx = (v.e + w.e) / 2, my = (v.n + w.n) / 2;
      let nx = -dn / L, ny = de / L; if (!horario) { nx = -nx; ny = -ny; }         // normal apontando para fora
      const rot = D.giro(de, dn);
      texto('MEDIDAS', mx - nx * h * 1.1, my - ny * h * 1.1, this.num(l.distancia, 2) + ' m', rot, h, true);            // por dentro
      texto('AZIMUTES', mx + nx * h * 1.1, my + ny * h * 1.1, 'Az ' + l.azimuteTxt, rot, h * 0.85, true);                   // por fora
      texto('CONFRONTANTES', mx + nx * h * 2.9, my + ny * h * 2.9, String(l.confrontanteTxt || '').slice(0, 120), rot, h * 0.85, true);
    });
    return D.documento(cam, o, true);
  },
  _baixarDxf() {
    const d = this._mem; if (!d) return;
    const by = DxfEscrita.bytes(this._dxfMemorial(d));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([by], { type: 'application/dxf' }));
    a.download = 'memorial_' + (d.lote ? 'lote_' + (d.lote.inscricao || d.lote.id) : 'poligono') + '.dxf';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'memorial em DXF' + (d.lote ? ' lote ' + d.lote.id : ''));
  },
  _csv() {
    const d = this._mem; if (!d) return;
    const br = (v, c) => Number(v).toFixed(c).replace('.', ',');
    const cel = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const linhas = [['vertice', 'e_m', 'n_m', 'latitude', 'longitude', 'lado', 'azimute', 'rumo', 'distancia_m', 'confrontante'].join(';')];
    d.vertices.forEach((v, i) => {
      const l = d.lados[i];
      linhas.push([cel(v.nome), br(v.e, 3), br(v.n, 3), br(v.lat, 8), br(v.lon, 8), cel(l.de + '-' + l.para), cel(l.azimuteTxt), cel(l.rumo), br(l.distancia, 2), cel(l.confrontanteTxt)].join(';'));
    });
    const blob = new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'memorial_' + (d.lote ? 'lote_' + (d.lote.inscricao || d.lote.id) : 'poligono') + '_vertices.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', d.lote ? 'vértices lote ' + d.lote.id : 'vértices de polígono desenhado');
  },

  /* ── edição do cadastro: correção, exclusão, histórico e restauração ── */
  _admin() { return (window.Auth && Auth.eu) ? Promise.resolve(Auth.eu()).then(e => !!(e && e.admin)).catch(() => false) : Promise.resolve(false); },
  /** F018: o que o perfil deste usuário permite no município (o servidor confere de novo em cada gravação); guarda por 20 s */
  _acesso() {
    const ibge = this._ibge, nada = { admin: false, perfil: null, recursos: [] };
    if (!ibge || !this._logado()) return Promise.resolve(nada);
    const c = this._acessoCache;
    if (c && c.ibge === ibge && c.ate > Date.now()) return c.p;
    const p = fetch(this._API + '/api/cadastro/' + ibge + '/acesso/eu', { headers: this._cab() })
      .then(r => r.ok ? r.json() : (r.status === 503 ? this._admin().then(a => ({ admin: a, perfil: null, recursos: a ? null : ['pesquisa', 'arquivos'] })) : nada))
      .catch(() => nada);
    this._acessoCache = { ibge, p, ate: Date.now() + 20000 };
    return p;
  },
  _pode(recurso) { return this._acesso().then(a => !!(a.admin || (a.recursos || []).includes(recurso))); },
  _podeAlgumaEdicao() { return this._acesso().then(a => !!(a.admin || (a.recursos || []).some(k => k.startsWith('edicao:')))); },
  async _enviar(metodo, caminho, corpo) {
    let r;
    try { r = await fetch(this._API + '/api/cadastro/' + this._ibge + caminho, { method: metodo, headers: Object.assign({ 'Content-Type': 'application/json' }, this._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : r.status === 403 ? ((j && j.erro) || 'Seu perfil neste município não permite esta alteração.') : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  /** recarrega as camadas do cadastro ligadas (depois de uma gravação) */
  recarregar() { Object.keys(this._c).forEach(k => { this._c[k].caixa = null; }); if (this._modoTiles) this._recarregarTiles(); this._atualizar(); },

  /* ── blocos vetoriais (MVT/PBF) ─────────────────────────────────────── */
  _botaoTiles() { const b = document.getElementById('cad-tiles'); if (b) b.className = this._modoTiles ? 'layer-btn on-blue' : 'layer-btn'; },
  /** no modo normal, abaixo do zoom mínimo da camada: lembra que os blocos vetoriais a mostram já neste zoom */
  _dicaTiles(k) {
    const r = this._resumo || {}, zt = r.zoomMinimoTiles && r.zoomMinimoTiles[k];
    if (!r.tiles || this._modoTiles || zt == null || !this._map || this._map.getZoom() < zt) return '';
    return ' Com “🧩 Blocos vetoriais (MVT)” ela aparece já neste zoom.';
  },
  /** liga ou desliga o desenho por blocos vetoriais; as camadas ligadas continuam ligadas, só muda a forma de desenhar */
  alternarTiles(forcar) {
    const m = this._map; if (!m || !this._resumo || !this._resumo.disponivel) return;
    const ligar = forcar == null ? !this._modoTiles : !!forcar;
    if (ligar && !this._resumo.tiles) { this._status('Os blocos vetoriais não estão disponíveis neste ambiente.', true); return; }
    if (ligar && !this._logado()) { this._status('Entre com seu usuário para ver o cadastro.', true); return; }
    if (ligar === this._modoTiles) return;
    const E = window.EdificacoesCadastro;
    this._modoTiles = ligar; this._botaoTiles(); this._tvErro = 0; this._avisoTiles = '';
    const T = window.TerritoriosCadastro, V = window.ViabilidadeCadastro;
    if (ligar) {
      Object.keys(this._c).forEach(k => { const c = this._c[k]; if (c.ctrl) c.ctrl.abort(); if (m.hasLayer(c.camada)) m.removeLayer(c.camada); c.camada.clearLayers(); c.caixa = null; });
      if (E && E._cam) { if (E._ctrl) E._ctrl.abort(); E._cam.clearLayers(); E._caixa = null; }
      if (T && T.aoMudarModo) T.aoMudarModo(true); if (V && V.aoMudarModo) V.aoMudarModo(true);
      if (!this._nomesTiles().length) { this.toggle('lotes', true); return; }      // sem camada ligada: começa pelos lotes
    } else {
      if (this._tv && m.hasLayer(this._tv)) m.removeLayer(this._tv);
      this._tvNomes = '';
      Object.keys(this._c).forEach(k => { const c = this._c[k]; if (c.ligada && !m.hasLayer(c.camada)) c.camada.addTo(m); });
      if (E && E._ligada && E.recarregar) E.recarregar();
      if (T && T.aoMudarModo) T.aoMudarModo(false); if (V && V.aoMudarModo) V.aoMudarModo(false);
    }
    this._atualizar();
  },
  /** camadas ligadas, na ordem de desenho do modo normal: divisões e seções (painel 340), zonas (350), quadras, lotes,
      edificações e, por cima de tudo, os eixos */
  _nomesTiles() {
    const E = window.EdificacoesCadastro, T = window.TerritoriosCadastro, V = window.ViabilidadeCadastro, liga = k => this._c[k] && this._c[k].ligada;
    const n = T && T.ligadas ? T.ligadas() : [];
    if (V && V._ligada && !V._semCores) n.push('zonas');                 // espera a lista de siglas, que dá as cores
    ['quadras', 'lotes'].forEach(k => { if (liga(k)) n.push(k); });
    if (E && E._ligada) n.push('edificacoes');
    if (liga('logradouros')) n.push('logradouros');
    return n;
  },
  _estiloTiles(nome, props) {
    let e;
    if (nome === 'edificacoes' && window.EdificacoesCadastro) { const x = EdificacoesCadastro._sit(props.situacao); e = { cor: '#1f2a26', larg: 1.5, preench: x.cor, opac: 0.55, traco: x.traco ? x.traco.split(' ').map(Number) : null }; }
    else if (nome === 'zonas' && window.ViabilidadeCadastro) return ViabilidadeCadastro.estiloTiles(props);
    else if (window.TerritoriosCadastro && TerritoriosCadastro._def(nome)) return TerritoriosCadastro.estiloTiles(nome);
    else {
      const d = (this._defs[nome] || {}).estilo || {};
      e = { cor: d.color, larg: d.weight, preench: d.fillColor || null, opac: d.fillOpacity, traco: d.dashArray ? d.dashArray.split(' ').map(Number) : null };
    }
    const p = window.CamadasMapa && CamadasMapa._est && CamadasMapa._est['cad:' + nome];      // estilo escolhido no painel "Camadas e estilos"
    if (p) {
      if (p.cor) e.cor = p.cor; if (p.espessura != null) e.larg = +p.espessura; if (p.preench && e.preench) e.preench = p.preench;
      if (p.opacPreench != null) e.opac = +p.opacPreench; if (p.traco) e.traco = p.traco === 'tracejada' ? [8, 6] : p.traco === 'pontilhada' ? [2, 6] : null;
    }
    return e;
  },
  _sincTiles() {
    const m = this._map; if (!m || !this._modoTiles) return;
    const nomes = this._nomesTiles(), zmin = (this._resumo && this._resumo.zoomMinimoTiles) || {};
    if (!this._tv) {
      if (!m.getPane('cadTiles')) { const p = m.createPane('cadTiles'); p.style.zIndex = 390; p.style.pointerEvents = 'none'; }   // abaixo das camadas vetoriais (seleção, desenho)
      if (!m.getPane('cadTilesRot')) m.createPane('cadTilesRot').style.zIndex = 640;       // rótulos: onde ficam os do modo normal (abaixo dos popups)
      this._cssTiles();
      this._tv = TilesVetoriais.camada({
        pane: 'cadTiles', zmin, paneRotulos: 'cadTilesRot',
        clicaveis: ['quadras', 'lotes', 'edificacoes', 'logradouros'],      // zonas, divisões e seções abrem pelo rótulo
        rotulos: n => this._rotTiles(n),
        aoClicarRotulo: (n, id, p, e) => this._cliqueRotuloTiles(n, id, p, e),
        camadas: () => this._nomesTiles(),
        url: (c, n) => this._API + '/api/cadastro/' + this._ibge + '/tiles/' + c.z + '/' + c.x + '/' + c.y + '.pbf?camadas=' + n.join(',') + '&v=' + this._vTiles,
        cabecalhos: () => this._cab(),
        estilo: (n, p) => this._estiloTiles(n, p),
        aoErro: (st, msg) => this._erroTiles(st, msg),
      });
    }
    if (!nomes.length) { if (m.hasLayer(this._tv)) m.removeLayer(this._tv); this._tvNomes = ''; this._status(''); return; }
    if (!m.hasLayer(this._tv)) { this._tv.addTo(m); this._tvNomes = nomes.join(','); }
    else if (this._tvNomes !== nomes.join(',')) { this._tvNomes = nomes.join(','); this._tv.redraw(); }
    const z = m.getZoom(), rot = { quadras: 'quadras', lotes: 'lotes', logradouros: 'eixos', edificacoes: 'edificações', zonas: 'zonas', bairros: 'bairros', distritos: 'distritos', setores: 'setores', loteamentos: 'loteamentos', secoes: 'seções' };
    const falta = nomes.filter(k => z < (zmin[k] == null ? 99 : zmin[k])).map(k => rot[k] + ' a partir do zoom ' + zmin[k]);
    this._status('Blocos vetoriais (MVT)' + (falta.length ? ': aproxime o mapa — ' + falta.join('; ') + ' (zoom atual ' + z + ').' : '.'));
  },
  _cssTiles() {
    if (document.getElementById('tv-css')) return;
    const s = document.createElement('style'); s.id = 'tv-css';
    s.textContent = '.tv-rot{background:none;border:none}.tv-rot>span{position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;display:inline-block;cursor:pointer}';
    document.head.appendChild(s);
  },
  /** rótulo de cada camada nos blocos: o mesmo texto e a mesma aparência do modo normal */
  _rotTiles(n) {
    const T = window.TerritoriosCadastro, V = window.ViabilidadeCadastro;
    if (n === 'zonas' && V) { V._css(); return { texto: p => V.rotulo(p), classe: 'vb-rot', fonte: '700 11px "Segoe UI",Arial,sans-serif', folga: 12, alt: 17 }; }
    if (T && T._def(n)) { T._css(); return { texto: p => T.rotulo(n, p), classe: 'tr-rot tr-rot-' + n, fonte: '600 11px system-ui,sans-serif', folga: 10, alt: 17 }; }
    return null;
  },
  _cliqueRotuloTiles(n, id, p, e) {
    const m = this._map;
    if (this._captura || (window.MedirMapa && MedirMapa._modo) || (m && m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return;   // o clique segue para o mapa
    L.DomEvent.stopPropagation(e);
    if (n === 'zonas') ViabilidadeCadastro.abrirZona(p.sigla, id); else TerritoriosCadastro.abrirEntidade(n, id);
  },
  _recarregarTiles() { this._vTiles++; if (this._tv && this._map && this._map.hasLayer(this._tv)) this._tv.redraw(); },
  _erroTiles(st, msg) {
    if (st === 503) { if (this._modoTiles) this.alternarTiles(false); this._avisoTiles = 'Blocos vetoriais indisponíveis agora; voltou ao modo normal.'; this._status(this._avisoTiles, true); return; }
    if (Date.now() - this._tvErro < 3000) return; this._tvErro = Date.now();
    this._status(st === 401 ? 'Sessão encerrada: entre de novo para ver o cadastro.' : 'Alguns blocos vetoriais não carregaram (' + msg + ').', true);
  },
  _cliqueTiles(e) {
    if (!this._modoTiles || !this._tv || !this._map || !this._map.hasLayer(this._tv)) return;
    const m = this._map; if (this._ocupado()) return;
    const f = this._tv.feicaoEm(e.latlng); if (!f) return;
    if (f.camada === 'lotes') this.abrirLote(f.id);
    else if (f.camada === 'edificacoes' && window.EdificacoesCadastro) EdificacoesCadastro.abrir(f.id);
    else if (f.camada === 'logradouros') TerritoriosCadastro.abrirEntidade('logradouros', f.id);
    else L.popup().setLatLng(e.latlng).setContent(this.esc('Quadra ' + (f.props.nome || 's/ nº'))).openOn(m);
  },
  /** outra ferramenta está usando os cliques no mapa */
  _ocupado() { const m = this._map; return !!(this._captura || (window.MedirMapa && MedirMapa._modo) || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())); },
  _formFicha(modo) {
    const f = this._ficha, c = document.getElementById('cdt-form'); if (!f || !c) return;
    if (c.dataset.modo === modo) { c.innerHTML = ''; c.dataset.modo = ''; return; }
    c.dataset.modo = modo;
    const motivoHtml = '<label>Motivo (obrigatório) <input id="cdf-mot" type="text" maxlength="300" placeholder="ex.: correção conforme matrícula nº …"></label>';
    c.innerHTML = '<div class="cdt-caixa">' +
      (modo === 'corrigir' ? '<div class="cdt-nota">Informe o motivo: cada mudança grava sozinha com ele e entra no Histórico.</div>' + motivoHtml +
                              '<label>Inscrição imobiliária <input id="cdf-insc" type="text" maxlength="40" value="' + this.esc(f.inscricao || '') + '"></label>' +
                              '<label>Código do lote <input id="cdf-cod" type="text" maxlength="40" value="' + this.esc(f.cod_lote || '') + '"></label>'
                            : '<div class="cdt-aviso">O lote sai do cadastro. O registro fica no histórico e pode ser restaurado.</div>' + motivoHtml) +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cdf-ok">' + (modo === 'corrigir' ? 'Gravar correção' : 'Excluir do cadastro') + '</button>' +
      (modo === 'corrigir' ? '<button class="cdt-b" id="cdf-nao">Fechar</button>' : '') + '</div><div id="cdf-msg" class="cdt-nota"></div></div>';
    if (modo === 'corrigir') {        // F008: grava sozinho com o motivo; Concluir grava o que faltar
      const lido = () => ({ inscricao: c.querySelector('#cdf-insc').value.trim(), cod_lote: c.querySelector('#cdf-cod').value.trim() });
      SalvamentoAutomatico.edicaoComMotivo({
        raiz: c, ok: c.querySelector('#cdf-ok'), nao: c.querySelector('#cdf-nao'), motivo: c.querySelector('#cdf-mot'), props: lido,
        salvar: dd => this._enviar('PUT', '/feicao/lotes/' + f.id, dd),
        concluir: async gravou => {
          if (!gravou) { c.querySelector('#cdf-msg').textContent = 'Nada foi alterado: mude a inscrição ou o código do lote antes de gravar.'; return false; }
          const cod = lido().cod_lote;
          this.recarregar(); await this.abrirLote(f.id);
          this._status('Correção gravada no lote ' + (cod || f.id) + '. O registro está no Histórico.');
        },
        fechar: async gravou => { if (gravou) { this.recarregar(); await this.abrirLote(f.id); } else { c.innerHTML = ''; c.dataset.modo = ''; } },
      });
      return;
    }
    c.querySelector('#cdf-ok').onclick = async () => {
      const motivo = c.querySelector('#cdf-mot').value.trim(), msg = c.querySelector('#cdf-msg');
      if (motivo.length < 5) { msg.textContent = 'Informe o motivo (pelo menos 5 caracteres).'; return; }
      try {
        if (modo === 'corrigir') {
          const insc = c.querySelector('#cdf-insc').value.trim(), cod = c.querySelector('#cdf-cod').value.trim();
          if (insc === (f.inscricao || '') && cod === (f.cod_lote || '')) { msg.textContent = 'Nada foi alterado: mude a inscrição ou o código do lote antes de gravar.'; return; }
          await this._enviar('PUT', '/feicao/lotes/' + f.id, { motivo, properties: { inscricao: insc, cod_lote: cod } });
          this.recarregar(); await this.abrirLote(f.id);
          this._status('Correção gravada no lote ' + (cod || f.id) + '. O registro está no Histórico.');
        } else {
          await this._enviar('DELETE', '/feicao/lotes/' + f.id, { motivo });
          this.fecharFicha(); this.recarregar(); this._status('Lote excluído do cadastro. Para desfazer, use o Histórico.');
        }
      } catch (e) { msg.textContent = e.message; }
    };
  },

  /** filtro: { camada, id, titulo } ou nada (últimas alterações do município) */
  async abrirHistorico(filtro) {
    filtro = filtro || {}; this._histFiltro = filtro;
    if (!this._logado()) { this._status('Entre com seu usuário para ver o histórico.', true); return; }
    let d = document.getElementById('cad-hist');
    if (!d) { d = document.createElement('div'); d.id = 'cad-hist'; d.className = 'cdt-modal'; document.body.appendChild(d); }
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Histórico do cadastro' + (filtro.titulo ? ' — ' + this.esc(filtro.titulo) : ' — últimas alterações do município') + '</b><span style="flex:1"></span>' +
      '<button class="cdt-b" id="cdh-fechar">Fechar</button></div><div class="cdt-folha" id="cdh-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#cdh-fechar').onclick = () => d.remove();
    const folha = d.querySelector('#cdh-folha'), E = x => this.esc(x);
    try {
      const [r, acc] = await Promise.all([this._get('/historico?limite=100' + (filtro.camada ? '&camada=' + filtro.camada : '') + (filtro.id ? '&id=' + filtro.id : '')), this._acesso()]);
      const adm = !!(acc.admin || (acc.recursos || []).some(k => k.startsWith('edicao:'))), editaCamada = c => !!(acc.admin || (acc.recursos || []).includes('edicao:' + c));
      if (!r.instalado) { folha.innerHTML = '<div class="cdt-aviso">O histórico do cadastro ainda não foi instalado no banco.</div>'; return; }
      const nomeOp = { inclusao: 'Inclusão', alteracao: 'Alteração', exclusao: 'Exclusão', restauracao: 'Restauração' }, nomeCam = { lotes: 'Lote', quadras: 'Quadra', logradouros: 'Logradouro', edificacoes: 'Edificação', zonas: 'Zona', bairros: 'Bairro', distritos: 'Distrito', setores: 'Setor', loteamentos: 'Loteamento', secoes: 'Seção' };
      // Restaurar só aparece onde tem efeito. Restaurar = voltar ao estado de ANTES do registro:
      //   sem "antes" (o registro criou a feição)   → retira a feição: só se ela ainda estiver no cadastro;
      //   sem "depois" (o registro retirou a feição) → traz a feição de volta: só se ela estiver fora;
      //   com os dois (alteração)                    → regrava o estado anterior.
      const semEfeito = h => (!h.tem_antes ? (h.existe ? '' : 'feição já retirada') : !h.tem_depois ? (h.existe ? 'feição já de volta' : '') : '');
      const podeRest = h => editaCamada(h.camada) && !semEfeito(h);
      const semRest = h => (adm && semEfeito(h) ? '<span class="cdt-cinza">' + semEfeito(h) + '</span>' : '');
      const aviso = this._histAviso ? '<div class="cdt-ok">' + E(this._histAviso) + '</div>' : ''; this._histAviso = '';
      folha.innerHTML = '<style>' + this._cssDoc() + '</style><div class="doc">' + aviso + (r.itens.length ? '<table class="v hist"><thead><tr><th>Nº</th><th>Data</th><th>Operação</th><th>Feição</th><th class="oc">Usuário</th><th>Motivo</th><th></th></tr></thead><tbody>' +
        r.itens.map(h => '<tr><td class="nu">' + h.id + '</td><td>' + E(new Date(h.feito_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + '</td><td class="op">' + E(nomeOp[h.operacao] || h.operacao) + '</td>' +
          '<td>' + E(nomeCam[h.camada] || h.camada) + ' ' + E((h.dados && (h.dados.cod_lote || h.dados.sigla || h.dados.nome || h.dados.unidade)) || '') + ' <span style="color:#777">(id ' + h.feicao_id + ')</span></td><td class="oc">' + E(h.usuario_email || '') + '</td><td class="mo">' + E(h.motivo) + '</td>' +
          '<td class="bt"><button class="cdt-b" data-ver="' + h.id + '">Antes e depois</button>' + (podeRest(h) ? '<button class="cdt-b" data-rest="' + h.id + '" title="Volta a feição ao estado anterior a esta alteração">Restaurar</button>' : semRest(h)) + '</td></tr>').join('') +
        '</tbody></table>' : '<p>Nenhuma alteração registrada.</p>') + '<div id="cdh-det"></div></div>';
      folha.querySelectorAll('[data-ver]').forEach(b => { b.onclick = () => this._verHistorico(+b.dataset.ver); });
      folha.querySelectorAll('[data-rest]').forEach(b => { b.onclick = () => this._restaurar(+b.dataset.rest); });
    } catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; }
  },
  async _verHistorico(hid) {
    const det = document.getElementById('cdh-det'); if (!det) return;
    det.innerHTML = '<div class="cdt-nota">Carregando…</div>';
    try {
      const h = await this._get('/historico/' + hid), E = x => this.esc(x);
      const chaves = [...new Set(Object.keys(h.antes || {}).concat(Object.keys(h.depois || {})))].filter(k => k !== 'geom' && k !== 'atributos');
      const val = (o, k) => (o ? (o[k] == null || o[k] === '' ? '—' : E(o[k])) : '<i>não existia</i>');
      const mudouGeom = JSON.stringify((h.antes || {}).geom || null) !== JSON.stringify((h.depois || {}).geom || null);
      det.innerHTML = '<h2>Registro nº ' + h.id + ': antes e depois</h2><table class="id"><tr><th>Campo</th><th>Antes</th><th>Depois</th></tr>' +
        chaves.map(k => '<tr' + (JSON.stringify((h.antes || {})[k]) !== JSON.stringify((h.depois || {})[k]) ? ' style="background:#fff8d6"' : '') + '><th>' + E(k) + '</th><td>' + val(h.antes, k) + '</td><td>' + val(h.depois, k) + '</td></tr>').join('') +
        '<tr' + (mudouGeom ? ' style="background:#fff8d6"' : '') + '><th>geometria</th><td colspan="2">' + (!h.antes ? 'incluída (croqui abaixo)' : !h.depois ? 'retirada (croqui abaixo: tracejado = como era)' : mudouGeom ? 'alterada (croqui abaixo: tracejado = antes, cheio = depois)' : 'sem alteração') + '</td></tr></table>' +
        '<div class="croqui" style="margin-top:8px">' + this._croquiAntesDepois((h.antes || {}).geom, (h.depois || {}).geom) + '</div>';
      det.scrollIntoView({ block: 'nearest' });
    } catch (e) { det.innerHTML = '<div class="cdt-aviso">' + this.esc(e.message) + '</div>'; }
  },
  _restaurar(hid) {
    const det = document.getElementById('cdh-det'); if (!det) return;
    det.innerHTML = '<h2>Restaurar: voltar a feição ao estado anterior ao registro nº ' + hid + '</h2><div class="cdt-caixa">' +
      '<label>Motivo (obrigatório, pelo menos 5 caracteres) <input id="cdr-mot" type="text" maxlength="300" placeholder="ex.: inclusão feita por engano"></label>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cdr-ok">Confirmar a restauração</button><button class="cdt-b" id="cdr-nao">Cancelar</button></div>' +
      '<div id="cdr-msg" class="cdt-aviso" style="display:none"></div></div>';
    const msg = det.querySelector('#cdr-msg'), diz = t => { msg.textContent = t; msg.style.display = ''; };
    det.querySelector('#cdr-nao').onclick = () => { det.innerHTML = ''; };
    det.querySelector('#cdr-ok').onclick = async () => {
      const motivo = det.querySelector('#cdr-mot').value.trim(), b = det.querySelector('#cdr-ok');
      if (motivo.length < 5) return diz('Informe o motivo (pelo menos 5 caracteres).');
      b.disabled = true; b.textContent = 'Restaurando…';
      try {
        const r = await this._enviar('POST', '/historico/' + hid + '/restaurar', { motivo });
        this._histAviso = 'Restauração feita (registro nº ' + hid + '): a feição id ' + r.id + (r.existe ? ' voltou ao estado anterior.' : ' saiu do cadastro.');
        this.recarregar(); this.fecharFicha(); if (window.ViabilidadeCadastro) ViabilidadeCadastro.recarregar(); if (window.TerritoriosCadastro) TerritoriosCadastro.recarregar();
        await this.abrirHistorico(this._histFiltro);
      } catch (e) { b.disabled = false; b.textContent = 'Confirmar a restauração'; diz('Não foi possível restaurar: ' + e.message); }
    };
    det.scrollIntoView({ block: 'nearest' }); const fo = document.getElementById('cdh-folha'); if (fo) fo.scrollLeft = 0;
    det.querySelector('#cdr-mot').focus({ preventScroll: true });
  },
  /** croqui simples (em graus, ajustado pela latitude): antes tracejado, depois cheio */
  _croquiAntesDepois(a, d) {
    const linhas = g => !g ? [] : g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat(1) : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    const todos = linhas(a).concat(linhas(d)).flat(1); if (!todos.length) return '';
    const lat0 = todos[0][1], kx = Math.cos(lat0 * Math.PI / 180);
    const xs = todos.map(p => p[0] * kx), ys = todos.map(p => p[1]);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const f = Math.max(x1 - x0, y1 - y0, 1e-6) * 0.15; x0 -= f; x1 += f; y0 -= f; y1 += f;
    const W = 520, H = 320, esc = Math.min(W / (x1 - x0), H / (y1 - y0)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const P = p => (W / 2 + (p[0] * kx - cx) * esc).toFixed(1) + ',' + (H / 2 - (p[1] - cy) * esc).toFixed(1);
    const fechado = g => g && /Polygon/.test(g.type);
    const des = (g, estilo) => linhas(g).map(l => '<' + (fechado(g) ? 'polygon' : 'polyline') + ' points="' + l.map(P).join(' ') + '" ' + estilo + '/>').join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' +
      des(a, 'fill="none" stroke="#b23b00" stroke-width="1.6" stroke-dasharray="7 5"') + des(d, 'fill="#1f6f43" fill-opacity="0.15" stroke="#1f6f43" stroke-width="2"') +
      '<text x="10" y="' + (H - 10) + '" font-size="10" font-family="Arial" fill="#555">tracejado: antes · cheio: depois</text></svg>';
  },

  _css() {
    if (document.getElementById('cdt-css')) return;
    const st = document.createElement('style');
    st.id = 'cdt-css';
    st.textContent = `
      .cdt-painel,.cdt-res{position:absolute;right:10px;top:10px;width:316px;max-height:calc(100% - 50px);overflow:auto;z-index:1100;
        background:#fff;color:#222;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.35);font:12px/1.45 var(--font,system-ui);padding:9px 11px}
      .cdt-res{right:auto;left:54px;width:340px}
      .cdt-painel h3{margin:0 18px 6px 0;font-size:14px;color:#111}
      .cdt-res h4{margin:0 18px 6px 0;font-size:11px;text-transform:uppercase;color:#555;letter-spacing:.3px}
      .cdt-x{position:absolute;right:6px;top:4px;border:0;background:none;font-size:17px;cursor:pointer;color:#555}
      .cdt-tab{border-collapse:collapse;width:100%}
      .cdt-tab th{text-align:left;font-weight:600;color:#555;padding:3px 8px 3px 0;vertical-align:top;white-space:nowrap}
      .cdt-tab td{padding:3px 0;color:#111;word-break:break-word}
      .cdt-cinza{color:#777}
      .cdt-ok{background:#e6f4ea;border:1px solid #8fc7a1;color:#14532d;border-radius:4px;padding:6px 8px;margin:0 0 8px}
      .cdt-folha table.hist td.bt{white-space:nowrap}.cdt-folha table.hist td.bt .cdt-b{margin:1px 3px 1px 0}
      @media (max-width:720px){
        .cdt-modal{padding:4px}.cdt-folha{margin:6px auto;padding:10px 8px;width:calc(100% - 8px)}
        .cdt-folha table.hist,.cdt-folha table.hist tbody{display:block;width:100%;border:0}
        .cdt-folha table.hist thead,.cdt-folha table.hist .oc{display:none}
        .cdt-folha table.hist tr{display:block;border:1px solid #999;border-radius:4px;margin:0 0 8px;padding:7px 8px;background:#fff}
        .cdt-folha table.hist td{display:inline;border:0;padding:0 8px 0 0;font-size:12px}
        .cdt-folha table.hist td.op{font-weight:700}
        .cdt-folha table.hist td.nu{color:#555}.cdt-folha table.hist td.nu::before{content:'nº '}
        .cdt-folha table.hist td.mo{display:block;margin:4px 0 0;padding:0}
        .cdt-folha table.hist td.bt{display:flex;gap:6px;align-items:center;margin:6px 0 0;padding:0;white-space:normal}
        .cdt-folha table.hist td.bt .cdt-b{flex:1;margin:0;padding:7px 6px}
        .cdt-painel,.cdt-res{left:6px;right:6px;width:auto}
      }
      .cdt-caixa{background:#f7f9f8;border:1px solid #dde5e0;border-radius:5px;padding:6px 8px;margin:6px 0;display:flex;flex-direction:column;gap:5px}
      .cdt-caixa label{display:flex;flex-direction:column;gap:2px;color:#333}
      :root .cdt-folha.cdt-folha input,:root .cdt-folha.cdt-folha select,:root .cdt-folha.cdt-folha textarea{background-color:#fff!important;color:#222!important;border-color:#bbb!important}
      .cdt-caixa input{background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:3px 5px;font-size:12px}
      .cdt-caixa select{background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:3px 5px;font-size:12px;max-width:100%}
      .cdt-nota{color:#666;font-size:10.5px;margin:6px 0 2px}
      .cdt-aviso{background:#fff4e0;border:1px solid #f0c36d;color:#6b4300;border-radius:4px;padding:5px 7px;margin:6px 0}
      .cdt-painel details{margin:6px 0}.cdt-painel summary{cursor:pointer;color:#234}
      .cdt-acoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
      .cdt-b{border:1px solid #bbb;background:#f6f6f6;color:#222;border-radius:4px;cursor:pointer;padding:4px 9px;font-size:12px}
      .cdt-b:hover{background:#e9f2ec}.cdt-b.cdt-pri{background:#1f6f43;border-color:#1f6f43;color:#fff}.cdt-b.cdt-pri:hover{background:#185836}
      .cdt-item{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #eee;background:none;color:#222;padding:5px 2px;cursor:pointer;font-size:12px}
      .cdt-item:hover{background:#eef6f1}
      .cdt-modal{position:fixed;inset:0;z-index:5000;background:rgba(20,28,24,.55);display:flex;align-items:stretch;justify-content:center;padding:14px}
      .cdt-jan{background:#e9ecea;border-radius:8px;display:flex;flex-direction:column;width:min(1180px,100%);overflow:hidden;box-shadow:0 6px 30px rgba(0,0,0,.5)}
      .cdt-barra{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;background:#fff;color:#222;padding:8px 12px;border-bottom:1px solid #ccd;font:12px var(--font,system-ui)}
      .cdt-barra label{display:flex;align-items:center;gap:4px;color:#333}
      .cdt-barra input[type=text],.cdt-barra input[type=number],.cdt-barra select{background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:2px 4px;font-size:12px}
      .cdt-folha{flex:1;overflow:auto;background:#fff;color:#111;margin:12px auto;padding:26px 30px;width:min(900px,calc(100% - 24px));box-shadow:0 1px 6px rgba(0,0,0,.25)}
      #cad-toolbar input[type=search]{background:#fff;color:#222;border:1px solid #bbb;border-radius:4px;padding:3px 7px;font-size:12px;width:230px}
    `;
    document.head.appendChild(st);
  },
};
window.CadastroMapa = CadastroMapa;

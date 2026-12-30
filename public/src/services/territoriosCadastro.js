/**
 * SGA — Divisões territoriais e área de gestão das entidades do cadastro (public/src/services/territoriosCadastro.js)
 *
 * • Camadas de bairros, distritos, setores e loteamentos no mapa (botão "Divisões"): contorno com o nome escrito no
 *   centro; o polígono não recebe clique (não atrapalha a ficha do lote nem o editor), quem abre a divisão é o nome.
 * • Ficha do lote: em que bairro, distrito, setor e loteamento ele está (pela posição do lote).
 * • "Gestão do cadastro": uma área para cada entidade com geometria (lotes, quadras, logradouros, edificações, zonas,
 *   bairros, distritos, setores e loteamentos): procurar, listar com medidas (área e perímetro no plano UTM, ou
 *   comprimento), localizar no mapa, abrir, levar a geometria ao editor e exportar a lista em CSV.
 * • Ficha da entidade: dados, medidas e o que há dentro; o administrador corrige os dados e exclui (com motivo e histórico).
 * Incluir: pelo editor ("Gravar no cadastro"). Servidor: server/routes/territorios.js e as rotas gerais de cadastro.js.
 * Blocos vetoriais (F005): com o modo "Blocos vetoriais (MVT)" ligado, as camadas ligadas aqui são desenhadas pelos
 * blocos (cadastroMapa.js), com o mesmo estilo e o mesmo rótulo clicável; o polígono segue sem tomar o clique.
 */
window.TerritoriosCadastro = {
  DIV: {
    bairros:     { rotulo: 'Bairros',     um: 'Bairro',     cor: '#257de0', zmin: 12 },
    distritos:   { rotulo: 'Distritos',   um: 'Distrito',   cor: '#6a4ce2', zmin: 10 },
    setores:     { rotulo: 'Setores',     um: 'Setor',      cor: '#008a17', zmin: 12 },
    loteamentos: { rotulo: 'Loteamentos', um: 'Loteamento', cor: '#f47230', zmin: 13 },
  },
  // camadas de linha que não são divisões: seções (faces de quadra)
  CAMS: { secoes: { rotulo: 'Seções (faces de quadra)', um: 'Seção', cor: '#c2185b', zmin: 15, linha: true } },
  ENT: {
    lotes:       { rotulo: 'Lotes',                um: 'Lote',                 campos: { inscricao: 'Inscrição', cod_lote: 'Lote' } },
    quadras:     { rotulo: 'Quadras',              um: 'Quadra',               campos: { nome: 'Quadra', situacao: 'Situação' } },
    logradouros: { rotulo: 'Logradouros (trechos)', um: 'Trecho de logradouro', campos: { nome: 'Nome', tipo: 'Tipo', situacao: 'Situação' } },
    edificacoes: { rotulo: 'Edificações',          um: 'Edificação',           campos: { inscricao: 'Inscrição', cadastro: 'Cadastro', unidade: 'Unidade', face_quadra: 'Face de quadra', numero_predial: 'Nº predial', situacao: 'Situação', pavimentos: 'Pavimentos', observacao: 'Observação' }, se: 'edificacoes' },
    zonas:       { rotulo: 'Zonas (zoneamento)',   um: 'Zona',                 campos: { sigla: 'Sigla', nome: 'Nome' }, se: 'zonas' },
    bairros:     { rotulo: 'Bairros',              um: 'Bairro',               campos: { codigo: 'Código', nome: 'Nome' }, se: 'divisoes' },
    distritos:   { rotulo: 'Distritos',            um: 'Distrito',             campos: { codigo: 'Código', nome: 'Nome' }, se: 'divisoes' },
    setores:     { rotulo: 'Setores',              um: 'Setor',                campos: { codigo: 'Código', nome: 'Nome' }, se: 'divisoes' },
    loteamentos: { rotulo: 'Loteamentos',          um: 'Loteamento',           campos: { codigo: 'Código', nome: 'Nome', situacao: 'Situação', ato: 'Ato de aprovação', observacao: 'Observação' }, se: 'divisoes' },
    secoes:      { rotulo: 'Seções (faces de quadra)', um: 'Seção',               campos: { codigo: 'Código', logradouro: 'Logradouro', quadra: 'Quadra', lado: 'Lado', valor_m2: 'Valor do m² (R$)', observacao: 'Observação' }, se: 'secoes' },
  },
  LADOS: [['par', 'Par'], ['impar', 'Ímpar']],
  SIT_LOT: [['regular', 'Regular'], ['em_aprovacao', 'Em aprovação'], ['irregular', 'Irregular'], ['clandestino', 'Clandestino']],
  POR: 50, _c: {}, _g: { camada: 'lotes', busca: '', pagina: 1 },

  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  habilitado() { const C = this._C(); return !!(C && C._resumo && C._resumo.divisoes != null); },
  habilitadoSec() { const C = this._C(); return !!(C && C._resumo && C._resumo.secoes != null); },
  _def(k) { return this.DIV[k] || this.CAMS[k]; },
  /** estilo da camada no mapa (o mesmo no modo normal e nos blocos vetoriais) */
  _estilo(k) {
    const def = this._def(k);
    return def.linha ? { color: def.cor, weight: 5, opacity: 0.85, lineCap: 'butt' } : { color: def.cor, weight: k === 'distritos' ? 3 : 2, dashArray: k === 'setores' ? '6 4' : null, fillColor: def.cor, fillOpacity: k === 'loteamentos' ? 0.10 : 0.04 };
  },
  estiloTiles(k) {
    const e = this._estilo(k);
    return { cor: e.color, larg: e.weight, preench: e.fillColor || null, opac: e.fillOpacity, traco: e.dashArray ? e.dashArray.split(' ').map(Number) : null, opacLinha: e.opacity };
  },
  /** texto escrito sobre a feição: nome da divisão; código e valor do m² da seção */
  rotulo(k, p) {
    const C = this._C(), def = this._def(k);
    return k === 'secoes' ? (p.codigo || def.um) + (p.valor_m2 != null ? ' · R$ ' + C.num(Number(p.valor_m2), 2) : '') : (p.nome || def.um);
  },
  /** camadas ligadas, na ordem de desenho */
  ligadas() { return Object.keys(this.DIV).concat(Object.keys(this.CAMS)).filter(k => this._c[k] && this._c[k].ligada); },
  /** o mapa passou a desenhar pelos blocos vetoriais (tiles = true) ou voltou ao modo normal */
  aoMudarModo(tiles, carregar) {
    const m = this._m(); if (!m) return;
    Object.keys(this._c).forEach(k => {
      const c = this._c[k]; if (c.ctrl) c.ctrl.abort(); c.caixa = null;
      if (tiles || !c.ligada) { m.removeLayer(c.cam); c.cam.clearLayers(); }
      else { if (!m.hasLayer(c.cam)) c.cam.addTo(m); if (carregar !== false) this._carregar(k); }
    });
  },
  /** valor do campo para mostrar (situação do loteamento, lado da seção, valor em reais) */
  _val(k, c, v) {
    if (v == null || v === '') return v;
    if (c === 'situacao' && k === 'loteamentos') return this._sit(v);
    if (c === 'lado') { const l = this.LADOS.find(x => x[0] === v); return l ? l[1] : v; }
    if (c === 'valor_m2') return this._C().num(Number(v), 2);
    return v;
  },
  _entidades() { const C = this._C(), r = (C && C._resumo) || {}; return Object.keys(this.ENT).filter(k => !this.ENT[k].se || r[this.ENT[k].se] != null); },
  _naoHabilitado(k) { const C = this._C(); if (C) C._status(k === 'secoes' ? 'As seções (faces de quadra) ainda não foram habilitadas neste ambiente.' : 'As divisões territoriais (bairros, distritos, setores e loteamentos) ainda não foram habilitadas neste ambiente.', true); },
  _css() {
    if (document.getElementById('tr-css')) return;
    const s = document.createElement('style'); s.id = 'tr-css';
    s.textContent = '.tr-rot{background:rgba(255,255,255,.82)!important;border:1px solid #9aa5a0!important;border-radius:3px!important;box-shadow:none!important;padding:0 4px!important;font:600 11px/15px system-ui,sans-serif!important;color:#1d2a24!important;cursor:pointer}' +
      '.tr-rot:before{display:none!important}.tr-menu{position:absolute;z-index:1200;background:#fff;color:#1d2a24;border:1px solid #c9cfcc;border-radius:6px;padding:6px 9px;box-shadow:0 4px 14px rgba(0,0,0,.18);font:13px system-ui,sans-serif}' +
      '.tr-menu label{display:flex;align-items:center;gap:6px;margin:3px 0;cursor:pointer}.tr-menu i{display:inline-block;width:14px;height:10px;border:2px solid;border-radius:2px}' +
      '#tr-modal table.tr-tab{border-collapse:collapse;width:100%;font-size:12.5px;margin-top:6px}#tr-modal .tr-tab th,#tr-modal .tr-tab td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}' +
      '#tr-modal .tr-tab th{background:#f4f6f5;position:sticky;top:0}#tr-modal .tr-tab td.n{text-align:right;white-space:nowrap}#tr-modal .tr-barra{display:flex;flex-wrap:wrap;gap:6px;align-items:center}' +
      '#tr-modal select,#tr-modal input[type=text]{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit}#tr-modal .tr-pag{display:flex;gap:6px;align-items:center;margin-top:6px;font-size:12.5px}' +
      '#cad-ficha .tr-div td a,#cad-ficha a.tr-a{color:#0b5cad;cursor:pointer;text-decoration:underline}';
    document.head.appendChild(s);
  },
  /** texto que identifica uma entidade numa linha (nome, código, inscrição) */
  _titulo(k, o) {
    const E = this.ENT[k];
    if (k === 'lotes') return 'Lote ' + (o.cod_lote || 's/ código') + (o.inscricao ? ' · inscrição ' + o.inscricao : '');
    if (k === 'edificacoes') return 'Edificação nº ' + o.id + (o.inscricao ? ' · inscrição ' + o.inscricao : '');
    if (k === 'zonas') return 'Zona ' + (o.sigla || '?') + (o.nome ? ' — ' + o.nome : '');
    if (k === 'quadras') return 'Quadra ' + (o.nome || 's/ nº');
    if (k === 'logradouros') return (o.nome || 'Logradouro sem denominação');
    if (k === 'secoes') return 'Seção ' + (o.codigo || '?') + (o.logradouro ? ' — ' + o.logradouro : '');
    return E.um + ' ' + (o.nome || '') + (o.codigo ? ' (' + o.codigo + ')' : '');
  },
  _sit(v) { const s = this.SIT_LOT.find(x => x[0] === v); return s ? s[1] : v; },

  /* ── camadas das divisões no mapa ──────────────────────────────────────── */
  menu(btn) {
    const C = this._C(); if (!this.habilitado() && !this.habilitadoSec()) return this._naoHabilitado();
    if (!C._logado()) return C._status('Entre com seu usuário para ver o cadastro.', true);
    this._css();
    let d = document.getElementById('tr-menu'); if (d) { d.remove(); return; }
    d = document.createElement('div'); d.id = 'tr-menu'; d.className = 'tr-menu';
    const r = C._resumo.divisoes || {}, item = (k, def, n) => '<label><input type="checkbox" data-tr="' + k + '"' + (this._c[k] && this._c[k].ligada ? ' checked' : '') + '><i style="border-color:' + def.cor + (def.linha ? ';height:0;border-width:2px 0 2px 0' : '') + '"></i>' +
      def.rotulo + ' <span style="color:#667">(' + (n || 0) + ')</span></label>';
    d.innerHTML = (this.habilitado() ? '<b>Divisões territoriais</b>' + Object.keys(this.DIV).map(k => item(k, this.DIV[k], r[k])).join('') : '') +
      (this.habilitadoSec() ? '<b style="display:block;margin-top:4px">Seções</b>' + item('secoes', this.CAMS.secoes, C._resumo.secoes) + '<button class="cdt-b" id="tr-propor" style="margin:3px 0" title="Administrador: propõe as faces de quadra da área da tela pelos lados das quadras voltados para os eixos de logradouro; nada é gravado sem confirmação">⚙ Propor seções nesta área</button>' : '') +
      '<div style="font-size:11px;color:#667;max-width:230px">O nome ou o código sobre cada feição abre a ficha. Incluir: “Editar / desenhar” → Gravar no cadastro.</div>';
    const b = (btn && btn.getBoundingClientRect) ? btn.getBoundingClientRect() : { left: 20, bottom: 120 };
    d.style.left = Math.max(4, b.left) + 'px'; d.style.top = (b.bottom + 4 + window.scrollY) + 'px';
    document.body.appendChild(d);
    d.querySelectorAll('[data-tr]').forEach(i => { i.onchange = () => this.toggle(i.dataset.tr, i.checked); });
    if (d.querySelector('#tr-propor')) d.querySelector('#tr-propor').onclick = () => { d.remove(); this.proporSecoes(); };
    setTimeout(() => { const fora = ev => { if (!d.contains(ev.target) && ev.target !== btn) { d.remove(); document.removeEventListener('mousedown', fora, true); } }; document.addEventListener('mousedown', fora, true); }, 0);
  },
  _botao() { const b = document.getElementById('cad-divisoes'); if (b) b.className = Object.keys(this._c).some(k => this._c[k].ligada) ? 'layer-btn on-blue' : 'layer-btn'; },
  toggle(k, forcar) {
    const C = this._C(), m = this._m(), def = this._def(k); if (!m || !def) return;
    if (k === 'secoes' ? !this.habilitadoSec() : !this.habilitado()) return this._naoHabilitado(k);
    if (!C._logado()) return C._status('Entre com seu usuário para ver o cadastro.', true);
    this._css();
    if (!m.getPane('sgaDivisoes')) m.createPane('sgaDivisoes').style.zIndex = 340;     // abaixo do zoneamento, dos lotes e das demais camadas
    let c = this._c[k];
    if (!c) {
      c = this._c[k] = { ligada: false, caixa: null, ctrl: null };
      c.cam = L.geoJSON(null, {
        pane: 'sgaDivisoes', interactive: false,
        style: () => this._estilo(k),
        onEachFeature: (f, l) => {
          l.on('click', e => { if (C._captura || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return; L.DomEvent.stopPropagation(e); this.abrirEntidade(k, f.properties.id); });
          l.bindTooltip(C.esc(this.rotulo(k, f.properties)), { permanent: true, direction: 'center', className: 'tr-rot tr-rot-' + k, interactive: true });
        },
      });
      m.on('moveend', () => { if (c.ligada) { clearTimeout(c.t); c.t = setTimeout(() => this._carregar(k), 250); } });
    }
    c.ligada = forcar == null ? !c.ligada : !!forcar;
    if (c.ligada && !C._modoTiles) { if (!m.hasLayer(c.cam)) c.cam.addTo(m); c.caixa = null; this._carregar(k); }
    else { if (c.ctrl) c.ctrl.abort(); m.removeLayer(c.cam); c.cam.clearLayers(); c.caixa = null; }
    this._botao();
    if (C._modoTiles) C._sincTiles();                       // modo de blocos vetoriais: a camada entra (ou sai) dos blocos
  },
  async _carregar(k) {
    const C = this._C(), m = this._m(), c = this._c[k], def = this._def(k); if (!c || !c.ligada) return;
    if (C._modoTiles) { c.cam.clearLayers(); c.caixa = null; return; }        // desenhada pelos blocos vetoriais
    const zmin = (C._resumo.zoomMinimo && C._resumo.zoomMinimo[k]) || def.zmin;
    if (m.getZoom() < zmin) { c.cam.clearLayers(); c.caixa = null; return C._status(def.rotulo + ': aproxime o mapa (zoom ' + zmin + ' ou mais).' + C._dicaTiles(k)); }
    if (c.caixa && c.caixa.contains(m.getBounds())) return;
    const b = m.getBounds().pad(0.15);
    if (c.ctrl) c.ctrl.abort(); const ctrl = c.ctrl = new AbortController();
    try {
      const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/camada/' + k + '?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(7)).join(','), { headers: C._cab(), signal: ctrl.signal });
      if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.erro) || ('erro ' + r.status)); }
      const g = await r.json(); if (ctrl.signal.aborted || !c.ligada) return;
      c.cam.clearLayers(); c.cam.addData(g); c.caixa = g.truncado ? null : b;
      C._status(g.features.length ? def.rotulo + ': ' + g.features.length + ' na tela' + (g.truncado ? ' (limite atingido: aproxime)' : '') + '.' : 'Nenhum registro de ' + def.rotulo.toLowerCase() + ' nesta área.');
    } catch (e) { if (e.name !== 'AbortError') C._status(def.rotulo + ': ' + e.message, true); }
  },
  recarregar(k) {
    const C = this._C(), ks = k ? [k] : Object.keys(this._c);
    if (C && C._modoTiles) { if (ks.some(x => this._c[x] && this._c[x].ligada)) C._recarregarTiles(); return; }
    ks.forEach(x => { const c = this._c[x]; if (c) { c.caixa = null; if (c.ligada) this._carregar(x); } });
  },
  /** depois de gravar pelo editor: relê o resumo (contagens) e liga a camada gravada */
  async aposGravar(k, n) {
    const C = this._C(); if (!this._def(k)) return;
    try {
      const d = n == null ? 1 : n;                                        // quantas entraram (negativo quando saíram)
      if (k === 'secoes') C._resumo = Object.assign({}, C._resumo, { secoes: Math.max(0, (C._resumo.secoes || 0) + d) });
      else { C._resumo = Object.assign({}, C._resumo, { divisoes: Object.assign({}, C._resumo.divisoes || {}) }); C._resumo.divisoes[k] = Math.max(0, (C._resumo.divisoes[k] || 0) + d); }
    } catch (_) {}
    if (!(this._c[k] && this._c[k].ligada)) this.toggle(k, true); else this.recarregar(k);
  },

  /* ── na ficha do lote ──────────────────────────────────────────────────── */
  async naFichaDoLote(el, id) {
    if (!el || (!this.habilitado() && !this.habilitadoSec())) return;
    const C = this._C(), E = x => C.esc(x);
    try {
      const d = await C._get('/lote/' + id + '/divisoes'); if (!document.body.contains(el)) return;
      const sec = Array.isArray(d.secoes) && this.habilitadoSec() ? '<details open><summary>Seções (faces de quadra) de frente</summary>' + (d.secoes.length ? '<table class="cdt-tab tr-div"><tr><th>Seção</th><th>Logradouro</th><th>Testada</th><th>R$/m²</th></tr>' +
        d.secoes.map(x => '<tr><td><a class="tr-a" data-k="secoes" data-id="' + x.id + '">' + E(x.codigo) + '</a></td><td>' + E(x.logradouro || '—') + '</td><td>' + C.num(x.testada_m, 2) + ' m</td><td>' + (x.valor_m2 == null ? '—' : C.num(x.valor_m2, 2)) + '</td></tr>').join('') + '</table>' : '<div class="cdt-nota">Nenhuma seção cadastrada de frente para este lote.</div>') +
        '<div class="cdt-nota">De frente: o contorno do lote acompanha a linha da seção por pelo menos 1 m (faixa de 1 m).</div></details>' : '';
      if (!d.habilitado || !this.habilitado()) { el.innerHTML = sec; el.querySelectorAll('[data-k]').forEach(a => { a.onclick = () => this.abrirEntidade(a.dataset.k, +a.dataset.id); }); return; }
      const lin = k => '<tr><th>' + this.DIV[k].um + '</th><td>' + (d[k] ? '<a class="tr-a" data-k="' + k + '" data-id="' + d[k].id + '">' + E(d[k].nome) + (d[k].codigo ? ' (' + E(d[k].codigo) + ')' : '') + '</a>' +
        (k === 'loteamentos' && d[k].situacao ? ' <span class="cdt-cinza">' + E(this._sit(d[k].situacao)) + '</span>' : '') : '<i>não cadastrado</i>') + '</td></tr>';
      el.innerHTML = '<details open><summary>Localização no município</summary><table class="cdt-tab tr-div">' + Object.keys(this.DIV).map(lin).join('') + '</table>' +
        '<div class="cdt-nota">Pela posição do lote (ponto interno); com divisões sobrepostas, vale a menor.</div></details>' + sec;
      el.querySelectorAll('[data-k]').forEach(a => { a.onclick = () => this.abrirEntidade(a.dataset.k, +a.dataset.id); });
    } catch (e) { el.innerHTML = '<div class="cdt-aviso">Localização no município: ' + E(e.message) + '</div>'; }
  },

  /* ── área de gestão ────────────────────────────────────────────────────── */
  async gestao(camada) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para consultar o cadastro.', true);
    this._css();
    const ents = this._entidades();
    if (camada && ents.includes(camada) && camada !== this._g.camada) this._g = { camada, busca: '', pagina: 1 };
    if (!ents.includes(this._g.camada)) this._g = { camada: 'lotes', busca: '', pagina: 1 };
    let d = document.getElementById('tr-modal');
    if (!d) {
      d = document.createElement('div'); d.id = 'tr-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
      d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Gestão do cadastro</b><span style="flex:1"></span><button class="cdt-b" id="trg-fechar">Fechar</button></div><div class="cdt-folha">' +
        '<div class="tr-barra"><label>Entidade <select id="trg-ent">' + ents.map(k => '<option value="' + k + '">' + this.ENT[k].rotulo + '</option>').join('') + '</select></label>' +
        '<input type="text" id="trg-q" autocomplete="off" name="sga-gestao-busca" maxlength="80" placeholder="procurar por nome, código, inscrição ou nº interno" style="flex:1;min-width:200px">' +
        '<button class="cdt-b" id="trg-buscar">Procurar</button><button class="cdt-b" id="trg-csv" title="Exporta a lista inteira (com o filtro) em CSV">⬇ CSV</button></div>' +
        '<div class="cdt-nota" id="trg-nota"></div><div class="rl-msg" id="trg-msg" style="font-size:12px;min-height:15px"></div><div id="trg-corpo"></div></div></div>';
      d.querySelector('#trg-fechar').onclick = () => d.remove();
      d.querySelector('#trg-ent').onchange = e => { this._g = { camada: e.target.value, busca: '', pagina: 1 }; d.querySelector('#trg-q').value = ''; this._listar(); };
      d.querySelector('#trg-buscar').onclick = () => { this._g.busca = d.querySelector('#trg-q').value.trim(); this._g.pagina = 1; this._listar(); };
      d.querySelector('#trg-q').onkeydown = e => { if (e.key === 'Enter') d.querySelector('#trg-buscar').click(); };
      d.querySelector('#trg-csv').onclick = () => this.csv();
    }
    d.querySelector('#trg-ent').value = this._g.camada; d.querySelector('#trg-q').value = this._g.busca;
    await this._listar();
  },
  _msg(t, erro) { const m = document.getElementById('trg-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  async _listar() {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c), g = this._g, corpo = document.getElementById('trg-corpo'); if (!corpo) return;
    const ent = this.ENT[g.camada], nota = document.getElementById('trg-nota');
    nota.textContent = (this.DIV[g.camada] ? 'Divisão territorial: a ligação com lotes, quadras e edificações é pela posição. ' : g.camada === 'secoes' ? 'Seção (face de quadra): os lotes de frente são os que acompanham a linha por pelo menos 1 m. ' : '') + 'Medidas no plano UTM do município (SIRGAS 2000). Incluir: “Editar / desenhar” → Gravar no cadastro' + (g.camada === 'secoes' ? ', ou “Divisões e seções” → Propor seções nesta área' : '') + '.';
    corpo.innerHTML = '<div class="cdt-nota">Carregando…</div>';
    try {
      const r = this._lista = await C._get('/entidades/' + g.camada + '?pagina=' + g.pagina + '&por=' + this.POR + (g.busca ? '&busca=' + encodeURIComponent(g.busca) : ''));
      if (!document.getElementById('trg-corpo')) return;
      const pol = r.geometria === 'poligono', cs = r.campos;
      this._msg(r.total ? N(r.total, 0) + ' ' + (r.total === 1 ? 'registro' : 'registros') + (g.busca ? ' para “' + g.busca + '”' : '') + '.' : '');
      if (!r.total) { corpo.innerHTML = '<div class="cdt-nota">' + (g.busca ? 'Nada encontrado para “' + E(g.busca) + '”.' : 'Nenhum registro de ' + ent.rotulo.toLowerCase() + ' no cadastro.') + '</div>'; return; }
      corpo.innerHTML = '<div style="max-height:56vh;overflow:auto"><table class="tr-tab" id="trg-tab"><thead><tr><th>Nº interno</th>' + cs.map(k => '<th>' + E(ent.campos[k] || k) + '</th>').join('') +
        (pol ? '<th>Área (m²)</th><th>Perímetro (m)</th>' : '<th>Comprimento (m)</th>') + '<th></th></tr></thead><tbody>' +
        r.itens.map(o => '<tr data-id="' + o.id + '"><td class="n">' + o.id + '</td>' + cs.map(k => '<td>' + (o[k] == null ? '<span class="cdt-cinza">—</span>' : E(this._val(g.camada, k, o[k]))) + '</td>').join('') +
          (pol ? '<td class="n">' + N(o.area_m2, 2) + '</td><td class="n">' + N(o.perimetro_m, 2) + '</td>' : '<td class="n">' + N(o.comprimento_m, 2) + '</td>') +
          '<td style="white-space:nowrap"><button class="cdt-b" data-loc="' + o.id + '" title="Localizar no mapa">🔍</button> <button class="cdt-b" data-abrir="' + o.id + '">Abrir</button></td></tr>').join('') + '</tbody></table></div>' +
        '<div class="tr-pag"><button class="cdt-b" id="trg-ant"' + (r.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span id="trg-pg">Página ' + r.pagina + ' de ' + r.paginas + '</span><button class="cdt-b" id="trg-prox"' + (r.pagina >= r.paginas ? ' disabled' : '') + '>Próxima ›</button></div>';
      corpo.querySelector('#trg-ant').onclick = () => { g.pagina--; this._listar(); };
      corpo.querySelector('#trg-prox').onclick = () => { g.pagina++; this._listar(); };
      corpo.querySelectorAll('[data-loc]').forEach(b => { b.onclick = () => { const o = r.itens.find(x => x.id === +b.dataset.loc); this._fechar(); this.localizar(o.bbox); this.abrirEntidade(g.camada, o.id); }; });
      corpo.querySelectorAll('[data-abrir]').forEach(b => { b.onclick = () => { this._fechar(); this.abrirEntidade(g.camada, +b.dataset.abrir, true); }; });
    } catch (e) { corpo.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; }
  },
  _fechar() { const d = document.getElementById('tr-modal'); if (d) d.remove(); },
  localizar(bbox) { const m = this._m(); if (m && bbox) m.fitBounds(L.latLngBounds([bbox[1], bbox[0]], [bbox[3], bbox[2]]), { maxZoom: 19, padding: [50, 50] }); },
  /** CSV da lista inteira (com o filtro), página a página; separador ponto e vírgula, decimais com vírgula */
  async csv() {
    const C = this._C(), g = this._g, ent = this.ENT[g.camada];
    this._msg('Preparando o CSV…');
    try {
      let pg = 1, todos = [], r;
      do { r = await C._get('/entidades/' + g.camada + '?pagina=' + pg + '&por=200' + (g.busca ? '&busca=' + encodeURIComponent(g.busca) : '')); todos = todos.concat(r.itens); pg++; } while (pg <= r.paginas && pg <= 100);
      const pol = r.geometria === 'poligono', q = v => { const s = v == null ? '' : String(v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }, n = v => Number(v).toFixed(2).replace('.', ',');
      const cab = ['id'].concat(r.campos.map(k => ent.campos[k] || k), pol ? ['area_m2', 'perimetro_m'] : ['comprimento_m'], ['oeste', 'sul', 'leste', 'norte']);
      const linhas = todos.map(o => [o.id].concat(r.campos.map(k => o[k]), pol ? [n(o.area_m2), n(o.perimetro_m)] : [n(o.comprimento_m)], o.bbox.map(v => Number(v).toFixed(7))).map(q).join(';'));
      const blob = new Blob(['\ufeff' + cab.map(q).join(';') + '\r\n' + linhas.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = g.camada + '_' + C._ibge + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      this._msg('CSV com ' + todos.length + ' registros' + (r.total > todos.length ? ' (de ' + r.total + '; limite de 20.000 por arquivo)' : '') + '.');
      return { linhas: todos.length, total: r.total };
    } catch (e) { this._msg('CSV: ' + e.message, true); }
  },

  /* ── ficha de uma entidade ─────────────────────────────────────────────── */
  async abrirEntidade(k, id, localizar, aviso) {
    const C = this._C(), m = this._m(); if (!C || !m) return;
    if (k === 'lotes') { await C.abrirLote(id); if (localizar && C._sel) m.fitBounds(C._sel.getBounds(), { maxZoom: 19, padding: [60, 60] }); return; }
    if (k === 'edificacoes' && window.EdificacoesCadastro) { await EdificacoesCadastro.abrir(id); if (localizar) { try { const o = await C._get('/entidade/edificacoes/' + id); this.localizar(o.bbox); } catch (_) {} } return; }
    const E = x => C.esc(x), N = (v, c) => C.num(v, c), ent = this.ENT[k]; if (!ent) return;
    let p = document.getElementById('cad-ficha');
    if (!p) { p = document.createElement('div'); p.id = 'cad-ficha'; p.className = 'cdt-painel'; (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p); L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p); }
    p.innerHTML = '<div class="cdt-nota">Carregando…</div>'; if (window.Visualizador360) Visualizador360.fichaAberta();
    try {
      const o = this._ent = await C._get('/entidade/' + k + '/' + id);
      if (C._sel) m.removeLayer(C._sel); C._ficha = null;
      C._sel = L.geoJSON(o.geometry, { style: { color: '#ffd600', weight: 4, fillColor: '#ffd600', fillOpacity: o.area_m2 != null ? 0.12 : 0 }, interactive: false }).addTo(m);
      if (localizar) m.fitBounds(C._sel.getBounds(), { maxZoom: 19, padding: [60, 60] });
      const lin = (r, v) => '<tr><th>' + r + '</th><td>' + v + '</td></tr>', vazio = '<i>não informado</i>';
      const d = o.dentro;
      p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h3>' + E(this._titulo(k, o)) + '</h3>' + (aviso ? '<div class="cdt-ok">' + E(aviso) + '</div>' : '') + '<table class="cdt-tab">' +
        lin('Nº interno', o.id) + Object.keys(ent.campos).map(c => c in o ? lin(E(ent.campos[c]), o[c] == null || o[c] === '' ? vazio : E(this._val(k, c, o[c]))) : '').join('') +
        (o.area_m2 != null ? lin('Área', N(o.area_m2, 2) + ' m²' + (o.area_m2 >= 10000 ? ' <span class="cdt-cinza">(' + N(o.area_m2 / 10000, 4) + ' ha)</span>' : '')) + lin('Perímetro', N(o.perimetro_m, 2) + ' m') : lin(o.via ? 'Comprimento do trecho' : 'Comprimento', N(o.comprimento_m, 2) + ' m')) +
        (o.via ? lin('Logradouro inteiro', N(o.via.trechos, 0) + (o.via.trechos === 1 ? ' trecho' : ' trechos') + ', ' + N(o.via.comprimento_m, 2) + ' m <span class="cdt-cinza">(pelo nome)</span>') : '') +
        (d ? lin('Dentro (pela posição)', N(d.lotes, 0) + (d.lotes === 1 ? ' lote' : ' lotes') + ' (' + N(d.area_lotes_m2, 2) + ' m²)' + (d.quadras != null ? '<br>' + N(d.quadras, 0) + (d.quadras === 1 ? ' quadra' : ' quadras') : '') +
          (d.logradouros != null ? '<br>' + N(d.logradouros, 0) + (d.logradouros === 1 ? ' logradouro' : ' logradouros') + ' (por nome)' : '') + (d.edificacoes != null ? '<br>' + N(d.edificacoes, 0) + (d.edificacoes === 1 ? ' edificação' : ' edificações') : '')) : '') +
        (Array.isArray(o.lotes_de_frente) ? lin('Lotes de frente', o.lotes_de_frente.length ? o.lotes_de_frente.slice(0, 30).map(l => '<a class="tr-a" data-lote="' + l.id + '">' + E(l.cod_lote || ('id ' + l.id)) + '</a> <span class="cdt-cinza">(' + N(l.testada_m, 2) + ' m)</span>').join(', ') +
          (o.lotes_de_frente.length > 30 ? ' e mais ' + (o.lotes_de_frente.length - 30) : '') + '<br><span class="cdt-cinza">' + N(o.lotes_de_frente.length, 0) + ' lote(s); testada somada ' + N(o.lotes_de_frente.reduce((a, l) => a + l.testada_m, 0), 2) + ' m</span>' : '<i>nenhum lote acompanha esta linha</i>') : '') +
        '</table><div class="cdt-nota">Medidas no plano UTM (EPSG:' + o.epsg + ')' + (o.origem ? ' · origem: ' + E(o.origem) : '') + '</div>' +
        '<div class="cdt-acoes"><button class="cdt-b" id="tre-zoom">🔍 Aproximar</button><button class="cdt-b" id="tre-hist">🕘 Histórico</button>' +
        (window.EditorMapa ? '<button class="cdt-b" id="tre-ed" title="Copia a geometria para o editor; lá ela pode ser alterada e regravada no cadastro">✏ Levar ao editor</button>' : '') +
        (k === 'zonas' && window.ViabilidadeCadastro ? '<button class="cdt-b" id="tre-zona">📑 Parâmetros da zona</button>' : '') +
        '<button class="cdt-b" id="tre-lista">☰ Gestão</button></div><div id="tre-docs"></div><div id="tre-adm"></div>' + (k === 'secoes' ? '<div id="tre-bic"></div>' : '') + (k === 'secoes' || k === 'logradouros' ? '<div id="tre-anexos"></div>' : '');
      p.querySelector('.cdt-x').onclick = () => C.fecharFicha();
      p.querySelector('#tre-zoom').onclick = () => m.fitBounds(C._sel.getBounds(), { maxZoom: 19, padding: [60, 60] });
      p.querySelector('#tre-hist').onclick = () => C.abrirHistorico({ camada: k, id: o.id, titulo: this._titulo(k, o) });
      p.querySelector('#tre-lista').onclick = () => this.gestao(k);
      if (p.querySelector('#tre-ed')) p.querySelector('#tre-ed').onclick = () => this.levarAoEditor(k, o);
      if (p.querySelector('#tre-zona')) p.querySelector('#tre-zona').onclick = () => ViabilidadeCadastro.abrirZona(o.sigla, o.id);
      p.querySelectorAll('[data-lote]').forEach(a => { a.onclick = () => C.abrirLote(+a.dataset.lote); });
      if (window.DocumentosModelos) DocumentosModelos.naFeicao(p.querySelector('#tre-docs'), 'cad:' + k, o.id);
      if (p.querySelector('#tre-bic') && window.BicCadastro) BicCadastro.naSecao(p.querySelector('#tre-bic'), o.id);
      if (p.querySelector('#tre-anexos') && window.AnexosCadastro) AnexosCadastro.naFeicao(p.querySelector('#tre-anexos'), k, o.id);
      C._pode('edicao:' + k).then(adm => { const a = document.getElementById('tre-adm'); if (!a || !adm || !this._ent || this._ent.id !== o.id) return;
        a.innerHTML = '<div class="cdt-acoes"><button class="cdt-b" id="tre-corr">✎ Corrigir dados</button><button class="cdt-b" id="tre-exc">🗑 Excluir do cadastro</button></div><div id="tre-form"></div>';
        a.querySelector('#tre-corr').onclick = () => this._form(k, o, 'corrigir'); a.querySelector('#tre-exc').onclick = () => this._form(k, o, 'excluir'); });
    } catch (e) { p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><div class="cdt-aviso">' + E(e.message) + '</div>'; p.querySelector('.cdt-x').onclick = () => C.fecharFicha(); }
  },
  _form(k, o, modo) {
    const C = this._C(), E = x => C.esc(x), ent = this.ENT[k], f = document.getElementById('tre-form'); if (!f) return;
    const campos = Object.keys(ent.campos).filter(c => c in o);
    const ctl = c => c === 'situacao' && k === 'loteamentos'
      ? '<select data-c="situacao"><option value="">não informada</option>' + this.SIT_LOT.map(s => '<option value="' + s[0] + '"' + (o.situacao === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select>'
      : c === 'lado' ? '<select data-c="lado"><option value="">não informado</option>' + this.LADOS.map(s => '<option value="' + s[0] + '"' + (o.lado === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select>'
      : '<input type="text" data-c="' + c + '" maxlength="' + (c === 'observacao' || c === 'ato' ? 300 : 120) + '" value="' + E(o[c] == null ? '' : o[c]) + '" style="width:100%">';
    const motivoHtml = '<label style="display:block;margin:3px 0">Motivo <input type="text" id="tre-mot" maxlength="300" placeholder="obrigatório" style="width:100%"></label>';
    f.innerHTML = '<div class="cdt-caixa" style="margin-top:6px">' + (modo === 'corrigir' ? '<div class="cdt-nota">Informe o motivo: cada mudança grava sozinha com ele e entra no histórico.</div>' + motivoHtml +
        campos.map(c => '<label style="display:block;margin:3px 0">' + E(ent.campos[c]) + ' ' + ctl(c) + '</label>').join('') :
      '<div class="cdt-aviso">A geometria e os dados saem do cadastro; fica no histórico e pode ser restaurado.</div>' + motivoHtml) +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="tre-ok">' + (modo === 'corrigir' ? 'Gravar' : 'Excluir') + '</button><button class="cdt-b" id="tre-cancel">Cancelar</button></div><div class="rl-msg" id="tre-msg" style="font-size:12px"></div></div>';
    const msg = (t, e) => { const x = f.querySelector('#tre-msg'); x.textContent = t; x.style.color = e ? '#b23b00' : '#1f6f43'; };
    if (modo === 'corrigir') {          // F008: com o motivo, cada mudança grava sozinha e entra no histórico
      const props = () => { const p = {}; campos.forEach(c => { p[c] = f.querySelector('[data-c="' + c + '"]').value.trim(); }); return p; };
      const atualizada = async gravou => { if (!gravou) { f.innerHTML = ''; return; } this.recarregar(k); C.recarregar(); await this.abrirEntidade(k, o.id, false, 'Dados gravados no cadastro (fica no histórico).'); };
      SalvamentoAutomatico.edicaoComMotivo({
        raiz: f, ok: f.querySelector('#tre-ok'), nao: f.querySelector('#tre-cancel'), motivo: f.querySelector('#tre-mot'), props,
        salvar: dd => C._enviar('PUT', '/feicao/' + k + '/' + o.id, dd),
        concluir: async gravou => { if (!gravou) { msg('Nada foi alterado.', true); return false; } return atualizada(true); },
        fechar: atualizada,
      });
      return;
    }
    f.querySelector('#tre-cancel').onclick = () => { f.innerHTML = ''; };
    f.querySelector('#tre-ok').onclick = async () => {
      const motivo = f.querySelector('#tre-mot').value.trim(); if (motivo.length < 5) return msg('Informe o motivo (pelo menos 5 caracteres).', true);
      try {
        await C._enviar('DELETE', '/feicao/' + k + '/' + o.id, { motivo });
        C.fecharFicha(); this.recarregar(k); C.recarregar(); C._status(this._titulo(k, o) + ' excluído do cadastro (fica no histórico).');
      } catch (e) { msg(e.message, true); }
    };
  },
  /* ── propor seções (faces de quadra) pela área da tela ─────────────────── */
  async proporSecoes() {
    const C = this._C(), m = this._m(); if (!C || !m) return;
    if (!this.habilitadoSec()) return this._naoHabilitado('secoes');
    if (!(await C._pode('edicao:secoes'))) return C._status('Seu perfil neste município não permite gravar seções no cadastro.', true);
    if (m.getZoom() < 15) return C._status('Propor seções: aproxime o mapa (zoom 15 ou mais).', true);
    const b = m.getBounds(); C._status('Propondo seções para as quadras da tela…');
    let r; try { r = await C._get('/secoes/propor?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(7)).join(',')); }
    catch (e) { return C._status('Propor seções: ' + e.message, true); }
    if (!r.faces.length) return C._status(r.quadras ? 'Nenhuma face proposta para as quadras da tela.' : 'Nenhuma quadra do cadastro na tela.', true);
    C._status(''); this._prop = { faces: r.faces, quadras: r.quadras, truncado: r.truncado, feito: null }; this._css(); this._janelaProp();
  },
  _janelaProp() {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c), P = this._prop, fs = P.faces;
    let d = document.getElementById('trs-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'trs-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    const marcadas = () => fs.filter(f => f.marcar).length;
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Propor seções (faces de quadra)</b><span style="flex:1"></span><button class="cdt-b" id="trs-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="cdt-nota">' + N(fs.length, 0) + ' faces propostas para ' + N(P.quadras, 0) + ' quadra(s) da tela' + (P.truncado ? ' (limite de 150 quadras: aproxime para ver as demais)' : '') +
      '. Cada lado da quadra recebe o eixo de logradouro mais próximo (até 30 m); lados seguidos da mesma rua formam uma face, cortada nas quinas. Confira, corrija os códigos e grave só as marcadas. Nada é gravado sem confirmação.</div>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="trs-mapa">🗺 Ver no mapa</button><button class="cdt-b" id="trs-todas">Marcar as sem aviso</button><button class="cdt-b" id="trs-nenhuma">Desmarcar todas</button><span id="trs-n" style="align-self:center"></span></div>' +
      '<div style="max-height:46vh;overflow:auto"><table class="tr-tab"><thead><tr><th></th><th>Código</th><th>Logradouro</th><th>Quadra</th><th>Comprimento</th><th>Aviso</th></tr></thead><tbody>' +
      fs.map(f => '<tr data-i="' + f.i + '"><td><input type="checkbox" data-m="' + f.i + '"' + (f.marcar ? ' checked' : '') + (f.existente != null ? ' disabled' : '') + '></td>' +
        '<td><input type="text" data-c="' + f.i + '" maxlength="40" value="' + E(f.codigo) + '" style="width:90px"></td><td>' + E(f.logradouro || '—') + '</td><td>' + E(f.quadra) + '</td>' +
        '<td class="n">' + N(f.comprimento_m, 2) + ' m</td><td class="cdt-cinza">' + E(f.aviso || '') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<div style="margin-top:8px"><label>Motivo <input type="text" id="trs-mot" maxlength="300" style="width:min(100%,360px)" placeholder="obrigatório"></label> <button class="cdt-b cdt-pri" id="trs-gravar">Gravar as marcadas</button></div>' +
      '<div class="rl-msg" id="trs-msg" style="font-size:12.5px;min-height:16px"></div><div id="trs-fim"></div></div></div>';
    const n = () => { d.querySelector('#trs-n').textContent = N(marcadas(), 0) + ' marcada(s)'; this._previaProp(); };
    d.querySelectorAll('[data-m]').forEach(c => { c.onchange = () => { fs[+c.dataset.m].marcar = c.checked; n(); }; });
    d.querySelectorAll('[data-c]').forEach(c => { c.onchange = () => { fs[+c.dataset.c].codigo = c.value.trim(); }; });
    d.querySelector('#trs-todas').onclick = () => { fs.forEach(f => { f.marcar = f.existente == null && !f.aviso; }); d.querySelectorAll('[data-m]').forEach(c => { c.checked = fs[+c.dataset.m].marcar; }); n(); };
    d.querySelector('#trs-nenhuma').onclick = () => { fs.forEach(f => { f.marcar = false; }); d.querySelectorAll('[data-m]').forEach(c => { c.checked = false; }); n(); };
    d.querySelector('#trs-fechar').onclick = () => this._fecharProp();
    d.querySelector('#trs-mapa').onclick = () => this._verPropNoMapa();
    d.querySelector('#trs-gravar').onclick = () => this._gravarProp();
    n();
  },
  _previaProp() {
    const m = this._m(), P = this._prop; if (!m || !P) return;
    if (this._prevProp) m.removeLayer(this._prevProp);
    this._prevProp = L.geoJSON({ type: 'FeatureCollection', features: P.faces.map(f => ({ type: 'Feature', properties: { i: f.i }, geometry: f.geometry })) }, {
      interactive: false, style: ft => { const f = P.faces[ft.properties.i]; return { color: f.existente != null ? '#ec4647' : f.marcar ? '#00b894' : '#8a8f8d', weight: f.marcar ? 6 : 4, opacity: 0.9, dashArray: f.marcar ? null : '6 5' }; },
      onEachFeature: (ft, l) => { const f = P.faces[ft.properties.i]; l.bindTooltip(this._C().esc(f.codigo), { permanent: true, direction: 'center', className: 'tr-rot' }); } }).addTo(m);
  },
  _verPropNoMapa() {
    const m = this._m(), d = document.getElementById('trs-modal'); if (!m || !this._prevProp) return;
    try { m.fitBounds(this._prevProp.getBounds(), { maxZoom: 19, padding: [40, 40] }); } catch (_) {}
    if (d) d.style.display = 'none';
    const b = document.createElement('div'); b.id = 'trs-volta'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>Seções propostas</b> <span style="color:#00b894">━ marcada</span> <span style="color:#8a8f8d">┅ não marcada</span> <span style="color:#ec4647">━ já existe</span> <button class="cdt-b" id="trs-volta-b">Voltar à lista</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('#trs-volta-b').onclick = () => { b.remove(); const dd = document.getElementById('trs-modal'); if (dd) dd.style.display = ''; };
  },
  _fecharProp() {
    const d = document.getElementById('trs-modal'); if (d) d.remove(); const b = document.getElementById('trs-volta'); if (b) b.remove();
    if (this._prevProp && this._m()) this._m().removeLayer(this._prevProp); this._prevProp = null;
  },
  async _gravarProp() {
    const C = this._C(), P = this._prop, d = document.getElementById('trs-modal'); if (!P || !d) return;
    const msg = (t, e) => { const x = d.querySelector('#trs-msg'); x.textContent = t || ''; x.style.color = e ? '#b23b00' : '#1f6f43'; };
    const sel = P.faces.filter(f => f.marcar && f.existente == null), motivo = d.querySelector('#trs-mot').value.trim();
    if (!sel.length) return msg('Marque pelo menos uma face.', true);
    if (motivo.length < 5) return msg('Informe o motivo (pelo menos 5 caracteres).', true);
    const sem = sel.filter(f => !f.codigo || f.codigo.length > 40); if (sem.length) return msg('Há face marcada sem código (ou com mais de 40 caracteres): ' + (sem[0].codigo || 'linha ' + (sem[0].i + 1)) + '.', true);
    const vistos = {}, dup = sel.find(f => { const k = f.codigo.toUpperCase(); if (vistos[k]) return true; vistos[k] = 1; return false; });
    if (dup) return msg('Código repetido entre as marcadas: ' + dup.codigo + '.', true);
    if (!window.confirm('Gravar ' + sel.length + ' seção(ões) no cadastro? Fica no histórico e pode ser desfeito por aqui.')) return;
    const bt = d.querySelector('#trs-gravar'); bt.disabled = true; msg('Gravando…');
    const feito = P.feito = { grupos: [], criadas: 0 };
    try {
      for (let k = 0; k < sel.length; k += 200) {
        const parte = sel.slice(k, k + 200);
        const r = await C._enviar('POST', '/feicoes', { camada: 'secoes', motivo, feicoes: parte.map(f => ({ geometry: f.geometry, properties: { codigo: f.codigo, logradouro: f.logradouro, quadra: f.quadra, origem_proposta: 'faces da quadra' } })) });
        feito.grupos.push(r.grupo); feito.criadas += r.criadas.length; parte.forEach((f, j) => { f.existente = r.criadas[j]; f.marcar = false; f.aviso = 'gravada (nº ' + r.criadas[j] + ')'; });
      }
      msg('');
    } catch (e) { msg('Gravação interrompida: ' + e.message + (feito.criadas ? '. ' + feito.criadas + ' já gravada(s).' : ''), true); }
    if (feito.criadas) {
      this.aposGravar('secoes', feito.criadas); this._previaProp();
      const fim = d.querySelector('#trs-fim');
      fim.innerHTML = '<div class="cdt-ok" id="trs-feito">' + C.num(feito.criadas, 0) + ' seção(ões) gravada(s) no cadastro.</div><div class="cdt-acoes"><button class="cdt-b" id="trs-desf">↩ Desfazer esta gravação</button></div><div id="trs-desf-f"></div>';
      fim.querySelector('#trs-desf').onclick = () => {
        const f2 = fim.querySelector('#trs-desf-f');
        f2.innerHTML = '<label>Motivo <input type="text" id="trs-dmot" maxlength="300" style="width:min(100%,320px)"></label> <button class="cdt-b cdt-pri" id="trs-dok">Desfazer</button>';
        f2.querySelector('#trs-dok').onclick = async () => {
          const mot = f2.querySelector('#trs-dmot').value.trim(); if (mot.length < 5) return msg('Informe o motivo para desfazer (pelo menos 5 caracteres).', true);
          try {
            let n2 = 0; for (const g of feito.grupos) { const x = await C._enviar('POST', '/importacao/desfazer', { camada: 'secoes', grupo: g, motivo: mot }); n2 += x.retiradas; }
            f2.innerHTML = '<div class="cdt-ok" id="trs-desfeito">Gravação desfeita: ' + C.num(n2, 0) + ' seção(ões) retirada(s) do cadastro.</div>'; fim.querySelector('#trs-desf').remove();
            this.aposGravar('secoes', -n2); msg('');
          } catch (e) { msg('Desfazer: ' + e.message, true); }
        };
      };
    }
    bt.disabled = false; d.querySelector('#trs-n').textContent = C.num(P.faces.filter(f => f.marcar).length, 0) + ' marcada(s)';
  },
  /** copia a geometria da entidade para o editor, marcada com a camada e o nº interno (o editor pode regravá-la) */
  levarAoEditor(k, o) {
    if (!window.EditorMapa) return;
    if (!document.getElementById('edm-painel')) EditorMapa.abrir();
    const g = o.geometry, geo = g.type === 'MultiPolygon' && g.coordinates.length === 1 ? { type: 'Polygon', coordinates: g.coordinates[0] } : g.type === 'MultiLineString' && g.coordinates.length === 1 ? { type: 'LineString', coordinates: g.coordinates[0] } : g;
    EditorMapa._sel.clear();       // só a feição trazida fica selecionada: com outra junto, a gravação incluiria feições novas em vez de atualizar esta
    EditorMapa._incluir([{ type: 'Feature', properties: { nome: this._titulo(k, o), cad_camada: k, cad_feicao: o.id }, geometry: geo }], true);
    // o editor relê os campos da tela a cada redesenho: sem tirar o id da lista de camadas, a escolha voltaria a ser a que está na tela
    const s = document.getElementById('edg-cam'); if (s) s.removeAttribute('id');
    EditorMapa._vals = Object.assign(EditorMapa._vals || {}, { 'edg-cam': k }); EditorMapa._desenhar();
    EditorMapa._status(this._titulo(k, o) + ' copiado para o desenho (o cadastro não é alterado até gravar).');
  },
};

/**
 * SGA — Maquete digital georreferenciada (F060: Planalto nº 236 e 237) · servidor: server/routes/maquetes3d.js
 *
 * • Janela "🏙 Maquetes digitais" (barra Cadastro e painel do 3D): maquetes do município com quem vê cada uma (todos os usuários
 *   do município ou só os perfis escolhidos); para quem grava, criar, corrigir (grava sozinho), excluir com motivo e importar os
 *   elementos (arquivos GLB, glTF 2.0 binário), que entram no centro do mapa e depois são posicionados no 3D.
 * • No mapa 3D (mapa3d.js), seção "Maquetes digitais": ligar e desligar cada maquete que o usuário pode ver; quem grava escolhe um
 *   elemento e ajusta, vendo na hora, a posição (clique no mapa ou centro da tela), a altura (m acima do terreno), a escala, o rumo
 *   (giro horário a partir do norte), a inclinação (a frente para cima ou para baixo), a rotação (tombar para a direita ou para a
 *   esquerda), o ponto de referência (centro da base ou origem do arquivo) e se aparece; cada ajuste grava sozinho.
 * • Desenho: three.js 0.188.0 (licença MIT) numa camada personalizada do MapLibre, com GLTFLoader, DRACOLoader e o decodificador
 *   meshopt, carregados do unpkg só quando uma maquete é ligada (mapa de importação "three" em index.html). Eixos do glTF: x leste,
 *   y para cima, −z norte; metros. Matriz de cada elemento = posição (Mercator) · escala (y invertido) · rumo · inclinação ·
 *   rotação · (glTF → leste-norte-acima), como no exemplo oficial do MapLibre GL JS de modelo 3D com three.js. Cada elemento é
 *   desenhado com a própria matriz multiplicada no processador (precisão em zoom alto).
 */
window.Maquetes3D = {
  T_URL: 'https://unpkg.com/three@0.188.0/',
  _cfg: null, _lista: [], _ligadas: new Set(), _els: new Map(), _libs: null, _T: null, _loader: null,
  _mp: null, _sec: null, _sel: null, _posicionando: false, _renderer: null, _camera: null,
  _C() { return window.CadastroMapa; },
  esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, d) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d == null ? 2 : d }); },
  _base() { const C = this._C(); return C._API + '/api/maquetes/' + C._ibge; },
  async _req(metodo, caminho, corpo, form) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: form || (corpo ? JSON.stringify(corpo) : undefined) }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  async config(forcar) { if (!this._cfg || forcar) this._cfg = await this._req('GET', '/config'); return this._cfg; },
  async listar() { this._lista = (await this._req('GET', '/maquetes')).itens; return this._lista; },
  _css() {
    if (document.getElementById('maq-css')) return;
    const s = document.createElement('style'); s.id = 'maq-css';
    s.textContent = ['#m3d-maq{border-top:1px solid #d5dbd8;margin-top:6px;padding-top:5px}', '#m3d-maq .lin{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:3px 0}',
      '#m3d-maq label{cursor:pointer}', '#m3d-maq .maq-ed{border:1px solid #d5dbd8;border-radius:6px;padding:5px 7px;margin:5px 0;background:#fbfcfb}',
      '#m3d-maq .maq-ed input[type=number]{width:72px}', '#m3d-maq .maq-ed input[type=range]{width:110px}', '#m3d-maq .maq-ed .k{display:inline-block;min-width:72px}',
      '#maq-janela .maq-card{border:1px solid #d5dbd8;border-radius:6px;padding:7px 9px;margin:7px 0}', '#maq-janela table{border-collapse:collapse;width:100%;font-size:12.5px}',
      '#maq-janela th,#maq-janela td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:middle}', '#maq-janela .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:5px 0}',
      '#maq-janela .err{color:#b23b00}', '#maq-janela .ok{color:#1f6f43}', '#m3d-maq .err{color:#b23b00}'].join('');
    document.head.appendChild(s);
  },

  /* ── bibliotecas e camada do MapLibre ─────────────────────────────────── */
  _carregarLibs() {
    if (this._libs) return this._libs;
    this._libs = (async () => {
      const THREE = await import('three');
      const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/loaders/DRACOLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
      const draco = new DRACOLoader(); draco.setDecoderPath(this.T_URL + 'examples/jsm/libs/draco/gltf/');
      const loader = new GLTFLoader(); loader.setDRACOLoader(draco); loader.setMeshoptDecoder(MeshoptDecoder);
      this._T = THREE; this._loader = loader;
    })().catch(e => { this._libs = null; throw Object.assign(new Error('não foi possível carregar o desenho dos modelos 3D (sem internet?)'), { causa: e }); });
    return this._libs;
  },
  _camada() {
    const self = this;
    return { id: 'maquetes-3d', type: 'custom', renderingMode: '3d',
      onAdd(map, gl) {
        const T = self._T;
        self._camera = new T.Camera();
        self._renderer = new T.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        self._renderer.autoClear = false;
      },
      render(gl, args) {
        const T = self._T; if (!self._renderer) return;
        // modo globo (F056): enquanto o mapa é esfera (abaixo do zoom 12) a matriz é a do globo, não a do plano em que a peça foi posta
        if (args.defaultProjectionData.projectionTransition > 0) return;
        const principal = new T.Matrix4().fromArray(args.defaultProjectionData.mainMatrix);
        for (const e of self._els.values()) {
          if (!e.cena || !e.d.visivel || !self._ligadas.has(e.d.maquete_id)) continue;
          self._camera.projectionMatrix = principal.clone().multiply(self._matriz(e.d));   // cada elemento com a própria matriz (precisão)
          self._renderer.resetState();
          self._renderer.render(e.cena, self._camera);
        }
      },
      onRemove() { if (self._renderer) { try { self._renderer.dispose(); } catch (_) {} } self._renderer = null; } };
  },
  /** posição (Mercator) · escala com y invertido · rumo · inclinação · rotação · glTF (y para cima) → leste-norte-acima */
  _matriz(d) {
    const T = this._T, g = Math.PI / 180;
    const mc = window.maplibregl.MercatorCoordinate.fromLngLat([d.lon, d.lat], d.altura_m);
    const s = mc.meterInMercatorCoordinateUnits() * d.escala;
    return new T.Matrix4().makeTranslation(mc.x, mc.y, mc.z).scale(new T.Vector3(s, -s, s))
      .multiply(new T.Matrix4().makeRotationZ(-d.rumo_graus * g))
      .multiply(new T.Matrix4().makeRotationX(d.inclinacao_graus * g))
      .multiply(new T.Matrix4().makeRotationY(d.rotacao_graus * g))
      .multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
  },
  _repintar() { if (this._mp) this._mp.triggerRepaint(); },
  _ancorar(e) {
    if (!e.ajuste) return;
    const c = e.caixa;
    e.ajuste.position.set(e.d.ancora === 'centro' ? -(c.min.x + c.max.x) / 2 : 0, e.d.ancora === 'centro' ? -c.min.y : 0, e.d.ancora === 'centro' ? -(c.min.z + c.max.z) / 2 : 0);
  },
  async _carregarModelo(e) {
    if (e.cena || e.carregando) return;
    e.carregando = true; e.erro = null;
    try {
      const l = await this._req('GET', '/elemento/' + e.d.id + '/link');
      const gltf = await this._loader.loadAsync(l.url);
      const T = this._T, cena = new T.Scene(), ajuste = new T.Group();
      cena.add(new T.AmbientLight(0xffffff, 1.4));
      const sol = new T.DirectionalLight(0xffffff, 2.2); sol.position.set(0.4, 1, 0.6); cena.add(sol);
      ajuste.add(gltf.scene); cena.add(ajuste);
      e.caixa = new T.Box3().setFromObject(gltf.scene);
      e.cena = cena; e.ajuste = ajuste; this._ancorar(e);
    } catch (err) { e.erro = err.message || 'falha ao ler o modelo'; }
    e.carregando = false;
    this._repintar(); this._pintarSecao();
  },
  _liberar(e) {
    if (!e.cena) return;
    e.cena.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []).forEach(m => { Object.values(m).forEach(v => { if (v && v.isTexture) v.dispose(); }); m.dispose(); });
    });
    e.cena = null;
  },

  /* ── no mapa 3D ───────────────────────────────────────────────────────── */
  /** chamado pelo mapa 3D quando ele carrega; op: { maquete, elemento } para abrir já ligada */
  async ligar(mp, sec, op) {
    this._mp = mp; this._sec = sec; this._sel = null; this._posicionando = false; this._ligadas = new Set(); this._els = new Map();
    this._css();
    try { await this.config(true); await this.listar(); }
    catch (e) { if (sec) sec.innerHTML = e.status === 503 || e.status === 403 ? '' : '<div class="err">Maquetes: ' + this.esc(e.message) + '</div>'; return; }
    if (this._mp !== mp) return;
    this._pintarSecao();
    if (op && op.maquete) { await this.alternar(op.maquete, true); if (op.elemento) this.selecionar(op.elemento); }
  },
  desligar() {
    for (const e of this._els.values()) this._liberar(e);
    this._els = new Map(); this._ligadas = new Set(); this._sel = null; this._posicionando = false; this._mp = null; this._sec = null; this._renderer = null;
  },
  async alternar(id, ligar) {
    const mp = this._mp; if (!mp) return;
    id = Number(id);
    if (!ligar) {
      this._ligadas.delete(id);
      for (const [k, e] of this._els) if (e.d.maquete_id === id) { this._liberar(e); this._els.delete(k); }
      if (this._sel && !this._els.has(this._sel)) { this._sel = null; this._posicionando = false; }
      this._repintar(); this._pintarSecao(); return;
    }
    this._ligadas.add(id); this._pintarSecao('Carregando a maquete…');
    try {
      await this._carregarLibs();
      if (this._mp !== mp) return;
      if (!mp.getLayer('maquetes-3d')) mp.addLayer(this._camada());
      const r = await this._req('GET', '/maquete/' + id + '/elementos');
      if (this._mp !== mp || !this._ligadas.has(id)) return;
      r.itens.forEach(d => this._els.set(d.id, { d }));
      this._pintarSecao();
      await Promise.all(r.itens.filter(d => d.visivel).map(d => this._carregarModelo(this._els.get(d.id))));
    } catch (e) { this._ligadas.delete(id); this._pintarSecao(null, e.message); }
  },
  irPara(id) {
    const m = this._lista.find(x => x.id === Number(id)); if (!m || !m.area || !this._mp) return;
    const [w, s, l, n] = m.area;
    this._mp.easeTo({ center: [(w + l) / 2, (s + n) / 2], zoom: Math.max(this._mp.getZoom(), 17.5), duration: 600 });
  },
  _pintarSecao(aviso, erro) {
    const sec = this._sec; if (!sec || !this._cfg) return;
    const E = x => this.esc(x), g = this._cfg.gravar;
    if (!this._lista.length && !g) { sec.innerHTML = ''; return; }
    const els = [...this._els.values()];
    sec.innerHTML = '<div class="lin"><b>🏙 Maquetes digitais</b><button id="maq-ger" title="Lista das maquetes' + (g ? ', criar, importar elementos e quem vê' : '') + '">' + (g ? 'Gerenciar…' : 'Lista…') + '</button></div>' +
      (this._lista.length ? this._lista.map(m => '<div class="lin"><label><input type="checkbox" data-maq="' + m.id + '"' + (this._ligadas.has(m.id) ? ' checked' : '') + '> ' + E(m.nome) +
        ' <span style="color:#556">(' + m.n_elementos + ')</span></label>' + (m.area ? '<button data-ir="' + m.id + '" title="Ir até a maquete">🎯</button>' : '') + '</div>').join('')
        : '<div style="color:#556">Nenhuma maquete. Crie uma em "Gerenciar…".</div>') +
      (els.some(e => e.erro) ? '<div class="err">Não foi possível desenhar: ' + E(els.filter(e => e.erro).map(e => e.d.nome).join(', ')) + '</div>' : '') +
      (g && els.length ? '<div class="lin"><label for="maq-sel">Posicionar</label><select id="maq-sel"><option value="">— elemento —</option>' +
        els.map(e => '<option value="' + e.d.id + '"' + (this._sel === e.d.id ? ' selected' : '') + '>' + E(e.d.nome) + '</option>').join('') + '</select></div><div id="maq-ed"></div>' : '') +
      (aviso || erro ? '<div class="' + (erro ? 'err' : '') + '" id="maq-aviso">' + E(erro || aviso) + '</div>' : '');
    sec.querySelector('#maq-ger').onclick = () => this.abrirJanela();
    sec.querySelectorAll('[data-maq]').forEach(c => { c.onchange = () => this.alternar(+c.dataset.maq, c.checked); });
    sec.querySelectorAll('[data-ir]').forEach(b => { b.onclick = () => this.irPara(+b.dataset.ir); });
    const s = sec.querySelector('#maq-sel'); if (s) s.onchange = () => this.selecionar(s.value ? +s.value : null);
    if (this._sel) this._editor();
  },
  selecionar(id) { this._sel = id && this._els.has(Number(id)) ? Number(id) : null; this._posicionando = false; this._pintarSecao(); },
  _tamanho(e) {
    if (!e.caixa) return '';
    const s = new this._T.Vector3(); e.caixa.getSize(s);
    return this.num(s.x * e.d.escala, 1) + ' × ' + this.num(s.z * e.d.escala, 1) + ' × ' + this.num(s.y * e.d.escala, 1) + ' m';
  },
  /** formulário de posicionamento do elemento escolhido: vê na hora ao mexer; grava sozinho */
  _editor() {
    const box = this._sec && this._sec.querySelector('#maq-ed'), e = this._els.get(this._sel); if (!box || !e) return;
    const d = e.d, E = x => this.esc(x), L = this._cfg.limites, an = this._cfg.ancoras;
    const par = (k, rot, min, max, passo, v) => '<div class="lin"><span class="k">' + rot + '</span><input type="number" data-k="' + k + '" min="' + min + '" max="' + max + '" step="' + passo + '" value="' + v + '">' +
      (k !== 'altura_m' && k !== 'escala' ? '<input type="range" data-r="' + k + '" min="' + min + '" max="' + max + '" step="' + passo + '" value="' + v + '" aria-label="' + rot + '">' : '') + '</div>';
    box.innerHTML = '<div class="maq-ed"><b>' + E(d.nome) + '</b>' + (e.erro ? ' <span class="err">(' + E(e.erro) + ')</span>' : e.carregando ? ' <span style="color:#556">carregando…</span>' : '') +
      '<div class="lin"><span id="maq-pos">' + d.lat.toFixed(6) + ', ' + d.lon.toFixed(6) + '</span><input type="hidden" data-k="lon" value="' + d.lon + '"><input type="hidden" data-k="lat" value="' + d.lat + '"></div>' +
      '<div class="lin"><button id="maq-clicar" title="O próximo clique no mapa 3D põe o elemento ali">' + (this._posicionando ? '… clique no mapa' : '📍 Clicar no mapa') + '</button><button id="maq-centro" title="Põe o elemento no centro da tela">⌖ Centro da tela</button></div>' +
      par('altura_m', 'Altura (m)', L.altura_m[0], L.altura_m[1], 0.1, d.altura_m) + par('escala', 'Escala', L.escala[0], L.escala[1], 0.01, d.escala) +
      par('rumo_graus', 'Rumo (°)', 0, 359.99, 0.5, d.rumo_graus) + par('inclinacao_graus', 'Inclinação (°)', L.inclinacao_graus[0], L.inclinacao_graus[1], 0.5, d.inclinacao_graus) +
      par('rotacao_graus', 'Rotação (°)', L.rotacao_graus[0], L.rotacao_graus[1], 0.5, d.rotacao_graus) +
      '<div class="lin"><span class="k">Referência</span><select data-k="ancora">' + Object.keys(an).map(k => '<option value="' + k + '"' + (k === d.ancora ? ' selected' : '') + '>' + E(an[k]) + '</option>').join('') + '</select></div>' +
      '<div class="lin"><label><input type="checkbox" data-k="visivel"' + (d.visivel ? ' checked' : '') + '> Aparece na maquete</label></div>' +
      '<div style="color:#556" id="maq-tam">' + (e.caixa ? 'Tamanho com a escala: ' + this._tamanho(e) : '') + '</div>' +
      '<div style="color:#556">Rumo: giro no sentido horário a partir do norte. Inclinação: a frente sobe (+) ou desce (−). Rotação: tomba para a direita (+) ou para a esquerda (−).</div>' +
      '<div class="lin"><span id="maq-est" style="color:#556"></span></div></div>';
    const fm = box.firstElementChild, val = k => fm.querySelector('[data-k="' + k + '"]');
    const ler = () => {
      const o = { lon: +val('lon').value, lat: +val('lat').value, ancora: val('ancora').value, visivel: val('visivel').checked };
      ['altura_m', 'escala', 'rumo_graus', 'inclinacao_graus', 'rotacao_graus'].forEach(k => { o[k] = val(k).value === '' ? NaN : Number(val(k).value); });
      return o;
    };
    const aplicar = () => {                                    // o desenho acompanha o formulário na hora; só número válido muda o desenho
      const o = ler(), lim = { altura_m: L.altura_m, escala: L.escala, rumo_graus: [-1e6, 1e6], inclinacao_graus: L.inclinacao_graus, rotacao_graus: L.rotacao_graus };
      Object.keys(lim).forEach(k => { if (Number.isFinite(o[k]) && o[k] >= lim[k][0] && o[k] <= lim[k][1]) d[k] = k === 'rumo_graus' ? ((o[k] % 360) + 360) % 360 : o[k]; });
      const mudouVis = d.visivel !== o.visivel; d.lon = o.lon; d.lat = o.lat; d.ancora = o.ancora; d.visivel = o.visivel;
      this._ancorar(e); if (mudouVis && d.visivel) this._carregarModelo(e);
      const t = fm.querySelector('#maq-tam'); if (t && e.caixa) t.textContent = 'Tamanho com a escala: ' + this._tamanho(e);
      const p = fm.querySelector('#maq-pos'); if (p) p.textContent = d.lat.toFixed(6) + ', ' + d.lon.toFixed(6);
      this._repintar();
    };
    fm.addEventListener('input', ev => {
      const t = ev.target;
      if (t.dataset.r) fm.querySelector('[data-k="' + t.dataset.r + '"]').value = t.value;
      else if (t.dataset.k && fm.querySelector('[data-r="' + t.dataset.k + '"]')) fm.querySelector('[data-r="' + t.dataset.k + '"]').value = t.value;
      aplicar();
    });
    fm.addEventListener('change', () => aplicar());            // vem antes do salvamento automático, que lê os mesmos campos
    this._sa = SalvamentoAutomatico.formulario({ raiz: fm, estado: fm.querySelector('#maq-est'), ler: () => ({ dados: ler() }),
      salvar: dd => this._req('PUT', '/elemento/' + d.id, dd), aoSalvo: r => { if (r && r.elemento) Object.assign(d, r.elemento); } });
    const moverPara = (lon, lat) => { val('lon').value = lon; val('lat').value = lat; val('lat').dispatchEvent(new Event('change', { bubbles: true })); };
    fm.querySelector('#maq-clicar').onclick = () => { this._posicionando = !this._posicionando; fm.querySelector('#maq-clicar').textContent = this._posicionando ? '… clique no mapa' : '📍 Clicar no mapa'; };
    fm.querySelector('#maq-centro').onclick = () => { const c = this._mp.getCenter(); moverPara(+c.lng.toFixed(8), +c.lat.toFixed(8)); };
    this._moverPara = moverPara;
  },
  /** clique no mapa 3D: no modo "clicar no mapa", posiciona o elemento escolhido (devolve true para o mapa 3D não abrir a ficha) */
  cliqueNoMapa(ev) {
    if (!this._posicionando || !this._sel || !this._moverPara) return false;
    this._posicionando = false;
    this._moverPara(+ev.lngLat.lng.toFixed(8), +ev.lngLat.lat.toFixed(8));
    const b = this._sec && this._sec.querySelector('#maq-clicar'); if (b) b.textContent = '📍 Clicar no mapa';
    return true;
  },

  /* ── janela de gestão ─────────────────────────────────────────────────── */
  async abrirJanela(foco) {
    this._css();
    let d = document.getElementById('maq-janela'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'maq-janela'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>🏙 Maquetes digitais</b><span style="flex:1"></span><button class="cdt-b" id="maq-fechar">Fechar</button></div>' +
      '<div class="cdt-folha" id="maq-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#maq-fechar').onclick = () => d.remove();
    const C = this._C();
    if (!C || !C._ibge) { d.querySelector('#maq-folha').innerHTML = '<div class="cdt-aviso">Abra um município com cadastro.</div>'; return; }
    try { await this.config(true); await this.listar(); }
    catch (e) { d.querySelector('#maq-folha').innerHTML = '<div class="cdt-aviso">' + this.esc(e.status === 503 ? 'As maquetes digitais ainda não foram habilitadas neste ambiente.' : e.message) + '</div>'; return; }
    this._pintarJanela(foco);
  },
  _rotAcesso(m) {
    if (m.acesso === 'todos') return 'todos os usuários do município';
    const nomes = (m.perfis || []).map(id => (this._cfg.perfis || []).find(p => p.id === id)).filter(Boolean).map(p => p.nome);
    return 'só ' + (nomes.length ? 'os perfis ' + nomes.join(', ') : m.perfis ? 'o administrador e quem grava maquetes (nenhum perfil escolhido)' : 'perfis escolhidos');
  },
  _formAcesso(m) {
    const E = x => this.esc(x), ps = this._cfg.perfis || [], esc = new Set((m && m.perfis) || []), ac = (m && m.acesso) || 'todos';
    return '<div class="lin"><b>Quem vê</b>' + Object.keys(this._cfg.acessos).map(k => '<label><input type="radio" name="maq-ac' + (m ? m.id : 'n') + '" data-ac value="' + k + '"' + (k === ac ? ' checked' : '') + '> ' + E(this._cfg.acessos[k]) + '</label>').join('') + '</div>' +
      '<div class="lin" data-perfis' + (ac === 'perfis' ? '' : ' hidden') + '>' + (ps.length ? ps.map(p => '<label><input type="checkbox" data-perfil="' + p.id + '"' + (esc.has(p.id) ? ' checked' : '') + '> ' + E(p.nome) + '</label>').join('')
        : '<span class="cdt-cinza">O município não tem perfis: só o administrador e quem grava maquetes verão.</span>') + '</div>';
  },
  _lerAcesso(raiz) {
    const ac = (raiz.querySelector('[data-ac]:checked') || {}).value || 'todos';
    return { acesso: ac, perfis: ac === 'perfis' ? [...raiz.querySelectorAll('[data-perfil]:checked')].map(c => +c.dataset.perfil) : [] };
  },
  _pintarJanela(foco) {
    const folha = document.querySelector('#maq-janela #maq-folha'); if (!folha) return;
    const E = x => this.esc(x), g = this._cfg.gravar;
    folha.innerHTML = '<style>' + this._C()._cssDoc() + '</style><div class="doc">' +
      '<div class="cdt-nota">Elementos 3D em GLB (glTF 2.0 binário, até ' + Math.round(this._cfg.tamanho_max / 1048576) + ' MB cada, com tudo embutido) posicionados no mapa: altura, escala, rumo, inclinação e rotação são ajustados no mapa 3D. ' +
      'Quem vê cada maquete: todos os usuários do município ou só os perfis escolhidos (o administrador e quem grava maquetes veem todas).</div>' +
      (this._lista.length ? this._lista.map(m => '<div class="maq-card" data-card="' + m.id + '">' + this._cabCard(m) +
        '<div class="lin"><button class="cdt-b" data-ver="' + m.id + '"' + (m.area ? '' : ' disabled title="sem elementos"') + '>🧊 Ver em 3D</button>' + (g ? '<button class="cdt-b" data-edit="' + m.id + '">Editar e elementos</button><button class="cdt-b" data-exc="' + m.id + '">Excluir</button>' : '') + '</div>' +
        '<div data-area="' + m.id + '"></div></div>').join('') : '<div class="cdt-nota">Nenhuma maquete' + (g ? '.' : ' que o seu perfil possa ver.') + '</div>') +
      (g ? '<details class="maq-card" id="maq-nova"><summary><b>Nova maquete</b></summary><div class="lin"><label>Nome <input type="text" id="maq-nome" maxlength="120" style="width:260px"></label></div>' +
        '<div class="lin"><label>Descrição <input type="text" id="maq-desc" maxlength="1000" style="width:420px"></label></div>' + this._formAcesso(null) +
        '<div class="lin"><button class="cdt-b cdt-pri" id="maq-criar">Criar</button><span id="maq-cmsg"></span></div></details>' : '') + '</div>';
    const ligarAcesso = raiz => raiz.querySelectorAll('[data-ac]').forEach(r => r.addEventListener('change', () => { const p = raiz.querySelector('[data-perfis]'); if (p) p.hidden = this._lerAcesso(raiz).acesso !== 'perfis'; }));
    folha.querySelectorAll('[data-ver]').forEach(b => { b.onclick = () => this.verEm3D(+b.dataset.ver); });
    if (!g) return;
    folha.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => this._editarMaquete(+b.dataset.edit); });
    folha.querySelectorAll('[data-exc]').forEach(b => { b.onclick = () => this._excluirMaquete(+b.dataset.exc); });
    const nova = folha.querySelector('#maq-nova'); ligarAcesso(nova);
    folha.querySelector('#maq-criar').onclick = async () => {
      const msg = folha.querySelector('#maq-cmsg');
      try {
        const r = await this._req('POST', '/maquetes', Object.assign({ nome: folha.querySelector('#maq-nome').value, descricao: folha.querySelector('#maq-desc').value }, this._lerAcesso(nova)));
        await this.listar(); this._pintarJanela(); this._editarMaquete(r.maquete.id); if (this._sec) this._pintarSecao();
      } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
    };
    if (foco) this._editarMaquete(foco);
  },
  _cabCard(m) {
    const E = x => this.esc(x);
    return '<div data-cab><div class="lin"><b>' + E(m.nome) + '</b><span class="cdt-cinza">' + m.n_elementos + ' elemento(s) · vê: ' + E(this._rotAcesso(m)) + '</span></div>' +
      (m.descricao ? '<div class="cdt-cinza">' + E(m.descricao) + '</div>' : '') + '</div>';
  },
  _tam(b) { return b < 1048576 ? this.num(b / 1024, 0) + ' KB' : this.num(b / 1048576, 1) + ' MB'; },
  verEm3D(id, elemento) {
    const m = this._lista.find(x => x.id === Number(id)); if (!m || !m.area) return;
    const j = document.getElementById('maq-janela'); if (j) j.remove();
    const [w, s, l, n] = m.area, lon = (w + l) / 2, lat = (s + n) / 2;
    if (window.Mapa3D && Mapa3D.aberto() && this._mp) {
      this._mp.easeTo({ center: [lon, lat], zoom: Math.max(this._mp.getZoom(), 17.5), duration: 500 });
      (this._ligadas.has(m.id) ? Promise.resolve() : this.alternar(m.id, true)).then(() => { if (elemento) this.selecionar(elemento); });
    } else if (window.Mapa3D) Mapa3D.abrir({ lat, lon, maquete: m.id, elemento });
  },
  async _editarMaquete(id) {
    const area = document.querySelector('#maq-janela [data-area="' + id + '"]'); if (!area) return;
    const m = this._lista.find(x => x.id === id), E = x => this.esc(x);
    let els;
    try { els = (await this._req('GET', '/maquete/' + id + '/elementos')).itens; } catch (e) { area.innerHTML = '<div class="err">' + E(e.message) + '</div>'; return; }
    area.innerHTML = '<div class="maq-card" data-fm="' + id + '"><div class="lin"><label>Nome <input type="text" data-k="nome" maxlength="120" value="' + E(m.nome) + '" style="width:240px"></label>' +
      '<label>Descrição <input type="text" data-k="descricao" maxlength="1000" value="' + E(m.descricao || '') + '" style="width:320px"></label></div>' + this._formAcesso(m) +
      '<div class="lin"><span data-est class="cdt-cinza"></span></div></div>' +
      '<div class="lin"><b>Elementos (' + els.length + ')</b><label class="cdt-b" style="cursor:pointer">⬆ Importar GLB<input type="file" data-imp accept=".glb,model/gltf-binary" multiple hidden></label><span data-imsg></span></div>' +
      (els.length ? '<table><thead><tr><th>Nome</th><th>Arquivo</th><th>Posição</th><th></th></tr></thead><tbody>' + els.map(e => '<tr data-el="' + e.id + '"><td><input type="text" data-nome maxlength="120" value="' + E(e.nome) + '" style="width:180px"> <span data-nest class="cdt-cinza"></span></td>' +
        '<td>' + this._tam(e.tamanho) + ' · ' + this.num(e.info.triangulos || 0, 0) + ' triângulos' + (e.info.compressao && e.info.compressao.length ? ' · comprimido' : '') + (e.visivel ? '' : ' · <b>oculto</b>') + '</td>' +
        '<td>' + e.lat.toFixed(6) + ', ' + e.lon.toFixed(6) + ' · altura ' + this.num(e.altura_m, 2) + ' m · rumo ' + this.num(e.rumo_graus, 1) + '°</td>' +
        '<td style="white-space:nowrap"><button class="cdt-b" data-pos="' + e.id + '">Posicionar no 3D</button><button class="cdt-b" data-baixar="' + e.id + '">Baixar</button><button class="cdt-b" data-eexc="' + e.id + '">Excluir</button></td></tr>' +
        '<tr data-exf="' + e.id + '" hidden><td colspan="4"></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum elemento: importe arquivos GLB. Eles entram no centro do mapa e são posicionados no 3D.</div>');
    const fm = area.querySelector('[data-fm]');
    fm.querySelectorAll('[data-ac]').forEach(r => r.addEventListener('change', () => { const p = fm.querySelector('[data-perfis]'); if (p) p.hidden = this._lerAcesso(fm).acesso !== 'perfis'; }));
    SalvamentoAutomatico.formulario({ raiz: fm, estado: fm.querySelector('[data-est]'),
      ler: () => ({ dados: Object.assign({ nome: fm.querySelector('[data-k="nome"]').value, descricao: fm.querySelector('[data-k="descricao"]').value }, this._lerAcesso(fm)) }),
      salvar: dd => this._req('PUT', '/maquete/' + id, dd), aoSalvo: r => {
        if (!r || !r.maquete) return;
        Object.assign(m, r.maquete);
        const cab = document.querySelector('#maq-janela [data-card="' + id + '"] [data-cab]'); if (cab) cab.outerHTML = this._cabCard(m);   // nome e quem vê no alto do cartão
        if (this._sec) this._pintarSecao();
      } });
    area.querySelectorAll('tr[data-el]').forEach(tr => {
      const eid = +tr.dataset.el;
      SalvamentoAutomatico.formulario({ raiz: tr, estado: tr.querySelector('[data-nest]'), ler: () => ({ dados: { nome: tr.querySelector('[data-nome]').value } }),
        salvar: dd => this._req('PUT', '/elemento/' + eid, dd), aoSalvo: r => { const e = this._els.get(eid); if (e && r && r.elemento) e.d.nome = r.elemento.nome; } });
    });
    area.querySelectorAll('[data-pos]').forEach(b => { b.onclick = () => { this.listar().then(() => this.verEm3D(id, +b.dataset.pos)); }; });
    area.querySelectorAll('[data-baixar]').forEach(b => { b.onclick = async () => {
      try { const l = await this._req('GET', '/elemento/' + b.dataset.baixar + '/link?baixar=1'); const a = document.createElement('a'); a.href = l.url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      catch (e) { const s = area.querySelector('[data-imsg]'); s.className = 'err'; s.textContent = e.message; } }; });
    area.querySelectorAll('[data-eexc]').forEach(b => { b.onclick = () => {
      const eid = +b.dataset.eexc, lin = area.querySelector('[data-exf="' + eid + '"]'), td = lin.firstElementChild;
      lin.hidden = false;
      td.innerHTML = '<div class="lin cdt-aviso">Excluir o elemento (o arquivo é apagado). <label>Motivo <input type="text" data-xmot maxlength="500" style="width:240px"></label><button class="cdt-b cdt-pri" data-xok>Excluir</button><button class="cdt-b" data-xno>Cancelar</button><span data-xmsg class="err"></span></div>';
      td.querySelector('[data-xno]').onclick = () => { lin.hidden = true; td.innerHTML = ''; };
      td.querySelector('[data-xok]').onclick = async () => {
        try { await this._req('DELETE', '/elemento/' + eid, { motivo: td.querySelector('[data-xmot]').value }); this._tirarElemento(eid); await this.listar(); this._pintarJanela(); this._editarMaquete(id); }
        catch (e) { td.querySelector('[data-xmsg]').textContent = e.message; }
      };
    }; });
    area.querySelector('[data-imp]').onchange = async ev => {
      const fs = [...ev.target.files], msg = area.querySelector('[data-imsg]'), erros = [];
      const c = window.Mapa3D && Mapa3D.aberto() && this._mp ? this._mp.getCenter() : this._C()._map.getCenter();
      let ok = 0;
      for (let k = 0; k < fs.length; k++) {
        msg.className = ''; msg.textContent = 'Enviando ' + (k + 1) + ' de ' + fs.length + ': ' + fs[k].name + '…';
        const f = new FormData(); f.append('lon', String(c.lng)); f.append('lat', String(c.lat)); f.append('arquivo', fs[k], fs[k].name);
        try { await this._req('POST', '/maquete/' + id + '/elementos', null, f); ok++; } catch (e) { erros.push(fs[k].name + ': ' + e.message); }
      }
      await this.listar(); this._pintarJanela(); await this._editarMaquete(id);
      if (this._ligadas.has(id)) { await this.alternar(id, false); await this.alternar(id, true); }
      const m2 = document.querySelector('#maq-janela [data-area="' + id + '"] [data-imsg]');
      if (m2) { m2.className = erros.length ? 'err' : 'ok'; m2.textContent = ok + ' importado(s)' + (ok ? ' no centro do mapa: use "Posicionar no 3D"' : '') + '.' + (erros.length ? ' Recusado(s): ' + erros.join('; ') : ''); }
      if (this._sec) this._pintarSecao();
    };
  },
  _tirarElemento(eid) { const e = this._els.get(eid); if (e) { this._liberar(e); this._els.delete(eid); if (this._sel === eid) this._sel = null; this._repintar(); if (this._sec) this._pintarSecao(); } },
  _excluirMaquete(id) {
    const area = document.querySelector('#maq-janela [data-area="' + id + '"]'); if (!area) return;
    area.innerHTML = '<div class="lin cdt-aviso">Excluir a maquete e todos os elementos dela (os arquivos são apagados). <label>Motivo <input type="text" data-mmot maxlength="500" style="width:260px"></label>' +
      '<button class="cdt-b cdt-pri" data-mok>Excluir</button><button class="cdt-b" data-mno>Cancelar</button><span data-mmsg class="err"></span></div>';
    area.querySelector('[data-mno]').onclick = () => { area.innerHTML = ''; };
    area.querySelector('[data-mok]').onclick = async () => {
      try {
        await this._req('DELETE', '/maquete/' + id, { motivo: area.querySelector('[data-mmot]').value });
        if (this._ligadas.has(id)) await this.alternar(id, false);
        await this.listar(); this._pintarJanela(); if (this._sec) this._pintarSecao();
      } catch (e) { area.querySelector('[data-mmsg]').textContent = e.message; }
    };
  },
};

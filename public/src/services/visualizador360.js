/**
 * SGA — Visualizador de imagens 360° (F079: Luiziana nº 186, 188 e 193; Treze de Maio nº 172; Planalto nº 20; baixar: F081,
 * Luiziana nº 189 e 192). Usado no painel (imagens360.js) e na consulta pública (consulta.html); não depende do resto do painel.
 *
 * • Mostra o panorama equiretangular com o Pannellum 2.5.7 (licença MIT, carregado do unpkg só quando o visualizador abre).
 * • Arrastar gira a vista; roda do mouse, gesto de pinça e os botões aproximam e afastam; as setas giram e inclinam.
 * • Mostra o ângulo da vista: o azimute (a partir do norte) quando a direção da foto é conhecida, senão o ângulo na imagem;
 *   a inclinação e o campo de visão. "Vista inicial" volta ao ponto de partida; "Tela cheia" ocupa a tela inteira.
 * • Imagem mais larga do que a placa de vídeo do aparelho aceita (2 × MAX_TEXTURE_SIZE, limite do Pannellum) é reduzida no
 *   próprio navegador só para mostrar; "Baixar" entrega o arquivo original.
 * • Janela flutuante: arrastar pela barra do título, minimizar e maximizar; ou acoplada ao lado do mapa, que encolhe (F080: Luiziana nº 191).
 * • No computador, a ficha da feição e a imagem ficam abertas juntas; no celular, a imagem ocupa a parte de baixo da tela e aparece uma de cada vez (nº 197).
 */
window.Visualizador360 = {
  BASE: 'https://unpkg.com/pannellum@2.5.7/build/',
  HFOV: 100, MIN_HFOV: 30, MAX_HFOV: 120,
  _v: null, _o: null, _timer: null, _blob: null, _maxTex: undefined, _lib: null,
  esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, d) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d || 0 }); },

  _carregarLib() {
    if (this._lib) return this._lib;
    // espera também a folha de estilo: sem ela o visualizador nasce com outra medida e os marcadores saem do lugar
    this._lib = new Promise((ok, falhou) => {
      let faltam = 2; const pronto = () => { if (!--faltam) ok(); }, erro = () => { this._lib = null; css.remove(); s.remove(); falhou(new Error('não foi possível carregar o visualizador 360° (sem internet?)')); };
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = this.BASE + 'pannellum.css';
      const s = document.createElement('script'); s.src = this.BASE + 'pannellum.js';
      css.onload = s.onload = pronto; css.onerror = s.onerror = erro;
      document.head.append(css, s);
    });
    return this._lib;
  },
  /** maior textura WebGL do aparelho (0 = sem WebGL) */
  maxTextura() {
    if (this._maxTex !== undefined) return this._maxTex;
    let v = 0;
    try { const c = document.createElement('canvas'), gl = c.getContext('webgl') || c.getContext('experimental-webgl'); if (gl) v = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0; } catch (_) { v = 0; }
    return (this._maxTex = v);
  },
  cardeal(az) { return ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(((az % 360) + 360) % 360 / 45) % 8]; },

  _css() {
    if (document.getElementById('v360-css')) return;
    const s = document.createElement('style'); s.id = 'v360-css';
    s.textContent = [
      '#v360{position:fixed;right:16px;bottom:16px;width:min(720px,calc(100vw - 32px));height:min(520px,calc(100vh - 90px));z-index:6000;background:#14211b;color:#fff;border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden;font:13px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
      '#v360.v360-max{left:8px!important;top:8px!important;right:8px;bottom:8px;width:auto;height:auto}',
      '#v360.v360-lado{left:auto!important;top:var(--v360-topo,0)!important;right:0!important;bottom:0!important;width:44vw;height:auto;border-radius:0}', '#v360.v360-lado .v360-barra{cursor:default}', 'body.v360-acoplado #p-mapa .map-wrap{margin-right:44vw!important}',
      '@media (max-width:720px){body.v360-aberto #cad-ficha,body.v360-aberto #cmu-painel{display:none!important}#v360-lado{display:none}}',
      '#v360.v360-min{height:auto}', '#v360.v360-min .v360-corpo,#v360.v360-min .v360-ctl,#v360.v360-min .v360-pe{display:none}',
      '#v360:fullscreen{width:100vw;height:100vh;border-radius:0}',
      '#v360 .v360-barra{display:flex;align-items:center;gap:6px;padding:6px 8px;background:#1d3b2f;cursor:move;user-select:none;touch-action:none}',
      '#v360 .v360-barra b{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#v360 button{font:inherit;font-size:12.5px;padding:3px 8px;border-radius:5px;border:1px solid #4b6b5c;background:#24463a;color:#fff;cursor:pointer;min-width:30px}',
      '#v360 button:hover{background:#2f5a4a}', '#v360 button:disabled{opacity:.45;cursor:default}',
      '#v360 .v360-corpo{position:relative;flex:1;min-height:120px;background:#000}', '#v360-pano{position:absolute;inset:0}',
      '#v360-msg{position:absolute;left:0;right:0;top:40%;text-align:center;padding:10px;color:#fff;text-shadow:0 1px 3px #000;pointer-events:none}',
      '#v360 .v360-ctl{display:flex;flex-wrap:wrap;gap:4px;padding:6px 8px;background:#1a2c24}', '#v360 .v360-ctl .esp{flex:1}',
      '#v360 .v360-pe{padding:4px 8px 6px;background:#1a2c24;font-size:12px;color:#d6e4dc}', '#v360-info{font-variant-numeric:tabular-nums;color:#fff}',
      '.v360-viz{width:0;height:0;cursor:pointer}.v360-viz button{box-sizing:border-box;position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;padding:0!important;min-width:0!important;border-radius:50%!important;background:rgba(255,255,255,.88)!important;color:#1d3b2f!important;border:2px solid #2fbf8f!important;box-shadow:0 1px 6px rgba(0,0,0,.6);line-height:1}',
      '.v360-viz button:hover,.v360-viz button:focus{background:#2fbf8f!important}.v360-viz span{position:absolute;top:100%;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:11px;color:#fff;text-shadow:0 1px 3px #000,0 0 2px #000}',
      '#v360-prox{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-top:3px}#v360-prox:empty{display:none}#v360-prox button{padding:1px 7px;font-size:11.5px}#v360-prox select{font:inherit;background:#24463a;color:#fff;border:1px solid #4b6b5c;border-radius:5px;max-width:220px}',
      '@media (max-width:720px){#v360{left:0!important;top:auto!important;right:0;bottom:0;width:100vw;height:62vh;border-radius:10px 10px 0 0}#v360 .v360-barra{cursor:default}}',
    ].join('');
    document.head.appendChild(s);
  },
  _janela() {
    let d = document.getElementById('v360');
    if (d) return d;
    this._css();
    d = document.createElement('div'); d.id = 'v360'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Visualizador de imagens 360°');
    d.innerHTML = '<div class="v360-barra" id="v360-barra"><span aria-hidden="true">🌐</span><b id="v360-tit">Imagem 360°</b>' +
      '<button id="v360-lado" title="Acoplar ao lado do mapa" aria-pressed="false">◨</button><button id="v360-min" title="Minimizar">–</button><button id="v360-max" title="Maximizar">▢</button><button id="v360-x" title="Fechar">×</button></div>' +
      '<div class="v360-corpo"><div id="v360-pano"></div><div id="v360-msg"></div></div>' +
      '<div class="v360-ctl"><button id="v360-esq" title="Girar para a esquerda">◀</button><button id="v360-dir" title="Girar para a direita">▶</button>' +
      '<button id="v360-cima" title="Olhar para cima">▲</button><button id="v360-baixo" title="Olhar para baixo">▼</button>' +
      '<button id="v360-mais" title="Aproximar">＋</button><button id="v360-menos" title="Afastar">－</button><span class="esp"></span>' +
      '<button id="v360-reset" title="Voltar à vista inicial">⟲ Vista inicial</button><button id="v360-tela" title="Tela cheia">⛶ Tela cheia</button>' +
      '<button id="v360-baixar" title="Baixar o arquivo original da imagem 360°">⬇ Baixar</button></div>' +
      '<div class="v360-pe"><div id="v360-info" aria-live="off">—</div><div id="v360-dados"></div><div id="v360-prox"></div></div>';
    document.body.appendChild(d);
    const $ = id => d.querySelector('#' + id);
    $('v360-x').onclick = () => this.fechar();
    $('v360-min').onclick = () => { if (this._acoplada()) this.acoplar(false); d.classList.toggle('v360-min'); d.classList.remove('v360-max'); this._redimensionar(); };
    $('v360-max').onclick = () => { if (this._acoplada()) this.acoplar(false); d.classList.toggle('v360-max'); d.classList.remove('v360-min'); this._redimensionar(); };
    $('v360-lado').hidden = !document.querySelector('#p-mapa .map-wrap'); $('v360-lado').onclick = () => { const v = !this._acoplada(); this.acoplar(v); try { localStorage.setItem('sga_v360_lado', v ? '1' : ''); } catch (_) {} };
    $('v360-esq').onclick = () => this.girar(-15, 0); $('v360-dir').onclick = () => this.girar(15, 0);
    $('v360-cima').onclick = () => this.girar(0, 10); $('v360-baixo').onclick = () => this.girar(0, -10);
    $('v360-mais').onclick = () => this.zoom(-10); $('v360-menos').onclick = () => this.zoom(10);
    $('v360-reset').onclick = () => this.vistaInicial();
    $('v360-tela').onclick = () => this.telaCheia();
    $('v360-baixar').onclick = () => this.baixar();
    document.addEventListener('fullscreenchange', () => this._redimensionar());
    this._arrastar(d, $('v360-barra')); document.body.classList.add('v360-aberto');
    let lado = ''; try { lado = localStorage.getItem('sga_v360_lado'); } catch (_) {} if (lado === '1') this.acoplar(true); else this._afastar();
    return d;
  },
  _acoplada() { return document.body.classList.contains('v360-acoplado'); },
  /** acopla a janela ao lado do mapa, que encolhe, ou a solta; só com o mapa do painel na tela e em tela larga */
  acoplar(on) {
    const d = document.getElementById('v360'), w = document.querySelector('#p-mapa .map-wrap'); if (!d || !w || (on && (window.innerWidth <= 720 || !w.offsetHeight))) return;
    if (on) { d.classList.remove('v360-min', 'v360-max'); d.style.setProperty('--v360-topo', Math.max(0, w.getBoundingClientRect().top) + 'px'); }
    d.classList.toggle('v360-lado', on); document.body.classList.toggle('v360-acoplado', on); const b = d.querySelector('#v360-lado'); b.setAttribute('aria-pressed', String(!!on)); b.title = on ? 'Soltar a janela' : 'Acoplar ao lado do mapa';
    this._redimensionar(); if (!on) this._afastar();
  },
  /** a janela flutuante sai de cima da ficha aberta, se a pessoa ainda não a mudou de lugar */
  _afastar() {
    const d = document.getElementById('v360'), f = document.getElementById('cad-ficha') || document.getElementById('cmu-painel'); if (!d || this._acoplada() || d.style.left || window.innerWidth <= 720) return;
    d.style.right = f ? Math.max(16, Math.min(window.innerWidth - f.getBoundingClientRect().left + 12, window.innerWidth - d.offsetWidth - 8)) + 'px' : '';
  },
  /** uma ficha acabou de abrir: no computador as duas ficam à vista; no celular, a imagem dá lugar a ela */
  fichaAberta() { if (!this.aberto()) return; if (window.innerWidth <= 720) this.fechar(); else this._afastar(); },
  /** arrastar a janela pela barra do título, sem sair da tela */
  _arrastar(d, barra) {
    let ini = null;
    barra.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || d.classList.contains('v360-max') || this._acoplada() || window.innerWidth <= 720 || document.fullscreenElement) return;
      const r = d.getBoundingClientRect(); ini = { x: e.clientX, y: e.clientY, l: r.left, t: r.top };
      barra.setPointerCapture(e.pointerId);
    });
    barra.addEventListener('pointermove', e => {
      if (!ini) return;
      const w = d.offsetWidth, h = d.offsetHeight;
      const l = Math.min(Math.max(0, ini.l + e.clientX - ini.x), window.innerWidth - Math.min(w, 120));
      const t = Math.min(Math.max(0, ini.t + e.clientY - ini.y), window.innerHeight - 40);
      Object.assign(d.style, { left: l + 'px', top: t + 'px', right: 'auto', bottom: 'auto' });
    });
    const fim = () => { ini = null; };
    barra.addEventListener('pointerup', fim); barra.addEventListener('pointercancel', fim);
  },
  _redimensionar() { if (this._v) setTimeout(() => { try { this._v.resize(); } catch (_) {} }, 60); },
  _msg(t) { const m = document.getElementById('v360-msg'); if (m) m.textContent = t || ''; },

  /**
   * abre a imagem: o = { imagem: { id, nome, largura, altura, direcao_graus, capturada_em, recorte, camada, altitude_m, posicao_origem, direcao_origem },
   *                      link(baixar) → Promise<{ url, nome }>, yaw (ângulo inicial na imagem), alvo (frase sobre o ponto procurado),
   *                      vizinhas() → Promise<{ vizinhas, versoes }> e ir(imagem, { yaw }), para andar entre as fotos (F083) e trocar de versão (F084) }
   */
  async abrir(o) {
    this._destruir();
    this._o = o;
    const d = this._janela(), img = o.imagem || {}, E = x => this.esc(x);
    d.style.display = ''; d.classList.remove('v360-min');
    d.querySelector('#v360-tit').textContent = img.nome || 'Imagem 360°';
    const dados = [];
    if (img.camada) dados.push(E(img.camada.nome) + ' (' + (img.camada.tipo === 'aerea' ? 'aérea' : 'terrestre') + ')');
    if (img.capturada_em) dados.push('foto de ' + E(img.capturada_em.slice(0, 10).split('-').reverse().join('/')) + ' ' + E(img.capturada_em.slice(11, 16)));
    if (img.altitude_m != null) dados.push('altitude do GPS ' + this.num(img.altitude_m, 1) + ' m');
    dados.push(img.direcao_graus == null ? 'direção da foto não informada' : 'centro da imagem a ' + this.num(img.direcao_graus, 1) + '° do norte');
    if (img.inclinacao_graus != null || img.rotacao_graus != null) dados.push('câmera com ' + this.num(img.inclinacao_graus || 0, 1) + '° de inclinação e ' + this.num(img.rotacao_graus || 0, 1) + '° de rotação');
    if (o.alvo) dados.push(E(o.alvo));
    d.querySelector('#v360-dados').innerHTML = dados.join(' · ');
    d.querySelector('#v360-info').textContent = '—'; d.querySelector('#v360-prox').innerHTML = '';
    ['v360-reset', 'v360-tela', 'v360-esq', 'v360-dir', 'v360-cima', 'v360-baixo', 'v360-mais', 'v360-menos'].forEach(id => { d.querySelector('#' + id).disabled = true; });
    d.querySelector('#v360-baixar').disabled = !o.link;
    this._msg('Carregando a imagem 360°…');
    const max = this.maxTextura();
    if (!max) { this._msg('Este navegador não mostra imagens 360° (sem WebGL). Use “Baixar” para abrir a imagem no computador.'); return; }
    let url;
    try { await this._carregarLib(); url = (await o.link(false)).url; }
    catch (e) { this._msg('Não foi possível abrir a imagem: ' + e.message); return; }
    if (this._o !== o) return;
    let reduzida = '';
    if (img.largura && img.largura > 2 * max) {                         // passa do que a placa de vídeo aceita: reduz só para mostrar
      try {
        const largura = 2 * max, altura = Math.round(largura * img.altura / img.largura);
        const blob = await (await fetch(url)).blob();
        const bmp = await createImageBitmap(blob, { resizeWidth: largura, resizeHeight: altura, resizeQuality: 'high' });
        const c = document.createElement('canvas'); c.width = largura; c.height = altura; c.getContext('2d').drawImage(bmp, 0, 0);
        const menor = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92));
        if (this._o !== o) return;
        this._blob = URL.createObjectURL(menor); url = this._blob;
        reduzida = ' · reduzida para ' + largura + ' px neste aparelho (o arquivo tem ' + img.largura + ' px)';
      } catch (e) { this._msg('A imagem tem ' + img.largura + ' px de largura; este aparelho mostra até ' + 2 * max + ' px. Use “Baixar” para abrir no computador.'); return; }
    }
    const cfg = {
      type: 'equirectangular', panorama: url, autoLoad: true, crossOrigin: 'anonymous', showControls: false, compass: img.direcao_graus != null,
      yaw: Number.isFinite(o.yaw) ? o.yaw : 0, pitch: 0, hfov: this.HFOV, minHfov: this.MIN_HFOV, maxHfov: this.MAX_HFOV, keyboardZoom: true, mouseZoom: true,
      strings: { loadingLabel: 'Carregando…', loadButtonLabel: 'Clique para<br>carregar', bylineLabel: '', noPanoramaError: 'Nenhuma imagem informada.',
        fileAccessError: 'Não foi possível ler o arquivo %s.', malformedURLError: 'Endereço da imagem inválido.', genericWebGLError: 'Este navegador não mostra imagens 360° (WebGL).',
        textureSizeError: 'A imagem é grande demais para este aparelho (%s px; o máximo é %s px).', unknownError: 'Erro desconhecido ao mostrar a imagem.', iOS8WebGLError: 'Este aparelho não mostra a imagem.' },
    };
    if (img.direcao_graus != null) cfg.northOffset = img.direcao_graus;
    if (img.inclinacao_graus != null) cfg.horizonPitch = img.inclinacao_graus; if (img.rotacao_graus != null) cfg.horizonRoll = img.rotacao_graus;
    if (img.recorte) Object.assign(cfg, { haov: img.recorte.haov, vaov: img.recorte.vaov, vOffset: img.recorte.voffset });
    this._inicial = { yaw: cfg.yaw, pitch: 0, hfov: this.HFOV };
    this._reduzida = reduzida;
    try { this._v = window.pannellum.viewer(d.querySelector('#v360-pano'), cfg); }
    catch (e) { this._msg('Não foi possível mostrar a imagem: ' + e.message); return; }
    const v = this._v;
    v.on('load', () => {
      if (this._v !== v) return;
      this._msg('');
      ['v360-reset', 'v360-tela', 'v360-esq', 'v360-dir', 'v360-cima', 'v360-baixo', 'v360-mais', 'v360-menos'].forEach(id => { d.querySelector('#' + id).disabled = false; });
      this._info();
      this._proximas(o, v);
      clearInterval(this._timer); this._timer = setInterval(() => this._info(), 200);
    });
    v.on('error', m => { if (this._v === v) this._msg(String(m || 'erro ao mostrar a imagem').replace(/<[^>]+>/g, ' ')); });
  },
  /** diâmetro do marcador da vizinha (Luiziana nº 200): 60 px até 5 m, diminuindo com a raiz da distância, até 22 px */
  tamanhoMarcador(m) { return Math.round(Math.max(22, Math.min(60, 60 * Math.sqrt(5 / Math.max(m, 5))))); },
  /** marcadores das fotos vizinhas dentro da imagem, a lista delas embaixo e as outras versões do mesmo lugar */
  async _proximas(o, v) {
    if (!o.vizinhas || !o.ir) return; let r; try { r = await o.vizinhas(); } catch (_) { return; }          // sem as vizinhas, a foto continua valendo
    if (this._v !== v) return; const el = document.getElementById('v360-prox'), E = x => this.esc(x), dir = o.imagem.direcao_graus; if (!el) return;
    const nome = x => this.num(x.distancia_m, x.distancia_m < 10 ? 1 : 0) + ' m ' + this.cardeal(x.azimute_graus);
    if (dir != null) r.vizinhas.forEach((x, i) => v.addHotSpot({ id: 'viz' + i, yaw: x.yaw, pitch: x.pitch, cssClass: 'v360-viz', createTooltipFunc: div => {
      const t = this.tamanhoMarcador(x.distancia_m), b = document.createElement('button'), s = document.createElement('span'); b.type = 'button'; b.style.width = b.style.height = t + 'px'; b.style.fontSize = Math.round(t * .5) + 'px'; b.textContent = '➤'; b.style.transform = 'translate(-50%,-50%) rotate(-90deg)';
      b.title = 'Ir para ' + x.imagem.nome; b.setAttribute('aria-label', 'Ir para a foto a ' + nome(x)); s.textContent = nome(x); s.style.marginTop = t / 2 + 'px'; div.append(b, s); b.onclick = e => { e.stopPropagation(); this._irPara(o, x.imagem); }; } }));
    const vs = r.versoes;
    el.innerHTML = (vs.length > 1 ? '<label>Versão <select id="v360-versao">' + vs.map((x, i) => '<option value="' + i + '"' + (x.atual ? ' selected' : x.imagem ? '' : ' disabled') + '>' + E(x.versao) + (x.atual ? '' : x.imagem ? ' (foto a ' + this.num(x.distancia_m, 1) + ' m)' : ' (sem foto perto daqui)') + '</option>').join('') + '</select></label>' : '') +
      (r.vizinhas.length ? '<span>Fotos próximas:</span>' + r.vizinhas.map((x, i) => '<button data-viz="' + i + '" title="' + E(x.imagem.nome) + '">' + E(nome(x)) + '</button>').join('') : '');
    el.querySelectorAll('[data-viz]').forEach(b => { b.onclick = () => this._irPara(o, r.vizinhas[+b.dataset.viz].imagem); });
    const s = el.querySelector('#v360-versao'); if (s) s.onchange = () => this._irPara(o, vs[+s.value].imagem);
  },
  /** abre outra foto olhando para o mesmo lado, quando as duas têm a direção informada */
  _irPara(o, img) { const w = this.vista(), az = w && w.azimute, d = img.direcao_graus; o.ir(img, az == null || d == null ? {} : { yaw: ((az - d + 180) % 360 + 360) % 360 - 180 }); },
  /** ângulos da vista agora: { yaw, azimute (null sem direção), pitch, hfov } */
  vista() {
    if (!this._v || !this._v.isLoaded()) return null;
    const yaw = this._v.getYaw(), dir = this._o && this._o.imagem ? this._o.imagem.direcao_graus : null;
    return { yaw, azimute: dir == null ? null : ((yaw + dir) % 360 + 360) % 360, pitch: this._v.getPitch(), hfov: this._v.getHfov() };
  },
  _info() {
    const el = document.getElementById('v360-info'), s = this.vista(); if (!el || !s) return;
    const ang = s.azimute == null ? 'Ângulo na imagem ' + this.num(s.yaw) + '° (direção do norte não informada)' : 'Azimute ' + this.num(s.azimute) + '° (' + this.cardeal(s.azimute) + ')';
    el.textContent = ang + ' · Inclinação ' + this.num(s.pitch) + '° · Campo de visão ' + this.num(s.hfov) + '°' + (this._reduzida || '');
  },
  girar(dy, dp) {
    if (!this._v || !this._v.isLoaded()) return;
    if (dy) this._v.setYaw(this._v.getYaw() + dy, 300);
    if (dp) this._v.setPitch(Math.max(-90, Math.min(90, this._v.getPitch() + dp)), 300);
  },
  zoom(d) { if (this._v && this._v.isLoaded()) this._v.setHfov(Math.max(this.MIN_HFOV, Math.min(this.MAX_HFOV, this._v.getHfov() + d)), 300); },
  vistaInicial() { if (this._v && this._v.isLoaded() && this._inicial) this._v.lookAt(this._inicial.pitch, this._inicial.yaw, this._inicial.hfov, 400); },
  telaCheia() {
    const d = document.getElementById('v360'); if (!d) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (d.requestFullscreen) d.requestFullscreen().catch(() => { if (this._v) this._v.toggleFullscreen(); });
    else if (this._v) this._v.toggleFullscreen();
  },
  async baixar() {
    const o = this._o; if (!o || !o.link) return;
    const b = document.getElementById('v360-baixar'); if (b) b.disabled = true;
    try {
      const l = await o.link(true);
      const a = document.createElement('a'); a.href = l.url; a.rel = 'noopener'; a.download = l.nome || ''; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { this._msg('Não foi possível baixar: ' + e.message); setTimeout(() => this._msg(''), 4000); }
    finally { if (b) b.disabled = false; }
  },
  _destruir() {
    clearInterval(this._timer); this._timer = null;
    if (this._v) { try { this._v.destroy(); } catch (_) {} this._v = null; }
    if (this._blob) { URL.revokeObjectURL(this._blob); this._blob = null; }
    this._o = null;
  },
  fechar() {
    this.acoplar(false); document.body.classList.remove('v360-aberto'); this._destruir();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const d = document.getElementById('v360'); if (d) d.remove();
  },
  aberto() { return !!document.getElementById('v360'); },
};

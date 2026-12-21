/**
 * SGA — Aparência e layout do painel (F007: Luiziana nº 124; Treze de Maio nº 128 e 175 a 178).
 *
 * Tema (escuro, claro ou o do sistema operacional), cor principal, estilo (padrão ou com bordas), menu de navegação
 * (expandido ou recolhido), barra do topo (fixa, rola com o conteúdo ou oculta) e largura do conteúdo (largo ou compacto).
 * Vale, nesta ordem: o padrão do sistema (o painel como era: escuro, verde, menu aberto, barra fixa, largura toda), o padrão
 * do município (o administrador escolhe) e as escolhas do usuário. As escolhas são gravadas sozinhas no servidor
 * (/api/aparencia, salvamentoAutomatico.js), por usuário, e guardadas também neste navegador para abrir já com a aparência
 * certa (este arquivo é lido no <head>, antes de a página aparecer). O CSS está em styles/aparencia.css.
 */
const Aparencia = {
  OPCOES: {
    tema: ['escuro', 'claro', 'sistema'], cor: ['verde', 'azul', 'roxo', 'laranja', 'grafite'], estilo: ['padrao', 'bordas'],
    menu: ['expandido', 'recolhido'], barra: ['fixa', 'rola', 'oculta'], conteudo: ['largo', 'compacto'],
  },
  PADRAO: { tema: 'escuro', cor: 'verde', estilo: 'padrao', menu: 'expandido', barra: 'fixa', conteudo: 'largo' },
  ROT: {
    tema: ['Tema', { escuro: 'Escuro', claro: 'Claro', sistema: 'Do sistema operacional' }],
    cor: ['Cor principal', { verde: 'Verde', azul: 'Azul', roxo: 'Roxo', laranja: 'Laranja', grafite: 'Grafite' }],
    estilo: ['Estilo', { padrao: 'Padrão (default)', bordas: 'Com bordas (bordered)' }],
    menu: ['Menu de navegação', { expandido: 'Expandido (expanded)', recolhido: 'Recolhido (collapsed)' }],
    barra: ['Barra do topo', { fixa: 'Fixa (sticky)', rola: 'Rola com o conteúdo (static)', oculta: 'Oculta (hidden)' }],
    conteudo: ['Largura do conteúdo', { largo: 'Largo (wide)', compacto: 'Compacto (compact)' }],
  },
  /* cor principal por tema: [botão e links, acento, texto sobre o botão]. O verde é o de sempre (variables.css e tema-comando.css).
     As demais foram escolhidas com contraste de pelo menos 4,5:1 como texto sobre o fundo de cada tema (WCAG 2.x), também o acento
     no tema claro (o do verde claro fica em aparencia.css); no escuro, o texto do botão principal fica escuro, porque o branco
     sobre elas não chegaria a esse contraste. */
  CORES: {
    verde:   { claro: ['#2D7A5C', '#4BAF82', null], escuro: ['#3FA97C', '#5ECD9B', null] },
    azul:    { claro: ['#1F5F9E', '#2563A8', '#FFFFFF'], escuro: ['#5B9BD5', '#8CBBE8', '#0E1613'] },
    roxo:    { claro: ['#5B3FB0', '#6A4BC4', '#FFFFFF'], escuro: ['#9B7BE8', '#B9A2F0', '#0E1613'] },
    laranja: { claro: ['#9A4F0E', '#A14B00', '#FFFFFF'], escuro: ['#E0913A', '#F0B061', '#0E1613'] },
    grafite: { claro: ['#3F4A55', '#4E5A66', '#FFFFFF'], escuro: ['#9AA7B4', '#C3CDD6', '#0E1613'] },
  },
  _usu: {}, _mun: null, _srv: null, _v: null, _escopo: 'usuario', _estado: null, _svs: {},

  _limpo(p) { const o = Object.assign({}, this.PADRAO); for (const k in (p || {})) if (this.OPCOES[k] && this.OPCOES[k].includes(p[k])) o[k] = p[k]; return o; },
  _so(p) { const o = {}; for (const k in (p || {})) if (this.OPCOES[k] && this.OPCOES[k].includes(p[k])) o[k] = p[k]; return o; },
  valendo() { return this._limpo(Object.assign({}, this._mun || {}, this._usu || {})); },

  /* ── guardado neste navegador, por usuário (o e-mail da sessão) ── */
  _chave() { let e = ''; try { const s = JSON.parse(localStorage.getItem('sga_session') || 'null'); e = String((s && s.email) || '').toLowerCase(); } catch (_) {} return 'sga_aparencia:' + (e || 'sem-login'); },
  _lerCache() { try { return JSON.parse(localStorage.getItem(this._chave()) || 'null'); } catch (_) { return null; } },
  _gravarCache() { try { localStorage.setItem(this._chave(), JSON.stringify({ v: this.valendo(), usu: this._usu, mun: this._mun, ibge: this._srv ? this._srv.ibge : null })); } catch (_) {} },

  /** põe a aparência no <html> (atributos data-* lidos por aparencia.css) e as variáveis da cor principal */
  aplicar(p) {
    const v = this._limpo(p), h = document.documentElement;
    const escuro = v.tema === 'sistema' ? !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) : v.tema === 'escuro';
    const tema = escuro ? 'escuro' : 'claro', antes = [h.dataset.menu, h.dataset.barra, h.dataset.conteudo].join();
    Object.assign(h.dataset, { tema, temaEscolhido: v.tema, cor: v.cor, estilo: v.estilo, menu: v.menu, barra: v.barra, conteudo: v.conteudo });
    const c = v.cor === 'verde' ? null : this.CORES[v.cor][tema];
    ['--green-mid', '--green-light', '--on-principal'].forEach((n, i) => { if (c && c[i]) h.style.setProperty(n, c[i]); else h.style.removeProperty(n); });
    if (v.barra !== 'rola') delete h.dataset.barraRolou;
    if (v.barra !== 'oculta') delete h.dataset.barraVer;
    this._v = v;
    // menu, barra ou largura mudaram: os mapas (Leaflet) se ajustam ao novo tamanho quando a janela "muda de tamanho"
    if (antes !== [v.menu, v.barra, v.conteudo].join() && document.body) setTimeout(() => window.dispatchEvent(new Event('resize')), 250);
    return v;
  },

  /* ── início (depois de o painel ser montado) ── */
  iniciar() {
    if (this._iniciado) return; this._iniciado = true;
    const bv = document.createElement('button'); bv.id = 'ap-barra-ver'; bv.type = 'button'; bv.textContent = '▾ Barra';
    bv.title = 'Mostrar ou esconder a barra do topo (ela está oculta em Aparência)';
    bv.onclick = () => { const h = document.documentElement; if (h.dataset.barraVer) delete h.dataset.barraVer; else h.dataset.barraVer = '1'; };
    document.body.appendChild(bv);
    // barra que rola com o conteúdo: sai quando a página desce e volta quando ela chega ao topo
    document.addEventListener('scroll', e => {
      const h = document.documentElement, t = e.target; if (h.dataset.barra !== 'rola' || !t || !t.closest || !t.closest('#content')) return;
      if (t.scrollTop > 8) h.dataset.barraRolou = '1'; else delete h.dataset.barraRolou;
    }, true);
    document.addEventListener('click', e => { if (e.target && e.target.closest && e.target.closest('.nav-item')) delete document.documentElement.dataset.barraRolou; }, true);
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)'), f = () => { if (this._v && this._v.tema === 'sistema') this.aplicar(this._v); };
      if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
    }
    window.addEventListener('online', () => { Object.values(this._svs).forEach(s => s.agora()); });
    this.carregar();
    setInterval(() => { if (this._ibge() !== this._ibgeCarregado) this.carregar(); }, 5000);   // o município pode mudar sem recarregar a página
  },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c || '')) ? String(c) : null; },
  _api() { return (window.Auth && Auth._API) || 'https://sga-api-1705.onrender.com'; },
  _podeServidor() { return !!(window.Auth && Auth.token() && this._srv && this._srv.habilitado); },
  async carregar() {
    const ibge = this._ibgeCarregado = this._ibge();
    if (!window.Auth || !Auth.token()) return;
    try {
      const r = await fetch(this._api() + '/api/aparencia' + (ibge ? '?ibge=' + ibge : ''), { headers: Auth.headers(), cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json(); if (ibge !== this._ibgeCarregado) return;
      this._srv = j;
      if (!(this._svs.municipio && this._svs.municipio.pendente())) this._mun = j.municipio ? this._so(j.municipio) : null;
      if (!(this._svs.usuario && this._svs.usuario.pendente())) this._usu = this._so(j.usuario || {});   // não desfaz uma escolha ainda não gravada
      this._gravarCache(); this.aplicar(this.valendo()); this._redesenhar();
    } catch (_) {}
  },
  async _enviar(metodo, caminho, corpo) {
    let r;
    try { r = await fetch(this._api() + caminho, { method: metodo, headers: Auth.headers(corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (r.ok) return j;
    const msg = r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status);
    throw Object.assign(new Error(msg), { status: r.status, definitivo: r.status === 401 || (r.status === 503 && /habilitada/.test(msg)) });
  },
  _salvador(escopo) {
    if (this._svs[escopo]) return this._svs[escopo];
    return (this._svs[escopo] = SalvamentoAutomatico.criar({
      salvar: d => this._enviar('PUT', escopo === 'usuario' ? '/api/aparencia/usuario' : '/api/aparencia/municipio/' + this._ibgeEdicao, { preferencias: d }),
      aoEstado: (e, info) => { this._estado = { e, info, escopo }; this._mostrarEstado(); },
    }));
  },

  /** uma escolha na janela: aplica na hora, guarda neste navegador e grava sozinha no servidor */
  escolher(campo, valor) {
    if (!this.OPCOES[campo] || !this.OPCOES[campo].includes(valor)) return;
    const mun = this._escopo === 'municipio' && this._srv && this._srv.podeMunicipio && this._srv.ibge;
    if (mun) {
      if (this._ibgeEdicao && this._ibgeEdicao !== this._srv.ibge && this._svs.municipio) { this._svs.municipio.parar(); delete this._svs.municipio; }
      this._ibgeEdicao = this._srv.ibge; this._mun = Object.assign({}, this._mun || {}, { [campo]: valor });
    } else this._usu = Object.assign({}, this._usu || {}, { [campo]: valor });
    this._gravarCache(); this.aplicar(this.valendo()); this._redesenhar(campo, valor);
    this._gravar(mun ? 'municipio' : 'usuario');
  },
  _gravar(escopo) {
    if (!this._podeServidor()) { this._estado = { e: 'local', info: {}, escopo }; return this._mostrarEstado(); }
    this._estado = { e: 'salvando', info: {}, escopo }; this._mostrarEstado();      // a mudança já está a caminho (não fica o "Salvo" anterior)
    this._salvador(escopo).mudou(escopo === 'municipio' ? Object.assign({}, this._mun || {}) : Object.assign({}, this._usu));
  },
  /** volta ao padrão (as escolhas do escopo ficam vazias; gravado como as demais) */
  voltarAoPadrao() {
    const mun = this._escopo === 'municipio' && this._srv && this._srv.podeMunicipio && this._srv.ibge;
    if (mun) { this._ibgeEdicao = this._srv.ibge; this._mun = {}; } else this._usu = {};
    this._gravarCache(); this.aplicar(this.valendo()); this._redesenhar();
    this._gravar(mun ? 'municipio' : 'usuario');
  },

  /* ── janela ── */
  /** abre a janela; abrir('municipio') já mostra o padrão do município (botão "Cores e tema do projeto", F006) */
  abrir(escopo) {
    this.fechar();
    this._pedido = escopo === 'municipio' ? 'municipio' : null;
    const f = document.createElement('div'); f.id = 'ap-fundo'; f.className = 'ap-fundo';
    f.innerHTML = '<div class="ap-jan" role="dialog" aria-modal="true" aria-labelledby="ap-titulo"><div class="ap-topo"><b id="ap-titulo">Aparência e layout</b>' +
      '<button type="button" class="ap-botao" id="ap-fechar">Fechar</button></div><div class="ap-corpo" id="ap-corpo"></div></div>';
    f.addEventListener('mousedown', e => { if (e.target === f) this.fechar(); });
    this._esc = e => { if (e.key === 'Escape') this.fechar(); };
    document.addEventListener('keydown', this._esc);
    document.body.appendChild(f);
    f.querySelector('#ap-fechar').onclick = () => this.fechar();
    this._redesenhar(); this.carregar();
    const p = f.querySelector('input:checked'); if (p) p.focus();
  },
  fechar() { const f = document.getElementById('ap-fundo'); if (f) f.remove(); if (this._esc) { document.removeEventListener('keydown', this._esc); this._esc = null; } },
  _esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _redesenhar(focoCampo, focoValor) {
    const corpo = document.getElementById('ap-corpo'); if (!corpo) return;
    const s = this._srv, E = x => this._esc_(x), podeMun = !!(s && s.podeMunicipio && s.ibge);
    if (podeMun && this._pedido) { this._escopo = this._pedido; this._pedido = null; }
    if (!podeMun) this._escopo = 'usuario';
    const mun = this._escopo === 'municipio';
    const atual = mun ? this._limpo(this._mun || {}) : this.valendo(), proprio = mun ? (this._mun || {}) : (this._usu || {});
    const tema = document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro';
    const nomeMun = (window.SGA && SGA.config && SGA.config.municipioAtivo && SGA.config.municipioAtivo.nome) || (s && s.ibge ? 'IBGE ' + s.ibge : '');
    let h = podeMun ? '<fieldset class="ap-grupo"><legend>Aplicar a</legend><div class="ap-ops">' +
      '<label><input type="radio" name="ap-escopo" value="usuario"' + (mun ? '' : ' checked') + '>Minha aparência</label>' +
      '<label><input type="radio" name="ap-escopo" value="municipio"' + (mun ? ' checked' : '') + '>Padrão do município ' + E(nomeMun) + '</label></div></fieldset>' : '';
    Object.keys(this.OPCOES).forEach(k => {
      const de = k in proprio ? '' : mun ? 'padrão do sistema' : (this._mun && k in this._mun ? 'padrão do município' : 'padrão');
      h += '<fieldset class="ap-grupo" data-campo="' + k + '"><legend>' + E(this.ROT[k][0]) + (de ? ' <small>(' + de + ')</small>' : '') + '</legend><div class="ap-ops">' +
        this.OPCOES[k].map(val => '<label><input type="radio" name="ap-' + k + '" value="' + val + '"' + (atual[k] === val ? ' checked' : '') + '>' +
          (k === 'cor' ? '<i class="ap-amostra" style="background:' + this.CORES[val][tema][0] + '"></i>' : '') + E(this.ROT[k][1][val]) + '</label>').join('') + '</div></fieldset>';
    });
    h += '<div class="ap-nota">' + (mun ? 'O padrão do município vale para quem ainda não escolheu o item. As suas escolhas pessoais continuam valendo para você.'
      : 'As escolhas são suas e valem em qualquer computador em que você entrar com o seu usuário.') +
      (s && s.habilitado === false ? ' Neste ambiente o servidor ainda não grava a aparência: a escolha fica só neste navegador.' : '') +
      ' Gravação automática a cada mudança.</div>' +
      '<div class="ap-estado" id="ap-estado" role="status" aria-live="polite"></div>' +
      '<div class="ap-acoes"><button type="button" class="ap-botao" id="ap-padrao">' + (mun ? 'Apagar o padrão do município' : 'Voltar ao padrão') + '</button>' +
      '<button type="button" class="ap-botao" id="ap-tentar" hidden>Tentar agora</button></div>';
    corpo.innerHTML = h;
    corpo.querySelectorAll('input[name^="ap-"]').forEach(i => {
      i.onchange = () => { if (i.name === 'ap-escopo') { this._escopo = i.value; this._estado = null; this._redesenhar(); } else this.escolher(i.name.slice(3), i.value); };
    });
    corpo.querySelector('#ap-padrao').onclick = () => this.voltarAoPadrao();
    corpo.querySelector('#ap-tentar').onclick = () => { const sv = this._estado && this._svs[this._estado.escopo]; if (sv) sv.agora(); };
    if (focoCampo) { const i = corpo.querySelector('input[name="ap-' + focoCampo + '"][value="' + focoValor + '"]'); if (i) i.focus(); }
    this._mostrarEstado();
  },
  _mostrarEstado() {
    const el = document.getElementById('ap-estado'), bt = document.getElementById('ap-tentar'); if (!el) return;
    const st = this._estado; el.className = 'ap-estado'; if (bt) bt.hidden = true;
    if (!st || st.escopo !== (this._escopo === 'municipio' ? 'municipio' : 'usuario')) { el.textContent = ''; return; }
    const i = st.info || {}, hora = d => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (st.e === 'salvando') el.textContent = 'Salvando…';
    else if (st.e === 'salvo') { el.textContent = 'Salvo às ' + hora(i.em) + '.'; el.classList.add('ok'); }
    else if (st.e === 'local') el.textContent = 'Guardado neste navegador (sem gravação no servidor).';
    else if (st.e === 'erro') {
      el.classList.add('erro');
      el.textContent = i.definitivo ? 'Não foi salvo: ' + i.mensagem + '.'
        : i.proximaEm ? 'Erro ao salvar (' + i.mensagem + '). Nova tentativa em ' + Math.round(i.proximaEm / 1000) + ' s (tentativa ' + i.tentativa + ' de ' + i.de + ').'
        : 'Não foi possível salvar depois de ' + i.de + ' tentativas (' + i.mensagem + '). A escolha continua valendo neste navegador.';
      if (bt) bt.hidden = !!i.definitivo;
    }
  },
};
window.Aparencia = Aparencia;
(function () { const c = Aparencia._lerCache(); if (c) { Aparencia._usu = Aparencia._so(c.usu || {}); Aparencia._mun = c.mun ? Aparencia._so(c.mun) : null; } Aparencia.aplicar(c && c.v ? c.v : Aparencia.PADRAO); })();

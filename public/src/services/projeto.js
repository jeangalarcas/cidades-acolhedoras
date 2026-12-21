/**
 * SGA — Projeto por município (F006: Luiziana nº 3 a 6, 10 e 11; Treze de Maio nº 7 a 10).
 *
 * • Na barra do topo: logotipo, nome e status do projeto do município aberto (identidade pública, a mesma da tela de login).
 * • Janela do administrador (botão "Projeto"): nome, status, descrição, regra de acesso, logotipo e banner da tela de login,
 *   com gravação automática (SalvamentoAutomatico) e o endereço próprio do projeto (login.html?projeto=<apelido>).
 * As cores e o tema do projeto são o padrão do município na janela "Aparência" (F007).
 * Nada aqui decide acesso: o servidor confere o perfil admin e a regra do projeto a cada requisição.
 */
const Projeto = {
  STATUS: { ativo: 'Ativo', implantacao: 'Em implantação', inativo: 'Inativo' },
  _pub: {}, _ibgeTopo: undefined, _srv: null, _ibgeJanela: null, _sv: null, _estado: null, _img: {},

  _api() { return (window.Auth && Auth._API) || 'https://sga-api-1705.onrender.com'; },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c || '')) ? String(c) : null; },
  _mun() { return (window.SGA && SGA.config && SGA.config.municipioAtivo) || null; },
  _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _apelidoDe(m) { const a = m && m.id; return typeof a === 'string' && a.length <= 60 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a) ? a : null; },
  _urlImg(img) { return img && typeof img.url === 'string' && /^\/api\/projetos\/publico\/\d{7}\/(logo|banner)\?v=[0-9a-f-]+$/.test(img.url) ? this._api() + img.url : null; },

  /* ── identidade pública (barra do topo) ── */
  async publico(ibge, fresco) {
    if (!fresco && ibge in this._pub) return this._pub[ibge];
    let p = null;
    try {
      const r = await fetch(this._api() + '/api/projetos/publico/' + ibge, { cache: fresco ? 'no-store' : 'default', signal: AbortSignal.timeout(15000) });
      if (r.ok) p = await r.json(); else if (r.status !== 404) return this._pub[ibge] || null;
    } catch (_) { return this._pub[ibge] || null; }
    this._pub[ibge] = p; return p;
  },
  iniciar() {
    if (this._iniciado) return; this._iniciado = true;
    if (window.Auth) Auth.eu().then(u => { const b = document.getElementById('tb-projeto'); if (b && u && u.admin) b.style.display = ''; });
    this._vigiar();
    setInterval(() => this._vigiar(), 2000);       // o município pode mudar sem recarregar a página
  },
  async _vigiar() {
    const ibge = this._ibge(); if (ibge === this._ibgeTopo) return;
    this._ibgeTopo = ibge;
    if (!ibge) return this._pintarTopo(null);
    const p = await this.publico(ibge);
    if (ibge === this._ibgeTopo) this._pintarTopo(p);
  },
  _pintarTopo(p) {
    const el = document.getElementById('tb-projeto-marca'); if (!el) return;
    el.hidden = !p; if (!p) return;
    const img = document.getElementById('tb-projeto-logo'), u = this._urlImg(p.logo);
    if (u) { img.src = u; img.alt = 'Logotipo — ' + p.nome; img.hidden = false; } else { img.hidden = true; img.removeAttribute('src'); }
    document.getElementById('tb-projeto-nome').textContent = p.nome;
    const st = document.getElementById('tb-projeto-status');
    st.textContent = p.status === 'ativo' ? '' : (this.STATUS[p.status] || '');
    st.hidden = p.status === 'ativo'; st.dataset.status = p.status;
    el.title = p.nome + (p.status === 'ativo' ? '' : ' · ' + (this.STATUS[p.status] || '')) + (p.descricao ? '\n' + p.descricao : '');
  },

  /* ── janela do administrador ── */
  abrir() {
    this.fechar();
    const ibge = this._ibge(), m = this._mun();
    const f = document.createElement('div'); f.id = 'pj-fundo'; f.className = 'ap-fundo';
    f.innerHTML = '<div class="ap-jan pj-jan" role="dialog" aria-modal="true" aria-labelledby="pj-titulo"><div class="ap-topo"><b id="pj-titulo">Projeto do município' +
      (m && m.nome ? ' — ' + this._esc(m.nome) : '') + '</b><button type="button" class="ap-botao" id="pj-fechar">Fechar</button></div><div class="ap-corpo" id="pj-corpo"></div></div>';
    f.addEventListener('mousedown', e => { if (e.target === f) this.fechar(); });
    this._escTecla = e => { if (e.key === 'Escape') this.fechar(); };
    document.addEventListener('keydown', this._escTecla);
    document.body.appendChild(f);
    f.querySelector('#pj-fechar').onclick = () => this.fechar();
    const corpo = f.querySelector('#pj-corpo');
    if (!ibge) { corpo.innerHTML = '<div class="ap-nota">Abra um município (pelo seletor) para configurar o projeto dele.</div>'; return; }
    if (this._ibgeJanela !== ibge) { if (this._sv) this._sv.parar(); this._sv = null; this._srv = null; this._estado = null; this._img = {}; }
    this._ibgeJanela = ibge;
    corpo.innerHTML = '<div class="ap-nota" id="pj-carregando">Carregando…</div>';
    this.carregar();
  },
  fechar() {
    const f = document.getElementById('pj-fundo'); if (f) f.remove();
    if (this._escTecla) { document.removeEventListener('keydown', this._escTecla); this._escTecla = null; }
  },
  async _enviar(metodo, caminho, corpo) {
    let r;
    const fd = corpo instanceof FormData;
    try { r = await fetch(this._api() + caminho, { method: metodo, headers: Auth.headers(corpo && !fd ? { 'Content-Type': 'application/json' } : {}), body: corpo ? (fd ? corpo : JSON.stringify(corpo)) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (r.ok) return j;
    const msg = r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status);
    throw Object.assign(new Error(msg), { status: r.status, definitivo: r.status === 401 || r.status === 403 || (r.status === 503 && /habilitado/.test(msg)) });
  },
  async carregar() {
    const ibge = this._ibgeJanela;
    try {
      const j = await this._enviar('GET', '/api/projetos/' + ibge);
      if (ibge !== this._ibgeJanela) return;
      this._srv = j;
      if (!(this._sv && this._sv.pendente())) this._dados = this._dadosDe(j.projeto);
    } catch (e) { this._srv = { erro: e.message }; }
    this._redesenhar();
  },
  _dadosDe(p) {
    return { apelido: (p && p.apelido) || this._apelidoDe(this._mun()), nome: (p && p.nome) || '', status: (p && p.status) || 'ativo',
             descricao: (p && p.descricao) || '', acesso: (p && p.acesso) || 'aberto' };
  },
  _salvador() {
    if (this._sv) return this._sv;
    const ibge = this._ibgeJanela;
    return (this._sv = SalvamentoAutomatico.criar({
      salvar: d => this._enviar('PUT', '/api/projetos/' + ibge, d),
      aoEstado: (e, info) => {
        this._estado = { e, info };
        if (e === 'salvo' && info.resposta && this._srv && ibge === this._ibgeJanela) {
          const novo = !this._srv.projeto; this._srv.projeto = info.resposta; this._atualizarPublico(ibge);
          if (novo) this._redesenhar(true);
        }
        this._mostrarEstado();
      },
    }));
  },
  async _atualizarPublico(ibge) {
    await this.publico(ibge, true);
    if (ibge === this._ibge()) { this._ibgeTopo = ibge; this._pintarTopo(this._pub[ibge]); }
  },
  /** um campo de texto ou opção mudou: grava sozinho (o nome precisa de 2 a 120 caracteres) */
  mudou(campo, valor) {
    if (!this._dados || !(campo in this._dados) || campo === 'apelido') return;
    this._dados[campo] = valor;
    if (String(this._dados.nome).trim().length < 2) {          // sem nome válido não grava (a versão anterior fica no servidor)
      if (this._sv) { this._sv.parar(); this._sv = null; }
      this._estado = { e: 'falta-nome', info: {} }; return this._mostrarEstado();
    }
    this._estado = { e: 'salvando', info: {} }; this._mostrarEstado();
    this._salvador().mudou(Object.assign({}, this._dados));
  },
  /** imagem escolhida: conferida aqui (tipo e tamanho) e no servidor (conteúdo e pixels); gravada na hora */
  async enviarImagem(qual, arq) {
    const L = this._srv && this._srv.limites && this._srv.limites[qual], rot = qual === 'logo' ? 'Logotipo' : 'Banner';
    if (!arq || !L) return;
    if (!L.tipos.includes(arq.type)) return this._msgImg(qual, 'erro', 'Use uma imagem PNG, JPEG ou WebP.');
    if (arq.size > L.bytes) return this._msgImg(qual, 'erro', 'A imagem passa do limite de ' + (L.bytes / 1048576) + ' MB.');
    const ibge = this._ibgeJanela, fd = new FormData(); fd.append('arquivo', arq, arq.name);
    this._msgImg(qual, '', 'Enviando…');
    try {
      const j = await this._enviar('PUT', '/api/projetos/' + ibge + '/' + qual, fd);
      if (ibge !== this._ibgeJanela) return;
      this._srv.projeto = j; this._redesenhar(true);
      this._msgImg(qual, 'ok', rot + ' gravado às ' + new Date().toLocaleTimeString('pt-BR') + '.');
      this._atualizarPublico(ibge);
    } catch (e) { this._msgImg(qual, 'erro', 'Não foi gravado: ' + e.message + '.'); }
  },
  async retirarImagem(qual) {
    const ibge = this._ibgeJanela, rot = qual === 'logo' ? 'Logotipo' : 'Banner';
    this._msgImg(qual, '', 'Retirando…');
    try {
      const j = await this._enviar('DELETE', '/api/projetos/' + ibge + '/' + qual);
      if (ibge !== this._ibgeJanela) return;
      this._srv.projeto = j; this._redesenhar(true);
      this._msgImg(qual, 'ok', rot + ' retirado às ' + new Date().toLocaleTimeString('pt-BR') + '.');
      this._atualizarPublico(ibge);
    } catch (e) { this._msgImg(qual, 'erro', 'Não foi retirado: ' + e.message + '.'); }
  },
  _msgImg(qual, cls, texto) {
    this._img[qual] = { cls, texto };
    const el = document.getElementById('pj-' + qual + '-msg'); if (!el) return;
    el.className = 'ap-estado' + (cls ? ' ' + cls : ''); el.textContent = texto;
  },
  _urlProjeto() {
    const p = this._srv && this._srv.projeto, a = (p && p.apelido) || (this._dados && this._dados.apelido) || this._ibgeJanela;
    return location.origin + '/login.html?projeto=' + encodeURIComponent(a);
  },
  /** desenha a janela; `manterTexto` preserva o que está sendo digitado (redesenho depois de gravar) */
  _redesenhar(manterTexto) {
    const corpo = document.getElementById('pj-corpo'); if (!corpo) return;
    const s = this._srv, E = x => this._esc(x);
    if (!s) return;
    if (s.erro) { corpo.innerHTML = '<div class="ap-estado erro">Não foi possível abrir o projeto: ' + E(s.erro) + '.</div>'; return; }
    if (!s.habilitado) { corpo.innerHTML = '<div class="ap-nota">O projeto por município ainda não foi habilitado neste ambiente (falta a migração do banco).</div>'; return; }
    const foco = manterTexto && document.activeElement && document.activeElement.id, sel = foco && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
    const d = this._dados || this._dadosDe(s.projeto), p = s.projeto, L = s.limites;
    const img = qual => {
      const i = p && p[qual], u = this._urlImg(i), Lq = L[qual], rot = qual === 'logo' ? 'Logotipo' : 'Banner da tela de login';
      return '<fieldset class="ap-grupo pj-img" data-img="' + qual + '"><legend>' + rot + '</legend>' +
        '<div class="pj-prev pj-prev-' + qual + '">' + (u ? '<img id="pj-' + qual + '-prev" src="' + E(u) + '" alt="' + E(rot) + ' atual">' : '<span class="pj-vazio">sem imagem</span>') + '</div>' +
        '<div class="ap-acoes"><label class="ap-botao pj-arq">' + (u ? 'Trocar imagem…' : 'Escolher imagem…') +
        '<input type="file" id="pj-' + qual + '-arq" accept="image/png,image/jpeg,image/webp"' + (p ? '' : ' disabled') + '></label>' +
        (u ? '<button type="button" class="ap-botao" id="pj-' + qual + '-tirar">Retirar</button>' : '') + '</div>' +
        '<div class="ap-nota">PNG, JPEG ou WebP, até ' + (Lq.bytes / 1048576) + ' MB, de ' + Lq.min.join(' × ') + ' a ' + Lq.max.join(' × ') + ' px' +
        (u && i.largura ? ' · atual: ' + i.largura + ' × ' + i.altura + ' px' : '') + '.' + (p ? '' : ' Grave o nome do projeto antes de enviar a imagem.') + '</div>' +
        '<div class="ap-estado" id="pj-' + qual + '-msg" role="status" aria-live="polite"></div></fieldset>';
    };
    const radio = (nome, val, rot, atual) => '<label><input type="radio" name="pj-' + nome + '" value="' + val + '"' + (atual === val ? ' checked' : '') + '>' + E(rot) + '</label>';
    const url = this._urlProjeto();
    corpo.innerHTML =
      '<label class="pj-campo" for="pj-nome">Nome do projeto</label><input type="text" id="pj-nome" maxlength="120" value="' + E(d.nome) + '" placeholder="ex.: SGA — Prefeitura de ' + E((this._mun() || {}).nome || 'município') + '">' +
      '<fieldset class="ap-grupo"><legend>Status</legend><div class="ap-ops">' + Object.keys(this.STATUS).map(k => radio('status', k, this.STATUS[k], d.status)).join('') + '</div></fieldset>' +
      '<div class="ap-nota">Em implantação aparece na tela de login e na barra do topo. Inativo: só o administrador do SGA entra no município, e a consulta pública, o autocadastro e o aplicativo do cidadão deixam de atender.</div>' +
      '<label class="pj-campo" for="pj-descricao">Descrição</label><textarea id="pj-descricao" maxlength="1000" rows="3" placeholder="aparece na tela de login do projeto">' + E(d.descricao) + '</textarea>' +
      '<fieldset class="ap-grupo"><legend>Acesso aos dados do município</legend><div class="ap-ops pj-col">' +
      radio('acesso', 'aberto', 'Aberto: todo usuário do SGA pode pesquisar, ver anexos e o histórico; o resto depende do perfil', d.acesso) +
      radio('acesso', 'restrito', 'Restrito: só os usuários com perfil neste município (os dados ficam fechados para os demais)', d.acesso) + '</div></fieldset>' +
      '<div class="ap-estado" id="pj-estado" role="status" aria-live="polite"></div>' +
      '<div class="ap-acoes"><button type="button" class="ap-botao" id="pj-tentar" hidden>Tentar agora</button></div>' +
      img('logo') + img('banner') +
      '<fieldset class="ap-grupo"><legend>Endereço do projeto</legend><div class="pj-url"><input type="text" id="pj-url" readonly value="' + E(url) + '">' +
      '<button type="button" class="ap-botao" id="pj-copiar">Copiar</button><a class="ap-botao" id="pj-abrir" href="' + E(url) + '" target="_blank" rel="noopener">Abrir</a></div>' +
      '<div class="ap-nota">Tela de login com o logotipo, o banner e o nome do projeto. Depois de entrar, abre direto o painel do município. O login continua no Supabase Auth: nenhuma senha passa pelo SGA.</div></fieldset>' +
      '<div class="ap-acoes"><button type="button" class="ap-botao" id="pj-cores">Cores e tema do projeto…</button></div>' +
      '<div class="ap-nota">Gravação automática a cada mudança.' + (p && p.atualizado_em ? ' Última alteração em ' + new Date(p.atualizado_em).toLocaleString('pt-BR') + (p.atualizado_por ? ' por ' + E(p.atualizado_por) : '') + '.' : '') + '</div>';
    const nome = corpo.querySelector('#pj-nome'), desc = corpo.querySelector('#pj-descricao');
    nome.oninput = () => this.mudou('nome', nome.value);
    desc.oninput = () => this.mudou('descricao', desc.value);
    corpo.querySelectorAll('input[name="pj-status"],input[name="pj-acesso"]').forEach(i => { i.onchange = () => this.mudou(i.name.slice(3), i.value); });
    ['logo', 'banner'].forEach(q => {
      const a = corpo.querySelector('#pj-' + q + '-arq'); if (a) a.onchange = () => { const f = a.files && a.files[0]; a.value = ''; this.enviarImagem(q, f); };
      const t = corpo.querySelector('#pj-' + q + '-tirar'); if (t) t.onclick = () => this.retirarImagem(q);
      if (this._img[q]) this._msgImg(q, this._img[q].cls, this._img[q].texto);
    });
    corpo.querySelector('#pj-tentar').onclick = () => { if (this._sv) this._sv.agora(); };
    corpo.querySelector('#pj-copiar').onclick = () => {
      const u = corpo.querySelector('#pj-url'); u.select();
      const ok = () => { const b = corpo.querySelector('#pj-copiar'); if (b) b.textContent = 'Copiado'; };
      try { navigator.clipboard.writeText(u.value).then(ok, () => { document.execCommand('copy'); ok(); }); } catch (_) { try { document.execCommand('copy'); ok(); } catch (__) {} }
    };
    corpo.querySelector('#pj-cores').onclick = () => { this.fechar(); if (window.Aparencia) Aparencia.abrir('municipio'); };
    if (foco) { const el = corpo.querySelector('#' + foco); if (el) { el.focus(); try { if (sel && sel[0] != null) el.setSelectionRange(sel[0], sel[1]); } catch (_) {} } }
    this._mostrarEstado();
  },
  _mostrarEstado() {
    const el = document.getElementById('pj-estado'), bt = document.getElementById('pj-tentar'); if (!el) return;
    const st = this._estado; el.className = 'ap-estado'; if (bt) bt.hidden = true;
    if (!st) { el.textContent = ''; return; }
    const i = st.info || {}, hora = d => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (st.e === 'falta-nome') { el.textContent = 'Digite o nome do projeto (2 a 120 caracteres) para gravar.'; el.classList.add('erro'); }
    else if (st.e === 'salvando') el.textContent = 'Salvando…';
    else if (st.e === 'salvo') { el.textContent = 'Salvo às ' + hora(i.em) + '.'; el.classList.add('ok'); }
    else if (st.e === 'erro') {
      el.classList.add('erro');
      el.textContent = i.definitivo ? 'Não foi salvo: ' + i.mensagem + '.'
        : i.proximaEm ? 'Erro ao salvar (' + i.mensagem + '). Nova tentativa em ' + Math.round(i.proximaEm / 1000) + ' s (tentativa ' + i.tentativa + ' de ' + i.de + ').'
        : 'Não foi possível salvar depois de ' + i.de + ' tentativas (' + i.mensagem + ').';
      if (bt) bt.hidden = !!i.definitivo;
    }
  },
};
window.Projeto = Projeto;

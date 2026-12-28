/**
 * SGA — Processo digital e fluxos, etapa 1 (public/src/services/processoDigital.js) · servidor: server/routes/processo.js
 *
 * • Fluxos: editor BPMN 2.0 (bpmn-js, licença bpmn.io: o logotipo do bpmn.io fica visível no canto do desenho) para criar e
 *   alterar o fluxo; painel do elemento escolhido com nome, cor, equipe, quem vê a fase, tempo médio (tarefa de usuário),
 *   formulário e obrigatoriedade dos campos, temporizador (meses, dias, horas, minutos) e encerramento deferido/indeferido;
 *   perfis que usam o fluxo e categoria; gravar rascunho, conferir, ativar (grava uma versão) e desativar; baixar e importar
 *   o arquivo .bpmn.
 * • Formulários configuráveis com campos e grupos de perguntas em sequência, permissões, pré-visualização e teste (máscaras,
 *   arquivo, data, ponto no mapa e imóvel do cadastro pelo mapa ou pela pesquisa).
 * • Grupos de perguntas, categorias e subcategorias (cor, ícone PNG/JPEG, privada) e equipes.
 * • Salvamento automático (F008): equipe, categoria, grupo e formulário já cadastrados gravam sozinhos a cada mudança (Concluir e
 *   Fechar); o ícone grava ao ser escolhido ou tirado; o rascunho do fluxo cadastrado grava sozinho a cada mudança no desenho, nos
 *   dados e no painel do elemento (que vale na hora, sem botão Aplicar). A versão ativa só muda no botão Ativar. Item novo: botão.
 */
window.ProcessoDigital = {
  BPMN: 'https://unpkg.com/bpmn-js@18.33.1/dist/',
  _s: null,
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _base() { const C = this._C(); return C._API + '/api/processo/' + C._ibge; },
  async _req(metodo, caminho, corpo, bruto) {
    const C = this._C(), h = Object.assign(corpo && !bruto ? { 'Content-Type': 'application/json' } : {}, bruto ? { 'Content-Type': bruto.type || 'application/octet-stream' } : {}, C._cab());
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: h, body: bruto ? bruto : corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('prc-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _css() {
    if (document.getElementById('prc-css')) return;
    const s = document.createElement('style'); s.id = 'prc-css';
    s.textContent = ['.cdt-folha{width:min(1140px,calc(100% - 24px));padding:14px 16px}', '.prc-abas{display:flex;gap:4px;margin:2px 0 8px;flex-wrap:wrap}', '.prc-abas button.on{background:#244a7a;color:#fff}',
      '.prc-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', 'table.prc-t{border-collapse:collapse;width:100%;font-size:12.5px}', '.prc-t th,.prc-t td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:top}',
      '.prc-t th{background:#f4f6f5}', '.prc-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}', 'input[type=text],select,textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit}',
      '.prc-cor{display:inline-block;width:12px;height:12px;border-radius:2px;vertical-align:middle;border:1px solid #888}', '.prc-ed{display:flex;gap:10px;align-items:stretch}',
      '#prc-canvas{flex:1;height:480px;border:1px solid #c9d1cd;border-radius:6px;background:#fff;position:relative}', '#prc-props{width:290px;flex:none;border:1px solid #d5dbd8;border-radius:6px;padding:8px;font-size:12.5px;overflow:auto;max-height:480px}',
      '#prc-props label{display:block;margin:5px 0}', '.prc-err{color:#b23b00}', '.prc-av{color:#8a6100}', '.prc-campo{border:1px solid #e0e4e2;border-radius:5px;padding:6px 8px;margin:5px 0;background:#fafbfa}',
      '.prc-form .prc-q{margin:8px 0}', '.prc-form .prc-q>label{font-weight:600;display:block;margin-bottom:3px}', '.prc-form .prc-e{color:#b23b00;font-size:12px}', '.prc-ico{width:20px;height:20px;object-fit:contain;vertical-align:middle}']
      .map(r => '#prc-modal ' + r).join('');
    document.head.appendChild(s);
  },
  _carregar(url, tipo) {
    return new Promise((ok, falha) => {
      if (document.querySelector('[data-prc-lib="' + url + '"]')) return ok();
      const el = document.createElement(tipo === 'css' ? 'link' : 'script'); el.dataset.prcLib = url;
      if (tipo === 'css') { el.rel = 'stylesheet'; el.href = url; } else { el.src = url; }
      el.onload = () => ok(); el.onerror = () => falha(new Error('não foi possível carregar o editor BPMN (' + url + ')')); document.head.appendChild(el);
    });
  },
  async _bpmnJs() {
    if (window.BpmnJS) return;
    await Promise.all(['assets/diagram-js.css', 'assets/bpmn-js.css', 'assets/bpmn-font/css/bpmn-embedded.css'].map(a => this._carregar(this.BPMN + a, 'css')));
    await this._carregar(this.BPMN + 'bpmn-modeler.production.min.js', 'js');
    if (!window.BpmnJS) throw new Error('o editor BPMN não carregou');
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(aba) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar o processo digital.', true);
    this._css();
    let cfg; try { cfg = await this._req('GET', '/config'); } catch (e) { return C._status(e.status === 503 ? 'O processo digital ainda não foi habilitado neste ambiente.' : 'Processo digital: ' + e.message, true); }
    this._s = Object.assign(this._s || {}, { adm: await C._admin(), cfg, aba: aba || (this._s && this._s.aba) || 'fluxos' });
    let d = document.getElementById('prc-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'prc-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Processo digital e fluxos</b><span style="flex:1"></span><button class="cdt-b" id="prc-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="prc-abas">' + [['solicitacoes', 'Solicitações'], ['fluxos', 'Fluxos (BPMN)'], ['formularios', 'Formulários'], ['grupos', 'Grupos de perguntas'], ['categorias', 'Categorias'], ['equipes', 'Equipes']].map(([k, t]) => '<button class="cdt-b" data-aba="' + k + '">' + t + '</button>').join('') + '</div>' +
      '<div id="prc-msg" style="font-size:12.5px;min-height:16px"></div><div id="prc-corpo"></div></div></div>';
    d.querySelector('#prc-fechar').onclick = async () => { if (await this._soltarFluxo()) this.fechar(); };
    d.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
    await this._aba(this._s.aba);
  },
  fechar() { this._fimMapa(); this._destruir(); if (this._fimMapaSol) this._fimMapaSol(true); const d = document.getElementById('prc-modal'); if (d) d.remove(); },
  _ocultar(on) { const d = document.getElementById('prc-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _destruir() { this._flAplicar = null; if (this._modeler) { try { this._modeler.destroy(); } catch (_) {} this._modeler = null; } },
  async _aba(a) {
    if (!(await this._soltarFluxo())) return;
    this._destruir(); this._s.aba = a; this._msg('');
    document.querySelectorAll('#prc-modal [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    try {
      const [eq, cat, gr, fo] = await Promise.all(['/equipes', '/categorias', '/grupos', '/formularios'].map(c => this._req('GET', c)));
      Object.assign(this._s, { equipes: eq.itens, categorias: cat.itens, grupos: gr.itens, formularios: fo.itens });
    } catch (e) { return this._msg(e.message, true); }
    return ({ solicitacoes: () => this._abaSolicitacoes(), fluxos: () => this._abaFluxos(), formularios: () => this._abaFormularios(), grupos: () => this._abaGrupos(), categorias: () => this._abaCategorias(), equipes: () => this._abaEquipes() })[a]();
  },
  _corpo() { return document.getElementById('prc-corpo'); },

  /* ── equipes ───────────────────────────────────────────────────────────── */
  _abaEquipes() {
    const s = this._s, el = this._corpo(), E = x => this.esc(x);
    el.innerHTML = '<div class="prc-cx"><b>Equipes</b> <span class="cdt-cinza">(usadas nas etapas dos fluxos e nas permissões dos formulários)</span>' +
      (s.equipes.length ? '<table class="prc-t" id="prc-tab-eq"><thead><tr><th>Equipe</th><th>Membros</th><th></th></tr></thead><tbody>' + s.equipes.map(q => '<tr><td>' + E(q.nome) + (q.descricao ? '<div class="cdt-cinza">' + E(q.descricao) + '</div>' : '') +
        '</td><td>' + q.membros.map(E).join(', ') + '</td><td style="white-space:nowrap">' + (s.adm ? '<button class="cdt-b" data-eqed="' + q.id + '">Corrigir</button> <button class="cdt-b" data-eqex="' + q.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhuma equipe cadastrada.</div>') + (s.adm ? '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-eqnova">＋ Nova equipe</button></div>' : '') + '</div><div id="prc-eqform"></div>';
    if (el.querySelector('#prc-eqnova')) el.querySelector('#prc-eqnova').onclick = () => this._formEquipe(null);
    el.querySelectorAll('[data-eqed]').forEach(b => { b.onclick = () => this._formEquipe(s.equipes.find(q => q.id === +b.dataset.eqed)); });
    el.querySelectorAll('[data-eqex]').forEach(b => { b.onclick = () => this._excluirSimples('/equipe/' + b.dataset.eqex, 'Equipe excluída.'); });
  },
  _formEquipe(q) {
    const el = document.getElementById('prc-eqform'), E = x => this.esc(x), o = q || { nome: '', descricao: '', membros: [] };
    el.innerHTML = '<div class="prc-cx" id="prc-eqf"><b>' + (q ? 'Corrigir a equipe' : 'Nova equipe') + '</b><div class="prc-lin"><label>Nome <input type="text" id="prc-eqnome" style="width:240px" value="' + E(o.nome) + '"></label>' +
      '<label>Descrição <input type="text" id="prc-eqdesc" style="width:320px" value="' + E(o.descricao || '') + '"></label></div><label>E-mails dos membros (um por linha)<br><textarea id="prc-eqmem" rows="4" style="width:420px">' + E(o.membros.join('\n')) + '</textarea></label>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-eqok">Gravar</button><button class="cdt-b" id="prc-eqno">Cancelar</button></div></div>';
    const ler = () => ({ nome: el.querySelector('#prc-eqnome').value, descricao: el.querySelector('#prc-eqdesc').value, membros: el.querySelector('#prc-eqmem').value });
    if (q) {       // F008: a equipe já cadastrada grava sozinha a cada mudança
      SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: el.querySelector('#prc-eqok'), nao: el.querySelector('#prc-eqno'), ler: () => ({ dados: ler() }),
        salvar: d => this._req('PUT', '/equipe/' + q.id, d),
        concluir: async gravou => { if (!gravou) { el.innerHTML = ''; return; } const nome = ler().nome.trim(); await this._aba('equipes'); this._msg('Equipe “' + nome + '” gravada.'); } });
      return;
    }
    el.querySelector('#prc-eqno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#prc-eqok').onclick = async () => {
      const c = ler();
      try { await this._req('POST', '/equipes', c); await this._aba('equipes'); this._msg('Equipe “' + c.nome.trim() + '” gravada.'); } catch (e) { this._msg(e.message, true); }
    };
  },
  async _excluirSimples(rota, ok) { try { await this._req('DELETE', rota); await this._aba(this._s.aba); this._msg(ok); } catch (e) { this._msg(e.message, true); } },

  /* ── categorias ────────────────────────────────────────────────────────── */
  _icone(c) { return c.tem_icone ? '<img class="prc-ico" alt="" src="' + this._base() + '/categoria/' + c.id + '/icone?v=' + encodeURIComponent(c.atualizado_em) + '">' : ''; },
  _abaCategorias() {
    const s = this._s, el = this._corpo(), E = x => this.esc(x);
    el.innerHTML = '<div class="prc-cx"><b>Categorias e subcategorias dos fluxos</b> <span class="cdt-cinza">(o aplicativo mostra a cor e o ícone; a privada só aparece para a equipe)</span>' +
      (s.categorias.length ? '<table class="prc-t" id="prc-tab-cat"><thead><tr><th>Categoria</th><th>Cor</th><th>Ícone</th><th>Visibilidade</th><th>Fluxos</th><th></th></tr></thead><tbody>' + s.categorias.map(c => '<tr><td>' + (c.pai_id ? '↳ ' : '<b>') + E(c.nome) + (c.pai_id ? '' : '</b>') +
        '</td><td>' + (c.cor ? '<span class="prc-cor" style="background:' + E(c.cor) + '"></span>' : '') + '</td><td>' + this._icone(c) + '</td><td>' + (c.privada ? 'privada' : 'pública') + '</td><td>' + c.fluxos + '</td><td style="white-space:nowrap">' +
        (s.adm ? '<button class="cdt-b" data-cated="' + c.id + '">Corrigir</button> <button class="cdt-b" data-catex="' + c.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhuma categoria cadastrada.</div>') + (s.adm ? '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-catnova">＋ Nova categoria</button></div>' : '') + '</div><div id="prc-catform"></div>';
    if (el.querySelector('#prc-catnova')) el.querySelector('#prc-catnova').onclick = () => this._formCategoria(null);
    el.querySelectorAll('[data-cated]').forEach(b => { b.onclick = () => this._formCategoria(s.categorias.find(c => c.id === +b.dataset.cated)); });
    el.querySelectorAll('[data-catex]').forEach(b => { b.onclick = () => this._excluirSimples('/categoria/' + b.dataset.catex, 'Categoria excluída.'); });
  },
  _formCategoria(c) {
    const s = this._s, el = document.getElementById('prc-catform'), E = x => this.esc(x), o = c || { nome: '', pai_id: null, cor: '#244a7a', privada: false, ordem: 0 };
    const principais = s.categorias.filter(x => !x.pai_id && (!c || x.id !== c.id));
    el.innerHTML = '<div class="prc-cx" id="prc-catf"><b>' + (c ? 'Corrigir a categoria' : 'Nova categoria') + '</b><div class="prc-lin"><label>Nome <input type="text" id="prc-catnome" style="width:220px" value="' + E(o.nome) + '"></label>' +
      '<label>Dentro de <select id="prc-catpai"><option value="">— (categoria principal)</option>' + principais.map(x => '<option value="' + x.id + '"' + (o.pai_id === x.id ? ' selected' : '') + '>' + E(x.nome) + '</option>').join('') + '</select></label>' +
      '<label>Cor <input type="color" id="prc-catcor" value="' + E(o.cor || '#244a7a') + '"></label><label><input type="checkbox" id="prc-catpriv"' + (o.privada ? ' checked' : '') + '> privada (só a equipe vê no aplicativo)</label>' +
      '<label>Ordem <input type="text" id="prc-catord" style="width:50px" value="' + E(String(o.ordem || 0)) + '"></label></div>' +
      '<div class="prc-lin" data-sem-auto><label>Ícone (PNG ou JPEG, até 200 KB) <input type="file" id="prc-catico" accept=".png,.jpg,.jpeg,image/png,image/jpeg"></label>' +
        (c ? '<span id="prc-catimg">' + this._icone(c) + '</span> <button class="cdt-b" id="prc-cattira"' + (c.tem_icone ? '' : ' hidden') + '>Tirar o ícone</button>' : '') + '</div>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-catok">Gravar</button><button class="cdt-b" id="prc-catno">Cancelar</button></div></div>';
    const q = x => el.querySelector(x), ler = () => ({ nome: q('#prc-catnome').value, pai_id: q('#prc-catpai').value || null, cor: q('#prc-catcor').value, privada: q('#prc-catpriv').checked, ordem: q('#prc-catord').value });
    if (c) {       // F008: a categoria já cadastrada grava sozinha; o ícone grava na hora em que é escolhido ou tirado
      let icone = false;
      const img = v => { q('#prc-catimg').innerHTML = v ? '<img class="prc-ico" alt="" src="' + this._base() + '/categoria/' + c.id + '/icone?v=' + Date.now() + '">' : ''; q('#prc-cattira').hidden = !v; icone = true; };
      q('#prc-catico').onchange = async () => {
        const arq = q('#prc-catico').files[0]; if (!arq) return;
        try { await this._req('PUT', '/categoria/' + c.id + '/icone', null, arq); img(true); this._msg('Ícone gravado.'); } catch (e) { this._msg('Ícone não gravado: ' + e.message, true); }
        q('#prc-catico').value = '';
      };
      q('#prc-cattira').onclick = async () => { try { await this._req('DELETE', '/categoria/' + c.id + '/icone'); img(false); this._msg('Ícone retirado.'); } catch (e) { this._msg('Ícone não retirado: ' + e.message, true); } };
      SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: q('#prc-catok'), nao: q('#prc-catno'), ler: () => ({ dados: ler() }),
        salvar: d => this._req('PUT', '/categoria/' + c.id, d),
        concluir: async gravou => { if (!gravou && !icone) { el.innerHTML = ''; return; } const nome = ler().nome.trim(); await this._aba('categorias'); this._msg('Categoria “' + nome + '” gravada.'); } });
      return;
    }
    q('#prc-catno').onclick = () => { el.innerHTML = ''; };
    q('#prc-catok').onclick = async () => {
      const corpo = ler();
      try {
        const r = await this._req('POST', '/categorias', corpo), arq = q('#prc-catico').files[0];
        if (arq) await this._req('PUT', '/categoria/' + r.id + '/icone', null, arq);
        await this._aba('categorias'); this._msg('Categoria “' + corpo.nome.trim() + '” gravada.');
      } catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── editor de campos (grupos e formulários) ──────────────────────────── */
  _campoHtml(c, i, comGrupos) {
    const E = x => this.esc(x), T = this._s.cfg.tipos, M = this._s.cfg.mascaras;
    if (c.grupo_id != null) {
      const g = this._s.grupos.find(x => x.id === Number(c.grupo_id));
      return '<div class="prc-campo" data-ci="' + i + '" data-grupo="' + c.grupo_id + '" data-cid="' + E(c.id || '') + '">📋 Grupo de perguntas: <b>' + E(g ? g.nome : 'nº ' + c.grupo_id) + '</b> (' + (g ? g.campos.length : 0) + ' perguntas)' + this._botoesCampo() + '</div>';
    }
    return '<div class="prc-campo" data-ci="' + i + '" data-cid="' + E(c.id || '') + '"><div class="prc-lin"><label>Pergunta <input type="text" data-k="rotulo" style="width:240px" value="' + E(c.rotulo || '') + '"></label>' +
      '<label>Tipo <select data-k="tipo">' + Object.keys(T).map(k => '<option value="' + k + '"' + (c.tipo === k ? ' selected' : '') + '>' + E(T[k]) + '</option>').join('') + '</select></label>' +
      '<label><input type="checkbox" data-k="obrigatorio"' + (c.obrigatorio ? ' checked' : '') + '> obrigatório</label>' + this._botoesCampo() + '</div>' +
      '<div class="prc-lin" data-vis="texto"' + (c.tipo === 'texto' ? '' : ' hidden') + '><label>Máscara <select data-k="mascara"><option value="">nenhuma</option>' + Object.keys(M).map(k => '<option value="' + k + '"' + (c.mascara === k ? ' selected' : '') + '>' + M[k] + '</option>').join('') + '</select></label></div>' +
      '<div class="prc-lin" data-vis="opcoes"' + (c.tipo === 'multipla' || c.tipo === 'unica' ? '' : ' hidden') + '><label>Opções (uma por linha)<br><textarea data-k="opcoes" rows="3" style="width:300px">' + E((c.opcoes || []).join('\n')) + '</textarea></label></div></div>';
  },
  _botoesCampo() { return ' <span style="flex:1"></span><button class="cdt-b" data-mv="-1" title="Subir">↑</button><button class="cdt-b" data-mv="1" title="Descer">↓</button><button class="cdt-b" data-rm title="Tirar">✕</button>'; },
  /** lista de campos editável; comGrupos: o formulário também aceita grupos de perguntas; aoMudar: depois de incluir, mover ou tirar */
  _editorCampos(el, itens, comGrupos, aoMudar) {
    const mudou = () => { if (aoMudar) aoMudar(); };
    const st = { itens: (itens || []).map(x => Object.assign({}, x)) };
    const ler = () => { st.itens = [...el.querySelectorAll('.prc-campo')].map(d => {
      if (d.dataset.grupo) return { id: d.dataset.cid || undefined, grupo_id: Number(d.dataset.grupo) };
      const v = k => d.querySelector('[data-k="' + k + '"]');
      return { id: d.dataset.cid || undefined, rotulo: v('rotulo').value, tipo: v('tipo').value, obrigatorio: v('obrigatorio').checked, mascara: v('mascara').value || null, opcoes: v('opcoes').value.split('\n').map(x => x.trim()).filter(Boolean) };
    }); };
    const desenha = () => {
      el.innerHTML = '<div id="prc-campos">' + st.itens.map((c, i) => this._campoHtml(c, i, comGrupos)).join('') + '</div><div class="prc-lin"><button class="cdt-b" data-add="campo">＋ Pergunta</button>' +
        (comGrupos ? '<select data-k="grupo-add"><option value="">grupo de perguntas…</option>' + this._s.grupos.map(g => '<option value="' + g.id + '">' + this.esc(g.nome) + '</option>').join('') + '</select><button class="cdt-b" data-add="grupo">＋ Grupo</button>' : '') + '</div>';
      el.querySelector('[data-add="campo"]').onclick = () => { ler(); st.itens.push({ rotulo: '', tipo: 'texto' }); desenha(); mudou(); };
      // o grupo incluído ganha já o identificador (g + posição, ou o próximo livre): não muda se for movido nem colide com outro grupo
      if (comGrupos) el.querySelector('[data-add="grupo"]').onclick = () => { const g = el.querySelector('[data-k="grupo-add"]').value; if (!g) return; ler();
        const usados = new Set(st.itens.map(x => x.id).filter(Boolean)); let k = st.itens.length + 1; while (usados.has('g' + k)) k++;
        st.itens.push({ id: 'g' + k, grupo_id: Number(g) }); desenha(); mudou(); };
      el.querySelectorAll('.prc-campo').forEach(d => {
        const i = +d.dataset.ci;
        d.querySelectorAll('[data-mv]').forEach(b => { b.onclick = () => { ler(); const j = i + Number(b.dataset.mv); if (j < 0 || j >= st.itens.length) return; [st.itens[i], st.itens[j]] = [st.itens[j], st.itens[i]]; desenha(); mudou(); }; });
        d.querySelector('[data-rm]').onclick = () => { ler(); st.itens.splice(i, 1); desenha(); mudou(); };
        const t = d.querySelector('[data-k="tipo"]'); if (t) t.onchange = () => { d.querySelector('[data-vis="texto"]').hidden = t.value !== 'texto'; d.querySelector('[data-vis="opcoes"]').hidden = !(t.value === 'multipla' || t.value === 'unica'); };
      });
    };
    desenha();
    return () => { ler(); return st.itens.map(x => { const o = Object.assign({}, x); if (!o.id) delete o.id; if (o.tipo !== 'texto') delete o.mascara; if (o.tipo !== 'multipla' && o.tipo !== 'unica') delete o.opcoes; return o; }); };
  },

  /* ── grupos de perguntas ──────────────────────────────────────────────── */
  _abaGrupos() {
    const s = this._s, el = this._corpo(), E = x => this.esc(x);
    el.innerHTML = '<div class="prc-cx"><b>Grupos de perguntas</b> <span class="cdt-cinza">(configurados uma vez e incluídos nos formulários, em sequência)</span>' +
      (s.grupos.length ? '<table class="prc-t" id="prc-tab-gr"><thead><tr><th>Grupo</th><th>Perguntas</th><th></th></tr></thead><tbody>' + s.grupos.map(g => '<tr><td>' + E(g.nome) + '</td><td>' + g.campos.map(c => E(c.rotulo)).join(' · ') +
        '</td><td style="white-space:nowrap">' + (s.adm ? '<button class="cdt-b" data-gred="' + g.id + '">Corrigir</button> <button class="cdt-b" data-grex="' + g.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhum grupo cadastrado.</div>') + (s.adm ? '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-grnovo">＋ Novo grupo</button></div>' : '') + '</div><div id="prc-grform"></div>';
    if (el.querySelector('#prc-grnovo')) el.querySelector('#prc-grnovo').onclick = () => this._formGrupo(null);
    el.querySelectorAll('[data-gred]').forEach(b => { b.onclick = () => this._formGrupo(s.grupos.find(g => g.id === +b.dataset.gred)); });
    el.querySelectorAll('[data-grex]').forEach(b => { b.onclick = () => this._excluirSimples('/grupo/' + b.dataset.grex, 'Grupo excluído.'); });
  },
  _formGrupo(g) {
    const el = document.getElementById('prc-grform'), E = x => this.esc(x), o = g || { nome: '', descricao: '', campos: [{ rotulo: '', tipo: 'texto' }] };
    el.innerHTML = '<div class="prc-cx" id="prc-grf"><b>' + (g ? 'Corrigir o grupo' : 'Novo grupo de perguntas') + '</b><div class="prc-lin"><label>Nome <input type="text" id="prc-grnome" style="width:240px" value="' + E(o.nome) + '"></label>' +
      '<label>Descrição <input type="text" id="prc-grdesc" style="width:320px" value="' + E(o.descricao || '') + '"></label></div><div id="prc-grcampos"></div>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-grok">Gravar</button><button class="cdt-b" id="prc-grno">Cancelar</button></div></div>';
    let form = null;
    const lerCampos = this._editorCampos(el.querySelector('#prc-grcampos'), o.campos, false, () => form && form.mudou());
    const ler = () => ({ nome: el.querySelector('#prc-grnome').value, descricao: el.querySelector('#prc-grdesc').value, campos: lerCampos() });
    if (g) {       // F008: o grupo já cadastrado grava sozinho a cada mudança (inclusive incluir, mover e tirar perguntas)
      form = SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: el.querySelector('#prc-grok'), nao: el.querySelector('#prc-grno'),
        ler: () => { const c = ler(), f = this._faltaCampos(c.campos); return f ? { falta: f } : { dados: c }; },
        salvar: d => this._req('PUT', '/grupo/' + g.id, d),
        concluir: async gravou => { if (!gravou) { el.innerHTML = ''; return; } const nome = ler().nome.trim(); await this._aba('grupos'); this._msg('Grupo “' + nome + '” gravado.'); } });
      return;
    }
    el.querySelector('#prc-grno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#prc-grok').onclick = async () => {
      const c = ler();
      try { await this._req('POST', '/grupos', c); await this._aba('grupos'); this._msg('Grupo “' + c.nome.trim() + '” gravado.'); } catch (e) { this._msg(e.message, true); }
    };
  },
  /** o que ainda falta numa lista de campos para gravar (a pergunta recém-incluída sem texto, a lista sem duas opções) */
  _faltaCampos(cs) {
    const i = cs.findIndex(x => x.grupo_id == null && !String(x.rotulo || '').trim()); if (i >= 0) return 'Escreva a pergunta do item ' + (i + 1) + ' para gravar.';
    const j = cs.findIndex(x => (x.tipo === 'multipla' || x.tipo === 'unica') && (x.opcoes || []).length < 2); if (j >= 0) return 'Informe ao menos duas opções no item ' + (j + 1) + ' para gravar.';
    return null;
  },

  /* ── formulários ───────────────────────────────────────────────────────── */
  _abaFormularios() {
    const s = this._s, el = this._corpo(), E = x => this.esc(x);
    el.innerHTML = '<div class="prc-cx"><b>Formulários</b>' + (s.formularios.length ? '<table class="prc-t" id="prc-tab-fo"><thead><tr><th>Formulário</th><th>Itens</th><th>Atualizado</th><th></th></tr></thead><tbody>' + s.formularios.map(f => '<tr><td>' + E(f.nome) +
        '</td><td>' + f.itens + '</td><td>' + new Date(f.atualizado_em).toLocaleString('pt-BR') + '</td><td style="white-space:nowrap"><button class="cdt-b" data-foprev="' + f.id + '">Pré-visualizar e testar</button> ' +
        (s.adm ? '<button class="cdt-b" data-foed="' + f.id + '">Corrigir</button> <button class="cdt-b" data-foex="' + f.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhum formulário cadastrado.</div>') + (s.adm ? '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-fonovo">＋ Novo formulário</button></div>' : '') + '</div><div id="prc-foform"></div>';
    if (el.querySelector('#prc-fonovo')) el.querySelector('#prc-fonovo').onclick = () => this._formFormulario(null);
    el.querySelectorAll('[data-foed]').forEach(b => { b.onclick = async () => { try { this._formFormulario(await this._req('GET', '/formulario/' + b.dataset.foed)); } catch (e) { this._msg(e.message, true); } }; });
    el.querySelectorAll('[data-foex]').forEach(b => { b.onclick = () => this._excluirSimples('/formulario/' + b.dataset.foex, 'Formulário excluído.'); });
    el.querySelectorAll('[data-foprev]').forEach(b => { b.onclick = () => this._previa(+b.dataset.foprev, null, document.getElementById('prc-foform')); });
  },
  _perms(sel, marcadas) {
    const E = x => this.esc(x), P = this._s.cfg.perfis, l = Object.keys(P).map(k => ['perfil:' + k, P[k]]).concat(this._s.equipes.map(q => ['equipe:' + q.id, 'Equipe ' + q.nome]));
    return l.map(([v, t]) => '<label style="margin-right:10px"><input type="checkbox" data-' + sel + '="' + E(v) + '"' + ((marcadas || []).includes(v) ? ' checked' : '') + '> ' + E(t) + '</label>').join('');
  },
  _formFormulario(f) {
    const el = document.getElementById('prc-foform'), E = x => this.esc(x), o = f || { nome: '', descricao: '', itens: [{ rotulo: '', tipo: 'texto' }], permissoes: { ver: [], preencher: [] } };
    el.innerHTML = '<div class="prc-cx" id="prc-fof"><b>' + (f ? 'Corrigir o formulário' : 'Novo formulário') + '</b><div class="prc-lin"><label>Nome <input type="text" id="prc-fonome" style="width:260px" value="' + E(o.nome) + '"></label>' +
      '<label>Descrição <input type="text" id="prc-fodesc" style="width:340px" value="' + E(o.descricao || '') + '"></label></div><div id="prc-focampos"></div>' +
      '<div class="prc-cx"><b>Permissões</b><div class="prc-lin"><span style="width:80px">Ver</span>' + this._perms('pver', o.permissoes.ver) + '</div><div class="prc-lin"><span style="width:80px">Preencher</span>' + this._perms('ppre', o.permissoes.preencher) + '</div></div>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-fook">Gravar</button><button class="cdt-b" id="prc-fono">Cancelar</button></div></div>';
    let form = null;
    const lerCampos = this._editorCampos(el.querySelector('#prc-focampos'), o.itens, true, () => form && form.mudou());
    const marc = k => [...el.querySelectorAll('[data-' + k + ']')].filter(x => x.checked).map(x => x.dataset[k]);
    const ler = () => ({ nome: el.querySelector('#prc-fonome').value, descricao: el.querySelector('#prc-fodesc').value, itens: lerCampos(), permissoes: { ver: marc('pver'), preencher: marc('ppre') } });
    if (f) {       // F008: o formulário já cadastrado grava sozinho a cada mudança (campos, grupos e permissões)
      form = SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: el.querySelector('#prc-fook'), nao: el.querySelector('#prc-fono'),
        ler: () => { const c = ler(), x = this._faltaCampos(c.itens); return x ? { falta: x } : { dados: c }; },
        salvar: d => this._req('PUT', '/formulario/' + f.id, d),
        concluir: async gravou => { if (!gravou) { el.innerHTML = ''; return; } const nome = ler().nome.trim(); await this._aba('formularios'); this._msg('Formulário “' + nome + '” gravado.'); } });
      return;
    }
    el.querySelector('#prc-fono').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#prc-fook').onclick = async () => {
      const c = ler();
      try { await this._req('POST', '/formularios', c); await this._aba('formularios'); this._msg('Formulário “' + c.nome.trim() + '” gravado.'); } catch (e) { this._msg(e.message, true); }
    };
  },
  /* pré-visualização: o formulário como o requerente vê, com a conferência das respostas no servidor (nada é gravado) */
  async _previa(id, obrigatorios, el) {
    const E = x => this.esc(x);
    let f; try { f = await this._req('GET', '/formulario/' + id); } catch (e) { return this._msg(e.message, true); }
    const ob = k => (obrigatorios && Object.prototype.hasOwnProperty.call(obrigatorios, k) ? obrigatorios[k] : f.campos.find(c => c.chave === k).obrigatorio);
    let grupo = null;
    const q = c => {
      let h = ''; if (c.grupo && c.grupo.item !== grupo) { grupo = c.grupo.item; h += '<h4 style="margin:10px 0 2px">' + E(c.grupo.nome) + '</h4>'; } else if (!c.grupo) grupo = null;
      const nm = 'prc-r-' + c.chave.replace(/\./g, '__'), k = E(c.chave);
      let inp;
      if (c.tipo === 'texto') inp = '<input type="text" data-r="' + k + '" style="width:260px"' + (c.mascara === 'cpf' ? ' placeholder="000.000.000-00" maxlength="14" data-mask="cpf"' : c.mascara === 'telefone' ? ' placeholder="(00) 00000-0000" maxlength="15" data-mask="telefone"' : '') + '>';
      else if (c.tipo === 'multipla') inp = c.opcoes.map(o => '<label style="margin-right:10px"><input type="checkbox" data-r="' + k + '" value="' + E(o) + '"> ' + E(o) + '</label>').join('');
      else if (c.tipo === 'unica') inp = c.opcoes.map(o => '<label style="margin-right:10px"><input type="radio" name="' + nm + '" data-r="' + k + '" value="' + E(o) + '"> ' + E(o) + '</label>').join('');
      else if (c.tipo === 'arquivo') inp = '<input type="file" data-r="' + k + '" accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg">';
      else if (c.tipo === 'data') inp = '<input type="date" data-r="' + k + '">';
      else if (c.tipo === 'mapa') inp = '<button class="cdt-b" data-rmapa="' + k + '">📍 Marcar no mapa</button> <span data-rv="' + k + '" class="cdt-cinza"></span>';
      else if (c.tipo === 'imovel') inp = '<button class="cdt-b" data-rimc="' + k + '">🖱 Escolher no mapa</button> <input type="text" data-rbusca="' + k + '" placeholder="ou pesquise a inscrição" style="width:180px"> <button class="cdt-b" data-rbus="' + k + '">Pesquisar</button> <span data-rv="' + k + '"></span><div data-rres="' + k + '"></div>';
      return h + '<div class="prc-q" data-q="' + k + '"><label>' + E(c.rotulo) + (ob(c.chave) ? ' <span class="prc-err">*</span>' : '') + '</label>' + inp + '<div class="prc-e" data-rerr="' + k + '"></div></div>';
    };
    const st = { mapa: {}, imovel: {} };
    el.innerHTML = '<div class="prc-cx prc-form" id="prc-prev"><b>' + E(f.nome) + '</b> <span class="cdt-cinza">(pré-visualização: nada é gravado)</span>' + f.campos.map(q).join('') +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-pconf">Conferir as respostas</button><button class="cdt-b" id="prc-pfim">Fechar</button></div><div id="prc-pvres"></div></div>';
    const sel = s => el.querySelector(s);
    el.querySelectorAll('[data-mask]').forEach(i => { i.oninput = () => { const d = i.value.replace(/\D/g, ''); i.value = i.dataset.mask === 'cpf' ? d.slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2')
      : d.slice(0, 11).replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d)(\d{4})$/, '$1-$2'); }; });
    el.querySelectorAll('[data-rmapa]').forEach(b => { b.onclick = () => this._clique('Clique no mapa para marcar a posição.', ll => { st.mapa[b.dataset.rmapa] = { lon: ll.lng, lat: ll.lat }; sel('[data-rv="' + b.dataset.rmapa + '"]').textContent = ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6); }); });
    const imovel = (k, l) => { st.imovel[k] = { lote_id: l.id }; sel('[data-rv="' + k + '"]').innerHTML = 'Lote nº ' + l.id + ' · inscrição <b>' + E(l.inscricao || '—') + '</b> · código ' + E(l.cod_lote || '—'); sel('[data-rres="' + k + '"]').innerHTML = ''; };
    el.querySelectorAll('[data-rimc]').forEach(b => { b.onclick = () => this._clique('Clique no lote do imóvel.', async ll => { try { imovel(b.dataset.rimc, await this._req('GET', '/lote-no-ponto?lon=' + ll.lng + '&lat=' + ll.lat)); } catch (e) { this._msg(e.message, true); } }); });
    el.querySelectorAll('[data-rbus]').forEach(b => { b.onclick = async () => {
      const k = b.dataset.rbus, t = sel('[data-rbusca="' + k + '"]').value.trim(), C = this._C();
      try {
        const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/busca?q=' + encodeURIComponent(t), { headers: C._cab() }), j = await r.json(); if (!r.ok) throw new Error(j.erro || 'erro ' + r.status);
        const ls = (j.lotes || []).slice(0, 8); sel('[data-rres="' + k + '"]').innerHTML = ls.length ? ls.map(l => '<button class="cdt-b" data-rlote="' + l.id + '">' + E(l.inscricao || l.cod_lote || l.id) + '</button>').join(' ') : '<span class="cdt-cinza">nenhum lote encontrado</span>';
        sel('[data-rres="' + k + '"]').querySelectorAll('[data-rlote]').forEach(x => { x.onclick = () => imovel(k, ls.find(l => l.id === +x.dataset.rlote)); });
      } catch (e) { this._msg(e.message, true); }
    }; });
    sel('#prc-pfim').onclick = () => { el.innerHTML = ''; };
    sel('#prc-pconf').onclick = async () => {
      const resp = {};
      f.campos.forEach(c => {
        const k = c.chave, ins = [...el.querySelectorAll('[data-r="' + CSS.escape(k) + '"]')];
        if (c.tipo === 'multipla') resp[k] = ins.filter(i => i.checked).map(i => i.value);
        else if (c.tipo === 'unica') { const i = ins.find(x => x.checked); if (i) resp[k] = i.value; }
        else if (c.tipo === 'arquivo') { const a = ins[0] && ins[0].files[0]; if (a) resp[k] = { nome: a.name, tipo: a.type, tamanho: a.size }; }
        else if (c.tipo === 'mapa') { if (st.mapa[k]) resp[k] = st.mapa[k]; }
        else if (c.tipo === 'imovel') { if (st.imovel[k]) resp[k] = st.imovel[k]; }
        else if (ins[0]) resp[k] = ins[0].value;
      });
      el.querySelectorAll('[data-rerr]').forEach(x => { x.textContent = ''; });
      try {
        const r = await this._req('POST', '/formulario/' + id + '/validar', { respostas: resp, obrigatorios: obrigatorios || undefined });
        Object.keys(r.erros).forEach(k => { const x = sel('[data-rerr="' + CSS.escape(k) + '"]'); if (x) x.textContent = r.erros[k]; });
        sel('#prc-pvres').innerHTML = r.ok ? '<div class="cdt-ok" id="prc-pvok">Respostas corretas: o formulário seria aceito.</div>' : '<div class="cdt-aviso" id="prc-pvnok">' + Object.keys(r.erros).length + ' resposta(s) com problema.</div>';
        this._msg(r.ok ? 'Respostas conferidas: nada foi gravado.' : 'Há respostas com problema.', !r.ok);
      } catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── fluxos ────────────────────────────────────────────────────────────── */
  _abaFluxos() {
    const s = this._s, el = this._corpo(), E = x => this.esc(x);
    return this._req('GET', '/fluxos').then(r => {
      s.fluxos = r.itens;
      el.innerHTML = '<div class="prc-cx"><b>Fluxos de trabalho</b>' + (r.itens.length ? '<table class="prc-t" id="prc-tab-fl"><thead><tr><th>Fluxo</th><th>Categoria</th><th>Situação</th><th>Atualizado</th><th></th></tr></thead><tbody>' + r.itens.map(f => '<tr><td>' + E(f.nome) +
          '</td><td>' + E(f.categoria || '—') + '</td><td>' + (f.versao_ativa ? '<b style="color:#1f6f43">ativo (versão ' + f.versao_ativa + ')</b>' : f.versoes ? 'desativado' : 'rascunho') + '</td><td>' + new Date(f.atualizado_em).toLocaleString('pt-BR') +
          '</td><td><button class="cdt-b" data-flab="' + f.id + '">' + (s.adm ? 'Abrir no editor' : 'Ver') + '</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum fluxo cadastrado.</div>') +
        (s.adm ? '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-flnovo">＋ Novo fluxo</button></div>' : '') + '</div><div id="prc-fled"></div>';
      if (el.querySelector('#prc-flnovo')) el.querySelector('#prc-flnovo').onclick = () => this._editor(null);
      el.querySelectorAll('[data-flab]').forEach(b => { b.onclick = async () => { try { await this._editor(await this._req('GET', '/fluxo/' + b.dataset.flab)); } catch (e) { this._msg(e.message, true); } }; });
    }).catch(e => this._msg(e.message, true));
  },
  XML_INICIAL: '<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definicoes_1" targetNamespace="https://cidades-acolhedoras.vercel.app/bpmn">' +
    '<bpmn:process id="Processo_1" isExecutable="false"><bpmn:startEvent id="Inicio" name="Solicitação recebida"><bpmn:outgoing>Ligacao_1</bpmn:outgoing></bpmn:startEvent>' +
    '<bpmn:userTask id="Analise" name="Análise"><bpmn:incoming>Ligacao_1</bpmn:incoming><bpmn:outgoing>Ligacao_2</bpmn:outgoing></bpmn:userTask>' +
    '<bpmn:exclusiveGateway id="Parecer" name="Parecer"><bpmn:incoming>Ligacao_2</bpmn:incoming><bpmn:outgoing>Ligacao_3</bpmn:outgoing><bpmn:outgoing>Ligacao_4</bpmn:outgoing></bpmn:exclusiveGateway>' +
    '<bpmn:endEvent id="Deferido" name="Deferido"><bpmn:incoming>Ligacao_3</bpmn:incoming></bpmn:endEvent><bpmn:endEvent id="Indeferido" name="Indeferido"><bpmn:incoming>Ligacao_4</bpmn:incoming></bpmn:endEvent>' +
    '<bpmn:sequenceFlow id="Ligacao_1" sourceRef="Inicio" targetRef="Analise"/><bpmn:sequenceFlow id="Ligacao_2" sourceRef="Analise" targetRef="Parecer"/>' +
    '<bpmn:sequenceFlow id="Ligacao_3" name="favorável" sourceRef="Parecer" targetRef="Deferido"/><bpmn:sequenceFlow id="Ligacao_4" name="desfavorável" sourceRef="Parecer" targetRef="Indeferido"/></bpmn:process>' +
    '<bpmndi:BPMNDiagram id="Diagrama_1"><bpmndi:BPMNPlane id="Plano_1" bpmnElement="Processo_1">' +
    '<bpmndi:BPMNShape id="Inicio_di" bpmnElement="Inicio"><dc:Bounds x="152" y="200" width="36" height="36"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNShape id="Analise_di" bpmnElement="Analise"><dc:Bounds x="250" y="178" width="100" height="80"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNShape id="Parecer_di" bpmnElement="Parecer" isMarkerVisible="true"><dc:Bounds x="415" y="193" width="50" height="50"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNShape id="Deferido_di" bpmnElement="Deferido"><dc:Bounds x="542" y="130" width="36" height="36"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNShape id="Indeferido_di" bpmnElement="Indeferido"><dc:Bounds x="542" y="270" width="36" height="36"/></bpmndi:BPMNShape>' +
    '<bpmndi:BPMNEdge id="Ligacao_1_di" bpmnElement="Ligacao_1"><di:waypoint x="188" y="218"/><di:waypoint x="250" y="218"/></bpmndi:BPMNEdge>' +
    '<bpmndi:BPMNEdge id="Ligacao_2_di" bpmnElement="Ligacao_2"><di:waypoint x="350" y="218"/><di:waypoint x="415" y="218"/></bpmndi:BPMNEdge>' +
    '<bpmndi:BPMNEdge id="Ligacao_3_di" bpmnElement="Ligacao_3"><di:waypoint x="440" y="193"/><di:waypoint x="440" y="148"/><di:waypoint x="542" y="148"/></bpmndi:BPMNEdge>' +
    '<bpmndi:BPMNEdge id="Ligacao_4_di" bpmnElement="Ligacao_4"><di:waypoint x="440" y="243"/><di:waypoint x="440" y="288"/><di:waypoint x="542" y="288"/></bpmndi:BPMNEdge>' +
    '</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>',
  async _editor(f) {
    if (!(await this._soltarFluxo())) return;
    const s = this._s, el = document.getElementById('prc-fled'), E = x => this.esc(x), adm = s.adm;
    const o = f || { id: null, nome: '', descricao: '', categoria_id: null, perfis: ['usuario'], xml: null, propriedades: { Deferido: { resultado: 'deferido' }, Indeferido: { resultado: 'indeferido' } }, versao_ativa: null, versoes: [] };
    this._fl = { id: o.id, props: JSON.parse(JSON.stringify(o.propriedades || {})), sel: null };
    const P = s.cfg.perfis;
    el.innerHTML = '<div class="prc-cx" id="prc-flf"><div class="prc-lin"><label>Nome <input type="text" id="prc-flnome" style="width:280px" value="' + E(o.nome) + '"' + (adm ? '' : ' readonly') + '></label>' +
      '<label>Categoria <select id="prc-flcat"' + (adm ? '' : ' disabled') + '><option value="">—</option>' + s.categorias.map(c => '<option value="' + c.id + '"' + (o.categoria_id === c.id ? ' selected' : '') + '>' + (c.pai_id ? '↳ ' : '') + E(c.nome) + '</option>').join('') + '</select></label>' +
      '<span>' + (o.versao_ativa ? '<b style="color:#1f6f43" id="prc-flsit">ativo — versão ' + o.versao_ativa + '</b>' : '<span id="prc-flsit">' + (o.versoes.length ? 'desativado' : 'rascunho') + '</span>') + '</span></div>' +
      '<div class="prc-lin"><label>Descrição <input type="text" id="prc-fldesc" style="width:520px" value="' + E(o.descricao || '') + '"' + (adm ? '' : ' readonly') + '></label></div>' +
      '<div class="prc-lin">Perfis com acesso: ' + Object.keys(P).map(k => '<label><input type="checkbox" data-flperf="' + k + '"' + (o.perfis.includes(k) ? ' checked' : '') + (adm ? '' : ' disabled') + '> ' + E(P[k]) + '</label>').join(' ') + '</div>' +
      '<div class="prc-ed"><div id="prc-canvas"></div><div id="prc-props"><div class="cdt-nota">Clique num elemento do desenho para ver e mudar as propriedades dele.</div></div></div>' +
      '<div class="prc-lin">' + (adm ? '<button class="cdt-b cdt-pri" id="prc-flgrav">Gravar rascunho</button><button class="cdt-b" id="prc-fltentar" hidden>Tentar agora</button><button class="cdt-b" id="prc-flativ">Ativar</button>' + (o.versao_ativa ? '<button class="cdt-b" id="prc-fldesat">Desativar</button>' : '') +
        '<label class="cdt-b" style="cursor:pointer">Importar .bpmn <input type="file" id="prc-flimp" accept=".bpmn,.xml" hidden></label>' : '') + '<button class="cdt-b" id="prc-flbaixa">Baixar .bpmn</button>' +
        (adm && o.id ? '<button class="cdt-b" id="prc-flex">Excluir</button>' : '') + '<button class="cdt-b" id="prc-flno">Fechar o editor</button></div>' +
      (adm ? '<div class="sa-estado" id="prc-flest" role="status" aria-live="polite">' + (o.id ? '' : 'O fluxo novo é criado no botão “Gravar rascunho”; depois disso cada mudança no rascunho grava sozinha.') + '</div>' : '') +
      (o.versoes.length ? '<div class="cdt-cinza" id="prc-flvers">Versões ativadas: ' + o.versoes.map(v => 'nº ' + v.versao + ' em ' + new Date(v.ativado_em).toLocaleString('pt-BR') + ' por ' + E(v.ativado_por_email || '')).join(' · ') + '</div>' : '') +
      '<div id="prc-flconf"></div></div>';
    try { await this._bpmnJs(); } catch (e) { return this._msg(e.message, true); }
    this._destruir();
    this._modeler = new window.BpmnJS({ container: '#prc-canvas' });
    try { await this._modeler.importXML(o.xml || this.XML_INICIAL); } catch (e) { return this._msg('Não foi possível abrir o desenho: ' + e.message, true); }
    this._modeler.get('canvas').zoom('fit-viewport', 'auto');
    Object.keys(this._fl.props).forEach(id => { if (this._fl.props[id].cor) this._pintar(id, this._fl.props[id].cor); });
    this._modeler.on('selection.changed', e => this._painel(e.newSelection.length === 1 ? e.newSelection[0] : null));
    if (o.conferencia) this._conferencia(o.conferencia);
    const sel = x => el.querySelector(x);
    sel('#prc-flno').onclick = async () => { const a = this._flAuto; if (!(await this._soltarFluxo())) return; if (a && a.gravou) return this._aba('fluxos'); this._destruir(); el.innerHTML = ''; };   // gravou: a lista mostra o rascunho novo
    sel('#prc-flbaixa').onclick = async () => { const { xml } = await this._modeler.saveXML({ format: true }), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
      a.download = (sel('#prc-flnome').value.trim() || 'fluxo').replace(/[^\p{L}\p{N}._-]+/gu, '_') + '.bpmn'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };
    if (!adm) return;
    if (o.id) this._autoFluxo(o.id);
    // F008: cada mudança no desenho (comando do editor), nos dados do fluxo e no painel do elemento grava o rascunho sozinha.
    // Só o rascunho: a versão ativa (a que as solicitações usam) só muda no botão Ativar.
    this._modeler.on('commandStack.changed', () => this._mudouFluxo());
    sel('#prc-flf').addEventListener('change', e => { const t = e.target; if (t.closest('#prc-props, #prc-flconf') || t.id === 'prc-flimp' || !t.closest('.prc-lin')) return; this._mudouFluxo(); });
    sel('#prc-flgrav').onclick = () => this._gravar();
    sel('#prc-flativ').onclick = async () => { const id = await this._gravar(); if (!id) return;
      try { const r = await this._req('POST', '/fluxo/' + id + '/ativar'); await this._aba('fluxos'); await this._editor(await this._req('GET', '/fluxo/' + id)); this._msg('Fluxo ativado: versão ' + r.versao + '.'); }
      catch (e) { if (e.dados && e.dados.conferencia) this._conferencia(e.dados.conferencia); this._msg(e.message, true); } };
    if (sel('#prc-fldesat')) sel('#prc-fldesat').onclick = async () => { if (!(await this._soltarFluxo())) return; try { await this._req('POST', '/fluxo/' + o.id + '/desativar'); await this._aba('fluxos'); await this._editor(await this._req('GET', '/fluxo/' + o.id)); this._msg('Fluxo desativado.'); } catch (e) { this._msg(e.message, true); } };
    sel('#prc-flimp').onchange = async e => { const a = e.target.files[0]; if (!a) return;
      try { await this._modeler.importXML(await a.text()); this._modeler.get('canvas').zoom('fit-viewport', 'auto');
        this._msg('Arquivo ' + a.name + ' importado' + (this._fl.id ? '.' : '; grave o rascunho para guardar.')); this._mudouFluxo(); } catch (x) { this._msg('Arquivo BPMN inválido: ' + x.message, true); }
      e.target.value = ''; };
    if (sel('#prc-flex')) sel('#prc-flex').onclick = () => {
      const cx = sel('#prc-flconf'); cx.innerHTML = '<div class="prc-cx" id="prc-flxcx"><b>Excluir o fluxo</b><div class="cdt-nota">Sai da lista e deixa de valer; as versões ficam guardadas com quem excluiu e o motivo.</div>' +
        '<div class="prc-lin"><label>Motivo <input type="text" id="prc-flxmot" maxlength="500" style="width:320px"></label><button class="cdt-b cdt-pri" id="prc-flxok">Excluir</button><button class="cdt-b" id="prc-flxno">Cancelar</button></div></div>';
      cx.querySelector('#prc-flxno').onclick = () => { cx.innerHTML = ''; };
      cx.querySelector('#prc-flxok').onclick = async () => { try { await this._req('DELETE', '/fluxo/' + o.id, { motivo: cx.querySelector('#prc-flxmot').value }); await this._aba('fluxos'); this._msg('Fluxo excluído.'); } catch (x) { this._msg(x.message, true); } };
    };
  },
  /** modelo (lista de elementos e ligações) a partir do desenho */
  _modelo() {
    const nos = [], ligacoes = [];
    this._modeler.get('elementRegistry').getAll().forEach(el => {
      const bo = el.businessObject, t = el.type; if (!bo || el.type === 'label') return;
      const timer = (bo.eventDefinitions || []).find(d => d.$type === 'bpmn:TimerEventDefinition');
      if (t === 'bpmn:SequenceFlow') return ligacoes.push({ id: bo.id, de: bo.sourceRef && bo.sourceRef.id, para: bo.targetRef && bo.targetRef.id, nome: bo.name || null });
      let tipo = null;
      if (t === 'bpmn:StartEvent') tipo = 'inicio'; else if (t === 'bpmn:EndEvent') tipo = 'fim'; else if (/Task$/.test(t)) tipo = 'tarefa'; else if (/Gateway$/.test(t)) tipo = 'decisao';
      else if ((t === 'bpmn:BoundaryEvent' || t === 'bpmn:IntermediateCatchEvent') && timer) tipo = 'temporizador';
      else if (/Event$/.test(t)) tipo = 'outro';
      if (!tipo) return;
      nos.push({ id: bo.id, tipo, nome: bo.name || null, bpmn: t, anexo_a: t === 'bpmn:BoundaryEvent' && bo.attachedToRef ? bo.attachedToRef.id : null, duracao: timer && timer.timeDuration ? timer.timeDuration.body : null });
    });
    return { nos, ligacoes };
  },
  /** o rascunho como está no editor (desenho, dados do fluxo e propriedades), ou null */
  async _corpoFluxo() {
    const el = document.getElementById('prc-fled'), sel = x => el && el.querySelector(x); if (!sel('#prc-flnome') || !this._modeler) return null;
    let xml; try { xml = (await this._modeler.saveXML({ format: true })).xml; } catch (e) { this._msg(e.message, true); return null; }
    return { nome: sel('#prc-flnome').value, descricao: sel('#prc-fldesc').value, categoria_id: sel('#prc-flcat').value || null, perfis: [...el.querySelectorAll('[data-flperf]')].filter(x => x.checked).map(x => x.dataset.flperf),
      xml, modelo: this._modelo(), propriedades: JSON.parse(JSON.stringify(this._fl.props)) };
  },
  /** "Gravar rascunho" (fluxo novo: cria) / "Gravar agora" (fluxo cadastrado: grava já, na fila do salvamento automático); devolve o id */
  async _gravar() {
    const corpo = await this._corpoFluxo(); if (!corpo) return null;
    const a = this._flAuto, fim = c => { this._conferencia(c); this._msg('Rascunho gravado' + (c.erros.length ? ', com ' + c.erros.length + ' erro(s) a corrigir antes de ativar.' : '.')); };
    if (a && a.id === this._fl.id) {
      a.seq++; a.sv.mudou(corpo); a.pintar('salvando', {});
      const r = await a.sv.concluir();
      if (r.estado !== 'salvo') { this._msg('O rascunho não foi gravado: ' + ((r.info && r.info.mensagem) || 'tente de novo') + '.', true); return null; }
      if (r.info && r.info.resposta) fim(r.info.resposta.conferencia);
      return a.id;
    }
    try {
      const r = await this._req('POST', '/fluxos', corpo);
      this._fl.id = r.id; fim(r.conferencia); this._autoFluxo(r.id);
      return r.id;
    } catch (e) { this._msg(e.message, true); return null; }
  },
  /** salvamento automático do rascunho de um fluxo cadastrado (F008): uma gravação por vez, sempre a versão mais nova */
  _autoFluxo(id) {
    SalvamentoAutomatico.estilo();
    const est = document.getElementById('prc-flest'), tentar = document.getElementById('prc-fltentar'), bt = document.getElementById('prc-flgrav');
    if (bt) { bt.textContent = 'Gravar agora'; bt.classList.remove('cdt-pri'); bt.title = 'Cada mudança no rascunho já grava sozinha; este botão grava na hora o que faltar'; }
    const a = { id, seq: 0, cap: null, forcar: false };
    a.pintar = (e, info, extra) => {
      const t = SalvamentoAutomatico.texto(e, info);
      if (est) { est.textContent = t.texto + (extra || ''); est.title = est.textContent; est.classList.remove('ok', 'erro'); if (t.classe) est.classList.add(t.classe); est.dataset.estado = e; }
      if (tentar) tentar.hidden = !t.tentar;
    };
    a.sv = SalvamentoAutomatico.criar({ salvar: corpo => this._req('PUT', '/fluxo/' + id, corpo), aoEstado: (e, info) => {
      let extra = '';
      const c = e === 'salvo' && info.resposta && info.resposta.conferencia;
      if (c) {
        extra = c.erros.length ? ' Rascunho com ' + c.erros.length + ' erro(s) a corrigir antes de ativar.' : ' Sem erros: o fluxo pode ser ativado.';
        // a conferência só troca o que está embaixo do editor quando lá está a conferência (não a pré-visualização nem a exclusão)
        const cx = document.getElementById('prc-flconf'); if (this._flAuto === a && cx && (!cx.firstElementChild || cx.querySelector('#prc-flconfcx'))) this._conferencia(c);
      }
      if (e === 'salvo') a.gravou = true;
      a.pintar(e, info, extra);
    } });
    if (tentar) tentar.onclick = () => a.sv.agora();
    this._flAuto = a;
  },
  /** houve mudança no editor: guarda o rascunho como está agora e manda gravar (só no fluxo já cadastrado) */
  _mudouFluxo() {
    const a = this._flAuto; if (!a || a.id !== this._fl.id) return;
    const n = ++a.seq;
    a.pintar('salvando', {});
    a.cap = this._corpoFluxo().then(corpo => { if (!corpo) { if (n === a.seq) a.pintar('', {}); return; } if (n === a.seq && !a.parado) a.sv.mudou(corpo); });
    return a.cap;
  },
  /** antes de sair do editor (outra aba, outro fluxo, fechar, desativar): grava o que falta; se não der, avisa e só sai no segundo clique */
  async _soltarFluxo() {
    const a = this._flAuto; if (!a) return true;
    if (a.cap) await a.cap;
    if (a.sv.pendente()) {
      const r = await a.sv.concluir();
      if (r.estado === 'erro' && !a.forcar) { a.forcar = true; this._msg('O rascunho do fluxo não foi gravado (' + ((r.info && r.info.mensagem) || 'erro') + '). Clique de novo para sair sem gravar o que falta.', true); return false; }
    }
    a.parado = true; a.sv.parar(); if (this._flAuto === a) this._flAuto = null;
    return true;
  },
  _conferencia(c) {
    const el = document.getElementById('prc-flconf'), E = x => this.esc(x); if (!el) return;
    el.innerHTML = '<div class="prc-cx" id="prc-flconfcx"><b>Conferência do fluxo</b>' + (c.erros.length ? '<ul>' + c.erros.map(x => '<li class="prc-err">' + E(x) + '</li>').join('') + '</ul>' : '<div class="cdt-ok" id="prc-flsemerro">Sem erros: o fluxo pode ser ativado.</div>') +
      (c.avisos.length ? '<ul>' + c.avisos.map(x => '<li class="prc-av">' + E(x) + '</li>').join('') + '</ul>' : '') + '</div>';
  },
  _clara(cor) { const n = parseInt(cor.slice(1), 16), m = v => Math.round(v + (255 - v) * 0.82); return '#' + [m(n >> 16 & 255), m(n >> 8 & 255), m(n & 255)].map(v => v.toString(16).padStart(2, '0')).join(''); },
  _pintar(id, cor) { const el = this._modeler.get('elementRegistry').get(id); if (el) this._modeler.get('modeling').setColor(el, cor ? { stroke: cor, fill: this._clara(cor) } : { stroke: null, fill: null }); },
  /** painel do elemento escolhido */
  async _painel(elem) {
    const box = document.getElementById('prc-props'), E = x => this.esc(x), s = this._s, adm = s.adm; if (!box) return;
    if (this._flAplicar) { const ap = this._flAplicar; this._flAplicar = null; try { ap(); } catch (_) {} }
    this._fl.sel = elem;
    if (!elem || elem.type === 'label' || !elem.businessObject || elem.type === 'bpmn:Process') { box.innerHTML = '<div class="cdt-nota">Clique num elemento do desenho para ver e mudar as propriedades dele.</div>'; return; }
    const bo = elem.businessObject, t = elem.type, id = bo.id, ro = adm ? '' : ' disabled';
    let p = this._fl.props[id] || {};
    const timer = (bo.eventDefinitions || []).find(d => d.$type === 'bpmn:TimerEventDefinition'), tarefa = /Task$/.test(t), usuario = t === 'bpmn:UserTask';
    const dur = (pref, d) => ['meses', 'dias', 'horas', 'minutos'].map(k => '<label style="display:inline-block;margin-right:6px">' + k + ' <input type="text" data-' + pref + '="' + k + '" style="width:38px" value="' + (d && d[k] ? d[k] : '') + '"' + ro + '></label>').join('');
    let h = '<b>' + E(t.replace('bpmn:', '')) + '</b> <span class="cdt-cinza">' + E(id) + '</span>';
    if (t !== 'bpmn:SequenceFlow') h += '<label>Nome <input type="text" id="prc-pnome" style="width:100%" value="' + E(bo.name || '') + '"' + ro + '></label>';
    if (tarefa || /Gateway$/.test(t) || /Event$/.test(t)) h += '<label>Cor <input type="color" id="prc-pcor" value="' + E(p.cor || '#257de0') + '"' + ro + '> <label style="display:inline"><input type="checkbox" id="prc-psemcor"' + (p.cor ? '' : ' checked') + ro + '> sem cor</label></label>';
    if (tarefa) {
      h += '<label>Equipe que atua nesta etapa <select id="prc-peq"' + ro + '><option value="">—</option>' + s.equipes.map(q => '<option value="' + q.id + '"' + (Number(p.equipe_id) === q.id ? ' selected' : '') + '>' + E(q.nome) + '</option>').join('') + '</select></label>' +
        '<label>Quem mais vê esta fase (e-mails, um por linha)<textarea id="prc-pvis" rows="2" style="width:100%"' + ro + '>' + E((p.visualizadores || []).join('\n')) + '</textarea></label>';
      if (usuario) h += '<div><b>Tempo médio da etapa</b><br>' + dur('ptm', p.tempo_medio) + '</div>';
      h += '<label>Formulário <select id="prc-pform"' + ro + '><option value="">—</option>' + s.formularios.map(f => '<option value="' + f.id + '"' + (Number(p.formulario_id) === f.id ? ' selected' : '') + '>' + E(f.nome) + '</option>').join('') + '</select></label><div id="prc-pobr"></div>' +
        (adm ? '<div class="prc-lin"><button class="cdt-b" id="prc-ptimer">＋ Temporizador nesta tarefa</button></div>' : '');
    }
    if (timer) { const d = this._iso(timer.timeDuration && timer.timeDuration.body); h += '<div><b>Temporizador</b>: depois de<br>' + dur('ptd', d) + '<div class="cdt-cinza">o processo vai sozinho para a fase ligada à saída deste evento</div></div>'; }
    if (t === 'bpmn:EndEvent') h += '<label>Encerramento <select id="prc-pres"' + ro + '><option value="">—</option><option value="deferido"' + (p.resultado === 'deferido' ? ' selected' : '') + '>Deferido</option><option value="indeferido"' + (p.resultado === 'indeferido' ? ' selected' : '') + '>Indeferido</option></select></label>';
    if (adm) h += '<div class="cdt-cinza" style="margin-top:6px">Cada mudança vale na hora' + (this._fl.id ? ' e o rascunho grava sozinho.' : '; grave o rascunho para guardar.') + '</div>';
    box.innerHTML = h;
    const sel = x => box.querySelector(x);
    const obrig = async () => {
      const fid = sel('#prc-pform') && sel('#prc-pform').value, ob = sel('#prc-pobr'); if (!ob) return; if (!fid) { ob.innerHTML = ''; return; }
      try { const f = await this._req('GET', '/formulario/' + fid), cur = Number(p.formulario_id) === Number(fid) ? p.obrigatorios || {} : {};
        ob.innerHTML = '<div class="cdt-cinza">Obrigatório nesta etapa:</div>' + f.campos.map(c => '<label style="margin:2px 0"><input type="checkbox" data-pobr="' + E(c.chave) + '"' + ((Object.prototype.hasOwnProperty.call(cur, c.chave) ? cur[c.chave] : c.obrigatorio) ? ' checked' : '') + ro + '> ' + E(c.rotulo) + '</label>').join('') +
          '<div class="prc-lin"><button class="cdt-b" id="prc-pprev">Pré-visualizar nesta etapa</button></div>';
        sel('#prc-pprev').onclick = () => { const o = {}; box.querySelectorAll('[data-pobr]').forEach(x => { o[x.dataset.pobr] = x.checked; }); this._previa(+fid, o, document.getElementById('prc-flconf')); };
        ob.dataset.padrao = JSON.stringify(Object.fromEntries(f.campos.map(c => [c.chave, !!c.obrigatorio])));
      } catch (e) { ob.innerHTML = '<span class="prc-err">' + E(e.message) + '</span>'; }
    };
    box.onchange = null;
    if (sel('#prc-pform')) { sel('#prc-pform').onchange = adm ? async () => { await obrig(); aplicar(); } : obrig; await obrig(); }
    if (!adm) return;
    if (sel('#prc-ptimer')) sel('#prc-ptimer').onclick = () => {
      const ef = this._modeler.get('elementFactory'), md = this._modeler.get('modeling');
      const sh = ef.createShape({ type: 'bpmn:BoundaryEvent', eventDefinitionType: 'bpmn:TimerEventDefinition' });
      const novo = md.createShape(sh, { x: elem.x + elem.width - 10, y: elem.y + elem.height }, elem, { attach: true });
      this._modeler.get('selection').select(novo); this._msg('Temporizador criado: informe a duração e ligue a saída dele à fase de destino.');
    };
    // F008: a mudança vale na hora (antes havia o botão Aplicar); no fluxo cadastrado o rascunho grava sozinho
    const mod = this._modeler, aplicar = () => {
      if (this._modeler !== mod || !mod.get('elementRegistry').get(id)) return;      // outro desenho aberto, ou o elemento saiu do desenho
      const md = this._modeler.get('modeling'), np = Object.assign({}, p), num = (pref) => { const o = {}; box.querySelectorAll('[data-' + pref + ']').forEach(x => { o[x.dataset[pref]] = x.value.trim() === '' ? 0 : Number(x.value); }); return o; };
      let mudou = false;
      if (sel('#prc-pnome') && sel('#prc-pnome').value !== (bo.name || '')) { md.updateLabel(elem, sel('#prc-pnome').value); mudou = true; }
      if (sel('#prc-pcor')) { if (sel('#prc-psemcor').checked) delete np.cor; else np.cor = sel('#prc-pcor').value; if ((np.cor || null) !== (p.cor || null)) { this._pintar(id, np.cor || null); mudou = true; } }
      if (sel('#prc-peq')) { if (sel('#prc-peq').value) np.equipe_id = Number(sel('#prc-peq').value); else delete np.equipe_id;
        const v = sel('#prc-pvis').value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean); if (v.length) np.visualizadores = v; else delete np.visualizadores; }
      if (box.querySelector('[data-ptm]')) { const d = num('ptm'); if (Object.values(d).some(x => x > 0)) np.tempo_medio = d; else delete np.tempo_medio; }
      if (sel('#prc-pform')) {
        if (sel('#prc-pform').value) { np.formulario_id = Number(sel('#prc-pform').value); const pad = JSON.parse(sel('#prc-pobr').dataset.padrao || '{}'), ob = {};
          box.querySelectorAll('[data-pobr]').forEach(x => { if (x.checked !== pad[x.dataset.pobr]) ob[x.dataset.pobr] = x.checked; }); if (Object.keys(ob).length) np.obrigatorios = ob; else delete np.obrigatorios; }
        else { delete np.formulario_id; delete np.obrigatorios; }
      }
      if (timer && box.querySelector('[data-ptd]')) {
        const iso = this._paraIso(num('ptd')), moddle = this._modeler.get('moddle');
        if ((iso || null) !== ((timer.timeDuration && timer.timeDuration.body) || null)) { md.updateModdleProperties(elem, timer, { timeDuration: iso ? moddle.create('bpmn:FormalExpression', { body: iso }) : undefined }); mudou = true; }
      }
      if (sel('#prc-pres')) { if (sel('#prc-pres').value) np.resultado = sel('#prc-pres').value; else delete np.resultado; }
      const props = JSON.stringify(np) !== JSON.stringify(p);
      if (Object.keys(np).length) this._fl.props[id] = np; else delete this._fl.props[id];
      p = np;
      if (props && this._fl.id) this._mudouFluxo();         // nome, cor e temporizador passam pelo editor e já avisam a mudança
      if ((props || mudou) && !this._fl.id) this._msg('Propriedades de ' + (bo.name || id) + ' aplicadas; grave o rascunho para guardar.');
    };
    box.onchange = e => { if (e.target.id === 'prc-pform') return; if (e.target.id === 'prc-pcor' && sel('#prc-psemcor')) sel('#prc-psemcor').checked = false; aplicar(); };
    this._flAplicar = aplicar;
  },
  _paraIso(d) { const o = d || {}; if (!['meses', 'dias', 'horas', 'minutos'].some(k => o[k] > 0)) return null; const a = (o.meses ? o.meses + 'M' : '') + (o.dias ? o.dias + 'D' : ''), b = (o.horas ? o.horas + 'H' : '') + (o.minutos ? o.minutos + 'M' : ''); return 'P' + a + (b ? 'T' + b : ''); },
  _iso(s) { const m = /^P(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(String(s || '')); return m ? { meses: +(m[1] || 0), dias: +(m[2] || 0), horas: +(m[3] || 0), minutos: +(m[4] || 0) } : null; },

  /* ── mapa: clique ──────────────────────────────────────────────────────── */
  _fimMapa() {
    const C = this._C(), m = this._m(); if (this._onClique && m) m.off('click', this._onClique); this._onClique = null;
    if (C) C._captura = null; if (m) m.getContainer().style.cursor = '';
    const b = document.getElementById('prc-barra'); if (b) b.remove();
  },
  _clique(dica, feito) {
    const C = this._C(), m = this._m(); this._fimMapa(); this._ocultar(true); C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const b = document.createElement('div'); b.id = 'prc-barra'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>' + this.esc(dica) + '</b> <button class="cdt-b" id="prc-cx">Cancelar</button>'; (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    this._onClique = e => { const ll = e.latlng; this._fimMapa(); setTimeout(() => m.closePopup(), 0); this._ocultar(false); feito(ll); };
    m.once('click', this._onClique);
    b.querySelector('#prc-cx').onclick = () => { this._fimMapa(); this._ocultar(false); };
  },
};

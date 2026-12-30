/**
 * SGA — Social e habitacional (F184: Nova Prata NP23) · servidor: server/routes/habitacao.js
 *
 * Famílias (responsável, composição, endereço), índice de vulnerabilidade com os critérios do município, inscrições em programas (de candidato a mutuário, com o contrato
 * e a unidade), ocorrências e gráficos. Só o administrador e os técnicos responsáveis abrem, e o servidor registra a consulta da lista, da ficha e do mapa. Por isso o mapa
 * só é ligado a pedido e não mostra nomes. O clique e a barra no mapa são os do cadastro rural.
 */
window.HabitacaoCadastro = {
  _d: null, _f: {}, _pag: 1, _camada: null, _legenda: null, _mapaCam: null,
  COR_SEM: '#8a8a8a', COR_ANTIGA: '#5b5b5b', COR_UNIDADE: '#6a3d9a', TIPOS: ['Atendimento', 'Atraso de prestação', 'Denúncia', 'Entrega das chaves', 'Entrega de documentos', 'Visita domiciliar', 'Vistoria do imóvel'],
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _data(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : ''; },
  _n(v, c) { return Number(v).toLocaleString('pt-BR', c == null ? undefined : { minimumFractionDigits: c, maximumFractionDigits: c }); },
  async _req(metodo, caminho, corpo, base) {
    const C = this._C(); let r;
    try { r = await fetch(C._API + (base || '/api/habitacao/') + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('hab-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _css() {
    if (document.getElementById('hab-css')) return;
    const s = document.createElement('style'); s.id = 'hab-css';
    s.textContent = window.CadastroMapa.escopo('#hab-modal', ['.hab-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}', '.hab-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.hab-rol{overflow:auto}', '.hab-aba.on{background:#1f6f43;color:#fff}',
      'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}', 'h4{margin:12px 0 4px;font-size:13.5px}', 'label{display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap}',
      'select,input[type=text],input[type=date],textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%;box-sizing:border-box}', '.hab-bar{display:grid;grid-template-columns:minmax(90px,34%) 1fr;gap:8px;align-items:center;margin:3px 0;font-size:12.5px}', '.hab-bar i{display:inline-block;height:14px;border-radius:0 4px 4px 0;vertical-align:middle;margin-right:6px;min-width:2px}',
      '.hab-gr{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 24px}']) + '.hab-cor{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:5px;vertical-align:-1px;border:1px solid rgba(0,0,0,.35)}' +
      '.hab-leg{background:#fff;color:#222;padding:8px 10px;border-radius:6px;font:12px/1.5 system-ui,sans-serif;max-width:240px;box-shadow:0 1px 5px rgba(0,0,0,.4)}';
    document.head.appendChild(s);
  },
  _corFaixa(x) { if (x.avaliacao === 'sem') return this.COR_SEM; if (x.avaliacao === 'antiga') return this.COR_ANTIGA; const f = this._d.criterios && this._d.criterios.definicao.faixas.find(k => k.nome === (x.faixa || x.nome)); return f ? f.cor : this.COR_SEM; },
  _nomeFaixa(x) { return x.avaliacao === 'sem' ? 'Sem avaliação' : x.avaliacao === 'antiga' ? 'Avaliada com critérios anteriores' : x.faixa || x.nome; },
  _bola(x) { return '<span class="hab-cor" style="background:' + this.esc(this._corFaixa(x)) + '"></span>'; },
  _op(l, v) { return l.map(([k, t]) => '<option value="' + this.esc(k) + '"' + (String(v == null ? '' : v) === String(k) ? ' selected' : '') + '>' + this.esc(t) + '</option>').join(''); },
  _txt(k, r, n, w, v, x) { return '<label>' + r + ' <input type="text" data-c="' + k + '" maxlength="' + n + '" style="width:' + w + 'px" autocomplete="off" value="' + this.esc(v == null ? '' : v) + '"' + (x || '') + '></label>'; },
  _dt(k, r, v) { return '<label>' + r + ' <input type="date" data-c="' + k + '" max="' + this._d.hoje + '" value="' + this.esc(v || '') + '"></label>'; },
  _ler(el) { const c = {}; el.querySelectorAll('[data-c]').forEach(i => { c[i.dataset.c] = i.type === 'checkbox' ? i.checked : i.value.trim(); }); return c; },
  async _grava(b, fazer) { b.disabled = true; try { await fazer(); } catch (e) { this._msg(e.message, true); b.disabled = false; } },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(familia) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para abrir o módulo social e habitacional.', true);
    this._css(); if (this._ibge !== C._ibge) { this.tirar(); this._f = {}; this._pag = 1; this._ibge = C._ibge; }
    try { this._d = await this._req('GET', ''); } catch (e) { return C._status('Social e habitacional: ' + e.message + '.', true); }
    this._fimMapa(); let d = document.getElementById('hab-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'hab-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Social e habitacional</b><span style="flex:1"></span><button class="cdt-b" id="hab-fechar">Fechar</button></div><div class="cdt-folha"><div class="hab-lin" id="hab-abas">' + [['familias', 'Famílias'], ['graficos', 'Gráficos'], ['programas', 'Programas'], ['indice', 'Índice de vulnerabilidade']].map(([k, t]) => '<button class="cdt-b hab-aba" data-aba="' + k + '">' + t + '</button>').join('') +
      '</div><div id="hab-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="hab-corpo"></div></div></div>';
    d.querySelector('#hab-fechar').onclick = () => this.fechar(); d.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
    return familia ? this._ficha(familia) : this._aba('familias');
  },
  fechar() { const d = document.getElementById('hab-modal'); if (d) d.remove(); this._fimMapa(); },
  _ocultar(on) { const d = document.getElementById('hab-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _el() { return document.getElementById('hab-corpo'); },
  async _recarrega() { this._d = await this._req('GET', ''); },
  _aba(k, aviso) {
    document.querySelectorAll('#hab-abas [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === k)); this._msg(aviso || ''); this._vez = (this._vez || 0) + 1;
    return { familias: () => this._familias(), graficos: () => this._graficos(), programas: () => this._programas(), indice: () => this._indice() }[k]();
  },
  _motivo(titulo, nota, fazer) {
    const cx = document.getElementById('hab-cxm'); if (!cx) return;
    cx.innerHTML = '<div class="hab-cx"><b>' + this.esc(titulo) + '</b><div class="cdt-nota">' + this.esc(nota) + '</div><div class="hab-lin"><label>Motivo <input type="text" id="hab-mot" maxlength="300" style="width:280px"></label><button class="cdt-b cdt-pri" id="hab-mok">Confirmar</button><button class="cdt-b" id="hab-mno">Cancelar</button></div></div>';
    const q = s => cx.querySelector(s); q('#hab-mot').focus(); cx.scrollIntoView({ block: 'nearest' }); q('#hab-mno').onclick = () => { cx.innerHTML = ''; }; q('#hab-mok').onclick = () => this._grava(q('#hab-mok'), () => fazer({ motivo: q('#hab-mot').value.trim() }));
  },

  /* ── famílias ──────────────────────────────────────────────────────────── */
  _faixas() { const c = this._d.criterios; return (c ? c.definicao.faixas.map(f => [f.nome, f.nome]) : []).concat([['*sem', 'Sem avaliação'], ['*antiga', 'Critérios anteriores']]); },
  _filtro(mais) { const f = Object.assign({}, this._f, mais); return Object.keys(f).filter(k => f[k]).map(k => k + '=' + encodeURIComponent(f[k])).join('&'); },
  _familias() {
    const el = this._el(), d = this._d, f = this._f, E = x => this.esc(x); if (!el) return;
    el.innerHTML = '<div class="hab-lin"><button class="cdt-b cdt-pri" id="hab-nova">＋ Nova família</button><label><input type="checkbox" id="hab-mapa"' + (this._camada ? ' checked' : '') + '> Mostrar no mapa</label></div><div class="hab-lin"><input type="text" id="hab-q" maxlength="80" placeholder="Nome, CPF ou nº da família" aria-label="Procurar" style="width:220px" value="' + E(f.q || '') + '">' +
      '<select data-f="programa" aria-label="Programa">' + this._op([['', 'Todos os programas']].concat(d.programas.map(p => [p.id, p.nome])), f.programa) + '</select><select data-f="situacao" aria-label="Situação">' + this._op([['', 'Todas as situações']].concat(Object.entries(d.situacoes)), f.situacao) + '</select><select data-f="faixa" aria-label="Índice">' + this._op([['', 'Todos os índices']].concat(this._faixas()), f.faixa) +
      '</select><select data-f="ordem" aria-label="Ordem">' + this._op([['', 'Por nome'], ['indice', 'Maior índice primeiro'], ['antigas', 'Cadastro mais antigo primeiro']], f.ordem) + '</select><button class="cdt-b" id="hab-csv">⬇ CSV</button><span id="hab-cont" class="cdt-cinza"></span></div><div class="hab-rol" id="hab-rol"></div>';
    const q = s => el.querySelector(s), muda = () => { this._f = { q: q('#hab-q').value.trim() }; el.querySelectorAll('[data-f]').forEach(s => { this._f[s.dataset.f] = s.value; }); this._pag = 1; return this._lista(); };
    let tempo; q('#hab-q').oninput = () => { clearTimeout(tempo); tempo = setTimeout(muda, 400); }; el.querySelectorAll('[data-f]').forEach(s => { s.onchange = () => { const p = this._f.programa; muda(); if (this._camada && p !== this._f.programa) this.mostrar(); }; });
    q('#hab-nova').onclick = () => this._formFamilia(null); q('#hab-mapa').onchange = e => (e.target.checked ? this.mostrar() : this.tirar()); q('#hab-csv').onclick = () => this._grava(q('#hab-csv'), async () => { await this._csv(); q('#hab-csv').disabled = false; });
    return this._lista();
  },
  async _lista() {
    const vez = this._vezL = (this._vezL || 0) + 1, E = x => this.esc(x); let r; try { r = await this._req('GET', '/familias?' + this._filtro({ pagina: this._pag })); } catch (e) { if (vez === this._vezL) this._msg(e.message, true); return; }
    const cx = document.getElementById('hab-rol'); if (!cx || vez !== this._vezL) return; const pags = Math.max(1, Math.ceil(r.total / r.por_pagina));
    document.getElementById('hab-cont').textContent = this._n(r.total) + (r.total === 1 ? ' família' : ' famílias'); document.getElementById('hab-csv').disabled = !r.total;
    cx.innerHTML = r.itens.length ? '<table><thead><tr><th>Responsável</th><th>Pessoas</th><th>Índice</th><th>Programas</th><th></th></tr></thead><tbody>' + r.itens.map(x => '<tr data-id="' + x.id + '"><td>' + E(x.nome) + ' <span class="cdt-cinza">nº ' + x.id + (x.cpf_cnpj_formatado ? ' · ' + E(x.cpf_cnpj_formatado) : '') + '</span>' + (x.endereco ? '<br><span class="cdt-cinza">' + E(x.endereco) + '</span>' : '') + '</td><td>' + x.pessoas + '</td><td>' + this._bola(x) + (x.avaliacao === 'sem' ? 'Sem avaliação' : this._n(x.indice, 1) + ' · ' + E(x.avaliacao === 'antiga' ? 'critérios anteriores' : x.faixa)) +
      '</td><td>' + (x.inscricoes.map(i => E(i.programa) + ': ' + E(this._d.situacoes[i.situacao])).join('<br>') || '<span class="cdt-cinza">nenhum</span>') + '</td><td><button class="cdt-b" data-a="ficha">Ficha</button></td></tr>').join('') + '</tbody></table>' + (pags > 1 ? '<div class="hab-lin"><button class="cdt-b" id="hab-ant"' + (r.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span id="hab-pag">Página ' + r.pagina + ' de ' + pags + '</span><button class="cdt-b" id="hab-prox"' + (r.pagina >= pags ? ' disabled' : '') + '>Próxima ›</button></div>' : '')
      : '<div class="cdt-nota">' + (this._d.familias ? 'Nenhuma família com este filtro.' : 'Nenhuma família cadastrada.') + '</div>';
    cx.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => this._ficha(+b.closest('tr').dataset.id); }); if (pags > 1) { cx.querySelector('#hab-ant').onclick = () => { this._pag--; this._lista(); }; cx.querySelector('#hab-prox').onclick = () => { this._pag++; this._lista(); }; }
  },
  async _csv() {
    const r = await this._req('GET', '/familias?' + this._filtro({ todas: 1 })), S = this._d.situacoes, c = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };          // sem fórmula na planilha
    const l = [['Nº', 'Responsável', 'CPF', 'Endereço', 'Pessoas', 'Índice', 'Faixa', 'Programas']].concat(r.itens.map(x => [x.id, x.nome, x.cpf_cnpj_formatado, x.endereco, x.pessoas, x.indice == null ? '' : this._n(x.indice, 1), this._nomeFaixa(x), x.inscricoes.map(i => i.programa + ': ' + S[i.situacao]).join(' | ')]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + l.map(x => x.map(c).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = 'familias-habitacao-' + this._C()._ibge + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this._msg(r.itens.length < r.total ? 'A planilha traz as primeiras ' + this._n(r.itens.length) + ' de ' + this._n(r.total) + ' famílias.' : 'Planilha com dados pessoais: guarde em lugar seguro.');
  },
  /** responsável novo ou já cadastrado, endereço e o lugar no mapa */
  _formFamilia(f) {
    const el = this._el(), E = x => this.esc(x), o = f || { pessoa: {} }, p = o.pessoa; let lugar = null, tira = false, pid = null; this._msg('');
    el.innerHTML = '<div class="hab-lin"><button class="cdt-b" id="hab-volta">‹ Voltar</button><b>' + (f ? 'Corrigir a família de ' + E(p.nome) : 'Nova família') + '</b></div><div class="hab-cx"><b>Responsável</b>' + (f ? '' : '<div class="hab-lin"><label>Já cadastrado? <input type="text" id="hab-pq" maxlength="80" placeholder="Nome ou CPF" autocomplete="off"></label><button class="cdt-b" id="hab-pb">Buscar</button></div><div id="hab-pres"></div>') +
      '<div class="hab-lin" id="hab-pes">' + [['nome', 'Nome *', 200, 260], ['cpf_cnpj', 'CPF', 20, 130], ['telefone', 'Telefone', 40, 130], ['email', 'E-mail', 160, 200]].map(([k, r, n, w]) => this._txt(k, r, n, w, k === 'cpf_cnpj' ? p.cpf_cnpj_formatado : p[k])).join('') + '</div></div>' +
      '<div class="hab-cx" id="hab-fam"><div class="hab-lin">' + this._txt('endereco', 'Onde mora', 200, 320, o.endereco) + '<button class="cdt-b" id="hab-ponto">Marcar no mapa</button><span id="hab-lugar">' + (o.lon != null ? 'como está' : 'não marcado') + '</span>' + (o.lon != null ? '<button class="cdt-b" id="hab-sem">Tirar do mapa</button>' : '') + '</div><label style="display:block">Observação<br><textarea data-c="observacao" maxlength="1000" rows="2" style="width:100%">' + E(o.observacao || '') + '</textarea></label></div><div class="hab-lin"><button class="cdt-b cdt-pri" id="hab-ok">Gravar</button></div>';
    const q = s => el.querySelector(s); q('#hab-volta').onclick = () => (f ? this._ficha(f.id) : this._aba('familias')); q('#hab-ponto').onclick = () => this._clique('Clique onde a família mora.', ll => { lugar = { lon: ll.lng, lat: ll.lat }; tira = false; q('#hab-lugar').textContent = 'marcado'; });
    if (q('#hab-sem')) q('#hab-sem').onclick = () => { lugar = null; tira = true; q('#hab-lugar').textContent = 'vai sair do mapa'; };
    if (!f) {
      const busca = async () => {
        let r; try { r = await this._req('GET', '/pessoas?q=' + encodeURIComponent(q('#hab-pq').value.trim()), undefined, '/api/cadastro/'); } catch (e) { return this._msg(e.message, true); } this._msg(''); if (!q('#hab-pres')) return; const l = r.itens.filter(x => x.tipo === 'F');
        q('#hab-pres').innerHTML = l.length ? '<table><tbody>' + l.map(x => '<tr><td>' + E(x.nome) + ' <span class="cdt-cinza">' + E(x.cpf_cnpj_formatado) + '</span></td><td><button class="cdt-b" data-pid="' + x.id + '">Escolher</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Ninguém encontrado: preencha os dados abaixo.</div>';
        el.querySelectorAll('[data-pid]').forEach(b => { b.onclick = () => { const x = l.find(y => String(y.id) === b.dataset.pid); pid = +x.id; q('#hab-pes').style.display = 'none'; q('#hab-pres').innerHTML = '<div class="hab-lin">Responsável: <b>' + E(x.nome) + '</b> <button class="cdt-b" id="hab-outro">Trocar</button></div>'; q('#hab-outro').onclick = () => { pid = null; q('#hab-pes').style.display = ''; q('#hab-pres').innerHTML = ''; }; }; });
      };
      q('#hab-pb').onclick = busca; q('#hab-pq').onkeydown = e => { if (e.key === 'Enter') busca(); };
    }
    q('#hab-ok').onclick = () => this._grava(q('#hab-ok'), async () => {
      const c = Object.assign(this._ler(q('#hab-fam')), lugar, tira ? { sem_lugar: true } : null), g = this._ler(q('#hab-pes')); let id = f && f.id;
      if (f) { if (['nome', 'telefone', 'email'].some(k => g[k] !== (p[k] || '')) || g.cpf_cnpj !== (p.cpf_cnpj_formatado || '')) await this._req('PUT', '/pessoas/' + p.id, Object.assign({ tipo: 'F', endereco: p.endereco, observacao: p.observacao }, g), '/api/cadastro/'); await this._req('PUT', '/familia/' + id, c); }
      else id = (await this._req('POST', '/familias', Object.assign(c, pid ? { pessoa_id: pid } : { pessoa: g }))).id;
      if (this._camada) this.mostrar(); await this._recarrega(); await this._ficha(id, f ? 'Dados gravados.' : 'Família cadastrada.');
    });
  },

  /* ── ficha ─────────────────────────────────────────────────────────────── */
  async _ficha(id, aviso) {
    const vez = this._vez = (this._vez || 0) + 1; let f; try { f = await this._req('GET', '/familia/' + id); } catch (e) { return this._msg(e.message, true); }
    const el = this._el(), d = this._d, E = x => this.esc(x); if (!el || vez !== this._vez) return; this._msg(aviso || ''); document.querySelectorAll('#hab-abas [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === 'familias'));
    const l = (t, v) => (v == null || v === '' ? '' : '<tr><th style="width:32%">' + t + '</th><td>' + v + '</td></tr>'), p = f.pessoa, a = f.avaliacoes[0], ax = a && { avaliacao: a.antiga ? 'antiga' : 'atual', faixa: a.faixa };
    const insc = i => '<tr data-id="' + i.id + '"><td><b>' + E(i.programa) + '</b><br>' + E(d.situacoes[i.situacao]) + ' desde ' + this._data(i.desde) + ' <span class="cdt-cinza">inscrita em ' + this._data(i.inscrita_em) + '</span>' + (d.com_contrato.includes(i.situacao) ? '<br>' + ([i.contrato && 'contrato ' + E(i.contrato), i.contrato_data && 'de ' + this._data(i.contrato_data), i.valor != null && 'R$ ' + this._n(i.valor, 2), i.prazo_meses && i.prazo_meses + ' meses'].filter(Boolean).join(' · ') || 'sem dados do contrato') +
      '<br>' + (i.lote_id ? 'Unidade: ' + (i.lote ? 'lote <a href="#" data-lote="' + i.lote_id + '">' + E(i.lote) + '</a>' : 'o lote saiu do cadastro') + (i.edificacao ? ' · edificação ' + E(i.edificacao) : '') + (i.unidade ? ' · ' + E(i.unidade) : '') : 'Unidade: ' + (i.unidade ? E(i.unidade) + ' · ' : '') + '<i>sem lote vinculado</i>') : '') + '</td><td><button class="cdt-b" data-a="sit">Mudar situação</button>' +
      (d.com_contrato.includes(i.situacao) ? ' <button class="cdt-b" data-a="con">Contrato</button>' : '') + (i.situacao === 'candidato' ? ' <button class="cdt-b" data-a="ex">Excluir</button>' : '') + '</td></tr>';
    el.innerHTML = '<div class="hab-lin"><button class="cdt-b" id="hab-volta">‹ Famílias</button><b id="hab-nome">' + E(p.nome) + '</b><span class="cdt-cinza">família nº ' + f.id + '</span><span style="flex:1"></span>' + (f.lon != null ? '<button class="cdt-b" id="hab-ir">📍 Ver no mapa</button>' : '') + '<button class="cdt-b" id="hab-ed">Corrigir</button><button class="cdt-b" id="hab-ex">Excluir</button></div><div id="hab-cxm"></div><div id="hab-form"></div>' +
      '<table id="hab-dados"><tbody>' + l('CPF', E(p.cpf_cnpj_formatado || '')) + l('Contato', E([p.telefone, p.email].filter(Boolean).join(' · '))) + l('Onde mora', E(f.endereco || '')) + l('Índice de vulnerabilidade', a ? this._bola(ax) + '<b>' + this._n(a.indice, 1) + '</b> · ' + E(a.faixa) + ' <span class="cdt-cinza">em ' + this._data(a.data) + (a.antiga ? ', com critérios anteriores' : '') + '</span>' : 'sem avaliação') + l('Observação', E(f.observacao || '')) + '</tbody></table>' +
      '<h4>Composição familiar</h4><table id="hab-mem"><tbody><tr><td>' + E(p.nome) + '</td><td>Responsável</td><td></td></tr>' + f.membros.map(m => '<tr data-id="' + m.id + '"><td>' + E(m.nome) + '</td><td>' + E(m.parentesco) + (m.nascimento ? ' · nascimento ' + this._data(m.nascimento) : '') + '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ed">Corrigir</button> <button class="cdt-b" data-a="tira">Retirar</button></td></tr>').join('') + '</tbody></table><div class="hab-lin"><button class="cdt-b" id="hab-nmem">＋ Pessoa</button></div>' +
      '<h4>Programas habitacionais</h4>' + (f.inscricoes.length ? '<table id="hab-ins"><tbody>' + f.inscricoes.map(insc).join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhuma inscrição.</div>') + '<div class="hab-lin"><button class="cdt-b" id="hab-nins">＋ Inscrição</button></div>' +
      '<h4>Avaliações de vulnerabilidade</h4>' + (f.avaliacoes.length ? '<table id="hab-avs"><tbody>' + f.avaliacoes.map(x => '<tr data-id="' + x.id + '"><td><details><summary>' + this._data(x.data) + ' · <b>' + this._n(x.indice, 1) + '</b> · ' + E(x.faixa) + (x.antiga ? ' <span class="cdt-cinza">critérios anteriores (versão ' + x.versao + ')</span>' : '') + '</summary>' + x.respostas.map(r => E(r.pergunta) + ': <b>' + E(r.resposta) + '</b> (' + this._n(r.pontos) + ')').join('<br>') + '</details></td><td><button class="cdt-b" data-a="ex">Excluir</button></td></tr>').join('') + '</tbody></table>' : '') +
      '<div class="hab-lin"><button class="cdt-b" id="hab-nav"' + (d.criterios ? '' : ' disabled') + '>＋ Avaliação</button>' + (d.criterios ? '' : '<span class="cdt-cinza">Falta o município cadastrar os critérios, na aba “Índice de vulnerabilidade”.</span>') + '</div>' +
      '<h4>Histórico de ocorrências</h4><div class="hab-lin"><button class="cdt-b" id="hab-noc">＋ Ocorrência</button></div><table id="hab-ocs"><tbody>' + f.ocorrencias.map(o => '<tr data-id="' + o.id + '"><td style="white-space:nowrap">' + this._data(o.data) + '</td><td><b>' + E(o.tipo) + '</b>' + (o.descricao ? '<br>' + E(o.descricao) : '') + (o.por_email ? '<br><span class="cdt-cinza">' + E(o.por_email) + '</span>' : '') + '</td><td>' + (o.sistema ? '' : '<button class="cdt-b" data-a="ex">Excluir</button>') + '</td></tr>').join('') + '</tbody></table>';
    const q = s => el.querySelector(s), refaz = async t => { if (this._camada) this.mostrar(); await this._recarrega(); await this._ficha(id, t); }, tira = (rota, titulo, nota, dito) => this._motivo(titulo, nota, async m => { await this._req('DELETE', rota, m); await refaz(dito); });
    const cada = (s, fn) => el.querySelectorAll(s + ' [data-a]').forEach(b => { b.onclick = () => fn(b.dataset.a, +b.closest('tr').dataset.id, b); });
    q('#hab-volta').onclick = () => this._aba('familias'); if (q('#hab-ir')) q('#hab-ir').onclick = () => { this.fechar(); this._m().setView([f.lat, f.lon], 18); if (!this._camada) this.mostrar(); }; q('#hab-ed').onclick = () => this._formFamilia(f);
    q('#hab-ex').onclick = () => this._motivo('Excluir a família', 'A ficha sai das listas, do mapa e dos gráficos. O responsável continua no cadastro de pessoas.', async m => { await this._req('DELETE', '/familia/' + id, m); if (this._camada) this.mostrar(); await this._recarrega(); this._aba('familias', 'Família excluída.'); });
    q('#hab-nmem').onclick = () => this._formMembro(id, null, refaz); cada('#hab-mem', (x, i, b) => { if (x === 'ed') return this._formMembro(id, f.membros.find(m => m.id === i), refaz); if (b.textContent !== 'Confirmar') { b.textContent = 'Confirmar'; return; } return this._grava(b, async () => { await this._req('DELETE', '/membro/' + i); await refaz('Pessoa retirada da família.'); }); });
    q('#hab-nins').onclick = () => this._formInscricao(id, refaz); cada('#hab-ins', (x, i) => { const k = f.inscricoes.find(y => y.id === i); return x === 'sit' ? this._formSituacao(k, refaz) : x === 'con' ? this._formContrato(k, refaz) : tira('/inscricao/' + i, 'Excluir a inscrição', 'Só para lançamento errado. Se a família desistiu, mude a situação.', 'Inscrição excluída.'); });
    q('#hab-nav').onclick = () => this._formAvaliacao(id, a && !a.antiga ? a.posicoes : null, refaz); cada('#hab-avs', (x, i) => tira('/avaliacao/' + i, 'Excluir a avaliação', 'Só para lançamento errado: apaga as respostas.', 'Avaliação excluída.'));
    q('#hab-noc').onclick = () => this._formOcorrencia(id, refaz); cada('#hab-ocs', (x, i) => tira('/ocorrencia/' + i, 'Excluir a ocorrência', 'Só para lançamento errado.', 'Ocorrência excluída.'));
    el.querySelectorAll('[data-lote]').forEach(x => { x.onclick = e => { e.preventDefault(); this.fechar(); this._C().abrirLote(+x.dataset.lote); }; });
  },
  /** caixa de formulário no alto da ficha */
  _caixa(titulo, html, gravar) {
    const cx = document.getElementById('hab-form'); if (!cx) return null; this._msg(''); cx.innerHTML = '<div class="hab-cx"><b>' + this.esc(titulo) + '</b>' + html + '<div class="hab-lin"><button class="cdt-b cdt-pri" id="hab-fok">Gravar</button><button class="cdt-b" id="hab-fno">Cancelar</button></div></div>';
    cx.scrollIntoView({ block: 'nearest' }); cx.querySelector('#hab-fno').onclick = () => { cx.innerHTML = ''; }; const ok = cx.querySelector('#hab-fok'); ok.onclick = () => this._grava(ok, () => gravar(this._ler(cx))); return cx;
  },
  _formMembro(fam, m, refaz) {
    this._caixa(m ? 'Corrigir pessoa da família' : 'Nova pessoa na família', '<div class="hab-lin">' + this._txt('nome', 'Nome *', 200, 260, m && m.nome) + this._txt('parentesco', 'Parentesco *', 40, 140, m && m.parentesco, ' list="hab-par"') + this._dt('nascimento', 'Nascimento', m && m.nascimento) + '</div><datalist id="hab-par">' + ['Avó', 'Avô', 'Companheira', 'Companheiro', 'Cônjuge', 'Enteada', 'Enteado', 'Filha', 'Filho', 'Irmã', 'Irmão', 'Mãe', 'Neta', 'Neto', 'Pai'].map(x => '<option value="' + x + '">').join('') + '</datalist>',
      async c => { await this._req(m ? 'PUT' : 'POST', m ? '/membro/' + m.id : '/familia/' + fam + '/membros', c); await refaz(m ? 'Pessoa corrigida.' : 'Pessoa incluída.'); });
  },
  _formOcorrencia(fam, refaz) {
    this._caixa('Nova ocorrência', '<div class="hab-lin">' + this._dt('data', 'Data *', this._d.hoje) + this._txt('tipo', 'Tipo *', 60, 220, '', ' list="hab-tip"') + '</div><datalist id="hab-tip">' + this.TIPOS.map(x => '<option value="' + x + '">').join('') + '</datalist><label style="display:block">Descrição<br><textarea data-c="descricao" maxlength="2000" rows="3" style="width:100%"></textarea></label>',
      async c => { await this._req('POST', '/familia/' + fam + '/ocorrencias', c); await refaz('Ocorrência registrada.'); });
  },
  _formInscricao(fam, refaz) {
    const l = this._d.programas.filter(p => !p.encerrado); if (!l.length) return this._msg('Cadastre antes um programa, na aba “Programas”.', true);
    this._caixa('Nova inscrição', '<div class="hab-lin"><label>Programa * <select data-c="programa_id">' + this._op([['', 'Escolha']].concat(l.map(p => [p.id, p.nome])), l.length === 1 ? l[0].id : '') + '</select></label>' + this._dt('data', 'Data da inscrição *', this._d.hoje) + '</div>', async c => { await this._req('POST', '/familia/' + fam + '/inscricoes', c); await refaz('Inscrição registrada.'); });
  },
  _htmlContrato(i) {
    return '<div class="hab-lin">' + this._txt('contrato', 'Contrato', 80, 130, i.contrato) + this._dt('contrato_data', 'Data', i.contrato_data) + this._txt('valor', 'Valor (R$)', 20, 110, i.valor == null ? '' : this._n(i.valor, 2), ' inputmode="decimal"') + this._txt('prazo_meses', 'Prazo (meses)', 3, 60, i.prazo_meses, ' inputmode="numeric"') + '</div><div class="hab-lin"><b>Unidade:</b> <button class="cdt-b" id="hab-lt">Clicar no lote</button><span id="hab-ltn">' + (i.lote_id ? 'lote ' + this.esc(i.lote || i.lote_id) : 'sem lote') + '</span>' +
      '<button class="cdt-b" id="hab-ltx"' + (i.lote_id ? '' : ' style="display:none"') + '>Tirar</button><input type="hidden" data-c="lote_id" value="' + (i.lote_id || '') + '"><label id="hab-edl" style="display:none">Edificação <select data-c="edificacao_id"></select></label>' + this._txt('unidade', 'Bloco, apartamento…', 60, 140, i.unidade) + '</div>';
  },
  _ligaContrato(cx, i) {
    const q = s => cx.querySelector(s), ed = (l, v) => { q('[data-c=edificacao_id]').innerHTML = this._op([['', 'Nenhuma']].concat(l.map(e => [e.id, e.rotulo])), v); q('#hab-edl').style.display = l.length ? '' : 'none'; };
    ed(i.edificacao_id ? [{ id: i.edificacao_id, rotulo: i.edificacao || i.edificacao_id }] : [], i.edificacao_id); q('#hab-ltx').onclick = () => { q('[data-c=lote_id]').value = ''; q('#hab-ltn').textContent = 'sem lote'; q('#hab-ltx').style.display = 'none'; ed([]); };
    q('#hab-lt').onclick = () => this._clique('Clique no lote da unidade.', async ll => { this._msg(''); try { const l = await this._req('GET', '/lote?lon=' + ll.lng + '&lat=' + ll.lat); q('[data-c=lote_id]').value = l.id; q('#hab-ltn').textContent = 'lote ' + l.rotulo; q('#hab-ltx').style.display = ''; ed(l.edificacoes, l.edificacoes.length === 1 ? l.edificacoes[0].id : ''); } catch (e) { this._msg(e.message, true); } });
  },
  _formContrato(i, refaz) { const cx = this._caixa('Contrato · ' + i.programa, this._htmlContrato(i), async c => { await this._req('PUT', '/inscricao/' + i.id, c); await refaz('Contrato gravado.'); }); if (cx) this._ligaContrato(cx, i); },
  _formSituacao(i, refaz) {
    const d = this._d, l = d.passos[i.situacao], cx = this._caixa(i.programa + ' · ' + d.situacoes[i.situacao], '<div class="hab-lin"><label>Passa para <select data-c="situacao">' + this._op(l.map(k => [k, d.situacoes[k]]), l[0]) + '</select></label>' + this._dt('data', 'Data *', d.hoje) + this._txt('motivo', 'Motivo <span id="hab-obr"></span>', 300, 260) + '</div><div id="hab-cont">' + this._htmlContrato(i) + '</div>',
      async c => { if (!novo()) ['contrato', 'contrato_data', 'valor', 'prazo_meses', 'unidade', 'lote_id', 'edificacao_id'].forEach(k => { delete c[k]; }); await this._req('POST', '/inscricao/' + i.id + '/situacao', c); await refaz('Situação gravada.'); }); if (!cx) return;
    const para = () => cx.querySelector('[data-c=situacao]').value, novo = () => para() === 'mutuario' && !d.com_contrato.includes(i.situacao), ve = () => { cx.querySelector('#hab-cont').style.display = novo() ? '' : 'none'; cx.querySelector('#hab-obr').textContent = (d.sem_motivo[i.situacao] || []).includes(para()) ? '' : '*'; };
    this._ligaContrato(cx, i); cx.querySelector('[data-c=situacao]').onchange = ve; ve();
  },
  _formAvaliacao(fam, antes, refaz) {
    const c = this._d.criterios, E = x => this.esc(x); if (!c) return;
    this._caixa('Avaliação de vulnerabilidade', '<div class="hab-lin">' + this._dt('data', 'Data *', this._d.hoje) + '</div><table id="hab-perg"><tbody>' + c.definicao.criterios.map((k, i) => '<tr><td>' + E(k.texto) + '</td><td><select data-r="' + i + '" aria-label="' + E(k.texto) + '">' + this._op([['', 'Escolha']].concat(k.opcoes.map((o, n) => [n, o.texto + ' (' + this._n(o.pontos) + ')'])), antes ? antes[i] : '') + '</select></td></tr>').join('') + '</tbody></table>', async x => {
      const r = [...document.querySelectorAll('#hab-perg [data-r]')].map(s => (s.value === '' ? null : +s.value)), a = await this._req('POST', '/familia/' + fam + '/avaliacoes', { data: x.data, respostas: r, criterios_id: c.id }); await refaz('Índice ' + this._n(a.indice, 1) + ' · ' + a.faixa + ' (' + this._n(a.pontos) + ' de ' + this._n(a.maximo) + ' pontos).');
    });
  },

  /* ── programas ─────────────────────────────────────────────────────────── */
  _programas() {
    const el = this._el(), E = x => this.esc(x), l = p => '<tr data-id="' + (p ? p.id : '') + '"><td><input type="text" data-c="nome" maxlength="120" aria-label="Nome do programa" placeholder="Novo programa" style="width:100%" value="' + E(p ? p.nome : '') + '"></td><td><input type="text" data-c="descricao" maxlength="1000" aria-label="Descrição" style="width:100%" value="' + E((p && p.descricao) || '') + '"></td><td><input type="checkbox" data-c="encerrado" aria-label="Encerrado"' + (p && p.encerrado ? ' checked' : '') + '></td><td>' + (p ? p.inscricoes : '') + '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ok">' + (p ? 'Gravar' : 'Incluir') + '</button>' + (p && !p.inscricoes ? ' <button class="cdt-b" data-a="ex">Excluir</button>' : '') + '</td></tr>';
    el.innerHTML = '<div class="cdt-nota">Os programas e empreendimentos habitacionais do município. O encerrado não recebe novas inscrições.</div><div class="hab-rol"><table id="hab-progs"><thead><tr><th>Programa</th><th>Descrição</th><th>Encerrado</th><th>Inscrições</th><th></th></tr></thead><tbody>' + this._d.programas.map(l).join('') + l(null) + '</tbody></table></div>';
    el.querySelectorAll('[data-a]').forEach(b => { const tr = b.closest('tr'), id = tr.dataset.id, ex = b.dataset.a === 'ex'; b.onclick = () => this._grava(b, async () => { await this._req(ex ? 'DELETE' : id ? 'PUT' : 'POST', id ? '/programa/' + id : '/programas', ex ? undefined : this._ler(tr)); await this._recarrega(); this._aba('programas', ex ? 'Programa excluído.' : 'Programa gravado.'); }); });
  },

  /* ── critérios do índice ───────────────────────────────────────────────── */
  _indice() {
    const c = this._d.criterios; this._cri = c ? JSON.parse(JSON.stringify(c.definicao)) : { criterios: [{ texto: '', opcoes: [{ texto: '', pontos: '' }, { texto: '', pontos: '' }] }], faixas: [{ nome: '', de: 0, cor: '#2e9d5b' }] }; this._indiceHtml();
  },
  _indiceLe() {
    const el = this._el(), num = v => v.trim(); this._cri = { criterios: [...el.querySelectorAll('[data-cri]')].map(b => ({ texto: b.querySelector('[data-t]').value.trim(), opcoes: [...b.querySelectorAll('[data-opc]')].map(o => ({ texto: o.querySelector('[data-ot]').value.trim(), pontos: num(o.querySelector('[data-op]').value) })) })),
      faixas: [...el.querySelectorAll('[data-fx]')].map(f => ({ nome: f.querySelector('[data-fn]').value.trim(), de: num(f.querySelector('[data-fd]').value), cor: f.querySelector('[data-fc]').value })) };
  },
  _indiceHtml() {
    const el = this._el(), d = this._d, c = this._cri, E = x => this.esc(x), v = x => (x === '' || x == null ? '' : typeof x === 'number' ? String(x).replace('.', ',') : x), t = d.configura ? '' : ' disabled';
    el.innerHTML = '<div class="cdt-nota">Quem define as perguntas, os pontos e as faixas é o município, conforme a norma dele: o sistema não traz critério nenhum pronto. O índice vai de 0 a 100 e é a parte dos pontos possíveis que a família somou. Ele não é o IVCAD, que o Ministério do Desenvolvimento Social calcula com os dados do Cadastro Único.</div>' +
      '<div class="cdt-nota">' + (d.criterios ? 'Em vigor: versão ' + d.criterios.versao + ', de ' + this._data(d.criterios.criado_em) + '. Ao mudar, as avaliações já feitas ficam marcadas como de critérios anteriores, até a família ser avaliada de novo.' : 'Nenhum critério cadastrado.') + (d.configura ? '' : ' Só quem tem a permissão de configurar o cadastro altera.') + '</div>' +
      c.criterios.map((k, i) => '<div class="hab-cx" data-cri="' + i + '"><div class="hab-lin"><b>' + (i + 1) + '.</b> <input type="text" data-t maxlength="160" style="flex:1;min-width:180px" aria-label="Pergunta ' + (i + 1) + '" placeholder="Pergunta" value="' + E(k.texto) + '"' + t + '>' + (d.configura ? '<button class="cdt-b" data-a="cx" title="Tirar o critério" aria-label="Tirar o critério">✕</button>' : '') + '</div>' + k.opcoes.map((o, n) => '<div class="hab-lin" data-opc="' + n + '" style="margin-left:22px"><input type="text" data-ot maxlength="120" style="flex:1;min-width:140px" aria-label="Resposta" placeholder="Resposta" value="' + E(o.texto) + '"' + t + '><label><input type="text" data-op maxlength="8" inputmode="decimal" style="width:60px" value="' + E(v(o.pontos)) + '"' + t + '> pontos</label>' +
        (d.configura ? '<button class="cdt-b" data-a="ox" title="Tirar a resposta" aria-label="Tirar a resposta">✕</button>' : '') + '</div>').join('') + (d.configura ? '<div class="hab-lin" style="margin-left:22px"><button class="cdt-b" data-a="on">＋ Resposta</button></div>' : '') + '</div>').join('') + (d.configura ? '<div class="hab-lin"><button class="cdt-b" id="hab-cn">＋ Critério</button></div>' : '') +
      '<h4>Faixas do índice</h4>' + c.faixas.map((f, i) => '<div class="hab-lin" data-fx="' + i + '"><input type="color" data-fc aria-label="Cor" value="' + E(f.cor) + '"' + t + '><input type="text" data-fn maxlength="40" aria-label="Nome da faixa" placeholder="Nome da faixa" value="' + E(f.nome) + '"' + t + '><label>a partir de <input type="text" data-fd maxlength="5" inputmode="decimal" style="width:60px" value="' + E(v(f.de)) + '"' + t + '></label>' + (d.configura ? '<button class="cdt-b" data-a="fx" title="Tirar a faixa" aria-label="Tirar a faixa">✕</button>' : '') + '</div>').join('') +
      (d.configura ? '<div class="hab-lin"><button class="cdt-b" id="hab-fn">＋ Faixa</button></div><div class="hab-lin"><button class="cdt-b cdt-pri" id="hab-iok">Gravar critérios</button></div>' : ''); if (!d.configura) return;
    const q = s => el.querySelector(s), muda = fn => () => { this._indiceLe(); fn(this._cri); this._indiceHtml(); }, nova = () => ({ texto: '', pontos: '' });
    q('#hab-cn').onclick = muda(x => x.criterios.push({ texto: '', opcoes: [nova(), nova()] })); q('#hab-fn').onclick = muda(x => x.faixas.push({ nome: '', de: '', cor: '#d62728' }));
    el.querySelectorAll('[data-a]').forEach(b => { const i = b.closest('[data-cri]') && +b.closest('[data-cri]').dataset.cri, n = b.closest('[data-opc]') && +b.closest('[data-opc]').dataset.opc, f = b.closest('[data-fx]') && +b.closest('[data-fx]').dataset.fx; b.onclick = muda({ cx: x => x.criterios.splice(i, 1), ox: x => x.criterios[i].opcoes.splice(n, 1), on: x => x.criterios[i].opcoes.push(nova()), fx: x => x.faixas.splice(f, 1) }[b.dataset.a]); });
    q('#hab-iok').onclick = () => { this._indiceLe(); this._grava(q('#hab-iok'), async () => { const r = await this._req('PUT', '/criterios', Object.assign({ versao: d.criterios ? d.criterios.versao : 0 }, this._cri)); await this._recarrega(); if (this._camada) this.mostrar(); this._aba('indice', r.igual ? 'Nada mudou nos critérios.' : 'Critérios gravados: versão ' + r.versao + '.'); }); };
  },

  /* ── gráficos: só totais ───────────────────────────────────────────────── */
  async _graficos() {
    const vez = this._vez, d = this._d, E = x => this.esc(x), prog = this._gp || ''; let g; try { g = await this._req('GET', '/graficos' + (prog ? '?programa=' + prog : '')); } catch (e) { return this._msg(e.message, true); }
    const el = this._el(); if (!el || vez !== this._vez) return;
    const bar = (titulo, l, cor) => { const max = Math.max(1, ...l.map(x => x.n)), t = l.reduce((s, x) => s + x.n, 0); return '<div data-g="' + E(titulo) + '"><h4>' + E(titulo) + '</h4>' + (t ? l.map(x => '<div class="hab-bar" title="' + E(x.nome) + ': ' + x.n + (t ? ' (' + this._n(100 * x.n / t, 1) + '%)' : '') + '"><span>' + E(x.nome) + '</span><span><i style="' + (x.n ? '' : 'display:none;') + 'width:' + Math.round(80 * x.n / max) + '%;background:' + E(cor ? cor(x) : '#2f6fd0') + '"></i>' + this._n(x.n) + '</span></div>').join('') : '<div class="cdt-nota">Sem dados.</div>') + '</div>'; };
    const ordF = d.criterios ? d.criterios.definicao.faixas.map(f => f.nome) : [], faixas = g.faixas.map(x => Object.assign({}, x, { nome: this._nomeFaixa(x), cor: this._corFaixa(x), o: x.avaliacao === 'atual' ? ordF.indexOf(x.nome) : x.avaliacao === 'antiga' ? 98 : 99 })).sort((a, b) => a.o - b.o), sit = Object.keys(d.situacoes).map(k => ({ nome: d.situacoes[k], n: (g.situacoes.find(x => x.nome === k) || { n: 0 }).n })).filter(x => x.n), MES = m => m.slice(5) + '/' + m.slice(0, 4);
    el.innerHTML = '<div class="hab-lin"><select id="hab-gp" aria-label="Programa">' + this._op([['', 'Todos os programas']].concat(d.programas.map(p => [p.id, p.nome])), prog) + '</select><b id="hab-tot">' + this._n(g.familias) + (g.familias === 1 ? ' família' : ' famílias') + ' · ' + this._n(g.pessoas) + (g.pessoas === 1 ? ' pessoa' : ' pessoas') + '</b></div><div class="hab-gr">' + bar('Inscrições por situação', sit) + bar('Famílias por índice de vulnerabilidade', faixas, x => x.cor) + bar('Inscrições por programa', g.programas) +
      bar('Famílias por bairro onde moram', g.bairros.map(x => ({ nome: x.nome || 'Sem bairro no mapa', n: x.n }))) + bar('Ocorrências por tipo', g.ocorrencias) + bar('Ocorrências por mês', g.meses.map(x => ({ nome: MES(x.nome), n: x.n }))) + '</div><div class="cdt-nota">Os gráficos só têm totais. Totais muito pequenos ainda podem identificar uma família: confira antes de publicar.</div>';
    el.querySelector('#hab-gp').onchange = e => { this._gp = e.target.value; this._aba('graficos'); };
  },

  /* ── mapa, sem nomes ───────────────────────────────────────────────────── */
  async mostrar() {
    const m = this._m(), C = this._C(), vez = this._vezM = (this._vezM || 0) + 1; if (!m || !this._d) return; this._css(); let r;
    try { r = await this._req('GET', '/mapa' + (this._f.programa ? '?programa=' + this._f.programa : '')); } catch (e) { const c = document.getElementById('hab-mapa'); if (c) c.checked = !!this._camada; return this._msg(e.message, true); }
    if (vez !== this._vezM) return; this._tirarCamada(); if (!m.getPane('habitacao')) { m.createPane('habitacao'); m.getPane('habitacao').style.zIndex = 447; }          // acima dos lotes, para o clique
    const abre = id => e => { if (C._captura || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return; L.DomEvent.stopPropagation(e); setTimeout(() => m.closePopup(), 0); this.abrir(id); }, g = this._camada = L.layerGroup().addTo(m), conta = new Map(); this._mapaCam = m;
    r.unidades.forEach(u => { const l = L.geoJSON(u.geometry, { pane: 'habitacao', style: { color: this.COR_UNIDADE, weight: 2.5, fillColor: this.COR_UNIDADE, fillOpacity: 0.25 } }).bindTooltip('Unidade da família nº ' + u.familia_id + '<br>' + this.esc(u.programa) + (u.unidade ? ' · ' + this.esc(u.unidade) : ''), { sticky: true }).on('click', abre(u.familia_id)); l._hab = ['unidade', u.familia_id]; g.addLayer(l); });
    r.familias.forEach(f => { const n = this._nomeFaixa(f), cor = this._corFaixa(f); conta.set(n, { n: ((conta.get(n) || {}).n || 0) + 1, cor }); const l = L.circleMarker([f.lat, f.lon], { pane: 'habitacao', radius: 7, color: '#ffffff', weight: 1.5, fillColor: cor, fillOpacity: 0.95 }).bindTooltip('Família nº ' + f.id + '<br>' + this.esc(n), { sticky: true }).on('click', abre(f.id)); l._hab = ['familia', f.id, cor]; g.addLayer(l); });
    this._legenda = L.control({ position: 'bottomright' }); this._legenda.onAdd = () => {
      const x = L.DomUtil.create('div', 'hab-leg'); x.id = 'hab-legenda'; L.DomEvent.disableClickPropagation(x); L.DomEvent.disableScrollPropagation(x);
      x.innerHTML = '<b>Social e habitacional</b>' + [...conta].map(([n, v]) => '<div><span class="hab-cor" style="background:' + this.esc(v.cor) + '"></span>' + this.esc(n) + ' (' + v.n + ')</div>').join('') + (r.unidades.length ? '<div><span class="hab-cor" style="background:' + this.COR_UNIDADE + ';border-radius:2px"></span>Unidade com contrato em vigor (' + r.unidades.length + ')</div>' : '') + (conta.size || r.unidades.length ? '' : '<div>Nenhuma família marcada no mapa.</div>') + (r.mais ? '<div>Há mais do que o mapa mostra: filtre por programa.</div>' : '') + '<button type="button" id="hab-tirar" style="margin-top:4px">Tirar do mapa</button>';
      x.querySelector('#hab-tirar').onclick = () => { this.tirar(); const c = document.getElementById('hab-mapa'); if (c) c.checked = false; }; return x;
    }; this._legenda.addTo(m);
  },
  _tirarCamada() { const m = this._mapaCam; if (m) { try { m.removeLayer(this._camada); m.removeControl(this._legenda); } catch (_) {} } this._camada = this._legenda = this._mapaCam = null; },
  tirar() { this._vezM = (this._vezM || 0) + 1; this._tirarCamada(); },
};
['_barra', '_clique', '_fimMapa'].forEach(k => { HabitacaoCadastro[k] = RuralCadastro[k]; });

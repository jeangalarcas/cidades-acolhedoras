/**
 * SGA — Processo digital, etapa 2: solicitações (public/src/services/processoSolicitacoes.js) · servidor: server/routes/solicitacoes.js
 *
 * Aba "Solicitações" da janela do processo digital:
 * • pesquisa e filtros (código, requerente, CPF, resposta de qualquer campo, observações, categoria, situação, datas de criação e
 *   de atualização, analista, só as minhas, sem analista); tabela com a cor da etapa; planilha .xlsx e página para imprimir ou
 *   salvar em PDF com o resultado (Planalto nº 116, 117, 133 a 135 e 138);
 * • tabela ligada ao mapa: o 📍 de uma linha mostra a solicitação no mapa; clicar num ponto do mapa traz a solicitação de volta
 *   para a tabela (nº 136 e 137);
 * • nova solicitação (rascunho na primeira etapa), formulário da etapa com arquivo PDF/JPEG, envio, assumir, encaminhar a outro
 *   analista da equipe, liberar, concluir a etapa pela opção do fluxo, histórico; administrador: mudar a fase e transferir as
 *   solicitações de um analista para outro (nº 113, 114, 118 e 119).
 */
Object.assign(window.ProcessoDigital, {
  _sol: null,
  SIT: { rascunho: 'Rascunho', andamento: 'Em andamento', encerrada: 'Encerrada' },
  EVT: { abertura: 'Abertura', arquivo: 'Arquivo', envio: 'Envio', assumiu: 'Assumiu', encaminhamento: 'Encaminhamento', liberacao: 'Liberação', tramitacao: 'Tramitação',
         temporizador: 'Temporizador', encerramento: 'Encerramento', fase_manual: 'Mudança de fase', transferencia: 'Transferência', parecer: 'Parecer', correcao: 'Correção',
         local: 'Local', foto: 'Foto', mensagem: 'Mensagem' },
  _quando(d) { return d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''; },
  _chip(cor, nome) { return '<span class="prc-cor" style="background:' + this.esc(cor || '#ffffff') + '"></span> ' + this.esc(nome || ''); },

  /* ── aba: filtros, tabela e botões ─────────────────────────────────────── */
  async _abaSolicitacoes() {
    const s = this._s, el = this._corpo(), E = x => this.esc(x);
    this._sol = this._sol || { filtros: {}, itens: [], sel: null };
    const f = this._sol.filtros, v = k => E(f[k] || ''), cats = s.categorias || [];
    const inp = (k, rot, w, tipo) => '<label>' + rot + ' <input type="' + (tipo || 'text') + '" data-sf="' + k + '" value="' + v(k) + '" style="width:' + w + 'px"></label>';
    el.innerHTML = '<div class="prc-cx" id="prc-solf"><b>Solicitações</b> <span class="cdt-cinza">(pesquise por qualquer campo; o 📍 mostra no mapa)</span>' +
      '<div class="prc-lin">' + inp('codigo', 'Código', 110) + inp('requerente', 'Requerente', 150) + '<span id="prc-sfcpf">' + inp('cpf', 'CPF', 120) + '</span>' + inp('resposta', 'Resposta (qualquer campo)', 170) + inp('obs', 'Observações', 130) + '</div>' +
      '<div class="prc-lin"><label>Categoria <select data-sf="categoria_id"><option value="">todas</option>' + cats.map(c => '<option value="' + c.id + '"' + (String(f.categoria_id) === String(c.id) ? ' selected' : '') + '>' + (c.pai_id ? '↳ ' : '') + E(c.nome) + '</option>').join('') + '</select></label>' +
      '<label>Situação <select data-sf="situacao"><option value="">todas</option>' + Object.keys(this.SIT).map(k => '<option value="' + k + '"' + (f.situacao === k ? ' selected' : '') + '>' + this.SIT[k] + '</option>').join('') + '</select></label>' +
      inp('analista', 'Analista', 150) + '<label><input type="checkbox" data-sf="minhas"' + (f.minhas ? ' checked' : '') + '> só as minhas</label><label><input type="checkbox" data-sf="sem_analista"' + (f.sem_analista ? ' checked' : '') + '> sem analista</label></div>' +
      '<div class="prc-lin">Criada de ' + inp('criada_de', '', 130, 'date') + ' até ' + inp('criada_ate', '', 130, 'date') + ' · Última atualização de ' + inp('atualizada_de', '', 130, 'date') + ' até ' + inp('atualizada_ate', '', 130, 'date') + '</div>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-solbusca">Pesquisar</button><button class="cdt-b" id="prc-sollimpa">Limpar</button><button class="cdt-b" id="prc-solnova">＋ Nova solicitação</button>' +
      '<button class="cdt-b" id="prc-solind">📊 Indicadores</button><button class="cdt-b" id="prc-solmapa">🗺 Ver no mapa</button><button class="cdt-b" id="prc-solxls">Baixar planilha (.xlsx)</button><button class="cdt-b" id="prc-solpdf">Imprimir / salvar PDF</button>' +
      (s.adm ? '<button class="cdt-b" id="prc-soltransf">Transferir solicitações</button>' : '') + '</div></div><div id="prc-solaux"></div><div id="prc-soltab"></div><div id="prc-soldet"></div>';
    const sel = x => el.querySelector(x);
    sel('#prc-solbusca').onclick = () => this._buscarSol();
    el.querySelectorAll('#prc-solf input[type=text]').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') this._buscarSol(); }; });
    sel('#prc-sollimpa').onclick = () => { this._sol.filtros = {}; this._abaSolicitacoes(); };
    sel('#prc-solnova').onclick = () => this._novaSol();
    sel('#prc-solmapa').onclick = () => this._mapaSol(null);
    sel('#prc-solind').onclick = () => this._indicadores();
    sel('#prc-solxls').onclick = () => this._xlsSol();
    sel('#prc-solpdf').onclick = () => this._pdfSol();
    if (sel('#prc-soltransf')) sel('#prc-soltransf').onclick = () => this._transferirSol();
    await this._buscarSol();
  },
  _filtrosSol() {
    const f = {}; document.querySelectorAll('#prc-solf [data-sf]').forEach(i => { const k = i.dataset.sf; if (i.type === 'checkbox') { if (i.checked) f[k] = '1'; } else if (i.value.trim()) f[k] = i.value.trim(); });
    return f;
  },
  _qsSol(f) { return Object.keys(f).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(f[k])).join('&'); },
  async _buscarSol() {
    const f = document.getElementById('prc-solf') ? this._filtrosSol() : this._sol.filtros; this._sol.filtros = f;
    let r; try { r = await this._req('GET', '/solicitacoes' + (Object.keys(f).length ? '?' + this._qsSol(f) : '')); } catch (e) { return this._msg(e.message, true); }
    Object.assign(this._sol, { itens: r.itens, analista: r.analista, pessoais: r.pessoais });
    const c = document.getElementById('prc-sfcpf'); if (c) c.style.display = r.pessoais ? '' : 'none';
    this._tabelaSol();
    if (this._camSol) this._pontosSol();
    this._msg(r.itens.length + ' solicitação(ões) encontrada(s).');
  },
  _tabelaSol() {
    const el = document.getElementById('prc-soltab'), E = x => this.esc(x), it = this._sol.itens; if (!el) return;
    el.innerHTML = '<div class="prc-cx"><table class="prc-t" id="prc-tab-sol"><thead><tr><th>Código</th><th>Fluxo</th><th>Categoria</th><th>Etapa</th><th>Situação</th><th>Analista</th><th>Requerente</th><th>Aberta</th><th>Atualizada</th><th></th></tr></thead><tbody>' +
      (it.length ? it.map(x => '<tr data-sid="' + x.id + '"' + (this._sol.sel === x.id ? ' style="background:#fff4c2"' : '') + '><td><a href="#" data-sabre="' + x.id + '">' + E(x.codigo) + '</a></td><td>' + E(x.fluxo) + '</td><td>' + E(x.categoria || '') + '</td>' +
        '<td data-scor="' + E(x.cor || '') + '">' + this._chip(x.cor, x.etapa) + '</td><td>' + this.SIT[x.situacao] + (x.resultado ? ' · ' + x.resultado : '') + (x.prazo_em ? '<div class="cdt-cinza">prazo ' + this._quando(x.prazo_em) + '</div>' : '') + '</td>' +
        '<td>' + E(x.analista_email || '—') + '</td><td>' + E(x.requerente || '') + '</td><td>' + this._quando(x.aberta_em) + '</td><td>' + this._quando(x.atualizada_em) + '</td>' +
        '<td>' + (x.lat != null ? '<button class="cdt-b" data-smapa="' + x.id + '" title="Mostrar no mapa">📍</button>' : '') + '</td></tr>').join('') : '<tr><td colspan="10" class="cdt-cinza">Nenhuma solicitação.</td></tr>') + '</tbody></table></div>';
    el.querySelectorAll('[data-sabre]').forEach(a => { a.onclick = e => { e.preventDefault(); this._detSol(+a.dataset.sabre); }; });
    el.querySelectorAll('[data-smapa]').forEach(b => { b.onclick = () => this._mapaSol(+b.dataset.smapa); });
  },

  /* ── mapa: tabela ↔ pontos ─────────────────────────────────────────────── */
  _pontosSol() {
    const m = this._m(); if (!m || !window.L) return;
    if (!this._camSol) this._camSol = L.layerGroup().addTo(m); else this._camSol.clearLayers();
    this._marcSol = {};
    this._sol.itens.filter(x => x.lat != null).forEach(x => {
      const mk = L.circleMarker([x.lat, x.lon], { radius: 8, color: '#222', weight: 2, fillColor: x.cor || '#888888', fillOpacity: 0.9 })
        .bindTooltip(this.esc(x.codigo) + ' · ' + this.esc(x.etapa)).on('click', () => this._doMapaSol(x.id));
      mk._sid = x.id; mk.addTo(this._camSol); this._marcSol[x.id] = mk;
    });
  },
  _mapaSol(id) {
    const m = this._m(); if (!m || !window.L) return this._msg('mapa indisponível', true);
    this._pontosSol();
    const pts = this._sol.itens.filter(x => x.lat != null); if (!pts.length) return this._msg('Nenhuma solicitação do resultado tem posição no mapa.', true);
    this._fimMapaSol(false); this._ocultar(true);
    const b = document.createElement('div'); b.id = 'prc-barra-sol'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>' + pts.length + ' solicitação(ões) no mapa</b> <span class="cdt-cinza">clique num ponto para abrir</span> <button class="cdt-b" id="prc-solvolta">Voltar às solicitações</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('#prc-solvolta').onclick = () => { this._fimMapaSol(false); this._ocultar(false); };
    const alvo = id != null ? pts.find(x => x.id === id) : null;
    if (alvo) { m.setView([alvo.lat, alvo.lon], Math.max(m.getZoom(), 18)); const mk = this._marcSol[alvo.id]; mk.setStyle({ radius: 12, weight: 4, color: '#d62828' }); mk.openTooltip(); this._sol.sel = alvo.id; }
    else m.fitBounds(L.latLngBounds(pts.map(x => [x.lat, x.lon])).pad(0.3), { maxZoom: 18 });
  },
  _fimMapaSol(tudo) { const b = document.getElementById('prc-barra-sol'); if (b) b.remove(); if (tudo && this._camSol) { this._camSol.remove(); this._camSol = null; } },
  async _doMapaSol(id) {
    this._fimMapaSol(false);
    if (!document.getElementById('prc-modal')) await this.abrir('solicitacoes');
    else { this._ocultar(false); if (this._s.aba !== 'solicitacoes') await this._aba('solicitacoes'); }
    this._sol.sel = id; this._tabelaSol(); await this._detSol(id);
    const tr = document.querySelector('#prc-tab-sol tr[data-sid="' + id + '"]'); if (tr) tr.scrollIntoView({ block: 'nearest' });
  },

  /* ── planilha e página para imprimir ───────────────────────────────────── */
  async _xlsSol() {
    const C = this._C(), f = this._filtrosSol();
    try {
      const r = await fetch(this._base() + '/solicitacoes?' + this._qsSol(Object.assign({}, f, { formato: 'xlsx' })), { headers: C._cab() });
      if (!r.ok) { let j = {}; try { j = await r.json(); } catch (_) {} throw new Error(j.erro || 'erro ' + r.status); }
      const b = await r.blob(), nome = ((r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'solicitacoes_' + C._ibge + '.xlsx';
      const l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = nome; document.body.appendChild(l); l.click(); setTimeout(() => { URL.revokeObjectURL(l.href); l.remove(); }, 1500);
      this._msg('Planilha ' + nome + ' baixada.');
    } catch (e) { this._msg(e.message, true); }
  },
  _pdfSol() {
    const E = x => this.esc(x), it = this._sol.itens, f = this._filtrosSol(), filtros = Object.keys(f).map(k => k + ': ' + f[k]).join(' · ');
    const html = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Solicitações</title><style>@page{size:A4 landscape;margin:12mm}body{font:11px Arial,sans-serif}h1{font-size:15px;margin:0 0 4px}' +
      'table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:3px 5px;text-align:left;vertical-align:top}th{background:#eee}i{display:inline-block;width:10px;height:10px;border:1px solid #666;margin-right:4px;vertical-align:middle}' +
      '</style></head><body><h1>Solicitações do processo digital</h1><div>Município (código IBGE) ' + E(this._C()._ibge) + ' · gerado em ' + E(this._quando(new Date())) + ' · ' + (filtros ? 'filtros: ' + E(filtros) : 'sem filtros') + ' · ' + it.length + ' solicitação(ões)</div><br>' +
      '<table id="prc-pdf-t"><thead><tr><th>Código</th><th>Fluxo</th><th>Categoria</th><th>Etapa</th><th>Situação</th><th>Analista</th><th>Requerente</th><th>Aberta</th><th>Atualizada</th></tr></thead><tbody>' +
      it.map(x => '<tr><td>' + E(x.codigo) + '</td><td>' + E(x.fluxo) + '</td><td>' + E(x.categoria || '') + '</td><td><i style="background:' + E(x.cor || '#fff') + '"></i>' + E(x.etapa) + '</td><td>' + this.SIT[x.situacao] + (x.resultado ? ' · ' + E(x.resultado) : '') + '</td>' +
        '<td>' + E(x.analista_email || '') + '</td><td>' + E(x.requerente || '') + '</td><td>' + this._quando(x.aberta_em) + '</td><td>' + this._quando(x.atualizada_em) + '</td></tr>').join('') + '</tbody></table></body></html>';
    const antigo = document.getElementById('prc-print'); if (antigo) antigo.remove();
    const fr = document.createElement('iframe'); fr.id = 'prc-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open(); doc.write(html); doc.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'solicitações do processo digital (' + it.length + ')');
    this._msg('Lista pronta para imprimir ou salvar em PDF.');
  },

  /* ── nova solicitação e transferência ──────────────────────────────────── */
  async _novaSol() {
    const el = document.getElementById('prc-solaux'), E = x => this.esc(x);
    let fl; try { fl = (await this._req('GET', '/solicitacoes/fluxos')).itens; } catch (e) { return this._msg(e.message, true); }
    if (!fl.length) { el.innerHTML = ''; return this._msg('Nenhum fluxo ativo que o seu perfil possa abrir.', true); }
    el.innerHTML = '<div class="prc-cx" id="prc-solnf"><b>Nova solicitação</b> <span class="cdt-cinza">(abre como rascunho na primeira etapa; preencha o formulário e envie)</span>' +
      '<div class="prc-lin"><label>Fluxo <select id="prc-snfl">' + fl.map(x => '<option value="' + x.id + '">' + E(x.nome) + (x.categoria ? ' — ' + E(x.categoria) : '') + '</option>').join('') + '</select></label></div>' +
      '<div class="prc-lin"><label>Requerente <input type="text" id="prc-snnome" style="width:220px"></label><label>CPF <input type="text" id="prc-sncpf" style="width:130px" maxlength="14" data-mask="cpf"></label>' +
      '<label>Telefone <input type="text" id="prc-sntel" style="width:140px" maxlength="15" data-mask="telefone"></label><label>E-mail <input type="text" id="prc-snemail" style="width:200px"></label></div>' +
      '<label>Observações<br><textarea id="prc-snobs" rows="2" style="width:560px"></textarea></label>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-snok">Abrir rascunho</button><button class="cdt-b" id="prc-snno">Cancelar</button></div></div>';
    this._mascaras(el);
    const q = x => el.querySelector(x);
    q('#prc-snno').onclick = () => { el.innerHTML = ''; };
    q('#prc-snok').onclick = async () => {
      try {
        const r = await this._req('POST', '/solicitacoes', { fluxo_id: +q('#prc-snfl').value, requerente: { nome: q('#prc-snnome').value, cpf: q('#prc-sncpf').value, telefone: q('#prc-sntel').value, email: q('#prc-snemail').value }, observacoes: q('#prc-snobs').value });
        el.innerHTML = ''; await this._buscarSol(); this._sol.sel = r.id; this._tabelaSol(); await this._detSol(r.id); this._msg('Rascunho ' + r.codigo + ' aberto: preencha o formulário e envie.');
      } catch (e) { this._msg(e.message, true); }
    };
  },
  _transferirSol() {
    const el = document.getElementById('prc-solaux');
    el.innerHTML = '<div class="prc-cx" id="prc-soltf"><b>Transferir as solicitações em andamento de um analista para outro</b>' +
      '<div class="prc-lin"><label>De (e-mail) <input type="text" id="prc-tfde" style="width:200px"></label><label>Para (e-mail) <input type="text" id="prc-tfpara" style="width:200px"></label><label>Motivo <input type="text" id="prc-tfmot" style="width:220px"></label>' +
      '<button class="cdt-b cdt-pri" id="prc-tfok">Transferir</button><button class="cdt-b" id="prc-tfno">Cancelar</button></div></div>';
    el.querySelector('#prc-tfno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#prc-tfok').onclick = async () => {
      try { const r = await this._req('POST', '/solicitacoes/transferir', { de: el.querySelector('#prc-tfde').value, para: el.querySelector('#prc-tfpara').value, motivo: el.querySelector('#prc-tfmot').value });
        el.innerHTML = ''; await this._buscarSol(); this._msg(r.transferidas + ' solicitação(ões) transferida(s).'); } catch (e) { this._msg(e.message, true); }
    };
  },
  _mascaras(el) {
    el.querySelectorAll('[data-mask]').forEach(i => { i.oninput = () => { const d = i.value.replace(/\D/g, ''); i.value = i.dataset.mask === 'cpf' ? d.slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2')
      : d.slice(0, 11).replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d)(\d{4})$/, '$1-$2'); }; });
  },

  /* ── indicadores de gestão e tempo entre etapas (Planalto nº 105 e 106) ──── */
  _barras(itens, rotulo, valor, cor, sufixo) {
    const E = x => this.esc(x), max = Math.max(1, ...itens.map(valor));
    return itens.length ? '<table class="prc-t prc-bar">' + itens.map(x => '<tr><td style="width:38%">' + rotulo(x) + '</td><td><div style="display:flex;align-items:center;gap:6px"><div style="height:12px;border-radius:0 4px 4px 0;background:' +
      E(cor(x) || '#2f6db0') + ';width:' + (valor(x) > 0 ? Math.max(2, Math.round(valor(x) / max * 100)) : 0) + '%"></div><b>' + E(String(valor(x)).replace('.', ',')) + (sufixo || '') + '</b></div></td></tr>').join('') + '</table>' : '<div class="cdt-cinza">sem dados</div>';
  },
  async _indicadores(formularioId) {
    const el = document.getElementById('prc-solaux'), E = x => this.esc(x), f = this._filtrosSol(), q = {};
    ['categoria_id', 'criada_de', 'criada_ate'].forEach(k => { if (f[k]) q[k] = f[k]; }); if (formularioId) q.formulario_id = formularioId;
    let d; try { d = await this._req('GET', '/solicitacoes/indicadores' + (Object.keys(q).length ? '?' + this._qsSol(q) : '')); } catch (e) { return this._msg(e.message, true); }
    this._ind = d; const ps = d.por_situacao, pr = d.por_resultado;
    let h = '<div class="prc-cx" id="prc-ind"><div class="prc-lin"><b>Indicadores de gestão</b> <span class="cdt-cinza">(com os filtros de categoria e de data de criação acima)</span><span style="flex:1"></span><button class="cdt-b" id="prc-indfecha">Fechar</button></div>' +
      '<div class="prc-lin" id="prc-indtot"><span>Total: <b>' + d.total + '</b></span><span>Em andamento: <b>' + ps.andamento + '</b></span><span>Rascunhos: <b>' + ps.rascunho + '</b></span><span>Encerradas: <b>' + ps.encerrada + '</b> (deferidas ' + pr.deferido + ', indeferidas ' + pr.indeferido + ')</span></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
      '<div><b>Em andamento, por etapa</b><div id="prc-indetapa">' + this._barras(d.por_etapa, x => E(x.etapa) + ' <span class="cdt-cinza">' + E(x.fluxo) + '</span>', x => x.n, x => x.cor) + '</div></div>' +
      '<div><b>Por categoria</b><div id="prc-indcat">' + this._barras(d.por_categoria, x => E(x.categoria), x => x.n, () => '#2f6db0') + '</div></div>' +
      '<div><b>Tempo médio nas etapas concluídas (horas)</b><div id="prc-indtempo">' + this._barras(d.tempo_etapas, x => E(x.etapa) + ' <span class="cdt-cinza">' + E(x.fluxo) + ' · ' + x.n + ' passagem(ns), mediana ' + String(x.mediana).replace('.', ',') + ' h</span>', x => x.media, () => '#8a5a00', ' h') + '</div></div>' +
      '<div><b>Por mês</b><table class="prc-t" id="prc-indmes"><thead><tr><th>Mês</th><th>Abertas</th><th>Encerradas</th></tr></thead><tbody>' + d.por_mes.map(m => '<tr><td>' + E(m.mes) + '</td><td>' + m.abertas + '</td><td>' + m.encerradas + '</td></tr>').join('') + '</tbody></table></div></div>' +
      '<div class="prc-cx"><b>Respostas dos formulários</b> <select id="prc-indform"><option value="">escolha o formulário</option>' + d.formularios.map(x => '<option value="' + x.id + '"' + (String(formularioId) === String(x.id) ? ' selected' : '') + '>' + E(x.nome) + '</option>').join('') + '</select>' +
      '<div id="prc-indresp">' + (d.respostas ? '<div class="cdt-cinza">' + d.respostas.solicitacoes + ' solicitação(ões) com este formulário</div>' + (d.respostas.campos.length ? d.respostas.campos.map(c => '<div style="margin-top:6px"><b>' + E(c.rotulo) + '</b> <span class="cdt-cinza">(' + c.respostas + ' resposta(s))</span>' +
        this._barras(c.contagem, x => E(x.opcao), x => x.n, () => '#2f6db0') + '</div>').join('') : '<div class="cdt-cinza">o formulário não tem campos de escolha</div>') : '') + '</div></div>' +
      '<div class="prc-cx" id="prc-indrel"><b>Tempo entre etapas</b> <span class="cdt-cinza">(analítico e sintético)</span><div class="prc-lin"><label>Fluxo <select id="prc-relfl">' + d.fluxos.map(x => '<option value="' + x.id + '">' + E(x.nome) + '</option>').join('') + '</select></label>' +
      '<label>De <select id="prc-relde"></select></label><label>Até <select id="prc-relate"></select></label><button class="cdt-b" id="prc-relok">Calcular</button><button class="cdt-b" id="prc-relxls">Baixar planilha (.xlsx)</button></div><div id="prc-relres"></div></div></div>';
    el.innerHTML = h;
    const sel = x => el.querySelector(x);
    sel('#prc-indfecha').onclick = () => { el.innerHTML = ''; };
    sel('#prc-indform').onchange = () => this._indicadores(sel('#prc-indform').value || null);
    const fases = () => { const fl = d.fluxos.find(x => String(x.id) === sel('#prc-relfl').value), o = fl ? fl.fases.map(x => '<option value="' + E(x.id) + '">' + E(x.nome) + '</option>').join('') : '';
      sel('#prc-relde').innerHTML = o; sel('#prc-relate').innerHTML = o; if (fl && fl.fases.length > 1) sel('#prc-relate').selectedIndex = fl.fases.length - 1; };
    if (sel('#prc-relfl')) { sel('#prc-relfl').onchange = fases; fases(); }
    const qs = () => this._qsSol(Object.assign({}, q.categoria_id ? { categoria_id: q.categoria_id } : {}, q.criada_de ? { criada_de: q.criada_de } : {}, q.criada_ate ? { criada_ate: q.criada_ate } : {}, { fluxo_id: sel('#prc-relfl').value, de: sel('#prc-relde').value, ate: sel('#prc-relate').value }));
    sel('#prc-relok').onclick = async () => {
      try { const r = await this._req('GET', '/solicitacoes/relatorio-etapas?' + qs()), st = r.sintetico, n = x => (x == null ? '—' : String(x).replace('.', ',') + ' h');
        sel('#prc-relres').innerHTML = '<div id="prc-relsint">' + r.passaram + ' passaram por “' + E(r.de.nome) + '”; ' + r.chegaram + ' chegaram a “' + E(r.ate.nome) + '” · média ' + n(st.media) + ' · mediana ' + n(st.mediana) + ' · mínimo ' + n(st.min) + ' · máximo ' + n(st.max) + '</div>' +
          '<table class="prc-t" id="prc-relt"><thead><tr><th>Código</th><th>Situação</th><th>Etapa atual</th><th>Entrou</th><th>Chegou</th><th>Horas</th></tr></thead><tbody>' + r.itens.map(i => '<tr><td>' + E(i.codigo) + '</td><td>' + this.SIT[i.situacao] + '</td><td>' + E(i.etapa_atual) +
          '</td><td>' + this._quando(i.entrou_em) + '</td><td>' + this._quando(i.chegou_em) + '</td><td>' + n(i.horas) + '</td></tr>').join('') + '</tbody></table>';
      } catch (e) { this._msg(e.message, true); } };
    sel('#prc-relxls').onclick = async () => {
      const C = this._C();
      try { const r = await fetch(this._base() + '/solicitacoes/relatorio-etapas?' + qs() + '&formato=xlsx', { headers: C._cab() }); if (!r.ok) { let j = {}; try { j = await r.json(); } catch (_) {} throw new Error(j.erro || 'erro ' + r.status); }
        const b = await r.blob(), nome = ((r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'tempo_entre_etapas.xlsx';
        const l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = nome; document.body.appendChild(l); l.click(); setTimeout(() => { URL.revokeObjectURL(l.href); l.remove(); }, 1500); this._msg('Planilha ' + nome + ' baixada.');
      } catch (e) { this._msg(e.message, true); } };
    this._msg('Indicadores de ' + d.total + ' solicitação(ões).');
  },

  /* ── detalhe da solicitação ────────────────────────────────────────────── */
  async _detSol(id) {
    const el = document.getElementById('prc-soldet'), E = x => this.esc(x); if (!el) return;
    let d; try { d = await this._req('GET', '/solicitacao/' + id); } catch (e) { return this._msg(e.message, true); }
    this._sol.det = d; this._sol.sel = id;
    document.querySelectorAll('#prc-tab-sol tr[data-sid]').forEach(tr => { tr.style.background = +tr.dataset.sid === id ? '#fff4c2' : ''; });
    const rq = d.requerente, p = d.pode;
    let h = '<div class="prc-cx" id="prc-sold"><div class="prc-lin"><b style="font-size:14px">' + E(d.codigo) + '</b> · ' + E(d.fluxo) + (d.categoria ? ' · ' + E(d.categoria) : '') +
      ' · <span id="prc-sdsit">' + this.SIT[d.situacao] + (d.resultado ? ' — <b>' + E(d.resultado) + '</b>' : '') + '</span>' + (d.lat != null ? ' <button class="cdt-b" id="prc-sdmapa">📍 No mapa</button>' : '') + '<span style="flex:1"></span><button class="cdt-b" id="prc-sdfecha">Fechar</button></div>' +
      '<div class="prc-lin"><span id="prc-sdetapa">Etapa: ' + this._chip(d.etapa.cor, d.etapa.nome) + '</span> <span class="cdt-cinza">desde ' + this._quando(d.etapa.desde) + '</span>' +
      (d.etapa.tempo_medio ? ' <span class="cdt-cinza">· tempo médio: ' + E(['meses', 'dias', 'horas', 'minutos'].filter(k => d.etapa.tempo_medio[k]).map(k => d.etapa.tempo_medio[k] + ' ' + k).join(', ')) + '</span>' : '') +
      (d.equipe ? ' · equipe ' + E(d.equipe.nome) : '') + ' · analista: <b id="prc-sdanal">' + E(d.analista_email || '—') + '</b>' +
      (d.prazo ? ' · <span id="prc-sdprazo">prazo: ' + this._quando(d.prazo.vence_em) + ' → ' + E(d.prazo.destino_nome) + '</span>' : '') + '</div>' +
      '<div class="prc-lin">Requerente: <b>' + E(rq.nome || '') + '</b>' + (d.pessoais ? (rq.cpf ? ' · CPF ' + E(rq.cpf) : '') + (rq.telefone ? ' · ' + E(rq.telefone) : '') + (rq.email ? ' · ' + E(rq.email) : '')
        : ' <span class="cdt-cinza" id="prc-sdrestrito">(CPF, telefone e e-mail: só o administrador e os técnicos responsáveis veem)</span>') + '</div>';
    h += '<label>Observações<br><textarea id="prc-sdobs" rows="2" style="width:100%"' + (p.responder ? '' : ' readonly') + '>' + E(d.observacoes || '') + '</textarea></label>';
    // formulário do requerente: parecer do analista e correção (Planalto nº 111)
    if (d.parecer || p.parecer) h += '<div class="prc-cx" id="prc-sdfr"><b>Formulário do requerente</b> ' + (d.parecer ? '<span id="prc-sdfrsit">' + E({ aprovado: 'aprovado', reprovado: 'reprovado', corrigido: 'corrigido pelo requerente (aguarda novo parecer)' }[d.parecer.situacao]) + '</span>' +
      (d.parecer.texto && d.parecer.situacao !== 'corrigido' ? ' — ' + E(d.parecer.texto) : '') + ' <span class="cdt-cinza">(' + this._quando(d.parecer.em) + ')</span>' : '<span class="cdt-cinza" id="prc-sdfrsit">sem parecer</span>') +
      (p.parecer ? '<div class="prc-lin"><label>O que corrigir / observação <input type="text" id="prc-sdfrtx" style="width:320px"></label><button class="cdt-b" id="prc-sdfrapr">Aprovar</button><button class="cdt-b" id="prc-sdfrrep">Reprovar</button></div>' : '') + '</div>';
    if (p.corrigir && d.correcao) h += '<div class="prc-cx prc-form" id="prc-sdcor"><b>Corrigir: ' + E(d.correcao.nome) + '</b> <span class="prc-err">reprovado — ' + E(d.correcao.parecer.texto || '') + '</span><div id="prc-sdcorcampos"></div>' +
      '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-sdcorok">Enviar correção</button></div></div>';
    // formulário da etapa
    if (d.formulario && d.formulario.oculto) h += '<div class="cdt-nota" id="prc-sdoculto">O formulário desta etapa (' + E(d.formulario.nome) + ') não está liberado para o seu perfil.</div>';
    else if (d.formulario) h += '<div class="prc-cx prc-form" id="prc-sdform"><b>' + E(d.formulario.nome) + '</b> <span class="cdt-cinza">(etapa ' + E(d.etapa.nome) + ')</span><div id="prc-sdcampos"></div></div>';
    if (p.responder) h += '<div class="prc-lin"><button class="cdt-b" id="prc-sdgrava">Gravar respostas</button>' + (p.enviar ? '<button class="cdt-b cdt-pri" id="prc-sdenvia">Enviar solicitação</button>' : '') + '</div>';
    else if (p.enviar) h += '<div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-sdenvia">Enviar solicitação</button></div>';
    // ações do analista e do administrador
    const ac = [];
    if (p.assumir) ac.push('<button class="cdt-b" id="prc-sdassume">Assumir</button>');
    if (p.encaminhar) ac.push('<label>Encaminhar para <select id="prc-sdpara">' + d.membros.filter(x => x !== d.analista_email).map(x => '<option>' + E(x) + '</option>').join('') + '</select></label><button class="cdt-b" id="prc-sdenc">Encaminhar</button>');
    if (p.liberar) ac.push('<button class="cdt-b" id="prc-sdlib">Deixar sem analista</button>');
    if (ac.length) h += '<div class="prc-lin" id="prc-sdacoes">' + ac.join('') + '</div>';
    if (p.atuar && d.opcoes.length) h += '<div class="prc-cx" id="prc-sdtram"><b>Concluir a etapa</b><div class="prc-lin"><label>Seguir para <select id="prc-sdop">' + d.opcoes.map(o => '<option value="' + E(o.id) + '">' + E(o.rotulo) + '</option>').join('') + '</select></label></div>' +
      '<label>Parecer<br><textarea id="prc-sdpar" rows="2" style="width:100%"></textarea></label><div class="prc-lin"><button class="cdt-b cdt-pri" id="prc-sdtramok">Concluir etapa</button></div></div>';
    if (p.mudar_fase) h += '<div class="prc-cx" id="prc-sdfase"><b>Administrador: mudar a fase</b><div class="prc-lin"><select id="prc-sdfdest">' + d.fases.filter(f => f.id !== d.etapa.id).map(f => '<option value="' + E(f.id) + '">' + E(f.nome || f.id) + (f.resultado ? ' (encerra: ' + f.resultado + ')' : '') + '</option>').join('') +
      '</select><label>Motivo <input type="text" id="prc-sdfmot" style="width:260px"></label><button class="cdt-b" id="prc-sdfok">Mudar a fase</button></div></div>';
    // respostas anteriores, arquivos e histórico
    if (d.respostas.length) h += '<div class="prc-cx" id="prc-sdresp"><b>Respostas das etapas</b>' + d.respostas.map(r => '<div style="margin-top:6px"><b>' + E(r.etapa) + '</b>' + (r.formulario ? ' · ' + E(r.formulario) : '') +
      (r.oculta ? ' <span class="cdt-cinza">(não liberadas para o seu perfil)</span>' : '<table class="prc-t">' + r.campos.filter(c => r.valores[c.chave] != null && r.valores[c.chave] !== '').map(c => '<tr><th style="width:35%">' + E(c.rotulo) + '</th><td>' + this._valorSol(c, r.valores[c.chave], d) + '</td></tr>').join('') + '</table>') + '</div>').join('') + '</div>';
    if (d.arquivos.length) h += '<div class="prc-cx" id="prc-sdarq"><b>Arquivos</b> ' + d.arquivos.map(a => '<button class="cdt-b" data-sdarq="' + a.id + '">' + E(a.nome) + '</button>').join(' ') + '</div>';
    h += this._extrasSolHtml(d);
    h += '<div class="prc-cx"><b>Histórico</b><table class="prc-t" id="prc-sdhist"><tbody>' + d.historico.map(e => '<tr><td style="white-space:nowrap">' + this._quando(e.em) + '</td><td>' + E(this.EVT[e.tipo] || e.tipo) + '</td><td>' +
      E([e.de_nome && e.para_nome && e.de_nome !== e.para_nome ? e.de_nome + ' → ' + e.para_nome : (e.para_nome || ''), e.para_analista ? 'para ' + e.para_analista : '', e.texto || ''].filter(Boolean).join(' · ')) + '</td><td>' + E(e.por_email || 'sistema') + '</td></tr>').join('') + '</tbody></table></div></div>';
    el.innerHTML = h;
    const sel = x => el.querySelector(x);
    sel('#prc-sdfecha').onclick = () => { el.innerHTML = ''; this._sol.sel = null; this._tabelaSol(); };
    if (sel('#prc-sdmapa')) sel('#prc-sdmapa').onclick = () => this._mapaSol(d.id);
    const form = d.formulario && !d.formulario.oculto ? this._camposSol(sel('#prc-sdcampos'), d, d.formulario.pode_preencher) : null;
    const gravar = async () => { await this._req('PUT', '/solicitacao/' + d.id + '/respostas', Object.assign({ observacoes: sel('#prc-sdobs').value }, form ? { valores: form.coletar() } : {})); };
    const erros = e => { el.querySelectorAll('[data-rerr]').forEach(x => { x.textContent = ''; }); const er = (e.dados && e.dados.erros) || {}; Object.keys(er).forEach(k => { const x = el.querySelector('[data-rerr="' + CSS.escape(k) + '"]'); if (x) x.textContent = er[k]; }); this._msg(e.message, true); };
    const depois = async (m) => { await this._buscarSol(); await this._detSol(d.id); this._msg(m); };
    if (sel('#prc-sdgrava')) sel('#prc-sdgrava').onclick = async () => { try { await gravar(); await depois('Respostas gravadas.'); } catch (e) { erros(e); } };
    if (sel('#prc-sdenvia')) sel('#prc-sdenvia').onclick = async () => { try { if (p.responder) await gravar(); await this._req('POST', '/solicitacao/' + d.id + '/enviar'); await depois('Solicitação ' + d.codigo + ' enviada.'); } catch (e) { erros(e); } };
    if (sel('#prc-sdassume')) sel('#prc-sdassume').onclick = async () => { try { await this._req('POST', '/solicitacao/' + d.id + '/assumir'); await depois('Você assumiu a solicitação ' + d.codigo + '.'); } catch (e) { this._msg(e.message, true); } };
    if (sel('#prc-sdenc')) sel('#prc-sdenc').onclick = async () => { try { const para = sel('#prc-sdpara').value; await this._req('POST', '/solicitacao/' + d.id + '/encaminhar', { para }); await depois('Encaminhada para ' + para + '.'); } catch (e) { this._msg(e.message, true); } };
    if (sel('#prc-sdlib')) sel('#prc-sdlib').onclick = async () => { try { await this._req('POST', '/solicitacao/' + d.id + '/liberar'); await depois('A solicitação ficou sem analista.'); } catch (e) { this._msg(e.message, true); } };
    if (sel('#prc-sdtramok')) sel('#prc-sdtramok').onclick = async () => {
      try { if (p.responder) await gravar(); const r = await this._req('POST', '/solicitacao/' + d.id + '/tramitar', { opcao: sel('#prc-sdop').value, parecer: sel('#prc-sdpar').value });
        await depois(r.situacao === 'encerrada' ? 'Solicitação encerrada: ' + r.resultado + '.' : 'Etapa concluída.'); } catch (e) { erros(e); } };
    if (sel('#prc-sdfok')) sel('#prc-sdfok').onclick = async () => { try { await this._req('POST', '/solicitacao/' + d.id + '/fase', { etapa_id: sel('#prc-sdfdest').value, motivo: sel('#prc-sdfmot').value }); await depois('Fase mudada.'); } catch (e) { this._msg(e.message, true); } };
    el.querySelectorAll('[data-sdarq]').forEach(b => { b.onclick = () => this._abrirArqSol(d.id, +b.dataset.sdarq); });
    this._extrasSolLigar(el, d, depois);
    const parecer = async sit => { try { await this._req('POST', '/solicitacao/' + d.id + '/parecer', { situacao: sit, texto: sel('#prc-sdfrtx').value }); await depois('Parecer: formulário do requerente ' + sit + '.'); } catch (e) { this._msg(e.message, true); } };
    if (sel('#prc-sdfrapr')) sel('#prc-sdfrapr').onclick = () => parecer('aprovado');
    if (sel('#prc-sdfrrep')) sel('#prc-sdfrrep').onclick = () => parecer('reprovado');
    if (sel('#prc-sdcor')) {
      const cor = this._camposSol(sel('#prc-sdcorcampos'), { id: d.id, imoveis: d.imoveis, formulario: d.correcao }, true, { corrigir: true });
      sel('#prc-sdcorok').onclick = async () => { try { await this._req('PUT', '/solicitacao/' + d.id + '/respostas', { corrigir: true, valores: cor.coletar() }); await depois('Correção enviada.'); }
        catch (e) { el.querySelectorAll('#prc-sdcor [data-rerr]').forEach(x => { x.textContent = ''; }); const er = (e.dados && e.dados.erros) || {}; Object.keys(er).forEach(k => { const x = el.querySelector('#prc-sdcor [data-rerr="' + CSS.escape(k) + '"]'); if (x) x.textContent = er[k]; }); this._msg(e.message, true); } };
    }
  },
  /* ── local no mapa, fotos e mensagens (aplicativo do cidadão; Planalto nº 144 a 147, 157 a 159 e 161) ── */
  _fotosPode(d) { const p = d.pode; return d.situacao !== 'encerrada' && (p.enviar || p.corrigir || (p.atuar && d.situacao === 'andamento')); },
  _extrasSolHtml(d) {
    const E = x => this.esc(x), p = d.pode; let h = '';
    if (d.local) h += '<div class="prc-cx" id="prc-sdloc"><b>Local do pedido</b> <span id="prc-sdend">' + E(d.local.endereco || 'sem endereço de referência') + '</span> <span class="cdt-cinza">(' +
      d.local.lat.toFixed(6) + ', ' + d.local.lon.toFixed(6) + (d.local.origem ? ' · endereço ' + (d.local.origem === 'cadastro' ? 'sugerido pelo cadastro do município' : 'digitado pelo requerente') : '') + ')</span></div>';
    const fotos = d.fotos || [], podeF = this._fotosPode(d);
    if (fotos.length || podeF) h += '<div class="prc-cx" id="prc-sdfotos"><b>Fotos</b> <span class="cdt-cinza">(' + fotos.length + ' de 10)</span><div class="prc-lin">' +
      fotos.map(f => '<span style="position:relative;display:inline-block" data-sdfoto="' + f.id + '"><img alt="' + E(f.nome) + '" title="' + E(f.nome + ' · ' + (f.enviado_por_email || '') + ' · ' + this._quando(f.enviado_em)) + '" style="width:96px;height:96px;object-fit:cover;border-radius:4px;cursor:pointer;background:#eef">' +
        (f.minha && podeF ? '<button class="cdt-b" data-sdfx="' + f.id + '" title="Retirar a foto" style="position:absolute;top:0;right:0;padding:0 5px">✕</button>' : '') + '</span>').join('') + '</div>' +
      (podeF && fotos.length < 10 ? '<label>Enviar foto (JPEG ou PNG) <input type="file" id="prc-sdfotoin" accept="image/jpeg,image/png"></label>' : '') + '</div>';
    if (d.situacao !== 'rascunho') {
      const ms = d.mensagens || [];
      h += '<div class="prc-cx" id="prc-sdmsgs"><b>Mensagens</b><table class="prc-t"><tbody>' + (ms.length ? ms.map(m => '<tr data-sdmsg="' + m.id + '"' + (m.privada ? ' style="background:#fff8e1"' : '') + '><td style="white-space:nowrap">' + this._quando(m.em) + '</td><td>' +
        (m.privada ? '🔒 interna' : m.autor === 'requerente' ? 'Requerente' : 'Prefeitura') + '</td><td style="white-space:pre-wrap">' + E(m.texto) + '</td><td>' + E(m.autor_email || '') + '</td></tr>').join('') : '<tr><td class="cdt-cinza">Nenhuma mensagem.</td></tr>') + '</tbody></table>' +
        (p.mensagem ? '<label>Nova mensagem<br><textarea id="prc-sdmsgtx" rows="2" style="width:100%" maxlength="2000"></textarea></label><div class="prc-lin">' +
          (p.analista ? '<label><input type="checkbox" id="prc-sdmsgpriv"> interna (só os analistas veem)</label>' : '') + '<button class="cdt-b" id="prc-sdmsgok">Enviar mensagem</button></div>' : '') + '</div>';
    }
    return h;
  },
  _extrasSolLigar(el, d, depois) {
    const C = this._C(), sel = x => el.querySelector(x);
    el.querySelectorAll('[data-sdfoto] img').forEach(async img => {
      const fid = img.parentNode.dataset.sdfoto;
      try { const r = await this._req('GET', '/solicitacao/' + d.id + '/foto/' + fid + '/link'); img.src = r.url; img.onclick = () => window.open(r.url, '_blank', 'noopener'); } catch (_) { img.alt = 'foto indisponível'; }
    });
    el.querySelectorAll('[data-sdfx]').forEach(b => { b.onclick = async () => { try { await this._req('DELETE', '/solicitacao/' + d.id + '/foto/' + b.dataset.sdfx); await depois('Foto retirada.'); } catch (e) { this._msg(e.message, true); } }; });
    if (sel('#prc-sdfotoin')) sel('#prc-sdfotoin').onchange = async ev => {
      const a = ev.target.files[0]; if (!a) return;
      const fd = new FormData(); fd.append('arquivo', a, a.name);
      try {
        const r = await fetch(this._base() + '/solicitacao/' + d.id + '/foto', { method: 'POST', headers: C._cab(), body: fd }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'erro ' + r.status);
        await depois('Foto ' + j.nome + ' enviada.');
      } catch (e) { this._msg(e.message, true); ev.target.value = ''; }
    };
    if (sel('#prc-sdmsgok')) sel('#prc-sdmsgok').onclick = async () => {
      try { await this._req('POST', '/solicitacao/' + d.id + '/mensagem', { texto: sel('#prc-sdmsgtx').value, privada: !!(sel('#prc-sdmsgpriv') && sel('#prc-sdmsgpriv').checked) }); await depois('Mensagem enviada.'); }
      catch (e) { this._msg(e.message, true); }
    };
  },
  _valorSol(c, v, d) {
    const E = x => this.esc(x);
    if (Array.isArray(v)) return E(v.join(', '));
    if (v && typeof v === 'object') {
      if (c.tipo === 'arquivo') return '<button class="cdt-b" data-sdarq="' + E(v.arquivo_id) + '">' + E(v.nome) + '</button>';
      if (c.tipo === 'mapa') return E(Number(v.lat).toFixed(6) + ', ' + Number(v.lon).toFixed(6));
      if (c.tipo === 'imovel') { const l = (d.imoveis || {})[v.lote_id] || {}; return this._imovelTxt(v.lote_id, l) + this._donos(l); }
      return '';
    }
    return E(v);
  },
  async _abrirArqSol(sid, aid) {
    try { const r = await this._req('GET', '/solicitacao/' + sid + '/arquivo/' + aid + '/link'); window.open(r.url, '_blank', 'noopener'); this._msg('Arquivo ' + r.nome + ' aberto em outra aba.'); } catch (e) { this._msg(e.message, true); }
  },
  /** campos do formulário da etapa, com as respostas gravadas; devolve { coletar } */
  /** proprietários do imóvel (Planalto nº 110): só chegam para o administrador e o técnico responsável */
  _donos(l) { const E = x => this.esc(x); if (!l || !('proprietarios' in l)) return '';
    return Array.isArray(l.proprietarios) ? '<div data-sdprop>Proprietário(s): ' + (l.proprietarios.length ? E(l.proprietarios.map(x => x.nome + (x.percentual ? ' (' + x.percentual + '%)' : '')).join(', ')) : '<span class="cdt-cinza">nenhum cadastrado</span>') + '</div>'
      : '<div class="cdt-cinza" data-sdprop>proprietário: só o administrador e os técnicos responsáveis veem</div>'; },
  _imovelTxt(id, l) { const E = x => this.esc(x); return 'Cadastro principal nº ' + E(id) + ' · identificação do lote ' + E(l.identificacao || l.cod_lote || '—') + ' · inscrição imobiliária <b>' + E(l.inscricao || '—') + '</b>'; },
  _camposSol(box, d, pode, opts) {
    const E = x => this.esc(x), f = d.formulario, val = Object.assign({}, f.valores || {}), ro = pode ? '' : ' disabled', st = {};
    const ob = k => (Object.prototype.hasOwnProperty.call(f.obrigatorios || {}, k) ? f.obrigatorios[k] : (f.campos.find(c => c.chave === k) || {}).obrigatorio);
    let grupo = null;
    box.innerHTML = f.campos.map(c => {
      let h = ''; if (c.grupo && c.grupo.item !== grupo) { grupo = c.grupo.item; h += '<h4 style="margin:10px 0 2px">' + E(c.grupo.nome) + '</h4>'; } else if (!c.grupo) grupo = null;
      const k = E(c.chave), v = val[c.chave], nm = 'prc-sr-' + c.chave.replace(/\./g, '__');
      let inp;
      if (c.tipo === 'texto') inp = '<input type="text" data-r="' + k + '" style="width:260px" value="' + E(v == null ? '' : v) + '"' + (c.mascara === 'cpf' ? ' maxlength="14" data-mask="cpf"' : c.mascara === 'telefone' ? ' maxlength="15" data-mask="telefone"' : '') + ro + '>';
      else if (c.tipo === 'multipla') inp = c.opcoes.map(o => '<label style="margin-right:10px"><input type="checkbox" data-r="' + k + '" value="' + E(o) + '"' + (Array.isArray(v) && v.includes(o) ? ' checked' : '') + ro + '> ' + E(o) + '</label>').join('');
      else if (c.tipo === 'unica') inp = c.opcoes.map(o => '<label style="margin-right:10px"><input type="radio" name="' + nm + '" data-r="' + k + '" value="' + E(o) + '"' + (v === o ? ' checked' : '') + ro + '> ' + E(o) + '</label>').join('');
      else if (c.tipo === 'arquivo') { st[c.chave] = v || null; inp = '<span data-rv="' + k + '">' + (v ? '<button class="cdt-b" data-sdarq="' + E(v.arquivo_id) + '">' + E(v.nome) + '</button>' : '<span class="cdt-cinza">nenhum arquivo</span>') + '</span>' + (pode ? ' <input type="file" data-rarq="' + k + '" accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg">' : ''); }
      else if (c.tipo === 'data') inp = '<input type="date" data-r="' + k + '" value="' + E(v || '') + '"' + ro + '>';
      else if (c.tipo === 'mapa') { st[c.chave] = v || null; inp = (pode ? '<button class="cdt-b" data-rmapa="' + k + '">📍 Marcar no mapa</button> ' : '') + '<span data-rv="' + k + '">' + (v ? E(Number(v.lat).toFixed(6) + ', ' + Number(v.lon).toFixed(6)) : '') + '</span>'; }
      else if (c.tipo === 'imovel') { st[c.chave] = v || null; const l = v ? (d.imoveis || {})[v.lote_id] || {} : null;
        inp = (pode ? '<button class="cdt-b" data-rimc="' + k + '">🖱 Escolher no mapa</button> <input type="text" data-rbusca="' + k + '" placeholder="ou pesquise a inscrição" style="width:180px"> <button class="cdt-b" data-rbus="' + k + '">Pesquisar</button> ' : '') +
          '<span data-rv="' + k + '">' + (v ? this._imovelTxt(v.lote_id, l) : '') + '</span>' + (v ? this._donos(l) : '') + '<div data-rres="' + k + '"></div>'; }
      return h + '<div class="prc-q" data-q="' + k + '"><label>' + E(c.rotulo) + (ob(c.chave) ? ' <span class="prc-err">*</span>' : '') + '</label>' + inp + '<div class="prc-e" data-rerr="' + k + '"></div></div>';
    }).join('');
    this._mascaras(box);
    const sel = s => box.querySelector(s), C = this._C();
    box.querySelectorAll('[data-sdarq]').forEach(b => { b.onclick = () => this._abrirArqSol(d.id, +b.dataset.sdarq); });
    box.querySelectorAll('[data-rarq]').forEach(i => { i.onchange = async () => {
      const k = i.dataset.rarq, a = i.files[0]; if (!a) return;
      const fd = new FormData(); fd.append('campo', k); if (opts && opts.corrigir) fd.append('corrigir', '1'); fd.append('arquivo', a, a.name);
      try {
        const r = await fetch(this._base() + '/solicitacao/' + d.id + '/arquivo', { method: 'POST', headers: C._cab(), body: fd }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'erro ' + r.status);
        st[k] = { arquivo_id: j.id, nome: j.nome }; sel('[data-rv="' + CSS.escape(k) + '"]').innerHTML = '<b>' + E(j.nome) + '</b> <span class="cdt-cinza">(enviado; grave as respostas)</span>'; this._msg('Arquivo ' + j.nome + ' enviado.');
      } catch (e) { this._msg(e.message, true); i.value = ''; }
    }; });
    box.querySelectorAll('[data-rmapa]').forEach(b => { b.onclick = () => this._clique('Clique no mapa para marcar a posição.', ll => { st[b.dataset.rmapa] = { lon: ll.lng, lat: ll.lat }; sel('[data-rv="' + CSS.escape(b.dataset.rmapa) + '"]').textContent = ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6); }); });
    const imovel = (k, l) => { st[k] = { lote_id: l.id }; sel('[data-rv="' + CSS.escape(k) + '"]').innerHTML = this._imovelTxt(l.id, l); sel('[data-rres="' + CSS.escape(k) + '"]').innerHTML = ''; };
    box.querySelectorAll('[data-rimc]').forEach(b => { b.onclick = () => this._clique('Clique no lote do imóvel.', async ll => { try { imovel(b.dataset.rimc, await this._req('GET', '/lote-no-ponto?lon=' + ll.lng + '&lat=' + ll.lat)); } catch (e) { this._msg(e.message, true); } }); });
    box.querySelectorAll('[data-rbus]').forEach(b => { b.onclick = async () => {
      const k = b.dataset.rbus, t = sel('[data-rbusca="' + CSS.escape(k) + '"]').value.trim();
      try {
        const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/busca?q=' + encodeURIComponent(t), { headers: C._cab() }), j = await r.json(); if (!r.ok) throw new Error(j.erro || 'erro ' + r.status);
        const ls = (j.lotes || []).slice(0, 8), res = sel('[data-rres="' + CSS.escape(k) + '"]');
        res.innerHTML = ls.length ? ls.map(l => '<button class="cdt-b" data-rlote="' + l.id + '">' + E(l.inscricao || l.cod_lote || l.id) + '</button>').join(' ') : '<span class="cdt-cinza">nenhum lote encontrado</span>';
        res.querySelectorAll('[data-rlote]').forEach(x => { x.onclick = () => imovel(k, ls.find(l => l.id === +x.dataset.rlote)); });
      } catch (e) { this._msg(e.message, true); }
    }; });
    return { coletar: () => {
      const out = {};
      f.campos.forEach(c => {
        const k = c.chave, ins = [...box.querySelectorAll('[data-r="' + CSS.escape(k) + '"]')];
        if (c.tipo === 'multipla') out[k] = ins.filter(i => i.checked).map(i => i.value);
        else if (c.tipo === 'unica') { const i = ins.find(x => x.checked); if (i) out[k] = i.value; }
        else if (c.tipo === 'arquivo' || c.tipo === 'mapa' || c.tipo === 'imovel') { if (st[k]) out[k] = c.tipo === 'arquivo' ? { arquivo_id: st[k].arquivo_id } : st[k]; }
        else if (ins[0] && ins[0].value !== '•••') out[k] = ins[0].value;
        else if (ins[0]) out[k] = val[k];   // campo escondido para quem não vê dados pessoais: não muda
      });
      return out;
    } };
  },
});

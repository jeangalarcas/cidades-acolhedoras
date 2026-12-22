/**
 * SGA — Consultas locacionais da REDESIM (F139: Planalto nº 180 a 191; Nova Prata NP54) · servidor: server/routes/locacional.js
 *
 * • Lista das consultas recebidas, com filtro por protocolo, data, solicitante e status, páginas e exportação em CSV.
 * • Cada consulta com o imóvel, as atividades (CNAE) e o que a tabela de atividades de cada zona diz, o motivo e o histórico.
 * • Quem tem a permissão defere ou indefere as que estão "em análise" (o indeferimento pede o motivo), vincula o lote quando
 *   o imóvel não foi localizado e registra consulta recebida por outro meio; o administrador reabre e configura a integração
 *   (liga o recebimento, liga a resposta automática e gera a chave, mostrada uma única vez).
 * • Camada no mapa com um ponto por consulta, pintado pelo status, que se atualiza sozinha (a cada minuto e ao mover o mapa);
 *   o ponto mostra o código, a data e o status de cada consulta daquele lote.
 * • CPF, e-mail e telefone do solicitante só chegam à tela do administrador e dos técnicos responsáveis (o servidor decide).
 */
window.Locacional = {
  _s: { aba: 'lista', f: {}, pagina: 1 }, _perm: null, _camada: null, _legenda: null, _onMove: null, _timer: null, _onClique: null, _mapaCam: null, _atualizadoEm: null,
  CORES: { em_analise: '#b7791f', deferido: '#1f8a4c', indeferido: '#c0392b' },
  INTERVALO_MS: 60000,
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _base() { const C = this._C(); return C._API + '/api/redesim/' + C._ibge + '/painel'; },
  async _req(metodo, caminho, corpo, bruto) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    if (bruto && r.ok) return r;
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('loc-msg'); if (m) { m.textContent = t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _data(d, soDia) { if (!d) return ''; const o = { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }; if (!soDia) Object.assign(o, { hour: '2-digit', minute: '2-digit' }); return new Date(d).toLocaleString('pt-BR', o); },
  _pilula(st, txt) { return '<span class="loc-st" data-st="' + st + '" style="background:' + this.CORES[st] + '">' + this.esc(txt) + '</span>'; },
  _css() {
    if (document.getElementById('loc-css')) return;
    const s = document.createElement('style'); s.id = 'loc-css';
    s.textContent = ['#loc-modal .cdt-folha{width:min(1180px,calc(100% - 24px));padding:12px 14px}', '#loc-modal .loc-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0;background:#fff;color:#222}',
      '#loc-modal .loc-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:4px 0}', '#loc-modal label{font-size:12px;color:#444;display:flex;flex-direction:column;gap:2px}',
      '#loc-modal input[type=text],#loc-modal input[type=email],#loc-modal input[type=date],#loc-modal select,#loc-modal textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222}',
      '#loc-modal .loc-rol{overflow-x:auto}', '#loc-modal table.loc-t{border-collapse:collapse;width:100%;font-size:12.5px;color:#222}', '#loc-modal .loc-t th,#loc-modal .loc-t td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}',
      '#loc-modal .loc-t th{background:#f4f6f5;white-space:nowrap}', '.loc-st{display:inline-block;padding:1px 8px;border-radius:10px;color:#fff;font-size:12px;font-weight:600;white-space:nowrap}',
      '#loc-modal .loc-abas{display:flex;gap:4px;flex-wrap:wrap;margin:2px 0 6px}', '#loc-modal .loc-abas button[aria-selected=true]{background:#1f6f43;color:#fff;border-color:#1f6f43}',
      '#loc-modal .loc-chips{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:#333;margin:4px 0}', '#loc-modal .loc-dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;font-size:13px;margin:0}', '#loc-modal .loc-dl dt{color:#555}', '#loc-modal .loc-dl dd{margin:0;word-break:break-word}',
      '#loc-modal .loc-chave{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;background:#fff8e1;border:1px solid #e0c36a;border-radius:4px;padding:6px 8px;word-break:break-all;user-select:all;color:#222}',
      '#loc-modal code{background:#f1f3f2;padding:1px 4px;border-radius:3px;font-size:12px;word-break:break-all}', '#loc-modal .loc-av{font-size:12.5px;color:#7a4b00;margin:4px 0}',
      '.loc-legenda{background:#fff;padding:6px 8px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:12px;color:#222;line-height:18px}', '.loc-cor{display:inline-block;width:11px;height:11px;border-radius:50%;vertical-align:middle;margin-right:4px}',
      '.loc-pop{font-size:12.5px;color:#222;min-width:190px}', '.loc-pop div{margin:3px 0}', '.loc-pop a{cursor:pointer;color:#1a5fb4;text-decoration:underline}'].join('');
    document.head.appendChild(s);
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrirJanela(op) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para ver as consultas locacionais.', true);
    this._css();
    let r;
    try { r = await this._req('GET', '/consultas' + this._consulta(1)); }
    catch (e) { return C._status(e.status === 503 ? 'As consultas locacionais ainda não foram habilitadas neste ambiente.' : 'Consultas locacionais: ' + e.message, true); }
    this._perm = { admin: !!r.admin, decidir: !!r.decidir, pessoais: !!r.pessoais }; this._st = r.status;
    let d = document.getElementById('loc-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'loc-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Consultas locacionais — REDESIM</b><span style="flex:1"></span><button class="cdt-b" id="loc-fechar">Fechar</button></div>' +
      '<div class="cdt-folha"><div class="loc-abas" role="tablist"></div><div id="loc-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="loc-corpo"></div></div></div>';
    d.querySelector('#loc-fechar').onclick = () => this.fechar();
    if (op && op.consulta) return this._detalhe(op.consulta);
    this._lista(r);
  },
  fechar() { this._fimClique(); const d = document.getElementById('loc-modal'); if (d) d.remove(); },
  _ocultar(on) { const d = document.getElementById('loc-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _corpo() { return document.getElementById('loc-corpo'); },
  _abas(atual) {
    const el = document.querySelector('#loc-modal .loc-abas'); if (!el) return; this._s.aba = atual;
    const abas = [['lista', 'Consultas']]; if (this._perm.decidir) abas.push(['nova', 'Registrar consulta']); if (this._perm.admin) abas.push(['integracao', 'Integração']);
    el.innerHTML = abas.map(a => '<button class="cdt-b" role="tab" data-aba="' + a[0] + '" aria-selected="' + (a[0] === atual) + '">' + a[1] + '</button>').join('');
    el.querySelectorAll('button').forEach(b => { b.onclick = () => { this._msg(''); ({ lista: () => this._lista(), nova: () => this._formNova(), integracao: () => this._integracao() })[b.dataset.aba](); }; });
  },
  _consulta(pagina, extra) {
    const f = this._s.f, p = [];
    for (const k of ['protocolo', 'de', 'ate', 'solicitante', 'status']) if (f[k]) p.push(k + '=' + encodeURIComponent(f[k]));
    if (pagina > 1) p.push('pagina=' + pagina); if (extra) p.push(extra);
    return p.length ? '?' + p.join('&') : '';
  },

  /* ── lista com os filtros (nº 183 a 186) ───────────────────────────────── */
  async _lista(pronto) {
    const el = this._corpo(), E = x => this.esc(x), f = this._s.f; this._abas('lista');
    let r = pronto;
    if (!r) { el.innerHTML = '<div class="cdt-nota">Carregando…</div>'; try { r = await this._req('GET', '/consultas' + this._consulta(this._s.pagina)); } catch (e) { el.innerHTML = ''; return this._msg(e.message, true); } }
    this._s.pagina = r.pagina;
    if (this._camada && this._mapaCam !== this._m()) this.tirarDoMapa();
    const paginas = Math.max(1, Math.ceil(r.total / r.por_pagina)), noMapa = !!this._camada;
    el.innerHTML =
      '<div class="loc-chips" id="loc-tot">' + Object.keys(r.status).map(s => '<span>' + this._pilula(s, r.status[s]) + ' <b data-tot="' + s + '">' + r.por_status[s] + '</b></span>').join('') + '</div>' +
      '<div class="loc-cx"><div class="loc-lin">' +
        '<label>Protocolo<input type="text" id="loc-fprot" autocomplete="off" value="' + E(f.protocolo || '') + '" style="width:150px"></label>' +
        '<label>Recebida de<input type="date" id="loc-fde" value="' + E(f.de || '') + '"></label><label>até<input type="date" id="loc-fate" value="' + E(f.ate || '') + '"></label>' +
        '<label>Solicitante ou empresa<input type="text" id="loc-fsol" autocomplete="off" value="' + E(f.solicitante || '') + '" style="width:200px"></label>' +
        '<label>Status<select id="loc-fst"><option value="">todos</option>' + Object.keys(r.status).map(s => '<option value="' + s + '"' + (f.status === s ? ' selected' : '') + '>' + E(r.status[s]) + '</option>').join('') + '</select></label>' +
        '<button class="cdt-b cdt-pri" id="loc-filtrar">Filtrar</button><button class="cdt-b" id="loc-limpar">Limpar</button><span style="flex:1"></span>' +
        '<button class="cdt-b" id="loc-csv" title="Exporta em CSV as consultas do filtro (até 5.000)">⬇ CSV</button>' +
        '<button class="cdt-b" id="loc-mapa" aria-pressed="' + noMapa + '" title="Camada com um ponto por consulta, pintado pelo status; atualiza sozinha a cada minuto e ao mover o mapa">' + (noMapa ? '🗺 Tirar do mapa' : '🗺 Mostrar no mapa') + '</button></div></div>' +
      '<div class="loc-rol"><table class="loc-t" id="loc-tab"><thead><tr><th>Protocolo</th><th>Recebida em</th><th>Solicitante</th><th>Nome empresarial</th><th>Atividades (CNAE)</th><th>Status</th><th>Resposta</th><th></th></tr></thead><tbody>' +
      (r.consultas.length ? r.consultas.map(c => '<tr data-id="' + c.id + '"><td><b>' + E(c.protocolo) + '</b>' + (c.origem === 'manual' ? '<br><span style="color:#666;font-size:11.5px">registrada no SGA</span>' : '') + '</td><td>' + E(this._data(c.recebida_em)) + '</td>' +
        '<td>' + E(c.solicitante.nome || '—') + (c.solicitante.documento ? '<br><span style="color:#555">' + E(c.solicitante.documento) + '</span>' : c.solicitante.documento_restrito ? '<br><span style="color:#777" title="O CPF só aparece para o administrador e os técnicos responsáveis">CPF restrito</span>' : '') + '</td>' +
        '<td>' + E(c.nome_empresarial || '—') + '</td><td>' + c.atividades.map(a => E(a.cnae_formatado) + (a.principal ? ' <span title="atividade principal">★</span>' : '')).join('<br>') + '</td>' +
        '<td>' + this._pilula(c.status, c.status_texto) + '</td><td>' + (c.status === 'em_analise' ? '' : c.automatica ? 'automática' : 'analista') + '</td>' +
        '<td style="white-space:nowrap"><button class="cdt-b loc-ver">Abrir</button>' + (c.lote_id != null ? ' <button class="cdt-b loc-ir" title="Ver o lote no mapa">📍</button>' : '') + '</td></tr>').join('')
        : '<tr><td colspan="8" class="cdt-nota">Nenhuma consulta' + (Object.keys(f).some(k => f[k]) ? ' com esses filtros.' : ' recebida até agora.') + '</td></tr>') + '</tbody></table></div>' +
      '<div class="loc-lin" style="justify-content:space-between"><span id="loc-cont" style="font-size:12.5px;color:#444">' + r.total + ' consulta(s)' + (paginas > 1 ? ' · página ' + r.pagina + ' de ' + paginas : '') + '</span>' +
      (paginas > 1 ? '<span><button class="cdt-b" id="loc-ant"' + (r.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button> <button class="cdt-b" id="loc-prox"' + (r.pagina >= paginas ? ' disabled' : '') + '>Próxima ›</button></span>' : '') + '</div>';
    const ler = () => { this._s.f = { protocolo: el.querySelector('#loc-fprot').value.trim(), de: el.querySelector('#loc-fde').value, ate: el.querySelector('#loc-fate').value, solicitante: el.querySelector('#loc-fsol').value.trim(), status: el.querySelector('#loc-fst').value }; this._s.pagina = 1; };
    el.querySelector('#loc-filtrar').onclick = () => { ler(); this._msg(''); this._lista(); };
    el.querySelectorAll('#loc-fprot,#loc-fsol').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') { ler(); this._msg(''); this._lista(); } }; });
    el.querySelector('#loc-limpar').onclick = () => { this._s.f = {}; this._s.pagina = 1; this._msg(''); this._lista(); };
    el.querySelector('#loc-csv').onclick = () => { ler(); this._csv(); };
    el.querySelector('#loc-mapa').onclick = () => { if (this._camada) { this.tirarDoMapa(); this._lista(); } else { this.mostrarNoMapa(); this._lista(); } };
    const ant = el.querySelector('#loc-ant'), prox = el.querySelector('#loc-prox');
    if (ant) ant.onclick = () => { this._s.pagina = r.pagina - 1; this._lista(); }; if (prox) prox.onclick = () => { this._s.pagina = r.pagina + 1; this._lista(); };
    el.querySelectorAll('tr[data-id]').forEach(tr => {
      const id = Number(tr.dataset.id); tr.querySelector('.loc-ver').onclick = () => this._detalhe(id);
      const ir = tr.querySelector('.loc-ir'); if (ir) ir.onclick = () => this._irPara(id);
    });
  },
  async _csv() {
    try {
      const r = await this._req('GET', '/consultas' + this._consulta(1, 'formato=csv'), null, true), blob = await r.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'consultas-locacionais-' + this._C()._ibge + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      this._msg('CSV gerado com as consultas do filtro.');
    } catch (e) { this._msg(e.message, true); }
  },

  /* ── uma consulta ──────────────────────────────────────────────────────── */
  _SIT: { permitido: 'permitida', permissivel: 'permissível', proibido: 'proibida', nao_previsto: 'não prevista na tabela' },
  _EV: { recebida: 'Recebida', resposta_automatica: 'Resposta automática', deferida: 'Deferida', indeferida: 'Indeferida', reaberta: 'Reaberta', lote_vinculado: 'Lote vinculado' },
  async _detalhe(id, aviso) {
    const el = this._corpo(), E = x => this.esc(x); this._abas('lista');
    el.innerHTML = '<div class="cdt-nota">Carregando…</div>';
    let r; try { r = await this._req('GET', '/consulta/' + id); } catch (e) { el.innerHTML = '<button class="cdt-b" id="loc-volta">‹ Voltar à lista</button>'; el.querySelector('#loc-volta').onclick = () => this._lista(); return this._msg(e.message, true); }
    const c = r.consulta, a = c.analise || {}, s = c.solicitante, en = c.endereco || {}, emAnalise = c.status === 'em_analise';
    this._d = c;
    const linha = (t, v) => (v == null || v === '' ? '' : '<dt>' + t + '</dt><dd>' + v + '</dd>');
    const endereco = [en.logradouro, en.numero, en.complemento, en.bairro, en.cep].filter(Boolean).join(', ');
    const zonas = a.zonas || [];
    el.innerHTML =
      '<div class="loc-lin"><button class="cdt-b" id="loc-volta">‹ Voltar à lista</button><b style="font-size:15px" id="loc-prot">' + E(c.protocolo) + '</b> <span id="loc-status">' + this._pilula(c.status, c.status_texto) + '</span>' +
        '<span style="color:#555;font-size:12.5px">' + (emAnalise ? '' : c.automatica ? 'resposta automática' : 'decidida por ' + E(c.decidida_por || 'analista')) + (c.decidida_em ? ' em ' + E(this._data(c.decidida_em)) : '') + '</span><span style="flex:1"></span>' +
        (c.lote_id != null ? '<button class="cdt-b" id="loc-ir">📍 Ver no mapa</button>' : '') + '</div>' +
      '<div class="loc-cx"><dl class="loc-dl">' + linha('Recebida em', E(this._data(c.recebida_em)) + (c.origem === 'manual' ? ' · registrada no SGA' + (c.registrada_por ? ' por ' + E(c.registrada_por) : '') : ' · recebida do integrador')) + linha('Tipo', E(c.tipo)) +
        linha('Solicitante', E(s.nome)) + linha('Documento', s.documento ? E(s.documento) : s.documento_restrito ? '<i id="loc-docr">restrito (CPF: só o administrador e os técnicos responsáveis veem)</i>' : '') +
        linha('E-mail', E(s.email)) + linha('Telefone', E(s.telefone)) + (s.contato_restrito ? linha('Contato', '<i id="loc-contr">restrito (só o administrador e os técnicos responsáveis veem)</i>') : '') +
        linha('Nome empresarial', E(c.nome_empresarial)) + linha('Inscrição imobiliária', E(c.inscricao_imobiliaria)) + linha('Cadastro imobiliário', E(c.cadastro_imobiliario)) + linha('Endereço informado', E(endereco)) +
        linha('Área do estabelecimento', c.area_m2 == null ? '' : String(c.area_m2).replace('.', ',') + ' m²') + linha('Observação', E(c.observacao)) +
        linha('Lote no cadastro', a.lote ? 'id ' + a.lote.id + (a.lote.cod_lote ? ' · lote ' + E(a.lote.cod_lote) : '') + (a.lote.inscricao ? ' · inscrição ' + E(a.lote.inscricao) : '') + ' · ' + String(a.lote.area_m2).replace('.', ',') + ' m²' : c.lote_id != null ? 'id ' + c.lote_id : '<i id="loc-semlote">não localizado</i>') +
        linha('Zona(s)', zonas.length ? zonas.map(z => '<b>' + E(z.sigla) + '</b>' + (z.nome ? ' — ' + E(z.nome) : '') + ' (' + String(z.pct).replace('.', ',') + '% do lote)' + (z.base_legal ? ' · base legal: ' + E(z.base_legal) : ' · <span style="color:#7a4b00">sem base legal cadastrada</span>')).join('<br>') : '') + '</dl></div>' +
      '<div class="loc-cx"><b>Atividades e o que a tabela de cada zona diz</b><div class="loc-rol"><table class="loc-t" id="loc-ativ"><thead><tr><th>CNAE</th>' + (zonas.length ? zonas.map(z => '<th>' + E(z.sigla) + '</th>').join('') : '<th>Zona</th>') + '</tr></thead><tbody>' +
        c.atividades.map(at => { const an = (a.atividades || []).find(x => x.cnae === at.cnae);
          return '<tr><td>' + E(at.cnae_formatado) + (at.principal ? ' ★' : '') + (at.descricao ? '<br><span style="color:#555">' + E(at.descricao) + '</span>' : '') + '</td>' +
            (zonas.length ? zonas.map(z => { const x = an && an.zonas.find(q => q.sigla === z.sigla); return '<td data-sit="' + (x ? x.situacao : '') + '">' + (x ? E(this._SIT[x.situacao]) + (x.regra_cnae ? ' <span style="color:#666">(regra ' + E(x.regra_cnae) + ')</span>' : '') + (x.condicao ? '<br><span style="color:#7a4b00">' + E(x.condicao) + '</span>' : '') : '—') + '</td>'; }).join('') : '<td>—</td>') + '</tr>'; }).join('') +
        '</tbody></table></div>' + (a.avisos || []).map(v => '<div class="loc-av">⚠ ' + E(v) + '</div>').join('') + '</div>' +
      (c.motivo || c.orientacoes ? '<div class="loc-cx" id="loc-res">' + (c.motivo ? '<div><b>' + (c.status === 'indeferido' ? 'Motivo do indeferimento' : c.status === 'deferido' ? 'Fundamento' : 'Por que está em análise') + ':</b> <span id="loc-motivo">' + E(c.motivo) + '</span></div>' : '') +
        (c.orientacoes ? '<div><b>Orientações:</b> <span id="loc-orient">' + E(c.orientacoes) + '</span></div>' : '') + '</div>' : '') +
      '<div id="loc-acoes"></div>' +
      '<div class="loc-cx"><b>Histórico</b><div class="loc-rol"><table class="loc-t" id="loc-hist"><tbody>' + r.eventos.map(e => '<tr><td style="white-space:nowrap">' + E(this._data(e.feito_em)) + '</td><td><b>' + E(this._EV[e.tipo] || e.tipo) + '</b>' +
        (e.para && e.tipo !== 'lote_vinculado' && e.tipo !== 'recebida' ? ' → ' + E(this._st[e.para] || e.para) : '') + '</td><td>' + E(e.automatico ? 'sistema' : e.por || '') + '</td><td>' + E(e.motivo || '') + '</td></tr>').join('') + '</tbody></table></div></div>';
    el.querySelector('#loc-volta').onclick = () => { this._msg(''); this._lista(); };
    const ir = el.querySelector('#loc-ir'); if (ir) ir.onclick = () => this._irPara(c.id, c);
    this._acoes(c, a);
    if (aviso) this._msg(aviso);
  },
  _acoes(c, a) {
    const el = document.getElementById('loc-acoes'), E = x => this.esc(x), P = this._perm; if (!el) return;
    if (c.status === 'em_analise' && P.decidir) {
      const sug = a && a.sugestao && a.sugestao !== 'em_analise' && a.lote ? '<div class="loc-av" id="loc-sug" style="color:#1f4f7a">Pela tabela de atividades das zonas, o resultado seria: <b>' + E(this._st[a.sugestao]) + '</b>. A decisão é sua.</div>' : '';
      el.innerHTML = '<div class="loc-cx"><b>Decidir</b>' + sug +
        '<div class="loc-lin"><label style="flex:1;min-width:260px">Motivo (obrigatório para indeferir)<textarea id="loc-dmot" rows="2" maxlength="2000"></textarea></label>' +
        '<label style="flex:1;min-width:220px">Orientações ao requerente (opcional)<textarea id="loc-dori" rows="2" maxlength="2000"></textarea></label></div>' +
        '<div class="loc-lin"><button class="cdt-b cdt-pri" id="loc-deferir">✔ Deferir</button><button class="cdt-b" id="loc-indeferir" style="border-color:#c0392b;color:#c0392b">✖ Indeferir</button><span style="flex:1"></span>' +
        '<label>Lote (id) do cadastro<input type="text" id="loc-vlote" inputmode="numeric" autocomplete="off" style="width:110px" value="' + (c.lote_id == null ? '' : c.lote_id) + '"></label>' +
        '<button class="cdt-b" id="loc-vincular" title="Liga a consulta a um lote do cadastro e refaz a análise pela zona dele">Vincular lote</button><button class="cdt-b" id="loc-vclique" title="Escolher o lote com um clique no mapa">Escolher no mapa</button></div></div>';
      const decidir = async dec => {
        const motivo = el.querySelector('#loc-dmot').value.trim(), orient = el.querySelector('#loc-dori').value.trim();
        if (dec === 'indeferir' && motivo.length < 5) { el.querySelector('#loc-dmot').focus(); return this._msg('informe o motivo do indeferimento (ao menos 5 caracteres)', true); }
        try { await this._req('POST', '/consulta/' + c.id + '/decisao', { decisao: dec, motivo, orientacoes: orient }); this._atualizarCamada(); this._detalhe(c.id, dec === 'deferir' ? 'consulta deferida.' : 'consulta indeferida.'); }
        catch (e) { this._msg(e.message, true); if (e.status === 409) this._detalhe(c.id); }
      };
      el.querySelector('#loc-deferir').onclick = () => decidir('deferir'); el.querySelector('#loc-indeferir').onclick = () => decidir('indeferir');
      el.querySelector('#loc-vincular').onclick = () => { const v = el.querySelector('#loc-vlote').value.trim(); if (!/^[1-9]\d*$/.test(v)) return this._msg('informe o id do lote (só números)', true); this._vincular(c.id, { lote_id: Number(v) }); };
      el.querySelector('#loc-vclique').onclick = () => this._vincularPeloClique(c.id);
    } else if (c.status !== 'em_analise' && P.admin) {
      el.innerHTML = '<div class="loc-cx"><b>Reabrir</b> <span style="font-size:12.5px;color:#555">(só o administrador; volta para “em análise” e fica no histórico)</span>' +
        '<div class="loc-lin"><label style="flex:1;min-width:260px">Motivo da reabertura<input type="text" id="loc-rmot" maxlength="1000" autocomplete="off"></label><button class="cdt-b" id="loc-reabrir">Reabrir</button></div></div>';
      el.querySelector('#loc-reabrir').onclick = async () => {
        const motivo = el.querySelector('#loc-rmot').value.trim(); if (motivo.length < 5) return this._msg('informe o motivo da reabertura (ao menos 5 caracteres)', true);
        try { await this._req('POST', '/consulta/' + c.id + '/reabrir', { motivo }); this._atualizarCamada(); this._detalhe(c.id, 'consulta reaberta: está em análise.'); } catch (e) { this._msg(e.message, true); }
      };
    } else el.innerHTML = '';
  },
  async _vincular(id, corpo) {
    try { const r = await this._req('PUT', '/consulta/' + id + '/lote', corpo); this._atualizarCamada(); this._detalhe(id, 'lote ' + r.consulta.lote_id + ' vinculado. Pela tabela de atividades o resultado seria: ' + r.sugestao.status_texto.toLowerCase() + '.'); return true; }
    catch (e) { this._msg(e.message, true); return false; }
  },
  _fimClique() {
    const C = this._C(), m = this._m(); if (this._onClique && m) m.off('click', this._onClique); this._onClique = null;
    if (C) C._captura = null; if (m) m.getContainer().style.cursor = ''; const b = document.getElementById('loc-barra'); if (b) b.remove();
  },
  _vincularPeloClique(id) {
    const C = this._C(), m = this._m(); if (!m) return; this._fimClique(); this._ocultar(true);
    C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const b = document.createElement('div'); b.id = 'loc-barra'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>Clique no lote da consulta.</b> <span id="loc-bmsg" style="font-size:12px"></span> <button class="cdt-b" id="loc-bfim">Cancelar</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    this._onClique = async e => {
      const msg = document.getElementById('loc-bmsg'); if (msg) msg.textContent = 'Vinculando…';
      this._ocultar(false);
      const ok = await this._vincular(id, { ponto: [e.latlng.lng, e.latlng.lat] });
      if (ok) this._fimClique(); else { this._ocultar(true); if (msg) { const t = (document.getElementById('loc-msg') || {}).textContent || 'não foi possível vincular'; msg.textContent = t; } }
    };
    m.on('click', this._onClique);
    b.querySelector('#loc-bfim').onclick = () => { this._fimClique(); this._ocultar(false); };
  },
  async _irPara(id, c) {
    try { if (!c) c = (await this._req('GET', '/consulta/' + id)).consulta; } catch (e) { return this._msg(e.message, true); }
    const m = this._m(); if (!m || c.lat == null) return this._msg('esta consulta não tem lote no cadastro', true);
    if (!this._camada) this.mostrarNoMapa();
    this._ocultar(true); m.setView([c.lat, c.lon], Math.max(m.getZoom(), 18));
    let b = document.getElementById('loc-voltar'); if (b) b.remove();
    b = document.createElement('div'); b.id = 'loc-voltar'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<button class="cdt-b cdt-pri">‹ Voltar às consultas</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('button').onclick = () => { b.remove(); this._ocultar(false); };
  },

  /* ── registrar consulta recebida por outro meio ────────────────────────── */
  _formNova() {
    const el = this._corpo(); this._abas('nova');
    const campo = (id, rot, larg, extra) => '<label>' + rot + '<input type="text" id="loc-n' + id + '" autocomplete="off" style="width:' + larg + 'px" ' + (extra || '') + '></label>';
    el.innerHTML = '<div class="loc-cx"><div class="cdt-nota" style="margin-bottom:6px">Para consulta que chegou por outro meio (balcão, e-mail). Passa pela mesma análise automática das recebidas do integrador.</div>' +
      '<div class="loc-lin">' + campo('prot', 'Protocolo *', 170, 'maxlength="60"') + campo('tipo', 'Tipo (abertura, alteração…)', 170, 'maxlength="60"') + campo('emp', 'Nome empresarial', 260, 'maxlength="200"') + '</div>' +
      '<div class="loc-lin">' + campo('sol', 'Solicitante', 220, 'maxlength="160"') + campo('doc', 'CPF ou CNPJ', 160, 'maxlength="20"') + '<label>E-mail<input type="email" id="loc-nmail" autocomplete="off" style="width:200px" maxlength="160"></label>' + campo('tel', 'Telefone', 130, 'maxlength="30"') + '</div>' +
      '<div class="loc-lin">' + campo('insc', 'Inscrição imobiliária', 190, 'maxlength="60"') + campo('cad', 'Cadastro imobiliário', 150, 'maxlength="60"') + campo('lote', 'ou lote (id)', 100, 'inputmode="numeric"') + campo('area', 'Área do estabelecimento (m²)', 130) + '</div>' +
      '<div class="loc-lin">' + campo('log', 'Endereço: logradouro', 240, 'maxlength="160"') + campo('num', 'Número', 80, 'maxlength="20"') + campo('comp', 'Complemento', 130, 'maxlength="80"') + campo('bai', 'Bairro', 150, 'maxlength="100"') + campo('cep', 'CEP', 90, 'maxlength="9"') + '</div>' +
      '<div class="loc-lin"><label style="flex:1;min-width:260px">Atividades * — um código CNAE (subclasse, 7 dígitos) por linha; a primeira é a principal<textarea id="loc-ncnae" rows="3" placeholder="4721-1/02"></textarea></label>' +
      '<label style="flex:1;min-width:220px">Observação<textarea id="loc-nobs" rows="3" maxlength="1000"></textarea></label></div>' +
      '<div class="loc-lin"><button class="cdt-b cdt-pri" id="loc-ngravar">Registrar e analisar</button></div></div>';
    const v = id => el.querySelector('#loc-n' + id).value.trim();
    el.querySelector('#loc-ngravar').onclick = async () => {
      const cnaes = el.querySelector('#loc-ncnae').value.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
      const corpo = { protocolo: v('prot'), tipo: v('tipo'), nome_empresarial: v('emp'), solicitante: { nome: v('sol'), documento: v('doc'), email: v('mail'), telefone: v('tel') },
        imovel: { inscricao: v('insc'), cadastro: v('cad'), lote_id: v('lote') || null, endereco: { logradouro: v('log'), numero: v('num'), complemento: v('comp'), bairro: v('bai'), cep: v('cep') } },
        atividades: cnaes.map((c, i) => ({ cnae: c, principal: i === 0 })), area_m2: v('area') || null, observacao: el.querySelector('#loc-nobs').value.trim() };
      try { const r = await this._req('POST', '/consultas', corpo); this._atualizarCamada(); this._detalhe(r.consulta.id, 'consulta registrada: ' + r.consulta.status_texto.toLowerCase() + '.'); }
      catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── integração (administrador) ────────────────────────────────────────── */
  async _integracao(chaveNova) {
    const el = this._corpo(), E = x => this.esc(x), C = this._C(); this._abas('integracao');
    let r; try { r = await this._req('GET', '/integracao'); } catch (e) { el.innerHTML = ''; return this._msg(e.message, true); }
    const url = t => C._API + t.replace(/^(GET|POST) /, '');
    el.innerHTML = '<div class="loc-cx"><b>Recebimento das consultas</b>' +
      '<div class="loc-lin" style="align-items:center"><span id="loc-iest">' + (r.ativa ? '<span class="loc-st" style="background:#1f8a4c">ligado</span>' : '<span class="loc-st" style="background:#777">desligado</span>') + '</span>' +
        '<button class="cdt-b" id="loc-iativa"' + (!r.ativa && !r.tem_chave ? ' disabled title="Gere a chave antes de ligar"' : '') + '>' + (r.ativa ? 'Desligar o recebimento' : 'Ligar o recebimento') + '</button>' +
        '<label style="flex-direction:row;align-items:center;gap:6px;font-size:13px;color:#222"><input type="checkbox" id="loc-iauto"' + (r.resposta_automatica ? ' checked' : '') + '> Responder automaticamente pelo zoneamento</label></div>' +
      '<div class="cdt-nota">Com a resposta automática ligada: <b>deferido</b> quando todas as atividades estão “permitido” na zona do lote; <b>indeferido</b> quando alguma está “proibido” e a zona tem a base legal cadastrada; <b>em análise</b> em todos os outros casos. ' +
        'As regras são as que o município cadastrou em “Zonas e regras”; o sistema não traz regra de uso do solo nenhuma.</div></div>' +
      '<div class="loc-cx"><b>Chave de integração</b><div class="loc-lin" style="align-items:center"><span id="loc-ichave">' + (r.tem_chave ? 'Chave em uso: termina em <code>' + E(r.chave_final) + '</code>, gerada em ' + E(this._data(r.chave_criada_em)) + (r.chave_criada_por ? ' por ' + E(r.chave_criada_por) : '') : 'Nenhuma chave gerada.') + '</span>' +
        '<button class="cdt-b" id="loc-igerar">' + (r.tem_chave ? 'Gerar outra chave' : 'Gerar a chave') + '</button>' + (r.tem_chave ? '<button class="cdt-b" id="loc-irevogar" style="border-color:#c0392b;color:#c0392b">Revogar</button>' : '') + '</div>' +
        (chaveNova ? '<div class="loc-av">Copie a chave agora: ela não será mostrada de novo. A chave anterior deixou de valer.</div><div class="loc-chave" id="loc-inova">' + E(chaveNova) + '</div><div class="loc-lin"><button class="cdt-b" id="loc-icopiar">Copiar</button></div>' : '') +
        '<div class="cdt-nota">O SGA guarda só o resumo (SHA-256) da chave. Ela vai no cabeçalho <code>' + E(r.cabecalho) + '</code> de cada chamada do integrador.</div></div>' +
      '<div class="loc-cx"><b>Endereços para o integrador</b><dl class="loc-dl" style="margin-top:4px"><dt>Receber a consulta</dt><dd><code>POST ' + E(url(r.rotas.receber)) + '</code></dd><dt>Situação de uma consulta</dt><dd><code>GET ' + E(url(r.rotas.situacao)) + '</code></dd>' +
        '<dt>Endereço do imóvel</dt><dd><code>GET ' + E(url(r.rotas.imovel)) + '</code></dd></dl>' +
        '<div class="cdt-nota">O formato das mensagens está em <code>docs/INTEGRACAO-REDESIM.md</code>, no repositório do SGA. É um formato próprio do SGA: o Integrador Estadual da REDESIM (a cargo da Junta Comercial) define a interface dele e a entrega ao município conveniado, ' +
        'e a ligação entre os dois precisa ser ajustada com a Junta depois da adesão do município.</div></div>';
    const gravar = async (ativa, auto) => { try { await this._req('PUT', '/integracao', { ativa, resposta_automatica: auto }); this._msg('configuração gravada.'); } catch (e) { this._msg(e.message, true); } this._integracao(); };
    el.querySelector('#loc-iativa').onclick = () => gravar(!r.ativa, el.querySelector('#loc-iauto').checked);
    el.querySelector('#loc-iauto').onchange = e => gravar(r.ativa, e.target.checked);
    el.querySelector('#loc-igerar').onclick = async () => {
      if (r.tem_chave && !confirm('Gerar outra chave? A chave em uso deixa de valer na hora e o integrador precisa receber a nova.')) return;
      try { const k = await this._req('POST', '/integracao/chave'); this._msg('chave gerada.'); this._integracao(k.chave); } catch (e) { this._msg(e.message, true); }
    };
    const rev = el.querySelector('#loc-irevogar');
    if (rev) rev.onclick = async () => { if (!confirm('Revogar a chave? O recebimento é desligado e nenhuma consulta entra até gerar outra chave.')) return; try { await this._req('DELETE', '/integracao/chave'); this._msg('chave revogada; recebimento desligado.'); } catch (e) { this._msg(e.message, true); } this._integracao(); };
    const cop = el.querySelector('#loc-icopiar');
    if (cop) cop.onclick = async () => { try { await navigator.clipboard.writeText(chaveNova); this._msg('chave copiada.'); } catch (_) { this._msg('selecione a chave e copie (Ctrl+C)', true); } };
  },

  /* ── camada no mapa (nº 189 e 190) ─────────────────────────────────────── */
  mostrarNoMapa() {
    const m = this._m(); if (!m) return;
    if (this._camada && this._mapaCam !== m) this.tirarDoMapa();      // a página do mapa foi refeita: a camada antiga ficou no mapa antigo
    if (this._camada) return;
    this._css();
    this._camada = L.layerGroup().addTo(m); this._mapaCam = m;
    this._legenda = L.control({ position: 'bottomright' });
    this._legenda.onAdd = () => { const d = L.DomUtil.create('div', 'loc-legenda'); d.id = 'loc-legenda'; L.DomEvent.disableClickPropagation(d); return d; };
    this._legenda.addTo(m);
    let espera = null;
    this._onMove = () => { clearTimeout(espera); espera = setTimeout(() => this._atualizarCamada(), 300); };
    m.on('moveend', this._onMove);
    this._timer = setInterval(() => { if (!document.hidden) this._atualizarCamada(); }, this.INTERVALO_MS);
    return this._atualizarCamada();
  },
  tirarDoMapa() {
    const m = this._mapaCam; if (this._onMove && m) m.off('moveend', this._onMove); this._onMove = null;
    if (this._timer) clearInterval(this._timer); this._timer = null;
    try { if (this._camada && m) m.removeLayer(this._camada); if (this._legenda && m) m.removeControl(this._legenda); } catch (_) {}
    this._camada = null; this._legenda = null; this._mapaCam = null;
    const b = document.getElementById('loc-voltar'); if (b) b.remove();
  },
  async _atualizarCamada() {
    const m = this._m(); if (!this._camada || !m) return;
    if (this._mapaCam !== m) return this.tirarDoMapa();
    const b = m.getBounds().pad(0.2), st = this._st || { em_analise: 'Em análise', deferido: 'Deferido', indeferido: 'Indeferido' };
    const bbox = [Math.max(-180, b.getWest()), Math.max(-90, b.getSouth()), Math.min(180, b.getEast()), Math.min(90, b.getNorth())].map(v => v.toFixed(6)).join(',');
    let g; try { g = await this._req('GET', '/mapa?bbox=' + bbox); } catch (e) { const d = document.getElementById('loc-legenda'); if (d) d.innerHTML = '<b>Consultas locacionais</b><br><span style="color:#b23b00">' + this.esc(e.message) + '</span>'; return; }
    if (!this._camada) return;
    this._st = g.status || st;
    const porPonto = new Map();      // várias consultas no mesmo lote ficam num só ponto
    g.features.forEach(f => { const k = f.geometry.coordinates.map(v => v.toFixed(7)).join(','); if (!porPonto.has(k)) porPonto.set(k, []); porPonto.get(k).push(f.properties); });
    this._camada.clearLayers(); this._pontos = [];
    const ordem = { em_analise: 0, indeferido: 1, deferido: 2 }, cont = { em_analise: 0, deferido: 0, indeferido: 0 };
    porPonto.forEach((lista, k) => {
      const [lon, lat] = k.split(',').map(Number); lista.forEach(p => { cont[p.status]++; });
      const cor = this.CORES[lista.slice().sort((x, y) => ordem[x.status] - ordem[y.status])[0].status];      // o ponto leva a cor da pendência mais forte: em análise, depois indeferido, depois deferido
      const mk = L.circleMarker([lat, lon], { radius: 8, color: '#fff', weight: 2, fillColor: cor, fillOpacity: 0.95, bubblingMouseEvents: false });
      mk.bindPopup(() => this._popup(lista), { maxWidth: 320 }); mk.bindTooltip(lista.length === 1 ? lista[0].protocolo : lista.length + ' consultas');
      mk.addTo(this._camada); this._pontos.push({ lat, lon, cor, lista });
    });
    this._atualizadoEm = new Date();
    const d = document.getElementById('loc-legenda');
    if (d) d.innerHTML = '<b>Consultas locacionais</b><br>' + Object.keys(this._st).map(s => '<i class="loc-cor" style="background:' + this.CORES[s] + '"></i>' + this.esc(this._st[s]) + ' <b data-leg="' + s + '">' + cont[s] + '</b>').join('<br>') +
      (g.cortado ? '<br><span style="color:#7a4b00">mostrando as ' + g.maximo + ' mais novas: aproxime</span>' : '') + '<br><span style="color:#666" id="loc-leg-hora">atualizado às ' + this._atualizadoEm.toLocaleTimeString('pt-BR') + '</span>';
  },
  _popup(lista) {
    const d = document.createElement('div'); d.className = 'loc-pop';
    d.innerHTML = lista.map(p => '<div data-id="' + p.id + '"><b>' + this.esc(p.protocolo) + '</b> · ' + this.esc(this._data(p.recebida_em, true)) + '<br>' + this._pilula(p.status, p.status_texto) + ' <a role="button" tabindex="0">abrir</a></div>').join('');
    d.querySelectorAll('div[data-id]').forEach(x => { x.querySelector('a').onclick = () => { const m = this._m(); if (m) m.closePopup(); const b = document.getElementById('loc-voltar'); if (b) b.remove();
      if (document.getElementById('loc-modal') && this._perm) { this._ocultar(false); this._detalhe(Number(x.dataset.id)); } else this.abrirJanela({ consulta: Number(x.dataset.id) }); }; });
    return d;
  },
};

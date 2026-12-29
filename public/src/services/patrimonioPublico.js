/**
 * SGA — Patrimônio público (F181: Planalto nº 76 e 77; Nova Prata NP22) · servidor: server/routes/patrimonio.js
 *
 * Os bens imóveis do município no mapa, na cor da finalidade; o clique abre a ficha, com os dados, os registros (incorporação, desincorporação, utilidade pública e
 * concessão), os documentos e o histórico. A situação sai dos registros. A outra parte do ato pode ser dado pessoal: o servidor só a manda para quem pode ver.
 * O desenho no mapa (barra, clique e polígono) é o do cadastro rural.
 */
window.PatrimonioPublico = {
  _d: null, _f: {}, _camada: null, _legenda: null, _mapaCam: null, _pane: null,
  SUGESTOES: ['Administração', 'Assistência social', 'Cemitério', 'Cultura', 'Educação', 'Esporte e lazer', 'Habitação', 'Infraestrutura', 'Praça ou área verde', 'Saúde', 'Sem uso'],
  CORES: ['#1f77b4', '#d62728', '#2ca02c', '#9467bd', '#ff7f0e', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#393b79', '#637939'],
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _data(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : ''; },
  _quando(t) { return new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), form = corpo instanceof FormData; let r;
    try { r = await fetch(C._API + '/api/patrimonio/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo && !form ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? (form ? corpo : JSON.stringify(corpo)) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('pat-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _css() {
    if (document.getElementById('pat-css')) return;
    const s = document.createElement('style'); s.id = 'pat-css';
    s.textContent = ['.pat-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}', '.pat-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.pat-rol{max-height:46vh;overflow:auto}',
      'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}',
      'select,input[type=text],input[type=date],textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%;box-sizing:border-box}', 'h4{margin:10px 0 4px;font-size:13.5px}', 'label{display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap}']
      .map(r => '#pat-modal ' + r).join('') + '.pat-cor{display:inline-block;width:12px;height:12px;border-radius:2px;vertical-align:middle;border:1px solid #666;margin-right:5px}' +
      '.pat-leg{background:#fff;color:#222;padding:8px 10px;border-radius:6px;font:12px/1.5 system-ui,sans-serif;max-width:240px;max-height:45vh;overflow:auto;box-shadow:0 1px 5px rgba(0,0,0,.4)}';
    document.head.appendChild(s);
  },

  /* ── dados e mapa ──────────────────────────────────────────────────────── */
  async _carregar() { this._d = await this._req('GET', ''); this._d.ibge = this._C()._ibge; const o = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }) || a.id - b.id; this._d.finalidades.sort(o); this._d.bens.features.sort((a, b) => o(a.properties, b.properties)); if (this._camada) this.mostrar(); return this._d; },
  _fin(id) { return this._d.finalidades.find(f => f.id === id) || { nome: '—', cor: '#777777' }; },
  _sit(p) { return this._d.situacoes[p.situacao] + (p.concedido ? ' · em concessão' + (p.vence_em ? ' até ' + this._data(p.vence_em) : '') : ''); },
  _estilo(p) {
    const cor = this._fin(p.finalidade_id).cor, fora = p.situacao === 'desincorporado';
    return { color: p.concedido ? '#111111' : cor, weight: p.concedido ? 3 : 2, dashArray: p.situacao === 'utilidade_publica' ? '6 4' : null, fillColor: cor, opacity: fora ? 0.5 : 1, fillOpacity: fora ? 0.08 : p.situacao === 'utilidade_publica' ? 0.2 : 0.5 };
  },
  _passa(p) {
    const f = this._f, t = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return (!f.fin || p.finalidade_id === +f.fin) && (!f.sit || (f.sit === 'concedido' ? p.concedido : p.situacao === f.sit)) && (!f.txt || t([p.nome, p.codigo, p.endereco].join(' ')).includes(t(f.txt)));
  },
  _filtrados() { return this._d.bens.features.filter(f => this._passa(f.properties)); },
  mostrar() {
    const m = this._m(); if (!m || !this._d) return; this.tirar(); this._css();
    if (!m.getPane('patrimonio')) { m.createPane('patrimonio'); m.getPane('patrimonio').style.zIndex = 445; }          // acima dos lotes, para o clique
    const fs = this._filtrados(), C = this._C();
    this._mapaCam = m;
    this._camada = L.geoJSON({ type: 'FeatureCollection', features: fs }, { pane: 'patrimonio', style: f => this._estilo(f.properties),
      pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ radius: 8, pane: 'patrimonio' }, this._estilo(f.properties))),
      onEachFeature: (f, l) => {
        l.bindTooltip(this.esc(f.properties.nome) + '<br>' + this.esc(this._fin(f.properties.finalidade_id).nome), { sticky: true });
        l.on('click', e => { if (C._captura || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return; L.DomEvent.stopPropagation(e); setTimeout(() => m.closePopup(), 0); this.abrir(f.properties.id); });
      } }).addTo(m);
    const conta = new Map(); fs.forEach(f => conta.set(f.properties.finalidade_id, (conta.get(f.properties.finalidade_id) || 0) + 1));
    this._legenda = L.control({ position: 'bottomright' });
    this._legenda.onAdd = () => {
      const d = L.DomUtil.create('div', 'pat-leg'); d.id = 'pat-legenda'; L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
      d.innerHTML = '<b>Patrimônio público</b>' + this._d.finalidades.filter(f => conta.has(f.id)).map(f => '<div><span class="pat-cor" style="background:' + this.esc(f.cor) + '"></span>' + this.esc(f.nome) + ' (' + conta.get(f.id) + ')</div>').join('') + (fs.length ? '' : '<div>Nenhum bem com este filtro.</div>') +
        '<div style="color:#555;margin-top:4px">Contorno preto: em concessão<br>Tracejado: utilidade pública<br>Apagado: desincorporado</div><button type="button" id="pat-tirar" style="margin-top:4px">Tirar do mapa</button>';
      d.querySelector('#pat-tirar').onclick = () => { this.tirar(); const c = document.getElementById('pat-mapa'); if (c) c.checked = false; }; return d;
    };
    this._legenda.addTo(m);
  },
  tirar() {
    const m = this._mapaCam; try { if (this._camada && m) m.removeLayer(this._camada); if (this._legenda && m) m.removeControl(this._legenda); } catch (_) {}
    this._camada = this._legenda = this._mapaCam = null;
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(id) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para ver o patrimônio público.', true);
    this._css(); if (this._d && this._d.ibge !== C._ibge) { this._f = {}; this.tirar(); }
    try { await this._carregar(); } catch (e) { return C._status('Patrimônio público: ' + e.message + '.', true); }
    this._fimMapa(); let d = document.getElementById('pat-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'pat-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Patrimônio público</b><span style="flex:1"></span><button class="cdt-b" id="pat-fechar">Fechar</button></div><div class="cdt-folha"><div id="pat-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="pat-corpo"></div></div></div>';
    d.querySelector('#pat-fechar').onclick = () => this.fechar();
    if (!this._camada) this.mostrar();
    return id ? this._ficha(id) : this._lista();
  },
  fechar() { const d = document.getElementById('pat-modal'); if (d) d.remove(); this._fimMapa(); },
  _ocultar(on) { const d = document.getElementById('pat-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _el() { return document.getElementById('pat-corpo'); },
  _op(l, v) { return l.map(([k, t]) => '<option value="' + this.esc(k) + '"' + (String(v == null ? '' : v) === String(k) ? ' selected' : '') + '>' + this.esc(t) + '</option>').join(''); },

  _lista(aviso) {
    const el = this._el(), d = this._d, E = x => this.esc(x), f = this._f; if (!el) return; this._msg(aviso || '');
    el.innerHTML = '<div class="pat-lin">' + (d.grava ? '<button class="cdt-b cdt-pri" id="pat-novo"' + (d.finalidades.length ? '' : ' disabled title="Cadastre antes uma finalidade"') + '>＋ Novo bem</button><button class="cdt-b" id="pat-fins">Finalidades</button>' : '') +
      '<label><input type="checkbox" id="pat-mapa"' + (this._camada ? ' checked' : '') + '> Mostrar no mapa</label></div>' +
      '<div class="pat-lin"><input type="text" id="pat-ftxt" placeholder="Nome, código ou endereço" aria-label="Procurar" value="' + E(f.txt || '') + '"><select id="pat-ffin" aria-label="Finalidade">' + this._op([['', 'Todas as finalidades']].concat(d.finalidades.map(x => [x.id, x.nome])), f.fin) + '</select>' +
      '<select id="pat-fsit" aria-label="Situação">' + this._op([['', 'Todas as situações'], ['concedido', 'Em concessão']].concat(Object.entries(d.situacoes)), f.sit) + '</select><button class="cdt-b" id="pat-csv">⬇ CSV</button><span id="pat-cont" class="cdt-cinza"></span></div><div class="pat-rol" id="pat-rol"></div>';
    const q = s => el.querySelector(s), linhas = () => {
      const fs = this._filtrados();
      q('#pat-cont').textContent = fs.length + ' de ' + d.bens.features.length + (d.bens.features.length === 1 ? ' bem' : ' bens'); q('#pat-csv').disabled = !fs.length;
      q('#pat-rol').innerHTML = fs.length ? '<table><thead><tr><th>Bem</th><th>Finalidade</th><th>Situação</th><th></th></tr></thead><tbody>' + fs.map(({ properties: p }) => '<tr data-id="' + p.id + '"><td>' + E(p.nome) + (p.codigo ? ' <span class="cdt-cinza">' + E(p.codigo) + '</span>' : '') + (p.endereco ? '<br><span class="cdt-cinza">' + E(p.endereco) + '</span>' : '') +
        '</td><td><span class="pat-cor" style="background:' + E(this._fin(p.finalidade_id).cor) + '"></span>' + E(this._fin(p.finalidade_id).nome) + '</td><td>' + E(this._sit(p)) + '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ficha">Ficha</button> <button class="cdt-b" data-a="ir" title="Ver no mapa" aria-label="Ver no mapa">📍</button></td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">' + (d.bens.features.length ? 'Nenhum bem com este filtro.' : 'Nenhum bem cadastrado.' + (d.grava ? (d.finalidades.length ? ' Use “Novo bem”.' : ' Comece por “Finalidades”.') : '')) + '</div>';
      q('#pat-rol').querySelectorAll('[data-a]').forEach(b => { const id = +b.closest('tr').dataset.id; b.onclick = () => (b.dataset.a === 'ficha' ? this._ficha(id) : this._ir(id)); });
    };
    const filtra = () => { this._f = { txt: q('#pat-ftxt').value.trim(), fin: q('#pat-ffin').value, sit: q('#pat-fsit').value }; linhas(); if (this._camada) this.mostrar(); };
    q('#pat-ftxt').oninput = filtra; q('#pat-ffin').onchange = filtra; q('#pat-fsit').onchange = filtra;
    q('#pat-mapa').onchange = e => (e.target.checked ? this.mostrar() : this.tirar());
    q('#pat-csv').onclick = () => this._csv();
    if (d.grava) { q('#pat-novo').onclick = () => this._form(null); q('#pat-fins').onclick = () => this._finalidades(); }
    linhas();
  },
  _ir(id) {
    const f = this._d.bens.features.find(x => x.properties.id === id), m = this._m(); if (!f || !m) return;
    this.fechar(); if (!this._passa(f.properties)) this._f = {}; this.mostrar();
    if (f.geometry.type === 'Point') m.setView([f.geometry.coordinates[1], f.geometry.coordinates[0]], 18); else m.fitBounds(L.geoJSON(f).getBounds(), { maxZoom: 19 });
  },
  _csv() {
    const c = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };          // sem fórmula na planilha
    const l = [['Código', 'Bem', 'Finalidade', 'Categoria', 'Situação', 'Em concessão', 'Prazo da concessão', 'Endereço']].concat(this._filtrados().map(({ properties: p }) => [p.codigo, p.nome, this._fin(p.finalidade_id).nome, this._d.categorias[p.categoria] || '', this._d.situacoes[p.situacao], p.concedido ? 'sim' : 'não', this._data(p.vence_em), p.endereco]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + l.map(x => x.map(c).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = 'patrimonio-publico-' + this._C()._ibge + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },

  /* ── finalidades ───────────────────────────────────────────────────────── */
  _finalidades(aviso) {
    const el = this._el(), E = x => this.esc(x), fs = this._d.finalidades; this._msg(aviso || '');
    const lin = f => '<tr data-id="' + (f ? f.id : '') + '"><td><input type="color" value="' + E(f ? f.cor : this.CORES[fs.length % this.CORES.length]) + '" aria-label="Cor"></td><td><input type="text" maxlength="60" list="pat-sug" value="' + E(f ? f.nome : '') + '" aria-label="Nome da finalidade" placeholder="Nova finalidade"></td><td>' + (f ? f.bens : '') +
      '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ok">' + (f ? 'Gravar' : 'Incluir') + '</button>' + (f && !f.bens ? ' <button class="cdt-b" data-a="ex">Excluir</button>' : '') + '</td></tr>';
    el.innerHTML = '<div class="pat-lin"><button class="cdt-b" id="pat-volta">‹ Lista</button><b>Finalidades</b></div><div class="cdt-nota">A finalidade dá a cor do bem no mapa. A lista é do município.</div><datalist id="pat-sug">' + this.SUGESTOES.map(s => '<option value="' + E(s) + '">').join('') + '</datalist>' +
      '<table><thead><tr><th>Cor</th><th>Nome</th><th>Bens</th><th></th></tr></thead><tbody>' + fs.map(lin).join('') + lin(null) + '</tbody></table>';
    el.querySelector('#pat-volta').onclick = () => this._lista();
    el.querySelectorAll('[data-a]').forEach(b => { b.onclick = async () => {
      const tr = b.closest('tr'), id = tr.dataset.id, dd = { nome: tr.querySelector('input[type=text]').value, cor: tr.querySelector('input[type=color]').value }, ex = b.dataset.a === 'ex';
      try { await this._req(ex ? 'DELETE' : id ? 'PUT' : 'POST', id ? '/finalidade/' + id : '/finalidades', ex ? undefined : dd); await this._carregar(); this._finalidades(ex ? 'Finalidade excluída.' : 'Finalidade gravada.'); } catch (e) { this._msg(e.message, true); }
    }; });
  },

  /* ── cadastro do bem ───────────────────────────────────────────────────── */
  CAMPOS: [['nome', 'Nome *', 120, 260], ['codigo', 'Código ou tombamento', 40, 130], ['endereco', 'Endereço', 200, 300], ['matricula', 'Matrícula e cartório', 120, 240], ['area_documental_m2', 'Área documental (m²)', 20, 110]],
  _form(b) {
    const el = this._el(), E = x => this.esc(x), d = this._d, o = b || {}; let lugar = null; this._msg('');
    el.innerHTML = '<div class="pat-lin"><button class="cdt-b" id="pat-volta">‹ Voltar</button><b>' + (b ? 'Corrigir ' + E(b.nome) : 'Novo bem') + '</b></div><div class="pat-cx"><div class="pat-lin">' +
      this.CAMPOS.map(([k, t, n, w]) => '<label>' + E(t) + ' <input type="text" data-c="' + k + '" maxlength="' + n + '" style="width:' + w + 'px" value="' + E(o[k] == null ? '' : k === 'area_documental_m2' ? String(o[k]).replace('.', ',') : o[k]) + '"></label>').join('') + '</div>' +
      '<div class="pat-lin"><label>Finalidade * <select data-c="finalidade_id">' + this._op([['', 'Escolha']].concat(d.finalidades.map(f => [f.id, f.nome])), o.finalidade_id) + '</select></label><label title="Código Civil, art. 99">Categoria <select data-c="categoria">' + this._op([['', 'Não informada']].concat(Object.entries(d.categorias)), o.categoria) + '</select></label></div>' +
      '<label style="display:block">Observação<br><textarea data-c="observacao" maxlength="2000" rows="2" style="width:100%">' + E(o.observacao || '') + '</textarea></label>' +
      '<div class="pat-lin"><b>Lugar no mapa' + (b ? '' : ' *') + ':</b> <button class="cdt-b" data-l="lote">Clicar num lote</button><button class="cdt-b" data-l="desenho">Desenhar o contorno</button><button class="cdt-b" data-l="ponto">Marcar um ponto</button> <span id="pat-lugar">' + (b ? 'como está' : 'não marcado') + '</span></div></div>' +
      '<div class="pat-lin"><button class="cdt-b cdt-pri" id="pat-ok">Gravar</button></div>';
    const q = s => el.querySelector(s), fica = (l, t) => { lugar = l; q('#pat-lugar').textContent = t; };
    q('#pat-volta').onclick = () => (b ? this._ficha(b.id) : this._lista());
    const L_ = { lote: () => this._clique('Clique no lote do cadastro.', async ll => { this._msg(''); try { const l = await this._req('GET', '/lote?lon=' + ll.lng + '&lat=' + ll.lat); fica({ lote_id: l.id }, 'lote ' + l.rotulo); } catch (e) { this._msg(e.message, true); } }),
      desenho: () => this._desenhar('Clique nos vértices do bem.', g => fica({ geometry: g }, 'contorno com ' + (g.coordinates[0].length - 1) + ' vértices')),
      ponto: () => this._clique('Clique no lugar do bem.', ll => fica({ geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] } }, 'ponto marcado')) };
    el.querySelectorAll('[data-l]').forEach(x => { x.onclick = () => L_[x.dataset.l](); });
    q('#pat-ok').onclick = async () => {
      const c = Object.assign({}, lugar); el.querySelectorAll('[data-c]').forEach(i => { c[i.dataset.c] = i.value.trim(); }); q('#pat-ok').disabled = true;
      try { const r = await this._req(b ? 'PUT' : 'POST', b ? '/bem/' + b.id : '/bens', c); await this._carregar(); await this._ficha(r.id, b ? 'Dados gravados.' : 'Bem cadastrado. Registre agora a incorporação ou a declaração de utilidade pública.'); }
      catch (e) { this._msg(e.message, true); q('#pat-ok').disabled = false; }
    };
  },

  /* ── ficha ─────────────────────────────────────────────────────────────── */
  async _ficha(id, aviso) {
    const vez = this._vez = (this._vez || 0) + 1; let b;
    try { b = await this._req('GET', '/bem/' + id); } catch (e) { return this._msg(e.message, true); }
    const el = this._el(), d = this._d, E = x => this.esc(x), C = this._C(), n = v => C.num(v, 2); if (!el || vez !== this._vez) return; this._msg(aviso || '');
    const l = (t, v) => (v == null || v === '' ? '' : '<tr><th style="width:32%">' + t + '</th><td>' + v + '</td></tr>'), g = d.grava;
    const parte = r => (r.parte ? '<br>Outra parte: ' + E(r.parte) : r.parte_restrita ? '<br><i title="Só o administrador e os técnicos responsáveis veem">Outra parte: restrita</i>' : '');
    const prazo = r => (r.encerrado_em ? '<br>Encerrada em ' + this._data(r.encerrado_em) + ': ' + E(r.motivo_encerramento || '') : r.fim ? '<br>Prazo: ' + this._data(r.fim) + (r.fim < d.hoje ? ' (vencido)' : '') : '');
    el.innerHTML = '<div class="pat-lin"><button class="cdt-b" id="pat-volta">‹ Lista</button><b id="pat-nome">' + E(b.nome) + '</b><span style="flex:1"></span><button class="cdt-b" id="pat-ir">📍 Ver no mapa</button>' + (g ? '<button class="cdt-b" id="pat-ed">Corrigir</button><button class="cdt-b" id="pat-ex">Excluir</button>' : '') + '</div><div id="pat-cxm"></div>' +
      '<table id="pat-dados"><tbody>' + l('Finalidade', '<span class="pat-cor" style="background:' + E(b.cor) + '"></span>' + E(b.finalidade)) + l('Situação', '<b>' + E(this._sit(b)) + '</b>') + l('Código', E(b.codigo || '')) + l('Categoria (Código Civil, art. 99)', E(d.categorias[b.categoria] || '')) + l('Endereço', E(b.endereco || '')) + l('Matrícula', E(b.matricula || '')) +
      l('Lote do cadastro', E(b.lote || '')) + l('Área no mapa', b.area_m2 == null ? '' : n(b.area_m2) + ' m² · perímetro ' + n(b.perimetro_m) + ' m') + l('Área documental', b.area_documental_m2 == null ? '' : n(b.area_documental_m2) + ' m²') + l('Observação', E(b.observacao || '')) + '</tbody></table>' +
      '<h4>Registros</h4>' + (b.registros.length ? '<table id="pat-regs"><tbody>' + b.registros.map(r => '<tr data-id="' + r.id + '"><td style="white-space:nowrap">' + this._data(r.data) + '</td><td><b>' + E(d.eventos[r.tipo]) + '</b>' + (r.forma ? ' · ' + E(r.forma) : '') + '<br>' + E(r.ato) + (r.valor == null ? '' : ' · R$ ' + n(r.valor)) + parte(r) + prazo(r) + (r.observacao ? '<br>' + E(r.observacao) : '') + '</td><td style="white-space:nowrap">' +
        (g ? (['utilidade_publica', 'concessao'].includes(r.tipo) && !r.encerrado_em ? '<button class="cdt-b" data-a="enc">Encerrar</button> ' : '') + '<button class="cdt-b" data-a="ex">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum registro.</div>') + (g ? '<div class="pat-lin"><button class="cdt-b" id="pat-reg">＋ Registro</button></div>' : '') + '<div id="pat-freg"></div>' +
      (b.documentos ? '<h4>Documentos (' + b.documentos.length + ')</h4>' + (b.documentos.length ? '<table id="pat-docs"><tbody>' + b.documentos.map(x => '<tr data-id="' + x.id + '"><td>' + E(x.nome) + (x.descricao ? '<br><span class="cdt-cinza">' + E(x.descricao) + '</span>' : '') + '</td><td class="cdt-cinza">' + this._quando(x.enviado_em) + '</td><td style="white-space:nowrap"><button class="cdt-b" data-d="abrir">Abrir</button> <button class="cdt-b" data-d="baixar">⬇ Baixar</button>' + (g ? ' <button class="cdt-b" data-d="ex">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum documento.</div>') : '') +
      (g ? '<div class="pat-lin"><input type="file" id="pat-arq" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx" aria-label="Arquivo"><input type="text" id="pat-ddesc" maxlength="300" placeholder="Descrição (opcional)" aria-label="Descrição"><button class="cdt-b" id="pat-env">Enviar documento</button></div>' : '') +
      '<details id="pat-hist"><summary>Histórico (' + b.historico.length + ')</summary><table><tbody>' + b.historico.map(h => '<tr><td style="white-space:nowrap">' + this._quando(h.em) + '</td><td>' + E(h.acao) + (h.detalhe ? ': ' + E(h.detalhe) : '') + '</td><td class="cdt-cinza">' + E(h.por_email || '') + '</td></tr>').join('') + '</tbody></table></details>';
    const q = s => el.querySelector(s), refaz = async (p, t) => { await p; await this._carregar(); await this._ficha(id, t); };
    q('#pat-volta').onclick = () => this._lista(); q('#pat-ir').onclick = () => this._ir(id);
    el.querySelectorAll('[data-d]').forEach(x => { const di = x.closest('tr').dataset.id; x.onclick = async () => {
      if (x.dataset.d === 'ex') return this._motivo('Excluir o documento', 'Apaga o arquivo.', m => refaz(this._req('DELETE', '/documento/' + di, { motivo: m }), 'Documento excluído.'));
      const baixar = x.dataset.d === 'baixar', w = baixar ? null : window.open('', '_blank');          // a aba abre no clique, para o navegador não bloquear
      try { const r = await this._req('GET', '/documento/' + di + '/link' + (baixar ? '?baixar=1' : '')); if (w) { w.opener = null; w.location = r.url; } else location.href = r.url; } catch (e) { if (w) w.close(); this._msg(e.message, true); }
    }; });
    if (!g) return;
    q('#pat-ed').onclick = () => this._form(b); q('#pat-reg').onclick = () => this._formRegistro(b, refaz);
    q('#pat-ex').onclick = () => this._motivo('Excluir o bem', 'Só para cadastro errado: apaga também os documentos. Se o bem saiu do município, registre a desincorporação.', async m => { await this._req('DELETE', '/bem/' + id, { motivo: m }); await this._carregar(); this._lista('Bem excluído.'); });
    el.querySelectorAll('#pat-regs [data-a]').forEach(x => { const ri = x.closest('tr').dataset.id; x.onclick = () => (x.dataset.a === 'ex' ? this._motivo('Excluir o registro', 'Só para lançamento errado.', m => refaz(this._req('DELETE', '/evento/' + ri, { motivo: m }), 'Registro excluído.'))
      : this._motivo('Encerrar', 'Fim da concessão ou revogação da utilidade pública.', (m, dt) => refaz(this._req('PUT', '/evento/' + ri + '/encerrar', { motivo: m, data: dt }), 'Registro encerrado.'), true)); });
    q('#pat-env').onclick = async () => {
      const f = q('#pat-arq').files[0]; if (!f) return this._msg('Escolha o arquivo.', true);
      if (f.size > 10 * 1024 * 1024) return this._msg('O arquivo passa do limite de 10 MB.', true);
      const fd = new FormData(); fd.append('descricao', q('#pat-ddesc').value.trim()); fd.append('arquivo', f, f.name); q('#pat-env').disabled = true; this._msg('Enviando…');
      try { await refaz(this._req('POST', '/bem/' + id + '/documentos', fd), 'Documento enviado.'); } catch (e) { this._msg(e.message, true); q('#pat-env').disabled = false; }
    };
  },
  /** caixa de confirmação com o motivo (e a data) */
  _motivo(titulo, nota, fazer, comData) {
    const cx = document.getElementById('pat-cxm'); if (!cx) return;
    cx.innerHTML = '<div class="pat-cx"><b>' + this.esc(titulo) + '</b><div class="cdt-nota">' + this.esc(nota) + '</div><div class="pat-lin">' + (comData ? '<label>Data <input type="date" id="pat-mdata" max="' + this._d.hoje + '" value="' + this._d.hoje + '"></label>' : '') +
      '<label>Motivo <input type="text" id="pat-mot" maxlength="300" style="width:280px"></label><button class="cdt-b cdt-pri" id="pat-mok">Confirmar</button><button class="cdt-b" id="pat-mno">Cancelar</button></div></div>';
    const q = s => cx.querySelector(s); q('#pat-mot').focus(); cx.scrollIntoView({ block: 'nearest' }); q('#pat-mno').onclick = () => { cx.innerHTML = ''; };
    q('#pat-mok').onclick = async () => { q('#pat-mok').disabled = true; try { await fazer(q('#pat-mot').value.trim(), comData && q('#pat-mdata').value); } catch (e) { this._msg(e.message, true); if (q('#pat-mok')) q('#pat-mok').disabled = false; } };
  },
  _formRegistro(b, refaz) {
    const cx = document.getElementById('pat-freg'), d = this._d, E = x => this.esc(x);
    const pode = b.situacao === 'incorporado' ? ['concessao', 'desincorporacao'] : ['incorporacao', 'utilidade_publica'];          // sugestão; o servidor confere pela data
    const FORMAS = { incorporacao: ['Compra', 'Doação', 'Desapropriação', 'Permuta', 'Loteamento', 'Usucapião'], desincorporacao: ['Venda', 'Doação', 'Permuta'], utilidade_publica: ['Desapropriação', 'Servidão'], concessao: ['Concessão de uso', 'Concessão de direito real de uso', 'Permissão de uso', 'Cessão de uso'] };
    cx.innerHTML = '<div class="pat-cx"><div class="pat-lin"><label>Tipo <select data-r="tipo">' + this._op(Object.entries(d.eventos).sort((x, y) => pode.includes(y[0]) - pode.includes(x[0])), pode[0]) + '</select></label><label>Data do ato <input type="date" data-r="data" max="' + d.hoje + '"></label><label id="pat-lfim">Prazo até <input type="date" data-r="fim"></label></div>' +
      '<div class="pat-lin"><label>Ato * <input type="text" data-r="ato" maxlength="160" style="width:260px" placeholder="Lei, decreto, escritura, contrato…"></label><label>Forma <input type="text" data-r="forma" maxlength="80" list="pat-formas"></label><datalist id="pat-formas"></datalist><label>Valor (R$) <input type="text" data-r="valor" inputmode="decimal" style="width:110px"></label></div>' +
      '<div class="pat-lin">' + (d.pessoais ? '<label title="Só o administrador e os técnicos responsáveis veem">Outra parte 🔒 <input type="text" data-r="parte" maxlength="160" style="width:260px" placeholder="Quem vendeu, doou ou recebeu"></label>' : '') + '<label>Observação <input type="text" data-r="observacao" maxlength="1000" style="width:260px"></label></div>' +
      '<div class="cdt-nota">Não escreva nomes de pessoas no ato nem na observação: esses campos aparecem para todos os usuários.</div><div class="pat-lin"><button class="cdt-b cdt-pri" id="pat-rok">Gravar registro</button><button class="cdt-b" id="pat-rno">Cancelar</button></div></div>';
    const q = s => cx.querySelector(s), tipo = () => { const t = q('[data-r=tipo]').value, p = ['utilidade_publica', 'concessao'].includes(t); q('#pat-lfim').style.display = p ? '' : 'none'; if (!p) q('[data-r=fim]').value = ''; q('#pat-formas').innerHTML = FORMAS[t].map(x => '<option value="' + E(x) + '">').join(''); };
    q('[data-r=tipo]').onchange = tipo; tipo(); q('#pat-rno').onclick = () => { cx.innerHTML = ''; };
    q('#pat-rok').onclick = async () => {
      const c = {}; cx.querySelectorAll('[data-r]').forEach(i => { c[i.dataset.r] = i.value.trim(); }); q('#pat-rok').disabled = true;
      try { await refaz(this._req('POST', '/bem/' + b.id + '/eventos', c), 'Registro gravado.'); } catch (e) { this._msg(e.message, true); if (q('#pat-rok')) q('#pat-rok').disabled = false; }
    };
  },
};
['_barra', '_clique', '_desenhar', '_fimMapa'].forEach(k => { PatrimonioPublico[k] = RuralCadastro[k]; });

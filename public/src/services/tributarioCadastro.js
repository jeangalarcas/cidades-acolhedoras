/**
 * SGA — Integração com o sistema tributário (F137: Planalto nº 173 a 179, Nova Prata NP48) · servidor: server/routes/tributario.js
 *
 * A situação de cada cadastro (pendente, atualizado, pendente com erro), a prioridade e, para o administrador, a configuração do webservice do fornecedor: o pedido é escrito
 * como no manual dele, com {{campo}} onde entra cada dado do cadastro. Na ficha do lote ficam a situação, o envio e a comparação com o que o sistema tributário tem.
 */
window.TributarioCadastro = {
  NOME: { pendente: 'Pendente', atualizado: 'Atualizado', erro: 'Pendente com erro' }, COR: { pendente: '#b26b00', atualizado: '#1f6f43', erro: '#b23b00' },
  EVENTO: { enviado: 'enviado', erro: 'não aceito', pendente: 'posto na fila', prioritario: 'marcado como prioritário', comum: 'deixou de ser prioritário' },
  FONTE: { coluna: 'Lote', sga: 'Medido ou achado pelo SGA', bic: 'Boletim (BIC)', atributo: 'Atributo importado', fixo: 'Valor fixo' }, TIPO: { texto: 'texto', numero: 'número', inteiro: 'inteiro', booleano: 'sim/não' },
  CORPO: { json: 'JSON', xml: 'XML ou SOAP', form: 'Formulário' }, _f: { estado: '', busca: '', prioritario: false, pagina: 1 },

  _C() { return window.CadastroMapa; },
  esc(x) { return this._C().esc(x); },
  _M(t) { return t.charAt(0).toUpperCase() + t.slice(1); },
  _quando(t) { return t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''; },
  async _req(metodo, caminho, corpo, cru) {
    const C = this._C(); let r;
    try { r = await fetch(C._API + '/api/tributario/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw new Error('sem conexão com o servidor'); }
    if (r.ok && cru) return r.blob();
    let j = null; try { j = await r.json(); } catch (_) { /* resposta sem JSON */ }
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || 'erro ' + r.status), { status: r.status });
    return j;
  },
  _q(id) { return document.getElementById('trb-' + id); },
  _msg(t, erro) { const m = this._q('msg'); if (m) { m.textContent = t || ''; m.className = erro ? 'erro' : ''; } },
  _tag(e) { return e ? '<span class="trb-est" style="color:' + this.COR[e] + '">● ' + this.NOME[e] + '</span>' : '<span class="trb-peq">fora da fila</span>'; },
  _sel(id, ops, at) { return '<select id="trb-' + id + '">' + Object.entries(ops).map(([k, t]) => '<option value="' + k + '"' + (k === at ? ' selected' : '') + '>' + this.esc(t) + '</option>').join('') + '</select>'; },

  /* ── janela ─────────────────────────────────────────────────────────── */
  abrir(aba) {
    this._css(); let d = document.getElementById('trb-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'trb-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Integração com o sistema tributário</b><span style="flex:1"></span><button class="cdt-b" id="trb-fechar">Fechar</button></div><div class="cdt-folha"><div id="trb-abas" role="tablist"></div><div id="trb-msg" role="status"></div><div id="trb-corpo"></div></div></div>';
    this._q('fechar').onclick = () => d.remove();
    return aba === 'config' ? this._config() : this._situacao();
  },
  _abas(at, admin) {
    this._q('abas').innerHTML = [['sit', 'Situação']].concat(admin ? [['cfg', 'Configuração']] : []).map(([k, t]) => '<button class="cdt-b" role="tab" id="trb-aba-' + k + '" aria-selected="' + (k === at) + '">' + t + '</button>').join(' ');
    this._q('aba-sit').onclick = () => this._situacao(); if (admin) this._q('aba-cfg').onclick = () => this._config();
  },
  async _situacao(aviso) {
    let s; try { s = await this._req('GET', '/situacao'); } catch (e) { return this._msg(this._M(e.message) + '.', true); }
    this._abas('sit', s.admin); this._msg(aviso);
    const n = v => Number(v).toLocaleString('pt-BR'), dia = s.inicio && s.inicio.split('-').reverse().join('/');
    this._q('corpo').innerHTML = '<div class="trb-cx" id="trb-resumo"><b>' + (s.valendo ? 'Ligada desde ' + dia : s.ativo ? 'Ligada; começa em ' + dia : 'Desligada') + '</b>' + (s.prioridade === 'somente' ? ' · só os cadastros prioritários' : '') + (s.ultimo_envio ? ' · último envio aceito em ' + this._quando(s.ultimo_envio) : '') +
      '<div class="trb-nums">' + Object.keys(this.NOME).map(k => '<button data-est="' + k + '"><b>' + n(s[k]) + '</b> ' + this._tag(k) + '</button>').join('') + '<button data-est="p"><b>' + n(s.prioritarios) + '</b> prioritários</button></div>' +
      (s.admin ? '<div class="cdt-acoes">' + (s.valendo ? '<button class="cdt-b cdt-pri" id="trb-processar">Enviar agora</button>' : '') + (s.erro ? '<button class="cdt-b" id="trb-repor">Pôr na fila os que deram erro</button>' : '') + (s.envio_pronto ? '<button class="cdt-b" id="trb-todos">Pôr todos os lotes na fila</button>' : '') + '</div>' : '') +
      '<div class="cdt-nota">' + (s.valendo ? 'A cada minuto, os cadastros que mudaram entram na fila e até 20 seguem para o sistema tributário, os prioritários antes.' : 'Com a integração desligada, nada é enviado sozinho.') + '</div></div>' +
      '<div class="trb-lin"><select id="trb-estado" aria-label="Situação"><option value="">Todas as situações</option>' + Object.entries(this.NOME).map(([k, t]) => '<option value="' + k + '"' + (this._f.estado === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
      '<label><input type="checkbox" id="trb-prio"' + (this._f.prioritario ? ' checked' : '') + '> Só prioritários</label><input type="search" id="trb-busca" placeholder="Inscrição ou código do lote" aria-label="Buscar" value="' + this.esc(this._f.busca) + '"><button class="cdt-b" id="trb-buscar">Buscar</button><button class="cdt-b" id="trb-csv">⬇ CSV</button></div><div id="trb-lista"></div>';
    const muda = o => { Object.assign(this._f, { pagina: 1 }, o); this._lista(); };
    this._q('estado').onchange = e => muda({ estado: e.target.value }); this._q('prio').onchange = e => muda({ prioritario: e.target.checked }); this._q('buscar').onclick = () => muda({ busca: this._q('busca').value.trim() }); this._q('busca').onkeydown = e => { if (e.key === 'Enter') muda({ busca: e.target.value.trim() }); };
    this._q('resumo').querySelectorAll('[data-est]').forEach(b => { b.onclick = () => { const p = b.dataset.est === 'p'; this._q('estado').value = p ? '' : b.dataset.est; this._q('prio').checked = p; muda({ estado: p ? '' : b.dataset.est, prioritario: p }); }; });
    this._q('csv').onclick = async () => { try { const b = await this._req('GET', '/lista?formato=csv&' + this._filtro(), null, true), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'tributario-' + this._C()._ibge + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } catch (e) { this._msg(this._M(e.message) + '.', true); } };
    const manda = (id, caminho, corpo, dito, pergunta) => { const b = this._q(id); if (b) b.onclick = async () => { if (pergunta && !window.confirm(pergunta)) return; b.disabled = true; this._msg('Aguarde…'); try { await this._situacao(dito(await this._req('POST', caminho, corpo))); } catch (e) { b.disabled = false; this._msg(this._M(e.message) + '.', true); } }; };
    manda('processar', '/processar', {}, r => n(r.enviados) + ' enviados, ' + n(r.erros) + ' com erro.' + (r.parou ? ' O envio parou: ' + r.parou + '.' : ''));
    manda('repor', '/pendentes', { tipo: 'erro' }, r => n(r.na_fila) + ' de volta à fila.'); manda('todos', '/pendentes', { tipo: 'todos' }, r => n(r.na_fila) + ' postos na fila.', 'Pôr na fila todos os lotes do município? Cada um será enviado ao sistema tributário.');
    return this._lista();
  },
  _filtro() { const f = this._f; return 'estado=' + f.estado + '&busca=' + encodeURIComponent(f.busca) + (f.prioritario ? '&prioritario=1' : ''); },
  async _lista() {
    const el = this._q('lista'), vez = this._vez = (this._vez || 0) + 1, E = x => this.esc(x); let l;
    try { l = await this._req('GET', '/lista?pagina=' + this._f.pagina + '&' + this._filtro()); } catch (e) { return this._msg(this._M(e.message) + '.', true); }
    if (vez !== this._vez || !el.isConnected) return;
    const ult = Math.max(1, Math.ceil(l.total / l.por_pagina));
    el.innerHTML = !l.total ? '<div class="cdt-nota">Nenhum cadastro nesta situação.</div>' : '<div class="trb-rol"><table><thead><tr><th>Inscrição</th><th>Situação</th><th>Desde</th><th>Protocolo</th><th>Resposta do sistema tributário</th><th></th></tr></thead><tbody>' + l.itens.map(i => '<tr><td>' + E(i.inscricao || '(sem inscrição)') + (i.prioritario ? ' <span title="Prioritário">⭐</span>' : '') +
      (i.cod_lote ? '<div class="trb-peq">lote ' + E(i.cod_lote) + '</div>' : '') + '</td><td>' + this._tag(i.estado) + (i.estado === 'erro' ? '<div class="trb-peq">' + (i.proxima_em ? 'nova tentativa em ' + this._quando(i.proxima_em) : 'espera correção') + '</div>' : '') + '</td><td>' + this._quando(i.desde) + '</td><td>' + E(i.protocolo || '') + '</td><td>' + E(i.mensagem || '') + '</td><td><button class="cdt-b" data-lote="' + i.lote_id + '">Ficha</button></td></tr>').join('') +
      '</tbody></table></div><div class="trb-lin"><button class="cdt-b" id="trb-ant"' + (l.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span>' + l.total.toLocaleString('pt-BR') + (l.total === 1 ? ' cadastro' : ' cadastros') + ' · página ' + l.pagina + ' de ' + ult + '</span><button class="cdt-b" id="trb-prox"' + (l.pagina >= ult ? ' disabled' : '') + '>Próxima ›</button></div>';
    el.querySelectorAll('[data-lote]').forEach(b => { b.onclick = () => { document.getElementById('trb-modal').remove(); this._C().abrirLote(+b.dataset.lote); }; });
    [['ant', -1], ['prox', 1]].forEach(([k, d]) => { const b = this._q(k); if (b) b.onclick = () => { this._f.pagina += d; this._lista(); }; });
  },

  /* ── configuração ───────────────────────────────────────────────────── */
  async _config(aviso) {
    let c; try { c = await this._req('GET', '/config'); } catch (e) { return this._msg(this._M(e.message) + '.', true); }
    this._abas('cfg', true); this._msg(aviso); this._c = c; const E = x => this.esc(x), en = c.envio, co = c.consulta, v = x => E(x == null ? '' : x);
    const cab = l => (l || []).map(x => x.nome + ': ' + x.valor).join('\n');
    const pedido = (k, p, consulta) => '<div class="trb-form"><label>Método ' + this._sel(k + '-metodo', Object.fromEntries((consulta ? ['GET', 'POST'] : ['POST', 'PUT', 'PATCH']).map(m => [m, m])), p.metodo) + '</label><label data-corpo="' + k + '">Corpo em ' + this._sel(k + '-tipo', this.CORPO, p.tipo) + '</label>' +
      '<label class="trb-largo">Endereço <input id="trb-' + k + '-url" maxlength="600" value="' + v(p.url) + '" placeholder="https://"></label><label class="trb-largo">Cabeçalhos, um por linha (Nome: valor) <textarea id="trb-' + k + '-cab" rows="2" spellcheck="false" placeholder="Authorization: Bearer {{segredo}}">' + E(cab(p.cabecalhos)) + '</textarea></label>' +
      '<label class="trb-largo" data-corpo="' + k + '">Corpo do pedido, como no manual do fornecedor, com {{campo}} onde entra cada dado <textarea id="trb-' + k + '-corpo" rows="8" spellcheck="false">' + E(p.corpo || '') + '</textarea></label>' +
      '<label>Texto da resposta que indica sucesso (opcional) <input id="trb-' + k + '-sucesso" maxlength="200" value="' + v(p.sucesso) + '"></label>' + (consulta ? '' : '<label>Onde está o protocolo <input id="trb-' + k + '-protocolo" maxlength="200" value="' + v(p.protocolo) + '" placeholder="dados.protocolo"></label>') + '<label>Onde está a mensagem de erro <input id="trb-' + k + '-erro" maxlength="200" value="' + v(p.erro) + '" placeholder="erro.mensagem"></label></div>';
    this._q('corpo').innerHTML = '<div class="cdt-nota">Não há um formato nacional para o webservice do sistema tributário: siga o manual do fornecedor do município. O SGA envia um cadastro por pedido.</div>' +
      '<div class="trb-cx"><div class="trb-form"><label class="trb-marca"><input type="checkbox" id="trb-ativo"' + (c.ativo ? ' checked' : '') + '> Integração ligada</label><label>Data de início <input type="date" id="trb-inicio" value="' + v(c.inicio) + '"></label><label>Cadastros prioritários ' + this._sel('prioridade', { primeiro: 'vão antes dos outros', somente: 'só eles são enviados' }, c.prioridade) + '</label></div>' +
      '<div class="cdt-nota">Só entram na fila as mudanças feitas a partir da data de início. Credencial do webservice: <b>' + (c.credencial ? 'está no servidor' : 'não está no servidor') + '</b>. Quem administra o servidor a põe na variável ' + E(c.variavel) + '; no pedido ela é {{segredo}}. Ela não é digitada nem mostrada aqui.</div></div>' +
      '<h4>1. Dados do cadastro</h4><div class="trb-rol"><table id="trb-campos"><thead><tr><th>Nome no pedido</th><th>De onde vem</th><th>Qual</th><th>Tipo</th><th>Obrigatório</th><th>De/para (opcional)</th><th></th></tr></thead><tbody></tbody></table></div><button class="cdt-b" id="trb-mais">＋ Campo</button>' +
      '<div class="cdt-nota">De/para: um por linha, como “Residencial = 1”. Com ele, um valor fora da lista vira erro. Atributos importados podem conter dados pessoais: envie só o que o sistema tributário precisa.</div>' +
      '<h4>2. Envio</h4>' + pedido('e', en, false) + '<h4>3. Consulta, para comparar (opcional)</h4>' + pedido('c', co, true) + '<label class="trb-bloco">O que ler da resposta, um por linha (campo = caminho) <textarea id="trb-leitura" rows="3" spellcheck="false" placeholder="area = imovel.area">' + E((co.leitura || []).map(x => x.campo + ' = ' + x.caminho).join('\n')) + '</textarea></label>' +
      '<div class="cdt-nota">Caminhos: em JSON, “dados.itens[0].numero”; em XML, os nomes dos elementos, sem prefixo, como “resposta.protocolo”.</div><div class="cdt-acoes"><button class="cdt-b cdt-pri" id="trb-gravar">Gravar</button></div>' +
      '<h4>4. Conferir com um imóvel</h4><div class="trb-lin"><input id="trb-insc" placeholder="Inscrição ou código do lote" aria-label="Inscrição ou código do lote"><button class="cdt-b" id="trb-prever">Ver o pedido</button><button class="cdt-b" id="trb-enviar1">Enviar este imóvel</button></div><div class="cdt-nota">Usa a configuração gravada. “Ver o pedido” não envia nada.</div><div id="trb-prova"></div>';
    (c.campos.length ? c.campos : [{ nome: 'inscricao', fonte: 'coluna', chave: 'inscricao', tipo: 'texto', obrigatorio: true }]).forEach(x => this._campo(x));
    this._q('mais').onclick = () => this._campo({ nome: '', fonte: 'coluna', chave: 'inscricao', tipo: 'texto' });
    const corpo = () => ['e', 'c'].forEach(k => { const s = this._q(k + '-metodo').value !== 'GET'; this._q('corpo').querySelectorAll('[data-corpo="' + k + '"]').forEach(e => { e.style.display = s ? '' : 'none'; }); }); this._q('e-metodo').onchange = this._q('c-metodo').onchange = corpo; corpo();
    this._q('gravar').onclick = async () => { const b = this._q('gravar'); b.disabled = true; try { const o = this._ler(); await this._req('PUT', '/config', o); await this._config('Configuração gravada' + (o.ativo ? ' e integração ligada.' : '; a integração está desligada.')); } catch (e) { b.disabled = false; this._msg(this._M(e.message) + '.', true); } const m = this._q('msg'); if (m) m.scrollIntoView({ block: 'nearest' }); };
    const prova = f => async () => { const cx = this._q('prova'); cx.textContent = 'Aguarde…'; try { const C = this._C(), q = this._q('insc').value.trim(); if (!q) throw new Error('informe a inscrição ou o código do lote'); const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/busca?q=' + encodeURIComponent(q), { headers: C._cab() }), j = await r.json(), ls = j.lotes || [], so = x => String(x || '').replace(/[^0-9a-z]/gi, '').toUpperCase(), l = ls.find(x => so(x.inscricao) === so(q) || so(x.cod_lote) === so(q)) || (ls.length === 1 && ls[0]); if (!l) throw new Error(ls.length ? 'mais de um lote começa assim: escreva a inscrição inteira' : 'nenhum lote com essa inscrição ou código'); await f(cx, +l.id); } catch (e) { cx.innerHTML = '<div class="erro">' + E(this._M(e.message)) + '.</div>'; } };
    this._q('prever').onclick = prova(async (cx, id) => { const p = await this._req('POST', '/lote/' + id + '/prever', {}); cx.innerHTML = (p.problemas.length ? '<div class="erro">Não seria enviado: ' + p.problemas.map(E).join('; ') + '.</div>' : '<div>Pronto para envio.</div>') + '<pre>' + E(p.pedido.metodo + ' ' + p.pedido.url + '\n' + Object.entries(p.pedido.cabecalhos).map(x => x.join(': ')).join('\n') + '\n\n' + (p.pedido.corpo || '')) + '</pre>'; });
    this._q('enviar1').onclick = prova(async (cx, id) => { if (!window.confirm('Enviar este imóvel ao sistema tributário agora?')) { cx.textContent = ''; return; } cx.innerHTML = this._resultado(await this._req('POST', '/lote/' + id + '/enviar', {})); });
  },
  _resultado(r) { const E = x => this.esc(x); return r.ok ? '<div style="color:#1f6f43">Aceito pelo sistema tributário' + (r.protocolo ? ', protocolo ' + E(r.protocolo) : '') + '.</div>' : '<div class="erro">' + E(this._M(r.mensagem)) + '.' + (r.proxima_min ? ' O SGA tenta de novo em ' + r.proxima_min + ' minutos, se a integração estiver ligada.' : '') + '</div>'; },
  _campo(x) {
    const E = v => this.esc(v), tr = document.createElement('tr'), fs = this._c.fontes, op = (o, at) => Object.entries(o).map(([k, t]) => '<option value="' + E(k) + '"' + (k === at ? ' selected' : '') + '>' + E(t) + '</option>').join('');
    tr.innerHTML = '<td><input data-k="nome" maxlength="40" aria-label="Nome no pedido" value="' + E(x.nome) + '"></td><td><select data-k="fonte" aria-label="De onde vem">' + op(this.FONTE, x.fonte) + '</select></td><td data-k="qual"></td><td><select data-k="tipo" aria-label="Tipo">' + op(this.TIPO, x.tipo) + '</select></td><td><input type="checkbox" data-k="obrigatorio" aria-label="Obrigatório"' + (x.obrigatorio ? ' checked' : '') + '></td>' +
      '<td><textarea data-k="depara" rows="1" aria-label="De/para">' + E(Object.entries(x.depara || {}).map(p => p.join(' = ')).join('\n')) + '</textarea></td><td><button class="cdt-b" title="Tirar o campo" aria-label="Tirar o campo">✕</button></td>';
    const fonte = tr.querySelector('[data-k=fonte]'), qual = () => { const f = fonte.value, o = f === 'coluna' ? fs.coluna : f === 'sga' ? fs.sga : f === 'bic' ? Object.fromEntries(fs.bic.map(b => [b.chave, b.rotulo])) : f === 'atributo' ? Object.fromEntries(fs.atributo.concat(x.fonte === 'atributo' && !fs.atributo.includes(x.chave) ? [x.chave] : []).map(a => [a, a])) : null;
      tr.querySelector('[data-k=qual]').innerHTML = o ? '<select data-k="chave" aria-label="Qual">' + op(o, x.fonte === f ? x.chave : null) + '</select>' : '<input data-k="chave" maxlength="300" aria-label="Valor fixo" value="' + E(x.fonte === f ? x.chave : '') + '">'; };
    fonte.onchange = qual; qual(); tr.querySelector('button').onclick = () => tr.remove(); this._q('campos').querySelector('tbody').appendChild(tr);
  },
  _ler() {
    const q = id => this._q(id).value, linhas = t => t.split('\n').map(l => l.trim()).filter(Boolean), par = (l, s, oque) => { const i = l.indexOf(s); if (i < 1) throw new Error(oque + ': escreva “' + (s === ':' ? 'Nome: valor' : 'a = b') + '” em “' + l.slice(0, 60) + '”'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; };
    const pedido = k => ({ url: q(k + '-url'), metodo: q(k + '-metodo'), tipo: q(k + '-tipo'), corpo: q(k + '-corpo'), cabecalhos: linhas(q(k + '-cab')).map(l => { const [nome, valor] = par(l, ':', 'cabeçalhos'); return { nome, valor }; }), sucesso: q(k + '-sucesso'), erro: q(k + '-erro') });
    return { ativo: this._q('ativo').checked, inicio: q('inicio'), prioridade: q('prioridade'), envio: Object.assign(pedido('e'), { protocolo: q('e-protocolo') }), consulta: Object.assign(pedido('c'), { leitura: linhas(q('leitura')).map(l => { const [campo, caminho] = par(l, '=', 'leitura da resposta'); return { campo, caminho }; }) }),
      campos: [...this._q('campos').querySelectorAll('tbody tr')].map(tr => { const g = k => tr.querySelector('[data-k=' + k + ']'); return { nome: g('nome').value, fonte: g('fonte').value, chave: g('chave').value, tipo: g('tipo').value, obrigatorio: g('obrigatorio').checked, depara: Object.fromEntries(linhas(g('depara').value).map(l => par(l, '=', 'de/para de ' + g('nome').value))) }; }) };
  },

  /* ── ficha do lote ──────────────────────────────────────────────────── */
  async naFichaDoLote(el, id, aviso) {
    const C = this._C(); if (!el || !C._logado()) return;
    let f; try { f = await this._req('GET', '/lote/' + id); } catch (_) { return; }          // sem a tabela, sem permissão ou sem rede: a ficha segue sem o bloco
    if (!f.eventos || !C._ficha || C._ficha.id !== id || !el.isConnected || (!f.ativo && !f.envio_pronto && !f.estado && !f.prioritario)) return;
    this._css(); const E = x => this.esc(x), q = k => el.querySelector('[data-t=' + k + ']');
    el.className = 'trb-ficha';
    el.innerHTML = '<b>Sistema tributário</b><div>' + this._tag(f.estado) + (f.prioritario ? ' · ⭐ prioritário' : '') + (f.enviado_em ? ' · enviado em ' + this._quando(f.enviado_em) : '') + (f.protocolo ? ' · protocolo ' + E(f.protocolo) : '') + '</div>' + (f.mensagem ? '<div class="erro">' + E(this._M(f.mensagem)) + '.</div>' : '') +
      (f.admin ? '<div class="cdt-acoes"><button class="cdt-b" data-t="prio" aria-pressed="' + f.prioritario + '">' + (f.prioritario ? 'Tirar a prioridade' : '⭐ Marcar como prioritário') + '</button>' + (f.envio_pronto ? '<button class="cdt-b" data-t="enviar">Enviar agora</button>' : '') + (f.consulta_pronta ? '<button class="cdt-b" data-t="comparar">Comparar</button>' : '') + '</div>' : '') + '<div data-t="res" role="status">' + (aviso || '') + '</div>' +
      (f.eventos.length ? '<details><summary>Histórico (' + f.eventos.length + ')</summary>' + f.eventos.map(e => '<div class="trb-peq">' + this._quando(e.em) + ' · ' + this.EVENTO[e.evento] + (e.protocolo ? ', protocolo ' + E(e.protocolo) : '') + (e.mensagem ? ': ' + E(e.mensagem) : '') + (e.por_email ? ' · ' + E(e.por_email) : f.admin && /enviado|erro/.test(e.evento) ? ' · automático' : '') + '</div>').join('') + '</details>' : '');
    const faz = (k, fn) => { if (q(k)) q(k).onclick = async () => { q(k).disabled = true; q('res').textContent = 'Aguarde…'; try { await fn(); } catch (e) { if (q('res')) { q('res').innerHTML = '<span class="erro">' + E(this._M(e.message)) + '.</span>'; q(k).disabled = false; } } }; };
    faz('prio', async () => { await this._req('PUT', '/prioridade', { ids: [id], prioritario: !f.prioritario }); await this.naFichaDoLote(el, id); });
    faz('enviar', async () => { if (!window.confirm('Enviar este imóvel ao sistema tributário agora?')) { q('enviar').disabled = false; q('res').textContent = ''; return; } const r = await this._req('POST', '/lote/' + id + '/enviar', {}); await this.naFichaDoLote(el, id, this._resultado(r)); });
    faz('comparar', async () => { const r = await this._req('POST', '/lote/' + id + '/comparar', {}), v = x => (x == null || x === '' ? '—' : typeof x === 'boolean' ? (x ? 'sim' : 'não') : E(x));
      q('res').innerHTML = '<table><thead><tr><th>Campo</th><th>No SGA</th><th>No sistema tributário</th></tr></thead><tbody>' + r.campos.map(c => '<tr class="' + (c.igual ? '' : 'trb-dif') + '"><td>' + E(c.campo) + '</td><td>' + v(c.aqui) + '</td><td>' + v(c.la) + '</td></tr>').join('') + '</tbody></table><div class="trb-peq">' + (r.campos.every(c => c.igual) ? 'Tudo igual.' : 'As linhas destacadas estão diferentes.') + '</div>'; q('comparar').disabled = false; });
  },
  _css() {
    if (document.getElementById('trb-css')) return;
    const s = document.createElement('style'), X = this._C().escopo; s.id = 'trb-css';
    const comum = ['.erro{color:#b23b00}', '.trb-peq{color:#666;font-size:11.5px}', '.trb-est{white-space:nowrap}', 'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}', 'th{background:#f4f6f5}'];
    s.textContent = X('#trb-modal', comum.concat(['#trb-msg{min-height:18px;margin:6px 0;color:#1f6f43;font-size:12.5px}', '#trb-msg.erro{color:#b23b00}', '[role=tab][aria-selected=true]{background:#1f5fa8;color:#fff}', 'h4{margin:14px 0 6px;font-size:14px}', '#trb-campos th{white-space:nowrap}', '.trb-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.trb-nums{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}', '.trb-nums button{border:1px solid #d5dbd8;background:#fff;color:#222;border-radius:6px;padding:6px 10px;cursor:pointer;font:inherit}', '.trb-nums b{font-size:16px}', '.trb-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}', '.trb-rol{overflow:auto}',
      '.trb-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px 12px}', '.trb-form>label,.trb-bloco{display:flex;flex-direction:column;gap:3px;font-size:12px}', '.trb-form .trb-largo{grid-column:1/-1}', '.trb-form>.trb-marca{flex-direction:row;align-items:center}', 'select,textarea,input:not([type=checkbox]){box-sizing:border-box;padding:5px 7px;border:1px solid #c9cfcc;border-radius:5px;background:#fff;color:#222;font:inherit;max-width:100%}', '.trb-form select,.trb-form input:not([type=checkbox]),textarea{width:100%}', 'textarea{font-family:ui-monospace,Consolas,monospace;font-size:12px}', '#trb-campos input[data-k=nome]{width:110px}', '#trb-campos select{max-width:190px}', '#trb-campos textarea{min-width:120px}', 'pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f6f8f7;border-radius:6px;padding:8px;font-size:12px}'])) +
      X('.trb-ficha', comum.concat(['.trb-dif td{background:#fff3e6}', 'details{margin-top:4px}'])) + '.trb-ficha{margin:8px 0;padding:8px 10px;border:1px solid #d5dbd8;border-radius:6px;font-size:12.5px;color:#222}';
    document.head.appendChild(s);
  },
};

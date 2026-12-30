/* SGA — BIC (Boletim de Informação Cadastral), proprietários e técnicos responsáveis
 *
 * Na ficha do lote: o BIC com os campos que o administrador configurou para o município, e as pessoas ligadas
 * ao lote (proprietário, possuidor etc.).
 * DADOS PESSOAIS — pessoas e campos do BIC marcados como sensíveis — só chegam do servidor para o administrador
 * e para quem está indicado como técnico responsável do município. Para os demais o servidor manda apenas
 * "restrito" e a quantidade; não há dado escondido na tela.
 * O administrador configura os campos, indica e revoga técnicos e vê o registro de quem consultou dados pessoais.
 * Enquanto a função não estiver habilitada no servidor, nada disto aparece.
 */
const BicCadastro = {
  PAPEIS: { proprietario: 'Proprietário', coproprietario: 'Coproprietário', possuidor: 'Possuidor', usufrutuario: 'Usufrutuário', responsavel: 'Responsável' },
  TIPOS: { texto: 'Texto', numero: 'Número', data: 'Data', lista: 'Lista de opções', simnao: 'Sim ou não' },

  _C() { return window.CadastroMapa; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = (window.Auth && Auth.headers) ? Auth.headers() : {};
    let r;
    try { r = await fetch(C._API + '/api/cadastro/' + C._ibge + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { const e = new Error('sem conexão com o servidor'); e.status = 0; throw e; }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (r.ok) return j;
    const e = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : (j && j.erro) || ('erro ' + r.status)); e.status = r.status; throw e;
  },
  _css() {
    if (document.getElementById('bc-css')) return;
    const st = document.createElement('style'); st.id = 'bc-css';
    st.textContent = '.bc-bloco{margin-top:6px}.bc-bloco summary{cursor:pointer}.bc-bloco .cdt-tab th.bc-g{background:#eef3f0;color:#355;text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.3px}' +
      '.bc-msg{font-size:11px;color:#555;min-height:14px;margin-top:4px}.bc-msg.erro{color:#b23b00}.bc-msg.ok{color:#1f6e4a}.bc-est{font-size:11px;color:#555;min-height:14px;margin-top:4px}.bc-est.erro{color:#b23b00}.bc-est.ok{color:#1f6e4a}.bc-form{display:flex;flex-direction:column;gap:5px;margin-top:6px}' +
      '.bc-form label{display:flex;flex-direction:column;gap:2px;color:#333;font-size:11.5px}.bc-form input,.bc-form select,.bc-tab input[type=text],.bc-tab select{background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:3px 5px;font-size:12px;max-width:100%;box-sizing:border-box}' +
      '.bc-form .bc-g{font-weight:700;font-size:10.5px;text-transform:uppercase;color:#355;margin-top:4px}.bc-p{padding:5px 0;border-top:1px solid #e3e8e5;display:flex;gap:6px;align-items:flex-start}.bc-p:first-of-type{border-top:0}' +
      '.bc-p .bc-n{flex:1;min-width:0;overflow-wrap:anywhere;color:#222}.bc-p .bc-m{color:#555;font-size:10.5px}.bc-restrito{background:#f3f0fa;border:1px solid #cfc4ea;color:#3c2a6b;border-radius:4px;padding:5px 7px;margin:4px 0;font-size:11.5px}' +
      '.bc-tab{width:100%;border-collapse:collapse;font-size:12px}.bc-tab th{text-align:left;font-size:10.5px;color:#555;padding:3px 4px;border-bottom:1px solid #bbb}.bc-tab td{padding:3px 4px;border-bottom:1px solid #e6e6e6;vertical-align:middle;color:#222}' +
      '.bc-tab input[type=text]{width:100%}.bc-tab tr.inativo td{background:#f4f4f4}.bc-sec{margin:14px 0 4px;font-size:14px;color:#222;border-bottom:1px solid #ccd;padding-bottom:3px}';
    document.head.appendChild(st);
  },
  _valorTexto(c, v) {
    const C = this._C();
    if (v == null || v === '') return '<span class="cdt-cinza">—</span>';
    if (c.tipo === 'simnao') return v ? 'Sim' : 'Não';
    if (c.tipo === 'numero') return C.esc(C.num(v, Number.isInteger(v) ? 0 : 2));
    if (c.tipo === 'data') return C.esc(String(v).split('-').reverse().join('/'));
    return C.esc(v);
  },

  /** bloco do BIC (lote, edificação ou seção) */
  _htmlBic(b, adm, aviso) {
    const C = this._C(), E = x => C.esc(x), preenchidos = b.campos.filter(c => b.valores[c.chave] != null).length, grupos = [...new Set(b.campos.map(c => c.grupo))];
    return '<details class="bc-bloco" id="bc-bic"' + (aviso && aviso.onde === 'bic' ? ' open' : '') + '><summary><b>📋 BIC</b> (' + preenchidos + ' de ' + b.campos.length + (b.campos.length === 1 ? ' campo' : ' campos') + ')</summary>' +
      (b.campos.length ? '<table class="cdt-tab">' + grupos.map(g => '<tr><th colspan="2" class="bc-g">' + E(g) + '</th></tr>' + b.campos.filter(c => c.grupo === g).map(c => '<tr><th>' + E(c.rotulo) + (c.sensivel ? ' 🔒' : '') + '</th><td>' + this._valorTexto(c, b.valores[c.chave]) + '</td></tr>').join('')).join('') + '</table>'
        : '<div class="cdt-nota">O BIC deste município ainda não tem campos configurados' + (adm ? '.' : '. A configuração é feita pelo administrador.') + '</div>') +
      (b.restritos ? '<div class="bc-restrito">🔒 ' + b.restritos + (b.restritos === 1 ? ' campo restrito' : ' campos restritos') + ' ao administrador e aos técnicos responsáveis deste município.</div>' : '') +
      (b.atualizado_em ? '<div class="cdt-nota">Última alteração do BIC: ' + E(new Date(b.atualizado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + (b.atualizado_por_email ? ' · ' + E(b.atualizado_por_email) : '') + '</div>' : '') +
      '<div class="cdt-acoes">' + (b.podeEditar && b.campos.length ? '<button class="cdt-b" data-bc="editar">✎ Editar BIC</button>' : '') + (adm ? '<button class="cdt-b" data-bc="gestao">⚙ Configurar BIC e técnicos</button>' : '') + '</div>' +
      '<div class="bc-edicao"></div><div class="bc-msg">' + E(aviso && aviso.onde === 'bic' ? aviso.txt : '') + '</div></details>';
  },
  /** bloco das pessoas ligadas ao lote ou à edificação; al: { caminho, este, deste, ao } */
  _htmlPessoas(p, adm, aviso, al) {
    const C = this._C(), E = x => C.esc(x);
    return '<details class="bc-bloco" id="bc-pes"' + (aviso && aviso.onde === 'pes' ? ' open' : '') + '><summary><b>👤 Proprietários e outras pessoas</b> (' + (p.restrito ? p.quantidade : p.itens.length) + ')</summary>' +
      (p.restrito ? '<div class="bc-restrito">🔒 Dados pessoais: só o administrador e os técnicos responsáveis indicados para este município veem e alteram.' + (p.quantidade ? ' Há ' + p.quantidade + (p.quantidade === 1 ? ' pessoa ligada' : ' pessoas ligadas') + ' a ' + al.este + '.' : '') + '</div>' +
          (adm ? '<div class="cdt-acoes"><button class="cdt-b" data-bc="gestao">⚙ Indicar técnicos responsáveis</button></div>' : '')
        : (p.itens.length ? p.itens.map(x => '<div class="bc-p"><span class="bc-n"><b>' + E(x.nome) + '</b> <span class="bc-m">· ' + (x.unidade ? E(x.unidade) + ' · ' : '') + E(this.PAPEIS[x.papel] || x.papel) + (x.percentual != null ? ' · ' + E(C.num(x.percentual, 2)) + '%' : '') + '</span>' +
              '<br><span class="bc-m">' + (x.cpf_cnpj_formatado ? (x.tipo === 'J' ? 'CNPJ ' : 'CPF ') + E(x.cpf_cnpj_formatado) : 'sem CPF/CNPJ informado') + (x.telefone ? ' · ' + E(x.telefone) : '') + (x.email ? ' · ' + E(x.email) : '') + (x.endereco ? '<br>' + E(x.endereco) : '') + '</span></span>' +
              '<button class="cdt-b" data-bc="retirar" data-vid="' + E(x.vinculo_id) + '" title="Retira a pessoa ' + al.deste + ' (o registro permanece)">Retirar</button></div>').join('')
            : '<div class="cdt-nota">Nenhuma pessoa ligada a ' + al.este + '.</div>') +
          '<div class="cdt-acoes"><button class="cdt-b" data-bc="ligar">＋ Ligar pessoa</button></div><div class="bc-edicao"></div>' +
          '<div class="cdt-nota">🔒 Dados pessoais: visíveis só para o administrador e os técnicos responsáveis deste município. Cada consulta fica registrada.</div>') +
      '<div class="bc-msg">' + E(aviso && aviso.onde === 'pes' ? aviso.txt : '') + '</div></details>';
  },
  /** os botões do bloco das pessoas; devolve se o clique era de um deles */
  _acaoPessoas(bt, bloco, msg, refaz, al) {
    const op = bt.dataset.bc;
    if (op === 'ligar') { this._formPessoa(bloco.querySelector('.bc-edicao'), al, msg, refaz); return true; }
    if (op !== 'retirar') return false;
    if (bt.dataset.certo !== '1') { bt.dataset.certo = '1'; bt.textContent = 'Confirmar'; bt.classList.add('cdt-pri'); return true; }
    bt.disabled = true;
    this._req('DELETE', al.caminho + '/pessoas/' + bt.dataset.vid).then(() => refaz('pes', 'Pessoa retirada ' + al.deste + '.')).catch(e => { bt.disabled = false; msg(e.message, true); });
    return true;
  },
  /* ── edificação (unidade imobiliária): o BIC e as pessoas, da edificação inteira ou de cada unidade ── */
  naEdificacao(el, id, aviso) { return this._naEntidade(el, 'edificacao', id, aviso); },
  /** seção (face de quadra): só o BIC */
  naSecao(el, id, aviso) { return this._naEntidade(el, 'secao', id, aviso); },
  async _naEntidade(el, ent, id, aviso) {
    if (!el) return; this._css();
    const C = this._C(), E = x => C.esc(x);
    let b; try { b = await this._req('GET', '/bic/' + ent + '/' + id); }
    catch (e) { el.innerHTML = e.status === 503 ? '' : '<div class="cdt-nota">BIC: ' + E(e.message) + '</div>'; return; }
    if (!el.isConnected || !b || !b.campos) return;
    const adm = await C._admin();
    const al = { caminho: '/edificacao/' + id, este: 'esta edificação', deste: 'desta edificação', ao: 'à edificação', unidades: true };
    let p = null; if (ent === 'edificacao') try { p = await this._req('GET', al.caminho + '/pessoas'); } catch (_) {}          // sem a migração das pessoas da edificação, só o BIC
    if (!el.isConnected) return;
    el.innerHTML = this._htmlBic(b, adm, aviso) + (p && (p.restrito || p.itens) ? this._htmlPessoas(p, adm, aviso, al) : '');
    const refaz = (onde, txt) => this._naEntidade(el, ent, id, { onde, txt });
    el.onclick = ev => {
      const bt = ev.target.closest('[data-bc]'); if (!bt || !el.contains(bt)) return;
      const bloco = bt.closest('.bc-bloco'), msg = (t, erro) => { const m = bloco.querySelector('.bc-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); };
      if (bt.dataset.bc === 'gestao') return this.abrirGestao(null, ent);
      if (this._acaoPessoas(bt, bloco, msg, refaz, al)) return;
      if (bt.dataset.bc === 'editar') return this._formBic(bloco.querySelector('.bc-edicao'), b, id, msg, refaz, '/bic/' + ent + '/' + id);
    };
  },

  /* ── ficha do lote ─────────────────────────────────────────────────────── */
  async naFicha(el, loteId, aviso) {
    if (!el) return; this._css();
    const C = this._C(), E = x => C.esc(x);
    let b, p;
    try { [b, p] = await Promise.all([this._req('GET', '/bic/lote/' + loteId), this._req('GET', '/lote/' + loteId + '/pessoas')]); }
    catch (e) { el.innerHTML = e.status === 503 ? '' : '<div class="cdt-nota">BIC: ' + E(e.message) + '</div>'; return; }
    if (!el.isConnected) return;
    const adm = await C._admin();
    const bic = this._htmlBic(b, adm, aviso);
    const al = { caminho: '/lote/' + loteId, este: 'este lote', deste: 'deste lote', ao: 'ao lote' }, pes = this._htmlPessoas(p, adm, aviso, al);
    el.innerHTML = bic + pes;
    const refaz = (onde, txt) => this.naFicha(el, loteId, { onde, txt });
    el.onclick = ev => {
      const bt = ev.target.closest('[data-bc]'); if (!bt || !el.contains(bt)) return;
      const bloco = bt.closest('.bc-bloco'), msg = (t, erro) => { const m = bloco.querySelector('.bc-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); };
      const op = bt.dataset.bc;
      if (op === 'gestao') return this.abrirGestao();
      if (op === 'editar') return this._formBic(bloco.querySelector('.bc-edicao'), b, loteId, msg, refaz);
      this._acaoPessoas(bt, bloco, msg, refaz, al);
    };
  },
  _formBic(cx, b, loteId, msg, refaz, caminho) {
    const C = this._C(), E = x => C.esc(x), grupos = [...new Set(b.campos.map(c => c.grupo))];
    const campo = c => { const v = b.valores[c.chave], id = 'bcf-' + c.chave, rot = E(c.rotulo) + (c.obrigatorio ? ' *' : '') + (c.sensivel ? ' 🔒' : '');
      if (c.tipo === 'lista') return '<label>' + rot + '<select data-k="' + E(c.chave) + '" id="' + id + '"><option value=""></option>' + c.opcoes.map(o => '<option' + (o === v ? ' selected' : '') + '>' + E(o) + '</option>').join('') + '</select></label>';
      if (c.tipo === 'simnao') return '<label>' + rot + '<select data-k="' + E(c.chave) + '" id="' + id + '"><option value=""></option><option value="sim"' + (v === true ? ' selected' : '') + '>Sim</option><option value="nao"' + (v === false ? ' selected' : '') + '>Não</option></select></label>';
      return '<label>' + rot + '<input data-k="' + E(c.chave) + '" id="' + id + '" type="' + (c.tipo === 'data' ? 'date' : 'text') + '"' + (c.tipo === 'numero' ? ' inputmode="decimal"' : '') + ' maxlength="500" value="' + E(v == null ? '' : c.tipo === 'numero' ? String(v).replace('.', ',') : v) + '"></label>'; };
    // F008: o motivo vem primeiro (vale para toda esta edição); depois, cada campo alterado grava sozinho, com o motivo,
    // e cada gravação entra no histórico do BIC. Sem motivo nada é gravado. Voltar ao valor já gravado não grava.
    cx.innerHTML = '<div class="bc-form">' +
      '<label>Motivo desta edição * <input id="bcf-motivo" type="text" maxlength="300" placeholder="ex.: vistoria de campo de 18/12"></label>' +
      grupos.map(g => '<div class="bc-g">' + E(g) + '</div>' + b.campos.filter(c => c.grupo === g).map(campo).join('')).join('') +
      '<div class="cdt-nota">Gravação automática: cada campo alterado grava sozinho com o motivo acima e fica no histórico do BIC.</div>' +
      '<div class="bc-est" id="bcf-estado" role="status" aria-live="polite"></div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="bcf-ok">Concluir</button><button class="cdt-b" id="bcf-tentar" hidden>Tentar agora</button><button class="cdt-b" id="bcf-nao">Fechar sem gravar o que falta</button></div></div>';
    const lerValores = () => { const v = {}; cx.querySelectorAll('[data-k]').forEach(i => { v[i.dataset.k] = i.value.trim(); }); return v; };
    const destino = caminho || ('/bic/lote/' + loteId);
    let base = JSON.stringify(lerValores()), gravou = false;          // o que está gravado no servidor (atualiza a cada gravação)
    const MSG_MOTIVO = 'Informe o motivo da alteração (pelo menos 5 caracteres) para gravar.';
    const form = SalvamentoAutomatico.formulario({
      raiz: cx, estado: cx.querySelector('#bcf-estado'), tentar: cx.querySelector('#bcf-tentar'),
      inicial: { valores: JSON.parse(base) }, comparar: d => JSON.stringify(d.valores),   // o motivo sozinho não é alteração
      ler: () => {
        const valores = lerValores(), motivo = cx.querySelector('#bcf-motivo').value.trim();
        if (motivo.length < 5) return { falta: JSON.stringify(valores) === base ? '' : MSG_MOTIVO };
        return { dados: { valores, motivo } };
      },
      salvar: async dd => {
        let r;
        try { r = await this._req('PUT', destino, dd); gravou = true; }
        catch (e) { if (!(e.status === 409 && /nada foi alterado/.test(e.message))) throw e; r = { ok: true, nada: true }; }   // já estava assim no servidor
        base = JSON.stringify(dd.valores); return r;
      },
    });
    cx.querySelector('#bcf-nao').onclick = () => { form.sv.parar(); cx.innerHTML = ''; msg(''); };
    cx.querySelector('#bcf-ok').onclick = async () => {
      const valores = JSON.stringify(lerValores());
      if (valores === base && !form.sv.pendente()) { form.sv.parar(); return refaz('bic', gravou ? 'BIC gravado.' : 'Nada mudou no BIC.'); }
      if (cx.querySelector('#bcf-motivo').value.trim().length < 5) { form.mudou(); return msg('Informe o motivo da alteração (pelo menos 5 caracteres).', true); }
      const bt = cx.querySelector('#bcf-ok'); bt.disabled = true;
      const r = await form.gravarAgora();
      if (r.estado === 'salvo' && JSON.stringify(lerValores()) === base) { form.sv.parar(); return refaz('bic', 'BIC gravado.'); }
      bt.disabled = false;
      msg(r.info && r.info.mensagem ? r.info.mensagem : 'não foi possível gravar', true);
    };
  },
  _formPessoa(cx, al, msg, refaz) {
    const C = this._C(), E = x => C.esc(x);
    const papel = '<label>Papel <select id="bcp-papel">' + Object.keys(this.PAPEIS).map(k => '<option value="' + k + '">' + this.PAPEIS[k] + '</option>').join('') + '</select></label>' +
      '<label>Percentual (opcional) <input id="bcp-perc" type="text" inputmode="decimal" maxlength="7" placeholder="ex.: 50"></label>' + (al.unidades ? '<label id="bcp-un-l" hidden>Unidade <select id="bcp-un"><option value="">A edificação inteira</option></select></label>' : '');
    cx.innerHTML = '<div class="bc-form"><label>Buscar pessoa já cadastrada (nome ou CPF/CNPJ) <span style="display:flex;gap:6px"><input id="bcp-q" type="text" maxlength="80" style="flex:1" autocomplete="off"><button class="cdt-b" id="bcp-buscar">Buscar</button></span></label>' +
      '<div id="bcp-res"></div>' + papel +
      '<details id="bcp-nova"><summary>Cadastrar pessoa nova</summary><div class="bc-form">' +
        '<label>Tipo <select id="bcp-tipo"><option value="F">Pessoa física</option><option value="J">Pessoa jurídica</option></select></label>' +
        '<label>Nome ou razão social * <input id="bcp-nome" type="text" maxlength="200" autocomplete="off"></label><label>CPF ou CNPJ <input id="bcp-doc" type="text" maxlength="20" autocomplete="off"></label>' +
        '<label>Telefone <input id="bcp-tel" type="text" maxlength="40" autocomplete="off"></label><label>E-mail <input id="bcp-email" type="text" maxlength="160" autocomplete="off"></label>' +
        '<label>Endereço para correspondência <input id="bcp-end" type="text" maxlength="300" autocomplete="off"></label>' +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="bcp-criar">Cadastrar e ligar ' + al.ao + '</button></div></div></details>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="bcp-nao">Fechar</button></div></div>';
    const q = s => cx.querySelector(s), vinc = () => ({ papel: q('#bcp-papel').value, percentual: q('#bcp-perc').value.trim() || null, unidade_id: al.unidades ? +q('#bcp-un').value || null : undefined });
    if (al.unidades) this._req('GET', al.caminho + '/unidades').then(r => { const s = q('#bcp-un'); if (!s || !(r.itens || []).length) return; r.itens.forEach(u => s.add(new Option(u.identificacao + ' (' + u.pavimento_nome + ')', u.id))); q('#bcp-un-l').hidden = false; }).catch(() => {});
    q('#bcp-nao').onclick = () => { cx.innerHTML = ''; msg(''); };
    const ligar = async (corpo, bt) => { bt.disabled = true; try { await this._req('POST', al.caminho + '/pessoas', Object.assign(corpo, vinc())); await refaz('pes', 'Pessoa ligada a ' + al.este + '.'); } catch (e) { bt.disabled = false; msg(e.message, true); } };
    const buscar = async () => {
      const t = q('#bcp-q').value.trim(); if (t.length < 3) return msg('Digite pelo menos 3 caracteres do nome ou do CPF/CNPJ.', true);
      msg('Buscando…');
      try {
        const r = await this._req('GET', '/pessoas?q=' + encodeURIComponent(t)); msg('');
        q('#bcp-res').innerHTML = r.itens.length ? r.itens.map(x => '<div class="bc-p"><span class="bc-n"><b>' + E(x.nome) + '</b><br><span class="bc-m">' + (x.cpf_cnpj_formatado ? E(x.cpf_cnpj_formatado) : 'sem CPF/CNPJ') + ' · ' + x.lotes + (x.lotes === 1 ? ' lote' : ' lotes') + '</span></span>' +
          '<button class="cdt-b cdt-pri" data-pid="' + E(x.id) + '">Ligar</button></div>').join('') : '<div class="cdt-nota">Ninguém encontrado. Use “Cadastrar pessoa nova”.</div>';
        q('#bcp-res').querySelectorAll('[data-pid]').forEach(bt => { bt.onclick = () => ligar({ pessoa_id: +bt.dataset.pid }, bt); });
      } catch (e) { msg(e.message, true); }
    };
    q('#bcp-buscar').onclick = buscar; q('#bcp-q').onkeydown = e => { if (e.key === 'Enter') buscar(); };
    q('#bcp-criar').onclick = () => { const nome = q('#bcp-nome').value.trim(); if (nome.length < 2) return msg('Informe o nome.', true);
      ligar({ pessoa: { tipo: q('#bcp-tipo').value, nome, cpf_cnpj: q('#bcp-doc').value.trim(), telefone: q('#bcp-tel').value.trim(), email: q('#bcp-email').value.trim(), endereco: q('#bcp-end').value.trim() } }, q('#bcp-criar')); };
    q('#bcp-q').focus();
  },

  /* ── janela: campos do BIC, técnicos responsáveis e registro das consultas ── */
  async abrirGestao(aviso, entidade) {
    const C = this._C(), E = x => C.esc(x); this._css();
    const ent = this._entGestao = entidade || this._entGestao || 'lote';        // de qual entidade são os campos mostrados (lote ou edificação)
    if (!C._ibge) await C.verificar();
    let d = document.getElementById('bc-modal');
    if (!d) { d = document.createElement('div'); d.id = 'bc-modal'; d.className = 'cdt-modal'; document.body.appendChild(d); }
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>BIC e acesso a dados pessoais</b><span style="flex:1"></span><button class="cdt-b" id="bc-fechar">Fechar</button></div><div class="cdt-folha" id="bc-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#bc-fechar').onclick = () => d.remove();
    const folha = d.querySelector('#bc-folha');
    let eu, campos, tecnicos = null, acessos = null;
    try {
      eu = await this._req('GET', '/permissoes/eu');
      [campos, tecnicos, acessos] = await Promise.all([this._req('GET', '/bic/campos/' + ent), eu.admin ? this._req('GET', '/permissoes') : null, eu.admin ? this._req('GET', '/acessos-pessoais') : null]);
    } catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.status === 503 ? 'O BIC e os proprietários ainda não estão habilitados neste ambiente.' : e.message) + '</div>'; return; }
    const quando = t => E(new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }));
    const cfg = !!(eu.admin || eu.configurar);    // F018: o perfil com "configuração" também ajusta os campos do BIC e o que é público
    const linhaCampo = c => '<tr data-chave="' + E(c.chave || '') + '"' + (c.ativo === false ? ' class="inativo"' : '') + '>' +
      '<td style="white-space:nowrap"><button class="cdt-b" data-mv="-1" title="Sobe">↑</button><button class="cdt-b" data-mv="1" title="Desce">↓</button></td>' +
      '<td><input type="text" class="bcc-rot" maxlength="80" value="' + E(c.rotulo || '') + '" placeholder="Nome do campo"></td><td><input type="text" class="bcc-grupo" maxlength="60" value="' + E(c.grupo || 'Geral') + '"></td>' +
      '<td><select class="bcc-tipo">' + Object.keys(this.TIPOS).map(k => '<option value="' + k + '"' + (k === (c.tipo || 'texto') ? ' selected' : '') + '>' + this.TIPOS[k] + '</option>').join('') + '</select></td>' +
      '<td><input type="text" class="bcc-op" maxlength="2000" value="' + E((c.opcoes || []).join('; ')) + '" placeholder="só para lista: A; B; C"></td>' +
      '<td style="text-align:center"><input type="checkbox" class="bcc-obr"' + (c.obrigatorio ? ' checked' : '') + '></td><td style="text-align:center"><input type="checkbox" class="bcc-sens"' + (c.sensivel ? ' checked' : '') + '></td>' +
      '<td style="text-align:center"><input type="checkbox" class="bcc-ativo"' + (c.ativo === false ? '' : ' checked') + '></td></tr>';
    folha.innerHTML = '<style>' + C._cssDoc() + '</style><h2 style="margin:0 0 2px;font-size:16px">BIC e acesso a dados pessoais</h2>' +
      '<div class="cdt-nota" style="margin-top:0">Seu acesso neste município: ' + (eu.admin ? '<b>administrador</b>' : 'usuário') + (eu.tecnico ? ' e <b>técnico responsável</b>' : '') + (eu.pessoais ? ' — vê e altera dados pessoais' : ' — sem acesso a dados pessoais') + '.</div>' +
      '<div class="bc-msg" id="bc-gmsg">' + E(aviso || '') + '</div>' +
      '<h3 class="bc-sec">Campos do BIC ' + { lote: 'do lote', edificacao: 'da edificação', secao: 'da seção (face de quadra)' }[ent] + ' <select id="bc-ent" style="font-size:12px;margin-left:8px" title="Cada entidade tem os seus campos"><option value="lote"' + (ent === 'lote' ? ' selected' : '') + '>Lote</option><option value="edificacao"' + (ent === 'edificacao' ? ' selected' : '') + '>Edificação</option><option value="secao"' + (ent === 'secao' ? ' selected' : '') + '>Seção</option></select></h3>' +
      (cfg
        ? '<div class="cdt-nota">Marque “Sensível” no campo que guarda dado pessoal: só o administrador e os técnicos responsáveis o veem e alteram. Campo desmarcado em “Ativo” some da ficha, mas o que já foi preenchido fica guardado.</div>' +
          '<div style="overflow:auto"><table class="bc-tab" id="bc-campos"><thead><tr><th></th><th>Campo</th><th>Grupo</th><th>Tipo</th><th>Opções da lista</th><th>Obrigatório</th><th>Sensível 🔒</th><th>Ativo</th></tr></thead><tbody>' +
          campos.campos.map(linhaCampo).join('') + '</tbody></table></div>' +
          '<div class="bc-msg" id="bc-cestado" role="status" aria-live="polite"></div>' +
          '<div class="cdt-acoes"><button class="cdt-b" id="bc-novo">＋ Campo</button><button class="cdt-b" id="bc-modelo" title="Acrescenta os campos mais comuns de um BIC de lote, para você ajustar">Carregar modelo sugerido</button>' +
          '<button class="cdt-b" id="bc-salvar" title="Cada mudança já grava sozinha; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b" id="bc-ctentar" hidden>Tentar agora</button></div>' +
          '<div class="cdt-nota">Gravação automática a cada mudança. Linha nova só é gravada depois de ter nome; campo que sai da lista é desativado, nunca apagado.</div>'
        : (campos.campos.length ? '<table class="bc-tab"><thead><tr><th>Campo</th><th>Grupo</th><th>Tipo</th></tr></thead><tbody>' + campos.campos.map(c => '<tr><td>' + E(c.rotulo) + (c.sensivel ? ' 🔒' : '') + '</td><td>' + E(c.grupo) + '</td><td>' + E(this.TIPOS[c.tipo]) + '</td></tr>').join('') + '</tbody></table>'
                                : '<div class="cdt-nota">Nenhum campo configurado. A configuração é feita pelo administrador.</div>')) +
      (eu.admin ? '<h3 class="bc-sec">Técnicos responsáveis deste município</h3>' +
          '<div class="cdt-nota">Além do administrador, só quem está nesta lista vê e altera proprietários e campos sensíveis. A indicação e a revogação valem na hora e ficam registradas.</div>' +
          '<table class="bc-tab"><thead><tr><th>E-mail de login</th><th>Observação</th><th>Indicado por</th><th>Situação</th><th></th></tr></thead><tbody>' +
          (tecnicos.itens.length ? tecnicos.itens.map(t => '<tr' + (t.revogado_em ? ' class="inativo"' : '') + '><td>' + E(t.usuario_email) + '</td><td>' + E(t.observacao || '') + '</td><td>' + E(t.concedido_por_email || '') + ' · ' + quando(t.concedido_em) + '</td>' +
              '<td>' + (t.revogado_em ? 'revogado em ' + quando(t.revogado_em) + (t.revogado_por_email ? ' por ' + E(t.revogado_por_email) : '') : (t.ja_acessou ? 'ativo' : 'ativo · ainda não acessou')) + '</td>' +
              '<td>' + (t.revogado_em ? '' : '<button class="cdt-b" data-rev="' + E(t.id) + '">Revogar</button>') + '</td></tr>').join('') : '<tr><td colspan="5" class="cdt-cinza">Nenhum técnico indicado: hoje só o administrador vê dados pessoais neste município.</td></tr>') + '</tbody></table>' +
          '<div class="bc-form" style="flex-direction:row;flex-wrap:wrap;align-items:flex-end;gap:8px"><label style="flex:1;min-width:200px">E-mail de login do técnico <input id="bc-temail" type="text" maxlength="160" autocomplete="off" placeholder="nome@prefeitura.gov.br"></label>' +
            '<label style="flex:1;min-width:200px">Observação (opcional) <input id="bc-tobs" type="text" maxlength="300" placeholder="ex.: responsável técnico do recadastramento"></label><button class="cdt-b cdt-pri" id="bc-tindicar">Indicar técnico</button></div>' +
          '<h3 class="bc-sec">Registro de consultas e alterações de dados pessoais</h3><div class="cdt-nota">Últimos ' + acessos.itens.length + ' registros. O registro guarda quem, quando e o quê, nunca o dado pessoal.</div>' +
          (acessos.itens.length ? '<div style="max-height:260px;overflow:auto"><table class="bc-tab" id="bc-acessos"><thead><tr><th>Quando</th><th>Quem</th><th>O que fez</th><th>Em</th></tr></thead><tbody>' +
            acessos.itens.map(a => '<tr><td style="white-space:nowrap">' + quando(a.feito_em) + '</td><td>' + E(a.usuario_email || '') + '</td><td>' + E(a.acao) + '</td><td>' + E(a.alvo || '') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="cdt-nota">Nenhum registro ainda.</div>') +
          '<h3 class="bc-sec">Perfis e permissões deste município</h3><div id="bc-perfis"><div class="cdt-nota">Carregando…</div></div>'
        : '') +
      (cfg ? '<h3 class="bc-sec">Informações abertas ao público</h3><div id="bc-pub"><div class="cdt-nota">Carregando…</div></div>' +
             '<h3 class="bc-sec">Consulta pública do mapa e termos de uso</h3><div id="bc-termos"><div class="cdt-nota">Carregando…</div></div>' +
             '<h3 class="bc-sec">Aplicativo do cidadão: conta e camadas</h3><div id="bc-app"><div class="cdt-nota">Carregando…</div></div>' +
             '<h3 class="bc-sec">Recadastramento: campos do BIC que o aplicativo preenche</h3><div id="bc-recapp"><div class="cdt-nota">Carregando…</div></div>' : '');
    const selEnt = folha.querySelector('#bc-ent'); if (selEnt) selEnt.onchange = () => this.abrirGestao(null, selEnt.value);
    const gmsg = (t, erro) => { const m = folha.querySelector('#bc-gmsg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); if (erro) m.scrollIntoView({ block: 'nearest' }); };
    if (!cfg) return;
    this._publico(folha.querySelector('#bc-pub'));
    if (window.TermosCadastro) TermosCadastro.montar(folha.querySelector('#bc-termos'));
    if (window.AppCidadaoConfig) AppCidadaoConfig.montar(folha.querySelector('#bc-app'));
    if (window.BicAppConfig) BicAppConfig.montar(folha.querySelector('#bc-recapp'));
    if (eu.admin && window.PerfisCadastro) PerfisCadastro.montar(folha.querySelector('#bc-perfis'));
    const corpo = folha.querySelector('#bc-campos tbody');
    // F008: a lista de campos grava sozinha a cada mudança; linha nova sem nome fica de fora até ter nome
    const lerCampos = () => {
        const linhas = [...corpo.querySelectorAll('tr')];
        const sem = linhas.findIndex(tr => tr.dataset.chave && !tr.querySelector('.bcc-rot').value.trim());
        if (sem >= 0) return { falta: 'O campo da linha ' + (sem + 1) + ' está sem nome: digite o nome para gravar (o que já foi gravado continua).' };
        return { dados: { campos: linhas.map(tr => ({ chave: tr.dataset.chave || undefined, rotulo: tr.querySelector('.bcc-rot').value.trim(), grupo: tr.querySelector('.bcc-grupo').value.trim(), tipo: tr.querySelector('.bcc-tipo').value,
          opcoes: tr.querySelector('.bcc-op').value, obrigatorio: tr.querySelector('.bcc-obr').checked, sensivel: tr.querySelector('.bcc-sens').checked, ativo: tr.querySelector('.bcc-ativo').checked })).filter(c => c.rotulo || c.chave) } };
    };
    const formCampos = SalvamentoAutomatico.formulario({
      raiz: folha.querySelector('#bc-campos'), estado: folha.querySelector('#bc-cestado'), tentar: folha.querySelector('#bc-ctentar'),
      ler: lerCampos,
      comparar: d => JSON.stringify(d.campos.map(c => [c.rotulo, c.grupo, c.tipo, c.opcoes, c.obrigatorio, c.sensivel, c.ativo])),   // a chave que chega depois não é mudança
      // lê a tela na hora de enviar: uma linha nova já gravada leva a chave que o servidor deu na gravação anterior
      salvar: dd => { const l = lerCampos(); return this._req('PUT', '/bic/campos/' + ent, l.dados || dd); },
      aoSalvo: r => {        // linha nova recebe a chave que o servidor deu: mudar o nome depois não cria outro campo
        const usadas = new Set([...corpo.querySelectorAll('tr')].map(tr => tr.dataset.chave).filter(Boolean)), lista = (r && r.campos) || [];
        corpo.querySelectorAll('tr').forEach(tr => {
          if (tr.dataset.chave) return;
          const rot = tr.querySelector('.bcc-rot').value.trim(), livre = x => x.rotulo === rot && !usadas.has(x.chave);
          const c = rot && (lista.find(x => x.ativo && livre(x)) || lista.find(livre));
          if (c) { tr.dataset.chave = c.chave; usadas.add(c.chave); }
        });
        corpo.querySelectorAll('tr').forEach(tr => tr.classList.toggle('inativo', !tr.querySelector('.bcc-ativo').checked));
        if (window.BicAppConfig && !BicAppConfig.pendente()) BicAppConfig.montar(folha.querySelector('#bc-recapp'));     // F143: a lista do aplicativo acompanha os campos
      },
    });
    corpo.onclick = ev => { const b = ev.target.closest('[data-mv]'); if (!b) return; const tr = b.closest('tr');
      if (b.dataset.mv === '-1' && tr.previousElementSibling) corpo.insertBefore(tr, tr.previousElementSibling); else if (b.dataset.mv === '1' && tr.nextElementSibling) corpo.insertBefore(tr.nextElementSibling, tr);
      formCampos.mudou(); };
    folha.querySelector('#bc-novo').onclick = () => { corpo.insertAdjacentHTML('beforeend', linhaCampo({})); corpo.lastElementChild.querySelector('.bcc-rot').focus(); };
    folha.querySelector('#bc-modelo').onclick = async () => { try {
        const m = await this._req('GET', '/bic/modelo/' + ent), tem = new Set([...corpo.querySelectorAll('tr')].map(tr => tr.dataset.chave).filter(Boolean));
        const novos = m.campos.filter(c => !tem.has(c.chave)); novos.forEach(c => corpo.insertAdjacentHTML('beforeend', linhaCampo(c)));
        gmsg(novos.length ? novos.length + ' campos do modelo acrescentados à lista e gravados. Ajuste o que quiser: cada mudança grava sozinha.' : 'Todos os campos do modelo já estão na lista.');
        if (novos.length) formCampos.mudou();
      } catch (e) { gmsg(e.message, true); } };
    folha.querySelector('#bc-salvar').onclick = () => formCampos.gravarAgora();
    if (!eu.admin) return;
    folha.querySelector('#bc-tindicar').onclick = async () => { const bt = folha.querySelector('#bc-tindicar'); bt.disabled = true;
      try { await this._req('POST', '/permissoes', { email: folha.querySelector('#bc-temail').value.trim(), observacao: folha.querySelector('#bc-tobs').value.trim() }); await this.abrirGestao('Técnico indicado: ele já pode ver e alterar dados pessoais deste município.'); }
      catch (e) { bt.disabled = false; gmsg(e.message, true); } };
    folha.querySelectorAll('[data-rev]').forEach(bt => { bt.onclick = async () => {
      if (bt.dataset.certo !== '1') { bt.dataset.certo = '1'; bt.textContent = 'Confirmar revogação'; bt.classList.add('cdt-pri'); return; }
      bt.disabled = true; try { await this._req('DELETE', '/permissoes/' + bt.dataset.rev); await this.abrirGestao('Indicação revogada: o acesso a dados pessoais foi retirado na hora.'); } catch (e) { bt.disabled = false; gmsg(e.message, true); } }; });
  },

  /** F019: o administrador escolhe, por camada, o que aparece sem login (aplicativo do cidadão e consulta pública); vale no servidor */
  async _publico(alvo, aviso) {
    if (!alvo) return;
    const C = this._C(), E = x => C.esc(x);
    let d;
    try { d = await this._req('GET', '/publico/campos'); }
    catch (e) { alvo.innerHTML = '<div class="cdt-nota">' + E(e.status === 503 ? 'A escolha do que é público ainda não está habilitada neste ambiente.' : e.message) + '</div>'; return; }
    alvo.innerHTML = '<div class="cdt-nota">Marque o que pode aparecer para quem não fez login (aplicativo do cidadão e consulta pública). O servidor só entrega o que está marcado, também na pesquisa: campo desmarcado não aparece nem serve para procurar. Vale na hora.</div>' +
      '<div class="bc-restrito" id="bc-pub-nunca">Nunca públicos, sem opção de abrir: ' + d.nunca.map(E).join('; ') + '.</div>' +
      '<div class="bc-msg" id="bc-pub-msg">' + E(aviso || '') + '</div>' +
      d.camadas.map(c => '<details class="bc-bloco" data-pcam="' + E(c.camada) + '"' + (c.camada === 'lotes' ? ' open' : '') + '><summary><b>' + E(c.rotulo) + '</b> · ' + c.campos.filter(x => x.publico).length + ' de ' + c.campos.length + ' públicos</summary>' +
        '<table class="bc-tab"><thead><tr><th>Campo</th><th>Origem</th><th style="text-align:center">Público</th></tr></thead><tbody>' +
        c.campos.map(x => '<tr><td>' + E(x.rotulo) + (x.campo !== x.rotulo ? ' <span class="cdt-cinza">(' + E(x.campo) + ')</span>' : '') + '</td><td>' + E(x.origem) + '</td><td style="text-align:center">' +
          (x.bloqueado ? '<span title="Campo sensível do BIC: nunca é público">🔒</span>' : '<input type="checkbox" data-pcampo="' + E(x.campo) + '"' + (x.publico ? ' checked' : '') + '>') + '</td></tr>').join('') +
        '</tbody></table></details>').join('') +
      '<div class="cdt-acoes"><button class="cdt-b" id="bc-pub-salvar" title="A escolha já grava sozinha a cada mudança; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b" id="bc-pub-tentar" hidden>Tentar agora</button></div>' +
      '<div class="bc-form" data-sem-auto style="flex-direction:row;flex-wrap:wrap;align-items:flex-end;gap:8px"><label>Ver como o público vê o lote nº <input id="bc-pub-id" type="text" inputmode="numeric" maxlength="12" style="width:110px" placeholder="nº no cadastro"></label>' +
        '<button class="cdt-b" id="bc-pub-ver">Ver</button></div><div id="bc-pub-previa"></div>';
    // F008: cada marcação grava sozinha (salvando, salvo, erro e novas tentativas); o resumo de cada camada acompanha
    const resumo = () => alvo.querySelectorAll('[data-pcam]').forEach(sec => {
      const sm = sec.querySelector('summary'), cs = d.camadas.find(c => c.camada === sec.dataset.pcam); if (!sm || !cs) return;
      const n = [...sec.querySelectorAll('[data-pcampo]')].filter(cb => cb.checked).length + cs.campos.filter(x => x.bloqueado && x.publico).length;
      sm.innerHTML = '<b>' + E(cs.rotulo) + '</b> · ' + n + ' de ' + cs.campos.length + ' públicos';
    });
    const form = SalvamentoAutomatico.formulario({
      raiz: alvo, estado: alvo.querySelector('#bc-pub-msg'), tentar: alvo.querySelector('#bc-pub-tentar'),
      ler: () => { const escolhas = {}; alvo.querySelectorAll('[data-pcam]').forEach(sec => { const e = {}; sec.querySelectorAll('[data-pcampo]').forEach(cb => { e[cb.dataset.pcampo] = cb.checked; }); escolhas[sec.dataset.pcam] = e; }); return { dados: { escolhas } }; },
      salvar: dd => this._req('PUT', '/publico/campos', dd),
      aoSalvo: r => { const m = alvo.querySelector('#bc-pub-msg'); if (m && r && r.mudaram) m.textContent += ' ' + r.mudaram + ' campo(s) mudaram. Já vale no aplicativo e na consulta pública.'; },
    });
    alvo.addEventListener('change', e => { if (e.target && e.target.matches('[data-pcampo]')) resumo(); });
    alvo.querySelector('#bc-pub-salvar').onclick = () => form.gravarAgora();
    alvo.querySelector('#bc-pub-ver').onclick = async () => {
      const id = alvo.querySelector('#bc-pub-id').value.trim(), pv = alvo.querySelector('#bc-pub-previa');
      if (!/^\d{1,12}$/.test(id)) { pv.innerHTML = '<div class="cdt-nota">Digite o número do lote no cadastro.</div>'; return; }
      try {   // a rota é a mesma do público e entrega só os campos abertos; o login só dispensa o aceite dos termos de uso (F009)
        const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/publico/lote/' + id, { headers: C._cab() }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || ('erro ' + r.status));
        pv.innerHTML = '<table class="bc-tab" id="bc-pub-tab"><thead><tr><th colspan="2">O público vê do lote nº ' + E(j.id) + '</th></tr></thead><tbody>' +
          (j.campos.length ? j.campos.map(x => '<tr><td>' + E(x.rotulo) + '</td><td>' + E(x.valor == null || x.valor === '' ? '—' : x.valor) + '</td></tr>').join('') : '<tr><td colspan="2" class="cdt-cinza">Nenhum campo deste lote está aberto ao público.</td></tr>') + '</tbody></table>';
      } catch (e) { pv.innerHTML = '<div class="cdt-nota">' + E(e.message) + '</div>'; }
    };
  },
};
window.BicCadastro = BicCadastro;

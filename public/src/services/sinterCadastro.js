/**
 * SGA — SINTER / CIB (F140: Planalto nº 216 e 217; Nova Prata NP53) · servidor: server/routes/sinter.js
 *
 * • Ficha do lote: o código CIB (Cadastro Imobiliário Brasileiro) atribuído pela Receita Federal, com o atalho para o
 *   visualizador oficial do Sinter; o CIB do ambiente de testes aparece à parte, marcado como não válido.
 * • Janela "SINTER / CIB": situação do município, lista dos lotes com e sem CIB (com CSV) e, para o administrador:
 *   correspondência dos campos (de onde vem cada campo da unidade imobiliária), conferência pelas regras do manual do Sinter,
 *   arquivo .zip (NDJSON) para "Enviar Arquivo de Imóveis" na tela do Sinter, envio direto (um lote ou até 200 por chamada),
 *   com o CIB devolvido gravado sozinho no lote, consulta das unidades já cadastradas, CIB digitado ou por planilha e
 *   a comparação dos dados do cadastro com os que o Sinter devolve.
 * • O envio leva só dados do imóvel. As credenciais do Sinter ficam no servidor; a tela só sabe se elas existem.
 */
window.SinterCib = {
  _s: { aba: 'situacao', lista: { situacao: 'com', ambiente: 'producao', busca: '', pagina: 1 } }, _sit: null, _cfg: null, _ids: null, _conf: null,
  POR_ENVIO: 200, POR_CONFERENCIA: 2000,
  _C() { return window.CadastroMapa; },
  esc(x) { return this._C().esc(x); },
  _base() { const C = this._C(); return C._API + '/api/sinter/' + C._ibge; },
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
  _msg(t, erro) { const m = document.getElementById('snt-msg'); if (m) { m.textContent = t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _data(d) { return d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; },
  _n(v) { return Number(v || 0).toLocaleString('pt-BR'); },
  ORIGEM: { envio: 'devolvido pelo Sinter no envio', consulta: 'trazido pela consulta ao Sinter', manual: 'digitado', planilha: 'gravado por planilha' },
  RESULTADO: { efetivado: 'Efetivado', ja_cadastrada: 'Já cadastrada no Sinter', rejeitado: 'Rejeitado', sem_resposta: 'Sem resposta', nao_localizada: 'Não localizada', ja_tem_cib: 'Já tinha CIB', com_problema: 'Não enviado (conferência)', gravado: 'Gravado', alterado: 'Alterado', igual: 'Já estava igual', recusado: 'Recusado' },
  MODO: { unico: 'Uma unidade', lote: 'Várias unidades', arquivo: 'Arquivo para a tela do Sinter', consulta: 'Consulta ao Sinter' },
  _css() {
    if (document.getElementById('snt-css')) return;
    const s = document.createElement('style'); s.id = 'snt-css';
    s.textContent = ['#snt-modal .cdt-folha{width:min(1180px,calc(100% - 24px));padding:12px 14px}', '#snt-modal .snt-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0;background:#fff;color:#222}',
      '#snt-modal .snt-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:4px 0}', '#snt-modal label{font-size:12px;color:#444;display:flex;flex-direction:column;gap:2px}',
      '#snt-modal label.snt-ck{flex-direction:row;align-items:center;gap:6px;font-size:13px;color:#222}',
      '#snt-modal input[type=text],#snt-modal select,#snt-modal textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%}',
      '#snt-modal .snt-rol{overflow-x:auto}', '#snt-modal table.snt-t{border-collapse:collapse;width:100%;font-size:12.5px;color:#222}', '#snt-modal .snt-t th,#snt-modal .snt-t td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}',
      '#snt-modal .snt-t th{background:#f4f6f5;white-space:nowrap}', '#snt-modal .snt-abas{display:flex;gap:4px;flex-wrap:wrap;margin:2px 0 6px}', '#snt-modal .snt-abas button[aria-selected=true]{background:#1f6f43;color:#fff;border-color:#1f6f43}',
      '#snt-modal .snt-num{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:6px 0}', '#snt-modal .snt-num div{border:1px solid #d5dbd8;border-radius:6px;padding:8px;background:#fff;color:#222}',
      '#snt-modal .snt-num b{display:block;font-size:20px}', '#snt-modal .snt-av{font-size:12.5px;color:#7a4b00;margin:4px 0}', '#snt-modal .snt-ok{color:#1f6f43}', '#snt-modal .snt-er{color:#b23b00}',
      '#snt-modal code,.snt-cib{font-family:ui-monospace,Menlo,Consolas,monospace}', '#snt-modal code{background:#f1f3f2;padding:1px 4px;border-radius:3px;font-size:12px;word-break:break-all}',
      '#snt-modal .snt-dp{width:230px;min-height:54px;font-size:12px}', '#snt-modal .snt-peq{font-size:12px;color:#555}', '#snt-modal a{color:#1a5fb4}',
      '.snt-ficha{margin-top:8px;border-top:1px solid #d5dbd8;padding-top:6px;font-size:13px}', '.snt-ficha .snt-cib{font-size:15px;font-weight:700;letter-spacing:.5px}', '.snt-ficha a{color:#1a5fb4}',
      '.snt-ficha input[type=text],.snt-ficha select{padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%}', '.snt-ficha .snt-form{display:flex;flex-direction:column;gap:5px;margin:6px 0}'].join('');
    document.head.appendChild(s);
  },

  /* ── ficha do lote ─────────────────────────────────────────────────────── */
  async naFichaDoLote(el, loteId) {
    const C = this._C(); if (!el || !C || !C._logado()) return;
    this._css();
    let f;
    try { f = await this._req('GET', '/lote/' + loteId); } catch (e) { return; }            // sem a tabela, sem permissão ou sem rede: a ficha segue sem o bloco
    if (!C._ficha || C._ficha.id !== loteId || !el.isConnected) return;
    const E = x => this.esc(x), linha = (c, teste) => '<div class="snt-linha" data-amb="' + c.ambiente + '">' + (teste ? '<span class="snt-peq">CIB do ambiente de testes (não vale como CIB do imóvel): </span>' : '') +
      '<span class="snt-cib">' + E(c.formatado) + '</span>' + (c.situacao ? ' · ' + E(c.situacao) : '') + ' <span class="snt-peq">· ' + E(this.ORIGEM[c.origem] || c.origem) + ' em ' + E(this._data(c.atualizado_em)) + '</span>' +
      (c.dv_ok ? '' : '<div class="snt-av" style="color:#7a4b00">O dígito verificador deste código não confere com a regra da Receita Federal: confira no Sinter.</div>') + '</div>';
    el.className = 'snt-ficha';
    el.innerHTML = '<b>CIB — Cadastro Imobiliário Brasileiro</b>' +
      (f.cib ? linha(f.cib, false) : '<div class="snt-linha snt-sem"><i>Este lote ainda não tem CIB gravado.</i></div>') + (f.cib_teste ? linha(f.cib_teste, true) : '') +
      '<div class="cdt-acoes" style="margin-top:4px">' +
        (f.cib ? '<a id="snt-oficial" href="' + E(f.consulta_oficial) + '" target="_blank" rel="noopener noreferrer" title="Abre o serviço de consulta de imóveis do Sinter (Receita Federal), em outra janela, para conferir o mesmo código e os dados cadastrais">Conferir no visualizador do Sinter ↗</a>' +
          '<button class="cdt-b" id="snt-copiar" title="Copia o código CIB para colar no visualizador do Sinter">Copiar o CIB</button>' : '') +
        (f.admin ? '<button class="cdt-b" id="snt-comparar" title="Mostra, lado a lado, os dados deste lote no cadastro e os que o Sinter devolve para o mesmo imóvel">Comparar com o Sinter</button>' +
          '<button class="cdt-b" id="snt-enviar1" title="Envia este lote ao Sinter (inclusão de uma unidade) e grava o CIB devolvido">Enviar ao Sinter</button>' +
          '<button class="cdt-b" id="snt-digitar">Digitar o CIB</button>' + (f.cib || f.cib_teste ? '<button class="cdt-b" id="snt-tirar">Tirar o CIB</button>' : '') : '') +
      '</div><div id="snt-fmsg" role="status" class="snt-peq"></div><div id="snt-fform"></div>' +
      (f.historico.length ? '<details class="snt-hist"><summary>Histórico do CIB (' + f.historico.length + ')</summary>' + f.historico.map(h => '<div class="snt-peq">' + E(this._data(h.em)) + ' · ' + E(h.ambiente_nome) + ' · ' +
        (h.evento === 'removido' ? 'removido ' + E(h.antes) : h.evento === 'alterado' ? 'de ' + E(h.antes) + ' para ' + E(h.depois) : 'gravado ' + E(h.depois)) + ' · ' + E(this.ORIGEM[h.origem] || h.origem) + (h.motivo ? ' · ' + E(h.motivo) : '') + '</div>').join('') + '</details>' : '');
    const fm = (t, erro) => { const m = el.querySelector('#snt-fmsg'); if (m) { m.textContent = t; m.style.color = erro ? '#b23b00' : '#1f6f43'; } }, de = id => el.querySelector('#' + id), recarregar = () => this.naFichaDoLote(el, loteId);
    if (de('snt-copiar')) de('snt-copiar').onclick = async () => { try { await navigator.clipboard.writeText(f.cib.formatado); fm('CIB copiado.'); } catch (_) { fm('Não foi possível copiar: selecione o código e copie.', true); } };
    if (de('snt-comparar')) de('snt-comparar').onclick = () => this.abrirJanela({ comparar: loteId });
    if (de('snt-enviar1')) de('snt-enviar1').onclick = () => {
      de('snt-fform').innerHTML = '<div class="snt-form"><span>Enviar este lote ao Sinter, no ambiente em uso no município? O CIB devolvido é gravado neste lote.</span>' +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="snt-e1-sim">Enviar</button><button class="cdt-b" id="snt-e1-nao">Cancelar</button></div></div>';
      de('snt-e1-nao').onclick = () => { de('snt-fform').innerHTML = ''; };
      de('snt-e1-sim').onclick = async () => {
        de('snt-e1-sim').disabled = true; fm('Enviando ao Sinter…');
        try {
          const r = await this._req('POST', '/enviar', { ids: [loteId] }), it = r.itens[0] || {};
          if (it.resultado === 'efetivado' || (it.resultado === 'ja_cadastrada' && it.cib)) { await recarregar(); const m = el.querySelector('#snt-fmsg'); if (m) { m.textContent = it.resultado === 'efetivado' ? 'O Sinter atribuiu o CIB ' + it.cib + ' e ele foi gravado no lote.' : 'A unidade já estava no Sinter: o CIB ' + it.cib + ' foi gravado no lote.'; m.style.color = '#1f6f43'; } return; }
          de('snt-fform').innerHTML = ''; fm(this._textoItem(it), true);
        } catch (e) { de('snt-fform').innerHTML = ''; fm(e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.', true); }
      };
    };
    const formCib = tirar => {
      de('snt-fform').innerHTML = '<div class="snt-form">' + (tirar ? '' : '<label>Código CIB (AAAAAAA-D)<input type="text" id="snt-d-cib" maxlength="12" autocomplete="off" spellcheck="false"></label>') +
        '<label>Ambiente<select id="snt-d-amb"><option value="producao">Produção</option><option value="teste">Testes Prefeituras</option></select></label>' +
        '<label>' + (tirar ? 'Motivo' : 'De onde veio o código') + '<input type="text" id="snt-d-mot" maxlength="300" autocomplete="off"></label>' +
        '<label class="snt-ck" id="snt-d-dvl" hidden style="display:none"><input type="checkbox" id="snt-d-dv"> Conferi no Sinter: gravar mesmo com o dígito verificador que não confere</label>' +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="snt-d-ok">' + (tirar ? 'Tirar o CIB' : 'Gravar o CIB') + '</button><button class="cdt-b" id="snt-d-nao">Cancelar</button></div></div>';
      if (tirar && !f.cib && f.cib_teste) de('snt-d-amb').value = 'teste';
      de('snt-d-nao').onclick = () => { de('snt-fform').innerHTML = ''; fm(''); };
      de('snt-d-ok').onclick = async () => {
        const corpo = { ambiente: de('snt-d-amb').value, motivo: de('snt-d-mot').value };
        if (!tirar) { corpo.cib = de('snt-d-cib').value; if (de('snt-d-dv').checked) corpo.mesmo_assim = true; }
        try { await this._req(tirar ? 'DELETE' : 'PUT', '/lote/' + loteId + '/cib', corpo); await recarregar(); const m = el.querySelector('#snt-fmsg'); if (m) { m.textContent = tirar ? 'CIB tirado do lote.' : 'CIB gravado.'; m.style.color = '#1f6f43'; } }
        catch (e) { fm(e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.', true); if (e.dados && e.dados.dv === false) { const l = de('snt-d-dvl'); l.hidden = false; l.style.display = ''; } }
      };
    };
    if (de('snt-digitar')) de('snt-digitar').onclick = () => formCib(false);
    if (de('snt-tirar')) de('snt-tirar').onclick = () => formCib(true);
  },
  _textoItem(it) {
    const f = (it.falhas || []).map(x => (x.campo || 'campo') + ': ' + (x.erro || x.descricao || 'falha') + (x.codigo ? ' (falha ' + x.codigo + ')' : '')).join('; ');
    const p = (it.problemas || []).map(x => x.texto).join('; ');
    return (this.RESULTADO[it.resultado] || it.resultado || 'Sem resultado') + (it.mensagem ? ' — ' + it.mensagem : '') + (f ? ' — ' + f : '') + (p ? ' — ' + p : '');
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrirJanela(op) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para ver o SINTER / CIB.', true);
    this._css();
    let r;
    try { r = await this._req('GET', '/situacao'); }
    catch (e) { return C._status(e.status === 503 ? 'O SINTER / CIB ainda não foi habilitado neste ambiente.' : 'SINTER / CIB: ' + e.message, true); }
    this._sit = r; this._ids = op && op.ids && op.ids.length ? op.ids.slice() : null; this._conf = null;
    let d = document.getElementById('snt-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'snt-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>SINTER / CIB — Cadastro Imobiliário Brasileiro</b><span style="flex:1"></span><button class="cdt-b" id="snt-fechar">Fechar</button></div>' +
      '<div class="cdt-folha"><div class="snt-abas" role="tablist"></div><div id="snt-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="snt-corpo"></div></div></div>';
    d.querySelector('#snt-fechar').onclick = () => this.fechar();
    if (op && op.comparar) return this._comparar(op.comparar);
    this._aba(this._ids && r.admin ? 'enviar' : 'situacao');
  },
  fechar() { const d = document.getElementById('snt-modal'); if (d) d.remove(); },
  _corpo() { return document.getElementById('snt-corpo'); },
  _abas(ativa) {
    const a = document.querySelector('#snt-modal .snt-abas'); if (!a) return;
    const l = [['situacao', 'Situação'], ['lista', 'Lotes e CIB']].concat(this._sit.admin ? [['corr', 'Correspondência dos campos'], ['enviar', 'Conferir e enviar'], ['planilha', 'Registrar CIB'], ['envios', 'Envios']] : []);
    a.innerHTML = l.map(([k, t]) => '<button class="cdt-b" role="tab" data-aba="' + k + '" aria-selected="' + (k === ativa) + '">' + t + '</button>').join('');
    a.querySelectorAll('button').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
  },
  async _aba(k) {
    this._s.aba = k; this._abas(k); this._msg('');
    const c = this._corpo(); if (!c) return; c.innerHTML = '<div class="cdt-nota">Carregando…</div>';
    try { await this['_tela_' + k](); } catch (e) { c.innerHTML = ''; this._msg(e.message, true); }
  },

  /* ── situação ──────────────────────────────────────────────────────────── */
  async _tela_situacao() {
    const s = this._sit = await this._req('GET', '/situacao'), E = x => this.esc(x), n = v => this._n(v);
    this._corpo().innerHTML = '<div class="snt-num">' +
      '<div id="snt-n-lotes"><b>' + n(s.lotes) + '</b>lotes no cadastro</div><div id="snt-n-cib"><b>' + n(s.com_cib) + '</b>com CIB (produção)</div>' +
      '<div id="snt-n-sem"><b>' + n(s.lotes - s.com_cib) + '</b>sem CIB</div><div id="snt-n-teste"><b>' + n(s.com_cib_teste) + '</b>com CIB do ambiente de testes</div><div id="snt-n-insc"><b>' + n(s.sem_inscricao) + '</b>sem inscrição imobiliária</div></div>' +
      '<div class="snt-cx"><div>Ambiente do Sinter em uso neste município: <b id="snt-amb">' + E(s.ambiente_nome) + '</b>' + (s.ambiente === 'teste' ? ' <span class="snt-av">— os códigos gerados no ambiente de testes não são CIBs válidos.</span>' : '') + '</div>' +
        '<div id="snt-pronta" class="' + (s.correspondencia_pronta ? 'snt-ok' : 'snt-er') + '">' + (s.correspondencia_pronta ? 'A correspondência dos campos está pronta.' : 'A correspondência dos campos ainda não está pronta (falta a fonte de ' + s.faltas.length + ' campo(s) obrigatório(s)).') + '</div>' +
        (s.admin ? '<div id="snt-cred" class="' + (s.credenciais ? 'snt-ok' : 'snt-av') + '">' + (s.credenciais ? 'O servidor tem as credenciais do Sinter para este município: o envio direto está disponível.'
          : 'O servidor não tem as credenciais do Sinter para este município. Sem elas, gere o arquivo e envie pela tela do Sinter, e registre os CIBs devolvidos em "Registrar CIB". As credenciais são entregues pelo Sinter ao transmissor habilitado pelo município e ficam só no servidor.') + '</div>' : '') + '</div>' +
      '<div class="snt-cx snt-peq">O CIB é o código que a Receita Federal atribui a cada imóvel pelo Sinter. ' +
        '<a href="' + E(s.consulta_oficial) + '" target="_blank" rel="noopener noreferrer">Consultar imóveis no Sinter (visualizador oficial) ↗</a> · ' +
        '<a href="' + E(s.tela_sinter) + '" target="_blank" rel="noopener noreferrer">Tela do Sinter para o município (' + E(s.ambiente_nome) + ') ↗</a> · ' +
        '<a href="' + E(s.manual) + '" target="_blank" rel="noopener noreferrer">Manual operacional do Sinter ↗</a></div>';
  },

  /* ── lista ─────────────────────────────────────────────────────────────── */
  _consulta(f, csv) { return '?situacao=' + f.situacao + '&ambiente=' + f.ambiente + '&busca=' + encodeURIComponent(f.busca) + (csv ? '&formato=csv' : '&pagina=' + f.pagina); },
  async _tela_lista() {
    const f = this._s.lista, r = await this._req('GET', '/lista' + this._consulta(f)), E = x => this.esc(x), paginas = Math.max(1, Math.ceil(r.total / r.por_pagina));
    this._corpo().innerHTML = '<div class="snt-lin">' +
      '<label>Mostrar<select id="snt-l-sit"><option value="com">Com CIB</option><option value="sem">Sem CIB</option><option value="todos">Todos</option></select></label>' +
      '<label>Ambiente<select id="snt-l-amb"><option value="producao">Produção</option><option value="teste">Testes Prefeituras</option></select></label>' +
      '<label>Inscrição, código do lote ou CIB<input type="text" id="snt-l-busca" maxlength="60" autocomplete="off"></label>' +
      '<button class="cdt-b cdt-pri" id="snt-l-ok">Filtrar</button><button class="cdt-b" id="snt-l-csv" title="Baixa a lista inteira deste filtro em CSV">⬇ CSV</button></div>' +
      '<div id="snt-l-tot" class="snt-peq">' + this._n(r.total) + (r.total === 1 ? ' lote' : ' lotes') + ' · página ' + r.pagina + ' de ' + paginas + '</div>' +
      '<div class="snt-rol"><table class="snt-t" id="snt-l-tab"><thead><tr><th>Inscrição</th><th>Código do lote</th><th>CIB</th><th>Situação no Sinter</th><th>Origem</th><th>Gravado em</th><th></th></tr></thead><tbody>' +
      (r.itens.length ? r.itens.map(i => '<tr data-id="' + i.lote_id + '"><td>' + E(i.inscricao || '—') + '</td><td>' + E(i.cod_lote || '—') + '</td><td class="snt-cib">' + (i.cib ? E(i.formatado) + (i.dv_ok ? '' : ' <span class="snt-av" title="O dígito verificador não confere">⚠</span>') : '—') +
        '</td><td>' + E(i.situacao || '') + '</td><td>' + E(i.cib ? this.ORIGEM[i.origem] || i.origem : '') + '</td><td>' + E(this._data(i.atualizado_em)) + '</td><td><button class="cdt-b snt-ver" title="Abre a ficha do lote no mapa">Ver o lote</button></td></tr>').join('')
        : '<tr><td colspan="7"><i>Nenhum lote neste filtro.</i></td></tr>') + '</tbody></table></div>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="snt-l-ant"' + (r.pagina <= 1 ? ' disabled' : '') + '>◀ Anterior</button><button class="cdt-b" id="snt-l-prox"' + (r.pagina >= paginas ? ' disabled' : '') + '>Próxima ▶</button></div>';
    const c = this._corpo(), de = id => c.querySelector('#' + id);
    de('snt-l-sit').value = f.situacao; de('snt-l-amb').value = f.ambiente; de('snt-l-busca').value = f.busca;
    const filtrar = () => { Object.assign(f, { situacao: de('snt-l-sit').value, ambiente: de('snt-l-amb').value, busca: de('snt-l-busca').value.trim(), pagina: 1 }); this._aba('lista'); };
    de('snt-l-ok').onclick = filtrar; de('snt-l-busca').onkeydown = e => { if (e.key === 'Enter') filtrar(); };
    de('snt-l-ant').onclick = () => { f.pagina--; this._aba('lista'); }; de('snt-l-prox').onclick = () => { f.pagina++; this._aba('lista'); };
    de('snt-l-csv').onclick = async () => { try { const x = await this._req('GET', '/lista' + this._consulta(f, true), null, true); this._baixar(await x.blob(), 'cib-' + this._C()._ibge + '-' + f.ambiente + '.csv'); } catch (e) { this._msg(e.message, true); } };
    c.querySelectorAll('.snt-ver').forEach(b => { b.onclick = () => { const id = Number(b.closest('tr').dataset.id); this.fechar(); this._C().abrirLote(id); }; });
  },
  _baixar(blob, nome) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); },

  /* ── correspondência dos campos (administrador) ───────────────────────── */
  QUANDO(def) {
    const q = def.quando;
    if (q === 'sempre') return 'Obrigatório'; if (q === 'opcional') return 'Opcional'; if (q === 'bairro') return 'Obrigatório quando o imóvel tem bairro';
    const t = { obrigatorio: 'obrigatório', opcional: 'opcional', vazio: 'não se informa' };
    return 'Territorial: ' + t[q[1]] + ' · predial: ' + t[q[2]] + ' · especial: ' + t[q[3]];
  },
  async _tela_corr() {
    const g = this._cfg = await this._req('GET', '/config'), E = x => this.esc(x), F = g.fontes;
    const dom = def => (def.dominio ? Object.entries(g.dominios[def.dominio]).map(([k, v]) => k + ' ' + v).join(' · ') : '');
    const linha = def => {
      const e = g.correspondencia[def.campo] || {}, fixa = def.campo === 'inscricaoImobiliaria', dp = def.tipo === 'codigo' || def.tipo === 'booleano';
      const sel = (id, ops, val) => '<select class="' + id + '">' + ops.map(([v, t]) => '<option value="' + E(v) + '"' + (String(v) === String(val == null ? '' : val) ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select>';
      const depara = e.depara ? Object.entries(e.depara).map(([k, v]) => k + ' = ' + (v === true ? 'sim' : v === false ? 'não' : v)).join('\n') : '';
      return '<tr data-campo="' + def.campo + '" data-tipo="' + def.tipo + '"><td><b>' + E(def.rotulo) + '</b><div class="snt-peq"><code>' + def.campo + '</code> · ' + E(this.QUANDO(def)) + (dom(def) ? '<br>' + E(dom(def)) : '') +
        (def.campo === 'tipoLogradouro' ? '<br>A tabela oficial tem centenas de códigos: <a href="' + E(g.manual) + 'api/dominios/tipo-logradouro.html" target="_blank" rel="noopener noreferrer">Tipo de Logradouro no manual ↗</a>' +
          (g.tipos_logradouro.length ? '<br>Tipos no cadastro deste município: ' + E(g.tipos_logradouro.join(', ')) : '') : '') + '</div></td>' +
        (fixa ? '<td colspan="3"><i>Sempre a inscrição imobiliária do lote (é por ela que o Sinter identifica a unidade).</i></td>' :
          '<td>' + sel('snt-c-fonte', [['', '— não enviar —'], ['sga', 'Medido pelo SGA'], ['bic', 'Campo do BIC do lote'], ['atributo', 'Atributo importado do lote'], ['coluna', 'Coluna do lote'], ['fixo', 'Valor fixo']], e.fonte) + '</td>' +
          '<td class="snt-c-chave" data-val="' + E(e.chave == null ? '' : e.chave) + '"></td>' +
          '<td>' + (dp ? '<textarea class="snt-dp snt-c-dp" spellcheck="false" placeholder="valor do cadastro = ' + (def.tipo === 'booleano' ? 'sim ou não' : 'código') + '">' + E(depara) + '</textarea>' : '<span class="snt-peq">—</span>') + '</td>') + '</tr>';
    };
    this._corpo().innerHTML = '<div class="snt-cx"><div class="snt-lin"><label>Ambiente do Sinter<select id="snt-c-amb">' + Object.entries(g.ambientes).map(([k, a]) => '<option value="' + k + '"' + (k === g.ambiente ? ' selected' : '') + '>' + E(a.nome) + '</option>').join('') + '</select></label>' +
      '<span class="snt-peq">Campos e códigos lidos do manual operacional do Sinter em ' + E(g.lido_em.split('-').reverse().join('/')) + '. O envio leva só dados do imóvel: titular, cartório e ITBI não são enviados.</span></div>' +
      '<div class="snt-av" id="snt-c-faltas"></div></div>' +
      '<div class="snt-rol"><table class="snt-t" id="snt-c-tab"><thead><tr><th>Campo da unidade imobiliária</th><th>De onde vem</th><th>Qual</th><th>De / para (uma linha por valor)</th></tr></thead><tbody>' + g.campos.map(linha).join('') + '</tbody></table></div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="snt-c-gravar">Gravar a correspondência</button></div>';
    const c = this._corpo();
    const chave = tr => {
      const fonte = tr.querySelector('.snt-c-fonte').value, td = tr.querySelector('.snt-c-chave'), val = td.dataset.val;
      const sel = ops => '<select class="snt-c-k">' + ops.map(([v, t]) => '<option value="' + E(v) + '"' + (v === val ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select>';
      td.innerHTML = fonte === 'sga' ? sel(Object.entries(F.sga)) : fonte === 'coluna' ? sel(Object.entries(F.coluna)) : fonte === 'bic' ? (F.bic.length ? sel(F.bic.map(b => [b.chave, b.rotulo])) : '<span class="snt-av">O BIC do lote não tem campo liberado.</span>')
        : fonte === 'atributo' ? '<input type="text" class="snt-c-k" maxlength="80" list="snt-c-atr" value="' + E(val) + '" placeholder="nome do atributo">' : fonte === 'fixo' ? '<input type="text" class="snt-c-k" maxlength="300" value="' + E(val) + '" placeholder="valor">' : '';
    };
    c.insertAdjacentHTML('beforeend', '<datalist id="snt-c-atr">' + F.atributo.map(a => '<option value="' + E(a) + '">').join('') + '</datalist>');
    c.querySelectorAll('#snt-c-tab tbody tr').forEach(tr => { const f = tr.querySelector('.snt-c-fonte'); if (!f) return; chave(tr); f.onchange = () => { tr.querySelector('.snt-c-chave').dataset.val = ''; chave(tr); }; });
    const faltas = l => { const m = c.querySelector('#snt-c-faltas'); m.textContent = l.length ? 'Falta escolher a fonte de: ' + l.map(k => (g.campos.find(x => x.campo === k) || {}).rotulo || k).join(', ') + '.' : ''; };
    faltas(g.faltas);
    c.querySelector('#snt-c-gravar').onclick = async () => {
      const corr = {};
      try {
        c.querySelectorAll('#snt-c-tab tbody tr').forEach(tr => {
          const f = tr.querySelector('.snt-c-fonte'); if (!f || !f.value) return;
          const k = tr.querySelector('.snt-c-k'), item = { fonte: f.value, chave: k ? k.value : '' }, dp = tr.querySelector('.snt-c-dp');
          if (dp && dp.value.trim()) {
            item.depara = {};
            dp.value.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => { const i = l.lastIndexOf('='); if (i < 1) throw new Error('de/para de "' + tr.querySelector('b').textContent + '": escreva "valor do cadastro = código" em cada linha'); item.depara[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
          }
          corr[tr.dataset.campo] = item;
        });
        const r = await this._req('PUT', '/config', { ambiente: c.querySelector('#snt-c-amb').value, correspondencia: corr });
        faltas(r.faltas); this._sit = await this._req('GET', '/situacao'); this._conf = null;
        this._msg(r.faltas.length ? 'Correspondência gravada, mas ainda falta a fonte de ' + r.faltas.length + ' campo(s) obrigatório(s).' : 'Correspondência gravada.', !!r.faltas.length);
      } catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── conferir e enviar (administrador) ─────────────────────────────────── */
  async _tela_enviar() {
    const s = this._sit = await this._req('GET', '/situacao'), E = x => this.esc(x), c = this._corpo();
    c.innerHTML = '<div class="snt-cx"><div class="snt-lin"><label>Lotes<select id="snt-e-sel">' + (this._ids ? '<option value="ids">Os ' + this._n(this._ids.length) + ' lotes da consulta</option>' : '') +
      '<option value="sem_cib">Todos os lotes sem CIB (' + E(s.ambiente_nome) + ')</option></select></label><button class="cdt-b cdt-pri" id="snt-e-conf">Conferir</button>' +
      '<span class="snt-peq">Ambiente em uso: <b>' + E(s.ambiente_nome) + '</b>. A conferência monta a unidade de cada lote e aplica as regras do manual do Sinter; não envia nada.</span></div>' +
      (s.correspondencia_pronta ? '' : '<div class="snt-er" id="snt-e-npronta">A correspondência dos campos ainda não está pronta: preencha-a na aba "Correspondência dos campos".</div>') + '</div><div id="snt-e-res"></div>';
    c.querySelector('#snt-e-conf').disabled = !s.correspondencia_pronta;
    c.querySelector('#snt-e-conf').onclick = () => this._conferir(c.querySelector('#snt-e-sel').value);
    if (this._conf) this._mostrarConferencia();
  },
  async _conferir(tipo) {
    const res = document.getElementById('snt-e-res'); if (!res) return;
    try {
      let ids = this._ids;
      if (tipo === 'sem_cib') { this._msg('Listando os lotes sem CIB…'); const sl = await this._req('POST', '/selecao', { tipo: 'sem_cib' }); ids = sl.ids; if (sl.cortada) this._msg('O município tem mais lotes do que a seleção comporta de uma vez; os primeiros ' + this._n(ids.length) + ' foram listados.', true); }
      if (!ids || !ids.length) { this._conf = null; res.innerHTML = ''; return this._msg('Nenhum lote na seleção.', true); }
      const t = { tipo, ids, pedidos: ids.length, encontrados: 0, prontos: 0, com_cib: 0, com_problema: 0, prontos_ids: [], porCampo: {}, itens: [] };
      for (let i = 0; i < ids.length; i += this.POR_CONFERENCIA) {
        this._msg('Conferindo… ' + this._n(Math.min(i + this.POR_CONFERENCIA, ids.length)) + ' de ' + this._n(ids.length));
        const r = await this._req('POST', '/conferir', { ids: ids.slice(i, i + this.POR_CONFERENCIA), detalhe: 'problemas' });
        t.ambiente = r.ambiente; t.encontrados += r.encontrados; t.prontos += r.prontos; t.com_cib += r.com_cib; t.com_problema += r.com_problema; t.prontos_ids.push(...r.prontos_ids);
        r.problemas_por_campo.forEach(p => { const a = t.porCampo[p.campo] = t.porCampo[p.campo] || { rotulo: p.rotulo, n: 0 }; a.n += p.n; });
        if (t.itens.length < 200) t.itens.push(...r.itens.slice(0, 200 - t.itens.length));
      }
      this._conf = t; this._msg('Conferência concluída.'); this._mostrarConferencia();
    } catch (e) { this._msg(e.message, true); }
  },
  _mostrarConferencia() {
    const t = this._conf, res = document.getElementById('snt-e-res'), s = this._sit, E = x => this.esc(x), n = v => this._n(v); if (!t || !res) return;
    const campos = Object.entries(t.porCampo).sort((a, b) => b[1].n - a[1].n);
    res.innerHTML = '<div class="snt-num"><div id="snt-e-pedidos"><b>' + n(t.encontrados) + '</b>lotes conferidos</div><div id="snt-e-prontos"><b>' + n(t.prontos) + '</b>prontos para enviar</div>' +
      '<div id="snt-e-prob"><b>' + n(t.com_problema) + '</b>com problema</div><div id="snt-e-comcib"><b>' + n(t.com_cib) + '</b>já com CIB</div></div>' +
      (campos.length ? '<div class="snt-cx" id="snt-e-campos"><b>O que impede o envio</b> (lotes por campo): ' + campos.map(([k, v]) => E(v.rotulo) + ' <b>' + n(v.n) + '</b>').join(' · ') + '</div>' : '') +
      (t.itens.length ? '<details class="snt-cx" id="snt-e-det"><summary>Lotes com problema' + (t.com_problema > t.itens.length ? ' (os primeiros ' + t.itens.length + ' de ' + n(t.com_problema) + ')' : ' (' + t.itens.length + ')') + '</summary><div class="snt-rol"><table class="snt-t"><thead><tr><th>Inscrição</th><th>Código do lote</th><th>Problemas</th></tr></thead><tbody>' +
        t.itens.map(i => '<tr><td>' + E(i.inscricao || '—') + '</td><td>' + E(i.cod_lote || '—') + '</td><td>' + i.problemas.map(p => E(p.texto)).join('<br>') + '</td></tr>').join('') + '</tbody></table></div></details>' : '') +
      '<div class="snt-cx"><b>Arquivo para a tela do Sinter</b><div class="snt-peq">Gera o .zip com o arquivo NDJSON de inclusão (uma unidade por linha), no formato do serviço "Enviar Arquivo de Imóveis". Quem envia é o usuário do município, na tela do Sinter, com a conta gov.br. Depois, os CIBs devolvidos entram por "Registrar CIB" ou, com as credenciais no servidor, por "Consultar no Sinter".</div>' +
        '<div class="cdt-acoes"><button class="cdt-b" id="snt-e-arq"' + (t.prontos ? '' : ' disabled') + '>⬇ Gerar o arquivo (' + n(t.prontos) + ')</button></div></div>' +
      '<div class="snt-cx"><b>Envio direto ao Sinter</b>' + (s.credenciais ? '<div class="snt-peq">Envia os lotes prontos (um lote: inclusão de uma unidade; mais de um: até 200 por chamada) e grava no cadastro o CIB devolvido para cada inscrição.</div>' +
          (t.ambiente === 'producao' ? '<label class="snt-ck"><input type="checkbox" id="snt-e-conf-prod"> Confirmo o envio de ' + n(t.prontos) + ' unidade(s) ao ambiente de <b>Produção</b> do Sinter</label>' : '') +
          '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="snt-e-enviar"' + (t.prontos ? '' : ' disabled') + '>Enviar ao Sinter (' + n(t.prontos) + ')</button>' +
          '<button class="cdt-b" id="snt-e-consultar"' + (t.prontos || t.com_problema ? '' : ' disabled') + ' title="Para unidades que já foram enviadas pela tela do Sinter: consulta cada inscrição e grava o CIB que o Sinter devolver">Consultar no Sinter os prontos</button></div>'
        : '<div class="snt-av" id="snt-e-semcred">O servidor não tem as credenciais do Sinter para este município: use o arquivo acima.</div>') + '</div><div id="snt-e-andamento"></div>';
    const de = id => res.querySelector('#' + id);
    de('snt-e-arq').onclick = () => this._arquivo();
    if (de('snt-e-enviar')) de('snt-e-enviar').onclick = () => { const ck = de('snt-e-conf-prod'); if (ck && !ck.checked) return this._msg('Marque a confirmação do envio ao ambiente de Produção.', true); this._enviar('enviar'); };
    if (de('snt-e-consultar')) de('snt-e-consultar').onclick = () => this._enviar('consultar');
  },
  async _arquivo() {
    const t = this._conf; if (!t) return;
    if (t.tipo === 'ids' && t.ids.length > 10000) return this._msg('O arquivo por seleção aceita até 10.000 lotes: use "Todos os lotes sem CIB" ou reduza a seleção.', true);
    this._msg('Gerando o arquivo…');
    try {
      const r = await this._req('POST', '/arquivo', t.tipo === 'ids' ? { tipo: 'ids', ids: t.ids } : { tipo: 'sem_cib' }, true), cd = r.headers.get('Content-Disposition') || '', nome = (/filename="([^"]+)"/.exec(cd) || [])[1] || 'sinter-ui.zip';
      this._baixar(await r.blob(), nome);
      this._msg('Arquivo gerado com ' + this._n(r.headers.get('X-SGA-Unidades')) + ' unidade(s): ' + nome + '. Envie-o em "Enviar Arquivo de Imóveis", na tela do Sinter.');
    } catch (e) { this._msg(e.message, true); }
  },
  async _enviar(acao) {
    const t = this._conf, and = document.getElementById('snt-e-andamento'); if (!t || !and) return;
    const ids = t.prontos_ids.slice(), passo = acao === 'enviar' ? this.POR_ENVIO : 50, tot = { efetivados: 0, ja_cadastrados: 0, rejeitados: 0, gravados: 0 }, itens = [];
    document.querySelectorAll('#snt-e-res button').forEach(b => { b.disabled = true; });
    let erro = null, feitos = 0;
    for (let i = 0; i < ids.length && !erro; i += passo) {
      this._msg((acao === 'enviar' ? 'Enviando ao Sinter… ' : 'Consultando o Sinter… ') + this._n(Math.min(i + passo, ids.length)) + ' de ' + this._n(ids.length));
      try {
        const r = await this._req('POST', '/' + acao, { ids: ids.slice(i, i + passo) }); feitos += ids.slice(i, i + passo).length;
        if (acao === 'enviar') { tot.efetivados += r.efetivados; tot.ja_cadastrados += r.ja_cadastrados; tot.rejeitados += r.rejeitados; } else { tot.gravados += r.gravados; tot.rejeitados += r.consultados - r.gravados; }
        itens.push(...r.itens.filter(x => !(x.resultado === 'efetivado' || (x.resultado === 'ja_cadastrada' && x.cib))));
      } catch (e) { erro = e; }
    }
    const E = x => this.esc(x), n = v => this._n(v);
    and.innerHTML = '<div class="snt-cx" id="snt-e-fim"><b>' + (acao === 'enviar' ? 'Resultado do envio' : 'Resultado da consulta') + '</b><div class="snt-num">' +
      (acao === 'enviar' ? '<div id="snt-r-efet"><b>' + n(tot.efetivados) + '</b>efetivados (CIB gravado)</div><div id="snt-r-ja"><b>' + n(tot.ja_cadastrados) + '</b>já cadastrados no Sinter</div>' : '<div id="snt-r-grav"><b>' + n(tot.gravados) + '</b>com o CIB trazido e gravado</div>') +
      '<div id="snt-r-rej"><b>' + n(tot.rejeitados) + '</b>' + (acao === 'enviar' ? 'rejeitados ou sem resposta' : 'sem CIB no Sinter') + '</div></div>' +
      (erro ? '<div class="snt-er" id="snt-r-erro">Parou depois de ' + n(feitos) + ' de ' + n(ids.length) + ' lotes: ' + E(erro.message) + '.</div>' : '') +
      (itens.length ? '<div class="snt-rol"><table class="snt-t" id="snt-r-tab"><thead><tr><th>Inscrição</th><th>Resultado</th></tr></thead><tbody>' + itens.slice(0, 300).map(i => '<tr><td>' + E(i.inscricao || '—') + '</td><td>' + E(this._textoItem(i)) + '</td></tr>').join('') + '</tbody></table></div>' +
        (itens.length > 300 ? '<div class="snt-peq">Os demais estão na aba "Envios".</div>' : '') : '') + '</div>';
    this._conf = null; try { this._sit = await this._req('GET', '/situacao'); } catch (_) {}
    this._msg(erro ? 'O ' + (acao === 'enviar' ? 'envio' : 'trabalho') + ' parou: ' + erro.message : (acao === 'enviar' ? 'Envio concluído.' : 'Consulta concluída.'), !!erro);
  },

  /* ── comparar com o Sinter (Planalto nº 216) ───────────────────────────── */
  async _comparar(loteId) {
    this._abas(''); const c = this._corpo(), E = x => this.esc(x); c.innerHTML = '<div class="cdt-nota">Consultando o Sinter…</div>';
    const v = x => (x == null ? '<i>—</i>' : x === true ? 'sim' : x === false ? 'não' : E(x));
    try {
      const r = await this._req('GET', '/lote/' + loteId + '/comparar');
      c.innerHTML = '<div class="snt-cx" id="snt-cmp"><b>Cadastro do município × Sinter (' + E(r.ambiente_nome) + ')</b>' +
        '<div>Inscrição <b>' + E(r.inscricao || '—') + '</b> · CIB no cadastro: <span class="snt-cib" id="snt-cmp-sga">' + E(r.cib_sga || 'não gravado') + '</span> · CIB no Sinter: <span class="snt-cib" id="snt-cmp-sinter">' + E(r.cib_sinter) + '</span>' + (r.situacao_sinter ? ' (' + E(r.situacao_sinter) + ')' : '') + '</div>' +
        '<div id="snt-cmp-cib" class="' + (r.mesmo_cib && r.mesma_inscricao ? 'snt-ok' : 'snt-er') + '">' + (!r.mesma_inscricao ? 'O Sinter devolveu outra inscrição (' + E(r.inscricao_sinter) + ').' : r.mesmo_cib ? (r.cib_sga ? 'O código é o mesmo nos dois.' : 'O lote ainda não tem o CIB gravado; o Sinter tem o código acima para esta inscrição.') : 'O código gravado no cadastro é diferente do que o Sinter tem.') + '</div>' +
        '<div id="snt-cmp-dif" class="' + (r.diferentes ? 'snt-er' : 'snt-ok') + '">' + (r.diferentes ? r.diferentes + ' campo(s) com valor diferente.' : 'Todos os campos enviados conferem.') + '</div>' +
        '<div class="snt-rol"><table class="snt-t" id="snt-cmp-tab"><thead><tr><th>Campo</th><th>No cadastro (SGA)</th><th>No Sinter</th><th></th></tr></thead><tbody>' +
        r.linhas.map(l => '<tr data-campo="' + l.campo + '" data-igual="' + l.igual + '"><td>' + E(l.rotulo) + '</td><td>' + v(l.sga) + '</td><td>' + v(l.sinter) + '</td><td class="' + (l.igual ? 'snt-ok' : 'snt-er') + '">' + (l.igual ? 'igual' : 'diferente') + '</td></tr>').join('') + '</tbody></table></div>' +
        (r.problemas.length ? '<div class="snt-av">Na conferência do SGA este lote tem problema: ' + r.problemas.map(p => E(p.texto)).join('; ') + '</div>' : '') +
        '<div class="snt-peq">Para a aferição no site da Receita Federal: <a id="snt-cmp-oficial" href="' + E(r.consulta_oficial) + '" target="_blank" rel="noopener noreferrer">Consultar imóveis no Sinter (visualizador oficial) ↗</a></div></div>';
    } catch (e) {
      c.innerHTML = '<div class="snt-cx" id="snt-cmp"><div class="snt-er" id="snt-cmp-erro">' + E(e.message.charAt(0).toUpperCase() + e.message.slice(1)) + '.</div>' +
        (e.dados && e.dados.consulta_oficial ? '<div class="snt-peq"><a id="snt-cmp-oficial" href="' + E(e.dados.consulta_oficial) + '" target="_blank" rel="noopener noreferrer">Consultar imóveis no Sinter (visualizador oficial) ↗</a></div>' : '') + '</div>';
    }
    c.insertAdjacentHTML('beforeend', '<div class="cdt-acoes"><button class="cdt-b" id="snt-cmp-voltar">Ver a situação do município</button></div>');
    c.querySelector('#snt-cmp-voltar').onclick = () => this._aba('situacao');
  },

  /* ── registrar CIB por planilha (administrador) ────────────────────────── */
  async _tela_planilha() {
    const c = this._corpo();
    c.innerHTML = '<div class="snt-cx"><div class="snt-peq">Cole uma linha por imóvel, com a inscrição imobiliária e o CIB separados por ponto e vírgula, vírgula ou tabulação (por exemplo, do relatório de processamento do Sinter). A inscrição é casada sem máscara; o dígito verificador de cada CIB é conferido.</div>' +
      '<textarea id="snt-p-txt" rows="9" style="width:100%;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px" spellcheck="false" placeholder="inscrição;CIB"></textarea>' +
      '<div class="snt-lin"><label>Ambiente<select id="snt-p-amb"><option value="producao">Produção</option><option value="teste">Testes Prefeituras</option></select></label>' +
      '<label style="flex:1;min-width:220px">De onde vieram os códigos<input type="text" id="snt-p-mot" maxlength="300" autocomplete="off"></label>' +
      '<label class="snt-ck"><input type="checkbox" id="snt-p-dv"> Aceitar código com dígito verificador que não confere (conferido no Sinter)</label>' +
      '<button class="cdt-b cdt-pri" id="snt-p-ok">Gravar os CIBs</button></div></div><div id="snt-p-res"></div>';
    c.querySelector('#snt-p-ok').onclick = async () => {
      const itens = c.querySelector('#snt-p-txt').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const p = l.split(/[;\t]|,(?=[^,]*$)/); return { inscricao: (p[0] || '').trim(), cib: (p[p.length - 1] || '').trim() }; })
        .filter((x, i) => !(i === 0 && /inscri/i.test(x.inscricao)));
      if (!itens.length) return this._msg('Cole ao menos uma linha com inscrição e CIB.', true);
      if (itens.length > 2000) return this._msg('Até 2.000 linhas por vez (foram coladas ' + this._n(itens.length) + ').', true);
      try {
        const corpo = { itens, ambiente: c.querySelector('#snt-p-amb').value, motivo: c.querySelector('#snt-p-mot').value }; if (c.querySelector('#snt-p-dv').checked) corpo.mesmo_assim = true;
        const r = await this._req('POST', '/cibs', corpo), E = x => this.esc(x), n = v => this._n(v);
        c.querySelector('#snt-p-res').innerHTML = '<div class="snt-num"><div id="snt-p-grav"><b>' + n(r.gravados) + '</b>gravados</div><div id="snt-p-alt"><b>' + n(r.alterados) + '</b>alterados</div><div id="snt-p-igual"><b>' + n(r.iguais) + '</b>já estavam iguais</div><div id="snt-p-rec"><b>' + n(r.recusados) + '</b>recusados</div></div>' +
          '<div class="snt-rol"><table class="snt-t" id="snt-p-tab"><thead><tr><th>Linha</th><th>Inscrição</th><th>CIB</th><th>Resultado</th></tr></thead><tbody>' +
          r.itens.map(i => '<tr data-res="' + i.resultado + '"><td>' + i.linha + '</td><td>' + E(i.inscricao) + '</td><td class="snt-cib">' + E(i.cib) + '</td><td class="' + (i.resultado === 'recusado' ? 'snt-er' : 'snt-ok') + '">' + E(this.RESULTADO[i.resultado]) + (i.mensagem ? ' — ' + E(i.mensagem) : '') + '</td></tr>').join('') + '</tbody></table></div>';
        this._msg('Planilha tratada: ' + n(r.gravados + r.alterados) + ' CIB(s) gravado(s).'); this._conf = null;
      } catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── envios (administrador) ────────────────────────────────────────────── */
  async _tela_envios() {
    const r = await this._req('GET', '/envios'), E = x => this.esc(x), c = this._corpo();
    c.innerHTML = '<div class="snt-peq">' + this._n(r.total) + ' envio(s) registrados' + (r.total > r.itens.length ? ' (os ' + r.itens.length + ' mais novos)' : '') + '.</div>' +
      '<div class="snt-rol"><table class="snt-t" id="snt-v-tab"><thead><tr><th>Quando</th><th>Tipo</th><th>Ambiente</th><th>Unidades</th><th>Efetivados</th><th>Já cadastrados</th><th>Rejeitados</th><th>Por</th><th></th></tr></thead><tbody>' +
      (r.itens.length ? r.itens.map(e => '<tr data-id="' + e.id + '" data-modo="' + e.modo + '"><td>' + E(this._data(e.criado_em)) + '</td><td>' + E(this.MODO[e.modo] || e.modo) + (e.arquivo_nome ? '<div class="snt-peq">' + E(e.arquivo_nome) + '</div>' : '') + '</td><td>' + E(e.ambiente_nome) + '</td><td>' + this._n(e.quantidade) + '</td><td>' +
        (e.modo === 'arquivo' ? '—' : this._n(e.efetivados)) + '</td><td>' + (e.modo === 'arquivo' ? '—' : this._n(e.ja_cadastrados)) + '</td><td>' + (e.modo === 'arquivo' ? '—' : this._n(e.rejeitados)) + '</td><td>' + E(e.por_email || '') + '</td><td>' +
        (e.modo === 'arquivo' ? '' : '<button class="cdt-b snt-v-ver">Ver os lotes</button>') + '</td></tr>').join('') : '<tr><td colspan="9"><i>Nenhum envio registrado.</i></td></tr>') + '</tbody></table></div><div id="snt-v-det"></div>';
    c.querySelectorAll('.snt-v-ver').forEach(b => { b.onclick = async () => {
      try {
        const e = await this._req('GET', '/envio/' + b.closest('tr').dataset.id);
        c.querySelector('#snt-v-det').innerHTML = '<div class="snt-cx"><b>' + E(this.MODO[e.modo]) + ' de ' + E(this._data(e.criado_em)) + '</b><div class="snt-rol"><table class="snt-t" id="snt-v-itens"><thead><tr><th>Inscrição</th><th>CIB</th><th>Resultado</th></tr></thead><tbody>' +
          e.itens.map(i => '<tr><td>' + E(i.inscricao || '—') + '</td><td class="snt-cib">' + E(i.cib || '—') + '</td><td>' + E(this._textoItem(i)) + '</td></tr>').join('') + '</tbody></table></div></div>';
      } catch (er) { this._msg(er.message, true); }
    }; });
  },
};

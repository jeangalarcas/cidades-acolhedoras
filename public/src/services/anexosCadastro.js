/* SGA — anexos do cadastro imobiliário e arquivos do município
 *
 * Arquivos (PDF, JPEG, PNG, WebP, DOCX, XLSX, até 10 MB) ligados a um lote ou a uma quadra, e arquivos gerais
 * do município organizados em pastas. Ficam num local privado do servidor: para abrir ou baixar, o sistema pede
 * um endereço que vale por 10 minutos. Ver e abrir, e anexar e excluir, seguem o perfil do usuário no município (F018); o administrador sempre pode
 * (a exclusão pede o motivo e fica registrada).
 * Enquanto os anexos não estiverem habilitados no servidor, nada disto aparece na tela.
 */
const AnexosCadastro = {
  MAX: 10 * 1024 * 1024,
  EXT: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'docx', 'xlsx'],
  ROTULO: { lotes: 'Lotes', quadras: 'Quadras', logradouros: 'Logradouros', projeto: 'Arquivos gerais' },

  _C() { return window.CadastroMapa; },
  _url(c) { const C = this._C(); return C._API + '/api/cadastro/' + C._ibge + c; },
  _cab() { return (window.Auth && Auth.headers) ? Auth.headers() : {}; },
  async _resp(r) {
    let j = null; try { j = await r.json(); } catch (_) {}
    if (r.ok) return j;
    const e = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : r.status === 403 ? ((j && j.erro) || 'Seu perfil neste município não permite esta ação com arquivos.') : (j && j.erro) || ('erro ' + r.status));
    e.status = r.status; throw e;
  },
  /** { habilitado, itens } — habilitado:false quando o servidor ainda não tem os anexos */
  async listar(camada, id) {
    const q = camada ? '?camada=' + encodeURIComponent(camada) + (id != null ? '&id=' + encodeURIComponent(id) : '') : '';
    try { return await this._resp(await fetch(this._url('/anexos' + q), { headers: this._cab() })); }
    catch (e) { if (e.status === 503) return { habilitado: false, itens: [] }; throw e; }
  },
  async link(aid, baixar) { return this._resp(await fetch(this._url('/anexo/' + aid + '/link' + (baixar ? '?baixar=1' : '')), { headers: this._cab() })); },
  async enviar(arquivo, campos, url) {
    const fd = new FormData(); Object.keys(campos).forEach(k => { if (campos[k] != null && campos[k] !== '') fd.append(k, campos[k]); });
    fd.append('arquivo', arquivo, arquivo.name);
    return this._resp(await fetch(url || this._url('/anexos'), { method: 'POST', headers: this._cab(), body: fd }));       // sem Content-Type: o navegador põe o do multipart
  },
  async excluir(aid, motivo) {
    return this._resp(await fetch(this._url('/anexo/' + aid), { method: 'DELETE', headers: Object.assign({ 'Content-Type': 'application/json' }, this._cab()), body: JSON.stringify({ motivo }) }));
  },

  tamanho(n) { n = +n || 0; const C = this._C(); return n < 1024 ? n + ' B' : n < 1048576 ? C.num(n / 1024, 0) + ' kB' : C.num(n / 1048576, 1) + ' MB'; },
  icone(tipo) { return /^image\//.test(tipo) ? '🖼' : /pdf/.test(tipo) ? '📄' : /sheet/.test(tipo) ? '📊' : '📝'; },
  /** confere o arquivo antes de enviar; devolve a mensagem do problema ou '' */
  conferir(f) {
    if (!f) return 'Escolha um arquivo.';
    if (!this.EXT.includes(String(f.name).toLowerCase().split('.').pop())) return 'Tipo não aceito: use PDF, JPEG, PNG, WebP, DOCX ou XLSX.';
    if (f.size > this.MAX) return 'O arquivo tem ' + this.tamanho(f.size) + '; o limite é 10 MB.';
    if (!f.size) return 'O arquivo está vazio.';
    return '';
  },

  _css() {
    if (document.getElementById('ax-css')) return;
    const st = document.createElement('style'); st.id = 'ax-css';
    st.textContent = '.ax-it{display:flex;gap:6px;align-items:flex-start;padding:5px 0;border-top:1px solid #e3e8e5}.ax-it:first-child{border-top:0}.ax-it .ax-n{flex:1;min-width:0;overflow-wrap:anywhere;color:#222}' +
      '.ax-it .ax-m{color:#666;font-size:10.5px}.ax-it .cdt-b{padding:3px 7px;white-space:nowrap}.ax-msg{font-size:11px;color:#555;min-height:14px;margin-top:4px;overflow-wrap:anywhere}' +
      '.ax-msg.erro{color:#b23b00}.ax-msg a{color:#0d47a1}.ax-form{display:flex;flex-direction:column;gap:5px;margin-top:6px;padding-top:6px;border-top:1px dashed #c9d3cd}' +
      '.ax-form input[type=text],.ax-form input[type=file]{background:#fff!important;color:#222!important;border:1px solid #bbb!important;border-radius:3px;padding:3px 5px;font-size:12px;max-width:100%;box-sizing:border-box}' +
      '.ax-exc{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin:3px 0 5px;padding:5px;background:#fff4e0;border:1px solid #f0c36d;border-radius:4px}.ax-exc input{flex:1;min-width:140px}' +
      '#ax-folha details{margin:4px 0 4px 6px}#ax-folha summary{cursor:pointer;padding:3px 0;color:#222}#ax-folha details>details{margin-left:16px}#ax-folha .ax-grupo>summary{font-weight:700;font-size:13px}' +
      '#ax-folha .ax-lista{margin-left:18px}';
    document.head.appendChild(st);
  },
  _linha(a, adm) {
    const C = this._C(), E = x => C.esc(x), quando = a.enviado_em ? new Date(a.enviado_em).toLocaleDateString('pt-BR') : '';
    return '<div class="ax-it" data-aid="' + E(a.id) + '"><span>' + this.icone(a.tipo) + '</span><span class="ax-n">' + E(a.nome) +
      '<br><span class="ax-m">' + this.tamanho(a.tamanho) + (quando ? ' · ' + quando : '') + (adm && a.enviado_por_email ? ' · ' + E(a.enviado_por_email) : '') + (a.descricao ? ' · ' + E(a.descricao) : '') + '</span></span>' +
      '<button class="cdt-b" data-ax="abrir" title="Abre o arquivo em outra aba (endereço válido por 10 minutos)">Abrir</button>' +
      '<button class="cdt-b" data-ax="baixar" title="Baixa o arquivo com o nome original">⬇</button>' +
      (adm ? '<button class="cdt-b" data-ax="excluir" title="Exclui o anexo (pede o motivo)">🗑</button>' : '') + '</div>';
  },
  _form(alvo) {
    return '<div class="ax-form">' + (alvo.camada === 'projeto' ? '<label>Pasta (opcional; use / para subpasta) <input type="text" class="ax-pasta" maxlength="120" placeholder="ex.: Leis/Plano Diretor" list="ax-pastas"></label>' : '') +
      '<input type="file" class="ax-arq" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,application/pdf,image/jpeg,image/png,image/webp">' +
      '<input type="text" class="ax-desc" maxlength="300" placeholder="Descrição (opcional), ex.: matrícula atualizada">' +
      '<div><button class="cdt-b cdt-pri" data-ax="enviar">📎 Anexar</button> <span class="ax-m" style="color:#666;font-size:10.5px">PDF, JPEG, PNG, WebP, DOCX ou XLSX, até 10 MB</span></div></div>';
  },
  /** liga os botões de um bloco (lista + formulário); depois de anexar ou excluir chama aoMudar(). alvo.api: outra origem dos anexos, com link, enviar e excluir (as feições das camadas do município) */
  _ligar(el, alvo, aoMudar) {
    const api = alvo.api || this;
    const msg = (t, erro, html) => { const m = el.querySelector('.ax-msg'); if (!m) return; m.classList.toggle('erro', !!erro); if (html) m.innerHTML = t; else m.textContent = t || ''; };
    el.onclick = async ev => {
      const b = ev.target.closest('[data-ax]'); if (!b || !el.contains(b)) return;
      const it = b.closest('.ax-it'), aid = it && it.dataset.aid, op = b.dataset.ax, C = this._C();
      try {
        if (op === 'abrir' || op === 'baixar') {
          msg('Gerando o endereço do arquivo…');
          const j = await api.link(aid, op === 'baixar');
          const a = document.createElement('a'); a.href = j.url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
          msg('Se o arquivo não abriu, <a href="' + C.esc(j.url) + '" target="_blank" rel="noopener">clique aqui</a>. O endereço vale por ' + Math.round(j.expira_em_s / 60) + ' minutos.', false, true);
        } else if (op === 'excluir') {
          el.querySelectorAll('.ax-exc').forEach(x => x.remove());
          it.insertAdjacentHTML('afterend', '<div class="ax-exc" data-aid="' + C.esc(aid) + '"><input type="text" class="ax-motivo" maxlength="300" placeholder="Motivo da exclusão (obrigatório)">' +
            '<button class="cdt-b cdt-pri" data-ax="excluir-ok">Excluir</button><button class="cdt-b" data-ax="excluir-nao">Cancelar</button></div>');
          el.querySelector('.ax-motivo').focus();
        } else if (op === 'excluir-nao') { b.closest('.ax-exc').remove(); msg('');
        } else if (op === 'excluir-ok') {
          const cx = b.closest('.ax-exc'), motivo = cx.querySelector('.ax-motivo').value.trim();
          if (motivo.length < 5) return msg('Informe o motivo da exclusão (pelo menos 5 caracteres).', true);
          b.disabled = true; await api.excluir(cx.dataset.aid, motivo);
          await aoMudar('Anexo excluído.');
        } else if (op === 'enviar') {
          const arq = el.querySelector('.ax-arq').files[0], prob = this.conferir(arq);
          if (prob) return msg(prob, true);
          const pasta = el.querySelector('.ax-pasta');
          b.disabled = true; msg('Enviando ' + arq.name + ' (' + this.tamanho(arq.size) + ')…');
          try { await api.enviar(arq, { camada: alvo.camada, id: alvo.id, pasta: pasta ? pasta.value.trim() : null, descricao: el.querySelector('.ax-desc').value.trim() }); }
          finally { b.disabled = false; }
          await aoMudar('Arquivo anexado.');
        }
      } catch (e) { b.disabled = false; msg(e.message, true); }
    };
  },

  /** Bloco "Anexos" de uma feição, dentro do elemento dado (ficha do lote, ou janela da quadra). Sem anexos habilitados, o elemento fica vazio. */
  async naFeicao(el, camada, id, aviso) {
    if (!el) return;
    this._css();
    let r, adm;
    try { [r, adm] = await Promise.all([this.listar(camada, id), this._C()._pode('arquivos_gravar')]); }
    catch (e) { el.innerHTML = '<div class="cdt-nota">Anexos: ' + this._C().esc(e.message) + '</div>'; return; }
    if (!el.isConnected) return;
    if (!r.habilitado) { el.innerHTML = ''; return; }
    this._bloco(el, { camada, id }, r.itens, adm, aviso, txt => this.naFeicao(el, camada, id, txt));
  },
  /** desenha o bloco (a lista e, para quem pode anexar, o formulário) no elemento e liga os botões */
  _bloco(el, alvo, itens, adm, aviso, aoMudar) {
    el.innerHTML = '<details class="ax-bloco"' + (itens.length || aviso ? ' open' : '') + '><summary><b>📎 Anexos (' + itens.length + ')</b></summary>' +
      (itens.length ? itens.map(a => this._linha(a, adm)).join('') : '<div class="cdt-nota">Nenhum arquivo anexado' + (adm ? '.' : '. Seu perfil não inclui anexar arquivos.') + '</div>') +
      (adm ? this._form(alvo) : '') + '<div class="ax-msg">' + this._C().esc(aviso || '') + '</div></details>';
    this._ligar(el, alvo, aoMudar);
  },
  /** janela só com os anexos de uma feição que não tem ficha própria (quadra) */
  abrirFeicao(camada, id, titulo) {
    const C = this._C(); this._css();
    let d = document.getElementById('ax-feicao'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'ax-feicao'; d.className = 'cdt-res'; d.style.zIndex = 1200;
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(d);
    if (window.L) { L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); }
    d.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h4>' + C.esc(titulo) + '</h4><div class="ax-corpo"><div class="cdt-nota">Carregando…</div></div>';
    d.querySelector('.cdt-x').onclick = () => d.remove();
    this.naFeicao(d.querySelector('.ax-corpo'), camada, id).then(() => { const c = d.querySelector('.ax-corpo'); if (c && !c.innerHTML) c.innerHTML = '<div class="cdt-nota">Os anexos ainda não estão habilitados neste ambiente.</div>'; const b = c && c.querySelector('details'); if (b) b.open = true; });
  },

  /* ── árvore de arquivos do município ───────────────────────────────────── */
  async abrirArquivos(aviso) {
    const C = this._C(), E = x => C.esc(x); this._css();
    if (!C._ibge) await C.verificar();
    let d = document.getElementById('ax-modal');
    if (!d) { d = document.createElement('div'); d.id = 'ax-modal'; d.className = 'cdt-modal'; document.body.appendChild(d); }
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Arquivos do município</b><span style="flex:1"></span><button class="cdt-b" id="ax-fechar">Fechar</button></div>' +
      '<div class="cdt-folha" id="ax-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#ax-fechar').onclick = () => d.remove();
    const folha = d.querySelector('#ax-folha');
    let r, adm;
    try { [r, adm] = await Promise.all([this.listar(), C._pode('arquivos_gravar')]); }
    catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    if (!r.habilitado) { folha.innerHTML = '<div class="cdt-aviso">Os anexos ainda não estão habilitados neste ambiente.</div>'; return; }
    const por = c => r.itens.filter(a => a.camada === c), gerais = por('projeto');
    const pastas = [...new Set(gerais.map(a => a.pasta || ''))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const lista = arr => '<div class="ax-lista">' + arr.map(a => this._linha(a, adm)).join('') + '</div>';
    const grupoFeicoes = (c, nomeUm) => { const arr = por(c); if (!arr.length) return '';
      if (c === 'logradouros') { const nomes = [...new Set(arr.map(a => a.rotulo || ''))].sort((a, b) => a.localeCompare(b, 'pt-BR'));          // a via inteira, pelo nome
        return '<details class="ax-grupo"><summary>' + E(this.ROTULO[c]) + ' (' + arr.length + (arr.length === 1 ? ' arquivo' : ' arquivos') + ')</summary>' + nomes.map(n => '<details><summary>' + E(n || 'Sem denominação, ou que não está mais no cadastro') + '</summary>' + lista(arr.filter(a => (a.rotulo || '') === n)) + '</details>').join('') + '</details>'; }
      const ids = [...new Set(arr.map(a => String(a.feicao_id)))];
      return '<details class="ax-grupo"><summary>' + E(this.ROTULO[c]) + ' (' + arr.length + (arr.length === 1 ? ' arquivo' : ' arquivos') + ')</summary>' + ids.map(id => { const meus = arr.filter(a => String(a.feicao_id) === id), rot = meus[0].rotulo;
        return '<details><summary>' + E(nomeUm) + ' ' + E(rot || 's/ código') + ' <span class="ax-m" style="color:#666;font-size:10.5px">· id ' + E(id) + (rot == null ? ' · não está mais no cadastro' : '') + '</span>' +
          (c === 'lotes' && rot != null ? ' <button class="cdt-b" data-ficha="' + E(id) + '">Abrir a ficha</button>' : '') + '</summary>' + lista(meus) + '</details>'; }).join('') + '</details>'; };
    folha.innerHTML = '<style>' + C._cssDoc() + '</style>' +
      '<h2 style="margin:0 0 2px;font-size:16px">Arquivos do município</h2><div class="cdt-nota" style="margin-top:0">' + r.itens.length + (r.itens.length === 1 ? ' arquivo' : ' arquivos') +
        ' · guardados em local privado; cada abertura usa um endereço que vale por 10 minutos' + (r.itens.length >= 2000 ? ' · mostrando os primeiros 2.000' : '') + '</div>' +
      '<details class="ax-grupo" open id="ax-gerais"><summary>📁 Arquivos gerais (' + gerais.length + ')</summary>' +
        (gerais.length ? pastas.map(p => p ? '<details open><summary>📁 ' + E(p) + ' (' + gerais.filter(a => (a.pasta || '') === p).length + ')</summary>' + lista(gerais.filter(a => (a.pasta || '') === p)) + '</details>'
                                           : lista(gerais.filter(a => !a.pasta))).join('')
                       : '<div class="cdt-nota" style="margin-left:18px">Nenhum arquivo geral' + (adm ? '.' : '. Seu perfil não inclui anexar arquivos.') + '</div>') +
        (adm ? '<div class="ax-lista">' + this._form({ camada: 'projeto' }) + '<datalist id="ax-pastas">' + pastas.filter(Boolean).map(p => '<option value="' + E(p) + '">').join('') + '</datalist></div>' : '') + '</details>' +
      grupoFeicoes('lotes', 'Lote') + grupoFeicoes('quadras', 'Quadra') + grupoFeicoes('logradouros') +
      '<div class="ax-msg">' + E(aviso || '') + '</div>' +
      '<div class="cdt-nota">Para anexar a um lote, abra a ficha do lote; a um logradouro, clique nele com a camada “Eixos de logradouro” ligada; a uma quadra, busque a quadra na barra Cadastro e use “📎 Anexos”. ' +
        'Para baixar uma camada em GeoJSON, use “Camadas e estilos” → Exportar.</div>';
    folha.querySelectorAll('[data-ficha]').forEach(b => { b.onclick = ev => { ev.preventDefault(); d.remove(); C.toggle('lotes', true); C.abrirLote(+b.dataset.ficha); }; });
    this._ligar(folha, { camada: 'projeto' }, txt => this.abrirArquivos(txt));
  },
};
window.AnexosCadastro = AnexosCadastro;

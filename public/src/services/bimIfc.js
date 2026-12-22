/**
 * SGA — Projetos BIM (IFC): visualizador, árvore de elementos e análise de inconformidades (F061: Planalto nº 233 a 235)
 * servidor: server/routes/bimIfc.js · verificação: verificadorIfc.js
 *
 * • Janela "🏗 Projetos BIM" (barra Cadastro): projetos IFC do município (IFC2X3, IFC4 e IFC4X3_ADD2, até 50 MB) e as regras de
 *   verificação do município no formato IDS 1.0 da buildingSMART. Quem grava (administrador ou permissão bim_gravar) envia,
 *   corrige (grava sozinho), ativa ou desativa e exclui com motivo; todo usuário com pesquisa abre os projetos e pode abrir um IFC do
 *   próprio computador (só nesta tela; nada é enviado).
 * • Visualizador (nº 233): modelo 3D (three.js 0.188.0, licença MIT) lido no navegador pelo web-ifc 0.0.81 (That Open Company,
 *   licença MPL-2.0), carregados do unpkg só quando um projeto é aberto; árvore da estrutura espacial do arquivo (projeto → terreno
 *   → edificação → pavimentos → elementos, mais os elementos fora da estrutura), com caixa para ocultar e mostrar cada ramo e cada
 *   elemento; clique no modelo ou na árvore mostra os atributos, o tipo, o material, as classificações e os conjuntos de propriedades
 *   e quantidades do elemento; enquadrar, mostrar tudo, isolar, ocultar e transparência.
 * • Inconformidades (nº 234), feitas sozinhas ao abrir: regras oficiais do IFC — do esquema ISO 16739 e do serviço de validação da
 *   buildingSMART, cada uma com a fonte e a gravidade de lá (verificadorIfc.js) — e, para cada regra IDS ativa do
 *   município (e um IDS do computador, se o usuário quiser), cada requisito que um elemento não atende. Por escrito: lista com
 *   gravidade, regra, elemento, detalhe e fonte, filtros e resumo por especificação; no modelo: "Destacar no modelo" pinta os
 *   elementos com erro (vermelho) e com aviso (laranja) e deixa os demais translúcidos; clicar na linha seleciona (ciano) e
 *   enquadra o elemento.
 * • Exportação da lista (nº 235): CSV, XLSX, XML e PDF (pela impressão, com a imagem da vista 3D).
 */
window.BimIfc = {
  W_URL: 'https://unpkg.com/web-ifc@0.0.81/',
  _cfg: null, _modelos: [], _regras: [], _libs: null, _T: null, _Orbit: null, _W: null, _api: null, _v: null,
  _C() { return window.CadastroMapa; },
  esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, d) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d == null ? 2 : d }); },
  _tam(b) { return b >= 1048576 ? this.num(b / 1048576, 1) + ' MB' : this.num(Math.max(1, Math.round(b / 1024)), 0) + ' KB'; },
  _base() { const C = this._C(); return C._API + '/api/bim/' + C._ibge; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  /** envio de arquivo com o andamento (XMLHttpRequest, porque o fetch não informa o envio) */
  _enviar(caminho, form, aoAndar) {
    const C = this._C(), cab = C._cab();
    return new Promise((ok, falhou) => {
      const x = new XMLHttpRequest(); x.open('POST', this._base() + caminho);
      for (const k of Object.keys(cab)) x.setRequestHeader(k, cab[k]);
      x.upload.onprogress = e => { if (e.lengthComputable && aoAndar) aoAndar(e.loaded / e.total); };
      x.onerror = () => falhou(Object.assign(new Error('sem conexão com o servidor'), { status: 0 }));
      x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (_) {}
        if (x.status >= 200 && x.status < 300) ok(j); else falhou(Object.assign(new Error(x.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + x.status)), { status: x.status })); };
      x.send(form);
    });
  },
  async config(forcar) { if (!this._cfg || forcar) this._cfg = await this._req('GET', '/config'); return this._cfg; },
  async listar() { const [m, r] = await Promise.all([this._req('GET', '/modelos'), this._req('GET', '/regras')]); this._modelos = m.itens; this._regras = r.itens; },
  _css() {
    if (document.getElementById('bim-css')) return;
    const s = document.createElement('style'); s.id = 'bim-css';
    s.textContent = [
      '#bim-janela .bim-card{border:1px solid #d5dbd8;border-radius:6px;padding:7px 9px;margin:7px 0}', '#bim-janela .lin,#bim-vis .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:5px 0}',
      '#bim-janela table{border-collapse:collapse;width:100%;font-size:12.5px}', '#bim-janela th,#bim-janela td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:middle}',
      '.bim-err{color:#b23b00}', '.bim-ok{color:#1f6f43}',
      '#bim-vis{position:fixed;inset:0;z-index:5100;background:#fff;color:#1d2a24;display:flex;flex-direction:column;font-size:13px}',
      '#bim-vis .bim-topo{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid #d5dbd8;background:#f6f8f7}',
      '#bim-vis .bim-corpo{flex:1;display:flex;min-height:0}', '#bim-vis .bim-lado{width:380px;max-width:45%;border-right:1px solid #d5dbd8;display:flex;flex-direction:column;min-height:0}',
      '#bim-vis .bim-abas{display:flex;border-bottom:1px solid #d5dbd8}', '#bim-vis .bim-abas button{flex:1;border:0;background:#eef2f0;padding:7px 4px;cursor:pointer;font:inherit}',
      '#bim-vis .bim-abas button.on{background:#fff;font-weight:600;border-bottom:2px solid #1f6f43}', '#bim-vis .bim-aba{flex:1;overflow:auto;padding:6px 8px}',
      '#bim-vis .bim-vista{flex:1;position:relative;min-width:0;background:#f2f4f3}', '#bim-vis .bim-vista canvas{display:block;width:100%;height:100%;touch-action:none}',
      '#bim-vis .bim-carga{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;border:1px solid #d5dbd8;border-radius:6px;padding:10px 14px;box-shadow:0 2px 10px rgba(0,0,0,.12)}',
      '#bim-vis ul.bim-arv{list-style:none;margin:0;padding-left:14px}', '#bim-vis ul.bim-arv.raiz{padding-left:0}', '#bim-vis .bim-no{display:flex;align-items:center;gap:3px;white-space:nowrap;line-height:1.7}',
      '#bim-vis .bim-no .tg{width:14px;cursor:pointer;color:#5a6b63;text-align:center}', '#bim-vis .bim-no .rot{cursor:pointer;overflow:hidden;text-overflow:ellipsis}',
      '#bim-vis .bim-no .rot.sel{background:#d8ebff;border-radius:3px}', '#bim-vis .bim-no .cl{color:#5a6b63;font-size:11.5px}',
      '#bim-vis .bim-ponto{display:inline-block;min-width:16px;padding:0 4px;border-radius:8px;color:#fff;font-size:10.5px;text-align:center;line-height:15px}',
      '#bim-vis .g-erro{background:#c0392b}', '#bim-vis .g-aviso{background:#d9822b}', '#bim-vis .g-observacao{background:#2f6fb0}',
      '#bim-vis table.bim-t{border-collapse:collapse;width:100%;font-size:12px}', '#bim-vis table.bim-t th,#bim-vis table.bim-t td{border-bottom:1px solid #e3e7e5;padding:3px 4px;text-align:left;vertical-align:top}',
      '#bim-vis table.bim-t tr[data-i]{cursor:pointer}', '#bim-vis table.bim-t tr[data-i]:hover{background:#eef6f1}', '#bim-vis h4{margin:9px 0 3px;font-size:12.5px}',
      '#bim-vis .bim-sel-vazio{color:#5a6b63;padding:8px 0}',
      '@media (max-width:768px){#bim-vis .bim-corpo{flex-direction:column-reverse}#bim-vis .bim-lado{width:auto;max-width:none;height:46vh;border-right:0;border-top:1px solid #d5dbd8}#bim-vis .bim-vista{min-height:40vh}}',
    ].join('');
    document.head.appendChild(s);
  },

  /* ── bibliotecas ──────────────────────────────────────────────────────── */
  _carregarLibs() {
    if (this._libs) return this._libs;
    this._libs = (async () => {
      const [THREE, { OrbitControls }, W] = await Promise.all([import('three'), import('three/addons/controls/OrbitControls.js'), import('web-ifc')]);
      const api = new W.IfcAPI();
      await api.Init(p => this.W_URL + p, true);      // uma linha só de execução: o site não usa SharedArrayBuffer
      this._T = THREE; this._Orbit = OrbitControls; this._W = W; this._api = api;
    })().catch(e => { this._libs = null; throw Object.assign(new Error('não foi possível carregar o leitor de IFC (sem internet?)'), { causa: e }); });
    return this._libs;
  },

  /* ── janela dos projetos e das regras ────────────────────────────────── */
  async abrirJanela() {
    this._css();
    let d = document.getElementById('bim-janela'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'bim-janela'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>🏗 Projetos BIM (IFC)</b><span style="flex:1"></span><button class="cdt-b" id="bim-fechar">Fechar</button></div>' +
      '<div class="cdt-folha" id="bim-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#bim-fechar').onclick = () => d.remove();
    const C = this._C();
    if (!C || !C._ibge) { d.querySelector('#bim-folha').innerHTML = '<div class="cdt-aviso">Abra um município com cadastro.</div>'; return; }
    try { await this.config(true); await this.listar(); }
    catch (e) { d.querySelector('#bim-folha').innerHTML = '<div class="cdt-aviso">' + this.esc(e.status === 503 ? 'Os projetos BIM ainda não foram habilitados neste ambiente.' : e.message) + '</div>'; return; }
    this._pintarJanela();
  },
  _pintarJanela() {
    const folha = document.querySelector('#bim-janela #bim-folha'); if (!folha) return;
    const E = x => this.esc(x), g = this._cfg.gravar, mb = Math.round(this._cfg.tamanho_max / 1048576);
    const quando = t => (t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
    folha.innerHTML = '<style>' + this._C()._cssDoc() + '</style><div class="doc">' +
      '<div class="cdt-nota">Projetos IFC (IFC2X3, IFC4 ou IFC4X3_ADD2, até ' + mb + ' MB) abertos no navegador, com a árvore de elementos e a análise de inconformidades: regras do IFC (do esquema e do serviço de validação da buildingSMART) e as regras do município no formato IDS 1.0 da buildingSMART.</div>' +
      '<div class="bim-card"><b>Projetos do município</b>' +
      (this._modelos.length ? '<table><thead><tr><th>Projeto</th><th>Arquivo</th><th></th></tr></thead><tbody>' + this._modelos.map(m => '<tr data-mod="' + m.id + '"><td>' +
        (g ? '<input type="text" data-k="nome" maxlength="120" value="' + E(m.nome) + '" style="width:200px"> <span data-est class="cdt-cinza"></span><br><input type="text" data-k="descricao" maxlength="1000" placeholder="descrição" value="' + E(m.descricao || '') + '" style="width:260px;margin-top:3px">'
          : '<b>' + E(m.nome) + '</b>' + (m.descricao ? '<br><span class="cdt-cinza">' + E(m.descricao) + '</span>' : '')) + '</td>' +
        '<td>' + E(m.esquema) + ' · ' + this._tam(m.tamanho) + (m.info.sistema_origem ? '<br><span class="cdt-cinza">' + E(m.info.sistema_origem) + '</span>' : '') + '<br><span class="cdt-cinza">enviado em ' + quando(m.enviado_em) + (m.enviado_por_email ? ' por ' + E(m.enviado_por_email) : '') + '</span></td>' +
        '<td style="white-space:nowrap"><button class="cdt-b cdt-pri" data-abrir="' + m.id + '">Abrir</button><button class="cdt-b" data-baixar="' + m.id + '">Baixar</button>' + (g ? '<button class="cdt-b" data-mexc="' + m.id + '">Excluir</button>' : '') + '</td></tr>' +
        '<tr data-mexf="' + m.id + '" hidden><td colspan="3"></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum projeto enviado.</div>') +
      '<div class="lin"><label class="cdt-b" style="cursor:pointer">📂 Abrir um IFC do computador<input type="file" id="bim-local" accept=".ifc" hidden></label><span class="cdt-cinza">só nesta tela; o arquivo não é enviado</span></div>' +
      (g ? '<details id="bim-novo"><summary><b>Enviar projeto</b></summary><div class="lin"><input type="file" id="bim-arq" accept=".ifc"></div>' +
        '<div class="lin"><label>Nome <input type="text" id="bim-nome" maxlength="120" style="width:240px" placeholder="o do arquivo, se vazio"></label><label>Descrição <input type="text" id="bim-desc" maxlength="1000" style="width:260px"></label></div>' +
        '<div class="lin"><button class="cdt-b cdt-pri" id="bim-env">Enviar</button><span id="bim-emsg"></span></div></details>' : '') + '</div>' +
      '<div class="bim-card"><b>Regras de verificação do município (IDS)</b><div class="cdt-nota">As regras ativas entram sozinhas na análise de inconformidades de todo projeto aberto. Formato IDS 1.0 da buildingSMART (XML, até ' + Math.round(this._cfg.tamanho_max_ids / 1048576) + ' MB).</div>' +
      (this._regras.length ? '<table><thead><tr><th>Regra</th><th>IDS</th><th></th></tr></thead><tbody>' + this._regras.map(r => '<tr data-reg="' + r.id + '"><td>' +
        (g ? '<input type="text" data-k="nome" maxlength="120" value="' + E(r.nome) + '" style="width:200px"> <label><input type="checkbox" data-k="ativa"' + (r.ativa ? ' checked' : '') + '> ativa</label> <span data-est class="cdt-cinza"></span><br><input type="text" data-k="descricao" maxlength="1000" placeholder="descrição" value="' + E(r.descricao || '') + '" style="width:260px;margin-top:3px">'
          : '<b>' + E(r.nome) + '</b>' + (r.descricao ? '<br><span class="cdt-cinza">' + E(r.descricao) + '</span>' : '')) + '</td>' +
        '<td>' + (r.info.titulo ? E(r.info.titulo) + '<br>' : '') + '<span class="cdt-cinza">' + this.num(r.info.especificacoes || 0, 0) + ' especificação(ões)' + (r.info.versao ? ' · versão ' + E(r.info.versao) : '') + '</span></td>' +
        '<td style="white-space:nowrap"><button class="cdt-b" data-rbaixar="' + r.id + '">Baixar</button>' + (g ? '<button class="cdt-b" data-rexc="' + r.id + '">Excluir</button>' : '') + '</td></tr>' +
        '<tr data-rexf="' + r.id + '" hidden><td colspan="3"></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhuma regra' + (g ? '.' : ' ativa.') + ' Sem regras IDS, a análise confere só as regras do IFC.</div>') +
      (g ? '<details id="bim-novaregra"><summary><b>Enviar regra IDS</b></summary><div class="lin"><input type="file" id="bim-rarq" accept=".ids,.xml"></div>' +
        '<div class="lin"><label>Nome <input type="text" id="bim-rnome" maxlength="120" style="width:240px" placeholder="o título do IDS, se vazio"></label></div>' +
        '<div class="lin"><button class="cdt-b cdt-pri" id="bim-renv">Enviar</button><span id="bim-rmsg"></span></div></details>' : '') + '</div></div>';
    folha.querySelectorAll('[data-abrir]').forEach(b => { b.onclick = () => this.abrirModelo(+b.dataset.abrir); });
    folha.querySelectorAll('[data-baixar]').forEach(b => { b.onclick = async () => {
      try { const l = await this._req('GET', '/modelo/' + b.dataset.baixar + '/link?baixar=1'); const a = document.createElement('a'); a.href = l.url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      catch (e) { window.alert('Não foi possível baixar: ' + e.message); } }; });
    folha.querySelectorAll('[data-rbaixar]').forEach(b => { b.onclick = async () => {
      try { const r = (await this._req('GET', '/regra/' + b.dataset.rbaixar)).regra; this._baixarTexto(r.conteudo, (r.nome || 'regras').replace(/[\\/:*?"<>|]+/g, '_') + '.ids', 'application/xml'); }
      catch (e) { window.alert('Não foi possível baixar: ' + e.message); } }; });
    folha.querySelector('#bim-local').onchange = ev => { const f = ev.target.files[0]; if (f) this.abrirArquivoLocal(f); };
    if (!g) return;
    folha.querySelectorAll('tr[data-mod]').forEach(tr => {
      const id = +tr.dataset.mod;
      SalvamentoAutomatico.formulario({ raiz: tr, estado: tr.querySelector('[data-est]'), eventos: ['change'],
        ler: () => ({ dados: { nome: tr.querySelector('[data-k="nome"]').value, descricao: tr.querySelector('[data-k="descricao"]').value } }),
        salvar: dd => this._req('PUT', '/modelo/' + id, dd), aoSalvo: r => { const m = this._modelos.find(x => x.id === id); if (m && r && r.modelo) Object.assign(m, r.modelo); } });
    });
    folha.querySelectorAll('tr[data-reg]').forEach(tr => {
      const id = +tr.dataset.reg;
      SalvamentoAutomatico.formulario({ raiz: tr, estado: tr.querySelector('[data-est]'), eventos: ['change'],
        ler: () => ({ dados: { nome: tr.querySelector('[data-k="nome"]').value, descricao: tr.querySelector('[data-k="descricao"]').value, ativa: tr.querySelector('[data-k="ativa"]').checked } }),
        salvar: dd => this._req('PUT', '/regra/' + id, dd), aoSalvo: r => { const x = this._regras.find(y => y.id === id); if (x && r && r.regra) Object.assign(x, r.regra); } });
    });
    const excluir = (sel, form, rota, nome) => folha.querySelectorAll('[' + sel + ']').forEach(b => { b.onclick = () => {
      const id = +b.getAttribute(sel), lin = folha.querySelector('[' + form + '="' + id + '"]'), td = lin.firstElementChild;
      lin.hidden = false;
      td.innerHTML = '<div class="lin">Excluir ' + nome + '? Motivo: <input type="text" data-xmot maxlength="500" style="width:280px"> <button class="cdt-b" data-xok>Excluir</button> <button class="cdt-b" data-xnao>Cancelar</button> <span data-xmsg></span></div>';
      td.querySelector('[data-xnao]').onclick = () => { lin.hidden = true; };
      td.querySelector('[data-xok]').onclick = async () => {
        try { await this._req('DELETE', rota + id, { motivo: td.querySelector('[data-xmot]').value }); await this.listar(); this._pintarJanela(); }
        catch (e) { const s = td.querySelector('[data-xmsg]'); s.className = 'bim-err'; s.textContent = e.message; }
      };
    }; });
    excluir('data-mexc', 'data-mexf', '/modelo/', 'o projeto (o arquivo é apagado)');
    excluir('data-rexc', 'data-rexf', '/regra/', 'a regra');
    folha.querySelector('#bim-env').onclick = async () => {
      const f = folha.querySelector('#bim-arq').files[0], msg = folha.querySelector('#bim-emsg');
      if (!f) { msg.className = 'bim-err'; msg.textContent = 'Escolha o arquivo .ifc.'; return; }
      if (f.size > this._cfg.tamanho_max) { msg.className = 'bim-err'; msg.textContent = 'O arquivo passa de ' + mb + ' MB.'; return; }
      const fd = new FormData(); fd.append('nome', folha.querySelector('#bim-nome').value); fd.append('descricao', folha.querySelector('#bim-desc').value); fd.append('arquivo', f, f.name);
      msg.className = ''; msg.textContent = 'Enviando…';
      try { await this._enviar('/modelos', fd, p => { msg.textContent = 'Enviando… ' + Math.round(p * 100) + '%'; }); await this.listar(); this._pintarJanela(); }
      catch (e) { msg.className = 'bim-err'; msg.textContent = e.message; }
    };
    folha.querySelector('#bim-renv').onclick = async () => {
      const f = folha.querySelector('#bim-rarq').files[0], msg = folha.querySelector('#bim-rmsg');
      if (!f) { msg.className = 'bim-err'; msg.textContent = 'Escolha o arquivo .ids.'; return; }
      const fd = new FormData(); fd.append('nome', folha.querySelector('#bim-rnome').value); fd.append('arquivo', f, f.name);
      msg.className = ''; msg.textContent = 'Enviando…';
      try { await this._enviar('/regras', fd); await this.listar(); this._pintarJanela(); }
      catch (e) { msg.className = 'bim-err'; msg.textContent = e.message; }
    };
  },
  _baixarTexto(texto, nome, tipo) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([texto], { type: tipo + ';charset=utf-8' })); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },

  /* ── abrir um projeto ─────────────────────────────────────────────────── */
  async abrirModelo(id) {
    const m = this._modelos.find(x => x.id === id) || { id, nome: 'projeto' };
    const v = this._montarVisualizador(m.nome, m.esquema + ' · ' + this._tam(m.tamanho || 0), { modelo: id });
    try {
      v.carga('Buscando o arquivo…');
      const l = await this._req('GET', '/modelo/' + id + '/link');
      const r = await fetch(l.url);
      if (!r.ok) throw new Error('o arquivo não pôde ser baixado (' + r.status + ')');
      const tot = Number(r.headers.get('Content-Length')) || l.tamanho || 0;
      let buf;
      if (r.body && r.body.getReader && tot) {
        const rd = r.body.getReader(), partes = []; let lido = 0;
        for (;;) { const { done, value } = await rd.read(); if (done) break; partes.push(value); lido += value.length; v.carga('Baixando o arquivo… ' + Math.min(100, Math.round(lido / tot * 100)) + '%'); }
        buf = new Uint8Array(lido); let o = 0; for (const p of partes) { buf.set(p, o); o += p.length; }
      } else buf = new Uint8Array(await r.arrayBuffer());
      await this._carregar(v, buf);
    } catch (e) { v.erro(e.message); }
  },
  async abrirArquivoLocal(f) {
    const v = this._montarVisualizador(f.name.replace(/\.ifc$/i, ''), 'arquivo do computador · ' + this._tam(f.size), { local: true });
    try { v.carga('Lendo o arquivo…'); await this._carregar(v, new Uint8Array(await f.arrayBuffer())); }
    catch (e) { v.erro(e.message); }
  },

  _montarVisualizador(nome, sub, origem) {
    this._css(); this.fechar();
    const d = document.createElement('div'); d.id = 'bim-vis'; document.body.appendChild(d);
    d.innerHTML = '<div class="bim-topo"><b>🏗 ' + this.esc(nome) + '</b><span class="cdt-cinza" id="bim-sub">' + this.esc(sub) + '</span><span style="flex:1"></span>' +
      '<button class="cdt-b" data-acao="enquadrar" title="Enquadrar o que está visível">⤢ Enquadrar</button><button class="cdt-b" data-acao="tudo" title="Mostrar todos os elementos">👁 Mostrar tudo</button>' +
      '<button class="cdt-b" data-acao="isolar" title="Mostrar só o que está selecionado (o elemento, ou o ramo inteiro da árvore)">◎ Isolar</button><button class="cdt-b" data-acao="ocultar" title="Ocultar o que está selecionado (o elemento, ou o ramo inteiro da árvore)">⊘ Ocultar</button>' +
      '<label class="cdt-b" style="cursor:pointer"><input type="checkbox" id="bim-transp"> Transparência</label><button class="cdt-b" id="bim-sair">Fechar</button></div>' +
      '<div class="bim-corpo"><div class="bim-lado"><div class="bim-abas"><button data-aba="arv" class="on">Estrutura</button><button data-aba="prop">Propriedades</button><button data-aba="inc">Inconformidades <span id="bim-ninc"></span></button></div>' +
      '<div class="bim-aba" data-painel="arv"><div class="cdt-nota">Carregando…</div></div><div class="bim-aba" data-painel="prop" hidden><div class="bim-sel-vazio">Clique num elemento do modelo ou da árvore.</div></div>' +
      '<div class="bim-aba" data-painel="inc" hidden><div class="cdt-nota">A análise começa quando o modelo terminar de carregar.</div></div></div>' +
      '<div class="bim-vista" id="bim-vista"><div class="bim-carga" id="bim-carga">Preparando…</div></div></div>';
    const v = { d, nome, origem, els: new Map(), ocultos: new Set(), isolados: null, sel: null, inconf: [], porEl: new Map(), destaque: false, transp: false, idsLocais: [], fechado: false };
    v.carga = t => { const c = d.querySelector('#bim-carga'); if (c) { c.hidden = false; c.textContent = t; } };
    v.erro = t => { const c = d.querySelector('#bim-carga'); if (c) { c.hidden = false; c.innerHTML = '<span class="bim-err">' + this.esc(t) + '</span>'; } };
    d.querySelector('#bim-sair').onclick = () => this.fechar();
    d.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
    d.querySelectorAll('[data-acao]').forEach(b => { b.onclick = () => this._acao(b.dataset.acao); });
    d.querySelector('#bim-transp').onchange = e => { v.transp = e.target.checked; this._pintar(); };
    this._v = v;
    return v;
  },
  _aba(a) {
    const d = this._v && this._v.d; if (!d) return;
    d.querySelectorAll('[data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    d.querySelectorAll('[data-painel]').forEach(p => { p.hidden = p.dataset.painel !== a; });
  },

  async _carregar(v, buf) {
    v.carga('Carregando o leitor de IFC…');
    await this._carregarLibs();
    if (v.fechado) return;
    const T = this._T, api = this._api, V = window.VerificadorIfc;
    let mid;
    try { mid = api.OpenModel(buf, { COORDINATE_TO_ORIGIN: true }); } catch (e) { throw new Error('o arquivo não pôde ser lido como IFC'); }
    if (mid < 0) throw new Error('o arquivo não pôde ser lido como IFC (esquema não reconhecido)');
    v.mid = mid; v.M = V.modeloWebIfc(api, mid);
    const sub = v.d.querySelector('#bim-sub'); if (sub) sub.textContent += ' · ' + v.M.schemaArquivo;
    // cena
    const vista = v.d.querySelector('#bim-vista');
    const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); vista.prepend(r.domElement);
    const cena = new T.Scene(); cena.background = new T.Color(0xf2f4f3);
    const cam = new T.PerspectiveCamera(45, 1, 0.05, 50000);
    cena.add(new T.HemisphereLight(0xffffff, 0x8899aa, 1.1));
    const luz = new T.DirectionalLight(0xffffff, 1.5); luz.position.set(1, 2, 1.5); cena.add(luz);
    const ctl = new this._Orbit(cam, r.domElement); ctl.screenSpacePanning = true;
    Object.assign(v, { r, cena, cam, ctl });
    v.render = () => { if (!v.fechado) r.render(cena, cam); };
    ctl.addEventListener('change', v.render);
    const ajustar = () => { const w = vista.clientWidth || 1, h = vista.clientHeight || 1; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); v.render(); };
    v.ro = new ResizeObserver(ajustar); v.ro.observe(vista); ajustar();
    // geometria, em partes, para a tela não travar
    const mats = new Map(), matDe = c => {
      const k = [c.x, c.y, c.z, c.w].map(n => Math.round(n * 255)).join(',');
      let m = mats.get(k); if (!m) { m = new T.MeshLambertMaterial({ color: new T.Color(c.x, c.y, c.z), side: T.DoubleSide, transparent: c.w < 0.999, opacity: c.w, depthWrite: c.w >= 0.999 }); mats.set(k, m); }
      return m;
    };
    const fora = new Set([...v.M.de('IFCOPENINGELEMENT'), ...v.M.de('IFCSPACE')]);
    const prods = v.M.de('IFCPRODUCT').filter(id => !fora.has(id));
    const grupo = new T.Group(); cena.add(grupo); v.grupo = grupo;
    for (let i = 0; i < prods.length; i += 150) {
      if (v.fechado) return;
      v.carga('Montando o modelo… ' + Math.round(i / Math.max(1, prods.length) * 100) + '%');
      await new Promise(ok => setTimeout(ok, 0));
      api.StreamMeshes(mid, prods.slice(i, i + 150), mesh => {
        const lista = v.els.get(mesh.expressID) || [], pgs = mesh.geometries;
        for (let k = 0; k < pgs.size(); k++) {
          const pg = pgs.get(k); if (pg.geomType != null && pg.geomType !== 0) continue;
          const g = api.GetGeometry(mid, pg.geometryExpressID);
          const vs = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize()), ix = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
          const n = vs.length / 6, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
          for (let q = 0; q < n; q++) { pos[q * 3] = vs[q * 6]; pos[q * 3 + 1] = vs[q * 6 + 1]; pos[q * 3 + 2] = vs[q * 6 + 2]; nor[q * 3] = vs[q * 6 + 3]; nor[q * 3 + 1] = vs[q * 6 + 4]; nor[q * 3 + 2] = vs[q * 6 + 5]; }
          const geo = new T.BufferGeometry();
          geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.BufferAttribute(nor, 3)); geo.setIndex(new T.BufferAttribute(new Uint32Array(ix), 1));
          geo.applyMatrix4(new T.Matrix4().fromArray(pg.flatTransformation));
          const me = new T.Mesh(geo, matDe(pg.color)); me.userData.id = mesh.expressID; me.userData.mat0 = me.material;
          grupo.add(me); lista.push(me);
          if (g.delete) g.delete();
        }
        if (lista.length) v.els.set(mesh.expressID, lista);
      });
    }
    v.mats = { sel: new T.MeshLambertMaterial({ color: 0x00c8d7, side: T.DoubleSide }),   // ciano: não se confunde com as cores das gravidades
      fantasma: new T.MeshLambertMaterial({ color: 0xb8c2bd, transparent: true, opacity: 0.08, depthWrite: false, side: T.DoubleSide }),
      erro: new T.MeshLambertMaterial({ color: 0xd93a2b, side: T.DoubleSide }), aviso: new T.MeshLambertMaterial({ color: 0xf0932b, side: T.DoubleSide }), observacao: new T.MeshLambertMaterial({ color: 0x3a7fd0, side: T.DoubleSide }),
      transp: new Map() };
    this.enquadrar(true);
    v.d.querySelector('#bim-carga').hidden = true;
    this._ligarClique(v);
    v.carga('Montando a árvore…'); v.d.querySelector('#bim-carga').hidden = false;
    await this._montarArvore(v);
    v.d.querySelector('#bim-carga').hidden = true;
    v.render();
    await this._analisar();
  },
  fechar() {
    const v = this._v; this._v = null;
    if (v) {
      v.fechado = true;
      try { if (v.ro) v.ro.disconnect(); if (v.ctl) v.ctl.dispose(); } catch (_) {}
      try { if (v.grupo) v.grupo.traverse(o => { if (o.geometry) o.geometry.dispose(); }); if (v.r) { v.r.dispose(); v.r.forceContextLoss && v.r.forceContextLoss(); } } catch (_) {}
      try { if (v.mid != null && this._api) this._api.CloseModel(v.mid); } catch (_) {}
    }
    const d = document.getElementById('bim-vis'); if (d) d.remove();
  },

  /* ── vista: materiais, visibilidade e câmera ─────────────────────────── */
  _visivel(id) { const v = this._v; return !v.ocultos.has(id) && (!v.isolados || v.isolados.has(id)); },
  _pintar() {
    const v = this._v; if (!v || !v.mats) return;
    for (const [id, lista] of v.els) {
      const vis = this._visivel(id), g = v.destaque ? (v.porEl.get(id) || {}).pior : null;
      for (const me of lista) {
        me.visible = vis;
        if (id === v.sel) me.material = v.mats.sel;
        else if (v.destaque) me.material = g ? v.mats[g] : v.mats.fantasma;
        else if (v.transp) { let t = v.mats.transp.get(me.userData.mat0); if (!t) { t = me.userData.mat0.clone(); t.transparent = true; t.opacity = Math.min(0.35, me.userData.mat0.opacity); t.depthWrite = false; v.mats.transp.set(me.userData.mat0, t); } me.material = t; }
        else me.material = me.userData.mat0;
      }
    }
    v.render && v.render();
  },
  enquadrar(tudo, ids) {
    const v = this._v; if (!v || !v.cam) return;
    const T = this._T, cx = new T.Box3();
    for (const [id, lista] of v.els) { if (ids ? !ids.includes(id) : (!tudo && !this._visivel(id))) continue; for (const me of lista) { me.geometry.computeBoundingBox(); cx.union(me.geometry.boundingBox); } }
    if (cx.isEmpty()) return false;
    const c = cx.getCenter(new T.Vector3()), s = cx.getSize(new T.Vector3()), raio = Math.max(s.length() / 2, 0.5);
    const dist = raio / Math.sin((v.cam.fov * Math.PI / 180) / 2) * 1.05;
    v.cam.near = Math.max(dist / 2000, 0.01); v.cam.far = dist * 50; v.cam.updateProjectionMatrix();
    v.cam.position.copy(c).add(new T.Vector3(0.9, 0.7, 1).normalize().multiplyScalar(dist));
    v.ctl.target.copy(c); v.ctl.update(); v.render();
    return true;
  },
  _acao(a) {
    const v = this._v; if (!v || !v.M) return;
    if (a === 'enquadrar') this.enquadrar(false);
    else if (a === 'tudo') { v.ocultos.clear(); v.isolados = null; this._sincArvore(); this._pintar(); }
    else if (a === 'isolar' && v.sel != null) { v.isolados = new Set(this._descendentes(v.sel)); this._sincArvore(); this._pintar(); this.enquadrar(false); }   // o ramo inteiro: pavimento com seus elementos, conjunto com suas partes
    else if (a === 'ocultar' && v.sel != null) { for (const x of this._descendentes(v.sel)) v.ocultos.add(x); this._sincArvore(); this._pintar(); }
  },
  _ligarClique(v) {
    const T = this._T, ray = new T.Raycaster(), el = v.r.domElement; let ini = null;
    el.addEventListener('pointerdown', e => { ini = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', e => {
      if (!ini || Math.hypot(e.clientX - ini[0], e.clientY - ini[1]) > 5) return;
      const b = el.getBoundingClientRect(), p = new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
      ray.setFromCamera(p, v.cam);
      const alvos = []; for (const [id, l] of v.els) if (this._visivel(id)) alvos.push(...l);
      const hit = ray.intersectObjects(alvos, false).find(h => !(v.destaque && h.object.material === v.mats.fantasma));
      this.selecionar(hit ? hit.object.userData.id : null, { daVista: true });
    });
  },
  selecionar(id, op) {
    const v = this._v; if (!v) return;
    v.sel = id; this._pintar();
    v.d.querySelectorAll('.bim-no .rot.sel').forEach(x => x.classList.remove('sel'));
    if (id != null) { const r = v.d.querySelector('.bim-no[data-no="' + id + '"] .rot'); if (r) { r.classList.add('sel'); if (!(op && op.daArvore)) r.scrollIntoView({ block: 'nearest' }); } }
    this._pintarPropriedades();
    if (id != null && op && op.enquadrar && v.els.has(id)) this.enquadrar(false, [id]);
    if (op && op.daVista && id != null) this._aba('prop');
  },

  /* ── árvore ───────────────────────────────────────────────────────────── */
  async _montarArvore(v) {
    const api = this._api, M = v.M;
    let raiz = null; try { raiz = await api.properties.getSpatialStructure(v.mid, false); } catch (_) { raiz = null; }
    const nos = new Map(), filhos = new Map();
    // cada elemento aparece uma vez só, mesmo que o arquivo o ponha em dois lugares (contido num pavimento e agregado a outro elemento)
    const visitar = (n, pai) => { if (!n || nos.has(n.expressID)) return false; nos.set(n.expressID, pai); const fs = []; filhos.set(n.expressID, fs); for (const c of n.children || []) if (visitar(c, n.expressID)) fs.push(c.expressID); return true; };
    if (raiz) visitar(raiz, null);
    const soltos = [...v.els.keys()].filter(id => !nos.has(id));
    v.arv = { raiz: raiz ? raiz.expressID : null, filhos, pai: nos, soltos };
    this._pintarArvore();
  },
  _rotulo(id) {
    const M = this._v.M, l = M.linha(id) || {}, V = window.VerificadorIfc;
    let cls = ''; try { cls = this._api.GetNameFromTypeCode(l.type); } catch (_) { cls = M.classe(id) || ''; }
    const n = V.textoDe(l.Name) || V.textoDe(l.LongName);
    return { cls, nome: n || '' };
  },
  /** projeto, terreno, edificação, pavimento… (abrem sozinhos na árvore, tenham ou não geometria própria) */
  _espacial(id) { const M = this._v.M; return M.eh(id, 'IFCSPATIALSTRUCTUREELEMENT') || M.eh(id, 'IFCPROJECT'); },
  _descendentes(id, out) { out = out || []; out.push(id); for (const f of (this._v.arv.filhos.get(id) || [])) this._descendentes(f, out); return out; },
  _linhaNo(id, temFilhos) {
    const v = this._v, rt = this._rotulo(id), ds = this._descendentes(id), vis = ds.some(x => this._visivel(x)) || !ds.some(x => v.els.has(x));
    const pior = this._piorDe(ds), qtd = ds.reduce((s, x) => s + ((v.porEl.get(x) || {}).n || 0), 0);
    return '<li><div class="bim-no" data-no="' + id + '"><span class="tg">' + (temFilhos ? '▸' : '') + '</span><input type="checkbox" data-vis="' + id + '"' + (vis ? ' checked' : '') + ' title="mostrar ou ocultar">' +
      '<span class="rot' + (v.sel === id ? ' sel' : '') + '">' + (rt.nome ? this.esc(rt.nome) + ' ' : '') + '<span class="cl">' + this.esc(rt.cls) + '</span></span>' +
      (pior ? ' <span class="bim-ponto g-' + pior + '" title="' + qtd + ' inconformidade(s)">' + qtd + '</span>' : '') + '</div></li>';
  },
  _piorDe(ids) { const v = this._v, ordem = { erro: 3, aviso: 2, observacao: 1 }; let p = null; for (const x of ids) { const g = (v.porEl.get(x) || {}).pior; if (g && (!p || ordem[g] > ordem[p])) p = g; } return p; },
  _pintarArvore() {
    const v = this._v, painel = v.d.querySelector('[data-painel="arv"]'); if (!painel) return;
    const a = v.arv, html = [];
    html.push('<div class="cdt-nota" style="margin:0 0 4px">' + this.num(v.els.size, 0) + ' elementos com geometria. Desmarque para ocultar; clique no nome para ver as propriedades.</div><ul class="bim-arv raiz">');
    if (a.raiz != null) html.push(this._linhaNo(a.raiz, (a.filhos.get(a.raiz) || []).length > 0));
    if (a.soltos.length) html.push('<li><div class="bim-no" data-grupo="soltos"><span class="tg">▸</span><input type="checkbox" data-vis-soltos checked><span class="rot"><i>Fora da estrutura espacial</i> <span class="cl">(' + a.soltos.length + ')</span></span></div></li>');
    html.push('</ul>');
    painel.innerHTML = html.join('');
    this._ligarArvore(painel);
    const ini = painel.querySelector('.bim-no[data-no="' + a.raiz + '"]'); if (ini) this._expandir(ini, 3);
  },
  _expandir(div, niveis) {
    const v = this._v, li = div.parentElement; if (li.querySelector(':scope > ul')) return;
    const ids = div.dataset.grupo === 'soltos' ? v.arv.soltos : (v.arv.filhos.get(+div.dataset.no) || []);
    if (!ids.length) return;
    const ul = document.createElement('ul'); ul.className = 'bim-arv';
    const lim = 400, mostrar = ids.slice(0, lim);
    ul.innerHTML = mostrar.map(id => this._linhaNo(id, (v.arv.filhos.get(id) || []).length > 0)).join('') + (ids.length > lim ? '<li class="cdt-cinza" data-mais>… e mais ' + (ids.length - lim) + ' (clique para ver)</li>' : '');
    li.appendChild(ul); div.querySelector('.tg').textContent = '▾';
    this._ligarArvore(ul);
    const mais = ul.querySelector('[data-mais]'); if (mais) mais.onclick = () => { mais.remove(); const resto = document.createElement('template'); resto.innerHTML = ids.slice(lim).map(id => this._linhaNo(id, (v.arv.filhos.get(id) || []).length > 0)).join(''); ul.append(...resto.content.childNodes); this._ligarArvore(ul); };
    if (niveis > 1) ul.querySelectorAll(':scope > li > .bim-no').forEach(x => { const id = +x.dataset.no; if (this._espacial(id) && (v.arv.filhos.get(id) || []).length) this._expandir(x, niveis - 1); });
  },
  _ligarArvore(raiz) {
    raiz.querySelectorAll('.bim-no').forEach(div => {
      if (div.dataset.ligado) return; div.dataset.ligado = '1';
      const tg = div.querySelector('.tg');
      tg.onclick = () => { const ul = div.parentElement.querySelector(':scope > ul'); if (ul) { ul.remove(); tg.textContent = tg.textContent ? '▸' : ''; } else this._expandir(div, 1); };
      const cb = div.querySelector('input[type=checkbox]');
      cb.onchange = () => {
        const v = this._v, ids = div.dataset.grupo === 'soltos' ? v.arv.soltos : this._descendentes(+div.dataset.no);
        for (const x of ids) { if (cb.checked) v.ocultos.delete(x); else v.ocultos.add(x); }
        if (cb.checked && v.isolados) v.isolados = null;
        this._sincArvore(); this._pintar();
      };
      if (div.dataset.no) div.querySelector('.rot').onclick = () => this.selecionar(+div.dataset.no, { daArvore: true, enquadrar: true });
      else div.querySelector('.rot').onclick = () => tg.onclick();
    });
  },
  _sincArvore() {
    const v = this._v; if (!v) return;
    v.d.querySelectorAll('[data-vis]').forEach(cb => { const ds = this._descendentes(+cb.dataset.vis); cb.checked = ds.some(x => this._visivel(x)) || !ds.some(x => v.els.has(x)); });
    const s = v.d.querySelector('[data-vis-soltos]'); if (s) s.checked = v.arv.soltos.some(x => this._visivel(x));
  },

  /* ── propriedades do elemento ────────────────────────────────────────── */
  _valorTexto(p, tipo) {
    if (!p) return '—';
    const V = window.VerificadorIfc, un = { LENGTHUNIT: 'm', AREAUNIT: 'm²', VOLUMEUNIT: 'm³', MASSUNIT: 'kg', TIMEUNIT: 's', PLANEANGLEUNIT: 'rad', THERMODYNAMICTEMPERATUREUNIT: 'K' }[V.UNIDADE_DA_GRANDEZA[tipo || p.tipo]];
    if (p.k === 'num' || p.k === 'int') return this.num(p.v, 6) + (un ? ' ' + un : '');
    if (p.k === 'bool') return p.v ? 'verdadeiro' : 'falso';
    if (p.k === 'texto') return p.v;
    if (p.k === 'lista') return p.itens.map(x => this._valorTexto(x, tipo)).join('; ');
    return p.k === 'desconhecido' ? 'desconhecido' : '—';
  },
  _pintarPropriedades() {
    const v = this._v, painel = v && v.d.querySelector('[data-painel="prop"]'); if (!painel) return;
    if (v.sel == null) { painel.innerHTML = '<div class="bim-sel-vazio">Clique num elemento do modelo ou da árvore.</div>'; return; }
    const V = window.VerificadorIfc, M = v.M, id = v.sel, l = M.linha(id) || {}, E = x => this.esc(x), rt = this._rotulo(id);
    const lin = (k, x) => '<tr><th>' + E(k) + '</th><td>' + (x == null || x === '' ? '—' : E(x)) + '</td></tr>';
    const at = [];
    for (const k of ['GlobalId', 'Name', 'Description', 'ObjectType', 'LongName', 'Tag']) if (k in l) at.push(lin(k, V.textoDe(l[k])));
    const pt = V.tipoPredefinido(M, id); if (pt != null || 'PredefinedType' in l) at.push(lin('Tipo predefinido', pt));
    const R = V.relacoes(M), t = R.tipo.get(id); if (t != null) at.push(lin('Tipo', (V.textoDe((M.linha(t) || {}).Name) || '') + ' (' + this._rotulo(t).cls + ')'));
    const pai = V.paiDe(M, id); if (pai != null) { const rp = this._rotulo(pai); at.push(lin('Faz parte de', (rp.nome ? rp.nome + ' ' : '') + '(' + rp.cls + ')')); }
    const mat = V.materialDe(M, id); if (mat != null) at.push(lin('Material', this._nomesMaterial(mat)));
    const refs = [...V.referenciasDe(M, id)];
    if (refs.length) at.push(lin('Classificação', refs.map(r => { const lr = M.linha(r) || {}, s = V.sistemaDe(M, r); return (s != null ? V.textoDe((M.linha(s) || {}).Name) + ': ' : '') + (V.textoDe(lr.Identification || lr.ItemReference) || V.textoDe(lr.Name) || ''); }).join('; ')));
    let html = '<h4>' + E(rt.nome || '(sem nome)') + ' <span class="cdt-cinza">' + E(rt.cls) + ' #' + id + '</span></h4><table class="bim-t">' + at.join('') + '</table>';
    const cj = V.conjuntosDe(M, id);
    for (const [n, c] of cj) {
      html += '<h4>' + E(n) + '</h4><table class="bim-t">';
      for (const [pn, p] of c.props) { const lp = V.lerPropriedade(M, p, null); html += lin(pn, lp.suportado ? (lp.valores.length ? lp.valores.map(x => this._valorTexto(x, lp.tipo)).join('; ') : '—') : '(propriedade complexa)'); }
      html += '</table>';
    }
    if (!cj.size) html += '<div class="cdt-cinza" style="margin-top:6px">Sem conjuntos de propriedades.</div>';
    const meus = v.inconf.filter(x => x.id === id);
    if (meus.length) html += '<h4>Inconformidades deste elemento</h4><table class="bim-t">' + meus.map(x => '<tr><td><span class="bim-ponto g-' + x.gravidade + '">' + this._gravTxt(x.gravidade)[0] + '</span></td><td>' + E(x.regra) + (x.detalhe ? '<br><span class="cdt-cinza">' + E(x.detalhe) + '</span>' : '') + '</td></tr>').join('') + '</table>';
    painel.innerHTML = html;
  },
  _nomesMaterial(m) {
    const M = this._v.M, V = window.VerificadorIfc, c = M.classe(m), l = M.linha(m) || {}, nomes = [];
    const nm = x => { const lx = M.linha(x) || {}; const n = V.textoDe(lx.Name); if (n) nomes.push(n); };
    if (c === 'IFCMATERIAL') nm(m);
    else for (const k of ['Materials', 'MaterialLayers', 'MaterialProfiles', 'MaterialConstituents']) if (k in l) for (const it of (Array.isArray(l[k]) ? l[k] : [])) { const r = it && it.value; const li = M.linha(r) || {}; if ('Material' in li) nm(li.Material && li.Material.value); else nm(r); }
    const conj = V.textoDe(l.LayerSetName) || (c !== 'IFCMATERIAL' ? V.textoDe(l.Name) : null);
    return (conj ? conj + ': ' : '') + (nomes.join(', ') || '—');
  },

  /* ── análise de inconformidades (nº 234) ─────────────────────────────── */
  _gravTxt(g) { return { erro: 'Erro', aviso: 'Aviso', observacao: 'Observação' }[g] || g; },
  async _analisar() {
    const v = this._v; if (!v || !v.M) return;
    const V = window.VerificadorIfc, painel = v.d.querySelector('[data-painel="inc"]');
    painel.innerHTML = '<div class="cdt-nota">Analisando…</div>';
    await new Promise(ok => setTimeout(ok, 20));
    const lista = [], resumos = [];
    try { lista.push(...V.verificarArquivo(v.M)); } catch (e) { resumos.push({ nome: 'Regras do IFC', erro: e.message }); }
    const fontes = [];
    if (v.origem && !v.origem.semRegras) {
      try {
        if (!this._regras.length && this._cfg == null) await this.config(true);
        const ativas = (this._regras || []).filter(r => r.ativa);
        for (const r of ativas) { try { fontes.push({ nome: r.nome, conteudo: (await this._req('GET', '/regra/' + r.id)).regra.conteudo, municipio: true }); } catch (e) { resumos.push({ nome: r.nome, erro: e.message }); } }
      } catch (_) {}
    }
    fontes.push(...v.idsLocais);
    for (const f of fontes) {
      if (v.fechado) return;
      try {
        const doc = new DOMParser().parseFromString(f.conteudo, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) throw new Error('o arquivo IDS não é um XML válido');
        const res = V.verificarIds(doc, v.M);
        resumos.push({ nome: f.nome, municipio: !!f.municipio, res });
        lista.push(...V.inconformidadesIds(v.M, res, f.nome));
      } catch (e) { resumos.push({ nome: f.nome, erro: e.message }); }
    }
    const ordem = { erro: 0, aviso: 1, observacao: 2 };
    lista.sort((a, b) => (ordem[a.gravidade] - ordem[b.gravidade]) || String(a.origem).localeCompare(b.origem) || String(a.regra).localeCompare(b.regra) || (a.id || 0) - (b.id || 0));
    lista.forEach((x, i) => { x.n = i + 1; });
    v.inconf = lista; v.resumos = resumos; v.analiseEm = new Date();
    v.porEl = new Map();
    for (const x of lista) if (x.id != null) { const o = v.porEl.get(x.id) || { n: 0, pior: null }; o.n++; if (!o.pior || ordem[x.gravidade] < ordem[o.pior]) o.pior = x.gravidade; v.porEl.set(x.id, o); }
    const ni = v.d.querySelector('#bim-ninc'); if (ni) ni.innerHTML = lista.length ? '<span class="bim-ponto g-' + (lista[0].gravidade) + '">' + lista.length + '</span>' : '';
    this._pintarInconf(); this._pintarArvore(); this._pintarPropriedades(); this._pintar();
  },
  _filtradas() {
    const v = this._v, f = v.filtro || {};
    return v.inconf.filter(x => (!f.g || x.gravidade === f.g) && (!f.o || x.origem === f.o) && (!f.t || [x.regra, x.detalhe, x.classe, x.nome, x.guid, x.especificacao, x.fonte].join(' ').toLowerCase().includes(f.t)));
  },
  _pintarInconf() {
    const v = this._v, painel = v.d.querySelector('[data-painel="inc"]'), E = x => this.esc(x); if (!painel) return;
    const cont = g => v.inconf.filter(x => x.gravidade === g).length, f = v.filtro || (v.filtro = {});
    let h = '<div class="lin"><span class="bim-ponto g-erro">' + cont('erro') + '</span> erros <span class="bim-ponto g-aviso">' + cont('aviso') + '</span> avisos <span class="bim-ponto g-observacao">' + cont('observacao') + '</span> observações</div>' +
      '<div class="lin"><label><input type="checkbox" id="bim-dest"' + (v.destaque ? ' checked' : '') + '> Destacar no modelo</label><button class="cdt-b" id="bim-refazer">Analisar de novo</button>' +
      '<label class="cdt-b" style="cursor:pointer">+ IDS do computador<input type="file" id="bim-idsloc" accept=".ids,.xml" hidden></label></div>' +
      '<div class="lin"><button class="cdt-b" data-exp="xlsx">⬇ XLSX</button><button class="cdt-b" data-exp="csv">⬇ CSV</button><button class="cdt-b" data-exp="xml">⬇ XML</button><button class="cdt-b cdt-pri" data-exp="pdf">🖨 PDF</button></div>';
    h += '<h4>Verificações feitas</h4><table class="bim-t"><tr><td>Regras do IFC (esquema ISO 16739 e serviço de validação da buildingSMART)</td><td>' + v.inconf.filter(x => x.origem === 'arquivo').length + ' achado(s)</td></tr>' +
      (v.resumos || []).map(r => '<tr><td>' + (r.municipio ? 'Regra do município: ' : 'IDS do computador: ') + E(r.nome) + '</td><td>' + (r.erro ? '<span class="bim-err">' + E(r.erro) + '</span>'
        : r.res.especificacoes.filter(e => e.status).length + ' de ' + r.res.especificacoes.length + ' especificação(ões) atendidas') + '</td></tr>' +
        (r.res ? r.res.especificacoes.map(e => '<tr><td style="padding-left:14px">' + (e.status ? '✔' : '✘') + ' ' + E(e.nome) + ' <span class="cdt-cinza">(' + ({ required: 'obrigatória', optional: 'opcional', prohibited: 'proibida' }[e.uso]) + ')</span></td><td>' +
          (e.invalida ? '<span class="bim-err">inválida, não foi conferida: ' + E(e.invalida) + '</span>' : e.uso === 'prohibited' ? e.aplicaveis.length + ' encontrado(s)' : e.aplicaveis.length + ' aplicável(eis), ' + e.reprovados + ' com falha') + (e.versaoConfere ? '' : ' <span class="cdt-cinza">· feita para ' + E(e.versoes.join(', ')) + '</span>') + '</td></tr>').join('') : '')).join('') + '</table>';
    if (!(v.resumos || []).some(r => r.res)) h += '<div class="cdt-cinza" style="margin-top:4px">Nenhuma regra IDS ativa no município: conferidas só as regras do IFC.</div>';
    h += '<h4>Lista</h4><div class="lin"><select id="bim-fg"><option value="">todas as gravidades</option><option value="erro">erros</option><option value="aviso">avisos</option><option value="observacao">observações</option></select>' +
      '<select id="bim-fo"><option value="">todas as origens</option><option value="arquivo">regras do IFC</option><option value="ids">regras IDS</option></select><input type="search" id="bim-ft" placeholder="procurar" style="width:120px"></div><div id="bim-ilista"></div>';
    painel.innerHTML = h;
    painel.querySelector('#bim-fg').value = f.g || ''; painel.querySelector('#bim-fo').value = f.o || ''; painel.querySelector('#bim-ft').value = f.t || '';
    const re = () => { f.g = painel.querySelector('#bim-fg').value; f.o = painel.querySelector('#bim-fo').value; f.t = painel.querySelector('#bim-ft').value.trim().toLowerCase(); this._pintarListaInc(); };
    painel.querySelector('#bim-fg').onchange = re; painel.querySelector('#bim-fo').onchange = re; painel.querySelector('#bim-ft').oninput = re;
    painel.querySelector('#bim-dest').onchange = e => { v.destaque = e.target.checked; this._pintar(); };
    painel.querySelector('#bim-refazer').onclick = () => this._analisar();
    painel.querySelector('#bim-idsloc').onchange = async ev => { const fl = ev.target.files[0]; if (!fl) return; v.idsLocais.push({ nome: fl.name, conteudo: await fl.text() }); this._analisar(); };
    painel.querySelectorAll('[data-exp]').forEach(b => { b.onclick = () => this.exportar(b.dataset.exp).catch(e => window.alert('Não foi possível exportar: ' + e.message)); });
    this._pintarListaInc();
  },
  _pintarListaInc() {
    const v = this._v, alvo = v.d.querySelector('#bim-ilista'), E = x => this.esc(x); if (!alvo) return;
    const fl = this._filtradas(), lim = v.limLista || 300;
    if (!fl.length) { alvo.innerHTML = '<div class="cdt-cinza">' + (v.inconf.length ? 'Nada com esse filtro.' : 'Nenhuma inconformidade encontrada.') + '</div>'; return; }
    alvo.innerHTML = '<table class="bim-t"><thead><tr><th>Nº</th><th>Inconformidade</th><th>Elemento</th></tr></thead><tbody>' + fl.slice(0, lim).map(x => '<tr data-i="' + x.n + '"><td><span class="bim-ponto g-' + x.gravidade + '" title="' + this._gravTxt(x.gravidade) + '">' + x.n + '</span></td>' +
      '<td>' + E(x.regra) + (x.detalhe ? '<br><span class="cdt-cinza">' + E(x.detalhe) + '</span>' : '') + '<br><span class="cdt-cinza" style="font-size:11px">' + E(x.fonte) + '</span></td>' +
      '<td>' + (x.id != null ? E(x.nome || '') + ' <span class="cdt-cinza">' + E(x.classe || '') + ' #' + x.id + '</span>' : '<span class="cdt-cinza">modelo</span>') + '</td></tr>').join('') + '</tbody></table>' +
      (fl.length > lim ? '<div class="lin"><button class="cdt-b" id="bim-mais">Mostrar mais (' + (fl.length - lim) + ')</button></div>' : '');
    alvo.querySelectorAll('tr[data-i]').forEach(tr => { tr.onclick = () => { const x = v.inconf[+tr.dataset.i - 1]; if (x && x.id != null) { if (!this._visivel(x.id)) { v.ocultos.delete(x.id); if (v.isolados) v.isolados.add(x.id); this._sincArvore(); } this.selecionar(x.id, { enquadrar: true }); } }; });
    const m = alvo.querySelector('#bim-mais'); if (m) m.onclick = () => { v.limLista = lim + 500; this._pintarListaInc(); };
  },

  /** imagem do modelo inteiro com o destaque das inconformidades, sem a seleção; a vista do usuário volta como estava */
  _fotoDoRelatorio() {
    const v = this._v, g = { destaque: v.destaque, sel: v.sel, ocultos: v.ocultos, isolados: v.isolados, pos: v.cam.position.clone(), alvo: v.ctl.target.clone(), near: v.cam.near, far: v.cam.far };
    let img = '';
    try {
      Object.assign(v, { destaque: true, sel: null, ocultos: new Set(), isolados: null });
      this._pintar(); this.enquadrar(true); v.render();
      img = v.r.domElement.toDataURL('image/png');
    } catch (_) { img = ''; }
    Object.assign(v, { destaque: g.destaque, sel: g.sel, ocultos: g.ocultos, isolados: g.isolados });
    v.cam.position.copy(g.pos); v.cam.near = g.near; v.cam.far = g.far; v.cam.updateProjectionMatrix(); v.ctl.target.copy(g.alvo); v.ctl.update();
    this._pintar();
    return img;
  },

  /* ── exportação da lista (nº 235) ─────────────────────────────────────── */
  _colunas() {
    return [['n', 'Nº'], ['gravidade', 'Gravidade'], ['origem', 'Origem'], ['codigo', 'Código'], ['regra', 'Inconformidade'], ['detalhe', 'Detalhe'], ['especificacao', 'Especificação IDS'],
      ['classe', 'Classe IFC'], ['id', 'Nº no arquivo (#)'], ['guid', 'GlobalId'], ['nome', 'Nome do elemento'], ['fonte', 'Fonte da regra']];
  },
  _celula(x, k) { return k === 'gravidade' ? this._gravTxt(x.gravidade) : k === 'origem' ? (x.origem === 'ids' ? 'regra IDS' : 'regra do IFC') : x[k] == null ? '' : x[k]; },
  _nomeArquivo(ext) { const v = this._v, s = (v.nome || 'projeto').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60); return 'inconformidades_' + s + '_' + v.analiseEm.toISOString().slice(0, 16).replace(/[-:T]/g, '') + ext; },
  _baixarBlob(blob, nome) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); },
  async exportar(f) {
    const v = this._v; if (!v || !v.analiseEm) return;
    const C = this._C(), cols = this._colunas(), lista = v.inconf;
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'inconformidades de projeto BIM em ' + f.toUpperCase() + ' (' + lista.length + ')');
    if (f === 'csv') {
      const cel = s => '"' + String(s).replace(/"/g, '""') + '"';
      const linhas = [cols.map(c => cel(c[1])).join(';')].concat(lista.map(x => cols.map(c => cel(this._celula(x, c[0]))).join(';')));
      return this._baixarBlob(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }), this._nomeArquivo('.csv'));
    }
    if (f === 'xml') {
      const X = s => String(s == null ? '' : s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
      const ver = ['  <verificacao origem="arquivo" regras="IFC (esquema ISO 16739 e serviço de validação da buildingSMART)"/>'].concat((v.resumos || []).map(r => '  <verificacao origem="ids" nome="' + X(r.nome) + '"' + (r.erro ? ' erro="' + X(r.erro) + '"' : ' titulo="' + X(r.res.titulo) + '" especificacoes="' + r.res.especificacoes.length + '" atendidas="' + r.res.especificacoes.filter(e => e.status).length + '"') + '/>'));
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<inconformidades_bim municipio_ibge="' + X(C._ibge) + '" projeto="' + X(v.nome) + '" esquema="' + X(v.M.schemaArquivo) + '" gerado_em="' + v.analiseEm.toISOString() + '" total="' + lista.length + '">\n' +
        ' <verificacoes>\n' + ver.join('\n') + '\n </verificacoes>\n' +
        lista.map(x => ' <inconformidade n="' + x.n + '" gravidade="' + X(x.gravidade) + '" origem="' + X(x.origem) + '" codigo="' + X(x.codigo) + '">\n  <regra>' + X(x.regra) + '</regra>\n' + (x.detalhe ? '  <detalhe>' + X(x.detalhe) + '</detalhe>\n' : '') +
          (x.especificacao ? '  <especificacao>' + X(x.especificacao) + '</especificacao>\n' : '') + '  <fonte>' + X(x.fonte) + '</fonte>\n' +
          (x.id != null ? '  <elemento express_id="' + x.id + '" classe="' + X(x.classe) + '" global_id="' + X(x.guid) + '" nome="' + X(x.nome) + '"/>\n' : '') + ' </inconformidade>').join('\n') + '\n</inconformidades_bim>\n';
      return this._baixarBlob(new Blob([xml], { type: 'application/xml;charset=utf-8' }), this._nomeArquivo('.xml'));
    }
    if (f === 'xlsx') {
      await window.CamadasMapa._script('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'XLSX');
      const aoa = [['Inconformidades do projeto BIM: ' + v.nome], ['Esquema ' + v.M.schemaArquivo + ' · analisado em ' + v.analiseEm.toLocaleString('pt-BR') + ' · ' + lista.length + ' inconformidade(s)'], [], cols.map(c => c[1])]
        .concat(lista.map(x => cols.map(c => this._celula(x, c[0]))));
      const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new();
      ws['!cols'] = cols.map(c => ({ wch: c[0] === 'regra' || c[0] === 'detalhe' || c[0] === 'fonte' ? 50 : Math.max(10, c[1].length + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, 'Inconformidades');
      return this._baixarBlob(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), this._nomeArquivo('.xlsx'));
    }
    // PDF, pela impressão do navegador, com a imagem da vista 3D (com o destaque ligado)
    const img = this._fotoDoRelatorio();
    const temObs = [...v.porEl].some(([id, o]) => o.pior === 'observacao' && v.els.has(id));
    const E = x => this.esc(x), cont = g => lista.filter(x => x.gravidade === g).length;
    const corpo = '<div class="doc"><h2 style="margin:0 0 4px">Relatório de inconformidades do projeto BIM</h2><p style="margin:0 0 6px">' + E(v.nome) + ' · esquema ' + E(v.M.schemaArquivo) + ' · município ' + E(C._ibge) + ' · analisado em ' + E(v.analiseEm.toLocaleString('pt-BR')) + '</p>' +
      '<p style="margin:0 0 6px"><b>' + lista.length + '</b> inconformidade(s): ' + cont('erro') + ' erro(s), ' + cont('aviso') + ' aviso(s), ' + cont('observacao') + ' observação(ões). Verificações: regras do IFC (esquema ISO 16739 e serviço de validação da buildingSMART)' +
      (v.resumos || []).filter(r => r.res).map(r => '; IDS "' + E(r.nome) + '" (' + r.res.especificacoes.filter(e => e.status).length + ' de ' + r.res.especificacoes.length + ' especificações atendidas)').join('') + '.</p>' +
      (img ? '<img src="' + img + '" style="max-width:100%;max-height:85mm;border:1px solid #ccc;display:block;margin:0 auto 6px"><p style="font-size:10px;margin:0 0 8px;text-align:center">Vermelho: erro · laranja: aviso' + (temObs ? ' · azul: observação' : '') + ' · translúcido: sem inconformidade</p>' : '') +
      '<table class="v"><thead><tr>' + ['Nº', 'Gravidade', 'Inconformidade', 'Elemento', 'Fonte'].map(t => '<th>' + t + '</th>').join('') + '</tr></thead><tbody>' +
      lista.map(x => '<tr><td>' + x.n + '</td><td>' + E(this._gravTxt(x.gravidade)) + '</td><td>' + E(x.regra) + (x.detalhe ? '<br><i>' + E(x.detalhe) + '</i>' : '') + '</td><td>' +
        (x.id != null ? E(x.nome || '') + ' ' + E(x.classe || '') + ' #' + x.id + '<br>' + E(x.guid || '') : 'modelo') + '</td><td style="font-size:9.5px">' + E(x.fonte) + '</td></tr>').join('') + '</tbody></table></div>';
    const antigo = document.getElementById('bim-print'); if (antigo) antigo.remove();
    const fr = document.createElement('iframe'); fr.id = 'bim-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open();
    doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Inconformidades — ' + E(v.nome) + '</title><style>@page{size:A4 landscape;margin:12mm}body{margin:0}thead{display:table-header-group}tr{page-break-inside:avoid}' +
      C._cssDoc() + '</style></head><body>' + corpo + '</body></html>');
    doc.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 300);
  },
};

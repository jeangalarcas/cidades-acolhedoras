/**
 * SGA — Modelos de documento em PDF (F125 a F127: Luiziana nº 333 a 347; Treze de Maio nº 300 a 311) · servidor: server/routes/documentos.js
 *
 * naFeicao(el, camada, id): os botões de emissão na ficha de uma feição (os modelos ativos da camada, na ordem escolhida).
 * abrir(): a lista de modelos e o editor visual. A folha é desenhada em milímetros; o elemento é arrastado, redimensionado pelas alças ou ajustado nas propriedades, e a
 * prévia é o próprio PDF do servidor, com uma feição real, sem gravar. O modelo sai e entra como arquivo de parametrização (JSON), com as imagens junto.
 * Texto, nomes e atributos são sempre mostrados como texto, nunca como HTML.
 */
window.DocumentosModelos = {
  PT: 0.352778,          // 1 ponto, em mm
  _d: null, _e: null, _cache: {},
  _C() { return window.CadastroMapa; },
  esc(x) { return this._C().esc(x); },
  _q(id) { return document.getElementById(id); },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), form = corpo instanceof FormData; let r;
    try { r = await fetch(C._API + '/api/documentos/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo && !form ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? (form ? corpo : JSON.stringify(corpo)) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  _msg(t, erro) { const m = this._q('doc-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _op(l, v) { return l.map(([k, t]) => '<option value="' + this.esc(k) + '"' + (String(v == null ? '' : v) === String(k) ? ' selected' : '') + '>' + this.esc(t) + '</option>').join(''); },
  _pdf(j) { return new Blob([Uint8Array.from(atob(j.pdf), c => c.charCodeAt(0))], { type: 'application/pdf' }); },
  _baixar(blob, nome) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); },

  /* ── emissão, na ficha da feição ─────────────────────────────────────── */
  async naFeicao(el, camada, id) {
    const C = this._C(); if (!el || !C || !C._logado()) return; const ch = C._ibge + ' ' + camada; let c = this._cache[ch];
    if (!c || c.ate < Date.now()) { c = this._cache[ch] = { ate: Date.now() + 60000, p: this._req('GET', '/botoes?camada=' + encodeURIComponent(camada)).then(r => r.modelos, () => { delete this._cache[ch]; return []; }) }; }          // sem a migração ou sem permissão, a ficha fica como era
    const l = await c.p; if (!el.isConnected || !l.length) return;
    el.innerHTML = '<div class="cdt-acoes">' + l.map(m => '<button type="button" class="cdt-b" data-doc="' + m.id + '" title="Gera o documento em PDF com os dados desta feição: ' + this.esc(m.nome) + '">📄 ' + this.esc(m.botao) + '</button>').join('') + '</div><div class="cdt-nota" role="status" data-doc-msg></div>';
    const msg = el.querySelector('[data-doc-msg]');
    el.querySelectorAll('[data-doc]').forEach(b => { b.onclick = async () => {
      b.disabled = true; msg.textContent = 'Gerando o documento…';
      try { const j = await this._req('POST', '/emitir', { modelo_id: +b.dataset.doc, feicao_id: Number(id) }); this._baixar(this._pdf(j), j.nome); msg.textContent = 'Documento baixado: ' + j.nome + (j.avisos.length ? '. Atenção: ' + j.avisos.join('; ') : ''); }
      catch (e) { msg.textContent = 'Não foi possível gerar: ' + e.message; if (e.status === 404) delete this._cache[ch]; }
      b.disabled = false;
    }; });
  },

  /* ── lista de modelos ────────────────────────────────────────────────── */
  _css() {
    if (this._q('doc-css')) return; const s = document.createElement('style'); s.id = 'doc-css';
    s.textContent = this._C().escopo('#doc-modal', ['.cdt-jan{width:98vw;max-width:none;height:96vh;display:flex;flex-direction:column}', '.cdt-folha{flex:1;overflow:auto;width:auto;max-width:none;margin:8px;min-height:0;box-sizing:border-box;padding:10px 12px}', '.doc-lin{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}',
      'table.doc-t{border-collapse:collapse;width:100%;font-size:12.5px}', 'table.doc-t th,table.doc-t td{border-bottom:1px solid #e3e7e5;padding:5px 6px;text-align:left}', 'h4{margin:14px 0 4px;font-size:13.5px}', 'select,input[type=text],input[type=number],textarea{padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%;box-sizing:border-box}',
      '.doc-ed{display:grid;grid-template-columns:190px minmax(0,1fr) 300px;gap:10px;height:100%;min-height:0}', '.doc-ed>div{overflow:auto;min-height:0}', '.doc-meio{background:#cfd6d3;border-radius:6px;padding:16px;outline:none}', '.doc-pag{position:relative;margin:0 auto;box-shadow:0 2px 10px rgba(0,0,0,.35);background:#fff;color:#000;touch-action:none}', '.doc-marg{position:absolute;border:1px dashed #9fc3e8;pointer-events:none}',
      '.doc-el{position:absolute;box-sizing:border-box;cursor:move;overflow:hidden;user-select:none;outline:1px dotted #b5bdb9}', '.doc-el.sel{outline:2px solid #1769aa;overflow:visible}', '.doc-el:focus-visible{outline:2px solid #1769aa}', '.doc-al{position:absolute;width:10px;height:10px;background:#fff;border:2px solid #1769aa;box-sizing:border-box;border-radius:2px;touch-action:none;z-index:3}', '.doc-dentro{width:100%;height:100%;overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column}',
      '.doc-p label{display:grid;grid-template-columns:118px 1fr;gap:6px;align-items:center;font-size:12px;margin:4px 0}', '.doc-p label>select,.doc-p label>input[type=text],.doc-p label>input[type=number]{width:100%;min-width:0}', '#doc-esq label{grid-template-columns:72px 1fr}', '.doc-p label.c{display:flex}', '.doc-p textarea{width:100%;min-height:110px}', '.doc-p input[type=color]{width:44px;height:24px;padding:0}', '.doc-p details{margin:6px 0}', '.doc-p summary{cursor:pointer;font-weight:600;font-size:12.5px}', '.doc-cel{border-collapse:collapse}', '.doc-cel input{width:96px;border:1px solid #ccc;border-radius:0}',
      '.doc-els button{display:block;width:100%;text-align:left;margin:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}', '.doc-els button.on{background:#dcebf7}', '.doc-img{display:inline-block;text-align:center;margin:3px;font-size:11px;width:78px;vertical-align:top;overflow:hidden;text-overflow:ellipsis}', '.doc-img img{width:70px;height:52px;object-fit:contain;border:1px solid #ccc;background:#fafafa}']) +
      '@media(max-width:900px){#doc-modal .doc-ed{display:block;height:auto}#doc-modal .doc-meio{max-height:65vh}}#doc-previa{position:fixed;inset:3vh 3vw;z-index:100001;background:#fff;color:#222;border-radius:8px;box-shadow:0 4px 30px rgba(0,0,0,.5);display:flex;flex-direction:column;padding:10px;gap:6px}#doc-previa iframe{flex:1;border:1px solid #ccc;width:100%}';
    document.head.appendChild(s);
  },
  async abrir() {
    const C = this._C(); if (!C || !C._ibge) return; if (!C._logado()) return C._status('Entre com seu usuário para abrir os modelos de documento.', true);
    try { this._d = await this._req('GET', '/editor'); } catch (e) { return C._status('Modelos de documento: ' + e.message + '.', true); }
    this._css(); let d = this._q('doc-modal'); if (d) d.remove(); d = document.createElement('div'); d.id = 'doc-modal'; d.className = 'cdt-modal'; document.body.appendChild(d); this._e = null;
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b id="doc-tit">Modelos de documento</b><span style="flex:1"></span><span id="doc-acoes"></span><button class="cdt-b" id="doc-fechar">Fechar</button></div><div id="doc-msg" role="status" style="font-size:12.5px;min-height:18px;padding:3px 12px;background:#fff"></div><div class="cdt-folha" id="doc-corpo"></div></div>';
    this._q('doc-fechar').onclick = () => this._sair(() => this.fechar()); this._lista();
  },
  fechar() { ['doc-modal', 'doc-previa'].forEach(i => { const d = this._q(i); if (d) d.remove(); }); this._e = null; },
  /** sai do editor; com mudança não gravada, o primeiro clique avisa e o segundo sai */
  _sair(fazer) { const e = this._e; if (e && e.mudou && !e.avisado) { e.avisado = true; return this._msg('Há mudanças não gravadas. Clique de novo para sair sem gravar.', true); } fazer(); },
  _cam(c) { return this._d.camadas.find(x => x.camada === c); },
  _nomeCam(c) { const x = this._cam(c), n = x ? x.nome : 'camada indisponível (' + c + ')'; return n.charAt(0).toUpperCase() + n.slice(1); },
  _opCam(v) { const g = {}; this._d.camadas.forEach(c => { (g[c.grupo] = g[c.grupo] || []).push([c.camada, this._nomeCam(c.camada)]); }); return Object.keys(g).map(k => '<optgroup label="' + this.esc(k) + '">' + this._op(g[k], v) + '</optgroup>').join(''); },
  async _recarregar(aviso, erro) { this._cache = {}; try { this._d = await this._req('GET', '/editor'); } catch (e) { return this._msg(e.message, true); } this._lista(); this._msg(aviso, erro); },
  _lista() {
    this._e = null; const E = x => this.esc(x), grupos = [...new Set(this._d.modelos.map(m => m.camada))]; this._q('doc-tit').textContent = 'Modelos de documento'; this._q('doc-acoes').innerHTML = ''; this._msg('');
    this._q('doc-corpo').innerHTML = '<div class="cdt-nota">Cada modelo ativo vira um botão na ficha das feições da camada e gera um PDF com os dados dela. O modelo público também aparece na consulta pública (lotes e camadas publicadas).</div>' +
      '<div class="doc-lin"><label>Camada <select id="doc-ncam">' + this._opCam('cad:lotes') + '</select></label><button class="cdt-b cdt-pri" id="doc-novo">+ Novo modelo</button><button class="cdt-b" id="doc-imp">⬆ Importar arquivo de parametrização</button><input type="file" id="doc-arq" accept=".json,application/json" style="display:none" aria-label="Arquivo de parametrização"></div>' +
      (grupos.length ? grupos.map(g => '<h4>' + E(this._nomeCam(g)) + '</h4><table class="doc-t"><thead><tr><th>Modelo</th><th>Botão</th><th>Ativo</th><th>Quem emite</th><th>Última gravação</th><th></th></tr></thead><tbody>' + this._d.modelos.filter(m => m.camada === g).map((m, i, l) => '<tr data-id="' + m.id + '"><td><b>' + E(m.nome) + '</b></td><td>' + E(m.botao) + '</td><td>' + (m.ativo ? 'Sim' : 'Não') + '</td><td>' + (m.publico ? 'Público e usuários' : 'Só usuários') + '</td><td>' + E(new Date(m.atualizado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + (m.atualizado_por_email ? '<br>' + E(m.atualizado_por_email) : '') +
        '</td><td><button class="cdt-b" data-a="sobe"' + (i ? '' : ' disabled') + ' aria-label="Subir ' + E(m.nome) + '">↑</button> <button class="cdt-b" data-a="desce"' + (i < l.length - 1 ? '' : ' disabled') + ' aria-label="Descer ' + E(m.nome) + '">↓</button> <button class="cdt-b" data-a="editar">Editar</button> <button class="cdt-b" data-a="copiar">Duplicar</button> <button class="cdt-b" data-a="exportar">⬇ Arquivo</button> <button class="cdt-b" data-a="excluir">Excluir</button></td></tr>').join('') + '</tbody></table>').join('') : '<div class="cdt-nota" id="doc-vazio">Nenhum modelo ainda. Escolha a camada e crie o primeiro.</div>');
    this._q('doc-novo').onclick = () => { const c = this._q('doc-ncam').value; this._editar({ id: null, camada: c, nome: '', botao: '', ativo: true, publico: false, versao: null, layout: this._inicial(c) }, true); };
    this._q('doc-imp').onclick = () => this._q('doc-arq').click(); this._q('doc-arq').onchange = ev => { const a = ev.target.files[0]; ev.target.value = ''; if (a) this._importar(a); };
    this._q('doc-corpo').querySelectorAll('[data-a]').forEach(b => { const id = +b.closest('tr').dataset.id; b.onclick = () => this._acao(b, id, b.dataset.a); });
  },
  async _acao(b, id, a) {
    if (a === 'excluir' && !b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Confirmar exclusão'; return; }
    b.disabled = true;
    try {
      if (a === 'sobe' || a === 'desce') { const m = this._d.modelos.find(x => x.id === id), ids = this._d.modelos.filter(x => x.camada === m.camada).map(x => x.id), i = ids.indexOf(id), j = i + (a === 'sobe' ? -1 : 1); [ids[i], ids[j]] = [ids[j], ids[i]]; await this._req('PUT', '/ordem', { camada: m.camada, ids }); return this._recarregar('Ordem gravada.'); }
      if (a === 'excluir') { await this._req('DELETE', '/modelo/' + id); return this._recarregar('Modelo excluído.'); }
      const m = await this._req('GET', '/modelo/' + id); if (a === 'editar') return this._editar(m); if (a === 'copiar') return this._editar(Object.assign(m, { id: null, versao: null, nome: (m.nome + ' (cópia)').slice(0, 80) }), true); await this._exportar(m); b.disabled = false;
    } catch (e) { this._msg(e.message, true); b.disabled = false; }
  },

  /* ── arquivo de parametrização ───────────────────────────────────────── */
  _doTipo(l, t) { return l.paginas.flatMap(p => p.elementos).filter(e => e.tipo === t); },
  async _exportar(m) {
    const imagens = {}, faltou = [];
    for (const id of new Set(this._doTipo(m.layout, 'imagem').map(e => e.imagem))) { const i = this._d.imagens.find(x => x.id === id); try { const r = await fetch(i.url); if (!r.ok) throw 0; const u = new Uint8Array(await r.arrayBuffer()); let s = ''; u.forEach(c => { s += String.fromCharCode(c); }); imagens[id] = { nome: i.nome, tipo: i.tipo, dados: btoa(s) }; } catch (_) { faltou.push(i ? i.nome : 'nº ' + id); } }
    const o = { sga_modelo: 1, nome: m.nome, botao: m.botao, camada: m.camada, layout: m.layout, imagens }; this._baixar(new Blob([JSON.stringify(o, null, 1)], { type: 'application/json' }), 'modelo-' + (m.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase() || 'documento') + '.json');
    this._msg(faltou.length ? 'Arquivo baixado sem estas imagens, que não puderam ser lidas: ' + faltou.join(', ') : 'Arquivo de parametrização baixado.', faltou.length > 0);
  },
  async _importar(arq) {
    let o; try { if (arq.size > 90e6) throw 0; o = JSON.parse(await arq.text()); if (!o || o.sga_modelo !== 1 || !o.layout || !o.layout.pagina || !Array.isArray(o.layout.paginas) || !o.layout.paginas.every(p => p && Array.isArray(p.elementos) && p.elementos.every(e => e && typeof e === 'object'))) throw 0; }
    catch (_) { return this._msg('Este arquivo não é um modelo de documento do SGA.', true); }
    this._msg('Importando…');
    try {
      const novas = {}; for (const e of this._doTipo(o.layout, 'imagem')) { const i = (o.imagens || {})[e.imagem]; if (!i) { e.imagem = null; continue; } if (!novas[e.imagem]) { const f = new FormData(); f.append('arquivo', new Blob([Uint8Array.from(atob(i.dados), c => c.charCodeAt(0))], { type: i.tipo }), String(i.nome)); const r = await this._req('POST', '/imagens', f); this._d.imagens.push(r); novas[e.imagem] = r.id; } e.imagem = novas[e.imagem]; }
      const escolhida = this._q('doc-ncam').value, camada = this._cam(o.camada) ? o.camada : escolhida; this._editar({ id: null, camada, nome: String(o.nome || '').slice(0, 80), botao: String(o.botao || '').slice(0, 40), ativo: true, publico: false, versao: null, layout: o.layout }, true);
      this._msg('Arquivo importado para a camada ' + this._nomeCam(camada) + '. Confira a prévia e grave.');
    } catch (e) { this._msg('Não foi possível importar: ' + e.message, true); }
  },

  /* ── editor ──────────────────────────────────────────────────────────── */
  /** o modelo de partida: cabeçalho, tabela com os campos da camada, mapa e rodapé */
  _inicial(c) {
    const T = (x, y, l, a, texto, k) => Object.assign({ tipo: 'texto', x, y, l, a, texto }, k), cs = this._cam(c).campos.slice(0, 10), h = 7 * (cs.length + 1);
    return { pagina: { formato: 'A4', orientacao: 'retrato', margem: { topo: 15, direita: 15, baixo: 15, esquerda: 15 }, fundo: '#ffffff' }, vazio: '—', paginas: [{ elementos: [T(15, 15, 180, 9, '{{#municipio}}', { tamanho: 15, negrito: true, alinhamento: 'centro' }), T(15, 25, 180, 7, 'Ficha: {{#camada}}', { tamanho: 12, alinhamento: 'centro' }),
      { tipo: 'tabela', x: 15, y: 37, l: 180, a: h, colunas: [{ largura: 1 }, { largura: 2 }], cabecalho: true, linhas: [['Campo', 'Valor']].concat(cs.map(k => [k.nome.slice(0, 200), '{{' + k.campo + '}}'])) }, { tipo: 'mapa', x: 15, y: 42 + h, l: 180, a: Math.max(60, 230 - h), escala: 'auto', borda: 0.2 },
      T(15, 277, 180, 5, 'Emitido em {{#data}} às {{#hora}} por {{#emissor}} · página {{#pagina}} de {{#paginas}}', { tamanho: 8, cor: '#555555', alinhamento: 'centro' })] }] };
  },
  _med() { const p = this._e.m.layout.pagina, [w, h] = this._d.formatos[p.formato]; return p.orientacao === 'paisagem' ? [h, w] : [w, h]; },
  _els() { return this._e.m.layout.paginas[this._e.pag].elementos; },
  _atual() { return this._e.sel == null ? null : this._els()[this._e.sel]; },
  _editar(m, novo) {
    const p = m.layout.pagina; if (!this._d.formatos[p.formato]) p.formato = 'A4'; p.margem = Object.assign({ topo: 15, direita: 15, baixo: 15, esquerda: 15 }, p.margem); if (!m.layout.paginas.length) m.layout.paginas.push({ elementos: [] });
    this._e = { m, pag: 0, sel: null, mudou: !!novo, avisado: false, volta: [], frente: [], foto: JSON.stringify(m.layout), zoom: 0, cel: null };
    this._q('doc-tit').textContent = m.id ? 'Editar modelo' : 'Novo modelo'; this._msg('');
    this._q('doc-acoes').innerHTML = '<button class="cdt-b" id="doc-desf" title="Desfazer (Ctrl+Z)" aria-label="Desfazer">↶</button> <button class="cdt-b" id="doc-ref" title="Refazer (Ctrl+Y)" aria-label="Refazer">↷</button> <button class="cdt-b" id="doc-prev">👁 Prévia em PDF</button> <button class="cdt-b cdt-pri" id="doc-gravar">💾 Gravar</button> <button class="cdt-b" id="doc-voltar">← Lista</button> ';
    this._q('doc-corpo').innerHTML = '<div class="doc-ed"><div class="doc-p" id="doc-esq"></div><div class="doc-meio" id="doc-meio" tabindex="0" aria-label="Folha do documento"></div><div class="doc-p" id="doc-dir"></div></div>';
    this._q('doc-desf').onclick = () => this._desfazer(); this._q('doc-ref').onclick = () => this._desfazer(true); this._q('doc-prev').onclick = () => this._previa(0); this._q('doc-gravar').onclick = ev => this._gravar(ev.currentTarget); this._q('doc-voltar').onclick = () => this._sair(() => this._recarregar(''));
    this._q('doc-meio').onkeydown = ev => this._tecla(ev); this._q('doc-meio').onpointerdown = ev => { if (ev.target === ev.currentTarget || ev.target.classList.contains('doc-pag')) this._seleciona(null); };
    this._tudo();
  },
  _tudo() { this._esquerda(); this._folha(); this._direita(); },
  /** registra a mudança para desfazer; as seguidas no mesmo campo contam como uma */
  _mudou(chave) {
    const e = this._e, f = JSON.stringify(e.m.layout); e.mudou = true; e.avisado = false; if (f === e.foto) return;
    if (!chave || chave !== e.chave) { e.volta.push(e.foto); if (e.volta.length > 60) e.volta.shift(); } e.chave = chave || null; e.frente = []; e.foto = f;
  },
  _desfazer(refaz) {
    const e = this._e, de = refaz ? e.frente : e.volta, para = refaz ? e.volta : e.frente; if (!de.length) return; para.push(e.foto); e.foto = de.pop(); e.m.layout = JSON.parse(e.foto); e.chave = null; e.mudou = true;
    e.pag = Math.min(e.pag, e.m.layout.paginas.length - 1); if (e.sel != null && !this._els()[e.sel]) e.sel = null; this._tudo();
  },
  _seleciona(i) { this._e.sel = i; this._e.cel = null; this._e.chave = null; this._esquerda(); this._folha(); this._direita(); const n = this._q('doc-pag').querySelector('.doc-el.sel'); if (n) n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); },
  _incluir(o) { this._els().push(o); this._mudou(); this._seleciona(this._els().length - 1); this._q('doc-meio').focus(); },
  NOMES: { texto: 'Texto', imagem: 'Imagem', tabela: 'Tabela', linha: 'Linha', retangulo: 'Retângulo', mapa: 'Mapa da feição' },
  _rot(e) { return this.NOMES[e.tipo] + (e.tipo === 'texto' ? ': ' + String(e.texto || '').replace(/\s+/g, ' ').slice(0, 40) : ''); },
  _novoEl(t) {
    const g = this._e.m.layout.pagina.margem, W = this._med()[0], x = g.esquerda, y = g.topo, l = Math.max(10, Math.min(80, W - g.esquerda - g.direita));
    return { texto: () => ({ tipo: 'texto', x, y, l, a: 8, texto: 'Texto', tamanho: 11 }), tabela: () => ({ tipo: 'tabela', x, y, l, a: 21, tamanho: 9, cabecalho: true, colunas: [{ largura: 1 }, { largura: 1 }], linhas: [['Campo', 'Valor'], ['', ''], ['', '']] }), linha: () => ({ tipo: 'linha', x, y: y + 5, l, a: 0, espessura: 0.3 }),
      retangulo: () => ({ tipo: 'retangulo', x, y, l, a: 20, borda: 0.3 }), mapa: () => ({ tipo: 'mapa', x, y, l, a: Math.min(60, l), escala: 'auto', borda: 0.2 }), imagem: () => ({ tipo: 'imagem', x, y, l: 30, a: 30, imagem: this._d.imagens.length ? this._d.imagens[0].id : null, ajuste: 'conter' }) }[t]();
  },
  _esquerda() {
    const e = this._e, m = e.m, E = x => this.esc(x), n = m.layout.paginas.length, el = this._q('doc-esq');
    el.innerHTML = '<b>Incluir</b><div class="doc-lin">' + Object.keys(this.NOMES).map(t => '<button class="cdt-b" data-novo="' + t + '">' + this.NOMES[t] + '</button>').join('') + '</div><b>Página</b><div class="doc-lin"><button class="cdt-b" id="doc-pant" aria-label="Página anterior"' + (e.pag ? '' : ' disabled') + '>‹</button><span id="doc-pn">' + (e.pag + 1) + ' de ' + n + '</span><button class="cdt-b" id="doc-pseg" aria-label="Próxima página"' + (e.pag < n - 1 ? '' : ' disabled') + '>›</button><button class="cdt-b" id="doc-pmais"' + (n < this._d.max.paginas ? '' : ' disabled') + '>+ Página</button><button class="cdt-b" id="doc-ptira"' + (n > 1 ? '' : ' disabled') + '>Tirar página</button></div>' +
      '<label>Na tela<select id="doc-zoom">' + this._op([[0, 'Largura'], [2, '50%'], [3, '80%'], [3.78, '100%'], [5.67, '150%'], [7.56, '200%']], e.zoom) + '</select></label><b>Elementos</b><div class="cdt-nota">Do fundo para a frente.</div><div class="doc-els">' + this._els().map((x, i) => '<button class="cdt-b' + (i === e.sel ? ' on' : '') + '" data-i="' + i + '" aria-pressed="' + (i === e.sel) + '">' + (i + 1) + '. ' + E(this._rot(x)) + '</button>').join('') + '</div>';
    el.querySelectorAll('[data-novo]').forEach(b => { b.onclick = () => { if (this._els().length >= this._d.max.elementos) return this._msg('A página já tem ' + this._d.max.elementos + ' elementos.', true); if (b.dataset.novo === 'imagem' && !this._d.imagens.length) return this._pedeImagem(id => this._incluir(Object.assign(this._novoEl('imagem'), { imagem: id }))); this._incluir(this._novoEl(b.dataset.novo)); }; });
    el.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => this._seleciona(+b.dataset.i); }); const ir = p => { e.pag = p; this._seleciona(null); };
    this._q('doc-pant').onclick = () => ir(e.pag - 1); this._q('doc-pseg').onclick = () => ir(e.pag + 1); this._q('doc-pmais').onclick = () => { m.layout.paginas.splice(e.pag + 1, 0, { elementos: [] }); this._mudou(); ir(e.pag + 1); }; this._q('doc-ptira').onclick = () => { m.layout.paginas.splice(e.pag, 1); this._mudou(); ir(Math.max(0, e.pag - 1)); };
    this._q('doc-zoom').onchange = ev => { e.zoom = +ev.target.value; this._folha(); };
  },

  /* ── a folha ─────────────────────────────────────────────────────────── */
  _folha() {
    const e = this._e, meio = this._q('doc-meio'), [W, H] = this._med(), p = e.m.layout.pagina, k = e.k = e.zoom || Math.max(1.2, (meio.clientWidth - 34) / W), g = p.margem, topo = meio.scrollTop, esq = meio.scrollLeft;
    const f = document.createElement('div'); f.className = 'doc-pag'; f.id = 'doc-pag'; f.style.cssText = 'width:' + W * k + 'px;height:' + H * k + 'px;background:' + (p.fundo || '#fff');
    this._els().forEach((x, i) => f.appendChild(this._desenha(x, i, k)));
    const mg = document.createElement('div'); mg.className = 'doc-marg'; mg.style.cssText = 'left:' + g.esquerda * k + 'px;top:' + g.topo * k + 'px;right:' + g.direita * k + 'px;bottom:' + g.baixo * k + 'px'; f.appendChild(mg); meio.replaceChildren(f); meio.scrollTop = topo; meio.scrollLeft = esq;
  },
  _FAM: { sans: "'Liberation Sans',Arial,Helvetica,sans-serif", serifa: "'Liberation Serif','Times New Roman',serif", mono: "'Liberation Mono','Courier New',monospace" },
  _rgba(c, o) { return c ? 'rgba(' + [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16)).join(',') + ',' + (o == null ? 1 : o) + ')' : 'transparent'; },
  _caixa(s, x, k) { if (x.fundo) s.background = this._rgba(x.fundo, 1); if (x.borda) s.border = Math.max(1, x.borda * k) + 'px solid ' + (x.borda_cor || '#000000'); if (x.raio) s.borderRadius = x.raio * k + 'px'; if (x.padding) s.padding = x.padding * k + 'px'; if (x.sombra) s.boxShadow = k + 'px ' + k + 'px ' + 2 * k + 'px rgba(0,0,0,.35)'; if (x.opacidade != null) s.opacity = x.opacidade; },
  _desenha(x, i, k) {
    const d = document.createElement('div'), n = document.createElement('div'), s = n.style, A = { esquerda: 'left', centro: 'center', direita: 'right', justificado: 'justify' }, sel = i === this._e.sel; d.className = 'doc-el' + (sel ? ' sel' : ''); d.dataset.el = i; d.tabIndex = 0; d.setAttribute('role', 'button'); d.setAttribute('aria-label', this._rot(x)); n.className = 'doc-dentro';
    this._poe(d, x, k); this._caixa(s, x, k); s.color = x.cor || '#000000';
    if (x.tipo === 'texto') { Object.assign(s, { fontFamily: this._FAM[x.fonte || 'sans'], fontSize: (x.tamanho || 11) * this.PT * k + 'px', lineHeight: x.entrelinha || 1.15, fontWeight: x.negrito ? 700 : 400, fontStyle: x.italico ? 'italic' : 'normal', textDecoration: x.sublinhado ? 'underline' : 'none', textAlign: A[x.alinhamento] || 'left', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', justifyContent: { meio: 'center', base: 'flex-end' }[x.vertical] || 'flex-start' }); const t = document.createElement('div'); t.textContent = x.texto || ''; n.appendChild(t); }
    else if (x.tipo === 'imagem') { const im = this._d.imagens.find(z => z.id === x.imagem); if (im && im.url) { const g = document.createElement('img'); g.src = im.url; g.alt = im.nome; g.draggable = false; g.style.cssText = 'width:100%;height:100%;object-fit:' + ({ cobrir: 'cover', esticar: 'fill' }[x.ajuste] || 'contain'); n.appendChild(g); } else { n.textContent = 'Escolha a imagem'; s.background = '#f4e6d8'; } }
    else if (x.tipo === 'linha') { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), l = document.createElementNS(v.namespaceURI, 'line'), w = x.l * k, a = x.a * k; v.setAttribute('width', Math.max(1, w)); v.setAttribute('height', Math.max(1, a)); v.style.overflow = 'visible'; Object.entries({ x1: 0, y1: x.sobe ? a : 0, x2: w, y2: x.sobe ? 0 : a, stroke: x.cor || '#000000', 'stroke-width': Math.max(1, (x.espessura || 0.3) * k), 'stroke-dasharray': x.tracejada ? 3 * k + ' ' + 2 * k : 'none' }).forEach(([q, z]) => l.setAttribute(q, z)); v.appendChild(l); n.appendChild(v); s.overflow = 'visible'; d.style.overflow = 'visible'; }
    else if (x.tipo === 'mapa') { s.background = x.fundo || 'repeating-linear-gradient(45deg,#eef2f0 0 8px,#e2e8e5 8px 16px)'; s.alignItems = s.justifyContent = 'center'; s.color = '#345'; s.fontSize = '12px'; s.textAlign = 'center'; n.textContent = 'Mapa da feição · ' + (!x.escala || x.escala === 'auto' ? 'escala automática' : 'escala 1:' + Number(x.escala).toLocaleString('pt-BR')); }
    else if (x.tipo === 'tabela') {
      const t = document.createElement('table'), soma = x.colunas.reduce((a, c) => a + (c.largura || 1), 0), gr = x.grade == null ? 0.2 : x.grade; t.style.cssText = 'border-collapse:collapse;width:100%;table-layout:fixed;font-family:' + this._FAM[x.fonte || 'sans'] + ';font-size:' + (x.tamanho || 9) * this.PT * k + 'px;line-height:1.15';
      x.linhas.forEach((r, j) => { const tr = t.insertRow(); r.forEach((c, q) => { const td = tr.insertCell(), cb = x.cabecalho && !j; if (!j) td.style.width = 100 * (x.colunas[q].largura || 1) / soma + '%'; td.style.cssText += ';padding:' + (x.celula == null ? 1 : x.celula) * k + 'px;border:' + (gr ? Math.max(1, gr * k) + 'px solid ' + (x.grade_cor || '#888888') : '0') + ';text-align:' + A[x.colunas[q].alinhamento || 'esquerda'] + ';overflow-wrap:anywhere;vertical-align:top;' + (cb ? 'font-weight:700;background:' + (x.cabecalho_fundo || '#e8ecea') + ';color:' + (x.cabecalho_cor || '#000000') : x.zebra && (j - (x.cabecalho ? 1 : 0)) % 2 ? 'background:' + x.zebra : ''); td.textContent = c; }); }); n.appendChild(t);
    }
    d.appendChild(n);
    if (sel) [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]].forEach(([h, v]) => { const a = document.createElement('span'); a.className = 'doc-al'; a.dataset.h = h; a.dataset.v = v; a.style.cssText = 'left:calc(' + h * 100 + '% - 5px);top:calc(' + v * 100 + '% - 5px);cursor:' + (h === 0.5 ? 'ns' : v === 0.5 ? 'ew' : h === v ? 'nwse' : 'nesw') + '-resize'; d.appendChild(a); });
    d.onpointerdown = ev => this._pega(ev, i); d.ondblclick = () => { const t = this._q('doc-texto'); if (t) t.focus(); }; d.onfocus = () => { if (this._e.sel !== i && !this._e.arrasta) { this._seleciona(i); const z = this._q('doc-pag').querySelector('[data-el="' + i + '"]'); if (z) z.focus(); } }; return d;
  },
  _poe(d, x, k) { d.style.left = x.x * k + 'px'; d.style.top = x.y * k + 'px'; d.style.width = Math.max(x.l * k, x.tipo === 'linha' ? 6 : 1) + 'px'; d.style.height = Math.max(x.a * k, x.tipo === 'linha' ? 6 : 1) + 'px'; },
  /** posição e tamanho dentro da folha, em passos de 1 mm (livre: 0,1 mm); encosta nas margens a menos de 1,5 mm */
  _ajusta(x, novo, livre) {
    const [W, H] = this._med(), g = this._e.m.layout.pagina.margem, min = x.tipo === 'linha' ? 0 : 1, R = v => Math.round(v * (livre ? 10 : 1)) / (livre ? 10 : 1), im = (v, alvos) => { if (!livre) for (const a of alvos) if (Math.abs(v - a) <= 1.5) return a; return R(v); };
    const c = (v, a, b) => Math.min(Math.max(v, a), b), D2 = v => Math.round(v * 100) / 100; let { x: X, y: Y, l, a } = Object.assign({ x: x.x, y: x.y, l: x.l, a: x.a }, novo);
    if (novo.l == null && novo.a == null) { X = im(X, [g.esquerda, W - g.direita - l]); Y = im(Y, [g.topo, H - g.baixo - a]); X = c(X, 0, Math.max(0, W - l)); Y = c(Y, 0, Math.max(0, H - a)); }
    else { let d = X + l, b = Y + a; X = c(im(X, [g.esquerda]), 0, W); Y = c(im(Y, [g.topo]), 0, H); d = c(im(d, [W - g.direita]), 0, W); b = c(im(b, [H - g.baixo]), 0, H); if (novo.fixaD) { X = Math.min(X, x.x + x.l - min); d = x.x + x.l; } if (novo.fixaB) { Y = Math.min(Y, x.y + x.a - min); b = x.y + x.a; } l = Math.max(min, d - X); a = Math.max(min, b - Y); }
    Object.assign(x, { x: D2(X), y: D2(Y), l: D2(l), a: D2(a) });
  },
  _pega(ev, i) {
    if (ev.button) return; ev.stopPropagation(); ev.preventDefault(); const e = this._e, h = ev.target.closest('.doc-al'); if (e.sel !== i) this._seleciona(i);
    const x = this._atual(), k = e.k, ini = { x: x.x, y: x.y, l: x.l, a: x.a }, px = ev.clientX, py = ev.clientY, no = this._q('doc-pag').querySelector('[data-el="' + i + '"]'), H = h && +h.dataset.h, V = h && +h.dataset.v; e.arrasta = true; no.focus({ preventScroll: true });
    const move = m => {
      const dx = (m.clientX - px) / k, dy = (m.clientY - py) / k; Object.assign(x, ini); if (!dx && !dy) return;
      if (!h) this._ajusta(x, { x: ini.x + dx, y: ini.y + dy }, m.altKey); else { const n = { x: ini.x, y: ini.y, l: ini.l, a: ini.a }; if (H === 0) { n.x += dx; n.l -= dx; n.fixaD = true; } if (H === 1) n.l += dx; if (V === 0) { n.y += dy; n.a -= dy; n.fixaB = true; } if (V === 1) n.a += dy; this._ajusta(x, n, m.altKey); }
      this._poe(no, x, k); this._medidasNaTela(x);
    };
    const fim = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', fim); window.removeEventListener('pointercancel', fim); if (this._e !== e) return; e.arrasta = false; if (JSON.stringify(e.m.layout) !== e.foto) { this._mudou(); this._folha(); this._direita(); this._foca(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', fim); window.addEventListener('pointercancel', fim);
  },
  _foca() { const e = this._e, z = e.sel == null ? null : this._q('doc-pag').querySelector('[data-el="' + e.sel + '"]'); (z || this._q('doc-meio')).focus({ preventScroll: true }); },
  _medidasNaTela(x) { ['x', 'y', 'l', 'a'].forEach(c => { const i = this._q('doc-dir').querySelector('[data-c="' + c + '"]'); if (i) i.value = x[c]; }); },
  _tecla(ev) {
    const e = this._e, x = this._atual(), c = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase(); if (c && k === 'z') { ev.preventDefault(); this._desfazer(ev.shiftKey); return this._foca(); } if (c && k === 'y') { ev.preventDefault(); this._desfazer(true); return this._foca(); }
    if (!x) return; const s = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    if (s) { ev.preventDefault(); const p = ev.shiftKey ? 5 : ev.altKey ? 0.1 : 1, [W, H] = this._med(); x.x = Math.round(Math.min(Math.max(x.x + s[0] * p, 0), W - x.l) * 100) / 100; x.y = Math.round(Math.min(Math.max(x.y + s[1] * p, 0), H - x.a) * 100) / 100; this._mudou('seta ' + e.sel); this._folha(); this._medidasNaTela(x); this._foca(); }
    else if (k === 'delete' || k === 'backspace') { ev.preventDefault(); this._tirar(); } else if (c && k === 'd') { ev.preventDefault(); this._duplicar(); } else if (k === 'escape') { ev.preventDefault(); this._seleciona(null); this._foca(); }
  },
  _tirar() { this._els().splice(this._e.sel, 1); this._mudou(); this._seleciona(null); this._foca(); },
  _duplicar() { if (this._els().length >= this._d.max.elementos) return this._msg('A página já tem ' + this._d.max.elementos + ' elementos.', true); const x = JSON.parse(JSON.stringify(this._atual())), [W, H] = this._med(); x.x = Math.min(x.x + 5, Math.max(0, W - x.l)); x.y = Math.min(x.y + 5, Math.max(0, H - x.a)); this._incluir(x); },
  _nivel(d) { const l = this._els(), i = this._e.sel, j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; this._mudou(); this._seleciona(j); },

  /* ── propriedades ────────────────────────────────────────────────────── */
  _campo(o, c, rot, tipo, k) {
    const v = o[c] == null ? (k && k.padrao != null ? k.padrao : '') : o[c], E = x => this.esc(x);
    if (tipo === 'sn') return '<label class="c"><input type="checkbox" data-c="' + c + '"' + (v ? ' checked' : '') + '> ' + rot + '</label>'; if (tipo === 'lista') return '<label>' + rot + '<select data-c="' + c + '">' + this._op(k.op, v) + '</select></label>';
    if (tipo === 'cor') return '<label>' + rot + '<span><input type="color" data-c="' + c + '" value="' + E(v || k && k.se || '#ffffff') + '"' + (k && k.nada && !v ? ' disabled' : '') + '>' + (k && k.nada ? ' <input type="checkbox" data-sem="' + c + '" aria-label="' + rot + ': usar"' + (v ? ' checked' : '') + '>' : '') + '</span></label>';
    return '<label>' + rot + '<input type="number" data-c="' + c + '" step="' + (k && k.passo || 1) + '" min="' + (k && k.min || 0) + '" max="' + (k && k.max || 1000) + '" value="' + E(v) + '"></label>';
  },
  _variavel(alvo) {
    const c = this._cam(this._e.m.camada), pub = this._e.m.publico, cs = (c ? c.campos : []).map(k => [k.campo, k.nome + (pub && !k.publico ? ' (fechado ao público)' : '')]);
    return '<div class="doc-lin"><select data-var="' + alvo + '" aria-label="Campo a inserir"><option value="">Inserir campo…</option><optgroup label="Campos da camada">' + this._op(cs, null) + '</optgroup><optgroup label="Valores do sistema">' + this._op(Object.entries(this._d.especiais), null) + '</optgroup></select><select data-fmt="' + alvo + '" aria-label="Formato do campo">' + this._op([['', 'como está'], ['|numero:2', 'número, 2 casas'], ['|numero:0', 'número inteiro'], ['|data', 'data'], ['|maiusculas', 'MAIÚSCULAS'], ['|minusculas', 'minúsculas']], '') + '</select></div>';
  },
  _direita() {
    const e = this._e, m = e.m, x = this._atual(), el = this._q('doc-dir'), E = v => this.esc(v), F = (c, r, t, k) => this._campo(x, c, r, t, k), mm = { passo: 0.5 };
    if (!x) {
      const p = m.layout.pagina; el.innerHTML = '<b>Modelo</b><label>Camada<select id="doc-cam">' + (this._cam(m.camada) ? '' : '<option value="' + E(m.camada) + '" selected>' + E(this._nomeCam(m.camada)) + '</option>') + this._opCam(m.camada) + '</select></label><label>Nome<input type="text" id="doc-nome" maxlength="80" value="' + E(m.nome) + '"></label><label>Texto do botão<input type="text" id="doc-botao" maxlength="40" placeholder="o nome do modelo" value="' + E(m.botao) + '"></label><label class="c"><input type="checkbox" id="doc-ativo"' + (m.ativo ? ' checked' : '') + '> Ativo</label><label class="c"><input type="checkbox" id="doc-publico"' + (m.publico ? ' checked' : '') + '> Também na consulta pública</label><label>Campo vazio<input type="text" id="doc-vaziot" maxlength="40" value="' + E(m.layout.vazio == null ? '—' : m.layout.vazio) + '"></label>' +
        '<b>Página</b>' + this._campo(p, 'formato', 'Formato', 'lista', { op: Object.entries(this._d.formatos).map(([k, v]) => [k, { carta: 'Carta', oficio: 'Ofício' }[k] || k].map((t, i) => (i ? t + ' (' + v.join(' × ').replace(/\./g, ',') + ' mm)' : t))) }) + this._campo(p, 'orientacao', 'Orientação', 'lista', { op: [['retrato', 'Retrato'], ['paisagem', 'Paisagem']] }) + this._campo(p, 'fundo', 'Fundo', 'cor') + '<details open><summary>Margens (mm)</summary>' + [['topo', 'Em cima'], ['direita', 'Direita'], ['baixo', 'Embaixo'], ['esquerda', 'Esquerda']].map(([k, t]) => this._campo(p.margem, k, t, 'n', { max: 100 }).replace('data-c=', 'data-mg=')).join('') + '</details><div class="cdt-nota">Clique num elemento da folha para editar. Setas movem 1 mm; com Shift, 5 mm. Ctrl+D duplica e Delete tira.</div>';
      const liga = (id, f) => { const i = this._q(id); i.oninput = () => { f(i); e.mudou = true; e.avisado = false; }; }; liga('doc-nome', i => { m.nome = i.value; }); liga('doc-botao', i => { m.botao = i.value; }); liga('doc-ativo', i => { m.ativo = i.checked; }); liga('doc-publico', i => { m.publico = i.checked; }); liga('doc-cam', i => { m.camada = i.value; }); this._q('doc-vaziot').oninput = ev => { m.layout.vazio = ev.target.value; this._mudou('vazio'); };
      el.querySelectorAll('[data-c]').forEach(i => { i.onchange = () => { p[i.dataset.c] = i.value; this._mudou(); this._folha(); }; }); el.querySelectorAll('[data-mg]').forEach(i => { i.oninput = () => { p.margem[i.dataset.mg] = i.value === '' ? 0 : +i.value; this._mudou('margem ' + i.dataset.mg); this._folha(); }; }); return;
    }
    const letra = F('fonte', 'Letra', 'lista', { op: Object.entries(this._d.fontes), padrao: 'sans' }) + F('tamanho', 'Tamanho (pt)', 'n', { min: 5, max: 96, passo: 0.5, padrao: x.tipo === 'tabela' ? 9 : 11 }) + F('cor', 'Cor da letra', 'cor', { se: '#000000' }), al = [['esquerda', 'Esquerda'], ['centro', 'Centro'], ['direita', 'Direita']];
    let h = '<b>' + this.NOMES[x.tipo] + '</b><div class="doc-lin"><button class="cdt-b" id="doc-dup">Duplicar</button><button class="cdt-b" id="doc-frente" title="Um nível para a frente">Frente</button><button class="cdt-b" id="doc-tras" title="Um nível para trás">Trás</button><button class="cdt-b" id="doc-tirar">Tirar</button></div>';
    if (x.tipo === 'texto') h += '<textarea data-c="texto" id="doc-texto" maxlength="' + this._d.max.texto + '" aria-label="Texto">' + E(x.texto) + '</textarea>' + this._variavel('texto') + letra + F('alinhamento', 'Alinhamento', 'lista', { op: al.concat([['justificado', 'Justificado']]), padrao: 'esquerda' }) + F('vertical', 'Na altura', 'lista', { op: [['topo', 'Em cima'], ['meio', 'No meio'], ['base', 'Embaixo']], padrao: 'topo' }) + F('entrelinha', 'Entrelinha', 'n', { min: 0.8, max: 3, passo: 0.05, padrao: 1.15 }) + F('negrito', 'Negrito', 'sn') + F('italico', 'Itálico', 'sn') + F('sublinhado', 'Sublinhado', 'sn');
    if (x.tipo === 'imagem') h += '<div id="doc-imgs">' + this._d.imagens.map(i => '<div class="doc-img"><button type="button" data-img="' + i.id + '" title="' + E(i.nome) + '" aria-pressed="' + (i.id === x.imagem) + '" style="padding:2px;border:2px solid ' + (i.id === x.imagem ? '#1769aa' : 'transparent') + ';background:none;cursor:pointer"><img src="' + E(i.url || '') + '" alt="' + E(i.nome) + '"></button><br>' + E(i.nome.slice(0, 14)) + '<br><button type="button" data-imgx="' + i.id + '" class="cdt-b" aria-label="Excluir a imagem ' + E(i.nome) + '">Excluir</button></div>').join('') + '</div><button class="cdt-b" id="doc-imgn">⬆ Enviar imagem (PNG ou JPEG, até 2 MB)</button>' + F('ajuste', 'Ajuste', 'lista', { op: [['conter', 'Inteira, na proporção'], ['cobrir', 'Preencher, cortando'], ['esticar', 'Esticar']], padrao: 'conter' });
    if (x.tipo === 'mapa') h += '<label>Escala 1:<input type="number" id="doc-esc" min="50" max="1000000" placeholder="automática" value="' + (x.escala && x.escala !== 'auto' ? E(x.escala) : '') + '"></label>' + F('cor', 'Cor da feição', 'cor', { se: '#c62828', padrao: '#c62828' }) + [['vizinhas', 'Feições vizinhas'], ['vias', 'Logradouros com o nome'], ['norte', 'Seta do norte'], ['barra', 'Escala gráfica e datum']].map(([c, t]) => F(c, t, 'sn', { padrao: true })).join('');
    if (x.tipo === 'linha') h += F('cor', 'Cor', 'cor', { se: '#000000' }) + F('espessura', 'Espessura (mm)', 'n', { min: 0.05, max: 5, passo: 0.05, padrao: 0.3 }) + F('tracejada', 'Tracejada', 'sn') + F('sobe', 'Inclinar para cima', 'sn');
    if (x.tipo === 'tabela') h += '<div class="cdt-nota">Clique na célula e escreva ou insira um campo.</div><div style="overflow:auto;max-height:260px"><table class="doc-cel"><tbody>' + x.linhas.map((r, j) => '<tr>' + r.map((c, q) => '<td><input type="text" data-j="' + j + '" data-q="' + q + '" maxlength="' + this._d.max.celula + '" aria-label="Linha ' + (j + 1) + ', coluna ' + (q + 1) + '" value="' + E(c) + '"></td>').join('') + '<td><button type="button" class="cdt-b" data-ltira="' + j + '" aria-label="Tirar a linha ' + (j + 1) + '"' + (x.linhas.length > 1 ? '' : ' disabled') + '>×</button></td></tr>').join('') + '</tbody></table></div>' + this._variavel('celula') +
      '<div class="doc-lin"><button class="cdt-b" id="doc-lmais">+ Linha</button><button class="cdt-b" id="doc-cmais">+ Coluna</button><button class="cdt-b" id="doc-cmenos"' + (x.colunas.length > 1 ? '' : ' disabled') + '>− Coluna</button><button class="cdt-b" id="doc-ltodos" title="Uma linha para cada campo da camada">Todos os campos</button></div><details><summary>Colunas</summary>' + x.colunas.map((c, q) => '<div class="doc-lin">Coluna ' + (q + 1) + ' <input type="number" data-cl="' + q + '" min="0.1" max="100" step="0.1" style="width:64px" aria-label="Largura relativa da coluna ' + (q + 1) + '" value="' + (c.largura || 1) + '"><select data-ca="' + q + '" aria-label="Alinhamento da coluna ' + (q + 1) + '">' + this._op(al, c.alinhamento || 'esquerda') + '</select></div>').join('') + '</details>' +
      letra + F('cabecalho', 'A primeira linha é o cabeçalho', 'sn') + F('cabecalho_fundo', 'Fundo do cabeçalho', 'cor', { se: '#e8ecea' }) + F('cabecalho_cor', 'Letra do cabeçalho', 'cor', { se: '#000000' }) + F('zebra', 'Linhas alternadas', 'cor', { nada: true, se: '#f6f8f7' }) + F('grade', 'Grade (mm)', 'n', { max: 2, passo: 0.1, padrao: 0.2 }) + F('grade_cor', 'Cor da grade', 'cor', { se: '#888888' }) + F('celula', 'Espaço da célula (mm)', 'n', { max: 10, passo: 0.5, padrao: 1 });
    h += '<details open><summary>Posição e tamanho (mm)</summary>' + F('x', 'Da esquerda', 'n', mm) + F('y', 'De cima', 'n', mm) + F('l', 'Largura', 'n', mm) + F('a', 'Altura', 'n', mm) + '</details>';
    if (x.tipo !== 'linha') h += '<details' + (x.tipo === 'retangulo' ? ' open' : '') + '><summary>Fundo, borda e efeitos</summary>' + F('fundo', 'Fundo', 'cor', { nada: true }) + F('borda', 'Borda (mm)', 'n', { max: 5, passo: 0.1, padrao: 0 }) + F('borda_cor', 'Cor da borda', 'cor', { se: '#000000' }) + F('raio', 'Cantos redondos (mm)', 'n', { max: 50, passo: 0.5, padrao: 0 }) + (x.tipo === 'retangulo' ? '' : F('padding', 'Espaço interno (mm)', 'n', { max: 50, passo: 0.5, padrao: 0 })) + F('sombra', 'Sombra', 'sn') + F('opacidade', 'Opacidade (0 a 1)', 'n', { max: 1, passo: 0.05, padrao: 1 }) + '</details>'; else h += F('opacidade', 'Opacidade (0 a 1)', 'n', { max: 1, passo: 0.05, padrao: 1 });
    el.innerHTML = h; this._ligar(el, x);
  },
  _ligar(el, x) {
    const e = this._e, um = (id, f) => { const b = this._q(id); if (b) b.onclick = f; }, muda = c => { this._mudou(c + ' ' + e.sel); this._folha(); }, refaz = () => { this._mudou(); this._folha(); this._direita(); };
    um('doc-dup', () => this._duplicar()); um('doc-frente', () => this._nivel(1)); um('doc-tras', () => this._nivel(-1)); um('doc-tirar', () => this._tirar());
    el.querySelectorAll('[data-c]').forEach(i => { i.oninput = () => { const c = i.dataset.c; if (i.type === 'checkbox') x[c] = i.checked; else if (i.type === 'number') { if (i.value === '') return; x[c] = +i.value; } else x[c] = i.value; muda(c); if (c === 'texto') { const b = this._q('doc-esq').querySelector('[data-i="' + e.sel + '"]'); if (b) b.textContent = (e.sel + 1) + '. ' + this._rot(x); } }; });
    el.querySelectorAll('[data-sem]').forEach(i => { i.onchange = () => { const c = el.querySelector('[data-c="' + i.dataset.sem + '"]'); c.disabled = !i.checked; x[i.dataset.sem] = i.checked ? c.value : null; muda(i.dataset.sem); }; });
    el.querySelectorAll('[data-var]').forEach(s => { s.onchange = () => {
      if (!s.value) return; const v = '{{' + s.value + el.querySelector('[data-fmt]').value + '}}'; s.value = ''; const cel = s.dataset.var === 'celula', alvo = cel ? el.querySelector('[data-j="' + (e.cel ? e.cel[0] : 0) + '"][data-q="' + (e.cel ? e.cel[1] : 0) + '"]') : this._q('doc-texto'); if (!alvo) return;
      const a = alvo.selectionStart == null || !alvo.dataset.tocado ? alvo.value.length : alvo.selectionStart, b = alvo.dataset.tocado ? alvo.selectionEnd : a; alvo.value = alvo.value.slice(0, a) + v + alvo.value.slice(b); alvo.focus(); alvo.dataset.tocado = '1'; alvo.setSelectionRange(a + v.length, a + v.length); alvo.dispatchEvent(new Event('input'));
    }; }); const tx = this._q('doc-texto'); if (tx) tx.onfocus = tx.onselect = () => { tx.dataset.tocado = '1'; };
    if (x.tipo === 'mapa') this._q('doc-esc').oninput = ev => { x.escala = ev.target.value === '' ? 'auto' : +ev.target.value; muda('escala'); };
    if (x.tipo === 'imagem') { el.querySelectorAll('[data-img]').forEach(b => { b.onclick = () => { x.imagem = +b.dataset.img; refaz(); }; }); um('doc-imgn', () => this._pedeImagem(id => { x.imagem = id; refaz(); })); el.querySelectorAll('[data-imgx]').forEach(b => { b.onclick = async () => { if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Confirmar'; return; } const id = +b.dataset.imgx; try { await this._req('DELETE', '/imagem/' + id); this._d.imagens = this._d.imagens.filter(i => i.id !== id); this._msg('Imagem excluída.'); if (this._e === e) { this._folha(); this._direita(); } } catch (er) { this._msg(er.message, true); } }; }); }
    if (x.tipo !== 'tabela') return;
    el.querySelectorAll('[data-j]').forEach(i => { i.onfocus = () => { e.cel = [+i.dataset.j, +i.dataset.q]; i.dataset.tocado = '1'; }; i.oninput = () => { x.linhas[+i.dataset.j][+i.dataset.q] = i.value; muda('cel ' + i.dataset.j + ' ' + i.dataset.q); }; });
    el.querySelectorAll('[data-ltira]').forEach(b => { b.onclick = () => { x.linhas.splice(+b.dataset.ltira, 1); e.cel = null; refaz(); }; }); el.querySelectorAll('[data-cl]').forEach(i => { i.oninput = () => { if (+i.value > 0) { x.colunas[+i.dataset.cl].largura = +i.value; muda('larg ' + i.dataset.cl); } }; }); el.querySelectorAll('[data-ca]').forEach(i => { i.onchange = () => { x.colunas[+i.dataset.ca].alinhamento = i.value; muda('al ' + i.dataset.ca); }; });
    um('doc-lmais', () => { if (x.linhas.length >= this._d.max.linhas) return this._msg('A tabela tem até ' + this._d.max.linhas + ' linhas.', true); x.linhas.push(x.colunas.map(() => '')); refaz(); }); um('doc-cmais', () => { if (x.colunas.length >= this._d.max.colunas) return this._msg('A tabela tem até ' + this._d.max.colunas + ' colunas.', true); x.colunas.push({ largura: 1 }); x.linhas.forEach(r => r.push('')); refaz(); }); um('doc-cmenos', () => { x.colunas.pop(); x.linhas.forEach(r => r.pop()); e.cel = null; refaz(); });
    um('doc-ltodos', () => { const c = this._cam(e.m.camada); if (!c) return; if (x.colunas.length < 2) { x.colunas.push({ largura: 1 }); x.linhas.forEach(r => r.push('')); } const cab = x.cabecalho ? [x.linhas[0]] : []; x.linhas = cab.concat(c.campos.slice(0, this._d.max.linhas - cab.length).map(k => x.colunas.map((_, q) => (q === 0 ? k.nome.slice(0, 200) : q === 1 ? '{{' + k.campo + '}}' : '')))); e.cel = null; refaz(); });
  },
  /** escolhe um arquivo, envia e devolve o id da imagem */
  _pedeImagem(feito) {
    const i = document.createElement('input'), e = this._e; i.type = 'file'; i.id = 'doc-imgarq'; i.accept = 'image/png,image/jpeg'; i.style.display = 'none'; const velho = this._q('doc-imgarq'); if (velho) velho.remove(); this._q('doc-modal').appendChild(i);
    i.onchange = async () => { const a = i.files[0]; i.remove(); if (!a) return; this._msg('Enviando a imagem…'); try { const f = new FormData(); f.append('arquivo', a); const r = await this._req('POST', '/imagens', f); this._d.imagens.push(r); this._msg('Imagem enviada.'); if (this._e === e) feito(r.id); } catch (er) { this._msg(er.message, true); } }; i.click();
  },

  /* ── prévia e gravação ───────────────────────────────────────────────── */
  async _previa(apos) {
    const e = this._e, b = this._q('doc-prev'); b.disabled = true; this._msg('Gerando a prévia…'); let j;
    try { j = await this._req('POST', '/previa', { camada: e.m.camada, nome: e.m.nome.trim().length > 1 ? e.m.nome : undefined, layout: e.m.layout, apos }); } catch (er) { if (this._e === e) { b.disabled = false; this._msg('Prévia: ' + er.message, true); } return; }
    if (this._e !== e) return; b.disabled = false; this._msg(''); const velho = this._q('doc-previa'); if (velho) velho.fim();
    const u = URL.createObjectURL(this._pdf(j)), d = document.createElement('div'); d.id = 'doc-previa'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Prévia do documento'); d.fim = () => { URL.revokeObjectURL(u); d.remove(); };
    d.innerHTML = '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>Prévia com a feição nº ' + this.esc(j.feicao_id) + '</b><span style="flex:1"></span><button class="cdt-b" id="doc-pvo">Outra feição</button><button class="cdt-b" id="doc-pvb">⬇ Baixar</button><button class="cdt-b" id="doc-pvf">Fechar prévia</button></div>' + (j.avisos.length ? '<div class="cdt-aviso" id="doc-pva">' + j.avisos.map(a => this.esc(a)).join('<br>') + '</div>' : '') + '<iframe title="Prévia em PDF" src="' + u + '"></iframe>';
    document.body.appendChild(d); this._q('doc-pvf').onclick = () => { d.fim(); b.focus(); }; this._q('doc-pvb').onclick = () => this._baixar(this._pdf(j), j.nome); this._q('doc-pvo').onclick = ev => { ev.currentTarget.disabled = true; this._previa(j.feicao_id).then(() => { const o = this._q('doc-pvo'); if (o) o.disabled = false; }); }; d.onkeydown = ev => { if (ev.key === 'Escape') { d.fim(); b.focus(); } }; this._q('doc-pvf').focus();
  },
  async _gravar(b) {
    const e = this._e, m = e.m; if (m.nome.trim().length < 2) { this._seleciona(null); this._q('doc-nome').focus(); return this._msg('Informe o nome do modelo.', true); }
    b.disabled = true; const foto = JSON.stringify([m.nome, m.botao, m.ativo, m.publico, m.camada, m.layout]);
    try {
      const r = await this._req(m.id ? 'PUT' : 'POST', m.id ? '/modelo/' + m.id : '/modelos', { camada: m.camada, nome: m.nome, botao: m.botao, ativo: m.ativo, publico: m.publico, versao: m.versao, layout: m.layout }); this._cache = {};
      Object.assign(m, { id: r.id, versao: r.versao }); if (this._e !== e) return; if (JSON.stringify([m.nome, m.botao, m.ativo, m.publico, m.camada, m.layout]) === foto) { e.mudou = false; e.avisado = false; } this._q('doc-tit').textContent = 'Editar modelo'; this._msg('Modelo gravado.');
    } catch (er) { if (this._e === e) this._msg(er.message, true); }
    b.disabled = false;
  },
};

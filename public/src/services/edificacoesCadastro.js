/* SGA — Edificações (unidades imobiliárias) do cadastro
 *
 *  • Camada no mapa (a partir do zoom 17), pintada pela situação: regular, em regularização, irregular ou sem situação.
 *  • Ficha da edificação: dados da unidade, medidas (área de projeção e perímetro no plano UTM; área construída
 *    estimada = projeção × pavimentos), lote e quadra onde está, BIC da edificação, anexos, histórico;
 *    para o administrador: corrigir dados e excluir, sempre com motivo.
 *  • Carta de notificação da edificação irregular, montada na hora e enviada para a impressão (salvar como PDF).
 *  • Lista das edificações do município, por situação, para gestão e emissão das notificações.
 *  • Na ficha do lote: as edificações que estão dentro dele.
 * A edificação é desenhada no editor ("Editar / desenhar") sobre a imagem de satélite ou a ortofoto e gravada pela
 * camada "Edificações". A ligação com o lote é pela posição: pertence ao lote que contém o seu ponto interno.
 */
const EdificacoesCadastro = {
  ZMIN: 17,
  // situação: cor + ícone + rótulo (nunca só a cor); a irregular também tem contorno tracejado
  SIT: {
    regular:          { rot: 'Regular',           cor: '#0aac23', ic: '✔' },
    em_regularizacao: { rot: 'Em regularização',  cor: '#fbb315', ic: '◔' },
    irregular:        { rot: 'Irregular',         cor: '#dc3c3d', ic: '⚠', traco: '6 4' },
    '':               { rot: 'Sem situação',      cor: '#6b7280', ic: '○' },
  },
  CAMPOS: [['unidade', 'Número da unidade', 40], ['inscricao', 'Inscrição imobiliária', 40], ['cadastro', 'Cadastro imobiliário', 40], ['face_quadra', 'Face de quadra', 40], ['numero_predial', 'Número predial', 20]],
  _cam: null, _ligada: false, _ctrl: null, _t: null, _f: null,

  _C() { return window.CadastroMapa; },
  _m() { return this._C() && this._C()._map; },
  habilitado() { const C = this._C(); return !!(C && C._resumo && C._resumo.edificacoes != null); },
  _sit(s) { return this.SIT[s || ''] || this.SIT['']; },
  _chip(s) { const x = this._sit(s); return '<span class="ed-chip" style="border-color:' + x.cor + '"><i style="background:' + x.cor + '"></i>' + x.ic + ' ' + x.rot + '</span>'; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(C._API + '/api/cadastro/' + C._ibge + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : r.status === 403 ? ((j && j.erro) || 'Seu perfil neste município não permite esta alteração.') : (j && j.erro) || ('erro ' + r.status)); e.status = r.status; throw e; }
    return j;
  },
  _css() {
    if (document.getElementById('ed-css')) return;
    const st = document.createElement('style'); st.id = 'ed-css';
    st.textContent = '.ed-chip{display:inline-flex;align-items:center;gap:5px;border:1px solid #999;border-radius:10px;padding:1px 8px;font-size:11.5px;color:#222;background:#fff;white-space:nowrap}.ed-chip i{display:inline-block;width:9px;height:9px;border-radius:2px}' +
      '.ed-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:6px 12px;margin:8px 0;padding:10px;background:#f4f6f5;border:1px solid #d5dbd8;border-radius:6px}.ed-form label{display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:#444}' +
      '.ed-form input,.ed-form select,.ed-form textarea{font:inherit;padding:4px 6px;border:1px solid #bbb;border-radius:4px}.ed-form .ed-larga{grid-column:1/-1}.ed-msg{min-height:15px;font-size:12px;color:#555;margin:4px 0}.ed-msg.erro{color:#b23b00}' +
      '.ed-lista{border-collapse:collapse;width:100%;font-size:12px}.ed-lista th{background:#f3f5f4;text-align:left;padding:4px 6px;white-space:nowrap;position:sticky;top:0}.ed-lista td{padding:3px 6px;border-bottom:1px solid #eee;font-variant-numeric:tabular-nums}.ed-lista tr.ed-l{cursor:pointer}.ed-lista tr.ed-l:hover td{background:#f4f8fd}' +
      '.ed-linha{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #eee;cursor:pointer;font-size:12px}.ed-linha:hover{background:#f4f8fd}';
    document.head.appendChild(st);
  },

  /* ── camada no mapa ────────────────────────────────────────────────────── */
  toggle(forcar) {
    const C = this._C(), m = this._m(), b = document.getElementById('cad-edif'); if (!m) return;
    if (!this.habilitado()) return C._status('As edificações ainda não foram habilitadas neste ambiente.', true);
    if (!C._logado()) return C._status('Entre com seu usuário para ver o cadastro.', true);
    const ligar = forcar == null ? !this._ligada : !!forcar;
    if (!this._cam) {
      this._cam = L.geoJSON(null, {
        style: f => { const x = this._sit(f.properties.situacao); return { color: '#1f2a26', weight: 1.5, dashArray: x.traco || null, fillColor: x.cor, fillOpacity: 0.55 }; },
        onEachFeature: (f, l) => {
          l.on('click', e => { if (C._captura) return; L.DomEvent.stopPropagation(e); this.abrir(f.properties.id); });
          l.bindTooltip(() => C.esc('Edificação' + (f.properties.unidade ? ' ' + f.properties.unidade : '') + ' · ' + this._sit(f.properties.situacao).rot), { sticky: true });
        },
      });
      m.on('moveend', () => { if (this._ligada) { clearTimeout(this._t); this._t = setTimeout(() => this._carregar(), 250); } });
    }
    this._ligada = ligar; if (b) b.className = ligar ? 'layer-btn on-blue' : 'layer-btn';
    if (ligar) { if (!m.hasLayer(this._cam)) this._cam.addTo(m); this._caixa = null; this._carregar(); }
    else { if (this._ctrl) this._ctrl.abort(); m.removeLayer(this._cam); this._cam.clearLayers(); this._caixa = null; }
    if (C._modoTiles) C._sincTiles();                       // modo de blocos vetoriais (F005): a camada entra nos blocos
  },
  async _carregar() {
    const C = this._C(), m = this._m(); if (!this._ligada) return;
    if (C._modoTiles) { this._cam.clearLayers(); this._caixa = null; return; }   // desenhada pelos blocos vetoriais
    if (m.getZoom() < this.ZMIN) { this._cam.clearLayers(); this._caixa = null; return C._status('Edificações: aproxime o mapa (zoom ' + this.ZMIN + ' ou mais).' + C._dicaTiles('edificacoes')); }
    const b = m.getBounds().pad(0.15);
    if (this._caixa && this._caixa.contains(m.getBounds())) return;
    if (this._ctrl) this._ctrl.abort(); const ctrl = this._ctrl = new AbortController();
    try {
      const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/camada/edificacoes?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(7)).join(','), { headers: C._cab(), signal: ctrl.signal });
      if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.erro) || ('erro ' + r.status)); }
      const g = await r.json(); if (ctrl.signal.aborted) return;
      this._cam.clearLayers(); this._cam.addData(g); this._cam.bringToFront(); this._caixa = b;
      C._status(g.features.length + (g.features.length === 1 ? ' edificação' : ' edificações') + ' na tela' + (g.truncado ? ' (limite atingido: aproxime para ver todas)' : '') + '.');
    } catch (e) { if (e.name !== 'AbortError') C._status('Edificações: ' + e.message, true); }
  },
  recarregar() { this._caixa = null; const C = this._C(); if (C && C._modoTiles) return C._recarregarTiles(); if (this._ligada) this._carregar(); },
  /** depois de gravar pelo editor: liga a camada e relê o resumo (a contagem mudou) */
  aposGravar() { if (this.habilitado() && !this._ligada) this.toggle(true); else this.recarregar(); },

  /* ── ficha ─────────────────────────────────────────────────────────────── */
  _janela(titulo, barra) {
    this._css(); const C = this._C();
    let d = document.getElementById('ed-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'ed-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>' + C.esc(titulo) + '</b><span style="flex:1"></span>' + (barra || '') + '<button class="cdt-b" id="ed-fechar">Fechar</button></div><div class="cdt-folha" id="ed-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#ed-fechar').onclick = () => d.remove();
    return d;
  },
  async abrir(id, aviso) {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c);
    const d = this._janela('Edificação nº ' + id), folha = d.querySelector('#ed-folha');
    let f, adm;
    try { [f, adm] = await Promise.all([this._req('GET', '/edificacao/' + id), C._pode('edicao:edificacoes')]); }
    catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    this._f = f;
    const linha = (r, v) => '<tr><th>' + r + '</th><td>' + (v == null || v === '' ? '—' : v) + '</td></tr>';
    folha.innerHTML = '<style>' + C._cssDoc() + '</style><div class="doc">' +
      '<h2 style="margin-top:0">Edificação nº ' + f.id + (f.unidade ? ' · unidade ' + E(f.unidade) : '') + ' &nbsp;' + this._chip(f.situacao) + '</h2>' +
      '<table class="id">' + this.CAMPOS.map(c => linha(c[1], E(f[c[0]]))).join('') + linha('Pavimentos', E(f.pavimentos || '1')) + linha('Observação', E(f.observacao)) +
        linha('Lote', f.lote ? E(f.lote.cod_lote || ('id ' + f.lote.id)) + (f.lote.inscricao ? ' · inscrição ' + E(f.lote.inscricao) : '') + ' <button class="cdt-b" id="ed-lote" style="margin-left:6px">Abrir ficha do lote</button>' : '<b>fora de qualquer lote do cadastro</b>') +
        linha('Quadra', f.quadra ? E(f.quadra.nome) : null) + this._linhaSecao(f, linha) +
        linha('Área de projeção', '<b>' + N(f.area_projecao_m2, 2) + ' m²</b> (medida do contorno desenhado)') + linha('Perímetro', N(f.perimetro_m, 2) + ' m') +
        linha('Área construída estimada', N(f.area_construida_estimada_m2, 2) + ' m² (projeção × ' + E(f.pavimentos || '1') + ' pavimento' + ((f.pavimentos || '1') === '1' ? '' : 's') + ')') +
        (f.area_fora_do_lote_m2 > 0.5 ? linha('Fora do lote', '<span style="color:#8f2f00"><b>' + N(f.area_fora_do_lote_m2, 2) + ' m²</b> do contorno ficam fora do lote</span>') : '') + '</table>' +
      '<div class="cdt-nota">Medidas no plano UTM ' + E(f.src.fuso) + ' (SIRGAS 2000, EPSG:' + f.src.epsg + '). A área vem do contorno vetorizado sobre a imagem e está sujeita a conferência em campo.' + (f.origem ? ' Origem: ' + E(f.origem) + '.' : '') + '</div>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="ed-zoom">🔍 Ver no mapa</button>' + (f.lote && window.CroquiLocalizacao ? '<button class="cdt-b" id="ed-croqui" title="Croqui de localização do lote com os dados desta unidade">🗺 Croqui</button>' : '') + '<button class="cdt-b" id="ed-hist">🕘 Histórico</button>' +
        (f.situacao === 'irregular' ? '<button class="cdt-b cdt-pri" id="ed-carta">📄 Carta de notificação</button>' : '') +
        (adm ? '<button class="cdt-b" id="ed-corrigir">✎ Corrigir dados</button><button class="cdt-b" id="ed-excluir">🗑 Excluir</button>' : '') + '</div>' +
      '<div id="ed-docs"></div><div class="ed-msg" id="ed-msg">' + E(aviso || '') + '</div><div id="ed-adm"></div><div id="ed-unid"></div><div id="ed-bic"></div><div id="ed-anexos"></div></div>';
    const g = i => folha.querySelector('#' + i), msg = (t, erro) => { const m = g('ed-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); };
    if (g('ed-lote')) g('ed-lote').onclick = () => { d.remove(); C.abrirLote(f.lote.id); };
    g('ed-zoom').onclick = () => { d.remove(); this._irPara(f); };
    if (g('ed-croqui')) g('ed-croqui').onclick = () => { d.remove(); CroquiLocalizacao.abrir(f.lote.id, { edificacao: f.id }); };
    g('ed-hist').onclick = () => { d.remove(); C.abrirHistorico({ camada: 'edificacoes', id: f.id }); };
    if (g('ed-carta')) g('ed-carta').onclick = () => this.abrirCarta(f);
    if (g('ed-corrigir')) g('ed-corrigir').onclick = () => this._formCorrigir(g('ed-adm'), f, msg);
    if (g('ed-excluir')) g('ed-excluir').onclick = () => this._formExcluir(g('ed-adm'), f, msg, d);
    if (window.DocumentosModelos) DocumentosModelos.naFeicao(g('ed-docs'), 'cad:edificacoes', f.id);
    if (window.Mapa3D) Mapa3D.naEdificacao(g('ed-unid'), f);
    if (window.BicCadastro && BicCadastro.naEdificacao) BicCadastro.naEdificacao(g('ed-bic'), f.id);
    if (window.AnexosCadastro) AnexosCadastro.naFeicao(g('ed-anexos'), 'edificacoes', f.id);
    folha.querySelectorAll('[data-secao]').forEach(b => { b.onclick = () => { d.remove(); if (window.TerritoriosCadastro) TerritoriosCadastro.abrirEntidade('secoes', +b.dataset.secao, true); }; });
  },
  /** seção (face de quadra) ligada pelo código digitado em "Face de quadra"; sem código, a sugerida pela maior testada do lote */
  _linhaSecao(f, linha) {
    const C = this._C(), E = x => C.esc(x), desc = x => E(x.codigo) + (x.logradouro ? ' · ' + E(x.logradouro) : '') + (x.valor_m2 != null ? ' · R$ ' + C.num(x.valor_m2, 2) + '/m²' : '');
    if (f.secao && f.secao.id) return linha('Seção (face de quadra)', desc(f.secao) + ' <button class="cdt-b" data-secao="' + f.secao.id + '" style="margin-left:6px">Abrir seção</button>');
    if (f.secao && f.secao.repetida) return linha('Seção (face de quadra)', '<span style="color:#8f2f00">há mais de uma seção com o código ' + E(f.secao.codigo) + '</span>');
    if (f.secao && f.secao.encontrada === false) return linha('Seção (face de quadra)', '<span style="color:#8f2f00">nenhuma seção com o código ' + E(f.secao.codigo) + '</span>');
    if (f.secao_sugerida) return linha('Seção (face de quadra)', '<i>sem código na edificação</i>; sugerida pela testada do lote: ' + desc(f.secao_sugerida) + ' (' + C.num(f.secao_sugerida.testada_m, 2) + ' m) <button class="cdt-b" data-secao="' + f.secao_sugerida.id + '" style="margin-left:6px">Abrir seção</button>');
    return '';
  },
  _irPara(f) {
    const m = this._m(); if (!this._ligada) this.toggle(true);
    const b = L.geoJSON(f.geometria).getBounds(); m.fitBounds(b.pad(1.5), { maxZoom: 20, animate: false });
    if (this._dest) m.removeLayer(this._dest);
    this._dest = L.geoJSON(f.geometria, { style: { color: '#111', weight: 3, fill: false }, interactive: false }).addTo(m);
    setTimeout(() => { if (this._dest) { m.removeLayer(this._dest); this._dest = null; } }, 6000);
  },
  _formCorrigir(cx, f, msg) {
    const E = x => this._C().esc(x);
    if (cx.dataset.modo === 'corrigir') { cx.innerHTML = ''; cx.dataset.modo = ''; return; }
    cx.dataset.modo = 'corrigir';
    cx.innerHTML = '<div class="ed-form"><div class="cdt-nota ed-larga" style="margin:0">Informe o motivo: cada mudança grava sozinha com ele e entra no histórico.</div>' +
      '<label class="ed-larga">Motivo da alteração *<input type="text" id="edf-motivo" maxlength="300" placeholder="ex.: vistoria de campo de 19/12"></label>' +
      this.CAMPOS.map(c => '<label>' + c[1] + '<input type="text" data-k="' + c[0] + '" maxlength="' + c[2] + '" value="' + E(f[c[0]] || '') + '"></label>').join('') +
      '<label>Situação<select data-k="situacao">' + ['irregular', 'em_regularizacao', 'regular', ''].map(s => '<option value="' + s + '"' + ((f.situacao || '') === s ? ' selected' : '') + '>' + (s ? this.SIT[s].rot : 'Não informada') + '</option>').join('') + '</select></label>' +
      '<label>Pavimentos<input type="number" data-k="pavimentos" min="1" max="99" step="1" value="' + E(f.pavimentos || '1') + '"></label>' +
      '<label class="ed-larga">Observação<input type="text" data-k="observacao" maxlength="300" value="' + E(f.observacao || '') + '"></label>' +
      '<div class="cdt-acoes ed-larga"><button class="cdt-b cdt-pri" id="edf-ok">Gravar</button><button class="cdt-b" id="edf-nao">Cancelar</button></div></div>';
    // F008: com o motivo, cada mudança grava sozinha e entra no histórico; Concluir grava o que faltar e mostra a ficha atualizada
    const props = () => { const p = {}; cx.querySelectorAll('[data-k]').forEach(i => { p[i.dataset.k] = i.value.trim(); }); return p; };
    const atualizada = async gravou => { if (!gravou) { cx.innerHTML = ''; cx.dataset.modo = ''; msg(''); return; } this.recarregar(); await this.abrir(f.id, 'Dados gravados.'); };
    SalvamentoAutomatico.edicaoComMotivo({
      raiz: cx, ok: cx.querySelector('#edf-ok'), nao: cx.querySelector('#edf-nao'), motivo: cx.querySelector('#edf-motivo'), props,
      validar: p => (/^[1-9][0-9]?$/.test(p.pavimentos) ? null : 'Pavimentos: de 1 a 99.'),
      salvar: dd => this._req('PUT', '/feicao/edificacoes/' + f.id, dd),
      concluir: async gravou => { if (!gravou) { msg('Nada foi alterado.', true); return false; } return atualizada(true); },
      fechar: atualizada,
    });
  },
  _formExcluir(cx, f, msg, d) {
    if (cx.dataset.modo === 'excluir') { cx.innerHTML = ''; cx.dataset.modo = ''; return; }
    cx.dataset.modo = 'excluir';
    cx.innerHTML = '<div class="ed-form"><label class="ed-larga">Motivo da exclusão *<input type="text" id="edf-motivo" maxlength="300"></label>' +
      '<div class="cdt-nota ed-larga">A edificação sai do cadastro; o registro fica no histórico e pode ser restaurado.</div>' +
      '<div class="cdt-acoes ed-larga"><button class="cdt-b cdt-pri" id="edf-ok">Excluir edificação</button><button class="cdt-b" id="edf-nao">Cancelar</button></div></div>';
    cx.querySelector('#edf-nao').onclick = () => { cx.innerHTML = ''; cx.dataset.modo = ''; msg(''); };
    cx.querySelector('#edf-ok').onclick = async () => {
      const motivo = cx.querySelector('#edf-motivo').value.trim();
      if (motivo.length < 5) return msg('Informe o motivo da exclusão (pelo menos 5 caracteres).', true);
      const bt = cx.querySelector('#edf-ok'); bt.disabled = true;
      try { await this._req('DELETE', '/feicao/edificacoes/' + f.id, { motivo }); d.remove(); this.recarregar(); this._C()._status('Edificação nº ' + f.id + ' excluída; o registro está no histórico.'); }
      catch (e) { bt.disabled = false; msg(e.message, true); }
    };
  },

  /* ── na ficha do lote ──────────────────────────────────────────────────── */
  async naFichaDoLote(el, loteId) {
    if (!el || !this.habilitado()) return; this._css();
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c);
    let r; try { r = await this._req('GET', '/lote/' + loteId + '/edificacoes'); } catch (e) { el.innerHTML = e.status === 503 ? '' : '<div class="cdt-nota">Edificações: ' + E(e.message) + '</div>'; return; }
    if (!el.isConnected) return;
    const t = r.totais;
    el.innerHTML = '<details class="bc-bloco" id="ed-no-lote"' + (r.edificacoes.length ? ' open' : '') + '><summary><b>🏠 Edificações</b> (' + t.quantidade + ')</summary>' +
      (r.edificacoes.length ? r.edificacoes.map(x => '<div class="ed-linha" data-ed="' + x.id + '"><span>' + (x.unidade ? 'Unidade ' + E(x.unidade) : 'Edificação nº ' + x.id) + (x.numero_predial ? ' · nº ' + E(x.numero_predial) : '') + ' · ' + N(x.area_projecao_m2, 2) + ' m²</span>' + this._chip(x.situacao) + '</div>').join('') +
          '<div class="cdt-nota">Área de projeção somada: ' + N(t.area_projecao_m2, 2) + ' m²' + (t.area_irregular_m2 > 0 ? ' · área construída irregular estimada: <b>' + N(t.area_irregular_m2, 2) + ' m²</b>' : '') + '</div>'
        : '<div class="cdt-nota">Nenhuma edificação registrada neste lote. Para registrar, desenhe o contorno em “Editar / desenhar” e grave na camada Edificações.</div>') + '</details>';
    el.onclick = ev => { const l = ev.target.closest('[data-ed]'); if (l) this.abrir(Number(l.dataset.ed)); };
  },

  /* ── lista para gestão e notificações ──────────────────────────────────── */
  async abrirGestao(sit) {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c);
    if (!this.habilitado()) return C._status('As edificações ainda não foram habilitadas neste ambiente.', true);
    const d = this._janela('Edificações do município'), folha = d.querySelector('#ed-folha');
    sit = sit == null ? 'irregular' : sit;
    let r; try { r = await this._req('GET', '/edificacoes' + (sit ? '?situacao=' + sit : '')); } catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const tot = r.por_situacao, total = Object.values(tot).reduce((a, b) => a + b, 0);
    const ops = [['', 'Todas (' + total + ')'], ['irregular', 'Irregulares (' + (tot.irregular || 0) + ')'], ['em_regularizacao', 'Em regularização (' + (tot.em_regularizacao || 0) + ')'], ['regular', 'Regulares (' + (tot.regular || 0) + ')'], ['sem_situacao', 'Sem situação (' + (tot.sem_situacao || 0) + ')']];
    folha.innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px"><label style="font-size:12px">Mostrar <select id="ed-filtro">' + ops.map(o => '<option value="' + o[0] + '"' + (o[0] === sit ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
      '<button class="cdt-b" id="ed-csv">⬇ CSV</button><span class="cdt-nota" style="margin:0">Clique numa linha para abrir a ficha' + (sit === 'irregular' ? ' e emitir a carta de notificação' : '') + '.</span></div>' +
      (r.edificacoes.length ? '<table class="ed-lista"><thead><tr><th>Nº</th><th>Lote</th><th>Unidade</th><th>Inscrição</th><th>Nº predial</th><th>Situação</th><th>Pav.</th><th>Projeção (m²)</th><th>Construída est. (m²)</th></tr></thead><tbody>' +
          r.edificacoes.map(x => '<tr class="ed-l" data-ed="' + x.id + '"><td>' + x.id + '</td><td>' + (x.lote ? E(x.lote.cod_lote || ('id ' + x.lote.id)) : '<span style="color:#8f2f00">fora de lote</span>') + '</td><td>' + E(x.unidade || '—') + '</td><td>' + E(x.inscricao || '—') + '</td><td>' + E(x.numero_predial || '—') + '</td><td>' + this._chip(x.situacao) + '</td><td>' + E(x.pavimentos || '1') + '</td><td>' + N(x.area_projecao_m2, 2) + '</td><td>' + N(x.area_construida_estimada_m2, 2) + '</td></tr>').join('') + '</tbody></table>' +
          (r.cortado ? '<div class="cdt-nota">Lista limitada às 500 mais recentes.</div>' : '')
        : '<div class="cdt-nota">Nenhuma edificação nesta situação.</div>');
    folha.querySelector('#ed-filtro').onchange = e => this.abrirGestao(e.target.value);
    folha.querySelectorAll('tr[data-ed]').forEach(tr => { tr.onclick = () => this.abrir(Number(tr.dataset.ed)); });
    folha.querySelector('#ed-csv').onclick = () => {
      const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"', f2 = v => Number(v).toFixed(2).replace('.', ',');
      const txt = '\ufeff' + ['id;lote;inscricao_lote;unidade;inscricao;cadastro;numero_predial;situacao;pavimentos;area_projecao_m2;area_construida_estimada_m2;latitude;longitude']
        .concat(r.edificacoes.map(x => [x.id, q(x.lote && x.lote.cod_lote), q(x.lote && x.lote.inscricao), q(x.unidade), q(x.inscricao), q(x.cadastro), q(x.numero_predial), q(x.situacao), x.pavimentos || 1, f2(x.area_projecao_m2), f2(x.area_construida_estimada_m2), x.lat.toFixed(7).replace('.', ','), x.lon.toFixed(7).replace('.', ',')].join(';'))).join('\r\n') + '\r\n';
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = 'edificacoes.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'edificações (CSV)');
    };
  },

  /* ── carta de notificação ──────────────────────────────────────────────── */
  _croqui(f, lote) {
    // esboço: contorno do lote e da edificação, em escala única, com a correção de cos(latitude) na longitude
    const aneis = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => p[0]);
    const k = Math.cos(f.lat * Math.PI / 180), P = q => [q[0] * k, -q[1]];
    const todos = (lote ? aneis(lote) : []).concat(aneis(f.geometria)).flat().map(P);
    const xs = todos.map(p => p[0]), ys = todos.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1e-9, h = Math.max(...ys) - y0 || 1e-9;
    const W = 360, H = 240, e = Math.min((W - 30) / w, (H - 30) / h), ox = (W - w * e) / 2, oy = (H - h * e) / 2;
    const d = an => an.map((q, i) => { const p = P(q); return (i ? 'L' : 'M') + (ox + (p[0] - x0) * e).toFixed(1) + ' ' + (oy + (p[1] - y0) * e).toFixed(1); }).join(' ') + ' Z';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Esboço do lote com a edificação notificada">' +
      (lote ? aneis(lote).map(an => '<path d="' + d(an) + '" fill="#f4f4f4" stroke="#333" stroke-width="1.2"/>').join('') : '') +
      aneis(f.geometria).map(an => '<path d="' + d(an) + '" fill="#bbb" stroke="#000" stroke-width="1.4" stroke-dasharray="5 3"/>').join('') + '</svg>';
  },
  async abrirCarta(f) {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c);
    const d = this._janela('Carta de notificação — edificação nº ' + f.id, '<label style="font-size:12px">Prazo <input type="number" id="ed-prazo" min="1" max="365" value="30" style="width:60px"> dias</label><button class="cdt-b cdt-pri" id="ed-imprimir">🖨 Imprimir / salvar em PDF</button>');
    const folha = d.querySelector('#ed-folha');
    // contorno do lote (para o esboço) e, se o usuário tem acesso a dados pessoais, o proprietário
    let lote = null, pessoa = null;
    try { const p = await this._req('GET', '/edificacao/' + f.id + '/pessoas'), t = ((p && p.itens) || []).filter(x => !x.unidade_id); pessoa = t.find(x => x.papel === 'proprietario') || t[0] || null; } catch (_) {}          // o da edificação vem antes do dono do lote
    if (f.lote) {
      try { lote = (await this._req('GET', '/lote/' + f.lote.id)).geometria; } catch (_) {}
      if (!pessoa) try { const p = await this._req('GET', '/lote/' + f.lote.id + '/pessoas'); if (p && !p.restrito && p.itens && p.itens.length) pessoa = p.itens.find(x => x.papel === 'proprietario') || p.itens[0]; } catch (_) {}
    }
    const mun = (f.municipio && f.municipio.nome) || '', hoje = new Date(), pav = f.pavimentos || '1';
    const montar = () => {
      const prazo = Math.min(365, Math.max(1, parseInt((d.querySelector('#ed-prazo') || {}).value, 10) || 30));
      const fund = (folha.querySelector('#ed-fund') || {}).value, dest = (folha.querySelector('#ed-dest') || {}).value, ender = (folha.querySelector('#ed-ender') || {}).value;
      return '<div class="doc"><p style="text-align:center;margin:0;font-size:13px"><b>' + (mun ? 'PREFEITURA MUNICIPAL DE ' + E(mun.toUpperCase()) + (f.municipio.uf ? ' — ' + E(f.municipio.uf) : '') : 'PREFEITURA MUNICIPAL') + '</b></p>' +
        '<h1 style="margin-top:10px">NOTIFICAÇÃO DE EDIFICAÇÃO IRREGULAR</h1>' +
        '<p style="text-align:right;margin:0 0 10px">Notificação nº ' + f.id + '/' + hoje.getFullYear() + ' · ' + E(hoje.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })) + '</p>' +
        '<table class="id"><tr><th>Destinatário</th><td>' + (dest ? E(dest) : '&nbsp;') + '</td></tr><tr><th>Endereço</th><td>' + (ender ? E(ender) : '&nbsp;') + '</td></tr></table>' +
        '<h2>Imóvel</h2><table class="id">' +
          '<tr><th>Lote</th><td>' + (f.lote ? E(f.lote.cod_lote || ('id ' + f.lote.id)) : '—') + '</td><th>Quadra</th><td>' + (f.quadra ? E(f.quadra.nome) : '—') + '</td></tr>' +
          '<tr><th>Inscrição do lote</th><td>' + (f.lote && f.lote.inscricao ? E(f.lote.inscricao) : '—') + '</td><th>Número predial</th><td>' + E(f.numero_predial || '—') + '</td></tr>' +
          '<tr><th>Unidade</th><td>' + E(f.unidade || '—') + '</td><th>Inscrição da unidade</th><td>' + E(f.inscricao || '—') + '</td></tr></table>' +
        '<h2>Constatação</h2><p class="txt">Em levantamento realizado pelo Município sobre imagem aérea, foi identificada, no imóvel acima, edificação com área de projeção de <b>' + N(f.area_projecao_m2, 2) + ' m²</b>' +
          (pav !== '1' ? ', com ' + E(pav) + ' pavimentos (área construída estimada de <b>' + N(f.area_construida_estimada_m2, 2) + ' m²</b>)' : '') + ', registrada no cadastro imobiliário como <b>irregular</b>.' +
          (f.observacao ? ' Observação do cadastro: ' + E(f.observacao) + '.' : '') + '</p>' +
        '<div class="croqui bloco" style="margin:8px 0">' + this._croqui(f, lote) + '<div style="font-size:10px;color:#444">Esboço sem escala: contorno do lote (linha contínua) e da edificação notificada (tracejado). Coordenadas do ponto interno: ' + N(f.lat, 6) + ', ' + N(f.lon, 6) + ' (SIRGAS 2000).</div></div>' +
        '<h2>Notificação</h2><p class="txt">Fica o(a) proprietário(a) ou responsável pelo imóvel <b>NOTIFICADO(A)</b> a comparecer ao setor competente da Prefeitura, no prazo de <b>' + prazo + ' dias</b> contados do recebimento desta, para regularizar a edificação ou apresentar os documentos que comprovem a sua regularidade.</p>' +
        (fund ? '<p class="txt" style="margin-top:6px"><b>Fundamento legal:</b> ' + E(fund) + '</p>' : '') +
        '<div class="ass bloco"><div style="display:flex;justify-content:space-around;gap:30px;margin-top:40px"><div style="flex:1;border-top:1px solid #000;padding-top:3px">Fiscal responsável</div><div style="flex:1;border-top:1px solid #000;padding-top:3px">Recebido em ____/____/______ — assinatura</div></div></div>' +
        '<div class="rod">Área medida por vetorização sobre imagem aérea, no plano UTM ' + E(f.src.fuso) + ' (SIRGAS 2000), sujeita a conferência em campo. Emitida pelo SGA em ' + E(hoje.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + '.</div></div>';
    };
    const desenhar = () => { folha.querySelector('#ed-carta-doc').innerHTML = montar(); };
    folha.innerHTML = '<style>' + C._cssDoc() + '</style>' +
      '<div class="ed-form" id="ed-carta-campos"><label>Destinatário (proprietário ou responsável)<input type="text" id="ed-dest" maxlength="200" value="' + E(pessoa ? pessoa.nome : '') + '"></label>' +
        '<label>Endereço para entrega<input type="text" id="ed-ender" maxlength="300" value="' + E(pessoa && pessoa.endereco ? pessoa.endereco : '') + '"></label>' +
        '<label class="ed-larga">Fundamento legal (artigo e lei municipal; se ficar em branco, não sai na carta)<input type="text" id="ed-fund" maxlength="400" placeholder="preencha conforme a legislação do município"></label>' +
        '<div class="cdt-nota ed-larga" style="margin:0">' + (pessoa ? '🔒 Destinatário trazido do cadastro de proprietários (dado pessoal; a consulta ficou registrada).' : 'Destinatário em branco: preencha aqui, ou ligue o proprietário ao lote (só o administrador e os técnicos responsáveis veem dados pessoais).') + ' O texto e o prazo podem ser ajustados antes de imprimir.</div></div>' +
      '<div id="ed-carta-doc"></div>';
    desenhar();
    folha.querySelectorAll('#ed-carta-campos input').forEach(i => { i.oninput = desenhar; });
    d.querySelector('#ed-prazo').oninput = desenhar;
    d.querySelector('#ed-imprimir').onclick = () => {
      const antigo = document.getElementById('cad-print'); if (antigo) antigo.remove();
      const fr = document.createElement('iframe'); fr.id = 'cad-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr);
      const doc = fr.contentWindow.document; doc.open();
      doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Notificação de edificação irregular nº ' + f.id + '</title><style>@page{size:A4;margin:18mm 16mm}body{margin:0}' + C._cssDoc() + '</style></head><body>' + montar() + '</body></html>');
      doc.close();
      setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'carta de notificação da edificação ' + f.id);
    };
  },
};
window.EdificacoesCadastro = EdificacoesCadastro;

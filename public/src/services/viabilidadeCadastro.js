/* SGA — Zoneamento e consulta de viabilidade
 *
 *  • Camada de zoneamento no mapa (a partir do zoom 12): cada zona com a sua sigla escrita sobre o polígono e legenda;
 *    clicar na sigla (ou na linha da legenda) abre a zona. O polígono em si não recebe clique.
 *  • Zonas e regras: lista das zonas do município; para cada sigla, os parâmetros urbanísticos e a tabela de atividades
 *    (CNAE) que o administrador cadastra conforme a lei municipal. O sistema não traz parâmetro nenhum de fábrica.
 *  • Tipo da via (F161): o administrador diz de que campo do logradouro ele sai (arterial, coletora, local…) e, em cada zona, os parâmetros que mudam para
 *    cada tipo; na consulta vale o da via mais próxima do lote.
 *  • Consulta de viabilidade de um lote (clicando no mapa ou pela ficha do lote): edificação (limites pelos parâmetros
 *    da zona e conferência com as edificações cadastradas), parcelamento ou desmembramento (quantos lotes cabem pela
 *    área e pela testada mínimas) e atividades econômicas pela CNAE.
 *  • Consulta prévia: o mesmo resultado em documento, enviado para a impressão (salvar como PDF). Ao imprimir, o servidor refaz a consulta, guarda o
 *    resultado e dá a ela um número por ano (F164); “Emitidas” lista, procura e reabre cada uma como saiu, mesmo que a zona tenha mudado depois.
 * Os polígonos das zonas entram pelo editor ("Editar / desenhar" → Gravar no cadastro → camada Zoneamento), desenhados
 * ou copiados de um arquivo importado. Parâmetro não cadastrado aparece como "não cadastrado" e não é avaliado.
 * A descrição de cada código vem da API pública da CNAE do IBGE (servicodados.ibge.gov.br), consultada pelo navegador.
 * Blocos vetoriais (F005): com o modo "Blocos vetoriais (MVT)" ligado, as zonas são desenhadas pelos blocos
 * (cadastroMapa.js), com as mesmas cores, a mesma legenda e a sigla clicável; o polígono segue sem tomar o clique.
 */
const ViabilidadeCadastro = {
  ZMIN: 12,
  CORES: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], OUTRA: '#6b7280',
  // situação: cor + ícone + rótulo (nunca só a cor)
  SIT: { atende: { rot: 'Atende', cor: '#0aac23', ic: '✔' }, nao_atende: { rot: 'Não atende', cor: '#dc3c3d', ic: '✖' }, sem_dado: { rot: 'Sem dado para conferir', cor: '#6b7280', ic: '○' },
         permitido: { rot: 'Permitido', cor: '#0aac23', ic: '✔' }, permissivel: { rot: 'Permissível', cor: '#fbb315', ic: '⚠' }, proibido: { rot: 'Proibido', cor: '#dc3c3d', ic: '✖' }, nao_previsto: { rot: 'Não previsto na tabela da zona', cor: '#6b7280', ic: '○' } },
  _cam: null, _ligada: false, _ctrl: null, _t: null, _caixa: null, _siglas: null, _leg: null, _cnae: {}, _S: null,

  _C() { return window.CadastroMapa; },
  _m() { return this._C() && this._C()._map; },
  habilitado() { const C = this._C(); return !!(C && C._resumo && C._resumo.zonas != null); },
  _chip(s) { const x = this.SIT[s] || this.SIT.sem_dado; return '<span class="vb-chip" style="border-color:' + x.cor + '"><i style="background:' + x.cor + '"></i>' + x.ic + ' ' + x.rot + '</span>'; },
  _fmtCnae(c) { c = String(c || ''); return c.length === 7 ? c.slice(0, 4) + '-' + c[4] + '/' + c.slice(5) : c.length === 5 ? c.slice(0, 4) + '-' + c[4] : c; },
  _un(p, v) { return this._C().num(v, Number.isInteger(v) ? 0 : 2) + (p.unidade ? (p.unidade === '%' ? '%' : ' ' + p.unidade) : ''); },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(C._API + '/api/cadastro/' + C._ibge + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : r.status === 403 ? 'Só o perfil administrador altera o zoneamento.' : (j && j.erro) || ('erro ' + r.status)); e.status = r.status; throw e; }
    return j;
  },
  _css() {
    if (document.getElementById('vb-css')) return;
    const st = document.createElement('style'); st.id = 'vb-css';
    st.textContent = '.vb-chip{display:inline-flex;align-items:center;gap:5px;border:1px solid #999;border-radius:10px;padding:1px 8px;font-size:11.5px;color:#222;background:#fff;white-space:nowrap}.vb-chip i{display:inline-block;width:9px;height:9px;border-radius:2px}' +
      '.vb-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:6px 12px;margin:8px 0;padding:10px;background:#f4f6f5;border:1px solid #d5dbd8;border-radius:6px}.vb-form label{display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:#444}' +
      '.vb-form input,.vb-form select,.vb-form textarea{font:inherit;padding:4px 6px;border:1px solid #bbb;border-radius:4px}.vb-form textarea{min-height:150px;font-family:Consolas,monospace;font-size:12px}.vb-form .vb-larga{grid-column:1/-1}' +
      '.vb-msg{min-height:15px;font-size:12px;color:#555;margin:4px 0}.vb-msg.erro{color:#b23b00}' +
      '.vb-lista{border-collapse:collapse;width:100%;font-size:12px}.vb-lista th{background:#f3f5f4;text-align:left;padding:4px 6px;white-space:nowrap}.vb-lista td{padding:3px 6px;border-bottom:1px solid #eee;font-variant-numeric:tabular-nums}.vb-lista tr.vb-l{cursor:pointer}.vb-lista tr.vb-l:hover td{background:#f4f8fd}' +
      '.vb-rot{background:rgba(255,255,255,.88)!important;border:1px solid #333!important;border-radius:3px!important;box-shadow:none!important;color:#111!important;font:700 11px/1.2 "Segoe UI",Arial,sans-serif!important;padding:1px 5px!important}.vb-rot:before{display:none!important}.vb-rot.leaflet-interactive{cursor:pointer}.vb-leg div[data-z]{cursor:pointer}.vb-leg div[data-z]:hover{text-decoration:underline}' +
      '.vb-leg{background:rgba(255,255,255,.94);border:1px solid #777;border-radius:6px;padding:6px 8px;font:11.5px/1.5 "Segoe UI",Arial,sans-serif;color:#111;max-height:210px;overflow:auto;max-width:230px}.vb-leg b{display:block;margin-bottom:2px}.vb-leg i{display:inline-block;width:11px;height:11px;border:1px solid #333;border-radius:2px;margin-right:5px;vertical-align:-1px}' +
      '.vb-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-bottom:10px;padding:8px 10px;background:#f4f6f5;border:1px solid #d5dbd8;border-radius:6px}.vb-barra label{display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:#444}.vb-barra input{font:inherit;padding:4px 6px;border:1px solid #bbb;border-radius:4px}.vb-op{padding:3px 6px;border-bottom:1px solid #e3e7e5;cursor:pointer;color:#111}.vb-op:hover{background:#e9f1fb}';
    document.head.appendChild(st);
  },
  _janela(titulo, barra) {
    this._css(); const C = this._C();
    let d = document.getElementById('vb-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'vb-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>' + C.esc(titulo) + '</b><span style="flex:1"></span>' + (barra || '') + '<button class="cdt-b" id="vb-fechar">Fechar</button></div><div class="cdt-folha" id="vb-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#vb-fechar').onclick = () => d.remove();
    return d;
  },
  _naoHabilitado() { this._C()._status('O zoneamento ainda não foi habilitado neste ambiente.', true); },

  /* ── camada no mapa ────────────────────────────────────────────────────── */
  async _zonas(reler) {
    if (!this._lista || reler) { const r = await this._req('GET', '/zoneamento/regras'); this._lista = r; this._siglas = r.zonas.map(z => z.sigla); }
    return this._lista;
  },
  _cor(sigla) { const i = (this._siglas || []).indexOf(String(sigla || '').trim().toUpperCase()); return i >= 0 && i < this.CORES.length ? this.CORES[i] : this.OUTRA; },
  /** estilo e rótulo de uma zona (os mesmos no modo normal e nos blocos vetoriais) */
  _estilo(p) { const c = this._cor(p.sigla); return { color: c, weight: 2, fillColor: c, fillOpacity: 0.26 }; },
  estiloTiles(p) { const e = this._estilo(p); return { cor: e.color, larg: e.weight, preench: e.fillColor, opac: e.fillOpacity, traco: null }; },
  rotulo(p) { return String(p.sigla || '?').toUpperCase(); },
  /** o mapa passou a desenhar pelos blocos vetoriais (tiles = true) ou voltou ao modo normal; a legenda fica nos dois */
  aoMudarModo(tiles, carregar) {
    const m = this._m(); if (!m || !this._cam) return;
    if (this._ctrl) this._ctrl.abort(); this._caixa = null;
    if (tiles || !this._ligada) { m.removeLayer(this._cam); this._cam.clearLayers(); }
    else { if (!m.hasLayer(this._cam)) this._cam.addTo(m); if (carregar !== false) this._carregar(); }
  },
  async toggle(forcar) {
    const C = this._C(), m = this._m(), b = document.getElementById('cad-zonas'); if (!m) return;
    if (!this.habilitado()) return this._naoHabilitado();
    if (!C._logado()) return C._status('Entre com seu usuário para ver o cadastro.', true);
    const ligar = forcar == null ? !this._ligada : !!forcar; this._css();
    if (!this._cam) {
      if (!m.getPane('sgaZonas')) m.createPane('sgaZonas').style.zIndex = 350;        // desenhada abaixo dos lotes e das demais camadas
      // O polígono não recebe clique (não atrapalha a ficha do lote, o editor nem as medições): quem abre a zona é a sigla escrita sobre ela.
      this._cam = L.geoJSON(null, {
        pane: 'sgaZonas', interactive: false,
        style: f => this._estilo(f.properties),
        onEachFeature: (f, l) => {
          l.on('click', e => { if (C._captura || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return; L.DomEvent.stopPropagation(e); this.abrirZona(f.properties.sigla, f.properties.id); });
          l.bindTooltip(C.esc(this.rotulo(f.properties)), { permanent: true, direction: 'center', className: 'vb-rot', interactive: true });
        },
      });
      m.on('moveend', () => { if (this._ligada) { clearTimeout(this._t); this._t = setTimeout(() => this._carregar(), 250); } });
    }
    this._ligada = ligar; if (b) b.className = ligar ? 'layer-btn on-blue' : 'layer-btn';
    // no modo de blocos vetoriais, os blocos só são pedidos depois da lista de siglas, que dá as cores
    if (ligar) { if (!C._modoTiles && !m.hasLayer(this._cam)) this._cam.addTo(m); this._caixa = null; this._semCores = true; try { await this._zonas(true); } catch (_) {} this._semCores = false; this._legenda(); this._carregar(); }
    else { if (this._ctrl) this._ctrl.abort(); m.removeLayer(this._cam); this._cam.clearLayers(); this._caixa = null; if (this._leg) { m.removeControl(this._leg); this._leg = null; } }
    if (C._modoTiles) C._sincTiles();
  },
  _legenda() {
    const m = this._m(), C = this._C(); if (this._leg) { m.removeControl(this._leg); this._leg = null; }
    const zs = ((this._lista && this._lista.zonas) || []).filter(z => z.poligonos > 0); if (!this._ligada || !zs.length) return;
    this._leg = L.control({ position: 'bottomright' });          // o canto inferior esquerdo já tem as legendas do painel
    this._leg.onAdd = () => { const d = L.DomUtil.create('div', 'vb-leg'); d.id = 'vb-leg';
      d.innerHTML = '<b>Zoneamento</b>' + zs.map(z => '<div data-z="' + C.esc(z.sigla) + '" title="Ver os parâmetros da zona ' + C.esc(z.sigla) + '"><i style="background:' + this._cor(z.sigla) + '"></i>' + C.esc(z.sigla) + (z.nome ? ' — ' + C.esc(z.nome) : '') + '</div>').join('');
      d.onclick = ev => { const l = ev.target.closest('[data-z]'); if (l) this.abrirZona(l.dataset.z); };
      L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
    this._leg.addTo(m);
  },
  async _carregar() {
    const C = this._C(), m = this._m(); if (!this._ligada) return;
    if (C._modoTiles) { m.removeLayer(this._cam); this._cam.clearLayers(); this._caixa = null; return; }   // desenhada pelos blocos vetoriais
    if (m.getZoom() < this.ZMIN) { this._cam.clearLayers(); this._caixa = null; return C._status('Zoneamento: aproxime o mapa (zoom ' + this.ZMIN + ' ou mais).' + C._dicaTiles('zonas')); }
    const b = m.getBounds().pad(0.15);
    if (this._caixa && this._caixa.contains(m.getBounds())) return;
    if (this._ctrl) this._ctrl.abort(); const ctrl = this._ctrl = new AbortController();
    try {
      const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/camada/zonas?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(7)).join(','), { headers: C._cab(), signal: ctrl.signal });
      if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.erro) || ('erro ' + r.status)); }
      const g = await r.json(); if (ctrl.signal.aborted) return;
      this._cam.clearLayers(); this._cam.addData(g); this._caixa = b;
      C._status(g.features.length ? g.features.length + (g.features.length === 1 ? ' polígono de zona' : ' polígonos de zona') + ' na tela' + (g.truncado ? ' (limite atingido: aproxime)' : '') + '.'
        : 'Nenhuma zona nesta área. As zonas entram por “Editar / desenhar” → Gravar no cadastro → camada Zoneamento.');
    } catch (e) { if (e.name !== 'AbortError') C._status('Zoneamento: ' + e.message, true); }
  },
  async recarregar() {
    this._caixa = null; if (!this._ligada) { this._lista = null; return; }
    try { await this._zonas(true); } catch (_) {} this._legenda();
    const C = this._C(); if (C && C._modoTiles) return C._recarregarTiles();      // cores e polígonos novos: os blocos são pedidos de novo
    this._cam.clearLayers(); await this._carregar();
  },
  /** depois de gravar pelo editor: liga a camada (as cores e a legenda dependem da lista de siglas, relida) */
  aposGravar() { if (!this.habilitado()) return; if (!this._ligada) this.toggle(true); else this.recarregar(); },

  /* ── zonas e regras ────────────────────────────────────────────────────── */
  async abrirGestao(aviso) {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c);
    if (!this.habilitado()) return this._naoHabilitado();
    if (!C._logado()) return C._status('Entre com seu usuário para ver o cadastro.', true);
    const d = this._janela('Zoneamento — zonas e regras'), folha = d.querySelector('#vb-folha');
    let r; try { r = await this._zonas(true); } catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const np = r.parametros.length;
    folha.innerHTML = (aviso ? '<div class="cdt-ok">' + E(aviso) + '</div>' : '') +
      '<div class="cdt-nota" style="margin-top:0">Os parâmetros e a tabela de atividades de cada zona são cadastrados aqui pelo administrador, conforme a lei de uso e ocupação do solo do município. O sistema não traz parâmetro nenhum: o que não estiver cadastrado não é avaliado na consulta de viabilidade.</div>' +
      (r.zonas.length ? '<table class="vb-lista"><thead><tr><th>Sigla</th><th>Nome</th><th>Polígonos</th><th>Área (ha)</th><th>Parâmetros cadastrados</th><th>Atividades (CNAE)</th></tr></thead><tbody>' +
          r.zonas.map(z => '<tr class="vb-l" data-z="' + E(z.sigla) + '"><td><b>' + E(z.sigla) + '</b></td><td>' + E(z.nome || '—') + '</td><td>' + (z.poligonos || '<span style="color:#8f2f00">sem polígono</span>') + '</td><td>' + (z.area_ha == null ? '—' : N(z.area_ha, 2)) + '</td><td>' +
            (z.regra ? Object.keys(z.regra.parametros).length + ' de ' + np : '<span style="color:#8f2f00">nenhum</span>') + '</td><td>' + (z.atividades || '<span style="color:#666">nenhuma</span>') + '</td></tr>').join('') + '</tbody></table>' +
          '<div class="cdt-nota">Clique numa zona para ver ou cadastrar os parâmetros e as atividades.</div>'
        : '<div class="cdt-aviso">Nenhuma zona cadastrada neste município.</div>') +
      '<div class="cdt-nota"><b>Como incluir os polígonos das zonas:</b> em “Editar / desenhar”, desenhe o polígono ou copie as feições de um arquivo importado (Shapefile ou GeoJSON do zoneamento), selecione e use “Gravar no cadastro” com a camada <b>Zoneamento</b>, informando a sigla. ' +
        'Se o arquivo importado tiver uma coluna “sigla” (ou “zona”), ela é usada quando a sigla fica em branco.</div>' +
      (r.admin && r.vias ? '<div class="vb-barra"><label>Tipo da via: campo do logradouro com a hierarquia viária<select id="vb-vcampo"><option value="">não usar</option>' + r.vias.campos.map(k => '<option value="' + E(k) + '"' + (k === r.vias.campo ? ' selected' : '') + '>' + E(k.replace(/^atributos\./, '')) + '</option>').join('') + '</select></label>' +
        '<span id="vb-vtipos" class="cdt-cinza">' + (r.vias.tipos.length ? 'Tipos nos logradouros: ' + r.vias.tipos.slice(0, 12).map(t => E(t.classe) + ' (' + t.trechos + ')').join(', ') + (r.vias.tipos.length > 12 ? '…' : '') : r.vias.campo ? 'Nenhum logradouro tem esse campo preenchido.' : 'Escolha para cadastrar, em cada zona, os parâmetros que mudam conforme a via.') + '</span></div>' : '') +
      (r.admin ? '<div class="vb-barra"><label>Cadastrar a regra de uma sigla<input type="text" id="vb-nova" maxlength="20" placeholder="ex.: ZR1" style="width:120px"></label><button class="cdt-b" id="vb-nova-ok">Abrir</button></div>' : '');
    const vc = folha.querySelector('#vb-vcampo'); if (vc) vc.onchange = async () => { vc.disabled = true; try { await this._req('PUT', '/zoneamento/vias', { campo: vc.value }); await this.abrirGestao(vc.value ? 'O tipo da via sai do campo “' + vc.value.replace(/^atributos\./, '') + '”.' : 'O tipo da via deixou de ser usado.'); } catch (e) { vc.disabled = false; window.alert(e.message); } };
    folha.querySelectorAll('tr[data-z]').forEach(tr => { tr.onclick = () => this.abrirZona(tr.dataset.z); });
    const nb = folha.querySelector('#vb-nova-ok'); if (nb) nb.onclick = () => { const s = folha.querySelector('#vb-nova').value.trim().toUpperCase(); if (s) this.abrirZona(s); };
  },
  /** os parâmetros que mudam na zona conforme o tipo da via; nada quando o tipo da via não é usado */
  _htmlVias(z, r) {
    const E = x => this._C().esc(x), vs = z.vias || []; if (!r.vias || !(r.vias.campo || vs.length)) return '';
    const nome = k => (r.parametros.find(q => q.chave === k) || { rotulo: k });
    return '<h2>O que muda conforme o tipo da via</h2>' + (r.vias.campo ? '' : '<div class="cdt-aviso">O campo do tipo da via não está escolhido em “Zonas e regras”: estes parâmetros não são usados.</div>') +
      (vs.length ? '<table class="v" id="vb-vias"><thead><tr><th>Tipo da via</th><th>Parâmetros</th><th>Base legal</th><th></th></tr></thead><tbody>' + vs.map(v => '<tr><td><b>' + E(v.classe) + '</b></td><td>' + Object.keys(v.parametros).map(k => E(nome(k).rotulo) + ': <b>' + this._un(nome(k), v.parametros[k]) + '</b>').join('<br>') + '</td><td>' + E(v.base_legal || '—') + '</td><td>' +
        (r.admin ? '<button class="cdt-b" data-via="' + E(v.classe) + '">✎</button>' : '') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum: em toda via valem os parâmetros da zona.</div>') +
      (r.admin && r.vias.campo ? '<div class="cdt-acoes"><button class="cdt-b" data-via="">＋ Tipo de via</button></div>' : '');
  },
  _formVia(cx, modo, z, r, classe, feito, msg) {
    const E = x => this._C().esc(x); if (!modo('via:' + classe)) return;
    const v = (z.vias || []).find(x => x.classe === classe), p = (v && v.parametros) || {}, ja = new Set((z.vias || []).map(x => x.classe));
    cx.innerHTML = '<div class="vb-form"><label class="vb-larga">Tipo da via *' + (v ? '<input type="text" id="vbf-classe" value="' + E(classe) + '" readonly>' : '<input type="text" id="vbf-classe" maxlength="80" list="vbf-classes" placeholder="como está no logradouro"><datalist id="vbf-classes">' + r.vias.tipos.filter(t => !ja.has(t.classe)).map(t => '<option value="' + E(t.classe) + '">').join('') + '</datalist>') + '</label>' +
      r.parametros.map(q => '<label>' + E(q.rotulo) + (q.unidade ? ' (' + q.unidade + ')' : '') + '<input type="text" inputmode="decimal" data-p="' + q.chave + '" value="' + (typeof p[q.chave] === 'number' ? String(p[q.chave]).replace('.', ',') : '') + '" placeholder="o da zona"></label>').join('') +
      '<label class="vb-larga">Base legal<input type="text" id="vbf-vlei" maxlength="500" value="' + E((v && v.base_legal) || '') + '"></label><div class="cdt-nota vb-larga" style="margin:0">Preencha só o que muda: o campo em branco segue o da zona.</div>' +
      '<div class="cdt-acoes vb-larga"><button class="cdt-b cdt-pri" id="vbf-ok">Gravar</button>' + (v ? '<button class="cdt-b" id="vbf-tirar">🗑 Apagar este tipo de via</button>' : '') + '<button class="cdt-b" id="vbf-nao">Cancelar</button></div></div>';
    const q = i => cx.querySelector(i), gravar = async (par, texto) => {
      const c = q('#vbf-classe').value.trim(); if (!c) return msg('Informe o tipo da via.', true); if (!v && ja.has(c.replace(/\s+/g, ' ').toUpperCase())) return msg('Este tipo de via já está na lista: altere a linha dele.', true);
      q('#vbf-ok').disabled = true; try { await this._req('PUT', '/zoneamento/regra-via', { sigla: z.sigla, classe: c, parametros: par, base_legal: q('#vbf-vlei').value }); await feito(texto); } catch (e) { q('#vbf-ok').disabled = false; msg(e.message, true); }
    };
    q('#vbf-ok').onclick = () => { const par = {}; cx.querySelectorAll('[data-p]').forEach(i => { if (i.value.trim() !== '') par[i.dataset.p] = i.value.trim(); }); return Object.keys(par).length ? gravar(par, 'Parâmetros do tipo de via gravados.') : msg('Preencha pelo menos um parâmetro.', true); };
    q('#vbf-nao').onclick = () => modo('via:' + classe); if (v) q('#vbf-tirar').onclick = () => gravar({}, 'Tipo de via apagado.');
  },
  async abrirZona(sigla, fid, aviso) {
    const C = this._C(), E = x => C.esc(x), N = (v, c) => C.num(v, c);
    sigla = String(sigla || '').trim().toUpperCase(); if (!sigla) return;
    const d = this._janela('Zona ' + sigla, '<button class="cdt-b" id="vb-lista">☰ Todas as zonas</button>'), folha = d.querySelector('#vb-folha');
    d.querySelector('#vb-lista').onclick = () => this.abrirGestao();
    let r, at;
    try { [r, at] = await Promise.all([this._zonas(true), this._req('GET', '/zoneamento/atividades?sigla=' + encodeURIComponent(sigla))]); }
    catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const z = r.zonas.find(x => x.sigla === sigla) || { sigla, nome: null, poligonos: 0, area_ha: null, regra: null, atividades: 0 }, p = (z.regra && z.regra.parametros) || {}, adm = r.admin;
    folha.innerHTML = '<style>' + C._cssDoc() + '</style><div class="doc">' +
      '<h2 style="margin-top:0">Zona ' + E(sigla) + (z.nome ? ' — ' + E(z.nome) : '') + '</h2>' +
      '<table class="id"><tr><th>Polígonos no mapa</th><td>' + (z.poligonos ? z.poligonos + ' · ' + N(z.area_ha, 2) + ' ha' : '<b>nenhum</b> (a regra existe, mas nenhum lote cai nesta zona)') + '</td></tr>' +
        '<tr><th>Base legal</th><td>' + (z.regra && z.regra.base_legal ? E(z.regra.base_legal) : '—') + '</td></tr><tr><th>Observação</th><td>' + (z.regra && z.regra.observacao ? E(z.regra.observacao) : '—') + '</td></tr>' +
        (z.regra ? '<tr><th>Atualizada em</th><td>' + E(new Date(z.regra.atualizado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + (z.regra.atualizado_por ? ' · ' + E(z.regra.atualizado_por) : '') + '</td></tr>' : '') + '</table>' +
      '<h2>Parâmetros urbanísticos</h2><table class="id" id="vb-par">' + r.parametros.map(q => '<tr><th style="width:40%">' + E(q.rotulo) + '</th><td>' + (typeof p[q.chave] === 'number' ? '<b>' + this._un(q, p[q.chave]) + '</b>' : '<span style="color:#666">não cadastrado</span>') + '</td></tr>').join('') + '</table>' +
      this._htmlVias(z, r) +
      '<h2>Atividades econômicas (CNAE) — ' + at.atividades.length + '</h2>' +
      (at.atividades.length ? '<table class="v" id="vb-atv"><thead><tr><th>CNAE</th><th>Descrição</th><th>Situação</th><th>Condição</th></tr></thead><tbody>' +
          at.atividades.map(a => '<tr><td class="g">' + E(this._fmtCnae(a.cnae)) + '</td><td>' + E(a.descricao || '—') + '</td><td>' + this._chip(a.situacao) + '</td><td>' + E(a.condicao || '—') + '</td></tr>').join('') + '</tbody></table>' +
          '<div class="cdt-nota">Vale a linha do código mais específico: a subclasse (7 dígitos) vence a classe, que vence o grupo, que vence a divisão (2 dígitos). Atividade sem linha aparece na consulta como “não prevista na tabela da zona”.</div>'
        : '<div class="cdt-nota">Nenhuma atividade cadastrada para esta zona.</div>') +
      '<div class="cdt-acoes">' + (adm ? '<button class="cdt-b cdt-pri" id="vb-ed-par">✎ Parâmetros</button><button class="cdt-b" id="vb-ed-atv">✎ Atividades</button>' + (z.regra || at.atividades.length ? '<button class="cdt-b" id="vb-ex-regra">🗑 Apagar regra e atividades</button>' : '') : '') +
        (fid ? '<button class="cdt-b" id="vb-hist">🕘 Histórico do polígono</button>' + (adm ? '<button class="cdt-b" id="vb-pol">✎ Polígono (sigla, nome, excluir)</button>' : '') : '') + '</div>' +
      '<div class="vb-msg" id="vb-msg">' + E(aviso || '') + '</div><div id="vb-adm"></div></div>';
    const g = i => folha.querySelector('#' + i), cx = g('vb-adm'), msg = (t, erro) => { const m = g('vb-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); };
    const modo = k => { if (cx.dataset.modo === k) { cx.innerHTML = ''; cx.dataset.modo = ''; msg(''); return false; } cx.dataset.modo = k; msg(''); return true; };
    if (g('vb-hist')) g('vb-hist').onclick = () => { d.remove(); C.abrirHistorico({ camada: 'zonas', id: fid, titulo: 'Zona ' + sigla }); };
    if (g('vb-ed-par')) g('vb-ed-par').onclick = () => {
      if (!modo('par')) return;
      cx.innerHTML = '<div class="vb-form"><label class="vb-larga">Nome da zona<input type="text" id="vbf-nome" maxlength="120" value="' + E(z.nome || '') + '"></label>' +
        r.parametros.map(q => '<label>' + E(q.rotulo) + (q.unidade ? ' (' + q.unidade + ')' : '') + '<input type="text" inputmode="decimal" data-p="' + q.chave + '" value="' + (typeof p[q.chave] === 'number' ? String(p[q.chave]).replace('.', ',') : '') + '" placeholder="não cadastrado"></label>').join('') +
        '<label class="vb-larga">Base legal (lei e artigo de onde saíram os números)<input type="text" id="vbf-lei" maxlength="500" value="' + E((z.regra && z.regra.base_legal) || '') + '"></label>' +
        '<label class="vb-larga">Observação<input type="text" id="vbf-obs" maxlength="1000" value="' + E((z.regra && z.regra.observacao) || '') + '"></label>' +
        '<div class="cdt-nota vb-larga" style="margin:0">Deixe em branco o que a lei não define para esta zona: o campo em branco não é avaliado.</div>' +
        '<div class="cdt-acoes vb-larga"><button class="cdt-b cdt-pri" id="vbf-ok">Gravar parâmetros</button><button class="cdt-b" id="vbf-nao">Cancelar</button></div></div>';
      // F008: cada mudança grava sozinha; Concluir grava o que faltar e mostra a zona atualizada
      SalvamentoAutomatico.edicao({
        raiz: cx, ok: cx.querySelector('#vbf-ok'), nao: cx.querySelector('#vbf-nao'),
        ler: () => { const par = {}; cx.querySelectorAll('[data-p]').forEach(i => { if (i.value.trim() !== '') par[i.dataset.p] = i.value.trim(); });
          return { dados: { sigla, nome: cx.querySelector('#vbf-nome').value, parametros: par, base_legal: cx.querySelector('#vbf-lei').value, observacao: cx.querySelector('#vbf-obs').value } }; },
        salvar: dd => this._req('PUT', '/zoneamento/regra', dd),
        concluir: async gravou => { if (!gravou) return modo('par'); await this.recarregar(); await this.abrirZona(sigla, fid, 'Parâmetros gravados.'); },
      });
    };
    folha.querySelectorAll('[data-via]').forEach(b => { b.onclick = () => this._formVia(cx, modo, z, r, b.dataset.via, (t, o) => this.recarregar().then(() => this.abrirZona(sigla, fid, t)), msg); });
    if (g('vb-ed-atv')) g('vb-ed-atv').onclick = () => {
      if (!modo('atv')) return;
      const SITS = { permitido: 'permitido', permissivel: 'permissivel', 'permissível': 'permissivel', proibido: 'proibido' };
      cx.innerHTML = '<div class="vb-form"><label class="vb-larga">Uma atividade por linha: <b>código CNAE ; situação ; condição ; descrição</b> (os dois últimos são opcionais). Situação: permitido, permissível ou proibido. Aceita colar de planilha (colunas separadas por tabulação).' +
        '<textarea id="vbf-atv" spellcheck="false">' + E(at.atividades.map(a => [this._fmtCnae(a.cnae), a.situacao, a.condicao || '', a.descricao || ''].join(' ; ').replace(/( ; )+$/, '')).join('\n')) + '</textarea></label>' +
        '<div class="cdt-nota vb-larga" style="margin:0">O código pode ser a divisão (2 dígitos), o grupo (3), a classe (4 ou 5) ou a subclasse (7). A lista gravada substitui a anterior desta zona. Até 2000 linhas.</div>' +
        '<div class="cdt-acoes vb-larga"><button class="cdt-b cdt-pri" id="vbf-ok">Gravar atividades</button><button class="cdt-b" id="vbf-nao">Cancelar</button></div></div>';
      SalvamentoAutomatico.edicao({
        raiz: cx, ok: cx.querySelector('#vbf-ok'), nao: cx.querySelector('#vbf-nao'),
        ler: () => {
          const lista = [], linhas = cx.querySelector('#vbf-atv').value.split(/\r?\n/);
          for (let i = 0; i < linhas.length; i++) {
            const t = linhas[i].trim(); if (!t) continue;
            const c = t.split(t.includes('\t') ? '\t' : ';').map(s => s.trim()), sit = SITS[(c[1] || '').toLowerCase()];
            if (!sit) return { falta: 'Linha ' + (i + 1) + ': situação “' + (c[1] || '') + '” não reconhecida (use permitido, permissível ou proibido).' };
            lista.push({ cnae: c[0], situacao: sit, condicao: c[2] || null, descricao: c[3] || null });
          }
          return { dados: { sigla, atividades: lista } };
        },
        salvar: dd => this._req('PUT', '/zoneamento/atividades', dd),
        concluir: async (gravou, o) => { if (!gravou) return modo('atv'); await this.abrirZona(sigla, fid, o.atividades + (o.atividades === 1 ? ' atividade gravada.' : ' atividades gravadas.')); },
      });
    };
    if (g('vb-ex-regra')) g('vb-ex-regra').onclick = async () => {
      if (!window.confirm('Apagar os parâmetros e a tabela de atividades da zona ' + sigla + '? Os polígonos da zona continuam no mapa.')) return;
      try { await this._req('DELETE', '/zoneamento/regra?sigla=' + encodeURIComponent(sigla)); await this.recarregar(); await this.abrirZona(sigla, fid, 'Regra e atividades apagadas.'); } catch (e) { msg(e.message, true); }
    };
    if (g('vb-pol')) g('vb-pol').onclick = () => {
      if (!modo('pol')) return;
      cx.innerHTML = '<div class="vb-form"><div class="cdt-nota vb-larga" style="margin:0">Polígono id ' + fid + ' da camada de zoneamento. Informe o motivo: cada mudança grava sozinha com ele e entra no histórico.</div>' +
        '<label class="vb-larga">Motivo *<input type="text" id="vbf-mot" maxlength="300" placeholder="obrigatório, pelo menos 5 caracteres"></label>' +
        '<label>Sigla<input type="text" id="vbf-sig" maxlength="20" value="' + E(sigla) + '"></label><label>Nome<input type="text" id="vbf-nom" maxlength="120" value="' + E(z.nome || '') + '"></label>' +
        '<div class="cdt-acoes vb-larga"><button class="cdt-b cdt-pri" id="vbf-ok">Gravar sigla e nome</button><button class="cdt-b" id="vbf-ex">🗑 Excluir este polígono</button><button class="cdt-b" id="vbf-nao">Cancelar</button></div></div>';
      const mot = () => { const v = cx.querySelector('#vbf-mot').value.trim(); if (v.length < 5) { msg('Informe o motivo (pelo menos 5 caracteres).', true); return null; } return v; };
      const props = () => ({ sigla: cx.querySelector('#vbf-sig').value.trim().toUpperCase(), nome: cx.querySelector('#vbf-nom').value.trim() });
      SalvamentoAutomatico.edicaoComMotivo({
        raiz: cx, ok: cx.querySelector('#vbf-ok'), nao: cx.querySelector('#vbf-nao'), motivo: cx.querySelector('#vbf-mot'), props,
        salvar: dd => this._req('PUT', '/feicao/zonas/' + fid, dd),
        concluir: async gravou => { if (!gravou) { msg('Nada foi alterado.', true); return false; } await this.recarregar(); await this.abrirZona(props().sigla || sigla, fid, 'Polígono atualizado.'); },
        fechar: async gravou => { if (!gravou) return modo('pol'); await this.recarregar(); await this.abrirZona(props().sigla || sigla, fid, 'Polígono atualizado.'); },
      });
      cx.querySelector('#vbf-ex').onclick = async () => {
        const motivo = mot(); if (!motivo) return;
        try { await this._req('DELETE', '/feicao/zonas/' + fid, { motivo }); await this.recarregar(); d.remove(); C._status('Polígono id ' + fid + ' da zona ' + sigla + ' excluído; o registro está no histórico.'); } catch (e) { msg(e.message, true); }
      };
    };
  },

  /* ── consulta de viabilidade ───────────────────────────────────────────── */
  /** escolher o lote no mapa */
  consultar() {
    const C = this._C(), m = this._m(), bt = document.getElementById('cad-viab'); if (!m) return;
    if (!this.habilitado()) return this._naoHabilitado();
    if (!C._logado()) return C._status('Entre com seu usuário para consultar o cadastro.', true);
    const sair = () => { m.off('click', this._on); this._on = null; if (C._captura === 'viabilidade') C._captura = null; m.getContainer().style.cursor = ''; if (bt) bt.className = 'layer-btn'; };
    if (this._on) { sair(); return C._status(''); }
    C._captura = 'viabilidade';              // clique sobre um lote não abre a ficha enquanto se escolhe o lote da consulta
    this._on = e => { sair(); setTimeout(() => m.closePopup(), 0); this.abrirConsulta({ lat: e.latlng.lat, lon: e.latlng.lng }); };
    m.on('click', this._on); m.getContainer().style.cursor = 'crosshair'; if (bt) bt.className = 'layer-btn on-blue';
    C._status('Viabilidade: clique no lote a consultar (ligue a camada Lotes para vê-los).');
  },
  /** alvo: id do lote, ou { lat, lon } de um ponto dentro dele */
  async abrirConsulta(alvo, manter) {
    const C = this._C(), E = x => C.esc(x);
    if (!this.habilitado()) return this._naoHabilitado();
    const S = this._S = manter && this._S ? this._S : { lotes: '', cnae: '' }; S.alvo = alvo;
    const d = this._janela('Consulta de viabilidade', '<button class="cdt-b cdt-pri" id="vb-imprimir" disabled>🖨 Consulta prévia (imprimir / PDF)</button><button class="cdt-b" id="vb-emitidas">📚 Emitidas</button>'), folha = d.querySelector('#vb-folha');
    d.querySelector('#vb-emitidas').onclick = () => this.abrirEmitidas();
    const qs = []; if (S.lotes) qs.push('lotes=' + encodeURIComponent(S.lotes)); if (S.cnae) qs.push('cnae=' + encodeURIComponent(S.cnae));
    let v;
    try { v = await this._req('GET', (typeof alvo === 'object' ? '/viabilidade/ponto?lat=' + alvo.lat.toFixed(8) + '&lon=' + alvo.lon.toFixed(8) + (qs.length ? '&' + qs.join('&') : '') : '/viabilidade/lote/' + alvo + (qs.length ? '?' + qs.join('&') : ''))); }
    catch (e) {
      // pedido recusado pelos campos da consulta: volta ao resultado sem eles, com o aviso
      if (e.status === 400 && manter && S.ok) { const ruim = { lotes: S.lotes, cnae: S.cnae }; S.lotes = S.ok.lotes; S.cnae = S.ok.cnae; await this.abrirConsulta(S.ok.id, true); const m2 = document.getElementById('vb-cmsg'); if (m2) { m2.textContent = e.message; m2.classList.add('erro'); }
        const a = document.getElementById('vb-nlotes'), b = document.getElementById('vb-cnae'); if (a) a.value = ruim.lotes; if (b) b.value = ruim.cnae; return; }
      folha.innerHTML = '<div class="cdt-aviso">' + E(e.status === 404 && typeof alvo === 'object' ? 'Não há lote do cadastro no ponto clicado.' : e.message) + '</div>'; return;
    }
    S.ok = { id: v.lote.id, lotes: S.lotes, cnae: S.cnae }; S.v = v; S.desc = {};
    const eu = window.Auth && Auth.eu ? await Promise.resolve(Auth.eu()).catch(() => null) : null; S.email = (eu && eu.email) || '';
    const desenhar = () => { const c = folha.querySelector('#vb-doc'); if (c) c.innerHTML = this._doc(S); };
    folha.innerHTML = '<style>' + C._cssDoc() + '</style>' +
      '<div class="vb-barra"><label>Parcelamento: número de lotes pretendido<input type="number" id="vb-nlotes" min="2" max="500" step="1" style="width:110px" value="' + E(S.lotes) + '" placeholder="opcional"></label>' +
        '<label style="flex:1;min-width:220px">Atividades: códigos CNAE da subclasse (7 dígitos), separados por vírgula<input type="text" id="vb-cnae" maxlength="400" value="' + E(S.cnae) + '" placeholder="ex.: 4711-3/02, 5611-2/01"></label>' +
        '<button class="cdt-b cdt-pri" id="vb-refazer">Consultar</button><button class="cdt-b" id="vb-proc" title="Procurar a atividade pelo nome ou pelo código na lista oficial da CNAE (IBGE) e juntar ao campo">🔎 Procurar atividade</button>' +
        '<button class="cdt-b" id="vb-zoom">🔍 Ver no mapa</button><button class="cdt-b" id="vb-ficha">Ficha do lote</button>' +
        '<div id="vb-busca" style="display:none;flex-basis:100%"><label>Nome ou código da atividade (lista de subclasses da CNAE, do IBGE)<input type="search" id="vb-bq" autocomplete="off" placeholder="ex.: padaria, restaurante, 4711"></label><div id="vb-bres" class="cdt-nota" style="margin:4px 0 0"></div></div></div>' +
      '<div class="vb-msg" id="vb-cmsg"></div><div id="vb-doc"></div>';
    desenhar();
    const refazer = () => { S.lotes = folha.querySelector('#vb-nlotes').value.trim(); S.cnae = folha.querySelector('#vb-cnae').value.trim(); this.abrirConsulta(v.lote.id, true); };
    folha.querySelector('#vb-refazer').onclick = refazer;
    const limparMsg = () => { const m2 = folha.querySelector('#vb-cmsg'); m2.textContent = ''; m2.classList.remove('erro'); };
    folha.querySelectorAll('#vb-nlotes,#vb-cnae').forEach(i => { i.onkeydown = ev => { if (ev.key === 'Enter') refazer(); }; i.oninput = limparMsg; });
    // procurar atividade: a lista de subclasses é baixada do IBGE só quando a procura é aberta pela primeira vez
    const bq = folha.querySelector('#vb-bq'), bres = folha.querySelector('#vb-bres'), sem = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const procurar = () => {
      if (!this._lcnae) return;
      const q = sem(bq.value.trim()), dig = q.replace(/\D/g, ''), termos = q.split(/\s+/).filter(Boolean);
      if (q.length < 3) { bres.textContent = 'Digite pelo menos 3 letras ou números.'; return; }
      const ach = this._lcnae.filter(x => (dig.length >= 3 && x.id.startsWith(dig)) || termos.every(t => x.n.includes(t)));
      bres.innerHTML = ach.length ? ach.slice(0, 15).map(x => '<div class="vb-op" data-c="' + x.id + '"><b>' + this._fmtCnae(x.id) + '</b> — ' + E(x.d) + '</div>').join('') + (ach.length > 15 ? '<div>… e mais ' + (ach.length - 15) + '; refine a procura.</div>' : '')
        : 'Nenhuma subclasse da CNAE com esse nome ou código.';
    };
    bq.oninput = procurar;
    bres.onclick = ev => { const o = ev.target.closest('[data-c]'); if (!o) return; const campo = folha.querySelector('#vb-cnae'), ja = campo.value.split(',').map(s => s.replace(/\D/g, '')).filter(Boolean);
      if (!ja.includes(o.dataset.c)) campo.value = ja.concat(o.dataset.c).map(c => this._fmtCnae(c)).join(', '); o.style.opacity = '.45'; limparMsg(); };
    folha.querySelector('#vb-proc').onclick = async () => {
      const cx = folha.querySelector('#vb-busca'), abrir = cx.style.display === 'none'; cx.style.display = abrir ? '' : 'none'; if (!abrir) return; bq.focus();
      if (this._lcnae) return procurar();
      bres.textContent = 'Carregando a lista da CNAE (IBGE)…';
      try { await this._listaCnae(); if (bres.isConnected) procurar(); }
      catch (_) { if (bres.isConnected) bres.innerHTML = '<span style="color:#8f2f00">A lista da CNAE não pôde ser carregada (o IBGE não respondeu). Digite os códigos no campo de atividades.</span>'; }
    };
    folha.querySelector('#vb-zoom').onclick = () => { d.remove(); const m = this._m(); if (this._dest) m.removeLayer(this._dest); this._dest = L.geoJSON(v.lote.geometria, { style: { color: '#111', weight: 3, fill: false }, interactive: false }).addTo(m);
      m.fitBounds(this._dest.getBounds().pad(1.2), { maxZoom: 20, animate: false }); setTimeout(() => { if (this._dest) { m.removeLayer(this._dest); this._dest = null; } }, 6000); };
    folha.querySelector('#vb-ficha').onclick = () => { d.remove(); C.toggle('lotes', true); this._m().setView([v.lote.lat, v.lote.lon], Math.max(this._m().getZoom(), 19)); C.abrirLote(v.lote.id); };
    const imp = d.querySelector('#vb-imprimir'); imp.disabled = false;
    imp.onclick = async () => {
      if (!S.v.emissao) {
        const m2 = folha.querySelector('#vb-cmsg'); imp.disabled = true;
        try { const n = await this._req('POST', '/viabilidade/lote/' + v.lote.id + '/emitir', { lotes: S.ok.lotes, cnae: S.ok.cnae }); if (n && n.emissao) { S.v = v = n; desenhar(); } }
        catch (e) { if (e.status !== 503) { m2.textContent = 'A consulta não foi emitida: ' + e.message; m2.classList.add('erro'); return; } }          // sem a tabela das emitidas, sai sem número, como antes
        finally { imp.disabled = false; }
      }
      this._imprimir(S);
    };
    // descrições oficiais da CNAE (IBGE), uma por código; a consulta não depende delas
    v.atividades.forEach(a => this._descCnae(a.cnae).then(t => { if (this._S !== S || S.v !== v) return; S.desc[a.cnae] = t; desenhar(); }));
  },
  /** manda o documento para a impressão */
  _imprimir(S) {
    const C = this._C(), E = x => C.esc(x), v = S.v;
    const antigo = document.getElementById('cad-print'); if (antigo) antigo.remove();
    const fr = document.createElement('iframe'); fr.id = 'cad-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open();
    doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Consulta prévia de viabilidade' + (v.emissao ? ' ' + E(v.emissao.numero.replace('/', '-')) : '') + ' — lote ' + E(v.lote.cod_lote || v.lote.id) + '</title><style>@page{size:A4;margin:16mm 15mm}body{margin:0}' + C._cssDoc() + this._cssChip() + '</style></head><body>' + this._doc(S) + '</body></html>');
    doc.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'consulta prévia de viabilidade' + (v.emissao ? ' nº ' + v.emissao.numero : '') + ' do lote ' + v.lote.id);
  },
  /** as consultas prévias emitidas no município */
  async abrirEmitidas(q) {
    const C = this._C(), E = x => C.esc(x), d = this._janela('Consultas prévias emitidas'), folha = d.querySelector('#vb-folha');
    folha.innerHTML = '<div class="vb-barra"><label style="flex:1">Número, inscrição ou código do lote<input type="search" id="vbe-q" maxlength="60" value="' + E(q || '') + '" placeholder="ex.: 12/2026"></label><button class="cdt-b cdt-pri" id="vbe-buscar">Procurar</button></div><div id="vbe-lista" role="status">Carregando…</div>';
    const campo = folha.querySelector('#vbe-q'), lista = folha.querySelector('#vbe-lista');
    const buscar = async () => {
      let r; try { r = await this._req('GET', '/viabilidade/emitidas?q=' + encodeURIComponent(campo.value.trim())); } catch (e) { lista.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
      lista.innerHTML = r.itens.length ? '<div style="overflow-x:auto"><table class="cdt-tab" style="width:100%"><tr><th>Número</th><th>Emitida em</th><th>Lote</th><th>Quadra</th><th>Inscrição</th><th>Zona</th><th>Por</th><th></th></tr>' + r.itens.map(x => '<tr><td><b>' + E(x.numero) + '</b></td><td>' + E(new Date(x.emitida_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + '</td><td>' +
        E(x.cod_lote || 'id ' + x.lote_id) + '</td><td>' + E(x.quadra || '—') + '</td><td>' + E(x.inscricao || '—') + '</td><td>' + E(x.zona || '—') + '</td><td>' + E(x.emitida_por_email || '—') + '</td><td><button class="cdt-b" data-em="' + x.id + '">Abrir</button></td></tr>').join('') + '</table></div>' + (r.itens.length === 200 ? '<div class="cdt-nota">As 200 mais recentes: procure para ver as outras.</div>' : '')
        : '<div class="cdt-nota">Nenhuma consulta emitida' + (campo.value.trim() ? ' com esse número, inscrição ou lote' : '') + '.</div>';
    };
    folha.querySelector('#vbe-buscar').onclick = buscar; campo.onkeydown = e => { if (e.key === 'Enter') buscar(); };
    lista.onclick = e => { const b = e.target.closest('[data-em]'); if (b) this.abrirEmitida(+b.dataset.em, campo.value.trim()); };
    await buscar();
  },
  async abrirEmitida(id, q) {
    const C = this._C(), E = x => C.esc(x), d = this._janela('Consulta prévia emitida', '<button class="cdt-b cdt-pri" id="vb-imprimir" disabled>🖨 Imprimir / PDF</button><button class="cdt-b" id="vb-voltar">☰ Emitidas</button>'), folha = d.querySelector('#vb-folha');
    d.querySelector('#vb-voltar').onclick = () => this.abrirEmitidas(q);
    let v; try { v = await this._req('GET', '/viabilidade/emitida/' + id); } catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const S = this._S = { v, desc: {} }, desenhar = () => { const c = folha.querySelector('#vb-doc'); if (c) c.innerHTML = this._doc(S); };
    folha.innerHTML = '<style>' + C._cssDoc() + '</style><div id="vb-doc"></div>'; desenhar();
    const imp = d.querySelector('#vb-imprimir'); imp.disabled = false; imp.onclick = () => this._imprimir(S);
    v.atividades.forEach(a => this._descCnae(a.cnae).then(t => { if (this._S !== S) return; S.desc[a.cnae] = t; desenhar(); }));
  },
  _cssChip() { return '.vb-chip{display:inline-flex;align-items:center;gap:5px;border:1px solid #999;border-radius:10px;padding:1px 8px;font-size:11px;color:#222;background:#fff;white-space:nowrap}.vb-chip i{display:inline-block;width:9px;height:9px;border-radius:2px;-webkit-print-color-adjust:exact;print-color-adjust:exact}'; },
  /** descrição oficial de uma subclasse CNAE: { ok, texto }. Falha de rede não é "código inexistente". */
  _descCnae(c) {
    if (this._cnae[c]) return this._cnae[c];
    const p = fetch('https://servicodados.ibge.gov.br/api/v2/cnae/subclasses/' + c, { signal: AbortSignal.timeout(12000) })
      .then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(j => { const o = Array.isArray(j) ? j[0] : j; return o && o.descricao ? { ok: true, texto: String(o.descricao) } : { ok: false, texto: 'código não encontrado na CNAE (IBGE)' }; })
      .catch(() => { delete this._cnae[c]; return { ok: false, texto: 'descrição indisponível (IBGE não respondeu)' }; });
    this._cnae[c] = p; return p;
  },
  /** lista das subclasses da CNAE (IBGE), baixada uma vez por sessão; também abastece as descrições */
  async _listaCnae() {
    if (this._lcnae) return this._lcnae;
    const r = await fetch('https://servicodados.ibge.gov.br/api/v2/cnae/subclasses', { signal: AbortSignal.timeout(45000) }); if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json(); if (!Array.isArray(j) || !j.length) throw new Error('lista vazia');
    const sem = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    this._lcnae = j.filter(x => x && x.id && x.descricao).map(x => ({ id: String(x.id), d: String(x.descricao), n: sem(x.descricao) })).sort((a, b) => a.id.localeCompare(b.id));
    this._lcnae.forEach(x => { this._cnae[x.id] = Promise.resolve({ ok: true, texto: x.d }); });
    return this._lcnae;
  },
  _croqui(v) {
    const g = v.lote.geometria, aneis = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => p[0]);
    const k = Math.cos(v.lote.lat * Math.PI / 180), P = q => [q[0] * k, -q[1]], todos = aneis.flat().map(P);
    const xs = todos.map(p => p[0]), ys = todos.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1e-9, h = Math.max(...ys) - y0 || 1e-9;
    const W = 300, H = 190, e = Math.min((W - 24) / w, (H - 24) / h), ox = (W - w * e) / 2, oy = (H - h * e) / 2;
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Esboço do contorno do lote">' +
      aneis.map(an => '<path d="' + an.map((q, i) => { const p = P(q); return (i ? 'L' : 'M') + (ox + (p[0] - x0) * e).toFixed(1) + ' ' + (oy + (p[1] - y0) * e).toFixed(1); }).join(' ') + ' Z" fill="#f1f1f1" stroke="#222" stroke-width="1.3"/>').join('') + '</svg>';
  },
  /** o documento da consulta: o que aparece na tela é o que vai para a impressão */
  _doc(S) {
    const C = this._C(), E = x => C.esc(x), N = (v2, c) => C.num(v2, c), v = S.v, z = v.zona, p = (z && z.parametros) || {}, ed = v.edificacao, pa = v.parcelamento, agora = new Date(v.emitida_em);
    const mun = (v.municipio && v.municipio.nome) || '', tem = k => typeof p[k] === 'number', par = k => v.parametros.find(q => q.chave === k), L2 = ed && ed.limites;
    const naoCad = '<span style="color:#666">não cadastrado</span>';
    const efeito = { taxa_ocupacao_pct: () => 'projeção máxima de <b>' + N(L2.area_max_projecao_m2, 2) + ' m²</b>', coef_aproveitamento: () => 'área construída máxima de <b>' + N(L2.area_max_construida_m2, 2) + ' m²</b>',
                     taxa_permeabilidade_pct: () => 'área permeável mínima de <b>' + N(L2.area_permeavel_min_m2, 2) + ' m²</b>' };
    const conf = k => { const c = ed && ed.conferencia.find(x => x.chave === k); return c ? this._chip(c.situacao) + ' <span style="color:#444">' + E(c.texto) + ': ' + (c.encontrado == null ? 'sem medida' : N(c.encontrado, k === 'pavimentos_max' ? 0 : 2) + (k === 'testada_minima_m' ? ' m' : k === 'pavimentos_max' ? '' : ' m²')) + '</span>' : ''; };
    const tes = v.testada.valor_m == null ? '<span style="color:#8f2f00">não obtida</span>' : '<b>' + N(v.testada.valor_m, 2) + ' m</b> ' + (v.testada.origem === 'bic' ? '(BIC do lote)' : '(estimada pela geometria' + (v.testada.logradouro ? ', sobre o eixo de ' + E(v.testada.logradouro) : '') + ')');
    return '<div class="doc"><p style="text-align:center;margin:0;font-size:13px"><b>' + (mun ? 'PREFEITURA MUNICIPAL DE ' + E(mun.toUpperCase()) + (v.municipio.uf ? ' — ' + E(v.municipio.uf) : '') : 'PREFEITURA MUNICIPAL') + '</b></p>' +
      '<h1 style="margin-top:10px">CONSULTA PRÉVIA DE VIABILIDADE' + (v.emissao ? ' Nº ' + E(v.emissao.numero) : '') + '</h1>' +
      '<p style="text-align:right;margin:0 0 8px">Emitida em ' + E(agora.toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })) + '</p>' +
      '<h2>Imóvel</h2><div style="display:flex;gap:12px;align-items:flex-start"><table class="id" style="flex:1">' +
        '<tr><th>Lote</th><td>' + E(v.lote.cod_lote || ('id ' + v.lote.id)) + '</td><th>Quadra</th><td>' + E(v.lote.quadra || '—') + '</td></tr>' +
        '<tr><th>Inscrição</th><td colspan="3">' + E(v.lote.inscricao || '—') + '</td></tr>' +
        '<tr><th>Área</th><td><b>' + N(v.lote.area_m2, 2) + ' m²</b></td><th>Perímetro</th><td>' + N(v.lote.perimetro_m, 2) + ' m</td></tr>' +
        '<tr><th>Testada</th><td colspan="3">' + tes + '</td></tr>' +
        (v.via ? '<tr><th>Via da frente</th><td colspan="3">' + E(v.via.nome) + ' — ' + (v.via.classe ? E(v.via.classe) : 'tipo não informado no cadastro') + '</td></tr>' : '') +
        '<tr><th>Ponto interno</th><td colspan="3">' + N(v.lote.lat, 6) + ', ' + N(v.lote.lon, 6) + ' (SIRGAS 2000)</td></tr></table>' +
        '<div class="croqui bloco">' + this._croqui(v) + '<div style="font-size:9.5px;color:#444">Esboço do contorno do lote, sem escala.</div></div></div>' +
      '<h2>Zoneamento</h2>' + (v.zonas.length ? '<table class="id" id="vbd-zonas"><tr><th>Zona</th><th style="width:auto">Nome</th><th>Área dentro do lote</th><th>Parte do lote</th></tr>' +
          v.zonas.map((x, i) => '<tr><td><b>' + E(x.sigla) + '</b>' + (i === 0 && v.zonas.length > 1 ? ' (considerada)' : '') + '</td><td>' + E((i === 0 && z.nome) || x.nome || '—') + '</td><td>' + N(x.area_m2, 2) + ' m²</td><td>' + N(x.pct, 1) + '%</td></tr>').join('') + '</table>' +
          (v.via && v.via.parametros.length ? '<p class="txt" id="vbd-via" style="margin-top:4px"><b>Tipo da via:</b> em ' + E(v.via.classe) + ', a zona tem parâmetros próprios' + (v.via.base_legal ? ' (' + E(v.via.base_legal) + ')' : '') + '.</p>' : '') +
          (z.base_legal ? '<p class="txt" style="margin-top:4px"><b>Base legal informada no cadastro da zona:</b> ' + E(z.base_legal) + '</p>' : '') + (z.observacao ? '<p class="txt" style="margin-top:2px"><b>Observação da zona:</b> ' + E(z.observacao) + '</p>' : '')
        : '<p class="txt"><b>O lote não está dentro de nenhuma zona cadastrada.</b></p>') +
      (z ? '<h2>Parâmetros urbanísticos da zona ' + E(z.sigla) + ' e resultado para este lote</h2>' +
        (z.regra_cadastrada ? '<table class="id" id="vbd-par"><tr><th style="width:34%">Parâmetro</th><th style="width:18%">Valor da zona</th><th style="width:auto">Para este lote</th></tr>' +
          v.parametros.map(q => '<tr><th style="width:34%">' + E(q.rotulo) + '</th><td>' + (tem(q.chave) ? '<b>' + this._un(q, p[q.chave]) + '</b>' + (v.via && v.via.parametros.includes(q.chave) ? '<br><span style="color:#444">pelo tipo da via</span>' : '') : naoCad) + '</td><td>' +
            (tem(q.chave) ? [efeito[q.chave] ? efeito[q.chave]() : '', conf(q.chave)].filter(Boolean).join(' &nbsp; ') || '<span style="color:#666">informativo (não é conferido pelo sistema)</span>' : '<span style="color:#666">não avaliado</span>') + '</td></tr>').join('') + '</table>'
          : '<p class="txt"><b>A zona ainda não tem parâmetros cadastrados</b>: a consulta mostra só as medidas do lote.</p>') : '') +
      (ed ? '<h2>Edificação</h2>' + (v.edificacoes ? '<table class="id" id="vbd-edif"><tr><th>Edificações cadastradas no lote</th><td>' + v.edificacoes.quantidade + '</td><th>Projeção somada</th><td>' + N(v.edificacoes.projecao_m2, 2) + ' m²</td></tr>' +
            '<tr><th>Área construída estimada</th><td>' + N(v.edificacoes.construida_estimada_m2, 2) + ' m² (projeção × pavimentos)</td><th>Ocupação atual</th><td>' + (ed.saldo && ed.saldo.ocupacao_atual_pct != null ? N(ed.saldo.ocupacao_atual_pct, 2) + '%' : '—') + '</td></tr>' +
            (ed.saldo && ed.saldo.projecao_m2 != null ? '<tr><th>Saldo de projeção</th><td colspan="3">' + (ed.saldo.projecao_m2 >= 0 ? '<b>' + N(ed.saldo.projecao_m2, 2) + ' m²</b> ainda podem ser ocupados' : '<b style="color:#8f2f00">' + N(-ed.saldo.projecao_m2, 2) + ' m² acima</b> do máximo') + '</td></tr>' : '') +
            (ed.saldo && ed.saldo.construida_m2 != null ? '<tr><th>Saldo de área construída</th><td colspan="3">' + (ed.saldo.construida_m2 >= 0 ? '<b>' + N(ed.saldo.construida_m2, 2) + ' m²</b> ainda podem ser construídos' : '<b style="color:#8f2f00">' + N(-ed.saldo.construida_m2, 2) + ' m² acima</b> do máximo') + '</td></tr>' : '') + '</table>'
          : '<p class="txt">O cadastro de edificações não está habilitado neste ambiente: não há conferência com o que já existe no lote.</p>') : '') +
      (pa ? '<h2>Parcelamento ou desmembramento</h2>' + (pa.avaliavel ? '<table class="id" id="vbd-parc">' +
            '<tr><th>Pela área mínima</th><td>' + (pa.max_por_area == null ? naoCad : 'cabem <b>' + pa.max_por_area + '</b> (' + N(v.lote.area_m2, 2) + ' m² ÷ ' + N(pa.lote_minimo_m2, 2) + ' m²)') + '</td></tr>' +
            '<tr><th>Pela testada mínima</th><td>' + (pa.testada_minima_m == null ? naoCad : pa.max_por_testada == null ? '<span style="color:#8f2f00">sem a testada do lote não dá para conferir</span>' : 'cabem <b>' + pa.max_por_testada + '</b> (' + N(v.testada.valor_m, 2) + ' m ÷ ' + N(pa.testada_minima_m, 2) + ' m)') + '</td></tr>' +
            '<tr><th>Resultado</th><td>' + (pa.max_lotes == null ? this._chip('sem_dado') : pa.divisivel ? this._chip('atende') + ' o lote comporta até <b>' + pa.max_lotes + ' lotes</b> com frente para o mesmo logradouro' : this._chip('nao_atende') + ' o lote não comporta divisão em dois lotes que atendam aos mínimos') + '</td></tr>' +
            (pa.pretendido ? '<tr><th>Pedido: ' + pa.pretendido.lotes + ' lotes</th><td>' + this._chip(pa.pretendido.situacao) + ' área média de ' + N(pa.pretendido.area_media_m2, 2) + ' m²' + (pa.pretendido.testada_media_m != null ? ' e testada média de ' + N(pa.pretendido.testada_media_m, 2) + ' m' : '') + ' por lote</td></tr>' : '') + '</table>' +
            '<div style="font-size:10px;color:#444;margin-top:2px">Conta feita com lotes iguais, de frente para o mesmo logradouro. A forma do lote, vias novas, áreas públicas e as demais exigências da lei de parcelamento não entram nesta conta.</div>'
          : '<p class="txt">' + E(pa.motivo.charAt(0).toUpperCase() + pa.motivo.slice(1)) + ': o parcelamento não é avaliado.</p>') : '') +
      (v.atividades.length ? '<h2>Atividades econômicas (CNAE)</h2><table class="v" id="vbd-atv"><thead><tr><th>CNAE</th><th>Descrição (IBGE)</th><th>Situação na zona ' + E(z ? z.sigla : '') + '</th><th>Linha da tabela aplicada</th><th>Condição</th></tr></thead><tbody>' +
          v.atividades.map(a => { const dd = S.desc[a.cnae]; return '<tr><td class="g">' + E(a.cnae_formatado) + '</td><td>' + (dd ? (dd.ok ? E(dd.texto) : '<span style="color:#8f2f00">' + E(dd.texto) + '</span>') : '<span style="color:#666">buscando…</span>') + '</td><td>' + this._chip(z ? a.situacao : 'sem_dado') + '</td><td class="g">' + E(a.regra_cnae || '—') + '</td><td>' + E(a.condicao || '—') + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
      '<h2>Observações</h2><ul class="obs" id="vbd-obs">' + v.avisos.map(a => '<li>' + E(a) + '</li>').join('') +
        '<li>Consulta prévia e informativa, feita com os parâmetros cadastrados no sistema para a zona e com as medidas do cadastro. Não substitui a análise do setor técnico nem dispensa licença, alvará ou aprovação de projeto.</li>' +
        '<li>Áreas e perímetro medidos no plano UTM ' + E(v.src.fuso) + ' (SIRGAS 2000, EPSG:' + v.src.epsg + ').</li></ul>' +
      '<div class="rod">Emitida pelo SGA' + ((v.emissao ? v.emissao.por : S.email) ? ' por ' + E(v.emissao ? v.emissao.por : S.email) : '') + ' em ' + E(agora.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + ' · lote id ' + v.lote.id + '</div></div>';
  },
};
window.ViabilidadeCadastro = ViabilidadeCadastro;

/**
 * SGA — Croqui de localização do imóvel (F128; Planalto nº 6, obrigatório)
 *
 * A folha A4 com o mapa principal dentro dela: o próprio mapa vai para a folha, com as camadas que estão ligadas, e volta ao lugar ao fechar. A pessoa arrasta o mapa,
 * escolhe a escala, liga e desliga camadas e marca o que sai de cada parte: lote, unidades, boletim territorial, boletins prediais e proprietários. Na impressão (ou no
 * PDF da impressora do navegador), o mapa vira uma imagem com três vezes a resolução da tela.
 *
 * Só sai o que o servidor manda para quem está usando: campo sensível do BIC e proprietário, só para o administrador e os técnicos responsáveis, e começam desmarcados.
 * As zonas de risco do protótipo (valores sintéticos) não entram no croqui.
 */
window.CroquiLocalizacao = {
  ESCALAS: [100, 200, 250, 500, 750, 1000, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000],
  LARGURA: { retrato: 680, paisagem: 1009 },          // 180 e 267 mm a 96 pontos por polegada, a medida da folha impressa
  MAX_UNIDADES: 10,                                   // até aqui, as unidades já entram marcadas
  _s: null,
  _C() { return window.CadastroMapa; },
  _q(id) { return document.getElementById(id); },
  esc(x) { return this._C().esc(x); },

  /** metros no terreno por ponto da tela (elipsoide GRS 80), na latitude e no zoom do mapa: a média das duas direções, que diferem menos de 0,4% */
  _mpp(lat, z) { const f = lat * Math.PI / 180, e2 = 0.0066943800229, w = 1 - e2 * Math.sin(f) ** 2; return 2 * Math.PI * Math.cos(f) * 6378137 * Math.sqrt((1 - e2) / (w * w)) / (256 * 2 ** z); },
  _zoomDa(escala, lat) { return Math.log2(this._mpp(lat, 0) / (escala * 0.0254 / 96)); },
  _escalaDo(z, lat) { return this._mpp(lat, z) * 96 / 0.0254; },

  async abrir(loteId, op) {
    const C = this._C(), m = C && C._map; if (!m || this._s) return; op = op || {}; let f, un = [], bic = null; const pega = c => C._get(c).catch(e => ({ erro: e.message }));
    try { [f, un, bic] = await Promise.all([C._get('/lote/' + loteId), pega('/lote/' + loteId + '/edificacoes'), pega('/bic/lote/' + loteId)]); } catch (e) { return C._status('Croqui: ' + e.message, true); }
    if (this._s || !document.getElementById('p-mapa')) return; this._css(); let salvo = {}; try { salvo = JSON.parse(localStorage.getItem(FerramentasMapa._impChave()) || '{}') || {}; } catch (_) {}
    const s = this._s = { f, un: un.edificacoes || [], bic: bic.campos ? bic : null, bics: {}, pes: null, fora: new Set(['extras', 'pes', 'un0']), marcadas: new Set(), logo: /^data:image\//.test(salvo.logo || '') ? salvo.logo : '', folha: 'retrato', alto: 400, titulo: 'Croqui de localização', obs: '', desfaz: [], unica: op.edificacao || null, mun: ((window.SGA && SGA.config && SGA.config.municipioAtivo) || {}).nome || '' };
    s.un.forEach(u => { if (op.edificacao ? u.id === op.edificacao : s.un.length <= this.MAX_UNIDADES) s.marcadas.add(u.id); }); Object.keys(f.atributos || {}).forEach(k => s.fora.add('extras.' + k)); if (s.bic) s.bic.campos.forEach(c => { if (c.sensivel) s.fora.add('bic.' + c.chave); });
    const d = document.createElement('div'); d.id = 'crq-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Croqui de localização</b><span style="flex:1"></span><button class="cdt-b cdt-pri" id="crq-print">🖨 Imprimir / salvar em PDF</button><button class="cdt-b" id="crq-fechar">Fechar</button></div><div id="crq-msg" role="status"></div><div class="crq-corpo"><div class="cdt-folha crq-op" id="crq-op"></div><div class="crq-mesa"><div class="crq-folha" id="crq-folha"><div class="doc"><div id="crq-cab"></div><div id="crq-quadro"><div id="crq-mapa"></div><div id="crq-sobre" aria-hidden="true"></div></div><div id="crq-pe"></div><div id="crq-dados"></div></div></div></div></div></div>';
    const st = document.createElement('style'); st.textContent = C._cssDoc().replace(/(^|\})([^{}]+)/g, (t, a, b) => a + b.split(',').map(x => '#crq-folha ' + x.trim()).join(',')) + this.CSS_DOC; d.appendChild(st);
    this._q('crq-fechar').onclick = () => this.fechar(); this._q('crq-print').onclick = () => this.imprimir(); d.onkeydown = ev => { if (ev.key === 'Escape') this.fechar(); };
    this._trazMapa(m); this._opcoes(); this._cabecalho(); this._tamanho(); this._enquadrar(); this._pe(); this._dados(); s.marcadas.forEach(i => this._lerBic(i)); this._q('crq-fechar').focus();
  },
  fechar() {
    const s = this._s; if (!s) return; this._s = null; s.desfaz.reverse().forEach(f => { try { f(); } catch (e) { console.warn('[croqui]', e); } }); const d = this._q('crq-modal'); if (d) d.remove(); const p = this._q('crq-print-q'); if (p) p.remove();
  },
  _msg(t, erro) { const m = this._q('crq-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },

  /* ── o mapa principal na folha ───────────────────────────────────────── */
  _trazMapa(m) {
    const s = this._s, C = this._C(), el = m.getContainer(), marco = document.createComment('mapa no croqui'), c = m.getCenter(), z = m.getZoom(), o = m.options, antes = { zoomSnap: o.zoomSnap, maxZoom: o.maxZoom, zoomDelta: o.zoomDelta }, tinhaMax = Object.hasOwn(o, 'maxZoom');
    // desfeito na ordem inversa: a vista volta por último, com o mapa já no lugar
    const volta = () => { m.invalidateSize({ animate: false, pan: false }); m.setView(c, z, { animate: false }); };
    s.desfaz.push(() => { volta(); setTimeout(() => { if (!this._s) volta(); }, 120); });          // de novo depois que as barras de botões se acomodam, porque elas mudam a altura do mapa
    s.desfaz.push(() => { o.zoomSnap = antes.zoomSnap; o.zoomDelta = antes.zoomDelta; if (tinhaMax) o.maxZoom = antes.maxZoom; else delete o.maxZoom; });
    el.parentNode.insertBefore(marco, el); this._q('crq-mapa').appendChild(el); s.desfaz.push(() => { if (marco.parentNode) marco.replaceWith(el); }); if (m.closePopup) m.closePopup();
    o.zoomSnap = 0; o.zoomDelta = 0.5; o.maxZoom = 23; const vivos = new Map();
    // além do zoom do mapa de fundo, as imagens dele são ampliadas em vez de sumir
    const amplia = l => { if (!(l instanceof L.TileLayer) || vivos.has(l) || !(l.options.maxZoom < 23)) return; vivos.set(l, [l.options.maxZoom, l.options.maxNativeZoom]); l.options.maxNativeZoom = l.options.maxNativeZoom == null ? l.options.maxZoom : Math.min(l.options.maxNativeZoom, l.options.maxZoom); l.options.maxZoom = 23; };
    m.eachLayer(amplia); const entra = e => { amplia(e.layer); }; m.on('layeradd', entra); s.desfaz.push(() => { m.off('layeradd', entra); vivos.forEach((v, l) => { l.options.maxZoom = v[0]; l.options.maxNativeZoom = v[1]; }); });
    // o destaque amarelo da ficha dá lugar ao contorno do croqui
    const sel = C._sel; if (sel && m.hasLayer(sel)) { m.removeLayer(sel); s.desfaz.push(() => { if (C._sel === sel) sel.addTo(m); }); }
    const marca = L.geoJSON(s.f.geometria, { interactive: false, style: { color: '#c62828', weight: 3, fillColor: '#c62828', fillOpacity: 0.12 } }).addTo(m); s.desfaz.push(() => marca.remove()); s.limites = marca.getBounds();
    if (s.unica) C._get('/edificacao/' + s.unica).then(e => { if (this._s !== s) return; const u = L.geoJSON(e.geometria, { interactive: false, style: { color: '#c62828', weight: 2, fillColor: '#c62828', fillOpacity: 0.45 } }).addTo(m); s.desfaz.push(() => u.remove()); }, () => {});
    const risco = this._q('lb-risco'); if (risco && /\bon\b/.test(risco.className)) { risco.click(); s.desfaz.push(() => risco.click()); }
    const mexeu = () => { if (this._s === s) this._escalaMudou(); }; m.on('zoomend moveend', mexeu); s.desfaz.push(() => m.off('zoomend moveend', mexeu));
  },
  _tamanho() {
    const s = this._s, m = this._C()._map, w = this.LARGURA[s.folha], c = m.getCenter(), z = m.getZoom(), q = this._q('crq-quadro'); q.style.width = w + 'px'; q.style.height = s.alto + 'px'; this._q('crq-folha').style.width = w + 'px';
    m.invalidateSize({ animate: false, pan: false }); m.setView(c, z, { animate: false });
  },
  /** o lote no centro, na maior escala da lista em que ele ocupa até 40% do quadro */
  _enquadrar() {
    const s = this._s, b = s.limites, c = b.getCenter(), k = Math.PI / 180 * 6378137, l = (b.getEast() - b.getWest()) * k * Math.cos(c.lat * Math.PI / 180), a = (b.getNorth() - b.getSouth()) * k, mm = 0.0254 / 96, n = Math.max(l / (this.LARGURA[s.folha] * 0.4 * mm), a / (s.alto * 0.4 * mm));
    this._irPara(this.ESCALAS.find(e => e >= n) || Math.ceil(n), c);
  },
  _irPara(escala, centro) { this._msg(''); const m = this._C()._map, c = centro || m.getCenter(); m.setView(c, this._zoomDa(escala, c.lat), { animate: false }); },
  _escala() { const m = this._C()._map, n = this._escalaDo(m.getZoom(), m.getCenter().lat), perto = this.ESCALAS.find(e => Math.abs(e - n) / e < 0.004); return perto || (n >= 1000 ? Math.round(n / 10) * 10 : Math.round(n)); },
  _escalaMudou() { const n = this._escala(), i = this._q('crq-escala'), l = this._q('crq-lista-esc'); if (i && document.activeElement !== i) i.value = n; if (l) l.value = this.ESCALAS.includes(n) ? n : ''; this._pe(); this._camadas(); },

  /* ── opções ──────────────────────────────────────────────────────────── */
  _opcoes() {
    const s = this._s, E = x => this.esc(x), el = this._q('crq-op'), sel = (a, b) => (a === b ? ' selected' : '');
    el.innerHTML = '<b>Mapa</b><div class="cdt-nota">Arraste o mapa para ajustar a posição; a roda do mouse muda a escala.</div><label>Escala 1:<input type="number" id="crq-escala" min="50" max="1000000" step="1"></label><label>Escalas usuais<select id="crq-lista-esc"><option value="">outra</option>' + this.ESCALAS.map(e => '<option value="' + e + '">1:' + e.toLocaleString('pt-BR') + '</option>').join('') + '</select></label><div class="cdt-acoes"><button class="cdt-b" id="crq-centro">◎ Centralizar o lote</button></div>' +
      '<label>Folha<select id="crq-orient"><option value="retrato"' + sel(s.folha, 'retrato') + '>A4 em pé</option><option value="paisagem"' + sel(s.folha, 'paisagem') + '>A4 deitada</option></select></label><label>Altura do mapa<select id="crq-alto">' + [[280, 'Baixa'], [400, 'Média'], [540, 'Alta'], [760, 'Folha quase inteira']].map(([v, t]) => '<option value="' + v + '"' + sel(s.alto, v) + '>' + t + '</option>').join('') + '</select></label>' +
      '<b>Camadas do mapa</b><div id="crq-camadas"></div><b>Texto</b><label>Título<input type="text" id="crq-tit" maxlength="120" value="' + E(s.titulo) + '"></label><label class="crq-bl">Observação<textarea id="crq-obs" maxlength="1000" rows="3">' + E(s.obs) + '</textarea></label>' + (s.logo ? '<label class="crq-c"><input type="checkbox" id="crq-logo" checked> Brasão do cabeçalho de impressão</label>' : '') + '<b>Informações</b><div id="crq-info"></div>';
    const q = i => this._q(i), num = () => { const n = Math.round(+q('crq-escala').value); if (n >= 50 && n <= 1e6) this._irPara(n); else this._msg('Use uma escala de 1:50 a 1:1.000.000.', true); }; q('crq-escala').onchange = () => { this._msg(''); num(); q('crq-escala').value = this._escala(); }; q('crq-lista-esc').onchange = ev => { if (ev.target.value) { this._irPara(+ev.target.value); q('crq-escala').value = this._escala(); } };
    q('crq-centro').onclick = () => this._irPara(this._escalaDo(this._C()._map.getZoom(), s.limites.getCenter().lat), s.limites.getCenter()); q('crq-orient').onchange = ev => { s.folha = ev.target.value; this._tamanho(); this._pe(); }; q('crq-alto').onchange = ev => { s.alto = +ev.target.value; this._tamanho(); this._pe(); };
    q('crq-tit').oninput = ev => { s.titulo = ev.target.value; this._cabecalho(); }; q('crq-obs').oninput = ev => { s.obs = ev.target.value; this._dados(); }; if (q('crq-logo')) q('crq-logo').onchange = ev => { s.semLogo = !ev.target.checked; this._cabecalho(); }; this._camadas(); this._info();
  },
  /** as camadas do painel e as dos botões de monitoramento: { id, nome, on, fora, svg, mexer } */
  _lista() {
    const K = window.CamadasMapa, z = K._map.getZoom(), cs = K.lista().filter(c => c.tipo !== 'desenho' || c.ativa).map(c => { const fx = K._faixa(c), on = !!(c.ativa || c.fora || c.ligada); return { id: c.id, nome: c.nome, on, fora: on && (z < fx[0] || z > fx[1]), tipo: c.tipo, svg: on ? SimboloCamada.svg(K._geom(c), K.estilo(c)) : '', mexer: () => K.alternar(c.id) }; });
    document.querySelectorAll('#p-mapa .map-toolbar button.layer-btn').forEach(b => { if (/^(lb|lc)-/.test(b.id) && b.id !== 'lb-risco' && /\bon(-|\b)/.test(b.className)) cs.push({ id: 'bt:' + b.id, nome: b.textContent.replace(/^[^\p{L}]+/u, ''), on: true, fora: false, tipo: 'botao', svg: '', mexer: () => b.click() }); }); return cs;
  },
  _camadas() {
    const s = this._s, el = this._q('crq-camadas'); if (!el) return; const l = this._lista(), vistos = s.vistos = s.vistos || new Map(); l.forEach(c => { if (c.on || c.tipo === 'cadastro') vistos.set(c.id, c.nome); });
    // o que foi desligado aqui continua na lista, para poder voltar
    const h = [...vistos].map(([id, nome]) => { const c = l.find(x => x.id === id), on = !!(c && c.on); return '<label class="crq-c"><input type="checkbox" data-cam="' + this.esc(id) + '"' + (on ? ' checked' : '') + '> ' + (on ? c.svg : '') + ' ' + this.esc(nome) + (c && c.fora ? ' <span class="cdt-cinza">(não aparece nesta escala)</span>' : '') + '</label>'; }).join('') || '<div class="cdt-nota">Nenhuma camada ligada.</div>';
    if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; el.querySelectorAll('[data-cam]').forEach(i => { i.onchange = () => this._alternar(i.dataset.cam); }); this._pe(); }
  },
  _alternar(id) {
    const s = this._s, c = this._lista().find(x => x.id === id), b = id.startsWith('bt:') && this._q(id.slice(3)), mexer = c ? c.mexer : b ? () => b.click() : null; if (!mexer) return; if (!s.trocas) { s.trocas = new Set(); s.desfaz.push(() => s.trocas.forEach(f => f())); }
    const ja = [...s.trocas].find(f => f.id === id); if (ja) s.trocas.delete(ja); else s.trocas.add(Object.assign(() => (b ? b.click() : window.CamadasMapa.alternar(id)), { id })); mexer(); setTimeout(() => { if (this._s === s) this._camadas(); }, 150); setTimeout(() => { if (this._s === s) this._camadas(); }, 1500);
  },

  /* ── a folha ─────────────────────────────────────────────────────────── */
  _cabecalho() { const s = this._s, E = x => this.esc(x), logo = s.logo && !s.semLogo; this._q('crq-cab').innerHTML = (logo ? '<img src="' + E(s.logo) + '" alt="">' : '') + '<div><h1>' + E(s.titulo.trim() || 'Croqui de localização') + '</h1>' + (s.mun ? '<p>Município de ' + E(s.mun) + '</p>' : '') + '</div>'; },
  _pe() {
    const s = this._s, el = this._q('crq-pe'); if (!el || !s) return; const m = this._C()._map, E = x => this.esc(x), n = this._escala(), w = this.LARGURA[s.folha], alvo = w * 0.25 * this._mpp(m.getCenter().lat, m.getZoom()), base = 10 ** Math.floor(Math.log10(alvo)), v = [5, 2, 1].map(f => f * base).find(x => x <= alvo) || base, px = v / this._mpp(m.getCenter().lat, m.getZoom());
    this._q('crq-sobre').innerHTML = '<svg class="crq-n" width="30" height="40" viewBox="0 0 30 40"><path d="M15 2 L23 26 L15 21 L7 26 Z" fill="#111" stroke="#fff" stroke-width="1.5"/><text x="15" y="38" text-anchor="middle" font-family="Arial" font-weight="700" font-size="12" fill="#111" stroke="#fff" stroke-width="3" paint-order="stroke">N</text></svg>' +
      '<svg class="crq-b" width="' + (px + 60).toFixed(1) + '" height="24"><rect x="4" y="13" width="' + (px / 2).toFixed(2) + '" height="6" fill="#111" stroke="#111"/><rect x="' + (4 + px / 2).toFixed(2) + '" y="13" width="' + (px / 2).toFixed(2) + '" height="6" fill="#fff" stroke="#111"/><g font-family="Arial" font-size="10" fill="#111" stroke="#fff" stroke-width="3" paint-order="stroke"><text x="2" y="10">0</text><text x="' + (px - 6).toFixed(1) + '" y="10">' + v.toLocaleString('pt-BR') + ' m</text></g></svg>';
    const b = window.CamadasMapa._baseAtual(), cred = b && b.options.attribution ? String(b.options.attribution).replace(/<[^>]+>/g, '') : '', on = this._lista().filter(c => c.on && !c.fora);
    const h = '<div class="crq-esc"><b>Escala 1:' + n.toLocaleString('pt-BR') + '</b> · SIRGAS 2000 · norte geográfico para cima. Para manter a escala, imprima em tamanho real (100%).</div>' + (on.length ? '<div class="crq-leg"><span><i class="crq-im"></i> Imóvel</span>' + on.map(c => '<span>' + (c.svg || '') + ' ' + E(c.nome) + '</span>').join('') + '</div>' : '') + (cred ? '<div class="crq-cred">Mapa de fundo: ' + E(cred) + '</div>' : '');
    if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
  },
  _nomeUn(u) { return u.unidade ? 'Unidade ' + u.unidade : 'Edificação nº ' + u.id; },
  _txt(c, v) { return window.BicCadastro._valorTexto(c, v); },
  /** as partes da folha: [{ chave, nome, campos: [[chave, rótulo, valor já em HTML, sensível]] }] */
  _partes() {
    const s = this._s, f = s.f, C = this._C(), E = x => this.esc(x), N = (v, c) => C.num(v, c), cheio = v => v != null && v !== '';
    const p = [{ chave: 'lote', nome: 'Lote', campos: [['inscricao', 'Inscrição imobiliária', f.inscricao ? E(f.inscricao) : 'não informada na base'], ['cod', 'Código do lote', E(f.cod_lote || '—')], ['quadra', 'Quadra', f.quadra ? E(f.quadra.nome) : '—'], ['area', 'Área', N(f.area_m2, 2) + ' m²'], ['per', 'Perímetro', N(f.perimetro_m, 2) + ' m'], ['log', 'Logradouros', f.logradouros.length ? f.logradouros.map(r => E(r.nome)).join(', ') : '—'],
      ['utm', 'Centro (UTM ' + E(f.src.fuso) + ')', 'E ' + N(f.centro.e, 2) + ' m, N ' + N(f.centro.n, 2) + ' m'], ['geo', 'Centro (geográfica)', C.gmsGeo(f.centro.lat, 'lat') + ', ' + C.gmsGeo(f.centro.lon, 'lon')]] }];
    const ex = Object.keys(f.atributos || {}).filter(k => cheio(f.atributos[k])); if (ex.length) p.push({ chave: 'extras', nome: 'Outros dados do arquivo de origem', campos: ex.map(k => [k, E(k), E(typeof f.atributos[k] === 'object' ? JSON.stringify(f.atributos[k]) : f.atributos[k])]) });
    if (s.bic) p.push({ chave: 'bic', nome: 'Boletim territorial (BIC do lote)', restritos: s.bic.restritos, campos: s.bic.campos.filter(c => cheio(s.bic.valores[c.chave])).map(c => [c.chave, E(c.rotulo), this._txt(c, s.bic.valores[c.chave]), c.sensivel]) });
    const pred = new Map(); let rest = 0; s.marcadas.forEach(i => { const b = s.bics[i]; if (b && b.campos) { rest += b.restritos; b.campos.forEach(c => { if (cheio(b.valores[c.chave]) && !pred.has(c.chave)) pred.set(c.chave, c); }); } });
    if (s.un.length) p.push({ chave: 'pred', nome: 'Boletins prediais (BIC das unidades)', restritos: rest, campos: [...pred.values()].map(c => [c.chave, E(c.rotulo), null, c.sensivel]) }); return p;
  },
  _on(parte, campo) { const f = this._s.fora; return !f.has(parte) && (campo == null || !f.has(parte + '.' + campo)); },
  _info() {
    const s = this._s, el = this._q('crq-info'); if (!el) return; const E = x => this.esc(x), abertos = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.p));
    const cx = (k, on, t) => '<label class="crq-c"><input type="checkbox" data-k="' + E(k) + '"' + (on ? ' checked' : '') + '> ' + t + '</label>', bloco = (k, t, dentro, extra) => '<details data-p="' + k + '"' + (abertos.has(k) ? ' open' : '') + '><summary>' + '<input type="checkbox" data-k="' + k + '" aria-label="' + E(t) + '"' + (s.fora.has(k) ? '' : ' checked') + '> ' + E(t) + '</summary>' + dentro + (extra || '') + '</details>';
    const nota = n => (n ? '<div class="cdt-nota">🔒 ' + n + (n === 1 ? ' campo restrito' : ' campos restritos') + ' ao administrador e aos técnicos responsáveis.</div>' : ''), ps = this._partes(), blocos = ps.map(p => bloco(p.chave, p.nome, p.campos.map(c => cx(p.chave + '.' + c[0], !s.fora.has(p.chave + '.' + c[0]), c[1] + (c[3] ? ' 🔒' : ''))).join('') || '<div class="cdt-nota">Nada preenchido.</div>', nota(p.restritos)));
    if (s.un.length) blocos.splice(ps.findIndex(p => p.chave === 'pred'), 0, bloco('un', 'Unidades e edificações (' + s.un.length + ')', s.un.map(u => '<label class="crq-c"><input type="checkbox" data-un="' + u.id + '"' + (s.marcadas.has(u.id) ? ' checked' : '') + '> ' + E(this._nomeUn(u)) + '</label>').join('')));
    blocos.push(bloco('pes', 'Proprietários e outras pessoas', s.pes && s.pes.restrito ? '<div class="cdt-nota">🔒 Só o administrador e os técnicos responsáveis veem.</div>' : '<div class="cdt-nota">Sai o nome e o papel, sem CPF nem contato.</div>')); el.innerHTML = blocos.join('');
    el.querySelectorAll('[data-k]').forEach(i => { i.onclick = ev => ev.stopPropagation(); i.onchange = () => { const k = i.dataset.k; if (i.checked) s.fora.delete(k); else s.fora.add(k); if (k === 'pes' && i.checked) this._lerPessoas(); this._dados(); }; });
    el.querySelectorAll('[data-un]').forEach(i => { i.onchange = () => { const u = +i.dataset.un; if (i.checked) { s.marcadas.add(u); this._lerBic(u); } else s.marcadas.delete(u); this._info(); this._dados(); }; });
  },
  async _lerBic(id) {
    const s = this._s; if (!s.bic || s.bics[id]) return; s.bics[id] = {}; let b; try { b = await this._C()._get('/bic/edificacao/' + id); } catch (e) { delete s.bics[id]; if (this._s === s) this._msg('Boletim da edificação nº ' + id + ': ' + e.message, true); return; }
    if (this._s !== s) return; s.bics[id] = b; b.campos.forEach(c => { if (c.sensivel && !(s.sensVistos = s.sensVistos || new Set()).has(c.chave)) { s.sensVistos.add(c.chave); s.fora.add('pred.' + c.chave); } }); this._info(); this._dados();
  },
  async _lerPessoas() { const s = this._s; if (s.pes) return; let p; try { p = await this._C()._get('/lote/' + s.f.id + '/pessoas'); } catch (e) { if (this._s === s) this._msg('Proprietários: ' + e.message, true); return; } if (this._s !== s) return; s.pes = p; this._info(); this._dados(); },
  _dados() {
    const s = this._s, el = this._q('crq-dados'); if (!el || !s) return; const E = x => this.esc(x), N = (v, c) => (v == null ? '—' : this._C().num(v, c)), ps = this._partes();
    const pares = l => { let h = '<table class="id crq-t">'; for (let i = 0; i < l.length; i += 2) h += '<tr>' + [l[i], l[i + 1]].map(c => (c ? '<th>' + c[1] + '</th><td' + (l.length === 1 || (i === l.length - 1 && c === l[i]) ? ' colspan="3"' : '') + '>' + c[2] + '</td>' : '')).join('') + '</tr>'; return h + '</table>'; };
    const uns = s.un.filter(u => s.marcadas.has(u.id)), h = []; ps.filter(p => p.chave !== 'pred').forEach(p => { const l = p.campos.filter(c => this._on(p.chave, c[0])); if (this._on(p.chave) && l.length) h.push('<div class="bloco"><h2>' + E(p.nome) + '</h2>' + pares(l) + '</div>'); });
    if (this._on('un') && uns.length) h.push('<h2>Unidades e edificações</h2><table class="v"><thead><tr><th>Unidade</th><th>Inscrição</th><th>Número predial</th><th>Situação</th><th>Pavimentos</th><th>Área de projeção</th></tr></thead><tbody>' + uns.map(u => '<tr><td>' + E(this._nomeUn(u)) + '</td><td>' + E(u.inscricao || '—') + '</td><td>' + E(u.numero_predial || '—') + '</td><td>' + E(u.situacao || '—') + '</td><td>' + E(u.pavimentos || '—') + '</td><td class="n">' + N(u.area_projecao_m2, 2) + ' m²</td></tr>').join('') + '</tbody></table>');
    if (this._on('pred')) uns.forEach(u => { const b = s.bics[u.id]; if (!b || !b.campos) return; const l = b.campos.filter(c => b.valores[c.chave] != null && b.valores[c.chave] !== '' && this._on('pred', c.chave)).map(c => [c.chave, E(c.rotulo), this._txt(c, b.valores[c.chave])]); if (l.length) h.push('<div class="bloco"><h2>Boletim predial: ' + E(this._nomeUn(u)) + '</h2>' + pares(l) + '</div>'); });
    if (this._on('pes') && s.pes && !s.pes.restrito && s.pes.itens.length) h.push('<div class="bloco"><h2>Proprietários e outras pessoas</h2>' + pares(s.pes.itens.map(x => [x.vinculo_id, E(window.BicCadastro.PAPEIS[x.papel] || x.papel), E(x.nome) + (x.percentual != null ? ' (' + N(x.percentual, 2) + '%)' : '')])) + '</div>');
    if (s.obs.trim()) h.push('<div class="bloco"><h2>Observação</h2><p class="crq-obs">' + E(s.obs.trim()) + '</p></div>'); el.innerHTML = h.join('') + '<div class="rod">Emitido pelo SGA em ' + E(new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + (this._eu() ? ' por ' + E(this._eu()) : '') + '. Medidas da base cadastral, sem valor de levantamento topográfico.</div>';
  },
  _eu() { try { return ((window.Auth && Auth.sessao && Auth.sessao()) || {}).email || ''; } catch (_) { return ''; } },

  /* ── impressão ───────────────────────────────────────────────────────── */
  /** espera os blocos do fundo e das camadas terminarem de chegar (até 8 s) */
  async _pronto() { const m = this._C()._map, t0 = Date.now(), espera = ms => new Promise(r => setTimeout(r, ms)); await espera(300); while (Date.now() - t0 < 8000) { let c = false; m.eachLayer(l => { if (l.isLoading && l.isLoading()) c = true; }); if (!c) return true; await espera(200); } return false; },
  /** o documento pronto para imprimir, com o mapa em imagem */
  async _documento() {
    const s = this._s, blob = await window.CamadasMapa.gerarPNG({ k: 3, semFaixa: true }), img = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => erro(new Error('a imagem do mapa não pôde ser lida')); r.readAsDataURL(blob); }); if (this._s !== s) return null;
    const c = this._q('crq-folha').cloneNode(false); c.innerHTML = '<div class="doc"></div>'; const doc = c.firstChild; for (const i of ['crq-cab', 'crq-quadro', 'crq-pe', 'crq-dados']) { const n = this._q(i).cloneNode(i !== 'crq-quadro'); if (i === 'crq-quadro') { const g = document.createElement('img'); g.id = 'crq-img'; g.alt = 'Mapa'; g.src = img; n.append(g, this._q('crq-sobre').cloneNode(true)); } doc.appendChild(n); }
    return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + this.esc('Croqui de localização - lote ' + (s.f.cod_lote || s.f.id) + (s.f.quadra ? ' - quadra ' + s.f.quadra.nome : '')) + '</title><style>@page{size:A4 ' + (s.folha === 'paisagem' ? 'landscape' : 'portrait') + ';margin:10mm 15mm}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}' + this._C()._cssDoc() + this.CSS_DOC + '</style></head><body>' + c.outerHTML + '</body></html>';
  },
  async imprimir() {
    const s = this._s, b = this._q('crq-print'); b.disabled = true; this._msg('Preparando a folha…');
    try {
      const pronto = await this._pronto(); if (this._s !== s) return; const html = await this._documento(); if (!html) return; const velho = this._q('crq-print-q'); if (velho) velho.remove();
      const q = document.createElement('iframe'); q.id = 'crq-print-q'; q.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(q); const d = q.contentWindow.document; d.open(); d.write(html); d.close(); await Promise.all([...d.images].map(i => i.decode().catch(() => {}))); if (this._s !== s) return;
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'croqui de localização do lote ' + s.f.id); this._msg(pronto ? '' : 'Parte do mapa não terminou de carregar: confira a folha antes de imprimir.', !pronto); q.contentWindow.focus(); q.contentWindow.print();
    } catch (e) { if (this._s === s) this._msg('Não foi possível montar a folha: ' + e.message + '.', true); }
    finally { if (this._s === s) b.disabled = false; }
  },

  CSS_DOC: '#crq-cab{display:flex;align-items:center;gap:12px;margin:0 0 6px}#crq-cab img{height:56px;max-width:150px;object-fit:contain}#crq-cab>div{flex:1}.doc #crq-cab h1{margin:0;text-align:center}#crq-cab p{margin:1px 0 0;text-align:center}#crq-quadro{position:relative;overflow:hidden;border:0;outline:1px solid #333}#crq-img{display:block;width:100%;height:100%}#crq-sobre{position:absolute;inset:0;pointer-events:none;z-index:900}.crq-n{position:absolute;right:8px;top:8px}.crq-b{position:absolute;left:6px;bottom:4px;overflow:visible}' +
    '#crq-pe{font-size:10.5px;margin:4px 0 2px}.crq-leg{display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:3px}.crq-leg span{display:inline-flex;align-items:center;gap:4px}.crq-im{display:inline-block;width:16px;height:10px;border:2px solid #c62828;background:rgba(198,40,40,.12);box-sizing:border-box}.crq-cred{color:#555;font-size:9px;margin-top:2px}.doc table.crq-t{table-layout:fixed}.doc table.crq-t th{white-space:normal!important;width:18%;overflow-wrap:anywhere}.doc table.crq-t td{overflow-wrap:anywhere}.crq-obs{white-space:pre-wrap;margin:0;overflow-wrap:anywhere}',
  _css() {
    if (this._q('crq-css')) return; const st = document.createElement('style'); st.id = 'crq-css';
    st.textContent = this._C().escopo('#crq-modal', ['.cdt-jan{width:98vw;max-width:none;height:96vh;display:flex;flex-direction:column}', '#crq-msg{font-size:12.5px;min-height:18px;padding:2px 12px;background:#fff}', '.crq-corpo{flex:1;display:grid;grid-template-columns:300px minmax(0,1fr);min-height:0}', '.crq-op{width:auto;margin:8px 0 8px 8px;padding:10px 12px;overflow:auto;font-size:12.5px;box-sizing:border-box;min-height:0}', '.crq-op label{display:grid;grid-template-columns:104px 1fr;gap:6px;align-items:center;margin:4px 0;font-size:12px}', '.crq-op label.crq-c{display:flex;gap:5px;align-items:center;margin:3px 0}', '.crq-op label.crq-bl{display:block}', '.crq-op textarea{width:100%;box-sizing:border-box}', '.crq-op label>select,.crq-op label>input[type=text],.crq-op label>input[type=number]{width:100%;min-width:0;box-sizing:border-box;padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit}', '.crq-op>b{display:block;margin:10px 0 2px}', '.crq-op details{margin:3px 0}', '.crq-op details>label{margin-left:18px}', '.crq-op summary{cursor:pointer}',
      '.crq-mesa{overflow:auto;padding:14px;background:#cfd6d3}', '.crq-folha{box-sizing:content-box;background:#fff;color:#111;margin:0 auto;padding:38px 57px;box-shadow:0 2px 10px rgba(0,0,0,.35)}', '#crq-mapa{position:absolute;inset:0}', '#leaflet-map{width:100%!important;height:100%!important;min-height:0!important;margin:0!important;border:0!important;border-radius:0!important;background:#fff!important}', '.leaflet-control-container{display:none}', '.leaflet-interactive{pointer-events:none!important;cursor:grab}']) +
      '@media(max-width:900px){#crq-modal .crq-corpo{display:block;overflow:auto}#crq-modal .crq-op{margin:6px}}';
    document.head.appendChild(st);
  },
};

/**
 * SGA — Cemitérios (F185: Nova Prata NP25) · servidor: server/routes/cemiterios.js
 *
 * Cemitérios, quadras e jazigos no mapa, os jazigos na cor da situação, que sai dos sepultamentos, da capacidade e da concessão. O clique abre a ficha do jazigo, com
 * os sepultados, as saídas (exumação), os titulares e o histórico. O titular é dado pessoal: a lista só é pedida ao servidor no botão, porque cada consulta fica registrada.
 * Do cemitério aberto o mapa desenha só o que está na vista. O desenho no mapa (barra, clique e polígono) é o do cadastro rural.
 */
window.CemiteriosCadastro = {
  _d: null, _v: null, _f: {}, _camada: null, _legenda: null, _mapaCam: null,
  CORES: { vago: '#2e9d5b', concedido: '#2f6fd0', ocupado: '#e08a00', lotado: '#a3212f', interditado: '#6b6b6b' }, MAX_MAPA: 3000, MAX_LINHAS: 500, MAX_OPCOES: 200,
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _data(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : ''; },
  _quando(t) { return new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); },
  _n(v) { return Number(v).toLocaleString('pt-BR'); },
  async _req(metodo, caminho, corpo, base) {
    const C = this._C(); let r;
    try { r = await fetch(C._API + (base || '/api/cemiterios/') + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, confirmar: !!(j && j.confirmar) });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('cem-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _css() {
    if (document.getElementById('cem-css')) return;
    const s = document.createElement('style'); s.id = 'cem-css';
    s.textContent = window.CadastroMapa.escopo('#cem-modal', ['.cem-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}', '.cem-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.cem-rol{max-height:46vh;overflow:auto}',
      'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}', 'h4{margin:10px 0 4px;font-size:13.5px}', 'label{display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap}',
      'select,input[type=text],input[type=date],textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%;box-sizing:border-box}']) + '.cem-cor{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:5px;vertical-align:-1px;border:1px solid rgba(0,0,0,.35)}' +
      '.cem-leg{background:#fff;color:#222;padding:8px 10px;border-radius:6px;font:12px/1.5 system-ui,sans-serif;max-width:240px;box-shadow:0 1px 5px rgba(0,0,0,.4)}';
    document.head.appendChild(s);
  },
  _ord(a, b) { return String(a == null ? '' : a).localeCompare(String(b == null ? '' : b), 'pt-BR', { numeric: true }); },

  /* ── dados ─────────────────────────────────────────────────────────────── */
  async _carregar(cem) {
    const id = cem === undefined ? this._v && this._v.id : cem, C = this._C(), ibge = C._ibge, d = await this._req('GET', ''), v = id ? await this._req('GET', '/cemiterio/' + id) : null;
    d.ibge = ibge; this._d = d;
    if (v) {
      v.quadras.sort((a, b) => this._ord(a.nome, b.nome)); const nq = new Map(v.quadras.map(q => [q.id, q.nome]));
      v.jazigos.features.forEach(f => { f.properties.quadra = nq.get(f.properties.quadra_id) || null; f.caixa = L.geoJSON(f).getBounds(); });
      v.jazigos.features.sort((a, b) => this._ord(a.properties.quadra, b.properties.quadra) || this._ord(a.properties.numero, b.properties.numero));
    }
    if (!this._v || !v || this._v.id !== v.id) this._f = {};
    this._v = v; if (this._camada) this.mostrar(); return d;
  },
  _cem(id) { return (this._d.cemiterios.features.find(f => f.id === id) || { properties: {} }); },
  _sit(p) { return this._d.situacoes[p.situacao] + (p.vencida ? ' · concessão vencida' : ''); },
  _cor(p) { return '<span class="cem-cor" style="background:' + this.CORES[p.situacao] + '"></span>'; },
  _passa(p) { const f = this._f; return (!f.quadra || (f.quadra === '0' ? !p.quadra_id : p.quadra_id === +f.quadra)) && (!f.sit || (f.sit === 'vencida' ? p.vencida : p.situacao === f.sit)) && (!f.num || p.numero.toLowerCase().includes(f.num.toLowerCase())); },
  _filtrados() { return this._v.jazigos.features.filter(f => this._passa(f.properties)); },

  /* ── mapa ──────────────────────────────────────────────────────────────── */
  mostrar() {
    const m = this._m(), C = this._C(); if (!m || !this._d) return; this.tirar(!!this._v); this._css();
    if (!m.getPane('cemiterios')) { m.createPane('cemiterios'); m.getPane('cemiterios').style.zIndex = 446; }          // acima dos lotes, para o clique
    const livre = f => e => { if (C._captura || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return; L.DomEvent.stopPropagation(e); setTimeout(() => m.closePopup(), 0); f(); };
    this._mapaCam = m; this._camada = L.layerGroup().addTo(m); this._livre = livre;
    this._d.cemiterios.features.forEach(f => {
      const est = { pane: 'cemiterios', color: '#4a3b2a', weight: 2, fillColor: '#4a3b2a', fillOpacity: this._v && this._v.id === f.id ? 0.04 : 0.15 };
      L.geoJSON(f, { pane: 'cemiterios', style: est, pointToLayer: (_, ll) => L.circleMarker(ll, Object.assign({ radius: 9 }, est)) }).bindTooltip(this.esc(f.properties.nome), { sticky: true }).on('click', livre(() => this.abrir({ cemiterio: f.id }))).addTo(this._camada);
    });
    if (this._v) this._v.quadras.filter(q => q.geometry).forEach(q => { L.geoJSON(q.geometry, { pane: 'cemiterios', interactive: false, style: { color: '#4a3b2a', weight: 1.5, dashArray: '5 4', fill: false } }).addTo(this._camada); });
    this._jaz = L.layerGroup().addTo(this._camada); this._legenda = L.control({ position: 'bottomright' });
    this._legenda.onAdd = () => {
      const d = L.DomUtil.create('div', 'cem-leg'); d.id = 'cem-legenda'; L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
      d.innerHTML = '<b>Cemitérios</b><div>' + (this._v ? this.esc(this._cem(this._v.id).properties.nome) : 'Clique num cemitério para ver os jazigos.') + '</div><div data-l="cores"></div><div data-l="conta" role="status" style="color:#555"></div><button type="button" id="cem-tirar" style="margin-top:4px">Tirar do mapa</button>';
      d.querySelector('#cem-tirar').onclick = () => { this.tirar(); const c = document.getElementById('cem-mapa'); if (c) c.checked = false; }; return d;
    };
    this._legenda.addTo(m); if (this._v) { this._ampliar(m); this._mov = () => this._desenhaJazigos(); m.on('moveend', this._mov); this._desenhaJazigos(); }
  },
  _desenhaJazigos() {
    const m = this._mapaCam; if (!m || !this._v) return; const vista = m.getBounds(), l = this._filtrados().filter(f => vista.intersects(f.caixa)), leg = this._legenda.getContainer(), tem = new Map(); this._jaz.clearLayers();
    l.forEach(f => tem.set(f.properties.situacao, (tem.get(f.properties.situacao) || 0) + 1));
    leg.querySelector('[data-l=cores]').innerHTML = Object.keys(this.CORES).filter(k => tem.has(k)).map(k => '<div>' + this._cor({ situacao: k }) + this.esc(this._d.situacoes[k]) + ' (' + this._n(tem.get(k)) + ')</div>').join('') + (l.some(f => f.properties.vencida) ? '<div>Contorno preto: concessão vencida</div>' : '');
    if (l.length > this.MAX_MAPA) { leg.querySelector('[data-l=conta]').textContent = this._n(l.length) + ' jazigos nesta vista: aproxime o mapa para vê-los.'; return; }
    leg.querySelector('[data-l=conta]').textContent = this._n(l.length) + (l.length === 1 ? ' jazigo nesta vista' : ' jazigos nesta vista');
    l.forEach(f => {
      const p = f.properties, cor = this.CORES[p.situacao], est = { pane: 'cemiterios', color: p.vencida ? '#111111' : cor, weight: p.vencida ? 3 : 1.5, fillColor: cor, fillOpacity: 0.65 };
      const c = L.geoJSON(f, { pane: 'cemiterios', style: est, pointToLayer: (_, ll) => L.circleMarker(ll, Object.assign({ radius: 6 }, est)) }); c._jazigo = p;
      c.bindTooltip(this.esc(this._nome(p)) + '<br>' + this.esc(this._sit(p)) + ' · ' + p.sepultados + (p.capacidade ? ' de ' + p.capacidade : '') + ' sepultado(s)', { sticky: true }).on('click', this._livre(() => this.abrir({ jazigo: p.id }))); this._jaz.addLayer(c);
    });
  },
  /** um jazigo tem pouco mais de um metro: com um cemitério aberto o mapa passa do zoom do fundo, e as imagens dele são ampliadas em vez de sumir */
  ZOOM: 22,
  _ampliar(m) {
    if (this._amp) return; const o = m.options, max = this.ZOOM, tinha = Object.hasOwn(o, 'maxZoom'), antes = o.maxZoom, vivos = new Map();
    const amplia = l => { if (!(l instanceof L.TileLayer) || vivos.has(l) || !(l.options.maxZoom < max)) return; const p = l.options; vivos.set(l, [p.maxZoom, p.maxNativeZoom]); p.maxNativeZoom = p.maxNativeZoom == null ? p.maxZoom : Math.min(p.maxNativeZoom, p.maxZoom); p.maxZoom = max; };
    const entra = e => amplia(e.layer); o.maxZoom = max; m.eachLayer(amplia); m.on('layeradd', entra); m.fire('zoomlevelschange');
    this._amp = () => {
      m.off('layeradd', entra); if (tinha) o.maxZoom = antes; else delete o.maxZoom; vivos.forEach((v, l) => { l.options.maxZoom = v[0]; l.options.maxNativeZoom = v[1]; });
      const z = Math.min(m.getMaxZoom(), ...[...vivos.keys()].filter(l => m.hasLayer(l)).map(l => l.options.maxZoom)); if (m.getZoom() > z) m.setZoom(z, { animate: false }); m.fire('zoomlevelschange');
    };
  },
  tirar(fica) {
    if (!fica && this._amp) { const volta = this._amp; this._amp = null; volta(); }
    const m = this._mapaCam; if (m) { try { if (this._mov) m.off('moveend', this._mov); m.removeLayer(this._camada); m.removeControl(this._legenda); } catch (_) {} }
    this._camada = this._legenda = this._mapaCam = this._mov = this._jaz = null;
  },
  _nome(p) { return (p.quadra ? 'Quadra ' + p.quadra + ' · ' : '') + 'Jazigo ' + p.numero; },
  _ver(g) { const m = this._m(); this.fechar(); if (!this._camada) this.mostrar(); if (g.type === 'Point') m.setView([g.coordinates[1], g.coordinates[0]], 20); else m.fitBounds(L.geoJSON(g).getBounds(), { maxZoom: 21 }); },
  async _irJazigo(cem, jaz) {
    try { if (!this._v || this._v.id !== cem) await this._carregar(cem); } catch (e) { return this._msg(e.message, true); }
    const f = this._v.jazigos.features.find(x => x.id === jaz); if (!f) return this._msg('jazigo não encontrado', true);
    if (!this._passa(f.properties)) { this._f = {}; if (this._camada) this.mostrar(); } this._ver(f.geometry);
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(alvo) {
    const C = this._C(); if (!C || !C._ibge) return; alvo = alvo || {};
    if (!C._logado()) return C._status('Entre com seu usuário para ver os cemitérios.', true);
    this._css(); if (this._d && this._d.ibge !== C._ibge) { this.tirar(); this._v = null; this._f = {}; }
    try { await this._carregar(alvo.cemiterio); } catch (e) { return C._status('Cemitérios: ' + e.message + '.', true); }
    this._fimMapa(); this._tiraPrevia(); let d = document.getElementById('cem-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'cem-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Cemitérios</b><span style="flex:1"></span><button class="cdt-b" id="cem-fechar">Fechar</button></div><div class="cdt-folha"><div id="cem-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="cem-corpo"></div></div></div>';
    d.querySelector('#cem-fechar').onclick = () => this.fechar(); if (!this._camada) this.mostrar();
    return alvo.jazigo ? this._ficha(alvo.jazigo) : this._v ? this._cemiterio() : this._lista();
  },
  fechar() { const d = document.getElementById('cem-modal'); if (d) d.remove(); this._fimMapa(); this._tiraPrevia(); },
  _ocultar(on) { const d = document.getElementById('cem-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _el() { return document.getElementById('cem-corpo'); },
  _op(l, v) { return l.map(([k, t]) => '<option value="' + this.esc(k) + '"' + (String(v == null ? '' : v) === String(k) ? ' selected' : '') + '>' + this.esc(t) + '</option>').join(''); },
  /** roda com o botão travado; em erro, mostra e destrava; se o servidor pedir confirmação, pergunta e repete */
  async _grava(b, fazer) {
    b.disabled = true;
    try { await fazer(false); } catch (e) {
      this._msg(e.message, true); b.disabled = false; const cx = document.getElementById('cem-cxm'); if (!e.confirmar || !cx) return;
      cx.innerHTML = '<div class="cem-cx"><b>' + this.esc(e.message.charAt(0).toUpperCase() + e.message.slice(1)) + '.</b><div class="cdt-nota">Confirme só se é isso mesmo que está no livro do cemitério. A confirmação fica no histórico.</div><div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-conf">Gravar mesmo assim</button><button class="cdt-b" id="cem-nconf">Cancelar</button></div></div>';
      cx.scrollIntoView({ block: 'nearest' }); cx.querySelector('#cem-nconf').onclick = () => { cx.innerHTML = ''; }; const ok = cx.querySelector('#cem-conf');
      ok.onclick = async () => { ok.disabled = true; try { await fazer(true); } catch (x) { this._msg(x.message, true); ok.disabled = false; } };
    }
  },
  _motivo(titulo, nota, fazer) {
    const cx = document.getElementById('cem-cxm'); if (!cx) return;
    cx.innerHTML = '<div class="cem-cx"><b>' + this.esc(titulo) + '</b><div class="cdt-nota">' + this.esc(nota) + '</div><div class="cem-lin"><label>Motivo <input type="text" id="cem-mot" maxlength="300" style="width:280px"></label><button class="cdt-b cdt-pri" id="cem-mok">Confirmar</button><button class="cdt-b" id="cem-mno">Cancelar</button></div></div>';
    const q = s => cx.querySelector(s); q('#cem-mot').focus(); cx.scrollIntoView({ block: 'nearest' }); q('#cem-mno').onclick = () => { cx.innerHTML = ''; };
    q('#cem-mok').onclick = () => { const motivo = q('#cem-mot').value.trim(); this._grava(q('#cem-mok'), confirmado => fazer({ motivo, confirmado })); };
  },

  /* ── lista dos cemitérios e busca ──────────────────────────────────────── */
  _lista(aviso) {
    const el = this._el(), d = this._d, E = x => this.esc(x), fs = d.cemiterios.features; if (!el) return; this._msg(aviso || '');
    el.innerHTML = '<div class="cem-lin">' + (d.grava ? '<button class="cdt-b cdt-pri" id="cem-novo">＋ Novo cemitério</button>' : '') + '<label><input type="checkbox" id="cem-mapa"' + (this._camada ? ' checked' : '') + '> Mostrar no mapa</label></div>' +
      '<div class="cem-lin"><input type="text" id="cem-q" maxlength="80" placeholder="Nome" aria-label="Nome procurado" style="width:240px">' + (d.pessoais ? '<select id="cem-por" aria-label="Procurar por"><option value="">Falecido</option><option value="titular">Titular 🔒</option></select>' : '') + '<button class="cdt-b" id="cem-buscar">' + (d.pessoais ? 'Procurar' : 'Procurar falecido') + '</button></div><div id="cem-achou"></div>' +
      (fs.length ? '<table id="cem-cems"><thead><tr><th>Cemitério</th><th>Jazigos</th><th>Sepultados</th><th></th></tr></thead><tbody>' + fs.map(({ properties: p }) => '<tr data-id="' + p.id + '"><td>' + E(p.nome) + ' <span class="cdt-cinza">' + E(d.tipos[p.tipo]) + '</span>' + (p.endereco ? '<br><span class="cdt-cinza">' + E(p.endereco) + '</span>' : '') +
        '</td><td>' + this._n(p.jazigos) + '</td><td>' + this._n(p.sepultados) + '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="abrir">Abrir</button> <button class="cdt-b" data-a="ir" title="Ver no mapa" aria-label="Ver no mapa">📍</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum cemitério cadastrado.' + (d.grava ? ' Use “Novo cemitério”.' : '') + '</div>');
    const q = s => el.querySelector(s); q('#cem-mapa').onchange = e => (e.target.checked ? this.mostrar() : this.tirar()); if (d.grava) q('#cem-novo').onclick = () => this._formCem(null);
    el.querySelectorAll('#cem-cems [data-a]').forEach(b => { const id = +b.closest('tr').dataset.id; b.onclick = async () => { try { await this._carregar(id); } catch (e) { return this._msg(e.message, true); } if (b.dataset.a === 'abrir') this._cemiterio(); else this._ver(this._cem(id).geometry); }; });
    q('#cem-buscar').onclick = () => this._buscar(); q('#cem-q').onkeydown = e => { if (e.key === 'Enter') this._buscar(); };
  },
  async _buscar() {
    const el = this._el(), E = x => this.esc(x), por = el.querySelector('#cem-por'), tit = !!por && por.value === 'titular', cx = el.querySelector('#cem-achou'), vez = this._vezB = (this._vezB || 0) + 1; let r;
    try { r = await this._req('GET', '/busca?q=' + encodeURIComponent(el.querySelector('#cem-q').value.trim()) + (tit ? '&por=titular' : '')); } catch (e) { if (vez === this._vezB) { cx.innerHTML = ''; this._msg(e.message, true); } return; }
    if (vez !== this._vezB) return; this._msg('');
    cx.innerHTML = r.itens.length ? '<table id="cem-res"><thead><tr><th>' + (tit ? 'Titular' : 'Falecido') + '</th><th>Onde</th><th></th></tr></thead><tbody>' + r.itens.map((x, i) => '<tr data-i="' + i + '"><td>' + E(x.nome) + '<br><span class="cdt-cinza">' + (tit ? E(this._d.papeis[x.papel]) : (x.falecimento ? 'falecimento ' + this._data(x.falecimento) + ' · ' : '') + 'sepultamento ' + this._data(x.sepultamento)) +
      '</span></td><td>' + E(x.cemiterio + ' · ' + this._nome(x)) + (x.saiu_em ? '<br><span class="cdt-cinza">saiu em ' + this._data(x.saiu_em) + '</span>' : '') + '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ficha">Ficha</button> <button class="cdt-b" data-a="ir" title="Ver no mapa" aria-label="Ver no mapa">📍</button></td></tr>').join('') + '</tbody></table>' + (r.mais ? '<div class="cdt-nota">Há mais resultados: escreva mais do nome.</div>' : '')
      : '<div class="cdt-nota">Ninguém encontrado com esse nome.</div>';
    cx.querySelectorAll('[data-a]').forEach(b => { const x = r.itens[+b.closest('tr').dataset.i]; b.onclick = () => (b.dataset.a === 'ir' ? this._irJazigo(x.cemiterio_id, x.jazigo_id) : this._ficha(x.jazigo_id)); });
  },
  /** os botões do lugar no mapa; devolve { valor() } com o GeoJSON marcado */
  _lugar(cx, atual, ponto, dica) {
    let g = null; const fica = (v, t) => { g = v; cx.querySelector('[data-lugar]').textContent = t; };
    cx.innerHTML = '<b>Lugar no mapa:</b> <button class="cdt-b" data-l="desenho">Desenhar o contorno</button>' + (ponto ? '<button class="cdt-b" data-l="ponto">Marcar um ponto</button>' : '') + ' <span data-lugar>' + this.esc(atual) + '</span>';
    cx.querySelector('[data-l=desenho]').onclick = () => this._desenhar('Clique nos vértices ' + dica + '.', v => fica(v, 'contorno com ' + (v.coordinates[0].length - 1) + ' vértices'));
    if (ponto) cx.querySelector('[data-l=ponto]').onclick = () => this._clique('Clique no lugar ' + dica + '.', ll => fica({ type: 'Point', coordinates: [ll.lng, ll.lat] }, 'ponto marcado'));
    return { valor: () => g };
  },
  _ler(el) { const c = {}; el.querySelectorAll('[data-c]').forEach(i => { c[i.dataset.c] = i.type === 'checkbox' ? i.checked : i.value.trim(); }); return c; },
  _formCem(p, geo) {
    const el = this._el(), E = x => this.esc(x), o = p || {}; this._msg('');
    el.innerHTML = '<div class="cem-lin"><button class="cdt-b" id="cem-volta">‹ Voltar</button><b>' + (p ? 'Corrigir ' + E(p.nome) : 'Novo cemitério') + '</b></div><div class="cem-cx"><div class="cem-lin"><label>Nome * <input type="text" data-c="nome" maxlength="120" style="width:260px" value="' + E(o.nome || '') + '"></label>' +
      '<label>Tipo * <select data-c="tipo">' + this._op([['', 'Escolha']].concat(Object.entries(this._d.tipos)), o.tipo) + '</select></label><label>Endereço <input type="text" data-c="endereco" maxlength="200" style="width:280px" value="' + E(o.endereco || '') + '"></label></div>' +
      '<label style="display:block">Observação<br><textarea data-c="observacao" maxlength="1000" rows="2" style="width:100%">' + E(o.observacao || '') + '</textarea></label><div class="cem-lin" id="cem-lug"></div></div><div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-ok">Gravar</button></div>';
    const q = s => el.querySelector(s), lug = this._lugar(q('#cem-lug'), geo ? 'como está' : 'não marcado', true, 'do cemitério'); q('#cem-volta').onclick = () => (p ? this._cemiterio() : this._lista());
    q('#cem-ok').onclick = () => this._grava(q('#cem-ok'), async () => { const r = await this._req(p ? 'PUT' : 'POST', p ? '/cemiterio/' + p.id : '/cemiterios', Object.assign(this._ler(el), { geometry: lug.valor() })); await this._carregar(r.id); this._cemiterio(p ? 'Dados gravados.' : 'Cemitério cadastrado. Cadastre agora as quadras e os jazigos.'); });
  },

  /* ── um cemitério: quadras e jazigos ───────────────────────────────────── */
  _cemiterio(aviso) {
    const el = this._el(), d = this._d, v = this._v, E = x => this.esc(x); if (!el || !v) return; const c = this._cem(v.id), p = c.properties, f = this._f, g = d.grava; this._msg(aviso || '');
    el.innerHTML = '<div class="cem-lin"><button class="cdt-b" id="cem-volta">‹ Cemitérios</button><b id="cem-nome">' + E(p.nome) + '</b><span class="cdt-cinza">' + E(d.tipos[p.tipo] || '') + (p.endereco ? ' · ' + E(p.endereco) : '') + '</span><span style="flex:1"></span><button class="cdt-b" id="cem-ir">📍 Ver no mapa</button>' + (g ? '<button class="cdt-b" id="cem-ed">Corrigir</button><button class="cdt-b" id="cem-ex">Excluir</button>' : '') + '</div><div id="cem-cxm"></div>' +
      (p.observacao ? '<div class="cdt-nota">' + E(p.observacao) + '</div>' : '') + (g ? '<div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-njaz">＋ Jazigo</button><button class="cdt-b" id="cem-nfil">＋ Jazigos em fileiras</button><button class="cdt-b" id="cem-quas">Quadras (' + v.quadras.length + ')</button></div>' : '') +
      '<div class="cem-lin"><select id="cem-fq" aria-label="Quadra">' + this._op([['', 'Todas as quadras']].concat(v.quadras.map(q => [q.id, 'Quadra ' + q.nome + ' (' + q.jazigos + ')']), [['0', 'Sem quadra']]), f.quadra) + '</select><select id="cem-fs" aria-label="Situação">' + this._op([['', 'Todas as situações']].concat(Object.entries(d.situacoes), [['vencida', 'Concessão vencida']]), f.sit) +
      '</select><input type="text" id="cem-fn" placeholder="Número" aria-label="Número" style="width:110px" value="' + E(f.num || '') + '"><button class="cdt-b" id="cem-csv">⬇ CSV</button><span id="cem-cont" class="cdt-cinza"></span></div><div class="cem-rol" id="cem-rol"></div>';
    const q = s => el.querySelector(s), linhas = () => {
      const l = this._filtrados(), n = v.jazigos.features.length; q('#cem-cont').textContent = this._n(l.length) + ' de ' + this._n(n) + (n === 1 ? ' jazigo' : ' jazigos'); q('#cem-csv').disabled = !l.length;
      q('#cem-rol').innerHTML = l.length ? '<table><thead><tr><th>Jazigo</th><th>Situação</th><th>Sepultados</th><th></th></tr></thead><tbody>' + l.slice(0, this.MAX_LINHAS).map(({ properties: j }) => '<tr data-id="' + j.id + '"><td>' + E(this._nome(j)) + (j.tipo ? ' <span class="cdt-cinza">' + E(j.tipo) + '</span>' : '') + '</td><td>' + this._cor(j) + E(this._sit(j)) + '</td><td>' + j.sepultados + (j.capacidade ? ' de ' + j.capacidade : '') +
        '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ficha">Ficha</button> <button class="cdt-b" data-a="ir" title="Ver no mapa" aria-label="Ver no mapa">📍</button></td></tr>').join('') + '</tbody></table>' + (l.length > this.MAX_LINHAS ? '<div class="cdt-nota">Mostrando os primeiros ' + this.MAX_LINHAS + ': use os filtros. O CSV traz todos.</div>' : '') : '<div class="cdt-nota">' + (n ? 'Nenhum jazigo com este filtro.' : 'Nenhum jazigo cadastrado.') + '</div>';
      q('#cem-rol').querySelectorAll('[data-a]').forEach(b => { const id = +b.closest('tr').dataset.id; b.onclick = () => (b.dataset.a === 'ir' ? this._irJazigo(v.id, id) : this._ficha(id)); });
    };
    const filtra = () => { this._f = { quadra: q('#cem-fq').value, sit: q('#cem-fs').value, num: q('#cem-fn').value.trim() }; linhas(); if (this._camada) this._desenhaJazigos(); };
    q('#cem-fq').onchange = filtra; q('#cem-fs').onchange = filtra; q('#cem-fn').oninput = filtra; q('#cem-csv').onclick = () => this._csv(); q('#cem-ir').onclick = () => this._ver(c.geometry);
    q('#cem-volta').onclick = async () => { try { await this._carregar(null); this._lista(); } catch (e) { this._msg(e.message, true); } };
    if (g) {
      q('#cem-ed').onclick = () => this._formCem(p, c.geometry); q('#cem-njaz').onclick = () => this._formJazigo(null); q('#cem-nfil').onclick = () => this._formFileiras(); q('#cem-quas').onclick = () => this._quadras();
      q('#cem-ex').onclick = () => this._motivo('Excluir o cemitério', 'Só para cadastro errado e sem jazigos.', async m => { await this._req('DELETE', '/cemiterio/' + v.id, m); await this._carregar(null); this._lista('Cemitério excluído.'); });
    }
    linhas();
  },
  _csv() {
    const d = this._d, n = this._cem(this._v.id).properties.nome, c = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };          // sem fórmula na planilha
    const l = [['Cemitério', 'Quadra', 'Jazigo', 'Tipo', 'Situação', 'Capacidade', 'Sepultados', 'Concessão', 'Prazo', 'Concessão vencida']].concat(this._filtrados().map(({ properties: p }) => [n, p.quadra, p.numero, p.tipo, d.situacoes[p.situacao], p.capacidade, p.sepultados, d.concessoes[p.concessao] || '', this._data(p.concessao_ate), p.vencida ? 'sim' : 'não']));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + l.map(x => x.map(c).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = 'jazigos-' + this._C()._ibge + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  _quadras(aviso) {
    const el = this._el(), v = this._v, E = x => this.esc(x); this._msg(aviso || ''); const novas = {};
    const lin = k => '<tr data-id="' + (k ? k.id : '') + '"><td><input type="text" maxlength="40" aria-label="Quadra" placeholder="Nova quadra" value="' + E(k ? k.nome : '') + '"></td><td>' + (k ? k.jazigos : '') + '</td><td><span data-g>' + (k ? (k.geometry ? 'desenhada' : 'sem contorno') : 'opcional') + '</span> <button class="cdt-b" data-a="des">Desenhar</button></td><td style="white-space:nowrap"><button class="cdt-b" data-a="ok">' + (k ? 'Gravar' : 'Incluir') + '</button>' + (k && !k.jazigos ? ' <button class="cdt-b" data-a="ex">Excluir</button>' : '') + '</td></tr>';
    el.innerHTML = '<div class="cem-lin"><button class="cdt-b" id="cem-volta">‹ Voltar</button><b>Quadras de ' + E(this._cem(v.id).properties.nome) + '</b></div><div class="cdt-nota">Com o contorno da quadra, o jazigo pode receber a quadra pela posição no mapa.</div><table id="cem-tqua"><thead><tr><th>Quadra</th><th>Jazigos</th><th>Contorno</th><th></th></tr></thead><tbody>' + v.quadras.map(lin).join('') + lin(null) + '</tbody></table>';
    el.querySelector('#cem-volta').onclick = () => this._cemiterio();
    el.querySelectorAll('[data-a]').forEach(b => { const tr = b.closest('tr'), id = tr.dataset.id, a = b.dataset.a; b.onclick = () => (a === 'des' ? this._desenhar('Clique nos vértices da quadra.', g => { novas[id] = g; tr.querySelector('[data-g]').textContent = 'novo contorno: falta gravar'; })
      : this._grava(b, async () => { await this._req(a === 'ex' ? 'DELETE' : id ? 'PUT' : 'POST', id ? '/quadra/' + id : '/cemiterio/' + v.id + '/quadras', a === 'ex' ? undefined : { nome: tr.querySelector('input').value.trim(), geometry: novas[id] || null }); await this._carregar(); this._quadras(a === 'ex' ? 'Quadra excluída.' : 'Quadra gravada.'); })); });
  },
  _selQuadra(v, novo) { return '<select data-c="quadra_id">' + this._op([['mapa', 'Pela posição no mapa'], ['', 'Sem quadra']].concat(this._v.quadras.map(q => [q.id, 'Quadra ' + q.nome])), novo ? 'mapa' : v == null ? '' : v) + '</select>'; },
  TIPOS: ['Carneira', 'Cova rasa', 'Gaveta', 'Jazigo familiar', 'Mausoléu', 'Nicho', 'Ossário'],
  _dl() { return '<datalist id="cem-tipos">' + this.TIPOS.map(t => '<option value="' + this.esc(t) + '">').join('') + '</datalist>'; },
  _formJazigo(j) {
    const el = this._el(), d = this._d, E = x => this.esc(x), o = j || {}, t = (k, r, n, w, x) => '<label>' + r + ' <input type="text" data-c="' + k + '" maxlength="' + n + '" style="width:' + w + 'px" value="' + E(o[k] == null ? '' : o[k]) + '"' + (x || '') + '></label>', dt = (k, r) => '<label>' + r + ' <input type="date" data-c="' + k + '" value="' + E(o[k] || '') + '"></label>'; this._msg('');
    el.innerHTML = '<div class="cem-lin"><button class="cdt-b" id="cem-volta">‹ Voltar</button><b>' + (j ? 'Corrigir ' + E(this._nome(j)) : 'Novo jazigo') + '</b></div>' + this._dl() + '<div class="cem-cx"><div class="cem-lin">' + t('numero', 'Número *', 30, 100) + '<label>Quadra ' + this._selQuadra(o.quadra_id, !j) + '</label>' + t('tipo', 'Tipo', 40, 140, ' list="cem-tipos"') + t('capacidade', 'Capacidade', 3, 60, ' inputmode="numeric"') +
      '<label><input type="checkbox" data-c="interditado"' + (o.interditado ? ' checked' : '') + '> Interditado</label></div><div class="cem-lin"><label>Concessão <select data-c="concessao">' + this._op([['', 'Sem concessão']].concat(Object.entries(d.concessoes)), o.concessao) + '</select></label><span class="cem-lin" id="cem-conc">' + t('concessao_ato', 'Ato ou contrato', 160, 200) + dt('concessao_desde', 'Desde') + '<span id="cem-prazo">' + dt('concessao_ate', 'Prazo até *') + '</span></span></div>' +
      '<label style="display:block">Observação<br><textarea data-c="observacao" maxlength="1000" rows="2" style="width:100%">' + E(o.observacao || '') + '</textarea></label><div class="cdt-nota">Não escreva nomes de titulares aqui: este texto aparece para todos os usuários.</div><div class="cem-lin" id="cem-lug"></div></div><div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-ok">Gravar</button></div>';
    const q = s => el.querySelector(s), lug = this._lugar(q('#cem-lug'), j ? 'como está' : 'não marcado', true, 'do jazigo'), conc = () => { const c = q('[data-c=concessao]').value; q('#cem-conc').style.display = c ? '' : 'none'; q('#cem-prazo').style.display = c === 'temporaria' ? '' : 'none'; };
    q('[data-c=concessao]').onchange = conc; conc(); q('#cem-volta').onclick = () => (j ? this._ficha(j.id) : this._cemiterio());
    q('#cem-ok').onclick = () => this._grava(q('#cem-ok'), async () => {
      const c = this._ler(el); if (!c.concessao) c.concessao_ato = c.concessao_desde = ''; if (c.concessao !== 'temporaria') c.concessao_ate = '';          // o que está escondido não vai
      const r = await this._req(j ? 'PUT' : 'POST', j ? '/jazigo/' + j.id : '/cemiterio/' + this._v.id + '/jazigos', Object.assign(c, { geometry: lug.valor() })); await this._carregar(); await this._ficha(r.id, j ? 'Dados gravados.' : 'Jazigo cadastrado.');
    });
  },

  /* ── fileiras de jazigos ───────────────────────────────────────────────── */
  _formFileiras(par) {
    const el = this._el(), E = x => this.esc(x), o = par || { primeiro: '1', lado: 'direita', quadra_id: 'mapa' }, t = (k, r, w, x) => '<label>' + r + ' <input type="text" data-c="' + k + '" maxlength="40" style="width:' + (w || 60) + 'px" value="' + E(o[k] == null ? '' : o[k]) + '"' + (x || ' inputmode="decimal"') + '></label>'; this._msg('');
    el.innerHTML = '<div class="cem-lin"><button class="cdt-b" id="cem-volta">‹ Voltar</button><b>Jazigos em fileiras</b></div>' + this._dl() + '<div class="cdt-nota">Informe as medidas do terreno e marque dois pontos no mapa: o canto do primeiro jazigo e a direção da fileira. Antes de gravar, o desenho aparece para conferir.</div><div class="cem-cx"><div class="cem-lin">' + t('colunas', 'Jazigos por fileira *') + t('linhas', 'Fileiras *') + t('largura', 'Largura (m) *') + t('comprimento', 'Comprimento (m) *') + t('vao', 'Vão entre jazigos (m) *') + t('corredor', 'Entre fileiras (m) *') +
      '</div><div class="cem-lin">' + t('prefixo', 'Prefixo do número', 80, ' ') + t('primeiro', 'Primeiro número *') + '<label>As outras fileiras ficam à <select data-c="lado">' + this._op([['direita', 'direita'], ['esquerda', 'esquerda']], o.lado) + '</select> da direção</label></div><div class="cem-lin"><label>Quadra ' + this._selQuadra(o.quadra_id) + '</label>' + t('tipo', 'Tipo', 140, ' list="cem-tipos"') + t('capacidade', 'Capacidade de cada um') + '</div></div><div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-marca">Marcar no mapa</button></div>';
    const q = s => el.querySelector(s); q('#cem-volta').onclick = () => this._cemiterio();
    q('#cem-marca').onclick = () => { const p = this._ler(el), pt = ll => [ll.lng, ll.lat]; this._clique('Clique no canto do primeiro jazigo.', a => this._clique('Agora clique na direção da fileira.', b => this._previaFileiras(Object.assign(p, { a: pt(a), b: pt(b) })))); };
  },
  _tiraPrevia() { if (this._prev) { try { this._prev.remove(); } catch (_) {} } this._prev = null; },
  async _previaFileiras(p) {
    const url = '/cemiterio/' + this._v.id + '/fileiras'; let r; try { r = await this._req('POST', url, Object.assign({ conferir: true }, p)); } catch (e) { return this._msg(e.message, true); }
    if (!this._el()) return; const fs = r.jazigos.features, m = this._m(); this._fimMapa(); this._tiraPrevia(); this._ocultar(true);
    this._prev = L.geoJSON(r.jazigos, { interactive: false, style: { color: '#c2185b', weight: 2, dashArray: '4 3', fillOpacity: 0.15 } }).addTo(m); m.fitBounds(this._prev.getBounds(), { maxZoom: 21 });
    const b = this._barra('<b>' + fs.length + (fs.length === 1 ? ' jazigo' : ' jazigos') + ': ' + this.esc(fs[0].properties.numero) + ' a ' + this.esc(fs[fs.length - 1].properties.numero) + '</b> <button class="cdt-b cdt-pri" id="cem-fok">Gravar</button> <button class="cdt-b" id="cem-fno">Mudar</button>'), volta = () => { this._tiraPrevia(); b.remove(); this._ocultar(false); };
    b.querySelector('#cem-fno').onclick = () => { volta(); this._formFileiras(p); };
    b.querySelector('#cem-fok').onclick = async e => { e.target.disabled = true; try { const x = await this._req('POST', url, p); volta(); await this._carregar(); this._cemiterio(x.incluidos + ' jazigos cadastrados.'); } catch (x) { volta(); this._formFileiras(p); this._msg(x.message, true); } };
  },

  /* ── ficha do jazigo ───────────────────────────────────────────────────── */
  async _ficha(id, aviso) {
    const vez = this._vez = (this._vez || 0) + 1; let j; try { j = await this._req('GET', '/jazigo/' + id); if (!this._v || this._v.id !== j.cemiterio_id) await this._carregar(j.cemiterio_id); } catch (e) { return this._msg(e.message, true); }
    const el = this._el(), d = this._d, E = x => this.esc(x), g = d.grava; if (!el || vez !== this._vez) return; this._msg(aviso || ''); const l = (t, v) => (v == null || v === '' ? '' : '<tr><th style="width:32%">' + t + '</th><td>' + v + '</td></tr>');
    const conc = !j.concessao ? '' : E(d.concessoes[j.concessao]) + (j.concessao_ato ? ' · ' + E(j.concessao_ato) : '') + (j.concessao_desde ? ' · desde ' + this._data(j.concessao_desde) : '') + (j.concessao_ate ? ' · até ' + this._data(j.concessao_ate) + (j.vencida ? ' <b>(vencida)</b>' : '') : '');
    const linha = s => '<tr data-id="' + s.id + '"><td><b>' + E(s.nome) + '</b>' + (s.lugar ? ' <span class="cdt-cinza">lugar ' + E(s.lugar) + '</span>' : '') + '<br>' + [s.nascimento && 'nascimento ' + this._data(s.nascimento), s.falecimento && 'falecimento ' + this._data(s.falecimento), 'sepultamento ' + this._data(s.sepultamento)].filter(Boolean).join(' · ') + (s.certidao ? '<br>Certidão de óbito 🔒: ' + E(s.certidao) : s.certidao_restrita ? '<br><i title="Só o administrador e os técnicos responsáveis veem">Certidão de óbito: restrita</i>' : '') +
      (s.observacao ? '<br>' + E(s.observacao) : '') + (s.veio_id ? '<br>Veio de <a href="#" data-jaz="' + s.veio_id + '">' + E(s.veio) + '</a>' : '') + (s.saiu_em ? '<br><b>Saiu em ' + this._data(s.saiu_em) + '</b>: ' + (s.para_id ? '<a href="#" data-jaz="' + s.para_id + '">' + E(s.para) + '</a>' : E(d.destinos[s.destino])) + (s.destino_detalhe ? ' · ' + E(s.destino_detalhe) : '') : '') + '</td><td style="white-space:nowrap">' +
      (g ? '<button class="cdt-b" data-a="ed">Corrigir</button> <button class="cdt-b" data-a="' + (s.saiu_em ? 'desf">Desfazer a saída' : 'sai">Registrar saída') + '</button> <button class="cdt-b" data-a="ex">Excluir</button>' : '') + '</td></tr>';
    el.innerHTML = '<div class="cem-lin"><button class="cdt-b" id="cem-volta">‹ ' + E(j.cemiterio) + '</button><b id="cem-nome">' + E(this._nome(j)) + '</b><span style="flex:1"></span><button class="cdt-b" id="cem-ir">📍 Ver no mapa</button>' + (g ? '<button class="cdt-b" id="cem-ed">Corrigir</button><button class="cdt-b" id="cem-ex">Excluir</button>' : '') + '</div><div id="cem-cxm"></div><table id="cem-dados"><tbody>' + l('Situação', this._cor(j) + '<b>' + E(this._sit(j)) + '</b>') +
      l('Sepultados', j.sepultados + (j.capacidade ? ' de ' + j.capacidade : '')) + l('Tipo', E(j.tipo || '')) + l('Concessão', conc) + l('Área no mapa', j.area_m2 == null ? '' : this._C().num(j.area_m2, 2) + ' m²') + l('Observação', E(j.observacao || '')) + '</tbody></table><h4>Sepultamentos</h4>' + (j.sepultamentos.length ? '<table id="cem-seps"><tbody>' + j.sepultamentos.map(linha).join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum sepultamento registrado.</div>') +
      (g ? '<div class="cem-lin"><button class="cdt-b" id="cem-nsep">＋ Sepultamento</button></div>' : '') + '<div id="cem-form"></div><h4>Titulares</h4><div id="cem-tit">' + (d.pessoais ? '<button class="cdt-b" id="cem-vtit" title="A consulta fica registrada">🔒 Ver os titulares (' + j.titulares + ')</button>' : '<div class="cdt-nota">' + (j.titulares ? j.titulares + ' titular(es): só o administrador e os técnicos responsáveis veem quem são.' : 'Nenhum titular informado.') + '</div>') +
      '</div><details id="cem-hist"><summary>Histórico (' + j.historico.length + ')</summary><table><tbody>' + j.historico.map(h => '<tr><td style="white-space:nowrap">' + this._quando(h.em) + '</td><td>' + E(h.acao) + (h.detalhe ? ': ' + E(h.detalhe) : '') + '</td><td class="cdt-cinza">' + E(h.por_email || '') + '</td></tr>').join('') + '</tbody></table></details>';
    const q = s => el.querySelector(s), refaz = async t => { await this._carregar(); await this._ficha(id, t); }; q('#cem-volta').onclick = () => this._cemiterio(); q('#cem-ir').onclick = () => this._irJazigo(j.cemiterio_id, id); el.querySelectorAll('[data-jaz]').forEach(a => { a.onclick = e => { e.preventDefault(); this._ficha(+a.dataset.jaz); }; });
    if (d.pessoais) q('#cem-vtit').onclick = () => this._titulares(id); if (!g) return;
    q('#cem-ed').onclick = () => this._formJazigo(j); q('#cem-nsep').onclick = () => this._formSep(id, null, refaz);
    q('#cem-ex').onclick = () => this._motivo('Excluir o jazigo', 'Só para cadastro errado, sem sepultamentos e sem titular.', async m => { await this._req('DELETE', '/jazigo/' + id, m); await this._carregar(); this._cemiterio('Jazigo excluído.'); });
    el.querySelectorAll('#cem-seps [data-a]').forEach(b => { const s = j.sepultamentos.find(x => x.id === +b.closest('tr').dataset.id); b.onclick = () => ({ ed: () => this._formSep(id, s, refaz), sai: () => this._formSaida(j, s, refaz),
      desf: () => this._motivo('Desfazer a saída', s.para_id ? 'O registro no jazigo de destino também é desfeito.' : 'A pessoa volta a constar como sepultada aqui.', async m => { await this._req('DELETE', '/sepultamento/' + s.id + '/saida', m); await refaz('Saída desfeita.'); }),
      ex: () => this._motivo('Excluir o sepultamento', 'Só para lançamento errado. Se os restos saíram do jazigo, registre a saída.', async m => { await this._req('DELETE', '/sepultamento/' + s.id, m); await refaz('Sepultamento excluído.'); }) })[b.dataset.a](); });
  },
  _formSep(jaz, s, refaz) {
    const cx = document.getElementById('cem-form'), E = x => this.esc(x), o = s || {}, d = this._d, t = (k, r, n, w) => '<label>' + r + ' <input type="text" data-c="' + k + '" maxlength="' + n + '" style="width:' + w + 'px" value="' + E(o[k] || '') + '"></label>', dt = (k, r) => '<label>' + r + ' <input type="date" max="' + d.hoje + '" data-c="' + k + '" value="' + E(o[k] || '') + '"></label>';
    cx.innerHTML = '<div class="cem-cx"><b>' + (s ? 'Corrigir o sepultamento' : 'Novo sepultamento') + '</b><div class="cem-lin">' + t('nome', 'Nome do falecido *', 160, 280) + dt('nascimento', 'Nascimento') + dt('falecimento', 'Falecimento') + dt('sepultamento', 'Sepultamento *') + '</div><div class="cem-lin">' + t('lugar', 'Lugar no jazigo', 40, 100) + (d.pessoais ? t('certidao', 'Certidão de óbito 🔒', 80, 220) : '') + t('observacao', 'Observação', 500, 260) +
      '</div><div class="cdt-nota">Não escreva dados de familiares nem a causa da morte na observação: ela aparece para todos os usuários.</div><div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-sok">Gravar</button><button class="cdt-b" id="cem-sno">Cancelar</button></div></div>';
    cx.scrollIntoView({ block: 'nearest' }); cx.querySelector('#cem-sno').onclick = () => { cx.innerHTML = ''; }; const ok = cx.querySelector('#cem-sok');
    ok.onclick = () => { const c = this._ler(cx); this._grava(ok, async confirmado => { await this._req(s ? 'PUT' : 'POST', s ? '/sepultamento/' + s.id : '/jazigo/' + jaz + '/sepultamentos', Object.assign({ confirmado }, c)); await refaz(s ? 'Sepultamento corrigido.' : 'Sepultamento registrado.'); }); };
  },
  _formSaida(j, s, refaz) {
    const cx = document.getElementById('cem-form'), d = this._d, E = x => this.esc(x); let v = this._v;
    cx.innerHTML = '<div class="cem-cx"><b>Saída de ' + E(s.nome) + '</b><div class="cem-lin"><label>Data * <input type="date" data-c="data" min="' + s.sepultamento + '" max="' + d.hoje + '"></label><label>Destino * <select data-c="destino">' + this._op([['', 'Escolha']].concat(Object.entries(d.destinos)), '') + '</select></label><label>Detalhe <input type="text" data-c="detalhe" maxlength="200" style="width:240px" placeholder="Para onde, processo…"></label></div>' +
      '<div class="cem-lin" id="cem-dest" style="display:none"><label>Cemitério <select id="cem-dc">' + this._op(d.cemiterios.features.map(f => [f.id, f.properties.nome]), v.id) + '</select></label><label>Número <input type="text" id="cem-dn" style="width:90px"></label><label>Jazigo * <select data-c="jazigo_id"></select></label><span id="cem-dm" class="cdt-cinza"></span></div><div class="cem-lin"><button class="cdt-b cdt-pri" id="cem-sok">Gravar</button><button class="cdt-b" id="cem-sno">Cancelar</button></div></div>';
    const q = x => cx.querySelector(x), nq = new Map(), op = () => {
      const t = q('#cem-dn').value.trim().toLowerCase(), l = v.jazigos.features.map(f => f.properties).filter(p => p.id !== j.id && (!t || p.numero.toLowerCase().includes(t))); v.quadras.forEach(k => nq.set(k.id, k.nome));
      q('[data-c=jazigo_id]').innerHTML = this._op([['', l.length ? 'Escolha' : 'Nenhum']].concat(l.slice(0, this.MAX_OPCOES).map(p => [p.id, this._nome({ quadra: nq.get(p.quadra_id), numero: p.numero }) + ' — ' + d.situacoes[p.situacao]])), ''); q('#cem-dm').textContent = l.length > this.MAX_OPCOES ? 'Mostrando ' + this.MAX_OPCOES + ' de ' + this._n(l.length) + ': escreva o número.' : '';
    };
    q('[data-c=destino]').onchange = e => { q('#cem-dest').style.display = e.target.value === 'jazigo' ? '' : 'none'; }; q('#cem-dn').oninput = op; op();
    q('#cem-dc').onchange = async e => { const id = +e.target.value; try { const n = await this._req('GET', '/cemiterio/' + id); if (+q('#cem-dc').value === id) { v = n; op(); } } catch (x) { this._msg(x.message, true); } };
    cx.scrollIntoView({ block: 'nearest' }); q('#cem-sno').onclick = () => { cx.innerHTML = ''; };
    q('#cem-sok').onclick = () => { const c = this._ler(cx); if (c.destino !== 'jazigo') delete c.jazigo_id; this._grava(q('#cem-sok'), async confirmado => { await this._req('POST', '/sepultamento/' + s.id + '/saida', Object.assign({ confirmado }, c)); await refaz('Saída registrada.'); }); };
  },

  /* ── titulares ─────────────────────────────────────────────────────────── */
  async _titulares(jaz, aviso) {
    const cx = document.getElementById('cem-tit'), vez = this._vez, E = x => this.esc(x), P = this._d.papeis; let r; try { r = await this._req('GET', '/jazigo/' + jaz + '/titulares'); } catch (e) { return this._msg(e.message, true); }
    if (!cx || vez !== this._vez) return; if (aviso) this._msg(aviso);
    cx.innerHTML = (r.itens.length ? '<table id="cem-tits"><tbody>' + r.itens.map(t => '<tr data-id="' + t.vinculo_id + '"' + (t.encerrado_em ? ' style="opacity:.6"' : '') + '><td><b>' + E(t.nome) + '</b> · ' + E(P[t.papel]) + '<br><span class="cdt-cinza">' + E([t.cpf_cnpj_formatado, t.telefone, t.email, t.endereco].filter(Boolean).join(' · ')) + '</span>' + (t.encerrado_em ? '<br>até ' + this._quando(t.encerrado_em) : '') + '</td><td>' + (t.encerrado_em ? '' : '<button class="cdt-b" data-tira>Retirar</button>') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum titular informado.</div>') +
      '<div class="cem-lin"><button class="cdt-b" id="cem-ntit">＋ Titular</button></div><div id="cem-ftit"></div>';
    cx.querySelector('#cem-ntit').onclick = () => this._formTitular(jaz);
    cx.querySelectorAll('[data-tira]').forEach(b => { b.onclick = () => { if (b.textContent !== 'Confirmar') { b.textContent = 'Confirmar'; return; } this._grava(b, async () => { await this._req('DELETE', '/titular/' + b.closest('tr').dataset.id); await this._titulares(jaz, 'Titular retirado.'); }); }; });
  },
  _formTitular(jaz) {
    const cx = document.getElementById('cem-ftit'), E = x => this.esc(x), t = (k, r, n) => '<label>' + r + ' <input type="text" data-p="' + k + '" maxlength="' + n + '" autocomplete="off"></label>';
    cx.innerHTML = '<div class="cem-cx"><div class="cem-lin"><label>É <select id="cem-papel">' + this._op(Object.entries(this._d.papeis), 'concessionario') + '</select></label><label>Pessoa já cadastrada <input type="text" id="cem-pq" maxlength="80" placeholder="Nome ou CPF/CNPJ" autocomplete="off"></label><button class="cdt-b" id="cem-pb">Buscar</button><button class="cdt-b" id="cem-tno">Cancelar</button></div><div id="cem-pres"></div>' +
      '<details id="cem-pnova"><summary>Cadastrar pessoa nova</summary><div class="cem-lin"><label>Tipo <select data-p="tipo"><option value="F">Pessoa física</option><option value="J">Pessoa jurídica</option></select></label>' + t('nome', 'Nome ou razão social *', 200) + t('cpf_cnpj', 'CPF ou CNPJ', 20) + t('telefone', 'Telefone', 40) + t('email', 'E-mail', 160) + t('endereco', 'Endereço', 300) + '</div><button class="cdt-b cdt-pri" id="cem-pok">Cadastrar e ligar ao jazigo</button></details></div>';
    const q = s => cx.querySelector(s), liga = (b, corpo) => this._grava(b, async () => { await this._req('POST', '/jazigo/' + jaz + '/titulares', Object.assign({ papel: q('#cem-papel').value }, corpo)); await this._titulares(jaz, 'Titular incluído.'); });
    const busca = async () => {
      let r; try { r = await this._req('GET', '/pessoas?q=' + encodeURIComponent(q('#cem-pq').value.trim()), undefined, '/api/cadastro/'); } catch (e) { return this._msg(e.message, true); } this._msg(''); if (!q('#cem-pres')) return;
      q('#cem-pres').innerHTML = r.itens.length ? '<table><tbody>' + r.itens.map(p => '<tr><td>' + E(p.nome) + ' <span class="cdt-cinza">' + E(p.cpf_cnpj_formatado) + '</span></td><td><button class="cdt-b" data-pid="' + p.id + '">Ligar</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Ninguém encontrado: cadastre a pessoa abaixo.</div>'; cx.querySelectorAll('[data-pid]').forEach(b => { b.onclick = () => liga(b, { pessoa_id: +b.dataset.pid }); });
    };
    q('#cem-pb').onclick = busca; q('#cem-pq').onkeydown = e => { if (e.key === 'Enter') busca(); }; q('#cem-tno').onclick = () => { cx.innerHTML = ''; };
    q('#cem-pok').onclick = () => { const pessoa = {}; cx.querySelectorAll('[data-p]').forEach(i => { pessoa[i.dataset.p] = i.value.trim(); }); liga(q('#cem-pok'), { pessoa }); };
  },
};
['_barra', '_clique', '_desenhar', '_fimMapa'].forEach(k => { CemiteriosCadastro[k] = RuralCadastro[k]; });

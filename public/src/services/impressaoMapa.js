/* SGA — impressão do mapa (F129: Planalto nº 24; Nova Prata NP58)
 *
 * Título, subtítulo, brasão ou logotipo, tamanho e orientação da folha; depois, o mapa aparece na folha, no tamanho real dela, para a pessoa acertar a posição
 * e a escala antes de imprimir ou gerar o PDF. Sai com escala numérica e gráfica, seta de norte e legenda, com tudo o que está no mapa ou só com os elementos
 * selecionados (o desenho selecionado, a ficha ou o painel aberto, o resultado da consulta e o da busca).
 * O navegador imprime 96 px por polegada: a folha é montada em milímetros e a escala numérica vale no papel (no centro do mapa), com a impressão em 100%.
 */
Object.assign(FerramentasMapa, {
  FOLHAS: { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189] }, MARGEM: 10,          // mm
  ESCALAS: [250, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000, 250000],
  _imp: null,          // a impressão em andamento: { o, tela, lugar (de onde o mapa saiu), vista, snap, maximo, escala (a digitada), sel }

  _impEsc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _impChave() { return 'sga_impressao_' + ((SGA.config && SGA.config.codIBGE) || 'geral'); },

  /** o que está selecionado ou marcado no mapa: [{ geometry, estilo }], sem repetir a mesma geometria */
  _impSelecionados() {
    const out = [], vistos = new Set(), P = { color: '#b23b00', weight: 2.5, fillColor: '#ffb300', fillOpacity: 0.2 };
    const poe = (g, e) => { if (!g || !g.type) return; const k = JSON.stringify(g); if (vistos.has(k)) return; vistos.add(k); out.push({ geometry: g, estilo: Object.assign({}, P, e) }); };
    const opcoes = l => { const o = {}; ['color', 'weight', 'dashArray', 'fillColor', 'fillOpacity', 'opacity', 'radius'].forEach(k => { if (l.options && l.options[k] != null) o[k] = l.options[k]; }); return o; };
    const camada = (l, e) => { if (l.eachLayer) return l.eachLayer(x => camada(x, e)); if (l.toGeoJSON) poe(l.toGeoJSON(10).geometry, e || opcoes(l)); };
    const E = window.EditorMapa, M = window.CamadasMunicipio, C = window.CadastroMapa, Q = window.ConsultaCadastro;
    if (E && E._fg && E._sel) E._selecionadas().forEach(l => camada(l, {}));
    if (M && M._pf) camada(M._pf.l);
    if (C && C._sel && document.getElementById('cad-ficha')) camada(C._sel, {});
    if (Q && Q._res) Q._res.itens.forEach(i => poe(i.geometria, Q.ESTILO));
    if (this._destaque && this._map.hasLayer(this._destaque)) camada(this._destaque, {});
    return out;
  },

  /* ── o que vai no papel ───────────────────────────────────────────────── */
  imprimir() {
    if (this._imp) return;
    const mun = (SGA.config && SGA.config.municipioAtivo) ? SGA.config.municipioAtivo.nome : 'Rio Grande do Sul', E = this._impEsc, sel = this._impSelecionados();
    let salvo = {}; try { salvo = JSON.parse(localStorage.getItem(this._impChave()) || '{}') || {}; } catch (e) {}
    let d = document.getElementById('fm-imp-dlg'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'fm-imp-dlg';
    d.style.cssText = 'position:fixed;inset:0;z-index:6000;background:rgba(20,28,24,.55);display:flex;align-items:center;justify-content:center;padding:14px;overflow:auto';
    const S = 'margin-top:3px;padding:6px 8px;border:1px solid #bbb;border-radius:4px;background:#fff;color:#222;font:13px system-ui,Arial;box-sizing:border-box', C = 'style="display:block;width:100%;' + S + '"';
    const op = (v, t, a) => '<option value="' + v + '"' + (v === a ? ' selected' : '') + '>' + t + '</option>', cx = (id, t, on, mais) => '<label style="display:flex;gap:6px;align-items:center;margin-bottom:6px"><input id="' + id + '" type="checkbox"' + (on ? ' checked' : '') + (mais || '') + '> ' + t + '</label>';
    d.innerHTML = '<div style="background:#fff;color:#222;border-radius:8px;padding:16px 18px;width:min(470px,100%);max-height:100%;overflow:auto;font:13px/1.4 system-ui,Arial,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.4)">' +
      '<b style="font-size:15px">Imprimir o mapa</b><div style="color:#555;margin:2px 0 10px">Na tela seguinte você acerta a posição e a escala na folha.</div>' +
      '<label style="display:block;margin-bottom:8px">Título <input id="fm-imp-tit" type="text" maxlength="120" value="' + E(salvo.titulo || ('Mapa de ' + mun)) + '" ' + C + '></label>' +
      '<label style="display:block;margin-bottom:8px">Subtítulo <input id="fm-imp-sub" type="text" maxlength="160" value="' + E(salvo.subtitulo || '') + '" placeholder="ex.: Cadastro imobiliário — lotes e quadras" ' + C + '></label>' +
      '<label style="display:block;margin-bottom:6px">Brasão ou logotipo (imagem PNG, JPG ou SVG, até 400 kB) <input id="fm-imp-logo" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" ' + C + '></label>' +
      '<div id="fm-imp-prev" style="min-height:8px;margin-bottom:6px"></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px"><label>Folha <select id="fm-imp-folha-t" style="' + S + '">' + Object.keys(this.FOLHAS).map(k => op(k, k, salvo.folha || 'A4')).join('') + '</select></label>' +
      '<label>Orientação <select id="fm-imp-orient" style="' + S + '">' + op('paisagem', 'Paisagem (deitada)', salvo.orientacao) + op('retrato', 'Retrato (em pé)', salvo.orientacao) + '</select></label></div>' +
      cx('fm-imp-norte', 'seta de norte', salvo.norte !== false) + cx('fm-imp-leg', 'legenda das camadas ligadas', salvo.legenda !== false) +
      cx('fm-imp-so', 'só os elementos selecionados ou marcados' + (sel.length ? ' (' + sel.length + ')' : ' — nenhum agora'), false, sel.length ? '' : ' disabled') +
      cx('fm-imp-lembrar', 'lembrar neste navegador para as próximas impressões', true) +
      '<div id="fm-imp-msg" style="color:#b23b00;min-height:16px"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button id="fm-imp-nao" style="padding:7px 12px;border:1px solid #bbb;background:#f4f4f4;color:#222;border-radius:5px;cursor:pointer">Cancelar</button>' +
      '<button id="fm-imp-ok" style="padding:7px 14px;border:0;background:#1b7a3d;color:#fff;font-weight:700;border-radius:5px;cursor:pointer">Ajustar na folha →</button></div></div>';
    document.body.appendChild(d);
    const q = s => d.querySelector(s); let logo = /^data:image\//.test(salvo.logo || '') ? salvo.logo : '';
    const prev = () => { q('#fm-imp-prev').innerHTML = logo ? '<img src="' + E(logo) + '" alt="" style="max-height:54px;max-width:160px;vertical-align:middle"> <button id="fm-imp-tirar" style="margin-left:8px;border:1px solid #bbb;background:#f4f4f4;color:#222;border-radius:4px;cursor:pointer;padding:2px 8px">Tirar</button>' : '';
      const b = q('#fm-imp-tirar'); if (b) b.onclick = () => { logo = ''; q('#fm-imp-logo').value = ''; prev(); }; };
    prev();
    q('#fm-imp-logo').onchange = e => {
      const f = e.target.files && e.target.files[0], msg = q('#fm-imp-msg'); msg.textContent = ''; if (!f) return;
      if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(f.type)) { msg.textContent = 'Use uma imagem PNG, JPG, SVG ou WebP.'; e.target.value = ''; return; }
      if (f.size > 400 * 1024) { msg.textContent = 'A imagem tem ' + Math.round(f.size / 1024) + ' kB; o limite é 400 kB.'; e.target.value = ''; return; }
      const r = new FileReader(); r.onload = () => { logo = String(r.result); prev(); }; r.readAsDataURL(f);
    };
    q('#fm-imp-nao').onclick = () => d.remove();
    q('#fm-imp-ok').onclick = () => {
      const o = { titulo: q('#fm-imp-tit').value.trim() || ('Mapa de ' + mun), subtitulo: q('#fm-imp-sub').value.trim(), logo, folha: q('#fm-imp-folha-t').value, orientacao: q('#fm-imp-orient').value, norte: q('#fm-imp-norte').checked, legenda: q('#fm-imp-leg').checked };
      try { if (q('#fm-imp-lembrar').checked) localStorage.setItem(this._impChave(), JSON.stringify(o)); else localStorage.removeItem(this._impChave()); } catch (e) {}
      const so = q('#fm-imp-so').checked; d.remove(); this._impPrevia(Object.assign(o, { selecionados: so ? sel : null }));
    };
    q('#fm-imp-tit').focus();
  },

  /* ── a folha na tela ──────────────────────────────────────────────────── */
  /** largura e altura úteis da folha, em mm */
  _impMedidas(o) { const f = this.FOLHAS[o.folha] || this.FOLHAS.A4, [l, a] = o.orientacao === 'retrato' ? f : [f[1], f[0]]; return { papel: [l, a], util: [l - 2 * this.MARGEM, a - 2 * this.MARGEM - 1] }; },          // 1 mm de folga: o arredondamento não pode abrir outra folha
  _impPrevia(o) {
    const m = this._map, cont = m.getContainer(), E = this._impEsc, med = this._impMedidas(o); if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (!document.getElementById('fm-imp-css')) { const st = document.createElement('style'); st.id = 'fm-imp-css';
      st.textContent = '#fm-imp-tela{position:fixed;inset:0;z-index:6000;background:#59635e;display:flex;flex-direction:column}#fm-imp-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;background:#fff;color:#222;font:13px system-ui,Arial,sans-serif}' +
        '#fm-imp-barra button,#fm-imp-barra input{padding:6px 10px;border:1px solid #bbb;background:#f7f7f7;color:#222;border-radius:5px;font:inherit}#fm-imp-barra input{background:#fff!important;color:#222!important}#fm-imp-barra button{cursor:pointer}#fm-imp-barra #fm-imp-vai{background:#1b7a3d;border-color:#1b7a3d;color:#fff;font-weight:700}' +
        '#fm-imp-area{flex:1;position:relative;overflow:hidden}#fm-imp-folha{position:absolute;transform-origin:0 0;background:#fff;color:#000;display:flex;flex-direction:column;box-shadow:0 0 0 1px #222,0 6px 30px rgba(0,0,0,.5);-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
        '#fm-imp-cab{display:flex;flex:0 0 auto;align-items:center;gap:12px;padding:2mm 3mm;border-bottom:1.5px solid #222}#fm-imp-cab img{height:18mm;width:auto;max-width:40mm;flex:0 0 auto}#fm-imp-cab h1{margin:0;font:700 16pt Arial,sans-serif;color:#000}' +
        '#fm-imp-cab p{margin:2px 0 0;font:11pt Arial,sans-serif;color:#222}#fm-imp-cab small{font:8.5pt Arial,sans-serif;color:#333;text-align:right;white-space:nowrap}#fm-imp-corpo{flex:1;position:relative;overflow:hidden}' +
        '#fm-imp-corpo #leaflet-map{position:absolute!important;inset:0!important;width:auto!important;height:auto!important;min-height:0!important;margin:0!important;border:0!important;border-radius:0!important}' +
        '#fm-imp-corpo .leaflet-control-container > div > :not(.leaflet-control-attribution){display:none!important}.fm-imp-caixa{position:absolute;z-index:1200;background:rgba(255,255,255,.93);border:1px solid #444;padding:1.5mm 2mm;font:8.5pt/1.3 Arial,sans-serif;color:#000;pointer-events:none}' +
        '#fm-imp-esc{right:2mm;bottom:6mm;text-align:center}#fm-imp-legenda{left:2mm;bottom:2mm;max-width:45%;max-height:60%;overflow:hidden}#fm-imp-legenda :not(svg):not(svg *){color:#000!important}#fm-imp-legenda .legend-row{display:flex;align-items:center;gap:5px;margin-top:2px}#fm-imp-legenda .cm-fora{display:none}#fm-imp-ns{right:2mm;top:2mm;padding:1mm 1.5mm}' +
        '.fm-imp-so .leaflet-map-pane > .leaflet-pane:not(.leaflet-tile-pane):not(.leaflet-fmsel-pane){display:none!important}' +
        '@media print{body.fm-imprimindo{margin:0!important;padding:0!important;height:auto!important;overflow:visible!important;background:#fff!important}body.fm-imprimindo > *:not(#fm-imp-tela){display:none!important}body.fm-imprimindo #fm-imp-tela{position:static;display:block;background:none}' +
        'body.fm-imprimindo #fm-imp-barra{display:none}body.fm-imprimindo #fm-imp-area{position:static;overflow:visible}body.fm-imprimindo #fm-imp-folha{position:relative;left:0!important;top:0!important;transform:none!important;box-shadow:none}}';
      document.head.appendChild(st); }
    let pagina = document.getElementById('fm-imp-pag'); if (!pagina) { pagina = document.createElement('style'); pagina.id = 'fm-imp-pag'; document.head.appendChild(pagina); }
    pagina.textContent = '@page{size:' + med.papel[0] + 'mm ' + med.papel[1] + 'mm;margin:' + this.MARGEM + 'mm}@media print{html{background:#fff!important}}';
    const t = document.createElement('div'); t.id = 'fm-imp-tela';
    t.innerHTML = '<div id="fm-imp-barra"><b>' + E(o.folha || 'A4') + ' · ' + (o.orientacao === 'retrato' ? 'retrato' : 'paisagem') + '</b><label>Escala 1: <input id="fm-imp-n" type="text" inputmode="numeric" list="fm-imp-ns-l" style="width:90px"></label><datalist id="fm-imp-ns-l">' + this.ESCALAS.map(n => '<option value="' + n + '">').join('') + '</datalist>' +
      '<button id="fm-imp-aplica">Aplicar</button><span id="fm-imp-aviso" style="flex:1;min-width:180px;color:#555">Arraste o mapa para posicionar; a roda do mouse muda a escala.</span><button id="fm-imp-sai">Cancelar</button><button id="fm-imp-vai">🖨 Imprimir / PDF</button></div>' +
      '<div id="fm-imp-area"><div id="fm-imp-folha" style="width:' + med.util[0] + 'mm;height:' + med.util[1] + 'mm"><div id="fm-imp-cab">' + (o.logo ? '<img src="' + E(o.logo) + '" alt="">' : '') + '<div style="flex:1"><h1>' + E(o.titulo) + '</h1>' + (o.subtitulo ? '<p>' + E(o.subtitulo) + '</p>' : '') + '</div>' +
      '<small>' + E(new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) + '<br>SGA · SIRGAS 2000</small></div><div id="fm-imp-corpo">' +
      (o.norte === false ? '' : '<div id="fm-imp-ns" class="fm-imp-caixa"><svg width="9mm" height="13mm" viewBox="0 0 36 52" role="img" aria-label="Norte para cima"><text x="18" y="12" text-anchor="middle" font-family="Arial" font-weight="700" font-size="14">N</text><path d="M18 15 L29 49 L18 41 Z" fill="#000"/><path d="M18 15 L7 49 L18 41 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg></div>') +
      '<div id="fm-imp-esc" class="fm-imp-caixa"></div></div></div></div>';
    m.closePopup(); document.body.appendChild(t); document.body.classList.add('fm-imprimindo');
    this._imp = { o, tela: t, lugar: { pai: cont.parentNode, prox: cont.nextSibling }, vista: [m.getCenter(), m.getZoom()], snap: m.options.zoomSnap, maximo: m.options.maxZoom, escala: null, sel: null };
    t.querySelector('#fm-imp-corpo').prepend(cont); m.options.zoomSnap = 0; m.setMaxZoom(22);          // escala exata: o zoom deixa de ser inteiro
    m.invalidateSize({ animate: false });
    if (o.selecionados && o.selecionados.length) {
      if (!m.getPane('fmsel')) m.createPane('fmsel').style.zIndex = 420; cont.classList.add('fm-imp-so');
      this._imp.sel = L.geoJSON({ type: 'FeatureCollection', features: o.selecionados.map(s => ({ type: 'Feature', properties: { e: s.estilo }, geometry: s.geometry })) }, { pane: 'fmsel', interactive: false, style: f => f.properties.e, pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ pane: 'fmsel', radius: 6 }, f.properties.e)) }).addTo(m);
      const b = this._imp.sel.getBounds(); if (b.isValid()) m.fitBounds(b.pad(0.1), { maxZoom: 19, animate: false });
    } else if (o.legenda !== false) this._impLegenda();
    const q = s => t.querySelector(s), ap = () => this._impEscala(q('#fm-imp-n').value);
    this._imp.vira = () => this._impMostra(); this._imp.cabe = () => this._impCabe(); m.on('zoomend moveend', this._imp.vira); window.addEventListener('resize', this._imp.cabe);
    q('#fm-imp-aplica').onclick = ap; q('#fm-imp-n').onkeydown = e => { if (e.key === 'Enter') ap(); }; q('#fm-imp-n').onchange = ap;
    q('#fm-imp-sai').onclick = () => this._fimImpressao(); q('#fm-imp-vai').onclick = () => this._impMandar();
    this._impCabe(); this._impMostra();
  },
  /** a folha inteira na tela, reduzida; o Leaflet desconta a redução ao ler o mouse */
  _impCabe() {
    const a = this._imp.tela.querySelector('#fm-imp-area'), f = a.firstElementChild, k = Math.min(1, (a.clientWidth - 24) / f.offsetWidth, (a.clientHeight - 24) / f.offsetHeight);
    f.style.transform = 'scale(' + k + ')'; f.style.left = Math.max(12, (a.clientWidth - f.offsetWidth * k) / 2) + 'px'; f.style.top = '12px';
  },
  _impLegenda() {
    const p = [], leg = document.querySelector('#p-mapa .map-legend'), cm = document.getElementById('cm-legenda'), tm = document.getElementById('tm-legenda'), risco = document.getElementById('lb-risco');
    if (leg && risco && /\bon(-|\b)/.test(risco.className)) p.push([...leg.children].filter(e => e !== cm).map(e => e.outerHTML).join(''));
    if (cm && cm.style.display !== 'none') p.push(cm.innerHTML); if (tm) p.push(tm.innerHTML); if (!p.length) return;
    const d = document.createElement('div'); d.id = 'fm-imp-legenda'; d.className = 'fm-imp-caixa'; d.innerHTML = p.join('<hr style="border:0;border-top:1px solid #999;margin:1.5mm 0">'); this._imp.tela.querySelector('#fm-imp-corpo').appendChild(d);
  },
  /** põe o mapa na escala 1:n, no centro da folha */
  _impEscala(v) {
    const n = Number(String(v).replace(/^\s*1\s*:/, '').replace(/[.\s]/g, '')), av = this._imp.tela.querySelector('#fm-imp-aviso'), m = this._map; av.style.color = '#b23b00';
    if (!(n >= 50 && n <= 50000000)) { av.textContent = 'Digite o denominador da escala, de 50 a 50.000.000. Exemplo: 2000.'; return; }
    this._imp.escala = null; m.setView(m.getCenter(), m.getZoom() + Math.log2(this.escalaNumerica() / n), { animate: false }); const real = this.escalaNumerica();
    if (Math.abs(real / n - 1) > 0.001) { av.textContent = 'O mapa não chega a essa escala: ficou em 1:' + Math.round(real).toLocaleString('pt-BR') + '.'; this._impMostra(); return; }
    this._imp.escala = n; av.style.color = '#555'; av.textContent = 'Imprima em 100% (sem “ajustar à página”) para a escala valer no papel.'; this._impMostra();
  },
  /** a escala na barra e no papel; a digitada continua valendo enquanto a pessoa só arrasta */
  _impMostra() {
    const i = this._imp; if (!i) return; const real = this.escalaNumerica(); if (i.escala && Math.abs(real / i.escala - 1) > 0.01) i.escala = null;
    const n = i.escala || (real >= 1000 ? Math.round(real / 10) * 10 : Math.round(real)), t = i.tela, c = t.querySelector('#fm-imp-n'); if (document.activeElement !== c || i.escala) c.value = n.toLocaleString('pt-BR');
    // a barra: o maior comprimento "redondo" que caiba em 50 mm de papel
    const teto = real * 0.05, p = 10 ** Math.floor(Math.log10(teto * 1.001)), L_ = [5, 2, 1].map(k => k * p).find(x => x <= teto * 1.001), mm = L_ / real * 1000, rot = L_ >= 1000 ? (L_ / 1000).toLocaleString('pt-BR') + ' km' : L_.toLocaleString('pt-BR') + ' m';
    t.querySelector('#fm-imp-esc').innerHTML = '<b>Escala 1:' + n.toLocaleString('pt-BR') + '</b><div id="fm-imp-regua" style="display:flex;width:' + mm.toFixed(3) + 'mm;height:1.6mm;border:.3mm solid #000;box-sizing:border-box;margin:1mm auto .5mm"><i style="flex:1;background:#000"></i><i style="flex:1;background:#fff"></i></div><div style="display:flex;justify-content:space-between;gap:6px"><span>0</span><span>' + rot + '</span></div>';
  },
  /** espera o fundo e as camadas carregarem no tamanho da folha (no máximo 8 s) e abre a impressão do navegador */
  _impMandar() {
    const i = this._imp, m = this._map; if (!i || i.indo) return; i.indo = true; if (i.escala) this._impEscala(i.escala);          // arrastado para outra latitude, a escala volta a ser a digitada
    const av = i.tela.querySelector('#fm-imp-aviso'), t0 = Date.now(); av.textContent = 'Preparando a impressão…';
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'impressão do mapa: ' + i.o.titulo.slice(0, 80));
    const carregando = () => { let c = false; m.eachLayer(l => { if (l instanceof L.TileLayer && l.isLoading && l.isLoading()) c = true; }); return c; };
    const tentar = () => {
      if (this._imp !== i) return; const dt = Date.now() - t0; if ((dt < 1000 || carregando()) && dt < 8000) { setTimeout(tentar, 250); return; }
      let feito = false; const fim = () => { if (feito) return; feito = true; window.removeEventListener('afterprint', fim); if (this._imp === i) this._fimImpressao(); };
      window.addEventListener('afterprint', fim); m.eachLayer(l => { const t = l.getTooltip && l.getTooltip(); if (t && !t.options.permanent) l.closeTooltip(); });          // a dica que o mouse abriu não vai para o papel
      const antes = Date.now(); window.print();
      // onde a janela de impressão segura a página (computador), ao voltar já terminou; no celular ela volta na hora e o aviso "afterprint" encerra
      if (Date.now() - antes > 500) fim(); else setTimeout(fim, 60000);
    };
    setTimeout(tentar, 400);
  },
  /** devolve o mapa ao lugar, na posição em que estava */
  _fimImpressao() {
    const i = this._imp, m = this._map; if (!i) return; this._imp = null; m.off('zoomend moveend', i.vira); window.removeEventListener('resize', i.cabe); if (i.sel) i.sel.remove();
    const c = m.getContainer(); c.classList.remove('fm-imp-so'); i.lugar.pai.insertBefore(c, i.lugar.prox); i.tela.remove(); document.body.classList.remove('fm-imprimindo');
    const p = document.getElementById('fm-imp-pag'); if (p) p.remove(); m.options.zoomSnap = i.snap; m.setMaxZoom(i.maximo); m.invalidateSize({ animate: false }); m.setView(i.vista[0], i.vista[1], { animate: false });
  },
});

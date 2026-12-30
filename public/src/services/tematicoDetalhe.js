/* SGA — mapa temático: estilo das classes e filtros do mapa de calor
 *
 * F090 (Luiziana nº 222 a 227; Treze de Maio nº 199 a 208; Nova Prata NP10): intervalos digitados pela pessoa; cor de cada classe trocada na mão; borda,
 * espessura, traço e, nos pontos, símbolo e tamanho do tema; ou o estilo da própria camada, com só a cor vinda do tema.
 * F095 (Luiziana nº 248 e 249; Treze de Maio nº 221 e 222): peso por um atributo numérico e condições combinadas com E e OU sobre as feições que participam.
 * As condições seguem a precedência usual: as ligadas por E formam um grupo, e basta um grupo valer ("a E b OU c" é "(a E b) OU c").
 */
Object.assign(TematicoMapa, {
  OPS: { igual: 'é igual a', diferente: 'é diferente de', maior: 'é maior que', maiorigual: 'é maior ou igual a', menor: 'é menor que', menorigual: 'é menor ou igual a', contem: 'contém', vazio: 'está vazio', preenchido: 'está preenchido' },
  MAX_CONDICOES: 10,

  /* ── condições ── */
  _vale(v, k) {
    if (k.op === 'vazio') return v == null; if (k.op === 'preenchido') return v != null; if (v == null) return k.op === 'diferente';
    const t = x => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase(), a = this._numero(v), b = this._numero(k.valor), n = a != null && b != null;
    switch (k.op) {
      case 'igual': return n ? a === b : t(v) === t(k.valor); case 'diferente': return n ? a !== b : t(v) !== t(k.valor); case 'contem': return t(v).includes(t(k.valor));
      case 'maior': return n && a > b; case 'maiorigual': return n && a >= b; case 'menor': return n && a < b; case 'menorigual': return n && a <= b; default: return false;
    }
  },
  /** a feição passa nas condições? Sem nenhuma, passa */
  _passa(l, cs) {
    if (!cs || !cs.length) return true;
    const grupos = []; cs.forEach((k, i) => { if (!i || k.liga === 'ou') grupos.push([]); grupos[grupos.length - 1].push(k); });
    return grupos.some(g => g.every(k => this._vale(this._valor(l, k.campo), k)));
  },
  _textoCondicoes(cs) { return cs.map((k, i) => (i ? (k.liga === 'ou' ? ' OU ' : ' E ') : '') + (k.campoNome || k.campo) + ' ' + this.OPS[k.op] + (/^(vazio|preenchido)$/.test(k.op) ? '' : ' ' + k.valor)).join(''); },
  /** os pontos do mapa de calor: [lat, lng, peso], e quantas feições ficaram de fora (filtradas, ou sem número no atributo de peso) */
  _pontosCalor(c, tema) {
    const out = []; let fora = 0;
    c.camada.eachLayer(l => {
      if (!this._passa(l, tema.condicoes)) { fora++; return; }
      const v = tema.peso ? this._numero(this._valor(l, tema.peso)) : 1; if (!(v > 0)) { fora++; return; }
      const b = l.getLatLng ? null : l.getBounds && l.getBounds(), ll = b ? b.isValid() && b.getCenter() : l.getLatLng && l.getLatLng(); if (ll) out.push([ll.lat, ll.lng, v]);
    });
    // o peso é relativo à média: com ou sem ele, a mesma intensidade dá um mapa parecido
    const media = out.reduce((s, p) => s + p[2], 0) / (out.length || 1); if (tema.peso) out.forEach(p => { p[2] /= media; });
    return { pts: out, fora };
  },

  /* ── estilo das classes ── */
  _opcoesClasse(tema, k, g) {          // k: a classe, ou nada para as feições sem valor
    const e = tema.estilo, cor = k ? k.cor : this.SEM_VALOR;
    if (e && e.herdar) return g === 'linha' ? { color: cor } : { fillColor: cor, fillOpacity: 0.78 };
    const base = g === 'linha' ? { color: cor, weight: 3.5, opacity: 1, dashArray: null } : { color: '#4a4a4a', weight: 0.7, opacity: 1, dashArray: null, fillColor: cor, fillOpacity: g === 'ponto' ? 0.95 : 0.78 };
    if (!e) return base;
    Object.assign(base, { weight: +e.espessura, dashArray: SimboloCamada.TRACO[e.traco] || null }); if (g !== 'linha') { base.color = e.borda; base.fillOpacity = +e.opacidade; }
    if (g === 'ponto') Object.assign(base, { radius: +e.raio, simbolo: (k && k.simbolo) || e.simbolo || null });
    return base;
  },
  /** o símbolo de uma classe na legenda, igual ao do mapa */
  _amostra(tema, k) {
    const c = this._por(tema.id), g = tema.geom || (c ? this._tipoGeom(c) : 'poligono'), o = this._opcoesClasse(tema, k, g), h = tema.estilo && tema.estilo.herdar && c ? CamadasMapa.estilo(c) : {};
    return SimboloCamada.svg(g, { cor: this._corSegura(o.color || h.cor), espessura: g === 'ponto' ? 1 : o.weight || h.espessura || 1, traco: tema.estilo ? (tema.estilo.herdar ? h.traco : tema.estilo.traco) : 'solida', preench: this._corSegura(o.fillColor), opacPreench: o.fillOpacity || 1, simbolo: o.simbolo || h.simbolo });
  },
  _corSegura(c) { return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#4a4a4a'; },
  _estiloPadrao(g) { return { herdar: false, borda: '#4a4a4a', espessura: g === 'linha' ? 3.5 : 0.7, traco: 'solida', opacidade: g === 'ponto' ? 0.95 : 0.78, raio: 6, simbolo: 'circulo' }; },

  /** os cortes digitados: "100; 250,5; 1.000" → números em ordem; o último vai até o maior valor */
  _cortes(texto) {
    const ps = String(texto || '').split(/[;\n]/).map(s => s.trim()).filter(Boolean), ns = ps.map(s => this._numero(s));
    if (!ps.length || ns.some(x => x == null)) throw new Error('Digite os limites das classes separados por ponto e vírgula. Exemplo: 100; 250; 500.');
    if (ns.length > 8) throw new Error('São no máximo 8 limites (9 classes).');
    if (ns.some((x, i) => i && x <= ns[i - 1])) throw new Error('Os limites precisam estar em ordem crescente, sem repetir.');
    return ns;
  },

  /* ── no painel ── */
  _htmlDetalhe(campos, atual, op, S, g) {
    const E = x => this._C().esc(x), e = Object.assign(this._estiloPadrao(g), atual.estilo), num = (id, t, a, b, p, v) => '<label class="tm-e">' + t + ' <input id="' + id + '" type="number" min="' + a + '" max="' + b + '" step="' + p + '" value="' + E(v) + '" style="width:70px"></label>';
    return { classes: '<label id="tm-l-cortes">Limites das classes <input id="tm-cortes" type="text" placeholder="100; 250; 500" value="' + E((atual.cortes || []).map(x => String(x).replace('.', ',')).join('; ')) + '" style="width:150px"></label>' +
        '<details id="tm-estilo"' + (atual.estilo ? ' open' : '') + '><summary>Estilo das feições</summary><div style="display:flex;flex-direction:column;gap:5px;margin-top:4px">' +
        '<label><input id="tm-e-herdar" type="checkbox"' + (e.herdar ? ' checked' : '') + '> usar o estilo da camada e mudar só a cor</label>' +
        (g === 'linha' ? '' : '<label class="tm-e">Cor da borda <input id="tm-e-borda" type="color" value="' + E(e.borda) + '"></label>') + num('tm-e-esp', 'Espessura (px)', 0, 12, 0.1, e.espessura) +
        '<label class="tm-e">Traço <select id="tm-e-traco" ' + S + '>' + Object.entries({ solida: 'Sólido', tracejada: 'Tracejado', pontilhada: 'Pontilhado' }).map(([k, t]) => op(k, t, e.traco)).join('') + '</select></label>' +
        (g === 'linha' ? '' : num('tm-e-opac', 'Opacidade do preenchimento (0 a 1)', 0, 1, 0.05, e.opacidade)) +
        (g === 'ponto' ? num('tm-e-raio', 'Tamanho (raio em px)', 1, 30, 1, e.raio) + '<label class="tm-e">Símbolo ' + SimboloCamada.campo(e.simbolo, 'id="tm-e-simb"') + '</label>' : '') + '</div></details>',
      calor: '<label class="tm-so-calor">Peso de cada feição <select id="tm-peso" ' + S + '>' + op('', 'Todas iguais (ocorrências)', atual.peso || '') + campos.map(x => op(x.k, x.t, atual.peso)).join('') + '</select></label>' +
        '<div class="tm-so-calor"><b>Só as feições em que</b><div id="tm-conds">' + (atual.condicoes || []).map((k, i) => this._linhaCondicao(campos, k, i, op, S)).join('') + '</div><button type="button" class="cdt-b" id="tm-mais">＋ Condição</button></div>' };
  },
  _linhaCondicao(campos, k, i, op, S) {
    return '<div class="tm-cond" style="display:flex;flex-wrap:wrap;gap:4px;margin:3px 0"><select data-c="liga" ' + S + (i ? '' : ' hidden') + '>' + op('e', 'E', k.liga) + op('ou', 'OU', k.liga) + '</select><select data-c="campo" ' + S + '>' + campos.map(x => op(x.k, x.t, k.campo)).join('') +
      '</select><select data-c="op" ' + S + '>' + Object.keys(this.OPS).map(o => op(o, this.OPS[o], k.op)).join('') + '</select><input data-c="valor" type="text" maxlength="200" value="' + this._C().esc(k.valor == null ? '' : k.valor) + '" style="width:90px"' + (/^(vazio|preenchido)$/.test(k.op) ? ' hidden' : '') +
      '><button type="button" class="cdt-b" data-c="tira" title="Tirar a condição">×</button></div>';
  },
  _ligarDetalhe(p, campos, op, S) {
    const q = s => p.querySelector(s), conds = q('#tm-conds'), metodo = q('#tm-metodo');
    const some = (e, x) => { e.style.display = x ? 'none' : ''; };
    const mostra = () => { some(q('#tm-l-cortes'), metodo.value !== 'definidos'); some(q('#tm-n').parentElement, metodo.value === 'definidos' || metodo.value === 'unicos'); p.querySelectorAll('.tm-e').forEach(e => some(e, q('#tm-e-herdar').checked)); };
    metodo.onchange = q('#tm-e-herdar').onchange = mostra; mostra();
    q('#tm-mais').onclick = () => { if (conds.children.length < this.MAX_CONDICOES) conds.insertAdjacentHTML('beforeend', this._linhaCondicao(campos, { liga: 'e', op: 'igual' }, conds.children.length, op, S)); };
    conds.onclick = e => { if (e.target.dataset.c === 'tira') { e.target.parentElement.remove(); if (conds.firstElementChild) conds.firstElementChild.querySelector('[data-c=liga]').hidden = true; } };
    conds.onchange = e => { if (e.target.dataset.c === 'op') e.target.parentElement.querySelector('[data-c=valor]').hidden = /^(vazio|preenchido)$/.test(e.target.value); };
  },
  _lerCondicoes(p) {
    return [...p.querySelectorAll('.tm-cond')].map(d => {
      const v = k => d.querySelector('[data-c=' + k + ']'), k = { liga: v('liga').value, campo: v('campo').value, campoNome: v('campo').selectedOptions[0].textContent, op: v('op').value, valor: v('valor').value.trim() };
      if (/^(vazio|preenchido)$/.test(k.op)) k.valor = ''; else if (!k.valor) throw new Error('Preencha o valor da condição sobre “' + k.campoNome + '”.');
      if (/^(maior|menor)/.test(k.op) && this._numero(k.valor) == null) throw new Error('A condição sobre “' + k.campoNome + '” compara números: digite um número.');
      return k;
    });
  },
  /** o estilo do formulário; nulo quando a pessoa não abriu o quadro e o tema não tinha estilo */
  _lerEstiloTema(p, g) {
    const q = s => p.querySelector(s), n = (id, a, b, pad) => { const e = q(id), v = e ? e.valueAsNumber : NaN; return v === v ? Math.min(b, Math.max(a, v)) : pad; }, d = this._estiloPadrao(g);
    if (!q('#tm-estilo').open) return null;
    if (q('#tm-e-herdar').checked) return { herdar: true };
    return { herdar: false, borda: q('#tm-e-borda') ? q('#tm-e-borda').value : d.borda, espessura: n('#tm-e-esp', 0, 12, d.espessura), traco: q('#tm-e-traco').value, opacidade: n('#tm-e-opac', 0, 1, d.opacidade), raio: n('#tm-e-raio', 1, 30, d.raio), simbolo: q('#tm-e-simb') ? SimboloCamada.ler(q('#tm-e-simb').value) : 'circulo' };
  },
  /** depois de aplicar: a cor (e, nos pontos, o símbolo) de cada classe, para trocar na mão */
  _editorClasses(p) {
    const d = p.querySelector('#tm-classes'), sel = p.querySelector('#tm-cam'), t = sel && this._temas[sel.value], E = x => this._C().esc(x); if (!d) return;
    if (!t || (t.modo || 'classes') !== 'classes') { d.innerHTML = ''; return; }
    const ponto = t.geom === 'ponto' && !(t.estilo && t.estilo.herdar);
    d.innerHTML = '<b>Cor de cada classe</b>' + t.classes.map((k, i) => '<div style="display:flex;gap:6px;align-items:center;margin-top:3px"><input type="color" data-k="' + i + '" value="' + E(k.cor) + '"><span style="flex:1">' + E(k.rotulo) + '</span>' +
      (ponto ? '<select data-ks="' + i + '" style="max-width:110px"><option value="">do tema</option>' + Object.keys(SimboloCamada.SIMBOLOS).map(s => '<option value="' + s + '"' + (k.simbolo === s ? ' selected' : '') + '>' + SimboloCamada.SIMBOLOS[s][0] + '</option>').join('') + '</select>' : '') + '</div>').join('');
    d.onchange = e => { const i = e.target.dataset; if (i.k != null) t.classes[+i.k].cor = e.target.value; else if (i.ks != null) { if (e.target.value) t.classes[+i.ks].simbolo = e.target.value; else delete t.classes[+i.ks].simbolo; } else return; this._pintar(t); this._legenda(); };
  },
});

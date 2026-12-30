/**
 * Rótulos das camadas no mapa (F049 e F050: Luiziana nº 95 a 109; Treze de Maio nº 104 a 118): o campo mostrado, a letra (cor, contorno, tamanho, família,
 * negrito, itálico, espaços), a posição (âncora, deslocamento, giro, alinhamento, quebra de linha), a faixa de zoom e o que fazer quando dois se encostam.
 * Usado no painel (camadasMapa.js, camadasMunicipio.js) e na consulta pública (consulta.html). O servidor aceita as mesmas opções (server/estiloMapa.js).
 * O valor do campo sai sempre como texto, nunca como HTML.
 */
const RotulosMapa = {
  PADRAO: { cor: '#1b2a22', contorno: '#ffffff', contornoLargura: 0, fundo: true, tamanho: 10, familia: 'padrao', negrito: false, italico: false, alinhar: 'centro', ancora: 'centro', giro: 'tela', angulo: 0,
    largura: 0, letras: 0, linhas: 1.2, dx: 0, dy: 0, zmin: 13, zmax: 24, colisao: 'evitar' },
  FONTES: { padrao: ['A do sistema', 'inherit'], arial: ['Arial', 'Arial,Helvetica,sans-serif'], verdana: ['Verdana', 'Verdana,Geneva,sans-serif'], estreita: ['Estreita', '"Arial Narrow","Roboto Condensed",sans-serif-condensed,sans-serif'],
    serifa: ['Com serifa', 'Georgia,"Times New Roman",serif'], maquina: ['De largura fixa', '"Courier New",Courier,monospace'] },
  /** a parte do texto que fica no lugar da feição: [nome, % da largura, % da altura] */
  ANCORAS: { centro: ['Centro', 50, 50], esquerda: ['Esquerda (texto à direita)', 0, 50], direita: ['Direita (texto à esquerda)', 100, 50], cima: ['Em cima (texto abaixo)', 50, 0], baixo: ['Embaixo (texto acima)', 50, 100],
    'cima-esquerda': ['Canto de cima, à esquerda', 0, 0], 'cima-direita': ['Canto de cima, à direita', 100, 0], 'baixo-esquerda': ['Canto de baixo, à esquerda', 0, 100], 'baixo-direita': ['Canto de baixo, à direita', 100, 100] },
  MAX: 1000,          // rótulos medidos por vez
  esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
  completo(r) { return Object.assign({}, this.PADRAO, r); },

  /* ── no mapa ── */
  css(r, giro) {
    const [, x, y] = this.ANCORAS[r.ancora], w = r.contornoLargura, sombra = [];
    for (let i = 0; w && i < 16; i++) { const a = i * Math.PI / 8; sombra.push((w * Math.cos(a)).toFixed(2) + 'px ' + (w * Math.sin(a)).toFixed(2) + 'px 0 ' + r.contorno); }
    return 'position:absolute;display:inline-block;pointer-events:none;padding:0 3px;border-radius:3px;color:' + r.cor + ';background:' + (r.fundo ? 'rgba(255,255,255,.85)' : 'none') + ';font:' + (r.italico ? 'italic ' : '') + (r.negrito ? '700 ' : '400 ') + r.tamanho + 'px/' + r.linhas + ' ' + (r.familia === 'padrao' ? 'sans-serif' : this.FONTES[r.familia][1]) +
      (r.familia === 'padrao' ? ';font-family:inherit' : '') + ';letter-spacing:' + r.letras + 'px;text-align:' + { esquerda: 'left', centro: 'center', direita: 'right' }[r.alinhar] + ';' +
      (r.largura ? 'width:max-content;max-width:' + r.largura + 'px;white-space:normal;overflow-wrap:anywhere' : 'white-space:nowrap') + (w ? ';text-shadow:' + sombra.join(',') : '') +
      ';transform-origin:' + x + '% ' + y + '%;transform:translate(calc(-' + x + '% + ' + r.dx + 'px),calc(-' + y + '% + ' + r.dy + 'px)) rotate(' + giro + 'deg)';
  },
  /** o meio da parte mais longa de uma linha, medido na tela, e a inclinação dela ali, sem deixar o texto de cabeça para baixo */
  _naLinha(m, l) {
    const partes = Array.isArray(l.getLatLngs()[0]) ? l.getLatLngs() : [l.getLatLngs()]; let melhor = null;
    partes.forEach(p => {
      const q = p.map(x => m.latLngToLayerPoint(x)), d = q.slice(1).map((b, i) => b.distanceTo(q[i])), t = d.reduce((a, b) => a + b, 0);
      if (t && (!melhor || t > melhor.t)) melhor = { q, d, t };
    });
    if (!melhor) return null;
    let i = 0, falta = melhor.t / 2;
    while (i < melhor.d.length - 1 && falta > melhor.d[i]) falta -= melhor.d[i++];
    const a = melhor.q[i], b = melhor.q[i + 1], k = falta / melhor.d[i]; let g = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (g > 90) g -= 180; else if (g < -90) g += 180;
    return { ll: m.layerPointToLatLng(L.point(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k)), giro: g };
  },
  /** desenha no grupo `lg` os rótulos de `lista` ([{ r: o rótulo, camadas: [grupos de feições] }], da que tem preferência para a última) */
  desenhar(m, lg, lista) {
    lg.clearLayers();
    const z = m.getZoom(), b = m.getBounds().pad(0.05), postos = [];
    lista.forEach(({ r: opcoes, camadas }) => {
      const r = this.completo(opcoes);
      if (!r.campo || z < r.zmin || z > r.zmax) return;
      camadas.forEach(c => c.eachLayer(l => {
        const v = l.feature && l.feature.properties && l.feature.properties[r.campo];
        if (postos.length >= this.MAX || v == null || v === '') return;
        const linha = l instanceof L.Polyline && !(l instanceof L.Polygon) ? this._naLinha(m, l) : null;
        const ll = l.getLatLng ? l.getLatLng() : linha ? linha.ll : l.getBounds && l.getBounds().isValid() ? l.getBounds().getCenter() : null;
        if (!ll || !b.contains(ll)) return;
        const mk = L.marker(ll, { interactive: false, keyboard: false, rotulo: true, icon: L.divIcon({ className: '', iconSize: null, html: '<span class="cm-rot" style="' + this.esc(this.css(r, r.angulo + (r.giro === 'linha' && linha ? linha.giro : 0))) + '">' + this.esc(v) + '</span>' }) });
        lg.addLayer(mk); postos.push({ mk, livre: r.colisao === 'sobrepor' });
      }));
    });
    // as medidas são lidas todas de uma vez, antes de tirar os que se encostam
    const cx = postos.map(p => p.mk._icon.firstChild.getBoundingClientRect()), ficam = [];
    postos.forEach((p, i) => {
      const c = cx[i];
      if (!p.livre && ficam.some(o => c.left < o.right && c.right > o.left && c.top < o.bottom && c.bottom > o.top)) lg.removeLayer(p.mk); else ficam.push(c);
    });
  },

  /* ── no formulário ── */
  /** as opções do rótulo, menos o campo (e, com semZoom, menos o zoom mínimo); cada uma num elemento com data-ro */
  form(opcoes, semZoom) {
    const r = this.completo(opcoes), E = x => this.esc(x);
    const num = (k, t, de, ate, passo) => '<label>' + t + ' <input type="number" data-ro="' + k + '" min="' + de + '" max="' + ate + '" step="' + passo + '" value="' + E(r[k]) + '"></label>';
    const cor = (k, t) => '<label>' + t + ' <input type="color" data-ro="' + k + '" value="' + E(r[k]) + '"></label>', sim = (k, t) => '<label>' + t + ' <input type="checkbox" data-ro="' + k + '"' + (r[k] ? ' checked' : '') + '></label>';
    const uma = (k, t, ops) => '<label>' + t + ' <select data-ro="' + k + '">' + Object.keys(ops).map(o => '<option value="' + o + '"' + (o === r[k] ? ' selected' : '') + '>' + E([].concat(ops[o])[0]) + '</option>').join('') + '</select></label>';
    return cor('cor', 'Cor do texto') + cor('contorno', 'Cor do contorno') + num('contornoLargura', 'Contorno (px)', 0, 6, 0.5) + sim('fundo', 'Fundo claro') + num('tamanho', 'Tamanho da letra (px)', 6, 40, 1) + uma('familia', 'Fonte', this.FONTES) +
      sim('negrito', 'Negrito') + sim('italico', 'Itálico') + uma('alinhar', 'Alinhamento', { esquerda: 'À esquerda', centro: 'Ao centro', direita: 'À direita' }) + uma('ancora', 'Âncora do texto', this.ANCORAS) +
      uma('giro', 'Direção', { tela: 'Horizontal na tela', linha: 'Acompanha a linha' }) + num('angulo', 'Rotação (graus)', -180, 180, 1) + num('largura', 'Quebrar a linha em (px; 0 não quebra)', 0, 400, 5) + num('letras', 'Espaço entre letras (px)', -2, 20, 0.5) +
      num('linhas', 'Altura da linha (vezes a letra)', 0.8, 3, 0.1) + num('dx', 'Deslocar para a direita (px)', -200, 200, 1) + num('dy', 'Deslocar para baixo (px)', -200, 200, 1) + (semZoom ? '' : num('zmin', 'Rótulo do zoom', 0, 24, 1)) + num('zmax', 'Rótulo até o zoom', 0, 24, 1) +
      uma('colisao', 'Rótulos que se encostam', { evitar: 'Mostrar só o primeiro', sobrepor: 'Mostrar todos' });
  },
  /** as opções do formulário; número fora da faixa fica no limite, e apagado, no padrão */
  ler(el) {
    const o = {}, n = i => { let v = i.valueAsNumber; if (v !== v) return this.PADRAO[i.dataset.ro]; v = Math.min(+i.max, Math.max(+i.min, v)); return i.dataset.ro[0] === 'z' ? Math.round(v) : v; };
    el.querySelectorAll('[data-ro]').forEach(i => { o[i.dataset.ro] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? n(i) : i.value; });
    return o;
  },
};

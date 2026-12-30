/**
 * O símbolo de uma camada nas listas e na legenda (F042: Luiziana nº 71): a forma segue o tipo de geometria, com a cor, o padrão de linha e o
 * preenchimento do estilo que está valendo. Os pontos podem ter um símbolo SVG no lugar do círculo (F047: Luiziana nº 83 a 87; Treze de Maio nº 92 a 96),
 * um dos do SGA ou o desenho de um arquivo SVG do município: dele só se lê o caminho das formas, nunca a marcação. Usado no mapa do painel (camadasMapa.js, camadasMunicipio.js) e na consulta pública (consulta.html).
 */
const SimboloCamada = {
  TRACO: { solida: null, tracejada: '8 6', pontilhada: '2 6' },
  /** nome: [como aparece na lista, caminho num quadro de 24 × 24]; a mesma lista de server/estiloMapa.js */
  SIMBOLOS: {
    circulo: ['Círculo', ''],
    quadrado: ['Quadrado', 'M3 3H21V21H3Z'],
    triangulo: ['Triângulo', 'M12 2L22 21H2Z'],
    losango: ['Losango', 'M12 1L23 12L12 23L1 12Z'],
    hexagono: ['Hexágono', 'M7 3H17L23 12L17 21H7L1 12Z'],
    estrela: ['Estrela', 'M12 1L15.2 8.6L23 9.2L17 14.4L18.9 22L12 17.8L5.1 22L7 14.4L1 9.2L8.8 8.6Z'],
    cruz: ['Cruz', 'M9 2H15V9H22V15H15V22H9V15H2V9H9Z'],
    xis: ['X', 'M5 2L12 9L19 2L22 5L15 12L22 19L19 22L12 15L5 22L2 19L9 12L2 5Z'],
    seta: ['Seta', 'M12 1L21 12H15V23H9V12H3Z'],
    marcador: ['Marcador', 'M12 23C12 23 4 14.5 4 9A8 8 0 0 1 20 9C20 14.5 12 23 12 23ZM12 5.5A3.5 3.5 0 0 0 12 12.5A3.5 3.5 0 0 0 12 5.5Z'],
    bandeira: ['Bandeira', 'M4 1H6.5V3H21L17 8L21 13H6.5V23H4Z'],
    casa: ['Casa', 'M12 2L23 12H20V22H14V15H10V22H4V12H1Z'],
    predio: ['Prédio', 'M5 1H19V23H14V18H10V23H5ZM8 4V7H11V4ZM13 4V7H16V4ZM8 9V12H11V9ZM13 9V12H16V9Z'],
    escola: ['Escola', 'M12 3L24 9L12 15L0 9ZM5 13L12 16.5L19 13V18L12 21.5L5 18Z'],
    saude: ['Saúde', 'M12 1A11 11 0 0 0 12 23A11 11 0 0 0 12 1ZM10 5H14V10H19V14H14V19H10V14H5V10H10Z'],
    arvore: ['Árvore', 'M12 1A7.5 7.5 0 0 1 14 15.7V23H10V15.7A7.5 7.5 0 0 1 12 1Z'],
    gota: ['Gota', 'M12 1C12 1 4.5 11 4.5 15.5A7.5 7.5 0 0 0 19.5 15.5C19.5 11 12 1 12 1Z'],
    raio: ['Raio', 'M14 1L4 14H11L9 23L20 9H13Z'],
    alerta: ['Alerta', 'M12 1L24 22H0ZM10.8 8V15H13.2V8ZM10.8 17V19.4H13.2V17Z'],
  },
  /** o caminho, o centro e o lado do quadro de um símbolo (pelo nome, ou { quadro, d } de um arquivo); nulo: o ponto é um círculo */
  forma(s) {
    const q = s && s.quadro;
    if (q) return Array.isArray(q) && q.length === 4 && q.every(v => typeof v === 'number' && Math.abs(v) <= 1e5) && q[2] > 0 && q[3] > 0 && typeof s.d === 'string' && /^M[MLHVCSQTAZmlhvcsqtaz0-9 ,.eE+-]{0,3999}$/.test(s.d)
      ? { d: s.d, cx: q[0] + q[2] / 2, cy: q[1] + q[3] / 2, lado: Math.max(q[2], q[3]) } : null;
    return typeof s === 'string' && Object.prototype.hasOwnProperty.call(this.SIMBOLOS, s) && this.SIMBOLOS[s][1] ? { d: this.SIMBOLOS[s][1], cx: 12, cy: 12, lado: 24 } : null;
  },
  /** onde fica o símbolo, com o centro em x, y e o tamanho de um círculo de raio r */
  _lugar(f, x, y, r) { return 'translate(' + x + ' ' + y + ') scale(' + 2.4 * r / f.lado + ') translate(' + -f.cx + ' ' + -f.cy + ')'; },
  /** a escolha do símbolo num formulário: a lista e o botão que lê um arquivo SVG; attr: o que vai no <select> (o valor dele é lido por ler()) */
  campo(s, attr) {
    const E = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'), nome = this.forma(s) ? s : 'circulo';
    return '<span data-simbolo-caixa="1" style="display:inline-flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;max-width:100%"><select ' + attr + '>' + Object.keys(this.SIMBOLOS).map(k => '<option value="' + k + '"' + (k === nome ? ' selected' : '') + '>' + this.SIMBOLOS[k][0] + '</option>').join('') +
      (typeof nome === 'object' ? '<option selected value="' + E(JSON.stringify(nome)) + '">Do arquivo SVG</option>' : '') + '</select><button type="button" title="Usar o desenho de um arquivo SVG" onclick="this.nextElementSibling.click()">Arquivo SVG…</button><input type="file" hidden accept=".svg,image/svg+xml" data-simbolo-svg="1"><small data-simbolo-msg="1"></small></span>';
  },
  ler(v) { return v && v[0] === '{' ? JSON.parse(v) : v || null; },
  /** o desenho de um arquivo SVG de formas simples: { quadro, d }; o que não dá para ler assim é recusado, com o motivo */
  doArquivo(texto) {
    const doc = new DOMParser().parseFromString(texto, 'image/svg+xml'), svg = doc.documentElement, erro = m => { throw new Error(m); };
    if (doc.querySelector('parsererror') || svg.localName !== 'svg') erro('o arquivo não é um SVG válido');
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), n = (e, k, p = 0) => { const v = parseFloat(e.getAttribute(k)); return Number.isFinite(v) ? v : p; };
    const quadro = vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, n(svg, 'width'), n(svg, 'height')], ds = [];
    if (svg.querySelector('[transform]')) erro('o SVG tem formas com transformação (transform): exporte de novo com as formas convertidas em caminhos simples');
    svg.querySelectorAll('path,rect,circle,ellipse,polygon').forEach(e => {
      if (e.closest('defs,clipPath,mask,symbol,pattern') || e.closest('[fill="none"]') || /fill\s*:\s*none/.test(e.getAttribute('style') || '')) return;          // só o que é pintado
      const x = n(e, 'x'), y = n(e, 'y'), w = n(e, 'width'), h = n(e, 'height'), cx = n(e, 'cx'), cy = n(e, 'cy'), rx = n(e, 'rx', n(e, 'r')), ry = n(e, 'ry', n(e, 'r'));
      const d = e.localName === 'path' ? (e.getAttribute('d') || '').trim().replace(/\s+/g, ' ') : e.localName === 'rect' ? 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + -w + 'Z'
        : e.localName === 'polygon' ? 'M' + (e.getAttribute('points') || '').trim().replace(/\s+/g, ' ') + 'Z' : 'M' + (cx - rx) + ' ' + cy + 'a' + rx + ' ' + ry + ' 0 1 0 ' + 2 * rx + ' 0a' + rx + ' ' + ry + ' 0 1 0 ' + -2 * rx + ' 0Z';
      // o "m" que abre um caminho é absoluto, mas depois de outro caminho seria relativo; os pares que o seguem continuam relativos
      if (d) ds.push(d.replace(/^m\s*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)[\s,]*(?=([-+.\d])?)/i, (t, a, b, mais) => (t[0] === 'm' ? 'M' + a + ' ' + b + (mais ? 'l' : '') : t)));
    });
    if (!ds.length) erro('o SVG não tem formas preenchidas');
    const s = { quadro, d: ds.join(' ') };
    if (s.d.length > 4000) erro('o desenho é grande demais (' + s.d.length + ' caracteres; o limite é 4.000): simplifique o arquivo');
    if (!this.forma(s)) erro('o SVG não tem tamanho (viewBox) ou tem um desenho que o sistema não lê');
    return s;
  },
  /** um estilo completo (os campos de svg() e o raio) nas opções de desenho do Leaflet; usado no estilo próprio das feições (F043) */
  opcoes(s) { return { color: s.cor, weight: s.espessura, opacity: 1, dashArray: this.TRACO[s.traco], fillColor: s.preench, fillOpacity: s.opacPreench, radius: s.raio, simbolo: s.simbolo || null }; },
  /** o estilo gravado na camada que vale no zoom z (F048: Luiziana nº 90 a 94): o da faixa de zoom; sem ele, o geral; nulo quando a camada não tem nenhum */
  daFaixa(c, z) { const f = (c.estilos_zoom || []).find(x => z >= x.de && z <= x.ate); return f ? f.estilo : null; },
  valendo(c, z) { return this.daFaixa(c, z) || c.estilo_geral || null; },
  /** geom: ponto, linha, poligono ou mista (mais de um tipo na mesma camada); s: { cor, espessura, traco (solida, tracejada, pontilhada), preench, opacPreench }; p: o estilo dos pontos, quando é outro */
  svg(geom, s, p = s) {
    const w = Math.max(1, Math.min(4, +s.espessura || 1)), d = s.traco === 'tracejada' ? ' stroke-dasharray="4 3"' : s.traco === 'pontilhada' ? ' stroke-dasharray="1 3"' : '';
    const f = this.forma(p.simbolo), ponto = x => (f ? '<path transform="' + this._lugar(f, x, 6, 5) + '" vector-effect="non-scaling-stroke" fill-rule="evenodd" d="' + f.d + '"' : '<circle cx="' + x + '" cy="6" r="4"') + ' fill="' + p.preench + '" fill-opacity="' + Math.max(0.3, +p.opacPreench) + '" stroke="' + p.cor + '" stroke-width="' + w + '"/>';
    const area = l => '<rect x="1.5" y="1.5" width="' + l + '" height="9" fill="' + s.preench + '" fill-opacity="' + s.opacPreench + '" stroke="' + s.cor + '" stroke-width="' + Math.min(w, 2.5) + '"' + d + '/>';
    return '<svg width="18" height="12" aria-hidden="true">' + (geom === 'ponto' ? ponto(9) : geom === 'mista' ? area(8) + ponto(13)
      : geom === 'linha' ? '<line x1="1" y1="6" x2="17" y2="6" stroke="' + s.cor + '" stroke-width="' + w + '"' + d + '/>' : area(15)) + '</svg>';
  },
  /** em que zoom a camada aparece, do `de` ao `ate` (sem limite: até 0, e Infinity); vazio quando aparece sempre */
  faixa(de, ate) {
    return de > ate ? 'em nenhum zoom' : de > 0 && ate < Infinity ? 'zoom ' + de + ' a ' + ate : de > 0 ? 'a partir do zoom ' + de : ate < Infinity ? 'até o zoom ' + ate : '';
  },
};
/* os pontos do mapa (L.circleMarker) com a opção `simbolo` saem com o desenho dela no lugar do círculo; sem ela, nada muda */
if (window.L) (() => {
  const circulo = L.CircleMarker.prototype._updatePath;
  L.CircleMarker.include({ _updatePath() {
    const f = SimboloCamada.forma(this.options.simbolo), el = this._path;
    if (!el || !f || this._empty()) { if (el && el.hasAttribute('transform')) ['transform', 'vector-effect'].forEach(k => el.removeAttribute(k)); return circulo.call(this); }
    el.setAttribute('d', f.d); el.setAttribute('transform', SimboloCamada._lugar(f, this._point.x, this._point.y, this._radius)); el.setAttribute('vector-effect', 'non-scaling-stroke');
  } });
})();
/* o arquivo SVG escolhido em campo() vira a opção marcada da lista ao lado, como se a pessoa a tivesse escolhido */
document.addEventListener('change', async e => {
  const i = e.target; if (!i.dataset || !i.dataset.simboloSvg || !i.files.length) return;
  const cx = i.closest('[data-simbolo-caixa]'), sel = cx.querySelector('select'), msg = cx.querySelector('[data-simbolo-msg]');
  try {
    const s = SimboloCamada.doArquivo(await i.files[0].text()), o = sel.querySelector('option[value^="{"]') || sel.appendChild(new Option());
    o.text = 'Do arquivo SVG'; o.value = JSON.stringify(s); o.selected = true; msg.textContent = '';
    ['input', 'change'].forEach(t => sel.dispatchEvent(new Event(t, { bubbles: true })));
  } catch (er) { msg.textContent = 'Não foi possível usar o arquivo: ' + er.message; }
  i.value = '';          // escolher de novo o mesmo arquivo, já corrigido, também conta
});

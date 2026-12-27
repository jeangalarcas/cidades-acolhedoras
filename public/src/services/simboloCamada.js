/**
 * O símbolo de uma camada nas listas e na legenda (F042: Luiziana nº 71): a forma segue o tipo de geometria, com a cor, o padrão de linha e o
 * preenchimento do estilo que está valendo. Usado no mapa do painel (camadasMapa.js, camadasMunicipio.js) e na consulta pública (consulta.html).
 */
const SimboloCamada = {
  TRACO: { solida: null, tracejada: '8 6', pontilhada: '2 6' },
  /** um estilo completo (os campos de svg() e o raio) nas opções de desenho do Leaflet; usado no estilo próprio das feições (F043) */
  opcoes(s) { return { color: s.cor, weight: s.espessura, opacity: 1, dashArray: this.TRACO[s.traco], fillColor: s.preench, fillOpacity: s.opacPreench, radius: s.raio }; },
  /** o estilo gravado na camada que vale no zoom z (F048: Luiziana nº 90 a 94): o da faixa de zoom; sem ele, o geral; nulo quando a camada não tem nenhum */
  daFaixa(c, z) { const f = (c.estilos_zoom || []).find(x => z >= x.de && z <= x.ate); return f ? f.estilo : null; },
  valendo(c, z) { return this.daFaixa(c, z) || c.estilo_geral || null; },
  /** geom: ponto, linha, poligono ou mista (mais de um tipo na mesma camada); s: { cor, espessura, traco (solida, tracejada, pontilhada), preench, opacPreench }; p: o estilo dos pontos, quando é outro */
  svg(geom, s, p = s) {
    const w = Math.max(1, Math.min(4, +s.espessura || 1)), d = s.traco === 'tracejada' ? ' stroke-dasharray="4 3"' : s.traco === 'pontilhada' ? ' stroke-dasharray="1 3"' : '';
    const ponto = x => '<circle cx="' + x + '" cy="6" r="4" fill="' + p.preench + '" fill-opacity="' + Math.max(0.3, +p.opacPreench) + '" stroke="' + p.cor + '" stroke-width="' + w + '"/>';
    const area = l => '<rect x="1.5" y="1.5" width="' + l + '" height="9" fill="' + s.preench + '" fill-opacity="' + s.opacPreench + '" stroke="' + s.cor + '" stroke-width="' + Math.min(w, 2.5) + '"' + d + '/>';
    return '<svg width="18" height="12" aria-hidden="true">' + (geom === 'ponto' ? ponto(9) : geom === 'mista' ? area(8) + ponto(13)
      : geom === 'linha' ? '<line x1="1" y1="6" x2="17" y2="6" stroke="' + s.cor + '" stroke-width="' + w + '"' + d + '/>' : area(15)) + '</svg>';
  },
  /** em que zoom a camada aparece, do `de` ao `ate` (sem limite: até 0, e Infinity); vazio quando aparece sempre */
  faixa(de, ate) {
    return de > ate ? 'em nenhum zoom' : de > 0 && ate < Infinity ? 'zoom ' + de + ' a ' + ate : de > 0 ? 'a partir do zoom ' + de : ate < Infinity ? 'até o zoom ' + ate : '';
  },
};

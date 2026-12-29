/**
 * SGA — Escreve o PDF de um modelo de documento (F125 a F127) · regras do modelo em documentos.js
 *
 * gerar(layout, { valores, imagens, mapa, titulo }) → { pdf, avisos }. valores: campo → valor; imagens: Map id → bytes (PNG ou JPEG); mapa: { feicao, vizinhas, vias } em metros,
 * no plano UTM. As fontes Liberation (server/fontes, licença OFL 1.1) vão dentro do PDF, para ele sair igual em qualquer
 * computador. O desenho do mapa não usa imagem de satélite nem mapa de terceiros: só a geometria do banco. O que não coube ou faltou sai em avisos, com a página e o elemento.
 */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const fontkit = require('fontkit');
const D = require('./documentos');

const MM = 72 / 25.4, FAMILIA = { sans: 'LiberationSans', serifa: 'LiberationSerif', mono: 'LiberationMono' }, ESTILO = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
let fontes = null;
/** lidas no primeiro documento e guardadas: { arq: Map nome → bytes, tem(código): todas as fontes desenham o caractere } */
function lerFontes() {
  if (fontes) return fontes; const arq = new Map(); let cs = null;
  for (const f of Object.values(FAMILIA)) for (const e of ESTILO) { const b = fs.readFileSync(path.join(__dirname, 'fontes', f + '-' + e + '.ttf')); arq.set(f + '-' + e, b); const s = new Set(fontkit.create(b).characterSet); cs = cs ? new Set([...cs].filter(c => s.has(c))) : s; }
  return (fontes = { arq, tem: c => cs.has(c) });
}
const ALINHA = { esquerda: 'left', centro: 'center', direita: 'right', justificado: 'justify' }, FOLGA = 0.5;
const ESCALAS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 75000, 100000, 250000, 500000, 1000000];

/** a menor escala da lista em que uma feição de w × h metros ocupa até 80% do quadro de l × a mm; ponto: 1:500; null: não cabe nem na maior */
function escalaDe(w, h, l, a) { if (!(w > 0) && !(h > 0)) return 500; const n = Math.max(w * 1000 / (l * 0.8), h * 1000 / (a * 0.8)); return ESCALAS.find(e => e >= n - 1e-9) || null; }
const partes = g => (!g ? [] : g.type === 'GeometryCollection' ? g.geometries.flatMap(partes) : g.type.startsWith('Multi') ? g.coordinates.map(c => ({ type: g.type.slice(5), coordinates: c })) : [g]);
const pontos = g => partes(g).flatMap(p => (p.type === 'Point' ? [p.coordinates] : p.type === 'LineString' ? p.coordinates : p.coordinates.flat()));

function gerar(layout, dados) {
  return new Promise((ok, falhou) => {
    const F = lerFontes(), limpa = t => D.paraPdf(t, F.tem), [W, H] = D.medidas(layout.pagina), doc = new PDFDocument({ size: [W * MM, H * MM], margin: 0, autoFirstPage: false, bufferPages: false, lang: 'pt-BR', font: F.arq.get('LiberationSans-Regular'), info: { Title: limpa(dados.titulo || 'Documento'), Creator: 'SGA' } }), blocos = [], avisos = [];
    doc.on('data', b => blocos.push(b)); doc.on('error', falhou); doc.on('end', () => ok({ pdf: Buffer.concat(blocos), avisos }));
    for (const [n, b] of F.arq) doc.registerFont(n, b);
    const fonte = (e, negrito) => doc.font(FAMILIA[e.fonte] + '-' + ESTILO[(negrito ? 1 : 0) + (e.italico ? 2 : 0)]).fontSize(e.tamanho);
    const contorno = (x, y, l, a, r) => (r ? doc.roundedRect(x, y, l, a, r) : doc.rect(x, y, l, a));
    /** sombra (deslocada 1 mm, sem desfoque) e fundo; devolve a área de dentro */
    const caixa = e => {
      const [x, y, l, a] = [e.x, e.y, e.l, e.a].map(v => v * MM), r = e.raio * MM, p = e.padding * MM;
      if (e.sombra) { doc.save(); doc.fillOpacity(0.25 * e.opacidade); contorno(x + MM, y + MM, l, a, r).fill('#000000'); doc.restore(); }
      if (e.fundo) contorno(x, y, l, a, r).fill(e.fundo);
      return { x: x + p, y: y + p, l: l - 2 * p, a: a - 2 * p, r: Math.max(0, r - p) };
    };
    /** a borda sai por cima do conteúdo */
    const borda = e => { const b = (e.borda || 0) * MM; if (b) contorno(e.x * MM + b / 2, e.y * MM + b / 2, e.l * MM - b, e.a * MM - b, Math.max(0, e.raio * MM - b / 2)).lineWidth(b).stroke(e.borda_cor); };
    const altura = (t, l, op) => doc.heightOfString(t || ' ', Object.assign({ width: l }, op));
    /** escreve o texto na área; o que não cabe é cortado na última linha inteira. Devolve se coube */
    const escrever = (t, c, e, op, vertical) => {
      const lg = (op.lineGap || 0), h = altura(t, c.l, op) - lg, coube = h <= c.a + FOLGA, y = coube && vertical === 'meio' ? c.y + (c.a - h) / 2 : coube && vertical === 'base' ? c.y + c.a - h : c.y;
      doc.save(); doc.rect(c.x - 1, c.y - 1, c.l + 2, c.a + 2).clip(); doc.fillColor(e.cor).text(t, c.x, y, Object.assign({ width: c.l, height: coube ? h + lg + 1 : c.a, ellipsis: !coube }, op)); doc.restore(); return coube;
    };

    const ELEMENTO = {
      texto(e, compor) { const c = caixa(e); fonte(e, e.negrito); return escrever(compor(e.texto), c, e, { align: ALINHA[e.alinhamento], underline: e.sublinhado, lineGap: (e.entrelinha - 1) * doc.currentLineHeight() }, e.vertical) ? null : 'o texto não coube e foi cortado'; },
      retangulo(e) { caixa(e); },
      linha(e) { const y1 = (e.sobe ? e.y + e.a : e.y) * MM, y2 = (e.sobe ? e.y : e.y + e.a) * MM; doc.moveTo(e.x * MM, y1).lineTo((e.x + e.l) * MM, y2).lineWidth(e.espessura * MM); if (e.tracejada) doc.dash(2 * MM, { space: 1.5 * MM }); doc.stroke(e.cor); doc.undash(); },
      imagem(e) {
        const c = caixa(e), b = dados.imagens.get(e.imagem); if (!b) return 'a imagem não foi encontrada';
        doc.save(); contorno(c.x, c.y, c.l, c.a, c.r).clip(); const op = { align: 'center', valign: 'center' };
        try { doc.image(b, c.x, c.y, e.ajuste === 'esticar' ? { width: c.l, height: c.a } : Object.assign(op, { [e.ajuste === 'cobrir' ? 'cover' : 'fit']: [c.l, c.a] })); } catch (_) { return 'a imagem não pôde ser lida'; } finally { doc.restore(); } return null;
      },
      tabela(e, compor) {
        const c = caixa(e), soma = e.colunas.reduce((s, x) => s + x.largura, 0), larg = e.colunas.map(x => c.l * x.largura / soma), pc = e.celula * MM, g = e.grade * MM; let y = c.y, coube = true;
        for (const [i, lin] of e.linhas.entries()) {
          const cab = e.cabecalho && i === 0, op = j => ({ align: ALINHA[e.colunas[j].alinhamento] }), ts = lin.map(compor); fonte(e, cab);
          const h = Math.max(...ts.map((t, j) => altura(t, Math.max(1, larg[j] - 2 * pc), op(j)))) + 2 * pc; if (y + h > c.y + c.a + FOLGA) return 'a tabela não coube: ' + (e.linhas.length - i) + ' de ' + e.linhas.length + ' linhas ficaram de fora';
          let x = c.x; const fundo = cab ? e.cabecalho_fundo : e.zebra && (i - (e.cabecalho ? 1 : 0)) % 2 === 1 ? e.zebra : null; if (fundo) doc.rect(c.x, y, c.l, h).fill(fundo);
          ts.forEach((t, j) => { fonte(e, cab); coube = escrever(t, { x: x + pc, y: y + pc, l: Math.max(1, larg[j] - 2 * pc), a: h - 2 * pc }, { cor: cab ? e.cabecalho_cor : e.cor }, op(j)) && coube; if (g) doc.rect(x, y, larg[j], h).lineWidth(g).stroke(e.grade_cor); x += larg[j]; }); y += h;
        }
        return coube ? null : 'o texto de uma célula foi cortado';
      },
      mapa(e) {
        const c = caixa(e), m = dados.mapa, ps = m ? pontos(m.feicao) : []; if (!ps.length) return 'a feição não tem geometria para o mapa';
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of ps) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        const pe = e.barra ? 22 : 0, a = c.a - pe, esc = e.escala === 'auto' ? escalaDe(x1 - x0, y1 - y0, c.l / MM, a / MM) : e.escala; if (!esc || a < 20) return 'a feição não cabe no mapa';
        const k = 1000 / esc * MM, px = x => c.x + c.l / 2 + (x - (x0 + x1) / 2) * k, py = y => c.y + a / 2 - (y - (y0 + y1) / 2) * k;
        const traco = g => { for (const p of partes(g)) { if (p.type === 'Point') doc.circle(px(p.coordinates[0]), py(p.coordinates[1]), 3); else for (const anel of p.type === 'LineString' ? [p.coordinates] : p.coordinates) { anel.forEach(([x, y], i) => (i ? doc.lineTo(px(x), py(y)) : doc.moveTo(px(x), py(y)))); if (p.type === 'Polygon') doc.closePath(); } } };
        const area = g => partes(g).some(p => p.type !== 'LineString');
        doc.save(); doc.rect(c.x, c.y, c.l, a).clip(); doc.rect(c.x, c.y, c.l, a).fill('#ffffff');
        if (e.vizinhas) for (const g of m.vizinhas) { traco(g); doc.lineWidth(0.4); if (area(g)) doc.fillAndStroke('#f1f3f2', '#9aa5a0', 'even-odd'); else doc.stroke('#9aa5a0'); }
        if (e.vias) for (const v of m.vias) { traco(v.g); doc.lineWidth(0.8).stroke('#5c7fa3'); }
        doc.save(); traco(m.feicao); if (area(m.feicao)) { doc.fillOpacity(0.25).fill(e.cor, 'even-odd'); traco(m.feicao); } doc.restore(); traco(m.feicao); doc.lineWidth(1.4).stroke(e.cor);
        if (e.vias) { doc.font('LiberationSans-Regular').fontSize(6.5); const postos = new Set(); for (const v of m.vias) { const n = limpa(v.nome || ''); if (!n || postos.has(n)) continue; const meio = noQuadro(v.g, px, py, c, a); if (!meio) continue; postos.add(n); const w = doc.widthOfString(n), gx = Math.max(c.x + 1, Math.min(c.x + c.l - w - 1, meio[0] - w / 2)); doc.fillColor('#2f4f6f').text(n, gx, meio[1] - 8, { lineBreak: false }); } }
        if (e.norte) { const nx = c.x + c.l - 12, ny = c.y + 8; doc.moveTo(nx, ny).lineTo(nx + 5, ny + 14).lineTo(nx, ny + 11).lineTo(nx - 5, ny + 14).closePath().fill('#222222'); doc.font('LiberationSans-Bold').fontSize(8).fillColor('#222222').text('N', nx - 3, ny + 16, { lineBreak: false }); }
        doc.restore();
        if (e.barra) {
          const alvo = c.l * 0.3 / k, base = 10 ** Math.floor(Math.log10(alvo)), m1 = [5, 2, 1].map(f => f * base).find(v => v <= alvo) || base, w = m1 * k, by = c.y + a + 5; doc.rect(c.x + 2, by, w / 2, 3).fill('#222222'); doc.rect(c.x + 2, by, w, 3).lineWidth(0.5).stroke('#222222');
          doc.font('LiberationSans-Regular').fontSize(6.5).fillColor('#222222').text('0', c.x + 2, by + 5, { lineBreak: false }).text(m1.toLocaleString('pt-BR') + ' m', c.x + 2 + w - 6, by + 5, { lineBreak: false }); const t = 'Escala 1:' + esc.toLocaleString('pt-BR') + ' · SIRGAS 2000 / UTM'; doc.text(t, c.x + c.l - doc.widthOfString(t) - 2, by + 5, { lineBreak: false });
        }
        return e.escala !== 'auto' && ((x1 - x0) * k > c.l || (y1 - y0) * k > a) ? 'na escala escolhida, a feição passa do quadro do mapa' : null;
      },
    };
    try {
      layout.paginas.forEach((pg, i) => {
        doc.addPage(); if (layout.pagina.fundo !== '#ffffff') doc.rect(0, 0, W * MM, H * MM).fill(layout.pagina.fundo);
        const valores = Object.assign({}, dados.valores, { '#pagina': String(i + 1), '#paginas': String(layout.paginas.length) }), compor = t => limpa(D.compor(t, valores, layout.vazio));
        pg.elementos.forEach((e, j) => { doc.save(); if (e.opacidade < 1) doc.opacity(e.opacidade); const av = ELEMENTO[e.tipo](e, compor); borda(e); doc.restore(); if (av) avisos.push('página ' + (i + 1) + ', elemento ' + (j + 1) + ': ' + av); });
      });
      doc.end();
    } catch (e) { falhou(e); }
  });
}
/** o ponto da via mais perto do meio da parte dela que aparece no quadro, para o nome */
function noQuadro(g, px, py, c, a) {
  const vis = []; for (const p of partes(g)) { const l = p.type === 'LineString' ? p.coordinates : []; for (let i = 1; i < l.length; i++) for (let t = 0; t <= 1; t += 0.1) { const x = px(l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t), y = py(l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t); if (x > c.x && x < c.x + c.l && y > c.y + 8 && y < c.y + a) vis.push([x, y]); } }
  return vis.length ? vis[Math.floor(vis.length / 2)] : null;
}

module.exports = { gerar, escalaDe, ESCALAS };

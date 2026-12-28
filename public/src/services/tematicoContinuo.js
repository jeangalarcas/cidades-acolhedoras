/* SGA — mapa temático: gradiente contínuo, superfície interpolada e cartogramas (F092 e F093: Luiziana nº 232 a 242; Treze de Maio nº 209 a 215), e o
 * agrupamento por distância em metros (F094: Luiziana nº 245 e 246; Treze de Maio nº 218 e 219).
 *
 * Completa o TematicoMapa (services/tematicoMapa.js), que cuida do painel, da legenda e dos temas salvos.
 *   gradiente   cada feição recebe a cor do seu valor na rampa, sem classes;
 *   superficie  o valor entre as feições é interpolado pela média ponderada pelo inverso da distância (IDW), dentro do raio de influência;
 *   cartograma  um círculo por feição, com tamanho pelo valor, ou uma pizza quando há mais de um atributo.
 * "Equilibrar extremos" corta a mesma porcentagem de valores em cada ponta: os discrepantes ficam com a cor da ponta e não achatam o resto da escala.
 * Superfície e cartograma são desenhados numa imagem sobre o mapa, refeita a cada movimento. Linhas e polígonos entram pelo ponto central.
 */
Object.assign(TematicoMapa, {
  ESCALAS: { linear: 'Linear', log: 'Logarítmica', raiz: 'Raiz quadrada (área proporcional ao valor)', potencia: 'Potência' },
  MAX_ATRIBUTOS: 6,

  _n(v, casas) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: casas }); },
  /* ── contas ─────────────────────────────────────────────────────────── */
  /** { min, max, cortados } da escala de cores: sem os extremos, na porcentagem pedida em cada ponta */
  _limites(vals, extremos) {
    const s = vals.slice().sort((a, b) => a - b), n = s.length, q = p => { const i = (n - 1) * p, a = Math.floor(i); return s[a] + (s[Math.min(n - 1, a + 1)] - s[a]) * (i - a); };
    const e = Math.min(25, Math.max(0, extremos || 0)) / 100, min = q(e), max = q(1 - e);
    return { min, max, cortados: s.filter(v => v < min || v > max).length };
  },
  /** posição de 0 a 1 do valor entre min e max; fora deles, a ponta */
  _pos(v, min, max) { return max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0.5; },
  /** 256 cores da rampa em [r, g, b] */
  _tabelaCores(nome) { return this._rampa(nome, 256).map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))); },
  /**
   * IDW: pts [{ x, y, v }] em pixels; devolve um Float64Array de cols × rows (NaN onde nenhum ponto está no raio), um valor no centro de cada quadro de `passo` px.
   * peso = 1 / distância^potência; em cima de um ponto, vale o valor dele.
   */
  _idw(pts, cols, rows, passo, raio, potencia) {
    const out = new Float64Array(cols * rows).fill(NaN), som = new Float64Array(cols * rows), pes = new Float64Array(cols * rows), meio = passo / 2, r2 = raio * raio;
    for (const p of pts) {
      const c0 = Math.max(0, Math.ceil((p.x - raio - meio) / passo)), c1 = Math.min(cols - 1, Math.floor((p.x + raio - meio) / passo)), l0 = Math.max(0, Math.ceil((p.y - raio - meio) / passo)), l1 = Math.min(rows - 1, Math.floor((p.y + raio - meio) / passo));
      for (let l = l0; l <= l1; l++) for (let c = c0; c <= c1; c++) {
        const dx = c * passo + meio - p.x, dy = l * passo + meio - p.y, d2 = dx * dx + dy * dy; if (d2 > r2) continue;
        const w = Math.pow(Math.max(d2, 1e-6), -potencia / 2), i = l * cols + c; som[i] += w * p.v; pes[i] += w;
      }
    }
    for (let i = 0; i < out.length; i++) if (pes[i] > 0) out[i] = som[i] / pes[i];
    return out;
  },
  /** diâmetro (px) de um valor: 0 para zero ou negativo; na escala log, log10(1 + 9·v/máx), que vai de 0 a 1 em qualquer unidade */
  _diametro(tema, v) {
    if (!(v > 0) || !(tema.max > 0)) return 0; if (tema.fixo) return tema.tamanho;
    const p = Math.min(1, v / tema.max), f = tema.escala === 'log' ? Math.log10(1 + 9 * p) : tema.escala === 'raiz' ? Math.sqrt(p) : tema.escala === 'potencia' ? Math.pow(p, tema.expoente) : p;
    return Math.max(2, tema.tamanho * f);
  },
  /** grupos com os centros a pelo menos `dist` metros um do outro: cada ponto entra no centro mais próximo dentro da distância; senão, vira um centro */
  _gruposPorDistancia(pts, dist) {
    const R = 6371008.8, rad = Math.PI / 180, cos = Math.cos((pts.length ? pts[0].lat : 0) * rad), grade = new Map(), gs = [];
    pts.forEach(ll => {
      const x = ll.lng * rad * R * cos, y = ll.lat * rad * R, i = Math.floor(x / dist), j = Math.floor(y / dist); let perto = null, md = dist;
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) (grade.get(a + ':' + b) || []).forEach(g => { const d = Math.hypot(g.x - x, g.y - y); if (d < md) { md = d; perto = g; } });
      if (perto) { perto.n++; return; }
      const g = { x, y, ll, n: 1 }; gs.push(g); const k = i + ':' + j; if (!grade.has(k)) grade.set(k, []); grade.get(k).push(g);
    });
    return gs;
  },

  /* ── montar o tema com as feições carregadas ────────────────────────── */
  /** [{ ll, v }] do atributo; v numérico */
  _valores(c, campo) {
    const out = []; c.camada.eachLayer(l => { const x = this._valor(l, campo), v = x == null ? null : this._numero(x), ll = this._centro(l); if (v != null && ll) out.push({ ll, v }); }); return out;
  },
  _centro(l) { if (l.getLatLng) return l.getLatLng(); if (l.getBounds) { const b = l.getBounds(); if (b.isValid()) return b.getCenter(); } return null; },
  /** op: as opções do painel; devolve o tema, com os limites da escala calculados agora, ou lança Error com o motivo */
  montarContinuo(c, op) {
    const base = { id: c.id, camadaNome: c.nome, modo: op.modo }, sem = () => new Error('Nenhuma feição carregada tem valor numérico nesse atributo.');
    if (op.modo === 'cartograma') {
      const at = op.atributos; if (!at.length) throw new Error('Escolha pelo menos um atributo.'); if (at.length > this.MAX_ATRIBUTOS) throw new Error('Até ' + this.MAX_ATRIBUTOS + ' atributos por cartograma.');
      const t = Object.assign(base, { atributos: at, escala: op.escala, expoente: op.expoente, tamanho: op.tamanho, fixo: op.fixo, opacidade: op.opacidade, campoNome: 'cartograma: ' + at.map(a => a.nome).join(', ') });
      const tot = this._partes(c, t).map(p => p.total).filter(v => v > 0); if (!tot.length) throw new Error('Nenhuma feição carregada tem valor maior que zero nesse atributo.');
      t.max = tot.reduce((a, b) => Math.max(a, b)); return t;
    }
    const vals = this._valores(c, op.campo).map(x => x.v); if (!vals.length) throw sem();
    const t = Object.assign(base, { campo: op.campo, campoNome: op.campoNome, rampa: op.rampa, extremos: op.extremos }, this._limites(vals, op.extremos)); delete t.cortados;
    if (op.modo === 'superficie') Object.assign(t, { raio: op.raio, intensidade: op.intensidade, opacidade: op.opacidade });
    return t;
  },
  /** cartograma: [{ ll, partes: [v...], total }] por feição; valor negativo ou não numérico conta como zero */
  _partes(c, t) {
    const out = []; c.camada.eachLayer(l => { const ll = this._centro(l); if (!ll) return; const partes = t.atributos.map(a => { const x = this._valor(l, a.campo), v = x == null ? null : this._numero(x); return v > 0 ? v : 0; }); out.push({ ll, partes, total: partes.reduce((a, b) => a + b, 0) }); }); return out;
  },

  /* ── desenhar ───────────────────────────────────────────────────────── */
  _pintarGradiente(tema) {
    const c = this._por(tema.id); if (!c || !c.camada) return false; const g = this._tipoGeom(c), cores = this._rampa(tema.rampa, 256); tema.qtd = 0; tema.semClasse = 0;
    c.camada.eachLayer(l => {
      const x = this._valor(l, tema.campo), v = x == null ? null : this._numero(x), cor = v == null ? this.SEM_VALOR : cores[Math.round(this._pos(v, tema.min, tema.max) * 255)]; if (v == null) tema.semClasse++; else tema.qtd++;
      if (!l.setStyle) return;
      if (g === 'linha') l.setStyle({ color: cor, weight: 3.5, opacity: 1, dashArray: null }); else l.setStyle({ color: '#4a4a4a', weight: 0.7, opacity: 1, dashArray: null, fillColor: cor, fillOpacity: g === 'ponto' ? 0.95 : 0.78 });
    });
    return true;
  },
  /** superfície ou cartograma: uma imagem do tamanho da tela, refeita a cada movimento do mapa */
  _imagem(tema) {
    const m = this._map(); this._tirarDens(tema.id); let img = null;
    const des = () => {
      if (img) { m.removeLayer(img); img = null; }
      const c = this._por(tema.id); if (!c || !c.camada) return;
      const s = m.getSize(), cv = document.createElement('canvas'), esc = Math.min(2, window.devicePixelRatio || 1); if (!s.x || !s.y) return;
      const px = ll => m.latLngToContainerPoint(ll);
      if (tema.modo === 'superficie') {
        const bs = m.getBounds(), meioLat = bs.getCenter(), a = px(meioLat), porPx = m.distance(m.containerPointToLatLng([a.x - 50, a.y]), m.containerPointToLatLng([a.x + 50, a.y])) / 100, raio = tema.raio / porPx;
        const pts = this._valores(c, tema.campo).map(p => { const q = px(p.ll); return { x: q.x, y: q.y, v: Math.min(tema.max, Math.max(tema.min, p.v)) }; }).filter(p => p.x > -raio && p.y > -raio && p.x < s.x + raio && p.y < s.y + raio);
        tema.qtd = pts.length;
        // quadros de 3 px; maiores quando a conta (pontos × área do raio) passaria de 30 milhões, para o mapa não travar
        const area = Math.min(s.x * s.y, Math.PI * raio * raio), passo = Math.max(3, Math.ceil(Math.sqrt(pts.length * area / 3e7))), cols = Math.ceil(s.x / passo), rows = Math.ceil(s.y / passo), v = this._idw(pts, cols, rows, passo, raio, tema.intensidade), cor = this._tabelaCores(tema.rampa);
        const p = document.createElement('canvas'); p.width = cols; p.height = rows; const x = p.getContext('2d'), d = x.createImageData(cols, rows);
        for (let i = 0; i < v.length; i++) if (!Number.isNaN(v[i])) { const k = cor[Math.round(this._pos(v[i], tema.min, tema.max) * 255)]; d.data[i * 4] = k[0]; d.data[i * 4 + 1] = k[1]; d.data[i * 4 + 2] = k[2]; d.data[i * 4 + 3] = 255; }
        x.putImageData(d, 0, 0); cv.width = s.x; cv.height = s.y; cv.getContext('2d').drawImage(p, 0, 0, cols * passo, rows * passo);
      } else {
        cv.width = s.x * esc; cv.height = s.y * esc; const x = cv.getContext('2d'); x.scale(esc, esc); let sem = 0;
        const fs = this._partes(c, tema).map(f => Object.assign(f, { d: this._diametro(tema, f.total) })); tema.qtd = fs.length; fs.forEach(f => { if (!f.d) sem++; }); tema.semClasse = sem;
        fs.filter(f => f.d).sort((a, b) => b.d - a.d).forEach(f => {          // os maiores embaixo, para não esconder os menores
          const p = px(f.ll), r = f.d / 2; if (p.x < -r || p.y < -r || p.x > s.x + r || p.y > s.y + r) return; let ang = -Math.PI / 2;
          f.partes.forEach((v, i) => { if (!v) return; const fim = ang + v / f.total * 2 * Math.PI; x.beginPath(); if (v < f.total) x.moveTo(p.x, p.y); x.arc(p.x, p.y, r, ang, fim); x.closePath(); x.fillStyle = tema.atributos[i].cor; x.fill(); ang = fim; });
          x.beginPath(); x.arc(p.x, p.y, r, 0, 2 * Math.PI); x.strokeStyle = '#fff'; x.lineWidth = r > 4 ? 1.5 : 0.75; x.stroke();
        });
      }
      const canto = m.containerPointToLatLng([0, s.y]), outro = m.containerPointToLatLng([s.x, 0]);
      img = L.imageOverlay(cv.toDataURL('image/png'), [canto, outro], { opacity: tema.opacidade, interactive: false }).addTo(m); this._dens[tema.id] = { camada: img, canvas: cv, parar, des }; this._legenda();
    };
    const parar = () => m.off('moveend resize', des);
    this._dens[tema.id] = { parar, des }; m.on('moveend resize', des); des();
  },

  /* ── legenda ────────────────────────────────────────────────────────── */
  _legendaContinuo(t) {
    const E = x => this._C().esc(x), dif = t.max - t.min, N = v => this._n(v, t.modo === 'cartograma' ? (t.max >= 100 ? 0 : 2) : dif >= 100 ? 0 : dif >= 1 ? 2 : 4), cz = s => '<span style="color:#555">' + s + '</span>';
    const cab = '<b>' + E(t.camadaNome) + '</b><br>', fim = '<div style="color:#777;margin-top:2px">' + (t.qtd || 0) + ' feições carregadas na tela' + (t.semClasse ? '; ' + t.semClasse + ' sem valor' + (t.modo === 'cartograma' ? ' maior que zero' : '') : '') + '</div>';
    if (t.modo === 'cartograma') {
      const um = t.atributos.length === 1, refs = t.fixo ? [] : [t.max, t.max / 2, t.max / 10];
      return cab + cz('cartograma · ' + (t.fixo ? 'tamanho fixo' : 'escala ' + E((this.ESCALAS[t.escala] || '').split(' (')[0].toLowerCase()) + (t.escala === 'potencia' ? ' (expoente ' + this._n(t.expoente, 2) + ')' : ''))) +
        t.atributos.map(a => '<div style="display:flex;gap:6px;align-items:center;margin-top:2px"><span style="width:12px;height:12px;border-radius:50%;background:' + E(a.cor) + ';flex:none"></span><span>' + E(a.nome) + '</span></div>').join('') +
        (refs.length ? '<div style="display:flex;gap:10px;align-items:flex-end;margin-top:4px">' + refs.map(v => { const d = this._diametro(t, v) * Math.min(1, 60 / t.tamanho); return '<div style="text-align:center"><div style="width:' + d.toFixed(1) + 'px;height:' + d.toFixed(1) + 'px;border-radius:50%;border:1.5px solid #555;box-sizing:border-box;margin:0 auto 2px"></div>' + E(N(v)) + '</div>'; }).join('') + '</div>' + (t.tamanho > 60 ? cz('legenda em tamanho reduzido') : '') : '') +
        (um ? '' : '<div>' + cz('tamanho pela soma dos atributos') + '</div>') + fim;
    }
    const ex = t.extremos ? ' · extremos equilibrados em ' + t.extremos + '%' : '';
    return cab + cz(E(t.campoNome) + ' · ' + (t.modo === 'gradiente' ? 'gradiente contínuo' : 'superfície interpolada · raio ' + this._n(t.raio, 0) + ' m · intensidade ' + this._n(t.intensidade, 1) + ' · opacidade ' + Math.round(t.opacidade * 100) + '%') + ex) +
      '<div class="tm-rampa" style="height:10px;margin:4px 0 2px;border:1px solid #777;background:linear-gradient(90deg,' + this._rampa(t.rampa, 9).join(',') + ')"></div><div style="display:flex;justify-content:space-between"><span>' + (t.extremos ? '≤ ' : '') + E(N(t.min)) + '</span><span>' + (t.extremos ? '≥ ' : '') + E(N(t.max)) + '</span></div>' + fim;
  },

  /* ── painel ─────────────────────────────────────────────────────────── */
  _camposContinuo(c, t, S, op) {
    const E = x => this._C().esc(x), at = t.modo === 'cartograma' && t.atributos ? t.atributos : [], cp = this.campos(c), n = (id, r, min, max, passo, v) => '<label class="tm-c-' + id + '">' + r + ' <input id="tm-c-' + id + '" type="number" min="' + min + '" max="' + max + '" step="' + passo + '" value="' + v + '" style="width:76px"></label>';
    const meu = t.modo === 'superficie' || t.modo === 'cartograma' || t.modo === 'gradiente' ? t : {};
    return '<div id="tm-g-cont" style="display:none;flex-direction:column;gap:5px"><label class="tm-c-campo">Atributo numérico <select id="tm-c-campo" ' + S + '>' + cp.map(x => op(x.k, x.t, meu.campo)).join('') + '</select></label>' +
      '<label class="tm-c-rampa">Cores <select id="tm-c-rampa" ' + S + '>' + Object.keys(this.RAMPAS).map(k => op(k, k, meu.rampa)).join('') + '</select></label>' + n('extremos', 'Equilibrar extremos (% em cada ponta; 0 = não)', 0, 25, 1, meu.extremos || 0) + n('raio', 'Raio de influência (m)', 10, 100000, 10, t.modo === 'superficie' ? t.raio : 300) +
      n('intensidade', 'Intensidade: peso da distância (1 a 6; maior = mais perto do valor de cada ponto)', 1, 6, 0.5, t.modo === 'superficie' ? t.intensidade : 2) +
      '<div class="tm-c-atributos">Atributos (mais de um vira gráfico de pizza)<div id="tm-c-atributos" style="max-height:150px;overflow:auto;border:1px solid #ccc;border-radius:3px;padding:3px;margin-top:2px">' + cp.map((x, i) => { const a = at.find(y => y.campo === x.k); return '<div style="display:flex;gap:6px;align-items:center"><label style="flex:1;display:flex;gap:4px;align-items:center;flex-direction:row"><input type="checkbox" data-at="' + E(x.k) + '" data-nome="' + E(x.t) + '"' + (a ? ' checked' : '') + '> ' + E(x.t) + '</label><input type="color" aria-label="Cor de ' + E(x.t) + '" value="' + (a ? E(a.cor) : this.QUALI[i % this.QUALI.length]) + '" style="width:34px;height:20px;padding:0"></div>'; }).join('') + '</div></div>' +
      '<label class="tm-c-escala">Escala do tamanho <select id="tm-c-escala" ' + S + '>' + Object.keys(this.ESCALAS).map(k => op(k, this.ESCALAS[k], t.escala || 'raiz')).join('') + '</select></label>' + n('expoente', 'Expoente da potência', 0.1, 4, 0.1, t.expoente || 0.7) + n('tamanho', 'Tamanho máximo do círculo (px)', 6, 150, 2, t.modo === 'cartograma' ? t.tamanho : 40) +
      '<label class="tm-c-fixo" style="flex-direction:row;display:flex;gap:4px;align-items:center"><input type="checkbox" id="tm-c-fixo"' + (t.fixo ? ' checked' : '') + '> Tamanho fixo (só a distribuição)</label>' + n('opacidade', 'Opacidade (%)', 10, 100, 5, Math.round((t.modo === 'superficie' || t.modo === 'cartograma' ? t.opacidade : 0.75) * 100)) + '</div>';
  },
  /** mostra só as opções do tipo escolhido */
  _ajustarContinuo(p, tipo) {
    const q = s => p.querySelector(s), usa = { gradiente: ['campo', 'rampa', 'extremos'], superficie: ['campo', 'rampa', 'extremos', 'raio', 'intensidade', 'opacidade'], cartograma: ['atributos', 'escala', 'tamanho', 'fixo', 'opacidade'] }[tipo] || [], fixo = q('#tm-c-fixo').checked;
    q('#tm-g-cont').style.display = usa.length ? 'flex' : 'none';
    ['campo', 'rampa', 'extremos', 'raio', 'intensidade', 'atributos', 'escala', 'expoente', 'tamanho', 'fixo', 'opacidade'].forEach(k => { const v = k === 'expoente' ? tipo === 'cartograma' && !fixo && q('#tm-c-escala').value === 'potencia' : usa.includes(k) && !(k === 'escala' && fixo); q('.tm-c-' + k).style.display = v ? (k === 'fixo' ? 'flex' : '') : 'none'; });
  },
  _lerContinuo(p, tipo) {
    const q = s => p.querySelector('#tm-c-' + s), num = (s, r) => { const e = q(s), v = Number(e.value); if (e.value.trim() === '' || !(v >= +e.min && v <= +e.max)) throw new Error(r + ': use de ' + this._n(+e.min, 1) + ' a ' + this._n(+e.max, 1) + '.'); return v; }, o = { modo: tipo };
    if (tipo === 'cartograma') {
      o.atributos = [...p.querySelectorAll('[data-at]')].filter(c => c.checked).map(c => ({ campo: c.dataset.at, nome: c.dataset.nome, cor: c.closest('div').querySelector('[type=color]').value }));
      o.fixo = q('fixo').checked; o.escala = q('escala').value; o.expoente = o.escala === 'potencia' && !o.fixo ? num('expoente', 'Expoente') : 1; o.tamanho = num('tamanho', 'Tamanho máximo'); o.opacidade = num('opacidade', 'Opacidade') / 100; return o;
    }
    o.campo = q('campo').value; o.campoNome = q('campo').selectedOptions.length ? q('campo').selectedOptions[0].textContent : ''; o.rampa = q('rampa').value; o.extremos = num('extremos', 'Extremos');
    if (tipo === 'superficie') { o.raio = num('raio', 'Raio de influência'); o.intensidade = num('intensidade', 'Intensidade'); o.opacidade = num('opacidade', 'Opacidade') / 100; }
    return o;
  },
});

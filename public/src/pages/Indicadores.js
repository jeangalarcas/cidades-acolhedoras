/**
 * SGA — Painel de indicadores do município (public/src/pages/Indicadores.js) — F085 a F089: Luiziana nº 201 a 220; Treze de Maio nº 179 a 197
 * ─────────────────────────────────────────────────────────────────────────────
 * Páginas com seções, cards e gráficos montados por quem configura o cadastro: a camada, o que medir (contagem, atributo, área ou comprimento), a operação,
 * os filtros e, no gráfico, o agrupamento. Clicar no resultado mostra no mapa as feições que entraram na conta.
 * Servidor: /api/indicadores (server/routes/indicadores.js). Nomes e valores das camadas são mostrados sempre como texto.
 */
const IndicadoresPage = {
  _lista: null, _pag: null, _ed: null, _cams: null, _vez: 0, _camMapa: null,
  OPS: { COUNT: 'Contagem', SUM: 'Soma', AVG: 'Média', MIN: 'Menor valor', MAX: 'Maior valor' },
  DE: { contagem: 'Quantidade de feições', atributo: 'Um atributo', area: 'Área das feições (m²)', comprimento: 'Comprimento das feições (m)' },
  FORMAS: { barras: 'Barras', barras_h: 'Barras horizontais', rosca: 'Rosca', polar: 'Área polar' },
  OPER: { igual: 'igual a', diferente: 'diferente de', maior: 'maior que', maior_igual: 'maior ou igual a', menor: 'menor que', menor_igual: 'menor ou igual a', semelhante: 'semelhante a (contém)', vazio: 'está vazio', preenchido: 'está preenchido' },

  render() {
    return `
    <div class="page" id="p-indicadores">
      <style>
        #p-indicadores{--ind-1:#257de0;--ind-2:#f47230;--ind-3:#00b894;--ind-4:#f2a600;--ind-5:#ee7fac;--ind-6:#008a17;--ind-7:#6a4ce2;--ind-8:#8a8f8c}
        :root:not([data-tema="claro"]) #p-indicadores{--ind-1:#338ced;--ind-2:#e76624;--ind-3:#00a888;--ind-4:#d28e05;--ind-5:#e24d8b;--ind-6:#0aac23;--ind-7:#9887ef;--ind-8:#7d857f}
        .ind-abas{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.ind-abas button[aria-current=page]{background:var(--green-mid);color:#fff}
        .ind-sec{margin:0 0 18px}.ind-sec h3{font-size:14px;margin:0 0 8px;color:var(--text)}
        .ind-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;min-height:30px}
        .ind-it{background:var(--white);border:1px solid var(--border);border-radius:8px;padding:12px;min-width:0;color:var(--text)}.ind-it.graf{grid-column:span 2}
        .ind-it h4{margin:0 0 6px;font-size:12px;font-weight:600;color:var(--text-2);overflow-wrap:anywhere}.ind-valor{font-size:28px;font-weight:700;line-height:1.15}.ind-nota{font-size:11px;color:var(--text-3)}
        .ind-it svg text{fill:var(--text-2);font-size:11px}.ind-it [data-g]{cursor:pointer}.ind-it [data-g]:hover,.ind-it [data-g]:focus{opacity:.75}
        .ind-rol{overflow-x:auto}.ind-tab{width:100%;border-collapse:collapse;font-size:12px}.ind-tab td,.ind-tab th{padding:3px 6px;border-top:1px solid var(--border);text-align:left;overflow-wrap:anywhere}.ind-tab .n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
        .ind-acoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.ind-acoes button,.ind-b{font-size:11px;padding:4px 8px}.ind-it.arrasta{opacity:.4}.ind-it.alvo{outline:2px solid var(--green-light)}
        .ind-cor{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
        .ind-jan{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:3000;display:flex;align-items:center;justify-content:center;padding:10px}.ind-jan>div{background:var(--white);color:var(--text);border-radius:8px;width:min(760px,100%);max-height:94vh;overflow:auto;padding:14px}
        .ind-jan label{display:block;font-size:12px;margin:8px 0;color:var(--text-2)}.ind-jan input,.ind-jan select{font-size:13px;padding:5px;border:1px solid var(--border);border-radius:5px;max-width:100%}.ind-lin{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:5px 0}.ind-gr{border-left:3px solid var(--green-light);padding-left:8px;margin:6px 0}
        @media(max-width:700px){.ind-it.graf{grid-column:span 1}.ind-grade{grid-template-columns:1fr}}
      </style>
      <div class="page-header">
        <div><div class="page-title">Indicadores do município</div><div class="page-sub" id="ind-sub">Cards e gráficos das camadas do município</div></div>
        <div class="page-actions" id="ind-topo"></div>
      </div>
      <div class="page-body">
      <div id="ind-msg" class="ind-nota" role="status" style="min-height:16px;margin-bottom:6px"></div>
      <div id="ind-abas" class="ind-abas"></div>
      <div id="ind-corpo"></div>
      </div>
    </div>`;
  },

  esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _$(id) { return document.getElementById(id); },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c)) ? String(c) : null; },
  async _req(metodo, caminho, corpo) {
    const C = window.CadastroMapa; let r;
    try { r = await fetch(C._API + '/api/indicadores/' + this._ibge() + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw new Error('sem conexão com o servidor'); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error((j && j.erro) || 'erro ' + r.status);
    return j;
  },
  _msg(t, erro) { const m = this._$('ind-msg'); if (m) { m.textContent = t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; m.style.color = erro ? 'var(--red)' : ''; } },
  num(v, casas) { return v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: casas == null ? 2 : casas }); },
  _unid(ind) { return ind.metrica.op === 'COUNT' ? '' : ind.metrica.de === 'area' ? ' m²' : ind.metrica.de === 'comprimento' ? ' m' : ''; },
  _mostra(ind, valor, total) { return ind.valores === 'percentual' ? (valor == null || !total ? '—' : this.num(valor / total * 100, 1) + '%') : this.num(valor) + (valor == null ? '' : this._unid(ind)); },

  /* ── abrir ──────────────────────────────────────────────────────────── */
  async carregar(id, aviso) {
    const vez = ++this._vez; if (this._ed) return;          // página em edição: sair e voltar ao menu não perde o que foi montado
    const corpo = this._$('ind-corpo'); this._$('ind-abas').innerHTML = this._$('ind-topo').innerHTML = ''; this._msg('');
    const nota = t => { corpo.innerHTML = '<div class="ind-nota" id="ind-nota">' + this.esc(t) + '</div>'; };
    if (!this._ibge()) return nota('Escolha um município para ver os indicadores.');
    if (!window.CadastroMapa || !CadastroMapa._logado()) return nota('Entre com seu usuário para ver os indicadores.');
    nota('Carregando…');
    try {
      const l = await this._req('GET', ''); if (vez !== this._vez) return;
      this._lista = l; const alvo = l.paginas.find(p => p.id === (id || (this._pag && this._pag.id))) || l.paginas[0];
      this._abas(alvo && alvo.id); this._msg(aviso);
      if (!alvo) { this._pag = null; this._topo(); return nota(l.configura ? 'Nenhuma página criada. Use “Nova página” para montar a primeira.' : 'Nenhuma página de indicadores foi criada neste município.'); }
      const p = await this._req('GET', '/pagina/' + alvo.id); if (vez !== this._vez) return;
      this._pag = p; this._topo(); this._desenhar();
    } catch (e) { if (vez === this._vez) nota('Não foi possível abrir: ' + e.message + '.'); }
  },
  _abas(id) {
    const d = this._$('ind-abas'); d.innerHTML = this._lista.paginas.map(p => '<button class="btn btn-outline" data-p="' + p.id + '"' + (p.id === id ? ' aria-current="page"' : '') + '>' + (p.principal ? '★ ' : '') + this.esc(p.nome) + '</button>').join('');
    d.onclick = e => { const b = e.target.closest('[data-p]'); if (b && !this._ed) this.carregar(+b.dataset.p); };
  },
  _topo() {
    const t = this._$('ind-topo'), bt = (id, txt, fn, pri) => { const b = document.createElement('button'); b.className = 'btn ' + (pri ? 'btn-primary' : 'btn-outline'); b.id = id; b.textContent = txt; b.onclick = fn; t.appendChild(b); };
    t.innerHTML = '';
    if (this._ed) { bt('ind-gravar', 'Gravar', () => this.gravar(), true); bt('ind-cancelar', 'Cancelar', () => { this._ed = null; this.carregar(); }); return; }
    if (this._pag) bt('ind-atualizar', '↻ Atualizar', () => this.carregar());
    if (!this._lista.configura) return;
    if (this._pag) { bt('ind-editar', '✎ Editar página', () => this.editar(this._pag)); bt('ind-excluir', 'Excluir página', () => this.excluir()); }
    bt('ind-nova', '＋ Nova página', () => this.editar(null), !this._pag);
  },

  /* ── desenho ────────────────────────────────────────────────────────── */
  _desenhar() {
    const c = this._$('ind-corpo'), p = this._ed || this._pag, ed = !!this._ed, E = x => this.esc(x);
    c.innerHTML = (ed ? '<div class="ind-lin"><label class="ind-nota">Nome da página <input id="ind-nome" maxlength="80" value="' + E(p.nome) + '"></label><label class="ind-nota"><input type="checkbox" id="ind-principal"' + (p.principal ? ' checked' : '') + '> Página principal (abre primeiro)</label></div>' : '') +
      p.secoes.map((s, i) => '<section class="ind-sec" data-s="' + i + '">' + (ed ? '<div class="ind-lin"><input data-nome-s maxlength="80" aria-label="Nome da seção" value="' + E(s.nome) + '"><button class="btn btn-outline ind-b" data-a="s-sobe"' + (i ? '' : ' disabled') + ' title="Subir a seção">↑</button><button class="btn btn-outline ind-b" data-a="s-desce"' + (i < p.secoes.length - 1 ? '' : ' disabled') + ' title="Descer a seção">↓</button><button class="btn btn-outline ind-b" data-a="s-tira">Excluir seção</button></div>' : '<h3>' + E(s.nome) + '</h3>') +
        '<div class="ind-grade">' + s.indicadores.map((x, k) => this._item(x, k, ed, i, p)).join('') + '</div>' + (ed ? '<div class="ind-acoes"><button class="btn btn-outline" data-a="novo">＋ Indicador</button></div>' : s.indicadores.length ? '' : '<div class="ind-nota">Seção sem indicadores.</div>') + '</section>').join('') +
      (ed ? '<button class="btn btn-outline" id="ind-mais-sec">＋ Seção</button>' : p.secoes.length ? '' : '<div class="ind-nota" id="ind-nota">Página sem seções.</div>');
    const onde = e => { const t = e.target.closest('.ind-it'), s = e.target.closest('[data-s]'); return { s: s ? +s.dataset.s : null, k: t ? +t.dataset.k : null, t }; };
    if (!ed) {
      const ver = e => { const g = e.target.closest('[data-g]'), m = e.target.closest('[data-mapa]'); if (!g && !m) return; const o = onde(e), x = p.secoes[o.s].indicadores[o.k]; this.verNoMapa(o.s, o.k, g ? { grupo: x.resultado.grupos[+g.dataset.g].nome } : {}); };
      c.onclick = ver; c.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('[data-g]')) ver(e); }; c.oninput = c.ondragstart = c.ondragover = c.ondrop = c.ondragend = null; return;
    }
    c.onkeydown = null;
    c.oninput = e => { if (e.target.id === 'ind-nome') p.nome = e.target.value; else if (e.target.id === 'ind-principal') p.principal = e.target.checked; else if (e.target.matches('[data-nome-s]')) p.secoes[onde(e).s].nome = e.target.value; };
    c.onclick = e => {
      if (e.target.id === 'ind-mais-sec') { p.secoes.push({ nome: 'Nova seção', indicadores: [] }); return this._desenhar(); }
      const a = (e.target.closest('[data-a]') || { dataset: {} }).dataset.a; if (!a) return;
      const { s, k } = onde(e), S = p.secoes, L = S[s].indicadores, troca = (v, i, j) => { [v[i], v[j]] = [v[j], v[i]]; };
      if (a === 's-sobe') troca(S, s, s - 1); else if (a === 's-desce') troca(S, s, s + 1);
      else if (a === 's-tira') { if (L.length && !window.confirm('Excluir a seção “' + S[s].nome + '” com ' + L.length + (L.length === 1 ? ' indicador?' : ' indicadores?'))) return; S.splice(s, 1); }
      else if (a === 'novo') return this.formulario(null, x => { L.push(x); this._desenhar(); });
      else if (a === 'altera') return this.formulario(L[k], x => { L[k] = x; this._desenhar(); });
      else if (a === 'tira') L.splice(k, 1);
      else if (a === 'antes') { if (k) troca(L, k, k - 1); else this._mover(s, k, s - 1, S[s - 1].indicadores.length); }
      else if (a === 'depois') { if (k < L.length - 1) troca(L, k, k + 1); else this._mover(s, k, s + 1, 0); }
      this._desenhar();
    };
    let de = null; const limpa = () => c.querySelectorAll('.alvo').forEach(x => x.classList.remove('alvo'));
    c.ondragstart = e => { const o = onde(e); if (o.k == null) return; de = o; o.t.classList.add('arrasta'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); };
    c.ondragover = e => { const o = onde(e); if (!de || o.s == null) return; e.preventDefault(); limpa(); if (o.t && o.t !== de.t) o.t.classList.add('alvo'); };
    c.ondragend = () => { de = null; limpa(); c.querySelectorAll('.arrasta').forEach(x => x.classList.remove('arrasta')); };
    c.ondrop = e => { const o = onde(e); if (!de || o.s == null) return; e.preventDefault(); this._mover(de.s, de.k, o.s, o.k == null ? p.secoes[o.s].indicadores.length : o.k); de = null; this._desenhar(); };
  },
  /** tira o indicador (s, k) e põe na seção s2 no lugar do que está na posição k2 (ou no fim) */
  _mover(s, k, s2, k2) { const S = this._ed.secoes, x = S[s].indicadores.splice(k, 1)[0]; S[s2].indicadores.splice(Math.min(k2, S[s2].indicadores.length), 0, x); },
  _item(x, k, ed, s, p) {
    const E = v => this.esc(v), r = x.resultado, graf = x.tipo === 'grafico', L = p.secoes[s].indicadores;
    const corpo = x.erro ? '<div class="ind-nota" data-erro>' + E(x.erro.charAt(0).toUpperCase() + x.erro.slice(1)) + '.</div>' : !r ? '<div class="ind-nota">O resultado aparece depois de gravar.</div>' : graf ? this.grafico(x, r)
      : '<div class="ind-valor">' + E(this._mostra(x, r.valor, r.total)) + '</div><div class="ind-nota">' + E(this._legenda(x)) + (x.metrica.de === 'contagem' && x.valores !== 'percentual' ? '' : ' · ' + this.num(r.feicoes) + (r.feicoes === 1 ? ' feição' : ' feições')) + '</div>';
    return '<div class="ind-it' + (graf ? ' graf' : '') + '" data-k="' + k + '"' + (ed ? ' draggable="true"' : '') + '><h4>' + E(x.titulo) + '</h4>' + corpo + '<div class="ind-acoes">' +
      (ed ? '<button class="btn btn-outline" data-a="antes"' + (k || s ? '' : ' disabled') + ' title="Mover para antes">←</button><button class="btn btn-outline" data-a="depois"' + (k < L.length - 1 || s < p.secoes.length - 1 ? '' : ' disabled') + ' title="Mover para depois">→</button><button class="btn btn-outline" data-a="altera">Alterar</button><button class="btn btn-outline" data-a="tira">Excluir</button>'
        : r && r.feicoes ? '<button class="btn btn-outline" data-mapa>🗺 Ver no mapa</button>' : '') + '</div></div>';
  },
  _legenda(x) { const m = x.metrica; return (m.de === 'contagem' ? 'Quantidade de feições' : this.OPS[m.op] + ' de ' + (m.de === 'atributo' ? m.campo.replace(/^(atributos|registros)\./, '') : m.de === 'area' ? 'área' : 'comprimento')) + (x.valores === 'percentual' ? ' (% do total)' : ''); },
  _grupo(g) { return g.nome == null ? '(sem valor)' : g.nome; },
  _corta(t, n) { return t.length > n ? t.slice(0, n - 1) + '…' : t; },

  /* ── gráficos (SVG próprio) ─────────────────────────────────────────── */
  grafico(x, r) {
    const E = v => this.esc(v), g = x.grafico, gs = r.grupos, log = g.escala === 'log', mostra = v => this._mostra(x, v, r.total);
    if (!gs.length) return '<div class="ind-nota">Nenhuma feição no resultado.</div>';
    const notas = [this._legenda(x) + ' por ' + g.grupo.replace(/^(atributos|registros)\./, '')];
    if (r.n_grupos > gs.length) notas.push(gs.length + ' de ' + this.num(r.n_grupos) + ' grupos');
    if (log) { notas.push('escala logarítmica'); if (gs.some(q => !(q.valor > 0))) notas.push('valores zero ou negativos não têm altura nessa escala'); }
    const vs = gs.map(q => q.valor).filter(v => v != null), pos = vs.filter(v => v > 0);
    // a posição de um valor, de 0 a 1; no log, a base fica uma década abaixo do menor valor quando ele é potência de 10
    let lo = Math.min(0, ...vs), hi = Math.max(0, ...vs);
    if (log) { const m = Math.min(...pos), d = Math.floor(Math.log10(m)); lo = pos.length ? Math.pow(10, Math.pow(10, d) === m ? d - 1 : d) : 1; hi = pos.length ? Math.max(...pos) : 10; }
    const f = v => (v == null ? null : log ? (v > 0 ? Math.log10(v / lo) / Math.log10(hi / lo) : 0) : hi === lo ? 0 : (v - lo) / (hi - lo)), zero = log ? 0 : f(0);
    const dica = q => '<title>' + E(this._grupo(q) + ': ' + mostra(q.valor) + ' · ' + this.num(q.feicoes) + (q.feicoes === 1 ? ' feição' : ' feições')) + '</title>', alvo = (q, i) => ' data-g="' + i + '" tabindex="0" role="button" aria-label="' + E(this._grupo(q) + ': ' + mostra(q.valor) + '. Ver no mapa') + '"';
    let svg, tabela = null;
    if (g.forma === 'barras_h') {
      const W = 460, H = 26, tx = 130, lw = W - tx - 90, X = v => tx + f(v) * lw;
      svg = '<svg viewBox="0 0 ' + W + ' ' + (gs.length * H + 4) + '" width="100%" style="max-width:640px" role="group" aria-label="' + E(x.titulo) + '">' + gs.map((q, i) => { const a = X(q.valor), z = tx + zero * lw, w = q.valor == null ? 0 : Math.max(Math.abs(a - z), 1); return '<g' + alvo(q, i) + '>' + dica(q) + '<rect x="0" y="' + i * H + '" width="' + W + '" height="' + H + '" fill="transparent"/><text x="' + (tx - 6) + '" y="' + (i * H + 17) + '" text-anchor="end">' + E(this._corta(this._grupo(q), 20)) + '</text>' +
        '<rect class="ind-barra" x="' + Math.min(a || z, z).toFixed(1) + '" y="' + (i * H + 5) + '" width="' + w.toFixed(1) + '" height="16" rx="3" fill="var(--ind-1)"/><text x="' + (Math.max(a || z, z) + 5).toFixed(1) + '" y="' + (i * H + 17) + '">' + E(mostra(q.valor)) + '</text></g>'; }).join('') + '</svg>';
    } else if (g.forma === 'barras') {
      const c = Math.max(34, Math.min(80, 440 / gs.length)), W = Math.max(460, gs.length * c + 10), H = 190, B = 150, alt = 128, Y = v => B - f(v) * alt, roda = c < 60;
      svg = '<div class="ind-rol"><svg viewBox="0 0 ' + W + ' ' + (roda ? H + 50 : H) + '" width="' + (W > 460 ? W : '100%') + '" style="max-width:' + Math.max(640, W) + 'px" role="group" aria-label="' + E(x.titulo) + '"><line x1="0" x2="' + W + '" y1="' + (B - zero * alt).toFixed(1) + '" y2="' + (B - zero * alt).toFixed(1) + '" stroke="var(--border)"/>' + gs.map((q, i) => { const cx = 5 + i * c + c / 2, a = q.valor == null ? B - zero * alt : Y(q.valor), z = B - zero * alt, h = q.valor == null ? 0 : Math.max(Math.abs(a - z), 1), ty = roda ? 'transform="rotate(-45 ' + cx.toFixed(1) + ' ' + (B + 14) + ')" text-anchor="end"' : 'text-anchor="middle"';
        return '<g' + alvo(q, i) + '>' + dica(q) + '<rect x="' + (cx - c / 2).toFixed(1) + '" y="0" width="' + c.toFixed(1) + '" height="' + H + '" fill="transparent"/><rect class="ind-barra" x="' + (cx - c * .36).toFixed(1) + '" y="' + Math.min(a, z).toFixed(1) + '" width="' + (c * .72).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="var(--ind-1)"/><text x="' + cx.toFixed(1) + '" y="' + (Math.min(a, z) - 5).toFixed(1) + '" text-anchor="middle">' + E(this._corta(mostra(q.valor), Math.floor(c / 5.5))) + '</text><text x="' + cx.toFixed(1) + '" y="' + (B + 14) + '" ' + ty + '>' + E(this._corta(this._grupo(q), roda ? 12 : Math.floor(c / 6))) + '</text></g>'; }).join('') + '</svg></div>';
    } else {
      const R = 80, C = 90, P = (raio, t) => [C + raio * Math.sin(t), C - raio * Math.cos(t)].map(v => v.toFixed(2)).join(' '), setor = (a, b, re, ri) => { if (b - a > 2 * Math.PI - 1e-6) b = a + 2 * Math.PI - 1e-4; const l = b - a > Math.PI ? 1 : 0; return 'M' + P(ri, a) + ' L' + P(re, a) + ' A' + re.toFixed(2) + ' ' + re.toFixed(2) + ' 0 ' + l + ' 1 ' + P(re, b) + ' L' + P(ri, b) + (ri ? ' A' + ri + ' ' + ri + ' 0 ' + l + ' 0 ' + P(ri, a) : '') + ' Z'; };
      if (vs.some(v => v < 0)) return '<div class="ind-nota" data-neg>Há valores negativos: use barras.</div>' + this._tabela(x, r, null);
      if (g.forma === 'rosca') {
        // no máximo 7 cores; o que passa disso, e o que ficou fora do limite, vira "Demais", para as partes somarem o total
        const n = Math.min(gs.length, 7), fat = gs.slice(0, n).map((q, i) => ({ q, i, v: q.valor || 0, cor: 'var(--ind-' + (i + 1) + ')' })), resto = (r.total || 0) - fat.reduce((a, y) => a + y.v, 0); let t = 0;
        if (r.n_grupos > n) fat.push({ v: Math.max(resto, 0), cor: 'var(--ind-8)', demais: r.n_grupos - n });
        svg = r.total > 0 ? '<svg viewBox="0 0 180 180" width="180" role="group" aria-label="' + E(x.titulo) + '">' + fat.filter(y => y.v > 0).map(y => { const a = t; t += y.v / r.total * 2 * Math.PI; return '<path class="ind-fatia" d="' + setor(a, t, R, 48) + '" fill="' + y.cor + '" stroke="var(--white)" stroke-width="2"' + (y.q ? alvo(y.q, y.i) + '>' + dica(y.q) : '><title>' + E('Demais: ' + mostra(y.v)) + '</title>') + '</path>'; }).join('') + '<text x="90" y="94" text-anchor="middle" style="font-size:14px;font-weight:700">' + E(x.valores === 'percentual' ? '100%' : this.num(r.total)) + '</text></svg>' : '<div class="ind-nota">O total é zero.</div>';
        tabela = fat;
      } else {
        // área polar: ângulos iguais e área proporcional ao valor (raio pela raiz); no log, o raio segue a escala
        const passo = 2 * Math.PI / gs.length; svg = '<svg viewBox="0 0 180 180" width="180" role="group" aria-label="' + E(x.titulo) + '"><circle cx="90" cy="90" r="80" fill="none" stroke="var(--border)"/>' + gs.map((q, i) => { const p = f(q.valor) || 0, re = R * (log ? p : Math.sqrt(p)); return '<g' + alvo(q, i) + '>' + dica(q) + '<path class="ind-fatia" d="' + setor(i * passo, (i + 1) * passo, Math.max(re, .5), 0) + '" fill="var(--ind-1)" fill-opacity=".8" stroke="var(--white)" stroke-width="1.5"/>' + (gs.length <= 24 ? '<text x="' + (C + 87 * Math.sin((i + .5) * passo)).toFixed(1) + '" y="' + (C + 4 - 85 * Math.cos((i + .5) * passo)).toFixed(1) + '" text-anchor="middle" style="font-size:9px">' + (i + 1) + '</text>' : '') + '</g>'; }).join('') + '</svg>';
        tabela = gs.map((q, i) => ({ q, i, v: q.valor, num: i + 1 }));
      }
      return '<div class="ind-lin" style="align-items:flex-start"><div>' + svg + '</div><div style="flex:1;min-width:170px">' + this._tabela(x, r, tabela) + '</div></div><div class="ind-nota">' + E(notas.join(' · ')) + '</div>';
    }
    return svg + '<div class="ind-nota">' + E(notas.join(' · ')) + '</div><details class="ind-nota"><summary>Ver em tabela</summary>' + this._tabela(x, r, null) + '</details>';
  },
  _tabela(x, r, linhas) {
    const E = v => this.esc(v); linhas = linhas || r.grupos.map((q, i) => ({ q, i, v: q.valor }));
    return '<table class="ind-tab"><tbody>' + linhas.map(y => '<tr' + (y.q ? ' data-g="' + y.i + '" tabindex="0" title="Ver no mapa"' : '') + '><td>' + (y.cor ? '<span class="ind-cor" style="background:' + y.cor + '"></span>' : y.num ? y.num + '. ' : '') + E(y.q ? this._grupo(y.q) : 'Demais (' + this.num(y.demais) + (y.demais === 1 ? ' grupo)' : ' grupos)')) + '</td><td class="n">' + E(this._mostra(x, y.v, r.total)) + '</td></tr>').join('') + '</tbody></table>';
  },

  /* ── o resultado no mapa (F089) ─────────────────────────────────────── */
  async verNoMapa(secao, indicador, extra) {
    this._msg('Buscando as feições…'); let r;
    try { r = await this._req('POST', '/pagina/' + this._pag.id + '/mapa', Object.assign({ versao: this._pag.versao, secao, indicador }, extra)); } catch (e) { return this._msg('Não foi possível mostrar no mapa: ' + e.message + '.', true); }
    this._msg(''); if (!r.itens.length) return this._msg('Nenhuma feição nesse resultado; atualize a página.', true);
    Router.go('mapa'); for (let i = 0; i < 100 && !(window.CadastroMapa && CadastroMapa._map); i++) await new Promise(ok => setTimeout(ok, 100));
    const m = CadastroMapa._map; if (!m) return; this.limparMapa();
    const st = { color: '#b23b00', weight: 2, fillColor: '#ffb300', fillOpacity: 0.45 };
    this._camMapa = L.featureGroup(r.itens.map(x => L.geoJSON({ type: 'Feature', geometry: x.geometria, properties: {} }, { style: st, interactive: false, pointToLayer: (_, ll) => L.circleMarker(ll, Object.assign({ radius: 7 }, st)) }))).addTo(m);
    m.invalidateSize(); m.fitBounds(this._camMapa.getBounds(), { maxZoom: 18, padding: [40, 40] });
    const d = document.createElement('div'); d.id = 'ind-faixa'; d.style.cssText = 'position:absolute;left:50%;bottom:26px;transform:translateX(-50%);z-index:1150;background:#fff;color:#222;border:1px solid #bbb;border-radius:6px;padding:7px 10px;font-size:12px;max-width:92%;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    const t = document.createElement('span'), grupo = Object.hasOwn(extra, 'grupo') ? ' · ' + this._grupo({ nome: extra.grupo }) : ''; t.textContent = r.titulo + grupo + ': ' + (r.total > r.itens.length ? 'as primeiras ' + this.num(r.itens.length) + ' de ' + this.num(r.total) + ' feições ' : this.num(r.total) + (r.total === 1 ? ' feição ' : ' feições ')); d.appendChild(t);
    [['ind-volta', 'Voltar aos indicadores', () => { this.limparMapa(); Router.go('indicadores'); }], ['ind-limpa', 'Limpar', () => this.limparMapa()]].forEach(([id, tx, fn]) => { const b = document.createElement('button'); b.id = id; b.className = 'cdt-b'; b.style.marginLeft = '6px'; b.textContent = tx; b.onclick = fn; d.appendChild(b); });
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(d); L.DomEvent.disableClickPropagation(d);
  },
  limparMapa() { if (this._camMapa) { this._camMapa.remove(); this._camMapa = null; } const d = this._$('ind-faixa'); if (d) d.remove(); },

  /* ── edição ─────────────────────────────────────────────────────────── */
  editar(p) {
    this._vez++; this._ed = p ? JSON.parse(JSON.stringify(p)) : { nome: '', principal: !this._lista.paginas.length, secoes: [{ nome: 'Geral', indicadores: [] }] };
    this._abas(p && p.id); this._topo(); this._msg(''); this._desenhar(); if (!p) this._$('ind-nome').focus();
  },
  async gravar() {
    const e = this._ed, b = this._$('ind-gravar'); b.disabled = true; this._msg('Gravando…');
    try { const r = await this._req(e.id ? 'PUT' : 'POST', e.id ? '/pagina/' + e.id : '', { nome: e.nome, principal: e.principal, versao: e.versao, secoes: e.secoes }); this._ed = null; await this.carregar(r.id, 'Página “' + r.nome + '” gravada.'); }
    catch (er) { this._msg('Não foi possível gravar: ' + er.message + '.', true); if (b.isConnected) b.disabled = false; }
  },
  async excluir() {
    const p = this._pag; if (!window.confirm('Excluir a página “' + p.nome + '” e os indicadores dela? As camadas e os dados não mudam.')) return;
    try { await this._req('DELETE', '/pagina/' + p.id); this._pag = null; await this.carregar(null, 'Página “' + p.nome + '” excluída.'); } catch (e) { this._msg('Não foi possível excluir: ' + e.message + '.', true); }
  },
  /** a janela do indicador; x nulo: novo; pronto(indicador) recebe o que o servidor conferiu, com o resultado */
  async formulario(x, pronto) {
    const E = v => this.esc(v); let j = this._$('ind-jan'); if (j) j.remove();
    j = document.createElement('div'); j.id = 'ind-jan'; j.className = 'ind-jan'; j.innerHTML = '<div role="dialog" aria-label="Indicador"><div class="ind-nota">Carregando as camadas…</div></div>'; this._$('p-indicadores').appendChild(j);
    const cx = j.firstChild, fecha = () => j.remove(); let K;
    try { K = await this._req('GET', '/camadas'); } catch (e) { cx.innerHTML = '<div class="ind-nota">' + E('Não foi possível abrir: ' + e.message + '.') + '</div><button class="btn btn-outline" id="inf-x">Fechar</button>'; cx.querySelector('#inf-x').onclick = fecha; return; }
    if (!j.isConnected) return;
    const d = x ? JSON.parse(JSON.stringify(x)) : { tipo: 'card', titulo: '', camada: '', registros: 'primeiro', metrica: { de: 'contagem', op: 'COUNT' }, valores: 'absoluto', filtro: null }, g = Object.assign({ forma: 'barras', grupo: '', limite: 10, ordem: 'maior', escala: 'normal' }, d.grafico), m = d.metrica;
    const op = (o, sel) => Object.keys(o).map(k => '<option value="' + E(k) + '"' + (k === sel ? ' selected' : '') + '>' + E(o[k]) + '</option>').join(''), grupos = [...new Set(K.camadas.map(c => c.grupo))];
    cx.innerHTML = '<b>' + (x ? 'Alterar indicador' : 'Novo indicador') + '</b><label>Título <input id="inf-titulo" maxlength="80" value="' + E(d.titulo) + '" style="width:100%"></label>' +
      '<div class="ind-lin"><label>Formato <select id="inf-tipo">' + op({ card: 'Card (um número)', grafico: 'Gráfico' }, d.tipo) + '</select></label><label>Camada <select id="inf-camada"><option value="">— escolha —</option>' + grupos.map(q => '<optgroup label="' + E(q) + '">' + K.camadas.filter(c => c.grupo === q).map(c => '<option value="' + E(c.camada) + '"' + (c.camada === d.camada ? ' selected' : '') + '>' + E(c.nome) + '</option>').join('') + '</optgroup>').join('') + '</select></label></div>' +
      '<div class="ind-lin"><label>Medir <select id="inf-de">' + op(this.DE, m.de) + '</select></label><label data-op>Operação <select id="inf-op">' + op(this.OPS, m.op) + '</select></label><label data-campo>Atributo <select id="inf-campo"></select></label><label>Mostrar <select id="inf-valores">' + op({ absoluto: 'valores absolutos', percentual: 'percentual do total' }, d.valores) + '</select></label></div>' +
      '<label data-regs>Registros vinculados à feição <select id="inf-regs">' + op({ primeiro: 'usar o primeiro registro com valor preenchido', todos: 'usar todos os registros' }, d.registros) + '</select></label>' +
      '<div data-graf><div class="ind-lin"><label>Gráfico <select id="inf-forma">' + op(this.FORMAS, g.forma) + '</select></label><label>Agrupar por <select id="inf-grupo"></select></label><label>Mostrar até <input id="inf-limite" type="number" min="1" max="' + K.max_grupos + '" value="' + E(g.limite) + '" style="width:70px"> grupos</label></div><div class="ind-lin"><label>Ordem <select id="inf-ordem">' + op({ maior: 'maior valor primeiro', menor: 'menor valor primeiro', nome: 'nome do grupo' }, g.ordem) + '</select></label><label>Escala <select id="inf-escala">' + op({ normal: 'normal', log: 'logarítmica' }, g.escala) + '</select></label></div></div>' +
      '<b style="font-size:12px">Filtro</b><div id="inf-filtro"></div><div id="inf-previa" style="margin-top:10px"></div><div id="inf-msg" role="alert" class="ind-nota" style="color:var(--red)"></div><div class="ind-acoes"><button class="btn btn-primary" id="inf-ok">Usar na página</button><button class="btn btn-outline" id="inf-ver">Ver o resultado</button><button class="btn btn-outline" id="inf-x">Cancelar</button></div>';
    const $ = s => cx.querySelector(s), campos = () => (K.camadas.find(c => c.camada === $('#inf-camada').value) || { campos: [] }).campos;
    const opCampos = sel => '<option value="">— campo —</option>' + campos().map(c => '<option value="' + E(c.campo) + '"' + (c.campo === sel ? ' selected' : '') + '>' + E(c.nome) + '</option>').join('');
    // filtro: o grupo de fora e, dentro dele, condições ou grupos de um nível
    const cond = (alvo, c) => {
      const l = document.createElement('div'); l.className = 'ind-lin inf-c'; l.innerHTML = '<select data-f-campo aria-label="Campo">' + opCampos(c.campo) + '</select><select data-f-op aria-label="Comparação">' + op(this.OPER, c.operador || 'igual') + '</select><input data-f-valor aria-label="Valor" maxlength="120" value="' + E(c.valor || '') + '"><button class="btn btn-outline ind-b" data-tira title="Tirar">×</button>';
      const v = () => { l.querySelector('[data-f-valor]').style.display = /vazio|preenchido/.test(l.querySelector('[data-f-op]').value) ? 'none' : ''; }; l.querySelector('[data-f-op]').onchange = v; v(); l.querySelector('[data-tira]').onclick = () => l.remove(); alvo.appendChild(l);
    };
    const grupo = (alvo, f, fora) => {
      const b = document.createElement('div'); b.className = fora ? 'inf-g' : 'inf-g ind-gr'; b.innerHTML = '<div class="ind-lin"><select data-f-liga aria-label="Ligação">' + op({ e: 'Todas as condições (E)', ou: 'Qualquer condição (OU)' }, f.op) + '</select><button class="btn btn-outline ind-b" data-mais>＋ Condição</button>' + (fora ? '<button class="btn btn-outline ind-b" data-mais-g>＋ Grupo</button>' : '<button class="btn btn-outline ind-b" data-tira title="Tirar o grupo">×</button>') + '</div><div class="inf-itens"></div>';
      const it = b.querySelector('.inf-itens'); f.itens.forEach(q => (q.itens ? grupo(it, q) : cond(it, q))); b.querySelector('[data-mais]').onclick = () => cond(it, {});
      if (fora) b.querySelector('[data-mais-g]').onclick = () => grupo(it, { op: 'ou', itens: [{}] }); else b.querySelector('[data-tira]').onclick = () => b.remove(); alvo.appendChild(b);
    };
    const lerG = b => ({ op: b.querySelector('[data-f-liga]').value, itens: [...b.querySelector('.inf-itens').children].map(l => (l.classList.contains('inf-g') ? lerG(l) : { campo: l.querySelector('[data-f-campo]').value, operador: l.querySelector('[data-f-op]').value, valor: l.querySelector('[data-f-valor]').value })) });
    grupo($('#inf-filtro'), d.filtro || { op: 'e', itens: [] }, true);
    const mostra = (s, v) => { $(s).style.display = v ? '' : 'none'; };
    const ajusta = () => { const de = $('#inf-de').value; mostra('[data-op]', de !== 'contagem'); mostra('[data-campo]', de === 'atributo'); mostra('[data-graf]', $('#inf-tipo').value === 'grafico'); mostra('[data-regs]', campos().some(c => c.campo.startsWith('registros.'))); };
    const lista = (c, gr) => { $('#inf-campo').innerHTML = opCampos(c); $('#inf-grupo').innerHTML = opCampos(gr); }; lista(m.campo, g.grupo); ajusta(); $('#inf-de').onchange = $('#inf-tipo').onchange = ajusta;
    $('#inf-camada').onchange = () => { lista($('#inf-campo').value, $('#inf-grupo').value); cx.querySelectorAll('[data-f-campo]').forEach(s => { s.innerHTML = opCampos(s.value); }); ajusta(); };
    const ler = () => { const o = { tipo: $('#inf-tipo').value, titulo: $('#inf-titulo').value, camada: $('#inf-camada').value, registros: $('#inf-regs').value, metrica: { de: $('#inf-de').value, op: $('#inf-op').value, campo: $('#inf-campo').value }, valores: $('#inf-valores').value, filtro: lerG($('#inf-filtro').firstChild) };
      if (o.tipo === 'grafico') o.grafico = { forma: $('#inf-forma').value, grupo: $('#inf-grupo').value, limite: Number($('#inf-limite').value), ordem: $('#inf-ordem').value, escala: $('#inf-escala').value }; return o; };
    let vez = 0; const calcula = async fn => {
      const v = ++vez, bs = [$('#inf-ok'), $('#inf-ver')]; bs.forEach(b => { b.disabled = true; }); $('#inf-msg').textContent = '';
      try { const r = await this._req('POST', '/previa', { indicador: ler() }); if (v === vez && j.isConnected) fn(Object.assign(r.indicador, { resultado: r.resultado })); }
      catch (e) { if (j.isConnected) $('#inf-msg').textContent = e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.'; } finally { bs.forEach(b => { b.disabled = false; }); }
    };
    $('#inf-ver').onclick = () => calcula(i => { $('#inf-previa').innerHTML = this._item(i, 0, false, 0, { secoes: [{ indicadores: [i] }] }).replace(/<button[^>]*data-mapa.*?<\/button>/, ''); });
    $('#inf-ok').onclick = () => calcula(i => { fecha(); pronto(i); }); $('#inf-x').onclick = fecha; $('#inf-titulo').focus();
  },
};
window.IndicadoresPage = IndicadoresPage;

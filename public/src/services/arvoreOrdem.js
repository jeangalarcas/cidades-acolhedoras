/**
 * A lista de camadas do município, simples ou em pastas: ligar a pasta inteira (F041) e mudar a ordem (F040), arrastando pela alça (mouse, caneta ou toque) ou uma posição por vez.
 * Usado na janela "Camadas do município" do painel (Luiziana nº 68; Treze de Maio nº 80), que grava cada mudança, e na consulta pública
 * (Luiziana nº 69), em que ela vale só na tela da pessoa.
 *
 * A árvore t: { arv: em pastas?, pastas: [{ id, pai_id }], camadas: [{ id }], da: { id da camada: id da pasta } }, com pastas e camadas na ordem da lista.
 * O item: { t, oque: 'camada' | 'pasta', id }. Na tela, cada linha tem data-pasta, data-linha ou data-base; a de classe cmu-raiz, que só aparece durante
 * o arraste, tira da pasta. As marcas do destino são as classes cmu-antes, cmu-depois e cmu-dentro; a linha arrastada recebe cmu-vai.
 */
const ArvoreOrdem = {
  _arr: null,          // o item sendo arrastado
  /** o que a linha mostra; nulo nas que não são de camada nem de pasta */
  item(t, linha) {
    const d = linha.dataset, id = +(d.pasta || d.linha || d.base);
    return id ? { t, oque: d.pasta ? 'pasta' : 'camada', id } : null;
  },
  /** a pasta em que o item está (nulo: na raiz, ou em lista simples) */
  lugar(it) { return it.oque === 'pasta' ? it.t.pastas.find(p => p.id === it.id).pai_id : it.t.arv ? it.t.da[it.id] || null : null; },
  /** os números dos itens do mesmo tipo no lugar `pai`, na ordem da lista */
  irmaos(it, pai) { return (it.oque === 'pasta' ? it.t.pastas.filter(p => p.pai_id === pai) : it.t.camadas.filter(c => !it.t.arv || (it.t.da[c.id] || null) === pai)).map(x => x.id); },
  /* ── a pasta inteira de uma vez (F041; Luiziana nº 70) ── */
  /** as camadas da pasta e das subpastas dela, em qualquer nível */
  dentro(t, pid) {
    const ps = [pid];
    for (const p of ps) t.pastas.forEach(f => { if (f.pai_id === p) ps.push(f.id); });
    return t.camadas.filter(c => ps.includes(t.da[c.id]));
  },
  /** a caixa que liga e desliga a pasta; o nome já vem pronto para HTML. Perto dela, no mesmo elemento, vai o aviso (parte) */
  caixa(atributo, id, nome) { const t = 'Ligar ou desligar as camadas desta pasta e das subpastas'; return '<input type="checkbox" ' + atributo + '="' + id + '" title="' + t + '" aria-label="' + t + ': ' + nome + '">'; },
  parte: ' <small class="pasta-parte"></small>',
  /** o estado da caixa: n camadas ligadas, das `total` que podem ser ligadas */
  marcarCaixa(c, n, total) {
    c.checked = total > 0 && n === total; c.indeterminate = n > 0 && n < total; c.disabled = !total;
    c.parentElement.querySelector('.pasta-parte').textContent = c.indeterminate ? 'parte visível (' + n + ' de ' + total + ')' : '';
  },
  /** onde o item cai com um passo para cima (d = −1) ou para baixo (d = 1), entre os do mesmo lugar: { pai, antes } */
  passo(it, d) {
    const pai = this.lugar(it), l = this.irmaos(it, pai), j = l.indexOf(it.id) + d;
    return { pai, antes: d < 0 ? l[j] : j + 1 < l.length ? l[j + 1] : null };
  },
  /** muda a própria árvore, sem gravar: o item vai para a pasta `pai`, logo antes de `antes` (nulo: no fim) */
  mover(it, pai, antes) {
    const l = it.oque === 'pasta' ? it.t.pastas : it.t.camadas, x = l.splice(l.findIndex(y => y.id === it.id), 1)[0];
    if (it.oque === 'pasta') x.pai_id = pai; else it.t.da[it.id] = pai;
    l.splice(antes == null ? l.length : l.findIndex(y => y.id === antes), 0, x);
  },
  /** onde o item cairia no ponto (x, y) da tela: { pai, antes, linha, marca }; nulo se não pode ou se já está ali */
  destino(it, sel, area, x, y) {
    const el = document.elementFromPoint(x, y), linha = el && el.closest(sel); if (!linha || !area.contains(linha)) return null;
    const raiz = linha.classList.contains('cmu-raiz'), a = raiz ? null : this.item(it.t, linha); if (!raiz && !a) return null;
    const seguinte = (l, id) => { const i = l.indexOf(id); return i + 1 < l.length ? l[i + 1] : null; };
    let d = { pai: null, antes: null, linha, marca: 'cmu-dentro' };
    if (a) {
      const r = linha.getBoundingClientRect(), f = (y - r.top) / r.height;
      if (a.oque === it.oque && (it.oque === 'camada' || f < 0.25 || f > 0.75)) {          // vizinho: antes ou depois dele
        if (a.id === it.id) return null;
        d.pai = this.lugar(a);
        d = f < 0.5 ? Object.assign(d, { antes: a.id, marca: 'cmu-antes' }) : Object.assign(d, { antes: seguinte(this.irmaos(it, d.pai).filter(i => i !== it.id), a.id), marca: 'cmu-depois' });
      } else if (a.oque === 'pasta') d.pai = a.id;          // dentro da pasta, no fim
      else { d.pai = this.lugar(a); d.linha = area.querySelector(d.pai == null ? '.cmu-raiz' : sel + '[data-pasta="' + d.pai + '"]'); }          // pasta sobre uma camada: a pasta em que ela está
    }
    if (it.oque === 'pasta') for (let p = d.pai; p != null; p = it.t.pastas.find(q => q.id === p).pai_id) if (p === it.id) return null;
    const pai = this.lugar(it);
    return d.pai === pai && d.antes === seguinte(this.irmaos(it, pai), it.id) ? null : d;
  },
  /** a pessoa pegou a alça de uma linha: acompanha o ponteiro até soltar, apertar Esc ou a linha sair da tela (estes dois desistem).
   *  o: { arvore, sel: seletor das linhas, area: onde elas estão, rolagem: o que rola perto da borda, soltar(it, pai, antes) } */
  pegar(ev, alca, o) {
    if (ev.button || this._arr) return;
    ev.preventDefault();
    const linha = alca.closest(o.sel), raiz = o.area.querySelector('.cmu-raiz'), it = this.item(o.arvore, linha);
    let x = ev.clientX, y = ev.clientY, d = null, relogio = null;
    const marcar = novo => { if (d) d.linha.classList.remove(d.marca); d = novo; if (d) d.linha.classList.add(d.marca); };
    const tecla = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fim(false); } };
    const fim = soltou => {
      if (!this._arr) return;
      this._arr = null; clearInterval(relogio); document.removeEventListener('keydown', tecla, true);
      const vai = soltou && d; marcar(null); linha.classList.remove('cmu-vai'); if (raiz) raiz.hidden = true;
      if (vai) o.soltar(it, vai.pai, vai.antes);
    };
    this._arr = it; linha.classList.add('cmu-vai'); if (raiz) raiz.hidden = this.lugar(it) == null && it.oque === 'camada';
    alca.setPointerCapture(ev.pointerId);
    alca.onpointermove = e => { if (this._arr !== it) return; x = e.clientX; y = e.clientY; marcar(this.destino(it, o.sel, o.area, x, y)); };
    alca.onpointerup = () => fim(true); alca.onpointercancel = () => fim(false);
    document.addEventListener('keydown', tecla, true);
    // perto da borda de cima ou de baixo, a lista rola
    relogio = setInterval(() => {
      if (!alca.isConnected) return fim(false);
      const r = o.rolagem.getBoundingClientRect(), v = y < r.top + 40 ? -14 : y > r.bottom - 40 ? 14 : 0;
      if (v) { o.rolagem.scrollTop += v; marcar(this.destino(it, o.sel, o.area, x, y)); }
    }, 40);
  },
};

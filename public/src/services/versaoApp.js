/* SGA — aviso de versão nova
 *
 * A página fica aberta por horas (às vezes dias) e o sistema é atualizado nesse meio-tempo; a aba aberta
 * continua rodando os arquivos antigos até ser recarregada. Aqui a página confere de tempos em tempos se os
 * arquivos dela mudaram no servidor (pelo ETag) e, se mudaram, mostra uma faixa pedindo para recarregar.
 * Não recarrega sozinha: quem decide o momento é a pessoa (pode estar no meio de um desenho ou de um formulário).
 */
const VersaoApp = {
  INTERVALO: 15 * 60 * 1000,      // confere no máximo a cada 15 minutos, e só com a aba visível
  _base: null, _ultima: 0, _nova: false, _conferindo: false,

  _arquivos() {
    const lista = new Set(['/index.html']);
    document.querySelectorAll('script[src]').forEach(s => {
      try { const u = new URL(s.getAttribute('src'), location.href); if (u.origin === location.origin) lista.add(u.pathname); } catch (e) {}
    });
    return [...lista];
  },
  async _assinaturas() {
    const arqs = this._arquivos(), o = {};
    const r = await Promise.all(arqs.map(p => fetch(p, { method: 'HEAD', cache: 'no-store' })
      .then(x => (x.ok ? (x.headers.get('etag') || x.headers.get('last-modified') || '') : '')).catch(() => '')));
    arqs.forEach((p, i) => { o[p] = r[i]; });
    return o;
  },
  /** forcar: confere agora, sem esperar o intervalo */
  async conferir(forcar) {
    if (this._nova || this._conferindo) return this._nova;
    if (!forcar && Date.now() - this._ultima < this.INTERVALO) return false;
    this._conferindo = true; this._ultima = Date.now();
    try {
      const agora = await this._assinaturas();
      if (!this._base) { this._base = agora; return false; }
      // só conta arquivo com assinatura nas duas leituras (falha de rede não é versão nova)
      if (Object.keys(this._base).some(p => this._base[p] && agora[p] && this._base[p] !== agora[p])) { this._nova = true; this._avisar(); }
    } finally { this._conferindo = false; }
    return this._nova;
  },
  _faixa() {
    let f = document.getElementById('sga-versao');
    if (f) return f;
    f = document.createElement('div'); f.id = 'sga-versao'; f.setAttribute('role', 'status');
    f.style.cssText = 'display:none;position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:20000;max-width:calc(100% - 20px);' +
      'background:#fff8e1;color:#4e342e;border:1px solid #f9a825;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.35);' +
      'padding:9px 12px;font:13px/1.35 system-ui,Arial,sans-serif;align-items:center;gap:10px;flex-wrap:wrap';
    f.innerHTML = '<span><b>O sistema foi atualizado.</b> Esta aba ainda mostra a versão anterior.</span>' +
      '<button type="button" id="sga-versao-ok" style="background:#1b7a3d;color:#fff;border:0;border-radius:5px;padding:6px 12px;font:inherit;font-weight:700;cursor:pointer">Recarregar agora</button>' +
      '<button type="button" id="sga-versao-dep" style="background:none;color:#4e342e;border:1px solid #bcaaa4;border-radius:5px;padding:5px 10px;font:inherit;cursor:pointer">Depois</button>';
    document.body.appendChild(f);
    f.querySelector('#sga-versao-ok').onclick = () => location.reload();
    f.querySelector('#sga-versao-dep').onclick = () => { f.style.display = 'none'; setTimeout(() => { if (this._nova) f.style.display = 'flex'; }, this.INTERVALO); };
    return f;
  },
  _avisar() { this._faixa().style.display = 'flex'; },
  iniciar() {
    if (this._ligado) return; this._ligado = true;
    const comecar = () => { this._faixa(); this.conferir(true); };
    // só depois de a página terminar de carregar: antes disso nem todos os scripts estão na lista
    if (document.readyState === 'complete') comecar(); else window.addEventListener('load', comecar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.conferir(false); });
    setInterval(() => { if (!document.hidden) this.conferir(false); }, this.INTERVALO);
  }
};
window.VersaoApp = VersaoApp;
VersaoApp.iniciar();

/* SGA — Street View do Google em janela flutuante sobre o mapa (F078).
 * Usa a Maps Embed API (modo streetview), que exige uma chave do Google; o endereço da moldura segue a página oficial:
 * https://developers.google.com/maps/documentation/embed/embedding-map
 * Sem chave configurada, abrir() devolve false e o CadastroMapa abre o Street View em outra janela, como antes. */
window.StreetViewJanela = {
  _chave: null, _pedido: null,
  /** busca a chave antes do primeiro uso: abrir outra janela depois de uma espera seria barrado pelo navegador */
  preparar() {
    if (this._pedido) return this._pedido;
    const C = window.CadastroMapa; if (!C || !C._logado()) return Promise.resolve();
    this._pedido = fetch(C._API + '/api/street-view', { headers: { Authorization: 'Bearer ' + Auth.token() } }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => { this._chave = (j && j.chave) || null; }).catch(() => { this._pedido = null; });
    return this._pedido;
  },
  endereco(lat, lon) { return 'https://www.google.com/maps/embed/v1/streetview?key=' + encodeURIComponent(this._chave) + '&location=' + Number(lat).toFixed(7) + ',' + Number(lon).toFixed(7) + '&language=pt-BR'; },
  abrir(lat, lon, externo) {
    if (!this._chave) return false;
    const d = this._janela(), q = s => d.querySelector(s);
    q('#svj-ponto').textContent = Number(lat).toFixed(6) + ', ' + Number(lon).toFixed(6); q('#svj-fora').href = externo;
    const f = document.createElement('iframe'); f.title = 'Street View do Google'; f.referrerPolicy = 'strict-origin-when-cross-origin'; f.allowFullscreen = true; f.src = this.endereco(lat, lon);
    q('.svj-corpo').replaceChildren(f); d.hidden = false;
    return true;
  },
  fechar() { const d = document.getElementById('svj'); if (d) { d.hidden = true; d.querySelector('.svj-corpo').replaceChildren(); } },
  _janela() {
    let d = document.getElementById('svj'); if (d) return d;
    const s = document.createElement('style');
    s.textContent = '#svj{position:fixed;right:18px;bottom:18px;width:min(560px,calc(100vw - 20px));height:min(400px,70vh);min-width:260px;min-height:200px;z-index:4000;display:flex;flex-direction:column;background:#10281f;color:#fff;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.45);overflow:hidden;resize:both}#svj[hidden]{display:none}' +
      '#svj .svj-barra{display:flex;align-items:center;gap:8px;padding:6px 10px;cursor:move;touch-action:none;user-select:none;font-size:13px}#svj .svj-barra b{white-space:nowrap}#svj-ponto{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.8;font-size:12px}' +
      '#svj .svj-barra a,#svj .svj-barra button{color:#fff;background:#24463a;border:1px solid #4b6b5c;border-radius:5px;padding:3px 9px;font:inherit;text-decoration:none;cursor:pointer}#svj .svj-corpo{flex:1;background:#000}#svj iframe{width:100%;height:100%;border:0;display:block}#svj.svj-arrasta iframe{pointer-events:none}' +
      '@media (max-width:720px){#svj{left:0!important;top:auto!important;right:0;bottom:0;width:100vw;height:55vh;border-radius:10px 10px 0 0;resize:none}#svj .svj-barra{cursor:default}}';
    document.head.appendChild(s);
    d = document.createElement('div'); d.id = 'svj'; d.hidden = true; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Street View do Google');
    d.innerHTML = '<div class="svj-barra"><b>Street View</b><span id="svj-ponto"></span><a id="svj-fora" target="_blank" rel="noopener">Abrir no Google</a><button id="svj-x" type="button" title="Fechar" aria-label="Fechar">×</button></div><div class="svj-corpo"></div>';
    document.body.appendChild(d);
    d.querySelector('#svj-x').onclick = () => this.fechar();
    const b = d.querySelector('.svj-barra');
    b.onpointerdown = e => {
      if (e.target.closest('a,button') || window.innerWidth <= 720) return;
      const r = d.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; b.setPointerCapture(e.pointerId); d.classList.add('svj-arrasta');
      b.onpointermove = m => { d.style.right = d.style.bottom = 'auto'; d.style.left = Math.min(Math.max(0, m.clientX - dx), window.innerWidth - 80) + 'px'; d.style.top = Math.min(Math.max(0, m.clientY - dy), window.innerHeight - 40) + 'px'; };
      b.onpointerup = b.onpointercancel = () => { b.onpointermove = b.onpointerup = b.onpointercancel = null; d.classList.remove('svj-arrasta'); };
    };
    return d;
  },
};

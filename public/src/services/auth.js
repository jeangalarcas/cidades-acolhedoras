/**
 * SGA — Sessão do usuário no painel.
 * Envia o token do login nas chamadas que exigem identificação e registra
 * o uso (tela aberta, município consultado) para o relatório de acessos do admin.
 * Registrar nunca pode travar a operação: tudo aqui falha em silêncio.
 */
const Auth = {
  _API: (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com',
  _eu: null,

  sessao() {
    try {
      const s = JSON.parse(localStorage.getItem('sga_session') || 'null');
      if (s && s.access_token && s.expires_at && new Date(s.expires_at * 1000) > new Date()) return s;
    } catch (e) {}
    return null;
  },
  token() { const s = this.sessao(); return s ? s.access_token : null; },

  /* Cabeçalhos com o token do login (quando houver sessão válida) */
  headers(extra) {
    const h = Object.assign({}, extra || {});
    const t = this.token();
    if (t) h.Authorization = 'Bearer ' + t;
    return h;
  },

  /* evento: 'tela' | 'municipio' | 'exportacao' — o servidor recusa o que não conhece */
  registrar(evento, alvo) {
    if (!this.token()) return;
    try {
      fetch(this._API + '/api/acessos/evento', {
        method: 'POST', keepalive: true,
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ evento: evento, alvo: alvo == null ? null : String(alvo) }),
      }).catch(function () {});
    } catch (e) {}
  },

  /* { email, admin } conforme o SERVIDOR (o que está no navegador não decide perfil) */
  eu() {
    if (this._eu) return this._eu;
    const nada = { email: (this.sessao() || {}).email || '', admin: false };
    if (!this.token()) return Promise.resolve(nada);
    this._eu = fetch(this._API + '/api/acessos/eu', { headers: this.headers(), signal: AbortSignal.timeout(15000) })
      .then(function (r) { return r.ok ? r.json() : nada; })
      .catch(function () { return nada; });
    return this._eu;
  },
};
window.Auth = Auth;

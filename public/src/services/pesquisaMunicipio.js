/**
 * SGA — Pesquisa configurável do município (public/src/services/pesquisaMunicipio.js) — F072: Luiziana nº 162 a 165; Treze de Maio nº 152 a 155
 * ─────────────────────────────────────────────────────────────────────────────
 * No painel "Pesquisar", a pessoa escolhe a pesquisa (cada uma procura em uma camada), preenche os campos e vê o resultado em tabela e no mapa. Quem configura
 * o cadastro monta as pesquisas em "Configurar": a camada base, os campos de busca ligados aos campos reais dela e as colunas do resultado.
 * Servidor: /api/pesquisas (server/routes/pesquisas.js). Tudo o que vem das camadas é mostrado como texto.
 */
const PesquisaMunicipio = {
  _cfg: null, _sel: null, _cam: null, _vez: 0,
  ESTILO: { color: '#0b6e4f', weight: 2, fillColor: '#2fbf8f', fillOpacity: 0.35 },

  _C() { return window.CadastroMapa; },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c)) ? String(c) : null; },
  esc(x) { return CamadasMapa.esc(x); },
  async _req(metodo, caminho, corpo) {
    const C = this._C(); let r;
    try { r = await fetch(C._API + '/api/pesquisas/' + this._ibge() + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw new Error('sem conexão com o servidor'); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error((j && j.erro) || 'erro ' + r.status);
    return j;
  },

  /* ── painel de pesquisa ─────────────────────────────────────────────── */
  async abrir() {
    let p = document.getElementById('pqm-painel'); if (p) return this.fechar();
    p = document.createElement('div'); p.id = 'pqm-painel'; p.className = 'cdt-res';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    await this.carregar();
  },
  fechar() { const p = document.getElementById('pqm-painel'); if (p) p.remove(); this._limparMapa(); },
  /** enquadra no mapa sem deixar o resultado atrás do painel (no celular o painel ocupa a largura toda, e não há como desviar) */
  _enquadrar(limites, maxZoom) {
    const m = this._C()._map, p = document.getElementById('pqm-painel'), larg = p && p.offsetWidth < m.getSize().x * 0.6 ? p.offsetLeft + p.offsetWidth : 0;
    m.fitBounds(limites, { maxZoom, paddingTopLeft: [larg + 40, 40], paddingBottomRight: [40, 40] });
  },
  _limparMapa() { if (this._cam) { this._cam.remove(); this._cam = null; } },
  async carregar() {
    const p = document.getElementById('pqm-painel'), E = x => this.esc(x); if (!p) return;
    const topo = '<button class="cdt-x" title="Fechar">×</button><h4>Pesquisar nas camadas</h4>', fim = () => { p.querySelector('.cdt-x').onclick = () => this.fechar(); };
    p.innerHTML = topo + '<div class="cdt-nota">Carregando…</div>'; fim();
    if (!this._C()._logado()) { p.innerHTML = topo + '<div class="cdt-nota">Entre com seu usuário para pesquisar.</div>'; return fim(); }
    try { this._cfg = await this._req('GET', ''); } catch (e) { p.innerHTML = topo + '<div class="cdt-nota">Não foi possível abrir: ' + E(e.message) + '.</div>'; return fim(); }
    const ps = this._cfg.pesquisas.filter(q => q.disponivel);
    if (!ps.some(q => q.id === this._sel)) this._sel = ps.length ? ps[0].id : null;
    p.innerHTML = topo + (ps.length ? '<div class="cdt-caixa"><label>Pesquisa <select id="pqm-qual">' + ps.map(q => '<option value="' + q.id + '"' + (q.id === this._sel ? ' selected' : '') + '>' + E(q.nome) + '</option>').join('') + '</select></label><div id="pqm-campos"></div></div>' +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="pqm-ok">Pesquisar</button><button class="cdt-b" id="pqm-limpar">Limpar</button></div>'
        : '<div class="cdt-nota" id="pqm-vazio">Nenhuma pesquisa configurada neste município.</div>') +
      '<div id="pqm-msg" class="cdt-nota" role="status"></div><div id="pqm-tabela" style="overflow-x:auto"></div>' + (this._cfg.configura ? '<div class="cdt-acoes"><button class="cdt-b" id="pqm-configurar">⚙ Configurar pesquisas</button></div>' : '');
    fim(); if (this._cfg.configura) p.querySelector('#pqm-configurar').onclick = () => this.configurar();
    if (!ps.length) return;
    p.querySelector('#pqm-qual').onchange = e => { this._sel = +e.target.value; this._desenharCampos(); this._limparResultado(); };
    p.querySelector('#pqm-ok').onclick = () => this.pesquisar(); p.querySelector('#pqm-limpar').onclick = () => { this._desenharCampos(); this._limparResultado(); };
    p.querySelector('#pqm-campos').onkeydown = e => { if (e.key === 'Enter') this.pesquisar(); };
    this._desenharCampos();
  },
  _atual() { return this._cfg.pesquisas.find(q => q.id === this._sel); },
  _desenharCampos() {
    const E = x => this.esc(x), dica = { contem: 'contém', comeca: 'começa com', igual: 'igual a' };
    document.getElementById('pqm-campos').innerHTML = this._atual().campos.map((c, i) => c.modo === 'faixa'
      ? '<label>' + E(c.rotulo) + ' <span style="display:flex;gap:6px;align-items:center"><input data-de="' + i + '" type="text" inputmode="decimal" placeholder="de" style="width:90px"> a <input data-ate="' + i + '" type="text" inputmode="decimal" placeholder="até" style="width:90px"></span></label>'
      : '<label>' + E(c.rotulo) + ' <input data-v="' + i + '" type="text" maxlength="120" placeholder="' + dica[c.modo] + '"></label>').join('');
  },
  _limparResultado() { this._vez++; this._limparMapa(); const t = document.getElementById('pqm-tabela'), m = document.getElementById('pqm-msg'); if (t) t.innerHTML = ''; if (m) m.textContent = ''; },
  async pesquisar() {
    const p = document.getElementById('pqm-painel'), q = this._atual(), v = s => p.querySelector(s).value;
    const valores = q.campos.map((c, i) => (c.modo === 'faixa' ? { de: v('[data-de="' + i + '"]'), ate: v('[data-ate="' + i + '"]') } : v('[data-v="' + i + '"]')));
    this._limparResultado(); const vez = this._vez, msg = document.getElementById('pqm-msg'); msg.textContent = 'Pesquisando…';
    let r; try { r = await this._req('POST', '/pesquisa/' + q.id + '/buscar', { valores }); } catch (e) { if (vez === this._vez && msg.isConnected) msg.textContent = e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.'; return; }
    if (vez !== this._vez || !msg.isConnected) return;          // outra pesquisa começou, ou o painel foi fechado
    const E = x => this.esc(x), n = r.itens.length;
    msg.textContent = !n ? 'Nada encontrado.' : r.total > n ? r.total.toLocaleString('pt-BR') + ' encontrados; aparecem os ' + n + ' primeiros. Preencha mais campos para restringir.' : n === 1 ? '1 encontrado.' : n + ' encontrados.';
    if (!n) return;
    document.getElementById('pqm-tabela').innerHTML = '<table class="cdt-tab" id="pqm-res" style="font-size:12px;border-collapse:collapse"><thead><tr>' + r.colunas.map(c => '<th style="text-align:left;padding:3px 6px">' + E(c) + '</th>').join('') + '</tr></thead><tbody>' +
      r.itens.map((x, i) => '<tr data-i="' + i + '" tabindex="0" style="cursor:pointer;border-top:1px solid #ddd">' + x.valores.map(y => '<td style="padding:3px 6px">' + E(y == null ? '—' : y) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const m = this._C()._map, camadas = r.itens.map(x => L.geoJSON({ type: 'Feature', geometry: x.geometria, properties: {} }, { style: this.ESTILO, pointToLayer: (_, ll) => L.circleMarker(ll, Object.assign({ radius: 7 }, this.ESTILO)) }));
    this._cam = L.featureGroup(camadas).addTo(m); this._enquadrar(this._cam.getBounds(), 19);
    const ir = i => { this._enquadrar(camadas[i].getBounds(), 20); camadas.forEach((c, k) => c.setStyle({ color: k === i ? '#b23b00' : this.ESTILO.color, weight: k === i ? 4 : this.ESTILO.weight })); if (r.camada === 'cad:lotes') this._C().abrirLote(r.itens[i].id); };
    camadas.forEach((c, i) => c.on('click', () => ir(i)));
    const corpo = document.querySelector('#pqm-res tbody'), linha = e => { const tr = e.target.closest('[data-i]'); if (tr) ir(+tr.dataset.i); };
    corpo.onclick = linha; corpo.onkeydown = e => { if (e.key === 'Enter') linha(e); };
  },

  /* ── configuração ───────────────────────────────────────────────────── */
  async configurar(aviso) {
    let d = document.getElementById('pqm-janela'); const E = x => this.esc(x);
    if (!d) {
      d = document.createElement('div'); d.id = 'pqm-janela'; d.className = 'cdt-modal';
      d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Pesquisas do município</b><span style="flex:1"></span><button class="cdt-b" id="pqm-fechar">Fechar</button></div><div class="cdt-folha" id="pqm-folha"></div></div>';
      document.body.appendChild(d); d.querySelector('#pqm-fechar').onclick = () => { d.remove(); this.carregar(); };
    }
    const f = d.querySelector('#pqm-folha'); f.innerHTML = '<div class="cdt-nota">Carregando…</div>';
    let c, k; try { [c, k] = await Promise.all([this._req('GET', ''), this._req('GET', '/camadas')]); } catch (e) { f.innerHTML = '<div class="cdt-aviso">Não foi possível abrir: ' + E(e.message) + '.</div>'; return; }
    const nome = cam => { const x = k.camadas.find(y => y.camada === cam); return x ? x.nome : null; };
    f.innerHTML = '<div class="cdt-nota">Cada pesquisa procura em uma camada. Ligue o nome que a pessoa vê ao campo real da camada (por exemplo, “Inscrição” ao campo “insc_imob”) e escolha o que aparece no resultado.</div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="pqm-nova">Nova pesquisa</button></div><div id="pqm-aviso" class="cdt-nota" role="status">' + E(aviso || '') + '</div>' +
      (c.pesquisas.length ? '<table id="pqm-lista" style="width:100%;font-size:12px;border-collapse:collapse"><thead><tr><th style="text-align:left">Pesquisa</th><th style="text-align:left">Camada</th><th style="text-align:left">Campos de busca</th><th></th></tr></thead><tbody>' +
        c.pesquisas.map(q => '<tr data-id="' + q.id + '" style="border-top:1px solid #ddd"><td><b>' + E(q.nome) + '</b></td><td>' + (nome(q.camada) ? E(nome(q.camada)) : '<span style="color:#b23b00">camada indisponível</span>') + '</td><td>' + q.campos.map(x => E(x.rotulo)).join(', ') +
          '</td><td style="white-space:nowrap"><button class="cdt-b" data-ed="' + q.id + '">Alterar</button> <button class="cdt-b" data-ex="' + q.id + '">Excluir</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhuma pesquisa configurada.</div>') + '<div id="pqm-form"></div>';
    const achar = id => c.pesquisas.find(q => q.id === +id);
    f.querySelector('#pqm-nova').onclick = () => this._form(k, null);
    f.querySelectorAll('[data-ed]').forEach(b => { b.onclick = () => this._form(k, achar(b.dataset.ed)); });
    f.querySelectorAll('[data-ex]').forEach(b => { b.onclick = async () => {
      const q = achar(b.dataset.ex); if (!window.confirm('Excluir a pesquisa “' + q.nome + '”? A camada e os dados não mudam.')) return;
      try { await this._req('DELETE', '/pesquisa/' + q.id); this.configurar('Pesquisa “' + q.nome + '” excluída.'); } catch (e) { this._aviso('Não foi possível excluir: ' + e.message + '.'); }
    }; });
  },
  _aviso(t) { const a = document.getElementById('pqm-aviso'); if (a) a.textContent = t; },
  /** o formulário de uma pesquisa; q nulo: nova */
  _form(k, q) {
    const E = x => this.esc(x), box = document.getElementById('pqm-form'), grupos = [...new Set(k.camadas.map(c => c.grupo))];
    box.innerHTML = '<div class="cdt-caixa" style="margin-top:10px"><b>' + (q ? 'Alterar pesquisa' : 'Nova pesquisa') + '</b><label>Nome <input id="pqf-nome" type="text" maxlength="80" value="' + E(q ? q.nome : '') + '" placeholder="ex.: Imóveis"></label>' +
      '<label>Camada base <select id="pqf-camada"><option value="">— escolha —</option>' + grupos.map(g => '<optgroup label="' + E(g) + '">' + k.camadas.filter(c => c.grupo === g).map(c => '<option value="' + E(c.camada) + '"' + (q && q.camada === c.camada ? ' selected' : '') + '>' + E(c.nome) + '</option>').join('') + '</optgroup>').join('') + '</select></label>' +
      '<div><b>Campos de busca</b><div id="pqf-campos"></div><button class="cdt-b" id="pqf-mais">＋ Campo de busca</button></div><div style="margin-top:8px"><b>O que aparece no resultado</b><div id="pqf-colunas"></div><button class="cdt-b" id="pqf-mais-col">＋ Coluna</button></div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="pqf-gravar">Gravar</button><button class="cdt-b" id="pqf-cancelar">Cancelar</button></div><div id="pqf-msg" style="color:#b23b00" role="alert"></div></div>';
    const $ = s => box.querySelector(s), reais = () => (k.camadas.find(c => c.camada === $('#pqf-camada').value) || { campos: [] }).campos;
    const linha = (onde, x, modo) => {
      const l = document.createElement('div'); l.className = 'pqf-linha'; l.style.cssText = 'display:flex;gap:6px;margin:4px 0;align-items:center;flex-wrap:wrap';
      l.innerHTML = '<input data-r type="text" maxlength="60" placeholder="nome na tela" aria-label="Nome na tela" value="' + E(x.rotulo || '') + '"> <span>→</span> <select data-c aria-label="Campo real da camada"><option value="">— campo da camada —</option>' + reais().map(c => '<option value="' + E(c.campo) + '"' + (c.campo === x.campo ? ' selected' : '') + '>' + E(c.nome) + '</option>').join('') + '</select>' +
        (modo ? ' <select data-m aria-label="Como procurar">' + Object.keys(k.modos).map(m => '<option value="' + m + '"' + (m === x.modo ? ' selected' : '') + '>' + E(k.modos[m]) + '</option>').join('') + '</select>' : '') + ' <button class="cdt-b" data-tira title="Tirar">×</button>';
      l.querySelector('[data-tira]').onclick = () => l.remove(); $(onde).appendChild(l);
    };
    const refazer = (campos, colunas) => { $('#pqf-campos').innerHTML = $('#pqf-colunas').innerHTML = ''; campos.forEach(x => linha('#pqf-campos', x, true)); colunas.forEach(x => linha('#pqf-colunas', x, false)); };
    refazer(q ? q.campos : [{}], q ? q.colunas : [{}]);
    const ler = s => [...box.querySelectorAll(s + ' .pqf-linha')].map(l => Object.assign({ rotulo: l.querySelector('[data-r]').value, campo: l.querySelector('[data-c]').value }, l.querySelector('[data-m]') ? { modo: l.querySelector('[data-m]').value } : {}));
    $('#pqf-camada').onchange = () => refazer(ler('#pqf-campos'), ler('#pqf-colunas'));          // os nomes digitados ficam; o campo real, só se a outra camada também tiver
    $('#pqf-mais').onclick = () => linha('#pqf-campos', {}, true); $('#pqf-mais-col').onclick = () => linha('#pqf-colunas', {}, false); $('#pqf-cancelar').onclick = () => { box.innerHTML = ''; };
    $('#pqf-gravar').onclick = async e => {
      const usados = s => ler(s).filter(x => x.campo || x.rotulo.trim()), corpo = { nome: $('#pqf-nome').value, camada: $('#pqf-camada').value, campos: usados('#pqf-campos'), colunas: usados('#pqf-colunas') }, sem = corpo.campos.concat(corpo.colunas).find(x => !x.campo);
      if (sem) { $('#pqf-msg').textContent = 'Escolha o campo da camada para “' + sem.rotulo.trim() + '”.'; return; }
      e.target.disabled = true;
      try { const r = await this._req(q ? 'PUT' : 'POST', q ? '/pesquisa/' + q.id : '', corpo); this._sel = r.id; this.configurar('Pesquisa “' + r.nome + '” gravada.'); }
      catch (er) { $('#pqf-msg').textContent = er.message.charAt(0).toUpperCase() + er.message.slice(1) + '.'; e.target.disabled = false; }
    };
    box.scrollIntoView({ block: 'nearest' });
  },
};
window.PesquisaMunicipio = PesquisaMunicipio;

/* SGA — consulta e relatório de lotes do cadastro, e de feições de qualquer camada num entorno
 *
 *   • lotes no entorno (buffer) de um ponto do mapa, do lote da ficha aberta ou do desenho selecionado;
 *   • feições de qualquer camada do cadastro ou do município no entorno (F074: Planalto nº 61), também a partir da feição aberta no painel dela;
 *   • feições de qualquer camada por condições sobre os campos dela, inclusive os do BIC que não são restritos e as medidas (F073: Planalto nº 13), ou a
 *     camada inteira, para o relatório da entidade (F120: Planalto nº 62); a cor, o símbolo e a cor por campo do resultado são de quem consulta;
 *   • filtros por quadra, logradouro, inscrição e faixa de área, sozinhos ou junto com o entorno;
 *   • resultado destacado no mapa e em tabela, com exportação em XLSX, CSV, XML e PDF (pela impressão).
 *
 * As medidas (área, perímetro, distância) vêm do servidor, calculadas no plano UTM (SIRGAS 2000).
 * Usa o login, o endereço da API e os estilos do CadastroMapa.
 */
const ConsultaCadastro = {
  _camada: '', _bases: null,          // a camada em que se procura ('' = lotes, com os filtros) e as que podem ser escolhidas
  _campos: [], _operadores: [], _conds: [],          // os campos da camada escolhida e as condições do filtro: [{ campo, operador, valor }]
  _ap: { cor: '#2fbf8f', simbolo: '', campo: '' },          // a aparência do resultado
  OPER: { igual: 'igual a', diferente: 'diferente de', maior: 'maior que', maior_igual: 'maior ou igual a', menor: 'menor que', menor_igual: 'menor ou igual a', semelhante: 'contém', vazio: 'está vazio', preenchido: 'está preenchido' },
  CORES: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], OUTRA: '#6b7280', MAX_PDF: 5000,
  _res: null, _cam: null, _marca: null, _ponto: null, _corpo: null,
  ESTILO: { color: '#0b6e4f', weight: 2, fillColor: '#2fbf8f', fillOpacity: 0.35 },

  _C() { return window.CadastroMapa; },
  _map() { return this._C()._map; },

  abrir() {
    const C = this._C();
    if (!C._logado()) { C._status('Entre com seu usuário para consultar o cadastro.', true); return; }
    let p = document.getElementById('cq-painel');
    if (p) { p.remove(); return; }
    p = document.createElement('div'); p.id = 'cq-painel'; p.className = 'cdt-res';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p);
    p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h4>Consulta e relatório</h4>' +
      '<div class="cdt-caixa">' +
        '<label>O que procurar <select id="cq-camada" style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px;max-width:100%"><option value="">Lotes</option></select></label>' +
        '<label>Onde procurar <select id="cq-onde" style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px">' +
          '<option value="municipio">Em todo o município</option>' +
          '<option value="tela">Na área da tela</option>' +
          '<option value="ponto">No entorno de um ponto do mapa</option>' +
          '<option value="lote">No entorno do lote da ficha aberta</option>' +
          '<option value="feicao">No entorno da feição aberta no painel</option>' +
          '<option value="desenho">No entorno do desenho selecionado</option></select></label>' +
        '<div id="cq-ent" style="display:none">' +
          '<label id="cq-raio-l">Raio do entorno (m) <input id="cq-raio" type="number" min="0" max="5000" step="1" value="50"></label>' +
          '<button class="cdt-b" id="cq-marcar" style="display:none;margin-top:5px">📍 Marcar o ponto no mapa</button>' +
          '<div class="cdt-nota" id="cq-alvo"></div></div>' +
      '</div>' +
      '<div class="cdt-caixa" id="cq-filtros">' +
        '<label>Quadra <input id="cq-quadra" type="text" maxlength="80" placeholder="ex.: 223"></label>' +
        '<label>Logradouro (lotes a até 25 m do eixo) <input id="cq-rua" type="text" maxlength="120" placeholder="ex.: Rua Vêneto"></label>' +
        '<label>Inscrição começa com <input id="cq-insc" type="text" maxlength="40" inputmode="numeric"></label>' +
        '<label>Área do lote (m²) <span style="display:flex;gap:6px;align-items:center"><input id="cq-amin" type="text" inputmode="decimal" placeholder="mínima" style="width:90px"> a ' +
          '<input id="cq-amax" type="text" inputmode="decimal" placeholder="máxima" style="width:90px"></span></label>' +
      '</div>' +
      '<div class="cdt-caixa" id="cq-attr" style="display:none"><b style="font-size:12px">Condições</b> <span class="cdt-cinza">(sem nenhuma, vem a camada inteira)</span><div id="cq-conds"></div>' +
        '<div class="cdt-acoes"><button class="cdt-b" id="cq-mais">＋ Condição</button><label id="cq-liga-l" style="display:none">Atender a <select id="cq-liga" style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px"><option value="e">todas</option><option value="ou">pelo menos uma</option></select></label></div>' +
        '<details id="cq-ap"><summary style="cursor:pointer;font-size:12px">Aparência no mapa</summary><label>Cor <input type="color" id="cq-cor" value="' + this._ap.cor + '"></label>' +
        '<label>Cor por campo <select id="cq-cpor" style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px"></select></label><label>Símbolo <select id="cq-simb" style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px"><option value="">sem símbolo</option>' +
        Object.keys(SimboloCamada.SIMBOLOS).map(k => '<option value="' + k + '"' + (k === this._ap.simbolo ? ' selected' : '') + '>' + SimboloCamada.SIMBOLOS[k][0] + '</option>').join('') + '</select></label></details></div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cq-ok">Consultar</button><button class="cdt-b" id="cq-limpar">Limpar</button></div>' +
      '<div id="cq-msg" class="cdt-nota"></div>';
    p.querySelector('.cdt-x').onclick = () => p.remove();
    const onde = p.querySelector('#cq-onde');
    onde.onchange = () => this._ondeMudou(); p.querySelector('#cq-camada').onchange = e => { this._camada = e.target.value; this._camadaMudou(); }; this._camadas();
    p.querySelector('#cq-mais').onclick = () => { this._lerConds(); this._conds.push({ campo: (this._campos[0] || {}).campo, operador: 'igual', valor: '' }); this._mostrarConds(); const l = p.querySelectorAll('#cq-conds [data-c=campo]'); if (l.length) l[l.length - 1].focus(); };
    p.querySelector('#cq-ap').onchange = () => { this._ap = { cor: p.querySelector('#cq-cor').value, simbolo: p.querySelector('#cq-simb').value, campo: p.querySelector('#cq-cpor').value }; if (this._res && this._res.base) { this._desenhar(true); this._resumo(); } };
    p.querySelector('#cq-marcar').onclick = () => this._marcar();
    p.querySelector('#cq-ok').onclick = () => this.consultar();
    p.querySelector('#cq-limpar').onclick = () => this.limpar();
    p.querySelectorAll('input').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') this.consultar(); }; });
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    if (this._res) this._resumo();
  },

  /** preenche a lista de camadas; sem a rota no servidor, ficam só os lotes */
  async _camadas() {
    const C = this._C(); let cs = [];
    try { const r = await fetch(C._API + '/api/pesquisas/' + C._ibge + '/bases', { headers: Auth.headers() }), j = await r.json(); if (r.ok && Array.isArray(j.camadas)) cs = j.camadas.map(c => (c.camada === 'cad:lotes' ? Object.assign(c, { rotulo: 'Lotes, por qualquer campo' }) : c)); } catch (_) {}
    const s = document.getElementById('cq-camada'); if (!s) return;
    this._bases = cs; const E = x => C.esc(x), g = n => { const l = cs.filter(c => c.grupo === n); return l.length ? '<optgroup label="' + E(n) + '">' + l.map(c => '<option value="' + E(c.camada) + '">' + E(c.rotulo || c.nome) + '</option>').join('') + '</optgroup>' : ''; };
    s.innerHTML = '<option value="">Lotes</option>' + [...new Set(cs.map(c => c.grupo))].map(g).join('');
    if (!cs.some(c => c.camada === this._camada)) this._camada = ''; s.value = this._camada; this._camadaMudou();
  },
  /** os filtros prontos (quadra, logradouro…) são dos lotes; as outras camadas, e os lotes por qualquer campo, têm as condições */
  async _camadaMudou() {
    const camada = this._camada, outra = !!camada; document.getElementById('cq-filtros').style.display = outra ? 'none' : ''; document.getElementById('cq-attr').style.display = outra ? '' : 'none'; this._ondeMudou();
    if (!outra || this._camposDe === camada) { if (outra) this._mostrarConds(); return; }
    this._campos = []; this._conds = []; this._ap.campo = ''; this._mostrarConds(); const C = this._C(); let j = null;
    try { const r = await fetch(C._API + '/api/pesquisas/' + C._ibge + '/campos?camada=' + encodeURIComponent(camada), { headers: Auth.headers() }); if (r.ok) j = await r.json(); } catch (_) {}
    if (this._camada !== camada || !j || !Array.isArray(j.campos)) return;
    this._camposDe = camada; this._campos = j.campos; this._operadores = j.operadores || Object.keys(this.OPER); this._mostrarConds();
  },
  _mostrarConds() {
    const cx = document.getElementById('cq-conds'), E = x => this._C().esc(x); if (!cx) return;
    const op = (v, t, s) => '<option value="' + E(v) + '"' + (v === s ? ' selected' : '') + '>' + E(t) + '</option>', st = 'style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px;font-size:12px;min-width:0"';
    cx.innerHTML = this._conds.map((c, i) => '<div data-cond="' + i + '" style="display:grid;grid-template-columns:1.3fr 1fr 1fr auto;gap:4px;margin:4px 0"><select data-c="campo" aria-label="Campo" ' + st + '>' + this._campos.map(f => op(f.campo, f.nome, c.campo)).join('') + '</select>' +
      '<select data-c="operador" aria-label="Comparação" ' + st + '>' + this._operadores.map(o => op(o, this.OPER[o] || o, c.operador)).join('') + '</select><input data-c="valor" type="text" maxlength="120" aria-label="Valor" value="' + E(c.valor) + '"' + (/^(vazio|preenchido)$/.test(c.operador) ? ' hidden' : '') + ' ' + st + '><button class="cdt-b" data-tira="' + i + '" title="Tirar a condição">×</button></div>').join('');
    document.getElementById('cq-liga-l').style.display = this._conds.length < 2 ? 'none' : ''; document.getElementById('cq-mais').disabled = !this._campos.length || this._conds.length >= 20;
    document.getElementById('cq-cpor').innerHTML = op('', 'uma cor só', this._ap.campo) + this._campos.map(f => op(f.nome, f.nome, this._ap.campo)).join('');
    cx.onchange = e => { this._lerConds(); if (e.target.dataset.c === 'operador') this._mostrarConds(); }; cx.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset.c === 'valor') this.consultar(); };
    cx.onclick = e => { const b = e.target.closest('[data-tira]'); if (b) { this._lerConds(); this._conds.splice(+b.dataset.tira, 1); this._mostrarConds(); } };
  },
  _lerConds() { document.querySelectorAll('#cq-conds [data-cond]').forEach(l => { const c = this._conds[+l.dataset.cond]; l.querySelectorAll('[data-c]').forEach(i => { c[i.dataset.c] = i.value; }); }); },
  _daFeicao() { const c = window.CamadasMunicipio && CamadasMunicipio._pf, g = c && c.l.toGeoJSON(10).geometry; return g ? { g, nome: 'da feição nº ' + c.l.feature.id + ' de ' + CamadasMunicipio._no[c.id].d.nome } : null; },
  _ondeMudou() {
    const v = document.getElementById('cq-onde').value, ent = document.getElementById('cq-ent'), alvo = document.getElementById('cq-alvo');
    ent.style.display = v === 'municipio' ? 'none' : '';
    document.getElementById('cq-marcar').style.display = v === 'ponto' ? '' : 'none'; document.getElementById('cq-raio-l').style.display = v === 'tela' ? 'none' : '';
    const C = this._C();
    alvo.textContent = v === 'ponto' ? (this._ponto ? 'Ponto marcado: ' + this._ponto.lat.toFixed(6) + ', ' + this._ponto.lng.toFixed(6) : 'Nenhum ponto marcado ainda.')
      : v === 'lote' ? (C._ficha ? 'Lote ' + (C._ficha.cod_lote || 'id ' + C._ficha.id) + ' (raio 0 = só o que encosta nele).' : 'Abra a ficha de um lote (clique nele no mapa).')
      : v === 'feicao' ? (f => (f ? 'Entorno ' + f.nome + '.' : 'Clique numa feição de uma camada do município, para abrir o painel dela.'))(this._daFeicao())
      : v === 'tela' ? 'O que toca a área do mapa na tela, na hora de consultar.'
      : v === 'desenho' ? (this._desenho() ? 'Desenho selecionado (raio 0 = só o que ele toca).' : 'Selecione uma feição em “Editar / desenhar”.') : '';
  },
  _desenho() {
    const E = window.EditorMapa; if (!E || !E._selecionadas) return null;
    const s = E._selecionadas(); if (!s.length) return null;
    const g = s[0].toGeoJSON(10); return g && g.geometry ? g.geometry : null;
  },
  _marcar() {
    const C = this._C(), m = this._map(), alvo = document.getElementById('cq-alvo');
    alvo.textContent = 'Clique no mapa para marcar o ponto…'; m.getContainer().style.cursor = 'crosshair';
    const pegar = ll => {
      m.off('click', noMapa); C._captura = null; m.getContainer().style.cursor = ''; setTimeout(() => m.closePopup(), 0);
      this._ponto = ll;
      if (this._marca) m.removeLayer(this._marca);
      this._marca = L.circleMarker(ll, { radius: 6, color: '#b23b00', weight: 2, fillColor: '#ffb300', fillOpacity: 1, interactive: false }).addTo(m);
      if (document.getElementById('cq-alvo')) this._ondeMudou();
    };
    const noMapa = e => pegar(e.latlng);
    C._captura = pegar;                 // clique sobre um lote: o CadastroMapa entrega o ponto aqui em vez de abrir a ficha
    m.once('click', noMapa);
  },

  _ler() {
    const v = id => (document.getElementById(id) || {}).value || '', onde = v('cq-onde'), C = this._C();
    const corpo = { geometria: true, limite: 2000 }, txt = [];
    if (onde !== 'municipio') {
      const raio = onde === 'tela' ? 0 : Number(String(v('cq-raio')).replace(',', '.'));
      if (!Number.isFinite(raio) || raio < 0 || raio > 5000) throw new Error('Informe o raio do entorno, de 0 a 5.000 m.');
      let g = null, nome = '';
      if (onde === 'ponto') { if (!this._ponto) throw new Error('Marque o ponto no mapa antes de consultar.'); if (!(raio > 0)) throw new Error('Para um ponto, o raio precisa ser maior que zero.');
        g = { type: 'Point', coordinates: [this._ponto.lng, this._ponto.lat] }; nome = 'do ponto ' + this._ponto.lat.toFixed(6) + ', ' + this._ponto.lng.toFixed(6); }
      if (onde === 'lote') { if (!C._ficha || !C._ficha.geometria) throw new Error('Abra a ficha de um lote antes de consultar.'); g = C._ficha.geometria; nome = 'do lote ' + (C._ficha.cod_lote || 'id ' + C._ficha.id); }
      if (onde === 'feicao') { const f = this._daFeicao(); if (!f) throw new Error('Abra o painel de uma feição antes de consultar.'); g = f.g; nome = f.nome; }
      if (onde === 'tela') { const b = this._map().getBounds(), [w, s, l, n] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; g = { type: 'Polygon', coordinates: [[[w, s], [l, s], [l, n], [w, n], [w, s]]] }; }
      if (onde === 'desenho') { g = this._desenho(); if (!g) throw new Error('Selecione uma feição do desenho antes de consultar.'); nome = 'do desenho selecionado'; }
      if (!/Polygon$/.test(g.type) && !(raio > 0)) throw new Error('Para ponto ou linha, o raio precisa ser maior que zero.');
      corpo.entorno = { geometry: g, raio }; this._alvoGeo = onde === 'tela' ? null : g;
      txt.push(onde === 'tela' ? 'na área da tela' : (raio > 0 ? 'a até ' + C.num(raio, 0) + ' m ' : 'encostando no contorno ') + nome);
    } else this._alvoGeo = null;
    if (this._camada) { const b = this._bases.find(c => c.camada === this._camada); this._lerConds(); const itens = this._conds.map(c => Object.assign({}, c, { valor: String(c.valor).trim() })), semValor = o => /^(vazio|preenchido)$/.test(o), liga = v('cq-liga') || 'e', nome = c => (this._campos.find(f => f.campo === c.campo) || {}).nome;
      const falta = itens.find(c => !semValor(c.operador) && !c.valor); if (falta) throw new Error('Escreva o valor da condição sobre “' + nome(falta) + '”.');
      if (itens.length) txt.push(itens.map(c => nome(c) + ' ' + this.OPER[c.operador] + (semValor(c.operador) ? '' : ' ' + c.valor)).join(liga === 'ou' ? ' ou ' : ' e '));
      return { base: b, corpo: { camada: b.camada, entorno: corpo.entorno, filtro: itens.length ? { op: liga, itens } : null }, criterios: b.nome + (txt.length ? ' ' + txt.join('; ') : ': a camada inteira') }; }
    if (v('cq-quadra').trim()) { corpo.quadra = v('cq-quadra').trim(); txt.push('quadra ' + corpo.quadra); }
    if (v('cq-rua').trim()) { corpo.logradouro = v('cq-rua').trim(); txt.push('a até 25 m do eixo de ' + corpo.logradouro); }
    if (v('cq-insc').trim()) { corpo.inscricao = v('cq-insc').trim(); txt.push('inscrição começando com ' + corpo.inscricao); }
    const nu = (id, rot) => { const t = v(id).trim(); if (!t) return null; const x = Number(t.replace(/\./g, '').replace(',', '.')); if (!Number.isFinite(x) || x < 0) throw new Error('Área ' + rot + ' inválida.'); return x; };
    const a = nu('cq-amin', 'mínima'), b = nu('cq-amax', 'máxima');
    if (a != null) { corpo.areaMin = a; txt.push('área a partir de ' + C.num(a, 2) + ' m²'); }
    if (b != null) { corpo.areaMax = b; txt.push('área até ' + C.num(b, 2) + ' m²'); }
    if (a != null && b != null && a > b) throw new Error('A área mínima é maior que a máxima.');
    if (!corpo.entorno && txt.length === 0) throw new Error('Escolha um entorno ou preencha pelo menos um filtro.');
    return { corpo, criterios: 'Lotes ' + txt.join('; ') };
  },

  async consultar() {
    const C = this._C(), msg = document.getElementById('cq-msg'), bt = document.getElementById('cq-ok');
    let q; try { q = this._ler(); } catch (e) { msg.textContent = e.message; msg.style.color = '#b23b00'; return; }
    msg.style.color = ''; msg.textContent = 'Consultando…'; bt.disabled = true;
    try {
      const r = q.base ? await this._procurar(q.corpo) : await C._enviar('POST', '/consulta/lotes', q.corpo);
      this._res = Object.assign(r, { base: q.base || null, corpo: q.corpo, criterios: q.criterios, em: new Date(), raio: q.corpo.entorno ? q.corpo.entorno.raio : null });
      if (q.base) r.itens.forEach(i => i.valores.forEach((v, n) => { i['v' + n] = v; }));
      this._desenhar(); this._resumo();
      if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'cadastro: ' + q.criterios.slice(0, 160));
    } catch (e) { msg.textContent = e.message; msg.style.color = '#b23b00'; }
    finally { bt.disabled = false; }
  },

  async _procurar(corpo) {
    const C = this._C(), r = await fetch(C._API + '/api/pesquisas/' + C._ibge + '/filtrar', { method: 'POST', headers: Auth.headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(corpo) });
    let j = null; try { j = await r.json(); } catch (_) {} if (!r.ok || !j || !Array.isArray(j.itens)) throw new Error((j && j.erro) || 'a consulta falhou (' + r.status + ')'); return j;
  },
  /** os lotes da última consulta: base do recadastramento e do Sinter; vazio quando a consulta foi de outra camada */
  lotes() { return this._res && (!this._res.base || this._res.base.camada === 'cad:lotes') ? this._res.itens : []; },
  /** abre a ficha ou o painel de um item do resultado */
  _abrirItem(id) {
    const r = this._res, C = this._C(), b = r.base; if (!b) return C.abrirLote(id);
    const k = b.camada.slice(4), i = r.itens.find(x => x.id === id);
    if (b.camada.startsWith('mun:')) return CamadasMunicipio.mostrarFeicao(+k, id);
    if (k === 'lotes') return C.abrirLote(id);
    if (k === 'edificacoes') return EdificacoesCadastro.abrir(id);
    if (TerritoriosCadastro._def(k)) return TerritoriosCadastro.abrirEntidade(k, id);
    L.popup().setLatLng([i.lat, i.lon]).setContent('<b>' + C.esc(b.nome) + '</b>' + r.campos.map((c, n) => (i.valores[n] == null || i.valores[n] === '' ? '' : '<br>' + C.esc(c) + ': ' + C.esc(i.valores[n]))).join('')).openOn(this._map());
  },

  /** a cor de cada valor do campo escolhido: as oito primeiras, dos valores que mais aparecem; o resto fica em cinza. nulo: uma cor só */
  _porCampo() {
    const r = this._res, n = r.base && this._ap.campo ? r.campos.indexOf(this._ap.campo) : -1; if (n < 0) return null;
    const conta = new Map(); r.itens.forEach(i => { const v = i.valores[n] == null || i.valores[n] === '' ? 'sem valor' : String(i.valores[n]); conta.set(v, (conta.get(v) || 0) + 1); });
    const ord = [...conta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR', { numeric: true })), cores = new Map(ord.slice(0, this.CORES.length).map((x, i) => [x[0], this.CORES[i]])), resto = ord.slice(this.CORES.length);
    return { de: i => cores.get(i.valores[n] == null || i.valores[n] === '' ? 'sem valor' : String(i.valores[n])) || this.OUTRA, legenda: ord.slice(0, this.CORES.length).map(x => [cores.get(x[0]), x[0], x[1]]).concat(resto.length ? [[this.OUTRA, 'outros ' + resto.length + ' valores', resto.reduce((a, x) => a + x[1], 0)]] : []) };
  },
  _escura(h) { const n = parseInt(h.slice(1), 16), e = d => Math.round(((n >> d) & 255) * 0.55); return '#' + [16, 8, 0].map(d => e(d).toString(16).padStart(2, '0')).join(''); },
  /** fica: redesenha sem mover o mapa */
  _desenhar(fica) {
    const m = this._map(), r = this._res, C = this._C(), porCampo = this._porCampo(), itens = new Map(r.itens.map(i => [i.id, i]));
    const estilo = id => { if (!r.base) return this.ESTILO; const c = porCampo ? porCampo.de(itens.get(id)) : this._ap.cor; return { color: this._escura(c), weight: 2, fillColor: c, fillOpacity: 0.45 }; }, simbolo = r.base && this._ap.simbolo;
    if (this._cam) m.removeLayer(this._cam);
    const g = L.featureGroup();
    L.geoJSON({ type: 'FeatureCollection', features: r.itens.map(i => ({ type: 'Feature', properties: { id: i.id }, geometry: i.geometria })) },
      { style: f => (/Line/.test(f.geometry.type) && r.base ? Object.assign(estilo(f.properties.id), { color: estilo(f.properties.id).fillColor, weight: 4 }) : estilo(f.properties.id)), onEachFeature: (f, l) => l.on('click', e => { L.DomEvent.stopPropagation(e); this._abrirItem(f.properties.id); }), pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ radius: simbolo ? 9 : 7, simbolo: simbolo || null }, estilo(f.properties.id), simbolo ? { fillOpacity: 0.9 } : null)) }).addTo(g);
    if (simbolo) r.itens.forEach(i => { if (!/Point/.test(i.geometria.type)) L.circleMarker([i.lat, i.lon], Object.assign(estilo(i.id), { radius: 9, simbolo, fillOpacity: 0.95, interactive: false })).addTo(g); });
    if (this._alvoGeo) {
      if (this._alvoGeo.type === 'Point' && r.raio > 0) L.circle([this._alvoGeo.coordinates[1], this._alvoGeo.coordinates[0]], { radius: r.raio, color: '#b23b00', weight: 2, dashArray: '6 5', fill: false, interactive: false }).addTo(g);
      else L.geoJSON(this._alvoGeo, { style: { color: '#b23b00', weight: 2.5, dashArray: '6 5', fill: false }, interactive: false, pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 5, color: '#b23b00' }) }).addTo(g);
    }
    this._cam = g.addTo(m);
    if (r.itens.length && !fica) { try { m.fitBounds(g.getBounds().pad(0.15), { maxZoom: 19 }); } catch (e) {} }
  },

  _resumo() {
    const r = this._res, C = this._C(), msg = document.getElementById('cq-msg'), pc = r && this._porCampo(); if (!msg || !r) return;
    msg.style.color = '';
    msg.innerHTML = '<b>' + C.num(r.total, 0) + (r.base ? (r.total === 1 ? ' feição' : ' feições') + '</b> de ' + C.esc(r.base.nome) : (r.total === 1 ? ' lote' : ' lotes') + '</b> · área somada ' + C.num(r.area_total_m2, 2) + ' m²') +
      (r.truncado ? '<br><span style="color:#b23b00">Há mais ' + (r.base ? 'feições' : 'lotes') + ' do que o limite de ' + C.num(r.limite, 0) + ': ' + (r.base ? 'o mapa e a tabela mostram ' + C.num(r.itens.length, 0) + '; a planilha, o CSV e o XML saem completos.' : 'restrinja a consulta para ver todos.') + '</span>' : '') +
      (pc ? '<div id="cq-leg">' + pc.legenda.map(l => '<div><i style="display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:5px;background:' + l[0] + '"></i>' + C.esc(l[1]) + ' <span class="cdt-cinza">(' + C.num(l[2], 0) + ')</span></div>').join('') + '</div>' : '') +
      (r.total ? '<div class="cdt-acoes" style="margin-top:6px"><button class="cdt-b cdt-pri" id="cq-tab">Ver tabela e exportar</button>' +
        '<button class="cdt-b" id="cq-rec" hidden title="Cria um plano de trabalho de recadastramento com estes lotes (administrador)">🧭 Plano de recadastramento</button>' +
        '<button class="cdt-b" id="cq-cib" hidden title="Confere estes lotes pelas regras do Sinter, gera o arquivo ou envia as unidades e grava o CIB devolvido (administrador)">🏛 SINTER / CIB</button></div>' : '');
    const b = msg.querySelector('#cq-tab'); if (b) b.onclick = () => this.tabela();
    const rb = msg.querySelector('#cq-rec');      // F142: o administrador cria o plano de trabalho com os lotes da consulta
    if (rb && this.lotes().length && window.Recadastramento) { C._admin().then(a => { rb.hidden = !a; }); rb.onclick = () => Recadastramento.abrir({ novo: r.itens.map(i => i.id) }); }
    const cb = msg.querySelector('#cq-cib');      // F140: o administrador confere e envia ao Sinter os lotes da consulta
    if (cb && this.lotes().length && window.SinterCib) { C._admin().then(a => { cb.hidden = !a; }); cb.onclick = () => SinterCib.abrirJanela({ ids: r.itens.map(i => i.id) }); }
  },

  limpar() {
    const m = this._map();
    if (this._cam) { m.removeLayer(this._cam); this._cam = null; }
    if (this._marca) { m.removeLayer(this._marca); this._marca = null; }
    this._res = null; this._ponto = null; this._alvoGeo = null; this._conds = []; if (document.getElementById('cq-conds')) this._mostrarConds();
    const p = document.getElementById('cq-painel');
    if (p) { p.querySelectorAll('input[type=text]').forEach(i => { i.value = ''; }); document.getElementById('cq-msg').textContent = ''; this._ondeMudou(); }
  },

  /* ── tabela e exportação ───────────────────────────────────────────────── */
  _colunas() {
    const C = this._C(), ent = this._res.raio != null;
    if (this._res.base) return this._res.campos.map((t, i) => ({ k: 'v' + i, t })).concat(ent ? [{ k: 'distancia_m', t: 'Distância (m)', n: 2 }] : [], [{ k: 'lat', t: 'Latitude', n: 7 }, { k: 'lon', t: 'Longitude', n: 7 }, { k: 'id', t: 'Id' }]);
    const cols = [
      { k: 'quadra', t: 'Quadra' }, { k: 'cod_lote', t: 'Lote' }, { k: 'inscricao', t: 'Inscrição imobiliária' },
      { k: 'area_m2', t: 'Área (m²)', n: 2 }, { k: 'perimetro_m', t: 'Perímetro (m)', n: 2 }];
    if (ent) cols.push({ k: 'distancia_m', t: 'Distância (m)', n: 2 });
    cols.push({ k: 'lat', t: 'Latitude', n: 7 }, { k: 'lon', t: 'Longitude', n: 7 }, { k: 'id', t: 'Id' });
    return cols;
  },
  _cabecalho() {
    const r = this._res, mun = (window.SGA && SGA.config && (SGA.config.nome || SGA.config.municipio)) || ('município ' + this._C()._ibge);
    const oque = r.base ? 'feições' : 'lotes';
    return { titulo: (r.base ? 'Relação de feições — ' + r.base.nome : 'Relação de lotes do cadastro') + ' — ' + mun, criterios: r.criterios,
             rodape: C_num(r.total, 0) + ' ' + (r.total !== 1 ? oque : r.base ? 'feição' : 'lote') + (r.base ? '' : ' · área somada ' + C_num(r.area_total_m2, 2) + ' m²') + ' · medidas no plano UTM, SIRGAS 2000, fuso ' + r.src.fuso +
                     ' (EPSG:' + r.src.epsg + ') · gerado em ' + r.em.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) +
                     (r.truncado ? ' · resultado limitado a ' + C_num(r.itens.length, 0) + ' ' + oque : '') };
  },
  _htmlTabela() {
    const r = this._res, C = this._C(), E = x => C.esc(x), cols = this._colunas(), cab = this._cabecalho();
    return '<div class="doc"><h1 style="font-size:15px;margin:0 0 4px">' + E(cab.titulo) + '</h1><p style="margin:0 0 8px">' + E(cab.criterios) + '</p>' +
      '<table class="v"><thead><tr><th>Nº</th>' + cols.map(c => '<th>' + E(c.t) + '</th>').join('') + '</tr></thead><tbody>' +
      r.itens.map((i, n) => '<tr data-id="' + i.id + '"><td>' + (n + 1) + '</td>' + cols.map(c => '<td' + (c.n != null ? ' style="text-align:right"' : '') + '>' +
        (i[c.k] == null ? '—' : c.n != null ? C.num(i[c.k], c.n) : E(i[c.k])) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table><p style="margin:8px 0 0;font-size:11px;color:#444">' + E(cab.rodape) + '</p></div>';
  },
  tabela() {
    const C = this._C(); if (!this._res) return;
    let d = document.getElementById('cq-modal');
    if (!d) { d = document.createElement('div'); d.id = 'cq-modal'; d.className = 'cdt-modal'; document.body.appendChild(d); }
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Resultado da consulta</b>' +
      '<button class="cdt-b" data-f="xlsx">⬇ XLSX</button><button class="cdt-b" data-f="csv">⬇ CSV</button><button class="cdt-b" data-f="xml">⬇ XML</button>' +
      '<button class="cdt-b cdt-pri" data-f="pdf">🖨 Imprimir / salvar em PDF</button><span style="flex:1"></span><button class="cdt-b" id="cq-fechar">Fechar</button></div>' +
      '<div class="cdt-folha" id="cq-folha"><style>' + C._cssDoc() + '#cq-folha tbody tr{cursor:pointer}#cq-folha tbody tr:hover{background:#eef6f1}</style>' + this._htmlTabela() + '</div></div>';
    d.querySelector('#cq-fechar').onclick = () => d.remove();
    d.querySelectorAll('[data-f]').forEach(b => { b.onclick = () => this.exportar(b.dataset.f).catch(e => window.alert('Não foi possível exportar: ' + e.message)); });
    d.querySelectorAll('tbody tr').forEach(tr => { tr.onclick = () => { d.remove(); const i = this._res.itens.find(x => x.id === +tr.dataset.id); if (i) this._map().setView([i.lat, i.lon], Math.max(this._map().getZoom(), 18), { animate: false }); this._abrirItem(+tr.dataset.id); }; });
  },
  _baixar(blob, ext) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = (this._res.base ? 'feicoes' : 'lotes') + '_consulta_' + this._res.em.toISOString().slice(0, 16).replace(/[-:T]/g, '') + ext;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },
  /** a consulta inteira, sem a geometria, quando o mapa e a tabela só mostram o começo dela */
  async _completa(f) {
    const r = this._res; if (!r.base || !r.truncado) return r;
    if (f === 'pdf' && r.total > this.MAX_PDF) { if (!window.confirm('São ' + C_num(r.total, 0) + ' linhas: em PDF saem só as ' + C_num(r.itens.length, 0) + ' da tela. Para a relação inteira, use XLSX, CSV ou XML. Imprimir assim mesmo?')) return null; return r; }
    const t = await this._procurar(Object.assign({ geometria: false }, r.corpo)); t.itens.forEach(i => i.valores.forEach((v, n) => { i['v' + n] = v; }));
    return Object.assign({}, r, t);
  },
  async exportar(f) {
    const tela = this._res, r = await this._completa(f); if (!r) return;
    this._res = r; try { return await this._exportar(f, r); } finally { this._res = tela; }
  },
  async _exportar(f, r) {
    const C = this._C(), cols = this._colunas(), cab = this._cabecalho();
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'consulta de ' + (r.base ? r.base.nome.slice(0, 60) : 'lotes') + ' em ' + f.toUpperCase() + ' (' + r.total + ')');
    if (f === 'csv') {
      const cel = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const linhas = [cols.map(c => cel(c.t)).join(';')].concat(r.itens.map(i => cols.map(c => (i[c.k] == null ? '' : c.n != null ? Number(i[c.k]).toFixed(c.n).replace('.', ',') : cel(i[c.k]))).join(';')));
      return this._baixar(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }), '.csv');
    }
    if (f === 'xml') {
      const X = s => String(s == null ? '' : s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
      const raiz = r.base ? 'consulta_feicoes' : 'consulta_lotes', um = r.base ? 'feicao' : 'lote';
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<' + raiz + ' municipio_ibge="' + X(C._ibge) + '" gerado_em="' + r.em.toISOString() + '" total="' + r.total + (r.base ? '" camada="' + X(r.base.nome) : '" area_total_m2="' + r.area_total_m2.toFixed(2)) +
        '" datum="SIRGAS 2000" epsg_medidas="' + r.src.epsg + '">\n  <criterios>' + X(r.criterios) + '</criterios>\n' +
        r.itens.map(i => '  <' + um + ' id="' + i.id + '">' + cols.filter(c => c.k !== 'id').map(c => (/^v\d+$/.test(c.k) ? '<campo nome="' + X(c.t) + '">' : '<' + c.k + '>') + (i[c.k] == null ? '' : c.n != null ? Number(i[c.k]).toFixed(c.n) : X(i[c.k])) + (/^v\d+$/.test(c.k) ? '</campo>' : '</' + c.k + '>')).join('') + '</' + um + '>').join('\n') +
        '\n</' + raiz + '>\n';
      return this._baixar(new Blob([xml], { type: 'application/xml;charset=utf-8' }), '.xml');
    }
    if (f === 'xlsx') {
      await window.CamadasMapa._script('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'XLSX');
      const aoa = [[cab.titulo], [cab.criterios], [], cols.map(c => c.t)].concat(r.itens.map(i => cols.map(c => (i[c.k] == null ? '' : c.n != null ? Number(Number(i[c.k]).toFixed(c.n)) : i[c.k])))).concat([[], [cab.rodape]]);
      const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new();
      ws['!cols'] = cols.map(c => ({ wch: Math.max(12, c.t.length + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, r.base ? 'Feições' : 'Lotes');
      return this._baixar(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), '.xlsx');
    }
    // PDF: pela impressão do navegador
    const antigo = document.getElementById('cq-print'); if (antigo) antigo.remove();
    const fr = document.createElement('iframe'); fr.id = 'cq-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open();
    doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + C.esc(cab.titulo) + '</title><style>@page{size:A4 landscape;margin:12mm}body{margin:0}thead{display:table-header-group}tr{page-break-inside:avoid}' +
      C._cssDoc() + '</style></head><body>' + this._htmlTabela() + '</body></html>');
    doc.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
  },
};
function C_num(v, c) { return window.CadastroMapa.num(v, c); }
window.ConsultaCadastro = ConsultaCadastro;

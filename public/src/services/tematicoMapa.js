/* SGA — mapa temático por classes
 *
 * Pinta uma camada vetorial do mapa conforme um atributo, por quantis, intervalos iguais ou valores únicos,
 * com legenda. Vale para qualquer camada do painel "Camadas e estilos" que esteja carregada: cadastro (lotes,
 * quadras, eixos), camadas importadas, camadas do IBGE e o desenho.
 * Além dos atributos da camada, oferece a área (polígonos) e o comprimento (linhas), calculados no navegador
 * com o Turf (medida geodésica aproximada: serve para classificar, não substitui a área do memorial).
 * Os temas podem ser salvos, reaplicados, editados e excluídos. Qualquer usuário guarda temas no próprio navegador;
 * o administrador também grava "temas do município" no servidor, que valem para todos os usuários e podem ser
 * ativados, desativados e excluídos (rota /api/temas; sem ela habilitada, a tela segue só com os temas do navegador).
 */
const TematicoMapa = {
  _temas: {},            // id da camada → tema aplicado (classes, calor ou agrupamento)
  _dens: {},             // id da camada → camada de calor/agrupamento no mapa
  TIPOS: { classes: 'Classes (cores por atributo)', gradiente: 'Gradiente contínuo', superficie: 'Superfície interpolada (IDW)', cartograma: 'Cartograma (círculos ou pizzas)', calor: 'Mapa de calor (densidade)', agrupamento: 'Agrupamento por proximidade' },
  RAMPAS: {
    'Amarelo → vermelho': ['#ffffb2', '#fecc5c', '#fd8d3c', '#f03b20', '#bd0026'],
    'Azuis':              ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c'],
    'Verdes':             ['#edf8e9', '#bae4b3', '#74c476', '#31a354', '#006d2c'],
    'Roxo → amarelo':     ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
    'Vermelho ↔ azul':    ['#b2182b', '#ef8a62', '#f7f7f7', '#67a9cf', '#2166ac'],
  },
  QUALI: ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#7f7f7f', '#aec7e8', '#ffbb78'],
  SEM_VALOR: '#d9d9d9', MAX_UNICOS: 12,
  METODOS: { quantis: 'Quantis (mesma quantidade por classe)', iguais: 'Intervalos iguais', definidos: 'Intervalos definidos por você', unicos: 'Valores únicos' },

  _C() { return window.CadastroMapa; },
  _map() { return window.CamadasMapa && CamadasMapa._map; },
  _ibge() { return (window.SGA && SGA.config && SGA.config.codIBGE) || 'geral'; },
  _camadas() { return CamadasMapa.lista().filter(c => c.camada && c.camada.getLayers && c.camada.getLayers().length); },
  _por(id) { return CamadasMapa.lista().find(c => c.id === id); },

  /* ── valores e classes ─────────────────────────────────────────────────── */
  _tipoGeom(c) { let t = ''; c.camada.eachLayer(l => { if (!t && l.feature && l.feature.geometry) t = l.feature.geometry.type; }); return /Point/.test(t) ? 'ponto' : /Line/.test(t) ? 'linha' : 'poligono'; },
  campos(c) {
    const nomes = new Set(); let n = 0;
    c.camada.eachLayer(l => { if (n++ < 300 && l.feature && l.feature.properties) Object.keys(l.feature.properties).forEach(k => nomes.add(k)); });
    const out = [...nomes].filter(k => !/^_/.test(k)).sort().map(k => ({ k, t: k }));
    const g = this._tipoGeom(c);
    if (g === 'poligono') out.unshift({ k: '__area', t: 'Área (m², aproximada)' });
    if (g === 'linha') out.unshift({ k: '__comp', t: 'Comprimento (m, aproximado)' });
    return out;
  },
  _valor(l, campo) {
    const f = l.feature; if (!f) return null;
    if (campo === '__area') { try { return window.turf.area(f); } catch (e) { return null; } }
    if (campo === '__comp') { try { return window.turf.length(f, { units: 'kilometers' }) * 1000; } catch (e) { return null; } }
    const v = (f.properties || {})[campo];
    return v == null || v === '' ? null : v;
  },
  _numero(v) { if (typeof v === 'number') return Number.isFinite(v) ? v : null; const x = Number(String(v).trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(x) && String(v).trim() !== '' ? x : null; },
  _rampa(nome, n) {                                   // n cores interpoladas entre as paradas da rampa
    const p = this.RAMPAS[nome] || this.RAMPAS['Amarelo → vermelho'], hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    if (n === 1) return [p[Math.floor(p.length / 2)]];
    return Array.from({ length: n }, (_, i) => { const t = i / (n - 1) * (p.length - 1), a = Math.floor(t), b = Math.min(p.length - 1, a + 1), f = t - a, A = hex(p[a]), B = hex(p[b]);
      return '#' + A.map((x, k) => Math.round(x + (B[k] - x) * f).toString(16).padStart(2, '0')).join(''); });
  },
  /** monta o tema a partir das feições carregadas; devolve { ...opcoes, tipo, classes } ou lança Error com o motivo */
  classificar(c, op) {
    const vals = []; c.camada.eachLayer(l => { const v = this._valor(l, op.campo); if (v != null) vals.push(v); });
    if (!vals.length) throw new Error('Nenhuma feição carregada tem valor nesse atributo.');
    const nums = vals.map(v => this._numero(v)), numerico = nums.filter(x => x != null).length >= vals.length * 0.9;
    let metodo = op.metodo; if (!numerico) metodo = 'unicos';
    const tema = { id: c.id, camadaNome: c.nome, campo: op.campo, campoNome: op.campoNome || op.campo, metodo, n: op.n, rampa: op.rampa, geom: this._tipoGeom(c), tipo: metodo === 'unicos' ? 'unicos' : 'faixas', classes: [] };
    if (metodo === 'unicos') {
      const freq = new Map(); vals.forEach(v => { const k = String(v); freq.set(k, (freq.get(k) || 0) + 1); });
      const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, this.MAX_UNICOS).map(e => e[0]).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
      tema.classes = top.map((v, i) => ({ valor: v, cor: this.QUALI[i % this.QUALI.length], rotulo: v }));
      tema.outros = freq.size > top.length;
      return tema;
    }
    const s = nums.filter(x => x != null).sort((a, b) => a - b), min = s[0], max = s[s.length - 1], n = Math.max(2, Math.min(9, op.n | 0));
    let cortes = [];
    if (metodo === 'definidos') { tema.cortes = op.cortes; cortes = op.cortes.filter(x => x > min && x < max).concat([max]); }
    else if (metodo === 'iguais') cortes = Array.from({ length: n }, (_, i) => min + (max - min) * (i + 1) / n);
    else cortes = Array.from({ length: n }, (_, i) => s[Math.min(s.length - 1, Math.ceil(s.length * (i + 1) / n) - 1)]);
    cortes[cortes.length - 1] = max;
    cortes = cortes.filter((v, i) => i === 0 || v > cortes[i - 1]);                     // cortes repetidos (muitos valores iguais) viram menos classes
    if (max === min) cortes = [max];
    const cores = this._rampa(op.rampa, cortes.length), casas = max - min >= 100 ? 0 : max - min >= 1 ? 2 : 4, N = v => this._C().num(v, casas);
    tema.classes = cortes.map((mx, i) => ({ min: i === 0 ? min : cortes[i - 1], max: mx, cor: cores[i], rotulo: (i === 0 ? N(min) : '> ' + N(cortes[i - 1])) + ' a ' + N(mx) }));
    return tema;
  },
  _classe(tema, v) {
    if (v == null) return -1;
    if (tema.tipo === 'unicos') return tema.classes.findIndex(k => k.valor === String(v));
    const x = this._numero(v); if (x == null) return -1;
    for (let i = 0; i < tema.classes.length; i++) if (x <= tema.classes[i].max + 1e-9) return x < tema.classes[0].min - 1e-9 ? -1 : i;
    return -1;                                                                           // acima do maior corte (feição carregada depois): sem classe
  },

  /* ── aplicar no mapa ───────────────────────────────────────────────────── */
  _pintar(tema) {
    const c = this._por(tema.id); if (!c || !c.camada) return false;
    const g = this._tipoGeom(c), cont = tema.classes.map(() => 0); let sem = 0; tema.geom = g;
    if (tema.estilo && tema.estilo.herdar) this._despintar(tema.id);          // o tema muda só a cor do estilo que a camada tem
    c.camada.eachLayer(l => {
      const i = this._classe(tema, this._valor(l, tema.campo));
      if (i >= 0) cont[i]++; else sem++;
      if (!l.setStyle) return;
      if (l.setRadius && !l._tmRaio) l._tmRaio = l._radius;          // o resetStyle do Leaflet não devolve o raio
      l.setStyle(this._opcoesClasse(tema, tema.classes[i], g));
    });
    tema.classes.forEach((k, i) => { k.qtd = cont[i]; }); tema.semClasse = sem;
    return true;
  },
  aplicar(tema) {
    const antes = this._temas[tema.id];
    const pinta = t => ['classes', 'gradiente'].includes(t.modo || 'classes');
    if (antes && pinta(antes) && !pinta(tema)) this._despintar(tema.id);     // o tema novo não pinta as feições: a camada volta à cor normal
    this._tirarDens(tema.id); this._temas[tema.id] = tema;
    if (tema.modo === 'calor' || tema.modo === 'agrupamento') return this._densidade(tema).then(() => { this._legenda(); return true; });
    if (tema.modo === 'superficie' || tema.modo === 'cartograma') { this._imagem(tema); this._legenda(); return true; }
    const ok = tema.modo === 'gradiente' ? this._pintarGradiente(tema) : this._pintar(tema); this._legenda(); return ok;
  },
  /** chamado quando uma camada recarrega as feições (o cadastro recarrega ao arrastar o mapa) */
  reaplicar(id) { const t = this._temas[id]; if (!t) return; if (t.modo === 'calor') this._densidade(t).then(() => this._legenda()); else if (t.modo === 'superficie' || t.modo === 'cartograma') { if (this._dens[id]) this._dens[id].des(); } else if (t.modo === 'gradiente') { this._pintarGradiente(t); this._legenda(); } else if (t.modo !== 'agrupamento') { this._pintar(t); this._legenda(); } },

  /* ── calor e agrupamento: usam o ponto central de cada feição carregada ── */
  _centros(c) {
    const out = []; if (!c || !c.camada) return out;
    c.camada.eachLayer(l => { let ll = null; if (l.getLatLng) ll = l.getLatLng(); else if (l.getBounds) { const b = l.getBounds(); if (b.isValid()) ll = b.getCenter(); } if (ll) out.push(ll); });
    return out;
  },
  _tirarDens(id) { const d = this._dens[id]; if (!d) return; if (d.parar) d.parar(); const m = this._map(); if (m && d.camada) m.removeLayer(d.camada); delete this._dens[id]; },
  async _densidade(tema) {
    const m = this._map(), c = this._por(tema.id); this._tirarDens(tema.id);
    if (!c || !c.camada) return;
    if (tema.modo === 'calor') {
      if (!L.heatLayer) await CamadasMapa._script('https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js', '__leafletHeat');
      if (!L.heatLayer) throw new Error('Não foi possível carregar o componente do mapa de calor.');
      if (this._temas[tema.id] !== tema) return;                                    // trocaram o tema enquanto o componente carregava
      const { pts, fora } = this._pontosCalor(c, tema); tema.qtd = pts.length; tema.fora = fora;
      const h = L.heatLayer(pts, { radius: tema.raio, blur: Math.round(tema.raio * 0.8), max: 10 / tema.intensidade, maxZoom: 12, minOpacity: 0.25 }).addTo(m);
      if (h._canvas) h._canvas.style.opacity = String(tema.opacidade);
      this._dens[tema.id] = { camada: h };
      return;
    }
    const g = L.layerGroup().addTo(m);
    const des = () => {
      g.clearLayers(); const z = m.getZoom(), cel = tema.celula, grupos = new Map(), pts = this._centros(this._por(tema.id));
      if (tema.distancia) this._gruposPorDistancia(pts, tema.distancia).forEach((g, i) => { const p = m.project(g.ll, z); grupos.set(i, { n: g.n, x: p.x * g.n, y: p.y * g.n }); });
      else pts.forEach(ll => { const p = m.project(ll, z), k = Math.floor(p.x / cel) + ':' + Math.floor(p.y / cel); let o = grupos.get(k); if (!o) grupos.set(k, o = { n: 0, x: 0, y: 0 }); o.n++; o.x += p.x; o.y += p.y; });
      let nMax = 1; grupos.forEach(o => { if (o.n > nMax) nMax = o.n; });
      // com o diâmetro do maior grupo escolhido, a área do círculo acompanha a quantidade (nunca menor que 18 px, para caber o número)
      grupos.forEach(o => { const ll = m.unproject([o.x / o.n, o.y / o.n], z), d = Math.round(tema.diametro ? Math.max(18, tema.diametro * Math.sqrt(o.n / nMax)) : Math.min(60, 24 + 6 * Math.log2(o.n)));
        L.marker(ll, { keyboard: false, icon: L.divIcon({ className: 'tm-grupo', iconSize: [d, d],
          html: '<div style="width:' + d + 'px;height:' + d + 'px;border-radius:50%;background:rgba(13,71,161,.82);border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45);color:#fff;font:700 12px/' + (d - 4) + 'px system-ui,Arial;text-align:center">' + o.n + '</div>' }) })
          .on('click', () => m.setView(ll, Math.min(m.getMaxZoom() || 19, z + 2))).addTo(g); });
      tema.qtd = pts.length; tema.grupos = grupos.size; this._legenda();
    };
    m.on('zoomend moveend', des); des();
    this._dens[tema.id] = { camada: g, parar: () => m.off('zoomend moveend', des) };
  },
  _despintar(id) {
    const c = this._por(id); if (!c || !c.camada) return;
    c.camada.eachLayer(l => { try { if (l._tmRaio) { l.setRadius(l._tmRaio); delete l._tmRaio; } if (c.camada.resetStyle) c.camada.resetStyle(l); } catch (e) {} });
    if (CamadasMapa._est && CamadasMapa._est[id]) CamadasMapa._aplicarEstilo(id);       // volta o estilo que a pessoa tinha escolhido no painel de camadas
  },
  remover(id) { this._tirarDens(id); delete this._temas[id]; this._despintar(id); this._legenda(); },
  _legenda() {
    const E = x => this._C().esc(x), ids = Object.keys(this._temas);
    let d = document.getElementById('tm-legenda');
    if (!ids.length) { if (d) d.remove(); return; }
    if (!d) { d = document.createElement('div'); d.id = 'tm-legenda'; (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(d);
      d.style.cssText = 'position:absolute;right:10px;bottom:66px;z-index:1050;background:rgba(255,255,255,.96);color:#222;border:1px solid #bbb;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.3);padding:7px 9px;font:11px/1.35 system-ui,Arial,sans-serif;max-width:260px;max-height:46%;overflow:auto'; }
    d.innerHTML = ids.map(id => { const t = this._temas[id];
      if (['gradiente', 'superficie', 'cartograma'].includes(t.modo)) return '<div class="tm-bloco" data-id="' + E(id) + '">' + this._legendaContinuo(t) + '</div>';
      if (t.modo === 'calor' || t.modo === 'agrupamento') return '<div class="tm-bloco" data-id="' + E(id) + '"><b>' + E(t.camadaNome) + '</b><br><span style="color:#555">' +
        (t.modo === 'calor' ? 'mapa de calor · raio ' + t.raio + ' px · intensidade ' + t.intensidade + ' · opacidade ' + Math.round(t.opacidade * 100) + '%' + (t.peso ? ' · peso: ' + E(t.pesoNome || t.peso) : '') + (t.condicoes && t.condicoes.length ? ' · só ' + E(this._textoCondicoes(t.condicoes)) : '') +
            '</span><div style="height:10px;margin:4px 0 2px;border:1px solid #777;background:linear-gradient(90deg,blue,cyan,lime,yellow,red)"></div><div style="display:flex;justify-content:space-between;color:#555"><span>menos</span><span>mais ' + (t.peso ? 'peso' : 'feições') + ' por área</span></div>'
          : 'agrupamento por proximidade · ' + (t.distancia ? 'centros a pelo menos ' + this._C().num(t.distancia, 0) + ' m' : 'grupos de até ' + t.celula + ' px') + '</span><div style="margin-top:3px">' + (t.grupos || 0) + (t.grupos === 1 ? ' grupo' : ' grupos') + ' na tela; clique num grupo para aproximar</div>') +
        '<div style="color:#777;margin-top:2px">' + (t.qtd || 0) + ' feições carregadas na tela (ponto central de cada uma)' + (t.fora ? '; ' + t.fora + ' de fora' : '') + '</div></div>';
      return '<div class="tm-bloco" data-id="' + E(id) + '"><b>' + E(t.camadaNome) + '</b><br><span style="color:#555">' + E(t.campoNome) + ' · ' + E((this.METODOS[t.metodo] || '').split(' (')[0].toLowerCase()) + '</span>' +
        t.classes.map(k => '<div style="display:flex;gap:6px;align-items:center;margin-top:2px">' + this._amostra(t, k) + '<span>' + E(k.rotulo) +
          ' <span style="color:#777">(' + (k.qtd || 0) + ')</span></span></div>').join('') +
        (t.semClasse ? '<div style="display:flex;gap:6px;align-items:center;margin-top:2px">' + this._amostra(t) + '<span>' +
          (t.tipo === 'unicos' && t.outros ? 'outros valores ou sem valor' : 'sem valor ou fora das classes') + ' <span style="color:#777">(' + t.semClasse + ')</span></span></div>' : '') +
        '<div style="color:#777;margin-top:2px">contagem das feições carregadas na tela</div></div>'; }).join('<hr style="border:0;border-top:1px solid #ddd;margin:6px 0">');
  },

  /* ── temas salvos (neste navegador, por município) ─────────────────────── */
  _chave() { return 'sga_temas_' + this._ibge(); },
  salvos() { try { return JSON.parse(localStorage.getItem(this._chave()) || '[]'); } catch (e) { return []; } },
  _gravar(lista) { try { localStorage.setItem(this._chave(), JSON.stringify(lista)); return true; } catch (e) { return false; } },
  salvar(nome, tema) {
    nome = String(nome || '').trim().slice(0, 60); if (!nome) throw new Error('Dê um nome ao tema.');
    const lista = this.salvos().filter(t => t.nome !== nome), limpo = JSON.parse(JSON.stringify(tema));
    (limpo.classes || []).forEach(k => { delete k.qtd; }); delete limpo.semClasse; delete limpo.fora; delete limpo.qtd; delete limpo.grupos;
    lista.push(Object.assign(limpo, { nome, salvoEm: new Date().toISOString() }));
    if (!this._gravar(lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))) throw new Error('O navegador não permitiu guardar o tema.');
  },
  excluir(nome) { this._gravar(this.salvos().filter(t => t.nome !== nome)); },
  /** aplica um tema salvo; a camada é reconhecida pelo id ou, se mudou (camada importada de novo), pelo nome */
  aplicarSalvo(nome) {
    const t = this.salvos().find(x => x.nome === nome); if (!t) throw new Error('Tema não encontrado.');
    return this._aplicarDef(t);
  },
  _aplicarDef(t) {
    const cs = this._camadas(), c = cs.find(x => x.id === t.id) || cs.find(x => x.nome === t.camadaNome);
    if (!c) throw new Error('A camada “' + t.camadaNome + '” não está carregada: ligue-a (e aproxime o mapa, se for do cadastro) e aplique de novo.');
    const tema = JSON.parse(JSON.stringify(t)); tema.id = c.id; tema.camadaNome = c.nome;
    Promise.resolve(this.aplicar(tema)).catch(() => {}); return tema;
  },

  /* ── temas do município (no servidor: valem para todos os usuários) ───── */
  _srv: null,                                  // última leitura: { habilitado, admin, itens }
  async _reqSrv(metodo, caminho, corpo) {
    const cab = (window.Auth && Auth.headers) ? Auth.headers() : {};
    const r = await fetch(this._C()._API + '/api/temas/' + this._ibge() + (caminho || ''), { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : r.status === 403 ? 'Só o perfil administrador grava temas do município.' : (j && j.erro) || ('erro ' + r.status)); e.status = r.status; throw e; }
    return j;
  },
  /** lê os temas do município; sem a função habilitada no servidor devolve habilitado:false e a tela não mostra a seção */
  async carregarServidor() {
    const nada = { habilitado: false, admin: false, itens: [] };
    if (!/^\d{7}$/.test(String(this._ibge())) || !this._C()) return (this._srv = nada);
    try { this._srv = await this._reqSrv('GET'); } catch (e) { this._srv = nada; }
    return this._srv;
  },
  async salvarServidor(nome, tema) {
    nome = String(nome || '').trim(); if (nome.length < 2) throw new Error('Dê um nome ao tema (pelo menos 2 letras).');
    return this._reqSrv('POST', '', { nome, tema: JSON.parse(JSON.stringify(tema)) });
  },
  aplicarServidor(id) {
    const t = ((this._srv && this._srv.itens) || []).find(x => String(x.id) === String(id)); if (!t) throw new Error('Tema não encontrado.');
    return this._aplicarDef(Object.assign({}, t.config, { nome: t.nome }));
  },

  /* ── painel ────────────────────────────────────────────────────────────── */
  abrir() {
    let p = document.getElementById('tm-painel');
    if (p) { p.remove(); return; }
    p = document.createElement('div'); p.id = 'tm-painel'; p.className = 'cdt-res';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    this._montar();
  },
  _montar(sel) {
    const p = document.getElementById('tm-painel'); if (!p) return;
    const E = x => this._C().esc(x), cs = this._camadas(), S = 'style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px"';
    const id = (sel && sel.id) || (cs[0] && cs[0].id), c = cs.find(x => x.id === id), campos = c ? this.campos(c) : [], atual = this._temas[id] || sel || {}, g = c && this._tipoGeom(c);
    const op = (v, t, a) => '<option value="' + E(v) + '"' + (String(v) === String(a) ? ' selected' : '') + '>' + E(t) + '</option>';
    const det = c ? this._htmlDetalhe(campos, atual, op, S, g) : {};
    p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h4>Mapa temático</h4>' +
      (cs.length ? '<div class="cdt-caixa">' +
        '<label>Camada <select id="tm-cam" ' + S + '>' + cs.map(x => op(x.id, x.nome, id)).join('') + '</select></label>' +
        '<label>Tipo de mapa <select id="tm-tipo" ' + S + '>' + Object.keys(this.TIPOS).map(k => op(k, this.TIPOS[k], atual.modo || 'classes')).join('') + '</select></label>' +
        '<div id="tm-g-dens" style="display:none;flex-direction:column;gap:5px">' +
          '<label class="tm-so-calor">Raio de influência (px) <input id="tm-raio" type="number" min="8" max="80" value="' + (atual.raio || 25) + '" style="width:70px"></label>' +
          '<label class="tm-so-calor">Intensidade (1 a 10) <input id="tm-int" type="number" min="1" max="10" value="' + (atual.intensidade || 5) + '" style="width:70px"></label>' +
          '<label class="tm-so-calor">Opacidade (%) <input id="tm-opac" type="number" min="20" max="100" step="5" value="' + Math.round((atual.opacidade || 0.8) * 100) + '" style="width:70px"></label>' + det.calor +
          '<label class="tm-so-grupo">Tamanho do grupo (px na tela) <input id="tm-cel" type="number" min="30" max="160" step="5" value="' + (atual.celula || 70) + '" style="width:70px"></label>' +
          '<label class="tm-so-grupo">Distância mínima entre os centros (m; vazio = pelo tamanho na tela) <input id="tm-dist" type="number" min="1" max="100000" value="' + (atual.distancia || '') + '" style="width:80px"></label>' +
          '<label class="tm-so-grupo">Diâmetro do maior grupo (px; vazio = automático) <input id="tm-diam" type="number" min="18" max="160" value="' + (atual.diametro || '') + '" style="width:70px"></label></div>' + (c ? this._camposContinuo(c, atual, S, op) : '') +
        '<div id="tm-g-classes" style="display:flex;flex-direction:column;gap:5px">' +
        '<label>Atributo <select id="tm-campo" ' + S + '>' + campos.map(x => op(x.k, x.t, atual.campo)).join('') + '</select></label>' +
        '<label>Método <select id="tm-metodo" ' + S + '>' + Object.keys(this.METODOS).map(k => op(k, this.METODOS[k], atual.metodo || 'quantis')).join('') + '</select></label>' +
        '<label>Número de classes <input id="tm-n" type="number" min="2" max="9" value="' + (atual.n || 5) + '" style="width:70px"></label>' +
        '<label>Cores <select id="tm-rampa" ' + S + '>' + Object.keys(this.RAMPAS).map(k => op(k, k, atual.rampa)).join('') + '</select></label>' + det.classes + '</div></div>' +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="tm-ok">Aplicar</button><button class="cdt-b" id="tm-tirar">Remover o tema</button></div><div class="cdt-caixa" id="tm-classes" style="border:0;padding:0"></div>'
        : '<div class="cdt-nota">Ligue uma camada (do cadastro, importada ou do IBGE) e, se for do cadastro, aproxime o mapa até as feições aparecerem.</div>') +
      '<div id="tm-msg" class="cdt-nota"></div>' +
      '<div class="cdt-caixa"><label>Salvar o tema aplicado com o nome <input id="tm-nome" type="text" maxlength="60" placeholder="ex.: Lotes por área"></label>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="cdt-b" id="tm-salvar" title="Guarda o tema só neste navegador">Salvar neste navegador</button>' +
        '<button class="cdt-b cdt-pri" id="tm-salvar-srv" style="display:none" title="Grava o tema no servidor: vale para todos os usuários do município. Com um nome que já existe, substitui o tema.">Salvar para todos</button></div>' +
        '<div id="tm-salvos"></div></div>' +
      '<div class="cdt-caixa" id="tm-srv" style="display:none"></div>';
    p.querySelector('.cdt-x').onclick = () => p.remove();
    const q = s => p.querySelector(s), msg = (t, erro) => { const m = q('#tm-msg'); m.textContent = t || ''; m.style.color = erro ? '#b23b00' : ''; };
    if (cs.length) {
      q('#tm-cam').onchange = () => this._montar({ id: q('#tm-cam').value });
      const mostra = () => { const t = q('#tm-tipo').value; q('#tm-g-classes').style.display = t === 'classes' ? 'flex' : 'none'; q('#tm-g-dens').style.display = t === 'calor' || t === 'agrupamento' ? 'flex' : 'none'; this._ajustarContinuo(p, t);
        p.querySelectorAll('.tm-so-calor').forEach(e => { e.style.display = t === 'calor' ? '' : 'none'; }); p.querySelectorAll('.tm-so-grupo').forEach(e => { e.style.display = t === 'agrupamento' ? '' : 'none'; }); };
      this._ligarDetalhe(p, campos, op, S); this._editorClasses(p);
      q('#tm-tipo').onchange = q('#tm-c-escala').onchange = q('#tm-c-fixo').onchange = mostra; mostra();
      q('#tm-ok').onclick = () => { try {
          const tipo = q('#tm-tipo').value;
          if (tipo !== 'classes' && tipo !== 'calor' && tipo !== 'agrupamento') {
            const t = this.montarContinuo(this._por(q('#tm-cam').value), this._lerContinuo(p, tipo)); this.aplicar(t); msg('Mapa aplicado sobre ' + (t.qtd || 0) + ' feições carregadas: ' + this.TIPOS[tipo].split(' (')[0].toLowerCase() + '.');
            if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'mapa temático: ' + t.camadaNome + ' — ' + this.TIPOS[tipo]);
            return;
          }
          if (tipo !== 'classes') {
            const c3 = this._por(q('#tm-cam').value), lim = (v, a, b, pad) => { const x = Number(v); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : pad; };
            const t = { id: c3.id, camadaNome: c3.nome, modo: tipo, raio: lim(q('#tm-raio').value, 8, 80, 25), intensidade: lim(q('#tm-int').value, 1, 10, 5), opacidade: lim(q('#tm-opac').value, 20, 100, 80) / 100, celula: lim(q('#tm-cel').value, 30, 160, 70), distancia: tipo === 'agrupamento' && q('#tm-dist').value ? lim(q('#tm-dist').value, 1, 100000, 0) : 0, diametro: tipo === 'agrupamento' && q('#tm-diam').value ? lim(q('#tm-diam').value, 18, 160, 0) : 0,
                        campoNome: tipo === 'calor' ? 'mapa de calor' : 'agrupamento' };
            if (tipo === 'calor') { t.condicoes = this._lerCondicoes(p); if (q('#tm-peso').value) { t.peso = q('#tm-peso').value; t.pesoNome = q('#tm-peso').selectedOptions[0].textContent; } }
            Promise.resolve(this.aplicar(t)).then(() => msg((tipo === 'calor' ? 'Mapa de calor' : 'Agrupamento') + ' aplicado sobre ' + (t.qtd || 0) + ' feições carregadas' + (t.fora ? ' (' + t.fora + ' de fora)' : '') + '.')).catch(e => msg(e.message, true));
            if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'mapa temático: ' + t.camadaNome + ' — ' + t.campoNome);
            return;
          }
          const c2 = this._por(q('#tm-cam').value), campo = q('#tm-campo').value, nomeCampo = q('#tm-campo').selectedOptions[0].textContent;
          const t = this.classificar(c2, { campo, campoNome: nomeCampo, metodo: q('#tm-metodo').value, n: +q('#tm-n').value, rampa: q('#tm-rampa').value, cortes: q('#tm-metodo').value === 'definidos' ? this._cortes(q('#tm-cortes').value) : null });
          const est = this._lerEstiloTema(p, g); if (est) t.estilo = est; else if (this._temas[t.id] && this._temas[t.id].estilo) this._despintar(t.id);
          this.aplicar(t); this._editorClasses(p);
          msg(t.classes.length + (t.classes.length === 1 ? ' classe' : ' classes') + (t.metodo !== q('#tm-metodo').value ? ' — atributo de texto: usei valores únicos' : '') +
              (t.tipo === 'faixas' && t.metodo !== 'definidos' && t.classes.length < +q('#tm-n').value ? ' (há valores repetidos demais para ' + q('#tm-n').value + ')' : '') + '.');
          if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'mapa temático: ' + t.camadaNome + ' por ' + t.campoNome);
        } catch (e) { msg(e.message, true); } };
      q('#tm-tirar').onclick = () => { this.remover(q('#tm-cam').value); this._editorClasses(p); msg('Tema removido desta camada.'); };
    }
    q('#tm-salvar').onclick = () => { try { const t = cs.length && this._temas[q('#tm-cam').value]; if (!t) throw new Error('Aplique um tema antes de salvar.'); this.salvar(q('#tm-nome').value, t); q('#tm-nome').value = ''; this._listarSalvos(msg); msg('Tema salvo neste navegador.'); } catch (e) { msg(e.message, true); } };
    q('#tm-salvar-srv').onclick = async () => { const b = q('#tm-salvar-srv'); try {
        const t = cs.length && this._temas[q('#tm-cam').value]; if (!t) throw new Error('Aplique um tema antes de salvar.');
        b.disabled = true; const r = await this.salvarServidor(q('#tm-nome').value, t); q('#tm-nome').value = '';
        await this.carregarServidor(); this._listarServidor(msg); msg(r.substituiu ? 'Tema do município “' + r.tema.nome + '” atualizado.' : 'Tema gravado para todos os usuários do município.');
      } catch (e) { msg(e.message, true); } finally { b.disabled = false; } };
    this._listarSalvos(msg);
    this._listarServidor(msg);                                       // o que já se sabe; e atualiza com a leitura do servidor
    this.carregarServidor().then(() => { if (document.getElementById('tm-painel') === p) this._listarServidor(msg); });
  },
  _listarServidor(msg) {
    const d = document.getElementById('tm-srv'), s = this._srv, bs = document.getElementById('tm-salvar-srv'); if (!d) return;
    if (bs) bs.style.display = s && s.habilitado && s.admin ? '' : 'none';
    if (!s || !s.habilitado) { d.style.display = 'none'; d.innerHTML = ''; return; }
    const E = x => this._C().esc(x);
    d.style.display = '';
    d.innerHTML = '<b>Temas do município</b><span class="cdt-nota" style="margin:0">Valem para todos os usuários' + (s.admin ? '. Para editar: aplique, mude as opções, aplique e use “Salvar para todos” com o mesmo nome.' : '; só o administrador grava.') + '</span>' +
      (s.itens.length ? s.itens.map(t => '<div style="display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap"><span style="flex:1;min-width:120px' + (t.ativo ? '' : ';color:#888') + '"><b>' + E(t.nome) + '</b>' + (t.ativo ? '' : ' <i>(desativado)</i>') +
          '<br><span style="color:#666">' + E(t.camada_nome) + ' · ' + E((t.config && t.config.campoNome) || '') + '</span></span>' +
          '<button class="cdt-b" data-sap="' + E(t.id) + '">Aplicar</button>' +
          (s.admin ? '<button class="cdt-b" data-sat="' + E(t.id) + '" data-novo="' + (t.ativo ? '0' : '1') + '" title="' + (t.ativo ? 'Esconde o tema dos demais usuários, sem apagar' : 'Volta a mostrar o tema aos demais usuários') + '">' + (t.ativo ? 'Desativar' : 'Ativar') + '</button>' +
            '<button class="cdt-b" data-sex="' + E(t.id) + '" title="Apaga o tema do município">Excluir</button>' : '') + '</div>').join('')
        : '<div class="cdt-nota">Nenhum tema do município' + (s.admin ? ': aplique um tema e use “Salvar para todos”.' : '.') + '</div>');
    const refaz = async txt => { await this.carregarServidor(); this._listarServidor(msg); msg(txt); };
    d.querySelectorAll('[data-sap]').forEach(b => { b.onclick = () => { try { const t = this.aplicarServidor(b.dataset.sap); this._montar(t); const m = document.getElementById('tm-msg'); if (m) m.textContent = 'Tema do município “' + t.nome + '” aplicado.'; } catch (e) { msg(e.message, true); } }; });
    d.querySelectorAll('[data-sat]').forEach(b => { b.onclick = async () => { try { b.disabled = true; await this._reqSrv('PATCH', '/' + b.dataset.sat, { ativo: b.dataset.novo === '1' }); await refaz(b.dataset.novo === '1' ? 'Tema ativado.' : 'Tema desativado: os demais usuários não o veem mais.'); } catch (e) { b.disabled = false; msg(e.message, true); } }; });
    d.querySelectorAll('[data-sex]').forEach(b => { b.onclick = async () => {
      if (b.dataset.certo !== '1') { b.dataset.certo = '1'; b.textContent = 'Confirmar exclusão'; b.classList.add('cdt-pri'); return; }      // segundo clique confirma
      try { b.disabled = true; await this._reqSrv('DELETE', '/' + b.dataset.sex); await refaz('Tema do município excluído.'); } catch (e) { b.disabled = false; msg(e.message, true); } }; });
  },
  _listarSalvos(msg) {
    const d = document.getElementById('tm-salvos'); if (!d) return;
    const E = x => this._C().esc(x), lista = this.salvos();
    d.innerHTML = lista.length ? lista.map(t => '<div style="display:flex;gap:6px;align-items:center;margin-top:4px"><span style="flex:1"><b>' + E(t.nome) + '</b><br><span style="color:#666">' + E(t.camadaNome) + ' · ' + E(t.campoNome) + '</span></span>' +
      '<button class="cdt-b" data-ap="' + E(t.nome) + '">Aplicar</button><button class="cdt-b" data-ex="' + E(t.nome) + '" title="Excluir o tema salvo">Excluir</button></div>').join('')
      : '<div class="cdt-nota">Nenhum tema salvo neste navegador.</div>';
    d.querySelectorAll('[data-ap]').forEach(b => { b.onclick = () => { try { const t = this.aplicarSalvo(b.dataset.ap); this._montar(t); const m = document.getElementById('tm-msg'); if (m) m.textContent = 'Tema “' + t.nome + '” aplicado. Para editar, mude as opções, aplique e salve com o mesmo nome.'; } catch (e) { msg(e.message, true); } }; });
    d.querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => { this.excluir(b.dataset.ex); this._listarSalvos(msg); msg('Tema excluído.'); }; });
  },
};
window.TematicoMapa = TematicoMapa;

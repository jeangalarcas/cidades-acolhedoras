/* SGA — mapa temático por classes
 *
 * Pinta uma camada vetorial do mapa conforme um atributo, por quantis, intervalos iguais ou valores únicos,
 * com legenda. Vale para qualquer camada do painel "Camadas e estilos" que esteja carregada: cadastro (lotes,
 * quadras, eixos), camadas importadas, camadas do IBGE e o desenho.
 * Além dos atributos da camada, oferece a área (polígonos) e o comprimento (linhas), calculados no navegador
 * com o Turf (medida geodésica aproximada: serve para classificar, não substitui a área do memorial).
 * Os temas podem ser salvos, reaplicados, editados e excluídos; ficam guardados neste navegador, por município.
 */
const TematicoMapa = {
  _temas: {},            // id da camada → tema aplicado
  RAMPAS: {
    'Amarelo → vermelho': ['#ffffb2', '#fecc5c', '#fd8d3c', '#f03b20', '#bd0026'],
    'Azuis':              ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c'],
    'Verdes':             ['#edf8e9', '#bae4b3', '#74c476', '#31a354', '#006d2c'],
    'Roxo → amarelo':     ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
    'Vermelho ↔ azul':    ['#b2182b', '#ef8a62', '#f7f7f7', '#67a9cf', '#2166ac'],
  },
  QUALI: ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#7f7f7f', '#aec7e8', '#ffbb78'],
  SEM_VALOR: '#d9d9d9', MAX_UNICOS: 12,
  METODOS: { quantis: 'Quantis (mesma quantidade por classe)', iguais: 'Intervalos iguais', unicos: 'Valores únicos' },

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
    const tema = { id: c.id, camadaNome: c.nome, campo: op.campo, campoNome: op.campoNome || op.campo, metodo, n: op.n, rampa: op.rampa, tipo: metodo === 'unicos' ? 'unicos' : 'faixas', classes: [] };
    if (metodo === 'unicos') {
      const freq = new Map(); vals.forEach(v => { const k = String(v); freq.set(k, (freq.get(k) || 0) + 1); });
      const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, this.MAX_UNICOS).map(e => e[0]).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
      tema.classes = top.map((v, i) => ({ valor: v, cor: this.QUALI[i % this.QUALI.length], rotulo: v }));
      tema.outros = freq.size > top.length;
      return tema;
    }
    const s = nums.filter(x => x != null).sort((a, b) => a - b), min = s[0], max = s[s.length - 1], n = Math.max(2, Math.min(9, op.n | 0));
    let cortes = [];
    if (metodo === 'iguais') cortes = Array.from({ length: n }, (_, i) => min + (max - min) * (i + 1) / n);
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
    const g = this._tipoGeom(c), cont = tema.classes.map(() => 0); let sem = 0;
    c.camada.eachLayer(l => {
      const i = this._classe(tema, this._valor(l, tema.campo)), cor = i >= 0 ? tema.classes[i].cor : this.SEM_VALOR;
      if (i >= 0) cont[i]++; else sem++;
      if (!l.setStyle) return;
      if (g === 'linha') l.setStyle({ color: cor, weight: 3.5, opacity: 1, dashArray: null });
      else l.setStyle({ color: '#4a4a4a', weight: 0.7, opacity: 1, dashArray: null, fillColor: cor, fillOpacity: g === 'ponto' ? 0.95 : 0.78 });
    });
    tema.classes.forEach((k, i) => { k.qtd = cont[i]; }); tema.semClasse = sem;
    return true;
  },
  aplicar(tema) { this._temas[tema.id] = tema; const ok = this._pintar(tema); this._legenda(); return ok; },
  /** chamado quando uma camada recarrega as feições (o cadastro recarrega ao arrastar o mapa) */
  reaplicar(id) { const t = this._temas[id]; if (t) { this._pintar(t); this._legenda(); } },
  remover(id) {
    const c = this._por(id); delete this._temas[id];
    if (c && c.camada) {
      if (c.camada.resetStyle) c.camada.eachLayer(l => { try { c.camada.resetStyle(l); } catch (e) {} });
      if (CamadasMapa._est && CamadasMapa._est[id]) CamadasMapa._aplicarEstilo(id);       // volta o estilo que a pessoa tinha escolhido no painel de camadas
    }
    this._legenda();
  },
  _legenda() {
    const E = x => this._C().esc(x), ids = Object.keys(this._temas);
    let d = document.getElementById('tm-legenda');
    if (!ids.length) { if (d) d.remove(); return; }
    if (!d) { d = document.createElement('div'); d.id = 'tm-legenda'; (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(d);
      d.style.cssText = 'position:absolute;right:10px;bottom:66px;z-index:1050;background:rgba(255,255,255,.96);color:#222;border:1px solid #bbb;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.3);padding:7px 9px;font:11px/1.35 system-ui,Arial,sans-serif;max-width:260px;max-height:46%;overflow:auto'; }
    d.innerHTML = ids.map(id => { const t = this._temas[id];
      return '<div class="tm-bloco" data-id="' + E(id) + '"><b>' + E(t.camadaNome) + '</b><br><span style="color:#555">' + E(t.campoNome) + ' · ' + E((this.METODOS[t.metodo] || '').split(' (')[0].toLowerCase()) + '</span>' +
        t.classes.map(k => '<div style="display:flex;gap:6px;align-items:center;margin-top:2px"><span style="width:14px;height:11px;border:1px solid #555;background:' + k.cor + ';flex:none"></span><span>' + E(k.rotulo) +
          ' <span style="color:#777">(' + (k.qtd || 0) + ')</span></span></div>').join('') +
        (t.semClasse ? '<div style="display:flex;gap:6px;align-items:center;margin-top:2px"><span style="width:14px;height:11px;border:1px solid #555;background:' + this.SEM_VALOR + ';flex:none"></span><span>' +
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
    limpo.classes.forEach(k => { delete k.qtd; }); delete limpo.semClasse;
    lista.push(Object.assign(limpo, { nome, salvoEm: new Date().toISOString() }));
    if (!this._gravar(lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))) throw new Error('O navegador não permitiu guardar o tema.');
  },
  excluir(nome) { this._gravar(this.salvos().filter(t => t.nome !== nome)); },
  /** aplica um tema salvo; a camada é reconhecida pelo id ou, se mudou (camada importada de novo), pelo nome */
  aplicarSalvo(nome) {
    const t = this.salvos().find(x => x.nome === nome); if (!t) throw new Error('Tema não encontrado.');
    const cs = this._camadas(), c = cs.find(x => x.id === t.id) || cs.find(x => x.nome === t.camadaNome);
    if (!c) throw new Error('A camada “' + t.camadaNome + '” não está carregada: ligue-a (e aproxime o mapa, se for do cadastro) e aplique de novo.');
    const tema = JSON.parse(JSON.stringify(t)); tema.id = c.id; tema.camadaNome = c.nome;
    this.aplicar(tema); return tema;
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
    const id = (sel && sel.id) || (cs[0] && cs[0].id), c = cs.find(x => x.id === id), campos = c ? this.campos(c) : [], atual = this._temas[id] || sel || {};
    const op = (v, t, a) => '<option value="' + E(v) + '"' + (String(v) === String(a) ? ' selected' : '') + '>' + E(t) + '</option>';
    p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h4>Mapa temático por classes</h4>' +
      (cs.length ? '<div class="cdt-caixa">' +
        '<label>Camada <select id="tm-cam" ' + S + '>' + cs.map(x => op(x.id, x.nome, id)).join('') + '</select></label>' +
        '<label>Atributo <select id="tm-campo" ' + S + '>' + campos.map(x => op(x.k, x.t, atual.campo)).join('') + '</select></label>' +
        '<label>Método <select id="tm-metodo" ' + S + '>' + Object.keys(this.METODOS).map(k => op(k, this.METODOS[k], atual.metodo || 'quantis')).join('') + '</select></label>' +
        '<label>Número de classes <input id="tm-n" type="number" min="2" max="9" value="' + (atual.n || 5) + '" style="width:70px"></label>' +
        '<label>Cores <select id="tm-rampa" ' + S + '>' + Object.keys(this.RAMPAS).map(k => op(k, k, atual.rampa)).join('') + '</select></label></div>' +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="tm-ok">Aplicar</button><button class="cdt-b" id="tm-tirar">Remover o tema</button></div>'
        : '<div class="cdt-nota">Ligue uma camada (do cadastro, importada ou do IBGE) e, se for do cadastro, aproxime o mapa até as feições aparecerem.</div>') +
      '<div id="tm-msg" class="cdt-nota"></div>' +
      '<div class="cdt-caixa"><label>Salvar o tema aplicado com o nome <span style="display:flex;gap:6px"><input id="tm-nome" type="text" maxlength="60" style="flex:1" placeholder="ex.: Lotes por área">' +
        '<button class="cdt-b" id="tm-salvar">Salvar</button></span></label>' +
        '<div id="tm-salvos"></div></div>';
    p.querySelector('.cdt-x').onclick = () => p.remove();
    const q = s => p.querySelector(s), msg = (t, erro) => { const m = q('#tm-msg'); m.textContent = t || ''; m.style.color = erro ? '#b23b00' : ''; };
    if (cs.length) {
      q('#tm-cam').onchange = () => this._montar({ id: q('#tm-cam').value });
      q('#tm-ok').onclick = () => { try {
          const c2 = this._por(q('#tm-cam').value), campo = q('#tm-campo').value, nomeCampo = q('#tm-campo').selectedOptions[0].textContent;
          const t = this.classificar(c2, { campo, campoNome: nomeCampo, metodo: q('#tm-metodo').value, n: +q('#tm-n').value, rampa: q('#tm-rampa').value });
          this.aplicar(t);
          msg(t.classes.length + (t.classes.length === 1 ? ' classe' : ' classes') + (t.metodo !== q('#tm-metodo').value ? ' — atributo de texto: usei valores únicos' : '') +
              (t.tipo === 'faixas' && t.classes.length < +q('#tm-n').value ? ' (há valores repetidos demais para ' + q('#tm-n').value + ')' : '') + '.');
          if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'mapa temático: ' + t.camadaNome + ' por ' + t.campoNome);
        } catch (e) { msg(e.message, true); } };
      q('#tm-tirar').onclick = () => { this.remover(q('#tm-cam').value); msg('Tema removido desta camada.'); };
    }
    q('#tm-salvar').onclick = () => { try { const t = cs.length && this._temas[q('#tm-cam').value]; if (!t) throw new Error('Aplique um tema antes de salvar.'); this.salvar(q('#tm-nome').value, t); q('#tm-nome').value = ''; this._listarSalvos(msg); msg('Tema salvo neste navegador.'); } catch (e) { msg(e.message, true); } };
    this._listarSalvos(msg);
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

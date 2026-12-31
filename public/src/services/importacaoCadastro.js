/**
 * SGA — Importar arquivo para o cadastro (public/src/services/importacaoCadastro.js) — só o administrador
 *
 * 1. Arquivo GeoJSON ou Shapefile (.zip), lido pelo leitor do mapa (FerramentasMapa.lerArquivo). Sem sistema de referência
 *    e com coordenadas que não são graus, o administrador escolhe o sistema (UTM SIRGAS 2000 ou SAD 69) para reprojetar.
 *    Acento trocado (texto em UTF-8 lido como Latin-1, quando falta o .cpg) é apontado e pode ser corrigido.
 * 2. Camada de destino (as do cadastro que aceitam o tipo de geometria do arquivo) e de que coluna vem cada campo.
 * 3. Conferir: o servidor diz o que seria recusado e por quê, e o que já existe no cadastro (mesma geometria); nada é gravado.
 * 4. Gravar: inclui em partes de até 200, sempre com motivo; cada feição entra no histórico, todas com o mesmo grupo.
 *    Nada é apagado nem substituído. Relatório em CSV e "Desfazer esta importação" (retira o que não foi mexido depois).
 * Servidor: server/routes/importacao.js.
 */
window.ImportacaoCadastro = {
  LOTE: 200, MAX_BYTES: 4e6,
  SIT: { edificacoes: ['regular', 'irregular', 'em_regularizacao'], loteamentos: ['regular', 'em_aprovacao', 'irregular', 'clandestino'], quadras: null },
  // nomes de coluna que costumam trazer cada campo (comparados sem acento, sem caixa e sem sinais)
  SINONIMOS: {
    inscricao: ['inscricao', 'insct', 'inscr', 'insc', 'inscricaoimobiliaria', 'inscimob'], cod_lote: ['codlote', 'lote', 'nlote', 'numlote'],
    nome: ['nome', 'name', 'denominacao', 'nm', 'nomebairro', 'nmbairro', 'bairro', 'distrito', 'setor', 'loteamento', 'quadra', 'logradouro', 'nomelogr', 'nomelogradouro'],
    codigo: ['codigo', 'cod', 'cd', 'codbairro', 'cddistrito', 'codsetor', 'codloteamento', 'secao', 'codsecao', 'cdsecao', 'id'], sigla: ['sigla', 'zona', 'zoneamento', 'zon'],
    tipo: ['tipo', 'tipologr', 'tplogr', 'tp'], situacao: ['situacao', 'sit', 'status'], ato: ['ato', 'decreto', 'aprovacao', 'atoaprovacao'],
    observacao: ['observacao', 'obs'], pavimentos: ['pavimentos', 'pav', 'npav', 'andares'], unidade: ['unidade', 'unid'], cadastro: ['cadastro', 'cadimob'],
    face_quadra: ['facequadra', 'face'], numero_predial: ['numeropredial', 'numero', 'num', 'npredial'],
    logradouro: ['logradouro', 'logr', 'nomelogr', 'nomelogradouro', 'rua', 'via'], quadra: ['quadra', 'qd', 'nquadra', 'codquadra'],
    lado: ['lado', 'paridade'], valor_m2: ['valorm2', 'vlm2', 'vm2', 'valor', 'pgv', 'valorterreno', 'vlrm2'],
  },
  SRCS: [['EPSG:31982', 'SIRGAS 2000 / UTM 22S (EPSG:31982)'], ['EPSG:31981', 'SIRGAS 2000 / UTM 21S (EPSG:31981)'], ['EPSG:31983', 'SIRGAS 2000 / UTM 23S (EPSG:31983)'],
         ['EPSG:29192', 'SAD 69 / UTM 22S (EPSG:29192)'], ['EPSG:29193', 'SAD 69 / UTM 23S (EPSG:29193)']],
  _s: null,

  _C() { return window.CadastroMapa; },
  _ent() { return window.TerritoriosCadastro ? TerritoriosCadastro.ENT : {}; },
  esc(x) { return this._C().esc(x); },
  _chave(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); },
  /** texto em UTF-8 lido como Latin-1 ("SÃ£o") volta a ser "São"; se não for o caso, fica como está */
  _utf8(s) { if (typeof s !== 'string' || !/[\u00c2-\u00f4][\u0080-\u00bf]/.test(s)) return s; try { return decodeURIComponent(escape(s)); } catch (_) { return s; } },
  _tipoGeo(g) { return !g || !g.type ? 'sem geometria' : /Polygon$/.test(g.type) ? 'polígono' : /LineString$/.test(g.type) ? 'linha' : /Point$/.test(g.type) ? 'ponto' : g.type; },
  _projetado(gj) {
    for (const f of gj.features) { const g = f && f.geometry; if (!g || !g.coordinates) continue; let c = g.coordinates; while (Array.isArray(c[0])) c = c[0]; return Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90; }
    return false;
  },
  _msg(t, erro) { const m = document.getElementById('imc-msg'); if (m) { m.textContent = t || ''; m.className = 'imc-msg' + (erro ? ' erro' : ''); } },
  _css() {
    if (document.getElementById('imc-css')) return;
    const s = document.createElement('style'); s.id = 'imc-css';
    s.textContent = '#imc-modal .imc-passo{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}#imc-modal .imc-passo h4{margin:0 0 6px;font-size:13.5px}' +
      '#imc-modal table{border-collapse:collapse;width:100%;font-size:12.5px}#imc-modal th,#imc-modal td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}#imc-modal th{background:#f4f6f5}' +
      '#imc-modal select,#imc-modal input[type=text]{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit}#imc-modal .imc-msg{font-size:12.5px;min-height:16px;color:#1f6f43;margin:4px 0}#imc-modal .imc-msg.erro{color:#b23b00}' +
      '#imc-modal .imc-barra{height:8px;background:#e3e7e5;border-radius:4px;overflow:hidden;margin:6px 0}#imc-modal .imc-barra i{display:block;height:100%;background:#257de0;width:0}' +
      '#imc-modal .imc-n{font-variant-numeric:tabular-nums}#imc-modal .imc-cinza{color:#667}';
    document.head.appendChild(s);
  },

  async abrir() {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar o cadastro.', true);
    if (!(await C._podeAlgumaEdicao())) return C._status('Seu perfil neste município não permite importar para o cadastro.', true);
    this._css(); this._s = null;
    let d = document.getElementById('imc-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'imc-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Importar arquivo para o cadastro</b><span style="flex:1"></span><button class="cdt-b" id="imc-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="cdt-nota">Inclui as feições do arquivo numa camada do cadastro, com motivo e histórico. Nada do que já está no cadastro é apagado ou substituído. Confira antes de gravar.</div>' +
      '<div class="imc-passo"><h4>1. Arquivo</h4><input type="file" id="imc-arq" accept=".geojson,.json,.zip"> <span class="imc-cinza">GeoJSON ou Shapefile compactado (.zip com .shp, .dbf, .prj e, se houver, .cpg)</span><div id="imc-info"></div></div>' +
      '<div id="imc-resto"></div><div class="imc-msg" id="imc-msg"></div></div></div>';
    d.querySelector('#imc-fechar').onclick = () => this.fechar();
    d.querySelector('#imc-arq').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) this._ler(f); };
  },
  fechar() { const d = document.getElementById('imc-modal'); if (d) d.remove(); this._tirarPrevia(); if (this._s) this._s.parar = true; },

  async _ler(arquivo) {
    const E = x => this.esc(x), info = document.getElementById('imc-info');
    this._msg('Lendo o arquivo…'); document.getElementById('imc-resto').innerHTML = ''; this._tirarPrevia();
    try {
      const { gj, src } = await FerramentasMapa.lerArquivo(arquivo);
      const fs = (gj && gj.features || []).filter(f => f && f.type === 'Feature');
      if (!fs.length) throw new Error('nenhuma feição no arquivo');
      const cols = []; fs.slice(0, 2000).forEach(f => Object.keys(f.properties || {}).forEach(k => { if (!cols.includes(k)) cols.push(k); }));
      const tipos = {}; fs.forEach(f => { const t = this._tipoGeo(f.geometry); tipos[t] = (tipos[t] || 0) + 1; });
      let trocado = 0, total = 0; fs.slice(0, 2000).forEach(f => Object.values(f.properties || {}).forEach(v => { if (typeof v === 'string') { total++; if (this._utf8(v) !== v) trocado++; } }));
      this._s = { arquivo: arquivo.name, gj: { type: 'FeatureCollection', features: fs }, src, cols, tipos, projetado: this._projetado({ features: fs }), acentos: trocado > 0, corrigir: trocado > 0, conferido: null };
      info.innerHTML = '<table><tr><th>Arquivo</th><td>' + E(arquivo.name) + '</td></tr><tr><th>Feições</th><td class="imc-n">' + C_n(fs.length) + '</td></tr><tr><th>Geometria</th><td>' +
        Object.keys(tipos).map(t => E(t) + ': ' + C_n(tipos[t])).join(' · ') + '</td></tr><tr><th>Sistema de referência</th><td>' + E(this._s.projetado ? 'não informado; as coordenadas não são graus' : src) + '</td></tr>' +
        '<tr><th>Colunas</th><td>' + (cols.length ? cols.map(E).join(', ') : '<i>nenhuma</i>') + '</td></tr></table>' +
        (this._s.projetado ? '<div class="cdt-aviso" style="margin-top:6px">O arquivo não diz o sistema de referência e as coordenadas estão em metros. Escolha o sistema em que ele foi feito: <select id="imc-src">' +
          this.SRCS.map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('') + '</select> <button class="cdt-b" id="imc-repr">Reprojetar</button></div>' : '') +
        (this._s.acentos ? '<label style="display:block;margin-top:6px"><input type="checkbox" id="imc-acentos" checked> Corrigir acentos trocados (' + trocado + ' de ' + total + ' textos parecem UTF-8 lido como Latin-1, por exemplo “' + E(this._exemploTrocado(fs)) + '”)</label>' : '');
      if (document.getElementById('imc-repr')) document.getElementById('imc-repr').onclick = () => this._reprojetar(document.getElementById('imc-src').value);
      if (document.getElementById('imc-acentos')) document.getElementById('imc-acentos').onchange = e => { this._s.corrigir = e.target.checked; this._s.conferido = null; this._passos(); };
      this._msg(''); if (!this._s.projetado) this._passos();
    } catch (e) { this._s = null; info.innerHTML = ''; this._msg('Não foi possível ler o arquivo: ' + e.message, true); }
    function C_n(v) { return ImportacaoCadastro._C().num(v, 0); }
  },
  _exemploTrocado(fs) { for (const f of fs) for (const v of Object.values(f.properties || {})) if (typeof v === 'string' && this._utf8(v) !== v) return v.slice(0, 40); return ''; },
  async _reprojetar(cod) {
    const s = this._s, def = FerramentasMapa._DEFS[cod]; if (!s || !def) return;
    try {
      await FerramentasMapa._script('https://unpkg.com/proj4@2.15.0/dist/proj4.js', 'proj4');
      const tr = window.proj4(def, 'EPSG:4326'), conv = co => typeof co[0] === 'number' ? tr.forward([co[0], co[1]]) : co.map(conv);
      s.gj.features.forEach(f => { if (f.geometry && f.geometry.coordinates) f.geometry.coordinates = conv(f.geometry.coordinates); });
      if (this._projetado(s.gj)) throw new Error('mesmo reprojetadas, as coordenadas não ficaram em graus');
      s.projetado = false; s.src = cod + ' (escolhido pelo administrador; reprojetado para graus)';
      const av = document.querySelector('#imc-info .cdt-aviso'); if (av) av.outerHTML = '<div class="cdt-ok" style="margin-top:6px">Reprojetado de ' + this.esc(cod) + ' para graus.</div>';
      this._passos();
    } catch (e) { this._msg('Reprojeção: ' + e.message, true); }
  },

  /* ── camada e colunas ──────────────────────────────────────────────────── */
  _destinos() {
    const s = this._s, linhas = (s.tipos['linha'] || 0) > (s.tipos['polígono'] || 0);
    const ents = window.TerritoriosCadastro ? TerritoriosCadastro._entidades() : ['lotes', 'quadras', 'logradouros'];
    return ents.filter(k => linhas ? (k === 'logradouros' || k === 'secoes') : (k !== 'logradouros' && k !== 'secoes'));     // camadas de linha: eixos e seções
  },
  _palpite(destinos) {
    const n = this._chave(this._s.arquivo);
    const pistas = [['lotes', 'lote'], ['quadras', 'quadra'], ['logradouros', 'eixo'], ['logradouros', 'logr'], ['edificacoes', 'edif'], ['zonas', 'zon'], ['bairros', 'bairro'], ['distritos', 'distrit'], ['setores', 'setor'], ['loteamentos', 'loteament'], ['secoes', 'seco'], ['secoes', 'secao'], ['secoes', 'face']];
    const p = pistas.filter(x => destinos.includes(x[0]) && n.includes(x[1])).sort((a, b) => b[1].length - a[1].length)[0];
    return p ? p[0] : destinos[0];
  },
  // palavra da entidade, para reconhecer colunas como NM_BAIRRO, CD_BAIRRO, COD_SETOR, NOME_LOTEAMENTO
  PALAVRA: { lotes: 'lote', quadras: 'quadra', logradouros: 'logradouro', edificacoes: 'edificacao', zonas: 'zona', bairros: 'bairro', distritos: 'distrito', setores: 'setor', loteamentos: 'loteamento', secoes: 'secao' },
  _mapear(camada) {
    const campos = Object.keys(this._ent()[camada].campos), cols = this._s.cols, mapa = {}, w = this.PALAVRA[camada] || '';
    const extra = { nome: ['nm', 'nome', 'no'].map(p => p + w), codigo: ['cd', 'cod', 'codigo', 'id'].map(p => p + w) };
    campos.forEach(c => {
      const sin = (this.SINONIMOS[c] || [c]).concat(extra[c] || []).map(x => this._chave(x)), porChave = cols.map(x => [x, this._chave(x)]);
      const exata = porChave.find(x => x[1] === this._chave(c)) || porChave.find(x => sin.includes(x[1]));
      mapa[c] = exata ? exata[0] : '';
    });
    // a mesma coluna não alimenta dois campos (ex.: "codigo" e "id"): fica com o primeiro
    const usadas = new Set(); campos.forEach(c => { if (mapa[c] && usadas.has(mapa[c])) mapa[c] = ''; else if (mapa[c]) usadas.add(mapa[c]); });
    return mapa;
  },
  _passos() {
    const s = this._s, E = x => this.esc(x), C = this._C(); if (!s) return;
    const destinos = this._destinos(), resto = document.getElementById('imc-resto');
    if (!destinos.length) { resto.innerHTML = '<div class="cdt-aviso">Nenhuma camada do cadastro aceita este tipo de geometria.</div>'; return; }
    if (!s.camada || !destinos.includes(s.camada)) { s.camada = this._palpite(destinos); s.mapa = this._mapear(s.camada); }
    const ent = this._ent()[s.camada];
    const amostra = col => { const vs = []; for (const f of s.gj.features) { const v = (f.properties || {})[col]; if (v != null && String(v).trim() !== '') { const t = this._valor(v); if (!vs.includes(t)) vs.push(t); } if (vs.length >= 3) break; } return vs; };
    resto.innerHTML =
      '<div class="imc-passo"><h4>2. Camada e colunas</h4><label>Camada de destino <select id="imc-cam">' + destinos.map(k => '<option value="' + k + '"' + (k === s.camada ? ' selected' : '') + '>' + E(this._ent()[k].rotulo) + '</option>').join('') + '</select></label> ' +
        '<span class="imc-cinza">' + C.num(this._qtd(), 0) + ' feições de ' + (destinos.includes('logradouros') ? 'linha' : 'polígono') + '</span>' +
        '<table style="margin-top:6px" id="imc-mapa"><thead><tr><th>Campo do cadastro</th><th>Coluna do arquivo</th><th>Exemplos</th></tr></thead><tbody>' +
        Object.keys(ent.campos).map(c => '<tr><td>' + E(ent.campos[c]) + (this._obrigatorio(s.camada, c) ? ' <b title="obrigatório">*</b>' : '') + '</td><td><select data-campo="' + c + '"><option value="">(deixar vazio)</option>' +
          s.cols.map(k => '<option value="' + E(k) + '"' + (s.mapa[c] === k ? ' selected' : '') + '>' + E(k) + '</option>').join('') + '</select></td><td class="imc-cinza">' + (s.mapa[c] ? amostra(s.mapa[c]).map(E).join(' · ') : '') + '</td></tr>').join('') +
        '</tbody></table><div class="cdt-nota">As demais colunas do arquivo ficam guardadas na feição, como dados de origem.' + (this.SIT[s.camada] ? ' Situação aceita: ' + this.SIT[s.camada].join(', ') + ' (sem acento e sem caixa também vale).' : '') + '</div></div>' +
      '<div class="imc-passo"><h4>3. Conferir</h4><button class="cdt-b" id="imc-conf">Conferir o arquivo</button> <span class="imc-cinza">nada é gravado</span><div class="imc-barra" id="imc-b1" style="display:none"><i></i></div><div id="imc-conf-res"></div></div>' +
      '<div class="imc-passo"><h4>4. Gravar no cadastro</h4><label style="display:block">Motivo <input type="text" id="imc-mot" maxlength="300" style="width:min(100%,420px)" placeholder="obrigatório, por exemplo: carga inicial dos bairros (Lei nº …)"></label>' +
        '<label style="display:block;margin:4px 0"><input type="checkbox" id="imc-pular" checked> Pular as feições que já existem no cadastro (mesma geometria)</label>' +
        '<button class="cdt-b cdt-pri" id="imc-gravar" disabled>Gravar no cadastro</button> <button class="cdt-b" id="imc-parar" style="display:none">Parar</button>' +
        '<div class="imc-barra" id="imc-b2" style="display:none"><i></i></div><div id="imc-fim"></div></div>';
    resto.querySelector('#imc-cam').onchange = e => { s.camada = e.target.value; s.mapa = this._mapear(s.camada); s.conferido = null; this._passos(); };
    resto.querySelectorAll('[data-campo]').forEach(sel => { sel.onchange = () => { s.mapa[sel.dataset.campo] = sel.value; s.conferido = null; this._passos(); }; });
    resto.querySelector('#imc-conf').onclick = () => this.conferir();
    resto.querySelector('#imc-gravar').onclick = () => this.gravar();
    resto.querySelector('#imc-parar').onclick = () => { s.parar = true; };
    resto.querySelector('#imc-pular').onchange = () => this._avisoRepetidas();
    if (s.conferido) this._mostrarConferencia();
  },
  _qtd() { return this._s.gj.features.length; },
  _obrigatorio(cam, c) { return (c === 'nome' && ['bairros', 'distritos', 'setores', 'loteamentos'].includes(cam)) || (c === 'sigla' && cam === 'zonas'); },
  /** valor de uma coluna como texto: números inteiros sem ",0", acentos corrigidos se pedido */
  _valor(v) {
    if (v == null) return '';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
    let t = String(v).trim(); if (this._s && this._s.corrigir) t = this._utf8(t);
    if (/^-?\d+\.0+$/.test(t)) t = t.replace(/\.0+$/, '');
    return t;
  },
  /** a feição como vai ao servidor: geometria, campos mapeados e as colunas do arquivo */
  _feicao(f) {
    const s = this._s, campos = {}, atributos = {}, sit = this.SIT[s.camada];
    Object.keys(s.mapa).forEach(c => { const col = s.mapa[c]; if (!col) return; let v = this._valor((f.properties || {})[col]);
      if (c === 'situacao' && sit) { const k = this._chave(v).replace(/\s/g, ''), achou = sit.find(x => this._chave(x) === k); if (achou) v = achou; }
      campos[c] = v; });
    Object.keys(f.properties || {}).forEach(k => { const v = f.properties[k]; atributos[k] = typeof v === 'string' ? this._valor(v) : v; });
    return { geometry: f.geometry, campos, atributos };
  },
  /** partes de até 200 feições e até ~4 MB */
  _partes() {
    const fs = this._s.gj.features, out = []; let atual = [], ini = 0, bytes = 0;
    fs.forEach((f, i) => { const o = this._feicao(f), t = JSON.stringify(o).length;
      if (atual.length && (atual.length >= this.LOTE || bytes + t > this.MAX_BYTES)) { out.push({ ini, itens: atual }); atual = []; ini = i; bytes = 0; }
      atual.push(o); bytes += t; });
    if (atual.length) out.push({ ini, itens: atual });
    return out;
  },
  async _post(acao, corpo) {
    const C = this._C();
    const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/importacao/' + acao, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, C._cab()), body: JSON.stringify(corpo) });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : r.status === 403 ? 'só o perfil administrador importa' : (j && j.erro) || ('erro ' + r.status));
    return j;
  },
  _barra(id, frac) { const b = document.getElementById(id); if (!b) return; b.style.display = ''; b.firstChild.style.width = Math.round(Math.min(1, frac) * 100) + '%'; },

  /* ── conferir ──────────────────────────────────────────────────────────── */
  async conferir() {
    const s = this._s; if (!s) return;
    const bt = document.getElementById('imc-conf'); bt.disabled = true; this._msg('Conferindo…');
    try {
      const partes = this._partes(), itens = new Array(this._qtd());
      for (let p = 0; p < partes.length; p++) {
        const r = await this._post('conferir', { camada: s.camada, feicoes: partes[p].itens });
        r.itens.forEach(x => { itens[partes[p].ini + x.i] = x; });
        this._barra('imc-b1', (p + 1) / partes.length);
        if (!document.getElementById('imc-modal')) return;
      }
      s.conferido = { camada: s.camada, itens }; this._msg(''); this._mostrarConferencia();
    } catch (e) { this._msg('Conferência: ' + e.message, true); }
    if (document.getElementById('imc-conf')) document.getElementById('imc-conf').disabled = false;
  },
  _resumo(itens) {
    const ok = itens.filter(x => x && x.ok), dup = ok.filter(x => x.duplicada_de != null), rec = itens.map((x, i) => Object.assign({ n: i + 1 }, x)).filter(x => x && !x.ok);
    const motivos = {}; rec.forEach(x => { motivos[x.erro] = (motivos[x.erro] || 0) + 1; });
    return { ok: ok.length, dup: dup.length, rec, motivos };
  },
  /** feições aceitas na conferência (e ainda fora do cadastro) cuja geometria é idêntica à de uma feição anterior do mesmo arquivo: a conferência não grava nada,
   *  por isso o servidor não as vê como "já existentes"; ao gravar com "Pular" marcado, só a primeira de cada entra */
  _repetidas() {
    const s = this._s; if (!s || !s.conferido) return 0;
    if (s.conferido.rep == null) {
      const vistas = new Set(); let n = 0;
      s.conferido.itens.forEach((x, i) => {
        if (!x || !x.ok || x.duplicada_de != null) return;
        const g = (s.gj.features[i] || {}).geometry; if (!g) return;
        const k = g.type + JSON.stringify(g.coordinates);
        if (vistas.has(k)) n++; else vistas.add(k);
      });
      s.conferido.rep = n;
    }
    return s.conferido.rep;
  },
  _avisoRepetidas() {
    const el = document.getElementById('imc-rep-c'); if (!el) return;
    const n = this._repetidas(), C = this._C(), pb = document.getElementById('imc-pular'), pular = !pb || pb.checked;
    el.innerHTML = !n ? '' : '<div class="cdt-aviso" id="imc-rep" style="margin-top:6px">' + C.num(n, 0) + (n === 1 ? ' feição repete' : ' feições repetem') + ' a geometria de outra feição deste arquivo. ' +
      (pular ? 'Com “Pular as feições que já existem” marcado, só a primeira de cada entra no cadastro; as outras saem no relatório como já existentes. Contornos quase iguais (até 5 cm) também são pulados e não entram nesta conta.'
             : 'Com “Pular as feições que já existem” desmarcado, entram todas, repetidas inclusive.') + '</div>';
  },
  _mostrarConferencia() {
    const s = this._s, C = this._C(), E = x => this.esc(x), el = document.getElementById('imc-conf-res'); if (!el || !s.conferido) return;
    const r = this._resumo(s.conferido.itens), N = v => C.num(v, 0);
    el.innerHTML = '<table style="margin-top:6px" id="imc-res"><tr><th>Aceitas</th><td class="imc-n">' + N(r.ok - r.dup) + '</td></tr><tr><th>Já existem no cadastro (mesma geometria)</th><td class="imc-n">' + N(r.dup) + '</td></tr>' +
      '<tr><th>Recusadas</th><td class="imc-n">' + N(r.rec.length) + '</td></tr></table>' +
      (r.rec.length ? '<table style="margin-top:6px"><thead><tr><th>Motivo da recusa</th><th>Feições</th></tr></thead><tbody>' + Object.keys(r.motivos).sort((a, b) => r.motivos[b] - r.motivos[a]).map(m => '<tr><td>' + E(m) + '</td><td class="imc-n">' + N(r.motivos[m]) + '</td></tr>').join('') + '</tbody></table>' +
        '<div class="imc-cinza" style="margin-top:4px">Primeiras recusadas (nº da feição no arquivo): ' + r.rec.slice(0, 15).map(x => x.n).join(', ') + (r.rec.length > 15 ? '…' : '') + '</div>' : '') +
      '<div id="imc-rep-c"></div>' +
      '<button class="cdt-b" id="imc-ver" style="margin-top:6px">Ver no mapa</button> <span class="imc-cinza">verde: aceita · laranja: já existe · vermelho: recusada</span>';
    el.querySelector('#imc-ver').onclick = () => this.previaNoMapa();
    this._avisoRepetidas();
    const g = document.getElementById('imc-gravar'); if (g) g.disabled = !(r.ok > 0);
  },
  previaNoMapa() {
    const s = this._s, C = this._C(), m = C._map; if (!s || !s.conferido) return;
    this._tirarPrevia();
    const cor = i => { const x = s.conferido.itens[i]; return !x || !x.ok ? '#ec4647' : x.duplicada_de != null ? '#f47230' : '#00b894'; };
    let i = 0;
    this._previa = L.geoJSON(s.gj, { interactive: false, style: () => { const c = cor(i++); return { color: c, weight: 2, fillColor: c, fillOpacity: 0.15 }; } }).addTo(m);
    try { m.fitBounds(this._previa.getBounds(), { maxZoom: 18 }); } catch (_) {}
    const d = document.getElementById('imc-modal'); if (d) d.style.display = 'none';
    const b = document.createElement('div'); b.id = 'imc-volta'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>Prévia da importação</b> <button class="cdt-b" id="imc-volta-b">Voltar à importação</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('#imc-volta-b').onclick = () => { this._tirarPrevia(); const dd = document.getElementById('imc-modal'); if (dd) dd.style.display = ''; };
  },
  _tirarPrevia() { if (this._previa && this._C() && this._C()._map) this._C()._map.removeLayer(this._previa); this._previa = null; const b = document.getElementById('imc-volta'); if (b) b.remove(); },

  /* ── gravar, relatório e desfazer ──────────────────────────────────────── */
  async gravar() {
    const s = this._s, C = this._C(); if (!s || !s.conferido) return this._msg('Confira o arquivo antes de gravar.', true);
    const motivo = (document.getElementById('imc-mot').value || '').trim(); if (motivo.length < 5) return this._msg('Informe o motivo (pelo menos 5 caracteres).', true);
    const pular = document.getElementById('imc-pular').checked, r = this._resumo(s.conferido.itens);
    const n = r.ok - (pular ? r.dup + this._repetidas() : 0);
    if (!window.confirm('Incluir até ' + C.num(n, 0) + ' feições na camada ' + this._ent()[s.camada].rotulo + '? Fica no histórico e pode ser desfeito por aqui.')) return;
    const gb = document.getElementById('imc-gravar'), pb = document.getElementById('imc-parar'); gb.disabled = true; pb.style.display = ''; s.parar = false;
    const partes = this._partes(), res = { grupo: null, gravadas: [], recusadas: [], enviadas: 0, total: this._qtd() };
    this._msg('Gravando…');
    try {
      for (let p = 0; p < partes.length; p++) {
        if (s.parar) break;
        // só vai ao servidor o que passou na conferência (as recusadas ficam no relatório com o motivo dela)
        const envio = [], idx = [];
        partes[p].itens.forEach((o, k) => { const g = partes[p].ini + k, x = s.conferido.itens[g]; if (x && x.ok) { envio.push(o); idx.push(g); } else res.recusadas.push({ n: g + 1, erro: x ? x.erro : 'não conferida' }); });
        if (envio.length) {
          const r2 = await this._post('gravar', { camada: s.camada, motivo, origem: 'Importação: ' + s.arquivo, grupo: res.grupo, pular_duplicadas: pular, feicoes: envio });
          res.grupo = r2.grupo;
          r2.gravadas.forEach(x => res.gravadas.push({ n: idx[x.i] + 1, id: x.id }));
          r2.recusadas.forEach(x => res.recusadas.push({ n: idx[x.i] + 1, erro: x.erro }));
        }
        res.enviadas = partes[p].ini + partes[p].itens.length;
        this._barra('imc-b2', res.enviadas / res.total);
      }
      this._msg(s.parar ? 'Parado pelo administrador.' : '');
    } catch (e) { this._msg('Gravação interrompida: ' + e.message + '. O que já foi gravado está no relatório abaixo.', true); }
    pb.style.display = 'none'; s.feito = Object.assign(res, { camada: s.camada, motivo });
    this._relatorio();
    C.recarregar(); if (window.TerritoriosCadastro) TerritoriosCadastro.recarregar(); if (window.EdificacoesCadastro && EdificacoesCadastro.recarregar) EdificacoesCadastro.recarregar();
    if (window.ViabilidadeCadastro && ViabilidadeCadastro.recarregar) ViabilidadeCadastro.recarregar();
    await this._releResumo();
  },
  /** relê as contagens do cadastro (sem desligar as camadas); se o município não tinha cadastro, a barra passa a aparecer */
  async _releResumo() {
    const C = this._C(); if (!C || !C._ibge) return;
    if (C._resumo && !C._resumo.disponivel) { C._ibge = null; C.verificar(); return; }
    try { C._resumo = await C._get('/resumo'); } catch (_) {}
  },
  _relatorio() {
    const s = this._s, C = this._C(), E = x => this.esc(x), f = s.feito, el = document.getElementById('imc-fim'); if (!el) return;
    const motivos = {}; f.recusadas.forEach(x => { const m = String(x.erro).replace(/ \(nº \d+, mesma geometria\)$/, ' (mesma geometria)'); motivos[m] = (motivos[m] || 0) + 1; });
    const naoEnviadas = f.total - f.enviadas;
    el.innerHTML = '<div class="cdt-ok" style="margin-top:6px" id="imc-feito">' + C.num(f.gravadas.length, 0) + (f.gravadas.length === 1 ? ' feição incluída' : ' feições incluídas') + ' em ' + E(this._ent()[f.camada].rotulo) +
      '; ' + C.num(f.recusadas.length, 0) + ' recusada(s)' + (naoEnviadas ? '; ' + C.num(naoEnviadas, 0) + ' não enviada(s)' : '') + '.</div>' +
      (f.recusadas.length ? '<table><thead><tr><th>Motivo</th><th>Feições</th></tr></thead><tbody>' + Object.keys(motivos).map(m => '<tr><td>' + E(m) + '</td><td class="imc-n">' + C.num(motivos[m], 0) + '</td></tr>').join('') + '</tbody></table>' : '') +
      '<div class="cdt-acoes"><button class="cdt-b" id="imc-csv">⬇ Relatório (CSV)</button>' + (f.grupo && f.gravadas.length ? '<button class="cdt-b" id="imc-desf">↩ Desfazer esta importação</button>' : '') + '</div><div id="imc-desf-form"></div>';
    el.querySelector('#imc-csv').onclick = () => this.csv();
    if (el.querySelector('#imc-desf')) el.querySelector('#imc-desf').onclick = () => {
      const fm = document.getElementById('imc-desf-form');
      fm.innerHTML = '<div class="cdt-aviso" style="margin-top:6px">Retira do cadastro o que esta importação incluiu, menos o que foi alterado depois. Fica no histórico.</div><label>Motivo <input type="text" id="imc-dmot" maxlength="300" style="width:min(100%,360px)"></label> <button class="cdt-b cdt-pri" id="imc-dok">Desfazer</button>';
      fm.querySelector('#imc-dok').onclick = () => this.desfazer(fm.querySelector('#imc-dmot').value);
    };
  },
  csv() {
    const s = this._s, f = s && s.feito; if (!f) return;
    const q = v => { const t = v == null ? '' : String(v); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const linhas = f.gravadas.map(x => [x.n, 'incluída', x.id, '']).concat(f.recusadas.map(x => [x.n, 'recusada', '', x.erro])).sort((a, b) => a[0] - b[0]);
    const txt = '\ufeff' + ['feicao_no_arquivo', 'situacao', 'id_no_cadastro', 'motivo'].join(';') + '\r\n' + linhas.map(l => l.map(q).join(';')).join('\r\n') + '\r\n' +
      '# arquivo: ' + s.arquivo + ' · camada: ' + f.camada + ' · grupo: ' + (f.grupo || '') + ' · motivo: ' + f.motivo.replace(/[\r\n]/g, ' ') + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = 'importacao_' + f.camada + '_' + this._C()._ibge + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  },
  async desfazer(motivo) {
    const s = this._s, C = this._C(), f = s && s.feito; if (!f || !f.grupo) return;
    motivo = String(motivo || '').trim(); if (motivo.length < 5) return this._msg('Informe o motivo para desfazer (pelo menos 5 caracteres).', true);
    try {
      const r = await this._post('desfazer', { camada: f.camada, grupo: f.grupo, motivo });
      const fm = document.getElementById('imc-desf-form');
      if (fm) fm.innerHTML = '<div class="cdt-ok" style="margin-top:6px" id="imc-desfeito">Importação desfeita: ' + C.num(r.retiradas, 0) + ' feição(ões) retirada(s) do cadastro' +
        (r.alteradas_depois ? '; ' + C.num(r.alteradas_depois, 0) + ' ficaram porque foram alteradas depois' : '') + '.</div>';
      const b = document.getElementById('imc-desf'); if (b) b.remove();
      C.recarregar(); if (window.TerritoriosCadastro) TerritoriosCadastro.recarregar(); await this._releResumo();
    } catch (e) { this._msg('Desfazer: ' + e.message, true); }
  },
};

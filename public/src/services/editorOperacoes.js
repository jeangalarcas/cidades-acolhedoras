/* SGA — editor: camada ativa, operações espaciais com prévia e subdivisão de quadras
 *
 * F096 (Luiziana nº 252 e 253; Treze de Maio nº 225; Planalto nº 80, obrigatório): a camada ativa é o desenho ou uma camada do município. Com a camada do município,
 *   as ferramentas que não servem para o tipo dela ficam desligadas, as feições são trazidas para o editor e a gravação vai direto para o banco: as mudadas, as novas
 *   selecionadas e, com motivo, as que saíram do desenho. A feição que outra pessoa mudou nesse meio-tempo é recusada pelo servidor.
 * F112 (Luiziana nº 320 a 324; Treze de Maio nº 287 a 291): união, subtração, interseção, envoltório e agregação; prévia no mapa; substituir ou manter as feições de
 *   origem; e descartar, preservar da primeira ou mesclar os atributos.
 * F109 (Luiziana nº 290; Treze de Maio nº 258): lotes pela subdivisão da quadra, em uma ou duas fileiras, por quantidade (áreas iguais) ou pela testada.
 */
const GeomSubdivisao = {
  area(r) { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += (a[0] - r[0][0]) * (b[1] - r[0][1]) - (b[0] - r[0][0]) * (a[1] - r[0][1]); } return Math.abs(s) / 2; },
  /** a parte do polígono em que a coordenada k (0 ou 1) fica entre de e ate; serve para medir a área também no polígono côncavo */
  corta(r, k, de, ate) {
    const meio = (v, lim, sinal) => { const o = []; v.forEach((b, i) => { const a = v[(i + v.length - 1) % v.length], da = sinal * (a[k] - lim), db = sinal * (b[k] - lim); if ((da > 0) !== (db > 0) && da !== db) { const t = da / (da - db); o.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); } if (db >= 0) o.push(b); }); return o; };
    return meio(meio(r, de, 1), ate, -1);
  },
  /** as posições dos cortes que dão n partes de área igual ao longo da coordenada k */
  iguais(r, k, n) {
    const v = r.map(p => p[k]), a = Math.min(...v), b = Math.max(...v), T = this.area(r), o = [];
    for (let j = 1; j < n; j++) { let x = a, y = b; for (let i = 0; i < 60; i++) { const m = (x + y) / 2; if (this.area(this.corta(r, k, a - 1, m)) < T * j / n) x = m; else y = m; } o.push((x + y) / 2); }
    return o;
  },
  /** quadra (vértices no plano, sem repetir o primeiro) em lotes. o: { aresta: a da frente, fileiras: 1 ou 2, n: lotes por fileira, ou testada: m }.
   *  Devolve [{ fileira, caixa: [s0, t0, s1, t1] }] e a volta para o plano: os lotes são a quadra dentro de cada caixa. A segunda fileira numera de volta */
  caixas(r, o) {
    const a = r[o.aresta], b = r[(o.aresta + 1) % r.length], L_ = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(L_ > 0)) throw new Error('A frente escolhida não tem comprimento.');
    const u = [(b[0] - a[0]) / L_, (b[1] - a[1]) / L_], ida = p => [(p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1], (p[1] - a[1]) * u[0] - (p[0] - a[0]) * u[1]], volta = q => [a[0] + q[0] * u[0] - q[1] * u[1], a[1] + q[0] * u[1] + q[1] * u[0]];
    const v = r.map(ida), T = v.map(p => p[1]), t0 = Math.min(...T) - 1, t1 = Math.max(...T) + 1, dentro = v.reduce((s, p) => s + p[1], 0) >= 0, meio = o.fileiras === 2 ? this.iguais(v, 1, 2)[0] : null;
    // a fileira da frente é a que tem a aresta escolhida, esteja a quadra de um lado ou do outro dela
    const fx = meio == null ? [[t0, t1]] : dentro ? [[t0, meio], [meio, t1]] : [[meio, t1], [t0, meio]], out = [];
    fx.forEach(([de, ate], f) => {
      const p = this.corta(v, 1, de, ate), S = p.map(x => x[0]), s0 = Math.min(...S), s1 = Math.max(...S); let c;
      if (o.testada) { c = []; const n = Math.max(1, Math.floor((s1 - s0) / o.testada + 1e-6)); for (let i = 1; i < n; i++) c.push(s0 + i * o.testada); } else c = this.iguais(p, 0, o.n);
      const m = [s0 - 1].concat(c, [s1 + 1]), l = m.slice(1).map((x, i) => ({ fileira: f + 1, caixa: [m[i], de, x, ate] })); if (f) l.reverse(); out.push(...l);
    });
    return { lotes: out, v, volta };
  },
};
window.GeomSubdivisao = GeomSubdivisao;

Object.assign(EditorMapa, {
  VINCULOS: ['cad_id', 'cad_origem', 'cad_feicao', 'cad_camada', 'mun_camada', 'mun_id', 'mun_versao', 'guia', 'origem'],
  _ativa: null,          // a camada do município em edição: { id, nome, geometria }; nulo: o desenho
  _abertas: {},          // por camada: Map(nº da feição → { versao, geo }) do que foi trazido do banco nesta sessão
  _op: null,             // prévia: { feats, tira, texto, camada (no mapa), sel }
  NOME_TIPO: { ponto: 'pontos', linha: 'linhas', poligono: 'polígonos', mista: 'pontos, linhas e polígonos' },

  /** a camada ativa aceita este tipo de geometria? */
  _aceita(t) { return !this._ativa || this._ativa.geometria === 'mista' || this._ativa.geometria === t; },
  _semVinculos(p) { const o = Object.assign({}, p); this.VINCULOS.forEach(k => { delete o[k]; }); return o; },
  /** as selecionadas, na ordem em que foram selecionadas */
  _naOrdem() { return [...this._sel].map(i => this._fg.getLayer(i)).filter(Boolean); },

  /* ── camada ativa ───────────────────────────────────────────────────── */
  _editaveisMun() { const M = window.CamadasMunicipio, c = M && M._cfg && M._ibge === M._ibgeAtual() ? M._cfg : null; return c && c.pode_gravar ? c.camadas : []; },
  /** a lista de camadas é buscada uma vez, quando o editor abre */
  async _lerCamadas() { const M = window.CamadasMunicipio; if (!M || !window.CadastroMapa || !CadastroMapa._logado() || this._lendo) return; this._lendo = true; try { await M.listar(); } catch (_) {} this._lendo = false; this._desenhar(); },
  _htmlAtiva(n, nSel) {
    const cs = this._editaveisMun(), a = this._ativa, op = (v, t, on) => '<option value="' + v + '"' + (on ? ' selected' : '') + '>' + this.esc(t) + '</option>';
    return '<div class="edm-nota"><label>Camada ativa: ' + (cs.length ? '<select id="edo-ativa" style="max-width:190px" onchange="EditorMapa.ativar(this.value)">' + op('', 'Desenho', !a) + cs.map(c => op(c.id, c.nome, a && a.id === c.id)).join('') + '</select>' : '<b>Desenho</b>') + '</label>' +
      (a ? ' (' + this.NOME_TIPO[a.geometria] + ')' : '') + ' · ' + n + (n === 1 ? ' feição' : ' feições') + ' · ' + nSel + ' selecionada' + (nSel === 1 ? '' : 's') + '. Clique numa feição para selecionar (vale mais de uma).</div>';
  },
  ativar(id) {
    const c = this._editaveisMun().find(x => String(x.id) === String(id)); this._encerrarModo(true); if (this._cap) this._pararCaptura();
    this._ativa = c ? { id: c.id, nome: c.nome, geometria: c.n_feicoes ? c.geometria : 'mista' } : null; this._status(c ? 'Traga as feições da camada para o editor ou desenhe uma nova.' : ''); this._desenhar();
  },
  async _abrirDaCamada(filtro) {
    const M = CamadasMunicipio, a = this._ativa, r = await M._req('GET', '/camada/' + a.id + '/edicao?' + filtro); if (this._ativa !== a) return null;
    a.geometria = r.camada.geometria; const ab = this._abertas[a.id] = this._abertas[a.id] || new Map(), ja = new Set(); this._fg.eachLayer(l => { const p = l.feature.properties; if (p.mun_camada === a.id) ja.add(p.mun_id); });
    const novas = r.features.filter(f => !ja.has(f.id)); this._incluir(novas.map(f => ({ type: 'Feature', properties: Object.assign({}, f.properties, { mun_camada: a.id, mun_id: f.id, mun_versao: f.versao }), geometry: f.geometry })), false);
    this._fg.eachLayer(l => { const p = l.feature.properties; if (p.mun_camada === a.id && novas.some(f => f.id === p.mun_id)) ab.set(p.mun_id, { versao: p.mun_versao, geo: this._geoDe(l) }); });
    if (M._no[a.id]) { this._religar = a.id; M.desligar(a.id); }          // o desenho antigo não fica por baixo do que está em edição
    this._desenhar(); return { novas, cortou: r.cortou, limite: r.limite };
  },
  _geoDe(l) { return JSON.stringify(l.toGeoJSON(10).geometry); },
  async trazerCamada() {
    const b = this._map.getBounds(), v = [Math.max(-180, b.getWest()), Math.max(-90, b.getSouth()), Math.min(180, b.getEast()), Math.min(90, b.getNorth())].map(x => x.toFixed(7)).join(',');
    try { const r = await this._abrirDaCamada('bbox=' + v); if (r) this._status(r.cortou ? 'A tela tem mais de ' + r.limite + ' feições: vieram as primeiras. Aproxime o mapa para trazer as demais.' : r.novas.length + (r.novas.length === 1 ? ' feição trazida' : ' feições trazidas') + ' da camada.', r.cortou); }
    catch (e) { this._status(e.message, true); }
  },
  /** do painel da feição: abre o editor com ela, na camada dela */
  async editarFeicao(cam, fid) {
    if (!document.getElementById('edm-painel')) this.abrir(); if (!document.getElementById('edm-painel')) return; if (!this._ativa || this._ativa.id !== cam) this.ativar(cam); if (!this._ativa) return;
    CamadasMunicipio.fecharPainel();
    try { await this._abrirDaCamada('feicao=' + fid); const l = this._fg.getLayers().find(x => x.feature.properties.mun_camada === cam && x.feature.properties.mun_id === fid); if (!l) return this._status('A feição não está mais na camada.', true); this._sel.clear(); this._sel.add(L.stamp(l)); this._realcar(); this._desenhar(); this._status('Feição nº ' + fid + ' no editor. Depois de mudar, grave na camada.'); }
    catch (e) { this._status(e.message, true); }
  },
  /** o que a gravação levaria: as mudadas, as que saíram do desenho e as novas selecionadas */
  _pendentes() {
    const a = this._ativa, ab = this._abertas[a.id] || new Map(), o = { alterar: [], incluir: [], excluir: [], fora: 0, camadas: [] }, vistas = new Set();
    this._fg.eachLayer(l => {
      const p = l.feature.properties, dela = p.mun_camada === a.id && !vistas.has(p.mun_id);
      if (dela) { vistas.add(p.mun_id); const x = ab.get(p.mun_id); if (!x || x.geo !== this._geoDe(l)) o.alterar.push({ id: p.mun_id, versao: p.mun_versao, geometry: l.toGeoJSON(10).geometry }); o.camadas.push(l); return; }
      if (!this._sel.has(L.stamp(l)) || p.guia) return; if (!this._aceita(this._tipo(l))) { o.fora++; return; } o.incluir.push({ type: 'Feature', properties: this._semVinculos(p), geometry: l.toGeoJSON(10).geometry }); o.camadas.push(l);
    });
    ab.forEach((x, id) => { if (!vistas.has(id)) o.excluir.push({ id, versao: x.versao }); }); return o;
  },
  _htmlGravarCamada(V) {
    const a = this._ativa, p = this._pendentes(), n = p.alterar.length + p.incluir.length + p.excluir.length, q = (k, um, mais) => k + ' ' + (k === 1 ? um : mais);
    return '<h4>Gravar na camada “' + this.esc(a.nome) + '”</h4><div class="edm-caixa"><div class="edm-linha"><button class="edm-b" id="edo-trazer" onclick="EditorMapa.trazerCamada()">⇩ Trazer as feições desta tela</button></div>' +
      '<div class="edm-nota" id="edo-pend">' + q(p.alterar.length, 'mudada', 'mudadas') + ' · ' + q(p.incluir.length, 'nova selecionada', 'novas selecionadas') + ' · ' + q(p.excluir.length, 'retirada do desenho, que sai da camada', 'retiradas do desenho, que saem da camada') + (p.fora ? ' · ' + q(p.fora, 'selecionada é de outro tipo e não entra', 'selecionadas são de outro tipo e não entram') : '') + '</div>' +
      '<div class="edm-linha"><label>Motivo <input type="text" id="edo-mot" style="width:230px" maxlength="300" placeholder="' + (p.excluir.length ? 'obrigatório para retirar' : 'opcional') + '" value="' + V('edo-mot', '') + '"></label></div>' +
      '<div class="edm-linha"><button class="edm-b edm-pri" id="edo-gravar" onclick="EditorMapa.gravarCamada()"' + (n ? '' : ' disabled') + '>💾 Gravar na camada</button></div></div>';
  },
  async gravarCamada() {
    this._encerrarModo(true); const a = this._ativa, p = this._pendentes(), motivo = String((document.getElementById('edo-mot') || {}).value || '').trim(), M = CamadasMunicipio; if (!a || this._gravando) return;
    if (p.excluir.length && motivo.length < 5) return this._status('Informe o motivo para retirar feições da camada (pelo menos 5 caracteres).', true);
    if (p.excluir.length && !window.confirm('Gravar em “' + a.nome + '” e retirar da camada ' + p.excluir.length + (p.excluir.length === 1 ? ' feição' : ' feições') + ', com os registros e os anexos?')) return;
    this._gravando = true; this._status('Gravando…');
    try {
      const r = await M._req('POST', '/camada/' + a.id + '/edicao', { incluir: p.incluir, alterar: p.alterar, excluir: p.excluir, motivo });
      p.camadas.forEach(l => { this._sel.delete(L.stamp(l)); this._fg.removeLayer(l); }); delete this._abertas[a.id]; delete this._vals['edo-mot']; const e = document.getElementById('edo-mot'); if (e) e.removeAttribute('id'); a.geometria = r.camada.n_feicoes ? r.camada.geometria : 'mista'; this._registrar();
      this._hist = [this._estado()]; this._pos = 0;          // desfazer não traz de volta o que já está gravado, com a versão velha
      await M.listar(); await M.ligar(a.id); this._religar = null; const q = (k, t) => (k ? [k + ' ' + t + (k === 1 ? '' : 's')] : []); this._status('Gravado: ' + (q(r.alteradas, 'alterada').concat(q(r.incluidas.length, 'incluída'), q(r.excluidas, 'retirada')).join(', ') || 'nada mudou') + '. A camada está no mapa.'); this._desenhar();
    } catch (e) { this._status(e.message, true); } finally { this._gravando = false; }
  },
  /** ao fechar o editor, a camada que saiu do mapa para a edição volta */
  _sairDaCamada() { this._descartar(); if (this._religar) { const i = this._religar; this._religar = null; if (window.CamadasMunicipio && CamadasMunicipio._dados(i)) CamadasMunicipio.ligar(i); } },

  /* ── operações com prévia ───────────────────────────────────────────── */
  OPER: { unir: 'união', subtrair: 'subtração', intersecao: 'interseção', envoltorio: 'envoltório', agregar: 'agregação' },
  _htmlOperacoes(B, V, sel, nPol) {
    const s = (id, t, os) => '<label>' + t + ' <select id="' + id + '">' + os.map(([v, r]) => '<option value="' + v + '"' + (V(id, '') === v ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></label>', tp = new Set(sel.map(l => this._tipo(l)));
    return '<div class="edm-linha">' + B('Agregar', "operar('agregar')", 'Junta as feições numa só, de várias partes, sem dissolver as divisas', '', sel.length >= 2 && tp.size === 1) + '<label><input type="checkbox" id="edo-previa"' + (this._vals['edo-previa'] ? ' checked' : '') + '> ver a prévia antes</label></div>' +
      '<div class="edm-linha">' + s('edo-attr', 'Atributos do resultado', [['', 'descartar'], ['primeira', 'os da primeira selecionada'], ['mesclar', 'mesclar os de todas']]) + s('edo-fontes', 'Feições de origem', [['', 'padrão da operação'], ['tirar', 'substituir'], ['manter', 'manter']]) + '</div>' +
      '<div class="edm-linha"><label>Quadra em lotes: <input type="text" id="edo-n" value="' + V('edo-n', '10') + '"> por fileira, ou testada de <input type="text" id="edo-test" value="' + V('edo-test', '') + '"> m</label>' + s('edo-fil', 'fileiras', [['1', '1'], ['2', '2']]) + '<label>do lote nº <input type="text" id="edo-ini" value="' + V('edo-ini', '1') + '"></label></div>' +
      '<div class="edm-linha">' + B('▤ Dividir pela maior frente', 'subdividir()', 'A frente é o lado mais comprido da quadra selecionada', '', nPol === 1 && sel.length === 1) + B('▤ Escolher a frente', 'escolherFrente()', 'Clique no lado da quadra que é a frente dos lotes', this._modoCurva === 'frente' ? ' edm-on' : '', nPol === 1 && sel.length === 1) + '</div>' +
      (this._op ? '<div class="edm-caixa" id="edo-prev"><div class="edm-nota">' + this.esc(this._op.texto) + '</div><div class="edm-linha">' + B('✓ Aplicar', 'aplicarPrevia()', '', ' edm-pri') + B('Descartar', 'descartarPrevia()') + '</div></div>' : '');
  },
  /** os atributos do resultado, pela regra escolhida; ao mesclar, valores diferentes do mesmo campo ficam juntos, separados por ponto e vírgula */
  _atributos(ls, regra) {
    const ps = ls.map(l => this._semVinculos(l.feature.properties || {})); if (regra === 'primeira') return ps[0] || {}; if (regra !== 'mesclar') return {};
    const o = {}; ps.forEach(p => Object.keys(p).forEach(k => { if (p[k] == null || p[k] === '') { if (!(k in o)) o[k] = p[k]; return; } if (o[k] == null || o[k] === '') { o[k] = p[k]; return; } const ja = String(o[k]).split('; '); if (!ja.includes(String(p[k]))) o[k] = ja.concat(String(p[k])).join('; '); })); return o;
  },
  operar(op) {
    const sel = this._naOrdem(), so = op === 'envoltorio' || op === 'agregar', pols = sel.filter(l => this._tipo(l) === 'poligono'), usa = so ? sel : pols, fs = usa.map(l => l.toGeoJSON(10)), nome = this.OPER[op]; let g = null;
    try {
      if (op === 'envoltorio') g = turf.convex(turf.featureCollection(fs));
      else if (op === 'agregar') {
        const t = new Set(sel.map(l => this._tipo(l))); if (sel.length < 2 || t.size !== 1) return this._status('Selecione duas feições ou mais, do mesmo tipo.', true); const T = { ponto: 'MultiPoint', linha: 'MultiLineString', poligono: 'MultiPolygon' }[[...t][0]];
        g = { geometry: { type: T, coordinates: fs.flatMap(f => (f.geometry.type.startsWith('Multi') ? f.geometry.coordinates : [f.geometry.coordinates])) } };
      } else if (pols.length < 2) return this._status('Selecione dois polígonos ou mais.', true);
      else g = { unir: x => turf.union(x), subtrair: x => turf.difference(x), intersecao: x => turf.intersect(x) }[op](turf.featureCollection(fs));
    } catch (e) { return this._status('A operação falhou: ' + e.message, true); }
    if (!g || !g.geometry) return this._status(op === 'intersecao' ? 'Os polígonos não têm área em comum.' : 'A operação não gerou polígono.', true);
    const v = i => (document.getElementById(i) || {}).value || '', regra = v('edo-attr'), f = v('edo-fontes'), tira = f === 'tirar' || (!f && op !== 'envoltorio') ? usa : [], origem = tira.length ? this._origens(usa) : [];
    const r = { feats: [{ type: 'Feature', properties: Object.assign({}, this._atributos(usa, regra), { origem: nome }, origem.length ? { cad_origem: origem } : {}), geometry: g.geometry }], tira, texto: 'Prévia da ' + nome + ' de ' + usa.length + ' feições' + (tira.length ? ', que saem do desenho.' : ', que continuam no desenho.'),
      feito: 'Resultado ' + (op === 'envoltorio' ? 'do ' : 'da ') + nome + ' criado' + (tira.length ? '; ' + (op === 'agregar' ? 'as feições' : 'os polígonos') + ' de origem saíram do desenho (Desfazer recupera).' : '.') }; if (op === 'envoltorio') r.texto = r.texto.replace('da envoltório', 'do envoltório');
    if ((document.getElementById('edo-previa') || {}).checked) this._prever(r); else this._aplicar(r);
  },
  _prever(r) {
    this._descartar(); r.sel = [...this._sel].sort().join(','); r.camada = L.geoJSON({ type: 'FeatureCollection', features: r.feats }, { interactive: false, pmIgnore: true, style: { color: '#6a1b9a', weight: 3, dashArray: '7 5', fillColor: '#ab47bc', fillOpacity: 0.3 }, pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 8, pmIgnore: true, interactive: false }) }).addTo(this._map);
    r.camada.eachLayer(l => { l.feature = Object.assign({}, l.feature, { geometry: null }); });          // a prévia não serve de encaixe
    this._op = r; this._status('Confira a prévia no mapa e escolha aplicar ou descartar.'); this._desenhar();
  },
  _descartar() { if (this._op) { this._op.camada.remove(); this._op = null; return true; } return false; },
  descartarPrevia() { if (this._descartar()) { this._status('Prévia descartada: nada mudou.'); this._desenhar(); } },
  aplicarPrevia() { const r = this._op; if (!r) return; this._descartar(); this._aplicar(r); },
  _aplicar(r) { r.tira.forEach(l => { this._sel.delete(L.stamp(l)); this._fg.removeLayer(l); }); this._sel.clear(); this._incluir(r.feats, true); this._status(r.feito); },

  /* ── quadra em lotes ────────────────────────────────────────────────── */
  async escolherFrente() {
    const l = this._selecionadas()[0]; await this._utm(this._lonDe(l));
    this._capturar('frente', 1, () => 'Clique no lado da quadra que é a frente dos lotes.', async pts => { const x = this._arestaEm(pts[0], [l], Math.max(16, this.tolEncaixe)); if (!x) throw new Error('Não há lado da quadra nesse ponto.'); await this.subdividir(x.i); }, true);
  },
  async subdividir(aresta) {
    const l = this._selecionadas().find(x => this._tipo(x) === 'poligono'); if (!l) return this._status('Selecione a quadra (um polígono).', true); const g = l.toGeoJSON(10).geometry;
    if (g.type !== 'Polygon' || g.coordinates.length !== 1) return this._status('A subdivisão atende polígono simples (sem furo e de uma parte só).', true);
    const n = this._n('edo-n', NaN), t = this._n('edo-test', 0), ini = this._n('edo-ini', 1), fil = +((document.getElementById('edo-fil') || {}).value || 1);
    if (t < 0 || Number.isNaN(t) || (!t && !(Number.isInteger(n) && n >= 1 && n <= 200))) return this._status('Informe de 1 a 200 lotes por fileira, ou a testada em metros.', true); if (!(Number.isInteger(ini) && ini >= 1)) return this._status('O número do primeiro lote é um inteiro a partir de 1.', true);
    const u = await this._utm(this._lonDe(l)), r = g.coordinates[0].slice(0, -1).map(c => u.ida(c)), lado = i => Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]), i0 = Number.isInteger(aresta) ? aresta : r.reduce((m, _, i) => (lado(i) > lado(m) ? i : m), 0);
    let c; try { c = GeomSubdivisao.caixas(r, { aresta: i0, fileiras: fil, n, testada: t || null }); } catch (e) { return this._status(e.message, true); } if (c.lotes.length > 400) return this._status('Testada curta demais para esta quadra: passaria de 400 lotes.', true);
    const Q = turf.polygon([c.v.concat([c.v[0]])]), p = l.feature.properties || {}, casas = Math.max(2, String(ini + c.lotes.length - 1).length), areas = [], feats = []; let partes = 0;
    c.lotes.forEach((x, k) => {
      const [a, b, d, e] = x.caixa, z = turf.intersect(turf.featureCollection([Q, turf.polygon([[[a, b], [d, b], [d, e], [a, e], [a, b]]])])); if (!z) return; const m = z.geometry.type === 'MultiPolygon', ps = m ? z.geometry.coordinates : [z.geometry.coordinates]; if (m) partes++;
      const area = ps.reduce((s, y) => s + GeomSubdivisao.area(y[0].slice(0, -1)), 0), num = String(ini + k).padStart(casas, '0'); areas.push(area);
      feats.push({ type: 'Feature', properties: { nome: 'Lote ' + num, cod_lote: num, quadra: p.quadra || p.nome || null, area_m2: Math.round(area * 100) / 100 }, geometry: { type: z.geometry.type, coordinates: (y => (m ? y : y[0]))(ps.map(y => y.map(an => an.map(q => u.volta(c.volta(q)))))) } });
    });
    const m2 = x => this.num(x, 2) + ' m²', f = (document.getElementById('edo-fontes') || {}).value === 'manter' ? [] : [l];
    this._prever({ feats, tira: f, texto: feats.length + (feats.length === 1 ? ' lote' : ' lotes') + ', de ' + m2(Math.min(...areas)) + ' a ' + m2(Math.max(...areas)) + '; a soma é ' + m2(areas.reduce((a, b) => a + b, 0)) + '.' + (t ? ' O último de cada fileira fica com a sobra.' : '') + (partes ? ' Atenção: ' + partes + ' ficou em mais de uma parte, pela forma da quadra.' : ''),
      feito: feats.length + ' lotes criados' + (f.length ? '; a quadra saiu do desenho (Desfazer recupera).' : '.') + ' Para o cadastro, grave na camada Lotes.' });
  },
});

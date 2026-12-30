/**
 * SGA — Camadas vetoriais do município (F035: Luiziana nº 48 a 51, Treze de Maio nº 67 a 70) (src/services/camadasMunicipio.js)
 *
 * Janela "Camadas do município" (botão no grupo GIS da barra do mapa):
 *   - lista as camadas gravadas do município (nome, descrição, tipo, feições, quem atualizou);
 *   - importa um arquivo GeoJSON (ou Shapefile .zip, lido por FerramentasMapa.lerArquivo) como camada nova, em partes;
 *   - exporta a camada inteira em GeoJSON; altera as propriedades (nome e descrição); exclui, com motivo;
 *   - liga a camada no mapa: ela entra também em "Camadas e estilos", com estilo, rótulos e os outros formatos de exportação.
 * Publicação (F036: Luiziana nº 52 a 54; Treze de Maio nº 71, 72 e 78): cada camada tem um estado (rascunho, pendente, privado, publicado) e
 *   a marca "ligada ao abrir o mapa". Rascunho e pendente só aparecem para quem grava camadas; privado, para os usuários do município;
 *   publicado, também na consulta pública (consulta.html). A camada marcada é ligada sozinha quando o mapa do município abre.
 * Pastas (F039: Luiziana nº 64 a 67; Treze de Maio nº 77): o município escolhe ver as camadas em lista simples ou em pastas e subpastas, com uma
 *   árvore para as camadas vetoriais e outra para as camadas base (que são ligadas no painel "Camadas e estilos", camadasBase.js); quem grava
 *   camadas cria, renomeia, move e exclui pastas e põe as camadas nelas. Excluir uma pasta não exclui camada.
 * Faixas de zoom (F037: Luiziana nº 55 a 57; Treze de Maio nº 73, 74 e 79): cada camada tem a faixa do desenho (em que zoom ela aparece) e a da
 *   fonte de dados (em que zoom as feições são buscadas no servidor), gravadas nas propriedades. Fora da faixa a camada continua ligada, mas
 *   sem desenho e sem pedido; além do zoom máximo da fonte valem as feições buscadas para esse zoom (a área que a tela cobriria nele).
 * Atributos (F038: Luiziana nº 58 e 60; Treze de Maio nº 75): cada campo da camada pode ter um nome de apresentação, gravado nas propriedades e mostrado
 *   no lugar da chave (que não muda). Tudo é mostrado como texto.
 * Painel da feição (F043: Luiziana nº 73; Treze de Maio nº 82): o clique numa feição abre o painel lateral dela, com os atributos (que quem grava
 *   camadas edita ali mesmo), os registros vinculados, os anexos, o estilo próprio
 *   da feição (Luiziana nº 74 e 75; Treze de Maio nº 83 e 84) e o histórico de alterações.
 * Camadas territoriais (F044: Nova Prata NP16): a camada pode ter um tipo (perímetro urbano, faixas de domínio, passeios, redes, ciclovias), que dá a cor dela; o
 *   quadro da janela reúne os tipos com os logradouros, os bairros e o zoneamento, que são do cadastro, e diz o que o município já tem.
 * Estilos em três níveis (F048: Luiziana nº 90 a 94; Treze de Maio nº 99 a 103): em “Estilos”, o geral da camada e os das faixas de zoom, gravados no servidor
 *   para todos; vale o da feição, depois o da faixa, depois o geral, depois o padrão.
 * Servidor: /api/camadas (server/routes/camadasVetoriais.js). Importar, alterar e excluir pedem a permissão "camadas_gravar".
 * Camada de até 5.000 feições vem inteira; maior, vem a área do mapa e recarrega quando o mapa para.
 */
window.CamadasMunicipio = {
  _cfg: null,          // a lista do servidor: { pode_gravar, limites, camadas }
  _ibge: null,         // município a que _cfg e _no pertencem
  _no: {},             // camadas ligadas no mapa: id → { camada (L.geoJSON), d (linha da lista), tudo, cortou, erro, ctrl,
                       //   dados (a camada pequena inteira), vista (área já buscada da grande), nivel (zoom dos dados, além do máximo da fonte) }
  _ouvindo: null, _t: null, _linha: null, _enviando: false,
  _pastas: null,       // o modo de apresentação e as pastas do município: { modo, pastas, camadas }; nulo quando o servidor não tem as pastas
  _bases: null,        // as camadas base do município e a árvore de pastas delas: { modo, pastas, camadas: [{ id, nome, grupo, ativo, pasta_id }] }
  _pacao: null,        // a ação aberta numa pasta ou numa camada: { modo, id, tipo (a árvore: vetorial ou base) }
  _fechadas: {},       // pastas recolhidas na janela: id → true
  _abertoPara: null, _tentativas: 0, _relogio: null,          // município cujas camadas "ligadas ao abrir" já foram ligadas
  TUDO_ATE: 5000, MAX_BYTES: 6 * 1024 * 1024, COR: '#b3541e',
  TIPOS: { ponto: 'pontos', linha: 'linhas', poligono: 'polígonos', mista: 'mista' },
  ESTADOS: { rascunho: 'Rascunho', pendente: 'Pendente', privado: 'Privado', publicado: 'Publicado' },
  ZOOM: [['zoom_min', 'cmup-zmin'], ['zoom_max', 'cmup-zmax'], ['zoom_fonte_min', 'cmup-fzmin'], ['zoom_fonte_max', 'cmup-fzmax']],
  QUEM_VE: { rascunho: 'só quem grava camadas', pendente: 'só quem grava camadas', privado: 'usuários do município, com login', publicado: 'todos, também na consulta pública, sem login' },

  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); },
  num(v) { return Number(v).toLocaleString('pt-BR'); },
  _mapa() { return (window.CamadasMapa && CamadasMapa._map) || (window.CadastroMapa && CadastroMapa._map) || null; },
  _api() { return (window.CadastroMapa && CadastroMapa._API) || (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com'; },
  _cab() { return (window.Auth && Auth.headers) ? Auth.headers() : {}; },
  _logado() { return !!(window.Auth && Auth.token && Auth.token()); },
  _ibgeAtual() { const i = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(i)) ? String(i) : null; },
  _url(caminho) { return this._api() + '/api/camadas/' + this._ibge + caminho; },
  async _req(metodo, caminho, corpo) {
    const r = await fetch(this._url(caminho), { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, this._cab()), body: corpo ? JSON.stringify(corpo) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error((j && j.erro) || ('erro ' + r.status)); e.status = r.status; throw e; }
    return j;
  },
  /** nome do arquivo exportado: o mesmo do servidor (sem acentos nem sinais) */
  nomeArquivo(nome) {
    return (String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'camada') + '.geojson';
  },

  /* ── faixas de zoom ───────────────────────────────────────────────────── */
  /** o que as faixas da camada fazem no zoom z: fora ('aproxime', 'afaste' ou null), de (primeiro zoom em que aparece: o maior dos dois
   *  mínimos), ate (último: o máximo do desenho) e acima (quantos níveis o mapa está além do máximo da fonte de dados) */
  faixa(c, z) {
    const de = Math.max(c.zoom_min == null ? -1 : c.zoom_min, c.zoom_fonte_min == null ? -1 : c.zoom_fonte_min), ate = c.zoom_max == null ? Infinity : c.zoom_max;
    return { fora: z < de ? 'aproxime' : z > ate ? 'afaste' : null, de, ate, acima: c.zoom_fonte_max == null ? 0 : Math.max(0, z - c.zoom_fonte_max) };
  },
  /** "zoom: desenho 12 a 18 · dados a partir do 10"; vazio quando a camada não tem faixa */
  resumoZoom(c) {
    const f = (a, b) => (a != null && b != null ? a + ' a ' + b : a != null ? 'a partir do ' + a : b != null ? 'até o ' + b : '');
    const d = f(c.zoom_min, c.zoom_max), g = f(c.zoom_fonte_min, c.zoom_fonte_max);
    return d || g ? 'zoom: ' + [d && 'desenho ' + d, g && 'dados ' + g].filter(Boolean).join(' · ') : '';
  },

  /* ── atributos ────────────────────────────────────────────────────────── */
  /** o valor de um atributo a partir do texto digitado: vazio vira "sem valor"; quando o valor de antes era número ou sim/não e o texto
   *  serve, o tipo continua; no resto, texto */
  valorDe(texto, antes) {
    const t = String(texto).trim();
    if (t === '') return null;
    if (typeof antes === 'number' && /^-?\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
    if (typeof antes === 'boolean' && /^(true|sim|false|n[aã]o)$/i.test(t)) return /^(true|sim)$/i.test(t);
    return t;
  },
  /** os atributos da feição do painel, na ordem dos campos da camada, com o nome de apresentação no lugar da chave */
  _verAtributos() {
    const { id, l } = this._pf, d = this._no[id].d, E = x => this.esc(x), pr = l.feature.properties || {}, cs = d.campos || [], nm = d.nomes_campos;
    // os atributos na ordem em que apareceram no arquivo (o banco guarda o JSON em outra ordem)
    const linhas = cs.filter(k => k in pr).concat(Object.keys(pr).filter(k => !cs.includes(k))).map(k => '<tr><th title="' + E(k) + '">' + E(nm[k] || k) + '</th><td>' + E(pr[k]) + '</td></tr>').join('');
    const a = document.getElementById('cmu-atr');
    a.innerHTML = (linhas ? '<table class="cdt-tab cmu-pop">' + linhas + '</table>' : '<div class="cdt-cinza">Sem atributos.</div>') +
      '<div class="cdt-acoes">' + (this._cfg.pode_gravar && cs.length ? '<button class="cdt-b" data-cmu-editar="1">✏ Editar atributos</button>' : '') + (this._cfg.pode_gravar && window.EditorMapa && EditorMapa.editarFeicao ? '<button class="cdt-b" data-cmu-geo="1" title="Leva a feição ao editor do mapa">✎ Editar no mapa</button>' : '') + '<button class="cdt-b" data-cmu-registros="1">📋 Registros</button></div>';
    const b = a.querySelector('[data-cmu-editar]'); if (b) b.onclick = () => this.editar(id, l);
    const ge = a.querySelector('[data-cmu-geo]'); if (ge) ge.onclick = () => EditorMapa.editarFeicao(id, l.feature.id);
    a.querySelector('[data-cmu-registros]').onclick = () => this.registros(id, l);
  },
  /* ── painel lateral da feição (F043) ──────────────────────────────────── */
  _pf: null,           // a feição do painel aberto: { id (da camada), l (o desenho dela), marca (o contorno no mapa) }
  painel(id, l) {
    this.fecharPainel();
    const m = this._mapa(), E = x => this.esc(x), f = l.feature;
    if (window.CadastroMapa) { CadastroMapa._css(); CadastroMapa.fecharFicha(); }          // a ficha do lote ocupa o mesmo lugar
    this._css();
    const marca = L.geoJSON(f, { interactive: false, style: { color: '#ffb300', weight: 6, opacity: 0.75, fill: false }, pointToLayer: (_, ll) => L.circleMarker(ll, { radius: 11, interactive: false }) }).addTo(m);
    this._pf = { id, l, marca };
    const p = document.createElement('div'); p.id = 'cmu-painel'; p.className = 'cdt-painel';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h3>' + E(this._no[id].d.nome) + '</h3><div class="cdt-nota">feição nº ' + E(f.id) + '</div><div id="cmu-atr"></div><div id="cmu-360"></div><div id="cmu-docs"></div><div id="cmu-anx"></div>' +
      (this._cfg.pode_gravar ? '<details id="cmu-est"><summary></summary><div id="cmu-est-c"></div></details>' : '') +
      (this._cfg.pode_historico ? '<details id="cmu-hist"><summary>🕘 Histórico de alterações</summary><div id="cmu-hist-c"></div></details>' : '');
    p.querySelector('.cdt-x').onclick = () => this.fecharPainel();
    const s = p.querySelector('#cmu-est'); if (s) { s.ontoggle = () => { if (!s.isConnected) return; marca.setStyle({ opacity: s.open ? 0 : 0.75 }); this._verEstilo(); }; this._verEstilo(); }          // com o estilo aberto, o contorno sai da frente do desenho
    const h = p.querySelector('#cmu-hist'); if (h) h.ontoggle = () => this._historico();
    this._verAtributos(); this._anexos(); if (window.Imagens360) Imagens360.naFeicao(p.querySelector('#cmu-360'), id, f.id); if (window.Visualizador360) Visualizador360.fichaAberta();
    if (window.DocumentosModelos) DocumentosModelos.naFeicao(p.querySelector('#cmu-docs'), 'mun:' + id, f.id);
  },
  fecharPainel() {
    if (!this._pf) return;
    const { id, l, marca, previa } = this._pf;
    marca.remove(); this._pf = null;
    if (previa) this._redesenhar(id, l.feature.id);          // o estilo experimentado e não gravado sai do mapa
    document.getElementById('cmu-painel').remove();
  },
  FATOS: { atributos: 'Atributos alterados', geometria: 'Geometria alterada', feicao_incluida: 'Feição incluída pelo editor', registro_incluido: 'Registro incluído', registro_alterado: 'Registro alterado', registro_excluido: 'Registro excluído',
    anexo_incluido: 'Anexo incluído', anexo_excluido: 'Anexo excluído', estilo_alterado: 'Estilo próprio alterado', estilo_redefinido: 'Estilo redefinido (volta ao da camada)' },
  /* ── estilo próprio da feição (F043: Luiziana nº 74 e 75; Treze de Maio nº 83 e 84) ── */
  ESTILO: { cor: 'cor do traço', espessura: 'espessura', traco: 'traço', preench: 'preenchimento', opacPreench: 'opacidade do preenchimento', raio: 'raio do ponto', simbolo: 'símbolo do ponto' },
  /** o estilo que está valendo para a camada no mapa: o escolhido em "Camadas e estilos" ou, sem escolha, o padrão */
  _estiloDaCamada(id) {
    const s = CamadasMapa.estilo(CamadasMapa._por('mun:' + id));
    return { cor: CamadasMapa._hex(s.cor), espessura: +s.espessura, traco: s.traco, preench: CamadasMapa._hex(s.preench), opacPreench: +s.opacPreench, raio: +s.raio, simbolo: s.simbolo };
  },
  /** os desenhos de uma feição que estão no mapa (na camada grande, a área pode ter sido buscada de novo com o painel aberto) */
  _desenhos(id, fid) { const n = this._no[id]; return n ? n.camada.getLayers().filter(x => x.feature.id === fid) : []; },
  /** redesenha a feição com o estilo que vale para ela: o próprio ou o da camada */
  _redesenhar(id, fid) {
    this._desenhos(id, fid).forEach(x => this._no[id].camada.resetStyle(x));
    CamadasMapa._aplicarEstilo('mun:' + id); CamadasMapa._agendar();
  },
  /** a parte do estilo no painel; aviso: o que acabou de ser feito */
  _verEstilo(aviso) {
    const { id, l } = this._pf, f = l.feature, d = document.getElementById('cmu-est'), c = d.querySelector('#cmu-est-c'), E = x => this.esc(x), s = f.estilo || this._estiloDaCamada(id);
    if (this._pf.previa) { this._pf.previa = false; this._redesenhar(id, f.id); }
    d.querySelector('summary').textContent = '🎨 Estilo da feição' + (f.estilo ? ' (próprio)' : '');
    if (!d.open) return;
    const g = /Point/.test(f.geometry.type) ? 'ponto' : /Line/.test(f.geometry.type) ? 'linha' : 'poligono';
    c.innerHTML = '<div class="cdt-nota">' + (f.estilo ? 'Esta feição tem estilo próprio e não acompanha as mudanças de estilo da camada.' : 'Esta feição segue o estilo da camada. Ao gravar, passa a ter um estilo próprio, que vale para todos.') + '</div><div class="cmu-es">' +
      this._camposEstilo(s, g) + '</div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cmu-es-gravar">Gravar</button><button class="cdt-b" id="cmu-es-clonar" title="Copia para esta feição o estilo que a camada tem agora no mapa">Clonar estilo da camada</button>' +
      (f.estilo ? '<button class="cdt-b" id="cmu-es-redefinir" title="Tira o estilo próprio: a feição volta a seguir o da camada">Redefinir</button>' : '') + '</div><span id="cmu-es-msg" class="cdt-cinza">' + E(aviso || '') + '</span>';
    const lido = () => this._lerEstilo(c, s);
    c.querySelector('.cmu-es').oninput = () => {          // experimenta no mapa, sem gravar
      const o = lido(); if (Object.values(o).some(v => v !== v)) return;          // número pela metade
      this._pf.previa = true; this._desenhos(id, f.id).forEach(x => x.setStyle(SimboloCamada.opcoes(o)));
    };
    c.querySelector('#cmu-es-gravar').onclick = () => this._gravarEstilo(lido(), 'Estilo gravado.');
    c.querySelector('#cmu-es-clonar').onclick = () => this._gravarEstilo(this._estiloDaCamada(id), 'Estilo da camada copiado para a feição.');
    const r = c.querySelector('#cmu-es-redefinir'); if (r) r.onclick = () => this._gravarEstilo(null, 'A feição voltou a seguir o estilo da camada.');
  },
  /** grava o estilo próprio da feição do painel, ou o tira (nulo) */
  /** os campos de um estilo, conforme o tipo de geometria (na mista, todos), e a leitura deles; o que não tem campo fica como em s */
  _camposEstilo(s, g) {
    const E = x => this.esc(x);
    const cor = k => '<label>' + this.ESTILO[k] + '<input type="color" data-es="' + k + '" value="' + E(s[k]) + '"></label>', num = (k, min, max, passo) => '<label>' + this.ESTILO[k] + '<input type="number" data-es="' + k + '" min="' + min + '" max="' + max + '" step="' + passo + '" value="' + E(s[k]) + '"></label>';
    return cor('cor') + num('espessura', 0, 12, 0.5) + '<label>' + this.ESTILO.traco + '<select data-es="traco">' + Object.entries({ solida: 'sólido', tracejada: 'tracejado', pontilhada: 'pontilhado' }).map(([k, t]) => '<option value="' + k + '"' + (k === s.traco ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
      (g === 'linha' ? '' : cor('preench') + num('opacPreench', 0, 1, 0.05)) + (g === 'ponto' || g === 'mista' ? num('raio', 1, 30, 1) + '<label>' + this.ESTILO.simbolo + SimboloCamada.campo(s.simbolo, 'data-es="simbolo"') + '</label>' : '');
  },
  _lerEstilo(el, s) { const o = Object.assign({}, s); el.querySelectorAll('[data-es]').forEach(i => { o[i.dataset.es] = i.type === 'number' ? i.valueAsNumber : i.dataset.es === 'simbolo' ? SimboloCamada.ler(i.value) : i.value; }); return o; },
  /** o estilo geral de uma camada, ligada ou não, com o que foi escolhido em “Camadas e estilos” nesta tela */
  _geralDe(d) {
    const s = CamadasMapa._geral({ id: 'mun:' + d.id, estiloPadrao: this._estilo(d) }), o = {};
    Object.keys(this.ESTILO).forEach(k => { o[k] = k === 'cor' || k === 'preench' ? CamadasMapa._hex(s[k]) : k === 'traco' || k === 'simbolo' ? s[k] : +s[k]; });
    return o;
  },
  /* ── estilo geral e por faixa de zoom (F048) ──────────────────────────── */
  _faixaHtml(d, f) {
    const E = x => this.esc(x), z = (k, t) => '<label class="z">' + t + '<input type="number" min="0" max="24" step="1" data-fz="' + k + '" value="' + E(f[k] == null ? '' : f[k]) + '"></label>';
    return z('de', 'Do zoom') + z('ate', 'até o zoom') + this._camposEstilo(f.estilo, d.geometria) + '<button class="cdt-b" data-fz-tira="1">Tirar a faixa</button>';
  },
  _formEstilos(d) {
    const g = d.estilo_geral, faixas = d.estilos_zoom.map(f => '<div class="cmu-es cmu-fz">' + this._faixaHtml(d, f) + '</div>').join('');
    return '<tr class="cmu-sub" data-sub="' + d.id + '"><td colspan="6"><div class="cdt-nota">Gravados na camada, valem para todos, no painel e na consulta pública. Vale primeiro o estilo próprio da feição; sem ele, o da faixa em que o mapa está; sem ela, o geral. Zoom atual do mapa: ' +
      (this._mapa() ? this._mapa().getZoom() : '—') + '.</div><label class="cx"><input type="checkbox" id="cmue-tem"' + (g ? ' checked' : '') + '> Estilo geral da camada (desmarcado, vale o padrão do sistema)</label>' +
      '<div class="cmu-es" id="cmue-geral"' + (g ? '' : ' hidden') + '>' + this._camposEstilo(this._geralDe(d), d.geometria) + '</div><div id="cmue-faixas">' + faixas + '</div>' + this._formRotulo(d) +
      '<div class="lin"><button class="cdt-b" id="cmue-mais">＋ Faixa de zoom</button><button class="cdt-b cdt-pri" id="cmue-gravar">Gravar</button><button class="cdt-b" data-cancela="1">Cancelar</button></div></td></tr>';
  },
  /** o rótulo gravado na camada (F049 e F050): o campo e, escolhido um, a aparência */
  _formRotulo(d) {
    const E = x => this.esc(x), r = d.rotulo, nm = d.nomes_campos || {};
    return '<div class="lin"><label>Rótulo pelo campo <select id="cmue-ro-campo"><option value="">— sem rótulo —</option>' + (d.campos || []).map(k => '<option value="' + E(k) + '"' + (r && r.campo === k ? ' selected' : '') + '>' + E(nm[k] || k) + '</option>').join('') +
      '</select></label></div><div class="cmu-es" id="cmue-ro"' + (r ? '' : ' hidden') + '>' + RotulosMapa.form(r) + '</div>';
  },
  _ligarEstilos(folha, d) {
    const q = s => folha.querySelector(s), cx = q('#cmue-faixas');
    q('#cmue-tem').onchange = () => { q('#cmue-geral').hidden = !q('#cmue-tem').checked; };
    q('#cmue-ro-campo').onchange = () => { q('#cmue-ro').hidden = !q('#cmue-ro-campo').value; };
    cx.onclick = e => { if (e.target.dataset.fzTira) e.target.parentElement.remove(); };
    q('#cmue-mais').onclick = () => {          // a faixa nova parte do estilo geral
      const n = document.createElement('div'); n.className = 'cmu-es cmu-fz';
      n.innerHTML = this._faixaHtml(d, { estilo: this._lerEstilo(q('#cmue-geral'), this._geralDe(d)) }); cx.appendChild(n); n.querySelector('input').focus();
    };
    q('#cmue-gravar').onclick = () => this._gravarEstilos(d);
  },
  async _gravarEstilos(d) {
    const q = s => document.querySelector(s), s = this._geralDe(d), id = d.id, geral = q('#cmue-tem').checked ? this._lerEstilo(q('#cmue-geral'), s) : null;
    const zooms = [...document.querySelectorAll('.cmu-fz')].map(f => ({ de: f.querySelector('[data-fz=de]').valueAsNumber, ate: f.querySelector('[data-fz=ate]').valueAsNumber, estilo: this._lerEstilo(f, s) }));
    const campo = q('#cmue-ro-campo').value, rotulo = campo ? Object.assign({ campo }, RotulosMapa.ler(q('#cmue-ro'))) : null;
    try {
      const r = await this._req('PUT', '/camada/' + id + '/estilos', { geral, zooms, rotulo }), e = CamadasMapa._est['mun:' + id], n = this._no[id];
      if (e) ['rotulo', 'rotuloZoom', 'rotuloEstilo'].forEach(k => { delete e[k]; });          // vale o rótulo que acabou de ser gravado
      if (geral && e) Object.keys(this.ESTILO).forEach(k => { delete e[k]; });          // o que era só desta tela já está no estilo gravado
      if (n) { n.d = Object.assign({}, n.d, r); n.camada.eachLayer(l => n.camada.resetStyle(l)); CamadasMapa._aplicarEstilo('mun:' + id); CamadasMapa._agendar(); }
      await this.listar(); this._linha = null; this._pintar();
      this._msgLinha(id, 'Estilos gravados.');
    } catch (e) { this._msgLinha(id, 'Não foi possível gravar: ' + e.message, true); }
  },
  async _gravarEstilo(estilo, aviso) {
    const pf = this._pf, { id, l } = pf, f = l.feature;
    try { await this._req(estilo ? 'PUT' : 'DELETE', '/camada/' + id + '/feicao/' + f.id + '/estilo', estilo ? { estilo } : undefined); }
    catch (e) { if (this._pf === pf) { const m = document.getElementById('cmu-es-msg'); m.textContent = 'Não foi possível gravar: ' + e.message; m.className = 'err'; } return; }
    f.estilo = estilo; this._desenhos(id, f.id).forEach(x => { x.feature.estilo = estilo; });
    this._redesenhar(id, f.id);
    if (this._pf === pf) { this._verEstilo(aviso); this._historico(); }
  },
  /** os anexos da feição do painel, no mesmo bloco da ficha do lote (anexosCadastro.js); aviso: o que acabou de ser feito */
  async _anexos(aviso) {
    const el = document.getElementById('cmu-anx'), X = AnexosCadastro; if (!this._cfg.pode_anexos) return;
    const { id, l } = this._pf, base = '/camada/' + id, daFeicao = base + '/feicao/' + l.feature.id + '/anexos';
    const api = { link: (a, baixar) => this._req('GET', base + '/anexo/' + a + '/link' + (baixar ? '?baixar=1' : '')), excluir: (a, motivo) => this._req('DELETE', base + '/anexo/' + a, { motivo }),
      enviar: (arq, c) => X.enviar(arq, { descricao: c.descricao }, this._url(daFeicao)) };
    X._css();
    let r; try { r = await this._req('GET', daFeicao); } catch (e) { el.innerHTML = '<div class="cdt-nota">Anexos: ' + this.esc(e.message) + '</div>'; return; }
    X._bloco(el, { api }, r.anexos, this._cfg.pode_anexar, aviso, txt => { if (el.isConnected) { this._historico(); return this._anexos(txt); } });
  },
  /** lê e mostra o histórico, quando essa parte do painel está aberta */
  async _historico() {
    const h = document.getElementById('cmu-hist'); if (!h || !h.open) return;
    const pf = this._pf, c = h.querySelector('#cmu-hist-c'), E = x => this.esc(x), { nomes_campos: nm, campos: cs } = this._no[pf.id].d, v = x => (x == null || x === '' ? '—' : E(x));
    if (!c.innerHTML) c.innerHTML = '<div class="cdt-cinza">Carregando…</div>';
    const vez = this._hvez = (this._hvez || 0) + 1;
    let r, erro; try { r = await this._req('GET', '/camada/' + pf.id + '/feicao/' + pf.l.feature.id + '/historico'); } catch (e) { erro = e.message; }
    if (vez !== this._hvez) return;          // já há uma leitura mais nova
    if (erro) { c.innerHTML = '<div class="err">Não foi possível ler o histórico: ' + E(erro) + '</div>'; return; }
    c.innerHTML = r.itens.map(x => '<div class="cmu-h"><b>' + E(this.FATOS[x.operacao] || x.operacao) + '</b>' + (x.alvo ? ' · ' + E(x.alvo) : '') + '<small>' + E(new Date(x.feito_em).toLocaleString('pt-BR')) + (x.usuario_email ? ' · ' + E(x.usuario_email) : '') + '</small>' +
      [...new Set(Object.keys(x.antes).concat(Object.keys(x.depois)))].sort((a, b) => cs.indexOf(a) - cs.indexOf(b)).map(k => '<div title="' + E(k) + '">' + E((x.operacao === 'atributos' && nm[k]) || (x.operacao.startsWith('estilo') && this.ESTILO[k]) || k) + ': ' + v(x.antes[k]) + ' → ' + v(x.depois[k]) + '</div>').join('') + '</div>').join('') +
      (r.total > r.itens.length ? '<div class="cdt-cinza">As ' + r.itens.length + ' alterações mais recentes, de ' + this.num(r.total) + '.</div>' : r.total ? '' : '<div class="cdt-cinza">Nenhuma alteração desde a importação.</div>');
  },
  /** troca os atributos do painel por um campo de texto para cada campo da camada; só o que mudou vai ao servidor */
  editar(id, l) {
    if (!this._pf || this._pf.l !== l) this.painel(id, l);
    const d = this._no[id].d, E = x => this.esc(x), f = l.feature, pr = f.properties || {}, nm = d.nomes_campos, pf = this._pf, j = document.getElementById('cmu-atr');
    j.innerHTML = '<div id="cmu-feicao"><div class="cdt-nota" id="cmuat-nota">Em branco, o atributo fica sem valor. Número e sim/não continuam do tipo que eram quando o texto digitado serve.</div>' +
      d.campos.map(k => '<label>' + E(nm[k] || k) + '<small>' + (nm[k] ? E(k) : '') + '</small><input type="text" maxlength="2000" data-at="' + E(k) + '" value="' + E(pr[k]) + '"></label>').join('') +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cmuat-gravar">Gravar</button><button class="cdt-b" id="cmuat-cancelar">Cancelar</button></div><span id="cmuat-msg"></span></div>';
    const msg = (t, erro) => { const e = j.querySelector('#cmuat-msg'); e.textContent = t; e.className = erro ? 'err' : 'cdt-cinza'; };
    j.querySelector('#cmuat-cancelar').onclick = () => this._verAtributos();
    j.querySelector('#cmuat-gravar').onclick = async () => {
      const muda = {};
      j.querySelectorAll('[data-at]').forEach(i => { const k = i.dataset.at, v = this.valorDe(i.value, pr[k]); if (v !== (pr[k] == null ? null : pr[k])) muda[k] = v; });
      if (!Object.keys(muda).length) return msg('Nada foi alterado.');
      let r; try { r = await this._req('PUT', '/camada/' + id + '/feicao/' + f.id, { propriedades: muda }); } catch (e) { if (this._pf === pf) msg('Não foi possível gravar: ' + e.message, true); return; }
      f.properties = r.propriedades;          // a feição guardada da camada pequena é este mesmo objeto: o valor novo vale também quando ela volta ao desenho
      if (this._no[id]) this._no[id].camada.eachLayer(x => { if (x.feature.id === f.id) x.feature.properties = r.propriedades; });          // na camada grande, a área pode ter sido buscada de novo com o painel aberto
      if (this._pf === pf) { this._verAtributos(); this._historico(); }
    };
  },

  /* ── registros vinculados ─────────────────────────────────────────────── */
  /** janela dos registros vinculados a uma feição (F038, parte 2: Luiziana nº 59): a lista com filtro, a consulta de um registro e, para quem
   *  grava camadas, incluir, alterar e excluir. Identificação, campos e valores são sempre mostrados como texto */
  registros(id, l) {
    const d = this._no[id].d, E = x => this.esc(x), fid = l.feature.id, grava = this._cfg.pode_gravar, base = '/camada/' + id;
    if (window.CadastroMapa && CadastroMapa._css) CadastroMapa._css();
    this._css();
    let j = document.getElementById('cmu-registros'); if (j) j.remove();
    j = document.createElement('div'); j.id = 'cmu-registros'; j.className = 'cdt-modal'; document.body.appendChild(j);
    j.innerHTML = '<div class="cdt-jan" style="max-width:620px"><div class="cdt-barra"><b>📋 Registros vinculados</b><span style="flex:1"></span><button class="cdt-b" id="cmurg-fechar">Fechar</button></div>' +
      '<div class="cdt-folha" id="cmurg-folha">Carregando…</div></div>';
    j.querySelector('#cmurg-fechar').onclick = () => { j.remove(); this._historico(); };
    const folha = j.querySelector('#cmurg-folha'), el = s => folha.querySelector(s);
    const msg = (t, erro) => { const e = el('#cmurg-msg'); e.textContent = t; e.className = erro ? 'err' : 'cdt-cinza'; };
    let campos = [];          // as chaves já usadas nos registros da camada: vêm com a lista e são sugeridas no formulário
    const lista = async () => {
      let r;
      try { r = await this._req('GET', base + '/feicao/' + fid + '/registros'); }
      catch (e) { folha.innerHTML = '<span id="cmurg-msg"></span>'; return msg('Não foi possível ler os registros: ' + e.message, true); }
      campos = r.campos;
      const rs = r.registros, n = rs.length, textos = rs.map(x => (x.rotulo + ' ' + Object.keys(x.dados).map(k => k + ' ' + x.dados[k]).join(' ')).toLowerCase());
      folha.innerHTML = '<div class="cdt-nota" id="cmurg-nota">Camada “' + E(d.nome) + '” · feição nº ' + E(fid) + ' · ' +
        (n ? n + (n === 1 ? ' registro vinculado' : ' registros vinculados') : 'nenhum registro vinculado') + ' (até ' + E(r.limite) + ').</div>' +
        '<div class="lin">' + (n ? '<input type="text" id="cmurg-filtro" placeholder="Filtrar pela identificação ou pelos atributos">' : '') +
        (grava ? '<button class="cdt-b cdt-pri" id="cmurg-novo">＋ Novo registro</button>' : '') + '</div>' +
        '<div id="cmurg-lista">' + rs.map(x => '<button class="cmurg-item" data-rg="' + E(x.id) + '"><b>' + E(x.rotulo) + '</b><small>' +
          E(Object.keys(x.dados).slice(0, 4).map(k => k + ': ' + x.dados[k]).join(' · ')) + '</small></button>').join('') + '</div>' +
        '<div class="cdt-cinza" id="cmurg-vazio">' + (n ? '' : 'Nenhum registro vinculado a esta feição.') + '</div><span id="cmurg-msg"></span>';
      const its = [...folha.querySelectorAll('.cmurg-item')];
      if (n) el('#cmurg-filtro').oninput = ev => {
        const t = ev.target.value.trim().toLowerCase();
        its.forEach((b, i) => { b.hidden = !textos[i].includes(t); });
        el('#cmurg-vazio').textContent = its.some(b => !b.hidden) ? '' : 'Nenhum registro com esse texto.';
      };
      // consultar um registro: a tela pede esse registro ao servidor (o que está na lista pode ter mudado)
      its.forEach(b => { b.onclick = async () => {
        try { ver(await this._req('GET', base + '/registro/' + b.dataset.rg)); } catch (e) { msg('Não foi possível ler o registro: ' + e.message, true); }
      }; });
      if (grava) el('#cmurg-novo').onclick = () => form(null);
    };
    const ver = x => {
      const ks = Object.keys(x.dados);
      folha.innerHTML = '<div class="cdt-nota" id="cmurg-nota">Registro nº ' + E(x.id) + ' da feição nº ' + E(fid) + ' · alterado por ' + E(x.atualizado_por_email) + ' em ' +
        E(new Date(x.atualizado_em).toLocaleString('pt-BR')) + '</div><div id="cmurg-rotulo">' + E(x.rotulo) + '</div>' +
        (ks.length ? '<table id="cmurg-dados">' + ks.map(k => '<tr><th>' + E(k) + '</th><td>' + E(x.dados[k]) + '</td></tr>').join('') + '</table>' : '<div class="cdt-cinza" id="cmurg-sem">Sem atributos.</div>') +
        '<div class="lin"><button class="cdt-b" id="cmurg-voltar">← Lista</button>' +
        (grava ? '<button class="cdt-b" id="cmurg-alterar">✏ Alterar</button><button class="cdt-b" id="cmurg-excluir">Excluir</button>' : '') + '<span id="cmurg-msg"></span></div>';
      el('#cmurg-voltar').onclick = lista;
      if (!grava) return;
      el('#cmurg-alterar').onclick = () => form(x);
      el('#cmurg-excluir').onclick = async ev => {
        const b = ev.target;          // o primeiro clique só pede a confirmação, no próprio botão
        if (!b.dataset.certo) { b.dataset.certo = '1'; b.textContent = 'Confirmar a exclusão'; return; }
        try { await this._req('DELETE', base + '/registro/' + x.id); lista(); } catch (e) { msg('Não foi possível excluir: ' + e.message, true); }
      };
    };
    /** formulário de um registro novo (x nulo) ou de um que existe: a identificação e um par (campo, valor) por linha */
    const form = x => {
      const dados = x ? x.dados : {}, ks = Object.keys(dados), todas = ks.concat(campos.filter(k => !ks.includes(k)));
      const par = (k, v) => '<div class="par"><input type="text" data-k maxlength="60" placeholder="campo" value="' + E(k) + '"><input type="text" data-v maxlength="2000" placeholder="valor" value="' + E(v) + '"></div>';
      folha.innerHTML = '<div class="cdt-nota" id="cmurg-nota">' + (x ? 'Alterar o registro nº ' + E(x.id) : 'Novo registro da feição nº ' + E(fid)) + '. Em branco, o atributo não é gravado.</div>' +
        '<label>Identificação<input type="text" id="cmurg-rot" maxlength="120" value="' + E(x ? x.rotulo : '') + '"></label>' +
        '<div id="cmurg-campos">' + (todas.length ? todas.map(k => par(k, ks.includes(k) ? dados[k] : '')).join('') : par('', '')) + '</div>' +
        '<div class="lin"><button class="cdt-b" id="cmurg-mais">＋ campo</button></div>' +
        '<div class="lin"><button class="cdt-b cdt-pri" id="cmurg-gravar">Gravar</button><button class="cdt-b" id="cmurg-cancelar">Cancelar</button><span id="cmurg-msg"></span></div>';
      el('#cmurg-mais').onclick = () => el('#cmurg-campos').insertAdjacentHTML('beforeend', par('', ''));
      el('#cmurg-cancelar').onclick = () => (x ? ver(x) : lista());
      el('#cmurg-gravar').onclick = async () => {
        const rotulo = el('#cmurg-rot').value.trim(), novos = {}, vistos = [];
        if (!rotulo) return msg('Informe a identificação do registro.', true);
        for (const p of folha.querySelectorAll('#cmurg-campos .par')) {
          const k = p.querySelector('[data-k]').value.trim(), v = this.valorDe(p.querySelector('[data-v]').value, ks.includes(k) ? dados[k] : null);
          if (v == null) continue;
          if (!k) return msg('Há um valor sem o nome do campo.', true);
          if (vistos.includes(k)) return msg('O campo “' + k + '” aparece duas vezes.', true);
          vistos.push(k); novos[k] = v;
        }
        try {
          const r = await this._req(x ? 'PUT' : 'POST', base + (x ? '/registro/' + x.id : '/feicao/' + fid + '/registros'), { rotulo, dados: novos });
          if (x) ver(r); else lista();
        } catch (e) { msg('Não foi possível gravar: ' + e.message, true); }
      };
    };
    lista();
  },

  /* ── município e lista ────────────────────────────────────────────────── */
  /** trocou de município: o que estava ligado no mapa sai, e a lista é esquecida */
  _sincronizar() {
    const i = this._ibgeAtual();
    if (i === this._ibge) return;
    Object.keys(this._no).forEach(id => this.desligar(+id));
    this._ibge = i; this._cfg = null; this._pastas = null; this._bases = null; this._pacao = null;
  },
  async listar() {
    this._sincronizar();
    if (!this._ibge) throw new Error('Abra um município.');
    const ib = this._ibge, j = await this._req('GET', '');
    if (!j || !Array.isArray(j.camadas)) throw new Error('resposta inesperada do servidor');          // por exemplo, um intermediário que responde outra coisa
    j.camadas.forEach(c => { if (!c.nomes_campos) c.nomes_campos = {}; });          // servidor de antes dos nomes de apresentação (a tela e a API são publicadas em momentos diferentes)
    if (ib === this._ibge) {
      const ids = x => x.camadas.map(c => c.id), antes = this._cfg ? ids(this._cfg) : [], agora = ids(j);
      this._cfg = j;
      // só quando a ordem gravada mudou: a troca feita por ▲▼ em "Camadas e estilos" é da pessoa e não se desfaz a cada leitura (F040)
      if (window.CamadasMapa && CamadasMapa._map && antes.filter(i => agora.includes(i)).join() !== agora.filter(i => antes.includes(i)).join()) CamadasMapa.ordenarMunicipio(agora);
    }
    return this._cfg;
  },
  _dados(id) { return (this._cfg && this._cfg.camadas.find(c => c.id === id)) || null; },

  /* ── ao abrir o mapa ──────────────────────────────────────────────────── */
  /** chamado quando o mapa do painel é criado: confere de tempos em tempos, porque o município pode ser trocado sem recarregar a página */
  iniciar() {
    if (this._relogio) return;
    this._relogio = setInterval(() => this.aoAbrir(), 4000);
    this.aoAbrir();
  },
  /** liga as camadas marcadas "ligada ao abrir o mapa", uma vez por município aberto (quem desliga depois não a vê voltar sozinha) */
  async aoAbrir() {
    this._sincronizar();
    if (!this._ibge || !this._logado() || !this._mapa() || this._abertoPara === this._ibge) return;
    const ib = this._abertoPara = this._ibge;
    try { await this.listar(); this._tentativas = 0; }
    catch (e) {
      // falha passageira: tenta de novo na próxima volta, até 3 vezes; sem acesso ou sem a migração, não insiste
      if (ib === this._ibge && e.status !== 403 && e.status !== 503 && ++this._tentativas < 3) this._abertoPara = null;
      return;
    }
    if (ib !== this._ibge) return;
    this._cfg.camadas.filter(c => c.visivel_inicial && c.n_feicoes && !this._no[c.id]).forEach(c => this.ligar(c.id));
  },

  /* ── no mapa ──────────────────────────────────────────────────────────── */
  /** as camadas ligadas, para a lista de "Camadas e estilos" (camadasMapa.js) */
  paraPainel() {
    return Object.keys(this._no).map(id => {
      const n = this._no[id], fx = this.faixa(n.d, this._mapa().getZoom());
      return { id: +id, nome: n.d.nome + ' (município)', camada: n.camada, geometria: n.d.geometria, estilo: this._estilo(n.d), rotulo: n.d.rotulo, nomes: n.d.nomes_campos, porZoom: SimboloCamada.daFaixa(n.d, this._mapa().getZoom()), zoom: [fx.de, fx.ate], fora: !!fx.fora,
        proprio: x => x.feature.estilo && SimboloCamada.opcoes(x.feature.estilo), proprias: n.camada.getLayers().filter(x => x.feature.estilo).length };
    });
  },
  /** o estilo de fábrica, pelo tipo de geometria */
  _estilo(d) { return d.estilo_geral ? SimboloCamada.opcoes(d.estilo_geral) : { color: d.cor || this.COR, weight: 2, opacity: 1, dashArray: null, fillColor: null, fillOpacity: d.geometria === 'ponto' ? 0.6 : 0.15, radius: 5 }; },
  noMapa(id) { const n = this._no[id], m = this._mapa(); return !!(n && m && m.hasLayer(n.camada)); },
  /** liga a camada, se preciso, e abre o painel de uma feição que está na tela (a barra de pesquisa, F070); false quando a camada ou a feição não está à vista */
  async mostrarFeicao(id, fid) {
    this._sincronizar(); if (!this._cfg) { try { await this.listar(); } catch (_) { return false; } }
    if (!this._no[id]) await this.ligar(id); else await this._carregar(id);
    let l = null; for (let i = 0; i < 50 && !l && this._no[id]; i++) { l = this._no[id].camada.getLayers().find(x => x.feature && String(x.feature.id) === String(fid)); if (!l) { if (!this._no[id].ctrl) break; await new Promise(ok => setTimeout(ok, 200)); } }
    if (!l) return false;
    this._mapa().closePopup(); this.painel(id, l); return true;
  },
  desligar(id) {
    const n = this._no[id]; if (!n) return;
    if (this._pf && this._pf.id == id) this.fecharPainel();
    if (n.ctrl) n.ctrl.abort();
    const m = this._mapa(); if (m && m.hasLayer(n.camada)) m.removeLayer(n.camada);
    delete this._no[id];
    if (window.CamadasMapa && CamadasMapa._agendar && CamadasMapa._map) CamadasMapa._agendar();
  },
  async ligar(id) {
    const d = this._dados(id), m = this._mapa(); if (!d || !m) return;
    this.desligar(id);
    const estilo = () => this._estilo(this._no[id].d);          // lido na hora: o geral pode mudar com a camada ligada
    const camada = L.geoJSON(null, {
      style: f => (f.estilo ? SimboloCamada.opcoes(f.estilo) : estilo()),
      pointToLayer: (f, ll) => L.circleMarker(ll, estilo()),
      onEachFeature: (f, l) => { l.on('click', e => { L.DomEvent.stop(e); this.painel(id, l); }); },
    });
    if (window.CamadasMapa) CamadasMapa.entrarMunicipio(id, this._cfg.camadas.map(c => c.id));
    this._no[id] = { camada, d, tudo: d.n_feicoes <= this.TUDO_ATE, cortou: false, erro: null, ctrl: null, dados: null, vista: null, nivel: null };
    camada.addTo(m);
    this._ouvir();
    await this._carregar(id);
  },
  /** as feições que chegam são desenhadas por cima de tudo: as camadas que cobrem esta voltam para cima dela */
  _desenhar(id, dados) {
    this._no[id].camada.addData(dados);
    if (!window.CamadasMapa || !CamadasMapa._map) return;
    CamadasMapa._aplicarEstilo('mun:' + id);          // o estilo da faixa de zoom e o escolhido valem também para as feições que chegam
    CamadasMapa._reordenar('mun:' + id);
  },
  /** põe a camada de acordo com o zoom e a área do mapa: fora da faixa, sai do desenho; dentro, busca o que falta
   *  (a camada inteira, uma vez, ou só a área do mapa quando ela é grande) */
  async _carregar(id) {
    const n = this._no[id], m = this._mapa(); if (!n || !m) return;
    const fx = this.faixa(n.d, m.getZoom());
    let q = '', area = null;
    if (fx.fora) {
      // fora da faixa: nada é buscado e o que estava desenhado sai; a camada continua ligada
      if (n.ctrl) n.ctrl.abort();
      n.camada.clearLayers(); n.vista = null;
      return;
    }
    if (n.tudo) {
      if (n.ctrl || (n.dados && n.camada.getLayers().length)) return;          // a caminho, ou já desenhada
      if (n.dados) { this._desenhar(id, n.dados); return; }                      // de volta à faixa: as feições já vieram
    } else {
      const v = m.getBounds();
      if (fx.acima && n.vista && n.vista.contains(v)) return;          // além do máximo da fonte valem as feições já buscadas para esta área
      area = v.pad(0.1).pad((2 ** fx.acima - 1) / 2);                  // a área que a tela cobriria no zoom máximo da fonte
      q = '?bbox=' + [Math.max(-180, area.getWest()), Math.max(-90, area.getSouth()), Math.min(180, area.getEast()), Math.min(90, area.getNorth())].map(x => x.toFixed(6)).join(',');
    }
    if (n.ctrl) n.ctrl.abort();
    const ctrl = n.ctrl = new AbortController();
    try {
      const r = await fetch(this._url('/camada/' + id + '/feicoes' + q), { headers: this._cab(), signal: ctrl.signal });
      let j = null; try { j = await r.json(); } catch (_) {}
      if (!r.ok) throw new Error((j && j.erro) || ('erro ' + r.status));
      if (this._no[id] !== n || n.ctrl !== ctrl) return;                 // desligada ou recarregada enquanto esperava
      n.camada.clearLayers(); this._desenhar(id, j);
      n.cortou = !!j.cortou; n.erro = null; n.nivel = fx.acima ? n.d.zoom_fonte_max : null;
      if (n.tudo) n.dados = j; else n.vista = area;
    } catch (e) {
      if (e.name === 'AbortError') return;
      if (this._no[id] === n) n.erro = e.message;
    } finally { if (n.ctrl === ctrl) n.ctrl = null; }
    if (window.CamadasMapa && CamadasMapa._agendar && CamadasMapa._map) CamadasMapa._agendar();     // legenda e estilo escolhido
    this._situacao(id);
  },
  /** quando o mapa para: confere o município e põe cada camada ligada de acordo com o zoom e a área novos */
  _ouvir() {
    const m = this._mapa(); if (!m || this._ouvindo === m) return;
    this._ouvindo = m;
    m.on('moveend', () => {
      clearTimeout(this._t);
      this._t = setTimeout(() => {
        this._sincronizar();          // se o município mudou, nada do anterior fica ligado
        Object.keys(this._no).forEach(id => { if (m.hasLayer(this._no[id].camada)) this._carregar(+id); });
      }, 400);
    });
  },
  irAte(id) {
    const d = this._dados(id), m = this._mapa(); if (!d || !d.area || !m) return;
    const j = document.getElementById('cmu-janela'); if (j) j.remove();
    m.fitBounds([[d.area[1], d.area[0]], [d.area[3], d.area[2]]], { maxZoom: 17 });
  },

  /* ── exportar ─────────────────────────────────────────────────────────── */
  async exportar(id) {
    const d = this._dados(id); if (!d) return;
    this._msgLinha(id, 'Preparando o arquivo…');
    try {
      const r = await fetch(this._url('/camada/' + id + '/exportar'), { headers: this._cab() });
      if (!r.ok) { let j = null; try { j = await r.json(); } catch (_) {} throw new Error((j && j.erro) || ('erro ' + r.status)); }
      const blob = await r.blob(), a = document.createElement('a'), u = URL.createObjectURL(blob);
      a.href = u; a.download = this.nomeArquivo(d.nome); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 30000);
      this._msgLinha(id, 'Arquivo ' + a.download + ' baixado (' + this.num(d.n_feicoes) + (d.n_feicoes === 1 ? ' feição' : ' feições') + ', SIRGAS 2000 em graus).');
    } catch (e) { this._msgLinha(id, 'Não foi possível exportar: ' + e.message, true); }
  },

  /* ── importar ─────────────────────────────────────────────────────────── */
  /** separa as feições em partes: até `porChamada` feições e cerca de 6 MB cada */
  _partes(fs, porChamada) {
    const partes = []; let at = [], bytes = 0;
    fs.forEach(f => {
      const t = JSON.stringify(f).length;
      if (at.length && (at.length >= porChamada || bytes + t > this.MAX_BYTES)) { partes.push(at); at = []; bytes = 0; }
      at.push(f); bytes += t;
    });
    if (at.length) partes.push(at);
    return partes;
  },
  async importar() {
    if (this._enviando) return;
    const el = id => document.getElementById(id), msg = (t, erro) => { const m = el('cmuf-msg'); if (m) { m.textContent = t; m.className = erro ? 'err' : ''; } };
    const nome = el('cmuf-nome').value.trim(), desc = el('cmuf-desc').value.trim(), arq = el('cmuf-arq').files[0];
    if (!arq) return msg('Escolha o arquivo (GeoJSON ou Shapefile em .zip).', true);
    if (nome.length < 2) return msg('Dê um nome à camada (de 2 a 120 caracteres).', true);
    if (!window.FerramentasMapa || !FerramentasMapa.lerArquivo) return msg('O leitor de arquivos do mapa não está disponível nesta página.', true);
    const lim = this._cfg.limites, ib = this._ibge;
    this._enviando = true; el('cmuf-enviar').disabled = true;
    let criada = null, gravadas = 0; const recusadas = [];
    try {
      msg('Lendo o arquivo…');
      let lido;
      try { lido = await FerramentasMapa.lerArquivo(arq); } catch (e) { throw new Error('não foi possível ler ' + arq.name + ': ' + e.message); }
      const fs = ((lido.gj && lido.gj.features) || []).map(f => ({ type: 'Feature', geometry: (f && f.geometry) || null, properties: (f && f.properties) || null }));
      if (!fs.length) throw new Error('nenhuma feição no arquivo');
      if (fs.length > lim.feicoes) throw new Error('o arquivo tem ' + this.num(fs.length) + ' feições; o limite por camada é ' + this.num(lim.feicoes));
      criada = await this._req('POST', '', { nome, descricao: desc, arquivo: arq.name, territorial: (el('cmuf-terr') || {}).value });
      const partes = this._partes(fs, lim.por_chamada); let feitas = 0;
      for (const p of partes) {
        msg('Enviando: ' + this.num(feitas) + ' de ' + this.num(fs.length) + ' feições…');
        if (ib !== this._ibge) throw new Error('o município foi trocado durante o envio');
        const r = await this._req('POST', '/camada/' + criada.id + '/feicoes', { feicoes: p });
        gravadas += r.gravadas; r.recusadas.forEach(x => recusadas.push({ n: feitas + x.i + 1, motivo: x.motivo }));
        feitas += p.length;
      }
      this._resultado = { id: criada.id, nome: criada.nome, gravadas, total: fs.length, recusadas, src: lido.src, parou: null };
    } catch (e) {
      if (!criada) { this._enviando = false; el('cmuf-enviar').disabled = false; return msg('Não foi possível importar: ' + e.message, true); }
      this._resultado = { id: criada.id, nome: criada.nome, gravadas, total: null, recusadas, src: null, parou: e.message };
    }
    this._enviando = false;
    if (ib !== this._ibge) return;
    try { await this.listar(); } catch (_) {}
    this._linha = null; this._pintar();
    if (this._resultado && this._resultado.gravadas && this._dados(this._resultado.id)) this.ligar(this._resultado.id).then(() => this._pintar());
  },

  /* ── alterar propriedades e excluir ───────────────────────────────────── */
  async gravarPropriedades(id) {
    const nome = document.getElementById('cmup-nome').value.trim(), descricao = document.getElementById('cmup-desc').value.trim();
    const estado = document.getElementById('cmup-estado').value, visivel_inicial = document.getElementById('cmup-vis').checked;
    if (nome.length < 2) return this._msgLinha(id, 'O nome da camada tem de 2 a 120 caracteres.', true);
    const zoom = {}, nomes_campos = {};
    document.querySelectorAll('#cmup-nomes [data-nome]').forEach(i => { nomes_campos[i.dataset.nome] = i.value; });
    for (const [k, campo] of this.ZOOM) {
      const v = document.getElementById(campo).value.trim();
      if (v !== '' && !/^\d+$/.test(v)) return this._msgLinha(id, 'Zoom inválido: número inteiro de 0 a 24, ou em branco para não limitar.', true);
      zoom[k] = v === '' ? null : Number(v);
    }
    try {
      const r = await this._req('PUT', '/camada/' + id, Object.assign({ nome, descricao, estado, visivel_inicial, nomes_campos, territorial: (document.getElementById('cmup-terr') || {}).value }, zoom));
      const outraCor = this._no[id] && this._no[id].d.cor !== r.cor;
      if (this._no[id]) { this._no[id].d = Object.assign({}, this._no[id].d, r); this._carregar(id); }          // a faixa nova vale na hora
      await this.listar(); if (outraCor) await this.ligar(id);
      this._linha = null; this._pintar();
      if (window.CamadasMapa && CamadasMapa._agendar && CamadasMapa._map) CamadasMapa._agendar();
      this._msgLinha(id, 'Propriedades gravadas.');
    } catch (e) { this._msgLinha(id, 'Não foi possível gravar: ' + e.message, true); }
  },
  async excluir(id) {
    const motivo = document.getElementById('cmux-motivo').value.trim();
    if (motivo.length < 5) return this._msgLinha(id, 'Informe o motivo da exclusão (de 5 a 300 caracteres).', true);
    try {
      const r = await this._req('DELETE', '/camada/' + id, { motivo });
      this.desligar(id);
      await this.listar(); this._linha = null; this._resultado = null; this._pintar();
      const m = document.getElementById('cmu-geral'); if (m) m.textContent = 'Camada "' + r.nome + '" excluída (' + this.num(r.feicoes_apagadas) + (r.feicoes_apagadas === 1 ? ' feição apagada' : ' feições apagadas') + ').';
    } catch (e) { this._msgLinha(id, 'Não foi possível excluir: ' + e.message, true); }
  },

  /* ── pastas e subpastas ───────────────────────────────────────────────── */
  // F039 (Luiziana nº 64 a 67; Treze de Maio nº 77): o município escolhe a lista simples ou pastas e subpastas; quem grava camadas cria, renomeia,
  // move e exclui pastas e põe as camadas nelas. Excluir uma pasta não exclui camada: o que estava nela passa para a pasta de cima.
  /** lê o modo de apresentação e as pastas do município; sem as rotas (API de antes, ou ambiente sem a migração), fica a lista simples */
  async _lerPastas() {
    const ib = this._ibge, ler = tipo => this._req('GET', '/pastas' + tipo).then(p => (p && Array.isArray(p.pastas) && Array.isArray(p.camadas) ? p : null), () => null);
    const [v, b] = await Promise.all([ler(''), ler('?tipo=base')]);
    if (ib === this._ibge) { this._pastas = v; this._bases = v && b; }
  },
  /** depois de uma mudança: lê de novo, repinta a janela e atualiza as camadas base no painel "Camadas e estilos" */
  async _pastasMudaram() {
    this._pacao = null; await Promise.all([this._lerPastas(), this.listar().catch(() => null)]); this._pintar();          // a ordem das camadas acompanha a árvore
    if (window.CamadasBase) CamadasBase.lerPastas();
  },
  /** "Redes / Água": o nome da pasta depois do das pastas de cima */
  _caminho(ps, id) {
    const out = [];
    for (let p = ps.find(x => x.id === id); p && out.length < 10; p = ps.find(x => x.id === p.pai_id)) out.unshift(p.nome);
    return out.join(' / ');
  },
  /** as pastas na ordem da árvore (cada uma seguida das subpastas dela); sem a pasta `fora` e o que está abaixo dela */
  _ordemPastas(ps, fora) {
    const out = [];
    const desce = pai => ps.filter(p => p.pai_id === pai && p.id !== fora).forEach(p => { out.push(p); desce(p.id); });
    desce(null);
    return out;
  },
  async _mudarModo(modo) {
    try { await this._req('PUT', '/apresentacao', { modo }); await this._pastasMudaram(); }
    catch (e) {
      this._pintar();          // o botão volta ao modo que está valendo
      const m = document.getElementById('cmu-apres-msg'); m.textContent = 'Não foi possível mudar a apresentação: ' + e.message; m.className = 'err';
    }
  },
  /** confirma o formulário aberto: pasta nova, renomear, mover, excluir, ou a pasta de uma camada */
  async _pastaOk() {
    const a = this._pacao, el = id => document.getElementById(id), destino = () => +el('cmupa-dest').value || null;
    const msg = t => { const m = el('cmupa-msg'); m.textContent = t; m.className = 'err'; };
    try {
      if (a.modo === 'nova' || a.modo === 'ren') {
        const nome = el('cmupa-nome').value.trim();
        if (!nome) return msg('Informe o nome da pasta.');
        if (a.modo === 'nova') await this._req('POST', '/pastas', { nome, pai_id: a.id, tipo: a.tipo });
        else await this._req('PUT', '/pasta/' + a.id, { nome });
      } else if (a.modo === 'mov') await this._req('PUT', '/pasta/' + a.id, { pai_id: destino() });
      else if (a.modo === 'exc') await this._req('DELETE', '/pasta/' + a.id);
      else await this._req('PUT', (a.modo === 'base' ? '/base/' : '/camada/') + a.id + '/pasta', { pasta_id: destino() });
    } catch (e) { return msg('Não foi possível: ' + e.message); }
    await this._pastasMudaram();
  },

  /* ── ordem de sobreposição ────────────────────────────────────────────── */
  // F040 (Luiziana nº 68; Treze de Maio nº 80): a ordem da lista é a do desenho, com a primeira por cima. Muda arrastando a linha pela alça (mouse, caneta ou
  // toque) ou pelos botões ▲ e ▼; em pastas, camadas e pastas também mudam de nível (arvoreOrdem.js). Cada mudança é gravada na hora, para todos.
  _arvs: {},          // as duas árvores, como foram pintadas: vetorial e base
  _gravandoOrdem: false,
  /** a árvore de uma linha: a tabela das base ou a das vetoriais */
  _arvDe(tr) { return this._arvs[tr.closest('#cmu-tab-base') ? 'base' : 'vetorial']; },
  _pegar(ev, alca) {
    const tr = alca.closest('tr');
    ArvoreOrdem.pegar(ev, alca, { arvore: this._arvDe(tr), sel: 'tr', area: tr.closest('table'), rolagem: tr.closest('#cmu-folha'), soltar: (it, pai, antes) => this._gravarOrdem(it, pai, antes) });
  },
  /** ▲ (d = −1) ou ▼ (d = 1): uma posição entre os itens do mesmo lugar */
  _passo(tr, d) { const it = ArvoreOrdem.item(this._arvDe(tr), tr), p = ArvoreOrdem.passo(it, d); this._gravarOrdem(it, p.pai, p.antes, d); },
  /** grava e lê de novo; `foco`: o botão que a pessoa usou continua com o foco (na ponta, o outro) */
  async _gravarOrdem(it, pai, antes, foco) {
    if (this._gravandoOrdem) return;
    this._gravandoOrdem = true;
    const dizer = (t, erro) => { const m = document.getElementById('cmu-ord-msg'); if (m) { m.textContent = t; m.className = erro ? 'err' : 'cdt-cinza'; } };
    dizer('Gravando a ordem…');
    let falha = null;
    try { await this._req('PUT', '/ordem', Object.assign({ tipo: it.t.tipo, [it.oque]: it.id, antes }, it.t.arv ? { pasta_id: pai } : {})); } catch (e) { falha = e.message; }
    try { await this._pastasMudaram(); } finally { this._gravandoOrdem = false; }
    dizer(falha ? 'Não foi possível mudar a ordem: ' + falha : 'Ordem gravada.', falha);
    if (!foco) return;
    const linha = '#cmu-folha tr[data-' + (it.oque === 'pasta' ? 'pasta' : it.t.tipo === 'base' ? 'base' : 'linha') + '="' + it.id + '"] ', b = p => document.querySelector(linha + '[data-passo="' + p + '"]:not(:disabled)');
    const alvo = b(foco) || b(-foco); if (alvo) alvo.focus();
  },

  /* ── janela ───────────────────────────────────────────────────────────── */
  _css() {
    if (document.getElementById('cmu-css')) return;
    const s = document.createElement('style'); s.id = 'cmu-css';
    // o tema escuro pinta os campos com !important; esta janela é sempre clara
    s.textContent = ['#cmu-folha input,#cmu-folha select,#cmu-painel input,#cmu-painel select,#cmurg-folha input{background:#fff!important;color:#222!important;border-color:#bbb!important}', '#cmu-folha table{border-collapse:collapse;width:100%;font-size:12px}', '#cmu-folha th,#cmu-folha td{border-bottom:1px solid #dde3e0;padding:5px 6px;text-align:left;vertical-align:top}',
      '#cmu-folha th{font-size:11px;color:#445}', '#cmu-folha td.bt{min-width:250px}', '#cmu-folha td.bt .cdt-b{margin:1px 3px 1px 0}', '#cmu-folha .err{color:#b23b00}', '#cmu-folha .cmu-est{display:inline-block;border-radius:10px;padding:1px 8px;font-size:11px;border:1px solid #c9d2cd;background:#f1f4f2;color:#333}',
      '#cmu-folha .cmu-publicado{background:#e3f4e8;border-color:#9fd0ad;color:#14532d}', '#cmu-folha .cmu-rascunho,#cmu-folha .cmu-pendente{background:#fff4e0;border-color:#f0c36d;color:#6b4300}', '#cmu-folha select{font:inherit;font-size:12px;padding:3px 4px}',
      '#cmu-folha .cmu-sub{background:#f6f8f7}', '#cmu-folha .cmu-sub input[type=text]{font:inherit;font-size:12px;padding:4px 6px;border:1px solid #bbb;border-radius:4px;width:100%;box-sizing:border-box}',
      '#cmu-folha .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:6px 0}', '#cmu-folha .lin label{display:flex;flex-direction:column;font-size:11px;color:#445;flex:1;min-width:180px;gap:2px}',
      '#cmu-folha .lin label.cx{flex-direction:row;align-items:center;flex:0 0 auto;min-width:0;gap:4px;cursor:pointer}', '#cmu-folha .lin label.z{flex:0 0 auto;min-width:0;width:150px}', '#cmu-folha .lin label.nc{flex:0 0 auto;min-width:0;width:230px}',
      '#cmu-feicao label{display:flex;flex-direction:column;font-size:11px;color:#445;gap:2px;margin:6px 0}', '#cmu-feicao label small{color:#889}', '#cmu-painel .err{color:#b23b00}',
      '#cmu-hist,#cmu-est{margin-top:8px}', '.cmu-fz{border-top:1px solid #dde3e0;margin-top:6px;padding-top:6px}', '#cmu-folha .cmu-es{grid-template-columns:repeat(auto-fill,minmax(120px,1fr));align-items:end}', '#cmu-folha .cmu-es[hidden]{display:none}', '#cmu-terr{margin:8px 0;border:1px solid #dde3e0;border-radius:6px;padding:6px 8px}', '#cmu-terr summary{cursor:pointer}', '#cmu-terr label{display:block;cursor:pointer}', '#cmu-terr th{width:170px;font-size:12px;color:#222;font-weight:400}', '#cmu-terr i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}', '.cmu-es{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;align-items:end}', '.cmu-es label{display:flex;flex-direction:column;font-size:11px;color:#445;gap:2px}', '.cmu-es input,.cmu-es select{font:inherit;font-size:12px;border:1px solid #bbb;border-radius:4px;height:26px;padding:2px 4px;width:100%;box-sizing:border-box}', '.cmu-h{border-top:1px solid #e3e8e5;padding:5px 0;overflow-wrap:anywhere}', '.cmu-h small{display:block;color:#667;font-size:10.5px}',
      '#cmu-feicao input[type=text]{font:inherit;font-size:12px;padding:4px 6px;border:1px solid #bbb;border-radius:4px;box-sizing:border-box}',
      '#cmurg-folha .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}', '#cmurg-folha .err{color:#b23b00}', '#cmurg-filtro{flex:1;min-width:180px}',
      '#cmurg-folha input[type=text]{font:inherit;font-size:12px;padding:4px 6px;border:1px solid #bbb;border-radius:4px;box-sizing:border-box}',
      '#cmurg-folha label{display:flex;flex-direction:column;font-size:11px;color:#445;gap:2px;margin:6px 0}', '#cmurg-campos .par{display:flex;gap:6px;margin:4px 0}', '#cmurg-campos [data-k]{width:34%}', '#cmurg-campos [data-v]{flex:1}',
      '.cmurg-item{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left;font:inherit;font-size:12px;padding:6px 8px;margin:3px 0;border:1px solid #d5dbd8;border-radius:6px;background:#fbfcfb;color:#223;cursor:pointer}',
      '.cmurg-item[hidden]{display:none}', '.cmurg-item small{color:#667}', '#cmurg-rotulo{font-size:14px;font-weight:600;margin:6px 0}', '#cmurg-dados{border-collapse:collapse;width:100%;font-size:12px}',
      '#cmurg-dados th,#cmurg-dados td{border-bottom:1px solid #dde3e0;padding:4px 6px;text-align:left;vertical-align:top}', '#cmurg-dados th{color:#445;width:34%}',
      '#cmu-folha .cmu-pasta td{background:#eef3f0}', '#cmu-folha .cmu-abre{border:0;background:none;color:#223;cursor:pointer;font-size:12px;padding:0 4px}', '#cmu-folha .cmu-pasta .bt{margin-left:8px}', '#cmu-folha h4{margin:14px 0 4px;font-size:13px}',
      '#cmu-tab-vet td:first-child{min-width:190px}', '#cmu-folha .cmu-ord{white-space:nowrap;margin-right:4px}', '#cmu-folha .cmu-alca{display:inline-block;padding:2px 6px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;color:#556;font-size:15px}', '#cmu-folha .cmu-ord button{border:0;background:none;color:#445;cursor:pointer;font-size:11px;padding:3px}', '#cmu-folha .cmu-ord button:disabled{color:#c5ccc8;cursor:default}',
      '#cmu-folha tr.cmu-vai td{opacity:.45}', '#cmu-folha tr.cmu-antes td{box-shadow:inset 0 3px 0 #1f6e4a}', '#cmu-folha tr.cmu-depois td{box-shadow:inset 0 -3px 0 #1f6e4a}', '#cmu-folha tr.cmu-dentro td{background:#cfe8d9}', '#cmu-folha .cmu-raiz td{border:1px dashed #1f6e4a;color:#1f6e4a;text-align:center}', '#cmu-ord-msg:empty{display:none}', '#cmu-ord-msg{position:sticky;top:-26px;background:#fff;padding:3px 0;font-size:12px;z-index:1}',
      '#cmu-form{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin-top:12px;background:#fbfcfb}', '#cmu-form input[type=text]{font:inherit;font-size:12px;padding:4px 6px;border:1px solid #bbb;border-radius:4px}',
      '#cmu-res{border:1px solid #cfe3d6;background:#f2faf5;border-radius:6px;padding:6px 9px;margin:8px 0;font-size:12px}', '#cmu-res.parou{border-color:#f0c36d;background:#fff4e0}', '#cmu-res ul{margin:4px 0 0 18px;padding:0}'].join('\n');
    document.head.appendChild(s);
  },
  async abrir() {
    if (window.CadastroMapa && CadastroMapa._css) CadastroMapa._css();
    this._css();
    let d = document.getElementById('cmu-janela'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'cmu-janela'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>📥 Camadas do município</b><span style="flex:1"></span><button class="cdt-b" id="cmu-fechar">Fechar</button></div><div class="cdt-folha" id="cmu-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#cmu-fechar').onclick = () => d.remove();
    const folha = d.querySelector('#cmu-folha'), aviso = t => { folha.innerHTML = '<div class="cdt-aviso">' + this.esc(t) + '</div>'; };
    this._sincronizar();
    if (!this._logado()) return aviso('Entre com seu usuário para ver as camadas do município.');
    try { await this.listar(); }
    catch (e) { return aviso(e.status === 503 ? 'As camadas vetoriais do município ainda não foram habilitadas neste ambiente.' : e.message); }
    await this._lerPastas();
    this._linha = null; this._resultado = null; this._pacao = null;
    this._pintar();
  },
  _msgLinha(id, texto, erro) {
    const m = document.querySelector('#cmu-folha [data-msg="' + id + '"]'); if (!m) return;
    m.textContent = texto; m.className = erro ? 'err' : 'cdt-cinza';
  },
  _ligarOuNao(id, ligar) {
    if (ligar) this.ligar(id).then(() => this._situacao(id)); else { this.desligar(id); this._situacao(id); }
  },
  /** F041 (Luiziana nº 70): liga o que falta na pasta e nas subpastas, ou desliga tudo o que está ligado nelas */
  _ligarPasta(pid, ligar) {
    ArvoreOrdem.dentro(this._arvs.vetorial, pid).filter(c => (ligar ? c.n_feicoes && !this.noMapa(c.id) : this._no[c.id])).forEach(c => this._ligarOuNao(c.id, ligar));
    document.querySelectorAll('#cmu-folha [data-mapa]').forEach(b => { b.checked = this.noMapa(+b.dataset.mapa); });
    this._marcarPastas();
  },
  /** a caixa de cada pasta: todas ligadas, nenhuma ou parte */
  _marcarPastas() {
    document.querySelectorAll('#cmu-folha [data-tmapa]').forEach(b => { b.checked = this.noMapa(+b.dataset.tmapa); });
    document.querySelectorAll('#cmu-folha [data-mpasta]').forEach(b => {
      const cs = ArvoreOrdem.dentro(this._arvs.vetorial, +b.dataset.mpasta).filter(c => c.n_feicoes);
      ArvoreOrdem.marcarCaixa(b, cs.filter(c => this.noMapa(c.id)).length, cs.length);
    });
  },
  /** o que dizer da camada ligada: carregando por área, cortada, com erro */
  _situacao(id) {
    const n = this._no[id], m = document.querySelector('#cmu-folha [data-sit="' + id + '"]'); if (!m) return;
    const z = n && this._mapa().getZoom(), fx = n && this.faixa(n.d, z);
    m.textContent = !n ? '' : fx.fora ? 'esta camada aparece ' + (fx.fora === 'aproxime' ? 'a partir do zoom ' + fx.de : 'até o zoom ' + fx.ate) + ' (o mapa está no ' + z + '): ' + fx.fora + ' o mapa'
      : n.erro ? 'não carregou: ' + n.erro
      : n.cortou ? (n.nivel != null ? 'há mais de 20.000 feições na área do zoom ' + n.nivel + ', o máximo da fonte de dados desta camada' : 'há mais de 20.000 feições nesta área: aproxime o mapa')
      : !n.tudo ? 'camada grande: o mapa mostra a área visível' : '';
    m.className = n && n.erro ? 'err' : 'cdt-cinza';
  },
  /* ── camadas territoriais (F044: Nova Prata NP16) ─────────────────────── */
  /** as três que são do cadastro: quantas feições o município tem, se está no mapa, e como ligar */
  _doCadastro() {
    const C = window.CadastroMapa, r = (C && C._resumo) || {};
    return [{ chave: 'logradouros', nome: 'Logradouros', n: r.logradouros, ligada: () => C._camada('logradouros').ligada, mudar: v => C.toggle('logradouros', v) },
      { chave: 'bairros', nome: 'Bairros', n: (r.divisoes || {}).bairros, ligada: () => (TerritoriosCadastro._c.bairros || {}).ligada, mudar: v => TerritoriosCadastro.toggle('bairros', v) },
      { chave: 'zonas', nome: 'Zoneamento', n: r.zonas, ligada: () => ViabilidadeCadastro._ligada, mudar: v => ViabilidadeCadastro.toggle(v) }];
  },
  /** o quadro das camadas territoriais: o que o município tem de cada uma, e onde entra o que falta */
  _quadroTerritorial() {
    const E = x => this.esc(x), T = this._cfg.territoriais, n = v => this.num(v) + (v === 1 ? ' feição' : ' feições');
    const caixa = (atr, id, on, t) => '<label><input type="checkbox" ' + atr + '="' + id + '"' + (on ? ' checked' : '') + '> ' + t + '</label>';
    const doTipo = t => { const cs = this._cfg.camadas.filter(c => c.territorial === t.chave && c.n_feicoes); return { nome: t.nome, cor: t.cor, tem: cs.length > 0,
      html: cs.map(c => caixa('data-tmapa', c.id, this.noMapa(c.id), E(c.nome) + ' (' + n(c.n_feicoes) + ')')).join('') || '<span class="cdt-cinza">sem dados</span>' + (this._cfg.pode_gravar ? ' <button class="cdt-b" data-timp="' + t.chave + '">Importar</button>' : '') }; };
    const doCad = this._doCadastro().map(c => ({ nome: c.nome, cor: null, tem: c.n > 0, html: c.n > 0 ? caixa('data-cterr', c.chave, c.ligada(), 'cadastro do município (' + n(c.n) + ')') : '<span class="cdt-cinza">sem dados; entra por “Importar para o cadastro”</span>' }));
    const ls = [doTipo(T[0])].concat(doCad, T.slice(1).map(doTipo));
    return '<details id="cmu-terr"' + (this._terrAberto ? ' open' : '') + '><summary><b>Camadas territoriais</b> (' + ls.filter(l => l.tem).length + ' de ' + ls.length + ' com dados)</summary><table>' +
      ls.map(l => '<tr><th>' + (l.cor ? '<i style="background:' + l.cor + '"></i>' : '<i></i>') + E(l.nome) + '</th><td>' + l.html + '</td></tr>').join('') + '</table></details>';
  },
  _escolhaTerritorial(id, atual) {
    return !this._cfg.territoriais ? '' : '<label>Camada territorial<select id="' + id + '"><option value="">não é</option>' + this._cfg.territoriais.map(t => '<option value="' + t.chave + '"' + (t.chave === atual ? ' selected' : '') + '>' + this.esc(t.nome) + '</option>').join('') + '</select></label>';
  },
  _pintar() {
    const folha = document.querySelector('#cmu-janela #cmu-folha'); if (!folha || !this._cfg) return;
    const E = x => this.esc(x), cfg = this._cfg, grava = !!cfg.pode_gravar, cs = cfg.camadas, L_ = this._linha, R = this._resultado;
    const data = v => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
    let h = '<div class="cdt-nota">Camadas vetoriais gravadas para este município. Ligue uma camada para vê-la no mapa; ligada, ela entra também em “Camadas e estilos”, onde dá para mudar o estilo, pôr rótulos e exportar em KML, Shapefile, DXF, XLSX ou CSV.</div>';
    h += '<div id="cmu-geral" class="cdt-cinza"></div>' + (cfg.territoriais ? this._quadroTerritorial() : '');
    const PS = this._pastas, PB = this._bases, temBase = !!PB && PB.camadas.length + PB.pastas.length > 0, arv = !!PS && PS.modo === 'pastas', A = this._pacao;
    if (PS && grava) h += '<div class="lin" id="cmu-apres"><span>Apresentação das camadas:</span>' + [['lista', 'Lista simples'], ['pastas', 'Pastas e subpastas']].map(x =>
      '<label class="cx"><input type="radio" name="cmu-modo" value="' + x[0] + '"' + (PS.modo === x[0] ? ' checked' : '') + '> ' + x[1] + '</label>').join('') +
      (arv ? '<button class="cdt-b" id="cmu-pasta-nova">＋ Nova pasta</button>' : '') + '<span id="cmu-apres-msg"></span></div>';
    // com um formulário aberto, sem ordem: gravar repinta a janela e o que foi digitado se perderia
    const ord = grava && !!PS && !A && !L_ && (cs.length > 0 || temBase), ordem = (irmaos, id) => (!ord ? '' : '<span class="cmu-ord"><span class="cmu-alca" title="Arraste para mudar de lugar" aria-hidden="true">⠿</span>' + [[-1, '▲', 'Mais para cima', 0], [1, '▼', 'Mais para baixo', irmaos.length - 1]].map(x =>
      '<button data-passo="' + x[0] + '" title="' + x[2] + '" aria-label="' + x[2] + '"' + (irmaos.indexOf(id) === x[3] ? ' disabled' : '') + '>' + x[1] + '</button>').join('') + '</span>');
    if (ord) h += '<div class="cdt-nota" id="cmu-ord-nota">Ordem: arraste pelo ⠿, ou use ▲ e ▼. A camada de cima cobre as de baixo no mapa; a mudança é gravada na hora e vale para todos.</div>';
    h += '<div id="cmu-ord-msg" role="status" aria-live="polite"></div>';
    /** o formulário da ação aberta numa pasta (nova, renomear, mover, excluir) ou numa camada (a pasta dela), na árvore t (vetoriais ou base) */
    const formPasta = t => {
      const p = t.pastas.find(x => x.id === A.id), c = t.camadas.find(x => x.id === A.id);
      const campo = v => '<label>Nome da pasta<input type="text" id="cmupa-nome" maxlength="80" value="' + E(v) + '"></label>';
      const escolha = (rotulo, vazio, atual, fora) => '<label>' + rotulo + '<select id="cmupa-dest"><option value="">' + vazio + '</option>' + this._ordemPastas(t.pastas, fora).map(o =>
        '<option value="' + o.id + '"' + (o.id === atual ? ' selected' : '') + '>' + E(this._caminho(t.pastas, o.id)) + '</option>').join('') + '</select></label>';
      const f = {
        nova: () => [A.id == null ? 'Nova pasta na raiz.' : 'Nova subpasta de “' + E(p.nome) + '”.', campo(''), 'Criar'],
        ren: () => ['Renomear a pasta “' + E(p.nome) + '”.', campo(p.nome), 'Renomear'],
        mov: () => ['Mover a pasta “' + E(p.nome) + '” para dentro de:', escolha('Destino', '(raiz)', p.pai_id, p.id), 'Mover'],
        exc: () => ['Excluir a pasta “' + E(p.nome) + '”: ' + (p.pai_id == null ? 'as subpastas dela passam para a raiz e as camadas ficam sem pasta'
          : 'as subpastas e as camadas dela passam para a pasta “' + E(t.pastas.find(x => x.id === p.pai_id).nome) + '”') + '. Nenhuma camada é excluída.', '', 'Excluir a pasta'],
        cam: () => ['Pasta da camada “' + E(c.nome) + '”.', escolha('Pasta', '(sem pasta)', t.da[A.id], null), 'Gravar'],
      }[A.modo === t.acao ? 'cam' : A.modo]();
      return '<tr class="cmu-sub" id="cmupa"><td colspan="' + t.cols + '"><div id="cmupa-texto">' + f[0] + '</div><div class="lin">' + f[1] + '<button class="cdt-b cdt-pri" id="cmupa-ok">' + f[2] +
        '</button><button class="cdt-b" data-pcancela="1">Cancelar</button><span id="cmupa-msg"></span></div></td></tr>';
    };
    if (R) {
      h += '<div id="cmu-res"' + (R.parou ? ' class="parou"' : '') + '>' + (R.parou
        ? '<b>O envio parou:</b> ' + E(R.parou) + '. A camada “' + E(R.nome) + '” ficou com ' + this.num(R.gravadas) + (R.gravadas === 1 ? ' feição' : ' feições') + ': exclua e importe de novo para tê-la inteira.'
        : '<b>Camada “' + E(R.nome) + '” importada:</b> ' + this.num(R.gravadas) + ' de ' + this.num(R.total) + (R.total === 1 ? ' feição gravada' : ' feições gravadas') + (R.src ? ' · sistema de referência: ' + E(R.src) : '') + '.') +
        (R.recusadas.length ? '<div>' + this.num(R.recusadas.length) + (R.recusadas.length === 1 ? ' recusada' : ' recusadas') + ' (pela ordem no arquivo):<ul>' + R.recusadas.slice(0, 20).map(x => '<li>nº ' + x.n + ': ' + E(x.motivo) + '</li>').join('') +
          (R.recusadas.length > 20 ? '<li>… e mais ' + this.num(R.recusadas.length - 20) + '</li>' : '') + '</ul></div>' : '') + '</div>';
    }
    const linha = (c, nivel) => {
      const lig = this.noMapa(c.id), zs = this.resumoZoom(c), zv = k => (c[k] == null ? '' : c[k]);
      let l = '<tr data-linha="' + c.id + '"><td' + (nivel ? ' style="padding-left:' + (6 + 18 * nivel) + 'px"' : '') + '>' + ordem(ArvoreOrdem.irmaos({ t: vet, oque: 'camada' }, vet.da[c.id] || null), c.id) + SimboloCamada.svg(c.geometria, CamadasMapa.estilo({ id: 'mun:' + c.id, estiloPadrao: this._estilo(c) })) + ' <b>' + E(c.nome) + '</b>' + (c.descricao ? '<br><span class="cdt-cinza">' + E(c.descricao) + '</span>' : '') + (c.arquivo ? '<br><span class="cdt-cinza">arquivo: ' + E(c.arquivo) + '</span>' : '') +
        (zs ? '<br><span class="cdt-cinza" data-zoom="' + c.id + '">' + E(zs) + '</span>' : '') +
        '<br><span data-sit="' + c.id + '"></span><span data-msg="' + c.id + '"></span></td>' +
        '<td>' + E(this.TIPOS[c.geometria] || c.geometria) + '</td><td>' + this.num(c.n_feicoes) + '</td><td data-pub="' + c.id + '"><span class="cmu-est cmu-' + E(c.estado) + '" title="Quem vê: ' + E(this.QUEM_VE[c.estado] || '') + '">' + E(this.ESTADOS[c.estado] || c.estado) + '</span>' +
        (c.visivel_inicial ? '<br><span class="cdt-cinza">ligada ao abrir o mapa</span>' : '') + '</td><td>' + E(data(c.atualizado_em)) + (c.atualizado_por_email ? '<br><span class="cdt-cinza">' + E(c.atualizado_por_email) + '</span>' : '') + '</td>' +
        '<td class="bt"><label class="cx" style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;margin-right:6px"><input type="checkbox" data-mapa="' + c.id + '"' + (lig ? ' checked' : '') + (c.n_feicoes ? '' : ' disabled') + '> No mapa</label>' +
        (c.area ? '<button class="cdt-b" data-ir="' + c.id + '" title="Fecha a janela e leva o mapa até a camada">Ir até</button>' : '') +
        '<button class="cdt-b" data-exp="' + c.id + '" title="Baixa a camada inteira em GeoJSON (SIRGAS 2000, em graus)">Exportar GeoJSON</button>' +
        (grava ? '<button class="cdt-b" data-prop="' + c.id + '">Propriedades</button>' + (c.estilos_zoom ? '<button class="cdt-b" data-estl="' + c.id + '" title="O estilo geral da camada e os das faixas de zoom, para todos">Estilos</button>' : '') + '<button class="cdt-b" data-exc="' + c.id + '">Excluir</button>' : '') +
        (grava && arv ? '<button class="cdt-b" data-cpasta="' + c.id + '" title="Põe a camada numa pasta, ou tira da pasta">Pasta</button>' : '') + '</td></tr>' +
        (A && A.modo === 'cam' && A.id === c.id ? formPasta(vet) : '');
      if (L_ && L_.id === c.id && L_.modo === 'prop')
        l += '<tr class="cmu-sub" data-sub="' + c.id + '"><td colspan="6"><div class="lin"><label>Nome<input type="text" id="cmup-nome" maxlength="120" value="' + E(c.nome) + '"></label><label style="flex:2">Descrição<input type="text" id="cmup-desc" maxlength="1000" value="' + E(c.descricao || '') + '"></label>' + this._escolhaTerritorial('cmup-terr', c.territorial) + '</div>' +
          '<div class="lin" id="cmup-zoom">' + [['Desenho: do zoom', 'zoom_min'], ['até o zoom', 'zoom_max'], ['Dados (fonte): do zoom', 'zoom_fonte_min'], ['até o zoom', 'zoom_fonte_max']].map((x, i) =>
            '<label class="z">' + x[0] + '<input type="text" inputmode="numeric" maxlength="4" id="' + this.ZOOM[i][1] + '" value="' + zv(x[1]) + '"></label>').join('') + '</div>' +
          '<div class="cdt-nota" id="cmup-zoom-nota">Faixas de zoom, de 0 a 24 (em branco: sem limite). Desenho: em que zoom a camada aparece no mapa. Dados (fonte): em que zoom as feições são buscadas no servidor; ' +
          'abaixo dela a camada não aparece e, acima, valem as feições buscadas para o zoom máximo. Zoom atual do mapa: ' + (this._mapa() ? this._mapa().getZoom() : '—') + '.</div>' +
          (c.campos.length ? '<div class="cdt-nota" id="cmup-nomes-nota">Nomes de apresentação dos campos: aparecem no lugar da chave, que não muda (em branco, vale a chave).</div><div class="lin" id="cmup-nomes">' +
            c.campos.map(k => '<label class="nc">' + E(k) + '<input type="text" maxlength="80" data-nome="' + E(k) + '" value="' + E(c.nomes_campos[k] || '') + '"></label>').join('') + '</div>' : '') +
          '<div class="lin"><label style="flex:0 0 auto;min-width:150px">Estado de publicação<select id="cmup-estado">' + Object.keys(this.ESTADOS).map(k => '<option value="' + k + '"' + (c.estado === k ? ' selected' : '') + '>' + E(this.ESTADOS[k]) + '</option>').join('') + '</select></label>' +
          '<label class="cx"><input type="checkbox" id="cmup-vis"' + (c.visivel_inicial ? ' checked' : '') + '> Ligada ao abrir o mapa</label>' +
          '<button class="cdt-b cdt-pri" id="cmup-gravar">Gravar</button><button class="cdt-b" data-cancela="1">Cancelar</button></div>' +
          '<div class="cdt-nota" id="cmup-quem"></div></td></tr>';
      if (L_ && L_.id === c.id && L_.modo === 'estl') l += this._formEstilos(c);
      if (L_ && L_.id === c.id && L_.modo === 'exc')
        l += '<tr class="cmu-sub" data-sub="' + c.id + '"><td colspan="6"><div>Excluir a camada “' + E(c.nome) + '”: as ' + this.num(c.n_feicoes) + ' feições e os arquivos anexados a elas são apagados e não voltam; fica só o registro de que a camada existiu, com quem excluiu e o motivo.</div>' +
          '<div class="lin"><label>Motivo da exclusão<input type="text" id="cmux-motivo" maxlength="300"></label><button class="cdt-b cdt-pri" id="cmux-excluir">Excluir a camada</button><button class="cdt-b" data-cancela="1">Cancelar</button></div></td></tr>';
      return l;
    };
    // uma camada base na lista: ligar, desligar e ajustar é no painel "Camadas e estilos"
    const linhaBase = (c, nivel) => '<tr data-base="' + c.id + '"><td' + (nivel ? ' style="padding-left:' + (6 + 18 * nivel) + 'px"' : '') + '>' + ordem(ArvoreOrdem.irmaos({ t: bas, oque: 'camada' }, bas.da[c.id] || null), c.id) + '<b>' + E(c.nome) + '</b></td><td>' + E(c.grupo) + '</td><td>' + (c.ativo ? '' : '<span class="cdt-cinza">desativada</span>') + '</td>' +
      '<td class="bt">' + (grava && arv ? '<button class="cdt-b" data-cbase="' + c.id + '" title="Põe a camada base numa pasta, ou tira da pasta">Pasta</button>' : '') + '</td></tr>' + (A && A.modo === 'base' && A.id === c.id ? formPasta(bas) : '');
    // as duas árvores, separadas: a das camadas vetoriais e a das camadas base (Luiziana nº 64; Treze de Maio nº 77)
    const daDe = P => { const da = {}; if (P) P.camadas.forEach(x => { da[x.id] = x.pasta_id; }); return da; };
    const vet = { tipo: 'vetorial', arv, acao: 'cam', cols: 6, pastas: PS ? PS.pastas : [], camadas: cs, da: daDe(PS), linha }, bas = { tipo: 'base', arv, acao: 'base', cols: 4, pastas: temBase ? PB.pastas : [], camadas: temBase ? PB.camadas : [], da: daDe(PB), linha: linhaBase };
    this._arvs = { vetorial: vet, base: bas };
    const corpoDe = t => {
      if (!arv) return t.camadas.map(c => t.linha(c, 0)).join('');
      // em pastas: cada pasta, as subpastas dela e depois as camadas dela; no fim, as camadas sem pasta. Quem só lê não vê pasta sem camada
      const dentro = pid => t.camadas.filter(c => (t.da[c.id] || null) === pid), minha = A && A.modo !== 'cam' && A.modo !== 'base' && A.tipo === t.tipo;
      const tem = p => dentro(p.id).length > 0 || t.pastas.some(f => f.pai_id === p.id && tem(f));
      const desce = (pai, nivel) => t.pastas.filter(p => p.pai_id === pai && (grava || tem(p))).map(p => {
        const n = dentro(p.id).length, fechada = this._fechadas[p.id];
        return '<tr class="cmu-pasta" data-pasta="' + p.id + '"><td colspan="' + t.cols + '" style="padding-left:' + (6 + 18 * nivel) + 'px">' + ordem(ArvoreOrdem.irmaos({ t, oque: 'pasta' }, pai), p.id) + '<button class="cmu-abre" data-abre="' + p.id + '" title="Recolher ou abrir a pasta">' + (fechada ? '▸' : '▾') +
          '</button> ' + (t.tipo === 'vetorial' ? ArvoreOrdem.caixa('data-mpasta', p.id, E(p.nome)) : '') + ' 📁 <b>' + E(p.nome) + '</b> <span class="cdt-cinza cmu-n">' + (n ? n + (n === 1 ? ' camada' : ' camadas') : 'sem camadas') + '</span>' + (t.tipo === 'vetorial' ? ArvoreOrdem.parte : '') +
          (grava ? ' <span class="bt">' + [['pnova', '＋ Subpasta'], ['pren', 'Renomear'], ['pmov', 'Mover'], ['pexc', 'Excluir']].map(x => '<button class="cdt-b" data-' + x[0] + '="' + p.id + '">' + x[1] + '</button>').join('') + '</span>' : '') + '</td></tr>' +
          (minha && A.id === p.id ? formPasta(t) : '') + (fechada ? '' : desce(p.id, nivel + 1) + dentro(p.id).map(c => t.linha(c, nivel + 1)).join(''));
      }).join('');
      return (minha && A.id == null ? formPasta(t) : '') + desce(null, 0) + dentro(null).map(c => t.linha(c, 0)).join('') +
        (ord ? '<tr class="cmu-raiz" hidden><td colspan="' + t.cols + '">Solte aqui para deixar fora das pastas</td></tr>' : '');
    };
    const corpo = corpoDe(vet);
    if (temBase) h += '<h4 id="cmu-h-vet">Camadas vetoriais</h4>';
    h += corpo ? '<div style="overflow-x:auto"><table id="cmu-tab-vet"><thead><tr><th>Camada</th><th>Tipo</th><th>Feições</th><th>Publicação</th><th>Atualizada</th><th></th></tr></thead><tbody>' + corpo + '</tbody></table></div>'
      : '<div class="cdt-aviso" id="cmu-vazio">Nenhuma camada gravada para este município' + (grava ? ': importe um arquivo abaixo.' : '.') + '</div>';
    if (temBase) h += '<h4 id="cmu-h-base">Camadas base (imagens e mapas de fundo)</h4>' + (grava && arv ? '<div class="lin"><button class="cdt-b" id="cmub-pasta-nova">＋ Nova pasta</button></div>' : '') +
      '<div style="overflow-x:auto"><table id="cmu-tab-base"><thead><tr><th>Camada base</th><th>Grupo</th><th>Situação</th><th></th></tr></thead><tbody>' + corpoDe(bas) + '</tbody></table></div>' +
      '<div class="cdt-nota">As camadas base são ligadas e ajustadas em “Camadas e estilos”; o cadastro delas é do administrador.</div>';
    if (grava) {
      h += '<div id="cmu-form"><b>Nova camada por importação de arquivo</b>' +
        '<div class="lin"><label style="flex:2">Arquivo (GeoJSON, ou Shapefile em .zip com o .prj)<input type="file" id="cmuf-arq" accept=".geojson,.json,.zip,application/geo+json,application/json,application/zip"></label></div>' +
        '<div class="lin"><label>Nome da camada<input type="text" id="cmuf-nome" maxlength="120"></label><label style="flex:2">Descrição (opcional)<input type="text" id="cmuf-desc" maxlength="1000"></label>' + this._escolhaTerritorial('cmuf-terr') +
        '<button class="cdt-b cdt-pri" id="cmuf-enviar">Importar</button></div><div id="cmuf-msg"></div>' +
        '<div class="cdt-nota">As coordenadas são gravadas em SIRGAS 2000 (graus). Arquivo em outro sistema é convertido quando o próprio arquivo diz qual é (o .prj do Shapefile ou o “crs” do GeoJSON). Limites: ' +
        this.num(cfg.limites.feicoes) + ' feições por camada, ' + this.num(cfg.limites.vertices) + ' vértices por feição e ' + this.num(cfg.limites.camadas) + ' camadas por município. A feição que não puder ser gravada é recusada com o motivo, sem impedir as demais.</div></div>';
    } else h += '<div class="cdt-nota" id="cmu-so-leitura">Seu perfil neste município permite ver e exportar as camadas; importar, alterar e excluir pedem a permissão de gravar camadas.</div>';
    folha.innerHTML = h;
    folha.querySelectorAll('.cmu-alca').forEach(e => { e.onpointerdown = ev => this._pegar(ev, e); });
    folha.querySelectorAll('[data-passo]').forEach(b => { b.onclick = () => this._passo(b.closest('tr'), +b.dataset.passo); });
    cs.forEach(c => this._situacao(c.id));
    const repinta = (id, modo) => { this._linha = modo ? { id, modo } : null; this._pintar(); };
    folha.querySelectorAll('[data-mapa]').forEach(b => { b.onchange = () => { this._ligarOuNao(+b.dataset.mapa, b.checked); this._marcarPastas(); }; });
    const q = folha.querySelector('#cmu-terr'); if (q) q.ontoggle = () => { this._terrAberto = q.open; };
    folha.querySelectorAll('[data-tmapa]').forEach(b => { b.onchange = () => { const x = folha.querySelector('[data-mapa="' + b.dataset.tmapa + '"]'); x.checked = b.checked; x.onchange(); }; });
    folha.querySelectorAll('[data-cterr]').forEach(b => { b.onchange = () => this._doCadastro().find(c => c.chave === b.dataset.cterr).mudar(b.checked); });
    folha.querySelectorAll('[data-mpasta]').forEach(b => { b.onchange = () => this._ligarPasta(+b.dataset.mpasta, b.checked); });
    this._marcarPastas();
    folha.querySelectorAll('[data-ir]').forEach(b => { b.onclick = () => this.irAte(+b.dataset.ir); });
    folha.querySelectorAll('[data-exp]').forEach(b => { b.onclick = () => this.exportar(+b.dataset.exp); });
    folha.querySelectorAll('[data-prop]').forEach(b => { b.onclick = () => repinta(+b.dataset.prop, 'prop'); });
    folha.querySelectorAll('[data-estl]').forEach(b => { b.onclick = () => repinta(+b.dataset.estl, 'estl'); });
    if (L_ && L_.modo === 'estl' && this._dados(L_.id)) this._ligarEstilos(folha, this._dados(L_.id));
    folha.querySelectorAll('[data-exc]').forEach(b => { b.onclick = () => repinta(+b.dataset.exc, 'exc'); });
    folha.querySelectorAll('[data-cancela]').forEach(b => { b.onclick = () => repinta(null, null); });
    // pastas: o modo de apresentação, as ações de cada pasta e a pasta de cada camada
    const acao = (modo, id, tipo) => { this._pacao = modo ? { modo, id, tipo } : null; this._pintar(); };
    folha.querySelectorAll('input[name=cmu-modo]').forEach(b => { b.onchange = () => this._mudarModo(b.value); });
    [['#cmu-pasta-nova', 'vetorial'], ['#cmub-pasta-nova', 'base']].forEach(x => { const b = folha.querySelector(x[0]); if (b) b.onclick = () => acao('nova', null, x[1]); });
    [['pnova', 'nova'], ['pren', 'ren'], ['pmov', 'mov'], ['pexc', 'exc'], ['cpasta', 'cam'], ['cbase', 'base']].forEach(x => folha.querySelectorAll('[data-' + x[0] + ']').forEach(b => { b.onclick = () => acao(x[1], +b.dataset[x[0]], b.closest('#cmu-tab-base') ? 'base' : 'vetorial'); }));
    folha.querySelectorAll('[data-pcancela]').forEach(b => { b.onclick = () => acao(null); });
    folha.querySelectorAll('[data-abre]').forEach(b => { b.onclick = () => { this._fechadas[b.dataset.abre] = !this._fechadas[b.dataset.abre]; this._pintar(); }; });
    const pok = folha.querySelector('#cmupa-ok'); if (pok) pok.onclick = () => this._pastaOk();
    const g = folha.querySelector('#cmup-gravar'); if (g) g.onclick = () => this.gravarPropriedades(L_.id);
    const est = folha.querySelector('#cmup-estado');
    if (est) {
      // o que o estado escolhido quer dizer; no publicado, o aviso de que os atributos da camada ficam abertos a todos
      const diz = () => { folha.querySelector('#cmup-quem').textContent = 'Quem vê a camada neste estado: ' + this.QUEM_VE[est.value] + '.' +
        (est.value === 'publicado' ? ' Todos os atributos das feições ficam abertos: confira se a camada não traz dado pessoal.' : ''); };
      est.onchange = diz; diz();
    }
    const x = folha.querySelector('#cmux-excluir'); if (x) x.onclick = () => this.excluir(L_.id);
    if (!grava) return;
    const arq = folha.querySelector('#cmuf-arq'), nome = folha.querySelector('#cmuf-nome');
    arq.onchange = () => { if (arq.files[0] && !nome.value.trim()) nome.value = arq.files[0].name.replace(/\.(geojson|json|zip)$/i, '').replace(/[_]+/g, ' ').slice(0, 120); };
    const terr = folha.querySelector('#cmuf-terr');
    // o nome acompanha o tipo escolhido, enquanto a pessoa não escreve outro
    if (terr) terr.onchange = () => { const v = nome.value.trim(); if (!v || cfg.territoriais.some(t => t.nome === v)) nome.value = (cfg.territoriais.find(t => t.chave === terr.value) || { nome: '' }).nome; };
    folha.querySelectorAll('[data-timp]').forEach(b => { b.onclick = () => { terr.value = b.dataset.timp; terr.onchange(); folha.querySelector('#cmu-form').scrollIntoView({ block: 'center' }); arq.focus(); }; });
    folha.querySelector('#cmuf-enviar').onclick = () => this.importar();
  },
};

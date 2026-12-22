/* SGA — consulta e relatório de lotes do cadastro
 *
 *   • lotes no entorno (buffer) de um ponto do mapa, do lote da ficha aberta ou do desenho selecionado;
 *   • filtros por quadra, logradouro, inscrição e faixa de área, sozinhos ou junto com o entorno;
 *   • resultado destacado no mapa e em tabela, com exportação em XLSX, CSV, XML e PDF (pela impressão).
 *
 * As medidas (área, perímetro, distância) vêm do servidor, calculadas no plano UTM (SIRGAS 2000).
 * Usa o login, o endereço da API e os estilos do CadastroMapa.
 */
const ConsultaCadastro = {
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
    p.innerHTML = '<button class="cdt-x" title="Fechar">×</button><h4>Consulta e relatório de lotes</h4>' +
      '<div class="cdt-caixa">' +
        '<label>Onde procurar <select id="cq-onde" style="background:#fff;color:#222;border:1px solid #bbb;border-radius:3px;padding:3px 5px;font-size:12px">' +
          '<option value="municipio">Em todo o município (use os filtros)</option>' +
          '<option value="ponto">No entorno de um ponto do mapa</option>' +
          '<option value="lote">No entorno do lote da ficha aberta</option>' +
          '<option value="desenho">No entorno do desenho selecionado</option></select></label>' +
        '<div id="cq-ent" style="display:none">' +
          '<label>Raio do entorno (m) <input id="cq-raio" type="number" min="0" max="5000" step="1" value="50"></label>' +
          '<button class="cdt-b" id="cq-marcar" style="display:none;margin-top:5px">📍 Marcar o ponto no mapa</button>' +
          '<div class="cdt-nota" id="cq-alvo"></div></div>' +
      '</div>' +
      '<div class="cdt-caixa">' +
        '<label>Quadra <input id="cq-quadra" type="text" maxlength="80" placeholder="ex.: 223"></label>' +
        '<label>Logradouro (lotes a até 25 m do eixo) <input id="cq-rua" type="text" maxlength="120" placeholder="ex.: Rua Vêneto"></label>' +
        '<label>Inscrição começa com <input id="cq-insc" type="text" maxlength="40" inputmode="numeric"></label>' +
        '<label>Área do lote (m²) <span style="display:flex;gap:6px;align-items:center"><input id="cq-amin" type="text" inputmode="decimal" placeholder="mínima" style="width:90px"> a ' +
          '<input id="cq-amax" type="text" inputmode="decimal" placeholder="máxima" style="width:90px"></span></label>' +
      '</div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="cq-ok">Consultar</button><button class="cdt-b" id="cq-limpar">Limpar</button></div>' +
      '<div id="cq-msg" class="cdt-nota"></div>';
    p.querySelector('.cdt-x').onclick = () => p.remove();
    const onde = p.querySelector('#cq-onde');
    onde.onchange = () => this._ondeMudou();
    p.querySelector('#cq-marcar').onclick = () => this._marcar();
    p.querySelector('#cq-ok').onclick = () => this.consultar();
    p.querySelector('#cq-limpar').onclick = () => this.limpar();
    p.querySelectorAll('input').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') this.consultar(); }; });
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    if (this._res) this._resumo();
  },

  _ondeMudou() {
    const v = document.getElementById('cq-onde').value, ent = document.getElementById('cq-ent'), alvo = document.getElementById('cq-alvo');
    ent.style.display = v === 'municipio' ? 'none' : '';
    document.getElementById('cq-marcar').style.display = v === 'ponto' ? '' : 'none';
    const C = this._C();
    alvo.textContent = v === 'ponto' ? (this._ponto ? 'Ponto marcado: ' + this._ponto.lat.toFixed(6) + ', ' + this._ponto.lng.toFixed(6) : 'Nenhum ponto marcado ainda.')
      : v === 'lote' ? (C._ficha ? 'Lote ' + (C._ficha.cod_lote || 'id ' + C._ficha.id) + ' (raio 0 = só os que encostam nele).' : 'Abra a ficha de um lote (clique nele no mapa).')
      : v === 'desenho' ? (this._desenho() ? 'Desenho selecionado (raio 0 = só os lotes que ele toca).' : 'Selecione uma feição em “Editar / desenhar”.') : '';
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
      const raio = Number(String(v('cq-raio')).replace(',', '.'));
      if (!Number.isFinite(raio) || raio < 0 || raio > 5000) throw new Error('Informe o raio do entorno, de 0 a 5.000 m.');
      let g = null, nome = '';
      if (onde === 'ponto') { if (!this._ponto) throw new Error('Marque o ponto no mapa antes de consultar.'); if (!(raio > 0)) throw new Error('Para um ponto, o raio precisa ser maior que zero.');
        g = { type: 'Point', coordinates: [this._ponto.lng, this._ponto.lat] }; nome = 'do ponto ' + this._ponto.lat.toFixed(6) + ', ' + this._ponto.lng.toFixed(6); }
      if (onde === 'lote') { if (!C._ficha || !C._ficha.geometria) throw new Error('Abra a ficha de um lote antes de consultar.'); g = C._ficha.geometria; nome = 'do lote ' + (C._ficha.cod_lote || 'id ' + C._ficha.id); }
      if (onde === 'desenho') { g = this._desenho(); if (!g) throw new Error('Selecione uma feição do desenho antes de consultar.');
        if (g.type !== 'Polygon' && g.type !== 'MultiPolygon' && !(raio > 0)) throw new Error('Para ponto ou linha, o raio precisa ser maior que zero.'); nome = 'do desenho selecionado'; }
      corpo.entorno = { geometry: g, raio }; this._alvoGeo = g;
      txt.push((raio > 0 ? 'a até ' + C.num(raio, 0) + ' m ' : 'encostando no contorno ') + nome);
    } else this._alvoGeo = null;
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
      const r = await C._enviar('POST', '/consulta/lotes', q.corpo);
      this._res = Object.assign(r, { criterios: q.criterios, em: new Date(), raio: q.corpo.entorno ? q.corpo.entorno.raio : null });
      this._desenhar(); this._resumo();
      if (window.Auth && Auth.registrar) Auth.registrar('consulta', 'cadastro: ' + q.criterios.slice(0, 160));
    } catch (e) { msg.textContent = e.message; msg.style.color = '#b23b00'; }
    finally { bt.disabled = false; }
  },

  _desenhar() {
    const m = this._map(), r = this._res, C = this._C();
    if (this._cam) m.removeLayer(this._cam);
    const g = L.featureGroup();
    L.geoJSON({ type: 'FeatureCollection', features: r.itens.map(i => ({ type: 'Feature', properties: { id: i.id }, geometry: i.geometria })) },
      { style: this.ESTILO, onEachFeature: (f, l) => l.on('click', e => { L.DomEvent.stopPropagation(e); C.abrirLote(f.properties.id); }) }).addTo(g);
    if (this._alvoGeo) {
      if (this._alvoGeo.type === 'Point' && r.raio > 0) L.circle([this._alvoGeo.coordinates[1], this._alvoGeo.coordinates[0]], { radius: r.raio, color: '#b23b00', weight: 2, dashArray: '6 5', fill: false, interactive: false }).addTo(g);
      else L.geoJSON(this._alvoGeo, { style: { color: '#b23b00', weight: 2.5, dashArray: '6 5', fill: false }, interactive: false, pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 5, color: '#b23b00' }) }).addTo(g);
    }
    this._cam = g.addTo(m);
    if (r.itens.length) { try { m.fitBounds(g.getBounds().pad(0.15), { maxZoom: 19 }); } catch (e) {} }
  },

  _resumo() {
    const r = this._res, C = this._C(), msg = document.getElementById('cq-msg'); if (!msg || !r) return;
    msg.style.color = '';
    msg.innerHTML = '<b>' + C.num(r.total, 0) + (r.total === 1 ? ' lote' : ' lotes') + '</b> · área somada ' + C.num(r.area_total_m2, 2) + ' m²' +
      (r.truncado ? '<br><span style="color:#b23b00">Há mais lotes do que o limite de ' + C.num(r.limite, 0) + ': restrinja a consulta para ver todos.</span>' : '') +
      (r.total ? '<div class="cdt-acoes" style="margin-top:6px"><button class="cdt-b cdt-pri" id="cq-tab">Ver tabela e exportar</button>' +
        '<button class="cdt-b" id="cq-rec" hidden title="Cria um plano de trabalho de recadastramento com estes lotes (administrador)">🧭 Plano de recadastramento</button>' +
        '<button class="cdt-b" id="cq-cib" hidden title="Confere estes lotes pelas regras do Sinter, gera o arquivo ou envia as unidades e grava o CIB devolvido (administrador)">🏛 SINTER / CIB</button></div>' : '');
    const b = msg.querySelector('#cq-tab'); if (b) b.onclick = () => this.tabela();
    const rb = msg.querySelector('#cq-rec');      // F142: o administrador cria o plano de trabalho com os lotes da consulta
    if (rb && window.Recadastramento) { C._admin().then(a => { rb.hidden = !a; }); rb.onclick = () => Recadastramento.abrir({ novo: r.itens.map(i => i.id) }); }
    const cb = msg.querySelector('#cq-cib');      // F140: o administrador confere e envia ao Sinter os lotes da consulta
    if (cb && window.SinterCib) { C._admin().then(a => { cb.hidden = !a; }); cb.onclick = () => SinterCib.abrirJanela({ ids: r.itens.map(i => i.id) }); }
  },

  limpar() {
    const m = this._map();
    if (this._cam) { m.removeLayer(this._cam); this._cam = null; }
    if (this._marca) { m.removeLayer(this._marca); this._marca = null; }
    this._res = null; this._ponto = null; this._alvoGeo = null;
    const p = document.getElementById('cq-painel');
    if (p) { p.querySelectorAll('input[type=text]').forEach(i => { i.value = ''; }); document.getElementById('cq-msg').textContent = ''; this._ondeMudou(); }
  },

  /* ── tabela e exportação ───────────────────────────────────────────────── */
  _colunas() {
    const C = this._C(), ent = this._res.raio != null;
    const cols = [
      { k: 'quadra', t: 'Quadra' }, { k: 'cod_lote', t: 'Lote' }, { k: 'inscricao', t: 'Inscrição imobiliária' },
      { k: 'area_m2', t: 'Área (m²)', n: 2 }, { k: 'perimetro_m', t: 'Perímetro (m)', n: 2 }];
    if (ent) cols.push({ k: 'distancia_m', t: 'Distância (m)', n: 2 });
    cols.push({ k: 'lat', t: 'Latitude', n: 7 }, { k: 'lon', t: 'Longitude', n: 7 }, { k: 'id', t: 'Id' });
    return cols;
  },
  _cabecalho() {
    const r = this._res, mun = (window.SGA && SGA.config && (SGA.config.nome || SGA.config.municipio)) || ('município ' + this._C()._ibge);
    return { titulo: 'Relação de lotes do cadastro — ' + mun, criterios: r.criterios,
             rodape: C_num(r.total, 0) + (r.total === 1 ? ' lote' : ' lotes') + ' · área somada ' + C_num(r.area_total_m2, 2) + ' m² · medidas no plano UTM, SIRGAS 2000, fuso ' + r.src.fuso +
                     ' (EPSG:' + r.src.epsg + ') · gerado em ' + r.em.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) +
                     (r.truncado ? ' · resultado limitado a ' + C_num(r.limite, 0) + ' lotes' : '') };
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
    d.querySelectorAll('tbody tr').forEach(tr => { tr.onclick = () => { d.remove(); C.abrirLote(+tr.dataset.id); const i = this._res.itens.find(x => x.id === +tr.dataset.id); if (i) this._map().setView([i.lat, i.lon], Math.max(this._map().getZoom(), 18)); }; });
  },
  _baixar(blob, ext) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'lotes_consulta_' + this._res.em.toISOString().slice(0, 16).replace(/[-:T]/g, '') + ext;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },
  async exportar(f) {
    const r = this._res, C = this._C(), cols = this._colunas(), cab = this._cabecalho();
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'consulta de lotes em ' + f.toUpperCase() + ' (' + r.total + ')');
    if (f === 'csv') {
      const cel = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const linhas = [cols.map(c => cel(c.t)).join(';')].concat(r.itens.map(i => cols.map(c => (i[c.k] == null ? '' : c.n != null ? Number(i[c.k]).toFixed(c.n).replace('.', ',') : cel(i[c.k]))).join(';')));
      return this._baixar(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }), '.csv');
    }
    if (f === 'xml') {
      const X = s => String(s == null ? '' : s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<consulta_lotes municipio_ibge="' + X(C._ibge) + '" gerado_em="' + r.em.toISOString() + '" total="' + r.total + '" area_total_m2="' + r.area_total_m2.toFixed(2) +
        '" datum="SIRGAS 2000" epsg_medidas="' + r.src.epsg + '">\n  <criterios>' + X(r.criterios) + '</criterios>\n' +
        r.itens.map(i => '  <lote id="' + i.id + '">' + cols.filter(c => c.k !== 'id').map(c => '<' + c.k + '>' + (i[c.k] == null ? '' : c.n != null ? Number(i[c.k]).toFixed(c.n) : X(i[c.k])) + '</' + c.k + '>').join('') + '</lote>').join('\n') +
        '\n</consulta_lotes>\n';
      return this._baixar(new Blob([xml], { type: 'application/xml;charset=utf-8' }), '.xml');
    }
    if (f === 'xlsx') {
      await window.CamadasMapa._script('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'XLSX');
      const aoa = [[cab.titulo], [cab.criterios], [], cols.map(c => c.t)].concat(r.itens.map(i => cols.map(c => (i[c.k] == null ? '' : c.n != null ? Number(Number(i[c.k]).toFixed(c.n)) : i[c.k])))).concat([[], [cab.rodape]]);
      const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new();
      ws['!cols'] = cols.map(c => ({ wch: Math.max(12, c.t.length + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, 'Lotes');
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

/**
 * SGA — Planta de Valores, etapa 4: aba "Avaliação" (public/src/services/pgvAvaliacao.js)
 *
 * • Avaliação de um imóvel (o avaliando): escolhido por clique no mapa; tipo, área (do lote, editável) e características
 *   (os campos da tipologia do tipo e outras livres), que servem de lote paradigma na homogeneização.
 * • Perímetro de interesse: um raio em volta do imóvel ou um polígono desenhado no próprio mapa; entram as amostras de dentro.
 * • Estatística das amostras homogeneizadas: média, desvio padrão, coeficiente de variação, mínimo, máximo e os limites
 *   inferior e superior pelo critério que o técnico escolhe (média ± k desvios padrão, ou média ± k%); gráfico da
 *   distribuição com a média e os limites; gráfico dos valores observados × homogeneizados com a linha de tendência.
 * • Espúrias (fora dos limites) apontadas; descartar ou restaurar refaz o cálculo na hora; pendências de cada amostra.
 * • Avaliações gravadas (só o administrador grava), cada gravação como uma versão nova; as anteriores ficam guardadas.
 * Nenhum critério de norma técnica é embutido. Usa os auxiliares de window.PgvCadastro. Servidor: server/routes/pgvAvaliacao.js.
 */
window.PgvAvaliacao = {
  _st: null,
  P() { return window.PgvCadastro; },
  E(x) { return this.P().esc(x); },
  n(v, c) { return this.P()._n(v, c); },
  msg(t, e) { this.P()._msg(t, e); },
  req(m, c, b) { return this.P()._req(m, c, b); },
  _adm() { return !!(this.P()._s && this.P()._s.adm); },

  async aba() {
    const st = this._st || (this._st = { atual: null, res: null }), el = document.getElementById('pgv-corpo'), E = x => this.E(x), adm = this._adm();
    el.innerHTML = '<div class="pgv-caixa"><div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-avnova">＋ Nova avaliação (clique no imóvel)</button>' +
      '<span class="cdt-cinza">' + (adm ? 'Calcule à vontade; ao gravar, cada gravação vira uma versão nova.' : 'Qualquer usuário calcula; só o administrador grava.') + '</span></div><div id="pgv-avlista"><div class="cdt-nota">Carregando…</div></div></div>' +
      '<div id="pgv-avf"></div><div id="pgv-avr"></div>';
    el.querySelector('#pgv-avnova').onclick = () => this.P()._clique('Clique no imóvel que será avaliado.', ll => this.nova(ll));
    await this._lista();
    if (st.atual) { this._form(); if (st.res) this._mostrar(st.res); }
  },
  async _lista() {
    const el = document.getElementById('pgv-avlista'), E = x => this.E(x); if (!el) return;
    let r; try { r = await this.req('GET', '/avaliacoes'); }
    catch (e) { el.innerHTML = '<div class="cdt-aviso">' + (e.status === 503 ? 'A avaliação de imóveis ainda não foi habilitada neste ambiente.' : E(e.message)) + '</div>'; return; }
    this._itens = r.itens;
    el.innerHTML = r.itens.length ? '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-av"><thead><tr><th>Nº</th><th>Título</th><th>Lote</th><th>Tipo</th><th>Área (m²)</th><th>R$/m²</th><th>Valor (R$)</th><th>Pendências</th><th>Versão</th><th>Gravada em</th><th></th></tr></thead><tbody>' +
      r.itens.map(x => '<tr data-id="' + x.id + '"><td class="n">' + x.id + '</td><td>' + E(x.titulo) + '</td><td>' + E(x.cod_lote || '—') + '</td><td>' + E(x.tipo || '') + '</td><td class="n">' + this.n(x.area_m2) + '</td><td class="n">' + this.n(x.valor_unitario) +
        '</td><td class="n">' + this.n(x.valor_total) + '</td><td class="n">' + (x.pendencias || 0) + '</td><td class="n">' + x.versao + '</td><td>' + new Date(x.atualizado_em).toLocaleString('pt-BR') + ' · ' + E(x.atualizado_por_email || '') +
        '</td><td style="white-space:nowrap"><button class="cdt-b" data-avab="' + x.id + '">Abrir</button>' + (this._adm() ? ' <button class="cdt-b" data-avex="' + x.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>'
      : '<div class="cdt-nota">Nenhuma avaliação gravada.</div>';
    el.querySelectorAll('[data-avab]').forEach(b => { b.onclick = () => this.abrir(+b.dataset.avab); });
    el.querySelectorAll('[data-avex]').forEach(b => { b.onclick = () => this._excluir(+b.dataset.avex); });
  },

  /* ── avaliação em edição ─────────────────────────────────────────────── */
  /** nova avaliação no ponto clicado: busca o lote (e a área) pela consulta do imóvel */
  async nova(ll) {
    let o = null; try { o = await this.req('GET', '/observatorio?lon=' + ll.lng + '&lat=' + ll.lat + '&raio=10'); } catch (_) {}
    const l = o && o.lote;
    this._st = { atual: { id: null, versao: null, titulo: l ? 'Avaliação do lote ' + (l.cod_lote || l.id) : 'Avaliação', ponto: { lon: ll.lng, lat: ll.lat }, lote: l || null,
      avaliando: { tipo: 'lote', area_m2: l ? l.area_m2 : '', caracteristicas: {} }, perimetro: { tipo: 'raio', raio_m: 500 }, poligono: null,
      filtros: { situacoes: ['validada'], tipo: 'lote', de: '', ate: '' }, hom: '', paradigma_avaliando: true, limite: { criterio: 'desvios', k: 2 }, descartar: [], observacao: '' }, res: null };
    if (this.P()._s.aba !== 'avaliacao') await this.P()._aba('avaliacao'); else { this._form(); document.getElementById('pgv-avr').innerHTML = ''; }
  },
  async abrir(id) {
    let a; try { a = await this.req('GET', '/avaliacao/' + id); } catch (e) { return this.msg(e.message, true); }
    const d = a.dados || {}, pol = d.perimetro && d.perimetro.tipo === 'poligono' ? d.perimetro.coordenadas : null, f = d.filtros || {};
    this._st = { atual: { id: a.id, versao: a.versao, versoes: a.versoes, titulo: a.titulo, ponto: a.ponto, lote: a.resultado && a.resultado.lote, avaliando: d.avaliando || { tipo: '', area_m2: '', caracteristicas: {} },
      perimetro: d.perimetro && d.perimetro.tipo === 'raio' ? d.perimetro : { tipo: 'poligono' }, poligono: pol, filtros: { situacoes: f.situacoes || ['validada'], tipo: (f.tipos || [])[0] || f.tipo || '', de: f.de || '', ate: f.ate || '' },
      hom: !d.homogeneizacao ? '' : d.homogeneizacao.por_tipo ? '_tipo' : String(d.homogeneizacao.id || ''), paradigma_avaliando: d.paradigma_avaliando !== false, limite: d.limite || { criterio: 'desvios', k: 2 },
      descartar: d.descartar || [], observacao: d.observacao || '' }, res: null };
    this._form(); await this.calcular();
    this.msg('Avaliação nº ' + a.id + ' (versão ' + a.versao + ') aberta e recalculada com as amostras de hoje.');
  },
  _form() {
    const st = this._st, a = st.atual, el = document.getElementById('pgv-avf'), E = x => this.E(x), P = this.P(), adm = this._adm(); if (!el || !a) return;
    const homs = P._s.homs || [], hsel = a.hom;
    el.innerHTML = '<div class="pgv-caixa" id="pgv-avform"><b>' + (a.id ? 'Avaliação nº ' + a.id + ' · versão ' + a.versao : 'Nova avaliação') + '</b>' +
      '<div class="pgv-lin"><label>Título <input type="text" id="pgv-avtit" maxlength="120" style="width:280px" value="' + E(a.titulo) + '"></label>' +
      '<span>Imóvel: ' + (a.lote ? 'lote ' + E(a.lote.cod_lote || a.lote.id) + ' · inscrição ' + E(a.lote.inscricao || '—') + ' · ' + this.n(a.lote.area_m2) + ' m²' : '<span class="cdt-cinza">sem lote do cadastro no ponto</span>') +
      ' <span class="cdt-cinza">(' + Number(a.ponto.lat).toFixed(6) + ', ' + Number(a.ponto.lon).toFixed(6) + ')</span></span><button class="cdt-b" id="pgv-avtroca">Trocar o imóvel</button></div>' +
      '<div class="pgv-lin"><b style="font-size:12.5px">Imóvel avaliado</b><label>Tipo <input type="text" id="pgv-avtipo" list="pgv-tipos" style="width:130px" value="' + E(a.avaliando.tipo) + '"></label>' + P._listaTipos() +
      '<label>Área (m²) <input type="text" id="pgv-avarea" style="width:90px" value="' + E(a.avaliando.area_m2 === '' || a.avaliando.area_m2 == null ? '' : P._dec(Number(a.avaliando.area_m2))) + '"></label></div>' +
      '<div id="pgv-avtc"></div><div><span class="cdt-cinza">Outras características do imóvel avaliado (usadas como lote paradigma):</span><div id="pgv-avcar"></div><button class="cdt-b" id="pgv-avmais">＋ característica</button></div>' +
      '<div class="pgv-lin"><b style="font-size:12.5px">Perímetro de interesse</b><label><input type="radio" name="pgv-avper" value="raio"' + (a.perimetro.tipo === 'raio' ? ' checked' : '') + '> raio de <input type="text" id="pgv-avraio" style="width:60px" value="' + E(a.perimetro.raio_m || 500) + '"> m em volta do imóvel</label>' +
      '<label><input type="radio" name="pgv-avper" value="poligono"' + (a.perimetro.tipo === 'poligono' ? ' checked' : '') + '> polígono desenhado</label><button class="cdt-b" id="pgv-avdes">✏ Desenhar no mapa</button><span id="pgv-avpol" class="cdt-cinza">' + (a.poligono ? (a.poligono.length - 1) + ' vértices' : 'nenhum polígono') + '</span></div>' +
      '<div class="pgv-lin"><b style="font-size:12.5px">Amostras no cálculo</b>' + Object.keys(P.SIT).map(k => '<label><input type="checkbox" data-avsit="' + k + '"' + (a.filtros.situacoes.includes(k) ? ' checked' : '') + '> ' + P.SIT[k][0].toLowerCase() + 's</label>').join('') +
      '<label>tipo <input type="text" id="pgv-avftipo" list="pgv-tipos" style="width:110px" placeholder="todos" value="' + E(a.filtros.tipo || '') + '"></label><label>de <input type="date" id="pgv-avde" value="' + E(a.filtros.de || '') + '"></label><label>até <input type="date" id="pgv-avate" value="' + E(a.filtros.ate || '') + '"></label></div>' +
      '<div class="pgv-lin"><b style="font-size:12.5px">Homogeneização</b><select id="pgv-avhom"><option value="">sem homogeneização (R$/m² das amostras)</option><option value="_tipo"' + (hsel === '_tipo' ? ' selected' : '') + '>por tipo de imóvel (a fórmula de cada tipo)</option>' +
      homs.map(h => '<option value="' + h.id + '"' + (hsel === String(h.id) ? ' selected' : '') + '>' + E(h.nome) + '</option>').join('') + '</select>' +
      '<label><input type="checkbox" id="pgv-avpar"' + (a.paradigma_avaliando ? ' checked' : '') + '> o imóvel avaliado é o lote paradigma</label></div>' +
      '<div class="pgv-lin"><b style="font-size:12.5px">Limites admissíveis</b><select id="pgv-avcrit"><option value="desvios"' + (a.limite.criterio === 'desvios' ? ' selected' : '') + '>média ± k desvios padrão</option><option value="percentual"' + (a.limite.criterio === 'percentual' ? ' selected' : '') + '>média ± k%</option></select>' +
      '<label>k = <input type="text" id="pgv-avk" style="width:60px" value="' + E(String(a.limite.k).replace('.', ',')) + '"></label><span class="cdt-cinza">o critério e o k são de quem avalia</span></div>' +
      '<div class="pgv-lin"><label>Observação <input type="text" id="pgv-avobs" maxlength="1000" style="width:420px" value="' + E(a.observacao || '') + '"></label></div>' +
      '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-avcalc">Calcular</button>' + (adm ? '<button class="cdt-b" id="pgv-avgrava">' + (a.id ? 'Gravar nova versão' : 'Gravar avaliação') + '</button>' : '') +
      '<button class="cdt-b" id="pgv-avfecha">Fechar</button></div>' +
      (a.versoes && a.versoes.length ? '<div><b style="font-size:12.5px">Versões gravadas</b><table class="pgv-t" id="pgv-tab-avv"><thead><tr><th>Versão</th><th>R$/m²</th><th>Valor (R$)</th><th>Gravada em</th><th>Por</th><th></th></tr></thead><tbody>' +
        a.versoes.map(v => '<tr data-v="' + v.versao + '"><td class="n">' + v.versao + '</td><td class="n">' + this.n(v.valor_unitario) + '</td><td class="n">' + this.n(v.valor_total) + '</td><td>' + new Date(v.criado_em).toLocaleString('pt-BR') + '</td><td>' + E(v.criado_por_email || '') +
          '</td><td><button class="cdt-b" data-avver="' + v.versao + '">Ver como ficou</button></td></tr>').join('') + '</tbody></table><div id="pgv-avversao"></div></div>' : '') + '</div>';
    // características: os campos da tipologia do tipo e as livres
    const car = a.avaliando.caracteristicas || {}, tc = () => {
      const t = P._tipologia(el.querySelector('#pgv-avtipo').value), box = el.querySelector('#pgv-avtc'), vals = {};
      Object.keys(car).forEach(k => { vals[P._nome(k)] = car[k]; }); el.querySelectorAll('[data-avc]').forEach(i => { vals[P._nome(i.dataset.avc)] = i.value; });
      box.innerHTML = !t || !t.campos.length ? '' : '<div class="pgv-lin"><span class="cdt-cinza">Campos da tipologia “' + E(t.nome) + '” (* obrigatório):</span>' + t.campos.map(c => {
        const v = vals[P._nome(c.nome)] == null ? '' : String(vals[P._nome(c.nome)]);
        return '<label>' + E(c.nome) + (c.obrigatorio ? ' *' : '') + ' ' + (c.tipo === 'lista' ? '<select data-avc="' + E(c.nome) + '"><option value=""></option>' + c.opcoes.map(o => '<option' + (P._nome(o) === P._nome(v) ? ' selected' : '') + '>' + E(o) + '</option>').join('') + '</select>'
          : '<input type="text" data-avc="' + E(c.nome) + '" style="width:' + (c.tipo === 'numero' ? 70 : 130) + 'px" value="' + E(v) + '">') + '</label>';
      }).join('') + '</div>';
    };
    const tip0 = P._tipologia(a.avaliando.tipo), naTip = k => !!tip0 && tip0.campos.some(c => P._nome(c.nome) === P._nome(k));
    const linha = (k = '', v = '') => '<div class="pgv-lin" data-avl><input type="text" placeholder="característica" style="width:150px" value="' + E(k) + '"><input type="text" placeholder="valor" style="width:150px" value="' + E(v) + '"></div>';
    el.querySelector('#pgv-avcar').innerHTML = Object.keys(car).filter(k => !naTip(k)).map(k => linha(k, car[k])).concat([linha()]).join('');
    tc(); el.querySelector('#pgv-avtipo').addEventListener('input', tc);
    el.querySelector('#pgv-avmais').onclick = () => { const d = document.createElement('div'); d.innerHTML = linha(); el.querySelector('#pgv-avcar').appendChild(d.firstChild); };
    el.querySelector('#pgv-avtroca').onclick = () => P._clique('Clique no imóvel que será avaliado.', async ll => {
      this._ler(); let o = null; try { o = await this.req('GET', '/observatorio?lon=' + ll.lng + '&lat=' + ll.lat + '&raio=10'); } catch (_) {}
      a.ponto = { lon: ll.lng, lat: ll.lat }; a.lote = o && o.lote; if (a.lote) a.avaliando.area_m2 = a.lote.area_m2; this._form();
    });
    el.querySelector('#pgv-avdes').onclick = () => { this._ler(); this._desenhar(c => { a.poligono = c; a.perimetro = { tipo: 'poligono' }; this._form(); this.calcular(); }); };
    el.querySelector('#pgv-avcalc').onclick = () => this.calcular();
    if (el.querySelector('#pgv-avgrava')) el.querySelector('#pgv-avgrava').onclick = () => this.gravar();
    el.querySelector('#pgv-avfecha').onclick = () => { this._st = null; el.innerHTML = ''; document.getElementById('pgv-avr').innerHTML = ''; this._limparMapa(); };
    el.querySelectorAll('[data-avver]').forEach(b => { b.onclick = () => this._versao(+b.dataset.avver); });
    if (!P._s.homs) this.req('GET', '/homogeneizacoes').then(r => { P._s.homs = r.itens; if (this._st && this._st.atual === a) { this._ler(); this._form(); } }).catch(() => { P._s.homs = []; });
  },
  /** lê o formulário para o estado atual */
  _ler() {
    const a = this._st && this._st.atual, el = document.getElementById('pgv-avform'), q = id => el && el.querySelector('#' + id); if (!a || !el) return;
    a.titulo = q('pgv-avtit').value.trim(); a.avaliando.tipo = q('pgv-avtipo').value.trim(); a.avaliando.area_m2 = q('pgv-avarea').value.trim();
    const car = {};
    el.querySelectorAll('[data-avl]').forEach(r => { const i = r.querySelectorAll('input'); if (i[0].value.trim() && i[1].value.trim()) car[i[0].value.trim()] = i[1].value.trim(); });
    el.querySelectorAll('[data-avc]').forEach(i => { if (i.value.trim()) car[i.dataset.avc] = i.value.trim(); });
    a.avaliando.caracteristicas = car;
    const per = (el.querySelector('input[name=pgv-avper]:checked') || {}).value || 'raio';
    a.perimetro = per === 'raio' ? { tipo: 'raio', raio_m: q('pgv-avraio').value.trim() } : { tipo: 'poligono' };
    a.filtros = { situacoes: [...el.querySelectorAll('[data-avsit]')].filter(i => i.checked).map(i => i.dataset.avsit), tipo: q('pgv-avftipo').value.trim(), de: q('pgv-avde').value, ate: q('pgv-avate').value };
    a.hom = q('pgv-avhom').value; a.paradigma_avaliando = q('pgv-avpar').checked; a.limite = { criterio: q('pgv-avcrit').value, k: q('pgv-avk').value.trim() }; a.observacao = q('pgv-avobs').value.trim();
  },
  _corpo() {
    const a = this._st.atual;
    return { titulo: a.titulo, ponto: a.ponto, avaliando: a.avaliando, observacao: a.observacao,
      perimetro: a.perimetro.tipo === 'raio' ? { tipo: 'raio', raio_m: a.perimetro.raio_m } : { tipo: 'poligono', coordenadas: a.poligono || [] },
      filtros: { situacoes: a.filtros.situacoes, tipos: a.filtros.tipo ? [a.filtros.tipo] : undefined, de: a.filtros.de || undefined, ate: a.filtros.ate || undefined },
      homogeneizacao: !a.hom ? undefined : a.hom === '_tipo' ? { por_tipo: true } : { id: +a.hom }, paradigma_avaliando: a.paradigma_avaliando, limite: a.limite, descartar: a.descartar };
  },
  async calcular() {
    const st = this._st; if (!st || !st.atual) return; this._ler();
    if (st.atual.perimetro.tipo === 'poligono' && !(st.atual.poligono && st.atual.poligono.length >= 4)) return this.msg('Desenhe o polígono do perímetro no mapa (botão “Desenhar no mapa”).', true);
    try { st.res = await this.req('POST', '/avaliar', this._corpo()); this.msg(''); this._mostrar(st.res); }
    catch (e) { this.msg(e.message, true); }
  },
  async gravar() {
    const st = this._st, a = st.atual; this._ler();
    if (a.perimetro.tipo === 'poligono' && !(a.poligono && a.poligono.length >= 4)) return this.msg('Desenhe o polígono do perímetro no mapa antes de gravar.', true);
    try {
      const r = a.id ? await this.req('PUT', '/avaliacao/' + a.id, this._corpo()) : await this.req('POST', '/avaliacoes', this._corpo());
      await this._lista(); const v = await this.req('GET', '/avaliacao/' + r.id);
      a.id = r.id; a.versao = r.versao; a.versoes = v.versoes; this._form(); if (st.res) this._mostrar(st.res);
      this.msg('Avaliação nº ' + r.id + ' gravada (versão ' + r.versao + '): R$ ' + this.n(r.valor_unitario) + '/m²' + (r.total_pendencias ? ' · ' + r.total_pendencias + ' pendência(s)' : '') + '.');
    } catch (e) { this.msg(e.message, true); }
  },
  _excluir(id) {
    const el = document.getElementById('pgv-avf'), E = x => this.E(x);
    el.innerHTML = '<div class="pgv-caixa"><b>Excluir a avaliação nº ' + id + '</b><div class="cdt-nota">Sai da lista, mas fica guardada (com as versões) com quem excluiu e o motivo.</div>' +
      '<div class="pgv-lin"><label>Motivo <input type="text" id="pgv-avxmot" maxlength="300" style="width:300px"></label><button class="cdt-b cdt-pri" id="pgv-avxok">Excluir</button><button class="cdt-b" id="pgv-avxno">Cancelar</button></div></div>';
    el.querySelector('#pgv-avxno').onclick = () => { el.innerHTML = ''; if (this._st && this._st.atual) this._form(); };
    el.querySelector('#pgv-avxok').onclick = async () => {
      try { await this.req('DELETE', '/avaliacao/' + id, { motivo: el.querySelector('#pgv-avxmot').value.trim() }); if (this._st && this._st.atual && this._st.atual.id === id) { this._st = null; document.getElementById('pgv-avr').innerHTML = ''; this._limparMapa(); }
            el.innerHTML = ''; await this._lista(); this.msg('Avaliação nº ' + id + ' excluída.'); }
      catch (e) { this.msg(e.message, true); }
    };
  },
  async _versao(v) {
    const a = this._st.atual, el = document.getElementById('pgv-avversao'), E = x => this.E(x); if (!el) return;
    let x; try { x = await this.req('GET', '/avaliacao/' + a.id + '/versao/' + v); } catch (e) { return this.msg(e.message, true); }
    const r = x.resultado || {}, e = r.estatistica, d = x.dados || {};
    el.innerHTML = '<div class="pgv-caixa" id="pgv-avvcx"><b>Versão ' + x.versao + ' — como foi gravada em ' + new Date(x.criado_em).toLocaleString('pt-BR') + ' por ' + E(x.criado_por_email || '') + '</b>' +
      '<div>Imóvel: ' + E(d.avaliando ? d.avaliando.tipo + ', ' + this.n(d.avaliando.area_m2) + ' m²' : '—') + ' · perímetro: ' + E(d.perimetro && d.perimetro.tipo === 'raio' ? 'raio de ' + this.n(d.perimetro.raio_m, 0) + ' m' : 'polígono') +
      ' · limites: ' + E(d.limite ? (d.limite.criterio === 'desvios' ? 'média ± ' + String(d.limite.k).replace('.', ',') + ' desvios padrão' : 'média ± ' + String(d.limite.k).replace('.', ',') + '%') : '—') + '</div>' +
      '<div>' + (e ? 'n = ' + e.n + ' · média R$ ' + this.n(e.media) + '/m² · desvio ' + this.n(e.desvio) + ' · limites R$ ' + this.n(e.li) + ' a R$ ' + this.n(e.ls) : 'sem amostras no cálculo') + ' · valor R$ ' + this.n(r.valor_total) + ' · ' + (r.total_pendencias || 0) + ' pendência(s)</div>' +
      '<div class="cdt-cinza" style="font-size:12px">Amostras usadas: ' + E((r.amostras || []).filter(s => s.usada).map(s => s.id).join(', ') || '—') + ' · descartadas: ' + E((r.amostras || []).filter(s => s.descartada).map(s => s.id).join(', ') || '—') + '</div>' +
      '<button class="cdt-b" id="pgv-avvx">Fechar a versão</button></div>';
    el.querySelector('#pgv-avvx').onclick = () => { el.innerHTML = ''; };
  },

  /* ── resultado ───────────────────────────────────────────────────────── */
  _mostrar(r) {
    const el = document.getElementById('pgv-avr'), E = x => this.E(x), P = this.P(); if (!el) return;
    const e = r.estatistica, h = r.homogeneizacao, lim = r.limite, limTxt = lim.criterio === 'desvios' ? 'média ± ' + String(lim.k).replace('.', ',') + ' desvio(s) padrão' : 'média ± ' + String(lim.k).replace('.', ',') + '%';
    const pend = r.avaliando_pendencias.map(t => '<li>Imóvel avaliado: ' + E(t) + '</li>').concat(r.pendencias.map(p => p.pendencias.map(x => '<li data-pend="' + p.id + '" data-ptipo="' + x.tipo + '">Amostra nº ' + p.id + ': ' + E(x.texto) + '</li>').join('')));
    el.innerHTML = (r.avisos.length ? '<div class="cdt-aviso" id="pgv-avavisos">' + r.avisos.map(E).join(' · ') + '</div>' : '') +
      '<div class="pgv-caixa" id="pgv-avres"><b>Resultado (cálculo; nada foi gravado)</b><table class="pgv-t"><tbody>' +
      '<tr><th>Perímetro</th><td>' + (r.perimetro.tipo === 'raio' ? 'raio de ' + this.n(r.perimetro.raio_m, 0) + ' m' : 'polígono de ' + (r.perimetro.coordenadas.length - 1) + ' vértices') + ' · ' + this.n(r.perimetro.area_m2 / 1e4, 2) + ' ha · ' + r.amostras.length + ' amostra(s) dentro</td></tr>' +
      '<tr><th>Homogeneização</th><td>' + (h ? E(h.nome) + (h.por_tipo ? '' : ': ' + E(h.formula)) + (r.paradigma_avaliando ? ' · o imóvel avaliado é o lote paradigma' : '') + ' · ' + h.homogeneizadas + ' homogeneizada(s)' + (h.com_erro ? ', <span class="pgv-esp">' + h.com_erro + ' sem homogeneização</span>' : '') : 'sem homogeneização: valor do m² das amostras') + '</td></tr>' +
      '<tr><th>Amostras no cálculo</th><td id="pgv-avn">' + r.usadas + ' (' + r.filtros.situacoes.map(s => P.SIT[s][0].toLowerCase() + 's').join(', ') + (r.descartadas.length ? '; ' + r.descartadas.length + ' descartada(s)' : '') + ')</td></tr>' +
      (e ? '<tr><th>Estatística</th><td id="pgv-avest">média R$ ' + this.n(e.media) + '/m² · desvio padrão ' + this.n(e.desvio) + ' · coef. de variação ' + this.n(e.cv * 100, 2) + '% · mínimo ' + this.n(e.minimo) + ' · máximo ' + this.n(e.maximo) + '</td></tr>' +
        '<tr><th>Limites admissíveis</th><td id="pgv-avlim">R$ ' + this.n(e.li) + ' a R$ ' + this.n(e.ls) + '/m² (' + E(limTxt) + ')' + (r.espurias.length ? ' · <span class="pgv-esp">' + r.espurias.length + ' amostra(s) fora: descarte ou mantenha</span>' : ' · nenhuma amostra fora') + '</td></tr>' +
        '<tr><th>Valor de referência</th><td id="pgv-avval"><b>R$ ' + this.n(r.valor_unitario) + '/m² × ' + this.n(r.avaliando.area_m2) + ' m² = R$ ' + this.n(r.valor_total) + '</b> <span class="cdt-cinza">(média das amostras no cálculo)</span></td></tr>' : '<tr><th>Estatística</th><td>sem amostras no cálculo</td></tr>') +
      '</tbody></table></div>' +
      '<div class="pgv-caixa" id="pgv-avpend"><b>Pendências (' + r.total_pendencias + ')</b>' + (pend.length ? '<ul style="margin:4px 0 0 18px;font-size:12.5px">' + pend.join('') + '</ul>' : '<div class="cdt-nota">Nenhuma pendência.</div>') + '</div>' +
      (e ? '<div class="pgv-caixa"><b>Distribuição das amostras' + (h ? ' homogeneizadas' : '') + '</b>' + this._distribuicao(r) + '</div>' : '') +
      (h && r.tendencia ? '<div class="pgv-caixa"><b>Valores observados × homogeneizados</b><div>linha de tendência: homogeneizado = ' + this.n(r.tendencia.a, 2) + (r.tendencia.b < 0 ? ' − ' : ' + ') + this.n(Math.abs(r.tendencia.b), 4) + ' × observado · R² = ' + this.n(r.tendencia.r2, 4) + '</div>' + this._observados(r) + '</div>' : '') +
      '<div class="pgv-caixa"><b>Amostras dentro do perímetro (' + r.amostras.length + ')</b> <span class="cdt-cinza">desmarque para descartar; o cálculo é refeito na hora</span> <button class="cdt-b" id="pgv-avcsv">⬇ CSV</button><div class="pgv-rol"><table class="pgv-t" id="pgv-tab-ava"><thead><tr><th>Usar</th><th>Nº</th><th>Tipo</th><th>Situação</th><th>Distância (m)</th><th>R$/m²</th>' + (h ? '<th>R$/m² homog.</th>' : '') + '<th>No cálculo</th></tr></thead><tbody>' +
      r.amostras.map(a => '<tr data-id="' + a.id + '"><td><input type="checkbox" data-avu="' + a.id + '"' + (a.descartada ? '' : ' checked') + (a.no_calculo && a.valor_calculo != null ? '' : ' disabled') + '></td><td class="n">' + a.id + '</td><td>' + E(a.tipo) +
        '</td><td><span class="pgv-sit" style="background:' + P.SIT[a.situacao][1] + '">' + P.SIT[a.situacao][0] + '</span></td><td class="n">' + this.n(a.dist_m, 1) + '</td><td class="n">' + this.n(a.valor_unitario) + '</td>' + (h ? '<td class="n">' + this.n(a.vh) + '</td>' : '') +
        '<td>' + (a.espuria ? '<span class="pgv-esp">⚠ fora dos limites</span>' : a.usada ? 'usada' : a.descartada ? 'descartada' + (a.fora_dos_limites ? ' (fora dos limites)' : '') : '<span class="cdt-cinza">fora' + (!a.no_calculo ? ': situação' : a.erro_homogeneizacao ? ': sem homogeneização' : '') + '</span>') + '</td></tr>').join('') + '</tbody></table></div></div>';
    el.querySelectorAll('[data-avu]').forEach(c => { c.onchange = () => {
      const a = this._st.atual, id = +c.dataset.avu, s = new Set(a.descartar); c.checked ? s.delete(id) : s.add(id); a.descartar = [...s]; this.calcular();
    }; });
    el.querySelector('#pgv-avcsv').onclick = () => this._csv(r);
    this._noMapa(r);
  },
  /** gráfico da distribuição: cada amostra (em ordem de valor) com a média e os limites inferior e superior */
  _distribuicao(r, larg = 640, alt = 240) {
    const e = r.estatistica, as = r.amostras.filter(a => a.valor_calculo != null && (a.usada || a.descartada)).sort((a, b) => a.valor_calculo - b.valor_calculo); if (!as.length) return '';
    const ys = as.map(a => a.valor_calculo).concat([e.li, e.ls]), y0 = Math.min(0, Math.min(...ys)), y1 = Math.max(...ys) * 1.08 || 1;
    const pad = { e: 64, d: 16, t: 12, b: 30 }, W = larg - pad.e - pad.d, H = alt - pad.t - pad.b, X = i => pad.e + (as.length === 1 ? W / 2 : i / (as.length - 1) * W), Y = y => pad.t + H - (y - y0) / (y1 - y0) * H;
    let s = '<svg id="pgv-avgdist" viewBox="0 0 ' + larg + ' ' + alt + '" width="100%" style="max-width:' + larg + 'px;font:11px system-ui" role="img" aria-label="Gráfico: valor de cada amostra com a média e os limites admissíveis">';
    const tk = (a, b, n) => { const st = Math.pow(10, Math.floor(Math.log10((b - a) / n || 1))), k = [1, 2, 5, 10].find(f => (b - a) / (st * f) <= n) * st; const o = []; for (let v = Math.ceil(a / k) * k; v <= b; v += k) o.push(v); return o; };
    tk(y0, y1, 5).forEach(v => { s += '<line x1="' + pad.e + '" x2="' + (pad.e + W) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#e3e7e5"/><text x="' + (pad.e - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" fill="#555">' + this.n(v, 0) + '</text>'; });
    [['ls', e.ls, '5 4', 'limite superior'], ['md', e.media, '', 'média'], ['li', e.li, '5 4', 'limite inferior']].forEach(([k, v, d, t]) => {
      s += '<line data-linha="' + k + '" x1="' + pad.e + '" x2="' + (pad.e + W) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + (k === 'md' ? '#1d4f8f' : '#b23b00') + '" stroke-width="1.5"' + (d ? ' stroke-dasharray="' + d + '"' : '') + '/>' +
           '<text x="' + (pad.e + W - 4) + '" y="' + (Y(v) - 4) + '" text-anchor="end" fill="' + (k === 'md' ? '#1d4f8f' : '#b23b00') + '">' + t + ' ' + this.n(v, 0) + '</text>';
    });
    s += '<text transform="translate(12 ' + (pad.t + H / 2) + ') rotate(-90)" text-anchor="middle" fill="#333">' + (r.homogeneizacao ? 'R$/m² homogeneizado' : 'R$/m²') + '</text><text x="' + (pad.e + W / 2) + '" y="' + (alt - 6) + '" text-anchor="middle" fill="#333">amostras, em ordem de valor</text>';
    as.forEach((a, i) => {
      const t = '<title>Amostra nº ' + a.id + ' — R$ ' + this.n(a.valor_calculo) + '/m²' + (a.espuria ? ' (fora dos limites)' : a.descartada ? ' (descartada)' : '') + '</title>', x = X(i), y = Y(a.valor_calculo);
      s += a.descartada ? '<circle data-ponto="' + a.id + '" cx="' + x + '" cy="' + y + '" r="5" fill="#fff" stroke="#8a8f8d" stroke-width="1.5">' + t + '</circle>'
        : a.espuria ? '<path data-ponto="' + a.id + '" d="M' + x + ' ' + (y - 6) + 'l6 10h-12z" fill="#d63a3a" stroke="#fff" stroke-width="1">' + t + '</path>'
        : '<circle data-ponto="' + a.id + '" cx="' + x + '" cy="' + y + '" r="5" fill="#257de0" stroke="#fff" stroke-width="1.5">' + t + '</circle>';
    });
    return '<div class="pgv-leg"><span><i style="background:#257de0"></i>amostra usada</span><span><i style="background:#d63a3a;border-radius:0"></i>▲ fora dos limites</span><span><i style="background:#fff;border:1.5px solid #8a8f8d"></i>descartada</span><span style="color:#1d4f8f">━ média</span><span style="color:#b23b00">╌ limites</span></div>' + s + '</svg>';
  },
  /** gráfico dos valores observados (R$/m² da amostra) × homogeneizados, com a linha de tendência */
  _observados(r, larg = 640, alt = 260) {
    const t = r.tendencia, as = r.amostras.filter(a => a.usada); if (!as.length || !t) return '';
    const xs = as.map(a => a.valor_unitario), ys = as.map(a => a.valor_calculo), x0 = Math.min(0, ...xs), x1 = Math.max(...xs) * 1.08 || 1, y0 = Math.min(0, ...ys), y1 = Math.max(...ys) * 1.08 || 1;
    const pad = { e: 64, d: 16, t: 12, b: 36 }, W = larg - pad.e - pad.d, H = alt - pad.t - pad.b, X = x => pad.e + (x - x0) / (x1 - x0) * W, Y = y => pad.t + H - (y - y0) / (y1 - y0) * H;
    let s = '<svg id="pgv-avgobs" viewBox="0 0 ' + larg + ' ' + alt + '" width="100%" style="max-width:' + larg + 'px;font:11px system-ui" role="img" aria-label="Gráfico: valor observado de cada amostra pelo homogeneizado, com a linha de tendência">';
    s += '<line x1="' + pad.e + '" x2="' + (pad.e + W) + '" y1="' + (pad.t + H) + '" y2="' + (pad.t + H) + '" stroke="#888"/><line x1="' + pad.e + '" x2="' + pad.e + '" y1="' + pad.t + '" y2="' + (pad.t + H) + '" stroke="#888"/>' +
      '<text x="' + (pad.e - 6) + '" y="' + (pad.t + 10) + '" text-anchor="end" fill="#555">' + this.n(y1, 0) + '</text><text x="' + (pad.e - 6) + '" y="' + (pad.t + H) + '" text-anchor="end" fill="#555">' + this.n(y0, 0) + '</text>' +
      '<text x="' + pad.e + '" y="' + (pad.t + H + 14) + '" text-anchor="middle" fill="#555">' + this.n(x0, 0) + '</text><text x="' + (pad.e + W) + '" y="' + (pad.t + H + 14) + '" text-anchor="end" fill="#555">' + this.n(x1, 0) + '</text>' +
      '<text x="' + (pad.e + W / 2) + '" y="' + (alt - 4) + '" text-anchor="middle" fill="#333">R$/m² observado (amostra)</text><text transform="translate(12 ' + (pad.t + H / 2) + ') rotate(-90)" text-anchor="middle" fill="#333">R$/m² homogeneizado</text>';
    const a = Math.max(x0, t.x_min * 0.95), b = Math.min(x1, t.x_max * 1.05);
    s += '<line id="pgv-avtend" x1="' + X(a) + '" y1="' + Y(t.a + t.b * a) + '" x2="' + X(b) + '" y2="' + Y(t.a + t.b * b) + '" stroke="#1d4f8f" stroke-width="2"/>';
    as.forEach(q => { s += '<circle data-ponto="' + q.id + '" cx="' + X(q.valor_unitario) + '" cy="' + Y(q.valor_calculo) + '" r="5" fill="' + (q.espuria ? '#d63a3a' : '#257de0') + '" stroke="#fff" stroke-width="1.5"><title>Amostra nº ' + q.id + ' — observado R$ ' + this.n(q.valor_unitario) + ', homogeneizado R$ ' + this.n(q.valor_calculo) + '</title></circle>'; });
    return s + '</svg>';
  },
  _csv(r) {
    const P = this.P(), d = P._dec.bind(P), e = r.estatistica;
    const lin = [['# Avaliação (cálculo) — ' + (this._st.atual.titulo || '') + ' · ' + r.avaliando.tipo + ', ' + d(r.avaliando.area_m2) + ' m²' + (e ? ' · média ' + d(e.media) + ' · limites ' + d(e.li) + ' a ' + d(e.ls) + ' · valor ' + d(r.valor_total) : '')],
      ['amostra', 'tipo', 'situação', 'distância (m)', 'R$/m²', 'R$/m² homogeneizado', 'no cálculo', 'pendências']];
    r.amostras.forEach(a => lin.push([a.id, a.tipo, a.situacao, d(a.dist_m), d(a.valor_unitario), a.vh == null ? '' : d(a.vh), a.espuria ? 'fora dos limites' : a.usada ? 'usada' : a.descartada ? 'descartada' : 'fora', a.pendencias.map(p => p.texto).join(' | ')]));
    P._baixar(lin, 'avaliacao_' + new Date().toISOString().slice(0, 10) + '.csv');
  },

  /* ── mapa ────────────────────────────────────────────────────────────── */
  _limparMapa() { const m = this.P()._m(); if (m && this._lAv) m.removeLayer(this._lAv); this._lAv = null; },
  _noMapa(r) {
    const m = this.P()._m(); if (!m) return; this._limparMapa();
    const cor = a => (a.espuria ? '#d63a3a' : a.usada ? '#257de0' : '#8a8f8d');
    this._lAv = L.layerGroup([L.geoJSON(r.perimetro.geometry, { style: { color: '#7a1fa2', weight: 2, fill: true, fillOpacity: 0.05, dashArray: '6 4' }, interactive: false }),
      L.circleMarker([r.ponto.lat, r.ponto.lon], { radius: 8, color: '#7a1fa2', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('imóvel avaliado')]
      .concat(r.amostras.map(a => L.circleMarker([a.lat, a.lon], { radius: 5, color: '#fff', weight: 1.5, fillColor: cor(a), fillOpacity: 1 }).bindTooltip('Amostra nº ' + a.id + ' · R$ ' + this.n(a.valor_calculo) + '/m²')))).addTo(m);
  },
  /** desenho do polígono por cliques no mapa; feito(coordenadas [[lon, lat], …] fechadas) */
  _desenhar(feito) {
    const P = this.P(), C = P._C(), m = P._m(); P._fimClique(); P._ocultar(true); C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const pts = [], lin = L.polyline([], { color: '#7a1fa2', weight: 2, dashArray: '4 4' }).addTo(m), vs = L.layerGroup().addTo(m);
    const b = document.createElement('div'); b.id = 'pgv-desenho'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    const conta = () => { b.querySelector('#pgv-desn').textContent = pts.length + ' vértice(s)'; b.querySelector('#pgv-desok').disabled = pts.length < 3; };
    b.innerHTML = '<b>Clique nos vértices do perímetro.</b> <span id="pgv-desn"></span> <button class="cdt-b cdt-pri" id="pgv-desok">Concluir</button> <button class="cdt-b" id="pgv-desdz">Desfazer o último</button> <button class="cdt-b" id="pgv-desx">Cancelar</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b); conta();
    const redesenha = () => { lin.setLatLngs(pts.length > 2 ? pts.concat([pts[0]]) : pts); vs.clearLayers(); pts.forEach(p => vs.addLayer(L.circleMarker(p, { radius: 4, color: '#7a1fa2', fillOpacity: 1 }))); conta(); };
    const clique = e => { pts.push(e.latlng); setTimeout(() => m.closePopup(), 0); redesenha(); };
    const fim = () => { m.off('click', clique); m.removeLayer(lin); m.removeLayer(vs); b.remove(); C._captura = null; m.getContainer().style.cursor = ''; P._ocultar(false); };
    m.on('click', clique);
    b.querySelector('#pgv-desdz').onclick = () => { pts.pop(); redesenha(); };
    b.querySelector('#pgv-desx').onclick = () => fim();
    b.querySelector('#pgv-desok').onclick = () => { if (pts.length < 3) return; const c = pts.map(p => [p.lng, p.lat]); fim(); feito(c.concat([c[0]])); };
  },
};

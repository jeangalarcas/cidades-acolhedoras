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
 * • Etapa 5: laudo completo e ficha resumida de cada versão (impressão/PDF e download em HTML), com o croqui do perímetro,
 *   as amostras como foram gravadas, a homogeneização, a estatística, os gráficos, as pendências, o potencial construtivo do
 *   lote pelos parâmetros da zona e a outorga onerosa pela fórmula do administrador.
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
          '</td><td style="white-space:nowrap"><button class="cdt-b" data-avver="' + v.versao + '">Ver como ficou</button> <button class="cdt-b" data-avlaudo="' + v.versao + '">📄 Laudo</button> ' +
          '<button class="cdt-b" data-avficha="' + v.versao + '">📄 Ficha</button> <button class="cdt-b" data-avbaixa="' + v.versao + '" title="Baixar o laudo completo (HTML)">⬇ Laudo</button></td></tr>').join('') + '</tbody></table><div id="pgv-avversao"></div></div>' : '') + '</div>';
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
    el.querySelectorAll('[data-avlaudo]').forEach(b => { b.onclick = () => this.laudo(+b.dataset.avlaudo, true, 'imprimir'); });
    el.querySelectorAll('[data-avficha]').forEach(b => { b.onclick = () => this.laudo(+b.dataset.avficha, false, 'imprimir'); });
    el.querySelectorAll('[data-avbaixa]').forEach(b => { b.onclick = () => this.laudo(+b.dataset.avbaixa, true, 'baixar'); });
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

  /* ── laudo e ficha (etapa 5) ─────────────────────────────────────────── */
  /** busca os dados do laudo da versão v e imprime (ou baixa) o laudo completo ou a ficha resumida */
  async laudo(v, completo, acao) {
    const a = this._st && this._st.atual; if (!a || !a.id) return;
    let j; try { j = await this.req('GET', '/avaliacao/' + a.id + '/versao/' + v + '/laudo'); } catch (e) { return this.msg(e.message, true); }
    const C = this.P()._C(), titulo = (completo ? 'Laudo de avaliação' : 'Ficha resumida') + ' nº ' + j.id + ' - versão ' + j.versao;
    const corpo = this._doc(j, completo), html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + this.E(titulo) + '</title><style>@page{size:A4;margin:14mm 13mm}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}' + C._cssDoc() +
      '.pgv-leg{display:flex;gap:12px;flex-wrap:wrap;font-size:10.5px;margin:2px 0}.pgv-leg i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:middle}.doc .grf svg{max-width:100%;height:auto}' +
      '.doc .aviso{border:1px solid #c98a00;background:#fff8e6;padding:4px 8px;margin:6px 0;font-size:11px}</style></head><body>' + corpo + '</body></html>';
    this._ultimoLaudo = { completo, acao, html, dados: j };
    if (acao === 'baixar') {
      const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); l.download = 'laudo_avaliacao_' + j.id + '_v' + j.versao + '.html';
      document.body.appendChild(l); l.click(); setTimeout(() => { URL.revokeObjectURL(l.href); l.remove(); }, 1500);
    } else {
      const antigo = document.getElementById('cad-print'); if (antigo) antigo.remove();
      const fr = document.createElement('iframe'); fr.id = 'cad-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr);
      const doc = fr.contentWindow.document; doc.open(); doc.write(html); doc.close();
      setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
    }
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', (completo ? 'laudo' : 'ficha') + ' da avaliação ' + j.id + ' v' + j.versao);
    this.msg((completo ? 'Laudo' : 'Ficha resumida') + ' da avaliação nº ' + j.id + ' (versão ' + j.versao + ') ' + (acao === 'baixar' ? 'baixado.' : 'pronto para imprimir ou salvar em PDF.'));
  },
  /** croqui do perímetro, do lote, das amostras e do imóvel (plano local em metros; norte para cima) */
  _croqui(j, W = 640, H = 400) {
    const r = j.resultado || {}, am = (r.amostras || []).filter(a => isFinite(a.lon) && isFinite(a.lat)), anel = g => (g ? (g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : g.type === 'Polygon' ? [g.coordinates[0]] : []) : []);
    const per = anel(j.perimetro), lote = j.lote ? anel(j.lote.geometry) : [];
    const pts = per.flat().concat(lote.flat()).concat(am.map(a => [a.lon, a.lat])).concat([[j.ponto.lon, j.ponto.lat]]); if (!pts.length) return '';
    const lat0 = j.ponto.lat * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540, P = ([lo, la]) => [(lo - j.ponto.lon) * kx, (la - j.ponto.lat) * ky];
    const xy = pts.map(P), xs = xy.map(p => p[0]), ys = xy.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = 24, esc = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0)), ox = (W - (x1 - x0) * esc) / 2, oy = (H - (y1 - y0) * esc) / 2;
    const T = p => { const [x, y] = P(p); return [(ox + (x - x0) * esc).toFixed(1), (H - oy - (y - y0) * esc).toFixed(1)]; };
    const caminho = a => 'M' + a.map(T).map(q => q.join(' ')).join('L') + 'Z';
    const cor = a => (a.espuria ? '#d63a3a' : a.usada ? '#257de0' : '#8a8f8d');
    const passos = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000], alvo = (W / 4) / esc, bar = passos.reduce((b, s) => (s <= alvo ? s : b), 1);
    let svg = '<svg id="pgv-lcroqui" viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:' + W + 'px;font:10px Arial" role="img" aria-label="Croqui do perímetro de interesse, do lote e das amostras">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fff"/>';
    per.forEach(a => { svg += '<path d="' + caminho(a) + '" fill="#7a1fa2" fill-opacity=".06" stroke="#7a1fa2" stroke-width="1.5" stroke-dasharray="6 4"/>'; });
    lote.forEach(a => { svg += '<path d="' + caminho(a) + '" fill="#f2c94c" fill-opacity=".55" stroke="#8a6d00" stroke-width="1.2"/>'; });
    const rot = [];                                          // números das amostras só onde não cobrem outro (todos estão na tabela)
    am.forEach(a => {
      const [x, y] = T([a.lon, a.lat]), lx = +x + 6, ly = +y - 5, lw = String(a.id).length * 6 + 2;
      svg += '<circle data-am="' + a.id + '" cx="' + x + '" cy="' + y + '" r="4.5" fill="' + cor(a) + '" stroke="#fff" stroke-width="1.2"/>';
      if (!rot.some(q => lx < q[0] + q[2] && q[0] < lx + lw && Math.abs(ly - q[1]) < 11)) { rot.push([lx, ly, lw]); svg += '<text x="' + lx + '" y="' + ly + '" fill="#333">' + a.id + '</text>'; }
    });
    const [ax, ay] = T([j.ponto.lon, j.ponto.lat]);
    svg += '<circle cx="' + ax + '" cy="' + ay + '" r="6.5" fill="#fff" stroke="#7a1fa2" stroke-width="3"/>' +
      '<g transform="translate(' + (W - 26) + ' 30)"><path d="M0 -16 L6 2 L0 -3 L-6 2 Z" fill="#333"/><text x="0" y="14" text-anchor="middle" font-weight="700">N</text></g>' +
      '<g transform="translate(16 ' + (H - 14) + ')"><rect x="0" y="-4" width="' + (bar * esc).toFixed(1) + '" height="4" fill="#333"/><text x="' + (bar * esc / 2).toFixed(1) + '" y="-8" text-anchor="middle">' + bar.toLocaleString('pt-BR') + ' m</text></g></svg>';
    return svg + '<div class="pgv-leg"><span><i style="background:#fff;border:2px solid #7a1fa2"></i>imóvel avaliado</span><span><i style="background:#f2c94c;border-radius:0"></i>lote</span><span style="color:#7a1fa2">╌ perímetro de interesse</span>' +
      '<span><i style="background:#257de0"></i>amostra usada</span><span><i style="background:#d63a3a"></i>fora dos limites</span><span><i style="background:#8a8f8d"></i>fora do cálculo ou descartada</span></div>';
  },
  /** documento do laudo (completo) ou da ficha resumida */
  _doc(j, completo) {
    const E = x => this.E(x), n = (v, c) => this.n(v, c), d = j.dados || {}, r = j.resultado || {}, e = r.estatistica, av = d.avaliando || {}, pot = j.potencial || {}, out = j.outorga || {}, z = j.zona, h = r.homogeneizacao;
    const dt = x => (x ? new Date(x).toLocaleString('pt-BR') : '—'), mun = (window.SGA && SGA.config && SGA.config.municipioAtivo) ? SGA.config.municipioAtivo.nome : '';
    const lim = d.limite ? (d.limite.criterio === 'desvios' ? 'média ± ' + String(d.limite.k).replace('.', ',') + ' desvio(s) padrão' : 'média ± ' + String(d.limite.k).replace('.', ',') + '%') : '—';
    const car = o => Object.keys(o || {}).map(k => k + ': ' + o[k]).join('; ') || '—';
    const am = r.amostras || [], pend = am.filter(a => (a.pendencias || []).length);
    const vr = (k, v) => '<tr><th>' + k + '</th><td>' + v + '</td></tr>';
    const potTab = '<table class="id" id="pgv-lpot">' + vr('Zona', z ? E(z.sigla) + (z.nome ? ' — ' + E(z.nome) : '') + (z.base_legal ? ' · ' + E(z.base_legal) : '') : '—') +
      vr('Área do lote', n(pot.area_lote) + ' m²') + vr('Coeficiente de aproveitamento básico / máximo', (pot.ca_basico == null ? '—' : n(pot.ca_basico, 2)) + ' / ' + (pot.ca_maximo == null ? '—' : n(pot.ca_maximo, 2))) +
      vr('Área básica', pot.area_basica == null ? '—' : n(pot.area_basica) + ' m²') + vr('Potencial construtivo máximo', pot.area_maxima == null ? '—' : '<b>' + n(pot.area_maxima) + ' m²</b>') +
      vr('Área passível de aquisição', pot.area_adquirivel == null ? '—' : '<b>' + n(pot.area_adquirivel) + ' m²</b>') +
      vr('Taxa de ocupação / projeção máxima', (pot.taxa_ocupacao_pct == null ? '—' : n(pot.taxa_ocupacao_pct, 2) + '%') + ' / ' + (pot.projecao_max == null ? '—' : n(pot.projecao_max) + ' m²')) +
      vr('Pavimentos (estimativa)', pot.pavimentos_estimados == null ? '—' : '<b>' + pot.pavimentos_estimados + '</b> para usar o potencial máximo' + (pot.pavimentos_max != null ? ' · máximo da zona: ' + pot.pavimentos_max : '') + (pot.altura_max_m != null ? ' · altura máxima: ' + n(pot.altura_max_m, 2) + ' m' : '')) +
      vr('Outorga onerosa', out.valor != null ? '<b id="pgv-lout">R$ ' + n(out.valor) + '</b> · fórmula: ' + E(out.config.formula) + (out.config.base_legal ? ' · ' + E(out.config.base_legal) : '') : '<span id="pgv-lout">' + E(out.aviso || '—') + '</span>') + '</table>' +
      ((pot.avisos || []).length ? '<div class="aviso">' + pot.avisos.map(E).join(' · ') + '</div>' : '');
    const cab = '<div class="doc" id="pgv-ldoc"><h1>' + (completo ? 'LAUDO DE AVALIAÇÃO DE IMÓVEL' : 'FICHA RESUMIDA DA AVALIAÇÃO DE IMÓVEL') + '</h1>' +
      '<table class="id">' + vr('Município', E(mun || '—')) + vr('Avaliação', 'nº ' + j.id + ' — ' + E(j.titulo) + ' · versão ' + j.versao + (j.versao_atual !== j.versao ? ' (a versão atual é a ' + j.versao_atual + ')' : '')) +
      vr('Gravada', dt(j.gravado_em) + ' por ' + E(j.gravado_por_email || '—')) + vr('Emitida', dt(j.emitido_em) + ' por ' + E(j.emitido_por_email || '—')) + '</table>' +
      (j.avisos.length ? '<div class="aviso">' + j.avisos.map(E).join(' · ') + '</div>' : '');
    const imovel = '<h2>Imóvel avaliado</h2><table class="id" id="pgv-limovel">' + vr('Lote', j.lote ? E(j.lote.cod_lote || j.lote.id) + ' · inscrição ' + E(j.lote.inscricao || '—') + ' · ' + n(j.lote.area_m2) + ' m² no cadastro' : '—') +
      vr('Tipo e área avaliada', E(av.tipo || '—') + ' · ' + n(av.area_m2) + ' m²') + vr('Características', E(car(av.caracteristicas))) +
      vr('Localização', Number(j.ponto.lat).toFixed(6) + ', ' + Number(j.ponto.lon).toFixed(6) + ' (SIRGAS 2000)') + vr('Seção de frente', j.secao ? E(j.secao.codigo) + ' · ' + E(j.secao.logradouro || '—') + ' · R$ ' + n(j.secao.valor_m2) + '/m² na planta' : '—') + '</table>';
    const valor = '<table class="id" id="pgv-lvalor">' + vr('Valor do m² de referência', e ? '<b>R$ ' + n(r.valor_unitario) + '/m²</b> (média das amostras no cálculo)' : '—') +
      vr('Valor de referência do imóvel', e ? '<b>R$ ' + n(r.valor_total) + '</b> = R$ ' + n(r.valor_unitario) + '/m² × ' + n(av.area_m2) + ' m²' : '—') +
      vr('Amostras', (r.usadas || 0) + ' no cálculo, de ' + am.length + ' dentro do perímetro · ' + (r.espurias || []).length + ' fora dos limites · ' + am.filter(a => a.descartada).length + ' descartada(s)') +
      vr('Estatística', e ? 'média R$ ' + n(e.media) + ' · desvio padrão ' + n(e.desvio) + ' · coef. de variação ' + n(e.cv * 100, 2) + '% · mínimo ' + n(e.minimo) + ' · máximo ' + n(e.maximo) : '—') +
      vr('Limites admissíveis', e ? 'R$ ' + n(e.li) + ' a R$ ' + n(e.ls) + '/m² (' + E(lim) + ', escolhido por quem avaliou)' : '—') + '</table>';
    const nota = '<p class="txt" style="font-size:10.5px;color:#444;margin-top:10px">Documento emitido pelo SGA com as amostras de mercado, as fórmulas, os fatores e os parâmetros cadastrados no sistema. ' +
      'A escolha das amostras, da homogeneização, dos limites e a conclusão são de quem assina como responsável técnico. O potencial construtivo e a outorga usam os parâmetros da zona e a fórmula vigentes na data da emissão.</p>' +
      '<div class="ass">______________________________________________<br>Responsável técnico (nome, registro profissional e assinatura)</div><div class="rod">SGA · Cidades Acolhedoras · emitido em ' + dt(j.emitido_em) + '</div></div>';
    if (!completo) {
      const potCurto = '<table class="id" id="pgv-lpot">' + vr('Zona', z ? E(z.sigla) + (z.nome ? ' — ' + E(z.nome) : '') : '—') +
        vr('Potencial máximo / área passível de aquisição', (pot.area_maxima == null ? '—' : '<b>' + n(pot.area_maxima) + ' m²</b>') + ' / ' + (pot.area_adquirivel == null ? '—' : '<b>' + n(pot.area_adquirivel) + ' m²</b>') + ' (CA ' + (pot.ca_basico == null ? '—' : n(pot.ca_basico, 2)) + ' a ' + (pot.ca_maximo == null ? '—' : n(pot.ca_maximo, 2)) + ')') +
        vr('Pavimentos (estimativa)', pot.pavimentos_estimados == null ? '—' : pot.pavimentos_estimados + (pot.pavimentos_max != null ? ' (máximo da zona: ' + pot.pavimentos_max + ')' : '')) +
        vr('Outorga onerosa', out.valor != null ? '<b id="pgv-lout">R$ ' + n(out.valor) + '</b>' : '<span id="pgv-lout">' + E(out.aviso || '—') + '</span>') + '</table>' +
        ((pot.avisos || []).length ? '<div class="aviso">' + pot.avisos.map(E).join(' · ') + '</div>' : '');
      const valorP = valor.replace('</table>', vr('Pendências', pend.length ? pend.length + ' amostra(s) com pendência (ver o laudo completo)' : 'nenhuma') + '</table>');
      return cab + imovel + '<h2>Resultado</h2>' + valorP + '<h2>Potencial construtivo</h2>' + potCurto + '<div class="croqui bloco" style="margin-top:6px">' + this._croqui(j, 520, 160) + '</div>' + nota.replace('<div class="ass">', '<div class="ass" style="margin-top:26px">');
    }
    const per = d.perimetro || {}, f = d.filtros || {};
    const hom = !h ? 'Sem homogeneização: valor do m² das amostras.' : E(h.nome) + (h.por_tipo ? ': ' + E((h.formulas || []).map(x => x.nome + ' (' + (x.tipos || []).join(', ') + '): ' + x.formula + (Object.keys(x.fatores || {}).length ? ' · fatores: ' + Object.keys(x.fatores).map(t => t + ' [' + Object.keys(x.fatores[t]).map(c => c + ' ' + String(x.fatores[t][c]).replace('.', ',')).join(', ') + ']').join('; ') : '')).join(' | ') || '—')
      : ': ' + E(h.formula || '') + (Object.keys(h.fatores || {}).length ? ' · fatores: ' + E(Object.keys(h.fatores).map(t => t + ' [' + Object.keys(h.fatores[t]).map(c => c + ' ' + String(h.fatores[t][c]).replace('.', ',')).join(', ') + ']').join('; ')) : '')) +
      (d.paradigma_avaliando !== false ? ' · o imóvel avaliado é o lote paradigma' : '') + ' · ' + (h.homogeneizadas || 0) + ' amostra(s) homogeneizada(s)';
    return cab + imovel +
      '<h2>Perímetro de interesse e localização</h2><p class="txt">' + (per.tipo === 'raio' ? 'Raio de ' + n(per.raio_m, 0) + ' m em volta do imóvel' : 'Polígono desenhado no mapa (' + ((per.coordenadas || []).length - 1) + ' vértices)') +
        ' · amostras de situação ' + E((f.situacoes || ['validada']).join(', ')) + ' no cálculo' + ((f.tipos || []).length ? ' · tipo ' + E(f.tipos.join(', ')) : '') + (f.de ? ' · desde ' + E(f.de) : '') + (f.ate ? ' · até ' + E(f.ate) : '') + '</p>' +
      '<div class="croqui bloco">' + this._croqui(j) + '</div>' +
      '<h2>Amostras de mercado</h2><table class="v" id="pgv-lamostras"><tr><th>Nº</th><th>Tipo</th><th>Data</th><th>Fonte</th><th>Área (m²)</th><th>Valor (R$)</th><th>R$/m²</th>' + (h ? '<th>R$/m² homog.</th>' : '') + '<th>Dist. (m)</th><th>Situação</th><th>No cálculo</th><th>Características</th></tr>' +
        am.map(a => '<tr data-id="' + a.id + '"><td>' + a.id + '</td><td>' + E(a.tipo) + '</td><td>' + E(a.data ? a.data.split('-').reverse().join('/') : '—') + '</td><td>' + E(a.fonte || '—') + '</td><td class="n">' + n(a.area_m2) + '</td><td class="n">' + n(a.valor) + '</td><td class="n">' + n(a.valor_unitario) + '</td>' +
          (h ? '<td class="n">' + n(a.vh) + '</td>' : '') + '<td class="n">' + n(a.dist_m, 1) + '</td><td>' + E(a.situacao) + '</td><td>' + (a.espuria ? 'fora dos limites' : a.usada ? 'usada' : a.descartada ? 'descartada' : 'fora') + '</td><td>' + E(car(a.caracteristicas)) + (a.observacao ? ' · ' + E(a.observacao) : '') + '</td></tr>').join('') + '</table>' +
      '<h2>Homogeneização</h2><p class="txt">' + hom + '</p>' +
      '<h2>Tratamento estatístico e resultado</h2>' + valor +
      (e ? '<div class="grf bloco">' + this._distribuicao(r) + '</div>' : '') + (h && r.tendencia ? '<div class="grf bloco"><div style="font-size:11px">Observados × homogeneizados: homogeneizado = ' + n(r.tendencia.a, 2) + (r.tendencia.b < 0 ? ' − ' : ' + ') + n(Math.abs(r.tendencia.b), 4) + ' × observado · R² = ' + n(r.tendencia.r2, 4) + '</div>' + this._observados(r) + '</div>' : '') +
      '<h2>Potencial construtivo do lote (parâmetros da zona na data da emissão)</h2>' + potTab +
      '<h2>Pendências</h2>' + (pend.length ? '<ul class="obs" id="pgv-lpend">' + pend.map(a => a.pendencias.map(t => '<li>Amostra nº ' + a.id + ': ' + E(t) + '</li>').join('')).join('') + '</ul>' : '<p class="txt">Nenhuma pendência.</p>') +
      (d.observacao ? '<h2>Observação</h2><p class="txt">' + E(d.observacao) + '</p>' : '') + nota;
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
    const ys = as.map(a => a.valor_calculo).concat([e.li, e.ls]), lo = Math.min(...ys), hi = Math.max(...ys), folga = (hi - lo || Math.abs(hi) * 0.1 || 1) * 0.15;
    const y0 = Math.max(0, lo - folga), y1 = hi + folga;
    const pad = { e: 64, d: 16, t: 12, b: 30 }, W = larg - pad.e - pad.d, H = alt - pad.t - pad.b, PW = W - 150;     // à direita, os rótulos das linhas
    const X = i => pad.e + 14 + (as.length === 1 ? PW / 2 : i / (as.length - 1) * PW), Y = y => pad.t + H - (y - y0) / (y1 - y0) * H;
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

/**
 * SGA — Planta Genérica de Valores, etapa 1 (public/src/services/pgvCadastro.js)
 *
 * • Amostras de mercado marcadas por clique no mapa (tipo, valor, área, data, fonte, situação, características livres),
 *   com símbolo por situação (validada, pendente, reprovada) e filtros por data, tipo, situação e valor unitário.
 * • Polos valorizantes (pontos). Os setores de cálculo são os setores do cadastro (Divisões e seções).
 * • Cálculo: equação do valor unitário pela distância ao polo (linear ou logarítmica), R², gráfico com a linha de
 *   tendência, espúrias pelo resíduo padronizado, descartar/restaurar com recálculo automático, valor de cada seção
 *   (face de quadra) do setor, mapa das faces por classe de valor, relatório (CSV e impressão/PDF), cálculo salvo e
 *   aplicação ao valor do m² das seções (só administrador, com motivo, histórico e desfazer).
 * • Etapa 2: homogeneização das amostras antes da regressão (fórmula salva ou trocada só no cálculo) e as abas Parâmetros
 *   e Simulação de IPTU (window.PgvParametros, pgvParametros.js). Servidor: server/routes/pgv.js, pgvParametros.js e server/pgv.js.
 * • Etapa 3: campos da tipologia no formulário da amostra; filtros por data de cadastro, valor, área e característica (lista e
 *   cálculo); "Consultar imóvel": o lote clicado (ficha e viabilidade), zona, seção de frente e as amostras num raio.
 * • Etapa 4: aba Avaliação (window.PgvAvaliacao, pgvAvaliacao.js) e, no cálculo, a homogeneização "por tipo de imóvel".
 */
window.PgvCadastro = {
  SIT: { validada: ['Validada', '#00936e'], pendente: ['Pendente', '#c98a00'], reprovada: ['Reprovada', '#d63a3a'] },
  TIPOS: ['lote', 'casa', 'apartamento', 'sala comercial', 'loja', 'galpão', 'gleba'],
  CLASSES: ['#d4e4f7', '#a3c4ec', '#6b9fdc', '#3a76c4', '#1d4f8f'],
  LOTE_APLICAR: 1000,
  _s: null,

  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _n(v, c) { return v == null || !isFinite(v) ? '—' : this._C().num(v, c == null ? 2 : c); },
  async _req(metodo, caminho, corpo) {
    const C = this._C();
    let r;
    try { r = await fetch(C._API + '/api/pgv/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : r.status === 403 ? 'só o perfil administrador altera a planta de valores' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  async _cad(metodo, caminho, corpo) {
    const C = this._C();
    const r = await fetch(C._API + '/api/cadastro/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status));
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('pgv-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _css() {
    if (document.getElementById('pgv-css')) return;
    const s = document.createElement('style'); s.id = 'pgv-css';
    s.textContent = ['.pgv-abas{display:flex;gap:4px;margin:4px 0 8px}', '.pgv-abas button.on{background:#1d4f8f;color:#fff}', '.pgv-caixa{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}',
      'table.pgv-t{border-collapse:collapse;width:100%;font-size:12.5px}', '.pgv-t th,.pgv-t td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:top}', '.pgv-t th{background:#f4f6f5;position:sticky;top:0}',
      '.pgv-t td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}', 'select,input[type=text],input[type=date],input[type=number]{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit}',
      '.pgv-rol{max-height:240px;overflow:auto}', '.pgv-sit{display:inline-block;padding:0 6px;border-radius:9px;color:#fff;font-size:11.5px}', '.pgv-esp{color:#b23b00;font-weight:600}', '.pgv-eq{font:600 14px/1.4 ui-monospace,Consolas,monospace}',
      '.pgv-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}', '.pgv-leg{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin:2px 0 4px}', '.pgv-leg i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:middle}']
      .map(r => '#pgv-modal ' + r).join('') + '.pgv-mk{width:12px;height:12px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.45)}.pgv-polo{font:700 20px/20px system-ui;color:#7a1fa2;text-shadow:0 0 3px #fff,0 0 3px #fff;text-align:center}';
    document.head.appendChild(s);
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(aba) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar a planta de valores.', true);
    this._css();
    let polos;
    try { polos = (await this._req('GET', '/polos')).polos; }
    catch (e) { return C._status(e.status === 503 ? 'A planta de valores ainda não foi habilitada neste ambiente.' : 'Planta de valores: ' + e.message, true); }
    const adm = await C._admin();
    this._s = Object.assign(this._s || { filtro: { situacao: '' }, calc: { forma: 'linear', limite_z: 2, situacoes: ['validada'], descartar: [] } }, { polos, adm, aba: aba || (this._s && this._s.aba) || 'amostras' });
    try { this._s.tipologias = (await this._req('GET', '/tipologias')).itens; } catch (_) { this._s.tipologias = []; }
    let d = document.getElementById('pgv-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'pgv-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Planta de valores — amostras, polos, cálculo, parâmetros e IPTU</b><span style="flex:1"></span><button class="cdt-b" id="pgv-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="pgv-abas"><button class="cdt-b" data-aba="amostras">Amostras</button><button class="cdt-b" data-aba="polos">Polos valorizantes</button><button class="cdt-b" data-aba="calculo">Cálculo</button>' +
      (window.PgvAvaliacao ? '<button class="cdt-b" data-aba="avaliacao">Avaliação</button>' : '') +
      (window.PgvParametros ? '<button class="cdt-b" data-aba="parametros">Parâmetros</button><button class="cdt-b" data-aba="iptu">Simulação de IPTU</button>' : '') + '</div>' +
      '<div class="rl-msg" id="pgv-msg" style="font-size:12.5px;min-height:16px"></div><div id="pgv-corpo"></div></div></div>';
    d.querySelector('#pgv-fechar').onclick = () => this.fechar();
    d.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
    this._camadaPolos();
    await this._aba(this._s.aba);
  },
  fechar() { const d = document.getElementById('pgv-modal'); if (d) d.remove(); this._fimClique(); },
  _ocultar(on) { const d = document.getElementById('pgv-modal'); if (d) d.style.display = on ? 'none' : ''; },
  async _aba(a) {
    this._s.aba = a; this._msg('');
    document.querySelectorAll('#pgv-modal [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    if (a === 'amostras') return this._abaAmostras();
    if (a === 'polos') return this._abaPolos();
    if (a === 'parametros' && window.PgvParametros) return PgvParametros.abaParametros();
    if (a === 'avaliacao' && window.PgvAvaliacao) return PgvAvaliacao.aba();
    if (a === 'iptu' && window.PgvParametros) return PgvParametros.abaIptu();
    return this._abaCalculo();
  },

  /* ── amostras ─────────────────────────────────────────────────────────── */
  FILTROS: ['de', 'ate', 'tipo', 'situacao', 'vu_min', 'vu_max', 'cad_de', 'cad_ate', 'valor_min', 'valor_max', 'area_min', 'area_max', 'car_nome', 'car_igual', 'car_de', 'car_ate'],
  _qs(f) { const p = []; this.FILTROS.forEach(k => { if (f[k]) p.push(k + '=' + encodeURIComponent(f[k])); }); return p.length ? '?' + p.join('&') : ''; },
  /** nome sem acento, minúsculo, _ no lugar de espaço (igual a server/formula.js nomeDe) */
  _nome(x) { const t = String(x == null ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); return /^[0-9]/.test(t) ? '_' + t : t; },
  _tipologia(tipo) { const k = this._nome(tipo); return k ? (this._s.tipologias || []).find(t => this._nome(t.nome) === k) || null : null; },
  _listaTipos() { const v = this.TIPOS.slice(); (this._s.tipologias || []).forEach(t => { if (!v.some(x => this._nome(x) === this._nome(t.nome))) v.push(t.nome); }); return '<datalist id="pgv-tipos">' + v.map(t => '<option value="' + this.esc(t) + '">').join('') + '</datalist>'; },
  /** campos extras de filtro (data de cadastro, valor, área, característica), com prefixo de id e os valores atuais */
  _maisFiltros(px, f) {
    const E = x => this.esc(x), i = (k, w, ph, t) => '<input type="' + (t || 'text') + '" id="' + px + k + '" style="width:' + w + 'px"' + (ph ? ' placeholder="' + ph + '"' : '') + ' value="' + E(f[k] || '') + '">';
    return '<div class="pgv-lin"><label>Cadastrada de ' + i('cad_de', 130, '', 'date') + '</label><label>até ' + i('cad_ate', 130, '', 'date') + '</label><label>Valor R$ de ' + i('valor_min', 90) + '</label><label>até ' + i('valor_max', 90) + '</label>' +
      '<label>Área m² de ' + i('area_min', 60) + '</label><label>até ' + i('area_max', 60) + '</label></div>' +
      '<div class="pgv-lin"><label>Característica ' + i('car_nome', 120, 'ex.: conservação') + '</label><label>= ' + i('car_igual', 90, 'valor') + '</label><label>ou de ' + i('car_de', 55) + '</label><label>até ' + i('car_ate', 55) + '</label></div>';
  },
  _lerMais(px, f) { ['cad_de', 'cad_ate', 'valor_min', 'valor_max', 'area_min', 'area_max', 'car_nome', 'car_igual', 'car_de', 'car_ate'].forEach(k => { const e = document.getElementById(px + k); if (e) f[k] = e.value.trim(); }); },
  async _abaAmostras() {
    const s = this._s, f = s.filtro, E = x => this.esc(x), el = document.getElementById('pgv-corpo');
    el.innerHTML = '<div class="pgv-caixa"><div class="pgv-lin"><label>De <input type="date" id="pgv-de" value="' + E(f.de || '') + '"></label><label>Até <input type="date" id="pgv-ate" value="' + E(f.ate || '') + '"></label>' +
      '<label>Tipo <input type="text" id="pgv-tipo" list="pgv-tipos" style="width:120px" value="' + E(f.tipo || '') + '"></label>' + this._listaTipos() +
      '<label>Situação <select id="pgv-sit"><option value="">todas</option>' + Object.keys(this.SIT).map(k => '<option value="' + k + '"' + (f.situacao === k ? ' selected' : '') + '>' + this.SIT[k][0] + '</option>').join('') + '</select></label>' +
      '<label>R$/m² de <input type="text" id="pgv-vmin" style="width:70px" value="' + E(f.vu_min || '') + '"></label><label>até <input type="text" id="pgv-vmax" style="width:70px" value="' + E(f.vu_max || '') + '"></label>' +
      '<button class="cdt-b" id="pgv-filtrar">Filtrar</button></div>' + this._maisFiltros('pgv-f-', f) +
      '<div class="pgv-lin">' + (s.adm ? '<button class="cdt-b cdt-pri" id="pgv-nova">＋ Nova amostra (clique no mapa)</button>' : '') + '<button class="cdt-b" id="pgv-csv-am">⬇ CSV</button>' +
      '<button class="cdt-b" id="pgv-obs">🔎 Consultar imóvel (clique no mapa)</button><label>raio <input type="text" id="pgv-obsraio" style="width:50px" value="' + E(s.obsRaio || '500') + '"> m</label>' +
      '<span class="pgv-leg">' + Object.keys(this.SIT).map(k => '<span><i style="background:' + this.SIT[k][1] + '"></i>' + this.SIT[k][0] + '</span>').join('') + '</span></div></div><div id="pgv-lista"><div class="cdt-nota">Carregando…</div></div><div id="pgv-form"></div>';
    const ler = () => { f.de = el.querySelector('#pgv-de').value; f.ate = el.querySelector('#pgv-ate').value; f.tipo = el.querySelector('#pgv-tipo').value.trim(); f.situacao = el.querySelector('#pgv-sit').value; f.vu_min = el.querySelector('#pgv-vmin').value.trim(); f.vu_max = el.querySelector('#pgv-vmax').value.trim(); this._lerMais('pgv-f-', f); };
    el.querySelector('#pgv-filtrar').onclick = () => { ler(); this._listarAmostras(); };
    el.querySelector('#pgv-csv-am').onclick = () => this._csvAmostras();
    if (el.querySelector('#pgv-nova')) el.querySelector('#pgv-nova').onclick = () => this._clique('Clique no mapa onde fica o imóvel da amostra.', ll => this._formAmostra(null, ll));
    el.querySelector('#pgv-obs').onclick = () => { s.obsRaio = el.querySelector('#pgv-obsraio').value.trim() || '500'; this._clique('Clique no imóvel que quer consultar.', ll => this._observatorio(ll)); };
    await this._listarAmostras();
  },
  async _listarAmostras() {
    const s = this._s, E = x => this.esc(x), el = document.getElementById('pgv-lista'); if (!el) return;
    try {
      const g = s.amostras = await this._req('GET', '/amostras' + this._qs(s.filtro));
      this._camadaAmostras(g);
      const fs = g.features;
      this._msg(fs.length + ' amostra(s)' + (g.truncado ? ' (limite de 5.000: use os filtros)' : '') + '.');
      el.innerHTML = fs.length ? '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-am"><thead><tr><th>Nº</th><th>Data</th><th>Tipo</th><th>Valor (R$)</th><th>Área (m²)</th><th>R$/m²</th><th>Situação</th><th>Fonte</th><th></th></tr></thead><tbody>' +
        fs.map(x => { const p = x.properties; return '<tr data-id="' + p.id + '"><td class="n">' + p.id + '</td><td>' + E(p.data.split('-').reverse().join('/')) + '</td><td>' + E(p.tipo) + '</td><td class="n">' + this._n(p.valor) + '</td><td class="n">' + this._n(p.area_m2) +
          '</td><td class="n">' + this._n(p.valor_unitario) + '</td><td><span class="pgv-sit" style="background:' + this.SIT[p.situacao][1] + '">' + this.SIT[p.situacao][0] + '</span></td><td>' + E(p.fonte || '') + '</td><td style="white-space:nowrap"><button class="cdt-b" data-loc="' + p.id + '" title="Localizar">🔍</button>' +
          (s.adm ? ' <button class="cdt-b" data-ed="' + p.id + '">Editar</button> <button class="cdt-b" data-ex="' + p.id + '">Excluir</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>'
        : '<div class="cdt-nota">Nenhuma amostra com estes filtros.' + (s.adm ? ' Use “Nova amostra” e clique no mapa.' : '') + '</div>';
      const achar = id => fs.find(x => x.properties.id === +id);
      el.querySelectorAll('[data-loc]').forEach(b => { b.onclick = () => { const x = achar(b.dataset.loc); this._ocultar(true); this._voltar('Amostra nº ' + x.properties.id); this._m().setView([x.geometry.coordinates[1], x.geometry.coordinates[0]], 18); }; });
      el.querySelectorAll('[data-ed]').forEach(b => { b.onclick = () => this._formAmostra(achar(b.dataset.ed)); });
      el.querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => this._formExcluir('amostra', +b.dataset.ex); });
    } catch (e) { el.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; }
  },
  _formAmostra(ft, ll) {
    const E = x => this.esc(x), p = ft ? ft.properties : { tipo: 'lote', situacao: 'pendente', data: new Date().toISOString().slice(0, 10), caracteristicas: {} };
    const pos = ll || (ft ? { lat: ft.geometry.coordinates[1], lng: ft.geometry.coordinates[0] } : null);
    const el = document.getElementById('pgv-form'); if (!el) return;
    const tip0 = this._tipologia(p.tipo), naTip = k => !!tip0 && tip0.campos.some(c => this._nome(c.nome) === this._nome(k));
    const car = Object.entries(p.caracteristicas || {}).filter(([k]) => !naTip(k));
    const valTip = {}; Object.keys(p.caracteristicas || {}).forEach(k => { valTip[this._nome(k)] = p.caracteristicas[k]; });
    el.innerHTML = '<div class="pgv-caixa" id="pgv-f-am"><b>' + (ft ? 'Amostra nº ' + p.id : 'Nova amostra') + '</b> <span class="cdt-cinza">posição ' + pos.lat.toFixed(6) + ', ' + pos.lng.toFixed(6) + '</span>' +
      '<div class="pgv-lin"><label>Tipo <input type="text" id="pgv-ftipo" list="pgv-tipos" style="width:130px" value="' + E(p.tipo) + '"></label><label>Valor (R$) <input type="text" id="pgv-fvalor" style="width:110px" placeholder="ex.: 250.000,00" value="' + E(p.valor != null ? this._n(p.valor) : '') + '"></label>' +
      '<label>Área (m²) <input type="text" id="pgv-farea" style="width:80px" value="' + E(p.area_m2 != null ? this._n(p.area_m2) : '') + '"></label><label>Data <input type="date" id="pgv-fdata" value="' + E(p.data) + '"></label>' +
      '<label>Situação <select id="pgv-fsit">' + Object.keys(this.SIT).map(k => '<option value="' + k + '"' + (p.situacao === k ? ' selected' : '') + '>' + this.SIT[k][0] + '</option>').join('') + '</select></label></div>' +
      '<div class="pgv-lin"><label>Fonte <input type="text" id="pgv-ffonte" style="width:220px" maxlength="200" placeholder="anúncio, imobiliária, ITBI…" value="' + E(p.fonte || '') + '"></label><label>Observação <input type="text" id="pgv-fobs" style="width:260px" maxlength="500" value="' + E(p.observacao || '') + '"></label></div>' +
      '<div id="pgv-ftipc"></div>' +
      '<div><b style="font-size:12.5px">Outras características</b> <span class="cdt-cinza">(livres: esquina, topografia, vista…)</span><div id="pgv-car">' +
      car.concat([['', '']]).map(([k, v]) => '<div class="pgv-lin" data-car><input type="text" placeholder="característica" style="width:150px" value="' + E(k) + '"><input type="text" placeholder="valor" style="width:150px" value="' + E(v) + '"></div>').join('') +
      '</div><button class="cdt-b" id="pgv-mais">＋ característica</button></div>' +
      '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-fok">Gravar</button><button class="cdt-b" id="pgv-fcancel">Cancelar</button></div></div>';
    // campos da tipologia do tipo digitado (refeitos ao mudar o tipo, sem perder o que já foi digitado)
    const tc = () => {
      el.querySelectorAll('[data-tc]').forEach(i => { valTip[this._nome(i.dataset.tc)] = i.value; });
      const t = this._tipologia(el.querySelector('#pgv-ftipo').value), box = el.querySelector('#pgv-ftipc');
      box.innerHTML = !t || !t.campos.length ? '' : '<div><b style="font-size:12.5px">Campos da tipologia “' + E(t.nome) + '”</b> <span class="cdt-cinza">(* obrigatório)</span><div class="pgv-lin">' + t.campos.map(c => {
        const v = valTip[this._nome(c.nome)] == null ? '' : String(valTip[this._nome(c.nome)]), lab = E(c.nome) + (c.obrigatorio ? ' *' : '');
        return '<label>' + lab + ' ' + (c.tipo === 'lista' ? '<select data-tc="' + E(c.nome) + '"><option value=""></option>' + c.opcoes.map(o => '<option' + (this._nome(o) === this._nome(v) ? ' selected' : '') + '>' + E(o) + '</option>').join('') + '</select>'
          : '<input type="text" data-tc="' + E(c.nome) + '" style="width:' + (c.tipo === 'numero' ? 70 : 130) + 'px" value="' + E(v) + '"' + (c.tipo === 'numero' ? ' inputmode="decimal"' : '') + '>') + '</label>';
      }).join('') + '</div></div>';
    };
    tc(); el.querySelector('#pgv-ftipo').addEventListener('input', tc);
    el.querySelector('#pgv-mais').onclick = () => { const r = document.createElement('div'); r.className = 'pgv-lin'; r.setAttribute('data-car', ''); r.innerHTML = '<input type="text" placeholder="característica" style="width:150px"><input type="text" placeholder="valor" style="width:150px">'; el.querySelector('#pgv-car').appendChild(r); };
    const ler = () => {
      const v = id => el.querySelector('#' + id).value.trim(), caracteristicas = {};
      el.querySelectorAll('[data-car]').forEach(r => { const i = r.querySelectorAll('input'); if (i[0].value.trim() && i[1].value.trim()) caracteristicas[i[0].value.trim()] = i[1].value.trim(); });
      el.querySelectorAll('[data-tc]').forEach(i => { if (i.value.trim()) caracteristicas[i.dataset.tc] = i.value.trim(); });
      return { tipo: v('pgv-ftipo'), valor: v('pgv-fvalor'), area_m2: v('pgv-farea'), data: v('pgv-fdata'), situacao: v('pgv-fsit'), fonte: v('pgv-ffonte'), observacao: v('pgv-fobs'), caracteristicas, lon: pos.lng, lat: pos.lat };
    };
    const pronta = async r => { el.innerHTML = ''; await this._listarAmostras(); this._msg('Amostra nº ' + r.id + ' gravada (R$ ' + this._n(r.valor_unitario) + '/m²).'); };
    if (ft) {             // F008: corrigir uma amostra já gravada grava sozinho a cada mudança
      SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: el.querySelector('#pgv-fok'), nao: el.querySelector('#pgv-fcancel'), ler: () => ({ dados: ler() }),
        salvar: d => this._req('PUT', '/amostra/' + p.id, d), concluir: async (gravou, r) => { if (!gravou) { el.innerHTML = ''; return; } await pronta(r); } });
      return;
    }
    el.querySelector('#pgv-fcancel').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-fok').onclick = async () => {
      try { await pronta(await this._req('POST', '/amostras', ler())); } catch (e) { this._msg(e.message, true); }
    };
  },
  /** o imóvel clicado e o mercado em volta: lote (ficha e viabilidade), zona, seção de frente e amostras no raio */
  async _observatorio(ll) {
    const s = this._s, E = x => this.esc(x), el = document.getElementById('pgv-form'), m = this._m(); if (!el) return;
    let r; try { r = await this._req('GET', '/observatorio?lon=' + ll.lng + '&lat=' + ll.lat + '&raio=' + encodeURIComponent(s.obsRaio || '500')); } catch (e) { return this._msg('Consulta: ' + e.message, true); }
    if (this._lObs) m.removeLayer(this._lObs);
    this._lObs = L.layerGroup([L.circle([ll.lat, ll.lng], { radius: r.raio_m, color: '#7a1fa2', weight: 1.5, fill: false, dashArray: '5 4' }), L.circleMarker([ll.lat, ll.lng], { radius: 6, color: '#7a1fa2', fillOpacity: 1 })]).addTo(m);
    const v = r.validadas, l = r.lote;
    el.innerHTML = '<div class="pgv-caixa" id="pgv-obsres"><b>Imóvel consultado</b> <span class="cdt-cinza">(' + ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6) + ')</span><table class="pgv-t"><tbody>' +
      '<tr><th>Lote</th><td>' + (l ? E(l.cod_lote || '—') + ' · inscrição ' + E(l.inscricao || '—') + ' · ' + this._n(l.area_m2) + ' m² <button class="cdt-b" id="pgv-obsficha">Ficha do lote</button>' +
        (window.ViabilidadeCadastro && ViabilidadeCadastro.habilitado && ViabilidadeCadastro.habilitado() ? ' <button class="cdt-b" id="pgv-obsviab">Viabilidade</button>' : '') +
        (window.PgvAvaliacao ? ' <button class="cdt-b" id="pgv-obsav">Avaliar este imóvel</button>' : '') : '<span class="cdt-cinza">nenhum lote neste ponto</span>') + '</td></tr>' +
      '<tr><th>Zona</th><td>' + (r.zona ? E(r.zona.sigla) + ' — ' + E(r.zona.nome || '') : '—') + '</td></tr>' +
      '<tr><th>Seção de frente</th><td>' + (r.secao ? E(r.secao.codigo) + ' · ' + E(r.secao.logradouro || '—') + ' · valor do m²: ' + (r.secao.valor_m2 == null ? 'sem valor' : 'R$ ' + this._n(r.secao.valor_m2)) : '—') + '</td></tr>' +
      '<tr><th>Amostras a até ' + this._n(r.raio_m, 0) + ' m</th><td>' + r.amostras.length + (r.mais_de_50 ? ' (as 50 mais próximas)' : '') + (v.n ? ' · validadas: ' + v.n + ', R$ ' + this._n(v.minimo) + ' a R$ ' + this._n(v.maximo) + '/m², média R$ ' + this._n(v.media) + '/m²' : ' · nenhuma validada') + '</td></tr></tbody></table>' +
      (r.amostras.length ? '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-obs"><thead><tr><th>Nº</th><th>Distância (m)</th><th>Tipo</th><th>Data</th><th>R$/m²</th><th>Situação</th><th></th></tr></thead><tbody>' +
        r.amostras.map(a => '<tr data-id="' + a.id + '"><td class="n">' + a.id + '</td><td class="n">' + this._n(a.dist_m, 1) + '</td><td>' + E(a.tipo) + '</td><td>' + E(a.data.split('-').reverse().join('/')) + '</td><td class="n">' + this._n(a.valor_unitario) +
          '</td><td><span class="pgv-sit" style="background:' + this.SIT[a.situacao][1] + '">' + this.SIT[a.situacao][0] + '</span></td><td><button class="cdt-b" data-oloc="' + a.id + '">🔍</button></td></tr>').join('') + '</tbody></table></div>' : '') +
      '<div class="cdt-cinza" style="font-size:12px">Consulta: nada foi gravado. Distâncias no plano UTM.</div></div>';
    this._msg('');
    if (el.querySelector('#pgv-obsficha')) el.querySelector('#pgv-obsficha').onclick = () => { this._ocultar(true); this._voltar('Lote ' + (l.cod_lote || l.id)); this._C().abrirLote(l.id); };
    if (el.querySelector('#pgv-obsviab')) el.querySelector('#pgv-obsviab').onclick = () => { this._ocultar(true); this._voltar('Viabilidade do lote ' + (l.cod_lote || l.id)); ViabilidadeCadastro.abrirConsulta(l.id); };
    if (el.querySelector('#pgv-obsav')) el.querySelector('#pgv-obsav').onclick = () => PgvAvaliacao.nova(ll);
    el.querySelectorAll('[data-oloc]').forEach(b => { b.onclick = () => { const a = r.amostras.find(x => x.id === +b.dataset.oloc); this._ocultar(true); this._voltar('Amostra nº ' + a.id); m.setView([a.lat, a.lon], 18); }; });
  },
  _formExcluir(tipo, id) {
    const el = document.getElementById('pgv-form'); if (!el) return;
    el.innerHTML = '<div class="pgv-caixa"><b>Excluir ' + (tipo === 'amostra' ? 'a amostra' : 'o polo') + ' nº ' + id + '</b><div class="cdt-nota">O registro sai das listas e dos cálculos, mas fica guardado com quem excluiu e o motivo.</div>' +
      '<div class="pgv-lin"><label>Motivo <input type="text" id="pgv-xmot" maxlength="300" style="width:300px"></label><button class="cdt-b cdt-pri" id="pgv-xok">Excluir</button><button class="cdt-b" id="pgv-xcancel">Cancelar</button></div></div>';
    el.querySelector('#pgv-xcancel').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-xok').onclick = async () => {
      try { await this._req('DELETE', '/' + tipo + '/' + id, { motivo: el.querySelector('#pgv-xmot').value.trim() }); el.innerHTML = '';
        if (tipo === 'amostra') { await this._listarAmostras(); } else { this._s.polos = (await this._req('GET', '/polos')).polos; this._camadaPolos(); this._abaPolos(); }
        this._msg((tipo === 'amostra' ? 'Amostra' : 'Polo') + ' nº ' + id + ' excluído(a).');
      } catch (e) { this._msg(e.message, true); }
    };
  },
  _csvAmostras() {
    const g = this._s.amostras; if (!g) return;
    const cars = []; g.features.forEach(x => Object.keys(x.properties.caracteristicas || {}).forEach(k => { if (!cars.includes(k)) cars.push(k); }));
    const lin = [['id', 'data', 'tipo', 'valor', 'area_m2', 'valor_unitario', 'situacao', 'fonte', 'observacao', 'longitude', 'latitude'].concat(cars)]
      .concat(g.features.map(x => { const p = x.properties; return [p.id, p.data, p.tipo, this._dec(p.valor), this._dec(p.area_m2), this._dec(p.valor_unitario), p.situacao, p.fonte || '', p.observacao || '', x.geometry.coordinates[0].toFixed(7), x.geometry.coordinates[1].toFixed(7)].concat(cars.map(k => (p.caracteristicas || {})[k] == null ? '' : p.caracteristicas[k])); }));
    this._baixar(lin, 'pgv_amostras_' + this._C()._ibge + '.csv');
  },
  _dec(v) { return v == null || !isFinite(v) ? '' : String(Math.round(v * 100) / 100).replace('.', ','); },
  _baixar(linhas, nome) {
    const q = v => { const t = v == null ? '' : String(v); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.map(l => l.map(q).join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })); a.download = nome;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  },

  /* ── polos ────────────────────────────────────────────────────────────── */
  _abaPolos() {
    const s = this._s, E = x => this.esc(x), el = document.getElementById('pgv-corpo');
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">O polo valorizante é o ponto de referência do cálculo (centro comercial, orla, praça…): a equação relaciona o valor do m² com a distância até ele. Os setores de cálculo são os setores do cadastro (Divisões e seções).</div>' +
      (s.adm ? '<div class="pgv-lin"><label>Nome <input type="text" id="pgv-pnome" maxlength="120" style="width:220px" placeholder="ex.: Praça central"></label><button class="cdt-b cdt-pri" id="pgv-pnovo">＋ Novo polo (clique no mapa)</button></div>' : '') + '</div>' +
      (s.polos.length ? '<table class="pgv-t"><thead><tr><th>Nº</th><th>Polo</th><th>Observação</th><th></th></tr></thead><tbody>' + s.polos.map(p => '<tr><td class="n">' + p.id + '</td><td>' + E(p.nome) + '</td><td>' + E(p.observacao || '') + '</td><td><button class="cdt-b" data-ploc="' + p.id + '">🔍</button>' +
        (s.adm ? ' <button class="cdt-b" data-pex="' + p.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum polo cadastrado.</div>') + '<div id="pgv-form"></div>';
    if (el.querySelector('#pgv-pnovo')) el.querySelector('#pgv-pnovo').onclick = () => {
      const nome = el.querySelector('#pgv-pnome').value.trim(); if (!nome) return this._msg('Informe o nome do polo antes de clicar no mapa.', true);
      this._clique('Clique no mapa onde fica o polo “' + nome + '”.', async ll => {
        try { await this._req('POST', '/polos', { nome, lon: ll.lng, lat: ll.lat }); s.polos = (await this._req('GET', '/polos')).polos; this._camadaPolos(); this._abaPolos(); this._msg('Polo “' + nome + '” gravado.'); }
        catch (e) { this._msg(e.message, true); }
      });
    };
    el.querySelectorAll('[data-ploc]').forEach(b => { b.onclick = () => { const p = s.polos.find(x => x.id === +b.dataset.ploc); this._ocultar(true); this._voltar('Polo ' + p.nome); this._m().setView([p.lat, p.lon], 17); }; });
    el.querySelectorAll('[data-pex]').forEach(b => { b.onclick = () => this._formExcluir('polo', +b.dataset.pex); });
  },

  /* ── camadas no mapa e clique ────────────────────────────────────────── */
  _camadaAmostras(g) {
    const m = this._m(); if (!m) return;
    if (this._lAm) m.removeLayer(this._lAm);
    this._lAm = L.geoJSON(g, { pointToLayer: (f, ll) => L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="pgv-mk" style="background:' + this.SIT[f.properties.situacao][1] + '"></div>', iconSize: [12, 12] }) }),
      onEachFeature: (f, l) => { const p = f.properties; l.bindTooltip('Amostra nº ' + p.id + ' · ' + this.esc(p.tipo) + ' · R$ ' + this._n(p.valor_unitario) + '/m² · ' + this.SIT[p.situacao][0]); } }).addTo(m);
  },
  _camadaPolos() {
    const m = this._m(); if (!m || !this._s) return;
    if (this._lPolo) m.removeLayer(this._lPolo);
    this._lPolo = L.layerGroup(this._s.polos.map(p => L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<div class="pgv-polo">★</div>', iconSize: [20, 20] }) }).bindTooltip('Polo valorizante: ' + this.esc(p.nome)))).addTo(m);
  },
  _clique(dica, feito) {
    const C = this._C(), m = this._m(); this._fimClique();
    this._ocultar(true); C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const b = document.createElement('div'); b.id = 'pgv-clique'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>' + this.esc(dica) + '</b> <button class="cdt-b" id="pgv-clique-x">Cancelar</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    this._onClique = e => { const ll = e.latlng; this._fimClique(); setTimeout(() => m.closePopup(), 0); this._ocultar(false); feito(ll); };
    m.once('click', this._onClique);
    b.querySelector('#pgv-clique-x').onclick = () => { this._fimClique(); this._ocultar(false); };
  },
  _fimClique() {
    const C = this._C(), m = this._m(); if (this._onClique && m) m.off('click', this._onClique); this._onClique = null;
    if (C) C._captura = null; if (m) m.getContainer().style.cursor = '';
    const b = document.getElementById('pgv-clique'); if (b) b.remove(); const v = document.getElementById('pgv-volta'); if (v) v.remove();
  },
  _voltar(titulo) {
    const b = document.createElement('div'); b.id = 'pgv-volta'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>' + this.esc(titulo) + '</b> <button class="cdt-b" id="pgv-volta-b">Voltar à planta de valores</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('#pgv-volta-b').onclick = () => { b.remove(); this._ocultar(false); };
  },

  /* ── cálculo ──────────────────────────────────────────────────────────── */
  async _abaCalculo() {
    const s = this._s, c = s.calc, E = x => this.esc(x), el = document.getElementById('pgv-corpo');
    if (!s.setores) { try { s.setores = (await this._cad('GET', '/entidades/setores?por=200')).itens; } catch (_) { s.setores = []; } }
    if (!s.homs) { try { s.homs = (await this._req('GET', '/homogeneizacoes')).itens; } catch (_) { s.homs = null; } }
    if (c.polo_id == null && s.polos.length) c.polo_id = s.polos[0].id;
    const homs = s.homs || [], hsel = c.hom || '', homF = c.hom_formula != null ? c.hom_formula : ((homs.find(h => String(h.id) === hsel) || {}).formula || '');
    el.innerHTML = '<div class="pgv-caixa">' + (s.polos.length ? '' : '<div class="cdt-aviso">Cadastre antes um polo valorizante (aba Polos).</div>') +
      '<div class="pgv-lin"><label>Polo <select id="pgv-cpolo">' + s.polos.map(p => '<option value="' + p.id + '"' + (c.polo_id === p.id ? ' selected' : '') + '>' + E(p.nome) + '</option>').join('') + '</select></label>' +
      '<label>Setor <select id="pgv-csetor"><option value="">todo o município</option>' + s.setores.map(x => '<option value="' + x.id + '"' + (c.setor_id === x.id ? ' selected' : '') + '>' + E((x.codigo ? x.codigo + ' — ' : '') + (x.nome || '')) + '</option>').join('') + '</select></label>' +
      '<label><input type="checkbox" id="pgv-cso"' + (c.so_no_setor ? ' checked' : '') + '> só amostras dentro do setor</label></div>' +
      '<div class="pgv-lin"><label><input type="radio" name="pgv-forma" value="linear"' + (c.forma === 'linear' ? ' checked' : '') + '> linear: V = a + b × d</label><label><input type="radio" name="pgv-forma" value="logaritmica"' + (c.forma === 'logaritmica' ? ' checked' : '') + '> logarítmica: V = a + b × ln(d)</label>' +
      '<label>Espúria se |resíduo padronizado| > <input type="number" id="pgv-cz" min="0.5" max="10" step="0.1" style="width:60px" value="' + E(c.limite_z) + '"></label></div>' +
      '<div class="pgv-lin"><span>Amostras:</span>' + Object.keys(this.SIT).map(k => '<label><input type="checkbox" data-csit="' + k + '"' + (c.situacoes.includes(k) ? ' checked' : '') + '> ' + this.SIT[k][0].toLowerCase() + 's</label>').join('') +
      '<label>de <input type="date" id="pgv-cde" value="' + E(c.de || '') + '"></label><label>até <input type="date" id="pgv-cate" value="' + E(c.ate || '') + '"></label><label>tipo <input type="text" id="pgv-ctipo" list="pgv-tipos" style="width:110px" value="' + E(c.tipo || '') + '"></label>' +
      this._listaTipos() + '</div>' + this._maisFiltros('pgv-c-', c) +
      (s.homs ? '<div class="pgv-lin"><label>Homogeneização <select id="pgv-chom"><option value="">sem homogeneização</option>' + homs.map(h => '<option value="' + h.id + '"' + (hsel === String(h.id) ? ' selected' : '') + '>' + E(h.nome) + '</option>').join('') +
        '<option value="_tipo"' + (hsel === '_tipo' ? ' selected' : '') + '>por tipo de imóvel (a fórmula de cada tipo)</option>' +
        '<option value="_"' + (hsel === '_' ? ' selected' : '') + '>fórmula só neste cálculo</option></select></label><label id="pgv-chaltl"' + (hsel && hsel !== '_' ? '' : ' style="display:none"') + '><input type="checkbox" id="pgv-chalt"' + (c.hom_alt ? ' checked' : '') + '> mudar a fórmula só neste cálculo</label></div>' +
        '<div id="pgv-cformw"' + (hsel === '_' || (hsel && c.hom_alt) ? '' : ' style="display:none"') + '><textarea id="pgv-cform" rows="2" maxlength="1000" style="width:100%;font:13px ui-monospace,Consolas,monospace" placeholder="ex.: vu × (p_testada ÷ testada)^0,25">' + E(homF) + '</textarea></div>' : '') +
      '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-calc"' + (s.polos.length ? '' : ' disabled') + '>Calcular</button><button class="cdt-b" id="pgv-mods">Cálculos salvos</button></div></div><div id="pgv-res"></div>';
    const hs = el.querySelector('#pgv-chom');
    if (hs) {
      const mostra = () => { const v = hs.value, alt = el.querySelector('#pgv-chalt').checked; el.querySelector('#pgv-chaltl').style.display = v && v !== '_' && v !== '_tipo' ? '' : 'none'; el.querySelector('#pgv-cformw').style.display = v === '_' || (v && alt) ? '' : 'none'; };
      hs.onchange = () => { c.hom_extra = null; const h = homs.find(x => String(x.id) === hs.value); el.querySelector('#pgv-cform').value = h ? h.formula : ''; el.querySelector('#pgv-chalt').checked = false; mostra(); };
      el.querySelector('#pgv-chalt').onchange = mostra;
    }
    el.querySelector('#pgv-calc').onclick = () => { c.descartar = []; this.calcular(); };
    el.querySelector('#pgv-mods').onclick = () => this._modelos();
    if (s.res && s.res._chave === JSON.stringify(this._corpo())) this._mostrar(s.res);
  },
  _lerCalc() {
    const s = this._s, c = s.calc, q = id => document.getElementById(id); if (!q('pgv-cpolo')) return;
    c.polo_id = q('pgv-cpolo').value ? +q('pgv-cpolo').value : null; c.setor_id = q('pgv-csetor').value ? +q('pgv-csetor').value : null; c.so_no_setor = q('pgv-cso').checked;
    c.forma = (document.querySelector('input[name=pgv-forma]:checked') || {}).value || 'linear'; c.limite_z = q('pgv-cz').value;
    c.situacoes = [...document.querySelectorAll('[data-csit]')].filter(i => i.checked).map(i => i.dataset.csit); c.de = q('pgv-cde').value; c.ate = q('pgv-cate').value; c.tipo = q('pgv-ctipo').value.trim();
    if (q('pgv-chom')) { c.hom = q('pgv-chom').value; c.hom_alt = q('pgv-chalt').checked; c.hom_formula = q('pgv-cform').value; }
    this._lerMais('pgv-c-', c);
  },
  /** fórmula da homogeneização em texto; por tipo de imóvel, a de cada tipo */
  _homTexto(h) {
    if (!h) return '';
    if (!h.por_tipo) return h.formula || '';
    const l = (h.formulas || []).map(f => f.nome + ' (' + (f.tipos || []).join(', ') + '): ' + f.formula);
    if (h.padrao) l.push('demais tipos — ' + h.padrao.nome + ': ' + h.padrao.formula);
    return l.join(' | ') || 'nenhuma fórmula ligada a tipo de imóvel';
  },
  /** homogeneização pedida: a salva, a salva com a fórmula trocada, ou só uma fórmula (com as tabelas de um cálculo salvo, se houver) */
  _homCorpo() {
    const c = this._s.calc; if (!c.hom) return undefined;
    if (c.hom === '_tipo') return { por_tipo: true };
    if (c.hom === '_') return String(c.hom_formula || '').trim() ? Object.assign({ formula: c.hom_formula }, c.hom_extra || {}) : undefined;
    return c.hom_alt && String(c.hom_formula || '').trim() ? { id: +c.hom, formula: c.hom_formula } : { id: +c.hom };
  },
  _corpo() {
    const c = this._s.calc;
    return { polo_id: c.polo_id, setor_id: c.setor_id, forma: c.forma, limite_z: c.limite_z, descartar: c.descartar, homogeneizacao: this._homCorpo(),
             filtros: { situacoes: c.situacoes, de: c.de || undefined, ate: c.ate || undefined, tipos: c.tipo ? [c.tipo] : undefined, so_no_setor: !!c.so_no_setor,
                        cad_de: c.cad_de || undefined, cad_ate: c.cad_ate || undefined, valor_min: c.valor_min || undefined, valor_max: c.valor_max || undefined,
                        area_min: c.area_min || undefined, area_max: c.area_max || undefined,
                        caracteristicas: c.car_nome ? [{ nome: c.car_nome, igual: c.car_igual || undefined, de: c.car_de || undefined, ate: c.car_ate || undefined }] : undefined } };
  },
  async calcular() {
    this._lerCalc(); const s = this._s, corpo = this._corpo();
    if (!corpo.polo_id) return this._msg('Escolha o polo valorizante.', true);
    if (!corpo.filtros.situacoes.length) return this._msg('Marque pelo menos uma situação de amostra.', true);
    this._msg('Calculando…');
    try { const r = await this._req('POST', '/calcular', corpo); r._chave = JSON.stringify(corpo); s.res = r; this._msg(''); this._mostrar(r); }
    catch (e) { this._msg('Cálculo: ' + e.message, true); }
  },
  _mostrar(r) {
    const s = this._s, E = x => this.esc(x), el = document.getElementById('pgv-res'); if (!el) return;
    const m = r.modelo, fs = r.faces, com = fs.filter(f => f.valor != null), vs = com.map(f => f.valor);
    const extrap = fs.filter(f => f.valor != null && f.aviso).length, h = r.homogeneizacao;
    const motivos = h ? [...new Set(r.amostras.filter(a => a.erro_homogeneizacao).map(a => a.erro_homogeneizacao))] : [];
    el.innerHTML = (h ? '<div class="pgv-caixa" id="pgv-hom"><b>Homogeneização: ' + E(h.nome) + '</b><div class="pgv-eq" style="font-weight:400">' + E(this._homTexto(h)) + '</div><div>' + h.homogeneizadas + ' amostra(s) homogeneizada(s)' +
        (h.com_erro ? ' · <span class="pgv-esp">' + h.com_erro + ' fora do cálculo</span>: ' + E(motivos.slice(0, 5).join('; ')) + (motivos.length > 5 ? '…' : '') : '') + ' · a equação usa o valor do m² homogeneizado</div></div>' : '') +
      (m ? '<div class="pgv-caixa" id="pgv-eq"><div class="pgv-eq">' + E(m.equacao) + '</div><div>d = distância ao polo “' + E(r.polo.nome) + '” (m) · V = valor do m² (R$) · ' +
        'R² = ' + this._n(m.r2, 4) + ' · r = ' + this._n(m.r, 4) + ' · erro padrão = ' + this._n(m.s, 2) + ' · ' + m.n + ' amostras usadas, de ' + this._n(m.x_min, 0) + ' a ' + this._n(m.x_max, 0) + ' m do polo' +
        (r.espurias.length ? ' · <span class="pgv-esp">' + r.espurias.length + ' espúria(s) acima do limite: descarte e recalcule, ou mantenha</span>' : '') + '</div>' + this._grafico(r) + '</div>'
      : '<div class="cdt-aviso">' + E(r.aviso) + '</div>') +
      '<div class="pgv-caixa"><b>Amostras (' + r.amostras.length + ')</b> <span class="cdt-cinza">desmarque para descartar; o cálculo é refeito na hora</span><div class="pgv-rol"><table class="pgv-t" id="pgv-tab-calc"><thead><tr><th>Usar</th><th>Nº</th><th>Tipo</th><th>Data</th><th>Distância (m)</th><th>R$/m²</th>' + (h ? '<th>R$/m² homog.</th>' : '') + '<th>Previsto</th><th>Resíduo padr.</th><th></th></tr></thead><tbody>' +
      r.amostras.map(a => '<tr data-id="' + a.id + '"><td><input type="checkbox" data-usar="' + a.id + '"' + (a.descartada || a.fora ? '' : ' checked') + (a.fora ? ' disabled' : '') + '></td><td class="n">' + a.id + '</td><td>' + E(a.tipo) + '</td><td>' + E(a.data.split('-').reverse().join('/')) + '</td><td class="n">' + this._n(a.dist, 1) +
        '</td><td class="n">' + this._n(a.valor_unitario) + '</td>' + (h ? '<td class="n">' + this._n(a.valor_homogeneizado) + '</td>' : '') + '<td class="n">' + this._n(a.previsto) + '</td><td class="n">' + this._n(a.z, 2) + '</td><td>' +
        (a.fora ? '<span class="cdt-cinza">fora: ' + E(a.erro_homogeneizacao || '') + '</span>' : a.espuria ? '<span class="pgv-esp">⚠ espúria</span>' : a.descartada ? '<span class="cdt-cinza">descartada</span>' : '') + '</td></tr>').join('') +
      '</tbody></table></div></div>' +
      (r.secoes_habilitadas ? '<div class="pgv-caixa"><b>Seções (faces de quadra)' + (r.setor ? ' do setor ' + E(r.setor.nome || r.setor.codigo) : ' do município') + ': ' + fs.length + '</b>' +
        (fs.length ? ' · com valor: ' + com.length + (vs.length ? ' (R$ ' + this._n(Math.min(...vs)) + ' a R$ ' + this._n(Math.max(...vs)) + '/m²)' : '') + (extrap ? ' · ' + extrap + ' por extrapolação' : '') + (fs.length - com.length ? ' · ' + (fs.length - com.length) + ' sem valor' : '') : '') +
        (fs.length ? '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-faces"><thead><tr><th>Seção</th><th>Logradouro</th><th>Distância (m)</th><th>Valor atual</th><th>Valor calculado</th><th>Aviso</th></tr></thead><tbody>' +
          fs.slice(0, 300).map(f => '<tr><td>' + E(f.codigo) + '</td><td>' + E(f.logradouro || '—') + '</td><td class="n">' + this._n(f.dist_m, 1) + '</td><td class="n">' + this._n(f.valor_atual) + '</td><td class="n"><b>' + this._n(f.valor) + '</b></td><td class="cdt-cinza">' + E(f.aviso || '') + '</td></tr>').join('') +
          '</tbody></table></div>' + (fs.length > 300 ? '<div class="cdt-nota">Mostradas 300 de ' + fs.length + '; todas estão no CSV e no relatório.</div>' : '') : '<div class="cdt-nota">Nenhuma seção cadastrada' + (r.setor ? ' neste setor' : '') + '. Use “Divisões e seções → Propor seções nesta área”.</div>') +
        '<div class="pgv-lin"><button class="cdt-b" id="pgv-mapa"' + (com.length ? '' : ' disabled') + '>🗺 Faces no mapa</button><button class="cdt-b" id="pgv-csv-f"' + (fs.length ? '' : ' disabled') + '>⬇ CSV</button><button class="cdt-b" id="pgv-imp"' + (m ? '' : ' disabled') + '>🖨 Relatório (PDF)</button></div>' +
        (s.adm && m ? '<div class="pgv-caixa" style="background:#f8faf9"><b>Salvar e aplicar (administrador)</b><div class="pgv-lin"><label>Nome do cálculo <input type="text" id="pgv-mnome" maxlength="120" style="width:220px" placeholder="ex.: PGV 2027 — setor central"></label>' +
          '<button class="cdt-b" id="pgv-salvar">💾 Salvar cálculo</button></div><div class="pgv-lin"><label><input type="checkbox" id="pgv-extrap"> aplicar também as extrapoladas</label><label>Motivo <input type="text" id="pgv-mot" maxlength="300" style="width:260px" placeholder="obrigatório para aplicar"></label>' +
          '<button class="cdt-b cdt-pri" id="pgv-aplicar"' + (com.length ? '' : ' disabled') + '>Salvar e aplicar o valor às seções</button></div><div id="pgv-apl"></div></div>' : '') + '</div>'
      : '<div class="cdt-nota">As seções (faces de quadra) ainda não foram habilitadas neste ambiente.</div>');
    el.querySelectorAll('[data-usar]').forEach(i => { i.onchange = () => { const c = s.calc, id = +i.dataset.usar; c.descartar = i.checked ? c.descartar.filter(x => x !== id) : c.descartar.concat([id]); this.calcular(); }; });
    const q = id => el.querySelector('#' + id);
    if (q('pgv-mapa')) q('pgv-mapa').onclick = () => this._facesNoMapa(r);
    if (q('pgv-csv-f')) q('pgv-csv-f').onclick = () => this._csvFaces(r);
    if (q('pgv-imp')) q('pgv-imp').onclick = () => this._relatorio(r);
    if (q('pgv-salvar')) q('pgv-salvar').onclick = () => this._salvar(r, false);
    if (q('pgv-aplicar')) q('pgv-aplicar').onclick = () => this._salvar(r, true);
  },
  /** gráfico de dispersão (distância × R$/m²) com a linha de tendência; um eixo por grandeza */
  _grafico(r, larg = 640, alt = 280) {
    const yv = a => (a.valor_calculo != null ? a.valor_calculo : a.fora ? null : a.valor_unitario);
    const m = r.modelo, as = r.amostras.filter(a => isFinite(a.dist) && yv(a) != null && isFinite(yv(a))).map(a => Object.assign({}, a, { valor_unitario: yv(a) })); if (!as.length) return '';
    const pad = { e: 64, d: 16, t: 12, b: 40 }, W = larg - pad.e - pad.d, H = alt - pad.t - pad.b;
    const xs = as.map(a => a.dist), ys = as.map(a => a.valor_unitario).concat(m ? [m.a + m.b * (m.forma === 'logaritmica' ? Math.log(Math.max(1, Math.min(...xs))) : Math.min(...xs))] : []);
    const x0 = 0, x1 = Math.max(...xs) * 1.05 || 1, y0 = Math.min(0, Math.min(...ys)), y1 = Math.max(...ys) * 1.08 || 1;
    const X = x => pad.e + (x - x0) / (x1 - x0) * W, Y = y => pad.t + H - (y - y0) / (y1 - y0) * H;
    const ticks = (a, b, n) => { const st = Math.pow(10, Math.floor(Math.log10((b - a) / n))), k = [1, 2, 5, 10].find(f => (b - a) / (st * f) <= n) * st; const o = []; for (let v = Math.ceil(a / k) * k; v <= b; v += k) o.push(v); return o; };
    let svg = '<svg viewBox="0 0 ' + larg + ' ' + alt + '" width="100%" style="max-width:' + larg + 'px;font:11px system-ui" role="img" aria-label="Gráfico: valor do m² das amostras pela distância ao polo, com a linha de tendência">';
    ticks(y0, y1, 5).forEach(v => { svg += '<line x1="' + pad.e + '" x2="' + (pad.e + W) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#e3e7e5"/><text x="' + (pad.e - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" fill="#555">' + this._n(v, 0) + '</text>'; });
    ticks(x0, x1, 6).forEach(v => { svg += '<text x="' + X(v) + '" y="' + (pad.t + H + 16) + '" text-anchor="middle" fill="#555">' + this._n(v, 0) + '</text>'; });
    svg += '<line x1="' + pad.e + '" x2="' + (pad.e + W) + '" y1="' + (pad.t + H) + '" y2="' + (pad.t + H) + '" stroke="#888"/><text x="' + (pad.e + W / 2) + '" y="' + (alt - 4) + '" text-anchor="middle" fill="#333">distância ao polo (m)</text>' +
      '<text transform="translate(12 ' + (pad.t + H / 2) + ') rotate(-90)" text-anchor="middle" fill="#333">' + (r.homogeneizacao ? 'R$/m² homogeneizado' : 'R$/m²') + '</text>';
    if (m) { const pts = []; for (let i = 0; i <= 60; i++) { const x = Math.max(1, x0 + (x1 - x0) * i / 60), y = m.a + m.b * (m.forma === 'logaritmica' ? Math.log(x) : x); if (y >= y0 && y <= y1) pts.push(X(x).toFixed(1) + ',' + Y(y).toFixed(1)); } svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#1d2a24" stroke-width="2"/>'; }
    as.forEach(a => {
      const t = '<title>Amostra nº ' + a.id + ' — ' + this._n(a.dist, 0) + ' m, R$ ' + this._n(a.valor_unitario) + '/m²' + (a.z != null ? ', resíduo padronizado ' + this._n(a.z, 2) : '') + (a.espuria ? ' (espúria)' : a.descartada ? ' (descartada)' : '') + '</title>';
      if (a.descartada) svg += '<circle cx="' + X(a.dist) + '" cy="' + Y(a.valor_unitario) + '" r="5" fill="#fff" stroke="#8a8f8d" stroke-width="1.5">' + t + '</circle>';
      else if (a.espuria) svg += '<path d="M' + X(a.dist) + ' ' + (Y(a.valor_unitario) - 6) + 'l6 10h-12z" fill="#d63a3a" stroke="#fff" stroke-width="1">' + t + '</path>';
      else svg += '<circle cx="' + X(a.dist) + '" cy="' + Y(a.valor_unitario) + '" r="5" fill="#257de0" stroke="#fff" stroke-width="1.5">' + t + '</circle>';
    });
    svg += '</svg>';
    return '<div class="pgv-leg"><span><i style="background:#257de0"></i>amostra usada</span><span><i style="background:#d63a3a;border-radius:0"></i>▲ espúria</span><span><i style="background:#fff;border:1.5px solid #8a8f8d"></i>descartada</span><span>━ linha de tendência</span></div>' + svg;
  },
  _facesNoMapa(r) {
    const m = this._m(), com = r.faces.filter(f => f.valor != null); if (!m || !com.length) return;
    if (this._lFaces) m.removeLayer(this._lFaces);
    const vs = com.map(f => f.valor).sort((a, b) => a - b), q = k => vs[Math.min(vs.length - 1, Math.floor(k * vs.length / 5))];
    const cortes = [1, 2, 3, 4].map(q), classe = v => cortes.filter(c => v >= c).length;
    this._lFaces = L.geoJSON({ type: 'FeatureCollection', features: com.map(f => ({ type: 'Feature', properties: { codigo: f.codigo, valor: f.valor, aviso: f.aviso }, geometry: f.geometry })) },
      { style: f => ({ color: this.CLASSES[classe(f.properties.valor)], weight: 6, opacity: 0.95, dashArray: f.properties.aviso ? '6 4' : null }),
        onEachFeature: (f, l) => l.bindTooltip('Seção ' + this.esc(f.properties.codigo) + ': R$ ' + this._n(f.properties.valor) + '/m²' + (f.properties.aviso ? ' (extrapolação)' : '')) }).addTo(m);
    try { m.fitBounds(this._lFaces.getBounds(), { maxZoom: 18, padding: [40, 40] }); } catch (_) {}
    this._ocultar(true);
    const lim = [vs[0]].concat(cortes, [vs[vs.length - 1]]);
    const b = document.createElement('div'); b.id = 'pgv-volta'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px;max-width:330px';
    b.innerHTML = '<b>Valor do m² das seções (R$)</b><div style="font-size:12px;margin:4px 0">' + this.CLASSES.map((c, k) => '<div><i style="display:inline-block;width:22px;height:6px;background:' + c + ';margin-right:6px;vertical-align:middle"></i>' + this._n(lim[k], 0) + ' a ' + this._n(lim[k + 1], 0) + '</div>').join('') +
      '<div class="cdt-cinza">tracejada: extrapolação</div></div><button class="cdt-b" id="pgv-volta-b">Voltar à planta de valores</button> <button class="cdt-b" id="pgv-tira">Tirar do mapa</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('#pgv-volta-b').onclick = () => { b.remove(); this._ocultar(false); };
    b.querySelector('#pgv-tira').onclick = () => { if (this._lFaces) m.removeLayer(this._lFaces); this._lFaces = null; b.remove(); this._ocultar(false); };
  },
  _csvFaces(r) {
    const m = r.modelo;
    const lin = [['secao', 'logradouro', 'quadra', 'distancia_ao_polo_m', 'valor_atual_m2', 'valor_calculado_m2', 'aviso']].concat(r.faces.map(f => [f.codigo, f.logradouro || '', f.quadra || '', this._dec(f.dist_m), this._dec(f.valor_atual), this._dec(f.valor), f.aviso || '']));
    if (m) lin.push(['# ' + m.equacao + ' · R² ' + String(Math.round(m.r2 * 1e4) / 1e4).replace('.', ',') + ' · n ' + m.n + ' · polo ' + r.polo.nome + (r.setor ? ' · setor ' + (r.setor.nome || r.setor.codigo) : '') + (r.homogeneizacao ? ' · homogeneização ' + r.homogeneizacao.nome + ': ' + this._homTexto(r.homogeneizacao) : '')]);
    this._baixar(lin, 'pgv_faces_' + this._C()._ibge + '.csv');
  },
  _relatorio(r) {
    const C = this._C(), E = x => this.esc(x), m = r.modelo; if (!m) return;
    const usadas = r.amostras.filter(a => !a.descartada), desc = r.amostras.filter(a => a.descartada);
    const html = '<div class="doc"><h1>PLANTA GENÉRICA DE VALORES — VALOR DO M² DAS FACES DE QUADRA</h1>' +
      '<h2>Modelo</h2><table><tr><th>Polo valorizante</th><td>' + E(r.polo.nome) + '</td></tr><tr><th>Setor</th><td>' + E(r.setor ? (r.setor.codigo ? r.setor.codigo + ' — ' : '') + (r.setor.nome || '') : 'todo o município') + '</td></tr>' +
      '<tr><th>Equação</th><td><b>' + E(m.equacao) + '</b> (d em metros; V em R$/m²)</td></tr><tr><th>Ajuste</th><td>R² = ' + this._n(m.r2, 4) + ' · r = ' + this._n(m.r, 4) + ' · erro padrão = ' + this._n(m.s, 2) + ' · ' + m.n + ' amostras usadas · distâncias de ' + this._n(m.x_min, 0) + ' a ' + this._n(m.x_max, 0) + ' m</td></tr>' +
      '<tr><th>Amostras</th><td>situações: ' + E(r.filtros.situacoes.join(', ')) + (r.filtros.de ? ' · desde ' + E(r.filtros.de) : '') + (r.filtros.ate ? ' · até ' + E(r.filtros.ate) : '') + ' · espúria se |resíduo padronizado| > ' + this._n(r.limite_z, 1) + ' · ' + desc.length + ' descartada(s)</td></tr>' +
      (r.homogeneizacao ? '<tr><th>Homogeneização</th><td>' + E(r.homogeneizacao.nome) + ': ' + E(this._homTexto(r.homogeneizacao)) + (Object.keys(r.homogeneizacao.paradigma || {}).length ? ' · lote paradigma: ' + E(Object.keys(r.homogeneizacao.paradigma).map(k => k + ' ' + r.homogeneizacao.paradigma[k]).join(', ')) : '') +
        ' · ' + r.homogeneizacao.homogeneizadas + ' homogeneizada(s), ' + r.homogeneizacao.com_erro + ' fora do cálculo</td></tr>' : '') + '</table>' +
      this._grafico(r, 640, 260) +
      '<h2>Amostras</h2><table><tr><th>Nº</th><th>Tipo</th><th>Data</th><th>Distância (m)</th><th>R$/m²</th>' + (r.homogeneizacao ? '<th>R$/m² homog.</th>' : '') + '<th>Previsto</th><th>Resíduo padr.</th><th>Situação no cálculo</th></tr>' +
      r.amostras.map(a => '<tr><td>' + a.id + '</td><td>' + E(a.tipo) + '</td><td>' + E(a.data.split('-').reverse().join('/')) + '</td><td>' + this._n(a.dist, 1) + '</td><td>' + this._n(a.valor_unitario) + '</td>' + (r.homogeneizacao ? '<td>' + this._n(a.valor_homogeneizado) + '</td>' : '') + '<td>' + this._n(a.previsto) + '</td><td>' + this._n(a.z, 2) + '</td><td>' +
        (a.fora ? 'fora: ' + E(a.erro_homogeneizacao || '') : a.descartada ? 'descartada' : a.espuria ? 'usada (espúria)' : 'usada') + '</td></tr>').join('') + '</table>' +
      '<h2>Valor das seções (faces de quadra)</h2><table><tr><th>Seção</th><th>Logradouro</th><th>Distância ao polo (m)</th><th>Valor do m² (R$)</th><th>Observação</th></tr>' +
      r.faces.map(f => '<tr><td>' + E(f.codigo) + '</td><td>' + E(f.logradouro || '—') + '</td><td>' + this._n(f.dist_m, 1) + '</td><td><b>' + this._n(f.valor) + '</b></td><td>' + E(f.aviso || '') + '</td></tr>').join('') + '</table>' +
      '<p style="font-size:10.5px;color:#444;margin-top:10px">Cálculo por mínimos quadrados com as amostras cadastradas no SGA' + (r.homogeneizacao ? ', homogeneizadas pela fórmula acima (fatores e paradigma informados pelo administrador)' : ', sem homogeneização') + '. Distâncias medidas no plano UTM (SIRGAS 2000, EPSG:' + r.epsg + '), da amostra e do ponto da linha de cada seção até o polo. ' + usadas.length + ' amostra(s) listada(s). Emitido em ' + new Date().toLocaleString('pt-BR') + '.</p></div>';
    const antigo = document.getElementById('cad-print'); if (antigo) antigo.remove();
    const fr = document.createElement('iframe'); fr.id = 'cad-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr);
    const doc = fr.contentWindow.document; doc.open();
    doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Planta de valores — ' + E(r.polo.nome) + '</title><style>@page{size:A4;margin:14mm 13mm}body{margin:0}' + C._cssDoc() + '.pgv-leg{display:flex;gap:12px;font-size:11px}.pgv-leg i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:3px}</style></head><body>' + html + '</body></html>');
    doc.close(); this._ultimoRelatorio = html;
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
  },
  async _salvar(r, aplicar) {
    const s = this._s, el = document.getElementById('pgv-apl'), nome = (document.getElementById('pgv-mnome').value || '').trim();
    if (!nome) return this._msg('Informe o nome do cálculo.', true);
    const extrap = document.getElementById('pgv-extrap').checked, motivo = (document.getElementById('pgv-mot').value || '').trim();
    const faces = r.faces.filter(f => f.valor != null && (extrap || !f.aviso));
    if (aplicar) {
      if (motivo.length < 5) return this._msg('Informe o motivo para aplicar (pelo menos 5 caracteres).', true);
      if (!faces.length) return this._msg('Nenhuma seção com valor para aplicar.', true);
      if (!window.confirm('Gravar o valor do m² em ' + faces.length + ' seção(ões)? Fica no histórico e pode ser desfeito por aqui.')) return;
    }
    try {
      this._msg('Salvando o cálculo…');
      const mod = await this._req('POST', '/modelos', Object.assign(this._corpo(), { nome }));
      if (!aplicar) { this._msg('Cálculo “' + nome + '” salvo (nº ' + mod.id + ').'); return; }
      this._msg('Gravando nas seções…');
      let grupo = null, gravadas = 0, iguais = 0, outras = 0;
      for (let k = 0; k < faces.length; k += this.LOTE_APLICAR) {
        const parte = faces.slice(k, k + this.LOTE_APLICAR);
        const g = await this._cad('POST', '/mesclagem/gravar', { camada: 'secoes', chave_banco: 'id', mascara: {}, modo: 'incremental', destinos: ['valor_m2'], linhas: parte.map(f => [String(f.id), String(f.valor)]), motivo, grupo });
        grupo = g.grupo; gravadas += g.gravadas.length; iguais += g.iguais.length; outras += g.alteradas_no_meio.length + g.recusadas.length + g.sem_par.length + g.repetidas.length + g.sem_chave.length;
      }
      if (grupo && gravadas) await this._req('POST', '/modelo/' + mod.id + '/aplicado', { grupo });
      s.aplicacao = { grupo, gravadas, modelo: mod.id };
      el.innerHTML = '<div class="cdt-ok" id="pgv-aplicado">Cálculo “' + this.esc(nome) + '” salvo (nº ' + mod.id + ') e aplicado: ' + this._n(gravadas, 0) + ' seção(ões) com o valor do m² gravado' + (iguais ? '; ' + this._n(iguais, 0) + ' já tinham este valor' : '') + (outras ? '; ' + this._n(outras, 0) + ' não gravada(s) (excluídas ou alteradas por outra pessoa enquanto se aplicava: calcule de novo)' : '') + '.</div>' +
        (gravadas ? '<div class="pgv-lin"><label>Motivo <input type="text" id="pgv-dmot" maxlength="300" style="width:260px"></label><button class="cdt-b" id="pgv-desf">↩ Desfazer a aplicação</button></div>' : '');
      this._msg('');
      if (el.querySelector('#pgv-desf')) el.querySelector('#pgv-desf').onclick = async () => {
        const mot = (el.querySelector('#pgv-dmot').value || '').trim(); if (mot.length < 5) return this._msg('Informe o motivo para desfazer (pelo menos 5 caracteres).', true);
        try { const u = await this._cad('POST', '/mesclagem/desfazer', { camada: 'secoes', grupo, motivo: mot });
          el.innerHTML = '<div class="cdt-ok" id="pgv-desfeito">Aplicação desfeita: ' + this._n(u.desfeitas, 0) + ' seção(ões) voltaram ao valor anterior' + (u.mexidas_depois ? '; ' + this._n(u.mexidas_depois, 0) + ' ficaram porque foram alteradas depois' : '') + '.</div>'; this._msg(''); }
        catch (e) { this._msg('Desfazer: ' + e.message, true); }
      };
      if (window.TerritoriosCadastro) TerritoriosCadastro.recarregar('secoes');
    } catch (e) { this._msg(e.message, true); }
  },
  async _modelos() {
    const s = this._s, E = x => this.esc(x), el = document.getElementById('pgv-res'); if (!el) return;
    try {
      const ms = (await this._req('GET', '/modelos')).modelos;
      el.innerHTML = '<div class="pgv-caixa"><b>Cálculos salvos</b>' + (ms.length ? '<table class="pgv-t" id="pgv-tab-mod"><thead><tr><th>Nº</th><th>Nome</th><th>Equação</th><th>R²</th><th>Seções</th><th>Aplicado</th><th>Salvo em</th><th></th></tr></thead><tbody>' +
        ms.map(x => '<tr><td class="n">' + x.id + '</td><td>' + E(x.nome) + '</td><td>' + E((x.forma === 'logaritmica' ? 'log · ' : 'linear · ') + 'a ' + this._n(x.parametros.a, 2) + ', b ' + this._n(x.parametros.b, 4)) + '</td><td class="n">' + this._n(x.parametros.r2, 4) + '</td><td class="n">' + ((x.resumo_faces || {}).com_valor || 0) + '</td><td>' +
          (x.aplicado_em ? new Date(x.aplicado_em).toLocaleString('pt-BR') : '—') + '</td><td>' + new Date(x.criado_em).toLocaleString('pt-BR') + '</td><td><button class="cdt-b" data-abrir="' + x.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum cálculo salvo.</div>') + '</div>';
      el.querySelectorAll('[data-abrir]').forEach(b => { b.onclick = async () => {
        const x = ms.find(y => y.id === +b.dataset.abrir), f = x.filtros || {};
        Object.assign(s.calc, { polo_id: x.polo_id, setor_id: x.setor_id, forma: x.forma, limite_z: x.limite_z, descartar: x.descartadas, situacoes: f.situacoes || ['validada'], de: f.de || '', ate: f.ate || '', tipo: (f.tipos || [])[0] || '', so_no_setor: !!f.so_no_setor });
        const hh = x.parametros && x.parametros.homogeneizacao;
        Object.assign(s.calc, !hh ? { hom: '', hom_alt: false, hom_formula: null, hom_extra: null } : hh.por_tipo ? { hom: '_tipo', hom_alt: false, hom_formula: null, hom_extra: null }
          : hh.id ? { hom: String(hh.id), hom_alt: !!hh.alterada, hom_formula: hh.formula, hom_extra: null }
          : { hom: '_', hom_alt: false, hom_formula: hh.formula, hom_extra: { fatores: hh.fatores, paradigma: hh.paradigma } });
        s.res = null; await this._abaCalculo(); const d = s.calc.descartar; await this.calcular(); s.calc.descartar = d;
      }; });
    } catch (e) { this._msg(e.message, true); }
  },
};

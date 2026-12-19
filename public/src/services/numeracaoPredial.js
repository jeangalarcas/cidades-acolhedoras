/* SGA — Numeração predial por logradouro
 *
 * 1. O usuário clica no eixo do logradouro. O servidor devolve o eixo contínuo (extremidades A e B) e os lotes de
 *    frente para ele, com o lado (esquerdo/direito no sentido A→B) e a posição e a testada medidas ao longo do eixo.
 * 2. A tela monta a numeração:  número = número inicial do lado + 2 × arredonda(distância ÷ 2),
 *    com a distância em metros desde a extremidade inicial até a referência da testada (meio ou início).
 *    Assim o número acompanha a metragem e respeita a paridade do lado.
 *    A faixa disponível de cada lote são os números da paridade do lado que cabem na sua testada.
 * 3. O usuário pode trocar a extremidade inicial, inverter os lados, informar os números iniciais, incluir e excluir
 *    lotes pelo mapa e escolher outro número dentro (ou fora) da faixa.
 * 4. O administrador salva a numeração; ao abrir uma numeração salva, ela é comparada com o número atual do cadastro
 *    (campo "Número predial" do BIC). Salvar NÃO altera o cadastro.
 */
const NumeracaoPredial = {
  COR: { par: '#257de0', impar: '#f47230', fora: '#8a8f8c', eixo: '#222222' },
  _grp: null, _S: null, _modo: null, _admin: false, _salvas: null,

  _C() { return window.CadastroMapa; },
  _m() { return this._C() && this._C()._map; },
  _num(v, c) { return this._C().num(v, c); },
  _esc(s) { return this._C().esc(s); },

  /* ── cálculo (puro) ────────────────────────────────────────────────────── */
  /** Numera os lotes. p = { inicio:'A'|'B', paresNa:'D'|'E', par0, impar0, ref:'meio'|'inicio' }; exc = Set de ids fora; manual = Map id→número. */
  calcular(lotes, comprimento, p, exc, manual, manualEd) {
    const itens = [];
    for (const l of lotes) {
      if (exc && exc.has(l.id)) continue;
      let d1 = l.d1, d2 = l.d2, lado = l.lado;
      if (p.inicio === 'B') { d1 = comprimento - l.d2; d2 = comprimento - l.d1; lado = lado === 'E' ? 'D' : 'E'; }
      d1 = Math.max(0, d1); d2 = Math.max(d1, d2);
      const par = lado === p.paresNa, n0 = par ? p.par0 : p.impar0, minimo = par ? 2 : 1;
      const ref = p.ref === 'inicio' ? d1 : (d1 + d2) / 2;
      let sug = n0 + 2 * Math.round(ref / 2), fmin = n0 + 2 * Math.ceil(d1 / 2 - 1e-9), fmax = n0 + 2 * Math.floor(d2 / 2 + 1e-9);
      if (fmax < fmin) fmin = fmax = sug;                               // testada com menos de 2 m: só cabe um número
      if (fmin < minimo) fmin = minimo; if (fmax < fmin) fmax = fmin;   // não existe número zero
      sug = Math.min(fmax, Math.max(fmin, sug));
      const m = manual && manual.get(l.id), num = m != null ? m : sug;
      // edificações (unidades) do lote: por padrão levam o número do lote; cada uma pode receber outro, da mesma paridade
      const eds = (l.edificacoes || []).map(e => { const me = manualEd && manualEd.get(e.id); return { id: e.id, unidade: e.unidade, inscricao: e.inscricao, atual: e.numero_predial, numero: me != null ? me : num, escolhido: me != null && me !== num }; });
      itens.push({ edificacoes: eds, id: l.id, cod_lote: l.cod_lote, inscricao: l.inscricao, lado: par ? 'par' : 'impar', ladoEixo: lado, d1, d2, posicao: ref, testada: d2 - d1, faixa: [fmin, fmax],
                   sugerido: sug, numero: m != null ? m : sug, escolhido: m != null && m !== sug, esquina: !!l.esquina, ponta: !!l.ponta, incluidoNaMao: !!l.incluidoNaMao });
    }
    itens.sort((a, b) => a.posicao - b.posicao || a.id - b.id);
    const vezes = new Map(); itens.forEach(i => vezes.set(i.numero, (vezes.get(i.numero) || 0) + 1));
    itens.forEach(i => { i.repetido = vezes.get(i.numero) > 1; i.foraDaFaixa = i.numero < i.faixa[0] || i.numero > i.faixa[1]; });
    return itens;
  },
  /** Um número digitado serve para o lado? Devolve o inteiro ou null. */
  numeroValido(txt, lado) {
    const s = String(txt == null ? '' : txt).trim(); if (!/^\d{1,5}$/.test(s)) return null;
    const n = parseInt(s, 10); if (n < 1) return null;
    return (n % 2 === 0) === (lado === 'par') ? n : null;
  },

  /* ── servidor ──────────────────────────────────────────────────────────── */
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = (window.Auth && Auth.headers) ? Auth.headers() : {};
    const r = await fetch(C._API + '/api/cadastro/' + C._ibge + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : (j && j.erro) || ('erro ' + r.status)); e.status = r.status; e.corpo = j; throw e; }
    return j;
  },

  /* ── tela ──────────────────────────────────────────────────────────────── */
  _css() {
    if (document.getElementById('np-css')) return;
    const st = document.createElement('style'); st.id = 'np-css';
    st.textContent = '#np-painel{position:absolute;top:10px;right:10px;bottom:26px;width:470px;max-width:calc(100% - 70px);z-index:1100;background:#fff;color:#222;border:1px solid #cfd6d2;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);display:flex;flex-direction:column;font:12px/1.4 Inter,system-ui,sans-serif}' +
      '#np-painel header{padding:9px 34px 7px 12px;border-bottom:1px solid #e3e7e5;position:relative}#np-painel header b{font-size:13px}#np-painel .np-x{position:absolute;right:8px;top:5px;border:0;background:none;font-size:18px;cursor:pointer;color:#555}' +
      '#np-corpo{padding:9px 12px;overflow:auto;flex:1}#np-painel label{color:#555;display:inline-flex;align-items:center;gap:4px;margin:0 10px 5px 0}#np-painel input[type=number]{width:74px;padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit;color:#222;background:#fff}' +
      '#np-painel select{padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit;color:#222;background:#fff}#np-painel .np-g{margin:0 0 7px}#np-painel .np-msg{min-height:15px;color:#555;margin:4px 0}#np-painel .np-msg.erro{color:#b23b00}' +
      '#np-painel .np-leg{display:flex;flex-wrap:wrap;gap:3px 14px;margin:6px 0;color:#222}#np-painel .np-leg i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:5px;vertical-align:-2px}' +
      '#np-painel table{border-collapse:collapse;width:100%}#np-painel th{position:sticky;top:-9px;background:#f3f5f4;text-align:left;font-weight:600;color:#444;padding:4px 6px;white-space:nowrap}#np-painel td{padding:3px 6px;border-bottom:1px solid #eee;font-variant-numeric:tabular-nums;color:#222;vertical-align:middle}' +
      '#np-painel tr.np-l{cursor:pointer}#np-painel tr.np-l:hover td{background:#f4f8fd}#np-painel tr.np-sel td{background:#fff3cd}#np-painel tr.np-ed td{background:#fafbfa;color:#444;font-size:11.5px}#np-painel tr.np-fora td{color:#777}#np-painel td .np-n{width:62px;padding:2px 4px;border:1px solid #bbb;border-radius:4px;font:inherit;font-weight:600;color:#222;background:#fff}' +
      '#np-painel td .np-n.ruim{outline:2px solid #d9480f;outline-offset:1px}#np-painel details>summary{cursor:pointer;font-weight:600;color:#222;margin:0 0 6px}#np-painel .np-tag{display:inline-block;border:1px solid #c9cfcc;border-radius:9px;padding:0 6px;font-size:10.5px;color:#444;margin:1px 2px 1px 0;white-space:nowrap}#np-painel .np-tag.av{border-color:#b23b00;color:#8f2f00}' +
      '#np-painel .np-lado{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px}#np-painel .np-bts{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}#np-painel .np-apl{margin:0 0 6px;padding:7px 9px;background:#f4f6f5;border:1px solid #d5dbd8;border-radius:6px}#np-painel .np-apl input{padding:3px 5px;border:1px solid #bbb;border-radius:4px;font:inherit}#np-painel .cdt-b.on{background:#222;color:#fff;border-color:#222}' +
      '.np-rot{background:#fff;border:1px solid #222;border-radius:3px;padding:0 4px;font:700 11px Inter,system-ui,sans-serif;color:#222;white-space:nowrap}.np-ponta{background:#222;color:#fff;border:2px solid #fff;border-radius:11px;padding:1px 8px;font:700 11px Inter,system-ui,sans-serif;white-space:nowrap;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.4)}.np-ponta.ini{background:#0a7d32}';
    document.head.appendChild(st);
  },
  _grupo() { const m = this._m(); if (!this._grp) this._grp = L.layerGroup(); if (!m.hasLayer(this._grp)) this._grp.addTo(m); return this._grp; },
  _painel() {
    this._css();
    let p = document.getElementById('np-painel'); if (p) return p;
    const m = this._m(); p = document.createElement('div'); p.id = 'np-painel';
    (document.querySelector('#p-mapa .map-wrap') || m.getContainer().parentNode).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    p.innerHTML = '<header><b id="np-tit">🔢 Numeração predial</b><div id="np-sub" style="color:#555"></div><button class="np-x" title="Fechar e limpar o mapa">×</button></header><div id="np-corpo"></div>';
    p.querySelector('.np-x').onclick = () => this.fechar();
    return p;
  },
  _msg(t, erro) { const e = document.getElementById('np-msg'); if (e) { e.textContent = t || ''; e.classList.toggle('erro', !!erro); } },
  _capturar(modo, fn) {
    const m = this._m(), C = this._C(); this._soltar();
    this._modo = modo; this._clique = e => { setTimeout(() => m.closePopup(), 0); fn(e); };
    m.on('click', this._clique); m.getContainer().style.cursor = 'crosshair'; C._captura = 'numeracao';
  },
  _soltar() {
    const m = this._m(), C = this._C(); if (!m) return;
    if (this._clique) { m.off('click', this._clique); this._clique = null; }
    m.getContainer().style.cursor = ''; if (C._captura === 'numeracao') C._captura = null; this._modo = null;
  },
  fechar() {
    this._soltar(); if (this._grp) this._grp.clearLayers();
    const p = document.getElementById('np-painel'); if (p) p.remove();
    this._S = null; this._guard = null; const b = document.getElementById('cad-numeracao'); if (b) b.classList.remove('on');
  },

  async abrir() {
    const m = this._m(); if (!m || !this._C()._ibge) return;
    if (document.getElementById('np-painel')) return this.fechar();
    this._admin = await this._C()._admin();
    const b = document.getElementById('cad-numeracao'); if (b) b.classList.add('on');
    this._painel(); this._escolherLogradouro();
  },
  _escolherLogradouro() {
    this._S = null; this._guard = null; if (this._grp) this._grp.clearLayers(); document.getElementById('np-corpo').onclick = null;
    document.getElementById('np-tit').textContent = '🔢 Numeração predial'; document.getElementById('np-sub').textContent = '';
    document.getElementById('np-corpo').innerHTML = '<p style="margin:0 0 8px"><b>Clique no mapa sobre o eixo do logradouro</b> que vai ser numerado.</p>' +
      '<label title="Distância máxima entre o eixo e o lote para ele entrar na numeração">Alcance <input type="number" id="np-alc0" min="5" max="60" step="1" value="25"> m do eixo</label>' +
      '<div class="np-msg" id="np-msg"></div><div class="np-bts"><button class="cdt-b" id="np-salvas">📂 Numerações salvas</button></div>' +
      '<p style="color:#666;font-size:11px;margin:8px 0 0">Para ver os eixos, ligue a camada “Eixos de logradouro”. O sistema identifica sozinho os lotes de frente para o logradouro e o lado de cada um; depois você ajusta a extremidade inicial, os lados, os números iniciais e os lotes.</p>';
    document.getElementById('np-salvas').onclick = () => this._listarSalvas();
    const C = this._C(); if (!(C._c && C._c.logradouros && C._c.logradouros.ligada)) { try { C.toggle('logradouros', true); } catch (_) {} }
    this._capturar('eixo', e => this._buscarEixo(e.latlng));
  },
  async _buscarEixo(ll, alcance) {
    const alc = alcance || Number((document.getElementById('np-alc0') || {}).value) || 25;
    this._msg('Procurando o logradouro e os lotes…');
    let d; try { d = await this._req('GET', '/numeracao/eixo?lat=' + ll.lat.toFixed(7) + '&lon=' + ll.lng.toFixed(7) + '&alcance=' + encodeURIComponent(alc)); }
    catch (e) { return this._msg(e.message, true); }
    this._soltar();
    this._S = { dados: d, clique: ll, p: { inicio: 'A', paresNa: 'D', par0: 0, impar0: 1, ref: 'meio' }, exc: new Set(d.lotes.filter(l => l.ponta).map(l => l.id)), manual: new Map(), manualEd: new Map(), sel: null, salvaId: null };
    this._montar(); this._desenhar(true);
  },

  /* painel da numeração em edição */
  _montar() {
    const S = this._S, d = S.dados, E = x => this._esc(x), N = (v, c) => this._num(v, c);
    document.getElementById('np-corpo').onclick = null;
    document.getElementById('np-tit').textContent = '🔢 ' + (d.logradouro.nome || 'Logradouro sem nome');
    document.getElementById('np-sub').textContent = 'Eixo de ' + N(d.comprimento_m, 1) + ' m' + (d.trechos.no_local > 1 ? ' · ' + d.trechos.no_local + ' trechos do cadastro' : '') +
      (d.trechos.fora_do_eixo ? ' · ' + d.trechos.fora_do_eixo + ' linha(s) do mesmo nome ficaram fora do eixo (ramal ou pista paralela)' : '') + (d.trechos.mesmo_nome_em_outro_local ? ' · há ' + d.trechos.mesmo_nome_em_outro_local + ' trecho(s) com este nome em outro local' : '');
    document.getElementById('np-corpo').innerHTML =
      '<details open id="np-par-box"><summary>Parâmetros da numeração</summary>' +
      '<div class="np-g"><label>Extremidade inicial <select id="np-ini"><option value="A">A</option><option value="B">B</option></select></label>' +
        '<label>Pares do lado <select id="np-par"><option value="D">direito</option><option value="E">esquerdo</option></select></label><button class="cdt-b" id="np-inv" title="Troca o lado dos pares com o dos ímpares">⇄ Inverter lados</button></div>' +
      '<div class="np-g"><label title="Número na extremidade inicial, do lado par. O número de cada lote é este mais a distância em metros">Nº inicial par <input type="number" id="np-p0" min="0" max="99998" step="2"></label>' +
        '<label title="Número na extremidade inicial, do lado ímpar">Nº inicial ímpar <input type="number" id="np-i0" min="1" max="99999" step="2"></label>' +
        '<label title="Ponto da testada que dá o número do lote">Referência <select id="np-ref"><option value="meio">meio da testada</option><option value="inicio">início da testada</option></select></label></div>' +
      '<div class="np-g"><label>Alcance <input type="number" id="np-alc" min="5" max="60" step="1"> m</label><button class="cdt-b" id="np-refazer" title="Busca de novo os lotes com este alcance (desfaz inclusões, exclusões e números escolhidos)">Refazer</button></div></details>' +
      '<div class="np-leg" id="np-leg"></div>' +
      '<div class="np-bts"><button class="cdt-b" id="np-incexc" title="Ligue e clique num lote do mapa: se está na numeração, sai; se não está, entra">➕➖ Incluir / excluir lote no mapa</button>' +
        '<button class="cdt-b" id="np-csv">⬇ CSV</button>' + (this._admin ? '<button class="cdt-b cdt-pri" id="np-salvar">💾 Salvar numeração</button>' : '') +
        '<button class="cdt-b" id="np-salvas">📂 Salvas</button><button class="cdt-b" id="np-outro">Outro logradouro</button></div>' +
      '<div class="np-msg" id="np-msg"></div><div id="np-resumo" style="margin:2px 0 6px"></div>' +
      '<table><thead><tr><th>Lote</th><th>Lado</th><th title="Distância, ao longo do eixo, da extremidade inicial até a referência da testada">Posição</th><th>Testada</th><th title="Números da paridade do lado que cabem na testada">Faixa</th><th>Número</th><th></th></tr></thead><tbody id="np-linhas"></tbody></table>' +
      '<p style="color:#666;font-size:11px;margin:8px 0 0">Número = número inicial do lado + distância em metros desde a extremidade inicial, arredondada para a paridade do lado. Lado direito e esquerdo valem no sentido da extremidade inicial para a final. ' +
        'Lotes medidos no plano UTM ' + E(d.src.fuso) + ' (SIRGAS 2000). ' + (d.limite ? '<b>Há mais lotes do que o limite desta tela; reduza o alcance.</b> ' : '') + 'Quando o lote tem edificações cadastradas, cada uma aparece abaixo dele: leva o número do lote e pode receber outro, da mesma paridade.</p>';
    const g = id => document.getElementById(id), p = S.p;
    g('np-ini').value = p.inicio; g('np-par').value = p.paresNa; g('np-p0').value = p.par0; g('np-i0').value = p.impar0; g('np-ref').value = p.ref; g('np-alc').value = d.alcance_m;
    const mudou = () => { S.manual.clear(); S.manualEd.clear(); this._atualizar(); };
    g('np-ini').onchange = e => { p.inicio = e.target.value; mudou(); };
    g('np-par').onchange = e => { p.paresNa = e.target.value; mudou(); };
    g('np-inv').onclick = () => { p.paresNa = p.paresNa === 'D' ? 'E' : 'D'; g('np-par').value = p.paresNa; mudou(); };
    g('np-ref').onchange = e => { p.ref = e.target.value; mudou(); };
    g('np-p0').onchange = e => { const v = Number(e.target.value); if (!(Number.isInteger(v) && v >= 0 && v <= 99998 && v % 2 === 0)) { e.target.value = p.par0; return this._msg('O número inicial do lado par precisa ser par (0, 2, 4…).', true); } p.par0 = v; mudou(); };
    g('np-i0').onchange = e => { const v = Number(e.target.value); if (!(Number.isInteger(v) && v >= 1 && v <= 99999 && v % 2 === 1)) { e.target.value = p.impar0; return this._msg('O número inicial do lado ímpar precisa ser ímpar (1, 3, 5…).', true); } p.impar0 = v; mudou(); };
    g('np-refazer').onclick = () => { const a = Number(g('np-alc').value); if (!(a >= 5 && a <= 60)) return this._msg('Alcance entre 5 e 60 metros.', true); this._buscarEixo(S.clique, a); };
    g('np-incexc').onclick = () => this._alternarIncExc();
    g('np-csv').onclick = () => this._csv();
    if (g('np-salvar')) g('np-salvar').onclick = () => this._salvar();
    g('np-salvas').onclick = () => this._listarSalvas();
    g('np-outro').onclick = () => this._escolherLogradouro();
    this._atualizar();
  },
  _atualizar() {
    const S = this._S; if (!S) return;
    S.itens = this.calcular(S.dados.lotes, S.dados.comprimento_m, S.p, S.exc, S.manual, S.manualEd);
    this._linhas(); this._desenhar(false);
  },
  _linhas() {
    const S = this._S, E = x => this._esc(x), N = (v, c) => this._num(v, c), it = S.itens, COR = this.COR;
    const nEd = it.reduce((s, i) => s + i.edificacoes.length, 0), pares = it.filter(i => i.lado === 'par').length, rep = it.filter(i => i.repetido).length, fora = it.filter(i => i.foraDaFaixa).length, exc = S.dados.lotes.filter(l => S.exc.has(l.id));
    const dir = S.p.paresNa === 'D';
    document.getElementById('np-leg').innerHTML = '<span><i style="background:' + COR.par + '"></i>Pares · lado ' + (dir ? 'direito' : 'esquerdo') + '</span><span><i style="background:' + COR.impar + '"></i>Ímpares · lado ' + (dir ? 'esquerdo' : 'direito') + '</span>' +
      '<span><i style="background:repeating-linear-gradient(45deg,#8a8f8c 0 2px,#fff 2px 4px);border:1px solid #8a8f8c"></i>Fora da numeração</span>';
    document.getElementById('np-resumo').innerHTML = '<b>' + it.length + '</b> lote(s) na numeração: <b>' + pares + '</b> par(es) e <b>' + (it.length - pares) + '</b> ímpar(es)' + (exc.length ? ' · ' + exc.length + ' fora' : '') + (nEd ? ' · <b>' + nEd + '</b> edificação(ões) cadastrada(s) nesses lotes' : '') +
      (rep ? ' · <span class="np-tag av">' + rep + ' com número repetido</span>' : '') + (fora ? ' · <span class="np-tag av">' + fora + ' fora da faixa</span>' : '');
    const tags = i => (i.repetido ? '<span class="np-tag av" title="Outro lote ficou com o mesmo número: escolha outro dentro da faixa">repetido</span>' : '') + (i.foraDaFaixa ? '<span class="np-tag av" title="O número escolhido não cabe na testada deste lote">fora da faixa</span>' : '') +
      (i.escolhido ? '<span class="np-tag" title="Número escolhido à mão; o sugerido era ' + i.sugerido + '">escolhido</span>' : '') + (i.esquina ? '<span class="np-tag" title="Este lote também fica de frente para outro logradouro: confira em qual deles é a entrada">esquina</span>' : '') +
      (i.incluidoNaMao ? '<span class="np-tag">incluído</span>' : '');
    document.getElementById('np-linhas').innerHTML = it.map(i =>
      '<tr class="np-l' + (S.sel === i.id ? ' np-sel' : '') + '" data-id="' + i.id + '"><td title="' + (i.inscricao ? 'Inscrição ' + E(i.inscricao) : 'sem inscrição') + '">' + E(i.cod_lote || ('id ' + i.id)) + '</td>' +
      '<td><span class="np-lado" style="background:' + COR[i.lado] + '"></span>' + (i.lado === 'par' ? 'par' : 'ímpar') + '</td><td>' + N(i.posicao, 1) + ' m</td><td>' + N(i.testada, 1) + ' m</td>' +
      '<td>' + (i.faixa[0] === i.faixa[1] ? i.faixa[0] : i.faixa[0] + ' a ' + i.faixa[1]) + '</td>' +
      '<td><input class="np-n" inputmode="numeric" value="' + i.numero + '" data-n="' + i.id + '" aria-label="Número do lote ' + E(i.cod_lote || i.id) + '"></td><td>' + tags(i) + '<button class="cdt-b" data-tirar="' + i.id + '" title="Tirar este lote da numeração" style="padding:1px 6px">−</button></td></tr>' +
      i.edificacoes.map(e => '<tr class="np-ed" data-id="' + i.id + '"><td colspan="2" style="padding-left:18px">↳ ' + (e.unidade ? 'Unidade ' + E(e.unidade) : 'Edificação nº ' + e.id) + '</td><td colspan="2" title="Número predial que consta hoje na edificação">no cadastro: ' + (e.atual ? E(e.atual) : '—') + '</td>' +
        '<td>' + (i.faixa[0] === i.faixa[1] ? i.faixa[0] : i.faixa[0] + ' a ' + i.faixa[1]) + '</td><td><input class="np-n np-ne" inputmode="numeric" value="' + e.numero + '" data-ne="' + e.id + '" data-lote="' + i.id + '" aria-label="Número da edificação ' + E(e.unidade || e.id) + '"></td><td>' + (e.escolhido ? '<span class="np-tag">escolhido</span>' : '') + '</td></tr>').join('')).join('') +
      exc.map(l => '<tr class="np-l np-fora" data-id="' + l.id + '"><td>' + E(l.cod_lote || ('id ' + l.id)) + '</td><td colspan="5">fora da numeração' + (l.ponta ? ' · além da ponta do eixo' : '') + '</td><td><button class="cdt-b" data-por="' + l.id + '" title="Incluir este lote na numeração" style="padding:1px 6px">+</button></td></tr>').join('');
    const tb = document.getElementById('np-linhas');
    tb.onclick = e => {
      const t = e.target;
      if (t.dataset.tirar) { S.exc.add(Number(t.dataset.tirar)); S.manual.delete(Number(t.dataset.tirar)); return this._atualizar(); }
      if (t.dataset.por) { S.exc.delete(Number(t.dataset.por)); return this._atualizar(); }
      if (t.classList.contains('np-n')) return;
      const tr = t.closest('tr[data-id]'); if (tr) this._localizar(Number(tr.dataset.id));
    };
    tb.onchange = e => {
      const t = e.target; if (!t.classList.contains('np-n')) return;
      if (t.dataset.ne) {                                               // número de uma edificação
        const lote = S.itens.find(x => x.id === Number(t.dataset.lote)), ne = this.numeroValido(t.value, lote.lado);
        if (ne == null) { t.classList.add('ruim'); return this._msg('Edificação do lote ' + (lote.cod_lote || lote.id) + ': o lado é ' + (lote.lado === 'par' ? 'par, use um número par.' : 'ímpar, use um número ímpar.'), true); }
        this._msg(''); if (ne === lote.numero) S.manualEd.delete(Number(t.dataset.ne)); else S.manualEd.set(Number(t.dataset.ne), ne); return this._atualizar();
      }
      const id = Number(t.dataset.n), i = S.itens.find(x => x.id === id), n = this.numeroValido(t.value, i.lado);
      if (n == null) { t.classList.add('ruim'); return this._msg('O lote ' + (i.cod_lote || id) + ' está no lado ' + (i.lado === 'par' ? 'par: use um número par.' : 'ímpar: use um número ímpar.'), true); }
      this._msg(''); if (n === i.sugerido) S.manual.delete(id); else S.manual.set(id, n); this._atualizar();
    };
  },
  _desenhar(enquadrar) {
    const S = this._S, m = this._m(), g = this._grupo(), COR = this.COR; g.clearLayers(); if (!S) return;
    const d = S.dados, porId = new Map((S.itens || []).map(i => [i.id, i])), rot = m.getZoom() >= 17;
    S.camadas = new Map();
    d.lotes.forEach(l => {
      const i = porId.get(l.id), cor = i ? COR[i.lado] : COR.fora;
      const c = L.geoJSON(l.geometria, { style: { color: S.sel === l.id ? '#111' : '#fff', weight: S.sel === l.id ? 3 : 1.5, fillColor: cor, fillOpacity: i ? 0.6 : 0.25, dashArray: i ? null : '4 3' } }).addTo(g);
      c.on('click', e => { if (this._modo) return; L.DomEvent.stopPropagation(e); this._localizar(l.id, true); });
      c.bindTooltip((l.cod_lote ? 'Lote ' + l.cod_lote : 'Lote id ' + l.id) + (i ? ' · nº ' + i.numero + ' (' + (i.lado === 'par' ? 'par' : 'ímpar') + ')' : ' · fora da numeração'), { sticky: true });
      S.camadas.set(l.id, c);
      if (i && rot) { const ct = turf.pointOnFeature({ type: 'Feature', geometry: l.geometria, properties: {} }).geometry.coordinates;
        L.marker([ct[1], ct[0]], { interactive: false, icon: L.divIcon({ className: '', html: '<span class="np-rot" style="border-color:' + cor + '">' + i.numero + '</span>', iconSize: [0, 0], iconAnchor: [12, 8] }) }).addTo(g); }
    });
    const eixo = L.geoJSON(d.eixo, { style: { color: COR.eixo, weight: 4, opacity: 0.85 }, interactive: false }).addTo(g);
    ['A', 'B'].forEach(k => { const q = d.extremidades[k], ini = S.p.inicio === k;
      L.marker([q[1], q[0]], { zIndexOffset: 1000, title: ini ? 'Extremidade inicial' : 'Clique para começar a numeração por esta extremidade',
        icon: L.divIcon({ className: '', html: '<span class="np-ponta' + (ini ? ' ini' : '') + '" data-ponta="' + k + '">' + k + (ini ? ' · início' : '') + '</span>', iconSize: [0, 0], iconAnchor: [14, 10] }) })
        .on('click', e => { L.DomEvent.stopPropagation(e); if (S.p.inicio !== k) { S.p.inicio = k; const s = document.getElementById('np-ini'); if (s) s.value = k; S.manual.clear(); S.manualEd.clear(); this._atualizar(); } }).addTo(g); });
    if (!this._aoZoom) { this._aoZoom = () => { if (this._S && document.getElementById('np-painel')) this._desenhar(false); }; m.on('zoomend', this._aoZoom); }
    if (enquadrar) m.fitBounds(eixo.getBounds().pad(0.15), { paddingBottomRight: [Math.min(490, m.getSize().x / 2), 0], animate: false });
  },
  _localizar(id, rolar) {
    const S = this._S, m = this._m(); if (!S) return;
    S.sel = id; const c = S.camadas && S.camadas.get(id);
    if (c && !rolar) m.fitBounds(c.getBounds().pad(1.2), { maxZoom: 19, paddingBottomRight: [Math.min(490, m.getSize().x / 2), 0], animate: false });
    this._linhas(); this._desenhar(false);
    if (rolar) { const tr = document.querySelector('#np-linhas tr[data-id="' + id + '"]'); if (tr) tr.scrollIntoView({ block: 'center' }); }
  },
  _alternarIncExc() {
    const S = this._S, b = document.getElementById('np-incexc');
    if (this._modo === 'incexc') { this._soltar(); b.classList.remove('on'); return this._msg(''); }
    b.classList.add('on'); this._msg('Clique num lote do mapa: se está na numeração, sai; se não está, entra. Clique de novo no botão para terminar.');
    this._capturar('incexc', async e => {
      const pt = turf.point([e.latlng.lng, e.latlng.lat]);
      const l = S.dados.lotes.find(x => turf.booleanPointInPolygon(pt, { type: 'Feature', geometry: x.geometria, properties: {} }));
      if (l) { if (S.exc.has(l.id)) S.exc.delete(l.id); else { S.exc.add(l.id); S.manual.delete(l.id); } this._atualizar(); return this._msg('Lote ' + (l.cod_lote || l.id) + (S.exc.has(l.id) ? ' retirado da' : ' incluído na') + ' numeração.'); }
      this._msg('Medindo o lote…');
      try {
        const r = await this._req('POST', '/numeracao/medir', { eixo: S.dados.eixo, ponto: [e.latlng.lng, e.latlng.lat], nome: S.dados.logradouro.nome });
        if (this._S !== S) return;
        if (!S.dados.lotes.some(x => x.id === r.lote.id)) S.dados.lotes.push(Object.assign(r.lote, { incluidoNaMao: true }));
        S.exc.delete(r.lote.id); this._atualizar(); this._msg('Lote ' + (r.lote.cod_lote || r.lote.id) + ' incluído na numeração (a ' + this._num(r.lote.dist, 1) + ' m do eixo).');
      } catch (er) { this._msg(er.message, true); }
    });
  },
  _csv() {
    const S = this._S, f = (v, c) => Number(v).toFixed(c).replace('.', ','), q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const obs = i => [i.repetido ? 'repetido' : '', i.foraDaFaixa ? 'fora da faixa' : '', i.escolhido ? 'escolhido (sugerido ' + i.sugerido + ')' : '', i.esquina ? 'esquina' : '', i.incluidoNaMao ? 'incluido' : ''].filter(Boolean).join(', ');
    const txt = '\ufeff' + ['logradouro;lote;inscricao;lado;posicao_m;testada_m;faixa_min;faixa_max;numero;observacao']
      .concat(S.itens.flatMap(i => [[q(S.dados.logradouro.nome || ''), q(i.cod_lote), q(i.inscricao), i.lado, f(i.posicao, 2), f(i.testada, 2), i.faixa[0], i.faixa[1], i.numero, q(obs(i))].join(';')]
        .concat(i.edificacoes.map(e => [q(S.dados.logradouro.nome || ''), q(i.cod_lote), q(e.inscricao), i.lado, f(i.posicao, 2), f(i.testada, 2), i.faixa[0], i.faixa[1], e.numero, q('edificação ' + (e.unidade ? 'unidade ' + e.unidade : 'nº ' + e.id) + (e.atual ? '; no cadastro: ' + e.atual : ''))].join(';'))))).join('\r\n') + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = 'numeracao-predial.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'numeração predial (CSV)');
  },
  _corpoParaSalvar(obs) {
    const S = this._S, d = S.dados, r2 = v => Math.round(v * 100) / 100;
    return { logradouro: d.logradouro.nome || 'Logradouro sem nome', tipo: d.logradouro.tipo, comprimento_m: d.comprimento_m, eixo: d.eixo,
      parametros: { inicio: S.p.inicio, pares_na: S.p.paresNa, par0: S.p.par0, impar0: S.p.impar0, referencia: S.p.ref, alcance_m: d.alcance_m },
      itens: S.itens.map(i => ({ lote_id: i.id, inscricao: i.inscricao, cod_lote: i.cod_lote, lado: i.lado, posicao_m: r2(i.posicao), testada_m: r2(i.testada), faixa: i.faixa, numero: i.numero, escolhido: i.escolhido, edificacoes: i.edificacoes.map(e => ({ id: e.id, unidade: e.unidade, inscricao: e.inscricao, numero: e.numero })) })),
      excluidos: [...S.exc], observacao: obs || null };
  },
  async _salvar() {
    const S = this._S; if (!S.itens.length) return this._msg('Não há lote na numeração.', true);
    const rep = S.itens.filter(i => i.repetido).length;
    const obs = window.prompt('Salvar a numeração de ' + (S.dados.logradouro.nome || 'logradouro sem nome') + ' (' + S.itens.length + ' lotes)' + (rep ? ', com ' + rep + ' número(s) repetido(s)' : '') + '.\nSalvar não altera o cadastro.\n\nObservação (opcional):', '');
    if (obs === null) return;
    this._msg('Salvando…');
    try { const r = await this._req('POST', '/numeracoes', this._corpoParaSalvar(obs)); S.salvaId = r.id; this._msg('Numeração salva (nº ' + r.id + '), com ' + r.qtd_itens + ' lotes. O cadastro não foi alterado.'); }
    catch (e) { this._msg(e.status === 503 ? 'Salvar a numeração ainda não foi habilitado neste ambiente (falta instalar a tabela no banco). A numeração continua na tela e pode ser exportada em CSV.' : e.status === 403 ? 'Só o perfil administrador salva a numeração.' : e.message, true); }
  },

  /* numerações salvas e comparação com o cadastro */
  async _listarSalvas() {
    this._soltar(); const corpo = document.getElementById('np-corpo'), E = x => this._esc(x);
    document.getElementById('np-tit').textContent = '🔢 Numerações salvas'; document.getElementById('np-sub').textContent = '';
    corpo.innerHTML = '<div class="np-msg" id="np-msg">Carregando…</div>';
    let r; try { r = await this._req('GET', '/numeracoes'); }
    catch (e) { corpo.innerHTML = '<div class="np-msg erro" id="np-msg">' + E(e.status === 503 ? 'Salvar e consultar numerações ainda não foi habilitado neste ambiente.' : e.message) + '</div><div class="np-bts"><button class="cdt-b" id="np-volta">Voltar</button></div>'; document.getElementById('np-volta').onclick = () => (this._S ? this._montar() : this._escolherLogradouro()); return; }
    const quando = t => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    corpo.innerHTML = '<div class="np-bts"><button class="cdt-b" id="np-volta">Voltar</button></div><div class="np-msg" id="np-msg"></div>' + (r.numeracoes.length
      ? '<table><thead><tr><th>Nº</th><th>Logradouro</th><th>Lotes</th><th>Salva em</th><th></th></tr></thead><tbody>' + r.numeracoes.map(n => '<tr><td>' + n.id + '</td><td>' + E(n.logradouro) + (n.observacao ? '<div style="color:#666">' + E(n.observacao) + '</div>' : '') + (n.aplicada_em ? '<div><span class="np-tag">✔ aplicada ao cadastro em ' + E(quando(n.aplicada_em)) + '</span></div>' : '') + '</td><td>' + n.qtd_itens + '</td><td>' + E(quando(n.criado_em)) + '<div style="color:#666">' + E(n.criado_por || '') + '</div></td>' +
          '<td><button class="cdt-b" data-abrir="' + n.id + '">Abrir e comparar</button>' + (this._admin ? ' <button class="cdt-b" data-excl="' + n.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
      : '<p>Nenhuma numeração salva neste município.</p>');
    document.getElementById('np-volta').onclick = () => (this._S ? (this._montar(), this._desenhar(false)) : this._escolherLogradouro());
    corpo.onclick = async e => {
      const t = e.target;
      if (t.dataset.abrir) return this._abrirSalva(Number(t.dataset.abrir));
      if (t.dataset.excl) {
        if (t.dataset.certo !== '1') { t.dataset.certo = '1'; t.textContent = 'Confirmar exclusão'; return; }
        try { await this._req('DELETE', '/numeracao/' + t.dataset.excl); this._listarSalvas(); } catch (er) { this._msg(er.message, true); }
      }
    };
  },
  /** bloco "Aplicar ao cadastro" de uma numeração salva: o que vai mudar, e o botão para o administrador */
  _htmlAplicar(n) {
    const E = x => this._esc(x), c = n.comparacao, quando = t => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const motivo = '<label style="display:block;margin:4px 0">' + (n.aplicada ? 'Motivo para desfazer' : 'Motivo') + ' <input type="text" id="np-motivo" maxlength="300" style="width:min(100%,330px)" placeholder="obrigatório, pelo menos 5 caracteres"></label>';
    if (n.aplicada) return '<div class="np-apl" id="np-apl"><b>✔ Aplicada ao cadastro</b> em ' + E(quando(n.aplicada.em)) + (n.aplicada.por ? ' por ' + E(n.aplicada.por) : '') + ': ' + n.aplicada.lotes + ' lote(s) e ' + n.aplicada.edificacoes + ' edificação(ões) gravados. Motivo: ' + E(n.aplicada.motivo) + '.' +
      (this._admin ? motivo + '<div class="np-bts" style="margin:0"><button class="cdt-b" id="np-desfazer" title="Volta ao número anterior o que ainda está com o número aplicado; fica no histórico">↩ Desfazer a aplicação</button></div>' : '') + '</div>';
    const lotes = c.campo_no_cadastro ? c.resumo.diferentes + c.resumo.sem_numero_atual : 0, eds = c.edificacoes ? c.edificacoes.diferentes + c.edificacoes.sem_numero_atual : 0;
    const desf = n.desfeita ? ' A aplicação anterior foi desfeita em ' + E(quando(n.desfeita.em)) + '.' : '';
    if (!this._admin) return '<div class="np-apl" id="np-apl">Esta numeração ainda não foi aplicada ao cadastro (só o administrador aplica).' + desf + '</div>';
    if (!lotes && !eds) return '<div class="np-apl" id="np-apl"><b>Aplicar ao cadastro:</b> ' + (c.campo_no_cadastro || c.edificacoes ? 'nada a aplicar, os números do cadastro já são os desta numeração.'
      : 'não há onde gravar. O BIC do município não tem o campo “Número predial” (ativo e não restrito) e a numeração não tem edificações.') + desf + '</div>';
    return '<div class="np-apl" id="np-apl"><b>Aplicar ao cadastro:</b> grava o número definido ' +
      [lotes ? 'no campo “Número predial” do BIC de <b>' + lotes + '</b> lote(s)' : '', eds ? 'no número predial de <b>' + eds + '</b> edificação(ões)' : ''].filter(Boolean).join(' e ') +
      '. O que já está igual não é alterado. Fica no histórico, com o motivo, e pode ser desfeito aqui.' +
      (!c.campo_no_cadastro ? ' <span style="color:#8f2f00">Os lotes não entram: o BIC do município não tem o campo “Número predial” ativo e não restrito.</span>' : '') + desf +
      motivo + '<div class="np-bts" style="margin:0"><button class="cdt-b cdt-pri" id="np-aplicar">✅ Aplicar ao cadastro</button></div></div>';
  },
  async _abrirSalva(id, aviso) {
    const corpo = document.getElementById('np-corpo'), E = x => this._esc(x), N = (v, c) => this._num(v, c), COR = this.COR;
    this._msg('Carregando…');
    let n; try { n = await this._req('GET', '/numeracao/' + id); } catch (e) { return this._msg(e.message, true); }
    corpo.onclick = null;
    const SIT = { igual: 'igual', diferente: 'diferente', sem_numero_atual: 'sem número no cadastro', lote_retirado: 'lote retirado do cadastro', edificacao_retirada: 'edificação retirada do cadastro' }, r = n.comparacao.resumo, p = n.parametros;
    document.getElementById('np-tit').textContent = '🔢 ' + n.logradouro + ' · salva nº ' + n.id;
    document.getElementById('np-sub').textContent = 'Salva em ' + new Date(n.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + (n.criado_por ? ' por ' + n.criado_por : '') + (n.observacao ? ' · ' + n.observacao : '');
    corpo.innerHTML = '<div class="np-bts"><button class="cdt-b" id="np-volta">Voltar à lista</button><button class="cdt-b" id="np-csv2">⬇ CSV da comparação</button></div>' +
      '<p style="margin:0 0 6px">Início pela extremidade <b>' + E(p.inicio) + '</b>; pares do lado <b>' + (p.pares_na === 'D' ? 'direito' : 'esquerdo') + '</b>; números iniciais <b>' + p.par0 + '</b> (par) e <b>' + p.impar0 + '</b> (ímpar); referência: <b>' + (p.referencia === 'meio' ? 'meio' : 'início') + ' da testada</b>.</p>' +
      (n.comparacao.campo_no_cadastro
        ? '<p style="margin:0 0 6px"><b>Comparação com o cadastro</b> (campo “Número predial” do BIC): <b>' + r.iguais + '</b> igual(is), <b>' + r.diferentes + '</b> diferente(s), <b>' + r.sem_numero_atual + '</b> sem número no cadastro' + (r.lote_retirado ? ', <b>' + r.lote_retirado + '</b> de lote retirado' : '') + '.</p>'
        : '<p style="margin:0 0 6px;color:#8f2f00">O cadastro deste município ainda não tem o campo “Número predial” no BIC (ou ele é restrito); por isso não há número atual para comparar. Crie o campo em “BIC e acesso”.</p>') +
      (n.comparacao.edificacoes ? '<p style="margin:0 0 6px"><b>Edificações</b> (número predial de cada unidade): <b>' + n.comparacao.edificacoes.iguais + '</b> igual(is), <b>' + n.comparacao.edificacoes.diferentes + '</b> diferente(s), <b>' + n.comparacao.edificacoes.sem_numero_atual + '</b> sem número' + (n.comparacao.edificacoes.edificacao_retirada ? ', <b>' + n.comparacao.edificacoes.edificacao_retirada + '</b> retirada(s)' : '') + '.</p>' : '') +
      this._htmlAplicar(n) +
      '<div class="np-msg" id="np-msg"></div><table><thead><tr><th>Lote</th><th>Lado</th><th>Posição</th><th>Faixa</th><th>Definido</th><th>No cadastro</th><th>Situação</th></tr></thead><tbody id="np-linhas">' +
      n.itens.map(i => '<tr class="np-l" data-id="' + i.lote_id + '"><td title="' + (i.inscricao ? 'Inscrição ' + E(i.inscricao) : '') + '">' + E(i.cod_lote || ('id ' + i.lote_id)) + '</td><td><span class="np-lado" style="background:' + COR[i.lado] + '"></span>' + (i.lado === 'par' ? 'par' : 'ímpar') + '</td><td>' + N(i.posicao_m, 1) + ' m</td>' +
        '<td>' + (i.faixa[0] === i.faixa[1] ? i.faixa[0] : i.faixa[0] + ' a ' + i.faixa[1]) + '</td><td><b>' + i.numero + '</b></td><td>' + (i.atual == null ? '—' : E(i.atual)) + '</td><td>' + (i.situacao === 'diferente' || i.situacao === 'lote_retirado' ? '<span class="np-tag av">' + SIT[i.situacao] + '</span>' : SIT[i.situacao]) + '</td></tr>' +
        (i.edificacoes || []).map(e => '<tr class="np-ed" data-id="' + i.lote_id + '"><td colspan="4" style="padding-left:18px">↳ ' + (e.unidade ? 'Unidade ' + E(e.unidade) : 'Edificação nº ' + e.id) + '</td><td><b>' + e.numero + '</b></td><td>' + (e.atual == null ? '—' : E(e.atual)) + '</td><td>' +
          (e.situacao === 'diferente' || e.situacao === 'edificacao_retirada' ? '<span class="np-tag av">' + SIT[e.situacao] + '</span>' : SIT[e.situacao]) + '</td></tr>').join('')).join('') + '</tbody></table>';
    // mapa: os lotes da numeração salva, pela cor do lado
    if (this._S) this._guard = this._S;                     // a numeração em edição fica guardada enquanto se olha uma salva
    this._S = null; const g = this._grupo(), m = this._m(); g.clearLayers(); const cam = new Map();
    n.itens.forEach(i => { if (!i.geometria) return; const c = L.geoJSON(i.geometria, { style: { color: '#fff', weight: 1.5, fillColor: COR[i.lado], fillOpacity: 0.6 } }).addTo(g);
      c.bindTooltip('Lote ' + (i.cod_lote || i.lote_id) + ' · definido ' + i.numero + ' · no cadastro ' + (i.atual == null ? '—' : i.atual), { sticky: true }); cam.set(Number(i.lote_id), c); });
    const eixo = L.geoJSON(n.eixo, { style: { color: COR.eixo, weight: 4, opacity: 0.85 }, interactive: false }).addTo(g);
    m.fitBounds(eixo.getBounds().pad(0.15), { paddingBottomRight: [Math.min(490, m.getSize().x / 2), 0], animate: false });
    document.getElementById('np-volta').onclick = () => { g.clearLayers(); this._S = this._guard || null; this._guard = null; this._listarSalvas(); };
    if (aviso) this._msg(aviso);
    // aplicar ao cadastro e desfazer (administrador): sempre com motivo; a tela é remontada com o resultado
    const plural = (q, um, varios) => q + ' ' + (q === 1 ? um : varios);
    const acao = (botao, caminho, pergunta, feito) => { const b = document.getElementById(botao); if (!b) return; b.onclick = async () => {
      const motivo = (document.getElementById('np-motivo').value || '').trim();
      if (motivo.length < 5) return this._msg('Informe o motivo (pelo menos 5 caracteres).', true);
      if (!window.confirm(pergunta)) return;
      b.disabled = true; this._msg('Gravando…');
      try { const o = await this._req('POST', '/numeracao/' + n.id + '/' + caminho, { motivo }); await this._abrirSalva(n.id, feito(o.resumo)); if (window.EdificacoesCadastro) EdificacoesCadastro.recarregar(); }
      catch (er) { b.disabled = false; this._msg(er.message.charAt(0).toUpperCase() + er.message.slice(1) + '.', true); }
    }; };
    acao('np-aplicar', 'aplicar', 'Gravar no cadastro os números desta numeração? Só muda o que está diferente; fica no histórico e pode ser desfeito aqui.',
      s => 'Aplicado ao cadastro: ' + plural(s.lotes.gravar, 'lote gravado', 'lotes gravados') + ' e ' + plural(s.edificacoes.gravar, 'edificação gravada', 'edificações gravadas') + '; ' + (s.lotes.iguais + s.edificacoes.iguais) + ' já estavam iguais' +
        (s.lotes.retirados + s.edificacoes.retiradas ? '; ' + (s.lotes.retirados + s.edificacoes.retiradas) + ' fora do cadastro' : '') + '.');
    acao('np-desfazer', 'desfazer', 'Desfazer a aplicação desta numeração? Volta ao número anterior só o que ainda está com o número aplicado.',
      s => 'Aplicação desfeita: ' + plural(s.lotes.voltar, 'lote voltou', 'lotes voltaram') + ' e ' + plural(s.edificacoes.voltar, 'edificação voltou', 'edificações voltaram') + ' ao número anterior' +
        (s.lotes.alterados_depois + s.edificacoes.alterados_depois ? '; ' + (s.lotes.alterados_depois + s.edificacoes.alterados_depois) + ' não voltaram porque foram alterados depois' : '') +
        (s.lotes.retirados + s.edificacoes.retiradas ? '; ' + (s.lotes.retirados + s.edificacoes.retiradas) + ' não estão mais no cadastro (ou o campo do BIC mudou)' : '') + '.');
    document.getElementById('np-linhas').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (!tr) return; const c = cam.get(Number(tr.dataset.id)); if (!c) return this._msg('Este lote não está mais no cadastro.', true);
      document.querySelectorAll('#np-linhas tr.np-sel').forEach(x => x.classList.remove('np-sel')); tr.classList.add('np-sel');
      cam.forEach(x => x.setStyle({ color: '#fff', weight: 1.5 })); c.setStyle({ color: '#111', weight: 3 }); c.bringToFront();
      m.fitBounds(c.getBounds().pad(1.2), { maxZoom: 19, paddingBottomRight: [Math.min(490, m.getSize().x / 2), 0], animate: false }); };
    document.getElementById('np-csv2').onclick = () => {
      const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
      const txt = '\ufeff' + ['logradouro;lote;inscricao;lado;numero_definido;numero_no_cadastro;situacao'].concat(n.itens.map(i => [q(n.logradouro), q(i.cod_lote), q(i.inscricao), i.lado, i.numero, q(i.atual), q(SIT[i.situacao])].join(';'))).join('\r\n') + '\r\n';
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = 'numeracao-predial-comparacao.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  },
};
window.NumeracaoPredial = NumeracaoPredial;

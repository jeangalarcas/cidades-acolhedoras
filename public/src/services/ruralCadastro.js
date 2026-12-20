/**
 * SGA — Cadastro rural e ITR, etapa 1 (public/src/services/ruralCadastro.js)
 *
 * • Imóveis rurais: desenho da geometria no mapa e os dados do imóvel (código, denominação, NIRF/CIB, INCRA/SNCR, CCIR,
 *   SIGEF, CAR e situação, matrícula, área documental); proprietários com as pessoas do BIC (dado pessoal só para o
 *   administrador e os técnicos responsáveis); ficha com o cálculo do ITR.
 * • Uso do solo e valor da terra nua: categorias (VTN por hectare; tributável, aproveitável, efetivamente utilizada) e as
 *   geometrias de uso do solo de cada categoria, desenhadas no mapa (sem sobreposição).
 * • Faixas e alíquotas: faixas de área total (ha) e de grau de utilização (%), alíquota de cada combinação e valor mínimo,
 *   cadastrados pelo administrador (o sistema não traz tabela nenhuma).
 * • ITR: pelo imóvel clicado no mapa e pela simulação de um desenho (nada é gravado). Lei nº 9.393/1996, arts. 10 e 11.
 * Servidor: server/routes/rural.js e server/itr.js.
 */
window.RuralCadastro = {
  _s: null,
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _n(v, c) { return v == null || !isFinite(v) ? '—' : this._C().num(v, c == null ? 2 : c); },
  async _req(metodo, caminho, corpo) {
    const C = this._C();
    const r = await fetch(C._API + '/api/rural/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('rur-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _css() {
    if (document.getElementById('rur-css')) return;
    const s = document.createElement('style'); s.id = 'rur-css';
    s.textContent = ['.rur-abas{display:flex;gap:4px;margin:4px 0 8px;flex-wrap:wrap}', '.rur-abas button.on{background:#2f6b2f;color:#fff}', '.rur-caixa{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}',
      'table.rur-t{border-collapse:collapse;width:100%;font-size:12.5px}', '.rur-t th,.rur-t td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:top}', '.rur-t th{background:#f4f6f5}',
      '.rur-t td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}', '.rur-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}', '.rur-rol{max-height:260px;overflow:auto}',
      'select,input[type=text]{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit}', '.rur-cor{display:inline-block;width:12px;height:12px;border-radius:2px;vertical-align:middle;border:1px solid #888}']
      .map(r => '#rur-modal ' + r).join('');
    document.head.appendChild(s);
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(aba) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar o cadastro rural.', true);
    this._css();
    let cats;
    try { cats = (await this._req('GET', '/categorias')).itens; }
    catch (e) { return C._status(e.status === 503 ? 'O cadastro rural ainda não foi habilitado neste ambiente.' : 'Cadastro rural: ' + e.message, true); }
    this._s = Object.assign(this._s || {}, { adm: await C._admin(), cats, aba: aba || (this._s && this._s.aba) || 'imoveis' });
    let d = document.getElementById('rur-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'rur-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Cadastro rural e ITR</b><span style="flex:1"></span><button class="cdt-b" id="rur-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="rur-abas"><button class="cdt-b" data-aba="imoveis">Imóveis rurais</button><button class="cdt-b" data-aba="usos">Uso do solo e valor da terra nua</button><button class="cdt-b" data-aba="faixas">Faixas e alíquotas</button><button class="cdt-b" data-aba="simular">Simular ITR</button></div>' +
      '<div class="rl-msg" id="rur-msg" style="font-size:12.5px;min-height:16px"></div><div id="rur-corpo"></div></div></div>';
    d.querySelector('#rur-fechar').onclick = () => this.fechar();
    d.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
    await this._camadas();
    await this._aba(this._s.aba);
  },
  fechar() { const d = document.getElementById('rur-modal'); if (d) d.remove(); this._fimMapa(); },
  _ocultar(on) { const d = document.getElementById('rur-modal'); if (d) d.style.display = on ? 'none' : ''; },
  async _aba(a) {
    this._s.aba = a; this._msg('');
    document.querySelectorAll('#rur-modal [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === a));
    return ({ imoveis: () => this._abaImoveis(), usos: () => this._abaUsos(), faixas: () => this._abaFaixas(), simular: () => this._abaSimular() })[a]();
  },
  /** camadas no mapa: uso do solo (cor da categoria) e imóveis rurais (contorno) */
  async _camadas() {
    const m = this._m(); if (!m) return;
    let us, im; try { [us, im] = await Promise.all([this._req('GET', '/usos'), this._req('GET', '/imoveis')]); } catch (_) { return; }
    this._s.imoveis = im.features; this._s.usos = us.features;
    if (this._lUsos) m.removeLayer(this._lUsos); if (this._lIm) m.removeLayer(this._lIm);
    this._lUsos = L.geoJSON(us, { style: f => ({ color: f.properties.cor || '#6a8f3a', weight: 1, fillColor: f.properties.cor || '#6a8f3a', fillOpacity: 0.35 }), interactive: false }).addTo(m);
    this._lIm = L.geoJSON(im, { style: { color: '#b35c00', weight: 2.5, fill: false }, interactive: false }).addTo(m);
  },

  /* ── imóveis rurais ───────────────────────────────────────────────────── */
  async _abaImoveis() {
    const s = this._s, el = document.getElementById('rur-corpo'), E = x => this.esc(x);
    await this._camadas(); const fs = s.imoveis || [];
    el.innerHTML = '<div class="rur-caixa"><div class="rur-lin">' + (s.adm ? '<button class="cdt-b cdt-pri" id="rur-novo">＋ Novo imóvel (desenhar no mapa)</button>' : '') +
      '<button class="cdt-b" id="rur-clique">🖱 Calcular o ITR de um imóvel do mapa</button></div>' +
      (fs.length ? '<div class="rur-rol"><table class="rur-t" id="rur-tab-im"><thead><tr><th>Código</th><th>Denominação</th><th>Área (ha)</th><th>CAR</th><th>SIGEF</th><th></th></tr></thead><tbody>' +
        fs.map(f => { const p = f.properties; return '<tr data-id="' + p.id + '"><td>' + E(p.codigo) + '</td><td>' + E(p.denominacao || '—') + '</td><td class="n">' + this._n(p.area_ha, 4) + '</td><td>' + E(p.car_codigo || '—') + '</td><td>' + E(p.sigef || '—') +
          '</td><td style="white-space:nowrap"><button class="cdt-b" data-rficha="' + p.id + '">Ficha e ITR</button> <button class="cdt-b" data-rloc="' + p.id + '" title="Localizar">🔍</button></td></tr>'; }).join('') + '</tbody></table></div>'
        : '<div class="cdt-nota">Nenhum imóvel rural cadastrado.' + (s.adm ? ' Use “Novo imóvel” e desenhe a divisa no mapa.' : '') + '</div>') + '</div><div id="rur-ficha"></div>';
    if (el.querySelector('#rur-novo')) el.querySelector('#rur-novo').onclick = () => this._desenhar('Clique nos vértices da divisa do imóvel.', g => this._formImovel(null, g));
    el.querySelector('#rur-clique').onclick = () => this._clique('Clique no imóvel rural.', async ll => {
      try { const r = await this._req('GET', '/imoveis/ponto?lon=' + ll.lng + '&lat=' + ll.lat); await this._ficha(r.id); } catch (e) { this._msg(e.message, true); }
    });
    el.querySelectorAll('[data-rficha]').forEach(b => { b.onclick = () => this._ficha(+b.dataset.rficha); });
    el.querySelectorAll('[data-rloc]').forEach(b => { b.onclick = () => { const f = fs.find(x => x.properties.id === +b.dataset.rloc); this._ocultar(true); this._voltar('Imóvel ' + f.properties.codigo); this._m().fitBounds(L.geoJSON(f).getBounds(), { maxZoom: 17 }); }; });
  },
  CAMPOS: [['codigo', 'Código *', 120], ['denominacao', 'Denominação', 220], ['nirf_cib', 'NIRF/CIB (Receita Federal)', 130], ['incra_sncr', 'Código do imóvel no INCRA (SNCR)', 170], ['ccir', 'CCIR', 130],
           ['sigef', 'Certificação SIGEF', 220], ['car_codigo', 'Registro no CAR', 260], ['car_situacao', 'Situação no CAR', 120], ['matricula', 'Matrícula e cartório', 260], ['area_documental_ha', 'Área documental (ha)', 100], ['localidade', 'Localidade', 200]],
  _formImovel(x, geometria) {
    const el = document.getElementById('rur-ficha'), E = v => this.esc(v), o = x || {};
    el.innerHTML = '<div class="rur-caixa" id="rur-fim"><b>' + (x ? 'Corrigir o imóvel ' + E(x.codigo) : 'Novo imóvel rural') + '</b>' + (geometria ? ' <span class="cdt-cinza">(divisa desenhada: ' + (geometria.coordinates[0].length - 1) + ' vértices)</span>' : '') +
      '<div class="cdt-nota">Os códigos do INCRA, do SIGEF e do CAR são guardados como constam nos documentos.</div>' +
      '<div class="rur-lin">' + this.CAMPOS.map(([k, t, w]) => '<label>' + E(t) + ' <input type="text" data-rc="' + k + '" style="width:' + w + 'px" value="' + E(o[k] == null ? '' : (k === 'area_documental_ha' ? String(o[k]).replace('.', ',') : o[k])) + '"></label>').join('') + '</div>' +
      '<div class="rur-lin"><label>Observação <input type="text" data-rc="observacao" maxlength="2000" style="width:460px" value="' + E(o.observacao || '') + '"></label></div>' +
      '<div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-fok">Gravar</button><button class="cdt-b" id="rur-fno">Cancelar</button></div></div>';
    el.querySelector('#rur-fno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#rur-fok').onclick = async () => {
      const c = {}; el.querySelectorAll('[data-rc]').forEach(i => { c[i.dataset.rc] = i.value.trim(); }); if (geometria) c.geometry = geometria;
      try {
        const r = x ? await this._req('PUT', '/imovel/' + x.id, c) : await this._req('POST', '/imoveis', c);
        await this._abaImoveis(); await this._ficha(r.id);
        this._msg('Imóvel ' + c.codigo + ' gravado.' + (r.avisos && r.avisos.length ? ' Atenção: ' + r.avisos.join('; ') + '.' : ''));
      } catch (e) { this._msg(e.message, true); }
    };
  },
  async _ficha(id) {
    const el = document.getElementById('rur-ficha'), E = x => this.esc(x), s = this._s; if (!el) return;
    let x; try { x = await this._req('GET', '/imovel/' + id); } catch (e) { return this._msg(e.message, true); }
    const lin = (t, v) => '<tr><th style="width:30%">' + t + '</th><td>' + v + '</td></tr>';
    el.innerHTML = '<div class="rur-caixa" id="rur-fic"><b>Imóvel rural ' + E(x.codigo) + (x.denominacao ? ' — ' + E(x.denominacao) : '') + '</b><table class="rur-t"><tbody>' +
      lin('Área (desenho)', this._n(x.area_ha, 4) + ' ha · perímetro ' + this._n(x.perimetro_m, 2) + ' m') + lin('Área documental', x.area_documental_ha == null ? '—' : this._n(x.area_documental_ha, 4) + ' ha') +
      lin('NIRF/CIB', E(x.nirf_cib || '—')) + lin('INCRA (SNCR) · CCIR', E(x.incra_sncr || '—') + ' · ' + E(x.ccir || '—')) + lin('SIGEF', E(x.sigef || '—')) +
      lin('CAR', E(x.car_codigo || '—') + (x.car_situacao ? ' · situação: ' + E(x.car_situacao) : '')) + lin('Matrícula', E(x.matricula || '—')) + lin('Localidade', E(x.localidade || '—')) +
      (x.observacao ? lin('Observação', E(x.observacao)) : '') + lin('Atualizado', new Date(x.atualizado_em).toLocaleString('pt-BR') + ' por ' + E(x.atualizado_por_email || '')) + '</tbody></table>' +
      (s.adm ? '<div class="rur-lin"><button class="cdt-b" id="rur-ed">Corrigir dados</button><button class="cdt-b" id="rur-redes">Redesenhar a divisa</button><button class="cdt-b" id="rur-ex">Excluir</button></div>' : '') +
      '<div id="rur-pes"></div><div id="rur-itr"><div class="cdt-nota">Calculando o ITR…</div></div></div>';
    if (s.adm) {
      el.querySelector('#rur-ed').onclick = () => this._formImovel(x, null);
      el.querySelector('#rur-redes').onclick = () => this._desenhar('Clique nos vértices da nova divisa.', g => this._formImovel(x, g));
      el.querySelector('#rur-ex').onclick = () => this._excluir('/imovel/' + x.id, 'o imóvel ' + x.codigo, async () => { el.innerHTML = ''; await this._abaImoveis(); });
    }
    this._pessoas(x.id);
    try { this._itr(await this._req('GET', '/imovel/' + x.id + '/itr'), document.getElementById('rur-itr')); } catch (e) { document.getElementById('rur-itr').innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; }
  },
  _excluir(rota, rotulo, depois) {
    const el = document.getElementById(this._s.aba === 'usos' ? 'rur-uform' : 'rur-ficha'), E = x => this.esc(x);
    const box = document.createElement('div'); box.className = 'rur-caixa'; box.id = 'rur-xcx';
    box.innerHTML = '<b>Excluir ' + E(rotulo) + '</b><div class="cdt-nota">Sai das listas e dos cálculos, mas fica guardado com quem excluiu e o motivo.</div><div class="rur-lin"><label>Motivo <input type="text" id="rur-xmot" maxlength="300" style="width:300px"></label><button class="cdt-b cdt-pri" id="rur-xok">Excluir</button><button class="cdt-b" id="rur-xno">Cancelar</button></div>';
    el.prepend(box);
    box.querySelector('#rur-xno').onclick = () => box.remove();
    box.querySelector('#rur-xok').onclick = async () => {
      try { await this._req('DELETE', rota, { motivo: box.querySelector('#rur-xmot').value.trim() }); box.remove(); this._msg(rotulo.charAt(0).toUpperCase() + rotulo.slice(1) + ' excluído.'); await depois(); }
      catch (e) { this._msg(e.message, true); }
    };
  },
  /** proprietários: dado pessoal só para o administrador e os técnicos responsáveis */
  async _pessoas(id) {
    const el = document.getElementById('rur-pes'), E = x => this.esc(x); if (!el) return;
    let r; try { r = await this._req('GET', '/imovel/' + id + '/pessoas'); } catch (e) { el.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    if (r.restrito) { el.innerHTML = '<div class="rur-caixa" id="rur-pescx"><b>Proprietários e possuidores</b><div class="cdt-nota">' + r.quantidade + ' pessoa(s) ligada(s). Os dados pessoais só aparecem para o administrador e os técnicos responsáveis indicados.</div></div>'; return; }
    const PAP = { proprietario: 'proprietário', coproprietario: 'coproprietário', possuidor: 'possuidor', usufrutuario: 'usufrutuário', responsavel: 'responsável' };
    el.innerHTML = '<div class="rur-caixa" id="rur-pescx"><b>Proprietários e possuidores</b> <span class="cdt-cinza">(dado pessoal: cada consulta fica registrada)</span>' +
      (r.itens.length ? '<table class="rur-t" id="rur-tab-pes"><thead><tr><th>Nome</th><th>CPF/CNPJ</th><th>Papel</th><th>%</th><th></th></tr></thead><tbody>' + r.itens.map(p => '<tr><td>' + E(p.nome) + '</td><td>' + E(p.cpf_cnpj_formatado || '—') + '</td><td>' + E(PAP[p.papel] || p.papel) +
        '</td><td class="n">' + (p.percentual == null ? '—' : this._n(p.percentual, 3)) + '</td><td><button class="cdt-b" data-rpx="' + p.vinculo_id + '">Retirar</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhuma pessoa ligada.</div>') +
      '<div class="rur-lin"><select id="rur-ptipo"><option value="F">pessoa física</option><option value="J">pessoa jurídica</option></select><input type="text" id="rur-pnome" placeholder="nome" style="width:200px"><input type="text" id="rur-pdoc" placeholder="CPF ou CNPJ" style="width:150px">' +
      '<select id="rur-ppapel">' + Object.keys(PAP).map(k => '<option value="' + k + '">' + PAP[k] + '</option>').join('') + '</select><input type="text" id="rur-pperc" placeholder="%" style="width:60px"><button class="cdt-b" id="rur-padd">Ligar pessoa</button></div></div>';
    el.querySelector('#rur-padd').onclick = async () => {
      const q = s => el.querySelector(s).value.trim();
      try { await this._req('POST', '/imovel/' + id + '/pessoas', { pessoa: { tipo: q('#rur-ptipo'), nome: q('#rur-pnome'), cpf_cnpj: q('#rur-pdoc') }, papel: q('#rur-ppapel'), percentual: q('#rur-pperc') }); this._msg('Pessoa ligada ao imóvel.'); await this._pessoas(id); }
      catch (e) { this._msg(e.message, true); }
    };
    el.querySelectorAll('[data-rpx]').forEach(b => { b.onclick = async () => { try { await this._req('DELETE', '/imovel/' + id + '/pessoas/' + b.dataset.rpx); this._msg('Pessoa retirada do imóvel.'); await this._pessoas(id); } catch (e) { this._msg(e.message, true); } }; });
  },
  _faixaTxt(f, un) { if (!f) return '—'; const n = v => (v == null || Number.isNaN(v) ? '?' : String(v).replace('.', ',')); return f.indice === 0 && f.de === 0 ? (f.ate == null ? 'qualquer' : 'até ' + n(f.ate) + un) : 'mais de ' + n(f.de) + un + (f.ate == null ? '' : ' até ' + n(f.ate) + un); },
  /** resultado do ITR (imóvel ou simulação) */
  _itr(r, el) {
    const c = r.calculo, E = x => this.esc(x), sim = v => (v ? 'sim' : 'não');
    const lin = (t, v, id) => '<tr' + (id ? ' id="' + id + '"' : '') + '><th style="width:38%">' + t + '</th><td>' + v + '</td></tr>';
    el.innerHTML = '<div class="rur-caixa" id="rur-res"><b>ITR ' + (r.simulacao ? 'da simulação (nada foi gravado)' : 'do imóvel ' + E(r.imovel.codigo)) + '</b>' +
      (c.avisos.length ? '<div class="cdt-aviso" id="rur-avisos">' + c.avisos.map(E).join(' · ') + '</div>' : '') + '<table class="rur-t"><tbody>' +
      lin('Área total', this._n(c.area_total_ha, 4) + ' ha' + (c.area_sem_uso_ha > 0 ? ' (' + this._n(c.area_sem_uso_ha, 4) + ' ha sem uso do solo)' : '')) + lin('Área tributável', this._n(c.area_tributavel_ha, 4) + ' ha') +
      lin('Área aproveitável', this._n(c.area_aproveitavel_ha, 4) + ' ha') + lin('Área efetivamente utilizada', this._n(c.area_utilizada_ha, 4) + ' ha') +
      lin('Grau de utilização (GU)', c.gu_pct == null ? 'sem área aproveitável' : this._n(c.gu_pct, 2) + '%', 'rur-gu') + lin('Valor da terra nua (VTN)', 'R$ ' + this._n(c.vtn), 'rur-vtn') +
      lin('VTN tributável (VTNt = VTN × área tributável ÷ área total)', 'R$ ' + this._n(c.vtnt), 'rur-vtnt') + lin('Faixa de área / de GU', this._faixaTxt(c.faixa_area, ' ha') + ' / ' + this._faixaTxt(c.faixa_gu, '%')) +
      lin('Alíquota', c.aliquota_pct == null ? '—' : this._n(c.aliquota_pct, 2) + '%', 'rur-ali') +
      lin('Valor do ITR', c.itr == null ? '—' : '<b>R$ ' + this._n(c.itr) + '</b>' + (c.minimo_aplicado ? ' (valor mínimo; o cálculo deu R$ ' + this._n(c.itr_calculado) + ')' : ''), 'rur-val') + '</tbody></table>' +
      (c.por_categoria.length ? '<table class="rur-t" id="rur-tab-cat" style="margin-top:6px"><thead><tr><th>Uso do solo (categoria)</th><th>Área (ha)</th><th>VTN/ha (R$)</th><th>VTN (R$)</th><th>Tributável</th><th>Aproveitável</th><th>Utilizada</th></tr></thead><tbody>' +
        c.por_categoria.map(x => '<tr><td><span class="rur-cor" style="background:' + E(x.cor || '#6a8f3a') + '"></span> ' + E(x.nome) + '</td><td class="n">' + this._n(x.area_ha, 4) + '</td><td class="n">' + this._n(x.vtn_ha) + '</td><td class="n">' + this._n(x.vtn) +
          '</td><td>' + sim(x.tributavel) + '</td><td>' + sim(x.aproveitavel) + '</td><td>' + sim(x.utilizada) + '</td></tr>').join('') + '</tbody></table>' : '') +
      '<div class="cdt-cinza" style="font-size:11.5px;margin-top:4px">Cálculo pelas categorias de uso do solo, faixas e alíquotas cadastradas no SGA' + (r.config && r.config.base_legal ? ' (' + E(r.config.base_legal) + ')' : '') + '; definições da Lei nº 9.393/1996, arts. 10 e 11. Áreas no plano UTM.</div></div>';
  },

  /* ── uso do solo e valor da terra nua ─────────────────────────────────── */
  async _abaUsos() {
    const s = this._s, el = document.getElementById('rur-corpo'), E = x => this.esc(x), sim = v => (v ? 'sim' : 'não');
    let cats; try { cats = s.cats = (await this._req('GET', '/categorias')).itens; } catch (e) { el.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    await this._camadas(); const us = s.usos || [];
    el.innerHTML = '<div class="rur-caixa"><b>Categorias (zoneamento) do valor da terra nua</b><div class="cdt-nota">Cada categoria diz o VTN por hectare e se a área é tributável, aproveitável e efetivamente utilizada (art. 10, § 1º, da Lei nº 9.393/1996). Os valores são do município.</div>' +
      (cats.length ? '<table class="rur-t" id="rur-tab-cat2"><thead><tr><th>Categoria</th><th>VTN (R$/ha)</th><th>Tributável</th><th>Aproveitável</th><th>Utilizada</th><th>Geometrias</th><th>Área (ha)</th><th></th></tr></thead><tbody>' +
        cats.map(c => '<tr data-id="' + c.id + '"><td><span class="rur-cor" style="background:' + E(c.cor || '#6a8f3a') + '"></span> ' + E(c.nome) + '</td><td class="n">' + this._n(c.vtn_ha) + '</td><td>' + sim(c.tributavel) + '</td><td>' + sim(c.aproveitavel) + '</td><td>' + sim(c.utilizada) +
          '</td><td class="n">' + c.usos + '</td><td class="n">' + this._n(c.area_ha, 4) + '</td><td style="white-space:nowrap">' + (s.adm ? '<button class="cdt-b" data-rced="' + c.id + '">Corrigir</button> <button class="cdt-b" data-rcex="' + c.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhuma categoria cadastrada.</div>') +
      (s.adm ? '<div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-cnova">＋ Nova categoria</button></div>' : '') + '</div>' +
      '<div class="rur-caixa"><b>Geometrias de uso do solo</b> <span class="cdt-cinza">(' + us.length + ')</span>' + (s.adm && cats.length ? '<div class="rur-lin"><label>Categoria <select id="rur-ucat">' + cats.map(c => '<option value="' + c.id + '">' + E(c.nome) + '</option>').join('') + '</select></label>' +
        '<label>Descrição <input type="text" id="rur-udesc" style="width:200px"></label><button class="cdt-b cdt-pri" id="rur-unovo">✏ Desenhar uso do solo</button></div>' : '') +
      (us.length ? '<div class="rur-rol"><table class="rur-t" id="rur-tab-uso"><thead><tr><th>Nº</th><th>Categoria</th><th>Descrição</th><th>Área (ha)</th><th></th></tr></thead><tbody>' + us.map(f => { const p = f.properties; return '<tr data-id="' + p.id + '"><td class="n">' + p.id + '</td><td>' + E(p.categoria) + '</td><td>' + E(p.descricao || '—') + '</td><td class="n">' + this._n(p.area_ha, 4) +
        '</td><td>' + (s.adm ? '<button class="cdt-b" data-rux="' + p.id + '">Excluir</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') + '</div><div id="rur-uform"></div>';
    if (el.querySelector('#rur-cnova')) el.querySelector('#rur-cnova').onclick = () => this._formCat(null);
    el.querySelectorAll('[data-rced]').forEach(b => { b.onclick = () => this._formCat(cats.find(c => c.id === +b.dataset.rced)); });
    el.querySelectorAll('[data-rcex]').forEach(b => { b.onclick = () => this._excluir('/categoria/' + b.dataset.rcex, 'a categoria', () => this._abaUsos()); });
    el.querySelectorAll('[data-rux]').forEach(b => { b.onclick = () => this._excluir('/uso/' + b.dataset.rux, 'o uso do solo nº ' + b.dataset.rux, () => this._abaUsos()); });
    if (el.querySelector('#rur-unovo')) el.querySelector('#rur-unovo').onclick = () => {
      const cid = +el.querySelector('#rur-ucat').value, desc = el.querySelector('#rur-udesc').value.trim();
      this._desenhar('Clique nos vértices da área de uso do solo.', async g => {
        try { const r = await this._req('POST', '/usos', { categoria_id: cid, descricao: desc, geometry: g }); await this._abaUsos(); this._msg('Uso do solo nº ' + r.id + ' gravado (' + this._n(r.area_ha, 4) + ' ha).'); }
        catch (e) { this._msg(e.message, true); }
      });
    };
  },
  _formCat(x) {
    const el = document.getElementById('rur-uform'), E = v => this.esc(v), o = x || { nome: '', vtn_ha: '', tributavel: true, aproveitavel: true, utilizada: false, cor: '#6a8f3a' };
    const ck = (k, t) => '<label><input type="checkbox" data-rck="' + k + '"' + (o[k] ? ' checked' : '') + '> ' + t + '</label>';
    el.innerHTML = '<div class="rur-caixa" id="rur-fcat"><b>' + (x ? 'Corrigir a categoria' : 'Nova categoria') + '</b><div class="rur-lin"><label>Nome <input type="text" id="rur-cnome" maxlength="120" style="width:220px" value="' + E(o.nome) + '"></label>' +
      '<label>VTN (R$/ha) <input type="text" id="rur-cvtn" style="width:110px" value="' + E(o.vtn_ha === '' ? '' : String(o.vtn_ha).replace('.', ',')) + '"></label><label>Cor <input type="color" id="rur-ccor" value="' + E(o.cor || '#6a8f3a') + '"></label></div>' +
      '<div class="rur-lin">' + ck('tributavel', 'tributável') + ck('aproveitavel', 'aproveitável') + ck('utilizada', 'efetivamente utilizada') + '<label>Fonte <input type="text" id="rur-cfonte" style="width:240px" value="' + E(o.fonte || '') + '"></label></div>' +
      '<div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-cok">Gravar</button><button class="cdt-b" id="rur-cno">Cancelar</button></div></div>';
    el.querySelector('#rur-cno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#rur-cok').onclick = async () => {
      const c = { nome: el.querySelector('#rur-cnome').value, vtn_ha: el.querySelector('#rur-cvtn').value, cor: el.querySelector('#rur-ccor').value, fonte: el.querySelector('#rur-cfonte').value };
      el.querySelectorAll('[data-rck]').forEach(i => { c[i.dataset.rck] = i.checked; });
      try { x ? await this._req('PUT', '/categoria/' + x.id, c) : await this._req('POST', '/categorias', c); el.innerHTML = ''; await this._abaUsos(); this._msg('Categoria “' + c.nome.trim() + '” gravada.'); }
      catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── faixas e alíquotas ───────────────────────────────────────────────── */
  async _abaFaixas() {
    const s = this._s, el = document.getElementById('rur-corpo'), E = x => this.esc(x), adm = s.adm;
    let r; try { r = await this._req('GET', '/itr/config'); } catch (e) { el.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const c = r.config || { faixas_area: [{ de: 0, ate: null }], faixas_gu: [{ de: 0, ate: null }], aliquotas: [[null]], valor_minimo: null, base_legal: '' };
    const st = this._fx = { fa: c.faixas_area.map(f => Object.assign({}, f)), fg: c.faixas_gu.map(f => Object.assign({}, f)), al: c.aliquotas.map(l => l.slice()) };
    const ro = adm ? '' : ' readonly', n = v => (v == null ? '' : String(v).replace('.', ','));
    el.innerHTML = '<div class="rur-caixa" id="rur-fx"><div class="cdt-nota">Faixas e alíquotas do ITR do município (o sistema não traz tabela nenhuma). Cada faixa vale para “mais de início até fim”; a primeira começa em 0 e a última pode ficar sem fim. ' +
      'Sem área aproveitável, vale a faixa de grau de utilização mais alta (Lei nº 9.393/1996, art. 11, § 1º).</div><div id="rur-fxed"></div>' +
      '<div class="rur-lin"><label>Valor mínimo do imposto (R$) <input type="text" id="rur-fxmin" style="width:90px"' + ro + ' value="' + E(n(c.valor_minimo)) + '"></label><label>Base legal <input type="text" id="rur-fxlei" style="width:340px"' + ro + ' value="' + E(c.base_legal || '') + '"></label></div>' +
      (r.config ? '<div class="cdt-cinza" style="font-size:12px">Gravadas por ' + E(r.config.atualizado_por_email || '') + ' em ' + new Date(r.config.atualizado_em).toLocaleString('pt-BR') + '</div>' : '<div class="cdt-cinza" style="font-size:12px">Ainda não há faixas: o ITR não é calculado.</div>') +
      (adm ? '<div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-fxok">Gravar</button></div>' : '') + '</div>';
    const desenha = () => {
      const box = el.querySelector('#rur-fxed'), lab = (f, i, l, un) => this._faixaTxt(Object.assign({ indice: i }, f), un);
      const faixas = (k, nome, un) => '<div><b style="font-size:12.5px">' + nome + '</b>' + st[k].map((f, i) => '<div class="rur-lin" data-fx="' + k + '"><span style="width:20px">' + (i + 1) + '.</span><label>mais de <input type="text" data-de style="width:70px"' + ro + ' value="' + n(f.de) + '"></label><label>até <input type="text" data-ate style="width:70px"' + ro + ' placeholder="sem fim" value="' + n(f.ate) + '"></label> ' + un + '</div>').join('') +
        (adm ? '<button class="cdt-b" data-fxmais="' + k + '">＋ faixa</button> <button class="cdt-b" data-fxmenos="' + k + '">− última</button>' : '') + '</div>';
      box.innerHTML = '<div class="rur-lin" style="align-items:flex-start;gap:24px">' + faixas('fa', 'Faixas de área total', 'ha') + faixas('fg', 'Faixas de grau de utilização', '%') + '</div>' +
        '<b style="font-size:12.5px">Alíquotas (%)</b><table class="rur-t" id="rur-tab-ali"><thead><tr><th>Área \\ GU</th>' + st.fg.map((f, j) => '<th data-rotg="' + j + '">' + E(lab(f, j, st.fg, '%')) + '</th>').join('') + '</tr></thead><tbody>' +
        st.fa.map((f, i) => '<tr><th data-rota="' + i + '">' + E(lab(f, i, st.fa, ' ha')) + '</th>' + st.fg.map((g, j) => '<td><input type="text" data-al="' + i + ',' + j + '" style="width:60px"' + ro + ' value="' + n((st.al[i] || [])[j]) + '"></td>').join('') + '</tr>').join('') + '</tbody></table>';
      box.querySelectorAll('[data-fxmais]').forEach(b => { b.onclick = () => { ler(); const l = st[b.dataset.fxmais], u = l[l.length - 1]; if (u.ate == null) u.ate = u.de + (b.dataset.fxmais === 'fg' ? 10 : 50); l.push({ de: u.ate, ate: null }); desenha(); }; });
      box.querySelectorAll('[data-fxmenos]').forEach(b => { b.onclick = () => { ler(); const l = st[b.dataset.fxmenos]; if (l.length > 1) { l.pop(); l[l.length - 1].ate = null; } desenha(); }; });
      // ao mudar uma faixa, só os rótulos da tabela mudam: refazer a tabela tiraria o campo seguinte de quem está digitando
      box.querySelectorAll('[data-fx] input').forEach(i => { i.onchange = () => { ler(); rotulos(); }; });
    };
    const rotulos = () => {
      el.querySelectorAll('[data-rotg]').forEach(t => { t.textContent = this._faixaTxt(Object.assign({ indice: +t.dataset.rotg }, st.fg[+t.dataset.rotg]), '%'); });
      el.querySelectorAll('[data-rota]').forEach(t => { t.textContent = this._faixaTxt(Object.assign({ indice: +t.dataset.rota }, st.fa[+t.dataset.rota]), ' ha'); });
    };
    const num = v => { const t = String(v).trim(); return t === '' ? null : Number(t.replace(/\./g, '').replace(',', '.')); };
    const ler = () => {
      ['fa', 'fg'].forEach(k => { el.querySelectorAll('[data-fx="' + k + '"]').forEach((r, i) => { st[k][i] = { de: num(r.querySelector('[data-de]').value), ate: num(r.querySelector('[data-ate]').value) }; }); });
      const al = st.fa.map(() => st.fg.map(() => null)); el.querySelectorAll('[data-al]').forEach(i => { const [a, b] = i.dataset.al.split(',').map(Number); if (al[a]) al[a][b] = i.value.trim() === '' ? null : i.value.trim(); }); st.al = al;
    };
    desenha();
    if (el.querySelector('#rur-fxok')) el.querySelector('#rur-fxok').onclick = async () => {
      ler();
      try { await this._req('PUT', '/itr/config', { faixas_area: st.fa, faixas_gu: st.fg, aliquotas: st.al, valor_minimo: el.querySelector('#rur-fxmin').value, base_legal: el.querySelector('#rur-fxlei').value }); await this._abaFaixas(); this._msg('Faixas e alíquotas gravadas.'); }
      catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── simulação ────────────────────────────────────────────────────────── */
  _abaSimular() {
    const el = document.getElementById('rur-corpo');
    el.innerHTML = '<div class="rur-caixa"><div class="cdt-nota">Desenhe uma propriedade no mapa: o SGA calcula área, grau de utilização, valor da terra nua, alíquota e ITR com as geometrias de uso do solo e as faixas cadastradas. Nada é gravado.</div>' +
      '<div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-sdes">✏ Desenhar a propriedade</button></div></div><div id="rur-sres"></div>';
    el.querySelector('#rur-sdes').onclick = () => this._desenhar('Clique nos vértices da propriedade simulada.', async g => {
      try { this._itr(await this._req('POST', '/itr/simular', { geometry: g }), document.getElementById('rur-sres')); this._msg('Simulação calculada; nada foi gravado.'); }
      catch (e) { this._msg(e.message, true); }
    });
  },

  /* ── mapa: clique e desenho ───────────────────────────────────────────── */
  _barra(html) {
    const b = document.createElement('div'); b.id = 'rur-barra'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = html; (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b); return b;
  },
  _fimMapa() {
    const C = this._C(), m = this._m(); if (this._fimDes) { this._fimDes(); this._fimDes = null; }
    if (this._onClique && m) m.off('click', this._onClique); this._onClique = null;
    if (C) C._captura = null; if (m) m.getContainer().style.cursor = '';
    ['rur-barra', 'rur-volta'].forEach(id => { const b = document.getElementById(id); if (b) b.remove(); });
  },
  _voltar(titulo) {
    const b = this._barra('<b>' + this.esc(titulo) + '</b> <button class="cdt-b" id="rur-volta-b">Voltar ao cadastro rural</button>'); b.id = 'rur-volta';
    b.querySelector('#rur-volta-b').onclick = () => { b.remove(); this._ocultar(false); };
  },
  _clique(dica, feito) {
    const C = this._C(), m = this._m(); this._fimMapa(); this._ocultar(true); C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const b = this._barra('<b>' + this.esc(dica) + '</b> <button class="cdt-b" id="rur-cx">Cancelar</button>');
    this._onClique = e => { const ll = e.latlng; this._fimMapa(); setTimeout(() => m.closePopup(), 0); this._ocultar(false); feito(ll); };
    m.once('click', this._onClique);
    b.querySelector('#rur-cx').onclick = () => { this._fimMapa(); this._ocultar(false); };
  },
  /** desenho de polígono por cliques; feito(GeoJSON Polygon) */
  _desenhar(dica, feito) {
    const C = this._C(), m = this._m(); this._fimMapa(); this._ocultar(true); C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const pts = [], lin = L.polyline([], { color: '#2f6b2f', weight: 2, dashArray: '4 4' }).addTo(m), vs = L.layerGroup().addTo(m);
    const b = this._barra('<b>' + this.esc(dica) + '</b> <span id="rur-desn"></span> <button class="cdt-b cdt-pri" id="rur-desok">Concluir</button> <button class="cdt-b" id="rur-desdz">Desfazer o último</button> <button class="cdt-b" id="rur-desx">Cancelar</button>');
    const conta = () => { b.querySelector('#rur-desn').textContent = pts.length + ' vértice(s)'; b.querySelector('#rur-desok').disabled = pts.length < 3; };
    const redesenha = () => { lin.setLatLngs(pts.length > 2 ? pts.concat([pts[0]]) : pts); vs.clearLayers(); pts.forEach(p => vs.addLayer(L.circleMarker(p, { radius: 4, color: '#2f6b2f', fillOpacity: 1 }))); conta(); };
    const clique = e => { pts.push(e.latlng); setTimeout(() => m.closePopup(), 0); redesenha(); };
    this._fimDes = () => { m.off('click', clique); m.removeLayer(lin); m.removeLayer(vs); };
    m.on('click', clique); conta();
    b.querySelector('#rur-desdz').onclick = () => { pts.pop(); redesenha(); };
    b.querySelector('#rur-desx').onclick = () => { this._fimMapa(); this._ocultar(false); };
    b.querySelector('#rur-desok').onclick = () => { if (pts.length < 3) return; const c = pts.map(p => [p.lng, p.lat]); this._fimMapa(); this._ocultar(false); feito({ type: 'Polygon', coordinates: [c.concat([c[0]])] }); };
  },
};

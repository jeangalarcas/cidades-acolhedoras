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
    let r;
    try { r = await fetch(C._API + '/api/rural/' + C._ibge + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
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
      '<div class="rur-abas"><button class="cdt-b" data-aba="imoveis">Imóveis rurais</button><button class="cdt-b" data-aba="usos">Uso do solo e valor da terra nua</button><button class="cdt-b" data-aba="faixas">Faixas e alíquotas</button><button class="cdt-b" data-aba="simular">Simular ITR</button><button class="cdt-b" data-aba="massa">Cálculo em massa</button></div>' +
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
    return ({ imoveis: () => this._abaImoveis(), usos: () => this._abaUsos(), faixas: () => this._abaFaixas(), simular: () => this._abaSimular(), massa: () => this._abaMassa() })[a]();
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
    el.innerHTML = '<div class="rur-caixa"><div class="rur-lin">' + (s.adm ? '<button class="cdt-b cdt-pri" id="rur-novo">＋ Novo imóvel (desenhar no mapa)</button><button class="cdt-b" id="rur-imp">📥 Importar arquivo (SIGEF, CAR…)</button>' : '') +
      '<button class="cdt-b" id="rur-clique">🖱 Calcular o ITR de um imóvel do mapa</button></div>' +
      (fs.length ? '<div class="rur-rol"><table class="rur-t" id="rur-tab-im"><thead><tr><th>Código</th><th>Denominação</th><th>Área (ha)</th><th>CAR</th><th>SIGEF</th><th></th></tr></thead><tbody>' +
        fs.map(f => { const p = f.properties; return '<tr data-id="' + p.id + '"><td>' + E(p.codigo) + '</td><td>' + E(p.denominacao || '—') + '</td><td class="n">' + this._n(p.area_ha, 4) + '</td><td>' + E(p.car_codigo || '—') + '</td><td>' + E(p.sigef || '—') +
          '</td><td style="white-space:nowrap"><button class="cdt-b" data-rficha="' + p.id + '">Ficha e ITR</button> <button class="cdt-b" data-rloc="' + p.id + '" title="Localizar">🔍</button></td></tr>'; }).join('') + '</tbody></table></div>'
        : '<div class="cdt-nota">Nenhum imóvel rural cadastrado.' + (s.adm ? ' Use “Novo imóvel” e desenhe a divisa no mapa.' : '') + '</div>') + '</div><div id="rur-ficha"></div>';
    if (el.querySelector('#rur-novo')) el.querySelector('#rur-novo').onclick = () => this._desenhar('Clique nos vértices da divisa do imóvel.', g => this._formImovel(null, g));
    if (el.querySelector('#rur-imp')) el.querySelector('#rur-imp').onclick = () => this._importar();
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
    const ler = () => { const c = {}; el.querySelectorAll('[data-rc]').forEach(i => { c[i.dataset.rc] = i.value.trim(); }); if (geometria) c.geometry = geometria; return c; };
    const pronto = async r => { await this._abaImoveis(); await this._ficha(r.id); this._msg('Imóvel ' + ler().codigo + ' gravado.' + (r.avisos && r.avisos.length ? ' Atenção: ' + r.avisos.join('; ') + '.' : '')); };
    if (x) {                 // F008: corrigir um imóvel já gravado grava sozinho a cada mudança
      SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: el.querySelector('#rur-fok'), nao: el.querySelector('#rur-fno'), ler: () => ({ dados: ler() }),
        salvar: d => this._req('PUT', '/imovel/' + x.id, d), concluir: async (gravou, r) => { if (!gravou) { el.innerHTML = ''; return; } await pronto(r); } });
      return;
    }
    el.querySelector('#rur-fno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#rur-fok').onclick = async () => {
      try { await pronto(await this._req('POST', '/imoveis', ler())); } catch (e) { this._msg(e.message, true); }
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
      '<div class="rur-lin"><button class="cdt-b" id="rur-croq">🗺 Croqui de localização (imprimir ou PDF)</button><button class="cdt-b" id="rur-croqb">⬇ Baixar o croqui</button></div>' +
      '<div id="rur-pes"></div><div id="rur-itr"><div class="cdt-nota">Calculando o ITR…</div></div><div id="rur-anx"></div></div>';
    el.querySelector('#rur-croq').onclick = () => this.croqui(x.id, 'imprimir');
    el.querySelector('#rur-croqb').onclick = () => this.croqui(x.id, 'baixar');
    if (window.AnexosCadastro) AnexosCadastro.naFeicao(el.querySelector('#rur-anx'), 'rural', x.id);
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
    const ler = () => { const c = { nome: el.querySelector('#rur-cnome').value, vtn_ha: el.querySelector('#rur-cvtn').value, cor: el.querySelector('#rur-ccor').value, fonte: el.querySelector('#rur-cfonte').value };
      el.querySelectorAll('[data-rck]').forEach(i => { c[i.dataset.rck] = i.checked; }); return c; };
    if (x) {
      SalvamentoAutomatico.edicao({ raiz: el.firstElementChild, ok: el.querySelector('#rur-cok'), nao: el.querySelector('#rur-cno'), ler: () => ({ dados: ler() }),
        salvar: d => this._req('PUT', '/categoria/' + x.id, d),
        concluir: async gravou => { el.innerHTML = ''; if (gravou) { await this._abaUsos(); this._msg('Categoria “' + ler().nome.trim() + '” gravada.'); } } });
      return;
    }
    el.querySelector('#rur-cno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#rur-cok').onclick = async () => {
      const c = ler();
      try { await this._req('POST', '/categorias', c); el.innerHTML = ''; await this._abaUsos(); this._msg('Categoria “' + c.nome.trim() + '” gravada.'); }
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
      box.querySelectorAll('[data-fxmais]').forEach(b => { b.onclick = () => { ler(); const l = st[b.dataset.fxmais], u = l[l.length - 1]; if (u.ate == null) u.ate = u.de + (b.dataset.fxmais === 'fg' ? 10 : 50); l.push({ de: u.ate, ate: null }); desenha(); if (form) form.mudou(); }; });
      box.querySelectorAll('[data-fxmenos]').forEach(b => { b.onclick = () => { ler(); const l = st[b.dataset.fxmenos]; if (l.length > 1) { l.pop(); l[l.length - 1].ate = null; } desenha(); if (form) form.mudou(); }; });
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
    let form = null;
    desenha();
    if (el.querySelector('#rur-fxok')) form = SalvamentoAutomatico.pagina({        // F008: a tabela grava sozinha a cada mudança
      raiz: el.querySelector('#rur-fx'), botao: el.querySelector('#rur-fxok'),
      ler: () => { ler(); return { dados: { faixas_area: st.fa, faixas_gu: st.fg, aliquotas: st.al, valor_minimo: el.querySelector('#rur-fxmin').value, base_legal: el.querySelector('#rur-fxlei').value } }; },
      salvar: d => this._req('PUT', '/itr/config', d), frase: () => 'Faixas e alíquotas gravadas.',
    });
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

  /* ── croqui de localização (Planalto nº 230) ──────────────────────────── */
  _utm(epsg) { const z = epsg - 31960; return epsg >= 31978 && epsg <= 31985 ? 'SIRGAS 2000 / UTM zona ' + z + 'S (EPSG:' + epsg + ')' : 'EPSG:' + epsg; },
  _mun() { return (window.SGA && SGA.config && SGA.config.municipioAtivo && SGA.config.municipioAtivo.nome) || ''; },
  /** baixa o croqui (HTML) ou abre a impressão (o navegador salva em PDF) */
  async croqui(id, acao) {
    let j; try { j = await this._req('GET', '/imovel/' + id + '/croqui'); } catch (e) { return this._msg(e.message, true); }
    const C = this._C(), titulo = 'Croqui do imóvel rural ' + j.imovel.codigo;
    const html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + this.esc(titulo) + '</title><style>@page{size:A4;margin:12mm 12mm}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}' + C._cssDoc() +
      '.doc .aviso{border:1px solid #c98a00;background:#fff8e6;padding:4px 8px;margin:6px 0;font-size:11px}.doc svg{max-width:100%;height:auto}.rleg i{display:inline-block;width:11px;height:11px;border:1px solid #666;vertical-align:middle;margin-right:4px}' +
      '.doc td.n{text-align:right;white-space:nowrap}.doc{font-size:11px;line-height:1.4}.doc h1{margin:0 0 8px}.doc table.id th,.doc table.id td{padding:2px 6px}.doc h2{margin:8px 0 4px}#rur-cval th{width:24%}#rur-cval td{white-space:nowrap}</style></head><body>' + this._croquiDoc(j) + '</body></html>';
    this._ultimoCroqui = { acao, html, dados: j };
    if (acao === 'baixar') {
      const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); l.download = 'croqui_imovel_rural_' + String(j.imovel.codigo).replace(/[^\p{L}\p{N}._-]+/gu, '_') + '.html';
      document.body.appendChild(l); l.click(); setTimeout(() => { URL.revokeObjectURL(l.href); l.remove(); }, 1500);
    } else {
      const antigo = document.getElementById('cad-print'); if (antigo) antigo.remove();
      const fr = document.createElement('iframe'); fr.id = 'cad-print'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr);
      const doc = fr.contentWindow.document; doc.open(); doc.write(html); doc.close();
      setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.print(); } }, 250);
    }
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'croqui do imóvel rural ' + j.imovel.codigo);
    this._msg('Croqui do imóvel ' + j.imovel.codigo + (acao === 'baixar' ? ' baixado.' : ' pronto para imprimir ou salvar em PDF.'));
  },
  /** mapa do croqui em SVG: uso do solo (cor da categoria; mais forte dentro do imóvel), imóveis vizinhos, o imóvel, norte, escala e coordenadas */
  _croquiSvg(j, W = 700, H = 360) {
    const [x0, y0, x1, y1] = j.envelope, pad = 18, esc = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
    const ox = (W - (x1 - x0) * esc) / 2, oy = (H - (y1 - y0) * esc) / 2, E = x => this.esc(x);
    const T = ([x, y]) => (ox + (x - x0) * esc).toFixed(1) + ' ' + (H - oy - (y - y0) * esc).toFixed(1);
    const polis = g => (!g ? [] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : g.type === 'GeometryCollection' ? g.geometries.flatMap(polis) : []);
    const d = g => polis(g).map(p => p.map(a => 'M' + a.map(T).join('L') + 'Z').join('')).join('');
    const cor = u => (/^#[0-9a-f]{6}$/i.test(u.cor || '') ? u.cor : '#6a8f3a');
    const im = d(j.imovel.geometry);
    let svg = '<svg id="rur-csvg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:' + W + 'px;font:10px Arial" role="img" aria-label="Croqui do imóvel rural com o uso do solo">' +
      '<defs><clipPath id="rur-cclip"><path d="' + im + '" clip-rule="evenodd"/></clipPath></defs><rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fff" stroke="#999"/>';
    j.usos.forEach(u => { svg += '<path d="' + d(u.geometry) + '" fill="' + cor(u) + '" fill-opacity=".22" fill-rule="evenodd" stroke="' + cor(u) + '" stroke-opacity=".5" stroke-width=".6"/>'; });
    svg += '<g clip-path="url(#rur-cclip)">'; j.usos.forEach(u => { svg += '<path data-ruso="' + u.id + '" d="' + d(u.geometry) + '" fill="' + cor(u) + '" fill-opacity=".75" fill-rule="evenodd" stroke="#fff" stroke-width=".8"/>'; }); svg += '</g>';
    j.vizinhos.forEach(v => {
      svg += '<path d="' + d(v.geometry) + '" fill="none" stroke="#777" stroke-width="1" stroke-dasharray="4 3"/>';
      const pts = polis(v.geometry).flat(2); if (!pts.length) return;
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length, [tx, ty] = T([cx, cy]).split(' ');
      svg += '<text x="' + tx + '" y="' + ty + '" text-anchor="middle" fill="#555">' + E(v.codigo) + '</text>';
    });
    svg += '<path id="rur-cim" d="' + im + '" fill="none" stroke="#b35c00" stroke-width="2.6" fill-rule="evenodd"/>';
    const passos = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000], alvo = (W / 5) / esc, bar = passos.reduce((b, v) => (v <= alvo ? v : b), 1);
    const mil = v => Math.round(v).toLocaleString('pt-BR');
    svg += '<g transform="translate(' + (W - 28) + ' 32)"><path d="M0 -17 L6 2 L0 -3 L-6 2 Z" fill="#333"/><text x="0" y="14" text-anchor="middle" font-weight="700">N</text></g>' +
      '<g transform="translate(16 ' + (H - 14) + ')"><rect x="0" y="-4" width="' + (bar * esc).toFixed(1) + '" height="4" fill="#333"/><text x="' + (bar * esc / 2).toFixed(1) + '" y="-8" text-anchor="middle">' + (bar >= 1000 ? (bar / 1000).toLocaleString('pt-BR') + ' km' : bar + ' m') + '</text></g>' +
      '<text x="4" y="11" fill="#555">E ' + mil(x0) + ' · N ' + mil(y1) + '</text><text x="' + (W - 4) + '" y="' + (H - 4) + '" text-anchor="end" fill="#555">E ' + mil(x1) + ' · N ' + mil(y0) + '</text></svg>';
    return svg;
  },
  _croquiDoc(j) {
    const E = x => this.esc(x), n = (v, c) => this._n(v, c), i = j.imovel, c = j.calculo, vr = (k, v) => '<tr><th>' + k + '</th><td>' + v + '</td></tr>', dt = x => new Date(x).toLocaleString('pt-BR');
    const sim = v => (v ? 'sim' : 'não'), cor = u => (/^#[0-9a-f]{6}$/i.test(u.cor || '') ? u.cor : '#6a8f3a');
    const dentro = new Set(c.por_categoria.map(x => x.id)), fora = [];
    j.usos.forEach(u => { if (!dentro.has(u.categoria_id) && !fora.some(f => f.id === u.categoria_id)) fora.push({ id: u.categoria_id, nome: u.nome, cor: u.cor, vtn_ha: u.vtn_ha }); });
    const leg = '<table class="id" id="rur-cleg"><tr><th>Uso do solo (categoria)</th><th>VTN (R$/ha)</th><th>Área no imóvel (ha)</th><th>VTN (R$)</th><th>Tributável</th><th>Aproveitável</th><th>Utilizada</th></tr>' +
      c.por_categoria.map(x => '<tr><td class="rleg"><i style="background:' + cor(x) + '"></i>' + E(x.nome) + '</td><td class="n">' + n(x.vtn_ha) + '</td><td class="n">' + n(x.area_ha, 4) + '</td><td class="n">' + n(x.vtn) + '</td><td>' + sim(x.tributavel) + '</td><td>' + sim(x.aproveitavel) + '</td><td>' + sim(x.utilizada) + '</td></tr>').join('') +
      (c.area_sem_uso_ha > 0 ? '<tr><td class="rleg"><i style="background:#fff"></i>sem uso do solo desenhado</td><td class="n">—</td><td class="n">' + n(c.area_sem_uso_ha, 4) + '</td><td class="n">—</td><td></td><td></td><td></td></tr>' : '') +
      fora.map(x => '<tr><td class="rleg"><i style="background:' + cor(x) + ';opacity:.4"></i>' + E(x.nome) + ' (só em volta)</td><td class="n">' + n(x.vtn_ha) + '</td><td class="n">—</td><td class="n">—</td><td></td><td></td><td></td></tr>').join('') +
      '<tr><th>Total</th><td></td><td class="n"><b>' + n(c.area_total_ha, 4) + '</b></td><td class="n"><b>' + n(c.vtn) + '</b></td><td></td><td></td><td></td></tr></table>';
    const v2 = (k1, v1, k2, w2) => '<tr><th>' + k1 + '</th><td>' + v1 + '</td><th>' + k2 + '</th><td>' + w2 + '</td></tr>';
    const val = '<table class="id" id="rur-cval">' + v2('Área total', n(c.area_total_ha, 4) + ' ha', 'Área tributável', n(c.area_tributavel_ha, 4) + ' ha') +
      v2('Área aproveitável', n(c.area_aproveitavel_ha, 4) + ' ha', 'Área efetivamente utilizada', n(c.area_utilizada_ha, 4) + ' ha') +
      v2('Grau de utilização (GU)', c.gu_pct == null ? 'sem área aproveitável' : n(c.gu_pct, 2) + '%', 'Faixa de área / de GU', this._faixaTxt(c.faixa_area, ' ha') + ' / ' + this._faixaTxt(c.faixa_gu, '%')) +
      v2('Valor da terra nua (VTN)', 'R$ ' + n(c.vtn), 'VTN tributável (VTN × área tributável ÷ área total)', 'R$ ' + n(c.vtnt)) +
      v2('Alíquota', c.aliquota_pct == null ? '—' : n(c.aliquota_pct, 2) + '%', 'Valor do ITR', c.itr == null ? '—' : '<b id="rur-citr">R$ ' + n(c.itr) + '</b>' + (c.minimo_aplicado ? ' (valor mínimo; o cálculo deu R$ ' + n(c.itr_calculado) + ')' : '')) + '</table>';
    return '<div class="doc" id="rur-cdoc"><h1>CROQUI DE LOCALIZAÇÃO DO IMÓVEL RURAL</h1><table class="id" id="rur-cid">' + vr('Município', E(this._mun() || '—')) +
      vr('Imóvel', E(i.codigo) + (i.denominacao ? ' — ' + E(i.denominacao) : '') + (i.localidade ? ' · ' + E(i.localidade) : '')) +
      vr('NIRF/CIB · INCRA (SNCR) · CCIR', E(i.nirf_cib || '—') + ' · ' + E(i.incra_sncr || '—') + ' · ' + E(i.ccir || '—')) + vr('SIGEF · CAR', E(i.sigef || '—') + ' · ' + E(i.car_codigo || '—') + (i.car_situacao ? ' (situação: ' + E(i.car_situacao) + ')' : '')) + vr('Matrícula', E(i.matricula || '—')) +
      vr('Área do desenho / documental', n(i.area_ha, 4) + ' ha · perímetro ' + n(i.perimetro_m, 2) + ' m / ' + (i.area_documental_ha == null ? '—' : n(i.area_documental_ha, 4) + ' ha')) +
      vr('Localização (ponto no imóvel)', Number(i.ponto.lat).toFixed(6) + ', ' + Number(i.ponto.lon).toFixed(6) + ' (SIRGAS 2000)') + vr('Emitido', dt(j.emitido_em) + ' por ' + E(j.emitido_por_email || '—')) + '</table>' +
      (c.avisos.length ? '<div class="aviso" id="rur-cav">' + c.avisos.map(E).join(' · ') + '</div>' : '') +
      '<h2>Mapa do uso do solo e do valor da terra nua</h2><div class="croqui bloco">' + this._croquiSvg(j) + '</div>' +
      '<div style="font-size:10.5px;margin:2px 0 6px"><span style="color:#b35c00;font-weight:700">━</span> imóvel · <span style="color:#777">╌</span> imóveis rurais vizinhos · cores: uso do solo (mais claro fora do imóvel) · coordenadas em ' + E(this._utm(j.epsg)) + '</div>' +
      '<h2>Legenda: uso do solo, valor da terra nua e áreas</h2>' + leg + '<h2>Valores calculados</h2>' + val +
      '<p class="txt" style="font-size:10.5px;color:#444;margin-top:8px">Cálculo pelas categorias de uso do solo, faixas e alíquotas cadastradas no SGA' + (j.config && j.config.base_legal ? ' (' + E(j.config.base_legal) + ')' : '') +
      ', com as definições da Lei nº 9.393/1996, arts. 10 e 11. Áreas no plano UTM. A divisa é a desenhada ou importada no SGA; vale a do registro de imóveis e da certificação.</p>' +
      '<div class="rod">SGA · Cidades Acolhedoras · emitido em ' + dt(j.emitido_em) + '</div></div>';
  },

  /* ── cálculo em massa (nº 231) e planilha XLSX (nº 232) ───────────────── */
  _abaMassa() {
    const el = document.getElementById('rur-corpo');
    el.innerHTML = '<div class="rur-caixa"><div class="cdt-nota">Calcula o ITR de todos os imóveis rurais cadastrados, com o resumo da área tributável e do valor por uso do solo e os totais. Nada é gravado.</div>' +
      '<div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-mcalc">▶ Calcular o ITR de todos os imóveis</button><button class="cdt-b" id="rur-mxlsx">⬇ Planilha (XLSX)</button></div></div><div id="rur-mres"></div>';
    el.querySelector('#rur-mcalc').onclick = () => this._massa();
    el.querySelector('#rur-mxlsx').onclick = () => this._baixarXlsx();
  },
  async _massa() {
    const el = document.getElementById('rur-mres'), E = x => this.esc(x), n = (v, c) => this._n(v, c); if (!el) return;
    el.innerHTML = '<div class="cdt-nota">Calculando…</div>';
    let m; try { m = await this._req('GET', '/itr/massa'); } catch (e) { el.innerHTML = ''; return this._msg(e.message, true); }
    this._s.massa = m; const t = m.totais, sim = v => (v == null ? '' : v ? 'sim' : 'não');
    const lin = (k, v, id) => '<tr' + (id ? ' id="' + id + '"' : '') + '><th style="width:45%">' + k + '</th><td>' + v + '</td></tr>';
    el.innerHTML = (m.avisos.length ? '<div class="cdt-aviso" id="rur-mav">' + m.avisos.map(E).join(' · ') + '</div>' : '') +
      '<div class="rur-caixa"><b>Totais</b><table class="rur-t" id="rur-mtot"><tbody>' + lin('Imóveis rurais', t.imoveis + ' · ' + t.calculados + ' com o ITR calculado · ' + t.sem_calculo + ' sem cálculo · ' + t.com_aviso + ' com aviso · ' + t.minimo_aplicado + ' no valor mínimo') +
      lin('Área total / tributável', n(t.area_total_ha, 4) + ' ha / ' + n(t.area_tributavel_ha, 4) + ' ha', 'rur-mtarea') + lin('Área aproveitável / efetivamente utilizada', n(t.area_aproveitavel_ha, 4) + ' ha / ' + n(t.area_utilizada_ha, 4) + ' ha') +
      lin('VTN / VTN tributável', 'R$ ' + n(t.vtn) + ' / R$ ' + n(t.vtnt)) + lin('ITR total', '<b>R$ ' + n(t.itr) + '</b>', 'rur-mtitr') + '</tbody></table></div>' +
      '<div class="rur-caixa"><b>Por uso do solo</b> <span class="cdt-cinza">(o ITR rateado divide o imposto de cada imóvel entre as categorias dele na proporção do VTN de cada uma)</span><div class="rur-rol"><table class="rur-t" id="rur-muso"><thead><tr><th>Uso do solo</th><th>VTN (R$/ha)</th><th>Tributável</th><th>Imóveis</th><th>Área (ha)</th><th>Área tributável (ha)</th><th>VTN (R$)</th><th>ITR rateado (R$)</th></tr></thead><tbody>' +
      m.uso_do_solo.map(u => '<tr><td>' + (u.cor ? '<span class="rur-cor" style="background:' + E(u.cor) + '"></span> ' : '') + E(u.nome) + '</td><td class="n">' + (u.vtn_ha == null ? '—' : n(u.vtn_ha)) + '</td><td>' + sim(u.tributavel) + '</td><td class="n">' + u.imoveis + '</td><td class="n">' + n(u.area_ha, 4) +
        '</td><td class="n">' + n(u.area_tributavel_ha, 4) + '</td><td class="n">' + n(u.vtn) + '</td><td class="n">' + n(u.itr_rateado) + '</td></tr>').join('') + '</tbody></table></div></div>' +
      '<div class="rur-caixa"><b>Imóveis</b><div class="rur-rol"><table class="rur-t" id="rur-mim"><thead><tr><th>Código</th><th>Denominação</th><th>Área (ha)</th><th>Área tributável (ha)</th><th>GU</th><th>VTNt (R$)</th><th>Alíquota</th><th>ITR (R$)</th><th>Avisos</th><th></th></tr></thead><tbody>' +
      m.itens.map(({ imovel: i, calculo: c }) => '<tr><td>' + E(i.codigo) + '</td><td>' + E(i.denominacao || '—') + '</td><td class="n">' + n(c.area_total_ha, 4) + '</td><td class="n">' + n(c.area_tributavel_ha, 4) + '</td><td class="n">' + (c.gu_pct == null ? '—' : n(c.gu_pct, 2) + '%') +
        '</td><td class="n">' + n(c.vtnt) + '</td><td class="n">' + (c.aliquota_pct == null ? '—' : n(c.aliquota_pct, 2) + '%') + '</td><td class="n">' + (c.itr == null ? '—' : n(c.itr)) + '</td><td>' + (c.avisos.length ? '<span title="' + E(c.avisos.join(' · ')) + '">⚠ ' + c.avisos.length + '</span>' : '') +
        '</td><td><button class="cdt-b" data-rmfic="' + i.id + '">Ficha</button></td></tr>').join('') + '</tbody></table></div></div>';
    el.querySelectorAll('[data-rmfic]').forEach(b => { b.onclick = async () => { await this._aba('imoveis'); await this._ficha(+b.dataset.rmfic); }; });
    this._msg('ITR de ' + t.imoveis + ' imóvel(is) calculado; nada foi gravado.');
  },
  async _baixarXlsx() {
    const C = this._C();
    try {
      const r = await fetch(C._API + '/api/rural/' + C._ibge + '/itr/massa.xlsx', { headers: C._cab() });
      if (!r.ok) { let j = null; try { j = await r.json(); } catch (_) {} throw new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)); }
      const hoje = new Date(), dia = hoje.getFullYear() + '-' + String(hoje.getMonth() + 1).padStart(2, '0') + '-' + String(hoje.getDate()).padStart(2, '0');
      const b = await r.blob(), nome = ((r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'itr_em_massa_' + C._ibge + '_' + dia + '.xlsx';
      const l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = nome; document.body.appendChild(l); l.click(); setTimeout(() => { URL.revokeObjectURL(l.href); l.remove(); }, 1500);
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'planilha do ITR em massa');
      this._msg('Planilha ' + nome + ' baixada.');
    } catch (e) { this._msg('Planilha: ' + e.message, true); }
  },

  /* ── importar arquivo (SIGEF, CAR ou outro) ───────────────────────────── */
  SIN: { codigo: ['codigo', 'cod'], denominacao: ['denominacao', 'nome'], nirf_cib: ['nirf', 'cib', 'nirfcib'], incra_sncr: ['sncr', 'incra', 'codincra'], ccir: ['ccir'], sigef: ['sigef'], car_codigo: ['car', 'codcar', 'registrocar'],
         car_situacao: ['situacaocar', 'situacao'], matricula: ['matricula'], area_documental_ha: ['areaha', 'areadocumental'], localidade: ['localidade'], observacao: ['observacao', 'obs'] },
  _chave(t) { return String(t == null ? '' : t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); },
  _importar() {
    const el = document.getElementById('rur-ficha'); this._imp = null;
    el.innerHTML = '<div class="rur-caixa" id="rur-imp-cx"><b>Importar imóveis rurais de um arquivo</b>' +
      '<div class="cdt-nota">Shapefile compactado (.zip com .shp, .shx, .dbf e .prj), que é como o INCRA distribui os imóveis certificados (Acervo Fundiário, “Download de Shapefiles”), ou GeoJSON. ' +
      'Cada polígono vira um imóvel rural. O SGA não supõe os nomes das colunas: escolha de que coluna vem cada dado. O arquivo .car do módulo de cadastro do SICAR não é lido (o formato não é publicado); os documentos do imóvel (recibo do CAR, CCIR, certificação) podem ser anexados em PDF na ficha.</div>' +
      '<div class="rur-lin"><input type="file" id="rur-iarq" accept=".zip,.geojson,.json"><button class="cdt-b" id="rur-ino">Fechar</button></div><div id="rur-iinfo"></div><div id="rur-ipassos"></div><div id="rur-ires"></div></div>';
    el.querySelector('#rur-ino').onclick = () => { el.innerHTML = ''; this._imp = null; };
    el.querySelector('#rur-iarq').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) this._impLer(f); };
  },
  async _impLer(arquivo) {
    const E = x => this.esc(x), info = document.getElementById('rur-iinfo'); document.getElementById('rur-ipassos').innerHTML = ''; document.getElementById('rur-ires').innerHTML = '';
    this._msg('Lendo o arquivo…');
    try {
      const { gj, src } = await FerramentasMapa.lerArquivo(arquivo);
      const todas = (gj && gj.features || []).filter(f => f && f.type === 'Feature'), fs = todas.filter(f => f.geometry && /Polygon$/.test(f.geometry.type));
      if (!fs.length) throw new Error('nenhum polígono no arquivo');
      const cols = []; fs.slice(0, 2000).forEach(f => Object.keys(f.properties || {}).forEach(k => { if (!cols.includes(k)) cols.push(k); }));
      const proj = (() => { for (const f of fs) { let c = f.geometry.coordinates; while (Array.isArray(c[0])) c = c[0]; return Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90; } return false; })();
      this._imp = { arquivo: arquivo.name, fs, cols, src, proj, conferido: null };
      info.innerHTML = '<table class="rur-t" id="rur-itab"><tbody><tr><th>Arquivo</th><td>' + E(arquivo.name) + '</td></tr><tr><th>Polígonos</th><td>' + fs.length + (todas.length > fs.length ? ' (' + (todas.length - fs.length) + ' feição(ões) que não são polígono ficam de fora)' : '') + '</td></tr>' +
        '<tr><th>Sistema de referência</th><td>' + E(proj ? 'não informado; as coordenadas não são graus' : src) + '</td></tr><tr><th>Colunas</th><td>' + (cols.length ? cols.map(E).join(', ') : '<i>nenhuma</i>') + '</td></tr></tbody></table>' +
        (proj ? '<div class="cdt-aviso" id="rur-isrc">O arquivo não diz o sistema de referência e as coordenadas estão em metros. Escolha o sistema em que ele foi feito: <select id="rur-isel">' +
          ImportacaoCadastro.SRCS.map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('') + '</select> <button class="cdt-b" id="rur-irepr">Reprojetar</button></div>' : '');
      if (proj) document.getElementById('rur-irepr').onclick = () => this._impReprojetar(document.getElementById('rur-isel').value);
      this._msg(''); if (!proj) this._impPassos();
    } catch (e) { this._imp = null; info.innerHTML = ''; this._msg('Não foi possível ler o arquivo: ' + e.message, true); }
  },
  async _impReprojetar(cod) {
    const s = this._imp, def = FerramentasMapa._DEFS[cod]; if (!s || !def) return;
    try {
      await FerramentasMapa._script('https://unpkg.com/proj4@2.15.0/dist/proj4.js', 'proj4');
      const tr = window.proj4(def, 'EPSG:4326'), conv = co => typeof co[0] === 'number' ? tr.forward([co[0], co[1]]) : co.map(conv);
      s.fs.forEach(f => { f.geometry.coordinates = conv(f.geometry.coordinates); });
      s.proj = false; s.src = cod + ' (escolhido pelo administrador; reprojetado para graus)';
      document.getElementById('rur-isrc').outerHTML = '<div class="cdt-nota" id="rur-isrc">Reprojetado de ' + this.esc(cod) + ' para graus.</div>';
      this._impPassos();
    } catch (e) { this._msg('Reprojeção: ' + e.message, true); }
  },
  _impPassos() {
    const s = this._imp, E = x => this.esc(x), el = document.getElementById('rur-ipassos'); if (!s) return;
    const porChave = s.cols.map(c => [c, this._chave(c)]), palpite = k => { const sin = (this.SIN[k] || []).concat([this._chave(k)]); const x = porChave.find(p => sin.includes(p[1])); return x ? x[0] : ''; };
    const campos = this.CAMPOS.map(([k, t]) => [k, t.replace(' *', '')]).concat([['observacao', 'Observação']]), usadas = new Set();
    const mapa = {}; campos.forEach(([k]) => { const c = palpite(k); mapa[k] = c && !usadas.has(c) ? (usadas.add(c), c) : ''; });
    el.innerHTML = '<div class="rur-caixa"><b>De que coluna vem cada dado</b><div class="rur-lin" id="rur-imap">' + campos.map(([k, t]) => '<label>' + E(t) + (k === 'codigo' ? ' *' : '') + ' <select data-rimap="' + k + '"><option value="">—</option>' +
      s.cols.map(c => '<option' + (mapa[k] === c ? ' selected' : '') + '>' + E(c) + '</option>').join('') + '</select></label>').join('') + '</div>' +
      '<div class="rur-lin"><label>Sem coluna de código, gerar com o prefixo <input type="text" id="rur-ipref" value="IMP-" maxlength="20" style="width:70px"> e o número da feição</label></div>' +
      '<div id="rur-iprev"></div><div class="rur-lin"><button class="cdt-b cdt-pri" id="rur-iconf">Conferir (não grava)</button><button class="cdt-b" id="rur-igrav" disabled>Gravar os aceitos</button></div></div>';
    el.querySelectorAll('[data-rimap], #rur-ipref').forEach(x => { x.onchange = () => { s.conferido = null; document.getElementById('rur-igrav').disabled = true; this._impPrevia(); }; });
    el.querySelector('#rur-iconf').onclick = () => this._impEnviar(true);
    el.querySelector('#rur-igrav').onclick = () => this._impEnviar(false);
    this._impPrevia();
  },
  _impFeicoes() {
    const s = this._imp, mapa = {}, pref = (document.getElementById('rur-ipref').value || '').trim();
    document.querySelectorAll('[data-rimap]').forEach(x => { mapa[x.dataset.rimap] = x.value; });
    return s.fs.map((f, i) => {
      const p = f.properties || {}, campos = {};
      Object.keys(mapa).forEach(k => { const c = mapa[k]; if (!c) return; const v = p[c]; if (v != null && String(v).trim() !== '') campos[k] = typeof v === 'number' && k === 'area_documental_ha' ? String(v).replace('.', ',') : String(v).trim(); });
      if (!mapa.codigo && pref) campos.codigo = pref + (i + 1);
      return { geometry: f.geometry, campos };
    });
  },
  _impPrevia() {
    const E = x => this.esc(x), fs = this._impFeicoes(), ks = ['codigo', 'denominacao', 'sigef', 'car_codigo', 'car_situacao', 'area_documental_ha'];
    document.getElementById('rur-iprev').innerHTML = '<table class="rur-t" id="rur-iprevt"><thead><tr><th>Nº</th>' + ks.map(k => '<th>' + E((this.CAMPOS.find(c => c[0] === k) || [k, k])[1].replace(' *', '')) + '</th>').join('') + '</tr></thead><tbody>' +
      fs.slice(0, 8).map((f, i) => '<tr><td class="n">' + (i + 1) + '</td>' + ks.map(k => '<td>' + E(f.campos[k] || '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table>' + (fs.length > 8 ? '<div class="cdt-cinza">… e mais ' + (fs.length - 8) + '</div>' : '');
  },
  async _impEnviar(conferir) {
    const s = this._imp, E = x => this.esc(x), res = document.getElementById('rur-ires'); if (!s) return;
    const fs = this._impFeicoes(), LOTE = 200, todos = [];
    document.getElementById('rur-iconf').disabled = true; document.getElementById('rur-igrav').disabled = true;
    try {
      for (let i = 0; i < fs.length; i += LOTE) {
        this._msg((conferir ? 'Conferindo' : 'Gravando') + ' ' + Math.min(fs.length, i + LOTE) + ' de ' + fs.length + '…');
        const r = await this._req('POST', '/imoveis/importar', { conferir, arquivo: s.arquivo, feicoes: fs.slice(i, i + LOTE) });
        r.resultados.forEach(x => todos.push(Object.assign(x, { indice: x.indice + i })));
      }
    } catch (e) { document.getElementById('rur-iconf').disabled = false; return this._msg(e.message, true); }
    const ok = todos.filter(x => x.ok).length, nao = todos.length - ok;
    res.innerHTML = '<div class="rur-caixa" id="rur-iresum"><b>' + (conferir ? 'Conferência' : 'Importação') + ': ' + ok + (conferir ? ' aceito(s)' : ' imóvel(is) incluído(s)') + ', ' + nao + ' recusado(s)</b>' +
      '<div class="rur-rol"><table class="rur-t" id="rur-irest"><thead><tr><th>Nº</th><th>Código</th><th>Situação</th><th>Área (ha)</th><th>Motivo ou aviso</th></tr></thead><tbody>' +
      todos.map(x => '<tr><td class="n">' + (x.indice + 1) + '</td><td>' + E(x.codigo || '—') + '</td><td>' + (x.ok ? (conferir ? 'aceito' : 'incluído') : 'recusado') + '</td><td class="n">' + (x.area_ha == null ? '—' : this._n(x.area_ha, 4)) +
        '</td><td>' + E(x.erro || (x.avisos || []).join('; ') || '') + '</td></tr>').join('') + '</tbody></table></div></div>';
    document.getElementById('rur-iconf').disabled = false;
    if (conferir) { s.conferido = ok; document.getElementById('rur-igrav').disabled = !ok; this._msg('Conferido: nada foi gravado.'); }
    else { s.conferido = null; await this._camadas(); this._msg(ok + ' imóvel(is) rural(is) incluído(s) do arquivo ' + s.arquivo + '.'); }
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

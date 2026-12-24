/* SGA Cidadão — conta do cidadão, perfil e mapa com as camadas do município (F147; Planalto nº 139 a 142 e 151; Nova Prata NP35 a NP37).
   • Criar conta: nome e e-mail; chega um convite por e-mail e a pessoa cria a própria senha na página de login do SGA.
   • Entrar, alterar a senha e alterar o e-mail são feitos na página de login do SGA, que volta para cá: nenhuma senha passa por este arquivo.
   • Perfil: nome, data de nascimento e celular, guardados no servidor.
   • "Minhas solicitações" passa a valer em outro aparelho: os pedidos deste aparelho são ligados à conta, e os da conta aparecem aqui.
   • Mapa do município com as camadas que a prefeitura escolheu para o aplicativo, que a pessoa liga e desliga.
   Usa API, MUNICIPIOS, mostrar, svcE, svcErro, svcMinhasLista e svcCarregarLeaflet de index.html e servicos.js. */
(function () {
  'use strict';
  const E = s => svcE(s);
  const K_TIPO = 'sga_conta_tipo';        // 'cidadao|<e-mail>' depois que o servidor confirmou o tipo da conta desta sessão
  let CONTA = null, mapa = null, M = { ibge: null, camadas: [], grupos: {}, seq: 0 };

  function sessao() {
    try { const s = JSON.parse(localStorage.getItem('sga_session') || 'null'); if (s && s.access_token && s.expires_at && s.expires_at * 1000 > Date.now()) return s; } catch (_) {}
    return null;
  }
  /** token da sessão, só quando o servidor já disse que ela é de uma conta de cidadão (para os pedidos de serviço) */
  window.ctaToken = function () {
    const s = sessao(); if (!s) return null;
    return localStorage.getItem(K_TIPO) === 'cidadao|' + String(s.email || '').toLowerCase() ? s.access_token : null;
  };
  async function api(metodo, caminho, corpo, semLogin) {
    const s = sessao(), h = {};
    if (!semLogin) { if (!s) throw Object.assign(new Error('sessão encerrada: entre de novo'), { status: 401 }); h.Authorization = 'Bearer ' + s.access_token; }
    if (corpo !== undefined) h['Content-Type'] = 'application/json';
    let r;
    try { r = await fetch(API + '/api/app' + caminho, { method: metodo, headers: h, body: corpo !== undefined ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão — tente novamente'), { status: 0 }); }
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : j.erro || 'erro ' + r.status), { status: r.status, dados: j });
    return j;
  }
  const nomeMun = ibge => ((typeof MUNICIPIOS !== 'undefined' ? MUNICIPIOS : []).find(m => String(m.cod_ibge) === String(ibge)) || {}).nome || null;
  const msg = (t, erro) => { const m = document.getElementById('k-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? 'var(--red)' : 'var(--verde2)'; } };
  function sair() {
    localStorage.removeItem('sga_session'); localStorage.removeItem(K_TIPO); CONTA = null;
    // os pedidos que vieram só da conta (sem a chave deste aparelho) saem da lista deste aparelho
    try { localStorage.setItem('sga_solicitacoes', JSON.stringify(svcMinhasLista().filter(x => x.chave))); } catch (_) {}
    window.ctaInicio();
  }
  /** confere com o servidor o tipo da conta desta sessão e guarda o resultado */
  async function carregarConta() {
    const s = sessao(); if (!s) { CONTA = null; localStorage.removeItem(K_TIPO); return null; }
    CONTA = await api('GET', '/conta');
    if (CONTA.tipo === 'cidadao') localStorage.setItem(K_TIPO, 'cidadao|' + String(s.email || '').toLowerCase()); else localStorage.removeItem(K_TIPO);
    return CONTA;
  }
  /** os dados do perfil viram os "Seus dados" do aplicativo (usados nos relatos e nos pedidos) */
  function levarAosDados(c, forcar) {
    const p = c.perfil || {}, por = (id, v) => { const el = document.getElementById(id); if (el && v && (forcar || !el.value.trim())) { el.value = v; localStorage.setItem('sga_' + id, v); } };
    por('c-nome', p.nome); por('c-email', c.email);
    if (p.celular) por('c-tel', p.celular.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3'));
  }

  /* ── tela da conta ─────────────────────────────────────────────────── */
  window.ctaInicio = async function () {
    const corpo = document.getElementById('k-corpo'); svcErro('k-erro'); mostrar('t-conta');
    const s = sessao();
    if (!s) return telaSemConta(corpo);
    corpo.innerHTML = '<div class="card">Carregando a conta…</div>';
    let c;
    try { c = await carregarConta(); }
    catch (e) {
      if (e.status === 401) { localStorage.removeItem('sga_session'); localStorage.removeItem(K_TIPO); return telaSemConta(corpo); }
      corpo.innerHTML = ''; return svcErro('k-erro', e.status === 503 ? 'A conta do aplicativo ainda não está disponível.' : e.message);
    }
    if (c.tipo !== 'cidadao') {
      corpo.innerHTML = '<div class="card" id="k-servidor"><h2>👤 Minha conta</h2><div>Você está conectado como <b>' + E(c.email) + '</b>, que é um usuário do painel do SGA. A conta de cidadão do aplicativo é outra.</div>' +
        '<button class="btn btn-s" id="k-ir-srv" style="margin-top:10px">🏛️ Ir para a área do servidor</button><button class="btn btn-s" id="k-sair" style="margin-top:8px">Sair</button></div>';
      document.getElementById('k-ir-srv').onclick = () => srvInicio();
      document.getElementById('k-sair').onclick = sair;
      return;
    }
    levarAosDados(c, false);
    const p = c.perfil || {};
    corpo.innerHTML = '<div class="card" id="k-perfil"><h2>👤 Minha conta</h2>' +
      '<div class="aviso" id="k-quem" style="font-size:13px">Conta de cidadão' + (c.municipio || nomeMun(c.cod_ibge) ? ' — ' + E(c.municipio || nomeMun(c.cod_ibge)) : '') + '<br>E-mail: <b>' + E(c.email) + '</b></div>' +
      '<label>Nome completo *</label><input id="k-nome" maxlength="120" autocomplete="name" value="' + E(p.nome || '') + '">' +
      '<label>Data de nascimento</label><input id="k-nasc" type="date" min="1900-01-01" value="' + E(p.nascimento || '') + '">' +
      '<label>Celular (com DDD)</label><input id="k-cel" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(51) 9...." value="' + E(p.celular ? p.celular.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3') : '') + '">' +
      '<div class="aviso">Estes dados ficam guardados no servidor do SGA, ligados à sua conta, e são usados só para o atendimento dos seus pedidos (LGPD).</div>' +
      '<div id="k-msg" role="status" style="font-size:13px;min-height:18px;margin-top:8px"></div>' +
      '<button class="btn btn-p" id="k-salvar" style="margin-top:6px">Salvar os dados</button></div>' +
      '<div class="card"><h2 style="font-size:15px">Acesso</h2>' +
      '<button class="btn btn-s" id="k-senha">🔑 Alterar a senha</button><button class="btn btn-s" id="k-email" style="margin-top:8px">✉️ Alterar o e-mail</button>' +
      '<div class="aviso">A senha e o e-mail são alterados na página de login do SGA, que volta para o aplicativo. A senha tem pelo menos ' + E(c.senha_min) + ' caracteres.</div>' +
      '<button class="btn btn-s" id="k-sair" style="margin-top:10px">Sair</button></div>';
    document.getElementById('k-senha').onclick = () => { location.href = '/login.html?trocar=1&volta=conta'; };
    document.getElementById('k-email').onclick = () => { location.href = '/login.html?email=1&volta=conta'; };
    document.getElementById('k-sair').onclick = sair;
    document.getElementById('k-salvar').onclick = async () => {
      const b = document.getElementById('k-salvar'); b.disabled = true; msg('Salvando…');
      try {
        const r = await api('PUT', '/conta', { nome: document.getElementById('k-nome').value, nascimento: document.getElementById('k-nasc').value || null, celular: document.getElementById('k-cel').value || null });
        CONTA = r; levarAosDados(r, true); msg('Dados salvos.');
      } catch (e) { msg(e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.', true); }
      b.disabled = false;
    };
  };
  async function telaSemConta(corpo) {
    corpo.innerHTML = '<div class="card" id="k-entrar-card"><h2>👤 Minha conta</h2><div class="aviso" style="font-size:13px">Com a conta, os seus dados e os seus pedidos ficam guardados e aparecem em qualquer aparelho, e você vê o mapa do município.</div>' +
      '<button class="btn btn-p" id="k-entrar" style="margin-top:10px">Entrar</button></div><div id="k-criar"></div>';
    document.getElementById('k-entrar').onclick = () => { location.href = '/login.html?volta=conta'; };
    const cx = document.getElementById('k-criar');
    let ab;
    try { ab = (await api('GET', '/abertos', undefined, true)).municipios; } catch (_) { cx.innerHTML = '<div class="aviso" id="k-fechada">Não foi possível saber agora onde a criação de conta está aberta.</div>'; return; }
    if (!document.getElementById('k-criar')) return;
    if (!ab.length) { cx.innerHTML = '<div class="aviso" id="k-fechada">A criação de conta pelo aplicativo não está aberta em nenhum município no momento. Você pode pedir serviços sem conta.</div>'; return; }
    const v = id => (document.getElementById(id) || {}).value || '';
    cx.innerHTML = '<div class="card" id="k-nova"><h2 style="font-size:15px">Criar conta</h2>' +
      '<label>Município</label><select id="k-n-mun">' + (ab.length > 1 ? '<option value="">Selecione o município…</option>' : '') +
        ab.map(m => '<option value="' + m.cod_ibge + '">' + E(m.nome || nomeMun(m.cod_ibge) || m.cod_ibge) + '</option>').join('') + '</select>' +
      '<label>Nome completo *</label><input id="k-n-nome" maxlength="120" autocomplete="name" value="' + E(v('c-nome')) + '">' +
      '<label>E-mail *</label><input id="k-n-email" type="email" maxlength="254" autocomplete="email" value="' + E(v('c-email')) + '">' +
      '<label style="display:flex;gap:8px;align-items:flex-start;font-weight:400;margin-top:12px"><input type="checkbox" id="k-n-lgpd" style="width:auto;margin-top:2px">' +
        '<span style="font-size:12px;color:var(--sub)">Autorizo guardar o meu nome e o meu e-mail para a criação e o uso da conta no aplicativo (LGPD).</span></label>' +
      '<div class="aviso">Você recebe um e-mail com o link para criar a sua senha. O SGA não pede senha aqui.</div>' +
      '<div id="k-msg" role="status" style="font-size:13px;min-height:18px;margin-top:8px"></div>' +
      '<button class="btn btn-p" id="k-n-ok" style="margin-top:6px">Criar conta</button></div>';
    document.getElementById('k-n-ok').onclick = async () => {
      const ibge = v('k-n-mun');
      if (!ibge) return msg('Escolha o município.', true);
      if (!document.getElementById('k-n-lgpd').checked) return msg('É necessário autorizar o uso dos dados (LGPD).', true);
      const b = document.getElementById('k-n-ok'); b.disabled = true; msg('Enviando…');
      try { const r = await api('POST', '/' + ibge + '/conta', { nome: v('k-n-nome'), email: v('k-n-email'), consentimento: true }, true); msg(r.mensagem); }
      catch (e) { msg(e.message.charAt(0).toUpperCase() + e.message.slice(1) + (/[.!]$/.test(e.message) ? '' : '.'), true); b.disabled = false; }
    };
  }

  /* ── pedidos ligados à conta ───────────────────────────────────────── */
  /** liga à conta os pedidos deste aparelho (do município da conta) e traz para este aparelho os pedidos da conta */
  const naoLigou = new Set();
  window.ctaSincronizar = async function () {
    if (!window.ctaToken()) return false;
    let c = CONTA; if (!c || c.tipo !== 'cidadao') { try { c = await carregarConta(); } catch (_) { return false; } }
    if (!c || c.tipo !== 'cidadao') return false;
    let l = svcMinhasLista(), mudou = false;
    for (const x of l) {
      if (!x.chave || x.ligado || String(x.ibge) !== String(c.cod_ibge) || naoLigou.has(x.ibge + '|' + x.codigo)) continue;
      try {
        const r = await fetch(API + '/api/app/' + x.ibge + '/solicitacao/' + encodeURIComponent(x.codigo) + '/vincular', { method: 'POST', headers: { Authorization: 'Bearer ' + sessao().access_token, 'X-Chave-Acesso': x.chave } });
        if (r.ok) { x.ligado = true; mudou = true; }
        else if (r.status === 404) naoLigou.add(x.ibge + '|' + x.codigo);      // pedido que não existe mais (ou chave que não confere): não tenta de novo nesta visita
      } catch (_) {}
    }
    try {
      const m = (await api('GET', '/minhas')).itens;
      m.forEach(y => { if (!l.some(x => String(x.ibge) === String(y.ibge) && x.codigo === y.codigo)) { l.push({ ibge: String(y.ibge), codigo: y.codigo, servico: y.servico, ligado: true }); mudou = true; } });
    } catch (_) {}
    if (mudou) localStorage.setItem('sga_solicitacoes', JSON.stringify(l.slice(0, 60)));
    return mudou;
  };

  /* ── mapa do município com as camadas do aplicativo ────────────────── */
  const CORES = { lotes: '#1f6f43', edificacoes: '#8a5a2b', quadras: '#555555', logradouros: '#c0392b', bairros: '#2A5A8C', distritos: '#6c3483', setores: '#b7791f', loteamentos: '#117a8b', zonas: '#7d6608' };
  const kLig = ibge => 'sga_app_camadas_' + ibge;
  function ligadas(ibge) { try { return JSON.parse(localStorage.getItem(kLig(ibge)) || '{}'); } catch (_) { return {}; } }
  const corDaZona = sigla => { let h = 0; for (const ch of String(sigla || '')) h = (h * 31 + ch.charCodeAt(0)) % 360; return 'hsl(' + h + ',55%,42%)'; };
  function estilo(c, f) {
    const cor = c.camada === 'zonas' ? corDaZona(f.properties.sigla) : CORES[c.camada] || '#333';
    return c.linha ? { color: cor, weight: 3, opacity: .9 } : { color: cor, weight: c.camada === 'lotes' || c.camada === 'edificacoes' ? 1 : 2, fillColor: cor, fillOpacity: c.camada === 'edificacoes' ? .45 : c.camada === 'zonas' ? .25 : .08 };
  }
  function balao(c, f) {
    const l = c.campos.filter(k => f.properties[k.campo] != null).map(k => '<div><span style="color:#555">' + E(k.rotulo) + ':</span> <b>' + E(f.properties[k.campo]) + '</b></div>');
    return '<div data-balao="' + E(c.camada) + '"><b>' + E(c.nome) + '</b>' + (l.length ? l.join('') : '<div style="color:#555">sem informação aberta ao público</div>') + '</div>';
  }
  function camadaBase(L, b) {
    const o = { minZoom: b.zoom_min, maxZoom: b.zoom_max, opacity: b.opacidade, attribution: b.atribuicao || '' };
    if (b.zoom_nativo_max != null) o.maxNativeZoom = b.zoom_nativo_max;
    if (b.limites) o.bounds = [[b.limites[1], b.limites[0]], [b.limites[3], b.limites[2]]];
    if (b.tipo === 'wms') return L.tileLayer.wms(b.url, Object.assign(o, { layers: b.wms_camadas, format: b.wms_formato, version: b.wms_versao, transparent: b.transparente }));
    if (b.tipo === 'tms') o.tms = true;
    return L.tileLayer(b.url, o);
  }
  window.ctaCamadas = { CORES, estilo, camadaBase };          // as mesmas cores e os mesmos desenhos valem no mapa do plano de recadastramento (servidor.js)
  async function atualizarCamadas() {
    if (!mapa) return;
    const z = mapa.getZoom(), lim = mapa.getBounds().pad(0.15), seq = ++M.seq, falta = [];
    const bbox = [lim.getWest(), lim.getSouth(), lim.getEast(), lim.getNorth()].map(v => v.toFixed(6)).join(',');
    for (const c of M.camadas) {
      if (c.tipo !== 'cadastro') continue;
      const g = M.grupos[c.id], on = mapa.hasLayer(g);
      if (!on) continue;
      if (z < c.zoom_min) { g.clearLayers(); falta.push(c.nome); continue; }
      api('GET', '/' + M.ibge + '/camada/' + c.id + '/feicoes?bbox=' + bbox).then(fc => {
        if (seq !== M.seq || !mapa || !mapa.hasLayer(g)) return;
        g.clearLayers(); g.addData(fc); g._sgaN = fc.features.length;
        if (fc.excesso) avisoMapa('Há feições demais de "' + c.nome + '" nesta área: aproxime o mapa.');
      }).catch(e => { if (seq === M.seq) avisoMapa(e.status === 400 ? 'Aproxime o mapa para ver "' + c.nome + '".' : 'Não foi possível carregar "' + c.nome + '": ' + e.message + '.'); });
    }
    avisoMapa(falta.length ? 'Aproxime o mapa para ver: ' + falta.join(', ') + '.' : '');
  }
  function avisoMapa(t) { const a = document.getElementById('m-aviso'); if (a) a.textContent = t || ''; }
  window.ctaMapa = async function () {
    const corpo = document.getElementById('m-corpo'); svcErro('m-erro'); mostrar('t-mapa');
    if (mapa) { mapa.remove(); mapa = null; }
    if (!sessao()) {
      corpo.innerHTML = '<div class="card" id="m-sem"><h2>🗺️ Mapa do município</h2><div class="aviso" style="font-size:13px">Entre com a sua conta para ver o mapa com as camadas que a prefeitura escolheu para o aplicativo.</div>' +
        '<button class="btn btn-p" id="m-entrar" style="margin-top:10px">Entrar ou criar conta</button></div>';
      document.getElementById('m-entrar').onclick = () => window.ctaInicio();
      return;
    }
    corpo.innerHTML = '<div class="card">Carregando o mapa…</div>';
    let c, d;
    try {
      c = CONTA || await carregarConta();
      M.ibge = c.tipo === 'cidadao' ? c.cod_ibge : (localStorage.getItem('sga_srv_mun') || localStorage.getItem('sga_svc_mun') || null);
      if (!M.ibge) { corpo.innerHTML = '<div class="card" id="m-sem">Escolha o município na área do servidor para ver o mapa dele.</div>'; return; }
      d = await api('GET', '/' + M.ibge + '/camadas');
    } catch (e) {
      corpo.innerHTML = '';
      return svcErro('m-erro', e.status === 401 ? 'Sessão encerrada: entre de novo.' : e.status === 503 ? 'O mapa do aplicativo ainda não está disponível.' : e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.');
    }
    M.camadas = d.camadas; M.grupos = {}; M.seq = 0;
    if (!d.camadas.length) { corpo.innerHTML = '<div class="card" id="m-vazio"><h2>🗺️ Mapa do município</h2><div class="aviso" style="font-size:13px">A prefeitura ainda não escolheu camadas para o aplicativo.</div></div>'; return; }
    const guard = ligadas(M.ibge), on = x => (Object.prototype.hasOwnProperty.call(guard, x.id) ? !!guard[x.id] : !!x.ligada);
    corpo.innerHTML = '<h2>🗺️ Mapa — ' + E(nomeMun(M.ibge) || (c.municipio || M.ibge)) + '</h2><div id="m-mapa" style="height:56vh;min-height:300px;border-radius:10px;background:#e7efeb"></div>' +
      '<div class="aviso" id="m-aviso" role="status" style="min-height:16px"></div>' +
      '<div class="card" id="m-lista" style="margin-top:8px"><h2 style="font-size:15px">Camadas</h2>' +
      d.camadas.map(x => '<label style="display:flex;gap:8px;align-items:center;font-weight:400;margin:8px 0"><input type="checkbox" data-mcam="' + x.id + '" style="width:auto"' + (on(x) ? ' checked' : '') + '>' +
        '<span style="display:inline-block;width:12px;height:12px;border-radius:2px;border:1px solid #888;background:' + (x.tipo === 'base' ? '#cfd8dc' : CORES[x.camada] || '#333') + '"></span> ' + E(x.nome) +
        (x.tipo === 'cadastro' ? ' <span class="aviso" style="margin:0">(a partir do zoom ' + x.zoom_min + ')</span>' : '') + '</label>').join('') +
      '<div class="aviso">As camadas e o que aparece em cada uma são escolhidos pela prefeitura.</div></div>';
    let L; try { L = await svcCarregarLeaflet(); } catch (e) { document.getElementById('m-mapa').textContent = e.message; return; }
    if (!document.getElementById('m-mapa')) return;
    mapa = L.map('m-mapa', { zoomControl: true });
    window._ctaMapa = mapa;
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
    const m = (typeof MUNICIPIOS !== 'undefined' ? MUNICIPIOS : []).find(x => String(x.cod_ibge) === String(M.ibge));
    if (d.caixa) mapa.fitBounds([[d.caixa[1], d.caixa[0]], [d.caixa[3], d.caixa[2]]]);
    else mapa.setView(m && m.lat != null ? [Number(m.lat), Number(m.lng)] : [-30.03, -51.23], 13);
    d.camadas.forEach(x => {
      M.grupos[x.id] = x.tipo === 'base' ? camadaBase(L, x.base)
        : L.geoJSON(null, { style: f => estilo(x, f), pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 5 }), onEachFeature: (f, lay) => lay.bindPopup(balao(x, f)) });
      if (on(x)) M.grupos[x.id].addTo(mapa);
    });
    corpo.querySelectorAll('[data-mcam]').forEach(ck => { ck.onchange = () => {
      const g = M.grupos[ck.dataset.mcam], est = ligadas(M.ibge); est[ck.dataset.mcam] = ck.checked; localStorage.setItem(kLig(M.ibge), JSON.stringify(est));
      if (ck.checked) g.addTo(mapa); else mapa.removeLayer(g);
      atualizarCamadas();
    }; });
    mapa.on('moveend', atualizarCamadas);
    atualizarCamadas();
  };

  /* ── volta da página de login (#conta) e sessão já aberta ──────────── */
  if (location.hash === '#conta') setTimeout(() => { history.replaceState(null, '', location.pathname); window.ctaInicio(); }, 0);
  else if (sessao()) carregarConta().then(c => { if (c && c.tipo === 'cidadao') levarAosDados(c, false); }).catch(() => {});
})();

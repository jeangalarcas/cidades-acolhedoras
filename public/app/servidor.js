/* SGA Cidadão — área do servidor da prefeitura (F150 e F155; Planalto nº 132, 152, 154, 158, 160 e 162), plano de trabalho do
   recadastrador (F142; Planalto nº 45 e 46), BIC preenchido pelo aplicativo (F143; Planalto nº 47), trajeto do aparelho
   durante o preenchimento do BIC (F144; Planalto nº 75; Nova Prata NP44), fotos do imóvel ligadas ao cadastro (F146; Planalto nº 55),
   mapa do plano que gira e inclina (F146; Planalto nº 52), as camadas do município no mapa do plano (F146; Nova Prata NP42) e a
   versão do fiscal, que confere o trabalho do recadastrador, com e sem rede (F145; Nova Prata NP50).
   Usa o login do SGA (a pessoa entra na página de login do SGA, que volta para cá; a senha nunca passa por este arquivo).
   Solicitações no mapa e em lista, detalhe com o formulário da etapa, assumir, tramitar, parecer, respostas do boletim,
   fotos, mensagens (inclusive as internas, só entre analistas), novo pedido com as categorias privadas e impressão.
   Usa API, MUNICIPIOS, mostrar, svcE, svcErro, svcMascara, avB64 e svcCarregarLeaflet de index.html e servicos.js, e ctaCamadas de conta.js. */
(function () {
  'use strict';
  const E = s => svcE(s);
  const SIT = { rascunho: ['Rascunho', '#5c6f66'], andamento: ['Em andamento', '#2A5A8C'], encerrada: ['Encerrada', '#4BAF82'] };
  const EVT = { abertura: 'Abertura', envio: 'Envio', assumiu: 'Assumiu', encaminhamento: 'Encaminhamento', liberacao: 'Liberação', tramitacao: 'Tramitação', temporizador: 'Temporizador',
                encerramento: 'Encerramento', fase_manual: 'Mudança de fase', transferencia: 'Transferência', parecer: 'Parecer', correcao: 'Correção', arquivo: 'Arquivo', local: 'Local', foto: 'Foto', mensagem: 'Mensagem' };
  const V = { ibge: null, aba: 'sol', itens: [], mapa: null, pontos: {}, det: null, st: {}, dmapa: null };
  const quando = d => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const chip = (cor, nome) => '<span style="display:inline-block;width:11px;height:11px;border-radius:2px;border:1px solid #888;vertical-align:middle;background:' + E(cor || '#fff') + '"></span> ' + E(nome || '');

  /* ── sessão do SGA (mesma do painel, neste navegador) ──────────────── */
  function sessao() {
    try { const s = JSON.parse(localStorage.getItem('sga_session') || 'null'); if (s && s.access_token && s.expires_at && s.expires_at * 1000 > Date.now()) return s; } catch (_) {}
    return null;
  }
  async function api(metodo, caminho, corpo, form) {
    const s = sessao(); if (!s) throw Object.assign(new Error('sessão encerrada: entre de novo'), { status: 401 });
    const h = { Authorization: 'Bearer ' + s.access_token }; if (corpo !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetch(API + '/api/processo/' + V.ibge + caminho, { method: metodo, headers: h, body: form || (corpo !== undefined ? JSON.stringify(corpo) : undefined) });
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : j.erro || 'erro ' + r.status), { status: r.status, dados: j });
    return j;
  }
  const erro = (id, e) => { svcErro(id, e.message || String(e)); if (e.status === 401) setTimeout(srvInicio, 1500); };

  /* ── tela inicial: entrar, município e abas ────────────────────────── */
  window.srvInicio = function () {
    const s = sessao(), topo = document.getElementById('v-topo'), corpo = document.getElementById('v-corpo'); svcErro('v-erro');
    if (!s) {
      topo.innerHTML = '<div class="card"><h2>🏛️ Área do servidor</h2><div class="aviso">Para os servidores da prefeitura com usuário do SGA. O login é feito na página do SGA e volta para cá.</div>' +
        '<button class="btn btn-p" id="v-entrar" style="margin-top:10px">Entrar com o login do SGA</button></div>';
      corpo.innerHTML = '<div id="v-semsessao"></div>'; semSessao();
      document.getElementById('v-entrar').onclick = () => { location.href = '/login.html?volta=app'; };
      return mostrar('t-srv');
    }
    const az = [...MUNICIPIOS].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), atual = V.ibge || localStorage.getItem('sga_srv_mun') || localStorage.getItem('sga_svc_mun') || '';
    topo.innerHTML = '<div class="card"><h2>🏛️ Área do servidor</h2><div class="aviso" id="v-quem">Conectado como <b>' + E(s.email || '') + '</b></div>' +
      '<label>Município</label><select id="v-mun"><option value="">Selecione o município…</option>' + az.map(m => '<option value="' + m.cod_ibge + '"' + (String(atual) === String(m.cod_ibge) ? ' selected' : '') + '>' + E(m.nome) + '</option>').join('') + '</select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px"><button class="btn btn-p" id="v-aba-sol" style="padding:9px">Solicitações</button><button class="btn btn-s" id="v-aba-novo" style="padding:9px">Novo pedido</button>' +
      '<button class="btn btn-s" id="v-aba-rec" style="padding:9px">🧭 Recadastramento</button><button class="btn btn-s" id="v-aba-campo" style="padding:9px">🌳 Árvores e postes</button><button class="btn btn-s" id="v-sair" style="padding:9px;grid-column:1/-1">Sair</button></div></div>';
    document.getElementById('v-sair').onclick = () => { localStorage.removeItem('sga_session'); V.ibge = null; srvInicio(); };
    document.getElementById('v-mun').onchange = e => { V.ibge = e.target.value; localStorage.setItem('sga_srv_mun', V.ibge); abrirAba(V.aba); };
    document.getElementById('v-aba-sol').onclick = () => abrirAba('sol');
    document.getElementById('v-aba-novo').onclick = () => abrirAba('novo');
    document.getElementById('v-aba-rec').onclick = () => abrirAba('rec');
    document.getElementById('v-aba-campo').onclick = () => abrirAba('campo');
    V.ibge = document.getElementById('v-mun').value || null;
    mostrar('t-srv'); abrirAba(V.aba);
  };
  /* A lista de municípios pode chegar depois de a área abrir (rede lenta): completa o campo sem desfazer a escolha
     e, se havia um município salvo neste aparelho, abre a aba dele. */
  window.srvMunicipios = function () {
    const sel = document.getElementById('v-mun'); if (!sel || !sessao()) return;
    const atual = sel.value || V.ibge || localStorage.getItem('sga_srv_mun') || localStorage.getItem('sga_svc_mun') || '';
    const az = [...MUNICIPIOS].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    sel.innerHTML = '<option value="">Selecione o município…</option>' + az.map(m => '<option value="' + m.cod_ibge + '"' + (String(atual) === String(m.cod_ibge) ? ' selected' : '') + '>' + E(m.nome) + '</option>').join('');
    if (!V.ibge && sel.value) { V.ibge = sel.value; abrirAba(V.aba); }
  };
  function abrirAba(aba) {
    V.aba = aba;
    ['sol', 'novo', 'rec', 'campo'].forEach(k => { const b = document.getElementById('v-aba-' + k); if (b) b.className = 'btn ' + (k === aba ? 'btn-p' : 'btn-s'); });
    if (aba !== 'rec') recParar();
    if (aba !== 'campo') sgaCampo.parar();
    const corpo = document.getElementById('v-corpo'); svcErro('v-erro');
    if (aba === 'campo') return sgaCampo.abrir(corpo, V.ibge);          // árvores e postes (F151), em campo.js
    if (!V.ibge) { corpo.innerHTML = '<div class="aviso">Escolha o município.</div>'; return; }
    if (aba === 'novo') return novoPedido(corpo);
    if (aba === 'rec') return recPlanos(corpo);
    corpo.innerHTML = '<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><select id="v-sit" style="flex:1"><option value="andamento">Em andamento</option><option value="rascunho">Rascunho</option>' +
      '<option value="encerrada">Encerradas</option><option value="">Todas</option></select><label style="display:flex;gap:6px;align-items:center;font-weight:400;margin:0"><input type="checkbox" id="v-minhas" style="width:auto"> só as minhas</label></div>' +
      '<div id="v-mapa" style="height:260px;border-radius:10px;margin-top:10px;background:#e7efeb"></div></div><div id="v-lista"></div>';
    document.getElementById('v-sit').onchange = carregarLista; document.getElementById('v-minhas').onchange = carregarLista;
    carregarLista();
  }

  /* ── solicitações no mapa e na lista (nº 152) ──────────────────────── */
  async function carregarLista() {
    const lista = document.getElementById('v-lista'); if (!lista) return;
    const sit = document.getElementById('v-sit').value, minhas = document.getElementById('v-minhas').checked;
    lista.innerHTML = '<div class="aviso">Carregando…</div>';
    try {
      const j = await api('GET', '/solicitacoes?' + (sit ? 'situacao=' + sit : '') + (minhas ? '&minhas=1' : ''));
      V.itens = j.itens;
      lista.innerHTML = j.itens.length ? j.itens.map(i => '<div class="card" data-vsol="' + i.id + '" style="cursor:pointer;border-left:6px solid ' + E(i.cor || (SIT[i.situacao] || [])[1] || '#ccc') + '">' +
        '<b>' + E(i.codigo) + '</b> · ' + E(i.fluxo) + (i.categoria ? ' · ' + E(i.categoria) : '') + '<div class="aviso">' + chip(i.cor, i.etapa) + ' · ' + E((SIT[i.situacao] || [i.situacao])[0]) + (i.resultado ? ' — ' + E(i.resultado) : '') +
        ' · analista: ' + E(i.analista_email || '—') + (i.requerente ? ' · ' + E(i.requerente) : '') + '</div>' + (i.lat != null ? '<button class="btn btn-s" data-vponto="' + i.id + '" style="padding:6px;margin-top:6px">📍 Ver no mapa</button>' : '') + '</div>').join('')
        : '<div class="aviso">Nenhuma solicitação com este filtro.</div>';
      lista.querySelectorAll('[data-vsol]').forEach(c => { c.onclick = ev => { if (ev.target.dataset.vponto) return; srvDetalhe(+c.dataset.vsol); }; });
      lista.querySelectorAll('[data-vponto]').forEach(b => { b.onclick = () => destacar(+b.dataset.vponto); });
      await desenharMapa(j.itens);
    } catch (e) { lista.innerHTML = ''; erro('v-erro', e); }
  }
  async function desenharMapa(itens) {
    let L; try { L = await svcCarregarLeaflet(); } catch (e) { const m = document.getElementById('v-mapa'); if (m) m.textContent = e.message; return; }
    if (!document.getElementById('v-mapa')) return;
    if (V.mapa) { V.mapa.remove(); V.mapa = null; }
    const m = MUNICIPIOS.find(x => String(x.cod_ibge) === String(V.ibge));
    V.mapa = L.map('v-mapa').setView(m && m.lat != null ? [m.lat, m.lng] : [-30, -51.2], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(V.mapa);
    V.pontos = {};
    const com = itens.filter(i => i.lat != null);
    com.forEach(i => {
      const p = L.circleMarker([i.lat, i.lon], { radius: 9, color: '#fff', weight: 2, fillColor: i.cor || '#5c6f66', fillOpacity: 0.95 }).addTo(V.mapa)
        .bindTooltip(i.codigo + ' · ' + i.etapa).on('click', () => srvDetalhe(i.id));
      p.options.vsol = i.id; V.pontos[i.id] = p;
    });
    if (com.length) V.mapa.fitBounds(L.latLngBounds(com.map(i => [i.lat, i.lon])).pad(0.3), { maxZoom: 17 });
  }
  function destacar(id) {
    const p = V.pontos[id]; if (!p || !V.mapa) return;
    Object.values(V.pontos).forEach(x => x.setStyle({ weight: 2, color: '#fff', radius: 9 }));
    p.setStyle({ weight: 4, color: '#000', radius: 13 }); p.bringToFront(); p.openTooltip();
    V.mapa.setView(p.getLatLng(), Math.max(V.mapa.getZoom(), 17));
    document.getElementById('v-mapa').scrollIntoView({ block: 'center' });
  }

  /* ── novo pedido: inclusive as categorias privadas (só para quem está logado; nº 132) ── */
  async function novoPedido(corpo) {
    corpo.innerHTML = '<div class="aviso">Carregando…</div>';
    try {
      const [c, f] = await Promise.all([api('GET', '/categorias'), api('GET', '/solicitacoes/fluxos')]);
      const cats = c.itens, raiz = id => { const x = cats.find(k => k.id === id); return x && x.pai_id ? cats.find(k => k.id === x.pai_id) || x : x; };
      const privada = id => { const x = cats.find(k => k.id === id), p = x && x.pai_id ? cats.find(k => k.id === x.pai_id) : null; return !!((x && x.privada) || (p && p.privada)); };
      const grupos = new Map();
      f.itens.forEach(fl => { const r = fl.categoria_id != null ? raiz(fl.categoria_id) : null, k = r ? r.id : 0; if (!grupos.has(k)) grupos.set(k, { cat: r, fluxos: [] }); grupos.get(k).fluxos.push(fl); });
      corpo.innerHTML = grupos.size ? [...grupos.values()].map(g => '<div class="card" data-vcat="' + (g.cat ? g.cat.id : 0) + '" style="border-left:6px solid ' + E((g.cat && g.cat.cor) || '#d7e2dc') + '"><h2 style="font-size:15px">' +
        (g.cat ? (g.cat.tem_icone ? '<img alt="" src="' + API + '/api/processo/' + V.ibge + '/categoria/' + g.cat.id + '/icone" style="width:22px;height:22px;object-fit:contain;vertical-align:middle"> ' : '') + E(g.cat.nome) + (privada(g.cat.id) ? ' <span data-vpriv title="Categoria privada: não aparece para o cidadão">🔒 privada</span>' : '') : 'Outros serviços') + '</h2>' +
        g.fluxos.map(fl => { const sub = fl.categoria_id != null ? cats.find(k => k.id === fl.categoria_id) : null;
          return '<button class="btn btn-s" data-vfluxo="' + fl.id + '" style="text-align:left;margin-top:6px">' + E(fl.nome) + (sub && sub.pai_id ? ' <span class="aviso">· ' + E(sub.nome) + (sub.privada && !privada(g.cat && g.cat.id) ? ' 🔒' : '') + '</span>' : '') + '</button>'; }).join('') + '</div>').join('')
        : '<div class="aviso">Nenhum serviço que o seu perfil possa abrir neste município.</div>';
      corpo.querySelectorAll('[data-vfluxo]').forEach(b => { b.onclick = () => abrirNovo(f.itens.find(x => x.id === +b.dataset.vfluxo)); });
    } catch (e) { corpo.innerHTML = ''; erro('v-erro', e); }
  }
  function abrirNovo(fl) {
    const corpo = document.getElementById('v-corpo');
    corpo.innerHTML = '<div class="card"><h2>' + E(fl.nome) + '</h2><div class="aviso">Começa em rascunho na etapa ' + E(fl.etapa_nome || '') + '.</div>' +
      '<label>Nome do requerente *</label><input id="v-nreq" maxlength="200"><label>Observações</label><textarea id="v-nobs" maxlength="2000"></textarea>' +
      '<button class="btn btn-p" id="v-nabrir" style="margin-top:10px">Abrir o pedido</button><button class="btn btn-s" id="v-nvolta" style="margin-top:6px">Voltar</button></div>';
    document.getElementById('v-nvolta').onclick = () => abrirAba('novo');
    document.getElementById('v-nabrir').onclick = async () => {
      try { const r = await api('POST', '/solicitacoes', { fluxo_id: fl.id, requerente: { nome: document.getElementById('v-nreq').value }, observacoes: document.getElementById('v-nobs').value }); await srvDetalhe(r.id); }
      catch (e) { erro('v-erro', e); }
    };
  }

  /* ── detalhe: formulário, ações, respostas do boletim, fotos, mensagens e histórico ── */
  function valor(c, v, d) {
    if (Array.isArray(v)) return E(v.join(', '));
    if (v && typeof v === 'object') {
      if (c.tipo === 'arquivo') return '<a href="#" data-varq="' + E(v.arquivo_id) + '">📎 ' + E(v.nome) + '</a>';
      if (c.tipo === 'mapa') return E(Number(v.lat).toFixed(6) + ', ' + Number(v.lon).toFixed(6));
      if (c.tipo === 'imovel') return imovel(v.lote_id, (d.imoveis || {})[v.lote_id] || {});
      return '';
    }
    return E(v);
  }
  function imovel(id, l) {
    let h = 'Cadastro principal nº ' + E(id) + ' · identificação do lote ' + E(l.identificacao || l.cod_lote || '—') + ' · inscrição imobiliária <b>' + E(l.inscricao || '—') + '</b>';
    if ('proprietarios' in l) h += '<div class="aviso">' + (l.proprietarios === null ? 'Proprietário: só o administrador e o técnico responsável veem.' : 'Proprietário: ' + (l.proprietarios.length ? E(l.proprietarios.map(p => p.nome).join(', ')) : 'não cadastrado')) + '</div>';
    return h;
  }
  const podeFotos = d => d.situacao !== 'encerrada' && (d.pode.enviar || d.pode.corrigir || (d.pode.atuar && d.situacao === 'andamento'));
  window.srvDetalhe = async function (id) {
    const box = document.getElementById('v-det'); svcErro('v-det-erro'); svcErro('v-erro');
    let d; try { d = await api('GET', '/solicitacao/' + id); } catch (e) { return erro(document.getElementById('t-srv-sol').classList.contains('on') ? 'v-det-erro' : 'v-erro', e); }
    V.det = d; V.st = {};
    const p = d.pode, rq = d.requerente, sit = SIT[d.situacao] || [d.situacao, '#5c6f66'];
    let h = '<div class="card" id="v-cab"><h2>' + E(d.codigo) + '</h2><div class="aviso">' + E(d.fluxo) + (d.categoria ? ' · ' + E(d.categoria) : '') + '</div>' +
      '<div style="margin-top:6px"><span class="status-pill" style="background:' + sit[1] + '">' + sit[0] + (d.resultado ? ' — ' + E(d.resultado) : '') + '</span></div>' +
      '<div style="margin-top:6px" id="v-etapa">Etapa: ' + chip(d.etapa.cor, d.etapa.nome) + ' <span class="aviso">desde ' + quando(d.etapa.desde) + '</span></div>' +
      '<div class="aviso">Analista: <b id="v-anal">' + E(d.analista_email || '—') + '</b>' + (d.equipe ? ' · equipe ' + E(d.equipe.nome) : '') + (d.prazo ? ' · prazo: ' + quando(d.prazo.vence_em) + ' → ' + E(d.prazo.destino_nome) : '') + '</div>' +
      '<div class="aviso">Requerente: <b>' + E(rq.nome || '') + '</b>' + (d.pessoais ? (rq.cpf ? ' · CPF ' + E(rq.cpf) : '') + (rq.telefone ? ' · ' + E(rq.telefone) : '') + (rq.email ? ' · ' + E(rq.email) : '') : ' (contato: só o administrador e o técnico responsável veem)') + '</div>' +
      (d.observacoes ? '<div class="aviso">Observações: ' + E(d.observacoes) + '</div>' : '') +
      '<button class="btn btn-s" id="v-imprimir" style="margin-top:8px">🖨️ Imprimir a solicitação</button></div>';
    if (d.local || d.lat != null) h += '<div class="card"><h2 style="font-size:15px">📍 Local</h2><div id="v-dend">' + E((d.local && d.local.endereco) || 'sem endereço de referência') + '</div><div id="v-dmapa" style="height:200px;border-radius:10px;margin-top:6px;background:#e7efeb"></div></div>';
    if (d.formulario && d.formulario.oculto) h += '<div class="card aviso" id="v-foculto">O formulário desta etapa (' + E(d.formulario.nome) + ') não está liberado para o seu perfil.</div>';
    else if (d.formulario) h += '<div class="card" id="v-form"><h2 style="font-size:15px">' + E(d.formulario.nome) + ' <span class="aviso">(etapa ' + E(d.etapa.nome) + ')</span></h2><div id="v-campos"></div></div>';
    if (p.responder) h += '<button class="btn btn-s" id="v-grava">💾 Gravar respostas</button>';
    if (p.enviar) h += '<button class="btn btn-p" id="v-envia" style="margin-top:6px">✅ Enviar a solicitação</button>';
    if (p.assumir) h += '<button class="btn btn-s" id="v-assume" style="margin-top:6px">✋ Assumir</button>';
    if (p.parecer) h += '<div class="card" id="v-parecer"><h2 style="font-size:15px">Parecer do formulário do requerente</h2>' + (d.parecer ? '<div class="aviso">Último: ' + E(d.parecer.situacao) + (d.parecer.texto ? ' — ' + E(d.parecer.texto) : '') + '</div>' : '') +
      '<label>O que corrigir / observação</label><input id="v-prtx" maxlength="1000"><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px"><button class="btn btn-s" id="v-praprova">Aprovar</button><button class="btn btn-s" id="v-prreprova">Reprovar</button></div></div>';
    if (p.atuar && d.opcoes.length) h += '<div class="card" id="v-tramitar"><h2 style="font-size:15px">Concluir a etapa</h2><label>Seguir para</label><select id="v-op">' + d.opcoes.map(o => '<option value="' + E(o.id) + '">' + E(o.rotulo) + '</option>').join('') + '</select>' +
      '<label>Parecer</label><textarea id="v-par" maxlength="2000"></textarea><button class="btn btn-p" id="v-tram" style="margin-top:8px">Concluir a etapa</button></div>';
    if (d.respostas.length) h += '<div class="card" id="v-resp"><h2 style="font-size:15px">Respostas das etapas</h2>' + d.respostas.map(r => '<div style="margin-top:6px"><b>' + E(r.etapa) + '</b>' + (r.formulario ? ' · ' + E(r.formulario) : '') +
      (r.oculta ? ' <span class="aviso">(não liberadas para o seu perfil)</span>' : r.campos.filter(c => r.valores[c.chave] != null && r.valores[c.chave] !== '').map(c => '<div class="hist"><b>' + E(c.rotulo) + ':</b> ' + valor(c, r.valores[c.chave], d) + '</div>').join('')) + '</div>').join('') + '</div>';
    const fotos = d.fotos || [], pf = podeFotos(d);
    if (fotos.length || pf) h += '<div class="card" id="v-fotos"><h2 style="font-size:15px">📷 Fotos <span class="aviso">(' + fotos.length + ' de 10)</span></h2><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">' +
      fotos.map(f => '<div style="position:relative" data-vfoto="' + f.id + '"><img alt="' + E(f.nome) + '" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;background:#e7efeb">' + (f.minha && pf ? '<button data-vfx="' + f.id + '" style="position:absolute;top:2px;right:2px;border:none;border-radius:50%;width:26px;height:26px;background:#000a;color:#fff">✕</button>' : '') + '</div>').join('') + '</div>' +
      (pf && fotos.length < 10 ? '<label class="btn btn-s" style="text-align:center;margin-top:8px">📷 Enviar foto<input type="file" id="v-fotoin" accept="image/jpeg,image/png" capture="environment" style="display:none"></label>' : '') + '</div>';
    if (d.situacao !== 'rascunho') {
      const ms = d.mensagens || [];
      h += '<div class="card" id="v-msgs"><h2 style="font-size:15px">💬 Mensagens</h2>' + (ms.length ? ms.map(m => '<div class="hist" data-vmsg="' + m.id + '" style="' + (m.privada ? 'background:#fff8e1;' : '') + '"><b>' + (m.privada ? '🔒 interna' : m.autor === 'requerente' ? 'Requerente' : 'Prefeitura') + '</b> · ' + quando(m.em) + ' · ' + E(m.autor_email || '') +
        '<div style="white-space:pre-wrap;color:var(--txt)">' + E(m.texto) + '</div></div>').join('') : '<div class="aviso">Nenhuma mensagem.</div>') +
        (p.mensagem ? '<label>Nova mensagem</label><textarea id="v-msgtx" maxlength="2000"></textarea>' + (p.analista ? '<label style="display:flex;gap:8px;font-weight:400"><input type="checkbox" id="v-msgpriv" style="width:auto"> interna (só os analistas veem)</label>' : '') +
          '<button class="btn btn-s" id="v-msgok">Enviar mensagem</button>' : '') + '</div>';
    }
    h += '<div class="card" id="v-hist"><h2 style="font-size:15px">Histórico</h2>' + d.historico.map(e => '<div class="hist">' + quando(e.em) + ' — <b>' + E(EVT[e.tipo] || e.tipo) + '</b> ' +
      E([e.de_nome && e.para_nome && e.de_nome !== e.para_nome ? e.de_nome + ' → ' + e.para_nome : (e.para_nome || ''), e.texto || ''].filter(Boolean).join(' · ')) + ' <span class="aviso">' + E(e.por_email || 'sistema') + '</span></div>').join('') + '</div>';
    box.innerHTML = h;
    if (!document.getElementById('t-srv-sol').classList.contains('on')) mostrar('t-srv-sol'); else window.scrollTo(0, 0);
    ligar(d);
  };
  async function depois(id, texto) { await srvDetalhe(id); const ok = document.createElement('div'); ok.className = 'card'; ok.id = 'v-ok'; ok.style.borderColor = 'var(--claro)'; ok.textContent = texto; document.getElementById('v-det').prepend(ok); }
  function ligar(d) {
    const sel = x => document.querySelector('#v-det ' + x), p = d.pode, form = d.formulario && !d.formulario.oculto ? campos(document.getElementById('v-campos'), d) : null;
    const erros = e => { document.querySelectorAll('#v-det [data-verr]').forEach(x => { x.textContent = ''; }); const er = (e.dados && e.dados.erros) || {};
      Object.keys(er).forEach(k => { const x = document.querySelector('#v-det [data-verr="' + CSS.escape(k) + '"]'); if (x) x.textContent = er[k]; }); erro('v-det-erro', e); };
    const gravar = () => api('PUT', '/solicitacao/' + d.id + '/respostas', form ? { valores: form.coletar() } : {});
    if (sel('#v-grava')) sel('#v-grava').onclick = async () => { try { await gravar(); await depois(d.id, 'Respostas gravadas.'); } catch (e) { erros(e); } };
    if (sel('#v-envia')) sel('#v-envia').onclick = async () => { try { if (p.responder) await gravar(); await api('POST', '/solicitacao/' + d.id + '/enviar'); await depois(d.id, 'Solicitação ' + d.codigo + ' enviada.'); } catch (e) { erros(e); } };
    if (sel('#v-assume')) sel('#v-assume').onclick = async () => { try { await api('POST', '/solicitacao/' + d.id + '/assumir'); await depois(d.id, 'Você assumiu a solicitação.'); } catch (e) { erro('v-det-erro', e); } };
    if (sel('#v-tram')) sel('#v-tram').onclick = async () => {
      try { if (p.responder) await gravar(); const r = await api('POST', '/solicitacao/' + d.id + '/tramitar', { opcao: sel('#v-op').value, parecer: sel('#v-par').value });
        await depois(d.id, r.situacao === 'encerrada' ? 'Solicitação encerrada: ' + r.resultado + '.' : 'Etapa concluída.'); } catch (e) { erros(e); } };
    const parecer = async s => { try { await api('POST', '/solicitacao/' + d.id + '/parecer', { situacao: s, texto: sel('#v-prtx').value }); await depois(d.id, 'Parecer: formulário do requerente ' + s + '.'); } catch (e) { erro('v-det-erro', e); } };
    if (sel('#v-praprova')) sel('#v-praprova').onclick = () => parecer('aprovado');
    if (sel('#v-prreprova')) sel('#v-prreprova').onclick = () => parecer('reprovado');
    if (sel('#v-msgok')) sel('#v-msgok').onclick = async () => {
      try { await api('POST', '/solicitacao/' + d.id + '/mensagem', { texto: sel('#v-msgtx').value, privada: !!(sel('#v-msgpriv') && sel('#v-msgpriv').checked) }); await depois(d.id, 'Mensagem enviada.'); } catch (e) { erro('v-det-erro', e); } };
    document.querySelectorAll('#v-det [data-vfoto] img').forEach(async img => {
      try { const r = await api('GET', '/solicitacao/' + d.id + '/foto/' + img.parentNode.dataset.vfoto + '/link'); img.src = r.url; img.onclick = () => window.open(r.url, '_blank', 'noopener'); } catch (_) { img.alt = 'foto indisponível'; } });
    document.querySelectorAll('#v-det [data-vfx]').forEach(b => { b.onclick = async () => { try { await api('DELETE', '/solicitacao/' + d.id + '/foto/' + b.dataset.vfx); await depois(d.id, 'Foto retirada.'); } catch (e) { erro('v-det-erro', e); } }; });
    if (sel('#v-fotoin')) sel('#v-fotoin').onchange = async ev => {
      const a = ev.target.files[0]; if (!a) return; const fd = new FormData(); fd.append('arquivo', a, a.name);
      try { const j = await api('POST', '/solicitacao/' + d.id + '/foto', undefined, fd); await depois(d.id, 'Foto ' + j.nome + ' enviada.'); } catch (e) { erro('v-det-erro', e); ev.target.value = ''; } };
    document.querySelectorAll('#v-det [data-varq]').forEach(a => { a.onclick = async ev => { ev.preventDefault(); try { const r = await api('GET', '/solicitacao/' + d.id + '/arquivo/' + a.dataset.varq + '/link'); window.open(r.url, '_blank', 'noopener'); } catch (e) { erro('v-det-erro', e); } }; });
    sel('#v-imprimir').onclick = () => imprimir(d);
    const pt = d.local ? [d.local.lat, d.local.lon] : d.lat != null ? [d.lat, d.lon] : null;
    if (pt) svcCarregarLeaflet().then(L => {
      if (!document.getElementById('v-dmapa')) return; if (V.dmapa) { V.dmapa.remove(); V.dmapa = null; }
      V.dmapa = L.map('v-dmapa').setView(pt, 17); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(V.dmapa);
      L.circleMarker(pt, { radius: 9, color: '#fff', weight: 2, fillColor: d.etapa.cor || '#5c6f66', fillOpacity: 0.95 }).addTo(V.dmapa);
    }).catch(() => {});
  }
  /** formulário da etapa com o login: os mesmos tipos do formulário do processo digital; devolve { coletar } */
  function campos(box, d) {
    const f = d.formulario, v = f.valores || {}, pode = !!f.pode_preencher, ro = pode ? '' : ' disabled', st = V.st;
    const ob = k => (Object.prototype.hasOwnProperty.call(f.obrigatorios || {}, k) ? f.obrigatorios[k] : (f.campos.find(c => c.chave === k) || {}).obrigatorio);
    box.innerHTML = f.campos.map(c => {
      const k = E(c.chave), x = v[c.chave]; let inp = '';
      if (c.tipo === 'texto') inp = '<input data-vr="' + k + '" value="' + E(x == null ? '' : x) + '"' + (c.mascara ? ' data-mask="' + c.mascara + '" inputmode="numeric"' : '') + ro + '>';
      else if (c.tipo === 'unica') inp = '<select data-vr="' + k + '"' + ro + '><option value="">Selecione…</option>' + c.opcoes.map(o => '<option' + (x === o ? ' selected' : '') + '>' + E(o) + '</option>').join('') + '</select>';
      else if (c.tipo === 'multipla') inp = c.opcoes.map(o => '<label style="display:flex;gap:8px;font-weight:400"><input type="checkbox" style="width:auto" data-vr="' + k + '" value="' + E(o) + '"' + (Array.isArray(x) && x.includes(o) ? ' checked' : '') + ro + '> ' + E(o) + '</label>').join('');
      else if (c.tipo === 'data') inp = '<input type="date" data-vr="' + k + '" value="' + E(x || '') + '"' + ro + '>';
      else if (c.tipo === 'arquivo') { st[c.chave] = x || null; inp = '<div data-vv="' + k + '">' + (x ? '📎 ' + E(x.nome) : '<span class="aviso">nenhum arquivo</span>') + '</div>' + (pode ? '<input type="file" data-varqin="' + k + '" accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg">' : ''); }
      else if (c.tipo === 'mapa') { st[c.chave] = x || null; inp = '<div data-vv="' + k + '">' + (x ? '📍 ' + Number(x.lat).toFixed(6) + ', ' + Number(x.lon).toFixed(6) : '') + '</div>' + (pode ? '<button class="btn btn-s" data-vgps="' + k + '">📍 Usar minha localização</button>' : ''); }
      else if (c.tipo === 'imovel') { st[c.chave] = x || null; inp = '<div data-vv="' + k + '">' + (x ? imovel(x.lote_id, (d.imoveis || {})[x.lote_id] || {}) : '') + '</div>' +
        (pode ? '<input data-vbusca="' + k + '" placeholder="Inscrição ou código do lote"><button class="btn btn-s" data-vbus="' + k + '">🔎 Pesquisar</button><button class="btn btn-s" data-vlgps="' + k + '">📍 Lote onde estou</button><div data-vres="' + k + '"></div>' : ''); }
      return '<div><label>' + E(c.rotulo) + (ob(c.chave) ? ' *' : '') + '</label>' + inp + '<div class="aviso" style="color:var(--red)" data-verr="' + k + '"></div></div>';
    }).join('');
    box.querySelectorAll('[data-mask]').forEach(svcMascara);
    const vv = k => box.querySelector('[data-vv="' + CSS.escape(k) + '"]');
    const gps = ok => navigator.geolocation.getCurrentPosition(q => ok({ lat: +q.coords.latitude.toFixed(7), lon: +q.coords.longitude.toFixed(7) }), () => svcErro('v-det-erro', 'Não foi possível obter a localização.'), { enableHighAccuracy: true, timeout: 12000 });
    const pub = async c => { const r = await fetch(API + '/api/processo/' + V.ibge + c); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || 'erro ' + r.status); return j; };
    const lote = (k, l) => { st[k] = { lote_id: l.id }; vv(k).innerHTML = imovel(l.id, l); const r = box.querySelector('[data-vres="' + CSS.escape(k) + '"]'); if (r) r.innerHTML = ''; };
    box.querySelectorAll('[data-varqin]').forEach(i => { i.onchange = async () => {
      const k = i.dataset.varqin, a = i.files[0]; if (!a) return; const fd = new FormData(); fd.append('campo', k); fd.append('arquivo', a, a.name);
      try { const j = await api('POST', '/solicitacao/' + d.id + '/arquivo', undefined, fd); st[k] = { arquivo_id: j.id, nome: j.nome }; vv(k).innerHTML = '📎 <b>' + E(j.nome) + '</b> (enviado; grave as respostas)'; } catch (e) { erro('v-det-erro', e); i.value = ''; } }; });
    box.querySelectorAll('[data-vgps]').forEach(b => { b.onclick = () => gps(q => { st[b.dataset.vgps] = q; vv(b.dataset.vgps).textContent = '📍 ' + q.lat.toFixed(6) + ', ' + q.lon.toFixed(6); }); });
    box.querySelectorAll('[data-vlgps]').forEach(b => { b.onclick = () => gps(async q => { try { lote(b.dataset.vlgps, await pub('/publico/lote-no-ponto?lon=' + q.lon + '&lat=' + q.lat)); } catch (e) { erro('v-det-erro', e); } }); });
    box.querySelectorAll('[data-vbus]').forEach(b => { b.onclick = async () => {
      const k = b.dataset.vbus, t = box.querySelector('[data-vbusca="' + CSS.escape(k) + '"]').value.trim(), res = box.querySelector('[data-vres="' + CSS.escape(k) + '"]');
      try { const j = await pub('/publico/lotes?q=' + encodeURIComponent(t));
        res.innerHTML = j.lotes.length ? j.lotes.map(l => '<button class="btn btn-s" data-vlote="' + l.id + '">' + E(l.inscricao || l.identificacao || l.id) + '</button>').join('') : '<div class="aviso">nenhum lote encontrado</div>';
        res.querySelectorAll('[data-vlote]').forEach(x => { x.onclick = () => lote(k, j.lotes.find(l => l.id === +x.dataset.vlote)); });
      } catch (e) { erro('v-det-erro', e); } }; });
    return { coletar() {
      const out = {};
      f.campos.forEach(c => {
        const k = c.chave, ins = [...box.querySelectorAll('[data-vr="' + CSS.escape(k) + '"]')];
        if (c.tipo === 'multipla') out[k] = ins.filter(i => i.checked).map(i => i.value);
        else if (c.tipo === 'arquivo') { if (st[k]) out[k] = { arquivo_id: st[k].arquivo_id }; }
        else if (c.tipo === 'mapa' || c.tipo === 'imovel') { if (st[k]) out[k] = st[k]; }
        else if (ins[0] && ins[0].value !== '') out[k] = ins[0].value;
      });
      return out;
    } };
  }

  /* ── impressão: dados, mapa de localização, questionário, mensagens e histórico (nº 162) ── */
  async function imprimir(d) {
    const box = document.getElementById('v-impressao'), m = MUNICIPIOS.find(x => String(x.cod_ibge) === String(V.ibge)), s = sessao() || {};
    const resp = d.respostas.filter(r => !r.oculta).concat(d.formulario && !d.formulario.oculto && Object.keys(d.formulario.valores || {}).length ? [{ etapa: d.etapa.nome + ' (atual)', formulario: d.formulario.nome, campos: d.formulario.campos, valores: d.formulario.valores }] : []);
    const pt = d.local ? [d.local.lat, d.local.lon] : d.lat != null ? [d.lat, d.lon] : null;
    box.innerHTML = '<div class="card"><h1 style="font-size:18px;margin:0">Solicitação ' + E(d.codigo) + ' — ' + E(d.fluxo) + '</h1><div class="aviso">' + E(m ? m.nome : V.ibge) + ' · impresso em ' + quando(new Date()) + ' por ' + E(s.email || '') + '</div>' +
      '<p>Situação: <b>' + E((SIT[d.situacao] || [d.situacao])[0]) + (d.resultado ? ' — ' + E(d.resultado) : '') + '</b> · etapa ' + chip(d.etapa.cor, d.etapa.nome) + ' · analista ' + E(d.analista_email || '—') + '<br>Requerente: ' + E(d.requerente.nome || '') +
      (d.categoria ? ' · categoria ' + E(d.categoria) : '') + ' · aberta em ' + quando(d.aberta_em) + '</p></div>' +
      '<div class="card" id="v-plocal"><h2 style="font-size:15px">Localização</h2>' + (pt ? '<div>' + E((d.local && d.local.endereco) || '') + ' (' + pt[0].toFixed(6) + ', ' + pt[1].toFixed(6) + ')</div><div id="v-pmapa" style="width:640px;max-width:100%;height:300px;margin-top:6px"></div>' : '<div class="aviso">sem localização</div>') + '</div>' +
      '<div class="card" id="v-pquest"><h2 style="font-size:15px">Questionário do fluxo</h2>' + (resp.length ? resp.map(r => '<div><b>' + E(r.etapa) + '</b>' + (r.formulario ? ' · ' + E(r.formulario) : '') +
        r.campos.filter(c => r.valores[c.chave] != null && r.valores[c.chave] !== '').map(c => '<div class="hist"><b>' + E(c.rotulo) + ':</b> ' + valor(c, r.valores[c.chave], d) + '</div>').join('') + '</div>').join('') : '<div class="aviso">sem respostas</div>') + '</div>' +
      '<div class="card" id="v-pmsgs"><h2 style="font-size:15px">Mensagens</h2>' + ((d.mensagens || []).length ? d.mensagens.map(x => '<div class="hist"><b>' + (x.privada ? 'Interna' : x.autor === 'requerente' ? 'Requerente' : 'Prefeitura') + '</b> · ' + quando(x.em) + '<div>' + E(x.texto) + '</div></div>').join('') : '<div class="aviso">sem mensagens</div>') + '</div>' +
      '<div class="card" id="v-phist"><h2 style="font-size:15px">Histórico de alteração de fases</h2>' + d.historico.map(e => '<div class="hist">' + quando(e.em) + ' — ' + E(EVT[e.tipo] || e.tipo) + ' ' +
        E([e.de_nome && e.para_nome && e.de_nome !== e.para_nome ? e.de_nome + ' → ' + e.para_nome : (e.para_nome || ''), e.texto || ''].filter(Boolean).join(' · ')) + ' · ' + E(e.por_email || 'sistema') + '</div>').join('') + '</div>';
    // fora da tela, mas com tamanho, para o mapa carregar antes da impressão
    box.style.cssText = 'display:block;position:absolute;left:-10000px;top:0;width:680px';
    let feito = false; const fim = () => { if (feito) return; feito = true; window.print(); box.style.cssText = ''; };
    if (!pt) return fim();
    try {
      const L = await svcCarregarLeaflet(), pm = L.map('v-pmapa', { zoomControl: false, attributionControl: true }).setView(pt, 17);
      const cam = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(pm);
      L.circleMarker(pt, { radius: 10, color: '#000', weight: 3, fillColor: d.etapa.cor || '#5c6f66', fillOpacity: 1 }).addTo(pm);
      cam.on('load', () => setTimeout(fim, 300)); setTimeout(fim, 4000);   // imprime quando o fundo do mapa chega (ou depois de 4 s)
    } catch (_) { fim(); }
  }

  /* ── recadastramento: os planos de trabalho do usuário (F142: Planalto nº 45 e 46) ───────────────────────────────
     O plano é criado no SIGWEB pelo administrador e ligado ao e-mail de login do recadastrador; aqui ele vê os lotes no mapa,
     com a etapa de cada um e a própria posição, e marca a etapa (a posição do aparelho vai junto, se o aparelho permitir). */
  const R = { cfg: null, plano: null, geo: null, mapa: null, gl: null, glOk: false, camada: null, eu: null, vigia: null, pos: null, lid: null, bicLid: null, fotLid: null, girar: false, vista: null, seq: 0, cams: [], camOn: {}, camObj: {}, camSeq: 0, camPed: {}, camArea: {}, fonte: 'rede', copia: null, fiscal: false, confPend: new Set() };
  const apiRec = (metodo, caminho, corpo) => recReq(V.ibge, metodo, caminho, corpo);
  async function recReq(ibge, metodo, caminho, corpo) {
    const s = sessao(); if (!s) throw Object.assign(new Error('sessão encerrada: entre de novo'), { status: 401 });
    const fd = corpo instanceof FormData, h = { Authorization: 'Bearer ' + s.access_token }; if (corpo !== undefined && !fd) h['Content-Type'] = 'application/json';          // no envio de arquivo o navegador põe o tipo
    let r; try { r = await fetch(API + '/api/recadastramento/' + ibge + caminho, { method: metodo, headers: h, body: fd ? corpo : corpo !== undefined ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : r.status === 503 ? 'o recadastramento ainda não foi habilitado neste ambiente' : j.erro || 'erro ' + r.status), { status: r.status, dados: j });
    return j;
  }
  const etapa = id => (R.cfg.etapas.find(e => e.id === id) || { nome: id, cor: '#999' });
  /* conferência do fiscal (F145: Nova Prata NP50): o resultado mais recente de cada lote; cada resultado vai com o sinal e o nome, nunca só a cor */
  const CONF_SEM = { id: 'sem', nome: 'Sem conferência', sinal: '○', cor: '#8c8c8c' };
  const conf = id => (((R.cfg && R.cfg.conferencias) || []).find(c => c.id === id) || CONF_SEM);
  const confDe = x => (x && x.conferencia ? x.conferencia.resultado : 'sem');
  const confTxt = id => conf(id).sinal + ' ' + conf(id).nome;
  /** a cor do lote no mapa e na lista: pela etapa; na versão do fiscal, pela conferência */
  const corLote = p => (R.fiscal ? conf(p.conf || 'sem').cor : etapa(p.etapa).cor);
  /** leva a conferência de cada lote para os contornos (é o que os dois mapas pintam na versão do fiscal) */
  function confGeo() { const de = {}; R.plano.lotes.forEach(x => { de[x.lote_id] = confDe(x); }); ((R.geo && R.geo.features) || []).forEach(f => { f.properties.conf = de[f.properties.lote_id] || 'sem'; }); }
  function barraConf(c) {
    if (!c) return '';
    const itens = ((R.cfg && R.cfg.conferencias) || []).map(k => ({ k, n: k.id === 'sem' ? c.sem : c.por_resultado[k.id] || 0 }));
    return '<div class="aviso" id="v-rcres" style="margin-top:4px">Conferência do fiscal: ' + itens.map(i => '<span style="white-space:nowrap;margin-right:8px">' + chip(i.k.cor, i.k.sinal + ' ' + i.k.nome) + ' <b>' + i.n + '</b></span>').join('') + '</div>';
  }
  function recParar() { trjParar(); if (R.vigia != null && navigator.geolocation) navigator.geolocation.clearWatch(R.vigia); R.vigia = null; mapaTirar(); }
  function barra(r) {
    return '<div style="display:flex;gap:2px;height:12px;border-radius:4px;overflow:hidden;background:#eef1ef;margin-top:6px">' + R.cfg.etapas.filter(e => r.por_etapa[e.id]).map(e => '<span style="flex:' + r.por_etapa[e.id] + ';background:' + e.cor + '"></span>').join('') + '</div>' +
      '<div class="aviso" style="margin-top:4px">' + R.cfg.etapas.map(e => '<span style="white-space:nowrap;margin-right:8px">' + chip(e.cor, e.nome) + ' <b>' + (r.por_etapa[e.id] || 0) + '</b></span>').join('') + '</div>';
  }
  async function recPlanos(corpo) {
    recParar(); corpo.innerHTML = '<div class="aviso">Carregando…</div>';
    const env = await filaEnviarAgora();          // o que ficou guardado no aparelho vai antes: a lista já vem com ele
    const guard = (await guardados()).filter(g => g.ibge === String(V.ibge));
    try {
      R.cfg = await apiRec('GET', '/config');          // a cada vez: ser fiscal depende do município e do perfil, que o administrador muda
      const j = await apiRec('GET', '/planos?meus=1');
      // versão do fiscal (F145, NP50): os planos dos outros recadastradores, para conferir
      let fis = [], fisOk = true;
      if (R.cfg.fiscal) try { fis = (await apiRec('GET', '/planos?fiscal=1')).itens; } catch (_) { fisOk = false; }          // a lista não veio: as cópias do fiscal ficam no aparelho até ela vir
      // plano que deixou de ser deste usuário (passou a outra pessoa, foi excluído, ou o usuário deixou de ser fiscal): a cópia sai do aparelho
      const fora = guard.filter(g => !j.itens.some(p => p.id === g.plano_id) && (fisOk ? !fis.some(p => p.id === g.plano_id) : !g.plano.modo_fiscal));
      for (const g of fora) try { await OFF().planoApagar(quemSou(), g.plano_id); } catch (_) {}
      const noAp = p => (guard.some(g => g.plano_id === p.id) ? ' <span class="aviso" data-vrguard="' + p.id + '">📥 no aparelho</span>' : '');
      corpo.innerHTML = '<div id="v-rfila"></div>' + (j.itens.length ? j.itens.map(p => '<div class="card" data-vrec="' + p.id + '" style="cursor:pointer"><b>' + E(p.nome) + '</b>' + (p.situacao === 'concluido' ? ' <span class="aviso">(concluído)</span>' : '') + noAp(p) +
          '<div class="aviso">' + p.resumo.total + ' lote(s)' + (p.prazo ? ' · prazo ' + E(p.prazo.split('-').reverse().join('/')) : '') + (p.descricao ? ' · ' + E(p.descricao) : '') + '</div>' + barra(p.resumo) + '</div>').join('')
        : '<div class="card aviso" id="v-rec-vazio">Nenhum plano de trabalho para o seu usuário neste município. O plano é criado no SIGWEB pelo administrador, com o seu e-mail de login.</div>') +
        (R.cfg.fiscal ? '<div class="card" id="v-rfis"><b>🔎 Auditoria (fiscal)</b><div class="aviso">Planos dos outros recadastradores deste município. Abra um plano para conferir o trabalho, lote a lote; o plano pode ficar guardado no aparelho para conferir sem sinal.</div>' +
            (fisOk ? '' : '<div class="aviso" id="v-rfis-erro" style="color:#b23b00">Não foi possível ler os planos para auditar agora.</div>') + '</div>' +
          (fis.length ? fis.map(p => '<div class="card" data-vrecf="' + p.id + '" style="cursor:pointer;border-left:6px solid #5c6f66"><b>' + E(p.nome) + '</b>' + (p.situacao === 'concluido' ? ' <span class="aviso">(concluído)</span>' : '') + noAp(p) +
              '<div class="aviso">' + p.resumo.total + ' lote(s) · recadastrador: ' + E(p.recadastrador_email) + '</div>' + barra(p.resumo) + barraConf(p.conferencias).replace(' id="v-rcres"', '') + '</div>').join('')
            : fisOk ? '<div class="card aviso" id="v-rfis-vazio">Nenhum plano de outro recadastrador neste município.</div>' : '') : '');
      corpo.querySelectorAll('[data-vrec]').forEach(c => { c.onclick = () => recPlano(+c.dataset.vrec, false); });
      corpo.querySelectorAll('[data-vrecf]').forEach(c => { c.onclick = () => recPlano(+c.dataset.vrecf, true); });
    } catch (e) {
      if (e.status === 0 && guard.length) { corpo.innerHTML = '<div id="v-rfila"></div>' + guardadosHtml(guard, '📴 Sem conexão: estes são os planos guardados neste aparelho.'); guardadosLigar(corpo, guard); }
      else { corpo.innerHTML = '<div id="v-rfila"></div>'; erro('v-erro', e); }
    }
    filaTela(env ? env.msg : '');
  }
  /** abre o plano; fiscal = pela versão do fiscal (só leitura e conferência). Sem dizer, fica como o plano já estava aberto */
  async function recPlano(id, fiscal) {
    if (fiscal === undefined) fiscal = R.fiscal;
    const corpo = document.getElementById('v-corpo'); recParar(); corpo.innerHTML = '<div class="aviso">Carregando…</div>';
    const off = OFF(), eu = quemSou(); let reg = null;
    if (off && eu) try { reg = await off.planoLer(eu, id); } catch (_) {}
    let cams;
    try { [R.plano, R.geo, cams] = await Promise.all([apiRec('GET', '/plano/' + id), apiRec('GET', '/plano/' + id + '/geojson'), camLista()]); }
    catch (e) {
      if (reg && (e.status === 0 || (e.status === 401 && !sessao()))) return recGuardado(reg);          // sem rede (ou com a sessão vencida): a cópia do aparelho
      corpo.innerHTML = ''; return erro('v-erro', e);
    }
    R.fonte = 'rede'; R.fiscal = !!fiscal; R.copia = reg ? { municipio: reg.municipio, bic: reg.bic, fundo: reg.fundo || {} } : null;
    if (cams && R.copia) await fundoConferir(cams);          // a lista veio: o fundo guardado acompanha as camadas que a prefeitura mantém no aplicativo
    R.cams = cams || fundoCamadas();          // sem a lista (falha passageira), ficam as camadas cujo fundo está guardado
    await filaSobrepor(); confGeo();
    if (reg) try { await copiaGravar(true); } catch (_) {}          // plano guardado: a cópia do aparelho acompanha o que veio do servidor
    await recPlanoTela();
  }
  /** abre o plano como está guardado no aparelho */
  async function recGuardado(reg) {
    recParar(); V.ibge = reg.ibge; R.cfg = reg.cfg; R.plano = reg.plano; R.geo = reg.geo; R.fonte = 'aparelho'; R.fiscal = !!reg.plano.modo_fiscal;
    // os contornos guardados já trazem a conferência de cada lote
    R.copia = { municipio: reg.municipio, guardado_em: reg.guardado_em, bic: reg.bic, fundo: reg.fundo || {} }; R.cams = fundoCamadas(); camEscolhas();
    await recPlanoTela();
  }
  async function recPlanoTela() {
    const corpo = document.getElementById('v-corpo');
    const p = R.plano;
    corpo.innerHTML = '<div class="card"><button class="btn btn-s" id="v-rvolta" style="padding:6px;width:auto">← Planos</button><h2 style="margin-top:8px">' + E(p.nome) + '</h2>' +
        '<div class="aviso" id="v-rmodo">' + (R.fiscal ? '🔎 Auditoria (fiscal): toque num lote para conferir o trabalho. Recadastrador: ' + E(p.recadastrador_email || '') + (p.situacao === 'aberto' ? '.' : ' · plano concluído.')
          : p.situacao === 'aberto' ? 'Toque num lote para marcar a etapa.' : 'Plano concluído: só consulta.') + '</div><div id="v-roff"></div><div id="v-rfila"></div><div id="v-rbarra">' + barra(p.resumo) + '</div>' +
        '<div id="v-rcbarra">' + (R.fiscal || (p.conferencias && p.conferencias.conferidos) ? barraConf(p.conferencias) : '') + '</div>' +
        '<div id="v-rmapa" style="' + MAPA_CSS + '"></div>' +
        '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px"><button class="btn btn-s" id="v-rpos" style="padding:7px;width:auto">📍 Minha posição</button>' +
          '<button class="btn btn-s" id="v-rgira" style="padding:7px;width:auto"></button><span class="aviso" id="v-rposmsg"></span></div>' +
        '<div id="v-rgctl" style="display:none;margin-top:6px"><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
          [['esq', '⟲', 'Girar o mapa para a esquerda'], ['dir', '⟳', 'Girar o mapa para a direita'], ['mais', 'Inclinar +', 'Inclinar mais o mapa'], ['menos', 'Inclinar −', 'Inclinar menos o mapa'], ['norte', '⬆ Norte', 'Voltar o norte para cima, sem inclinação']]
            .map(b => '<button class="btn btn-s" data-vrg="' + b[0] + '" aria-label="' + b[2] + '" title="' + b[2] + '" style="padding:7px 10px;width:auto">' + b[1] + '</button>').join('') +
          '<span class="aviso" id="v-rgest"></span></div>' +
          '<div class="aviso" style="margin-top:4px">Com dois dedos: torça para girar o mapa e arraste os dois para cima ou para baixo para inclinar.</div></div>' +
        '<div class="aviso" id="v-rgmsg" style="color:#b23b00"></div>' + camQuadro() + '</div>' +
      '<div class="card" id="v-rlote" style="display:none"></div><div class="card" id="v-rbic" style="display:none"></div><div class="card" id="v-rfot" style="display:none"></div>' +
      '<div class="card"><label>Filtrar</label><select id="v-rfil"><option value="">Todas as etapas</option>' + R.cfg.etapas.map(e => '<option value="' + e.id + '">' + E(e.nome) + '</option>').join('') + '</select>' +
        (R.fiscal ? '<select id="v-rcfil" aria-label="Filtrar pela conferência" style="margin-top:6px"><option value="">Todas as conferências</option>' + (R.cfg.conferencias || []).map(k => '<option value="' + k.id + '">' + E(k.sinal + ' ' + k.nome) + '</option>').join('') + '</select>' : '') +
        '<div id="v-rlista"></div></div>';
    document.getElementById('v-rvolta').onclick = () => (sessao() ? abrirAba('rec') : srvInicio());
    document.getElementById('v-rfil').onchange = recLista; if (document.getElementById('v-rcfil')) document.getElementById('v-rcfil').onchange = recLista;
    document.getElementById('v-rpos').onclick = recPosicao;
    document.getElementById('v-rgira').onclick = recGirar;
    corpo.querySelectorAll('[data-vrg]').forEach(b => { b.onclick = () => girarPasso(b.dataset.vrg); });
    corpo.querySelectorAll('[data-vrcam]').forEach(k => { k.onchange = () => camTroca(+k.dataset.vrcam, k.checked); });
    R.bicLid = null; R.lid = null; R.vista = null;
    recLista(); offTela(); filaTela(); await recMapa();
  }
  function recLista() {
    const el = document.getElementById('v-rlista'); if (!el) return;
    const f = document.getElementById('v-rfil').value, cf = document.getElementById('v-rcfil'), fc = cf ? cf.value : '';
    const l = R.plano.lotes.filter(x => (!f || x.etapa === f) && (!fc || confDe(x) === fc)).slice(0, 200);
    el.innerHTML = l.map(x => '<div class="hist" data-vrlote="' + x.lote_id + '" style="cursor:pointer;border-left:5px solid ' + corLote({ etapa: x.etapa, conf: confDe(x) }) + ';padding-left:8px">Lote <b>' + x.lote_id + '</b> · ' + E(x.inscricao || x.cod_lote || '—') +
      ' · ' + E(etapa(x.etapa).nome) + (R.fiscal || x.conferencia ? ' · <span data-vrlconf>' + E(confTxt(confDe(x))) + '</span>' : '') + (x.observacao ? ' <span class="aviso">· ' + E(x.observacao) + '</span>' : '') + '</div>').join('') || '<div class="aviso">Nenhum lote com este filtro.</div>';
    el.querySelectorAll('[data-vrlote]').forEach(d => { d.onclick = () => recLote(+d.dataset.vrlote, true); });
  }
  /* ── o mapa do plano: simples (Leaflet) ou o que gira e inclina (MapLibre GL JS; F146: Planalto nº 52) ───────────
     O mapa simples é o padrão e funciona em qualquer aparelho. "Girar e inclinar" troca para o MapLibre GL JS (a mesma versão do
     mapa 3D do painel, carregada do unpkg só quando é pedida), no mesmo lugar e na mesma escala: gira e inclina com dois dedos,
     com o botão direito do mouse ou pelos botões. A escolha fica guardada no aparelho. Sem WebGL ou sem a biblioteca, fica o simples. */
  const MAPA_CSS = 'height:300px;border-radius:10px;margin-top:10px;background:#e7efeb', K_GIRAR = 'sga_rec_girar', PASSO = 15;
  const ML = 'https://unpkg.com/maplibre-gl@5.24.2/dist/';
  let mlLib = null;
  try { R.girar = localStorage.getItem(K_GIRAR) === '1'; } catch (_) {}
  function carregarML() {
    if (window.maplibregl) return Promise.resolve();
    if (!mlLib) mlLib = new Promise((ok, falhou) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = ML + 'maplibre-gl.css'; document.head.appendChild(css);
      const sc = document.createElement('script'); sc.src = ML + 'maplibre-gl.js';
      sc.onload = () => ok(); sc.onerror = () => { mlLib = null; falhou(new Error('Não foi possível carregar o mapa que gira e inclina (sem internet?). Fica o mapa simples.')); };
      document.head.appendChild(sc);
    });
    return mlLib;
  }
  const temWebGL = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (_) { return false; } };
  const emZoom = new WeakSet();          // mapas simples no meio de uma animação de zoom
  function mapaTirar() {
    const m = R.mapa;
    // o Leaflet retirado no meio de uma animação de zoom dá erro quando a animação termina: nesse caso, sai quando ela acabar
    if (m) { if (emZoom.has(m)) m.once('zoomend', () => m.remove()); else m.remove(); }
    if (R.gl) R.gl.remove();
    R.mapa = R.gl = R.camada = R.eu = null; R.glOk = false; R.camArea = {};          // o mapa novo pede as camadas de novo
  }
  /** quadro novo para o mapa: cada motor deixa classes e estilos no quadro que usou */
  function mapaQuadro() { const v = document.getElementById('v-rmapa'); if (!v) return null; const n = document.createElement('div'); n.id = 'v-rmapa'; n.style.cssText = MAPA_CSS; v.replaceWith(n); return n; }
  /** centro e zoom na escala do mapa simples (o MapLibre conta o zoom com blocos de 512 px: um a menos) */
  function vistaAtual() {
    const m = R.mapa || R.gl; if (!m) return null;
    const c = m.getCenter(); return { lat: c.lat, lon: c.lng, zoom: m.getZoom() + (R.gl ? 1 : 0) };
  }
  function caixaDe(geometrias) {
    let w = 180, s = 90, e = -180, n = -90;
    const anda = c => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(anda); };
    geometrias.forEach(g => g && anda(g.coordinates));
    return w <= e ? [[w, s], [e, n]] : null;
  }
  const feicaoDe = lid => ((R.geo && R.geo.features) || []).find(f => f.properties.lote_id === lid);
  /** no MapLibre, o estilo só aceita mudança depois de carregado */
  function glPronto(fn) { if (R.glOk) fn(R.gl); else if (R.gl) R.gl.once('load', () => fn(R.gl)); }
  async function recMapa(vista) {
    const seq = ++R.seq, msg = document.getElementById('v-rgmsg');
    if (R.girar) {
      let falta = temWebGL() ? '' : 'Este aparelho não desenha o mapa que gira e inclina (WebGL indisponível). Fica o mapa simples.';
      if (!falta) try { await carregarML(); } catch (e) { falta = e.message; }
      if (seq !== R.seq) return;
      if (!falta) try { mapaGl(vista); } catch (e) { falta = 'Este aparelho não conseguiu abrir o mapa que gira e inclina. Fica o mapa simples.'; }
      if (falta) { R.girar = false; try { localStorage.setItem(K_GIRAR, '0'); } catch (_) {} }
      if (msg) msg.textContent = falta;
    }
    if (!R.girar) {
      let L; try { L = await svcCarregarLeaflet(); } catch (e) { const m = document.getElementById('v-rmapa'); if (m) m.textContent = e.message; return; }
      if (seq !== R.seq) return;
      const el = mapaQuadro(); if (!el) return;
      R.mapa = L.map(el).setView(vista ? [vista.lat, vista.lon] : [-29.2, -51.3], vista ? Math.round(vista.zoom) : 15);          // acima do 19 o Leaflet fica no 19, o máximo dos blocos do fundo
      const m = R.mapa; m.on('zoomanim', () => emZoom.add(m)); m.on('zoomend', () => emZoom.delete(m));
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(R.mapa);
      camSimples(L);
      R.camada = L.geoJSON(R.geo, { style: f => ({ color: corLote(f.properties), weight: 2, fillColor: corLote(f.properties), fillOpacity: 0.55 }),
        onEachFeature: (f, l) => { l.on('click', () => recLote(f.properties.lote_id, false));          // o texto é lido na hora: acompanha a etapa e a conferência que mudarem
          l.bindTooltip(() => 'Lote ' + f.properties.lote_id + ' · ' + etapa(f.properties.etapa).nome + (R.fiscal ? ' · ' + conf(f.properties.conf).nome : '')); } }).addTo(R.mapa);
      if (!vista && R.camada.getLayers().length) R.mapa.fitBounds(R.camada.getBounds().pad(0.1), { maxZoom: 18 });
    }
    girarTela(); if (R.lid != null) recDestacar(R.lid, false); if (R.vigia != null) euMostrar();
    camAtualizar();
  }
  function mapaGl(vista) {
    const el = mapaQuadro(); if (!el) return;
    const cores = ['match', ['get', R.fiscal ? 'conf' : 'etapa']];          // na versão do fiscal, a cor é a da conferência
    if (R.fiscal) { R.cfg.conferencias.forEach(k => cores.push(k.id, k.cor)); cores.push(CONF_SEM.cor); }
    else { R.cfg.etapas.forEach(e => cores.push(e.id, e.cor)); cores.push('#999'); }
    const cx = caixaDe(R.geo.features.map(f => f.geometry));
    const onde = vista ? { center: [vista.lon, vista.lat], zoom: vista.zoom - 1 } : cx ? { bounds: cx, fitBoundsOptions: { padding: 24, maxZoom: 17 } } : { center: [-51.3, -29.2], zoom: 14 };
    const plano = R.plano.id;
    recFundo.protocoloGl(maplibregl, id => { const f = R.plano && R.plano.id === plano && fundoPor(id); return f ? { base: f.camada.base, ler: fundoLer(id) } : null; });
    const cam = camGl();
    const gl = new maplibregl.Map(Object.assign({ container: el, maxZoom: 20, attributionControl: { compact: true }, style: { version: 8,
      sources: Object.assign({ osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap' }, lotes: { type: 'geojson', data: R.geo } }, cam.fontes),
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }].concat(cam.camadas, [
        { id: 'lotes-f', type: 'fill', source: 'lotes', paint: { 'fill-color': cores, 'fill-opacity': 0.55 } },
        { id: 'lotes-l', type: 'line', source: 'lotes', paint: { 'line-color': cores, 'line-width': 2 } },
        { id: 'lotes-sel', type: 'line', source: 'lotes', filter: ['==', ['get', 'lote_id'], -1], paint: { 'line-color': '#000', 'line-width': 4 } }]) } }, onde));
    gl.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    gl.once('load', () => { if (R.gl === gl) R.glOk = true; });
    gl.on('click', 'lotes-f', e => { if (e.features && e.features[0]) recLote(e.features[0].properties.lote_id, false); });
    gl.on('rotate', girarTela); gl.on('pitch', girarTela); gl.on('moveend', camAtualizar);
    R.gl = gl;
  }
  /** o botão, os controles e o rumo (para onde aponta o alto da tela, em graus a partir do norte) e a inclinação do mapa */
  function girarTela() {
    const b = document.getElementById('v-rgira'), c = document.getElementById('v-rgctl'), e = document.getElementById('v-rgest'); if (!b) return;
    b.textContent = R.gl ? '🗺 Mapa simples' : '🧭 Girar e inclinar'; c.style.display = R.gl ? '' : 'none';
    if (R.gl) e.textContent = 'Rumo ' + (Math.round(((R.gl.getBearing() % 360) + 360) % 360) % 360) + '° · inclinação ' + Math.round(R.gl.getPitch()) + '°';
  }
  function girarPasso(o) {
    const gl = R.gl; if (!gl) return;
    if (o === 'norte') gl.jumpTo({ bearing: 0, pitch: 0 });
    else if (o === 'esq' || o === 'dir') gl.jumpTo({ bearing: gl.getBearing() + (o === 'esq' ? PASSO : -PASSO) });
    else gl.jumpTo({ pitch: gl.getPitch() + (o === 'mais' ? PASSO : -PASSO) });          // o MapLibre segura a inclinação entre 0° e o máximo dele (60°)
  }
  /** troca de mapa no mesmo lugar e na mesma escala; tocar de novo enquanto o mapa que gira ainda está vindo desiste da troca */
  async function recGirar() {
    R.vista = vistaAtual() || R.vista; R.girar = !R.girar; try { localStorage.setItem(K_GIRAR, R.girar ? '1' : '0'); } catch (_) {}
    mapaTirar(); await recMapa(R.vista);
  }
  /** o lote escolhido com o contorno preto; enquadrar leva o mapa até ele (no que gira, sem mudar o rumo nem a inclinação) */
  function recDestacar(lid, enquadrar) {
    if (R.gl) {
      const f = feicaoDe(lid), cx = f && enquadrar && caixaDe([f.geometry]);
      glPronto(gl => gl.setFilter('lotes-sel', ['==', ['get', 'lote_id'], lid]));
      if (cx) R.gl.fitBounds(cx, { padding: 30, maxZoom: 18, bearing: R.gl.getBearing(), duration: 0 });
      return;
    }
    const l = R.camada && R.camada.getLayers().find(y => y.feature.properties.lote_id === lid);
    if (l && R.mapa) { recPintar(lid); if (enquadrar) R.mapa.fitBounds(l.getBounds(), { maxZoom: 19 }); }
  }
  /** no mapa simples, pinta os lotes pela etapa, com o contorno preto no escolhido */
  function recPintar(lid) {
    if (lid === undefined) lid = R.lid;
    if (R.camada) R.camada.setStyle(f => ({ color: f.properties.lote_id === lid ? '#000' : corLote(f.properties), weight: f.properties.lote_id === lid ? 4 : 2, fillColor: corLote(f.properties) }));
  }
  /** a posição do aparelho no mapa que estiver aberto */
  function euMostrar() {
    if (!R.pos) return;
    if (R.gl) {
      if (!R.eu) { const d = document.createElement('div'); d.className = 'v-reu'; d.title = 'Você está aqui'; d.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#d6336c;border:3px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.5)';
        R.eu = new maplibregl.Marker({ element: d }).setLngLat([R.pos.lon, R.pos.lat]).addTo(R.gl); }
      else R.eu.setLngLat([R.pos.lon, R.pos.lat]);
    } else if (R.mapa) {
      if (!R.eu) R.eu = window.L.circleMarker([R.pos.lat, R.pos.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#d6336c', fillOpacity: 1 }).addTo(R.mapa).bindTooltip('Você está aqui');
      else R.eu.setLatLng([R.pos.lat, R.pos.lon]);
    }
  }
  /* ── camadas do município no mapa do plano (F146: Nova Prata NP42) ───────────────────────────────────────────────
     São as camadas que a prefeitura escolheu para o aplicativo (painel → BIC e acesso → Aplicativo: do cadastro, só com o que é
     aberto ao público, e camadas base em blocos ou WMS). Aqui o recadastrador liga e desliga cada uma; a escolha fica guardada no
     aparelho. Elas ficam por baixo dos lotes do plano e não recebem o toque, que continua sendo do lote. Valem nos dois mapas. */
  const kCam = () => 'sga_rec_camadas_' + V.ibge, VAZIA = { type: 'FeatureCollection', features: [] };
  async function apiApp(caminho) {
    const s = sessao(); if (!s) throw Object.assign(new Error('sessão encerrada: entre de novo'), { status: 401 });
    let r; try { r = await fetch(API + '/api/app/' + V.ibge + caminho, { headers: { Authorization: 'Bearer ' + s.access_token } }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(j.erro || 'erro ' + r.status), { status: r.status });
    return j;
  }
  /** a lista de camadas do aplicativo neste município; sem acesso, sem a configuração ou sem rede, o plano abre sem camadas */
  function camEscolhas() { R.camOn = {}; try { R.camOn = JSON.parse(localStorage.getItem(kCam()) || '{}') || {}; } catch (_) {} }
  /** as camadas que a prefeitura escolheu para o aplicativo; nulo quando a lista não veio (sem rede, sem acesso) */
  async function camLista() {
    camEscolhas();
    if (!window.ctaCamadas) return [];
    try { const j = await apiApp('/camadas'); return Array.isArray(j.camadas) ? j.camadas : []; } catch (_) { return null; }
  }
  const camLigada = c => (Object.prototype.hasOwnProperty.call(R.camOn, c.id) ? !!R.camOn[c.id] : !!c.ligada);
  function camQuadro() {
    if (!R.cams.length) return '';
    const soGuardadas = R.cams.every(c => fundoDe(c)) && (R.fonte === 'aparelho' || !navigator.onLine);
    return '<details id="v-rcam" style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">🗂 ' + (soGuardadas ? 'Camadas guardadas no aparelho' : 'Camadas do município') + ' (' + R.cams.length + ')</summary>' +
      R.cams.map(c => '<label style="display:flex;gap:8px;align-items:center;font-weight:400;margin:8px 0"><input type="checkbox" data-vrcam="' + c.id + '" style="width:auto"' + (camLigada(c) ? ' checked' : '') + '>' +
        '<span style="display:inline-block;width:12px;height:12px;border-radius:2px;border:1px solid #888;background:' + (c.tipo === 'base' ? '#cfd8dc' : ctaCamadas.CORES[c.camada] || '#333') + '"></span> ' + E(c.nome) +
        (c.tipo === 'cadastro' ? ' <span class="aviso" style="margin:0">(a partir do zoom ' + c.zoom_min + ')</span>' : '') + (fundoDe(c) ? ' <span class="aviso" data-vrcamg="' + c.id + '" style="margin:0">📥 no aparelho</span>' : '') + '</label>').join('') +
      '<div class="aviso">Escolhidas pela prefeitura para o aplicativo. Ficam por baixo dos lotes do plano.</div></details>' +
      '<div class="aviso" id="v-rcmsg" role="status" style="min-height:16px"></div>';
  }
  function camAviso(t) { const a = document.getElementById('v-rcmsg'); if (a) a.textContent = t || ''; }
  /** no mapa simples: camadas base por cima do fundo (índice 1), na ordem da prefeitura seja qual for a ordem em que são ligadas; cada camada
   *  do cadastro no seu próprio plano, entre o fundo (200) e os lotes do plano (400) — os planos empilham na ordem em que são criados */
  function camSimples(L) {
    const m = R.mapa;
    R.cams.forEach((c, i) => {
      if (c.tipo === 'base') {
        const f = fundoDe(c), cam = R.camObj[c.id] = (f ? recFundo.camadaLeaflet(L, c.base, fundoLer(c.base_id)) : ctaCamadas.camadaBase(L, c.base)).setZIndex(i + 2);
        // pela cópia do aparelho só há os zooms guardados: fora deles o mapa amplia ou reduz os blocos que tem
        if (f && R.fonte === 'aparelho') { cam.options.minNativeZoom = f.piso; cam.options.maxNativeZoom = f.teto; }
      }
      else { m.createPane('v-rcam-' + c.id).style.zIndex = 350; R.camObj[c.id] = L.geoJSON(null, { pane: 'v-rcam-' + c.id, interactive: false, style: f => ctaCamadas.estilo(c, f) }); }
      if (camLigada(c)) R.camObj[c.id].addTo(m);
    });
    m.on('moveend', camAtualizar);
  }
  /** no mapa que gira: as mesmas camadas como fontes e camadas do estilo, entre o fundo e os lotes do plano */
  function camGl() {
    const fontes = {}, camadas = [];
    R.cams.forEach(c => {
      const id = 'cam-' + c.id, vis = { visibility: camLigada(c) ? 'visible' : 'none' };
      if (c.tipo === 'base') {
        const b = c.base, f = { type: 'raster', tileSize: 256, maxzoom: b.zoom_nativo_max != null ? b.zoom_nativo_max : b.zoom_max, attribution: b.atribuicao || '' };
        const fd = fundoDe(c);
        if (fd && R.fonte === 'aparelho') { f.minzoom = fd.piso; f.maxzoom = fd.teto; }          // pela cópia do aparelho só há os zooms guardados
        if (fd) f.tiles = ['sgafundo://' + c.base_id + '/{z}/{x}/{y}'];          // primeiro o bloco guardado no aparelho; sem ele, a rede (recFundo.js)
        else if (b.tipo === 'wms') f.tiles = [b.url + (b.url.includes('?') ? '&' : '?') + 'service=WMS&request=GetMap&styles=&layers=' + encodeURIComponent(b.wms_camadas) + '&format=' + encodeURIComponent(b.wms_formato) +
          '&transparent=' + (b.transparente ? 'true' : 'false') + '&version=' + encodeURIComponent(b.wms_versao) + '&width=256&height=256&' + (b.wms_versao === '1.3.0' ? 'crs' : 'srs') + '=EPSG%3A3857&bbox={bbox-epsg-3857}'];
        else { f.tiles = b.url.includes('{s}') ? ['a', 'b', 'c'].map(x => b.url.replace('{s}', x)) : [b.url]; if (b.tipo === 'tms') f.scheme = 'tms'; }
        if (b.limites) f.bounds = b.limites;
        fontes[id] = f;
        // a faixa de zoom da camada vem na escala do mapa simples: no MapLibre, um a menos
        camadas.push({ id, type: 'raster', source: id, layout: vis, minzoom: Math.max(0, b.zoom_min - 1), maxzoom: b.zoom_max, paint: { 'raster-opacity': b.opacidade } });
      } else {
        const e = ctaCamadas.estilo(c, { properties: {} });
        fontes[id] = { type: 'geojson', data: VAZIA };
        if (!c.linha) camadas.push({ id: id + '-f', type: 'fill', source: id, layout: vis, paint: { 'fill-color': ['get', '_cor'], 'fill-opacity': e.fillOpacity } });
        camadas.push({ id: id + '-l', type: 'line', source: id, layout: vis, paint: { 'line-color': ['get', '_cor'], 'line-width': e.weight, 'line-opacity': e.opacity == null ? 1 : e.opacity } });
      }
    });
    // primeiro as camadas base, depois as do cadastro, cada grupo na ordem da prefeitura (como no mapa simples)
    return { fontes, camadas: camadas.filter(x => x.type === 'raster').concat(camadas.filter(x => x.type !== 'raster')) };
  }
  const camIdsGl = c => (c.tipo === 'base' ? ['cam-' + c.id] : c.linha ? ['cam-' + c.id + '-l'] : ['cam-' + c.id + '-f', 'cam-' + c.id + '-l']);
  /** as feições de uma camada do cadastro no mapa aberto */
  function camDados(c, fc) {
    if (R.gl) { fc.features.forEach(f => { f.properties._cor = ctaCamadas.estilo(c, f).color; }); glPronto(gl => gl.getSource('cam-' + c.id).setData(fc)); }
    else { const g = R.camObj[c.id]; if (g) { g.clearLayers(); g.addData(fc); } }
  }
  function camTroca(id, ligada) {
    const c = R.cams.find(x => x.id === id); if (!c) return;
    R.camOn[id] = ligada; try { localStorage.setItem(kCam(), JSON.stringify(R.camOn)); } catch (_) {}
    if (R.gl) glPronto(gl => camIdsGl(c).forEach(l => gl.setLayoutProperty(l, 'visibility', ligada ? 'visible' : 'none')));
    else if (R.mapa && R.camObj[id]) { if (ligada) R.camObj[id].addTo(R.mapa); else R.mapa.removeLayer(R.camObj[id]); }
    camAtualizar();
  }
  /** pede as feições das camadas do cadastro ligadas, na área à vista com 15% de folga de cada lado. Enquanto o mapa não sai da área do
   *  último pedido de uma camada, ela não é pedida de novo (o servidor limita os pedidos por hora e por endereço de rede). */
  function camAtualizar() {
    const m = R.mapa || R.gl; if (!m) return;
    const z = m.getZoom() + (R.gl ? 1 : 0), lim = m.getBounds(), falta = [];
    const w = lim.getWest(), s = lim.getSouth(), e = lim.getEast(), n = lim.getNorth(), dx = (e - w) * 0.15, dy = (n - s) * 0.15;
    const area = [w - dx, s - dy, e + dx, n + dy];
    R.cams.forEach(c => {
      if (c.tipo !== 'cadastro' || !camLigada(c)) return;
      if (z < c.zoom_min) { camDados(c, VAZIA); delete R.camArea[c.id]; delete R.camPed[c.id]; falta.push(c.nome); return; }
      const a = R.camArea[c.id]; if (a && a[0] <= w && a[1] <= s && a[2] >= e && a[3] >= n) return;
      const ped = R.camPed[c.id] = ++R.camSeq; R.camArea[c.id] = area;
      const ultimo = () => R.camPed[c.id] === ped;          // senão, o mapa já saiu desta área ou foi trocado: a resposta ficou para trás
      apiApp('/camada/' + c.id + '/feicoes?bbox=' + area.map(v => v.toFixed(6)).join(',')).then(fc => {
        if (!ultimo()) return;
        camDados(c, fc);
        if (fc.excesso) { delete R.camArea[c.id]; camAviso('Há feições demais de "' + c.nome + '" nesta área: aproxime o mapa.'); }
      }).catch(er => {
        if (!ultimo()) return;
        delete R.camArea[c.id];          // a próxima mexida no mapa tenta de novo
        camAviso(er.status === 400 ? 'Aproxime o mapa para ver "' + c.nome + '".' : 'Não foi possível carregar "' + c.nome + '": ' + er.message + '.');
      });
    });
    camAviso(falta.length ? 'Aproxime o mapa para ver: ' + falta.join(', ') + '.' : '');
  }
  /** acompanha a posição do aparelho (Planalto nº 51) e a guarda para ir junto com a marcação da etapa */
  function recPosicao() {
    const msg = document.getElementById('v-rposmsg');
    if (!navigator.geolocation) { if (msg) msg.textContent = 'O aparelho não informa a posição.'; return; }
    if (R.vigia != null) { navigator.geolocation.clearWatch(R.vigia); R.vigia = null; if (R.eu) R.eu.remove(); R.eu = null; if (msg) msg.textContent = ''; trjEnviar(); trjAviso(); return; }
    if (msg) msg.textContent = 'Procurando a posição…';
    R.vigia = navigator.geolocation.watchPosition(p => {
      R.pos = { lon: p.coords.longitude, lat: p.coords.latitude, precisao_m: p.coords.accuracy };
      trjPonto(R.pos);
      if (msg) msg.textContent = 'Precisão de ' + Math.round(p.coords.accuracy) + ' m.';
      euMostrar();
    }, e => { if (msg) msg.textContent = 'Sem a posição: ' + (e.code === 1 ? 'permissão negada no aparelho.' : 'sinal indisponível.'); }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    trjAviso();
  }
  function recLote(lid, enquadrar) {
    const x = R.plano.lotes.find(y => y.lote_id === lid), box = document.getElementById('v-rlote'); if (!x || !box) return;
    R.lid = lid; const pode = R.plano.pode_marcar && !R.fiscal, k = x.conferencia;
    const obsC = (R.cfg && R.cfg.conferencia_obs) || { min: 5, max: 400 };
    box.style.display = '';
    box.innerHTML = '<h2 style="font-size:15px">Lote ' + lid + '</h2><div class="aviso">Inscrição ' + E(x.inscricao || '—') + ' · código ' + E(x.cod_lote || '—') + '</div>' +
      '<div style="margin-top:6px">Etapa: <b id="v-ret">' + chip(etapa(x.etapa).cor, etapa(x.etapa).nome) + '</b>' + (R.fiscal && x.observacao ? ' <span class="aviso" id="v-robsrec">· observação do recadastrador: ' + E(x.observacao) + '</span>' : '') + '</div>' +
      // a conferência mais recente do fiscal aparece para o fiscal e para o recadastrador
      (k || R.fiscal ? '<div id="v-rcult" style="margin-top:6px">Conferência do fiscal: <b>' + chip(conf(confDe(x)).cor, confTxt(confDe(x))) + '</b>' +
        (k ? (k.observacao ? ' — ' + E(k.observacao) : '') + '<div class="aviso">' + quando(k.em) + (k.por_email ? ' · ' + E(k.por_email) : '') + (k.sem_sinal ? ' · feita sem sinal' : '') +
          (k.desatualizada ? ' · <span id="v-rcvelha" style="color:#8a5a00">a etapa ou a observação do lote mudou depois desta conferência</span>' : '') + '</div>' : '') +
        '<div class="aviso" id="v-rcpend" style="color:#8a5a00;display:' + (R.confPend.has(lid) ? '' : 'none') + '">⏳ Conferência guardada no aparelho, aguardando envio.</div></div>' : '') +
      (R.fiscal ? '<div id="v-rconf"><div class="aviso" style="font-weight:700;margin-top:10px">Registrar a conferência</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:4px">' + (R.cfg.conferencias || []).filter(c => c.id !== 'sem').map(c => '<button class="btn btn-s" data-vrcres="' + c.id + '" aria-pressed="false" style="padding:9px 4px;border-left:6px solid ' + c.cor + '">' + E(c.sinal + ' ' + c.nome) + '</button>').join('') + '</div>' +
        '<label>O que foi encontrado (obrigatório quando não é “Aprovado”)</label><input id="v-rcobs" maxlength="' + obsC.max + '">' +
        '<button class="btn btn-p" id="v-rcok" style="margin-top:8px" disabled>Registrar a conferência</button><div class="aviso" id="v-rcest" role="status" style="min-height:16px;margin-top:6px"></div></div>' : '') +
      (k || R.fiscal ? '<button class="btn btn-s" id="v-rchist" style="margin-top:8px">🔎 Conferências deste lote</button><div id="v-rchl"></div>' : '') +
      (pode ? '<label>Observação</label><input id="v-robs" maxlength="500" value="' + E(x.observacao || '') + '">' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px">' + R.cfg.etapas.map(e => '<button class="btn ' + (e.id === x.etapa ? 'btn-p' : 'btn-s') + '" data-vretapa="' + e.id + '" style="padding:9px;border-left:6px solid ' + e.cor + '">' + E(e.nome) + '</button>').join('') + '</div>' +
        '<div class="aviso" id="v-rest" style="min-height:16px;margin-top:6px"></div>' : '') +
      '<button class="btn btn-s" id="v-rbicab" style="margin-top:8px">📋 BIC do lote</button><button class="btn btn-s" id="v-rfotab" style="margin-top:8px">📷 Fotos do imóvel</button>';
    box.querySelectorAll('[data-vretapa]').forEach(b => { b.onclick = () => recMarcar(lid, b.dataset.vretapa); });
    let escolha = null;
    box.querySelectorAll('[data-vrcres]').forEach(b => { b.onclick = () => {
      escolha = b.dataset.vrcres; document.getElementById('v-rcok').disabled = false;
      box.querySelectorAll('[data-vrcres]').forEach(o => { const eu = o === b; o.className = 'btn ' + (eu ? 'btn-p' : 'btn-s'); o.setAttribute('aria-pressed', eu ? 'true' : 'false'); });
    }; });
    if (document.getElementById('v-rcok')) document.getElementById('v-rcok').onclick = () => recAuditar(lid, escolha);
    if (document.getElementById('v-rchist')) document.getElementById('v-rchist').onclick = () => recConfLista(lid);
    document.getElementById('v-rbicab').onclick = () => recBic(lid);
    document.getElementById('v-rfotab').onclick = () => recFotos(lid);
    if (R.fotLid !== lid) { const ff = document.getElementById('v-rfot'); R.fotLid = null; if (ff) { ff.style.display = 'none'; ff.innerHTML = ''; } }     // as fotos abertas eram de outro lote
    if (R.bicLid !== lid) { const bb = document.getElementById('v-rbic'); R.bicLid = null; trjParar(); if (bb) { bb.style.display = 'none'; bb.innerHTML = ''; } }     // o BIC aberto era de outro lote
    recDestacar(lid, enquadrar);
    box.scrollIntoView({ block: 'nearest' });
  }
  /** põe a etapa nos dados do plano em memória (lista, resumo e contorno) e redesenha */
  function recAplicar(lid, et, obs) {
    const x = R.plano.lotes.find(y => y.lote_id === lid); if (!x) return;
    const antes = x.etapa; x.etapa = et; x.observacao = obs;
    if (antes !== et) { R.plano.resumo.por_etapa[antes]--; R.plano.resumo.por_etapa[et] = (R.plano.resumo.por_etapa[et] || 0) + 1; }
    const f = feicaoDe(lid); if (f) f.properties.etapa = et;          // a mesma feição que o mapa simples desenha
  }
  async function recMarcar(lid, et) {
    const est = document.getElementById('v-rest'), c = Object.assign({ etapa: et, observacao: document.getElementById('v-robs').value }, R.pos || {}), off = OFF(), eu = quemSou();
    est.textContent = 'Salvando…'; est.style.color = '';
    const agora = () => new Date().toLocaleTimeString('pt-BR'), comPos = c.lat != null ? ' (com a posição do aparelho)' : '';
    const fim = (texto, cor) => {
      recAplicar(lid, et, c.observacao.trim() || null);
      document.getElementById('v-rbarra').innerHTML = barra(R.plano.resumo); glPronto(gl => gl.getSource('lotes').setData(R.geo)); recLista(); recLote(lid, false);
      const e2 = document.getElementById('v-rest'); e2.textContent = texto; e2.style.color = cor;
      copiaGravar(false).catch(() => {});
    };
    const guardar = async porque => { await off.filaPor(eu, V.ibge, R.plano, lid, c); fim('Guardado no aparelho às ' + agora() + comPos + ': ' + porque, '#8a5a00'); await filaTela(); };
    try {
      // sem rede, ou com envios à espera: esta marcação entra na fila, para chegar ao servidor na ordem em que foi feita
      if (off && eu && (R.fonte === 'aparelho' || (await off.filaDe(eu)).some(x => x.estado === 'pendente'))) {
        await guardar('será enviado quando a rede voltar.');
        const r = await filaEnviarAgora(), e2 = document.getElementById('v-rest');
        if (r && r.enviados && !r.parou && !r.recusados && e2 && R.lid === lid) { e2.textContent = 'Enviado às ' + agora() + comPos + '.'; e2.style.color = '#1f6f43'; }
        return;
      }
      const r = await apiRec('PUT', '/plano/' + R.plano.id + '/lote/' + lid, c);
      fim(r.nada ? 'Nada mudou.' : 'Salvo às ' + agora() + comPos + '.', '#1f6f43');
    } catch (e) {
      let dito = false;
      if (off && eu && (e.status === 0 || e.status === 401)) try { await guardar(e.status === 0 ? 'sem conexão; será enviado quando a rede voltar.' : 'a sessão encerrou; entre de novo para enviar.'); dito = true; } catch (_) {}
      if (!dito) { est.textContent = 'Não foi salvo: ' + e.message; est.style.color = '#b23b00'; }
      if (e.status === 401) setTimeout(srvInicio, 1500);
    }
  }

  /* ── Versão do fiscal (F145: Nova Prata NP50 — "versão para fiscais auditarem o trabalho, online e offline") ──────
     O fiscal (o administrador, ou quem tem a permissão no perfil) abre os planos dos outros recadastradores, vê a etapa, o BIC
     e as fotos de cada lote, sem poder mexer, e registra a conferência: aprovado, com ressalva ou reprovado. A conferência
     só acrescenta (a que vale é a mais recente) e também é aceita com o plano concluído. Sem rede, com o plano guardado no
     aparelho, a conferência entra na mesma fila das etapas, do BIC e das fotos e segue quando a rede e o login voltam. */
  /** põe a conferência nos dados do plano em memória (lote, resumo e contorno) */
  function recConfAplicar(lid, k) {
    const x = R.plano.lotes.find(y => y.lote_id === lid); if (!x) return;
    const c = R.plano.conferencias, antes = confDe(x);
    if (c && antes !== k.resultado) {
      if (antes === 'sem') { c.sem--; c.conferidos++; } else c.por_resultado[antes]--;
      c.por_resultado[k.resultado] = (c.por_resultado[k.resultado] || 0) + 1;
      c.conferidos_pct = c.total ? Math.round((c.conferidos / c.total) * 1000) / 10 : 0;
    }
    x.conferencia = k;
    const f = feicaoDe(lid); if (f) f.properties.conf = k.resultado;
  }
  /** redesenha o que mostra a conferência: o resumo, os contornos nos dois mapas e a lista */
  function recConfTela() {
    const b = document.getElementById('v-rcbarra'); if (b) b.innerHTML = barraConf(R.plano.conferencias);
    glPronto(gl => gl.getSource('lotes').setData(R.geo)); recLista(); recPintar();
  }
  async function recAuditar(lid, res) {
    const est = document.getElementById('v-rcest'), bt = document.getElementById('v-rcok'), off = OFF(), eu = quemSou(); if (!est || !res) return;
    const obs = document.getElementById('v-rcobs').value.replace(/\s+/g, ' ').trim(), min = ((R.cfg && R.cfg.conferencia_obs) || { min: 5 }).min;
    const diz = (t, cor) => { const e2 = document.getElementById('v-rcest'); if (e2 && R.lid === lid) { e2.textContent = t; e2.style.color = cor || ''; } };          // só na ficha deste lote: a pessoa pode ter aberto outro
    if (res !== 'aprovado' && obs.length < min) return diz('Diga o que foi encontrado (pelo menos ' + min + ' caracteres).', '#b23b00');
    const c = { resultado: res, observacao: obs }; if (R.vigia != null && R.pos) Object.assign(c, R.pos);          // a posição vai junto só com "Minha posição" ligada
    diz('Salvando…'); bt.disabled = true;
    // a chave vai também no envio com rede: se a resposta se perder, o reenvio (pela fila) leva a mesma chave e o servidor não grava duas vezes
    const chave = off ? off.uuid() : null;
    const agora = () => new Date().toLocaleTimeString('pt-BR'), comPos = c.lat != null ? ' (com a posição do aparelho)' : '';
    const fim = (texto, cor, k) => {
      recConfAplicar(lid, Object.assign({ resultado: res, observacao: obs || null, em: new Date().toISOString(), por_email: eu, sem_sinal: false, desatualizada: false }, k));
      recConfTela(); if (R.lid === lid) { recLote(lid, false); diz(texto, cor); }
      copiaGravar(false).catch(() => {});
    };
    const guardar = async porque => {
      const it = await off.filaPor(eu, V.ibge, R.plano, lid, c, 'auditoria'); await off.filaMudar(it.id, { chave });
      fim('Guardada no aparelho às ' + agora() + comPos + ': ' + porque, '#8a5a00', { sem_sinal: true }); await filaTela(); return it;
    };
    try {
      // sem rede, ou com envios à espera: a conferência entra na fila, para chegar ao servidor na ordem em que foi feita
      if (off && eu && (R.fonte === 'aparelho' || (await off.filaDe(eu)).some(x => x.estado === 'pendente'))) {
        const it = await guardar('será enviada quando a rede voltar.'), r = await filaEnviarAgora();
        if (r && r.itens.some(x => x.id === it.id)) diz('Enviada às ' + agora() + comPos + '.', '#1f6f43');
        return;
      }
      const r = await apiRec('POST', '/plano/' + R.plano.id + '/lote/' + lid + '/auditoria', chave ? Object.assign({ chave }, c) : c);
      fim('Conferência registrada às ' + agora() + comPos + '.', '#1f6f43', { em: r.em, por_email: r.por_email });
    } catch (e) {
      let dito = false;
      if (off && eu && (e.status === 0 || e.status === 401)) try { await guardar(e.status === 0 ? 'sem conexão; será enviada quando a rede voltar.' : 'a sessão encerrou; entre de novo para enviar.'); dito = true; } catch (_) {}
      if (!dito) { diz('Não foi registrada: ' + e.message, '#b23b00'); const b2 = document.getElementById('v-rcok'); if (b2 && R.lid === lid) b2.disabled = false; }
      if (e.status === 401) setTimeout(srvInicio, 1500);
    }
  }
  /** as conferências já registradas no lote (precisa de rede); abre e fecha */
  async function recConfLista(lid) {
    const q = document.getElementById('v-rchl'); if (!q) return;
    if (q.firstChild) { q.innerHTML = ''; return; }
    q.innerHTML = '<div class="aviso">Carregando…</div>';
    try {
      const j = await apiRec('GET', '/plano/' + R.plano.id + '/lote/' + lid + '/auditorias'); if (R.lid !== lid || !q.isConnected) return;
      q.innerHTML = j.itens.length ? j.itens.map(a => '<div class="hist" data-vrch="' + a.id + '" style="border-left:5px solid ' + conf(a.resultado).cor + ';padding-left:8px;margin-top:6px"><b>' + E(confTxt(a.resultado)) + '</b>' + (a.observacao ? ' — ' + E(a.observacao) : '') +
          '<div class="aviso">' + quando(a.em) + ' · ' + E(a.por_email || '') + ' · o lote estava em “' + E(etapa(a.etapa_vista).nome) + '”' + (a.sem_sinal ? ' · feita sem sinal, recebida em ' + quando(a.recebido_em) : '') + (a.lat != null ? ' · com posição' : '') + '</div></div>').join('')
        : '<div class="aviso" id="v-rchvazio">Nenhuma conferência registrada neste lote.</div>';
    } catch (e) { if (q.isConnected) q.innerHTML = '<div id="v-rcherro" style="color:#b23b00">' + E(e.status === 0 ? 'As conferências anteriores aparecem com rede.' : e.message) + '</div>'; }
  }

  /* ── Sem sinal (F145: Planalto nº 49; Nova Prata NP43) ─────────────────────────────────────────────────────────
     O plano pode ficar guardado no aparelho (recOffline.js) e abre sem rede e até com a sessão vencida, só para o
     e-mail do último login deste navegador. O que for marcado sem rede fica numa fila no aparelho, com a hora do
     aparelho e uma chave própria, e é enviado em ordem quando a rede e o login voltam; o servidor não grava duas
     vezes a mesma chave e avisa quando o lote foi alterado depois da marcação. O BIC do plano vai junto com a cópia
     (sem os campos com 🔒) e é preenchido sem rede do mesmo jeito. As fotos e as camadas do município ainda precisam
     de rede. "Sair" tira o acesso sem login; a fila continua guardada para o mesmo e-mail. */
  const OFF = () => (window.recOffline && recOffline.disponivel() ? recOffline : null);
  /** de quem são os dados guardados: o e-mail do último login deste navegador, mesmo com a sessão vencida */
  function quemSou() { try { const s = JSON.parse(localStorage.getItem('sga_session') || 'null'); return s && s.email ? String(s.email) : null; } catch (_) { return null; } }
  const nomeEtapa = id => (R.cfg ? etapa(id).nome : id);
  async function guardados() { const off = OFF(), eu = quemSou(); if (!off || !eu) return []; try { return await off.planosDe(eu); } catch (_) { return []; } }
  function guardadosHtml(lista, titulo) {
    R.cfg = R.cfg || lista[0].cfg;
    return '<div class="card aviso" id="v-offtit" style="color:#8a5a00">' + titulo + '</div>' + lista.map((g, i) => '<div class="card" data-voff="' + i + '" style="cursor:pointer"><b>' + E(g.plano.nome) + '</b>' + (g.plano.situacao === 'concluido' ? ' <span class="aviso">(concluído)</span>' : '') + (g.plano.modo_fiscal ? ' <span class="aviso" data-voffis>🔎 auditoria</span>' : '') +
      '<div class="aviso">' + (g.municipio ? E(g.municipio) + ' · ' : '') + g.plano.resumo.total + ' lote(s) · guardado em ' + quando(g.guardado_em) + '</div>' + barra(g.plano.resumo) + '</div>').join('');
  }
  function guardadosLigar(raiz, lista) { raiz.querySelectorAll('[data-voff]').forEach(c => { c.onclick = () => recGuardado(lista[+c.dataset.voff]); }); }
  /** sem sessão: o que este aparelho guarda — envios à espera (de quem) e os planos do último login, que abrem sem rede */
  async function semSessao() {
    sgaCampo.parar(); const off = OFF(), eu = quemSou(); if (!off) return;
    let lista = [], donos = {}; try { donos = await off.filaPorDono(); if (eu) lista = await off.planosDe(eu); } catch (_) { return; }
    const campo = await sgaCampo.porDono(); Object.keys(campo).forEach(e => { donos[e] = (donos[e] || 0) + campo[e]; });          // árvores e postes também esperam o envio
    const el = document.getElementById('v-semsessao'), n = Object.keys(donos).sort(); if (!el) return;
    el.innerHTML = (n.length ? '<div class="card aviso" id="v-offpend" style="color:#8a5a00">⏳ Há registros guardados neste aparelho aguardando envio: ' + n.map(e => '<b>' + donos[e] + '</b> de ' + E(e)).join('; ') + '. Entre com o mesmo usuário para enviar.</div>' : '') +
      (lista.length ? guardadosHtml(lista, '📴 Sem sinal? Estes planos de <b>' + E(eu) + '</b> estão guardados neste aparelho e abrem sem login. O que você marcar fica guardado e só é enviado depois que você entrar.') : '');
    guardadosLigar(el, lista);
    const c = document.createElement('div'); c.id = 'v-offcampo'; el.appendChild(c); if (eu) sgaCampo.guardadas(c, document.getElementById('v-corpo'));
  }
  /** grava a cópia do plano aberto no aparelho; sinc = acabou de vir do servidor (marca a hora da cópia) */
  async function copiaGravar(sinc) {
    const off = OFF(), eu = quemSou(); if (!off || !eu || !R.copia || !R.plano) return;
    if (sinc) {
      R.copia.guardado_em = new Date().toISOString();
      await bicPacoteBuscar();          // o BIC do plano (sem os campos com 🔒) vai junto, para preencher sem rede
      if (!R.copia || !R.plano) return;
    }
    const p = Object.assign({}, R.plano); delete p.eventos; delete p.serie;          // o histórico e o gráfico são do painel
    p.modo_fiscal = !!R.fiscal;          // a cópia abre do jeito que foi guardada: plano do recadastrador ou versão do fiscal
    await off.planoGuardar(eu, V.ibge, R.copia.municipio, R.cfg, p, R.geo, R.copia.guardado_em, R.copia.bic, R.copia.fundo);
  }
  /** no plano que veio do servidor, mostra por cima o que ainda espera o envio (o servidor ainda não sabe) */
  async function filaSobrepor() {
    const off = OFF(), eu = quemSou(); if (!off || !eu) return;
    let f = []; try { f = await off.filaDe(eu); } catch (_) {}
    f.filter(x => x.estado === 'pendente' && (x.tipo || 'etapa') === 'etapa' && x.plano_id === R.plano.id).forEach(x => recAplicar(x.lote_id, x.corpo.etapa, String(x.corpo.observacao || '').trim() || null));
    // as conferências do fiscal que esperam o envio, na ordem em que foram feitas (a última de cada lote é a que aparece)
    f.filter(x => x.estado === 'pendente' && x.tipo === 'auditoria' && x.plano_id === R.plano.id).forEach(x => recConfAplicar(x.lote_id, { resultado: x.corpo.resultado, observacao: x.corpo.observacao || null, em: x.feito_em, por_email: eu, sem_sinal: true, desatualizada: false }));
  }
  /** o plano e o aparelho: guardar, apagar e o aviso de que a tela é a cópia guardada */
  async function offTela(msg) {
    const el = document.getElementById('v-roff'), off = OFF(), eu = quemSou(); if (!el) return;
    if (!off || !eu) { el.innerHTML = ''; return; }
    const c = R.copia;
    el.innerHTML = (R.fonte === 'aparelho' ? '<div class="aviso" id="v-rsem" style="color:#8a5a00">📴 Sem conexão: este é o plano como foi guardado no aparelho' + (c && c.guardado_em ? ' em ' + quando(c.guardado_em) : '') +
        (R.fiscal ? '. A conferência que você registrar fica guardada e é enviada quando a rede voltar.' : '. O que você marcar, preencher ou fotografar fica guardado e é enviado quando a rede voltar.') +
        ' As fotos já enviadas, as camadas do município que não estão guardadas no aparelho e os campos do BIC com 🔒 precisam de rede.</div>' : '') +
      '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">' +
        (c ? '<span class="aviso" id="v-rguard">📥 Guardado no aparelho' + (c.guardado_em ? ' em ' + quando(c.guardado_em) : '') + (c.bic ? '' : ', sem o BIC') + '.</span><button class="btn btn-s" id="v-rapaga" style="padding:6px 10px;width:auto;margin:0">Apagar do aparelho</button>' +
             '<button class="btn btn-s" id="v-rbkp" style="padding:6px 10px;width:auto;margin:0">💾 Backup em ZIP</button>'
           : '<button class="btn btn-s" id="v-rguarda" style="padding:7px 10px;width:auto;margin:0">📥 Guardar no aparelho (para usar sem sinal)</button>') +
        '<span class="aviso" id="v-roffmsg">' + E(msg || '') + '</span></div><div class="aviso" id="v-rpers" style="color:#8a5a00"></div><div id="v-rfundo"></div>';
    fundoTela();
    const g = document.getElementById('v-rguarda'), a = document.getElementById('v-rapaga'), k = document.getElementById('v-rbkp');
    if (k) k.onclick = () => backupGerar();
    // o navegador pode apagar os dados de um site quando falta espaço, a não ser que tenha concedido o armazenamento persistente
    if (c) persistente().then(p => { const q = document.getElementById('v-rpers'); if (q && p === false) q.textContent = 'O navegador pode apagar o que está guardado se faltar espaço no aparelho: gere o backup de vez em quando.'; });
    if (g) g.onclick = async () => {
      const m = (typeof MUNICIPIOS !== 'undefined' ? MUNICIPIOS : []).find(x => String(x.cod_ibge) === String(V.ibge));
      R.copia = { municipio: m ? m.nome : '', fundo: {} };
      try { await copiaGravar(true); persistir(); offTela(R.copia && R.copia.bic ? 'Abre sem rede a partir de agora.' : 'Abre sem rede a partir de agora, mas o BIC não veio: abra o plano de novo com rede para guardá-lo.'); } catch (e) { R.copia = null; offTela('Não foi possível guardar: ' + (e.message || 'sem espaço no aparelho') + '.'); }
    };
    if (a) a.onclick = async () => { try { const tinha = fundoCamadas().length; await off.planoApagar(eu, R.plano.id); R.copia = null; offTela('Cópia apagada do aparelho.'); if (tinha) { camQuadroRefazer(); await mapaRefazer(); } } catch (e) { offTela('Não foi possível apagar: ' + e.message + '.'); } };
  }
  /* ── armazenamento persistente e backup em ZIP (F145: Planalto nº 57; Nova Prata NP43) ───────────────────────────
     persistir(): pede ao navegador que não apague sozinho o que o aplicativo guarda (navigator.storage.persist — o navegador
     pode ou não atender). O backup junta o plano como está no aparelho, o BIC guardado, o que espera o envio e as fotos
     tiradas sem rede num .zip salvo no próprio aparelho (recBackup.js); gerar o backup não envia nada ao servidor. */
  function persistir() { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (_) {} }
  async function persistente() { try { return navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (_) { return null; } }
  async function backupGerar() {
    const off = OFF(), eu = quemSou(), bt = document.getElementById('v-rbkp'); if (!off || !eu || !R.copia || !R.plano || !window.recBackup) return;
    const diz = t => { const q = document.getElementById('v-roffmsg'); if (q) q.textContent = t; };
    if (bt) bt.disabled = true; diz('Preparando o backup…');
    try {
      const plano = R.plano.id, fila = (await off.filaDe(eu)).filter(x => x.plano_id === plano), fotos = {};
      for (const it of fila) if (it.tipo === 'foto') { const f = await off.fotoLer(it.chave); if (f) fotos[it.chave] = f.dados; }
      const agora = new Date(), arqs = recBackup.montar({ agora, email: eu, municipio: R.copia.municipio, ibge: V.ibge, cfg: R.cfg, plano: R.plano, geo: R.geo, bic: R.copia.bic, guardado_em: R.copia.guardado_em, fila, fotos });
      const blob = recBackup.zip(arqs), url = URL.createObjectURL(blob), a = document.createElement('a'), nome = recBackup.nomeDoArquivo(plano, agora);
      a.href = url; a.download = nome; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      const nf = Object.keys(fotos).length;
      diz('Backup gerado: ' + nome + ' (' + kb(blob.size) + '), com ' + R.plano.lotes.length + (R.plano.lotes.length === 1 ? ' lote, ' : ' lotes, ') + fila.length + (fila.length === 1 ? ' registro' : ' registros') + ' à espera do envio e ' +
        nf + (nf === 1 ? ' foto' : ' fotos') + '. Guarde o arquivo fora do aplicativo.');
    } catch (e) { diz('Não foi possível gerar o backup: ' + (e.message || 'falha no aparelho') + '.'); }
    finally { const b2 = document.getElementById('v-rbkp'); if (b2) b2.disabled = false; }
  }

  /* ── Fundo do mapa guardado no aparelho (F145: Planalto nº 53) ───────────────────────────────────────────────────
     R.copia.fundo = { <camada>: { camada, piso, teto, blocos, bytes, vazios, guardado_em } }: as camadas base do município
     cujos blocos (imagens) estão guardados para este plano. As contas e a busca ficam em recFundo.js; os blocos, no
     recOffline.js. O fundo do OpenStreetMap não é guardado (a política de uso do servidor de blocos não permite). */
  /* O fundo guardado é contado pela camada base do município (base_id), e não pela linha da lista do aplicativo: essa lista é gravada de novo
     inteira a cada mudança e as suas linhas trocam de número; a camada base continua a mesma. */
  const fundoPor = k => (R.copia && R.copia.fundo && R.copia.fundo[k]) || null;
  const fundoDe = c => (c && c.tipo === 'base' && c.base_id && fundoPor(c.base_id)) || null;
  /** de onde vêm as imagens da camada: se a prefeitura trocar o endereço ou as camadas WMS, o que está guardado é de outra imagem e sai */
  const fundoOrigem = b => [b.tipo, b.url, b.wms_camadas || '', b.wms_versao || '', b.wms_formato || ''].join(' ');
  const fundoCamadas = () => Object.values((R.copia && R.copia.fundo) || {}).map(f => f.camada);
  /** leitor dos blocos de uma camada do plano aberto, para as camadas de mapa */
  function fundoLer(cam) { const off = OFF(), eu = quemSou(), plano = R.plano.id; return (z, x, y) => (off && eu ? off.blocoLer(eu, plano, cam, z, x, y) : Promise.resolve(null)); }
  /** a lista de camadas veio do servidor: a definição guardada acompanha a atual, e sai do aparelho o fundo de camada que a prefeitura tirou do aplicativo */
  async function fundoConferir(cams) {
    const off = OFF(), eu = quemSou(); if (!off || !eu) return;
    let tem = {}; try { tem = await off.blocosContagem(eu, R.plano.id); } catch (_) {}
    Object.keys(R.copia.fundo).forEach(id => {
      const c = cams.find(x => x.tipo === 'base' && String(x.base_id) === id), f = R.copia.fundo[id];
      if (!(c && tem[id] && fundoOrigem(c.base) === fundoOrigem(f.camada.base))) { delete R.copia.fundo[id]; return; }
      // a linha da camada na lista do aplicativo trocou de número (a prefeitura gravou a lista de novo): a escolha de ligada ou desligada acompanha
      const antes = f.camada.id;
      if (antes !== c.id && Object.prototype.hasOwnProperty.call(R.camOn, antes) && !Object.prototype.hasOwnProperty.call(R.camOn, c.id)) {
        R.camOn[c.id] = R.camOn[antes]; delete R.camOn[antes]; try { localStorage.setItem(kCam(), JSON.stringify(R.camOn)); } catch (_) {}
      }
      f.camada = c;
    });
    // blocos sem registro na cópia (camada tirada do aplicativo, origem trocada, ou busca interrompida ao fechar a página) saem do aparelho
    for (const id of Object.keys(tem)) if (!R.copia.fundo[id]) try { await off.blocosApagar(eu, R.plano.id, Number(id)); } catch (_) {}
  }
  /** refaz o quadro das camadas do mapa (a marca "no aparelho" e as caixas), mantendo-o aberto ou fechado */
  function camQuadroRefazer() {
    const d = document.getElementById('v-rcam'), m = document.getElementById('v-rcmsg'); if (!d) return;
    const aberto = d.open; if (m) m.remove(); d.insertAdjacentHTML('afterend', camQuadro()); d.remove();
    const n = document.getElementById('v-rcam'); if (!n) return;
    n.open = aberto; n.querySelectorAll('[data-vrcam]').forEach(k => { k.onchange = () => camTroca(+k.dataset.vrcam, k.checked); });
  }
  /** a área do plano (com folga) dentro dos limites da camada: [oeste, sul, leste, norte], ou nulo */
  function fundoArea(c) {
    const cx = caixaDe(R.geo.features.map(f => f.geometry)); if (!cx) return null;
    return recFundo.cortar(recFundo.comFolga([cx[0][0], cx[0][1], cx[1][0], cx[1][1]], 0.1, 0.0005), c.base.limites);
  }
  async function mapaRefazer() { if (!document.getElementById('v-rmapa')) return; R.vista = vistaAtual() || R.vista; mapaTirar(); await recMapa(R.vista); }
  /** o bloco "Fundo do mapa no aparelho": o que está guardado de cada camada base e os botões de guardar e apagar (só com o plano guardado) */
  function fundoTela(msg) {
    const el = document.getElementById('v-rfundo'); if (!el) return;
    const bases = R.cams.filter(c => c.tipo === 'base' && c.base_id);
    if (!R.copia || !OFF() || !window.recFundo || !bases.length) { el.innerHTML = ''; return; }
    const pode = R.fonte === 'rede' && !R.fundoOcupado;
    el.innerHTML = '<details id="v-rfd" style="margin-top:6px"' + (R.fundoAberto ? ' open' : '') + '><summary style="cursor:pointer;font-weight:600">🗺 Fundo do mapa no aparelho</summary>' +
      '<div class="aviso">Guarda as imagens das camadas base do município, na área deste plano, para o mapa aparecer sem rede. O fundo do OpenStreetMap não pode ser guardado (regra de uso do OpenStreetMap).</div>' +
      bases.map(c => { const f = fundoDe(c);
        return '<div data-vrfd="' + c.id + '" style="border-top:1px solid #dde5e1;padding:6px 0"><b>' + E(c.nome) + '</b> <span class="aviso" data-vrfdest style="margin:0">' +
          (f ? '📥 ' + f.blocos + (f.blocos === 1 ? ' bloco' : ' blocos') + ' (' + kb(f.bytes) + '), zoom ' + f.piso + ' a ' + f.teto + ', em ' + quando(f.guardado_em) + '.' : 'não guardado.') + '</span>' +
          (pode ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn btn-s" data-vrfdg style="padding:6px 10px;width:auto;margin:0">' + (f ? 'Guardar de novo' : '📥 Guardar o fundo') + '</button>' +
            (f ? '<button class="btn btn-s" data-vrfdx style="padding:6px 10px;width:auto;margin:0">Apagar</button>' : '') + '</div>' : '') + '<div data-vrfdform></div></div>'; }).join('') +
      '<div class="aviso" id="v-rfdmsg" role="status" style="min-height:16px">' + E(msg || '') + '</div></details>';
    document.getElementById('v-rfd').ontoggle = e => { R.fundoAberto = e.target.open; };
    el.querySelectorAll('[data-vrfd]').forEach(q => {
      const c = bases.find(x => String(x.id) === q.dataset.vrfd), g = q.querySelector('[data-vrfdg]'), x = q.querySelector('[data-vrfdx]');
      if (g) g.onclick = () => fundoForm(c, q.querySelector('[data-vrfdform]'));
      if (x) x.onclick = async () => {
        try { await OFF().blocosApagar(quemSou(), R.plano.id, c.base_id); delete R.copia.fundo[c.base_id]; await copiaGravar(false); fundoTela('Fundo de "' + c.nome + '" apagado do aparelho.'); camQuadroRefazer(); await mapaRefazer(); }
        catch (e) { fundoTela('Não foi possível apagar: ' + e.message + '.'); }
      };
    });
  }
  /** escolha do zoom, quantidade de blocos e tamanho estimado (pela amostra de um bloco do meio da área), antes de buscar */
  function fundoForm(c, q) {
    const area = fundoArea(c);
    if (!area) { q.innerHTML = '<div class="aviso" data-vrfdfora style="color:#b23b00">Este plano fica fora da área desta camada.</div>'; return; }
    const fz = recFundo.faixaDeZoom(c.base, area), zs = []; for (let z = fz.piso; z <= fz.teto; z++) zs.push(z);
    const padrao = zs.filter(z => recFundo.contar(area, fz.piso, z) <= recFundo.MAX_BLOCOS).pop();
    q.innerHTML = '<label>Guardar até o zoom (quanto maior, mais detalhe e mais espaço)</label><select data-vrfdz>' + zs.map(z => '<option value="' + z + '"' + (z === padrao ? ' selected' : '') + '>' + z + '</option>').join('') + '</select>' +
      '<div class="aviso" data-vrfdn role="status"></div><div style="display:flex;gap:6px;margin-top:4px"><button class="btn btn-p" data-vrfdok style="padding:7px 10px;width:auto;margin:0">Buscar e guardar</button>' +
      '<button class="btn btn-s" data-vrfdno style="padding:7px 10px;width:auto;margin:0">Cancelar</button></div>';
    const sel = q.querySelector('[data-vrfdz]'), txt = q.querySelector('[data-vrfdn]'), ok = q.querySelector('[data-vrfdok]'); let vez = 0;
    const conta = async () => {
      const z = Number(sel.value), n = recFundo.contar(area, fz.piso, z), minha = ++vez, base = n + (n === 1 ? ' bloco' : ' blocos') + ', do zoom ' + fz.piso + ' ao ' + z;
      if (n > recFundo.MAX_BLOCOS) { ok.disabled = true; txt.style.color = '#b23b00'; txt.textContent = base + ': passa do limite de ' + recFundo.MAX_BLOCOS + ' blocos por camada. Escolha um zoom menor.'; return; }
      ok.disabled = true; txt.style.color = ''; txt.textContent = base + '. Conferindo a origem…';
      // amostra: o bloco do meio da área, no zoom escolhido — diz se a origem deixa o aplicativo ler e dá uma ideia do tamanho
      const f = recFundo.faixa(area, z), meio = { z, x: Math.floor((f.x0 + f.x1) / 2), y: Math.floor((f.y0 + f.y1) / 2) }; let am = null;
      const r = await recFundo.baixar(c.base, [meio], async (zz, xx, yy, tipo, dados) => { am = dados.byteLength; }, {});
      if (minha !== vez || !txt.isConnected) return;
      if (r.falhas) { txt.style.color = '#b23b00'; txt.textContent = base + '. A origem desta camada não respondeu ou não permite a leitura pelo aplicativo (CORS): não dá para guardar.'; return; }
      let livre = null; try { const e = await navigator.storage.estimate(); livre = e.quota - e.usage; } catch (_) {}
      if (minha !== vez || !txt.isConnected) return;
      const est = am == null ? null : am * n;
      if (est != null && livre != null && est > livre) { txt.style.color = '#b23b00'; txt.textContent = base + ', cerca de ' + kb(est) + ': não cabe no espaço livre do aparelho para o aplicativo (' + kb(livre) + '). Escolha um zoom menor.'; return; }
      txt.textContent = base + (est == null ? '. O bloco do meio da área não tem imagem na origem; o tamanho não pôde ser estimado.' : ', cerca de ' + kb(est) + ' (pela amostra de um bloco).');
      ok.disabled = false;
    };
    sel.onchange = conta; q.querySelector('[data-vrfdno]').onclick = () => { vez++; q.innerHTML = ''; };
    ok.onclick = () => fundoGuardar(c, area, fz.piso, Number(sel.value));
    conta();
  }
  /** busca os blocos da camada na origem e guarda no aparelho, com andamento e "Parar" */
  async function fundoGuardar(c, area, piso, teto) {
    const off = OFF(), eu = quemSou(), plano = R.plano.id, lista = recFundo.blocos(area, piso, teto), sinal = { parar: false };
    R.fundoOcupado = true; R.fundoAberto = true; fundoTela();
    const q = document.querySelector('[data-vrfd="' + c.id + '"] [data-vrfdform]');
    const aqui = () => !!R.plano && R.plano.id === plano && !!R.copia && !!document.getElementById('v-rfd');          // ainda na tela deste plano, com a cópia guardada
    const anda = r => { if (!aqui()) sinal.parar = true; const t = document.getElementById('v-rfdand'); if (t) t.textContent = 'Guardando… ' + (r.guardados + r.vazios + r.falhas) + ' de ' + lista.length + ' blocos (' + kb(r.bytes) + ').'; };
    if (q) { q.innerHTML = '<div class="aviso" id="v-rfdand" role="status">Guardando… 0 de ' + lista.length + ' blocos.</div><button class="btn btn-s" id="v-rfdpara" style="padding:6px 10px;width:auto;margin:4px 0 0">Parar</button>'; document.getElementById('v-rfdpara').onclick = () => { sinal.parar = true; }; }
    let r, falha = null;
    try {
      // guardar de novo começa do zero: a cópia deixa de dizer que há fundo e os blocos antigos saem (não ficam os de outra faixa de zoom)
      delete R.copia.fundo[c.base_id]; await copiaGravar(false); await off.blocosApagar(eu, plano, c.base_id);
      r = await recFundo.baixar(c.base, lista, (z, x, y, tipo, dados) => off.blocoGuardar(eu, plano, c.base_id, z, x, y, tipo, dados), { sinal, progresso: anda });
    } catch (e) { falha = e; }
    R.fundoOcupado = false;
    if (!aqui()) { off.blocosApagar(eu, plano, c.base_id).catch(() => {}); return; }          // saiu do plano (ou apagou a cópia) no meio: o que foi buscado não fica
    if (r && r.guardados) {
      R.copia.fundo[c.base_id] = { camada: c, piso, teto, blocos: r.guardados, bytes: r.bytes, vazios: r.vazios, guardado_em: new Date().toISOString() };
      R.camOn[c.id] = true; try { localStorage.setItem(kCam(), JSON.stringify(R.camOn)); } catch (_) {}          // guardou para usar: a camada fica ligada
    } else delete R.copia.fundo[c.base_id];
    try { await copiaGravar(false); } catch (_) {}
    const n = r ? r.guardados : 0;
    fundoTela(falha ? 'Não foi possível guardar: ' + (falha.message || 'falha no aparelho') + '.'
      : (n ? 'Guardado: ' + n + (n === 1 ? ' bloco' : ' blocos') + ' (' + kb(r.bytes) + ') de "' + c.nome + '".' : 'Nada foi guardado de "' + c.nome + '".') +
        (r.vazios ? ' ' + r.vazios + ' sem imagem na origem.' : '') + (r.falhas ? ' ' + r.falhas + (r.falhas === 1 ? ' falhou' : ' falharam') + '.' : '') +
        (r.parou === 'parado' ? ' Parado antes do fim: o que foi guardado já vale.' : r.parou === 'espaco' ? ' O aparelho ficou sem espaço: escolha um zoom menor.'
          : r.parou === 'origem' ? ' A origem parou de responder (ou não permite a leitura pelo aplicativo): tente de novo mais tarde.' : ''));
    camQuadroRefazer();
    await mapaRefazer();
  }

  /** a fila na tela: quantos esperam o envio e os que o servidor recusou */
  async function filaTela(msg) {
    const el = document.getElementById('v-rfila'), off = OFF(), eu = quemSou(); if (!el) return;
    let f = []; if (off && eu) try { f = await off.filaDe(eu); } catch (_) {}
    const pend = f.filter(x => x.estado === 'pendente'), rec = f.filter(x => x.estado === 'recusado');
    // as conferências deste plano que ainda esperam o envio: a ficha do lote aberto mostra (ou deixa de mostrar) o aviso
    R.confPend = new Set(pend.filter(x => x.tipo === 'auditoria' && R.plano && x.plano_id === R.plano.id).map(x => x.lote_id));
    const cp = document.getElementById('v-rcpend'); if (cp) cp.style.display = R.confPend.has(R.lid) ? '' : 'none';
    el.innerHTML = (pend.length ? '<div class="aviso" id="v-rfpend" style="color:#8a5a00;margin-top:6px">⏳ <b>' + pend.length + '</b> ' + (pend.length === 1 ? 'registro guardado' : 'registros guardados') + ' no aparelho, aguardando envio. <button class="btn btn-s" id="v-rfenv" style="padding:5px 10px;width:auto;display:inline-block;margin:0 0 0 4px">Enviar agora</button></div>' : '') +
      rec.map(x => '<div class="hist" data-vrfrec="' + x.id + '" style="border-left-color:#b23b00;margin-top:6px">Lote <b>' + x.lote_id + '</b> · ' + E(x.plano_nome || '') + ': ' + (x.tipo === 'bic' ? 'o BIC ' + (x.corpo.entidade === 'edificacao' ? 'da edificação ' + x.corpo.feicao_id : 'do lote') + ', preenchido em ' + quando(x.feito_em) + ', não foi aceito'
          : x.tipo === 'foto' ? 'a foto ' + (x.corpo.entidade === 'edificacao' ? 'da edificação ' + x.corpo.feicao_id : 'do lote') + ', tirada em ' + quando(x.feito_em) + ', não foi aceita'
          : x.tipo === 'auditoria' ? 'a conferência <b>' + E(conf(x.corpo.resultado).nome) + '</b>, registrada em ' + quando(x.feito_em) + ', não foi aceita'
          : 'a etapa <b>' + E(nomeEtapa(x.corpo.etapa)) + '</b>, marcada em ' + quando(x.feito_em) + ', não foi aceita') + ' — ' + E(x.erro || '') + '.' +
        '<div style="display:flex;gap:6px;margin-top:4px">' + (x.conflito ? '<button class="btn btn-s" data-vrfforca="' + x.id + '" style="padding:5px 10px;width:auto;margin:0">Enviar mesmo assim</button>' : '') + '<button class="btn btn-s" data-vrfdesc="' + x.id + '" style="padding:5px 10px;width:auto;margin:0">Descartar</button></div></div>').join('') +
      (msg ? '<div class="aviso" id="v-rfmsg" style="margin-top:4px">' + E(msg) + '</div>' : '');
    const b = document.getElementById('v-rfenv'); if (b) b.onclick = () => filaEnviarAgora();
    el.querySelectorAll('[data-vrfforca]').forEach(bt => { bt.onclick = async () => { await off.filaMudar(+bt.dataset.vrfforca, { estado: 'pendente', forcar: true }); filaEnviarAgora(); }; });
    el.querySelectorAll('[data-vrfdesc]').forEach(bt => { bt.onclick = async () => {
      const it = rec.find(x => x.id === +bt.dataset.vrfdesc); await off.filaTirar(it.id);
      // a tela do plano ainda mostra a marcação descartada: o plano é aberto de novo (do servidor; sem rede, da cópia do aparelho)
      if (document.getElementById('v-rmapa') && it.plano_id === R.plano.id) return recPlano(R.plano.id);
      filaTela('Registro descartado.');
    }; });
  }
  /** envia o que espera o envio (do e-mail deste login); sem sessão válida, avisa que é preciso entrar de novo */
  async function filaEnviarAgora() {
    const off = OFF(), eu = quemSou(); if (!off || !eu) return null;
    let pend = 0; try { pend = (await off.filaDe(eu)).filter(x => x.estado === 'pendente').length; } catch (_) { return null; }
    if (!pend) return null;
    if (!sessao()) { filaTela('Entre de novo para enviar o que está guardado.'); return null; }
    // se outra pessoa entrar neste aparelho no meio do envio, o que falta não segue com o login dela
    const seu = (...a) => { if (quemSou() !== eu) throw Object.assign(new Error('outra pessoa entrou neste aparelho'), { status: 401 }); return recReq(...a); };
    const r = await off.filaEnviar(eu, async it => {
      if (it.tipo === 'auditoria') return seu(it.ibge, 'POST', '/plano/' + it.plano_id + '/lote/' + it.lote_id + '/auditoria', Object.assign({}, it.corpo, { offline: { chave: it.chave, feito_em: it.feito_em } }));
      if (it.tipo !== 'foto') return seu(it.ibge, 'PUT', '/plano/' + it.plano_id + '/lote/' + it.lote_id + (it.tipo === 'bic' ? '/bic' : ''), Object.assign({}, it.corpo, { offline: { chave: it.chave, feito_em: it.feito_em, forcar: !!it.forcar } }));
      const f = await off.fotoLer(it.chave);
      if (!f) throw Object.assign(new Error('a imagem desta foto não está mais guardada no aparelho'), { status: 410 });
      const fd = new FormData(); fd.append('arquivo', new Blob([f.dados], { type: f.tipo }), 'foto.jpg');
      Object.keys(it.corpo).forEach(k => { if (it.corpo[k] != null && it.corpo[k] !== '') fd.append(k, it.corpo[k]); });
      fd.append('offline_chave', it.chave); fd.append('offline_feito_em', it.feito_em);
      return seu(it.ibge, 'POST', '/plano/' + it.plano_id + '/lote/' + it.lote_id + '/fotos', fd);
    });
    const p = r.parou;
    r.msg = ((r.enviados ? 'Enviado: ' + r.enviados + (r.enviados === 1 ? ' registro. ' : ' registros. ') : '') + (r.recusados ? r.recusados + (r.recusados === 1 ? ' não foi aceito' : ' não foram aceitos') + ': veja acima. ' : '') +
      (!p ? '' : p.status === 401 ? 'Sessão encerrada: entre de novo para enviar o restante.' : !p.status ? 'Sem conexão: o restante fica para depois.' : 'O servidor não respondeu (' + p.message + '): o restante fica para depois.')).trim();
    const meus = document.getElementById('v-rmapa') ? r.itens.filter(x => (x.tipo || 'etapa') === 'etapa' && x.plano_id === R.plano.id) : [];
    if (meus.length) {          // o que acabou de chegar ao servidor aparece no plano aberto (o "enviar mesmo assim" muda a tela)
      meus.forEach(x => recAplicar(x.lote_id, x.corpo.etapa, String(x.corpo.observacao || '').trim() || null));
      await filaSobrepor();          // e, por cima, o que ainda espera o envio (o envio pode ter parado no meio)
      document.getElementById('v-rbarra').innerHTML = barra(R.plano.resumo); glPronto(gl => gl.getSource('lotes').setData(R.geo)); recLista(); recPintar();
      copiaGravar(false).catch(() => {});
    }
    // BIC deste plano chegou ao servidor, ou algo foi recusado: o pacote guardado no aparelho é buscado de novo (os valores
    // passam a ser os do servidor e só o que ainda espera o envio fica por cima)
    if (R.copia && R.plano && (r.recusados || r.itens.some(x => x.tipo === 'bic' && x.plano_id === R.plano.id)) && await bicPacoteBuscar()) copiaGravar(false).catch(() => {});
    await filaTela(r.msg);
    // fotos do lote aberto chegaram ao servidor (ou foram recusadas): a lista de fotos é lida de novo
    if (R.fotLid != null && R.plano && document.getElementById('v-rfot') && (r.recusados || r.itens.some(x => x.tipo === 'foto' && x.plano_id === R.plano.id && x.lote_id === R.fotLid))) recFotos(R.fotLid);
    return r;
  }
  window.addEventListener('online', () => { filaEnviarAgora(); });

  /* ── BIC pelo aplicativo (F143: Planalto nº 47) ────────────────────────────────────────────────────────────────
     O administrador marca no SIGWEB (BIC e acesso) quais campos do BIC vão ao aplicativo; aqui o recadastrador preenche esses
     campos no lote do plano dele e nas edificações desenhadas no lote. Cada gravação entra no BIC com histórico e leva a
     posição do aparelho, se "Minha posição" estiver ligada. Campo com 🔒 só chega aqui para quem vê dados pessoais. */
  const rotEdif = e => 'Edificação ' + e.id + (e.unidade ? ' · unidade ' + e.unidade : '') + (e.numero_predial ? ' · nº ' + e.numero_predial : '') + (e.inscricao ? ' · inscrição ' + e.inscricao : '');
  const numBR = v => (v == null ? '' : String(v).replace('.', ','));
  /** o texto que o formulário mostra para um valor do BIC */
  const bicTexto = (c, v) => (c.tipo === 'numero' ? numBR(v) : c.tipo === 'simnao' ? (v === true ? 'sim' : v === false ? 'nao' : '') : (v == null ? '' : String(v)));
  function bicCampo(c, t, pode) {
    const at = ' data-vb="' + E(c.chave) + '"' + (pode ? '' : ' disabled');
    let inp;
    if (c.tipo === 'numero') inp = '<input' + at + ' inputmode="decimal" value="' + E(t) + '">';
    else if (c.tipo === 'data') inp = '<input type="date"' + at + ' value="' + E(t) + '">';
    else if (c.tipo === 'lista') inp = '<select' + at + '><option value="">—</option>' + (c.opcoes || []).map(o => '<option' + (t === o ? ' selected' : '') + '>' + E(o) + '</option>').join('') + '</select>';
    else if (c.tipo === 'simnao') inp = '<select' + at + '><option value="">—</option><option value="sim"' + (t === 'sim' ? ' selected' : '') + '>Sim</option><option value="nao"' + (t === 'nao' ? ' selected' : '') + '>Não</option></select>';
    else inp = '<input' + at + ' maxlength="500" value="' + E(t) + '">';
    return '<label>' + E(c.rotulo) + (c.obrigatorio ? ' *' : '') + (c.sensivel ? ' 🔒' : '') + '</label>' + inp;
  }
  /** um formulário do BIC (o lote, ou uma edificação): campos por grupo, botão de gravar e a linha de estado */
  function bicBloco(campos, ref, pode, ent, fid) {
    const pend = ref.pend || {}, txt = c => (pend[c.chave] != null ? pend[c.chave] : bicTexto(c, ref.valores[c.chave]));          // o que espera o envio aparece como foi preenchido
    const grupos = []; campos.forEach(c => { let g = grupos.find(x => x.nome === c.grupo); if (!g) grupos.push(g = { nome: c.grupo, campos: [] }); g.campos.push(c); });
    return '<div data-vbent="' + ent + '"' + (fid != null ? ' data-vbfid="' + fid + '"' : '') + '>' +
      grupos.map(g => '<div class="aviso" style="margin-top:8px;font-weight:700">' + E(g.nome) + '</div>' + g.campos.map(c => bicCampo(c, txt(c), pode)).join('')).join('') +
      (Object.keys(pend).length ? '<div class="aviso" data-vbpend style="color:#8a5a00">⏳ Há campos preenchidos neste aparelho aguardando envio.</div>' : '') +
      (pode ? '<button class="btn btn-p" data-vbok style="margin-top:8px">💾 Gravar o BIC ' + (ent === 'lote' ? 'do lote' : 'da edificação') + '</button>' : '') +
      '<div class="aviso" data-vbest style="min-height:16px;margin-top:6px"></div></div>';
  }
  function bicMostrar(bloco, campos, valores) {
    campos.forEach(c => { const x = bloco.querySelector('[data-vb="' + CSS.escape(c.chave) + '"]'); if (x) x.value = bicTexto(c, valores[c.chave]); });
  }
  async function recBic(lid) {
    const box = document.getElementById('v-rbic'); if (!box) return;
    R.bicLid = lid; box.style.display = ''; box.innerHTML = '<div class="aviso">Carregando o BIC…</div>'; trjParar();
    let d = null;
    if (R.fonte !== 'aparelho') try { await filaEnviarAgora(); d = await apiRec('GET', '/plano/' + R.plano.id + '/lote/' + lid + '/bic'); }          // o que espera o envio vai antes: o BIC já vem com ele
    catch (e) {
      if (!(e.status === 0 || (e.status === 401 && !sessao())) || !R.copia) {          // sem rede (ou com a sessão vencida) e com o plano guardado: segue pelo aparelho
        if (R.bicLid === lid && document.getElementById('v-rbic') === box) box.innerHTML = '<div id="v-rbic-erro" style="color:#b23b00">' + E(e.message) + '</div>'; if (e.status === 401) setTimeout(srvInicio, 1500); return;
      }
    }
    if (!d && !(d = bicDoAparelho(lid))) {
      if (R.bicLid === lid && document.getElementById('v-rbic') === box) box.innerHTML = '<div class="aviso" id="v-rbicsem" style="color:#8a5a00">📴 O BIC deste lote não está guardado no aparelho: abra o plano com rede para guardar de novo.</div>';
      return;
    }
    if (R.bicLid !== lid || document.getElementById('v-rbic') !== box) return;       // trocou de lote ou de tela enquanto carregava
    if (R.fiscal) d.pode_preencher = false;          // na versão do fiscal o BIC é só para olhar (também para o administrador)
    const pode = !!d.pode_preencher, bl = d.lote, be = d.edificacoes, rest = n => (n ? '<div class="aviso" data-vbrest>🔒 ' + n + (n === 1 ? ' campo restrito' : ' campos restritos') + ' ao administrador e ao técnico responsável.</div>' : '');
    let h = '<h2 style="font-size:15px">📋 BIC do lote ' + lid + '</h2>';
    if (d.aparelho) h += '<div class="aviso" id="v-rbicoff" style="color:#8a5a00">📴 BIC aberto pela cópia guardada no aparelho: o que você gravar fica guardado e é enviado quando a rede voltar. Os campos com 🔒 não aparecem sem rede.</div>';
    if (d.retirado) h += '<div class="aviso" id="v-rbic-so">Lote retirado do cadastro: só consulta.</div>';
    else if (!pode) h += '<div class="aviso" id="v-rbic-so">' + (R.fiscal ? 'Auditoria: só consulta.' : 'Plano concluído: só consulta.') + '</div>';
    if (!bl.campos.length && !be.campos.length)
      h += '<div class="aviso" id="v-rbic-vazio">' + (bl.restritos || be.restritos ? 'Os campos do BIC liberados para o aplicativo neste município são restritos ao administrador e ao técnico responsável.'
        : 'Nenhum campo do BIC foi liberado para o aplicativo neste município. Quem libera é o administrador, no SIGWEB (BIC e acesso).') + '</div>';
    else {
      if (pode) h += '<div class="aviso" id="v-rtrj" role="status" style="margin:6px 0"></div><label>Observação (vai para o histórico do BIC)</label><input id="v-rbobs" maxlength="150" placeholder="opcional">';
      if (bl.campos.length) h += '<div id="v-rbic-lote">' + bicBloco(bl.campos, bl, pode, 'lote') + '</div>';
      h += rest(bl.restritos);
      if (be.campos.length) {
        h += '<h2 style="font-size:14px;margin-top:12px">Edificações do lote (' + be.itens.length + ')</h2>' +
          (be.itens.length ? be.itens.map(e => '<details data-vbedif="' + e.id + '" style="margin-top:6px"><summary>' + E(rotEdif(e)) + '</summary>' + bicBloco(be.campos, e, pode, 'edificacao', e.id) + '</details>').join('')
            : '<div class="aviso" id="v-rbic-semedif">Nenhuma edificação desenhada neste lote.</div>') +
          (be.truncado ? '<div class="aviso">Só as primeiras edificações do lote aparecem aqui.</div>' : '') + rest(be.restritos);
      }
    }
    if (d.envios.length) h += '<div class="aviso" id="v-rbic-ult" style="margin-top:8px">Última gravação pelo aplicativo: ' + quando(d.envios[0].em) + ' · ' + E(d.envios[0].por_email || '') + '.</div>';
    box.innerHTML = h;
    box.querySelectorAll('[data-vbok]').forEach(b => {
      const bloco = b.closest('[data-vbent]'), doLote = bloco.dataset.vbent === 'lote';
      b.onclick = () => bicGravar(lid, bloco, doLote ? bl.campos : be.campos, b, doLote ? bl : be.itens.find(e => e.id === +bloco.dataset.vbfid), !!d.aparelho);
    });
    if (pode && !d.aparelho) trjComecar(lid);          // o trajeto do aparelho só é registrado com rede
    box.scrollIntoView({ block: 'nearest' });
  }
  /* O BIC do plano guardado no aparelho (F145): R.copia.bic é o pacote que o servidor entrega (os campos liberados para o
     aplicativo e os valores atuais de cada lote e edificação do plano, SEM os campos sensíveis). Em cada lote e edificação,
     `pend` guarda o texto dos campos preenchidos no aparelho desde a última vez em que o pacote veio do servidor. */
  /** o lote (ou uma edificação dele) dentro do pacote guardado; nulo se não está lá */
  function bicAlvoCopia(lid, ent, fid) {
    const b = R.copia && R.copia.bic, x = b && b.lotes && b.lotes[lid]; if (!x) return null;
    const a = ent === 'edificacao' ? (x.edificacoes || []).find(e => e.id === Number(fid)) : x;
    if (a && !a.pend) a.pend = {};
    return a || null;
  }
  /** busca o pacote no servidor e põe por cima o que ainda espera o envio; se não vier, fica o que já estava guardado */
  async function bicPacoteBuscar() {
    const off = OFF(), eu = quemSou(), c = R.copia, id = R.plano.id; let novo, f = [];
    try { novo = await apiRec('GET', '/plano/' + id + '/bic-pacote'); } catch (_) { return false; }
    try { f = await off.filaDe(eu); } catch (_) {}
    if (R.copia !== c || !R.plano || R.plano.id !== id) return false;          // saiu do plano (ou apagou a cópia) enquanto buscava
    c.bic = novo;
    f.filter(x => x.estado === 'pendente' && x.tipo === 'bic' && x.plano_id === id).forEach(x => { const a = bicAlvoCopia(x.lote_id, x.corpo.entidade, x.corpo.feicao_id); if (a) Object.assign(a.pend, x.corpo.valores); });
    return true;
  }
  /** o BIC do lote como está guardado no aparelho, no formato da rota do lote; nulo se o plano foi guardado sem ele */
  function bicDoAparelho(lid) {
    const b = R.copia && R.copia.bic, x = bicAlvoCopia(lid, 'lote'); if (!x) return null;
    const itens = (x.edificacoes || []).map(e => bicAlvoCopia(lid, 'edificacao', e.id));
    return { aparelho: true, retirado: false, pode_preencher: R.plano.situacao === 'aberto', envios: [],
      lote: { campos: b.lote.campos, valores: x.valores, pend: x.pend, restritos: b.lote.restritos },
      edificacoes: { campos: b.edificacao.campos, restritos: b.edificacao.restritos, itens, truncado: !!x.truncado } };
  }
  /** grava o BIC de um bloco (o lote ou uma edificação); `ref` tem os valores que o formulário mostrou e o que espera o envio */
  async function bicGravar(lid, bloco, campos, bt, ref, doAparelho) {
    const off = OFF(), eu = quemSou();
    const est = bloco.querySelector('[data-vbest]'), valores = {}, obs = document.getElementById('v-rbobs');
    bloco.querySelectorAll('[data-vb]').forEach(x => { valores[x.dataset.vb] = x.value; });
    const c = Object.assign({ entidade: bloco.dataset.vbent, valores, observacao: obs ? obs.value : '' }, R.pos || {});
    if (bloco.dataset.vbfid) c.feicao_id = Number(bloco.dataset.vbfid);
    if (!ref.pend) ref.pend = {};
    est.textContent = 'Salvando…'; est.style.color = ''; bt.disabled = true;
    const agora = () => new Date().toLocaleTimeString('pt-BR'), quantos = n => n + (n === 1 ? ' campo' : ' campos'), comPos = c.lat != null ? ' (com a posição do aparelho)' : '';
    // o que mudou em relação ao que o formulário mostrou; sem rede só isso vai para a fila (o resto do BIC fica como estiver no servidor)
    const mudou = campos.filter(k => valores[k.chave] !== (ref.pend[k.chave] != null ? ref.pend[k.chave] : bicTexto(k, ref.valores[k.chave])));
    const copia = bicAlvoCopia(lid, c.entidade, c.feicao_id);          // o mesmo lote (ou edificação) na cópia do plano, se o plano está guardado
    const guardar = async porque => {
      if (!mudou.length) { est.textContent = 'Nada mudou: os valores são os que já estavam.'; return null; }
      const so = {}; mudou.forEach(k => { so[k.chave] = valores[k.chave]; });
      const it = await off.filaPor(eu, V.ibge, R.plano, lid, Object.assign({}, c, { valores: so }), 'bic');
      Object.assign(ref.pend, so); if (copia && copia !== ref) Object.assign(copia.pend, so);
      copiaGravar(false).catch(() => {});
      est.textContent = 'Guardado no aparelho às ' + agora() + ': ' + quantos(mudou.length) + comPos + '; ' + porque; est.style.color = '#8a5a00';
      await filaTela();
      return it;
    };
    const sens = mudou.some(k => k.sensivel);          // campo com 🔒 nunca fica guardado no aparelho
    trjEnviar();          // os pontos do trajeto que estavam à espera vão junto com a gravação
    try {
      // formulário aberto pelo aparelho, ou com envios à espera: este preenchimento entra na fila, para chegar ao servidor na ordem em que foi feito
      if (off && eu && (doAparelho || (!sens && (await off.filaDe(eu)).some(x => x.estado === 'pendente')))) {
        const it = await guardar('será enviado quando a rede voltar.'); if (!it) return;
        const r = await filaEnviarAgora();
        if (r && r.itens.some(x => x.id === it.id) && est.isConnected) { est.textContent = 'Enviado às ' + agora() + ': ' + quantos(mudou.length) + comPos + '.'; est.style.color = '#1f6f43'; }
        return;
      }
      const r = await apiRec('PUT', '/plano/' + R.plano.id + '/lote/' + lid + '/bic', c);
      bicMostrar(bloco, campos, r.valores); ref.valores = r.valores; ref.pend = {};
      if (copia && copia !== ref) {          // a cópia do plano acompanha o que foi gravado (sem os campos com 🔒)
        const vistos = R.copia.bic[c.entidade].campos; copia.valores = {}; copia.pend = {};
        vistos.forEach(k => { if (r.valores[k.chave] != null) copia.valores[k.chave] = r.valores[k.chave]; });
        copiaGravar(false).catch(() => {});
      }
      est.textContent = 'Salvo às ' + agora() + ': ' + quantos(r.alteradas.length) + (r.alteradas.length === 1 ? ' alterado' : ' alterados') + (r.com_posicao ? ' (com a posição do aparelho).' : '.');
      est.style.color = '#1f6f43';
      let u = document.getElementById('v-rbic-ult');
      if (!u) { u = document.createElement('div'); u.className = 'aviso'; u.id = 'v-rbic-ult'; u.style.marginTop = '8px'; document.getElementById('v-rbic').appendChild(u); }
      u.textContent = 'Última gravação pelo aplicativo: ' + quando(new Date()) + ' · ' + ((sessao() || {}).email || '') + '.';
    } catch (e) {
      let dito = false;
      if (off && eu && (e.status === 0 || e.status === 401) && !sens) try { await guardar(e.status === 0 ? 'sem conexão; será enviado quando a rede voltar.' : 'a sessão encerrou; entre de novo para enviar.'); dito = true; } catch (_) {}
      if (dito) { /* ficou guardado no aparelho */ }
      else if (e.status === 409 && /^nada foi alterado/.test(e.message)) est.textContent = 'Nada mudou: os valores são os que já estão no BIC.';
      else { est.textContent = 'Não foi salvo: ' + e.message + (e.status === 0 && sens ? ' (campo com 🔒 não fica guardado no aparelho)' : ''); est.style.color = '#b23b00'; }
      if (e.status === 401) setTimeout(srvInicio, 1500);
    } finally { bt.disabled = false; }
  }

  /* ── fotos do imóvel tiradas no aplicativo e ligadas ao cadastro (F146: Planalto nº 55) ─────────────────────────────
     A foto é reduzida no aparelho (lado maior de até 1.600 px, JPEG) e enviada para o lote ou para uma edificação dele;
     vira anexo do cadastro e aparece na ficha, no painel. Com "Minha posição" ligada, a posição do aparelho vai junto.
     Sem rede (F145): a foto reduzida fica guardada no aparelho (recOffline.js), num item da mesma fila das etapas e do BIC, com
     a hora do aparelho e uma chave própria; segue quando a rede e o login voltam, e o servidor não a guarda duas vezes. */
  const FOTO_LADO = 1600, FOTO_QUALIDADE = 0.85;
  const kb = n => (n >= 1048576 ? (n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(n / 1024)).toLocaleString('pt-BR') + ' kB');
  /** lê a imagem escolhida e devolve um JPEG com o lado maior de até FOTO_LADO px */
  async function fotoReduzida(arq) {
    const url = URL.createObjectURL(arq), ruim = 'o arquivo escolhido não é uma imagem que o aparelho consiga abrir';
    try {
      const img = await new Promise((ok, nao) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => nao(new Error(ruim)); i.src = url; });          // o navegador já a mostra na orientação da marca EXIF
      const w = img.naturalWidth, h = img.naturalHeight;
      const f = Math.min(1, FOTO_LADO / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * f)); c.height = Math.max(1, Math.round(h * f)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', FOTO_QUALIDADE)); if (!b) throw new Error('o aparelho não conseguiu preparar a foto');
      return b;
    } finally { URL.revokeObjectURL(url); }
  }
  /** as fotos deste lote que estão na fila do aparelho (à espera do envio ou recusadas) */
  async function fotosNaFila(lid) {
    const off = OFF(), eu = quemSou(); if (!off || !eu) return [];
    try { return (await off.filaDe(eu)).filter(x => x.tipo === 'foto' && x.plano_id === R.plano.id && x.lote_id === lid); } catch (_) { return []; }
  }
  /** sem rede: o que a tela das fotos precisa vem da cópia do plano (as edificações de cada lote vêm no pacote guardado junto com o BIC) */
  function fotosDoAparelho(lid) {
    const l = R.plano.lotes.find(x => x.lote_id === lid), pac = R.copia && R.copia.bic, ed = (pac && pac.edificacoes && pac.edificacoes[lid]) || [];
    return { aparelho: true, pode_enviar: R.plano.situacao === 'aberto' && !(l && l.retirado), retirado: !!(l && l.retirado), edificacoes: ed, fotos: [] };
  }
  async function recFotos(lid, aviso, erro) {
    const box = document.getElementById('v-rfot'); if (!box) return;
    R.fotLid = lid; box.style.display = ''; if (!box.firstChild) box.innerHTML = '<div class="aviso">Carregando as fotos…</div>';
    const off = OFF(), eu = quemSou();
    let d = null;
    // as fotos vêm do servidor sempre que ele responde (também com o plano aberto pela cópia, se a rede já voltou)
    try { d = await apiRec('GET', '/plano/' + R.plano.id + '/lote/' + lid + '/fotos'); }
    catch (e) {
      // sem rede (ou com a sessão vencida): a tela segue pelo aparelho, e a foto tirada fica guardada
      if (!(off && eu && (e.status === 0 || (e.status === 401 && !sessao())))) {
        if (R.fotLid === lid && document.getElementById('v-rfot') === box) box.innerHTML = '<div id="v-rfot-erro" style="color:#b23b00">' + E(e.message) + '</div>'; if (e.status === 401) setTimeout(srvInicio, 1500); return;
      }
    }
    if (R.fotLid !== lid || document.getElementById('v-rfot') !== box) return;       // trocou de lote ou de tela enquanto carregava
    if (!d) d = fotosDoAparelho(lid);
    if (R.fiscal) { d.pode_enviar = false; d.fotos.forEach(f => { f.pode_excluir = false; }); }          // na versão do fiscal as fotos são só para olhar
    const fila = await fotosNaFila(lid);
    if (R.fotLid !== lid || document.getElementById('v-rfot') !== box) return;
    const ed = id => d.edificacoes.find(x => x.id === id), alvo = f => (f.entidade === 'edificacao' ? (ed(Number(f.feicao_id)) ? rotEdif(ed(Number(f.feicao_id))) : 'Edificação ' + f.feicao_id) : 'Lote');
    box.innerHTML = '<h2 style="font-size:15px">📷 Fotos do lote ' + lid + '</h2>' +
      (d.aparelho ? '<div class="aviso" id="v-rfotsem" style="color:#8a5a00">📴 Sem conexão: ' + (R.fiscal ? '' : 'a foto que você tirar fica guardada no aparelho e é enviada quando a rede voltar. ') + 'As fotos já enviadas aparecem com rede.</div>' : '') +
      (d.pode_enviar ? '<div class="aviso">A foto vai para o cadastro do lote ou da edificação escolhida e aparece na ficha, no painel. Com “Minha posição” ligada, a posição do aparelho vai junto.</div>' +
        (d.edificacoes.length ? '<label>Foto de</label><select id="v-rfalvo"><option value="">Lote</option>' + d.edificacoes.map(e => '<option value="' + e.id + '">' + E(rotEdif(e)) + '</option>').join('') + '</select>' : '') +
        '<label>Descrição</label><input id="v-rfdesc" maxlength="300" placeholder="opcional (ex.: fachada)">' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px"><label class="btn btn-p" style="text-align:center;padding:9px;margin:0">📷 Tirar foto<input type="file" id="v-rfcam" accept="image/*" capture="environment" style="display:none"></label>' +
        '<label class="btn btn-s" style="text-align:center;padding:9px;margin:0">🖼 Da galeria<input type="file" id="v-rfgal" accept="image/*" style="display:none"></label></div>'
        : '<div class="aviso" id="v-rfot-so">' + (R.fiscal ? 'Auditoria: só consulta.' : R.plano.situacao === 'aberto' ? 'O lote foi retirado do cadastro: não recebe mais fotos.' : 'Plano concluído: só consulta.') + '</div>') +
      '<div class="aviso" id="v-rfest" role="status" style="min-height:16px;margin-top:6px;color:' + (erro ? '#b23b00' : '#1f6f43') + '">' + E(aviso || '') + '</div>' +
      // as fotos que ainda estão só no aparelho
      (fila.length ? '<div id="v-rfotpend">' + fila.map(x => '<div data-vrfp="' + x.id + '" style="border-top:1px solid #dde5e1;padding:8px 0"><b>' + E(alvo(x.corpo)) + '</b>' + (x.corpo.descricao ? ' · ' + E(x.corpo.descricao) : '') +
          '<div class="aviso" style="color:' + (x.estado === 'recusado' ? '#b23b00' : '#8a5a00') + '">' + (x.estado === 'recusado' ? '⚠ não foi aceita: ' + E(x.erro || '') : '⏳ no aparelho, aguardando envio') + ' · tirada em ' + quando(x.feito_em) + (x.bytes ? ' · ' + kb(x.bytes) : '') + (x.corpo.lat != null ? ' · com posição' : '') + '</div>' +
          '<div style="display:flex;gap:6px;margin-top:4px"><button class="btn btn-s" data-vrfpver="' + x.id + '" style="padding:6px;width:auto">Ver</button><button class="btn btn-s" data-vrfpx="' + x.id + '" style="padding:6px;width:auto">Descartar</button></div><div data-vrfimg></div></div>').join('') + '</div>' : '') +
      '<div id="v-rflista">' + (d.fotos.length ? d.fotos.map(f => '<div data-vrfoto="' + f.id + '" style="border-top:1px solid #dde5e1;padding:8px 0"><b>' + E(alvo(f)) + '</b>' + (f.descricao ? ' · ' + E(f.descricao) : '') +
          '<div class="aviso">' + new Date(f.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + ' · ' + E(f.por_email) + ' · ' + kb(f.tamanho) + (f.lat != null ? ' · com posição' : '') + '</div>' +
          '<div style="display:flex;gap:6px;margin-top:4px"><button class="btn btn-s" data-vrfver="' + f.id + '" style="padding:6px;width:auto">Ver</button>' +
          (f.pode_excluir ? '<button class="btn btn-s" data-vrfx="' + f.id + '" style="padding:6px;width:auto">Excluir</button>' : '') + '</div><div data-vrfimg></div></div>').join('')
        : d.aparelho ? '' : '<div class="aviso" id="v-rfvazio">Nenhuma foto deste lote pelo aplicativo.</div>') + '</div>';
    const est = document.getElementById('v-rfest'), diz = (t, ruim) => { est.textContent = t; est.style.color = ruim ? '#b23b00' : ''; };
    const mandar = async ev => {
      const arq = ev.target.files[0]; ev.target.value = ''; if (!arq) return;
      diz('Preparando a foto…');
      let b, corpo;
      try {
        b = await fotoReduzida(arq); const sel = document.getElementById('v-rfalvo'), desc = document.getElementById('v-rfdesc').value.trim();
        corpo = {}; if (sel && sel.value) { corpo.entidade = 'edificacao'; corpo.feicao_id = sel.value; }
        if (desc) corpo.descricao = desc;
        if (R.vigia != null && R.pos) { corpo.lon = R.pos.lon; corpo.lat = R.pos.lat; if (R.pos.precisao_m != null) corpo.precisao_m = R.pos.precisao_m; }
      } catch (e) { diz('A foto não foi enviada: ' + e.message, true); return; }
      // sem rede (ou com a sessão vencida): a foto fica no aparelho, na fila, e segue quando a rede e o login voltarem
      // a chave vai também no envio com rede: se a resposta se perder, a foto fica na fila com a mesma chave e o servidor não a guarda duas vezes
      const chave = off ? off.uuid() : null;
      const guardar = async porque => {
        await off.fotoPor(eu, V.ibge, R.plano, lid, corpo, 'image/jpeg', await b.arrayBuffer(), chave); persistir();
        filaTela(); if (R.fotLid === lid) recFotos(lid, 'Foto guardada no aparelho às ' + new Date().toLocaleTimeString('pt-BR') + ': ' + porque);
      };
      if (d.aparelho) { try { await guardar('será enviada quando a rede voltar.'); } catch (e) { diz('A foto não foi guardada: ' + (e.message || 'sem espaço no aparelho'), true); } return; }
      try {
        const fd = new FormData(); fd.append('arquivo', b, 'foto.jpg'); Object.keys(corpo).forEach(k => fd.append(k, corpo[k])); if (chave) fd.append('chave', chave);
        diz('Enviando a foto (' + kb(b.size) + ')…');
        const r = await apiRec('POST', '/plano/' + R.plano.id + '/lote/' + lid + '/fotos', fd);
        if (R.fotLid === lid) recFotos(lid, 'Foto enviada às ' + new Date().toLocaleTimeString('pt-BR') + (r.com_posicao ? ' (com a posição do aparelho).' : '.'));
      } catch (e) {
        let dito = false;
        if (off && eu && (e.status === 0 || e.status === 401)) try { await guardar(e.status === 0 ? 'sem conexão; será enviada quando a rede voltar.' : 'a sessão encerrou; entre de novo para enviar.'); dito = true; } catch (_) {}
        if (!dito) diz('A foto não foi enviada: ' + e.message, true);
        if (e.status === 401) setTimeout(srvInicio, 1500);
      }
    };
    ['v-rfcam', 'v-rfgal'].forEach(i => { const x = document.getElementById(i); if (x) x.onchange = mandar; });
    box.querySelectorAll('[data-vrfpver]').forEach(bt => { bt.onclick = async () => {
      const q = bt.closest('[data-vrfp]').querySelector('[data-vrfimg]'); if (q.firstChild) { const i = q.querySelector('img'); if (i) URL.revokeObjectURL(i.src); q.innerHTML = ''; return; }
      const it = fila.find(x => x.id === +bt.dataset.vrfpver); let f = null; try { f = await off.fotoLer(it.chave); } catch (_) {}
      if (!f) { q.innerHTML = '<div style="color:#b23b00">A imagem desta foto não está mais guardada no aparelho.</div>'; return; }
      q.innerHTML = '<img alt="foto guardada no aparelho" style="max-width:100%;border-radius:8px;margin-top:6px">'; q.firstChild.src = URL.createObjectURL(new Blob([f.dados], { type: f.tipo }));
    }; });
    box.querySelectorAll('[data-vrfpx]').forEach(bt => { bt.onclick = async () => {
      try { await off.filaTirar(+bt.dataset.vrfpx); } catch (_) {}
      filaTela(); if (R.fotLid === lid) recFotos(lid, 'Foto descartada: não será enviada.');
    }; });
    box.querySelectorAll('[data-vrfver]').forEach(bt => { bt.onclick = async () => {
      const q = bt.closest('[data-vrfoto]').querySelector('[data-vrfimg]'); if (q.firstChild) { q.innerHTML = ''; return; }
      try { const r = await apiRec('GET', '/plano/' + R.plano.id + '/lote/' + lid + '/foto/' + bt.dataset.vrfver + '/link'); q.innerHTML = '<img alt="' + E(r.nome) + '" style="max-width:100%;border-radius:8px;margin-top:6px">'; q.firstChild.src = r.url; }
      catch (e) { q.innerHTML = '<div style="color:#b23b00">' + E(e.message) + '</div>'; }
    }; });
    box.querySelectorAll('[data-vrfx]').forEach(bt => { bt.onclick = () => {
      const q = bt.closest('[data-vrfoto]').querySelector('[data-vrfimg]');
      q.innerHTML = '<label>Motivo da exclusão</label><input data-vrfmot maxlength="300"><div style="display:flex;gap:6px;margin-top:6px"><button class="btn btn-p" data-vrfxok style="padding:7px;width:auto">Excluir a foto</button><button class="btn btn-s" data-vrfxno style="padding:7px;width:auto">Cancelar</button></div><div data-vrfxerro style="color:#b23b00"></div>';
      q.querySelector('[data-vrfxno]').onclick = () => { q.innerHTML = ''; };
      q.querySelector('[data-vrfxok]').onclick = async () => {
        try { await apiRec('DELETE', '/plano/' + R.plano.id + '/lote/' + lid + '/foto/' + bt.dataset.vrfx, { motivo: q.querySelector('[data-vrfmot]').value }); if (R.fotLid === lid) recFotos(lid, 'Foto excluída.'); }
        catch (e) { q.querySelector('[data-vrfxerro]').textContent = e.message; }
      };
    }; });
    box.scrollIntoView({ block: 'nearest' });
  }

  /* ── trajeto do aparelho durante o preenchimento do BIC (F144: Planalto nº 75; Nova Prata NP44) ───────────────────
     Enquanto o BIC de um lote do plano está aberto para preencher e "Minha posição" está ligada, as posições do aparelho
     são guardadas (no máximo uma a cada 5 s) e enviadas ao servidor em grupos: a cada 30 s, ao gravar o BIC, ao desligar
     a posição, ao trocar de lote e ao sair. A tela avisa que o trajeto está sendo registrado e quantos pontos já foram.
     Sem rede, os pontos esperam (até 600, os mais recentes) e seguem no envio seguinte; ao trocar de lote, o que falhar
     não volta. No painel, só o administrador e a própria pessoa veem o trajeto. */
  const TRJ = { plano: null, lid: null, buf: [], ult: 0, enviados: 0, timer: null, enviando: false, nota: '' };
  const TRJ_MIN_MS = 5000, TRJ_CADA_MS = 30000, TRJ_MAX = 600;
  function trjAviso() {
    const el = document.getElementById('v-rtrj'); if (!el) return;
    el.textContent = TRJ.nota || (R.vigia == null ? '📍 Ligue “Minha posição” para registrar o trajeto do aparelho nesta visita.'
      : '📍 O trajeto do aparelho está sendo registrado enquanto este BIC estiver aberto: ' + TRJ.enviados + (TRJ.enviados === 1 ? ' ponto enviado' : ' pontos enviados') +
        (TRJ.buf.length ? ', ' + TRJ.buf.length + ' a enviar' : '') + '. Só você e o administrador veem o trajeto.');
  }
  function trjPonto(pos) {
    if (TRJ.lid == null || TRJ.nota || !pos) return;
    const t = Date.now(); if (t - TRJ.ult < TRJ_MIN_MS) return;
    TRJ.ult = t; TRJ.buf.push({ lon: pos.lon, lat: pos.lat, precisao_m: pos.precisao_m, em: new Date(t).toISOString() });
    if (TRJ.buf.length > TRJ_MAX) TRJ.buf.splice(0, TRJ.buf.length - TRJ_MAX);          // sem rede por muito tempo: ficam os mais recentes
    trjAviso();
  }
  const trjMandar = (plano, lid, pontos) => apiRec('POST', '/plano/' + plano + '/lote/' + lid + '/trajeto', { pontos });
  async function trjEnviar() {
    if (TRJ.enviando || !TRJ.buf.length) return;          // só há pontos na fila com um BIC aberto
    const plano = TRJ.plano, lid = TRJ.lid, pts = TRJ.buf.splice(0, 200), meu = () => TRJ.plano === plano && TRJ.lid === lid;
    TRJ.enviando = true;
    try {
      const r = await trjMandar(plano, lid, pts);
      if (meu()) { TRJ.enviados += r.gravados; if (r.limite) TRJ.nota = '📍 O limite de pontos do trajeto deste lote em 24 horas foi atingido: o trajeto parou de ser registrado.'; }
    } catch (e) {
      if (!meu()) return;
      if (e.status === 0 || e.status === 429 || (e.status >= 500 && e.status !== 503)) TRJ.buf.unshift(...pts);          // sem rede, muitas chamadas ou falha passageira: seguem no próximo envio
      else TRJ.nota = '📍 O trajeto não está sendo registrado: ' + e.message + '.';
    } finally { TRJ.enviando = false; trjAviso(); }
  }
  function trjComecar(lid) {          // quem chama já parou o registro anterior (recBic)
    Object.assign(TRJ, { plano: R.plano.id, lid, ult: 0, enviados: 0 });
    TRJ.timer = setInterval(trjEnviar, TRJ_CADA_MS);
    if (R.vigia != null && R.pos) trjPonto(R.pos);          // a posição já conhecida entra como o primeiro ponto da visita
    trjAviso();
  }
  function trjParar() {
    const plano = TRJ.plano, lid = TRJ.lid, resto = TRJ.buf;          // o que faltava enviar segue em grupos de 200, um depois do outro
    (async () => { while (resto.length) await trjMandar(plano, lid, resto.splice(0, 200)); })().catch(() => {});
    clearInterval(TRJ.timer); Object.assign(TRJ, { plano: null, lid: null, buf: [], timer: null, nota: '' });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) trjEnviar(); });

  if (location.hash === '#servidor') setTimeout(() => { history.replaceState(null, '', location.pathname); srvInicio(); }, 0);
  window.srvFerramentas = { sessao, quemSou, quando, fotoReduzida, persistir };          // usado por campo.js
})();

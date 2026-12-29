/* SGA Cidadão — árvores e postes em campo, com e sem rede (F151: Nova Prata NP45, "Android, integrado ao SIG WEB, exportação, coordenada
   geográfica e operação online/offline"). Usa os módulos Arborização e Iluminação pública do painel (server/routes/manutencao.js).
   No mapa, a pessoa vê o que está cadastrado, inclui um item na posição do aparelho, corrige os dados, tira foto e abre chamado.
   Tudo o que é gravado entra primeiro numa fila no aparelho (IndexedDB) e segue logo em seguida, se houver rede; sem rede, segue
   quando ela voltar. Cada registro tem uma chave própria: o reenvio não grava duas vezes. "Guardar esta área" copia os itens da
   vista para abrir sem rede. O fundo do OpenStreetMap não é guardado (a política de uso dos blocos não permite).
   Tudo fica por e-mail de login. Solicitante e contato de chamado são dado pessoal: não passam pelo aplicativo nem ficam no aparelho.
   Usa API, MUNICIPIOS, svcE e svcCarregarLeaflet de index.html e servicos.js, srvFerramentas de servidor.js, recOffline.uuid e recBackup. */
(function () {
  'use strict';
  const E = s => svcE(s), F = () => window.srvFerramentas, $ = id => document.getElementById(id);
  const NOMES = { arborizacao: '🌳 Arborização', iluminacao: '💡 Iluminação pública' }, SEM_COR = '#90a4ae', MAX_FOTOS = 300;          // fotos à espera do envio, por e-mail: escolha técnica
  const S = { ibge: null, mod: 'arborizacao', cfg: null, base: [], fonte: null, area: null, fila: [], mapa: null, camada: null, eu: null, pos: null, sel: null, form: null, seq: 0 };

  /* ── o que fica no aparelho ────────────────────────────────────────── */
  let banco = null;
  const pedido = r => new Promise((ok, falhou) => { r.onsuccess = () => ok(r.result); r.onerror = () => falhou(r.error || new Error('falha ao guardar no aparelho')); });
  function abrirBanco() {
    if (!banco) {
      banco = new Promise((ok, falhou) => {
        let r; try { r = indexedDB.open('sga_campo', 1); } catch (e) { return falhou(new Error('este navegador não guarda dados no aparelho')); }
        r.onupgradeneeded = () => { const b = r.result; b.createObjectStore('areas', { keyPath: 'k' }).createIndex('email', 'email'); b.createObjectStore('fila', { keyPath: 'id', autoIncrement: true }).createIndex('email', 'email'); b.createObjectStore('fotos', { keyPath: 'chave' }); };
        r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); banco = null; }; ok(r.result); }; r.onerror = () => falhou(r.error || new Error('não foi possível abrir os dados do aparelho'));
      });
      banco.catch(() => { banco = null; });
    }
    return banco;
  }
  async function gravar(gavetas, fazer) {          // tudo ou nada: a foto e o item da fila entram e saem juntos
    const t = (await abrirBanco()).transaction(gavetas, 'readwrite'), r = fazer(n => t.objectStore(n));
    await new Promise((ok, falhou) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => falhou(t.error || new Error('falha ao guardar no aparelho')); });
    return r && 'result' in r ? r.result : undefined;
  }
  const ler = async (g, k) => (await pedido((await abrirBanco()).transaction(g).objectStore(g).get(k))) || null;
  const doEmail = async (g, email) => pedido((await abrirBanco()).transaction(g).objectStore(g).index('email').getAll(email));
  const eu = () => { const e = F().quemSou(); return e ? e.trim().toLowerCase() : null; };
  const chaveArea = () => eu() + '|' + S.ibge + '|' + S.mod;
  const filaDe = async email => doEmail('fila', email);          // na ordem em que entrou
  const daTela = x => x.ibge === String(S.ibge) && x.mod === S.mod;
  async function filaLer() { try { S.fila = (await filaDe(eu())).filter(daTela); } catch (_) { S.fila = []; } }
  const tirar = it => gravar(['fila', 'fotos'], g => { if (it.tipo === 'foto') g('fotos').delete(it.chave); g('fila').delete(it.id); });

  /* ── servidor ──────────────────────────────────────────────────────── */
  /** dono: de quem é o registro da fila; se outra pessoa entrou neste aparelho no meio do envio, ele não segue com o login dela */
  async function req(ibge, mod, metodo, caminho, corpo, dono) {
    const s = F().sessao(); if (!s || (dono && eu() !== dono)) throw Object.assign(new Error('sessão encerrada: entre de novo'), { status: 401 });
    const fd = corpo instanceof FormData, h = { Authorization: 'Bearer ' + s.access_token }; if (corpo !== undefined && !fd) h['Content-Type'] = 'application/json'; let r;
    try { r = await fetch(API + '/api/manutencao/' + ibge + '/' + mod + caminho, { method: metodo, headers: h, body: fd ? corpo : corpo === undefined ? undefined : JSON.stringify(corpo) }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : j.erro || 'erro ' + r.status), { status: r.status, dados: j });
    return j;
  }
  const api = (m, c, b) => req(S.ibge, S.mod, m, c, b);
  const passageiro = e => !e.status || e.status === 401 || e.status === 429 || e.status >= 500;
  async function mandar(it) {
    const off = { chave: it.chave, feito_em: it.feito_em, forcar: !!it.forcar }, vai = (m, c, k) => req(it.ibge, it.mod, m, c, Object.assign({}, it.corpo, k, { offline: off }), it.email);
    if (it.tipo === 'novo') return vai('POST', '/itens');
    if (it.tipo === 'corrigir') return vai('PUT', '/item/' + it.item_id);
    if (it.tipo === 'chamado') return vai('POST', '/chamados', { item_id: it.item_id });
    const f = await ler('fotos', it.chave); if (!f) throw Object.assign(new Error('a imagem desta foto não está mais no aparelho'), { status: 410 });
    const fd = new FormData(); fd.append('chave', it.chave); fd.append('feito_em', it.feito_em); fd.append('arquivo', new Blob([f.dados], { type: 'image/jpeg' }), 'foto.jpg');
    return req(it.ibge, it.mod, 'POST', '/item/' + it.item_id + '/fotos', fd, it.email);
  }
  /** envia, em ordem, o que espera o envio deste login (de todos os municípios); a recusa fica na fila com o motivo */
  let enviando = null;
  function enviar() {
    if (!enviando) { enviando = enviarTudo(); const fim = () => { enviando = null; }; enviando.then(fim, fim); }
    return enviando;
  }
  async function enviarTudo() {
    const e = eu(), r = { enviados: 0, recusados: 0, parou: null }; if (!e) return r; let fila; try { fila = await filaDe(e); } catch (_) { return r; }
    if (!F().sessao()) { if (fila.some(x => x.estado === 'pendente')) r.parou = { status: 401 }; return r; }
    for (const { id } of fila.filter(x => x.estado === 'pendente')) {
      const it = await ler('fila', id); if (!it || it.estado !== 'pendente' || (it.tipo !== 'novo' && !it.item_id)) continue;          // o item dele não foi aceito: espera
      try {
        const x = await mandar(it); r.enviados++;
        const presos = it.tipo === 'novo' ? (await filaDe(e)).filter(y => y.item_chave === it.chave) : [];
        await gravar(['fila', 'fotos'], g => { if (it.tipo === 'foto') g('fotos').delete(it.chave); g('fila').delete(it.id); presos.forEach(y => g('fila').put(Object.assign(y, { item_id: x.id }))); });          // a foto e o chamado do item novo passam a ter o número dele
      } catch (er) {
        if (passageiro(er)) { r.parou = er; break; }
        await gravar(['fila'], g => g('fila').put(Object.assign(it, { estado: 'recusado', erro: er.message, conflito: !!(er.dados && er.dados.conflito) }))); r.recusados++;
      }
    }
    return r;
  }
  const textoEnvio = r => ((r.enviados ? r.enviados + (r.enviados === 1 ? ' registro enviado. ' : ' registros enviados. ') : '') + (r.recusados ? r.recusados + (r.recusados === 1 ? ' não foi aceito: ' : ' não foram aceitos: ') + 'veja abaixo. ' : '') +
    (!r.parou ? '' : r.parou.status === 401 ? 'Entre de novo para enviar o que está no aparelho.' : !r.parou.status ? 'Sem conexão: fica no aparelho e segue quando a rede voltar.' : 'O servidor não respondeu (' + r.parou.message + '): fica para depois.')).trim();

  /* ── itens: o que veio do servidor (ou da cópia), com o que está na fila por cima ── */
  function itens() {
    const l = S.base.map(i => Object.assign({}, i)), por = new Map(l.map(i => [i.id, i]));
    for (const x of S.fila) {
      if (x.tipo === 'novo') l.push(Object.assign({ chamados: [] }, x.corpo, { id: 'n' + x.id, chave: x.chave, pend: x.estado }));
      else if (x.tipo === 'corrigir' && por.has(x.item_id)) { const i = por.get(x.item_id); if (x.estado === 'pendente') Object.assign(i, { codigo: x.corpo.codigo, endereco: x.corpo.endereco, observacao: x.corpo.observacao, dados: x.corpo.dados }, x.corpo.lon == null ? {} : { lon: x.corpo.lon, lat: x.corpo.lat }); i.pend = i.pend || x.estado; }
      else { const i = por.get(x.item_id); if (i) i.pend = i.pend || x.estado; }
    }
    return l;
  }
  const M = () => S.cfg.modulo, achar = id => itens().find(i => String(i.id) === String(id));
  const cor = i => M().cores[i.dados[M().cor]] || SEM_COR, nome = i => (i.dados[M().grupo] || M().item) + (i.codigo ? ' · ' + i.codigo : '');
  const val = (c, v) => (v == null || v === '' ? '' : c.tipo === 'numero' ? String(v).replace('.', ',') : c.tipo === 'data' ? String(v).split('-').reverse().join('/') : String(v));
  const diz = (t, ruim) => { const m = $('cp-msg'); if (m) { m.textContent = t || ''; m.style.color = ruim ? '#b23b00' : '#1f6f43'; } };

  /* ── tela ──────────────────────────────────────────────────────────── */
  async function abrir(corpo, ibge) {
    parar(); S.ibge = ibge; S.base = []; S.area = null; S.fonte = null; S.sel = null; S.form = null; const seq = S.seq;
    try { S.mod = localStorage.getItem('sga_campo_mod') === 'iluminacao' ? 'iluminacao' : 'arborizacao'; } catch (_) {}
    corpo.innerHTML = '<div class="aviso">Carregando…</div>'; const env = await enviar(); if (seq !== S.seq) return;
    if (!ibge) { corpo.innerHTML = '<div class="aviso">Escolha o município.</div><div id="cp-guard"></div>'; return guardadas($('cp-guard'), corpo); }
    try { S.area = await ler('areas', chaveArea()); } catch (_) {}
    try { S.cfg = await api('GET', ''); S.fonte = 'rede'; }
    catch (e) { if (!S.area || !(e.status === 0 || e.status === 401)) { if (seq === S.seq) corpo.innerHTML = '<div class="card">' + modulos() + '<div class="aviso" id="cp-msg" style="color:#b23b00">' + E(e.status === 0 ? 'Sem conexão, e não há área guardada neste aparelho.' : e.message) + '</div></div>'; ligarModulos(corpo); return; } S.cfg = S.area.cfg; S.fonte = 'aparelho'; }
    await filaLer(); if (seq !== S.seq) return;
    corpo.innerHTML = '<div class="card">' + modulos() + (S.fonte === 'aparelho' ? '<div class="aviso" id="cp-sem" style="color:#8a5a00">📴 Sem conexão: esta é a área guardada em ' + F().quando(S.area.guardado_em) + '. O que você gravar fica no aparelho e segue quando a rede voltar.</div>' : '') +
      '<div style="position:relative;z-index:0;margin-top:10px"><div id="cp-mapa" style="height:330px;border-radius:10px;background:#e7efeb"></div><svg id="cp-cruz" width="24" height="24" viewBox="0 0 24 24" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:500;pointer-events:none" aria-hidden="true"><path d="M12 1v22M1 12h22" stroke="#d6336c" stroke-width="2"/></svg></div><div class="aviso" id="cp-conta" role="status"></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px"><button class="btn btn-s" id="cp-pos" style="padding:9px">📍 Minha posição</button>' + (S.cfg.grava ? '<button class="btn btn-p" id="cp-novo" style="padding:9px">＋ ' + (M().artigo === 'a' ? 'Nova ' : 'Novo ') + E(M().item) + '</button>' : '<span class="aviso">Seu perfil neste município só consulta.</span>') +
      '</div><div class="aviso" id="cp-posmsg"></div><div class="aviso" id="cp-msg" role="status" style="min-height:16px"></div></div><div id="cp-fila"></div><div id="cp-ficha"></div><div class="card" id="cp-ap"></div>';
    ligarModulos(corpo); $('cp-pos').onclick = posicao; if ($('cp-novo')) $('cp-novo').onclick = () => formItem(null);
    aparelhoTela(); filaTela(); if (env.enviados || env.recusados || env.parou) diz(textoEnvio(env), !!(env.recusados || env.parou));
    let L; try { L = await svcCarregarLeaflet(); } catch (e) { if ($('cp-mapa')) $('cp-mapa').textContent = e.message; return; } if (seq !== S.seq || !$('cp-mapa')) return;
    const mun = (typeof MUNICIPIOS !== 'undefined' ? MUNICIPIOS : []).find(m => String(m.cod_ibge) === String(ibge)), cx = S.area && S.area.caixa;
    S.mapa = L.map('cp-mapa').setView(mun && mun.lat != null ? [mun.lat, mun.lng] : [-29.2, -51.3], 16); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(S.mapa); S.camada = L.layerGroup().addTo(S.mapa);
    if (cx) S.mapa.fitBounds([[cx[1], cx[0]], [cx[3], cx[2]]]); if (S.pos) euMostrar();
    S.mapa.on('moveend', () => { clearTimeout(S.tempo); S.tempo = setTimeout(buscar, 300); }); pintar(); buscar();
  }
  const modulos = () => '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">' + Object.entries(NOMES).map(([k, t]) => '<button class="btn ' + (k === S.mod ? 'btn-p' : 'btn-s') + '" data-cpmod="' + k + '" style="padding:9px">' + t + '</button>').join('') + '</div>';
  function ligarModulos(corpo) { corpo.querySelectorAll('[data-cpmod]').forEach(b => { b.onclick = () => { try { localStorage.setItem('sga_campo_mod', b.dataset.cpmod); } catch (_) {} abrir(corpo, S.ibge); }; }); }
  function parar() { S.seq++; clearTimeout(S.tempo); if (S.vigia != null && navigator.geolocation) navigator.geolocation.clearWatch(S.vigia); S.vigia = null; S.pos = null; S.eu = null; if (S.mapa) { try { S.mapa.remove(); } catch (_) {} } S.mapa = S.camada = null; }
  /** as áreas guardadas deste e-mail: abrem sem rede e sem login */
  async function guardadas(el, corpo) {
    let l = []; try { if (eu()) l = await doEmail('areas', eu()); } catch (_) {} if (!el || !l.length) return 0;
    el.innerHTML = l.map((a, i) => '<div class="card" data-cparea="' + i + '" style="cursor:pointer"><b>' + NOMES[a.mod] + '</b><div class="aviso">' + E(a.municipio) + ' · ' + a.itens.length + ' no aparelho · guardada em ' + F().quando(a.guardado_em) + '</div></div>').join('');
    el.querySelectorAll('[data-cparea]').forEach(c => { c.onclick = () => { const a = l[+c.dataset.cparea]; try { localStorage.setItem('sga_campo_mod', a.mod); } catch (_) {} abrir(corpo, a.ibge); }; }); return l.length;
  }
  async function buscar() {
    if (!S.mapa) return; const b = S.mapa.getBounds(), seq = S.seq, vez = S.vez = (S.vez || 0) + 1, caixa = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => +v.toFixed(6));
    try { const r = await api('GET', '/area?bbox=' + caixa.join(',')); if (seq !== S.seq || vez !== S.vez) return; S.base = r.itens; S.vista = r.truncado ? null : caixa; S.fonte = 'rede'; S.corte = r.truncado; const s = $('cp-sem'); if (s) s.remove(); }
    catch (e) { if (seq !== S.seq || vez !== S.vez) return; S.vista = null; if (S.area) S.base = S.area.itens; if (e.status !== 0 && e.status !== 401) diz(e.message, true); }
    await filaLer(); pintar(); aparelhoTela();
  }
  function pintar() {
    if (!S.camada) return; S.camada.clearLayers(); const l = itens(), L = window.L;
    l.forEach(i => { const c = cor(i), sel = S.sel != null && String(S.sel) === String(i.id); L.circleMarker([i.lat, i.lon], { radius: sel ? 11 : 8, color: sel ? '#000' : i.pend ? '#d6336c' : i.chamados.length ? '#111' : c, weight: sel || i.pend || i.chamados.length ? 3 : 1, fillColor: c, fillOpacity: 0.9 }).on('click', () => ficha(i.id)).addTo(S.camada); });
    const p = l.filter(i => i.pend).length, el = $('cp-conta'); if (el) el.textContent = (S.corte ? 'Há itens demais nesta vista: aproxime o mapa. ' : '') + l.length + (l.length === 1 ? ' ' + M().item : ' ' + M().itens) + (p ? ' · ' + p + ' com registro no aparelho (contorno rosa)' : '');
  }
  function posicao() {
    const m = $('cp-posmsg'); if (!navigator.geolocation) { m.textContent = 'O aparelho não informa a posição.'; return; }
    if (S.vigia != null) { navigator.geolocation.clearWatch(S.vigia); S.vigia = null; S.pos = null; if (S.eu) S.eu.remove(); S.eu = null; m.textContent = ''; return; }
    m.textContent = 'Procurando a posição…'; let primeira = true;
    S.vigia = navigator.geolocation.watchPosition(p => { S.pos = { lon: p.coords.longitude, lat: p.coords.latitude, precisao_m: p.coords.accuracy }; m.textContent = 'Precisão de ' + Math.round(p.coords.accuracy) + ' m.'; euMostrar(); if (primeira && S.mapa) S.mapa.setView([S.pos.lat, S.pos.lon], Math.max(S.mapa.getZoom(), 18)); primeira = false; lugarTela(); },
      e => { m.textContent = 'Sem a posição: ' + (e.code === 1 ? 'permissão negada no aparelho.' : 'sinal indisponível.'); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  function euMostrar() { if (!S.mapa || !S.pos) return; const p = [S.pos.lat, S.pos.lon]; if (S.eu) S.eu.setLatLng(p); else S.eu = window.L.circleMarker(p, { radius: 7, color: '#fff', weight: 3, fillColor: '#1565c0', fillOpacity: 1, interactive: false }).addTo(S.mapa); }

  /* ── ficha ─────────────────────────────────────────────────────────── */
  async function ficha(id, aviso) {
    const i = achar(id), el = $('cp-ficha'); if (!el) return; S.sel = i ? id : null; S.form = null; pintar(); if (!i) { el.innerHTML = ''; return; }
    const g = S.cfg.grava, meus = S.fila.filter(x => (i.chave ? x.item_chave === i.chave : x.item_id === i.id)), fotos = meus.filter(x => x.tipo === 'foto'), lin = [['Endereço', i.endereco]].concat(M().campos.map(c => [c.rotulo, val(c, i.dados[c.chave])]), [['Observação', i.observacao], ['Coordenadas', i.lat.toFixed(6).replace('.', ',') + ' · ' + i.lon.toFixed(6).replace('.', ',')]]);
    el.innerHTML = '<div class="card"><h2 style="font-size:15px" id="cp-nome">' + E(nome(i)) + '</h2>' + (i.pend ? '<div class="aviso" id="cp-pend" style="color:#8a5a00">' + (meus.concat(S.fila.filter(x => i.chave && x.chave === i.chave)).some(x => x.estado === 'recusado') ? '⚠ Um registro deste item não foi aceito: veja acima.' : '⏳ Há registro deste item no aparelho, à espera do envio.') + '</div>' : '') + '<div id="cp-dados">' + lin.filter(x => x[1]).map(([t, v]) => '<div style="font-size:13px;margin-top:3px"><span class="aviso">' + E(t) + ':</span> ' + E(v) + '</div>').join('') + '</div>' +
      i.chamados.concat(meus.filter(x => x.tipo === 'chamado').map(x => Object.assign({ situacao: null }, x.corpo))).map(h => '<div class="hist">' + (h.numero ? 'Chamado nº ' + h.numero + ' · ' : '⏳ Chamado no aparelho · ') + E(M().chamados[h.tipo]) + (h.situacao ? ' · ' + E(S.cfg.sit_chamado[h.situacao]) : '') + (h.descricao ? ': ' + E(h.descricao) : '') + '</div>').join('') +
      (g ? '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px"><button class="btn btn-s" id="cp-ed" style="padding:9px">✏️ Corrigir</button><button class="btn btn-s" id="cp-cham" style="padding:9px">📣 Chamado</button><label class="btn btn-p" style="text-align:center;padding:9px;margin:0">📷 Tirar foto<input type="file" id="cp-cam" accept="image/*" capture="environment" style="display:none"></label><label class="btn btn-s" style="text-align:center;padding:9px;margin:0">🖼 Da galeria<input type="file" id="cp-gal" accept="image/*" style="display:none"></label></div>' : '') +
      '<div class="aviso" id="cp-fmsg" role="status" style="min-height:16px;color:#1f6f43">' + E(aviso || '') + '</div><div id="cp-fform"></div><div id="cp-fotos">' + fotos.map(x => '<img data-cpfp="' + x.chave + '" alt="foto no aparelho" title="no aparelho, à espera do envio" style="width:96px;height:72px;object-fit:cover;border-radius:6px;border:2px solid #d6336c;margin:6px 6px 0 0">').join('') + '</div></div>';
    if (g) { $('cp-ed').onclick = () => formItem(i); $('cp-cham').onclick = () => formChamado(i); ['cp-cam', 'cp-gal'].forEach(k => { $(k).onchange = ev => foto(i, ev); }); }
    el.querySelectorAll('[data-cpfp]').forEach(async im => { const f = await ler('fotos', im.dataset.cpfp).catch(() => null); if (f) { im.onload = () => URL.revokeObjectURL(im.src); im.src = URL.createObjectURL(new Blob([f.dados], { type: 'image/jpeg' })); } });
    if (i.chave) return; const cx = $('cp-fotos');
    try { const d = await api('GET', '/item/' + i.id); for (const f of d.fotos) { const r = await api('GET', '/foto/' + f.id + '/link'); if (!cx.isConnected) return; const im = document.createElement('img'); im.alt = f.nome; im.dataset.cpf = f.id; im.style.cssText = 'width:96px;height:72px;object-fit:cover;border-radius:6px;margin:6px 6px 0 0'; im.src = r.url; cx.appendChild(im); } }
    catch (e) { if (cx.isConnected && S.fonte === 'aparelho') cx.insertAdjacentHTML('beforeend', '<div class="aviso">As fotos já enviadas aparecem com rede.</div>'); }
  }
  /** põe na fila e tenta enviar; a tela mostra o que aconteceu */
  async function registrar(tipo, item, corpo, dados) {
    const e = eu(), it = { email: e, ibge: String(S.ibge), mod: S.mod, tipo, item_id: item && !item.chave ? item.id : null, item_chave: item && item.chave ? item.chave : null, corpo, chave: recOffline.uuid(), feito_em: new Date().toISOString(), estado: 'pendente', erro: null, conflito: false };
    if (tipo === 'foto' && (await filaDe(e)).filter(x => x.tipo === 'foto').length >= MAX_FOTOS) throw new Error('já há ' + MAX_FOTOS + ' fotos no aparelho à espera do envio: envie-as antes de tirar outras');
    it.id = await gravar(['fila', 'fotos'], g => { if (dados) g('fotos').put({ chave: it.chave, dados }); return g('fila').add(it); }); F().persistir(); return it;
  }
  async function depois(sel, feito) {          // depois de gravar no aparelho: envia e refaz a tela
    const r = await enviar(); if (r.enviados && S.fonte === 'rede') await buscar(); else { await filaLer(); pintar(); }
    filaTela(); diz(textoEnvio(r) || feito, !!(r.recusados || (r.parou && r.parou.status))); await ficha(typeof sel === 'function' ? sel() : sel, r.parou ? 'Guardado no aparelho.' : r.recusados ? '' : feito); return r;
  }
  const lugarTela = () => { const f = S.form, el = $('cp-lugar'); if (!f || !el) return; el.textContent = f.fixo ? 'como está' : S.pos ? 'a posição do aparelho (precisão de ' + Math.round(S.pos.precisao_m) + ' m)' : 'o centro do mapa (a cruz)'; };
  function formItem(i) {
    const el = $('cp-ficha'), dd = (i && i.dados) || {}; S.form = { fixo: !!i }; if (!i) { S.sel = null; pintar(); } if (!el) return;
    const inp = c => { const v = dd[c.chave], at = ' data-cpd="' + c.chave + '"'; return '<label>' + E(c.rotulo) + (c.obrigatorio ? ' *' : '') + '</label>' + (c.tipo === 'lista' ? '<select' + at + '><option value="">Não informado</option>' + c.opcoes.map(o => '<option' + (o === v ? ' selected' : '') + '>' + E(o) + '</option>').join('') + '</select>' : c.tipo === 'data' ? '<input type="date"' + at + ' value="' + E(v || '') + '">' : '<input' + at + (c.tipo === 'numero' ? ' inputmode="decimal"' : ' maxlength="' + c.max + '"') + ' value="' + E(c.tipo === 'numero' ? val(c, v) : v || '') + '">'); };
    el.innerHTML = '<div class="card"><h2 style="font-size:15px">' + (i ? 'Corrigir ' + E(nome(i)) : 'Cadastrar ' + E(M().item)) + '</h2><div class="aviso">Lugar: <b id="cp-lugar"></b>' + (i ? ' <button class="btn btn-s" id="cp-muda" style="padding:5px 10px;width:auto;display:inline-block;margin:0">Mudar</button>' : '. Ligue “Minha posição” ou leve a cruz ao lugar.') + '</div>' + M().campos.map(inp).join('') +
      '<label>Código</label><input id="cp-cod" maxlength="40" value="' + E((i && i.codigo) || '') + '"><label>Endereço</label><input id="cp-end" maxlength="200" value="' + E((i && i.endereco) || '') + '"><label>Observação</label><textarea id="cp-obs" maxlength="1000" rows="2">' + E((i && i.observacao) || '') + '</textarea>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px"><button class="btn btn-p" id="cp-ok" style="padding:10px">Gravar</button><button class="btn btn-s" id="cp-no" style="padding:10px">Cancelar</button></div><div class="aviso" id="cp-fmsg" role="status" style="min-height:16px"></div></div>';
    lugarTela(); if (i) $('cp-muda').onclick = () => { S.form.fixo = false; lugarTela(); }; $('cp-no').onclick = () => { if (i) ficha(i.id); else { S.form = null; el.innerHTML = ''; } };
    const ruim = t => { $('cp-fmsg').textContent = t; $('cp-fmsg').style.color = '#b23b00'; $('cp-ok').disabled = false; };
    $('cp-ok').onclick = async () => {
      const dados = {}; for (const c of M().campos) { const v = el.querySelector('[data-cpd="' + c.chave + '"]').value.trim(); if (!v) { if (c.obrigatorio) return ruim('Informe: ' + c.rotulo + '.'); continue; } if (c.tipo === 'numero') { const n = Number(v.replace(',', '.')); if (!(n >= 0 && n <= c.max) || (c.inteiro && !Number.isInteger(n))) return ruim(c.rotulo + ': informe um número de 0 a ' + c.max + '.'); dados[c.chave] = n; } else dados[c.chave] = v; }
      const t = k => $(k).value.trim() || null, corpo = { codigo: t('cp-cod'), endereco: t('cp-end'), observacao: t('cp-obs'), dados }; if (!S.form.fixo) { const c = S.pos || (S.mapa && (p => ({ lon: p.lng, lat: p.lat }))(S.mapa.getCenter())); if (!c) return ruim('Marque o lugar.'); corpo.lon = +c.lon.toFixed(7); corpo.lat = +c.lat.toFixed(7); }
      $('cp-ok').disabled = true;
      try {
        if (!i) { const it = await registrar('novo', null, corpo); let fica = it.id; await depois(() => { const x = S.fila.find(y => y.id === fica); if (x) return 'n' + fica; const n = S.base.filter(b => Math.abs(b.lon - corpo.lon) < 1e-6 && Math.abs(b.lat - corpo.lat) < 1e-6).pop(); return n ? n.id : null; }, 'Gravado.'); return; }
        // uma correção por item à espera do envio: a nova toma o lugar da anterior; a do item que ainda está no aparelho muda o próprio cadastro
        const x = S.fila.find(y => (i.chave ? y.chave === i.chave : y.tipo === 'corrigir' && y.item_id === i.id)), atual = x && await ler('fila', x.id);
        if (atual) await gravar(['fila'], g => g('fila').put(Object.assign(atual, { corpo: Object.assign({}, atual.corpo.lon == null ? {} : { lon: atual.corpo.lon, lat: atual.corpo.lat }, i.chave ? {} : { visto_em: atual.corpo.visto_em, lote_id: atual.corpo.lote_id }, corpo), feito_em: new Date().toISOString(), estado: 'pendente', erro: null, conflito: false, forcar: false })));
        else await registrar('corrigir', i, Object.assign({ visto_em: i.atualizado_em, lote_id: i.lote_id }, corpo));
        await depois(i.id, 'Gravado.');
      } catch (e) { if ($('cp-ok')) ruim('Não foi gravado: ' + (e.message || 'falta espaço no aparelho') + '.'); }
    };
  }
  function formChamado(i) {
    const cx = $('cp-fform'), tipos = Object.entries(M().chamados).filter(([k]) => !M().no_ponto.includes(k));
    cx.innerHTML = '<label>Serviço</label><select id="cp-htipo">' + tipos.map(([k, t]) => '<option value="' + k + '">' + E(t) + '</option>').join('') + '</select><label>Prioridade</label><select id="cp-hpri">' + Object.entries(S.cfg.prioridades).map(([k, t]) => '<option value="' + k + '">' + E(t) + '</option>').join('') + '</select><label>Descrição</label><textarea id="cp-hdesc" maxlength="1000" rows="2"></textarea><div class="aviso">Não escreva nomes de pessoas: a descrição aparece para todos os usuários.</div><button class="btn btn-p" id="cp-hok" style="margin-top:8px;padding:10px">Abrir chamado</button>';
    $('cp-hok').onclick = async () => { $('cp-hok').disabled = true; try { await registrar('chamado', i, { tipo: $('cp-htipo').value, prioridade: $('cp-hpri').value, descricao: $('cp-hdesc').value.trim() || null }); await depois(i.id, 'Chamado aberto.'); } catch (e) { $('cp-fmsg').textContent = 'Não foi gravado: ' + e.message + '.'; $('cp-hok').disabled = false; } };
  }
  async function foto(i, ev) {
    const a = ev.target.files[0], m = $('cp-fmsg'); ev.target.value = ''; if (!a) return; m.style.color = ''; m.textContent = 'Preparando a foto…';
    try { const b = await F().fotoReduzida(a); await registrar('foto', i, {}, await b.arrayBuffer()); await depois(i.id, 'Foto enviada.'); } catch (e) { m.style.color = '#b23b00'; m.textContent = 'A foto não foi guardada: ' + e.message + '.'; }
  }

  /* ── fila, cópia da área e exportação ──────────────────────────────── */
  const ROT = { novo: 'cadastro novo', corrigir: 'correção', chamado: 'chamado', foto: 'foto' };
  function filaTela() {
    const el = $('cp-fila'); if (!el) return; const pend = S.fila.filter(x => x.estado === 'pendente'), rec = S.fila.filter(x => x.estado === 'recusado');
    el.innerHTML = pend.length || rec.length ? '<div class="card">' + (pend.length ? '<div class="aviso" id="cp-npend" style="color:#8a5a00">⏳ <b>' + pend.length + '</b> ' + (pend.length === 1 ? 'registro' : 'registros') + ' no aparelho, à espera do envio. <button class="btn btn-s" id="cp-env" style="padding:5px 10px;width:auto;display:inline-block;margin:0 0 0 4px">Enviar agora</button></div>' : '') +
      rec.map(x => '<div class="hist" data-cprec="' + x.id + '" style="border-left-color:#b23b00">Não aceito: ' + ROT[x.tipo] + ' de ' + F().quando(x.feito_em) + (x.corpo.codigo ? ' (' + E(x.corpo.codigo) + ')' : '') + '. Motivo: ' + E(x.erro) + '.<div style="display:flex;gap:6px;margin-top:4px">' + (x.conflito ? '<button class="btn btn-s" data-cpforca style="padding:5px 10px;width:auto;margin:0">Enviar mesmo assim</button>' : '') + '<button class="btn btn-s" data-cpdesc style="padding:5px 10px;width:auto;margin:0">Descartar</button></div></div>').join('') + '</div>' : '';
    if ($('cp-env')) $('cp-env').onclick = () => depois(S.sel, '');
    el.querySelectorAll('[data-cprec]').forEach(d => {
      const x = rec.find(y => y.id === +d.dataset.cprec), f = d.querySelector('[data-cpforca]'); if (f) f.onclick = async () => { await gravar(['fila'], g => g('fila').put(Object.assign(x, { estado: 'pendente', forcar: true, chave: recOffline.uuid() }))); await depois(S.sel, 'Gravado.'); };
      const b = d.querySelector('[data-cpdesc]'), presos = x.tipo === 'novo' ? S.fila.filter(y => y.item_chave === x.chave) : [];
      b.onclick = async () => { if (presos.length && !b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Descartar também ' + presos.length + (presos.length === 1 ? ' registro ligado a ele?' : ' registros ligados a ele?'); return; } for (const y of [x].concat(presos)) await tirar(y); await filaLer(); pintar(); filaTela(); diz('Registro descartado.'); ficha(S.sel); };
    });
  }
  function aparelhoTela(msg) {
    const el = $('cp-ap'), a = S.area; if (!el) return;
    el.innerHTML = '<b>No aparelho</b><div class="aviso" id="cp-apest">' + (a ? '📥 ' + a.itens.length + ' ' + E(a.itens.length === 1 ? M().item : M().itens) + ' da área guardada em ' + F().quando(a.guardado_em) + '. Abre sem rede.' : 'Nenhuma área guardada. Sem ela, o que está cadastrado só aparece com rede.') + '</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button class="btn btn-s" id="cp-guarda" style="padding:7px 10px;width:auto;margin:0"' + (S.vista ? '' : ' disabled') + '>📥 Guardar esta área</button>' +
      (a ? '<button class="btn btn-s" id="cp-apaga" style="padding:7px 10px;width:auto;margin:0">Apagar do aparelho</button>' : '') + '<button class="btn btn-s" id="cp-zip" style="padding:7px 10px;width:auto;margin:0">💾 Exportar em ZIP</button></div><div class="aviso" id="cp-apmsg" role="status">' + E(msg || '') + '</div>';
    $('cp-guarda').onclick = async () => {
      const mun = (typeof MUNICIPIOS !== 'undefined' ? MUNICIPIOS : []).find(m => String(m.cod_ibge) === String(S.ibge)), n = { k: chaveArea(), email: eu(), ibge: String(S.ibge), mod: S.mod, municipio: mun ? mun.nome : 'IBGE ' + S.ibge, cfg: S.cfg, itens: S.base, caixa: S.vista, guardado_em: new Date().toISOString() };
      try { await gravar(['areas'], g => g('areas').put(n)); S.area = n; F().persistir(); aparelhoTela('Área guardada.'); } catch (e) { aparelhoTela('Não foi possível guardar: ' + e.message + '.'); }
    };
    if (a) $('cp-apaga').onclick = async () => { await gravar(['areas'], g => g('areas').delete(chaveArea())); S.area = null; aparelhoTela('Cópia apagada. O que espera o envio continua na fila.'); };
    $('cp-zip').onclick = exportar;
  }
  async function exportar() {
    const agora = new Date(), l = itens(), c = v => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s) ? "'" + s : s; }, cs = M().campos;          // sem fórmula na planilha
    const arqs = [{ nome: S.mod + '.csv', dados: recBackup.csv([['Código', 'Endereço'].concat(cs.map(x => x.rotulo), ['Observação', 'Longitude', 'Latitude', 'Situação'])].concat(l.map(i => [i.codigo, i.endereco].concat(cs.map(x => val(x, i.dados[x.chave])), [i.observacao, String(i.lon).replace('.', ','), String(i.lat).replace('.', ','), i.pend ? 'com registro no aparelho' : 'no servidor']).map(c)))) },
      { nome: S.mod + '.geojson', dados: JSON.stringify({ type: 'FeatureCollection', features: l.map(i => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [i.lon, i.lat] }, properties: Object.assign({ codigo: i.codigo, endereco: i.endereco, observacao: i.observacao }, i.dados) })) }) },
      { nome: 'registros-a-enviar.json', dados: JSON.stringify(S.fila.map(({ id, email, ...x }) => x), null, 1) }]; let nf = 0;
    for (const x of S.fila) if (x.tipo === 'foto') { const f = await ler('fotos', x.chave).catch(() => null); if (f) { nf++; arqs.push({ nome: 'fotos/' + x.chave + '.jpg', dados: f.dados }); } }
    const d = v => String(v).padStart(2, '0'), a = document.createElement('a'), u = URL.createObjectURL(recBackup.zip(arqs.map(x => Object.assign(x, { em: agora })))); a.href = u; a.download = 'sga-' + S.mod + '-' + S.ibge + '-' + agora.getFullYear() + d(agora.getMonth() + 1) + d(agora.getDate()) + '-' + d(agora.getHours()) + d(agora.getMinutes()) + '.zip'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    $('cp-apmsg').textContent = 'Exportado: ' + l.length + ' ' + (l.length === 1 ? M().item : M().itens) + ' e ' + nf + (nf === 1 ? ' foto' : ' fotos') + ' que ainda não foram enviadas.';
  }
  window.addEventListener('online', async () => { if (!window.srvFerramentas || !eu()) return; if ($('cp-fila')) { diz('A rede voltou: enviando…'); await depois(S.sel, ''); buscar(); } else enviar(); });

  /** quantos registros esperam o envio neste aparelho, por e-mail */
  async function porDono() { const o = {}; try { (await pedido((await abrirBanco()).transaction('fila').objectStore('fila').getAll())).forEach(x => { o[x.email] = (o[x.email] || 0) + 1; }); } catch (_) {} return o; }
  window.sgaCampo = { abrir, parar, guardadas, enviar, filaDe, porDono };
})();

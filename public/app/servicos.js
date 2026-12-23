/* SGA Cidadão — serviços da prefeitura, etapa do aplicativo (F148 e F149): local do pedido no mapa com o endereço de
   referência do cadastro do município, fotos tiradas ou escolhidas e ajustadas (girar e recortar) antes de enviar,
   mensagens com a prefeitura e a lista "Minhas solicitações" com abertas e encerradas e a cor da etapa.
   Usa SVC, svcApi, svcE e svcErro de index.html. */
(function () {
  'use strict';
  const MAX_LADO = 1600;              // lado maior da foto enviada (px)
  let leaflet = null, mapa = null, marcador = null;

  /* ── Leaflet só quando há mapa na tela ─────────────────────────────── */
  function carregarLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leaflet) return leaflet;
    leaflet = new Promise((ok, falhou) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
      const js = document.createElement('script'); js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      js.onload = () => ok(window.L); js.onerror = () => { leaflet = null; falhou(new Error('mapa indisponível sem conexão')); }; document.head.appendChild(js);
    });
    return leaflet;
  }
  function centroInicial(d) {
    if (d.local) return [d.local.lat, d.local.lon];
    const m = (typeof MUNICIPIOS !== 'undefined' ? MUNICIPIOS : []).find(x => String(x.cod_ibge) === String(SVC.ibge));
    return m && m.lat != null ? [Number(m.lat), Number(m.lng)] : [-30.03, -51.23];
  }

  /* ── local do pedido (Planalto nº 144 e 147) ───────────────────────── */
  async function enderecoDoPonto(lat, lon) {
    const fonte = document.getElementById('s-end-fonte'), end = document.getElementById('s-end');
    if (!end) return;
    fonte.textContent = 'procurando o endereço no cadastro do município…';
    try {
      const j = await svcApi('/publico/endereco-no-ponto?lon=' + lon + '&lat=' + lat, { chave: false });
      if (SVC.loc.origem !== 'digitado' || !end.value.trim()) { end.value = j.endereco; SVC.loc.endereco = j.endereco; SVC.loc.origem = 'cadastro'; }
      fonte.textContent = 'Endereço sugerido pelo cadastro do município. Confira e complete o número, se precisar.';
    } catch (e) {
      fonte.textContent = e.status === 404 ? 'O cadastro do município não tem endereço para este ponto: digite o endereço.' : 'Não foi possível buscar o endereço agora: digite o endereço.';
    }
  }
  function moverPara(lat, lon, buscar) {
    SVC.loc.lat = +lat.toFixed(7); SVC.loc.lon = +lon.toFixed(7); SVC.loc.mudou = true;
    if (marcador) marcador.setLatLng([lat, lon]);
    const c = document.getElementById('s-loc-coord'); if (c) c.textContent = SVC.loc.lat.toFixed(6) + ', ' + SVC.loc.lon.toFixed(6);
    if (buscar) enderecoDoPonto(SVC.loc.lat, SVC.loc.lon);
  }
  async function svcLocal(d) {
    const box = document.getElementById('s-local'); if (!box) return;
    const edita = !!(d.pode && d.pode.local);
    SVC.loc = d.local ? { lon: d.local.lon, lat: d.local.lat, endereco: d.local.endereco, origem: d.local.origem, mudou: false } : { lon: null, lat: null, endereco: null, origem: null, mudou: false };
    if (!edita && !d.local) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="card"><h2 style="font-size:15px">📍 Local do pedido</h2>' +
      (edita ? '<div class="aviso">Arraste o marcador (ou toque no mapa) até o local. O local é gravado quando você salva ou envia o pedido.</div>' : '') +
      '<div id="s-mapa" style="height:240px;border-radius:10px;margin:8px 0;background:#e7efeb"></div><div class="aviso" id="s-loc-coord">' + (d.local ? d.local.lat.toFixed(6) + ', ' + d.local.lon.toFixed(6) : '') + '</div>' +
      (edita ? '<button class="btn btn-s" id="s-loc-gps">📍 Usar minha localização</button><label>Endereço de referência</label><input id="s-end" maxlength="300" value="' + svcE((d.local && d.local.endereco) || '') + '"><div class="aviso" id="s-end-fonte"></div>'
             : '<div id="s-end-ro"><b>' + svcE((d.local && d.local.endereco) || 'sem endereço de referência') + '</b></div>') + '</div>';
    if (edita) {
      document.getElementById('s-end').oninput = e => { SVC.loc.endereco = e.target.value; SVC.loc.origem = 'digitado'; SVC.loc.mudou = true; };
      document.getElementById('s-loc-gps').onclick = () => navigator.geolocation.getCurrentPosition(p => { moverPara(p.coords.latitude, p.coords.longitude, true); if (mapa) mapa.setView([p.coords.latitude, p.coords.longitude], 18); },
        () => svcErro('s-sol-erro', 'Não foi possível obter a localização. Verifique a permissão do aparelho.'), { enableHighAccuracy: true, timeout: 12000 });
    }
    let L; try { L = await carregarLeaflet(); } catch (e) { document.getElementById('s-mapa').textContent = e.message; return; }
    if (!document.getElementById('s-mapa')) return;     // a tela mudou enquanto carregava
    if (mapa) { mapa.remove(); mapa = null; }
    const c = centroInicial(d);
    mapa = L.map('s-mapa', { zoomControl: true }).setView(c, d.local ? 18 : 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
    marcador = L.marker(c, { draggable: edita, title: 'Local do pedido' }).addTo(mapa);
    if (edita) {
      marcador.on('dragend', () => { const p = marcador.getLatLng(); moverPara(p.lat, p.lng, true); });
      mapa.on('click', e => moverPara(e.latlng.lat, e.latlng.lng, true));
      if (!d.local && navigator.geolocation) navigator.geolocation.getCurrentPosition(p => { moverPara(p.coords.latitude, p.coords.longitude, true); mapa.setView([p.coords.latitude, p.coords.longitude], 18); }, () => {}, { enableHighAccuracy: true, timeout: 12000 });
    }
  }
  /** grava o local, se mudou (chamado ao salvar ou enviar o pedido) */
  async function svcGravarLocal() {
    if (!SVC.loc || !SVC.loc.mudou || SVC.loc.lon == null || !(SVC.det.pode && SVC.det.pode.local)) return;
    const end = document.getElementById('s-end'), endereco = end ? end.value : SVC.loc.endereco;
    await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/local', { method: 'PUT', json: { lon: SVC.loc.lon, lat: SVC.loc.lat, endereco, origem: SVC.loc.origem } });
    SVC.loc.mudou = false;
  }

  /* ── fotos (Planalto nº 145, 146 e 161) ────────────────────────────── */
  async function miniatura(img, fid) {
    try { const j = await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/foto/' + fid + '/link'); img.src = j.url; } catch (_) { img.alt = 'foto indisponível'; }
  }
  function svcFotos(d) {
    const box = document.getElementById('s-fotos'); if (!box) return;
    const pode = !!(d.pode && d.pode.fotos), fotos = d.fotos || [];
    if (!pode && !fotos.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="card"><h2 style="font-size:15px">📷 Fotos</h2><div class="aviso" id="s-fotos-n">' + fotos.length + ' de 10</div>' +
      '<div id="s-fotos-lista" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0">' +
      fotos.map(f => '<div style="position:relative" data-sfoto="' + f.id + '"><img alt="' + svcE(f.nome) + '" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;background:#e7efeb">' +
        (pode && d.situacao === 'rascunho' && f.do_requerente ? '<button data-sfx="' + f.id + '" title="Retirar" style="position:absolute;top:2px;right:2px;border:none;border-radius:50%;width:26px;height:26px;background:#000a;color:#fff">✕</button>' : '') + '</div>').join('') + '</div>' +
      (pode && fotos.length < 10 ? '<label class="btn btn-s" style="text-align:center">📷 Tirar foto<input type="file" id="s-foto-cam" accept="image/*" capture="environment" style="display:none"></label>' +
        '<label class="btn btn-s" style="text-align:center;margin-top:6px">🖼️ Escolher da galeria<input type="file" id="s-foto-gal" accept="image/jpeg,image/png,image/*" style="display:none"></label>' : '') + '</div>';
    box.querySelectorAll('[data-sfoto] img').forEach(i => miniatura(i, i.parentNode.dataset.sfoto));
    box.querySelectorAll('[data-sfx]').forEach(b => { b.onclick = async () => {
      try { await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/foto/' + b.dataset.sfx, { method: 'DELETE' }); await recarregar('fotos'); } catch (e) { svcErro('s-sol-erro', e.message); }
    }; });
    ['s-foto-cam', 's-foto-gal'].forEach(id => { const i = document.getElementById(id); if (i) i.onchange = () => { const a = i.files[0]; i.value = ''; if (a) editor(a); }; });
  }
  /** atualiza só as fotos ou só as mensagens: o que a pessoa digitou no formulário e o marcador ficam como estão */
  async function recarregar(parte) {
    const d = await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo));
    Object.assign(SVC.det, { fotos: d.fotos, mensagens: d.mensagens, ultima_da_prefeitura: d.ultima_da_prefeitura, pode: d.pode });
    if (parte === 'fotos') svcFotos(d); else svcMensagens(d);
  }

  /* editor da foto: girar 90° e recortar arrastando um retângulo; sai em JPEG com o lado maior até 1.600 px */
  const ED = { img: null, rot: 0, corte: null, cortando: false, ini: null, escala: 1 };
  function girada() {
    const w = ED.img.naturalWidth, h = ED.img.naturalHeight, c = document.createElement('canvas'), r = ED.rot % 4;
    c.width = r % 2 ? h : w; c.height = r % 2 ? w : h;
    const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.rotate(r * Math.PI / 2); g.drawImage(ED.img, -w / 2, -h / 2);
    return c;
  }
  function desenhar() {
    const base = girada(), cv = document.getElementById('s-ed-cv'), larg = Math.min(320, window.innerWidth - 40);
    ED.escala = Math.min(1, larg / base.width, 360 / base.height);
    cv.width = Math.round(base.width * ED.escala); cv.height = Math.round(base.height * ED.escala);
    const g = cv.getContext('2d'); g.drawImage(base, 0, 0, cv.width, cv.height);
    if (ED.corte) {
      const k = ED.corte, s = ED.escala; g.fillStyle = 'rgba(0,0,0,.55)';
      g.fillRect(0, 0, cv.width, k.y * s); g.fillRect(0, (k.y + k.h) * s, cv.width, cv.height - (k.y + k.h) * s);
      g.fillRect(0, k.y * s, k.x * s, k.h * s); g.fillRect((k.x + k.w) * s, k.y * s, cv.width - (k.x + k.w) * s, k.h * s);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(k.x * s, k.y * s, k.w * s, k.h * s);
    }
    document.getElementById('s-ed-tam').textContent = (ED.corte ? Math.round(ED.corte.w) + ' × ' + Math.round(ED.corte.h) : base.width + ' × ' + base.height) + ' px';
  }
  function pontoNaImagem(ev) {
    const cv = document.getElementById('s-ed-cv'), r = cv.getBoundingClientRect(), base = { w: cv.width / ED.escala, h: cv.height / ED.escala };
    const x = (ev.clientX - r.left) * (cv.width / r.width) / ED.escala, y = (ev.clientY - r.top) * (cv.height / r.height) / ED.escala;
    return { x: Math.max(0, Math.min(base.w, x)), y: Math.max(0, Math.min(base.h, y)) };
  }
  function editor(arquivo) {
    let ov = document.getElementById('s-ed');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 's-ed';
      ov.style.cssText = 'position:fixed;inset:0;background:#000d;z-index:9999;display:flex;align-items:center;justify-content:center;padding:10px';
      ov.innerHTML = '<div class="card" style="max-width:360px;width:100%;margin:0"><h2 style="font-size:15px">Ajustar a foto</h2>' +
        '<canvas id="s-ed-cv" style="display:block;margin:0 auto;touch-action:none;max-width:100%"></canvas><div class="aviso" id="s-ed-tam" style="text-align:center"></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px"><button class="btn btn-s" id="s-ed-esq">⟲ Girar</button><button class="btn btn-s" id="s-ed-dir">⟳ Girar</button>' +
        '<button class="btn btn-s" id="s-ed-cortar">✂️ Recortar</button><button class="btn btn-s" id="s-ed-limpar">↺ Foto inteira</button></div>' +
        '<div class="aviso" id="s-ed-dica" style="visibility:hidden">Arraste o dedo sobre a foto para marcar a parte que fica.</div>' +
        '<div class="erro" id="s-ed-erro"></div><button class="btn btn-p" id="s-ed-ok" style="margin-top:8px">✅ Usar foto</button><button class="btn btn-s" id="s-ed-cancelar" style="margin-top:6px">Cancelar</button></div>';
      document.body.appendChild(ov);
      const cv = document.getElementById('s-ed-cv');
      document.getElementById('s-ed-esq').onclick = () => { ED.rot = (ED.rot + 3) % 4; ED.corte = null; desenhar(); };
      document.getElementById('s-ed-dir').onclick = () => { ED.rot = (ED.rot + 1) % 4; ED.corte = null; desenhar(); };
      document.getElementById('s-ed-cortar').onclick = () => { ED.cortando = true; document.getElementById('s-ed-dica').style.visibility = 'visible'; };
      document.getElementById('s-ed-limpar').onclick = () => { ED.corte = null; ED.cortando = false; document.getElementById('s-ed-dica').style.visibility = 'hidden'; desenhar(); };
      document.getElementById('s-ed-cancelar').onclick = fecharEditor;
      document.getElementById('s-ed-ok').onclick = usarFoto;
      cv.onpointerdown = ev => { if (!ED.cortando) return; ED.ini = pontoNaImagem(ev); cv.setPointerCapture(ev.pointerId); };
      cv.onpointermove = ev => { if (!ED.cortando || !ED.ini) return; const p = pontoNaImagem(ev);
        ED.corte = { x: Math.min(ED.ini.x, p.x), y: Math.min(ED.ini.y, p.y), w: Math.abs(p.x - ED.ini.x), h: Math.abs(p.y - ED.ini.y) }; desenhar(); };
      cv.onpointerup = () => { if (!ED.ini) return; ED.ini = null; if (ED.corte && (ED.corte.w < 10 || ED.corte.h < 10)) ED.corte = null; ED.cortando = false; document.getElementById('s-ed-dica').style.visibility = 'hidden'; desenhar(); };
    }
    ov.style.display = 'flex'; svcErro('s-ed-erro');
    Object.assign(ED, { img: new Image(), rot: 0, corte: null, cortando: false, ini: null });
    ED.img.onload = desenhar;
    ED.img.onerror = () => svcErro('s-ed-erro', 'Não foi possível abrir esta imagem. Use uma foto JPEG ou PNG.');
    ED.img.src = URL.createObjectURL(arquivo);
  }
  function fecharEditor() { const ov = document.getElementById('s-ed'); if (ov) ov.style.display = 'none'; if (ED.img && ED.img.src) URL.revokeObjectURL(ED.img.src); }
  function usarFoto() {
    if (!ED.img || !ED.img.naturalWidth) return;
    const base = girada(), k = ED.corte ? { x: Math.round(ED.corte.x), y: Math.round(ED.corte.y), w: Math.round(ED.corte.w), h: Math.round(ED.corte.h) } : { x: 0, y: 0, w: base.width, h: base.height };
    const f = Math.min(1, MAX_LADO / Math.max(k.w, k.h)), out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(k.w * f)); out.height = Math.max(1, Math.round(k.h * f));
    out.getContext('2d').drawImage(base, k.x, k.y, k.w, k.h, 0, 0, out.width, out.height);
    const ok = document.getElementById('s-ed-ok'); ok.disabled = true;
    out.toBlob(async b => {
      try {
        const fd = new FormData(); fd.append('arquivo', b, 'foto.jpg');
        await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/foto', { method: 'POST', body: fd });
        fecharEditor(); await recarregar('fotos');
      } catch (e) { svcErro('s-ed-erro', e.message); }
      finally { ok.disabled = false; }
    }, 'image/jpeg', 0.85);
  }

  /* ── mensagens (Planalto nº 157 e 159) ─────────────────────────────── */
  function svcMensagens(d) {
    const box = document.getElementById('s-msgs'); if (!box) return;
    if (d.situacao === 'rascunho') { box.innerHTML = ''; return; }
    const ms = d.mensagens || [];
    box.innerHTML = '<div class="card"><h2 style="font-size:15px">💬 Mensagens</h2><div id="s-msg-lista">' +
      (ms.length ? ms.map(m => '<div class="hist" data-smsg="' + m.autor + '" style="border-left-color:' + (m.autor === 'analista' ? 'var(--verde2)' : 'var(--borda)') + '"><b>' + (m.autor === 'analista' ? 'Prefeitura' : 'Você') + '</b> · ' +
        new Date(m.em).toLocaleString('pt-BR') + '<div style="white-space:pre-wrap;color:var(--txt)">' + svcE(m.texto) + '</div></div>').join('') : '<div class="aviso">Nenhuma mensagem ainda.</div>') +
      '</div><label>Escrever para a prefeitura</label><textarea id="s-msg" maxlength="2000"></textarea><button class="btn btn-p" id="s-msg-env">Enviar mensagem</button></div>';
    document.getElementById('s-msg-env').onclick = async () => {
      const t = document.getElementById('s-msg').value;
      try { await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/mensagem', { method: 'POST', json: { texto: t } }); await recarregar('mensagens'); }
      catch (e) { svcErro('s-sol-erro', e.message); }
    };
    // o que a prefeitura escreveu até agora foi visto neste aparelho
    if (d.ultima_da_prefeitura) {
      const l = svcMinhasLista(), x = l.find(y => String(y.ibge) === String(SVC.ibge) && y.codigo === d.codigo);
      if (x && x.visto !== d.ultima_da_prefeitura) { x.visto = d.ultima_da_prefeitura; localStorage.setItem('sga_solicitacoes', JSON.stringify(l)); }
    }
  }

  /* ── avisos deste pedido no celular (Web Push; o aviso traz só o código e a etapa) ── */
  function itemLocal() { const l = svcMinhasLista(); return { l, x: l.find(y => String(y.ibge) === String(SVC.ibge) && y.codigo === SVC.sol.codigo) }; }
  function svcAvisos(d) {
    const box = document.getElementById('s-avisos'); if (!box) return;
    const { x } = itemLocal(), ativo = !!(x && x.avisos), sup = typeof avSuportado === 'function' && avSuportado();
    box.innerHTML = '<div class="card"><h2 style="font-size:15px">🔔 Avisos deste pedido</h2>' +
      (!sup ? '<div class="aviso" id="s-av-msg">Este navegador não oferece notificações' + (/iphone|ipad|ipod/i.test(navigator.userAgent) ? ' (no iPhone, instale o app na Tela de Início)' : '') + '.</div>'
        : '<div class="aviso" id="s-av-msg">' + (ativo ? 'Este celular recebe um aviso quando o pedido muda de etapa, recebe parecer ou mensagem da prefeitura.' : 'Receba um aviso quando o pedido mudar de etapa, receber parecer ou mensagem da prefeitura. O aviso mostra só o código e a etapa.') + '</div>' +
          (ativo ? '<button class="btn btn-s" id="s-av-off">🔕 Parar os avisos deste pedido</button>' : '<button class="btn btn-s" id="s-av-on">🔔 Avisar neste celular</button>')) + '</div>';
    const msg = (t, cor) => { const m = document.getElementById('s-av-msg'); m.textContent = t; m.style.color = cor || ''; };
    const marcar = v => { const { l, x } = itemLocal(); if (x) { x.avisos = v; localStorage.setItem('sga_solicitacoes', JSON.stringify(l)); } };
    const on = document.getElementById('s-av-on'), off = document.getElementById('s-av-off');
    if (on) on.onclick = async () => {
      try {
        if (await Notification.requestPermission() !== 'granted') return msg('As notificações estão bloqueadas para este app. Libere nas configurações do aparelho.', 'var(--red)');
        on.disabled = true; msg('Ativando…');
        const reg = await navigator.serviceWorker.ready, k = await fetch(API + '/api/push/chave-publica').then(r => r.json());
        if (!k.chave) throw new Error(k.erro || 'serviço indisponível');
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: avB64(k.chave) });
        await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/avisos', { method: 'POST', json: { inscricao: sub.toJSON() } });
        marcar(true); svcAvisos(d);
      } catch (e) { msg('Não foi possível ativar: ' + e.message, 'var(--red)'); on.disabled = false; }
    };
    if (off) off.onclick = async () => {
      try {
        const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
        if (sub) await svcApi('/publico/solicitacao/' + encodeURIComponent(SVC.sol.codigo) + '/avisos', { method: 'DELETE', json: { endpoint: sub.endpoint } });
        marcar(false); svcAvisos(d);
      } catch (e) { msg('Não foi possível parar: ' + e.message, 'var(--red)'); }
    };
  }
  /* o aviso abre o aplicativo em /app/#sol=<ibge>:<código>: abre o pedido, se ele estiver guardado neste aparelho */
  function abrirPeloEndereco() {
    const m = /^#sol=(\d{7}):(\d{4}-\d{6})$/.exec(location.hash); if (!m) return;
    const x = svcMinhasLista().find(y => String(y.ibge) === m[1] && y.codigo === m[2]);
    if (x) svcAbrirSol(x, false).catch(() => {});
  }
  window.addEventListener('hashchange', abrirPeloEndereco);
  setTimeout(abrirPeloEndereco, 0);

  /* ── o que index.html chama ────────────────────────────────────────── */
  window.svcExtras = function (d) { svcLocal(d); svcFotos(d); svcAvisos(d); svcMensagens(d); };
  window.svcGravarLocal = svcGravarLocal;
  window.svcCarregarLeaflet = carregarLeaflet;   // também usado pela área do servidor (servidor.js)

  /* ── Minhas solicitações: abertas e encerradas, com a cor da etapa (Planalto nº 149, 150, 153 e 156) ── */
  let filtro = 'abertas', sincronizando = false;
  async function estadoDe(x) {
    // pedido deste aparelho: a chave; pedido que veio da conta (F147): o login da conta de cidadão
    const tk = !x.chave && window.ctaToken ? ctaToken() : null;
    if (!x.chave && !tk) throw Object.assign(new Error('sem login'), { semLogin: true });
    const r = await fetch(API + '/api/processo/' + x.ibge + '/publico/solicitacao/' + encodeURIComponent(x.codigo), { headers: x.chave ? { 'X-Chave-Acesso': x.chave } : { Authorization: 'Bearer ' + tk } });
    if (!r.ok) throw new Error('erro ' + r.status);
    return r.json();
  }
  window.svcMinhas = function () {
    const l = svcMinhasLista(), nome = ibge => (MUNICIPIOS.find(m => String(m.cod_ibge) === String(ibge)) || {}).nome || ibge, box = document.getElementById('s-lista');
    const bt = (k, t) => '<button class="btn ' + (filtro === k ? 'btn-p' : 'btn-s') + '" id="s-f-' + k + '" style="padding:8px">' + t + '</button>';
    box.innerHTML = l.length ? '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:10px">' + bt('abertas', 'Abertas') + bt('encerradas', 'Encerradas') + bt('todas', 'Todas') + '</div>' +
      l.map((x, i) => '<div class="card" data-sminha="' + svcE(x.codigo) + '" data-i="' + i + '" style="cursor:pointer"><b>' + svcE(x.servico || 'Solicitação') + '</b><div class="aviso">' + svcE(x.codigo) + ' · ' + svcE(nome(x.ibge)) + '</div><div data-sest>consultando…</div></div>').join('')
      : '<div class="aviso">Nenhuma solicitação guardada neste aparelho.</div>';
    ['abertas', 'encerradas', 'todas'].forEach(k => { const b = document.getElementById('s-f-' + k); if (b) b.onclick = () => { filtro = k; window.svcMinhas(); }; });
    box.querySelectorAll('[data-sminha]').forEach(c => {
      const x = l[+c.dataset.i]; c.onclick = () => svcAbrirMinha(+c.dataset.i);
      estadoDe(x).then(d => {
        const sit = SVC_SIT[d.situacao] || [d.situacao, '#5c6f66'], aberta = d.situacao !== 'encerrada';
        c.dataset.situacao = d.situacao;
        c.style.display = filtro === 'todas' || (filtro === 'abertas') === aberta ? '' : 'none';
        c.style.borderLeft = '6px solid ' + (d.situacao === 'andamento' && d.etapa.cor ? d.etapa.cor : sit[1]);
        c.querySelector('[data-sest]').innerHTML = '<span class="status-pill" style="background:' + sit[1] + '">' + sit[0] + (d.resultado ? ' — ' + svcE(d.resultado) : '') + '</span>' +
          (d.situacao === 'andamento' ? ' <span data-setapa>Etapa: <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + svcE(d.etapa.cor || '#ccc') + '"></span> <b>' + svcE(d.etapa.nome) + '</b></span>' : '') +
          (d.ultima_da_prefeitura && d.ultima_da_prefeitura !== x.visto ? ' <b data-snova style="color:var(--verde2)">💬 nova mensagem</b>' : '');
      }).catch(e => { c.querySelector('[data-sest]').textContent = e && e.semLogin ? 'entre na sua conta para ver este pedido' : 'não foi possível consultar agora'; });
    });
    svcMunOpcoes(document.getElementById('s-q-mun'), localStorage.getItem('sga_svc_mun') || ''); svcErro('s-q-erro');
    mostrar('t-svc-minhas');
    // conta de cidadão (F147): liga à conta os pedidos deste aparelho e traz os da conta; se a lista mudou, mostra de novo
    if (!sincronizando && window.ctaSincronizar) { sincronizando = true; ctaSincronizar().then(mudou => { sincronizando = false; if (mudou && document.getElementById('t-svc-minhas').classList.contains('on')) { PILHA.pop(); window.svcMinhas(); } }).catch(() => { sincronizando = false; }); }
  };
})();

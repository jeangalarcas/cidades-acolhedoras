/**
 * SGA — Imagens 360° terrestres e aéreas no painel (F079: Luiziana nº 185 a 188 e 193, Treze de Maio nº 169 e 172, Planalto nº 20,
 * Nova Prata NP57; baixar: F081) · servidor: server/routes/imagens360.js · visualizador: visualizador360.js
 *
 * • Camadas de imagens 360° do município (configuração): nome, tipo (terrestre ou aérea), acesso (restrito ao perfil, usuários
 *   do município ou público, também na consulta pública) e raio de busca da melhor foto. Dados da camada gravam sozinhos (F008).
 * • Envio das fotos (vários arquivos de uma vez): a posição vem do GPS do arquivo; sem GPS, o envio pede o local no mapa.
 *   A direção do centro da imagem vem do arquivo (GPano ou EXIF) ou é informada; tudo pode ser corrigido depois.
 * • Camada no mapa com um ponto por foto (azul: terrestre; laranja: aérea); clicar no ponto abre o visualizador.
 * • Melhor foto para um ponto (botão 🌐 360° do mapa e da ficha do lote): a mais próxima dentro do raio da camada, aberta
 *   olhando para o ponto quando a direção da foto é conhecida.
 * • Configuração da camada (F082): a camada vetorial cujas feições se ligam às fotos pelo nome do arquivo, os campos dela com a direção, a
 *   inclinação e a rotação da câmera, a correção somada à direção e a altura da câmera. A feição ligada ganha "🌐 Ver 360°" no painel dela.
 */
window.Imagens360 = {
  _cfg: null, _camadas: [], _grupos: {}, _legenda: null, _pane: null, _onClique: null, _ext: ['jpg', 'jpeg', 'png', 'webp'],
  CORES: { terrestre: '#257de0', aerea: '#f47230' },
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return Visualizador360.esc(x); },
  _base() { const C = this._C(); return C._API + '/api/imagens360/' + C._ibge; },
  async _req(metodo, caminho, corpo, form) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: form || (corpo ? JSON.stringify(corpo) : undefined) }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('i360-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _tam(n) { n = +n || 0; return n < 1048576 ? Math.round(n / 1024) + ' kB' : (n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB'; },
  _data(s) { return s ? s.slice(0, 10).split('-').reverse().join('/') + ' ' + s.slice(11, 16) : '—'; },
  _css() {
    if (document.getElementById('i360-css')) return;
    const s = document.createElement('style'); s.id = 'i360-css';
    s.textContent = ['#i360-modal .cdt-folha{width:min(1080px,calc(100% - 24px));padding:12px 14px}', '#i360-modal .i360-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0;background:#fff}',
      '#i360-modal .i360-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}',
      '#i360-modal input[type=text],#i360-modal input[type=number],#i360-modal select,#i360-modal textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222}',
      '#i360-modal table.i360-t{border-collapse:collapse;width:100%;font-size:12.5px}', '#i360-modal .i360-t th,#i360-modal .i360-t td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:middle}',
      '#i360-modal .i360-t th{background:#f4f6f5}', '#i360-modal .i360-ok{color:#1f6f43}', '#i360-modal .i360-err{color:#b23b00}',
      '.i360-cor{display:inline-block;width:11px;height:11px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #889;vertical-align:middle;margin-right:4px}',
      '.i360-legenda{background:#fff;padding:6px 8px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:12px;color:#222;line-height:18px}',
      '#i360-barra,#i360-vbarra{position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:2500;background:#1d3b2f;color:#fff;padding:8px 12px;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.3);display:flex;gap:10px;align-items:center;font-size:13px}'].join('');
    document.head.appendChild(s);
  },
  /** configuração e camadas visíveis; false quando não dá para usar (sem login, sem acesso, sem a migração) */
  async _carregar(silencioso) {
    const C = this._C(); if (!C || !C._ibge) return false;
    if (!C._logado()) { if (!silencioso) C._status('Entre com seu usuário para ver as imagens 360°.', true); return false; }
    try { this._cfg = await this._req('GET', '/config'); this._camadas = (await this._req('GET', '/camadas')).itens; return true; }
    catch (e) { if (!silencioso) C._status(e.status === 503 ? 'As imagens 360° ainda não foram habilitadas neste ambiente.' : 'Imagens 360°: ' + e.message, true); return false; }
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir() {
    if (!(await this._carregar())) return;
    this._css();
    let d = document.getElementById('i360-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'i360-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Imagens 360° — terrestres e aéreas</b><span style="flex:1"></span><button class="cdt-b" id="i360-fechar">Fechar</button></div>' +
      '<div class="cdt-folha"><div id="i360-msg" style="font-size:12.5px;min-height:16px"></div><div id="i360-corpo"></div></div></div>';
    d.querySelector('#i360-fechar').onclick = () => this.fechar();
    this._lista();
  },
  fechar() { this._fimClique(); const d = document.getElementById('i360-modal'); if (d) d.remove(); },
  _ocultar(on) { const d = document.getElementById('i360-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _corpo() { return document.getElementById('i360-corpo'); },

  async _lista(aviso) {
    const el = this._corpo(), E = x => this.esc(x), g = this._cfg.gravar;
    try { this._camadas = (await this._req('GET', '/camadas')).itens; } catch (e) { return this._msg(e.message, true); }
    el.innerHTML = '<div class="i360-cx"><div class="i360-lin"><b>Camadas de imagens 360° do município</b><span style="flex:1"></span>' +
      (g ? '<button class="cdt-b cdt-pri" id="i360-nova">＋ Nova camada</button>' : '') + '</div>' +
      (this._camadas.length ? '<table class="i360-t" id="i360-tab"><thead><tr><th>No mapa</th><th>Camada</th><th>Tipo</th><th>Acesso</th><th>Imagens</th><th>Raio da melhor foto</th><th></th></tr></thead><tbody>' +
        this._camadas.map(c => '<tr data-cid="' + c.id + '"><td><input type="checkbox" data-cmapa="' + c.id + '"' + (this._grupos[c.id] ? ' checked' : '') + ' aria-label="Mostrar ' + E(c.nome) + ' no mapa"></td>' +
          '<td><i class="i360-cor" style="background:' + this.CORES[c.tipo] + '"></i><b>' + E(c.nome) + '</b>' + (c.versao ? '<div class="cdt-cinza" data-cversao>' + E(c.versao.conjunto) + ' · versão ' + E(this._versao(c.versao)) + '</div>' : '') + (c.descricao ? '<div class="cdt-cinza">' + E(c.descricao) + '</div>' : '') + '</td>' +
          '<td>' + E(this._cfg.tipos[c.tipo]) + '</td><td>' + E(c.acesso === 'perfil' ? 'restrito ao perfil' : c.acesso === 'logado' ? 'usuários do município' : 'público') + '</td>' +
          '<td>' + c.n_imagens + '</td><td>' + c.raio_busca_m.toLocaleString('pt-BR') + ' m</td><td style="white-space:nowrap"><button class="cdt-b" data-cab="' + c.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhuma camada de imagens 360° que você possa ver neste município.</div>') +
      '<div class="cdt-nota">Para abrir a foto mais próxima de um ponto, use o botão “🌐 360°” da barra do mapa ou da ficha do lote.</div></div>';
    if (aviso) this._msg(aviso);
    el.querySelectorAll('[data-cab]').forEach(b => { b.onclick = () => this._camada(+b.dataset.cab); });
    el.querySelectorAll('[data-cmapa]').forEach(b => { b.onchange = () => this.mostrar(+b.dataset.cmapa, b.checked); });
    if (el.querySelector('#i360-nova')) el.querySelector('#i360-nova').onclick = () => this._formNova();
  },

  _versao(v) { return v.versao + (v.data_ref ? ' (' + v.data_ref.split('-').reverse().join('/') + ')' : ''); },
  _opcoes(obj, sel) { return Object.keys(obj).map(k => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + this.esc(obj[k]) + '</option>').join(''); },
  _campos(c) {
    const cfg = this._cfg;
    return '<div class="i360-lin"><label>Nome <input type="text" id="i360-cnome" maxlength="120" style="width:260px" value="' + this.esc(c.nome || '') + '"></label>' +
      '<label>Tipo <select id="i360-ctipo">' + this._opcoes(cfg.tipos, c.tipo || 'terrestre') + '</select></label>' +
      '<label>Raio da melhor foto (m) <input type="number" id="i360-craio" min="1" max="' + cfg.raio_max + '" step="1" style="width:90px" value="' + (c.raio_busca_m || cfg.raio_padrao[c.tipo || 'terrestre']) + '"></label></div>' +
      '<div class="i360-lin"><label>Acesso <select id="i360-cacesso" style="max-width:640px">' + this._opcoes(cfg.acessos, c.acesso || 'perfil') + '</select></label></div>' +
      '<div class="cdt-cinza" id="i360-cpub" style="display:none">Imagens de camada pública aparecem na consulta pública para quem aceitar os termos de uso. Publique só fotos com rostos e placas de veículos desfocados.</div>' +
      '<label>Descrição<br><textarea id="i360-cdesc" rows="2" maxlength="1000" style="width:100%">' + this.esc(c.descricao || '') + '</textarea></label>';
  },
  _lerCampos(el) {
    const q = x => el.querySelector(x);
    return { nome: q('#i360-cnome').value, tipo: q('#i360-ctipo').value, acesso: q('#i360-cacesso').value, raio_busca_m: q('#i360-craio').value, descricao: q('#i360-cdesc').value };
  },
  _avisoPublico(el) { const f = () => { el.querySelector('#i360-cpub').style.display = el.querySelector('#i360-cacesso').value === 'publico' ? '' : 'none'; }; el.querySelector('#i360-cacesso').addEventListener('change', f); f(); },
  _formNova() {
    const el = this._corpo();
    el.innerHTML = '<div class="i360-cx" id="i360-nf"><b>Nova camada de imagens 360°</b>' + this._campos({}) +
      '<div class="i360-lin"><button class="cdt-b cdt-pri" id="i360-ncriar">Criar camada</button><button class="cdt-b" id="i360-nvoltar">Voltar</button></div></div>';
    const q = x => el.querySelector(x);
    this._avisoPublico(el);
    q('#i360-ctipo').onchange = () => { q('#i360-craio').value = this._cfg.raio_padrao[q('#i360-ctipo').value]; };
    q('#i360-nvoltar').onclick = () => this._lista();
    q('#i360-ncriar').onclick = async () => {
      try { const r = await this._req('POST', '/camadas', this._lerCampos(el)); this._camada(r.camada.id, 'Camada criada. Agora envie as imagens 360°.'); }
      catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── uma camada: dados, envio e imagens ─────────────────────────────── */
  async _camada(id, aviso) {
    const el = this._corpo(), E = x => this.esc(x), g = this._cfg.gravar;
    let c, lista;
    try { this._camadas = (await this._req('GET', '/camadas')).itens; c = this._camadas.find(x => x.id === id); if (!c) throw new Error('camada não encontrada'); lista = await this._req('GET', '/camada/' + id + '/imagens'); }
    catch (e) { this._msg(e.message, true); return this._lista(); }
    this._msg(aviso || '');
    el.innerHTML = '<div class="i360-cx"><div class="i360-lin"><button class="cdt-b" id="i360-voltar">← Camadas</button><b style="font-size:14px"><i class="i360-cor" style="background:' + this.CORES[c.tipo] + '"></i>' + E(c.nome) + '</b>' +
      '<span class="cdt-cinza">' + lista.itens.length + ' imagem(ns)</span><span style="flex:1"></span>' +
      '<label><input type="checkbox" id="i360-mapa"' + (this._grupos[id] ? ' checked' : '') + '> Mostrar no mapa</label>' +
      (g ? '<button class="cdt-b" id="i360-cex">Excluir a camada</button>' : '') + '</div><div id="i360-cconf"></div>' +
      (g ? '<div id="i360-cdados">' + this._campos(c) + '</div><div class="cdt-cinza" id="i360-cest" style="min-height:16px"></div>' : '<div class="cdt-cinza" id="i360-cresumo">' + E(this._cfg.tipos[c.tipo]) + ' · ' + E(this._cfg.acessos[c.acesso]) + ' · raio da melhor foto ' + c.raio_busca_m.toLocaleString('pt-BR') + ' m</div>') + '</div>' +
      (g ? '<div class="i360-cx"><b>Versão</b> <span class="cdt-cinza">— para guardar mais de um levantamento do mesmo lugar: use o mesmo conjunto nas camadas e um nome de versão para cada levantamento. Camadas com o mesmo conjunto e a mesma versão valem juntas.</span>' +
        '<div class="i360-lin"><label>Conjunto <input type="text" id="i360-vconj" list="i360-vlista" maxlength="80" style="width:200px" value="' + E(c.versao ? c.versao.conjunto : '') + '" placeholder="ex.: Centro"></label><datalist id="i360-vlista">' + [...new Map(this._camadas.filter(x => x.versao).map(x => [x.versao.conjunto.toLowerCase(), x.versao.conjunto])).values()].map(x => '<option value="' + E(x) + '">').join('') + '</datalist>' +
        '<label>Versão <input type="text" id="i360-vnome" maxlength="60" style="width:130px" value="' + E(c.versao ? c.versao.versao : '') + '" placeholder="ex.: 2026"></label><label>Data <input type="date" id="i360-vdata" value="' + E((c.versao && c.versao.data_ref) || '') + '"></label><button class="cdt-b" id="i360-vgravar">Gravar a versão</button></div></div>' : '') +
      (g ? '<details class="i360-cx" id="i360-conf"><summary><b>Ligação com uma camada e orientação da câmera</b></summary><div id="i360-conf-c"></div></details>' : '') +
      (g ? '<div class="i360-cx"><b>Enviar imagens 360°</b> <span class="cdt-cinza">— panoramas equiretangulares (largura = 2 × altura) em JPEG, PNG ou WebP, até ' + Math.round(this._cfg.tamanho_max / 1048576) + ' MB cada. ' +
        'A posição vem do GPS gravado na foto; sem GPS, o envio pede o local no mapa.</span>' +
        '<div class="i360-lin"><input type="file" id="i360-arq" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple>' +
        '<label>Direção do centro da imagem (°, opcional) <input type="number" id="i360-adir" min="0" max="360" step="0.1" style="width:80px" title="Graus a partir do norte, no sentido horário. Vazio: usa a do arquivo, se houver."></label>' +
        '<button class="cdt-b cdt-pri" id="i360-env">Enviar</button></div><div id="i360-fila"></div></div>' : '') +
      '<div class="i360-cx"><b>Imagens da camada</b>' + (lista.itens.length ? '<table class="i360-t" id="i360-imgs"><thead><tr><th>Imagem</th><th>Data da foto</th><th>Posição</th><th>Direção</th><th>Tamanho</th><th></th></tr></thead><tbody>' +
        lista.itens.map(i => '<tr data-iid="' + i.id + '"><td><b>' + E(i.nome) + '</b>' + (i.descricao ? '<div class="cdt-cinza">' + E(i.descricao) + '</div>' : '') + '</td><td>' + this._data(i.capturada_em) + '</td>' +
          '<td>' + (i.posicao_origem === 'exif' ? 'GPS da foto' : 'marcada no mapa') + '</td><td>' + (i.direcao_graus == null ? '<span class="cdt-cinza">não informada</span>' : i.direcao_graus.toLocaleString('pt-BR') + '° <span class="cdt-cinza">(' + ({ gpano: 'do arquivo, GPano', exif: 'do arquivo, EXIF', manual: 'informada' })[i.direcao_origem] + ')</span>') + '</td>' +
          '<td>' + i.largura + ' × ' + i.altura + ' · ' + this._tam(i.tamanho) + '</td><td style="white-space:nowrap"><button class="cdt-b" data-iver="' + i.id + '">Ver 360°</button><button class="cdt-b" data-izoom="' + i.id + '" title="Mostrar no mapa">🔍</button>' +
          (g ? '<button class="cdt-b" data-ied="' + i.id + '">Corrigir</button><button class="cdt-b" data-iex="' + i.id + '">Excluir</button>' : '') + '</td></tr><tr class="i360-ed" data-ied-de="' + i.id + '" style="display:none"><td colspan="6"></td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhuma imagem nesta camada.</div>') + (lista.excesso ? '<div class="cdt-aviso">A camada tem mais imagens do que a lista mostra.</div>' : '') + '</div>';
    const q = x => el.querySelector(x), porId = Object.fromEntries(lista.itens.map(i => [i.id, Object.assign({ camada: c }, i)]));
    q('#i360-voltar').onclick = () => this._lista();
    q('#i360-mapa').onchange = () => this.mostrar(id, q('#i360-mapa').checked);
    el.querySelectorAll('[data-iver]').forEach(b => { b.onclick = () => this.abrirImagem(porId[+b.dataset.iver]); });
    el.querySelectorAll('[data-izoom]').forEach(b => { b.onclick = async () => { const i = porId[+b.dataset.izoom]; if (!this._grupos[id]) await this.mostrar(id, true); this._m().setView([i.lat, i.lon], 19); this._ocultar(true); this._voltarBotao(() => this._camada(id)); }; });
    if (!g) return;
    this._avisoPublico(q('#i360-cdados'));
    SalvamentoAutomatico.formulario({ raiz: q('#i360-cdados'), estado: q('#i360-cest'), ler: () => ({ dados: this._lerCampos(q('#i360-cdados')) }),
      salvar: dd => this._req('PUT', '/camada/' + id, dd), aoSalvo: () => { if (this._grupos[id]) this.mostrar(id, true); } });
    q('#i360-vgravar').onclick = async () => {
      const dd = { conjunto: q('#i360-vconj').value, versao: q('#i360-vnome').value, data_ref: q('#i360-vdata').value };
      try { const r = await this._req('PUT', '/camada/' + id + '/versao', dd); await this._camada(id, r.versao ? 'Versão gravada: ' + r.versao.conjunto + ', ' + this._versao(r.versao) + '.' : 'A camada ficou sem versão.'); this._legendaAtualizar(); }
      catch (e) { this._msg(e.message, true); }
    };
    q('#i360-conf').ontoggle = () => { if (q('#i360-conf').open) this._configurar(id, q('#i360-conf-c')); };
    q('#i360-env').onclick = () => this._enviar(id, Array.from(q('#i360-arq').files || []), q('#i360-adir').value);
    q('#i360-cex').onclick = () => {
      const cx = q('#i360-cconf');
      cx.innerHTML = '<div class="i360-lin cdt-aviso">Excluir a camada apaga os arquivos das ' + lista.itens.length + ' imagem(ns). <label>Motivo <input type="text" id="i360-cxmot" maxlength="500" style="width:280px"></label>' +
        '<button class="cdt-b cdt-pri" id="i360-cxok">Excluir a camada</button><button class="cdt-b" id="i360-cxno">Cancelar</button></div>';
      cx.querySelector('#i360-cxno').onclick = () => { cx.innerHTML = ''; };
      cx.querySelector('#i360-cxok').onclick = async () => {
        try { const r = await this._req('DELETE', '/camada/' + id, { motivo: cx.querySelector('#i360-cxmot').value }); this.mostrar(id, false); this._lista('Camada excluída (' + r.imagens_excluidas + ' imagem(ns)).'); }
        catch (e) { this._msg(e.message, true); }
      };
    };
    el.querySelectorAll('[data-iex]').forEach(b => { b.onclick = () => this._excluirImagem(id, porId[+b.dataset.iex], el.querySelector('[data-ied-de="' + b.dataset.iex + '"]')); });
    el.querySelectorAll('[data-ied]').forEach(b => { b.onclick = () => this._corrigir(id, porId[+b.dataset.ied], el.querySelector('[data-ied-de="' + b.dataset.ied + '"]')); });
  },

  async _configurar(id, el, aviso) {
    const E = x => this.esc(x); let r; try { r = await this._req('GET', '/camada/' + id + '/config'); } catch (e) { el.innerHTML = '<div class="cdt-aviso">' + E(e.message) + '</div>'; return; }
    const c = r.config || {}, op = (v, t, a) => '<option value="' + E(v) + '"' + (String(v) === String(a == null ? '' : a) ? ' selected' : '') + '>' + E(t) + '</option>', n = v => (v == null ? '' : String(v).replace('.', ','));
    el.innerHTML = '<div class="i360-lin"><label>Camada do município <select id="i360-kcam">' + op('', 'nenhuma', c.vetorial_id) + r.camadas.map(x => op(x.id, x.nome, c.vetorial_id)).join('') + '</select></label><span id="i360-kcampos" class="i360-lin"></span></div>' +
      '<div class="i360-lin"><label>Correção da direção (°) <input type="text" inputmode="decimal" id="i360-kcor" style="width:70px" value="' + n(c.correcao_graus || 0) + '" title="Somada à direção de todas as fotos da camada, no sentido horário"></label>' +
      '<label>Altura da câmera (m) <input type="text" inputmode="decimal" id="i360-kalt" style="width:70px" value="' + n(c.altura_m) + '" title="Posiciona no chão os marcadores das fotos vizinhas. Vazio: 2,5 m nas terrestres e o horizonte nas aéreas"></label>' +
      '<button class="cdt-b cdt-pri" id="i360-kgravar">Gravar</button><span id="i360-kmsg" class="cdt-cinza">' + E(aviso || '') + (r.ligadas == null ? '' : (aviso ? ' ' : '') + r.ligadas + ' foto(s) ligada(s) a uma feição.') + '</span></div>' +
      '<div class="cdt-nota">O campo do nome da foto guarda o nome do arquivo, com ou sem a pasta e a extensão. Direção: graus a partir do norte, no sentido horário; inclinação e rotação: graus, de -90 a 90. Onde o campo não tem número, vale o que está na foto.</div>';
    const q = s => el.querySelector(s), campos = () => {
      const x = r.camadas.find(k => String(k.id) === q('#i360-kcam').value), a = x && x.id === c.vetorial_id ? c : {}; if (!x) { q('#i360-kcampos').innerHTML = ''; return; }
      q('#i360-kcampos').innerHTML = [['campo_imagem', 'Nome da foto', 'escolha'], ['campo_direcao', 'Direção (heading)', 'nenhum'], ['campo_inclinacao', 'Inclinação (pitch)', 'nenhum'], ['campo_rotacao', 'Rotação (roll)', 'nenhum']].map(([k, t, v]) => '<label>' + t + ' <select data-k="' + k + '">' + op('', v, a[k]) + x.campos.map(y => op(y, y, a[k])).join('') + '</select></label>').join('');
    };
    q('#i360-kcam').onchange = campos; campos();
    q('#i360-kgravar').onclick = async () => {
      const d = { vetorial_id: q('#i360-kcam').value, correcao_graus: q('#i360-kcor').value, altura_m: q('#i360-kalt').value }; el.querySelectorAll('[data-k]').forEach(s => { d[s.dataset.k] = s.value; });
      try { await this._req('PUT', '/camada/' + id + '/config', d); this._semLigacao = new Set(); if (this._grupos[id]) this.mostrar(id, true); await this._configurar(id, el, 'Configuração gravada.'); } catch (e) { const m = q('#i360-kmsg'); m.textContent = e.message; m.style.color = '#b23b00'; }
    };
  },
  _semLigacao: new Set(),          // camadas do município sem fotos ligadas: não se pergunta de novo a cada feição
  /** o botão "Ver 360°" no painel de uma feição, quando há uma foto ligada a ela */
  async naFeicao(el, camada, feicao) {
    const C = this._C(), chave = C && C._ibge + ':' + camada; if (!el || !C || !C._logado() || this._semLigacao.has(chave)) return;
    let r; try { r = await this._req('GET', '/da-feicao?camada=' + camada + '&feicao=' + feicao); } catch (_) { return; }
    if (!r || !r.ligada) { if (r && r.ligada === false) this._semLigacao.add(chave); return; } if (!r.imagem || !el.isConnected) return;
    el.innerHTML = '<div class="cdt-acoes"><button class="cdt-b" data-i360="1" title="' + this.esc(r.imagem.nome) + '">🌐 Ver 360°</button></div>'; el.querySelector('button').onclick = () => this.abrirImagem(r.imagem, { alvo: 'foto ligada à feição nº ' + feicao });
  },

  /** envia os arquivos um por um; os que não têm GPS ficam esperando o local no mapa */
  async _enviar(cam, arquivos, direcao) {
    const fila = document.getElementById('i360-fila'), E = x => this.esc(x);
    if (!arquivos.length) return this._msg('Escolha os arquivos das imagens 360°.', true);
    fila.innerHTML = '<table class="i360-t"><tbody>' + arquivos.map((f, k) => '<tr data-fk="' + k + '"><td>' + E(f.name) + '</td><td>' + this._tam(f.size) + '</td><td data-fst="' + k + '" class="cdt-cinza">na fila</td></tr>').join('') + '</tbody></table>';
    let ok = 0, pend = 0, erro = 0;
    const st = (k, html) => { const c = fila.querySelector('[data-fst="' + k + '"]'); if (c) c.innerHTML = html; };
    const um = async (k, f, extra) => {
      const ext = String(f.name).toLowerCase().split('.').pop();
      if (!this._ext.includes(ext)) { erro++; return st(k, '<span class="i360-err">tipo não aceito: use JPEG, PNG ou WebP</span>'); }
      if (f.size > this._cfg.tamanho_max) { erro++; return st(k, '<span class="i360-err">passa de ' + Math.round(this._cfg.tamanho_max / 1048576) + ' MB</span>'); }
      st(k, 'enviando…');
      const fd = new FormData();
      if (direcao !== '' && direcao != null) fd.append('direcao', direcao);
      if (extra) { fd.append('lon', extra.lon.toFixed(7)); fd.append('lat', extra.lat.toFixed(7)); }
      fd.append('arquivo', f, f.name);
      try {
        const r = await this._req('POST', '/camada/' + cam + '/imagens', null, fd);
        ok++; st(k, '<span class="i360-ok">✓ enviada (' + (r.imagem.posicao_origem === 'exif' ? 'posição do GPS da foto' : 'posição marcada') + (r.imagem.direcao_graus == null ? ', sem direção' : ', direção ' + r.imagem.direcao_graus.toLocaleString('pt-BR') + '°') + ')</span>');
        return true;
      } catch (e) {
        if (e.status === 422 && e.dados && e.dados.sem_posicao) {
          pend++; st(k, '<span class="i360-err">a foto não traz a posição (GPS)</span> <button class="cdt-b" data-fmarcar="' + k + '">Marcar no mapa</button>');
          fila.querySelector('[data-fmarcar="' + k + '"]').onclick = () => this._marcarNoMapa('Clique no local da foto “' + f.name + '”', async p => { pend--; if (await um(k, f, p)) this._resumoEnvio(cam, ok, pend, erro); });
          return false;
        }
        erro++; st(k, '<span class="i360-err">' + E(e.message) + '</span>'); return false;
      }
    };
    for (let k = 0; k < arquivos.length; k++) await um(k, arquivos[k]);
    this._resumoEnvio(cam, ok, pend, erro);
  },
  _resumoEnvio(cam, ok, pend, erro) {
    this._msg(ok + ' imagem(ns) enviada(s)' + (pend ? '; ' + pend + ' esperando o local no mapa' : '') + (erro ? '; ' + erro + ' com erro' : '') + '.', !!erro);
    if (this._grupos[cam]) this.mostrar(cam, true);
    if (!pend) setTimeout(() => { if (document.getElementById('i360-fila')) this._camada(cam, document.getElementById('i360-msg').textContent); }, 1200);
  },

  _corrigir(cam, i, linha) {
    const td = linha.firstElementChild, E = x => this.esc(x);
    if (linha.style.display === '') { linha.style.display = 'none'; td.innerHTML = ''; return this._camada(cam, this._ultimo || ''); }
    linha.style.display = '';
    td.innerHTML = '<div class="i360-lin" data-iform><label>Nome <input type="text" data-inome maxlength="120" style="width:220px" value="' + E(i.nome) + '"></label>' +
      '<label>Direção do centro (°) <input type="number" data-idir min="0" max="360" step="0.1" style="width:80px" value="' + (p => (p == null ? '' : p))(i.direcao_propria !== undefined ? i.direcao_propria : i.direcao_graus) + '"></label>' +
      '<label>Descrição <input type="text" data-idesc maxlength="300" style="width:260px" value="' + E(i.descricao || '') + '"></label></div>' +
      '<div class="i360-lin"><button class="cdt-b" data-imover>Mudar a posição no mapa</button><span class="cdt-cinza" data-iest></span></div>';
    const f = td.querySelector('[data-iform]');
    SalvamentoAutomatico.formulario({ raiz: f, estado: td.querySelector('[data-iest]'),
      ler: () => ({ dados: { nome: f.querySelector('[data-inome]').value, direcao: f.querySelector('[data-idir]').value, descricao: f.querySelector('[data-idesc]').value } }),
      salvar: dd => this._req('PUT', '/imagem/' + i.id, dd), aoSalvo: () => { this._ultimo = 'Imagem corrigida.'; if (this._grupos[cam]) this.mostrar(cam, true); } });
    td.querySelector('[data-imover]').onclick = () => this._marcarNoMapa('Clique na nova posição de “' + i.nome + '”', async p => {
      try { await this._req('PUT', '/imagem/' + i.id, { lon: Number(p.lon.toFixed(7)), lat: Number(p.lat.toFixed(7)) }); if (this._grupos[cam]) this.mostrar(cam, true); this._camada(cam, 'Posição corrigida.'); }
      catch (e) { this._msg(e.message, true); }
    });
  },
  _excluirImagem(cam, i, linha) {
    const td = linha.firstElementChild;
    linha.style.display = '';
    td.innerHTML = '<div class="i360-lin cdt-aviso">Excluir “' + this.esc(i.nome) + '”: o arquivo é apagado e o registro fica, com quem excluiu e o motivo. <label>Motivo <input type="text" data-xmot maxlength="500" style="width:260px"></label>' +
      '<button class="cdt-b cdt-pri" data-xok>Excluir</button><button class="cdt-b" data-xno>Cancelar</button></div>';
    td.querySelector('[data-xno]').onclick = () => { linha.style.display = 'none'; td.innerHTML = ''; };
    td.querySelector('[data-xok]').onclick = async () => {
      try { await this._req('DELETE', '/imagem/' + i.id, { motivo: td.querySelector('[data-xmot]').value }); if (this._grupos[cam]) this.mostrar(cam, true); this._camada(cam, 'Imagem excluída.'); }
      catch (e) { this._msg(e.message, true); }
    };
  },

  /* ── escolher um ponto no mapa ─────────────────────────────────────────── */
  _marcarNoMapa(texto, aoEscolher) {
    const m = this._m(), C = this._C(); if (!m) return;
    this._fimClique(); this._ocultar(true);
    const b = document.createElement('div'); b.id = 'i360-barra';
    b.innerHTML = '<span id="i360-bmsg">' + this.esc(texto) + '</span><button class="cdt-b" id="i360-bfim">Cancelar</button>';
    document.body.appendChild(b);
    const sair = () => { this._fimClique(); this._ocultar(false); };
    b.querySelector('#i360-bfim').onclick = sair;
    C._captura = true; m.getContainer().style.cursor = 'crosshair';
    this._onClique = e => { sair(); setTimeout(() => m.closePopup(), 0); aoEscolher({ lon: e.latlng.lng, lat: e.latlng.lat }); };
    m.once('click', this._onClique);
  },
  _fimClique() {
    const m = this._m(), C = this._C();
    if (this._onClique && m) { m.off('click', this._onClique); m.getContainer().style.cursor = ''; }
    if (this._onClique && C) C._captura = null;
    this._onClique = null;
    ['i360-barra', 'i360-vbarra'].forEach(x => { const b = document.getElementById(x); if (b) b.remove(); });
  },
  _voltarBotao(fn) {
    const b = document.createElement('div'); b.id = 'i360-vbarra'; b.className = 'i360-flut';
    b.innerHTML = '<span>Imagens 360° no mapa</span><button class="cdt-b" id="i360-volta">Voltar à lista</button>';
    document.body.appendChild(b);
    b.querySelector('#i360-volta').onclick = () => { b.remove(); this._ocultar(false); fn(); };
  },

  /* ── camada no mapa ────────────────────────────────────────────────────── */
  async mostrar(cam, ligar) {
    const m = this._m(); if (!m) return;
    if (this._grupos[cam]) { this._grupos[cam].remove(); delete this._grupos[cam]; }
    if (ligar) {
      if (!this._pane) { this._pane = m.createPane('i360Pane'); this._pane.style.zIndex = 625; }
      const c = this._camadas.find(x => x.id === cam);
      let lista; try { lista = await this._req('GET', '/camada/' + cam + '/imagens'); } catch (e) { this._C()._status('Imagens 360°: ' + e.message, true); return this._legendaAtualizar(); }
      if (this._grupos[cam]) this._grupos[cam].remove();
      const g = L.layerGroup(), cor = this.CORES[c ? c.tipo : 'terrestre'];
      lista.itens.forEach(i => {
        const mk = L.circleMarker([i.lat, i.lon], { pane: 'i360Pane', radius: 7, color: '#ffffff', weight: 2, fillColor: cor, fillOpacity: 1 });
        mk.bindTooltip(this.esc(i.nome) + '<br>' + this.esc(c ? c.nome : '') + (i.capturada_em ? ' · ' + this._data(i.capturada_em) : ''));
        mk.on('click', ev => { if (this._C()._captura) return; L.DomEvent.stop(ev); this.abrirImagem(Object.assign({ camada: c }, i)); });
        mk._i360 = i.id; g.addLayer(mk);
      });
      g.addTo(m); this._grupos[cam] = g;
    }
    this._legendaAtualizar();
  },
  _legendaAtualizar() {
    const m = this._m(), ids = Object.keys(this._grupos).map(Number);
    if (this._legenda) { this._legenda.remove(); this._legenda = null; }
    if (!m || !ids.length) return;
    const E = x => this.esc(x);
    this._legenda = L.control({ position: 'bottomright' });
    this._legenda.onAdd = () => {
      const d = L.DomUtil.create('div', 'i360-legenda');
      d.innerHTML = '<b>Imagens 360°</b><br>' + ids.map(id => { const c = this._camadas.find(x => x.id === id); return c ? '<i class="i360-cor" style="background:' + this.CORES[c.tipo] + '"></i>' + E(c.nome) + ' (' + this._grupos[id].getLayers().length + ')' : ''; }).join('<br>') +
        '<br><span style="color:#556">clique num ponto para ver</span>';
      // conjunto com mais de uma versão: trocar a versão liga as camadas dela e desliga as das outras
      const chave = x => x.toLowerCase(), conj = new Map(); this._camadas.filter(c => c.versao).forEach(c => { const k = chave(c.versao.conjunto); if (!conj.has(k)) conj.set(k, []); conj.get(k).push(c); });
      conj.forEach(cs => {
        const vs = new Map(); cs.forEach(c => { const k = chave(c.versao.versao), v = vs.get(k); if (!v || (!v.data_ref && c.versao.data_ref)) vs.set(k, c.versao); }); const on = cs.find(c => ids.includes(c.id)); if (vs.size < 2 || !on) return;
        const l = L.DomUtil.create('label', '', d), s = document.createElement('select'); l.style.cssText = 'display:block;margin-top:3px'; l.append(cs[0].versao.conjunto + ': ', s);
        vs.forEach((v, k) => { const o = document.createElement('option'); o.value = k; o.textContent = this._versao(v); o.selected = k === chave(on.versao.versao); s.appendChild(o); });
        s.onchange = async () => { for (const c of cs) await this.mostrar(c.id, chave(c.versao.versao) === s.value); };
      });
      L.DomEvent.disableClickPropagation(d); return d;
    };
    this._legenda.addTo(m);
  },

  /* ── visualizador e melhor foto ────────────────────────────────────────── */
  abrirImagem(img, extra) {
    extra = extra || {};
    return Visualizador360.abrir({ imagem: img, yaw: extra.yaw, alvo: extra.alvo, vizinhas: () => this._req('GET', '/imagem/' + img.id + '/vizinhas'), ir: (i, e) => this.abrirImagem(i, e), link: baixar => this._req('GET', '/imagem/' + img.id + '/link' + (baixar ? '?baixar=1' : '')) });
  },
  /** abre a melhor foto para o ponto (a mais próxima no raio da camada), olhando para ele quando a direção da foto é conhecida */
  async melhorNoPonto(lat, lon, rotulo) {
    const C = this._C();
    if (!(await this._carregar())) return null;
    let r;
    try { r = await this._req('GET', '/melhor?lon=' + Number(lon).toFixed(7) + '&lat=' + Number(lat).toFixed(7)); }
    catch (e) { C._status('Imagens 360°: ' + e.message, true); return null; }
    if (!r.imagem) { C._status('Nenhuma imagem 360° perto ' + (rotulo || 'deste ponto') + ' (dentro do raio de busca de cada camada).', true); return r; }
    const d = r.distancia_m.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    const alvo = r.azimute_graus == null ? 'foto a menos de 1 m ' + (rotulo || 'do ponto') : 'foto a ' + d + ' m ' + (rotulo || 'do ponto') + (r.yaw == null ? ' (a direção da foto não está informada: a vista abre no centro da imagem)' : ', vista voltada para ele');
    C._status('Imagem 360° mais próxima: ' + r.imagem.nome + ' (' + d + ' m).');
    this.abrirImagem(r.imagem, { yaw: r.yaw, alvo });
    return r;
  },
  /** botão do mapa: o próximo clique no mapa abre a melhor foto 360° para aquele ponto */
  noMapa() {
    const m = this._m(), C = this._C(); if (!m) return;
    const bt = document.getElementById('wg-360');
    if (this._noMapaOn) { m.off('click', this._noMapaOn); this._noMapaOn = null; C._captura = null; m.getContainer().style.cursor = ''; if (bt) bt.classList.remove('on'); return; }
    m.getContainer().style.cursor = 'crosshair'; if (bt) bt.classList.add('on');
    C._captura = true;
    C._status('Clique no ponto do mapa: abre a imagem 360° mais próxima, olhando para ele.');
    this._noMapaOn = e => { m.off('click', this._noMapaOn); this._noMapaOn = null; C._captura = null; m.getContainer().style.cursor = ''; if (bt) bt.classList.remove('on'); setTimeout(() => m.closePopup(), 0); this.melhorNoPonto(e.latlng.lat, e.latlng.lng, 'do ponto clicado'); };
    m.on('click', this._noMapaOn);
  },
};

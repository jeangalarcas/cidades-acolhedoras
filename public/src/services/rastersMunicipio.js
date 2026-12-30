/**
 * SGA — Imagens TIFF georreferenciadas do município: envio em partes (F066: Luiziana nº 145 a 148) e processamento (F067: nº 149 a 152)
 * (public/src/services/rastersMunicipio.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Janela do administrador, aberta em “Camadas e estilos”. O arquivo é lido em partes neste computador: o cabeçalho diz se ele é georreferenciado, e o
 * SHA-256 de cada parte diz ao servidor se ele já foi enviado, inteiro ou pela metade. Só as partes que faltam são enviadas. Se a conexão cair, cada
 * parte é tentada de novo; se a página for fechada, basta escolher o mesmo arquivo para continuar. Servidor: /api/rasters (server/routes/rasters.js).
 * Depois do envio, a imagem espera aprovação; aprovada, o servidor a converte em COG, reprojeta e gera os tiles WebP, e a janela mostra situação, etapa e
 * percentual. Pronta, ela entra no mapa como camada base do município (camadasBase.js), com o endereço dos tiles.
 * Modelo de elevação (F068: nº 153 e 154): na aprovação de um TIFF de uma banda, a pessoa diz se ele é imagem, MDT ou MDS. O modelo vira COG de altitudes
 * e tiles PNG em Terrain-RGB; publicado, aparece nas ferramentas de cota e perfil (relevoMapa.js) e no relevo do mapa 3D (relevo3d.js).
 */
const RastersMunicipio = {
  ESPERAS: [1000, 3000, 9000],          // ms antes de cada nova tentativa de uma parte
  ETAPAS: { baixando: 'Lendo a imagem enviada', convertendo: 'Convertendo para COG e reprojetando', tiles: 'Gerando os tiles WebP', guardando: 'Guardando o resultado' },
  INTERVALO: 2000,                      // ms entre as consultas do andamento, com a janela aberta
  _vez: 0,                              // só a consulta mais nova redesenha a janela: uma resposta atrasada não traz de volta dados antigos
  TIPOS: { MDT: 'MDT — modelo digital de terreno', MDS: 'MDS — modelo digital de superfície' },
  _esc: {},                             // por arquivo, o que a pessoa já escolheu na aprovação: a coluna é redesenhada a cada consulta
  _cfg: null, _env: null,               // _env: o envio em andamento { arquivo, nome, etapa, feito, total, parado, erro, segue, id, esperado }

  _C() { return window.CadastroMapa; },
  esc(x) { return CamadasMapa.esc(x); },
  mb(n) { return (n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB'; },
  async _req(metodo, caminho, corpo, ibge) {
    const C = this._C(), bin = corpo instanceof Blob; let r;
    try {
      r = await fetch(C._API + '/api/rasters/' + (ibge || CamadasBase._ibge()) + caminho, { method: metodo, body: corpo && !bin ? JSON.stringify(corpo) : corpo,
        headers: Object.assign(corpo ? { 'Content-Type': bin ? 'application/octet-stream' : 'application/json' } : {}, C._cab()) });
    } catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { denovo: true }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error((j && j.erro) || 'erro ' + r.status), { denovo: r.status >= 500 || r.status === 422, dados: j });
    return j;
  },

  /* ── o arquivo neste computador ─────────────────────────────────────── */
  /** o cabeçalho do TIFF: tamanho, bandas e referência; erro quando ele não é georreferenciado */
  async lerInfo(arquivo) {
    await CamadasBase._script(CamadasBase.GEOTIFF_JS, 'GeoTIFF');
    let im; try { im = await (await GeoTIFF.fromBlob(arquivo)).getImage(0); } catch (_) { throw new Error('o arquivo não é um TIFF legível'); }
    const fd = im.fileDirectory, gk = im.getGeoKeys() || {};
    if (!(fd.ModelTiepoint && fd.ModelPixelScale) && !fd.ModelTransformation) throw new Error('o TIFF não é georreferenciado: ele não diz a posição da imagem no terreno');
    const epsg = gk.ProjectedCSTypeGeoKey || gk.GeographicTypeGeoKey;
    return { largura: im.getWidth(), altura: im.getHeight(), bandas: im.getSamplesPerPixel(), bits: im.getBitsPerSample(), epsg: epsg >= 1024 && epsg <= 32766 ? epsg : null };
  },
  async _sha(blob) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join(''); },

  /* ── envio ──────────────────────────────────────────────────────────── */
  /** esperado: o id do envio que a pessoa mandou continuar; sem ele, vale o que o conteúdo do arquivo disser */
  async enviar(arquivo, esperado) {
    const P = this._cfg.parte_bytes, ibge = CamadasBase._ibge(), n = Math.ceil(arquivo.size / P), parte = i => arquivo.slice(i * P, (i + 1) * P);
    const E = this._env = { arquivo, nome: arquivo.name, etapa: 'Lendo o cabeçalho', feito: 0, total: 0, id: null, esperado };
    const sair = e => { e.preventDefault(); }; window.addEventListener('beforeunload', sair);
    try {
      this._andar();
      const info = await this.lerInfo(arquivo), partes = [];
      E.etapa = 'Conferindo o arquivo'; E.total = n;
      for (let i = 0; i < n; i++) { if (E.parado) return; partes.push(await this._sha(parte(i))); E.feito = i + 1; this._andar(); }
      E.etapa = 'Consultando o servidor'; E.total = 0; this._andar();
      const pedido = { nome: arquivo.name, tamanho: arquivo.size, partes, info };
      const { raster: ja } = await this._req('POST', '/verificar', pedido, ibge);
      if (esperado && (!ja || ja.id !== esperado)) throw new Error('este não é o arquivo desse envio; escolha o mesmo arquivo para continuar');
      const r = await this._req('POST', '', pedido, ibge); E.id = r.id;
      const { faltam } = await this._req('GET', '/raster/' + r.id + '/partes', null, ibge);
      E.etapa = 'Enviando'; E.total = n; E.feito = n - faltam.length;
      for (const k of faltam) {
        this._andar();
        for (let t = 0; ; t++) {
          if (E.parado) return;
          try { await this._req('PUT', '/raster/' + r.id + '/parte/' + k, parte(k - 1), ibge); break; }
          catch (e) {
            if (!e.denovo || t === this.ESPERAS.length) throw e;
            E.etapa = 'Tentando de novo (' + e.message + ')'; this._andar(); await new Promise(ok => setTimeout(ok, this.ESPERAS[t])); E.etapa = 'Enviando';
          }
        }
        E.feito++;
      }
      E.fim = true;
    } catch (e) { E.erro = e.message; E.segue = !!E.id || !!e.denovo; }          // com o envio já começado, ou sem conexão, dá para continuar com o mesmo arquivo
    finally {
      window.removeEventListener('beforeunload', sair);
      if (E.erro) E.parado = true; else E.segue = true;
      if (this._env === E) await this.atualizar();
    }
  },
  _andar() {
    const E = this._env, el = document.getElementById('ras-env'); if (!el || !E) return;
    const x = this.esc(E.nome), pct = E.total ? Math.floor(100 * E.feito / E.total) : 0, conta = E.total ? E.feito + ' de ' + E.total + ' partes (' + pct + '%)' : '';
    el.innerHTML = E.fim ? '<div class="ras-ok">“' + x + '” enviado: ' + conta + '.</div>'
      : '<div><b>' + x + '</b> · ' + (E.parado ? (E.erro ? '<span class="ras-erro">Envio parado: ' + this.esc(E.erro) + '.</span>' : E.segue ? 'Envio pausado.' : 'Pausando…') : this.esc(E.etapa) + '…') + ' ' + conta + '</div>' +
        (E.total ? '<progress max="' + E.total + '" value="' + E.feito + '"></progress>' : '') +
        (E.parado ? (E.segue ? '<button class="cdt-b" id="ras-seguir">Continuar</button>' : '') : '<button class="cdt-b" id="ras-pausar">Pausar</button>');
    const p = el.querySelector('#ras-pausar'), s = el.querySelector('#ras-seguir');
    if (p) p.onclick = () => { E.parado = true; p.disabled = true; p.textContent = 'Pausando…'; };          // a parte que já está a caminho termina antes
    if (s) s.onclick = () => this.enviar(E.arquivo, E.id || E.esperado);
  },

  /* ── processamento ──────────────────────────────────────────────────── */
  _data(v) { return new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); },
  /** o endereço dos tiles, no padrão XYZ, no formato pedido */
  _endereco(p, formato) { return new URL(this._C()._API + '/api/rasters/tile/', location.href).href + p.chave + '/{z}/{x}/{y}.' + formato; },
  _noMapa(p) { return CamadasBase._lista.some(c => String(c.url).includes('/api/rasters/tile/' + p.chave + '/')); },
  /** os campos do modelo de elevação; imagem: oferece também a opção de o arquivo ser uma imagem */
  _campos(r, d, imagem) {
    const E = x => this.esc(x), op = (v, t) => '<option value="' + v + '"' + ((d.tipo || '') === v ? ' selected' : '') + '>' + t + '</option>', el = d.tipo && d.tipo !== 'imagem';
    return '<label>' + (imagem ? 'O arquivo é ' : 'Tipo ') + '<select data-campo="tipo" data-r="' + r.id + '">' + (imagem ? op('', 'escolha…') + op('imagem', 'uma imagem') : '') + Object.keys(this.TIPOS).map(t => op(t, this.TIPOS[t])).join('') + '</select></label>' +
      '<div data-elev="' + r.id + '"' + (el ? '' : ' hidden') + '><label>Fonte <input data-campo="fonte" data-r="' + r.id + '" maxlength="200" placeholder="quem fez e quando" value="' + E(d.fonte || '') + '"></label><br><label>Datum vertical <input data-campo="datum_vertical" data-r="' + r.id + '" maxlength="80" value="' + E(d.datum_vertical || '') + '"></label></div>';
  },
  /** a escolha da aprovação; a de uma tentativa que falhou volta preenchida */
  _escolha(r) { return this._esc[r.id] || (this._esc[r.id] = r.elevacao ? { tipo: r.elevacao.tipo, fonte: r.elevacao.fonte, datum_vertical: r.elevacao.datum_vertical } : { tipo: r.bandas === 1 && r.bits > 8 ? '' : 'imagem' }); },
  /** a situação do processamento de uma imagem, com o que dá para fazer nela */
  _processo(r) {
    const p = r.processo, b = (acao, t) => '<button class="cdt-b" data-acao="' + acao + '" data-r="' + r.id + '">' + t + '</button>';
    if (r.estado !== 'completo') return '—';
    const campos = r.bandas === 1 && (!p || p.estado === 'falha') ? this._campos(r, this._escolha(r), true) : '';
    if (!p) return 'espera aprovação<br>' + (this._cfg.processa ? campos + b('aprovar', 'Aprovar') : '<span class="cdt-cinza">o processamento não está instalado neste servidor</span>');
    if (p.estado === 'fila') return 'na fila';
    if (p.estado === 'processando') return this.esc(this.ETAPAS[p.etapa] || p.etapa) + ' · ' + p.percentual + '%<progress max="100" value="' + p.percentual + '"></progress>';
    if (p.estado === 'falha') return '<span class="ras-erro">falhou: ' + this.esc(p.erro) + '</span><br>' + campos + b('aprovar', 'Tentar de novo');
    if (r.elevacao) return this._modelo(r, p, b);
    return 'concluído em ' + this._data(p.terminado_em) + '<br><span class="cdt-cinza">' + p.tiles.toLocaleString('pt-BR') + ' tiles, até o zoom ' + p.zoom_max + '</span><br>' + (this._noMapa(p) ? '✓ nas camadas base' : b('mapa', 'Pôr no mapa')) + ' ' + b('cog', '⬇ COG (' + this.mb(p.cog_bytes) + ')') +
      '<details><summary>Endereço para outros programas</summary><span class="cdt-cinza">XYZ, blocos de 256 × 256, em PNG ou JPEG. Quem tem o endereço vê a imagem.</span>' + ['png', 'jpg'].map(f => '<input readonly aria-label="Endereço em ' + f.toUpperCase() + '" onfocus="this.select()" style="width:100%" value="' + this.esc(this._endereco(p, f)) + '">').join('') + '</details>';
  },
  /** a coluna de um modelo de elevação pronto */
  _modelo(r, p, b) {
    const e = r.elevacao, n = v => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }), E = x => this.esc(x);
    return 'concluído em ' + this._data(p.terminado_em) + '<br>' + E(e.tipo) + ', altitudes de ' + n(e.minimo) + ' a ' + n(e.maximo) + ' m<br><span class="cdt-cinza">' + p.tiles.toLocaleString('pt-BR') + ' tiles Terrain-RGB, até o zoom ' + p.zoom_max + '</span><br>' +
      (e.publicado ? '✓ publicado ' + b('recolher', 'Tirar do ar') : b('publicar', 'Publicar')) + ' ' + b('cog', '⬇ COG (' + this.mb(p.cog_bytes) + ')') +
      '<details><summary>Dados do modelo</summary>' + this._campos(r, this._esc[r.id] || e, false) + b('dados', 'Gravar') + '</details>' +
      '<details><summary>Endereço para outros programas</summary><span class="cdt-cinza">XYZ, blocos PNG de 256 × 256 em Terrain-RGB (codificação “mapbox”). Quem tem o endereço lê o modelo, enquanto ele estiver publicado.</span><input readonly aria-label="Endereço dos blocos de elevação" onfocus="this.select()" style="width:100%" value="' + E(this._endereco(p, 'png')) + '"></details>';
  },
  /** com a janela aberta e alguma imagem na fila ou em processamento, consulta o servidor e redesenha só a coluna do processamento */
  _vigiar() {
    clearTimeout(this._relogio);
    const anda = () => this._cfg.itens.some(r => r.processo && /^(fila|processando)$/.test(r.processo.estado));
    if (!document.getElementById('ras-lista') || !anda()) return;
    this._relogio = setTimeout(async () => {
      const vez = this._vez; let c; try { c = await this._req('GET', ''); } catch (_) { return this._vigiar(); }          // sem resposta: tenta na próxima vez
      if (vez !== this._vez) return; this._cfg = c;
      if (!anda()) return this.atualizar();
      this._cfg.itens.forEach(r => { const td = document.querySelector('#ras-lista [data-proc="' + r.id + '"]'); if (td && !td.contains(document.activeElement)) td.innerHTML = this._processo(r); });          // quem está digitando não perde o campo
      this._vigiar();
    }, this.INTERVALO);
  },
  async _acao(acao, r) {
    const nome = r.nome.replace(/\.tif$/, '');
    try {
      if (acao === 'aprovar') {
        const d = r.bandas === 1 ? this._escolha(r) : { tipo: 'imagem' }; if (!d.tipo) return this._msg('Diga o que é “' + r.nome + '”: imagem, MDT ou MDS.', true);
        await this._req('POST', '/raster/' + r.id + '/processar', d.tipo === 'imagem' ? null : { elevacao: d }); delete this._esc[r.id]; return this.atualizar();
      }
      if (acao === 'publicar' || acao === 'recolher' || acao === 'dados') {
        await this._req('PUT', '/raster/' + r.id + '/elevacao', Object.assign({}, r.elevacao, acao === 'dados' ? this._esc[r.id] : null, acao === 'dados' ? null : { publicado: acao === 'publicar' }));
        if (acao === 'dados') delete this._esc[r.id]; if (window.RelevoMapa) RelevoMapa._mods = null;          // as ferramentas de cota e o 3D leem a lista de novo
        return this.atualizar({ publicar: '“' + nome + '” publicado: aparece em “Cota”, “Perfil” e no relevo do mapa 3D.', recolher: '“' + nome + '” saiu do ar.', dados: 'Dados de “' + nome + '” gravados.' }[acao]);
      }
      if (acao === 'mapa') {
        const p = r.processo;
        const c = await CamadasBase._req('POST', '', { nome: nome.slice(0, 80), tipo: 'xyz', url: this._endereco(p, 'webp'), oeste: p.oeste, sul: p.sul, leste: p.leste, norte: p.norte, zoom_max: 24, zoom_nativo_max: p.zoom_max });
        await CamadasBase.carregar(); return this.atualizar('“' + c.nome + '” está em “Imagens e mapas do município”, no grupo “' + c.grupo + '”.');
      }
      this._msg('Baixando o COG de “' + r.nome + '”…');
      const x = await fetch(this._C()._API + '/api/rasters/' + CamadasBase._ibge() + '/raster/' + r.id + '/cog', { headers: this._C()._cab() }); if (!x.ok) throw new Error((await x.json()).erro);
      const u = URL.createObjectURL(await x.blob()), a = document.createElement('a'); a.href = u; a.download = nome + ' COG.tif'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
      this._msg('COG de “' + r.nome + '” baixado.');
    } catch (e) { this._msg('Não foi possível ' + { aprovar: 'aprovar', mapa: 'pôr no mapa', cog: 'baixar o COG', publicar: 'publicar', recolher: 'tirar do ar', dados: 'gravar os dados' }[acao] + ': ' + e.message, true); }
  },

  /* ── janela ─────────────────────────────────────────────────────────── */
  async abrir() {
    let d = document.getElementById('ras-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'ras-modal'; d.className = 'cdt-modal';
    d.innerHTML = '<style>#ras-modal progress{width:100%;height:14px}#ras-modal .ras-erro{color:#b23b00}#ras-modal .ras-ok{color:#1f6f43}#ras-env{margin:8px 0}#ras-lista{border-collapse:collapse;width:100%;font-size:12px}#ras-lista th{background:#f3f5f4;text-align:left;padding:4px 6px}#ras-lista td{padding:4px 6px;border-bottom:1px solid #eee;vertical-align:top}</style>' +
      '<div class="cdt-jan"><div class="cdt-barra"><b>Imagens TIFF do município</b><span style="flex:1"></span><button class="cdt-b" id="ras-fechar">Fechar</button></div><div class="cdt-folha" id="ras-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    document.body.appendChild(d);
    d.querySelector('#ras-fechar').onclick = () => d.remove();          // o envio segue com a janela fechada
    await this.atualizar();
  },
  async atualizar(aviso) {
    const folha = document.getElementById('ras-folha'), E = x => this.esc(x); if (!folha) return;
    const vez = ++this._vez; let c; try { c = await this._req('GET', ''); } catch (e) { if (vez !== this._vez) return; folha.innerHTML = '<div class="cdt-aviso">Não foi possível abrir: ' + E(e.message) + '.</div>'; return; }
    if (vez !== this._vez) return; this._cfg = c;
    const ativo = this._env && !this._env.parado && !this._env.fim, data = this._data;
    folha.innerHTML = '<div class="cdt-nota">Envie a ortofoto, outra imagem ou um modelo de elevação (MDT ou MDS) em TIFF georreferenciado (GeoTIFF). O arquivo vai em partes de ' + this.mb(c.parte_bytes) + ': se a conexão cair ou a página for fechada, escolha o mesmo arquivo e o envio continua de onde parou. Depois de aprovada, a imagem é convertida para o mapa no servidor, mesmo com esta janela fechada. ' +
      'Espaço usado: ' + this.mb(c.usado_bytes) + ' de ' + this.mb(c.limite_bytes) + ', somando todos os municípios.</div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="ras-novo"' + (ativo ? ' disabled' : '') + '>⬆ Enviar TIFF</button></div><div id="ras-env" role="status"></div><div id="ras-msg"></div>' +
      (c.itens.length ? '<div style="overflow-x:auto"><table id="ras-lista"><thead><tr><th>Arquivo</th><th>Tamanho</th><th>Imagem</th><th>Referência</th><th>Envio</th><th>Processamento</th><th>Enviado por</th><th></th></tr></thead><tbody>' + c.itens.map(r => '<tr data-id="' + r.id + '"><td><b>' + E(r.nome) + '</b></td><td>' + this.mb(r.tamanho) + '</td><td>' +
        r.largura.toLocaleString('pt-BR') + ' × ' + r.altura.toLocaleString('pt-BR') + ' · ' + r.bandas + (r.bandas === 1 ? ' banda' : ' bandas') + ' de ' + r.bits + ' bits</td><td>' + (r.epsg ? 'EPSG:' + r.epsg : 'código não informado') + '</td><td>' +
        (r.estado === 'completo' ? 'enviado em ' + data(r.concluido_em) : r.enviadas + ' de ' + r.n_partes + ' partes') + '</td><td data-proc="' + r.id + '">' + this._processo(r) + '</td><td>' + E(r.criado_por_email || '') + '<br><span class="cdt-cinza">' + data(r.criado_em) + '</span></td><td style="white-space:nowrap">' +
        (ativo ? '' : (r.estado === 'completo' ? '' : '<button class="cdt-b" data-cont="' + r.id + '">Continuar</button> ') + '<button class="cdt-b" data-exc="' + r.id + '">Excluir</button>') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="cdt-nota" id="ras-vazio">Nenhuma imagem enviada.</div>');
    this._msg(aviso || ''); this._andar(); this._vigiar();
    const lista = folha.querySelector('#ras-lista'); if (lista) lista.onclick = e => { const b = e.target.closest('[data-acao]'); if (b) { b.disabled = true; this._acao(b.dataset.acao, this._cfg.itens.find(r => r.id === +b.dataset.r)).finally(() => { b.disabled = false; }); } };
    if (lista) lista.oninput = e => {
      const c = e.target, id = c.dataset.r; if (!c.dataset.campo) return;
      const r = this._cfg.itens.find(x => x.id === +id), d = this._esc[id] || (this._esc[id] = Object.assign({}, r.elevacao)); d[c.dataset.campo] = c.value;
      const el = lista.querySelector('[data-elev="' + id + '"]'); if (c.dataset.campo === 'tipo') el.hidden = !(c.value && c.value !== 'imagem');
    };
    const escolher = id => { const i = document.createElement('input'); i.type = 'file'; i.id = 'ras-file'; i.accept = '.tif,.tiff,image/tiff'; i.hidden = true; folha.appendChild(i);
      i.onchange = () => { const f = i.files[0]; i.remove(); if (f) { this.enviar(f, id); this.atualizar(); } }; i.click(); };
    folha.querySelector('#ras-novo').onclick = () => escolher();
    folha.querySelectorAll('[data-cont]').forEach(b => { b.onclick = () => escolher(+b.dataset.cont); });
    folha.querySelectorAll('[data-exc]').forEach(b => { b.onclick = () => this.excluir(c.itens.find(r => r.id === +b.dataset.exc)); });
  },
  _msg(t, erro) { const m = document.getElementById('ras-msg'); if (m) { m.textContent = t; m.className = erro ? 'ras-erro' : 'ras-ok'; } },
  async excluir(r) {
    const motivo = window.prompt('Excluir “' + r.nome + '”: o arquivo é apagado e não volta. Motivo da exclusão:'); if (motivo === null) return;
    try { await this._req('DELETE', '/raster/' + r.id, { motivo }); } catch (e) { return this._msg('Não foi possível excluir: ' + e.message, true); }
    if (this._env && this._env.id === r.id) this._env = null;
    if (r.processo && this._noMapa(r.processo)) await CamadasBase.carregar();
    this.atualizar('“' + r.nome + '” excluído.');
  },
};
window.RastersMunicipio = RastersMunicipio;

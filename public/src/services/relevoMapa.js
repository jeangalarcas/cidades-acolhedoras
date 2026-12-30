/* SGA — cota do terreno, desnível e perfil altimétrico
 *
 * MODELOS DE ELEVAÇÃO
 *   • Modelo global (sempre disponível): Terrain Tiles (Mapzen, dados abertos hospedados na AWS), formato "terrarium":
 *     altitude em metros = (vermelho × 256 + verde + azul ÷ 256) − 32768. No Brasil a origem é o SRTM, com cerca de
 *     30 m entre pontos (dados cortesia do U.S. Geological Survey). Serve para leitura geral do relevo e NÃO
 *     substitui levantamento topográfico. Lido no zoom 12 dos blocos.
 *   • Modelos do município (MDT e MDS), cadastrados pelo administrador em "Modelos de elevação" (rotas /api/relevo):
 *     arquivo GeoTIFF por endereço https, lido por partes com a biblioteca geotiff.js 2.1.3 (licença MIT, carregada
 *     do unpkg só quando um arquivo é usado), ou serviço de blocos PNG {z}/{x}/{y} (codificação terrarium ou mapbox).
 *   • Modelos guardados no SGA (F068: Luiziana nº 153 e 154): TIFF enviado em “Imagens TIFF do município”, processado e publicado
 *     (rastersMunicipio.js). Chegam na mesma lista, com interno: true; as cotas são lidas do COG guardado, por partes.
 *   • Arquivo GeoTIFF do computador do usuário: vale só na sessão, não é enviado a lugar nenhum.
 * GeoTIFF aceito: uma banda de altitudes em metros, sem rotação, em graus (EPSG:4674 ou 4326) ou em UTM sul
 * SIRGAS 2000 (EPSG:31978 a 31985) ou WGS 84 (EPSG:32718 a 32725). O usuário escolhe o modelo no painel.
 * Toda leitura é feita no navegador, com interpolação bilinear entre os quatro pontos vizinhos.
 *
 *   • Cota e desnível: 1º clique = cota do ponto; 2º clique = desnível, distância horizontal e inclinação.
 *   • Perfil: cliques marcam o trajeto, duplo clique conclui; gráfico com a posição sincronizada com o mapa,
 *     estatísticas, tabela e CSV.
 */
const RelevoMapa = {
  Z: 12,
  URL: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  FONTE: 'Terrain Tiles (Mapzen, dados abertos na AWS); SRTM, cortesia do U.S. Geological Survey',
  GEOTIFF_JS: 'https://unpkg.com/geotiff@2.1.3/dist-browser/geotiff.js',
  PROJ4_JS: 'https://unpkg.com/proj4@2.15.0/dist/proj4.js',
  PASSO: 30,            // metros entre leituras do perfil no modelo global (resolução da origem)
  MAX_PONTOS: 800,
  MAX_JANELA: 1500000,  // pontos do arquivo lidos de uma vez (o trajeto é lido em partes)
  MAX_ARQ_INTEIRO: 60 * 1024 * 1024,   // se a origem não aceita leitura por partes, só arquivos até este tamanho
  _blocos: new Map(),   // 'modelo|x/y' → Promise<Uint8ClampedArray | null>
  _map: null, _grp: null, _modo: null, _pts: [], _perfil: null, _global: null, _mods: null, _mod: null, _local: null, _motivo: null,

  init(map) { this._map = map; },
  _C() { return window.CadastroMapa; },
  _m() { return this._map || (window.CamadasMapa && CamadasMapa._map) || (window.SGA && SGA.maps && SGA.maps.main) || null; },
  _ibge() { const c = window.SGA && SGA.config && SGA.config.codIBGE; return /^\d{7}$/.test(String(c)) ? String(c) : null; },
  _script(url, nome) { return window[nome] ? Promise.resolve() : CamadasMapa._script(url, nome); },

  /* ── modelos ───────────────────────────────────────────────────────────── */
  _modGlobal() { return this._global || (this._global = { id: 'global', global: true, nome: 'Modelo global (SRTM, cerca de 30 m)', tipo: 'MDT', formato: 'blocos', url: this.URL, codificacao: 'terrarium', zoom: this.Z, fonte: this.FONTE }); },
  /** modelo em uso: o escolhido pelo usuário ou, na falta, o global */
  modelo() { return this._mod || this._modGlobal(); },
  _rotMod(m) { return m.global ? m.nome : (m.local ? '📂 ' : '') + m.nome + (m.tipo ? ' (' + m.tipo + ')' : ''); },
  /** texto do aviso de origem das altitudes, conforme o modelo */
  _aviso(m) {
    m = m || this.modelo();
    if (m.global) return 'Altitudes de um modelo global do terreno (' + this.FONTE + '), com cerca de 30 m entre pontos. Não substituem levantamento topográfico.';
    const i = m._info, partes = ['Altitudes do modelo “' + m.nome + '”' + (m.tipo ? ' (' + (m.tipo === 'MDS' ? 'MDS, modelo digital de superfície' : 'MDT, modelo digital de terreno') + ')' : '') +
      (m.local ? ', arquivo aberto do computador (vale só nesta sessão)' : m.interno ? ', guardado no sistema' : ', cadastrado pelo administrador para o município')];
    if (m.fonte) partes.push('fonte: ' + m.fonte);
    if (i && i.resM) partes.push('resolução de ' + this._num(i.resM, i.resM < 10 ? 2 : 0) + ' m');
    if (m.datum_vertical) partes.push('datum vertical: ' + m.datum_vertical);
    return partes.join('; ') + '. As cotas são as do arquivo, lidas sem correção; a conferência do modelo é de quem o cadastrou.';
  },
  /** modelos do município (cadastrados pelo administrador); sem login, sem código do município ou sem a tabela: nenhum */
  async _carregarModelos(reler) {
    if (this._mods && !reler) return this._mods;
    const C = this._C(), ibge = this._ibge(); let lista = [], admin = false, habilitado = false;
    if (C && ibge && C._logado && C._logado()) {
      try { const r = await fetch(C._API + '/api/relevo/' + ibge + '/modelos', { headers: C._cab() }); if (r.ok) { const j = await r.json(); lista = j.modelos || []; admin = !!j.admin; habilitado = true; } } catch (_) {}
    }
    if (C) { const api = new URL(C._API + '/', location.href).href.slice(0, -1); lista.forEach(m => { if (m.interno) { m.url = api + m.url; m.blocos = api + m.blocos; } }); }          // o servidor manda o caminho; as chaves de {z} não passam por URL()
    const ant = this._mods ? this._mods.lista : [];
    lista.forEach(m => { const v = ant.find(x => x.id === m.id && x.url === m.url && x.formato === m.formato); if (v) { m._t = v._t; m._info = v._info; } });   // mantém o arquivo já aberto
    this._mods = { lista, admin, habilitado };
    if (this._mod && !this._mod.global && !this._mod.local) this._mod = lista.find(m => m.id === this._mod.id && m.ativo !== false) || null;
    else if (!this._mod) { let g = null; try { g = localStorage.getItem('sga_relevo_modelo_' + ibge); } catch (_) {} const m = g && lista.find(x => String(x.id) === g && x.ativo !== false); if (m) this._mod = m; }
    return this._mods;
  },
  _escolher(id) {
    const l = (this._mods && this._mods.lista) || [];
    this._mod = id === 'global' ? null : id === 'local' ? this._local : (l.find(m => String(m.id) === String(id)) || null);
    try { const k = 'sga_relevo_modelo_' + this._ibge(); if (this._mod && !this._mod.local) localStorage.setItem(k, String(this._mod.id)); else localStorage.removeItem(k); } catch (_) {}
  },

  /* ── leitura: blocos ───────────────────────────────────────────────────── */
  /** posição em pixels no mosaico do zoom z (256 px por bloco) */
  _px(lat, lon, z) {
    const n = Math.pow(2, z == null ? this.Z : z) * 256, s = Math.sin(lat * Math.PI / 180);
    return { x: (lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
  },
  _bloco(tx, ty, mod) {
    mod = mod || this._modGlobal(); const k = (mod.global ? '' : mod.id + '|') + tx + '/' + ty;
    if (!this._blocos.has(k)) this._blocos.set(k, new Promise(ok => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); if (im.naturalWidth !== 256 || im.naturalHeight !== 256) { mod._blocoRuim = true; return ok(null); }      // só blocos de 256 px: reduzir a imagem misturaria as cotas
        g.drawImage(im, 0, 0); ok(g.getImageData(0, 0, 256, 256).data); } catch (_) { ok(null); } };
      im.onerror = () => { this._blocos.delete(k); ok(null); };
      im.src = mod.url.replace('{z}', mod.zoom).replace('{x}', tx).replace('{y}', ty);
    }));
    return this._blocos.get(k);
  },
  /** altitude (m) do pixel inteiro (ix, iy) do mosaico; null se o bloco não veio */
  async _alt(ix, iy, mod) {
    mod = mod || this._modGlobal();
    const tx = Math.floor(ix / 256), ty = Math.floor(iy / 256), d = await this._bloco(tx, ty, mod);
    if (!d) return null;
    const i = ((iy - ty * 256) * 256 + (ix - tx * 256)) * 4;
    return mod.codificacao === 'mapbox' ? -10000 + (d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) * 0.1 : d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  },
  async _cotaBlocos(lat, lon, mod) {
    const p = this._px(lat, lon, mod.zoom), gx = p.x - 0.5, gy = p.y - 0.5, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    const [a, b, c, d] = await Promise.all([this._alt(x0, y0, mod), this._alt(x0 + 1, y0, mod), this._alt(x0, y0 + 1, mod), this._alt(x0 + 1, y0 + 1, mod)]);
    if ([a, b, c, d].some(v => v == null)) { this._motivo = 'fonte'; return null; }
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  },

  /* ── leitura: arquivo GeoTIFF ──────────────────────────────────────────── */
  /** Abre o arquivo (uma vez) e confere o georreferenciamento. Devolve { im, info }; lança Error com a explicação. */
  _tiff(mod) {
    if (mod._t) return mod._t;
    const p = (async () => {
      await this._script(this.GEOTIFF_JS, 'GeoTIFF');
      let tiff;
      if (mod.arquivo) tiff = await GeoTIFF.fromBlob(mod.arquivo);
      else {
        try { tiff = await GeoTIFF.fromUrl(mod.url, { allowFullFile: false }); await tiff.getImage(0); }
        catch (e) {
          // a origem pode não aceitar leitura por partes: só então, e só para arquivo pequeno, baixa inteiro
          let tam = null, ok = false; try { const h = await fetch(mod.url, { method: 'HEAD' }); ok = h.ok; tam = Number(h.headers.get('content-length')) || null; } catch (_) {}
          if (!ok) throw new Error('não foi possível abrir o arquivo do modelo (endereço fora do ar ou sem permissão de leitura pelo navegador, CORS)');
          if (!(tam && tam <= this.MAX_ARQ_INTEIRO)) throw new Error('a origem do arquivo não aceita leitura por partes (Range) e o arquivo é grande demais para baixar inteiro');
          tiff = await GeoTIFF.fromUrl(mod.url, { allowFullFile: true });
        }
      }
      let im; try { im = await tiff.getImage(0); } catch (e) { throw new Error('o arquivo não é um GeoTIFF legível'); }
      const fd = im.fileDirectory || {}, gk = im.getGeoKeys() || {};
      if (!fd.ModelPixelScale || !fd.ModelTiepoint) throw new Error('o arquivo não traz georreferenciamento simples (origem e tamanho do ponto); arquivos com rotação não são aceitos');
      const org = im.getOrigin(), res = im.getResolution(), epsg = gk.GTModelTypeGeoKey === 2 ? gk.GeographicTypeGeoKey : gk.ProjectedCSTypeGeoKey;
      let fuso = null;
      if (gk.GTModelTypeGeoKey === 2 && (epsg === 4674 || epsg === 4326)) fuso = null;
      else if (gk.GTModelTypeGeoKey === 1 && epsg >= 31978 && epsg <= 31985) fuso = epsg - 31960;
      else if (gk.GTModelTypeGeoKey === 1 && epsg >= 32718 && epsg <= 32725) fuso = epsg - 32700;
      else throw new Error('sistema de referência do arquivo não aceito (' + (epsg ? 'EPSG:' + epsg : 'não informado') + '); use graus (EPSG:4674 ou 4326) ou UTM sul SIRGAS 2000 (EPSG:31978 a 31985) ou WGS 84 (EPSG:32718 a 32725)');
      let tr = null;
      if (fuso != null) { await this._script(this.PROJ4_JS, 'proj4'); tr = window.proj4('EPSG:4326', '+proj=utm +zone=' + fuso + ' +south +ellps=GRS80 +units=m +no_defs'); }
      const W = im.getWidth(), H = im.getHeight(), rx = Math.abs(res[0]), ry = Math.abs(res[1]), ponto = gk.GTRasterTypeGeoKey === 2;
      if (!(rx > 0 && ry > 0 && W > 1 && H > 1)) throw new Error('tamanho do ponto ou dimensões do arquivo inválidos');
      const nd = im.getGDALNoData();
      // limites em coordenadas do arquivo e ponto central (para a resolução em metros quando o arquivo está em graus)
      const x0 = org[0] - (ponto ? rx / 2 : 0), y1 = org[1] + (ponto ? ry / 2 : 0), cx = x0 + W * rx / 2, cy = y1 - H * ry / 2;
      const info = { largura: W, altura: H, rx, ry, ox: org[0], oy: org[1], ponto, epsg, fuso, nodata: nd == null || Number.isNaN(nd) ? null : nd, bandas: im.getSamplesPerPixel(),
                     resM: fuso != null ? Math.max(rx, ry) : Math.max(rx * 111320 * Math.cos(cy * Math.PI / 180), ry * 110574), limites: [x0, y1 - H * ry, x0 + W * rx, y1], centro: [cx, cy] };
      mod._info = info;
      return { im, info, tr };
    })();
    mod._t = p; p.catch(() => { if (mod._t === p) mod._t = null; });
    return p;
  },
  /** Cotas de uma lista de pontos { lat, lon } num arquivo GeoTIFF. Devolve [{ z, motivo }]; z null com motivo 'fora' ou 'semdado'. */
  async _lerTiff(mod, pts) {
    const { im, info: I, tr } = await this._tiff(mod), W = I.largura, H = I.altura, meio = I.ponto ? 0 : 0.5;
    const q = pts.map(p => {
      const c = tr ? tr.forward([p.lon, p.lat]) : [p.lon, p.lat];
      let gx = (c[0] - I.ox) / I.rx - meio, gy = (I.oy - c[1]) / I.ry - meio;
      if (!(gx >= -0.5 - 1e-9 && gx <= W - 0.5 + 1e-9 && gy >= -0.5 - 1e-9 && gy <= H - 0.5 + 1e-9)) return null;     // fora da área do arquivo
      gx = Math.min(W - 1, Math.max(0, gx)); gy = Math.min(H - 1, Math.max(0, gy));                                    // na meia borda: vale o ponto da borda
      const x0 = Math.min(W - 2, Math.floor(gx)), y0 = Math.min(H - 2, Math.floor(gy));
      return { x0, y0, fx: gx - x0, fy: gy - y0 };
    });
    const out = pts.map((_, i) => (q[i] ? null : { z: null, motivo: 'fora' }));
    // lê em janelas: pontos seguidos entram na mesma janela enquanto ela não passa do limite
    let grupo = [], cx = null;
    const fechar = async () => {
      if (!grupo.length) return;
      const [a, b, c, d] = cx, larg = c - a + 1, r = await im.readRasters({ window: [a, b, c + 1, d + 1], samples: [0] }), v = r[0];
      const val = (x, y) => { const n = v[(y - b) * larg + (x - a)]; return n == null || Number.isNaN(n) || (I.nodata != null && n === I.nodata) ? null : n; };
      grupo.forEach(i => { const p = q[i], z = [val(p.x0, p.y0), val(p.x0 + 1, p.y0), val(p.x0, p.y0 + 1), val(p.x0 + 1, p.y0 + 1)];
        out[i] = z.some(n => n == null) ? { z: null, motivo: 'semdado' } : { z: (z[0] * (1 - p.fx) + z[1] * p.fx) * (1 - p.fy) + (z[2] * (1 - p.fx) + z[3] * p.fx) * p.fy, motivo: null }; });
      grupo = []; cx = null;
    };
    for (let i = 0; i < q.length; i++) {
      const p = q[i]; if (!p) continue;
      const n = cx ? [Math.min(cx[0], p.x0), Math.min(cx[1], p.y0), Math.max(cx[2], p.x0 + 1), Math.max(cx[3], p.y0 + 1)] : [p.x0, p.y0, p.x0 + 1, p.y0 + 1];
      if (cx && (n[2] - n[0] + 1) * (n[3] - n[1] + 1) > this.MAX_JANELA) { await fechar(); cx = [p.x0, p.y0, p.x0 + 1, p.y0 + 1]; } else cx = n;
      grupo.push(i);
    }
    await fechar();
    return out;
  },

  /* ── leitura: ponto e trajeto, no modelo em uso ────────────────────────── */
  _explica(motivo, mod) {
    return motivo === 'fora' ? 'O ponto fica fora da área do modelo “' + mod.nome + '”.' : motivo === 'semdado' ? 'O modelo “' + mod.nome + '” não tem dado neste ponto.'
      : 'A fonte das altitudes não respondeu. Tente de novo em instantes.';
  },
  /** Cota (m) num ponto, por interpolação bilinear; null se não há leitura (o motivo fica em _motivo). Lança Error se o arquivo do modelo não abre. */
  async cota(lat, lon, mod) {
    mod = mod || this.modelo(); this._motivo = null;
    if (mod.formato === 'geotiff') { const r = (await this._lerTiff(mod, [{ lat, lon }]))[0]; this._motivo = r.motivo; return r.z; }
    return this._cotaBlocos(lat, lon, mod);
  },
  /** distância, em metros, entre leituras vizinhas do modelo perto de um ponto */
  async _passoDe(mod, lat) {
    if (mod.global) return this.PASSO;
    if (mod.formato === 'geotiff') return Math.max(0.5, (await this._tiff(mod)).info.resM);
    return Math.max(0.5, 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, mod.zoom));
  },
  /** Pontos do trajeto a cada passo do modelo (os vértices sempre entram), com distância acumulada e cota. */
  async perfil(latlngs, mod) {
    mod = mod || this.modelo();
    if (!latlngs || latlngs.length < 2) throw new Error('Marque pelo menos dois pontos.');
    const linha = turf.lineString(latlngs.map(p => [p.lng, p.lat])), total = turf.length(linha, { units: 'meters' });
    if (!(total > 0)) throw new Error('O trajeto não tem comprimento.');
    const passo = Math.max(await this._passoDe(mod, latlngs[0].lat), total / this.MAX_PONTOS), ds = new Set([0, total]);
    for (let d = passo; d < total; d += passo) ds.add(d);
    let ac = 0; for (let i = 1; i < latlngs.length - 1; i++) { ac += turf.distance([latlngs[i - 1].lng, latlngs[i - 1].lat], [latlngs[i].lng, latlngs[i].lat], { units: 'meters' }); ds.add(ac); }
    const lista = [...ds].sort((a, b) => a - b).filter((d, i, arr) => i === 0 || d - arr[i - 1] > Math.min(0.5, passo / 2) || i === arr.length - 1);
    let pts = lista.map(d => { const c = turf.along(linha, d, { units: 'meters' }).geometry.coordinates; return { d, lat: c[1], lon: c[0], z: null }; });
    if (mod.formato === 'geotiff') {
      const r = await this._lerTiff(mod, pts);
      if (r.some(x => x.motivo === 'fora')) throw new Error('Parte do trajeto fica fora da área do modelo “' + mod.nome + '”.');
      if (r.some(x => x.z == null)) throw new Error('O modelo “' + mod.nome + '” não tem dado em parte do trajeto.');
      pts.forEach((p, i) => { p.z = r[i].z; });
    } else {
      pts = await Promise.all(pts.map(async p => Object.assign(p, { z: await this._cotaBlocos(p.lat, p.lon, mod) })));
      if (pts.some(p => p.z == null)) throw new Error('A fonte das altitudes não respondeu para parte do trajeto. Tente de novo em instantes.');
    }
    return { pontos: pts, passo, total, modelo: mod };
  },
  /** Resumo do perfil. Subida e descida somam todas as variações entre leituras vizinhas. */
  estatisticas(pts) {
    let min = Infinity, max = -Infinity, sub = 0, des = 0, decMax = 0;
    pts.forEach((p, i) => { min = Math.min(min, p.z); max = Math.max(max, p.z);
      if (i) { const dz = p.z - pts[i - 1].z, dd = p.d - pts[i - 1].d; if (dz > 0) sub += dz; else des -= dz; if (dd > 0) decMax = Math.max(decMax, Math.abs(dz) / dd * 100); } });
    const total = pts[pts.length - 1].d, dz = pts[pts.length - 1].z - pts[0].z;
    return { comprimento: total, min, max, inicio: pts[0].z, fim: pts[pts.length - 1].z, desnivel: dz, subida: sub, descida: des, declMedia: total > 0 ? dz / total * 100 : 0, declMax: decMax };
  },
  desnivel(a, b) {
    const dist = turf.distance([a.lon, a.lat], [b.lon, b.lat], { units: 'meters' }), dz = b.z - a.z;
    return { distancia: dist, desnivel: dz, inclPct: dist > 0 ? dz / dist * 100 : null, inclGraus: dist > 0 ? Math.atan2(dz, dist) * 180 / Math.PI : null, rampa: Math.hypot(dist, dz) };
  },

  /* ── tela ──────────────────────────────────────────────────────────────── */
  _css() {
    if (document.getElementById('rl-css')) return;
    const st = document.createElement('style'); st.id = 'rl-css';
    st.textContent = '#rl-painel{position:absolute;left:54px;right:12px;bottom:26px;z-index:1100;background:#fff;color:#222;border:1px solid #cfd6d2;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);padding:10px 12px;font:12px/1.4 Inter,system-ui,sans-serif;max-height:62%;overflow:auto}' +
      '#rl-painel.estreito{right:auto;width:330px;max-width:calc(100% - 66px)}#rl-painel h4{margin:0 26px 6px 0;font-size:13px;color:#222}#rl-painel .rl-x{position:absolute;right:8px;top:6px;border:0;background:none;font-size:18px;cursor:pointer;color:#555}' +
      '#rl-painel .rl-n{color:#666;font-size:10.5px;margin-top:6px}#rl-painel .rl-msg{color:#555;min-height:14px}#rl-painel .rl-msg.erro{color:#b23b00}' +
      '#rl-painel table{border-collapse:collapse;width:100%}#rl-painel th{text-align:left;color:#555;font-weight:500;padding:2px 8px 2px 0;white-space:nowrap}#rl-painel td{padding:2px 0;font-variant-numeric:tabular-nums;color:#222}' +
      '#rl-painel .rl-st{display:flex;flex-wrap:wrap;gap:4px 18px;margin:6px 0}#rl-painel .rl-st span{color:#555}#rl-painel .rl-st b{color:#222;font-variant-numeric:tabular-nums}' +
      '#rl-graf{position:relative;margin-top:4px}#rl-graf svg{display:block;width:100%;height:190px}#rl-dica{position:absolute;pointer-events:none;background:#222;color:#fff;border-radius:4px;padding:3px 7px;font-size:11px;white-space:nowrap;transform:translate(-50%,-100%);display:none}' +
      '#rl-painel .rl-mod{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 6px}#rl-painel .rl-mod label{display:flex;gap:6px;align-items:center;color:#555}#rl-painel .rl-mod select{max-width:260px;font:inherit;padding:2px 4px}' +
      '.rl-lista{border-collapse:collapse;width:100%;font-size:12px}.rl-lista th{background:#f3f5f4;text-align:left;padding:4px 6px}.rl-lista td{padding:4px 6px;border-bottom:1px solid #eee;vertical-align:top}' +
      '.rl-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:6px 12px;padding:10px;background:#f4f6f5;border:1px solid #d5dbd8;border-radius:6px}.rl-form label{display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:#444}.rl-form input,.rl-form select{font:inherit;padding:4px 6px;border:1px solid #bbb;border-radius:4px}.rl-form .rl-larga{grid-column:1/-1}' +
      '#rl-modal .rl-msg{font-size:12px;color:#1f6f43;min-height:15px}#rl-modal .rl-msg.erro{color:#b23b00}' +
      '.rl-rot{background:#fff;border:1px solid #1f5fa8;border-radius:4px;padding:1px 5px;font:600 11px Inter,system-ui,sans-serif;color:#222;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.3)}' +
      '#rl-painel .rl-tab{max-height:180px;overflow:auto;margin-top:4px}#rl-painel .rl-tab th,#rl-painel .rl-tab td{padding:2px 12px 2px 0;border-bottom:1px solid #eee}';
    document.head.appendChild(st);
  },
  _grupo() { const m = this._m(); if (!this._grp) this._grp = L.layerGroup(); if (!m.hasLayer(this._grp)) this._grp.addTo(m); return this._grp; },
  _credito(liga) {
    const m = this._m(), a = m && m.attributionControl; if (!a) return;
    const mod = this.modelo(), t = 'Relevo: ' + (mod.global ? this.FONTE : (mod.fonte || mod.nome));
    if (this._cred && (!liga || this._credTxt !== t)) { a.removeAttribution(this._credTxt); this._cred = false; }
    if (liga && !this._cred) { a.addAttribution(t); this._cred = true; this._credTxt = t; }
  },
  _painel(titulo, estreito) {
    this._css();
    const m = this._m(); let p = document.getElementById('rl-painel'); if (p) p.remove();
    p = document.createElement('div'); p.id = 'rl-painel'; if (estreito) p.className = 'estreito';
    (document.querySelector('#p-mapa .map-wrap') || m.getContainer().parentNode).appendChild(p);
    L.DomEvent.disableClickPropagation(p); L.DomEvent.disableScrollPropagation(p);
    p.innerHTML = '<button class="rl-x" title="Fechar e limpar">×</button><h4>' + titulo + '</h4><div id="rl-sel"></div><div id="rl-corpo"></div><div class="rl-msg" id="rl-msg"></div>' +
      '<div class="rl-n" id="rl-aviso">' + this._C().esc(this._aviso()) + '</div>';
    p.querySelector('.rl-x').onclick = () => this.fechar();
    this._seletor(p);
    return p;
  },
  /** linha de escolha do modelo de elevação, no painel aberto */
  async _seletor(p) {
    const C = this._C(), E = x => C.esc(x), ms = await this._carregarModelos(), cx = p.querySelector('#rl-sel'); if (!cx || !p.isConnected) return;
    const atual = this.modelo(), ops = [this._modGlobal()].concat(ms.lista.filter(m => m.ativo !== false), this._local ? [this._local] : []);
    cx.innerHTML = '<div class="rl-mod"><label>Modelo de elevação <select id="rl-modelo">' + ops.map(m => '<option value="' + E(m.id) + '"' + (m === atual || m.id === atual.id ? ' selected' : '') + '>' + E(this._rotMod(m)) + '</option>').join('') + '</select></label>' +
      '<button class="cdt-b" id="rl-arq" title="Abrir um arquivo GeoTIFF de elevação do seu computador. Ele é lido aqui no navegador, vale só nesta sessão e não é enviado a lugar nenhum">📂 Arquivo do computador</button>' +
      (ms.admin ? '<button class="cdt-b" id="rl-adm" title="Cadastrar os modelos de elevação (MDT e MDS) do município">⚙ Modelos de elevação</button>' : '') + '<input type="file" id="rl-file" accept=".tif,.tiff,image/tiff" style="display:none"></div>';
    const av = p.querySelector('#rl-aviso'); if (av) av.textContent = this._aviso();
    cx.querySelector('#rl-modelo').onchange = e => this._trocar(e.target.value);
    cx.querySelector('#rl-arq').onclick = () => cx.querySelector('#rl-file').click();
    cx.querySelector('#rl-file').onchange = async e => {
      const arq = e.target.files[0]; e.target.value = ''; if (!arq) return;
      const m = { id: 'local', local: true, nome: arq.name, tipo: null, formato: 'geotiff', arquivo: arq };
      this._msg('Abrindo o arquivo…');
      try { await this._tiff(m); } catch (er) { return this._msg('Arquivo não aceito: ' + er.message + '.', true); }
      this._local = m; this._trocar('local');
    };
    if (cx.querySelector('#rl-adm')) cx.querySelector('#rl-adm').onclick = () => this.abrirModelos();
  },
  /** troca o modelo em uso; com um perfil na tela, refaz o perfil do mesmo trajeto no modelo novo */
  _trocar(id) {
    this._escolher(id);
    if (this._vert) { this._pts = this._vert.slice(); return this._concluirPerfil(); }
    if (this._modo === 'cota') { this._modo = null; return this.cotaNoMapa(); }
    const p = document.getElementById('rl-painel'); if (p) { this._seletor(p); this._credito(true); }
  },
  _msg(t, erro) { const e = document.getElementById('rl-msg'); if (e) { e.textContent = t || ''; e.classList.toggle('erro', !!erro); } },
  _num(v, c) { return this._C().num(v, c); },
  _botoes(modo) { ['cota', 'perfil'].forEach(k => { const b = document.getElementById('wg-' + k); if (b) b.classList.toggle('on', modo === k); }); },
  _parar() {
    const m = this._m(); if (!m) return;
    if (this._aoClicar) { m.off('click', this._aoClicar); this._aoClicar = null; }
    if (this._aoDuplo) { m.off('dblclick', this._aoDuplo); this._aoDuplo = null; }
    if (this._aoTecla) { document.removeEventListener('keydown', this._aoTecla); this._aoTecla = null; }
    if (this._dcz) { m.doubleClickZoom.enable(); this._dcz = false; }
    m.getContainer().style.cursor = ''; const C = this._C(); if (C && C._captura === 'relevo') C._captura = null;
    this._modo = null; this._botoes(null);
  },
  fechar() { this._parar(); if (this._grp) this._grp.clearLayers(); const p = document.getElementById('rl-painel'); if (p) p.remove(); this._pts = []; this._perfil = null; this._vert = null; this._credito(false); },
  _capturar(modo) {
    const m = this._m(), C = this._C();
    this._parar(); this._modo = modo; this._botoes(modo); this._credito(true);
    m.getContainer().style.cursor = 'crosshair'; if (C) C._captura = 'relevo';          // clique sobre lote não abre a ficha durante a captura
    this._aoTecla = e => { if (e.key === 'Escape') this.fechar(); }; document.addEventListener('keydown', this._aoTecla);
  },
  _rotulo(latlng, texto) {
    const g = this._grupo();
    L.circleMarker(latlng, { radius: 5, color: '#fff', weight: 2, fillColor: '#1f5fa8', fillOpacity: 1, interactive: false }).addTo(g);
    L.marker(latlng, { interactive: false, icon: L.divIcon({ className: '', html: '<span class="rl-rot">' + texto + '</span>', iconSize: [0, 0], iconAnchor: [-9, 9] }) }).addTo(g);
  },

  /* cota de um ponto; com o segundo ponto, desnível e inclinação */
  cotaNoMapa() {
    const m = this._m(); if (!m) return;
    if (this._modo === 'cota') return this.fechar();
    this.fechar(); this._capturar('cota'); this._pts = [];
    const p = this._painel('⛰ Cota do terreno e desnível', true);
    p.querySelector('#rl-corpo').innerHTML = '<div id="rl-res">Clique num ponto do mapa para ler a cota. Um segundo clique dá o desnível entre os dois pontos.</div>';
    this._aoClicar = async e => {
      setTimeout(() => m.closePopup(), 0);
      if (this._pts.length >= 2) { this._pts = []; this._grupo().clearLayers(); }
      this._msg('Lendo a altitude…');
      const mod = this.modelo(); let z;
      try { z = await this.cota(e.latlng.lat, e.latlng.lng, mod); } catch (er) { if (this._modo === 'cota') this._msg('Modelo “' + mod.nome + '”: ' + er.message + '.', true); return; }
      if (this._modo !== 'cota' || mod !== this.modelo()) return;
      if (z == null) return this._msg(this._explica(this._motivo, mod), true);
      this._msg(''); const av = document.getElementById('rl-aviso'); if (av) av.textContent = this._aviso(mod);        // o aviso ganha a resolução do arquivo depois de aberto
      const pt = { lat: e.latlng.lat, lon: e.latlng.lng, z }; this._pts.push(pt);
      this._rotulo(e.latlng, (this._pts.length === 1 ? 'A · ' : 'B · ') + this._num(z, 1) + ' m');
      const res = document.getElementById('rl-res'), N = (v, c) => this._num(v, c), co = q => N(q.lat, 6) + ', ' + N(q.lon, 6);
      if (this._pts.length === 1) res.innerHTML = '<table><tr><th>Ponto A</th><td><b>' + N(z, 1) + ' m</b></td></tr><tr><th>Coordenadas</th><td>' + co(pt) + '</td></tr></table><div class="rl-n">Clique em outro ponto para o desnível.</div>';
      else {
        const a = this._pts[0], r = this.desnivel(a, pt);
        L.polyline([[a.lat, a.lon], [pt.lat, pt.lon]], { color: '#1f5fa8', weight: 2, dashArray: '5 4', interactive: false }).addTo(this._grupo());
        res.innerHTML = '<table><tr><th>Ponto A</th><td>' + N(a.z, 1) + ' m</td></tr><tr><th>Ponto B</th><td>' + N(pt.z, 1) + ' m</td></tr>' +
          '<tr><th>Desnível (B − A)</th><td><b>' + (r.desnivel > 0 ? '+' : '') + N(r.desnivel, 1) + ' m</b></td></tr><tr><th>Distância horizontal</th><td>' + N(r.distancia, 1) + ' m</td></tr>' +
          '<tr><th>Distância na rampa</th><td>' + N(r.rampa, 1) + ' m</td></tr><tr><th>Inclinação</th><td>' + (r.inclPct == null ? '—' : N(r.inclPct, 1) + ' % · ' + N(r.inclGraus, 1) + '°') + '</td></tr></table>' +
          '<div class="rl-n">Clique de novo para começar outra leitura.</div>';
      }
    };
    m.on('click', this._aoClicar);
  },

  /* perfil altimétrico de um trajeto marcado por cliques */
  perfilNoMapa() {
    const m = this._m(); if (!m) return;
    if (this._modo === 'perfil') return this.fechar();
    this.fechar(); this._capturar('perfil'); this._pts = [];
    const p = this._painel('📈 Perfil altimétrico', true);
    p.querySelector('#rl-corpo').innerHTML = '<div>Clique no mapa para marcar o trajeto. Duplo clique no último ponto, ou o botão abaixo, conclui.</div>' +
      '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><button class="cdt-b cdt-pri" id="rl-ok" disabled>Concluir trajeto</button><button class="cdt-b" id="rl-desf" disabled>Desfazer ponto</button></div>';
    const linha = L.polyline([], { color: '#1f5fa8', weight: 3, interactive: false }).addTo(this._grupo());
    const atual = () => { linha.setLatLngs(this._pts); p.querySelector('#rl-ok').disabled = this._pts.length < 2; p.querySelector('#rl-desf').disabled = !this._pts.length;
      this._msg(this._pts.length ? this._pts.length + (this._pts.length === 1 ? ' ponto' : ' pontos') + (this._pts.length > 1 ? ' · ' + this._num(turf.length(turf.lineString(this._pts.map(q => [q.lng, q.lat])), { units: 'meters' }), 0) + ' m' : '') : ''); };
    this._dcz = m.doubleClickZoom.enabled(); if (this._dcz) m.doubleClickZoom.disable();
    this._aoClicar = e => { setTimeout(() => m.closePopup(), 0); const u = this._pts[this._pts.length - 1]; if (u && m.latLngToContainerPoint(u).distanceTo(e.containerPoint) < 3) return; this._pts.push(e.latlng); atual(); };
    this._aoDuplo = () => { if (this._pts.length >= 2) this._concluirPerfil(); };
    m.on('click', this._aoClicar); m.on('dblclick', this._aoDuplo);
    p.querySelector('#rl-ok').onclick = () => this._concluirPerfil();
    p.querySelector('#rl-desf').onclick = () => { this._pts.pop(); atual(); };
  },
  async _concluirPerfil() {
    const pts = this._pts.slice(), mod = this.modelo(); this._parar(); this._credito(true);
    this._msg('Lendo as altitudes ao longo do trajeto…');
    let r; try { r = await this.perfil(pts, mod); } catch (e) { return this._msg((mod.global || /modelo “/.test(e.message) ? '' : 'Modelo “' + mod.nome + '”: ') + e.message + (/[.!?]$/.test(e.message) ? '' : '.'), true); }
    if (mod !== this.modelo()) return;
    this._perfil = r; this._vert = pts; this._mostrarPerfil(r, pts);
  },
  _mostrarPerfil(r, vertices) {
    const C = this._C(), N = (v, c) => this._num(v, c), P = r.pontos, e = this.estatisticas(P), g = this._grupo(), cz = r.modelo && !r.modelo.global ? 1 : 0;      // modelo do município: cotas com uma casa
    g.clearLayers(); L.polyline(vertices, { color: '#1f5fa8', weight: 3, interactive: false }).addTo(g);
    this._rotulo(vertices[0], 'Início · ' + N(e.inicio, cz) + ' m'); this._rotulo(vertices[vertices.length - 1], 'Fim · ' + N(e.fim, cz) + ' m');
    const cursor = L.circleMarker(vertices[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#d9480f', fillOpacity: 1, interactive: false, opacity: 0 }).addTo(g);
    const p = this._painel('📈 Perfil altimétrico', false);
    // gráfico: uma série, um eixo; área clara + linha de 2 px; grade discreta; rótulos em tinta de texto
    const W = 1000, H = 190, mE = 52, mD = 14, mT = 10, mB = 24, iw = W - mE - mD, ih = H - mT - mB;
    const folga = Math.max(2, (e.max - e.min) * 0.08), y0 = Math.floor((e.min - folga)), y1 = Math.ceil(e.max + folga);
    const X = d => mE + d / e.comprimento * iw, Y = z => mT + (1 - (z - y0) / (y1 - y0)) * ih;
    const passoY = (() => { const alvo = (y1 - y0) / 5, pot = Math.pow(10, Math.floor(Math.log10(alvo))); return [1, 2, 2.5, 5, 10].map(k => k * pot).find(v => v >= alvo) || alvo; })();
    const ty = []; for (let v = Math.ceil(y0 / passoY) * passoY; v <= y1; v += passoY) ty.push(v);
    const passoX = (() => { const alvo = e.comprimento / 6, pot = Math.pow(10, Math.floor(Math.log10(alvo))); return [1, 2, 5, 10].map(k => k * pot).find(v => v >= alvo) || alvo; })();
    const tx = []; for (let v = 0; v <= e.comprimento + 1e-6; v += passoX) tx.push(v);
    const caminho = P.map((q, i) => (i ? 'L' : 'M') + X(q.d).toFixed(1) + ' ' + Y(q.z).toFixed(1)).join(' ');
    const dist = v => e.comprimento >= 3000 ? N(v / 1000, 1) + ' km' : N(v, 0) + ' m';
    const svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Perfil altimétrico: altitude em metros ao longo do trajeto de ' + dist(e.comprimento) + '">' +
      ty.map(v => '<line x1="' + mE + '" x2="' + (W - mD) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="#e6e9e7" stroke-width="1" vector-effect="non-scaling-stroke"/>').join('') +
      '<path d="' + caminho + ' L' + X(e.comprimento).toFixed(1) + ' ' + (mT + ih) + ' L' + mE + ' ' + (mT + ih) + ' Z" fill="#1f5fa8" fill-opacity="0.12"/>' +
      '<path d="' + caminho + '" fill="none" stroke="#1f5fa8" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      '<line x1="' + mE + '" x2="' + (W - mD) + '" y1="' + (mT + ih) + '" y2="' + (mT + ih) + '" stroke="#9aa39e" stroke-width="1" vector-effect="non-scaling-stroke"/>' +
      '<line id="rl-fio" x1="0" x2="0" y1="' + mT + '" y2="' + (mT + ih) + '" stroke="#222" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" visibility="hidden"/></svg>';
    // os rótulos dos eixos ficam em HTML por cima do SVG, para não esticarem com a largura do painel
    const rot = ty.map(v => '<span style="position:absolute;left:0;width:' + (mE / W * 100 - 0.8) + '%;text-align:right;top:' + (Y(v) / H * 100) + '%;transform:translateY(-50%);color:#555;font-size:10.5px">' + N(v, 0) + ' m</span>').join('') +
      tx.map(v => '<span style="position:absolute;left:' + (X(v) / W * 100) + '%;bottom:2px;transform:translateX(-50%);color:#555;font-size:10.5px;white-space:nowrap">' + dist(v) + '</span>').join('');
    const salto = Math.max(1, Math.ceil(P.length / 60));
    p.querySelector('#rl-corpo').innerHTML =
      '<div class="rl-st"><span>Comprimento <b>' + dist(e.comprimento) + '</b></span><span>Cota mínima <b>' + N(e.min, cz) + ' m</b></span><span>Cota máxima <b>' + N(e.max, cz) + ' m</b></span>' +
        '<span>Desnível início–fim <b>' + (e.desnivel > 0 ? '+' : '') + N(e.desnivel, cz) + ' m</b></span><span>Subida acumulada <b>' + N(e.subida, cz) + ' m</b></span><span>Descida acumulada <b>' + N(e.descida, cz) + ' m</b></span>' +
        '<span>Declividade média <b>' + N(e.declMedia, 1) + ' %</b></span><span>Declividade máxima <b>' + N(e.declMax, 1) + ' %</b></span></div>' +
      '<div id="rl-graf">' + svg + rot + '<div id="rl-dica"></div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center"><button class="cdt-b" id="rl-csv">⬇ CSV</button><button class="cdt-b" id="rl-novo">Novo trajeto</button>' +
        '<span class="rl-n" style="margin:0 0 0 6px">' + (r.modelo && !r.modelo.global ? 'Modelo “' + C.esc(r.modelo.nome) + '”: cotas do arquivo, lidas sem correção.' : 'Leitura aproximada (modelo global, cerca de 30 m entre pontos): não substitui levantamento topográfico.') + '</span></div>' +
      '<details><summary style="cursor:pointer;margin-top:6px">Tabela (' + P.length + ' leituras a cada ' + N(r.passo, r.passo < 10 ? 1 : 0) + ' m' + (salto > 1 ? '; mostrando 1 a cada ' + salto : '') + ')</summary><div class="rl-tab"><table><thead><tr><th>Distância (m)</th><th>Cota (m)</th><th>Latitude</th><th>Longitude</th></tr></thead><tbody>' +
        P.filter((q, i) => i % salto === 0 || i === P.length - 1).map(q => '<tr><td>' + N(q.d, 0) + '</td><td>' + N(q.z, 1) + '</td><td>' + N(q.lat, 6) + '</td><td>' + N(q.lon, 6) + '</td></tr>').join('') + '</tbody></table></div></details>';
    this._msg('');
    // posição sincronizada: o ponto sob o cursor do gráfico aparece no mapa
    const graf = p.querySelector('#rl-graf'), fio = p.querySelector('#rl-fio'), dica = p.querySelector('#rl-dica');
    const mover = ev => {
      const b = graf.getBoundingClientRect(), fx = (ev.clientX - b.left) / b.width * W, d = Math.min(e.comprimento, Math.max(0, (fx - mE) / iw * e.comprimento));
      let i = 0, melhor = Infinity; P.forEach((q, k) => { const df = Math.abs(q.d - d); if (df < melhor) { melhor = df; i = k; } });
      const q = P[i], ant = P[Math.max(0, i - 1)], decl = i && q.d > ant.d ? (q.z - ant.z) / (q.d - ant.d) * 100 : 0;
      fio.setAttribute('x1', X(q.d)); fio.setAttribute('x2', X(q.d)); fio.setAttribute('visibility', 'visible');
      dica.style.display = 'block'; dica.style.left = Math.min(92, Math.max(8, X(q.d) / W * 100)) + '%'; dica.style.top = (Y(q.z) / H * 100) + '%';
      dica.textContent = dist(q.d) + ' · ' + N(q.z, 1) + ' m · ' + (decl > 0 ? '+' : '') + N(decl, 1) + ' %';
      cursor.setLatLng([q.lat, q.lon]); cursor.setStyle({ opacity: 1, fillOpacity: 1 }); this._sob = i;
    };
    graf.addEventListener('pointermove', mover); graf.addEventListener('pointerdown', mover);
    graf.addEventListener('pointerleave', () => { fio.setAttribute('visibility', 'hidden'); dica.style.display = 'none'; cursor.setStyle({ opacity: 0, fillOpacity: 0 }); this._sob = null; });
    p.querySelector('#rl-novo').onclick = () => { this._vert = null; this.perfilNoMapa(); };
    p.querySelector('#rl-csv').onclick = () => {
      const f = (v, c) => v.toFixed(c).replace('.', ',');
      const txt = '\ufeff' + ['distancia_m;cota_m;latitude;longitude'].concat(P.map(q => [f(q.d, 1), f(q.z, 1), f(q.lat, 7), f(q.lon, 7)].join(';'))).join('\r\n') +
        '\r\n# ' + (r.modelo && !r.modelo.global ? 'Modelo de elevacao: ' + r.modelo.nome + (r.modelo.tipo ? ' (' + r.modelo.tipo + ')' : '') + (r.modelo.fonte ? '. Fonte: ' + r.modelo.fonte : '') + (r.modelo.datum_vertical ? '. Datum vertical: ' + r.modelo.datum_vertical : '') + '. Cotas do arquivo, lidas sem correcao.'
          : 'Fonte das altitudes: ' + this.FONTE + '. Modelo global com cerca de 30 m entre pontos; nao substitui levantamento topografico.') + '\r\n';
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = 'perfil-altimetrico.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'perfil altimétrico (CSV)');
    };
  },

  /* ── cadastro dos modelos do município (administrador) ─────────────────── */
  async _reqMod(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(C._API + '/api/relevo/' + this._ibge() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }      // falha de rede: o salvamento automático tenta de novo
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : r.status === 403 ? 'Só o perfil administrador cadastra modelos de elevação.' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
    return j;
  },
  /** abre o modelo e lê uma cota de conferência: no centro do arquivo ou, para blocos, no centro do mapa */
  async _testar(mod) {
    const N = (v, c) => this._num(v, c);
    if (mod.formato === 'geotiff') {
      const { info: I, tr } = await this._tiff(mod), c = tr ? tr.inverse(I.centro) : I.centro, z = (await this._lerTiff(mod, [{ lon: c[0], lat: c[1] }]))[0];
      return 'Arquivo aberto: ' + I.largura + ' × ' + I.altura + ' pontos; resolução de ' + N(I.resM, I.resM < 10 ? 2 : 0) + ' m; EPSG:' + I.epsg + (I.fuso ? ' (UTM ' + I.fuso + 'S)' : ' (graus)') +
        (I.bandas > 1 ? '; ' + I.bandas + ' bandas (é lida a primeira)' : '') + (I.nodata != null ? '; valor de “sem dado”: ' + I.nodata : '') +
        '. Cota no centro do arquivo (' + N(c[1], 6) + ', ' + N(c[0], 6) + '): ' + (z.z == null ? 'sem dado' : N(z.z, 2) + ' m') + '.';
    }
    const m = this._m().getCenter(); mod._blocoRuim = false; const z = await this._cotaBlocos(m.lat, m.lng, mod);
    if (z == null) throw new Error(mod._blocoRuim ? 'os blocos precisam ter 256 × 256 pontos' : 'os blocos não vieram para o centro do mapa (endereço, zoom ou permissão de leitura pelo navegador, CORS)');
    return 'Blocos lidos no zoom ' + mod.zoom + ' (cerca de ' + N(await this._passoDe(mod, m.lat), 1) + ' m entre pontos). Cota no centro do mapa (' + N(m.lat, 6) + ', ' + N(m.lng, 6) + '): ' + N(z, 2) + ' m.';
  },
  async abrirModelos(aviso, editar) {
    const C = this._C(), E = x => C.esc(x); this._css();
    let d = document.getElementById('rl-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'rl-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Modelos de elevação do município (MDT e MDS)</b><span style="flex:1"></span><button class="cdt-b" id="rlm-fechar">Fechar</button></div><div class="cdt-folha" id="rlm-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    const folha = d.querySelector('#rlm-folha');
    d.querySelector('#rlm-fechar').onclick = () => { d.remove(); const p = document.getElementById('rl-painel'); if (p) this._seletor(p); };
    if (!this._ibge()) { folha.innerHTML = '<div class="cdt-aviso">Escolha um município para cadastrar modelos de elevação.</div>'; return; }
    let ms; try { ms = await this._carregarModelos(true); if (!ms.habilitado) throw new Error('os modelos de elevação do município ainda não foram habilitados neste ambiente (ou a sessão não está ativa)'); }
    catch (e) { folha.innerHTML = '<div class="cdt-aviso">' + E(e.message.charAt(0).toUpperCase() + e.message.slice(1)) + '.</div>'; return; }
    const ed = editar != null ? ms.lista.find(m => m.id === editar) : null, v = (k, pad) => E(ed && ed[k] != null ? ed[k] : (pad == null ? '' : pad));
    const sel = (k, ops) => ops.map(o => '<option value="' + o[0] + '"' + ((ed ? ed[k] : ops[0][0]) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('');
    folha.innerHTML = (aviso ? '<div class="cdt-ok">' + E(aviso) + '</div>' : '') +
      '<div class="cdt-nota" style="margin-top:0">Para guardar o arquivo no sistema, envie o GeoTIFF em “Camadas e estilos” → “Imagens TIFF do município” e escolha MDT ou MDS na aprovação: depois de publicado, ele aparece aqui. Aqui se cadastra um modelo que fica em outro lugar: o sistema guarda o endereço e lê as altitudes direto da origem, pelo navegador de quem consulta. A origem precisa responder em https, permitir a leitura por outros sites (CORS) e, para arquivos grandes, aceitar leitura por partes (Range). ' +
        'GeoTIFF aceito: uma banda de altitudes em metros, sem rotação, em graus (EPSG:4674 ou 4326) ou UTM sul (EPSG:31978 a 31985 ou 32718 a 32725); o ideal é o arquivo organizado em blocos (COG).</div>' +
      (ms.lista.length ? '<table class="rl-lista"><thead><tr><th>Nome</th><th>Tipo</th><th>Formato</th><th>Endereço</th><th>Situação</th><th></th></tr></thead><tbody>' +
          ms.lista.map(m => '<tr><td><b>' + E(m.nome) + '</b>' + (m.fonte ? '<br><span style="color:#666">' + E(m.fonte) + '</span>' : '') + '</td><td>' + E(m.tipo) + '</td><td>' + (m.interno ? 'Guardado no sistema' : m.formato === 'geotiff' ? 'Arquivo GeoTIFF' : 'Blocos ' + E(m.codificacao) + ', zoom ' + m.zoom) + '</td>' +
            '<td style="word-break:break-all;max-width:300px">' + E(m.url) + '</td><td>' + (m.ativo ? '✔ Ativo' : '○ Desativado') + '</td>' +
            '<td style="white-space:nowrap"><button class="cdt-b" data-t="' + m.id + '">Testar leitura</button>' + (m.interno ? '' : ' <button class="cdt-b" data-e="' + m.id + '">Alterar</button> <button class="cdt-b" data-x="' + m.id + '">Excluir</button>') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-aviso">Nenhum modelo cadastrado para este município. As ferramentas de cota e perfil usam o modelo global.</div>') +
      '<div class="rl-msg" id="rlm-msg" style="margin:6px 0"></div>' +
      '<h3 style="font-size:13px;margin:12px 0 4px">' + (ed ? 'Alterar o modelo “' + E(ed.nome) + '”' : 'Cadastrar modelo') + '</h3><div class="rl-form">' +
        '<label>Nome<input type="text" id="rlm-nome" maxlength="80" value="' + v('nome') + '" placeholder="ex.: MDT 2024 (aerolevantamento)"></label>' +
        '<label>Tipo<select id="rlm-tipo">' + sel('tipo', [['MDT', 'MDT — modelo digital de terreno'], ['MDS', 'MDS — modelo digital de superfície']]) + '</select></label>' +
        '<label>Formato<select id="rlm-formato">' + sel('formato', [['geotiff', 'Arquivo GeoTIFF'], ['blocos', 'Blocos PNG {z}/{x}/{y}']]) + '</select></label>' +
        '<label class="rl-larga">Endereço (https)<input type="url" id="rlm-url" maxlength="600" value="' + v('url') + '" placeholder="https://…/mdt.tif   ou   https://…/{z}/{x}/{y}.png"></label>' +
        '<label class="rl-blo">Codificação dos blocos<select id="rlm-cod">' + sel('codificacao', [['terrarium', 'terrarium'], ['mapbox', 'mapbox (Terrain-RGB)']]) + '</select></label>' +
        '<label class="rl-blo">Zoom de leitura dos blocos (5 a 20)<input type="number" id="rlm-zoom" min="5" max="20" step="1" value="' + v('zoom', 14) + '"></label>' +
        '<label>Fonte (aparece no crédito e no CSV)<input type="text" id="rlm-fonte" maxlength="200" value="' + v('fonte') + '" placeholder="ex.: aerolevantamento de 2024, empresa X"></label>' +
        '<label>Datum vertical<input type="text" id="rlm-datum" maxlength="80" value="' + v('datum_vertical') + '" placeholder="ex.: Imbituba"></label>' +
        '<label>Ordem na lista<input type="number" id="rlm-ordem" min="0" max="999" step="1" value="' + v('ordem', 0) + '"></label>' +
        '<label class="rl-larga">Observação<input type="text" id="rlm-obs" maxlength="500" value="' + v('observacao') + '"></label>' +
        '<label class="rl-larga" style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="rlm-ativo"' + (!ed || ed.ativo ? ' checked' : '') + '> Ativo (aparece para os usuários na escolha do modelo)</label>' +
        '<div class="cdt-acoes rl-larga"><button class="cdt-b cdt-pri" id="rlm-ok">' + (ed ? 'Gravar alteração' : 'Cadastrar') + '</button><button class="cdt-b" id="rlm-testar">Testar leitura antes de gravar</button>' + (ed ? '<button class="cdt-b" id="rlm-novo">Cancelar alteração</button>' : '') + '</div></div>';
    const g = i => folha.querySelector('#' + i), msg = (t, erro) => { const m = g('rlm-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); if (t) m.scrollIntoView({ block: 'nearest' }); };
    const blo = () => folha.querySelectorAll('.rl-blo').forEach(l => { l.style.display = g('rlm-formato').value === 'blocos' ? '' : 'none'; }); g('rlm-formato').onchange = blo; blo();
    const ler = () => ({ nome: g('rlm-nome').value, tipo: g('rlm-tipo').value, formato: g('rlm-formato').value, url: g('rlm-url').value.trim(), codificacao: g('rlm-cod').value, zoom: Number(g('rlm-zoom').value), fonte: g('rlm-fonte').value,
                         datum_vertical: g('rlm-datum').value, observacao: g('rlm-obs').value, ordem: g('rlm-ordem').value, ativo: g('rlm-ativo').checked });
    const testar = async (mod, bt) => { bt.disabled = true; msg('Testando a leitura de “' + (mod.nome || 'modelo') + '”…'); try { msg('“' + (mod.nome || 'modelo') + '”: ' + await this._testar(mod)); } catch (e) { msg('“' + (mod.nome || 'modelo') + '”: ' + e.message + '.', true); } bt.disabled = false; };
    g('rlm-testar').onclick = () => { const c = ler(); if (!/^https:\/\//.test(c.url)) return msg('O endereço precisa começar com https://', true); testar(Object.assign(c, { id: 'teste-' + Date.now() }), g('rlm-testar')); };
    if (ed) {      // F008: o modelo já cadastrado grava sozinho a cada mudança; Concluir grava o que faltar e volta à lista
      SalvamentoAutomatico.edicao({ raiz: folha.querySelector('.rl-form'), ok: g('rlm-ok'), nao: g('rlm-novo'), estadoApos: folha.querySelector('.rl-form .cdt-acoes'), ler: () => ({ dados: ler() }),
        salvar: d => this._reqMod('PUT', '/modelo/' + ed.id, d), concluir: gravou => this.abrirModelos(gravou ? 'Modelo alterado.' : null) }).estado.classList.add('rl-larga');
    } else g('rlm-ok').onclick = async () => {
      const bt = g('rlm-ok'); bt.disabled = true;
      try { await this._reqMod('POST', '/modelos', ler()); await this.abrirModelos('Modelo cadastrado.'); }
      catch (e) { bt.disabled = false; msg(e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.', true); }
    };
    folha.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => testar(ms.lista.find(m => String(m.id) === b.dataset.t), b); });
    folha.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => this.abrirModelos(null, +b.dataset.e); });
    folha.querySelectorAll('[data-x]').forEach(b => { b.onclick = async () => {
      const m = ms.lista.find(x => x.id === +b.dataset.x);
      if (!window.confirm('Excluir o cadastro do modelo “' + m.nome + '”? O arquivo na origem não é apagado.')) return;
      try { await this._reqMod('DELETE', '/modelo/' + m.id); await this.abrirModelos('Modelo “' + m.nome + '” excluído do cadastro.'); } catch (e) { msg(e.message, true); }
    }; });
  },
};
window.RelevoMapa = RelevoMapa;

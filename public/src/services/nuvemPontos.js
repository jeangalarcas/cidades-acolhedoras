/**
 * SGA — Nuvens de pontos 3D no mapa (F059: Planalto nº 11 e 12; Nova Prata NP34) · servidor: server/routes/nuvemPontos.js
 *
 * • O administrador cadastra e configura cada nuvem (janela "☁ Nuvens de pontos", barra Cadastro): nome, endereço (https) do
 *   arquivo COPC, sistema de referência quando o arquivo não informa, altitude de base, cor e tamanho de ponto de partida.
 *   O arquivo é lido pelo navegador, por partes, direto da origem (copcLeitor.js); o SGA não guarda os pontos.
 * • No mapa 3D (mapa3d.js), seção "Nuvens de pontos": ligar e desligar cada nuvem; cor do arquivo (RGB), altitude, intensidade
 *   ou classificação; tamanho do ponto; classes ligadas; nível de detalhe; contorno dos blocos (nós da octree do COPC).
 * • Blocos: só são lidos os que aparecem na tela, do mais grosseiro ao mais fino, até o limite de pontos escolhido; cada nível
 *   da octree acrescenta pontos novos (não repete os de cima).
 * • Área de interesse: polígono desenhado no mapa ou uma divisão do cadastro (bairro, distrito, setor, loteamento ou zona). Com
 *   ela, só entram os blocos contidos na área ou interceptados por ela; a opção "recortar" esconde também os pontos de fora.
 * • Ferramentas (sobre os pontos, nas coordenadas e altitudes do arquivo; contas em nuvemMedidas.js): coordenadas e atributos
 *   de um ponto, distância (horizontal, inclinada e desnível), altura entre dois pontos, área (em planta e inclinada), volume
 *   por grade sobre uma base (plano dos vértices, menor cota ou cota informada), perfil ao longo de uma linha (gráfico e CSV) e
 *   análise da área de interesse (quantidade, densidade, altitudes e classes). Volume, perfil e análise leem os blocos da
 *   região até o nível mais fino, dentro de um limite de 2 milhões de pontos lidos, e dizem até que nível foram.
 * • Desenho: three.js 0.188.0 (MIT) numa camada personalizada do MapLibre; descompressão dos blocos: laz-perf 0.0.7 (Hobu, Inc.,
 *   Apache-2.0; WebAssembly); coordenadas UTM → mapa pelo proj4 2.15.0 (malha por bloco, interpolada). Nomes das classes: tabela
 *   "ASPRS Standard Point Classes (Point Data Record Formats 6-10)" da especificação LAS 1.4 R15, traduzidos.
 * • A nuvem não acompanha o relevo do mapa 3D (relevo3d.js): ela é desenhada com a altitude de base no plano do mapa (padrão: a menor altitude do arquivo).
 */
window.NuvemPontos = {
  LAZ: 'https://unpkg.com/laz-perf@0.0.7/lib/web/', PROJ4_JS: 'https://unpkg.com/proj4@2.15.0/dist/proj4.js',
  CLASSES: { 0: 'Criado, nunca classificado', 1: 'Não classificado', 2: 'Terreno', 3: 'Vegetação baixa', 4: 'Vegetação média', 5: 'Vegetação alta', 6: 'Edificação', 7: 'Ponto baixo (ruído)',
    9: 'Água', 10: 'Trilho', 11: 'Superfície de via', 13: 'Fio de guarda (para-raios)', 14: 'Fio condutor (fase)', 15: 'Torre de transmissão', 16: 'Conector entre fio e estrutura',
    17: 'Tabuleiro de ponte', 18: 'Ruído alto', 19: 'Estrutura suspensa', 20: 'Terreno ignorado', 21: 'Neve', 22: 'Exclusão temporal' },
  COR_CLASSE: { 0: [154, 160, 166], 1: [184, 188, 194], 2: [160, 112, 60], 3: [154, 209, 111], 4: [76, 175, 80], 5: [27, 122, 52], 6: [217, 83, 79], 7: [255, 0, 255], 9: [47, 128, 237], 10: [107, 107, 107],
    11: [68, 76, 85], 13: [242, 201, 76], 14: [242, 153, 74], 15: [142, 68, 173], 16: [195, 155, 211], 17: [127, 140, 141], 18: [255, 102, 204], 19: [22, 160, 133], 20: [200, 162, 122], 21: [232, 244, 255], 22: [85, 85, 85] },
  RAMPA: [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]],             // altitude e intensidade: do mais baixo ao mais alto
  COR_NIVEL: [0xd62728, 0xff7f0e, 0xe6c700, 0x2ca02c, 0x17becf, 0x1f77b4, 0x9467bd, 0x8c564b],
  CORES: { rgb: 'Cor do arquivo (RGB)', elevacao: 'Altitude', intensidade: 'Intensidade', classificacao: 'Classificação' },
  ORCAMENTOS: [500000, 1000000, 2000000, 4000000], LIMITE_REGIAO: 2000000, ALVO_PX: 1.5, MAX_LEITURAS: 4,
  CAMADAS_AREA: { bairros: 'Bairro', distritos: 'Distrito', setores: 'Setor', loteamentos: 'Loteamento', zonas: 'Zona' },
  FERRAMENTAS: { ponto: ['📍 Coordenadas', 'Clique num ponto da nuvem: coordenadas, altitude e atributos'], distancia: ['📏 Distância', 'Clique dois ou mais pontos: distância horizontal, inclinada e desnível'],
    altura: ['↕ Altura', 'Clique a base e o topo: altura (diferença de altitude) entre os dois pontos'], area: ['▱ Área', 'Clique três ou mais pontos e conclua: área em planta e inclinada'],
    volume: ['⛰ Volume', 'Clique o contorno (três ou mais pontos) e conclua: volume acima e abaixo da base'], perfil: ['📈 Perfil', 'Clique dois ou mais pontos e conclua: perfil dos pontos ao longo da linha'] },
  _cfg: null, _mp: null, _sec: null, _abertas: new Map(), _libs: null, _T: null, _laz: null, _renderer: null, _camera: null, _M: null, _mAnt: '', _tAt: null, _lendo: 0,
  _orcamento: 1000000, _versao: 0, _blocos: false, _ocultas: new Set(), _area: null, _recortar: false, _modo: null, _med: null, _res: null, _op: { base: 'plano', cota: '', celula: '', modoVol: 'media', largura: 1 },
  _C() { return window.CadastroMapa; }, _G() { return window.NuvemMedidas; }, _L() { return window.CopcLeitor; },
  esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  num(v, d) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d == null ? 0 : d, maximumFractionDigits: d == null ? 2 : d }); },
  nomeClasse(c) { return this.CLASSES[c] || (c >= 64 ? 'Definida pelo usuário' : 'Reservada'); },
  corClasse(c) { return this.COR_CLASSE[c] || [128, 128, 128]; },
  epsgAceito(n) { return Number.isInteger(n) && ((n >= 31978 && n <= 31985) || (n >= 32718 && n <= 32725)); },
  nomeEpsg(n) { return n >= 31978 && n <= 31985 ? 'SIRGAS 2000 / UTM ' + (n - 31960) + 'S' : n >= 32718 && n <= 32725 ? 'WGS 84 / UTM ' + (n - 32700) + 'S' : 'EPSG:' + n; },
  defProj(n) { return n >= 32718 ? '+proj=utm +zone=' + (n - 32700) + ' +south +datum=WGS84 +units=m +no_defs' : '+proj=utm +zone=' + (n - 31960) + ' +south +ellps=GRS80 +units=m +no_defs'; },
  _base() { const C = this._C(); return C._API + '/api/nuvens/' + C._ibge; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  async listar() { this._cfg = await this._req('GET', '/nuvens'); return this._cfg; },
  _css() {
    if (document.getElementById('nuv-css')) return;
    const s = document.createElement('style'); s.id = 'nuv-css';
    s.textContent = ['#m3d-nuv{border-top:1px solid #d5dbd8;margin-top:6px;padding-top:5px}', '#m3d-nuv .lin{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:3px 0}', '#m3d-nuv label{cursor:pointer}',
      '#m3d-nuv select{font:inherit;font-size:12px;max-width:170px}', '#m3d-nuv .sub{margin:2px 0 4px 18px}', '#m3d-nuv .err{color:#b23b00}', '#m3d-nuv .cz{color:#556}', '#m3d-nuv button.on{background:#1d6b4a;border-color:#1d6b4a;color:#fff}',
      '#m3d-nuv .cl{display:inline-flex;align-items:center;margin-right:8px}', '#m3d-nuv .qd{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 3px;border:1px solid rgba(0,0,0,.3)}',
      '#nuv-res{border:1px solid #d5dbd8;border-radius:6px;padding:5px 7px;margin:5px 0;background:#fbfcfb}', '#nuv-res table{border-collapse:collapse}', '#nuv-res td{padding:1px 6px 1px 0;vertical-align:top}',
      '#nuv-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2}', '#nuv-svg text{font:600 12px system-ui,sans-serif;paint-order:stroke;stroke:#fff;stroke-width:3px;fill:#111}',
      '#nuv-perfil{position:absolute;left:320px;right:10px;bottom:28px;z-index:6;background:rgba(255,255,255,.97);color:#1b2a22;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.3);padding:6px 10px;font-size:12.5px}',
      '@media (max-width:899px){#nuv-perfil{left:10px}}', '#nuv-perfil canvas{width:100%;height:190px;display:block;cursor:crosshair}', '#nuv-perfil .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
      '#nuv-perfil button{font:inherit;font-size:12px;padding:3px 8px;border-radius:5px;border:1px solid #b9c6bf;background:#fff;cursor:pointer}',
      '#nuv-janela table{border-collapse:collapse;width:100%;font-size:12.5px}', '#nuv-janela th,#nuv-janela td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:middle}',
      '#nuv-janela .lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}', '#nuv-janela .err{color:#b23b00}', '#nuv-janela .ok{color:#1f6f43}',
      '#nuv-janela .nuv-form{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '#nuv-janela .nuv-form label{display:flex;flex-direction:column;gap:2px;font-size:12px;flex:1;min-width:150px}',
      '#nuv-janela .nuv-form label.cx{flex-direction:row;align-items:center;flex:none;min-width:0}', '#nuv-janela input[type=text],#nuv-janela input[type=url],#nuv-janela input[type=number],#nuv-janela select{font:inherit;padding:3px 5px;border:1px solid #bbb;border-radius:4px}'].join('');
    document.head.appendChild(s);
  },

  /* ── bibliotecas ──────────────────────────────────────────────────────── */
  _script(url, g) {
    return new Promise((ok, no) => {
      if (window[g]) return ok();
      const s = document.createElement('script'); s.src = url; s.onload = () => (window[g] ? ok() : no(new Error('biblioteca sem ' + g))); s.onerror = () => no(new Error('falha ao buscar ' + url));
      document.head.appendChild(s);
    });
  },
  /** proj4 e laz-perf (bastam para ler e conferir um arquivo); com desenho = true, também o three.js */
  _carregarLibs(desenho) {
    if (!this._libs) this._libs = (async () => {
      await Promise.all([this._script(this.PROJ4_JS, 'proj4'), this._script(this.LAZ + 'laz-perf.js', 'createLazPerf')]);
      this._laz = await window.createLazPerf({ locateFile: f => this.LAZ + f });
    })().catch(e => { this._libs = null; throw Object.assign(new Error('não foi possível carregar o leitor da nuvem de pontos (sem internet?)'), { causa: e }); });
    if (!desenho) return this._libs;
    if (!this._libT) this._libT = this._libs.then(async () => { this._T = await import('three'); })
      .catch(e => { this._libT = null; throw e.causa ? e : Object.assign(new Error('não foi possível carregar o desenho 3D (sem internet?)'), { causa: e }); });
    return this._libT;
  },

  /* ── contas de tela (matriz do MapLibre: Mercator 0..1 → recorte) ─────── */
  _mul(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) o[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3];
    return o;
  },
  _tamTela() { const c = this._mp.getCanvas(); return [c.clientWidth || c.width, c.clientHeight || c.height]; },
  /** ponto em Mercator → [x, y] em pixels da tela e w (distância à câmera); null atrás da câmera */
  _tela(m, x, y, z, W, H) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]; if (!(w > 0)) return null;
    return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2 * W, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * H, w];
  },
  _mercDe(lon, lat) { const mc = window.maplibregl.MercatorCoordinate.fromLngLat([lon, lat], 0); return [mc.x, mc.y, mc.meterInMercatorCoordinateUnits()]; },

  /* ── abrir a nuvem e georreferenciar os blocos ────────────────────────── */
  /** lê o cabeçalho e a hierarquia do arquivo; devolve { N, epsg, tr } ou lança com a razão */
  async _abrirArquivo(url, epsgCadastro) {
    await this._carregarLibs(false);
    const N = await this._L().abrir(this._L().fontePorUrl(url));
    const epsg = epsgCadastro || N.info.epsg;
    if (!this.epsgAceito(epsg)) throw Object.assign(new Error(epsg ? 'o arquivo está em EPSG:' + epsg + ', que o SGA não desenha: use SIRGAS 2000 / UTM sul (EPSG:31978 a 31985) ou WGS 84 / UTM sul (EPSG:32718 a 32725)'
      : 'o arquivo não informa o sistema de referência: o administrador informa o EPSG no cadastro da nuvem'), { semEpsg: !epsg, N });
    return { N, epsg, tr: window.proj4(this.defProj(epsg), 'EPSG:4326') };
  },
  /** malha do bloco: Mercator nos vértices de uma grade sobre o quadrado do bloco (lado da malha de até 250 m) */
  _geo(nv, no) {
    const L = no.limites, G = Math.min(17, Math.max(5, Math.ceil(L.lado / 250) + 1)), mx = new Float64Array(G * G), my = new Float64Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const ll = nv.tr.forward([L.min[0] + i / (G - 1) * L.lado, L.min[1] + j / (G - 1) * L.lado]), m = this._mercDe(ll[0], ll[1]);
      mx[j * G + i] = m[0]; my[j * G + i] = m[1];
    }
    const c = nv.tr.forward([L.min[0] + L.lado / 2, L.min[1] + L.lado / 2]), m0 = this._mercDe(c[0], c[1]);
    return { G, mx, my, ox: m0[0], oy: m0[1], s: m0[2] };
  },
  /** E, N (UTM do arquivo) → Mercator, pela malha do bloco (interpolação bilinear) */
  _mercNoBloco(g, L, e, n) {
    const G = g.G; let u = (e - L.min[0]) / L.lado * (G - 1), v = (n - L.min[1]) / L.lado * (G - 1);
    u = u < 0 ? 0 : u > G - 1 ? G - 1 : u; v = v < 0 ? 0 : v > G - 1 ? G - 1 : v;
    let i = Math.floor(u), j = Math.floor(v); if (i > G - 2) i = G - 2; if (j > G - 2) j = G - 2;
    const fu = u - i, fv = v - j, k = j * G + i, a = (1 - fu) * (1 - fv), b = fu * (1 - fv), c = (1 - fu) * fv, d = fu * fv;
    return [g.mx[k] * a + g.mx[k + 1] * b + g.mx[k + G] * c + g.mx[k + G + 1] * d, g.my[k] * a + g.my[k + 1] * b + g.my[k + G] * c + g.my[k + G + 1] * d];
  },
  _reg(nv, no) {
    let r = nv.nos.get(no.chave);
    if (!r) { const g = this._geo(nv, no); r = { no, geo: g, mat: Float64Array.from([g.s, 0, 0, 0, 0, g.s, 0, 0, 0, 0, g.s, 0, g.ox, g.oy, 0, 1]), estado: 'novo', dados: null, cena: null, pts: null, caixa: null, pos: null, idx: null, mostrar: false, usado: 0 }; nv.nos.set(no.chave, r); }
    return r;
  },
  /** altitudes do bloco limitadas às do arquivo (o cubo da octree é bem mais alto que os dados) */
  _zDoBloco(nv, no) { const I = nv.N.info, a = Math.max(no.limites.min[2], I.min[2]), b = Math.min(no.limites.max[2], I.max[2]); return b >= a ? [a, b] : [no.limites.min[2], no.limites.max[2]]; },
  /** bloco contra a tela: fora = não aparece; px = espaçamento dos pontos do bloco em pixels (Infinity quando a câmera está dentro dele) */
  _verNo(nv, r, W, H) {
    const m = this._M, g = r.geo, G = g.G, z = this._zDoBloco(nv, r.no), s = g.s;
    let ex = 0, dx = 0, ab = 0, ac = 0, at = 0;
    for (const k of [0, G - 1, G * (G - 1), G * G - 1]) for (const zz of z) {
      const x = g.mx[k], y = g.my[k], zc = (zz - nv.zBase) * s;
      const cx = m[0] * x + m[4] * y + m[8] * zc + m[12], cy = m[1] * x + m[5] * y + m[9] * zc + m[13], cw = m[3] * x + m[7] * y + m[11] * zc + m[15];
      if (cw <= 0) at++; if (cx < -cw) ex++; if (cx > cw) dx++; if (cy < -cw) ab++; if (cy > cw) ac++;
    }
    if (at === 8 || ex === 8 || dx === 8 || ab === 8 || ac === 8) return { fora: true, px: 0 };
    const zc = ((z[0] + z[1]) / 2 - nv.zBase) * s, p0 = this._tela(m, g.ox, g.oy, zc, W, H);
    if (!p0 || at) return { fora: false, px: Infinity };
    let ppm = 0;
    for (const d of [[s, 0, 0], [0, s, 0], [0, 0, s]]) { const p = this._tela(m, g.ox + d[0], g.oy + d[1], zc + d[2], W, H); if (!p) return { fora: false, px: Infinity }; ppm = Math.max(ppm, Math.hypot(p[0] - p0[0], p[1] - p0[1])); }
    return { fora: false, px: nv.N.info.espacamento / Math.pow(2, r.no.d) * ppm };
  },

  /* ── cores e montagem dos pontos de um bloco ──────────────────────────── */
  _rampa(t, o, k) {
    const R = this.RAMPA, n = R.length - 1; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i, a = R[i], b = R[i + 1];
    o[k] = a[0] + (b[0] - a[0]) * f; o[k + 1] = a[1] + (b[1] - a[1]) * f; o[k + 2] = a[2] + (b[2] - a[2]) * f;
  },
  /** modo de cor que vale para a nuvem: sem cor no arquivo, "RGB" vira altitude */
  _corEfetiva(nv) { return nv.cor === 'rgb' && nv.temCor === false ? 'elevacao' : nv.cor; },
  _areaUTM(nv) {
    const a = this._area; if (!a) return null;
    if (!a.utm.has(nv.epsg)) a.utm.set(nv.epsg, a.lonlat.map(p => p.map(an => an.map(v => nv.tr.inverse([v[0], v[1]])))));
    return a.utm.get(nv.epsg);
  },
  _montar(nv, r) {
    const T = this._T, I = nv.N.info, d = r.dados, L = r.no.limites, g = r.geo, n = d.n, G = this._G();
    const area = this._recortar ? this._areaUTM(nv) : null, modo = this._corEfetiva(nv), oc = this._ocultas;
    const pos = new Float32Array(n * 3), cor = new Uint8Array(n * 3), idx = new Uint32Array(n);
    const zr = I.max[2] - I.min[2] || 1, ir = (nv.int[1] - nv.int[0]) || 1, d16 = nv.cor16;
    let k = 0;
    for (let i = 0; i < n; i++) {
      const cl = d.classe[i]; if (oc.has(cl)) continue;
      const e = d.xyz[i * 3] * I.escala[0] + I.desloc[0], nn = d.xyz[i * 3 + 1] * I.escala[1] + I.desloc[1], z = d.xyz[i * 3 + 2] * I.escala[2] + I.desloc[2];
      if (area && !G.dentroArea(area, e, nn)) continue;
      const m = this._mercNoBloco(g, L, e, nn);
      pos[k * 3] = (m[0] - g.ox) / g.s; pos[k * 3 + 1] = (m[1] - g.oy) / g.s; pos[k * 3 + 2] = z - nv.zBase;
      if (modo === 'rgb') { cor[k * 3] = d16 ? d.cor[i * 3] >> 8 : d.cor[i * 3]; cor[k * 3 + 1] = d16 ? d.cor[i * 3 + 1] >> 8 : d.cor[i * 3 + 1]; cor[k * 3 + 2] = d16 ? d.cor[i * 3 + 2] >> 8 : d.cor[i * 3 + 2]; }
      else if (modo === 'classificacao') { const c = this.corClasse(cl); cor[k * 3] = c[0]; cor[k * 3 + 1] = c[1]; cor[k * 3 + 2] = c[2]; }
      else if (modo === 'intensidade') this._rampa((d.intensidade[i] - nv.int[0]) / ir, cor, k * 3);
      else this._rampa((z - I.min[2]) / zr, cor, k * 3);
      idx[k++] = i;
    }
    r.pos = pos.subarray(0, k * 3); r.idx = idx.subarray(0, k); r.nVis = k;
    this._cena(nv, r);
    if (r.pts) { r.cena.remove(r.pts); r.pts.geometry.dispose(); r.pts = null; }
    if (k) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(r.pos, 3)); geo.setAttribute('color', new T.BufferAttribute(cor.subarray(0, k * 3), 3, true));
      r.pts = new T.Points(geo, nv.material); r.pts.frustumCulled = false; r.cena.add(r.pts);
    }
    r.montado = this._versao;
  },
  /** cena do bloco, com o contorno do cubo (limitado às altitudes do arquivo) na cor do nível */
  _cena(nv, r) {
    if (r.cena) return;
    const T = this._T, g = r.geo, L = r.no.limites, z = this._zDoBloco(nv, r.no), c = [];
    for (const zz of z) for (const [e, n] of [[L.min[0], L.min[1]], [L.max[0], L.min[1]], [L.max[0], L.max[1]], [L.min[0], L.max[1]]]) { const m = this._mercNoBloco(g, L, e, n); c.push([(m[0] - g.ox) / g.s, (m[1] - g.oy) / g.s, zz - nv.zBase]); }
    const v = []; for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) v.push(...c[a], ...c[b]);
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(v), 3));
    r.caixa = new T.LineSegments(geo, new T.LineBasicMaterial()); r.caixa.material.color.setHex(this.COR_NIVEL[Math.min(r.no.d, this.COR_NIVEL.length - 1)], T.LinearSRGBColorSpace); r.caixa.frustumCulled = false; r.caixa.visible = this._blocos;
    r.cena = new T.Scene(); r.cena.add(r.caixa);
  },
  _soltar(r) {
    if (r.pts) { r.pts.geometry.dispose(); r.pts = null; }
    if (r.caixa) { r.caixa.geometry.dispose(); r.caixa.material.dispose(); r.caixa = null; }
    r.cena = null; r.pos = null; r.idx = null; r.dados = null; r.estado = 'novo'; r.mostrar = false;
  },
  /** o que muda em todos os blocos (cor, classes, recorte, base): monta de novo os que estão na tela */
  _remontar() { this._versao = (this._versao || 0) + 1; for (const nv of this._abertas.values()) for (const r of nv.nos.values()) if (r.mostrar && r.estado === 'pronto') this._montar(nv, r); this._repintar(); },
  _repintar() { if (this._mp) this._mp.triggerRepaint(); },

  /* ── camada do MapLibre ───────────────────────────────────────────────── */
  _camada() {
    const self = this;
    return { id: 'nuvens-3d', type: 'custom', renderingMode: '3d',
      onAdd(map, gl) {
        const T = self._T;
        self._camera = new T.Camera();
        self._renderer = new T.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        self._renderer.autoClear = false; self._renderer.outputColorSpace = T.LinearSRGBColorSpace;   // as cores do arquivo saem como estão
      },
      render(gl, args) {
        if (!self._renderer) return;
        // modo globo (F056): enquanto o mapa é esfera (abaixo do zoom 12) a matriz é a do globo; os pontos, postos no plano, não são desenhados nem lidos
        if (args.defaultProjectionData.projectionTransition > 0) return;
        const m = args.defaultProjectionData.mainMatrix, chave = Array.prototype.join.call(m, ',');
        self._M = Float64Array.from(m);
        if (chave !== self._mAnt) { self._mAnt = chave; self._agendar(); }
        const dpr = window.devicePixelRatio || 1;
        self._renderer.resetState();
        for (const nv of self._abertas.values()) {
          if (!nv.ligada || !nv.N || !nv.material) continue;
          nv.material.size = nv.tam * dpr;
          for (const r of nv.nos.values()) {
            if (!r.mostrar || !r.cena) continue;
            if (r.caixa) r.caixa.visible = self._blocos;
            if (!r.pts && !self._blocos) continue;
            self._camera.projectionMatrix.fromArray(self._mul(self._M, r.mat));
            self._renderer.render(r.cena, self._camera);
          }
        }
        self._renderer.resetState();
        self._desenharMedida();
      },
      onRemove() { if (self._renderer) { try { self._renderer.dispose(); } catch (_) {} } self._renderer = null; } };
  },
  _agendar(ja) { if (this._tAt) { if (!ja) return; clearTimeout(this._tAt); } this._tAt = setTimeout(() => { this._tAt = null; this._atualizar(); }, ja ? 0 : 120); },

  /* ── escolha dos blocos (do mais grosseiro ao mais fino, dentro do limite de pontos) ── */
  _atualizar() {
    const mp = this._mp; if (!mp || !this._M || !this._T) return;
    const [W, H] = this._tamTela(), G = this._G(), L = this._L(), escolha = [];
    for (const nv of this._abertas.values()) {
      if (!nv.ligada || !nv.N || nv.abrindo) continue;
      const area = this._areaUTM(nv), raiz = nv.N.nos.get('0-0-0-0'), fila = raiz ? [raiz] : [];
      while (fila.length) {
        const no = fila.shift(), lm = no.limites;
        if (area && !G.retanguloTocaArea(area, lm.min[0], lm.min[1], lm.max[0], lm.max[1])) continue;
        const r = this._reg(nv, no), v = this._verNo(nv, r, W, H);
        if (v.fora) continue;
        if (no.pontos > 0) escolha.push({ nv, r, px: v.px });
        if (v.px > this.ALVO_PX) { const f = L.filhosLidos(nv.N, no); if (f.falta) this._lerFilhos(nv, no); for (const x of f.filhos) fila.push(x); }
      }
    }
    escolha.sort((a, b) => b.px - a.px || a.r.no.d - b.r.no.d);
    const antes = new Set(); for (const nv of this._abertas.values()) for (const r of nv.nos.values()) if (r.mostrar) { antes.add(r); r.mostrar = false; }
    let total = 0, cortou = false; const agora = Date.now(), fila = [];
    this._est = { blocos: 0, pontos: 0, lendo: 0, niveis: [Infinity, -Infinity], cortou: false };
    for (const c of escolha) {
      if (total + c.r.no.pontos > this._orcamento && total > 0) { cortou = true; continue; }
      total += c.r.no.pontos; c.r.mostrar = true; c.r.usado = agora;
      if (c.r.estado === 'novo') fila.push(c); else if (c.r.estado === 'lendo') this._est.lendo++;
      else if (c.r.estado === 'pronto') { if (c.r.montado !== this._versao || !c.r.cena) this._montar(c.nv, c.r); this._est.blocos++; this._est.pontos += c.r.nVis; this._est.niveis[0] = Math.min(this._est.niveis[0], c.r.no.d); this._est.niveis[1] = Math.max(this._est.niveis[1], c.r.no.d); }
    }
    this._est.cortou = cortou; this._est.lendo += fila.length;
    for (const c of fila) { if (this._lendo >= this.MAX_LEITURAS) break; this._lerNo(c.nv, c.r); }
    this._limparMemoria();
    this._pintarEstado(); this._repintar();
  },
  async _lerFilhos(nv, no) {
    const k = 'f' + no.chave; if (nv.pend.has(k)) return; nv.pend.add(k);
    try { await this._L().carregarFilhos(nv.N, no); } catch (e) { nv.erro = e.message; }
    nv.pend.delete(k); this._agendar();
  },
  /** dados do bloco (lidos uma vez); o primeiro bloco lido (o raiz) diz se há cor, se ela vem em 16 bits e a faixa da intensidade */
  async _dados(nv, r) {
    if (r.dados) return r.dados;
    if (!r.lendo) r.lendo = (async () => {
      const d = await this._L().lerNo(nv.N, r.no, this._laz);
      if (nv.temCor == null && d.n) {
        let mc = 0, a = Infinity, b = -Infinity;
        if (d.cor) for (let i = 0; i < d.cor.length; i++) if (d.cor[i] > mc) mc = d.cor[i];
        for (let i = 0; i < d.n; i++) { const t = d.intensidade[i]; if (t < a) a = t; if (t > b) b = t; }
        nv.temCor = mc > 0; nv.cor16 = mc > 255; nv.int = [a, b];
      }
      for (let i = 0; i < d.n; i++) nv.classes.set(d.classe[i], (nv.classes.get(d.classe[i]) || 0) + 1);
      r.dados = d; r.lendo = null; return d;
    })().catch(e => { r.lendo = null; throw e; });
    return r.lendo;
  },
  async _lerNo(nv, r) {
    r.estado = 'lendo'; this._lendo++;
    const nc = nv.classes.size, tc = nv.temCor;
    try { await this._dados(nv, r); r.estado = 'pronto'; }
    catch (e) { r.estado = 'erro'; r.erro = e.message; nv.erro = e.message; }
    this._lendo--;
    if (this._abertas.get(nv.d.id) !== nv) return;
    if (nv.classes.size !== nc || nv.temCor !== tc) this._pintarSecao();
    this._agendar(true);
  },
  /** guarda na memória até o dobro do limite de pontos; solta primeiro os blocos há mais tempo fora da tela */
  _limparMemoria() {
    const velhos = []; let total = 0;
    for (const nv of this._abertas.values()) for (const r of nv.nos.values()) if (r.dados) { total += r.dados.n; if (!r.mostrar && r.no.d > 0) velhos.push(r); }
    if (total <= this._orcamento * 2) return;
    velhos.sort((a, b) => a.usado - b.usado);
    for (const r of velhos) { if (total <= this._orcamento * 2) break; total -= r.dados.n; this._soltar(r); }
  },

  /* ── no mapa 3D ───────────────────────────────────────────────────────── */
  /** chamado pelo mapa 3D quando ele carrega; op: { nuvem } para abrir já ligada */
  async ligar(mp, sec, op) {
    this.desligar(); this._mp = mp; this._sec = sec;
    this._css();
    try { await this.listar(); }
    catch (e) { if (sec) sec.innerHTML = e.status === 503 || e.status === 403 ? '' : '<div class="err">Nuvens de pontos: ' + this.esc(e.message) + '</div>'; return; }
    if (this._mp !== mp) return;
    this._pintarSecao();
    if (op && op.nuvem) await this.alternar(op.nuvem, true, true);
  },
  desligar() {
    clearTimeout(this._tAt); this._tAt = null;
    for (const nv of this._abertas.values()) { for (const r of nv.nos.values()) this._soltar(r); if (nv.material) nv.material.dispose(); }
    this._abertas = new Map(); this._mp = null; this._sec = null; this._renderer = null; this._M = null; this._mAnt = ''; this._modo = null; this._med = null; this._res = null; this._area = null; this._recortar = false;
    this._ocultas = new Set(); this._est = null;
    for (const id of ['nuv-svg', 'nuv-perfil']) { const x = document.getElementById(id); if (x) x.remove(); }
  },
  async alternar(id, ligar, ir) {
    const mp = this._mp; if (!mp) return;
    id = Number(id);
    const d = this._cfg.nuvens.find(x => x.id === id); if (!d) return;
    let nv = this._abertas.get(id);
    if (!ligar) {
      if (nv) { for (const r of nv.nos.values()) this._soltar(r); if (nv.material) nv.material.dispose(); this._abertas.delete(id); }
      if (this._med && this._med.nv === nv) this.ferramenta(null);      // a medida era sobre esta nuvem
      this._pintarSecao(); this._agendar(true); this._repintar(); return;
    }
    if (nv && (nv.N || nv.abrindo)) return;
    if (nv) this._abertas.delete(id);                         // tentativa anterior falhou: tenta de novo
    nv = { d, ligada: true, N: null, epsg: null, tr: null, zBase: 0, cor: d.cor, tam: d.tamanho_ponto, nos: new Map(), pend: new Set(), classes: new Map(), temCor: null, cor16: false, int: [0, 1], erro: null, abrindo: true, material: null };
    this._abertas.set(id, nv); this._pintarSecao();
    try {
      await this._carregarLibs(true);
      const a = await this._abrirArquivo(d.url, d.epsg);
      if (this._mp !== mp || this._abertas.get(id) !== nv) return;
      Object.assign(nv, a, { zBase: d.z_base != null ? d.z_base : a.N.info.min[2] });
      // o bloco raiz (amostra da nuvem inteira) é lido primeiro: diz se há cor, se ela vem em 16 bits e a faixa da intensidade
      const raiz = a.N.nos.get('0-0-0-0'); if (raiz) { const r0 = this._reg(nv, raiz); await this._dados(nv, r0); r0.estado = 'pronto'; }
      if (this._mp !== mp || this._abertas.get(id) !== nv) return;
      nv.abrindo = false;
      nv.material = new this._T.PointsMaterial({ size: nv.tam, sizeAttenuation: false, vertexColors: true });
      if (!mp.getLayer('nuvens-3d')) mp.addLayer(this._camada());
      this._pintarSecao(); this._repintar(); this._agendar(true);
      if (ir) this.irPara(id);
    } catch (e) { nv.abrindo = false; nv.ligada = false; nv.erro = e.message; if (this._abertas.get(id) === nv) this._pintarSecao(); }
  },
  /** retângulo da nuvem em graus: [oeste, sul, leste, norte] */
  _caixaGraus(nv) {
    const I = nv.N.info; let w = 180, s = 90, l = -180, n = -90;
    for (const [e, nn] of [[I.min[0], I.min[1]], [I.max[0], I.min[1]], [I.max[0], I.max[1]], [I.min[0], I.max[1]]]) { const p = nv.tr.forward([e, nn]); w = Math.min(w, p[0]); l = Math.max(l, p[0]); s = Math.min(s, p[1]); n = Math.max(n, p[1]); }
    return [w, s, l, n];
  },
  irPara(id) { const nv = this._abertas.get(Number(id)); if (!nv || !nv.N || !this._mp) return; const c = this._caixaGraus(nv); this._mp.fitBounds([[c[0], c[1]], [c[2], c[3]]], { padding: 60, maxZoom: 20, duration: 500 }); },

  /* ── painel ───────────────────────────────────────────────────────────── */
  _pintarEstado() {
    const s = this._sec && this._sec.querySelector('#nuv-st'); if (!s) return;
    const e = this._est, er = [...this._abertas.values()].filter(nv => nv.erro && nv.N).map(nv => nv.erro);
    if (!e) { s.textContent = ''; return; }
    s.textContent = (e.blocos ? this.num(e.blocos, 0) + ' bloco(s) na tela, ' + (e.niveis[0] === e.niveis[1] ? 'nível ' + e.niveis[0] : 'níveis ' + e.niveis[0] + ' a ' + e.niveis[1]) + ' · ' + this.num(e.pontos, 0) + ' pontos' : 'Nenhum bloco na tela') +
      (e.lendo ? ' · lendo ' + e.lendo + '…' : '') + (e.cortou ? ' · limite de pontos atingido: aproxime ou aumente o detalhe' : '') + (er.length ? ' · falha ao ler: ' + er[0] : '');
    s.dataset.lendo = e.lendo ? '1' : '0';
  },
  _pintarSecao() {
    const sec = this._sec; if (!sec || !this._cfg) return;
    const E = x => this.esc(x), adm = this._cfg.admin, lista = this._cfg.nuvens.filter(n => n.ativa !== false);
    if (!lista.length && !adm) { sec.innerHTML = ''; return; }
    const ab = [...this._abertas.values()].filter(nv => nv.N && nv.ligada && !nv.abrindo);
    let h = '<div class="lin"><b>☁ Nuvens de pontos</b><button id="nuv-ger" title="Lista das nuvens' + (adm ? ', cadastro e configuração' : '') + '">' + (adm ? 'Gerenciar…' : 'Lista…') + '</button></div>';
    h += lista.length ? lista.map(n => {
      const nv = this._abertas.get(n.id), on = !!nv && (nv.ligada || nv.abrindo);
      let l = '<div class="lin"><label><input type="checkbox" data-nuv="' + n.id + '"' + (on ? ' checked' : '') + '> ' + E(n.nome) + (n.info && n.info.pontos != null ? ' <span class="cz">(' + this.num(n.info.pontos, 0) + ' pts)</span>' : '') + '</label>' +
        (nv && nv.N ? '<button data-ir="' + n.id + '" title="Enquadrar a nuvem">🎯</button>' : '') + '</div>';
      if (nv && nv.abrindo) l += '<div class="sub cz">Lendo o arquivo…</div>';
      else if (nv && nv.erro && !nv.N) l += '<div class="sub err" data-erro="' + n.id + '">' + E(nv.erro) + '</div>';
      else if (nv && nv.N) {
        const ef = this._corEfetiva(nv);
        l += '<div class="sub"><div class="lin"><label for="nuv-cor-' + n.id + '">Cor</label><select id="nuv-cor-' + n.id + '" data-cor="' + n.id + '">' + Object.keys(this.CORES).map(k => '<option value="' + k + '"' + (k === nv.cor ? ' selected' : '') + '>' + E(this.CORES[k]) + '</option>').join('') + '</select></div>' +
          (nv.cor === 'rgb' && ef !== 'rgb' ? '<div class="cz" data-semcor="' + n.id + '">O arquivo não traz cor: desenhado pela altitude.</div>' : '') +
          '<div class="lin"><label for="nuv-tam-' + n.id + '">Ponto</label><input type="range" id="nuv-tam-' + n.id + '" data-tam="' + n.id + '" min="1" max="10" step="0.5" value="' + nv.tam + '" style="width:110px"><span data-tamv="' + n.id + '">' + this.num(nv.tam, 1) + ' px</span></div>' +
          '<div class="cz" data-info="' + n.id + '">' + E(this.nomeEpsg(nv.epsg)) + ' · altitudes de ' + this.num(nv.N.info.min[2], 2) + ' a ' + this.num(nv.N.info.max[2], 2) + ' m · base ' + this.num(nv.zBase, 2) + ' m</div></div>';
      }
      return l;
    }).join('') : '<div class="cz">Nenhuma nuvem cadastrada. Cadastre em "Gerenciar…".</div>';
    if (ab.length) {
      const cls = new Map(); for (const nv of ab) for (const [c, q] of nv.classes) cls.set(c, (cls.get(c) || 0) + q);
      h += '<div class="lin"><label for="nuv-orc">Detalhe</label><select id="nuv-orc" title="Limite de pontos na tela">' + this.ORCAMENTOS.map(o => '<option value="' + o + '"' + (o === this._orcamento ? ' selected' : '') + '>até ' + String(o / 1e6).replace('.', ',') + (o > 1e6 ? ' milhões' : ' milhão') + ' de pontos</option>').join('') + '</select></div>' +
        '<div class="lin"><label><input type="checkbox" id="nuv-blocos"' + (this._blocos ? ' checked' : '') + '> Mostrar os blocos</label></div>' +
        (cls.size ? '<div id="nuv-classes"><b>Classes</b> <span class="cz">(dos blocos lidos)</span><br>' + [...cls.keys()].sort((a, b) => a - b).map(c => '<label class="cl" title="Classe ' + c + '"><input type="checkbox" data-classe="' + c + '"' + (this._ocultas.has(c) ? '' : ' checked') + '>' +
          '<span class="qd" style="background:rgb(' + this.corClasse(c).join(',') + ')"></span>' + c + ' ' + E(this.nomeClasse(c)) + '</label>').join('') + '</div>' : '') +
        '<div class="lin" style="margin-top:6px"><b>Área de interesse</b></div>' + (this._area ? '<div data-area-nome>' + E(this._area.nome) + '</div>' : '<div class="cz">Sem área: aparecem os blocos de toda a nuvem.</div>') +
        '<div class="lin"><button id="nuv-area-des" class="' + (this._modo === 'desenho' ? 'on' : '') + '" title="Clique os vértices do polígono no mapa e conclua">✏ Desenhar</button>' +
        '<select id="nuv-area-cam" title="Usar uma divisão do cadastro como área"><option value="">Divisão do cadastro…</option>' + Object.keys(this.CAMADAS_AREA).map(k => '<option value="' + k + '"' + (this._areaCam === k ? ' selected' : '') + '>' + this.CAMADAS_AREA[k] + '</option>').join('') + '</select>' +
        (this._area ? '<button id="nuv-area-limpar">✕ Limpar</button>' : '') + '</div>' +
        (this._areaCam ? '<div class="lin"><select id="nuv-area-item"><option value="">' + (this._areaItens ? (this._areaItens.length ? '— escolha —' : 'nada cadastrado nesta divisão') : 'buscando…') + '</option>' +
          (this._areaItens || []).map(x => '<option value="' + x.id + '"' + (this._area && this._area.id === this._areaCam + ':' + x.id ? ' selected' : '') + '>' + E(x.nome) + '</option>').join('') + '</select></div>' : '') +
        (this._areaErro ? '<div class="err" id="nuv-area-erro">' + E(this._areaErro) + '</div>' : '') +
        (this._area ? '<div class="lin"><label><input type="checkbox" id="nuv-recortar"' + (this._recortar ? ' checked' : '') + '> Recortar os pontos pela área</label><button id="nuv-analisar" title="Quantidade, densidade, altitudes e classes dos pontos dentro da área">🔎 Analisar a área</button></div>' : '') +
        '<div class="lin" style="margin-top:6px"><b>Medir</b></div><div class="lin">' + Object.keys(this.FERRAMENTAS).map(k => '<button data-fer="' + k + '" class="' + (this._modo === k ? 'on' : '') + '" title="' + E(this.FERRAMENTAS[k][1]) + '">' + this.FERRAMENTAS[k][0] + '</button>').join('') + '</div>' +
        (this._modo === 'volume' ? '<div class="lin"><label for="nuv-vbase">Base</label><select id="nuv-vbase"><option value="plano"' + (this._op.base === 'plano' ? ' selected' : '') + '>plano dos vértices</option><option value="menor"' + (this._op.base === 'menor' ? ' selected' : '') + '>menor cota dos vértices</option>' +
          '<option value="cota"' + (this._op.base === 'cota' ? ' selected' : '') + '>cota informada</option></select>' + (this._op.base === 'cota' ? '<input type="number" id="nuv-vcota" step="0.01" value="' + E(this._op.cota) + '" aria-label="Cota da base (m)"> m' : '') + '</div>' +
          '<div class="lin"><label for="nuv-vcel">Célula</label><input type="number" id="nuv-vcel" min="0.05" max="10" step="0.05" value="' + E(this._op.celula) + '" placeholder="auto"> m <select id="nuv-vmodo" aria-label="Altura da célula"><option value="media"' + (this._op.modoVol === 'media' ? ' selected' : '') + '>média dos pontos</option>' +
          '<option value="maxima"' + (this._op.modoVol === 'maxima' ? ' selected' : '') + '>ponto mais alto</option></select></div>' : '') +
        (this._modo === 'perfil' ? '<div class="lin"><label for="nuv-plarg">Largura da faixa</label><input type="number" id="nuv-plarg" min="0.1" max="50" step="0.1" value="' + E(this._op.largura) + '"> m</div>' : '') +
        (this._modo ? '<div class="lin" id="nuv-acoes"><span class="cz" id="nuv-dica">' + E(this._dica()) + '</span>' + (this._podeConcluir() ? '<button class="pri" id="nuv-concluir">✔ Concluir</button>' : '') + '<button id="nuv-cancelar">Cancelar</button></div>' : '') +
        '<div id="nuv-res"' + (this._res ? '' : ' hidden') + '>' + (this._res || '') + '</div><div id="nuv-st" class="cz"></div>';
    }
    sec.innerHTML = h;
    const q = s => sec.querySelector(s), on = (s, ev, f) => { const x = q(s); if (x) x[ev] = f; };
    on('#nuv-ger', 'onclick', () => this.abrirJanela());
    sec.querySelectorAll('[data-nuv]').forEach(c => { c.onchange = () => this.alternar(+c.dataset.nuv, c.checked); });
    sec.querySelectorAll('[data-ir]').forEach(b => { b.onclick = () => this.irPara(+b.dataset.ir); });
    sec.querySelectorAll('[data-cor]').forEach(s => { s.onchange = () => { const nv = this._abertas.get(+s.dataset.cor); if (nv) { nv.cor = s.value; this._remontar(); this._pintarSecao(); } }; });
    sec.querySelectorAll('[data-tam]').forEach(s => { s.oninput = () => { const nv = this._abertas.get(+s.dataset.tam); if (nv) { nv.tam = +s.value; const v = sec.querySelector('[data-tamv="' + s.dataset.tam + '"]'); if (v) v.textContent = this.num(nv.tam, 1) + ' px'; this._repintar(); } }; });
    on('#nuv-orc', 'onchange', ev => { this._orcamento = +ev.target.value; this._agendar(true); });
    on('#nuv-blocos', 'onchange', ev => { this._blocos = ev.target.checked; this._repintar(); });
    sec.querySelectorAll('[data-classe]').forEach(c => { c.onchange = () => { const k = +c.dataset.classe; if (c.checked) this._ocultas.delete(k); else this._ocultas.add(k); this._remontar(); this._agendar(true); }; });
    on('#nuv-area-des', 'onclick', () => this.ferramenta(this._modo === 'desenho' ? null : 'desenho'));
    on('#nuv-area-cam', 'onchange', ev => this._escolherCamada(ev.target.value));
    on('#nuv-area-item', 'onchange', ev => { if (ev.target.value) this._areaDaDivisao(this._areaCam, +ev.target.value); });
    on('#nuv-area-limpar', 'onclick', () => this.definirArea(null));
    on('#nuv-recortar', 'onchange', ev => { this._recortar = ev.target.checked; this._remontar(); this._agendar(true); });
    on('#nuv-analisar', 'onclick', () => this.analisarArea());
    sec.querySelectorAll('[data-fer]').forEach(b => { b.onclick = () => this.ferramenta(this._modo === b.dataset.fer ? null : b.dataset.fer); });
    on('#nuv-vbase', 'onchange', ev => { this._op.base = ev.target.value; this._pintarSecao(); this._refazer(); });
    on('#nuv-vcota', 'onchange', ev => { this._op.cota = ev.target.value; this._refazer(); });
    on('#nuv-vcel', 'onchange', ev => { this._op.celula = ev.target.value; this._refazer(); });
    on('#nuv-vmodo', 'onchange', ev => { this._op.modoVol = ev.target.value; this._refazer(); });
    on('#nuv-plarg', 'onchange', ev => { this._op.largura = ev.target.value; this._refazer(); });
    on('#nuv-concluir', 'onclick', () => this.concluir());
    on('#nuv-cancelar', 'onclick', () => this.ferramenta(null));
    this._pintarEstado();
  },

  /* ── área de interesse ────────────────────────────────────────────────── */
  /** area: { nome, id, lonlat: [ polígono: [ anel: [[lon, lat], …], … ], … ] } ou null */
  definirArea(a) {
    this._area = a ? { nome: a.nome, id: a.id || null, lonlat: a.lonlat, utm: new Map() } : null; this._areaErro = null;
    if (!a) { this._recortar = false; this._areaCam = null; this._areaItens = null; }
    const mp = this._mp;
    if (mp) {
      const gj = { type: 'FeatureCollection', features: a ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: a.lonlat.map(p => p.map(an => an.concat([an[0]]))) } }] : [] };
      if (mp.getSource('nuv-area')) mp.getSource('nuv-area').setData(gj);
      else { mp.addSource('nuv-area', { type: 'geojson', data: gj }); mp.addLayer({ id: 'nuv-area-linha', type: 'line', source: 'nuv-area', paint: { 'line-color': '#c2185b', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } }); }
    }
    this._remontar(); this._pintarSecao(); this._agendar(true);
  },
  async _escolherCamada(cam) {
    this._areaCam = cam || null; this._areaItens = null; this._areaErro = null; this._pintarSecao();
    if (!cam) return;
    const C = this._C();
    try {
      const itens = []; let pg = 1, pgs = 1;
      do {
        const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/entidades/' + cam + '?por=200&pagina=' + pg, { headers: C._cab() }); const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error((j && j.erro) || 'erro ' + r.status);
        if (j.habilitado === false) break;
        (j.itens || []).forEach(x => itens.push({ id: x.id, nome: [x.sigla, x.nome].filter(Boolean).join(' — ') || x.codigo || ('nº ' + x.id) })); pgs = j.paginas || 1; pg++;
      } while (pg <= pgs && pg <= 10);
      if (this._areaCam !== cam) return;
      this._areaItens = itens;
    } catch (e) { if (this._areaCam !== cam) return; this._areaItens = []; this._areaErro = 'Divisões: ' + e.message; }
    this._pintarSecao();
  },
  async _areaDaDivisao(cam, id) {
    const C = this._C(); this._areaErro = null;
    try {
      const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/entidade/' + cam + '/' + id, { headers: C._cab() }); const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error((j && j.erro) || 'erro ' + r.status);
      const g = j.geometry, pols = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      if (!pols.length) throw new Error('a divisão não tem contorno');
      const lonlat = pols.map(p => p.map(an => { const a = an.map(v => [v[0], v[1]]); if (a.length > 1 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1]) a.pop(); return a; }));
      this.definirArea({ nome: this.CAMADAS_AREA[cam] + ': ' + ([j.sigla, j.nome].filter(Boolean).join(' — ') || j.codigo || 'nº ' + id), id: cam + ':' + id, lonlat });
    } catch (e) { this._areaErro = 'Área: ' + e.message; this._pintarSecao(); }
  },

  /* ── apanhar um ponto da nuvem pela tela ──────────────────────────────── */
  /** ponto desenhado mais perto da câmera a até `raio` pixels de (x, y); null se não há */
  apanhar(x, y, raio, soNv) {
    if (!this._M || !this._mp) return null;
    const [W, H] = this._tamTela(); let melhor = null;
    for (const nv of this._abertas.values()) {
      if (!nv.ligada || !nv.N || (soNv && nv !== soNv)) continue;
      const r2 = Math.pow(raio || Math.max(6, nv.tam / 2 + 4), 2);
      for (const r of nv.nos.values()) {
        if (!r.mostrar || !r.pts || !r.nVis) continue;
        const m = this._mul(this._M, r.mat), p = r.pos;
        for (let k = 0; k < r.nVis; k++) {
          const a = p[k * 3], b = p[k * 3 + 1], c = p[k * 3 + 2], w = m[3] * a + m[7] * b + m[11] * c + m[15]; if (!(w > 0)) continue;
          const sx = ((m[0] * a + m[4] * b + m[8] * c + m[12]) / w + 1) / 2 * W - x; if (sx > 40 || sx < -40) continue;
          const sy = (1 - (m[1] * a + m[5] * b + m[9] * c + m[13]) / w) / 2 * H - y, d2 = sx * sx + sy * sy;
          if (d2 <= r2 && (!melhor || w < melhor.w)) melhor = { nv, r, k, w };
        }
      }
    }
    return melhor ? this._ponto(melhor.nv, melhor.r, melhor.r.idx[melhor.k]) : null;
  },
  /** ponto i do bloco, com as coordenadas e os atributos do arquivo */
  _ponto(nv, r, i) {
    const I = nv.N.info, d = r.dados, e = d.xyz[i * 3] * I.escala[0] + I.desloc[0], n = d.xyz[i * 3 + 1] * I.escala[1] + I.desloc[1], z = d.xyz[i * 3 + 2] * I.escala[2] + I.desloc[2], ll = nv.tr.forward([e, n]);
    return { nv, id: nv.d.id, bloco: r.no.chave, E: e, N: n, Z: z, lon: ll[0], lat: ll[1], classe: d.classe[i], intensidade: d.intensidade[i], retorno: d.retorno[i] & 15, retornos: d.retorno[i] >> 4,
      cor: d.cor && nv.temCor ? [d.cor[i * 3], d.cor[i * 3 + 1], d.cor[i * 3 + 2]].map(v => (nv.cor16 ? v >> 8 : v)) : null };
  },
  /** E, N, Z (do arquivo da nuvem) → pixel da tela; null atrás da câmera */
  tela(id, e, n, z) {
    const nv = this._abertas.get(Number(id)); if (!nv || !nv.N || !this._M) return null;
    const ll = nv.tr.forward([e, n]), m = this._mercDe(ll[0], ll[1]), [W, H] = this._tamTela(), p = this._tela(this._M, m[0], m[1], (z - nv.zBase) * m[2], W, H);
    return p ? { x: p[0], y: p[1] } : null;
  },

  /* ── ferramentas ──────────────────────────────────────────────────────── */
  _dica() {
    const m = this._modo, n = this._med ? this._med.pts.length : 0;
    if (m === 'desenho') return n < 3 ? 'Clique os vértices da área (' + n + ' de 3 ou mais).' : n + ' vértices: continue ou conclua.';
    if (m === 'ponto') return 'Clique num ponto da nuvem.';
    if (m === 'altura') return n === 0 ? 'Clique o ponto de baixo.' : n === 1 ? 'Clique o ponto de cima.' : 'Clique de novo para outra altura.';
    if (m === 'distancia') return n < 2 ? 'Clique os pontos (' + n + ' de 2 ou mais).' : n + ' pontos: continue ou conclua.';
    if (m === 'perfil') return n < 2 ? 'Clique a linha do perfil (' + n + ' de 2 ou mais pontos).' : n + ' pontos: continue ou conclua.';
    return n < 3 ? 'Clique o contorno (' + n + ' de 3 ou mais pontos).' : n + ' pontos: continue ou conclua.';
  },
  _podeConcluir() {
    const m = this._modo, n = this._med && !this._med.fechado ? this._med.pts.length : 0;
    return m === 'distancia' || m === 'perfil' ? n >= 2 : m === 'area' || m === 'volume' || m === 'desenho' ? n >= 3 : false;
  },
  ferramenta(modo) {
    this._modo = modo || null; this._med = modo ? { tipo: modo, nv: null, pts: [], fechado: false } : null; this._res = null;
    const p = document.getElementById('nuv-perfil'); if (p) p.remove();
    if (this._mp) this._mp.getCanvas().style.cursor = modo ? 'crosshair' : '';
    this._pintarSecao(); this._desenharMedida();
  },
  /** clique no mapa 3D: devolve true quando o clique foi usado por uma ferramenta */
  cliqueNoMapa(ev) {
    if (!this._modo || !this._med) return false;
    let md = this._med;
    if (md.fechado || (md.tipo === 'altura' && md.pts.length >= 2)) { md = this._med = { tipo: this._modo, nv: null, pts: [], fechado: false }; this._res = null; }
    const p = this.apanhar(ev.point.x, ev.point.y, null, md.nv);
    if (md.tipo === 'desenho') md.pts.push(p ? { lon: p.lon, lat: p.lat, alt: p.Z - p.nv.zBase } : { lon: ev.lngLat.lng, lat: ev.lngLat.lat, alt: 0 });
    else if (!p) { this._res = '<span class="err" id="nuv-sem-ponto">Não há ponto da nuvem nesse lugar: clique sobre um ponto.</span>'; this._pintarSecao(); return true; }
    else { if (md.tipo === 'ponto') md.pts = []; md.nv = p.nv; md.pts.push(Object.assign(p, { alt: p.Z - p.nv.zBase })); }
    this._medir(); this._pintarSecao(); this._desenharMedida();
    return true;
  },
  _linha(k, v) { return '<tr><td>' + k + '</td><td><b>' + v + '</b></td></tr>'; },
  /** resultado que não depende de ler mais blocos: sai a cada clique */
  _medir() {
    const md = this._med, G = this._G(), P = md.pts, N = (v, d) => this.num(v, d), L = (k, v) => this._linha(k, v);
    md.res = null;
    if (md.tipo === 'ponto' && P.length) {
      const p = P[0]; md.res = { tipo: 'ponto', ponto: p };
      this._res = '<b>Ponto</b> <span class="cz">(' + this.esc(this.nomeEpsg(p.nv.epsg)) + ')</span><table>' + L('E', N(p.E, 3) + ' m') + L('N', N(p.N, 3) + ' m') + L('Altitude', N(p.Z, 3) + ' m') + L('Latitude', p.lat.toFixed(7).replace('.', ',')) + L('Longitude', p.lon.toFixed(7).replace('.', ',')) +
        L('Classe', p.classe + ' ' + this.esc(this.nomeClasse(p.classe))) + L('Intensidade', N(p.intensidade, 0)) + L('Retorno', p.retorno + ' de ' + p.retornos) + (p.cor ? L('Cor', '<span class="qd" style="background:rgb(' + p.cor.join(',') + ')"></span>' + p.cor.join(', ')) : '') + L('Bloco', p.bloco) + '</table>';
    } else if ((md.tipo === 'distancia' || md.tipo === 'altura') && P.length >= 2) {
      const d = G.distancias(P.map(p => [p.E, p.N, p.Z])); md.res = Object.assign({ tipo: md.tipo }, d);
      this._res = md.tipo === 'altura' ? '<b>Altura</b><table>' + L('Altura (desnível)', N(Math.abs(d.desnivel), 3) + ' m') + L('De', N(P[0].Z, 3) + ' m') + L('Até', N(P[1].Z, 3) + ' m') + L('Afastamento horizontal', N(d.horizontal, 3) + ' m') + '</table>'
        : '<b>Distância</b> <span class="cz">(' + P.length + ' pontos)</span><table>' + L('Horizontal', N(d.horizontal, 3) + ' m') + L('Inclinada', N(d.inclinada, 3) + ' m') + L('Desnível', (d.desnivel > 0 ? '+' : '') + N(d.desnivel, 3) + ' m') +
          (P.length === 2 && d.trechos[0].declividade_pct != null ? L('Declividade', N(d.trechos[0].declividade_pct, 2) + ' %') + L('Azimute (plano UTM)', N(d.trechos[0].azimute, 2) + '°') : L('Subida / descida', N(d.subida, 3) + ' / ' + N(d.descida, 3) + ' m')) + '</table>';
    } else if ((md.tipo === 'area' || md.tipo === 'volume') && P.length >= 3) {
      const a = G.areas(P.map(p => [p.E, p.N, p.Z])); md.res = Object.assign({ tipo: md.tipo }, a);
      this._res = '<b>Área</b> <span class="cz">(' + P.length + ' vértices)</span><table>' + L('Em planta', N(a.planta, 2) + ' m²') + L('Inclinada', N(a.inclinada, 2) + ' m²') + L('Perímetro', N(a.perimetro_horizontal, 2) + ' m') + L('Perímetro inclinado', N(a.perimetro_inclinado, 2) + ' m') + '</table>' +
        (md.tipo === 'volume' ? '<div class="cz">Conclua para calcular o volume.</div>' : '');
    } else this._res = null;
  },
  async concluir() {
    const md = this._med; if (!md || !this._podeConcluir()) return;
    md.fechado = true;
    if (md.tipo === 'desenho') { const lonlat = [[md.pts.map(p => [p.lon, p.lat])]]; this._modo = null; this._med = null; this._mp.getCanvas().style.cursor = ''; this._areaCam = null; this._areaItens = null; this.definirArea({ nome: 'Polígono desenhado (' + lonlat[0][0].length + ' vértices)', lonlat }); this._desenharMedida(); return; }
    if (md.tipo === 'volume') await this._volume(md); else if (md.tipo === 'perfil') await this._perfil(md);
    this._pintarSecao(); this._desenharMedida();
  },

  /** opção do volume ou do perfil mudada depois de concluir: a conta é refeita com o mesmo contorno */
  async _refazer() {
    const md = this._med; if (!md || !md.fechado || (md.tipo !== 'volume' && md.tipo !== 'perfil')) return;
    if (md.tipo === 'volume') { this._medir(); await this._volume(md); } else await this._perfil(md);
    if (this._med === md) { this._pintarSecao(); this._desenharMedida(); }
  },

  /* ── leitura dos pontos de uma região, até o nível mais fino que couber ─ */
  /** caixa: [e0, n0, e1, n1] no sistema da nuvem; dentro(e, n): filtro opcional. Usa só as classes ligadas. */
  async _pontosNaRegiao(nv, caixa, dentro) {
    const L = this._L(), I = nv.N.info, toca = no => no.limites.min[0] <= caixa[2] && no.limites.max[0] >= caixa[0] && no.limites.min[1] <= caixa[3] && no.limites.max[1] >= caixa[1];
    let nivel = [nv.N.nos.get('0-0-0-0')].filter(Boolean), usados = [], total = 0, completo = true, fundo = 0;
    while (nivel.length) {
      const t = nivel.filter(toca), soma = t.reduce((s, n) => s + Math.max(0, n.pontos), 0);
      if (usados.length && total + soma > this.LIMITE_REGIAO) { completo = false; break; }
      for (const no of t) if (no.pontos > 0) { usados.push(no); fundo = Math.max(fundo, no.d); }
      total += soma;
      const prox = []; for (const no of t) for (const f of await L.carregarFilhos(nv.N, no)) prox.push(f);
      nivel = prox;
    }
    const x = new Float64Array(total), y = new Float64Array(total), z = new Float64Array(total), cl = new Uint8Array(total), it = new Uint16Array(total);
    let k = 0;
    for (const no of usados) {
      const r = this._reg(nv, no), d = await this._dados(nv, r); r.usado = Date.now();
      for (let i = 0; i < d.n; i++) {
        if (this._ocultas.has(d.classe[i])) continue;
        const e = d.xyz[i * 3] * I.escala[0] + I.desloc[0], n = d.xyz[i * 3 + 1] * I.escala[1] + I.desloc[1];
        if (e < caixa[0] || e > caixa[2] || n < caixa[1] || n > caixa[3] || (dentro && !dentro(e, n))) continue;
        x[k] = e; y[k] = n; z[k] = d.xyz[i * 3 + 2] * I.escala[2] + I.desloc[2]; cl[k] = d.classe[i]; it[k] = d.intensidade[i]; k++;
      }
    }
    return { n: k, x: x.subarray(0, k), y: y.subarray(0, k), z: z.subarray(0, k), classe: cl.subarray(0, k), intensidade: it.subarray(0, k), completo, nivel: fundo, blocos: usados.length, espacamento: I.espacamento / Math.pow(2, fundo) };
  },
  _notaLeitura(P) {
    return '<div class="cz" data-leitura>' + this.num(P.blocos, 0) + ' bloco(s) lidos até o nível ' + P.nivel + (P.completo ? ' (o mais fino da região)' : ': a região tem mais pontos que o limite de leitura (' + this.num(this.LIMITE_REGIAO, 0) + '); diminua a região para ir ao nível mais fino') +
      (this._ocultas.size ? ' · só as classes ligadas' : '') + '</div>';
  },
  async _volume(md) {
    const G = this._G(), V = md.pts.map(p => [p.E, p.N, p.Z]), anel = V.map(v => [v[0], v[1]]), N = (v, d) => this.num(v, d), L = (k, v) => this._linha(k, v);
    this._res = (this._res || '') + '<div class="cz">Lendo os pontos da região…</div>'; this._pintarSecao();
    try {
      let base, rot;
      if (this._op.base === 'cota') { const c = Number(String(this._op.cota).replace(',', '.')); if (String(this._op.cota).trim() === '' || !isFinite(c)) throw new Error('informe a cota da base'); base = { cota: c }; rot = 'cota ' + N(c, 3) + ' m'; }
      else if (this._op.base === 'menor') { const c = Math.min(...V.map(v => v[2])); base = { cota: c }; rot = 'menor cota dos vértices (' + N(c, 3) + ' m)'; }
      else { base = G.planoMinimosQuadrados(V); if (!base) throw new Error('os vértices estão alinhados: não definem um plano'); rot = 'plano dos vértices'; }
      const cx = G.caixaArea([[anel]]), P = await this._pontosNaRegiao(md.nv, cx);
      if (this._med !== md) return;
      const cel = Number(String(this._op.celula).replace(',', '.')) || P.espacamento, r = G.volume(P, anel, base, cel, this._op.modoVol);
      if (!r || r.erro) throw new Error((r && r.erro) || 'célula inválida');
      const a = G.areas(V); md.res = Object.assign({ tipo: 'volume', base: rot, leitura: { blocos: P.blocos, nivel: P.nivel, completo: P.completo, pontos: P.n } }, a, r);
      this._res = '<b>Volume</b> <span class="cz">(' + V.length + ' vértices)</span><table>' + L('Acima da base', N(r.acima_m3, 2) + ' m³') + L('Abaixo da base', N(r.abaixo_m3, 2) + ' m³') + L('Líquido', N(r.liquido_m3, 2) + ' m³') +
        L('Base', this.esc(rot)) + L('Área em planta', N(a.planta, 2) + ' m²') + L('Área medida', N(r.area_medida_m2, 2) + ' m²') + L('Célula', N(r.celula, 3) + ' m (' + (r.modo === 'maxima' ? 'ponto mais alto' : 'média dos pontos') + ')') +
        L('Células', N(r.celulas, 0) + (r.celulas_vazias ? ' · ' + N(r.celulas_vazias, 0) + ' sem ponto (fora da conta)' : '')) + L('Pontos usados', N(r.pontos, 0)) + '</table>' + this._notaLeitura(P);
    } catch (e) { md.res = { tipo: 'volume', erro: e.message }; this._res = '<span class="err" id="nuv-erro-med">Volume: ' + this.esc(e.message) + '</span>'; }
  },
  async _perfil(md) {
    const G = this._G(), linha = md.pts.map(p => [p.E, p.N]), N = (v, d) => this.num(v, d), L = (k, v) => this._linha(k, v);
    this._res = '<div class="cz">Lendo os pontos da faixa…</div>'; this._pintarSecao();
    try {
      const larg = Number(String(this._op.largura).replace(',', '.')); if (!(larg >= 0.1 && larg <= 50)) throw new Error('largura da faixa de 0,1 a 50 m');
      const P = await this._pontosNaRegiao(md.nv, G.caixaDaLinha(linha, larg));
      if (this._med !== md) return;
      const pf = G.perfil(P, linha, larg), pts = pf.pontos;
      let a = Infinity, b = -Infinity; for (const q of pts) { if (q.z < a) a = q.z; if (q.z > b) b = q.z; }
      md.res = { tipo: 'perfil', comprimento: pf.comprimento, largura: larg, pontos: pts.length, z_min: pts.length ? a : null, z_max: pts.length ? b : null, leitura: { blocos: P.blocos, nivel: P.nivel, completo: P.completo } };
      md.perfil = { P, pts, comprimento: pf.comprimento, largura: larg };
      this._res = '<b>Perfil</b><table>' + L('Comprimento', N(pf.comprimento, 2) + ' m') + L('Faixa', N(larg, 2) + ' m') + L('Pontos', N(pts.length, 0)) + (pts.length ? L('Altitudes', N(a, 2) + ' a ' + N(b, 2) + ' m') : '') + '</table>' + this._notaLeitura(P);
      this._painelPerfil(md);
    } catch (e) { md.res = { tipo: 'perfil', erro: e.message }; this._res = '<span class="err" id="nuv-erro-med">Perfil: ' + this.esc(e.message) + '</span>'; }
  },
  /** quadro do perfil: distância × altitude dos pontos da faixa, na cor da classe; passa o cursor para ler um ponto */
  _painelPerfil(md) {
    let p = document.getElementById('nuv-perfil'); if (p) p.remove();
    const pai = document.getElementById('mapa3d'); if (!pai) return;
    p = document.createElement('div'); p.id = 'nuv-perfil'; pai.appendChild(p);
    const pf = md.perfil, pts = pf.pts, N = (v, d) => this.num(v, d);
    p.innerHTML = '<div class="lin"><b>📈 Perfil da nuvem</b><span id="nuv-pf-leg" class="cz">' + N(pf.comprimento, 2) + ' m · faixa de ' + N(pf.largura, 2) + ' m · ' + N(pts.length, 0) + ' pontos</span><span style="flex:1"></span><span id="nuv-pf-dica"></span>' +
      '<button id="nuv-pf-csv">⬇ CSV</button><button id="nuv-pf-fechar">Fechar</button></div><canvas id="nuv-pf-cv"></canvas>';
    p.querySelector('#nuv-pf-fechar').onclick = () => { p.remove(); md.sob = null; this._desenharMedida(); };
    p.querySelector('#nuv-pf-csv').onclick = () => this._csvPerfil(md);
    const cv = p.querySelector('#nuv-pf-cv'), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const mE = 52, mD = 26, mC = 8, mB = 22; let za = Infinity, zb = -Infinity; for (const q of pts) { if (q.z < za) za = q.z; if (q.z > zb) zb = q.z; }
    if (!pts.length) { g.fillStyle = '#556'; g.font = '12px system-ui'; g.fillText('Nenhum ponto na faixa: aumente a largura ou ligue as classes.', mE, 40); md.perfilTela = null; return; }
    const folga = Math.max(0.5, (zb - za) * 0.08); za -= folga; zb += folga;
    const X = d => mE + d / (pf.comprimento || 1) * (W - mE - mD), Y = z => mC + (1 - (z - za) / (zb - za)) * (H - mC - mB);
    g.strokeStyle = '#d5dbd8'; g.fillStyle = '#445'; g.font = '11px system-ui'; g.lineWidth = 1;
    const passo = (v, n) => { const b = Math.pow(10, Math.floor(Math.log10(v / n))), f = v / n / b; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * b; };
    const pz = passo(zb - za, 5), pd = passo(pf.comprimento || 1, 8);
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let z = Math.ceil(za / pz) * pz; z <= zb; z += pz) { g.beginPath(); g.moveTo(mE, Y(z)); g.lineTo(W - mD, Y(z)); g.stroke(); g.fillText(N(z, pz < 1 ? 2 : pz < 10 ? 1 : 0), mE - 4, Y(z)); }
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let d = 0; d <= pf.comprimento + 1e-9; d += pd) { g.beginPath(); g.moveTo(X(d), mC); g.lineTo(X(d), H - mB); g.stroke(); g.fillText(N(d, pd < 1 ? 2 : pd < 10 ? 1 : 0) + ' m', X(d), H - mB + 4); }
    for (const q of pts) { const c = this.corClasse(pf.P.classe[q.i]); g.fillStyle = 'rgb(' + c.join(',') + ')'; g.fillRect(X(q.d) - 1, Y(q.z) - 1, 2.5, 2.5); }
    md.perfilTela = { X, Y, W, H };
    const dica = p.querySelector('#nuv-pf-dica');
    cv.onpointermove = ev => {
      const rc = cv.getBoundingClientRect(), x = ev.clientX - rc.left, y = ev.clientY - rc.top; let m = null, md2 = 144;
      for (const q of pts) { const dx = X(q.d) - x; if (dx > 12 || dx < -12) continue; const dy = Y(q.z) - y, d2 = dx * dx + dy * dy; if (d2 < md2) { md2 = d2; m = q; } }
      md.sob = m ? { E: pf.P.x[m.i], N: pf.P.y[m.i], Z: pf.P.z[m.i] } : null;
      dica.textContent = m ? 'a ' + N(m.d, 2) + ' m · altitude ' + N(m.z, 2) + ' m · ' + this.nomeClasse(pf.P.classe[m.i]) : '';
      this._desenharMedida();
    };
    cv.onpointerleave = () => { md.sob = null; dica.textContent = ''; this._desenharMedida(); };
  },
  _csvTexto(md) {
    const pf = md.perfil, f = (v, c) => v.toFixed(c).replace('.', ',');
    return '\ufeff' + ['distancia_m;afastamento_m;E;N;altitude_m;classe;intensidade'].concat(pf.pts.map(q => [f(q.d, 3), f(q.afast, 3), f(pf.P.x[q.i], 3), f(pf.P.y[q.i], 3), f(q.z, 3), pf.P.classe[q.i], pf.P.intensidade[q.i]].join(';'))).join('\r\n') +
      '\r\n# Nuvem: ' + md.nv.d.nome + '. Sistema de referencia: ' + this.nomeEpsg(md.nv.epsg) + ' (EPSG:' + md.nv.epsg + '). Faixa de ' + f(pf.largura, 2) + ' m. Coordenadas e altitudes do arquivo, sem correcao.\r\n';
  },
  _csvPerfil(md) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([this._csvTexto(md)], { type: 'text/csv;charset=utf-8' })); a.download = 'perfil-nuvem-de-pontos.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    if (window.Auth && Auth.registrar) Auth.registrar('exportacao', 'perfil de nuvem de pontos (CSV)');
  },
  /** análise dos pontos de dentro da área de interesse, em cada nuvem ligada */
  async analisarArea() {
    if (!this._area) return;
    const G = this._G(), N = (v, d) => this.num(v, d), L = (k, v) => this._linha(k, v), area0 = this._area;
    this._res = '<div class="cz">Lendo os pontos da área…</div>'; this._pintarSecao();
    let h = ''; this._analise = [];
    for (const nv of this._abertas.values()) {
      if (!nv.ligada || !nv.N) continue;
      try {
        const area = this._areaUTM(nv), cx = G.caixaArea(area), P = await this._pontosNaRegiao(nv, cx, (e, n) => G.dentroArea(area, e, n));
        if (this._area !== area0) return;
        let m2 = 0; for (const pol of area) { m2 += G.areas(pol[0].map(v => [v[0], v[1], 0])).planta; for (let k = 1; k < pol.length; k++) m2 -= G.areas(pol[k].map(v => [v[0], v[1], 0])).planta; }
        const r = G.resumo(P); this._analise.push(Object.assign({ id: nv.d.id, area_m2: m2, densidade: m2 > 0 ? r.pontos / m2 : null, leitura: { blocos: P.blocos, nivel: P.nivel, completo: P.completo } }, r));
        h += '<b>' + this.esc(nv.d.nome) + '</b> <span class="cz">na área</span><table>' + L('Pontos', N(r.pontos, 0)) + L('Área', N(m2, 2) + ' m²') + (m2 > 0 ? L('Densidade', N(r.pontos / m2, 2) + ' pts/m²') : '') +
          (r.pontos ? L('Altitude mínima', N(r.z_min, 3) + ' m') + L('Altitude média', N(r.z_media, 3) + ' m') + L('Altitude máxima', N(r.z_max, 3) + ' m') + L('Intensidade', N(r.intensidade_min, 0) + ' a ' + N(r.intensidade_max, 0)) +
            Object.keys(r.classes).sort((a, b) => a - b).map(c => L('Classe ' + c + ' ' + this.esc(this.nomeClasse(+c)), N(r.classes[c], 0) + ' (' + N(r.classes[c] / r.pontos * 100, 1) + ' %)')).join('') : '') + '</table>' + this._notaLeitura(P);
      } catch (e) { h += '<div class="err">' + this.esc(nv.d.nome) + ': ' + this.esc(e.message) + '</div>'; }
    }
    this._res = h || null; this._pintarSecao();
  },

  /* ── traço das medidas por cima do mapa (acompanha a câmera) ──────────── */
  _desenharMedida() {
    const mp = this._mp; let svg = document.getElementById('nuv-svg');
    const md = this._med;
    if (!mp || !md || (!md.pts.length && !md.sob)) { if (svg) svg.innerHTML = ''; return; }
    if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'nuv-svg'; mp.getContainer().appendChild(svg); }
    if (!this._M) return;
    const [W, H] = this._tamTela(), P = md.pts.map(p => { const m = this._mercDe(p.lon, p.lat); return this._tela(this._M, m[0], m[1], p.alt * m[2], W, H); });
    const ok = P.filter(Boolean), fechar = (md.tipo === 'area' || md.tipo === 'volume' || md.tipo === 'desenho') && ok.length >= 3;
    let h = '';
    if (ok.length >= 2) h += '<' + (fechar ? 'polygon' : 'polyline') + ' points="' + ok.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '" fill="' + (fechar ? 'rgba(194,24,91,.15)' : 'none') + '" stroke="#c2185b" stroke-width="2.5"/>';
    ok.forEach((p, i) => { h += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="5" fill="#fff" stroke="#c2185b" stroke-width="2.5"/><text x="' + (p[0] + 8).toFixed(1) + '" y="' + (p[1] - 8).toFixed(1) + '">' + (i + 1) + '</text>'; });
    if (md.sob && md.nv) { const q = this.tela(md.nv.d.id, md.sob.E, md.sob.N, md.sob.Z); if (q) h += '<circle id="nuv-sob" cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="7" fill="none" stroke="#111" stroke-width="3"/><circle cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="7" fill="none" stroke="#ffd400" stroke-width="1.5"/>'; }
    svg.innerHTML = h;
  },

  /* ── janela de gestão ─────────────────────────────────────────────────── */
  async abrirJanela(editar) {
    this._css();
    let d = document.getElementById('nuv-janela'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'nuv-janela'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>☁ Nuvens de pontos</b><span style="flex:1"></span><button class="cdt-b" id="nuv-fechar">Fechar</button></div><div class="cdt-folha" id="nuv-folha"><div class="cdt-nota">Carregando…</div></div></div>';
    d.querySelector('#nuv-fechar').onclick = () => d.remove();
    const C = this._C();
    if (!C || !C._ibge) { d.querySelector('#nuv-folha').innerHTML = '<div class="cdt-aviso">Abra um município com cadastro.</div>'; return; }
    if (!C._logado()) { d.querySelector('#nuv-folha').innerHTML = '<div class="cdt-aviso">Entre com seu usuário para ver as nuvens de pontos.</div>'; return; }
    try { await this.listar(); }
    catch (e) { d.querySelector('#nuv-folha').innerHTML = '<div class="cdt-aviso">' + this.esc(e.status === 503 ? 'As nuvens de pontos ainda não foram habilitadas neste ambiente.' : e.message) + '</div>'; return; }
    this._form = null; this._lido = null;
    this._pintarJanela(editar);
  },
  _resumoInfo(i) {
    if (!i || i.pontos == null) return '<span class="cdt-cinza">arquivo ainda não lido</span>';
    return this.num(i.pontos, 0) + ' pontos' + (i.formato ? ' · formato ' + i.formato + (i.formato >= 7 ? ' (com cor)' : ' (sem cor)') : '') + (i.min && i.max ? ' · altitudes de ' + this.num(i.min[2], 2) + ' a ' + this.num(i.max[2], 2) + ' m' : '') +
      (i.espacamento ? ' · nível 0 com um ponto a cada ' + this.num(i.espacamento, 2) + ' m' : '');
  },
  _pintarJanela(editar) {
    const folha = document.querySelector('#nuv-janela #nuv-folha'); if (!folha) return;
    const E = x => this.esc(x), adm = this._cfg.admin, ns = this._cfg.nuvens;
    let h = '<div class="cdt-nota">Nuvens de pontos do município em arquivos COPC (LAZ 1.4 organizado em blocos), lidas pelo navegador direto do endereço cadastrado. Ligue uma nuvem no mapa 3D para ver os pontos, medir e tirar perfis.</div>';
    h += ns.length ? '<div style="overflow-x:auto"><table><thead><tr><th>Nuvem</th><th>Sistema</th><th>Arquivo</th>' + (adm ? '<th>Situação</th>' : '') + '<th></th></tr></thead><tbody>' + ns.map(n => {
      const ep = n.epsg || (n.info && n.info.epsg_arquivo) || null;
      return '<tr data-linha="' + n.id + '"><td><b>' + E(n.nome) + '</b>' + (n.descricao ? '<br><span class="cdt-cinza">' + E(n.descricao) + '</span>' : '') + '</td><td>' + (ep ? E(this.nomeEpsg(ep)) + '<br><span class="cdt-cinza">EPSG:' + ep + (n.epsg ? ' (informado)' : '') + '</span>' : '—') + '</td><td>' + this._resumoInfo(n.info) + '</td>' +
        (adm ? '<td>' + (n.ativa ? 'ativa' : '<span class="err">desativada</span>') + '</td>' : '') + '<td style="white-space:nowrap">' + (n.ativa !== false ? '<button class="cdt-b" data-ver="' + n.id + '">Ver em 3D</button> ' : '') +
        (adm ? '<button class="cdt-b" data-edit="' + n.id + '">Editar</button> <button class="cdt-b" data-exc="' + n.id + '">Excluir</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="cdt-aviso">Nenhuma nuvem de pontos cadastrada' + (adm ? '.' : ': o administrador cadastra as nuvens do município.') + '</div>';
    if (adm) {
      const n = editar ? ns.find(x => x.id === Number(editar)) : null, v = k => (n && n[k] != null ? E(n[k]) : '');
      h += '<div class="nuv-form" id="nuv-form" data-id="' + (n ? n.id : '') + '"><b>' + (n ? 'Editar a nuvem' : 'Nova nuvem') + '</b>' +
        '<div class="lin"><label>Nome<input type="text" id="nuvf-nome" maxlength="80" value="' + v('nome') + '"></label><label>Descrição<input type="text" id="nuvf-desc" maxlength="500" value="' + v('descricao') + '"></label></div>' +
        '<div class="lin"><label style="flex:3">Endereço (https) do arquivo COPC<input type="url" id="nuvf-url" maxlength="600" value="' + v('url') + '" placeholder="https://…/levantamento.copc.laz"></label><button class="cdt-b" id="nuvf-ler" title="Lê o cabeçalho do arquivo pelo navegador, para conferir">Ler o arquivo</button></div>' +
        '<div id="nuvf-lido" class="cdt-cinza">' + (n ? this._resumoInfo(n.info) : 'O arquivo é conferido pelo navegador antes de gravar: precisa ser COPC, estar num endereço https que aceite leitura por partes (Range) e permita a leitura por este site (CORS).') + '</div>' +
        '<div class="lin"><label>Sistema de referência<select id="nuvf-epsg"><option value="">o do arquivo</option>' + [31978, 31979, 31980, 31981, 31982, 31983, 31984, 31985, 32718, 32719, 32720, 32721, 32722, 32723, 32724, 32725].map(e => '<option value="' + e + '"' + (n && n.epsg === e ? ' selected' : '') + '>' + E(this.nomeEpsg(e)) + ' (EPSG:' + e + ')</option>').join('') + '</select></label>' +
        '<label>Altitude de base (m)<input type="number" id="nuvf-zbase" step="0.01" value="' + v('z_base') + '" placeholder="a menor do arquivo" title="Altitude que fica no plano do mapa 3D"></label>' +
        '<label>Cor de partida<select id="nuvf-cor">' + Object.keys(this.CORES).map(k => '<option value="' + k + '"' + ((n ? n.cor : 'rgb') === k ? ' selected' : '') + '>' + E(this.CORES[k]) + '</option>').join('') + '</select></label>' +
        '<label>Tamanho do ponto (px)<input type="number" id="nuvf-tam" min="1" max="10" step="0.5" value="' + (n ? n.tamanho_ponto : 2) + '"></label>' +
        '<label>Ordem<input type="number" id="nuvf-ordem" min="0" max="999" step="1" value="' + (n ? n.ordem : 0) + '"></label>' +
        '<label class="cx"><input type="checkbox" id="nuvf-ativa"' + (!n || n.ativa ? ' checked' : '') + '> Ativa (aparece para os usuários)</label></div>' +
        '<div class="lin"><button class="cdt-b cdt-pri" id="nuvf-gravar">' + (n ? 'Gravar' : 'Cadastrar') + '</button>' + (n ? '<button class="cdt-b" id="nuvf-novo">Cancelar a edição</button>' : '') + '<span id="nuvf-msg"></span></div></div>';
    }
    folha.innerHTML = h;
    folha.querySelectorAll('[data-ver]').forEach(b => { b.onclick = () => this.verEm3D(+b.dataset.ver); });
    if (!adm) return;
    folha.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => { this._lido = null; this._pintarJanela(+b.dataset.edit); }; });
    folha.querySelectorAll('[data-exc]').forEach(b => { b.onclick = () => this._excluir(+b.dataset.exc); });
    const q = s => folha.querySelector(s), msg = q('#nuvf-msg'), atual = editar ? ns.find(x => x.id === Number(editar)) : null;
    const nv = q('#nuvf-novo'); if (nv) nv.onclick = () => { this._lido = null; this._pintarJanela(); };
    q('#nuvf-ler').onclick = async () => { msg.textContent = ''; await this._lerParaCadastro(q('#nuvf-url').value.trim(), q('#nuvf-epsg').value ? +q('#nuvf-epsg').value : null, q('#nuvf-lido')); };
    q('#nuvf-gravar').onclick = async () => {
      const url = q('#nuvf-url').value.trim(), epsg = q('#nuvf-epsg').value ? +q('#nuvf-epsg').value : null;
      msg.className = ''; msg.textContent = 'Conferindo…';
      // o arquivo é lido antes de gravar quando o endereço ou o sistema de referência é novo
      const mudou = !atual || atual.url !== url || (atual.epsg || null) !== epsg || !(atual.info && atual.info.pontos != null);
      if (mudou && !(this._lido && this._lido.url === url && this._lido.epsg === epsg && this._lido.ok)) await this._lerParaCadastro(url, epsg, q('#nuvf-lido'));
      if (mudou && !(this._lido && this._lido.ok)) { msg.className = 'err'; msg.textContent = 'Não gravado: o arquivo não pôde ser lido (veja acima).'; return; }
      const corpo = { nome: q('#nuvf-nome').value, descricao: q('#nuvf-desc').value, url, epsg, z_base: q('#nuvf-zbase').value, cor: q('#nuvf-cor').value, tamanho_ponto: q('#nuvf-tam').value, ordem: q('#nuvf-ordem').value, ativa: q('#nuvf-ativa').checked,
        info: mudou ? this._lido.info : atual.info };
      try {
        await this._req(atual ? 'PUT' : 'POST', atual ? '/nuvem/' + atual.id : '/nuvens', corpo);
        await this.listar(); this._lido = null; this._pintarJanela();
        const m2 = document.querySelector('#nuv-janela #nuvf-msg'); if (m2) { m2.className = 'ok'; m2.textContent = atual ? 'Gravado.' : 'Nuvem cadastrada.'; }
        if (this._sec) this._pintarSecao();
      } catch (e) { msg.className = 'err'; msg.textContent = e.message; }
    };
  },
  /** lê o arquivo pelo navegador e mostra o que achou; guarda o resumo para gravar junto */
  async _lerParaCadastro(url, epsg, caixa) {
    this._lido = { url, epsg, ok: false, info: null };
    if (!/^https:\/\//i.test(url)) { caixa.className = 'err'; caixa.textContent = 'Informe o endereço do arquivo, começando por https://'; return; }
    caixa.className = 'cdt-cinza'; caixa.textContent = 'Lendo o arquivo…';
    try {
      const a = await this._abrirArquivo(url, epsg), I = a.N.info, lido = this._lido;
      if (!lido || lido.url !== url) return;
      const info = { pontos: I.pontos, formato: I.formato, min: I.min, max: I.max, espacamento: I.espacamento }; if (I.epsg) info.epsg_arquivo = I.epsg;
      lido.ok = true; lido.info = info;
      caixa.className = 'ok'; caixa.textContent = 'Arquivo COPC lido: ' + this._resumoInfo(info).replace(/<[^>]+>/g, '') + ' · ' + this.nomeEpsg(a.epsg) + ' (EPSG:' + a.epsg + (epsg ? ', informado' : ', do arquivo') + ')' + (a.N.fonte.porPartes() ? '' : ' · a origem não lê por partes: o arquivo inteiro é baixado');
    } catch (e) { caixa.className = 'err'; caixa.textContent = 'Arquivo não aceito: ' + e.message; }
  },
  async _excluir(id) {
    const n = this._cfg.nuvens.find(x => x.id === id); if (!n) return;
    if (!window.confirm('Excluir o cadastro da nuvem “' + n.nome + '”? O arquivo na origem não é apagado.')) return;
    try { await this._req('DELETE', '/nuvem/' + id); if (this._abertas.has(id)) await this.alternar(id, false); await this.listar(); this._pintarJanela(); if (this._sec) this._pintarSecao(); }
    catch (e) { const m = document.querySelector('#nuv-janela #nuvf-msg'); if (m) { m.className = 'err'; m.textContent = e.message; } }
  },
  /** abre o mapa 3D na nuvem, já ligada (se o 3D já está aberto, liga e enquadra) */
  async verEm3D(id) {
    const j = document.getElementById('nuv-janela'); if (j) j.remove();
    if (window.Mapa3D && Mapa3D.aberto() && this._mp) { if (this._abertas.has(id)) this.irPara(id); else await this.alternar(id, true, true); return; }
    const n = this._cfg.nuvens.find(x => x.id === Number(id)), op = { nuvem: Number(id) }, ep = n && (n.epsg || (n.info && n.info.epsg_arquivo));
    if (n && n.info && n.info.min && this.epsgAceito(ep)) {
      try { await this._script(this.PROJ4_JS, 'proj4'); const c = window.proj4(this.defProj(ep), 'EPSG:4326').forward([(n.info.min[0] + n.info.max[0]) / 2, (n.info.min[1] + n.info.max[1]) / 2]); op.lon = c[0]; op.lat = c[1]; } catch (_) {}
    }
    if (window.Mapa3D) Mapa3D.abrir(op);
  },
};

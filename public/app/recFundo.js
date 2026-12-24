/* SGA Cidadão — fundo do mapa guardado no aparelho (F145, parte 3: Planalto nº 53 — "Deve permitir o armazenamento de imagem
   de ortofotos na memória do aplicativo (trabalho offline)").
   Guarda, para um plano de recadastramento, os blocos (imagens de 256 px) das camadas base do PRÓPRIO município — as que o
   administrador cadastrou (XYZ, TMS ou WMS) e escolheu para o aplicativo — só da área do plano e numa faixa de zoom.
   Os blocos do OpenStreetMap NÃO são guardados: a política de uso do servidor de blocos do OSM não permite baixar uma área
   para usar sem rede (https://operations.osmfoundation.org/policies/tiles/, lida em 24/12/2026).
   A origem da camada precisa permitir a leitura pelo aplicativo (CORS); sem isso o navegador não entrega a imagem para guardar.
   Aqui ficam as contas dos blocos, o endereço de cada bloco, a busca e as camadas de mapa que leem do aparelho; quem guarda
   é o recOffline.js (IndexedDB) e quem mostra a tela é o servidor.js. */
(function () {
  const MAX_BLOCOS = 3000;          // por camada e por plano: escolha técnica, para caber no aparelho e não pesar no servidor do município
  const PARALELO = 4, FALHAS_SEGUIDAS = 6, ZOOM_MAX = 21, MEIO = Math.PI * 6378137;
  const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
  const lat2y = (lat, z) => { const r = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
  const preso = (v, z) => Math.max(0, Math.min(2 ** z - 1, v));
  /** a faixa de blocos (numeração XYZ, y a partir do norte) que cobre a área [oeste, sul, leste, norte] num zoom */
  const faixa = (area, z) => ({ x0: preso(lon2x(area[0], z), z), x1: preso(lon2x(area[2], z), z), y0: preso(lat2y(area[3], z), z), y1: preso(lat2y(area[1], z), z) });
  function contar(area, zmin, zmax) { let n = 0; for (let z = zmin; z <= zmax; z++) { const f = faixa(area, z); n += (f.x1 - f.x0 + 1) * (f.y1 - f.y0 + 1); } return n; }
  /** os blocos da área, do zoom menor para o maior (o mapa já fica utilizável se a busca parar no meio) */
  function blocos(area, zmin, zmax) {
    const l = [];
    for (let z = zmin; z <= zmax; z++) { const f = faixa(area, z); for (let x = f.x0; x <= f.x1; x++) for (let y = f.y0; y <= f.y1; y++) l.push({ z, x, y }); }
    return l;
  }
  /** a área com uma folga de cada lado (fração do tamanho, com um mínimo em graus) */
  function comFolga(area, fracao, minimo) {
    const dx = Math.max((area[2] - area[0]) * fracao, minimo), dy = Math.max((area[3] - area[1]) * fracao, minimo);
    return [area[0] - dx, area[1] - dy, area[2] + dx, area[3] + dy];
  }
  /** a parte da área que fica dentro dos limites da camada; nulo se não há */
  function cortar(area, limites) {
    if (!limites) return area;
    const a = [Math.max(area[0], limites[0]), Math.max(area[1], limites[1]), Math.min(area[2], limites[2]), Math.min(area[3], limites[3])];
    return a[0] < a[2] && a[1] < a[3] ? a : null;
  }
  /** o maior zoom em que a área inteira cabe num quadro de `px` pontos de lado (a tela de um celular) */
  function zoomDaArea(area, px) {
    const my = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
    const fx = (area[2] - area[0]) / 360, fy = (my(area[3]) - my(area[1])) / (2 * Math.PI), f = Math.max(fx, fy);
    return f > 0 ? Math.max(0, Math.min(ZOOM_MAX, Math.floor(Math.log2(px / (256 * f))))) : ZOOM_MAX;
  }
  /** o endereço de um bloco (numeração XYZ) de uma camada base do município: XYZ, TMS (y a partir do sul) ou WMS (retângulo em EPSG:3857) */
  function urlDoBloco(b, z, x, y) {
    if (b.tipo === 'wms') {
      const t = 2 * MEIO / 2 ** z, o = -MEIO + x * t, n = MEIO - y * t;
      return b.url + (b.url.includes('?') ? '&' : '?') + 'service=WMS&request=GetMap&styles=&layers=' + encodeURIComponent(b.wms_camadas) + '&format=' + encodeURIComponent(b.wms_formato) +
        '&transparent=' + (b.transparente ? 'true' : 'false') + '&version=' + encodeURIComponent(b.wms_versao) + '&width=256&height=256&' + (b.wms_versao === '1.3.0' ? 'crs' : 'srs') + '=EPSG%3A3857&bbox=' + [o, n - t, o + t, n].join(',');
    }
    const inv = 2 ** z - 1 - y;
    return b.url.replace('{s}', 'abc'[Math.abs(x + y) % 3]).replace('{r}', '').replace('{z}', z).replace('{x}', x).replace('{-y}', inv).replace('{y}', b.tipo === 'tms' ? inv : y);
  }
  /** a faixa de zoom que dá para guardar de uma camada, para a área do plano: do zoom em que o plano cabe na tela (menos um) ao maior zoom da camada */
  function faixaDeZoom(b, area) {
    const teto = Math.min(ZOOM_MAX, b.zoom_nativo_max != null ? b.zoom_nativo_max : b.zoom_max);
    const piso = Math.min(teto, Math.max(b.zoom_min, zoomDaArea(area, 360) - 1));
    return { piso, teto };
  }
  /** busca os blocos na origem e guarda no aparelho. `guardar(z, x, y, tipo, dados)` grava; `op.sinal.parar` interrompe; `op.progresso(res)` acompanha.
   *  Devolve { guardados, bytes, vazios, falhas, parou }: parou = 'parado' (a pessoa parou), 'espaco' (o aparelho encheu) ou 'origem'
   *  (a origem não respondeu, não mandou imagem ou não permite a leitura pelo aplicativo). */
  async function baixar(base, lista, guardar, op) {
    const res = { guardados: 0, bytes: 0, vazios: 0, falhas: 0, parou: null }; let i = 0, seguidas = 0;
    const um = async () => {
      while (i < lista.length && !res.parou) {
        if (op && op.sinal && op.sinal.parar) { res.parou = 'parado'; break; }
        const b = lista[i++];
        try {
          const r = await fetch(urlDoBloco(base, b.z, b.x, b.y), { mode: 'cors', credentials: 'omit' });
          if (r.status === 404 || r.status === 204) { res.vazios++; seguidas = 0; }          // a camada não tem imagem neste bloco
          else {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const tipo = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
            if (!/^image\//.test(tipo)) throw new Error('a origem não mandou uma imagem');
            const dados = await r.arrayBuffer();
            try { await guardar(b.z, b.x, b.y, tipo, dados); } catch (e) { res.parou = 'espaco'; break; }
            res.guardados++; res.bytes += dados.byteLength; seguidas = 0;
          }
        } catch (_) { res.falhas++; if (++seguidas >= FALHAS_SEGUIDAS) res.parou = 'origem'; }
        if (op && op.progresso) op.progresso(res);
      }
    };
    await Promise.all(Array.from({ length: PARALELO }, um));
    return res;
  }
  /** no mapa simples (Leaflet): a camada base que mostra primeiro o bloco guardado no aparelho e, se não houver, pede à rede.
   *  `ler(z, x, y)` devolve { tipo, dados } ou nulo. */
  function camadaLeaflet(L, base, ler) {
    const cam = window.ctaCamadas.camadaBase(L, base);
    cam.createTile = function (coords, pronto) {
      const img = document.createElement('img'), rede = this.getTileUrl(coords);          // o endereço da rede é calculado já: depende do zoom deste instante
      img.alt = ''; img.setAttribute('role', 'presentation');
      L.DomEvent.on(img, 'load', L.Util.bind(this._tileOnLoad, this, pronto, img));
      L.DomEvent.on(img, 'error', L.Util.bind(this._tileOnError, this, pronto, img));
      const daRede = () => { img.src = rede; };
      ler(coords.z, coords.x, coords.y).then(b => {
        if (!b) return daRede();
        img._sgaUrl = URL.createObjectURL(new Blob([b.dados], { type: b.tipo })); img.dataset.guardado = '1'; img.src = img._sgaUrl;
      }, daRede);
      return img;
    };
    cam.on('tileunload', e => { if (e.tile && e.tile._sgaUrl) { URL.revokeObjectURL(e.tile._sgaUrl); e.tile._sgaUrl = null; } });
    return cam;
  }
  /** no mapa que gira (MapLibre): o protocolo "sgafundo://<camada>/<z>/<x>/<y>" entrega o bloco guardado e, se não houver, pede à rede.
   *  `obter(camada)` devolve { base, ler } da camada guardada do plano aberto, ou nulo. */
  let obterGl = null;
  function protocoloGl(maplibregl, obter) {
    obterGl = obter;
    if (protocoloGl.posto) return; protocoloGl.posto = true;
    maplibregl.addProtocol('sgafundo', async (pedido, aborto) => {
      const m = /^sgafundo:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(pedido.url), c = m && obterGl && obterGl(Number(m[1]));
      if (!c) throw new Error('camada não guardada no aparelho');
      const z = Number(m[2]), x = Number(m[3]), y = Number(m[4]);
      let b = null; try { b = await c.ler(z, x, y); } catch (_) {}
      if (b) return { data: b.dados };
      const r = await fetch(urlDoBloco(c.base, z, x, y), { signal: aborto && aborto.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return { data: await r.arrayBuffer() };
    });
  }
  window.recFundo = { MAX_BLOCOS, faixa, contar, blocos, comFolga, cortar, zoomDaArea, urlDoBloco, faixaDeZoom, baixar, camadaLeaflet, protocoloGl };
})();

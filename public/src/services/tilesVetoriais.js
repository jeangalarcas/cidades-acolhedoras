/**
 * SGA — Blocos vetoriais (tiles MVT/PBF) no mapa (F005; Luiziana nº 7, Treze de Maio nº 18).
 *
 * Lê os blocos da API (/api/cadastro/:ibge/tiles/z/x/y.pbf, gerados pelo PostGIS) e desenha cada um num <canvas>
 * de uma camada de grade do Leaflet (L.GridLayer), sem biblioteca externa.
 *   • MVT.ler(bytes): leitor do formato Mapbox Vector Tile 2.1 (github.com/mapbox/vector-tile-spec, vector_tile.proto):
 *     protobuf com camadas (nome, feições, chaves, valores, extent) e feições (id, tags, tipo, geometria). A geometria
 *     é uma sequência de comandos MoveTo (1), LineTo (2) e ClosePath (7) com deslocamentos em zigue-zague, em
 *     coordenadas do bloco (origem no canto superior esquerdo, y para baixo).
 *   • TilesVetoriais.camada(opções): a camada de grade. Cada bloco guarda as feições lidas, para o clique: o ponto é
 *     levado às coordenadas do bloco e testado nos polígonos (par-ímpar, que respeita os furos) e nas linhas — só nas
 *     camadas "clicáveis" (as demais, como as divisões e o zoneamento, não tomam o clique de quem está embaixo).
 *   • Rótulos (opcional): o nome sobre cada polígono ou linha das camadas indicadas, num marcador clicável. O ponto sai
 *     dos blocos já carregados: para um polígono, o meio do trecho interior mais largo numa linha horizontal da parte
 *     visível (sempre dentro dele); para uma linha, o meio do trecho visível mais comprido. Um rótulo que continua
 *     dentro da feição e na tela não sai do lugar; os que se sobreporiam a outro já posto ficam de fora até aproximar.
 *   • Blocos gravados em arquivo (camadas oficiais, public/data/tiles): com `zNativo`, acima desse zoom o bloco pedido é o
 *     do zoom nativo que contém o bloco da tela, desenhado ampliado (os traços continuam com a espessura do estilo); com
 *     `existe`, o bloco que o índice não lista não é pedido; com `cache`, os blocos da tela que saem do mesmo arquivo o
 *     leem uma vez só.
 */
const MVT = {
  ler(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const camadas = {};
    this._msg(b, 0, b.length, (campo, tipo, L) => {
      if (campo === 3 && tipo === 2) { const c = this._camada(b, L.p, L.p + L.n); camadas[c.nome] = c; }
      else this._pular(L, tipo);
    });
    return camadas;
  },

  /* ── protobuf ─────────────────────────────────────────────────────────── */
  _var(L) {                                   // varint sem sinal (exato até 2^53)
    let r = 0, s = 1, x;
    do { if (L.p >= L.fim) throw new Error('bloco MVT truncado'); x = L.b[L.p++]; r += (x & 0x7f) * s; s *= 128; } while (x & 0x80);
    return r;
  },
  _msg(b, ini, fim, cada) {
    const L = { b, p: ini, fim, n: 0 };
    while (L.p < fim) {
      const ch = this._var(L), campo = Math.floor(ch / 8), tipo = ch & 7;
      if (tipo === 2) { L.n = this._var(L); if (L.p + L.n > fim) throw new Error('bloco MVT truncado'); }
      const antes = L.p;
      cada(campo, tipo, L);
      if (tipo === 2 && L.p === antes) L.p += L.n;          // quem leu um campo de tamanho só olhou: avança aqui
    }
  },
  _pular(L, tipo) {
    if (tipo === 0) this._var(L);
    else if (tipo === 1) L.p += 8;
    else if (tipo === 5) L.p += 4;
    else if (tipo !== 2) throw new Error('tipo de campo protobuf não aceito: ' + tipo);
  },
  _int64(L) {                                 // varint de int64 lido exato (BigInt) e devolvido como número
    let r = 0n, s = 0n, x;
    do { if (L.p >= L.fim) throw new Error('bloco MVT truncado'); x = L.b[L.p++]; r |= BigInt(x & 0x7f) << s; s += 7n; } while (x & 0x80);
    r = BigInt.asIntN(64, r);
    return Number(r);
  },
  _empacotados(L) {                           // repeated uint32 [packed=true]
    const fim = L.p + L.n, sub = { b: L.b, p: L.p, fim }, v = [];
    while (sub.p < fim) v.push(this._var(sub));
    L.p = fim; return v;
  },
  _texto(b, ini, n) { return new TextDecoder('utf-8').decode(b.subarray(ini, ini + n)); },

  _camada(b, ini, fim) {
    const c = { nome: '', extent: 4096, versao: 1, chaves: [], valores: [], feicoes: [] }, cruas = [];
    this._msg(b, ini, fim, (campo, tipo, L) => {
      if (campo === 1 && tipo === 2) c.nome = this._texto(b, L.p, L.n);
      else if (campo === 2 && tipo === 2) cruas.push([L.p, L.p + L.n]);
      else if (campo === 3 && tipo === 2) c.chaves.push(this._texto(b, L.p, L.n));
      else if (campo === 4 && tipo === 2) c.valores.push(this._valor(b, L.p, L.p + L.n));
      else if (campo === 5 && tipo === 0) c.extent = this._var(L);
      else if (campo === 15 && tipo === 0) c.versao = this._var(L);
      else this._pular(L, tipo);
    });
    c.feicoes = cruas.map(([i, f]) => this._feicao(b, i, f, c));   // chaves e valores podem vir depois das feições
    return c;
  },
  _valor(b, ini, fim) {
    let v = null;
    this._msg(b, ini, fim, (campo, tipo, L) => {
      if (campo === 1 && tipo === 2) v = this._texto(b, L.p, L.n);
      else if (campo === 2 && tipo === 5) { v = new DataView(b.buffer, b.byteOffset + L.p, 4).getFloat32(0, true); L.p += 4; }
      else if (campo === 3 && tipo === 1) { v = new DataView(b.buffer, b.byteOffset + L.p, 8).getFloat64(0, true); L.p += 8; }
      else if (campo === 4 && tipo === 0) v = this._int64(L);                                              // int64: negativo vem em complemento de 2 (10 bytes)
      else if (campo === 5 && tipo === 0) v = this._var(L);
      else if (campo === 6 && tipo === 0) { const u = this._var(L); v = u % 2 ? -(u + 1) / 2 : u / 2; }                 // sint64 (zigue-zague)
      else if (campo === 7 && tipo === 0) v = this._var(L) !== 0;
      else this._pular(L, tipo);
    });
    return v;
  },
  _feicao(b, ini, fim, c) {
    const f = { id: null, tipo: 0, props: {}, geom: [] };
    let tags = [], cmds = [];
    this._msg(b, ini, fim, (campo, tipo, L) => {
      if (campo === 1 && tipo === 0) f.id = this._var(L);
      else if (campo === 2 && tipo === 2) tags = this._empacotados(L);
      else if (campo === 3 && tipo === 0) f.tipo = this._var(L);
      else if (campo === 4 && tipo === 2) cmds = this._empacotados(L);
      else this._pular(L, tipo);
    });
    for (let i = 0; i + 1 < tags.length; i += 2) {
      const k = c.chaves[tags[i]]; if (k != null && tags[i + 1] < c.valores.length) f.props[k] = c.valores[tags[i + 1]];
    }
    f.geom = this.geometria(cmds);
    return f;
  },
  /** comandos → lista de partes (anéis, linhas ou pontos), cada uma uma lista de [x, y]; o anel fechado repete o 1º ponto */
  geometria(cmds) {
    const zz = n => (n % 2 ? -(n + 1) / 2 : n / 2);
    const partes = []; let x = 0, y = 0, i = 0, parte = null;
    while (i < cmds.length) {
      const c = cmds[i++], id = c & 7, n = Math.floor(c / 8);
      if (id === 1 || id === 2) {
        for (let k = 0; k < n; k++) {
          if (i + 1 >= cmds.length) break;                  // comando com menos parâmetros que o anunciado: para aqui
          x += zz(cmds[i++]); y += zz(cmds[i++]);
          if (id === 1 || !parte) { parte = []; partes.push(parte); }
          parte.push([x, y]);
        }
      } else if (id === 7) { if (parte && parte.length) parte.push([parte[0][0], parte[0][1]]); }
      else throw new Error('comando de geometria MVT desconhecido: ' + id);
    }
    return partes;
  },

  /* ── geometria no plano do bloco ──────────────────────────────────────── */
  dentro(px, py, partes) {                    // par-ímpar sobre todos os anéis: furos ficam de fora
    let d = false;
    for (const a of partes) for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const xi = a[i][0], yi = a[i][1], xj = a[j][0], yj = a[j][1];
      if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) d = !d;
    }
    return d;
  },
  distLinha(px, py, partes) {
    let m = Infinity;
    for (const a of partes) for (let i = 1; i < a.length; i++) {
      const x1 = a[i - 1][0], y1 = a[i - 1][1], dx = a[i][0] - x1, dy = a[i][1] - y1, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
      m = Math.min(m, Math.hypot(px - x1 - t * dx, py - y1 - t * dy));
    }
    return m;
  },
  /** retângulo da feição nas coordenadas do bloco [x0, y0, x1, y1], guardado nela */
  caixa(f) {
    if (f._cx) return f._cx;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const a of f.geom) for (const p of a) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return (f._cx = [x0, y0, x1, y1]);
  },
  area(partes) {                              // soma com sinal (exterior +, furo −, na convenção do MVT com y para baixo)
    let s = 0;
    for (const a of partes) for (let i = 1; i < a.length; i++) s += a[i - 1][0] * a[i][1] - a[i][0] * a[i - 1][1];
    return s / 2;
  },
};

const TilesVetoriais = {
  /**
   * opções: url(coords, camadas) → endereço do bloco; cabecalhos() → cabeçalhos do fetch (login);
   *         camadas() → nomes ligados, na ordem de desenho; zmin {camada: zoom};
   *         estilo(camada, props) → {cor, larg, preench, opac, traco, opacLinha, desloc, ponta}; aoErro(status, mensagem);
   *           (desloc → deslocamento do tracejado, para o traço que anda; ponta → 'round' arredonda as pontas da linha)
   *         clicaveis [camadas] → só elas respondem a feicaoEm (sem a opção, todas);
   *         rotulos(camada) → {texto(props), classe, fonte, folga} ou null; aoClicarRotulo(camada, id, props, evento);
   *         paneRotulos → painel do Leaflet dos rótulos
   *         zNativo → maior zoom com bloco próprio (acima dele, o bloco desse zoom é ampliado); existe(z, x, y) → o bloco
   *         existe? (sem a opção, todo bloco é pedido); cache → Map dos blocos já lidos (só para blocos que não mudam)
   */
  camada(o) {
    const Classe = L.GridLayer.extend({
      createTile(coords, pronto) {
        const t = L.DomUtil.create('canvas', 'tv-bloco'), tam = this.getTileSize(), r = window.devicePixelRatio || 1;
        t.width = tam.x * r; t.height = tam.y * r; t.style.width = tam.x + 'px'; t.style.height = tam.y + 'px';
        const nomes = o.camadas().filter(c => coords.z >= (o.zmin[c] == null ? 99 : o.zmin[c]));
        t._mvt = {}; t._nomes = nomes;
        // acima do zoom nativo: o bloco da tela é um pedaço do bloco nativo que o contém (dz zooms acima, a partir da posição fx, fy)
        const dz = o.zNativo != null && coords.z > o.zNativo ? coords.z - o.zNativo : 0, lado = Math.pow(2, dz);
        const fonte = { z: coords.z - dz, x: Math.floor(coords.x / lado), y: Math.floor(coords.y / lado) };
        t._tr = { esc: lado, fx: coords.x - fonte.x * lado, fy: coords.y - fonte.y * lado };
        if (!nomes.length || (o.existe && !o.existe(fonte.z, fonte.x, fonte.y))) { setTimeout(() => pronto(null, t), 0); return t; }
        const buscar = sinal => fetch(o.url(fonte, nomes), { headers: o.cabecalhos ? o.cabecalhos() : {}, signal: sinal })
          .then(async res => {
            if (res.status === 204) return {};
            if (!res.ok) { let j = null; try { j = await res.json(); } catch (_) {} throw Object.assign(new Error((j && j.erro) || ('erro ' + res.status)), { status: res.status }); }
            return MVT.ler(new Uint8Array(await res.arrayBuffer()));
          });
        let lido;
        if (o.cache) {                                        // bloco que não muda: lido uma vez e repartido entre os blocos da tela
          const ch = fonte.z + '/' + fonte.x + '/' + fonte.y + '/' + nomes.join(',');
          lido = o.cache.get(ch);
          if (!lido) {
            lido = buscar(); o.cache.set(ch, lido); lido.catch(() => o.cache.delete(ch));
            if (o.cache.size > (o.cacheMax || 96)) o.cache.delete(o.cache.keys().next().value);
          }
        } else { const ctrl = t._ctrl = new AbortController(); lido = buscar(ctrl.signal); }
        lido.then(mvt => { t._mvt = mvt; TilesVetoriais._desenhar(t, nomes, o, r); })
          .then(() => pronto(null, t))
          .catch(e => { if (e.name !== 'AbortError' && o.aoErro) o.aoErro(e.status || 0, e.message); pronto(e.name === 'AbortError' ? null : e, t); });
        return t;
      },
    });
    const g = new Classe({ pane: o.pane, maxNativeZoom: o.maxNativeZoom || 20, maxZoom: o.maxZoom || 22, updateWhenZooming: false, keepBuffer: 1 });
    g.on('tileunload', e => { if (e.tile && e.tile._ctrl) e.tile._ctrl.abort(); });
    g.feicaoEm = latlng => TilesVetoriais._feicaoEm(g, latlng, o);
    if (o.rotulos) {
      g._rot = L.layerGroup(); g._rotM = {};
      // com blocos ainda chegando, espera todos (evento "load"): assim um redesenho não apaga e repõe os rótulos
      const agendar = () => { clearTimeout(g._rotT); g._rotT = setTimeout(() => { if (g._map && !g.isLoading()) TilesVetoriais._rotular(g, o); }, 60); };
      g._rotAgendar = agendar;
      g.on('add', () => { g._rotMapa = g._map; g._rot.addTo(g._map); g._map.on('moveend', agendar); agendar(); });
      g.on('remove', () => { clearTimeout(g._rotT); const m = g._rotMapa; if (m) { m.off('moveend', agendar); m.removeLayer(g._rot); } g._rot.clearLayers(); g._rotM = {}; g._rotMapa = null; });
      g.on('load', agendar); g.on('tileload', agendar);
    }
    return g;
  },

  /* ── rótulos ──────────────────────────────────────────────────────────── */
  _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _largura(texto, fonte) {
    const c = this._ctxMedida || (this._ctxMedida = document.createElement('canvas').getContext('2d'));
    c.font = fonte || '600 11px sans-serif'; return c.measureText(texto).width;
  },
  /** ponto do rótulo de um polígono (anéis em pixels do mundo) dentro da vista V: {x, y, nota} ou null */
  _pontoArea(aneis, V) {
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const a of aneis) for (const p of a) { if (p[0] < bx0) bx0 = p[0]; if (p[0] > bx1) bx1 = p[0]; if (p[1] < by0) by0 = p[1]; if (p[1] > by1) by1 = p[1]; }
    const x0 = Math.max(bx0, V.x0), x1 = Math.min(bx1, V.x1), y0 = Math.max(by0, V.y0), y1 = Math.min(by1, V.y1);
    if (!(x0 < x1 && y0 < y1)) return null;
    const cx = (V.x0 + V.x1) / 2, cy = (V.y0 + V.y1) / 2;
    let melhor = null;
    for (const f of [0.5, 0.3, 0.7]) {
      const y = y0 + (y1 - y0) * f, xs = [];
      for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
        const yi = a[i][1], yj = a[j][1];
        if ((yi > y) !== (yj > y)) xs.push(a[i][0] + (y - yi) * (a[j][0] - a[i][0]) / (yj - yi));
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {           // par-ímpar: entre o 1º e o 2º cruzamento está dentro, e assim por diante
        const l = Math.max(xs[i], x0), r = Math.min(xs[i + 1], x1); if (r <= l) continue;
        const x = (l + r) / 2, nota = (r - l) - 0.001 * Math.hypot(x - cx, y - cy);     // o mais largo; no empate, o mais perto do centro da tela
        if (!melhor || nota > melhor.nota) melhor = { x, y, nota };
      }
    }
    return melhor;
  },
  /** ponto do rótulo de uma linha (partes em pixels do mundo): o meio do trecho visível mais comprido */
  _pontoLinha(partes, V) {
    const den = (p, m) => p[0] >= V.x0 + m && p[0] <= V.x1 - m && p[1] >= V.y0 + m && p[1] <= V.y1 - m;
    let melhor = null;
    for (const a of partes) {
      let seg = [], tot = 0;
      for (let i = 1; i < a.length; i++) if (den(a[i - 1], 4) && den(a[i], 4)) { const c = Math.hypot(a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1]); seg.push([a[i - 1], a[i], c]); tot += c; }
      if (!tot || (melhor && tot <= melhor.nota)) continue;
      let falta = tot / 2;
      for (const s of seg) { if (falta <= s[2]) { const t = s[2] ? falta / s[2] : 0; melhor = { x: s[0][0] + t * (s[1][0] - s[0][0]), y: s[0][1] + t * (s[1][1] - s[0][1]), nota: tot }; break; } falta -= s[2]; }
    }
    return melhor;
  },
  _rotular(g, o) {
    const m = g._map, z = g._tileZoom; if (!m || z == null || !g._rot) return;
    const tam = g.getTileSize(), vb = m.getBounds(), nw = m.project(vb.getNorthWest(), z), se = m.project(vb.getSouthEast(), z);
    const V = { x0: nw.x, y0: nw.y, x1: se.x, y1: se.y }, ant = g._rotM, cand = {};
    const velho = {};                                        // posição atual de cada rótulo, em pixels do mundo neste zoom
    for (const k in ant) { const p = m.project(ant[k].getLatLng(), z); velho[k] = { x: p.x, y: p.y, fica: false }; }
    for (const key in g._tiles) {
      const tl = g._tiles[key], t = tl.el; if (!tl.current || !t || !t._mvt || !t._nomes || tl.coords.z !== z) continue;
      const tr = t._tr || { esc: 1, fx: 0, fy: 0 };
      const ox = (tl.coords.x - tr.fx) * tam.x, oy = (tl.coords.y - tr.fy) * tam.y;
      for (const nome of t._nomes) {
        const cfg = o.rotulos(nome), c = t._mvt[nome]; if (!cfg || !c) continue;
        const s = tam.x * tr.esc / c.extent;
        for (const f of c.feicoes) {
          if (f.id == null || (f.tipo !== 2 && f.tipo !== 3)) continue;
          if (tr.esc > 1) {                                  // bloco ampliado: só o que toca este pedaço dele
            const b = MVT.caixa(f), x0 = tr.fx * tam.x / s, y0 = tr.fy * tam.y / s, la = tam.x / s;
            if (b[2] < x0 || b[0] > x0 + la || b[3] < y0 || b[1] > y0 + la) continue;
          }
          const chave = nome + ':' + f.id, pts = f.geom.map(a => a.map(p => [ox + p[0] * s, oy + p[1] * s]));
          const v = velho[chave];
          if (v && !v.fica && v.x >= V.x0 && v.x <= V.x1 && v.y >= V.y0 && v.y <= V.y1 &&
              (f.tipo === 3 ? MVT.dentro(v.x, v.y, pts) : MVT.distLinha(v.x, v.y, pts) <= 2)) {
            v.fica = true; cand[chave] = { chave, nome, id: f.id, props: f.props, cfg, x: v.x, y: v.y, nota: Infinity }; continue;
          }
          if (cand[chave] && cand[chave].nota === Infinity) continue;
          const r = f.tipo === 3 ? this._pontoArea(pts, V) : this._pontoLinha(pts, V);
          if (r && (!cand[chave] || r.nota > cand[chave].nota)) cand[chave] = { chave, nome, id: f.id, props: f.props, cfg, x: r.x, y: r.y, nota: r.nota };
        }
      }
    }
    const lista = Object.values(cand).sort((a, b) => a.nota === b.nota ? 0 : b.nota > a.nota ? 1 : -1), postos = [], caixas = [];
    for (const it of lista) {
      if (postos.length >= 400) break;
      it.texto = String(it.cfg.texto(it.props) || ''); if (!it.texto) continue;
      it.css = typeof it.cfg.estilo === 'function' ? it.cfg.estilo(it.props) : it.cfg.estilo || '';      // aparência própria do rótulo (opcional)
      const w = this._largura(it.texto, it.cfg.fonte) + (it.cfg.folga == null ? 10 : it.cfg.folga), h = it.cfg.alt || 17;
      const cx = [it.x - w / 2 - 2, it.y - h / 2 - 2, it.x + w / 2 + 2, it.y + h / 2 + 2];
      if (caixas.some(q => cx[0] < q[2] && cx[2] > q[0] && cx[1] < q[3] && cx[3] > q[1])) continue;     // cobriria um rótulo já posto
      caixas.push(cx); postos.push(it);
    }
    const novos = {};
    for (const it of postos) {
      const ll = m.unproject([it.x, it.y], z), a = ant[it.chave];
      if (a && a._texto === it.texto + '\u0000' + (it.css || '')) { if (!a.getLatLng().equals(ll)) a.setLatLng(ll); a._props = it.props; novos[it.chave] = a; delete ant[it.chave]; continue; }
      const mk = L.marker(ll, { pane: o.paneRotulos, keyboard: false, bubblingMouseEvents: true,
        icon: L.divIcon({ className: 'tv-rot', iconSize: null, html: '<span class="' + this._esc(it.cfg.classe || '') + '"' + (it.css ? ' style="' + this._esc(it.css) + '"' : '') + '>' + this._esc(it.texto) + '</span>' }) });
      mk._texto = it.texto + '\u0000' + (it.css || ''); mk._camada = it.nome; mk._fid = it.id; mk._props = it.props;
      mk.on('click', e => { if (o.aoClicarRotulo) o.aoClicarRotulo(mk._camada, mk._fid, mk._props, e); });
      g._rot.addLayer(mk); novos[it.chave] = mk;
    }
    for (const k in ant) g._rot.removeLayer(ant[k]);
    g._rotM = novos;
  },

  _desenhar(t, nomes, o, r) {
    const ctx = t.getContext('2d'), tam = t.width / r;
    ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, tam, tam);
    const tr = t._tr || { esc: 1, fx: 0, fy: 0 }, ox = tr.fx * tam, oy = tr.fy * tam;
    nomes.forEach(nome => {
      const c = t._mvt[nome]; if (!c) return;
      const k = tam * tr.esc / c.extent, folga = 16 / k;
      c.feicoes.forEach(f => {
        if (tr.esc > 1) { const b = MVT.caixa(f); if (b[2] < (ox - 16) / k || b[0] > (ox + tam) / k + folga || b[3] < (oy - 16) / k || b[1] > (oy + tam) / k + folga) return; }   // fora deste pedaço do bloco ampliado
        const e = o.estilo(nome, f.props) || {};
        ctx.beginPath();
        f.geom.forEach(a => a.forEach((p, i) => { if (i) ctx.lineTo(p[0] * k - ox, p[1] * k - oy); else ctx.moveTo(p[0] * k - ox, p[1] * k - oy); }));
        if (f.tipo === 3 && e.preench) { ctx.globalAlpha = e.opac == null ? 0.15 : e.opac; ctx.fillStyle = e.preench; ctx.fill('evenodd'); ctx.globalAlpha = 1; }
        if (f.tipo === 2 || f.tipo === 3) { ctx.setLineDash(e.traco || []); ctx.lineDashOffset = e.desloc || 0; ctx.lineCap = e.ponta || 'butt'; ctx.lineWidth = e.larg || 1; ctx.strokeStyle = e.cor || '#333'; ctx.globalAlpha = e.opacLinha == null ? 1 : e.opacLinha; ctx.stroke(); ctx.globalAlpha = 1; }
      });
    });
    ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.lineCap = 'butt';
  },

  /** feição sob o ponto: { camada, id, props } — de cima para baixo na ordem de desenho; polígonos pelo interior, linhas a até 6 px */
  _feicaoEm(g, latlng, o) {
    const m = g._map; if (!m) return null;
    const z = g._tileZoom; if (z == null) return null;
    const tam = g.getTileSize(), p = m.project(latlng, z), cx = Math.floor(p.x / tam.x), cy = Math.floor(p.y / tam.y);
    const b = g._tiles[cx + ':' + cy + ':' + z]; if (!b || !b.el || !b.el._mvt) return null;
    const t = b.el, nomes = t._nomes.filter(n => !o.clicaveis || o.clicaveis.includes(n)).reverse();   // divisões e zonas não tomam o clique
    for (const nome of nomes) {
      const c = t._mvt[nome]; if (!c) continue;
      const tr = t._tr || { esc: 1, fx: 0, fy: 0 };
      const k = c.extent / (tam.x * tr.esc), px = (p.x - (cx - tr.fx) * tam.x) * k, py = (p.y - (cy - tr.fy) * tam.y) * k;
      let achou = null, menor = Infinity;
      for (const f of c.feicoes) {
        if (f.tipo === 3 && MVT.dentro(px, py, f.geom)) { const a = Math.abs(MVT.area(f.geom)); if (a < menor) { menor = a; achou = f; } }   // o menor que contém o ponto
        else if (f.tipo === 2) { const d = MVT.distLinha(px, py, f.geom); if (d <= 6 * k && d < menor) { menor = d; achou = f; } }
      }
      if (achou) return { camada: nome, id: achou.id, props: achou.props };
    }
    return null;
  },
};
window.MVT = MVT;
window.TilesVetoriais = TilesVetoriais;

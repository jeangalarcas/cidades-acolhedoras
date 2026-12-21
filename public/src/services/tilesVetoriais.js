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
 *     levado às coordenadas do bloco e testado nos polígonos (par-ímpar, que respeita os furos) e nas linhas.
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
  area(partes) {                              // soma com sinal (exterior +, furo −, na convenção do MVT com y para baixo)
    let s = 0;
    for (const a of partes) for (let i = 1; i < a.length; i++) s += a[i - 1][0] * a[i][1] - a[i][0] * a[i - 1][1];
    return s / 2;
  },
};

const TilesVetoriais = {
  /**
   * opções: url(coords, camadas) → endereço do bloco; cabecalhos() → cabeçalhos do fetch (login);
   *         camadas() → nomes ligados, na ordem de desenho; zmin {camada: zoom}; estilo(camada, props) → {cor, larg, preench, opac, traco};
   *         aoErro(status, mensagem)
   */
  camada(o) {
    const Classe = L.GridLayer.extend({
      createTile(coords, pronto) {
        const t = L.DomUtil.create('canvas', 'tv-bloco'), tam = this.getTileSize(), r = window.devicePixelRatio || 1;
        t.width = tam.x * r; t.height = tam.y * r; t.style.width = tam.x + 'px'; t.style.height = tam.y + 'px';
        const nomes = o.camadas().filter(c => coords.z >= (o.zmin[c] == null ? 99 : o.zmin[c]));
        t._mvt = {}; t._nomes = nomes;
        if (!nomes.length) { setTimeout(() => pronto(null, t), 0); return t; }
        const ctrl = t._ctrl = new AbortController();
        fetch(o.url(coords, nomes), { headers: o.cabecalhos(), signal: ctrl.signal })
          .then(async res => {
            if (res.status === 204) return;
            if (!res.ok) { let j = null; try { j = await res.json(); } catch (_) {} throw Object.assign(new Error((j && j.erro) || ('erro ' + res.status)), { status: res.status }); }
            t._mvt = MVT.ler(new Uint8Array(await res.arrayBuffer()));
            TilesVetoriais._desenhar(t, nomes, o, r);
          })
          .then(() => pronto(null, t))
          .catch(e => { if (e.name !== 'AbortError' && o.aoErro) o.aoErro(e.status || 0, e.message); pronto(e.name === 'AbortError' ? null : e, t); });
        return t;
      },
    });
    const g = new Classe({ pane: o.pane, maxNativeZoom: o.maxNativeZoom || 20, maxZoom: o.maxZoom || 22, updateWhenZooming: false, keepBuffer: 1 });
    g.on('tileunload', e => { if (e.tile && e.tile._ctrl) e.tile._ctrl.abort(); });
    g.feicaoEm = latlng => TilesVetoriais._feicaoEm(g, latlng, o);
    return g;
  },

  _desenhar(t, nomes, o, r) {
    const ctx = t.getContext('2d'), tam = t.width / r;
    ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, tam, tam);
    nomes.forEach(nome => {
      const c = t._mvt[nome]; if (!c) return;
      const k = tam / c.extent;
      c.feicoes.forEach(f => {
        const e = o.estilo(nome, f.props) || {};
        ctx.beginPath();
        f.geom.forEach(a => a.forEach((p, i) => { if (i) ctx.lineTo(p[0] * k, p[1] * k); else ctx.moveTo(p[0] * k, p[1] * k); }));
        if (f.tipo === 3 && e.preench) { ctx.globalAlpha = e.opac == null ? 0.15 : e.opac; ctx.fillStyle = e.preench; ctx.fill('evenodd'); ctx.globalAlpha = 1; }
        if (f.tipo === 2 || f.tipo === 3) { ctx.setLineDash(e.traco || []); ctx.lineWidth = e.larg || 1; ctx.strokeStyle = e.cor || '#333'; ctx.stroke(); }
      });
    });
    ctx.setLineDash([]);
  },

  /** feição sob o ponto: { camada, id, props } — de cima para baixo na ordem de desenho; polígonos pelo interior, linhas a até 6 px */
  _feicaoEm(g, latlng, o) {
    const m = g._map; if (!m) return null;
    const z = g._tileZoom; if (z == null) return null;
    const tam = g.getTileSize(), p = m.project(latlng, z), cx = Math.floor(p.x / tam.x), cy = Math.floor(p.y / tam.y);
    const b = g._tiles[cx + ':' + cy + ':' + z]; if (!b || !b.el || !b.el._mvt) return null;
    const t = b.el, nomes = t._nomes.slice().reverse();
    for (const nome of nomes) {
      const c = t._mvt[nome]; if (!c) continue;
      const k = c.extent / tam.x, px = (p.x - cx * tam.x) * k, py = (p.y - cy * tam.y) * k;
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

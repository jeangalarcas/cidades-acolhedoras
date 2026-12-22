/**
 * SGA — Leitor de nuvens de pontos no formato COPC (F059: Planalto nº 11 e 12; Nova Prata NP34) · usado por nuvemPontos.js
 *
 * COPC (Cloud Optimized Point Cloud 1.0, Hobu, Inc., copc.io) é um arquivo LAZ 1.4 (ASPRS LAS 1.4, formatos de ponto 6, 7 ou 8)
 * com os pontos organizados em blocos de uma octree: cada bloco (nó) é um trecho comprimido do arquivo, lido sozinho por partes
 * (cabeçalho Range), e os níveis de cima trazem uma amostra dos de baixo. Este leitor segue a especificação:
 *   • cabeçalho LAS 1.4 (375 bytes) e o registro "copc"/1 logo depois dele (centro e meio-lado do cubo raiz, espaçamento do nível
 *     0, posição e tamanho da página raiz da hierarquia);
 *   • hierarquia ("copc"/1000): páginas de entradas de 32 bytes (nível, x, y, z, posição, tamanho, nº de pontos); nº de pontos −1
 *     aponta outra página, 0 é bloco sem pontos; os limites de cada bloco vêm da chave, como no EPT;
 *   • sistema de referência: registro "LASF_Projection"/2112 (WKT), de onde sai o código EPSG;
 *   • pontos: cada bloco é descomprimido pelo laz-perf (Hobu, Inc., licença Apache-2.0; WebAssembly) e lido conforme o formato
 *     do ponto (X, Y, Z inteiros com escala e deslocamento, intensidade, retorno, classificação, cor).
 * Roda igual no navegador e no Node (testes). Não guarda nada: quem chama fornece a "fonte" { ler(inicio, fimExclusivo) }.
 */
(function (raiz) {
  'use strict';
  const erro = (m, extra) => Object.assign(new Error(m), extra || {});
  const u64 = (dv, o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296;
  const texto = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = b[o + i]; if (!c) break; s += String.fromCharCode(c); } return s; };
  const TAM_PONTO = { 6: 30, 7: 36, 8: 38 };          // LAS 1.4, tamanho mínimo do registro de cada formato
  const MAX_BLOCO = 64 * 1024 * 1024, MAX_PAGINA = 32 * 1024 * 1024, MAX_VLRS = 4 * 1024 * 1024;

  /** fonte por endereço (https), com leitura por partes; se a origem ignora o Range, só serve arquivo de até 64 MB */
  function fontePorUrl(url, op) {
    const f = (op && op.fetch) || raiz.fetch.bind(raiz);
    let inteiro = null, tamanho = null;
    return {
      url,
      async ler(a, b) {
        if (!(b > a)) return new Uint8Array(0);
        if (inteiro) return inteiro.subarray(a, b);
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let r;
        try { r = await f(url, { headers: { Range: 'bytes=' + a + '-' + (b - 1) }, signal: ctl ? ctl.signal : undefined, cache: 'no-store' }); }
        catch (e) { throw erro('a nuvem não pôde ser lida: sem conexão, endereço fora do ar ou origem sem permissão de leitura pelo navegador (CORS)', { causa: e }); }
        if (r.status === 206) {
          const cr = /\/(\d+)$/.exec(r.headers.get('Content-Range') || ''); if (cr) tamanho = Number(cr[1]);
          const buf = new Uint8Array(await r.arrayBuffer());
          if (buf.length < b - a && !(tamanho != null && a + buf.length >= tamanho)) throw erro('a origem devolveu menos bytes que o pedido');
          return buf;
        }
        if (r.status === 200) {                              // a origem não lê por partes
          const n = Number(r.headers.get('Content-Length') || 0);
          if (!n || n > MAX_BLOCO) { if (ctl) ctl.abort(); throw erro('a origem da nuvem não aceita leitura por partes (Range); sem isso, só arquivos de até 64 MB'); }
          inteiro = new Uint8Array(await r.arrayBuffer()); tamanho = inteiro.length;
          return inteiro.subarray(a, b);
        }
        throw erro('a origem da nuvem respondeu ' + r.status);
      },
      tamanho: () => tamanho, porPartes: () => !inteiro,
    };
  }

  /** WKT (1 ou 2) → código EPSG do sistema projetado (ou do geográfico, se não houver projetado); null se o texto não diz */
  function epsgDoWkt(wkt) {
    if (!wkt) return null;
    const s = String(wkt);
    let i = 0;
    const no = () => {                                        // NOME[ arg, arg, … ]
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*[\[(]/.exec(s.slice(i)); if (!m) return null;
      i += m[0].length; const n = { nome: m[1].toUpperCase(), args: [] };
      for (;;) {
        while (/\s/.test(s[i] || '')) i++;
        if (i >= s.length) return n;
        if (s[i] === ']' || s[i] === ')') { i++; return n; }
        if (s[i] === ',') { i++; continue; }
        if (s[i] === '"') { let j = i + 1; while (j < s.length && s[j] !== '"') j++; n.args.push(s.slice(i + 1, j)); i = j + 1; continue; }   // aspas dobradas num nome viram dois textos: não muda o código
        const sub = /^\s*[A-Za-z_][A-Za-z0-9_]*\s*[\[(]/.test(s.slice(i, i + 80)) ? no() : null;
        if (sub) { n.args.push(sub); continue; }
        let j = i; while (j < s.length && !/[,\])]/.test(s[j])) j++;
        n.args.push(s.slice(i, j).trim()); i = j;
      }
    };
    let arv; try { arv = no(); } catch (_) { return null; }
    if (!arv) return null;
    const achar = (n, nomes) => { if (!n || typeof n !== 'object') return null; if (nomes.includes(n.nome)) return n; for (const a of n.args) { const r = achar(a, nomes); if (r) return r; } return null; };
    const codigo = n => { if (!n) return null; for (let k = n.args.length - 1; k >= 0; k--) { const a = n.args[k];
      if (a && typeof a === 'object' && (a.nome === 'AUTHORITY' || a.nome === 'ID') && String(a.args[0]).toUpperCase() === 'EPSG') { const c = Number(a.args[1]); return Number.isInteger(c) && c > 0 ? c : null; } } return null; };
    return codigo(achar(arv, ['PROJCS', 'PROJCRS', 'PROJECTEDCRS'])) || codigo(achar(arv, ['GEOGCS', 'GEOGCRS', 'GEOGRAPHICCRS', 'GEODCRS']));
  }

  /** abre a nuvem: confere o cabeçalho, lê os registros e a página raiz da hierarquia */
  async function abrir(fonte) {
    const cab = await fonte.ler(0, 589);
    if (cab.length < 4 || texto(cab, 0, 4) !== 'LASF') throw erro('o arquivo não é LAS/LAZ (não começa por LASF)');
    const dv = new DataView(cab.buffer, cab.byteOffset, cab.byteLength);
    const versao = cab.length > 25 ? cab[24] + '.' + cab[25] : '?';
    if (versao !== '1.4') throw erro('o arquivo é LAS ' + versao + '; o COPC é LAS 1.4');
    if (cab.length < 589 || texto(cab, 377, 16) !== 'copc' || dv.getUint16(393, true) !== 1) throw erro('o arquivo é LAS/LAZ comum, não COPC: converta para COPC (por exemplo, com o PDAL ou o QGIS)');
    const formato = cab[104] & 0x3F, tamPonto = dv.getUint16(105, true);
    if (!(formato in TAM_PONTO)) throw erro('formato de ponto ' + formato + ' não previsto no COPC (6, 7 ou 8)');
    if (tamPonto < TAM_PONTO[formato]) throw erro('tamanho do registro do ponto menor que o do formato ' + formato);
    const tamCab = dv.getUint16(94, true), ondePontos = dv.getUint32(96, true), nVlr = dv.getUint32(100, true);
    const I = { versao, formato, tamPonto, extras: tamPonto - TAM_PONTO[formato], temCor: formato >= 7,
      escala: [dv.getFloat64(131, true), dv.getFloat64(139, true), dv.getFloat64(147, true)], desloc: [dv.getFloat64(155, true), dv.getFloat64(163, true), dv.getFloat64(171, true)],
      min: [dv.getFloat64(187, true), dv.getFloat64(203, true), dv.getFloat64(219, true)], max: [dv.getFloat64(179, true), dv.getFloat64(195, true), dv.getFloat64(211, true)],
      pontos: u64(dv, 247), wkt: null, epsg: null };
    if (!I.escala.every(e => e > 0 && isFinite(e))) throw erro('escala das coordenadas inválida no cabeçalho');
    const p = 429;                                           // 375 (cabeçalho) + 54 (cabeçalho do registro "copc")
    I.centro = [dv.getFloat64(p, true), dv.getFloat64(p + 8, true), dv.getFloat64(p + 16, true)]; I.meioLado = dv.getFloat64(p + 24, true); I.espacamento = dv.getFloat64(p + 32, true);
    const hOnde = u64(dv, p + 40), hTam = u64(dv, p + 48);
    if (!(I.meioLado > 0) || !(I.espacamento > 0)) throw erro('registro COPC inválido (meio-lado ou espaçamento)');
    // demais registros (entre o cabeçalho e os pontos): o sistema de referência
    if (nVlr > 1 && ondePontos > 589 && ondePontos - tamCab <= MAX_VLRS) {
      const b = await fonte.ler(tamCab, ondePontos), d2 = new DataView(b.buffer, b.byteOffset, b.byteLength);
      let o = 0;
      for (let k = 0; k < nVlr && o + 54 <= b.length; k++) {
        const usuario = texto(b, o + 2, 16), id = d2.getUint16(o + 18, true), tam = d2.getUint16(o + 20, true);
        if (usuario === 'LASF_Projection' && id === 2112) I.wkt = new TextDecoder('utf-8').decode(b.subarray(o + 54, Math.min(b.length, o + 54 + tam))).replace(/\0+$/, '');
        o += 54 + tam;
      }
    }
    // o LAS 1.4 também aceita o WKT num registro estendido, depois dos pontos (a copclib grava assim)
    const evOnde = u64(dv, 235), evN = dv.getUint32(243, true);
    if (!I.wkt && evN > 0 && evOnde > 0) {
      let o = evOnde;
      for (let k = 0; k < Math.min(evN, 64); k++) {
        const c = await fonte.ler(o, o + 60); if (c.length < 60) break;
        const d3 = new DataView(c.buffer, c.byteOffset, c.byteLength), tam = u64(d3, 20);
        if (texto(c, 2, 16) === 'LASF_Projection' && d3.getUint16(18, true) === 2112 && tam > 0 && tam <= 1048576) {
          I.wkt = new TextDecoder('utf-8').decode(await fonte.ler(o + 60, o + 60 + tam)).replace(/\0+$/, ''); break;
        }
        o += 60 + tam;
      }
    }
    I.epsg = epsgDoWkt(I.wkt);
    const N = { info: I, fonte, nos: new Map(), paginas: new Map(), _pend: new Map() };
    await lerPagina(N, hOnde, hTam);
    if (!N.nos.has('0-0-0-0') && !N.paginas.has('0-0-0-0')) throw erro('a hierarquia do COPC não tem o bloco raiz');
    return N;
  }

  const chave = (d, x, y, z) => d + '-' + x + '-' + y + '-' + z;
  /** limites do bloco pela chave (cubo raiz dividido em 2^nível partes por eixo, como no EPT) */
  function limitesDoNo(I, d, x, y, z) {
    const lado = 2 * I.meioLado / Math.pow(2, d), m = [I.centro[0] - I.meioLado + x * lado, I.centro[1] - I.meioLado + y * lado, I.centro[2] - I.meioLado + z * lado];
    return { min: m, max: [m[0] + lado, m[1] + lado, m[2] + lado], lado };
  }
  async function lerPagina(N, onde, tam) {
    const k = onde + ':' + tam;
    if (N._pend.has(k)) return N._pend.get(k);
    const pr = (async () => {
      if (!tam || tam % 32 || tam > MAX_PAGINA) throw erro('página da hierarquia do COPC inválida');
      const b = await N.fonte.ler(onde, onde + tam);
      if (b.length < tam) throw erro('página da hierarquia do COPC incompleta');
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      for (let o = 0; o + 32 <= tam; o += 32) {
        const d = dv.getInt32(o, true), x = dv.getInt32(o + 4, true), y = dv.getInt32(o + 8, true), z = dv.getInt32(o + 12, true);
        const pos = u64(dv, o + 16), n = dv.getInt32(o + 24, true), pts = dv.getInt32(o + 28, true);
        if (d < 0 || d > 30) continue;
        const c = chave(d, x, y, z);
        if (pts === -1) N.paginas.set(c, { onde: pos, tam: n, lida: false });
        else N.nos.set(c, { chave: c, d, x, y, z, onde: pos, tam: n, pontos: pts, limites: limitesDoNo(N.info, d, x, y, z) });
      }
    })();
    N._pend.set(k, pr);
    return pr;
  }
  /** garante que as entradas dos filhos de um bloco estejam lidas (a hierarquia pode vir em várias páginas) */
  async function carregarFilhos(N, no) {
    const filhos = [];
    for (let i = 0; i < 8; i++) {
      const c = chave(no.d + 1, no.x * 2 + (i & 1), no.y * 2 + ((i >> 1) & 1), no.z * 2 + ((i >> 2) & 1));
      const pg = N.paginas.get(c);
      if (pg && !pg.lida) { pg.lida = true; await lerPagina(N, pg.onde, pg.tam); }
      const f = N.nos.get(c); if (f) filhos.push(f);
    }
    return filhos;
  }
  function filhosLidos(N, no) {
    const filhos = []; let falta = false;
    for (let i = 0; i < 8; i++) {
      const c = chave(no.d + 1, no.x * 2 + (i & 1), no.y * 2 + ((i >> 1) & 1), no.z * 2 + ((i >> 2) & 1));
      const pg = N.paginas.get(c); if (pg && !pg.lida) falta = true;
      const f = N.nos.get(c); if (f) filhos.push(f);
    }
    return { filhos, falta };
  }

  /** descomprime um bloco: X, Y, Z inteiros como no arquivo (coordenada = inteiro × escala + deslocamento), e os atributos */
  async function lerNo(N, no, lazPerf) {
    const I = N.info, n = no.pontos;
    if (!(n > 0)) return { n: 0, xyz: new Int32Array(0), intensidade: new Uint16Array(0), classe: new Uint8Array(0), retorno: new Uint8Array(0), cor: I.temCor ? new Uint16Array(0) : null };
    if (!(no.tam > 0) || no.tam > MAX_BLOCO) throw erro('bloco da nuvem com tamanho inválido');
    const comp = await N.fonte.ler(no.onde, no.onde + no.tam);
    if (comp.length < no.tam) throw erro('bloco da nuvem incompleto');
    const L = lazPerf, pc = L._malloc(comp.length), pp = L._malloc(I.tamPonto), dec = new L.ChunkDecoder();
    const out = { n, xyz: new Int32Array(n * 3), intensidade: new Uint16Array(n), classe: new Uint8Array(n), retorno: new Uint8Array(n), cor: I.temCor ? new Uint16Array(n * 3) : null };
    try {
      L.HEAPU8.set(comp, pc);
      dec.open(I.formato, I.tamPonto, pc);
      for (let i = 0; i < n; i++) {
        dec.getPoint(pp);
        const dv = new DataView(L.HEAPU8.buffer, pp, I.tamPonto);      // a memória do WebAssembly pode ter crescido: visão nova a cada ponto
        out.xyz[i * 3] = dv.getInt32(0, true); out.xyz[i * 3 + 1] = dv.getInt32(4, true); out.xyz[i * 3 + 2] = dv.getInt32(8, true);
        out.intensidade[i] = dv.getUint16(12, true); out.retorno[i] = dv.getUint8(14); out.classe[i] = dv.getUint8(16);
        if (out.cor) { out.cor[i * 3] = dv.getUint16(30, true); out.cor[i * 3 + 1] = dv.getUint16(32, true); out.cor[i * 3 + 2] = dv.getUint16(34, true); }
      }
    } finally { try { dec.delete(); } catch (_) {} L._free(pc); L._free(pp); }
    return out;
  }

  const API = { fontePorUrl, abrir, lerPagina, carregarFilhos, filhosLidos, lerNo, limitesDoNo, epsgDoWkt, chave, TAM_PONTO };
  raiz.CopcLeitor = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * SGA — Imagens 360° (F079: Luiziana nº 185 a 188 e 193, Treze de Maio nº 169 e 172, Planalto nº 20, Nova Prata NP57;
 * baixar a imagem: F081, Luiziana nº 189 e 192) · rotas em server/routes/imagens360.js.
 *
 * Regras e leitura dos metadados do arquivo (sem biblioteca de terceiros, só leitura de bytes):
 *   • Camada de imagens 360°: nome, tipo (terrestre ou aérea), acesso (perfil, logado ou público) e raio de busca da melhor foto.
 *   • Panorama aceito: projeção equiretangular — inteira (largura = 2 × altura) ou recortada, quando o arquivo traz o recorte nas
 *     propriedades GPano do XMP (Google, "Photo Sphere XMP Metadata": FullPanoWidthPixels, CroppedAreaImageWidthPixels…).
 *   • Posição: a informada na hora do envio ou a do GPS gravado no arquivo (EXIF, CIPA DC-008 "Exif 2.32": GPSLatitude,
 *     GPSLongitude e GPSAltitude, com as referências N/S, E/W e acima/abaixo do nível do mar).
 *   • Direção do centro da imagem (graus a partir do norte, no sentido horário): a informada; senão GPano:PoseHeadingDegrees;
 *     senão o GPSImgDirection do EXIF, só quando a referência é o norte verdadeiro ("T"). Sem nenhuma, fica sem direção.
 *   • Data e hora da foto: DateTimeOriginal do EXIF, como a câmera gravou (sem fuso).
 */
const ACESSOS = {
  perfil: 'Restrito: administrador e perfis com a permissão “Ver imagens 360° restritas”',
  logado: 'Usuários do município (logados)',
  publico: 'Público: também na consulta pública do mapa, depois do aceite dos termos de uso',
};
const TIPOS_CAMADA = { terrestre: 'Terrestre', aerea: 'Aérea' };
const RAIO_PADRAO = { terrestre: 50, aerea: 300 };      // sugestão ao criar a camada; o administrador escolhe o raio de cada camada
const RAIO_MAX = 2000;
const BUCKET = 'imagens-360';
const TAMANHO_MAX = 30 * 1024 * 1024;                     // igual ao limite do bucket (o plano gratuito do Supabase aceita até 50 MB por arquivo)
const LARGURA_MIN = 1024, LARGURA_MAX = 32768;
const EXT_DO_TIPO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_POR_CAMADA = 20000;

const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
const txt = (v, max) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const numOuNulo = v => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(',', '.')));

/** camada: { nome, tipo, acesso, raio_busca_m, descricao } conferidos; parcial = só o que veio */
function conferirCamada(b, parcial) {
  b = b || {};
  const o = {};
  if (!parcial || 'nome' in b) {
    const nome = String(b.nome == null ? '' : b.nome).replace(/\s+/g, ' ').trim();
    if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome da camada tem de 2 a 120 caracteres');
    o.nome = nome;
  }
  if (!parcial || 'tipo' in b) {
    if (!TIPOS_CAMADA[b.tipo]) throw erroHttp(400, 'tipo inválido: terrestre ou aérea');
    o.tipo = b.tipo;
  }
  if (!parcial || 'acesso' in b) {
    if (!ACESSOS[b.acesso]) throw erroHttp(400, 'acesso inválido: perfil, logado ou público');
    o.acesso = b.acesso;
  }
  if (!parcial || 'raio_busca_m' in b) {
    const r = numOuNulo(b.raio_busca_m);
    if (r == null && parcial) throw erroHttp(400, 'informe o raio de busca da melhor foto, em metros');
    const v = r == null ? RAIO_PADRAO[o.tipo] || RAIO_PADRAO.terrestre : r;
    if (!Number.isFinite(v) || v < 1 || v > RAIO_MAX) throw erroHttp(400, 'o raio de busca da melhor foto vai de 1 a ' + RAIO_MAX + ' m');
    o.raio_busca_m = Math.round(v * 10) / 10;
  }
  if (!parcial || 'descricao' in b) {
    const d = String(b.descricao == null ? '' : b.descricao).trim();
    if (d.length > 1000) throw erroHttp(400, 'a descrição tem até 1000 caracteres');
    o.descricao = d || null;
  }
  return o;
}

/** direção em graus [0, 360) ou null (vazio); lança 400 se inválida */
function conferirDirecao(v) {
  const n = numOuNulo(v);
  if (n == null) return null;
  if (!Number.isFinite(n) || n < 0 || n > 360) throw erroHttp(400, 'a direção vai de 0 a 360 graus (a partir do norte, no sentido horário)');
  return Math.round((n % 360) * 100) / 100;
}
/** lon e lat juntos, ou nenhum: { lon, lat } | null */
function conferirPosicao(lon, lat) {
  const a = numOuNulo(lon), b = numOuNulo(lat);
  if (a == null && b == null) return null;
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 180 || Math.abs(b) > 90) throw erroHttp(400, 'informe a longitude e a latitude juntas, em graus decimais');
  if (a === 0 && b === 0) throw erroHttp(400, 'posição 0, 0 não é aceita');
  return { lon: a, lat: b };
}

/* ── tipo e dimensões pelo conteúdo ─────────────────────────────────────── */
function tipoDoConteudo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** percorre os segmentos do JPEG até o início dos dados (SOS): dimensões (SOFn), EXIF e XMP (APP1) */
function segmentosJpeg(buf) {
  const o = { largura: null, altura: null, tiff: null, xmp: [] };
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xFF) break;
    const m = buf[i + 1];
    if (m === 0xFF) { i++; continue; }                         // bytes de preenchimento
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    if (m === 0xD9 || m === 0xDA) break;                       // fim ou início dos dados da imagem
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) break;
    const ini = i + 4, fim = i + 2 + len;
    if ([0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF].includes(m) && len >= 7 && o.largura == null) {
      o.altura = buf.readUInt16BE(ini + 1); o.largura = buf.readUInt16BE(ini + 3);
    } else if (m === 0xE1) {
      const cab = buf.subarray(ini, Math.min(fim, ini + 64)).toString('latin1');
      if (cab.startsWith('Exif\0\0') && !o.tiff) o.tiff = buf.subarray(ini + 6, fim);
      else if (cab.startsWith('http://ns.adobe.com/xap/1.0/\0')) o.xmp.push(buf.subarray(ini + 29, fim).toString('utf8'));
    }
    i = fim;
  }
  return o;
}

/** PNG: IHDR, eXIf (TIFF) e iTXt "XML:com.adobe.xmp" sem compressão */
function blocosPng(buf) {
  const o = { largura: null, altura: null, tiff: null, xmp: [] };
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), tipo = buf.subarray(i + 4, i + 8).toString('latin1'), ini = i + 8, fim = ini + len;
    if (fim + 4 > buf.length) break;
    if (tipo === 'IHDR' && len >= 8) { o.largura = buf.readUInt32BE(ini); o.altura = buf.readUInt32BE(ini + 4); }
    else if (tipo === 'eXIf' && !o.tiff) o.tiff = buf.subarray(ini, fim);
    else if (tipo === 'iTXt') {
      const d = buf.subarray(ini, fim), z = d.indexOf(0);
      if (z > 0 && d.subarray(0, z).toString('latin1') === 'XML:com.adobe.xmp' && d[z + 1] === 0) {
        const a = d.indexOf(0, z + 3), b = a < 0 ? -1 : d.indexOf(0, a + 1);   // idioma e palavra-chave traduzida (terminam em zero)
        if (b > 0) o.xmp.push(d.subarray(b + 1).toString('utf8'));
      }
    } else if (tipo === 'IEND') break;
    i = fim + 4;
  }
  return o;
}

/** WebP: VP8X (tela), VP8 (com perdas), VP8L (sem perdas), EXIF e XMP */
function blocosWebp(buf) {
  const o = { largura: null, altura: null, tiff: null, xmp: [] };
  let i = 12;
  while (i + 8 <= buf.length) {
    const tipo = buf.subarray(i, i + 4).toString('latin1'), len = buf.readUInt32LE(i + 4), ini = i + 8, fim = ini + len;
    if (fim > buf.length) break;
    if (tipo === 'VP8X' && len >= 10) { o.largura = 1 + buf.readUIntLE(ini + 4, 3); o.altura = 1 + buf.readUIntLE(ini + 7, 3); }
    else if (tipo === 'VP8 ' && len >= 10 && o.largura == null && buf[ini + 3] === 0x9D && buf[ini + 4] === 0x01 && buf[ini + 5] === 0x2A) {
      o.largura = buf.readUInt16LE(ini + 6) & 0x3FFF; o.altura = buf.readUInt16LE(ini + 8) & 0x3FFF;
    } else if (tipo === 'VP8L' && len >= 5 && o.largura == null && buf[ini] === 0x2F) {
      const b = buf.readUInt32LE(ini + 1); o.largura = (b & 0x3FFF) + 1; o.altura = ((b >>> 14) & 0x3FFF) + 1;
    } else if (tipo === 'EXIF' && !o.tiff) {
      const d = buf.subarray(ini, fim); o.tiff = d.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? d.subarray(6) : d;
    } else if (tipo === 'XMP ') o.xmp.push(buf.subarray(ini, fim).toString('utf8'));
    i = fim + (len % 2);
  }
  return o;
}

/** lê as entradas TIFF/EXIF que interessam: GPS (posição, altitude, direção) e DateTimeOriginal */
function lerTiff(t) {
  const out = {};
  if (!t || t.length < 8) return out;
  const le = t[0] === 0x49 && t[1] === 0x49, be = t[0] === 0x4D && t[1] === 0x4D;
  if (!le && !be) return out;
  const u16 = p => (p + 2 <= t.length ? (le ? t.readUInt16LE(p) : t.readUInt16BE(p)) : null);
  const u32 = p => (p + 4 <= t.length ? (le ? t.readUInt32LE(p) : t.readUInt32BE(p)) : null);
  if (u16(2) !== 42) return out;
  const TAM = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  function ifd(off) {
    const e = {};
    if (off == null || off < 8) return e;
    const n = u16(off); if (n == null || n > 500) return e;
    for (let k = 0; k < n; k++) {
      const p = off + 2 + k * 12; if (p + 12 > t.length) break;
      const tag = u16(p), tipo = u16(p + 2), cont = u32(p + 4), tam = TAM[tipo];
      if (!tam || cont == null || cont > 10000) continue;
      const vpos = tam * cont <= 4 ? p + 8 : u32(p + 8);
      if (vpos == null || vpos + tam * cont > t.length) continue;
      e[tag] = { tipo, cont, vpos };
    }
    return e;
  }
  const racional = (v, k) => { const a = u32(v.vpos + 8 * k), b = u32(v.vpos + 8 * k + 4); return a == null || !b ? null : a / b; };
  const ascii = v => t.subarray(v.vpos, v.vpos + v.cont).toString('latin1').replace(/\0+$/, '').trim();
  const longo = v => (v.tipo === 4 ? u32(v.vpos) : v.tipo === 3 ? u16(v.vpos) : null);
  const ifd0 = ifd(u32(4));
  if (ifd0[0x8825]) {
    const g = ifd(longo(ifd0[0x8825]));
    const gms = v => { if (!v || v.tipo !== 5 || v.cont < 3) return null; const a = [0, 1, 2].map(k => racional(v, k)); return a.some(x => x == null) ? null : a[0] + a[1] / 60 + a[2] / 3600; };
    const lat = gms(g[2]), lon = gms(g[4]), rLat = g[1] && ascii(g[1]).toUpperCase(), rLon = g[3] && ascii(g[3]).toUpperCase();
    if (lat != null && lon != null && (rLat === 'N' || rLat === 'S') && (rLon === 'E' || rLon === 'W')) {
      out.lat = rLat === 'S' ? -lat : lat; out.lon = rLon === 'W' ? -lon : lon;
    }
    if (g[6] && g[6].tipo === 5) {
      const alt = racional(g[6], 0), abaixo = g[5] && g[5].tipo === 1 && t[g[5].vpos] === 1;
      if (alt != null && Number.isFinite(alt)) out.altitude = abaixo ? -alt : alt;
    }
    if (g[0x11] && g[0x11].tipo === 5 && g[0x10] && ascii(g[0x10]).toUpperCase() === 'T') {
      const d = racional(g[0x11], 0); if (d != null && d >= 0 && d < 360) out.direcao = d;
    }
  }
  if (ifd0[0x8769]) {
    const x = ifd(longo(ifd0[0x8769]));
    if (x[0x9003] && x[0x9003].tipo === 2) {
      const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(ascii(x[0x9003]));
      if (m && m[1] !== '0000') {
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
        if (d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[4] < 24 && +m[5] < 60 && +m[6] < 60)
          out.data = m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ':' + m[6];
      }
    }
  }
  return out;
}

/** propriedades GPano do XMP (atributo GPano:X="v" ou elemento <GPano:X>v</GPano:X>) */
const GPANO = ['ProjectionType', 'PoseHeadingDegrees', 'FullPanoWidthPixels', 'FullPanoHeightPixels', 'CroppedAreaImageWidthPixels',
               'CroppedAreaImageHeightPixels', 'CroppedAreaLeftPixels', 'CroppedAreaTopPixels'];
function lerGpano(xmps) {
  const o = {};
  for (const x of xmps || []) {
    for (const k of GPANO) {
      if (o[k] !== undefined) continue;
      const m = new RegExp('GPano:' + k + '\\s*=\\s*["\']([^"\']*)["\']').exec(x) || new RegExp('<GPano:' + k + '>\\s*([^<]*?)\\s*</GPano:' + k + '>').exec(x);
      if (m) o[k] = k === 'ProjectionType' ? m[1].trim() : Number(m[1]);
    }
  }
  return o;
}

/** metadados do arquivo: { tipo, largura, altura, gps: {lon, lat, altitude, direcao}, data, gpano } */
function metadados(buf) {
  const tipo = tipoDoConteudo(buf);
  if (!tipo) return { tipo: null };
  let s;
  try { s = tipo === 'image/jpeg' ? segmentosJpeg(buf) : tipo === 'image/png' ? blocosPng(buf) : blocosWebp(buf); }
  catch (_) { s = { largura: null, altura: null, tiff: null, xmp: [] }; }
  let ex = {};
  try { ex = lerTiff(s.tiff); } catch (_) { ex = {}; }
  return { tipo, largura: s.largura, altura: s.altura, gps: ex.lat != null ? { lon: ex.lon, lat: ex.lat } : null,
    altitude: ex.altitude != null ? ex.altitude : null, direcao_exif: ex.direcao != null ? ex.direcao : null, data: ex.data || null, gpano: lerGpano(s.xmp) };
}

/**
 * confere se é panorama equiretangular; devolve o recorte (haov, vaov, voffset em graus, como o visualizador usa) ou null (esfera inteira).
 * Fórmulas do recorte: as mesmas que o visualizador (Pannellum) aplica às propriedades GPano.
 */
function conferirPanorama(m) {
  const w = m.largura, h = m.altura, g = m.gpano || {};
  if (!w || !h) throw erroHttp(415, 'não foi possível ler as dimensões da imagem');
  if (g.ProjectionType && String(g.ProjectionType).toLowerCase() !== 'equirectangular')
    throw erroHttp(415, 'o arquivo indica a projeção “' + String(g.ProjectionType).slice(0, 40) + '”; o visualizador mostra panoramas equiretangulares');
  if (w < LARGURA_MIN || w > LARGURA_MAX) throw erroHttp(415, 'a largura da imagem tem de ' + LARGURA_MIN + ' a ' + LARGURA_MAX + ' pixels (esta tem ' + w + ')');
  const fw = g.FullPanoWidthPixels, fh = g.FullPanoHeightPixels, cw = g.CroppedAreaImageWidthPixels, ch = g.CroppedAreaImageHeightPixels, top = g.CroppedAreaTopPixels;
  const temRecorte = [fw, fh, cw, ch, top].every(v => Number.isFinite(v)) && fw > 0 && fh > 0 && cw > 0 && ch > 0 && top >= 0;
  if (temRecorte) {
    if (Math.abs(fw - 2 * fh) > 0.01 * fw) throw erroHttp(415, 'o panorama inteiro descrito no arquivo não é equiretangular (largura = 2 × altura)');
    if (cw > fw || ch > fh || top + ch > fh) throw erroHttp(415, 'o recorte descrito no arquivo sai do panorama inteiro');
    if (Math.abs(cw / ch - w / h) > 0.02 * (w / h)) throw erroHttp(415, 'as dimensões da imagem não conferem com o recorte descrito no arquivo');
    if (cw === fw && ch === fh) return null;
    const r2 = v => Math.round(v * 100) / 100 || 0;          // sem o -0
    return { haov: r2(cw / fw * 360), vaov: r2(ch / fh * 180), voffset: r2(-180 * ((top + ch / 2) / fh - 0.5)) };
  }
  if (Math.abs(w - 2 * h) > 0.01 * w)
    throw erroHttp(415, 'não parece um panorama 360°: na imagem equiretangular inteira a largura é o dobro da altura (esta tem ' + w + ' × ' + h + ' pixels)');
  return null;
}

/** posição e direção finais do envio: as informadas valem mais que as do arquivo */
function posicaoEDirecao(m, informado) {
  const pos = conferirPosicao(informado && informado.lon, informado && informado.lat);
  let posicao = null, origemPos = null;
  if (pos) { posicao = pos; origemPos = 'manual'; }
  else if (m.gps && !(m.gps.lon === 0 && m.gps.lat === 0) && Math.abs(m.gps.lon) <= 180 && Math.abs(m.gps.lat) <= 90) { posicao = m.gps; origemPos = 'exif'; }
  const dirInf = conferirDirecao(informado && informado.direcao);
  let direcao = null, origemDir = null;
  const hp = m.gpano && m.gpano.PoseHeadingDegrees;
  if (dirInf != null) { direcao = dirInf; origemDir = 'manual'; }
  else if (Number.isFinite(hp) && hp >= 0 && hp < 360) { direcao = Math.round(hp * 100) / 100; origemDir = 'gpano'; }
  else if (m.direcao_exif != null) { direcao = Math.round(m.direcao_exif * 100) / 100; origemDir = 'exif'; }
  return { posicao, posicao_origem: origemPos, direcao, direcao_origem: origemDir };
}

/* ── geometria ──────────────────────────────────────────────────────────── */
const rad = g => g * Math.PI / 180, grau = r => r * 180 / Math.PI;
/** azimute inicial (graus a partir do norte, sentido horário) de (lon1, lat1) para (lon2, lat2), na esfera */
function azimute(lon1, lat1, lon2, lat2) {
  const f1 = rad(lat1), f2 = rad(lat2), dl = rad(lon2 - lon1);
  const y = Math.sin(dl) * Math.cos(f2), x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return (grau(Math.atan2(y, x)) + 360) % 360;
}
/** ângulo horizontal (yaw) do visualizador para olhar na direção do azimute, sabendo a direção do centro da imagem; (-180, 180] */
function yawPara(az, direcao) {
  if (direcao == null || az == null) return null;
  let y = ((az - direcao) % 360 + 360) % 360;
  if (y > 180) y -= 360;
  return Math.round(y * 10) / 10;
}

/* ── vizinhas e versões (F083: Luiziana nº 196 e 200; F084: Luiziana nº 194, Treze de Maio nº 173) ── */
const ALTURA_CAMERA = 2.5;           // m, quando a camada não informa a altura (F082); só para o marcador da vizinha cair perto do chão, e não no horizonte
/**
 * as vizinhas que ganham marcador: a mais próxima em cada um dos oito rumos (45° cada), para uma foto não ficar atrás da outra.
 * lista: [{ dist, lon, lat, ... }] em ordem de distância; de: a imagem aberta. Fotos a menos de 0,5 m não têm rumo que valha e ficam de fora.
 * de.altura: a da câmera, configurada na camada; sem ela, 2,5 m na terrestre, e o horizonte na aérea.
 */
function escolherVizinhas(lista, de) {
  const rumos = new Set(), out = [];
  for (const v of lista) {
    if (!(v.dist >= 0.5)) continue;
    const az = azimute(de.lon, de.lat, v.lon, v.lat), k = Math.round(az / 45) % 8; if (rumos.has(k)) continue;
    rumos.add(k); out.push(Object.assign({}, v, { azimute: az, yaw: yawPara(az, de.direcao), pitch: de.aerea && !de.altura ? 0 : -Math.atan2(de.altura || ALTURA_CAMERA, v.dist) * 180 / Math.PI }));
  }
  return out;
}
/** conjunto e versão de uma camada: { conjunto, versao, data_ref }, ou null (os dois vazios) para tirar a camada do conjunto */
function conferirVersao(b) {
  const conjunto = txt((b || {}).conjunto, 200) || '', versao = txt((b || {}).versao, 200) || '', d = String((b || {}).data_ref || '');
  if (!conjunto && !versao) return null;
  if (conjunto.length < 2 || conjunto.length > 80) throw erroHttp(400, 'o nome do conjunto tem de 2 a 80 caracteres');
  if (!versao || versao.length > 60) throw erroHttp(400, 'dê um nome à versão (até 60 caracteres), por exemplo o ano ou o mês do levantamento');
  if (d && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d)) throw erroHttp(400, 'data da versão inválida');
  return { conjunto, versao, data_ref: d || null };
}

/* ── configuração da camada (F082: Luiziana nº 190, 198 e 199) ─────────── */
/** o nome da foto para comparar com o campo da feição: sem a pasta, sem a extensão e sem diferença de maiúsculas ("fotos/PANO_01.JPG" = "pano_01"); em SQL, NOME_SQL */
const chaveNome = s => String(s == null ? '' : s).trim().replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{2,5}$/, '').toLowerCase();
const NOME_SQL = e => `lower(regexp_replace(regexp_replace(btrim(${e}), '^.*[\\\\/]', ''), '\\.[A-Za-z0-9]{2,5}$', ''))`;
/** número de um atributo: ponto ou vírgula decimal; o resto é nulo */
const numAtributo = (v, min, max) => { const s = String(v == null ? '' : v).trim().replace(',', '.'); if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null; const n = Number(s); return n >= min && n <= max ? n : null; };
/** b: { vetorial_id, campo_imagem, campo_direcao, campo_inclinacao, campo_rotacao, correcao_graus, altura_m }; campos: os da camada vetorial escolhida (ou nulo) */
function conferirConfig(b, campos) {
  b = b || {}; const o = { vetorial_id: null, campo_imagem: null, campo_direcao: null, campo_inclinacao: null, campo_rotacao: null, correcao_graus: numOuNulo(b.correcao_graus) ?? 0, altura_m: numOuNulo(b.altura_m) };
  if (!Number.isFinite(o.correcao_graus) || Math.abs(o.correcao_graus) > 180) throw erroHttp(400, 'a correção da direção vai de -180 a 180 graus');
  if (o.altura_m != null && !(o.altura_m >= 0.01 && o.altura_m <= 1000)) throw erroHttp(400, 'a altura da câmera vai de 0,01 a 1.000 m');
  if (!campos) return o;
  o.vetorial_id = Number(b.vetorial_id); const um = (k, oque) => { const v = b[k] == null || b[k] === '' ? null : String(b[k]); if (v != null && !campos.includes(v)) throw erroHttp(400, 'a camada não tem o campo escolhido para ' + oque); return v; };
  o.campo_imagem = um('campo_imagem', 'o nome da foto'); if (!o.campo_imagem) throw erroHttp(400, 'escolha o campo da camada que guarda o nome da foto');
  o.campo_direcao = um('campo_direcao', 'a direção'); o.campo_inclinacao = um('campo_inclinacao', 'a inclinação'); o.campo_rotacao = um('campo_rotacao', 'a rotação');
  return o;
}
/** a orientação que vale para uma foto: a da feição ligada a ela, quando o campo tem número; senão a da própria foto; mais a correção da camada */
function orientacao(propria, cfg, feicao) {
  const f = feicao || {}, dir = numAtributo(f.direcao, -360, 360), base = dir != null ? dir : propria, c = cfg ? Number(cfg.correcao_graus) || 0 : 0;
  return { direcao: base == null ? null : Math.round((((base + c) % 360) + 360) % 360 * 100) / 100 % 360, inclinacao: numAtributo(f.inclinacao, -90, 90), rotacao: numAtributo(f.rotacao, -90, 90), daFeicao: dir != null };
}

module.exports = { chaveNome, NOME_SQL, conferirConfig, orientacao, escolherVizinhas, conferirVersao, ACESSOS, TIPOS_CAMADA, RAIO_PADRAO, RAIO_MAX, BUCKET, TAMANHO_MAX, LARGURA_MIN, LARGURA_MAX, EXT_DO_TIPO, MAX_POR_CAMADA,
  erroHttp, txt, conferirCamada, conferirDirecao, conferirPosicao, tipoDoConteudo, metadados, conferirPanorama, posicaoEDirecao, azimute, yawPara,
  _t: { segmentosJpeg, blocosPng, blocosWebp, lerTiff, lerGpano } };

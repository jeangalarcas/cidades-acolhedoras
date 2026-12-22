/**
 * SGA — Maquete digital georreferenciada (F060: Planalto nº 236 e 237) · regras, sem banco · rotas em server/routes/maquetes3d.js
 *
 * Uma maquete é um conjunto de elementos 3D (arquivos GLB, glTF 2.0 binário) do município. Cada elemento tem a posição (longitude e
 * latitude, SIRGAS 2000 / WGS 84 em graus) e os atributos de posicionamento pedidos no edital: altura (m acima do terreno), escala,
 * rumo (giro no plano, horário a partir do norte), inclinação (a frente do modelo para cima ou para baixo) e rotação (o modelo
 * tombado para a direita ou para a esquerda). Quem vê cada maquete: "todos" os usuários com pesquisa no município, ou "perfis"
 * escolhidos (o administrador e quem grava maquetes veem sempre).
 *
 * Formato GLB (especificação glTF 2.0, Khronos): cabeçalho de 12 bytes ("glTF", versão 2, tamanho total) e blocos de 8 bytes de
 * cabeçalho (tamanho e tipo) — o primeiro é o JSON (0x4E4F534A) e o segundo, opcional, o binário (0x004E4942).
 * O desenho no navegador usa o GLTFLoader do three.js 0.188.0: as extensões obrigatórias aceitas são as que ele trata, inclusive
 * Draco e meshopt (decodificadores carregados com ele); texturas KTX2/Basis (KHR_texture_basisu) ainda não. Arquivo que aponta para
 * arquivo externo (buffer ou imagem por endereço) é recusado: o GLB tem de trazer tudo embutido.
 */
const BUCKET = 'maquetes-3d';
const TIPO = 'model/gltf-binary';                    // tipo do GLB registrado na IANA
const TAMANHO_MAX = 50 * 1024 * 1024;                // limite do bucket (o plano gratuito do Supabase aceita até 50 MB por arquivo)
const MAX_ELEMENTOS = 200;                           // por maquete
const MAX_PERFIS = 100;
const ACESSOS = { todos: 'Todos os usuários do município', perfis: 'Só os perfis escolhidos' };
const ANCORAS = { centro: 'Centro da base do modelo', origem: 'Origem do arquivo (0, 0, 0)' };
const LIMITES = { altura_m: [-500, 9000], escala: [0.001, 1000], inclinacao_graus: [-90, 90], rotacao_graus: [-180, 180] };

/* extensões obrigatórias que o GLTFLoader do three.js 0.188.0 desenha (lista EXTENSIONS do arquivo GLTFLoader.js, menos
   KHR_binary_glTF, que é do glTF 1.0, e KHR_texture_basisu, que pede o transcodificador KTX2) */
const EXTENSOES_ACEITAS = new Set(['KHR_draco_mesh_compression', 'KHR_lights_punctual', 'KHR_materials_clearcoat', 'KHR_materials_diffuse_roughness',
  'KHR_materials_dispersion', 'KHR_materials_ior', 'KHR_materials_sheen', 'KHR_materials_specular', 'KHR_materials_transmission',
  'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_unlit', 'KHR_materials_volume', 'KHR_texture_transform',
  'KHR_mesh_quantization', 'KHR_materials_emissive_strength', 'EXT_materials_bump', 'EXT_texture_webp', 'EXT_texture_avif',
  'EXT_meshopt_compression', 'KHR_meshopt_compression', 'EXT_mesh_gpu_instancing']);
const EXTENSOES_COMPRESSAO = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression'];

const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
const txt = (v, max) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const numOuNulo = v => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(/\s/g, '').replace(',', '.')));
const r2 = v => Math.round(v * 100) / 100;

/** confere o arquivo GLB e devolve o que interessa dele; erro 415 quando não é GLB, 422 quando é GLB que o sistema não desenha */
function lerGlb(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 20 || buf.toString('latin1', 0, 4) !== 'glTF')
    throw erroHttp(415, 'o arquivo não é GLB (glTF binário): exporte o modelo em .glb');
  const versao = buf.readUInt32LE(4), total = buf.readUInt32LE(8);
  if (versao !== 2) throw erroHttp(422, 'o arquivo é glTF versão ' + versao + ': o sistema aceita só glTF 2.0');
  if (total !== buf.length) throw erroHttp(422, 'o arquivo GLB está incompleto ou corrompido (o tamanho no cabeçalho não confere)');
  const tam = buf.readUInt32LE(12), tipo = buf.readUInt32LE(16);
  if (tipo !== 0x4E4F534A || 20 + tam > buf.length) throw erroHttp(422, 'o arquivo GLB não começa pelo bloco JSON: arquivo corrompido');
  let j;
  try { j = JSON.parse(buf.toString('utf8', 20, 20 + tam).replace(/[\s\0]+$/, '')); } catch (_) { throw erroHttp(422, 'o bloco JSON do arquivo GLB é inválido'); }
  if (!j || typeof j !== 'object' || Array.isArray(j) || !j.asset || String(j.asset.version) !== '2.0') throw erroHttp(422, 'o arquivo não declara glTF 2.0 (asset.version)');
  const pos = 20 + tam;                                              // o tamanho do bloco já inclui o enchimento até múltiplo de 4
  let bin = 0;
  if (pos + 8 <= buf.length) { const tb = buf.readUInt32LE(pos), tt = buf.readUInt32LE(pos + 4); if (tt === 0x004E4942 && pos + 8 + tb <= buf.length) bin = tb; }
  const exigidas = Array.isArray(j.extensionsRequired) ? j.extensionsRequired.map(String) : [];
  const fora = exigidas.filter(x => !EXTENSOES_ACEITAS.has(x));
  if (fora.includes('KHR_texture_basisu')) throw erroHttp(422, 'o modelo usa texturas KTX2/Basis (KHR_texture_basisu), que o sistema ainda não desenha: exporte as texturas em PNG, JPEG ou WebP');
  if (fora.length) throw erroHttp(422, 'o modelo exige extensões que o sistema não desenha: ' + fora.slice(0, 5).join(', '));
  const externo = []
    .concat((Array.isArray(j.buffers) ? j.buffers : []).map(b => b && b.uri))
    .concat((Array.isArray(j.images) ? j.images : []).map(b => b && b.uri))
    .filter(u => typeof u === 'string' && !/^data:/i.test(u));
  if (externo.length) throw erroHttp(422, 'o modelo aponta para arquivo externo (' + String(externo[0]).slice(0, 60) + '): exporte em GLB com tudo embutido');
  const malhas = Array.isArray(j.meshes) ? j.meshes : [];
  if (!malhas.length) throw erroHttp(422, 'o arquivo não tem nenhuma malha: não há o que desenhar');
  const acessores = Array.isArray(j.accessors) ? j.accessors : [];
  let triangulos = 0;
  for (const m of malhas) for (const p of (m && Array.isArray(m.primitives) ? m.primitives : [])) {
    if (!p || (p.mode != null && p.mode !== 4)) continue;           // só TRIANGLES (modo 4, o padrão) entram na conta
    const a = p.indices != null ? acessores[p.indices] : acessores[p.attributes && p.attributes.POSITION];
    if (a && Number.isFinite(a.count)) triangulos += Math.floor(a.count / 3);
  }
  const usadas = Array.isArray(j.extensionsUsed) ? j.extensionsUsed.map(String) : [];
  return {
    gerador: txt(j.asset.generator, 120), malhas: malhas.length, nos: Array.isArray(j.nodes) ? j.nodes.length : 0,
    materiais: Array.isArray(j.materials) ? j.materials.length : 0, texturas: Array.isArray(j.textures) ? j.textures.length : 0,
    triangulos, binario_bytes: bin, extensoes: usadas.slice(0, 30), compressao: EXTENSOES_COMPRESSAO.filter(x => usadas.includes(x)),
  };
}

/** maquete: { nome, descricao, acesso, perfis }; parcial = só o que veio */
function conferirMaquete(b, parcial) {
  b = b || {};
  const o = {}, tem = k => !parcial || k in b;
  if (tem('nome')) { const s = txt(b.nome, 200); if (!s || s.length < 2 || s.length > 120) throw erroHttp(400, 'o nome da maquete tem de 2 a 120 caracteres'); o.nome = s; }
  if (tem('descricao')) { const s = String(b.descricao == null ? '' : b.descricao).trim(); if (s.length > 1000) throw erroHttp(400, 'a descrição tem até 1000 caracteres'); o.descricao = s || null; }
  if (tem('acesso')) { if (!ACESSOS[b.acesso]) throw erroHttp(400, 'acesso inválido: todos ou perfis'); o.acesso = b.acesso; }
  if (tem('perfis')) {
    const l = b.perfis == null ? [] : b.perfis;
    if (!Array.isArray(l) || l.length > MAX_PERFIS || l.some(x => !/^[1-9]\d{0,14}$/.test(String(x)))) throw erroHttp(400, 'lista de perfis inválida');
    o.perfis = [...new Set(l.map(Number))].sort((a, c) => a - c);
  }
  return o;
}

function conferirPosicao(lon, lat) {
  const x = numOuNulo(lon), y = numOuNulo(lat);
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) return null;
  return { lon: x, lat: y };
}
function faixa(k, v, nome) {
  const n = numOuNulo(v), [a, b] = LIMITES[k];
  if (n == null || !Number.isFinite(n) || n < a || n > b) throw erroHttp(400, nome + ' vai de ' + String(a).replace('.', ',') + ' a ' + String(b).replace('.', ','));
  return n;
}
/** rumo: qualquer número; guardado de 0 (inclusive) a 360 (exclusive), com 2 casas */
function conferirRumo(v) {
  const n = numOuNulo(v);
  if (n == null || !Number.isFinite(n) || Math.abs(n) > 1e6) throw erroHttp(400, 'rumo inválido (graus, a partir do norte, no sentido horário)');
  return ((r2(n) % 360) + 360) % 360;
}

/** atributos de posicionamento do elemento: { nome, lon, lat, altura_m, escala, rumo_graus, inclinacao_graus, rotacao_graus, ancora, visivel } */
function conferirElemento(b, parcial) {
  b = b || {};
  const o = {}, tem = k => !parcial || k in b;
  if (tem('nome')) { const s = txt(b.nome, 200); if (!s || s.length > 120) throw erroHttp(400, 'o nome do elemento tem de 1 a 120 caracteres'); o.nome = s; }
  if (tem('lon') || tem('lat')) { const p = conferirPosicao(b.lon, b.lat); if (!p) throw erroHttp(400, 'informe a longitude e a latitude juntas, em graus decimais'); o.lon = p.lon; o.lat = p.lat; }
  if (tem('altura_m')) o.altura_m = r2(faixa('altura_m', b.altura_m, 'a altura (m acima do terreno)'));
  if (tem('escala')) o.escala = Math.round(faixa('escala', b.escala, 'a escala') * 1e6) / 1e6;
  if (tem('rumo_graus')) o.rumo_graus = conferirRumo(b.rumo_graus);
  if (tem('inclinacao_graus')) o.inclinacao_graus = r2(faixa('inclinacao_graus', b.inclinacao_graus, 'a inclinação (graus)'));
  if (tem('rotacao_graus')) o.rotacao_graus = r2(faixa('rotacao_graus', b.rotacao_graus, 'a rotação (graus)'));
  if (tem('ancora')) { if (!ANCORAS[b.ancora]) throw erroHttp(400, 'ponto de referência inválido: centro ou origem'); o.ancora = b.ancora; }
  if (tem('visivel')) { if (typeof b.visivel !== 'boolean') throw erroHttp(400, 'visível tem de ser sim ou não'); o.visivel = b.visivel; }
  return o;
}

/** a maquete pode ser vista por este acesso ({ admin, gravar, perfil })? */
function podeVer(m, a) {
  if (a.admin || a.gravar) return true;
  if (m.acesso === 'todos') return true;
  return !!(a.perfil && (m.perfis || []).map(Number).includes(Number(a.perfil.id)));
}

module.exports = { BUCKET, TIPO, TAMANHO_MAX, MAX_ELEMENTOS, MAX_PERFIS, ACESSOS, ANCORAS, LIMITES, EXTENSOES_ACEITAS, erroHttp, txt,
  lerGlb, conferirMaquete, conferirPosicao, conferirRumo, conferirElemento, podeVer };

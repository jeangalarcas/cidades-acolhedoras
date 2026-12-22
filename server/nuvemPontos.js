/**
 * SGA — Nuvens de pontos 3D do município: conferência do cadastro (F059: Planalto nº 11 e 12; Nova Prata NP34)
 * rotas em server/routes/nuvemPontos.js · tela em public/src/services/nuvemPontos.js
 *
 * O servidor só guarda ONDE está cada nuvem (endereço https de um arquivo COPC — Cloud Optimized Point Cloud 1.0, um LAZ 1.4
 * organizado em blocos) e como mostrá-la; quem lê os pontos é o navegador, por partes, direto da origem. Sistemas de referência
 * aceitos: SIRGAS 2000 / UTM sul (EPSG:31978 a 31985) e WGS 84 / UTM sul (EPSG:32718 a 32725), com altitudes em metros.
 */
const CORES = ['rgb', 'elevacao', 'intensidade', 'classificacao'];
const MAX_NUVENS = 30;
const epsgAceito = n => Number.isInteger(n) && ((n >= 31978 && n <= 31985) || (n >= 32718 && n <= 32725));

function erro(msg) { const e = new Error(msg); e.status = 400; return e; }
const txt = (v, max) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };

/** Confere o endereço: https, sem usuário e senha embutidos. */
function conferirUrl(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw erro('informe o endereço (https) do arquivo COPC');
  if (s.length > 600) throw erro('endereço muito longo (até 600 caracteres)');
  if (/[\s<>"'`\\{}]/.test(s)) throw erro('o endereço tem caracteres não aceitos');
  let u; try { u = new URL(s); } catch (_) { throw erro('endereço inválido'); }
  if (u.protocol !== 'https:') throw erro('o endereço precisa começar com https://');
  if (u.username || u.password) throw erro('o endereço não pode trazer usuário e senha');
  return s;
}
const num = (v, min, max) => { const n = typeof v === 'string' ? Number(v.trim().replace(',', '.')) : Number(v); return typeof v !== 'boolean' && v !== '' && v != null && isFinite(n) && n >= min && n <= max ? n : null; };
const tres = (v, min, max) => (Array.isArray(v) && v.length === 3 && v.every(x => num(x, min, max) != null) ? v.map(Number) : null);

/** resumo do que o navegador leu do arquivo (informativo): só campos conhecidos e dentro de faixas plausíveis */
function conferirInfo(i) {
  if (i == null) return {};
  if (typeof i !== 'object' || Array.isArray(i)) throw erro('resumo da leitura inválido');
  const o = {};
  const p = num(i.pontos, 0, 1e13); if (p != null && Number.isInteger(p)) o.pontos = p;
  if ([6, 7, 8].includes(Number(i.formato))) o.formato = Number(i.formato);
  const e = Number(i.epsg_arquivo); if (Number.isInteger(e) && e > 0 && e < 1000000) o.epsg_arquivo = e;
  const mn = tres(i.min, -1e8, 1e8), mx = tres(i.max, -1e8, 1e8); if (mn && mx && mn.every((v, k) => v <= mx[k])) { o.min = mn; o.max = mx; }
  const s = num(i.espacamento, 1e-6, 1e6); if (s != null) o.espacamento = s;
  const b = num(i.blocos, 1, 1e9); if (b != null && Number.isInteger(b)) o.blocos = b;
  return o;
}

/** Confere e limpa o cadastro de uma nuvem. Lança Error com status 400. */
function conferirNuvem(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw erro('envie os dados da nuvem de pontos');
  const nome = txt(c.nome, 200);
  if (!nome || nome.length < 2 || nome.length > 80) throw erro('dê à nuvem um nome de 2 a 80 caracteres');
  const o = { nome, descricao: txt(c.descricao, 500), url: conferirUrl(c.url), epsg: null, z_base: null, cor: 'rgb', tamanho_ponto: 2, ativa: c.ativa !== false, ordem: 0, info: conferirInfo(c.info) };
  if (c.epsg != null && c.epsg !== '') { const n = Number(c.epsg); if (!epsgAceito(n)) throw erro('sistema de referência não aceito: use SIRGAS 2000 / UTM sul (EPSG:31978 a 31985) ou WGS 84 / UTM sul (EPSG:32718 a 32725)'); o.epsg = n; }
  if (c.z_base != null && c.z_base !== '') { const z = num(c.z_base, -500, 9000); if (z == null) throw erro('altitude de base inválida (de −500 a 9.000 m)'); o.z_base = Math.round(z * 1000) / 1000; }
  if (c.cor != null && c.cor !== '') { if (!CORES.includes(c.cor)) throw erro('cor inválida (rgb, elevacao, intensidade ou classificacao)'); o.cor = c.cor; }
  if (c.tamanho_ponto != null && c.tamanho_ponto !== '') { const t = num(c.tamanho_ponto, 1, 10); if (t == null) throw erro('tamanho do ponto inválido (de 1 a 10)'); o.tamanho_ponto = Math.round(t * 10) / 10; }
  if (c.ordem != null && c.ordem !== '') { const n = Number(c.ordem); if (!(Number.isInteger(n) && n >= 0 && n <= 999)) throw erro('ordem inválida (0 a 999)'); o.ordem = n; }
  return o;
}

module.exports = { CORES, MAX_NUVENS, epsgAceito, conferirUrl, conferirInfo, conferirNuvem };

/**
 * SGA — Modelos de elevação do município: conferência do cadastro (server/modelosElevacao.js)
 *
 * O servidor só guarda ONDE está cada modelo (endereço https) e como lê-lo; quem lê as altitudes é o navegador.
 *   formato 'geotiff' → arquivo GeoTIFF (de preferência organizado em blocos, "COG"), lido por partes;
 *   formato 'blocos'  → serviço de blocos PNG {z}/{x}/{y} com a altitude codificada nas cores:
 *                       terrarium: (R × 256 + G + B ÷ 256) − 32768;  mapbox: −10000 + (R × 65536 + G × 256 + B) × 0,1.
 */
const TIPOS = ['MDT', 'MDS'], FORMATOS = ['geotiff', 'blocos'], CODIFICACOES = ['terrarium', 'mapbox'];
const MAX_MODELOS = 20;

function erro(msg) { const e = new Error(msg); e.status = 400; return e; }
const txt = (v, max) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };

/** Confere o endereço: https, sem usuário e senha embutidos, e com {z}/{x}/{y} só quando são blocos. */
function conferirUrl(v, formato) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw erro('informe o endereço (https) do modelo');
  if (s.length > 600) throw erro('endereço muito longo (até 600 caracteres)');
  if (/[\s<>"'`\\]/.test(s)) throw erro('o endereço tem caracteres não aceitos');
  let u; try { u = new URL(s.replace(/\{[zxy]\}/g, '0')); } catch (_) { throw erro('endereço inválido'); }
  if (u.protocol !== 'https:') throw erro('o endereço precisa começar com https://');
  if (u.username || u.password) throw erro('o endereço não pode trazer usuário e senha');
  const marcas = ['{z}', '{x}', '{y}'].filter(m => s.includes(m)).length;
  if (formato === 'blocos' && marcas !== 3) throw erro('para blocos, o endereço precisa ter {z}, {x} e {y}');
  if (formato === 'geotiff' && marcas) throw erro('para arquivo GeoTIFF, o endereço é o do arquivo (sem {z}, {x}, {y})');
  if (/\{[^}]*\}/.test(s.replace(/\{[zxy]\}/g, ''))) throw erro('o endereço só aceita as marcas {z}, {x} e {y}');
  return s;
}

/** Confere e limpa o cadastro de um modelo. Lança Error com status 400. */
function conferirModelo(c) {
  if (!c || typeof c !== 'object') throw erro('envie os dados do modelo');
  const nome = txt(c.nome, 200);
  if (!nome || nome.length < 2 || nome.length > 80) throw erro('dê ao modelo um nome de 2 a 80 caracteres');
  if (!TIPOS.includes(c.tipo)) throw erro('tipo inválido (MDT ou MDS)');
  if (!FORMATOS.includes(c.formato)) throw erro('formato inválido (geotiff ou blocos)');
  const o = { nome, tipo: c.tipo, formato: c.formato, url: conferirUrl(c.url, c.formato), codificacao: null, zoom: null,
              fonte: txt(c.fonte, 200), datum_vertical: txt(c.datum_vertical, 80), observacao: txt(c.observacao, 500), ativo: c.ativo !== false, ordem: 0 };
  if (c.formato === 'blocos') {
    if (!CODIFICACOES.includes(c.codificacao)) throw erro('codificação dos blocos inválida (terrarium ou mapbox)');
    const z = Number(c.zoom);
    if (!(Number.isInteger(z) && z >= 5 && z <= 20)) throw erro('zoom de leitura dos blocos inválido (inteiro de 5 a 20)');
    o.codificacao = c.codificacao; o.zoom = z;
  }
  if (c.ordem != null && c.ordem !== '') { const n = Number(c.ordem); if (!(Number.isInteger(n) && n >= 0 && n <= 999)) throw erro('ordem inválida (0 a 999)'); o.ordem = n; }
  return o;
}

module.exports = { TIPOS, FORMATOS, CODIFICACOES, MAX_MODELOS, conferirUrl, conferirModelo };

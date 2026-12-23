/**
 * SGA — Aplicativo do cidadão: conta, perfil e camadas (F147; Planalto nº 139 a 142 e 151; Nova Prata NP35 a NP37).
 * Regras puras (sem banco): o que se confere antes de gravar e o que cada camada entrega ao aplicativo.
 *
 * • A conta do cidadão é um usuário do Supabase Auth criado pelo servidor com app_metadata { origem: 'cidadao', municipio }.
 *   Esse usuário só entra nas rotas /api/app (server/auth.js); nunca no painel nem nas rotas do cadastro.
 * • O perfil guarda nome, data de nascimento e celular. O e-mail e a senha ficam só no Supabase Auth: o aplicativo troca
 *   os dois direto lá, e nenhuma senha passa pelo SGA.
 * • As camadas do aplicativo são escolhidas pelo administrador: camadas do cadastro (só com os campos abertos ao público,
 *   server/publicoCadastro.js) e camadas base do município servidas por blocos ou WMS.
 */
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;
const PADRAO = { conta_aberta: false, limite_por_ip: 5, periodo_dias: 30 };   // 5 a cada 30 dias: escolha técnica (casa, trabalho e redes móveis dividem o mesmo endereço); o administrador muda
const MAX_CAMADAS = 20, MAX_VINCULOS = 200;

/** camadas do cadastro que o aplicativo pode mostrar: tabela, rótulo, zoom a partir do qual são pedidas, limite de feições e
 *  lado máximo da área pedida (graus). `publica`: os campos seguem a escolha de "Informações abertas ao público";
 *  `campos`: sem essa escolha, só estes (nome da divisão; sigla e nome da zona, que são da lei de zoneamento). */
const CAMADAS = {
  lotes:       { tabela: 'cad_lotes',       rotulo: 'Lotes',                 zoom_min: 16, limite: 3000, max_grau: 0.03, publica: ['inscricao', 'cod_lote'] },
  edificacoes: { tabela: 'cad_edificacoes', rotulo: 'Edificações',           zoom_min: 17, limite: 3000, max_grau: 0.03, publica: ['inscricao', 'cadastro', 'unidade', 'face_quadra', 'numero_predial', 'situacao', 'pavimentos'] },
  quadras:     { tabela: 'cad_quadras',     rotulo: 'Quadras',               zoom_min: 14, limite: 3000, max_grau: 0.12, publica: ['nome', 'situacao'] },
  logradouros: { tabela: 'cad_logradouros', rotulo: 'Logradouros',           zoom_min: 15, limite: 3000, max_grau: 0.06, publica: ['nome', 'tipo', 'situacao'], linha: true },
  bairros:     { tabela: 'cad_bairros',     rotulo: 'Bairros',               zoom_min: 10, limite: 2000, max_grau: 2,    publica: ['nome', 'codigo'] },
  distritos:   { tabela: 'cad_distritos',   rotulo: 'Distritos',             zoom_min: 8,  limite: 500,  max_grau: 4,    campos: ['nome'] },
  setores:     { tabela: 'cad_setores',     rotulo: 'Setores',               zoom_min: 10, limite: 2000, max_grau: 2,    campos: ['nome'] },
  loteamentos: { tabela: 'cad_loteamentos', rotulo: 'Loteamentos',           zoom_min: 12, limite: 2000, max_grau: 0.5,  campos: ['nome'] },
  zonas:       { tabela: 'cad_zonas',       rotulo: 'Zoneamento',            zoom_min: 12, limite: 3000, max_grau: 0.5,  campos: ['sigla', 'nome'] },
};
const ROTULO_CAMPO = { inscricao: 'Inscrição imobiliária', cod_lote: 'Código do lote', cadastro: 'Cadastro imobiliário', unidade: 'Unidade', face_quadra: 'Face de quadra',
  numero_predial: 'Número predial', situacao: 'Situação', pavimentos: 'Pavimentos', nome: 'Nome', tipo: 'Tipo', codigo: 'Código', sigla: 'Sigla' };
const TIPOS_BASE = ['xyz', 'tms', 'wms'];     // o aplicativo não lê GeoTIFF (isso pede a biblioteca do painel)

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const texto = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);

/** pedido de conta: { nome, email } */
function conferirConta(b) {
  b = b || {};
  const email = String(b.email || '').trim().toLowerCase(), nome = texto(b.nome, 200);
  if (!EMAIL.test(email) || email.length > 254) throw erroHttp(400, 'e-mail inválido');
  if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'informe o seu nome (2 a 120 caracteres)');
  if (b.consentimento !== true) throw erroHttp(400, 'é preciso autorizar o uso dos dados para criar a conta (LGPD)');
  return { email, nome };
}

/** data "aaaa-mm-dd" que existe no calendário, de 1900 até hoje; vazio → null */
function conferirNascimento(v, hoje) {
  if (v == null || String(v).trim() === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v).trim());
  if (!m) throw erroHttp(400, 'data de nascimento inválida (use dia, mês e ano)');
  const a = +m[1], me = +m[2], d = +m[3], dt = new Date(Date.UTC(a, me - 1, d));
  if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== me - 1 || dt.getUTCDate() !== d) throw erroHttp(400, 'data de nascimento inválida: esse dia não existe');
  const h = hoje || new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });     // "aaaa-mm-dd" no horário de Brasília
  if (a < 1900) throw erroHttp(400, 'data de nascimento inválida: o ano tem de ser de 1900 em diante');
  if (m[0] > h) throw erroHttp(400, 'a data de nascimento não pode ser futura');
  return m[0];
}
/** celular brasileiro com DDD: 10 ou 11 dígitos (aceita +55, parênteses, espaços e traços); vazio → null */
function conferirCelular(v) {
  if (v == null || String(v).trim() === '') return null;
  let d = String(v).replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (!/^[1-9]\d{9,10}$/.test(d)) throw erroHttp(400, 'celular inválido: informe o DDD e o número (10 ou 11 dígitos)');
  return d;
}
/** perfil: { nome, nascimento, celular } */
function conferirPerfil(b, hoje) {
  b = b || {};
  const nome = texto(b.nome, 200);
  if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'informe o seu nome (2 a 120 caracteres)');
  return { nome, nascimento: conferirNascimento(b.nascimento, hoje), celular: conferirCelular(b.celular) };
}

/** configuração da conta no município: { conta_aberta, limite_por_ip, periodo_dias } */
function conferirConfig(b) {
  b = b || {};
  if (typeof b.conta_aberta !== 'boolean') throw erroHttp(400, 'informe se a criação de conta pelo aplicativo fica aberta (verdadeiro ou falso)');
  const lim = Number(b.limite_por_ip), dias = Number(b.periodo_dias);
  if (!Number.isInteger(lim) || lim < 1 || lim > 100) throw erroHttp(400, 'contas por endereço IP: um número inteiro de 1 a 100');
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw erroHttp(400, 'período: um número inteiro de dias, de 1 a 365');
  return { conta_aberta: b.conta_aberta, limite_por_ip: lim, periodo_dias: dias };
}

/**
 * lista de camadas do aplicativo, na ordem em que aparecem: [{ tipo: 'cadastro', camada, nome, ligada } | { tipo: 'base', base_id, nome, ligada }]
 * `bases`: camadas base do município que podem ir ao aplicativo ([{ id, nome, tipo }]). Cada camada entra uma vez só.
 */
function conferirCamadas(lista, bases) {
  if (!Array.isArray(lista)) throw erroHttp(400, 'envie a lista de camadas');
  if (lista.length > MAX_CAMADAS) throw erroHttp(400, 'no máximo ' + MAX_CAMADAS + ' camadas no aplicativo');
  const vistas = new Set(), porId = new Map((bases || []).map(x => [Number(x.id), x]));
  return lista.map((c, i) => {
    c = c || {}; const n = 'camada ' + (i + 1) + ': ';
    const ligada = c.ligada === true;
    if (c.ligada != null && typeof c.ligada !== 'boolean') throw erroHttp(400, n + 'informe se começa ligada (verdadeiro ou falso)');
    let nome = texto(c.nome, 200), item;
    if (c.tipo === 'cadastro') {
      const def = Object.prototype.hasOwnProperty.call(CAMADAS, c.camada) ? CAMADAS[c.camada] : null;
      if (!def) throw erroHttp(400, n + 'camada do cadastro desconhecida');
      if (!nome) nome = def.rotulo;
      item = { tipo: 'cadastro', camada: c.camada, base_id: null };
    } else if (c.tipo === 'base') {
      const id = Number(c.base_id), b = Number.isInteger(id) && id > 0 ? porId.get(id) : null;
      if (!b) throw erroHttp(400, n + 'camada base não encontrada neste município (ou de um tipo que o aplicativo não lê)');
      if (!nome) nome = b.nome;
      item = { tipo: 'base', camada: null, base_id: id };
    } else throw erroHttp(400, n + 'tipo inválido (cadastro ou base)');
    if (nome.length < 2 || nome.length > 60) throw erroHttp(400, n + 'o nome tem de 2 a 60 caracteres');
    const k = item.tipo + '|' + (item.camada || item.base_id);
    if (vistas.has(k)) throw erroHttp(400, n + 'esta camada já está na lista');
    vistas.add(k);
    return Object.assign(item, { nome, ligada, ordem: i + 1 });
  });
}

/** área pedida "oeste,sul,leste,norte" em graus, dentro do lado máximo da camada */
function conferirArea(v, def) {
  const b = String(v || '').split(',').map(Number);
  if (b.length !== 4 || b.some(x => !Number.isFinite(x)) || b[0] >= b[2] || b[1] >= b[3] || Math.abs(b[0]) > 180 || Math.abs(b[2]) > 180 || Math.abs(b[1]) > 90 || Math.abs(b[3]) > 90)
    throw erroHttp(400, 'área inválida (oeste, sul, leste, norte)');
  if (b[2] - b[0] > def.max_grau || b[3] - b[1] > def.max_grau) throw erroHttp(400, 'aproxime o mapa para ver esta camada');
  return b;
}

/** campos que a camada entrega: os abertos ao público (conjunto `publicos`) ou os fixos da camada */
function camposDa(camada, publicos) {
  const def = CAMADAS[camada]; if (!def) return [];
  return def.publica ? def.publica.filter(k => publicos && publicos.has(k)) : def.campos.slice();
}

/** o que o aplicativo recebe de uma camada base (só o que o mapa precisa para desenhar; nada de quem cadastrou) */
function baseParaApp(b) {
  const o = { tipo: b.tipo, url: b.url, transparente: !!b.transparente, zoom_min: b.zoom_min, zoom_max: b.zoom_max, zoom_nativo_max: b.zoom_nativo_max == null ? null : b.zoom_nativo_max,
    opacidade: Number(b.opacidade), atribuicao: b.atribuicao || null,
    limites: b.oeste == null ? null : [Number(b.oeste), Number(b.sul), Number(b.leste), Number(b.norte)] };
  if (b.tipo === 'wms') Object.assign(o, { wms_camadas: b.wms_camadas, wms_formato: b.wms_formato || 'image/png', wms_versao: b.wms_versao || '1.1.1' });
  return o;
}

module.exports = { EMAIL, PADRAO, MAX_CAMADAS, MAX_VINCULOS, CAMADAS, ROTULO_CAMPO, TIPOS_BASE, erroHttp,
  conferirConta, conferirNascimento, conferirCelular, conferirPerfil, conferirConfig, conferirCamadas, conferirArea, camposDa, baseParaApp };

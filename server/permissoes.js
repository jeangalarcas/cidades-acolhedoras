/**
 * SGA — Perfis e permissões por município (F018; Luiziana nº 24 a 26 e 45, Treze de Maio nº 22, 58, 64 e 65, Planalto nº 15,
 * Nova Prata NP02).
 *
 * O administrador cria perfis no município (projeto) marcando recursos e liga cada usuário, pelo e-mail de login, a um perfil.
 * O servidor confere a permissão a cada requisição, lendo o banco (o que o administrador muda vale na requisição seguinte).
 * O perfil administrador (app_metadata.role = 'admin' no Supabase Auth) pode tudo, em todo município.
 * Quem não tem perfil no município fica com o que todo usuário logado já podia: pesquisar, ver os anexos e o histórico de alterações.
 * Dados pessoais seguem a regra própria (administrador e técnicos responsáveis indicados; server/routes/bic.js).
 */
const db = require('./db');
const { exigirLogin } = require('./auth');

const CAMADAS_EDICAO = { lotes: 'lotes', quadras: 'quadras', logradouros: 'eixos de logradouro', edificacoes: 'edificações', zonas: 'zoneamento',
                         bairros: 'bairros', distritos: 'distritos', setores: 'setores', loteamentos: 'loteamentos', secoes: 'seções (faces de quadra)' };
const RECURSOS = Object.assign({
  pesquisa: 'Pesquisar e consultar o cadastro (busca, consulta pelo entorno e relatórios)',
  arquivos: 'Ver e baixar anexos e arquivos do cadastro',
  arquivos_gravar: 'Anexar e excluir arquivos do cadastro',
  auditoria: 'Ver o histórico de alterações do cadastro (quem alterou, quando, o quê e o motivo)',
  equipes: 'Criar equipes do processo digital e incluir ou retirar membros',
  configuracao: 'Configurar o cadastro do município (campos do BIC e informações abertas ao público)',
}, Object.fromEntries(Object.keys(CAMADAS_EDICAO).map(c => ['edicao:' + c, 'Editar ' + CAMADAS_EDICAO[c] + ' (incluir, corrigir, excluir, restaurar, importar e mesclar)'])), {
  imagens360: 'Ver imagens 360° das camadas de acesso restrito ao perfil',                                    // F079 (Planalto nº 20)
  imagens360_gravar: 'Configurar camadas de imagens 360° e enviar, corrigir e excluir imagens',
  maquetes_gravar: 'Importar e posicionar os elementos das maquetes digitais e definir quem vê cada maquete',   // F060 (Planalto nº 236 e 237)
  bim_gravar: 'Enviar, corrigir e excluir os projetos BIM (IFC) e as regras de verificação (IDS) do município',   // F061 (Planalto nº 233 a 235)
  locacionais: 'Ver as consultas locacionais da REDESIM (lista, mapa e análise)',                               // F139 (Planalto nº 180 a 191)
  locacionais_decidir: 'Deferir ou indeferir as consultas locacionais em análise, registrar consulta e vincular o lote',
  recadastramento_fiscal: 'Auditar o recadastramento: ver os planos de todos os recadastradores e registrar a conferência de cada lote',   // F145 (Nova Prata NP50)
  patrimonio_gravar: 'Cadastrar o patrimônio público: finalidades, bens, incorporação, desincorporação, utilidade pública, concessão e documentos',   // F181 (Planalto nº 76 e 77)
  arborizacao_gravar: 'Cuidar da arborização: árvores, fotos, chamados e ordens de serviço',                          // F183 (Nova Prata NP21)
  iluminacao_gravar: 'Cuidar da iluminação pública: postes, fotos, chamados, ordens de serviço e estoque',          // F182 (Nova Prata NP20)
  cemiterios_gravar: 'Cadastrar os cemitérios: quadras, jazigos, sepultamentos e saídas',                          // F185 (Nova Prata NP25)
  camadas_gravar: 'Criar camadas vetoriais do município por importação de arquivo, alterar as propriedades e excluir',   // F035 (Luiziana nº 48 a 51)
});
const TODOS = Object.keys(RECURSOS);
const SEM_PERFIL = ['pesquisa', 'arquivos', 'auditoria'];   // o que todo usuário logado já podia antes dos perfis

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const ibgeDe = req => { const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido'); return parseInt(s, 10); };

/** o que o usuário pode no município: { admin, perfil: { id, nome } | null, recursos: [..] } */
async function acessoDe(usuario, ibge) {
  if (!usuario) return { admin: false, perfil: null, recursos: [] };
  if (usuario.admin) return { admin: true, perfil: null, recursos: TODOS.slice() };
  if (usuario.cidadao) return { admin: false, perfil: null, recursos: [] };                                       // conta de cidadão do aplicativo (F147): nada do painel
  if (usuario.autocadastro && usuario.municipio !== ibge) return { admin: false, perfil: null, recursos: [] };   // autocadastro: só no município do cadastro
  const pj = await require('./projeto').estado(ibge);                // projeto do município (F006): inativo fecha tudo; restrito exige perfil
  if (pj && pj.status === 'inativo') return { admin: false, perfil: null, recursos: [] };
  let r = null;
  try {
    r = (await db.query(`SELECT p.id, p.nome, p.permissoes, u.id AS ligacao, u.usuario_id FROM seg_usuario_perfis u JOIN seg_perfis p ON p.id = u.perfil_id
                          WHERE u.cod_ibge = $1 AND lower(u.usuario_email) = lower($2) AND u.revogado_em IS NULL AND p.excluido_em IS NULL LIMIT 1`, [ibge, String(usuario.email || '')])).rows[0] || null;
    if (r && r.usuario_id == null && usuario.id != null)      // primeiro acesso com esse e-mail: a ligação passa a valer só para este usuário
      await db.query(`UPDATE seg_usuario_perfis SET usuario_id = $2 WHERE id = $1 AND usuario_id IS NULL`, [r.ligacao, String(usuario.id)]);
    else if (r && String(r.usuario_id) !== String(usuario.id)) r = null;   // outro usuário com o mesmo e-mail (conta recriada): sem o perfil
  } catch (e) { if (e.code !== '42P01') throw e; }
  if (!r) return { admin: false, perfil: null, recursos: usuario.autocadastro || (pj && pj.acesso === 'restrito') ? [] : SEM_PERFIL.slice() };   // autocadastro ou projeto restrito, sem perfil: nada
  const p = r.permissoes && typeof r.permissoes === 'object' ? r.permissoes : {};
  return { admin: false, perfil: { id: Number(r.id), nome: r.nome }, recursos: TODOS.filter(k => p[k] === true) };
}
async function pode(req, ibge, recurso) {
  if (!RECURSOS[recurso]) return !!(req.usuario && req.usuario.admin);   // recurso desconhecido (ex.: camada inválida): só o administrador passa e a rota responde 400
  return (await acessoDe(req.usuario, ibge)).recursos.includes(recurso);
}
const recusa = recurso => erroHttp(403, 'seu perfil neste município não permite: ' + (RECURSOS[recurso] || recurso).replace(/^./, c => c.toLowerCase()));
/** confere dentro da rota (quando o recurso só se sabe depois de ler o corpo); lança 403 */
async function exigir(req, ibge, recurso) { if (!(await pode(req, ibge, recurso))) throw recusa(recurso); }

/** middleware: login e o recurso (texto, ou função da requisição) no município da rota */
function exigirPermissao(recurso) {
  return (req, res, next) => exigirLogin(req, res, async () => {
    try {
      const ibge = ibgeDe(req), rec = typeof recurso === 'function' ? recurso(req) : recurso;
      if (rec === '*edicao') {      // alguma permissão de edição: o corpo (lido depois) diz a camada, conferida na rota
        const a = await acessoDe(req.usuario, ibge);
        if (!a.recursos.some(k => k.startsWith('edicao:'))) return res.status(403).json({ erro: 'seu perfil neste município não permite editar o cadastro' });
      } else if (!(await pode(req, ibge, rec))) { const e = recusa(rec); return res.status(403).json({ erro: e.message }); }
      next();
    } catch (e) {
      if (e.status) return res.status(e.status).json({ erro: e.message });
      console.error('[permissoes]', e.message); res.status(500).json({ erro: 'falha ao conferir as permissões' });
    }
  });
}

/** perfis: nome e permissões conferidos */
function conferirPerfil(b) {
  const nome = String((b || {}).nome || '').trim().replace(/\s+/g, ' ');
  if (nome.length < 2 || nome.length > 80) throw erroHttp(400, 'o nome do perfil tem de 2 a 80 caracteres');
  const descricao = String((b || {}).descricao || '').trim().slice(0, 300) || null;
  const p = (b || {}).permissoes;
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw erroHttp(400, 'informe as permissões do perfil');
  const out = {};
  for (const k of Object.keys(p)) {
    if (!RECURSOS[k]) throw erroHttp(400, 'permissão desconhecida: ' + k);
    if (typeof p[k] !== 'boolean') throw erroHttp(400, 'use verdadeiro ou falso em ' + k);
    if (p[k]) out[k] = true;
  }
  return { nome, descricao, permissoes: out };
}

const texto403 = recurso => recusa(recurso).message;

module.exports = { texto403, RECURSOS, TODOS, SEM_PERFIL, CAMADAS_EDICAO, acessoDe, pode, exigir, exigirPermissao, conferirPerfil, erroHttp, ibgeDe };

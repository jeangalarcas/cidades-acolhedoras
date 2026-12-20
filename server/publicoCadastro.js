/**
 * SGA — Informações do cadastro abertas ao público (F019; Luiziana nº 61, Planalto nº 19).
 *
 * O administrador escolhe, por município e camada, quais campos aparecem no acesso sem login (o aplicativo do cidadão e a
 * consulta pública). A escolha vale no servidor, em toda resposta pública que traz dado do cadastro, e na pesquisa: campo
 * fechado não é mostrado nem serve para pesquisar.
 *
 * Campos: colunas fixas da camada (ex.: "inscricao"), atributos importados ("atributos.<chave>") e campos do BIC
 * ("bic.<chave>"). Nunca são públicos, e não há como abrir: proprietários e demais pessoas ligadas ao imóvel, campos do BIC
 * marcados como sensíveis e anexos/documentos.
 *
 * Sem escolha gravada vale o que já era público antes desta configuração: inscrição e código do lote (o aplicativo usa para o
 * cidadão indicar o imóvel), nome do logradouro e do bairro (endereço de referência). O resto começa fechado.
 */
const db = require('./db');

const CAMADAS = {
  lotes:       { tabela: 'cad_lotes', rotulo: 'Lotes', bic: 'lote',
                 campos: { inscricao: 'Inscrição imobiliária', cod_lote: 'Código do lote', area_m2: 'Área (m²)' } },
  edificacoes: { tabela: 'cad_edificacoes', rotulo: 'Edificações', bic: 'edificacao',
                 campos: { inscricao: 'Inscrição imobiliária', cadastro: 'Cadastro imobiliário', unidade: 'Unidade', face_quadra: 'Face de quadra', numero_predial: 'Número predial',
                           situacao: 'Situação', pavimentos: 'Pavimentos', area_m2: 'Área projetada (m²)' } },
  quadras:     { tabela: 'cad_quadras', rotulo: 'Quadras', campos: { nome: 'Nome', situacao: 'Situação' } },
  logradouros: { tabela: 'cad_logradouros', rotulo: 'Logradouros', campos: { nome: 'Nome', tipo: 'Tipo', situacao: 'Situação' } },
  bairros:     { tabela: 'cad_bairros', rotulo: 'Bairros', campos: { nome: 'Nome', codigo: 'Código' } },
};
const PADRAO = { lotes: ['inscricao', 'cod_lote'], logradouros: ['nome'], bairros: ['nome'] };
const NUNCA = ['Proprietários e demais pessoas ligadas ao imóvel', 'Campos do BIC marcados como sensíveis', 'Anexos e documentos'];
const CHAVE = /^(?:[a-z0-9_]{2,20}|atributos\.[^\s]{1,100}|bic\.[a-z0-9_]{1,60})$/;

const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const tabelaFalta = e => e && e.code === '42P01';

/** o que está gravado para a camada: Map campo → publico (vazio sem a tabela ou sem escolha) */
async function gravados(ibge, camada) {
  try { return new Map((await db.query(`SELECT campo, publico FROM cad_publico WHERE cod_ibge = $1 AND camada = $2`, [ibge, camada])).rows.map(r => [r.campo, r.publico])); }
  catch (e) { if (tabelaFalta(e)) return new Map(); throw e; }
}
/** campos públicos da camada: o padrão, mudado pelo que o administrador gravou */
async function publicos(ibge, camada) {
  if (!CAMADAS[camada]) return new Set();
  const g = await gravados(ibge, camada), s = new Set(PADRAO[camada] || []);
  for (const [c, p] of g) { if (p) s.add(c); else s.delete(c); }
  return s;
}
/** campos do BIC da entidade: [{ chave, rotulo, sensivel, ativo }] (vazio sem a tabela) */
async function camposBic(ibge, entidade) {
  try { return (await db.query(`SELECT chave, rotulo, sensivel, ativo FROM cad_bic_campos WHERE cod_ibge = $1 AND entidade = $2 ORDER BY ordem, id`, [ibge, entidade])).rows; }
  catch (e) { if (tabelaFalta(e)) return []; throw e; }
}
/** catálogo da camada para a tela do administrador: [{ campo, rotulo, origem, publico, bloqueado }] */
async function catalogo(ibge, camada) {
  const c = CAMADAS[camada], pub = await publicos(ibge, camada), out = [];
  for (const k of Object.keys(c.campos)) out.push({ campo: k, rotulo: c.campos[k], origem: 'cadastro', publico: pub.has(k), bloqueado: false });
  let chaves = [];
  try { chaves = (await db.query(`SELECT DISTINCT k FROM ${c.tabela}, LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(atributos) = 'object' THEN atributos ELSE '{}'::jsonb END) k WHERE cod_ibge = $1 ORDER BY k LIMIT 200`, [ibge])).rows.map(r => r.k); }
  catch (e) { if (tabelaFalta(e)) return null; throw e; }
  for (const k of chaves) if (/^[^\s]{1,100}$/.test(k)) out.push({ campo: 'atributos.' + k, rotulo: k, origem: 'atributo importado', publico: pub.has('atributos.' + k), bloqueado: false });
  if (c.bic) for (const b of await camposBic(ibge, c.bic)) {
    if (b.ativo === false) continue;
    out.push({ campo: 'bic.' + b.chave, rotulo: b.rotulo, origem: 'BIC', publico: !b.sensivel && pub.has('bic.' + b.chave), bloqueado: !!b.sensivel });
  }
  return out;
}
/** confere e grava a escolha do administrador; devolve quantos campos mudaram */
async function gravar(ibge, escolhas, email) {
  if (!escolhas || typeof escolhas !== 'object' || Array.isArray(escolhas)) throw erroHttp(400, 'informe, por camada, os campos e se são públicos');
  const linhas = [];
  for (const camada of Object.keys(escolhas)) {
    if (!CAMADAS[camada]) throw erroHttp(400, 'camada desconhecida: ' + camada);
    const cat = await catalogo(ibge, camada); if (!cat) throw erroHttp(503, 'a camada ' + CAMADAS[camada].rotulo + ' ainda não foi habilitada neste ambiente');
    const porCampo = new Map(cat.map(x => [x.campo, x])), e = escolhas[camada];
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw erroHttp(400, 'escolha inválida na camada ' + camada);
    for (const campo of Object.keys(e)) {
      if (!CHAVE.test(campo)) throw erroHttp(400, 'campo inválido: ' + campo);
      const x = porCampo.get(campo); if (!x) throw erroHttp(400, 'campo desconhecido na camada ' + camada + ': ' + campo);
      if (typeof e[campo] !== 'boolean') throw erroHttp(400, 'use verdadeiro ou falso para ' + campo);
      if (x.bloqueado && e[campo]) throw erroHttp(400, 'campo sensível do BIC nunca é público: ' + x.rotulo);
      if (x.publico !== e[campo]) linhas.push([camada, campo, e[campo]]);
    }
  }
  for (const [camada, campo, p] of linhas)
    await db.query(`INSERT INTO cad_publico (cod_ibge, camada, campo, publico, atualizado_por) VALUES ($1, $2, $3, $4, $5)
                    ON CONFLICT (cod_ibge, camada, campo) DO UPDATE SET publico = EXCLUDED.publico, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`, [ibge, camada, campo, p, email]);
  return linhas.length;
}
/** só os campos públicos de um objeto já montado (chaves do objeto = nomes dos campos) */
function filtrar(obj, pub, mapa) {
  const out = {};
  for (const k of Object.keys(obj)) { const campo = (mapa && mapa[k]) || k; if (pub.has(campo)) out[k] = obj[k]; }
  return out;
}
/** ficha pública de um lote ou edificação: { id, camada, campos: [{ campo, rotulo, valor }] } — só o que é público, BIC sensível nunca */
async function ficha(ibge, camada, id, fusoUTM) {
  const c = CAMADAS[camada]; if (!c || !c.bic) throw erroHttp(404, 'consulta não disponível');
  const pub = await publicos(ibge, camada), cols = Object.keys(c.campos).filter(k => k !== 'area_m2');
  const r = (await db.query(`SELECT id, ${cols.join(', ')}, atributos, extensions.ST_X(extensions.ST_PointOnSurface(geom)) AS lon, extensions.ST_Y(extensions.ST_PointOnSurface(geom)) AS lat
                               FROM ${c.tabela} WHERE cod_ibge = $1 AND id = $2`, [ibge, id])).rows[0];
  if (!r) throw erroHttp(404, camada === 'lotes' ? 'lote não encontrado' : 'edificação não encontrada');
  const campos = [];
  for (const k of cols) if (pub.has(k)) campos.push({ campo: k, rotulo: c.campos[k], valor: r[k] == null ? null : r[k] });
  if (pub.has('area_m2')) {
    const u = fusoUTM(Number(r.lon), Number(r.lat));
    const a = u ? (await db.query(`SELECT extensions.ST_Area(extensions.ST_Transform(geom, $3::int)) AS a FROM ${c.tabela} WHERE cod_ibge = $1 AND id = $2`, [ibge, id, u.epsg])).rows[0].a : null;
    campos.push({ campo: 'area_m2', rotulo: c.campos.area_m2, valor: a == null ? null : Math.round(Number(a) * 100) / 100 });
  }
  const at = r.atributos && typeof r.atributos === 'object' ? r.atributos : {};
  for (const k of Object.keys(at).sort()) if (pub.has('atributos.' + k)) campos.push({ campo: 'atributos.' + k, rotulo: k, valor: at[k] });
  const bic = (await camposBic(ibge, c.bic)).filter(b => b.ativo !== false && !b.sensivel && pub.has('bic.' + b.chave));
  if (bic.length) {
    let v = {};
    try { v = ((await db.query(`SELECT valores FROM cad_bic WHERE cod_ibge = $1 AND entidade = $2 AND feicao_id = $3`, [ibge, c.bic, id])).rows[0] || {}).valores || {}; }
    catch (e) { if (!tabelaFalta(e)) throw e; }
    for (const b of bic) campos.push({ campo: 'bic.' + b.chave, rotulo: b.rotulo, valor: v[b.chave] == null ? null : v[b.chave] });
  }
  return { id: Number(r.id), camada, campos };
}

module.exports = { CAMADAS, PADRAO, NUNCA, publicos, catalogo, gravar, filtrar, ficha, _t: { CHAVE } };

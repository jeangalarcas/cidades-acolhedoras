/**
 * SGA — As camadas que uma pesquisa (F072) ou um indicador do painel (F085 a F089) pode usar como base, e os campos reais de cada uma.
 * camada: 'cad:lotes' (e as outras do cadastro) ou 'mun:<id>' (camadas vetoriais do município, pelo estado de publicação que a pessoa vê). No cadastro, os
 * campos são as colunas da camada e o que veio nos atributos do arquivo ("atributos.<chave>"), os mesmos da ficha. Com { bic: true }, também os campos
 * ativos do BIC do lote, da edificação ou da seção ("bic.<chave>"), menos os sensíveis, que ficam de fora para qualquer pessoa.
 */
const db = require('./db');
const PERM = require('./permissoes');
const V = require('./camadasVetoriais');
const cad = require('./routes/cadastro');

/** as camadas vetoriais que a pessoa vê: { id: linha } */
async function camadasMun(req, ibge) {
  const estados = (await PERM.pode(req, ibge, 'camadas_gravar')) ? null : V.ESTADOS_DO_LEITOR;
  try {
    const { rows } = await db.query('SELECT id, nome, campos, estilo, estado, geometria FROM cam_camadas WHERE cod_ibge = $1 AND excluido_em IS NULL AND ($2::text[] IS NULL OR estado = ANY($2)) ORDER BY lower(nome), id', [ibge, estados]);
    return new Map(rows.map(r => ['mun:' + r.id, r]));
  } catch (e) { if (e.code === '42P01') return new Map(); throw e; }          // sem as camadas vetoriais neste ambiente, ficam as do cadastro
}
const DO_BIC = { 'cad:lotes': 'lote', 'cad:edificacoes': 'edificacao', 'cad:secoes': 'secao' };
async function camposBic(ibge, camada) {
  if (!DO_BIC[camada]) return [];
  try { return (await db.query('SELECT chave, rotulo FROM cad_bic_campos WHERE cod_ibge = $1 AND entidade = $2 AND ativo AND NOT sensivel ORDER BY ordem, id', [ibge, DO_BIC[camada]])).rows.map(r => ({ campo: 'bic.' + r.chave, nome: r.rotulo + ' (BIC)' })); }
  catch (e) { if (e.code === '42P01') return []; throw e; }
}
/** os campos reais da camada: [{ campo, nome }]; null quando a camada não existe ou a pessoa não a vê */
async function camposReais(ibge, camada, mun, op = {}) {
  if (mun.has(camada)) { const c = mun.get(camada), nomes = V.nomesDe(c.estilo); return (c.campos || []).map(k => ({ campo: k, nome: nomes[k] || k })); }
  const def = camada.startsWith('cad:') && Object.hasOwn(cad.CAMADAS, camada.slice(4)) && cad.CAMADAS[camada.slice(4)];
  if (!def || !(await cad._temTabela(def.tabela))) return null;
  const { rows } = await db.query(`SELECT DISTINCT k FROM ${def.tabela}, LATERAL jsonb_object_keys(atributos) k WHERE cod_ibge = $1 ORDER BY k LIMIT 200`, [ibge]);
  return def.campos.map(k => ({ campo: k, nome: k })).concat(op.bic ? await camposBic(ibge, camada) : [], rows.map(r => ({ campo: 'atributos.' + r.k, nome: r.k })));
}
/** todas as camadas que a pessoa pode usar, com os campos: [{ camada, nome, grupo, campos }] */
async function camadasComCampos(req, ibge, op) {
  const mun = await camadasMun(req, ibge), out = [];
  for (const k of Object.keys(cad.CAMADAS)) { const campos = await camposReais(ibge, 'cad:' + k, mun, op); if (campos) out.push({ camada: 'cad:' + k, nome: PERM.CAMADAS_EDICAO[k], grupo: 'Cadastro', campos }); }
  for (const [camada, c] of mun) out.push({ camada, nome: c.nome, grupo: 'Camadas do município', campos: await camposReais(ibge, camada, mun) });
  return out;
}
/** { de: a tabela (t) com o município ($1) e a camada, expr(campo): o valor do campo real, em texto }. Só depois de camposReais aceitar a camada e os campos */
function origemDe(camada, param) {
  if (camada.startsWith('mun:')) return { de: `cam_feicoes t WHERE t.cod_ibge = $1 AND t.camada_id = ${param(camada.slice(4))}`, expr: c => `(t.propriedades ->> ${param(c)}::text)` };
  return { de: `${cad.CAMADAS[camada.slice(4)].tabela} t WHERE t.cod_ibge = $1`, expr: c => (c.startsWith('atributos.') ? `(t.atributos ->> ${param(c.slice(10))}::text)` : c.startsWith('bic.') ? `(SELECT CASE v.x WHEN 'true' THEN 'Sim' WHEN 'false' THEN 'Não' ELSE v.x END FROM (SELECT b.valores ->> ${param(c.slice(4))}::text AS x FROM cad_bic b WHERE b.cod_ibge = $1 AND b.entidade = '${DO_BIC[camada]}' AND b.feicao_id = t.id) v)` : `t.${c}::text`) };
}

module.exports = { camadasMun, camposReais, camadasComCampos, origemDe };

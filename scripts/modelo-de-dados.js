/**
 * SGA — Escreve docs/MODELO-DE-DADOS.md a partir do próprio banco (F029): tabelas, colunas, chaves, geometrias e índices espaciais. Só lê o catálogo do PostgreSQL; nenhum dado.
 *   uso: DATABASE_URL=postgres://… node scripts/modelo-de-dados.js      (banco com docker/banco/15-esquema-base.sql e todas as migrações de docker/banco/ordem.txt)
 * A descrição vem do comentário da tabela no banco ou, sem ele, da primeira linha da migração que a cria.
 */
const fs = require('fs'), path = require('path'), { Client } = require(path.join(__dirname, '..', 'server', 'node_modules', 'pg'));
const RAIZ = path.join(__dirname, '..'), MIG = path.join(RAIZ, 'docs', 'migracoes');
const GRUPOS = [['cad', 'Cadastro territorial'], ['mem', 'Cadastro territorial'], ['cam', 'Camadas do município'], ['mapa', 'Mapa: imagens de fundo, serviços e temas'], ['geo', 'Geosserviços e geoportal'], ['pgv', 'Planta genérica de valores'], ['rur', 'Cadastro rural'], ['proc', 'Processo digital'], ['loc', 'Consulta locacional'], ['rec', 'Recadastramento'], ['mnt', 'Manutenção urbana'], ['pat', 'Patrimônio público'], ['cem', 'Cemitérios'], ['hab', 'Social e habitacional'],
  ['i360', 'Imagens 360°'], ['m3d', 'Maquetes 3D'], ['bim', 'BIM'], ['pc', 'Nuvens de pontos'], ['ras', 'Imagens georreferenciadas'], ['doc', 'Modelos de documento'], ['cib', 'Sinter e CIB'], ['trib', 'Integração tributária'], ['int', 'API de integração'], ['cid', 'Aplicativo do cidadão'], ['app', 'Aplicativo'], ['pnl', 'Painel'], ['seg', 'Acesso e segurança'], ['aud', 'Auditoria'], ['cfg', 'Configuração'], ['acessos', 'Acesso e segurança'], ['push', 'Avisos no celular']];

/** Tabelas do monitoramento climático, anteriores às migrações: vêm de docker/banco/15-esquema-base.sql e não têm prefixo comum. */
const BASE = [['Monitoramento climático: municípios, alertas e ocorrências', ['municipios', 'alertas', 'alertas_emitidos', 'alertas_territorio', 'ocorrencias', 'cobrade', 'territorios', 'equipamentos', 'rotas_alternativas']],
  ['Monitoramento climático: estações, cotas e sensores', ['estacoes_ana', 'cotas_referencia', 'leituras_sensores', 'cameras_rio']], ['Monitoramento climático: bacias, hidrografia e manchas', ['bacias_rs', 'municipio_bacia', 'hidrografia_trechos', 'manchas_inundacao', 'manchas_simuladas', 'manchas_impacto']],
  ['Monitoramento climático: cenários e indicadores', ['cenarios', 'cenario_parametros', 'cenario_impactos', 'indicadores', 'indicador_valores']], ['Monitoramento climático: relatos do cidadão', ['relatos_cidadao']]];

/** tabela → a primeira linha útil do arquivo que a cria */
function descricoes() {
  const o = {}; for (const f of fs.readdirSync(MIG).filter(x => x.endsWith('.sql')).sort()) {
    const s = fs.readFileSync(path.join(MIG, f), 'utf8'), l = (s.split('\n').find(x => /^--\s*\S/.test(x)) || '').replace(/^--\s*(SGA\s*[—·:-]\s*)?/, '').replace(/\s*\((item )?F\d.*$/, '').replace(/\s+·.*$/, '').trim();
    for (const m of s.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)/gi)) if (!(m[1] in o)) o[m[1]] = l;
  } return o;
}
const cel = s => String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

/** Tipos de geometria que uma restrição CHECK escrita com geometrytype(coluna) aceita: { coluna, tipos } ou null.
 *  O geometry_columns do PostGIS resume uma coluna genérica com essa restrição de modo diferente conforme a versão (o 3.3 mostra o primeiro tipo da lista; o 3.7, GEOMETRY);
 *  lendo a restrição, o documento diz todos os tipos aceitos e sai igual em qualquer versão. */
const TIPOS_GEOM = ['POINT', 'LINESTRING', 'POLYGON', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMETRYCOLLECTION'];
function tiposDaRestricao(def) {
  const m = /geometrytype\(\(?"?(\w+)"?\)?\)\s*(?:=\s*ANY\s*\(\s*\(?\s*ARRAY\[([^\]]*)\]|=\s*('[^']*')|IN\s*\(([^)]*)\))/i.exec(String(def == null ? '' : def)); if (!m) return null;
  const tipos = [...new Set([...(m[2] || m[3] || m[4] || '').matchAll(/'([^']*)'/g)].map(x => x[1].toUpperCase()))];
  return tipos.length && tipos.every(t => TIPOS_GEOM.includes(t)) ? { coluna: m[1], tipos } : null;
}
/** tipo mostrado para a coluna g = { t, c, tipo (o do geometry_columns) }, dadas as restrições rs = [{ t, def }] */
function tipoDaColuna(g, rs) {
  for (const k of rs) if (k.t === g.t) { const r = tiposDaRestricao(k.def); if (r && r.coluna === g.c) return r.tipos.join(', '); }
  return g.tipo;
}
async function gerar(db) {
  const q = async s => (await db.query(s)).rows, D = descricoes();
  const ts = await q(`select c.oid::int as oid, c.relname as nome, obj_description(c.oid) as com from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by c.relname`);
  const cols = await q(`select a.attrelid::int as oid, a.attname as nome, replace(format_type(a.atttypid, a.atttypmod), 'extensions.', '') as tipo, a.attnotnull as obrig from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped order by a.attrelid, a.attnum`);
  const ks = await q(`select conrelid::int as oid, contype as t, replace(pg_get_constraintdef(oid), 'public.', '') as def from pg_constraint where connamespace = 'public'::regnamespace and contype in ('p', 'f', 'u') order by conrelid, contype desc, conname`);
  const gs = await q(`select f_table_name as t, f_geometry_column as c, type as tipo, srid from extensions.geometry_columns where f_table_schema = 'public' order by 1, 2`), gx = await q(`select tablename as t, indexname as i, indexdef as d from pg_indexes where schemaname = 'public' and indexdef ilike '%using gist%' order by 1, 2`);
  const vs = await q(`select f_table_name as t, type as tipo, srid from extensions.geometry_columns where f_table_schema = 'sga_sfs' order by 1`), sem = (t, c) => !gx.some(x => x.t === t && new RegExp('gist \\(' + c + '\\)').test(x.d));
  const falta = gs.filter(g => sem(g.t, g.c)); if (falta.length) throw new Error('geometria sem índice espacial: ' + falta.map(g => g.t + '.' + g.c).join(', '));
  const gk = await q(`select r.relname as t, pg_get_constraintdef(c.oid) as def from pg_constraint c join pg_class r on r.oid = c.conrelid where c.connamespace = 'public'::regnamespace and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%geometrytype(%' order by 1, c.conname`);
  const o = ['# Modelo de dados', '', 'Gerado do banco por `scripts/modelo-de-dados.js`, com o esquema base do monitoramento (`docker/banco/15-esquema-base.sql`) e todas as migrações aplicadas. Não edite à mão: rode o programa de novo.', '',
    '- Banco: PostgreSQL com PostGIS. As geometrias usam o tipo `geometry` do padrão OGC Simple Features for SQL e estão registradas em `geometry_columns` e `spatial_ref_sys`.', '- Dados geográficos e tabulares ficam no mesmo banco, ligados por chave. `cod_ibge` separa os municípios.', '- Guarda: SIRGAS 2000 (EPSG:4674), o sistema oficial do Brasil. O esquema `sga_sfs` oferece as camadas em EPSG:3857, com índice próprio.', '- Todas as ' + gs.length + ' colunas de geometria têm índice espacial (GiST).', '- Atributos importados ficam em `atributos` ou `propriedades` (JSON), com a chave que tinham no arquivo.', '- As tabelas do monitoramento climático (municípios, estações, alertas, relatos, bacias, manchas e endereços do CNEFE) são anteriores às migrações e vêm de `docker/banco/15-esquema-base.sql`. As geometrias delas estão em WGS 84 (EPSG:4326).', '',
    '## Geometrias', '', '| Tabela | Coluna | Tipo | EPSG |', '|---|---|---|---|', ...gs.map(g => '| `' + g.t + '` | `' + g.c + '` | ' + tipoDaColuna(g, gk) + ' | ' + g.srid + ' |'), '', '## Camadas em EPSG:3857', '', 'Visões de leitura do esquema `sga_sfs`, sem os atributos importados.', '', '| Visão | Tipo | EPSG |', '|---|---|---|', ...vs.map(g => '| `sga_sfs.' + g.t + '` | ' + g.tipo + ' | ' + g.srid + ' |'), ''];
  const de = t => (BASE.find(g => g[1].includes(t)) || (/^cnefe_/.test(t) ? ['Monitoramento climático: endereços do CNEFE (IBGE, Censo 2022)'] : null) || [(GRUPOS.find(g => t.startsWith(g[0] + '_')) || [null, 'Outras'])[1]])[0], ordem = [...new Set(GRUPOS.map(g => g[1])), ...BASE.map(g => g[0]), 'Monitoramento climático: endereços do CNEFE (IBGE, Censo 2022)', 'Outras'];
  for (const g of ordem) { const l = ts.filter(t => de(t.nome) === g); if (!l.length) continue; o.push('## ' + g, ''); for (const t of l) {
    o.push('### `' + t.nome + '`', '', cel(t.com || D[t.nome] || ''), '', '| Coluna | Tipo | Obrigatória |', '|---|---|---|', ...cols.filter(c => c.oid === t.oid).map(c => '| `' + c.nome + '` | ' + cel(c.tipo) + ' | ' + (c.obrig ? 'sim' : '') + ' |'), ''); const k = ks.filter(x => x.oid === t.oid); if (k.length) o.push(...k.map(x => '- ' + ({ p: 'Chave: ', f: 'Ligação: ', u: 'Único: ' }[x.t]) + '`' + cel(x.def) + '`'), ''); } }
  return o.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
module.exports = { gerar, descricoes, BASE, tiposDaRestricao, tipoDaColuna };
if (require.main === module) (async () => { const db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect(); try { fs.writeFileSync(path.join(RAIZ, 'docs', 'MODELO-DE-DADOS.md'), await gerar(db)); console.log('docs/MODELO-DE-DADOS.md escrito'); } finally { await db.end(); } })().catch(e => { console.error(e.message); process.exit(1); });

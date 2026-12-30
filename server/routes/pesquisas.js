/**
 * SGA — Pesquisa configurável do município (F072: Luiziana nº 162 a 165; Treze de Maio nº 152 a 155) · regras em server/pesquisas.js · tabela da migração
 * 2026-12-28_pesquisas.sql (sem ela, 503).
 *
 * /api/pesquisas (login):
 *   GET    /:ibge                    pesquisa · as pesquisas cujas camadas a pessoa vê, e se ela pode configurar
 *   GET    /:ibge/camadas            configuracao · as camadas que podem ser base de consulta, com os campos reais de cada uma
 *   POST   /:ibge                    configuracao · cria: { nome, camada, campos: [{ rotulo, campo, modo }], colunas: [{ rotulo, campo }] }
 *   PUT    /:ibge/pesquisa/:id       configuracao · regrava
 *   DELETE /:ibge/pesquisa/:id       configuracao
 *   POST   /:ibge/pesquisa/:id/buscar   pesquisa · { valores: [texto ou { de, ate }] }, na ordem dos campos → até 200 feições, com as colunas e a geometria
 *
 *   GET    /:ibge/bases             pesquisa · as camadas em que se pode procurar pelo entorno: [{ camada, nome, grupo }]
 *   POST   /:ibge/entorno           pesquisa · { camada, entorno: { geometry, raio (m, 0 a 5.000) } } → até 2.000 feições de qualquer camada, com os campos, a distância no plano UTM
 *                                   e a geometria (F074: Planalto nº 61). Aceita também o filtro
 *   GET    /:ibge/campos?camada=    pesquisa · os campos em que se pode filtrar, com os do BIC que não são restritos e as medidas, e os operadores
 *   POST   /:ibge/filtrar           pesquisa · { camada, filtro, entorno, geometria, limite } → a camada inteira ou só o que atende ao filtro (F073: Planalto nº 13) — base
 *                                   dos relatórios das entidades (F120: Planalto nº 62). filtro: o dos indicadores (server/indicadores.js). Sem geometria, até 50.000 feições
 *
 * As camadas e os campos reais estão em server/camadasConsulta.js.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const P = require('../pesquisas');
const I = require('../indicadores');
const { camadasMun, camposReais, camadasComCampos, origemDe } = require('../camadasConsulta');
const cad = require('./cadastro');
const M = require('../cadastroMemorial');

const { erroHttp } = P, quem = req => (req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const COLS = 'id, nome, camada, campos, colunas, atualizado_por_email, atualizado_em', saida = r => Object.assign(r, { id: Number(r.id) });
function falha(res, e) {
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cfg_pesquisas"/.test(e.message)) return res.status(503).json({ erro: 'a pesquisa configurável ainda não foi habilitada neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma pesquisa com esse nome neste município' });
  console.error('[pesquisas]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar a pesquisa' });
}
const rota = (recurso, fn) => [exigirLogin, async (req, res) => {
  const s = String(req.params.ibge); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  const ibge = Number(s);
  try {
    if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso));
    res.set('Cache-Control', 'no-store'); await fn(req, res, ibge);
  } catch (e) { falha(res, e); }
}];
const idDe = req => { if (!/^[1-9]\d{0,14}$/.test(req.params.id)) throw erroHttp(404, 'pesquisa não encontrada'); return req.params.id; };

async function daConfig(req, ibge) {
  const camada = P.texto((req.body || {}).camada), reais = await camposReais(ibge, camada, await camadasMun(req, ibge), { bic: true });
  if (!reais) throw erroHttp(400, 'escolha a camada em que a pesquisa procura');
  return P.conferir(Object.assign({}, req.body, { camada }), reais.map(c => c.campo));
}

router.get('/:ibge', rota('pesquisa', async (req, res, ibge) => {
  const mun = await camadasMun(req, ibge), { rows } = await db.query(`SELECT ${COLS} FROM cfg_pesquisas WHERE cod_ibge = $1 ORDER BY lower(nome)`, [ibge]);
  const configura = await PERM.pode(req, ibge, 'configuracao');
  // quem configura recebe também a pesquisa cuja camada foi excluída, para corrigir ou apagar
  res.json({ habilitado: true, configura, maximo: P.MAX_PESQUISAS, pesquisas: rows.map(r => Object.assign(saida(r), { disponivel: !r.camada.startsWith('mun:') || mun.has(r.camada) })).filter(r => configura || r.disponivel) });
}));

router.get('/:ibge/camadas', rota('configuracao', async (req, res, ibge) => {
  res.json({ modos: P.MODOS, max_campos: P.MAX_CAMPOS, max_colunas: P.MAX_COLUNAS, camadas: await camadasComCampos(req, ibge, { bic: true }) });
}));

router.post('/:ibge', rota('configuracao', async (req, res, ibge) => {
  const d = await daConfig(req, ibge);
  if ((await db.query('SELECT count(*)::int AS n FROM cfg_pesquisas WHERE cod_ibge = $1', [ibge])).rows[0].n >= P.MAX_PESQUISAS) throw erroHttp(409, 'limite de ' + P.MAX_PESQUISAS + ' pesquisas por município');
  const { rows } = await db.query(`INSERT INTO cfg_pesquisas (cod_ibge, nome, camada, campos, colunas, criado_por_email, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING ${COLS}`,
    [ibge, d.nome, d.camada, JSON.stringify(d.campos), JSON.stringify(d.colunas), quem(req)]);
  res.status(201).json(saida(rows[0]));
}));

router.put('/:ibge/pesquisa/:id', rota('configuracao', async (req, res, ibge) => {
  const id = idDe(req), d = await daConfig(req, ibge);
  const { rows } = await db.query(`UPDATE cfg_pesquisas SET nome = $3, camada = $4, campos = $5, colunas = $6, atualizado_por_email = $7, atualizado_em = now() WHERE cod_ibge = $1 AND id = $2 RETURNING ${COLS}`,
    [ibge, id, d.nome, d.camada, JSON.stringify(d.campos), JSON.stringify(d.colunas), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'pesquisa não encontrada');
  res.json(saida(rows[0]));
}));

router.delete('/:ibge/pesquisa/:id', rota('configuracao', async (req, res, ibge) => {
  const { rowCount } = await db.query('DELETE FROM cfg_pesquisas WHERE cod_ibge = $1 AND id = $2', [ibge, idDe(req)]);
  if (!rowCount) throw erroHttp(404, 'pesquisa não encontrada');
  res.json({ excluida: Number(req.params.id) });
}));

router.post('/:ibge/pesquisa/:id/buscar', rota('pesquisa', async (req, res, ibge) => {
  const c = (await db.query(`SELECT ${COLS} FROM cfg_pesquisas WHERE cod_ibge = $1 AND id = $2`, [ibge, idDe(req)])).rows[0]; if (!c) throw erroHttp(404, 'pesquisa não encontrada');
  const mun = await camadasMun(req, ibge), reais = await camposReais(ibge, c.camada, mun, { bic: true }); if (!reais) throw erroHttp(404, 'a camada desta pesquisa não está disponível');
  // a camada pode ter mudado depois da configuração: um campo que saiu dela não vai para o SQL
  const fora = c.campos.concat(c.colunas).find(x => !reais.some(r => r.campo === x.campo)); if (fora) throw erroHttp(409, 'a camada não tem mais o campo “' + fora.rotulo + '”: a pesquisa precisa ser configurada de novo');
  const params = [ibge], param = v => '$' + params.push(v), { de, expr } = origemDe(c.camada, param);
  const conds = P.condicoes(c.campos, (req.body || {}).valores, expr, param), cols = c.colunas.map((x, i) => `${expr(x.campo)} AS c${i}`);
  const { rows } = await db.query(`SELECT t.id, ${cols.join(', ')}, extensions.ST_AsGeoJSON(t.geom, 7, 0) AS g, count(*) OVER ()::int AS total
      FROM ${de} AND ${conds.join(' AND ')} ORDER BY c0 NULLS LAST, t.id LIMIT ${P.MAX_RESULTADOS}`, params);
  res.json({ camada: c.camada, colunas: c.colunas.map(x => x.rotulo), total: rows.length ? rows[0].total : 0, itens: rows.map(r => ({ id: Number(r.id), valores: c.colunas.map((_, i) => r['c' + i]), geometria: JSON.parse(r.g) })) });
}));

/* ── feições de qualquer camada: num entorno, por atributos ou a camada inteira ── */
const MAX_ENTORNO = 2000, MAX_TABELA = 50000, MAX_CAMPOS_ENTORNO = 60, X = 'extensions.';
const MEDIDAS = [{ campo: 'medida.area', nome: 'Área (m²)', sql: g => `CASE WHEN ${X}ST_Dimension(t.geom) = 2 THEN round(${X}ST_Area(${g})::numeric, 2) END` },
                 { campo: 'medida.comprimento', nome: 'Comprimento ou perímetro (m)', sql: g => `CASE ${X}ST_Dimension(t.geom) WHEN 2 THEN round(${X}ST_Perimeter(${g})::numeric, 2) WHEN 1 THEN round(${X}ST_Length(${g})::numeric, 2) END` }];
router.get('/:ibge/bases', rota('pesquisa', async (req, res, ibge) => {
  const mun = await camadasMun(req, ibge), camadas = [];
  for (const k of Object.keys(cad.CAMADAS)) if (await cad._temTabela(cad.CAMADAS[k].tabela)) camadas.push({ camada: 'cad:' + k, nome: PERM.CAMADAS_EDICAO[k].replace(/^./, x => x.toUpperCase()), grupo: 'Cadastro' });
  for (const [camada, c] of mun) camadas.push({ camada, nome: c.nome, grupo: 'Camadas do município' });
  res.json({ camadas });
}));
/** o nome das colunas do cadastro na tela e nos relatórios; os outros campos já vêm com o nome deles */
const NOMES = { inscricao: 'Inscrição', cod_lote: 'Código do lote', nome: 'Nome', situacao: 'Situação', tipo: 'Tipo', cadastro: 'Cadastro', unidade: 'Unidade', face_quadra: 'Face de quadra', numero_predial: 'Número predial', pavimentos: 'Pavimentos',
                observacao: 'Observação', sigla: 'Sigla', codigo: 'Código', ato: 'Ato de aprovação', logradouro: 'Logradouro', quadra: 'Quadra', lado: 'Lado', valor_m2: 'Valor (R$/m²)' };
const nomeDe = (camada, c) => (camada.startsWith('cad:') && Object.hasOwn(NOMES, c.campo) ? NOMES[c.campo] : c.nome);
router.get('/:ibge/campos', rota('pesquisa', async (req, res, ibge) => {
  const camada = P.texto(req.query.camada), reais = await camposReais(ibge, camada, await camadasMun(req, ibge), { bic: true }); if (!reais) throw erroHttp(400, 'escolha a camada em que procurar');
  res.json({ campos: reais.concat(MEDIDAS).map(c => ({ campo: c.campo, nome: nomeDe(camada, c) })), operadores: I.OPERADORES, max_condicoes: I.MAX_CONDICOES });
}));
/** o fuso das medidas quando não há entorno: o do meio da camada */
async function fusoDaCamada(de, params) {
  const { rows: [c] } = await db.query(`SELECT ${X}ST_X(c) AS lon, ${X}ST_Y(c) AS lat FROM (SELECT ${X}ST_Centroid(${X}ST_Extent(t.geom)::${X}geometry) AS c FROM ${de}) e`, params);
  return c && c.lon != null ? M.fusoUTM(Number(c.lon), Number(c.lat)) : M.fusoUTM(-51, -29);          // camada vazia: não há o que medir
}
const procurar = comEntorno => rota('pesquisa', async (req, res, ibge) => {
  const b = req.body || {}, camada = P.texto(b.camada), reais = await camposReais(ibge, camada, await camadasMun(req, ibge), { bic: true }); if (!reais) throw erroHttp(400, 'escolha a camada em que procurar');
  const ent = comEntorno || b.entorno != null ? cad._h.lerEntorno(b.entorno) : null, filtro = I.conferirFiltro(b.filtro, reais.concat(MEDIDAS).map(c => c.campo));
  const params = [ibge], param = v => '$' + params.push(v), { de, expr: base } = origemDe(camada, param), utm = ent ? M.fusoUTM(ent.lon, ent.lat) : await fusoDaCamada(de, params); if (!utm) throw erroHttp(422, 'área fora dos fusos UTM atendidos (SIRGAS 2000, hemisfério sul)');
  const epsg = param(utm.epsg) + '::int', plano = `${X}ST_Transform(t.geom, ${epsg})`, medida = c => MEDIDAS.find(x => x.campo === c), expr = c => (medida(c) ? `(${medida(c).sql(plano)})::text` : base(c));
  const comGeo = b.geometria !== false, max = comGeo ? MAX_ENTORNO : MAX_TABELA, limite = Number.isInteger(b.limite) && b.limite > 0 ? Math.min(b.limite, max) : max;
  const campos = reais.slice(0, MAX_CAMPOS_ENTORNO).concat(ent ? [] : MEDIDAS), cond = filtro ? ' AND ' + I.filtroSql(filtro, expr, param) : '';
  const alvo = ent && `${X}ST_SetSRID(${X}ST_GeomFromGeoJSON(${param(ent.g)}), 4674)`, raio = ent && param(ent.raio) + '::float8', folga = ent && param(ent.raio / 80000 + 0.00002) + '::float8';          // a folga em graus é só para o índice
  // primeiro só o número das feições, com o total; os campos e a geometria, depois, das que voltam
  const escolhidas = ent ? `SELECT id, dist, dist AS o, NULL::text AS o2, count(*) OVER ()::int AS total FROM (SELECT t.id, ${X}ST_Distance(${plano}, ${X}ST_Transform(${alvo}, ${epsg})) AS dist FROM ${de} AND t.geom OPERATOR(${X}&&) ${X}ST_Expand(${alvo}, ${folga})${cond}) f WHERE dist <= ${raio} ORDER BY o, id LIMIT ${limite}`
    : `SELECT t.id, NULL::float8 AS dist, NULL::float8 AS o, ${expr(campos[0].campo)} AS o2, count(*) OVER ()::int AS total FROM ${de}${cond} ORDER BY o2 NULLS LAST, t.id LIMIT ${limite}`;
  let r;
  try {
    r = (await db.query(`SELECT s.id, s.dist, s.total, ${X}ST_X(p.g) AS lon, ${X}ST_Y(p.g) AS lat${comGeo ? `, ${X}ST_AsGeoJSON(t.geom, 9)::json AS geometria` : ''}${campos.map((c, i) => `, ${expr(c.campo)} AS c${i}`).join('')}
        FROM (${escolhidas}) s JOIN ${de.split(' ')[0]} t ON t.id = s.id, LATERAL (SELECT ${X}ST_PointOnSurface(t.geom) AS g) p ORDER BY s.o, s.o2 NULLS LAST, s.id`, params)).rows;
  } catch (e) { if (ent && (e.code === 'XX000' || e.code === '22023')) throw erroHttp(400, 'entorno inválido: geometria não reconhecida'); throw e; }
  const total = r.length ? r[0].total : 0, numero = i => campos[i].campo.startsWith('medida.');
  res.json({ camada, campos: campos.map(c => nomeDe(camada, c)), total, truncado: total > r.length, limite, src: { datum: 'SIRGAS 2000', epsg: utm.epsg, fuso: utm.fuso + 'S' },
    itens: r.map(x => Object.assign({ id: Number(x.id), lon: Number(x.lon), lat: Number(x.lat), valores: campos.map((_, i) => (numero(i) && x['c' + i] != null ? Number(x['c' + i]) : x['c' + i])) }, ent ? { distancia_m: Number(x.dist) } : null, comGeo ? { geometria: x.geometria } : null)) });
});
router.post('/:ibge/entorno', procurar(true));
router.post('/:ibge/filtrar', procurar(false));

module.exports = router;

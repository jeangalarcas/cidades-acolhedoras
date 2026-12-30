/**
 * SGA — Camadas vetoriais do município (F035: Luiziana nº 48 a 51, Treze de Maio nº 67 a 70) · regras em server/camadasVetoriais.js ·
 * tabelas da migração 2026-12-25_camadas_vetoriais.sql (sem ela, as rotas respondem 503) e, para os registros vinculados, da
 * 2026-12-26_camadas_registros.sql (sem ela, só as rotas dos registros respondem 503). As alterações das feições pedem também a 2026-12-27_camadas_painel.sql.
 *
 * /api/camadas (login):
 *   GET    /:ibge                              pesquisa ou camadas_gravar · as camadas do município, com a área que ocupam, e o que o usuário pode
 *                                              (quem não grava camadas só recebe as de estado privado ou publicado)
 *   POST   /:ibge                              camadas_gravar · cria a camada vazia: { nome, descricao, arquivo[, estado, visivel_inicial] } (estado padrão: privado)
 *   POST   /:ibge/camada/:id/feicoes           camadas_gravar · importa até 500 feições por chamada: { feicoes: [Feature do GeoJSON, em graus] };
 *                                              o que não passa é recusado com o motivo e não impede as demais
 *   PUT    /:ibge/camada/:id                   camadas_gravar · altera as propriedades: { nome, descricao[, estado, visivel_inicial, zoom_min, zoom_max, zoom_fonte_min, zoom_fonte_max, nomes_campos] }
 *                                              (nome e descrição são gravados sempre: descrição que não vem fica vazia; estado, visibilidade inicial, zoom e nomes dos campos que não vêm ficam como estão)
 *   PUT    /:ibge/camada/:id/feicao/:fid       camadas_gravar · altera atributos de uma feição: { propriedades: { chave do campo: valor } } — só as chaves que vêm mudam, e têm de ser
 *                                              campos da camada; a geometria não muda
 *   DELETE /:ibge/camada/:id                   camadas_gravar · { motivo } — apaga as feições e os arquivos anexados a elas, e mantém o registro da camada, marcado como excluído
 *   GET    /:ibge/camada/:id/feicoes[?bbox=]   pesquisa ou camadas_gravar · GeoJSON das feições (até 20.000 por resposta; com bbox, só as que tocam a área)
 *   GET    /:ibge/camada/:id/exportar          pesquisa ou camadas_gravar · a camada inteira em GeoJSON (SIRGAS 2000, em graus), para baixar
 *   GET    /:ibge/camada/:id/feicao/:fid/registros   pesquisa ou camadas_gravar · os registros vinculados à feição, na ordem em que entraram, e as chaves já usadas nos registros da camada
 *   POST   /:ibge/camada/:id/feicao/:fid/registros   camadas_gravar · inclui um registro: { rotulo, dados: { chave: valor } } (até 200 por feição)
 *   GET    /:ibge/camada/:id/registro/:rid     pesquisa ou camadas_gravar · um registro
 *   PUT    /:ibge/camada/:id/registro/:rid     camadas_gravar · { rotulo, dados } — ficam no lugar dos de antes
 *   DELETE /:ibge/camada/:id/registro/:rid     camadas_gravar · apaga o registro
 *   GET    /:ibge/camada/:id/feicao/:fid/historico   auditoria ou camadas_gravar (de quem vê a camada) · as alterações da feição, da mais recente para a mais antiga (até 100), e o total
 *
 *   PUT    /:ibge/camada/:id/estilos                 camadas_gravar · { geral: estilo ou null, zooms: [{ de, ate, estilo }], rotulo: rótulo ou null } — o estilo geral da camada e os das faixas de zoom
 *   PUT    /:ibge/camada/:id/feicao/:fid/estilo      camadas_gravar · { estilo: { cor, espessura, traco, preench, opacPreench, raio } } — o estilo próprio da feição
 *   DELETE /:ibge/camada/:id/feicao/:fid/estilo      camadas_gravar · tira o estilo próprio: a feição volta a seguir o da camada
 *
 * Camadas territoriais (F044: Nova Prata NP16): a camada pode ter um tipo (territorial: perímetro urbano, faixas de domínio, passeios, redes, iluminação, ciclovias), que
 * vem na criação e nas propriedades e dá a cor do desenho; a lista dos tipos sai com as camadas. É só a classificação: os campos são os do arquivo importado.
 * Estilos em três níveis (F048: Luiziana nº 90 a 94; Treze de Maio nº 99 a 103): vale o da feição; sem ele, o da faixa de zoom; sem ele, o geral da camada; sem ele, o padrão
 * do SGA. O geral e os das faixas ficam em estilo.geral e estilo.zooms e saem com a camada (estilo_geral e estilos_zoom), no painel e na consulta pública.
 * Estilo próprio (F043: Luiziana nº 74 e 75; Treze de Maio nº 83 e 84): fica em cam_estilos e sai com a feição (membro "estilo", ao lado de properties), no painel e na
 * consulta pública; a exportação não o leva. Sem a tabela, as feições não são lidas (503): a migração 2026-12-27_camadas_painel.sql é necessária.
 * Histórico (F043: Luiziana nº 73; Treze de Maio nº 82): cada alteração dos atributos e dos registros de uma feição entra em cam_historico na mesma transação, com
 * o que mudou (antes e depois), quem e quando; sem a tabela, nada é gravado (503). Não sai na consulta pública nem na exportação.
 * Estados de publicação (F036): rascunho e pendente só aparecem para quem grava camadas; privado, para os usuários do município com login;
 * publicado, também na consulta pública (rotas /api/publico em routes/consultaPublica.js, que usam listar e colecao daqui).
 * Faixas de zoom (F037: Luiziana nº 55 a 57; Treze de Maio nº 73, 74 e 79): cada camada tem a faixa do desenho (zoom_min e zoom_max: em que zoom ela aparece) e a
 * da fonte de dados (zoom_fonte_min e zoom_fonte_max, guardadas em estilo.fonte: em que zoom as feições são buscadas). Inteiros de 0 a 24, ou null para não limitar.
 * O servidor guarda e devolve as faixas; quem desenha (o painel e a consulta pública) é que as aplica: as rotas das feições não mudam com o zoom.
 * Atributos (F038: Luiziana nº 58 e 60; Treze de Maio nº 75): os atributos de cada feição podem ser alterados, e cada campo da camada pode ter um nome de
 * apresentação (nomes_campos, guardado em estilo.nomes), mostrado no lugar da chave; as chaves originais não mudam (lista de campos, feições e exportação).
 * Registros vinculados (F038, parte 2: Luiziana nº 59, "associar múltiplos registros de atributos a uma mesma feição, possibilitando listar e consultar
 * individualmente unidades ou outros registros vinculados"): cada feição pode ter vários registros, cada um com a identificação e os atributos dele; quem vê a
 * camada lista e consulta, quem grava camadas inclui, altera e exclui. Não saem na consulta pública nem na exportação da camada.
 * Camada de outro município, excluída, que não existe ou que a pessoa não pode ver responde 404.
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const C = require('../camadasVetoriais');

const { erroHttp } = C;
const MAX_RESPOSTA = 20000;
const DIM = { ponto: 1, linha: 2, poligono: 3 };          // o que sobra da correção tem de ser do tipo que veio (ST_CollectionExtract)
const corpoGrande = express.json({ limit: '12mb' });          // lido só depois de conferir o perfil (index.js deixa esta rota sem o leitor padrão)
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
function falha(res, e) {
  if (e && e.type === 'entity.too.large') return res.status(413).json({ erro: 'envio grande demais: mande menos feições por vez' });
  if (e && e.status) return res.status(e.status).json({ erro: e.message });
  if (e && e.code === '42P01' && /"cam_registros"/.test(e.message || '')) return res.status(503).json({ erro: 'os registros vinculados às feições ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cam_anexos"/.test(e.message || '')) return res.status(503).json({ erro: 'os anexos das feições ainda não foram habilitados neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cam_estilos"/.test(e.message || '')) return res.status(503).json({ erro: 'o estilo próprio das feições ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cam_historico"/.test(e.message || '')) return res.status(503).json({ erro: 'o histórico das feições ainda não foi habilitado neste ambiente', habilitado: false });
  if (e && e.code === '42P01' && /"cam_/.test(e.message || '')) return res.status(503).json({ erro: 'as camadas vetoriais do município ainda não foram habilitadas neste ambiente', habilitado: false });
  if (e && e.code === '23505') return res.status(409).json({ erro: 'já existe uma camada com esse nome neste município' });
  console.error('[camadas]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar as camadas do município' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'camada inválida' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};
async function exigir(req, ibge, recurso) { if (!(await PERM.pode(req, ibge, recurso))) throw erroHttp(403, PERM.texto403(recurso)); }
/** ler: quem pesquisa no município ou quem grava camadas (um perfil só com "camadas_gravar" também vê o que grava).
 *  Devolve os estados de publicação que a pessoa vê: null (todos) para quem grava; privado e publicado para os demais */
async function exigirLer(req, ibge) {
  if (await PERM.pode(req, ibge, 'camadas_gravar')) return null;
  if (!(await PERM.pode(req, ibge, 'pesquisa'))) throw erroHttp(403, PERM.texto403('pesquisa'));
  return C.ESTADOS_DO_LEITOR;
}
/** o histórico das feições: a permissão do histórico de alterações, ou quem grava camadas */
const lerHistorico = async (req, ibge) => (await PERM.pode(req, ibge, 'camadas_gravar')) || PERM.pode(req, ibge, 'auditoria');
/** os anexos das feições (F043; routes/camadasAnexos.js): a permissão dos arquivos do cadastro (ver, ou anexar e excluir), ou quem grava camadas */
const podeArquivos = async (req, ibge, recurso) => (await PERM.pode(req, ibge, 'camadas_gravar')) || PERM.pode(req, ibge, recurso);
async function transacao(fn) {
  const cli = await db.connect();
  try { await cli.query('BEGIN'); const r = await fn(cli.query.bind(cli)); await cli.query('COMMIT'); return r; }
  catch (e) { try { await cli.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { cli.release(); }
}
const COLS = `c.id, c.nome, c.descricao, c.geometria, c.n_feicoes, c.campos, c.arquivo, c.estado, c.visivel_inicial, c.zoom_min, c.zoom_max, c.estilo, c.criado_por_email, c.criado_em, c.atualizado_por_email, c.atualizado_em`;
const saida = r => {
  const o = { id: Number(r.id), nome: r.nome, descricao: r.descricao, geometria: r.geometria, n_feicoes: Number(r.n_feicoes), campos: r.campos || [], arquivo: r.arquivo, estado: r.estado, visivel_inicial: r.visivel_inicial,
    zoom_min: r.zoom_min, zoom_max: r.zoom_max, ...C.zoomFonte(r.estilo), nomes_campos: C.nomesDe(r.estilo), ...C.territorialDe(r.estilo), ...C.estilosDe(r.estilo), criado_por_email: r.criado_por_email, criado_em: r.criado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em };
  if (r.w != null) o.area = [Number(r.w), Number(r.s), Number(r.l), Number(r.n)];
  return o;
};
/** a camada do município, viva e num dos estados que a pessoa vê (estados nulo: todos); senão 404 */
async function camadaDe(q, ibge, id, travar, estados) {
  const r = (await q(`SELECT ${COLS} FROM cam_camadas c WHERE c.cod_ibge = $1 AND c.id = $2 AND c.excluido_em IS NULL AND ($3::text[] IS NULL OR c.estado = ANY($3))${travar ? ' FOR UPDATE' : ''}`, [ibge, id, estados || null])).rows[0];
  if (!r) throw erroHttp(404, 'camada não encontrada');
  return r;
}

/** as camadas vivas do município, nos estados pedidos (nulo: todos), com a área que as feições ocupam */
async function listar(ibge, estados) {
  const { rows } = await db.query(
    `SELECT ${COLS}, a.w, a.s, a.l, a.n
       FROM cam_camadas c
       LEFT JOIN LATERAL (SELECT extensions.ST_XMin(e) AS w, extensions.ST_YMin(e) AS s, extensions.ST_XMax(e) AS l, extensions.ST_YMax(e) AS n
                            FROM (SELECT extensions.ST_Extent(f.geom) AS e FROM cam_feicoes f WHERE f.camada_id = c.id) x) a ON true
      WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL AND ($2::text[] IS NULL OR c.estado = ANY($2)) ORDER BY c.ordem, lower(c.nome), c.id`, [ibge, estados || null]);
  return rows.map(saida);
}

router.get('/:ibge', exigirLogin, rota(async (req, res, ibge) => {
  const estados = await exigirLer(req, ibge);
  res.set('Cache-Control', 'no-store').json({ habilitado: true, pode_gravar: estados === null, pode_historico: await lerHistorico(req, ibge),
    pode_anexos: await podeArquivos(req, ibge, 'arquivos'), pode_anexar: await podeArquivos(req, ibge, 'arquivos_gravar'), estados: C.ESTADOS, territoriais: C.TERRITORIAIS,
    limites: { camadas: C.MAX_CAMADAS, feicoes: C.MAX_FEICOES, por_chamada: C.MAX_POR_CHAMADA, vertices: C.MAX_VERTICES }, camadas: await listar(ibge, estados) });
}));

router.post('/:ibge', exigirLogin, rota(async (req, res, ibge) => {
  await exigir(req, ibge, 'camadas_gravar');
  const d = C.conferirCamada(req.body), p = C.conferirPublicacao(req.body), arquivo = C.conferirArquivo((req.body || {}).arquivo), estilo = C.estiloComTerritorial({}, C.conferirTerritorial((req.body || {}).territorial)), email = quem(req);
  const n = await db.query(`SELECT count(*)::int AS n FROM cam_camadas WHERE cod_ibge = $1 AND excluido_em IS NULL`, [ibge]);
  if (n.rows[0].n >= C.MAX_CAMADAS) throw erroHttp(409, 'limite de ' + C.MAX_CAMADAS + ' camadas por município');
  const { rows } = await db.query(`INSERT INTO cam_camadas AS c (cod_ibge, nome, descricao, arquivo, criado_por_email, atualizado_por_email, estado, visivel_inicial, estilo)
                                   VALUES ($1, $2, $3, $4, $5, $5, COALESCE($6, 'privado'), COALESCE($7, false), $8::jsonb) RETURNING ${COLS}`,
    [ibge, d.nome, d.descricao, arquivo, email, p.estado === undefined ? null : p.estado, p.visivel_inicial === undefined ? null : p.visivel_inicial, JSON.stringify(estilo)]);
  await require('./camadasPastas')._h.arrumar(ibge);          // em pastas, a ordem acompanha a árvore (F040)
  res.status(201).json(saida(rows[0]));
}));

router.post('/:ibge/camada/:id/feicoes', exigirLogin, async (req, res, next) => {
  // o corpo grande só é lido depois de conferir que a pessoa pode gravar camadas neste município
  const s = String(req.params.ibge || '');
  try {
    if (!/^\d{7}$/.test(s)) throw erroHttp(400, 'código IBGE inválido');
    await exigir(req, parseInt(s, 10), 'camadas_gravar');
  } catch (e) { return falha(res, e); }
  corpoGrande(req, res, e => (e ? falha(res, e) : next()));
}, rota(async (req, res, ibge, id) => {
  const lista = (req.body || {}).feicoes;
  if (!Array.isArray(lista) || !lista.length || lista.length > C.MAX_POR_CHAMADA) throw erroHttp(400, 'envie de 1 a ' + C.MAX_POR_CHAMADA + ' feições por chamada');
  const recusadas = [], boas = [];
  lista.forEach((f, i) => { const r = C.conferirFeicao(f); if (r.erro) recusadas.push({ i, motivo: r.erro }); else boas.push(Object.assign({ i }, r)); });
  const r = await transacao(async q => {
    const cam = await camadaDe(q, ibge, id, true);
    if (Number(cam.n_feicoes) + boas.length > C.MAX_FEICOES) throw erroHttp(409, 'limite de ' + C.MAX_FEICOES.toLocaleString('pt-BR') + ' feições por camada: esta camada já tem ' + Number(cam.n_feicoes).toLocaleString('pt-BR'));
    let gravadas = 0; const gravadasProps = [];
    if (boas.length) {
      // a geometria chega só com longitude e latitude (camadasVetoriais.js) e é corrigida quando dá (ST_MakeValid); a que fica vazia ou vira outra coisa (polígono sem área, linha sem comprimento) é recusada
      const ins = await q(
        `WITH e AS (SELECT (x->>'i')::int AS i, x->>'geo' AS geo, x->'propriedades' AS p, (x->>'dim')::int AS dim FROM jsonb_array_elements($3::jsonb) x),
              g AS (SELECT e.i, e.p, extensions.ST_CollectionExtract(extensions.ST_MakeValid(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(e.geo), 4674)), e.dim) AS geom FROM e),
              n AS (INSERT INTO cam_feicoes (camada_id, cod_ibge, geom, propriedades)
                    SELECT $1, $2, g.geom, g.p FROM g WHERE NOT extensions.ST_IsEmpty(g.geom) ORDER BY g.i RETURNING id)
         SELECT (SELECT count(*)::int FROM n) AS gravadas, (SELECT coalesce(json_agg(g.i ORDER BY g.i), '[]'::json) FROM g WHERE extensions.ST_IsEmpty(g.geom)) AS vazias`,
        [id, ibge, JSON.stringify(boas.map(b => ({ i: b.i, geo: b.geo, propriedades: b.propriedades, dim: DIM[b.tipo] })))]);
      gravadas = ins.rows[0].gravadas;
      const vazias = new Set(ins.rows[0].vazias || []);
      vazias.forEach(i => recusadas.push({ i, motivo: 'geometria vazia depois da correção' }));
      boas.forEach(b => { if (!vazias.has(b.i)) gravadasProps.push(b.propriedades); });
    }
    // o tipo da camada sai do que está gravado nela (ponto, linha, polígono, ou mista)
    const t = await q(`SELECT sum((extensions.GeometryType(geom) IN ('POINT', 'MULTIPOINT'))::int)::int AS ponto, sum((extensions.GeometryType(geom) IN ('LINESTRING', 'MULTILINESTRING'))::int)::int AS linha,
                              sum((extensions.GeometryType(geom) IN ('POLYGON', 'MULTIPOLYGON'))::int)::int AS poligono, count(*)::int AS total FROM cam_feicoes WHERE camada_id = $1`, [id]);
    const c = t.rows[0], campos = C.juntarCampos(cam.campos, gravadasProps);
    const up = await q(`UPDATE cam_camadas AS c SET n_feicoes = $2, geometria = $3, campos = $4::jsonb, atualizado_por_email = $5, atualizado_em = now() WHERE c.id = $1 RETURNING ${COLS}`,
      [id, c.total, C.geometriaDe({ ponto: c.ponto || 0, linha: c.linha || 0, poligono: c.poligono || 0 }), JSON.stringify(campos), quem(req)]);
    return { gravadas, camada: saida(up.rows[0]) };
  });
  recusadas.sort((a, b) => a.i - b.i);
  res.status(r.gravadas ? 201 : 200).json({ gravadas: r.gravadas, recusadas, camada: r.camada });
}));

router.put('/:ibge/camada/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const d = C.conferirCamada(req.body), p = C.conferirPublicacao(req.body), zn = C.conferirZoom(req.body), terr = C.conferirTerritorial((req.body || {}).territorial);
  const r = await transacao(async q => {
    // a faixa de zoom que veio é conferida junto com a que está gravada (a linha fica travada até o fim)
    const cam = await camadaDe(q, ibge, id, true);
    const z = C.juntarZoom({ zoom_min: cam.zoom_min, zoom_max: cam.zoom_max, ...C.zoomFonte(cam.estilo) }, zn);
    const nomes = C.conferirNomes((req.body || {}).nomes_campos, cam.campos), estilo = C.estiloComTerritorial(C.estiloComFonte(cam.estilo, z), terr);
    return (await q(`UPDATE cam_camadas AS c SET nome = $2, descricao = $3, atualizado_por_email = $4, atualizado_em = now(),
                            estado = COALESCE($5, c.estado), visivel_inicial = COALESCE($6, c.visivel_inicial), zoom_min = $7, zoom_max = $8, estilo = $9::jsonb
                      WHERE c.id = $1 RETURNING ${COLS}`,
      [id, d.nome, d.descricao, quem(req), p.estado === undefined ? null : p.estado, p.visivel_inicial === undefined ? null : p.visivel_inicial,
        z.zoom_min, z.zoom_max, JSON.stringify(nomes === undefined ? estilo : C.estiloComNomes(estilo, nomes))])).rows[0];
  });
  res.json(saida(r));
}));

router.put('/:ibge/camada/:id/feicao/:fid', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const fid = idDe(req.params.fid);
  if (fid == null) throw erroHttp(400, 'feição inválida');
  const r = await transacao(async q => {
    // a linha da camada fica travada até o fim: duas edições da mesma feição ao mesmo tempo entram uma depois da outra
    const cam = await camadaDe(q, ibge, id, true);
    const f = (await q(`SELECT propriedades FROM cam_feicoes WHERE camada_id = $1 AND id = $2`, [id, fid])).rows[0];
    if (!f) throw erroHttp(404, 'feição não encontrada');
    const a = C.alterarPropriedades(f.propriedades, (req.body || {}).propriedades, cam.campos);
    if (a.mudou) {
      await q(`UPDATE cam_feicoes SET propriedades = $2::jsonb WHERE id = $1`, [fid, JSON.stringify(a.propriedades)]);
      await anotar(q, req, ibge, id, fid, 'atributos', null, C.diferencas(f.propriedades, a.propriedades));
    }
    return { id: fid, alterada: a.mudou, propriedades: a.propriedades };
  });
  res.json(r);
}));

router.delete('/:ibge/camada/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const motivo = C.conferirMotivo((req.body || {}).motivo);
  const r = await transacao(async q => {
    const cam = await camadaDe(q, ibge, id, true);
    const ap = await q(`DELETE FROM cam_feicoes WHERE camada_id = $1`, [id]);
    await q(`UPDATE cam_camadas SET excluido_em = now(), excluido_por_email = $2, excluido_motivo = $3 WHERE id = $1`, [id, quem(req), motivo]);
    const ax = (await q(`UPDATE cam_anexos SET excluido_em = now(), excluido_por_email = $2, motivo_exclusao = $3 WHERE camada_id = $1 AND excluido_em IS NULL RETURNING caminho`, [id, quem(req), 'camada excluída: ' + motivo])).rows.map(x => x.caminho);
    for (let i = 0; i < ax.length; i += 500) await A.remover(ax.slice(i, i + 500));          // por último: se o armazenamento falhar, nada é excluído, e excluir de novo passa pelos que já saíram
    return { excluida: Number(cam.id), nome: cam.nome, feicoes_apagadas: ap.rowCount, anexos_apagados: ax.length };
  });
  res.json(r);
}));

/** GeoJSON das feições da camada (8 casas, cerca de 1 mm; sem "crs" dentro de cada geometria); com área, só as que a tocam */
async function colecao(ibge, id, bbox, limite, estados) {
  await camadaDe(db.query.bind(db), ibge, id, false, estados);
  const par = [id], onde = [];
  if (bbox) { par.push(bbox[0], bbox[1], bbox[2], bbox[3]); onde.push(`f.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2, $3, $4, $5, 4674)`); }
  par.push(limite + 1);
  const { rows } = await db.query(`SELECT f.id, extensions.ST_AsGeoJSON(f.geom, 8, 0) AS g, f.propriedades, e.estilo FROM cam_feicoes f LEFT JOIN cam_estilos e ON e.feicao_id = f.id WHERE f.camada_id = $1${onde.length ? ' AND ' + onde.join(' AND ') : ''} ORDER BY f.id LIMIT $${par.length}`, par);
  const cortou = rows.length > limite;
  return { cortou, features: rows.slice(0, limite).map(r => ({ type: 'Feature', id: Number(r.id), properties: r.propriedades, geometry: JSON.parse(r.g), estilo: r.estilo || undefined })) };
}

router.get('/:ibge/camada/:id/feicoes', exigirLogin, rota(async (req, res, ibge, id) => {
  const estados = await exigirLer(req, ibge);
  const c = await colecao(ibge, id, C.conferirBbox(req.query.bbox), MAX_RESPOSTA, estados);
  res.set('Cache-Control', 'no-store').json({ type: 'FeatureCollection', cortou: c.cortou, features: c.features });
}));

router.get('/:ibge/camada/:id/exportar', exigirLogin, rota(async (req, res, ibge, id) => {
  const estados = await exigirLer(req, ibge);
  const cam = await camadaDe(db.query.bind(db), ibge, id, false, estados);
  const c = await colecao(ibge, id, null, C.MAX_FEICOES, estados);
  res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/geo+json; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + C.nomeArquivo(cam.nome) + '"' })
    .send(JSON.stringify({ type: 'FeatureCollection', name: cam.nome, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::4674' } }, features: c.features.map(f => ({ type: 'Feature', properties: f.properties, geometry: f.geometry })) }));
}));

// ── estilo geral da camada e por faixa de zoom (F048: Luiziana nº 90 a 94) ──────────────────────────────────────
router.put('/:ibge/camada/:id/estilos', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  res.json(saida(await transacao(async q => {
    const cam = await camadaDe(q, ibge, id, true), e = C.conferirEstilos(req.body, cam.campos || []);
    return (await q(`UPDATE cam_camadas AS c SET estilo = $2::jsonb, atualizado_por_email = $3, atualizado_em = now() WHERE c.id = $1 RETURNING ${COLS}`, [id, JSON.stringify(C.estiloComEstilos(cam.estilo, e)), quem(req)])).rows[0];
  })));
}));

// ── estilo próprio da feição (F043, parte 3: Luiziana nº 74 e 75) ───────────────────────────────────────────────
const gravarEstilo = conferir => rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const fid = numero(req.params.fid, 'feição inválida'), estilo = conferir(req);          // nulo: a feição fica sem estilo próprio
  await transacao(async q => {
    await camadaDe(q, ibge, id, true);
    await feicaoDe(q, id, fid);
    const era = (await q(`SELECT estilo FROM cam_estilos WHERE feicao_id = $1`, [fid])).rows[0], m = C.diferencas(era ? era.estilo : {}, estilo || {});
    if (!m) return;
    if (estilo) await q(`INSERT INTO cam_estilos (feicao_id, camada_id, cod_ibge, estilo, atualizado_por_email) VALUES ($1, $2, $3, $4::jsonb, $5)
                         ON CONFLICT (feicao_id) DO UPDATE SET estilo = excluded.estilo, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [fid, id, ibge, JSON.stringify(estilo), quem(req)]);
    else await q(`DELETE FROM cam_estilos WHERE feicao_id = $1`, [fid]);
    await anotar(q, req, ibge, id, fid, estilo ? 'estilo_alterado' : 'estilo_redefinido', null, m);
  });
  res.json({ id: fid, estilo });
});
router.put('/:ibge/camada/:id/feicao/:fid/estilo', exigirLogin, gravarEstilo(req => C.conferirEstilo((req.body || {}).estilo)));
router.delete('/:ibge/camada/:id/feicao/:fid/estilo', exigirLogin, gravarEstilo(() => null));

// ── registros vinculados às feições (F038, parte 2: Luiziana nº 59) ─────────────────────────────────────────────
const RCOLS = `r.id, r.feicao_id, r.rotulo, r.dados, r.criado_por_email, r.criado_em, r.atualizado_por_email, r.atualizado_em`;
const registro = r => ({ id: Number(r.id), feicao_id: Number(r.feicao_id), rotulo: r.rotulo, dados: r.dados, criado_por_email: r.criado_por_email, criado_em: r.criado_em,
  atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
/** o número da feição ou do registro que vem no endereço; senão 400 com a mensagem dada */
function numero(v, mensagem) { const n = idDe(v); if (n == null) throw erroHttp(400, mensagem); return n; }
async function feicaoDe(q, id, fid) {
  if (!(await q(`SELECT 1 FROM cam_feicoes WHERE camada_id = $1 AND id = $2`, [id, fid])).rows[0]) throw erroHttp(404, 'feição não encontrada');
}
/** uma alteração da feição entra no histórico (m: { antes, depois }, só com o que mudou), e a camada fica com a data e quem alterou */
async function anotar(q, req, ibge, id, fid, operacao, alvo, m) {
  await q(`INSERT INTO cam_historico (camada_id, feicao_id, cod_ibge, operacao, alvo, antes, depois, usuario_email) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [id, fid, ibge, operacao, alvo, JSON.stringify(m.antes), JSON.stringify(m.depois), quem(req)]);
  await q(`UPDATE cam_camadas SET atualizado_por_email = $2, atualizado_em = now() WHERE id = $1`, [id, quem(req)]);
}

router.get('/:ibge/camada/:id/feicao/:fid/historico', exigirLogin, rota(async (req, res, ibge, id) => {
  const estados = await exigirLer(req, ibge), fid = numero(req.params.fid, 'feição inválida'), q = db.query.bind(db);
  if (!(await lerHistorico(req, ibge))) throw erroHttp(403, PERM.texto403('auditoria'));
  await camadaDe(q, ibge, id, false, estados);
  await feicaoDe(q, id, fid);
  const { rows } = await q(`SELECT id, operacao, alvo, antes, depois, usuario_email, feito_em FROM cam_historico WHERE feicao_id = $1 ORDER BY id DESC LIMIT 100`, [fid]);
  const t = await q(`SELECT count(*)::int AS n FROM cam_historico WHERE feicao_id = $1`, [fid]);
  res.set('Cache-Control', 'no-store').json({ feicao: fid, total: t.rows[0].n, itens: rows.map(r => Object.assign(r, { id: Number(r.id) })) });
}));

router.get('/:ibge/camada/:id/feicao/:fid/registros', exigirLogin, rota(async (req, res, ibge, id) => {
  const estados = await exigirLer(req, ibge), fid = numero(req.params.fid, 'feição inválida'), q = db.query.bind(db);
  await camadaDe(q, ibge, id, false, estados);
  await feicaoDe(q, id, fid);
  const { rows } = await q(`SELECT ${RCOLS} FROM cam_registros r WHERE r.feicao_id = $1 ORDER BY r.id`, [fid]);
  // as chaves já usadas nos registros da camada, para a tela sugerir nos registros novos
  const campos = await q(`SELECT DISTINCT k FROM cam_registros r CROSS JOIN LATERAL jsonb_object_keys(r.dados) AS k WHERE r.camada_id = $1 ORDER BY k LIMIT $2`, [id, C.MAX_CAMPOS]);
  res.set('Cache-Control', 'no-store').json({ feicao: fid, limite: C.MAX_REGISTROS, campos: campos.rows.map(x => x.k), registros: rows.map(registro) });
}));

router.post('/:ibge/camada/:id/feicao/:fid/registros', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const fid = numero(req.params.fid, 'feição inválida'), d = C.conferirRegistro(req.body);
  const r = await transacao(async q => {
    // a linha da camada fica travada até o fim: o limite por feição vale também para dois pedidos ao mesmo tempo
    await camadaDe(q, ibge, id, true);
    await feicaoDe(q, id, fid);
    const n = (await q(`SELECT count(*)::int AS n FROM cam_registros WHERE feicao_id = $1`, [fid])).rows[0].n;
    if (n >= C.MAX_REGISTROS) throw erroHttp(409, 'limite de ' + C.MAX_REGISTROS + ' registros por feição');
    const ins = await q(`INSERT INTO cam_registros AS r (camada_id, feicao_id, cod_ibge, rotulo, dados, criado_por_email, atualizado_por_email)
                         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6) RETURNING ${RCOLS}`, [id, fid, ibge, d.rotulo, JSON.stringify(d.dados), quem(req)]);
    await anotar(q, req, ibge, id, fid, 'registro_incluido', d.rotulo, { antes: {}, depois: d.dados });
    return ins.rows[0];
  });
  res.status(201).json(registro(r));
}));

router.get('/:ibge/camada/:id/registro/:rid', exigirLogin, rota(async (req, res, ibge, id) => {
  const estados = await exigirLer(req, ibge), rid = numero(req.params.rid, 'registro inválido'), q = db.query.bind(db);
  await camadaDe(q, ibge, id, false, estados);
  const r = (await q(`SELECT ${RCOLS} FROM cam_registros r WHERE r.camada_id = $1 AND r.id = $2`, [id, rid])).rows[0];
  if (!r) throw erroHttp(404, 'registro não encontrado');
  res.set('Cache-Control', 'no-store').json(registro(r));
}));

router.put('/:ibge/camada/:id/registro/:rid', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const rid = numero(req.params.rid, 'registro inválido'), d = C.conferirRegistro(req.body);
  const r = await transacao(async q => {
    await camadaDe(q, ibge, id, true);
    const era = (await q(`SELECT rotulo, dados FROM cam_registros WHERE camada_id = $1 AND id = $2`, [id, rid])).rows[0];
    if (!era) throw erroHttp(404, 'registro não encontrado');
    const m = C.diferencas(era.dados, d.dados), nome = era.rotulo !== d.rotulo;
    const up = (await q(`UPDATE cam_registros AS r SET rotulo = $3, dados = $4::jsonb, atualizado_por_email = $5, atualizado_em = now()
                          WHERE r.camada_id = $1 AND r.id = $2 RETURNING ${RCOLS}`, [id, rid, d.rotulo, JSON.stringify(d.dados), quem(req)])).rows[0];
    if (m || nome) await anotar(q, req, ibge, id, up.feicao_id, 'registro_alterado', nome ? era.rotulo + ' → ' + d.rotulo : d.rotulo, m || { antes: {}, depois: {} });
    return up;
  });
  res.json(registro(r));
}));

router.delete('/:ibge/camada/:id/registro/:rid', exigirLogin, rota(async (req, res, ibge, id) => {
  await exigir(req, ibge, 'camadas_gravar');
  const rid = numero(req.params.rid, 'registro inválido');
  await transacao(async q => {
    await camadaDe(q, ibge, id, true);
    const era = (await q(`DELETE FROM cam_registros WHERE camada_id = $1 AND id = $2 RETURNING feicao_id, rotulo, dados`, [id, rid])).rows[0];
    if (!era) throw erroHttp(404, 'registro não encontrado');
    await anotar(q, req, ibge, id, era.feicao_id, 'registro_excluido', era.rotulo, { antes: era.dados, depois: {} });
  });
  res.json({ excluido: rid });
}));

module.exports = router;
// a consulta pública serve as camadas publicadas (routes/consultaPublica.js); as pastas e os anexos das camadas usam os mesmos auxiliares (routes/camadasPastas.js e camadasAnexos.js)
module.exports._h = { falha, DIM, saida, COLS, listar, colecao, idDe, quem, exigir, exigirLer, transacao, rota, numero, camadaDe, feicaoDe, anotar, podeArquivos };

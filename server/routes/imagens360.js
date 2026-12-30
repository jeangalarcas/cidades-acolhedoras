/**
 * SGA — Imagens 360° terrestres e aéreas (F079; baixar: F081) · regras em server/imagens360.js · tabelas da migração
 * 2026-12-21_imagens_360.sql e bucket privado "imagens-360" (sem a migração, as rotas respondem 503).
 *
 * Com login (/api/imagens360):
 *   GET    /:ibge/config                       o que o usuário pode (ver restritas, configurar e enviar) e as opções
 *   GET    /:ibge/camadas                      camadas que o usuário pode ver, com o número de imagens e a área ocupada
 *   POST   /:ibge/camadas                      imagens360_gravar · { nome, tipo, acesso, raio_busca_m, descricao }
 *   PUT    /:ibge/camada/:id                   imagens360_gravar · corrige qualquer campo da camada
 *   DELETE /:ibge/camada/:id                   imagens360_gravar · { motivo } — apaga os arquivos e marca a camada e as imagens como excluídas
 *   GET    /:ibge/camada/:id/imagens[?bbox=]   pontos das imagens da camada (para o mapa e a lista)
 *   POST   /:ibge/camada/:id/imagens           imagens360_gravar · multipart: arquivo, [lon, lat], [direcao], [nome], [descricao]
 *   GET    /:ibge/imagem/:id                   dados da imagem
 *   PUT    /:ibge/imagem/:id                   imagens360_gravar · { nome, descricao, direcao, lon, lat }
 *   DELETE /:ibge/imagem/:id                   imagens360_gravar · { motivo } — apaga o arquivo e mantém o registro, marcado como excluído
 *   GET    /:ibge/imagem/:id/link[?baixar=1]   endereço assinado de 10 minutos para o visualizador (ou para baixar, com o nome original)
 *   GET    /:ibge/melhor?lon=&lat=[&camada=][&tipo=]   a melhor foto para o ponto: a mais próxima, dentro do raio da camada
 *                                              (empate: a mais recente), com o ângulo para o visualizador olhar para o ponto
 *   GET    /:ibge/imagem/:id/vizinhas          as fotos próximas da mesma camada (ou da mesma versão do conjunto), com o ângulo do marcador, e a foto
 *                                              mais próxima em cada uma das outras versões do conjunto (F083 e F084)
 *   PUT    /:ibge/camada/:id/versao            imagens360_gravar · { conjunto, versao, data_ref } — vazios tiram a camada do conjunto
 *   GET    /:ibge/camada/:id/config            imagens360_gravar · a configuração (F082) e as camadas vetoriais que podem ser ligadas, com os campos
 *   PUT    /:ibge/camada/:id/config            imagens360_gravar · { vetorial_id, campo_imagem, campo_direcao, campo_inclinacao, campo_rotacao, correcao_graus, altura_m }
 *   GET    /:ibge/da-feicao?camada=&feicao=    a foto ligada a uma feição de camada vetorial: { ligada, imagem }
 * Públicas (/api/publico, consulta pública aberta e aceite dos termos de uso — F009), só camadas de acesso "público":
 *   GET /:ibge/imagens360/camadas · GET /:ibge/imagens360/camada/:id/imagens · GET /:ibge/imagens360/melhor · GET /:ibge/imagens360/imagem/:id/link ·
 *   GET /:ibge/imagens360/imagem/:id/vizinhas
 *
 * Quem vê: camada "perfil" — administrador e perfis com imagens360 (ou imagens360_gravar); "logado" — quem tem acesso ao município;
 * "público" — também a consulta pública. A F019 (anexos, fotos e documentos nunca públicos) continua valendo: só a camada 360°
 * que o administrador marca como pública sai na consulta pública.
 */
const express = require('express');
const envio = require('../envio');
const crypto = require('node:crypto');
const router = express.Router();
const publico = express.Router();
const db = require('../db');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const A = require('../armazenamento');
const T = require('../termos');
const I = require('../imagens360');
const { camadasMun } = require('../camadasConsulta');
const temConfig = () => require('./cadastro')._temTabela('i360_config');          // sem a migração 2026-12-30_imagens_360_config.sql, vale o que está na foto
const temVersoes = () => require('./cadastro')._temTabela('i360_versoes');          // sem a migração 2026-12-28_imagens_360_versoes.sql, as camadas ficam sem versão

const { erroHttp } = I;
const idDe = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);
const quem = req => (req.usuario && req.usuario.email ? String(req.usuario.email).toLowerCase() : null);
const ARM = { bucket: I.BUCKET, timeoutMs: 120000 };
function falha(res, e) {
  if (e && e.status === 503 && /local dos anexos/.test(e.message || '')) return res.status(503).json({ erro: 'o local das imagens 360° ainda não foi criado neste ambiente; nada foi gravado' });
  if (e && e.status) return res.status(e.status).json(Object.assign({ erro: e.message }, e.dados || {}));
  if (e && e.code === '42P01' && /"i360_versoes"/.test(e.message || '')) return res.status(503).json({ erro: 'as versões das imagens 360° ainda não foram habilitadas neste ambiente' });
  if (e && e.code === '42P01' && /"i360_/.test(e.message || '')) return res.status(503).json({ erro: 'as imagens 360° ainda não foram habilitadas neste ambiente', habilitado: false });
  console.error('[imagens360]', e && e.message);
  res.status(500).json({ erro: 'falha ao tratar as imagens 360°' });
}
const rota = fn => async (req, res) => {
  const s = String(req.params.ibge || ''); if (!/^\d{7}$/.test(s)) return res.status(400).json({ erro: 'código IBGE inválido' });
  let id = null; if (req.params.id !== undefined) { id = idDe(req.params.id); if (id == null) return res.status(400).json({ erro: 'identificador inválido' }); }
  try { await fn(req, res, parseInt(s, 10), id); } catch (e) { falha(res, e); }
};

/** o que o usuário logado pode no município */
async function nivel(req, ibge) {
  const a = await PERM.acessoDe(req.usuario, ibge), r = a.recursos;
  const gravar = a.admin || r.includes('imagens360_gravar');
  return { admin: a.admin, gravar, restrito: gravar || r.includes('imagens360'), membro: a.admin || r.length > 0 };
}
const acessosDe = n => (n.restrito ? ['perfil', 'logado', 'publico'] : ['logado', 'publico']);
async function membro(req, ibge) {
  const n = await nivel(req, ibge);
  if (!n.membro) throw erroHttp(403, 'seu usuário não tem acesso a este município');
  return n;
}
async function exigirGravar(req, ibge) {
  const n = await nivel(req, ibge);
  if (!n.gravar) throw erroHttp(403, PERM.texto403('imagens360_gravar'));
  return n;
}

const COLS_CAMADA = `c.id, c.nome, c.tipo, c.acesso, c.raio_busca_m::float8 AS raio_busca_m, c.descricao, c.criado_por_email, c.criado_em, c.atualizado_por_email, c.atualizado_em`;
const camadaSaida = (r, comEmail) => {
  const o = { id: Number(r.id), nome: r.nome, tipo: r.tipo, acesso: r.acesso, raio_busca_m: Number(r.raio_busca_m), descricao: r.descricao };
  if (r.n_imagens !== undefined) o.n_imagens = Number(r.n_imagens);
  if (r.conjunto != null) o.versao = { conjunto: r.conjunto, versao: r.versao, data_ref: r.data_ref };
  if (r.w != null) o.area = [Number(r.w), Number(r.s), Number(r.l), Number(r.n)];
  if (comEmail) Object.assign(o, { criado_por_email: r.criado_por_email, criado_em: r.criado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
  return o;
};
const COLS_IMAGEM = `i.id, i.camada_id, i.nome, i.descricao, i.tipo, i.tamanho, i.largura, i.altura, extensions.ST_X(i.geom) AS lon, extensions.ST_Y(i.geom) AS lat,
  i.altitude_m::float8 AS altitude_m, i.direcao_graus::float8 AS direcao_graus, i.direcao_origem, i.posicao_origem, to_char(i.capturada_em, 'YYYY-MM-DD HH24:MI:SS') AS capturada_em,
  i.haov::float8 AS haov, i.vaov::float8 AS vaov, i.voffset::float8 AS voffset, i.enviado_por_email, i.enviado_em, i.atualizado_por_email, i.atualizado_em`;
const imagemSaida = (r, comEmail) => {
  const o = { id: Number(r.id), camada_id: Number(r.camada_id), nome: r.nome, descricao: r.descricao, tipo: r.tipo, tamanho: Number(r.tamanho), largura: r.largura, altura: r.altura,
    lon: Number(r.lon), lat: Number(r.lat), altitude_m: r.altitude_m == null ? null : Number(r.altitude_m), direcao_graus: r.direcao_graus == null ? null : Number(r.direcao_graus),
    direcao_origem: r.direcao_origem, posicao_origem: r.posicao_origem, capturada_em: r.capturada_em,
    inclinacao_graus: r._o ? r._o.inclinacao : null, rotacao_graus: r._o ? r._o.rotacao : null, direcao_propria: r._o ? r._o.propria : r.direcao_graus == null ? null : Number(r.direcao_graus), direcao_da_feicao: !!(r._o && r._o.daFeicao),
    recorte: r.haov == null ? null : { haov: Number(r.haov), vaov: Number(r.vaov), voffset: Number(r.voffset) } };
  if (r.camada_nome !== undefined) Object.assign(o, { camada: { id: Number(r.camada_id), nome: r.camada_nome, tipo: r.camada_tipo, acesso: r.camada_acesso } });
  if (comEmail) Object.assign(o, { enviado_por_email: r.enviado_por_email, enviado_em: r.enviado_em, atualizado_por_email: r.atualizado_por_email, atualizado_em: r.atualizado_em });
  return o;
};

/** aplica a configuração das camadas às linhas de imagens: a direção passa a ser a que vale, e a inclinação e a rotação vêm da feição ligada (F082). Devolve as linhas */
async function orientar(ibge, linhas) {
  const ids = [...new Set(linhas.map(r => String(r.camada_id)))]; if (!ids.length || !(await temConfig())) return linhas;
  const { rows } = await db.query(`SELECT g.* FROM i360_config g LEFT JOIN cam_camadas v ON v.id = g.vetorial_id AND v.excluido_em IS NULL WHERE g.cod_ibge = $1 AND g.camada_id = ANY($2::bigint[])`, [ibge, ids]);
  for (const g of rows) {
    const minhas = linhas.filter(r => String(r.camada_id) === String(g.camada_id)), f = new Map(), nomes = [...new Set(minhas.map(r => I.chaveNome(r.nome)))];
    if (g.vetorial_id && (g.campo_direcao || g.campo_inclinacao || g.campo_rotacao))
      (await db.query(`SELECT DISTINCT ON (k) k, direcao, inclinacao, rotacao FROM (SELECT ${I.NOME_SQL('propriedades ->> $2')} AS k, propriedades ->> $3 AS direcao, propriedades ->> $4 AS inclinacao, propriedades ->> $5 AS rotacao, id
          FROM cam_feicoes WHERE camada_id = $1) x WHERE k = ANY($6::text[]) ORDER BY k, id`, [g.vetorial_id, g.campo_imagem, g.campo_direcao || '', g.campo_inclinacao || '', g.campo_rotacao || '', nomes])).rows.forEach(x => f.set(x.k, x));
    minhas.forEach(r => { const propria = r.direcao_graus == null ? null : Number(r.direcao_graus), o = I.orientacao(propria, g, f.get(I.chaveNome(r.nome))); r._o = Object.assign(o, { propria }); r.direcao_graus = o.direcao; r._altura = g.altura_m == null ? null : Number(g.altura_m); });
  }
  return linhas;
}

/** camada visível (não excluída, do município, com acesso entre os permitidos) */
async function camadaDe(ibge, id, acessos) {
  const { rows } = await db.query(`SELECT ${COLS_CAMADA} FROM i360_camadas c WHERE c.cod_ibge = $1 AND c.id = $2 AND c.excluido_em IS NULL AND c.acesso = ANY($3::text[])`, [ibge, id, acessos]);
  if (!rows[0]) throw erroHttp(404, 'camada de imagens 360° não encontrada');
  return rows[0];
}
async function imagemDe(ibge, id, acessos) {
  const { rows } = await db.query(`SELECT ${COLS_IMAGEM}, i.caminho, c.nome AS camada_nome, c.tipo AS camada_tipo, c.acesso AS camada_acesso
                                     FROM i360_imagens i JOIN i360_camadas c ON c.id = i.camada_id
                                    WHERE i.cod_ibge = $1 AND i.id = $2 AND i.excluido_em IS NULL AND c.excluido_em IS NULL AND c.acesso = ANY($3::text[])`, [ibge, id, acessos]);
  if (!rows[0]) throw erroHttp(404, 'imagem 360° não encontrada');
  return rows[0];
}
function bboxDe(q) {
  if (q == null || q === '') return null;
  const b = String(q).split(',').map(Number);
  if (b.length !== 4 || b.some(x => !Number.isFinite(x)) || b[0] >= b[2] || b[1] >= b[3] || Math.abs(b[0]) > 180 || Math.abs(b[2]) > 180 || Math.abs(b[1]) > 90 || Math.abs(b[3]) > 90)
    throw erroHttp(400, 'área inválida (oeste, sul, leste, norte)');
  return b;
}

/* ── listas e consultas (comuns às rotas com login e públicas) ─────────── */
async function listarCamadas(ibge, acessos) {
  const v = await temVersoes();
  const { rows } = await db.query(
    `SELECT ${COLS_CAMADA}, coalesce(x.n, 0) AS n_imagens, extensions.ST_XMin(x.e) AS w, extensions.ST_YMin(x.e) AS s, extensions.ST_XMax(x.e) AS l, extensions.ST_YMax(x.e) AS n${v ? ", v.conjunto, v.versao, to_char(v.data_ref, 'YYYY-MM-DD') AS data_ref" : ''}
       FROM i360_camadas c${v ? ' LEFT JOIN i360_versoes v ON v.camada_id = c.id' : ''}
       LEFT JOIN LATERAL (SELECT count(*)::int AS n, extensions.ST_Extent(i.geom) AS e FROM i360_imagens i WHERE i.camada_id = c.id AND i.excluido_em IS NULL) x ON true
      WHERE c.cod_ibge = $1 AND c.excluido_em IS NULL AND c.acesso = ANY($2::text[])
      ORDER BY c.tipo, c.nome, c.id`, [ibge, acessos]);
  return rows;
}
async function listarImagens(ibge, camada, bbox, comEmail) {
  const p = [ibge, camada];
  let filtro = '';
  if (bbox) { p.push(...bbox); filtro = ` AND i.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($3, $4, $5, $6, 4326)`; }
  const { rows } = await db.query(`SELECT ${COLS_IMAGEM} FROM i360_imagens i WHERE i.cod_ibge = $1 AND i.camada_id = $2 AND i.excluido_em IS NULL${filtro}
                                    ORDER BY i.capturada_em DESC NULLS LAST, i.id DESC LIMIT ${I.MAX_POR_CAMADA + 1}`, p);
  return { itens: (await orientar(ibge, rows.slice(0, I.MAX_POR_CAMADA))).map(r => imagemSaida(r, comEmail)), excesso: rows.length > I.MAX_POR_CAMADA };
}
/** melhor foto para o ponto: a mais próxima dentro do raio da própria camada; empate, a mais recente */
async function melhor(ibge, q, acessos, comEmail) {
  const pos = I.conferirPosicao(q.lon, q.lat);
  if (!pos) throw erroHttp(400, 'informe o ponto: lon e lat');
  const camada = q.camada == null || q.camada === '' ? null : idDe(q.camada);
  if (q.camada != null && q.camada !== '' && camada == null) throw erroHttp(400, 'camada inválida');
  const tipo = q.tipo == null || q.tipo === '' ? null : String(q.tipo);
  if (tipo && !I.TIPOS_CAMADA[tipo]) throw erroHttp(400, 'tipo inválido: terrestre ou aérea');
  const dLat = I.RAIO_MAX / 111320 * 1.05, dLon = dLat / Math.max(0.05, Math.cos(pos.lat * Math.PI / 180));    // pré-filtro pelo índice espacial
  const { rows } = await db.query(
    `WITH p AS (SELECT extensions.ST_SetSRID(extensions.ST_MakePoint($2::float8, $3::float8), 4326) AS g)
     SELECT ${COLS_IMAGEM}, c.nome AS camada_nome, c.tipo AS camada_tipo, c.acesso AS camada_acesso, c.raio_busca_m::float8 AS raio,
            extensions.ST_Distance(i.geom::extensions.geography, p.g::extensions.geography) AS dist
       FROM i360_imagens i JOIN i360_camadas c ON c.id = i.camada_id, p
      WHERE i.cod_ibge = $1 AND i.excluido_em IS NULL AND c.excluido_em IS NULL AND c.acesso = ANY($4::text[])
        AND ($5::bigint IS NULL OR c.id = $5::bigint) AND ($6::text IS NULL OR c.tipo = $6::text)
        AND i.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($2::float8 - $7::float8, $3::float8 - $8::float8, $2::float8 + $7::float8, $3::float8 + $8::float8, 4326)
        AND extensions.ST_DWithin(i.geom::extensions.geography, p.g::extensions.geography, c.raio_busca_m::float8)
      ORDER BY dist, i.capturada_em DESC NULLS LAST, i.id DESC LIMIT 1`, [ibge, pos.lon, pos.lat, acessos, camada, tipo, dLon, dLat]);
  if (!rows[0]) return { imagem: null };
  const r = (await orientar(ibge, rows))[0], dist = Number(r.dist), az = dist >= 1 ? I.azimute(Number(r.lon), Number(r.lat), pos.lon, pos.lat) : null;
  return { imagem: imagemSaida(r, comEmail), distancia_m: Math.round(dist * 10) / 10, raio_m: Number(r.raio),
    azimute_graus: az == null ? null : (Math.round(az * 10) / 10) % 360, yaw: I.yawPara(az, r.direcao_graus == null ? null : Number(r.direcao_graus)) };
}
/** as vizinhas da imagem e a foto equivalente nas outras versões, só nas camadas que a pessoa pode ver. Procura até o dobro do raio da camada: é a distância
 *  entre duas fotos cujos raios de busca se encostam */
async function vizinhas(ibge, id, acessos, comEmail) {
  const r = await imagemDe(ibge, id, acessos), v = await temVersoes(), raio = Math.min(I.RAIO_MAX, 2 * Number((await camadaDe(ibge, r.camada_id, acessos)).raio_busca_m));
  const lon = Number(r.lon), lat = Number(r.lat), dLat = raio / 111320 * 1.05, dLon = dLat / Math.max(0.05, Math.cos(lat * Math.PI / 180));
  const minha = v ? (await db.query('SELECT lower(conjunto) AS conjunto, lower(versao) AS versao FROM i360_versoes WHERE camada_id = $1', [r.camada_id])).rows[0] : null;
  const { rows } = await db.query(
    `WITH p AS (SELECT extensions.ST_SetSRID(extensions.ST_MakePoint($3::float8, $4::float8), 4326)::extensions.geography AS g)
     SELECT ${COLS_IMAGEM}, c.nome AS camada_nome, c.tipo AS camada_tipo, c.acesso AS camada_acesso, extensions.ST_Distance(i.geom::extensions.geography, p.g) AS dist${v ? ", v.versao AS v_nome, lower(v.versao) AS v_chave, to_char(v.data_ref, 'YYYY-MM-DD') AS v_data" : ', NULL AS v_chave'}
       FROM i360_imagens i JOIN i360_camadas c ON c.id = i.camada_id${v ? ' LEFT JOIN i360_versoes v ON v.camada_id = c.id' : ''}, p
      WHERE i.cod_ibge = $1 AND i.id <> $2 AND i.excluido_em IS NULL AND c.excluido_em IS NULL AND c.acesso = ANY($5::text[])
        AND (c.id = $6::bigint OR ${v ? 'lower(v.conjunto) = $10::text' : '$10::text = $10::text AND false'})
        AND i.geom OPERATOR(extensions.&&) extensions.ST_MakeEnvelope($3::float8 - $7::float8, $4::float8 - $8::float8, $3::float8 + $7::float8, $4::float8 + $8::float8, 4326)
        AND extensions.ST_DWithin(i.geom::extensions.geography, p.g, $9::float8)
      ORDER BY dist, i.capturada_em DESC NULLS LAST, i.id DESC LIMIT 500`, [ibge, id, lon, lat, acessos, r.camada_id, dLon, dLat, raio, minha ? minha.conjunto : null]);
  await orientar(ibge, [r].concat(rows));
  const m1 = x => Math.round(x * 10) / 10, daqui = x => String(x.camada_id) === String(r.camada_id) || (minha && x.v_chave === minha.versao);
  const viz = I.escolherVizinhas(rows.filter(daqui).map(x => ({ linha: x, dist: Number(x.dist), lon: Number(x.lon), lat: Number(x.lat) })), { lon, lat, direcao: r.direcao_graus == null ? null : Number(r.direcao_graus), aerea: r.camada_tipo === 'aerea', altura: r._altura });
  const out = { raio_m: raio, vizinhas: viz.map(x => ({ imagem: imagemSaida(x.linha, comEmail), distancia_m: m1(x.dist), azimute_graus: m1(x.azimute) % 360, yaw: x.yaw, pitch: m1(x.pitch) })), versoes: [] };
  if (!minha) return out;
  const vs = (await db.query(`SELECT DISTINCT ON (lower(v.versao)) v.versao, lower(v.versao) AS chave, to_char(v.data_ref, 'YYYY-MM-DD') AS data_ref FROM i360_versoes v JOIN i360_camadas c ON c.id = v.camada_id
      WHERE v.cod_ibge = $1 AND lower(v.conjunto) = $2 AND c.excluido_em IS NULL AND c.acesso = ANY($3::text[]) ORDER BY lower(v.versao), v.data_ref DESC NULLS LAST`, [ibge, minha.conjunto, acessos])).rows;
  out.versoes = vs.map(x => { const atual = x.chave === minha.versao, p = atual ? null : rows.find(y => y.v_chave === x.chave); return { versao: x.versao, data_ref: x.data_ref, atual, imagem: p ? imagemSaida(p, comEmail) : null, distancia_m: p ? m1(Number(p.dist)) : null }; })
    .sort((a, b) => String(b.data_ref || '').localeCompare(String(a.data_ref || '')) || b.versao.localeCompare(a.versao, 'pt-BR', { numeric: true }));
  return out;
}
async function link(req, res, r) {
  const baixar = req.query.baixar === '1';
  const l = await A.assinar(r.caminho, baixar ? r.nome : null, ARM);
  if (baixar && req.usuario) { try { require('./acessos').registrar(req.usuario, 'exportacao', 'imagem 360 ' + r.id + ': ' + r.nome, req); } catch (_) {} }
  res.set('Cache-Control', 'no-store').json({ url: l.url, expira_em_s: l.expira_em_s, nome: r.nome, tipo: r.tipo });
}

/* ── rotas com login ───────────────────────────────────────────────────── */
router.get('/:ibge/config', exigirLogin, rota(async (req, res, ibge) => {
  const n = await membro(req, ibge);
  res.set('Cache-Control', 'no-store').json({ admin: n.admin, gravar: n.gravar, restrito: n.restrito, acessos: I.ACESSOS, tipos: I.TIPOS_CAMADA, raio_padrao: I.RAIO_PADRAO,
    raio_max: I.RAIO_MAX, tamanho_max: I.TAMANHO_MAX, largura_min: I.LARGURA_MIN, largura_max: I.LARGURA_MAX, max_por_camada: I.MAX_POR_CAMADA });
}));

router.get('/:ibge/camadas', exigirLogin, rota(async (req, res, ibge) => {
  const n = await membro(req, ibge);
  res.set('Cache-Control', 'no-store').json({ itens: (await listarCamadas(ibge, acessosDe(n))).map(r => camadaSaida(r, n.gravar)) });
}));

router.post('/:ibge/camadas', exigirLogin, rota(async (req, res, ibge) => {
  await exigirGravar(req, ibge);
  const c = I.conferirCamada(req.body);
  const { rows } = await db.query(`INSERT INTO i360_camadas AS c (cod_ibge, nome, tipo, acesso, raio_busca_m, descricao, criado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS_CAMADA}`,
    [ibge, c.nome, c.tipo, c.acesso, c.raio_busca_m, c.descricao, quem(req)]);
  res.status(201).json({ ok: true, camada: camadaSaida(Object.assign(rows[0], { n_imagens: 0 }), true) });
}));

router.put('/:ibge/camada/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const atual = await camadaDe(ibge, id, acessosDe(n));
  const c = I.conferirCamada(req.body, true), campos = Object.keys(c);
  if (!campos.length) return res.json({ ok: true, nada: true, camada: camadaSaida(atual, true) });
  const sets = campos.map((k, i) => k + ' = $' + (i + 3));
  const { rows } = await db.query(`UPDATE i360_camadas c SET ${sets.join(', ')}, atualizado_por_email = $${campos.length + 3}, atualizado_em = now()
                                    WHERE c.cod_ibge = $1 AND c.id = $2 AND c.excluido_em IS NULL RETURNING ${COLS_CAMADA}`, [ibge, id, ...campos.map(k => c[k]), quem(req)]);
  if (!rows[0]) throw erroHttp(404, 'camada de imagens 360° não encontrada');
  res.json({ ok: true, camada: camadaSaida(rows[0], true) });
}));

router.put('/:ibge/camada/:id/versao', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge); await camadaDe(ibge, id, acessosDe(n));
  const v = I.conferirVersao(req.body);
  if (!v) await db.query('DELETE FROM i360_versoes WHERE cod_ibge = $1 AND camada_id = $2', [ibge, id]);
  else await db.query(`INSERT INTO i360_versoes (camada_id, cod_ibge, conjunto, versao, data_ref, atualizado_por_email) VALUES ($1, $2, $3, $4, $5::date, $6)
    ON CONFLICT (camada_id) DO UPDATE SET conjunto = excluded.conjunto, versao = excluded.versao, data_ref = excluded.data_ref, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [id, ibge, v.conjunto, v.versao, v.data_ref, quem(req)]);
  res.json({ ok: true, versao: v });
}));

router.delete('/:ibge/camada/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const motivo = I.txt(req.body && req.body.motivo, 500) || '';
  if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da exclusão (pelo menos 5 caracteres)');
  await camadaDe(ibge, id, acessosDe(n));
  const { rows } = await db.query(`SELECT id, caminho FROM i360_imagens WHERE camada_id = $1 AND excluido_em IS NULL ORDER BY id`, [id]);
  let apagadas = 0;
  for (let k = 0; k < rows.length; k += 500) {           // primeiro os arquivos, em lotes; cada lote apagado é marcado logo em seguida
    const lote = rows.slice(k, k + 500);
    await A.remover(lote.map(r => r.caminho), ARM);
    await db.query(`UPDATE i360_imagens SET excluido_em = now(), excluido_por_email = $2, excluido_motivo = $3 WHERE id = ANY($1::bigint[]) AND excluido_em IS NULL`,
      [lote.map(r => Number(r.id)), quem(req), 'camada excluída: ' + motivo]);
    apagadas += lote.length;
  }
  await db.query(`UPDATE i360_camadas SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id, quem(req), motivo]);
  res.json({ ok: true, imagens_excluidas: apagadas });
}));

router.get('/:ibge/camada/:id/imagens', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await membro(req, ibge);
  await camadaDe(ibge, id, acessosDe(n));
  res.set('Cache-Control', 'no-store').json(await listarImagens(ibge, id, bboxDe(req.query.bbox), n.gravar));
}));

/* o corpo (até 30 MB) só é lido depois de conferida a permissão */
const upload = envio({ files: 1, fileSize: I.TAMANHO_MAX, fields: 8, fieldSize: 2000 });
const receber = (req, res, next) => upload.single('arquivo')(req, res, err => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'o arquivo passa do limite de ' + Math.round(I.TAMANHO_MAX / 1048576) + ' MB' });
  res.status(400).json({ erro: 'envio inválido: mande um arquivo no campo "arquivo"' });
});
router.post('/:ibge/camada/:id/imagens', PERM.exigirPermissao('imagens360_gravar'), receber, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const cam = await camadaDe(ibge, id, acessosDe(n));
  const b = req.body || {}, f = req.file;
  if (!f || !f.buffer || !f.buffer.length) throw erroHttp(400, 'nenhum arquivo recebido');
  const qt = (await db.query(`SELECT count(*)::int AS n FROM i360_imagens WHERE camada_id = $1 AND excluido_em IS NULL`, [id])).rows[0].n;
  if (qt >= I.MAX_POR_CAMADA) throw erroHttp(409, 'limite de ' + I.MAX_POR_CAMADA + ' imagens atingido nesta camada');
  const m = I.metadados(f.buffer);
  if (!m.tipo) throw erroHttp(415, 'tipo de arquivo não aceito: envie JPEG, PNG ou WebP');
  const recorte = I.conferirPanorama(m);
  const pd = I.posicaoEDirecao(m, { lon: b.lon, lat: b.lat, direcao: b.direcao });
  if (!pd.posicao) throw erroHttp(422, 'o arquivo não traz a posição (GPS): marque o local da foto no mapa', { dados: { sem_posicao: true } });
  const nomeBruto = A.nomeDoEnvio(f.originalname);
  const nome = I.txt(b.nome, 120) ? A.nomeLimpo(b.nome, m.tipo) : A.nomeLimpo(nomeBruto, m.tipo);
  const descricao = I.txt(b.descricao, 300);
  const caminho = ibge + '/' + id + '/' + crypto.randomUUID() + '.' + I.EXT_DO_TIPO[m.tipo];
  await A.enviar(caminho, f.buffer, m.tipo, ARM);
  try {
    const { rows } = await db.query(
      `INSERT INTO i360_imagens AS i (camada_id, cod_ibge, nome, descricao, caminho, tipo, tamanho, largura, altura, geom, altitude_m, direcao_graus, direcao_origem, posicao_origem,
                                   capturada_em, haov, vaov, voffset, enviado_por_id, enviado_por_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, extensions.ST_SetSRID(extensions.ST_MakePoint($10::float8, $11::float8), 4326), $12, $13, $14, $15, $16::timestamp, $17, $18, $19, $20, $21)
       RETURNING ${COLS_IMAGEM}`,
      [id, ibge, nome, descricao, caminho, m.tipo, f.buffer.length, m.largura, m.altura, pd.posicao.lon, pd.posicao.lat, m.altitude == null ? null : Math.round(m.altitude * 100) / 100,
       pd.direcao, pd.direcao_origem, pd.posicao_origem, m.data, recorte && recorte.haov, recorte && recorte.vaov, recorte && recorte.voffset, req.usuario.id == null ? null : String(req.usuario.id), quem(req)]);
    res.status(201).json({ ok: true, imagem: imagemSaida(rows[0], true), camada: { id: Number(cam.id), nome: cam.nome } });
  } catch (e) {
    try { await A.remover([caminho], ARM); } catch (_) { console.error('[imagens360] arquivo sem registro ficou no armazenamento: ' + caminho); }
    throw e;
  }
}));

router.get('/:ibge/imagem/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await membro(req, ibge);
  res.set('Cache-Control', 'no-store').json({ imagem: imagemSaida((await orientar(ibge, [await imagemDe(ibge, id, acessosDe(n))]))[0], n.gravar) });
}));

router.put('/:ibge/imagem/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const atual = await imagemDe(ibge, id, acessosDe(n));
  const b = req.body || {}, sets = [], p = [ibge, id];
  const add = (sql, ...v) => { const base = p.length; p.push(...v); sets.push(sql.replace(/\$(\d)/g, (_, k) => '$' + (base + Number(k)))); };
  if ('nome' in b) { const nm = I.txt(b.nome, 120); if (!nm) throw erroHttp(400, 'informe o nome da imagem'); add('nome = $1', A.nomeLimpo(nm, atual.tipo)); }
  if ('descricao' in b) add('descricao = $1', I.txt(b.descricao, 300));
  if ('direcao' in b) { const d = I.conferirDirecao(b.direcao); add('direcao_graus = $1, direcao_origem = $2', d, d == null ? null : 'manual'); }
  if ('lon' in b || 'lat' in b) {
    const pos = I.conferirPosicao(b.lon, b.lat); if (!pos) throw erroHttp(400, 'informe a longitude e a latitude juntas, em graus decimais');
    add(`geom = extensions.ST_SetSRID(extensions.ST_MakePoint($1::float8, $2::float8), 4326), posicao_origem = 'manual'`, pos.lon, pos.lat);
  }
  if (!sets.length) return res.json({ ok: true, nada: true, imagem: imagemSaida(atual, true) });
  p.push(quem(req));
  const { rows } = await db.query(`UPDATE i360_imagens i SET ${sets.join(', ')}, atualizado_por_email = $${p.length}, atualizado_em = now()
                                    WHERE i.cod_ibge = $1 AND i.id = $2 AND i.excluido_em IS NULL RETURNING ${COLS_IMAGEM}`, p);
  if (!rows[0]) throw erroHttp(404, 'imagem 360° não encontrada');
  res.json({ ok: true, imagem: imagemSaida(rows[0], true) });
}));

router.delete('/:ibge/imagem/:id', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge);
  const motivo = I.txt(req.body && req.body.motivo, 500) || '';
  if (motivo.length < 5) throw erroHttp(400, 'informe o motivo da exclusão (pelo menos 5 caracteres)');
  const r = await imagemDe(ibge, id, acessosDe(n));
  await A.remover([r.caminho], ARM);                         // primeiro o arquivo: se falhar, o registro continua valendo
  await db.query(`UPDATE i360_imagens SET excluido_em = now(), excluido_por_email = $3, excluido_motivo = $4 WHERE cod_ibge = $1 AND id = $2 AND excluido_em IS NULL`, [ibge, id, quem(req), motivo]);
  res.json({ ok: true });
}));

router.get('/:ibge/imagem/:id/link', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await membro(req, ibge);
  await link(req, res, await imagemDe(ibge, id, acessosDe(n)));
}));

router.get('/:ibge/imagem/:id/vizinhas', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await membro(req, ibge);
  res.set('Cache-Control', 'no-store').json(await vizinhas(ibge, id, acessosDe(n), n.gravar));
}));

router.get('/:ibge/melhor', exigirLogin, rota(async (req, res, ibge) => {
  const n = await membro(req, ibge);
  res.set('Cache-Control', 'no-store').json(await melhor(ibge, req.query, acessosDe(n), n.gravar));
}));

/* ── configuração da camada e a foto de uma feição (F082) ─────────────── */
const semTabela = async () => { if (!(await temConfig())) throw erroHttp(503, 'a configuração das imagens 360° ainda não foi habilitada neste ambiente'); };
const configDe = async (ibge, id) => (await db.query('SELECT vetorial_id, campo_imagem, campo_direcao, campo_inclinacao, campo_rotacao, correcao_graus::float8 AS correcao_graus, altura_m::float8 AS altura_m, atualizado_por_email, atualizado_em FROM i360_config WHERE cod_ibge = $1 AND camada_id = $2', [ibge, id])).rows[0] || null;
router.get('/:ibge/camada/:id/config', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge); await camadaDe(ibge, id, acessosDe(n)); await semTabela();
  const c = await configDe(ibge, id), mun = await camadasMun(req, ibge); if (c && c.vetorial_id) c.vetorial_id = Number(c.vetorial_id);
  let ligadas = null; if (c && c.vetorial_id) ligadas = (await db.query(`SELECT count(DISTINCT i.id)::int AS n FROM i360_imagens i JOIN cam_feicoes f ON f.camada_id = $2 AND ${I.NOME_SQL('f.propriedades ->> $3')} = ${I.NOME_SQL('i.nome')} WHERE i.camada_id = $1 AND i.excluido_em IS NULL`, [id, c.vetorial_id, c.campo_imagem])).rows[0].n;
  res.set('Cache-Control', 'no-store').json({ config: c, ligadas, camadas: [...mun.values()].map(x => ({ id: Number(x.id), nome: x.nome, campos: x.campos || [] })) });
}));
router.put('/:ibge/camada/:id/config', exigirLogin, rota(async (req, res, ibge, id) => {
  const n = await exigirGravar(req, ibge), b = req.body || {}; await camadaDe(ibge, id, acessosDe(n)); await semTabela();
  let campos = null; if (b.vetorial_id != null && b.vetorial_id !== '') { const v = (await camadasMun(req, ibge)).get('mun:' + b.vetorial_id); if (!v) throw erroHttp(400, 'a camada escolhida não existe neste município'); campos = v.campos || []; }
  const c = I.conferirConfig(b, campos);
  await db.query(`INSERT INTO i360_config (camada_id, cod_ibge, vetorial_id, campo_imagem, campo_direcao, campo_inclinacao, campo_rotacao, correcao_graus, altura_m, atualizado_por_email) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (camada_id) DO UPDATE SET vetorial_id = excluded.vetorial_id, campo_imagem = excluded.campo_imagem, campo_direcao = excluded.campo_direcao, campo_inclinacao = excluded.campo_inclinacao, campo_rotacao = excluded.campo_rotacao,
      correcao_graus = excluded.correcao_graus, altura_m = excluded.altura_m, atualizado_por_email = excluded.atualizado_por_email, atualizado_em = now()`, [id, ibge, c.vetorial_id, c.campo_imagem, c.campo_direcao, c.campo_inclinacao, c.campo_rotacao, c.correcao_graus, c.altura_m, quem(req)]);
  res.json({ ok: true, config: c });
}));
router.get('/:ibge/da-feicao', exigirLogin, rota(async (req, res, ibge) => {
  const n = await membro(req, ibge), cam = idDe(req.query.camada), fe = idDe(req.query.feicao); if (cam == null || fe == null) throw erroHttp(400, 'informe a camada e a feição');
  if (!(await temConfig()) || !(await camadasMun(req, ibge)).has('mun:' + cam)) return res.json({ ligada: false, imagem: null });
  const g = (await db.query(`SELECT g.camada_id, g.campo_imagem FROM i360_config g JOIN i360_camadas c ON c.id = g.camada_id WHERE g.cod_ibge = $1 AND g.vetorial_id = $2 AND c.excluido_em IS NULL AND c.acesso = ANY($3::text[]) ORDER BY g.camada_id`, [ibge, cam, acessosDe(n)])).rows;
  let imagem = null;
  for (const x of g) {
    const r = (await db.query(`SELECT i.id FROM cam_feicoes f JOIN i360_imagens i ON i.camada_id = $3 AND i.excluido_em IS NULL AND ${I.NOME_SQL('i.nome')} = ${I.NOME_SQL('f.propriedades ->> $4')} WHERE f.cod_ibge = $1 AND f.camada_id = $2 AND f.id = $5 ORDER BY i.capturada_em DESC NULLS LAST, i.id DESC LIMIT 1`, [ibge, cam, x.camada_id, x.campo_imagem, fe])).rows[0];
    if (r) { imagem = imagemSaida((await orientar(ibge, [await imagemDe(ibge, r.id, acessosDe(n))]))[0], n.gravar); break; }
  }
  res.set('Cache-Control', 'no-store').json({ ligada: g.length > 0, imagem });
}));

/* ── rotas públicas: só as camadas de acesso "público", com a consulta pública aberta e o aceite dos termos ── */
const PUB = ['publico'];
const limite = (req, tipo, k) => require('./solicitacoes').h.limite(req, 'imagens360-' + tipo, k);
publico.get('/:ibge/imagens360/camadas', T.exigirAceite, rota(async (req, res, ibge) => {
  limite(req, 'camadas', 300);
  res.set('Cache-Control', 'no-store').json({ itens: (await listarCamadas(ibge, PUB)).map(r => camadaSaida(r, false)) });
}));
publico.get('/:ibge/imagens360/camada/:id/imagens', T.exigirAceite, rota(async (req, res, ibge, id) => {
  limite(req, 'imagens', 600);
  await camadaDe(ibge, id, PUB);
  res.set('Cache-Control', 'no-store').json(await listarImagens(ibge, id, bboxDe(req.query.bbox), false));
}));
publico.get('/:ibge/imagens360/melhor', T.exigirAceite, rota(async (req, res, ibge) => {
  limite(req, 'melhor', 600);
  res.set('Cache-Control', 'no-store').json(await melhor(ibge, req.query, PUB, false));
}));
publico.get('/:ibge/imagens360/imagem/:id/vizinhas', T.exigirAceite, rota(async (req, res, ibge, id) => {
  limite(req, 'vizinhas', 600);
  res.set('Cache-Control', 'no-store').json(await vizinhas(ibge, id, PUB, false));
}));
publico.get('/:ibge/imagens360/imagem/:id/link', T.exigirAceite, rota(async (req, res, ibge, id) => {
  limite(req, 'link', 600);
  await link(req, res, await imagemDe(ibge, id, PUB));
}));

module.exports = router;
module.exports.publico = publico;

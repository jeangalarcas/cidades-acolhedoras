/**
 * SGA — Blocos vetoriais (tiles MVT/PBF) das camadas do monitoramento que vêm do banco (F005; Luiziana nº 7,
 * Treze de Maio nº 18): escoamento (hidrografia BHO/ANA), bacias, mancha oficial de uma cota e mancha simulada (HAND).
 *
 * Mesmo formato e mesma grade dos blocos do cadastro (ver tilesVetoriais.js): Mapbox Vector Tile 2.1, gerado no PostGIS
 * por ST_AsMVTGeom e ST_AsMVT, extent 4096, margem 64, grade XYZ em EPSG:3857. As geometrias dessas tabelas estão em
 * WGS 84 (EPSG:4326). São dados públicos de fontes oficiais (ANA, SGB/CPRM, IPH-UFRGS), os mesmos que o painel já lê
 * sem login em GeoJSON: os blocos também saem sem login.
 *
 * Cada camada devolve as mesmas feições e os mesmos campos da leitura em GeoJSON que ela acompanha:
 *   escoamento → função hidrografia_geojson (trechos com Strahler 2 ou mais; o painel nunca pede o nível 1);
 *   bacias     → GET /api/bacias/geojson (codigo, nome, regiao), mais `ordem`, a posição da bacia naquela lista;
 *   mancha     → função mancha_para_cota (a mancha da estação na cota mapeada pedida);
 *   simulada   → função mancha_simulada (as áreas da região na profundidade pedida, unidas).
 */
const TV = require('./tilesVetoriais');

const E = 'extensions';
const NO_BLOCO = `${E}.ST_AsMVTGeom(${E}.ST_Transform(t.geom, 3857), e.env::${E}.box2d, ${TV.EXTENT}, ${TV.BUFFER}, true) AS geom`;

/** nome da camada no bloco → { parametros: nomes na rota, conferir(valor) → valor do SQL ou undefined, sql } ; $1..$5 = retângulo e margem */
const CAMADAS = {
  escoamento: {
    parametros: [],
    consulta: `SELECT t.cotrecho AS id, t.cotrecho::text AS cotrecho, t.norio, t.nustrahler::int AS strahler, t.nuordemcda::int AS ordem,
                      t.comp_km::float8 AS comp_km, t.nutrjus::text AS nutrjus, ${NO_BLOCO}
                 FROM public.hidrografia_trechos t, e, c
                WHERE t.nustrahler >= 2 AND t.geom OPERATOR(${E}.&&) c.caixa`,
  },
  bacias: {
    parametros: [],
    // a posição (ordem) é contada antes do recorte, na ordem em que a tabela é lida: a mesma de /api/bacias/geojson
    consulta: `SELECT t.ordem AS id, t.codigo, t.nome, t.regiao, (t.ordem - 1)::int AS ordem, ${NO_BLOCO}
                 FROM (SELECT b.codigo, b.nome, b.regiao, b.geom, row_number() OVER () AS ordem FROM public.bacias_rs b OFFSET 0) t, e, c
                WHERE t.geom OPERATOR(${E}.&&) c.caixa`,
  },
  mancha: {
    parametros: ['estacao', 'cota'],
    consulta: `SELECT t.id, t.cod_estacao, t.cota_cm::int AS cota_cm, t.municipio, t.fonte, ${NO_BLOCO}
                 FROM public.manchas_inundacao t, e, c
                WHERE t.cod_estacao = $6 AND t.cota_cm = $7 AND t.geom OPERATOR(${E}.&&) c.caixa`,
  },
  simulada: {
    parametros: ['regiao', 'dh'],
    // unidas como na função mancha_simulada, para as áreas que se sobrepõem não escurecerem o preenchimento
    consulta: `SELECT 1::bigint AS id, max(u.regiao) AS regiao, max(u.dh_m)::int AS dh_m, max(u.fonte) AS fonte,
                      ${E}.ST_AsMVTGeom(${E}.ST_Transform(${E}.ST_Union(u.geom), 3857), (SELECT env FROM e)::${E}.box2d, ${TV.EXTENT}, ${TV.BUFFER}, true) AS geom
                 FROM public.manchas_simuladas u, c
                WHERE u.regiao = $6 AND u.dh_m = $7 AND u.geom OPERATOR(${E}.&&) c.caixa
               HAVING count(*) > 0`,
  },
};

const erro = m => Object.assign(new Error(m), { status: 400 });
const inteiro = (s, min, max) => { if (!/^-?\d{1,7}$/.test(String(s))) return NaN; const n = parseInt(s, 10); return n >= min && n <= max ? n : NaN; };

/** confere os valores que identificam a mancha; devolve a lista para o SQL ou lança { status: 400 } */
function identificar(camada, p) {
  if (camada === 'mancha') {
    if (!/^[0-9A-Za-z_-]{1,20}$/.test(String(p.estacao || ''))) throw erro('estação inválida');
    const cota = inteiro(p.cota, -2000, 5000);
    if (Number.isNaN(cota)) throw erro('cota inválida (em centímetros, de -2000 a 5000)');
    return [String(p.estacao), cota];
  }
  if (camada === 'simulada') {
    if (!/^[0-9A-Za-z_-]{1,40}$/.test(String(p.regiao || ''))) throw erro('região inválida');
    const dh = inteiro(p.dh, 0, 100);
    if (Number.isNaN(dh)) throw erro('profundidade inválida (em metros, de 0 a 100)');
    return [String(p.regiao), dh];
  }
  return [];
}

/** confere z/x/y; devolve { z, x, y } ou lança { status: 400 } */
function conferirBloco(p) {
  const z = inteiro(p.z, 0, TV.ZMAX), x = inteiro(p.x, 0, 1e7 - 1), y = inteiro(p.y, 0, 1e7 - 1);
  if (Number.isNaN(z)) throw erro('zoom inválido (0 a ' + TV.ZMAX + ')');
  const lado = Math.pow(2, z);
  if (!(x >= 0 && x < lado && y >= 0 && y < lado)) throw erro('bloco fora da grade do zoom ' + z + ' (x e y de 0 a ' + (lado - 1) + ')');
  return { z, x, y };
}

/** consulta que devolve o bloco (bytea) da camada; $1..$4 = retângulo em EPSG:3857, $5 = margem em metros, $6 e $7 = identificação */
function sql(camada) {
  const def = CAMADAS[camada];
  if (!def) throw erro('camada desconhecida');
  // a caixa de busca é o retângulo com a margem, cortado nos limites da grade (acima de ~85° de latitude não há Web Mercator) e levado a 4326
  return `WITH e AS (SELECT ${E}.ST_MakeEnvelope($1, $2, $3, $4, 3857) AS env),
               c AS (SELECT ${E}.ST_Transform(${E}.ST_Intersection(${E}.ST_Expand(e.env, $5),
                            ${E}.ST_MakeEnvelope(-${TV.LIMITE}, -${TV.LIMITE}, ${TV.LIMITE}, ${TV.LIMITE}, 3857)), 4326) AS caixa FROM e)
          SELECT ${E}.ST_AsMVT(q.*, '${camada}', ${TV.EXTENT}, 'geom', 'id') AS mvt
            FROM (${def.consulta}) q WHERE q.geom IS NOT NULL`;
}

function valores(z, x, y, ident) {
  const b = TV.envelope(z, x, y);
  return [b[0], b[1], b[2], b[3], (b[2] - b[0]) * TV.BUFFER / TV.EXTENT].concat(ident || []);
}

/* ── dados da mancha sem a geometria: o que as funções mancha_para_cota e mancha_simulada dizem, mais a caixa (oeste, sul, leste, norte) ── */

const SQL_MANCHA = `
  WITH faixa AS (SELECT min(m.cota_cm) AS cmin, max(m.cota_cm) AS cmax FROM public.manchas_inundacao m WHERE m.cod_estacao = $1),
       sel AS (SELECT m.* FROM public.manchas_inundacao m WHERE m.cod_estacao = $1 AND m.cota_cm <= $2 ORDER BY m.cota_cm DESC LIMIT 1)
  SELECT f.cmin, f.cmax, s.id, s.municipio, s.cod_estacao, s.cota_cm, s.fonte,
         round((${E}.ST_Area(s.geom::${E}.geography) / 1e6)::numeric, 2)::float8 AS area_km2,
         ${E}.ST_XMin(s.geom) AS o, ${E}.ST_YMin(s.geom) AS s_, ${E}.ST_XMax(s.geom) AS l, ${E}.ST_YMax(s.geom) AS n
    FROM faixa f LEFT JOIN sel s ON true`;

function dadosMancha(linha, cota) {
  if (!linha || linha.cmin == null) return { disponivel: false, motivo: 'estação sem manchas mapeadas' };
  const faixa = [Number(linha.cmin), Number(linha.cmax)];
  if (linha.id == null) return { disponivel: false, motivo: 'cota ' + cota + ' cm abaixo da menor mancha mapeada (' + faixa[0] + ' cm)', faixa_mapeada_cm: faixa };
  return {
    disponivel: true, municipio: linha.municipio, cod_estacao: linha.cod_estacao, cota_solicitada_cm: cota, cota_mancha_cm: Number(linha.cota_cm),
    acima_da_faixa_mapeada: cota > faixa[1], faixa_mapeada_cm: faixa, fonte: linha.fonte, area_km2: Number(linha.area_km2),
    caixa: [linha.o, linha.s_, linha.l, linha.n].map(Number),
  };
}

const SQL_SIMULADA = `
  SELECT count(*)::int AS n, max(regiao) AS regiao, max(dh_m)::int AS dh_m, max(fonte) AS fonte,
         round((${E}.ST_Area(${E}.ST_Union(geom)::${E}.geography) / 1e6)::numeric, 1)::float8 AS area_km2,
         ${E}.ST_XMin(${E}.ST_Extent(geom)) AS o, ${E}.ST_YMin(${E}.ST_Extent(geom)) AS s_, ${E}.ST_XMax(${E}.ST_Extent(geom)) AS l, ${E}.ST_YMax(${E}.ST_Extent(geom)) AS n_
    FROM public.manchas_simuladas WHERE regiao = $1 AND dh_m = $2`;

const AVISO_SIMULADA = 'SIMULAÇÃO aproximada (HAND 30m). Não considera diques e bombas. Não substitui mancha oficial.';

function dadosSimulada(linha) {
  if (!linha || !Number(linha.n)) return { disponivel: false, motivo: 'região/profundidade sem simulação' };
  return { disponivel: true, simulacao: true, regiao: linha.regiao, dh_m: Number(linha.dh_m), fonte: linha.fonte, aviso: AVISO_SIMULADA,
    area_km2: Number(linha.area_km2), caixa: [linha.o, linha.s_, linha.l, linha.n_].map(Number) };
}

module.exports = { CAMADAS, identificar, conferirBloco, sql, valores, SQL_MANCHA, dadosMancha, SQL_SIMULADA, dadosSimulada, AVISO_SIMULADA };

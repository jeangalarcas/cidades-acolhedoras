/**
 * SGA — Blocos vetoriais (tiles MVT/PBF) das camadas do cadastro (F005; Luiziana nº 7, Treze de Maio nº 18).
 *
 * Formato: Mapbox Vector Tile 2.1 (github.com/mapbox/vector-tile-spec), gerado no PostGIS por ST_AsMVTGeom e ST_AsMVT
 * (desde o PostGIS 2.4; o identificador da feição, desde o 3.0). Várias camadas no mesmo bloco: as saídas do ST_AsMVT
 * de cada uma são concatenadas (no protobuf, mensagens concatenadas se juntam e as camadas, campo repetido, se somam).
 *
 * Grade XYZ em Web Mercator (EPSG:3857): limites ±20037508.342789 m, origem no canto superior esquerdo e y para baixo —
 * a mesma do ST_TileEnvelope (PostGIS 3.0). O retângulo é calculado aqui, para não depender da versão do banco.
 * Cada camada só entra a partir do seu zoom mínimo (ZMIN): abaixo dele o bloco ficaria grande demais.
 */
const LIMITE = 20037508.342789;
const EXTENT = 4096;        // tamanho do bloco nas coordenadas do MVT (padrão da especificação e do PostGIS)
const BUFFER = 64;          // margem em volta do bloco, nas mesmas unidades: linhas e contornos não se cortam na borda
const ZMAX = 22;
const ZMIN = { lotes: 13, quadras: 12, logradouros: 12, edificacoes: 15, zonas: 10, bairros: 8, distritos: 8, setores: 8, loteamentos: 10, secoes: 14 };
const ORDEM = ['zonas', 'bairros', 'distritos', 'setores', 'loteamentos', 'quadras', 'lotes', 'edificacoes', 'secoes', 'logradouros'];

/** retângulo do bloco z/x/y em EPSG:3857: [oeste, sul, leste, norte] */
function envelope(z, x, y) {
  const t = 2 * LIMITE / Math.pow(2, z), oeste = -LIMITE + x * t, norte = LIMITE - y * t;
  return [oeste, norte - t, oeste + t, norte];
}

/** confere z/x/y e a lista de camadas; devolve { z, x, y, camadas } ou lança { status, message } */
function conferir(params, query, CAMADAS) {
  const erro = m => Object.assign(new Error(m), { status: 400 });
  const n = s => /^\d{1,8}$/.test(String(s)) ? parseInt(s, 10) : NaN;
  const z = n(params.z), x = n(params.x), y = n(params.y);
  if (!(z >= 0 && z <= ZMAX)) throw erro('zoom inválido (0 a ' + ZMAX + ')');
  const lado = Math.pow(2, z);
  if (!(x >= 0 && x < lado && y >= 0 && y < lado)) throw erro('bloco fora da grade do zoom ' + z + ' (x e y de 0 a ' + (lado - 1) + ')');
  const pedidas = String(query.camadas || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!pedidas.length) throw erro('informe as camadas (ex.: camadas=lotes,quadras)');
  if (pedidas.length > ORDEM.length) throw erro('camadas demais');
  for (const c of pedidas) if (!CAMADAS[c] || ZMIN[c] == null) throw erro('camada desconhecida: ' + String(c).slice(0, 40));
  if (new Set(pedidas).size !== pedidas.length) throw erro('camada repetida');
  const camadas = ORDEM.filter(c => pedidas.includes(c));          // ordem fixa: o bloco sai igual para o mesmo pedido
  return { z, x, y, camadas };
}

/** camadas que entram neste zoom e as que ficam de fora por ele */
function noZoom(camadas, z) {
  return { dentro: camadas.filter(c => z >= ZMIN[c]), fora: camadas.filter(c => z < ZMIN[c]) };
}

/** consulta única que devolve o bloco (bytea) com as camadas pedidas; $1 = ibge, $2..$5 = retângulo, $6 = margem em metros */
function sql(camadas, CAMADAS) {
  const partes = camadas.map(c => {
    const def = CAMADAS[c];
    const cols = def.campos.map(k => `t.${k}::text AS ${k}`).join(', ');
    return `(SELECT coalesce(extensions.ST_AsMVT(q.*, '${c}', ${EXTENT}, 'geom', 'id'), ''::bytea) FROM (
        SELECT t.id, ${cols},
               extensions.ST_AsMVTGeom(extensions.ST_Transform(t.geom, 3857), e.env::extensions.box2d, ${EXTENT}, ${BUFFER}, true) AS geom
          FROM ${def.tabela} t, e, c
         WHERE t.cod_ibge = $1 AND t.geom OPERATOR(extensions.&&) c.caixa) q
      WHERE q.geom IS NOT NULL)`;
  });
  return `WITH e AS (SELECT extensions.ST_MakeEnvelope($2, $3, $4, $5, 3857) AS env),
               c AS (SELECT extensions.ST_Transform(extensions.ST_Expand(e.env, $6), 4674) AS caixa FROM e)
          SELECT ${partes.join(' || ')} AS mvt`;
}

function valores(ibge, z, x, y) {
  const b = envelope(z, x, y);
  return [ibge, b[0], b[1], b[2], b[3], (b[2] - b[0]) * BUFFER / EXTENT];
}

/* O banco gera MVT? (o PostGIS precisa ter sido compilado com protobuf-c). Confirmado uma vez, vale para sempre;
   enquanto não, confere de novo a cada minuto. A consulta usa a mesma forma da rota (5 argumentos do ST_AsMVT), com um
   quadrado grande o bastante para não sumir no arredondamento para a grade do bloco. */
const _disp = { sim: false, ate: 0 };
async function disponivel(db) {
  if (_disp.sim || _disp.ate > Date.now()) return _disp.sim;
  try {
    const r = await db.query(`SELECT length(extensions.ST_AsMVT(q.*, 'teste', ${EXTENT}, 'geom', 'id')) AS n FROM (
        SELECT 1::bigint AS id, 'x'::text AS nome,
               extensions.ST_AsMVTGeom(extensions.ST_MakeEnvelope(0, 0, 10000000, 10000000, 3857),
                                       extensions.ST_MakeEnvelope(0, 0, ${LIMITE}, ${LIMITE}, 3857)::extensions.box2d, ${EXTENT}, ${BUFFER}, true) AS geom) q`);
    _disp.sim = !!(r && r.rows && r.rows[0] && Number(r.rows[0].n) > 0);
  } catch (_) { _disp.sim = false; }
  _disp.ate = Date.now() + 60000;
  return _disp.sim;
}

module.exports = { LIMITE, EXTENT, BUFFER, ZMAX, ZMIN, ORDEM, envelope, conferir, noZoom, sql, valores, disponivel,
  _reiniciar: () => { _disp.sim = false; _disp.ate = 0; } };

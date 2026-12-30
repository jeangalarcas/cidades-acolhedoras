# Blocos vetoriais (tiles MVT/PBF)

O mapa do SGA desenha camadas vetoriais por blocos no padrão **Mapbox Vector Tile 2.1**, entregues em **PBF**, na grade XYZ em Web Mercator (EPSG:3857). Especificação: https://github.com/mapbox/vector-tile-spec

O navegador lê os blocos com um leitor próprio (`public/src/services/tilesVetoriais.js`) e os desenha numa camada de grade do Leaflet. Só os blocos da área do mapa são baixados.

## Onde cada camada é gerada

| Camadas | De onde vêm os blocos | Endereço |
|---|---|---|
| Cadastro: lotes, quadras, eixos, edificações, zoneamento, bairros, distritos, setores, loteamentos e seções | Gerados na hora pelo PostGIS (`ST_AsMVTGeom` e `ST_AsMVT`), com login | `/api/cadastro/<código IBGE>/tiles/{z}/{x}/{y}.pbf?camadas=...` |
| IBGE: limite do RS, municípios, bairros, rios e massas d'água (BC250) | Arquivos gravados no repositório, gerados dos GeoJSON de `public/data/geo/` | `/data/tiles/{camada}/{z}/{x}/{y}.pbf` |
| Zonas de risco (círculo por município, protótipo com valores sintéticos) | Arquivos gravados, gerados de `public/src/assets/data/municipios_rs.json` | `/data/tiles/risco/{z}/{x}/{y}.pbf` |

No mapa, as camadas do IBGE e as Zonas de risco usam os blocos por padrão. O botão "🧩 Blocos vetoriais (MVT)" da barra IBGE volta ao GeoJSON inteiro, e a escolha fica guardada no navegador. No cadastro, o botão de mesmo nome na barra Cadastro liga os blocos; o modo normal (GeoJSON da área do mapa) segue como padrão ali.

## Blocos gravados das camadas oficiais

- Gerador: `node scripts/gerar-tiles-oficiais.mjs` (ou `npm run tiles-oficiais`, na raiz). Conferência sem gravar: `npm run tiles-oficiais:conferir`. Usa `geojson-vt` (recorte, simplificação por zoom e margem) e `vt-pbf` (gravação em PBF), dependências de desenvolvimento da raiz.
- Rode o gerador sempre que um arquivo de `public/data/geo/` ou a lista de municípios mudar, e publique os blocos junto. O teste `server/test/tilesOficiais.test.js` acusa blocos diferentes das fontes.
- `public/data/tiles/indice.json` lista, por camada, os zooms, os campos e os blocos que existem. O painel só pede bloco que está no índice. A `versao` do índice entra no endereço dos blocos (`?v=`), para o navegador não usar bloco antigo.
- Cada feição leva todos os campos do arquivo de origem. O identificador é a posição dela no arquivo (a primeira é 1): os arquivos do IBGE usados aqui não trazem identificador próprio.

| Camada | Zooms com bloco próprio | Observação |
|---|---|---|
| `uf` | 4 a 9 | |
| `mun` | 4 a 10 | |
| `bairros` | 8 a 12 | |
| `rios` | 4 a 10 | Do zoom 4 ao 8 entram só os rios mais compridos: soma dos trechos de mesmo nome de pelo menos 200 km (zooms 4 e 5), 100 km (6), 50 km (7) e 20 km (8). Do 9 em diante, todos |
| `massas` | 4 a 10 | |
| `risco` | 4 a 9 | Raio de 3 km mais 2 km por nível, como o mapa já desenhava |

Acima do maior zoom de cada camada, o painel amplia o bloco desse zoom; os traços mantêm a espessura do estilo.

## Limites

- Precisão: as coordenadas do bloco são inteiras numa grade de 4.096 unidades por bloco. No maior zoom, isso é cerca de 9,5 m por unidade nas camadas que vão até o zoom 10 e 2,4 m nos bairros. A Análise Espacial, a exportação e as medições oficiais continuam usando o GeoJSON, que não tem esse arredondamento.
- Abaixo do zoom 4 (zoom 8 nos bairros) as camadas oficiais não aparecem nos blocos.
- Só entram os blocos que tocam a janela do Rio Grande do Sul (longitude −58,2 a −49,2; latitude −34,3 a −26,6): a base de massas d'água traz polígonos do oceano que vão além do estado.
- As camadas oficiais por blocos ficam abaixo das camadas vetoriais do município e do desenho; a ordem entre elas segue o painel "Camadas e estilos".
- Os setores de risco do SGB/CPRM são imagens do serviço do próprio SGB, e as manchas de inundação, a simulação, o escoamento e as bacias vêm do banco em GeoJSON: não usam blocos.
- O Vercel não comprime o tipo `application/vnd.mapbox-vector-tile` (lista em https://vercel.com/docs/compression). Os blocos gravados somam cerca de 7 MB; o maior tem 131 KB. No Docker, o Nginx do painel os comprime.

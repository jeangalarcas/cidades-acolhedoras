# 🔌 Guia de Integração de Fontes de Dados
## SGA — Sistema de Gestão e Alertas Climáticos

Este guia descreve como o código da versão 3.0.0 se conecta a cada fonte externa. As integrações ficam na API (`server/`); o painel consome a API e alguns arquivos estáticos.

| Fonte | Autenticação | Arquivo |
|---|---|---|
| ANA — HidroWebService | Identificador e senha → token | `server/routes/ana.js` |
| CEMADEN — PED | E-mail e senha → token | `server/routes/cemaden.js` |
| INMET — avisos | Nenhuma | `server/routes/inmet.js` |
| Open-Meteo | Nenhuma | `server/routes/municipio.js`, `canoas.js` |
| SGB — boletins SACE | Nenhuma | `server/routes/sace.js` |
| niveldorio.com — câmeras | Nenhuma | `server/routes/cameras.js` |
| OpenStreetMap | Nenhuma | `public/src/utils/mapUtils.js`, `public/data/geo/abrigos_rs.geojson` |
| IBGE — camadas oficiais | Arquivos estáticos | `public/data/geo/`, `public/data/tiles/` (blocos MVT/PBF gerados deles), `public/src/services/geoOficial.js` |
| Monitoramento — escoamento, bacias e manchas por blocos | Nenhuma (dados públicos) | `server/routes/monitoramentoTiles.js`, `server/tilesMonitoramento.js` (`/api/monitoramento/tiles/...`, ver `docs/TILES-VETORIAIS.md`) |
| Supabase | Chaves do projeto | `server/auth.js`, `server/routes/cidadao.js` |

---

## 1. ANA — HidroWebService

**URL base:** `https://www.ana.gov.br/hidrowebservice`

**Autenticação.** `GET /EstacoesTelemetricas/OAUth/v1`, com os cabeçalhos `Identificador` e `Senha` (variáveis `ANA_IDENTIFICADOR` e `ANA_SENHA`). O token vale 60 minutos; o servidor o reaproveita e renova aos 50. Em resposta 401, descarta o token e tenta uma vez com um novo.

**Serviços usados:**

| Serviço | Uso |
|---|---|
| `/EstacoesTelemetricas/HidroInventarioEstacoes/v1` | Inventário das estações do RS, gravado na tabela `estacoes_ana` |
| `/EstacoesTelemetricas/HidroinfoanaSerieTelemetricaAdotada/v1` | Série de leituras de uma estação (cota, chuva e vazão) |

Parâmetros da série, com os nomes exatos da API:

```
Código da Estação
Tipo Filtro Data            = DATA_LEITURA
Data de Busca (yyyy-MM-dd)
Range Intervalo de busca    (ex.: HORA_6, HORA_24)
```

**Regras do código:**

- A data de busca é a data local do RS (`America/Sao_Paulo`), não a data UTC.
- Unidades: `Cota_Adotada` em centímetros, `Chuva_Adotada` em milímetros por intervalo, `Vazao_Adotada` em m³/s.
- Cada chamada tem limite de 6 segundos (8 segundos para o token).
- Plano B: quando o serviço novo falha ou demora, a última leitura vem do serviço público antigo, `telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos`. O campo `fonte` da resposta informa de onde veio o dado.
- `/api/ana/cota-municipio` devolve a última leitura guardada no banco em campo separado (`cache`) quando não há leitura ao vivo. Esse valor não entra na cota nem nos alertas.

**Rotas de manutenção**, protegidas por `ANA_SYNC_TOKEN`: `POST /api/ana/sync-inventario` e `POST /api/ana/enriquecer-status`.

---

## 2. CEMADEN — PED

**Autenticação.** `POST https://ped.cemaden.gov.br/SGAA/rest/controle-token/tokens`, com corpo `{ "email": "...", "password": "..." }` (variáveis `CEMADEN_EMAIL` e `CEMADEN_SENHA`). O token vale 4 horas e é renovado às 3h30.

**URL base dos dados:** `https://sws.cemaden.gov.br/PED/rest`

**Rotas da API do SGA:**

```
GET /api/cemaden/estacoes?ibge=4304606
GET /api/cemaden/dados-recentes?ibge=4304606   (ou ?uf=RS)
GET /api/cemaden/acumulados?ibge=4304606
```

**Feed público.** `POST /api/cemaden/enriquecer-chuva`, protegida por `ANA_SYNC_TOKEN`, lê o feed do mapa interativo do CEMADEN (`https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=RS`, sem autenticação) e atualiza chuva e status das estações CEMADEN do inventário. O casamento é feito pelo código IBGE do município mais o nome normalizado da estação.

---

## 3. INMET — avisos meteorológicos

**URL:** `https://apiprevmet3.inmet.gov.br/avisos/ativos` — sem autenticação.

`GET /api/inmet/avisos` devolve os avisos que citam o RS, com cache de 10 minutos. Quando o INMET está fora do ar, a rota responde `disponivel: false` com o motivo, em vez de erro.

---

## 4. Open-Meteo — previsão

**URL:** `https://api.open-meteo.com/v1/forecast` — sem chave.

A previsão é pedida pela coordenada do município, para 3 dias, no fuso `America/Sao_Paulo`:

```
hourly = precipitation, precipitation_probability, temperature_2m, windspeed_10m,
         wind_gusts_10m, relative_humidity_2m, cape, soil_moisture_0_to_1cm
daily  = precipitation_sum, precipitation_hours, precipitation_probability_max,
         windspeed_10m_max, temperature_2m_max, temperature_2m_min
```

Em falha, a resposta traz `online: false` e a mensagem do erro.

---

## 5. SGB — boletins SACE

**URLs**, que servem sempre o PDF do boletim mais recente:

```
https://www.sgb.gov.br/sace/cai/ultimo_boletim.php
https://www.sgb.gov.br/sace/taquari/ultimo_boletim.php
https://www.sgb.gov.br/sace/uruguai/ultimo_boletim.php
```

`GET /api/sace/verificar-cotas`, protegida por `ANA_SYNC_TOKEN`, baixa os três boletins e confere cada limiar gravado na tabela `cotas_referencia` com o valor publicado para a mesma estação.

**A rota nunca altera valores.** A leitura de PDF é falível, e a atualização de um limiar é sempre feita por uma pessoa, lendo o boletim. Cada estação recebe uma de quatro situações:

| Situação | Significado |
|---|---|
| `confirmada` | O boletim publica o mesmo valor gravado |
| `possivel_mudanca` | O boletim publica valor diferente do gravado |
| `nao_verificavel` | A estação está no boletim, mas sem o limiar |
| `nao_localizada` | A estação ou a célula não foi encontrada no PDF |

O workflow mensal falha em `possivel_mudanca`, em `nao_localizada` e em erro de download.

---

## 6. niveldorio.com — câmeras de nível de rio

**Fonte:** `https://niveldorio.com/cameras` (Infotec Sistemas).

A integração é por exibição com atribuição e link para a câmera na fonte. Uma requisição à listagem cobre todas as câmeras, com cache de 5 minutos. Rotas: `GET /api/cameras` e `GET /api/cameras/:cod_ibge`.

---

## 7. OpenStreetMap

- **Mapa base:** `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (o endereço indicado pela política de uso dos blocos do OpenStreetMap, sem os subdomínios a/b/c), com as alternativas OpenTopoMap e CARTO no seletor de camadas.
- **Locais candidatos a abrigo:** base estática `public/data/geo/abrigos_rs.geojson`, extraída do OpenStreetMap (Geofabrik) em 20/07/2026. A tela Abrigos e Rotas pode consultar a Overpass API (`https://overpass-api.de/api/interpreter`) para atualizar a lista.

---

## 8. IBGE e demais camadas estáticas

Estas camadas não são consultadas por API em tempo de execução. Foram processadas das fontes e estão em arquivos ou no banco:

| Camada | Fonte declarada no código | Onde está |
|---|---|---|
| Limite estadual e municípios | IBGE, Malha Territorial e Municipal 2022 | `public/data/geo/` |
| Bairros | IBGE, Malha de Bairros do Censo 2022 | `public/data/geo/` |
| Rios e massas d'água | IBGE, BC250 | `public/data/geo/` |
| Bacias hidrográficas | Decreto Estadual 53.885/2018 e polígonos da SEMA-RS | Banco, via `/api/bacias` |
| Hidrografia orientada | ANA/SNIRH, BHO 2017 | Banco |
| Manchas de inundação | SGB/CPRM e IPH-UFRGS | Banco |
| Manchas simuladas | Simulação HAND sobre o ANADEM | Banco |

As geometrias foram simplificadas para visualização na web. Medições oficiais devem usar a fonte primária.

---

## 9. Supabase

- **Login do painel:** `POST {SUPABASE_URL}/auth/v1/token?grant_type=password`.
- **Validação na API:** `GET {SUPABASE_URL}/auth/v1/user`, com o token recebido em `Authorization: Bearer`. O resultado fica em cache por 60 segundos.
- **Fotos dos relatos:** envio para o bucket `relatos` do Storage, com `SUPABASE_SERVICE_KEY`.

---

## 10. Avisos no celular — Web Push

O envio usa o padrão Web Push, com a biblioteca `web-push`. O servidor gera o par de chaves VAPID na primeira execução e o guarda no banco.

`POST /api/push/avaliar`, chamada pelo workflow `push-avaliar.yml`, envia somente avisos oficiais, com a fonte:

1. avisos do INMET que citam o município;
2. cota do rio, lida na ANA, igual ou acima de um limiar oficial SGB/SACE.

Cada aviso é enviado uma única vez por município.

---

## Script `scripts/fetch-data.js`

É um script de teste de uma versão anterior. Para ANA, CEMADEN e INMET ele grava dados de exemplo (marcados como `mock`), não leituras reais; só a consulta ao Open-Meteo é feita de verdade. Nenhum arquivo do painel ou da API lê os JSON que ele gera em `public/data/`. O workflow `data-sync.yml` ainda o executa duas vezes ao dia.

---

## Fontes sem integração no código

Versões anteriores deste guia descreviam integrações que não existem no código:

- **CPRM GeoSGB por WMS:** há um serviço preparado em `public/src/services/osmService.js`, ainda não ligado ao mapa.
- **IBGE SIDRA por API:** as camadas do IBGE entram como arquivos estáticos.
- **CadÚnico por Gov.br:** os indicadores sociais são lidos da tabela `municipios`, e a rotina de carga não está neste repositório.
- **Sentinel-2 pelo Google Earth Engine** e **MapBiomas.**

---

## Variáveis de ambiente

A lista das variáveis lidas pela API está em `docs/DEPLOYMENT.md`. O arquivo `.env` nunca deve ser enviado ao repositório.

# 🌊 SGA — Sistema de Gestão e Alertas Climáticos
## Rio Grande do Sul · Cidades Acolhedoras

[![Licença: Proprietária](https://img.shields.io/badge/Licen%C3%A7a-Propriet%C3%A1ria-red.svg)](LICENSE)
[![Status](https://img.shields.io/badge/Status-Protótipo%20v3-blue)](https://cidades-acolhedoras.vercel.app)

Sistema web de **apoio à decisão para defesa civil e gestores municipais**. Reúne, para os 497 municípios do Rio Grande do Sul, dados hidrológicos e meteorológicos de fontes públicas, limiares oficiais de inundação, camadas cartográficas e relatos da população.

Painel: https://cidades-acolhedoras.vercel.app

> Este README descreve o que está no código desta versão (3.0.0). O que ainda não existe está em [Fora do código hoje](#-fora-do-código-hoje).

---

## 📋 Sumário

- [Componentes](#-componentes)
- [Telas do painel](#-telas-do-painel)
- [API](#-api)
- [Fontes de dados](#-fontes-de-dados)
- [Alertas e avisos](#-alertas-e-avisos)
- [Automações](#-automações)
- [Estrutura do repositório](#-estrutura-do-repositório)
- [Como executar](#-como-executar)
- [Testes](#-testes)
- [Fora do código hoje](#-fora-do-código-hoje)
- [Equipe](#-equipe)
- [Licença](#-licença)

---

## 🧩 Componentes

| Componente | Pasta | Tecnologia | Função |
|---|---|---|---|
| Painel do gestor | `public/` | HTML, CSS e JavaScript sem framework; Leaflet e Turf.js | Monitoramento por município ou por bacia hidrográfica, com login |
| App SGA Cidadão | `public/app/` | PWA (service worker e manifesto) | Relatos da população com protocolo e fotos; inscrição em avisos oficiais no celular |
| API | `server/` | Node.js, Express e PostgreSQL (Supabase) | Consulta as fontes públicas, guarda inventário de estações, registros, relatos e inscrições |
| Automações | `.github/workflows/` | GitHub Actions | Atualizações periódicas, envio de avisos, conferência de cotas e backup |

O login do painel usa o Supabase Auth. A API valida o token a cada requisição protegida, e o perfil de administrador vem de `app_metadata.role`.

---

## 🖥 Telas do painel

| Tela | Arquivo | O que faz |
|---|---|---|
| Painel Geral | `pages/Painel.js` | Situação do município ou da bacia ativa: cota do rio, chuva e previsão, com a origem de cada dado |
| Centro de Controle | `pages/Controle.js` | Panorama estadual das réguas com limiar oficial (SGB/SACE), ordenadas pelo percentual da cota de inundação; as mais críticas são atualizadas ao vivo na ANA |
| Mapa | `pages/Mapa.js`, `utils/mapUtils.js` | Mapa Leaflet com base OpenStreetMap e camadas ativáveis |
| Camadas oficiais | `services/geoOficial.js` | Limite estadual, municípios, bairros, rios e massas d'água do IBGE |
| Camadas de cheia | `services/camadasCheia.js` | Hidrografia orientada, manchas de inundação publicadas e simulação HAND, identificada como simulação |
| Central de Alertas | `pages/Alertas.js` | Alertas ativos calculados pelo painel e escala de cores da Defesa Civil do RS |
| Fluxo de Decisão | `pages/PaginasRestantes.js` | Modelo de referência do protocolo; não representa evento em curso |
| Sensores | `pages/PaginasRestantes.js`, `services/anaSensores.js` | Estações telemétricas da ANA (réguas e pluviômetros) da área ativa |
| Integrações | `pages/PaginasRestantes.js` | Lista das fontes configuradas; a tela não monitora o estado de cada fonte |
| ANA HidroWeb | `pages/PaginasRestantes.js` | Estações fluviométricas do município ou da bacia ativa |
| Geodados e Sistemas Sociais | `pages/PaginasRestantes.js` | Indicadores de CadÚnico, SUAS e SAMU lidos da tabela `municipios` do banco |
| Análise Preditiva | `pages/PaginasRestantes.js` | Índice heurístico de pesos fixos, calculado ao vivo, com valor, fonte e horário de cada componente |
| Análise Espacial | `services/geoOficial.js` | População e imóveis na faixa de influência de rios, por bairro |
| Municípios | `pages/Municipios.js` | Tabela dos 497 municípios com busca e filtros por risco, bacia e mesorregião |
| Município | `pages/MunicipioPage.js` | Dados de um município: cota, previsão e indicadores |
| Abrigos e Rotas | `pages/PaginasRestantes.js` | Locais candidatos a abrigo vindos do OpenStreetMap, com distância e link de navegação; não informa capacidade nem ocupação |
| Canais de Emissão | `pages/PaginasRestantes.js` | Números reais da notificação no celular; os demais canais aparecem como não implantados |
| Relatórios e Log | `pages/PaginasRestantes.js` | Trilha de auditoria dos alertas registrados, com exportação em CSV |
| Relatos do Cidadão | `pages/Relatos.js` | Gestão dos relatos enviados pelo app SGA Cidadão |
| Restinga (Porto Alegre) | `pages/Restinga.js` | Piloto de módulo de bairro: linha de base com fonte e data, cenários e rede de apoio |
| Acessos e Uso | `pages/Acessos.js` | Registro de uso do painel, visível só ao perfil admin |

Os caminhos da tabela são relativos a `public/src/`.

---

## 🔌 API

A API fica em `server/` e responde sob os prefixos abaixo. `GET /health` informa a versão.

| Prefixo | Função |
|---|---|
| `/api/municipio/:cod_ibge` | Dados, cota, previsão e indicadores sociais de um município |
| `/api/municipios` | Lista e detalhe dos municípios |
| `/api/ana` | Inventário de estações, séries ao vivo, cota e chuva por município, panorama de limiares |
| `/api/cemaden` | Estações, dados recentes e acumulados de chuva |
| `/api/inmet` | Avisos meteorológicos ativos que citam o RS |
| `/api/sace` | Conferência das cotas de referência contra os boletins do SGB; nunca altera valores sozinha |
| `/api/bacias` | Bacias hidrográficas, municípios membros e polígonos |
| `/api/canoas` | Recorte de Canoas: cota, precipitação, bairros, abrigos e alertas |
| `/api/cidadao` | Relatos da população com protocolo e até três fotos |
| `/api/cameras` | Câmeras de nível de rio |
| `/api/registro` | Trilha de auditoria de alertas e ocorrências (COBRADE) |
| `/api/acessos` | Registro de acessos e uso |
| `/api/push` | Inscrição e envio de avisos por Web Push |

---

## 🗂 Fontes de dados

Fontes efetivamente chamadas ou carregadas pelo código:

| Fonte | Uso no sistema | Onde |
|---|---|---|
| ANA — HidroWebService e telemetria | Inventário de estações, cota, chuva e vazão | `server/routes/ana.js`, `municipio.js`, `canoas.js` |
| CEMADEN — PED | Pluviômetros e acumulados de chuva | `server/routes/cemaden.js` |
| INMET | Avisos meteorológicos ativos | `server/routes/inmet.js` |
| Open-Meteo | Previsão horária por coordenada | `server/routes/municipio.js`, `canoas.js`, `public/src/services/dataService.js` |
| SGB/CPRM — boletins SACE | Conferência dos limiares de inundação (Caí, Taquari e Uruguai) | `server/routes/sace.js` |
| SGB/CPRM e IPH-UFRGS | Manchas de inundação publicadas | `public/src/services/camadasCheia.js` |
| ANA/SNIRH (BHO) e ANADEM | Hidrografia orientada e simulação HAND | `public/src/services/camadasCheia.js` |
| IBGE | Malha estadual e municipal, bairros, hidrografia BC250 e imóveis do CNEFE | `public/data/geo/`, `public/data/tiles/` (blocos MVT/PBF, ver `docs/TILES-VETORIAIS.md`), `public/src/services/geoOficial.js` |
| SEMA-RS | Polígonos das bacias hidrográficas | `server/routes/bacias.js` |
| OpenStreetMap | Mapa base e locais candidatos a abrigo | `public/src/utils/mapUtils.js`, `public/data/geo/abrigos_rs.geojson` |
| niveldorio.com (Infotec Sistemas) | Câmeras de nível de rio, exibidas com atribuição e link | `server/routes/cameras.js` |

Os dados de terceiros seguem as licenças e os termos de uso de cada fonte.

Os indicadores sociais (CadÚnico, SUAS e SAMU) são lidos de colunas da tabela `municipios`. A rotina que carrega esses valores no banco não faz parte deste repositório.

---

## 🚨 Alertas e avisos

O sistema separa o que calcula do que envia.

- **Cálculo no painel.** `services/alertEngine.js` aplica limiares fixos (cota, chuva e saturação do solo) e um índice combinado de 0 a 1. `services/escalaRS.js` traduz o resultado para a escala de cores da Defesa Civil do RS.
- **Registro.** Os alertas emitidos no painel são gravados em trilha de auditoria por `/api/registro`.
- **Envio ao celular.** `server/pushAvaliar.js` envia somente avisos oficiais, com a fonte: avisos do INMET que citam o município e cota do rio igual ou acima de um limiar oficial SGB/SACE. Nenhum resultado do índice próprio do SGA é enviado.

---

## 🤖 Automações

| Workflow | Quando roda | O que faz |
|---|---|---|
| `ana-status.yml` | A cada 3 horas | Atualiza o status das estações da ANA |
| `push-avaliar.yml` | Quatro vezes por hora | Avalia e envia os avisos oficiais no celular |
| `sace-cotas.yml` | Dia 1 de cada mês | Confere as cotas de referência contra os boletins do SGB |
| `backup-banco.yml` | Domingos | Gera o backup cifrado do banco de dados |
| `data-sync.yml` | Duas vezes ao dia | Executa `scripts/fetch-data.js`, um script de teste que grava dados de exemplo |
| `gitleaks.yml` | Manual | Varre o histórico em busca de segredos |
| `deploy.yml` | Desativado | A publicação do painel é feita pelo Vercel |

---

## 📁 Estrutura do repositório

```
cidades-acolhedoras/
├── README.md
├── LICENSE                     # Licença proprietária (JM Engenharia)
├── package.json
├── .env.example
│
├── public/                     # Painel e app, servidos como arquivos estáticos
│   ├── index.html              # Painel do gestor
│   ├── login.html              # Login (Supabase Auth)
│   ├── selecionar.html         # Escolha de município ou bacia
│   ├── escalador.html          # Escalonamento para os 497 municípios
│   ├── app/                    # App SGA Cidadão (PWA)
│   ├── data/                   # Dados estáticos: GeoJSON oficiais e módulo Restinga
│   └── src/
│       ├── app.js, router.js, state.js
│       ├── components/         # Barra superior, painel de situação, chuva diária
│       ├── pages/              # Telas do painel
│       ├── services/           # Acesso à API, camadas do mapa, motor de alertas
│       ├── styles/             # CSS
│       ├── utils/              # Mapa, formatação, gráficos e exportação
│       └── assets/data/, data/ # Lista dos municípios e dados de apoio
│
├── server/                     # API Node.js + Express
│   ├── index.js                # Ponto de entrada (porta 4000 por padrão)
│   ├── auth.js, db.js
│   ├── push.js, pushAvaliar.js # Avisos oficiais por Web Push
│   ├── routes/                 # Um arquivo por prefixo da API
│   └── test/                   # Testes automatizados
│
├── scripts/
│   ├── fetch-data.js           # Script de teste: grava dados de exemplo em public/data
│   ├── seed-db.js              # Carrega os municípios no banco
│   ├── gerar_geo_restinga.py   # Gera os dados geográficos do módulo Restinga
│   └── setup.sh                # Preparação do ambiente de desenvolvimento
│
├── docs/
│   ├── API_INTEGRATION.md
│   ├── DEPLOYMENT.md
│   ├── modulo-restinga.md, modulo_restinga.sql
│   └── migracoes/              # Migrações SQL de 07/12/2026
│
└── .github/workflows/          # Automações
```

---

## 🚀 Como executar

### Pré-requisitos
- Node.js 18 ou superior
- Banco PostgreSQL com o esquema do SGA. O repositório traz o esquema base do monitoramento (`docker/banco/15-esquema-base.sql`), as migrações de `docs/migracoes/` e o SQL do módulo Restinga.

### Painel
```bash
git clone https://github.com/jeangalarcas/cidades-acolhedoras.git
cd cidades-acolhedoras
npx serve public
```
O painel chama a API publicada, no endereço definido em `MunicipioInit.API_BASE`.

### API
```bash
cd server
npm install
node index.js
```
A API lê um arquivo `.env` na raiz do repositório com as variáveis abaixo.

| Variável | Para que serve |
|---|---|
| `DATABASE_URL` | Conexão com o PostgreSQL |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY` | Autenticação e armazenamento das fotos dos relatos |
| `ANA_IDENTIFICADOR`, `ANA_SENHA` | Credenciais do HidroWebService da ANA |
| `ANA_SYNC_TOKEN` | Chave das rotas de sincronização e das rotas da prefeitura |
| `CEMADEN_EMAIL`, `CEMADEN_SENHA` | Credenciais da PED do CEMADEN |
| `PUSH_CONTATO` | Contato informado no envio de notificações |
| `PORT` | Porta da API (padrão 4000) |

---

## ✅ Testes

```bash
cd server
npm install
npm test
```

Os testes usam o executor nativo do Node.js (`node --test`). Nesta versão são 66 testes em 8 arquivos, cobrindo leitura da ANA, chuva, escala de severidade, autenticação, painel, resumo e avisos no celular.

---

## 🧭 Fora do código hoje

Itens citados em versões anteriores deste README que não estão implementados:

- [ ] **Modelo preditivo treinado.** Não há LSTM nem outro modelo estatístico treinado, e não há script de treino. A tela Análise Preditiva usa um índice heurístico de pesos fixos.
- [ ] **Canais além da notificação no celular.** SMS, WhatsApp, Telegram, e-mail institucional, rádio, TV e sirenes não estão implantados.
- [ ] **Sensores IoT próprios.** A tela Sensores mostra estações da ANA.
- [ ] **CPRM GeoSGB por WMS.** O serviço está preparado em `services/osmService.js`, mas não está ligado ao mapa.
- [ ] **MapBiomas, Sentinel-2, GOES-16 e HEC-RAS.** Sem integração no código.
- [ ] **App móvel nativo.** O app do cidadão é um PWA.
- [ ] **Dados em tempo real por WebSocket.**
- [ ] **Gêmeo digital de bacia e simulação de cenários de evacuação.**

---

## 👥 Equipe

**JM Engenharia e Consultoria Ambiental Ltda**
- **Jean Carlo Galarça Pereira** — Engenheiro Cartógrafo · Sócio-administrador

**Contato**
- 📧 contato@jm-engenharia.com

---

## 📄 Licença

© 2026 **JM Engenharia e Consultoria Ambiental Ltda** (CNPJ 70.294.500/0001-69). Todos os direitos reservados.

Software proprietário: o uso, a cópia, a modificação e a distribuição dependem de autorização prévia e por escrito da titular — veja o arquivo [LICENSE](LICENSE). Contato para licenciamento: contato@jm-engenharia.com

As bibliotecas de terceiros e os dados de fontes públicas seguem suas próprias licenças e não são abrangidos pela licença do SGA.

---

## 🙏 Agradecimentos

- **OpenStreetMap** e a comunidade de colaboradores
- **ANA** — Agência Nacional de Águas e Saneamento Básico
- **SGB/CPRM** — Serviço Geológico do Brasil
- **CEMADEN** — Centro Nacional de Monitoramento e Alertas de Desastres Naturais
- **INMET** — Instituto Nacional de Meteorologia
- **IBGE** — Instituto Brasileiro de Geografia e Estatística
- **Open-Meteo**
- **Leaflet** e **Turf.js** — bibliotecas de mapas e análise espacial de código aberto

---

*© 2026 JM Engenharia e Consultoria Ambiental Ltda · SGA — Cidades Acolhedoras*

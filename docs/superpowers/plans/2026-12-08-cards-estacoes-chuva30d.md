# Cards com estação/cidade, maior % do limiar e chuva diária de 30 dias — desenho e plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** os cards do painel passam a dizer de onde vem cada número (estação, rio, cidade, fonte) e o bloco "Precipitação horária (12h)" vira um gráfico de barras da chuva medida nos últimos 30 dias, com o acumulado do mês corrente.

**Architecture:** a API (`server/routes/ana.js`) entrega os dados já identificados; o front (JS puro, sem biblioteca nova) só exibe. Nenhuma mudança de banco.

**Tech Stack:** Express 5 + `pg` (Render), HTML/JS puro (Vercel), `node --test`.

**Spec:** este arquivo (seção "Desenho").

## Desenho (pedido do Jean em 08/12/2026 e respostas dele no mesmo dia)

| Card | Hoje | Passa a ser |
|---|---|---|
| Chuva máx (faixa do topo) | "Chuva máx (12h) · maior leitura da rede ANA", mas o valor é o acumulado de 24 h do CEMADEN | **"Chuva máx (24h)"**, só estações CEMADEN, com estação, cidade e fonte em texto menor *(decisão do Jean)* |
| Maior cota (faixa do topo) | maior número absoluto de régua (sem relação com risco) | régua **ativa** com maior **% da cota de inundação oficial SGB/SACE**: cota em m, %, limiar, estação, rio e cidade |
| Chuva agora / Acum 6h | previsão Open-Meteo lida na posição 0 da série (= 0h do dia) | **continua previsão** *(decisão do Jean)*, lendo a hora atual e as 6 h seguintes; texto menor diz "previsão Open-Meteo (modelo) · sede de <cidade> · sem estação"; fonte fora do ar mostra "—", não zero |
| Rio / Cota | só valor e selo | + estação, rio, cidade e distância |
| Precipitação horária (12h) | linha da previsão 0h–11h | barras diárias dos **últimos 30 dias medidos** (rede ANA), acumulado do **mês corrente** (dia 1º até hoje), rolagem horizontal |

**Correção incluída (decisão do Jean):** score de risco e alertas de chuva usam o mesmo valor da previsão; passam a usar a hora atual.

**Não-objetivos:** trocar a fonte de "Chuva agora"/"Acum 6h" para estação; somar 24 h das estações da rede ANA no KPI de chuva máxima (exigiria coluna nova no banco); corrigir o fuso do horário do feed CEMADEN gravado em `estacoes_ana` (registrado como pendência).

**Abordagens consideradas para os 30 dias:** (a) série telemétrica da ANA agregada na API — escolhida: dado medido, oficial, sem banco novo, ~2 s por consulta; (b) histórico CEMADEN/PED — não há rota de histórico confirmada; (c) reanálise Open-Meteo — é modelo, não medição.

## Global Constraints

- Nunca exibir número inventado: sem dado → "—" ou "sem dado", nunca 0.
- Toda fonte aparece no card (ANA, CEMADEN, SGB/SACE, Open-Meteo).
- Dia = dia civil 0h–24h, hora de Brasília (a ANA devolve `Data_Hora_Medicao` em hora local).
- Front e API são publicados separados: o front novo tem de funcionar (sem quebrar) com a API antiga e vice-versa.
- `public/index.html` é CRLF — preservar.
- Sem dependência nova.

## Review Focus

1. Estação sem sensor de chuva (todas as leituras nulas) → tentar a próxima candidata; nenhuma → resposta 200 com `estacao: null` e aviso.
2. Dia sem nenhuma leitura válida → `mm: null` (barra "sem dado"), fora da soma.
3. Dia 31: o dia 1º cai no primeiro dia (parcial) da janela `DIAS_30` → consulta extra `HORA_24` daquele dia.
4. ANA fora do ar → HTTP 502 com mensagem padrão; o front mostra "fonte indisponível".
5. Depois das 23h a série horária da previsão ainda precisa de 6 posições à frente (há 72 h) e, se a hora atual não estiver na série, cai na posição 0 sem estourar.

## Tasks

### Task 1 — `/api/ana/resumo` e `/api/ana/cota-municipio`

**Files:** Modify `server/routes/ana.js`; Create `server/test/resumo.test.js`; Modify `server/package.json` (script `test`).

**Produces:**
- `resumo.chuva_max = { mm, janela:'24h', estacao, municipio, cod_ibge, codigo, rede:'CEMADEN' } | null` (`estacao` = trecho do nome após `_`).
- `resumo.cota_critica = { cota_m, pct_inundacao, inundacao_m, estacao, rio, municipio, cod_ibge, codigo, medido_em, fonte } | null`.
- `resumo.cota_max` deixa de existir.
- `cota-municipio` ganha `estacao`, `rio`, `municipio` (o campo `nome` fica igual).

- [x] Teste: banco simulado por trecho de SQL → `chuva_max.estacao === 'Secretaria da Agricultura'`, `cota_critica.pct_inundacao === 59`, sem `cota_max`; sem linhas → ambos `null`.
- [x] Implementar (três consultas em paralelo; cache de 60 s mantido).
- [x] `npm test` verde; commit.

### Task 2 — `GET /api/ana/chuva-municipio/:cod_ibge`

**Files:** Modify `server/routes/ana.js`; Create `server/test/chuva.test.js`.

**Produces:** `{ estacao:{codigo,nome,municipio,operadora,dist_km}|null, dias:[{data:'AAAA-MM-DD', mm:number|null, leituras:number}] (30, do mais antigo ao mais novo), total_30d_mm, mes:{ref:'AAAA-MM', inicio, fim, acumulado_mm, dias_sem_dado}, ultima_leitura, convencao, fonte, aviso? }` e as funções puras `_agregarChuvaDiaria(leituras)` → `Map<data,{mm,leituras}>` e `_montarChuva(mapa, hoje)`.

Regras: candidatas = até 3 estações telemétricas pluviométricas não-CEMADEN mais próximas da sede (ativas primeiro); `anaGet` com teto de 20 s; cache de 15 min por município; soma arredondada a 0,1 mm.

- [x] Testes: agregação por dia; dia sem leitura válida → `null`; janela de 30 dias terminando hoje; mês corrente; dia 31 faz a consulta extra; 1ª estação sem chuva → usa a 2ª; ANA fora → 502; município inexistente → 404.
- [x] Implementar; `npm test` verde; commit.

### Task 3 — hora da previsão + textos dos cards

**Files:** Modify `public/src/services/dataService.js`, `public/src/components/painelSituacao.js`, `public/src/pages/Painel.js`, `public/src/pages/MunicipioPage.js`, `public/src/utils/formatters.js`, `public/src/styles/components.css`, `public/src/styles/mobile.css`, `server/routes/municipio.js`; Create `server/test/painel.test.js`.

**Produces:** `DataService._indiceHora(times, agoraISO)` → índice da hora atual (0 se ausente); `previsao.agora.hora`; `Fmt.nome(s)` (MAIÚSCULAS → "Rio Caí"); `Fmt.esc(s)`.

- [x] Teste (vm, como `escala.test.js`): `_indiceHora` às 10h → 10; às 23h → 23; hora ausente → 0; `buscarPrevisao` com fetch simulado usa a hora atual em `agora` e `proximas6h`.
- [x] Implementar; cards conforme a tabela do desenho; `npm test` verde; commit.

### Task 4 — gráfico de 30 dias

**Files:** Create `public/src/components/chuvaDiaria.js`; Modify `public/index.html` (+1 linha), `public/src/pages/MunicipioPage.js`.

**Produces:** `ChuvaDiaria.montar(elementoId, cod_ibge)`; `ChuvaDiaria.html(dados)` (pura, testável).

- [x] Teste (vm): `html()` gera 30 barras, marca "sem dado", mostra o acumulado do mês e a estação; `estacao:null` → mensagem de indisponível.
- [x] Implementar: barras em HTML/CSS, largura fixa por dia, `overflow-x:auto`, rolado para o dia mais recente, mês corrente em azul cheio e mês anterior em azul claro.
- [x] Conferir no navegador (1440 px e 390 px) com a API real, só leitura; commit.

## Atualização — 08/12/2026, depois do PR nº 8

Decisão do Jean: o gráfico de chuva usa **a mesma estação do card Rio / Cota** quando ela mede chuva e está a **até 20 km da sede**; nos demais casos vale a pluviométrica mais próxima. Motivo: cota e chuva do mesmo ponto (em Montenegro, Passo Montenegro/SGB em vez de Montenegro/Defesa Civil RS). O limite de 20 km existe porque em 86 dos 497 municípios a régua fica mais longe que isso (Chuí usa a régua de Jaguarão, a 121 km). A resposta da API ganha `estacao.mesma_da_cota`.

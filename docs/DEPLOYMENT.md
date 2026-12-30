# 🚀 Guia de Publicação
## SGA — Sistema de Gestão e Alertas Climáticos

O SGA é publicado em três serviços, todos ligados à branch `main` deste repositório. Este guia descreve a configuração em uso na versão 3.0.0.

Para instalar em um servidor da prefeitura com Docker (banco PostGIS, API e painel com Nginx), veja `docs/INSTALACAO-DOCKER.md`.

| Parte | Serviço | Origem no repositório | Endereço |
|---|---|---|---|
| Painel e app SGA Cidadão | Vercel | `public/` | https://cidades-acolhedoras.vercel.app |
| API | Render | `server/` | https://sga-api-1705.onrender.com |
| Banco, login e fotos | Supabase | — | definido em `SUPABASE_URL` |
| Rotinas periódicas | GitHub Actions | `.github/workflows/` | — |

---

## Painel — Vercel

- Projeto `cidades-acolhedoras`, sem framework. O conteúdo de `public/` é servido na raiz do site.
- Cada commit na `main` publica em produção. Cada pull request recebe um endereço de prévia.
- O workflow `.github/workflows/deploy.yml` está desativado; a publicação é feita só pelo Vercel.

O endereço da API está escrito no código do painel, não em variável de ambiente. A referência principal é `MunicipioInit.API_BASE`, em `public/src/utils/municipioInit.js`, e há cópias de reserva em outros arquivos de `public/`. Para trocar o endereço da API, procure por `sga-api-1705.onrender.com` em `public/` e em `.github/workflows/`.

---

## API — Render

| Configuração | Valor |
|---|---|
| Serviço | `sga-api` (web service, Node.js) |
| Diretório raiz | `server` |
| Comando de build | `npm install` |
| Comando de início | `node index.js` |
| Branch | `main`, com publicação automática a cada commit |
| Verificação | `GET /health` |

Variáveis de ambiente do serviço, lidas pelo código:

| Variável | Para que serve |
|---|---|
| `DATABASE_URL` | Conexão com o PostgreSQL |
| `SUPABASE_URL` | Endereço do projeto Supabase |
| `SUPABASE_ANON_KEY` | Validação do token de login |
| `SUPABASE_SERVICE_KEY` | Envio das fotos dos relatos; nunca vai para o painel |
| `RASTER_TOTAL_MB` | Espaço para as imagens TIFF enviadas, em MB, somando todos os municípios (sem valor, 500) |
| `SERVIDORES_INTERNOS` | Servidores da rede interna que podem ser cadastrados em "Camadas externas" e na integração tributária, como `geoserver:8080,10.0.0.5:80` (sem valor, só endereços https da internet) |
| `TRIBUTARIO_SEGREDO_<código IBGE>` | Credencial do webservice do sistema tributário do município, como o fornecedor a entrega (docs/INTEGRACAO-TRIBUTARIA.md). Só na API |
| `ANA_IDENTIFICADOR`, `ANA_SENHA` | Credenciais do HidroWebService da ANA |
| `ANA_SYNC_TOKEN` | Chave das rotas de sincronização e das rotas da prefeitura |
| `CEMADEN_EMAIL`, `CEMADEN_SENHA` | Credenciais da PED do CEMADEN |
| `GOOGLE_MAPS_EMBED_KEY` | Street View em janela flutuante, pela Maps Embed API do Google, sem custo. A chave é da sua conta Google e fica à vista no navegador: no console do Google, restrinja-a ao endereço do painel (`https://seu-painel/*`) e à Maps Embed API. Sem ela, o Street View abre em outra janela |
| `PUSH_CONTATO` | Contato informado no envio de notificações (opcional) |
| `PORT` | Porta da API (padrão 4000) |

O par de chaves do Web Push não é variável de ambiente: o servidor gera as chaves na primeira execução e as guarda na tabela `sga_privado.push_config`.

---

## Banco, login e fotos — Supabase

- **Banco:** PostgreSQL acessado pela API por `DATABASE_URL`.
- **Login:** Supabase Auth. O perfil de administrador vem de `app_metadata.role = 'admin'`, alterável só pelo servidor ou por SQL.
- **Fotos dos relatos:** bucket `relatos` do Supabase Storage.

O esquema das tabelas do SGA está neste repositório em duas partes, descritas em `docs/MODELO-DE-DADOS.md`:

- `docker/banco/15-esquema-base.sql`: as tabelas do monitoramento climático, anteriores às migrações. Serve para criar um banco novo; no banco de produção elas já existem e o arquivo não faz nada;
- `docs/migracoes/`, na ordem de `docker/banco/ordem.txt`.

Ficam de fora o que é da plataforma Supabase (esquemas `auth` e `storage`, permissões padrão). Também estão aqui:

- `docs/modulo_restinga.sql`;
- `scripts/seed-db.js`, que carrega os 497 municípios na tabela `municipios` (`node scripts/seed-db.js`, com `DATABASE_URL` definido).

---

## Rotinas — GitHub Actions

Segredos em **Settings → Secrets and variables → Actions**:

| Segredo | Usado por |
|---|---|
| `ANA_SYNC_TOKEN` | `ana-status.yml`, `push-avaliar.yml`, `sace-cotas.yml` (mesmo valor configurado na API) |
| `SUPABASE_DB_URL`, `BACKUP_SENHA` | `backup-banco.yml` |
| `ANA_API_KEY`, `CEMADEN_API_KEY` | `data-sync.yml` |

| Workflow | Quando roda | O que faz |
|---|---|---|
| `ana-status.yml` | A cada 3 horas | Chama a API para atualizar o status das estações da ANA e a chuva do CEMADEN |
| `push-avaliar.yml` | Quatro vezes por hora | Chama a API para avaliar e enviar os avisos oficiais no celular |
| `sace-cotas.yml` | Dia 1 de cada mês | Confere as cotas de referência contra os boletins do SGB; falha quando encontra possível mudança |
| `backup-banco.yml` | Todo dia, 06:00 UTC | Backup do banco e prova de restauração, descritos abaixo |
| `seguranca.yml` | Segundas, 10:00 UTC, e quando uma dependência muda | Confere as dependências contra a base de falhas conhecidas (ver `docs/SEGURANCA.md`) |
| `data-sync.yml` | Duas vezes ao dia | Executa `scripts/fetch-data.js`, que é um script de teste (ver `docs/API_INTEGRATION.md`) |
| `gitleaks.yml` | Manual | Varre todo o histórico em busca de segredos |

### Backup do banco

O backup é um `pg_dump` diário, guardado como artefato do GitHub por 90 dias. Como os artefatos de um repositório público podem ser baixados por qualquer conta, o arquivo só é enviado cifrado (GnuPG, AES-256) com a senha do segredo `BACKUP_SENHA`. Sem o segredo, ou com senha de menos de 20 caracteres, o backup falha de propósito.

Guarde a senha também fora do GitHub: sem ela o backup não abre.

Depois de guardar o arquivo, a rotina o abre, restaura em um banco descartável e confere a quantidade de linhas de cada tabela (`scripts/testar-restauracao.sh`). O que o backup não cobre está em `docs/SEGURANCA.md`.

Restauração:

```bash
gpg --decrypt sga-backup-YYYY-MM-DD.sql.gz.gpg | gunzip | psql "$SUPABASE_DB_URL"
```

---

## Execução local

Os comandos para rodar o painel e a API na máquina de desenvolvimento estão no `README.md`, seção "Como executar".

---

## Checklist antes de publicar

- [ ] O arquivo `.env` não está no repositório
- [ ] As variáveis da API estão configuradas no Render
- [ ] Os segredos das rotinas estão configurados no GitHub
- [ ] `npm test`, em `server/`, passa
- [ ] `GET /health` responde na API publicada
- [ ] `gitleaks.yml` foi executado antes de qualquer mudança de visibilidade do repositório

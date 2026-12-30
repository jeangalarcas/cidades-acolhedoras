# Instalação do SGA em contêineres (Docker)

Este guia instala o SGA em um servidor da prefeitura com Docker Engine e Docker Compose. A instalação em produção da JM (Vercel, Render e Supabase) continua igual; este é um segundo jeito de instalar o mesmo código.

## O que sobe

| Contêiner | Imagem de base (oficial) | O que faz |
|---|---|---|
| `banco` | `postgis/postgis:17-3.5` (PostgreSQL 17 + PostGIS 3.5) | Banco do SGA, criado na primeira partida com o esquema base do monitoramento (`docker/banco/15-esquema-base.sql`) e todas as migrações de `docs/migracoes/`, na ordem de `docker/banco/ordem.txt` |
| `api` | `node:24-bookworm-slim` (Node.js 24, a mesma versão principal usada no Render) | API do SGA (`server/`), sem usuário root |
| `painel` | `nginx:stable-alpine` | Painel, aplicativo do cidadão e consulta pública (`public/`); repassa `/api/` para a API |

O navegador fala só com o endereço do painel. O Nginx repassa `/api/` para a API e põe o IP de quem acessou no cabeçalho `X-Forwarded-For`, substituindo o que vier do navegador. O registro de auditoria usa esse endereço.

## O que continua fora dos contêineres

- **Login, convites e arquivos (Supabase):** o SGA usa o Supabase Auth para o login e os convites por e-mail, e o Supabase Storage para anexos e fotos. Pode ser o projeto do SGA no Supabase Cloud ou um Supabase instalado na própria prefeitura, pelo guia oficial de instalação com Docker: https://supabase.com/docs/guides/self-hosting/docker.
  - No Supabase escolhido, cadastre o endereço do painel nas Redirect URLs do Auth. O convite e a troca de senha voltam para `<endereço do painel>/login.html`.
- **Integrações:** ANA (HidroWebService), CEMADEN, Open-Meteo e mapas de fundo são serviços na internet. O servidor precisa de acesso de saída a eles.
- **Dados do módulo de monitoramento:** as tabelas de alertas, estações, relatos, municípios, câmeras, bacias, manchas e endereços do CNEFE são criadas por `docker/banco/15-esquema-base.sql`, antes das migrações. Elas nascem vazias: a carga inicial delas ainda não tem rotina neste repositório.
  - O banco do Docker traz a estrutura de todas as tabelas do SGA (`docs/MODELO-DE-DADOS.md`).
  - Para ter os dados do monitoramento, aponte `DATABASE_URL` para um banco já carregado (por exemplo, o do Supabase). Outro caminho é restaurar o banco do Supabase Cloud num Supabase da prefeitura, pelo guia oficial: https://supabase.com/docs/guides/self-hosting/restore-from-platform.

## Requisitos do servidor

- **Linux (recomendado):** Ubuntu Server 64 bits numa versão aceita pelo Docker Engine. Hoje são as 22.04 LTS, 24.04 LTS, 26.04 LTS e 26.10, conforme https://docs.docker.com/engine/install/ubuntu/. Ubuntu 18.04 e 20.04 não estão mais na lista do Docker.
- **Windows Server 2022 ou 2025:**
  - O Docker Desktop não é aceito em versões servidor do Windows (https://docs.docker.com/desktop/setup/install/windows-install/).
  - Instale o WSL com `wsl.exe --install` num PowerShell de administrador e reinicie (https://learn.microsoft.com/en-us/windows/wsl/install-on-server).
  - Dentro do Ubuntu do WSL, siga a instalação do Docker Engine para Ubuntu.
- **Windows Server mais antigo (2012 R2, 2016, 2019) ou outro sistema:** use uma máquina virtual (Hyper-V, VMware ou KVM) com Ubuntu Server e siga a parte de Linux.
- **Recursos medidos no teste:**
  - Imagens: banco 637 MB, API 212 MB e painel 83 MB.
  - Memória dos contêineres parados à espera: 51 MB, 33 MB e 5 MB, com um banco quase vazio.
  - O banco de teste com o cadastro de Farroupilha (20.532 lotes, 1.770 quadras e 4.199 trechos) ocupa 39 MB. O uso cresce com os dados e com o número de pessoas usando ao mesmo tempo.

## Passo a passo (Ubuntu Server)

1. Instale o Docker Engine e o plugin do Compose pelo repositório oficial (https://docs.docker.com/engine/install/ubuntu/). Os pacotes são `docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin` e `docker-compose-plugin`.
2. Baixe o código do SGA:
   ```bash
   git clone https://github.com/jeangalarcas/cidades-acolhedoras.git sga
   cd sga
   ```
3. Crie o arquivo de configuração a partir do modelo e preencha:
   ```bash
   cp .env.docker.example .env
   chmod 600 .env
   nano .env
   ```
   - Obrigatórios: `POSTGRES_PASSWORD`, `SUPABASE_URL` e `SUPABASE_ANON_KEY`.
   - Para anexos, fotos e convites: `SUPABASE_SERVICE_KEY`.
   - Para enviar mais de 500 MB de imagens TIFF: `RASTER_TOTAL_MB`, conforme o espaço contratado.
   - Para a integração tributária: `TRIBUTARIO_SEGREDO`, como em `docs/INTEGRACAO-TRIBUTARIA.md`.
   - Para os links dos convites e da consulta pública: `SGA_FRONT_URL`, o endereço do painel.
   - O `.env` tem senhas e chaves e nunca vai para o repositório: ele está no `.gitignore`.
4. Construa as imagens e suba:
   ```bash
   docker compose up -d --build
   ```
   Na primeira vez, o banco é criado e as migrações são aplicadas, o que leva cerca de um minuto. Acompanhe com `docker compose logs -f banco` até aparecer `SGA: migrações aplicadas`.
5. Confira:
   ```bash
   docker compose ps                          # os três contêineres "running"; a API "healthy"
   curl http://localhost:8080/api/cadastro/4307906/resumo
   ```
   Abra `http://<servidor>:8080` no navegador.

### Rede com proxy que troca o certificado

Algumas redes de prefeitura passam por um proxy que troca o certificado. Se o `npm ci` falhar no build da API com `SELF_SIGNED_CERT_IN_CHAIN`, entregue a cadeia de certificados do proxy como segredo do build:

```bash
docker build --secret id=ca,src=/caminho/cadeia-do-proxy.crt -t sga-api server
docker compose up -d
```

O certificado só é usado durante a instalação dos pacotes e não fica na imagem.

## Endereços e HTTPS

- `SGA_PORTA` (padrão 8080) é a porta do painel no servidor.
- `SGA_API_URL` vazio (padrão) faz o painel chamar a API no próprio endereço. Só preencha se a API ficar em outro endereço.
- `SUPABASE_URL` e `SUPABASE_ANON_KEY` também vão para o navegador (login e camadas lidas direto do Supabase). Use só a chave pública (publishable ou anon), nunca a secreta.
- Na partida, o painel troca nos arquivos os endereços do Supabase e da API de produção pelos do `.env`. Um endereço inválido impede a partida do painel, com a mensagem no log.
- **HTTPS:** ponha na frente do painel o servidor web da prefeitura (Nginx ou Apache) com o certificado, repassando para a porta do painel.
  - Nesse caso, o painel vê o IP do servidor da frente.
  - Para o registro de auditoria guardar o IP de quem acessou, configure no `docker/painel/default.conf.template` o módulo `real_ip` do Nginx com o endereço desse servidor.

## Atualizar sem reinstalar

```bash
git pull
docker compose up -d --build
```

- As imagens são reconstruídas e os contêineres trocados. O banco fica no volume `sga_banco` e não é apagado.
- As migrações só rodam sozinhas na criação do banco. Numa atualização, aplique cada migração nova, uma por vez, na ordem de `docker/banco/ordem.txt`:

```bash
docker compose exec -T banco psql -U sga -d sga -v ON_ERROR_STOP=1 < docs/migracoes/<arquivo>.sql
```

Antes, valide a atualização numa cópia separada: `docs/HOMOLOGACAO.md`. Para atender mais pessoas com várias cópias da API: `docs/ESCALA.md`.

## Cópia de segurança do banco

```bash
docker compose exec -T banco pg_dump -U sga -Fc sga > sga-$(date +%F).dump          # gerar
docker compose exec -T banco pg_restore -U sga -d sga --clean --if-exists < sga-AAAA-MM-DD.dump   # restaurar
```

Guarde as cópias fora do servidor.

## O que foi testado

Ambiente de teste: Ubuntu 24.04, Docker Engine 29.10.1, Docker Compose v5.8.1. Imagens `postgis/postgis:17-3.5` (PostgreSQL 17.5, PostGIS 3.5.2), `node:24-bookworm-slim` (Node.js 24.24.0) e `nginx:stable-alpine` (Nginx 1.30.9). O teste `t_docker.py` sobe este `docker-compose.yml` sem mudança e confere:

- todas as migrações de `docker/banco/ordem.txt` aplicadas na criação (77 no teste de 30/12/2026, com as da manutenção urbana, da pesquisa configurável, do painel de indicadores, das versões das imagens 360°, do patrimônio público e da API de integração), PostGIS no esquema `extensions`, e nenhuma migração aplicada de novo quando os contêineres são recriados;
- a API sem usuário root e saudável;
- os endereços trocados no painel;
- `/api/` pelo Nginx, com o IP do navegador na auditoria (um `X-Forwarded-For` falso mandado pelo navegador é ignorado);
- o login, com um Supabase Auth imitado;
- a camada de lotes em GeoJSON e em blocos MVT;
- o painel aberto no navegador mostrando o lote;
- os dados guardados depois de recriar os contêineres;
- a partida barrada com endereço inválido.

O esquema base do monitoramento entrou depois desse teste e foi conferido fora do Docker, em PostgreSQL 17.12 com PostGIS 3.7.1, na mesma ordem (compatibilidade, PostGIS, base e as 77 migrações): o banco ficou com as mesmas 203 tabelas, restrições, índices, políticas de acesso, sequências e visões do banco de produção, e o arquivo aplicado de novo não fez nada.

Não foram testados: a criação do banco pelo Docker já com o esquema base, Windows Server com WSL, HTTPS na frente, Supabase instalado na prefeitura e o módulo de monitoramento num banco novo.

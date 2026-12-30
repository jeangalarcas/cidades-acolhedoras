# Homologação (sandbox)

Atende Nova Prata NP47: validar as atualizações antes da produção, com o repositório central em banco relacional com suporte espacial.

A homologação é uma segunda instalação completa (banco PostgreSQL com PostGIS, API e painel), separada da produção. Todas as telas mostram a faixa **HOMOLOGAÇÃO · ambiente de teste**.

## Preparar

Na mesma máquina ou em outra, com o Docker instalado como em `docs/INSTALACAO-DOCKER.md`:

1. `cp .env.docker.example .env.homologacao.local` e `chmod 600 .env.homologacao.local`.
2. Preencha o arquivo:
   - `SGA_AMBIENTE=homologacao` e `SGA_IMAGEM=sga-homologacao`;
   - `SGA_PORTA`, diferente da porta da produção (ex.: 8081);
   - `POSTGRES_PASSWORD`, só da homologação;
   - `SUPABASE_URL` e `SUPABASE_ANON_KEY`, de preferência de um projeto Supabase só para testes;
   - `SUPABASE_SERVICE_KEY`, só se esse projeto for separado: com a chave da produção, um teste apagaria arquivos de verdade;
   - `TRIBUTARIO_SEGREDO`, credenciais do Sinter e da ANA: vazias, ou as do ambiente de teste do fornecedor.
3. `scripts/homologacao.sh subir`.

O programa recusa a partida quando a porta, o nome das imagens, a senha do banco ou uma chave é a mesma da produção (`.env` na mesma pasta), ou quando `DATABASE_URL` está preenchida.

## Validar uma atualização

1. Baixe o código novo: `git fetch && git checkout <versão>`, em uma pasta só da homologação.
2. `scripts/homologacao.sh subir`.
3. Traga os dados: `scripts/homologacao.sh copiar <backup>.sql.gz`. O backup é o da rotina diária (`docs/SEGURANCA.md`), já decifrado.
4. Aplique as migrações novas: `scripts/homologacao.sh migrar docs/migracoes/<arquivo>.sql`.
5. `scripts/homologacao.sh conferir`, e depois a conferência das telas que mudaram.
6. Aprovado, repita na produção: as mesmas migrações e a mesma versão do código.
7. `scripts/homologacao.sh apagar`, quando não precisar mais.

## O que a cópia não leva

- **Pessoas**: proprietários, famílias, titulares e sepultados, solicitações com os anexos e as mensagens, consultas locacionais, contas do aplicativo, relatos, trajetos do recadastramento e registros de acesso. Nos chamados saem o solicitante e o contato; no boletim, os campos marcados como sensíveis.
- **Integrações**: a tributária e a REDESIM ficam desligadas, o Sinter volta ao ambiente de teste e as chaves de quem consulta a API não valem.

Não é retirado o dado pessoal escrito em campo livre, em atributo importado de arquivo, no histórico do cadastro ou em plano de recadastramento. Trate a homologação com o mesmo cuidado da produção e dê acesso só a quem testa.

## Na instalação em nuvem da JM

- Cada pull request ganha um painel próprio na Vercel, sem mexer no publicado ([fonte](https://vercel.com/docs/deployments/environments)). Esse painel fala com a **API e o banco de produção**: serve para ver telas, não para testar gravação.
- Todo pull request passa pelos testes automáticos antes de ser aceito.
- Uma API e um banco só de homologação na nuvem não estão contratados. O caminho sem custo é o deste documento.

# Segurança e recuperação

Atende Treze de Maio nº 19, 20, 49 e 51. Cada afirmação sobre os provedores tem a página oficial, conferida em 30/12/2026.

## Acesso só por HTTPS

| Parte | HTTPS | Pedido por HTTP | HSTS |
|---|---|---|---|
| Painel e aplicativo (Vercel) | certificado automático, TLS 1.2 e 1.3 | redirecionado (308) | sim, do provedor |
| API (Render) | certificado automático, renovado pelo provedor | redirecionado (301) | sim, da própria API (`server/cabecalhos.js`) |
| Banco (Supabase) | a API conecta com TLS (o certificado do servidor ainda não é conferido) | — | — |

Fontes: [Vercel, segurança da CDN](https://vercel.com/docs/cdn-security), [Render, serviços web](https://docs.render.com/web-services).

Para conferir: `curl -I http://sga-api-1705.onrender.com/health` (redirecionamento) e `curl -I https://sga-api-1705.onrender.com/health` (cabeçalhos).

Outros cabeçalhos: `X-Content-Type-Options` e `Referrer-Policy` em tudo; `X-Frame-Options` na API, no painel, na tela de entrada e no aplicativo. A consulta pública pode ser incorporada ao site da prefeitura.

Na instalação dentro da prefeitura (`docs/INSTALACAO-DOCKER.md`), o certificado e o firewall são da prefeitura.

## Firewall e ataques

- **O que fica exposto**: só a porta HTTPS dos provedores. O servidor da API só é alcançado por ela.
- **Negação de serviço**: a Vercel filtra em todos os planos ([fonte](https://vercel.com/docs/vercel-firewall/ddos-mitigation)). No Render, os serviços web passam pela proteção da Cloudflare ([fonte](https://render.com/docs/ddos-protection)).
- **Firewall de aplicação (WAF)**: a Vercel tem, com regras a configurar ([fonte](https://vercel.com/docs/vercel-firewall)). No Render, a proteção incluída é contra negação de serviço; um WAF com regras próprias exige um serviço à parte.
- **IDS e IPS**: não há um dedicado contratado. O que existe é o filtro dos provedores, os limites por endereço IP nas rotas públicas e o registro de cada pedido à API (auditoria), com data, IP, usuário e resultado.
- Edital que exija IDS/IPS dedicado pede um serviço à parte ou a instalação na rede da prefeitura, atrás do firewall dela.

## Atualizações

- Sistema operacional, servidor web e certificados: dos provedores. O PostgreSQL é atualizado pelo painel do Supabase.
- Dependências da API: a rotina `seguranca.yml` confere toda segunda-feira, e a cada mudança, contra a base de falhas do npm. Falha alta ou crítica derruba a rotina e o GitHub avisa por e-mail.
- Falha aceita só com motivo escrito em `scripts/auditoria-dependencias.js`. Hoje há uma, no `tar` usado para instalar o GDAL: a API não o executa.
- Quem corrige é o mantenedor do sistema, no prazo do contrato com o município.
- O registro das correções é o histórico do repositório.

## Banco: quem não é autorizado não lê

- Todas as tabelas têm segurança por linha (RLS) e nenhuma permissão para os papéis públicos do Supabase. Sem o login no SGA, a API do banco responde "permissão negada" (código 42501).
- Só a API do SGA acessa o banco, com credencial guardada no servidor. Exportação e consulta passam por ela, que confere o usuário, o município e o perfil a cada pedido.
- Dado pessoal só para o administrador e os técnicos responsáveis, e cada acesso fica registrado.

Para conferir (tem de voltar vazio):

```sql
select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated');
```

## Banco: nada confirmado se perde

- **Queda do servidor**: o PostgreSQL só confirma uma gravação depois de escrevê-la no diário (WAL), e ao voltar refaz sozinho o que faltava. Fontes: [WAL](https://www.postgresql.org/docs/17/wal-intro.html) e [confirmação](https://www.postgresql.org/docs/17/wal-async-commit.html). Para conferir: `show fsync; show synchronous_commit;` têm de responder `on`.
- **Erro humano ou perda do banco**: vale o último backup.

| Cópia | Frequência | Perda máxima | Situação |
|---|---|---|---|
| Backup do SGA (`backup-banco.yml`), cifrado, guardado por 90 dias | diária | 24 horas | ligado |
| Backup diário do Supabase, 7 dias | diária | 24 horas | só no plano Pro ou acima ([fonte](https://supabase.com/docs/guides/platform/backups)) |
| Recuperação a um instante (PITR) | a cada 2 minutos | 2 minutos | complemento pago do plano Pro ([fonte](https://supabase.com/features/database-backups)) |

Edital que não aceite perder um dia pede o PITR.

O backup é testado todo dia: depois de guardado, é restaurado em um banco descartável, e a quantidade de linhas de cada tabela tem de bater. O registro da rotina mostra quantas tabelas e linhas voltaram e em quanto tempo.

O que o backup do SGA **não** cobre: as contas de acesso (Supabase Auth) e os arquivos (anexos, fotos, imagens), que ficam no Supabase Storage. O backup do Supabase também não inclui os arquivos ([fonte](https://supabase.com/docs/guides/database/overview)).

### Restaurar

1. Baixe o artefato mais recente da rotina `backup-banco.yml` e extraia o `.zip`.
2. Confira antes, em um banco vazio na sua máquina: `gpg --decrypt ARQUIVO.sql.gz.gpg > d.sql.gz` e `scripts/testar-restauracao.sh d.sql.gz postgres://postgres:SENHA@127.0.0.1:5432/teste`.
3. Restaure no projeto novo: `gunzip -c d.sql.gz | psql "$SUPABASE_DB_URL"`.
4. Aponte `DATABASE_URL`, no Render, para o projeto novo e confira `GET /health`.

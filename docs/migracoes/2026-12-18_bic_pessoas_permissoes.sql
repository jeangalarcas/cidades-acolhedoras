-- SGA — BIC, proprietários e técnicos responsáveis (itens F133, F134, F135 e parte do F018)
--
-- Só cria tabelas novas. Não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- Todas ficam fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão
-- para anon/authenticated). Só a API do SGA lê e grava, e é ela que aplica a regra de acesso:
--
--   DADOS PESSOAIS (pessoas, vínculo com o lote e campos do BIC marcados como sensíveis) só são
--   entregues a quem está indicado como TÉCNICO RESPONSÁVEL do município em cad_permissoes.
--   Os demais usuários recebem apenas "restrito" e a quantidade. Cada consulta a dado pessoal
--   fica registrada em cad_acessos_pessoais (quem, quando, o quê).
--
-- 1) cad_permissoes       — técnicos responsáveis indicados pelo administrador, por município
-- 2) cad_pessoas          — pessoas físicas e jurídicas (proprietários e outros), por município
-- 3) cad_lote_pessoas     — vínculo entre lote e pessoa (proprietário, possuidor etc.) com percentual
-- 4) cad_bic_campos       — definição dos campos do Boletim de Informação Cadastral, por município
-- 5) cad_bic              — valores do BIC de cada lote (edificação e seção quando existirem no cadastro)
-- 6) cad_bic_historico    — toda alteração do BIC: quem, quando, motivo, antes e depois
-- 7) cad_acessos_pessoais — registro das consultas e alterações de dados pessoais (LGPD)

begin;

create table if not exists public.cad_permissoes (
  id                  bigint generated always as identity primary key,
  cod_ibge            integer not null,
  usuario_email       text not null check (usuario_email = lower(btrim(usuario_email)) and usuario_email like '%_@_%._%'),
  usuario_id          text,            -- gravado no primeiro acesso de quem entrou com esse e-mail; a partir daí vale o id do usuário
  nivel               text not null default 'tecnico' check (nivel in ('tecnico')),
  observacao          text,
  concedido_por_email text,
  concedido_em        timestamptz not null default now(),
  revogado_em         timestamptz,
  revogado_por_email  text
);
comment on table public.cad_permissoes is 'Cadastro imobiliário — técnicos responsáveis por município: quem pode ver e alterar dados pessoais (SGA)';
create unique index if not exists cad_permissoes_ativa on public.cad_permissoes (cod_ibge, usuario_email, nivel) where revogado_em is null;
alter table public.cad_permissoes enable row level security;
revoke all on table public.cad_permissoes from anon, authenticated;

create table if not exists public.cad_pessoas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  tipo                 text not null check (tipo in ('F', 'J')),
  nome                 text not null check (length(btrim(nome)) between 2 and 200),
  cpf_cnpj             text check (cpf_cnpj ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$'),   -- só os caracteres, sem pontuação; CNPJ pode ter letras (formato de 2026)
  email                text,
  telefone             text,
  endereco             text,
  observacao           text,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text
);
comment on table public.cad_pessoas is 'Cadastro imobiliário — pessoas (dado pessoal: acesso só para técnico responsável) (SGA)';
create unique index if not exists cad_pessoas_doc on public.cad_pessoas (cod_ibge, cpf_cnpj) where cpf_cnpj is not null and excluido_em is null;
create index if not exists cad_pessoas_nome on public.cad_pessoas (cod_ibge, lower(nome)) where excluido_em is null;
alter table public.cad_pessoas enable row level security;
revoke all on table public.cad_pessoas from anon, authenticated;

create table if not exists public.cad_lote_pessoas (
  id                  bigint generated always as identity primary key,
  cod_ibge            integer not null,
  lote_id             bigint not null,
  pessoa_id           bigint not null references public.cad_pessoas (id),
  papel               text not null default 'proprietario' check (papel in ('proprietario', 'coproprietario', 'possuidor', 'usufrutuario', 'responsavel')),
  percentual          numeric(6,3) check (percentual > 0 and percentual <= 100),
  observacao          text,
  criado_por_email    text,
  criado_em           timestamptz not null default now(),
  encerrado_em        timestamptz,     -- vínculo retirado (o registro permanece)
  encerrado_por_email text
);
comment on table public.cad_lote_pessoas is 'Cadastro imobiliário — vínculo entre lote e pessoa (dado pessoal) (SGA)';
create unique index if not exists cad_lote_pessoas_ativo on public.cad_lote_pessoas (cod_ibge, lote_id, pessoa_id, papel) where encerrado_em is null;
create index if not exists cad_lote_pessoas_pessoa on public.cad_lote_pessoas (pessoa_id) where encerrado_em is null;
alter table public.cad_lote_pessoas enable row level security;
revoke all on table public.cad_lote_pessoas from anon, authenticated;

create table if not exists public.cad_bic_campos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  entidade             text not null check (entidade in ('lote', 'edificacao', 'secao')),
  chave                text not null check (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  rotulo               text not null check (length(btrim(rotulo)) between 1 and 80),
  grupo                text not null default 'Geral',
  tipo                 text not null check (tipo in ('texto', 'numero', 'data', 'lista', 'simnao')),
  opcoes               jsonb not null default '[]'::jsonb,     -- opções do tipo "lista"
  obrigatorio          boolean not null default false,
  sensivel             boolean not null default false,          -- dado pessoal: só técnico responsável vê e altera
  ordem                integer not null default 0,
  ativo                boolean not null default true,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  constraint cad_bic_campos_chave unique (cod_ibge, entidade, chave)
);
comment on table public.cad_bic_campos is 'Cadastro imobiliário — definição dos campos do BIC por município (SGA)';
alter table public.cad_bic_campos enable row level security;
revoke all on table public.cad_bic_campos from anon, authenticated;

create table if not exists public.cad_bic (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  entidade             text not null check (entidade in ('lote', 'edificacao', 'secao')),
  feicao_id            bigint not null,
  valores              jsonb not null default '{}'::jsonb,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  constraint cad_bic_feicao unique (cod_ibge, entidade, feicao_id)
);
comment on table public.cad_bic is 'Cadastro imobiliário — valores do BIC de cada feição (SGA)';
alter table public.cad_bic enable row level security;
revoke all on table public.cad_bic from anon, authenticated;

create table if not exists public.cad_bic_historico (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  entidade      text not null,
  feicao_id     bigint not null,
  motivo        text not null check (length(btrim(motivo)) >= 5),
  usuario_id    text,
  usuario_email text,
  feito_em      timestamptz not null default now(),
  antes         jsonb,
  depois        jsonb
);
comment on table public.cad_bic_historico is 'Cadastro imobiliário — histórico das alterações do BIC (SGA)';
create index if not exists cad_bic_historico_feicao on public.cad_bic_historico (cod_ibge, entidade, feicao_id, feito_em desc);
alter table public.cad_bic_historico enable row level security;
revoke all on table public.cad_bic_historico from anon, authenticated;

create table if not exists public.cad_acessos_pessoais (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  usuario_id    text,
  usuario_email text,
  acao          text not null,       -- ex.: consulta dos proprietários do lote, busca de pessoas, inclusão de pessoa
  alvo          text,                -- ex.: lote 15559, pessoa 12 (nunca o dado pessoal em si)
  feito_em      timestamptz not null default now()
);
comment on table public.cad_acessos_pessoais is 'Cadastro imobiliário — registro de consultas e alterações de dados pessoais, sem o dado em si (LGPD) (SGA)';
create index if not exists cad_acessos_pessoais_recente on public.cad_acessos_pessoais (cod_ibge, feito_em desc);
alter table public.cad_acessos_pessoais enable row level security;
revoke all on table public.cad_acessos_pessoais from anon, authenticated;

commit;

-- Conferência: sete tabelas, todas com RLS ligado
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('cad_permissoes', 'cad_pessoas', 'cad_lote_pessoas', 'cad_bic_campos', 'cad_bic', 'cad_bic_historico', 'cad_acessos_pessoais')
 order by 1;

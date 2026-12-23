-- SGA — Recadastramento, etapa 2: campos do BIC que o aplicativo preenche (F143: Planalto nº 47)
--
-- • rec_bic_campos: por município e entidade (lote ou edificação), quais campos do BIC (cad_bic_campos) o aplicativo de
--   recadastramento preenche. Uma linha por campo já marcado alguma vez; desmarcar muda `no_app`, não apaga a linha.
-- • rec_bic_envios: cada gravação do BIC feita pelo aplicativo em um lote do plano de trabalho: quem, quando, de qual
--   plano, quais campos mudaram (só as chaves, nunca o valor) e a posição do aparelho quando ele a envia.
--   O valor e o antes/depois ficam onde já ficavam: cad_bic e cad_bic_historico.
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rec_bic_campos (
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  entidade             text not null check (entidade in ('lote', 'edificacao')),
  chave                text not null check (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  no_app               boolean not null default true,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  primary key (cod_ibge, entidade, chave)
);
comment on table public.rec_bic_campos is 'Recadastramento — campos do BIC que o aplicativo preenche, por município e entidade (SGA, F143)';
alter table public.rec_bic_campos enable row level security;
revoke all on table public.rec_bic_campos from anon, authenticated;

create table if not exists public.rec_bic_envios (
  id          bigint generated always as identity primary key,
  cod_ibge    integer not null check (cod_ibge between 1000000 and 9999999),
  plano_id    bigint not null references public.rec_planos (id),
  lote_id     bigint not null,
  entidade    text not null check (entidade in ('lote', 'edificacao')),
  feicao_id   bigint not null,
  campos      text[] not null check (cardinality(campos) between 1 and 60),
  lon         double precision check (lon is null or lon between -180 and 180),
  lat         double precision check (lat is null or lat between -90 and 90),
  precisao_m  double precision check (precisao_m is null or precisao_m >= 0),
  por_email   text,
  em          timestamptz not null default now()
);
comment on table public.rec_bic_envios is 'Recadastramento — gravações do BIC feitas pelo aplicativo: quem, quando, plano, campos alterados (só as chaves) e posição do aparelho (SGA, F143)';
create index if not exists rec_bic_envios_lote on public.rec_bic_envios (plano_id, lote_id, em desc);
create index if not exists rec_bic_envios_mun on public.rec_bic_envios (cod_ibge, em desc);
alter table public.rec_bic_envios enable row level security;
revoke all on table public.rec_bic_envios from anon, authenticated;

commit;

-- Conferência: duas tabelas, as duas com RLS ligado
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('rec_bic_campos', 'rec_bic_envios')
 order by 1;

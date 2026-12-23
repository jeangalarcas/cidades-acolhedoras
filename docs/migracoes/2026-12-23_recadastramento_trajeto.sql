-- SGA — Recadastramento, etapa 3: trajeto do aparelho durante o preenchimento do BIC (F144: Planalto nº 75; Nova Prata NP44)
--
-- • rec_trajeto_pontos: as posições do aparelho do recadastrador enquanto o BIC de um lote do plano está aberto no
--   aplicativo com "Minha posição" ligada: plano, lote, quem, longitude e latitude (SIRGAS 2000 / WGS 84, graus),
--   precisão informada pelo aparelho, a hora do ponto e a hora em que o servidor o recebeu.
--   É dado de localização de uma pessoa: só o administrador e o próprio recadastrador o leem, pela API.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rec_trajeto_pontos (
  id          bigint generated always as identity primary key,
  cod_ibge    integer not null check (cod_ibge between 1000000 and 9999999),
  plano_id    bigint not null references public.rec_planos (id),
  lote_id     bigint not null,
  por_email   text not null check (char_length(por_email) between 3 and 254),
  lon         double precision not null check (lon between -180 and 180),
  lat         double precision not null check (lat between -90 and 90),
  precisao_m  double precision check (precisao_m is null or precisao_m >= 0),
  em          timestamptz not null,
  recebido_em timestamptz not null default now()
);
comment on table public.rec_trajeto_pontos is 'Recadastramento — posições do aparelho durante o preenchimento do BIC pelo aplicativo (dado de localização de pessoa; SGA, F144)';
create index if not exists rec_trajeto_pontos_visita on public.rec_trajeto_pontos (plano_id, lote_id, lower(por_email), em);
create index if not exists rec_trajeto_pontos_mun on public.rec_trajeto_pontos (cod_ibge, em desc);
alter table public.rec_trajeto_pontos enable row level security;
revoke all on table public.rec_trajeto_pontos from anon, authenticated;

commit;

-- Conferência: a tabela, com RLS ligado
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'rec_trajeto_pontos';

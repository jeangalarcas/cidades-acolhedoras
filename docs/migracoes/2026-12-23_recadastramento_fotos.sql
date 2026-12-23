-- SGA — Recadastramento, etapa 4: fotos tiradas pelo aplicativo e ligadas ao cadastro (F146: Planalto nº 55)
--
-- • rec_fotos: liga cada foto enviada pelo aplicativo de recadastramento ao plano, ao lote e ao alvo (o lote ou uma
--   edificação dele), com quem enviou, quando e a posição do aparelho (quando "Minha posição" estava ligada).
--   O arquivo em si é um anexo do cadastro (cad_anexos, bucket privado cadastro-anexos): por isso a foto aparece
--   também na ficha do lote ou da edificação, no painel.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rec_fotos (
  id          bigint generated always as identity primary key,
  cod_ibge    integer not null check (cod_ibge between 1000000 and 9999999),
  plano_id    bigint not null references public.rec_planos (id),
  lote_id     bigint not null,
  entidade    text not null check (entidade in ('lote', 'edificacao')),
  feicao_id   bigint not null,
  anexo_id    bigint not null unique references public.cad_anexos (id),
  lon         double precision check (lon between -180 and 180),
  lat         double precision check (lat between -90 and 90),
  precisao_m  double precision check (precisao_m is null or precisao_m >= 0),
  por_email   text not null check (char_length(por_email) between 3 and 254),
  em          timestamptz not null default now(),
  constraint rec_fotos_posicao check ((lon is null) = (lat is null))
);
comment on table public.rec_fotos is 'Recadastramento — fotos enviadas pelo aplicativo, ligadas ao plano, ao lote e ao anexo do cadastro (SGA, F146)';
create index if not exists rec_fotos_lote on public.rec_fotos (cod_ibge, lote_id, em desc);
create index if not exists rec_fotos_plano on public.rec_fotos (plano_id);
alter table public.rec_fotos enable row level security;
revoke all on table public.rec_fotos from anon, authenticated;

commit;

-- Conferência: a tabela, com RLS ligado
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'rec_fotos';

-- SGA — Geosserviços OGC do município: o que sai sem chave por WMS e WFS (item F031; Treze de Maio nº 39 a 41)
--
-- public.geo_servicos — uma linha por município: se o serviço atende sem chave (aberto) e quais camadas saem assim (camadas).
--   Sem linha, só atende com a chave da API de integração (public.int_chaves). O padrão é fechado.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, o WMS e o WFS atendem só com chave, e a janela avisa que a abertura ainda não foi habilitada.

begin;

create table if not exists public.geo_servicos (
  cod_ibge             integer primary key check (cod_ibge between 1000000 and 9999999),
  aberto               boolean not null default false,
  camadas              text[] not null default '{}' check (cardinality(camadas) <= 300),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.geo_servicos is 'Camadas que os geosserviços WMS e WFS do município servem sem chave, por escolha do administrador (SGA)';
alter table public.geo_servicos enable row level security;
revoke all on table public.geo_servicos from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'geo_servicos';

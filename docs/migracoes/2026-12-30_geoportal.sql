-- SGA — Geoportal da IDE municipal: metadados das camadas (item F012; Nova Prata NP55)
--
-- public.geo_metadados — uma linha por camada aberta nos geosserviços (geo_servicos.camadas) e uma linha '*' com o que vale para todas:
--   o que o administrador escreveu sobre a camada (dados), do qual sai o XML no Perfil MGB 2.0 (IBGE/DSG, 2021; ISO 19115-1 e 19115-3).
--   id é o identificador do metadado (metadataIdentifier) e não muda.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, o geoportal funciona sem os metadados.

begin;

create table if not exists public.geo_metadados (
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  camada               text not null check (camada = '*' or camada ~ '^[a-z0-9_]{1,40}$'),
  id                   uuid not null default gen_random_uuid() unique,
  dados                jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  primary key (cod_ibge, camada)
);
comment on table public.geo_metadados is 'Metadados das camadas do geoportal, escritos pelo administrador (SGA)';
alter table public.geo_metadados enable row level security;
revoke all on table public.geo_metadados from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'geo_metadados';

-- SGA · Camadas vetoriais do município: registros vinculados às feições (F038, parte 2: Luiziana nº 59)
-- "O sistema deverá permitir associar múltiplos registros de atributos a uma mesma feição, possibilitando listar e consultar
--  individualmente unidades ou outros registros vinculados."
--
-- Só CRIA: uma tabela, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe.
-- Pode ser executada mais de uma vez.
--
-- cam_registros: cada linha é um registro de atributos (por exemplo, uma unidade) ligado a uma feição de uma camada do município
--   (tabelas da migração 2026-12-25_camadas_vetoriais.sql): a identificação e os atributos dele em JSON.
--   Quando a feição é apagada (a exclusão da camada apaga as feições dela), os registros vão junto (ON DELETE CASCADE).

begin;

create table if not exists public.cam_registros (
  id                   bigint generated always as identity primary key,
  camada_id            bigint not null references public.cam_camadas (id),
  feicao_id            bigint not null references public.cam_feicoes (id) on delete cascade,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  rotulo               text not null check (char_length(rotulo) between 1 and 120),
  dados                jsonb not null default '{}'::jsonb,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cam_registros is 'Registros de atributos vinculados às feições das camadas vetoriais do município (SGA, F038)';
create index if not exists cam_registros_feicao on public.cam_registros (feicao_id, id);
create index if not exists cam_registros_camada on public.cam_registros (camada_id);

alter table public.cam_registros enable row level security;
revoke all on table public.cam_registros from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cam_registros';

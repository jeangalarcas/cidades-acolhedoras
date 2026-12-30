-- SGA · Modelos digitais de elevação guardados no sistema (F068: Luiziana nº 153 a 155; Planalto nº 4)
-- "importação e publicação de modelos digitais de elevação"; "gerar tiles de elevação em formato PNG com codificação Terrain-RGB".
--
-- Só CRIA: uma tabela, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
-- Depende de 2026-12-28_rasters.sql e 2026-12-28_rasters_processamento.sql.
--
-- ras_elevacao: o TIFF que é um modelo de elevação, e não uma imagem. A linha nasce na aprovação do processamento, com o tipo escolhido, e muda o que é
--   gerado: o COG fica com as altitudes e os tiles são PNG em Terrain-RGB. publicado diz se os usuários do município o veem.

begin;

create table if not exists public.ras_elevacao (
  raster_id            bigint primary key references public.ras_arquivos (id) on delete cascade,
  tipo                 text not null check (tipo in ('MDT', 'MDS')),
  fonte                text check (char_length(fonte) <= 200),
  datum_vertical       text check (char_length(datum_vertical) <= 80),
  minimo               double precision,     -- menor e maior altitude do arquivo, em metros; preenchidas no processamento
  maximo               double precision,
  epsg                 integer,              -- o sistema de coordenadas do COG gerado
  publicado            boolean not null default false,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.ras_elevacao is 'Modelos digitais de elevação (MDT/MDS) enviados pelo município e guardados no SGA (F068)';

alter table public.ras_elevacao enable row level security;
revoke all on table public.ras_elevacao from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname) as colunas
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'ras_elevacao';

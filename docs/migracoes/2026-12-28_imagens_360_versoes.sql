-- SGA · Versões das imagens 360° (F084: Luiziana nº 194; Treze de Maio nº 173)
-- "permitir múltiplas versões de imagens 360 em um mesmo projeto, por camada ou por conjunto de camadas".
--
-- Só CRIA: uma tabela, índice, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- i360_versoes: a que conjunto e versão (campanha) cada camada de imagens 360° pertence. Camadas do mesmo conjunto com o mesmo nome de versão formam uma versão
--   só (por exemplo, "Centro", versão "2026", com as camadas "Centro - ruas" e "Centro - praças"). Camada fora da tabela não tem versão.

begin;

create table if not exists public.i360_versoes (
  camada_id            bigint primary key references public.i360_camadas (id),
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  conjunto             text not null check (char_length(conjunto) between 2 and 80),
  versao               text not null check (char_length(versao) between 1 and 60),
  data_ref             date,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.i360_versoes is 'Imagens 360°: conjunto e versão (campanha) de cada camada (SGA, F084)';
create index if not exists i360_versoes_conjunto on public.i360_versoes (cod_ibge, lower(conjunto), lower(versao));

alter table public.i360_versoes enable row level security;
revoke all on table public.i360_versoes from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'i360_versoes';

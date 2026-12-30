-- SGA · Camada auxiliar de confrontantes do memorial descritivo (F132: Luiziana nº 360 e 361; Treze de Maio nº 324 e 325)
-- "configuração de camada auxiliar para confrontantes".
--
-- Só CRIA: uma tabela, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- mem_confrontantes: por município, a camada vetorial (linhas ou polígonos: faixas, rios, glebas sem cadastro, divisas informadas à mão) e o campo dela com o nome do
--   confrontante; até que distância da divisa ela vale; e se vem antes dos lotes ou só onde não há lote vizinho. Município fora da tabela não tem camada auxiliar.

begin;

create table if not exists public.mem_confrontantes (
  cod_ibge             integer primary key check (cod_ibge between 1000000 and 9999999),
  vetorial_id          bigint not null references public.cam_camadas (id),
  campo                text not null check (char_length(campo) between 1 and 200),
  alcance_m            numeric(5,2) not null default 1 check (alcance_m between 0.05 and 50),
  antes_dos_lotes      boolean not null default true,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.mem_confrontantes is 'Memorial descritivo: camada auxiliar de onde saem os confrontantes que não estão no cadastro (SGA, F132)';
create index if not exists mem_confrontantes_vetorial on public.mem_confrontantes (vetorial_id);

alter table public.mem_confrontantes enable row level security;
revoke all on table public.mem_confrontantes from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'mem_confrontantes';

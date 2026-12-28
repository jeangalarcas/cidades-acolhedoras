-- SGA · Pesquisa configurável do município (F072: Luiziana nº 162 a 165; Treze de Maio nº 152 a 155)
-- "configuração de campos de consulta"; "consultas dinâmicas em diferentes camadas"; "selecionar dinamicamente qual camada será utilizada como base de
-- consulta (ex.: imóveis), sem depender de padrão fixo de campos"; "mapear (associar) os campos de pesquisa aos campos reais da camada escolhida
-- (ex.: 'inscricao' -> 'insc_imob')".
--
-- Só CRIA: uma tabela, índice, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- cfg_pesquisas: uma pesquisa por linha. camada é a base da consulta: 'cad:<camada do cadastro>' ou 'mun:<id da camada do município>'.
--   campos: [{ rotulo, campo, modo }], o que a pessoa preenche e o campo real da camada em que o valor é procurado;
--   colunas: [{ rotulo, campo }], o que aparece no resultado.

begin;

create table if not exists public.cfg_pesquisas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 80),
  camada               text not null check (camada ~ '^(cad:[a-z]{2,20}|mun:[1-9][0-9]{0,14})$'),
  campos               jsonb not null check (jsonb_typeof(campos) = 'array'),
  colunas              jsonb not null check (jsonb_typeof(colunas) = 'array'),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cfg_pesquisas is 'Pesquisas configuradas pelo administrador: camada base, campos de busca ligados aos campos reais e colunas do resultado (SGA, F072)';
create unique index if not exists cfg_pesquisas_nome on public.cfg_pesquisas (cod_ibge, lower(nome));

alter table public.cfg_pesquisas enable row level security;
revoke all on table public.cfg_pesquisas from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cfg_pesquisas';

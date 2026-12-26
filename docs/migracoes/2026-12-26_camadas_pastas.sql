-- SGA · Camadas do município: pastas e subpastas (F039: Luiziana nº 64 a 67; Treze de Maio nº 77)
-- "configurar, por projeto, a apresentação das camadas em lista simples ou em pastas e subpastas hierárquicas, separando camadas base e
--  vetoriais"; "criar, renomear e excluir pastas e subpastas"; "preservar as camadas ao excluir uma pasta"; "impedir que uma pasta seja
--  movimentada para dentro dela mesma ou de suas próprias subpastas".
--
-- Só CRIA: três tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe.
-- Pode ser executada mais de uma vez.
--
-- cam_pastas: as pastas do município; o tipo separa a árvore das camadas vetoriais da árvore das camadas base; pai_id nulo é a raiz.
--   A camada vetorial aponta para a pasta dela pela coluna cam_camadas.pasta_id, que já existia (2026-12-25_camadas_vetoriais.sql).
-- cam_apresentacao: o modo de apresentação das camadas do município (lista simples ou pastas); sem linha, vale a lista.
-- cam_pasta_bases: a pasta de cada camada base do município (mapa_camadas_base não tem coluna de pasta).

begin;

create table if not exists public.cam_pastas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  tipo                 text not null default 'vetorial' check (tipo in ('vetorial', 'base')),
  nome                 text not null check (char_length(nome) between 1 and 80),
  pai_id               bigint references public.cam_pastas (id),
  ordem                integer not null default 0,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cam_pastas is 'Pastas e subpastas das camadas do município: uma árvore para as vetoriais e outra para as camadas base (SGA, F039)';
create unique index if not exists cam_pastas_nome on public.cam_pastas (cod_ibge, tipo, coalesce(pai_id, 0), lower(nome));
create index if not exists cam_pastas_pai on public.cam_pastas (pai_id);

create table if not exists public.cam_apresentacao (
  cod_ibge             integer primary key check (cod_ibge between 1000000 and 9999999),
  modo                 text not null default 'lista' check (modo in ('lista', 'pastas')),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cam_apresentacao is 'Modo de apresentação das camadas do município: lista simples ou pastas e subpastas (SGA, F039)';

create table if not exists public.cam_pasta_bases (
  base_id              bigint primary key references public.mapa_camadas_base (id) on delete cascade,
  pasta_id             bigint not null references public.cam_pastas (id) on delete cascade,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999)
);
comment on table public.cam_pasta_bases is 'Pasta de cada camada base do município (SGA, F039)';
create index if not exists cam_pasta_bases_pasta on public.cam_pasta_bases (pasta_id);

alter table public.cam_pastas enable row level security;
alter table public.cam_apresentacao enable row level security;
alter table public.cam_pasta_bases enable row level security;
revoke all on table public.cam_pastas from anon, authenticated;
revoke all on table public.cam_apresentacao from anon, authenticated;
revoke all on table public.cam_pasta_bases from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cam_pastas', 'cam_apresentacao', 'cam_pasta_bases') order by 1;

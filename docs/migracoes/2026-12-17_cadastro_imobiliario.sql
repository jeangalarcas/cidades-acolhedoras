-- SGA — Cadastro imobiliário: lotes, quadras e eixos de logradouro por município
-- Base da fase 3 (consulta cadastral, memorial descritivo, edição cartográfica).
--
-- • Uma linha por feição, sempre com o código IBGE do município (cod_ibge).
-- • Geometria em SIRGAS 2000 geográfico (EPSG:4674); áreas, distâncias e o
--   memorial são calculados no fuso UTM do lote (SIRGAS 2000 / UTM).
-- • "atributos" guarda as demais colunas do arquivo de origem, sem perder nada.
-- • As tabelas ficam fechadas para a API pública do Supabase (RLS ligado e sem
--   política; sem permissão para anon/authenticated). Só a API do SGA lê e grava,
--   e ela exige login.
--
-- Pode ser reexecutada sem dano: só cria o que falta e não apaga dados.

begin;

create table if not exists public.cad_quadras (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  nome          text,
  situacao      text,
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiPolygon, 4674) not null
);

create table if not exists public.cad_lotes (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  inscricao     text,
  cod_lote      text,
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiPolygon, 4674) not null
);

create table if not exists public.cad_logradouros (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  nome          text,
  tipo          text,
  situacao      text,
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiLineString, 4674) not null
);

comment on table public.cad_quadras     is 'Cadastro imobiliário — quadras por município (SGA fase 3)';
comment on table public.cad_lotes       is 'Cadastro imobiliário — lotes por município (SGA fase 3)';
comment on table public.cad_logradouros is 'Cadastro imobiliário — eixos de logradouro por município (SGA fase 3)';

-- Índices espaciais (GIST) e de consulta
create index if not exists cad_quadras_geom_gist     on public.cad_quadras     using gist (geom);
create index if not exists cad_lotes_geom_gist       on public.cad_lotes       using gist (geom);
create index if not exists cad_logradouros_geom_gist on public.cad_logradouros using gist (geom);

create index if not exists cad_quadras_mun_nome      on public.cad_quadras     (cod_ibge, nome);
create index if not exists cad_lotes_mun_inscricao   on public.cad_lotes       (cod_ibge, inscricao);
create index if not exists cad_lotes_mun_cod_lote    on public.cad_lotes       (cod_ibge, cod_lote);
create index if not exists cad_logradouros_mun_nome  on public.cad_logradouros (cod_ibge, nome);

-- Fechadas para a API pública do Supabase
alter table public.cad_quadras     enable row level security;
alter table public.cad_lotes       enable row level security;
alter table public.cad_logradouros enable row level security;

revoke all on table public.cad_quadras, public.cad_lotes, public.cad_logradouros from anon, authenticated;

commit;

-- Conferência
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cad_quadras', 'cad_lotes', 'cad_logradouros')
 order by 1;

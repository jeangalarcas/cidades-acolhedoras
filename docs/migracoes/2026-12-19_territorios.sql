-- SGA — Divisões territoriais do cadastro: bairros, distritos, setores e loteamentos (item F134)
--
-- Quatro tabelas de polígonos, uma por entidade, no mesmo molde das demais camadas do cadastro (código, nome,
-- atributos livres, origem e geometria em SIRGAS 2000, EPSG:4674). O loteamento tem ainda situação, ato de aprovação
-- e observação. A ligação com lotes, quadras, logradouros e edificações é espacial (pela posição), não por chave.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria tabelas e amplia a lista de camadas aceitas no histórico (troca do CHECK; nenhum registro é tocado).
--   Pode ser reexecutada sem dano.
-- • Sem esta migração, essas quatro camadas respondem 503 e o resto do cadastro segue como está.

begin;

create table if not exists public.cad_bairros (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  codigo        text,
  nome          text not null check (length(btrim(nome)) between 1 and 120),
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiPolygon, 4674) not null
);
comment on table public.cad_bairros is 'Cadastro — bairros do município (SGA)';
create index if not exists cad_bairros_geom on public.cad_bairros using gist (geom);
create index if not exists cad_bairros_mun  on public.cad_bairros (cod_ibge, nome);
alter table public.cad_bairros enable row level security;
revoke all on table public.cad_bairros from anon, authenticated;

create table if not exists public.cad_distritos (like public.cad_bairros including defaults including constraints including identity);
alter table public.cad_distritos drop constraint if exists cad_distritos_pkey;
alter table public.cad_distritos add constraint cad_distritos_pkey primary key (id);
comment on table public.cad_distritos is 'Cadastro — distritos do município (SGA)';
create index if not exists cad_distritos_geom on public.cad_distritos using gist (geom);
create index if not exists cad_distritos_mun  on public.cad_distritos (cod_ibge, nome);
alter table public.cad_distritos enable row level security;
revoke all on table public.cad_distritos from anon, authenticated;

create table if not exists public.cad_setores (like public.cad_bairros including defaults including constraints including identity);
alter table public.cad_setores drop constraint if exists cad_setores_pkey;
alter table public.cad_setores add constraint cad_setores_pkey primary key (id);
comment on table public.cad_setores is 'Cadastro — setores cadastrais do município (SGA)';
create index if not exists cad_setores_geom on public.cad_setores using gist (geom);
create index if not exists cad_setores_mun  on public.cad_setores (cod_ibge, nome);
alter table public.cad_setores enable row level security;
revoke all on table public.cad_setores from anon, authenticated;

create table if not exists public.cad_loteamentos (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  codigo        text,
  nome          text not null check (length(btrim(nome)) between 1 and 120),
  situacao      text check (situacao is null or situacao in ('regular', 'em_aprovacao', 'irregular', 'clandestino')),
  ato           text,
  observacao    text,
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiPolygon, 4674) not null
);
comment on table public.cad_loteamentos is 'Cadastro — loteamentos do município (SGA)';
create index if not exists cad_loteamentos_geom on public.cad_loteamentos using gist (geom);
create index if not exists cad_loteamentos_mun  on public.cad_loteamentos (cod_ibge, nome);
alter table public.cad_loteamentos enable row level security;
revoke all on table public.cad_loteamentos from anon, authenticated;

alter table public.cad_historico drop constraint if exists cad_historico_camada_check;
alter table public.cad_historico add constraint cad_historico_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes', 'zonas', 'bairros', 'distritos', 'setores', 'loteamentos'));

commit;

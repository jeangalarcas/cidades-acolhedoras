-- SGA — Planta Genérica de Valores, etapa 1: amostras de mercado, polos valorizantes e modelos de cálculo (F165 a F167)
--
-- • pgv_amostras: imóveis ofertados ou transacionados, marcados no mapa (ponto), com tipo, valor, área, data, fonte,
--   situação (pendente, validada, reprovada) e características livres; o valor unitário é calculado pelo banco.
--   Exclusão lógica (fica o registro, com quem excluiu e o motivo).
-- • pgv_polos: polos valorizantes (pontos), com exclusão lógica.
-- • pgv_modelos: cálculos salvos (polo, setor, forma da equação, filtros, amostras descartadas, equação e resultado) e,
--   quando aplicado às seções, o grupo do histórico do cadastro (para desfazer).
-- Nada de CUB, depreciação ou fatores nesta etapa: o cálculo usa só as amostras cadastradas.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria tabelas; não toca em nenhuma existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.pgv_amostras (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null,
  tipo               text not null check (length(btrim(tipo)) between 1 and 60),
  valor              numeric(16, 2) not null check (valor > 0),
  area_m2            numeric(14, 2) not null check (area_m2 > 0),
  valor_unitario     numeric(14, 2) generated always as (round(valor / area_m2, 2)) stored,
  data               date not null,
  fonte              text,
  situacao           text not null default 'pendente' check (situacao in ('pendente', 'validada', 'reprovada')),
  caracteristicas    jsonb not null default '{}'::jsonb,
  observacao         text,
  criado_por_email   text,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  excluida_em        timestamptz,
  excluida_por_email text,
  motivo_exclusao    text,
  geom               extensions.geometry(Point, 4674) not null
);
comment on table public.pgv_amostras is 'PGV — amostras de mercado imobiliário (SGA)';
create index if not exists pgv_amostras_geom on public.pgv_amostras using gist (geom);
create index if not exists pgv_amostras_mun  on public.pgv_amostras (cod_ibge, data);
alter table public.pgv_amostras enable row level security;
revoke all on table public.pgv_amostras from anon, authenticated;

create table if not exists public.pgv_polos (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null,
  nome               text not null check (length(btrim(nome)) between 1 and 120),
  observacao         text,
  criado_por_email   text,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  excluido_em        timestamptz,
  excluido_por_email text,
  motivo_exclusao    text,
  geom               extensions.geometry(Point, 4674) not null
);
comment on table public.pgv_polos is 'PGV — polos valorizantes (SGA)';
create index if not exists pgv_polos_geom on public.pgv_polos using gist (geom);
create index if not exists pgv_polos_mun  on public.pgv_polos (cod_ibge);
alter table public.pgv_polos enable row level security;
revoke all on table public.pgv_polos from anon, authenticated;

create table if not exists public.pgv_modelos (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null,
  nome               text not null check (length(btrim(nome)) between 1 and 120),
  polo_id            bigint not null references public.pgv_polos (id),
  setor_id           bigint,
  forma              text not null check (forma in ('linear', 'logaritmica')),
  limite_z           numeric(6, 2) not null default 2,
  filtros            jsonb not null default '{}'::jsonb,
  descartadas        bigint[] not null default '{}',
  parametros         jsonb not null,
  resumo_faces       jsonb,
  aplicado_grupo     uuid,
  aplicado_em        timestamptz,
  aplicado_por_email text,
  criado_por_email   text,
  criado_em          timestamptz not null default now()
);
comment on table public.pgv_modelos is 'PGV — modelos de cálculo salvos e aplicação às seções (SGA)';
create index if not exists pgv_modelos_mun on public.pgv_modelos (cod_ibge, criado_em desc);
alter table public.pgv_modelos enable row level security;
revoke all on table public.pgv_modelos from anon, authenticated;

commit;

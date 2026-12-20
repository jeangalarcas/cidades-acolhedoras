-- SGA — Cadastro rural e ITR, etapa 1 (F177 a F180: Planalto nº 218 a 229 e Nova Prata NP17)
--
-- • rur_imoveis: imóveis rurais com a geometria desenhada no mapa e os dados do imóvel, inclusive os códigos e a situação
--   no INCRA (SNCR, CCIR), no SIGEF e no CAR, como constam nos documentos (o sistema não confere formato que não conhece).
-- • rur_imovel_pessoas: proprietários, possuidores etc. do imóvel rural, com as mesmas pessoas do BIC (cad_pessoas) e as
--   mesmas regras: só o administrador e os técnicos responsáveis indicados veem e alteram dado pessoal.
-- • rur_categorias: categorias (zoneamento) do valor da terra nua — VTN por hectare e se a área é tributável, aproveitável e
--   efetivamente utilizada, no sentido do art. 10 da Lei nº 9.393/1996; os valores são cadastrados pelo administrador.
-- • rur_usos: geometrias de uso do solo, cada uma ligada a uma categoria (não se sobrepõem).
-- • rur_itr_config: faixas de área total (ha) e de grau de utilização (%), alíquotas de cada combinação e valor mínimo,
--   cadastrados pelo administrador; o sistema não traz tabela nenhuma.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rur_imoveis (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  codigo               text not null check (length(btrim(codigo)) between 1 and 40),
  denominacao          text check (length(denominacao) <= 200),
  nirf_cib             text check (length(nirf_cib) <= 40),
  incra_sncr           text check (length(incra_sncr) <= 40),
  ccir                 text check (length(ccir) <= 40),
  sigef                text check (length(sigef) <= 80),
  car_codigo           text check (length(car_codigo) <= 80),
  car_situacao         text check (length(car_situacao) <= 60),
  matricula            text check (length(matricula) <= 120),
  area_documental_ha   numeric(14, 4) check (area_documental_ha > 0),
  localidade           text check (length(localidade) <= 200),
  observacao           text,
  geom                 extensions.geometry(MultiPolygon, 4674) not null,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
comment on table public.rur_imoveis is 'Cadastro rural — imóveis rurais com geometria e dados de INCRA, SIGEF e CAR (SGA)';
create unique index if not exists rur_imoveis_codigo on public.rur_imoveis (cod_ibge, lower(btrim(codigo))) where excluido_em is null;
create index if not exists rur_imoveis_geom on public.rur_imoveis using gist (geom);
alter table public.rur_imoveis enable row level security;
revoke all on table public.rur_imoveis from anon, authenticated;

create table if not exists public.rur_imovel_pessoas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  imovel_id            bigint not null references public.rur_imoveis (id),
  pessoa_id            bigint not null references public.cad_pessoas (id),
  papel                text not null default 'proprietario' check (papel in ('proprietario', 'coproprietario', 'possuidor', 'usufrutuario', 'responsavel')),
  percentual           numeric(6, 3) check (percentual > 0 and percentual <= 100),
  observacao           text,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  encerrado_em         timestamptz,
  encerrado_por_email  text
);
comment on table public.rur_imovel_pessoas is 'Cadastro rural — pessoas ligadas a cada imóvel rural (dado pessoal: acesso restrito) (SGA)';
create index if not exists rur_imovel_pessoas_imovel on public.rur_imovel_pessoas (imovel_id) where encerrado_em is null;
alter table public.rur_imovel_pessoas enable row level security;
revoke all on table public.rur_imovel_pessoas from anon, authenticated;

create table if not exists public.rur_categorias (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 1 and 120),
  vtn_ha               numeric(14, 2) not null check (vtn_ha >= 0),
  tributavel           boolean not null default true,
  aproveitavel         boolean not null default true,
  utilizada            boolean not null default false,
  cor                  text check (cor ~ '^#[0-9a-fA-F]{6}$'),
  fonte                text,
  observacao           text,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text,
  check (not aproveitavel or tributavel), check (not utilizada or aproveitavel)
);
comment on table public.rur_categorias is 'Cadastro rural — categorias (zoneamento) do valor da terra nua, com VTN por hectare (SGA)';
create unique index if not exists rur_categorias_nome on public.rur_categorias (cod_ibge, lower(btrim(nome))) where excluido_em is null;
alter table public.rur_categorias enable row level security;
revoke all on table public.rur_categorias from anon, authenticated;

create table if not exists public.rur_usos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  categoria_id         bigint not null references public.rur_categorias (id),
  descricao            text check (length(descricao) <= 200),
  geom                 extensions.geometry(MultiPolygon, 4674) not null,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
comment on table public.rur_usos is 'Cadastro rural — geometrias de uso do solo, cada uma numa categoria do valor da terra nua (SGA)';
create index if not exists rur_usos_geom on public.rur_usos using gist (geom);
alter table public.rur_usos enable row level security;
revoke all on table public.rur_usos from anon, authenticated;

create table if not exists public.rur_itr_config (
  cod_ibge             integer primary key,
  faixas_area          jsonb not null default '[]'::jsonb check (jsonb_typeof(faixas_area) = 'array'),
  faixas_gu            jsonb not null default '[]'::jsonb check (jsonb_typeof(faixas_gu) = 'array'),
  aliquotas            jsonb not null default '[]'::jsonb check (jsonb_typeof(aliquotas) = 'array'),
  valor_minimo         numeric(14, 2) check (valor_minimo >= 0),
  base_legal           text,
  observacao           text,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.rur_itr_config is 'Cadastro rural — faixas de área e de grau de utilização, alíquotas e valor mínimo do ITR (SGA)';
alter table public.rur_itr_config enable row level security;
revoke all on table public.rur_itr_config from anon, authenticated;

commit;

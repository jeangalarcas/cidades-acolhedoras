-- SGA — Planta Genérica de Valores, etapa 2: parâmetros informados pelo administrador e configuração da simulação de IPTU
-- (F166: Planalto nº 28, 29, 30 e 43; F168: Planalto nº 37 a 42)
--
-- • pgv_cub: valor do CUB (R$/m²) do mês de referência por tipologia, tipo de estrutura e padrão da construção, com o
--   coeficiente adotado. O sistema não traz valor nenhum: cada linha é digitada pelo administrador, com a fonte.
-- • pgv_depreciacao: coeficiente de depreciação (multiplicador de 0 a 1) por estado de conservação e faixa de idade
--   aparente, digitado pelo administrador (nenhuma tabela pronta embutida).
-- • pgv_homogeneizacoes: fórmula de homogeneização (texto, avaliada pelo servidor com um avaliador próprio, sem eval),
--   tabelas de fatores por característica e as características do lote paradigma.
-- • pgv_config: de onde vêm, no cadastro, o IPTU atual, o uso do lote e os dados das edificações (campo do BIC ou atributo),
--   e o mês de referência do CUB. A simulação de IPTU não grava nada: não lança nem altera o cadastro.
-- Exclusão lógica nas três primeiras (fica o registro, com quem excluiu e o motivo).
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria tabelas; não toca em nenhuma existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.pgv_cub (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null,
  referencia         date not null check (extract(day from referencia) = 1),
  tipologia          text not null check (length(btrim(tipologia)) between 1 and 60),
  estrutura          text not null default '' check (length(estrutura) <= 60),
  padrao             text not null check (length(btrim(padrao)) between 1 and 60),
  valor_m2           numeric(14,2) not null check (valor_m2 > 0),
  coeficiente        numeric(10,4) not null default 1 check (coeficiente > 0 and coeficiente <= 100),
  fonte              text,
  observacao         text,
  criado_por_email   text,
  criado_em          timestamptz not null default now(),
  excluido_em        timestamptz,
  excluido_por_email text,
  motivo_exclusao    text
);
comment on table public.pgv_cub is 'PGV — CUB por mês de referência, tipologia, estrutura e padrão, informado pelo administrador (SGA)';
create index if not exists pgv_cub_mun on public.pgv_cub (cod_ibge, referencia);
create unique index if not exists pgv_cub_unico on public.pgv_cub (cod_ibge, referencia, lower(btrim(tipologia)), lower(btrim(estrutura)), lower(btrim(padrao))) where excluido_em is null;
alter table public.pgv_cub enable row level security;
revoke all on table public.pgv_cub from anon, authenticated;

create table if not exists public.pgv_depreciacao (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null,
  conservacao        text not null check (length(btrim(conservacao)) between 1 and 60),
  idade_de           integer not null check (idade_de between 0 and 500),
  idade_ate          integer check (idade_ate is null or (idade_ate >= idade_de and idade_ate <= 500)),
  coeficiente        numeric(8,4) not null check (coeficiente >= 0 and coeficiente <= 1),
  fonte              text,
  observacao         text,
  criado_por_email   text,
  criado_em          timestamptz not null default now(),
  excluido_em        timestamptz,
  excluido_por_email text,
  motivo_exclusao    text
);
comment on table public.pgv_depreciacao is 'PGV — coeficientes de depreciação por conservação e idade aparente, informados pelo administrador (SGA)';
create index if not exists pgv_depreciacao_mun on public.pgv_depreciacao (cod_ibge);
alter table public.pgv_depreciacao enable row level security;
revoke all on table public.pgv_depreciacao from anon, authenticated;

create table if not exists public.pgv_homogeneizacoes (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 1 and 120),
  formula              text not null check (length(formula) between 1 and 1000),
  fatores              jsonb not null default '{}'::jsonb check (jsonb_typeof(fatores) = 'object'),
  paradigma            jsonb not null default '{}'::jsonb check (jsonb_typeof(paradigma) = 'object'),
  observacao           text,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
comment on table public.pgv_homogeneizacoes is 'PGV — fórmulas de homogeneização, fatores e lote paradigma, informados pelo administrador (SGA)';
create index if not exists pgv_homogeneizacoes_mun on public.pgv_homogeneizacoes (cod_ibge);
alter table public.pgv_homogeneizacoes enable row level security;
revoke all on table public.pgv_homogeneizacoes from anon, authenticated;

create table if not exists public.pgv_config (
  cod_ibge             integer primary key,
  iptu_atual           jsonb check (iptu_atual is null or jsonb_typeof(iptu_atual) = 'object'),
  uso                  jsonb check (uso is null or jsonb_typeof(uso) = 'object'),
  edificacao           jsonb not null default '{}'::jsonb check (jsonb_typeof(edificacao) = 'object'),
  cub_referencia       date check (cub_referencia is null or extract(day from cub_referencia) = 1),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.pgv_config is 'PGV — origem do IPTU atual, do uso e dos dados das edificações para a simulação de IPTU (SGA)';
alter table public.pgv_config enable row level security;
revoke all on table public.pgv_config from anon, authenticated;

commit;

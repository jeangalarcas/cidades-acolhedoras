-- SGA — Planta Genérica de Valores, etapa 4: avaliação de imóvel e homogeneização por tipo (F172 e F173: Planalto nº 203 a 212)
--
-- • pgv_avaliacoes: avaliações de um imóvel (o avaliando) pelas amostras de mercado dentro de um perímetro de interesse
--   desenhado no mapa (polígono ou raio). Guarda o estado atual (dados do avaliando, perímetro, filtros, homogeneização,
--   limites, amostras descartadas) e o último resultado calculado. Exclusão lógica (quem excluiu e o motivo).
-- • pgv_avaliacao_versoes: cada gravação de uma avaliação vira uma versão, que não muda depois: ao alterar o avaliando ou o
--   perímetro e recalcular, a versão anterior continua guardada como estava.
-- • pgv_hom_tipos: qual homogeneização (fórmula e fatores) vale para cada tipo de imóvel, quando o cálculo pede "por tipo".
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.pgv_avaliacoes (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  titulo               text not null check (length(btrim(titulo)) between 1 and 120),
  lote_id              bigint,
  versao               integer not null default 1 check (versao >= 1),
  dados                jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  resultado            jsonb,
  ponto                extensions.geometry(Point, 4674) not null,
  perimetro            extensions.geometry(MultiPolygon, 4674) not null,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
comment on table public.pgv_avaliacoes is 'PGV — avaliações de imóvel pelas amostras de mercado num perímetro de interesse (SGA)';
create index if not exists pgv_avaliacoes_mun on public.pgv_avaliacoes (cod_ibge, atualizado_em desc) where excluido_em is null;
alter table public.pgv_avaliacoes enable row level security;
revoke all on table public.pgv_avaliacoes from anon, authenticated;

create table if not exists public.pgv_avaliacao_versoes (
  id                   bigint generated always as identity primary key,
  avaliacao_id         bigint not null references public.pgv_avaliacoes (id),
  cod_ibge             integer not null,
  versao               integer not null check (versao >= 1),
  titulo               text not null,
  lote_id              bigint,
  dados                jsonb not null check (jsonb_typeof(dados) = 'object'),
  resultado            jsonb,
  ponto                extensions.geometry(Point, 4674) not null,
  perimetro            extensions.geometry(MultiPolygon, 4674) not null,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  unique (avaliacao_id, versao)
);
comment on table public.pgv_avaliacao_versoes is 'PGV — versões gravadas de cada avaliação, que não mudam depois (SGA)';
alter table public.pgv_avaliacao_versoes enable row level security;
revoke all on table public.pgv_avaliacao_versoes from anon, authenticated;

create table if not exists public.pgv_hom_tipos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  tipo                 text not null check (length(btrim(tipo)) between 1 and 60),
  chave                text not null check (length(chave) between 1 and 80),
  homogeneizacao_id    bigint not null references public.pgv_homogeneizacoes (id),
  criado_por_email     text,
  criado_em            timestamptz not null default now()
);
comment on table public.pgv_hom_tipos is 'PGV — homogeneização (fórmula e fatores) de cada tipo de imóvel (SGA)';
create unique index if not exists pgv_hom_tipos_chave on public.pgv_hom_tipos (cod_ibge, chave);
alter table public.pgv_hom_tipos enable row level security;
revoke all on table public.pgv_hom_tipos from anon, authenticated;

commit;

-- SGA — Planta Genérica de Valores, etapa 3: tipologias de amostra com campos configuráveis (F170: Planalto nº 197 e 198)
--
-- • pgv_tipologias: tipos de imóvel (lote, casa, apartamento, sala comercial…) cadastrados pelo administrador, cada um com a
--   lista de campos da amostra (nome, tipo texto/número/lista, opções da lista, obrigatório). Os valores continuam guardados
--   em pgv_amostras.caracteristicas, com o nome do campo, o mesmo usado na fórmula de homogeneização.
--   Amostras antigas e tipos sem tipologia seguem com características livres. Exclusão lógica (quem excluiu e o motivo).
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não toca em nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.pgv_tipologias (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 1 and 60),
  campos               jsonb not null default '[]'::jsonb check (jsonb_typeof(campos) = 'array'),
  observacao           text,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
comment on table public.pgv_tipologias is 'PGV — tipologias de amostra e os campos de cada uma, definidos pelo administrador (SGA)';
create unique index if not exists pgv_tipologias_nome on public.pgv_tipologias (cod_ibge, lower(btrim(nome))) where excluido_em is null;
alter table public.pgv_tipologias enable row level security;
revoke all on table public.pgv_tipologias from anon, authenticated;

commit;

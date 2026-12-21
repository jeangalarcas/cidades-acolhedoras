-- SGA — Recadastramento, etapa 1: plano de trabalho por recadastrador (F142: Planalto nº 44, 45, 46 e 56)
--
-- • rec_planos: plano de trabalho do município, ligado a um recadastrador (e-mail de login, como os técnicos responsáveis),
--   com nome, descrição, prazo e situação (aberto ou concluído). Exclusão lógica, com quem excluiu e o motivo.
-- • rec_plano_lotes: os lotes do plano e a etapa de cada um (pendente, visitado, sem acesso, vetorizado, recadastrado).
--   O lote não tem chave estrangeira para cad_lotes: lote retirado do cadastro continua no plano, marcado na tela.
--   Um lote fica em um só plano aberto por vez (índice único parcial em `ativo`).
-- • rec_eventos: cada inclusão, retirada e mudança de etapa, com quem, quando, a observação e a posição do aparelho
--   quando a tela a envia (base do gráfico de andamento e do histórico).
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rec_planos (
  id                  bigint generated always as identity primary key,
  cod_ibge            integer not null check (cod_ibge between 1000000 and 9999999),
  nome                text not null check (char_length(nome) between 2 and 120),
  descricao           text check (descricao is null or char_length(descricao) <= 1000),
  recadastrador_email text not null check (char_length(recadastrador_email) between 3 and 254),
  prazo               date,
  situacao            text not null default 'aberto' check (situacao in ('aberto', 'concluido')),
  criado_por_email    text,
  criado_em           timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em       timestamptz not null default now(),
  excluido_em         timestamptz,
  excluido_por_email  text,
  excluido_motivo     text
);
create index if not exists rec_planos_mun on public.rec_planos (cod_ibge, lower(recadastrador_email)) where excluido_em is null;
comment on table public.rec_planos is 'Recadastramento — plano de trabalho por recadastrador (SGA, F142)';

create table if not exists public.rec_plano_lotes (
  plano_id            bigint not null references public.rec_planos (id),
  lote_id             bigint not null,
  cod_ibge            integer not null,
  etapa               text not null default 'pendente' check (etapa in ('pendente', 'visitado', 'sem_acesso', 'vetorizado', 'recadastrado')),
  observacao          text check (observacao is null or char_length(observacao) <= 500),
  ativo               boolean not null default true,
  incluido_em         timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em       timestamptz not null default now(),
  primary key (plano_id, lote_id)
);
create unique index if not exists rec_plano_lotes_ativo on public.rec_plano_lotes (cod_ibge, lote_id) where ativo;
comment on table public.rec_plano_lotes is 'Recadastramento — lotes do plano de trabalho e a etapa de cada um (SGA, F142)';

create table if not exists public.rec_eventos (
  id                  bigint generated always as identity primary key,
  plano_id            bigint not null references public.rec_planos (id),
  lote_id             bigint,
  tipo                text not null check (tipo in ('inclusao', 'retirada', 'etapa', 'plano')),
  etapa_anterior      text,
  etapa_nova          text,
  observacao          text check (observacao is null or char_length(observacao) <= 500),
  lon                 double precision check (lon is null or lon between -180 and 180),
  lat                 double precision check (lat is null or lat between -90 and 90),
  precisao_m          real check (precisao_m is null or precisao_m >= 0),
  por_email           text,
  em                  timestamptz not null default now()
);
create index if not exists rec_eventos_plano on public.rec_eventos (plano_id, em);
comment on table public.rec_eventos is 'Recadastramento — histórico do plano: inclusões, retiradas e mudanças de etapa (SGA, F142)';

alter table public.rec_planos enable row level security;
alter table public.rec_plano_lotes enable row level security;
alter table public.rec_eventos enable row level security;
revoke all on table public.rec_planos, public.rec_plano_lotes, public.rec_eventos from anon, authenticated;

commit;

-- Conferência: as três tabelas com RLS ligado e sem permissão para anon/authenticated
select c.relname as tabela, c.relrowsecurity as rls,
       has_table_privilege('anon', 'public.' || c.relname, 'select') as anon_le,
       has_table_privilege('authenticated', 'public.' || c.relname, 'select') as logado_le
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('rec_planos', 'rec_plano_lotes', 'rec_eventos')
 order by 1;

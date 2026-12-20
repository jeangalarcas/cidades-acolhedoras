-- SGA — Processo digital e fluxos, etapa 1 (F152 a F155: Planalto nº 91 a 103 e 120 a 132; Nova Prata NP26, NP28, NP51)
--
-- • proc_equipes: equipes de trabalho (nome e e-mails dos membros), usadas nas etapas dos fluxos.
-- • proc_categorias: categorias e subcategorias dos fluxos, com cor, ícone (PNG ou JPEG) e se é privada (só a equipe vê no
--   aplicativo) ou pública.
-- • proc_grupos: grupos de perguntas configurados antes, que entram nos formulários em sequência.
-- • proc_formularios: formulários configuráveis (campos de texto com ou sem máscara, múltipla e única escolha, arquivo,
--   data, ponto no mapa e cadastro imobiliário), com obrigatoriedade e permissões.
-- • proc_fluxos e proc_fluxo_versoes: fluxos de trabalho desenhados no editor BPMN (XML BPMN 2.0), com as propriedades de
--   cada etapa (cor, equipe, quem vê, tempo médio, formulário e obrigatoriedade dos campos, temporizador e encerramento
--   deferido/indeferido); ativar um fluxo grava uma versão (o rascunho pode ser alterado sem mexer na versão ativa).
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.proc_equipes (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null,
  descricao            text,
  membros              text[] not null default '{}',
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text
);
comment on table public.proc_equipes is 'Processo digital — equipes de trabalho dos fluxos (SGA)';
create unique index if not exists proc_equipes_nome on public.proc_equipes (cod_ibge, lower(btrim(nome))) where excluido_em is null;
alter table public.proc_equipes enable row level security;
revoke all on table public.proc_equipes from anon, authenticated;

create table if not exists public.proc_categorias (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null,
  pai_id               bigint references public.proc_categorias (id),
  cor                  text,
  privada              boolean not null default false,
  ordem                integer not null default 0,
  icone                bytea,
  icone_tipo           text check (icone_tipo in ('image/png', 'image/jpeg')),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text
);
comment on table public.proc_categorias is 'Processo digital — categorias e subcategorias dos fluxos (SGA)';
create unique index if not exists proc_categorias_nome on public.proc_categorias (cod_ibge, coalesce(pai_id, 0), lower(btrim(nome))) where excluido_em is null;
alter table public.proc_categorias enable row level security;
revoke all on table public.proc_categorias from anon, authenticated;

create table if not exists public.proc_grupos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null,
  descricao            text,
  campos               jsonb not null default '[]',
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text
);
comment on table public.proc_grupos is 'Processo digital — grupos de perguntas reutilizáveis nos formulários (SGA)';
create unique index if not exists proc_grupos_nome on public.proc_grupos (cod_ibge, lower(btrim(nome))) where excluido_em is null;
alter table public.proc_grupos enable row level security;
revoke all on table public.proc_grupos from anon, authenticated;

create table if not exists public.proc_formularios (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null,
  descricao            text,
  itens                jsonb not null default '[]',
  permissoes           jsonb not null default '{"ver": [], "preencher": []}',
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text
);
comment on table public.proc_formularios is 'Processo digital — formulários configuráveis (SGA)';
create unique index if not exists proc_formularios_nome on public.proc_formularios (cod_ibge, lower(btrim(nome))) where excluido_em is null;
alter table public.proc_formularios enable row level security;
revoke all on table public.proc_formularios from anon, authenticated;

create table if not exists public.proc_fluxos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null,
  descricao            text,
  categoria_id         bigint references public.proc_categorias (id),
  perfis               text[] not null default '{}',
  xml                  text,
  propriedades         jsonb not null default '{}',
  modelo               jsonb not null default '{}',
  versao_ativa         integer,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.proc_fluxos is 'Processo digital — fluxos de trabalho (rascunho em edição e versão ativa) (SGA)';
create unique index if not exists proc_fluxos_nome on public.proc_fluxos (cod_ibge, lower(btrim(nome))) where excluido_em is null;
alter table public.proc_fluxos enable row level security;
revoke all on table public.proc_fluxos from anon, authenticated;

create table if not exists public.proc_fluxo_versoes (
  id                   bigint generated always as identity primary key,
  fluxo_id             bigint not null references public.proc_fluxos (id),
  versao               integer not null,
  nome                 text not null,
  categoria_id         bigint,
  perfis               text[] not null default '{}',
  xml                  text not null,
  propriedades         jsonb not null,
  modelo               jsonb not null,
  ativado_por_email    text,
  ativado_em           timestamptz not null default now(),
  unique (fluxo_id, versao)
);
comment on table public.proc_fluxo_versoes is 'Processo digital — versões ativadas de cada fluxo (o que os processos seguem) (SGA)';
alter table public.proc_fluxo_versoes enable row level security;
revoke all on table public.proc_fluxo_versoes from anon, authenticated;

commit;

-- SGA — Processo digital, etapa 2: solicitações que seguem os fluxos ativos (F152, F153, F154, F156, F159 e F160)
--
-- • proc_solicitacoes: cada solicitação aberta num fluxo ativo; segue a versão ativa do momento em que foi aberta. Guarda a
--   etapa em que está (e desde quando), a equipe e o analista dela, o prazo do temporizador da etapa e a fase para onde vai
--   quando o prazo vence, o requerente (dados pessoais), observações, a posição no mapa (do campo de mapa ou do lote
--   escolhido) e o encerramento (deferido ou indeferido).
-- • proc_solic_respostas: respostas do formulário de cada etapa (com o texto usado na pesquisa por qualquer campo; o que
--   tem máscara de CPF ou telefone fica num texto à parte, pesquisado só por quem vê dados pessoais).
-- • proc_solic_eventos: histórico (abertura, envio, tramitação, temporizador, encaminhamento, liberação, transferência,
--   mudança manual de fase, encerramento).
-- • proc_solic_arquivos: arquivos PDF ou JPEG enviados nos campos de arquivo (no bucket privado de anexos).
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.proc_solicitacoes (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  fluxo_id             bigint not null references public.proc_fluxos (id),
  versao               integer not null,
  categoria_id         bigint,
  situacao             text not null default 'rascunho' check (situacao in ('rascunho', 'andamento', 'encerrada')),
  etapa_id             text,
  etapa_desde          timestamptz,
  equipe_id            bigint,
  analista_email       text,
  prazo_em             timestamptz,
  prazo_destino        text,
  resultado            text check (resultado in ('deferido', 'indeferido')),
  requerente_nome      text,
  requerente_cpf       text,
  requerente_telefone  text,
  requerente_email     text,
  observacoes          text,
  geom                 extensions.geometry(Point, 4674),
  aberta_por_email     text,
  aberta_em            timestamptz not null default now(),
  enviada_em           timestamptz,
  atualizada_em        timestamptz not null default now(),
  encerrada_em         timestamptz
);
comment on table public.proc_solicitacoes is 'Processo digital — solicitações que seguem a versão ativa de um fluxo (SGA)';
create index if not exists proc_solic_situacao on public.proc_solicitacoes (cod_ibge, situacao);
create index if not exists proc_solic_analista on public.proc_solicitacoes (cod_ibge, analista_email);
create index if not exists proc_solic_prazo on public.proc_solicitacoes (prazo_em) where situacao = 'andamento';
create index if not exists proc_solic_geom_gist on public.proc_solicitacoes using gist (geom);
alter table public.proc_solicitacoes enable row level security;
revoke all on table public.proc_solicitacoes from anon, authenticated;

create table if not exists public.proc_solic_respostas (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  etapa_id             text not null,
  formulario_id        bigint,
  valores              jsonb not null default '{}',
  busca                text,
  busca_pessoal        text,
  enviado_por_email    text,
  enviado_em           timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  unique (solicitacao_id, etapa_id)
);
comment on table public.proc_solic_respostas is 'Processo digital — respostas do formulário de cada etapa de uma solicitação (SGA)';
alter table public.proc_solic_respostas enable row level security;
revoke all on table public.proc_solic_respostas from anon, authenticated;

create table if not exists public.proc_solic_eventos (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  tipo                 text not null,
  de_etapa             text,
  para_etapa           text,
  de_analista          text,
  para_analista        text,
  texto                text,
  por_email            text,
  em                   timestamptz not null default now()
);
comment on table public.proc_solic_eventos is 'Processo digital — histórico de cada solicitação (SGA)';
create index if not exists proc_solic_eventos_solic on public.proc_solic_eventos (solicitacao_id, id);
alter table public.proc_solic_eventos enable row level security;
revoke all on table public.proc_solic_eventos from anon, authenticated;

create table if not exists public.proc_solic_arquivos (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  cod_ibge             integer not null,
  etapa_id             text not null,
  campo                text not null,
  nome                 text not null,
  tipo                 text not null,
  tamanho              integer not null,
  caminho              text not null unique,
  enviado_por_email    text,
  enviado_em           timestamptz not null default now()
);
comment on table public.proc_solic_arquivos is 'Processo digital — arquivos PDF ou JPEG enviados nos formulários das solicitações (SGA)';
create index if not exists proc_solic_arquivos_solic on public.proc_solic_arquivos (solicitacao_id);
alter table public.proc_solic_arquivos enable row level security;
revoke all on table public.proc_solic_arquivos from anon, authenticated;

commit;

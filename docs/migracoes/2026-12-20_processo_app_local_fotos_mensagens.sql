-- SGA — Aplicativo do cidadão, etapa 1: local no mapa, fotos e mensagens das solicitações (F148, F149, F150;
-- Planalto nº 144 a 150, 153, 156 a 159 e 161)
--
-- • proc_solic_locais: o local da solicitação marcado no mapa (marcador que a pessoa arrasta) e o endereço de referência,
--   sugerido pelo cadastro de logradouros e bairros do município ou digitado. Um por solicitação.
-- • proc_solic_fotos: fotos da solicitação (JPEG ou PNG pelo conteúdo, no bucket privado de anexos), com largura e altura.
--   Exclusão lógica (fica o registro, com quem excluiu).
-- • proc_solic_mensagens: mensagens entre o requerente e a prefeitura (também depois de encerrada) e mensagens internas,
--   só entre analistas (privada). O requerente nunca escreve mensagem privada.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.proc_solic_locais (
  solicitacao_id       bigint primary key references public.proc_solicitacoes (id),
  geom                 extensions.geometry(Point, 4674) not null,
  endereco             text,
  endereco_origem      text check (endereco_origem in ('cadastro', 'digitado')),
  atualizado_por       text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.proc_solic_locais is 'Processo digital — local da solicitação marcado no mapa e endereço de referência (SGA)';
create index if not exists proc_solic_locais_geom_gist on public.proc_solic_locais using gist (geom);
alter table public.proc_solic_locais enable row level security;
revoke all on table public.proc_solic_locais from anon, authenticated;

create table if not exists public.proc_solic_fotos (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  cod_ibge             integer not null,
  nome                 text not null,
  tipo                 text not null check (tipo in ('image/jpeg', 'image/png')),
  tamanho              integer not null,
  largura              integer,
  altura               integer,
  caminho              text not null unique,
  enviado_por_email    text,
  enviado_em           timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por         text
);
comment on table public.proc_solic_fotos is 'Processo digital — fotos das solicitações (SGA)';
create index if not exists proc_solic_fotos_solic on public.proc_solic_fotos (solicitacao_id, id);
alter table public.proc_solic_fotos enable row level security;
revoke all on table public.proc_solic_fotos from anon, authenticated;

create table if not exists public.proc_solic_mensagens (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  cod_ibge             integer not null,
  autor                text not null check (autor in ('requerente', 'analista')),
  autor_email          text,
  privada              boolean not null default false,
  texto                text not null check (length(texto) between 1 and 2000),
  em                   timestamptz not null default now(),
  check (not (privada and autor = 'requerente'))
);
comment on table public.proc_solic_mensagens is 'Processo digital — mensagens entre o requerente e a prefeitura e mensagens internas dos analistas (SGA)';
create index if not exists proc_solic_mensagens_solic on public.proc_solic_mensagens (solicitacao_id, id);
alter table public.proc_solic_mensagens enable row level security;
revoke all on table public.proc_solic_mensagens from anon, authenticated;

commit;

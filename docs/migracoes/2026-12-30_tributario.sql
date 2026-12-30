-- SGA — Integração com o sistema tributário (item F137; Planalto nº 173 a 179, Nova Prata NP48)
--
-- public.trib_config    — uma linha por município: ligada ou não, data de início, prioridade e o webservice do fornecedor do sistema
--                         tributário (endereço, método, cabeçalhos, corpo e como ler a resposta), com a correspondência dos campos.
-- public.trib_cadastros — a situação de cada lote na integração: pendente, atualizado ou erro; e se ele é prioritário.
-- public.trib_eventos   — cada envio e cada mudança de situação ou de prioridade: quando, por quem e o que o sistema tributário respondeu.
--
-- • A credencial do webservice NÃO fica no banco: só nas variáveis de ambiente do servidor (TRIBUTARIO_SEGREDO_<código IBGE>).
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano. Sem ela, as rotas respondem 503.

begin;

create table if not exists public.trib_config (
  cod_ibge             integer primary key check (cod_ibge between 1000000 and 9999999),
  ativo                boolean not null default false,
  inicio               date,
  prioridade           text not null default 'primeiro' check (prioridade in ('primeiro', 'somente')),
  envio                jsonb not null default '{}'::jsonb check (jsonb_typeof(envio) = 'object'),
  consulta             jsonb not null default '{}'::jsonb check (jsonb_typeof(consulta) = 'object'),
  campos               jsonb not null default '[]'::jsonb check (jsonb_typeof(campos) = 'array'),
  varrido_ate          timestamptz,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  constraint trib_config_inicio check (not ativo or inicio is not null)
);
comment on table public.trib_config is 'Integração tributária: webservice, correspondência dos campos, início e prioridade por município (SGA, F137)';
alter table public.trib_config enable row level security;
revoke all on table public.trib_config from anon, authenticated;

create table if not exists public.trib_cadastros (
  cod_ibge     integer not null check (cod_ibge between 1000000 and 9999999),
  lote_id      bigint not null,
  estado       text check (estado in ('pendente', 'atualizado', 'erro')),
  prioritario  boolean not null default false,
  desde        timestamptz not null default now(),
  tentativas   integer not null default 0 check (tentativas >= 0),
  proxima_em   timestamptz,
  enviado_em   timestamptz,
  protocolo    text check (protocolo is null or length(protocolo) <= 200),
  mensagem     text check (mensagem is null or length(mensagem) <= 400),
  em_envio_ate timestamptz,
  primary key (cod_ibge, lote_id)
);
comment on table public.trib_cadastros is 'Integração tributária: estado de cada cadastro imobiliário (pendente, atualizado, erro) e prioridade (SGA, F137)';
create index if not exists trib_cadastros_fila on public.trib_cadastros (cod_ibge, prioritario desc, desde) where estado in ('pendente', 'erro');
alter table public.trib_cadastros enable row level security;
revoke all on table public.trib_cadastros from anon, authenticated;

create table if not exists public.trib_eventos (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null check (cod_ibge between 1000000 and 9999999),
  lote_id   bigint not null,
  evento    text not null check (evento in ('enviado', 'erro', 'pendente', 'prioritario', 'comum')),
  http      integer,
  protocolo text check (protocolo is null or length(protocolo) <= 200),
  mensagem  text check (mensagem is null or length(mensagem) <= 400),
  por_email text,
  em        timestamptz not null default now()
);
comment on table public.trib_eventos is 'Integração tributária: envios e mudanças de situação de cada cadastro (SGA, F137)';
create index if not exists trib_eventos_lote on public.trib_eventos (cod_ibge, lote_id, em desc);
alter table public.trib_eventos enable row level security;
revoke all on table public.trib_eventos from anon, authenticated;

commit;

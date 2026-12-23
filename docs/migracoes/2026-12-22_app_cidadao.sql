-- SGA — Aplicativo do cidadão: conta, perfil e camadas (F147; Planalto nº 139 a 142 e 151; Nova Prata NP35 a NP37).
--
-- public.cid_config        — por município: se a criação de conta pelo aplicativo está aberta e o limite por endereço IP.
-- public.cid_pedidos       — registro dos pedidos de conta (e-mail, endereço IP, resultado), para o limite e para o administrador ver.
-- public.cid_perfis        — perfil do cidadão (nome, data de nascimento e celular), ligado ao usuário do Supabase Auth.
--                            O e-mail e a senha ficam só no Supabase Auth; o SGA não guarda nem recebe senha.
-- public.cid_solicitacoes  — pedidos de serviço ligados à conta, para a lista "Minhas solicitações" valer em outro aparelho.
-- public.app_camadas       — camadas que o administrador escolheu para o aplicativo (do cadastro ou camadas base do município).
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, o aplicativo segue como antes (sem conta e sem camadas) e as rotas novas respondem 503.

begin;

create table if not exists public.cid_config (
  cod_ibge       integer primary key,
  conta_aberta   boolean not null default false,
  limite_por_ip  integer not null default 5 check (limite_por_ip between 1 and 100),
  periodo_dias   integer not null default 30 check (periodo_dias between 1 and 365),
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);

create table if not exists public.cid_pedidos (
  id         bigint generated always as identity primary key,
  cod_ibge   integer not null,
  email      text not null,
  ip         text not null,
  resultado  text not null check (resultado in ('convidado', 'existente', 'falha')),
  detalhe    text,
  criado_em  timestamptz not null default now()
);
create index if not exists cid_pedidos_ip_idx on public.cid_pedidos (cod_ibge, ip, criado_em);

create table if not exists public.cid_perfis (
  usuario_id     text primary key,
  cod_ibge       integer not null,
  nome           text not null check (length(btrim(nome)) between 2 and 120),
  nascimento     date check (nascimento is null or nascimento >= date '1900-01-01'),
  celular        text check (celular is null or celular ~ '^[0-9]{10,11}$'),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index if not exists cid_perfis_ibge_idx on public.cid_perfis (cod_ibge);

create table if not exists public.cid_solicitacoes (
  usuario_id      text not null,
  solicitacao_id  bigint not null,
  cod_ibge        integer not null,
  vinculada_em    timestamptz not null default now(),
  primary key (usuario_id, solicitacao_id)
);
create index if not exists cid_solicitacoes_sol_idx on public.cid_solicitacoes (solicitacao_id);

create table if not exists public.app_camadas (
  id          bigint generated always as identity primary key,
  cod_ibge    integer not null,
  ordem       integer not null,
  tipo        text not null check (tipo in ('cadastro', 'base')),
  camada      text,
  base_id     bigint,
  nome        text not null check (length(btrim(nome)) between 2 and 60),
  ligada      boolean not null default false,
  criado_por  text,
  criado_em   timestamptz not null default now(),
  check ((tipo = 'cadastro' and camada is not null and base_id is null) or (tipo = 'base' and base_id is not null and camada is null))
);
create index if not exists app_camadas_ibge_idx on public.app_camadas (cod_ibge, ordem);

alter table public.cid_config        enable row level security;
alter table public.cid_pedidos       enable row level security;
alter table public.cid_perfis        enable row level security;
alter table public.cid_solicitacoes  enable row level security;
alter table public.app_camadas       enable row level security;

revoke all on public.cid_config, public.cid_pedidos, public.cid_perfis, public.cid_solicitacoes, public.app_camadas from anon, authenticated;

commit;

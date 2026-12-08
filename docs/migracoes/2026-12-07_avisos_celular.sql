-- SGA — Avisos oficiais no celular (Web Push)
-- Aplicar UMA vez no projeto Supabase do SGA (SQL Editor). Pode ser reexecutado sem dano.

-- Esquema fora de "public": não é exposto pela API do Supabase e não entra no
-- backup semanal (pg_dump --schema=public), que fica como artefato do GitHub.
create schema if not exists sga_privado;
revoke all on schema sga_privado from public, anon, authenticated;

-- Par de chaves VAPID. O servidor gera na primeira vez que precisar.
create table if not exists sga_privado.push_config (
  chave     text primary key,
  valor     text not null,
  criado_em timestamptz not null default now()
);

-- Aparelhos inscritos. Guarda o MUNICÍPIO escolhido, nunca a coordenada.
create table if not exists sga_privado.push_inscricoes (
  id             bigint generated always as identity primary key,
  endpoint       text not null unique,
  p256dh         text not null,
  auth           text not null,
  cod_ibge       integer not null,
  municipio_nome text,
  publico        text not null default 'cidadao' check (publico in ('cidadao','gestor')),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  falhas         integer not null default 0
);
create index if not exists push_inscricoes_cod_ibge_idx on sga_privado.push_inscricoes (cod_ibge);

-- Registro de cada aviso enviado (sem dado pessoal). A chave única impede enviar
-- o mesmo aviso duas vezes ao mesmo município.
create table if not exists public.push_envios (
  id             bigint generated always as identity primary key,
  criado_em      timestamptz not null default now(),
  chave_alerta   text    not null,
  cod_ibge       integer not null,
  municipio_nome text,
  fonte          text    not null,
  nivel          text,
  titulo         text    not null,
  destinatarios  integer not null default 0,
  entregues      integer not null default 0,
  falhas         integer not null default 0,
  unique (chave_alerta, cod_ibge)
);
create index if not exists push_envios_criado_em_idx on public.push_envios (criado_em desc);
alter table public.push_envios enable row level security;
revoke all on public.push_envios from anon, authenticated;
comment on table public.push_envios is
  'SGA: avisos oficiais enviados por notificação (INMET; limiares SGB/SACE). Sem dado pessoal.';

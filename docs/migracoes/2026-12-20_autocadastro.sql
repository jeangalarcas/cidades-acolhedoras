-- SGA — Autocadastro de usuários por município (F017: Luiziana nº 12 e 21, Planalto nº 14 e 16)
--
-- • seg_autocadastro: configuração do município — habilitado (desligado até o administrador ligar), perfil dado a quem se cadastra,
--   quantos cadastros cada endereço IP pode fazer e em quantos dias (o padrão, 1 a cada 30 dias, é o de Luiziana nº 21).
-- • seg_autocadastro_pedidos: cada pedido do formulário público (e-mail, endereço IP, resultado), para conferir o limite por IP.
--   Pedidos com mais de 400 dias são apagados pelo servidor.
-- Quem se cadastra recebe um convite por e-mail e cria a própria senha no Supabase Auth: nenhuma senha passa pelo SGA.
-- O acesso dele fica preso ao município do cadastro e ao perfil (app_metadata gravado pelo servidor; server/auth.js).
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.seg_autocadastro (
  cod_ibge             integer primary key,
  habilitado           boolean not null default false,
  perfil_id            bigint references public.seg_perfis (id),
  limite_por_ip        integer not null default 1 check (limite_por_ip between 1 and 100),
  periodo_dias         integer not null default 30 check (periodo_dias between 1 and 365),
  atualizado_por       text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.seg_autocadastro is 'Segurança — autocadastro de usuários por município: habilitado, perfil padrão e limite por endereço IP (SGA)';
alter table public.seg_autocadastro enable row level security;
revoke all on table public.seg_autocadastro from anon, authenticated;

create table if not exists public.seg_autocadastro_pedidos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  email                text not null check (char_length(email) between 3 and 254),
  ip                   text not null check (char_length(ip) between 1 and 64),
  resultado            text not null check (resultado in ('convidado', 'existente', 'falha')),
  detalhe              text check (detalhe is null or char_length(detalhe) <= 300),
  criado_em            timestamptz not null default now()
);
comment on table public.seg_autocadastro_pedidos is 'Segurança — pedidos de autocadastro (e-mail, IP e resultado) para o limite por endereço IP; apagados depois de 400 dias (SGA)';
create index if not exists seg_autocadastro_pedidos_ip on public.seg_autocadastro_pedidos (cod_ibge, ip, criado_em desc);
alter table public.seg_autocadastro_pedidos enable row level security;
revoke all on table public.seg_autocadastro_pedidos from anon, authenticated;

commit;

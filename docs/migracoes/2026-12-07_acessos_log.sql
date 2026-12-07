-- SGA — Registro de acessos e uso (tela "Acessos e Uso", só para admin)
-- Aplicar UMA vez no projeto Supabase do SGA (SQL Editor). Pode ser reexecutado sem dano.

create table if not exists public.acessos_log (
  id         bigint generated always as identity primary key,
  criado_em  timestamptz not null default now(),
  user_id    uuid        not null,
  email      text        not null,
  evento     text        not null check (evento in
               ('login','tela','municipio','relatos_consulta','relato_status','exportacao')),
  alvo       text,
  aparelho   text        check (aparelho in ('celular','computador'))
);

create index if not exists acessos_log_criado_em_idx on public.acessos_log (criado_em desc);
create index if not exists acessos_log_evento_idx    on public.acessos_log (evento, criado_em desc);

-- RLS ligado e SEM política: ninguém lê nem grava pela API pública do Supabase (anon/authenticated).
-- Só o servidor do SGA (conexão direta ao banco) acessa a tabela.
alter table public.acessos_log enable row level security;
revoke all on public.acessos_log from anon, authenticated;

comment on table public.acessos_log is
  'SGA: logins, telas e consultas por usuário. Sem IP. Escrita e leitura só pelo servidor.';

-- ─────────────────────────────────────────────────────────────────────────────
-- Dar perfil admin a um usuário (troque o e-mail). O usuário precisa sair e entrar de novo.
--
--   update auth.users
--      set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
--    where email = 'SEU-EMAIL-AQUI';
--
-- Tirar o perfil:
--   update auth.users set raw_app_meta_data = raw_app_meta_data - 'role' where email = 'SEU-EMAIL-AQUI';

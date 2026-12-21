-- SGA — Estilos do mapa por usuário (F008: Luiziana nº 15 — salvamento automático de configurações, atributos e estilos)
--
-- • cfg_estilos_mapa: os estilos que cada usuário escolheu no painel "Camadas e estilos" (cor, traço, preenchimento, rótulo e
--   faixa de zoom das camadas do IBGE, do cadastro e do desenho) e os ajustes do mapa base (opacidade, brilho, contraste,
--   saturação). Uma linha por usuário (id do usuário no Supabase Auth); só o que foi mudado; os valores aceitos são conferidos
--   pela API. O painel grava sozinho a cada mudança, e o estilo vale em qualquer computador em que o usuário entrar.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.cfg_estilos_mapa (
  usuario_id      text primary key check (char_length(usuario_id) between 1 and 64),
  camadas         jsonb not null default '{}'::jsonb check (jsonb_typeof(camadas) = 'object'),
  mapa_base       jsonb check (mapa_base is null or jsonb_typeof(mapa_base) = 'object'),
  atualizado_em   timestamptz not null default now()
);
comment on table public.cfg_estilos_mapa is 'Configuração — estilos do mapa (camadas e mapa base) por usuário (SGA, F008)';
alter table public.cfg_estilos_mapa enable row level security;
revoke all on table public.cfg_estilos_mapa from anon, authenticated;

commit;

-- Conferência: a tabela com RLS ligado e sem permissão para anon/authenticated
select c.relname as tabela, c.relrowsecurity as rls,
       has_table_privilege('anon', 'public.cfg_estilos_mapa', 'select') as anon_le,
       has_table_privilege('authenticated', 'public.cfg_estilos_mapa', 'select') as logado_le
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cfg_estilos_mapa';

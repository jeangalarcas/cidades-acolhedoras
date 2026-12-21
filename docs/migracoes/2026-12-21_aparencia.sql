-- SGA — Aparência e layout do painel por usuário e por município (F007: Luiziana nº 124; Treze de Maio nº 128 e 175 a 178)
--
-- • cfg_aparencia: as escolhas de aparência — tema (escuro, claro ou o do sistema), cor principal, estilo, menu de navegação,
--   barra do topo e largura do conteúdo. Uma linha por usuário (escopo 'usuario', chave = id do usuário no Supabase Auth)
--   e uma por município (escopo 'municipio', chave = código IBGE), que vale como padrão para quem não escolheu.
--   Guarda só as opções escolhidas (as demais seguem o padrão); os valores aceitos são conferidos pela API.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.cfg_aparencia (
  escopo           text not null check (escopo in ('usuario', 'municipio')),
  chave            text not null check (char_length(chave) between 1 and 64),
  preferencias     jsonb not null default '{}'::jsonb check (jsonb_typeof(preferencias) = 'object'),
  atualizado_por   text,
  atualizado_em    timestamptz not null default now(),
  primary key (escopo, chave)
);
comment on table public.cfg_aparencia is 'Configuração — aparência e layout do painel por usuário e por município (SGA, F007)';
alter table public.cfg_aparencia enable row level security;
revoke all on table public.cfg_aparencia from anon, authenticated;

commit;

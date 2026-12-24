-- SGA — Recadastramento, etapa 7: envio adiado do que foi marcado sem sinal (F145: Planalto nº 49; Nova Prata NP43)
--
-- • rec_offline_envios: uma linha por envio adiado recebido do aplicativo — a chave gerada no aparelho (para o mesmo
--   envio não gravar duas vezes), a hora em que a marcação foi feita no aparelho, a hora em que o servidor recebeu,
--   quem enviou, o evento do histórico do plano que ele gerou (quando gerou) e o que o servidor respondeu.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rec_offline_envios (
  id           bigint generated always as identity primary key,
  cod_ibge     integer not null check (cod_ibge between 1000000 and 9999999),
  plano_id     bigint not null references public.rec_planos (id),
  lote_id      bigint not null,
  tipo         text not null check (tipo in ('etapa', 'bic', 'foto')),
  chave        uuid not null unique,
  feito_em     timestamptz not null,
  recebido_em  timestamptz not null default now(),
  por_email    text,
  evento_id    bigint references public.rec_eventos (id),
  resultado    jsonb not null default '{}'::jsonb
);
comment on table public.rec_offline_envios is 'Recadastramento — envios adiados do aplicativo (feitos sem sinal e enviados depois), com a hora do aparelho e a do recebimento (SGA, F145)';
create index if not exists rec_offline_envios_plano on public.rec_offline_envios (plano_id, recebido_em);
create index if not exists rec_offline_envios_evento on public.rec_offline_envios (evento_id);
alter table public.rec_offline_envios enable row level security;
revoke all on table public.rec_offline_envios from anon, authenticated;

commit;

-- Conferência: a tabela, com RLS ligado
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'rec_offline_envios';

-- SGA — Recadastramento, etapa 8: conferência do fiscal (F145: Nova Prata NP50 — "versão para fiscais auditarem o trabalho,
-- online e offline")
--
-- • rec_auditorias: uma linha por conferência registrada pelo fiscal num lote de um plano de recadastramento — o resultado
--   (aprovado, com ressalva ou reprovado), a observação, a etapa em que o lote estava quando o servidor recebeu, a posição do
--   aparelho (se enviada), quem conferiu, a hora do fato (a do aparelho, quando feita sem sinal) e a hora do recebimento.
--   A conferência só acrescenta: nada é alterado nem apagado; a que vale para o lote é a mais recente.
-- • chave: gerada no aparelho quando a conferência foi feita sem sinal, para o mesmo envio não gravar duas vezes.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.rec_auditorias (
  id           bigint generated always as identity primary key,
  cod_ibge     integer not null check (cod_ibge between 1000000 and 9999999),
  plano_id     bigint not null references public.rec_planos (id),
  lote_id      bigint not null,
  resultado    text not null check (resultado in ('aprovado', 'ressalva', 'reprovado')),
  observacao   text check (observacao is null or char_length(observacao) <= 400),
  etapa_vista  text,
  lon          double precision check (lon is null or lon between -180 and 180),
  lat          double precision check (lat is null or lat between -90 and 90),
  precisao_m   real check (precisao_m is null or precisao_m >= 0),
  por_email    text not null,
  em           timestamptz not null default now(),
  recebido_em  timestamptz not null default now(),
  sem_sinal    boolean not null default false,
  chave        uuid unique,
  evento_id    bigint references public.rec_eventos (id),
  resultado_envio jsonb
);
comment on table public.rec_auditorias is 'Recadastramento — conferências do fiscal em cada lote de um plano (aprovado, com ressalva, reprovado); só acrescenta (SGA, F145, NP50)';
create index if not exists rec_auditorias_plano_lote on public.rec_auditorias (plano_id, lote_id, em desc, id desc);
create index if not exists rec_auditorias_evento on public.rec_auditorias (evento_id);
alter table public.rec_auditorias enable row level security;
revoke all on table public.rec_auditorias from anon, authenticated;

commit;

-- Conferência: a tabela, com RLS ligado
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'rec_auditorias';

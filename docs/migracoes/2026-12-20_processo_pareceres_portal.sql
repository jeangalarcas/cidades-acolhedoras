-- SGA — Processo digital, etapa 3: pareceres do formulário do requerente e portal do cidadão (F158; Planalto nº 107 a 111)
--
-- • proc_solic_pareceres: parecer do analista sobre o formulário do requerente (aprovado ou reprovado, com o texto) e a
--   correção feita pelo requerente (corrigido). O último registro de cada solicitação é o que vale.
-- • proc_solic_acessos: chave de acesso de quem abriu a solicitação pelo aplicativo (só o resumo SHA-256 da chave fica
--   guardado) e quando consentiu com o uso dos dados (LGPD).
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.proc_solic_pareceres (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  etapa_id             text not null,
  situacao             text not null check (situacao in ('aprovado', 'reprovado', 'corrigido')),
  texto                text,
  por_email            text,
  em                   timestamptz not null default now()
);
comment on table public.proc_solic_pareceres is 'Processo digital — pareceres sobre o formulário do requerente e as correções dele (SGA)';
create index if not exists proc_solic_pareceres_solic on public.proc_solic_pareceres (solicitacao_id, id);
alter table public.proc_solic_pareceres enable row level security;
revoke all on table public.proc_solic_pareceres from anon, authenticated;

create table if not exists public.proc_solic_acessos (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null unique references public.proc_solicitacoes (id),
  chave_hash           text not null,
  consentimento_em     timestamptz not null,
  criado_em            timestamptz not null default now()
);
comment on table public.proc_solic_acessos is 'Processo digital — chave de acesso (resumo SHA-256) de quem abriu a solicitação pelo aplicativo (SGA)';
alter table public.proc_solic_acessos enable row level security;
revoke all on table public.proc_solic_acessos from anon, authenticated;

commit;

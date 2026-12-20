-- SGA — Aplicativo do cidadão, etapa 2: avisos no celular sobre a solicitação (F149; Planalto nº 155 e 157, pela
-- notificação do aparelho)
--
-- • proc_solic_avisos: aparelhos que pediram aviso de uma solicitação (inscrição Web Push do navegador: endereço do
--   serviço de notificação e as chaves dele). O aviso diz só o código, a etapa ou o resultado: nenhum dado pessoal e
--   nenhum texto de mensagem ou de parecer. Até 5 aparelhos por solicitação; a inscrição vencida é retirada sozinha.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.proc_solic_avisos (
  id                   bigint generated always as identity primary key,
  solicitacao_id       bigint not null references public.proc_solicitacoes (id),
  endpoint             text not null check (length(endpoint) <= 1000),
  p256dh               text not null check (length(p256dh) <= 200),
  auth                 text not null check (length(auth) <= 100),
  criado_em            timestamptz not null default now(),
  unique (solicitacao_id, endpoint)
);
comment on table public.proc_solic_avisos is 'Processo digital — aparelhos que pediram aviso no celular sobre uma solicitação (SGA)';
alter table public.proc_solic_avisos enable row level security;
revoke all on table public.proc_solic_avisos from anon, authenticated;

commit;

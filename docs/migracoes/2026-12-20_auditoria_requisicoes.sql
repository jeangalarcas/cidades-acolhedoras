-- SGA — Auditoria de requisições (F026: Luiziana nº 27 a 36, Treze de Maio nº 23 a 32)
--
-- • aud_requisicoes: uma linha por requisição à API — data e hora, endereço IP, método, recurso (o caminho, sem a parte de
--   consulta depois do "?"), duração, código de status HTTP, se o acesso foi autenticado ou público e, quando autenticado,
--   o usuário e o e-mail. Não guarda corpo, cabeçalhos, senha, chave, token nem os parâmetros de consulta (que podem trazer
--   CPF ou texto de busca). Só o perfil admin lê, pela API.
--   O IP é o primeiro endereço de X-Forwarded-For (o cliente, segundo os intermediários). O provedor de hospedagem acrescenta
--   endereços a esse cabeçalho sem apagar o que o navegador mandou, então a cadeia inteira e o endereço da conexão ficam em
--   ip_cadeia ("X-Forwarded-For | conexão"), para conferência.
--   Só a data e hora tem índice: a tabela é grande e as outras buscas (por IP, e-mail) são do administrador, ocasionais.
-- • aud_configuracao: o prazo de guarda (em dias) e o limite de registros guardados, definidos pelo administrador. Sem linha
--   gravada, valem os padrões do servidor: 180 dias (o mesmo prazo de 6 meses do art. 15 da Lei nº 12.965/2014 para os
--   provedores de aplicação; se vale para o município é decisão do contratante) e 200 mil registros (para caber no espaço do
--   banco). O servidor apaga o que passa do prazo ou do limite, a começar pelo mais antigo.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.aud_requisicoes (
  id                   bigint generated always as identity primary key,
  em                   timestamptz not null default now(),
  ip                   text,
  ip_cadeia            text,
  metodo               text not null,
  recurso              text not null,
  duracao_ms           integer not null,
  status               smallint not null,
  autenticado          boolean not null,
  usuario_id           text,
  email                text
);
comment on table public.aud_requisicoes is 'Auditoria — requisições à API: data e hora, IP, método, recurso, duração, status, autenticado ou público, usuário (SGA)';
create index if not exists aud_requisicoes_em on public.aud_requisicoes (em);
alter table public.aud_requisicoes enable row level security;
revoke all on table public.aud_requisicoes from anon, authenticated;

create table if not exists public.aud_configuracao (
  id                   smallint primary key default 1 check (id = 1),
  retencao_dias        integer not null check (retencao_dias between 1 and 3650),
  max_linhas           integer not null check (max_linhas between 10000 and 50000000),
  atualizado_por       text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.aud_configuracao is 'Auditoria — prazo de guarda e limite de registros das requisições, definidos pelo administrador (SGA)';
alter table public.aud_configuracao enable row level security;
revoke all on table public.aud_configuracao from anon, authenticated;

commit;

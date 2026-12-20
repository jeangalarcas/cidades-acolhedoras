-- SGA — Informações do cadastro abertas ao público (F019: Luiziana nº 61, Planalto nº 19) e política de senha (F014: Luiziana nº 18,
-- Treze de Maio nº 53)
--
-- • cad_publico: por município e camada, se cada campo aparece no acesso sem login (aplicativo do cidadão e consulta pública).
--   Campo: coluna fixa da camada ("inscricao"), atributo importado ("atributos.<chave>") ou campo do BIC ("bic.<chave>").
--   Sem linha gravada vale o padrão do servidor (inscrição e código do lote, nome do logradouro e do bairro, como já era).
--   Proprietários, campos sensíveis do BIC e anexos nunca são públicos (a API recusa abrir).
-- • seg_politica: tamanho mínimo da senha, definido pelo administrador (6 a 64; sem linha, o padrão do servidor: 8).
--   A senha nunca passa pela API do SGA: o navegador fala direto com o Supabase Auth.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.cad_publico (
  cod_ibge             integer not null,
  camada               text not null check (camada in ('lotes', 'edificacoes', 'quadras', 'logradouros', 'bairros')),
  campo                text not null check (char_length(campo) between 2 and 120),
  publico              boolean not null,
  atualizado_por       text,
  atualizado_em        timestamptz not null default now(),
  primary key (cod_ibge, camada, campo)
);
comment on table public.cad_publico is 'Cadastro — campos de cada camada abertos ao acesso sem login, escolhidos pelo administrador (SGA)';
alter table public.cad_publico enable row level security;
revoke all on table public.cad_publico from anon, authenticated;

create table if not exists public.seg_politica (
  id                   smallint primary key default 1 check (id = 1),
  senha_min            integer not null check (senha_min between 6 and 64),
  atualizado_por       text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.seg_politica is 'Segurança — política de senha definida pelo administrador (SGA)';
alter table public.seg_politica enable row level security;
revoke all on table public.seg_politica from anon, authenticated;

commit;

-- SGA — Perfis e permissões por município (F018: Luiziana nº 24 a 26 e 45, Treze de Maio nº 22, 58, 64 e 65, Planalto nº 15,
-- Nova Prata NP02)
--
-- • seg_perfis: perfis de cada município (projeto), com as permissões marcadas pelo administrador em "permissoes"
--   ({ "pesquisa": true, "edicao:lotes": true, … }; o catálogo de recursos fica no servidor, server/permissoes.js).
--   Exclusão lógica (excluido_em), só sem usuários ligados.
-- • seg_usuario_perfis: o perfil de cada usuário no município, pelo e-mail de login (como a indicação de técnico responsável:
--   no primeiro acesso, a ligação passa a valer só para o usuário que entrou com esse e-mail, em usuario_id).
--   Um perfil ativo por usuário e município; trocar ou tirar fecha a ligação anterior (revogado_em) e a mantém no registro.
--   O servidor lê estas tabelas a cada requisição: o que o administrador muda vale na requisição seguinte.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.seg_perfis (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (char_length(btrim(nome)) between 2 and 80),
  descricao            text check (descricao is null or char_length(descricao) <= 300),
  permissoes           jsonb not null default '{}'::jsonb check (jsonb_typeof(permissoes) = 'object'),
  criado_por           text,
  criado_em            timestamptz not null default now(),
  atualizado_por       text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por         text
);
comment on table public.seg_perfis is 'Segurança — perfis de acesso de cada município, com as permissões por recurso (SGA)';
create unique index if not exists seg_perfis_nome on public.seg_perfis (cod_ibge, lower(nome)) where excluido_em is null;
alter table public.seg_perfis enable row level security;
revoke all on table public.seg_perfis from anon, authenticated;

create table if not exists public.seg_usuario_perfis (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  usuario_email        text not null check (char_length(usuario_email) between 3 and 254),
  usuario_id           text,
  perfil_id            bigint not null references public.seg_perfis (id),
  concedido_por        text,
  concedido_em         timestamptz not null default now(),
  revogado_em          timestamptz,
  revogado_por         text
);
comment on table public.seg_usuario_perfis is 'Segurança — perfil de cada usuário (e-mail de login) em cada município, com o registro das trocas (SGA)';
create unique index if not exists seg_usuario_perfis_ativo on public.seg_usuario_perfis (cod_ibge, lower(usuario_email)) where revogado_em is null;
alter table public.seg_usuario_perfis enable row level security;
revoke all on table public.seg_usuario_perfis from anon, authenticated;

commit;

-- SGA — Projeto por município (F006: Luiziana nº 3 a 6, 10 e 11; Treze de Maio nº 7 a 10)
--
-- • cfg_projeto: um projeto por município (prefeitura atendida), pelo código IBGE: nome, status (ativo, em implantação ou
--   inativo), descrição, apelido usado na URL própria do projeto (login.html?projeto=<apelido>), regra de acesso (aberto ou
--   restrito aos usuários com perfil no município) e as imagens da tela de login (logotipo e banner).
--   As imagens ficam no bucket privado "cadastro-anexos" (já existente), em <IBGE>/identidade/...; aqui só o caminho, o tipo,
--   o tamanho e as dimensões conferidos pela API.
-- • Os dados do cadastro já são separados por município (coluna cod_ibge); esta tabela não muda nenhuma delas.
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.cfg_projeto (
  cod_ibge         integer primary key check (cod_ibge between 1000000 and 9999999),
  apelido          text unique check (apelido ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(apelido) <= 60),
  nome             text not null check (char_length(nome) between 2 and 120),
  status           text not null default 'ativo' check (status in ('ativo', 'implantacao', 'inativo')),
  descricao        text check (char_length(descricao) <= 1000),
  acesso           text not null default 'aberto' check (acesso in ('aberto', 'restrito')),
  logo             jsonb check (logo is null or jsonb_typeof(logo) = 'object'),
  banner           jsonb check (banner is null or jsonb_typeof(banner) = 'object'),
  criado_em        timestamptz not null default now(),
  atualizado_por   text,
  atualizado_em    timestamptz not null default now()
);
comment on table public.cfg_projeto is 'Configuração — projeto por município: nome, status, descrição, URL, acesso e identidade da tela de login (SGA, F006)';
alter table public.cfg_projeto enable row level security;
revoke all on table public.cfg_projeto from anon, authenticated;

commit;

-- Conferência: a tabela com RLS ligado e sem permissão para anon/authenticated
select c.relname as tabela, c.relrowsecurity as rls,
       has_table_privilege('anon', 'public.cfg_projeto', 'select') as anon_le,
       has_table_privilege('authenticated', 'public.cfg_projeto', 'select') as logado_le
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cfg_projeto';

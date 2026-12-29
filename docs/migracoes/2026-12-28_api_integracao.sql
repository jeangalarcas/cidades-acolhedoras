-- SGA · API de integração do cadastro (F138; Nova Prata NP49)
-- "webservices para o sistema de aprovação de projetos consultar os dados cadastrais georreferenciados".
--
-- Só CRIA: uma tabela, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- int_chaves: uma chave por sistema. Da chave fica só o resumo SHA-256 e os 4 últimos caracteres, para reconhecê-la na lista.

begin;

create table if not exists public.int_chaves (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null check (cod_ibge between 1000000 and 9999999),
  sistema            text not null check (char_length(sistema) between 2 and 80),
  chave_hash         text not null check (chave_hash ~ '^[0-9a-f]{64}$'),
  chave_final        text not null check (char_length(chave_final) = 4),
  atributos          boolean not null default false,
  valida_ate         date,
  criada_por_email   text,
  criada_em          timestamptz not null default now(),
  revogada_em        timestamptz,
  revogada_por_email text,
  usos               bigint not null default 0,
  ultimo_uso_em      timestamptz
);
comment on table public.int_chaves is 'Chaves da API de integração do cadastro; da chave só o resumo SHA-256 (SGA, F138)';
create unique index if not exists int_chaves_hash on public.int_chaves (chave_hash);
create index if not exists int_chaves_mun on public.int_chaves (cod_ibge);

alter table public.int_chaves enable row level security;
revoke all on table public.int_chaves from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'int_chaves';

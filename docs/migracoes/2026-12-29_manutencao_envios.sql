-- SGA · Arborização e iluminação pelo aplicativo de campo (F151: Nova Prata NP45, "online e offline")
--
-- Só CRIA: uma tabela, RLS e a retirada do acesso de anon/authenticated. Pode ser executada mais de uma vez. Precisa da 2026-12-29_manutencao_urbana.sql antes.
--
-- mnt_envios: cada gravação do aplicativo leva uma chave (UUID gerado no aparelho). A mesma chave enviada de novo, porque a primeira resposta se perdeu, não grava
--   duas vezes: o servidor devolve o que respondeu da primeira vez (resposta). feito_em é a hora do aparelho, conferida no servidor. Regras em
--   server/routes/manutencao.js e server/recadastramentoOffline.js.

begin;

create table if not exists public.mnt_envios (
  chave     uuid primary key,
  cod_ibge  integer not null check (cod_ibge between 1000000 and 9999999),
  modulo    text not null check (modulo in ('arborizacao', 'iluminacao')),
  alvo      text not null check (alvo in ('item', 'correcao', 'chamado', 'foto')),
  resposta  jsonb,
  feito_em  timestamptz not null,
  por_email text,
  em        timestamptz not null default now()
);

alter table public.mnt_envios enable row level security;
revoke all on table public.mnt_envios from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'mnt_envios';

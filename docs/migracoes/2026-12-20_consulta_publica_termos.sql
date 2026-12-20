-- SGA — Consulta pública por URL com aceite dos termos de uso por município (F008: Luiziana nº 13 e 14)
--
-- • seg_termos: termos de uso de cada município, escritos pelo administrador (o SGA não traz texto jurídico pronto). Cada publicação
--   é uma versão nova; a versão mais alta vale, e quem aceitou uma anterior precisa aceitar de novo.
-- • seg_consulta_publica: consulta pública do município aberta ou fechada (fechada até o administrador abrir, e só abre com termos).
-- • seg_termos_aceites: cada aceite — versão, data e hora, endereço IP e o resumo SHA-256 da chave que fica no navegador
--   (a chave em si não é guardada). Usuário logado e autorizado no município não precisa aceitar.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.seg_termos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  versao               integer not null check (versao >= 1),
  texto                text not null check (char_length(btrim(texto)) between 20 and 20000),
  publicado_por        text,
  publicado_em         timestamptz not null default now(),
  unique (cod_ibge, versao)
);
comment on table public.seg_termos is 'Segurança — termos de uso da consulta pública de cada município, por versão (SGA)';
alter table public.seg_termos enable row level security;
revoke all on table public.seg_termos from anon, authenticated;

create table if not exists public.seg_consulta_publica (
  cod_ibge             integer primary key,
  aberta               boolean not null default false,
  atualizado_por       text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.seg_consulta_publica is 'Segurança — consulta pública do mapa do município aberta ou fechada (SGA)';
alter table public.seg_consulta_publica enable row level security;
revoke all on table public.seg_consulta_publica from anon, authenticated;

create table if not exists public.seg_termos_aceites (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  versao               integer not null,
  chave_hash           text not null unique check (chave_hash ~ '^[0-9a-f]{64}$'),
  ip                   text check (ip is null or char_length(ip) <= 64),
  aceito_em            timestamptz not null default now()
);
comment on table public.seg_termos_aceites is 'Segurança — aceites dos termos de uso: versão, data, IP e o resumo SHA-256 da chave guardada no navegador (SGA)';
create index if not exists seg_termos_aceites_versao on public.seg_termos_aceites (cod_ibge, versao);
alter table public.seg_termos_aceites enable row level security;
revoke all on table public.seg_termos_aceites from anon, authenticated;

commit;

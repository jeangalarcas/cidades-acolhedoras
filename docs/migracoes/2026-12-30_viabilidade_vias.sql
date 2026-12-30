-- SGA · Viabilidade: parâmetros da zona por tipo de via (F161: Treze de Maio nº 326)
-- "consulta de viabilidade construtiva com interação geoespacial entre lote, zoneamento e sistema viário".
--
-- Só CRIA: duas tabelas, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- cfg_vias: de que campo do eixo de logradouro sai o tipo da via (arterial, coletora, local…): "tipo" ou um atributo do arquivo ("atributos.<nome>").
-- cad_zona_vias: os parâmetros que mudam na zona para um tipo de via. O que não está aqui segue o da zona. Nenhum valor vem de fábrica.

begin;

create table if not exists public.cfg_vias (
  cod_ibge             integer primary key,
  campo                text not null check (char_length(campo) between 1 and 200),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cfg_vias is 'Viabilidade: o campo do logradouro que diz o tipo da via (SGA, F161)';

create table if not exists public.cad_zona_vias (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  sigla                text not null,
  classe               text not null check (char_length(classe) between 1 and 80),
  parametros           jsonb not null default '{}'::jsonb,
  base_legal           text,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  unique (cod_ibge, sigla, classe)
);
comment on table public.cad_zona_vias is 'Viabilidade: parâmetros da zona que mudam conforme o tipo da via (SGA, F161)';

alter table public.cfg_vias enable row level security;
alter table public.cad_zona_vias enable row level security;
revoke all on table public.cfg_vias from anon, authenticated;
revoke all on table public.cad_zona_vias from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('cfg_vias', 'cad_zona_vias') order by 1;

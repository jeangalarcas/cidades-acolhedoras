-- SGA · Proprietário da edificação e da unidade (F134 e F135: Planalto nº 63 e 68) e registro da consulta prévia de viabilidade (F164: Luiziana nº 334,
-- Treze de Maio nº 301, Nova Prata NP18)
-- "o cadastro da unidade imobiliária deve permitir a atribuição do Loteamento, Quadra e Lote, Proprietário, Logradouro e Número Predial".
--
-- Só CRIA: duas tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de
-- uma vez. Depende de 2026-12-18_bic_pessoas_permissoes.sql.
--
-- cad_edificacao_pessoas: o mesmo que cad_lote_pessoas, para a edificação inteira (unidade_id nulo) ou para uma unidade dela (apartamento, sala…).
-- cad_consultas_previas: cada consulta emitida, com número por ano e o resultado como saiu: mudar os parâmetros da zona depois não muda o que foi emitido.

begin;

create table if not exists public.cad_edificacao_pessoas (
  id                  bigint generated always as identity primary key,
  cod_ibge            integer not null,
  edificacao_id       bigint not null,
  unidade_id          bigint,               -- cad_unidades; nulo: a edificação inteira
  pessoa_id           bigint not null references public.cad_pessoas (id),
  papel               text not null default 'proprietario' check (papel in ('proprietario', 'coproprietario', 'possuidor', 'usufrutuario', 'responsavel')),
  percentual          numeric(6,3) check (percentual > 0 and percentual <= 100),
  observacao          text,
  criado_por_email    text,
  criado_em           timestamptz not null default now(),
  encerrado_em        timestamptz,          -- vínculo retirado (o registro permanece)
  encerrado_por_email text
);
comment on table public.cad_edificacao_pessoas is 'Cadastro imobiliário — vínculo entre edificação ou unidade e pessoa (dado pessoal) (SGA, F135)';
create unique index if not exists cad_edificacao_pessoas_ativo on public.cad_edificacao_pessoas (cod_ibge, edificacao_id, coalesce(unidade_id, 0), pessoa_id, papel) where encerrado_em is null;
create index if not exists cad_edificacao_pessoas_pessoa on public.cad_edificacao_pessoas (pessoa_id) where encerrado_em is null;

create table if not exists public.cad_consultas_previas (
  id                bigint generated always as identity primary key,
  cod_ibge          integer not null,
  ano               integer not null,
  numero            integer not null check (numero > 0),
  lote_id           bigint not null,
  inscricao         text,
  dados             jsonb not null,         -- o resultado da consulta, como foi emitido
  emitida_por_email text,
  emitida_em        timestamptz not null default now(),
  unique (cod_ibge, ano, numero)
);
comment on table public.cad_consultas_previas is 'Consultas prévias de viabilidade emitidas, numeradas por ano (SGA, F164)';
create index if not exists cad_consultas_previas_lote on public.cad_consultas_previas (cod_ibge, lote_id);

alter table public.cad_edificacao_pessoas enable row level security;
alter table public.cad_consultas_previas enable row level security;
revoke all on table public.cad_edificacao_pessoas from anon, authenticated;
revoke all on table public.cad_consultas_previas from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cad_edificacao_pessoas', 'cad_consultas_previas') order by 1;

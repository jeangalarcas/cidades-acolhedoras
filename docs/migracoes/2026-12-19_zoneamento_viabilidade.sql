-- SGA — Zoneamento e consulta de viabilidade (itens F161 a F164)
--
-- 1) public.cad_zonas — polígonos do zoneamento do município (sigla e nome da zona). Entram pelo editor
--    ("Gravar no cadastro", camada Zoneamento), com motivo e histórico, como as demais camadas do cadastro.
-- 2) public.cad_zona_regras — parâmetros urbanísticos de cada zona (por sigla), digitados pelo administrador
--    conforme a lei de uso e ocupação do solo do município: taxa de ocupação, coeficiente de aproveitamento,
--    permeabilidade, altura, pavimentos, recuos, lote mínimo, testada mínima, e a base legal.
--    O sistema não traz nenhum parâmetro pronto: sem regra cadastrada, a consulta informa "não configurado".
-- 3) public.cad_zona_atividades — atividades econômicas (código CNAE ou início do código: divisão, grupo,
--    classe ou subclasse) permitidas, permissíveis ou proibidas em cada zona, com a condição quando houver.
-- 4) public.cad_historico passa a aceitar a camada 'zonas' (a lista de valores aceitos é ampliada; nenhum
--    registro existente é tocado).
--
-- • As tabelas novas ficam fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão
--   para anon/authenticated), como as demais tabelas do cadastro.
-- • Não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, o zoneamento e a consulta de viabilidade não aparecem; o resto segue como está.

begin;

create table if not exists public.cad_zonas (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  sigla         text check (sigla is null or length(btrim(sigla)) between 1 and 20),
  nome          text,
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiPolygon, 4674) not null
);
comment on table public.cad_zonas is 'Cadastro — polígonos do zoneamento municipal (SGA)';
create index if not exists cad_zonas_geom on public.cad_zonas using gist (geom);
create index if not exists cad_zonas_mun  on public.cad_zonas (cod_ibge, sigla);
alter table public.cad_zonas enable row level security;
revoke all on table public.cad_zonas from anon, authenticated;

create table if not exists public.cad_zona_regras (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  sigla                text not null check (length(btrim(sigla)) between 1 and 20),
  nome                 text,
  parametros           jsonb not null default '{}'::jsonb,
  base_legal           text,
  observacao           text,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  constraint cad_zona_regras_sigla unique (cod_ibge, sigla)
);
comment on table public.cad_zona_regras is 'Cadastro — parâmetros urbanísticos de cada zona, digitados pelo administrador conforme a lei municipal (SGA)';
alter table public.cad_zona_regras enable row level security;
revoke all on table public.cad_zona_regras from anon, authenticated;

create table if not exists public.cad_zona_atividades (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null,
  sigla     text not null check (length(btrim(sigla)) between 1 and 20),
  cnae      text not null check (cnae ~ '^[0-9]{2,7}$'),
  descricao text,
  situacao  text not null check (situacao in ('permitido', 'permissivel', 'proibido')),
  condicao  text,
  constraint cad_zona_atividades_codigo unique (cod_ibge, sigla, cnae)
);
comment on table public.cad_zona_atividades is 'Cadastro — atividades (CNAE) permitidas, permissíveis ou proibidas por zona (SGA)';
alter table public.cad_zona_atividades enable row level security;
revoke all on table public.cad_zona_atividades from anon, authenticated;

-- histórico: a camada 'zonas' passa a ser aceita
alter table public.cad_historico drop constraint if exists cad_historico_camada_check;
alter table public.cad_historico add constraint cad_historico_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes', 'zonas'));

commit;

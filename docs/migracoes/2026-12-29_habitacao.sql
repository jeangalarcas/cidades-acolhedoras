-- SGA · Social e habitacional (F184: Nova Prata NP23)
-- "Candidatos e mutuários, histórico de ocorrências, cadastro de pessoas, índice de vulnerabilidade social, vínculo a unidades imobiliárias e gráficos."
--
-- Só CRIA: sete tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- Tudo aqui é dado pessoal, em parte de crianças: só o administrador e os técnicos responsáveis do município usam o módulo (server/routes/habitacao.js).
-- hab_criterios: as perguntas, os pontos e as faixas do índice são do município; cada gravação é uma versão nova e nenhuma vem pronta.
-- hab_familias: o responsável é pessoa do cadastro (cad_pessoas). geom: onde a família mora.
-- hab_inscricoes: a família num programa, de candidata a mutuária; o lote, a edificação e a unidade são os do contrato. lote_id e edificacao_id sem chave estrangeira, porque
--   o cadastro pode ser importado de novo.
-- hab_ocorrencias: as registradas pelas pessoas e, com sistema = true, as mudanças de situação e do cadastro.

begin;

create table if not exists public.hab_programas (
  id               bigint generated always as identity primary key,
  cod_ibge         integer not null check (cod_ibge between 1000000 and 9999999),
  nome             text not null check (char_length(nome) between 2 and 120),
  descricao        text check (char_length(descricao) <= 1000),
  encerrado        boolean not null default false,
  criado_por_email text,
  criado_em        timestamptz not null default now()
);
create unique index if not exists hab_programas_nome on public.hab_programas (cod_ibge, lower(nome));

create table if not exists public.hab_criterios (
  id               bigint generated always as identity primary key,
  cod_ibge         integer not null,
  versao           integer not null check (versao >= 1),
  definicao        jsonb not null check (jsonb_typeof(definicao) = 'object'),
  criado_por_email text,
  criado_em        timestamptz not null default now()
);
create unique index if not exists hab_criterios_versao on public.hab_criterios (cod_ibge, versao);

create table if not exists public.hab_familias (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  pessoa_id            bigint not null references public.cad_pessoas (id),
  endereco             text check (char_length(endereco) <= 200),
  observacao           text check (char_length(observacao) <= 1000),
  geom                 extensions.geometry(Point, 4674),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
create unique index if not exists hab_familias_pessoa on public.hab_familias (pessoa_id) where excluido_em is null;
create index if not exists hab_familias_municipio on public.hab_familias (cod_ibge, id);

create table if not exists public.hab_membros (
  id         bigint generated always as identity primary key,
  familia_id bigint not null references public.hab_familias (id),
  cod_ibge   integer not null,
  nome       text not null check (char_length(nome) between 2 and 200),
  parentesco text not null check (char_length(parentesco) between 2 and 40),
  nascimento date,
  criado_em  timestamptz not null default now()
);
create index if not exists hab_membros_familia on public.hab_membros (familia_id);

create table if not exists public.hab_avaliacoes (
  id               bigint generated always as identity primary key,
  familia_id       bigint not null references public.hab_familias (id),
  criterios_id     bigint not null references public.hab_criterios (id),
  cod_ibge         integer not null,
  data             date not null,
  respostas        jsonb not null check (jsonb_typeof(respostas) = 'array'),
  indice           numeric(4, 1) not null check (indice between 0 and 100),
  faixa            text not null,
  criado_por_email text,
  criado_em        timestamptz not null default now()
);
create index if not exists hab_avaliacoes_familia on public.hab_avaliacoes (familia_id, data desc, id desc);
create index if not exists hab_avaliacoes_criterios on public.hab_avaliacoes (criterios_id);

create table if not exists public.hab_inscricoes (
  id               bigint generated always as identity primary key,
  familia_id       bigint not null references public.hab_familias (id),
  programa_id      bigint not null references public.hab_programas (id),
  cod_ibge         integer not null,
  situacao         text not null check (situacao in ('candidato', 'selecionado', 'mutuario', 'quitado', 'rescindido', 'desistente', 'indeferido')),
  inscrita_em      date not null,
  desde            date not null check (desde >= inscrita_em),
  contrato         text check (char_length(contrato) <= 80),
  contrato_data    date,
  valor            numeric(14, 2) check (valor >= 0),
  prazo_meses      integer check (prazo_meses between 1 and 600),
  lote_id          bigint,
  edificacao_id    bigint,
  unidade          text check (char_length(unidade) <= 60),
  criado_por_email text,
  criado_em        timestamptz not null default now(),
  check (edificacao_id is null or lote_id is not null)
);
create unique index if not exists hab_inscricoes_aberta on public.hab_inscricoes (familia_id, programa_id) where situacao in ('candidato', 'selecionado', 'mutuario');
create unique index if not exists hab_inscricoes_unidade on public.hab_inscricoes (cod_ibge, lote_id, coalesce(edificacao_id, 0), lower(coalesce(unidade, ''))) where situacao = 'mutuario' and lote_id is not null;
create index if not exists hab_inscricoes_familia on public.hab_inscricoes (familia_id);
create index if not exists hab_inscricoes_programa on public.hab_inscricoes (programa_id, situacao);

create table if not exists public.hab_ocorrencias (
  id                 bigint generated always as identity primary key,
  familia_id         bigint not null references public.hab_familias (id),
  inscricao_id       bigint references public.hab_inscricoes (id),
  cod_ibge           integer not null,
  data               date not null,
  tipo               text not null check (char_length(tipo) between 2 and 60),
  descricao          text check (char_length(descricao) <= 2000),
  sistema            boolean not null default false,
  por_email          text,
  em                 timestamptz not null default now(),
  excluido_em        timestamptz,
  excluido_por_email text,
  motivo_exclusao    text
);
create index if not exists hab_ocorrencias_familia on public.hab_ocorrencias (familia_id, data desc, id desc);
create index if not exists hab_ocorrencias_municipio on public.hab_ocorrencias (cod_ibge, data);
create index if not exists hab_ocorrencias_inscricao on public.hab_ocorrencias (inscricao_id);

alter table public.hab_programas enable row level security;
alter table public.hab_criterios enable row level security;
alter table public.hab_familias enable row level security;
alter table public.hab_membros enable row level security;
alter table public.hab_avaliacoes enable row level security;
alter table public.hab_inscricoes enable row level security;
alter table public.hab_ocorrencias enable row level security;
revoke all on table public.hab_programas, public.hab_criterios, public.hab_familias, public.hab_membros, public.hab_avaliacoes, public.hab_inscricoes, public.hab_ocorrencias from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'hab\_%' order by 1;

-- SGA · Cemitérios (F185: Nova Prata NP25)
-- "Jazigos, cemitérios, quadras, falecidos e proprietários, com vínculo geográfico e visualização no mapa."
--
-- Só CRIA: seis tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- cem_cemiterios, cem_quadras e cem_jazigos: o contorno ou o ponto, em SIRGAS 2000 (na quadra, o contorno é opcional).
-- cem_jazigos: a situação (vago, concedido, ocupado, lotado) não é gravada: sai dos sepultamentos e da concessão (server/cemiterios.js).
-- cem_sepultamentos: o falecido e as datas. saiu_em e destino: exumação; quando os restos vão para outro jazigo do município, foi_para aponta o novo registro.
--   certidao: só sai para o administrador e os técnicos responsáveis.
-- cem_titulares: proprietário, concessionário ou responsável, ligado à pessoa do cadastro (cad_pessoas); dado pessoal, só para o administrador e os técnicos responsáveis.
-- cem_historico: quem fez o quê, sem nome de pessoa viva.

begin;

create table if not exists public.cem_cemiterios (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 120),
  tipo                 text not null check (tipo in ('municipal', 'particular')),
  endereco             text check (char_length(endereco) <= 200),
  observacao           text check (char_length(observacao) <= 1000),
  geom                 extensions.geometry(Geometry, 4674) not null check (extensions.geometrytype(geom) in ('POINT', 'POLYGON', 'MULTIPOLYGON')),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
create unique index if not exists cem_cemiterios_nome on public.cem_cemiterios (cod_ibge, lower(nome)) where excluido_em is null;

create table if not exists public.cem_quadras (
  id               bigint generated always as identity primary key,
  cemiterio_id     bigint not null references public.cem_cemiterios (id),
  cod_ibge         integer not null,
  nome             text not null check (char_length(nome) between 1 and 40),
  geom             extensions.geometry(Geometry, 4674) check (extensions.geometrytype(geom) in ('POLYGON', 'MULTIPOLYGON')),
  criado_por_email text,
  criado_em        timestamptz not null default now()
);
create unique index if not exists cem_quadras_nome on public.cem_quadras (cemiterio_id, lower(nome));

create table if not exists public.cem_jazigos (
  id                   bigint generated always as identity primary key,
  cemiterio_id         bigint not null references public.cem_cemiterios (id),
  quadra_id            bigint references public.cem_quadras (id),
  cod_ibge             integer not null,
  numero               text not null check (char_length(numero) between 1 and 30),
  tipo                 text check (char_length(tipo) <= 40),
  capacidade           integer check (capacidade between 1 and 200),
  interditado          boolean not null default false,
  concessao            text check (concessao in ('perpetua', 'temporaria')),
  concessao_ato        text check (char_length(concessao_ato) <= 160),
  concessao_desde      date,
  concessao_ate        date check (concessao_ate >= concessao_desde),
  observacao           text check (char_length(observacao) <= 1000),
  geom                 extensions.geometry(Geometry, 4674) not null check (extensions.geometrytype(geom) in ('POINT', 'POLYGON', 'MULTIPOLYGON')),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text,
  check (concessao is not null or (concessao_ato is null and concessao_desde is null and concessao_ate is null)),
  check (concessao is distinct from 'perpetua' or concessao_ate is null)
);
create unique index if not exists cem_jazigos_numero on public.cem_jazigos (cemiterio_id, coalesce(quadra_id, 0), lower(numero)) where excluido_em is null;
create index if not exists cem_jazigos_quadra on public.cem_jazigos (quadra_id);
create index if not exists cem_jazigos_geom on public.cem_jazigos using gist (geom);

create table if not exists public.cem_sepultamentos (
  id               bigint generated always as identity primary key,
  jazigo_id        bigint not null references public.cem_jazigos (id),
  cod_ibge         integer not null,
  nome             text not null check (char_length(nome) between 2 and 160),
  nascimento       date,
  falecimento      date,
  sepultamento     date not null,
  lugar            text check (char_length(lugar) <= 40),
  certidao         text check (char_length(certidao) <= 80),
  observacao       text check (char_length(observacao) <= 500),
  saiu_em          date check (saiu_em >= sepultamento),
  destino          text check (destino in ('jazigo', 'ossario', 'traslado', 'cremacao')),
  destino_detalhe  text check (char_length(destino_detalhe) <= 200),
  foi_para         bigint references public.cem_sepultamentos (id),
  criado_por_email text,
  criado_em        timestamptz not null default now(),
  excluido_em      timestamptz,
  excluido_por_email text,
  motivo_exclusao  text,
  check (nascimento <= falecimento), check (falecimento <= sepultamento), check ((saiu_em is null) = (destino is null))
);
create index if not exists cem_sepultamentos_jazigo on public.cem_sepultamentos (jazigo_id);
create index if not exists cem_sepultamentos_municipio on public.cem_sepultamentos (cod_ibge, sepultamento);
create index if not exists cem_sepultamentos_foi_para on public.cem_sepultamentos (foi_para);

create table if not exists public.cem_titulares (
  id                  bigint generated always as identity primary key,
  jazigo_id           bigint not null references public.cem_jazigos (id),
  pessoa_id           bigint not null references public.cad_pessoas (id),
  cod_ibge            integer not null,
  papel               text not null check (papel in ('proprietario', 'concessionario', 'responsavel')),
  criado_por_email    text,
  criado_em           timestamptz not null default now(),
  encerrado_em        timestamptz,
  encerrado_por_email text
);
create unique index if not exists cem_titulares_vinculo on public.cem_titulares (jazigo_id, pessoa_id, papel) where encerrado_em is null;
create index if not exists cem_titulares_pessoa on public.cem_titulares (pessoa_id);

create table if not exists public.cem_historico (
  id           bigint generated always as identity primary key,
  cemiterio_id bigint not null references public.cem_cemiterios (id),
  jazigo_id    bigint references public.cem_jazigos (id),
  cod_ibge     integer not null,
  acao         text not null,
  detalhe      text,
  por_email    text,
  em           timestamptz not null default now()
);
create index if not exists cem_historico_jazigo on public.cem_historico (jazigo_id, id desc);
create index if not exists cem_historico_cemiterio on public.cem_historico (cemiterio_id, id desc);

alter table public.cem_cemiterios enable row level security;
alter table public.cem_quadras enable row level security;
alter table public.cem_jazigos enable row level security;
alter table public.cem_sepultamentos enable row level security;
alter table public.cem_titulares enable row level security;
alter table public.cem_historico enable row level security;
revoke all on table public.cem_cemiterios, public.cem_quadras, public.cem_jazigos, public.cem_sepultamentos, public.cem_titulares, public.cem_historico from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'cem\_%' order by 1;

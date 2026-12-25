-- SGA · Camadas vetoriais do município (F035: Luiziana nº 48 a 51, Treze de Maio nº 67 a 70)
-- "importação de camadas vetoriais no formato GeoJSON", "exportação", "exclusão" e "alteração de propriedades das camadas".
--
-- Só CRIA: duas tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe.
-- Pode ser executada mais de uma vez.
--
-- cam_camadas: uma linha por camada do município (nome, descrição, tipo de geometria, quantidade de feições, campos).
--   As colunas estado, visivel_inicial, zoom_min, zoom_max, ordem, pasta_id e estilo ficam no valor padrão por enquanto:
--   são dos próximos itens do bloco de gestão de camadas (F036 a F040 e F045 a F050) e entram já porque as migrações só criam.
-- cam_feicoes: as feições de cada camada, em SIRGAS 2000 (EPSG:4674), com os atributos do arquivo em JSON.

begin;

create table if not exists public.cam_camadas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 120),
  descricao            text check (descricao is null or char_length(descricao) <= 1000),
  geometria            text not null default 'mista' check (geometria in ('ponto', 'linha', 'poligono', 'mista')),
  n_feicoes            integer not null default 0 check (n_feicoes >= 0),
  campos               jsonb not null default '[]'::jsonb,
  arquivo              text check (arquivo is null or char_length(arquivo) <= 200),
  estado               text not null default 'privado' check (estado in ('rascunho', 'pendente', 'privado', 'publicado')),
  visivel_inicial      boolean not null default false,
  zoom_min             smallint check (zoom_min is null or zoom_min between 0 and 24),
  zoom_max             smallint check (zoom_max is null or zoom_max between 0 and 24),
  ordem                integer not null default 0,
  pasta_id             bigint,
  estilo               jsonb not null default '{}'::jsonb,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.cam_camadas is 'Camadas vetoriais do município, criadas por importação de arquivo (SGA, F035)';
create unique index if not exists cam_camadas_nome on public.cam_camadas (cod_ibge, lower(nome)) where excluido_em is null;
create index if not exists cam_camadas_municipio on public.cam_camadas (cod_ibge, ordem, id);

create table if not exists public.cam_feicoes (
  id           bigint generated always as identity primary key,
  camada_id    bigint not null references public.cam_camadas (id),
  cod_ibge     integer not null check (cod_ibge between 1000000 and 9999999),
  geom         extensions.geometry(Geometry, 4674) not null,
  propriedades jsonb not null default '{}'::jsonb
);
comment on table public.cam_feicoes is 'Feições das camadas vetoriais do município, em SIRGAS 2000, com os atributos do arquivo (SGA, F035)';
create index if not exists cam_feicoes_camada on public.cam_feicoes (camada_id, id);
create index if not exists cam_feicoes_geom on public.cam_feicoes using gist (geom);

alter table public.cam_camadas enable row level security;
alter table public.cam_feicoes enable row level security;
revoke all on table public.cam_camadas from anon, authenticated;
revoke all on table public.cam_feicoes from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cam_camadas', 'cam_feicoes') order by 1;

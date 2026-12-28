-- SGA · Processamento das imagens TIFF do município (F067: Luiziana nº 149 a 152)
-- "apresentar em tempo real a situação, etapa e percentual de processamento dos rasters, incluindo espera por aprovação, fila, processamento, conclusão
-- e falha"; "conversão de TIFF para COG"; "reprojeção de raster"; "tiles de ortofotos e imagens raster em formato WebP".
--
-- Só CRIA: três tabelas, índice, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de
-- uma vez. Depende de 2026-12-28_rasters.sql.
--
-- ras_processos: o processamento de cada imagem. Sem linha, a imagem enviada espera aprovação. batida_em é renovada enquanto o servidor trabalha: parada
--   há mais de 2 minutos, o servidor foi interrompido e a imagem volta para a fila. chave é a parte do endereço dos tiles que não dá para adivinhar.
-- ras_produtos: os arquivos gerados, no bucket "rasters": o COG, em partes, e os pacotes de tiles.
-- ras_tiles: onde está cada tile dentro dos pacotes.

begin;

create table if not exists public.ras_processos (
  raster_id          bigint primary key references public.ras_arquivos (id) on delete cascade,
  estado             text not null default 'fila' check (estado in ('fila', 'processando', 'concluido', 'falha')),
  etapa              text,
  percentual         integer not null default 0 check (percentual between 0 and 100),
  erro               text,
  tentativas         integer not null default 0,
  chave              uuid not null default gen_random_uuid() unique,
  aprovado_por_email text,
  aprovado_em        timestamptz not null default now(),
  iniciado_em        timestamptz,
  batida_em          timestamptz,
  terminado_em       timestamptz,
  oeste              double precision,
  sul                double precision,
  leste              double precision,
  norte              double precision,
  zoom_max           integer check (zoom_max between 0 and 24),
  tiles              integer,
  cog_bytes          bigint not null default 0,
  tiles_bytes        bigint not null default 0
);
comment on table public.ras_processos is 'Processamento das imagens TIFF do município: situação, etapa e percentual (SGA, F067)';
create index if not exists ras_processos_estado on public.ras_processos (estado, aprovado_em);

create table if not exists public.ras_produtos (
  raster_id  bigint not null references public.ras_arquivos (id) on delete cascade,
  tipo       text not null check (tipo in ('cog', 'tiles')),
  n          integer not null check (n > 0),
  caminho    text not null,
  bytes      integer not null check (bytes > 0),
  primary key (raster_id, tipo, n)
);
comment on table public.ras_produtos is 'Arquivos gerados no processamento das imagens TIFF: partes do COG e pacotes de tiles WebP (SGA, F067)';

create table if not exists public.ras_tiles (
  raster_id  bigint not null references public.ras_arquivos (id) on delete cascade,
  z          smallint not null,
  x          integer not null,
  y          integer not null,
  pacote     integer not null,
  pos        integer not null,
  tam        integer not null,
  primary key (raster_id, z, x, y)
);
comment on table public.ras_tiles is 'Posição de cada tile WebP nos pacotes (SGA, F067)';

alter table public.ras_processos enable row level security;
alter table public.ras_produtos enable row level security;
alter table public.ras_tiles enable row level security;
revoke all on table public.ras_processos, public.ras_produtos, public.ras_tiles from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('ras_processos', 'ras_produtos', 'ras_tiles') order by 1;

-- SGA — Camadas externas: serviços de mapa de outros servidores por cima do mapa (item F032; Planalto nº 79, Treze de Maio nº 38 a 40)
--
-- public.mapa_camadas_externas — um registro por camada: nome, tipo do serviço, endereço e o que pedir dele.
--   'wms'             → imagens de um serviço WMS (GeoServer, MapServer, QGIS Server, ArcGIS);
--   'wfs'             → feições de um serviço WFS, desenhadas pelo SGA na cor escolhida;
--   'arcgis_mapa'     → imagens de um MapServer do ArcGIS;
--   'arcgis_feicoes'  → feições de uma camada de MapServer ou FeatureServer do ArcGIS;
--   'xyz' / 'tms'     → blocos prontos.
-- O sistema não copia os dados: guarda onde eles estão. As camadas base (imagens de fundo) seguem em mapa_camadas_base.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, a janela "Camadas externas" avisa que ainda não foi habilitada; o resto do mapa segue igual.

begin;

create table if not exists public.mapa_camadas_externas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 2 and 80),
  tipo                 text not null check (tipo in ('wms', 'wfs', 'arcgis_mapa', 'arcgis_feicoes', 'xyz', 'tms')),
  url                  text not null check (url ~ '^https?://' and length(url) <= 600),
  camadas              text check (camadas is null or length(camadas) between 1 and 300),
  versao               text check (versao is null or versao in ('1.1.0', '1.1.1', '1.3.0', '2.0.0')),
  cor                  text not null default '#1f5fa8' check (cor ~ '^#[0-9a-f]{6}$'),
  opacidade            double precision not null default 1 check (opacidade between 0.1 and 1),
  oeste                double precision check (oeste is null or oeste between -180 and 180),
  sul                  double precision check (sul is null or sul between -90 and 90),
  leste                double precision check (leste is null or leste between -180 and 180),
  norte                double precision check (norte is null or norte between -90 and 90),
  zoom_min             integer not null default 0 check (zoom_min between 0 and 24),
  zoom_max             integer not null default 24 check (zoom_max between 0 and 24),
  atribuicao           text check (atribuicao is null or length(atribuicao) <= 200),
  observacao           text check (observacao is null or length(observacao) <= 500),
  ativo                boolean not null default true,
  ordem                integer not null default 0,
  criado_por_email     text,
  atualizado_por_email text,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  constraint mapa_camadas_externas_nome unique (cod_ibge, nome),
  constraint mapa_camadas_externas_pedido check ((tipo in ('xyz', 'tms')) = (camadas is null)),
  constraint mapa_camadas_externas_versao check ((tipo in ('wms', 'wfs')) = (versao is not null)),
  constraint mapa_camadas_externas_zoom check (zoom_min <= zoom_max),
  constraint mapa_camadas_externas_limites check (
    (oeste is null and sul is null and leste is null and norte is null)
    or (oeste is not null and sul is not null and leste is not null and norte is not null and oeste < leste and sul < norte))
);
comment on table public.mapa_camadas_externas is 'Camadas de servidores de mapas externos (WMS, WFS, ArcGIS, XYZ), configuradas pelo administrador (SGA)';
create index if not exists mapa_camadas_externas_mun on public.mapa_camadas_externas (cod_ibge, ordem, id);
alter table public.mapa_camadas_externas enable row level security;
revoke all on table public.mapa_camadas_externas from anon, authenticated;

commit;

-- SGA — Camadas base do município (ortofotos e mapas de fundo) cadastradas pelo administrador (itens F063 e F064)
--
-- public.mapa_camadas_base — um registro por camada: nome, grupo (dentro de um grupo só uma camada fica ligada por vez),
-- tipo ('xyz' ou 'tms' = serviço de blocos {z}/{x}/{y}; 'wms' = serviço WMS; 'geotiff' = arquivo GeoTIFF acessível por
-- endereço https, lido por partes pelo navegador), endereço, limites geográficos (oeste, sul, leste, norte: fora deles
-- nenhum bloco é pedido), faixa de zoom e os ajustes de imagem padrão (opacidade, brilho, contraste, saturação).
-- O sistema não guarda a imagem: guarda onde ela está.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, o mapa segue só com os mapas de fundo que já vêm no sistema.

begin;

create table if not exists public.mapa_camadas_base (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 2 and 80),
  grupo                text not null default 'Imagens do município' check (length(btrim(grupo)) between 2 and 60),
  tipo                 text not null check (tipo in ('xyz', 'tms', 'wms', 'geotiff')),
  url                  text not null check (url ~ '^https://' and length(url) <= 600),
  wms_camadas          text check (wms_camadas is null or length(wms_camadas) <= 300),
  wms_formato          text check (wms_formato is null or wms_formato in ('image/png', 'image/jpeg')),
  wms_versao           text check (wms_versao is null or wms_versao in ('1.1.1', '1.3.0')),
  transparente         boolean not null default false,
  oeste                double precision check (oeste is null or oeste between -180 and 180),
  sul                  double precision check (sul is null or sul between -90 and 90),
  leste                double precision check (leste is null or leste between -180 and 180),
  norte                double precision check (norte is null or norte between -90 and 90),
  zoom_min             integer not null default 0 check (zoom_min between 0 and 24),
  zoom_max             integer not null default 22 check (zoom_max between 0 and 24),
  zoom_nativo_max      integer check (zoom_nativo_max is null or zoom_nativo_max between 0 and 24),
  opacidade            double precision not null default 1 check (opacidade between 0.1 and 1),
  brilho               double precision not null default 1 check (brilho between 0.4 and 1.6),
  contraste            double precision not null default 1 check (contraste between 0.4 and 1.8),
  saturacao            double precision not null default 1 check (saturacao between 0 and 2),
  atribuicao           text,
  observacao           text,
  ativo                boolean not null default true,
  ordem                integer not null default 0,
  criado_por_email     text,
  atualizado_por_email text,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  constraint mapa_camadas_base_nome unique (cod_ibge, nome),
  constraint mapa_camadas_base_wms check (tipo <> 'wms' or wms_camadas is not null),
  constraint mapa_camadas_base_zoom check (zoom_min <= zoom_max),
  constraint mapa_camadas_base_limites check (
    (oeste is null and sul is null and leste is null and norte is null)
    or (oeste is not null and sul is not null and leste is not null and norte is not null and oeste < leste and sul < norte))
);
comment on table public.mapa_camadas_base is 'Camadas base (ortofotos, mapas de fundo) do município, configuradas pelo administrador (SGA)';
create index if not exists mapa_camadas_base_mun on public.mapa_camadas_base (cod_ibge, ordem, id);
alter table public.mapa_camadas_base enable row level security;
revoke all on table public.mapa_camadas_base from anon, authenticated;

commit;

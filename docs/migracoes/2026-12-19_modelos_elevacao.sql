-- SGA — Modelos de elevação do município (MDT e MDS) configurados pelo administrador (item F068; completa F076 e F077)
--
-- public.mapa_modelos_elevacao — um registro por modelo: nome, tipo (MDT = terreno, MDS = superfície), formato
-- ('geotiff' = arquivo GeoTIFF acessível por endereço https, lido por partes pelo navegador; 'blocos' = serviço de
-- blocos de elevação {z}/{x}/{y} em PNG, codificação terrarium ou mapbox), endereço, e dados informativos (fonte,
-- datum vertical, observação). O sistema não guarda o arquivo: guarda onde ele está.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, as ferramentas de cota e perfil seguem só com o modelo global.

begin;

create table if not exists public.mapa_modelos_elevacao (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 2 and 80),
  tipo                 text not null check (tipo in ('MDT', 'MDS')),
  formato              text not null check (formato in ('geotiff', 'blocos')),
  url                  text not null check (url ~ '^https://' and length(url) <= 600),
  codificacao          text check (codificacao is null or codificacao in ('terrarium', 'mapbox')),
  zoom                 integer check (zoom is null or zoom between 5 and 20),
  fonte                text,
  datum_vertical       text,
  observacao           text,
  ativo                boolean not null default true,
  ordem                integer not null default 0,
  criado_por_email     text,
  atualizado_por_email text,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  constraint mapa_modelos_elevacao_nome unique (cod_ibge, nome),
  constraint mapa_modelos_elevacao_blocos check (formato <> 'blocos' or (codificacao is not null and zoom is not null))
);
comment on table public.mapa_modelos_elevacao is 'Modelos de elevação (MDT/MDS) do município, configurados pelo administrador (SGA)';
create index if not exists mapa_modelos_elevacao_mun on public.mapa_modelos_elevacao (cod_ibge, ordem, id);
alter table public.mapa_modelos_elevacao enable row level security;
revoke all on table public.mapa_modelos_elevacao from anon, authenticated;

commit;

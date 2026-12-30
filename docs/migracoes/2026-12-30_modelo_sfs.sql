-- SGA — Geometrias em EPSG:3857 com índice espacial, e os índices que faltavam (item F029; Luiziana nº 47, Treze de Maio nº 35 e 50)
--
-- O dado é guardado em SIRGAS 2000 (EPSG:4674), que é o sistema oficial do Brasil. O esquema sga_sfs oferece as mesmas feições em EPSG:3857, no padrão
-- OGC Simple Features for SQL: uma visão por camada, com o tipo e o sistema da geometria declarados (aparecem em geometry_columns), e um índice GiST da geometria
-- em 3857 na tabela de origem, que o banco usa quando a consulta é feita pela visão. É o que um programa de SIG ligado direto ao banco lê.
--
-- • Só cria: um esquema, visões e índices. Não altera nem apaga nenhum dado. Pode ser reexecutada sem dano.
-- • O esquema fica fora da API pública do Supabase e sem permissão para anon/authenticated. As visões usam a permissão de quem consulta (security_invoker).
-- • Os atributos importados, que podem ter dado pessoal, não entram nas visões.

begin;

-- colunas de geometria criadas depois da conferência de 15/12/2026, ainda sem índice
create index if not exists cad_numeracoes_eixo_gix on public.cad_numeracoes using gist (eixo);
create index if not exists cem_cemiterios_geom_gix on public.cem_cemiterios using gist (geom);
create index if not exists cem_quadras_geom_gix on public.cem_quadras using gist (geom);
create index if not exists hab_familias_geom_gix on public.hab_familias using gist (geom);
create index if not exists mnt_chamados_geom_gix on public.mnt_chamados using gist (geom);
create index if not exists pgv_avaliacoes_ponto_gix on public.pgv_avaliacoes using gist (ponto);
create index if not exists pgv_avaliacoes_perimetro_gix on public.pgv_avaliacoes using gist (perimetro);
create index if not exists pgv_avaliacao_versoes_ponto_gix on public.pgv_avaliacao_versoes using gist (ponto);
create index if not exists pgv_avaliacao_versoes_perimetro_gix on public.pgv_avaliacao_versoes using gist (perimetro);

create schema if not exists sga_sfs;
comment on schema sga_sfs is 'Camadas do SGA em EPSG:3857, no padrão OGC Simple Features for SQL (só leitura)';
revoke all on schema sga_sfs from public;

create index if not exists cad_lotes_3857_gix on public.cad_lotes using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.lotes with (security_invoker = true) as
  select id, cod_ibge, inscricao, cod_lote, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_lotes;
create index if not exists cad_quadras_3857_gix on public.cad_quadras using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.quadras with (security_invoker = true) as
  select id, cod_ibge, nome, situacao, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_quadras;
create index if not exists cad_logradouros_3857_gix on public.cad_logradouros using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiLineString, 3857)));
create or replace view sga_sfs.logradouros with (security_invoker = true) as
  select id, cod_ibge, nome, tipo, situacao, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiLineString, 3857) as geom from public.cad_logradouros;
create index if not exists cad_edificacoes_3857_gix on public.cad_edificacoes using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.edificacoes with (security_invoker = true) as
  select id, cod_ibge, inscricao, cadastro, unidade, face_quadra, numero_predial, situacao, pavimentos, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_edificacoes;
create index if not exists cad_zonas_3857_gix on public.cad_zonas using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.zonas with (security_invoker = true) as
  select id, cod_ibge, sigla, nome, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_zonas;
create index if not exists cad_bairros_3857_gix on public.cad_bairros using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.bairros with (security_invoker = true) as
  select id, cod_ibge, codigo, nome, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_bairros;
create index if not exists cad_distritos_3857_gix on public.cad_distritos using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.distritos with (security_invoker = true) as
  select id, cod_ibge, codigo, nome, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_distritos;
create index if not exists cad_setores_3857_gix on public.cad_setores using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.setores with (security_invoker = true) as
  select id, cod_ibge, codigo, nome, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_setores;
create index if not exists cad_loteamentos_3857_gix on public.cad_loteamentos using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.loteamentos with (security_invoker = true) as
  select id, cod_ibge, codigo, nome, situacao, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_loteamentos;
create index if not exists cad_secoes_3857_gix on public.cad_secoes using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiLineString, 3857)));
create or replace view sga_sfs.secoes with (security_invoker = true) as
  select id, cod_ibge, codigo, logradouro, quadra, lado, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiLineString, 3857) as geom from public.cad_secoes;
create index if not exists cad_unidades_3857_gix on public.cad_unidades using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857)));
create or replace view sga_sfs.unidades with (security_invoker = true) as
  select id, cod_ibge, edificacao_id, pavimento, identificacao, tipo, inscricao, area_privativa_m2, atualizado_em, extensions.ST_Transform(geom, 3857)::extensions.geometry(MultiPolygon, 3857) as geom from public.cad_unidades where excluido_em is null;
create index if not exists cam_feicoes_3857_gix on public.cam_feicoes using gist ((extensions.ST_Transform(geom, 3857)::extensions.geometry(Geometry, 3857)));
create or replace view sga_sfs.camadas_feicoes with (security_invoker = true) as
  select f.id, f.cod_ibge, f.camada_id, c.nome as camada, c.estado, extensions.ST_Transform(f.geom, 3857)::extensions.geometry(Geometry, 3857) as geom
    from public.cam_feicoes f join public.cam_camadas c on c.id = f.camada_id where c.excluido_em is null;

revoke all on all tables in schema sga_sfs from public, anon, authenticated;

commit;

select f_table_name as visao, type as tipo, srid from extensions.geometry_columns where f_table_schema = 'sga_sfs' order by 1;

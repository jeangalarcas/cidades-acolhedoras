-- SGA — Esquema base do monitoramento climático (tabelas anteriores às migrações de docs/migracoes/).
--
-- O que é: as 35 tabelas, 5 funções, sequências, índices, restrições, gatilho e políticas de acesso que existem no banco de
-- produção do SGA e que nenhuma migração do repositório cria: municípios, estações da ANA, alertas, relatos do cidadão,
-- bacias, hidrografia, manchas de inundação, endereços do CNEFE e as tabelas de apoio. Só a estrutura: nenhuma linha de dado.
--
-- De onde veio: do esquema do banco de produção (PostgreSQL 17.6, PostGIS 3.3.7), levantado em 30/12/2026 pela rotina
-- "Esquema — levantar do banco, cifrado" (.github/workflows/esquema-levantar.yml) e comparado com um banco montado só
-- pelas migrações. As instruções são as do pg_dump, sem mudança, com três exceções:
--   1. permissões de tabela: aqui a chave pública (papéis anon e authenticated) recebe só leitura nas tabelas que o painel
--      lê direto; em produção havia também TRUNCATE, REFERENCES, TRIGGER e MAINTAIN, restos do padrão da plataforma,
--      tirados pela migração docs/migracoes/2026-12-30_permissoes_base.sql;
--   2. a função rls_auto_enable(), auxiliar da plataforma Supabase, fica de fora;
--   3. as permissões padrão do esquema (ALTER DEFAULT PRIVILEGES da plataforma) ficam de fora.
--
-- Para que serve: criar essas tabelas num banco novo (Docker, homologação), antes das migrações. Roda uma vez, na criação
-- do banco, depois do 05-compat-supabase.sql e antes do 20-migracoes.sh. Num banco que já tem a base (a tabela
-- "municipios" existe), não faz nada. NÃO é uma migração de produção: lá essas tabelas já existem.
--
-- As tabelas nascem vazias. O painel de monitoramento precisa da carga delas (municípios, estações, bacias etc.),
-- que não faz parte deste arquivo.

select to_regclass('public.municipios') is not null as sga_base_ja_existe \gset
\if :sga_base_ja_existe
  \echo 'SGA: o esquema base do monitoramento já existe neste banco; nada a fazer.'
  \quit
\endif

begin;
create extension if not exists unaccent schema extensions;     -- usada pelo gatilho que acha o município da estação pelo nome
set local check_function_bodies = false;
set local client_min_messages = warning;
select pg_catalog.set_config('search_path', '', true);          -- como no pg_dump: todos os nomes vêm com o esquema

-- FUNCTION: contar_imoveis_regiao(jsonb)
CREATE FUNCTION public.contar_imoveis_regiao(geojson jsonb) RETURNS TABLE(cod_especie smallint, especie text, quantidade bigint)
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    AS $$
  SELECT e.cod_especie, esp.descricao, count(*) AS quantidade
  FROM public.cnefe_enderecos e
  JOIN public.cnefe_especies esp USING (cod_especie)
  WHERE extensions.ST_Intersects(
          e.geom,
          extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(geojson::text), 4326))
  GROUP BY e.cod_especie, esp.descricao
  ORDER BY e.cod_especie;
$$;

-- FUNCTION: fn_estacoes_ana_ibge()
CREATE FUNCTION public.fn_estacoes_ana_ibge() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions'
    AS $$
BEGIN
  NEW.rio_nome := NULLIF(NULLIF(trim(coalesce(NEW.rio_nome,'')), ''), 'N/A');
  IF NEW.cod_ibge IS NULL AND NEW.municipio_nome IS NOT NULL THEN
    SELECT m.cod_ibge INTO NEW.cod_ibge FROM municipios m
     WHERE upper(extensions.unaccent(m.nome)) = upper(extensions.unaccent(NEW.municipio_nome)) LIMIT 1;
  END IF;
  RETURN NEW;
END $$;

-- FUNCTION: hidrografia_geojson(smallint, smallint)
CREATE FUNCTION public.hidrografia_geojson(strahler_min smallint DEFAULT 1, strahler_max smallint DEFAULT 99) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    AS $$
SELECT jsonb_build_object(
  'type', 'FeatureCollection',
  'features', coalesce(jsonb_agg(
    jsonb_build_object(
      'type', 'Feature',
      'properties', jsonb_build_object(
        'cotrecho', cotrecho, 'norio', norio, 'strahler', nustrahler,
        'ordem', nuordemcda, 'comp_km', comp_km, 'nutrjus', nutrjus),
      'geometry', extensions.ST_AsGeoJSON(geom, 6)::jsonb)), '[]'::jsonb))
FROM public.hidrografia_trechos
WHERE nustrahler BETWEEN strahler_min AND strahler_max;
$$;

-- FUNCTION: mancha_para_cota(text, integer)
CREATE FUNCTION public.mancha_para_cota(estacao text, cota_cm integer) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    AS $$
WITH faixa AS (
  SELECT min(m.cota_cm) AS cmin, max(m.cota_cm) AS cmax
  FROM public.manchas_inundacao m WHERE m.cod_estacao = estacao
), sel AS (
  SELECT m.* FROM public.manchas_inundacao m
  WHERE m.cod_estacao = estacao AND m.cota_cm <= mancha_para_cota.cota_cm
  ORDER BY m.cota_cm DESC LIMIT 1
)
SELECT CASE
  WHEN (SELECT cmin FROM faixa) IS NULL THEN
    jsonb_build_object('disponivel', false, 'motivo', 'estação sem manchas mapeadas')
  WHEN (SELECT count(*) FROM sel) = 0 THEN
    jsonb_build_object('disponivel', false,
      'motivo', format('cota %s cm abaixo da menor mancha mapeada (%s cm)',
                       mancha_para_cota.cota_cm, (SELECT cmin FROM faixa)),
      'faixa_mapeada_cm', jsonb_build_array((SELECT cmin FROM faixa), (SELECT cmax FROM faixa)))
  ELSE (SELECT jsonb_build_object(
      'disponivel', true,
      'municipio', s.municipio,
      'cod_estacao', s.cod_estacao,
      'cota_solicitada_cm', mancha_para_cota.cota_cm,
      'cota_mancha_cm', s.cota_cm,
      'acima_da_faixa_mapeada', mancha_para_cota.cota_cm > (SELECT cmax FROM faixa),
      'faixa_mapeada_cm', jsonb_build_array((SELECT cmin FROM faixa), (SELECT cmax FROM faixa)),
      'fonte', s.fonte,
      'area_km2', round((extensions.ST_Area(s.geom::extensions.geography)/1e6)::numeric, 2),
      'geometry', extensions.ST_AsGeoJSON(s.geom, 6)::jsonb)
    FROM sel s)
END;
$$;

-- FUNCTION: mancha_simulada(text, smallint)
CREATE FUNCTION public.mancha_simulada(p_regiao text, p_dh_m smallint) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    AS $$
SELECT CASE WHEN count(*) = 0 THEN
  jsonb_build_object('disponivel', false, 'motivo', 'região/profundidade sem simulação')
ELSE jsonb_build_object(
  'disponivel', true, 'simulacao', true,
  'regiao', max(regiao), 'dh_m', max(dh_m), 'fonte', max(fonte),
  'aviso', 'SIMULAÇÃO aproximada (HAND 30m). Não considera diques e bombas. Não substitui mancha oficial.',
  'area_km2', round((extensions.ST_Area(extensions.ST_Union(geom)::extensions.geography)/1e6)::numeric, 1),
  'geometry', extensions.ST_AsGeoJSON(extensions.ST_Union(geom), 5)::jsonb)
END
FROM public.manchas_simuladas
WHERE regiao = p_regiao AND dh_m = p_dh_m;
$$;

-- TABLE: alertas
CREATE TABLE public.alertas (
    id integer NOT NULL,
    municipio_id text,
    nivel text,
    score double precision,
    titulo text,
    descricao text,
    fontes text[],
    ativo boolean DEFAULT true,
    criado_em timestamp with time zone DEFAULT now()
);

-- TABLE: alertas_emitidos
CREATE TABLE public.alertas_emitidos (
    id bigint NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    cod_ibge integer,
    municipio_nome text,
    nivel text NOT NULL,
    cobrade text,
    titulo text NOT NULL,
    descricao text,
    gatilho jsonb,
    fonte_dados text,
    encerrado_em timestamp with time zone
);

-- SEQUENCE: alertas_emitidos_id_seq
ALTER TABLE public.alertas_emitidos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.alertas_emitidos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- SEQUENCE: alertas_id_seq
CREATE SEQUENCE public.alertas_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- SEQUENCE OWNED BY: alertas_id_seq
ALTER SEQUENCE public.alertas_id_seq OWNED BY public.alertas.id;

-- TABLE: alertas_territorio
CREATE TABLE public.alertas_territorio (
    id bigint NOT NULL,
    territorio_id bigint,
    cenario_id bigint,
    origem text NOT NULL,
    nivel text NOT NULL,
    mensagem text NOT NULL,
    payload jsonb,
    valido_de timestamp with time zone NOT NULL,
    valido_ate timestamp with time zone,
    criado_em timestamp with time zone DEFAULT now()
);

-- SEQUENCE: alertas_territorio_id_seq
ALTER TABLE public.alertas_territorio ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.alertas_territorio_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: bacias_rs
CREATE TABLE public.bacias_rs (
    codigo text NOT NULL,
    nome text NOT NULL,
    regiao text NOT NULL,
    geom extensions.geometry(MultiPolygon,4326) NOT NULL
);

-- TABLE: cameras_rio
CREATE TABLE public.cameras_rio (
    slug text NOT NULL,
    nome text NOT NULL,
    municipio_nome text NOT NULL,
    cod_ibge integer,
    rio_nome text,
    url_pagina text NOT NULL,
    fonte text DEFAULT 'niveldorio.com · Infotec Sistemas'::text NOT NULL,
    ativo boolean DEFAULT true NOT NULL
);

-- TABLE: cenario_impactos
CREATE TABLE public.cenario_impactos (
    id bigint NOT NULL,
    cenario_id bigint,
    dimensao text NOT NULL,
    publico text NOT NULL,
    severidade integer,
    descricao text NOT NULL,
    acoes jsonb,
    CONSTRAINT cenario_impactos_dimensao_check CHECK ((dimensao = ANY (ARRAY['mobilidade'::text, 'saude'::text, 'assistencia'::text, 'habitacao'::text, 'economia'::text, 'operacao_gestao'::text]))),
    CONSTRAINT cenario_impactos_publico_check CHECK ((publico = ANY (ARRAY['cidadao'::text, 'gestor'::text]))),
    CONSTRAINT cenario_impactos_severidade_check CHECK (((severidade >= 1) AND (severidade <= 5)))
);

-- SEQUENCE: cenario_impactos_id_seq
ALTER TABLE public.cenario_impactos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.cenario_impactos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: cenario_parametros
CREATE TABLE public.cenario_parametros (
    cenario_id bigint NOT NULL,
    parametro text NOT NULL,
    valor_base numeric,
    valor_min numeric,
    valor_max numeric,
    unidade text,
    fonte text
);

-- TABLE: cenarios
CREATE TABLE public.cenarios (
    id bigint NOT NULL,
    codigo text NOT NULL,
    tipo text NOT NULL,
    nome text NOT NULL,
    descricao text,
    gatilho jsonb,
    CONSTRAINT cenarios_tipo_check CHECK ((tipo = ANY (ARRAY['climatico'::text, 'climatico_social'::text, 'estrutural_social'::text])))
);

-- SEQUENCE: cenarios_id_seq
ALTER TABLE public.cenarios ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.cenarios_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: cnefe_enderecos
CREATE TABLE public.cnefe_enderecos (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
)
PARTITION BY LIST (cod_municipio);

-- TABLE: cnefe_enderecos_4300406
CREATE TABLE public.cnefe_enderecos_4300406 (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
);

-- TABLE: cnefe_enderecos_4304606
CREATE TABLE public.cnefe_enderecos_4304606 (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
);

-- TABLE: cnefe_enderecos_4311403
CREATE TABLE public.cnefe_enderecos_4311403 (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
);

-- TABLE: cnefe_enderecos_4312401
CREATE TABLE public.cnefe_enderecos_4312401 (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
);

-- TABLE: cnefe_enderecos_4319505
CREATE TABLE public.cnefe_enderecos_4319505 (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
);

-- TABLE: cnefe_enderecos_4322400
CREATE TABLE public.cnefe_enderecos_4322400 (
    cod_unico_endereco bigint NOT NULL,
    cod_municipio integer NOT NULL,
    cod_setor text NOT NULL,
    cep text,
    nv_geo_coord smallint NOT NULL,
    cod_especie smallint NOT NULL,
    cod_tipo_especie smallint,
    dsc_estabelecimento text,
    geom extensions.geometry(Point,4326) NOT NULL,
    id bigint NOT NULL
);

-- SEQUENCE: cnefe_enderecos_id_seq
ALTER TABLE public.cnefe_enderecos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.cnefe_enderecos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: cnefe_especies
CREATE TABLE public.cnefe_especies (
    cod_especie smallint NOT NULL,
    descricao text NOT NULL
);

-- TABLE: cnefe_nv_geo_coord
CREATE TABLE public.cnefe_nv_geo_coord (
    nv_geo_coord smallint NOT NULL,
    descricao text NOT NULL
);

-- TABLE: cnefe_tipo_especie
CREATE TABLE public.cnefe_tipo_especie (
    cod_tipo_especie smallint NOT NULL,
    descricao text NOT NULL
);

-- TABLE: cobrade
CREATE TABLE public.cobrade (
    codigo text NOT NULL,
    denominacao text NOT NULL
);

-- TABLE: cotas_referencia
CREATE TABLE public.cotas_referencia (
    codigo_estacao text NOT NULL,
    cota_atencao_cm numeric,
    cota_alerta_cm numeric,
    cota_inundacao_cm numeric,
    fonte text NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cotas_referencia_check CHECK (((cota_atencao_cm IS NULL) OR (cota_alerta_cm IS NULL) OR (cota_atencao_cm <= cota_alerta_cm))),
    CONSTRAINT cotas_referencia_check1 CHECK (((cota_alerta_cm IS NULL) OR (cota_inundacao_cm IS NULL) OR (cota_alerta_cm <= cota_inundacao_cm)))
);

-- TABLE: equipamentos
CREATE TABLE public.equipamentos (
    id bigint NOT NULL,
    tipo text NOT NULL,
    nome text NOT NULL,
    endereco text,
    bairro text,
    territorio_id bigint,
    lat double precision,
    lon double precision,
    telefone text,
    capacidade integer,
    operacional boolean DEFAULT true,
    codigo_cnes text,
    fonte_coordenadas text,
    fonte text NOT NULL,
    fonte_url text,
    verificado_em date,
    atualizado_em timestamp with time zone DEFAULT now(),
    CONSTRAINT equipamentos_tipo_check CHECK ((tipo = ANY (ARRAY['hospital'::text, 'ubs'::text, 'caps'::text, 'cras'::text, 'creas'::text, 'abrigo'::text, 'brigada_militar'::text, 'bombeiros'::text, 'terminal'::text, 'escola'::text, 'centro_comunitario'::text, 'outro'::text])))
);

-- SEQUENCE: equipamentos_id_seq
ALTER TABLE public.equipamentos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.equipamentos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: estacoes_ana
CREATE TABLE public.estacoes_ana (
    codigo text NOT NULL,
    nome text,
    tipo text,
    latitude double precision,
    longitude double precision,
    geom extensions.geometry(Point,4326),
    altitude double precision,
    bacia_codigo text,
    sub_bacia_codigo text,
    rio_nome text,
    municipio_nome text,
    uf text,
    responsavel_sigla text,
    operadora_sigla text,
    telemetrica boolean,
    cod_ibge integer,
    ultima_cota_cm double precision,
    ultima_chuva_mm double precision,
    ultima_vazao_m3s double precision,
    ultima_medicao_em timestamp with time zone,
    atualizado_em timestamp with time zone DEFAULT now(),
    categoria text,
    cor text,
    enriquecido_em timestamp with time zone
);

-- TABLE: hidrografia_trechos
CREATE TABLE public.hidrografia_trechos (
    cotrecho bigint NOT NULL,
    cocursodag text,
    cobacia text,
    norio text,
    nutrjus bigint,
    nuordemcda smallint,
    nustrahler smallint,
    comp_km numeric,
    dominialidade text,
    geom extensions.geometry(LineString,4326) NOT NULL
);

-- TABLE: indicador_valores
CREATE TABLE public.indicador_valores (
    id bigint NOT NULL,
    territorio_id bigint NOT NULL,
    indicador_id bigint NOT NULL,
    valor numeric,
    valor_texto text,
    data_ref text NOT NULL,
    status_verificacao text NOT NULL,
    fonte_url text,
    verificado_em date,
    CONSTRAINT indicador_valores_status_verificacao_check CHECK ((status_verificacao = ANY (ARRAY['confirmado'::text, 'ressalva'::text, 'nao_confirmado'::text])))
);

-- SEQUENCE: indicador_valores_id_seq
ALTER TABLE public.indicador_valores ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.indicador_valores_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: indicadores
CREATE TABLE public.indicadores (
    id bigint NOT NULL,
    codigo text NOT NULL,
    nome text NOT NULL,
    unidade text NOT NULL,
    fonte text NOT NULL,
    url_fonte text,
    metodologia text
);

-- SEQUENCE: indicadores_id_seq
ALTER TABLE public.indicadores ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.indicadores_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: leituras_sensores
CREATE TABLE public.leituras_sensores (
    id integer NOT NULL,
    sensor_id text,
    municipio_id text,
    tipo text,
    valor double precision,
    unidade text,
    status text,
    lido_em timestamp with time zone DEFAULT now()
);

-- SEQUENCE: leituras_sensores_id_seq
CREATE SEQUENCE public.leituras_sensores_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- SEQUENCE OWNED BY: leituras_sensores_id_seq
ALTER SEQUENCE public.leituras_sensores_id_seq OWNED BY public.leituras_sensores.id;

-- TABLE: manchas_impacto
CREATE TABLE public.manchas_impacto (
    tipo text NOT NULL,
    ref text NOT NULL,
    cota_ou_dh integer NOT NULL,
    cod_municipio integer NOT NULL,
    cod_especie smallint NOT NULL,
    qtd bigint NOT NULL
);

-- TABLE: manchas_inundacao
CREATE TABLE public.manchas_inundacao (
    id bigint NOT NULL,
    municipio text NOT NULL,
    cod_estacao text NOT NULL,
    cota_cm integer NOT NULL,
    fonte text NOT NULL,
    geom extensions.geometry(MultiPolygon,4326) NOT NULL
);

-- SEQUENCE: manchas_inundacao_id_seq
ALTER TABLE public.manchas_inundacao ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.manchas_inundacao_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: manchas_simuladas
CREATE TABLE public.manchas_simuladas (
    id bigint NOT NULL,
    regiao text NOT NULL,
    dh_m smallint NOT NULL,
    fonte text NOT NULL,
    geom extensions.geometry(MultiPolygon,4326) NOT NULL
);

-- SEQUENCE: manchas_simuladas_id_seq
ALTER TABLE public.manchas_simuladas ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.manchas_simuladas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: municipio_bacia
CREATE TABLE public.municipio_bacia (
    cod_ibge integer NOT NULL,
    bacia_codigo text NOT NULL,
    area_km2 numeric,
    principal boolean DEFAULT false NOT NULL
);

-- TABLE: municipios
CREATE TABLE public.municipios (
    id text NOT NULL,
    nome text NOT NULL,
    cod_ibge integer NOT NULL,
    lat double precision,
    lng double precision,
    populacao integer,
    mesorregiao text,
    microrregiao text,
    bacia_hidrografica text,
    risco_tipo text,
    risco_nivel integer,
    risco_nivel_str text,
    risco_score_ia double precision,
    risco_cor text,
    ana_cod text,
    cemaden_id text,
    monitorado boolean DEFAULT true,
    updated_at timestamp with time zone DEFAULT now(),
    cad_familias_risco integer,
    cad_bolsa_familia integer,
    cad_pcds_idosos integer,
    cad_criancas integer,
    suas_cras integer,
    suas_creas integer,
    suas_acolhimento integer,
    suas_vagas integer,
    suas_assistentes integer,
    samu_viaturas integer,
    samu_equipes_bombeiros integer,
    samu_ocorrencias integer,
    samu_tmr_min integer,
    samu_resgates_24h integer,
    social_atualizado_em timestamp with time zone,
    bacia_codigo text
);

-- TABLE: ocorrencias
CREATE TABLE public.ocorrencias (
    id bigint NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    cod_ibge integer,
    municipio_nome text,
    cobrade text,
    descricao text NOT NULL,
    status text DEFAULT 'aberta'::text NOT NULL,
    dados jsonb,
    encerrado_em timestamp with time zone
);

-- SEQUENCE: ocorrencias_id_seq
ALTER TABLE public.ocorrencias ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ocorrencias_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: relatos_cidadao
CREATE TABLE public.relatos_cidadao (
    id bigint NOT NULL,
    protocolo text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    nome text NOT NULL,
    telefone text NOT NULL,
    email text,
    consentimento boolean DEFAULT false NOT NULL,
    tipo text NOT NULL,
    cobrade text,
    descricao text,
    respostas jsonb,
    endereco text,
    cod_ibge integer,
    municipio_nome text,
    lat double precision,
    lng double precision,
    fotos jsonb,
    status text DEFAULT 'recebido'::text NOT NULL,
    historico jsonb DEFAULT '[]'::jsonb NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relatos_cidadao_status_check CHECK ((status = ANY (ARRAY['recebido'::text, 'em_analise'::text, 'em_atendimento'::text, 'resolvido'::text, 'improcedente'::text])))
);

-- SEQUENCE: relatos_cidadao_id_seq
ALTER TABLE public.relatos_cidadao ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.relatos_cidadao_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: rotas_alternativas
CREATE TABLE public.rotas_alternativas (
    id bigint NOT NULL,
    origem_territorio_id bigint,
    destino_tipo text NOT NULL,
    destino_id bigint NOT NULL,
    modo text NOT NULL,
    vias text[] NOT NULL,
    status text DEFAULT 'livre'::text NOT NULL,
    observacao text,
    fonte text,
    atualizado_em timestamp with time zone DEFAULT now(),
    CONSTRAINT rotas_alternativas_destino_tipo_check CHECK ((destino_tipo = ANY (ARRAY['territorio'::text, 'equipamento'::text]))),
    CONSTRAINT rotas_alternativas_modo_check CHECK ((modo = ANY (ARRAY['onibus'::text, 'carro'::text, 'a_pe'::text, 'misto'::text]))),
    CONSTRAINT rotas_alternativas_status_check CHECK ((status = ANY (ARRAY['livre'::text, 'restrita'::text, 'bloqueada'::text])))
);

-- SEQUENCE: rotas_alternativas_id_seq
ALTER TABLE public.rotas_alternativas ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.rotas_alternativas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- SEQUENCE: seq_protocolo_cidadao
CREATE SEQUENCE public.seq_protocolo_cidadao
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- TABLE: territorios
CREATE TABLE public.territorios (
    id bigint NOT NULL,
    tipo text NOT NULL,
    codigo text,
    nome text NOT NULL,
    parent_id bigint,
    geom_ref text,
    fonte text NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now(),
    CONSTRAINT territorios_tipo_check CHECK ((tipo = ANY (ARRAY['bairro'::text, 'regiao_observapoa'::text, 'regiao_planejamento'::text, 'setor_risco_sgb'::text, 'municipio'::text])))
);

-- SEQUENCE: territorios_id_seq
ALTER TABLE public.territorios ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.territorios_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE ATTACH: cnefe_enderecos_4300406
ALTER TABLE ONLY public.cnefe_enderecos ATTACH PARTITION public.cnefe_enderecos_4300406 FOR VALUES IN (4300406);

-- TABLE ATTACH: cnefe_enderecos_4304606
ALTER TABLE ONLY public.cnefe_enderecos ATTACH PARTITION public.cnefe_enderecos_4304606 FOR VALUES IN (4304606);

-- TABLE ATTACH: cnefe_enderecos_4311403
ALTER TABLE ONLY public.cnefe_enderecos ATTACH PARTITION public.cnefe_enderecos_4311403 FOR VALUES IN (4311403);

-- TABLE ATTACH: cnefe_enderecos_4312401
ALTER TABLE ONLY public.cnefe_enderecos ATTACH PARTITION public.cnefe_enderecos_4312401 FOR VALUES IN (4312401);

-- TABLE ATTACH: cnefe_enderecos_4319505
ALTER TABLE ONLY public.cnefe_enderecos ATTACH PARTITION public.cnefe_enderecos_4319505 FOR VALUES IN (4319505);

-- TABLE ATTACH: cnefe_enderecos_4322400
ALTER TABLE ONLY public.cnefe_enderecos ATTACH PARTITION public.cnefe_enderecos_4322400 FOR VALUES IN (4322400);

-- DEFAULT: alertas id
ALTER TABLE ONLY public.alertas ALTER COLUMN id SET DEFAULT nextval('public.alertas_id_seq'::regclass);

-- DEFAULT: leituras_sensores id
ALTER TABLE ONLY public.leituras_sensores ALTER COLUMN id SET DEFAULT nextval('public.leituras_sensores_id_seq'::regclass);

-- CONSTRAINT: alertas_emitidos alertas_emitidos_pkey
ALTER TABLE ONLY public.alertas_emitidos
    ADD CONSTRAINT alertas_emitidos_pkey PRIMARY KEY (id);

-- CONSTRAINT: alertas alertas_pkey
ALTER TABLE ONLY public.alertas
    ADD CONSTRAINT alertas_pkey PRIMARY KEY (id);

-- CONSTRAINT: alertas_territorio alertas_territorio_pkey
ALTER TABLE ONLY public.alertas_territorio
    ADD CONSTRAINT alertas_territorio_pkey PRIMARY KEY (id);

-- CONSTRAINT: bacias_rs bacias_rs_pkey
ALTER TABLE ONLY public.bacias_rs
    ADD CONSTRAINT bacias_rs_pkey PRIMARY KEY (codigo);

-- CONSTRAINT: cameras_rio cameras_rio_pkey
ALTER TABLE ONLY public.cameras_rio
    ADD CONSTRAINT cameras_rio_pkey PRIMARY KEY (slug);

-- CONSTRAINT: cenario_impactos cenario_impactos_pkey
ALTER TABLE ONLY public.cenario_impactos
    ADD CONSTRAINT cenario_impactos_pkey PRIMARY KEY (id);

-- CONSTRAINT: cenario_parametros cenario_parametros_pkey
ALTER TABLE ONLY public.cenario_parametros
    ADD CONSTRAINT cenario_parametros_pkey PRIMARY KEY (cenario_id, parametro);

-- CONSTRAINT: cenarios cenarios_codigo_key
ALTER TABLE ONLY public.cenarios
    ADD CONSTRAINT cenarios_codigo_key UNIQUE (codigo);

-- CONSTRAINT: cenarios cenarios_pkey
ALTER TABLE ONLY public.cenarios
    ADD CONSTRAINT cenarios_pkey PRIMARY KEY (id);

-- CONSTRAINT: cnefe_enderecos cnefe_enderecos_pkey
ALTER TABLE ONLY public.cnefe_enderecos
    ADD CONSTRAINT cnefe_enderecos_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_enderecos_4300406 cnefe_enderecos_4300406_pkey
ALTER TABLE ONLY public.cnefe_enderecos_4300406
    ADD CONSTRAINT cnefe_enderecos_4300406_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_enderecos_4304606 cnefe_enderecos_4304606_pkey
ALTER TABLE ONLY public.cnefe_enderecos_4304606
    ADD CONSTRAINT cnefe_enderecos_4304606_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_enderecos_4311403 cnefe_enderecos_4311403_pkey
ALTER TABLE ONLY public.cnefe_enderecos_4311403
    ADD CONSTRAINT cnefe_enderecos_4311403_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_enderecos_4312401 cnefe_enderecos_4312401_pkey
ALTER TABLE ONLY public.cnefe_enderecos_4312401
    ADD CONSTRAINT cnefe_enderecos_4312401_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_enderecos_4319505 cnefe_enderecos_4319505_pkey
ALTER TABLE ONLY public.cnefe_enderecos_4319505
    ADD CONSTRAINT cnefe_enderecos_4319505_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_enderecos_4322400 cnefe_enderecos_4322400_pkey
ALTER TABLE ONLY public.cnefe_enderecos_4322400
    ADD CONSTRAINT cnefe_enderecos_4322400_pkey PRIMARY KEY (cod_municipio, id);

-- CONSTRAINT: cnefe_especies cnefe_especies_pkey
ALTER TABLE ONLY public.cnefe_especies
    ADD CONSTRAINT cnefe_especies_pkey PRIMARY KEY (cod_especie);

-- CONSTRAINT: cnefe_nv_geo_coord cnefe_nv_geo_coord_pkey
ALTER TABLE ONLY public.cnefe_nv_geo_coord
    ADD CONSTRAINT cnefe_nv_geo_coord_pkey PRIMARY KEY (nv_geo_coord);

-- CONSTRAINT: cnefe_tipo_especie cnefe_tipo_especie_pkey
ALTER TABLE ONLY public.cnefe_tipo_especie
    ADD CONSTRAINT cnefe_tipo_especie_pkey PRIMARY KEY (cod_tipo_especie);

-- CONSTRAINT: cobrade cobrade_pkey
ALTER TABLE ONLY public.cobrade
    ADD CONSTRAINT cobrade_pkey PRIMARY KEY (codigo);

-- CONSTRAINT: cotas_referencia cotas_referencia_pkey
ALTER TABLE ONLY public.cotas_referencia
    ADD CONSTRAINT cotas_referencia_pkey PRIMARY KEY (codigo_estacao);

-- CONSTRAINT: equipamentos equipamentos_pkey
ALTER TABLE ONLY public.equipamentos
    ADD CONSTRAINT equipamentos_pkey PRIMARY KEY (id);

-- CONSTRAINT: estacoes_ana estacoes_ana_pkey
ALTER TABLE ONLY public.estacoes_ana
    ADD CONSTRAINT estacoes_ana_pkey PRIMARY KEY (codigo);

-- CONSTRAINT: hidrografia_trechos hidrografia_trechos_pkey
ALTER TABLE ONLY public.hidrografia_trechos
    ADD CONSTRAINT hidrografia_trechos_pkey PRIMARY KEY (cotrecho);

-- CONSTRAINT: indicador_valores indicador_valores_pkey
ALTER TABLE ONLY public.indicador_valores
    ADD CONSTRAINT indicador_valores_pkey PRIMARY KEY (id);

-- CONSTRAINT: indicador_valores indicador_valores_territorio_id_indicador_id_data_ref_key
ALTER TABLE ONLY public.indicador_valores
    ADD CONSTRAINT indicador_valores_territorio_id_indicador_id_data_ref_key UNIQUE (territorio_id, indicador_id, data_ref);

-- CONSTRAINT: indicadores indicadores_codigo_key
ALTER TABLE ONLY public.indicadores
    ADD CONSTRAINT indicadores_codigo_key UNIQUE (codigo);

-- CONSTRAINT: indicadores indicadores_pkey
ALTER TABLE ONLY public.indicadores
    ADD CONSTRAINT indicadores_pkey PRIMARY KEY (id);

-- CONSTRAINT: leituras_sensores leituras_sensores_pkey
ALTER TABLE ONLY public.leituras_sensores
    ADD CONSTRAINT leituras_sensores_pkey PRIMARY KEY (id);

-- CONSTRAINT: manchas_impacto manchas_impacto_pkey
ALTER TABLE ONLY public.manchas_impacto
    ADD CONSTRAINT manchas_impacto_pkey PRIMARY KEY (tipo, ref, cota_ou_dh, cod_municipio, cod_especie);

-- CONSTRAINT: manchas_inundacao manchas_inundacao_municipio_cod_estacao_cota_cm_key
ALTER TABLE ONLY public.manchas_inundacao
    ADD CONSTRAINT manchas_inundacao_municipio_cod_estacao_cota_cm_key UNIQUE (municipio, cod_estacao, cota_cm);

-- CONSTRAINT: manchas_inundacao manchas_inundacao_pkey
ALTER TABLE ONLY public.manchas_inundacao
    ADD CONSTRAINT manchas_inundacao_pkey PRIMARY KEY (id);

-- CONSTRAINT: manchas_simuladas manchas_simuladas_pkey
ALTER TABLE ONLY public.manchas_simuladas
    ADD CONSTRAINT manchas_simuladas_pkey PRIMARY KEY (id);

-- CONSTRAINT: manchas_simuladas manchas_simuladas_regiao_dh_m_key
ALTER TABLE ONLY public.manchas_simuladas
    ADD CONSTRAINT manchas_simuladas_regiao_dh_m_key UNIQUE (regiao, dh_m);

-- CONSTRAINT: municipio_bacia municipio_bacia_pkey
ALTER TABLE ONLY public.municipio_bacia
    ADD CONSTRAINT municipio_bacia_pkey PRIMARY KEY (cod_ibge, bacia_codigo);

-- CONSTRAINT: municipios municipios_cod_ibge_key
ALTER TABLE ONLY public.municipios
    ADD CONSTRAINT municipios_cod_ibge_key UNIQUE (cod_ibge);

-- CONSTRAINT: municipios municipios_pkey
ALTER TABLE ONLY public.municipios
    ADD CONSTRAINT municipios_pkey PRIMARY KEY (id);

-- CONSTRAINT: ocorrencias ocorrencias_pkey
ALTER TABLE ONLY public.ocorrencias
    ADD CONSTRAINT ocorrencias_pkey PRIMARY KEY (id);

-- CONSTRAINT: relatos_cidadao relatos_cidadao_pkey
ALTER TABLE ONLY public.relatos_cidadao
    ADD CONSTRAINT relatos_cidadao_pkey PRIMARY KEY (id);

-- CONSTRAINT: relatos_cidadao relatos_cidadao_protocolo_key
ALTER TABLE ONLY public.relatos_cidadao
    ADD CONSTRAINT relatos_cidadao_protocolo_key UNIQUE (protocolo);

-- CONSTRAINT: rotas_alternativas rotas_alternativas_pkey
ALTER TABLE ONLY public.rotas_alternativas
    ADD CONSTRAINT rotas_alternativas_pkey PRIMARY KEY (id);

-- CONSTRAINT: territorios territorios_pkey
ALTER TABLE ONLY public.territorios
    ADD CONSTRAINT territorios_pkey PRIMARY KEY (id);

-- INDEX: alertas_municipio_id_idx
CREATE INDEX alertas_municipio_id_idx ON public.alertas USING btree (municipio_id);

-- INDEX: bacias_rs_geom_gist
CREATE INDEX bacias_rs_geom_gist ON public.bacias_rs USING gist (geom);

-- INDEX: idx_cnefe_enderecos_especie
CREATE INDEX idx_cnefe_enderecos_especie ON ONLY public.cnefe_enderecos USING btree (cod_especie);

-- INDEX: cnefe_enderecos_4300406_cod_especie_idx
CREATE INDEX cnefe_enderecos_4300406_cod_especie_idx ON public.cnefe_enderecos_4300406 USING btree (cod_especie);

-- INDEX: idx_cnefe_enderecos_cod_unico
CREATE INDEX idx_cnefe_enderecos_cod_unico ON ONLY public.cnefe_enderecos USING btree (cod_unico_endereco);

-- INDEX: cnefe_enderecos_4300406_cod_unico_endereco_idx
CREATE INDEX cnefe_enderecos_4300406_cod_unico_endereco_idx ON public.cnefe_enderecos_4300406 USING btree (cod_unico_endereco);

-- INDEX: idx_cnefe_enderecos_geom
CREATE INDEX idx_cnefe_enderecos_geom ON ONLY public.cnefe_enderecos USING gist (geom);

-- INDEX: cnefe_enderecos_4300406_geom_idx
CREATE INDEX cnefe_enderecos_4300406_geom_idx ON public.cnefe_enderecos_4300406 USING gist (geom);

-- INDEX: cnefe_enderecos_4304606_cod_especie_idx
CREATE INDEX cnefe_enderecos_4304606_cod_especie_idx ON public.cnefe_enderecos_4304606 USING btree (cod_especie);

-- INDEX: cnefe_enderecos_4304606_cod_unico_endereco_idx
CREATE INDEX cnefe_enderecos_4304606_cod_unico_endereco_idx ON public.cnefe_enderecos_4304606 USING btree (cod_unico_endereco);

-- INDEX: cnefe_enderecos_4304606_geom_idx
CREATE INDEX cnefe_enderecos_4304606_geom_idx ON public.cnefe_enderecos_4304606 USING gist (geom);

-- INDEX: cnefe_enderecos_4311403_cod_especie_idx
CREATE INDEX cnefe_enderecos_4311403_cod_especie_idx ON public.cnefe_enderecos_4311403 USING btree (cod_especie);

-- INDEX: cnefe_enderecos_4311403_cod_unico_endereco_idx
CREATE INDEX cnefe_enderecos_4311403_cod_unico_endereco_idx ON public.cnefe_enderecos_4311403 USING btree (cod_unico_endereco);

-- INDEX: cnefe_enderecos_4311403_geom_idx
CREATE INDEX cnefe_enderecos_4311403_geom_idx ON public.cnefe_enderecos_4311403 USING gist (geom);

-- INDEX: cnefe_enderecos_4312401_cod_especie_idx
CREATE INDEX cnefe_enderecos_4312401_cod_especie_idx ON public.cnefe_enderecos_4312401 USING btree (cod_especie);

-- INDEX: cnefe_enderecos_4312401_cod_unico_endereco_idx
CREATE INDEX cnefe_enderecos_4312401_cod_unico_endereco_idx ON public.cnefe_enderecos_4312401 USING btree (cod_unico_endereco);

-- INDEX: cnefe_enderecos_4312401_geom_idx
CREATE INDEX cnefe_enderecos_4312401_geom_idx ON public.cnefe_enderecos_4312401 USING gist (geom);

-- INDEX: cnefe_enderecos_4319505_cod_especie_idx
CREATE INDEX cnefe_enderecos_4319505_cod_especie_idx ON public.cnefe_enderecos_4319505 USING btree (cod_especie);

-- INDEX: cnefe_enderecos_4319505_cod_unico_endereco_idx
CREATE INDEX cnefe_enderecos_4319505_cod_unico_endereco_idx ON public.cnefe_enderecos_4319505 USING btree (cod_unico_endereco);

-- INDEX: cnefe_enderecos_4319505_geom_idx
CREATE INDEX cnefe_enderecos_4319505_geom_idx ON public.cnefe_enderecos_4319505 USING gist (geom);

-- INDEX: cnefe_enderecos_4322400_cod_especie_idx
CREATE INDEX cnefe_enderecos_4322400_cod_especie_idx ON public.cnefe_enderecos_4322400 USING btree (cod_especie);

-- INDEX: cnefe_enderecos_4322400_cod_unico_endereco_idx
CREATE INDEX cnefe_enderecos_4322400_cod_unico_endereco_idx ON public.cnefe_enderecos_4322400 USING btree (cod_unico_endereco);

-- INDEX: cnefe_enderecos_4322400_geom_idx
CREATE INDEX cnefe_enderecos_4322400_geom_idx ON public.cnefe_enderecos_4322400 USING gist (geom);

-- INDEX: estacoes_ana_geom_gix
CREATE INDEX estacoes_ana_geom_gix ON public.estacoes_ana USING gist (geom);

-- INDEX: estacoes_ana_ibge_idx
CREATE INDEX estacoes_ana_ibge_idx ON public.estacoes_ana USING btree (cod_ibge);

-- INDEX: estacoes_ana_uf_idx
CREATE INDEX estacoes_ana_uf_idx ON public.estacoes_ana USING btree (uf);

-- INDEX: idx_alertas_emitidos_ibge_data
CREATE INDEX idx_alertas_emitidos_ibge_data ON public.alertas_emitidos USING btree (cod_ibge, criado_em DESC);

-- INDEX: idx_hidro_trechos_geom
CREATE INDEX idx_hidro_trechos_geom ON public.hidrografia_trechos USING gist (geom);

-- INDEX: idx_hidro_trechos_norio
CREATE INDEX idx_hidro_trechos_norio ON public.hidrografia_trechos USING btree (norio);

-- INDEX: idx_hidro_trechos_strahler
CREATE INDEX idx_hidro_trechos_strahler ON public.hidrografia_trechos USING btree (nustrahler);

-- INDEX: idx_manchas_estacao_cota
CREATE INDEX idx_manchas_estacao_cota ON public.manchas_inundacao USING btree (cod_estacao, cota_cm);

-- INDEX: idx_manchas_geom
CREATE INDEX idx_manchas_geom ON public.manchas_inundacao USING gist (geom);

-- INDEX: idx_manchas_sim_geom
CREATE INDEX idx_manchas_sim_geom ON public.manchas_simuladas USING gist (geom);

-- INDEX: idx_mun_bacia
CREATE INDEX idx_mun_bacia ON public.municipios USING btree (bacia_hidrografica);

-- INDEX: idx_mun_nome
CREATE INDEX idx_mun_nome ON public.municipios USING btree (nome);

-- INDEX: idx_mun_risco
CREATE INDEX idx_mun_risco ON public.municipios USING btree (risco_nivel DESC);

-- INDEX: idx_municipio_bacia_bacia
CREATE INDEX idx_municipio_bacia_bacia ON public.municipio_bacia USING btree (bacia_codigo);

-- INDEX: idx_ocorrencias_ibge_data
CREATE INDEX idx_ocorrencias_ibge_data ON public.ocorrencias USING btree (cod_ibge, criado_em DESC);

-- INDEX: idx_relatos_ibge
CREATE INDEX idx_relatos_ibge ON public.relatos_cidadao USING btree (cod_ibge, criado_em DESC);

-- INDEX: idx_relatos_status
CREATE INDEX idx_relatos_status ON public.relatos_cidadao USING btree (status, criado_em DESC);

-- INDEX ATTACH: cnefe_enderecos_4300406_cod_especie_idx
ALTER INDEX public.idx_cnefe_enderecos_especie ATTACH PARTITION public.cnefe_enderecos_4300406_cod_especie_idx;

-- INDEX ATTACH: cnefe_enderecos_4300406_cod_unico_endereco_idx
ALTER INDEX public.idx_cnefe_enderecos_cod_unico ATTACH PARTITION public.cnefe_enderecos_4300406_cod_unico_endereco_idx;

-- INDEX ATTACH: cnefe_enderecos_4300406_geom_idx
ALTER INDEX public.idx_cnefe_enderecos_geom ATTACH PARTITION public.cnefe_enderecos_4300406_geom_idx;

-- INDEX ATTACH: cnefe_enderecos_4300406_pkey
ALTER INDEX public.cnefe_enderecos_pkey ATTACH PARTITION public.cnefe_enderecos_4300406_pkey;

-- INDEX ATTACH: cnefe_enderecos_4304606_cod_especie_idx
ALTER INDEX public.idx_cnefe_enderecos_especie ATTACH PARTITION public.cnefe_enderecos_4304606_cod_especie_idx;

-- INDEX ATTACH: cnefe_enderecos_4304606_cod_unico_endereco_idx
ALTER INDEX public.idx_cnefe_enderecos_cod_unico ATTACH PARTITION public.cnefe_enderecos_4304606_cod_unico_endereco_idx;

-- INDEX ATTACH: cnefe_enderecos_4304606_geom_idx
ALTER INDEX public.idx_cnefe_enderecos_geom ATTACH PARTITION public.cnefe_enderecos_4304606_geom_idx;

-- INDEX ATTACH: cnefe_enderecos_4304606_pkey
ALTER INDEX public.cnefe_enderecos_pkey ATTACH PARTITION public.cnefe_enderecos_4304606_pkey;

-- INDEX ATTACH: cnefe_enderecos_4311403_cod_especie_idx
ALTER INDEX public.idx_cnefe_enderecos_especie ATTACH PARTITION public.cnefe_enderecos_4311403_cod_especie_idx;

-- INDEX ATTACH: cnefe_enderecos_4311403_cod_unico_endereco_idx
ALTER INDEX public.idx_cnefe_enderecos_cod_unico ATTACH PARTITION public.cnefe_enderecos_4311403_cod_unico_endereco_idx;

-- INDEX ATTACH: cnefe_enderecos_4311403_geom_idx
ALTER INDEX public.idx_cnefe_enderecos_geom ATTACH PARTITION public.cnefe_enderecos_4311403_geom_idx;

-- INDEX ATTACH: cnefe_enderecos_4311403_pkey
ALTER INDEX public.cnefe_enderecos_pkey ATTACH PARTITION public.cnefe_enderecos_4311403_pkey;

-- INDEX ATTACH: cnefe_enderecos_4312401_cod_especie_idx
ALTER INDEX public.idx_cnefe_enderecos_especie ATTACH PARTITION public.cnefe_enderecos_4312401_cod_especie_idx;

-- INDEX ATTACH: cnefe_enderecos_4312401_cod_unico_endereco_idx
ALTER INDEX public.idx_cnefe_enderecos_cod_unico ATTACH PARTITION public.cnefe_enderecos_4312401_cod_unico_endereco_idx;

-- INDEX ATTACH: cnefe_enderecos_4312401_geom_idx
ALTER INDEX public.idx_cnefe_enderecos_geom ATTACH PARTITION public.cnefe_enderecos_4312401_geom_idx;

-- INDEX ATTACH: cnefe_enderecos_4312401_pkey
ALTER INDEX public.cnefe_enderecos_pkey ATTACH PARTITION public.cnefe_enderecos_4312401_pkey;

-- INDEX ATTACH: cnefe_enderecos_4319505_cod_especie_idx
ALTER INDEX public.idx_cnefe_enderecos_especie ATTACH PARTITION public.cnefe_enderecos_4319505_cod_especie_idx;

-- INDEX ATTACH: cnefe_enderecos_4319505_cod_unico_endereco_idx
ALTER INDEX public.idx_cnefe_enderecos_cod_unico ATTACH PARTITION public.cnefe_enderecos_4319505_cod_unico_endereco_idx;

-- INDEX ATTACH: cnefe_enderecos_4319505_geom_idx
ALTER INDEX public.idx_cnefe_enderecos_geom ATTACH PARTITION public.cnefe_enderecos_4319505_geom_idx;

-- INDEX ATTACH: cnefe_enderecos_4319505_pkey
ALTER INDEX public.cnefe_enderecos_pkey ATTACH PARTITION public.cnefe_enderecos_4319505_pkey;

-- INDEX ATTACH: cnefe_enderecos_4322400_cod_especie_idx
ALTER INDEX public.idx_cnefe_enderecos_especie ATTACH PARTITION public.cnefe_enderecos_4322400_cod_especie_idx;

-- INDEX ATTACH: cnefe_enderecos_4322400_cod_unico_endereco_idx
ALTER INDEX public.idx_cnefe_enderecos_cod_unico ATTACH PARTITION public.cnefe_enderecos_4322400_cod_unico_endereco_idx;

-- INDEX ATTACH: cnefe_enderecos_4322400_geom_idx
ALTER INDEX public.idx_cnefe_enderecos_geom ATTACH PARTITION public.cnefe_enderecos_4322400_geom_idx;

-- INDEX ATTACH: cnefe_enderecos_4322400_pkey
ALTER INDEX public.cnefe_enderecos_pkey ATTACH PARTITION public.cnefe_enderecos_4322400_pkey;

-- TRIGGER: estacoes_ana trg_estacoes_ana_ibge
CREATE TRIGGER trg_estacoes_ana_ibge BEFORE INSERT OR UPDATE ON public.estacoes_ana FOR EACH ROW EXECUTE FUNCTION public.fn_estacoes_ana_ibge();

-- FK CONSTRAINT: alertas_emitidos alertas_emitidos_cobrade_fkey
ALTER TABLE ONLY public.alertas_emitidos
    ADD CONSTRAINT alertas_emitidos_cobrade_fkey FOREIGN KEY (cobrade) REFERENCES public.cobrade(codigo);

-- FK CONSTRAINT: alertas alertas_municipio_id_fkey
ALTER TABLE ONLY public.alertas
    ADD CONSTRAINT alertas_municipio_id_fkey FOREIGN KEY (municipio_id) REFERENCES public.municipios(id);

-- FK CONSTRAINT: alertas_territorio alertas_territorio_cenario_id_fkey
ALTER TABLE ONLY public.alertas_territorio
    ADD CONSTRAINT alertas_territorio_cenario_id_fkey FOREIGN KEY (cenario_id) REFERENCES public.cenarios(id);

-- FK CONSTRAINT: alertas_territorio alertas_territorio_territorio_id_fkey
ALTER TABLE ONLY public.alertas_territorio
    ADD CONSTRAINT alertas_territorio_territorio_id_fkey FOREIGN KEY (territorio_id) REFERENCES public.territorios(id);

-- FK CONSTRAINT: cenario_impactos cenario_impactos_cenario_id_fkey
ALTER TABLE ONLY public.cenario_impactos
    ADD CONSTRAINT cenario_impactos_cenario_id_fkey FOREIGN KEY (cenario_id) REFERENCES public.cenarios(id);

-- FK CONSTRAINT: cenario_parametros cenario_parametros_cenario_id_fkey
ALTER TABLE ONLY public.cenario_parametros
    ADD CONSTRAINT cenario_parametros_cenario_id_fkey FOREIGN KEY (cenario_id) REFERENCES public.cenarios(id);

-- FK CONSTRAINT: cnefe_enderecos cnefe_enderecos_cod_especie_fkey
ALTER TABLE public.cnefe_enderecos
    ADD CONSTRAINT cnefe_enderecos_cod_especie_fkey FOREIGN KEY (cod_especie) REFERENCES public.cnefe_especies(cod_especie);

-- FK CONSTRAINT: cnefe_enderecos cnefe_enderecos_cod_tipo_especie_fkey
ALTER TABLE public.cnefe_enderecos
    ADD CONSTRAINT cnefe_enderecos_cod_tipo_especie_fkey FOREIGN KEY (cod_tipo_especie) REFERENCES public.cnefe_tipo_especie(cod_tipo_especie);

-- FK CONSTRAINT: cnefe_enderecos cnefe_enderecos_nv_geo_coord_fkey
ALTER TABLE public.cnefe_enderecos
    ADD CONSTRAINT cnefe_enderecos_nv_geo_coord_fkey FOREIGN KEY (nv_geo_coord) REFERENCES public.cnefe_nv_geo_coord(nv_geo_coord);

-- FK CONSTRAINT: cotas_referencia cotas_referencia_codigo_estacao_fkey
ALTER TABLE ONLY public.cotas_referencia
    ADD CONSTRAINT cotas_referencia_codigo_estacao_fkey FOREIGN KEY (codigo_estacao) REFERENCES public.estacoes_ana(codigo);

-- FK CONSTRAINT: equipamentos equipamentos_territorio_id_fkey
ALTER TABLE ONLY public.equipamentos
    ADD CONSTRAINT equipamentos_territorio_id_fkey FOREIGN KEY (territorio_id) REFERENCES public.territorios(id);

-- FK CONSTRAINT: indicador_valores indicador_valores_indicador_id_fkey
ALTER TABLE ONLY public.indicador_valores
    ADD CONSTRAINT indicador_valores_indicador_id_fkey FOREIGN KEY (indicador_id) REFERENCES public.indicadores(id);

-- FK CONSTRAINT: indicador_valores indicador_valores_territorio_id_fkey
ALTER TABLE ONLY public.indicador_valores
    ADD CONSTRAINT indicador_valores_territorio_id_fkey FOREIGN KEY (territorio_id) REFERENCES public.territorios(id);

-- FK CONSTRAINT: municipio_bacia municipio_bacia_bacia_codigo_fkey
ALTER TABLE ONLY public.municipio_bacia
    ADD CONSTRAINT municipio_bacia_bacia_codigo_fkey FOREIGN KEY (bacia_codigo) REFERENCES public.bacias_rs(codigo);

-- FK CONSTRAINT: ocorrencias ocorrencias_cobrade_fkey
ALTER TABLE ONLY public.ocorrencias
    ADD CONSTRAINT ocorrencias_cobrade_fkey FOREIGN KEY (cobrade) REFERENCES public.cobrade(codigo);

-- FK CONSTRAINT: relatos_cidadao relatos_cidadao_cobrade_fkey
ALTER TABLE ONLY public.relatos_cidadao
    ADD CONSTRAINT relatos_cidadao_cobrade_fkey FOREIGN KEY (cobrade) REFERENCES public.cobrade(codigo);

-- FK CONSTRAINT: rotas_alternativas rotas_alternativas_origem_territorio_id_fkey
ALTER TABLE ONLY public.rotas_alternativas
    ADD CONSTRAINT rotas_alternativas_origem_territorio_id_fkey FOREIGN KEY (origem_territorio_id) REFERENCES public.territorios(id);

-- FK CONSTRAINT: territorios territorios_parent_id_fkey
ALTER TABLE ONLY public.territorios
    ADD CONSTRAINT territorios_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.territorios(id);

-- ROW SECURITY: alertas
ALTER TABLE public.alertas ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: alertas_emitidos
ALTER TABLE public.alertas_emitidos ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: alertas_territorio
ALTER TABLE public.alertas_territorio ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: bacias_rs
ALTER TABLE public.bacias_rs ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cameras_rio
ALTER TABLE public.cameras_rio ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cenario_impactos
ALTER TABLE public.cenario_impactos ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cenario_parametros
ALTER TABLE public.cenario_parametros ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cenarios
ALTER TABLE public.cenarios ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos
ALTER TABLE public.cnefe_enderecos ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos_4300406
ALTER TABLE public.cnefe_enderecos_4300406 ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos_4304606
ALTER TABLE public.cnefe_enderecos_4304606 ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos_4311403
ALTER TABLE public.cnefe_enderecos_4311403 ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos_4312401
ALTER TABLE public.cnefe_enderecos_4312401 ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos_4319505
ALTER TABLE public.cnefe_enderecos_4319505 ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_enderecos_4322400
ALTER TABLE public.cnefe_enderecos_4322400 ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_especies
ALTER TABLE public.cnefe_especies ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_nv_geo_coord
ALTER TABLE public.cnefe_nv_geo_coord ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cnefe_tipo_especie
ALTER TABLE public.cnefe_tipo_especie ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cobrade
ALTER TABLE public.cobrade ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: cotas_referencia
ALTER TABLE public.cotas_referencia ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: equipamentos
ALTER TABLE public.equipamentos ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: estacoes_ana
ALTER TABLE public.estacoes_ana ENABLE ROW LEVEL SECURITY;

-- POLICY: estacoes_ana estacoes_ana_select_public
CREATE POLICY estacoes_ana_select_public ON public.estacoes_ana FOR SELECT USING (true);

-- ROW SECURITY: hidrografia_trechos
ALTER TABLE public.hidrografia_trechos ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: indicador_valores
ALTER TABLE public.indicador_valores ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: indicadores
ALTER TABLE public.indicadores ENABLE ROW LEVEL SECURITY;

-- POLICY: alertas leitura_publica
CREATE POLICY leitura_publica ON public.alertas FOR SELECT USING (true);

-- POLICY: alertas_territorio leitura_publica
CREATE POLICY leitura_publica ON public.alertas_territorio FOR SELECT USING (true);

-- POLICY: cenario_impactos leitura_publica
CREATE POLICY leitura_publica ON public.cenario_impactos FOR SELECT USING (true);

-- POLICY: cenario_parametros leitura_publica
CREATE POLICY leitura_publica ON public.cenario_parametros FOR SELECT USING (true);

-- POLICY: cenarios leitura_publica
CREATE POLICY leitura_publica ON public.cenarios FOR SELECT USING (true);

-- POLICY: equipamentos leitura_publica
CREATE POLICY leitura_publica ON public.equipamentos FOR SELECT USING (true);

-- POLICY: indicador_valores leitura_publica
CREATE POLICY leitura_publica ON public.indicador_valores FOR SELECT USING (true);

-- POLICY: indicadores leitura_publica
CREATE POLICY leitura_publica ON public.indicadores FOR SELECT USING (true);

-- POLICY: leituras_sensores leitura_publica
CREATE POLICY leitura_publica ON public.leituras_sensores FOR SELECT USING (true);

-- POLICY: municipios leitura_publica
CREATE POLICY leitura_publica ON public.municipios FOR SELECT USING (true);

-- POLICY: rotas_alternativas leitura_publica
CREATE POLICY leitura_publica ON public.rotas_alternativas FOR SELECT USING (true);

-- POLICY: territorios leitura_publica
CREATE POLICY leitura_publica ON public.territorios FOR SELECT USING (true);

-- ROW SECURITY: leituras_sensores
ALTER TABLE public.leituras_sensores ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: manchas_impacto
ALTER TABLE public.manchas_impacto ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: manchas_inundacao
ALTER TABLE public.manchas_inundacao ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: manchas_simuladas
ALTER TABLE public.manchas_simuladas ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: municipio_bacia
ALTER TABLE public.municipio_bacia ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: municipios
ALTER TABLE public.municipios ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: ocorrencias
ALTER TABLE public.ocorrencias ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: relatos_cidadao
ALTER TABLE public.relatos_cidadao ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: rotas_alternativas
ALTER TABLE public.rotas_alternativas ENABLE ROW LEVEL SECURITY;

-- POLICY: alertas_emitidos sel_publica
CREATE POLICY sel_publica ON public.alertas_emitidos FOR SELECT USING (true);

-- POLICY: bacias_rs sel_publica
CREATE POLICY sel_publica ON public.bacias_rs FOR SELECT USING (true);

-- POLICY: cameras_rio sel_publica
CREATE POLICY sel_publica ON public.cameras_rio FOR SELECT USING (true);

-- POLICY: cnefe_enderecos sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos FOR SELECT USING (true);

-- POLICY: cnefe_enderecos_4300406 sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos_4300406 FOR SELECT USING (true);

-- POLICY: cnefe_enderecos_4304606 sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos_4304606 FOR SELECT USING (true);

-- POLICY: cnefe_enderecos_4311403 sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos_4311403 FOR SELECT USING (true);

-- POLICY: cnefe_enderecos_4312401 sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos_4312401 FOR SELECT USING (true);

-- POLICY: cnefe_enderecos_4319505 sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos_4319505 FOR SELECT USING (true);

-- POLICY: cnefe_enderecos_4322400 sel_publica
CREATE POLICY sel_publica ON public.cnefe_enderecos_4322400 FOR SELECT USING (true);

-- POLICY: cnefe_especies sel_publica
CREATE POLICY sel_publica ON public.cnefe_especies FOR SELECT USING (true);

-- POLICY: cnefe_nv_geo_coord sel_publica
CREATE POLICY sel_publica ON public.cnefe_nv_geo_coord FOR SELECT USING (true);

-- POLICY: cnefe_tipo_especie sel_publica
CREATE POLICY sel_publica ON public.cnefe_tipo_especie FOR SELECT USING (true);

-- POLICY: cobrade sel_publica
CREATE POLICY sel_publica ON public.cobrade FOR SELECT USING (true);

-- POLICY: cotas_referencia sel_publica
CREATE POLICY sel_publica ON public.cotas_referencia FOR SELECT USING (true);

-- POLICY: hidrografia_trechos sel_publica
CREATE POLICY sel_publica ON public.hidrografia_trechos FOR SELECT USING (true);

-- POLICY: manchas_impacto sel_publica
CREATE POLICY sel_publica ON public.manchas_impacto FOR SELECT USING (true);

-- POLICY: manchas_inundacao sel_publica
CREATE POLICY sel_publica ON public.manchas_inundacao FOR SELECT USING (true);

-- POLICY: manchas_simuladas sel_publica
CREATE POLICY sel_publica ON public.manchas_simuladas FOR SELECT USING (true);

-- POLICY: municipio_bacia sel_publica
CREATE POLICY sel_publica ON public.municipio_bacia FOR SELECT USING (true);

-- POLICY: ocorrencias sel_publica
CREATE POLICY sel_publica ON public.ocorrencias FOR SELECT USING (true);

-- ROW SECURITY: territorios
ALTER TABLE public.territorios ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION contar_imoveis_regiao(geojson jsonb)
GRANT ALL ON FUNCTION public.contar_imoveis_regiao(geojson jsonb) TO anon;
GRANT ALL ON FUNCTION public.contar_imoveis_regiao(geojson jsonb) TO authenticated;

-- ACL: FUNCTION fn_estacoes_ana_ibge()
REVOKE ALL ON FUNCTION public.fn_estacoes_ana_ibge() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_estacoes_ana_ibge() TO service_role;

-- ACL: FUNCTION hidrografia_geojson(strahler_min smallint, strahler_max smallint)
GRANT ALL ON FUNCTION public.hidrografia_geojson(strahler_min smallint, strahler_max smallint) TO anon;
GRANT ALL ON FUNCTION public.hidrografia_geojson(strahler_min smallint, strahler_max smallint) TO authenticated;

-- ACL: FUNCTION mancha_para_cota(estacao text, cota_cm integer)
GRANT ALL ON FUNCTION public.mancha_para_cota(estacao text, cota_cm integer) TO anon;
GRANT ALL ON FUNCTION public.mancha_para_cota(estacao text, cota_cm integer) TO authenticated;

-- ACL: FUNCTION mancha_simulada(p_regiao text, p_dh_m smallint)
GRANT ALL ON FUNCTION public.mancha_simulada(p_regiao text, p_dh_m smallint) TO anon;
GRANT ALL ON FUNCTION public.mancha_simulada(p_regiao text, p_dh_m smallint) TO authenticated;

-- PERMISSÕES: leitura pela chave pública só nas tabelas que o painel lê direto do banco
GRANT SELECT ON TABLE public.cnefe_enderecos TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_enderecos_4300406 TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_enderecos_4304606 TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_enderecos_4311403 TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_enderecos_4312401 TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_enderecos_4319505 TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_enderecos_4322400 TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_especies TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_nv_geo_coord TO anon, authenticated;
GRANT SELECT ON TABLE public.cnefe_tipo_especie TO anon, authenticated;
GRANT SELECT ON TABLE public.hidrografia_trechos TO anon, authenticated;
GRANT SELECT ON TABLE public.manchas_impacto TO anon, authenticated;
GRANT SELECT ON TABLE public.manchas_inundacao TO anon, authenticated;
GRANT SELECT ON TABLE public.manchas_simuladas TO anon, authenticated;

commit;

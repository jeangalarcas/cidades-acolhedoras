-- SGA · Configuração das camadas de imagens 360° (F082: Luiziana nº 190, 198 e 199)
-- "configurar o campo da camada utilizado para localizar e associar imagens 360º"; "configurar os campos de orientação da câmera (Heading, Pitch e Roll)";
-- "configurar a correção angular de direção e a altura da câmera para posicionamento dos marcadores".
--
-- Só CRIA: uma tabela, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- i360_config: por camada de imagens 360°, a camada vetorial cujas feições se ligam às fotos (campo_imagem guarda o nome do arquivo da foto), os campos dela com a
--   direção, a inclinação e a rotação da câmera, a correção somada à direção de todas as fotos e a altura da câmera. Camada fora da tabela não tem configuração.

begin;

create table if not exists public.i360_config (
  camada_id            bigint primary key references public.i360_camadas (id),
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  vetorial_id          bigint references public.cam_camadas (id),
  campo_imagem         text check (char_length(campo_imagem) between 1 and 200),
  campo_direcao        text check (char_length(campo_direcao) between 1 and 200),
  campo_inclinacao     text check (char_length(campo_inclinacao) between 1 and 200),
  campo_rotacao        text check (char_length(campo_rotacao) between 1 and 200),
  correcao_graus       numeric(6,2) not null default 0 check (correcao_graus between -180 and 180),
  altura_m             numeric(6,2) check (altura_m > 0 and altura_m <= 1000),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  check ((vetorial_id is null) = (campo_imagem is null)),
  check (vetorial_id is not null or (campo_direcao is null and campo_inclinacao is null and campo_rotacao is null))
);
comment on table public.i360_config is 'Imagens 360°: ligação com uma camada vetorial, campos de orientação, correção angular e altura da câmera (SGA, F082)';
create index if not exists i360_config_vetorial on public.i360_config (vetorial_id);

alter table public.i360_config enable row level security;
revoke all on table public.i360_config from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'i360_config';

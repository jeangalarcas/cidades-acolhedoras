-- SGA — Imagens 360° terrestres e aéreas (F079: Luiziana nº 185 a 188 e 193, Treze de Maio nº 169 e 172, Planalto nº 20,
-- Nova Prata NP57; baixar a imagem: F081)
--
-- • i360_camadas: camada de imagens 360° do município — nome, tipo (terrestre ou aérea), acesso (perfil, logado ou público)
--   e raio de busca da melhor foto para um ponto. Exclusão lógica, com quem excluiu e o motivo.
-- • i360_imagens: cada panorama (projeção equiretangular), com a posição (do GPS do arquivo ou marcada no mapa), a direção do
--   centro da imagem (graus a partir do norte), a data da foto gravada pela câmera, as dimensões e o recorte do panorama
--   (haov/vaov/voffset, quando o arquivo é um recorte da esfera). O arquivo fica no bucket privado "imagens-360"; o caminho
--   não usa o nome original. Exclusão lógica: o arquivo é apagado e o registro fica, com quem excluiu e o motivo.
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Bucket privado com limite de 30 MB por arquivo (o plano gratuito do Supabase aceita até 50 MB) e só imagens.
-- • Só cria; não altera nenhuma tabela existente nem o bucket, se já existir. Pode ser reexecutada sem dano.

begin;

create table if not exists public.i360_camadas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 120),
  tipo                 text not null check (tipo in ('terrestre', 'aerea')),
  acesso               text not null default 'perfil' check (acesso in ('perfil', 'logado', 'publico')),
  raio_busca_m         numeric(7,1) not null check (raio_busca_m >= 1 and raio_busca_m <= 2000),
  descricao            text check (descricao is null or char_length(descricao) <= 1000),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.i360_camadas is 'Imagens 360° — camadas do município: tipo, acesso e raio de busca da melhor foto (SGA, F079)';
create index if not exists i360_camadas_mun on public.i360_camadas (cod_ibge) where excluido_em is null;

create table if not exists public.i360_imagens (
  id                   bigint generated always as identity primary key,
  camada_id            bigint not null references public.i360_camadas (id),
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 1 and 130),
  descricao            text check (descricao is null or char_length(descricao) <= 300),
  caminho              text not null unique,          -- caminho do arquivo dentro do bucket imagens-360
  tipo                 text not null check (tipo in ('image/jpeg', 'image/png', 'image/webp')),
  tamanho              integer not null check (tamanho > 0),
  largura              integer not null check (largura > 0),
  altura               integer not null check (altura > 0),
  geom                 extensions.geometry(Point, 4326) not null,
  altitude_m           numeric(8,2),                   -- altitude do GPS do arquivo (acima do nível do mar), quando houver
  direcao_graus        numeric(5,2) check (direcao_graus is null or (direcao_graus >= 0 and direcao_graus < 360)),
  direcao_origem       text check (direcao_origem is null or direcao_origem in ('gpano', 'exif', 'manual')),
  posicao_origem       text not null check (posicao_origem in ('exif', 'manual')),
  capturada_em         timestamp,                      -- data e hora gravadas pela câmera (DateTimeOriginal, sem fuso)
  haov                 numeric(6,2) check (haov is null or (haov > 0 and haov <= 360)),
  vaov                 numeric(6,2) check (vaov is null or (vaov > 0 and vaov <= 180)),
  voffset              numeric(6,2) check (voffset is null or (voffset >= -90 and voffset <= 90)),
  enviado_por_id       text,
  enviado_por_email    text,
  enviado_em           timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text,
  constraint i360_imagens_recorte check ((haov is null) = (vaov is null) and (haov is null) = (voffset is null))
);
comment on table public.i360_imagens is 'Imagens 360° — panoramas equiretangulares com posição, direção e data da foto (SGA, F079)';
create index if not exists i360_imagens_geom on public.i360_imagens using gist (geom) where excluido_em is null;
create index if not exists i360_imagens_camada on public.i360_imagens (camada_id) where excluido_em is null;
create index if not exists i360_imagens_mun on public.i360_imagens (cod_ibge) where excluido_em is null;

alter table public.i360_camadas enable row level security;
alter table public.i360_imagens enable row level security;
revoke all on table public.i360_camadas from anon, authenticated;
revoke all on table public.i360_imagens from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('imagens-360', 'imagens-360', false, 31457280, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

commit;

-- Conferência: duas tabelas com RLS ligado, sem permissão para anon/authenticated, e o bucket com public = false
select c.relname as tabela, c.relrowsecurity as rls,
       has_table_privilege('anon', c.oid, 'select') as anon_le,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_le
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('i360_camadas', 'i360_imagens')
 order by 1;
select id, public, file_size_limit, array_length(allowed_mime_types, 1) as tipos_aceitos
  from storage.buckets where id = 'imagens-360';

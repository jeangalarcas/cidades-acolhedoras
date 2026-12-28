-- SGA · Imagens TIFF georreferenciadas do município: envio em partes (F066: Luiziana nº 145 a 148)
-- "upload de arquivos TIFF georreferenciados"; "upload de TIFF em partes, com retomada de envio em caso de interrupção";
-- "verificar partes já enviadas de um arquivo TIFF"; "verificar se um TIFF já foi enviado antes do processamento".
--
-- Só CRIA: duas tabelas, índices, RLS, a retirada do acesso de anon/authenticated e o bucket privado "rasters". Não altera nem apaga nada que já
-- existe. Pode ser executada mais de uma vez.
--
-- ras_arquivos: um arquivo por linha. "impressao" identifica o conteúdo (SHA-256 do tamanho e dos SHA-256 das partes, na ordem): dois arquivos iguais
--   têm a mesma, com qualquer nome. O registro permanece depois da exclusão, com quem excluiu e o motivo.
-- ras_partes: as partes do arquivo, criadas já no começo do envio com o SHA-256 que cada uma tem de ter; enviada_em diz quais chegaram.
--   Cada parte fica como um objeto do bucket, porque o plano gratuito do Supabase limita o objeto a 50 MB.

begin;

create table if not exists public.ras_arquivos (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null check (cod_ibge between 1000000 and 9999999),
  nome               text not null check (char_length(nome) between 1 and 124),
  tamanho            bigint not null check (tamanho > 0),
  parte_bytes        integer not null check (parte_bytes > 0),
  impressao          text not null check (impressao ~ '^[0-9a-f]{64}$'),
  largura            integer not null check (largura > 0),
  altura             integer not null check (altura > 0),
  bandas             integer not null check (bandas > 0),
  bits               integer not null check (bits > 0),
  epsg               integer,                -- o que o próprio arquivo informa; nulo quando ele não diz o código
  estado             text not null default 'enviando' check (estado in ('enviando', 'completo')),
  criado_por_email   text,
  criado_em          timestamptz not null default now(),
  concluido_em       timestamptz,
  excluido_em        timestamptz,
  excluido_por_email text,
  motivo_exclusao    text
);
comment on table public.ras_arquivos is 'Imagens TIFF georreferenciadas enviadas pelo município (SGA, F066)';
create unique index if not exists ras_arquivos_impressao on public.ras_arquivos (cod_ibge, impressao) where excluido_em is null;

create table if not exists public.ras_partes (
  raster_id   bigint not null references public.ras_arquivos (id) on delete cascade,
  n           integer not null check (n > 0),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  caminho     text,                          -- caminho do objeto no bucket rasters
  enviada_em  timestamptz,
  primary key (raster_id, n)
);
comment on table public.ras_partes is 'Partes das imagens TIFF enviadas (SGA, F066)';

alter table public.ras_arquivos enable row level security;
alter table public.ras_partes enable row level security;
revoke all on table public.ras_arquivos from anon, authenticated;
revoke all on table public.ras_partes from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rasters', 'rasters', false, 52428800, array['application/octet-stream'])
on conflict (id) do nothing;

commit;

select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices,
       (select count(*) from storage.buckets where id = 'rasters' and not public) as bucket_privado
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('ras_arquivos', 'ras_partes') order by 1;

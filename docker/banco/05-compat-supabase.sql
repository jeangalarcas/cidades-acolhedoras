-- SGA — Compatibilidade com o Supabase num PostgreSQL/PostGIS comum (imagem oficial postgis/postgis).
-- Roda uma vez, na criação do banco, ANTES do 10_postgis.sh da imagem (a ordem é a do nome do arquivo).
--
-- No Supabase o PostGIS fica no esquema "extensions" e o código do SGA chama as funções assim (extensions.ST_...).
-- Criando aqui o PostGIS nesse esquema, o 10_postgis.sh da imagem encontra a extensão já instalada e não a recria em "public".
create schema if not exists extensions;
create extension if not exists postgis schema extensions;

-- Mesmo caminho de busca do Supabase: o que não vem com esquema procura em public e depois em extensions.
do $$ begin
  execute format('alter database %I set search_path = "$user", public, extensions', current_database());
end $$;
set search_path = "$user", public, extensions;

-- Papéis que as migrações citam (revoke/grant). No Supabase são os papéis da API pública; aqui não entram no banco
-- (NOLOGIN) e existem só para as migrações rodarem iguais.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon')          then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role')  then create role service_role nologin bypassrls; end if;
end $$;

-- As migrações dos arquivos (anexos, fotos dos relatos) registram os "buckets" do Supabase Storage nesta tabela.
-- Aqui ela só guarda o registro: os arquivos continuam no serviço de armazenamento indicado em SUPABASE_URL.
create schema if not exists storage;
create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  owner              uuid,
  created_at         timestamptz default now(),
  updated_at         timestamptz default now(),
  public             boolean default false,
  avif_autodetection boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  owner_id           text
);

-- SGA — antes de restaurar o dump do esquema public num PostgreSQL comum: o que no Supabase já existe fora dele. Roda depois de docker/banco/05-compat-supabase.sql.
-- APAGA o esquema public do banco. Usado por scripts/testar-restauracao.sh e scripts/homologacao.sh, sempre num banco descartável.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as 'select null::uuid';
create or replace function auth.role() returns text language sql stable as 'select null::text';
create or replace function auth.jwt() returns jsonb language sql stable as 'select null::jsonb';
drop schema if exists public cascade;

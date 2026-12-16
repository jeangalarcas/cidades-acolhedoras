-- SGA — Índices espaciais (GIST) em todas as colunas de geometria
-- Exigência dos editais de SIGWEB: "PostgreSQL/PostGIS com índices espaciais".
-- Cria um índice GIST para cada coluna geometry/geography do schema public que
-- ainda não tenha um. Pode ser reexecutado sem dano (só cria o que falta).

do $$
declare
  c record;
  nome text;
begin
  for c in
    select n.nspname as esquema, t.relname as tabela, a.attname as coluna
      from pg_attribute a
      join pg_class t     on t.oid = a.attrelid and t.relkind in ('r', 'p', 'm')
      join pg_namespace n on n.oid = t.relnamespace
      join pg_type ty     on ty.oid = a.atttypid
     where n.nspname = 'public'
       and ty.typname in ('geometry', 'geography')
       and a.attnum > 0 and not a.attisdropped
  loop
    if not exists (
      select 1
        from pg_index i
        join pg_class ic on ic.oid = i.indexrelid
        join pg_am am    on am.oid = ic.relam
        join pg_attribute ia on ia.attrelid = i.indrelid and ia.attnum = any (i.indkey)
       where i.indrelid = format('%I.%I', c.esquema, c.tabela)::regclass
         and ia.attname = c.coluna
         and am.amname = 'gist'
    ) then
      nome := left(c.tabela || '_' || c.coluna || '_gist', 63);
      execute format('create index if not exists %I on %I.%I using gist (%I)', nome, c.esquema, c.tabela, c.coluna);
      raise notice 'Índice criado: %.% (%)', c.tabela, c.coluna, nome;
    end if;
  end loop;
end $$;

-- Conferência: lista os índices GIST existentes
select tablename, indexname from pg_indexes where indexdef ilike '%using gist%' order by 1, 2;

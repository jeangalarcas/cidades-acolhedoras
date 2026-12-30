-- SGA — Tabelas do monitoramento climático: tira da chave pública as permissões que sobraram (item F004)
--
-- As 35 tabelas anteriores às migrações (as de docker/banco/15-esquema-base.sql) ficaram, no banco de produção, com as
-- permissões TRUNCATE, REFERENCES, TRIGGER e MAINTAIN para os papéis da chave pública (anon e authenticated), resto do
-- padrão da plataforma. O painel e a API não usam nenhuma delas, e a segurança por linha (RLS) não vale para TRUNCATE.
--
-- • Tira só essas quatro permissões, só dessas 35 tabelas e só desses dois papéis.
-- • A leitura (SELECT) que 14 dessas tabelas dão ao painel NÃO muda: a migração confere isso e desfaz tudo se mudar.
-- • Não mexe em nenhuma linha de dado, em nenhuma política de acesso e em nenhuma outra tabela ou papel.
-- • NÃO é uma migração que só cria: é um REVOKE, autorizado por Jean em 30/12/2026.
-- • Pode ser reexecutada sem dano: tirar uma permissão que já não existe não faz nada. Num banco novo (Docker), onde
--   essas permissões nunca existiram, não muda nada.
-- • MAINTAIN só existe a partir do PostgreSQL 17; em versão anterior ela não é citada.
-- • Se alguma dessas permissões continuar depois do REVOKE (dada por outro papel), a migração para com erro e nada muda.

begin;

do $$
declare
  tabelas text[] := array[
    'alertas', 'alertas_emitidos', 'alertas_territorio', 'bacias_rs', 'cameras_rio', 'cenario_impactos',
    'cenario_parametros', 'cenarios', 'cnefe_enderecos', 'cnefe_enderecos_4300406', 'cnefe_enderecos_4304606',
    'cnefe_enderecos_4311403', 'cnefe_enderecos_4312401', 'cnefe_enderecos_4319505', 'cnefe_enderecos_4322400',
    'cnefe_especies', 'cnefe_nv_geo_coord', 'cnefe_tipo_especie', 'cobrade', 'cotas_referencia', 'equipamentos',
    'estacoes_ana', 'hidrografia_trechos', 'indicador_valores', 'indicadores', 'leituras_sensores', 'manchas_impacto',
    'manchas_inundacao', 'manchas_simuladas', 'municipio_bacia', 'municipios', 'ocorrencias', 'relatos_cidadao',
    'rotas_alternativas', 'territorios'];
  papeis text[] := array['anon', 'authenticated'];
  tirar  text[] := array['TRUNCATE', 'REFERENCES', 'TRIGGER'];
  t text; leitura_antes int; leitura_depois int; sobrou text;
begin
  if (select count(*) from pg_roles where rolname = any(papeis)) < 2 then
    raise notice 'SGA: os papéis anon e authenticated não existem neste banco; nada a fazer.';
    return;
  end if;
  if current_setting('server_version_num')::int >= 170000 then tirar := array_append(tirar, 'MAINTAIN'); end if;

  select count(*) into leitura_antes
    from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
   where c.relnamespace = 'public'::regnamespace and c.relname = any(tabelas) and r.rolname = any(papeis) and a.privilege_type = 'SELECT';

  foreach t in array tabelas loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('revoke %s on table public.%I from anon, authenticated', array_to_string(tirar, ', '), t);
    end if;
  end loop;

  select count(*) into leitura_depois
    from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
   where c.relnamespace = 'public'::regnamespace and c.relname = any(tabelas) and r.rolname = any(papeis) and a.privilege_type = 'SELECT';
  if leitura_depois <> leitura_antes then
    raise exception 'SGA: a leitura pública mudou (% antes, % depois); nada foi alterado.', leitura_antes, leitura_depois;
  end if;

  select string_agg(distinct c.relname, ', ' order by c.relname) into sobrou
    from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid = a.grantee
   where c.relnamespace = 'public'::regnamespace and c.relname = any(tabelas) and r.rolname = any(papeis) and a.privilege_type = any(tirar);
  if sobrou is not null then
    raise exception 'SGA: a permissão continua em: %; nada foi alterado.', sobrou;
  end if;
end $$;

commit;

-- SGA — Unidades imobiliárias por pavimento e altura do pavimento na cena 3D (F058: Planalto nº 10)
--
-- • cad_unidades: unidade imobiliária (apartamento, sala comercial, loja, casa, garagem, depósito ou outra) num pavimento de uma
--   edificação do cadastro (1 = térreo; 2 = o pavimento acima; −1, −2… = subsolos), com identificação, inscrição imobiliária,
--   área privativa, observação e, quando vetorizado, o contorno próprio no pavimento. A ligação com a edificação é pelo id, sem
--   chave estrangeira: edificação retirada do cadastro deixa a unidade guardada (não aparece na cena). Exclusão lógica, com motivo.
--   Não repete a mesma identificação no mesmo pavimento da mesma edificação (índice único parcial).
-- • cad_3d_config: altura do pavimento usada para desenhar a cena 3D do município (escolhida pelo administrador).
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.cad_unidades (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  edificacao_id        bigint not null,
  pavimento            smallint not null check (pavimento between -5 and 99 and pavimento <> 0),
  identificacao        text not null check (char_length(identificacao) between 1 and 40),
  tipo                 text not null check (tipo in ('apartamento', 'casa', 'sala_comercial', 'loja', 'garagem', 'deposito', 'outro')),
  inscricao            text check (inscricao is null or char_length(inscricao) <= 40),
  area_privativa_m2    numeric(12,2) check (area_privativa_m2 is null or area_privativa_m2 > 0),
  observacao           text check (observacao is null or char_length(observacao) <= 500),
  geom                 extensions.geometry(MultiPolygon, 4674),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.cad_unidades is 'Cadastro imobiliário — unidades imobiliárias por pavimento das edificações (SGA, F058)';
create unique index if not exists cad_unidades_unica on public.cad_unidades (edificacao_id, pavimento, lower(identificacao)) where excluido_em is null;
create index if not exists cad_unidades_edif on public.cad_unidades (edificacao_id) where excluido_em is null;
create index if not exists cad_unidades_mun on public.cad_unidades (cod_ibge) where excluido_em is null;
create index if not exists cad_unidades_geom on public.cad_unidades using gist (geom) where excluido_em is null;

create table if not exists public.cad_3d_config (
  cod_ibge             integer primary key check (cod_ibge between 1000000 and 9999999),
  altura_pavimento_m   numeric(4,2) not null check (altura_pavimento_m between 2 and 10),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cad_3d_config is 'Cena 3D do cadastro — altura do pavimento por município (SGA, F058)';

alter table public.cad_unidades enable row level security;
alter table public.cad_3d_config enable row level security;
revoke all on table public.cad_unidades from anon, authenticated;
revoke all on table public.cad_3d_config from anon, authenticated;

commit;

-- Conferência: duas tabelas com RLS ligado e sem permissão para anon/authenticated
select c.relname as tabela, c.relrowsecurity as rls,
       has_table_privilege('anon', c.oid, 'select') as anon_le,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_le
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cad_unidades', 'cad_3d_config')
 order by 1;

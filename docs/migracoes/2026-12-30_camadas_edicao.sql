-- SGA · Edição da geometria das camadas do município no mapa (F096: Luiziana nº 252 e 253; Treze de Maio nº 225; Planalto nº 80, obrigatório)
-- A geometria e os dados de cada feição ficam guardados antes de cada alteração ou exclusão feita pelo editor.
--
-- Só CRIA: uma tabela, índice, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- cam_versoes: como a feição era antes da alteração da geometria ou da exclusão. feicao_id não tem ligação com cam_feicoes: a linha fica depois da exclusão.

begin;

create table if not exists public.cam_versoes (
  id            bigint generated always as identity primary key,
  camada_id     bigint not null references public.cam_camadas (id),
  feicao_id     bigint not null,
  cod_ibge      integer not null check (cod_ibge between 1000000 and 9999999),
  operacao      text not null check (operacao in ('alterada', 'excluida')),
  geom          extensions.geometry(Geometry, 4674) not null,
  propriedades  jsonb not null default '{}'::jsonb,
  registros     jsonb not null default '[]'::jsonb,
  estilo        jsonb,
  motivo        text check (char_length(motivo) between 5 and 300),
  usuario_email text,
  feito_em      timestamptz not null default now(),
  check (operacao <> 'excluida' or motivo is not null)
);
comment on table public.cam_versoes is 'Camadas do município: a feição antes de cada alteração da geometria ou exclusão pelo editor (SGA, F096)';
create index if not exists cam_versoes_feicao on public.cam_versoes (camada_id, feicao_id, id);
create index if not exists cam_versoes_geom on public.cam_versoes using gist (geom);

alter table public.cam_versoes enable row level security;
revoke all on table public.cam_versoes from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cam_versoes';

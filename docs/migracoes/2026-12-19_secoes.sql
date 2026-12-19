-- SGA — Seções (faces de quadra) do cadastro (item F134; Planalto nº 59 e 70; Nova Prata NP30)
--
-- Uma tabela de linhas, no mesmo molde das demais camadas do cadastro: código da seção, logradouro, quadra, lado
-- (par ou ímpar), valor do m² de terreno (para a planta de valores, quando houver), observação, atributos livres,
-- origem e geometria em SIRGAS 2000 (EPSG:4674). A ligação com lotes e edificações é espacial (pela proximidade).
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria a tabela e amplia a lista de camadas aceitas no histórico e nos anexos (troca do CHECK; nenhum registro
--   é tocado). Pode ser reexecutada sem dano.
-- • Sem esta migração, a camada de seções responde 503 e o resto do cadastro segue como está.

begin;

create table if not exists public.cad_secoes (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  codigo        text not null check (length(btrim(codigo)) between 1 and 40),
  logradouro    text,
  quadra        text,
  lado          text check (lado is null or lado in ('par', 'impar')),
  valor_m2      numeric(14, 2) check (valor_m2 is null or valor_m2 >= 0),
  observacao    text,
  atributos     jsonb not null default '{}'::jsonb,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  geom          extensions.geometry(MultiLineString, 4674) not null
);
comment on table public.cad_secoes is 'Cadastro — seções (faces de quadra) do município (SGA)';
create index if not exists cad_secoes_geom on public.cad_secoes using gist (geom);
create index if not exists cad_secoes_mun  on public.cad_secoes (cod_ibge, codigo);
alter table public.cad_secoes enable row level security;
revoke all on table public.cad_secoes from anon, authenticated;

alter table public.cad_historico drop constraint if exists cad_historico_camada_check;
alter table public.cad_historico add constraint cad_historico_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes', 'zonas', 'bairros', 'distritos', 'setores', 'loteamentos', 'secoes'));

alter table public.cad_anexos drop constraint if exists cad_anexos_camada_check;
alter table public.cad_anexos add constraint cad_anexos_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes', 'secoes', 'projeto'));

commit;

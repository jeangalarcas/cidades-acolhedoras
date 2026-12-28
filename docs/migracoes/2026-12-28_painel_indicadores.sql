-- SGA · Painel de indicadores do município (F085 a F089: Luiziana nº 201 a 220; Treze de Maio nº 179 a 197)
-- "dashboard por projeto"; "criação, edição e exclusão de páginas de dashboard"; "página padrão principal"; "indicadores em formato de card" e "de gráfico";
-- "reordenação dos indicadores"; "criação de seções dentro do dashboard".
--
-- Só CRIA: uma tabela, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- pnl_paginas: uma linha por página. secoes: [{ nome, indicadores: [{ tipo, titulo, camada, metrica, filtro, grafico }] }], na ordem em que aparecem.
--   versao sobe a cada gravação: quem gravar por cima de uma versão antiga é avisado.

begin;

create table if not exists public.pnl_paginas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 80),
  principal            boolean not null default false,
  secoes               jsonb not null default '[]'::jsonb check (jsonb_typeof(secoes) = 'array'),
  versao               integer not null default 1,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.pnl_paginas is 'Páginas do painel de indicadores do município, com seções, cards e gráficos (SGA, F085 a F089)';
create unique index if not exists pnl_paginas_nome on public.pnl_paginas (cod_ibge, lower(nome));
create unique index if not exists pnl_paginas_principal on public.pnl_paginas (cod_ibge) where principal;

alter table public.pnl_paginas enable row level security;
revoke all on table public.pnl_paginas from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'pnl_paginas';

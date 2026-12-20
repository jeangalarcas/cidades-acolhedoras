-- SGA — Planta Genérica de Valores, etapa 5: laudo da avaliação e outorga onerosa (F174: Planalto nº 214 e 215)
--
-- • pgv_outorga: a fórmula da contrapartida da outorga onerosa do direito de construir de cada município, escrita pelo
--   administrador conforme a lei municipal (o sistema não traz nenhuma), com a base legal e a observação. O laudo usa a
--   fórmula vigente na hora da emissão e mostra qual foi.
--   O coeficiente de aproveitamento básico entra nos parâmetros da zona já existentes (cad_zona_regras.parametros, jsonb):
--   não precisa de coluna nova.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nenhuma tabela existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.pgv_outorga (
  cod_ibge             integer primary key,
  formula              text not null check (length(btrim(formula)) between 1 and 1000),
  base_legal           text,
  observacao           text,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.pgv_outorga is 'PGV — fórmula da outorga onerosa do direito de construir, configurada pelo administrador (SGA)';
alter table public.pgv_outorga enable row level security;
revoke all on table public.pgv_outorga from anon, authenticated;

commit;

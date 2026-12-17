-- SGA — Histórico de alterações do cadastro imobiliário (itens F113 a F115)
-- Toda inclusão, alteração, exclusão e restauração de lote, quadra ou trecho de logradouro
-- feita pela API do SGA grava uma linha aqui: quem, quando, por quê (motivo obrigatório)
-- e o estado da feição antes e depois (dados e geometria), o que permite ver o croqui
-- "antes e depois" e restaurar uma versão.
--
-- • Fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para
--   anon/authenticated). Só a API do SGA lê e grava.
-- • Pode ser reexecutada sem dano: só cria o que falta e não apaga dados.
-- • Sem esta tabela, a API recusa gravar no cadastro (nunca altera sem registrar).

begin;

create table if not exists public.cad_historico (
  id            bigint generated always as identity primary key,
  cod_ibge      integer not null,
  camada        text not null check (camada in ('lotes', 'quadras', 'logradouros')),
  feicao_id     bigint not null,
  operacao      text not null check (operacao in ('inclusao', 'alteracao', 'exclusao', 'restauracao')),
  motivo        text not null check (length(btrim(motivo)) >= 5),
  usuario_id    text,
  usuario_email text,
  feito_em      timestamptz not null default now(),
  grupo         uuid,            -- mesma ação sobre várias feições (ex.: unificação, desmembramento)
  antes         jsonb,           -- estado anterior: colunas, atributos e geometria (GeoJSON, EPSG:4674)
  depois        jsonb            -- estado posterior
);

comment on table public.cad_historico is 'Cadastro imobiliário — histórico de alterações com motivo, usuário e versões (SGA fase 3)';

create index if not exists cad_historico_feicao on public.cad_historico (cod_ibge, camada, feicao_id, feito_em desc);
create index if not exists cad_historico_recente on public.cad_historico (cod_ibge, feito_em desc);

alter table public.cad_historico enable row level security;
revoke all on table public.cad_historico from anon, authenticated;

commit;

-- Conferência
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cad_historico';

-- SGA — Edificações (unidades imobiliárias) no cadastro (itens F134, F135, F136)
--
-- 1) public.cad_edificacoes — contorno de cada edificação vetorizada sobre a ortofoto, com os dados mínimos da
--    unidade imobiliária (inscrição, cadastro imobiliário, número da unidade, face de quadra, número predial),
--    a situação (regular, irregular, em regularização), o número de pavimentos e uma observação.
--    A ligação com o lote é espacial: a edificação pertence ao lote que contém o seu ponto interno.
--    Demais dados prediais ficam no BIC da edificação (tabelas cad_bic_campos e cad_bic, que já aceitam a
--    entidade 'edificacao').
-- 2) public.cad_historico e public.cad_anexos passam a aceitar a camada 'edificacoes' (a lista de valores
--    aceitos é ampliada; nenhum registro existente é tocado).
--
-- • A tabela nova fica fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para
--   anon/authenticated), como as demais tabelas do cadastro.
-- • Não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, a camada Edificações não aparece e o resto do sistema segue como está.

begin;

create table if not exists public.cad_edificacoes (
  id             bigint generated always as identity primary key,
  cod_ibge       integer not null,
  inscricao      text,                 -- inscrição imobiliária da unidade
  cadastro       text,                 -- cadastro imobiliário (código no sistema tributário)
  unidade        text,                 -- número da unidade
  face_quadra    text,
  numero_predial text,
  situacao       text check (situacao is null or situacao in ('regular', 'irregular', 'em_regularizacao')),
  pavimentos     text check (pavimentos is null or pavimentos ~ '^[1-9][0-9]?$'),
  observacao     text,
  atributos      jsonb not null default '{}'::jsonb,
  origem         text,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  geom           extensions.geometry(MultiPolygon, 4674) not null
);

comment on table public.cad_edificacoes is 'Cadastro imobiliário — edificações (unidades imobiliárias) vetorizadas, ligadas ao lote pela posição (SGA)';

create index if not exists cad_edificacoes_geom on public.cad_edificacoes using gist (geom);
create index if not exists cad_edificacoes_mun  on public.cad_edificacoes (cod_ibge);

alter table public.cad_edificacoes enable row level security;
revoke all on table public.cad_edificacoes from anon, authenticated;

-- histórico e anexos: a camada 'edificacoes' passa a ser aceita
alter table public.cad_historico drop constraint if exists cad_historico_camada_check;
alter table public.cad_historico add constraint cad_historico_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes'));

alter table public.cad_anexos drop constraint if exists cad_anexos_camada_check;
alter table public.cad_anexos add constraint cad_anexos_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes', 'projeto'));

commit;

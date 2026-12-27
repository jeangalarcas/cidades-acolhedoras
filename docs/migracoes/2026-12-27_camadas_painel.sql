-- SGA · Camadas vetoriais do município: painel lateral da feição (F043: Luiziana nº 73 a 75; Treze de Maio nº 82 a 84)
-- "No editor do mapa, ao clicar em uma feição, o sistema deverá abrir painel lateral com edição de atributos, anexos e histórico de alterações";
-- "edição do estilo individual da feição"; "resetar o estilo e clonar o estilo da camada pai".
--
-- Só CRIA: três tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe.
-- Pode ser executada mais de uma vez. Usa as tabelas da migração 2026-12-25_camadas_vetoriais.sql e, para os arquivos, o bucket privado
-- "cadastro-anexos" da 2026-12-18_temas_e_anexos.sql.
--
-- cam_historico: uma linha por alteração feita numa feição (atributos, registros vinculados, anexos, estilo): o que mudou, antes e depois, quem e quando.
--   Quando a feição é apagada (a exclusão da camada apaga as feições dela), o histórico dela vai junto (ON DELETE CASCADE).
-- cam_anexos: os arquivos anexados às feições. O arquivo fica no Storage; o registro permanece depois da exclusão, com quem excluiu e o motivo.
-- cam_estilos: o estilo próprio de uma feição; sem linha aqui, vale o da camada.

begin;

create table if not exists public.cam_historico (
  id            bigint generated always as identity primary key,
  camada_id     bigint not null references public.cam_camadas (id),
  feicao_id     bigint not null references public.cam_feicoes (id) on delete cascade,
  cod_ibge      integer not null check (cod_ibge between 1000000 and 9999999),
  operacao      text not null check (operacao ~ '^[a-z_]{3,30}$'),
  alvo          text check (alvo is null or char_length(alvo) <= 300),
  antes         jsonb not null default '{}'::jsonb,
  depois        jsonb not null default '{}'::jsonb,
  usuario_email text,
  feito_em      timestamptz not null default now()
);
comment on table public.cam_historico is 'Histórico de alterações das feições das camadas vetoriais do município (SGA, F043)';
create index if not exists cam_historico_feicao on public.cam_historico (feicao_id, id desc);

create table if not exists public.cam_anexos (
  id                 bigint generated always as identity primary key,
  camada_id          bigint not null references public.cam_camadas (id),
  feicao_id          bigint not null,        -- sem ligação com cam_feicoes: o registro do anexo excluído permanece depois da feição
  cod_ibge           integer not null check (cod_ibge between 1000000 and 9999999),
  nome               text not null check (length(btrim(nome)) between 1 and 200),
  tipo               text not null,          -- tipo conferido pelo conteúdo do arquivo
  tamanho            integer not null check (tamanho > 0),
  caminho            text not null unique,   -- caminho do arquivo dentro do bucket cadastro-anexos
  descricao          text check (descricao is null or char_length(descricao) <= 300),
  enviado_por_email  text,
  enviado_em         timestamptz not null default now(),
  excluido_em        timestamptz,
  excluido_por_email text,
  motivo_exclusao    text
);
comment on table public.cam_anexos is 'Arquivos anexados às feições das camadas vetoriais do município (SGA, F043)';
create index if not exists cam_anexos_feicao on public.cam_anexos (feicao_id) where excluido_em is null;
create index if not exists cam_anexos_camada on public.cam_anexos (camada_id) where excluido_em is null;

create table if not exists public.cam_estilos (
  feicao_id            bigint primary key references public.cam_feicoes (id) on delete cascade,
  camada_id            bigint not null references public.cam_camadas (id),
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  estilo               jsonb not null,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cam_estilos is 'Estilo próprio das feições das camadas vetoriais do município (SGA, F043)';
create index if not exists cam_estilos_camada on public.cam_estilos (camada_id);

alter table public.cam_historico enable row level security;
alter table public.cam_anexos enable row level security;
alter table public.cam_estilos enable row level security;
revoke all on table public.cam_historico from anon, authenticated;
revoke all on table public.cam_anexos from anon, authenticated;
revoke all on table public.cam_estilos from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cam_historico', 'cam_anexos', 'cam_estilos') order by 1;

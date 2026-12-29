-- SGA · Patrimônio público imobiliário (F181: Planalto nº 76 e 77; Nova Prata NP22)
-- "exibição dos patrimônios públicos no mapa identificados de acordo com sua finalidade"; "exibição dos dados do patrimônio público ao selecionar no mapa,
-- incluindo os documentos digitalizados"; incorporação e desincorporação, utilidade pública e imóveis em concessão.
--
-- Só CRIA: cinco tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- pat_finalidades: a lista de finalidades do município (nome e cor no mapa).
-- pat_bens: o bem, com o ponto ou o polígono (SIRGAS 2000). categoria: art. 99 do Código Civil. lote_id é só a referência do lote de onde veio o contorno: sem
--   chave estrangeira, para o bem continuar existindo se o lote for substituído (desmembramento, por exemplo).
-- pat_eventos: incorporação, desincorporação, utilidade pública e concessão; a situação do bem sai deles (server/patrimonio.js). parte: a outra parte do ato
--   (quem vendeu, doou ou recebeu a concessão); pode ser dado pessoal e só sai para o administrador e os técnicos responsáveis.
-- pat_documentos: os arquivos ficam no bucket privado "cadastro-anexos". pat_historico: quem fez o quê, sem o nome da outra parte.

begin;

create table if not exists public.pat_finalidades (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null check (cod_ibge between 1000000 and 9999999),
  nome      text not null check (char_length(nome) between 2 and 60),
  cor       text not null check (cor ~ '^#[0-9a-f]{6}$'),
  criado_por_email text,
  criado_em timestamptz not null default now()
);
create unique index if not exists pat_finalidades_nome on public.pat_finalidades (cod_ibge, lower(nome));

create table if not exists public.pat_bens (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  finalidade_id        bigint not null references public.pat_finalidades (id),
  nome                 text not null check (char_length(nome) between 2 and 120),
  codigo               text check (char_length(codigo) <= 40),
  categoria            text check (categoria in ('uso_comum', 'uso_especial', 'dominical')),
  matricula            text check (char_length(matricula) <= 120),
  endereco             text check (char_length(endereco) <= 200),
  area_documental_m2   numeric(16, 2) check (area_documental_m2 >= 0),
  observacao           text check (char_length(observacao) <= 2000),
  lote_id              bigint,
  geom                 extensions.geometry(Geometry, 4674) not null check (extensions.geometrytype(geom) in ('POINT', 'POLYGON', 'MULTIPOLYGON')),
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  excluido_em          timestamptz,
  excluido_por_email   text,
  motivo_exclusao      text
);
comment on table public.pat_bens is 'Patrimônio público imobiliário do município (SGA, F181)';
create unique index if not exists pat_bens_codigo on public.pat_bens (cod_ibge, lower(codigo)) where codigo is not null and excluido_em is null;
create unique index if not exists pat_bens_lote on public.pat_bens (cod_ibge, lote_id) where lote_id is not null and excluido_em is null;
create index if not exists pat_bens_finalidade on public.pat_bens (finalidade_id);
create index if not exists pat_bens_geom on public.pat_bens using gist (geom);

create table if not exists public.pat_eventos (
  id               bigint generated always as identity primary key,
  bem_id           bigint not null references public.pat_bens (id),
  cod_ibge         integer not null,
  tipo             text not null check (tipo in ('incorporacao', 'desincorporacao', 'utilidade_publica', 'concessao')),
  data             date not null,
  fim              date check (fim >= data),
  forma            text check (char_length(forma) <= 80),
  ato              text not null check (char_length(ato) between 1 and 160),
  valor            numeric(16, 2) check (valor >= 0),
  parte            text check (char_length(parte) <= 160),
  observacao       text check (char_length(observacao) <= 1000),
  encerrado_em     date check (encerrado_em >= data),
  motivo_encerramento text,
  criado_por_email text,
  criado_em        timestamptz not null default now(),
  excluido_em      timestamptz,
  excluido_por_email text,
  motivo_exclusao  text,
  check (tipo in ('utilidade_publica', 'concessao') or (fim is null and encerrado_em is null))
);
create index if not exists pat_eventos_bem on public.pat_eventos (bem_id);

create table if not exists public.pat_documentos (
  id                bigint generated always as identity primary key,
  bem_id            bigint not null references public.pat_bens (id),
  cod_ibge          integer not null,
  nome              text not null,
  tipo              text not null,
  tamanho           integer not null check (tamanho > 0),
  caminho           text not null unique,
  descricao         text check (char_length(descricao) <= 300),
  enviado_por_email text,
  enviado_em        timestamptz not null default now(),
  excluido_em       timestamptz,
  excluido_por_email text,
  motivo_exclusao   text
);
create index if not exists pat_documentos_bem on public.pat_documentos (bem_id);

create table if not exists public.pat_historico (
  id        bigint generated always as identity primary key,
  bem_id    bigint not null references public.pat_bens (id),
  cod_ibge  integer not null,
  acao      text not null,
  detalhe   text,
  por_email text,
  em        timestamptz not null default now()
);
create index if not exists pat_historico_bem on public.pat_historico (bem_id, id desc);

alter table public.pat_finalidades enable row level security;
alter table public.pat_bens enable row level security;
alter table public.pat_eventos enable row level security;
alter table public.pat_documentos enable row level security;
alter table public.pat_historico enable row level security;
revoke all on table public.pat_finalidades, public.pat_bens, public.pat_eventos, public.pat_documentos, public.pat_historico from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('pat_finalidades', 'pat_bens', 'pat_eventos', 'pat_documentos', 'pat_historico') order by 1;

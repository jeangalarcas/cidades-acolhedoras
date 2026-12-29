-- SGA · Arborização e iluminação pública (F183: Nova Prata NP21; F182: Nova Prata NP20)
-- "gestão de árvores, chamados (corte, poda, manejo, plantio), ordens de serviço, relatórios, espécie e fotos"; "cadastro de postes, chamados (reparo, ordem de
-- serviço), manutenção de dados de poste, vínculo com o cadastro imobiliário e controle de estoque".
--
-- Só CRIA: oito tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- modulo: 'arborizacao' ou 'iluminacao', com a mesma estrutura. mnt_itens: árvore ou poste; dados: os campos do módulo (server/manutencao.js). lote_id é só a referência
--   do lote vinculado: sem chave estrangeira, para o item continuar existindo se o lote for substituído.
-- mnt_chamados: solicitante e contato são dado pessoal e só saem para o administrador e os técnicos responsáveis. mnt_ordem_chamados: guarda o resultado de cada
--   chamado em cada ordem (um chamado não feito volta a ficar aberto e pode entrar em outra).
-- mnt_estoque: entradas (positivas) e saídas (negativas); o saldo é a soma. mnt_fotos: os arquivos ficam no bucket privado "cadastro-anexos".

begin;

create table if not exists public.mnt_itens (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null check (cod_ibge between 1000000 and 9999999),
  modulo    text not null check (modulo in ('arborizacao', 'iluminacao')),
  codigo    text check (char_length(codigo) <= 40),
  endereco  text check (char_length(endereco) <= 200),
  observacao text check (char_length(observacao) <= 1000),
  dados     jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  lote_id   bigint,
  retirado_em date,
  geom      extensions.geometry(Point, 4674) not null,
  criado_por_email text, criado_em timestamptz not null default now(),
  atualizado_por_email text, atualizado_em timestamptz not null default now(),
  excluido_em timestamptz, excluido_por_email text, motivo_exclusao text
);
create unique index if not exists mnt_itens_codigo on public.mnt_itens (cod_ibge, modulo, lower(codigo)) where codigo is not null and excluido_em is null;
create index if not exists mnt_itens_mun on public.mnt_itens (cod_ibge, modulo, id);
create index if not exists mnt_itens_geom on public.mnt_itens using gist (geom);

create table if not exists public.mnt_chamados (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null,
  modulo    text not null check (modulo in ('arborizacao', 'iluminacao')),
  numero    integer not null check (numero > 0),
  tipo      text not null check (tipo ~ '^[a-z]{3,20}$'),
  item_id   bigint references public.mnt_itens (id),
  geom      extensions.geometry(Point, 4674) not null,
  endereco  text check (char_length(endereco) <= 200),
  especie   text check (char_length(especie) <= 120),
  descricao text check (char_length(descricao) <= 1000),
  prioridade text not null default 'normal' check (prioridade in ('normal', 'alta', 'urgente')),
  solicitante text check (char_length(solicitante) <= 160),
  contato   text check (char_length(contato) <= 120),
  situacao  text not null default 'aberto' check (situacao in ('aberto', 'em_ordem', 'feito', 'recusado')),
  motivo    text,
  fechado_em date,
  aberto_por_email text, aberto_em timestamptz not null default now()
);
create unique index if not exists mnt_chamados_numero on public.mnt_chamados (cod_ibge, modulo, numero);
create index if not exists mnt_chamados_sit on public.mnt_chamados (cod_ibge, modulo, situacao);
create index if not exists mnt_chamados_item on public.mnt_chamados (item_id);

create table if not exists public.mnt_ordens (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null,
  modulo    text not null check (modulo in ('arborizacao', 'iluminacao')),
  numero    integer not null check (numero > 0),
  equipe    text check (char_length(equipe) <= 120),
  prevista_para date,
  observacao text check (char_length(observacao) <= 1000),
  situacao  text not null default 'aberta' check (situacao in ('aberta', 'concluida', 'cancelada')),
  motivo    text,
  concluida_em date, fechada_por_email text,
  criada_por_email text, criada_em timestamptz not null default now()
);
create unique index if not exists mnt_ordens_numero on public.mnt_ordens (cod_ibge, modulo, numero);

create table if not exists public.mnt_ordem_chamados (
  ordem_id   bigint not null references public.mnt_ordens (id),
  chamado_id bigint not null references public.mnt_chamados (id),
  feito      boolean,
  nota       text check (char_length(nota) <= 300),
  primary key (ordem_id, chamado_id)
);
create index if not exists mnt_ordem_chamados_ch on public.mnt_ordem_chamados (chamado_id);

create table if not exists public.mnt_materiais (
  id       bigint generated always as identity primary key,
  cod_ibge integer not null,
  modulo   text not null check (modulo in ('arborizacao', 'iluminacao')),
  nome     text not null check (char_length(nome) between 2 and 120),
  unidade  text not null check (char_length(unidade) between 1 and 10),
  minimo   numeric(12, 3) not null default 0 check (minimo >= 0),
  criado_por_email text, criado_em timestamptz not null default now()
);
create unique index if not exists mnt_materiais_nome on public.mnt_materiais (cod_ibge, modulo, lower(nome));

create table if not exists public.mnt_estoque (
  id          bigint generated always as identity primary key,
  material_id bigint not null references public.mnt_materiais (id),
  delta       numeric(12, 3) not null check (delta <> 0),
  ordem_id    bigint references public.mnt_ordens (id),
  nota        text check (char_length(nota) <= 200),
  por_email   text, em timestamptz not null default now()
);
create index if not exists mnt_estoque_material on public.mnt_estoque (material_id, id desc);

create table if not exists public.mnt_fotos (
  id         bigint generated always as identity primary key,
  cod_ibge   integer not null,
  modulo     text not null,
  item_id    bigint references public.mnt_itens (id),
  chamado_id bigint references public.mnt_chamados (id),
  nome       text not null,
  tipo       text not null,
  tamanho    integer not null check (tamanho > 0),
  caminho    text not null unique,
  enviada_por_email text, enviada_em timestamptz not null default now(),
  check ((item_id is null) <> (chamado_id is null))
);
create index if not exists mnt_fotos_item on public.mnt_fotos (item_id);
create index if not exists mnt_fotos_chamado on public.mnt_fotos (chamado_id);

create table if not exists public.mnt_historico (
  id        bigint generated always as identity primary key,
  item_id   bigint not null references public.mnt_itens (id),
  acao      text not null,
  detalhe   text,
  por_email text,
  em        timestamptz not null default now()
);
create index if not exists mnt_historico_item on public.mnt_historico (item_id, id desc);

alter table public.mnt_itens enable row level security;
alter table public.mnt_chamados enable row level security;
alter table public.mnt_ordens enable row level security;
alter table public.mnt_ordem_chamados enable row level security;
alter table public.mnt_materiais enable row level security;
alter table public.mnt_estoque enable row level security;
alter table public.mnt_fotos enable row level security;
alter table public.mnt_historico enable row level security;
revoke all on table public.mnt_itens, public.mnt_chamados, public.mnt_ordens, public.mnt_ordem_chamados, public.mnt_materiais, public.mnt_estoque, public.mnt_fotos, public.mnt_historico from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'mnt\_%' order by 1;

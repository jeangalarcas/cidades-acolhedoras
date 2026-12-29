-- SGA · Modelos de documento (F125, F126 e F127: Luiziana nº 333 a 347; Treze de Maio nº 300 a 311)
-- "gerar documentos em formato PDF a partir da seleção de um elemento pertencente a um tema"; "múltiplos modelos por camada, com ativação individual, ordenação e texto
-- configurável para o botão de emissão"; "disponível ao público ou somente no ambiente privado"; "editor visual".
--
-- Só CRIA: duas tabelas, índices, RLS e a retirada do acesso de anon/authenticated. Não altera nem apaga nada que já existe. Pode ser executada mais de uma vez.
--
-- doc_modelos: camada é 'cad:<camada do cadastro>' ou 'mun:<id da camada do município>'; layout é o arquivo de parametrização (regras em server/documentos.js);
--   versao sobe a cada gravação e evita que duas pessoas gravem uma por cima da outra. doc_imagens: brasão, logotipo e outras imagens usadas nos modelos; os arquivos
--   ficam no bucket privado "cadastro-anexos".

begin;

create table if not exists public.doc_modelos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  camada               text not null check (camada ~ '^(cad:[a-z]{2,20}|mun:[1-9][0-9]{0,14})$'),
  nome                 text not null check (char_length(nome) between 2 and 80),
  botao                text not null check (char_length(botao) between 1 and 40),
  ativo                boolean not null default true,
  publico              boolean not null default false,
  ordem                integer not null default 0,
  layout               jsonb not null check (jsonb_typeof(layout) = 'object'),
  versao               integer not null default 1,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
create unique index if not exists doc_modelos_nome on public.doc_modelos (cod_ibge, camada, lower(nome));

create table if not exists public.doc_imagens (
  id                bigint generated always as identity primary key,
  cod_ibge          integer not null check (cod_ibge between 1000000 and 9999999),
  nome              text not null check (char_length(nome) between 1 and 200),
  tipo              text not null check (tipo in ('image/png', 'image/jpeg')),
  largura           integer not null check (largura > 0),
  altura            integer not null check (altura > 0),
  bytes             integer not null check (bytes > 0),
  caminho           text not null unique,
  enviada_por_email text,
  enviada_em        timestamptz not null default now()
);
create index if not exists doc_imagens_municipio on public.doc_imagens (cod_ibge, id);

alter table public.doc_modelos enable row level security;
alter table public.doc_imagens enable row level security;
revoke all on table public.doc_modelos, public.doc_imagens from anon, authenticated;

commit;

select c.relname as tabela, c.relrowsecurity as rls, (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('doc_modelos', 'doc_imagens') order by 1;

-- SGA — Temas de mapa guardados no servidor e anexos do cadastro (itens F091, F094, F095, F121, F122 e F124)
--
-- 1) public.mapa_temas — mapas temáticos salvos por município (classes, mapa de calor, agrupamento).
--    Hoje os temas ficam só no navegador de quem salvou; com esta tabela o administrador salva um
--    tema que vale para todos os usuários do município, e pode ativar, desativar e excluir.
-- 2) public.cad_anexos — registro dos arquivos anexados a lotes, quadras e trechos de logradouro,
--    e dos arquivos gerais do município (camada "projeto", com pasta). Guarda quem enviou, quando,
--    e quem excluiu e por quê. O arquivo em si fica no Storage, não nesta tabela.
-- 3) Bucket PRIVADO "cadastro-anexos" no Storage, com limite de 10 MB por arquivo e só PDF, JPEG,
--    PNG, WebP, DOCX e XLSX. Sem política de acesso: só a API do SGA (chave de serviço) grava e lê,
--    e entrega cada arquivo por endereço assinado de validade curta.
--
-- • As duas tabelas ficam fechadas para a API pública do Supabase (RLS ligado e sem política;
--   sem permissão para anon/authenticated), como as demais tabelas do cadastro.
-- • Não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, a API responde que temas no servidor e anexos ainda não estão habilitados;
--   o resto do sistema segue como está.

begin;

create table if not exists public.mapa_temas (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null,
  nome                 text not null check (length(btrim(nome)) between 2 and 80),
  camada_id            text not null,          -- camada do painel a que o tema se aplica (ex.: cad:lotes)
  camada_nome          text not null,
  config               jsonb not null,         -- definição do tema (tipo, atributo, classes e cores, raio etc.)
  ativo                boolean not null default true,
  criado_por_id        text,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);

comment on table public.mapa_temas is 'Mapas temáticos salvos por município, válidos para todos os usuários (SGA)';

create unique index if not exists mapa_temas_nome on public.mapa_temas (cod_ibge, lower(nome));

alter table public.mapa_temas enable row level security;
revoke all on table public.mapa_temas from anon, authenticated;

create table if not exists public.cad_anexos (
  id                 bigint generated always as identity primary key,
  cod_ibge           integer not null,
  camada             text not null check (camada in ('lotes', 'quadras', 'logradouros', 'projeto')),
  feicao_id          bigint,                 -- id da feição; vazio nos arquivos gerais do município
  pasta              text,                   -- só nos arquivos gerais do município (camada = projeto)
  nome               text not null check (length(btrim(nome)) between 1 and 200),
  tipo               text not null,          -- tipo conferido pelo conteúdo do arquivo (ex.: application/pdf)
  tamanho            integer not null check (tamanho > 0),
  caminho            text not null unique,   -- caminho do arquivo dentro do bucket cadastro-anexos
  descricao          text,
  enviado_por_id     text,
  enviado_por_email  text,
  enviado_em         timestamptz not null default now(),
  excluido_em        timestamptz,            -- preenchido quando o anexo é excluído (o registro permanece)
  excluido_por_email text,
  motivo_exclusao    text,
  constraint cad_anexos_alvo check ((camada = 'projeto') = (feicao_id is null))
);

comment on table public.cad_anexos is 'Cadastro imobiliário — registro dos arquivos anexados a feições e dos arquivos gerais do município (SGA)';

create index if not exists cad_anexos_feicao on public.cad_anexos (cod_ibge, camada, feicao_id) where excluido_em is null;

alter table public.cad_anexos enable row level security;
revoke all on table public.cad_anexos from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cadastro-anexos', 'cadastro-anexos', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

commit;

-- Conferência: duas tabelas com RLS ligado e o bucket com public = false
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('mapa_temas', 'cad_anexos')
 order by 1;
select id, public, file_size_limit, array_length(allowed_mime_types, 1) as tipos_aceitos
  from storage.buckets where id = 'cadastro-anexos';

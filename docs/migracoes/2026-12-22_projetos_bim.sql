-- SGA — Projetos BIM (IFC) e regras de verificação (IDS) (F061: Planalto nº 233 a 235)
--
-- • bim_modelos: projeto BIM do município — arquivo IFC (ISO 10303-21, esquemas IFC2X3, IFC4 e IFC4X3_ADD2), nome, descrição, tamanho,
--   esquema e o que o cabeçalho do arquivo diz (FILE_NAME e FILE_DESCRIPTION). O arquivo fica no bucket privado "projetos-bim"; o
--   caminho não usa o nome original. Exclusão lógica com motivo: o arquivo é apagado e o registro fica.
-- • bim_regras: regras de verificação do município no formato IDS 1.0 da buildingSMART (XML, até 2 MB), com nome, descrição e se
--   está ativa (as ativas entram na análise de inconformidades de todo projeto aberto no município). Exclusão lógica com motivo.
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Bucket privado com limite de 50 MB por arquivo (o máximo do plano gratuito do Supabase) e só application/p21 (registro da IANA
--   para arquivos ISO 10303-21).
-- • Só cria; não altera nenhuma tabela existente nem o bucket, se já existir. Pode ser reexecutada sem dano.

begin;

create table if not exists public.bim_modelos (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 120),
  descricao            text check (descricao is null or char_length(descricao) <= 1000),
  caminho              text not null unique,          -- caminho do arquivo dentro do bucket projetos-bim
  tamanho              bigint not null check (tamanho > 0),
  esquema              text not null check (esquema in ('IFC2X3', 'IFC4', 'IFC4X3_ADD2')),
  info                 jsonb not null default '{}'::jsonb,   -- o que o cabeçalho do IFC diz: esquema declarado, autores, programa de origem
  enviado_por_email    text,
  enviado_em           timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.bim_modelos is 'Projetos BIM (IFC) do município, abertos no visualizador do SGA (SGA, F061)';
create index if not exists bim_modelos_mun on public.bim_modelos (cod_ibge) where excluido_em is null;

create table if not exists public.bim_regras (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 120),
  descricao            text check (descricao is null or char_length(descricao) <= 1000),
  conteudo             text not null check (octet_length(conteudo) between 1 and 2097152),   -- o arquivo IDS (XML)
  info                 jsonb not null default '{}'::jsonb,   -- título, versão e número de especificações do IDS
  ativa                boolean not null default true,
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.bim_regras is 'Regras de verificação de projetos BIM no formato IDS 1.0 (buildingSMART) do município (SGA, F061)';
create index if not exists bim_regras_mun on public.bim_regras (cod_ibge) where excluido_em is null;

alter table public.bim_modelos enable row level security;
alter table public.bim_regras enable row level security;
revoke all on table public.bim_modelos from anon, authenticated;
revoke all on table public.bim_regras from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('projetos-bim', 'projetos-bim', false, 52428800, array['application/p21'])
on conflict (id) do nothing;

commit;

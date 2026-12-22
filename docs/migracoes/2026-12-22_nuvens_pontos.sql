-- SGA — Nuvens de pontos 3D do município (F059: Planalto nº 11 e 12; Nova Prata NP34)
--
-- public.pc_nuvens — um registro por nuvem cadastrada pelo administrador: nome, descrição, endereço (https) do arquivo COPC
-- (Cloud Optimized Point Cloud 1.0: um LAZ 1.4 organizado em blocos, lido por partes pelo navegador), sistema de referência
-- quando o arquivo não informa (EPSG), altitude que fica no plano do mapa 3D, cor e tamanho de ponto de partida, e o resumo do
-- que foi lido do arquivo no cadastro (informativo). O sistema não guarda os pontos: guarda onde o arquivo está.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.pc_nuvens (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(btrim(nome)) between 2 and 80),
  descricao            text check (descricao is null or char_length(descricao) <= 500),
  url                  text not null check (url ~ '^https://' and char_length(url) <= 600),
  epsg                 integer check (epsg is null or epsg between 31978 and 31985 or epsg between 32718 and 32725),
  z_base               numeric(8,3) check (z_base is null or z_base between -500 and 9000),
  cor                  text not null default 'rgb' check (cor in ('rgb', 'elevacao', 'intensidade', 'classificacao')),
  tamanho_ponto        numeric(3,1) not null default 2 check (tamanho_ponto between 1 and 10),
  ativa                boolean not null default true,
  ordem                integer not null default 0 check (ordem between 0 and 999),
  info                 jsonb not null default '{}'::jsonb,
  criado_por_email     text,
  atualizado_por_email text,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  constraint pc_nuvens_nome unique (cod_ibge, nome)
);
comment on table public.pc_nuvens is 'Nuvens de pontos 3D (arquivos COPC) do município, cadastradas pelo administrador (SGA, F059)';
create index if not exists pc_nuvens_mun on public.pc_nuvens (cod_ibge, ordem, id);
alter table public.pc_nuvens enable row level security;
revoke all on table public.pc_nuvens from anon, authenticated;

commit;

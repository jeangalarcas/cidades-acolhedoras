-- SGA — Maquete digital georreferenciada (F060: Planalto nº 236 e 237)
--
-- • m3d_maquetes: maquete do município — nome, descrição e quem vê: "todos" os usuários do município com permissão de
--   pesquisa, ou só os "perfis" escolhidos (o administrador e quem grava maquetes veem sempre). Exclusão lógica com motivo.
-- • m3d_elementos: cada elemento 3D da maquete (arquivo GLB, glTF 2.0 binário), com a posição (ponto, graus) e os atributos de
--   posicionamento: altura (m acima do terreno), escala, rumo (graus, horário a partir do norte), inclinação e rotação (graus),
--   ponto de referência (centro da base do modelo ou origem do arquivo) e se aparece. O arquivo fica no bucket privado
--   "maquetes-3d"; o caminho não usa o nome original. Exclusão lógica: o arquivo é apagado e o registro fica.
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Bucket privado com limite de 50 MB por arquivo (o máximo do plano gratuito do Supabase) e só GLB (model/gltf-binary).
-- • Só cria; não altera nenhuma tabela existente nem o bucket, se já existir. Pode ser reexecutada sem dano.

begin;

create table if not exists public.m3d_maquetes (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 2 and 120),
  descricao            text check (descricao is null or char_length(descricao) <= 1000),
  acesso               text not null default 'todos' check (acesso in ('todos', 'perfis')),
  perfis               bigint[] not null default '{}' check (cardinality(perfis) <= 100),   -- ids de seg_perfis que veem (acesso "perfis")
  criado_por_email     text,
  criado_em            timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.m3d_maquetes is 'Maquete digital — maquetes do município e quem vê cada uma (SGA, F060)';
create index if not exists m3d_maquetes_mun on public.m3d_maquetes (cod_ibge) where excluido_em is null;

create table if not exists public.m3d_elementos (
  id                   bigint generated always as identity primary key,
  maquete_id           bigint not null references public.m3d_maquetes (id),
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  nome                 text not null check (char_length(nome) between 1 and 120),
  caminho              text not null unique,          -- caminho do arquivo dentro do bucket maquetes-3d
  tamanho              integer not null check (tamanho > 0),
  info                 jsonb not null default '{}'::jsonb,   -- o que foi lido do GLB: gerador, malhas, triângulos, extensões
  geom                 extensions.geometry(Point, 4326) not null,
  altura_m             numeric(7,2) not null default 0 check (altura_m between -500 and 9000),
  escala               numeric(12,6) not null default 1 check (escala between 0.001 and 1000),
  rumo_graus           numeric(5,2) not null default 0 check (rumo_graus >= 0 and rumo_graus < 360),
  inclinacao_graus     numeric(5,2) not null default 0 check (inclinacao_graus between -90 and 90),
  rotacao_graus        numeric(5,2) not null default 0 check (rotacao_graus between -180 and 180),
  ancora               text not null default 'centro' check (ancora in ('centro', 'origem')),
  visivel              boolean not null default true,
  enviado_por_email    text,
  enviado_em           timestamptz not null default now(),
  atualizado_por_email text,
  atualizado_em        timestamptz,
  excluido_em          timestamptz,
  excluido_por_email   text,
  excluido_motivo      text
);
comment on table public.m3d_elementos is 'Maquete digital — elementos GLB georreferenciados com altura, escala, rumo, inclinação e rotação (SGA, F060)';
create index if not exists m3d_elementos_maquete on public.m3d_elementos (maquete_id) where excluido_em is null;
create index if not exists m3d_elementos_geom on public.m3d_elementos using gist (geom) where excluido_em is null;
create index if not exists m3d_elementos_mun on public.m3d_elementos (cod_ibge) where excluido_em is null;

alter table public.m3d_maquetes enable row level security;
alter table public.m3d_elementos enable row level security;
revoke all on table public.m3d_maquetes from anon, authenticated;
revoke all on table public.m3d_elementos from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maquetes-3d', 'maquetes-3d', false, 52428800, array['model/gltf-binary'])
on conflict (id) do nothing;

commit;

-- SGA — Consultas locacionais da REDESIM (F139: Planalto nº 180 a 191; Nova Prata NP54)
--
-- public.loc_integracao — uma linha por município: se o recebimento está ligado, se a resposta automática pelo zoneamento
--   está ligada e o resumo SHA-256 da chave de integração (a chave em si não é guardada).
-- public.loc_consultas  — uma linha por consulta locacional recebida (do integrador da REDESIM ou digitada no SGA): protocolo,
--   solicitante, nome empresarial, imóvel informado e lote localizado (com o ponto para o mapa), atividades (CNAE), status
--   (em análise, deferido, indeferido), motivo, orientações e a análise que levou ao resultado.
-- public.loc_eventos    — histórico de cada consulta: recebimento, resposta automática, decisões, reabertura, lote vinculado.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.loc_integracao (
  cod_ibge               integer primary key check (cod_ibge between 1000000 and 9999999),
  ativa                  boolean not null default false,
  resposta_automatica    boolean not null default true,
  chave_hash             text check (chave_hash is null or chave_hash ~ '^[0-9a-f]{64}$'),
  chave_final            text check (chave_final is null or char_length(chave_final) = 4),
  chave_criada_em        timestamptz,
  chave_criada_por_email text,
  atualizado_por_email   text,
  atualizado_em          timestamptz not null default now()
);
comment on table public.loc_integracao is 'Consultas locacionais da REDESIM: configuração do recebimento por município; da chave só o resumo SHA-256 (SGA, F139)';
alter table public.loc_integracao enable row level security;
revoke all on table public.loc_integracao from anon, authenticated;

create table if not exists public.loc_consultas (
  id                    bigint generated always as identity primary key,
  cod_ibge              integer not null check (cod_ibge between 1000000 and 9999999),
  protocolo             text not null check (char_length(protocolo) between 1 and 60),
  origem                text not null default 'redesim' check (origem in ('redesim', 'manual')),
  tipo                  text check (tipo is null or char_length(tipo) <= 60),
  recebida_em           timestamptz not null default now(),
  solicitante_nome      text check (solicitante_nome is null or char_length(solicitante_nome) <= 160),
  solicitante_documento text check (solicitante_documento is null or solicitante_documento ~ '^[0-9A-Z]{11}$' or solicitante_documento ~ '^[0-9A-Z]{14}$'),
  solicitante_email     text check (solicitante_email is null or char_length(solicitante_email) <= 160),
  solicitante_telefone  text check (solicitante_telefone is null or char_length(solicitante_telefone) <= 30),
  nome_empresarial      text check (nome_empresarial is null or char_length(nome_empresarial) <= 200),
  inscricao_imobiliaria text check (inscricao_imobiliaria is null or char_length(inscricao_imobiliaria) <= 60),
  cadastro_imobiliario  text check (cadastro_imobiliario is null or char_length(cadastro_imobiliario) <= 60),
  endereco              jsonb not null default '{}'::jsonb,
  atividades            jsonb not null default '[]'::jsonb,
  area_m2               numeric(12,2) check (area_m2 is null or area_m2 > 0),
  observacao            text check (observacao is null or char_length(observacao) <= 1000),
  lote_id               bigint,
  geom                  extensions.geometry(Point, 4674),
  status                text not null check (status in ('em_analise', 'deferido', 'indeferido')),
  automatica            boolean not null default false,
  motivo                text check (motivo is null or char_length(motivo) <= 4000),
  orientacoes           text check (orientacoes is null or char_length(orientacoes) <= 4000),
  analise               jsonb not null default '{}'::jsonb,
  decidida_em           timestamptz,
  decidida_por_email    text,
  resumo_pedido         text not null check (resumo_pedido ~ '^[0-9a-f]{64}$'),
  registrada_por_email  text,
  constraint loc_consultas_protocolo unique (cod_ibge, protocolo),
  constraint loc_consultas_decidida check ((status = 'em_analise') = (decidida_em is null))
);
comment on table public.loc_consultas is 'Consultas locacionais recebidas da REDESIM ou registradas no SGA, com o resultado e a análise (SGA, F139)';
create index if not exists loc_consultas_recentes on public.loc_consultas (cod_ibge, recebida_em desc, id desc);
create index if not exists loc_consultas_status on public.loc_consultas (cod_ibge, status);
create index if not exists loc_consultas_geom on public.loc_consultas using gist (geom);
alter table public.loc_consultas enable row level security;
revoke all on table public.loc_consultas from anon, authenticated;

create table if not exists public.loc_eventos (
  id           bigint generated always as identity primary key,
  consulta_id  bigint not null references public.loc_consultas (id) on delete cascade,
  cod_ibge     integer not null,
  tipo         text not null check (tipo in ('recebida', 'resposta_automatica', 'deferida', 'indeferida', 'reaberta', 'lote_vinculado')),
  de_status    text,
  para_status  text,
  motivo       text check (motivo is null or char_length(motivo) <= 4000),
  automatico   boolean not null default false,
  por_email    text,
  feito_em     timestamptz not null default now()
);
comment on table public.loc_eventos is 'Histórico das consultas locacionais: recebimento, resposta automática, decisões, reabertura e lote vinculado (SGA, F139)';
create index if not exists loc_eventos_consulta on public.loc_eventos (consulta_id, id);
alter table public.loc_eventos enable row level security;
revoke all on table public.loc_eventos from anon, authenticated;

commit;

-- SGA — SINTER / CIB (F140: Planalto nº 216 e 217; Nova Prata NP53)
--
-- public.cib_config      — uma linha por município: o ambiente do Sinter em uso (Testes Prefeituras ou Produção) e a
--   correspondência entre os campos da unidade imobiliária do Sinter e as fontes do cadastro do município.
-- public.cib_imoveis     — o código CIB (Cadastro Imobiliário Brasileiro) de cada lote, por ambiente: o CIB do ambiente de
--   testes não é válido e fica separado do CIB de produção.
-- public.cib_envios      — cada envio ao Sinter (uma unidade, várias, ou arquivo gerado para o envio pela tela do Sinter).
-- public.cib_envio_itens — o resultado de cada lote num envio (efetivado, rejeitado com as falhas, já cadastrado).
-- public.cib_eventos     — histórico do CIB de cada lote: gravado, alterado, removido; por quem, quando e de onde veio.
--
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Nenhuma credencial do Sinter é guardada no banco (client_id e client_secret ficam nas variáveis de ambiente do servidor).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.

begin;

create table if not exists public.cib_config (
  cod_ibge             integer primary key check (cod_ibge between 1000000 and 9999999),
  ambiente             text not null default 'teste' check (ambiente in ('teste', 'producao')),
  correspondencia      jsonb not null default '{}'::jsonb check (jsonb_typeof(correspondencia) = 'object'),
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now()
);
comment on table public.cib_config is 'SINTER/CIB: ambiente em uso e correspondência dos campos da unidade imobiliária por município (SGA, F140)';
alter table public.cib_config enable row level security;
revoke all on table public.cib_config from anon, authenticated;

create table if not exists public.cib_envios (
  id             bigint generated always as identity primary key,
  cod_ibge       integer not null check (cod_ibge between 1000000 and 9999999),
  ambiente       text not null check (ambiente in ('teste', 'producao')),
  modo           text not null check (modo in ('unico', 'lote', 'arquivo', 'consulta')),
  quantidade     integer not null check (quantidade >= 0),
  efetivados     integer not null default 0 check (efetivados >= 0),
  rejeitados     integer not null default 0 check (rejeitados >= 0),
  ja_cadastrados integer not null default 0 check (ja_cadastrados >= 0),
  arquivo_nome   text check (arquivo_nome is null or char_length(arquivo_nome) <= 120),
  arquivo_sha256 text check (arquivo_sha256 is null or arquivo_sha256 ~ '^[0-9a-f]{64}$'),
  observacao     text check (observacao is null or char_length(observacao) <= 500),
  por_email      text,
  criado_em      timestamptz not null default now()
);
comment on table public.cib_envios is 'SINTER/CIB: envios ao Sinter e arquivos gerados para envio (SGA, F140)';
create index if not exists cib_envios_mun on public.cib_envios (cod_ibge, criado_em desc);
alter table public.cib_envios enable row level security;
revoke all on table public.cib_envios from anon, authenticated;

create table if not exists public.cib_envio_itens (
  id        bigint generated always as identity primary key,
  envio_id  bigint not null references public.cib_envios (id) on delete cascade,
  lote_id   bigint not null,
  inscricao text check (inscricao is null or char_length(inscricao) <= 60),
  resultado text not null check (resultado in ('efetivado', 'ja_cadastrada', 'rejeitado', 'sem_resposta', 'nao_localizada')),
  cib       text check (cib is null or cib ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  falhas    jsonb not null default '[]'::jsonb check (jsonb_typeof(falhas) = 'array'),
  mensagem  text check (mensagem is null or char_length(mensagem) <= 400)
);
comment on table public.cib_envio_itens is 'SINTER/CIB: resultado de cada lote em um envio (SGA, F140)';
create index if not exists cib_envio_itens_envio on public.cib_envio_itens (envio_id, id);
alter table public.cib_envio_itens enable row level security;
revoke all on table public.cib_envio_itens from anon, authenticated;

create table if not exists public.cib_imoveis (
  id                   bigint generated always as identity primary key,
  cod_ibge             integer not null check (cod_ibge between 1000000 and 9999999),
  lote_id              bigint not null,
  ambiente             text not null check (ambiente in ('teste', 'producao')),
  inscricao            text check (inscricao is null or char_length(inscricao) <= 60),
  cib                  text not null check (cib ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),      -- 7 caracteres e o dígito verificador, sem hífen (IN RFB nº 2.030/2021, art. 4º)
  dv_ok                boolean not null,                                            -- o dígito verificador confere com a regra da Receita Federal
  situacao             text check (situacao is null or char_length(situacao) <= 40),
  origem               text not null check (origem in ('envio', 'consulta', 'manual', 'planilha')),
  envio_id             bigint references public.cib_envios (id) on delete set null,
  atualizado_por_email text,
  atualizado_em        timestamptz not null default now(),
  constraint cib_imoveis_lote unique (cod_ibge, lote_id, ambiente),
  constraint cib_imoveis_cib unique (cod_ibge, ambiente, cib)
);
comment on table public.cib_imoveis is 'SINTER/CIB: código CIB de cada lote, por ambiente do Sinter (SGA, F140)';
alter table public.cib_imoveis enable row level security;
revoke all on table public.cib_imoveis from anon, authenticated;

create table if not exists public.cib_eventos (
  id        bigint generated always as identity primary key,
  cod_ibge  integer not null check (cod_ibge between 1000000 and 9999999),
  lote_id   bigint not null,
  ambiente  text not null check (ambiente in ('teste', 'producao')),
  evento    text not null check (evento in ('gravado', 'alterado', 'removido')),
  antes     text,
  depois    text,
  origem    text not null check (origem in ('envio', 'consulta', 'manual', 'planilha')),
  motivo    text check (motivo is null or char_length(motivo) <= 300),
  por_email text,
  em        timestamptz not null default now()
);
comment on table public.cib_eventos is 'SINTER/CIB: histórico do CIB de cada lote (SGA, F140)';
create index if not exists cib_eventos_lote on public.cib_eventos (cod_ibge, lote_id, em desc);
alter table public.cib_eventos enable row level security;
revoke all on table public.cib_eventos from anon, authenticated;

commit;

-- Conferência
select c.relname as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_indexes i where i.schemaname = 'public' and i.tablename = c.relname) as indices
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('cib_config', 'cib_envios', 'cib_envio_itens', 'cib_imoveis', 'cib_eventos')
 order by 1;

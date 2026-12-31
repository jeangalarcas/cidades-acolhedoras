-- SGA — Carga em massa do boletim cadastral (BIC) e das pessoas por planilha (Correções, C16)
--
-- public.cad_cargas_boletim       — uma linha por carga: quem fez, quando, o motivo, quantas linhas, boletins, pessoas e vínculos
--                                   entraram e, se a carga foi desfeita, quando, por quem e por quê.
-- public.cad_cargas_boletim_itens — o que a carga fez em cada lote: a linha do histórico do boletim (cad_bic_historico) e as
--                                   pessoas e os vínculos que ela criou. É o que permite desfazer a carga.
--
-- • Não guarda dado pessoal: só números de lote, de pessoa, de vínculo e de histórico.
-- • Tabelas fechadas para a API pública do Supabase (RLS ligado e sem política; sem permissão para anon/authenticated).
-- • Só cria; não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano. Sem ela, as rotas respondem 503.

begin;

create table if not exists public.cad_cargas_boletim (
  id                  uuid primary key,
  cod_ibge            integer not null check (cod_ibge between 1000000 and 9999999),
  motivo              text not null check (length(motivo) between 5 and 300),
  usuario_id          text,
  usuario_email       text,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  linhas              integer not null default 0 check (linhas >= 0),
  boletins            integer not null default 0 check (boletins >= 0),
  pessoas             integer not null default 0 check (pessoas >= 0),
  vinculos            integer not null default 0 check (vinculos >= 0),
  desfeita_em         timestamptz,
  desfeita_por_email  text,
  desfeita_motivo     text check (desfeita_motivo is null or length(desfeita_motivo) <= 300)
);
comment on table public.cad_cargas_boletim is 'Cadastro imobiliário — cargas em massa do boletim (BIC) e das pessoas por planilha (SGA, C16)';
create index if not exists cad_cargas_boletim_municipio on public.cad_cargas_boletim (cod_ibge, criado_em desc);
alter table public.cad_cargas_boletim enable row level security;
revoke all on table public.cad_cargas_boletim from anon, authenticated;

create table if not exists public.cad_cargas_boletim_itens (
  id                bigint generated always as identity primary key,
  carga_id          uuid not null references public.cad_cargas_boletim (id),
  cod_ibge          integer not null check (cod_ibge between 1000000 and 9999999),
  lote_id           bigint not null,
  historico_id      bigint,
  pessoas_criadas   bigint[] not null default '{}',
  vinculos_criados  bigint[] not null default '{}'
);
comment on table public.cad_cargas_boletim_itens is 'Cadastro imobiliário — o que cada carga em massa fez em cada lote, para poder desfazer (SGA, C16)';
create index if not exists cad_cargas_boletim_itens_carga on public.cad_cargas_boletim_itens (carga_id);
alter table public.cad_cargas_boletim_itens enable row level security;
revoke all on table public.cad_cargas_boletim_itens from anon, authenticated;

commit;

-- SGA — Numeração predial salva por logradouro (itens F175 e F176)
--
-- public.cad_numeracoes — cada linha é uma numeração predial definida para um logradouro e salva pelo
-- administrador: o eixo usado, os parâmetros (extremidade inicial, lado dos pares, números iniciais) e,
-- para cada lote, a posição ao longo do eixo, a faixa de números disponível e o número definido.
-- Serve para consultar depois e comparar com o número que consta hoje no cadastro (campo "Número predial"
-- do BIC, quando existir). Salvar uma numeração NÃO altera o cadastro.
--
-- • Tabela fechada para a API pública do Supabase (RLS ligado e sem política; sem permissão para
--   anon/authenticated), como as demais tabelas do cadastro.
-- • Não altera nem apaga nenhum dado existente. Pode ser reexecutada sem dano.
-- • Sem esta migração, a tela de numeração predial gera, lista e exporta normalmente; só não salva.

begin;

create table if not exists public.cad_numeracoes (
  id               bigint generated always as identity primary key,
  cod_ibge         integer not null,
  logradouro       text not null check (length(btrim(logradouro)) between 1 and 160),
  tipo             text,
  comprimento_m    numeric(10,2) not null check (comprimento_m > 0),
  eixo             extensions.geometry(LineString, 4674) not null,
  parametros       jsonb not null,           -- inicio, pares_na, par0, impar0, referencia, alcance_m
  itens            jsonb not null,           -- [{lote_id, inscricao, cod_lote, lado, posicao_m, testada_m, faixa:[min,max], numero, escolhido}]
  excluidos        jsonb not null default '[]'::jsonb,   -- ids dos lotes retirados da numeração pelo usuário
  qtd_itens        integer not null check (qtd_itens >= 0),
  observacao       text,
  criado_por_id    text,
  criado_por_email text,
  criado_em        timestamptz not null default now()
);

comment on table public.cad_numeracoes is 'Cadastro imobiliário — numerações prediais salvas por logradouro, para consulta e comparação (SGA)';

create index if not exists cad_numeracoes_mun on public.cad_numeracoes (cod_ibge, criado_em desc);

alter table public.cad_numeracoes enable row level security;
revoke all on table public.cad_numeracoes from anon, authenticated;

commit;

-- SGA — Cadastro imobiliário: corrige acentos trocados na carga de 17/12/2026
--
-- Causa: os arquivos de Farroupilha estão em UTF-8, mas na carga foram lidos como Latin-1
-- (o arquivo .cpg, que informa a codificação, não foi copiado). Resultado: "RUA VÊNETO" ficou
-- gravado como "RUA VÃ<8A>NETO", "ANDRÉ" como "ANDRÃ<89>", "GONÇALVES" como "GONÃ<87>ALVES".
--
-- O que faz: nos três cadastros, reconverte só os textos que estão nesse estado. Um texto que já
-- está certo (ex.: "SÃO JOÃO") não passa na reconversão e fica como está.
-- Não mexe em geometria nem apaga nada. Pode ser reexecutada: na segunda vez não acha o que corrigir.
-- É correção da carga (não passa pelo histórico de alterações).

begin;

create function pg_temp.conserta(t text) returns text language plpgsql as $$
begin
  if t is null or t !~ '[ÃÂ]' then return t; end if;
  return convert_from(convert_to(t, 'LATIN1'), 'UTF8');
exception when others then
  return t;            -- não era UTF-8 lido como Latin-1: fica como está
end $$;

update public.cad_logradouros
   set nome = pg_temp.conserta(nome), tipo = pg_temp.conserta(tipo), situacao = pg_temp.conserta(situacao),
       atributos = pg_temp.conserta(atributos::text)::jsonb
 where coalesce(nome, '') || coalesce(tipo, '') || coalesce(situacao, '') || atributos::text ~ '[ÃÂ]'
   and (pg_temp.conserta(nome), pg_temp.conserta(tipo), pg_temp.conserta(situacao), pg_temp.conserta(atributos::text))
       is distinct from (nome, tipo, situacao, atributos::text);

update public.cad_quadras
   set nome = pg_temp.conserta(nome), situacao = pg_temp.conserta(situacao),
       atributos = pg_temp.conserta(atributos::text)::jsonb
 where coalesce(nome, '') || coalesce(situacao, '') || atributos::text ~ '[ÃÂ]'
   and (pg_temp.conserta(nome), pg_temp.conserta(situacao), pg_temp.conserta(atributos::text)) is distinct from (nome, situacao, atributos::text);

update public.cad_lotes
   set inscricao = pg_temp.conserta(inscricao), cod_lote = pg_temp.conserta(cod_lote),
       atributos = pg_temp.conserta(atributos::text)::jsonb
 where coalesce(inscricao, '') || coalesce(cod_lote, '') || atributos::text ~ '[ÃÂ]'
   and (pg_temp.conserta(inscricao), pg_temp.conserta(cod_lote), pg_temp.conserta(atributos::text)) is distinct from (inscricao, cod_lote, atributos::text);

commit;

-- Conferência: quantos nomes ainda têm caractere de controle (sinal de acento trocado) e alguns exemplos corrigidos
select (select count(*) from public.cad_logradouros where nome ~ '[\u0080-\u009F]' or tipo ~ '[\u0080-\u009F]' or situacao ~ '[\u0080-\u009F]') as logradouros_ainda_trocados,
       (select count(*) from public.cad_logradouros where nome ~ '[ÁÉÍÓÚÂÊÔÃÕÇ]') as logradouros_com_acento;
select distinct nome from public.cad_logradouros where nome ~ '(VÊNETO|ANDRÉ PEZZI|GONÇALVES|INDÚSTRIAS)' order by 1 limit 6;

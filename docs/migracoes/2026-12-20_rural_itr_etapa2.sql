-- SGA — Cadastro rural e ITR, etapa 2 (F177 e F180: Nova Prata NP17, Planalto nº 230 a 232)
--
-- • public.cad_anexos passa a aceitar a camada 'rural': documentos do imóvel rural (recibo e demonstrativo do CAR, CCIR,
--   certificação do SIGEF, matrícula, em PDF ou imagem) anexados na ficha do imóvel, no mesmo bucket privado e com as
--   mesmas regras dos demais anexos.
-- • O croqui, o cálculo em massa, a planilha e a importação de arquivo não precisam de tabela nova.
--
-- • Só amplia a lista de camadas aceitas nos anexos (troca do CHECK, como nas migrações das edificações e das seções);
--   nenhum registro é tocado. Pode ser reexecutada sem dano.
-- • Sem esta migração, anexar na ficha do imóvel rural falha e o resto segue como está.

begin;

alter table public.cad_anexos drop constraint if exists cad_anexos_camada_check;
alter table public.cad_anexos add constraint cad_anexos_camada_check
  check (camada in ('lotes', 'quadras', 'logradouros', 'edificacoes', 'secoes', 'rural', 'projeto'));

commit;

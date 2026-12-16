-- SGA — Fotos dos relatos só por URL assinada (LGPD)
-- APLICAR DEPOIS de publicar a API com server/fotosAssinadas.js: a partir daí o
-- painel recebe URLs assinadas de 1 hora, e o bucket pode deixar de ser público.
-- Antes disso, as fotos ficavam em /storage/v1/object/public/relatos/{protocolo}/{n}.jpg
-- e, como o protocolo é sequencial, qualquer pessoa podia montar o endereço.
-- Pode ser reexecutado sem dano.

update storage.buckets set public = false where id = 'relatos';

-- Conferência: deve mostrar public = false
select id, public from storage.buckets where id = 'relatos';

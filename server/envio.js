/**
 * SGA — Recebimento de arquivos (multipart) comum a todas as rotas: na memória, com os limites de cada uma.
 *
 * fieldNestingDepth 0: nome de campo com colchetes é recusado. O multer transforma "campo[4294967290]" em um vetor desse tamanho, e só passá-lo para texto
 * ocupa a API por minutos; nenhum formulário do SGA usa colchetes (https://github.com/advisories/GHSA-535w-7cp7-47q4).
 */
const multer = require('multer');

module.exports = (limits, opcoes) => multer(Object.assign({ storage: multer.memoryStorage(), limits: Object.assign({ fieldNestingDepth: 0 }, limits) }, opcoes));

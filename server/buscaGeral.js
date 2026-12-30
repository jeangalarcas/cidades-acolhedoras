/**
 * SGA — Barra de pesquisa geral do mapa: o que a pessoa digitou, em termos de busca (F069 e F070; Planalto nº 7 a 9 e nº 195, obrigatório; Nova Prata NP13).
 * Só regras, sem banco: o endereço com número, a quadra e o lote, o CPF ou CNPJ inteiro.
 */
const { soDoc, cpfValido, cnpjValido } = require('./cadastroPessoas');
const limpo = q => String(q == null ? '' : q).replace(/\s+/g, ' ').trim().slice(0, 80);
/** para LIKE: os caracteres especiais valem como texto */
const TIPOS_DE_VIA = /^(?:rua|r|avenida|av|travessa|tv|trav|estrada|estr|rodovia|rod|alameda|al|praça|pca|pç|beco|largo|via)\.?\s+/i;
const seguro = s => s.replace(/[\\%_]/g, '\\$&');

function entender(bruto) {
  const q = limpo(bruto).replace(/^(?:lote|lt)\.?\s+(?=\S+$)/i, ''), digitos = q.replace(/\D/g, ''), o = { q, like: seguro(q), digitos, id: /^[1-9]\d{0,11}$/.test(q) ? q : null, documento: null, endereco: null, quadraLote: null };
  const doc = soDoc(q); if (/^[\dA-Z.\-/ ]+$/i.test(q) && ((doc.length === 11 && cpfValido(doc)) || (doc.length === 14 && cnpjValido(doc)))) o.documento = doc;          // os dígitos verificadores distinguem de uma inscrição
  // "Rua Tal, 123" ou "Av. Tal 123 A": sem o tipo da via, o nome tem de ter pelo menos 3 letras ("Rua 7" é um nome de rua, não um endereço)
  const e = /^(.+?)[,\s]+(?:n[º°o.]*\s*)?(\d{1,6})\s*([a-z])?$/iu.exec(q), rua = e && (e[1] + ' ').replace(TIPOS_DE_VIA, '').replace(/[,\s]+$/, '');
  if (rua && /\p{L}{3}/u.test(rua)) o.endereco = { rua: seguro(rua), numero: e[2] + (e[3] || '') };
  const k = /^(?:(?:loteamento\s+)?(.*?)[,\s]*\s)?(?:quadra|qd?)\.?\s*([\w-]{1,20})[,\s/]+(?:lote|lt?)\.?\s*([\w-]{1,20})$/i.exec(q);
  if (k) { o.quadraLote = { loteamento: seguro((k[1] || '').trim()), quadra: k[2], lote: k[3] }; o.endereco = null; }
  return o;
}

module.exports = { limpo, seguro, entender };

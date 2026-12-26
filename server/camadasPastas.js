/**
 * SGA — Pastas e subpastas das camadas do município (F039: Luiziana nº 64 a 67; Treze de Maio nº 77) — regras.
 *
 * As camadas do município podem ser apresentadas em lista simples ou em pastas e subpastas (o modo é do município). As pastas das camadas
 * vetoriais e as das camadas base são árvores separadas (o tipo da pasta). Uma pasta nunca vai para dentro dela mesma nem de uma subpasta dela.
 * Tabelas da migração 2026-12-26_camadas_pastas.sql. Os limites abaixo são escolha técnica; não vêm dos editais.
 */
const { erroHttp } = require('./camadasVetoriais');

const TIPOS = ['vetorial', 'base'];
const MODOS = ['lista', 'pastas'];
const MAX_PASTAS = 200;          // pastas por município e tipo
const MAX_NIVEIS = 5;            // pasta, subpasta, ... até o 5º nível
const MAX_NOME = 80;

function conferirNome(v) {
  const n = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!n || n.length > MAX_NOME) throw erroHttp(400, 'o nome da pasta tem de 1 a ' + MAX_NOME + ' caracteres');
  return n;
}
/** o tipo da árvore: 'vetorial' quando não vem */
function conferirTipo(v) {
  if (v === undefined) return TIPOS[0];
  if (!TIPOS.includes(v)) throw erroHttp(400, 'tipo de pasta inválido (' + TIPOS.join(', ') + ')');
  return v;
}
/** a pasta de destino: o número dela, null para a raiz, ou undefined quando não veio no pedido */
function conferirPai(v) {
  if (v == null) return v;
  if (!Number.isInteger(v) || v < 1) throw erroHttp(400, 'pasta de destino inválida: o número da pasta, ou vazio para a raiz');
  return v;
}
function conferirModo(v) {
  if (!MODOS.includes(v)) throw erroHttp(400, 'modo de apresentação inválido (' + MODOS.join(', ') + ')');
  return v;
}

/** em que nível a pasta está (1: na raiz). As contas da árvore não se perdem se o dado tiver uma volta */
function nivel(pastas, id) {
  const vistos = new Set(); let n = 0;
  for (let a = id; a != null && !vistos.has(a); a = (pastas.find(x => x.id === a) || {}).pai_id) { vistos.add(a); n++; }
  return n;
}
/** todas as pastas abaixo desta (filhas, netas, ...) */
function descendentes(pastas, id) {
  const out = [], fila = [id];
  while (fila.length) {
    const a = fila.shift();
    for (const p of pastas) if (p.pai_id === a && p.id !== id && !out.includes(p.id)) { out.push(p.id); fila.push(p.id); }
  }
  return out;
}
/** quantos níveis a pasta ocupa, contando com ela (1 quando não tem subpasta) */
function altura(pastas, id) {
  const base = nivel(pastas, id);
  return 1 + Math.max(0, ...descendentes(pastas, id).map(d => nivel(pastas, d) - base));
}
/** a pasta (id nulo: uma pasta nova) pode ficar dentro de pai (nulo: na raiz)? Luiziana nº 67: nunca dentro dela mesma nem de uma subpasta dela */
function conferirLugar(pastas, id, pai) {
  if (pai == null) return;
  if (!pastas.some(x => x.id === pai)) throw erroHttp(404, 'pasta de destino não encontrada');
  if (id != null && (pai === id || descendentes(pastas, id).includes(pai))) throw erroHttp(409, 'uma pasta não pode ir para dentro dela mesma nem de uma subpasta dela');
  if (nivel(pastas, pai) + (id == null ? 1 : altura(pastas, id)) > MAX_NIVEIS) throw erroHttp(409, 'as pastas vão até ' + MAX_NIVEIS + ' níveis');
}

/** só as pastas que levam a uma camada: as que têm camada (ids em `com`) e as de cima delas, na ordem em que vieram */
function comCamadas(pastas, com) {
  return pastas.filter(p => com.includes(p.id) || descendentes(pastas, p.id).some(d => com.includes(d)));
}

module.exports = { TIPOS, MODOS, MAX_PASTAS, MAX_NIVEIS, conferirNome, conferirTipo, conferirPai, conferirModo, nivel, descendentes, altura, conferirLugar, comCamadas };

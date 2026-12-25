/**
 * Recadastramento sem sinal (F145: Planalto nº 49 e Nova Prata NP43) — regras do envio adiado.
 *
 * O aplicativo guarda no aparelho o que foi marcado sem rede e envia quando o sinal volta. Cada envio adiado traz:
 *  • chave: um UUID gerado no aparelho; a mesma chave enviada de novo (a resposta do primeiro envio se perdeu)
 *    não grava duas vezes — o servidor devolve o que respondeu da primeira vez;
 *  • feito_em: a hora do aparelho quando a marcação foi feita. Vale como a hora do fato no histórico do plano.
 *    Hora adiantada mais que ADIANTO_MAX_MS é recusada (relógio errado); adiantada menos que isso vale como "agora";
 *    marcação com mais de ATRASO_MAX_DIAS é recusada. Os dois limites são escolha técnica, não vêm de norma;
 *  • forcar: grava mesmo que o lote tenha sido alterado depois de feito_em (o conflito é avisado antes, com 409);
 *    nesse caso a hora que vale no histórico é a do recebimento, para a ordem dos fatos não se inverter.
 */
const ADIANTO_MAX_MS = 5 * 60 * 1000, ATRASO_MAX_DIAS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const erro = m => Object.assign(new Error(m), { status: 400 });

/** confere { chave, feito_em, forcar }; sem o objeto, devolve null (envio comum, com rede) */
function conferirOffline(o, agora) {
  if (o == null) return null;
  if (typeof o !== 'object' || Array.isArray(o)) throw erro('envio adiado inválido');
  const chave = typeof o.chave === 'string' ? o.chave.toLowerCase() : '';
  if (!UUID.test(chave)) throw erro('chave do envio adiado inválida');
  const t = typeof o.feito_em === 'string' && ISO.test(o.feito_em) ? Date.parse(o.feito_em) : NaN;
  if (!Number.isFinite(t)) throw erro('hora do registro inválida');
  if (t > agora + ADIANTO_MAX_MS) throw erro('a hora do aparelho está adiantada: acerte o relógio do aparelho e envie de novo');
  if (t < agora - ATRASO_MAX_DIAS * 86400000) throw erro('registro feito há mais de ' + ATRASO_MAX_DIAS + ' dias: não é mais aceito');
  return { chave, feito_em: new Date(Math.min(t, agora)).toISOString(), forcar: o.forcar === true };
}

/** chave de um envio feito COM rede (campo solto): o aplicativo a manda para o servidor não gravar duas vezes quando a resposta se perde
 *  e o mesmo envio volta pela fila do aparelho. Sem a chave (nulo ou vazio), devolve null. */
function conferirChave(v) {
  if (v == null || String(v).trim() === '') return null;
  const chave = String(v).trim().toLowerCase();
  if (!UUID.test(chave)) throw erro('chave do envio inválida');
  return chave;
}

/** o lote foi alterado depois da hora da marcação adiada? (igual não é conflito: é a marcação anterior da mesma fila) */
function conflito(atualizadoEm, feitoEm) {
  return new Date(atualizadoEm).getTime() > new Date(feitoEm).getTime();          // lote nunca alterado (nulo) não dá conflito
}

module.exports = { ADIANTO_MAX_MS, ATRASO_MAX_DIAS, conferirOffline, conferirChave, conflito };

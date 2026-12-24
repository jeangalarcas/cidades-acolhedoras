/**
 * SGA — Recadastramento, etapa 2: campos do BIC que o aplicativo preenche (F143: Planalto nº 47 — "Permitir a configuração
 * dos campos do Boletim de Informação Cadastral (BIC) e quais deverão ser preenchidos pelo aplicativo móvel").
 * Rotas em server/routes/recadastramento.js. Sem banco e sem rede: conferência e cálculo, testados à parte.
 *
 * Regras:
 * • quem tem a permissão de configuração marca, por entidade (lote e edificação), quais campos ATIVOS do BIC vão ao aplicativo;
 * • o recadastrador do plano preenche, nos lotes do plano dele, só os campos marcados;
 * • campo sensível (dado pessoal) marcado para o aplicativo só aparece e só é alterado por quem vê dados pessoais
 *   (o administrador e o técnico responsável); para os demais, o valor gravado fica como está;
 * • o que não está marcado, e o que está desativado, nunca muda por aqui;
 * • obrigatório vale dentro do que a pessoa preenche no aplicativo (os campos marcados que ela vê).
 */
const P = require('./cadastroPessoas');

const ENTIDADES = ['lote', 'edificacao'];
const erro = (m, status = 400) => Object.assign(new Error(m), { status });

/** a escolha enviada pela tela: { lote: [chaves], edificacao: [chaves] }; só chaves de campos ativos da entidade */
function conferirEscolha(corpo, ativos) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw erro('envie os campos de cada entidade');
  const out = {};
  for (const ent of ENTIDADES) {
    const l = corpo[ent];
    if (!Array.isArray(l)) throw erro('envie a lista de campos de “' + ent + '” (pode ser vazia)');
    if (l.length > P.MAX_CAMPOS) throw erro('no máximo ' + P.MAX_CAMPOS + ' campos por entidade');
    const validas = new Set(((ativos && ativos[ent]) || []).filter(c => c.ativo).map(c => c.chave)), vistas = new Set();
    for (const k of l) {
      if (typeof k !== 'string' || !validas.has(k)) throw erro('campo desconhecido ou desativado no BIC (' + ent + '): ' + String(k).slice(0, 40));
      vistas.add(k);
    }
    out[ent] = [...vistas];
  }
  return out;
}

/** os campos que o aplicativo mostra a esta pessoa: ativos, marcados e, se sensíveis, só para quem vê dados pessoais */
function camposDoApp(campos, marcadas, podeSensivel) {
  const m = new Set(marcadas), doApp = (campos || []).filter(c => c.ativo && m.has(c.chave));
  const vistos = doApp.filter(c => !c.sensivel || podeSensivel);
  return { campos: vistos, restritos: doApp.length - vistos.length };
}

/** os valores que a pessoa vê no aplicativo: só os dos campos que ela vê */
function valoresVistos(vistos, valores) {
  const v = {}; (vistos || []).forEach(c => { if (valores && valores[c.chave] != null) v[c.chave] = valores[c.chave]; });
  return v;
}

/**
 * Confere o que o aplicativo enviou e monta o BIC a gravar.
 *   campos: definição da entidade (cad_bic_campos); marcadas: chaves que vão ao aplicativo; novos: { chave: valor } enviado;
 *   antes: valores já gravados (ou null); podeSensivel: a pessoa vê dados pessoais.
 * Devolve { depois, alteradas } — `depois` é o BIC inteiro (o que não é do aplicativo fica igual) e `alteradas` as chaves que
 * mudaram — ou lança Error (400, 403 ou 409).
 */
function valoresDoApp(campos, marcadas, novos, antes, podeSensivel) {
  if (!novos || typeof novos !== 'object' || Array.isArray(novos)) throw erro('valores inválidos');
  const { campos: vistos } = camposDoApp(campos, marcadas, podeSensivel);
  if (!vistos.length) throw erro('nenhum campo do BIC está liberado para o aplicativo neste município', 409);
  const porChave = new Map((campos || []).map(c => [c.chave, c])), doApp = new Set(vistos.map(c => c.chave)), m = new Set(marcadas);
  for (const k of Object.keys(novos)) {
    if (doApp.has(k)) continue;
    const c = porChave.get(k);
    if (!c || !c.ativo) throw erro('campo desconhecido no BIC: ' + String(k).slice(0, 40));
    if (!m.has(k)) throw erro('o campo “' + c.rotulo + '” não está liberado para o aplicativo', 403);
    throw erro('o campo “' + c.rotulo + '” é restrito ao administrador e aos técnicos responsáveis', 403);
  }
  antes = antes || {};
  const parte = P.conferirValores(vistos, novos, valoresVistos(vistos, antes), true);       // a sensibilidade já foi tratada acima
  const depois = {};
  Object.keys(antes).forEach(k => { if (!doApp.has(k)) depois[k] = antes[k]; });
  Object.assign(depois, parte);
  const alteradas = vistos.map(c => c.chave).filter(k => (antes[k] == null ? null : antes[k]) !== (depois[k] == null ? null : depois[k]));
  if (!alteradas.length) throw Object.assign(erro('nada foi alterado: os valores informados são iguais aos que já estão no BIC', 409), { nada: true });
  return { depois, alteradas };
}

/** motivo que vai ao histórico do BIC (pelo menos 5 caracteres, até 300): de onde veio e a observação de quem preencheu */
function motivoDe(planoNome, observacao, feitoEm) {
  const obs = String(observacao == null ? '' : observacao).replace(/\s+/g, ' ').trim();
  // preenchido sem sinal e enviado depois (F145): o motivo diz quando foi preenchido, pela hora do aparelho, em horário de Brasília
  const sem = feitoEm ? ' (preenchido sem sinal em ' + new Date(feitoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) + ')' : '';
  return ('Recadastramento em campo pelo aplicativo, plano “' + String(planoNome || '').slice(0, 120) + '”' + sem + (obs ? ': ' + obs : '')).slice(0, 300);
}

/** entidade e feição do envio: 'lote' (a feição é o próprio lote) ou 'edificacao' com o id da edificação */
function alvoDe(c, loteId) {
  const ent = String((c && c.entidade) || 'lote');
  if (!ENTIDADES.includes(ent)) throw erro('entidade inválida (lote ou edificação)');
  if (ent === 'lote') return { entidade: ent, feicao_id: loteId };
  const s = String(c.feicao_id == null ? '' : c.feicao_id);
  if (!/^[1-9]\d{0,14}$/.test(s)) throw erro('informe a edificação');
  return { entidade: ent, feicao_id: Number(s) };
}

module.exports = { ENTIDADES, conferirEscolha, camposDoApp, valoresVistos, valoresDoApp, motivoDe, alvoDe };

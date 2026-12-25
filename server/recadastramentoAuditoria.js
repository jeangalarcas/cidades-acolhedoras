/**
 * SGA — Recadastramento: conferência do fiscal (F145: Nova Prata NP50 — "Aplicação mobile para coleta e recadastramento via
 * webservices, e versão para fiscais auditarem o trabalho, online e offline").
 * Rotas em server/routes/recadastramento.js. Sem banco e sem rede: conferência e contas, testadas à parte.
 *
 * O fiscal (o administrador, ou quem tem no perfil a permissão "recadastramento_fiscal") vê os planos dos recadastradores do
 * município e registra, em cada lote, o resultado da conferência. A conferência só acrescenta: a que vale é a mais recente.
 * Quem é o recadastrador do plano não confere o próprio trabalho.
 */
const R = require('./recadastramento');

// cores de estado (bom, atenção, grave); na tela vão sempre com o sinal e o nome, nunca só a cor
const RESULTADOS = [
  { id: 'aprovado', nome: 'Aprovado', sinal: '✔', cor: '#1f7a4d' },
  { id: 'ressalva', nome: 'Com ressalva', sinal: '⚠', cor: '#f2b705' },
  { id: 'reprovado', nome: 'Reprovado', sinal: '✖', cor: '#c0392b' },
];
const IDS = RESULTADOS.map(r => r.id);
const SEM = { id: 'sem', nome: 'Sem conferência', sinal: '○', cor: '#8c8c8c' };
const OBS_MAX = 400, OBS_MIN = 5;
const MAX_LISTA = 50;          // conferências devolvidas por lote (as mais recentes)

const erro = (m, status = 400) => Object.assign(new Error(m), { status });
const nomeDe = id => (RESULTADOS.find(r => r.id === id) || SEM).nome;

/** conferência enviada pela tela: resultado, observação (obrigatória quando não é "aprovado") e, se vier, a posição do aparelho */
function conferir(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw erro('envie a conferência');
  const resultado = String(c.resultado || ''); if (!IDS.includes(resultado)) throw erro('resultado inválido (aprovado, ressalva ou reprovado)');
  const bruto = c.observacao == null ? '' : String(c.observacao).replace(/\s+/g, ' ').trim();
  if (bruto.length > OBS_MAX) throw erro('a observação passa de ' + OBS_MAX + ' caracteres');
  if (resultado !== 'aprovado' && bruto.length < OBS_MIN) throw erro('diga na observação o que foi encontrado (pelo menos ' + OBS_MIN + ' caracteres)');
  return Object.assign({ resultado, observacao: bruto || null }, R.conferirPosicao(c));
}

/** chave do envio (um UUID gerado no aparelho), para a mesma conferência não gravar duas vezes quando a resposta se perde; sem ela, nulo */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function conferirChave(v) {
  if (v == null) return null;
  const s = typeof v === 'string' ? v.toLowerCase() : '';
  if (!UUID.test(s)) throw erro('chave da conferência inválida');
  return s;
}

/** quantos lotes em cada resultado (pela conferência mais recente de cada um) e quantos sem conferência */
function resumo(ultimas, total) {
  const por = {}; IDS.forEach(k => { por[k] = 0; });
  (ultimas || []).forEach(u => { if (IDS.includes(u.resultado)) por[u.resultado]++; });
  const conferidos = IDS.reduce((a, k) => a + por[k], 0), t = Math.max(Number(total) || 0, conferidos);
  return { total: t, conferidos, sem: t - conferidos, por_resultado: por, conferidos_pct: t ? Math.round((conferidos / t) * 1000) / 10 : 0 };
}

/** a etapa ou a observação do lote mudou depois da conferência? (a conferência falava do lote como estava antes) */
const desatualizada = (loteAtualizadoEm, conferidoEm) => !!loteAtualizadoEm && !!conferidoEm && new Date(loteAtualizadoEm).getTime() > new Date(conferidoEm).getTime();

/** a linha que vai para o histórico do plano: cabe em rec_eventos.observacao (até 500 caracteres), porque a observação tem até OBS_MAX */
const textoEvento = o => 'conferência do fiscal: ' + nomeDe(o.resultado) + (o.observacao ? ' — ' + o.observacao : '');

module.exports = { RESULTADOS, IDS, SEM, OBS_MAX, OBS_MIN, MAX_LISTA, nomeDe, conferir, conferirChave, resumo, desatualizada, textoEvento };

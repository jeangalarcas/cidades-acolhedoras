/**
 * SGA — Recadastramento, etapa 4: fotos tiradas pelo aplicativo e ligadas ao cadastro (F146: Planalto nº 55 — "Permitir a
 * captura de imagens (fotos) das edificações e associá-las diretamente ao cadastro imobiliário correspondente").
 * Rotas em server/routes/recadastramento.js. Sem banco e sem rede: conferência, testada à parte.
 */
const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_POR_ALVO = 30;          // o mesmo limite de anexos por feição do cadastro
const MAX_LISTA = 200;            // fotos devolvidas por lote (as mais recentes)

const erro = (m, status = 400) => Object.assign(new Error(m), { status });

/** o tipo (conferido pelo conteúdo) tem de ser de imagem */
function conferirTipo(tipo) {
  if (!TIPOS.includes(tipo)) throw erro('envie uma foto em JPEG, PNG ou WebP', 415);
  return tipo;
}

/** descrição opcional: uma linha, até 300 caracteres */
const descricaoDe = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 300) || null;

/** campos de posição de um envio multipart: campo vazio conta como não informado (não como zero) */
function posicaoDoEnvio(c) {
  const v = k => (c && c[k] != null && String(c[k]).trim() !== '' ? String(c[k]).trim() : null);
  return { lon: v('lon'), lat: v('lat'), precisao_m: v('precisao_m') };
}

/** foto tirada sem sinal e enviada depois (F145): a chave e a hora do aparelho, em campos soltos do multipart; sem nenhum dos dois, nulo */
function offlineDoEnvio(c) {
  const v = k => (c && c[k] != null && String(c[k]).trim() !== '' ? String(c[k]).trim() : null), chave = v('offline_chave'), feito = v('offline_feito_em');
  return chave == null && feito == null ? null : { chave, feito_em: feito };
}

/** nome do arquivo no cadastro: diz de onde veio, o alvo e a hora (de Brasília) */
function nomeDaFoto(alvo, agora, tipo) {
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }).format(agora).replace(/[-:]/g, '').replace(' ', '-');
  return 'recadastramento-' + (alvo.entidade === 'edificacao' ? 'edificacao' : 'lote') + '-' + alvo.feicao_id + '-' + p + '.' + EXT[tipo];
}

/** quem pode excluir a foto: o administrador; ou quem a enviou, pelo mesmo plano, enquanto ele está aberto */
function podeExcluir(foto, usuario, plano) {
  if (usuario && usuario.admin) return true;
  const eu = String((usuario && usuario.email) || '').trim().toLowerCase();
  return !!eu && String(foto.por_email || '').toLowerCase() === eu && Number(foto.plano_id) === Number(plano.id) && plano.situacao === 'aberto';
}

module.exports = { TIPOS, MAX_POR_ALVO, MAX_LISTA, conferirTipo, descricaoDe, posicaoDoEnvio, offlineDoEnvio, nomeDaFoto, podeExcluir };

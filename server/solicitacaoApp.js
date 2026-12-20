/**
 * SGA — Aplicativo do cidadão, etapa 1: regras do local no mapa, das fotos e das mensagens das solicitações
 * (Planalto nº 144 a 150, 153, 156 a 159 e 161). Sem banco: as rotas ficam em server/routes/solicitacaoApp.js.
 */
const MAX_FOTOS = 10;                 // fotos ativas por solicitação
const MAX_MENSAGEM = 2000;

const erro = (status, message) => Object.assign(new Error(message), { status });

/** local marcado no mapa: lon/lat em graus (SIRGAS 2000) dentro do Brasil e o endereço de referência (opcional) */
function conferirLocal(b) {
  b = b && typeof b === 'object' ? b : {};
  const lon = Number(b.lon), lat = Number(b.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < -74.1 || lon > -28.6 || lat < -33.9 || lat > 5.4) throw erro(400, 'ponto fora do Brasil ou inválido');
  const endereco = String(b.endereco == null ? '' : b.endereco).replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  const origem = endereco ? (b.origem === 'cadastro' ? 'cadastro' : 'digitado') : null;
  return { lon: Math.round(lon * 1e7) / 1e7, lat: Math.round(lat * 1e7) / 1e7, endereco, origem };
}

/** endereço de referência a partir do cadastro: logradouro mais próximo e bairro que contém o ponto */
function enderecoTexto(logradouro, bairro) {
  const l = String(logradouro || '').trim(), b = String(bairro || '').trim();
  if (!l && !b) return null;
  return [l, b ? 'bairro ' + b : ''].filter(Boolean).join(', ');
}

/** largura e altura de um JPEG (marcador SOF) ou PNG (bloco IHDR); null se não achar */
function dimensoes(buf, tipo) {
  if (!Buffer.isBuffer(buf)) return null;
  if (tipo === 'image/png') return buf.length >= 24 ? { largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) } : null;
  if (tipo !== 'image/jpeg') return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7) || m === 0xFF) { i += m === 0xFF ? 1 : 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if ((m >= 0xC0 && m <= 0xC3) || (m >= 0xC5 && m <= 0xC7) || (m >= 0xC9 && m <= 0xCB) || (m >= 0xCD && m <= 0xCF)) return { altura: buf.readUInt16BE(i + 5), largura: buf.readUInt16BE(i + 7) };
    if (m === 0xDA || len < 2) return null;       // começo dos dados da imagem sem SOF: não é JPEG válido
    i += 2 + len;
  }
  return null;
}

/** texto de uma mensagem: 1 a 2.000 caracteres; privada só para analista */
function conferirMensagem(b, analista) {
  b = b && typeof b === 'object' ? b : {};
  const t = String(b.texto == null ? '' : b.texto).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!t) throw erro(400, 'escreva a mensagem');
  if (t.length > MAX_MENSAGEM) throw erro(400, 'a mensagem passa de ' + MAX_MENSAGEM + ' caracteres');
  const privada = b.privada === true;
  if (privada && !analista) throw erro(403, 'só os analistas trocam mensagens internas');
  return { texto: t, privada };
}

/** as mensagens que cada um vê: o analista vê todas; o requerente (e quem só acompanha), só as não privadas */
const mensagensPara = (lista, analista) => (lista || []).filter(m => analista || !m.privada);

/** a última mensagem da prefeitura (para o aviso de "nova mensagem" no aplicativo) */
function ultimaDaPrefeitura(lista) {
  let u = null;
  (lista || []).forEach(m => { if (m.autor === 'analista' && !m.privada && (!u || new Date(m.em) > new Date(u))) u = m.em; });
  return u;
}

/** quem mexe nas fotos: no rascunho e na correção, o requerente; com a solicitação em andamento, o analista que atua na etapa */
function podeMexerFotos(sol, papel, modoRequerente) {
  if (sol.situacao === 'encerrada') return false;
  if (papel === 'requerente') return modoRequerente === 'rascunho' || modoRequerente === 'correcao';
  if (papel === 'analista') return sol.situacao === 'andamento';
  return false;
}
/** a foto pode ser retirada: pelo requerente só as dele, no rascunho; pelo analista só as que ele enviou */
function podeRetirarFoto(sol, foto, papel, email) {
  if (foto.excluido_em || sol.situacao === 'encerrada') return false;
  if (papel === 'requerente') return sol.situacao === 'rascunho' && String(foto.enviado_por_email || '') === String(email || '');
  if (papel === 'analista') return sol.situacao === 'andamento' && String(foto.enviado_por_email || '').toLowerCase() === String(email || '').toLowerCase();
  return false;
}

/** mensagem do requerente: depois de enviada a solicitação, também encerrada (nº 159); nunca no rascunho */
const requerenteEscreve = sol => sol.situacao === 'andamento' || sol.situacao === 'encerrada';

/* ── avisos no celular (Web Push) sobre a solicitação ─────────────────── */
const MAX_AVISOS = 5;                 // aparelhos por solicitação
/** inscrição do navegador (PushSubscription.toJSON()): endereço de um serviço de notificação conhecido e as chaves */
function conferirInscricao(i, endpointValido) {
  i = i && typeof i === 'object' ? i : {};
  const k = i.keys && typeof i.keys === 'object' ? i.keys : {};
  if (!endpointValido(i.endpoint) || typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || !k.p256dh || !k.auth || k.p256dh.length > 200 || k.auth.length > 100)
    throw erro(400, 'inscrição de notificação inválida');
  return { endpoint: String(i.endpoint), p256dh: k.p256dh, auth: k.auth };
}
/**
 * O aviso: só o código, a etapa ou o resultado — nenhum dado pessoal, nenhum texto de mensagem ou de parecer.
 * tipo: tramitacao | temporizador | fase_manual | encerramento | parecer | mensagem; s: { ibge, codigo, situacao, etapa, resultado, parecer }
 */
function montarAviso(tipo, s) {
  let corpo = null;
  if (tipo === 'mensagem') corpo = 'Nova mensagem da prefeitura. Abra o pedido para ler.';
  else if (tipo === 'parecer') corpo = s.parecer === 'reprovado' ? 'O analista pediu uma correção no formulário. Abra o pedido para ver o que mudar.'
    : s.parecer === 'aprovado' ? 'O formulário do pedido foi aprovado pelo analista.' : null;
  else if (['tramitacao', 'temporizador', 'fase_manual', 'encerramento'].includes(tipo))
    corpo = s.situacao === 'encerrada' ? 'O pedido foi encerrado' + (s.resultado ? ': ' + s.resultado : '') + '.' : s.etapa ? 'O pedido passou para a etapa ' + s.etapa + '.' : null;
  if (!corpo) return null;
  return { titulo: 'Solicitação ' + s.codigo, corpo, tag: 'sol-' + s.ibge + '-' + s.codigo, url: '/app/#sol=' + s.ibge + ':' + s.codigo, nivel: tipo === 'parecer' && s.parecer === 'reprovado' ? 'laranja' : null };
}

module.exports = { MAX_AVISOS, conferirInscricao, montarAviso, MAX_FOTOS, MAX_MENSAGEM, conferirLocal, enderecoTexto, dimensoes, conferirMensagem, mensagensPara, ultimaDaPrefeitura,
  podeMexerFotos, podeRetirarFoto, requerenteEscreve };

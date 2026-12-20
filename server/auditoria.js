/**
 * SGA — Auditoria de requisições (F026; Luiziana nº 27 a 36, Treze de Maio nº 23 a 32).
 *
 * Cada requisição à API vira uma linha em aud_requisicoes: data e hora, IP, método, recurso (o caminho, sem o que vem
 * depois do "?"), duração, status HTTP, se foi autenticada ou pública e, se foi, o usuário e o e-mail (do token validado).
 * Nunca grava corpo, cabeçalhos, senha, chave, token nem parâmetros de consulta.
 * A gravação vai em lotes (a cada 2 s ou 100 linhas) e nunca atrasa nem derruba a resposta.
 * Ficam de fora o /health (checagem do provedor de hospedagem) e o OPTIONS (pré-verificação do navegador, respondida pelo cors()).
 * O que passa do prazo de guarda ou do limite de registros (aud_configuracao; padrões 180 dias e 200 mil registros) é apagado
 * a cada hora, a começar pelo mais antigo. O limite de registros existe para a tabela caber no espaço do banco.
 */
const db = require('./db');
const auth = require('./auth');

const RETENCAO_PADRAO = 180;          // dias: 6 meses, como o art. 15 da Lei nº 12.965/2014 (Marco Civil) para provedores de aplicação
const MAX_LINHAS_PADRAO = 200000;     // registros: escolha técnica para caber no banco (não vem de lei); o administrador muda
const LOTE = 100, INTERVALO_MS = 2000, MAX_FILA = 5000;
let fila = [], timer = null, desativadoAte = 0;

/** IP de quem fez a requisição: atrás do proxy do provedor vale o primeiro de X-Forwarded-For */
function ipDe(req) {
  const x = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
  const ip = x || (req.socket && req.socket.remoteAddress) || req.ip || '';
  return String(ip).replace(/^::ffff:/, '').slice(0, 64) || null;
}
/** cadeia completa, "X-Forwarded-For | conexão": o cabeçalho como chegou (o provedor acrescenta a ele sem limpar o que veio do navegador) e o endereço da conexão */
function cadeiaDe(req) {
  const x = String((req.headers && req.headers['x-forwarded-for']) || '').replace(/\s+/g, '').slice(0, 200);
  const c = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '').slice(0, 64);
  return x + ' | ' + c;
}
/** recurso acessado: o caminho, sem a consulta (que pode trazer CPF, busca ou chave) */
const recursoDe = req => String(req.originalUrl || req.url || '').split('?')[0].slice(0, 300) || '/';
// /health é a checagem do provedor de hospedagem; o OPTIONS (pré-verificação do navegador) nem chega aqui: o cors() responde antes
const ignorar = req => recursoDe(req) === '/health';

/** a linha de auditoria de uma requisição já respondida (origem: IP e cadeia lidos na chegada, antes de a conexão fechar) */
function linha(req, res, inicio, agora, origem) {
  const u = req.usuario || null, o = origem || { ip: ipDe(req), cadeia: cadeiaDe(req) };
  return { em: new Date(), ip: o.ip, ip_cadeia: o.cadeia, metodo: String(req.method || '').slice(0, 10), recurso: recursoDe(req),
           duracao_ms: Math.max(0, Math.round(Number(agora - inicio) / 1e6)), status: res.statusCode || 0,
           autenticado: !!u, usuario_id: u ? String(u.id || '').slice(0, 64) || null : null, email: u ? String(u.email || '').toLowerCase().slice(0, 200) || null : null };
}

async function gravarAgora() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!fila.length || Date.now() < desativadoAte) { if (Date.now() < desativadoAte) fila = []; return 0; }
  const l = fila; fila = [];
  try {
    await db.query(`INSERT INTO aud_requisicoes (em, ip, ip_cadeia, metodo, recurso, duracao_ms, status, autenticado, usuario_id, email)
                    SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::smallint[], $8::boolean[], $9::text[], $10::text[])`,
      [l.map(x => x.em), l.map(x => x.ip), l.map(x => x.ip_cadeia), l.map(x => x.metodo), l.map(x => x.recurso), l.map(x => x.duracao_ms), l.map(x => x.status), l.map(x => x.autenticado), l.map(x => x.usuario_id), l.map(x => x.email)]);
    return l.length;
  } catch (e) {
    if (e.code === '42P01') desativadoAte = Date.now() + 10 * 60 * 1000;      // sem a migração: tenta de novo em 10 minutos
    else console.error('[auditoria] falha ao gravar:', e.message);
    return 0;
  }
}
function agendar() {
  if (fila.length >= LOTE) { gravarAgora(); return; }
  if (!timer) { timer = setTimeout(gravarAgora, INTERVALO_MS); if (timer.unref) timer.unref(); }
}

/** middleware: registra a requisição quando a resposta termina (ou a conexão cai antes) */
function middleware(req, res, next) {
  if (ignorar(req)) return next();
  const inicio = process.hrtime.bigint(), origem = { ip: ipDe(req), cadeia: cadeiaDe(req) }; let feito = false;   // depois de a conexão fechar, o endereço dela some
  const fim = async () => {
    if (feito) return; feito = true;
    const agora = process.hrtime.bigint();
    // rota pública que aceita login sem exigir: o token, se veio e é válido, ainda identifica quem acessou
    if (!req.usuario && auth.tokenDe(req)) { const u = await auth.usuarioDaRequisicao(req); if (u) req.usuario = u; }
    if (fila.length >= MAX_FILA) fila.shift();            // banco fora do ar por muito tempo: não cresce sem limite
    fila.push(linha(req, res, inicio, agora, origem)); agendar();
  };
  res.on('finish', fim); res.on('close', fim);
  next();
}

/** configuração vigente: { retencao_dias, max_linhas, definido, atualizado_por, atualizado_em } */
async function configuracao() {
  let r = null;
  try { r = (await db.query(`SELECT retencao_dias, max_linhas, atualizado_por, atualizado_em FROM aud_configuracao WHERE id = 1`)).rows[0] || null; }
  catch (e) { if (e.code !== '42P01') throw e; }
  return r ? Object.assign({ definido: true }, r) : { retencao_dias: RETENCAO_PADRAO, max_linhas: MAX_LINHAS_PADRAO, definido: false, atualizado_por: null, atualizado_em: null };
}
const retencao = async () => (await configuracao()).retencao_dias;
/** apaga, em partes, o que passou do prazo e o que passa do limite de registros (os mais antigos); devolve quantas linhas saíram */
async function limpar() {
  let total = 0;
  try {
    const c = await configuracao();
    for (;;) {
      const r = await db.query(`DELETE FROM aud_requisicoes WHERE id IN (SELECT id FROM aud_requisicoes WHERE em < now() - make_interval(days => $1) LIMIT 20000)`, [c.retencao_dias]);
      total += r.rowCount; if (r.rowCount < 20000) break;
    }
    // o id cresce com a gravação: o corte é o id da linha de número max_linhas + 1, contando da mais nova
    const corte = (await db.query(`SELECT id FROM aud_requisicoes ORDER BY id DESC OFFSET $1 LIMIT 1`, [c.max_linhas])).rows[0];
    if (corte) for (;;) {
      const r = await db.query(`DELETE FROM aud_requisicoes WHERE id IN (SELECT id FROM aud_requisicoes WHERE id <= $1 ORDER BY id LIMIT 20000)`, [corte.id]);
      total += r.rowCount; if (r.rowCount < 20000) break;
    }
  } catch (e) { if (e.code !== '42P01') console.error('[auditoria] limpeza:', e.message); }
  return total;
}
function iniciarLimpeza() {
  const t1 = setTimeout(limpar, 30 * 1000), t2 = setInterval(limpar, 3600 * 1000);
  if (t1.unref) t1.unref(); if (t2.unref) t2.unref();
}

module.exports = { RETENCAO_PADRAO, MAX_LINHAS_PADRAO, middleware, gravarAgora, limpar, retencao, configuracao, iniciarLimpeza, _t: { ipDe, cadeiaDe, recursoDe, ignorar, linha, fila: () => fila } };

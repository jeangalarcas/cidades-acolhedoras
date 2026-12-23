/**
 * SGA — Recadastramento, etapa 1: regras do plano de trabalho por recadastrador (F142: Planalto nº 44, 45, 46 e 56).
 * Rotas em server/routes/recadastramento.js. Sem banco e sem rede: tudo aqui é conferência e cálculo, testado à parte.
 *
 * Etapas do lote no plano (Planalto nº 46 cita "lotes visitados, lotes vetorizados, lotes recadastrados, entre outros"):
 *   pendente → visitado → vetorizado → recadastrado; e "sem acesso" (imóvel fechado ou recusa), que é desvio, não avanço.
 * Cores: a progressão é uma rampa de um tom só (azul claro → escuro), o desvio é laranja e o pendente é cinza (contexto).
 */
const ETAPAS = [
  { id: 'pendente', nome: 'Pendente', cor: '#8c8c8c' },
  { id: 'visitado', nome: 'Visitado', cor: '#84b9f3' },
  { id: 'vetorizado', nome: 'Vetorizado', cor: '#257de0' },
  { id: 'recadastrado', nome: 'Recadastrado', cor: '#0f4a96' },
  { id: 'sem_acesso', nome: 'Sem acesso', cor: '#f47230' },
];
const IDS = ETAPAS.map(e => e.id);
const SITUACOES = ['aberto', 'concluido'];
const MAX_LOTES = 5000;          // por plano e por inclusão (o mesmo limite da consulta de lotes)
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;

const erro = (m, status = 400) => Object.assign(new Error(m), { status });
const texto = (v, max) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };

/** data do prazo: AAAA-MM-DD válida, ou null */
function prazoDe(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw erro('prazo inválido (use a data no formato AAAA-MM-DD)');
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw erro('prazo inválido: essa data não existe');
  if (+m[1] < 2000 || +m[1] > 2100) throw erro('prazo fora do intervalo aceito (2000 a 2100)');
  return s;
}

/** dados do plano (criar ou corrigir): nome, descrição, recadastrador (e-mail de login), prazo e situação */
function conferirPlano(c) {
  if (!c || typeof c !== 'object') throw erro('envie o plano de trabalho');
  const nome = texto(c.nome, 120); if (!nome || nome.length < 2) throw erro('informe o nome do plano (2 a 120 caracteres)');
  const email = String(c.recadastrador_email || '').trim().toLowerCase();
  if (!email) throw erro('informe o e-mail de login do recadastrador');
  if (email.length > 254 || !EMAIL.test(email)) throw erro('e-mail do recadastrador inválido');
  const situacao = c.situacao == null || c.situacao === '' ? 'aberto' : String(c.situacao);
  if (!SITUACOES.includes(situacao)) throw erro('situação inválida (aberto ou concluído)');
  const descricao = c.descricao == null ? null : (String(c.descricao).trim().slice(0, 1000) || null);
  return { nome, descricao, recadastrador_email: email, prazo: prazoDe(c.prazo), situacao };
}

/** posição do aparelho enviada pela tela (opcional): { lon, lat, precisao_m } — tudo null quando não veio */
function conferirPosicao(c) {
  const o = { lon: null, lat: null, precisao_m: null };
  if (c && (c.lon != null || c.lat != null)) {
    const lon = c.lon == null ? NaN : Number(c.lon), lat = c.lat == null ? NaN : Number(c.lat);          // só uma das duas não vale
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < -180 || lon > 180 || lat < -90 || lat > 90) throw erro('posição do aparelho inválida');
    o.lon = lon; o.lat = lat;
    if (c.precisao_m != null) { const p = Number(c.precisao_m); if (!Number.isFinite(p) || p < 0) throw erro('precisão da posição inválida'); o.precisao_m = Math.min(p, 1e6); }
  }
  return o;
}

/** mudança de etapa de um lote: etapa, observação e, se a tela mandar, a posição do aparelho */
function conferirEtapa(c) {
  if (!c || typeof c !== 'object') throw erro('envie a etapa');
  const etapa = String(c.etapa || ''); if (!IDS.includes(etapa)) throw erro('etapa inválida');
  return Object.assign({ etapa, observacao: c.observacao == null ? null : (String(c.observacao).trim().slice(0, 500) || null) }, conferirPosicao(c));
}

/** lista de ids de lote: inteiros positivos, sem repetir, até MAX_LOTES */
function idsDe(lista) {
  if (!Array.isArray(lista) || !lista.length) throw erro('informe os lotes');
  const out = [...new Set(lista.map(v => (/^[1-9]\d{0,14}$/.test(String(v)) ? Number(v) : NaN)))];
  if (out.some(n => !Number.isSafeInteger(n))) throw erro('lote inválido na lista');
  if (out.length > MAX_LOTES) throw erro('no máximo ' + MAX_LOTES.toLocaleString('pt-BR') + ' lotes por vez');
  return out;
}

/** e-mails iguais sem distinguir maiúsculas */
const mesmoEmail = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** contagem por etapa (sempre com as cinco etapas) e percentuais sobre o total de lotes do plano */
function resumo(contagens) {
  const por = {}; IDS.forEach(k => { por[k] = 0; });
  (contagens || []).forEach(r => { if (IDS.includes(r.etapa)) por[r.etapa] += Number(r.n) || 0; });
  const total = IDS.reduce((a, k) => a + por[k], 0);
  const pct = n => (total ? Math.round((n / total) * 1000) / 10 : 0);
  return { total, por_etapa: por, recadastrados_pct: pct(por.recadastrado), iniciados: total - por.pendente, iniciados_pct: pct(total - por.pendente) };
}

/** dia civil em Brasília (AAAA-MM-DD) */
const diaBR = d => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const maisDias = (dia, n) => { const t = new Date(dia + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/**
 * Andamento acumulado por dia (Planalto nº 56): de `inicio` (criação do plano) até `fim`, quantos lotes já tinham saído de
 * "pendente" (iniciados) e quantos já tinham chegado a "recadastrado". lotes: [{ iniciado_em, recadastrado_em }] — a primeira
 * vez que cada lote saiu de pendente e a primeira vez que chegou a recadastrado (null se ainda não). Mais de 400 dias: de 7 em 7.
 */
function serie(lotes, inicio, fim) {
  const d0 = diaBR(inicio), d1 = diaBR(fim || new Date());
  const ini = {}, rec = {};
  (lotes || []).forEach(l => {
    if (l.iniciado_em) { const d = diaBR(l.iniciado_em); ini[d] = (ini[d] || 0) + 1; }
    if (l.recadastrado_em) { const d = diaBR(l.recadastrado_em); rec[d] = (rec[d] || 0) + 1; }
  });
  let n = 0; for (let d = d0; d <= d1; d = maisDias(d, 1)) n++;
  const passo = n > 400 ? 7 : 1, out = [];
  let ai = 0, ar = 0, d = d0;
  // o que aconteceu antes do início (relógio de outro aparelho) entra no primeiro dia
  Object.keys(ini).filter(k => k < d0).forEach(k => { ai += ini[k]; });
  Object.keys(rec).filter(k => k < d0).forEach(k => { ar += rec[k]; });
  for (let i = 0; i < n; i++, d = maisDias(d, 1)) {
    ai += ini[d] || 0; ar += rec[d] || 0;
    if (i % passo === 0 || i === n - 1) out.push({ dia: d, iniciados: ai, recadastrados: ar });
  }
  return out;
}

module.exports = { ETAPAS, IDS, SITUACOES, MAX_LOTES, conferirPlano, conferirEtapa, conferirPosicao, idsDe, mesmoEmail, resumo, serie, prazoDe, diaBR };

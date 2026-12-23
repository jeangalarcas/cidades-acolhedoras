/**
 * SGA — Recadastramento, etapa 3: trajeto do aparelho durante o preenchimento do BIC (F144: Planalto nº 75 — "Permitir
 * visualizar em mapa os registros de localização do dispositivo utilizado durante o processo de preenchimento do BIC, com o
 * aplicativo de recadastramento, na visita de campo"; Nova Prata NP44 — "rastreio de coordenada").
 * Rotas em server/routes/recadastramento.js. Sem banco e sem rede: conferência e cálculo, testados à parte.
 *
 * O aplicativo manda as posições do aparelho enquanto o BIC de um lote do plano está aberto e "Minha posição" está ligada.
 * Os limites abaixo são escolhas técnicas (volume no banco e ruído do GPS), não vêm de norma.
 */
const R = require('./recadastramento');

const MAX_ENVIO = 200;            // pontos por chamada
const MIN_INTERVALO_MS = 1000;    // dois pontos seguidos da mesma pessoa no mesmo lote: pelo menos 1 s entre eles
const ATRASO_MAX_MS = 24 * 3600 * 1000;   // ponto com mais de 24 h de atraso não entra (o aplicativo guarda e reenvia por pouco tempo)
const ADIANTO_MAX_MS = 5 * 60 * 1000;     // relógio do aparelho até 5 min adiantado
const MAX_DIA = 5000;             // pontos por pessoa, por lote, em 24 h
const PAUSA_VISITA_MS = 15 * 60 * 1000;   // mais de 15 min sem ponto: começa outra visita
const MAX_LEITURA = 20000;        // pontos devolvidos por consulta (os mais recentes)

const erro = (m, status = 400) => Object.assign(new Error(m), { status });

/**
 * Confere os pontos enviados. `ultimo` é a hora (ms) do último ponto já gravado dessa pessoa nesse lote (ou null).
 * Devolve { pontos: [{ lon, lat, precisao_m, em (Date) }], ignorados } — em ordem de hora, sem os repetidos, os fora de hora
 * e os que vêm a menos de MIN_INTERVALO_MS do anterior. Posição inválida recusa o envio inteiro (400).
 */
function conferirPontos(lista, agora, ultimo) {
  if (!Array.isArray(lista) || !lista.length) throw erro('envie os pontos do trajeto');
  if (lista.length > MAX_ENVIO) throw erro('no máximo ' + MAX_ENVIO + ' pontos por envio');
  const t0 = Number(agora);          // Date ou milissegundos
  const lidos = lista.map((p, i) => {
    if (!p || p.lon == null || p.lat == null) throw erro('ponto ' + (i + 1) + ' sem posição');
    const o = R.conferirPosicao(p), em = typeof p.em === 'string' || typeof p.em === 'number' ? new Date(p.em).getTime() : NaN;
    if (!Number.isFinite(em)) throw erro('ponto ' + (i + 1) + ' sem a hora');
    return { lon: o.lon, lat: o.lat, precisao_m: o.precisao_m, em };
  }).sort((a, b) => a.em - b.em);
  const pontos = []; let ant = ultimo == null ? -Infinity : Number(ultimo);
  for (const p of lidos) {
    if (p.em < t0 - ATRASO_MAX_MS || p.em > t0 + ADIANTO_MAX_MS) continue;
    if (p.em - ant < MIN_INTERVALO_MS) continue;
    ant = p.em; pontos.push({ lon: p.lon, lat: p.lat, precisao_m: p.precisao_m, em: new Date(p.em) });
  }
  return { pontos, ignorados: lista.length - pontos.length };
}

/** distância entre dois pontos em graus, em metros (haversine, esfera de raio médio 6.371.008,8 m): aproximada, serve ao trajeto */
function distancia(a, b) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Junta os pontos em visitas: mesma pessoa, mesmo lote e sem pausa maior que PAUSA_VISITA_MS.
 * linhas: [{ lote_id, por_email, lon, lat, precisao_m, em }]. Devolve as visitas, da mais recente para a mais antiga:
 * { lote_id, por_email, inicio, fim, duracao_s, pontos, comprimento_m, linha: [[lon, lat, em ISO, precisao_m], ...] }.
 */
function visitas(linhas) {
  const ord = (linhas || []).map(r => ({ lote_id: Number(r.lote_id), por_email: String(r.por_email || '').toLowerCase(), lon: Number(r.lon), lat: Number(r.lat),
    precisao_m: r.precisao_m == null ? null : Number(r.precisao_m), t: new Date(r.em).getTime() }))
    .sort((a, b) => a.lote_id - b.lote_id || (a.por_email < b.por_email ? -1 : a.por_email > b.por_email ? 1 : 0) || a.t - b.t);
  const out = []; let v = null, ant = null;
  for (const p of ord) {
    if (!v || p.lote_id !== v.lote_id || p.por_email !== v.por_email || p.t - ant.t > PAUSA_VISITA_MS) {
      v = { lote_id: p.lote_id, por_email: p.por_email, inicio: p.t, fim: p.t, comprimento_m: 0, linha: [] }; out.push(v);
    } else v.comprimento_m += distancia(ant, p);
    v.fim = p.t; v.linha.push([p.lon, p.lat, new Date(p.t).toISOString(), p.precisao_m]); ant = p;
  }
  return out.sort((a, b) => b.inicio - a.inicio).map(x => ({ lote_id: x.lote_id, por_email: x.por_email, inicio: new Date(x.inicio).toISOString(), fim: new Date(x.fim).toISOString(),
    duracao_s: Math.round((x.fim - x.inicio) / 1000), pontos: x.linha.length, comprimento_m: Math.round(x.comprimento_m * 10) / 10, linha: x.linha }));
}

/** filtros da consulta: lote (id) e período (de, até: AAAA-MM-DD, dias inteiros em Brasília) — todos opcionais */
function filtros(q) {
  q = q || {};
  const o = { lote: null, de: null, ate: null };
  if (q.lote != null && q.lote !== '') { if (!/^[1-9]\d{0,14}$/.test(String(q.lote))) throw erro('lote inválido'); o.lote = Number(q.lote); }
  for (const k of ['de', 'ate']) {
    if (q[k] == null || q[k] === '') continue;
    const s = String(q[k]), d = new Date(s + 'T00:00:00-03:00');
    if (R.diaBR(d) !== s) throw erro('data inválida (use AAAA-MM-DD)');
    o[k] = k === 'de' ? d : new Date(d.getTime() + 24 * 3600 * 1000);          // "até" inclui o dia inteiro
  }
  if (o.de && o.ate && o.de >= o.ate) throw erro('o período termina antes de começar');
  return o;
}

module.exports = { MAX_ENVIO, MIN_INTERVALO_MS, ATRASO_MAX_MS, ADIANTO_MAX_MS, MAX_DIA, PAUSA_VISITA_MS, MAX_LEITURA, conferirPontos, distancia, visitas, filtros };

/**
 * SGA — Proposta de seções (faces de quadra) a partir das quadras e dos eixos de logradouro (server/secoes.js)
 *
 * Regra pura, sem banco (a rota está em routes/secoes.js). Coordenadas no plano UTM (metros).
 * Para cada anel externo de quadra, cada lado (segmento) recebe o nome do eixo de logradouro mais próximo do meio dele,
 * se estiver a até DIST_MAX metros; lados seguidos com o mesmo logradouro formam uma face. A face também é cortada numa
 * quina forte (mudança de direção acima de QUINA_GRAUS num só vértice), para a mesma rua dos dois lados de uma esquina
 * não virar uma face só. O anel é fechado: a última face emenda na primeira quando são do mesmo logradouro.
 * Faces sem logradouro próximo ou curtas demais saem marcadas para o administrador decidir (não vêm marcadas para gravar).
 */
const DIST_MAX = 30, QUINA_GRAUS = 60, MIN_COMPR = 2;

const comprimento = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
const az = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
/** mudança de direção entre dois segmentos seguidos, em graus (0 a 180) */
function giro(a, b, c) { let d = Math.abs(az(b, c) - az(a, b)) % 360; if (d > 180) d = 360 - d; return d; }

/** pontos do anel sem repetição consecutiva e sem o ponto de fechamento */
function limpar(anel) {
  const p = [];
  anel.forEach(c => { const u = p[p.length - 1]; if (!u || Math.hypot(c[0] - u[0], c[1] - u[1]) > 1e-6) p.push([c[0], c[1]]); });
  if (p.length > 1 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) <= 1e-6) p.pop();
  return p;
}

/**
 * Agrupa os lados de um anel em faces.
 *   pts     vértices do anel (sem o de fechamento), n ≥ 3
 *   nomes   para cada lado i (de pts[i] a pts[i+1], o último fecha em pts[0]): { nome, d } do eixo mais próximo, ou null
 * Devolve [{ logradouro, pts, comprimento, dist }] na ordem do anel, começando pela face de início mais ao norte.
 */
function agruparAnel(pts, nomes, op = {}) {
  const dmax = op.distMax || DIST_MAX, quina = op.quinaGraus || QUINA_GRAUS, n = pts.length;
  if (n < 3) return [];
  const rot = i => { const x = nomes[i]; return x && x.nome && x.d <= dmax ? x.nome : null; };
  // corte entre o lado i-1 e o lado i: logradouro diferente ou quina forte no vértice i
  const corta = i => rot((i - 1 + n) % n) !== rot(i) || giro(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n]) > quina;
  const cortes = []; for (let i = 0; i < n; i++) if (corta(i)) cortes.push(i);
  if (!cortes.length) cortes.push(0);                               // um só logradouro em volta, sem quina: uma face, aberta no vértice 0
  let faces = [];
  for (let k = 0; k < cortes.length; k++) {
    const ini = cortes[k], fim = cortes[(k + 1) % cortes.length], lados = [];
    for (let i = ini; ; i = (i + 1) % n) { lados.push(i); if ((i + 1) % n === fim) break; }
    const p = [pts[ini]].concat(lados.map(i => pts[(i + 1) % n]));
    const ds = lados.map(i => nomes[i] && nomes[i].d).filter(d => d != null);
    faces.push({ logradouro: rot(ini), pts: p, comprimento: comprimento(p), dist: ds.length ? Math.min(...ds) : null });
  }
  // pedaço curto (degrau ou chanfro de menos de MIN_COMPR) entra na face vizinha do mesmo logradouro; com o mesmo logradouro
  // dos dois lados, as três viram uma face só (o degrau não divide a face de quadra)
  const minC = op.minCompr || MIN_COMPR, junta = (a, b) => ({ logradouro: a.logradouro, pts: a.pts.concat(b.pts.slice(1)), comprimento: a.comprimento + b.comprimento,
    dist: a.dist == null ? b.dist : b.dist == null ? a.dist : Math.min(a.dist, b.dist) });
  for (let mudou = true; mudou && faces.length > 1;) {
    mudou = false;
    for (let k = 0; k < faces.length; k++) {
      const f = faces[k]; if (f.comprimento >= minC) continue;
      const kp = (k - 1 + faces.length) % faces.length, kn = (k + 1) % faces.length, p = faces[kp], nx = faces[kn];
      const igualP = p.logradouro === f.logradouro || f.logradouro == null, igualN = nx.logradouro === f.logradouro || f.logradouro == null;
      const gira = i => { faces = faces.slice(i).concat(faces.slice(0, i)); };   // a ordem do anel é circular: começa em i
      if (igualP && igualN && p.logradouro === nx.logradouro && kp !== kn) { gira(kp); faces.splice(0, 3, junta(junta(faces[0], faces[1]), faces[2])); }
      else if (igualP) { gira(kp); faces.splice(0, 2, junta(faces[0], faces[1])); }
      else if (igualN) { gira(k); faces.splice(0, 2, junta(faces[0], faces[1])); }
      else continue;
      mudou = true; break;
    }
  }
  // começa pela face cujo primeiro vértice é o mais ao norte (empate: mais a oeste), para os números saírem sempre iguais
  let k0 = 0; faces.forEach((f, k) => { const a = f.pts[0], b = faces[k0].pts[0]; if (a[1] > b[1] + 1e-6 || (Math.abs(a[1] - b[1]) <= 1e-6 && a[0] < b[0])) k0 = k; });
  return faces.slice(k0).concat(faces.slice(0, k0));
}

/**
 * Propostas para um conjunto de quadras. aneis: [{ quadra_id, quadra_nome, parte, pts: [[x, y], …], nomes: [{ nome, d } | null] }]
 * Código da face: "<quadra>-<n>", com a quadra pelo nome (ou "Q" + nº interno) e n pela ordem no anel.
 */
function propor(aneis, op = {}) {
  const out = [], seq = {};
  for (const a of aneis) {
    const pts = limpar(a.pts); if (pts.length < 3) continue;
    const nomes = a.nomes.length === pts.length ? a.nomes : a.nomes.slice(0, pts.length);
    const base = (a.quadra_nome && String(a.quadra_nome).trim()) || ('Q' + a.quadra_id);
    for (const f of agruparAnel(pts, nomes, op)) {
      seq[a.quadra_id] = (seq[a.quadra_id] || 0) + 1;
      const motivo = !f.logradouro ? 'sem eixo de logradouro a até ' + (op.distMax || DIST_MAX) + ' m' : f.comprimento < (op.minCompr || MIN_COMPR) ? 'face com menos de ' + (op.minCompr || MIN_COMPR) + ' m' : null;
      out.push({ quadra_id: a.quadra_id, quadra: base, codigo: base + '-' + seq[a.quadra_id], logradouro: f.logradouro, pts: f.pts,
                 comprimento: Math.round(f.comprimento * 100) / 100, dist_eixo: f.dist == null ? null : Math.round(f.dist * 10) / 10, marcar: !motivo, aviso: motivo });
    }
  }
  return out;
}

/** meio de cada lado do anel (para procurar o eixo mais próximo) */
function meios(pts) { const p = limpar(pts), n = p.length; return p.map((a, i) => { const b = p[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }); }

module.exports = { agruparAnel, propor, meios, limpar, giro, DIST_MAX, QUINA_GRAUS, MIN_COMPR };

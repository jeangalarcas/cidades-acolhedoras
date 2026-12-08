/**
 * SGA — Avaliação dos avisos a enviar por notificação.
 *
 * Decisão do responsável (07/12/2026): só saem AVISOS OFICIAIS, com a fonte —
 *   1) avisos meteorológicos do INMET que citam o município;
 *   2) cota do rio (leitura ANA) igual ou acima de um limiar oficial SGB/SACE.
 * Nada do motor próprio do SGA é enviado.
 *
 * Cada (aviso, município) é enviado UMA vez: a linha em push_envios é criada antes
 * do envio e a chave única impede a repetição, mesmo com duas avaliações ao mesmo tempo.
 */
const db = require('./db');
const push = require('./push');
const inmet = require('./routes/inmet');

const NIVEL_INMET = { 'perigo potencial': 'amarelo', 'perigo': 'laranja', 'grande perigo': 'vermelho' };
const brt = (s) => new Date(String(s).replace(' ', 'T') + ':00-03:00');          // "AAAA-MM-DD HH:MM" (horário de Brasília)
const ddmm = (s) => { const t = String(s || ''); return t.slice(8, 10) + '/' + t.slice(5, 7) + ' ' + t.slice(11, 16); };
const metros = (cm) => (cm / 100).toFixed(2).replace('.', ',');

/** Avisos do INMET em vigor ou futuros, por município inscrito. */
function alertasInmet(avisos, municipios, agora) {
  const out = [];
  for (const a of avisos || []) {
    if (!a || a.encerrado || !a.fim || !(brt(a.fim) > agora)) continue;
    const codigos = new Set(String(a.geocodes || '').split(',').map(x => x.trim()));
    const sev = String(a.severidade || '').trim();
    for (const m of municipios) {
      if (!codigos.has(String(m.cod_ibge))) continue;
      out.push({
        chave: 'inmet:' + (a.id_aviso || a.id) + ':' + (a.id_sequencia || 1),
        cod_ibge: m.cod_ibge, municipio_nome: m.nome, fonte: 'INMET',
        nivel: NIVEL_INMET[sev.toLowerCase()] || 'amarelo',
        titulo: 'INMET — ' + (sev || 'Aviso') + ': ' + (a.descricao || 'aviso meteorológico'),
        corpo: (m.nome || 'Seu município') + ' · de ' + ddmm(a.inicio) + ' até ' + ddmm(a.fim) + '. Fonte: INMET.',
      });
    }
  }
  return out;
}

/** Régua do município (mesmo critério da tela) com leitura recente em limiar oficial SGB/SACE. */
async function alertasCota(municipios) {
  const cods = municipios.map(m => m.cod_ibge);
  const ponto = `extensions.ST_SetSRID(extensions.ST_MakePoint(m.lng, m.lat),4326)`;
  const { rows } = await db.query(`
    SELECT DISTINCT ON (m.cod_ibge) m.cod_ibge, e.codigo, e.nome, e.rio_nome, e.ultima_cota_cm,
           to_char(e.ultima_medicao_em, 'YYYY-MM-DD HH24:MI') AS medido,
           (e.ultima_medicao_em > now() - interval '9 hours') AS recente,
           cr.cota_atencao_cm, cr.cota_alerta_cm, cr.cota_inundacao_cm
      FROM municipios m
      JOIN estacoes_ana e ON e.telemetrica AND e.tipo='Fluviometrica' AND e.geom IS NOT NULL
      LEFT JOIN cotas_referencia cr ON cr.codigo_estacao = e.codigo
     WHERE m.cod_ibge = ANY($1::int[])
     ORDER BY m.cod_ibge, (e.categoria = 'ativa') DESC,
              (cr.codigo_estacao IS NOT NULL AND extensions.ST_DistanceSphere(e.geom, ${ponto}) <= 40000) DESC,
              e.geom <-> ${ponto}`, [cods]);
  const nomes = new Map(municipios.map(m => [String(m.cod_ibge), m.nome]));
  const out = [];
  for (const r of rows) {
    const cota = r.ultima_cota_cm == null ? null : +r.ultima_cota_cm;
    if (cota == null || !r.recente) continue;               // sem leitura recente não há aviso
    const faixas = [['vermelho', r.cota_inundacao_cm, 'cota de INUNDAÇÃO'],
                    ['laranja',  r.cota_alerta_cm,    'cota de ALERTA'],
                    ['amarelo',  r.cota_atencao_cm,   'cota de ATENÇÃO']];
    const f = faixas.find(x => x[1] != null && cota >= +x[1]);
    if (!f) continue;                                        // abaixo dos limiares ou régua sem limiar oficial
    const nome = nomes.get(String(r.cod_ibge));
    out.push({
      chave: 'sace:' + r.codigo + ':' + f[0] + ':' + String(r.medido).slice(0, 10),
      cod_ibge: r.cod_ibge, municipio_nome: nome, fonte: 'ANA (leitura) · SGB/SACE (limiar)', nivel: f[0],
      titulo: (r.rio_nome || 'Rio') + ' em ' + f[2],
      corpo: (nome || 'Seu município') + ' · régua ' + r.nome + ': ' + metros(cota) + ' m (limiar ' + metros(+f[1]) +
             ' m), medido ' + ddmm(r.medido) + '. Fontes: ANA (leitura) e SGB/SACE (limiar).',
    });
  }
  return out;
}

async function avaliar({ simular = false, agora = new Date() } = {}) {
  const mun = await db.query(
    `SELECT cod_ibge, max(municipio_nome) AS nome, count(*)::int AS aparelhos
       FROM sga_privado.push_inscricoes GROUP BY cod_ibge`);
  const res = { simulado: !!simular, municipios_inscritos: mun.rows.length, alertas: 0, novos: 0,
                entregues: 0, falhas: 0, fontes: {}, itens: [] };
  if (!mun.rows.length) return res;

  let alertas = [];
  try { alertas = alertas.concat(alertasInmet(await inmet.avisosRS(), mun.rows, agora)); res.fontes.inmet = 'ok'; }
  catch (e) { res.fontes.inmet = 'indisponível'; }
  try { alertas = alertas.concat(await alertasCota(mun.rows)); res.fontes.cotas = 'ok'; }
  catch (e) { res.fontes.cotas = 'indisponível'; console.error('[push] cotas:', e.message); }
  res.alertas = alertas.length;

  for (const a of alertas) {
    if (simular) {
      const ja = await db.query(`SELECT 1 FROM public.push_envios WHERE chave_alerta = $1 AND cod_ibge = $2`, [a.chave, a.cod_ibge]);
      if (!ja.rows.length) { res.novos++; res.itens.push({ municipio: a.municipio_nome, titulo: a.titulo }); }
      continue;
    }
    // reserva o envio: se a linha já existe, este aviso já saiu para este município
    const ins = await db.query(
      `INSERT INTO public.push_envios (chave_alerta, cod_ibge, municipio_nome, fonte, nivel, titulo)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (chave_alerta, cod_ibge) DO NOTHING RETURNING id`,
      [a.chave, a.cod_ibge, a.municipio_nome, a.fonte, a.nivel, a.titulo]);
    if (!ins.rows.length) continue;
    const alvo = await db.query(
      `SELECT endpoint, p256dh, auth FROM sga_privado.push_inscricoes WHERE cod_ibge = $1`, [a.cod_ibge]);
    let ok = 0, falhas = 0;
    for (const i of alvo.rows) {
      const r = await push.enviar(i, { titulo: a.titulo, corpo: a.corpo, nivel: a.nivel, fonte: a.fonte,
                                       tag: a.chave, url: '/app/' });
      if (r === 'ok') ok++; else falhas++;
    }
    await db.query(`UPDATE public.push_envios SET destinatarios = $2, entregues = $3, falhas = $4 WHERE id = $1`,
      [ins.rows[0].id, alvo.rows.length, ok, falhas]);
    res.novos++; res.entregues += ok; res.falhas += falhas;
    res.itens.push({ municipio: a.municipio_nome, titulo: a.titulo, aparelhos: alvo.rows.length, entregues: ok });
  }
  return res;
}

module.exports = { avaliar, alertasInmet, alertasCota };

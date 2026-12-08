/**
 * SGA — Integração ANA HidroWebService  (server/routes/ana.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Tudo aqui usa APENAS nomes de campos/parâmetros CONFIRMADOS na própria API
 * (via api-docs + chamadas reais em 03/07/2026). Nada inventado.
 *
 * ROTAS:
 *   POST /api/ana/sync-inventario?chave=...  → ANA (UF=RS) → upsert em estacoes_ana
 *   GET  /api/ana/estacoes[?telemetrica=1]   → lê as estações do Supabase
 *   GET  /api/ana/serie/:codigo[?range=...]  → leituras ao vivo (cota/chuva/vazão)
 *   GET  /api/ana/cota-municipio/:cod_ibge   → estação FLU mais próxima + cota (c/ plano B)
 *   POST /api/ana/enriquecer-status?chave=.. → atualiza categoria 12h (c/ plano B)
 *   GET  /api/ana/estacoes-geojson           → FeatureCollection p/ o mapa
 *   GET  /api/ana/resumo                     → KPIs do Painel de Situação
 *   GET  /api/ana/chuva-municipio/:cod_ibge  → chuva diária medida (30 dias) + mês corrente
 *
 * PLANO B (15/07/2026): quando a API nova responde 5xx/demora, a última leitura
 * vem do serviço público antigo (telemetriaws1) — o campo `fonte` sempre informa.
 * FAIL-FAST (15/07/2026): chamadas à API nova têm teto de 6s (token: 8s) para
 * o plano B assumir em segundos quando a ANA agoniza (504 lento).
 *
 * SEGURANÇA: credenciais só via variáveis de ambiente (ANA_IDENTIFICADOR,
 * ANA_SENHA, ANA_SYNC_TOKEN). Token da ANA vale 60 min e é reaproveitado.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const express = require('express');
const router = express.Router();
const db = require('../db');

const BASE = 'https://www.ana.gov.br/hidrowebservice';
const enc = encodeURIComponent;

/* Data local do RS (America/Sao_Paulo) em yyyy-MM-dd.
   A ANA indexa as leituras pela data LOCAL; usar toISOString (UTC) fazia o
   sistema pedir a data de "amanhã" a partir das 21h (BRT), zerando as séries
   e derrubando as réguas para Offline toda noite. en-CA formata yyyy-MM-dd. */
const dataLocalRS = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/* ── Token ANA com cache (validade 60 min; renovamos aos 50) ──────────────── */
let _token = null;
let _tokenExpira = 0;

async function tokenANA() {
  if (_token && Date.now() < _tokenExpira) return _token;
  if (!process.env.ANA_IDENTIFICADOR || !process.env.ANA_SENHA) {
    throw new Error('ANA_IDENTIFICADOR / ANA_SENHA não configurados no ambiente');
  }
  const r = await fetch(`${BASE}/EstacoesTelemetricas/OAUth/v1`, {
    headers: {
      accept: '*/*',
      Identificador: process.env.ANA_IDENTIFICADOR,
      Senha: process.env.ANA_SENHA,
    },
    signal: AbortSignal.timeout(8000),   // fail-fast: auth não pode pendurar
  });
  if (!r.ok) throw new Error(`Autenticação ANA falhou: HTTP ${r.status}`);
  const j = await r.json();
  const t = j && j.items && j.items.tokenautenticacao;   // campo confirmado
  if (!t) throw new Error('Autenticação ANA sem tokenautenticacao');
  _token = t;
  _tokenExpira = Date.now() + 50 * 60 * 1000;
  return t;
}

/* GET autenticado na ANA (params já com nomes oficiais) */
async function anaGet(path, params, _retentou, tetoMs) {
  const t = await tokenANA();
  const q = Object.entries(params || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&');
  const r = await fetch(`${BASE}${path}${q ? '?' + q : ''}`, {
    headers: { accept: '*/*', Authorization: 'Bearer ' + t },
    signal: AbortSignal.timeout(tetoMs || 6000),   // fail-fast: 6s e o plano B assume
  });
  // Token recusado antes do prazo do cache (401 contínuo visto em 07/12/2026):
  // descarta o token guardado e tenta UMA vez com um token novo.
  if (r.status === 401 && !_retentou) {
    _token = null; _tokenExpira = 0;
    return anaGet(path, params, true, tetoMs);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`ANA ${path}: HTTP ${r.status}`);
  return j || {};
}

/* Helpers defensivos */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const bool01 = (v) => v === 1 || v === '1' || v === true;
const ibgeRS = (v) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= 4300000 && n <= 4399999 ? n : null;
};

/* ── Última leitura VÁLIDA de uma série ───────────────────────────────────
   A ANA entrega as linhas mais novas ainda SEM valor adotado (o lote da hora
   chega vazio e é preenchido minutos depois) e, em algumas estações, fora de
   ordem e com horário repetido (visto em 08/12/2026: Uruguaiana, Estrela,
   Passo São Borja). Por isso a "última leitura" NÃO é a última posição do vetor:
   é, para cada grandeza, a linha de maior horário que TEM o valor.
   · medEm    = horário da cota (ou da chuva, se a estação não tem cota)
   · ultimaEm = horário mais recente com qualquer valor (estação transmitindo)
   Sem nenhuma linha com cota ou chuva → null. */
function resumirLeituras(itens, campos) {
  const k = campos || { dh: 'Data_Hora_Medicao', cota: 'Cota_Adotada', chuva: 'Chuva_Adotada' };
  let cota = null, chuva = null;
  for (const l of itens || []) {
    const dh = l && l[k.dh];
    if (!dh) continue;
    const c = num(l[k.cota]), p = num(l[k.chuva]);
    // horário repetido: fica a linha completa (com cota E chuva)
    if (c != null && (!cota || dh > cota.dh || (dh === cota.dh && p != null && !cota.completa)))
      cota = { dh, v: c, completa: p != null };
    if (p != null && (!chuva || dh > chuva.dh)) chuva = { dh, v: p };
  }
  if (!cota && !chuva) return null;
  return {
    medEm: (cota || chuva).dh,
    cotaCm: cota ? cota.v : null, chuvaMm: chuva ? chuva.v : null,
    cotaEm: cota ? cota.dh : null, chuvaEm: chuva ? chuva.dh : null,
    ultimaEm: cota && chuva ? (cota.dh > chuva.dh ? cota.dh : chuva.dh) : (cota || chuva).dh,
  };
}

/* Série para o front: em ordem de horário e sem as linhas totalmente vazias,
   para que a última posição volte a ser a leitura mais recente com dado. */
const temValor = (v) => v !== null && v !== undefined && v !== '';
function ordenarLeituras(itens) {
  return (itens || [])
    .filter(l => l && (temValor(l.Cota_Adotada) || temValor(l.Chuva_Adotada) || temValor(l.Vazao_Adotada)))
    .sort((a, b) => String(a.Data_Hora_Medicao || '').localeCompare(String(b.Data_Hora_Medicao || '')));
}

/* ── Fallback: última leitura pelo serviço PÚBLICO antigo (telemetriaws1) ── */
async function ultimaLeituraPublica(codigo) {
  const d = new Date(); const f = x => ('0' + x).slice(-2);
  const hoje = f(d.getDate()) + '/' + f(d.getMonth() + 1) + '/' + d.getFullYear();
  const ontem = new Date(d.getTime() - 86400e3);
  const ini = f(ontem.getDate()) + '/' + f(ontem.getMonth() + 1) + '/' + ontem.getFullYear();
  const url = 'http://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos'
            + '?codEstacao=' + codigo + '&dataInicio=' + ini + '&dataFim=' + hoje;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('telemetriaws HTTP ' + r.status);
  const xml = await r.text();
  const blocos = xml.match(/<DadosHidrometereologicos[\s\S]*?<\/DadosHidrometereologicos>/g) || [];
  const itens = blocos.map(b => {
    const g = t => { const m = b.match(new RegExp('<' + t + '>([^<]*)</' + t + '>')); return m ? m[1].trim() : null; };
    return { dh: g('DataHora'), nivel: g('Nivel'), chuva: g('Chuva') };
  });
  const u = resumirLeituras(itens, { dh: 'dh', cota: 'nivel', chuva: 'chuva' });
  if (!u) return null;
  const T = (x) => (x ? x.replace(' ', 'T') : x);
  return Object.assign(u, { medEm: T(u.medEm), cotaEm: T(u.cotaEm), chuvaEm: T(u.chuvaEm), ultimaEm: T(u.ultimaEm) });
}

/* Última leitura: tenta a API nova; em FALHA, resposta VAZIA ou só com linhas
   sem valor, plano B público */
async function ultimaLeitura(codigo) {
  try {
    const j = await anaGet('/EstacoesTelemetricas/HidroinfoanaSerieTelemetricaAdotada/v1', {
      'Código da Estação': codigo, 'Tipo Filtro Data': 'DATA_LEITURA',
      'Data de Busca (yyyy-MM-dd)': dataLocalRS(),
      'Range Intervalo de busca': 'HORA_24',
    });
    const u = resumirLeituras(j.items);
    if (u) return Object.assign(u, { fonte: 'ANA HidroWebService' });
    // respondeu 200 mas VAZIO → não desiste: cai para o público (fix 16/07/2026)
  } catch (e) { /* segue para o plano B */ }
  const p = await ultimaLeituraPublica(codigo).catch(() => null);
  return p ? Object.assign(p, { fonte: 'ANA telemetria (público)' }) : null;
}

/* ── POST /api/ana/sync-inventario ────────────────────────────────────────── */
router.post('/sync-inventario', async (req, res) => {
  try {
    if (process.env.ANA_SYNC_TOKEN && req.query.chave !== process.env.ANA_SYNC_TOKEN) {
      return res.status(403).json({ erro: 'chave de sincronização inválida' });
    }

    const j = await anaGet('/EstacoesTelemetricas/HidroInventarioEstacoes/v1',
                           { 'Unidade Federativa': 'RS' });
    const itens = Array.isArray(j.items) ? j.items : [];
    if (!itens.length) return res.status(502).json({ erro: 'ANA retornou 0 estações' });

    const rows = itens.map(e => ({
      codigo:            String(e.codigoestacao || '').trim(),
      nome:              e.Estacao_Nome || null,
      tipo:              e.Tipo_Estacao != null ? String(e.Tipo_Estacao) : null,
      latitude:          num(e.Latitude),
      longitude:         num(e.Longitude),
      altitude:          num(e.Altitude),
      bacia_codigo:      e.codigobacia != null ? String(e.codigobacia) : null,
      sub_bacia_codigo:  e.Sub_Bacia_Codigo != null ? String(e.Sub_Bacia_Codigo) : null,
      rio_nome:          e.Rio_Nome || null,
      municipio_nome:    e.Municipio_Nome || null,
      uf:                e.UF_Estacao || 'RS',
      responsavel_sigla: e.Responsavel_Sigla || null,
      operadora_sigla:   e.Operadora_Sigla || null,
      telemetrica:       bool01(e.Tipo_Estacao_Telemetrica),
      cod_ibge:          ibgeRS(e.Municipio_Codigo),
    })).filter(r => r.codigo);

    const LOTE = 200;
    let gravadas = 0;
    for (let i = 0; i < rows.length; i += LOTE) {
      const lote = rows.slice(i, i + LOTE);
      const cols = ['codigo','nome','tipo','latitude','longitude','altitude','bacia_codigo',
                    'sub_bacia_codigo','rio_nome','municipio_nome','uf','responsavel_sigla',
                    'operadora_sigla','telemetrica','cod_ibge'];
      const values = lote.map((_, k) => {
        const b = k * cols.length;
        const p = cols.map((_, c) => `$${b + c + 1}`);
        return `(${p.join(',')})`;
      }).join(',');
      const params = lote.flatMap(r => cols.map(c => r[c]));
      const sql = `
        INSERT INTO estacoes_ana
          (codigo, nome, tipo, latitude, longitude, altitude, bacia_codigo,
           sub_bacia_codigo, rio_nome, municipio_nome, uf, responsavel_sigla,
           operadora_sigla, telemetrica, cod_ibge)
        VALUES ${values}
        ON CONFLICT (codigo) DO UPDATE SET
          nome = EXCLUDED.nome, tipo = EXCLUDED.tipo,
          latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
          altitude = EXCLUDED.altitude, bacia_codigo = EXCLUDED.bacia_codigo,
          sub_bacia_codigo = EXCLUDED.sub_bacia_codigo, rio_nome = EXCLUDED.rio_nome,
          municipio_nome = EXCLUDED.municipio_nome, uf = EXCLUDED.uf,
          responsavel_sigla = EXCLUDED.responsavel_sigla,
          operadora_sigla = EXCLUDED.operadora_sigla,
          telemetrica = EXCLUDED.telemetrica, cod_ibge = EXCLUDED.cod_ibge,
          atualizado_em = now()`;
      const r = await db.query(sql, params);
      gravadas += r.rowCount;
    }

    await db.query(`
      UPDATE estacoes_ana
         SET geom = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)
       WHERE longitude IS NOT NULL AND latitude IS NOT NULL`);

    const stats = await db.query(`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE telemetrica)::int AS telemetricas,
             count(*) FILTER (WHERE geom IS NOT NULL)::int AS com_geom
        FROM estacoes_ana`);

    res.json({ ok: true, recebidas_da_ana: itens.length, gravadas, ...stats.rows[0] });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
});

/* ── GET /api/ana/estacoes ────────────────────────────────────────────────── */
router.get('/estacoes', async (req, res) => {
  try {
    const soTele = req.query.telemetrica === '1';
    const { rows } = await db.query(`
      SELECT codigo, nome, tipo, latitude, longitude, altitude,
             rio_nome, municipio_nome, bacia_codigo, telemetrica,
             operadora_sigla, cod_ibge,
             ultima_cota_cm, ultima_chuva_mm, ultima_vazao_m3s, ultima_medicao_em
        FROM estacoes_ana
       ${soTele ? 'WHERE telemetrica = true' : ''}
       ORDER BY nome`);
    res.json({ total: rows.length, estacoes: rows, fonte: 'Supabase · estacoes_ana (origem: ANA)' });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
});

/* ── GET /api/ana/serie/:codigo ───────────────────────────────────────────── */
router.get('/serie/:codigo', async (req, res) => {
  try {
    const range = req.query.range || 'HORA_24';
    const data  = req.query.data  || dataLocalRS();
    const j = await anaGet('/EstacoesTelemetricas/HidroinfoanaSerieTelemetricaAdotada/v1', {
      'Código da Estação':          req.params.codigo,
      'Tipo Filtro Data':           'DATA_LEITURA',
      'Data de Busca (yyyy-MM-dd)': data,
      'Range Intervalo de busca':   range,
    });
    const leituras = ordenarLeituras(Array.isArray(j.items) ? j.items : []);
    res.json({ codigo: req.params.codigo, range, data, total: leituras.length,
               leituras, fonte: 'ANA HidroWebService (tempo quase-real)' });
  } catch (e) {
    res.status(500).json({ erro: e.message });
  }
});

/* ── GET /api/ana/cota-municipio/:cod_ibge — cota + COTAS DE REFERÊNCIA por estação ── */
/* Régua do município (estação do card Rio / Cota). Usada por /cota-municipio e,
   para a chuva vir do MESMO ponto, por /chuva-municipio. */
async function reguaDoMunicipio(ibge) {
    const { rows } = await db.query(`
      SELECT e.codigo, e.nome, e.rio_nome, e.municipio_nome, e.operadora_sigla, e.ultima_cota_cm, e.ultima_medicao_em,
             round((extensions.ST_DistanceSphere(e.geom,
               extensions.ST_SetSRID(extensions.ST_MakePoint(m.lng, m.lat),4326))/1000)::numeric,1) AS dist_km,
             cr.cota_atencao_cm, cr.cota_alerta_cm, cr.cota_inundacao_cm, cr.fonte AS ref_fonte
        FROM municipios m
        JOIN estacoes_ana e ON e.telemetrica AND e.tipo='Fluviometrica' AND e.geom IS NOT NULL
        LEFT JOIN cotas_referencia cr ON cr.codigo_estacao = e.codigo
       WHERE m.cod_ibge = $1
       ORDER BY (e.categoria = 'ativa') DESC,
                -- referência oficial só ganha prioridade num raio de 40 km:
                -- antes, Dom Pedrito era servido por régua a 80 km só por ter limiar
                (cr.codigo_estacao IS NOT NULL AND
                 extensions.ST_DistanceSphere(e.geom,
                   extensions.ST_SetSRID(extensions.ST_MakePoint(m.lng, m.lat),4326)) <= 40000) DESC,
                e.geom <-> extensions.ST_SetSRID(extensions.ST_MakePoint(m.lng, m.lat),4326)
       LIMIT 1`, [ibge]);
    return rows[0] || null;
}

router.get('/cota-municipio/:cod_ibge', async (req, res) => {
  try {
    const est = await reguaDoMunicipio(parseInt(req.params.cod_ibge, 10));
    if (!est) return res.status(404).json({ erro: 'município não encontrado' });
    const u = await ultimaLeitura(est.codigo);
    const cota = u ? u.cotaCm : null;

    // Classificação pelo limiar OFICIAL da própria estação (quando cadastrado)
    let nivel = null, cor = null;
    const temRef = est.cota_atencao_cm != null || est.cota_alerta_cm != null || est.cota_inundacao_cm != null;
    if (cota != null && temRef) {
      if      (est.cota_inundacao_cm != null && cota >= +est.cota_inundacao_cm) { nivel = 'inundacao';   cor = '#C0392B'; }
      else if (est.cota_alerta_cm    != null && cota >= +est.cota_alerta_cm)    { nivel = 'alerta';      cor = '#E8842C'; }
      else if (est.cota_atencao_cm   != null && cota >= +est.cota_atencao_cm)   { nivel = 'atencao';     cor = '#E6C229'; }
      else                                                                      { nivel = 'normalidade'; cor = '#2D7A5C'; }
    }

    res.json({
      online: cota != null, cota_m: cota != null ? +(cota / 100).toFixed(2) : null,
      fonte: u ? u.fonte : 'ANA', status: cota != null ? 'OK' : 'N/D',
      nome: est.nome + (est.rio_nome ? ' · ' + est.rio_nome : ''),
      // identificação da origem do dado, em campos separados (cards do painel)
      estacao: est.nome, rio: est.rio_nome || null, municipio: est.municipio_nome || null,
      cod_estacao: est.codigo, dist_km: +est.dist_km,
      // limiares oficiais desta estação (null = sem referência cadastrada — nunca inventado)
      referencia: temRef ? {
        atencao_m:   est.cota_atencao_cm   != null ? +(est.cota_atencao_cm/100).toFixed(2)   : null,
        alerta_m:    est.cota_alerta_cm    != null ? +(est.cota_alerta_cm/100).toFixed(2)    : null,
        inundacao_m: est.cota_inundacao_cm != null ? +(est.cota_inundacao_cm/100).toFixed(2) : null,
        fonte: est.ref_fonte,
      } : null,
      nivel_referencia: nivel, cor_nivel: cor,
      // compatibilidade com o front atual (será aposentado quando o front ler `referencia`)
      cota_alerta_m: est.cota_alerta_cm != null ? +(est.cota_alerta_cm/100).toFixed(2) : 3.5,
      cota_emergencia_m: est.cota_inundacao_cm != null ? +(est.cota_inundacao_cm/100).toFixed(2) : 4,
      medido_em: u ? u.medEm : null,
      // Sem leitura ao vivo: última leitura guardada no banco, em campo SEPARADO.
      // Não entra em cota_m nem no cálculo de alertas — é informativa e traz o horário.
      cache: cota == null && est.ultima_cota_cm != null ? {
        cota_m: +(est.ultima_cota_cm / 100).toFixed(2),
        medido_em: est.ultima_medicao_em,
        fonte: 'ANA — última leitura em cache do banco',
      } : null,
    });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

/* ── GET /api/ana/panorama-limiares — Centro de Controle ──────────────────
   Todas as réguas com cota de inundação OFICIAL (SGB/SACE) + última cota do
   cache do banco (enriquecimento 12h) + % da cota de inundação. O front
   atualiza as mais críticas AO VIVO — aqui é o panorama instantâneo. */
router.get('/panorama-limiares', async (_req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT e.codigo, e.nome, e.rio_nome, e.municipio_nome, e.cod_ibge,
             e.latitude, e.longitude, e.ultima_cota_cm, e.ultima_medicao_em,
             cr.cota_atencao_cm, cr.cota_alerta_cm, cr.cota_inundacao_cm, cr.fonte
        FROM cotas_referencia cr
        JOIN estacoes_ana e ON e.codigo = cr.codigo_estacao
       WHERE cr.cota_inundacao_cm IS NOT NULL
       ORDER BY (e.ultima_cota_cm / cr.cota_inundacao_cm) DESC NULLS LAST`);
    res.json({
      total: rows.length,
      estacoes: rows.map(r => ({
        codigo: r.codigo, nome: r.nome, rio: r.rio_nome, municipio: r.municipio_nome,
        cod_ibge: r.cod_ibge, lat: r.latitude, lng: r.longitude,
        cota_cm: r.ultima_cota_cm != null ? +r.ultima_cota_cm : null,
        medido_em: r.ultima_medicao_em,
        atencao_cm: r.cota_atencao_cm != null ? +r.cota_atencao_cm : null,
        alerta_cm: r.cota_alerta_cm != null ? +r.cota_alerta_cm : null,
        inundacao_cm: +r.cota_inundacao_cm, fonte: r.fonte,
        pct_inundacao: r.ultima_cota_cm != null
          ? Math.round(r.ultima_cota_cm / r.cota_inundacao_cm * 1000) / 10 : null,
      })),
      fonte: 'ANA (cache do enriquecimento) + limiares oficiais SGB/SACE',
    });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

/* ── POST /api/ana/enriquecer-status (única versão — com plano B) ─────────── */
router.post('/enriquecer-status', async (req, res) => {
  try {
    if (process.env.ANA_SYNC_TOKEN && req.query.chave !== process.env.ANA_SYNC_TOKEN)
      return res.status(403).json({ erro: 'chave inválida' });

    const limite = Math.min(parseInt(req.query.limite || '150', 10), 300);
    const offset = parseInt(req.query.offset || '0', 10);
    const LIMIAR_H = 12;

    // CEMADEN fica de fora: a ANA não repassa essa telemetria (ficariam sempre
    // "silenciosas"); quem as atualiza é /api/cemaden/enriquecer-chuva (feed público)
    const { rows: alvos } = await db.query(
      `SELECT codigo FROM estacoes_ana WHERE telemetrica
        AND responsavel_sigla IS DISTINCT FROM 'CEMADEN'
        ORDER BY codigo LIMIT $1 OFFSET $2`, [limite, offset]);

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    let ativas = 0, silenciosas = 0, erros = 0;

    for (const { codigo } of alvos) {
      try {
        const u = await ultimaLeitura(codigo);
        const medEm = u ? u.medEm : null;                       // horário da cota (ou da chuva)
        const transmitiuEm = u ? (u.ultimaEm || u.medEm) : null;
        const ativa = transmitiuEm && (Date.now() - new Date(transmitiuEm).getTime()) <= LIMIAR_H * 3600e3;
        if (ativa) ativas++; else silenciosas++;
        await db.query(
          `UPDATE estacoes_ana SET
             ultima_medicao_em = $2, ultima_cota_cm = $3, ultima_chuva_mm = $4,
             categoria = $5, cor = $6, enriquecido_em = now()
           WHERE codigo = $1`,
          [codigo, medEm, u ? u.cotaCm : null, u ? u.chuvaMm : null,
           ativa ? 'ativa' : 'silenciosa',
           ativa ? '#2D7A5C' : '#E8A23A']);
        await sleep(120); // ritmo gentil com a ANA
      } catch (_) { erros++; await sleep(200); }
    }

    const total = (await db.query('SELECT count(*)::int n FROM estacoes_ana WHERE telemetrica')).rows[0].n;
    res.json({ ok: true, processadas: alvos.length, ativas, silenciosas, erros,
               proximo_offset: offset + alvos.length,
               concluido: offset + alvos.length >= total, total_telemetricas: total });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

/* ── GET /api/ana/estacoes-geojson ────────────────────────────────────────── */
let _gjCache = null, _gjAte = 0;
router.get('/estacoes-geojson', async (req, res) => {
  try {
    if (_gjCache && Date.now() < _gjAte) return res.json(_gjCache);
    const { rows } = await db.query(`
      SELECT json_build_object(
        'type','FeatureCollection',
        'features', COALESCE(json_agg(
          json_build_object(
            'type','Feature',
            'geometry', extensions.ST_AsGeoJSON(geom)::json,
            'properties', json_build_object(
              'codigo', codigo, 'nome', nome, 'tipo', tipo, 'rio', rio_nome,
              'municipio', municipio_nome, 'telemetrica', telemetrica,
              'categoria', categoria, 'cor', cor,
              'ultima_cota_cm', ultima_cota_cm, 'ultima_chuva_mm', ultima_chuva_mm,
              'ultima_medicao_em', ultima_medicao_em
            )
          )
        ) FILTER (WHERE geom IS NOT NULL), '[]'::json)
      ) AS fc
      FROM estacoes_ana`);
    _gjCache = rows[0].fc; _gjAte = Date.now() + 5 * 60 * 1000;
    res.json(_gjCache);
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

/* ── GET /api/ana/resumo ──────────────────────────────────────────────────
   KPIs do Painel de Situação. Cada número sai com a estação e a cidade de origem.
   · chuva_max: maior ACUMULADO DE 24 h entre as estações CEMADEN ativas. Só
     CEMADEN porque ali `ultima_chuva_mm` é o acc24hr do feed; nas demais redes o
     mesmo campo guarda a chuva da última leitura (15 min) — não são comparáveis.
   · cota_critica: régua ativa com maior % da cota de inundação OFICIAL (SGB/SACE).
     A "maior cota" absoluta saiu: cada régua tem seu zero, o número não indicava risco. */
let _resCache = null, _resAte = 0;
router.get('/resumo', async (req, res) => {
  try {
    if (_resCache && Date.now() < _resAte) return res.json(_resCache);
    const [cont, chuva, cota] = await Promise.all([
      db.query(`
        SELECT
          count(*) FILTER (WHERE categoria='ativa')::int      AS estacoes_ativas,
          count(*) FILTER (WHERE categoria='silenciosa')::int AS silenciosas,
          count(*) FILTER (WHERE telemetrica)::int            AS telemetricas,
          (SELECT count(DISTINCT cod_ibge) FROM estacoes_ana
            WHERE categoria='ativa' AND cod_ibge IS NOT NULL)::int AS municipios_monitorados
        FROM estacoes_ana`),
      db.query(`
        SELECT codigo, nome, municipio_nome, cod_ibge, ultima_chuva_mm
          FROM estacoes_ana
         WHERE categoria = 'ativa' AND responsavel_sigla = 'CEMADEN'
           AND ultima_chuva_mm IS NOT NULL
         ORDER BY ultima_chuva_mm DESC LIMIT 1`),
      db.query(`
        SELECT e.codigo, e.nome, e.rio_nome, e.municipio_nome, e.cod_ibge,
               e.ultima_cota_cm, e.ultima_medicao_em, cr.cota_inundacao_cm, cr.fonte
          FROM cotas_referencia cr
          JOIN estacoes_ana e ON e.codigo = cr.codigo_estacao
         WHERE cr.cota_inundacao_cm > 0 AND e.ultima_cota_cm IS NOT NULL
           AND e.categoria = 'ativa'
         ORDER BY (e.ultima_cota_cm / cr.cota_inundacao_cm) DESC LIMIT 1`),
    ]);
    const ch = chuva.rows[0], ct = cota.rows[0];
    const nomeCemaden = (n) => { const t = String(n || ''); const k = t.indexOf('_'); return (k >= 0 ? t.slice(k + 1) : t).trim(); };
    _resCache = Object.assign({}, cont.rows[0], {
      chuva_max: ch ? {
        mm: +ch.ultima_chuva_mm, janela: '24h', estacao: nomeCemaden(ch.nome),
        municipio: ch.municipio_nome || null, cod_ibge: ch.cod_ibge, codigo: ch.codigo, rede: 'CEMADEN',
      } : null,
      cota_critica: ct ? {
        cota_m: +(ct.ultima_cota_cm / 100).toFixed(2),
        pct_inundacao: Math.round(ct.ultima_cota_cm / ct.cota_inundacao_cm * 1000) / 10,
        inundacao_m: +(ct.cota_inundacao_cm / 100).toFixed(2),
        estacao: ct.nome, rio: ct.rio_nome || null, municipio: ct.municipio_nome || null,
        cod_ibge: ct.cod_ibge, codigo: ct.codigo, medido_em: ct.ultima_medicao_em, fonte: ct.fonte,
      } : null,
    });
    _resAte = Date.now() + 60 * 1000;
    res.json(_resCache);
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

/* ── GET /api/ana/chuva-municipio/:cod_ibge ───────────────────────────────
   Chuva MEDIDA por dia (últimos 30 dias, terminando hoje) + acumulado do mês
   corrente (dia 1º até hoje).
   · Estação: a MESMA do card Rio / Cota quando ela está a até 20 km da sede e
     mede chuva (cota e chuva do mesmo ponto — decisão do Jean, 08/12/2026);
     senão, a pluviométrica telemétrica mais próxima da sede (até 3 tentativas).
   · Dia = dia civil 0h–24h na hora local que a ANA devolve em Data_Hora_Medicao.
   · Dia sem nenhuma leitura válida → mm: null ("sem dado"); nunca vira zero.
   · CEMADEN fica de fora: a ANA não repassa a telemetria dessas estações.
   · A janela DIAS_30 começa "agora − 30 dias": o 1º dia dela vem parcial e é
     descartado; só no dia 31 ele coincide com o dia 1º do mês, que então é
     buscado inteiro numa consulta extra (HORA_24 daquela data). */
const SERIE_PATH = '/EstacoesTelemetricas/HidroinfoanaSerieTelemetricaAdotada/v1';
let _hojeFixo = null;                               // só para testes
const hojeRS = () => _hojeFixo || dataLocalRS();
const somaDias = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dec1 = (v) => Math.round(v * 10) / 10;

/* leituras da ANA → Map 'AAAA-MM-DD' → { mm, leituras }  (leituras = nº de leituras com chuva válida) */
function agregarChuvaDiaria(leituras) {
  const vistas = new Set(), dias = new Map();
  for (const l of leituras || []) {
    const dh = l && l.Data_Hora_Medicao;
    if (!dh) continue;
    const dia = String(dh).slice(0, 10);
    const d = dias.get(dia) || { mm: 0, leituras: 0 };
    dias.set(dia, d);
    const v = num(l.Chuva_Adotada);
    // a ANA às vezes repete o horário, uma das linhas sem chuva: conta uma vez só,
    // e só a linha que tem o valor (a vazia não pode esconder a válida)
    if (v != null && v >= 0 && !vistas.has(dh)) { vistas.add(dh); d.mm += v; d.leituras++; }
  }
  for (const d of dias.values()) d.mm = dec1(d.mm);
  return dias;
}

function montarChuva(dias, hoje) {
  const doDia = (data) => {
    const d = dias.get(data);
    return { data, mm: d && d.leituras ? d.mm : null, leituras: d ? d.leituras : 0 };
  };
  const serie = [];
  for (let i = 29; i >= 0; i--) serie.push(doDia(somaDias(hoje, -i)));
  const inicio = hoje.slice(0, 8) + '01';
  let acum = 0, com = 0, sem = 0;
  for (let d = inicio; d <= hoje; d = somaDias(d, 1)) {
    const x = doDia(d);
    if (x.mm == null) sem++; else { com++; acum += x.mm; }
  }
  return {
    dias: serie,
    total_30d_mm: dec1(serie.reduce((a, x) => a + (x.mm || 0), 0)),
    mes: { ref: hoje.slice(0, 7), inicio, fim: hoje, acumulado_mm: dec1(acum), dias_com_dado: com, dias_sem_dado: sem },
  };
}

const serieChuva = (codigo, data, range) => anaGet(SERIE_PATH, {
  'Código da Estação': codigo, 'Tipo Filtro Data': 'DATA_LEITURA',
  'Data de Busca (yyyy-MM-dd)': data, 'Range Intervalo de busca': range,
}, false, 20000).then(j => (Array.isArray(j.items) ? j.items : []));

const temChuva = (ls) => ls.some(l => { const v = num(l.Chuva_Adotada); return v != null && v >= 0; });

const RAIO_REGUA_KM = 20;                           // além disso a régua não representa a chuva da sede
const _chuvaCache = new Map();                      // cod_ibge → { ate, corpo }
router.get('/chuva-municipio/:cod_ibge', async (req, res) => {
  try {
    const ibge = /^\d{7}$/.test(req.params.cod_ibge) ? ibgeRS(req.params.cod_ibge) : null;
    if (!ibge) return res.status(400).json({ erro: 'cod_ibge inválido (município do RS, 7 dígitos)' });
    const hoje = hojeRS();
    const emCache = _chuvaCache.get(ibge);
    if (emCache && Date.now() < emCache.ate && emCache.corpo.hoje === hoje) return res.json(emCache.corpo);

    const [regua, { rows: pluvios }] = await Promise.all([reguaDoMunicipio(ibge), db.query(`
      SELECT e.codigo, e.nome, e.municipio_nome, e.operadora_sigla,
             round((extensions.ST_DistanceSphere(e.geom,
               extensions.ST_SetSRID(extensions.ST_MakePoint(m.lng, m.lat),4326))/1000)::numeric,1) AS dist_km
        FROM municipios m
        JOIN estacoes_ana e ON e.telemetrica AND e.tipo='Pluviometrica' AND e.geom IS NOT NULL
             AND e.responsavel_sigla IS DISTINCT FROM 'CEMADEN'
       WHERE m.cod_ibge = $1
       ORDER BY (e.categoria = 'ativa') DESC,
                e.geom <-> extensions.ST_SetSRID(extensions.ST_MakePoint(m.lng, m.lat),4326)
       LIMIT 3`, [ibge])]);
    if (!regua && !pluvios.length) return res.status(404).json({ erro: 'município não encontrado' });
    const reguaPerto = regua && +regua.dist_km <= RAIO_REGUA_KM ? regua : null;
    const candidatas = (reguaPerto ? [Object.assign({ mesma_da_cota: true }, reguaPerto)] : [])
      .concat(pluvios.filter(p => !reguaPerto || p.codigo !== reguaPerto.codigo));

    const FONTE = 'ANA HidroWebService — telemetria (chuva adotada)';
    const CONVENCAO = 'dia civil, 0h–24h (hora de Brasília); o dia de hoje é parcial';
    let est = null, leituras = null, respondeu = false;
    for (const c of candidatas) {
      let ls;
      try { ls = await serieChuva(c.codigo, hoje, 'DIAS_30'); } catch (_) { continue; }
      respondeu = true;
      if (temChuva(ls)) { est = c; leituras = ls; break; }
    }
    if (!respondeu) return res.status(502).json({ erro: 'Fonte ANA indisponível no momento' });
    if (!est) {
      return res.json({
        estacao: null, dias: [], total_30d_mm: null, mes: null, ultima_leitura: null, hoje,
        fonte: FONTE, convencao: CONVENCAO,
        aviso: 'Nenhuma das estações telemétricas mais próximas (rede ANA) tem chuva medida nos últimos 30 dias.',
      });
    }

    // dia 31: o dia 1º do mês é o dia parcial da janela → busca o dia inteiro
    const inicioMes = hoje.slice(0, 8) + '01';
    let avisoMes = null;
    if (inicioMes < somaDias(hoje, -29)) {
      try {
        const dia1 = await serieChuva(est.codigo, inicioMes, 'HORA_24');
        leituras = leituras.filter(l => !String(l.Data_Hora_Medicao || '').startsWith(inicioMes)).concat(dia1);
      } catch (_) {
        leituras = leituras.filter(l => !String(l.Data_Hora_Medicao || '').startsWith(inicioMes));
        avisoMes = 'O dia 1º do mês não pôde ser consultado na ANA e ficou fora do acumulado.';
      }
    }

    const ultima = leituras.reduce((u, l) => {
      const v = num(l.Chuva_Adotada), dh = String(l.Data_Hora_Medicao || '');
      return v != null && v >= 0 && dh > u ? dh : u;
    }, '');
    const corpo = Object.assign({
      estacao: { codigo: est.codigo, nome: est.nome, municipio: est.municipio_nome || null,
                 operadora: est.operadora_sigla || null, dist_km: +est.dist_km,
                 mesma_da_cota: !!est.mesma_da_cota },
    }, montarChuva(agregarChuvaDiaria(leituras), hoje), {
      ultima_leitura: ultima ? ultima.slice(0, 16) : null, hoje,
      fonte: FONTE, convencao: CONVENCAO,
    }, avisoMes ? { aviso: avisoMes } : {});
    _chuvaCache.set(ibge, { ate: Date.now() + 15 * 60 * 1000, corpo });
    res.json(corpo);
  } catch (e) {
    console.error('[ana/chuva-municipio]', e.message);
    res.status(500).json({ erro: 'Erro interno ao montar a chuva diária' });
  }
});

module.exports = router;
// uso em testes
module.exports._resumirLeituras = resumirLeituras;
module.exports._agregarChuvaDiaria = agregarChuvaDiaria;
module.exports._montarChuva = montarChuva;
module.exports._setHoje = (iso) => { _hojeFixo = iso || null; };
module.exports._limparCache = () => { _resCache = null; _resAte = 0; _chuvaCache.clear(); };

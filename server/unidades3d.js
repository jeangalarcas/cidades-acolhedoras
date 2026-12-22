/**
 * SGA — Unidades imobiliárias por pavimento e cena 3D do cadastro (F058: Planalto nº 10) · rotas em server/routes/unidades3d.js.
 *
 * • A edificação (cad_edificacoes) é o prédio, com o número de pavimentos; cada unidade (apartamento, sala comercial, loja…)
 *   fica num pavimento da edificação: 1 = térreo, 2 = o pavimento acima, e assim por diante; −1, −2… = subsolos.
 * • A unidade pode ter o contorno próprio, vetorizado no pavimento (tem de ficar dentro da projeção da edificação), ou usar a
 *   projeção da edificação inteira.
 * • Na cena 3D, a altura de cada pavimento é a do município (cad_3d_config), escolhida pelo administrador. O valor de partida,
 *   3,00 m, serve só para desenhar: não é medida nem norma; o subsolo não é desenhado (fica abaixo do terreno).
 */
const TIPOS = {
  apartamento: 'Apartamento', casa: 'Casa', sala_comercial: 'Sala comercial', loja: 'Loja',
  garagem: 'Garagem / box', deposito: 'Depósito', outro: 'Outra unidade',
};
// cor por grupo de uso, no máximo 3 cores no mapa (paleta categórica validada: azul, laranja, verde-água) e sempre com o nome ao lado
const GRUPOS = {
  residencial: { nome: 'Residencial (apartamento, casa)', cor: '#257de0', tipos: ['apartamento', 'casa'] },
  comercial: { nome: 'Comercial (sala comercial, loja)', cor: '#f47230', tipos: ['sala_comercial', 'loja'] },
  outros: { nome: 'Outras (garagem, depósito, outra)', cor: '#00b894', tipos: ['garagem', 'deposito', 'outro'] },
};
const grupoDe = tipo => Object.keys(GRUPOS).find(g => GRUPOS[g].tipos.includes(tipo)) || 'outros';
const PAV_MIN = -5, PAV_MAX = 99;
const ALTURA_PADRAO = 3.0, ALTURA_MIN = 2.0, ALTURA_MAX = 10.0;
const MAX_GERAR = 500, MAX_VERTICES = 2000, TOLERANCIA_M = 0.5;

const erroHttp = (status, message, extra) => Object.assign(new Error(message), { status }, extra || {});
const numOuNulo = v => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(/\s/g, '').replace(',', '.')));

function conferirPavimento(v) {
  const n = numOuNulo(v);
  if (n == null || !Number.isInteger(n) || n < PAV_MIN || n > PAV_MAX || n === 0)
    throw erroHttp(400, 'pavimento inválido: 1 é o térreo, 2 o pavimento acima, até ' + PAV_MAX + '; subsolos de −1 a −' + (-PAV_MIN));
  return n;
}
const nomePavimento = p => (p === 1 ? 'térreo' : p < 0 ? (-p) + 'º subsolo' : p + 'º pavimento');

/** unidade: { pavimento, identificacao, tipo, inscricao, area_privativa_m2, observacao }; parcial = só o que veio */
function conferirUnidade(b, parcial) {
  b = b || {};
  const o = {}, tem = k => !parcial || k in b;
  if (tem('pavimento')) o.pavimento = conferirPavimento(b.pavimento);
  if (tem('identificacao')) {
    const s = String(b.identificacao == null ? '' : b.identificacao).replace(/\s+/g, ' ').trim();
    if (s.length < 1 || s.length > 40) throw erroHttp(400, 'a identificação da unidade tem de 1 a 40 caracteres (ex.: Apto 301, Sala 12)');
    o.identificacao = s;
  }
  if (tem('tipo')) { if (!TIPOS[b.tipo]) throw erroHttp(400, 'tipo de unidade inválido'); o.tipo = b.tipo; }
  if (tem('inscricao')) {
    const s = String(b.inscricao == null ? '' : b.inscricao).trim();
    if (s.length > 40) throw erroHttp(400, 'a inscrição imobiliária tem até 40 caracteres');
    o.inscricao = s || null;
  }
  if (tem('area_privativa_m2')) {
    const a = numOuNulo(b.area_privativa_m2);
    if (a != null && (!Number.isFinite(a) || a <= 0 || a > 1e6)) throw erroHttp(400, 'área privativa inválida (m², maior que zero)');
    o.area_privativa_m2 = a == null ? null : Math.round(a * 100) / 100;
  }
  if (tem('observacao')) {
    const s = String(b.observacao == null ? '' : b.observacao).trim();
    if (s.length > 500) throw erroHttp(400, 'a observação tem até 500 caracteres');
    o.observacao = s || null;
  }
  return o;
}

/** contorno da unidade em GeoJSON (Polygon ou MultiPolygon, graus); devolve o texto para o PostGIS ou null (sem contorno próprio) */
function conferirGeometria(g) {
  if (g === null || g === undefined || g === '') return null;
  if (typeof g === 'string') { try { g = JSON.parse(g); } catch (_) { throw erroHttp(400, 'contorno inválido (GeoJSON)'); } }
  if (g && g.type === 'Feature') g = g.geometry;
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) throw erroHttp(400, 'o contorno da unidade tem de ser um polígono');
  const polis = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let n = 0;
  for (const p of polis) {
    if (!Array.isArray(p) || !p.length) throw erroHttp(400, 'contorno inválido (GeoJSON)');
    for (const anel of p) {
      if (!Array.isArray(anel) || anel.length < 4) throw erroHttp(400, 'cada anel do contorno precisa de pelo menos 3 vértices');
      for (const c of anel) {
        if (!Array.isArray(c) || c.length < 2 || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90) throw erroHttp(400, 'coordenada inválida no contorno');
        n++;
      }
    }
  }
  if (n > MAX_VERTICES) throw erroHttp(400, 'o contorno tem mais de ' + MAX_VERTICES + ' vértices');
  return JSON.stringify({ type: g.type, coordinates: g.coordinates });
}

function conferirAltura(v) {
  const n = numOuNulo(v);
  if (n == null || !Number.isFinite(n) || n < ALTURA_MIN || n > ALTURA_MAX) throw erroHttp(400, 'a altura do pavimento vai de ' + ALTURA_MIN + ' a ' + ALTURA_MAX + ' m');
  return Math.round(n * 100) / 100;
}

/** base e topo (m acima do terreno) do pavimento na cena 3D; subsolo → null (não é desenhado) */
function faixa(pavimento, h) {
  if (pavimento < 1) return null;
  const r = v => Math.round(v * 100) / 100;
  return { base: r((pavimento - 1) * h), topo: r(pavimento * h) };
}
/** como a edificação aparece no 3D, pavimento a pavimento, sem nada se sobrepor (paredes sobrepostas piscam no 3D):
 *  unidade com contorno próprio → o contorno dela; unidades sem contorno → o resto do pavimento (a projeção menos os contornos
 *  próprios dele), na cor do uso; pavimento sem unidade → cinza, juntando os pavimentos seguidos num bloco. Subsolos não são desenhados.
 *  unidades: [{ pavimento, propria, ... }] → [{ tipo: 'propria' | 'fatia' | 'vazio', de, ate, base, topo, unidades, resto }]
 *  (resto = a geometria é a projeção menos os contornos próprios do pavimento) */
function planoDaEdificacao(pav, h, unidades) {
  const porPav = new Map();
  unidades.forEach(u => { const p = Number(u.pavimento); if (p < 1) return; if (!porPav.has(p)) porPav.set(p, []); porPav.get(p).push(u); });
  const out = []; let ini = null;
  const fecharVazio = fim => {
    if (ini == null) return;
    out.push({ tipo: 'vazio', de: ini, ate: fim, base: faixa(ini, h).base, topo: faixa(fim, h).topo, unidades: [], resto: false }); ini = null;
  };
  for (let p = 1; p <= pav; p++) {
    const l = porPav.get(p);
    if (!l) { if (ini == null) ini = p; continue; }
    fecharVazio(p - 1);
    const f = faixa(p, h), proprias = l.filter(u => u.propria), sem = l.filter(u => !u.propria);
    proprias.forEach(u => out.push({ tipo: 'propria', de: p, ate: p, base: f.base, topo: f.topo, unidades: [u], resto: false }));
    out.push({ tipo: sem.length ? 'fatia' : 'vazio', de: p, ate: p, base: f.base, topo: f.topo, unidades: sem, resto: proprias.length > 0 });
  }
  fecharVazio(pav);
  return out;
}
/** pavimentos da edificação na cena: os cadastrados (texto "1".."99"; vazio = 1), ou mais, se alguma unidade estiver acima */
function pavimentosDe(texto, maiorUnidade) {
  const p = /^[1-9][0-9]?$/.test(String(texto || '')) ? Number(texto) : 1;
  return Math.max(p, Number.isInteger(maiorUnidade) ? maiorUnidade : 1);
}

/**
 * gerar unidades em série: { pav_de, pav_ate, por_pavimento, modelo, tipo } → [{ pavimento, identificacao, tipo }]
 * modelo: {p} = número do pavimento, {n} = número da unidade no pavimento, {nn} = com dois dígitos (ex.: "Apto {p}{nn}" → Apto 301)
 */
function gerar(b, pavimentosEdificacao) {
  b = b || {};
  const de = conferirPavimento(b.pav_de), ate = conferirPavimento(b.pav_ate);
  if (ate < de) throw erroHttp(400, 'o pavimento final vem antes do inicial');
  const por = numOuNulo(b.por_pavimento);
  if (por == null || !Number.isInteger(por) || por < 1 || por > 50) throw erroHttp(400, 'unidades por pavimento: de 1 a 50');
  if (!TIPOS[b.tipo]) throw erroHttp(400, 'tipo de unidade inválido');
  const modelo = String(b.modelo == null ? '' : b.modelo).trim() || '{p}{nn}';
  if (modelo.length > 30 || !/\{n\}|\{nn\}/.test(modelo)) throw erroHttp(400, 'o modelo da identificação precisa ter {n} ou {nn} (número da unidade), com até 30 caracteres');
  if (pavimentosEdificacao != null && ate > pavimentosEdificacao) throw erroHttp(400, 'a edificação tem ' + pavimentosEdificacao + ' pavimento(s): corrija o número de pavimentos dela antes');
  const pavs = []; for (let p = de; p <= ate; p++) if (p !== 0) pavs.push(p);
  if (pavs.length * por > MAX_GERAR) throw erroHttp(400, 'no máximo ' + MAX_GERAR + ' unidades por vez');
  const out = [];
  for (const p of pavs) for (let n = 1; n <= por; n++) {
    const pt = p < 0 ? 'S' + (-p) : String(p);
    out.push({ pavimento: p, tipo: b.tipo, identificacao: modelo.replace(/\{p\}/g, pt).replace(/\{nn\}/g, String(n).padStart(2, '0')).replace(/\{n\}/g, String(n)).slice(0, 40) });
  }
  return out;          // com {n} ou {nn} no modelo, as identificações de um pavimento nunca se repetem (e o modelo não passa de 30 caracteres)
}

module.exports = { TIPOS, GRUPOS, grupoDe, PAV_MIN, PAV_MAX, ALTURA_PADRAO, ALTURA_MIN, ALTURA_MAX, MAX_GERAR, TOLERANCIA_M,
  erroHttp, conferirPavimento, nomePavimento, conferirUnidade, conferirGeometria, conferirAltura, faixa, planoDaEdificacao, pavimentosDe, gerar };

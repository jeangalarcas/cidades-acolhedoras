/**
 * SGA — Numeração predial: regras que não dependem do banco (server/numeracaoPredial.js)
 *
 * encadear()  junta os trechos de um logradouro (linhas em metros, plano UTM) num único eixo contínuo.
 * conferir()  confere a numeração enviada para salvar.
 *
 * REGRA DA NUMERAÇÃO (aplicada na tela; aqui só é conferida):
 *   número = número inicial do lado + 2 × arredonda(distância em metros desde a extremidade inicial ÷ 2)
 *   Assim o número acompanha a metragem e mantém a paridade do lado (par de um lado, ímpar do outro).
 */
const ALCANCE_PADRAO_M = 25, ALCANCE_MIN_M = 5, ALCANCE_MAX_M = 60;
const FAIXA_FRENTE_M = 5;          // profundidade, a partir da frente do lote, usada para medir a testada projetada no eixo
const TOL_EMENDA_M = 3;            // trechos do mesmo nome a até esta distância são tratados como contínuos
const BUSCA_EIXO_M = 40;           // distância máxima entre o clique e o eixo
const MAX_ITENS = 3000, NUM_MAX = 99999, MAX_EDIF_POR_LOTE = 60;

function erro(msg, status) { const e = new Error(msg); e.status = status || 400; return e; }
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function comprimento(l) { let s = 0; for (let i = 1; i < l.length; i++) s += dist(l[i - 1], l[i]); return s; }

/**
 * Junta linhas ([[x,y],...] em metros) num único eixo, a partir da linha `inicial`, emendando pelas pontas
 * a até `tol` metros. Em bifurcação, segue pela ponta mais próxima; no empate, pela linha mais longa.
 * Devolve { linha, usadas, fora } — `fora` são as linhas que não couberam no eixo (ramais, pista dupla).
 */
function encadear(linhas, tol, inicial) {
  const L = (linhas || []).filter(l => Array.isArray(l) && l.length >= 2).map(l => l.map(p => [Number(p[0]), Number(p[1])]));
  if (!L.length) throw erro('logradouro sem geometria', 422);
  const t = tol == null ? TOL_EMENDA_M : tol;
  let i0 = inicial != null && L[inicial] ? inicial : 0;
  if (inicial == null) L.forEach((l, i) => { if (comprimento(l) > comprimento(L[i0])) i0 = i; });
  const livre = new Set(L.map((_, i) => i)); livre.delete(i0);
  let eixo = L[i0].slice(), usadas = 1;
  for (;;) {
    let melhor = null;
    for (const i of livre) {
      const l = L[i], a = l[0], b = l[l.length - 1], ini = eixo[0], fim = eixo[eixo.length - 1];
      const ops = [[dist(fim, a), 'fim', false], [dist(fim, b), 'fim', true], [dist(ini, b), 'ini', false], [dist(ini, a), 'ini', true]];
      for (const [d, onde, inv] of ops) {
        if (d > t) continue;
        if (!melhor || d < melhor.d - 1e-9 || (Math.abs(d - melhor.d) <= 1e-9 && comprimento(l) > comprimento(L[melhor.i]))) melhor = { d, i, onde, inv };
      }
    }
    if (!melhor) break;
    const l = melhor.inv ? L[melhor.i].slice().reverse() : L[melhor.i];
    if (melhor.onde === 'fim') eixo = eixo.concat(dist(eixo[eixo.length - 1], l[0]) < 1e-6 ? l.slice(1) : l);
    else eixo = (dist(l[l.length - 1], eixo[0]) < 1e-6 ? l.slice(0, -1) : l).concat(eixo);
    livre.delete(melhor.i); usadas++;
  }
  return { linha: eixo, usadas, fora: livre.size, comprimento: comprimento(eixo) };
}

const inteiro = v => (Number.isInteger(v) ? v : (typeof v === 'string' && /^\d{1,6}$/.test(v) ? parseInt(v, 10) : NaN));
const txt = (v, max) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** Confere o corpo enviado para salvar uma numeração. Devolve os dados limpos ou lança Error (status 400). */
function conferir(c) {
  if (!c || typeof c !== 'object') throw erro('envie a numeração');
  const logradouro = txt(c.logradouro, 160); if (!logradouro) throw erro('informe o logradouro');
  const comp = num(c.comprimento_m); if (!(comp > 0 && comp < 200000)) throw erro('comprimento do eixo inválido');
  const eixo = c.eixo && c.eixo.type === 'LineString' && Array.isArray(c.eixo.coordinates) ? c.eixo.coordinates : null;
  if (!eixo || eixo.length < 2 || eixo.length > 20000 || !eixo.every(p => Array.isArray(p) && Math.abs(num(p[0])) <= 180 && Math.abs(num(p[1])) <= 90)) throw erro('eixo inválido');
  const p = c.parametros || {};
  if (p.inicio !== 'A' && p.inicio !== 'B') throw erro('extremidade inicial inválida');
  if (p.pares_na !== 'D' && p.pares_na !== 'E') throw erro('lado dos números pares inválido');
  const par0 = inteiro(p.par0), impar0 = inteiro(p.impar0);
  if (!(par0 >= 0 && par0 <= NUM_MAX && par0 % 2 === 0)) throw erro('o número inicial do lado par deve ser par (0 a ' + NUM_MAX + ')');
  if (!(impar0 >= 1 && impar0 <= NUM_MAX && impar0 % 2 === 1)) throw erro('o número inicial do lado ímpar deve ser ímpar (1 a ' + NUM_MAX + ')');
  if (p.referencia !== 'meio' && p.referencia !== 'inicio') throw erro('referência da testada inválida');
  const alcance = num(p.alcance_m); if (!(alcance >= ALCANCE_MIN_M && alcance <= ALCANCE_MAX_M)) throw erro('alcance inválido');
  if (!Array.isArray(c.itens) || !c.itens.length) throw erro('a numeração não tem nenhum lote');
  if (c.itens.length > MAX_ITENS) throw erro('numeração com mais de ' + MAX_ITENS + ' lotes');
  const vistos = new Set(), numeros = new Map(), itens = c.itens.map((it, i) => {
    const onde = 'item ' + (i + 1) + ': ';
    const id = inteiro(it && it.lote_id); if (!(id > 0)) throw erro(onde + 'lote inválido');
    if (vistos.has(id)) throw erro(onde + 'lote repetido'); vistos.add(id);
    if (it.lado !== 'par' && it.lado !== 'impar') throw erro(onde + 'lado inválido');
    const n = inteiro(it.numero); if (!(n >= 1 && n <= NUM_MAX)) throw erro(onde + 'número inválido');
    if ((n % 2 === 0) !== (it.lado === 'par')) throw erro(onde + 'o número ' + n + ' não é ' + (it.lado === 'par' ? 'par' : 'ímpar'));
    const pos = num(it.posicao_m), tes = num(it.testada_m);
    if (!(pos >= -0.01 && pos <= comp + 0.01)) throw erro(onde + 'posição fora do eixo');
    if (!(tes >= 0 && tes <= comp + 0.01)) throw erro(onde + 'testada inválida');
    const f = Array.isArray(it.faixa) && it.faixa.length === 2 ? it.faixa.map(inteiro) : null;
    if (!f || !(f[0] >= 0 && f[1] >= f[0] && f[1] <= NUM_MAX + 2)) throw erro(onde + 'faixa inválida');
    numeros.set(n, (numeros.get(n) || 0) + 1);
    // edificações (unidades) do lote, cada uma com o seu número, na paridade do lado
    const eds = it.edificacoes == null ? [] : it.edificacoes;
    if (!Array.isArray(eds) || eds.length > MAX_EDIF_POR_LOTE) throw erro(onde + 'lista de edificações inválida');
    const vistasEd = new Set(), edificacoes = eds.map(e => {
      const eid = inteiro(e && e.id); if (!(eid > 0) || vistasEd.has(eid)) throw erro(onde + 'edificação inválida ou repetida'); vistasEd.add(eid);
      const en = inteiro(e.numero); if (!(en >= 1 && en <= NUM_MAX)) throw erro(onde + 'número de edificação inválido');
      if ((en % 2 === 0) !== (it.lado === 'par')) throw erro(onde + 'o número ' + en + ' da edificação não é ' + (it.lado === 'par' ? 'par' : 'ímpar'));
      return { id: eid, unidade: txt(e.unidade, 40), inscricao: txt(e.inscricao, 40), numero: en };
    });
    return { edificacoes, lote_id: id, inscricao: txt(it.inscricao, 40), cod_lote: txt(it.cod_lote, 40), lado: it.lado, posicao_m: Math.round(pos * 100) / 100, testada_m: Math.round(tes * 100) / 100,
             faixa: f, numero: n, escolhido: !!it.escolhido, fora_da_faixa: n < f[0] || n > f[1] };
  });
  const exc = Array.isArray(c.excluidos) ? [...new Set(c.excluidos.map(inteiro).filter(v => v > 0 && !vistos.has(v)))].slice(0, MAX_ITENS) : [];
  return {
    logradouro, tipo: txt(c.tipo, 60), comprimento_m: Math.round(comp * 100) / 100, eixo: { type: 'LineString', coordinates: eixo.map(q => [q[0], q[1]]) },
    parametros: { inicio: p.inicio, pares_na: p.pares_na, par0, impar0, referencia: p.referencia, alcance_m: alcance },
    itens, excluidos: exc, observacao: txt(c.observacao, 500),
    repetidos: [...numeros].filter(([, q]) => q > 1).map(([n]) => n).sort((a, b) => a - b),
  };
}

module.exports = { MAX_EDIF_POR_LOTE, encadear, conferir, comprimento, ALCANCE_PADRAO_M, ALCANCE_MIN_M, ALCANCE_MAX_M, FAIXA_FRENTE_M, TOL_EMENDA_M, BUSCA_EIXO_M, MAX_ITENS, NUM_MAX };

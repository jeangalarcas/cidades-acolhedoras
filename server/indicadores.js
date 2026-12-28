/**
 * SGA — Painel de indicadores (F085 a F089: Luiziana nº 201 a 220; Treze de Maio nº 179 a 197): regras · rotas em routes/indicadores.js
 *
 * Uma página tem seções; cada seção, indicadores (card ou gráfico). Indicador:
 *   { tipo: 'card' | 'grafico', titulo, camada, registros: 'primeiro' | 'todos',
 *     metrica: { op: COUNT | SUM | AVG | MIN | MAX, de: 'contagem' | 'atributo' | 'area' | 'comprimento', campo },
 *     filtro: { op: 'e' | 'ou', itens: [{ campo, operador, valor } | { op, itens }] },
 *     valores: 'absoluto' | 'percentual',
 *     grafico: { forma, grupo, limite, ordem, escala } }
 * registros (Luiziana nº 213): nos campos dos registros vinculados à feição ("registros.<chave>"), usa o primeiro registro com valor preenchido ou todos eles.
 */
const { erroHttp, texto, limpo, norma, numero, NUMERO } = require('./pesquisas');

const MAX_PAGINAS = 20, MAX_SECOES = 10, MAX_INDICADORES = 24, MAX_CONDICOES = 20, MAX_GRUPOS = 50, MAX_NO_MAPA = 2000;
const OPS = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'], DE = ['contagem', 'atributo', 'area', 'comprimento'];
const FORMAS = ['barras', 'barras_h', 'rosca', 'polar'], ORDENS = ['maior', 'menor', 'nome'];
const OPERADORES = ['igual', 'diferente', 'maior', 'maior_igual', 'menor', 'menor_igual', 'semelhante', 'vazio', 'preenchido'];
const SQL_OP = { maior: '>', maior_igual: '>=', menor: '<', menor_igual: '<=' };

const um = (v, lista, msg) => { if (!lista.includes(v)) throw erroHttp(400, msg); return v; };
const nomeDe = (v, min, oque) => { const n = limpo(v, 200); if (n.length < min || n.length > 80) throw erroHttp(400, 'o nome ' + oque + ' tem de ' + min + ' a 80 caracteres'); return n; };

function conferirFiltro(f, reais, conta = { n: 0 }, nivel = 0) {
  if (f == null) return null;
  if (typeof f !== 'object' || !Array.isArray(f.itens)) throw erroHttp(400, 'filtro inválido');
  const itens = f.itens.map(x => {
    if (x && Array.isArray(x.itens)) { if (nivel >= 1) throw erroHttp(400, 'um grupo do filtro não pode ter outro grupo dentro'); return conferirFiltro(x, reais, conta, nivel + 1); }
    if (++conta.n > MAX_CONDICOES) throw erroHttp(400, 'até ' + MAX_CONDICOES + ' condições no filtro');
    const campo = texto((x || {}).campo); if (!reais.includes(campo)) throw erroHttp(400, 'escolha o campo de cada condição do filtro');
    const operador = um(x.operador, OPERADORES, 'operador de filtro inválido'); if (operador === 'vazio' || operador === 'preenchido') return { campo, operador };
    const valor = limpo(x.valor, 120); if (!valor) throw erroHttp(400, 'escreva o valor de cada condição do filtro');
    if (SQL_OP[operador] && !dataIso(valor)) numero(valor);
    return { campo, operador, valor };
  }).filter(Boolean);
  return itens.length ? { op: um(f.op, ['e', 'ou'], 'ligue as condições com E ou com OU'), itens } : null;
}
const dataIso = v => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** o indicador conferido; reais: os campos da camada, com os dos registros */
function conferirIndicador(b, reais) {
  b = b || {};
  const tipo = um(b.tipo, ['card', 'grafico'], 'o indicador é um card ou um gráfico'), titulo = nomeDe(b.titulo, 2, 'do indicador'), m = b.metrica || {};
  const de = um(m.de, DE, 'escolha o que medir'), op = de === 'contagem' ? 'COUNT' : um(m.op, OPS, 'escolha a operação'), metrica = { op, de };
  if (de === 'atributo') { metrica.campo = texto(m.campo); if (!reais.includes(metrica.campo)) throw erroHttp(400, 'escolha o atributo a medir'); }
  const valores = um(b.valores || 'absoluto', ['absoluto', 'percentual'], 'mostre valores absolutos ou percentuais');
  if (valores === 'percentual' && op !== 'COUNT' && op !== 'SUM') throw erroHttp(400, 'percentual só vale para contagem e soma');
  const out = { tipo, titulo, camada: b.camada, registros: um(b.registros || 'primeiro', ['primeiro', 'todos'], 'use o primeiro registro preenchido ou todos'), metrica, filtro: conferirFiltro(b.filtro, reais), valores };
  if (tipo === 'card') return out;
  const g = b.grafico || {}, forma = um(g.forma, FORMAS, 'escolha a forma do gráfico'), grupo = texto(g.grupo), limite = Number(g.limite == null ? 10 : g.limite);
  if (!reais.includes(grupo)) throw erroHttp(400, 'escolha o atributo que agrupa o gráfico');
  if (!Number.isInteger(limite) || limite < 1 || limite > MAX_GRUPOS) throw erroHttp(400, 'o gráfico mostra de 1 a ' + MAX_GRUPOS + ' grupos');
  if (forma === 'rosca' && op !== 'COUNT' && op !== 'SUM') throw erroHttp(400, 'a rosca mostra partes de um total: use contagem ou soma');
  const escala = um(g.escala || 'normal', ['normal', 'log'], 'a escala é normal ou logarítmica'); if (escala === 'log' && forma === 'rosca') throw erroHttp(400, 'a rosca não tem escala logarítmica');
  return Object.assign(out, { grafico: { forma, grupo, limite, ordem: um(g.ordem || 'maior', ORDENS, 'ordem inválida'), escala } });
}

/** a página: { nome, principal, secoes }; camposDe(camada): os campos reais, ou null se a camada não existe */
async function conferirPagina(b, camposDe) {
  b = b || {};
  const nome = nomeDe(b.nome, 2, 'da página'), secoes = b.secoes == null ? [] : b.secoes; let n = 0;
  if (!Array.isArray(secoes) || secoes.length > MAX_SECOES) throw erroHttp(400, 'uma página tem até ' + MAX_SECOES + ' seções');
  const out = [];
  for (const s of secoes) {
    const ind = (s || {}).indicadores; if (!Array.isArray(ind)) throw erroHttp(400, 'seção inválida');
    if ((n += ind.length) > MAX_INDICADORES) throw erroHttp(400, 'uma página tem até ' + MAX_INDICADORES + ' indicadores');
    const nova = { nome: nomeDe(s.nome, 1, 'da seção'), indicadores: [] };
    for (const i of ind) {
      const camada = texto((i || {}).camada), reais = await camposDe(camada); if (!reais) throw erroHttp(400, 'escolha a camada do indicador “' + (limpo((i || {}).titulo, 80) || 'sem nome') + '”');
      nova.indicadores.push(conferirIndicador(Object.assign({}, i, { camada }), reais));
    }
    out.push(nova);
  }
  return { nome, principal: b.principal === true, secoes: out };
}

/** a condição do filtro em SQL; expr(campo): o valor em texto; param(v): guarda o valor e devolve $n */
function filtroSql(f, expr, param) {
  if (!f) return 'true';
  return '(' + f.itens.map(x => (x.itens ? filtroSql(x, expr, param) : condicaoSql(x, expr(x.campo), param))).join(f.op === 'ou' ? ' OR ' : ' AND ') + ')';
}
function condicaoSql(c, e, param) {
  const vazio = `coalesce(btrim(${e}), '') = ''`;
  if (c.operador === 'vazio') return `(${vazio})`; if (c.operador === 'preenchido') return `NOT (${vazio})`;
  if (c.operador === 'semelhante') return `coalesce(${norma(e)} LIKE ${norma(param('%' + c.valor.replace(/[\\%_]/g, '\\$&') + '%') + '::text')}, false)`;
  if (SQL_OP[c.operador]) return dataIso(c.valor) ? `coalesce(CASE WHEN ${e} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(${e}, 10) COLLATE "C" ${SQL_OP[c.operador]} ${param(c.valor)}::text END, false)` : `coalesce(${NUMERO(e)} ${SQL_OP[c.operador]} ${param(numero(c.valor))}::numeric, false)`;
  // igual: o mesmo texto, sem diferença de acento ou caixa; ou o mesmo número escrito de outro jeito (300,5 e 300.50), mas "001" não é "1"
  let n = null; if (!/^-?0\d/.test(c.valor)) try { n = numero(c.valor); } catch (_) { /* não é número */ }
  const ig = `coalesce(${norma(`btrim(${e})`)} = ${norma(param(c.valor) + '::text')}${n == null ? '' : ` OR (${e} !~ '^\\s*-?0[0-9]' AND ${NUMERO(e)} = ${param(n)}::numeric)`}, false)`;
  return c.operador === 'igual' ? `(${ig})` : `NOT (${ig})`;
}

module.exports = { MAX_PAGINAS, MAX_SECOES, MAX_INDICADORES, MAX_CONDICOES, MAX_GRUPOS, MAX_NO_MAPA, OPS, FORMAS, OPERADORES, erroHttp, texto, conferirFiltro, conferirIndicador, conferirPagina, filtroSql };

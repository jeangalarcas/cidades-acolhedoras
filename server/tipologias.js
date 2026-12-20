/**
 * SGA — tipologias de amostra da Planta de Valores (server/tipologias.js). Funções puras; sem banco.
 *
 * Uma tipologia (lote, casa, apartamento…) tem campos { nome, tipo: texto|numero|lista, opcoes (lista), obrigatorio }.
 * O nome do campo é a chave da característica na amostra e o nome usado na fórmula de homogeneização (sem acento, com _ no
 * lugar de espaço): por isso não pode ser vu, valor ou area, nem começar por p_, f_ ou pf_, que a fórmula já usa.
 * A amostra de um tipo com tipologia tem os campos conferidos; as demais características seguem livres.
 */
const { nomeDe } = require('./formula');
const { numeroDe } = require('./homogeneizacao');

const TIPOS = ['texto', 'numero', 'lista'], MAX_CAMPOS = 40, MAX_OPCOES = 50, RESERVADOS = ['vu', 'valor', 'area'];
const erro400 = m => Object.assign(new Error(m), { status: 400 });

/** confere a tipologia { nome, campos } vinda da tela; devolve a versão limpa */
function conferirTipologia(c) {
  const nome = String((c && c.nome) || '').trim().slice(0, 60);
  if (!nome || !nomeDe(nome)) throw erro400('informe o nome da tipologia (lote, casa, apartamento…)');
  const lista = c.campos == null ? [] : c.campos;
  if (!Array.isArray(lista)) throw erro400('campos da tipologia em formato inválido');
  if (lista.length > MAX_CAMPOS) throw erro400('no máximo ' + MAX_CAMPOS + ' campos por tipologia');
  const vistos = new Set();
  const campos = lista.map((x, i) => {
    if (x == null || typeof x !== 'object') throw erro400('campo ' + (i + 1) + ' em formato inválido');
    const n = String(x.nome || '').trim().slice(0, 60), k = nomeDe(n);
    if (!k) throw erro400('informe o nome do campo ' + (i + 1));
    if (RESERVADOS.includes(k) || /^(p|f|pf)_/.test(k)) throw erro400('o nome "' + n + '" é usado pela fórmula de homogeneização (vu, valor, area, p_, f_, pf_): escolha outro');
    if (vistos.has(k)) throw erro400('campo repetido: ' + n); vistos.add(k);
    const tipo = String(x.tipo || 'texto'); if (!TIPOS.includes(tipo)) throw erro400('tipo inválido no campo "' + n + '" (texto, número ou lista)');
    const o = { nome: n, tipo, obrigatorio: x.obrigatorio === true || x.obrigatorio === 'true' };
    if (tipo === 'lista') {
      const ops = (Array.isArray(x.opcoes) ? x.opcoes : String(x.opcoes || '').split(/[;\n]/)).map(v => String(v).trim().slice(0, 80)).filter(Boolean);
      if (!ops.length) throw erro400('informe as opções da lista "' + n + '" (separadas por ponto e vírgula)');
      if (ops.length > MAX_OPCOES) throw erro400('no máximo ' + MAX_OPCOES + ' opções na lista "' + n + '"');
      const vo = new Set(); ops.forEach(v => { if (vo.has(nomeDe(v))) throw erro400('opção repetida na lista "' + n + '": ' + v); vo.add(nomeDe(v)); });
      o.opcoes = ops;
    }
    return o;
  });
  return { nome, campos };
}

/** tipologia do tipo da amostra (comparação sem acento e sem maiúsculas), ou null */
function tipologiaDoTipo(tipologias, tipo) { const k = nomeDe(tipo); return k ? tipologias.find(t => nomeDe(t.nome) === k) || null : null; }

/**
 * confere as características da amostra pela tipologia: obrigatórios preenchidos, número válido, opção da lista (gravada com a
 * grafia da tipologia) e o nome do campo como na tipologia. Lança erro 400 com todos os problemas; devolve as características.
 */
function conferirCaracteristicas(tip, car) {
  const out = Object.assign({}, car || {}), prob = [];
  if (!tip) return out;
  const porNome = new Map(Object.keys(out).map(k => [nomeDe(k), k]));
  tip.campos.forEach(c => {
    const k = nomeDe(c.nome), orig = porNome.get(k), v = orig == null ? null : out[orig];
    if (orig != null && orig !== c.nome) { delete out[orig]; }
    const vazio = v == null || String(v).trim() === '';
    if (vazio) { if (c.obrigatorio) prob.push('"' + c.nome + '" é obrigatório'); if (orig != null) delete out[orig]; return; }
    if (c.tipo === 'numero') {
      const n = numeroDe(typeof v === 'number' ? v : String(v).trim());
      if (n == null) { prob.push('"' + c.nome + '" deve ser um número'); return; }
      out[c.nome] = typeof v === 'number' ? v : String(v).trim();
    } else if (c.tipo === 'lista') {
      const op = c.opcoes.find(o => nomeDe(o) === nomeDe(v));
      if (!op) { prob.push('"' + c.nome + '" deve ser uma destas opções: ' + c.opcoes.join(', ')); return; }
      out[c.nome] = op;
    } else out[c.nome] = String(v).trim();
  });
  if (prob.length) throw erro400('a amostra do tipo "' + tip.nome + '": ' + prob.join('; '));
  return out;
}

module.exports = { conferirTipologia, tipologiaDoTipo, conferirCaracteristicas, TIPOS };

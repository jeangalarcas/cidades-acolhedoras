/**
 * SGA — Mesclar atributos de planilha (CSV/XLSX) numa camada do cadastro, por chave (server/mesclagem.js)
 *
 * Regras puras, sem banco (as rotas estão em routes/mesclagem.js):
 *   • a chave da linha do arquivo e a chave de cada feição do cadastro passam pela mesma máscara
 *     (só letras e números, sem zeros à esquerda, com ou sem distinguir maiúsculas);
 *   • chave repetida no arquivo ou no cadastro não é usada (não há como saber qual linha vale para qual feição);
 *   • modo "incremental": célula vazia não muda nada; modo "completa": célula vazia apaga o valor do campo ligado;
 *     nos dois modos as feições sem linha no arquivo são só informadas (nada é excluído);
 *   • destino de cada coluna: um campo da camada (CAMADAS[x].campos) ou um atributo ("atr:<nome>");
 *   • a geometria nunca é alterada.
 */
const MAX_DESTINOS = 60, MAX_VALOR = 300, MAX_NOME_ATR = 80;
const NUM = /^-?\d+([.,]\d+)?$/;

/** chave normalizada segundo a máscara; null quando fica vazia */
function normalizarChave(v, m) {
  if (v == null) return null;
  m = m || {};
  let s = String(v).trim();
  if (m.alnum) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^0-9A-Za-z]/g, '');
  if (m.zeros) s = s.replace(/^0+(?=.)/, '');
  if (!m.caixa) s = s.toUpperCase();
  return s === '' ? null : s;
}
/** destinos aceitos para a camada: campos da tabela ou "atr:<nome do atributo>" */
function destinoOk(def, d) {
  if (typeof d !== 'string') return false;
  if (def.campos.includes(d)) return true;
  const m = /^atr:(.+)$/s.exec(d);
  return !!m && m[1].trim() !== '' && m[1].length <= MAX_NOME_ATR && !/[\u0000-\u001f]/.test(m[1]);
}
/** chave do banco aceita: id, um campo da camada ou um atributo */
function chaveBancoOk(def, k) { return k === 'id' || destinoOk(def, k); }
/** valor da chave do banco numa feição { id, est: { campos..., atributos } } */
function chaveDoRegistro(r, k) {
  if (k === 'id') return String(r.id);
  if (k.startsWith('atr:')) { const a = (r.est && r.est.atributos) || {}; const v = a[k.slice(4)]; return v == null || typeof v === 'object' ? null : String(v); }
  const v = r.est ? r.est[k] : null; return v == null ? null : String(v);
}
const texto = v => v == null ? null : String(v);
/** valor da célula: texto aparado (até 300 caracteres); vazio vira null */
function celula(v) { if (v == null) return null; const s = String(v).trim(); return s === '' ? null : s.slice(0, MAX_VALOR); }

/**
 * Plano da mesclagem. Entrada:
 *   def        definição da camada (CAMADAS[camada]: campos, confere)
 *   linhas     [{ chave, valores: { destino: valor } }] — na ordem do arquivo
 *   registros  [{ id, est: { <campos>, atributos }, h }] — feições da camada no município; h = resumo (md5) do estado lido, conferido ao gravar
 *   chave      chave do banco ('id', campo ou 'atr:<nome>'); mascara; modo ('incremental' | 'completa')
 * Saída: itens (uma por linha: situacao 'muda' | 'igual' | 'sem_par' | 'repetida_arquivo' | 'repetida_cadastro' | 'sem_chave' | 'recusada'),
 *        mudancas [{ i, id, h, patch: { campo: valor }, atr_set: { atributo: valor }, atr_del: [atributo], campos: [{ destino, de, para }] }],
 *        sem_par_cadastro (ids) e contagens.
 */
function planejar({ def, linhas, registros, chave, mascara, modo }) {
  const completa = modo === 'completa';
  const porChave = new Map(), repBanco = new Set();
  for (const r of registros) {
    const k = normalizarChave(chaveDoRegistro(r, chave), mascara); if (k == null) continue;
    if (porChave.has(k)) repBanco.add(k); else porChave.set(k, r);
  }
  const contaArq = new Map();
  const chaves = linhas.map(l => normalizarChave(l && l.chave, mascara));
  chaves.forEach(k => { if (k != null) contaArq.set(k, (contaArq.get(k) || 0) + 1); });
  const usadas = new Set(), itens = [], mudancas = [], porDestino = {};
  linhas.forEach((l, i) => {
    const k = chaves[i];
    if (k == null) return itens.push({ i, situacao: 'sem_chave' });
    if (contaArq.get(k) > 1) return itens.push({ i, chave: k, situacao: 'repetida_arquivo' });
    if (repBanco.has(k)) return itens.push({ i, chave: k, situacao: 'repetida_cadastro' });
    const r = porChave.get(k);
    if (!r) return itens.push({ i, chave: k, situacao: 'sem_par' });
    usadas.add(r.id);
    const est = r.est || {}, atrAntes = (est.atributos && typeof est.atributos === 'object') ? est.atributos : {};
    const campos = {}; def.campos.forEach(c => { campos[c] = texto(est[c]); });
    const atr = Object.assign({}, atrAntes), troca = [];
    const vals = (l && l.valores) || {};
    for (const d of Object.keys(vals)) {
      if (!destinoOk(def, d)) continue;
      const v = celula(vals[d]);
      if (v == null && !completa) continue;                         // incremental: célula vazia não muda nada
      if (d.startsWith('atr:')) {
        const n = d.slice(4), de = atrAntes[n];
        if (v == null) { if (n in atr) delete atr[n]; continue; }
        atr[n] = typeof de === 'number' && NUM.test(v) ? Number(v.replace(',', '.')) : v;
      } else campos[d] = v;
    }
    // a camada confere os campos (situação válida, sigla em maiúsculas…); o que não passa é recusado com o motivo
    const limpos = {}; def.campos.forEach(c => { limpos[c] = campos[c] == null ? null : String(campos[c]).slice(0, MAX_VALOR); });
    if (def.confere) { try { def.confere(limpos); } catch (e) { return itens.push({ i, chave: k, id: r.id, situacao: 'recusada', motivo: e.message }); } }
    def.campos.forEach(c => { const de = texto(est[c]), para = limpos[c] == null ? null : String(limpos[c]); if (de !== para) troca.push({ destino: c, de, para }); });
    new Set(Object.keys(atrAntes).concat(Object.keys(atr))).forEach(n => {
      const de = atrAntes[n], para = atr[n];
      if (texto(de) !== texto(para) || (n in atrAntes) !== (n in atr)) troca.push({ destino: 'atr:' + n, de: texto(de), para: texto(para) });
    });
    if (!troca.length) return itens.push({ i, chave: k, id: r.id, situacao: 'igual' });
    troca.forEach(t => { porDestino[t.destino] = (porDestino[t.destino] || 0) + 1; });
    // só vai ao banco o que muda: os demais campos e atributos ficam exatamente como estão (sem passar por número do JavaScript)
    const patch = {}, atrSet = {}, atrDel = [];
    troca.forEach(t => {
      if (!t.destino.startsWith('atr:')) patch[t.destino] = limpos[t.destino] == null ? null : String(limpos[t.destino]);
      else { const n = t.destino.slice(4); if (n in atr) atrSet[n] = atr[n]; else atrDel.push(n); }
    });
    mudancas.push({ i, id: r.id, h: r.h, patch, atr_set: atrSet, atr_del: atrDel, campos: troca });
    itens.push({ i, chave: k, id: r.id, situacao: 'muda', destinos: troca.map(t => t.destino) });
  });
  const semParCadastro = [];
  for (const r of registros) if (!usadas.has(r.id)) semParCadastro.push(r.id);
  const conta = {}; itens.forEach(x => { conta[x.situacao] = (conta[x.situacao] || 0) + 1; });
  return { itens, mudancas, por_destino: porDestino, sem_par_cadastro: semParCadastro, conta, repetidas_cadastro: repBanco.size };
}

/** confere o pedido (camada já resolvida); devolve a mensagem de erro ou null */
function conferirPedido(def, c) {
  if (!chaveBancoOk(def, c.chave_banco)) return 'campo-chave do cadastro inválido (id, um campo da camada ou atr:<atributo>)';
  if (c.modo !== 'incremental' && c.modo !== 'completa') return 'modo inválido (incremental ou completa)';
  if (!Array.isArray(c.linhas) || !c.linhas.length) return 'nenhuma linha enviada';
  const ds = new Set(); c.linhas.slice(0, 50).forEach(l => Object.keys((l && l.valores) || {}).forEach(d => ds.add(d)));
  if (!ds.size) return 'ligue pelo menos uma coluna do arquivo a um campo ou atributo';
  if (ds.size > MAX_DESTINOS) return 'até ' + MAX_DESTINOS + ' colunas ligadas por vez';
  const ruim = [...ds].find(d => !destinoOk(def, d)); if (ruim) return 'destino inválido: ' + ruim;
  return null;
}

module.exports = { normalizarChave, destinoOk, chaveBancoOk, chaveDoRegistro, planejar, conferirPedido, MAX_DESTINOS };

// Planta de Valores, etapa 3: tipologias de amostra (server/tipologias.js) e filtros por característica (routes/pgv.js)
const test = require('node:test');
const assert = require('node:assert');
const T = require('../tipologias');
const pgv = require('../routes/pgv');

const e400 = (fn, re) => assert.throws(fn, x => x.status === 400 && re.test(x.message), 'esperava erro 400 ' + re);
const CASA = T.conferirTipologia({ nome: 'Casa', campos: [
  { nome: 'Idade aparente', tipo: 'numero', obrigatorio: true }, { nome: 'Conservação', tipo: 'lista', opcoes: 'Ótimo; Bom; Regular', obrigatorio: true },
  { nome: 'Esquadrias', tipo: 'texto' }, { nome: 'Suítes', tipo: 'numero' }] });

test('tipologia: limpa e confere os campos', () => {
  assert.deepStrictEqual(CASA.campos[1], { nome: 'Conservação', tipo: 'lista', obrigatorio: true, opcoes: ['Ótimo', 'Bom', 'Regular'] });
  assert.strictEqual(CASA.campos[2].obrigatorio, false);
  assert.deepStrictEqual(T.conferirTipologia({ nome: ' Lote ', campos: [] }), { nome: 'Lote', campos: [] });
  e400(() => T.conferirTipologia({ nome: '' }), /nome da tipologia/);
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'Área', tipo: 'numero' }] }), /usado pela fórmula/);      // "area" sem acento
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'p_frente', tipo: 'numero' }] }), /usado pela fórmula/);
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'F frente', tipo: 'numero' }] }), /usado pela fórmula/);     // vira f_frente
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'Suítes', tipo: 'numero' }, { nome: 'suites', tipo: 'texto' }] }), /campo repetido/);
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'Padrão', tipo: 'lista', opcoes: '' }] }), /opções da lista/);
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'Padrão', tipo: 'lista', opcoes: ['Alto', 'alto'] }] }), /opção repetida/);
  e400(() => T.conferirTipologia({ nome: 'X', campos: [{ nome: 'Padrão', tipo: 'data' }] }), /tipo inválido/);
  e400(() => T.conferirTipologia({ nome: 'X', campos: 'a' }), /formato inválido/);
});

test('tipologia: escolhida pelo tipo da amostra, sem acento e sem maiúsculas', () => {
  const ts = [CASA, T.conferirTipologia({ nome: 'Galpão', campos: [] })];
  assert.strictEqual(T.tipologiaDoTipo(ts, 'casa'), CASA);
  assert.strictEqual(T.tipologiaDoTipo(ts, 'GALPAO').nome, 'Galpão');
  assert.strictEqual(T.tipologiaDoTipo(ts, 'apartamento'), null);
  assert.strictEqual(T.tipologiaDoTipo(ts, ''), null);
});

test('características conferidas pela tipologia', () => {
  const ok = T.conferirCaracteristicas(CASA, { 'idade aparente': '12', conservacao: 'bom', esquadrias: ' alumínio ', vista: 'rio' });
  // nomes e opção com a grafia da tipologia; característica fora da tipologia fica como veio
  assert.deepStrictEqual(ok, { 'Idade aparente': '12', 'Conservação': 'Bom', 'Esquadrias': 'alumínio', vista: 'rio' });
  assert.deepStrictEqual(T.conferirCaracteristicas(CASA, { 'Idade aparente': 7, 'Conservação': 'Ótimo', 'Suítes': '' }), { 'Idade aparente': 7, 'Conservação': 'Ótimo' });
  e400(() => T.conferirCaracteristicas(CASA, { 'Conservação': 'Bom' }), /"Idade aparente" é obrigatório/);
  e400(() => T.conferirCaracteristicas(CASA, { 'Idade aparente': 'doze', 'Conservação': 'Bom' }), /"Idade aparente" deve ser um número/);
  e400(() => T.conferirCaracteristicas(CASA, { 'Idade aparente': '3', 'Conservação': 'Péssimo' }), /deve ser uma destas opções: Ótimo, Bom, Regular/);
  // todos os problemas de uma vez
  e400(() => T.conferirCaracteristicas(CASA, { 'Suítes': 'duas' }), /"Idade aparente" é obrigatório; "Conservação" é obrigatório; "Suítes" deve ser um número/);
  assert.deepStrictEqual(T.conferirCaracteristicas(null, { x: 1 }), { x: 1 });
});

test('filtros por característica: nomes e valores normalizados, faixas', () => {
  const f = pgv._filtrosCaracteristica;
  assert.deepStrictEqual(f({ car_nome: 'Topografia', car_igual: 'Plana' }), [{ nome: 'topografia', igual: 'plana', de: null, ate: null }]);
  assert.deepStrictEqual(f({ caracteristicas: [{ nome: 'Idade aparente', de: '5', ate: '1.000' }] }), [{ nome: 'idade_aparente', igual: null, de: 5, ate: 1000 }]);
  assert.deepStrictEqual(f({}), []);
  e400(() => f({ car_nome: 'x' }), /informe o valor ou a faixa/);
  e400(() => f({ caracteristicas: [{ nome: '', igual: 'a' }] }), /sem nome/);
  e400(() => f({ caracteristicas: [{ nome: 'a', de: 'abc' }] }), /faixa inválida/);
  e400(() => f({ caracteristicas: [1, 2, 3, 4, 5, 6].map(i => ({ nome: 'c' + i, igual: 'x' })) }), /no máximo 5/);
});

test('filtros das amostras: data de cadastro, valor total e característica no SQL', () => {
  const p = [4307906], w = pgv._filtroAmostras({ cad_de: '2026-12-01', cad_ate: '2026-12-10', valor_min: '100.000', valor_max: '200000', car_nome: 'Topografia', car_igual: 'plana' }, p);
  assert.strictEqual(w.length, 5);
  assert.match(w[0], /AT TIME ZONE 'America\/Sao_Paulo'\)::date >= \$2::date/);
  assert.match(w[2], /a\.valor >= \$4::numeric/); assert.strictEqual(p[3], 100000);
  assert.match(w[4], /jsonb_each_text\(a\.caracteristicas\)/);
  assert.deepStrictEqual(p.slice(-2), ['topografia', 'plana']);
  assert.throws(() => pgv._filtroAmostras({ cad_de: '2026-13-01' }, []), x => x.status === 400);
});

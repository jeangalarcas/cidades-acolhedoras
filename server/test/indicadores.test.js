const test = require('node:test');
const assert = require('node:assert');
const I = require('../indicadores');

const R = ['uso', 'valor', 'registros.nota'], erro = (f, trecho) => assert.throws(f, e => e.status === 400 && e.message.includes(trecho) || assert.fail(e.status + ' ' + e.message));
const card = (k = {}) => Object.assign({ tipo: 'card', titulo: ' Total ', camada: 'mun:1', metrica: { de: 'contagem', op: 'SUM' } }, k);
const graf = (g = {}, k = {}) => card(Object.assign({ tipo: 'grafico', grafico: Object.assign({ forma: 'barras', grupo: 'uso' }, g) }, k));
const at = (op, campo = 'valor') => ({ de: 'atributo', op, campo });

test('indicador: o que falta entra com o padrão, e contagem é sempre COUNT', () => {
  assert.deepStrictEqual(I.conferirIndicador(card(), R), { tipo: 'card', titulo: 'Total', camada: 'mun:1', registros: 'primeiro', metrica: { op: 'COUNT', de: 'contagem' }, filtro: null, valores: 'absoluto' });
  assert.deepStrictEqual(I.conferirIndicador(graf({}, { metrica: at('AVG'), registros: 'todos' }), R).grafico, { forma: 'barras', grupo: 'uso', limite: 10, ordem: 'maior', escala: 'normal' });
  assert.deepStrictEqual(I.conferirIndicador(card({ metrica: { de: 'area', op: 'MAX', campo: 'x' } }), R).metrica, { op: 'MAX', de: 'area' });
});

test('indicador: recusas', () => {
  for (const [b, m] of [[null, 'card ou um gráfico'], [card({ tipo: 'x' }), 'card ou um gráfico'], [card({ titulo: 'x' }), 'nome do indicador'], [card({ titulo: 'x'.repeat(81) }), 'nome do indicador'], [card({ metrica: null }), 'o que medir'],
    [card({ metrica: at('MEDIAN') }), 'operação'], [card({ metrica: at('SUM', 'nao') }), 'atributo a medir'], [card({ metrica: at('SUM', ['valor']) }), 'atributo a medir'], [card({ valores: 'x' }), 'absolutos ou percentuais'], [card({ registros: 'x' }), 'primeiro registro'],
    [graf({ forma: 'pizza' }), 'forma'], [graf({ grupo: 'nao' }), 'agrupa'], [graf({ grupo: undefined }), 'agrupa'], [graf({ limite: 0 }), 'de 1 a 50'], [graf({ limite: 51 }), 'de 1 a 50'], [graf({ limite: 1.5 }), 'de 1 a 50'], [graf({ ordem: 'x' }), 'ordem'], [graf({ escala: 'x' }), 'escala é'], [graf({ forma: 'rosca', escala: 'log' }), 'rosca não tem'], [card({ tipo: 'grafico' }), 'forma']]) erro(() => I.conferirIndicador(b, R), m);
  for (const op of ['AVG', 'MIN', 'MAX']) { erro(() => I.conferirIndicador(card({ metrica: at(op), valores: 'percentual' }), R), 'percentual só vale'); erro(() => I.conferirIndicador(graf({ forma: 'rosca' }, { metrica: at(op) }), R), 'partes de um total'); }
  for (const op of ['COUNT', 'SUM']) assert.strictEqual(I.conferirIndicador(graf({ forma: 'rosca', limite: 50 }, { metrica: at(op), valores: 'percentual' }), R).valores, 'percentual');
});

test('filtro: grupos com E e OU em um nível, operadores e valores conferidos', () => {
  const c = (operador, valor, campo = 'uso') => ({ campo, operador, valor }), f = (op, ...itens) => ({ op, itens });
  assert.deepStrictEqual(I.conferirFiltro(f('ou', c('igual', ' a '), f('e', c('maior', '1,5'), c('vazio', 'x'))), R), { op: 'ou', itens: [{ campo: 'uso', operador: 'igual', valor: 'a' }, { op: 'e', itens: [{ campo: 'uso', operador: 'maior', valor: '1,5' }, { campo: 'uso', operador: 'vazio' }] }] });
  assert.strictEqual(I.conferirFiltro(f('x'), R), null); assert.strictEqual(I.conferirFiltro(f('e', f('ou')), R), null); assert.strictEqual(I.conferirFiltro(null, R), null);
  for (const [x, m] of [['x', 'filtro inválido'], [{}, 'filtro inválido'], [f('x', c('igual', 'a')), 'E ou com OU'], [f('e', c('igual', 'a', 'nao')), 'escolha o campo'], [f('e', null), 'escolha o campo'], [f('e', c('entre', 'a')), 'operador'], [f('e', c('igual', ' ')), 'escreva o valor'], [f('e', c('maior', 'abc')), 'número inválido'], [f('e', f('ou', f('e', c('igual', 'a')))), 'outro grupo dentro'], [f('e', ...Array(21).fill(c('igual', 'a'))), 'até 20 condições'], [f('e', f('e', ...Array(11).fill(c('igual', 'a'))), f('e', ...Array(10).fill(c('igual', 'a')))), 'até 20 condições']]) erro(() => I.conferirFiltro(x, R), m);
  assert.strictEqual(I.conferirFiltro(f('e', c('maior_igual', '2026-01-31')), R).itens[0].valor, '2026-01-31');
});

test('filtro em SQL: valores só por parâmetro; E e OU como na configuração; "001" não vira número', () => {
  const roda = f => { const ps = []; return [I.filtroSql(f, c => 't.' + c, v => '$' + ps.push(v)), ps]; }, c = (operador, valor) => ({ campo: 'uso', operador, valor });
  assert.deepStrictEqual(roda(null), ['true', []]);
  const [s, ps] = roda({ op: 'ou', itens: [c('igual', "x' or 1=1"), { op: 'e', itens: [c('menor', '2,5'), c('vazio')] }] });
  assert.ok(!s.includes("x' or"), s); assert.deepStrictEqual(ps, ["x' or 1=1", 2.5]); assert.match(s, /^\(\(coalesce\(.* OR \(coalesce\(.*< \$2::numeric.* AND \(coalesce\(btrim\(t\.uso\), ''\) = ''\)\)\)$/s);
  assert.deepStrictEqual([roda({ op: 'e', itens: [c('igual', '001')] })[1], roda({ op: 'e', itens: [c('diferente', '300,5')] })[1], roda({ op: 'e', itens: [c('semelhante', 'a_%')] })[1], roda({ op: 'e', itens: [c('maior', '2026-01-31')] })[1]], [['001'], ['300,5', 300.5], ['%a\\_\\%%'], ['2026-01-31']]);
  assert.ok(roda({ op: 'e', itens: [c('diferente', 'a')] })[0].startsWith('(NOT ('));
});

test('página: seções e indicadores conferidos, com a camada lida pelo servidor', async () => {
  const de = async k => (k === 'mun:1' ? R : null), P = (k = {}) => Object.assign({ nome: ' Geral ', principal: true, secoes: [{ nome: 'Uso', indicadores: [card()] }] }, k), nega = (b, m) => assert.rejects(I.conferirPagina(b, de), e => e.status === 400 && e.message.includes(m) || assert.fail(e.message));
  const p = await I.conferirPagina(P(), de); assert.deepStrictEqual([p.nome, p.principal, p.secoes[0].nome, p.secoes[0].indicadores[0].titulo], ['Geral', true, 'Uso', 'Total']);
  assert.deepStrictEqual(await I.conferirPagina({ nome: 'Vazia', principal: 'sim' }, de), { nome: 'Vazia', principal: false, secoes: [] });
  await nega(null, 'nome da página'); await nega(P({ nome: 'x' }), 'nome da página'); await nega(P({ secoes: {} }), 'até 10 seções'); await nega(P({ secoes: Array(11).fill({ nome: 'a', indicadores: [] }) }), 'até 10 seções'); await nega(P({ secoes: [null] }), 'seção inválida');
  await nega(P({ secoes: [{ nome: '', indicadores: [] }] }), 'nome da seção'); await nega(P({ secoes: [{ nome: 'a', indicadores: Array(12).fill(card()) }, { nome: 'b', indicadores: Array(13).fill(card()) }] }), 'até 24 indicadores');
  await nega(P({ secoes: [{ nome: 'a', indicadores: [card({ camada: 'mun:2' })] }] }), 'camada do indicador “Total”'); await nega(P({ secoes: [{ nome: 'a', indicadores: [null] }] }), 'camada do indicador “sem nome”');
});

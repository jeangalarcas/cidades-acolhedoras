/** Cemitérios (F185: Nova Prata NP25): regras sem banco — node --test */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../cemiterios');
const HOJE = '2026-12-29', erro = (f, t) => assert.throws(f, e => e.status === 400 && e.message.includes(t), t);

test('cemitério, quadra e jazigo: limpa os dados e recusa com o motivo', () => {
  assert.deepStrictEqual(C.conferirCemiterio({ nome: ' São  João ', tipo: 'municipal', endereco: '', lixo: 1 }), { nome: 'São João', tipo: 'municipal', endereco: null, observacao: null });
  erro(() => C.conferirCemiterio({ nome: 'x', tipo: 'municipal' }), 'nome'); erro(() => C.conferirCemiterio({ nome: 'abc', tipo: 'toString' }), 'municipal ou particular'); erro(() => C.conferirCemiterio(null), 'nome');
  assert.strictEqual(C.conferirQuadra({ nome: ' A ' }).nome, 'A'); erro(() => C.conferirQuadra({ nome: '' }), 'quadra'); erro(() => C.conferirQuadra({ nome: 'x'.repeat(41) }), 'quadra');
  const j = C.conferirJazigo({ numero: ' 12-A ', tipo: 'Gaveta', capacidade: '4', concessao: 'temporaria', concessao_ato: 'Termo 3', concessao_desde: '2020-01-01', concessao_ate: '2030-01-01' });
  assert.deepStrictEqual(j, { numero: '12-A', tipo: 'Gaveta', capacidade: 4, interditado: false, concessao: 'temporaria', concessao_ato: 'Termo 3', concessao_desde: '2020-01-01', concessao_ate: '2030-01-01', observacao: null });
  for (const [b, t] of [[{}, 'número'], [{ capacidade: 0 }, 'capacidade'], [{ capacidade: 1.5 }, 'capacidade'], [{ capacidade: 201 }, 'capacidade'], [{ concessao: 'x' }, 'concessão'], [{ concessao_ato: 'x' }, 'tipo da concessão'], [{ concessao: 'perpetua', concessao_ate: '2030-01-01' }, 'perpétua'], [{ concessao: 'temporaria' }, 'prazo'], [{ concessao: 'temporaria', concessao_desde: '2020-01-02', concessao_ate: '2020-01-01' }, 'prazo'], [{ concessao: 'perpetua', concessao_desde: '2020-02-30' }, 'data']])
    erro(() => C.conferirJazigo(Object.assign(b === null || !Object.keys(b).length ? {} : { numero: '1' }, b)), t);
});
test('sepultamento e saída: as datas têm de fazer sentido', () => {
  const s = C.conferirSepultamento({ nome: 'Fulano de Teste', nascimento: '1940-05-01', falecimento: '2020-05-01', sepultamento: '2020-05-02', lugar: '2', certidao: ' 123 ' }, HOJE);
  assert.deepStrictEqual(s, { nome: 'Fulano de Teste', nascimento: '1940-05-01', falecimento: '2020-05-01', sepultamento: '2020-05-02', lugar: '2', certidao: '123', observacao: null });
  assert.strictEqual(C.conferirSepultamento({ nome: 'Desconhecido', sepultamento: HOJE }, HOJE).falecimento, null);
  for (const [b, t] of [[{ nome: 'x' }, 'nome'], [{ sepultamento: '' }, 'data do sepultamento'], [{ sepultamento: '2026-12-30' }, 'futuro'], [{ falecimento: '2020-05-03' }, 'depois do sepultamento'], [{ falecimento: '2020-04-01', nascimento: '2020-04-02' }, 'depois do falecimento'], [{ nascimento: '2020-05-03', falecimento: '' }, 'depois do sepultamento'], [{ nascimento: 'abc' }, 'nascimento']])
    erro(() => C.conferirSepultamento(Object.assign({ nome: 'Fulano', sepultamento: '2020-05-02' }, b), HOJE), t);
  assert.deepStrictEqual(C.conferirSaida({ data: '2024-01-01', destino: 'ossario', detalhe: 'Ossário geral' }, '2020-05-02', HOJE), { data: '2024-01-01', destino: 'ossario', detalhe: 'Ossário geral', jazigo_id: null });
  assert.strictEqual(C.conferirSaida({ data: '2024-01-01', destino: 'jazigo', jazigo_id: '7' }, '2020-05-02', HOJE).jazigo_id, 7);
  for (const [b, t] of [[{ data: '2020-05-01' }, 'antes do sepultamento'], [{ data: '2027-01-01' }, 'futuro'], [{ data: '' }, 'data'], [{ destino: 'x' }, 'destino'], [{ destino: 'jazigo' }, 'jazigo de destino'], [{ destino: 'traslado' }, 'para onde']]) erro(() => C.conferirSaida(Object.assign({ data: '2024-01-01', destino: 'ossario' }, b), '2020-05-02', HOJE), t);
});
test('situação do jazigo: sai da ocupação e da concessão', () => {
  const s = (j, n) => C.situacaoDe(Object.assign({ interditado: false, capacidade: null, concessao: null, concessao_ate: null }, j), n, HOJE);
  assert.deepStrictEqual(s({}, 0), { situacao: 'vago', vencida: false }); assert.strictEqual(s({}, 3).situacao, 'ocupado'); assert.strictEqual(s({ capacidade: 3 }, 2).situacao, 'ocupado'); assert.strictEqual(s({ capacidade: 3 }, 3).situacao, 'lotado');
  assert.strictEqual(s({ concessao: 'perpetua' }, 0).situacao, 'concedido'); assert.deepStrictEqual(s({ concessao: 'temporaria', concessao_ate: HOJE }, 0), { situacao: 'concedido', vencida: false });
  assert.deepStrictEqual(s({ concessao: 'temporaria', concessao_ate: '2026-12-28' }, 0), { situacao: 'vago', vencida: true }); assert.deepStrictEqual(s({ concessao: 'temporaria', concessao_ate: '2026-12-28' }, 1), { situacao: 'ocupado', vencida: true }); assert.strictEqual(s({ interditado: true }, 1).situacao, 'interditado');
});
test('fileiras de jazigos: retângulos na direção marcada, numerados', () => {
  const p = { colunas: '3', linhas: 2, largura: '1,2', comprimento: 2.5, vao: 0.5, corredor: 1, prefixo: 'A-', primeiro: 9, lado: 'direita' };
  const g = C.conferirGrade(p); assert.deepStrictEqual(g, { colunas: 3, linhas: 2, largura: 1.2, comprimento: 2.5, vao: 0.5, corredor: 1, prefixo: 'A-', primeiro: 9, lado: 'direita' });
  const l = C.fileiras(g, [100, 200], [110, 200]); assert.deepStrictEqual(l.map(x => x.numero), ['A-9', 'A-10', 'A-11', 'A-12', 'A-13', 'A-14']);
  const r = a => a.map(p => p.map(v => Math.round(v * 1000) / 1000)); assert.deepStrictEqual(r(l[0].anel), [[100, 200], [101.2, 200], [101.2, 197.5], [100, 197.5], [100, 200]]); assert.deepStrictEqual(r(l[1].anel)[0], [101.7, 200]); assert.deepStrictEqual(r(l[3].anel)[0], [100, 196.5]);
  assert.deepStrictEqual(r(C.fileiras(Object.assign({}, g, { lado: 'esquerda' }), [100, 200], [110, 200])[0].anel)[2], [101.2, 202.5]); assert.deepStrictEqual(r(C.fileiras(g, [0, 0], [0, 5])[0].anel)[1], [0, 1.2]);
  erro(() => C.fileiras(g, [1, 1], [1, 1]), 'direção');
  for (const [b, t] of [[{ colunas: 0 }, 'por fileira'], [{ linhas: 'x' }, 'fileiras'], [{ colunas: 100, linhas: 6 }, '500'], [{ largura: 0.1 }, 'largura'], [{ comprimento: 21 }, 'comprimento'], [{ vao: -1 }, 'vão'], [{ corredor: 51 }, 'corredor'], [{ primeiro: -1 }, 'primeiro'], [{ prefixo: 'x'.repeat(21) }, 'prefixo'], [{ lado: 'x' }, 'lado']]) erro(() => C.conferirGrade(Object.assign({}, p, b)), t);
});
test('geometria: só os tipos aceitos em cada caso', () => {
  assert.strictEqual(C.geoDe({ type: 'Point', coordinates: [-51, -29] }, true), '{"type":"Point","coordinates":[-51,-29]}'); erro(() => C.geoDe({ type: 'Point', coordinates: [-51, -29] }, false), 'contorno'); erro(() => C.geoDe({ type: 'LineString', coordinates: [[0, 0], [1, 1]] }, true), 'mapa'); erro(() => C.geoDe(null, true), 'mapa'); erro(() => C.geoDe({ type: 'Point', coordinates: ['a', 1] }, true), 'coordenadas');
});

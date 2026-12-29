const test = require('node:test');
const assert = require('node:assert');
const M = require('../manutencao');

const HOJE = '2026-12-29', erro = (f, t, st = 400) => assert.throws(f, e => (e.status === st && e.message.includes(t)) || assert.fail(e.status + ' ' + e.message));
const A = M.MODULOS.arborizacao, I = M.MODULOS.iluminacao;

test('módulos: cada um com os campos, os chamados e a permissão; o que não existe é recusado', () => {
  assert.deepStrictEqual(Object.keys(A.chamados), ['poda', 'corte', 'manejo', 'plantio']); assert.deepStrictEqual(Object.keys(I.chamados), ['reparo', 'instalacao', 'substituicao', 'retirada']);
  assert.deepStrictEqual([A.recurso, I.recurso, !!A.estoque, I.estoque], ['arborizacao_gravar', 'iluminacao_gravar', false, true]);
  assert.strictEqual(M.moduloDe('iluminacao'), I); for (const x of ['x', 'constructor', '', null]) erro(() => M.moduloDe(x), 'módulo', 404);
});

test('item: campos do módulo, com número, lista, data e texto conferidos', () => {
  const b = M.conferirItem(A, { codigo: ' A-1 ', endereco: '', dados: { especie_popular: '  Ipê  amarelo', altura_m: '8,5', dap_cm: 30, estado: 'Bom', plantada_em: '2001-05-06', copa_m: '' } }, HOJE);
  assert.deepStrictEqual(b, { codigo: 'A-1', endereco: null, observacao: null, dados: { especie_popular: 'Ipê amarelo', altura_m: 8.5, dap_cm: 30, estado: 'Bom', plantada_em: '2001-05-06' } });
  for (const [d, m] of [[{}, 'Espécie'], [{ especie_popular: 'Ipê', altura_m: 'x' }, 'Altura'], [{ especie_popular: 'Ipê', altura_m: '-1' }, 'Altura'], [{ especie_popular: 'Ipê', altura_m: 101 }, 'Altura'], [{ especie_popular: 'Ipê', estado: 'Ótimo' }, 'Estado'], [{ especie_popular: 'Ipê', plantada_em: '2027-01-01' }, 'futuro'], [{ especie_popular: 'Ipê', plantada_em: '2026-02-30' }, 'Plantada'], [{ especie_popular: 'I'.repeat(121) }, 'Espécie'], [{ especie_popular: 'Ipê', lampada: 'LED' }, 'desconhecido']])
    erro(() => M.conferirItem(A, { dados: d }, HOJE), m);
  assert.deepStrictEqual(M.conferirItem(I, { dados: { luminarias: '2', potencia_w: 150 } }, HOJE).dados, { potencia_w: 150, luminarias: 2 }); erro(() => M.conferirItem(I, { dados: { luminarias: '1,5' } }, HOJE), 'Luminárias');
  erro(() => M.conferirItem(I, { codigo: 'x'.repeat(41) }, HOJE), 'código'); assert.deepStrictEqual(M.conferirItem(I, null, HOJE).dados, {});
});

test('chamado: tipo, item ou ponto, prioridade; plantio pede a espécie e não pede árvore', () => {
  assert.deepStrictEqual(M.conferirChamado(A, { tipo: 'poda', item_id: '7', descricao: ' galho  baixo ' }), { tipo: 'poda', item_id: 7, ponto: null, descricao: 'galho baixo', prioridade: 'normal', solicitante: null, contato: null, especie: null });
  assert.deepStrictEqual(M.conferirChamado(A, { tipo: 'plantio', lon: -51.3, lat: -29.2, especie: 'Ipê', prioridade: 'alta', solicitante: 'Fulano', contato: '54 9' }), { tipo: 'plantio', item_id: null, ponto: [-51.3, -29.2], descricao: null, prioridade: 'alta', solicitante: 'Fulano', contato: '54 9', especie: 'Ipê' });
  assert.deepStrictEqual(M.conferirChamado(I, { tipo: 'instalacao', lon: -51.3, lat: -29.2 }).ponto, [-51.3, -29.2]);
  for (const [m, b, t] of [[A, null, 'tipo'], [A, { tipo: 'reparo', item_id: 1 }, 'tipo'], [A, { tipo: 'poda' }, 'Escolha'], [A, { tipo: 'poda', lon: -51, lat: -29 }, 'Escolha'], [A, { tipo: 'poda', item_id: 'x' }, 'Escolha'], [A, { tipo: 'plantio', lon: -51, lat: -29 }, 'espécie'], [A, { tipo: 'plantio', especie: 'Ipê' }, 'mapa'], [A, { tipo: 'plantio', especie: 'Ipê', item_id: 3 }, 'mapa'], [I, { tipo: 'instalacao', lon: 10, lat: 50 }, 'Brasil'], [A, { tipo: 'poda', item_id: 1, prioridade: 'x' }, 'prioridade'], [A, { tipo: 'poda', item_id: 1, descricao: 'x'.repeat(1001) }, 'descrição']]) erro(() => M.conferirChamado(m, b), t);
});

test('ordem: chamados sem repetição e previsão que não é passada', () => {
  assert.deepStrictEqual(M.conferirOrdem({ chamados: [3, '4'], equipe: ' Equipe 1 ', prevista_para: HOJE }, HOJE), { chamados: [3, 4], equipe: 'Equipe 1', prevista_para: HOJE, observacao: null });
  for (const [b, t] of [[null, 'chamado'], [{ chamados: [] }, 'chamado'], [{ chamados: [1, 1] }, 'repetido'], [{ chamados: ['x'] }, 'chamado'], [{ chamados: Array.from({ length: 101 }, (_, i) => i + 1) }, '100'], [{ chamados: [1], prevista_para: '2026-12-28' }, 'previsão'], [{ chamados: [1], prevista_para: 'x' }, 'previsão']]) erro(() => M.conferirOrdem(b, HOJE), t);
});

test('conclusão: um resultado para cada chamado da ordem; o não feito diz por quê', () => {
  const c = (r, mat, mod = I) => M.conferirConclusao(mod, { data: HOJE, resultados: r, materiais: mat }, [1, 2], '2026-12-01', HOJE), ok = [{ chamado_id: 1, feito: true }, { chamado_id: 2, feito: false, nota: ' choveu ' }];
  assert.deepStrictEqual(c(ok, [{ id: 5, quantidade: '2' }]), { data: HOJE, resultados: [{ id: 1, feito: true, nota: null }, { id: 2, feito: false, nota: 'choveu' }], materiais: [{ id: 5, quantidade: 2 }] });
  assert.deepStrictEqual(c(ok).materiais, []);
  for (const [r, m, t] of [[[ok[0]], null, 'resultado de cada'], [[ok[0], ok[0]], null, 'resultado de cada'], [[ok[0], { chamado_id: 3, feito: true }], null, 'resultado de cada'], [[ok[0], { chamado_id: 2, feito: false }], null, 'por que'], [[ok[0], { chamado_id: 2 }], null, 'resultado de cada'], [ok, [{ id: 5, quantidade: 0 }], 'quantidade'], [ok, [{ id: 5, quantidade: 1 }, { id: 5, quantidade: 2 }], 'repetido'], [ok, [{ quantidade: 1 }], 'material']]) erro(() => c(r, m), t);
  erro(() => c(ok, [{ id: 5, quantidade: 1 }], A), 'estoque');
  for (const d of ['2026-12-30', '2026-11-30', 'x']) erro(() => M.conferirConclusao(I, { data: d, resultados: ok }, [1, 2], '2026-12-01', HOJE), 'data');
});

test('estoque: material e movimento', () => {
  assert.deepStrictEqual(M.conferirMaterial({ nome: ' Lâmpada ', unidade: 'un', minimo: '5' }), { nome: 'Lâmpada', unidade: 'un', minimo: 5 }); assert.strictEqual(M.conferirMaterial({ nome: 'Fio', unidade: 'm' }).minimo, 0);
  for (const [b, t] of [[null, 'nome'], [{ nome: 'x', unidade: 'un' }, 'nome'], [{ nome: 'Fio' }, 'unidade'], [{ nome: 'Fio', unidade: 'm', minimo: -1 }, 'mínimo']]) erro(() => M.conferirMaterial(b), t);
  assert.deepStrictEqual(M.conferirMovimento({ tipo: 'entrada', quantidade: '10', nota: 'NF 5' }), { tipo: 'entrada', delta: 10, nota: 'NF 5' }); assert.strictEqual(M.conferirMovimento({ tipo: 'saida', quantidade: 2.5, nota: 'perda' }).delta, -2.5);
  for (const [b, t] of [[null, 'entrada ou saída'], [{ tipo: 'x', quantidade: 1, nota: 'abc' }, 'entrada ou saída'], [{ tipo: 'entrada', quantidade: 0, nota: 'abc' }, 'quantidade'], [{ tipo: 'entrada', quantidade: -1, nota: 'abc' }, 'quantidade'], [{ tipo: 'entrada', quantidade: 1 }, 'motivo']]) erro(() => M.conferirMovimento(b), t);
});

test('o que o serviço feito muda no item', () => {
  assert.deepStrictEqual([M.efeito(A, 'corte'), M.efeito(A, 'poda'), M.efeito(A, 'plantio'), M.efeito(I, 'retirada'), M.efeito(I, 'reparo'), M.efeito(I, 'instalacao')], ['retira', null, 'cria', 'retira', null, null]);
});

/** Social e habitacional (F184: Nova Prata NP23): regras sem banco — node --test */
const test = require('node:test');
const assert = require('node:assert');
const H = require('../habitacao');
const HOJE = '2026-12-29', erro = (f, t) => assert.throws(f, e => e.status === 400 && e.message.includes(t), t);
const DEF = () => ({ criterios: [{ texto: 'Renda por pessoa', opcoes: [{ texto: 'Alta', pontos: 0 }, { texto: 'Baixa', pontos: '30' }] }, { texto: 'Moradia em área de risco', opcoes: [{ texto: 'Não', pontos: 0 }, { texto: 'Em parte', pontos: '2,5' }, { texto: 'Sim', pontos: 10 }] }],
  faixas: [{ nome: 'Alta', de: 50, cor: '#AA0000' }, { nome: 'Baixa', de: 0, cor: '#00aa00' }] });

test('critérios: do município, sem nenhum pronto; limpa, ordena as faixas e recusa com o motivo', () => {
  const d = H.conferirCriterios(DEF());
  assert.deepStrictEqual(d.criterios[1], { texto: 'Moradia em área de risco', opcoes: [{ texto: 'Não', pontos: 0 }, { texto: 'Em parte', pontos: 2.5 }, { texto: 'Sim', pontos: 10 }] }); assert.deepStrictEqual(d.faixas, [{ nome: 'Baixa', de: 0, cor: '#00aa00' }, { nome: 'Alta', de: 50, cor: '#aa0000' }]);
  const m = f => { const x = DEF(); f(x); return () => H.conferirCriterios(x); };
  for (const [f, t] of [[x => { x.criterios = []; }, 'pelo menos um critério'], [x => { x.criterios = Array(41).fill(x.criterios[0]); }, '40'], [x => { x.criterios[0].texto = ''; }, 'critério 1'], [x => { x.criterios[1].texto = 'renda por PESSOA'; }, 'repetido'], [x => { x.criterios[0].opcoes.pop(); }, 'duas respostas'], [x => { x.criterios[0].opcoes[1].texto = 'alta'; }, 'repetida'], [x => { x.criterios[0].opcoes[1].texto = ''; }, 'resposta 2'],
    [x => { x.criterios[0].opcoes[1].pontos = -1; }, 'pontos'], [x => { x.criterios[0].opcoes[1].pontos = ''; }, 'pontos'], [x => { x.criterios[0].opcoes[1].pontos = 0; }, 'nenhum ponto'], [x => { x.faixas = []; }, 'faixa'], [x => { x.faixas[0].nome = ' '; }, 'dê um nome'], [x => { x.faixas.pop(); }, 'começa em 0'], [x => { x.faixas[0].de = 0; }, 'mesmo valor'], [x => { x.faixas[0].nome = 'baixa'; }, 'mesmo nome'], [x => { x.faixas[0].de = 101; }, 'de 0 a 100'], [x => { x.faixas[0].cor = 'red'; }, 'cor']]) erro(m(f), t);
  erro(() => H.conferirCriterios(null), 'critério');
});
test('índice: a parte dos pontos possíveis, de 0 a 100, e a faixa em que cai', () => {
  const d = H.conferirCriterios(DEF()); assert.deepStrictEqual(H.indice(d, [0, 0]), { indice: 0, faixa: 'Baixa', pontos: 0, maximo: 40 }); assert.deepStrictEqual(H.indice(d, [1, 2]), { indice: 100, faixa: 'Alta', pontos: 40, maximo: 40 });
  assert.deepStrictEqual(H.indice(d, [0, 1]), { indice: 6.3, faixa: 'Baixa', pontos: 2.5, maximo: 40 }); d.faixas[1].de = 6.3; assert.strictEqual(H.indice(d, [0, 1]).faixa, 'Alta'); d.faixas[1].de = 6.4; assert.strictEqual(H.indice(d, [0, 1]).faixa, 'Baixa');
  for (const r of [[0], [0, 3], [0, -1], [0, 1.5], [0, '1'], [0, null], null, [0, 0, 0]]) erro(() => H.indice(d, r), 'todos os critérios');
});
test('programa, membro, família e ocorrência', () => {
  assert.deepStrictEqual(H.conferirPrograma({ nome: ' Casa  Boa ', descricao: '', encerrado: true }), { nome: 'Casa Boa', descricao: null, encerrado: true }); erro(() => H.conferirPrograma({ nome: 'x' }), 'nome do programa');
  assert.deepStrictEqual(H.conferirMembro({ nome: 'Fulana de Teste', parentesco: 'Filha', nascimento: '2015-02-03' }, HOJE), { nome: 'Fulana de Teste', parentesco: 'Filha', nascimento: '2015-02-03' }); assert.strictEqual(H.conferirMembro({ nome: 'Fulana', parentesco: 'Filha' }, HOJE).nascimento, null);
  for (const [b, t] of [[{ nome: 'x' }, 'nome'], [{ parentesco: '' }, 'parentesco'], [{ nascimento: '2027-01-01' }, 'futuro'], [{ nascimento: 'abc' }, 'nascimento']]) erro(() => H.conferirMembro(Object.assign({ nome: 'Fulana', parentesco: 'Filha' }, b), HOJE), t);
  assert.deepStrictEqual(H.conferirFamilia({ endereco: ' Rua A ', observacao: '' }), { endereco: 'Rua A', observacao: null }); erro(() => H.conferirFamilia({ endereco: 'x'.repeat(201) }), 'endereço');
  assert.deepStrictEqual(H.conferirOcorrencia({ data: HOJE, tipo: 'Visita', descricao: 'ok' }, HOJE), { data: HOJE, tipo: 'Visita', descricao: 'ok' }); for (const [b, t] of [[{ data: '' }, 'data'], [{ data: '2026-12-30' }, 'futuro'], [{ tipo: '' }, 'tipo'], [{ descricao: 'x'.repeat(2001) }, 'descrição']]) erro(() => H.conferirOcorrencia(Object.assign({ data: HOJE, tipo: 'Visita' }, b), HOJE), t);
});
test('situação da inscrição: só os passos que existem, com data e, quando precisa, motivo e contrato', () => {
  const i = { situacao: 'candidato', desde: '2025-01-10' }, m = (b, x) => H.conferirMudanca(Object.assign({}, i, x), Object.assign({ situacao: 'selecionado', data: '2025-02-01' }, b), HOJE);
  assert.deepStrictEqual(m({}), { situacao: 'selecionado', data: '2025-02-01', motivo: null }); assert.strictEqual(m({ situacao: 'mutuario' }).situacao, 'mutuario'); assert.strictEqual(m({ situacao: 'quitado' }, { situacao: 'mutuario' }).situacao, 'quitado');
  for (const [b, x, t] of [[{ situacao: 'quitado' }, {}, 'não passa'], [{ situacao: 'candidato' }, {}, 'não passa'], [{ situacao: 'toString' }, {}, 'situação'], [{ situacao: 'desistente' }, {}, 'motivo'], [{ situacao: 'candidato' }, { situacao: 'desistente' }, 'motivo'], [{ situacao: 'rescindido' }, { situacao: 'mutuario' }, 'motivo'], [{ situacao: 'mutuario' }, { situacao: 'rescindido' }, 'motivo'], [{ situacao: 'candidato' }, { situacao: 'selecionado' }, 'motivo'], [{ data: '' }, {}, 'data'], [{ data: '2025-01-09' }, {}, 'antes'], [{ data: '2026-12-30' }, {}, 'futuro']]) erro(() => m(b, x), t);
  assert.strictEqual(m({ situacao: 'candidato', motivo: 'reaberta a pedido' }, { situacao: 'desistente' }).motivo, 'reaberta a pedido');
  assert.deepStrictEqual(H.conferirContrato({ contrato: ' 12/25 ', contrato_data: '2025-02-01', valor: '80.000,50', prazo_meses: '120', unidade: 'Ap 3' }, HOJE), { contrato: '12/25', contrato_data: '2025-02-01', valor: 80000.5, prazo_meses: 120, unidade: 'Ap 3' });
  assert.deepStrictEqual(H.conferirContrato({}, HOJE), { contrato: null, contrato_data: null, valor: null, prazo_meses: null, unidade: null }); for (const [b, t] of [[{ valor: '-1' }, 'valor'], [{ valor: 'abc' }, 'valor'], [{ prazo_meses: 0 }, 'prazo'], [{ prazo_meses: 1.5 }, 'prazo'], [{ prazo_meses: 601 }, 'prazo'], [{ contrato_data: '2027-01-01' }, 'futuro']]) erro(() => H.conferirContrato(b, HOJE), t);
});

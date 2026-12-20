// Testes das regras das solicitações do processo digital (server/solicitacao.js) — node --test
const test = require('node:test');
const assert = require('node:assert');
const S = require('../solicitacao');
const P = require('../processo');

/* início → Análise (temporizador de 2 dias → Vistoria) → Parecer (decisão: favorável → Deferido, desfavorável → Vistoria);
   Vistoria → Indeferido; Vistoria → Análise */
const NOS = [{ id: 'Inicio', tipo: 'inicio' }, { id: 'Analise', tipo: 'tarefa', nome: 'Análise', bpmn: 'bpmn:UserTask' }, { id: 'Vistoria', tipo: 'tarefa', nome: 'Vistoria', bpmn: 'bpmn:UserTask' },
  { id: 'Prazo', tipo: 'temporizador', anexo_a: 'Analise', duracao: 'P2DT3H' }, { id: 'Parecer', tipo: 'decisao', nome: 'Parecer' },
  { id: 'Deferido', tipo: 'fim', nome: 'Deferido' }, { id: 'Indeferido', tipo: 'fim', nome: 'Indeferido' }, { id: 'Nota', tipo: 'outro' }];
const LIG = [{ id: 'L1', de: 'Inicio', para: 'Analise' }, { id: 'L2', de: 'Analise', para: 'Parecer' }, { id: 'L3', de: 'Parecer', para: 'Deferido', nome: 'favorável' },
  { id: 'L4', de: 'Parecer', para: 'Vistoria', nome: 'desfavorável' }, { id: 'L5', de: 'Prazo', para: 'Vistoria' }, { id: 'L6', de: 'Vistoria', para: 'Indeferido', nome: 'confirma' },
  { id: 'L7', de: 'Vistoria', para: 'Analise', nome: 'refazer' }, { id: 'L8', de: 'Vistoria', para: 'Nota' }];
const M = { nos: NOS, ligacoes: LIG };
const PROPS = { Analise: { cor: '#257de0', equipe_id: 4 }, Vistoria: { equipe_id: '7' }, Deferido: { resultado: 'deferido' }, Indeferido: { resultado: 'indeferido' } };

test('caminho: primeira tarefa, opções (decisão aberta nas saídas) e entrada nas etapas', () => {
  assert.strictEqual(S.etapaInicial(M), 'Analise');
  assert.strictEqual(S.etapaInicial({ nos: NOS, ligacoes: LIG.map(l => l.id === 'L1' ? Object.assign({}, l, { para: 'Parecer' }) : l) }), null);
  assert.deepStrictEqual(S.opcoes(M, 'Analise'), [
    { id: 'L2>L3', rotulo: 'favorável → Deferido', destino: 'Deferido', tipo: 'fim', nome: 'Deferido' },
    { id: 'L2>L4', rotulo: 'desfavorável → Vistoria', destino: 'Vistoria', tipo: 'tarefa', nome: 'Vistoria' }]);
  assert.deepStrictEqual(S.opcoes(M, 'Vistoria').map(o => o.id), ['L6', 'L7']);   // o elemento que o SGA não usa fica de fora
  const e = S.entrar(M, PROPS, 'Analise', '2026-12-20T10:00:00Z');
  assert.deepStrictEqual(e, { situacao: 'andamento', etapa_id: 'Analise', equipe_id: 4, analista_email: null, prazo_em: '2026-12-22T13:00:00.000Z', prazo_destino: 'Vistoria', resultado: null });
  assert.deepStrictEqual(S.entrar(M, PROPS, 'Vistoria', '2026-12-20T10:00:00Z'), { situacao: 'andamento', etapa_id: 'Vistoria', equipe_id: 7, analista_email: null, prazo_em: null, prazo_destino: null, resultado: null });
  assert.deepStrictEqual(S.entrar(M, PROPS, 'Indeferido'), { situacao: 'encerrada', etapa_id: 'Indeferido', equipe_id: null, analista_email: null, prazo_em: null, prazo_destino: null, resultado: 'indeferido' });
  assert.throws(() => S.entrar(M, PROPS, 'Parecer'), /destino inválido/);
  assert.throws(() => S.entrar(M, { Deferido: {} }, 'Deferido'), /não diz se é deferido ou indeferido/);
  assert.deepStrictEqual(S.fases(M, PROPS).map(f => [f.id, f.cor, f.resultado]), [['Analise', '#257de0', null], ['Vistoria', null, null], ['Deferido', null, 'deferido'], ['Indeferido', null, 'indeferido']]);
});

test('quem pode: abrir, ver, atuar na etapa, preencher e ver respostas', () => {
  const adm = { admin: true, email: 'a@x.br', equipes: [] }, tec = { tecnico: true, email: 't@x.br', equipes: [] }, eq4 = { email: 'e4@x.br', equipes: [4] }, comum = { email: 'c@x.br', equipes: [] };
  assert.deepStrictEqual([adm, tec, eq4, comum].map(q => S.podeAbrir(['tecnico'], q)), [true, true, false, false]);
  assert.deepStrictEqual([adm, tec, eq4, comum].map(q => S.podeAbrir(['usuario'], q)), [true, true, true, true]);
  assert.strictEqual(S.podeAbrir(['cidadao'], comum), false);
  const sol = { situacao: 'andamento', equipe_id: 4, aberta_por_email: 'C@x.br' };
  assert.deepStrictEqual([adm, tec, eq4, comum].map(q => S.atuaNaEtapa(sol, q)), [true, false, true, false]);
  assert.deepStrictEqual([adm, tec, eq4, comum].map(q => S.atuaNaEtapa(Object.assign({}, sol, { equipe_id: null }), q)), [true, true, false, false]);
  assert.strictEqual(S.atuaNaEtapa(Object.assign({}, sol, { situacao: 'encerrada' }), eq4), false);
  assert.deepStrictEqual([adm, tec, eq4, comum, { email: 'v@x.br', equipes: [] }].map(q => S.podeVer(sol, q, ['V@x.br'])), [true, true, true, true, true]);
  assert.strictEqual(S.podeVer(sol, { email: 'outro@x.br', equipes: [] }, ['v@x.br']), false);
  assert.deepStrictEqual([adm, tec, eq4, comum, { email: 'z@x.br', equipes: [] }].map(q => S.vePessoais(sol, q)), [true, true, false, true, false]);
  const perm = { ver: ['perfil:tecnico', 'equipe:9'], preencher: ['equipe:4'] };
  assert.deepStrictEqual([adm, tec, eq4, comum].map(q => S.podePreencher(perm, q)), [true, false, true, false]);
  assert.deepStrictEqual([adm, tec, eq4, comum].map(q => S.podeVerRespostas(perm, q)), [true, true, true, false]);
  assert.strictEqual(S.podePreencher({ ver: [], preencher: [] }, comum), true);
  assert.strictEqual(S.podePreencher({ preencher: ['perfil:usuario'] }, comum), true);
  assert.strictEqual(S.podePreencher({ preencher: ['perfil:cidadao'] }, comum), false);
});

test('requerente, pesquisa por qualquer campo, máscara e código', () => {
  assert.deepStrictEqual(S.conferirRequerente({ nome: '  Ana  Souza ', cpf: '52998224725', telefone: '51999991234', email: 'Ana@X.br' }),
    { nome: 'Ana Souza', cpf: '529.982.247-25', telefone: '(51) 99999-1234', email: 'ana@x.br' });
  assert.throws(() => S.conferirRequerente({ nome: '' }), /nome do requerente/);
  assert.throws(() => S.conferirRequerente({ nome: 'A', cpf: '111' }), /CPF do requerente inválido/);
  assert.throws(() => S.conferirRequerente({ nome: 'A', telefone: '123' }), /telefone do requerente inválido/);
  assert.throws(() => S.conferirRequerente({ nome: 'A', email: 'x@' }), /e-mail do requerente inválido/);
  const campos = [{ chave: 'cpf', tipo: 'texto', mascara: 'cpf' }, { chave: 'obs', tipo: 'texto' }, { chave: 'servicos', tipo: 'multipla' }, { chave: 'doc', tipo: 'arquivo' },
    { chave: 'local', tipo: 'mapa' }, { chave: 'imovel', tipo: 'imovel' }, { chave: 'g1.rua', tipo: 'texto' }];
  const v = { cpf: '529.982.247-25', obs: 'galho caído', servicos: ['Poda', 'Remoção'], doc: { arquivo_id: 3, nome: 'planta.pdf' }, local: { lon: -51.3, lat: -29.2 }, imovel: { lote_id: 8 }, 'g1.rua': 'Rua A' };
  assert.deepStrictEqual(S.textosBusca(campos, v, { imovel: '502800002000' }), { busca: 'galho caído | Poda Remoção | planta.pdf | 502800002000 | Rua A', busca_pessoal: '529.982.247-25 | 52998224725' });
  assert.deepStrictEqual(S.mascarar(campos, v).cpf, '•••'); assert.strictEqual(S.mascarar(campos, v).obs, 'galho caído'); assert.strictEqual(v.cpf, '529.982.247-25');
  assert.deepStrictEqual(S.pontoDe(campos, v), { lon: -51.3, lat: -29.2 }); assert.strictEqual(S.pontoDe(campos, {}), null);
  assert.strictEqual(S.codigo('2026-12-20T10:00:00Z', 12), '2026-000012');
  assert.deepStrictEqual(['2026-000012', '12', ' 000012 ', 'abc', '2026-'].map(S.idDoCodigo), [12, 12, 12, null, null]);
  assert.strictEqual(P.cpfValido('529.982.247-25'), true);
});

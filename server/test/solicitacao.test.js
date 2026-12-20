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

test('etapa 3: cidadão, parecer, chave do aplicativo', () => {
  const cid = { cidadao: true };
  assert.strictEqual(S.podeAbrir(['cidadao'], cid), true); assert.strictEqual(S.podeAbrir(['usuario', 'tecnico'], cid), false);
  assert.strictEqual(S.podePreencher({ preencher: ['perfil:cidadao'] }, cid), true); assert.strictEqual(S.podePreencher({ preencher: ['perfil:usuario'] }, cid), false);
  assert.strictEqual(S.podePreencher({ preencher: [] }, cid), true);
  const sol = { situacao: 'andamento' };
  assert.strictEqual(S.podeCorrigir(sol, { situacao: 'reprovado' }), true);
  assert.deepStrictEqual([{ situacao: 'aprovado' }, { situacao: 'corrigido' }, null].map(p => S.podeCorrigir(sol, p)), [false, false, false]);
  assert.strictEqual(S.podeCorrigir({ situacao: 'encerrada' }, { situacao: 'reprovado' }), false);
  assert.deepStrictEqual(S.ultimoParecer([{ situacao: 'reprovado' }, { situacao: 'corrigido' }]), { situacao: 'corrigido' }); assert.strictEqual(S.ultimoParecer([]), null);
  const vistas = new Set(); for (let i = 0; i < 200; i++) { const c = S.novaChave(); assert.match(c, /^[A-HJKMNP-Z2-9]{10}$/); vistas.add(c); } assert.strictEqual(vistas.size, 200);
  const c = S.novaChave(), h = S.resumoChave(c);
  assert.match(h, /^[0-9a-f]{64}$/); assert.strictEqual(S.chaveConfere(c, h), true);
  assert.strictEqual(S.chaveConfere(c.toLowerCase().slice(0, 5) + '-' + c.toLowerCase().slice(5), h), true);   // digitada em minúsculas, com traço
  assert.strictEqual(S.chaveConfere(c.slice(0, 9) + (c[9] === 'A' ? 'B' : 'A'), h), false);
  assert.strictEqual(S.chaveConfere(c, 'zz'), false); assert.strictEqual(S.chaveConfere('', h), false);
  assert.strictEqual(S.chaveConfere('ABC', S.resumoChave('ABC')), false);   // só chave de 10 caracteres
});

test('etapa 3: tempo nas etapas, entre etapas, estatísticas e contagem das opções', () => {
  const ev = [{ tipo: 'abertura', para_etapa: 'Analise', em: '2026-12-01T08:00:00Z' }, { tipo: 'envio', para_etapa: 'Analise', em: '2026-12-01T10:00:00Z' },
    { tipo: 'assumiu', para_etapa: 'Analise', em: '2026-12-01T11:00:00Z' }, { tipo: 'tramitacao', de_etapa: 'Analise', para_etapa: 'Vistoria', em: '2026-12-02T10:00:00Z' },
    { tipo: 'temporizador', de_etapa: 'Vistoria', para_etapa: 'Analise', em: '2026-12-02T16:30:00Z' }, { tipo: 'encerramento', de_etapa: 'Analise', para_etapa: 'Deferido', em: '2026-12-03T16:30:00Z' }];
  assert.deepStrictEqual(S.permanencias(ev).map(p => [p.etapa, p.horas]), [['Analise', 24], ['Vistoria', 6.5], ['Analise', 24]]);
  // reaberta à mão depois do encerramento: o tempo parado no encerramento não conta
  const ev2 = ev.concat([{ tipo: 'fase_manual', de_etapa: 'Deferido', para_etapa: 'Analise', em: '2026-12-05T16:30:00Z' }, { tipo: 'tramitacao', de_etapa: 'Analise', para_etapa: 'Vistoria', em: '2026-12-05T18:30:00Z' }]);
  assert.deepStrictEqual(S.permanencias(ev2).map(p => [p.etapa, p.horas]), [['Analise', 24], ['Vistoria', 6.5], ['Analise', 24], ['Analise', 2]]);
  assert.deepStrictEqual(S.entreEtapas(ev, 'Analise', 'Deferido'), { de: '2026-12-01T10:00:00.000Z', ate: '2026-12-03T16:30:00.000Z', horas: 54.5 });
  assert.deepStrictEqual(S.entreEtapas(ev, 'Vistoria', 'Deferido').horas, 30.5);
  assert.deepStrictEqual(S.entreEtapas(ev, 'Deferido', 'Analise'), { de: '2026-12-03T16:30:00.000Z', ate: null, horas: null });
  assert.strictEqual(S.entreEtapas(ev, 'Nunca', 'Analise'), null);
  assert.deepStrictEqual(S.estat([24, 6.5, 24, 1]), { n: 4, media: 13.88, mediana: 15.25, min: 1, max: 24 });
  assert.deepStrictEqual(S.estat([]), { n: 0, media: null, mediana: null, min: null, max: null });
  const campos = [{ chave: 'servico', rotulo: 'Serviço', tipo: 'unica', opcoes: ['Poda', 'Remoção'] }, { chave: 'itens', rotulo: 'Itens', tipo: 'multipla', opcoes: ['A', 'B'] }, { chave: 'obs', tipo: 'texto' }];
  assert.deepStrictEqual(S.contarOpcoes(campos, [{ servico: 'Poda', itens: ['A', 'B'] }, { servico: 'Poda' }, { servico: 'Remoção', itens: [] }, { servico: 'Outra' }, null]), [
    { chave: 'servico', rotulo: 'Serviço', tipo: 'unica', respostas: 4, contagem: [{ opcao: 'Poda', n: 2 }, { opcao: 'Remoção', n: 1 }] },
    { chave: 'itens', rotulo: 'Itens', tipo: 'multipla', respostas: 1, contagem: [{ opcao: 'A', n: 1 }, { opcao: 'B', n: 1 }] }]);
});

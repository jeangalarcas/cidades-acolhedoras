// Processo digital e fluxos, etapa 1 (server/processo.js): durações, equipes, categorias, formulários, respostas e modelo do fluxo
const test = require('node:test');
const assert = require('node:assert');
const P = require('../processo');

const e400 = (fn, re) => assert.throws(fn, x => x.status === 400 && re.test(x.message), 'esperava erro 400 ' + re);

test('duração: meses, dias, horas e minutos ↔ ISO 8601; soma no calendário', () => {
  assert.strictEqual(P.paraIso({ meses: 1, dias: 2, horas: 3, minutos: 4 }), 'P1M2DT3H4M');
  assert.strictEqual(P.paraIso({ dias: 5 }), 'P5D'); assert.strictEqual(P.paraIso({ minutos: 30 }), 'PT30M'); assert.strictEqual(P.paraIso({ meses: 0 }), null);
  assert.deepStrictEqual(P.deIso('P1M2DT3H4M'), { meses: 1, dias: 2, horas: 3, minutos: 4 }); assert.deepStrictEqual(P.deIso('PT2H'), { meses: 0, dias: 0, horas: 2, minutos: 0 });
  for (const ruim of ['P', 'PT', 'P1Y', 'P1W', 'PT10S', 'P-1D', 'abc', '', null]) assert.strictEqual(P.deIso(ruim), null, String(ruim));
  e400(() => P.duracao({ dias: -1 }), /duração inválida/); e400(() => P.duracao({ horas: 1.5 }), /duração inválida/);
  assert.strictEqual(P.somar('2026-01-31T10:00:00Z', { meses: 1 }).toISOString(), '2026-02-28T10:00:00.000Z');
  assert.strictEqual(P.somar('2026-12-20T23:50:00Z', { dias: 1, horas: 1, minutos: 15 }).toISOString(), '2026-12-22T01:05:00.000Z');
  assert.strictEqual(P.emMinutos({ dias: 1, horas: 2 }), 26 * 60);
});

test('equipes, categorias e ícone', () => {
  assert.deepStrictEqual(P.conferirEquipe({ nome: ' Fiscais ', membros: 'A@x.gov.br; b@x.gov.br, a@x.gov.br' }), { nome: 'Fiscais', descricao: null, membros: ['a@x.gov.br', 'b@x.gov.br'] });
  e400(() => P.conferirEquipe({ nome: '' }), /nome da equipe/); e400(() => P.conferirEquipe({ nome: 'X', membros: ['sem-arroba'] }), /e-mail inválido/);
  assert.deepStrictEqual(P.conferirCategoria({ nome: 'Obras', cor: '#aa0011', pai_id: '3', privada: 'true' }), { nome: 'Obras', cor: '#aa0011', pai_id: 3, privada: true, ordem: 0 });
  e400(() => P.conferirCategoria({ nome: 'X', cor: 'vermelho' }), /cor inválida/); e400(() => P.conferirCategoria({ nome: 'X', pai_id: 'a' }), /principal inválida/);
  assert.strictEqual(P.tipoIcone(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png');
  assert.strictEqual(P.tipoIcone(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), 'image/jpeg');
  assert.strictEqual(P.tipoIcone(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null); assert.strictEqual(P.tipoIcone(Buffer.from('GIF89a..')), null);
});

const CAMPOS = [{ rotulo: 'CPF do requerente', tipo: 'texto', mascara: 'cpf', obrigatorio: true }, { rotulo: 'Telefone', tipo: 'texto', mascara: 'telefone' },
  { rotulo: 'Serviços', tipo: 'multipla', opcoes: 'Poda\nCorte\nPlantio' }, { rotulo: 'Urgência', tipo: 'unica', opcoes: ['Baixa', 'Alta'], obrigatorio: true },
  { rotulo: 'Projeto', tipo: 'arquivo' }, { rotulo: 'Data da vistoria', tipo: 'data' }, { rotulo: 'Local', tipo: 'mapa' }, { rotulo: 'Imóvel', tipo: 'imovel' }];

test('campos e grupos: tipos, máscaras, opções e identificadores', () => {
  const c = P.conferirCampos(CAMPOS);
  assert.deepStrictEqual(c.map(x => x.id), ['cpf_do_requerente', 'telefone', 'servicos', 'urgencia', 'projeto', 'data_da_vistoria', 'local', 'imovel']);
  assert.deepStrictEqual(c[2].opcoes, ['Poda', 'Corte', 'Plantio']); assert.strictEqual(c[0].mascara, 'cpf'); assert.strictEqual(c[0].obrigatorio, true);
  e400(() => P.conferirCampos([{ rotulo: 'X', tipo: 'senha' }]), /tipo inválido/); e400(() => P.conferirCampos([{ rotulo: 'X', tipo: 'texto', mascara: 'cep' }]), /máscara inválida/);
  e400(() => P.conferirCampos([{ rotulo: 'X', tipo: 'unica', opcoes: 'só uma' }]), /duas opções/); e400(() => P.conferirCampos([{ rotulo: 'X', tipo: 'multipla', opcoes: 'a\nA' }]), /opção repetida/);
  e400(() => P.conferirCampos([{ rotulo: 'Nome', tipo: 'texto' }, { rotulo: 'Nome', tipo: 'texto' }]), /identificador repetido: nome/);
  e400(() => P.conferirCampos([{ id: '1x', rotulo: 'X', tipo: 'texto' }]), /identificador inválido/);
  e400(() => P.conferirGrupo({ nome: 'G', campos: [] }), /ao menos uma pergunta/);
  assert.strictEqual(P.conferirGrupo({ nome: ' Dados do imóvel ', campos: [{ rotulo: 'Área', tipo: 'texto' }] }).nome, 'Dados do imóvel');
});

test('formulário: grupos em sequência, permissões e campos abertos', () => {
  const f = P.conferirFormulario({ nome: 'Poda', itens: [{ rotulo: 'Nome', tipo: 'texto', obrigatorio: true }, { grupo_id: 7 }, { grupo_id: 7, id: 'g_b' }],
    permissoes: { ver: ['perfil:tecnico'], preencher: ['perfil:cidadao', 'equipe:3'] } }, [7], [3]);
  assert.deepStrictEqual(f.itens, [{ id: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, ajuda: null, mascara: null }, { id: 'g2', grupo_id: 7 }, { id: 'g_b', grupo_id: 7 }]);
  assert.deepStrictEqual(f.permissoes, { ver: ['perfil:tecnico', 'perfil:cidadao', 'equipe:3'], preencher: ['perfil:cidadao', 'equipe:3'] });
  e400(() => P.conferirFormulario({ nome: 'X', itens: [{ grupo_id: 8 }] }, [7], []), /grupo de perguntas não encontrado/);
  e400(() => P.conferirFormulario({ nome: 'X', itens: [{ rotulo: 'A', tipo: 'texto' }], permissoes: { ver: ['perfil:diretor'] } }, [], []), /permissão inválida/);
  e400(() => P.conferirFormulario({ nome: 'X', itens: [{ rotulo: 'A', tipo: 'texto' }], permissoes: { ver: ['equipe:9'] } }, [], [3]), /permissão inválida/);
  e400(() => P.conferirFormulario({ nome: 'X', itens: [] }, [], []), /ao menos um campo/);
  const grupos = { 7: { nome: 'Endereço', campos: P.conferirCampos([{ rotulo: 'Rua', tipo: 'texto', obrigatorio: true }, { rotulo: 'Número', tipo: 'texto' }]) } };
  assert.deepStrictEqual(P.expandir(f, grupos).map(c => c.chave), ['nome', 'g2.rua', 'g2.numero', 'g_b.rua', 'g_b.numero']);
  assert.strictEqual(P.expandir(f, grupos)[1].grupo.nome, 'Endereço');
});

test('respostas: máscaras, opções, arquivo, data, mapa, imóvel e obrigatoriedade da etapa', () => {
  const c = P.expandir({ itens: P.conferirCampos(CAMPOS) }, {});
  assert.ok(P.cpfValido('529.982.247-25')); assert.ok(!P.cpfValido('529.982.247-24')); assert.ok(!P.cpfValido('111.111.111-11'));
  assert.ok(P.telefoneValido('(51) 99999-1234')); assert.ok(P.telefoneValido('51 3333-4444')); assert.ok(!P.telefoneValido('(51) 89999-1234')); assert.ok(!P.telefoneValido('(01) 3333-4444')); assert.ok(!P.telefoneValido('3333-4444'));
  assert.ok(P.dataValida('2024-02-29')); assert.ok(!P.dataValida('2026-02-29')); assert.ok(!P.dataValida('20/12/2026'));
  const ok = P.validarRespostas(c, { cpf_do_requerente: '52998224725', telefone: '51999991234', servicos: ['Plantio', 'Poda'], urgencia: 'Alta', projeto: { nome: 'p.pdf', tipo: 'application/pdf', tamanho: 1000 },
    data_da_vistoria: '2026-12-21', local: { lon: -51.3, lat: -29.2 }, imovel: { lote_id: 15559 } });
  assert.deepStrictEqual(ok.erros, {});
  assert.deepStrictEqual([ok.valores.cpf_do_requerente, ok.valores.telefone, ok.valores.servicos], ['529.982.247-25', '(51) 99999-1234', ['Poda', 'Plantio']]);
  const ruim = P.validarRespostas(c, { cpf_do_requerente: '52998224724', telefone: '123', servicos: ['Capina'], urgencia: 'Média', projeto: { tipo: 'image/png', tamanho: 10 },
    data_da_vistoria: '2026-13-01', local: { lon: 200, lat: 0 }, imovel: { lote_id: 'x' } });
  assert.deepStrictEqual(Object.keys(ruim.erros).sort(), c.map(x => x.chave).sort());
  assert.strictEqual(ruim.erros.cpf_do_requerente, 'CPF inválido'); assert.strictEqual(ruim.erros.projeto, 'envie PDF ou JPEG');
  assert.deepStrictEqual(P.validarRespostas(c, {}).erros, { cpf_do_requerente: 'preenchimento obrigatório', urgencia: 'preenchimento obrigatório' });
  // a etapa troca a obrigatoriedade: CPF deixa de ser e Data passa a ser obrigatória
  assert.deepStrictEqual(P.validarRespostas(c, { urgencia: 'Baixa' }, { cpf_do_requerente: false, data_da_vistoria: true }).erros, { data_da_vistoria: 'preenchimento obrigatório' });
  assert.deepStrictEqual(P.validarRespostas(c, { urgencia: 'Baixa', projeto: { tipo: 'application/pdf', tamanho: 11 * 1024 * 1024 } }, { cpf_do_requerente: false }).erros, { projeto: 'arquivo vazio ou maior que 10 MB' });
});

/* modelo de exemplo: início → Análise (tarefa de usuário, com temporizador de 2 dias para Vistoria) → decisão → Deferido / Indeferido; Vistoria → decisão */
const NOS = [{ id: 'Inicio', tipo: 'inicio', nome: 'Pedido recebido', bpmn: 'bpmn:StartEvent' }, { id: 'Analise', tipo: 'tarefa', nome: 'Análise', bpmn: 'bpmn:UserTask' },
  { id: 'Vistoria', tipo: 'tarefa', nome: 'Vistoria', bpmn: 'bpmn:UserTask' }, { id: 'Prazo', tipo: 'temporizador', nome: '2 dias', bpmn: 'bpmn:BoundaryEvent', anexo_a: 'Analise', duracao: 'P2D' },
  { id: 'Decisao', tipo: 'decisao', bpmn: 'bpmn:ExclusiveGateway' }, { id: 'Deferido', tipo: 'fim', nome: 'Deferido', bpmn: 'bpmn:EndEvent' }, { id: 'Indeferido', tipo: 'fim', nome: 'Indeferido', bpmn: 'bpmn:EndEvent' }];
const LIG = [['Inicio', 'Analise'], ['Analise', 'Decisao'], ['Prazo', 'Vistoria'], ['Vistoria', 'Decisao'], ['Decisao', 'Deferido'], ['Decisao', 'Indeferido']].map(([de, para], i) => ({ id: 'L' + i, de, para }));
const PROPS = { Analise: { cor: '#257de0', equipe_id: 3, tempo_medio: { dias: 1 }, formulario_id: 5, obrigatorios: { nome: true } }, Vistoria: { equipe_id: 3 }, Deferido: { resultado: 'deferido' }, Indeferido: { resultado: 'indeferido' } };
const CTX = { equipes: [3], formularios: { 5: ['nome', 'g2.rua'] } };
const copia = o => JSON.parse(JSON.stringify(o));

test('modelo do fluxo: válido, com temporizador e encerramentos', () => {
  const r = P.conferirModelo({ nos: NOS, ligacoes: LIG }, PROPS, CTX);
  assert.deepStrictEqual(r.erros, []); assert.deepStrictEqual(r.avisos, []);
  assert.deepStrictEqual(r.resumo, { tarefas: 2, fins: [{ id: 'Deferido', nome: 'Deferido', resultado: 'deferido' }, { id: 'Indeferido', nome: 'Indeferido', resultado: 'indeferido' }],
    temporizadores: [{ id: 'Prazo', duracao: { meses: 0, dias: 2, horas: 0, minutos: 0 }, destino: 'Vistoria', anexo_a: 'Analise' }] });
  const t = P.temporizadorDe({ nos: NOS, ligacoes: LIG }, 'Analise', '2026-12-20T12:00:00Z');
  assert.deepStrictEqual(t, { temporizador: 'Prazo', vence_em: '2026-12-22T12:00:00.000Z', destino: 'Vistoria' });
  assert.strictEqual(P.temporizadorDe({ nos: NOS, ligacoes: LIG }, 'Vistoria', '2026-12-20T12:00:00Z'), null);
  assert.strictEqual(P.resultadoDe(PROPS, 'Indeferido'), 'indeferido');
});

test('modelo do fluxo: cada erro que impede ativar', () => {
  const erros = (nos, lig, props, ctx = CTX) => P.conferirModelo({ nos, ligacoes: lig }, props, ctx).erros;
  const tem = (lista, re) => assert.ok(lista.some(e => re.test(e)), JSON.stringify(lista) + ' sem ' + re);
  tem(erros(NOS.filter(n => n.id !== 'Inicio'), LIG.filter(l => l.de !== 'Inicio'), PROPS), /falta o evento de início/);
  tem(erros(NOS.concat([{ id: 'I2', tipo: 'inicio', bpmn: 'bpmn:StartEvent' }]), LIG.concat([{ id: 'x', de: 'I2', para: 'Analise' }]), PROPS), /mais de um evento de início/);
  const p1 = copia(PROPS); delete p1.Indeferido.resultado; tem(erros(NOS, LIG, p1), /“Indeferido” precisa dizer se é deferido ou indeferido/);
  tem(erros(NOS, LIG.filter(l => l.de !== 'Prazo'), PROPS), /temporizador “2 dias” precisa de exatamente uma ligação/);
  tem(erros(NOS, LIG.filter(l => l.de !== 'Prazo'), PROPS), /“Vistoria” não é alcançado a partir do início/);
  tem(erros(NOS.map(n => n.id === 'Prazo' ? Object.assign({}, n, { duracao: 'P' }) : n), LIG, PROPS), /precisa de uma duração/);
  tem(erros(NOS.map(n => n.id === 'Prazo' ? Object.assign({}, n, { anexo_a: 'Decisao' }) : n), LIG, PROPS), /tem de estar numa tarefa/);
  tem(erros(NOS, LIG.filter(l => l.de !== 'Vistoria'), PROPS), /“Vistoria” não leva a nenhum encerramento/);
  tem(erros(NOS, LIG.concat([{ id: 'v', de: 'Deferido', para: 'Analise' }]), PROPS), /“Deferido” não pode ter saída/);
  tem(erros(NOS, LIG, Object.assign(copia(PROPS), { Decisao: { tempo_medio: { horas: 2 } } })), /tempo médio só vale para tarefa de usuário/);
  tem(erros(NOS, LIG, Object.assign(copia(PROPS), { Vistoria: { equipe_id: 9 } })), /equipe não encontrada em “Vistoria”/);
  tem(erros(NOS, LIG, Object.assign(copia(PROPS), { Analise: { formulario_id: 5, obrigatorios: { cpf: true } } })), /o campo cpf não está no formulário/);
  tem(erros(NOS, LIG, Object.assign(copia(PROPS), { Analise: { formulario_id: 6 } })), /formulário não encontrado/);
  tem(erros(NOS, LIG, Object.assign(copia(PROPS), { Analise: { cor: 'azul' } })), /cor inválida/);
  tem(erros(NOS, LIG, Object.assign(copia(PROPS), { Analise: { resultado: 'deferido' } })), /só o encerramento é deferido ou indeferido/);
  tem(erros(NOS, LIG.concat([{ id: 'z', de: 'Analise', para: 'Nada' }]), PROPS), /ligação z sem origem ou destino/);
  // para executar: o início leva direto a uma única tarefa; o temporizador leva a uma tarefa ou a um encerramento
  tem(erros(NOS, LIG.map(l => l.de === 'Inicio' ? Object.assign({}, l, { para: 'Decisao' }) : l), PROPS), /o início tem de levar direto a uma única tarefa/);
  tem(erros(NOS, LIG.concat([{ id: 'i2', de: 'Inicio', para: 'Vistoria' }]), PROPS), /o início tem de levar direto a uma única tarefa/);
  tem(erros(NOS, LIG.map(l => l.de === 'Prazo' ? Object.assign({}, l, { para: 'Decisao' }) : l), PROPS), /temporizador “2 dias” tem de levar a uma tarefa ou a um encerramento/);
  assert.deepStrictEqual(erros(NOS, LIG.map(l => l.de === 'Prazo' ? Object.assign({}, l, { para: 'Indeferido' }) : l), PROPS).filter(e => /temporizador/.test(e)), []);
  const av = P.conferirModelo({ nos: NOS, ligacoes: LIG }, Object.assign(copia(PROPS), { Vistoria: {} }), CTX).avisos;
  assert.ok(av.includes('a tarefa “Vistoria” não tem equipe'));
  const lp = P.limparPropriedades({ nos: NOS }, Object.assign(copia(PROPS), { Sumiu: { cor: '#000000' }, Vistoria: { equipe_id: '3', lixo: 1, visualizadores: ['A@x.gov.br', 'a@x.gov.br'] } }));
  assert.deepStrictEqual(Object.keys(lp).sort(), ['Analise', 'Deferido', 'Indeferido', 'Vistoria']); assert.deepStrictEqual(lp.Vistoria, { equipe_id: 3, visualizadores: ['a@x.gov.br'] });
  assert.deepStrictEqual(P.conferirPerfis(['admin', 'cidadao', 'admin']), ['admin', 'cidadao']); e400(() => P.conferirPerfis(['diretor']), /perfil inválido/);
});

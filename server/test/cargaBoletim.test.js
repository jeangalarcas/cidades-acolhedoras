'use strict';
// Carga em massa do boletim (BIC) e das pessoas por planilha: regras sem banco (server/cargaBoletim.js). Dados sempre fictícios.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../cargaBoletim');
const P = require('../cadastroPessoas');

const CAMPOS = P.conferirCampos([
  { rotulo: 'Topografia', tipo: 'lista', opcoes: ['Plano', 'Aclive', 'Declive Acentuado'] },
  { rotulo: 'Área construída', chave: 'area_construida', tipo: 'numero' },
  { rotulo: 'Esgoto', tipo: 'simnao' },
  { rotulo: 'Data do habite-se', chave: 'data_habite', tipo: 'data' },
  { rotulo: 'Valor venal', chave: 'valor_venal', tipo: 'numero', sensivel: true },
  { rotulo: 'Observação', chave: 'obs', tipo: 'texto', obrigatorio: true },
  { rotulo: 'Antigo', chave: 'antigo', tipo: 'texto', ativo: false },
]);
const recusa = (fn, re) => assert.throws(fn, e => (re.test(e.message) ? true : assert.fail('mensagem inesperada: ' + e.message)));

test('limites e chaves aceitas', () => {
  assert.deepStrictEqual([C.MAX_CONFERIR, C.MAX_GRAVAR, C.MAX_PESSOAS_LINHA], [500, 500, 10]);
  assert.deepStrictEqual(C.CHAVES, ['inscricao', 'cod_lote', 'id']);
  assert.strictEqual(P.MAX_CAMPOS, 300, 'o boletim de um município real passa de 200 campos');
});

test('conferirPedido: forma do corpo', () => {
  const ok = { chave_banco: 'inscricao', mascara: { alnum: true }, linhas: [{ chave: '01.02', bic: { obs: 'a' } }] };
  const p = C.conferirPedido(ok, 10);
  assert.deepStrictEqual(p.mascara, { alnum: true, zeros: false, caixa: false });
  assert.strictEqual(p.sem_documento, false);
  assert.deepStrictEqual(p.linhas, [{ n: 1, chave: '01.02', bic: { obs: 'a' }, pessoas: [] }]);
  recusa(() => C.conferirPedido({ ...ok, chave_banco: 'matricula' }, 10), /chave/);
  recusa(() => C.conferirPedido({ ...ok, linhas: [] }, 10), /de 1 a 10 linhas/);
  recusa(() => C.conferirPedido({ ...ok, linhas: Array(11).fill(ok.linhas[0]) }, 10), /de 1 a 10 linhas/);
  recusa(() => C.conferirPedido({ ...ok, linhas: ['x'] }, 10), /linha 1/);
  recusa(() => C.conferirPedido({ ...ok, linhas: [{ chave: '1', bic: [] }] }, 10), /linha 1/);
  recusa(() => C.conferirPedido({ ...ok, linhas: [{ chave: '1', pessoas: Array(11).fill({ nome: 'A B' }) }] }, 10), /até 10 pessoas/);
  // o número da linha no arquivo vem do cliente (n) e é devolvido nos problemas
  assert.strictEqual(C.conferirPedido({ ...ok, linhas: [{ n: 37, chave: '1', bic: { obs: 'a' } }] }, 10).linhas[0].n, 37);
  assert.strictEqual(C.conferirPedido({ ...ok, sem_documento: true }, 10).sem_documento, true);
});

test('validarBic: só o que veio preenchido, com os tipos do boletim', () => {
  const v = C.validarBic(CAMPOS, { topografia: 'aclive', area_construida: '1.234,5', esgoto: 'Sim', data_habite: '31/12/2020', valor_venal: 250000.75, obs: '  casa  de esquina ' });
  assert.deepStrictEqual(v, { topografia: 'Aclive', area_construida: 1234.5, esgoto: true, data_habite: '2020-12-31', valor_venal: 250000.75, obs: 'casa de esquina' });
  // vazio não apaga nem conta; campo obrigatório ausente não impede a carga dos demais
  assert.deepStrictEqual(C.validarBic(CAMPOS, { topografia: '', area_construida: null, esgoto: '  ' }), {});
  // número com ponto decimal (planilha exportada de banco) não vira milhar
  assert.deepStrictEqual(C.validarBic(CAMPOS, { area_construida: '360.125' }), { area_construida: 360.125 });
  assert.deepStrictEqual(C.validarBic(CAMPOS, { area_construida: '1.234.567,89' }), { area_construida: 1234567.89 });
  assert.deepStrictEqual(C.validarBic(CAMPOS, { area_construida: '-12,5' }), { area_construida: -12.5 });
  // sim/não em várias grafias; lista sem acento e sem caixa
  for (const [e, s] of [['S', true], ['1', true], ['sim', true], ['NÃO', false], ['nao', false], ['N', false], ['0', false], [true, true], [false, false]]) assert.deepStrictEqual(C.validarBic(CAMPOS, { esgoto: e }), { esgoto: s });
  assert.deepStrictEqual(C.validarBic(CAMPOS, { topografia: 'DECLIVE ACENTUADO' }), { topografia: 'Declive Acentuado' });
  assert.deepStrictEqual(C.validarBic(CAMPOS, { data_habite: '2020-02-29' }), { data_habite: '2020-02-29' });
  recusa(() => C.validarBic(CAMPOS, { topografia: 'Montanhoso' }), /Topografia.*opções/);
  recusa(() => C.validarBic(CAMPOS, { area_construida: 'doze' }), /Área construída.*número/);
  recusa(() => C.validarBic(CAMPOS, { area_construida: '1,2,3' }), /número/);
  recusa(() => C.validarBic(CAMPOS, { esgoto: 'talvez' }), /sim ou não/);
  recusa(() => C.validarBic(CAMPOS, { data_habite: '31/02/2020' }), /data inválida/);
  recusa(() => C.validarBic(CAMPOS, { inexistente: 'x' }), /campo desconhecido.*inexistente/);
  recusa(() => C.validarBic(CAMPOS, { antigo: 'x' }), /campo desconhecido.*antigo/);   // desativado não recebe carga
});

test('prepararPessoa: tipo pelo documento, papel, percentual e documento que não confere', () => {
  const f = C.prepararPessoa({ nome: '  Maria   Exemplo ', cpf_cnpj: '529.982.247-25', percentual: '50,5' }, {});
  assert.deepStrictEqual(f, { pessoa: { tipo: 'F', nome: 'Maria Exemplo', cpf_cnpj: '52998224725', email: null, telefone: null, endereco: null, observacao: null }, papel: 'proprietario', percentual: 50.5, aviso: null });
  const j = C.prepararPessoa({ nome: 'Empresa Exemplo Ltda', cpf_cnpj: '11.222.333/0001-81', papel: 'possuidor' }, {});
  assert.deepStrictEqual([j.pessoa.tipo, j.pessoa.cpf_cnpj, j.papel, j.percentual], ['J', '11222333000181', 'possuidor', null]);
  assert.strictEqual(C.prepararPessoa({ nome: 'Sem Documento' }, {}).pessoa.tipo, 'F');
  assert.strictEqual(C.prepararPessoa({ nome: 'Associação Exemplo', tipo: 'j' }, {}).pessoa.tipo, 'J');
  recusa(() => C.prepararPessoa({ nome: 'Maria Exemplo', cpf_cnpj: '111.111.111-11' }, {}), /CPF inválido/);
  recusa(() => C.prepararPessoa({ nome: 'Maria Exemplo', cpf_cnpj: '12345' }, {}), /CPF inválido/);
  recusa(() => C.prepararPessoa({ nome: 'M' }, {}), /nome/);
  recusa(() => C.prepararPessoa({ nome: 'Maria Exemplo', papel: 'dono' }, {}), /papel inválido/);
  recusa(() => C.prepararPessoa({ nome: 'Maria Exemplo', percentual: '120' }, {}), /percentual/);
  recusa(() => C.prepararPessoa({ nome: 'Maria Exemplo', percentual: 'meio' }, {}), /percentual/);
  // com a opção ligada, a pessoa entra sem documento e o que veio fica na observação
  const s = C.prepararPessoa({ nome: 'Maria Exemplo', cpf_cnpj: '111.111.111-11', observacao: 'da carga' }, { sem_documento: true });
  assert.strictEqual(s.pessoa.cpf_cnpj, null);
  assert.match(s.pessoa.observacao, /^Documento informado na carga, que não confere: 11111111111\. da carga$/);
  assert.match(s.aviso, /documento não confere/);
  // a opção não salva nome inválido
  recusa(() => C.prepararPessoa({ nome: '', cpf_cnpj: '111.111.111-11' }, { sem_documento: true }), /nome/);
});

test('prepararLinha: junta o boletim e as pessoas e diz o que recusou', () => {
  const l = C.prepararLinha(CAMPOS, { n: 5, chave: ' 0102 ', bic: { topografia: 'Plano', area_construida: 'x' }, pessoas: [{ nome: 'Maria Exemplo', cpf_cnpj: '529.982.247-25' }, { nome: 'João Exemplo', cpf_cnpj: '1' }] }, {});
  assert.deepStrictEqual(l.bic, { topografia: 'Plano' }, 'o valor que não serve fica de fora; os demais campos da linha entram');
  assert.strictEqual(l.pessoas.length, 1);
  assert.deepStrictEqual(l.problemas.map(p => p.parte), ['boletim', 'pessoa 2']);
  assert.match(l.problemas[0].motivo, /Área construída.*número/);
  const dois = C.prepararLinha(CAMPOS, { n: 9, chave: '1', bic: { topografia: 'Montanhoso', area_construida: 'x', esgoto: 'S', inexistente: 1 } }, {});
  assert.deepStrictEqual(dois.bic, { esgoto: true }); assert.deepStrictEqual(dois.problemas.map(p => p.parte), ['boletim', 'boletim', 'boletim']);
  const nenhum = C.prepararLinha(CAMPOS, { n: 10, chave: '1', bic: { area_construida: 'x' } }, {});
  assert.deepStrictEqual([nenhum.bic, nenhum.problemas.length], [null, 1], 'sem nenhum valor válido não há boletim a gravar, e o motivo é o do valor');
  const v = C.prepararLinha(CAMPOS, { n: 6, chave: '1', bic: {}, pessoas: [] }, {});
  assert.deepStrictEqual([v.bic, v.pessoas, v.problemas.map(p => p.motivo)], [null, [], ['linha sem valor do boletim e sem pessoa']]);
  const semChave = C.prepararLinha(CAMPOS, { n: 7, chave: '  ', bic: { topografia: 'Plano' }, pessoas: [] }, {});
  assert.deepStrictEqual([semChave.bic, semChave.problemas.map(p => p.motivo)], [null, ['linha sem a chave do lote']]);
  // a mesma pessoa duas vezes na linha, com o mesmo papel, entra uma vez
  const d = C.prepararLinha(CAMPOS, { n: 8, chave: '1', pessoas: [{ nome: 'Maria Exemplo', cpf_cnpj: '52998224725' }, { nome: 'Maria Exemplo', cpf_cnpj: '529.982.247-25' }] }, {});
  assert.strictEqual(d.pessoas.length, 1); assert.match(d.problemas[0].motivo, /repetida na linha/);
});

test('juntar: os valores novos entram sobre os atuais sem apagar nada', () => {
  assert.deepStrictEqual(C.juntar({ a: 1, b: 'x' }, { b: 'y', c: true }), { a: 1, b: 'y', c: true });
  assert.deepStrictEqual(C.juntar(null, { c: 1 }), { c: 1 });
  assert.strictEqual(C.igual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  assert.strictEqual(C.igual({ a: 1 }, { a: '1' }), false);
  assert.strictEqual(C.igual(null, {}), true);
});

test('camposNovos: só o que falta entra, sem mexer nos que existem', () => {
  const existentes = CAMPOS, pedido = [{ rotulo: 'Topografia', tipo: 'texto' }, { rotulo: 'Pedologia', tipo: 'lista', opcoes: ['Seco', 'Alagado'], grupo: 'Terreno' }, { rotulo: 'Antigo', chave: 'antigo', tipo: 'texto' }];
  const r = C.camposNovos(existentes, pedido);
  assert.deepStrictEqual(r.novos.map(c => [c.chave, c.ordem, c.grupo]), [['pedologia', existentes.length + 1, 'Terreno']]);
  assert.deepStrictEqual(r.ja_existiam, ['topografia', 'antigo']);
  recusa(() => C.camposNovos(existentes, Array.from({ length: P.MAX_CAMPOS }, (_, i) => ({ rotulo: 'Campo ' + i, chave: 'campo_' + i, tipo: 'texto' }))), /até 300 campos/);
});

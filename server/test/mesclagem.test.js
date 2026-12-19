// Mesclagem de atributos por chave (server/mesclagem.js): máscara, pares, repetidas, modos, conferência da camada e o que vai ao banco
const test = require('node:test');
const assert = require('node:assert');
const ML = require('../mesclagem');
const { CAMADAS } = require('../routes/cadastro');

const reg = (id, est) => ({ id, est, h: 'h' + id });
const lotes = () => [
  reg(1, { inscricao: '1802230325000', cod_lote: '0325', atributos: { area: 301.27, uso: 'residencial' } }),
  reg(2, { inscricao: '201580021000', cod_lote: '0021', atributos: {} }),
  reg(3, { inscricao: '201580026000', cod_lote: '0026', atributos: null }),
  reg(4, { inscricao: '777', cod_lote: '0001', atributos: {} }),
  reg(5, { inscricao: '777', cod_lote: '0002', atributos: {} }),
];
const plano = (linhas, o = {}) => ML.planejar(Object.assign({ def: CAMADAS.lotes, registros: lotes(), chave: 'inscricao', mascara: { alnum: true, zeros: true }, modo: 'incremental', linhas }, o));

test('máscara da chave: só letras e números, zeros à esquerda e maiúsculas', () => {
  assert.strictEqual(ML.normalizarChave(' 020.158.0021-000 ', { alnum: true, zeros: true }), '201580021000');
  assert.strictEqual(ML.normalizarChave('020.158', {}), '020.158');
  assert.strictEqual(ML.normalizarChave('0000', { zeros: true }), '0');
  assert.strictEqual(ML.normalizarChave('Ab-ç', { alnum: true }), 'ABC');
  assert.strictEqual(ML.normalizarChave('Ab', { caixa: true }), 'Ab');
  assert.strictEqual(ML.normalizarChave('  ', {}), null);
  assert.strictEqual(ML.normalizarChave(null, {}), null);
});

test('incremental: pares, célula vazia não muda nada, igual, sem par, sem chave e chaves repetidas', () => {
  const p = plano([
    { chave: '1802230325000', valores: { 'atr:uso': 'comercial', cod_lote: '' } },     // muda só o uso
    { chave: '020.158.0021.000', valores: { cod_lote: '0021' } },                      // igual
    { chave: '999', valores: { cod_lote: '1' } },                                      // sem par
    { chave: '', valores: { cod_lote: '1' } },                                         // sem chave
    { chave: '201580026000', valores: { cod_lote: '0027' } },                          // repetida no arquivo
    { chave: '0201580026000', valores: { cod_lote: '0028' } },                         // repetida no arquivo (mesma chave depois da máscara)
    { chave: '777', valores: { cod_lote: '9' } },                                      // repetida no cadastro
  ]);
  assert.deepStrictEqual(p.itens.map(x => x.situacao), ['muda', 'igual', 'sem_par', 'sem_chave', 'repetida_arquivo', 'repetida_arquivo', 'repetida_cadastro']);
  assert.strictEqual(p.mudancas.length, 1);
  const m = p.mudancas[0];
  assert.strictEqual(m.id, 1); assert.strictEqual(m.h, 'h1');
  assert.deepStrictEqual(m.patch, {});                                                  // cod_lote vazio no arquivo: fica como está
  assert.deepStrictEqual(m.atr_set, { uso: 'comercial' }); assert.deepStrictEqual(m.atr_del, []);
  assert.deepStrictEqual(m.campos, [{ destino: 'atr:uso', de: 'residencial', para: 'comercial' }]);
  assert.deepStrictEqual(p.por_destino, { 'atr:uso': 1 });
  assert.strictEqual(p.repetidas_cadastro, 1);
  assert.deepStrictEqual(p.sem_par_cadastro, [3, 4, 5]);
});

test('completa: célula vazia apaga o campo e o atributo ligados; nada é excluído', () => {
  const p = plano([{ chave: '1802230325000', valores: { cod_lote: '', 'atr:uso': '', 'atr:area': '301,27' } }], { modo: 'completa' });
  const m = p.mudancas[0];
  assert.deepStrictEqual(m.patch, { cod_lote: null });
  assert.deepStrictEqual(m.atr_del, ['uso']);
  assert.deepStrictEqual(m.atr_set, {});                                                // 301,27 é o mesmo número que já está
  assert.deepStrictEqual(p.sem_par_cadastro, [2, 3, 4, 5]);
  const inc = plano([{ chave: '1802230325000', valores: { cod_lote: '', 'atr:uso': '' } }]);
  assert.strictEqual(inc.itens[0].situacao, 'igual');
});

test('atributo numérico continua número; texto novo vira texto', () => {
  const p = plano([{ chave: '1802230325000', valores: { 'atr:area': '302,5', 'atr:novo': '12' } }]);
  assert.deepStrictEqual(p.mudancas[0].atr_set, { area: 302.5, novo: '12' });
});

test('a camada confere os campos: situação inválida é recusada; sigla em minúsculas é a mesma', () => {
  const e = ML.planejar({ def: CAMADAS.edificacoes, registros: [reg(8, { inscricao: 'E1', situacao: 'regular', pavimentos: 2, atributos: {} })], chave: 'inscricao', mascara: {}, modo: 'incremental',
    linhas: [{ chave: 'e1', valores: { situacao: 'demolida' } }] });
  assert.strictEqual(e.itens[0].situacao, 'recusada'); assert.match(e.itens[0].motivo, /situação inválida/);
  const e2 = ML.planejar({ def: CAMADAS.edificacoes, registros: [reg(8, { inscricao: 'E1', situacao: 'regular', pavimentos: 2, atributos: {} })], chave: 'inscricao', mascara: {}, modo: 'incremental',
    linhas: [{ chave: 'E1', valores: { pavimentos: '2', situacao: 'irregular' } }] });
  assert.deepStrictEqual(e2.mudancas[0].patch, { situacao: 'irregular' });               // pavimentos 2 = "2": não muda
  const z = ML.planejar({ def: CAMADAS.zonas, registros: [reg(9, { sigla: 'ZR1', nome: 'Residencial', atributos: {} })], chave: 'id', mascara: {}, modo: 'incremental',
    linhas: [{ chave: '9', valores: { sigla: 'zr1' } }] });
  assert.strictEqual(z.itens[0].situacao, 'igual');
});

test('chave do cadastro por id ou por atributo', () => {
  const porId = plano([{ chave: '0002', valores: { cod_lote: '21' } }], { chave: 'id', mascara: { zeros: true } });
  assert.strictEqual(porId.itens[0].id, 2);
  const porAtr = plano([{ chave: 'RESIDENCIAL', valores: { cod_lote: '1' } }], { chave: 'atr:uso', mascara: {} });
  assert.strictEqual(porAtr.itens[0].id, 1);
  assert.strictEqual(ML.chaveDoRegistro(reg(3, { atributos: null }), 'atr:uso'), null);
});

test('pedido: chave, modo e destinos conferidos', () => {
  const d = CAMADAS.lotes, l = [{ valores: { cod_lote: 1 } }];
  assert.strictEqual(ML.conferirPedido(d, { chave_banco: 'inscricao', modo: 'incremental', linhas: l }), null);
  assert.match(ML.conferirPedido(d, { chave_banco: 'senha', modo: 'incremental', linhas: l }), /campo-chave/);
  assert.match(ML.conferirPedido(d, { chave_banco: 'id', modo: 'tudo', linhas: l }), /modo/);
  assert.match(ML.conferirPedido(d, { chave_banco: 'id', modo: 'completa', linhas: [{ valores: { geom: 1 } }] }), /destino inválido/);
  assert.match(ML.conferirPedido(d, { chave_banco: 'id', modo: 'completa', linhas: [{ valores: {} }] }), /ligue pelo menos/);
  const muitos = {}; for (let i = 0; i < 61; i++) muitos['atr:c' + i] = 1;
  assert.match(ML.conferirPedido(d, { chave_banco: 'id', modo: 'completa', linhas: [{ valores: muitos }] }), /até 60/);
  assert.ok(ML.destinoOk(d, 'atr:Área construída')); assert.ok(!ML.destinoOk(d, 'atr:')); assert.ok(!ML.destinoOk(d, 'atributos'));
});

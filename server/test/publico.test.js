const test = require('node:test');
const assert = require('node:assert');
const P = require('../publicoCadastro');
const SEG = require('../routes/seguranca');

test('padrão: só o que já era público antes da configuração', () => {
  assert.deepStrictEqual(P.PADRAO, { lotes: ['inscricao', 'cod_lote'], logradouros: ['nome'], bairros: ['nome'] });
  assert.deepStrictEqual(Object.keys(P.CAMADAS), ['lotes', 'edificacoes', 'quadras', 'logradouros', 'bairros']);
  assert.deepStrictEqual(P.NUNCA, ['Proprietários e demais pessoas ligadas ao imóvel', 'Campos do BIC marcados como sensíveis', 'Anexos e documentos']);
  assert.strictEqual(P.CAMADAS.lotes.bic, 'lote'); assert.strictEqual(P.CAMADAS.edificacoes.bic, 'edificacao'); assert.strictEqual(P.CAMADAS.quadras.bic, undefined);
});

test('nomes de campo aceitos: coluna, atributo importado e campo do BIC', () => {
  for (const ok of ['inscricao', 'area_m2', 'numero_predial', 'atributos.st_area_sh', 'atributos.Área', 'bic.uso_do_solo', 'bic.n2'])
    assert.ok(P._t.CHAVE.test(ok), ok);
  for (const ruim of ['', 'a', 'Inscricao', 'inscricao;drop', 'atributos.', 'atributos.a b', 'bic.Uso', 'bic.', 'proprietarios.nome', 'x'.repeat(21)])
    assert.ok(!P._t.CHAVE.test(ruim), ruim);
});

test('filtrar: só o que está na lista, com o nome do campo mapeado', () => {
  const pub = new Set(['cod_lote']);
  assert.deepStrictEqual(P.filtrar({ identificacao: '0100', inscricao: '601', cod_lote: '0100' }, pub, { identificacao: 'cod_lote' }), { identificacao: '0100', cod_lote: '0100' });
  assert.deepStrictEqual(P.filtrar({ inscricao: '601' }, new Set()), {});
  assert.deepStrictEqual(P.filtrar({ inscricao: null }, new Set(['inscricao'])), { inscricao: null });
});

test('política de senha: padrão de 8 caracteres', () => { assert.strictEqual(SEG.PADRAO, 8); });

// Barra de pesquisa geral (F070): o que se entende do texto digitado — sem banco
const test = require('node:test');
const assert = require('node:assert');
const { entender } = require('../buscaGeral');

test('endereço, quadra e lote, CPF e CNPJ', () => {
  const e = q => entender(q).endereco, k = q => entender(q).quadraLote, d = q => entender(q).documento;
  assert.deepStrictEqual(e('Rua Júlio de Castilhos, 123'), { rua: 'Júlio de Castilhos', numero: '123' });
  assert.deepStrictEqual(e('av. 7 de setembro nº 45 b'), { rua: '7 de setembro', numero: '45b' });
  for (const q of ['Rua 7', 'Centro', '123', 'Av. 12', 'Rua Tal 1234567']) assert.strictEqual(e(q), null, q);
  assert.strictEqual(e('Rua 100% 12'), null); assert.strictEqual(e('Rua do_Sol 12').rua, 'do\\_Sol');          // o que é curinga no LIKE vale como texto
  assert.deepStrictEqual(k('quadra 12 lote 5'), { loteamento: '', quadra: '12', lote: '5' });
  assert.deepStrictEqual(k('Loteamento São José, qd. A / lt 03'), { loteamento: 'São José', quadra: 'A', lote: '03' });
  assert.strictEqual(entender('quadra 12 lote 5').endereco, null); assert.strictEqual(k('lote 5'), null); assert.strictEqual(entender('Lote 12').q, '12'); assert.strictEqual(entender('Lote da praça').q, 'Lote da praça');
  assert.strictEqual(d('529.982.247-25'), '52998224725'); assert.strictEqual(d('529.982.247-24'), null); assert.strictEqual(d('11.222.333/0001-81'), '11222333000181'); assert.strictEqual(d('12.ABC.345/01DE-35'), '12ABC34501DE35'); assert.strictEqual(d('11.222.333/0001-82'), null); assert.strictEqual(d('1802230325000'), null);
});

test('texto limpo, limite e número interno', () => {
  const p = entender('  a   b\n '); assert.strictEqual(p.q, 'a b'); assert.strictEqual(entender('x'.repeat(200)).q.length, 80); assert.strictEqual(entender(null).q, '');
  assert.strictEqual(entender('123').id, '123'); assert.strictEqual(entender('0123').id, null); assert.strictEqual(entender('1'.repeat(13)).id, null); assert.strictEqual(entender('01.23').digitos, '0123'); assert.strictEqual(entender('a%b_c').like, 'a\\%b\\_c');
});

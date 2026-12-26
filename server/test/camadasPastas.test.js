// Pastas e subpastas das camadas do município (F039: Luiziana nº 64 a 67; Treze de Maio nº 77) — regras
const test = require('node:test');
const assert = require('node:assert');
const P = require('../camadasPastas');

test('nome, tipo, pasta de destino e modo de apresentação', () => {
  assert.strictEqual(P.conferirNome('  Redes   de água '), 'Redes de água');
  assert.strictEqual(P.conferirNome('x'.repeat(80)).length, 80);
  const NOME = { status: 400, message: 'o nome da pasta tem de 1 a 80 caracteres' };
  for (const v of [null, undefined, '', '   ', 'x'.repeat(81), 5, ['a'], { a: 1 }, true]) assert.throws(() => P.conferirNome(v), NOME, JSON.stringify(v));
  assert.deepStrictEqual([P.conferirTipo(undefined), P.conferirTipo('vetorial'), P.conferirTipo('base')], ['vetorial', 'vetorial', 'base']);
  for (const v of [null, '', 'outra', 1, ['base']]) assert.throws(() => P.conferirTipo(v), { status: 400, message: 'tipo de pasta inválido (vetorial, base)' }, JSON.stringify(v));
  assert.deepStrictEqual([P.conferirPai(null), P.conferirPai(7), P.conferirPai(undefined)], [null, 7, undefined]);
  for (const v of [0, -1, 1.5, '7', true, [], {}]) assert.throws(() => P.conferirPai(v), { status: 400, message: 'pasta de destino inválida: o número da pasta, ou vazio para a raiz' }, JSON.stringify(v));
  assert.deepStrictEqual([P.conferirModo('lista'), P.conferirModo('pastas')], ['lista', 'pastas']);
  for (const v of [null, undefined, '', 'arvore', 1]) assert.throws(() => P.conferirModo(v), { status: 400, message: 'modo de apresentação inválido (lista, pastas)' }, JSON.stringify(v));
  assert.deepStrictEqual([P.MAX_PASTAS, P.MAX_NIVEIS, P.TIPOS, P.MODOS], [200, 5, ['vetorial', 'base'], ['lista', 'pastas']]);
});

test('lugar da pasta na árvore: não entra nela mesma nem numa subpasta dela, e a árvore vai até 5 níveis', () => {
  // 1 ─ 2 ─ 3 ─ 4      5 ─ 6      7
  const A = [{ id: 1, pai_id: null }, { id: 2, pai_id: 1 }, { id: 3, pai_id: 2 }, { id: 4, pai_id: 3 }, { id: 5, pai_id: null }, { id: 6, pai_id: 5 }, { id: 7, pai_id: null }];
  assert.deepStrictEqual([1, 2, 4, 6, 7].map(i => P.nivel(A, i)), [1, 2, 4, 2, 1]);
  assert.deepStrictEqual([1, 2, 4, 5, 7].map(i => P.altura(A, i)), [4, 3, 1, 2, 1]);
  assert.deepStrictEqual(P.descendentes(A, 2).sort(), [3, 4]);
  assert.deepStrictEqual(P.descendentes(A, 7), []);
  // pasta nova (id nulo): na raiz, dentro de outra, até o 5º nível
  assert.doesNotThrow(() => P.conferirLugar(A, null, null));
  assert.doesNotThrow(() => P.conferirLugar(A, null, 4));
  const B = A.concat([{ id: 8, pai_id: 4 }]);
  assert.throws(() => P.conferirLugar(B, null, 8), { status: 409, message: 'as pastas vão até 5 níveis' });
  assert.throws(() => P.conferirLugar(A, null, 99), { status: 404, message: 'pasta de destino não encontrada' });
  // mover
  const DENTRO = { status: 409, message: 'uma pasta não pode ir para dentro dela mesma nem de uma subpasta dela' };
  assert.throws(() => P.conferirLugar(A, 2, 2), DENTRO);
  assert.throws(() => P.conferirLugar(A, 2, 3), DENTRO);
  assert.throws(() => P.conferirLugar(A, 1, 4), DENTRO);
  assert.doesNotThrow(() => P.conferirLugar(A, 4, 1));
  assert.doesNotThrow(() => P.conferirLugar(A, 2, null));
  assert.doesNotThrow(() => P.conferirLugar(A, 7, 4));          // 7 é folha: vai para o 5º nível
  assert.doesNotThrow(() => P.conferirLugar(A, 5, 3));          // 5 tem altura 2: ocupa o 4º e o 5º
  assert.throws(() => P.conferirLugar(A, 5, 4), { status: 409, message: 'as pastas vão até 5 níveis' });
  assert.throws(() => P.conferirLugar(A, 1, 6), { status: 409, message: 'as pastas vão até 5 níveis' });          // 1 tem altura 4: não cabe abaixo do 2º nível
  assert.throws(() => P.conferirLugar(A, 7, 99), { status: 404, message: 'pasta de destino não encontrada' });
  // árvore com volta (dado estragado) não trava as contas
  const VOLTA = [{ id: 1, pai_id: 2 }, { id: 2, pai_id: 1 }, { id: 3, pai_id: null }];
  assert.ok(P.nivel(VOLTA, 1) > 0 && P.altura(VOLTA, 1) > 0);
  assert.deepStrictEqual(P.descendentes(VOLTA, 1), [2]);
});

test('pastas das camadas: para a consulta pública, só as que levam a uma camada', () => {
  const A = [{ id: 1, pai_id: null }, { id: 2, pai_id: 1 }, { id: 3, pai_id: 2 }, { id: 4, pai_id: 1 }, { id: 5, pai_id: null }];
  const ids = com => P.comCamadas(A, com).map(p => p.id);
  assert.deepStrictEqual(ids([]), []);
  assert.deepStrictEqual(ids([3]), [1, 2, 3]);
  assert.deepStrictEqual(ids([1]), [1]);
  assert.deepStrictEqual(ids([5, 4]), [1, 4, 5]);
  assert.deepStrictEqual(ids([99]), []);
});

test('ordem das camadas: item, posição, mover na lista e a ordem da árvore', () => {
  assert.deepStrictEqual(P.conferirItem({ camada: 3 }), { oque: 'camada', id: 3 });
  assert.deepStrictEqual(P.conferirItem({ pasta: 4 }), { oque: 'pasta', id: 4 });
  for (const v of [undefined, null, {}, { camada: '3' }, { camada: 0 }, { pasta: 1.5 }, { camada: 1, pasta: 2 }]) assert.throws(() => P.conferirItem(v), { status: 400, message: 'informe a camada ou a pasta que muda de lugar' });
  assert.deepStrictEqual([undefined, null, 5].map(P.conferirAntes), [null, null, 5]);
  for (const v of [0, '1', 1.5]) assert.throws(() => P.conferirAntes(v), { status: 400, message: 'posição inválida: o número da camada ou da pasta que fica logo abaixo, ou vazio para o fim' });
  assert.deepStrictEqual(P.mover([1, 2, 3], 3, 1), [3, 1, 2]);
  assert.deepStrictEqual(P.mover([1, 2, 3], 1, null), [2, 3, 1]);
  assert.deepStrictEqual(P.mover([1, 2, 3], 1, 3), [2, 1, 3]);
  assert.deepStrictEqual(P.mover([1, 2], 9, 2), [1, 9, 2]);          // vindo de outra pasta
  for (const a of [9, 1]) assert.throws(() => P.mover([1, 2], 1, a), { status: 409, message: 'a lista mudou enquanto você arrastava: tente de novo' });
  const A = [{ id: 1, pai_id: null }, { id: 2, pai_id: 1 }, { id: 3, pai_id: null }];
  const cs = [{ id: 10, pasta_id: null }, { id: 11, pasta_id: 1 }, { id: 12, pasta_id: 3 }, { id: 13, pasta_id: 2 }, { id: 14, pasta_id: 99 }, { id: 15, pasta_id: 1 }];
  assert.deepStrictEqual(P.achatar(A, cs), [13, 11, 15, 12, 10, 14]);
  assert.deepStrictEqual(P.achatar([], cs), [10, 11, 12, 13, 14, 15]);
});

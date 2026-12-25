// Conferência do fiscal no recadastramento (F145: Nova Prata NP50) — regras, sem banco e sem rede
const test = require('node:test');
const assert = require('node:assert');
const AU = require('../recadastramentoAuditoria');

test('conferência: resultado válido, observação obrigatória fora do "aprovado" e posição opcional', () => {
  assert.deepStrictEqual(AU.conferir({ resultado: 'aprovado' }), { resultado: 'aprovado', observacao: null, lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(AU.conferir({ resultado: 'aprovado', observacao: '  tudo   certo \n' }).observacao, 'tudo certo');
  assert.deepStrictEqual(AU.conferir({ resultado: 'ressalva', observacao: 'falta', lon: -51.3, lat: -29.2, precisao_m: 8 }), { resultado: 'ressalva', observacao: 'falta', lon: -51.3, lat: -29.2, precisao_m: 8 });
  assert.strictEqual(AU.conferir({ resultado: 'reprovado', observacao: 'x'.repeat(400) }).observacao.length, 400);
  for (const c of [null, undefined, 'aprovado', [], {}, { resultado: 'Aprovado' }, { resultado: 'sem' }]) assert.throws(() => AU.conferir(c), { status: 400 });
  for (const r of ['ótimo', 'Aprovado', 'sem', '']) assert.throws(() => AU.conferir({ resultado: r, observacao: 'com observação bastante' }), /resultado inválido/);
  assert.throws(() => AU.conferir({ resultado: 'ressalva' }), /diga na observação/);
  assert.throws(() => AU.conferir({ resultado: 'ressalva', observacao: ' ab  c ' }), /pelo menos 5/);          // "ab c": 4 caracteres depois de juntar os espaços
  assert.throws(() => AU.conferir({ resultado: 'reprovado', observacao: 'abcd' }), /diga na observação/);
  assert.throws(() => AU.conferir({ resultado: 'aprovado', observacao: 'x'.repeat(401) }), /passa de 400/);
  assert.throws(() => AU.conferir({ resultado: 'aprovado', lat: -29.2 }), /posição do aparelho inválida/);
});

test('chave do envio: um UUID, em minúsculas; sem chave, nulo', () => {
  assert.strictEqual(AU.conferirChave(undefined), null); assert.strictEqual(AU.conferirChave(null), null);
  assert.strictEqual(AU.conferirChave('3F2504E0-4F89-41D3-9A0C-0305E82C3301'), '3f2504e0-4f89-41d3-9a0c-0305e82c3301');
  for (const v of ['', 'abc', 123, {}, '3f2504e0-4f89-41d3-9a0c-0305e82c330', '3f2504e0-4f89-01d3-9a0c-0305e82c3301', ' 3f2504e0-4f89-41d3-9a0c-0305e82c3301'])
    assert.throws(() => AU.conferirChave(v), e => e.status === 400 && /chave da conferência inválida/.test(e.message));
});

test('resumo das conferências: conta a mais recente de cada lote e o que ficou sem conferir', () => {
  assert.deepStrictEqual(AU.resumo([], 0), { total: 0, conferidos: 0, sem: 0, por_resultado: { aprovado: 0, ressalva: 0, reprovado: 0 }, conferidos_pct: 0 });
  assert.deepStrictEqual(AU.resumo(null, 4), { total: 4, conferidos: 0, sem: 4, por_resultado: { aprovado: 0, ressalva: 0, reprovado: 0 }, conferidos_pct: 0 });
  assert.deepStrictEqual(AU.resumo([{ resultado: 'aprovado' }, { resultado: 'aprovado' }, { resultado: 'ressalva' }, { resultado: 'reprovado' }, { resultado: 'outro' }], 7),
    { total: 7, conferidos: 4, sem: 3, por_resultado: { aprovado: 2, ressalva: 1, reprovado: 1 }, conferidos_pct: 57.1 });
  assert.strictEqual(AU.resumo([{ resultado: 'aprovado' }], 3).conferidos_pct, 33.3);
  assert.strictEqual(AU.resumo([{ resultado: 'aprovado' }, { resultado: 'ressalva' }], 1).total, 2);          // nunca menos que os conferidos
});

test('conferência desatualizada: o lote mudou de etapa depois dela', () => {
  assert.strictEqual(AU.desatualizada('2026-12-24T12:00:00.001Z', '2026-12-24T12:00:00.000Z'), true);
  assert.strictEqual(AU.desatualizada('2026-12-24T12:00:00.000Z', '2026-12-24T12:00:00.000Z'), false);
  assert.strictEqual(AU.desatualizada('2026-12-24T11:00:00Z', '2026-12-24T12:00:00Z'), false);
  assert.strictEqual(AU.desatualizada(null, '2026-12-24T12:00:00Z'), false);
  assert.strictEqual(AU.desatualizada('2026-12-24T12:00:00Z', null), false);
});

test('texto do histórico e nomes: o resultado por extenso, com a observação; cabe no histórico do plano', () => {
  assert.strictEqual(AU.textoEvento({ resultado: 'aprovado', observacao: null }), 'conferência do fiscal: Aprovado');
  assert.strictEqual(AU.textoEvento({ resultado: 'ressalva', observacao: 'falta a foto' }), 'conferência do fiscal: Com ressalva — falta a foto');
  assert.ok(Math.max(...AU.IDS.map(r => AU.textoEvento({ resultado: r, observacao: 'x'.repeat(AU.OBS_MAX) }).length)) <= 500);
  assert.deepStrictEqual(AU.IDS, ['aprovado', 'ressalva', 'reprovado']);
  assert.deepStrictEqual([AU.nomeDe('reprovado'), AU.nomeDe('sem'), AU.nomeDe('qualquer')], ['Reprovado', 'Sem conferência', 'Sem conferência']);
  assert.ok(AU.RESULTADOS.concat([AU.SEM]).every(r => r.sinal && r.nome && /^#[0-9a-f]{6}$/.test(r.cor)));
  assert.strictEqual(new Set(AU.RESULTADOS.concat([AU.SEM]).map(r => r.cor)).size, 4);
});

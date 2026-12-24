/** Recadastramento, etapa 4 (F146): regras das fotos do aplicativo — node --test */
const test = require('node:test');
const assert = require('node:assert');
const F = require('../recadastramentoFotos');
const R = require('../recadastramento');

test('conferirTipo: só imagem', () => {
  for (const t of ['image/jpeg', 'image/png', 'image/webp']) assert.strictEqual(F.conferirTipo(t), t);
  for (const t of ['application/pdf', null, undefined, '', 'image/gif', 'IMAGE/JPEG'])
    assert.throws(() => F.conferirTipo(t), e => e.status === 415 && /JPEG, PNG ou WebP/.test(e.message));
  assert.deepStrictEqual(F.TIPOS, ['image/jpeg', 'image/png', 'image/webp']);
  assert.strictEqual(F.MAX_POR_ALVO, 30); assert.strictEqual(F.MAX_LISTA, 200);
});

test('descricaoDe: uma linha, 300 caracteres, vazio vira nulo', () => {
  assert.strictEqual(F.descricaoDe('  fachada \n da   frente '), 'fachada da frente');
  assert.strictEqual(F.descricaoDe(''), null); assert.strictEqual(F.descricaoDe('   '), null); assert.strictEqual(F.descricaoDe(null), null); assert.strictEqual(F.descricaoDe(undefined), null);
  assert.strictEqual(F.descricaoDe('x'.repeat(400)).length, 300); assert.strictEqual(F.descricaoDe(12), '12');
});

test('posicaoDoEnvio: campo vazio é não informado; junto com conferirPosicao, uma só coordenada não vale', () => {
  assert.deepStrictEqual(F.posicaoDoEnvio({ lon: '-51.3', lat: ' -29.2 ', precisao_m: '7' }), { lon: '-51.3', lat: '-29.2', precisao_m: '7' });
  assert.deepStrictEqual(F.posicaoDoEnvio({ lon: '', lat: '  ', precisao_m: '' }), { lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(F.posicaoDoEnvio({}), { lon: null, lat: null, precisao_m: null }); assert.deepStrictEqual(F.posicaoDoEnvio(null), { lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(R.conferirPosicao(F.posicaoDoEnvio({ lon: '-51.3', lat: '-29.2', precisao_m: '7.5' })), { lon: -51.3, lat: -29.2, precisao_m: 7.5 });
  assert.deepStrictEqual(R.conferirPosicao(F.posicaoDoEnvio({ lon: '', lat: '' })), { lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(R.conferirPosicao(F.posicaoDoEnvio({ lon: '0', lat: '0' })), { lon: 0, lat: 0, precisao_m: null });
  for (const c of [{ lon: '', lat: '-29.2' }, { lon: '-51.3', lat: '' }, { lat: '-29.2' }, { lon: '-51.3' }, { lon: 'a', lat: '-29' }])
    assert.throws(() => R.conferirPosicao(F.posicaoDoEnvio(c)), e => e.status === 400 && /posição do aparelho inválida/.test(e.message));
  // a mesma regra no corpo JSON das outras rotas: nulo numa das duas não vira zero
  assert.throws(() => R.conferirPosicao({ lon: null, lat: -29.2 }), /posição do aparelho inválida/); assert.throws(() => R.conferirPosicao({ lon: -51.3, lat: null }), /posição do aparelho inválida/);
});

test('nomeDaFoto: origem, alvo e hora de Brasília', () => {
  const t = new Date('2026-12-23T13:15:02Z');          // 10h15min02 em Brasília
  assert.strictEqual(F.nomeDaFoto({ entidade: 'lote', feicao_id: 12 }, t, 'image/jpeg'), 'recadastramento-lote-12-20261223-101502.jpg');
  assert.strictEqual(F.nomeDaFoto({ entidade: 'edificacao', feicao_id: 345 }, t, 'image/png'), 'recadastramento-edificacao-345-20261223-101502.png');
  assert.strictEqual(F.nomeDaFoto({ entidade: 'lote', feicao_id: 1 }, new Date('2026-12-24T01:00:09Z'), 'image/webp'), 'recadastramento-lote-1-20261223-220009.webp');
});

test('podeExcluir: o administrador; ou quem enviou, pelo mesmo plano, aberto', () => {
  const foto = { por_email: 'Operador@Teste.Local', plano_id: '7' }, aberto = { id: 7, situacao: 'aberto' };
  assert.strictEqual(F.podeExcluir(foto, { admin: true, email: 'outro@x' }, { id: 9, situacao: 'concluido' }), true);
  assert.strictEqual(F.podeExcluir(foto, { email: ' operador@teste.local ' }, aberto), true);
  assert.strictEqual(F.podeExcluir(foto, { email: 'OPERADOR@TESTE.LOCAL' }, aberto), true);
  assert.strictEqual(F.podeExcluir(foto, { email: 'outro@teste.local' }, aberto), false);
  assert.strictEqual(F.podeExcluir(foto, { email: 'operador@teste.local' }, { id: 7, situacao: 'concluido' }), false);
  assert.strictEqual(F.podeExcluir(foto, { email: 'operador@teste.local' }, { id: 8, situacao: 'aberto' }), false);
  assert.strictEqual(F.podeExcluir({ por_email: null, plano_id: 7 }, { email: '' }, aberto), false);
  assert.strictEqual(F.podeExcluir({ por_email: '', plano_id: 7 }, {}, aberto), false); assert.strictEqual(F.podeExcluir(foto, null, aberto), false);
});

test('offlineDoEnvio: a chave e a hora do aparelho vêm em campos soltos; sem nenhum dos dois é um envio comum', () => {
  assert.strictEqual(F.offlineDoEnvio({}), null); assert.strictEqual(F.offlineDoEnvio(null), null);
  assert.strictEqual(F.offlineDoEnvio({ offline_chave: '  ', offline_feito_em: '' }), null);          // campo vazio conta como não informado
  assert.deepStrictEqual(F.offlineDoEnvio({ offline_chave: ' abc ', offline_feito_em: ' 2026-12-24T10:00:00Z ' }), { chave: 'abc', feito_em: '2026-12-24T10:00:00Z' });
  // só um dos dois: segue para a conferência do envio adiado, que recusa (não vira envio comum)
  assert.deepStrictEqual(F.offlineDoEnvio({ offline_chave: 'abc' }), { chave: 'abc', feito_em: null });
  assert.deepStrictEqual(F.offlineDoEnvio({ offline_feito_em: '2026-12-24T10:00:00Z' }), { chave: null, feito_em: '2026-12-24T10:00:00Z' });
});

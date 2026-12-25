/** Recadastramento sem sinal (F145): regras do envio adiado — node --test */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../recadastramentoOffline');

const AGORA = Date.parse('2026-12-24T15:00:00.000Z'), CH = '3f2b8c1e-5d4a-4b6f-9a7e-0c1d2e3f4a5b';
const iso = ms => new Date(ms).toISOString();

test('conferirOffline: sem o objeto é envio comum', () => {
  assert.strictEqual(O.conferirOffline(undefined, AGORA), null);
  assert.strictEqual(O.conferirOffline(null, AGORA), null);
});

test('conferirOffline: objeto, chave e hora conferidos', () => {
  for (const ruim of ['x', '', 7, 0, true, false, [], [{ chave: CH }]]) assert.throws(() => O.conferirOffline(ruim, AGORA), e => e.status === 400 && e.message === 'envio adiado inválido');
  const ok = O.conferirOffline({ chave: CH.toUpperCase(), feito_em: '2026-12-24T09:30:15.250-03:00' }, AGORA);
  assert.deepStrictEqual(ok, { chave: CH, feito_em: '2026-12-24T12:30:15.250Z', forcar: false });
  for (const ch of [undefined, null, '', 7, 'abc', CH.slice(1), CH + '0', CH.replace(/-/g, ''), '3f2b8c1e-5d4a-0b6f-9a7e-0c1d2e3f4a5b', '3f2b8c1e-5d4a-4b6f-7a7e-0c1d2e3f4a5b', ' ' + CH])
    assert.throws(() => O.conferirOffline({ chave: ch, feito_em: iso(AGORA) }, AGORA), e => e.status === 400 && e.message === 'chave do envio adiado inválida', String(ch));
  for (const h of [undefined, null, '', 1798124400000, '2026-12-24', '2026-12-24T12:30:15', '24/12/2026 12:30', '2026-12-24T12:30:15.2500Z', '2026-13-45T12:30:15Z', 'x2026-12-24T12:30:15Z'])
    assert.throws(() => O.conferirOffline({ chave: CH, feito_em: h }, AGORA), e => e.status === 400 && e.message === 'hora do registro inválida', String(h));
  assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: '2026-12-24T12:30:15Z' }, AGORA).feito_em, '2026-12-24T12:30:15.000Z');
});

test('conferirOffline: forcar só com true', () => {
  assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: iso(AGORA), forcar: true }, AGORA).forcar, true);
  for (const f of [undefined, false, 1, 'true', 'sim', {}]) assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: iso(AGORA), forcar: f }, AGORA).forcar, false);
});

test('conferirOffline: relógio adiantado e marcação velha', () => {
  assert.strictEqual(O.ADIANTO_MAX_MS, 300000); assert.strictEqual(O.ATRASO_MAX_DIAS, 30);
  // adiantada até 5 min vale como "agora" (a hora do fato nunca fica no futuro)
  assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: iso(AGORA + 1) }, AGORA).feito_em, iso(AGORA));
  assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: iso(AGORA + 300000) }, AGORA).feito_em, iso(AGORA));
  assert.throws(() => O.conferirOffline({ chave: CH, feito_em: iso(AGORA + 300001) }, AGORA), e => e.status === 400 && /hora do aparelho está adiantada/.test(e.message));
  // no passado vale a hora do aparelho, até 30 dias
  assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: iso(AGORA - 1) }, AGORA).feito_em, iso(AGORA - 1));
  assert.strictEqual(O.conferirOffline({ chave: CH, feito_em: iso(AGORA - 30 * 86400000) }, AGORA).feito_em, iso(AGORA - 30 * 86400000));
  assert.throws(() => O.conferirOffline({ chave: CH, feito_em: iso(AGORA - 30 * 86400000 - 1) }, AGORA), e => e.status === 400 && e.message === 'registro feito há mais de 30 dias: não é mais aceito');
});

test('conflito: só quando o lote foi alterado depois da hora da marcação', () => {
  const f = '2026-12-24T12:00:00.000Z';
  assert.strictEqual(O.conflito(null, f), false); assert.strictEqual(O.conflito(undefined, f), false);
  assert.strictEqual(O.conflito(new Date('2026-12-24T11:59:59.999Z'), f), false);
  assert.strictEqual(O.conflito(new Date(f), f), false);          // a marcação anterior da mesma fila
  assert.strictEqual(O.conflito(new Date('2026-12-24T12:00:00.001Z'), f), true);
  assert.strictEqual(O.conflito('2026-12-25T00:00:00Z', f), true);
});

test('conferirChave: a chave do envio com rede é opcional; quando vem, tem de ser um UUID', () => {
  const k = '3f2b8c1e-5a7d-4e9b-8c2f-1a2b3c4d5e6f';
  assert.strictEqual(O.conferirChave(undefined), null); assert.strictEqual(O.conferirChave(null), null);
  assert.strictEqual(O.conferirChave(''), null); assert.strictEqual(O.conferirChave('   '), null);          // campo vazio do formulário conta como não informado
  assert.strictEqual(O.conferirChave(k), k); assert.strictEqual(O.conferirChave(' ' + k.toUpperCase() + ' '), k);
  for (const ruim of ['abc', k + '0', k.slice(1), '3f2b8c1e-5a7d-0e9b-8c2f-1a2b3c4d5e6f', '3f2b8c1e-5a7d-4e9b-7c2f-1a2b3c4d5e6f', 0, 123, {}])
    assert.throws(() => O.conferirChave(ruim), e => e.status === 400 && e.message === 'chave do envio inválida', String(ruim));
});

/**
 * Recadastramento, etapa 1 — regras do plano de trabalho (F142) (node --test). Sem banco: as rotas são conferidas no teste de
 * API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const R = require('../recadastramento');

test('etapas: cinco, com cor, na ordem da progressão e o desvio por último', () => {
  assert.deepStrictEqual(R.IDS, ['pendente', 'visitado', 'vetorizado', 'recadastrado', 'sem_acesso']);
  R.ETAPAS.forEach(e => assert.match(e.cor, /^#[0-9a-f]{6}$/));
});

test('conferirPlano: nome, e-mail em minúsculas, prazo e situação', () => {
  const o = R.conferirPlano({ nome: '  Setor  Centro ', recadastrador_email: ' Campo1@Pref.Teste ', prazo: '2027-02-28', descricao: '  quadras 1 a 9 ' });
  assert.deepStrictEqual(o, { nome: 'Setor Centro', descricao: 'quadras 1 a 9', recadastrador_email: 'campo1@pref.teste', prazo: '2027-02-28', situacao: 'aberto' });
  assert.strictEqual(R.conferirPlano({ nome: 'ab', recadastrador_email: 'a@b.co', situacao: 'concluido' }).situacao, 'concluido');
  assert.strictEqual(R.conferirPlano({ nome: 'ab', recadastrador_email: 'a@b.co', prazo: '' }).prazo, null);
  for (const [c, m] of [[{ nome: 'a', recadastrador_email: 'a@b.co' }, /nome/], [{ nome: 'ab' }, /e-mail de login/], [{ nome: 'ab', recadastrador_email: 'a@b' }, /inválido/],
                        [{ nome: 'ab', recadastrador_email: 'a@b.co', situacao: 'cancelado' }, /situação/], [{ nome: 'ab', recadastrador_email: 'a@b.co', prazo: '2027-02-30' }, /não existe/],
                        [{ nome: 'ab', recadastrador_email: 'a@b.co', prazo: '28/02/2027' }, /AAAA-MM-DD/], [null, /envie/]])
    assert.throws(() => R.conferirPlano(c), m);
});

test('conferirEtapa: etapa, observação e posição do aparelho', () => {
  assert.deepStrictEqual(R.conferirEtapa({ etapa: 'visitado' }), { etapa: 'visitado', observacao: null, lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(R.conferirEtapa({ etapa: 'sem_acesso', observacao: ' portão fechado ', lon: '-51.3', lat: -29.2, precisao_m: 8 }),
    { etapa: 'sem_acesso', observacao: 'portão fechado', lon: -51.3, lat: -29.2, precisao_m: 8 });
  assert.throws(() => R.conferirEtapa({ etapa: 'feito' }), /etapa inválida/);
  assert.throws(() => R.conferirEtapa({ etapa: 'visitado', lon: 200, lat: 0 }), /posição/);
  assert.throws(() => R.conferirEtapa({ etapa: 'visitado', lon: -51 }), /posição/);
  assert.throws(() => R.conferirEtapa({ etapa: 'visitado', lon: -51, lat: -29, precisao_m: -1 }), /precisão/);
});

test('idsDe: positivos, sem repetir, até o limite', () => {
  assert.deepStrictEqual(R.idsDe([3, '3', 7, 1]), [3, 7, 1]);
  assert.throws(() => R.idsDe([]), /informe/);
  assert.throws(() => R.idsDe([0]), /inválido/);
  assert.throws(() => R.idsDe(['1;2']), /inválido/);
  assert.throws(() => R.idsDe(Array.from({ length: R.MAX_LOTES + 1 }, (_, i) => i + 1)), /no máximo/);
  assert.strictEqual(R.idsDe(Array.from({ length: R.MAX_LOTES }, (_, i) => i + 1)).length, R.MAX_LOTES);
});

test('mesmoEmail: sem distinguir maiúsculas nem espaços; vazio nunca confere', () => {
  assert.ok(R.mesmoEmail('A@B.co', ' a@b.CO '));
  assert.ok(!R.mesmoEmail('a@b.co', 'c@b.co'));
  assert.ok(!R.mesmoEmail('', ''));
  assert.ok(!R.mesmoEmail(null, null));
});

test('resumo: as cinco etapas, total, iniciados e percentuais', () => {
  const r = R.resumo([{ etapa: 'pendente', n: 5 }, { etapa: 'recadastrado', n: '3' }, { etapa: 'sem_acesso', n: 2 }, { etapa: 'outra', n: 9 }]);
  assert.deepStrictEqual(r, { total: 10, por_etapa: { pendente: 5, visitado: 0, vetorizado: 0, recadastrado: 3, sem_acesso: 2 }, recadastrados_pct: 30, iniciados: 5, iniciados_pct: 50 });
  assert.deepStrictEqual(R.resumo([]).por_etapa, { pendente: 0, visitado: 0, vetorizado: 0, recadastrado: 0, sem_acesso: 0 });
  assert.strictEqual(R.resumo(null).recadastrados_pct, 0);
  assert.strictEqual(R.resumo([{ etapa: 'recadastrado', n: 1 }, { etapa: 'pendente', n: 2 }]).recadastrados_pct, 33.3);
});

test('serie: acumulado por dia de Brasília, do início ao fim', () => {
  // 21/12 às 01h UTC ainda é 20/12 em Brasília (UTC−3)
  const s = R.serie([
    { iniciado_em: '2026-12-21T01:00:00Z', recadastrado_em: null },
    { iniciado_em: '2026-12-21T15:00:00Z', recadastrado_em: '2026-12-23T12:00:00Z' },
    { iniciado_em: null, recadastrado_em: null },
  ], '2026-12-20T13:00:00Z', '2026-12-23T20:00:00Z');
  assert.deepStrictEqual(s, [
    { dia: '2026-12-20', iniciados: 1, recadastrados: 0 }, { dia: '2026-12-21', iniciados: 2, recadastrados: 0 },
    { dia: '2026-12-22', iniciados: 2, recadastrados: 0 }, { dia: '2026-12-23', iniciados: 2, recadastrados: 1 }]);
  // acontecimento anterior ao início (relógio de outro aparelho) entra no primeiro dia
  assert.deepStrictEqual(R.serie([{ iniciado_em: '2026-12-01T12:00:00Z' }], '2026-12-20T13:00:00Z', '2026-12-20T14:00:00Z'), [{ dia: '2026-12-20', iniciados: 1, recadastrados: 0 }]);
  // mais de 400 dias: de 7 em 7, sempre com o último dia
  const l = R.serie([], '2025-01-01T12:00:00Z', '2026-12-31T12:00:00Z');
  assert.strictEqual(l[0].dia, '2025-01-01'); assert.strictEqual(l[1].dia, '2025-01-08'); assert.strictEqual(l[l.length - 1].dia, '2026-12-31');
});

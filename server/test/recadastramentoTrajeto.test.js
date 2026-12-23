/**
 * Recadastramento, etapa 3 — trajeto do aparelho durante o preenchimento do BIC (F144) (node --test). Sem banco: as rotas são
 * conferidas no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const T = require('../recadastramentoTrajeto');

const AGORA = new Date('2026-12-23T15:00:00Z');
const iso = s => new Date(AGORA.getTime() + s * 1000).toISOString();
const pt = (s, lon = -51.3, lat = -29.2, prec = 5) => ({ lon, lat, precisao_m: prec, em: iso(s) });

test('conferirPontos: ordena pela hora, converte e conta os ignorados', () => {
  const r = T.conferirPontos([pt(-10, '-51.30001', -29.2, '7.5'), pt(-30), { lon: -51.31, lat: -29.21, em: AGORA.getTime() - 20000 }], AGORA, null);
  assert.deepStrictEqual(r.pontos.map(p => [p.lon, p.lat, p.precisao_m, p.em.toISOString()]),
    [[-51.3, -29.2, 5, iso(-30)], [-51.31, -29.21, null, iso(-20)], [-51.30001, -29.2, 7.5, iso(-10)]]);
  assert.strictEqual(r.ignorados, 0);
  assert.ok(r.pontos[0].em instanceof Date);
});

test('conferirPontos: intervalo mínimo entre pontos e em relação ao último já gravado', () => {
  const r = T.conferirPontos([pt(-10), pt(-9.5), pt(-9), pt(-8.999), pt(-7)], AGORA, null);
  assert.deepStrictEqual(r.pontos.map(p => p.em.toISOString()), [iso(-10), iso(-9), iso(-7)]);
  assert.strictEqual(r.ignorados, 2);
  // reenvio do mesmo lote de pontos (a resposta do servidor se perdeu): nada entra de novo
  const ult = new Date(iso(-7)).getTime();
  assert.deepStrictEqual(T.conferirPontos([pt(-10), pt(-9), pt(-7)], AGORA, ult), { pontos: [], ignorados: 3 });
  assert.deepStrictEqual(T.conferirPontos([pt(-7), pt(-6.5), pt(-6)], AGORA, ult).pontos.map(p => p.em.toISOString()), [iso(-6)]);
  assert.strictEqual(T.conferirPontos([pt(-6.001)], AGORA, ult).pontos.length, 0);
  assert.strictEqual(T.conferirPontos([pt(-5)], AGORA, String(ult)).pontos.length, 1);          // o último pode vir como texto
});

test('conferirPontos: hora do aparelho fora da janela não entra', () => {
  const dia = 24 * 3600;
  const r = T.conferirPontos([pt(-dia - 1), pt(-dia), pt(0), pt(300), pt(301)], AGORA, null);
  assert.deepStrictEqual(r.pontos.map(p => p.em.toISOString()), [iso(-dia), iso(0), iso(300)]);
  assert.strictEqual(r.ignorados, 2);
  assert.strictEqual(T.conferirPontos([pt(0)], AGORA.getTime(), null).pontos.length, 1);          // "agora" em milissegundos também vale
});

test('conferirPontos: recusas', () => {
  const erroDe = (l, m) => assert.throws(() => T.conferirPontos(l, AGORA, null), e => e.status === 400 && m.test(e.message));
  erroDe(null, /envie os pontos/); erroDe([], /envie os pontos/); erroDe({ pontos: 1 }, /envie os pontos/); erroDe('abc', /envie os pontos/); erroDe({ length: 1, 0: pt(0) }, /envie os pontos/);
  erroDe(Array.from({ length: T.MAX_ENVIO + 1 }, (_, i) => pt(-i * 2)), /no máximo 200 pontos/);
  assert.strictEqual(T.conferirPontos(Array.from({ length: T.MAX_ENVIO }, (_, i) => pt(-i * 2)), AGORA, null).pontos.length, 200);
  erroDe([pt(0), null], /ponto 2 sem posição/); erroDe([{ lat: -29, em: iso(0) }], /ponto 1 sem posição/); erroDe([{ lon: -51, em: iso(0) }], /ponto 1 sem posição/); erroDe(['x'], /ponto 1 sem posição/);
  erroDe([pt(0, 181)], /posição do aparelho inválida/); erroDe([pt(0, -51, -91)], /posição do aparelho inválida/); erroDe([pt(0, 'a')], /posição do aparelho inválida/);
  erroDe([pt(0, -51, -29, -1)], /precisão/);
  erroDe([{ lon: -51, lat: -29 }], /ponto 1 sem a hora/); erroDe([{ lon: -51, lat: -29, em: 'ontem' }], /sem a hora/); erroDe([pt(0), { lon: -51, lat: -29, em: {} }], /ponto 2 sem a hora/);
  erroDe([{ lon: -51, lat: -29, em: null }], /sem a hora/); erroDe([{ lon: -51, lat: -29, em: true }], /sem a hora/);
});

test('distancia: haversine em metros', () => {
  // 1 grau de latitude sobre o mesmo meridiano = raio × π/180
  assert.ok(Math.abs(T.distancia({ lon: -51, lat: -29 }, { lon: -51, lat: -30 }) - 6371008.8 * Math.PI / 180) < 1e-6);
  // 0,001 grau de longitude na latitude −29,2
  const d = T.distancia({ lon: -51.3, lat: -29.2 }, { lon: -51.299, lat: -29.2 });
  assert.ok(Math.abs(d - 6371008.8 * Math.PI / 180 * 0.001 * Math.cos(29.2 * Math.PI / 180)) < 0.001, String(d));
  assert.strictEqual(T.distancia({ lon: -51, lat: -29 }, { lon: -51, lat: -29 }), 0);
  assert.ok(Math.abs(T.distancia({ lon: 0, lat: 0 }, { lon: 180, lat: 0 }) - 6371008.8 * Math.PI) < 1e-3);          // meia volta
});

test('visitas: por pessoa e lote, cortadas pela pausa; mais recente primeiro', () => {
  const l = (lote, email, s, lon, lat, prec) => ({ lote_id: String(lote), por_email: email, lon, lat, precisao_m: prec, em: iso(s) });
  const passo = 0.00001;   // ~1,11 m de latitude
  const v = T.visitas([
    l(7, 'A@x.co', -3000, -51.3, -29.2, 5), l(7, 'a@x.co', -2990, -51.3, -29.2 + passo, 6), l(7, 'a@x.co', -2980, -51.3, -29.2 + 2 * passo, null),
    l(7, 'a@x.co', -2980 + 900, -51.3, -29.2, 4),                // exatamente 15 min depois: ainda a mesma visita
    l(7, 'a@x.co', -2080 + 901, -51.3, -29.2, 4),                // 15 min e 1 s depois: outra visita
    l(7, 'b@x.co', -2985, -51.4, -29.3, 9), l(9, 'a@x.co', -2975, -51.5, -29.4, 3),
  ]);
  assert.deepStrictEqual(v.map(x => [x.lote_id, x.por_email, x.pontos, x.duracao_s, x.inicio]),
    [[7, 'a@x.co', 1, 0, iso(-1179)], [9, 'a@x.co', 1, 0, iso(-2975)], [7, 'b@x.co', 1, 0, iso(-2985)], [7, 'a@x.co', 4, 920, iso(-3000)]]);
  const longa = v[3], m = 6371008.8 * Math.PI / 180 * passo;
  assert.strictEqual(longa.fim, iso(-2080));
  assert.strictEqual(longa.comprimento_m, Math.round(4 * m * 10) / 10);          // dois passos para o norte e a volta
  assert.deepStrictEqual(longa.linha[0], [-51.3, -29.2, iso(-3000), 5]);
  assert.deepStrictEqual(longa.linha[2], [-51.3, -29.2 + 2 * passo, iso(-2980), null]);
  assert.strictEqual(v[0].comprimento_m, 0);
  assert.deepStrictEqual(T.visitas([]), []); assert.deepStrictEqual(T.visitas(null), []);
  // pontos fora de ordem dão a mesma coisa
  const desord = T.visitas([l(7, 'a@x.co', -10, -51.3, -29.2 + passo, 1), l(7, 'a@x.co', -20, -51.3, -29.2, 1)]);
  assert.deepStrictEqual([desord.length, desord[0].inicio, desord[0].fim, desord[0].duracao_s, desord[0].comprimento_m], [1, iso(-20), iso(-10), 10, Math.round(m * 10) / 10]);
  // mesma hora de início: o lote menor primeiro
  assert.deepStrictEqual(T.visitas([l(9, 'a@x.co', 0, 0, 0, 1), l(7, 'a@x.co', 0, 0, 0, 1)]).map(x => x.lote_id), [7, 9]);
});

test('filtros: lote e período em dias de Brasília', () => {
  assert.deepStrictEqual(T.filtros({}), { lote: null, de: null, ate: null });
  assert.deepStrictEqual(T.filtros(null), { lote: null, de: null, ate: null });
  assert.deepStrictEqual(T.filtros({ lote: '', de: '', ate: '' }), { lote: null, de: null, ate: null });
  const f = T.filtros({ lote: '18217', de: '2026-12-22', ate: '2026-12-23' });
  assert.deepStrictEqual([f.lote, f.de.toISOString(), f.ate.toISOString()], [18217, '2026-12-22T03:00:00.000Z', '2026-12-24T03:00:00.000Z']);
  const um = T.filtros({ de: '2026-12-23', ate: '2026-12-23' });          // um dia só
  assert.strictEqual(um.ate.getTime() - um.de.getTime(), 24 * 3600 * 1000);
  for (const [q, m] of [[{ lote: '0' }, /lote inválido/], [{ lote: '1;2' }, /lote inválido/], [{ lote: '-3' }, /lote inválido/], [{ de: '23/12/2026' }, /data inválida/], [{ ate: '2026-02-30' }, /data inválida/],
                        [{ de: '2026-13-01' }, /data inválida/], [{ de: '2026-12-24', ate: '2026-12-23' }, /termina antes/]])
    assert.throws(() => T.filtros(q), e => e.status === 400 && m.test(e.message));
});

test('limites declarados', () => {
  assert.deepStrictEqual([T.MAX_ENVIO, T.MIN_INTERVALO_MS, T.ATRASO_MAX_MS, T.ADIANTO_MAX_MS, T.MAX_DIA, T.PAUSA_VISITA_MS, T.MAX_LEITURA], [200, 1000, 86400000, 300000, 5000, 900000, 20000]);
});

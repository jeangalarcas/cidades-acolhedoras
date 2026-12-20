const test = require('node:test');
const assert = require('node:assert');
const A = require('../auditoria');
const R = require('../routes/auditoria');

const req = (o) => Object.assign({ method: 'GET', originalUrl: '/api/x', headers: {}, socket: { remoteAddress: '::ffff:10.0.0.5' } }, o);

test('IP: primeiro endereço de X-Forwarded-For, senão o da conexão; a cadeia inteira fica para conferência', () => {
  assert.strictEqual(A._t.ipDe(req({ headers: { 'x-forwarded-for': ' 200.1.2.3 , 10.1.1.1' } })), '200.1.2.3');
  assert.strictEqual(A._t.ipDe(req()), '10.0.0.5');
  assert.strictEqual(A._t.ipDe(req({ socket: {} , ip: undefined })), null);
  assert.strictEqual(A._t.cadeiaDe(req({ headers: { 'x-forwarded-for': '200.1.2.3, 10.1.1.1' } })), '200.1.2.3,10.1.1.1 | 10.0.0.5');
  assert.strictEqual(A._t.cadeiaDe(req()), ' | 10.0.0.5');
  assert.strictEqual(A._t.cadeiaDe(req({ headers: { 'x-forwarded-for': '9'.repeat(300) } })).length, 200 + 3 + 8);
  assert.strictEqual(A._t.ipDe(req({ headers: { 'x-forwarded-for': '1'.repeat(100) } })).length, 64);
});

test('recurso: só o caminho, sem a consulta (que pode trazer CPF ou busca); /health fica de fora', () => {
  assert.strictEqual(A._t.recursoDe(req({ originalUrl: '/api/cadastro/4307906/pessoas?cpf=52998224725&q=Maria' })), '/api/cadastro/4307906/pessoas');
  assert.strictEqual(A._t.recursoDe(req({ originalUrl: '/' + 'a'.repeat(400) })).length, 300);
  assert.strictEqual(A._t.ignorar(req({ originalUrl: '/health?x=1' })), true);
  assert.strictEqual(A._t.ignorar(req({ originalUrl: '/api/health' })), false);
});

test('linha: autenticado com usuário e e-mail, público sem eles; duração em ms; nunca corpo nem token', () => {
  const r = req({ originalUrl: '/api/p?token=x', headers: { authorization: 'Bearer segredo' }, body: { senha: 'x' }, usuario: { id: 'u1', email: 'Fulano@Pref.GOV.br', admin: true } });
  const l = A._t.linha(r, { statusCode: 201 }, 0n, 12_400_000n);
  assert.deepStrictEqual(Object.keys(l).sort(), ['autenticado', 'duracao_ms', 'em', 'email', 'ip', 'ip_cadeia', 'metodo', 'recurso', 'status', 'usuario_id'].sort());
  assert.strictEqual(l.duracao_ms, 12); assert.strictEqual(l.status, 201); assert.strictEqual(l.autenticado, true);
  assert.strictEqual(l.email, 'fulano@pref.gov.br'); assert.strictEqual(l.usuario_id, 'u1'); assert.strictEqual(l.recurso, '/api/p');
  assert.ok(!JSON.stringify(l).includes('segredo') && !JSON.stringify(l).includes('senha'));
  const p = A._t.linha(req(), { statusCode: 404 }, 5_000_000n, 5_400_000n);
  assert.strictEqual(p.autenticado, false); assert.strictEqual(p.email, null); assert.strictEqual(p.usuario_id, null); assert.strictEqual(p.duracao_ms, 0);
});

test('filtros da consulta: datas no dia de Brasília, status por código ou classe, curingas do usuário neutralizados', () => {
  const f = R._filtros({ de: '2026-12-01', ate: '2026-12-20', email: 'a_b%', status: '4xx', metodo: 'post', recurso: '/api/cad', autenticado: 'nao' });
  assert.match(f.where, /em >= \(\$1::date\)::timestamp AT TIME ZONE 'America\/Sao_Paulo'/);
  assert.match(f.where, /em < \(\(\$2::date \+ 1\)::timestamp AT TIME ZONE 'America\/Sao_Paulo'\)/);
  assert.deepStrictEqual(f.args, ['2026-12-01', '2026-12-20', '%a\\_b\\%%', 'POST', 400, 499, '%/api/cad%']);
  assert.match(f.where, /NOT autenticado/);
  assert.deepStrictEqual(R._filtros({ status: '404' }).args, [404]);
  assert.strictEqual(R._filtros({}).where, '');
  assert.match(R._filtros({ autenticado: 'sim' }).where, /WHERE autenticado$/);
  for (const q of [{ de: '20-12-2026' }, { ate: '2026-13-45' }, { status: '4x' }, { status: '600' }, { metodo: 'TRACE' }, { autenticado: 'talvez' }])
    assert.throws(() => R._filtros(q), e => e.status === 400, JSON.stringify(q));
});

test('CSV: texto entre aspas, aspas dobradas e sem começar fórmula na planilha', () => {
  assert.strictEqual(R._celula('a"b'), '"a""b"');
  assert.strictEqual(R._celula('=CMD()'), '"\'=CMD()"');
  assert.strictEqual(R._celula('-1'), '"\'-1"');
  assert.strictEqual(R._celula(null), '""');
  assert.strictEqual(R._celula(new Date('2026-12-20T10:00:00Z')), '"2026-12-20T10:00:00.000Z"');
});

test('padrões: prazo de 180 dias (6 meses) e limite de 200 mil registros', () => { assert.strictEqual(A.RETENCAO_PADRAO, 180); assert.strictEqual(A.MAX_LINHAS_PADRAO, 200000); });

const test = require('node:test');
const assert = require('node:assert');
const A = require('../routes/autocadastro');
const auth = require('../auth');
const P = require('../permissoes');

test('configuração do autocadastro: padrão e conferência', () => {
  assert.deepStrictEqual(A._t.PADRAO, { habilitado: false, perfil_id: null, limite_por_ip: 1, periodo_dias: 30 });
  assert.deepStrictEqual(A._t.conferirConfig({ habilitado: true, perfil_id: '3', limite_por_ip: 2, periodo_dias: 30 }), { habilitado: true, perfil_id: 3, limite_por_ip: 2, periodo_dias: 30 });
  assert.deepStrictEqual(A._t.conferirConfig({ habilitado: false, perfil_id: '', limite_por_ip: 1, periodo_dias: 365 }), { habilitado: false, perfil_id: null, limite_por_ip: 1, periodo_dias: 365 });
  for (const [b, msg] of [[{ habilitado: 'sim', limite_por_ip: 1, periodo_dias: 30 }, /aberto/], [{ habilitado: true, limite_por_ip: 1, periodo_dias: 30 }, /escolha o perfil/],
                          [{ habilitado: false, limite_por_ip: 0, periodo_dias: 30 }, /1 a 100/], [{ habilitado: false, limite_por_ip: 101, periodo_dias: 30 }, /1 a 100/],
                          [{ habilitado: false, limite_por_ip: 1.5, periodo_dias: 30 }, /1 a 100/], [{ habilitado: false, limite_por_ip: 1, periodo_dias: 0 }, /1 a 365/],
                          [{ habilitado: false, limite_por_ip: 1, periodo_dias: 366 }, /1 a 365/], [{ habilitado: false, limite_por_ip: 1, periodo_dias: 30, perfil_id: -2 }, /perfil inválido/], [null, /aberto/]])
    assert.throws(() => A._t.conferirConfig(b), e => e.status === 400 && msg.test(e.message), JSON.stringify(b));
  assert.match(A._t.RESPOSTA, /Se este e-mail ainda não tem cadastro/);
});

test('autocadastro: só o município do cadastro e o registro de acessos', () => {
  const u = { id: 'x', autocadastro: true, municipio: 4307906 };
  assert.strictEqual(auth._autocadastroPode({ params: { ibge: '4307906' }, baseUrl: '/api/cadastro' }, u), true);
  assert.strictEqual(auth._autocadastroPode({ params: { ibge: '4314902' }, baseUrl: '/api/cadastro' }, u), false);
  assert.strictEqual(auth._autocadastroPode({ params: { ibge: '04307906' }, baseUrl: '/api/cadastro' }, u), false);
  assert.strictEqual(auth._autocadastroPode({ params: { ibge: '4307906' }, baseUrl: '/api/cadastro' }, { autocadastro: true, municipio: null }), false);
  assert.strictEqual(auth._autocadastroPode({ params: {}, baseUrl: '/api/acessos' }, u), true);
  for (const b of ['/api/registro', '/api/push', '/api/usuarios', '/api/auditoria', '']) assert.strictEqual(auth._autocadastroPode({ params: {}, baseUrl: b }, u), false, b);
});

test('autocadastro: acesso só pelo perfil e só no município do cadastro', async () => {
  const u = { id: 'x', email: 'a@b.cc', admin: false, autocadastro: true, municipio: 4307906 };
  assert.deepStrictEqual(await P.acessoDe(u, 4314902), { admin: false, perfil: null, recursos: [] });
});

test('origem do autocadastro vem só do app_metadata, e administrador não fica preso', async () => {
  const antes = global.fetch, url = process.env.SUPABASE_URL, chave = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_URL = 'http://auth.teste'; process.env.SUPABASE_ANON_KEY = 'anon-teste';
  let corpo;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => corpo });
  try {
    corpo = { id: 'z1', email: 'z@x.cc', app_metadata: { origem: 'autocadastro', municipio: 4307906 } };
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-ac1-' + Date.now()), { id: 'z1', email: 'z@x.cc', admin: false, autocadastro: true, municipio: 4307906 });
    corpo = { id: 'z2', email: 'z@x.cc', app_metadata: { origem: 'autocadastro', municipio: 'x' } };
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-ac2-' + Date.now()), { id: 'z2', email: 'z@x.cc', admin: false, autocadastro: true, municipio: null });
    corpo = { id: 'z3', email: 'z@x.cc', app_metadata: { origem: 'autocadastro', municipio: 4307906, role: 'admin' } };
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-ac3-' + Date.now()), { id: 'z3', email: 'z@x.cc', admin: true });
    corpo = { id: 'z4', email: 'z@x.cc', app_metadata: {}, user_metadata: { origem: 'autocadastro', municipio: 4307906 } };   // user_metadata a pessoa muda sozinha: não vale
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-ac4-' + Date.now()), { id: 'z4', email: 'z@x.cc', admin: false });
  } finally { global.fetch = antes;
    if (url == null) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = url;
    if (chave == null) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = chave; }
});

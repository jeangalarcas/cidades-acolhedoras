const test = require('node:test');
const assert = require('node:assert');
const P = require('../permissoes');
const cad = require('../routes/cadastro');
const U = require('../routes/usuarios');
const auth = require('../auth');

test('toda camada editável do cadastro tem a sua permissão de edição', () => {
  assert.deepStrictEqual(Object.keys(P.CAMADAS_EDICAO).sort(), Object.keys(cad.CAMADAS).sort());
  for (const c of Object.keys(cad.CAMADAS)) assert.ok(P.RECURSOS['edicao:' + c], c);
});

test('recursos e o que vale sem perfil', () => {
  assert.deepStrictEqual(P.SEM_PERFIL, ['pesquisa', 'arquivos', 'auditoria']);
  assert.deepStrictEqual(P.TODOS.slice(0, 6), ['pesquisa', 'arquivos', 'arquivos_gravar', 'auditoria', 'equipes', 'configuracao']);
  assert.strictEqual(P.TODOS.length, 6 + Object.keys(P.CAMADAS_EDICAO).length + 12);
  assert.deepStrictEqual(P.TODOS.slice(-10), ['maquetes_gravar', 'bim_gravar', 'locacionais', 'locacionais_decidir', 'recadastramento_fiscal', 'patrimonio_gravar', 'arborizacao_gravar', 'iluminacao_gravar', 'cemiterios_gravar', 'camadas_gravar']);
  assert.ok(!P.SEM_PERFIL.includes('recadastramento_fiscal'));          // fiscal do recadastramento só com a permissão no perfil (F145, NP50)
  assert.ok(!P.SEM_PERFIL.includes('camadas_gravar'));                  // gravar camadas do município só com a permissão no perfil (F035)
});

test('administrador pode tudo sem ler o banco; sem usuário, nada', async () => {
  const a = await P.acessoDe({ id: 'a', email: 'adm@x', admin: true }, 4307906);
  assert.deepStrictEqual(a, { admin: true, perfil: null, recursos: P.TODOS });
  assert.deepStrictEqual(await P.acessoDe(null, 4307906), { admin: false, perfil: null, recursos: [] });
});

test('recurso desconhecido: só o administrador passa (a rota responde 400)', async () => {
  assert.strictEqual(await P.pode({ usuario: { admin: true } }, 4307906, 'edicao:inexistente'), true);
  assert.strictEqual(await P.pode({ usuario: { admin: false, email: 'b@x' } }, 4307906, 'edicao:inexistente'), false);
  assert.strictEqual(await P.pode({ usuario: null }, 4307906, 'edicao:inexistente'), false);
});

test('conferir perfil: nome, descrição e permissões', () => {
  assert.deepStrictEqual(P.conferirPerfil({ nome: '  Fiscal   de obras ', descricao: ' d ', permissoes: { pesquisa: true, arquivos: false, 'edicao:lotes': true } }),
    { nome: 'Fiscal de obras', descricao: 'd', permissoes: { pesquisa: true, 'edicao:lotes': true } });
  assert.strictEqual(P.conferirPerfil({ nome: 'Ab', permissoes: {} }).descricao, null);
  assert.strictEqual(P.conferirPerfil({ nome: 'Ab', descricao: 'x'.repeat(400), permissoes: {} }).descricao.length, 300);
  for (const [b, msg] of [[{ nome: 'A', permissoes: {} }, /2 a 80/], [{ nome: 'x'.repeat(81), permissoes: {} }, /2 a 80/], [{ nome: 'Ab' }, /informe as permissões/],
                          [{ nome: 'Ab', permissoes: [] }, /informe as permissões/], [{ nome: 'Ab', permissoes: { painel: true } }, /desconhecida: painel/],
                          [{ nome: 'Ab', permissoes: { pesquisa: 'sim' } }, /verdadeiro ou falso/], [null, /2 a 80/]])
    assert.throws(() => P.conferirPerfil(b), e => e.status === 400 && msg.test(e.message), JSON.stringify(b));
});

test('mensagem da recusa diz o que o perfil não permite', () => {
  assert.strictEqual(P.texto403('edicao:lotes'), 'seu perfil neste município não permite: editar lotes (incluir, corrigir, excluir, restaurar, importar e mesclar)');
  assert.strictEqual(P.texto403('arquivos_gravar'), 'seu perfil neste município não permite: anexar e excluir arquivos do cadastro');
});

test('código IBGE da rota', () => {
  assert.strictEqual(P.ibgeDe({ params: { ibge: '4307906' } }), 4307906);
  for (const v of ['430790', '43079061', 'abc', undefined]) assert.throws(() => P.ibgeDe({ params: { ibge: v } }), e => e.status === 400);
});

test('usuário do Supabase Auth na saída da gestão de usuários', () => {
  const fut = new Date(Date.now() + 3600e3).toISOString(), pas = new Date(Date.now() - 3600e3).toISOString();
  const base = { id: 'u1', email: 'a@b.c', created_at: 'c', last_sign_in_at: 'l', invited_at: 'i', email_confirmed_at: 'e', app_metadata: { role: 'admin' }, user_metadata: { nome: 'Ana' } };
  assert.deepStrictEqual(U._t.usuarioSaida(Object.assign({}, base, { banned_until: fut })),
    { id: 'u1', email: 'a@b.c', nome: 'Ana', criado_em: 'c', ultimo_acesso: 'l', convidado_em: 'i', confirmado: true, inativo: true, admin: true, autocadastro: null });
  const s = U._t.usuarioSaida(Object.assign({}, base, { banned_until: pas, app_metadata: { role: 'usuario' }, user_metadata: { name: 'Bia' }, email_confirmed_at: null }));
  assert.strictEqual(s.inativo, false); assert.strictEqual(s.admin, false); assert.strictEqual(s.nome, 'Bia'); assert.strictEqual(s.confirmado, false);
  assert.strictEqual(U._t.usuarioSaida({ id: 'x' }).nome, null);
  assert.ok(U._t.EMAIL.test('nome@prefeitura.rs.gov.br')); assert.ok(!U._t.EMAIL.test('sem-arroba')); assert.ok(!U._t.EMAIL.test('a@b'));
  assert.ok(U._t.UUID.test('11111111-1111-4111-8111-111111111111')); assert.ok(!U._t.UUID.test('../x'));
});

test('usuário bloqueado no Supabase Auth não passa pela validação do token', async () => {
  const antes = global.fetch, url = process.env.SUPABASE_URL, chave = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_URL = 'http://auth.teste'; process.env.SUPABASE_ANON_KEY = 'anon-teste';
  let corpo = { id: 'z1', email: 'z@x', app_metadata: {}, banned_until: new Date(Date.now() + 3600e3).toISOString() };
  global.fetch = async () => ({ ok: true, status: 200, json: async () => corpo });
  try {
    assert.strictEqual(await auth.usuarioDoToken('tok-bloq-' + Date.now()), null);
    corpo = Object.assign({}, corpo, { banned_until: null });
    const u = await auth.usuarioDoToken('tok-livre-' + Date.now());
    assert.ok(u && u.id === 'z1');
  } finally { global.fetch = antes;
    if (url == null) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = url;
    if (chave == null) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = chave; }
});

const test = require('node:test');
const assert = require('node:assert');
const A = require('../appCidadao');
const auth = require('../auth');
const P = require('../permissoes');
const PJ = require('../projeto');

const recusa = (fn, re, rot) => assert.throws(fn, e => e.status === 400 && re.test(e.message), rot);

test('pedido de conta: nome, e-mail e autorização', () => {
  assert.deepStrictEqual(A.conferirConta({ nome: '  Maria   da  Silva ', email: ' Maria@Exemplo.COM ', consentimento: true }), { email: 'maria@exemplo.com', nome: 'Maria da Silva' });
  recusa(() => A.conferirConta({ nome: 'Maria', email: 'maria@exemplo', consentimento: true }), /e-mail inválido/);
  recusa(() => A.conferirConta({ nome: 'Maria', email: 'a b@exemplo.com', consentimento: true }), /e-mail inválido/);
  recusa(() => A.conferirConta({ nome: 'M', email: 'm@exemplo.com', consentimento: true }), /2 a 120/);
  recusa(() => A.conferirConta({ nome: 'x'.repeat(121), email: 'm@exemplo.com', consentimento: true }), /2 a 120/);
  recusa(() => A.conferirConta({ nome: 'Maria', email: 'm@exemplo.com' }), /autorizar/);
  recusa(() => A.conferirConta({ nome: 'Maria', email: 'm@exemplo.com', consentimento: 'sim' }), /autorizar/);
  recusa(() => A.conferirConta(null), /e-mail inválido/);
  assert.strictEqual(A.conferirConta({ nome: 'x'.repeat(120), email: 'm@exemplo.com', consentimento: true }).nome.length, 120);
});

test('data de nascimento: existe no calendário, de 1900 até hoje', () => {
  const hoje = '2026-12-22';
  assert.strictEqual(A.conferirNascimento('1988-02-29', hoje), '1988-02-29');     // 1988 é bissexto
  assert.strictEqual(A.conferirNascimento('2026-12-22', hoje), '2026-12-22');     // hoje vale
  assert.strictEqual(A.conferirNascimento('1900-01-01', hoje), '1900-01-01');
  assert.strictEqual(A.conferirNascimento('', hoje), null);
  assert.strictEqual(A.conferirNascimento(null, hoje), null);
  recusa(() => A.conferirNascimento('2026-12-23', hoje), /futura/);
  recusa(() => A.conferirNascimento('1899-12-31', hoje), /1900/);
  recusa(() => A.conferirNascimento('1987-02-29', hoje), /não existe/);          // 1987 não é bissexto
  recusa(() => A.conferirNascimento('2000-13-01', hoje), /não existe/);
  recusa(() => A.conferirNascimento('2000-04-31', hoje), /não existe/);
  recusa(() => A.conferirNascimento('22/12/2000', hoje), /inválida/);
  recusa(() => A.conferirNascimento('2000-1-1', hoje), /inválida/);
  assert.strictEqual(A.conferirNascimento('2000-01-01'), '2000-01-01');           // sem a data de hoje informada, usa a do relógio
  recusa(() => A.conferirNascimento('2020-06-16', '2020-06-15'), /futura/);        // vale o "hoje" informado (o de Brasília), não o do relógio do servidor
  assert.strictEqual(A.conferirNascimento('2020-06-15', '2020-06-15'), '2020-06-15');
});

test('celular: DDD e número, 10 ou 11 dígitos', () => {
  assert.strictEqual(A.conferirCelular('(51) 99999-0000'), '51999990000');
  assert.strictEqual(A.conferirCelular('+55 51 99999-0000'), '51999990000');
  assert.strictEqual(A.conferirCelular('5133334444'), '5133334444');
  assert.strictEqual(A.conferirCelular('55 51 3333-4444'), '5133334444');
  assert.strictEqual(A.conferirCelular('5533334444'), '5533334444');              // DDD 55 com 10 dígitos: não é o código do país
  assert.strictEqual(A.conferirCelular(''), null);
  assert.strictEqual(A.conferirCelular(null), null);
  recusa(() => A.conferirCelular('99999-0000'), /DDD/);
  recusa(() => A.conferirCelular('051999990000'), /DDD/);
  recusa(() => A.conferirCelular('05199990000'), /DDD/);                          // 11 dígitos, mas o DDD não começa com 0
  recusa(() => A.conferirCelular('0519999000'), /DDD/);
  recusa(() => A.conferirCelular('519999900001'), /DDD/);
  recusa(() => A.conferirCelular('abc'), /DDD/);
});

test('perfil: nome obrigatório; nascimento e celular opcionais', () => {
  assert.deepStrictEqual(A.conferirPerfil({ nome: ' João  Souza ', nascimento: '1990-05-17', celular: '(54) 98888-7777' }, '2026-12-22'), { nome: 'João Souza', nascimento: '1990-05-17', celular: '54988887777' });
  assert.deepStrictEqual(A.conferirPerfil({ nome: 'João' }, '2026-12-22'), { nome: 'João', nascimento: null, celular: null });
  recusa(() => A.conferirPerfil({ nome: '' }, '2026-12-22'), /2 a 120/);
  recusa(() => A.conferirPerfil({ nome: 'J' }, '2026-12-22'), /2 a 120/);
  recusa(() => A.conferirPerfil({ nome: 'x'.repeat(121) }, '2026-12-22'), /2 a 120/);
  recusa(() => A.conferirPerfil({ nome: 'João', nascimento: '2030-01-01' }, '2026-12-22'), /futura/);
  recusa(() => A.conferirPerfil({ nome: 'João', celular: '123' }, '2026-12-22'), /celular/);
  recusa(() => A.conferirPerfil(undefined, '2026-12-22'), /2 a 120/);
});

test('configuração da conta: padrão fechado e limites', () => {
  assert.deepStrictEqual(A.PADRAO, { conta_aberta: false, limite_por_ip: 5, periodo_dias: 30 });
  assert.deepStrictEqual(A.conferirConfig({ conta_aberta: true, limite_por_ip: '3', periodo_dias: 365 }), { conta_aberta: true, limite_por_ip: 3, periodo_dias: 365 });
  assert.deepStrictEqual(A.conferirConfig({ conta_aberta: false, limite_por_ip: 100, periodo_dias: 1 }), { conta_aberta: false, limite_por_ip: 100, periodo_dias: 1 });
  for (const [b, re] of [[{ conta_aberta: 'sim', limite_por_ip: 1, periodo_dias: 30 }, /aberta/], [{ conta_aberta: true, limite_por_ip: 0, periodo_dias: 30 }, /1 a 100/],
                         [{ conta_aberta: true, limite_por_ip: 101, periodo_dias: 30 }, /1 a 100/], [{ conta_aberta: true, limite_por_ip: 2.5, periodo_dias: 30 }, /1 a 100/],
                         [{ conta_aberta: true, limite_por_ip: 1, periodo_dias: 0 }, /1 a 365/], [{ conta_aberta: true, limite_por_ip: 1, periodo_dias: 366 }, /1 a 365/], [null, /aberta/]])
    recusa(() => A.conferirConfig(b), re, JSON.stringify(b));
});

test('camadas do aplicativo: do cadastro e base, uma vez cada, na ordem', () => {
  const bases = [{ id: 7, nome: 'Ortofoto 2025', tipo: 'xyz' }, { id: 9, nome: 'Serviço WMS', tipo: 'wms' }];
  assert.deepStrictEqual(A.conferirCamadas([{ tipo: 'base', base_id: '7', ligada: true }, { tipo: 'cadastro', camada: 'lotes', nome: ' Lotes  urbanos ', ligada: false }, { tipo: 'cadastro', camada: 'zonas' }], bases), [
    { tipo: 'base', camada: null, base_id: 7, nome: 'Ortofoto 2025', ligada: true, ordem: 1 },
    { tipo: 'cadastro', camada: 'lotes', base_id: null, nome: 'Lotes urbanos', ligada: false, ordem: 2 },
    { tipo: 'cadastro', camada: 'zonas', base_id: null, nome: 'Zoneamento', ligada: false, ordem: 3 }]);
  assert.deepStrictEqual(A.conferirCamadas([], bases), []);
  recusa(() => A.conferirCamadas(null, bases), /lista/);
  recusa(() => A.conferirCamadas('lotes', bases), /lista/);
  recusa(() => A.conferirCamadas({ 0: { tipo: 'cadastro', camada: 'lotes' }, length: 1 }, bases), /lista/);
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'pessoas' }], bases), /camada 1: camada do cadastro desconhecida/);
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'constructor' }], bases), /desconhecida/);      // nome herdado de Object não vale
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'secoes' }], bases), /desconhecida/);          // seções trazem o valor do m²: não vão ao aplicativo
  recusa(() => A.conferirCamadas([{ tipo: 'base', base_id: 8 }], bases), /camada base não encontrada/);
  recusa(() => A.conferirCamadas([{ tipo: 'base', base_id: 7 }], []), /não encontrada/);
  recusa(() => A.conferirCamadas([{ tipo: 'wfs', camada: 'lotes' }], bases), /tipo inválido/);
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'lotes' }, { tipo: 'cadastro', camada: 'lotes', nome: 'Outra vez' }], bases), /camada 2: esta camada já está na lista/);
  recusa(() => A.conferirCamadas([{ tipo: 'base', base_id: 7 }, { tipo: 'base', base_id: 7 }], bases), /já está na lista/);
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'lotes', nome: 'x' }], bases), /2 a 60/);
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'lotes', nome: 'x'.repeat(61) }], bases), /2 a 60/);
  recusa(() => A.conferirCamadas([{ tipo: 'cadastro', camada: 'lotes', ligada: 'sim' }], bases), /começa ligada/);
  recusa(() => A.conferirCamadas(Array.from({ length: A.MAX_CAMADAS + 1 }, () => ({ tipo: 'cadastro', camada: 'lotes' })), bases), /no máximo 20/);
  assert.strictEqual(A.MAX_CAMADAS, 20); assert.strictEqual(A.MAX_VINCULOS, 200);
});

test('área pedida: dentro do lado máximo de cada camada', () => {
  const lotes = A.CAMADAS.lotes, bairros = A.CAMADAS.bairros;
  assert.deepStrictEqual(A.conferirArea('-51.36,-29.24,-51.34,-29.22', lotes), [-51.36, -29.24, -51.34, -29.22]);
  recusa(() => A.conferirArea('-51.40,-29.24,-51.34,-29.22', lotes), /aproxime/);          // 0,06° de largura: passa do limite dos lotes
  recusa(() => A.conferirArea('-51.36,-29.26,-51.34,-29.22', lotes), /aproxime/);          // 0,04° de altura
  assert.strictEqual(A.conferirArea('-51.9,-29.9,-51.0,-29.0', bairros).length, 4);         // o bairro aceita área maior
  recusa(() => A.conferirArea('-51.34,-29.24,-51.36,-29.22', lotes), /inválida/);          // oeste depois do leste
  recusa(() => A.conferirArea('-51.36,-29.22,-51.34,-29.24', lotes), /inválida/);          // sul acima do norte
  recusa(() => A.conferirArea('-51.36,-29.24,-51.34', lotes), /inválida/);
  recusa(() => A.conferirArea('-51.36,-29.24,-51.36,-29.22', lotes), /inválida/);          // sem largura
  recusa(() => A.conferirArea('-51.36,-29.24,-51.34,-29.24', lotes), /inválida/);          // sem altura
  recusa(() => A.conferirArea('a,b,c,d', lotes), /inválida/);
  recusa(() => A.conferirArea('-181,-29.24,-180.99,-29.22', lotes), /inválida/);
  recusa(() => A.conferirArea('-51.36,-91,-51.34,-90.99', lotes), /inválida/);
  recusa(() => A.conferirArea(undefined, lotes), /inválida/);
});

test('campos de cada camada: os abertos ao público, ou os fixos da camada', () => {
  assert.deepStrictEqual(A.camposDa('lotes', new Set(['inscricao', 'cod_lote', 'area_m2', 'bic.testada'])), ['inscricao', 'cod_lote']);   // só colunas da camada
  assert.deepStrictEqual(A.camposDa('lotes', new Set(['cod_lote'])), ['cod_lote']);
  assert.deepStrictEqual(A.camposDa('lotes', new Set()), []);
  assert.deepStrictEqual(A.camposDa('lotes', null), []);
  assert.deepStrictEqual(A.camposDa('edificacoes', new Set(['numero_predial', 'observacao'])), ['numero_predial']);                   // a observação nunca vai
  assert.deepStrictEqual(A.camposDa('zonas', new Set(['inscricao'])), ['sigla', 'nome']);
  assert.deepStrictEqual(A.camposDa('loteamentos', null), ['nome']);                                                                   // situação, ato e observação do loteamento não vão
  assert.deepStrictEqual(A.camposDa('nada', new Set(['nome'])), []);
  assert.deepStrictEqual(A.camposDa('nada', new Set(['inscricao', 'cod_lote'])), []);                                                  // camada desconhecida não vira "lotes"
  for (const [k, def] of Object.entries(A.CAMADAS)) {
    assert.ok(/^cad_[a-z]+$/.test(def.tabela) && def.zoom_min >= 8 && def.limite > 0 && def.max_grau > 0, k);
    assert.ok(!!def.publica !== !!def.campos, k + ': ou segue os campos públicos, ou tem campos fixos');
    for (const c of def.publica || def.campos) assert.ok(/^[a-z_]+$/.test(c) && A.ROTULO_CAMPO[c], k + '.' + c);      // nome de coluna simples, com rótulo
  }
  assert.strictEqual(Object.prototype.hasOwnProperty.call(A.CAMADAS, 'secoes'), false);
});

test('camada base: só o que o mapa precisa para desenhar', () => {
  const b = { id: 7, nome: 'Ortofoto', tipo: 'xyz', url: 'https://exemplo.org/{z}/{x}/{y}.png', transparente: false, oeste: -51.5, sul: -29.4, leste: -51.2, norte: -29.1, zoom_min: 10, zoom_max: 22,
    zoom_nativo_max: 20, opacidade: '0.8', atribuicao: 'Prefeitura', criado_por_email: 'adm@pref.teste', observacao: 'interna' };
  assert.deepStrictEqual(A.baseParaApp(b), { tipo: 'xyz', url: 'https://exemplo.org/{z}/{x}/{y}.png', transparente: false, zoom_min: 10, zoom_max: 22, zoom_nativo_max: 20, opacidade: 0.8, atribuicao: 'Prefeitura',
    limites: [-51.5, -29.4, -51.2, -29.1] });
  const w = A.baseParaApp({ tipo: 'wms', url: 'https://exemplo.org/wms', wms_camadas: 'orto', wms_formato: null, wms_versao: null, transparente: true, oeste: null, zoom_min: 0, zoom_max: 22, zoom_nativo_max: null, opacidade: 1 });
  assert.deepStrictEqual(w, { tipo: 'wms', url: 'https://exemplo.org/wms', transparente: true, zoom_min: 0, zoom_max: 22, zoom_nativo_max: null, opacidade: 1, atribuicao: null, limites: null,
    wms_camadas: 'orto', wms_formato: 'image/png', wms_versao: '1.1.1' });
  assert.deepStrictEqual(A.TIPOS_BASE, ['xyz', 'tms', 'wms']);
});

test('conta de cidadão: só as rotas /api/app e só o município da conta', () => {
  const u = { id: 'c', cidadao: true, municipio: 4307906 };
  assert.strictEqual(auth._cidadaoPode({ params: {}, baseUrl: '/api/app' }, u), true);
  assert.strictEqual(auth._cidadaoPode({ params: { ibge: '4307906' }, baseUrl: '/api/app' }, u), true);
  assert.strictEqual(auth._cidadaoPode({ params: { ibge: '4314902' }, baseUrl: '/api/app' }, u), false);
  assert.strictEqual(auth._cidadaoPode({ params: { ibge: '04307906' }, baseUrl: '/api/app' }, u), false);
  assert.strictEqual(auth._cidadaoPode({ params: { ibge: '4307906' }, baseUrl: '/api/app' }, { cidadao: true, municipio: null }), false);
  for (const b of ['/api/cadastro', '/api/acessos', '/api/aparencia', '/api/estilos', '/api/processo', '/api/sinter', '/api/usuarios', '/api/app2', '/api/ap', ''])
    assert.strictEqual(auth._cidadaoPode({ params: { ibge: '4307906' }, baseUrl: b }, u), false, b);
  // quem se autocadastrou no painel (F017) pode perguntar ao aplicativo que conta é a dele (GET /api/app/conta responde "servidor"); o resto de /api/app segue a regra do município
  const au = { id: 'a', autocadastro: true, municipio: 4307906 };
  assert.strictEqual(auth._autocadastroPode({ params: {}, baseUrl: '/api/app' }, au), true);
  assert.strictEqual(auth._autocadastroPode({ params: { ibge: '4307906' }, baseUrl: '/api/app' }, au), true);
  assert.strictEqual(auth._autocadastroPode({ params: { ibge: '4314902' }, baseUrl: '/api/app' }, au), false);
  assert.strictEqual(auth.ehServidor({ id: 'a' }), true);
  assert.strictEqual(auth.ehServidor({ id: 'a', admin: true }), true);
  assert.strictEqual(auth.ehServidor({ id: 'a', cidadao: true }), false);
  assert.strictEqual(auth.ehServidor({ id: 'a', autocadastro: true }), false);
  assert.strictEqual(auth.ehServidor(null), false);
});

test('conta de cidadão não tem permissão nenhuma do painel, nem no próprio município', async () => {
  const u = { id: 'c', email: 'c@x.cc', admin: false, cidadao: true, municipio: 4307906 };
  assert.deepStrictEqual(await P.acessoDe(u, 4307906), { admin: false, perfil: null, recursos: [] });
  assert.deepStrictEqual(await P.acessoDe(u, 4314902), { admin: false, perfil: null, recursos: [] });
});

test('a marca da conta de cidadão vem só do app_metadata, e administrador não vira cidadão', async () => {
  const antes = global.fetch, url = process.env.SUPABASE_URL, chave = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_URL = 'http://auth.teste'; process.env.SUPABASE_ANON_KEY = 'anon-teste';
  let corpo;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => corpo });
  try {
    corpo = { id: 'k1', email: 'k@x.cc', app_metadata: { origem: 'cidadao', municipio: 4307906 } };
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-cid1-' + Date.now()), { id: 'k1', email: 'k@x.cc', admin: false, cidadao: true, municipio: 4307906 });
    corpo = { id: 'k2', email: 'k@x.cc', app_metadata: { origem: 'cidadao', municipio: 'x' } };
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-cid2-' + Date.now()), { id: 'k2', email: 'k@x.cc', admin: false, cidadao: true, municipio: null });
    corpo = { id: 'k3', email: 'k@x.cc', app_metadata: { origem: 'cidadao', municipio: 4307906, role: 'admin' } };
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-cid3-' + Date.now()), { id: 'k3', email: 'k@x.cc', admin: true });
    corpo = { id: 'k4', email: 'k@x.cc', app_metadata: {}, user_metadata: { origem: 'cidadao', municipio: 4307906 } };   // user_metadata a pessoa muda sozinha: não vale
    assert.deepStrictEqual(await auth.usuarioDoToken('tok-cid4-' + Date.now()), { id: 'k4', email: 'k@x.cc', admin: false });
  } finally { global.fetch = antes;
    if (url == null) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = url;
    if (chave == null) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = chave; }
});

test('projeto inativo fecha a conta e as camadas do aplicativo, mas não a configuração', async () => {
  const mw = PJ.bloqueioPublico(), ibge = 4399777;
  PJ._cache.set(ibge, { v: { status: 'inativo', acesso: 'aberto' }, ate: Date.now() + 60000 });
  const passa = async caminho => { let st = 'seguiu'; await mw({ path: caminho }, { status: c => ({ json: () => { st = c; } }) }, () => {}); return st; };
  try {
    for (const c of ['/situacao', '/conta', '/camadas', '/camada/3/feicoes', '/solicitacao/2026-000001/vincular']) assert.strictEqual(await passa('/api/app/' + ibge + c), 403, c);
    for (const c of ['/config', '/config/camadas']) assert.strictEqual(await passa('/api/app/' + ibge + c), 'seguiu', c);
    assert.strictEqual(await passa('/api/app/conta'), 'seguiu');
    assert.strictEqual(await passa('/api/app/abertos'), 'seguiu');
    PJ._cache.set(ibge, { v: { status: 'ativo', acesso: 'restrito' }, ate: Date.now() + 60000 });
    assert.strictEqual(await passa('/api/app/' + ibge + '/camadas'), 'seguiu');          // restrito não fecha o aplicativo
  } finally { PJ._cache.delete(ibge); }
});

test('avisos no celular: a conta de cidadão logada inscreve-se como cidadão, não como gestor (como o autocadastro)', async () => {
  const db = require('../db'), push = require('../push'), consultas = [], q0 = db.query, e0 = push.enviar, v0 = push.endpointValido, longe = Date.now() + 600000;
  auth._cache.set('tok-teste-cidadao', { usuario: { id: 'c1', email: 'c@x.cc', admin: false, cidadao: true, municipio: 4307906 }, ate: longe });
  auth._cache.set('tok-teste-servidor', { usuario: { id: 's1', email: 's@x.cc', admin: false }, ate: longe });
  auth._cache.set('tok-teste-autocadastro', { usuario: { id: 'a1', email: 'a@x.cc', admin: false, autocadastro: true, municipio: 4307906 }, ate: longe });
  db.query = async (sql, p) => { consultas.push([String(sql).replace(/\s+/g, ' ').trim().slice(0, 40), p]); return { rows: [{ nome: 'Município de Teste' }], rowCount: 1 }; };
  push.enviar = async () => ({ ok: true }); push.endpointValido = () => true;
  try {
    const rota = require('../routes/push').stack.find(l => l.route && l.route.path === '/inscrever').route.stack[0].handle;
    const inscrever = async (token, n) => {
      let saida = null;
      await rota({ headers: Object.assign({ 'x-forwarded-for': '10.99.0.' + n }, token ? { authorization: 'Bearer ' + token } : {}), socket: {}, body: { cod_ibge: 4307906, inscricao: { endpoint: 'https://push.teste/' + n, keys: { p256dh: 'p', auth: 'a' } } } },
        { status() { return this; }, json(x) { saida = x; } });
      return saida && saida.publico;
    };
    assert.deepStrictEqual([await inscrever('tok-teste-cidadao', 1), await inscrever('tok-teste-servidor', 2), await inscrever('tok-teste-autocadastro', 3), await inscrever(null, 4)], ['cidadao', 'gestor', 'cidadao', 'cidadao']);
    assert.deepStrictEqual(consultas.filter(c => c[0].startsWith('INSERT INTO sga_privado.push_inscricoes')).map(c => c[1][5]), ['cidadao', 'gestor', 'cidadao', 'cidadao']);
  } finally { db.query = q0; push.enviar = e0; push.endpointValido = v0; ['tok-teste-cidadao', 'tok-teste-servidor', 'tok-teste-autocadastro'].forEach(t => auth._cache.delete(t)); }
});

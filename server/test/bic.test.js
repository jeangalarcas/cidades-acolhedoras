/**
 * BIC, pessoas e técnicos responsáveis (node --test). Sem rede e sem banco: login e banco simulados.
 * O ponto central: dado pessoal só sai para o administrador e para o técnico responsável indicado para o município.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const P = require('../cadastroPessoas');

test('CPF e CNPJ: dígitos verificadores, inclusive o CNPJ com letras (ASCII menos 48)', () => {
  assert.ok(P.cpfValido('52998224725')); assert.ok(!P.cpfValido('52998224726')); assert.ok(!P.cpfValido('11111111111')); assert.ok(!P.cpfValido('5299822472'));
  assert.ok(P.cnpjValido('00000000000191'), 'CNPJ numérico'); assert.ok(!P.cnpjValido('00000000000192')); assert.ok(!P.cnpjValido('00000000000000'));
  assert.ok(P.cnpjValido('12ABC34501DE35'), 'exemplo de CNPJ alfanumérico da Receita Federal'); assert.ok(!P.cnpjValido('12ABC34501DE36')); assert.ok(!P.cnpjValido('12abc34501de35'), 'só maiúsculas depois de limpo');
  assert.strictEqual(P.soDoc(' 12.abc.345/01de-35 '), '12ABC34501DE35');
  assert.strictEqual(P.formatarDoc('52998224725'), '529.982.247-25'); assert.strictEqual(P.formatarDoc('12ABC34501DE35'), '12.ABC.345/01DE-35'); assert.strictEqual(P.formatarDoc(null), '');
});

test('pessoa: dados conferidos e limpos', () => {
  const p = P.conferirPessoa({ tipo: 'f', nome: '  Maria   da Silva ', cpf_cnpj: '529.982.247-25', email: ' Maria@Exemplo.com ', telefone: '', endereco: 'Rua A' });
  assert.deepStrictEqual(p, { tipo: 'F', nome: 'Maria da Silva', cpf_cnpj: '52998224725', email: 'maria@exemplo.com', telefone: null, endereco: 'Rua A', observacao: null });
  assert.strictEqual(P.conferirPessoa({ tipo: 'J', nome: 'Empresa X' }).cpf_cnpj, null, 'documento é opcional');
  for (const ruim of [{ tipo: 'X', nome: 'Ana' }, { tipo: 'F', nome: 'A' }, { tipo: 'F', nome: 'Ana', cpf_cnpj: '123' }, { tipo: 'F', nome: 'Ana', cpf_cnpj: '00000000000191' }, { tipo: 'J', nome: 'Emp', cpf_cnpj: '52998224725' }, { tipo: 'F', nome: 'Ana', email: 'sem-arroba' }, null])
    assert.throws(() => P.conferirPessoa(ruim), e => e.status === 400, JSON.stringify(ruim));
});

test('campos do BIC: definição conferida; modelo sugerido é válido', () => {
  const m = P.conferirCampos(P.MODELO_LOTE);
  assert.strictEqual(m.length, 15); assert.strictEqual(m[0].chave, 'testada_principal_m'); assert.deepStrictEqual(m.map(c => c.ordem), m.map((_, i) => i + 1));
  assert.ok(m.every(c => /^[a-z][a-z0-9_]{1,39}$/.test(c.chave) && !c.sensivel && c.ativo));
  assert.strictEqual(P.conferirCampos([{ rotulo: 'Opções', tipo: 'lista', opcoes: 'A; B ;A;\nC' }])[0].opcoes.join('|'), 'A|B|C');
  assert.strictEqual(P.conferirCampos([{ rotulo: '2ª testada', tipo: 'numero' }])[0].chave, 'c_2_testada');
  for (const ruim of [null, [{ rotulo: '', tipo: 'texto' }], [{ rotulo: 'Abc', tipo: 'html' }], [{ rotulo: 'Abc', tipo: 'lista', opcoes: ['um'] }], [{ rotulo: 'Uso', tipo: 'texto' }, { rotulo: 'USO', tipo: 'texto' }],
    [{ rotulo: 'Abc', chave: 'Robert\'); DROP', tipo: 'texto' }], Array.from({ length: P.MAX_CAMPOS + 1 }, (_, i) => ({ rotulo: 'Campo ' + i, tipo: 'texto' }))])
    assert.throws(() => P.conferirCampos(ruim), e => e.status === 400, JSON.stringify(ruim).slice(0, 60));
});

const CAMPOS = P.conferirCampos([{ rotulo: 'Testada', tipo: 'numero', obrigatorio: true }, { rotulo: 'Uso', tipo: 'lista', opcoes: ['Residencial', 'Comercial'] }, { rotulo: 'Murado', tipo: 'simnao' },
  { rotulo: 'Vistoria', tipo: 'data' }, { rotulo: 'Telefone', tipo: 'texto', sensivel: true }, { rotulo: 'Antigo', tipo: 'texto', ativo: false }]);

test('valores do BIC: tipos conferidos; quem não é técnico não altera nem apaga campo sensível', () => {
  assert.deepStrictEqual(P.conferirValores(CAMPOS, { testada: '1.234,5', uso: 'Comercial', murado: 'nao', vistoria: '2026-12-18' }, {}, false), { testada: 1234.5, uso: 'Comercial', murado: false, vistoria: '2026-12-18' });
  assert.deepStrictEqual(P.conferirValores(CAMPOS, { uso: '' }, { testada: 10, uso: 'Comercial', telefone: '51 9' }, false), { testada: 10, telefone: '51 9' }, 'vazio limpa o campo; o sensível gravado fica');
  assert.deepStrictEqual(P.conferirValores(CAMPOS, { telefone: '51 8' }, { testada: 10, telefone: '51 9' }, true), { testada: 10, telefone: '51 8' });
  assert.throws(() => P.conferirValores(CAMPOS, { testada: 10, telefone: '51 8' }, {}, false), e => e.status === 403);
  for (const ruim of [{}, { testada: 'dez' }, { testada: 1, uso: 'Rural' }, { testada: 1, murado: 'talvez' }, { testada: 1, vistoria: '2026-02-30' }, { testada: 1, vistoria: '18/12/2026' }, { testada: 1, inventado: 'x' }, { testada: 1, antigo: 'x' }, { testada: 1, __proto__x: 1 }])
    assert.throws(() => P.conferirValores(CAMPOS, ruim, {}, true), e => e.status === 400, JSON.stringify(ruim));
  assert.throws(() => P.conferirValores(CAMPOS, [], {}, true), e => e.status === 400);
});

test('quem não é técnico não recebe campo sensível nem o valor dele', () => {
  const v = P.semSensiveis(CAMPOS.filter(c => c.ativo), { testada: 10, telefone: '51 9' });
  assert.strictEqual(v.restritos, 1); assert.deepStrictEqual(v.valores, { testada: 10 }); assert.ok(!v.campos.some(c => c.chave === 'telefone'));
});

/* ── rotas: banco e login simulados ─────────────────────────────────────── */
const consultas = [];
let tecnicoId = null, semTabela = false, falhaRegistro = false;
const PESSOA = { vinculo_id: '5', papel: 'proprietario', percentual: 100, id: '9', tipo: 'F', nome: 'Maria Sigilosa', cpf_cnpj: '52998224725', email: 'maria@x.com', telefone: '51 9', endereco: 'Rua A', observacao: null };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    consultas.push({ sql: s, params });
    if (semTabela) { const e = new Error('relation "cad_permissoes" does not exist'); e.code = '42P01'; throw e; }
    if (/^SELECT id, usuario_id FROM cad_permissoes/.test(s)) return { rows: tecnicoId && params[1] === 'tecnico@prefeitura.rs' ? [{ id: '1', usuario_id: tecnicoId }] : [] };
    if (/^INSERT INTO cad_acessos_pessoais/.test(s)) { if (falhaRegistro) throw new Error('registro fora'); return { rows: [] }; }
    if (/FROM cad_bic_campos/.test(s)) return { rows: CAMPOS.map(c => ({ ...c })) };
    if (/^SELECT valores, atualizado_por_email/.test(s)) return { rows: [{ valores: { testada: 10, telefone: '51 99999-0000' }, atualizado_por_email: 'x@y.z', atualizado_em: '2026-12-18' }] };
    if (/FROM cad_(lote|edificacao)_pessoas v JOIN cad_pessoas p/.test(s)) return { rows: [{ ...PESSOA }] };
    if (/count\(\*\)::int AS n FROM cad_(lote|edificacao)_pessoas/.test(s)) return { rows: [{ n: 1 }] };
    if (/FROM cad_pessoas p WHERE/.test(s)) return { rows: [{ ...PESSOA, lotes: 1 }] };
    if (/^SELECT 1 FROM cad_(lotes|secoes)/.test(s)) return { rows: [{}] };
    return { rows: [] };
  },
} };
const USUARIOS = {
  'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } },
  'tok-tecnico': { id: 'u3', email: 'Tecnico@Prefeitura.rs', app_metadata: {} },
  'tok-outro': { id: 'u4', email: 'tecnico@prefeitura.rs', app_metadata: {} },            // mesmo e-mail, outro usuário
};
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const u = USUARIOS[((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '')];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const app = express(); app.use(express.json()); app.use('/api/cadastro', require('../routes/bic'));
let server, base;
test.before(() => new Promise(ok => { server = app.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port + '/api/cadastro/4307906'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, token, corpo) {
  const r = await fetchReal(base + caminho, { method: metodo, headers: Object.assign(token ? { Authorization: 'Bearer ' + token } : {}, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); return { status: r.status, texto: t, corpo: t ? JSON.parse(t) : null };
}

test('dados pessoais: só o administrador e o técnico indicado recebem; usuário comum e homônimo de e-mail não recebem', async () => {
  tecnicoId = 'u3';
  for (const tok of ['tok-comum', 'tok-outro']) {
    const p = await chamar('GET', '/lote/1/pessoas', tok);
    assert.strictEqual(p.status, 200, tok); assert.strictEqual(p.corpo.restrito, true); assert.strictEqual(p.corpo.quantidade, 1);
    assert.ok(!/Maria|52998224725|maria@x/.test(p.texto), tok + ': nenhum dado pessoal na resposta');
    assert.strictEqual((await chamar('GET', '/pessoas?q=maria', tok)).status, 403, tok);
    assert.strictEqual((await chamar('POST', '/lote/1/pessoas', tok, { pessoa: { tipo: 'F', nome: 'Ana Teste' } })).status, 403, tok);
    assert.strictEqual((await chamar('PUT', '/pessoas/9', tok, { tipo: 'F', nome: 'Ana Teste' })).status, 403, tok);
    assert.strictEqual((await chamar('DELETE', '/pessoas/9', tok)).status, 403, tok);
    assert.strictEqual((await chamar('DELETE', '/lote/1/pessoas/5', tok)).status, 403, tok);
    const b = await chamar('GET', '/bic/lote/1', tok);
    assert.ok(!/99999/.test(b.texto) && !b.corpo.campos.some(c => c.sensivel) && b.corpo.restritos === 1, tok + ': campo sensível do BIC fora da resposta');
  }
  assert.strictEqual((await chamar('GET', '/lote/1/pessoas')).status, 401);
  consultas.length = 0;
  const t = await chamar('GET', '/lote/1/pessoas', 'tok-tecnico');
  assert.strictEqual(t.corpo.restrito, false); assert.strictEqual(t.corpo.itens[0].nome, 'Maria Sigilosa'); assert.strictEqual(t.corpo.itens[0].cpf_cnpj_formatado, '529.982.247-25');
  const reg = consultas.find(c => /^INSERT INTO cad_acessos_pessoais/.test(c.sql));
  assert.ok(reg && reg.params[3] === 'consultou as pessoas do lote' && reg.params[4] === 'lote 1', 'a consulta ficou registrada');
  assert.ok(!/Maria|52998224725/.test(JSON.stringify(reg.params)), 'o registro não guarda o dado pessoal');
  assert.strictEqual((await chamar('GET', '/bic/lote/1', 'tok-tecnico')).corpo.valores.telefone, '51 99999-0000');
  assert.strictEqual((await chamar('GET', '/pessoas?q=mar', 'tok-tecnico')).corpo.itens.length, 1);
  // o administrador vê sempre, mesmo sem estar indicado como técnico; a consulta dele também fica registrada
  tecnicoId = null; consultas.length = 0;
  const a = await chamar('GET', '/lote/1/pessoas', 'tok-admin');
  assert.strictEqual(a.corpo.restrito, false); assert.strictEqual(a.corpo.itens[0].nome, 'Maria Sigilosa');
  assert.ok(consultas.some(c => /^INSERT INTO cad_acessos_pessoais/.test(c.sql) && c.params[2] === 'jean@jm.eng'), 'consulta do administrador registrada');
  assert.ok(!consultas.some(c => /FROM cad_permissoes/.test(c.sql)), 'para o administrador não depende da lista de técnicos');
  assert.strictEqual((await chamar('GET', '/bic/lote/1', 'tok-admin')).corpo.valores.telefone, '51 99999-0000');
  assert.strictEqual((await chamar('GET', '/pessoas?q=mar', 'tok-admin')).corpo.itens.length, 1);
  assert.deepStrictEqual((({ admin, tecnico, pessoais }) => ({ admin, tecnico, pessoais }))((await chamar('GET', '/permissoes/eu', 'tok-admin')).corpo), { admin: true, tecnico: false, pessoais: true });
  assert.deepStrictEqual((({ admin, tecnico, pessoais }) => ({ admin, tecnico, pessoais }))((await chamar('GET', '/permissoes/eu', 'tok-comum')).corpo), { admin: false, tecnico: false, pessoais: false });
  const g = await chamar('PUT', '/bic/lote/1', 'tok-admin', { valores: { testada: 5, telefone: '51 8' }, motivo: 'contato atualizado' });
  assert.strictEqual(g.status, 200); assert.strictEqual(g.corpo.valores.telefone, '51 8', 'o administrador altera campo sensível');
});

test('pessoas da edificação e da unidade (F135): a mesma restrição e o mesmo registro das do lote', async () => {
  tecnicoId = 'u3'; consultas.length = 0;
  const p = await chamar('GET', '/edificacao/7/pessoas', 'tok-comum');
  assert.deepStrictEqual([p.status, p.corpo.restrito, p.corpo.quantidade, /Maria|52998224725|maria@x/.test(p.texto)], [200, true, 1, false]);
  assert.deepStrictEqual([(await chamar('POST', '/edificacao/7/pessoas', 'tok-comum', { pessoa_id: 9 })).status, (await chamar('DELETE', '/edificacao/7/pessoas/5', 'tok-comum')).status, (await chamar('GET', '/edificacao/7/pessoas')).status], [403, 403, 401]);
  assert.strictEqual((await chamar('GET', '/edificacao/7/pessoas', 'tok-tecnico')).corpo.itens[0].nome, 'Maria Sigilosa');
  const reg = consultas.find(c => /^INSERT INTO cad_acessos_pessoais/.test(c.sql)); assert.deepStrictEqual([reg.params[3], reg.params[4]], ['consultou as pessoas da edificação', 'edificação 7']);
  assert.ok(!consultas.some(c => /cad_lote_pessoas/.test(c.sql)), 'as pessoas do lote não entram');
});

test('BIC da seção (F133): campos próprios, mesma regra do lote; o modelo sugerido é válido', async () => {
  tecnicoId = 'u3'; consultas.length = 0;
  const c = await chamar('GET', '/bic/secao/3', 'tok-comum'); assert.deepStrictEqual([c.status, c.corpo.restritos, c.corpo.podeEditar, /99999/.test(c.texto)], [200, 1, false, false]);
  assert.ok(consultas.some(x => /FROM cad_bic WHERE .* entidade = 'secao'/.test(x.sql)) && consultas.some(x => /FROM cad_bic_campos/.test(x.sql) && x.params[1] === 'secao'));
  assert.strictEqual((await chamar('PUT', '/bic/secao/3', 'tok-comum', { valores: { testada: 5 }, motivo: 'vistoria de campo' })).status, 403);
  assert.strictEqual((await chamar('PUT', '/bic/secao/3', 'tok-tecnico', { valores: { testada: 5 }, motivo: 'vistoria de campo' })).status, 200);
  assert.ok(consultas.some(x => /^INSERT INTO cad_bic_historico .*'secao'/.test(x.sql)) && consultas.some(x => /^SELECT 1 FROM cad_secoes/.test(x.sql)));
  assert.strictEqual((await chamar('PUT', '/bic/edificacao/3', 'tok-tecnico', { valores: { testada: 5 }, motivo: 'vistoria de campo' })).status, 404);
  const m = P.conferirCampos(P.MODELO_SECAO); assert.ok(m.length === 8 && m[0].tipo === 'lista' && !m.some(x => x.sensivel));
});

test('sem registro do acesso não há acesso; revogar vale na requisição seguinte', async () => {
  tecnicoId = 'u3'; falhaRegistro = true;
  const r = await chamar('GET', '/lote/1/pessoas', 'tok-tecnico');
  assert.strictEqual(r.status, 500); assert.ok(!/Maria/.test(r.texto)); falhaRegistro = false;
  tecnicoId = null;                                                              // indicação revogada
  assert.strictEqual((await chamar('GET', '/lote/1/pessoas', 'tok-tecnico')).corpo.restrito, true);
  assert.strictEqual((await chamar('GET', '/pessoas?q=maria', 'tok-tecnico')).status, 403);
});

test('técnicos e configuração do BIC: só o admin; alterar BIC: admin ou técnico, com motivo', async () => {
  tecnicoId = 'u3'; falhaRegistro = false;
  for (const [m, c, corpo] of [['GET', '/permissoes'], ['POST', '/permissoes', { email: 'a@b.co' }], ['DELETE', '/permissoes/1'], ['GET', '/acessos-pessoais'], ['PUT', '/bic/campos/lote', { campos: [] }], ['GET', '/bic/modelo/lote']]) {
    assert.strictEqual((await chamar(m, c, null, corpo)).status, 401, m + c);
    assert.strictEqual((await chamar(m, c, 'tok-comum', corpo)).status, 403, m + c); assert.strictEqual((await chamar(m, c, 'tok-tecnico', corpo)).status, 403, m + c);
  }
  assert.strictEqual((await chamar('POST', '/permissoes', 'tok-admin', { email: 'não é e-mail' })).status, 400);
  assert.strictEqual((await chamar('PUT', '/bic/lote/1', 'tok-comum', { valores: { testada: 5 }, motivo: 'tentativa' })).status, 403);
  assert.strictEqual((await chamar('PUT', '/bic/lote/1', 'tok-admin', { valores: { testada: 5 }, motivo: 'x' })).status, 400);
  assert.strictEqual((await chamar('PUT', '/bic/lote/1', 'tok-outro', { valores: { testada: 5 }, motivo: 'homônimo de e-mail' })).status, 403);
  assert.strictEqual((await chamar('PUT', '/bic/lote/abc', 'tok-admin', { valores: {}, motivo: 'motivo válido' })).status, 400);
  assert.strictEqual((await chamar('PUT', '/bic/campos/predio', 'tok-admin', { campos: [] })).status, 400);
});

test('sem a migração, tudo responde 503', async () => {
  semTabela = true;
  for (const [m, c, corpo] of [['GET', '/permissoes/eu'], ['GET', '/permissoes'], ['GET', '/bic/campos/lote'], ['GET', '/bic/lote/1'], ['GET', '/lote/1/pessoas'], ['GET', '/pessoas?q=maria'], ['PUT', '/bic/lote/1', { valores: {}, motivo: 'motivo válido' }]]) {
    const r = await chamar(m, c, 'tok-admin', corpo); assert.strictEqual(r.status, 503, m + c); assert.strictEqual(r.corpo.habilitado, false);
  }
  semTabela = false;
});

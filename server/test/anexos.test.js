/**
 * Anexos do cadastro e temas no servidor (node --test).
 * Sem rede e sem banco: o Supabase (login e Storage) e o banco são simulados.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
process.env.SUPABASE_SERVICE_KEY = 'servico-teste';

const A = require('../armazenamento');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(40)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(40)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(20)]);
const zip = nome => Buffer.concat([Buffer.from([0x50, 0x4B, 0x03, 0x04]), Buffer.alloc(26), Buffer.from(nome), Buffer.alloc(30)]);

test('tipo do arquivo vem do conteúdo, não do nome', () => {
  assert.strictEqual(A.tipoDoConteudo(PDF, 'x.jpg'), 'application/pdf');
  assert.strictEqual(A.tipoDoConteudo(JPG, 'x.pdf'), 'image/jpeg');
  assert.strictEqual(A.tipoDoConteudo(PNG, 'x'), 'image/png');
  assert.strictEqual(A.tipoDoConteudo(WEBP, 'x'), 'image/webp');
  assert.ok(/wordprocessingml/.test(A.tipoDoConteudo(zip('word/document.xml'), 'a.docx')));
  assert.ok(/spreadsheetml/.test(A.tipoDoConteudo(zip('xl/workbook.xml'), 'a.XLSX')));
  assert.strictEqual(A.tipoDoConteudo(zip('word/document.xml'), 'a.zip'), null, 'pacote do Office só com a extensão dele');
  assert.strictEqual(A.tipoDoConteudo(zip('programa.exe'), 'a.docx'), null, 'ZIP qualquer com nome .docx');
  assert.strictEqual(A.tipoDoConteudo(Buffer.from('<html><script>alert(1)</script></html>'), 'a.pdf'), null);
  assert.strictEqual(A.tipoDoConteudo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'a.svg'), null);
  assert.strictEqual(A.tipoDoConteudo(Buffer.from('MZ' + '\0'.repeat(40)), 'a.jpg'), null);
  assert.strictEqual(A.tipoDoConteudo(Buffer.alloc(3), 'a.pdf'), null);
  assert.strictEqual(A.tipoDoConteudo('texto', 'a.pdf'), null);
});

test('nome guardado: sem caminho, com acentos e com a extensão do tipo conferido', () => {
  assert.strictEqual(A.nomeDoEnvio(Buffer.from('Matrícula nº 1 – cópia.pdf', 'utf8').toString('latin1')), 'Matrícula nº 1 – cópia.pdf', 'nome como o navegador manda');
  assert.strictEqual(A.nomeDoEnvio('Matrícula – ok.pdf'), 'Matrícula – ok.pdf', 'nome que já veio certo não é mexido');
  assert.strictEqual(A.nomeDoEnvio('ata reunião.pdf'), 'ata reunião.pdf');
  assert.strictEqual(A.nomeLimpo('C:\\pasta\\..\\a<b>:c?.PDF', 'application/pdf'), 'a b c.pdf');
  assert.strictEqual(A.nomeLimpo('../../etc/passwd', 'image/png'), 'passwd.png');
  assert.strictEqual(A.nomeLimpo('foto.php.jpeg', 'image/jpeg'), 'foto.php.jpg');
  assert.strictEqual(A.nomeLimpo('', 'application/pdf'), 'arquivo.pdf');
  assert.strictEqual(A.nomeLimpo('x'.repeat(300) + '.pdf', 'application/pdf').length, 120);
});

test('pasta dos arquivos gerais e caminho no armazenamento', () => {
  assert.strictEqual(A.pastaLimpa(' Leis / Plano Diretor '), 'Leis/Plano Diretor');
  assert.strictEqual(A.pastaLimpa(''), ''); assert.strictEqual(A.pastaLimpa(null), '');
  for (const ruim of ['..', 'a/../b', 'a/b/c/d', 'a\\b', 'x'.repeat(41), 'a<b']) assert.strictEqual(A.pastaLimpa(ruim), null, ruim);
  const c = A.caminhoNovo(4307906, 'lotes', 15559, 'application/pdf');
  assert.match(c, /^4307906\/lotes\/15559\/[0-9a-f-]{36}\.pdf$/);
  assert.match(A.caminhoNovo(4307906, 'projeto', null, 'image/png'), /^4307906\/projeto\/geral\/[0-9a-f-]{36}\.png$/);
  assert.notStrictEqual(c, A.caminhoNovo(4307906, 'lotes', 15559, 'application/pdf'), 'caminho não se repete');
});

/* ── Supabase simulado: login e Storage ─────────────────────────────────── */
const objetos = new Map(), chamadasStorage = [];
let storageFora = false, semBucket = false;
const USUARIOS = {
  'tok-comum': { id: '1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-admin': { id: '2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } },
};
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('http://127.0.0.1')) return fetchReal(url, opts);           // chamadas do próprio teste à API
  const J = (s, o) => new Response(JSON.stringify(o), { status: s });
  if (url.includes('/auth/v1/user')) { const u = USUARIOS[(opts.headers.Authorization || '').replace('Bearer ', '')]; return J(u ? 200 : 401, u || { msg: 'invalid' }); }
  const p = url.replace('https://exemplo.supabase.co/storage/v1', '');
  chamadasStorage.push({ metodo: opts.method, p, chave: opts.headers && opts.headers.Authorization });
  if (storageFora) throw new Error('rede fora');
  if (opts.headers.Authorization !== 'Bearer servico-teste') return J(403, { message: 'sem chave' });
  if (opts.method === 'POST' && p === '/object/sign/' + A.BUCKET) {
    const b = JSON.parse(opts.body);
    return J(200, b.paths.map(c => objetos.has(c) ? { path: c, error: null, signedURL: '/object/sign/' + A.BUCKET + '/' + c + '?token=abc' } : { path: c, error: 'not found', signedURL: null }));
  }
  if (opts.method === 'DELETE' && p === '/object/' + A.BUCKET) { JSON.parse(opts.body).prefixes.forEach(c => objetos.delete(c)); return J(200, []); }
  if (opts.method === 'POST' && p.startsWith('/object/' + A.BUCKET + '/')) {
    if (semBucket) return J(400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    objetos.set(decodeURIComponent(p.slice(('/object/' + A.BUCKET + '/').length)), { buf: opts.body, tipo: opts.headers['Content-Type'] }); return J(200, { Key: 'x' });
  }
  return J(404, {});
};

test('armazenamento: envia, assina com validade curta e nome de download, e exclui pela API', async () => {
  objetos.clear(); chamadasStorage.length = 0;
  await A.enviar('4307906/lotes/1/a b.pdf', PDF, 'application/pdf');
  assert.deepStrictEqual(chamadasStorage[0], { metodo: 'POST', p: '/object/cadastro-anexos/4307906/lotes/1/a%20b.pdf', chave: 'Bearer servico-teste' });
  const l = await A.assinar('4307906/lotes/1/a b.pdf', 'Matrícula nº 1.pdf');
  assert.strictEqual(l.expira_em_s, 600);
  assert.strictEqual(l.url, 'https://exemplo.supabase.co/storage/v1/object/sign/cadastro-anexos/4307906/lotes/1/a%20b.pdf?token=abc&download=Matr%C3%ADcula%20n%C2%BA%201.pdf');
  await assert.rejects(A.assinar('4307906/lotes/1/nao-existe.pdf', 'x.pdf'), e => e.status === 404);
  await A.remover(['4307906/lotes/1/a b.pdf']);
  assert.strictEqual(objetos.size, 0);
  semBucket = true; await assert.rejects(A.enviar('x/y.pdf', PDF, 'application/pdf'), e => e.status === 503 && /ainda não foi criado/.test(e.message)); semBucket = false;
  storageFora = true; await assert.rejects(A.enviar('x/y.pdf', PDF, 'application/pdf'), e => e.status === 502); await assert.rejects(A.remover(['x']), e => e.status === 502); storageFora = false;
  const chave = process.env.SUPABASE_SERVICE_KEY; delete process.env.SUPABASE_SERVICE_KEY;
  await assert.rejects(A.enviar('x/y.pdf', PDF, 'application/pdf'), e => e.status === 503, 'sem a chave de serviço no servidor, nada é tentado');
  process.env.SUPABASE_SERVICE_KEY = chave;
});

/* ── banco simulado e rotas ─────────────────────────────────────────────── */
const consultas = [], anexos = [];
/** consultas com os dados do pedido (fora a leitura do perfil do usuário no município, F018) */
const dados = () => consultas.filter(c => !/seg_usuario_perfis/.test(c.sql));

let semTabela = false, falhaNoInsert = false, existeFeicao = true, qtdNaFeicao = 0;
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: [] };   // projeto do município (F006): consulta fixa pelo código IBGE, sem projeto
    consultas.push({ sql: s, params });
    if (semTabela && /cad_anexos|mapa_temas/.test(s)) { const e = new Error('relation "' + (/cad_anexos/.test(s) ? 'cad_anexos' : 'mapa_temas') + '" does not exist'); e.code = '42P01'; throw e; }
    if (/^SELECT 1 FROM cad_(lotes|quadras|logradouros)/.test(s)) return { rows: existeFeicao ? [{}] : [] };
    if (/count\(\*\)::int AS n FROM cad_anexos/.test(s)) return { rows: [{ n: qtdNaFeicao }] };
    if (/^INSERT INTO cad_anexos/.test(s)) {
      if (falhaNoInsert) throw new Error('banco fora');
      const a = { id: String(anexos.length + 1), cod_ibge: params[0], camada: params[1], feicao_id: params[2], pasta: params[3], nome: params[4], tipo: params[5], tamanho: params[6], caminho: params[7], descricao: params[8], enviado_por_email: params[10] };
      anexos.push(a); const { caminho, cod_ibge, ...publico } = a; return { rows: [publico] };
    }
    if (/^SELECT id, (nome, tipo, )?caminho FROM cad_anexos/.test(s)) return { rows: anexos.filter(a => a.id === String(params[0]) && a.cod_ibge === params[1] && !a.excluido) };
    if (/^UPDATE cad_anexos SET excluido_em/.test(s)) { anexos.filter(a => a.id === String(params[0])).forEach(a => { a.excluido = true; a.motivo = params[2]; }); return { rows: [] }; }
    if (/FROM mapa_temas WHERE cod_ibge = \$1::int$/.test(s) && /count/.test(s)) return { rows: [{ n: 0, existe: false }] };
    if (/^INSERT INTO mapa_temas/.test(s)) return { rows: [{ id: '7', nome: params[1], camada_id: params[2], camada_nome: params[3], config: JSON.parse(params[4]), ativo: true, novo: true }] };
    return { rows: [] };
  },
} };

const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/cadastro', require('../routes/anexos'));
app.use('/api/temas', require('../routes/temas'));
let server, base;
test.before(() => new Promise(ok => { server = app.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; ok(); }); }));
test.after(() => server.close());

const cab = t => (t ? { Authorization: 'Bearer ' + t } : {});
async function enviarArq(token, buf, nome, campos) {
  const fd = new FormData(); Object.entries(campos || {}).forEach(([k, v]) => fd.append(k, String(v)));
  if (buf) fd.append('arquivo', new Blob([buf]), nome);
  const r = await fetchReal(base + '/api/cadastro/4307906/anexos', { method: 'POST', headers: cab(token), body: fd });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}
async function chamar(metodo, caminho, token, corpo) {
  const r = await fetchReal(base + caminho, { method: metodo, headers: Object.assign(cab(token), corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
  return { status: r.status, corpo: await r.json().catch(() => null), cache: r.headers.get('cache-control') };
}

test('anexos: ler exige login; enviar e excluir exigem o perfil admin, e o arquivo nem é lido antes disso', async () => {
  objetos.clear(); chamadasStorage.length = 0; consultas.length = 0;
  assert.strictEqual((await chamar('GET', '/api/cadastro/4307906/anexos')).status, 401);
  assert.strictEqual((await chamar('GET', '/api/cadastro/4307906/anexo/1/link')).status, 401);
  assert.strictEqual((await enviarArq(null, PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 401);
  assert.strictEqual((await enviarArq('tok-comum', PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 403);
  assert.strictEqual((await chamar('DELETE', '/api/cadastro/4307906/anexo/1', 'tok-comum', { motivo: 'motivo válido' })).status, 403);
  assert.strictEqual(chamadasStorage.length, 0, 'nada foi ao armazenamento'); assert.strictEqual(dados().length, 0, 'nada foi ao banco');
});

test('anexos: envio conferido antes de gravar; o arquivo vai ao bucket privado com caminho aleatório', async () => {
  objetos.clear(); anexos.length = 0; chamadasStorage.length = 0;
  const E = (b, n, c) => enviarArq('tok-admin', b, n, c);
  assert.strictEqual((await E(PDF, 'a.pdf', { camada: 'usuarios', id: 1 })).status, 400);
  assert.strictEqual((await E(PDF, 'a.pdf', { camada: 'lotes' })).status, 400);
  assert.strictEqual((await E(PDF, 'a.pdf', { camada: 'lotes', id: '1; drop table' })).status, 400);
  assert.strictEqual((await E(PDF, 'a.pdf', { camada: 'projeto', pasta: '../x' })).status, 400);
  assert.strictEqual((await E(null, null, { camada: 'lotes', id: 1 })).status, 400);
  assert.strictEqual((await E(Buffer.from('<html>' + ' '.repeat(30)), 'a.pdf', { camada: 'lotes', id: 1 })).status, 415);
  existeFeicao = false; assert.strictEqual((await E(PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 404); existeFeicao = true;
  qtdNaFeicao = 30; assert.strictEqual((await E(PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 409); qtdNaFeicao = 0;
  assert.strictEqual(objetos.size, 0, 'nenhuma recusa deixou arquivo no armazenamento');

  const r = await E(PDF, 'Matrícula nº 1.PDF', { camada: 'lotes', id: 15559, descricao: ' Matrícula   atualizada ' });
  assert.strictEqual(r.status, 201);
  assert.deepStrictEqual({ nome: r.corpo.anexo.nome, tipo: r.corpo.anexo.tipo, tamanho: r.corpo.anexo.tamanho, descricao: r.corpo.anexo.descricao, por: r.corpo.anexo.enviado_por_email },
    { nome: 'Matrícula nº 1.pdf', tipo: 'application/pdf', tamanho: PDF.length, descricao: 'Matrícula atualizada', por: 'jean@jm.eng' });
  assert.ok(!('caminho' in r.corpo.anexo), 'o caminho no armazenamento não vai para o navegador');
  const [caminho] = [...objetos.keys()];
  assert.match(caminho, /^4307906\/lotes\/15559\/[0-9a-f-]{36}\.pdf$/);
  assert.ok(!/Matr/.test(caminho));
});

test('anexos: se o banco falha depois do envio, o arquivo é retirado; se o armazenamento falha, nada é gravado', async () => {
  objetos.clear(); anexos.length = 0;
  falhaNoInsert = true;
  assert.strictEqual((await enviarArq('tok-admin', PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 500);
  assert.strictEqual(objetos.size, 0, 'arquivo sem registro não fica no armazenamento'); falhaNoInsert = false;
  storageFora = true;
  const r = await enviarArq('tok-admin', PDF, 'a.pdf', { camada: 'lotes', id: 1 });
  assert.strictEqual(r.status, 502); assert.match(r.corpo.erro, /nada foi gravado/); assert.strictEqual(anexos.length, 0); storageFora = false;
  semBucket = true; assert.strictEqual((await enviarArq('tok-admin', PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 503); semBucket = false;
});

test('anexos: endereço assinado só para o município do anexo; exclusão pede motivo e apaga o arquivo antes de marcar', async () => {
  objetos.clear(); anexos.length = 0;
  await enviarArq('tok-admin', PDF, 'a.pdf', { camada: 'lotes', id: 1 });
  const l = await chamar('GET', '/api/cadastro/4307906/anexo/1/link', 'tok-comum');
  assert.strictEqual(l.status, 200); assert.strictEqual(l.cache, 'no-store'); assert.match(l.corpo.url, /\/object\/sign\/cadastro-anexos\/4307906\/lotes\/1\/.+token=abc$/, 'para abrir no navegador');
  assert.match((await chamar('GET', '/api/cadastro/4307906/anexo/1/link?baixar=1', 'tok-comum')).corpo.url, /token=abc&download=a\.pdf$/, 'para baixar com o nome original');
  assert.strictEqual((await chamar('GET', '/api/cadastro/4304606/anexo/1/link', 'tok-admin')).status, 404, 'outro município não alcança');
  assert.strictEqual((await chamar('DELETE', '/api/cadastro/4307906/anexo/1', 'tok-admin', { motivo: 'x' })).status, 400);
  assert.strictEqual((await chamar('DELETE', '/api/cadastro/4304606/anexo/1', 'tok-admin', { motivo: 'outro município' })).status, 404);
  storageFora = true;
  assert.strictEqual((await chamar('DELETE', '/api/cadastro/4307906/anexo/1', 'tok-admin', { motivo: 'arquivo errado' })).status, 502);
  assert.ok(!anexos[0].excluido, 'sem apagar o arquivo, o registro continua valendo'); storageFora = false;
  assert.strictEqual((await chamar('DELETE', '/api/cadastro/4307906/anexo/1', 'tok-admin', { motivo: 'arquivo errado' })).status, 200);
  assert.strictEqual(objetos.size, 0); assert.strictEqual(anexos[0].motivo, 'arquivo errado');
  assert.strictEqual((await chamar('GET', '/api/cadastro/4307906/anexo/1/link', 'tok-comum')).status, 404);
});

test('sem a migração, anexos e temas respondem 503 e nada vai ao armazenamento', async () => {
  semTabela = true; objetos.clear(); chamadasStorage.length = 0;
  for (const [m, c, corpo] of [['GET', '/api/cadastro/4307906/anexos'], ['GET', '/api/cadastro/4307906/anexo/1/link'], ['DELETE', '/api/cadastro/4307906/anexo/1', { motivo: 'motivo válido' }], ['GET', '/api/temas/4307906']]) {
    const r = await chamar(m, c, 'tok-admin', corpo); assert.strictEqual(r.status, 503, m + ' ' + c); assert.strictEqual(r.corpo.habilitado, false);
  }
  assert.strictEqual((await enviarArq('tok-admin', PDF, 'a.pdf', { camada: 'lotes', id: 1 })).status, 503);
  assert.strictEqual(chamadasStorage.length, 0);
  semTabela = false;
});

/* ── temas ──────────────────────────────────────────────────────────────── */
const T = require('../routes/temas');
const tema = { id: 'cad:lotes', camadaNome: 'Lotes (cadastro)', campo: '__area', campoNome: 'Área', metodo: 'quantis', n: 2, rampa: 'Azuis', tipo: 'faixas', semClasse: 3, salvoEm: 'x',
  classes: [{ min: 1, max: 5, cor: '#eff3ff', rotulo: '1 a 5', qtd: 9 }, { min: 5, max: 9, cor: '#08519c', rotulo: '> 5 a 9' }] };

test('temas: definição conferida e limpa antes de gravar', () => {
  const c = T.conferir({ nome: '  Lotes   por área ', tema });
  assert.strictEqual(c.nome, 'Lotes por área'); assert.strictEqual(c.camadaId, 'cad:lotes'); assert.strictEqual(c.config.modo, 'classes');
  assert.ok(!('semClasse' in c.config) && !('salvoEm' in c.config) && !('qtd' in c.config.classes[0]), 'contagens da tela não são guardadas');
  assert.strictEqual(tema.classes[0].qtd, 9, 'o objeto recebido não é alterado');
  assert.strictEqual(T.conferir({ nome: 'Calor', tema: { id: 'x', camadaNome: 'X', modo: 'calor', raio: 30 } }).config.modo, 'calor');
  // F092 e F093: gradiente e superfície com os limites da escala; cartograma com 1 a 6 atributos coloridos
  const g = { id: 'x', camadaNome: 'X', modo: 'gradiente', campo: 'v', min: 0, max: 5 }, k = { id: 'x', camadaNome: 'X', modo: 'cartograma', atributos: [{ campo: 'a', cor: '#ff0000' }], max: 9 };
  for (const t of [g, { ...g, modo: 'superficie', raio: 300 }, k, { ...k, atributos: Array(6).fill(k.atributos[0]) }]) assert.strictEqual(T.conferir({ nome: 'abc', tema: t }).config.modo, t.modo);
  for (const t of [{ ...g, campo: ' ' }, { ...g, min: null }, { ...g, max: '5' }, { ...g, modo: 'superficie', min: undefined }, { ...k, atributos: [] }, { ...k, atributos: 'a' }, { ...k, atributos: Array(7).fill(k.atributos[0]) }, { ...k, atributos: [null] }, { ...k, atributos: [{ campo: 'a', cor: 'red' }] }, { ...k, atributos: [{ campo: '', cor: '#ff0000' }] }, { ...k, max: 0 }])
    assert.throws(() => T.conferir({ nome: 'abc', tema: t }), e => e.status === 400, JSON.stringify(t));
  const ruins = [{ nome: 'a', tema }, { nome: 'abc' }, { nome: 'abc', tema: [] }, { nome: 'abc', tema: { ...tema, modo: 'outro' } }, { nome: 'abc', tema: { ...tema, id: '' } },
    { nome: 'abc', tema: { ...tema, classes: [] } }, { nome: 'abc', tema: { ...tema, classes: [{ cor: 'javascript:alert(1)' }] } }, { nome: 'abc', tema: { ...tema, campo: '' } },
    { nome: 'abc', tema: { id: 'x', camadaNome: 'X', modo: 'calor', lixo: 'x'.repeat(40000) } }, { nome: 'x'.repeat(81), tema }];
  for (const r of ruins) assert.throws(() => T.conferir(r), e => e.status === 400, JSON.stringify(r).slice(0, 80));
});

test('temas: ler exige login; gravar, ativar/desativar e excluir exigem o perfil admin', async () => {
  assert.strictEqual((await chamar('GET', '/api/temas/4307906')).status, 401);
  assert.strictEqual((await chamar('GET', '/api/temas/4307906', 'tok-comum')).status, 200);
  for (const [m, c, corpo] of [['POST', '/api/temas/4307906', { nome: 'Tema', tema }], ['PATCH', '/api/temas/4307906/1', { ativo: false }], ['DELETE', '/api/temas/4307906/1']]) {
    assert.strictEqual((await chamar(m, c, null, corpo)).status, 401, m); assert.strictEqual((await chamar(m, c, 'tok-comum', corpo)).status, 403, m);
  }
  consultas.length = 0;
  const r = await chamar('POST', '/api/temas/4307906', 'tok-admin', { nome: "Lotes'; drop table x; --", tema });
  assert.strictEqual(r.status, 201);
  const q = consultas.find(x => /^INSERT INTO mapa_temas/.test(x.sql));
  assert.ok(!/drop table/.test(q.sql) && q.params.includes("Lotes'; drop table x; --"), 'valores do usuário vão como parâmetro');
  assert.strictEqual((await chamar('PATCH', '/api/temas/4307906/1', 'tok-admin', { ativo: 'sim' })).status, 400);
  assert.strictEqual((await chamar('PATCH', '/api/temas/4307906/abc', 'tok-admin', { ativo: true })).status, 400);
  assert.strictEqual((await chamar('DELETE', '/api/temas/4307906/9', 'tok-admin')).status, 404);
});

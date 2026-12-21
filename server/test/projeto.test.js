/**
 * Projeto por município — F006 (node --test). Sem banco e sem rede: o banco (db), o Supabase Auth e o Storage (fetch) são
 * simulados; a gravação de verdade, as imagens reais e a tela de login são conferidas nos testes de API e de tela no banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
process.env.SUPABASE_SERVICE_KEY = 'servico-teste';

const B = { projetos: new Map(), aparencia: {}, perfis: [], consultas: [], erro: null, semTabela: false, objetos: new Map(), storage: [] };
const COLUNAS = ['cod_ibge', 'apelido', 'nome', 'status', 'descricao', 'acesso', 'logo', 'banner', 'criado_em', 'atualizado_por', 'atualizado_em'];
const linha = r => Object.fromEntries(COLUNAS.map(c => [c, r[c] === undefined ? null : r[c]]));
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, params) => {
    const s = sql.replace(/\s+/g, ' ').trim(); B.consultas.push({ sql: s, params });
    if (B.erro) throw B.erro;
    if (B.semTabela && /cfg_projeto/.test(s)) { const e = new Error('relation "public.cfg_projeto" does not exist'); e.code = '42P01'; throw e; }
    if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) { const p = B.projetos.get(params[0]); return { rows: p ? [{ status: p.status, acesso: p.acesso }] : [] }; }
    if (/^SELECT cod_ibge, apelido, .* FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) { const p = B.projetos.get(params[0]); return { rows: p ? [linha(p)] : [] }; }
    if (/^SELECT cod_ibge, apelido, .* FROM public\.cfg_projeto WHERE apelido = \$1$/.test(s)) return { rows: [...B.projetos.values()].filter(p => p.apelido === params[0]).map(linha) };
    if (/^SELECT 1 FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: B.projetos.has(params[0]) ? [{ '?column?': 1 }] : [] };
    let m = /^SELECT (logo|banner) AS img FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.exec(s);
    if (m) { const p = B.projetos.get(params[0]); return { rows: p ? [{ img: p[m[1]] || null }] : [] }; }
    if (/^SELECT preferencias FROM public\.cfg_aparencia WHERE escopo = 'municipio' AND chave = \$1$/.test(s)) return { rows: B.aparencia[params[0]] ? [{ preferencias: B.aparencia[params[0]] }] : [] };
    if (/^INSERT INTO public\.cfg_projeto/.test(s)) {
      const [ibge, apelido, nome, status, descricao, acesso, quem] = params;
      if (apelido && [...B.projetos.values()].some(p => p.apelido === apelido && p.cod_ibge !== ibge)) { const e = new Error('duplicate key'); e.code = '23505'; throw e; }
      const p = Object.assign(B.projetos.get(ibge) || { cod_ibge: ibge, criado_em: '2026-12-21T10:00:00Z', logo: null, banner: null },
                              { apelido, nome, status, descricao, acesso, atualizado_por: quem, atualizado_em: '2026-12-21T10:05:00Z' });
      B.projetos.set(ibge, p); return { rows: [linha(p)] };
    }
    m = /^WITH antes AS \(SELECT cod_ibge, (logo|banner) AS velho FROM public\.cfg_projeto WHERE cod_ibge = \$1 FOR UPDATE\) UPDATE public\.cfg_projeto p SET \1 = \$2::jsonb/.exec(s);
    if (m) {
      const p = B.projetos.get(params[0]); if (!p) return { rows: [] };
      const velho = p[m[1]] || null; p[m[1]] = params[1] == null ? null : JSON.parse(params[1]); p.atualizado_por = params[2];
      return { rows: [Object.assign(linha(p), { velho })] };
    }
    if (/FROM seg_usuario_perfis u JOIN seg_perfis p/.test(s)) {
      const r = B.perfis.find(x => x.ibge === params[0] && x.email === String(params[1]).toLowerCase());
      return { rows: r ? [{ id: r.id, nome: r.nome, permissoes: r.permissoes, ligacao: r.id, usuario_id: r.usuario_id }] : [] };
    }
    throw new Error('consulta não imitada: ' + s.slice(0, 80));
  },
} };
const USUARIOS = {
  'tok-comum': { id: 'u-1', email: 'operador@prefeitura.rs', app_metadata: {} },
  'tok-perfil': { id: 'u-4', email: 'fiscal@prefeitura.rs', app_metadata: {} },
  'tok-admin': { id: 'u-9', email: 'admin@prefeitura.rs', app_metadata: { role: 'admin' } },
};
global.fetch = async (url, opts) => {
  const u = String(url), h = (opts && opts.headers) || {};
  if (u.includes('/auth/v1/user')) {
    const us = USUARIOS[String(h.Authorization || '').replace('Bearer ', '')];
    return new Response(JSON.stringify(us || { msg: 'invalid' }), { status: us ? 200 : 401 });
  }
  B.storage.push((opts && opts.method || 'GET') + ' ' + u.replace('https://exemplo.supabase.co/storage/v1', ''));
  if (h.Authorization !== 'Bearer servico-teste') return new Response('{}', { status: 403 });
  let m = /\/storage\/v1\/object\/cadastro-anexos\/(.+)$/.exec(u);
  if (m && opts.method === 'POST') { const k = decodeURIComponent(m[1]); B.objetos.set(k, { buf: Buffer.from(opts.body), tipo: h['Content-Type'] }); return new Response('{"Key":"x"}', { status: 200 }); }
  m = /\/storage\/v1\/object\/authenticated\/cadastro-anexos\/(.+)$/.exec(u);
  if (m) { const o = B.objetos.get(decodeURIComponent(m[1])); return o ? new Response(o.buf, { status: 200, headers: { 'Content-Type': o.tipo } }) : new Response('{"error":"not_found"}', { status: 400 }); }
  if (/\/storage\/v1\/object\/cadastro-anexos$/.test(u) && opts.method === 'DELETE') { JSON.parse(opts.body).prefixes.forEach(k => B.objetos.delete(k)); return new Response('[]', { status: 200 }); }
  return new Response('{}', { status: 404 });
};

const P = require('../projeto');
const { exigirLogin } = require('../auth');
const PERM = require('../permissoes');
const ROTAS = require('../routes/projetos');

/* imagens mínimas, montadas byte a byte pelos formatos oficiais (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X) */
function png(w, h) {
  const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[24] = 8; b[25] = 6; return b;
}
function jpeg(w, h, sof = 0xC0) {
  const app0 = Buffer.from([0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const dht = Buffer.from([0xFF, 0xC4, 0x00, 0x04, 0x00, 0x00]);
  const sofb = Buffer.from([0xFF, sof, 0x00, 0x0B, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x01, 0x01, 0x11, 0x00]);
  return Buffer.concat([Buffer.from([0xFF, 0xD8]), app0, Buffer.from([0xFF, 0xFF]), dht, sofb, Buffer.from([0xFF, 0xDA, 0x00, 0x02, 0xFF, 0xD9])]);
}
function webp(tipo, w, h) {
  const b = Buffer.alloc(40); b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(32, 4); b.write('WEBP', 8, 'latin1'); b.write(tipo, 12, 'latin1'); b.writeUInt32LE(20, 16);
  if (tipo === 'VP8 ') { b[23] = 0x9D; b[24] = 0x01; b[25] = 0x2A; b.writeUInt16LE(w, 26); b.writeUInt16LE(h, 28); }
  if (tipo === 'VP8L') { b[20] = 0x2F; b.writeUInt32LE(((w - 1) & 0x3FFF) | (((h - 1) & 0x3FFF) << 14), 21); }
  if (tipo === 'VP8X') { b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); }
  return b;
}

test('conferência dos dados: campos conhecidos, nome, status, acesso, descrição e apelido', () => {
  assert.deepStrictEqual(P.conferir({ nome: '  SGA   Farroupilha ', status: 'implantacao', descricao: ' Cadastro\r\n\r\n\r\nmultifinalitário\u0007 ', acesso: 'restrito', apelido: 'farroupilha' }),
    { apelido: 'farroupilha', nome: 'SGA Farroupilha', status: 'implantacao', descricao: 'Cadastro\n\nmultifinalitário', acesso: 'restrito' });
  assert.deepStrictEqual(P.conferir({ nome: 'ab' }), { apelido: null, nome: 'ab', status: 'ativo', descricao: null, acesso: 'aberto' }, 'padrões: ativo e aberto');
  assert.strictEqual(P.conferir({ nome: 'X1', apelido: '' }).apelido, null);
  assert.strictEqual(P.conferir({ nome: 'X1', apelido: 'nova-prata' }).apelido, 'nova-prata');
  assert.strictEqual(P.conferir({ nome: 'x'.repeat(120) }).nome.length, 120);
  assert.strictEqual(P.conferir({ nome: 'X1', descricao: 'd'.repeat(1000) }).descricao.length, 1000);
  const erro = (b, re) => assert.throws(() => P.conferir(b), e => e.status === 400 && re.test(e.message), re.source);
  erro(null, /objeto/); erro([], /objeto/); erro('x', /objeto/);
  erro({ nome: 'ok', cor: 'azul' }, /campo desconhecido: cor/);
  erro({ nome: ' a ' }, /nome do projeto tem de 2 a 120/); erro({ nome: 'x'.repeat(121) }, /2 a 120/); erro({ nome: 12 }, /2 a 120/); erro({}, /2 a 120/);
  erro({ nome: 'ok', status: 'suspenso' }, /status não aceito/); erro({ nome: 'ok', status: '' }, /status não aceito/);
  erro({ nome: 'ok', acesso: 'fechado' }, /acesso não aceito/);
  erro({ nome: 'ok', descricao: 'd'.repeat(1001) }, /no máximo 1000/); erro({ nome: 'ok', descricao: ['a'] }, /é um texto/);
  for (const a of ['Farroupilha', 'são-josé', 'nova--prata', '-nova', 'nova-', 'nova prata', 'a'.repeat(61), 4307906, 'x/../y'])
    erro({ nome: 'ok', apelido: a }, /apelido inválido/);
});

test('tamanho em pixels lido do conteúdo: PNG, JPEG (linha de base e progressivo) e WebP (VP8, VP8L e VP8X)', () => {
  assert.deepStrictEqual(P.dimensoes(png(640, 200), 'image/png'), { largura: 640, altura: 200 });
  assert.deepStrictEqual(P.dimensoes(jpeg(1200, 300), 'image/jpeg'), { largura: 1200, altura: 300 });
  assert.deepStrictEqual(P.dimensoes(jpeg(800, 600, 0xC2), 'image/jpeg'), { largura: 800, altura: 600 }, 'progressivo (SOF2)');
  assert.deepStrictEqual(P.dimensoes(webp('VP8 ', 500, 120), 'image/webp'), { largura: 500, altura: 120 });
  assert.deepStrictEqual(P.dimensoes(webp('VP8L', 4000, 1), 'image/webp'), { largura: 4000, altura: 1 });
  assert.deepStrictEqual(P.dimensoes(webp('VP8X', 16000, 2), 'image/webp'), { largura: 16000, altura: 2 });
  assert.strictEqual(P.dimensoes(png(0, 10), 'image/png'), null, 'largura zero');
  const semIhdr = png(10, 10); semIhdr.write('IDAT', 12, 'latin1'); assert.strictEqual(P.dimensoes(semIhdr, 'image/png'), null);
  assert.strictEqual(P.dimensoes(Buffer.from([0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02]), 'image/jpeg'), null, 'dados antes do quadro');
  assert.strictEqual(P.dimensoes(Buffer.from([0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02, 0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x40, 0x00, 0x40, 0x01, 0x01, 0x11, 0x00]), 'image/jpeg'), null,
    'o que vem depois do início dos dados (SOS) não é lido como quadro');
  const escala = webp('VP8 ', 500, 120); escala.writeUInt16LE(500 | 0x4000, 26); escala.writeUInt16LE(120 | 0x8000, 28);
  assert.deepStrictEqual(P.dimensoes(escala, 'image/webp'), { largura: 500, altura: 120 }, 'VP8: os 2 bits de escala ficam de fora do tamanho');
  assert.strictEqual(P.dimensoes(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x01, 0x00, 0x00]), 'image/jpeg'), null, 'tamanho de segmento inválido');
  assert.strictEqual(P.dimensoes(Buffer.from([0xFF, 0xD8, 0x00, 0x00, 0x00, 0x00]), 'image/jpeg'), null, 'sem marcador');
  const vp8 = webp('VP8 ', 10, 10); vp8[25] = 0; assert.strictEqual(P.dimensoes(vp8, 'image/webp'), null, 'VP8 sem o código de início');
  const vp8l = webp('VP8L', 10, 10); vp8l[20] = 0; assert.strictEqual(P.dimensoes(vp8l, 'image/webp'), null, 'VP8L sem a assinatura');
  assert.strictEqual(P.dimensoes(webp('ALPH', 10, 10), 'image/webp'), null);
  assert.strictEqual(P.dimensoes(png(10, 10), 'image/gif'), null); assert.strictEqual(P.dimensoes('x', 'image/png'), null);
});

test('conferência das imagens: tipo pelo conteúdo, bytes e pixels de cada uma', () => {
  assert.deepStrictEqual(P.conferirImagem('logo', png(256, 256)), { tipo: 'image/png', bytes: 33, largura: 256, altura: 256 });
  assert.deepStrictEqual(P.conferirImagem('banner', jpeg(1600, 400)).largura, 1600);
  assert.strictEqual(P.conferirImagem('logo', webp('VP8X', 32, 32)).tipo, 'image/webp');
  assert.strictEqual(P.conferirImagem('banner', png(4000, 60)).altura, 60);
  const erro = (q, b, st, re) => assert.throws(() => P.conferirImagem(q, b), e => e.status === st && re.test(e.message), re.source);
  erro('fundo', png(100, 100), 404, /imagem desconhecida/); erro('constructor', png(100, 100), 404, /imagem desconhecida/);
  erro('logo', null, 400, /campo "arquivo"/); erro('logo', Buffer.alloc(0), 400, /campo "arquivo"/);
  erro('logo', Buffer.concat([png(100, 100), Buffer.alloc(1024 * 1024)]), 413, /logotipo passa do limite de 1 MB/);
  assert.strictEqual(P.conferirImagem('banner', Buffer.concat([png(1000, 300), Buffer.alloc(2 * 1024 * 1024)])).largura, 1000, 'banner aceita até 3 MB');
  erro('banner', Buffer.concat([png(1000, 300), Buffer.alloc(3 * 1024 * 1024)]), 413, /banner passa do limite de 3 MB/);
  erro('logo', Buffer.from('%PDF-1.4 ' + 'x'.repeat(40)), 400, /PNG, JPEG ou WebP/);
  erro('logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'), 400, /PNG, JPEG ou WebP/);
  erro('logo', Buffer.from('GIF89a' + '\0'.repeat(20), 'latin1'), 400, /PNG, JPEG ou WebP/);
  const ruim = png(100, 100); ruim.write('IDAT', 12, 'latin1'); erro('logo', ruim, 400, /parece danificado/);
  erro('logo', png(31, 100), 400, /31 × 100 px; o aceito vai de 32 × 32 a 2000 × 2000/);
  erro('logo', png(100, 2001), 400, /100 × 2001/);
  erro('banner', png(299, 100), 400, /de 300 × 60 a 4000 × 4000/); erro('banner', png(400, 59), 400, /400 × 59/); erro('banner', webp('VP8X', 4001, 400), 400, /4001 × 400/);
});

test('estado do projeto: lido uma vez a cada 30 s; sem a tabela vale como sem projeto; falha do banco recusa', async () => {
  B.projetos.clear(); P.esquecer(); B.consultas.length = 0;
  B.projetos.set(4300001, { cod_ibge: 4300001, nome: 'A', status: 'inativo', acesso: 'aberto' });
  assert.deepStrictEqual(await P.estado(4300001), { status: 'inativo', acesso: 'aberto' });
  assert.strictEqual(await P.estado(4300002), null);
  B.projetos.get(4300001).status = 'ativo';
  assert.strictEqual((await P.estado(4300001)).status, 'inativo', 'em memória');
  assert.strictEqual(B.consultas.length, 2);
  P._cache.get(4300001).ate = Date.now() - 1;
  assert.strictEqual((await P.estado(4300001)).status, 'ativo', 'passou o prazo: lê de novo');
  P.esquecer(4300002); B.semTabela = true;
  assert.strictEqual(await P.estado(4300002), null); B.semTabela = false;
  P.esquecer(); B.erro = Object.assign(new Error('conexão perdida'), { code: '08006' });
  await assert.rejects(P.estado(4300001), e => e.status === 500 && /falha ao conferir o projeto/.test(e.message));
  B.erro = null; assert.ok(!P._cache.has(4300001), 'a falha não fica guardada');
  assert.strictEqual(P.VALIDADE_MS, 30000);
});

test('regra do projeto: inativo só o administrador; restrito só quem tem perfil; aberto como antes', async () => {
  B.projetos.clear(); P.esquecer(); B.perfis = [{ ibge: 4300001, email: 'fiscal@prefeitura.rs', usuario_id: 'u-4', id: 7, nome: 'Fiscal', permissoes: { pesquisa: true } }];
  const comum = { id: 'u-1', email: 'operador@prefeitura.rs', admin: false }, fiscal = { id: 'u-4', email: 'fiscal@prefeitura.rs', admin: false }, admin = { id: 'u-9', admin: true };
  assert.strictEqual(await P.recusaDoProjeto(comum, 4300001), null, 'sem projeto');
  assert.deepStrictEqual((await PERM.acessoDe(comum, 4300001)).recursos, PERM.SEM_PERFIL);
  B.projetos.set(4300001, { cod_ibge: 4300001, nome: 'A', status: 'ativo', acesso: 'aberto' }); P.esquecer();
  assert.strictEqual(await P.recusaDoProjeto(comum, 4300001), null, 'aberto');
  B.projetos.get(4300001).acesso = 'restrito'; P.esquecer();
  assert.strictEqual(await P.recusaDoProjeto(comum, 4300001), P.TEXTO_RESTRITO);
  assert.deepStrictEqual((await PERM.acessoDe(comum, 4300001)).recursos, [], 'restrito: sem perfil, nada');
  assert.strictEqual(await P.recusaDoProjeto(fiscal, 4300001), null, 'com perfil');
  assert.deepStrictEqual((await PERM.acessoDe(fiscal, 4300001)).recursos, ['pesquisa']);
  assert.strictEqual(await P.recusaDoProjeto(admin, 4300001), null);
  B.projetos.get(4300001).status = 'inativo'; P.esquecer();
  assert.strictEqual(await P.recusaDoProjeto(fiscal, 4300001), P.TEXTO_INATIVO);
  assert.strictEqual(await P.recusaDoProjeto(comum, 4300001), P.TEXTO_INATIVO);
  assert.deepStrictEqual((await PERM.acessoDe(fiscal, 4300001)).recursos, [], 'inativo: nem com perfil');
  assert.deepStrictEqual((await PERM.acessoDe(admin, 4300001)).recursos, PERM.TODOS);
  assert.strictEqual(await P.recusaDoProjeto(admin, 4300001), null);
  assert.strictEqual(await P.recusaDoProjeto(null, 4300001), null);
  B.projetos.get(4300001).status = 'implantacao'; B.projetos.get(4300001).acesso = 'aberto'; P.esquecer();
  assert.strictEqual(await P.recusaDoProjeto(comum, 4300001), null, 'em implantação segue aberto');
});

/* ── rotas ───────────────────────────────────────────────────────────────── */
const express = require('express');
const app = express();
app.use(express.json());
app.use(P.bloqueioPublico());
app.use('/api/projetos', ROTAS);
app.get('/api/cadastro/:ibge/camada/lotes', exigirLogin, (req, res) => res.json({ ok: true, quem: req.usuario.id }));
app.get('/api/cadastro/resumo-geral', exigirLogin, (req, res) => res.json({ ok: true }));
for (const r of ['/api/publico/:ibge', '/api/publico/:ibge/lotes', '/api/cadastro/:ibge/publico/lote/:id', '/api/cadastro/:ibge/autocadastro', '/api/cadastro/:ibge/publico/campos',
                 '/api/cadastro/:ibge/autocadastro/config', '/api/processo/:ibge/publico/categorias']) app.get(r, (req, res) => res.json({ ok: true }));
let server, porta;
test.before(() => new Promise(ok => { server = app.listen(0, () => { porta = server.address().port; ok(); }); }));
test.after(() => server.close());
const pedir = (metodo, rota, tok, corpo, extra) => new Promise((ok, erro) => {
  let dados = null; const h = Object.assign({}, extra || {});
  if (corpo && corpo.arquivo) {
    const fr = '----sga' + Date.now();
    dados = Buffer.concat([Buffer.from('--' + fr + '\r\nContent-Disposition: form-data; name="arquivo"; filename="' + (corpo.nome || 'img.png') + '"\r\nContent-Type: ' + (corpo.tipo || 'image/png') + '\r\n\r\n'),
                           corpo.arquivo, Buffer.from('\r\n--' + fr + '--\r\n')]);
    h['Content-Type'] = 'multipart/form-data; boundary=' + fr;
  } else if (corpo != null) { dados = Buffer.from(JSON.stringify(corpo)); h['Content-Type'] = 'application/json'; }
  if (tok) h.Authorization = 'Bearer ' + tok; if (dados) h['Content-Length'] = dados.length;
  const r = http.request({ host: '127.0.0.1', port: porta, path: rota, method: metodo, headers: h }, res => {
    const b = []; res.on('data', d => b.push(d)); res.on('end', () => { const buf = Buffer.concat(b); let j = null; try { j = JSON.parse(buf); } catch (_) {} ok({ status: res.statusCode, h: res.headers, j, buf }); });
  }); r.on('error', erro); if (dados) r.write(dados); r.end();
});

test('rotas do administrador: login e perfil admin antes de tudo; grava e devolve a configuração', async () => {
  B.projetos.clear(); P.esquecer(); B.aparencia = {}; B.consultas.length = 0;
  assert.strictEqual((await pedir('GET', '/api/projetos/4307906')).status, 401);
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906', null, { nome: 'SGA Farroupilha' })).status, 401);
  assert.strictEqual((await pedir('GET', '/api/projetos/4307906', 'tok-comum')).status, 403);
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906', 'tok-comum', { nome: 'SGA Farroupilha' })).status, 403);
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906/logo', 'tok-comum', { arquivo: png(100, 100) })).status, 403);
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906/banner', 'tok-comum', { arquivo: Buffer.concat([png(400, 100), Buffer.alloc(4 * 1024 * 1024)]) })).status, 403,
    'o arquivo nem é lido antes do perfil admin (seria 413)');
  assert.strictEqual((await pedir('DELETE', '/api/projetos/4307906/logo', 'tok-comum')).status, 403);
  assert.strictEqual(B.consultas.length, 0, 'nada chega ao banco antes do perfil admin');
  assert.strictEqual(B.storage.length, 0, 'nem ao armazenamento');
  assert.strictEqual((await pedir('GET', '/api/projetos/43079', 'tok-admin')).status, 400);
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906/fundo', 'tok-admin', { arquivo: png(100, 100) })).status, 404);
  assert.strictEqual((await pedir('DELETE', '/api/projetos/4307906/toString', 'tok-admin')).status, 404);
  let r = await pedir('GET', '/api/projetos/4307906', 'tok-admin');
  assert.deepStrictEqual([r.status, r.j.habilitado, r.j.projeto, r.j.cod_ibge, r.h['cache-control']], [200, true, null, 4307906, 'private, no-store']);
  assert.deepStrictEqual(r.j.limites.logo, { bytes: 1048576, min: [32, 32], max: [2000, 2000], tipos: ['image/png', 'image/jpeg', 'image/webp'] });
  assert.deepStrictEqual(r.j.status, { ativo: 'Ativo', implantacao: 'Em implantação', inativo: 'Inativo' });
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'X' })).status, 400);
  assert.strictEqual((await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA', senha: '1' })).status, 400);
  assert.ok(!B.consultas.some(c => /^INSERT/.test(c.sql)), 'entrada ruim não chega ao banco');
  r = await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA Farroupilha', status: 'implantacao', descricao: 'Cadastro multifinalitário', acesso: 'aberto', apelido: 'farroupilha' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.j.cod_ibge, r.j.nome, r.j.status, r.j.descricao, r.j.acesso, r.j.apelido, r.j.atualizado_por, r.j.logo, r.j.banner],
    [4307906, 'SGA Farroupilha', 'implantacao', 'Cadastro multifinalitário', 'aberto', 'farroupilha', 'admin@prefeitura.rs', null, null]);
  const ins = B.consultas.filter(c => /^INSERT/.test(c.sql)).pop();
  assert.deepStrictEqual(ins.params, [4307906, 'farroupilha', 'SGA Farroupilha', 'implantacao', 'Cadastro multifinalitário', 'aberto', 'admin@prefeitura.rs']);
  B.projetos.set(4313300, { cod_ibge: 4313300, apelido: 'nova-prata', nome: 'NP', status: 'ativo', acesso: 'aberto' });
  r = await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA Farroupilha', apelido: 'nova-prata' });
  assert.deepStrictEqual([r.status, r.j.erro], [409, 'este apelido já é usado pelo projeto de outro município']);
  B.semTabela = true;
  r = await pedir('GET', '/api/projetos/4307906', 'tok-admin'); assert.deepStrictEqual([r.status, r.j.habilitado], [200, false]);
  r = await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA Farroupilha' }); assert.deepStrictEqual([r.status, r.j.erro], [503, 'o projeto por município ainda não foi habilitado neste ambiente']);
  B.semTabela = false;
  B.erro = new Error('falha do banco'); r = await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA Farroupilha' });
  assert.deepStrictEqual([r.status, r.j.erro], [500, 'falha no projeto do município']); B.erro = null;
});

test('imagens: conferidas, gravadas no bucket privado com nome aleatório, a antiga apagada; leitura pública com versão e ETag', async () => {
  B.projetos.clear(); P.esquecer(); B.objetos.clear(); B.storage.length = 0; ROTAS._imagens.clear();
  let r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: png(200, 200) });
  assert.deepStrictEqual([r.status, r.j.erro], [409, 'grave primeiro o nome do projeto; depois envie o logotipo']);
  assert.strictEqual(B.objetos.size, 0);
  await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA Farroupilha', apelido: 'farroupilha' });
  r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: Buffer.from('%PDF-1.7 ' + 'x'.repeat(50)), nome: 'logo.png', tipo: 'image/png' });
  assert.deepStrictEqual([r.status, /PNG, JPEG ou WebP/.test(r.j.erro)], [400, true], 'o tipo informado pelo navegador não vale');
  r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: Buffer.concat([png(100, 100), Buffer.alloc(3 * 1024 * 1024)]) });
  assert.deepStrictEqual([r.status, r.j.erro], [413, 'a imagem passa do limite de 3 MB']);
  r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: png(10, 10) });
  assert.strictEqual(r.status, 400); assert.strictEqual(B.objetos.size, 0, 'nada foi ao armazenamento');
  r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: png(240, 120) });
  assert.strictEqual(r.status, 200);
  const l1 = B.projetos.get(4307906).logo;
  assert.match(l1.caminho, /^4307906\/identidade\/logo\/[0-9a-f-]{36}\.png$/);
  assert.deepStrictEqual([l1.tipo, l1.bytes, l1.largura, l1.altura], ['image/png', 33, 240, 120]);
  const v1 = l1.caminho.split('/').pop().replace('.png', '');
  assert.deepStrictEqual(r.j.logo, { url: '/api/projetos/publico/4307906/logo?v=' + v1, largura: 240, altura: 120, tipo: 'image/png', bytes: 33, enviado_em: l1.enviado_em });
  assert.ok(B.objetos.has(l1.caminho));
  // leitura pública
  r = await pedir('GET', '/api/projetos/publico/4307906/logo?v=' + v1);
  assert.strictEqual(r.status, 200); assert.ok(r.buf.equals(png(240, 120)));
  assert.deepStrictEqual([r.h['content-type'], r.h['cache-control'], r.h.etag, r.h['x-content-type-options'], r.h['cross-origin-resource-policy'], r.h['content-security-policy']],
    ['image/png', 'public, max-age=31536000, immutable', '"' + v1 + '"', 'nosniff', 'cross-origin', "default-src 'none'"]);
  r = await pedir('GET', '/api/projetos/publico/4307906/logo?v=antiga');
  assert.deepStrictEqual([r.status, r.h['cache-control']], [200, 'public, max-age=300'], 'versão que não é a atual: guarda por pouco tempo');
  const lidas = B.storage.filter(x => /authenticated/.test(x)).length;
  assert.strictEqual(lidas, 1, 'a segunda leitura veio da memória da API');
  ROTAS._imagens.clear(); B.storage.length = 0;
  r = await pedir('GET', '/api/projetos/publico/4307906/logo', null, null, { 'If-None-Match': '"' + v1 + '"' });
  assert.deepStrictEqual([r.status, r.buf.length], [304, 0]);
  assert.strictEqual(B.storage.length, 0, '304 sem ler o armazenamento');
  const tipoReal = B.projetos.get(4307906).logo.tipo; B.projetos.get(4307906).logo.tipo = 'text/html';
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/4307906/logo')).status, 404, 'tipo gravado fora dos aceitos não sai');
  B.projetos.get(4307906).logo.tipo = tipoReal;
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/4307906/banner')).status, 404);
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/4307906/constructor')).status, 404);
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/4300001/logo')).status, 404);
  // troca: a antiga é apagada do armazenamento
  r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: jpeg(300, 300), nome: 'logo.jpg', tipo: 'image/jpeg' });
  assert.strictEqual(r.status, 200);
  const l2 = B.projetos.get(4307906).logo;
  assert.match(l2.caminho, /\.jpg$/); assert.notStrictEqual(l2.caminho, l1.caminho);
  await new Promise(ok => setTimeout(ok, 30));
  assert.ok(!B.objetos.has(l1.caminho), 'a imagem anterior saiu do armazenamento'); assert.ok(B.objetos.has(l2.caminho));
  r = await pedir('GET', '/api/projetos/publico/4307906/logo');
  assert.deepStrictEqual([r.status, r.h['content-type']], [200, 'image/jpeg']);
  // banner
  r = await pedir('PUT', '/api/projetos/4307906/banner', 'tok-admin', { arquivo: webp('VP8X', 1600, 400), nome: 'b.webp', tipo: 'image/webp' });
  assert.deepStrictEqual([r.status, r.j.banner.largura, r.j.banner.altura, r.j.logo.tipo], [200, 1600, 400, 'image/jpeg']);
  // falha do armazenamento ao gravar o registro: o arquivo novo não fica de sobra
  const antes = new Set(B.objetos.keys());
  B.erroUpdate = true;
  const q = require.cache[dbPath].exports.query;
  require.cache[dbPath].exports.query = async (sql, params) => { if (/^WITH antes/.test(sql.replace(/\s+/g, ' ').trim())) throw new Error('queda'); return q(sql, params); };
  r = await pedir('PUT', '/api/projetos/4307906/logo', 'tok-admin', { arquivo: png(64, 64) });
  require.cache[dbPath].exports.query = q;
  assert.strictEqual(r.status, 500);
  await new Promise(ok => setTimeout(ok, 30));
  assert.deepStrictEqual(new Set(B.objetos.keys()), antes, 'o arquivo enviado foi apagado');
  assert.strictEqual(B.projetos.get(4307906).logo.caminho, l2.caminho, 'o registro segue com a imagem anterior');
  // retirar
  r = await pedir('DELETE', '/api/projetos/4307906/logo', 'tok-admin');
  assert.deepStrictEqual([r.status, r.j.logo], [200, null]);
  await new Promise(ok => setTimeout(ok, 30));
  assert.ok(!B.objetos.has(l2.caminho));
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/4307906/logo')).status, 404);
  assert.strictEqual((await pedir('DELETE', '/api/projetos/4300001/banner', 'tok-admin')).status, 404);
});

test('identidade pública da tela de login: por código IBGE ou apelido, só o que é público, com a cor do município', async () => {
  B.projetos.clear(); P.esquecer(); B.aparencia = {};
  B.projetos.set(4307906, { cod_ibge: 4307906, apelido: 'farroupilha', nome: 'SGA Farroupilha', status: 'implantacao', descricao: 'Cadastro', acesso: 'restrito',
    logo: { caminho: '4307906/identidade/logo/11111111-2222-3333-4444-555555555555.png', tipo: 'image/png', bytes: 9, largura: 64, altura: 64 }, banner: null, atualizado_por: 'admin@prefeitura.rs' });
  B.aparencia['4307906'] = { cor: 'azul', tema: 'claro' };
  let r = await pedir('GET', '/api/projetos/publico/farroupilha');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.j, { cod_ibge: 4307906, apelido: 'farroupilha', nome: 'SGA Farroupilha', status: 'implantacao', status_rotulo: 'Em implantação', descricao: 'Cadastro',
    logo: { url: '/api/projetos/publico/4307906/logo?v=11111111-2222-3333-4444-555555555555', largura: 64, altura: 64 }, banner: null, cor: 'azul' });
  assert.ok(!('acesso' in r.j) && !('atualizado_por' in r.j), 'a regra de acesso e quem alterou não saem');
  assert.strictEqual(r.h['cache-control'], 'public, max-age=60');
  assert.deepStrictEqual((await pedir('GET', '/api/projetos/publico/4307906')).j.nome, 'SGA Farroupilha');
  B.aparencia['4307906'] = { cor: '#ff0000' };
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/4307906')).j.cor, null, 'cor fora das aceitas não sai');
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/canoas')).status, 404);
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/Farroupilha')).status, 400);
  assert.strictEqual((await pedir('GET', '/api/projetos/publico/' + encodeURIComponent("x' or 1=1"))).status, 400);
  B.semTabela = true; assert.strictEqual((await pedir('GET', '/api/projetos/publico/farroupilha')).status, 404); B.semTabela = false;
});

test('regra do projeto nas rotas: inativo e restrito barram o usuário comum; canais públicos param no inativo; administrador segue', async () => {
  B.projetos.clear(); P.esquecer(); B.perfis = [{ ibge: 4307906, email: 'fiscal@prefeitura.rs', usuario_id: 'u-4', id: 7, nome: 'Fiscal', permissoes: { pesquisa: true } }];
  const ver = async (tok, rota = '/api/cadastro/4307906/camada/lotes') => { const r = await pedir('GET', rota, tok); return r.status + (r.j && r.j.erro ? ' ' + r.j.erro : ''); };
  assert.strictEqual(await ver('tok-comum'), '200', 'sem projeto: como antes');
  let g = await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA', acesso: 'restrito' });
  assert.strictEqual(g.status, 200);
  assert.strictEqual(await ver('tok-comum'), '403 ' + P.TEXTO_RESTRITO, 'a gravação vale na hora (sem esperar os 30 s)');
  g = await pedir('PUT', '/api/projetos/4307906', 'tok-admin', { nome: 'SGA', acesso: 'aberto' });
  assert.strictEqual(await ver('tok-comum'), '200');
  B.projetos.clear(); P.esquecer();
  assert.strictEqual(await ver(null), '401 login necessário');
  B.projetos.set(4307906, { cod_ibge: 4307906, nome: 'SGA', status: 'ativo', acesso: 'restrito' }); P.esquecer();
  assert.strictEqual(await ver('tok-comum'), '403 ' + P.TEXTO_RESTRITO);
  assert.strictEqual((await pedir('GET', '/api/cadastro/4307906/camada/lotes', 'tok-comum')).j.projeto, true);
  assert.strictEqual(await ver('tok-perfil'), '200');
  assert.strictEqual(await ver('tok-admin'), '200');
  assert.strictEqual(await ver('tok-comum', '/api/cadastro/4300001/camada/lotes'), '200', 'outro município não muda');
  assert.strictEqual(await ver('tok-comum', '/api/cadastro/resumo-geral'), '200', 'rota sem município não muda');
  for (const p of ['/api/publico/4307906', '/api/cadastro/4307906/publico/lote/3', '/api/cadastro/4307906/autocadastro', '/api/processo/4307906/publico/categorias'])
    assert.strictEqual(await ver(null, p), '200', 'restrito não fecha os canais públicos: ' + p);
  B.projetos.get(4307906).status = 'inativo'; P.esquecer();
  assert.strictEqual(await ver('tok-perfil'), '403 ' + P.TEXTO_INATIVO);
  assert.strictEqual(await ver('tok-admin'), '200');
  for (const p of ['/api/publico/4307906', '/api/publico/4307906/lotes', '/api/cadastro/4307906/publico/lote/3', '/api/cadastro/4307906/autocadastro', '/api/processo/4307906/publico/categorias'])
    assert.strictEqual(await ver(null, p), '403 o projeto deste município está inativo', p);
  for (const p of ['/api/cadastro/4307906/publico/campos', '/api/cadastro/4307906/autocadastro/config', '/api/publico/4300001', '/api/cadastro/4300001/autocadastro'])
    assert.strictEqual(await ver(null, p), '200', 'configuração e outros municípios seguem: ' + p);
  P.esquecer(); B.erro = new Error('queda');
  assert.strictEqual(await ver('tok-comum'), '500 falha ao conferir o projeto do município');
  assert.strictEqual(await ver(null, '/api/publico/4307906'), '500 falha ao conferir o projeto do município');
  B.erro = null; P.esquecer();
});

// Esquema base do monitoramento (F004): docker/banco/15-esquema-base.sql cria, num banco novo, as tabelas anteriores às migrações.
// Aqui só o que dá para conferir sem banco: o arquivo entra na criação do banco do Docker, só cria estrutura, não traz dado
// nem segredo, dá à chave pública só leitura, e nenhuma migração cria as mesmas tabelas.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '../..'), ler = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const SQL = ler('docker/banco/15-esquema-base.sql');
const TABELAS = [...SQL.matchAll(/^CREATE TABLE public\.(\w+) \(/gm)].map(m => m[1]).sort();

test('esquema base: entra na criação do banco do Docker, entre a compatibilidade e as migrações', () => {
  const copias = [...ler('docker/banco/Dockerfile').matchAll(/\/docker-entrypoint-initdb\.d\/(\S+)/g)].map(m => m[1]);
  assert.deepStrictEqual(copias, ['05-compat-supabase.sql', '15-esquema-base.sql', '20-migracoes.sh']);
  assert.deepStrictEqual([...copias].sort(), copias, 'a imagem roda os arquivos na ordem do nome');
});

test('esquema base: num banco que já tem a base, não faz nada; num banco novo, cria tudo de uma vez', () => {
  const ini = SQL.indexOf("select to_regclass('public.municipios') is not null as sga_base_ja_existe \\gset");
  assert.ok(ini > 0 && ini < SQL.indexOf('CREATE '), 'a conferência vem antes de qualquer criação');
  assert.match(SQL.slice(ini, SQL.indexOf('begin;')), /\\if :sga_base_ja_existe\n[^\n]*\n\s*\\quit\n\\endif/);
  assert.match(SQL, /\nbegin;\n[\s\S]*\ncommit;\s*$/);
});

test('esquema base: as 35 tabelas do monitoramento, só estrutura, sem dado e sem segredo', () => {
  assert.strictEqual(TABELAS.length, 35);
  for (const t of ['municipios', 'estacoes_ana', 'alertas_emitidos', 'relatos_cidadao', 'manchas_inundacao', 'cnefe_enderecos', 'cotas_referencia']) assert.ok(TABELAS.includes(t), t);
  assert.strictEqual((SQL.match(/^\s*(insert|copy|update|delete|truncate|drop)\s/gim) || []).length, 0, 'nenhuma instrução de dado ou de exclusão');
  assert.doesNotMatch(SQL, /https?:\/\/|postgres(ql)?:\/\/|sb_(secret|publishable)_|eyJ[A-Za-z0-9_-]{10,}|password/i);
});

test('esquema base: a chave pública recebe só leitura, e só nas tabelas que o painel lê direto', () => {
  const grants = [...SQL.matchAll(/^GRANT (.+?) ON TABLE public\.(\w+) TO (.+?);$/gm)].map(m => ({ p: m[1], t: m[2], q: m[3] }));
  assert.strictEqual(grants.length, 14);
  for (const g of grants) { assert.strictEqual(g.p, 'SELECT'); assert.strictEqual(g.q, 'anon, authenticated'); assert.ok(TABELAS.includes(g.t), g.t); }
  for (const t of ['municipios', 'relatos_cidadao', 'cotas_referencia', 'estacoes_ana', 'alertas_emitidos']) assert.ok(!grants.some(g => g.t === t), t + ' não é lida pela chave pública');
  assert.strictEqual((SQL.match(/^GRANT .* ON (TABLE|SEQUENCE) /gm) || []).length, 14, 'nenhuma outra permissão de tabela ou sequência');
  assert.doesNotMatch(SQL.replace(/^\s*--.*$/gm, ''), /ALTER DEFAULT PRIVILEGES|rls_auto_enable/, 'o que é da plataforma fica de fora');
});

test('esquema base: toda tabela tem a segurança por linha ligada', () => {
  const rls = [...SQL.matchAll(/^ALTER TABLE public\.(\w+) ENABLE ROW LEVEL SECURITY;$/gm)].map(m => m[1]).sort();
  assert.deepStrictEqual(rls, TABELAS);
});

test('esquema base: nenhuma migração cria as mesmas tabelas, e o modelo de dados mostra todas', () => {
  const ordem = ler('docker/banco/ordem.txt').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  for (const f of ordem) for (const m of ler('docs/migracoes/' + f).matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)/gi)) assert.ok(!TABELAS.includes(m[1].toLowerCase()), f + ' cria ' + m[1]);
  const { BASE } = require(path.join(RAIZ, 'scripts/modelo-de-dados.js')), doc = ler('docs/MODELO-DE-DADOS.md'), agrupadas = BASE.flatMap(g => g[1]);
  for (const t of TABELAS) { assert.ok(agrupadas.includes(t) || /^cnefe_/.test(t), t + ' sem grupo no modelo de dados'); assert.ok(doc.includes('### `' + t + '`\n'), t + ' fora de docs/MODELO-DE-DADOS.md'); }
  for (const t of agrupadas) assert.ok(TABELAS.includes(t), t + ' não é do esquema base');
});

test('permissões da base: a migração tira só TRUNCATE, REFERENCES, TRIGGER e MAINTAIN, só das 35 tabelas e só da chave pública', () => {
  const M = ler('docs/migracoes/2026-12-30_permissoes_base.sql'), codigo = M.replace(/^\s*--.*$/gm, '');
  const lista = [...codigo.slice(codigo.indexOf('tabelas text[] := array['), codigo.indexOf('papeis text[]')).matchAll(/'(\w+)'/g)].map(m => m[1]).sort();
  assert.deepStrictEqual(lista, TABELAS);
  assert.match(codigo, /papeis text\[\] := array\['anon', 'authenticated'\];/);
  assert.match(codigo, /tirar {2}text\[\] := array\['TRUNCATE', 'REFERENCES', 'TRIGGER'\];/);
  assert.match(codigo, /server_version_num'\)::int >= 170000 then tirar := array_append\(tirar, 'MAINTAIN'\)/);
  const instrucoes = [...codigo.matchAll(/execute format\('([^']+)'/g)].map(m => m[1]);
  assert.deepStrictEqual(instrucoes, ['revoke %s on table public.%I from anon, authenticated'], 'uma única instrução montada, e é o revoke');
  assert.doesNotMatch(codigo, /\b(grant|drop|delete|insert|update|alter|create|truncate table|service_role|all privileges)\b/i);
  assert.match(codigo, /leitura_depois <> leitura_antes then\s+raise exception/, 'se a leitura mudar, desfaz');
  assert.match(codigo, /sobrou is not null then\s+raise exception/, 'se a permissão continuar, desfaz');
  assert.match(codigo, /^\s*begin;[\s\S]*commit;\s*$/);
  const ordem = ler('docker/banco/ordem.txt').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  assert.strictEqual(ordem.filter(f => f === '2026-12-30_permissoes_base.sql').length, 1);
});

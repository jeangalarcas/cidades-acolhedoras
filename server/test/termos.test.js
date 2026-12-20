const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const crypto = require('node:crypto');

// banco imitado: termos, abertura e aceites em memória
const estado = { termos: [], aberta: null, aceites: [], faltaTabela: false, consultas: [] };
const dbPath = path.join(__dirname, '..', 'db.js');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  query: async (sql, p) => {
    const s = sql.replace(/\s+/g, ' ').trim(); estado.consultas.push(s);
    if (estado.faltaTabela) { const e = new Error('relation "seg_termos" does not exist'); e.code = '42P01'; throw e; }
    if (/FROM seg_termos WHERE cod_ibge/.test(s)) return { rows: estado.termos.filter(t => t.cod_ibge === p[0]).sort((a, b) => b.versao - a.versao).slice(0, 1) };
    if (/FROM seg_consulta_publica/.test(s)) return { rows: estado.aberta == null ? [] : [{ aberta: estado.aberta }] };
    if (/FROM seg_termos_aceites/.test(s)) return { rows: estado.aceites.filter(a => a.cod_ibge === p[0] && a.chave_hash === p[1] && a.versao === p[2]).map(() => ({ x: 1 })) };
    if (/^INSERT INTO seg_termos_aceites/.test(s)) { estado.aceites.push({ cod_ibge: p[0], versao: p[1], chave_hash: p[2], ip: p[3] }); return { rows: [] }; }
    return { rows: [] };
  } } };
const T = require('../termos');
const chamar = async (ibge, cab = {}) => {
  const req = { params: { ibge }, headers: cab, get: k => cab[k.toLowerCase()] };
  let saida = null, seguiu = false;
  const res = { status(c) { saida = { status: c }; return this; }, json(j) { saida.corpo = j; return this; } };
  await T.exigirAceite(req, res, () => { seguiu = true; });
  return seguiu ? 'seguiu' : saida;
};

test('situação: só aberta com termos publicados', async () => {
  estado.termos = []; estado.aberta = true;
  assert.deepStrictEqual(await T.situacao(4307906), { aberta: false, termos: null });
  estado.termos = [{ cod_ibge: 4307906, versao: 1, texto: 'v1' }, { cod_ibge: 4307906, versao: 2, texto: 'v2' }];
  assert.strictEqual((await T.situacao(4307906)).termos.versao, 2);
  assert.strictEqual((await T.situacao(4307906)).aberta, true);
  estado.aberta = false; assert.strictEqual((await T.situacao(4307906)).aberta, false);
  estado.aberta = null; assert.strictEqual((await T.situacao(4307906)).aberta, false);
});

test('aceite: chave só no navegador, resumo SHA-256 no banco', async () => {
  estado.aceites = [];
  const chave = await T.registrarAceite(4307906, 2, '10.1.2.3');
  assert.match(chave, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual(estado.aceites, [{ cod_ibge: 4307906, versao: 2, chave_hash: crypto.createHash('sha256').update(chave).digest('hex'), ip: '10.1.2.3' }]);
  assert.notStrictEqual(estado.aceites[0].chave_hash, chave);
  assert.strictEqual(await T.aceiteValido(4307906, chave, 2), true);
  assert.strictEqual(await T.aceiteValido(4307906, chave, 1), false, 'versão anterior não vale');
  assert.strictEqual(await T.aceiteValido(4314902, chave, 2), false, 'outro município');
  assert.strictEqual(await T.aceiteValido(4307906, chave.toUpperCase(), 2), false);
  assert.strictEqual(await T.aceiteValido(4307906, 'x', 2), false);
  assert.ok((await T.registrarAceite(4307906, 2, null)) !== chave, 'cada aceite tem chave nova');
});

test('rotas públicas: consulta fechada, sem aceite, aceite de outra versão e aceite válido', async () => {
  estado.termos = [{ cod_ibge: 4307906, versao: 3, texto: 'v3' }]; estado.aceites = [];
  assert.deepStrictEqual(await chamar('43079'), { status: 400, corpo: { erro: 'código IBGE inválido' } });
  estado.aberta = false;
  assert.deepStrictEqual(await chamar('4307906'), { status: 403, corpo: { erro: 'a consulta pública deste município não está aberta', aberta: false } });
  estado.aberta = true;
  assert.deepStrictEqual(await chamar('4307906'), { status: 403, corpo: { erro: 'aceite os termos de uso da consulta pública para continuar', aceite: false, versao: 3 } });
  const velha = await T.registrarAceite(4307906, 2, null), boa = await T.registrarAceite(4307906, 3, null);
  assert.strictEqual((await chamar('4307906', { 'x-aceite-termos': velha })).status, 403);
  assert.strictEqual(await chamar('4307906', { 'x-aceite-termos': boa }), 'seguiu');
  estado.faltaTabela = true;
  assert.strictEqual((await chamar('4307906', { 'x-aceite-termos': boa })).status, 503);
  estado.faltaTabela = false;
  assert.match(T.GUARDADO, /data e a hora, a versão dos termos e o endereço de internet \(IP\)/);
});

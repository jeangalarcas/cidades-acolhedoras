const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const pedidos = [], dbPath = path.join(__dirname, '..', 'db.js');
let semBic = false;
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim(); pedidos.push({ s, params });
  if (/to_regclass|information_schema|pg_class/.test(s)) return { rows: [{ t: 'cad_lotes', ok: true, existe: true, tem: true }] };
  if (/FROM cad_bic_campos/.test(s)) { if (semBic) throw Object.assign(new Error('relation "cad_bic_campos" does not exist'), { code: '42P01' }); return { rows: [{ chave: 'uso', rotulo: 'Uso' }] }; }
  if (/jsonb_object_keys/.test(s)) return { rows: [{ k: 'st_area' }] };
  return { rows: [] };
} } };
const C = require('../camadasConsulta');

test('campos para consultar: os do BIC só quando pedidos, da entidade certa, ativos e sem os restritos', async () => {
  const campos = async (camada, op) => { const r = await C.camposReais(4307906, camada, new Map(), op); return r && r.map(c => c.campo); };
  assert.deepStrictEqual(await campos('cad:lotes'), ['inscricao', 'cod_lote', 'atributos.st_area']);
  assert.ok(!pedidos.some(p => /cad_bic_campos/.test(p.s)), 'sem pedir, nem lê o BIC');
  assert.deepStrictEqual(await campos('cad:lotes', { bic: true }), ['inscricao', 'cod_lote', 'bic.uso', 'atributos.st_area']);
  const p = pedidos.find(x => /cad_bic_campos/.test(x.s)); assert.deepStrictEqual(p.params, [4307906, 'lote']); assert.match(p.s, /AND ativo AND NOT sensivel/);
  pedidos.length = 0; assert.ok(!(await campos('cad:quadras', { bic: true })).includes('bic.uso')); assert.ok(!pedidos.some(x => /cad_bic_campos/.test(x.s)), 'quadra não tem BIC');
  semBic = true; assert.deepStrictEqual(await campos('cad:lotes', { bic: true }), ['inscricao', 'cod_lote', 'atributos.st_area'], 'sem a tabela do BIC, ficam os outros'); semBic = false;
});

test('o valor do BIC em SQL: a chave vai como parâmetro, na entidade da camada, e sim ou não sai em palavras', () => {
  const ps = [4307906], { de, expr } = C.origemDe('cad:edificacoes', v => '$' + ps.push(v)), e = expr("bic.uso'; drop table x");
  assert.strictEqual(de, 'cad_edificacoes t WHERE t.cod_ibge = $1'); assert.deepStrictEqual(ps, [4307906, "uso'; drop table x"]);
  assert.match(e, /b\.valores ->> \$2::text .*b\.entidade = 'edificacao' AND b\.feicao_id = t\.id/); assert.match(e, /'Sim'.*'Não'/); assert.ok(!e.includes('drop table'));
  assert.strictEqual(expr('cadastro'), 't.cadastro::text');
});

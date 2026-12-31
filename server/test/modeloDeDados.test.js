/* Modelo de dados (F029): o tipo de geometria de uma coluna genérica vem da restrição CHECK, para o documento não depender da versão do PostGIS
 * (o geometry_columns do 3.3 mostra o primeiro tipo da lista; o do 3.7 mostra GEOMETRY). Só a leitura do texto da restrição; não usa banco. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { tiposDaRestricao, tipoDaColuna } = require(path.join(__dirname, '..', '..', 'scripts', 'modelo-de-dados.js'));

test('lista de tipos (como o PostgreSQL devolve um IN)', () => {
  assert.deepEqual(tiposDaRestricao("CHECK ((geometrytype(geom) = ANY (ARRAY['POINT'::text, 'POLYGON'::text, 'MULTIPOLYGON'::text])))"), { coluna: 'geom', tipos: ['POINT', 'POLYGON', 'MULTIPOLYGON'] });
});
test('um tipo só, com o esquema na frente da função', () => {
  assert.deepEqual(tiposDaRestricao("CHECK ((extensions.geometrytype(geom) = 'POINT'::text))"), { coluna: 'geom', tipos: ['POINT'] });
});
test('outras condições na mesma restrição não entram na lista', () => {
  assert.deepEqual(tiposDaRestricao("CHECK (((situacao = 'ativo'::text) AND (extensions.geometrytype(forma) = ANY (ARRAY['POLYGON'::text, 'MULTIPOLYGON'::text])) AND (origem <> 'POINT'::text)))"),
    { coluna: 'forma', tipos: ['POLYGON', 'MULTIPOLYGON'] });
});
test('minúsculas viram maiúsculas e repetidos saem', () => {
  assert.deepEqual(tiposDaRestricao("CHECK ((geometrytype(geom) = ANY (ARRAY['point'::text, 'Point'::text, 'linestring'::text])))"), { coluna: 'geom', tipos: ['POINT', 'LINESTRING'] });
});
test('restrição que não fala de tipo de geometria, ou com nome que não é tipo: nada', () => {
  assert.equal(tiposDaRestricao('CHECK ((area > (0)::numeric))'), null);
  assert.equal(tiposDaRestricao("CHECK ((geometrytype(geom) = 'QUADRADO'::text))"), null);
  assert.equal(tiposDaRestricao(null), null);
});
test('tipo da coluna: a restrição da própria coluna vale; sem ela, fica o do geometry_columns', () => {
  const rs = [{ t: 'pat_bens', def: "CHECK ((geometrytype(geom) = ANY (ARRAY['POINT'::text, 'POLYGON'::text, 'MULTIPOLYGON'::text])))" }, { t: 'pat_bens', def: 'CHECK ((valor >= (0)::numeric))' },
              { t: 'cem_quadras', def: "CHECK ((geometrytype(geom) = ANY (ARRAY['POLYGON'::text, 'MULTIPOLYGON'::text])))" }];
  assert.equal(tipoDaColuna({ t: 'pat_bens', c: 'geom', tipo: 'GEOMETRY' }, rs), 'POINT, POLYGON, MULTIPOLYGON');
  assert.equal(tipoDaColuna({ t: 'pat_bens', c: 'geom', tipo: 'POINT' }, rs), 'POINT, POLYGON, MULTIPOLYGON');          // PostGIS 3.3 mostrava só o primeiro
  assert.equal(tipoDaColuna({ t: 'cem_quadras', c: 'geom', tipo: 'GEOMETRY' }, rs), 'POLYGON, MULTIPOLYGON');
  assert.equal(tipoDaColuna({ t: 'pat_bens', c: 'outra', tipo: 'GEOMETRY' }, rs), 'GEOMETRY');
  assert.equal(tipoDaColuna({ t: 'cad_lotes', c: 'geom', tipo: 'MULTIPOLYGON' }, rs), 'MULTIPOLYGON');
  assert.equal(tipoDaColuna({ t: 'cam_feicoes', c: 'geom', tipo: 'GEOMETRY' }, []), 'GEOMETRY');
});

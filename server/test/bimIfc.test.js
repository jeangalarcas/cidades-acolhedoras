/* SGA — testes das regras dos projetos BIM (IFC) e das regras de verificação (IDS) — F061 */
const test = require('node:test');
const assert = require('node:assert');
const B = require('../bimIfc');

const ifc = (schema, extra) => Buffer.from([
  'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');",
  "FILE_NAME('casa.ifc','2026-12-20T10:00:00',('Maria d''Ávila','Jo\\X2\\00E3\\X0\\o'),('Prefeitura'),'IfcOpenShell 0.8','Revit 2026','');",
  "FILE_SCHEMA(('" + schema + "'));", 'ENDSEC;', 'DATA;', "#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'Casa',$,$,$,$,$,$);", 'ENDSEC;', 'END-ISO-10303-21;', extra || ''].join('\n'));

test('lerIfc: esquemas aceitos e cabeçalho', () => {
  const r = B.lerIfc(ifc('IFC4'));
  assert.strictEqual(r.esquema, 'IFC4');
  assert.strictEqual(r.info.esquema_arquivo, 'IFC4');
  assert.strictEqual(r.info.nome_arquivo, 'casa.ifc');
  assert.strictEqual(r.info.data, '2026-12-20T10:00:00');
  assert.deepStrictEqual(r.info.autores, ["Maria d'Ávila", 'João']);
  assert.deepStrictEqual(r.info.organizacoes, ['Prefeitura']);
  assert.strictEqual(r.info.preprocessador, 'IfcOpenShell 0.8');
  assert.strictEqual(r.info.sistema_origem, 'Revit 2026');
  assert.deepStrictEqual(r.info.descricao, ['ViewDefinition [ReferenceView]']);
  assert.ok(!('autorizacao' in r.info));
  assert.strictEqual(B.lerIfc(ifc('IFC2X3')).esquema, 'IFC2X3');
  assert.strictEqual(B.lerIfc(ifc('ifc4x3_add2')).esquema, 'IFC4X3_ADD2');
  assert.strictEqual(B.lerIfc(ifc('IFC4X3')).esquema, 'IFC4X3_ADD2');
  assert.strictEqual(B.lerIfc(Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('  \r\n'), ifc('IFC4')])).esquema, 'IFC4');
  assert.strictEqual(B.lerIfc(ifc('IFC4', '\n\n  ')).esquema, 'IFC4');
});

test('lerIfc: recusas', () => {
  const st = (fn, s, rx) => assert.throws(fn, e => e.status === s && (!rx || rx.test(e.message)));
  st(() => B.lerIfc(Buffer.from('curto')), 415);
  st(() => B.lerIfc(null), 415);
  st(() => B.lerIfc(Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(40)])), 415, /compactado/);
  st(() => B.lerIfc(Buffer.from('<?xml version="1.0"?><ifcXML>' + ' '.repeat(30) + '</ifcXML>')), 415, /ifcXML/);
  st(() => B.lerIfc(Buffer.from('solid x\nfacet normal 0 0 1\nendsolid x\n' + ' '.repeat(20))), 415, /ISO-10303-21/);
  st(() => B.lerIfc(Buffer.from('ISO-10303-21;\nDATA;\n#1=IFCWALL();\nENDSEC;\nEND-ISO-10303-21;')), 422, /HEADER/);
  st(() => B.lerIfc(Buffer.from("ISO-10303-21;\nHEADER;\nFILE_NAME('a','b',(),(),'','','');\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;")), 422, /FILE_SCHEMA/);
  st(() => B.lerIfc(ifc('IFC4X1')), 422, /IFC4X1/);
  st(() => B.lerIfc(ifc('IFC4X3_RC4')), 422, /IFC4X3_RC4/);
  st(() => B.lerIfc(ifc('CONFIG_CONTROL_DESIGN')), 422);
  const t = ifc('IFC4'); st(() => B.lerIfc(t.subarray(0, t.length - 25)), 422, /incompleto/);
});

test('textoStep e argumentosStep', () => {
  assert.strictEqual(B.textoStep("d''Ávila"), "d'Ávila");
  assert.strictEqual(B.textoStep('a\\X2\\00E700E3\\X0\\o'), 'ação');
  assert.strictEqual(B.textoStep('\\X\\E9t\\S\\a'), 'ét' + String.fromCharCode(97 + 128));
  assert.deepStrictEqual(B.argumentosStep("'x',('a','b'),$,*,.T."), ['x', ['a', 'b'], null, null, '.T.']);
  assert.deepStrictEqual(B.argumentosStep("('IFC4')"), [['IFC4']]);
});

const ids = (corpo, cab) => Buffer.from((cab == null ? '<?xml version="1.0" encoding="utf-8"?>\n' : cab) +
  '<ids xmlns="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema"><info><title>Regras &amp; Prefeitura</title><version>1.2</version></info>' +
  '<specifications>' + (corpo == null ? '<specification name="a" ifcVersion="IFC4"><applicability><entity><name><simpleValue>IFCWALL</simpleValue></name></entity></applicability></specification><specification name="b" ifcVersion="IFC4"><applicability/></specification>' : corpo) +
  '</specifications></ids>\n');

test('lerIdsTexto: aceita e lê o título', () => {
  const r = B.lerIdsTexto(ids());
  assert.deepStrictEqual(r.info, { titulo: 'Regras & Prefeitura', versao: '1.2', especificacoes: 2 });
  assert.ok(r.conteudo.startsWith('<?xml'));
  assert.strictEqual(B.lerIdsTexto(Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), ids()])).conteudo[0], '<');
  assert.strictEqual(B.lerIdsTexto(ids(null, '<!-- feito à mão -->\n')).info.especificacoes, 2);
  const pref = Buffer.from('<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS"><ids:info><ids:title>T</ids:title></ids:info><ids:specifications><ids:specification name="x" ifcVersion="IFC4"/></ids:specifications></ids:ids>');
  assert.deepStrictEqual(B.lerIdsTexto(pref).info, { titulo: 'T', especificacoes: 1 });
});

test('lerIdsTexto: recusas', () => {
  const st = (fn, s, rx) => assert.throws(fn, e => e.status === s && (!rx || rx.test(e.message)));
  st(() => B.lerIdsTexto(Buffer.alloc(0)), 400);
  st(() => B.lerIdsTexto(Buffer.alloc(B.TAMANHO_MAX_IDS + 1, 32)), 413);
  st(() => B.lerIdsTexto(Buffer.from([0x3C, 0x69, 0x64, 0x73, 0xFF, 0xFE])), 422, /UTF-8/);
  st(() => B.lerIdsTexto(ids(null, '<?xml version="1.0"?><!DOCTYPE ids [<!ENTITY x "y">]>')), 422, /DOCTYPE/);
  st(() => B.lerIdsTexto(ids(null, '<!ENTITY x "y">')), 422, /ENTITY/);
  st(() => B.lerIdsTexto(Buffer.alloc(2 * 1024 * 1024 + 1, 32)), 413);
  st(() => B.lerIdsTexto(Buffer.alloc(2 * 1024 * 1024, 32)), 415);                      // no limite, o tamanho passa (e o conteúdo é recusado)
  st(() => B.lerIdsTexto(Buffer.from('<?xml version="1.0"?><bcf xmlns="http://standards.buildingsmart.org/IDS"></bcf>')), 415, /<ids>/);
  st(() => B.lerIdsTexto(Buffer.from('<ids><specifications><specification name="a"/></specifications></ids>')), 415, /espaço de nomes/);
  st(() => B.lerIdsTexto(ids('')), 422, /nenhuma especificação/);
  const t = ids(); st(() => B.lerIdsTexto(t.subarray(0, t.length - 10)), 422, /incompleto/);
});

test('conferirModelo e conferirRegra', () => {
  assert.deepStrictEqual(B.conferirModelo({ nome: '  Casa  do  Zé ', descricao: '  ' }), { nome: 'Casa do Zé', descricao: null });
  assert.deepStrictEqual(B.conferirModelo({ descricao: 'x' }, true), { descricao: 'x' });
  assert.deepStrictEqual(B.conferirModelo({}, true), {});
  assert.throws(() => B.conferirModelo({ nome: 'a' }), /2 a 120/);
  assert.throws(() => B.conferirModelo({ nome: 'x'.repeat(121) }), /2 a 120/);
  assert.throws(() => B.conferirModelo({ nome: 'ok', descricao: 'x'.repeat(1001) }), /1.000/);
  assert.strictEqual(B.conferirModelo({ nome: 'ok', descricao: 'x'.repeat(1000) }).descricao.length, 1000);
  assert.deepStrictEqual(B.conferirRegra({ ativa: 'false' }, true), { ativa: false });
  assert.deepStrictEqual(B.conferirRegra({ ativa: 1 }, true), { ativa: true });
  assert.throws(() => B.conferirRegra({ ativa: 'talvez' }, true), /verdadeiro ou falso/);
});

test('constantes: tipo da IANA e limites iguais aos do bucket da migração', () => {
  assert.strictEqual(B.BUCKET, 'projetos-bim');
  assert.strictEqual(B.TIPO, 'application/p21');
  assert.strictEqual(B.TAMANHO_MAX, 52428800);
  assert.strictEqual(B.TAMANHO_MAX_IDS, 2097152);
  const sql = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../docs/migracoes/2026-12-22_projetos_bim.sql'), 'utf8');
  assert.match(sql, /'projetos-bim'/);
  assert.match(sql, new RegExp(String(B.TAMANHO_MAX)));
  assert.match(sql, /application\/p21/);
});

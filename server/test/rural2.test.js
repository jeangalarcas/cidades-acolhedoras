// Cadastro rural e ITR, etapa 2: resumo do cálculo em massa (server/itr.js → massa) e planilha .xlsx (server/xlsx.js)
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const I = require('../itr');
const X = require('../xlsx');

const perto = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, a + ' ≠ ' + b);
// faixas e alíquotas de EXEMPLO, só para o teste (o sistema não traz tabela nenhuma)
const CFG = I.conferirConfig({ faixas_area: [{ de: 0, ate: 50 }, { de: 50, ate: null }], faixas_gu: [{ de: 0, ate: 30 }, { de: 30, ate: null }], aliquotas: [['1', '0,5'], ['2', '1']], valor_minimo: '10' });
const CAT = { lav: { id: 1, nome: 'Lavoura', vtn_ha: 20000, tributavel: true, aproveitavel: true, utilizada: true },
              pas: { id: 2, nome: 'Pastagem sem uso', vtn_ha: 10000, tributavel: true, aproveitavel: true, utilizada: false },
              app: { id: 3, nome: 'APP', vtn_ha: 5000, tributavel: false, aproveitavel: false, utilizada: false },
              zero: { id: 4, nome: 'Benfeitorias', vtn_ha: 0, tributavel: true, aproveitavel: false, utilizada: false } };
const calc = (A, partes, config = CFG) => I.calcular({ area_total_ha: A, partes: partes.map(([c, a]) => ({ categoria: CAT[c], area_ha: a })), config });

test('massa: totais, resumo por uso do solo e ITR rateado pelo VTN', () => {
  const a = calc(100, [['lav', 40], ['pas', 30], ['app', 20], ['zero', 10]]);     // VTN 1.200.000; VTNt 960.000; GU 57,14% → 1% → 9.600
  const b = calc(20, [['lav', 20]]);                                               // VTN 400.000; GU 100% → 0,5% → 2.000
  const c = calc(5, [['zero', 5]]);                                                // VTN 0 → ITR 0 → valor mínimo 10 (rateio pela área)
  const d = calc(10, []);                                                          // sem uso do solo → aproveitável 0 → faixa de GU mais alta; VTN 0 → mínimo 10
  assert.strictEqual(a.itr, 9600); assert.strictEqual(b.itr, 2000); assert.strictEqual(c.itr, 10); assert.strictEqual(d.itr, 10);
  const m = I.massa([a, b, c, d].map((calculo, i) => ({ imovel: { id: i + 1, codigo: 'R' + (i + 1) }, calculo })));
  const t = m.totais;
  assert.deepStrictEqual([t.imoveis, t.calculados, t.sem_calculo, t.minimo_aplicado], [4, 4, 0, 2]);
  perto(t.area_total_ha, 135); perto(t.area_tributavel_ha, 80 + 20 + 5); perto(t.vtn, 1600000); perto(t.itr, 11620);
  const u = Object.fromEntries(m.uso_do_solo.map(x => [x.nome, x]));
  perto(u.Lavoura.area_ha, 60); perto(u.Lavoura.vtn, 1200000); assert.strictEqual(u.Lavoura.imoveis, 2);
  perto(u.Lavoura.itr_rateado, 9600 * 800000 / 1200000 + 2000);                  // 6.400 + 2.000
  perto(u['Pastagem sem uso'].itr_rateado, 9600 * 300000 / 1200000);             // 2.400
  perto(u.APP.itr_rateado, 9600 * 100000 / 1200000); perto(u.APP.area_tributavel_ha, 0);
  perto(u.Benfeitorias.itr_rateado, 10); perto(u.Benfeitorias.area_ha, 15);      // imóvel c (VTN zero): pela área
  const sem = m.uso_do_solo[m.uso_do_solo.length - 1];
  assert.strictEqual(sem.nome, 'sem uso do solo desenhado'); perto(sem.area_ha, 10); perto(sem.itr_rateado, 10); assert.strictEqual(sem.imoveis, 1);
  perto(m.uso_do_solo.reduce((s, x) => s + x.itr_rateado, 0), t.itr, 0.05);      // o rateio soma o total (a menos de centavos)
});

test('massa: imóvel com parte sem uso do solo rateia só entre as categorias; ITR zero (sem valor mínimo) conta como calculado', () => {
  const e = calc(10, [['lav', 5]]);                                                // 5 ha sem uso: o ITR vai todo para a Lavoura
  const semMin = I.conferirConfig({ faixas_area: [{ de: 0, ate: null }], faixas_gu: [{ de: 0, ate: null }], aliquotas: [['1']] });
  const z = calc(5, [['zero', 5]], semMin);                                        // VTN zero e sem valor mínimo: ITR 0, calculado
  assert.strictEqual(z.itr, 0);
  const m = I.massa([{ imovel: { id: 1, codigo: 'E' }, calculo: e }, { imovel: { id: 2, codigo: 'Z' }, calculo: z }]);
  const u = Object.fromEntries(m.uso_do_solo.map(x => [x.nome, x]));
  perto(u.Lavoura.itr_rateado, e.itr); assert.strictEqual(u['sem uso do solo desenhado'].itr_rateado, 0); perto(u['sem uso do solo desenhado'].area_ha, 5);
  assert.deepStrictEqual([m.totais.calculados, m.totais.sem_calculo], [2, 0]);
});

test('massa: sem faixas cadastradas, nada é calculado e o resumo diz quantos ficaram sem cálculo', () => {
  const a = calc(100, [['lav', 100]], null);
  const m = I.massa([{ imovel: { id: 1, codigo: 'X' }, calculo: a }]);
  assert.deepStrictEqual([m.totais.calculados, m.totais.sem_calculo, m.totais.itr, m.totais.com_aviso], [0, 1, 0, 1]);
  perto(m.uso_do_solo[0].vtn, 2000000); assert.strictEqual(m.uso_do_solo[0].itr_rateado, 0);
  assert.deepStrictEqual(I.massa([]).totais.imoveis, 0);
});

/* ── leitor mínimo de ZIP, só para conferir o pacote gerado ───────────── */
function lerZip(buf) {
  const fim = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])), n = buf.readUInt16LE(fim + 10), out = {};
  let p = buf.readUInt32LE(fim + 16);
  for (let i = 0; i < n; i++) {
    assert.strictEqual(buf.readUInt32LE(p), 0x02014b50);
    const crc = buf.readUInt32LE(p + 16), comp = buf.readUInt32LE(p + 20), tam = buf.readUInt32LE(p + 24), ln = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + ln).toString('utf8'), lnl = buf.readUInt16LE(off + 26), ext = buf.readUInt16LE(off + 28);
    const dados = zlib.inflateRawSync(buf.subarray(off + 30 + lnl + ext, off + 30 + lnl + ext + comp));
    assert.strictEqual(dados.length, tam); assert.strictEqual(X.crc32(dados), crc, 'CRC de ' + nome);
    out[nome] = dados.toString('utf8'); p += 46 + ln + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

test('xlsx: pacote válido, texto escapado e nunca fórmula, números com formato, nomes de folha seguros', () => {
  assert.strictEqual(X.crc32(Buffer.from('123456789')), 0xcbf43926);          // valor de verificação do CRC-32
  assert.deepStrictEqual([X.col(0), X.col(25), X.col(26), X.col(701), X.col(702)], ['A', 'Z', 'AA', 'ZZ', 'AAA']);
  const b = X.planilha({ folhas: [
    { nome: 'Imóveis: [a/b]', antes: ['Título'], colunas: [{ titulo: 'Código' }, { titulo: 'Área (ha)', tipo: 'num4' }, { titulo: 'GU', tipo: 'pct2' }],
      linhas: [['R-1 & <x> "y"', 100.1305, 57.11], ['=CMD()', null, { v: 3, tipo: 'int' }], ['a\u0001b', NaN, true]] },
    { nome: 'Imóveis: [a/b]', colunas: [{ titulo: 'a' }], linhas: [] }] });
  const z = lerZip(b);
  assert.deepStrictEqual(Object.keys(z).sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
  assert.match(z['xl/workbook.xml'], /<sheet name="Imóveis   a b " sheetId="1"|<sheet name="Imóveis   a b" sheetId="1"/);
  assert.match(z['xl/workbook.xml'], /\(2\)" sheetId="2"/);
  const s = z['xl/worksheets/sheet1.xml'];
  assert.match(s, /<t xml:space="preserve">R-1 &amp; &lt;x&gt; &quot;y&quot;<\/t>/);
  assert.match(s, /t="inlineStr"[^>]*><is><t xml:space="preserve">=CMD\(\)<\/t>/); assert.doesNotMatch(s, /<f>/);
  assert.match(s, /<c r="B4" s="4"><v>100.1305<\/v><\/c>/); assert.match(s, /<c r="C4" s="5"><v>57.11<\/v><\/c>/); assert.match(s, /<c r="C5" s="2"><v>3<\/v><\/c>/);
  assert.match(s, /ab<\/t>/); assert.doesNotMatch(s, /B6/); assert.match(s, /<c r="C6" t="inlineStr" s="5"><is><t xml:space="preserve">sim/);
  assert.match(s, /<pane ySplit="3" topLeftCell="A4"/); assert.match(s, /<autoFilter ref="A3:C6"\/>/);
  assert.throws(() => X.planilha({ folhas: [] }), /sem folhas/);
});

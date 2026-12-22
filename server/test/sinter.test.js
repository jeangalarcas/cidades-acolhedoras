/**
 * SINTER / CIB (node --test). Sem rede e sem banco: o Sinter é imitado por uma função no lugar do fetch.
 * Os exemplos do dígito verificador são os do manual de importação da DOI (Receita Federal), tópico 4: A3N8Z4F-Y e J7DNF01S.
 * Inscrições, endereços e áreas destes testes são inventados.
 */
const test = require('node:test');
const assert = require('node:assert');
const S = require('../sinter');
const C = require('../sinterCliente');

/* ── código CIB ──────────────────────────────────────────────────────────── */
test('CIB: dígito verificador pelos exemplos da Receita Federal', () => {
  assert.strictEqual(S.cibDv('A3N8Z4F'), 'Y');                  // 40+9+189+40+217+4+120 = 619; 619 mod 31 = 30 → Y
  assert.strictEqual(S.cibDv('J7DNF01'), 'S');                  // 72+21+117+105+105+0+8 = 428; 428 mod 31 = 25 → S
  assert.deepStrictEqual(S.cibConferido('A3N8Z4F-Y'), { cib: 'A3N8Z4FY', dv_ok: true });
  assert.deepStrictEqual(S.cibConferido(' j7dnf01s '), { cib: 'J7DNF01S', dv_ok: true });
  assert.deepStrictEqual(S.cibConferido('J7DNF01T'), { cib: 'J7DNF01T', dv_ok: false });
  assert.strictEqual(S.cibFormatado('J7DNF01S'), 'J7DNF01-S'); assert.strictEqual(S.cibFormatado(null), '');
});
test('CIB: só dígitos usa módulo 11 (pesos 8 a 2); resto 0 ou 1 dá dígito 0', () => {
  assert.strictEqual(S.cibDv('1234567'), '9');                  // 8+14+18+20+20+18+14 = 112; 112 mod 11 = 2; 11 − 2 = 9
  assert.strictEqual(S.cibDv('0000000'), '0');                  // resto 0
  assert.strictEqual(S.cibDv('0000006'), '0');                  // 12 mod 11 = 1 → 0
  assert.strictEqual(S.cibDv('0000001'), '9');                  // 2 → 11 − 2
  assert.strictEqual(S.cibDv('1000000'), '3');                  // 8 → 11 − 8
  assert.deepStrictEqual(S.cibConferido('1234567-9'), { cib: '12345679', dv_ok: true });
  assert.strictEqual(S.cibConferido('12345678').dv_ok, false);
  assert.strictEqual(S.cibDv('123456A'), S.ALFABETO[(4 + 6 + 27 + 20 + 35 + 6 + 80) % 31], 'uma letra basta para a regra do módulo 31');
});
test('CIB: alfabeto de Crockford — I e L valem 1, O vale 0, U não existe', () => {
  assert.strictEqual(S.ALFABETO, '0123456789ABCDEFGHJKMNPQRSTVWXYZ'); assert.strictEqual(S.ALFABETO.length, 32);
  assert.strictEqual(S.cibLimpo('J7DNFO1S'), 'J7DNF01S'); assert.strictEqual(S.cibLimpo('J7DNF0IS'), 'J7DNF01S'); assert.strictEqual(S.cibLimpo('j7dnf0ls'), 'J7DNF01S');
  for (const ruim of ['U7DNF01S', 'J7DNF01', 'J7DNF01SS', 'J7DNF0_S', 'J7DNF0.S', '', null, undefined, 'ÁBCDEFGH', 12]) assert.strictEqual(S.cibLimpo(ruim), null, String(ruim));
  assert.strictEqual(S.cibConferido('U7DNF01S'), null); assert.strictEqual(S.cibDv('J7DNF0'), null); assert.strictEqual(S.cibDv('J7DNF0U'), null);
  assert.strictEqual(S.cibLimpo('J7D NF0-1S'), 'J7DNF01S', 'espaço e hífen são máscara');
  for (const c of S.ALFABETO) { const sete = 'A' + c.repeat(6); assert.ok(S.ALFABETO.includes(S.cibDv(sete)), sete); }
  assert.strictEqual(S.cibDv('ZZZZZZZ'), S.ALFABETO[(31 * 37) % 31]);          // soma dos pesos 37; resto 0 → '0'
});

/* ── correspondência ─────────────────────────────────────────────────────── */
const BIC = [{ chave: 'tipo_imovel' }, { chave: 'area_construida' }, { chave: 'cep' }];
const BASE = { tipoImovel: { fonte: 'bic', chave: 'tipo_imovel', depara: { Territorial: 1, 'Predial ': '2', ESPECIAL: 3 } }, areaTerreno: { fonte: 'sga', chave: 'area_lote' },
  temBairro: { fonte: 'sga', chave: 'tem_bairro' }, tipoLogradouro: { fonte: 'sga', chave: 'logradouro_tipo', depara: { Rua: 250, 'Avenída': '26' } }, nomeLogradouro: { fonte: 'sga', chave: 'logradouro_nome' },
  bairro: { fonte: 'sga', chave: 'bairro_nome' }, cep: { fonte: 'bic', chave: 'cep' } };
const com = x => Object.assign({}, BASE, x);
test('correspondência: conferida e limpa; a inscrição é sempre a do lote', () => {
  const c = S.conferirCorrespondencia(com({ inscricaoImobiliaria: { fonte: 'atributo', chave: 'OUTRA' }, valorVenal: { fonte: '' }, qtdGaragem: null }), BIC);
  assert.deepStrictEqual(c.inscricaoImobiliaria, { fonte: 'coluna', chave: 'inscricao' });
  assert.deepStrictEqual(S.conferirCorrespondencia({ inscricaoImobiliaria: { fonte: 'inventada', chave: 7 } }, []), { inscricaoImobiliaria: { fonte: 'coluna', chave: 'inscricao' } }, 'o que vier para a inscrição é ignorado, nem conferido');
  assert.deepStrictEqual(c.tipoImovel, { fonte: 'bic', chave: 'tipo_imovel', depara: { TERRITORIAL: 1, PREDIAL: 2, ESPECIAL: 3 } });
  assert.deepStrictEqual(c.tipoLogradouro.depara, { RUA: 250, AVENIDA: 26 }, 'de/para sem acento e sem caixa');
  assert.ok(!('valorVenal' in c) && !('qtdGaragem' in c), 'campo sem fonte não é enviado');
  assert.deepStrictEqual(S.faltasDaCorrespondencia(c), []);
  assert.deepStrictEqual(S.faltasDaCorrespondencia(S.conferirCorrespondencia({}, [])), ['tipoImovel', 'areaTerreno', 'temBairro', 'tipoLogradouro', 'nomeLogradouro', 'cep']);
  assert.deepStrictEqual(S.conferirCorrespondencia(null, []), { inscricaoImobiliaria: { fonte: 'coluna', chave: 'inscricao' } });
  const u = S.fontesUsadas(c); assert.deepStrictEqual([...u.sga].sort(), ['area_lote', 'bairro_nome', 'logradouro_nome', 'logradouro_tipo', 'tem_bairro']); assert.strictEqual(u.bic, true); assert.strictEqual(u.atributos, false);
  assert.strictEqual(S.fontesUsadas({ cep: { fonte: 'atributo', chave: 'CEP' } }).atributos, true); assert.strictEqual(S.fontesUsadas({ cep: { fonte: 'fixo', chave: '95180000' } }).bic, false);
  assert.deepStrictEqual(S.conferirCorrespondencia({ temPiscina: { fonte: 'atributo', chave: 'PISC', depara: { 'Tem': 'sim', 'Não tem': false } } }, []).temPiscina.depara, { TEM: true, 'NAO TEM': false });
  assert.deepStrictEqual(S.conferirCorrespondencia({ cep: { fonte: 'fixo', chave: ' 95180-000 ' } }, []).cep, { fonte: 'fixo', chave: '95180-000' });
});
test('correspondência: entradas recusadas', () => {
  const r = (x, re, bic) => assert.throws(() => S.conferirCorrespondencia(x, bic || BIC), e => e.status === 400 && re.test(e.message), JSON.stringify(x).slice(0, 90));
  r({ campoInventado: { fonte: 'fixo', chave: '1' } }, /campo desconhecido/);
  r({ cep: { fonte: 'planilha', chave: 'x' } }, /CEP: fonte inválida/);
  r({ cep: { fonte: 'coluna', chave: 'geom' } }, /coluna do lote inválida/);
  r({ areaTerreno: { fonte: 'sga', chave: 'area_edificada' } }, /valor medido pelo SGA inválido/);
  r({ cep: { fonte: 'atributo', chave: '' } }, /informe o nome do atributo/); r({ cep: { fonte: 'atributo', chave: 'x'.repeat(81) } }, /informe o nome do atributo/);
  r({ cep: { fonte: 'bic', chave: 'cpf_proprietario' } }, /campo do BIC inexistente, desativado ou restrito/);
  r({ cep: { fonte: 'bic', chave: 'cep' } }, /campo do BIC inexistente/, []);
  r({ cep: { fonte: 'fixo', chave: '' } }, /informe o valor fixo/); r({ nomeLogradouro: { fonte: 'fixo', chave: 'x'.repeat(301) } }, /informe o valor fixo/);
  r({ cep: { fonte: 'fixo', chave: '9518' } }, /valor fixo "9518" não é um CEP/); r({ tipoImovel: { fonte: 'fixo', chave: '4' } }, /código 4 fora da tabela/);
  r({ temBairro: { fonte: 'fixo', chave: 'talvez' } }, /não é sim nem não/);
  r({ nomeLogradouro: { fonte: 'sga', chave: 'logradouro_nome', depara: { a: 1 } } }, /de\/para só vale para campos de código ou de sim\/não/);
  r({ tipoImovel: { fonte: 'bic', chave: 'tipo_imovel', depara: { Rural: 9 } } }, /de\/para de "RURAL": código 9 fora da tabela/);
  r({ tipoImovel: { fonte: 'bic', chave: 'tipo_imovel', depara: { A: 'x' } } }, /não é um código/);
  r({ tipoImovel: { fonte: 'bic', chave: 'tipo_imovel', depara: { ' ': 1 } } }, /linha do de\/para sem o valor do cadastro/);
  r({ tipoImovel: { fonte: 'bic', chave: 'tipo_imovel', depara: { Rua: 1, 'RÚA ': 2 } } }, /"RUA" aparece mais de uma vez/);
  r({ temPiscina: { fonte: 'bic', chave: 'cep', depara: { A: 'x' } } }, /não é sim nem não/);
  const muitos = {}; for (let i = 0; i <= S.MAX_DEPARA; i++) muitos['T' + i] = 1;
  r({ tipoLogradouro: { fonte: 'bic', chave: 'cep', depara: muitos } }, /de\/para com mais de 400 linhas/);
  delete muitos.T0; assert.strictEqual(Object.keys(S.conferirCorrespondencia({ tipoLogradouro: { fonte: 'bic', chave: 'cep', depara: muitos } }, BIC).tipoLogradouro.depara).length, 400);
  r({ tipoLogradouro: { fonte: 'fixo', chave: '0' } }, /não é um código/); r({ tipoLogradouro: { fonte: 'fixo', chave: '10000' } }, /não é um código/);
  assert.strictEqual(S.conferirCorrespondencia({ tipoLogradouro: { fonte: 'fixo', chave: '9999' } }, []).tipoLogradouro.chave, '9999');
});

/* ── montagem da unidade imobiliária ─────────────────────────────────────── */
const CORR = S.conferirCorrespondencia(com({ tpArquitetonico: { fonte: 'atributo', chave: 'TPARQ' }, destinacaoImovel: { fonte: 'atributo', chave: 'DEST' }, areaConstruida: { fonte: 'bic', chave: 'area_construida' },
  anoConstrutivo: { fonte: 'atributo', chave: 'ANO' }, valorVenal: { fonte: 'atributo', chave: 'VV' }, dtUltimoValorVenal: { fonte: 'atributo', chave: 'DTVV' }, qtdGaragem: { fonte: 'atributo', chave: 'GAR' },
  temPiscina: { fonte: 'atributo', chave: 'PISC' }, bice: { fonte: 'atributo', chave: 'BICE' }, padraoConstrutivo: { fonte: 'atributo', chave: 'PAD' }, areaPrivativa: { fonte: 'atributo', chave: 'APRIV' },
  fraIdeal: { fonte: 'atributo', chave: 'FRA' }, numeroImovel: { fonte: 'atributo', chave: 'NUM' }, complEndereco: { fonte: 'atributo', chave: 'COMPL' } }), BIC);
const lote = (bic, at, sga, mais) => Object.assign({ inscricao: '01.02.003.0004', cod_lote: '0004', repetida: 1, bic: Object.assign({ tipo_imovel: 'Territorial', cep: '95180-000' }, bic),
  atributos: at || {}, sga: Object.assign({ area_lote: 360.123456, logradouro_nome: 'Rua  das Flores ', logradouro_tipo: 'rua', bairro_nome: 'Centro', tem_bairro: true }, sga) }, mais);
test('UI: territorial com o mínimo obrigatório', () => {
  const m = S.montarUi(lote(), CORR);
  assert.deepStrictEqual(m.problemas, []); assert.deepStrictEqual(m.avisos, []);
  assert.deepStrictEqual(m.ui, { DadosGeraisImovel: { inscricaoImobiliaria: '01.02.003.0004', tipoImovel: 1, areaTerreno: 360.1235, temBairro: true },
    EnderecoImovel: { tipoLogradouro: 250, nomeLogradouro: 'Rua das Flores', bairro: 'Centro', cep: '95180000' } });
  assert.strictEqual(S.linhaArquivo(m.ui), '{"ui":' + JSON.stringify(m.ui) + ',"operacao":"I"}');
  assert.strictEqual(S.ndjson([m.ui, m.ui]), JSON.stringify(m.ui) + '\n' + JSON.stringify(m.ui) + '\n');
  assert.ok(!S.ndjson([m.ui]).slice(0, -1).includes('\n'), 'uma UI por linha, compacta');
});
test('UI: predial completo, com as conversões de cada tipo de campo', () => {
  const m = S.montarUi(lote({ tipo_imovel: 'predial', area_construida: '1.234,5' }, { TPARQ: '01', DEST: 1, ANO: 1998, VV: 'R$ 450.000,00', DTVV: '01/12/2024', GAR: '2', PISC: 'Não', PAD: 3, APRIV: 100.25, FRA: '0,5', NUM: ' 123 ', COMPL: 'Fundos' },
    { logradouro_tipo: 'AVENIDA', logradouro_nome: 'Avenida Central' }), CORR);
  assert.deepStrictEqual(m.problemas, []);
  assert.deepStrictEqual(m.ui, { DadosGeraisImovel: { inscricaoImobiliaria: '01.02.003.0004', tipoImovel: 2, tpArquitetonico: 1, destinacaoImovel: 1, areaTerreno: 360.1235, areaConstruida: 1234.5, anoConstrutivo: 1998, valorVenal: 450000,
      dtUltimoValorVenal: '2024-12-01', padraoConstrutivo: 3, qtdGaragem: 2, temPiscina: false, temBairro: true }, AreaConstruidaCompl: { areaPrivativa: 100.25, fraIdeal: 0.5 },
    EnderecoImovel: { tipoLogradouro: 26, nomeLogradouro: 'Avenida Central', numeroImovel: '123', complEndereco: 'Fundos', bairro: 'Centro', cep: '95180000' } });
});
const campos = m => m.problemas.map(p => p.campo).sort();
const texto = (m, campo) => (m.problemas.find(p => p.campo === campo) || {}).texto;
test('UI: regras por tipo de imóvel', () => {
  // territorial: tipo arquitetônico, área construída, ano e áreas complementares não se informam; zero vale como vazio
  let m = S.montarUi(lote({ area_construida: 0 }, { TPARQ: '0', ANO: 0, APRIV: '0', FRA: 0 }), CORR); assert.deepStrictEqual(m.problemas, []); assert.ok(!('AreaConstruidaCompl' in m.ui) && !('areaConstruida' in m.ui.DadosGeraisImovel));
  m = S.montarUi(lote({ area_construida: 80 }, { TPARQ: 1, ANO: 2001, APRIV: 10, FRA: 0.5 }), CORR);
  assert.deepStrictEqual(campos(m), ['anoConstrutivo', 'areaConstruida', 'areaPrivativa', 'fraIdeal', 'tpArquitetonico']);
  assert.match(texto(m, 'areaConstruida'), /^Área construída \(m²\): não se informa para imóvel territorial \(tipo 1\), e o cadastro traz "80"$/);
  // territorial aceita destinação, padrão, garagem, piscina (opcionais)
  m = S.montarUi(lote({}, { DEST: 99, PAD: 5, GAR: 0, PISC: true }), CORR); assert.deepStrictEqual(m.problemas, []); assert.deepStrictEqual([m.ui.DadosGeraisImovel.destinacaoImovel, m.ui.DadosGeraisImovel.qtdGaragem, m.ui.DadosGeraisImovel.temPiscina], [99, 0, true]);
  // predial: tipo arquitetônico, destinação e área construída obrigatórios
  m = S.montarUi(lote({ tipo_imovel: 'PREDIAL' }), CORR); assert.deepStrictEqual(campos(m), ['areaConstruida', 'destinacaoImovel', 'tpArquitetonico']);
  assert.match(texto(m, 'tpArquitetonico'), /obrigatório para imóvel do tipo 2 \(Predial \(com edificação\)\), e está vazio$/);
  m = S.montarUi(lote({ tipo_imovel: 'PREDIAL', area_construida: 0 }, { TPARQ: 11, DEST: 4 }), CORR); assert.deepStrictEqual(campos(m), ['areaConstruida'], 'área construída zero num predial é ausência');
  // especial: destinação e BICE obrigatórios; tipo arquitetônico e área construída opcionais
  m = S.montarUi(lote({ tipo_imovel: 'especial' }), CORR); assert.deepStrictEqual(campos(m), ['bice', 'destinacaoImovel']);
  m = S.montarUi(lote({ tipo_imovel: 'especial' }, { DEST: 16, BICE: '08' }), CORR); assert.deepStrictEqual(m.problemas, []); assert.strictEqual(m.ui.DadosGeraisImovel.bice, 8);
  m = S.montarUi(lote({ tipo_imovel: 'especial', area_construida: 50 }, { DEST: 16, BICE: 9, TPARQ: 11, APRIV: 5 }), CORR); assert.deepStrictEqual(m.problemas, []); assert.deepStrictEqual(m.ui.AreaConstruidaCompl, { areaPrivativa: 5 });
  // tipo sem correspondência no de/para: as regras por tipo não se aplicam, e o problema é um só
  m = S.montarUi(lote({ tipo_imovel: 'Chácara' }, { TPARQ: 1 }), CORR); assert.deepStrictEqual(campos(m), ['tipoImovel']); assert.match(texto(m, 'tipoImovel'), /o valor "Chácara" do cadastro não tem correspondência no de\/para/);
  m = S.montarUi(lote({ tipo_imovel: null }), CORR); assert.deepStrictEqual(campos(m), ['tipoImovel']); assert.match(texto(m, 'tipoImovel'), /obrigatório e está vazio no cadastro/);
});
test('UI: bairro, obrigatórios e inscrição', () => {
  let m = S.montarUi(lote({}, {}, { bairro_nome: null, tem_bairro: false }), CORR); assert.deepStrictEqual(m.problemas, []); assert.strictEqual(m.ui.DadosGeraisImovel.temBairro, false); assert.ok(!('bairro' in m.ui.EnderecoImovel));
  m = S.montarUi(lote({}, {}, { bairro_nome: '  ', tem_bairro: true }), CORR); assert.deepStrictEqual(campos(m), ['bairro']); assert.match(texto(m, 'bairro'), /obrigatório quando o imóvel tem bairro, e está vazio/);
  m = S.montarUi(lote({}, {}, { bairro_nome: 'Centro', tem_bairro: false }), CORR); assert.deepStrictEqual(m.problemas, []); assert.ok(!('bairro' in m.ui.EnderecoImovel)); assert.deepStrictEqual(m.avisos, [{ campo: 'bairro', texto: 'Bairro não enviado: o imóvel está marcado como sem bairro.' }]);
  m = S.montarUi(lote({}, {}, { tem_bairro: null }), CORR); assert.deepStrictEqual(campos(m), ['temBairro']);
  m = S.montarUi(lote({ cep: null }, {}, { area_lote: null, logradouro_nome: null, logradouro_tipo: null }, { inscricao: null }), CORR);
  assert.deepStrictEqual(campos(m), ['areaTerreno', 'cep', 'inscricaoImobiliaria', 'nomeLogradouro', 'tipoLogradouro']);
  m = S.montarUi(lote({}, {}, {}, { repetida: 2 }), CORR); assert.deepStrictEqual(campos(m), ['inscricaoImobiliaria']); assert.match(texto(m, 'inscricaoImobiliaria'), /está em 2 lotes do cadastro/);
  assert.deepStrictEqual(S.montarUi(lote({}, {}, {}, { repetida: 1 }), CORR).problemas, []); assert.deepStrictEqual(S.montarUi(lote({}, {}, {}, { repetida: 0 }), CORR).problemas, []);
  m = S.montarUi(lote({}, {}, {}, { repetida: 3 }), CORR); assert.deepStrictEqual(campos(m), ['inscricaoImobiliaria']); assert.match(texto(m, 'inscricaoImobiliaria'), /a inscrição "01\.02\.003\.0004" está em 3 lotes do cadastro/);
  m = S.montarUi(lote({}, {}, {}, { inscricao: 'x'.repeat(46) }), CORR); assert.match(texto(m, 'inscricaoImobiliaria'), /tem 46 caracteres; o Sinter aceita até 45/);
  assert.deepStrictEqual(S.montarUi(lote({}, {}, {}, { inscricao: 'x'.repeat(45) }), CORR).problemas, []);
  m = S.montarUi(lote(), { cep: { fonte: 'fixo', chave: '95180000' } }); assert.match(texto(m, 'tipoImovel'), /sem fonte na correspondência/); assert.strictEqual(m.problemas.length, 6);
  m = S.montarUi(lote({}, {}, { area_lote: 0 }), CORR); assert.match(texto(m, 'areaTerreno'), /área igual a zero/);
});
test('UI: valores que não passam na conversão', () => {
  const p = (bic, at, sga) => S.montarUi(lote(bic, at, sga), CORR);
  assert.match(texto(p({ cep: '9518-000' }), 'cep'), /"9518-000" não é um CEP de 8 dígitos/); assert.match(texto(p({ cep: '95180000a' }), 'cep'), /não é um CEP/); assert.strictEqual(p({ cep: '95.180-000' }).ui.EnderecoImovel.cep, '95180000');
  assert.match(texto(p({}, {}, { area_lote: -1 }), 'areaTerreno'), /não é um número válido/); assert.match(texto(p({}, {}, { area_lote: 'abc' }), 'areaTerreno'), /não é um número válido/);
  assert.match(texto(p({}, {}, { area_lote: '1.234' }), 'areaTerreno'), /não é um número válido/, '"1.234" é ambíguo (milhar ou decimal)');
  assert.strictEqual(p({}, {}, { area_lote: '1.234,5' }).ui.DadosGeraisImovel.areaTerreno, 1234.5); assert.strictEqual(p({}, {}, { area_lote: '1.234.567' }).ui.DadosGeraisImovel.areaTerreno, 1234567);
  assert.strictEqual(p({}, {}, { area_lote: '350.75' }).ui.DadosGeraisImovel.areaTerreno, 350.75); assert.strictEqual(p({}, {}, { area_lote: '12,34567' }).ui.DadosGeraisImovel.areaTerreno, 12.3457);
  assert.match(texto(p({}, {}, { area_lote: 1e12 }), 'areaTerreno'), /passa de 12 dígitos antes da vírgula/); assert.strictEqual(p({}, {}, { area_lote: 999999999999 }).ui.DadosGeraisImovel.areaTerreno, 999999999999);
  const pr = (at, b) => S.montarUi(lote(Object.assign({ tipo_imovel: 'predial', area_construida: 10 }, b), Object.assign({ TPARQ: 1, DEST: 1 }, at)), CORR);
  assert.match(texto(pr({ FRA: 10 }), 'fraIdeal'), /passa de 1 dígitos antes da vírgula/); assert.strictEqual(pr({ FRA: 1 }).ui.AreaConstruidaCompl.fraIdeal, 1);
  assert.match(texto(pr({ TPARQ: 12 }), 'tpArquitetonico'), /"12" código 12 fora da tabela "Tipo arquitetônico" do manual do Sinter lida em 22\/12\/2026/);
  assert.match(texto(pr({ DEST: 18 }), 'destinacaoImovel'), /código 18 fora da tabela/); assert.match(texto(pr({ PAD: 6 }), 'padraoConstrutivo'), /código 6 fora da tabela/); assert.match(texto(pr({ PAD: 'alto' }), 'padraoConstrutivo'), /não é um código/);
  assert.match(texto(pr({ ANO: 98 }), 'anoConstrutivo'), /não é um ano de 4 dígitos/); assert.match(texto(pr({ ANO: new Date().getFullYear() + 1 }), 'anoConstrutivo'), /ainda não chegou/); assert.deepStrictEqual(pr({ ANO: new Date().getFullYear() }).problemas, []);
  assert.match(texto(pr({ GAR: 1000 }), 'qtdGaragem'), /inteiro de até 3 dígitos/); assert.match(texto(pr({ GAR: 1.5 }), 'qtdGaragem'), /inteiro/); assert.strictEqual(pr({ GAR: '007' }).ui.DadosGeraisImovel.qtdGaragem, 7);
  assert.match(texto(pr({ PISC: 'talvez' }), 'temPiscina'), /não é sim nem não/); for (const v of ['S', 'sim', 'SIM', true, 1, '1', 'verdadeiro']) assert.strictEqual(pr({ PISC: v }).ui.DadosGeraisImovel.temPiscina, true, String(v));
  for (const v of ['n', 'Não', 'NAO', false, 'falso']) assert.strictEqual(pr({ PISC: v }).ui.DadosGeraisImovel.temPiscina, false, String(v));
  assert.match(texto(pr({ DTVV: '31/02/2024' }), 'dtUltimoValorVenal'), /data inexistente/); assert.match(texto(pr({ DTVV: '2024-13-01' }), 'dtUltimoValorVenal'), /data inexistente/); assert.match(texto(pr({ DTVV: 'ontem' }), 'dtUltimoValorVenal'), /não é uma data/);
  assert.strictEqual(pr({ DTVV: '2024-02-29' }).ui.DadosGeraisImovel.dtUltimoValorVenal, '2024-02-29'); assert.strictEqual(pr({ DTVV: '2024-12-01T03:00:00.000Z' }).ui.DadosGeraisImovel.dtUltimoValorVenal, '2024-12-01');
  assert.match(texto(pr({ NUM: '123456789' }), 'numeroImovel'), /tem 9 caracteres; o Sinter aceita até 8/); assert.match(texto(pr({ COMPL: 'x'.repeat(31) }), 'complEndereco'), /aceita até 30/);
  assert.match(texto(S.montarUi(lote({}, {}, { bairro_nome: 'B'.repeat(31) }), CORR), 'bairro'), /tem 31 caracteres; o Sinter aceita até 30/);
  assert.match(texto(S.montarUi(lote({}, {}, { logradouro_nome: 'R'.repeat(301) }), CORR), 'nomeLogradouro'), /aceita até 300/);
  assert.match(texto(S.montarUi(lote({}, {}, { logradouro_tipo: 'Travessa' }), CORR), 'tipoLogradouro'), /o valor "Travessa" do cadastro não tem correspondência no de\/para/);
  assert.strictEqual(S.montarUi(lote({}, {}, { logradouro_nome: 'Rua\tA\u0000B' }), CORR).ui.EnderecoImovel.nomeLogradouro, 'Rua A B', 'caracteres de controle viram espaço');
  assert.strictEqual(pr({ VV: 123.456 }).ui.DadosGeraisImovel.valorVenal, 123.46); assert.match(texto(pr({ VV: '-5' }), 'valorVenal'), /não é um número válido/);
});
test('modelo: campos, blocos e o que fica de fora', () => {
  assert.strictEqual(S.CAMPOS.length, 25);
  assert.deepStrictEqual([...new Set(S.CAMPOS.map(c => c.bloco))], ['DadosGeraisImovel', 'AreaConstruidaCompl', 'EnderecoImovel']);
  assert.deepStrictEqual(S.CAMPOS.filter(c => c.quando === 'sempre').map(c => c.campo), ['inscricaoImobiliaria', 'tipoImovel', 'areaTerreno', 'temBairro', 'tipoLogradouro', 'nomeLogradouro', 'cep']);
  for (const fora of ['dataUltVlrMercado', 'dataUltValorMercado', 'niTitular', 'nomeTitular', 'cnsRI', 'idLotePonto', 'baseCalculITBI']) assert.ok(!(fora in S.POR_CAMPO), fora + ' não é enviado');
  assert.deepStrictEqual(Object.keys(S.DOMINIOS.tipoImovel), ['1', '2', '3']); assert.strictEqual(Object.keys(S.DOMINIOS.tpArquitetonico).length, 11);
  assert.strictEqual(Object.keys(S.DOMINIOS.destinacaoImovel).length, 18); assert.strictEqual(S.DOMINIOS.destinacaoImovel[99], 'Não Residencial'); assert.strictEqual(Object.keys(S.DOMINIOS.padraoConstrutivo).length, 5);
  assert.strictEqual(S.MAX_POR_CHAMADA, 200); assert.strictEqual(S.JA_CADASTRADA, '0006'); assert.strictEqual(S.FALHAS['0006'], 'UI já cadastrada no Sinter');
  assert.strictEqual(S.AMBIENTES.teste.base, 'https://api.receitafederal.gov.br/prr-sinter'); assert.strictEqual(S.AMBIENTES.producao.base, 'https://api.sinter.receitafederal.gov.br');
  assert.strictEqual(S.AMBIENTES.teste.token, 'https://api.receitafederal.gov.br/prr-sinter/v1/keycloak/oidc/token'); assert.strictEqual(S.AMBIENTES.producao.token, 'https://api.sinter.receitafederal.gov.br/v1/keycloak/oidc/token');
});

/* ── leitura das respostas ───────────────────────────────────────────────── */
test('respostas: inclusão de uma e de várias UIs', () => {
  const uma = S.lerInclusao({ id: 'abc', uiIncluida: { inscricaoImobiliaria: '01.02.003.0004', cib: { valor: 'J7DNF01S', situacao: 'Ativo' }, refUi: 1 } });
  assert.deepStrictEqual(uma, [{ efetivado: true, inscricao: '01.02.003.0004', cib: 'J7DNF01S', dv_ok: true, situacao: 'Ativo', cib_recusado: null, id: 'abc', mensagem: null, falhas: [], ja_cadastrada: false }]);
  const varias = S.lerInclusao([
    { id: 1, uiIncluida: { inscricaoImobiliaria: 'A1', cib: { valor: 'A3N8Z4F-Y', situacao: 'Ativa' } }, camposInvalidos: [], mensagem: 'UI incluída com sucesso' },
    { id: 2, uiIncluida: null, camposInvalidos: [{ campo: 'cep', erro: 'CEP inválido', idFalha: 2 }, { campo: 'bairro', erro: 'x', idFalha: '0014' }], mensagem: 'UI rejeitada' },
    { id: 3, uiIncluida: null, camposInvalidos: [{ campo: 'inscricaoImobiliaria', erro: 'já existe', idFalha: 6 }] },
    { id: 4, uiIncluida: { inscricaoImobiliaria: 'A4', cib: { valor: 'XXXXXXXT', situacao: 'Ativa' } } },
    { id: 5, uiIncluida: { inscricaoImobiliaria: 'A5', cib: { valor: 'não é cib', situacao: 'Ativa' } } },
    null]);
  assert.deepStrictEqual(varias.map(v => [v.efetivado, v.inscricao, v.cib, v.dv_ok, v.ja_cadastrada]), [[true, 'A1', 'A3N8Z4FY', true, false], [false, null, null, null, false], [false, null, null, null, true],
    [true, 'A4', 'XXXXXXXT', false, false], [false, 'A5', null, null, false], [false, null, null, null, false]]);
  assert.deepStrictEqual(varias[1].falhas, [{ campo: 'cep', codigo: '0002', erro: 'CEP inválido', descricao: 'campo com formato inadequado' }, { campo: 'bairro', codigo: '0014', erro: 'x', descricao: 'com temBairro verdadeiro, o bairro é exigido' }]);
  assert.strictEqual(varias[4].cib_recusado, 'não é cib'); assert.strictEqual(varias[1].mensagem, 'UI rejeitada');
  assert.deepStrictEqual(S.lerItemInclusao({ camposInvalidos: [{ campo: 'x', erro: 'y', idFalha: 7777 }] }).falhas, [{ campo: 'x', codigo: '7777', erro: 'y', descricao: null }], 'código de falha que o SGA não conhece fica como veio');
  assert.strictEqual(S.lerItemInclusao({ mensagem: 'm'.repeat(500) }).mensagem.length, 300); assert.strictEqual(S.lerItemInclusao({ camposInvalidos: Array.from({ length: 80 }, () => ({})) }).falhas.length, 60);
});
test('respostas: consulta de uma UI e comparação com o cadastro', () => {
  const corpo = { InfoIbge: { codigoIbge: 4300000 }, Cib: { valor: 'J7DNF01S', situacao: 'Ativa' }, DadosGeraisImovel: { inscricaoImobiliaria: '01.02.003.0004', tipoImovel: 1, areaTerreno: 360.1235, temBairro: true, campoNovo: 'x', nomeValido: true },
    EnderecoImovel: { tipoLogradouro: 250, nomeLogradouro: 'RUA DAS FLORES', bairro: 'Centro', cep: '95180000' }, Titular: [{ nomeTitular: 'NOME QUE NÃO PODE SAIR' }] };
  const c = S.lerConsulta(corpo);
  assert.deepStrictEqual(c, { cib: 'J7DNF01S', dv_ok: true, situacao: 'Ativa', inscricao: '01.02.003.0004',
    dados: { inscricaoImobiliaria: '01.02.003.0004', tipoImovel: 1, areaTerreno: 360.1235, temBairro: true, tipoLogradouro: 250, nomeLogradouro: 'RUA DAS FLORES', bairro: 'Centro', cep: '95180000' } });
  assert.ok(!JSON.stringify(c).includes('NOME QUE'), 'titular não é lido');
  assert.strictEqual(S.lerConsulta({}), null); assert.strictEqual(S.lerConsulta(null), null); assert.strictEqual(S.lerConsulta({ Cib: { valor: 'curto' } }), null);
  const ui = S.montarUi(lote(), CORR).ui, l = S.comparar(ui, c.dados);
  assert.deepStrictEqual(l.map(x => x.campo), ['inscricaoImobiliaria', 'tipoImovel', 'areaTerreno', 'temBairro', 'tipoLogradouro', 'nomeLogradouro', 'bairro', 'cep']);
  assert.ok(l.every(x => x.igual), 'texto sem diferença de caixa; número com 4 casas');
  const d = S.comparar(ui, Object.assign({}, c.dados, { areaTerreno: 360.1236, bairro: 'Centro Novo', cep: undefined, valorVenal: 10 }));
  assert.deepStrictEqual(d.filter(x => !x.igual).map(x => [x.campo, x.sga, x.sinter]), [['areaTerreno', 360.1235, 360.1236], ['valorVenal', null, 10], ['bairro', 'Centro', 'Centro Novo'], ['cep', '95180000', null]]);
  assert.strictEqual(S.comparar(ui, Object.assign({}, c.dados, { areaTerreno: 360.12354 })).find(x => x.campo === 'areaTerreno').igual, true);
  assert.deepStrictEqual(S.comparar({}, {}), []);
});

/* ── chamadas ao Sinter (fetch imitado) ──────────────────────────────────── */
function sinterFalso(roteiro) {
  const pedidos = [];
  const f = async (url, o) => {
    pedidos.push({ url, metodo: o.method, cab: o.headers, corpo: o.body, redirect: o.redirect });
    const r = roteiro(url, o, pedidos.length);
    if (r instanceof Error) throw r;
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => JSON.parse(r.texto), text: async () => r.texto || '' };
  };
  return { f, pedidos };
}
const J = (status, o) => ({ status, texto: JSON.stringify(o) });
const TOKEN = n => J(200, { access_token: 'tok-' + n, expires_in: 60, token_type: 'Bearer' });
function preparar(roteiro) {
  const s = sinterFalso(roteiro); C._t.fetch = s.f; C._t.esperaMs = 1; C._tokens.clear();
  process.env.SINTER_CLIENT_ID = 'cliente-teste'; process.env.SINTER_CLIENT_SECRET = 'segredo-de-teste-que-nao-pode-vazar';
  delete process.env.SINTER_CLIENT_ID_4300001; delete process.env.SINTER_CLIENT_SECRET_4300001;
  return s;
}
const UI = { DadosGeraisImovel: { inscricaoImobiliaria: 'A/1 2' } };
test('cliente: token, endereços oficiais, cabeçalhos e corpo de cada serviço', async () => {
  let n = 0;
  const s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(++n) : J(201, { ok: true })));
  assert.deepStrictEqual(await C.incluirUma('teste', 4300001, UI), { status: 201, corpo: { ok: true } });
  await C.incluirVarias('teste', 4300001, [UI, UI]); await C.consultarPorInscricao('teste', 4300001, 'A/1 2'); await C.consultarPorCib('teste', 4300001, 'J7DNF01S');
  const [t, um, varios, insc, cib] = s.pedidos;
  assert.strictEqual(s.pedidos.length, 5, 'um token serve para as quatro chamadas');
  assert.strictEqual(t.url, 'https://api.receitafederal.gov.br/prr-sinter/v1/keycloak/oidc/token'); assert.strictEqual(t.metodo, 'POST'); assert.strictEqual(t.cab['Content-Type'], 'application/x-www-form-urlencoded');
  assert.strictEqual(t.corpo, 'grant_type=client_credentials&client_id=cliente-teste&client_secret=segredo-de-teste-que-nao-pode-vazar');
  assert.deepStrictEqual([um.metodo, um.url, um.cab['Content-Type'], um.cab.Authorization, um.cab.Accept, um.corpo], ['POST', 'https://api.receitafederal.gov.br/prr-sinter/api/v1/4300001/ui', 'application/json', 'Bearer tok-1', 'application/json', JSON.stringify(UI)]);
  assert.deepStrictEqual([varios.metodo, varios.url, varios.cab['Content-Type'], varios.corpo], ['POST', 'https://api.receitafederal.gov.br/prr-sinter/api/v1/4300001/uis', 'application/ndjson', JSON.stringify(UI) + '\n' + JSON.stringify(UI) + '\n']);
  assert.deepStrictEqual([insc.metodo, insc.url, insc.corpo, insc.cab['Content-Type']], ['GET', 'https://api.receitafederal.gov.br/prr-sinter/api/v1/4300001/ui/A%2F1%202', undefined, undefined]);
  assert.deepStrictEqual([cib.metodo, cib.url], ['GET', 'https://api.receitafederal.gov.br/prr-sinter/api/v1/ui/J7DNF01S']);
  assert.ok(s.pedidos.every(p => p.redirect === 'error'), 'não segue redirecionamento');
  C._tokens.clear(); await C.incluirUma('producao', 4300001, UI);
  assert.deepStrictEqual(s.pedidos.slice(5).map(p => p.url), ['https://api.sinter.receitafederal.gov.br/v1/keycloak/oidc/token', 'https://api.sinter.receitafederal.gov.br/api/v1/4300001/ui']);
  await assert.rejects(C.incluirUma('homologacao', 4300001, UI), e => e.status === 400 && /ambiente do Sinter inválido/.test(e.message));
});
test('cliente: credenciais do município têm preferência; sem credenciais, nada é chamado', async () => {
  const s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : J(200, {})));
  process.env.SINTER_CLIENT_ID_4300001 = 'do-municipio'; process.env.SINTER_CLIENT_SECRET_4300001 = 'segredo-municipal';
  await C.consultarPorCib('teste', 4300001, 'J7DNF01S'); assert.match(s.pedidos[0].corpo, /client_id=do-municipio&client_secret=segredo-municipal$/);
  await C.consultarPorCib('teste', 4300002, 'J7DNF01S'); assert.match(s.pedidos[2].corpo, /client_id=cliente-teste&/, 'outro município usa as credenciais gerais, com token próprio');
  assert.strictEqual(C.temCredenciais(4300001), true);
  delete process.env.SINTER_CLIENT_ID_4300001; delete process.env.SINTER_CLIENT_SECRET_4300001; delete process.env.SINTER_CLIENT_SECRET;
  assert.strictEqual(C.temCredenciais(4300001), false); assert.strictEqual(C.credenciais(4300001), null);
  const antes = s.pedidos.length;
  await assert.rejects(C.incluirUma('teste', 4300001, UI), e => e.status === 409 && e.sem_credenciais === true && /não tem as credenciais do Sinter/.test(e.message));
  assert.strictEqual(s.pedidos.length, antes);
  process.env.SINTER_CLIENT_ID_4300001 = 'so-o-id'; assert.strictEqual(C.temCredenciais(4300001), false, 'id sem segredo não vale'); delete process.env.SINTER_CLIENT_ID_4300001;
});
test('cliente: token vencido (401) pede outro e repete uma vez; segundo 401 volta para a rota', async () => {
  let n = 0, chamadas = 0;
  let s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(++n) : ++chamadas === 1 ? J(401, { codigo: 40101 }) : J(200, { ok: 1 })));
  assert.deepStrictEqual(await C.consultarPorCib('teste', 4300001, 'X'), { status: 200, corpo: { ok: 1 } });
  assert.deepStrictEqual(s.pedidos.map(p => (p.cab.Authorization || 'token')), ['token', 'Bearer tok-1', 'token', 'Bearer tok-2']);
  n = 0; s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(++n) : J(401, {})));
  assert.strictEqual((await C.consultarPorCib('teste', 4300001, 'X')).status, 401); assert.strictEqual(s.pedidos.length, 4, 'token, chamada, token novo, chamada — e para');
});
test('cliente: o token é reaproveitado até pouco antes de vencer', async () => {
  let n = 0; const agora = Date.now, s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(++n) : J(200, {})));
  try {
    let t = 1e12; Date.now = () => t;
    await C.consultarPorCib('teste', 4300001, 'X'); t += 49000; await C.consultarPorCib('teste', 4300001, 'X'); assert.strictEqual(n, 1, 'aos 49 s ainda vale (60 s menos 10 de folga)');
    t += 2000; await C.consultarPorCib('teste', 4300001, 'X'); assert.strictEqual(n, 2, 'aos 51 s pede outro');
  } finally { Date.now = agora; }
  assert.strictEqual(s.pedidos.filter(p => /token$/.test(p.url)).length, 2);
});
test('cliente: nova tentativa só para erro 5xx ou falha de rede, no máximo 3; 4xx volta na hora', async () => {
  let k = 0;
  let s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : ++k < 3 ? J(503, {}) : J(200, { ok: 1 })));
  assert.strictEqual((await C.consultarPorCib('teste', 4300001, 'X')).status, 200); assert.strictEqual(k, 3);
  k = 0; s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : (++k, J(500, {}))));
  await assert.rejects(C.incluirUma('teste', 4300001, UI), e => e.status === 502 && /erro interno \(HTTP 500\)/.test(e.message)); assert.strictEqual(k, 3);
  k = 0; s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : (++k, Object.assign(new Error('rede'), { name: 'TypeError' }))));
  await assert.rejects(C.incluirUma('teste', 4300001, UI), e => e.status === 504 && /não foi possível falar com o Sinter/.test(e.message)); assert.strictEqual(k, 3);
  k = 0; s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : (++k, Object.assign(new Error('x'), { name: 'AbortError' }))));
  await assert.rejects(C.incluirUma('teste', 4300001, UI), e => e.status === 504 && /não respondeu a tempo/.test(e.message));
  for (const st of [400, 403, 404, 409, 422, 429]) { k = 0; s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : (++k, J(st, { m: 1 })))); assert.strictEqual((await C.incluirUma('teste', 4300001, UI)).status, st); assert.strictEqual(k, 1, 'HTTP ' + st + ' não repete'); }
  s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : { status: 200, texto: 'não é json' })); assert.deepStrictEqual(await C.incluirUma('teste', 4300001, UI), { status: 200, corpo: null });
  s = preparar(url => (/oidc\/token$/.test(url) ? TOKEN(1) : { status: 204, texto: '' })); assert.deepStrictEqual(await C.incluirUma('teste', 4300001, UI), { status: 204, corpo: null });
});
test('cliente: credencial recusada e token que não vem; o segredo nunca aparece na mensagem', async () => {
  for (const st of [400, 401, 403]) {
    const s = preparar(() => J(st, { error: 'invalid_client' }));
    await assert.rejects(C.incluirUma('teste', 4300001, UI), e => e.status === 502 && e.credencial === true && /recusou as credenciais do servidor/.test(e.message) && !/segredo/.test(e.message));
    assert.strictEqual(s.pedidos.length, 1, 'credencial recusada não se repete');
  }
  let s = preparar(() => J(200, { expires_in: 60 })); await assert.rejects(C.incluirUma('teste', 4300001, UI), e => /não entregou o token de acesso \(HTTP 200\)/.test(e.message) && !e.credencial);
  s = preparar(() => ({ status: 200, texto: '<html>' })); await assert.rejects(C.incluirUma('teste', 4300001, UI), e => /não entregou o token/.test(e.message));
  let n = 0; s = preparar(url => (/oidc\/token$/.test(url) ? J(200, { access_token: 't' + ++n }) : J(200, {})));       // sem expires_in: vale 60 s
  const agora = Date.now;
  try {
    let t = 2e12; Date.now = () => t;
    await C.consultarPorCib('teste', 4300001, 'X'); await C.consultarPorCib('teste', 4300001, 'X'); assert.strictEqual(n, 1);
    t += 55000; await C.consultarPorCib('teste', 4300001, 'X'); assert.strictEqual(n, 2, 'sem expires_in, o token vale 60 s (menos a folga)');
  } finally { Date.now = agora; }
});

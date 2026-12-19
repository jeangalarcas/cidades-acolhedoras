// Planta de Valores, etapa 2: avaliador de fórmula (server/formula.js), homogeneização (server/homogeneizacao.js)
// e simulação de IPTU (server/iptu.js). Valores esperados calculados à mão, nos comentários.
const test = require('node:test');
const assert = require('node:assert');
const F = require('../formula');
const H = require('../homogeneizacao');
const I = require('../iptu');

const conta = (txt, vars = {}) => F.avaliar(F.compilar(txt).arvore, n => (Object.prototype.hasOwnProperty.call(vars, n) ? vars[n] : undefined));
const falha = (fn, codigo, trecho) => {
  let e = null; try { fn(); } catch (x) { e = x; }
  assert.ok(e instanceof F.FormulaErro, 'esperava FormulaErro, veio ' + (e && e.message));
  assert.strictEqual(e.codigo, codigo, e.message);
  if (trecho) assert.ok(e.message.includes(trecho), e.message);
  return e;
};
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);

test('fórmula: precedência e associatividade', () => {
  assert.strictEqual(conta('2 + 3 × 4'), 14);
  assert.strictEqual(conta('(2 + 3) * 4'), 20);
  assert.strictEqual(conta('10 / 4 * 2'), 5);              // da esquerda para a direita
  assert.strictEqual(conta('10 - 4 - 3'), 3);
  assert.strictEqual(conta('10 − 4 ÷ 2'), 8);              // sinais tipográficos
  assert.strictEqual(conta('-2^2'), -4);                    // a potência vem antes do sinal
  assert.strictEqual(conta('2^3^2'), 512);                  // potência à direita: 2^9
  assert.strictEqual(conta('2^-1'), 0.5);
  assert.strictEqual(conta('--3'), 3);
  assert.strictEqual(conta('+3'), 3);
  assert.strictEqual(conta('2 * +3'), 6);
  assert.strictEqual(conta('0,25 + 0.25'), 0.5);            // decimal com vírgula ou ponto
  assert.strictEqual(conta('min(3; 1.5; 2) + max(1; 2*3)'), 7.5);
  assert.strictEqual(conta('max(-1; -2)'), -1);
});

test('fórmula: nomes sem acento e sem diferença de maiúsculas', () => {
  const c = F.compilar('Idade_Aparente * 2 + ÁREA - idade_aparente');
  assert.deepStrictEqual(c.nomes.sort(), ['area', 'idade_aparente']);
  assert.strictEqual(conta('Idade_Aparente * 2 + ÁREA', { idade_aparente: 10, area: 5 }), 25);
  assert.strictEqual(F.nomeDe('Idade aparente'), 'idade_aparente');
  assert.strictEqual(F.nomeDe('Nº de suítes'), 'n_de_suites');
});

test('fórmula: divisão por zero, nome sem valor e resultado inválido', () => {
  falha(() => conta('1 / (a - a)', { a: 3 }), 'divisao');
  const e = falha(() => conta('x + 1'), 'nome'); assert.strictEqual(e.nome, 'x');
  falha(() => conta('a', { a: 'texto' }), 'nome');
  falha(() => conta('(0 - 8) ^ 0.5'), 'invalido');           // raiz de negativo
  falha(() => conta('10 ^ 400'), 'invalido');                // infinito
});

test('fórmula: recusa código e sintaxe errada', () => {
  falha(() => F.compilar('process.exit()'), 'sintaxe', 'caractere não permitido ".');
  falha(() => F.compilar('require("fs")'), 'sintaxe', 'caractere não permitido');
  falha(() => F.compilar('require(1)'), 'sintaxe', 'função "require" não permitida');
  falha(() => F.compilar('a × × b'), 'sintaxe', 'fora do lugar');
  falha(() => F.compilar('eval(1)'), 'sintaxe', 'função "eval" não permitida');
  falha(() => F.compilar('a = 1'), 'sintaxe', 'caractere não permitido "="');
  falha(() => F.compilar('`1`'), 'sintaxe');
  falha(() => F.compilar('a b'), 'sintaxe', 'falta um sinal');
  falha(() => F.compilar('(1 + 2'), 'sintaxe', 'falta fechar o parêntese');
  falha(() => F.compilar('1 + 2)'), 'sintaxe', 'parêntese fechado sem ter sido aberto');
  falha(() => F.compilar('1 +'), 'sintaxe', 'termina sem completar');
  falha(() => F.compilar('min(a, b)'), 'sintaxe', 'ponto e vírgula');
  falha(() => F.compilar('max(1,5; 2)'), 'sintaxe', 'decimal com ponto');
  falha(() => F.compilar('1; 2'), 'sintaxe', 'ponto e vírgula fora');
  falha(() => F.compilar(''), 'sintaxe', 'vazia');
  falha(() => F.compilar('1+'.repeat(600) + '1'), 'sintaxe', 'longa demais');
  falha(() => F.compilar('('.repeat(60) + '1' + ')'.repeat(60)), 'sintaxe', 'aninhados demais');
  const e = falha(() => F.compilar('vu * * 2'), 'sintaxe'); assert.strictEqual(e.posicao, 6);
  // nomes que existem em todo objeto do JavaScript não viram valor
  falha(() => F.avaliar(F.compilar('constructor').arvore, n => ({})[n]), 'nome');
  falha(() => F.avaliar(F.compilar('__proto__ + 1').arvore, n => ({})[n]), 'nome');
});

const HOM = { formula: 'vu * (pf_topografia / f_topografia) * (p_testada / testada)^0,25',
              fatores: { Topografia: { Plana: 1, Aclive: '0,8' } }, paradigma: { Testada: 12, Topografia: 'plana' } };
const am = (id, car, vu = 1000) => ({ id, valor_unitario: vu, valor: vu * 100, area_m2: 100, caracteristicas: car });

test('homogeneização: fatores, paradigma e potência', () => {
  const h = H.preparar(HOM);
  const r = H.homogeneizar(h, [am(1, { testada: '12', topografia: 'Aclive' }), am(2, { 'Testada': '6', 'topografia': 'plana' }), am(3, { testada: '12,0', topografia: 'Plana' }, 900)]);
  assert.deepStrictEqual(r[0], { id: 1, vh: 1250 });               // 1000 × (1 ÷ 0,8) × (12 ÷ 12)^0,25
  assert.deepStrictEqual(r[1], { id: 2, vh: 1189.21 });            // 1000 × 1 × 2^0,25 = 1189,207…
  assert.deepStrictEqual(r[2], { id: 3, vh: 900 });
  assert.deepStrictEqual(h.nomes.sort(), ['f_topografia', 'p_testada', 'pf_topografia', 'testada', 'vu']);
});

test('homogeneização: o que falta é informado, sem supor valor', () => {
  const h = H.preparar(HOM);
  const r = H.homogeneizar(h, [am(1, { topografia: 'plana' }), am(2, { testada: 10, topografia: 'declive' }), am(3, { testada: 'doze', topografia: 'plana' }), am(4, { testada: 0, topografia: 'plana' })]);
  assert.match(r[0].erro, /não tem a característica "testada"/);
  assert.match(r[1].erro, /não tem a categoria "declive"/);
  assert.match(r[2].erro, /"testada" da amostra não é um número/);
  assert.strictEqual(r[3].erro, 'divisão por zero');
  const sem = H.preparar({ formula: 'vu * p_frente', paradigma: {} });
  assert.match(H.homogeneizar(sem, [am(1, {})])[0].erro, /paradigma não tem "frente"/);
  const neg = H.preparar({ formula: 'vu - 2000' });
  assert.match(H.homogeneizar(neg, [am(1, {})])[0].erro, /zero ou negativo/);
  const semCat = H.preparar({ formula: 'vu * pf_topografia', fatores: HOM.fatores, paradigma: {} });
  assert.match(H.homogeneizar(semCat, [am(1, {})])[0].erro, /lote paradigma sem a característica "Topografia"/);
});

test('homogeneização: tabelas de fatores e paradigma conferidos', () => {
  const e400 = (fn, re) => assert.throws(fn, x => x.status === 400 && re.test(x.message));
  e400(() => H.conferirFatores({ t: { a: -1 } }), /fator inválido/);
  e400(() => H.conferirFatores({ t: { a: 'x' } }), /fator inválido/);
  e400(() => H.conferirFatores({ t: { Plana: 1, plana: 2 } }), /categoria repetida/);
  e400(() => H.conferirFatores({ Topo: { a: 1 }, topo: { a: 1 } }), /tabela de fatores repetida/);
  e400(() => H.conferirFatores({ t: {} }), /sem categorias/);
  e400(() => H.conferirFatores([1]), /formato inválido/);
  e400(() => H.conferirParadigma({ testada: '' }), /informe o valor/);
  assert.deepStrictEqual(H.conferirFatores({ ' Topo ': { ' Plana ': '1,5' } }), { Topo: { Plana: 1.5 } });
  assert.strictEqual(H.numeroDe('1.234,5'), 1234.5);
  assert.strictEqual(H.numeroDe('12a'), null);
});

const CUB = [{ tipologia: 'Residencial', estrutura: '', padrao: 'Normal', valor_m2: 2000, coeficiente: 1.1 },
             { tipologia: 'Residencial', estrutura: 'Madeira', padrao: 'Normal', valor_m2: 1500, coeficiente: 1 }];
const DEP = [{ id: 1, conservacao: 'Ótimo', idade_de: 0, idade_ate: 10, coeficiente: 1 }, { id: 2, conservacao: 'Ótimo', idade_de: 11, idade_ate: 20, coeficiente: 0.9 },
             { id: 3, conservacao: 'Ótimo', idade_de: 21, idade_ate: null, coeficiente: 0.8 }, { id: 4, conservacao: 'Regular', idade_de: 0, idade_ate: null, coeficiente: 0.7 }];

test('CUB e depreciação: escolha da linha', () => {
  assert.strictEqual(I.cubDe(CUB, 'residencial', 'Alvenaria', 'normal').valor_m2, 2000);   // estrutura vazia vale para qualquer uma
  assert.strictEqual(I.cubDe(CUB, 'Residencial', 'madeira', 'Normal').valor_m2, 1500);    // a estrutura certa vence
  assert.strictEqual(I.cubDe(CUB, 'Comercial', '', 'Normal'), null);
  assert.strictEqual(I.cubDe(CUB, 'Residencial', '', ''), null);
  assert.strictEqual(I.depreciacaoDe(DEP, 'otimo', 10).coeficiente, 1);
  assert.strictEqual(I.depreciacaoDe(DEP, 'ÓTIMO', 11).coeficiente, 0.9);
  assert.strictEqual(I.depreciacaoDe(DEP, 'Ótimo', 80).coeficiente, 0.8);
  assert.strictEqual(I.depreciacaoDe(DEP, 'Ruim', 5), null);
  assert.strictEqual(I.depreciacaoDe(DEP, 'Ótimo', null), null);                        // idade vazia não é idade 0
  assert.strictEqual(I.depreciacaoDe(DEP, 'Ótimo', '5'), null);
  assert.strictEqual(I.sobreposta(DEP, { conservacao: 'otimo', idade_de: 5, idade_ate: 15 }).id, 1);
  assert.strictEqual(I.sobreposta(DEP, { conservacao: 'Bom', idade_de: 5, idade_ate: 15 }), null);
  assert.strictEqual(I.sobreposta(DEP, { conservacao: 'Regular', idade_de: 0, idade_ate: 5 }, 4), null);   // ignora a própria linha
  assert.strictEqual(I.sobreposta(DEP.slice(0, 2), { conservacao: 'Ótimo', idade_de: 21, idade_ate: null }), null);
});

test('alíquota: a regra mais específica que casa', () => {
  const R = [{ uso: 'residencial', zona: '', aliquota: 0.5 }, { uso: '', zona: 'ZC', aliquota: 1 }, { uso: 'Residencial', zona: 'zc', aliquota: 0.7 }];
  assert.strictEqual(I.aliquotaDe(R, 'Residencial', 'ZC', 1.5).aliquota, 0.7);
  assert.strictEqual(I.aliquotaDe(R, 'residencial', 'ZR', 1.5).aliquota, 0.5);
  assert.strictEqual(I.aliquotaDe(R, 'comercial', 'ZC', 1.5).aliquota, 1);
  assert.strictEqual(I.aliquotaDe(R, 'comercial', 'ZR', 1.5).aliquota, 1.5);
  assert.strictEqual(I.aliquotaDe(R, null, null, null), null);
  assert.strictEqual(I.aliquotaDe(R, 'residencial', null, null).aliquota, 0.5);
  assert.strictEqual(I.aliquotaDe([{ uso: 'residencial', zona: '', aliquota: 0.5 }, { uso: 'Residencial', zona: '', aliquota: 0.6 }], 'residencial', null, null).aliquota, 0.5);   // empate: a primeira
});

test('simulação de um lote: terreno, edificação, base, alíquota e limite', () => {
  const ctx = { cub: CUB, depreciacao: DEP, base: 80, regras: [{ uso: 'residencial', zona: '', aliquota: 0.5 }], padrao: null, limite: 20, edificacoes: true };
  const e = { id: 9, area: 100, tipologia: 'Residencial', estrutura: 'Alvenaria', padrao: 'Normal', conservacao: 'Ótimo', idade: 15 };
  const o = I.simularLote({ area: 300, valor_m2: 500, uso: 'Residencial', zona: null, iptu_atual: 1000, edificacoes: [e] }, ctx);
  // terreno 300 × 500 = 150.000; edificação 2.000 × 1,1 × 100 × 0,9 = 198.000; venal 348.000; base 80% = 278.400; × 0,5% = 1.392
  assert.strictEqual(o.valor_terreno, 150000); assert.strictEqual(o.valor_edificacoes, 198000); assert.strictEqual(o.valor_venal, 348000);
  assert.strictEqual(o.iptu_simulado, 1392); assert.strictEqual(o.iptu_sugerido, 1200); assert.strictEqual(o.limitado, true); assert.strictEqual(o.diferenca, 200);
  const semLim = I.simularLote({ area: 300, valor_m2: 500, uso: 'residencial', iptu_atual: 1000, edificacoes: [e] }, Object.assign({}, ctx, { limite: null }));
  assert.strictEqual(semLim.iptu_sugerido, 1392); assert.strictEqual(semLim.limitado, false);
  const semEdif = I.simularLote({ area: 300, valor_m2: 500, uso: 'residencial', iptu_atual: null, edificacoes: [e] }, Object.assign({}, ctx, { edificacoes: false }));
  assert.strictEqual(semEdif.valor_venal, 150000); assert.strictEqual(semEdif.iptu_simulado, 600); assert.strictEqual(semEdif.diferenca, null);
  const falta = I.simularLote({ area: 300, valor_m2: 500, uso: 'residencial', edificacoes: [Object.assign({}, e, { padrao: 'Alto' }), Object.assign({}, e, { id: 10, conservacao: 'Ruim' })] }, ctx);
  assert.strictEqual(falta.valor_edificacoes, 0); assert.strictEqual(falta.edificacoes_sem_valor, 2);
  assert.ok(falta.avisos.some(a => a.includes('edificação 9 sem CUB para Residencial / Alvenaria / Alto')), falta.avisos.join('|'));
  assert.ok(falta.avisos.some(a => a.includes('edificação 10 sem depreciação para Ruim, 15 anos')), falta.avisos.join('|'));
  const semSecao = I.simularLote({ area: 300, valor_m2: null, uso: 'residencial', edificacoes: [] }, ctx);
  assert.strictEqual(semSecao.valor_venal, null); assert.strictEqual(semSecao.iptu_simulado, null); assert.deepStrictEqual(semSecao.avisos, ['sem seção (face de quadra) de frente']);
  const semAliq = I.simularLote({ area: 10, valor_m2: 10, uso: 'comercial', edificacoes: [] }, ctx);
  assert.strictEqual(semAliq.iptu_simulado, null); assert.ok(semAliq.avisos.includes('nenhuma alíquota para este uso e zona'));
});

test('simulação: totais e parâmetros conferidos', () => {
  const t = I.totais([{ valor_venal: 100, iptu_simulado: 10, iptu_sugerido: 8, iptu_atual: 6, limitado: true }, { valor_venal: 50, iptu_simulado: 5, iptu_sugerido: 5, iptu_atual: null }, { valor_venal: null, iptu_simulado: null, iptu_sugerido: null, iptu_atual: 3 }]);
  assert.deepStrictEqual(t, { lotes: 3, com_iptu_simulado: 2, com_iptu_atual: 2, limitados: 1, valor_venal: 150, iptu_simulado: 15, iptu_sugerido: 13, comparaveis: 1, atual_comparaveis: 6, sugerido_comparaveis: 8 });
  const e400 = (c, re) => assert.throws(() => I.conferirParametros(c), x => x.status === 400 && re.test(x.message));
  e400({ aliquota_padrao: 1 }, /percentual do valor venal/);
  e400({ base_percentual: 120, aliquota_padrao: 1 }, /percentual do valor venal inválido/);
  e400({ base_percentual: 100 }, /pelo menos uma alíquota/);
  e400({ base_percentual: 100, aliquotas: [{ aliquota: 1 }] }, /precisa de uso ou zona/);
  e400({ base_percentual: 100, aliquotas: [{ uso: 'r' }] }, /informe a alíquota da linha 1/);
  e400({ base_percentual: 100, aliquota_padrao: '-1' }, /alíquota padrão inválido/);
  assert.deepStrictEqual(I.conferirParametros({ base_percentual: '80', aliquotas: [{ uso: ' Residencial ', aliquota: '0,5' }], limite_aumento: '20' }),
    { base: 80, regras: [{ uso: 'Residencial', zona: '', aliquota: 0.5 }], padrao: null, limite: 20 });
});

/**
 * Consultas locacionais da REDESIM (node --test). Sem rede e sem banco: login e banco simulados.
 * A localização do imóvel, as áreas por zona e os filtros são conferidos contra o PostGIS local nos testes de API e de tela.
 * Zonas e tabelas de atividades destes testes são inventadas (ZA, ZB); o sistema não traz regra de uso do solo nenhuma.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const L = require('../locacional');

const BOA = { protocolo: 'PRP-2026/0001', imovel: { inscricao: '01.02.003.0004-000' }, atividades: [{ cnae: '47.21-1/02', principal: true }] };
const com = x => Object.assign({}, BOA, x);

test('consulta: conferida e limpa', () => {
  assert.deepStrictEqual(L.conferirConsulta(BOA), { protocolo: 'PRP-2026/0001', tipo: null, nome_empresarial: null, solicitante: { nome: null, documento: null, email: null, telefone: null },
    imovel: { lote_id: null, inscricao: '01.02.003.0004-000', cadastro: null, endereco: {} }, atividades: [{ cnae: '4721102', principal: true, descricao: null }], area_m2: null, observacao: null });
  const c = L.conferirConsulta({ protocolo: ' P1 ', tipo: '  abertura  de   matriz ', nome_empresarial: ' Padaria   Teste  LTDA ', observacao: ' x '.repeat(600),
    solicitante: { nome: '  Maria  da Silva ', documento: '529.982.247-25', email: ' Maria@Exemplo.COM.br ', telefone: ' (54) 99999-0000 ' },
    imovel: { lote_id: '12345', inscricao: ' 1.2.3 ', cadastro: ' C-9 ', endereco: { logradouro: ' Rua  A ', numero: ' 10 ', complemento: '', bairro: 'Centro', cep: '95180000', outro: 'x' } },
    atividades: [{ cnae: 4721102 }, { cnae: '4711302', principal: true, descricao: '  Supermercados ' }, { cnae: '5611-2/01', principal: 'sim' }], area_m2: '120,5' });
  assert.deepStrictEqual(c.solicitante, { nome: 'Maria da Silva', documento: '52998224725', email: 'maria@exemplo.com.br', telefone: '(54) 99999-0000' });
  assert.deepStrictEqual(c.imovel, { lote_id: 12345, inscricao: '1.2.3', cadastro: 'C-9', endereco: { logradouro: 'Rua A', numero: '10', bairro: 'Centro', cep: '95180000' } });
  assert.deepStrictEqual(c.atividades, [{ cnae: '4721102', principal: false, descricao: null }, { cnae: '4711302', principal: true, descricao: 'Supermercados' }, { cnae: '5611201', principal: false, descricao: null }]);
  assert.strictEqual(c.protocolo, 'P1'); assert.strictEqual(c.tipo, 'abertura de matriz'); assert.strictEqual(c.nome_empresarial, 'Padaria Teste LTDA'); assert.strictEqual(c.area_m2, 120.5); assert.strictEqual(c.observacao.length, 1000);
  assert.strictEqual(L.conferirConsulta(com({ solicitante: { documento: '11.222.333/0001-81' } })).solicitante.documento, '11222333000181');
  assert.strictEqual(L.conferirConsulta(com({ solicitante: { documento: '12.abc.345/01de-35' } })).solicitante.documento, '12ABC34501DE35', 'CNPJ alfanumérico');
  assert.strictEqual(L.conferirConsulta(com({ solicitante: { documento: '  ' } })).solicitante.documento, null);
  assert.strictEqual(L.conferirConsulta(com({ area_m2: '' })).area_m2, null); assert.strictEqual(L.conferirConsulta(com({ area_m2: 10000000 })).area_m2, 10000000); assert.strictEqual(L.conferirConsulta(com({ area_m2: 0.01 })).area_m2, 0.01);
  assert.strictEqual(L.conferirConsulta(com({ imovel: { endereco: { logradouro: 'Rua B' } } })).imovel.inscricao, null, 'só o endereço basta');
  assert.strictEqual(L.conferirConsulta(com({ imovel: { cadastro: '77' } })).imovel.cadastro, '77'); assert.strictEqual(L.conferirConsulta(com({ imovel: { lote_id: 1 } })).imovel.lote_id, 1);
  assert.strictEqual(L.conferirConsulta(com({ imovel: { inscricao: '1', endereco: { cep: '95180-000' } } })).imovel.endereco.cep, '95180-000');
  assert.strictEqual(L.conferirConsulta(com({ atividades: Array.from({ length: 30 }, (_, i) => ({ cnae: String(4700000 + i) })) })).atividades.length, 30);
  assert.strictEqual(L.MAX_ATIVIDADES, 30);
});

test('consulta: entradas recusadas', () => {
  const r = (x, re) => assert.throws(() => L.conferirConsulta(x), e => e.status === 400 && re.test(e.message), JSON.stringify(x).slice(0, 80));
  for (const p of [undefined, null, '', ' ', 'tem espaço', 'x'.repeat(61), '-x', '.x', 'a;b', 'a"b', 'ção']) r(com({ protocolo: p }), /protocolo inválido/);
  for (const p of ['A', 'a'.repeat(60), 'P.1_2/3-4', '2026']) assert.strictEqual(L.conferirProtocolo(p), p);
  r(null, /protocolo inválido/); r([BOA], /protocolo inválido/); r('texto', /protocolo inválido/);
  r(com({ atividades: [] }), /ao menos uma atividade/); r(com({ atividades: null }), /ao menos uma atividade/); r(com({ atividades: { cnae: '4721102' } }), /ao menos uma atividade/);
  for (const c of ['4721', '47', '472110', '47211020', 'abc', '', null]) r(com({ atividades: [{ cnae: c }] }), /atividade 1: código CNAE inválido \(informe a subclasse, com 7 dígitos\)/);
  r(com({ atividades: [{ cnae: '4721102' }, null] }), /atividade 2: código CNAE inválido/);
  r(com({ atividades: [{ cnae: '4721102' }, { cnae: '47.21-1/02' }] }), /atividade 2: código 4721-1\/02 repetido/);
  r(com({ atividades: [{ cnae: '4721102', principal: true }, { cnae: '4711302', principal: true }] }), /só uma atividade pode ser a principal/);
  r(com({ atividades: Array.from({ length: 31 }, (_, i) => ({ cnae: String(4700000 + i) })) }), /até 30 atividades/);
  for (const d of ['111.111.111-11', '529.982.247-26', '11.222.333/0001-80', '123', '5299822472', '529982247250']) r(com({ solicitante: { documento: d } }), /documento do solicitante inválido \(CPF ou CNPJ\)/);
  for (const e of ['sem-arroba', 'a@b', 'a b@c.d', '@c.d']) r(com({ solicitante: { email: e } }), /e-mail do solicitante inválido/);
  for (const a of [0, -1, 'abc', '1.234,5', 10000000.01, NaN]) r(com({ area_m2: a }), /área do estabelecimento inválida/);
  for (const i of [{}, { inscricao: ' .-/ ' }, { cadastro: '--' }, { endereco: { numero: '10' } }, { endereco: { logradouro: '  ' } }]) r(com({ imovel: i }), /informe o imóvel/);
  r(com({ imovel: undefined }), /informe o imóvel/);
  for (const l of ['abc', 0, -3, 1.5, '01', '1'.repeat(16)]) r(com({ imovel: { lote_id: l } }), /identificador do lote inválido/);
  for (const c of ['9518', '95180-00', 'abcde-fgh', '951800000']) r(com({ imovel: { inscricao: '1', endereco: { cep: c } } }), /CEP inválido/);
});

test('consulta: a mesma consulta dá o mesmo resumo, qualquer que seja a máscara; qualquer dado diferente muda o resumo', () => {
  const h = x => L.resumoPedido(L.conferirConsulta(x)), base = h(BOA);
  assert.ok(/^[0-9a-f]{64}$/.test(base));
  assert.strictEqual(h(com({ imovel: { inscricao: '01020030004000' }, atividades: [{ cnae: '4721102', principal: true }] })), base);
  assert.strictEqual(h(com({ protocolo: ' PRP-2026/0001 ', imovel: { inscricao: '01-02-003-0004.000 ' } })), base);
  const dois = [{ cnae: '4721102', principal: true }, { cnae: '4711302' }];
  assert.strictEqual(h(com({ atividades: dois })), h(com({ atividades: [dois[1], dois[0]] })), 'a ordem das atividades não conta');
  const outros = [com({ protocolo: 'PRP-2026/0002' }), com({ imovel: { inscricao: '01.02.003.0005-000' } }), com({ imovel: { inscricao: '01.02.003.0004-000', cadastro: '7' } }), com({ imovel: { inscricao: '01.02.003.0004-000', lote_id: 5 } }),
    com({ imovel: { inscricao: '01.02.003.0004-000', endereco: { numero: '10' } } }), com({ atividades: [{ cnae: '4721102' }] }), com({ atividades: [{ cnae: '4721103', principal: true }] }), com({ atividades: dois }), com({ area_m2: 10 }),
    com({ tipo: 'abertura' }), com({ nome_empresarial: 'X' }), com({ observacao: 'x' }), com({ solicitante: { nome: 'Ana' } }), com({ solicitante: { documento: '52998224725' } }), com({ solicitante: { email: 'a@b.c' } }), com({ solicitante: { telefone: '1' } })];
  const vistos = new Set([base]); outros.forEach((o, i) => { const x = h(o); assert.ok(!vistos.has(x), 'variação ' + i); vistos.add(x); });
});

/* ── a decisão ─────────────────────────────────────────────────────────── */
const T_A = [{ cnae: '47', situacao: 'permitido' }, { cnae: '4711302', situacao: 'proibido' }, { cnae: '471', situacao: 'permissivel', condicao: 'estudo de vizinhança' }, { cnae: '5611201', situacao: 'permitido', condicao: 'até as 22 h' }];
const T_B = [{ cnae: '47', situacao: 'permitido' }, { cnae: '4711302', situacao: 'proibido' }];
const ZA = (area, base) => ({ sigla: 'ZA', nome: 'Zona A', area_m2: area, base_legal: base === undefined ? 'Lei fictícia nº 1' : base, tabela: T_A });
const ZB = (area, base) => ({ sigla: 'ZB', nome: null, area_m2: area, base_legal: base === undefined ? null : base, tabela: T_B });
const dec = (zonas, cnaes, o) => L.decidir(Object.assign({ automatica: true, lotes: 1, lote: { id: 9, area_m2: 300 }, zonas, atividades: cnaes.map((c, i) => ({ cnae: c, principal: i === 0 })) }, o || {}));

test('decisão: deferido só quando todas as atividades são permitidas; as condições viram orientações', () => {
  const a = dec([ZA(300)], ['4721102']);
  assert.strictEqual(a.status, 'deferido'); assert.strictEqual(a.motivo, 'Atividade(s) 4721-1/02 permitida(s) na zona ZA, conforme a tabela de atividades cadastrada pelo município.'); assert.strictEqual(a.orientacoes, null);
  assert.deepStrictEqual(a.analise.zonas, [{ sigla: 'ZA', nome: 'Zona A', area_m2: 300, pct: 100, base_legal: 'Lei fictícia nº 1' }]); assert.strictEqual(a.analise.sugestao, 'deferido'); assert.deepStrictEqual(a.analise.avisos, []);
  assert.deepStrictEqual(a.analise.atividades, [{ cnae: '4721102', cnae_formatado: '4721-1/02', principal: true, zonas: [{ sigla: 'ZA', situacao: 'permitido', condicao: null, regra_cnae: '47' }] }]);
  const b = dec([ZA(300)], ['5611201', '4721102']);
  assert.strictEqual(b.status, 'deferido'); assert.strictEqual(b.orientacoes, '5611-2/01 (ZA): até as 22 h'); assert.ok(/5611-2\/01, 4721-1\/02 permitida/.test(b.motivo));
  assert.strictEqual(dec([ZA(300, null)], ['4721102']).status, 'deferido', 'deferir não depende da base legal');
});

test('decisão: indeferido quando há atividade proibida e a zona tem a base legal; sem a base legal, em análise', () => {
  const a = dec([ZA(300)], ['4721102', '4711302']);
  assert.strictEqual(a.status, 'indeferido'); assert.strictEqual(a.motivo, 'Atividade(s) 4711-3/02 proibida(s) na zona ZA (Zona A). Base legal: Lei fictícia nº 1.'); assert.strictEqual(a.orientacoes, null);
  assert.strictEqual(dec([ZA(300)], ['4711302', '4711301']).status, 'indeferido', 'proibida vence a permissível');
  for (const base of [null, '']) {
    const b = dec([ZA(300, base)], ['4711302']);
    assert.strictEqual(b.status, 'em_analise'); assert.strictEqual(b.motivo, 'A consulta precisa de análise: atividade(s) 4711-3/02 proibida(s) na zona ZA, mas a zona não tem a base legal cadastrada para o indeferimento automático.');
    assert.deepStrictEqual(b.analise.avisos, [b.motivo]); assert.strictEqual(b.analise.sugestao, 'em_analise');
  }
  assert.strictEqual(dec([ZB(300, 'Lei 2')], ['4711302']).motivo, 'Atividade(s) 4711-3/02 proibida(s) na zona ZB. Base legal: Lei 2.', 'zona sem nome');
});

test('decisão: permissível e não prevista vão para análise, com a razão', () => {
  assert.strictEqual(dec([ZA(300)], ['4711301']).motivo, 'A consulta precisa de análise: atividade(s) 4711-3/01 permissível(is) na zona ZA (estudo de vizinhança).');
  assert.strictEqual(dec([ZA(300)], ['6201501']).motivo, 'A consulta precisa de análise: atividade(s) 6201-5/01 não prevista(s) na tabela de atividades da zona ZA.');
  const m = dec([ZA(300, null)], ['4711302', '4711301', '6201501', '4721102']);
  assert.strictEqual(m.status, 'em_analise');
  assert.strictEqual(m.motivo, 'A consulta precisa de análise: atividade(s) 4711-3/02 proibida(s) na zona ZA, mas a zona não tem a base legal cadastrada para o indeferimento automático; atividade(s) 4711-3/01 permissível(is) na zona ZA (estudo de vizinhança); atividade(s) 6201-5/01 não prevista(s) na tabela de atividades da zona ZA.');
  assert.deepStrictEqual(m.analise.atividades.map(a => a.zonas[0].situacao), ['proibido', 'permissivel', 'nao_previsto', 'permitido']);
  const semCond = dec([{ sigla: 'ZC', area_m2: 300, base_legal: null, tabela: [{ cnae: '47', situacao: 'permissivel' }] }], ['4721102']);
  assert.strictEqual(semCond.motivo, 'A consulta precisa de análise: atividade(s) 4721-1/02 permissível(is) na zona ZC.');
  assert.strictEqual(dec([{ sigla: 'ZD', area_m2: 300, base_legal: 'x', tabela: [] }], ['4721102']).status, 'em_analise', 'zona sem tabela');
});

test('decisão: imóvel não localizado, repetido, sem zona, fora das zonas e resposta automática desligada', () => {
  const n = dec([], ['4721102'], { lote: null, lotes: 0 });
  assert.strictEqual(n.status, 'em_analise'); assert.strictEqual(n.motivo, 'O imóvel informado não foi localizado no cadastro do município: a consulta precisa de análise.'); assert.deepStrictEqual(n.analise.zonas, []); assert.deepStrictEqual(n.analise.atividades, []);
  assert.strictEqual(dec([], ['4721102'], { lote: null, lotes: 2 }).motivo, 'Há mais de um lote no cadastro com a inscrição informada: a consulta precisa de análise.');
  assert.strictEqual(dec([], ['4721102'], { lote: null, lotes: 1 }).motivo, n.motivo);
  assert.strictEqual(dec([], ['4721102']).motivo, 'O lote não está em nenhuma zona cadastrada: a consulta precisa de análise.');
  assert.strictEqual(dec(undefined, ['4721102']).status, 'em_analise');
  const f = dec([ZA(200)], ['4721102']);
  assert.strictEqual(f.status, 'em_analise'); assert.strictEqual(f.motivo, 'Parte do lote (100 m²) está fora das zonas cadastradas: a consulta precisa de análise.'); assert.strictEqual(f.analise.zonas[0].pct, 66.7);
  assert.strictEqual(dec([ZA(297.25)], ['4721102']).motivo, 'Parte do lote (2,75 m²) está fora das zonas cadastradas: a consulta precisa de análise.');
  const d = dec([ZA(300)], ['4711302'], { automatica: false });
  assert.strictEqual(d.status, 'em_analise'); assert.strictEqual(d.motivo, 'A resposta automática está desligada neste município: a consulta precisa de análise.');
  assert.strictEqual(d.analise.atividades[0].zonas[0].situacao, 'proibido', 'a análise é guardada mesmo com a resposta desligada');
  assert.strictEqual(dec([], ['4721102'], { lote: null, lotes: 0, automatica: false }).motivo, n.motivo, 'sem lote, a razão é o lote');
});

test('decisão: tolerância de desenho de 0,5 m² ou 0,5% do lote, o que for maior', () => {
  assert.strictEqual(L.folga(300), 1.5); assert.strictEqual(L.folga(100), 0.5); assert.strictEqual(L.folga(40), 0.5); assert.strictEqual(L.folga(1000), 5); assert.strictEqual(L.folga(0), 0.5);
  // lote de 300 m² (folga 1,5 m²): 1,5 m² fora não conta; 1,51 m² conta
  assert.strictEqual(dec([ZA(298.5)], ['4721102']).status, 'deferido'); assert.strictEqual(dec([ZA(298.49)], ['4721102']).status, 'em_analise');
  // zona vizinha: até a folga não conta (e é avisada); acima, conta
  const a = dec([ZA(298.5), ZB(1.5, 'Lei 2')], ['4711302']);
  assert.strictEqual(a.status, 'indeferido'); assert.deepStrictEqual(a.analise.zonas.map(z => z.sigla), ['ZA']);
  assert.deepStrictEqual(a.analise.avisos, ['Desconsiderada a sobreposição de 1,5 m² com a zona ZB (tolerância de desenho: 0,5 m² ou 0,5% da área do lote, o que for maior).']);
  assert.deepStrictEqual(dec([ZA(298.4), ZB(1.6, 'Lei 2')], ['4711302']).analise.zonas.map(z => z.sigla), ['ZA', 'ZB']);
  assert.deepStrictEqual(dec([ZA(299.995), ZB(0.005)], ['4721102']).analise.avisos, [], 'abaixo de 0,01 m² nem é avisada');
  // lote pequeno (40 m², folga 0,5 m²)
  assert.strictEqual(dec([ZA(39.5)], ['4721102'], { lote: { id: 1, area_m2: 40 } }).status, 'deferido'); assert.strictEqual(dec([ZA(39.4)], ['4721102'], { lote: { id: 1, area_m2: 40 } }).status, 'em_analise');
  assert.deepStrictEqual(dec([ZB(1.6), ZA(298.4)], ['4721102']).analise.zonas.map(z => z.sigla), ['ZA', 'ZB'], 'a zona maior vem primeiro');
});

test('decisão: lote em mais de uma zona só tem resposta automática quando todas levam ao mesmo resultado', () => {
  const d = dec([ZA(200), ZB(100)], ['4721102']);
  assert.strictEqual(d.status, 'deferido'); assert.ok(/na zona ZA, ZB,/.test(d.motivo)); assert.deepStrictEqual(d.analise.zonas.map(z => z.pct), [66.7, 33.3]);
  const i = dec([ZA(200), ZB(100, 'Lei 2')], ['4711302']);
  assert.strictEqual(i.status, 'indeferido'); assert.strictEqual(i.motivo, 'Atividade(s) 4711-3/02 proibida(s) na zona ZA (Zona A). Base legal: Lei fictícia nº 1. Atividade(s) 4711-3/02 proibida(s) na zona ZB. Base legal: Lei 2.');
  const x = dec([ZA(200), ZB(100)], ['4711302']);          // ZA indefere, ZB (sem base legal) pede análise
  assert.strictEqual(x.status, 'em_analise'); assert.strictEqual(x.motivo, 'O lote está em mais de uma zona (ZA, ZB) e a tabela de atividades não leva ao mesmo resultado em todas: a lei municipal define qual regra vale, e a consulta precisa de análise.');
  assert.strictEqual(dec([ZA(200), ZB(100)], ['5611201']).status, 'em_analise', 'permitida numa e não prevista na outra');
  assert.strictEqual(dec([ZA(200), ZB(100, 'Lei 2')], ['4711301']).status, 'em_analise', 'permissível numa e permitida na outra');
  const y = dec([ZA(200, null), ZB(100)], ['4711302']);    // as duas pedem análise: diz o porquê em cada uma
  assert.strictEqual(y.status, 'em_analise'); assert.ok(/zona ZA, mas a zona não tem a base legal.*; atividade\(s\) 4711-3\/02 proibida\(s\) na zona ZB, mas/.test(y.motivo));
  assert.deepStrictEqual(y.analise.atividades[0].zonas.map(z => z.sigla + ':' + z.situacao), ['ZA:proibido', 'ZB:proibido']);
  const o = dec([ZA(200), ZB(100)], ['5611201', '4721102']);
  assert.deepStrictEqual(o.analise.atividades.map(a => a.zonas.map(z => z.situacao)), [['permitido', 'nao_previsto'], ['permitido', 'permitido']]);
});

test('decisão do analista e motivo', () => {
  assert.deepStrictEqual(L.conferirDecisao({ decisao: 'deferir' }), { status: 'deferido', motivo: null, orientacoes: null });
  assert.deepStrictEqual(L.conferirDecisao({ decisao: 'deferir', motivo: ' ok ', orientacoes: '  manter   o alvará ' }), { status: 'deferido', motivo: 'ok', orientacoes: 'manter o alvará' });
  assert.deepStrictEqual(L.conferirDecisao({ decisao: 'indeferir', motivo: '  uso   não admitido ' }), { status: 'indeferido', motivo: 'uso não admitido', orientacoes: null });
  assert.strictEqual(L.conferirDecisao({ decisao: 'indeferir', motivo: 'abcde' }).motivo, 'abcde'); assert.strictEqual(L.conferirDecisao({ decisao: 'indeferir', motivo: 'x'.repeat(3000) }).motivo.length, 2000);
  for (const b of [null, {}, { decisao: 'aprovar' }, { decisao: 'DEFERIR' }, [], 'deferir']) assert.throws(() => L.conferirDecisao(b), /informe a decisão: deferir ou indeferir/);
  for (const m of [undefined, null, '', '    ', 'abcd', ' a b ']) assert.throws(() => L.conferirDecisao({ decisao: 'indeferir', motivo: m }), e => e.status === 400 && /motivo do indeferimento \(ao menos 5 caracteres\)/.test(e.message));
  assert.strictEqual(L.conferirMotivo('  reabrir   por  erro ', 'da reabertura'), 'reabrir por erro'); assert.strictEqual(L.conferirMotivo('x'.repeat(1500), 'da reabertura').length, 1000);
  for (const m of [undefined, '', 'abcd']) assert.throws(() => L.conferirMotivo(m, 'da reabertura'), /informe o motivo da reabertura \(ao menos 5 caracteres\)/);
});

test('chave de integração: formato, resumo e comparação', () => {
  const k = L.novaChave(), k2 = L.novaChave();
  assert.ok(/^sgaloc_[A-Za-z0-9_-]{43}$/.test(k)); assert.notStrictEqual(k, k2); assert.strictEqual(L.PREFIXO, 'sgaloc_');
  assert.strictEqual(L.resumoChave(k), crypto.createHash('sha256').update(k).digest('hex'));
  assert.strictEqual(L.chaveConfere(k, L.resumoChave(k)), true); assert.strictEqual(L.chaveConfere(k2, L.resumoChave(k)), false);
  for (const ruim of [null, undefined, '', 'sgaloc_', k.slice(0, -1), k + 'A', k.replace('sgaloc_', 'sgaLOC_'), k.slice(7), 'sgaloc_' + '!'.repeat(43), 12345]) assert.strictEqual(L.chaveConfere(ruim, L.resumoChave(String(ruim))), false, String(ruim));
  for (const h of [null, '', 'abc', L.resumoChave(k).toUpperCase(), L.resumoChave(k).slice(1), L.resumoChave(k) + '0']) assert.strictEqual(L.chaveConfere(k, h), false, String(h));
  const req = h => ({ headers: h });
  assert.strictEqual(L.chaveDaRequisicao(req({ 'x-sga-chave': ' ' + k + ' ' })), k); assert.strictEqual(L.chaveDaRequisicao(req({ authorization: 'Bearer ' + k })), k); assert.strictEqual(L.chaveDaRequisicao(req({ authorization: 'bearer   ' + k })), k);
  assert.strictEqual(L.chaveDaRequisicao(req({ authorization: 'Bearer eyJhbGciOi.sessao.do-sga' })), null, 'token de sessão não é chave');
  assert.strictEqual(L.chaveDaRequisicao(req({ authorization: 'Basic ' + k })), null); assert.strictEqual(L.chaveDaRequisicao(req({})), null); assert.strictEqual(L.chaveDaRequisicao({}), null);
  assert.strictEqual(L.chaveDaRequisicao(req({ 'x-sga-chave': '  ', authorization: 'Bearer ' + k })), k); assert.strictEqual(L.chaveDaRequisicao(req({ 'x-sga-chave': 'a', authorization: 'Bearer ' + k })), 'a', 'o cabeçalho próprio vem primeiro');
  assert.strictEqual(L.soChave(' 01.02-003/0004 000-x '), '01020030004000X'); assert.strictEqual(L.soChave(null), ''); assert.strictEqual(L.soChave('á.-/'), ''); assert.strictEqual(L.soChave('9'.repeat(80)).length, 60);
});

test('a chave de integração nunca é tratada como sessão do SGA', () => {
  const { tokenDe } = require('../auth');
  assert.strictEqual(tokenDe({ headers: { authorization: 'Bearer ' + L.novaChave() } }), null);
  assert.strictEqual(tokenDe({ headers: { authorization: 'Bearer   sgaloc_qualquer' } }), null);
  assert.strictEqual(tokenDe({ headers: { authorization: 'Bearer eyJ.abc.def' } }), 'eyJ.abc.def'); assert.strictEqual(tokenDe({ headers: {} }), null);
});

test('o que cada um vê: CPF só para quem vê dados pessoais; CNPJ para todos; nada pessoal na resposta ao integrador', () => {
  assert.deepStrictEqual(L.documentoVisivel('52998224725', false), { documento: null, restrito: true }); assert.deepStrictEqual(L.documentoVisivel('52998224725', true), { documento: '529.982.247-25', restrito: false });
  assert.deepStrictEqual(L.documentoVisivel('11222333000181', false), { documento: '11.222.333/0001-81', restrito: false }); assert.deepStrictEqual(L.documentoVisivel('11222333000181', true), { documento: '11.222.333/0001-81', restrito: false });
  assert.deepStrictEqual(L.documentoVisivel(null, false), { documento: null, restrito: false }); assert.deepStrictEqual(L.documentoVisivel('', true), { documento: null, restrito: false });
  const d = L.decidir({ automatica: true, lotes: 1, lote: { id: 9, area_m2: 300 }, zonas: [ZA(300)], atividades: [{ cnae: '5611201', principal: true }] });
  const linha = { protocolo: 'P1', status: d.status, automatica: true, motivo: d.motivo, orientacoes: d.orientacoes, recebida_em: 'R', decidida_em: 'D', lote_id: '9', analise: d.analise,
    solicitante_nome: 'Maria', solicitante_documento: '52998224725', solicitante_email: 'm@x.y', solicitante_telefone: '99', nome_empresarial: 'Padaria', endereco: { logradouro: 'Rua A' }, observacao: 'obs' };
  assert.deepStrictEqual(L.respostaIntegrador(linha), { protocolo: 'P1', status: 'deferido', status_texto: 'Deferido', automatica: true, motivo: d.motivo, orientacoes: '5611-2/01 (ZA): até as 22 h', recebida_em: 'R', decidida_em: 'D',
    imovel: { localizado: true, lote_id: 9, zonas: [{ sigla: 'ZA', nome: 'Zona A', pct: 100, base_legal: 'Lei fictícia nº 1' }] },
    atividades: [{ cnae: '5611-2/01', principal: true, zonas: [{ sigla: 'ZA', situacao: 'permitido', condicao: 'até as 22 h', regra_cnae: '5611-2/01' }] }] });
  assert.deepStrictEqual(L.respostaIntegrador({ protocolo: 'P2', status: 'em_analise', automatica: false, recebida_em: 'R', lote_id: null, analise: null }),
    { protocolo: 'P2', status: 'em_analise', status_texto: 'Em análise', automatica: false, motivo: null, orientacoes: null, recebida_em: 'R', decidida_em: null, imovel: { localizado: false, lote_id: null, zonas: [] }, atividades: [] });
  assert.deepStrictEqual(L.STATUS, { em_analise: 'Em análise', deferido: 'Deferido', indeferido: 'Indeferido' }); assert.deepStrictEqual(L.ORIGENS, ['redesim', 'manual']);
});

test('migração: os limites do banco são os mesmos das regras', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'migracoes', '2026-12-22_consultas_locacionais.sql'), 'utf8');
  assert.ok(new RegExp("status in \\(" + Object.keys(L.STATUS).map(s => "'" + s + "'").join(', ') + "\\)").test(sql)); assert.ok(new RegExp("origem in \\(" + L.ORIGENS.map(s => "'" + s + "'").join(', ') + "\\)").test(sql));
  assert.ok(/char_length\(protocolo\) between 1 and 60/.test(sql)); assert.ok(/chave_hash ~ '\^\[0-9a-f\]\{64\}\$'/.test(sql)); assert.ok(/unique \(cod_ibge, protocolo\)/.test(sql));
  assert.ok(/\(status = 'em_analise'\) = \(decidida_em is null\)/.test(sql)); assert.ok(/references public\.loc_consultas \(id\) on delete cascade/.test(sql));
  for (const t of ['loc_integracao', 'loc_consultas', 'loc_eventos']) { assert.ok(new RegExp('alter table public\\.' + t + ' enable row level security').test(sql), t); assert.ok(new RegExp('revoke all on table public\\.' + t + ' from anon, authenticated').test(sql), t); }
  assert.ok(!/\b(drop|delete from|truncate|update|alter table public\.(?!loc_))\b/i.test(sql.replace(/--.*$/gm, '').replace(/on delete cascade/g, '')), 'só cria');
  for (const t of ['recebida', 'resposta_automatica', 'deferida', 'indeferida', 'reaberta', 'lote_vinculado']) assert.ok(sql.includes("'" + t + "'"), t);
});

/* ── rotas ─────────────────────────────────────────────────────────────── */
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
const CHAVE = L.novaChave();
const consultas = []; let temTabela = true, projeto = null, cfg = { ativa: true, resposta_automatica: true, chave_hash: L.resumoChave(CHAVE) }, tecnico = false;
const LINHA = { id: '7', protocolo: 'P-7', origem: 'redesim', tipo: null, recebida_em: '2026-12-22T09:00:00Z', solicitante_nome: 'Maria da Silva', solicitante_documento: '52998224725', solicitante_email: 'm@x.y', solicitante_telefone: '99',
  nome_empresarial: 'Padaria', inscricao_imobiliaria: '1.2.3', cadastro_imobiliario: null, endereco: {}, atividades: [{ cnae: '4721102', principal: true }], area_m2: null, observacao: null, lote_id: '9', status: 'em_analise', automatica: false,
  motivo: 'precisa de análise', orientacoes: null, analise: {}, decidida_em: null, decidida_por_email: null, registrada_por_email: null, lon: -51.3, lat: -29.2 };
const dbPath = path.join(__dirname, '..', 'db.js');
const responder = async (sql, params) => {
  const s = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT status, acesso FROM public\.cfg_projeto WHERE cod_ibge = \$1$/.test(s)) return { rows: projeto ? [projeto] : [] };
  if (/FROM seg_usuario_perfis u JOIN seg_perfis p/.test(s)) {
    const e = String(params[1]);
    if (e === 've@prefeitura.rs') return { rows: [{ id: 3, nome: 'Vê', permissoes: { locacionais: true }, ligacao: 1, usuario_id: 'u3' }] };
    if (e === 'decide@prefeitura.rs') return { rows: [{ id: 4, nome: 'Decide', permissoes: { locacionais_decidir: true }, ligacao: 2, usuario_id: 'u4' }] };
    return { rows: [] };
  }
  if (/FROM cad_permissoes/.test(s)) return { rows: tecnico ? [{ id: 1, usuario_id: 'u3' }] : [] };
  if (/^INSERT INTO cad_acessos_pessoais/.test(s)) { consultas.push({ sql: s, params }); return { rows: [] }; }
  consultas.push({ sql: s, params });
  if (!temTabela) { const e = new Error('relation "loc_consultas" does not exist'); e.code = '42P01'; throw e; }
  if (/^SELECT ativa, resposta_automatica, chave_hash FROM loc_integracao/.test(s)) return { rows: cfg ? [cfg] : [] };
  if (/FROM loc_consultas WHERE cod_ibge = \$1 AND (id|protocolo) = \$2/.test(s)) return { rows: params[1] === 7 || params[1] === 'P-7' ? [LINHA] : [] };
  if (/^SELECT count\(\*\)::int AS n FROM loc_consultas/.test(s)) return { rows: [{ n: 1 }] };
  if (/^SELECT status, count/.test(s)) return { rows: [{ status: 'em_analise', n: 1 }] };
  if (/^SELECT id, protocolo, origem/.test(s)) return { rows: [LINHA] };
  if (/^SELECT id, protocolo, recebida_em, status, lote_id/.test(s)) return { rows: [LINHA] };
  return { rows: [] };
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: responder } };
const USUARIOS = { 'tok-comum': { id: 'u1', email: 'operador@prefeitura.rs', app_metadata: {} }, 'tok-admin': { id: 'u2', email: 'jean@jm.eng', app_metadata: { role: 'admin' } },
  'tok-ve': { id: 'u3', email: 've@prefeitura.rs', app_metadata: {} }, 'tok-decide': { id: 'u4', email: 'decide@prefeitura.rs', app_metadata: {} } };
const fetchReal = global.fetch; const idasAoLogin = [];
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, opts);
  const t = ((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', ''); idasAoLogin.push(t);
  const u = USUARIOS[t];
  return new Response(JSON.stringify(u || { msg: 'invalid' }), { status: u ? 200 : 401 });
};
const express = require('express');
const auditoria = require('../auditoria');
const app = express(); app.use(auditoria.middleware); app.use(express.json()); app.use('/api/redesim', require('../routes/locacional'));
const R = require('../routes/locacional');
let server, raiz, nIp = 0;
test.before(() => new Promise(ok => { server = app.listen(0, () => { raiz = 'http://127.0.0.1:' + server.address().port + '/api/redesim/'; ok(); }); }));
test.after(() => server.close());
async function chamar(metodo, caminho, o) {
  o = o || {};
  const h = { 'X-Forwarded-For': o.ip || ('10.9.' + (++nIp >> 8) + '.' + (nIp & 255)) };
  if (o.token) h.Authorization = 'Bearer ' + o.token; if (o.chave) h['X-SGA-Chave'] = o.chave; if (o.bearer) h.Authorization = 'Bearer ' + o.bearer; if (o.corpo) h['Content-Type'] = 'application/json';
  const r = await fetchReal(raiz + (o.ibge || '4307906') + caminho, { method: metodo, headers: h, body: o.corpo ? JSON.stringify(o.corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) {}
  return { status: r.status, corpo: j, texto: t, cache: r.headers.get('cache-control') };
}
const INT = [['POST', '/consultas', BOA], ['GET', '/consulta/P-7'], ['GET', '/imovel?inscricao=1.2.3']];

test('rotas do integrador: sem chave ou com chave errada 401; a chave não vai ao serviço de login', async () => {
  consultas.length = 0; idasAoLogin.length = 0;
  for (const [m, c, b] of INT) {
    assert.deepStrictEqual((await chamar(m, c, { corpo: b })).corpo, { erro: 'chave de integração inválida' });
    assert.strictEqual((await chamar(m, c, { corpo: b, chave: L.novaChave() })).status, 401); assert.strictEqual((await chamar(m, c, { corpo: b, chave: 'qualquer' })).status, 401);
    assert.strictEqual((await chamar(m, c, { corpo: b, token: 'tok-admin' })).status, 401, 'sessão do SGA não é chave');
    assert.strictEqual((await chamar(m, c, { corpo: b, bearer: L.novaChave() })).status, 401);
  }
  assert.ok(consultas.every(q => /FROM loc_integracao/.test(q.sql)), 'com chave errada só a configuração é lida');
  assert.ok(!idasAoLogin.some(t => t.startsWith('sgaloc_')), 'chave de integração enviada em Authorization não é repassada ao login');
  const ok = await chamar('GET', '/consulta/P-7', { chave: CHAVE }); assert.strictEqual(ok.status, 200); assert.strictEqual(ok.cache, 'no-store'); assert.strictEqual(ok.corpo.protocolo, 'P-7');
  assert.ok(!/Maria|52998224725|m@x\.y|Padaria/.test(ok.texto), 'nada pessoal para o integrador');
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { bearer: CHAVE })).status, 200, 'Authorization: Bearer sgaloc_… também vale');
  assert.strictEqual((await chamar('GET', '/consulta/P-8', { chave: CHAVE })).status, 404); assert.strictEqual((await chamar('GET', '/consulta/tem%20espaco', { chave: CHAVE })).status, 400);
  assert.strictEqual((await chamar('GET', '/imovel', { chave: CHAVE })).status, 400); assert.strictEqual((await chamar('GET', '/imovel?inscricao=.-', { chave: CHAVE })).status, 400);
  assert.strictEqual((await chamar('GET', '/imovel?inscricao=999', { chave: CHAVE })).status, 404);
  assert.strictEqual((await chamar('POST', '/consultas', { chave: CHAVE, corpo: { protocolo: 'x y' } })).status, 400);
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ibge: '43079' })).status, 400);
});

test('rotas do integrador: recebimento desligado, sem chave cadastrada, projeto inativo e ambiente sem a tabela', async () => {
  const PJ = require('../projeto');
  try {
    cfg = { ativa: false, resposta_automatica: true, chave_hash: L.resumoChave(CHAVE) };
    assert.deepStrictEqual(await chamar('GET', '/consulta/P-7', { chave: CHAVE }).then(r => [r.status, r.corpo.erro]), [403, 'o recebimento de consultas está desligado neste município']);
    assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: L.novaChave() })).status, 401, 'chave errada segue 401 mesmo desligado');
    cfg = { ativa: true, resposta_automatica: true, chave_hash: null }; assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE })).status, 401);
    cfg = null; assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE })).status, 401);
    cfg = { ativa: true, resposta_automatica: true, chave_hash: L.resumoChave(CHAVE) };
    projeto = { status: 'inativo', acesso: 'aberto' }; PJ.esquecer(); assert.deepStrictEqual(await chamar('GET', '/consulta/P-7', { chave: CHAVE }).then(r => [r.status, r.corpo.erro]), [403, 'o projeto deste município está inativo']);
    projeto = { status: 'ativo', acesso: 'restrito' }; PJ.esquecer(); assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE })).status, 200, 'projeto restrito não fecha o integrador');
    projeto = null; PJ.esquecer(); temTabela = false;
    for (const [m, c, b] of INT) { const r = await chamar(m, c, { corpo: b, chave: CHAVE }); assert.strictEqual(r.status, 503); assert.strictEqual(r.corpo.habilitado, false); }
    for (const c of ['/painel/consultas', '/painel/consulta/7', '/painel/mapa', '/painel/integracao']) assert.strictEqual((await chamar('GET', c, { token: 'tok-admin' })).status, 503, c);
  } finally { temTabela = true; projeto = null; PJ.esquecer(); cfg = { ativa: true, resposta_automatica: true, chave_hash: L.resumoChave(CHAVE) }; }
});

test('rotas do integrador: 20 chaves erradas por endereço em uma hora; depois, 429 até para a chave certa', async () => {
  R._t.tentativas.clear(); const ip = '10.77.0.1';
  for (let i = 0; i < R._t.MAX_ERROS; i++) assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: L.novaChave(), ip })).status, 401, 'tentativa ' + (i + 1));
  assert.strictEqual(R._t.MAX_ERROS, 20);
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: L.novaChave(), ip })).status, 429); assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ip })).status, 429);
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ip: '10.77.0.2' })).status, 200, 'outro endereço');
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ip: '10.77.0.2, ' + ip })).status, 200, 'vale o primeiro endereço da cadeia');
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ip: ip + ', 10.77.0.2' })).status, 429);
  R._t.tentativas.set(ip, R._t.tentativas.get(ip).map(t => t - 3600e3 - 1));       // passada uma hora, volta a atender
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ip })).status, 200);
  for (let i = 0; i < 19; i++) await chamar('GET', '/consulta/P-7', { chave: 'x', ip: '10.77.0.3' });
  assert.strictEqual((await chamar('GET', '/consulta/P-7', { chave: CHAVE, ip: '10.77.0.3' })).status, 200, '19 erros ainda não bloqueiam; o acerto não conta como erro');
  assert.strictEqual(R._t.tentativas.get('10.77.0.3').length, 19);
  R._t.tentativas.clear();
});

test('painel: login e permissões', async () => {
  const GETS = ['/painel/consultas', '/painel/consulta/7', '/painel/mapa'];
  for (const c of GETS.concat(['/painel/integracao'])) { assert.strictEqual((await chamar('GET', c)).status, 401, c); assert.strictEqual((await chamar('GET', c, { token: 'tok-falso' })).status, 401); assert.strictEqual((await chamar('GET', c, { chave: CHAVE })).status, 401, 'a chave de integração não abre o painel'); }
  for (const c of GETS) { const r = await chamar('GET', c, { token: 'tok-comum' }); assert.strictEqual(r.status, 403, c); assert.ok(/não permite: ver as consultas locacionais/.test(r.corpo.erro));
    for (const t of ['tok-ve', 'tok-decide', 'tok-admin']) assert.strictEqual((await chamar('GET', c, { token: t })).status, 200, c + ' ' + t); }
  const ESCRITAS = [['POST', '/painel/consultas', BOA], ['POST', '/painel/consulta/7/decisao', { decisao: 'deferir' }], ['PUT', '/painel/consulta/7/lote', { lote_id: 5 }]];
  for (const [m, c, b] of ESCRITAS) { assert.strictEqual((await chamar(m, c, { corpo: b })).status, 401);
    for (const t of ['tok-comum', 'tok-ve']) { const r = await chamar(m, c, { corpo: b, token: t }); assert.strictEqual(r.status, 403, c + ' ' + t); assert.ok(/deferir ou indeferir as consultas locacionais/.test(r.corpo.erro)); } }
  const ADM = [['GET', '/painel/integracao'], ['PUT', '/painel/integracao', { ativa: true, resposta_automatica: true }], ['POST', '/painel/integracao/chave'], ['DELETE', '/painel/integracao/chave'], ['POST', '/painel/consulta/7/reabrir', { motivo: 'motivo qualquer' }]];
  for (const [m, c, b] of ADM) { assert.strictEqual((await chamar(m, c, { corpo: b })).status, 401);
    for (const t of ['tok-comum', 'tok-ve', 'tok-decide']) { const r = await chamar(m, c, { corpo: b, token: t }); assert.strictEqual(r.status, 403, c + ' ' + t); assert.ok(/só o administrador/.test(r.corpo.erro)); } }
  for (const c of ['/painel/consulta/abc', '/painel/consulta/0', '/painel/consulta/1.5']) assert.strictEqual((await chamar('GET', c, { token: 'tok-admin' })).status, 400, c);
  assert.strictEqual((await chamar('GET', '/painel/consulta/8', { token: 'tok-admin' })).status, 404); assert.strictEqual((await chamar('GET', '/painel/consultas', { token: 'tok-admin', ibge: 'abc' })).status, 400);
});

test('painel: dado pessoal só com registro do acesso; sem o registro, o dado não é entregue', async () => {
  consultas.length = 0;
  const a = await chamar('GET', '/painel/consulta/7', { token: 'tok-admin' });
  assert.deepStrictEqual(a.corpo.consulta.solicitante, { nome: 'Maria da Silva', documento: '529.982.247-25', documento_restrito: false, email: 'm@x.y', telefone: '99' });
  const reg = consultas.filter(q => /INSERT INTO cad_acessos_pessoais/.test(q.sql));
  assert.strictEqual(reg.length, 1); assert.deepStrictEqual(reg[0].params.slice(0, 1).concat(reg[0].params.slice(2)), [4307906, 'jean@jm.eng', 'consulta locacional: dados do solicitante', 'consulta 7']);
  assert.ok(!reg[0].params.some(p => /52998224725|Maria/.test(String(p))), 'o registro não guarda o dado');
  consultas.length = 0;
  const v = await chamar('GET', '/painel/consulta/7', { token: 'tok-ve' });
  assert.deepStrictEqual(v.corpo.consulta.solicitante, { nome: 'Maria da Silva', documento: null, documento_restrito: true, contato_restrito: true }); assert.ok(!/52998224725|529\.982|m@x\.y/.test(v.texto));
  assert.strictEqual(consultas.filter(q => /cad_acessos_pessoais/.test(q.sql)).length, 0);
  tecnico = true;
  try { const t = await chamar('GET', '/painel/consulta/7', { token: 'tok-ve' }); assert.strictEqual(t.corpo.consulta.solicitante.documento, '529.982.247-25', 'técnico responsável indicado vê'); } finally { tecnico = false; }
  const lista = await chamar('GET', '/painel/consultas', { token: 'tok-ve' }); assert.deepStrictEqual(lista.corpo.consultas[0].solicitante, { nome: 'Maria da Silva', documento: null, documento_restrito: true }); assert.strictEqual(lista.corpo.pessoais, false);
  assert.strictEqual(lista.cache, 'no-store'); assert.strictEqual(lista.corpo.decidir, false); assert.strictEqual((await chamar('GET', '/painel/consultas', { token: 'tok-decide' })).corpo.decidir, true);
  const mapa = await chamar('GET', '/painel/mapa', { token: 'tok-ve' }); assert.ok(!/Maria|52998224725|Padaria|m@x\.y/.test(mapa.texto)); assert.deepStrictEqual(Object.keys(mapa.corpo.features[0].properties).sort(), ['id', 'lote_id', 'protocolo', 'recebida_em', 'status', 'status_texto']);
  // o registro falha: o dado pessoal não sai
  const orig = require.cache[dbPath].exports.query;
  require.cache[dbPath].exports.query = async (sql, params) => { if (/INSERT INTO cad_acessos_pessoais/.test(sql)) throw new Error('sem registro'); return orig(sql, params); };
  const errOrig = console.error; console.error = () => {};
  try { const s = await chamar('GET', '/painel/consulta/7', { token: 'tok-admin' }); assert.strictEqual(s.status, 200); assert.deepStrictEqual(s.corpo.consulta.solicitante, { nome: 'Maria da Silva', documento: null, documento_restrito: true, contato_restrito: true }); }
  finally { require.cache[dbPath].exports.query = orig; console.error = errOrig; }
});

test('painel: filtros, mapa e integração malformados são recusados antes do banco', async () => {
  for (const q of ['de=10/12/2026', 'ate=2026-13-45', 'de=2026-12-11&ate=2026-12-10', 'status=aberto', 'status=deferido,x']) assert.strictEqual((await chamar('GET', '/painel/consultas?' + q, { token: 'tok-ve' })).status, 400, q);
  for (const q of ['de=2026-12-10&ate=2026-12-10', 'status=deferido,indeferido', 'protocolo=%25&solicitante=%25', 'pagina=abc', 'pagina=-3']) assert.strictEqual((await chamar('GET', '/painel/consultas?' + q, { token: 'tok-ve' })).status, 200, q);
  for (const b of ['1,2,3', 'a,b,c,d', '-51,-29,-52,-28', '-51,-29,-50,-30', '-181,-29,-50,-28', '-51,-91,-50,-28', '-51,-29,181,-28', '-51,-29,-50,91']) assert.strictEqual((await chamar('GET', '/painel/mapa?bbox=' + b, { token: 'tok-ve' })).status, 400, b);
  assert.strictEqual((await chamar('GET', '/painel/mapa?bbox=-51.5,-29.3,-51.2,-29.1&status=em_analise', { token: 'tok-ve' })).status, 200); assert.strictEqual((await chamar('GET', '/painel/mapa?status=zz', { token: 'tok-ve' })).status, 400);
  for (const b of [{}, { ativa: 'sim', resposta_automatica: true }, { ativa: true }, { ativa: 1, resposta_automatica: 0 }]) assert.strictEqual((await chamar('PUT', '/painel/integracao', { token: 'tok-admin', corpo: b })).status, 400);
  consultas.length = 0;
  const k = await chamar('POST', '/painel/integracao/chave', { token: 'tok-admin' });
  const ins = consultas.find(q => /^INSERT INTO loc_integracao/.test(q.sql));
  assert.ok(ins && ins.params[1] === L.resumoChave(k.corpo.chave) && ins.params[2] === k.corpo.chave.slice(-4), 'no banco vão o resumo e os 4 últimos caracteres');
  assert.ok(!consultas.some(q => q.params && q.params.includes(k.corpo.chave)), 'a chave em si não vai ao banco'); assert.strictEqual(k.cache, 'no-store');
  for (const [m, c, b] of [['POST', '/painel/consulta/7/decisao', { decisao: 'indeferir' }], ['POST', '/painel/consulta/7/decisao', {}], ['PUT', '/painel/consulta/7/lote', {}], ['PUT', '/painel/consulta/7/lote', { lote_id: 'x' }], ['POST', '/painel/consultas', { protocolo: 'P' }]])
    assert.strictEqual((await chamar(m, c, { token: 'tok-decide', corpo: b })).status, 400, c + JSON.stringify(b));
  for (const b of [{}, { motivo: 'abc' }]) assert.strictEqual((await chamar('POST', '/painel/consulta/7/reabrir', { token: 'tok-admin', corpo: b })).status, 400);
});

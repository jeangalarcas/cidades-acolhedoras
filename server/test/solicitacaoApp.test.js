const test = require('node:test');
const assert = require('node:assert');
const R = require('../solicitacaoApp');

test('local no mapa: dentro do Brasil, arredondado e com a origem do endereço', () => {
  assert.deepStrictEqual(R.conferirLocal({ lon: -51.34567891234, lat: -29.2234567891, endereco: '  RUA VÊNETO,   bairro Centro ', origem: 'cadastro' }),
    { lon: -51.3456789, lat: -29.2234568, endereco: 'RUA VÊNETO, bairro Centro', origem: 'cadastro' });
  assert.deepStrictEqual(R.conferirLocal({ lon: '-51.2', lat: '-29.1', endereco: 'Rua A, 10' }), { lon: -51.2, lat: -29.1, endereco: 'Rua A, 10', origem: 'digitado' });
  assert.deepStrictEqual(R.conferirLocal({ lon: -51.2, lat: -29.1, endereco: '   ', origem: 'cadastro' }), { lon: -51.2, lat: -29.1, endereco: null, origem: null });
  for (const b of [{ lon: 2.35, lat: 48.85 }, { lon: -51, lat: 'x' }, { lon: -74.2, lat: -10 }, { lon: -28.5, lat: -10 }, { lon: -50, lat: -34 }, { lon: -50, lat: 5.5 }, null])
    assert.throws(() => R.conferirLocal(b), e => e.status === 400, JSON.stringify(b));
  assert.strictEqual(R.conferirLocal({ lon: -50, lat: -10, endereco: 'x'.repeat(400) }).endereco.length, 300);
});

test('endereço de referência: logradouro e bairro do cadastro', () => {
  assert.strictEqual(R.enderecoTexto('RUA VÊNETO', 'Centro'), 'RUA VÊNETO, bairro Centro');
  assert.strictEqual(R.enderecoTexto('RUA VÊNETO', null), 'RUA VÊNETO');
  assert.strictEqual(R.enderecoTexto(null, 'Centro'), 'bairro Centro');
  assert.strictEqual(R.enderecoTexto(' ', ''), null);
});

test('dimensões de JPEG (pelo SOF, pulando outros blocos) e PNG (IHDR)', () => {
  const seg = (m, corpo) => Buffer.concat([Buffer.from([0xFF, m]), Buffer.from([(corpo.length + 2) >> 8, (corpo.length + 2) & 255]), corpo]);
  const sof = (m, alt, larg) => seg(m, Buffer.from([8, alt >> 8, alt & 255, larg >> 8, larg & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]));
  const jpeg = (...s) => Buffer.concat([Buffer.from([0xFF, 0xD8]), ...s, seg(0xDA, Buffer.alloc(10)), Buffer.from([0xFF, 0xD9])]);
  const app0 = seg(0xE0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), dqt = seg(0xDB, Buffer.alloc(65)), dht = seg(0xC4, Buffer.alloc(30));
  assert.deepStrictEqual(R.dimensoes(jpeg(app0, dqt, sof(0xC0, 1200, 1600), dht), 'image/jpeg'), { largura: 1600, altura: 1200 });
  assert.deepStrictEqual(R.dimensoes(jpeg(app0, dht, sof(0xC2, 480, 640)), 'image/jpeg'), { largura: 640, altura: 480 }, 'progressivo, depois do DHT (C4 não é SOF)');
  assert.strictEqual(R.dimensoes(jpeg(app0, dqt), 'image/jpeg'), null, 'sem SOF');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 3, 32, 0, 0, 2, 88, 8, 6, 0, 0, 0])]);
  assert.deepStrictEqual(R.dimensoes(png, 'image/png'), { largura: 800, altura: 600 });
  assert.strictEqual(R.dimensoes(png, 'application/pdf'), null);
  assert.strictEqual(R.dimensoes('x', 'image/png'), null);
});

test('mensagens: texto limpo, privada só para analista e quem vê o quê', () => {
  assert.deepStrictEqual(R.conferirMensagem({ texto: '  Olá,\r\n\r\n\r\n\r\nprecisa   de vistoria  ' }, false), { texto: 'Olá,\n\nprecisa de vistoria', privada: false });
  assert.deepStrictEqual(R.conferirMensagem({ texto: 'só nós', privada: true }, true), { texto: 'só nós', privada: true });
  assert.strictEqual(R.conferirMensagem({ texto: 'x', privada: 'true' }, true).privada, false, 'só o booleano true torna privada');
  assert.throws(() => R.conferirMensagem({ texto: 'só nós', privada: true }, false), e => e.status === 403);
  assert.throws(() => R.conferirMensagem({ texto: '   ' }, true), e => e.status === 400);
  assert.throws(() => R.conferirMensagem({ texto: 'x'.repeat(2001) }, true), e => e.status === 400);
  assert.strictEqual(R.conferirMensagem({ texto: 'x'.repeat(2000) }, true).texto.length, 2000);
  const l = [{ id: 1, autor: 'requerente', privada: false, em: '2026-12-20T10:00:00Z' }, { id: 2, autor: 'analista', privada: true, em: '2026-12-20T12:00:00Z' },
             { id: 3, autor: 'analista', privada: false, em: '2026-12-20T11:00:00Z' }, { id: 4, autor: 'requerente', privada: false, em: '2026-12-20T13:00:00Z' }];
  assert.deepStrictEqual(R.mensagensPara(l, false).map(m => m.id), [1, 3, 4]);
  assert.deepStrictEqual(R.mensagensPara(l, true).map(m => m.id), [1, 2, 3, 4]);
  assert.strictEqual(R.ultimaDaPrefeitura(l), '2026-12-20T11:00:00Z', 'a privada e as do requerente não contam');
  assert.strictEqual(R.ultimaDaPrefeitura([l[0]]), null);
  assert.strictEqual(R.ultimaDaPrefeitura([{ autor: 'analista', privada: false, em: '2026-12-21T09:00:00Z' }, { autor: 'analista', privada: false, em: '2026-12-20T09:00:00Z' }]), '2026-12-21T09:00:00Z', 'a mais recente, fora de ordem');
});

test('fotos: quem envia e quem retira, conforme a situação', () => {
  const sol = s => ({ situacao: s });
  assert.strictEqual(R.podeMexerFotos(sol('rascunho'), 'requerente', 'rascunho'), true);
  assert.strictEqual(R.podeMexerFotos(sol('andamento'), 'requerente', 'correcao'), true);
  assert.strictEqual(R.podeMexerFotos(sol('andamento'), 'requerente', null), false);
  assert.strictEqual(R.podeMexerFotos(sol('andamento'), 'analista', null), true);
  assert.strictEqual(R.podeMexerFotos(sol('rascunho'), 'analista', null), false);
  assert.strictEqual(R.podeMexerFotos(sol('encerrada'), 'requerente', 'correcao'), false);
  assert.strictEqual(R.podeMexerFotos(sol('encerrada'), 'analista', null), false);
  assert.strictEqual(R.podeMexerFotos(sol('andamento'), null, null), false);
  const f = (por, ex) => ({ enviado_por_email: por, excluido_em: ex || null });
  assert.strictEqual(R.podeRetirarFoto(sol('rascunho'), f('requerente (aplicativo)'), 'requerente', 'requerente (aplicativo)'), true);
  assert.strictEqual(R.podeRetirarFoto(sol('rascunho'), f('outro@x'), 'requerente', 'requerente (aplicativo)'), false);
  assert.strictEqual(R.podeRetirarFoto(sol('andamento'), f('requerente (aplicativo)'), 'requerente', 'requerente (aplicativo)'), false, 'depois de enviado, a foto fica');
  assert.strictEqual(R.podeRetirarFoto(sol('rascunho'), f('requerente (aplicativo)', '2026-12-20'), 'requerente', 'requerente (aplicativo)'), false);
  assert.strictEqual(R.podeRetirarFoto(sol('andamento'), f('Ana@Pref.gov'), 'analista', 'ana@pref.gov'), true);
  assert.strictEqual(R.podeRetirarFoto(sol('andamento'), f('requerente (aplicativo)'), 'analista', 'ana@pref.gov'), false);
  assert.strictEqual(R.podeRetirarFoto(sol('encerrada'), f('ana@pref.gov'), 'analista', 'ana@pref.gov'), false);
  assert.strictEqual(R.podeRetirarFoto(sol('andamento'), f('ana@pref.gov'), null, 'ana@pref.gov'), false);
});

test('mensagem do requerente: só depois de enviado, também encerrado', () => {
  assert.strictEqual(R.requerenteEscreve({ situacao: 'rascunho' }), false);
  assert.strictEqual(R.requerenteEscreve({ situacao: 'andamento' }), true);
  assert.strictEqual(R.requerenteEscreve({ situacao: 'encerrada' }), true);
});

test('avisos no celular: inscrição conferida e aviso sem dado pessoal', () => {
  const ok = e => /^https:\/\/fcm\.googleapis\.com\//.test(String(e));
  const i = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BKx', auth: 'au' } };
  assert.deepStrictEqual(R.conferirInscricao(i, ok), { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'BKx', auth: 'au' });
  for (const x of [null, { endpoint: 'https://mal.example/x', keys: i.keys }, { endpoint: i.endpoint }, { endpoint: i.endpoint, keys: { p256dh: 'a' } },
                   { endpoint: i.endpoint, keys: { p256dh: '', auth: 'a' } }, { endpoint: i.endpoint, keys: { p256dh: 'a'.repeat(201), auth: 'a' } }, { endpoint: i.endpoint, keys: { p256dh: 'a', auth: 'a'.repeat(101) } }])
    assert.throws(() => R.conferirInscricao(x, ok), e => e.status === 400, JSON.stringify(x));
  assert.strictEqual(R.conferirInscricao({ endpoint: i.endpoint, keys: { p256dh: 'a'.repeat(200), auth: 'a'.repeat(100) } }, ok).auth.length, 100);
  const s = { ibge: 4307906, codigo: '2026-000012', situacao: 'andamento', etapa: 'Vistoria', resultado: null, parecer: null };
  const base = { titulo: 'Solicitação 2026-000012', tag: 'sol-4307906-2026-000012', url: '/app/#sol=4307906:2026-000012', nivel: null };
  assert.deepStrictEqual(R.montarAviso('tramitacao', s), Object.assign({ corpo: 'O pedido passou para a etapa Vistoria.' }, base));
  assert.strictEqual(R.montarAviso('temporizador', s).corpo, 'O pedido passou para a etapa Vistoria.');
  assert.strictEqual(R.montarAviso('fase_manual', Object.assign({}, s, { situacao: 'encerrada', resultado: 'indeferido' })).corpo, 'O pedido foi encerrado: indeferido.');
  assert.strictEqual(R.montarAviso('encerramento', Object.assign({}, s, { situacao: 'encerrada', resultado: 'deferido' })).corpo, 'O pedido foi encerrado: deferido.');
  assert.strictEqual(R.montarAviso('encerramento', Object.assign({}, s, { situacao: 'encerrada' })).corpo, 'O pedido foi encerrado.');
  assert.deepStrictEqual(R.montarAviso('parecer', Object.assign({}, s, { parecer: 'reprovado' })), Object.assign({}, base, { corpo: 'O analista pediu uma correção no formulário. Abra o pedido para ver o que mudar.', nivel: 'laranja' }));
  assert.deepStrictEqual(R.montarAviso('parecer', Object.assign({}, s, { parecer: 'aprovado' })), Object.assign({}, base, { corpo: 'O formulário do pedido foi aprovado pelo analista.' }), 'aprovado: sem destaque');
  assert.strictEqual(R.montarAviso('parecer', Object.assign({}, s, { parecer: 'corrigido' })), null, 'correção é do próprio requerente: sem aviso');
  assert.strictEqual(R.montarAviso('mensagem', s).corpo, 'Nova mensagem da prefeitura. Abra o pedido para ler.');
  assert.strictEqual(R.montarAviso('tramitacao', Object.assign({}, s, { etapa: null })), null);
  assert.strictEqual(R.montarAviso('envio', s), null);
  assert.strictEqual(R.montarAviso('assumiu', s), null);
});

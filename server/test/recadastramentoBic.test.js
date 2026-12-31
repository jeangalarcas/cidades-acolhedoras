/**
 * Recadastramento, etapa 2 — campos do BIC que o aplicativo preenche (F143) (node --test). Sem banco: as rotas são conferidas
 * no teste de API contra o banco local.
 */
const test = require('node:test');
const assert = require('node:assert');
const B = require('../recadastramentoBic');
const R = require('../recadastramento');

const campo = (chave, tipo, extra) => Object.assign({ chave, rotulo: chave.toUpperCase(), grupo: 'Geral', tipo, opcoes: [], obrigatorio: false, sensivel: false, ativo: true }, extra || {});
const CAMPOS = [campo('testada', 'numero'), campo('uso', 'lista', { opcoes: ['Residencial', 'Comercial'] }), campo('muro', 'simnao'), campo('vistoria', 'data'),
  campo('obs', 'texto', { obrigatorio: true }), campo('contato', 'texto', { sensivel: true }), campo('antigo', 'texto', { ativo: false }), campo('fiscal', 'texto', { obrigatorio: true })];
const MARCADAS = ['testada', 'uso', 'muro', 'obs', 'contato', 'antigo'];

test('conferirEscolha: listas por entidade, só chaves de campos ativos, sem repetir', () => {
  const ativos = { lote: CAMPOS, edificacao: [campo('area', 'numero')] };
  assert.deepStrictEqual(B.conferirEscolha({ lote: ['uso', 'testada', 'uso'], edificacao: [] }, ativos), { lote: ['uso', 'testada'], edificacao: [] });
  assert.deepStrictEqual(B.conferirEscolha({ lote: [], edificacao: ['area'] }, ativos), { lote: [], edificacao: ['area'] });
  assert.throws(() => B.conferirEscolha({ lote: ['antigo'], edificacao: [] }, ativos), /desativado no BIC \(lote\): antigo/);
  assert.throws(() => B.conferirEscolha({ lote: ['area'], edificacao: [] }, ativos), /desconhecido/);          // chave de outra entidade
  assert.throws(() => B.conferirEscolha({ lote: [], edificacao: ['uso'] }, ativos), /\(edificacao\): uso/);
  assert.throws(() => B.conferirEscolha({ lote: [7], edificacao: [] }, ativos), /desconhecido/);
  assert.throws(() => B.conferirEscolha({ lote: [['uso']], edificacao: [] }, ativos), /desconhecido/);          // só texto: uma lista dentro da lista não vira chave
  assert.throws(() => B.conferirEscolha({ lote: ['uso'] }, ativos), /lista de campos de “edificacao”/);
  assert.throws(() => B.conferirEscolha({ lote: 'uso', edificacao: [] }, ativos), /lista de campos de “lote”/);
  assert.throws(() => B.conferirEscolha(null, ativos), /envie os campos/);
  assert.throws(() => B.conferirEscolha([], ativos), /envie os campos/);
  assert.throws(() => B.conferirEscolha({ lote: Array(301).fill('uso'), edificacao: [] }, ativos), /no máximo 300/);   // o limite acompanha o do boletim (60 até 31/12/2026)
  assert.throws(() => B.conferirEscolha({ lote: ['uso'], edificacao: [] }, {}), /desconhecido/);
  assert.strictEqual(B.conferirEscolha({ lote: [], edificacao: [] }, null).lote.length, 0);
});

test('camposDoApp: ativos e marcados; sensível só para quem vê dados pessoais', () => {
  const comum = B.camposDoApp(CAMPOS, MARCADAS, false), tec = B.camposDoApp(CAMPOS, MARCADAS, true);
  assert.deepStrictEqual(comum.campos.map(c => c.chave), ['testada', 'uso', 'muro', 'obs']);
  assert.strictEqual(comum.restritos, 1);
  assert.deepStrictEqual(tec.campos.map(c => c.chave), ['testada', 'uso', 'muro', 'obs', 'contato']);
  assert.strictEqual(tec.restritos, 0);
  assert.deepStrictEqual(B.camposDoApp(CAMPOS, [], true), { campos: [], restritos: 0 });
  assert.deepStrictEqual(B.camposDoApp(CAMPOS, null, true), { campos: [], restritos: 0 });
  assert.deepStrictEqual(B.camposDoApp(null, ['uso'], true), { campos: [], restritos: 0 });
});

test('valoresVistos: só os campos que a pessoa vê e que têm valor', () => {
  const v = B.camposDoApp(CAMPOS, MARCADAS, false).campos;
  assert.deepStrictEqual(B.valoresVistos(v, { testada: 12, muro: false, contato: 'x', fiscal: 'y', uso: null }), { testada: 12, muro: false });
  assert.deepStrictEqual(B.valoresVistos(v, null), {});
  assert.deepStrictEqual(B.valoresVistos(null, { testada: 1 }), {});
});

test('valoresDoApp: grava só o que é do aplicativo e deixa o resto do BIC como estava', () => {
  const antes = { testada: 10, fiscal: 'visto', contato: 'segredo', antigo: 'velho', vistoria: '2026-01-10' };
  const r = B.valoresDoApp(CAMPOS, MARCADAS, { testada: '12,5', uso: 'Comercial', muro: 'sim', obs: ' portão  azul ' }, antes, false);
  assert.deepStrictEqual(r.depois, { fiscal: 'visto', contato: 'segredo', antigo: 'velho', vistoria: '2026-01-10', testada: 12.5, uso: 'Comercial', muro: true, obs: 'portão azul' });
  assert.deepStrictEqual(r.alteradas, ['testada', 'uso', 'muro', 'obs']);
  // sem BIC anterior; o obrigatório que não vai ao aplicativo (fiscal) não impede
  const novo = B.valoresDoApp(CAMPOS, MARCADAS, { obs: 'ok' }, null, false);
  assert.deepStrictEqual(novo, { depois: { obs: 'ok' }, alteradas: ['obs'] });
  // campo do aplicativo que não veio fica com o valor que tinha; vazio apaga
  const fica = B.valoresDoApp(CAMPOS, MARCADAS, { obs: 'novo' }, { testada: 10, obs: 'velho', muro: false }, false);
  assert.deepStrictEqual(fica, { depois: { testada: 10, muro: false, obs: 'novo' }, alteradas: ['obs'] });
  const apaga = B.valoresDoApp(CAMPOS, MARCADAS, { testada: '', muro: true }, { testada: 10, obs: 'velho', muro: false }, false);
  assert.deepStrictEqual(apaga, { depois: { obs: 'velho', muro: true }, alteradas: ['testada', 'muro'] });
  // false → true e true → false contam como mudança; 0 é valor
  assert.deepStrictEqual(B.valoresDoApp(CAMPOS, MARCADAS, { muro: 'nao', testada: 0 }, { obs: 'a', muro: true }, false).alteradas, ['testada', 'muro']);
});

test('valoresDoApp: sensível só com acesso a dados pessoais; o valor guardado não se perde', () => {
  const antes = { obs: 'a', contato: 'segredo' };
  assert.throws(() => B.valoresDoApp(CAMPOS, MARCADAS, { contato: 'outro' }, antes, false), e => e.status === 403 && /restrito ao administrador/.test(e.message));
  const comum = B.valoresDoApp(CAMPOS, MARCADAS, { obs: 'b' }, antes, false);
  assert.deepStrictEqual(comum, { depois: { contato: 'segredo', obs: 'b' }, alteradas: ['obs'] });
  const tec = B.valoresDoApp(CAMPOS, MARCADAS, { contato: 'outro' }, antes, true);
  assert.deepStrictEqual(tec, { depois: { obs: 'a', contato: 'outro' }, alteradas: ['contato'] });
});

test('valoresDoApp: recusas', () => {
  const erroDe = (novos, antes, marcadas, sens) => { try { B.valoresDoApp(CAMPOS, marcadas || MARCADAS, novos, antes, !!sens); } catch (e) { return [e.status, e.message]; } return null; };
  assert.deepStrictEqual(erroDe({ vistoria: '2026-02-01', obs: 'a' }), [403, 'o campo “VISTORIA” não está liberado para o aplicativo']);
  assert.deepStrictEqual(erroDe({ fiscal: 'x', obs: 'a' }), [403, 'o campo “FISCAL” não está liberado para o aplicativo']);
  assert.deepStrictEqual(erroDe({ antigo: 'x', obs: 'a' }), [400, 'campo desconhecido no BIC: antigo']);          // desativado, mesmo marcado
  assert.deepStrictEqual(erroDe({ nao_existe: 'x', obs: 'a' }), [400, 'campo desconhecido no BIC: nao_existe']);
  assert.deepStrictEqual(erroDe({ testada: 1 }), [400, 'preencha o campo “OBS”']);                                // obrigatório do aplicativo
  assert.deepStrictEqual(erroDe({ obs: 'a', uso: 'Rural' }), [400, '“USO”: escolha uma das opções da lista']);
  assert.deepStrictEqual(erroDe({ obs: 'a', testada: 'dez' }), [400, '“TESTADA”: informe um número']);
  assert.deepStrictEqual(erroDe({ obs: 'a' }, { obs: 'a', fiscal: 'f' }), [409, 'nada foi alterado: os valores informados são iguais aos que já estão no BIC']);
  assert.deepStrictEqual(erroDe({}, { obs: 'a' }), [409, 'nada foi alterado: os valores informados são iguais aos que já estão no BIC']);
  assert.deepStrictEqual(erroDe({ obs: 'a' }, null, []), [409, 'nenhum campo do BIC está liberado para o aplicativo neste município']);
  assert.deepStrictEqual(erroDe({ contato: 'a' }, null, ['contato']), [409, 'nenhum campo do BIC está liberado para o aplicativo neste município']);   // só há sensível e a pessoa não vê
  assert.deepStrictEqual(erroDe(null), [400, 'valores inválidos']);
  assert.deepStrictEqual(erroDe([]), [400, 'valores inválidos']);
  assert.deepStrictEqual(erroDe('obs'), [400, 'valores inválidos']);
});

test('motivoDe: de onde veio, a observação e o limite do histórico', () => {
  assert.strictEqual(B.motivoDe('Setor Centro'), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro”');
  assert.strictEqual(B.motivoDe('Setor Centro', '  conferido  com o\nmorador '), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro”: conferido com o morador');
  assert.strictEqual(B.motivoDe('Setor Centro', '   '), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro”');
  const longo = B.motivoDe('x'.repeat(200), 'y'.repeat(400));
  assert.strictEqual(longo.length, 300);
  assert.ok(longo.includes('x'.repeat(120) + '”: yyy') && !longo.includes('x'.repeat(121)));
  assert.strictEqual(B.motivoDe(null), 'Recadastramento em campo pelo aplicativo, plano “”');
});

test('motivoDe: preenchido sem sinal diz quando, pela hora do aparelho, em horário de Brasília', t => {
  const fuso = process.env.TZ; process.env.TZ = 'Asia/Tokyo'; t.after(() => { if (fuso === undefined) delete process.env.TZ; else process.env.TZ = fuso; });          // o fuso da máquina não muda o texto
  assert.strictEqual(new Date('2026-12-24T02:05:00Z').getHours(), 11);
  assert.strictEqual(B.motivoDe('Setor Centro', null, '2026-12-24T02:05:00Z'), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro” (preenchido sem sinal em 23/12/2026, 23:05)');
  assert.strictEqual(B.motivoDe('Setor Centro', ' medido ', '2026-07-01T15:30:59.000Z'), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro” (preenchido sem sinal em 01/07/2026, 12:30): medido');
  assert.strictEqual(B.motivoDe('Setor Centro', 'medido', null), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro”: medido');
  assert.strictEqual(B.motivoDe('Setor Centro', 'medido', ''), 'Recadastramento em campo pelo aplicativo, plano “Setor Centro”: medido');
});

test('valoresDoApp: o erro de "nada foi alterado" vem marcado, e só ele', () => {
  const pega = (novos, antes, marcadas) => { try { B.valoresDoApp(CAMPOS, marcadas || MARCADAS, novos, antes, false); } catch (e) { return [e.status, e.nada === true]; } return null; };
  assert.deepStrictEqual(pega({ obs: 'a' }, { obs: 'a' }), [409, true]);
  assert.deepStrictEqual(pega({ obs: 'a' }, null, []), [409, false]);          // outro 409: nenhum campo liberado
  assert.deepStrictEqual(pega({ testada: 1 }), [400, false]);
  assert.strictEqual(pega({ obs: 'b' }, { obs: 'a' }), null);
});

test('alvoDe: o lote do plano ou uma edificação informada', () => {
  assert.deepStrictEqual(B.alvoDe({}, 77), { entidade: 'lote', feicao_id: 77 });
  assert.deepStrictEqual(B.alvoDe(null, 77), { entidade: 'lote', feicao_id: 77 });
  assert.deepStrictEqual(B.alvoDe({ entidade: 'lote', feicao_id: 5 }, 77), { entidade: 'lote', feicao_id: 77 });      // no lote, vale o lote da rota
  assert.deepStrictEqual(B.alvoDe({ entidade: 'edificacao', feicao_id: '12' }, 77), { entidade: 'edificacao', feicao_id: 12 });
  for (const f of [undefined, null, '', 0, -3, '1;2', '1.5', 'abc']) assert.throws(() => B.alvoDe({ entidade: 'edificacao', feicao_id: f }, 77), /informe a edificação/);
  assert.throws(() => B.alvoDe({ entidade: 'secao' }, 77), /entidade inválida/);
});

test('conferirPosicao: opcional; quando vem, é conferida', () => {
  assert.deepStrictEqual(R.conferirPosicao({}), { lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(R.conferirPosicao(null), { lon: null, lat: null, precisao_m: null });
  assert.deepStrictEqual(R.conferirPosicao({ lon: '-51.3', lat: -29.2, precisao_m: '7.5' }), { lon: -51.3, lat: -29.2, precisao_m: 7.5 });
  assert.deepStrictEqual(R.conferirPosicao({ lon: -51.3, lat: -29.2 }), { lon: -51.3, lat: -29.2, precisao_m: null });
  assert.strictEqual(R.conferirPosicao({ lon: 0, lat: 0, precisao_m: 5e9 }).precisao_m, 1e6);
  assert.deepStrictEqual(R.conferirPosicao({ lon: 180, lat: -90 }), { lon: 180, lat: -90, precisao_m: null });
  for (const c of [{ lon: -51 }, { lat: -29 }, { lon: 180.1, lat: 0 }, { lon: -180.1, lat: 0 }, { lon: 0, lat: 90.1 }, { lon: 0, lat: -90.1 }, { lon: 'a', lat: 0 }]) assert.throws(() => R.conferirPosicao(c), /posição do aparelho inválida/);
  assert.throws(() => R.conferirPosicao({ lon: 0, lat: 0, precisao_m: -1 }), /precisão/);
  assert.throws(() => R.conferirPosicao({ lon: 0, lat: 0, precisao_m: 'x' }), /precisão/);
});

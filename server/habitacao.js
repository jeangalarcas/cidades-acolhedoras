/**
 * SGA — Social e habitacional: regras sem banco (F184: Nova Prata NP23) · rotas em routes/habitacao.js
 *
 * O índice de vulnerabilidade é o do município: as perguntas, os pontos de cada resposta e as faixas são cadastrados por ele, e nada vem pronto. O índice é a parte dos
 * pontos possíveis que a família somou, de 0 a 100. Não é o IVCAD, que é calculado pelo MDS com os dados do Cadastro Único e vai de 0 a 1.
 * A Lei nº 14.620/2023, art. 8º, § 2º, prevê critérios locais de vulnerabilidade ao lado das prioridades federais; o sistema registra e soma, não escolhe quem é atendido.
 */
const { limpo, erroHttp, numero } = require('./pesquisas');
const { dia } = require('./patrimonio');

const SITUACOES = { candidato: 'Candidato', selecionado: 'Selecionado', mutuario: 'Mutuário', quitado: 'Quitado', rescindido: 'Contrato rescindido', desistente: 'Desistente', indeferido: 'Indeferido' };
const PASSOS = { candidato: ['selecionado', 'mutuario', 'desistente', 'indeferido'], selecionado: ['mutuario', 'candidato', 'desistente', 'indeferido'], mutuario: ['quitado', 'rescindido'], quitado: ['mutuario'], rescindido: ['mutuario'], desistente: ['candidato'], indeferido: ['candidato'] };
const PRA_FRENTE = { candidato: ['selecionado', 'mutuario'], selecionado: ['mutuario'], mutuario: ['quitado'] };          // o resto pede o motivo
const COM_CONTRATO = ['mutuario', 'quitado', 'rescindido'], ABERTAS = ['candidato', 'selecionado', 'mutuario'];
const MAX_CRITERIOS = 40, MAX_OPCOES = 12, MAX_FAIXAS = 8, MAX_PROGRAMAS = 200, MAX_FAMILIAS = 50000, MAX_MEMBROS = 40, MAX_AVALIACOES = 200, MAX_OCORRENCIAS = 2000;

function campo(v, max, rotulo) {
  const s = limpo(v, max + 1); if (s.length > max) throw erroHttp(400, rotulo + ': até ' + max + ' caracteres');
  return s || null;
}
const vazio = v => v == null || String(v).trim() === '';
function ateHoje(v, rotulo, hoje) {
  if (vazio(v)) return null;
  const d = dia(v); if (!d) throw erroHttp(400, rotulo + ': data inválida');
  if (d > hoje) throw erroHttp(400, rotulo + ': a data está no futuro');
  return d;
}
function numeroDe(v, min, max, inteiro, texto) {
  let n = null; try { n = numero(v); } catch (_) {}
  if (n == null || n < min || n > max || (inteiro && !Number.isInteger(n))) throw erroHttp(400, texto);
  return n;
}
const r2 = v => Math.round(v * 100) / 100, igual = (a, b) => a.toLowerCase() === b.toLowerCase();

function conferirCriterios(b) {
  const cs = b && Array.isArray(b.criterios) ? b.criterios : []; if (!cs.length) throw erroHttp(400, 'cadastre pelo menos um critério'); if (cs.length > MAX_CRITERIOS) throw erroHttp(400, 'até ' + MAX_CRITERIOS + ' critérios');
  const criterios = [], faixas = [];
  cs.forEach((c, i) => {
    const n = 'critério ' + (i + 1), texto = campo((c || {}).texto, 160, n), ops = c && Array.isArray(c.opcoes) ? c.opcoes : []; if (!texto) throw erroHttp(400, n + ': escreva a pergunta');
    if (criterios.some(x => igual(x.texto, texto))) throw erroHttp(400, n + ': repetido'); if (ops.length < 2 || ops.length > MAX_OPCOES) throw erroHttp(400, n + ': precisa de pelo menos duas respostas (até ' + MAX_OPCOES + ')');
    const opcoes = []; ops.forEach((o, k) => {
      const t = campo((o || {}).texto, 120, n + ', resposta ' + (k + 1)); if (!t) throw erroHttp(400, n + ': escreva a resposta ' + (k + 1)); if (opcoes.some(x => igual(x.texto, t))) throw erroHttp(400, n + ': resposta repetida');
      opcoes.push({ texto: t, pontos: r2(numeroDe((o || {}).pontos, 0, 1000, false, n + ', resposta ' + (k + 1) + ': informe os pontos, de 0 a 1.000')) });
    });
    if (!opcoes.some(o => o.pontos > 0)) throw erroHttp(400, n + ': nenhuma resposta tem ponto (nenhum ponto a somar)');
    criterios.push({ texto, opcoes });
  });
  const fs = Array.isArray(b.faixas) ? b.faixas : []; if (!fs.length || fs.length > MAX_FAIXAS) throw erroHttp(400, 'cadastre de 1 a ' + MAX_FAIXAS + ' faixas do índice (a primeira faixa começa em 0)');
  fs.forEach((f, i) => {
    const nome = campo((f || {}).nome, 40, 'faixa ' + (i + 1)), cor = String((f || {}).cor || '').toLowerCase(), de = Math.round(numeroDe((f || {}).de, 0, 100, false, 'faixa ' + (i + 1) + ': o começo vai de 0 a 100') * 10) / 10;
    if (!nome) throw erroHttp(400, 'faixa ' + (i + 1) + ': dê um nome'); if (!/^#[0-9a-f]{6}$/.test(cor)) throw erroHttp(400, 'faixa ' + (i + 1) + ': escolha a cor');
    if (faixas.some(x => igual(x.nome, nome))) throw erroHttp(400, 'há duas faixas com o mesmo nome'); if (faixas.some(x => x.de === de)) throw erroHttp(400, 'há duas faixas começando no mesmo valor'); faixas.push({ nome, de, cor });
  });
  faixas.sort((a, b2) => a.de - b2.de); if (faixas[0].de !== 0) throw erroHttp(400, 'a primeira faixa começa em 0');
  return { criterios, faixas };
}
/** respostas: a posição da opção escolhida em cada critério, na ordem */
function indice(def, respostas) {
  if (!Array.isArray(respostas) || respostas.length !== def.criterios.length || !respostas.every((r, i) => Number.isInteger(r) && r >= 0 && r < def.criterios[i].opcoes.length)) throw erroHttp(400, 'responda todos os critérios');
  let pontos = 0, maximo = 0; def.criterios.forEach((c, i) => { pontos += c.opcoes[respostas[i]].pontos; maximo += Math.max(...c.opcoes.map(o => o.pontos)); });
  const v = Math.round(1000 * pontos / maximo) / 10; let faixa = def.faixas[0].nome; def.faixas.forEach(f => { if (v >= f.de) faixa = f.nome; });
  return { indice: v, faixa, pontos: r2(pontos), maximo: r2(maximo) };
}

function conferirPrograma(b) {
  b = b || {}; const nome = limpo(b.nome, 121); if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome do programa tem de 2 a 120 caracteres');
  return { nome, descricao: campo(b.descricao, 1000, 'descrição'), encerrado: b.encerrado === true };
}
function conferirFamilia(b) { b = b || {}; return { endereco: campo(b.endereco, 200, 'endereço'), observacao: campo(b.observacao, 1000, 'observação') }; }
function conferirMembro(b, hoje) {
  b = b || {}; const nome = limpo(b.nome, 201), parentesco = limpo(b.parentesco, 41); if (nome.length < 2 || nome.length > 200) throw erroHttp(400, 'o nome da pessoa tem de 2 a 200 caracteres');
  if (parentesco.length < 2 || parentesco.length > 40) throw erroHttp(400, 'informe o parentesco com o responsável (de 2 a 40 caracteres)');
  return { nome, parentesco, nascimento: ateHoje(b.nascimento, 'nascimento', hoje) };
}
function conferirOcorrencia(b, hoje) {
  b = b || {}; const data = ateHoje(b.data, 'data', hoje), tipo = campo(b.tipo, 60, 'tipo'); if (!data) throw erroHttp(400, 'informe a data');
  if (!tipo || tipo.length < 2) throw erroHttp(400, 'informe o tipo da ocorrência');
  return { data, tipo, descricao: campo(b.descricao, 2000, 'descrição') };
}
/** i: a inscrição como está ({ situacao, desde }) */
function conferirMudanca(i, b, hoje) {
  b = b || {}; const para = String(b.situacao || ''); if (!Object.hasOwn(SITUACOES, para)) throw erroHttp(400, 'escolha a nova situação');
  if (!PASSOS[i.situacao].includes(para)) throw erroHttp(400, 'de “' + SITUACOES[i.situacao] + '” não passa para “' + SITUACOES[para] + '”');
  const data = ateHoje(b.data, 'data da mudança', hoje); if (!data) throw erroHttp(400, 'informe a data da mudança'); if (data < i.desde) throw erroHttp(400, 'a data está antes da situação anterior, de ' + i.desde.split('-').reverse().join('/'));
  const motivo = campo(b.motivo, 300, 'motivo'); if ((!motivo || motivo.length < 5) && !(PRA_FRENTE[i.situacao] || []).includes(para)) throw erroHttp(400, 'informe o motivo (pelo menos 5 caracteres)');
  return { situacao: para, data, motivo };
}
function conferirContrato(b, hoje) {
  b = b || {};
  return { contrato: campo(b.contrato, 80, 'contrato'), contrato_data: ateHoje(b.contrato_data, 'data do contrato', hoje), valor: vazio(b.valor) ? null : r2(numeroDe(b.valor, 0, 1e11, false, 'valor: informe um número a partir de zero')),
    prazo_meses: vazio(b.prazo_meses) ? null : numeroDe(b.prazo_meses, 1, 600, true, 'o prazo vai de 1 a 600 meses'), unidade: campo(b.unidade, 60, 'unidade') };
}

module.exports = { SITUACOES, PASSOS, PRA_FRENTE, COM_CONTRATO, ABERTAS, MAX_CRITERIOS, MAX_OPCOES, MAX_FAIXAS, MAX_PROGRAMAS, MAX_FAMILIAS, MAX_MEMBROS, MAX_AVALIACOES, MAX_OCORRENCIAS, erroHttp,
  conferirCriterios, indice, conferirPrograma, conferirFamilia, conferirMembro, conferirOcorrencia, conferirMudanca, conferirContrato };

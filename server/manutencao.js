/**
 * SGA — Arborização e iluminação pública: regras sem banco (F183: Nova Prata NP21, "gestão de árvores, chamados (corte, poda, manejo, plantio), ordens de serviço,
 * relatórios, espécie e fotos"; F182: Nova Prata NP20, "cadastro de postes, chamados (reparo, ordem de serviço), manutenção de dados de poste, vínculo com o cadastro
 * imobiliário e controle de estoque") · rotas em routes/manutencao.js
 *
 * Os dois módulos têm a mesma estrutura: itens no mapa (árvore ou poste), chamados e ordens de serviço que reúnem chamados. Um chamado aberto entra numa ordem; quando a
 * ordem é concluída, cada chamado sai como feito, ou volta a ficar aberto com o porquê. O que o serviço feito muda no item está em efeito().
 * Campos da árvore: nome popular e científico, altura e DAP (diâmetro do tronco a 1,30 m do solo) e estado fitossanitário, como nos inventários de arborização
 * (https://sites.usp.br/podalab/inventario/). Nada aqui é norma nem recomendação de manejo: o sistema só registra.
 */
const { limpo, erroHttp, numero } = require('./pesquisas');
const { dia } = require('./patrimonio');

const T = (chave, rotulo, max, k) => Object.assign({ chave, rotulo, tipo: 'texto', max }, k), N = (chave, rotulo, max, k) => Object.assign({ chave, rotulo, tipo: 'numero', max }, k), L = (chave, rotulo, opcoes) => ({ chave, rotulo, tipo: 'lista', opcoes });
const MODULOS = {
  arborizacao: {
    chave: 'arborizacao', nome: 'Arborização', item: 'árvore', itens: 'árvores', artigo: 'a', recurso: 'arborizacao_gravar',
    campos: [T('especie_popular', 'Espécie (nome popular)', 120, { obrigatorio: true }), T('especie_cientifica', 'Nome científico', 120), N('altura_m', 'Altura (m)', 100), N('dap_cm', 'DAP (cm)', 1000, { dica: 'Diâmetro do tronco a 1,30 m do solo' }), N('copa_m', 'Diâmetro da copa (m)', 100),
      L('estado', 'Estado fitossanitário', ['Bom', 'Regular', 'Ruim', 'Morta']), L('conflito', 'Conflito', ['Nenhum', 'Rede elétrica', 'Calçada', 'Construção', 'Sinalização', 'Outro']), { chave: 'plantada_em', rotulo: 'Plantada em', tipo: 'data' }],
    grupo: 'especie_popular', cor: 'estado', cores: { Bom: '#2e7d32', Regular: '#f9a825', Ruim: '#e65100', Morta: '#5d4037' },
    chamados: { poda: 'Poda', corte: 'Corte', manejo: 'Manejo', plantio: 'Plantio' }, no_ponto: ['plantio'], efeitos: { corte: 'retira', plantio: 'cria' },
  },
  iluminacao: {
    chave: 'iluminacao', nome: 'Iluminação pública', item: 'poste', itens: 'postes', artigo: 'o', recurso: 'iluminacao_gravar', estoque: true,
    campos: [L('material', 'Material do poste', ['Concreto', 'Metálico', 'Madeira', 'Fibra', 'Outro']), N('altura_m', 'Altura (m)', 100), L('lampada', 'Tipo de lâmpada', ['LED', 'Vapor de sódio', 'Vapor metálico', 'Vapor de mercúrio', 'Fluorescente', 'Outra', 'Sem luminária']),
      N('potencia_w', 'Potência por luminária (W)', 5000), N('luminarias', 'Luminárias', 20, { inteiro: true }), L('rede', 'Rede', ['Aérea', 'Subterrânea']), { chave: 'instalado_em', rotulo: 'Instalado em', tipo: 'data' }],
    grupo: 'lampada', cor: 'lampada', cores: { LED: '#1565c0', 'Vapor de sódio': '#ef6c00', 'Vapor metálico': '#6a1b9a', 'Vapor de mercúrio': '#00838f', Fluorescente: '#558b2f', Outra: '#6d4c41', 'Sem luminária': '#757575' },
    chamados: { reparo: 'Reparo', instalacao: 'Instalação', substituicao: 'Substituição', retirada: 'Retirada' }, no_ponto: ['instalacao'], efeitos: { retirada: 'retira' },
  },
};
const PRIORIDADES = { normal: 'Normal', alta: 'Alta', urgente: 'Urgente' };
const SIT_CHAMADO = { aberto: 'Aberto', em_ordem: 'Em ordem de serviço', feito: 'Feito', recusado: 'Recusado' };
const SIT_ORDEM = { aberta: 'Aberta', concluida: 'Concluída', cancelada: 'Cancelada' };
const MAX_CHAMADOS_ORDEM = 100, MAX_FOTOS = 12, MAX_MATERIAIS = 500;

function moduloDe(m) { if (!Object.hasOwn(MODULOS, String(m))) throw erroHttp(404, 'módulo desconhecido'); return MODULOS[m]; }
const efeito = (mod, tipo) => mod.efeitos[tipo] || null;
function campo(v, max, rotulo) { const s = limpo(v, max + 1); if (s.length > max) throw erroHttp(400, rotulo + ': até ' + max + ' caracteres'); return s || null; }
const num = v => { try { return numero(v); } catch (_) { return null; } };
const id = v => (/^[1-9]\d{0,14}$/.test(String(v == null ? '' : v)) ? Number(v) : null);

function conferirItem(mod, b, hoje) {
  b = b || {}; const e = b.dados && typeof b.dados === 'object' && !Array.isArray(b.dados) ? b.dados : {}, dados = {};
  for (const k of Object.keys(e)) if (!mod.campos.some(c => c.chave === k)) throw erroHttp(400, 'campo desconhecido: ' + limpo(k, 40));
  for (const c of mod.campos) {
    const v = e[c.chave]; if (v == null || String(v).trim() === '') { if (c.obrigatorio) throw erroHttp(400, 'informe: ' + c.rotulo); continue; }
    if (c.tipo === 'texto') dados[c.chave] = campo(v, c.max, c.rotulo);
    else if (c.tipo === 'lista') { if (!c.opcoes.includes(v)) throw erroHttp(400, c.rotulo + ': escolha uma das opções'); dados[c.chave] = v; }
    else if (c.tipo === 'data') { const d = dia(v); if (!d) throw erroHttp(400, c.rotulo + ': data inválida'); if (d > hoje) throw erroHttp(400, c.rotulo + ': a data não pode ser no futuro'); dados[c.chave] = d; }
    else { const n = num(v); if (n == null || n < 0 || n > c.max || (c.inteiro && !Number.isInteger(n))) throw erroHttp(400, c.rotulo + ': informe um número ' + (c.inteiro ? 'inteiro ' : '') + 'de 0 a ' + c.max); dados[c.chave] = n; }
  }
  return { codigo: campo(b.codigo, 40, 'código'), endereco: campo(b.endereco, 200, 'endereço'), observacao: campo(b.observacao, 1000, 'observação'), dados };
}
/** [lon, lat] dentro do Brasil; vazio quando não veio */
function pontoDe(b) {
  if (b.lon == null || b.lat == null || b.lon === '' || b.lat === '') return null;
  const x = Number(b.lon), y = Number(b.lat); if (!(x >= -75 && x <= -28 && y >= -34.5 && y <= 6)) throw erroHttp(400, 'o ponto está fora do Brasil');
  return [x, y];
}
function conferirChamado(mod, b) {
  b = b || {}; const tipo = String(b.tipo || ''); if (!Object.hasOwn(mod.chamados, tipo)) throw erroHttp(400, 'escolha o tipo do chamado');
  const noPonto = mod.no_ponto.includes(tipo), item_id = noPonto ? null : id(b.item_id), ponto = noPonto ? pontoDe(b) : null;
  if (noPonto && !ponto) throw erroHttp(400, 'marque o lugar no mapa'); if (!noPonto && !item_id) throw erroHttp(400, 'Escolha ' + mod.artigo + ' ' + mod.item + ' no mapa');
  const especie = efeito(mod, tipo) === 'cria' ? campo(b.especie, 120, 'espécie') : null; if (efeito(mod, tipo) === 'cria' && !especie) throw erroHttp(400, 'informe a espécie a plantar');
  const prioridade = b.prioridade == null || b.prioridade === '' ? 'normal' : String(b.prioridade); if (!Object.hasOwn(PRIORIDADES, prioridade)) throw erroHttp(400, 'prioridade inválida');
  return { tipo, item_id, ponto, descricao: campo(b.descricao, 1000, 'descrição'), prioridade, solicitante: campo(b.solicitante, 160, 'solicitante'), contato: campo(b.contato, 120, 'contato'), especie };
}
function conferirOrdem(b, hoje) {
  b = b || {}; const l = Array.isArray(b.chamados) ? b.chamados.map(id) : [];
  if (!l.length || l.includes(null)) throw erroHttp(400, 'escolha ao menos um chamado'); if (l.length > MAX_CHAMADOS_ORDEM) throw erroHttp(400, 'até ' + MAX_CHAMADOS_ORDEM + ' chamados por ordem'); if (new Set(l).size !== l.length) throw erroHttp(400, 'chamado repetido');
  let prevista_para = null; if (b.prevista_para != null && b.prevista_para !== '') { prevista_para = dia(b.prevista_para); if (!prevista_para || prevista_para < hoje) throw erroHttp(400, 'a previsão tem de ser uma data de hoje em diante'); }
  return { chamados: l, equipe: campo(b.equipe, 120, 'equipe'), prevista_para, observacao: campo(b.observacao, 1000, 'observação') };
}
/** chamados: os ids da ordem; criada: o dia em que ela foi criada */
function conferirConclusao(mod, b, chamados, criada, hoje) {
  b = b || {}; const data = dia(b.data); if (!data || data > hoje || data < criada) throw erroHttp(400, 'a data da conclusão vai da criação da ordem até hoje');
  const r = (Array.isArray(b.resultados) ? b.resultados : []).map(x => ({ id: id((x || {}).chamado_id), feito: (x || {}).feito, nota: campo((x || {}).nota, 300, 'nota') }));
  if (r.length !== chamados.length || new Set(r.map(x => x.id)).size !== r.length || !r.every(x => chamados.includes(x.id) && typeof x.feito === 'boolean')) throw erroHttp(400, 'informe o resultado de cada chamado da ordem');
  if (r.some(x => !x.feito && !x.nota)) throw erroHttp(400, 'diga por que o serviço não foi feito');
  const m = (Array.isArray(b.materiais) ? b.materiais : []).map(x => ({ id: id((x || {}).id), quantidade: num((x || {}).quantidade) }));
  if (m.length && !mod.estoque) throw erroHttp(400, 'este módulo não tem estoque'); if (m.length > 100 || m.some(x => !x.id)) throw erroHttp(400, 'material inválido');
  if (m.some(x => !(x.quantidade > 0) || x.quantidade > 1e6)) throw erroHttp(400, 'informe a quantidade de cada material'); if (new Set(m.map(x => x.id)).size !== m.length) throw erroHttp(400, 'material repetido');
  return { data, resultados: r, materiais: m };
}
function conferirMaterial(b) {
  b = b || {}; const nome = limpo(b.nome, 121), unidade = limpo(b.unidade, 11); if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome do material tem de 2 a 120 caracteres');
  if (!unidade || unidade.length > 10) throw erroHttp(400, 'informe a unidade (un, m, kg…)');
  const minimo = b.minimo == null || b.minimo === '' ? 0 : num(b.minimo); if (minimo == null || minimo < 0 || minimo > 1e6) throw erroHttp(400, 'estoque mínimo inválido');
  return { nome, unidade, minimo };
}
function conferirMovimento(b) {
  b = b || {}; if (!['entrada', 'saida'].includes(b.tipo)) throw erroHttp(400, 'escolha entrada ou saída');
  const q = num(b.quantidade), nota = campo(b.nota, 200, 'motivo'); if (!(q > 0) || q > 1e6) throw erroHttp(400, 'informe a quantidade'); if (!nota || nota.length < 3) throw erroHttp(400, 'informe a origem ou o motivo');
  return { tipo: b.tipo, delta: b.tipo === 'entrada' ? q : -q, nota };
}

module.exports = { MODULOS, PRIORIDADES, SIT_CHAMADO, SIT_ORDEM, MAX_FOTOS, MAX_MATERIAIS, erroHttp, id, moduloDe, efeito, pontoDe, conferirItem, conferirChamado, conferirOrdem, conferirConclusao, conferirMaterial, conferirMovimento };

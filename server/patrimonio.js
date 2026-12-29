/**
 * SGA — Patrimônio público imobiliário: regras sem banco (F181: Planalto nº 76 e 77; Nova Prata NP22) · rotas em routes/patrimonio.js
 *
 * Categoria do bem: a do art. 99 do Código Civil (Lei nº 10.406/2002) — uso comum do povo, uso especial e dominical. A finalidade (escola, praça…) é uma lista do
 * município. A situação não é digitada: sai dos registros do bem, na ordem das datas (no mesmo dia, na ordem em que foram feitos):
 *   incorporação e desincorporação · declaração de utilidade pública (imóvel que ainda não é do município) · concessão (de imóvel incorporado).
 * Utilidade pública e concessão valem até o prazo (inclusive no último dia), quando informado, ou até serem encerradas. O prazo é o do ato: o sistema não calcula nem supõe.
 */
const { limpo, erroHttp, numero } = require('./pesquisas');

const CATEGORIAS = { uso_comum: 'Uso comum do povo', uso_especial: 'Uso especial', dominical: 'Dominical' };
const EVENTOS = { incorporacao: 'Incorporação', desincorporacao: 'Desincorporação', utilidade_publica: 'Declaração de utilidade pública', concessao: 'Concessão' };
const SITUACOES = { incorporado: 'Incorporado', utilidade_publica: 'Declarado de utilidade pública', desincorporado: 'Desincorporado', sem_registro: 'Sem registro de incorporação' };
const COM_PRAZO = ['utilidade_publica', 'concessao'];
const MAX_BENS = 5000, MAX_EVENTOS = 200, MAX_DOCUMENTOS = 30, MAX_FINALIDADES = 40, MAX_PONTOS = 20000;

const dia = v => {          // AAAA-MM-DD que existe, de 1500 em diante; senão null
  const s = typeof v === 'string' ? v.trim() : ''; if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '1500-01-01') return null;
  const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s ? s : null;
};
function campo(v, max, rotulo) {
  const s = limpo(v, max + 1); if (s.length > max) throw erroHttp(400, rotulo + ': até ' + max + ' caracteres');
  return s || null;
}
function valorDe(v, rotulo) {
  if (v == null || String(v).trim() === '') return null;
  let n = null; try { n = numero(v); } catch (_) {}
  if (n == null || !(n >= 0) || n >= 1e13) throw erroHttp(400, rotulo + ': informe um número a partir de zero');
  return n;
}

function conferirFinalidade(b) {
  const nome = limpo((b || {}).nome, 61), cor = String((b || {}).cor || '').toLowerCase();
  if (nome.length < 2 || nome.length > 60) throw erroHttp(400, 'o nome da finalidade tem de 2 a 60 caracteres');
  if (!/^#[0-9a-f]{6}$/.test(cor)) throw erroHttp(400, 'escolha a cor da finalidade');
  return { nome, cor };
}

function conferirBem(b) {
  b = b || {};
  const nome = limpo(b.nome, 121); if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome do bem tem de 2 a 120 caracteres');
  if (!/^[1-9]\d{0,14}$/.test(String(b.finalidade_id))) throw erroHttp(400, 'escolha a finalidade do bem');
  const categoria = b.categoria == null || b.categoria === '' ? null : String(b.categoria); if (categoria && !Object.hasOwn(CATEGORIAS, categoria)) throw erroHttp(400, 'categoria inválida');
  return { nome, finalidade_id: Number(b.finalidade_id), categoria, codigo: campo(b.codigo, 40, 'código'), matricula: campo(b.matricula, 120, 'matrícula'), endereco: campo(b.endereco, 200, 'endereço'),
    area_documental_m2: valorDe(b.area_documental_m2, 'área documental'), observacao: campo(b.observacao, 2000, 'observação') };
}

function conferirEvento(b, hoje) {
  b = b || {};
  const tipo = String(b.tipo || ''); if (!Object.hasOwn(EVENTOS, tipo)) throw erroHttp(400, 'escolha o tipo do registro');
  const data = dia(b.data); if (!data) throw erroHttp(400, 'informe a data do ato');
  if (data > hoje) throw erroHttp(400, 'a data do ato não pode ser no futuro');
  let fim = null;
  if (b.fim != null && String(b.fim).trim() !== '') {
    if (!COM_PRAZO.includes(tipo)) throw erroHttp(400, 'o prazo só vale para utilidade pública e concessão');
    fim = dia(b.fim); if (!fim || fim < data) throw erroHttp(400, 'o prazo tem de ser uma data igual ou posterior à do ato');
  }
  const ato = campo(b.ato, 160, 'ato'); if (!ato) throw erroHttp(400, 'informe o ato (lei, decreto, escritura, contrato…)');
  return { tipo, data, fim, forma: campo(b.forma, 80, 'forma'), ato, valor: valorDe(b.valor, 'valor'), parte: campo(b.parte, 160, 'outra parte'), observacao: campo(b.observacao, 1000, 'observação') };
}

const br = d => d.split('-').reverse().join('/');
const vale = (e, em) => (!e.fim || e.fim >= em) && (!e.encerrado_em || e.encerrado_em > em);
/** situação do bem na data; lança 400 quando os registros se contradizem */
function situacaoDe(eventos, hoje) {
  const l = eventos.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id));
  let dentro = false, saiu = false, utilidade = [], concessoes = [];
  for (const e of l) {
    if (e.tipo === 'incorporacao') { if (dentro) throw erroHttp(400, 'em ' + br(e.data) + ' o bem já estava incorporado'); dentro = true; utilidade = []; }
    else if (e.tipo === 'utilidade_publica') { if (dentro) throw erroHttp(400, 'em ' + br(e.data) + ' o bem já estava incorporado: a utilidade pública é de imóvel que ainda não é do município'); utilidade.push(e); }
    else {
      if (!dentro) throw erroHttp(400, 'em ' + br(e.data) + ' o bem não estava incorporado');
      if (e.tipo === 'concessao') { concessoes.push(e); continue; }
      // depois daqui nenhuma concessão antiga continua valendo
      if (concessoes.some(c => vale(c, e.data))) throw erroHttp(400, 'em ' + br(e.data) + ' havia concessão em vigor: encerre a concessão antes da desincorporação');
      dentro = false; saiu = true;
    }
  }
  const c = concessoes.filter(x => vale(x, hoje)), prazos = c.map(x => x.fim).filter(Boolean).sort();
  return { situacao: dentro ? 'incorporado' : utilidade.some(x => vale(x, hoje)) ? 'utilidade_publica' : saiu ? 'desincorporado' : 'sem_registro', concedido: c.length > 0, vence_em: prazos[0] || null };
}

/** ponto ou polígono do GeoJSON (ou de uma Feature), em texto; o banco confere o resto */
function geoDe(g) {
  if (g && g.type === 'Feature') g = g.geometry;
  if (!g || !['Point', 'Polygon', 'MultiPolygon'].includes(g.type) || !Array.isArray(g.coordinates)) throw erroHttp(400, 'marque o bem no mapa: um lote, um desenho ou um ponto');
  const c = g.coordinates.flat(Infinity);
  if (!c.length || !c.every(Number.isFinite)) throw erroHttp(400, 'marque o bem no mapa: coordenadas inválidas');
  if (c.length > MAX_PONTOS * 2) throw erroHttp(400, 'polígono com vértices demais');
  return JSON.stringify({ type: g.type, coordinates: g.coordinates });
}

module.exports = { CATEGORIAS, EVENTOS, SITUACOES, COM_PRAZO, MAX_BENS, MAX_EVENTOS, MAX_DOCUMENTOS, MAX_FINALIDADES, erroHttp, dia, conferirFinalidade, conferirBem, conferirEvento, situacaoDe, geoDe };

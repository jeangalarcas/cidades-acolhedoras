/**
 * SGA — Cemitérios: regras sem banco (F185: Nova Prata NP25) · rotas em routes/cemiterios.js
 *
 * A situação do jazigo não é digitada: sai dos sepultamentos que estão nele, da capacidade informada e da concessão. A concessão temporária vale até o último dia do
 * prazo; vencida, ela é só sinalizada, porque o que fazer é da lei do município. As medidas das fileiras são as informadas por quem cadastra: o sistema não supõe nenhuma.
 */
const { limpo, erroHttp, numero } = require('./pesquisas');
const { dia } = require('./patrimonio');

const TIPOS_CEMITERIO = { municipal: 'Municipal', particular: 'Particular' };
const CONCESSOES = { perpetua: 'Perpétua', temporaria: 'Temporária' };
const PAPEIS = { proprietario: 'Proprietário', concessionario: 'Concessionário', responsavel: 'Responsável' };
const DESTINOS = { jazigo: 'Outro jazigo do município', ossario: 'Ossário', traslado: 'Traslado para outro lugar', cremacao: 'Cremação' };
const SITUACOES = { vago: 'Vago', concedido: 'Concedido, sem sepultados', ocupado: 'Ocupado', lotado: 'Lotado', interditado: 'Interditado' };
const MAX_CEMITERIOS = 100, MAX_QUADRAS = 500, MAX_JAZIGOS = 30000, MAX_SEPULTADOS = 500, MAX_FILEIRAS = 500, MAX_VALORES = 20000;

function campo(v, max, rotulo) {
  const s = limpo(v, max + 1); if (s.length > max) throw erroHttp(400, rotulo + ': até ' + max + ' caracteres');
  return s || null;
}
const vazio = v => v == null || String(v).trim() === '';
function dataDe(v, rotulo) {
  if (vazio(v)) return null;
  const d = dia(v); if (!d) throw erroHttp(400, rotulo + ': data inválida');
  return d;
}
function faixa(v, min, max, inteiro, texto) {
  let n = null; try { n = numero(v); } catch (_) {}
  if (n == null || n < min || n > max || (inteiro && !Number.isInteger(n))) throw erroHttp(400, texto);
  return n;
}

function conferirCemiterio(b) {
  b = b || {};
  const nome = limpo(b.nome, 121), tipo = String(b.tipo || ''); if (nome.length < 2 || nome.length > 120) throw erroHttp(400, 'o nome do cemitério tem de 2 a 120 caracteres');
  if (!Object.hasOwn(TIPOS_CEMITERIO, tipo)) throw erroHttp(400, 'diga se o cemitério é municipal ou particular');
  return { nome, tipo, endereco: campo(b.endereco, 200, 'endereço'), observacao: campo(b.observacao, 1000, 'observação') };
}
function conferirQuadra(b) {
  const nome = limpo((b || {}).nome, 41); if (!nome || nome.length > 40) throw erroHttp(400, 'a identificação da quadra tem de 1 a 40 caracteres');
  return { nome };
}
function conferirJazigo(b) {
  b = b || {};
  const n = limpo(b.numero, 31); if (!n || n.length > 30) throw erroHttp(400, 'o número do jazigo tem de 1 a 30 caracteres');
  const concessao = vazio(b.concessao) ? null : String(b.concessao); if (concessao && !Object.hasOwn(CONCESSOES, concessao)) throw erroHttp(400, 'tipo de concessão inválido');
  const ato = campo(b.concessao_ato, 160, 'ato da concessão'), desde = dataDe(b.concessao_desde, 'início da concessão'), ate = dataDe(b.concessao_ate, 'prazo da concessão');
  if (!concessao && (ato || desde || ate)) throw erroHttp(400, 'escolha o tipo da concessão');
  if (concessao === 'perpetua' && ate) throw erroHttp(400, 'a concessão perpétua não tem prazo');
  if (concessao === 'temporaria' && !ate) throw erroHttp(400, 'informe o prazo da concessão temporária');
  if (desde && ate && ate < desde) throw erroHttp(400, 'o prazo da concessão não pode ser antes do início');
  return { numero: n, tipo: campo(b.tipo, 40, 'tipo do jazigo'), capacidade: vazio(b.capacidade) ? null : faixa(b.capacidade, 1, 200, true, 'a capacidade é um número inteiro de 1 a 200'), interditado: b.interditado === true,
    concessao, concessao_ato: ato, concessao_desde: desde, concessao_ate: ate, observacao: campo(b.observacao, 1000, 'observação') };
}

function conferirSepultamento(b, hoje) {
  b = b || {};
  const nome = limpo(b.nome, 161); if (nome.length < 2 || nome.length > 160) throw erroHttp(400, 'o nome do falecido tem de 2 a 160 caracteres');
  const sep = dataDe(b.sepultamento, 'data do sepultamento'); if (!sep) throw erroHttp(400, 'informe a data do sepultamento');
  if (sep > hoje) throw erroHttp(400, 'a data do sepultamento está no futuro');
  const nasc = dataDe(b.nascimento, 'data de nascimento'), fal = dataDe(b.falecimento, 'data do falecimento');
  if (fal && fal > sep) throw erroHttp(400, 'o falecimento está depois do sepultamento');
  if (nasc && fal && nasc > fal) throw erroHttp(400, 'o nascimento está depois do falecimento');
  if (nasc && nasc > sep) throw erroHttp(400, 'o nascimento está depois do sepultamento');
  return { nome, nascimento: nasc, falecimento: fal, sepultamento: sep, lugar: campo(b.lugar, 40, 'lugar no jazigo'), certidao: campo(b.certidao, 80, 'certidão'), observacao: campo(b.observacao, 500, 'observação') };
}
/** a saída dos restos do jazigo (exumação) */
function conferirSaida(b, sepultamento, hoje) {
  b = b || {};
  const data = dataDe(b.data, 'data da saída'), destino = String(b.destino || ''); if (!data) throw erroHttp(400, 'informe a data da saída');
  if (data < sepultamento) throw erroHttp(400, 'a saída está antes do sepultamento');
  if (data > hoje) throw erroHttp(400, 'a data da saída está no futuro');
  if (!Object.hasOwn(DESTINOS, destino)) throw erroHttp(400, 'escolha o destino dos restos');
  const detalhe = campo(b.detalhe, 200, 'detalhe do destino'); let jazigo = null;
  if (destino === 'jazigo') { if (!/^[1-9]\d{0,14}$/.test(String(b.jazigo_id))) throw erroHttp(400, 'escolha o jazigo de destino'); jazigo = Number(b.jazigo_id); }
  if (destino === 'traslado' && !detalhe) throw erroHttp(400, 'informe para onde foi o traslado');
  return { data, destino, detalhe, jazigo_id: jazigo };
}

/** n: quantos estão sepultados no jazigo hoje */
function situacaoDe(j, n, hoje) {
  const vencida = !!j.concessao_ate && j.concessao_ate < hoje;          // só a temporária tem prazo
  const situacao = j.interditado ? 'interditado' : j.capacidade && n >= j.capacidade ? 'lotado' : n > 0 ? 'ocupado' : j.concessao && !vencida ? 'concedido' : 'vago';
  return { situacao, vencida };
}

function conferirGrade(b) {
  b = b || {};
  const g = { colunas: faixa(b.colunas, 1, MAX_FILEIRAS, true, 'informe quantos jazigos por fileira'), linhas: faixa(b.linhas, 1, MAX_FILEIRAS, true, 'informe quantas fileiras'),
    largura: faixa(b.largura, 0.2, 20, false, 'a largura do jazigo vai de 0,2 a 20 m'), comprimento: faixa(b.comprimento, 0.2, 20, false, 'o comprimento do jazigo vai de 0,2 a 20 m'),
    vao: faixa(b.vao, 0, 50, false, 'o vão entre jazigos vai de 0 a 50 m'), corredor: faixa(b.corredor, 0, 50, false, 'o corredor entre fileiras vai de 0 a 50 m'),
    prefixo: campo(b.prefixo, 20, 'prefixo') || '', primeiro: faixa(b.primeiro, 0, 999999, true, 'o primeiro número vai de 0 a 999999'), lado: String(b.lado || '') };
  if (g.colunas * g.linhas > MAX_FILEIRAS) throw erroHttp(400, 'até ' + MAX_FILEIRAS + ' jazigos por vez');
  if (!['direita', 'esquerda'].includes(g.lado)) throw erroHttp(400, 'escolha o lado das fileiras');
  return g;
}
/** os retângulos, em metros, a partir do canto a e na direção de b: [{ numero, anel }] */
function fileiras(g, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy); if (!(d > 0.01)) throw erroHttp(400, 'marque dois pontos diferentes para dar a direção da fileira');
  const ux = dx / d, uy = dy / d, s = g.lado === 'direita' ? 1 : -1, px = uy * s, py = -ux * s, l = [];
  for (let i = 0; i < g.linhas; i++) for (let k = 0; k < g.colunas; k++) {
    const x = k * (g.largura + g.vao), y = i * (g.comprimento + g.corredor), p = (m, n) => [a[0] + ux * m + px * n, a[1] + uy * m + py * n];
    l.push({ numero: g.prefixo + (g.primeiro + l.length), anel: [p(x, y), p(x + g.largura, y), p(x + g.largura, y + g.comprimento), p(x, y + g.comprimento), p(x, y)] });
  }
  return l;
}

/** ponto (se aceito) ou polígono do GeoJSON, em texto; o banco confere o resto */
function geoDe(g, ponto) {
  if (g && g.type === 'Feature') g = g.geometry;
  const falta = ponto ? 'marque o lugar no mapa: um contorno ou um ponto' : 'desenhe o contorno no mapa';
  if (!g || !['Polygon', 'MultiPolygon'].concat(ponto ? ['Point'] : []).includes(g.type) || !Array.isArray(g.coordinates)) throw erroHttp(400, falta);
  const c = g.coordinates.flat(Infinity); if (!c.length || !c.every(Number.isFinite)) throw erroHttp(400, 'coordenadas inválidas');
  if (c.length > MAX_VALORES) throw erroHttp(400, 'contorno com vértices demais');
  return JSON.stringify({ type: g.type, coordinates: g.coordinates });
}

module.exports = { TIPOS_CEMITERIO, CONCESSOES, PAPEIS, DESTINOS, SITUACOES, MAX_CEMITERIOS, MAX_QUADRAS, MAX_JAZIGOS, MAX_SEPULTADOS, MAX_FILEIRAS, erroHttp,
  conferirCemiterio, conferirQuadra, conferirJazigo, conferirSepultamento, conferirSaida, situacaoDe, conferirGrade, fileiras, geoDe };

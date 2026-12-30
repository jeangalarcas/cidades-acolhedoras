/**
 * SGA — Símbolos dos pontos e rótulos das camadas: o que se aceita gravar
 * (F047: Luiziana nº 83 a 87, Treze de Maio nº 92 a 96 · F049 e F050: Luiziana nº 95 a 109, Treze de Maio nº 104 a 118).
 *
 * Símbolo: um dos do SGA, pelo nome, ou { quadro: [x, y, largura, altura], d } com o caminho lido de um arquivo SVG. Só o caminho é guardado,
 * nunca o arquivo nem marcação. As mesmas listas estão na tela (simboloCamada.js e rotulosMapa.js), e o teste confere que são iguais.
 */
const erroHttp = (status, message) => Object.assign(new Error(message), { status });
const tem = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** nome: [como aparece na lista, caminho num quadro de 24 × 24] */
const SIMBOLOS = {
  circulo: ['Círculo', ''],
  quadrado: ['Quadrado', 'M3 3H21V21H3Z'],
  triangulo: ['Triângulo', 'M12 2L22 21H2Z'],
  losango: ['Losango', 'M12 1L23 12L12 23L1 12Z'],
  hexagono: ['Hexágono', 'M7 3H17L23 12L17 21H7L1 12Z'],
  estrela: ['Estrela', 'M12 1L15.2 8.6L23 9.2L17 14.4L18.9 22L12 17.8L5.1 22L7 14.4L1 9.2L8.8 8.6Z'],
  cruz: ['Cruz', 'M9 2H15V9H22V15H15V22H9V15H2V9H9Z'],
  xis: ['X', 'M5 2L12 9L19 2L22 5L15 12L22 19L19 22L12 15L5 22L2 19L9 12L2 5Z'],
  seta: ['Seta', 'M12 1L21 12H15V23H9V12H3Z'],
  marcador: ['Marcador', 'M12 23C12 23 4 14.5 4 9A8 8 0 0 1 20 9C20 14.5 12 23 12 23ZM12 5.5A3.5 3.5 0 0 0 12 12.5A3.5 3.5 0 0 0 12 5.5Z'],
  bandeira: ['Bandeira', 'M4 1H6.5V3H21L17 8L21 13H6.5V23H4Z'],
  casa: ['Casa', 'M12 2L23 12H20V22H14V15H10V22H4V12H1Z'],
  predio: ['Prédio', 'M5 1H19V23H14V18H10V23H5ZM8 4V7H11V4ZM13 4V7H16V4ZM8 9V12H11V9ZM13 9V12H16V9Z'],
  escola: ['Escola', 'M12 3L24 9L12 15L0 9ZM5 13L12 16.5L19 13V18L12 21.5L5 18Z'],
  saude: ['Saúde', 'M12 1A11 11 0 0 0 12 23A11 11 0 0 0 12 1ZM10 5H14V10H19V14H14V19H10V14H5V10H10Z'],
  arvore: ['Árvore', 'M12 1A7.5 7.5 0 0 1 14 15.7V23H10V15.7A7.5 7.5 0 0 1 12 1Z'],
  gota: ['Gota', 'M12 1C12 1 4.5 11 4.5 15.5A7.5 7.5 0 0 0 19.5 15.5C19.5 11 12 1 12 1Z'],
  raio: ['Raio', 'M14 1L4 14H11L9 23L20 9H13Z'],
  alerta: ['Alerta', 'M12 1L24 22H0ZM10.8 8V15H13.2V8ZM10.8 17V19.4H13.2V17Z'],
};
const CAMINHO = /^M[MLHVCSQTAZmlhvcsqtaz0-9 ,.eE+-]{0,3999}$/;
const quadroCerto = q => Array.isArray(q) && q.length === 4 && q.every(v => typeof v === 'number' && Math.abs(v) <= 1e5) && q[2] > 0 && q[3] > 0;
const proprio = s => !!s && typeof s === 'object' && quadroCerto(s.quadro) && typeof s.d === 'string' && CAMINHO.test(s.d);

function conferirSimbolo(s) {
  if (s == null) return null;
  if (typeof s === 'string' && tem(SIMBOLOS, s)) return s;          // 'circulo' também: é como a pessoa volta ao círculo onde a camada tem outro símbolo
  if (proprio(s)) return { quadro: s.quadro, d: s.d };
  throw erroHttp(400, 'símbolo não aceito (use um dos símbolos do sistema ou um arquivo SVG de formas simples, com até 4.000 caracteres de desenho)');
}
/** o caminho, o centro e o lado do quadro de um símbolo; nulo: o ponto é um círculo */
function forma(s) {
  if (proprio(s)) return { d: s.d, cx: s.quadro[0] + s.quadro[2] / 2, cy: s.quadro[1] + s.quadro[3] / 2, lado: Math.max(s.quadro[2], s.quadro[3]) };
  return typeof s === 'string' && tem(SIMBOLOS, s) && SIMBOLOS[s][1] ? { d: SIMBOLOS[s][1], cx: 12, cy: 12, lado: 24 } : null;
}

/** 'cor'; 'sim' (verdadeiro ou falso); lista: os textos aceitos; { de, ate, inteiro }: número */
const ROTULO = {
  campo: 'campo', cor: 'cor', contorno: 'cor', contornoLargura: { de: 0, ate: 6 }, fundo: 'sim', tamanho: { de: 6, ate: 40 },
  familia: ['padrao', 'arial', 'verdana', 'estreita', 'serifa', 'maquina'], negrito: 'sim', italico: 'sim', alinhar: ['esquerda', 'centro', 'direita'],
  ancora: ['centro', 'esquerda', 'direita', 'cima', 'baixo', 'cima-esquerda', 'cima-direita', 'baixo-esquerda', 'baixo-direita'],
  giro: ['tela', 'linha'], angulo: { de: -180, ate: 180 }, largura: { de: 0, ate: 400 }, letras: { de: -2, ate: 20 }, linhas: { de: 0.8, ate: 3 },
  dx: { de: -200, ate: 200 }, dy: { de: -200, ate: 200 }, zmin: { de: 0, ate: 24, inteiro: true }, zmax: { de: 0, ate: 24, inteiro: true }, colisao: ['evitar', 'sobrepor'],
};
/** o rótulo de uma camada (nulo: sem rótulo); semCampo: só a aparência, com o campo guardado à parte (estilos por usuário) */
function conferirRotulo(r, semCampo) {
  if (r === null && !semCampo) return null;
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw erroHttp(400, 'rótulo: envie um objeto');
  const o = {};
  for (const k of Object.keys(r)) {
    const t = tem(ROTULO, k) && !(semCampo && k === 'campo') ? ROTULO[k] : null, v = r[k];
    if (!t) throw erroHttp(400, 'opção de rótulo desconhecida: ' + k.slice(0, 30));
    const vale = t === 'campo' ? typeof v === 'string' && v.length <= 200 && !/[\u0000-\u001f]/.test(v)
      : t === 'cor' ? typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) : t === 'sim' ? typeof v === 'boolean' : Array.isArray(t) ? t.includes(v)
        : typeof v === 'number' && v >= t.de && v <= t.ate && (!t.inteiro || Number.isInteger(v));
    if (!vale) throw erroHttp(400, 'valor não aceito no rótulo, em ' + k + (t.de != null ? ' (de ' + t.de + ' a ' + t.ate + ')' : ''));
    o[k] = t === 'cor' ? v.toLowerCase() : v;
  }
  if (!semCampo && !o.campo) throw erroHttp(400, 'escolha o campo do rótulo');
  if (o.zmin > o.zmax) throw erroHttp(400, 'faixa de zoom do rótulo invertida');
  return o;
}

module.exports = { SIMBOLOS, ROTULO, conferirSimbolo, forma, conferirRotulo };

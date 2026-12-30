/**
 * SGA — API de integração, para outros sistemas da prefeitura consultarem o cadastro (F138; Nova Prata NP49: "webservices para o sistema de aprovação de projetos
 * consultar os dados cadastrais georreferenciados") · rotas em routes/integracao.js
 *
 * OPERACOES é a única lista: dela saem as rotas, a conferência dos parâmetros e o documento OpenAPI 3.1 (https://spec.openapis.org/oas/v3.1.0.html), para a
 * documentação não se afastar do que a API faz. Só leitura. Nunca sai dado pessoal: proprietários, campos do BIC (menos a medida da testada), anexos e a
 * observação das edificações ficam de fora.
 */
const crypto = require('crypto');
const { limpo, erroHttp } = require('./pesquisas');
const { dia } = require('./patrimonio');

const PREFIXO = 'sgaapi_', POR_MINUTO = 120, MAX_CHAVES = 20, MAX_PAGINA = 500;

/* ── chave: só o resumo SHA-256 fica no banco ──────────────────────────── */
const novaChave = () => PREFIXO + crypto.randomBytes(32).toString('base64url');
const resumo = c => crypto.createHash('sha256').update(String(c)).digest('hex');
/** a chave dos cabeçalhos X-SGA-Chave ou Authorization (Bearer, ou a senha do acesso básico, que é o que os programas de SIG sabem mandar); nunca do endereço, que fica em registros de acesso */
function chaveDe(req) {
  const h = req.headers || {}, x = h['x-sga-chave'], m = /^(Bearer|Basic)\s+(\S+)$/i.exec(h.authorization || ''), a = m ? (/^basic$/i.test(m[1]) ? Buffer.from(m[2], 'base64').toString().replace(/^[^:]*:/, '') : m[2]) : '', c = typeof x === 'string' && x.trim() ? x.trim() : a;
  return c.startsWith(PREFIXO) && /^[A-Za-z0-9_-]{43}$/.test(c.slice(PREFIXO.length)) ? c : null;
}
function conferirChave(b, hoje) {
  b = b || {};
  const sistema = limpo(b.sistema, 81); if (sistema.length < 2 || sistema.length > 80) throw erroHttp(400, 'informe o nome do sistema que vai usar a chave (de 2 a 80 caracteres)');
  let valida_ate = null;
  if (b.valida_ate != null && b.valida_ate !== '') { valida_ate = dia(b.valida_ate); if (!valida_ate || valida_ate < hoje) throw erroHttp(400, 'a validade tem de ser uma data de hoje em diante'); }
  return { sistema, valida_ate, atributos: b.atributos === true };
}
/** limite por janela: devolve 0 (pode) ou os segundos que faltam */
function limitador(maximo, janela) {
  const m = new Map();
  return (id, agora) => {
    let j = m.get(id); if (!j || agora - j.desde >= janela) { if (m.size > 5000) m.clear(); m.set(id, j = { desde: agora, n: 0 }); }
    return ++j.n <= maximo ? 0 : Math.ceil((j.desde + janela - agora) / 1000);
  };
}

/* ── parâmetros ────────────────────────────────────────────────────────── */
const inteiro = (min, max) => v => (/^\d{1,15}$/.test(v) && +v >= min && +v <= max ? +v : undefined);
const grau = lim => v => (/^-?\d{1,3}(\.\d+)?$/.test(v) && Math.abs(+v) <= lim ? +v : undefined);
const texto = v => (v.length <= 60 ? v : undefined);
const PAR = {
  limite: { le: inteiro(1, MAX_PAGINA), padrao: 100, schema: { type: 'integer', minimum: 1, maximum: MAX_PAGINA, default: 100 }, description: 'Feições por página.' },
  apos: { le: inteiro(0, 1e15), padrao: 0, schema: { type: 'integer', minimum: 0, default: 0 }, description: 'Continua depois deste id: use o valor de "proximo" da página anterior.' },
  bbox: { le: v => { const b = v.split(',').map(x => grau(180)(x.trim())); return b.length === 4 && b.every(x => x !== undefined) && b[0] < b[2] && b[1] < b[3] && b[1] >= -90 && b[3] <= 90 ? b : undefined; },
    schema: { type: 'string', example: '-51.36,-29.24,-51.34,-29.22' }, description: 'Só as feições que tocam o retângulo: oeste,sul,leste,norte, em graus.' },
  inscricao: { le: texto, schema: { type: 'string', maxLength: 60 }, description: 'Inscrição imobiliária. Pontos, traços e espaços não contam.' },
  cod_lote: { le: texto, schema: { type: 'string', maxLength: 60 }, description: 'Código do lote. Pontos, traços e espaços não contam.' },
  lon: { le: grau(180), obrigatorio: true, schema: { type: 'number', minimum: -180, maximum: 180 }, description: 'Longitude, em graus (SIRGAS 2000).' },
  lat: { le: grau(90), obrigatorio: true, schema: { type: 'number', minimum: -90, maximum: 90 }, description: 'Latitude, em graus (SIRGAS 2000).' },
  cnae: { le: v => (/^[\d./-]{7,10}(,[\d./-]{7,10}){0,9}$/.test(v) ? v : undefined), schema: { type: 'string', example: '4711-3/02' }, description: 'Uma ou mais atividades (subclasse CNAE), separadas por vírgula, para saber se a zona permite.' },
};
const PAGINA = ['limite', 'apos', 'bbox'];
const OPERACOES = [
  { caminho: '/situacao', id: 'situacao', resumo: 'Confere a chave e diz quantas feições o cadastro tem', parametros: [], resposta: 'Situacao' },
  { caminho: '/lotes', id: 'listarLotes', resumo: 'Lotes, por inscrição, código ou área do mapa', parametros: [...PAGINA, 'inscricao', 'cod_lote'], resposta: 'Lotes', camada: 'lotes' },
  { caminho: '/lotes/ponto', id: 'loteNoPonto', resumo: 'O lote em um ponto do mapa, com medidas, quadra e zonas', parametros: ['lon', 'lat'], resposta: 'Lote' },
  { caminho: '/lotes/{id}', id: 'obterLote', resumo: 'Um lote, com medidas, quadra e zonas', parametros: [], resposta: 'Lote' },
  { caminho: '/lotes/{id}/viabilidade', id: 'viabilidadeDoLote', resumo: 'Parâmetros urbanísticos da zona, o que ainda cabe edificar e as atividades permitidas', parametros: ['cnae'], resposta: 'Viabilidade' },
  { caminho: '/lotes/{id}/edificacoes', id: 'edificacoesDoLote', resumo: 'Edificações dentro do lote', parametros: [], resposta: 'Edificacoes' },
  { caminho: '/quadras', id: 'listarQuadras', resumo: 'Quadras', parametros: PAGINA, resposta: 'Quadras', camada: 'quadras' },
  { caminho: '/logradouros', id: 'listarLogradouros', resumo: 'Eixos de logradouro', parametros: PAGINA, resposta: 'Logradouros', camada: 'logradouros' },
  { caminho: '/edificacoes', id: 'listarEdificacoes', resumo: 'Edificações (unidades imobiliárias)', parametros: PAGINA, resposta: 'Edificacoes', camada: 'edificacoes' },
  { caminho: '/zonas', id: 'listarZonas', resumo: 'Zoneamento', parametros: PAGINA, resposta: 'Zonas', camada: 'zonas' },
];
/** campos de cada camada: os que saem na API, e só eles */
const CAMPOS = { lotes: ['inscricao', 'cod_lote'], quadras: ['nome', 'situacao'], logradouros: ['nome', 'tipo', 'situacao'], edificacoes: ['inscricao', 'cadastro', 'unidade', 'face_quadra', 'numero_predial', 'situacao', 'pavimentos'], zonas: ['sigla', 'nome'] };

function lerParametros(op, query) {
  const r = {};
  for (const k of Object.keys(query || {})) if (!op.parametros.includes(k)) throw erroHttp(400, 'parâmetro desconhecido: ' + limpo(k, 30));
  for (const k of op.parametros) {
    const p = PAR[k], v = query[k];
    if (v == null || v === '') { if (p.obrigatorio) throw erroHttp(400, 'informe ' + k); if (p.padrao !== undefined) r[k] = p.padrao; continue; }
    const x = typeof v === 'string' ? p.le(v.trim()) : undefined; if (x === undefined) throw erroHttp(400, k + ' inválido: ' + p.description);
    r[k] = x;
  }
  return r;
}

/* ── documento OpenAPI ─────────────────────────────────────────────────── */
const T = (type, description) => Object.assign({ type }, description ? { description } : {}), NT = d => T(['string', 'null'], d), NN = d => T(['number', 'null'], d), ref = n => ({ $ref: '#/components/schemas/' + n });
const obj = (properties, livres) => ({ type: 'object', properties, required: Object.keys(properties).filter(k => !(livres || []).includes(k)), additionalProperties: false });
const GEO = { type: ['object', 'null'], description: 'Geometria GeoJSON, em graus, SIRGAS 2000 (EPSG:4674).' };
const feicao = (props, livres) => obj({ type: { const: 'Feature' }, id: T('integer'), geometry: GEO, properties: obj(props, livres) });
const lista = n => obj({ type: { const: 'FeatureCollection' }, features: { type: 'array', items: ref(n) }, proximo: { type: ['integer', 'null'], description: 'Id para o parâmetro "apos" da próxima página; null na última.' } });
const ROT = { inscricao: 'Inscrição imobiliária', cod_lote: 'Código do lote', cadastro: 'Cadastro imobiliário', face_quadra: 'Face de quadra', numero_predial: 'Número predial', sigla: 'Sigla da zona', situacao: 'Situação' };
const daCamada = c => Object.assign(Object.fromEntries(CAMPOS[c].map(k => [k, NT(ROT[k])])), { atualizado_em: { type: 'string', format: 'date-time' }, atributos: { type: 'object', description: 'Os demais atributos importados pela prefeitura. Só com chave que os inclua.' } });
const ZONA = obj({ sigla: T('string'), nome: NT(), area_m2: T('number'), pct: T('number', 'Parte do lote dentro da zona, em %.') });
function openapi(base) {
  const sch = {
    Erro: obj({ erro: T('string', 'O que houve, em português.') }),
    Situacao: obj({ sistema: T('string', 'O nome dado à chave.'), cod_ibge: T('integer'), valida_ate: NT('Até quando a chave vale (AAAA-MM-DD); null sem prazo.'), atributos: T('boolean', 'A chave inclui os demais atributos importados.'), feicoes: { type: 'object', additionalProperties: { type: ['integer', 'null'] }, description: 'Número de feições por camada; null quando a camada não está habilitada.' } }),
    Lote: feicao(Object.assign(daCamada('lotes'), { area_m2: T('number', 'Área no plano UTM do epsg_medidas.'), perimetro_m: T('number'), epsg_medidas: T('integer'), quadra: NT('Nome da quadra'), zonas: { type: 'array', items: ZONA }, testada: obj({ valor_m: NN(), origem: { enum: ['bic', 'geometria', null], description: 'bic: medida informada no cadastro; geometria: estimada pelo desenho.' }, logradouro: NT() }) }), ['atributos']),
    Viabilidade: { type: 'object', description: 'O mesmo resultado da consulta de viabilidade do SGA. Vale o que a prefeitura cadastrou em cada zona.', required: ['emitida_em', 'lote', 'zonas', 'zona', 'edificacao', 'parcelamento', 'atividades', 'avisos'],
      properties: { emitida_em: { type: 'string', format: 'date-time' }, lote: { type: 'object' }, zonas: { type: 'array', items: ZONA }, zona: { type: ['object', 'null'], description: 'A zona que cobre a maior parte do lote, com os parâmetros e a base legal.' }, edificacao: { type: ['object', 'null'] }, parcelamento: { type: ['object', 'null'] }, atividades: { type: 'array', items: { type: 'object' } }, avisos: { type: 'array', items: T('string') } } },
  };
  for (const [c, um, muitos] of [['lotes', 'LoteDaLista', 'Lotes'], ['quadras', 'Quadra', 'Quadras'], ['logradouros', 'Logradouro', 'Logradouros'], ['edificacoes', 'Edificacao', 'Edificacoes'], ['zonas', 'Zona', 'Zonas']]) { sch[um] = feicao(daCamada(c), ['atributos']); sch[muitos] = lista(um); }
  const e = d => ({ description: d, content: { 'application/json': { schema: ref('Erro') } } });
  return {
    openapi: '3.1.0',
    info: { title: 'SGA — API de integração do cadastro territorial', version: '1.0.0', description: 'Consulta, somente leitura, dos dados cadastrais georreferenciados do município por outros sistemas da prefeitura, como o de aprovação de projetos. A chave é criada pelo administrador do município no SGA e vale só para ele. Não há dado pessoal. Limite: ' + POR_MINUTO + ' pedidos por minuto por chave. Coordenadas em graus, SIRGAS 2000 (EPSG:4674).' },
    servers: [{ url: base + '/api/integracao/v1/{ibge}', variables: { ibge: { default: '4307906', description: 'Código IBGE do município, com 7 dígitos.' } } }],
    security: [{ chave: [] }],
    paths: Object.fromEntries(OPERACOES.map(o => [o.caminho, { get: {
      operationId: o.id, summary: o.resumo,
      parameters: (o.caminho.includes('{id}') ? [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 }, description: 'Id do lote, como vem na lista.' }] : []).concat(o.parametros.map(k => ({ name: k, in: 'query', required: !!PAR[k].obrigatorio, schema: PAR[k].schema, description: PAR[k].description }))),
      responses: Object.assign({ 200: { description: 'Certo', content: { 'application/json': { schema: ref(o.resposta) } } }, 400: { $ref: '#/components/responses/Pedido' }, 401: { $ref: '#/components/responses/Chave' }, 403: { $ref: '#/components/responses/Inativo' } }, /ponto|\{id\}/.test(o.caminho) ? { 404: { $ref: '#/components/responses/NaoAchado' } } : {}, { 429: { $ref: '#/components/responses/Limite' } }),
    } }])),
    components: { securitySchemes: { chave: { type: 'apiKey', in: 'header', name: 'X-SGA-Chave', description: 'Também aceita Authorization: Bearer com a mesma chave.' } }, schemas: sch,
      responses: { Pedido: e('Parâmetro ou município inválido'), Chave: e('Chave que falta, inválida, vencida ou revogada'), Inativo: e('O projeto do município está inativo'), NaoAchado: e('Lote não encontrado'), Limite: Object.assign(e('Pedidos demais: espere os segundos do cabeçalho Retry-After'), { headers: { 'Retry-After': { schema: { type: 'integer' } } } }) } },
  };
}

module.exports = { PREFIXO, POR_MINUTO, MAX_CHAVES, OPERACOES, CAMPOS, erroHttp, novaChave, resumo, chaveDe, conferirChave, limitador, lerParametros, openapi };

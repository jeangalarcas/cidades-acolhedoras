/**
 * SGA — SINTER / CIB: regras que não dependem do banco nem da rede (F140: Planalto nº 216 e 217; Nova Prata NP53)
 *
 * Fontes oficiais (lidas em 22/12/2026), e só elas:
 * • Manual Operacional da API de Unidades Imobiliárias (UI) do Módulo Urbano do Sinter — Receita Federal / Serpro:
 *   https://docs.receitafederal.gov.br/sinter/literal/ (modelo de dados, exemplos de requisição, fluxo, domínios, apêndice 1).
 * • Comunicado 001 v6 "Orientações pós-adesão" (Receita Federal): quatro modalidades de integração e os dois ambientes.
 * • Manual de importação da DOI (Receita Federal), tópico 4: regra de formação e do dígito verificador do código CIB.
 * • IN RFB nº 2.030/2021, art. 4º: código CIB com 7 caracteres alfanuméricos e 1 dígito verificador ("AAAAAAA-D").
 *
 * O que o manual NÃO define (e por isso este módulo não inventa):
 * • a tabela "Tipo de Logradouro" (311 códigos) não está embutida aqui: o administrador liga cada tipo de logradouro do
 *   cadastro do município ao código oficial (de/para), consultando a página do manual;
 * • o nome do campo da data do valor de mercado diverge entre a página do modelo (dataUltVlrMercado) e o exemplo
 *   (dataUltValorMercado): o campo não é enviado;
 * • os blocos Titular, ServicoRegistroImovel, CartorioNotas, ITBI e DadosGeo são opcionais e não são enviados nesta etapa
 *   (nenhum dado pessoal sai do SGA para o Sinter).
 *
 * A unidade imobiliária (UI) enviada é o LOTE do cadastro, identificado pela inscrição imobiliária. Cada campo da UI vem da
 * fonte que o administrador escolher (correspondência): coluna do lote, atributo importado, campo do BIC, valor fixo, ou um
 * valor que o SGA mede no próprio cadastro (área do lote no plano UTM, logradouro mais próximo, bairro pela posição).
 */
const erro = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const vazio = v => v == null || (typeof v === 'string' && v.trim() === '');
const semAcento = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** chave do de/para: sem acento, sem caixa, espaços juntos */
const chaveDePara = v => semAcento(v).toUpperCase().replace(/\s+/g, ' ').trim();

const LIDO_EM = '2026-12-22';
const MANUAL = 'https://docs.receitafederal.gov.br/sinter/literal/';
const CONSULTA_OFICIAL = 'https://www.gov.br/pt-br/servicos/consultar-imoveis-no-sinter';

/* ── ambientes (Comunicado 001 v6 e Apêndice 1 do manual) ───────────────────── */
const AMBIENTES = {
  teste: { nome: 'Testes Prefeituras', base: 'https://api.receitafederal.gov.br/prr-sinter', token: 'https://api.receitafederal.gov.br/prr-sinter/v1/keycloak/oidc/token',
    tela: 'https://servicos.receitafederal.gov.br/servico/gerir-imoveis-teste/#/inicio' },
  producao: { nome: 'Produção', base: 'https://api.sinter.receitafederal.gov.br', token: 'https://api.sinter.receitafederal.gov.br/v1/keycloak/oidc/token',
    tela: 'https://servicos.receitafederal.gov.br/servico/consultar-gerir-imoveis/' },
};
const MAX_POR_CHAMADA = 200;          // "no máximo 200 UIs por chamada" (inclusão de múltiplas UIs)

/* ── código CIB (IN RFB nº 2.030/2021, art. 4º; manual de importação da DOI, tópico 4) ── */
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';      // base 32 de Crockford: sem I, L, O e U
const VALOR = Object.fromEntries([...ALFABETO].map((c, i) => [c, i]));
const PESOS_NUM = [8, 7, 6, 5, 4, 3, 2], PESOS_ALFA = [4, 3, 9, 5, 7, 1, 8];
/** tira máscara e traduz o que a decodificação aceita (minúsculas; I e L valem 1; O vale 0); null se não é um código de 8 caracteres do alfabeto */
function cibLimpo(v) {
  if (v == null) return null;
  const s = String(v).trim().toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return s.length === 8 && [...s].every(c => c in VALOR) ? s : null;
}
/** dígito verificador dos 7 primeiros caracteres */
function cibDv(sete) {
  const s = String(sete);
  if (s.length !== 7 || ![...s].every(c => c in VALOR)) return null;
  if (/^\d{7}$/.test(s)) {                                   // só dígitos: módulo 11, pesos 8 a 2; resto 0 ou 1 dá 0
    const r = [...s].reduce((t, c, i) => t + Number(c) * PESOS_NUM[i], 0) % 11;
    return r < 2 ? '0' : String(11 - r);
  }
  return ALFABETO[[...s].reduce((t, c, i) => t + VALOR[c] * PESOS_ALFA[i], 0) % 31];      // módulo 31, pesos 4,3,9,5,7,1,8
}
/** { cib (8 caracteres, sem hífen), dv_ok } ou null quando nem o formato serve */
function cibConferido(v) { const s = cibLimpo(v); return s ? { cib: s, dv_ok: cibDv(s.slice(0, 7)) === s[7] } : null; }
const cibFormatado = c => (c && String(c).length === 8 ? String(c).slice(0, 7) + '-' + String(c)[7] : c || '');

/* ── domínios do manual (tabelas curtas, lidas em LIDO_EM) ─────────────────── */
const DOMINIOS = {
  tipoImovel: { 1: 'Territorial (sem edificação)', 2: 'Predial (com edificação)', 3: 'Bem imóvel de características especiais' },
  tpArquitetonico: { 1: 'Casa', 2: 'Apartamento', 3: 'Vaga de garagem', 4: 'Laje', 5: 'Sala', 6: 'Conjunto de salas', 7: 'Loja', 8: 'Sobreloja', 9: 'Estacionamento', 10: 'Barraco', 11: 'Galpão' },
  destinacaoImovel: { 1: 'Residencial', 2: 'Comercial', 3: 'Prestação de serviço', 4: 'Industrial', 5: 'Educacional', 6: 'Lazer', 7: 'Desportos', 8: 'Religioso', 9: 'Institucional', 10: 'Transporte',
    11: 'Comunicação', 12: 'Saúde', 13: 'Hotelaria', 14: 'Uso misto', 15: 'Urbano com destinação rural', 16: 'Bem de uso comum do povo', 17: 'Saneamento', 99: 'Não Residencial' },
  padraoConstrutivo: { 1: 'Popular', 2: 'Baixo', 3: 'Normal', 4: 'Alto', 5: 'Luxo' },
};
/** códigos de falha do Sinter (descrição resumida; o texto oficial está na página "Códigos de Falhas" do manual) */
const FALHAS = {
  '0001': 'campo obrigatório ausente', '0002': 'campo com formato inadequado', '0003': 'campo com tamanho fora do permitido', '0004': 'código inexistente na tabela de domínio',
  '0005': 'conteúdo do campo não aceito', '0006': 'UI já cadastrada no Sinter', '0007': 'UI não localizada no Sinter', '0008': 'CIB não corresponde à inscrição imobiliária',
  '0009': 'a situação atual da UI impede a alteração', '0010': 'campo preenchido de forma imprópria', '0011': 'para o tipo de imóvel informado, tipo arquitetônico e área construída devem ficar vazios',
  '0012': 'para o tipo de imóvel informado, tipo arquitetônico e área construída são exigidos', '0013': 'para o tipo de imóvel informado, o BICE é exigido', '0014': 'com temBairro verdadeiro, o bairro é exigido',
  '0015': 'para o tipo de imóvel informado, a destinação é exigida', '0016': 'JSON com campo inválido ou estrutura incorreta', '0099': 'erro técnico no processamento da UI',
  '0101': 'campos com preenchimento incompatível entre si', '0102': 'campo com formato inválido', '0103': 'campo com tamanho inválido', '0104': 'código não encontrado na tabela de domínio',
  '0105': 'valor inválido no campo', '0106': 'dígito verificador do CPF/CNPJ incorreto', '0107': 'data em formato inválido', '0108': 'grupo de campos incompleto ou inválido',
  '0109': 'ponto de lote não encontrado no município', '0110': 'polígono de lote não encontrado no município',
};
const JA_CADASTRADA = '0006';

/* ── modelo de dados da UI (página "Modelo de Dados (Payload)") ─────────────
 * quando: 'sempre' obrigatório · 'opcional' · ou, por tipoImovel (1 territorial, 2 predial, 3 especial): 'obrigatorio' | 'opcional' | 'vazio' (não se informa) */
const CAMPOS = [
  { campo: 'inscricaoImobiliaria', bloco: 'DadosGeraisImovel', rotulo: 'Inscrição imobiliária', tipo: 'texto', max: 45, quando: 'sempre' },
  { campo: 'tipoImovel', bloco: 'DadosGeraisImovel', rotulo: 'Tipo do imóvel', tipo: 'codigo', dominio: 'tipoImovel', quando: 'sempre' },
  { campo: 'tpArquitetonico', bloco: 'DadosGeraisImovel', rotulo: 'Tipo arquitetônico', tipo: 'codigo', dominio: 'tpArquitetonico', quando: { 1: 'vazio', 2: 'obrigatorio', 3: 'opcional' } },
  { campo: 'destinacaoImovel', bloco: 'DadosGeraisImovel', rotulo: 'Destinação do imóvel', tipo: 'codigo', dominio: 'destinacaoImovel', quando: { 1: 'opcional', 2: 'obrigatorio', 3: 'obrigatorio' } },
  { campo: 'areaTerreno', bloco: 'DadosGeraisImovel', rotulo: 'Área do terreno (m²)', tipo: 'decimal', inteiros: 12, casas: 4, quando: 'sempre' },
  { campo: 'areaConstruida', bloco: 'DadosGeraisImovel', rotulo: 'Área construída (m²)', tipo: 'decimal', inteiros: 12, casas: 4, quando: { 1: 'vazio', 2: 'obrigatorio', 3: 'opcional' } },
  { campo: 'anoConstrutivo', bloco: 'DadosGeraisImovel', rotulo: 'Ano de construção', tipo: 'ano', quando: { 1: 'vazio', 2: 'opcional', 3: 'opcional' } },
  { campo: 'valorVenal', bloco: 'DadosGeraisImovel', rotulo: 'Valor venal', tipo: 'decimal', inteiros: 18, casas: 2, quando: 'opcional' },
  { campo: 'dtUltimoValorVenal', bloco: 'DadosGeraisImovel', rotulo: 'Data do último valor venal', tipo: 'data', quando: 'opcional' },
  { campo: 'valorRefMercado', bloco: 'DadosGeraisImovel', rotulo: 'Valor de referência de mercado', tipo: 'decimal', inteiros: 18, casas: 2, quando: 'opcional' },
  { campo: 'padraoConstrutivo', bloco: 'DadosGeraisImovel', rotulo: 'Padrão construtivo', tipo: 'codigo', dominio: 'padraoConstrutivo', quando: 'opcional' },
  { campo: 'qtdGaragem', bloco: 'DadosGeraisImovel', rotulo: 'Vagas de garagem', tipo: 'inteiro', digitos: 3, quando: 'opcional' },
  { campo: 'temPiscina', bloco: 'DadosGeraisImovel', rotulo: 'Tem piscina', tipo: 'booleano', quando: 'opcional' },
  { campo: 'bice', bloco: 'DadosGeraisImovel', rotulo: 'BICE (bem de características especiais)', tipo: 'codigo', digitos: 4, quando: { 1: 'opcional', 2: 'opcional', 3: 'obrigatorio' } },
  { campo: 'temBairro', bloco: 'DadosGeraisImovel', rotulo: 'O imóvel tem bairro', tipo: 'booleano', quando: 'sempre' },
  { campo: 'areaPrivativa', bloco: 'AreaConstruidaCompl', rotulo: 'Área privativa (m²)', tipo: 'decimal', inteiros: 12, casas: 4, quando: { 1: 'vazio', 2: 'opcional', 3: 'opcional' } },
  { campo: 'areaComum', bloco: 'AreaConstruidaCompl', rotulo: 'Área comum (m²)', tipo: 'decimal', inteiros: 12, casas: 4, quando: { 1: 'vazio', 2: 'opcional', 3: 'opcional' } },
  { campo: 'fraIdeal', bloco: 'AreaConstruidaCompl', rotulo: 'Fração ideal', tipo: 'decimal', inteiros: 1, casas: 4, quando: { 1: 'vazio', 2: 'opcional', 3: 'opcional' } },
  { campo: 'tipoLogradouro', bloco: 'EnderecoImovel', rotulo: 'Tipo de logradouro (código)', tipo: 'codigo', digitos: 4, quando: 'sempre' },
  { campo: 'nomeLogradouro', bloco: 'EnderecoImovel', rotulo: 'Nome do logradouro', tipo: 'texto', max: 300, quando: 'sempre' },
  { campo: 'numeroImovel', bloco: 'EnderecoImovel', rotulo: 'Número', tipo: 'texto', max: 8, quando: 'opcional' },
  { campo: 'complNroImovel', bloco: 'EnderecoImovel', rotulo: 'Complemento do número', tipo: 'texto', max: 30, quando: 'opcional' },
  { campo: 'complEndereco', bloco: 'EnderecoImovel', rotulo: 'Complemento do endereço', tipo: 'texto', max: 30, quando: 'opcional' },
  { campo: 'bairro', bloco: 'EnderecoImovel', rotulo: 'Bairro', tipo: 'texto', max: 30, quando: 'bairro' },       // obrigatório quando temBairro = true
  { campo: 'cep', bloco: 'EnderecoImovel', rotulo: 'CEP', tipo: 'cep', quando: 'sempre' },
];
const POR_CAMPO = Object.fromEntries(CAMPOS.map(c => [c.campo, c]));

/* ── fontes da correspondência ─────────────────────────────────────────────── */
const COLUNAS = { inscricao: 'Inscrição imobiliária do lote', cod_lote: 'Código do lote' };
const SGA = {
  area_lote: 'Área do lote medida no plano UTM (SIRGAS 2000)', logradouro_nome: 'Nome do eixo de logradouro mais próximo do lote (até 80 m)',
  logradouro_tipo: 'Tipo do eixo de logradouro mais próximo do lote (até 80 m)', bairro_nome: 'Nome do bairro que contém o lote', tem_bairro: 'Sim, quando o lote está dentro de um bairro cadastrado',
};
const FONTES = ['coluna', 'atributo', 'bic', 'fixo', 'sga'];
const MAX_DEPARA = 400;

/** confere e limpa a correspondência gravada pelo administrador; camposBic = campos ativos e NÃO sensíveis do BIC do lote */
function conferirCorrespondencia(entrada, camposBic) {
  const bic = new Set((camposBic || []).map(c => c.chave)), sai = {};
  for (const [campo, bruto] of Object.entries(obj(entrada))) {
    const def = POR_CAMPO[campo]; if (!def) throw erro('campo desconhecido na correspondência: ' + String(campo).slice(0, 40));
    if (campo === 'inscricaoImobiliaria') continue;                           // sempre a inscrição do lote (ver abaixo)
    const e = obj(bruto), fonte = String(e.fonte || '');
    if (!fonte) continue;                                                     // campo sem fonte: não é enviado
    if (!FONTES.includes(fonte)) throw erro(def.rotulo + ': fonte inválida');
    let chave = e.chave == null ? '' : String(e.chave).trim();
    if (fonte === 'coluna' && !(chave in COLUNAS)) throw erro(def.rotulo + ': coluna do lote inválida');
    if (fonte === 'sga' && !(chave in SGA)) throw erro(def.rotulo + ': valor medido pelo SGA inválido');
    if (fonte === 'atributo' && !/^[^\u0000-\u001f]{1,80}$/.test(chave)) throw erro(def.rotulo + ': informe o nome do atributo do lote');
    if (fonte === 'bic' && !bic.has(chave)) throw erro(def.rotulo + ': campo do BIC inexistente, desativado ou restrito (campo restrito não pode ser enviado)');
    if (fonte === 'fixo') {
      if (chave === '' || chave.length > 300) throw erro(def.rotulo + ': informe o valor fixo (até 300 caracteres)');
      if (e.depara == null) { const r = converter(def, chave); if (r.erro) throw erro(def.rotulo + ': o valor fixo "' + chave.slice(0, 40) + '" ' + r.erro); }
    }
    const item = { fonte, chave };
    if (e.depara != null) {
      if (def.tipo !== 'codigo' && def.tipo !== 'booleano') throw erro(def.rotulo + ': o de/para só vale para campos de código ou de sim/não');
      const pares = Object.entries(obj(e.depara)); if (pares.length > MAX_DEPARA) throw erro(def.rotulo + ': de/para com mais de ' + MAX_DEPARA + ' linhas');
      const dp = {};
      for (const [de, para] of pares) {
        const k = chaveDePara(de); if (!k) throw erro(def.rotulo + ': linha do de/para sem o valor do cadastro');
        if (k in dp) throw erro(def.rotulo + ': "' + k.slice(0, 40) + '" aparece mais de uma vez no de/para');
        const v = def.tipo === 'booleano' ? booleano(para) : codigo(para, def);
        if (v.erro) throw erro(def.rotulo + ': de/para de "' + k.slice(0, 40) + '": ' + v.erro);
        dp[k] = v.valor;
      }
      if (pares.length) item.depara = dp;
    }
    sai[campo] = item;
  }
  // a UI é identificada pela inscrição imobiliária do lote: é por ela que o SGA confere repetições e liga o CIB devolvido ao lote
  sai.inscricaoImobiliaria = { fonte: 'coluna', chave: 'inscricao' };
  return sai;
}
/** o que falta para a correspondência poder montar uma UI: campos sempre obrigatórios sem fonte */
function faltasDaCorrespondencia(corr) { const c = obj(corr); return CAMPOS.filter(d => d.quando === 'sempre' && !c[d.campo]).map(d => d.campo); }
/** fontes que a consulta ao banco precisa trazer */
function fontesUsadas(corr) {
  const u = { sga: new Set(), bic: false, atributos: false };
  Object.values(obj(corr)).forEach(e => { if (e.fonte === 'sga') u.sga.add(e.chave); if (e.fonte === 'bic') u.bic = true; if (e.fonte === 'atributo') u.atributos = true; });
  return u;
}

/* ── conversões (cada uma devolve { valor } ou { erro }) ──────────────────── */
function numero(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let s = String(v).trim().replace(/^R\$\s*/i, '');
  if (/^\d{1,3}\.\d{3}$/.test(s)) return NaN;                                   // "1.234": milhar ou decimal? não dá para saber
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');     // 1.234,56 · 1.234.567 · 1234,5
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
function decimal(v, def) {
  const n = numero(v);
  if (!(n >= 0)) return { erro: 'não é um número válido (sem sinal; com vírgula decimal, ou com ponto decimal e sem ponto de milhar)' };
  const r = Math.round(n * 10 ** def.casas) / 10 ** def.casas;
  if (Math.trunc(r) >= 10 ** def.inteiros) return { erro: 'passa de ' + def.inteiros + ' dígitos antes da vírgula' };
  return { valor: r };
}
function inteiro(v, digitos) {
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : '') : String(v).trim();
  if (!/^\d+$/.test(s) || s.replace(/^0+(?=\d)/, '').length > digitos) return { erro: 'não é um número inteiro de até ' + digitos + ' dígitos' };
  return { valor: Number(s) };
}
function codigo(v, def) {
  const i = inteiro(v, def.digitos || 4);
  if (i.erro || i.valor < 1) return { erro: 'não é um código (número inteiro maior que zero)' };
  if (def.dominio && !(i.valor in DOMINIOS[def.dominio])) return { erro: 'código ' + i.valor + ' fora da tabela "' + def.rotulo + '" do manual do Sinter lida em ' + LIDO_EM.split('-').reverse().join('/') };
  return { valor: i.valor };
}
function booleano(v) {
  if (typeof v === 'boolean') return { valor: v };
  const s = chaveDePara(v);
  if (['SIM', 'S', 'TRUE', 'VERDADEIRO', '1'].includes(s)) return { valor: true };
  if (['NAO', 'N', 'FALSE', 'FALSO', '0'].includes(s)) return { valor: false };
  return { erro: 'não é sim nem não' };
}
function data(v) {
  let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (br) s = br[3] + '-' + br[2] + '-' + br[1];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.slice(0, 10));
  if (!m || s.length > 10 && !/^\d{4}-\d{2}-\d{2}T/.test(s)) return { erro: 'não é uma data (AAAA-MM-DD ou DD/MM/AAAA)' };
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return { erro: 'data inexistente' };
  return { valor: m[0] };
}
function texto(v, max) {
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > max) return { erro: 'tem ' + s.length + ' caracteres; o Sinter aceita até ' + max };
  return { valor: s };
}
function converter(def, v) {
  switch (def.tipo) {
    case 'texto': return texto(v, def.max);
    case 'codigo': return codigo(v, def);
    case 'decimal': return decimal(v, def);
    case 'inteiro': return inteiro(v, def.digitos);
    case 'ano': { const i = inteiro(v, 4); return i.erro || i.valor < 1000 ? { erro: 'não é um ano de 4 dígitos' } : i; }
    case 'booleano': return booleano(v);
    case 'data': return data(v);
    case 'cep': { const d = String(v).replace(/\D/g, ''); return d.length === 8 && /^[\d.\s-]+$/.test(String(v).trim()) ? { valor: d } : { erro: 'não é um CEP de 8 dígitos' }; }
  }
  return { erro: 'tipo desconhecido' };
}

/* ── montagem da UI de um lote ─────────────────────────────────────────────── */
/** valor bruto de um campo na fonte escolhida; lote = { inscricao, cod_lote, atributos, bic, sga: { area_lote, logradouro_nome, … } } */
function bruto(lote, e) {
  switch (e.fonte) {
    case 'coluna': return lote[e.chave];
    case 'atributo': return obj(lote.atributos)[e.chave];
    case 'bic': return obj(lote.bic)[e.chave];
    case 'fixo': return e.chave;
    case 'sga': return obj(lote.sga)[e.chave];
  }
}
const ehZero = v => !vazio(v) && numero(v) === 0;
/**
 * Monta a UI de um lote pela correspondência e confere as regras do modelo de dados.
 * → { ui: { DadosGeraisImovel, AreaConstruidaCompl?, EnderecoImovel }, problemas: [{ campo, texto }], avisos: [{ campo, texto }] }
 * Com qualquer problema a UI não é enviada nem entra no arquivo.
 */
function montarUi(lote, corr) {
  const c = obj(corr), val = {}, problemas = [], avisos = [];
  const p = (campo, t) => problemas.push({ campo, texto: POR_CAMPO[campo].rotulo + ': ' + t });
  if (lote.repetida > 1) p('inscricaoImobiliaria', 'a inscrição "' + String(lote.inscricao).slice(0, 45) + '" está em ' + lote.repetida + ' lotes do cadastro (o Sinter identifica a unidade pela inscrição)');
  for (const def of CAMPOS) {
    const e = c[def.campo]; if (!e) continue;
    let b = bruto(lote, e);
    if (vazio(b) || (typeof def.quando === 'object' && ehZero(b))) continue;      // zero em campo que só existe com edificação vale como vazio
    if (e.depara) {
      const k = chaveDePara(b);
      if (!(k in e.depara)) { p(def.campo, 'o valor "' + String(b).slice(0, 60) + '" do cadastro não tem correspondência no de/para'); continue; }
      val[def.campo] = e.depara[k]; continue;
    }
    const r = converter(def, b);
    if (r.erro) p(def.campo, '"' + String(b).slice(0, 60) + '" ' + r.erro); else val[def.campo] = r.valor;
  }
  const tipo = val.tipoImovel, temErro = campo => problemas.some(x => x.campo === campo);
  for (const def of CAMPOS) {
    const q = def.quando, tem = def.campo in val;
    let regra = typeof q === 'string' ? q : tipo ? q[tipo] : null;
    if (regra === 'bairro') regra = val.temBairro === true ? 'obrigatorio' : val.temBairro === false ? 'vazio_calado' : 'opcional';
    if ((regra === 'sempre' || regra === 'obrigatorio') && !tem && !temErro(def.campo)) {
      p(def.campo, !c[def.campo] ? 'sem fonte na correspondência' : regra === 'sempre' ? 'obrigatório e está vazio no cadastro'
        : def.campo === 'bairro' ? 'obrigatório quando o imóvel tem bairro, e está vazio' : 'obrigatório para imóvel do tipo ' + tipo + ' (' + DOMINIOS.tipoImovel[tipo] + '), e está vazio');
    } else if (regra === 'vazio' && tem) {                 // territorial: tipo arquitetônico, área construída, ano e áreas complementares não se informam
      p(def.campo, 'não se informa para imóvel territorial (tipo 1), e o cadastro traz "' + val[def.campo] + '"');
    } else if (regra === 'vazio_calado' && tem) { delete val[def.campo]; avisos.push({ campo: def.campo, texto: 'Bairro não enviado: o imóvel está marcado como sem bairro.' }); }
  }
  if (val.areaTerreno === 0) p('areaTerreno', 'área igual a zero');                       // conferência do SGA: o manual só diz que é obrigatória
  if (val.anoConstrutivo != null && val.anoConstrutivo > new Date().getFullYear()) p('anoConstrutivo', 'ano ' + val.anoConstrutivo + ' ainda não chegou');
  const ui = {};
  for (const def of CAMPOS) if (def.campo in val) (ui[def.bloco] = ui[def.bloco] || {})[def.campo] = val[def.campo];
  return { ui, problemas, avisos };
}
/** linha do arquivo de envio: {"ui": {...}, "operacao": "I"} (serviço de recepção de UIs por arquivo) */
const linhaArquivo = ui => JSON.stringify({ ui, operacao: 'I' });
/** corpo NDJSON da inclusão de múltiplas UIs: uma UI por linha, compacta, UTF-8 */
const ndjson = uis => uis.map(u => JSON.stringify(u)).join('\n') + '\n';

/* ── leitura das respostas do Sinter ───────────────────────────────────────── */
const str = (v, max) => (v == null ? null : String(v).slice(0, max));
function falhasDe(item) {
  return (Array.isArray(item && item.camposInvalidos) ? item.camposInvalidos : []).slice(0, 60).map(f => {
    const id = f && f.idFalha != null ? String(f.idFalha).padStart(4, '0').slice(0, 8) : null;
    return { campo: str(f && f.campo, 80), codigo: id, erro: str(f && f.erro, 300), descricao: id && FALHAS[id] ? FALHAS[id] : null };
  });
}
/** um item da resposta de inclusão → { efetivado, inscricao, cib, dv_ok, situacao, id, mensagem, falhas, ja_cadastrada } */
function lerItemInclusao(item) {
  const it = obj(item), u = obj(it.uiIncluida), c = obj(u.cib), conf = cibConferido(c.valor), falhas = falhasDe(it);
  return { efetivado: !!conf, inscricao: str(u.inscricaoImobiliaria, 45), cib: conf ? conf.cib : null, dv_ok: conf ? conf.dv_ok : null, situacao: str(c.situacao, 40),
    cib_recusado: !conf && c.valor != null ? str(c.valor, 40) : null, id: str(it.id, 80), mensagem: str(it.mensagem, 300), falhas, ja_cadastrada: falhas.some(f => f.codigo === JA_CADASTRADA) };
}
/** resposta da inclusão (uma UI: objeto; várias: lista) → lista de itens lidos, na ordem em que vieram */
function lerInclusao(corpo) { return (Array.isArray(corpo) ? corpo : [corpo]).map(lerItemInclusao); }
/** resposta da consulta de uma UI (por CIB ou por município e inscrição) → { cib, dv_ok, situacao, inscricao, dados } ou null */
function lerConsulta(corpo) {
  const o = obj(corpo), c = obj(o.Cib), conf = cibConferido(c.valor);
  if (!conf) return null;
  const dados = {};
  for (const def of CAMPOS) { const v = obj(o[def.bloco])[def.campo]; if (v != null && typeof v !== 'object') dados[def.campo] = v; }
  return { cib: conf.cib, dv_ok: conf.dv_ok, situacao: str(c.situacao, 40), inscricao: str(obj(o.DadosGeraisImovel).inscricaoImobiliaria, 45), dados };
}
/** compara, campo a campo, a UI montada pelo SGA com os dados devolvidos pelo Sinter (Planalto nº 216) */
function comparar(ui, dadosSinter) {
  const igual = (a, b) => (a == null && b == null) || (typeof a === 'number' || typeof b === 'number' ? Math.abs(Number(a) - Number(b)) < 0.00005 : String(a).trim().toUpperCase() === String(b).trim().toUpperCase());
  return CAMPOS.map(def => { const a = obj(obj(ui)[def.bloco])[def.campo], b = obj(dadosSinter)[def.campo]; return { campo: def.campo, rotulo: def.rotulo, sga: a == null ? null : a, sinter: b == null ? null : b, igual: igual(a, b) }; })
    .filter(l => l.sga != null || l.sinter != null);
}

module.exports = {
  LIDO_EM, MANUAL, CONSULTA_OFICIAL, AMBIENTES, MAX_POR_CHAMADA, ALFABETO, DOMINIOS, FALHAS, JA_CADASTRADA, CAMPOS, POR_CAMPO, COLUNAS, SGA, FONTES, MAX_DEPARA,
  cibLimpo, cibDv, cibConferido, cibFormatado, chaveDePara, conferirCorrespondencia, faltasDaCorrespondencia, fontesUsadas,
  numero, bruto, converter, montarUi, linhaArquivo, ndjson, lerInclusao, lerItemInclusao, lerConsulta, comparar, erro,
};

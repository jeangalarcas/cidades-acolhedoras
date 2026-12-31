/**
 * SGA — BIC e pessoas do cadastro imobiliário: conferência dos dados (server/cadastroPessoas.js)
 * Funções puras (sem banco): CPF e CNPJ (inclusive o CNPJ com letras, emitido desde julho de 2026:
 * módulo 11 com o valor de cada caractere igual ao código ASCII menos 48), pessoa, definição dos
 * campos do BIC e valores do BIC.
 */
const erro = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const txt = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

const soDoc = s => String(s == null ? '' : s).toUpperCase().replace(/[^0-9A-Z]/g, '');
function cpfValido(d) {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === +d[9] && dv(10) === +d[10];
}
function cnpjValido(c) {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^0{14}$/.test(c)) return false;
  const val = ch => ch.charCodeAt(0) - 48;
  const dv = n => { let s = 0, p = 2; for (let i = n - 1; i >= 0; i--) { s += val(c[i]) * p; p = p === 9 ? 2 : p + 1; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) === +c[12] && dv(13) === +c[13];
}
function formatarDoc(d) {
  if (!d) return '';
  return d.length === 11 ? d.replace(/^(.{3})(.{3})(.{3})(.{2})$/, '$1.$2.$3-$4') : d.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
}

/** Confere os dados de uma pessoa. Devolve o objeto limpo ou lança Error (status 400). */
function conferirPessoa(c) {
  c = c || {};
  const tipo = String(c.tipo || '').toUpperCase();
  if (tipo !== 'F' && tipo !== 'J') throw erro('informe se é pessoa física (F) ou jurídica (J)');
  const nome = txt(c.nome, 200); if (nome.length < 2) throw erro('informe o nome (pelo menos 2 letras)');
  let cpf_cnpj = soDoc(c.cpf_cnpj) || null;
  if (cpf_cnpj) {
    if (tipo === 'F' && !cpfValido(cpf_cnpj)) throw erro('CPF inválido: confira os números');
    if (tipo === 'J' && !cnpjValido(cpf_cnpj)) throw erro('CNPJ inválido: confira os caracteres');
  }
  const email = txt(c.email, 160).toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw erro('e-mail inválido');
  return { tipo, nome, cpf_cnpj, email, telefone: txt(c.telefone, 40) || null, endereco: txt(c.endereco, 300) || null, observacao: txt(c.observacao, 500) || null };
}

/* ── BIC: definição dos campos ──────────────────────────────────────────── */
const ENTIDADES = ['lote', 'edificacao', 'secao'];
const TIPOS = ['texto', 'numero', 'data', 'lista', 'simnao'];
const MAX_CAMPOS = 300;          // o boletim de um município real passa de 200 campos (60 até 31/12/2026)
function chaveDe(rotulo) {
  const k = String(rotulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'c_$1').slice(0, 40);
  return /^[a-z][a-z0-9_]{1,39}$/.test(k) ? k : null;
}
/** Confere a lista de campos enviada pelo administrador. Devolve a lista limpa ou lança Error (status 400). */
function conferirCampos(lista) {
  if (!Array.isArray(lista) || lista.length > MAX_CAMPOS) throw erro('envie a lista de campos (até ' + MAX_CAMPOS + ')');
  const vistos = new Set();
  return lista.map((c, i) => {
    const n = i + 1;
    if (!c || typeof c !== 'object') throw erro('campo ' + n + ' inválido');
    const rotulo = txt(c.rotulo, 80); if (!rotulo) throw erro('campo ' + n + ': informe o nome do campo');
    const chave = c.chave ? String(c.chave) : chaveDe(rotulo);
    if (!chave || !/^[a-z][a-z0-9_]{1,39}$/.test(chave)) throw erro('campo “' + rotulo + '”: o nome precisa ter letras');
    if (vistos.has(chave)) throw erro('campo “' + rotulo + '” repetido'); vistos.add(chave);
    const tipo = String(c.tipo || ''); if (!TIPOS.includes(tipo)) throw erro('campo “' + rotulo + '”: tipo inválido');
    let opcoes = [];
    if (tipo === 'lista') {
      opcoes = [...new Set((Array.isArray(c.opcoes) ? c.opcoes : String(c.opcoes || '').split(/[;\n]/)).map(o => txt(o, 80)).filter(Boolean))];
      if (opcoes.length < 2 || opcoes.length > 40) throw erro('campo “' + rotulo + '”: a lista precisa de 2 a 40 opções');
    }
    return { chave, rotulo, grupo: txt(c.grupo, 60) || 'Geral', tipo, opcoes, obrigatorio: !!c.obrigatorio, sensivel: !!c.sensivel, ordem: n, ativo: c.ativo !== false };
  });
}

/**
 * Confere os valores do BIC contra os campos ativos.
 *   campos: definição (linhas de cad_bic_campos); novos: { chave: valor } enviado; atuais: valores já gravados;
 *   podeSensivel: o usuário vê dados pessoais (administrador ou técnico responsável).
 * Quem não vê dados pessoais não altera campo sensível: o valor gravado é mantido como está.
 * Devolve os valores a gravar ou lança Error (400 ou 403).
 */
function conferirValores(campos, novos, atuais, podeSensivel) {
  if (!novos || typeof novos !== 'object' || Array.isArray(novos)) throw erro('valores inválidos');
  const ativos = campos.filter(c => c.ativo), porChave = new Map(ativos.map(c => [c.chave, c]));
  for (const k of Object.keys(novos)) {
    const c = porChave.get(k); if (!c) throw erro('campo desconhecido no BIC: ' + String(k).slice(0, 40));
    if (c.sensivel && !podeSensivel) throw erro('o campo “' + c.rotulo + '” é restrito ao administrador e aos técnicos responsáveis', 403);
  }
  const out = {}; atuais = atuais || {};
  for (const c of ativos) {
    if (c.sensivel && !podeSensivel) { if (atuais[c.chave] != null) out[c.chave] = atuais[c.chave]; continue; }
    let v = Object.prototype.hasOwnProperty.call(novos, c.chave) ? novos[c.chave] : atuais[c.chave];
    if (typeof v === 'string') v = v.trim();
    if (v == null || v === '') { if (c.obrigatorio) throw erro('preencha o campo “' + c.rotulo + '”'); continue; }
    if (c.tipo === 'texto') { v = txt(v, 500); if (!v) { if (c.obrigatorio) throw erro('preencha o campo “' + c.rotulo + '”'); continue; } }
    else if (c.tipo === 'numero') {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
      if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw erro('“' + c.rotulo + '”: informe um número'); v = n;
    } else if (c.tipo === 'data') {
      const s = String(v), d = new Date(s + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw erro('“' + c.rotulo + '”: data inválida'); v = s;
    } else if (c.tipo === 'lista') {
      if (!(c.opcoes || []).includes(String(v))) throw erro('“' + c.rotulo + '”: escolha uma das opções da lista'); v = String(v);
    } else if (c.tipo === 'simnao') {
      if (v === true || v === 'sim' || v === 'true') v = true; else if (v === false || v === 'nao' || v === 'não' || v === 'false') v = false; else throw erro('“' + c.rotulo + '”: informe sim ou não');
    }
    out[c.chave] = v;
  }
  return out;
}
/** Tira dos campos e dos valores o que é sensível, para quem não é técnico responsável. */
function semSensiveis(campos, valores) {
  const livres = campos.filter(c => !c.sensivel), v = {};
  livres.forEach(c => { if (valores && valores[c.chave] != null) v[c.chave] = valores[c.chave]; });
  return { campos: livres, valores: v, restritos: campos.length - livres.length };
}

/* Modelo sugerido para o BIC do lote: ponto de partida que o administrador ajusta (não é dado de nenhum município). */
const MODELO_LOTE = [
  { rotulo: 'Testada principal (m)', grupo: 'Medidas', tipo: 'numero' },
  { rotulo: 'Testada secundária (m)', grupo: 'Medidas', tipo: 'numero' },
  { rotulo: 'Número predial', grupo: 'Localização', tipo: 'texto' },
  { rotulo: 'Bairro', grupo: 'Localização', tipo: 'texto' },
  { rotulo: 'Loteamento', grupo: 'Localização', tipo: 'texto' },
  { rotulo: 'Situação na quadra', grupo: 'Terreno', tipo: 'lista', opcoes: ['Meio de quadra', 'Esquina', 'Encravado', 'Vila', 'Gleba'] },
  { rotulo: 'Topografia', grupo: 'Terreno', tipo: 'lista', opcoes: ['Plano', 'Aclive', 'Declive', 'Irregular'] },
  { rotulo: 'Solo', grupo: 'Terreno', tipo: 'lista', opcoes: ['Firme', 'Alagadiço', 'Rochoso', 'Arenoso'] },
  { rotulo: 'Ocupação', grupo: 'Uso', tipo: 'lista', opcoes: ['Edificado', 'Não edificado', 'Em construção', 'Em ruínas'] },
  { rotulo: 'Uso', grupo: 'Uso', tipo: 'lista', opcoes: ['Residencial', 'Comercial', 'Industrial', 'Serviços', 'Misto', 'Institucional', 'Sem uso'] },
  { rotulo: 'Patrimônio', grupo: 'Uso', tipo: 'lista', opcoes: ['Particular', 'Público municipal', 'Público estadual', 'Público federal', 'Religioso'] },
  { rotulo: 'Muro ou cerca', grupo: 'Benfeitorias', tipo: 'simnao' },
  { rotulo: 'Calçada', grupo: 'Benfeitorias', tipo: 'simnao' },
  { rotulo: 'Data da vistoria', grupo: 'Vistoria', tipo: 'data' },
  { rotulo: 'Observações', grupo: 'Vistoria', tipo: 'texto' },
];

/** Modelo sugerido de BIC da edificação (unidade imobiliária): dados prediais usuais. O administrador pode mudar tudo. */
const MODELO_EDIFICACAO = [
  { rotulo: 'Área construída (m²)', grupo: 'Medidas', tipo: 'numero' },
  { rotulo: 'Ano de construção', grupo: 'Construção', tipo: 'numero' },
  { rotulo: 'Tipo de construção', grupo: 'Construção', tipo: 'lista', opcoes: ['Alvenaria', 'Madeira', 'Mista', 'Metálica', 'Pré-moldado'] },
  { rotulo: 'Padrão construtivo', grupo: 'Construção', tipo: 'lista', opcoes: ['Alto', 'Normal', 'Baixo', 'Popular'] },
  { rotulo: 'Estado de conservação', grupo: 'Construção', tipo: 'lista', opcoes: ['Ótimo', 'Bom', 'Regular', 'Ruim'] },
  { rotulo: 'Cobertura', grupo: 'Construção', tipo: 'lista', opcoes: ['Telha cerâmica', 'Fibrocimento', 'Metálica', 'Laje', 'Outra'] },
  { rotulo: 'Uso', grupo: 'Uso', tipo: 'lista', opcoes: ['Residencial', 'Comercial', 'Industrial', 'Serviços', 'Misto', 'Institucional', 'Sem uso'] },
  { rotulo: 'Ocupação', grupo: 'Uso', tipo: 'lista', opcoes: ['Própria', 'Alugada', 'Cedida', 'Vaga'] },
  { rotulo: 'Habite-se', grupo: 'Licenciamento', tipo: 'simnao' },
  { rotulo: 'Alvará de construção', grupo: 'Licenciamento', tipo: 'texto' },
  { rotulo: 'Data da vistoria', grupo: 'Vistoria', tipo: 'data' },
  { rotulo: 'Observações', grupo: 'Vistoria', tipo: 'texto' },
];

/** Seção (face de quadra): o que serve a quem tem frente para ela. Sugestão de partida, como os outros modelos. */
const MODELO_SECAO = [
  { rotulo: 'Pavimentação', grupo: 'Via', tipo: 'lista', opcoes: ['Asfalto', 'Paralelepípedo', 'Bloco de concreto', 'Cascalho', 'Terra', 'Outra'] },
  { rotulo: 'Meio-fio', grupo: 'Via', tipo: 'simnao' },
  { rotulo: 'Passeio público', grupo: 'Via', tipo: 'simnao' },
  { rotulo: 'Rede de água', grupo: 'Serviços', tipo: 'simnao' },
  { rotulo: 'Rede de esgoto', grupo: 'Serviços', tipo: 'simnao' },
  { rotulo: 'Drenagem pluvial', grupo: 'Serviços', tipo: 'simnao' },
  { rotulo: 'Iluminação pública', grupo: 'Serviços', tipo: 'simnao' },
  { rotulo: 'Coleta de lixo', grupo: 'Serviços', tipo: 'simnao' },
];

module.exports = { MODELO_SECAO, soDoc, cpfValido, cnpjValido, formatarDoc, conferirPessoa, conferirCampos, conferirValores, semSensiveis, chaveDe, ENTIDADES, TIPOS, MAX_CAMPOS, MODELO_LOTE, MODELO_EDIFICACAO };

/**
 * SGA — Metadados das camadas do geoportal, no Perfil de Metadados Geoespaciais do Brasil, Perfil MGB 2.0 (F012; Nova Prata NP55)
 *
 * Perfil: IBGE e DSG, 2021 (https://biblioteca.ibge.gov.br/visualizacao/livros/liv101802.pdf). XML: ISO 19115-3 (espaços de nomes mdb/2.0, os do GeoNetwork que a INDE usa).
 * O que é obrigatório no perfil e só o município sabe (resumo, data, situação, responsável, restrição) é escrito pelo administrador; sem isso o XML não sai, e o que
 * falta é dito. Código, idioma, abrangência, sistema de referência e formatos vêm do próprio sistema.
 */
const { limpo, erroHttp } = require('./pesquisas');
const { dia } = require('./patrimonio');

/* listas controladas do perfil: [código, nome em português]. Só as que cabem a uma camada vetorial */
const CATEGORIAS = [['farming', 'Agricultura e pecuária'], ['biota', 'Biota'], ['boundaries', 'Limites'], ['climatologyMeteorologyAtmosphere', 'Clima e atmosfera'], ['economy', 'Economia'], ['elevation', 'Altimetria'], ['environment', 'Meio ambiente'], ['geoscientificInformation', 'Geociências'], ['health', 'Saúde'],
  ['inlandWaters', 'Águas interiores'], ['location', 'Localização'], ['planningCadastre', 'Planejamento e cadastro'], ['society', 'Sociedade'], ['structure', 'Edificações e estruturas'], ['transportation', 'Transporte'], ['utilitiesCommunication', 'Infraestrutura e comunicação'], ['disaster', 'Desastres']];
const SITUACOES = [['completed', 'Concluído'], ['onGoing', 'Atualização contínua'], ['underDevelopment', 'Em desenvolvimento'], ['planned', 'Planejado'], ['historicalArchive', 'Arquivo histórico'], ['obsolete', 'Obsoleto'], ['superseded', 'Substituído']];
const TIPOS_DATA = [['creation', 'Criação'], ['publication', 'Publicação'], ['revision', 'Revisão']];
const FREQUENCIAS = [['continual', 'Contínua'], ['daily', 'Diária'], ['weekly', 'Semanal'], ['monthly', 'Mensal'], ['quarterly', 'Trimestral'], ['biannually', 'Semestral'], ['annually', 'Anual'], ['asNeeded', 'Quando necessário'], ['irregular', 'Irregular']];
const RESTRICOES = [['unrestricted', 'Sem restrição'], ['licence', 'Licença'], ['copyright', 'Direito autoral'], ['otherRestrictions', 'Outras restrições']];
const LISTAS = { categoria: CATEGORIAS, situacao: SITUACOES, data_tipo: TIPOS_DATA, frequencia: FREQUENCIAS, restricao: RESTRICOES };
/** a categoria das camadas do cadastro; das outras, quem sabe é o município */
const CATEGORIA_DE = { zonas: 'planningCadastre', bairros: 'boundaries', quadras: 'planningCadastre', lotes: 'planningCadastre', edificacoes: 'structure', logradouros: 'transportation' };

const texto = (v, max, nome) => { if (v == null || v === '') return null; if (typeof v !== 'string') throw erroHttp(400, nome + ': informe um texto'); const s = v.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/ {2,}/g, ' ').trim(); if (s.length > max) throw erroHttp(400, nome + ': até ' + max + ' caracteres'); return s || null; };
const daLista = (v, k, nome) => { if (v == null || v === '') return null; if (!LISTAS[k].some(x => x[0] === v)) throw erroHttp(400, nome + ': opção inválida'); return v; };
/** o que vale para todas as camadas: quem responde e como se pode usar */
function conferirGeral(b) {
  b = b || {}; const email = texto(b.email, 120, 'e-mail'); if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) throw erroHttp(400, 'e-mail inválido');
  const o = { organizacao: texto(b.organizacao, 160, 'responsável'), email, telefone: texto(b.telefone, 40, 'telefone'), restricao: daLista(b.restricao, 'restricao', 'restrição de uso'), uso: texto(b.uso, 1000, 'condições de uso') };
  if (o.restricao && o.restricao !== 'unrestricted' && !o.uso) throw erroHttp(400, 'com restrição, escreva as condições de uso'); return o;
}
function conferirCamada(b) {
  b = b || {}; let data = null; if (b.data != null && b.data !== '') { data = dia(b.data); if (!data) throw erroHttp(400, 'data inválida'); }
  let escala = null; if (b.escala != null && b.escala !== '') { escala = Number(b.escala); if (!Number.isInteger(escala) || escala < 1 || escala > 1e8) throw erroHttp(400, 'escala: informe só o denominador, como 1000'); }
  const palavras = b.palavras == null ? [] : b.palavras; if (!Array.isArray(palavras) || palavras.length > 20) throw erroHttp(400, 'palavras-chave: até 20');
  return { resumo: texto(b.resumo, 4000, 'resumo'), data, data_tipo: daLista(b.data_tipo, 'data_tipo', 'tipo da data') || 'creation', situacao: daLista(b.situacao, 'situacao', 'situação'), categoria: daLista(b.categoria, 'categoria', 'categoria'), frequencia: daLista(b.frequencia, 'frequencia', 'frequência'),
    escala, linhagem: texto(b.linhagem, 4000, 'origem dos dados'), palavras: [...new Set(palavras.map(p => limpo(p, 60)).filter(Boolean))] };
}
/** o que ainda falta para o perfil, em português. c: a camada dos geosserviços; d: o que está gravado dela; g: o geral */
function faltas(c, d, g) {
  return [[g.organizacao, 'responsável'], [g.restricao, 'restrição de uso'], [d.resumo || c.resumo, 'resumo'], [d.data, 'data'], [d.situacao, 'situação'], [d.categoria || CATEGORIA_DE[c.nome], 'categoria'], [c.caixa, 'abrangência (a camada está vazia)']].filter(x => !x[0]).map(x => x[1]);
}
const nomeDe = (k, v) => (LISTAS[k].find(x => x[0] === v) || [])[1] || null;
/** os metadados para ler, na página */
function resumo(c, d, g) {
  const cat = d.categoria || CATEGORIA_DE[c.nome];
  return { resumo: d.resumo || c.resumo || null, data: d.data || null, data_tipo: d.data ? nomeDe('data_tipo', d.data_tipo) : null, situacao: nomeDe('situacao', d.situacao), categoria: nomeDe('categoria', cat), frequencia: nomeDe('frequencia', d.frequencia), escala: d.escala || null, linhagem: d.linhagem || null, palavras: d.palavras || [],
    responsavel: g.organizacao || null, email: g.email || null, telefone: g.telefone || null, restricao: nomeDe('restricao', g.restricao), uso: g.uso || null };
}

/* ── o XML ─────────────────────────────────────────────────────────────── */
const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ' ').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = 'http://standards.iso.org/iso/19115/', B = I + '-3/', NS = { mdb: '2.0', cit: '2.0', gco: '1.0', gex: '1.0', lan: '1.0', mcc: '1.0', mco: '1.0', mmi: '1.0', mrd: '1.0', mri: '1.0', mrl: '2.0', mrs: '1.0' };
const LISTA = I + 'resources/Codelists/cat/codelists.xml#', cod = (el, valor) => { const t = el.split(':')[1]; return '<' + el + ' codeList="' + LISTA + t + '" codeListValue="' + valor + '">' + valor + '</' + el + '>'; };
const S = v => '<gco:CharacterString>' + esc(v) + '</gco:CharacterString>', el = (n, v) => (v == null ? '' : '<' + n + '>' + v + '</' + n + '>'), citacao = (t, resto) => '<cit:CI_Citation><cit:title>' + S(t) + '</cit:title>' + (resto || '') + '</cit:CI_Citation>';
const data = (v, tipo) => '<cit:CI_Date><cit:date>' + (v.length > 10 ? '<gco:DateTime>' + v + '</gco:DateTime>' : '<gco:Date>' + v + '</gco:Date>') + '</cit:date><cit:dateType>' + cod('cit:CI_DateTypeCode', tipo) + '</cit:dateType></cit:CI_Date>';
const FORMATOS = ['GeoJSON (RFC 7946)', 'GML 3.2.1 (ISO 19136)', 'GML 3.1.1', 'ESRI Shapefile', 'KML 2.2', 'CSV com geometria em WKT'];
/** m: { id, criado_em, atualizado_em (ISO) }; url: { ows, pagina } */
function xml(c, d, g, m, url) {
  const r = '<cit:CI_Responsibility><cit:role>' + cod('cit:CI_RoleCode', 'pointOfContact') + '</cit:role><cit:party><cit:CI_Organisation><cit:name>' + S(g.organizacao) + '</cit:name>' + (g.email || g.telefone ? '<cit:contactInfo><cit:CI_Contact>' + (g.telefone ? '<cit:phone><cit:CI_Telephone><cit:number>' + S(g.telefone) + '</cit:number></cit:CI_Telephone></cit:phone>' : '') +
    (g.email ? '<cit:address><cit:CI_Address><cit:electronicMailAddress>' + S(g.email) + '</cit:electronicMailAddress></cit:CI_Address></cit:address>' : '') + '</cit:CI_Contact></cit:contactInfo>' : '') + '</cit:CI_Organisation></cit:party></cit:CI_Responsibility>';
  const idioma = '<lan:PT_Locale><lan:language>' + cod('lan:LanguageCode', 'por') + '</lan:language><lan:country>' + cod('lan:CountryCode', 'BRA') + '</lan:country><lan:characterEncoding>' + cod('lan:MD_CharacterSetCode', 'utf8') + '</lan:characterEncoding></lan:PT_Locale>';
  const grau = (n, v) => '<gex:' + n + '><gco:Decimal>' + +Number(v).toFixed(6) + '</gco:Decimal></gex:' + n + '>', b = c.caixa, linha = (u, prot, nome) => '<mrd:onLine><cit:CI_OnlineResource><cit:linkage>' + S(u) + '</cit:linkage><cit:protocol>' + S(prot) + '</cit:protocol><cit:name>' + S(nome) + '</cit:name></cit:CI_OnlineResource></mrd:onLine>';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<mdb:MD_Metadata ' + Object.entries(NS).map(([k, v]) => 'xmlns:' + k + '="' + B + k + '/' + v + '"').join(' ') + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="' + B + 'mdb/2.0 ' + B + 'mds/2.0/mds.xsd">' +
    '<mdb:metadataIdentifier><mcc:MD_Identifier><mcc:code>' + S(m.id) + '</mcc:code></mcc:MD_Identifier></mdb:metadataIdentifier><mdb:defaultLocale>' + idioma + '</mdb:defaultLocale><mdb:metadataScope><mdb:MD_MetadataScope><mdb:resourceScope>' + cod('mcc:MD_ScopeCode', 'dataset') + '</mdb:resourceScope></mdb:MD_MetadataScope></mdb:metadataScope>' +
    '<mdb:contact>' + r + '</mdb:contact><mdb:dateInfo>' + data(m.criado_em, 'creation') + '</mdb:dateInfo><mdb:dateInfo>' + data(m.atualizado_em, 'revision') + '</mdb:dateInfo><mdb:metadataStandard>' + citacao('ISO 19115-1:2014') + '</mdb:metadataStandard><mdb:metadataProfile>' + citacao('Perfil MGB 2.0') + '</mdb:metadataProfile>' +
    '<mdb:referenceSystemInfo><mrs:MD_ReferenceSystem><mrs:referenceSystemIdentifier><mcc:MD_Identifier><mcc:code>' + S('4674') + '</mcc:code><mcc:codeSpace>' + S('EPSG') + '</mcc:codeSpace></mcc:MD_Identifier></mrs:referenceSystemIdentifier></mrs:MD_ReferenceSystem></mdb:referenceSystemInfo>' +
    '<mdb:identificationInfo><mri:MD_DataIdentification><mri:citation>' + citacao(c.titulo, '<cit:date>' + data(d.data, d.data_tipo) + '</cit:date>') + '</mri:citation><mri:abstract>' + S(d.resumo || c.resumo) + '</mri:abstract><mri:status>' + cod('mcc:MD_ProgressCode', d.situacao) + '</mri:status><mri:pointOfContact>' + r + '</mri:pointOfContact>' +
    '<mri:spatialRepresentationType>' + cod('mcc:MD_SpatialRepresentationTypeCode', 'vector') + '</mri:spatialRepresentationType>' + (d.escala ? '<mri:spatialResolution><mri:MD_Resolution><mri:equivalentScale><mri:MD_RepresentativeFraction><mri:denominator><gco:Integer>' + d.escala + '</gco:Integer></mri:denominator></mri:MD_RepresentativeFraction></mri:equivalentScale></mri:MD_Resolution></mri:spatialResolution>' : '') +
    '<mri:topicCategory><mri:MD_TopicCategoryCode>' + (d.categoria || CATEGORIA_DE[c.nome]) + '</mri:MD_TopicCategoryCode></mri:topicCategory><mri:extent><gex:EX_Extent><gex:geographicElement><gex:EX_GeographicBoundingBox>' + grau('westBoundLongitude', b[0]) + grau('eastBoundLongitude', b[2]) + grau('southBoundLatitude', b[1]) + grau('northBoundLatitude', b[3]) + '</gex:EX_GeographicBoundingBox></gex:geographicElement></gex:EX_Extent></mri:extent>' +
    (d.frequencia ? '<mri:resourceMaintenance><mmi:MD_MaintenanceInformation><mmi:maintenanceAndUpdateFrequency>' + cod('mmi:MD_MaintenanceFrequencyCode', d.frequencia) + '</mmi:maintenanceAndUpdateFrequency></mmi:MD_MaintenanceInformation></mri:resourceMaintenance>' : '') + ((d.palavras || []).length ? '<mri:descriptiveKeywords><mri:MD_Keywords>' + d.palavras.map(p => el('mri:keyword', S(p))).join('') + '</mri:MD_Keywords></mri:descriptiveKeywords>' : '') +
    '<mri:resourceConstraints><mco:MD_LegalConstraints><mco:accessConstraints>' + cod('mco:MD_RestrictionCode', g.restricao) + '</mco:accessConstraints><mco:useConstraints>' + cod('mco:MD_RestrictionCode', g.restricao) + '</mco:useConstraints>' + (g.uso ? el('mco:otherConstraints', S(g.uso)) : '') + '</mco:MD_LegalConstraints></mri:resourceConstraints><mri:defaultLocale>' + idioma + '</mri:defaultLocale></mri:MD_DataIdentification></mdb:identificationInfo>' +
    '<mdb:distributionInfo><mrd:MD_Distribution>' + FORMATOS.map(f => '<mrd:distributionFormat><mrd:MD_Format><mrd:formatSpecificationCitation>' + citacao(f) + '</mrd:formatSpecificationCitation></mrd:MD_Format></mrd:distributionFormat>').join('') + '<mrd:transferOptions><mrd:MD_DigitalTransferOptions>' + linha(url.pagina, 'WWW:LINK-1.0-http--link', 'Geoportal') + linha(url.ows, 'OGC:WMS', c.nome) + linha(url.ows, 'OGC:WFS', 'sga:' + c.nome) + '</mrd:MD_DigitalTransferOptions></mrd:transferOptions></mrd:MD_Distribution></mdb:distributionInfo>' +
    (d.linhagem ? '<mdb:resourceLineage><mrl:LI_Lineage><mrl:statement>' + S(d.linhagem) + '</mrl:statement><mrl:scope><mcc:MD_Scope><mcc:level>' + cod('mcc:MD_ScopeCode', 'dataset') + '</mcc:level></mcc:MD_Scope></mrl:scope></mrl:LI_Lineage></mdb:resourceLineage>' : '') + '</mdb:MD_Metadata>\n';
}

module.exports = { LISTAS, CATEGORIA_DE, conferirGeral, conferirCamada, faltas, resumo, xml };

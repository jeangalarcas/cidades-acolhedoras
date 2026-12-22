/**
 * SGA — Consultas locacionais da REDESIM: regras que não dependem do banco (F139: Planalto nº 180 a 191; Nova Prata NP54)
 *
 * O que as normas dizem (e o que NÃO dizem):
 * • Resolução CGSIM nº 61/2020: cada estado tem um Integrador Estadual, a cargo da Junta Comercial (art. 3º, IV); o município
 *   responde à pesquisa prévia de viabilidade pelo Integrador Estadual, com as orientações e os requisitos e, se a resposta for
 *   negativa, com os motivos e a base legal (arts. 7º, 9º e 10).
 * • A resolução não traz leiaute de troca de dados entre o Integrador Estadual e o sistema do município. Cada Junta entrega a
 *   sua interface e as credenciais ao município conveniado. Por isso este módulo recebe as consultas num formato PRÓPRIO do
 *   SGA, documentado em docs/INTEGRACAO-REDESIM.md, e não afirma seguir o formato de nenhum integrador.
 *
 * Resposta automática (Planalto nº 182), só com o que o administrador cadastrou para as zonas (F161 a F164):
 *   deferido   — todas as atividades informadas estão "permitido" na zona do lote;
 *   indeferido — alguma atividade está "proibido" e a zona tem a base legal cadastrada (a resposta negativa cita a base legal);
 *   em análise — todo o resto: imóvel não localizado, lote sem zona ou em zonas que divergem, parte do lote fora das zonas,
 *                atividade "permissível" ou não prevista na tabela, proibição sem base legal cadastrada, ou resposta
 *                automática desligada. O sistema não traz regra de uso do solo nenhuma.
 */
const crypto = require('crypto');
const V = require('./viabilidade');
const P = require('./cadastroPessoas');

const STATUS = { em_analise: 'Em análise', deferido: 'Deferido', indeferido: 'Indeferido' };
const ORIGENS = ['redesim', 'manual'];
const PREFIXO = 'sgaloc_';
const MAX_ATIVIDADES = V.MAX_CONSULTA_CNAE;      // 30

const erro = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const txt = (v, max) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** inscrição ou cadastro só com letras e números, em maiúsculas (a máscara não conta na comparação) */
const soChave = v => String(v == null ? '' : v).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 60);

/* ── chave de integração: só o resumo SHA-256 fica no banco ─────────────── */
function novaChave() { return PREFIXO + crypto.randomBytes(32).toString('base64url'); }
const formatoChave = c => typeof c === 'string' && c.startsWith(PREFIXO) && /^[A-Za-z0-9_-]{43}$/.test(c.slice(PREFIXO.length));
const resumoChave = c => crypto.createHash('sha256').update(String(c)).digest('hex');
function chaveConfere(c, hash) {
  if (!formatoChave(c) || !/^[0-9a-f]{64}$/.test(String(hash || ''))) return false;
  return crypto.timingSafeEqual(Buffer.from(resumoChave(c), 'hex'), Buffer.from(hash, 'hex'));
}
/** chave enviada pelo integrador: cabeçalho X-SGA-Chave ou Authorization: Bearer sgaloc_… */
function chaveDaRequisicao(req) {
  const h = req.headers || {}, x = h['x-sga-chave'];
  if (typeof x === 'string' && x.trim()) return x.trim();
  const m = /^Bearer\s+(.+)$/i.exec(h.authorization || '');
  return m && m[1].trim().startsWith(PREFIXO) ? m[1].trim() : null;
}

/* ── a consulta recebida ────────────────────────────────────────────────── */
function conferirProtocolo(v) {
  const s = String(v == null ? '' : v).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,59}$/.test(s)) throw erro('protocolo inválido (de 1 a 60 caracteres: letras, números, ponto, traço, barra e sublinhado)');
  return s;
}
function conferirDocumento(v) {
  if (v == null || String(v).trim() === '') return null;
  const d = P.soDoc(v);
  if (d.length === 11 && P.cpfValido(d)) return d;
  if (d.length === 14 && P.cnpjValido(d)) return d;
  throw erro('documento do solicitante inválido (CPF ou CNPJ)');
}
function conferirEmail(v) {
  const s = txt(v, 160); if (!s) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw erro('e-mail do solicitante inválido');
  return s.toLowerCase();
}
/** Confere a consulta recebida (do integrador ou digitada no SGA). Devolve o que vai para o banco. */
function conferirConsulta(b) {
  b = obj(b);
  const protocolo = conferirProtocolo(b.protocolo);
  const s = obj(b.solicitante), im = obj(b.imovel), en = obj(im.endereco);
  if (!Array.isArray(b.atividades) || !b.atividades.length) throw erro('informe ao menos uma atividade (código CNAE da subclasse)');
  if (b.atividades.length > MAX_ATIVIDADES) throw erro('informe até ' + MAX_ATIVIDADES + ' atividades por consulta');
  const vistos = new Set(), atividades = b.atividades.map((a, i) => {
    a = obj(a); const c = V.cnaeLimpo(a.cnae);
    if (!c || c.length !== 7) throw erro('atividade ' + (i + 1) + ': código CNAE inválido (informe a subclasse, com 7 dígitos)');
    if (vistos.has(c)) throw erro('atividade ' + (i + 1) + ': código ' + V.cnaeFormatado(c) + ' repetido'); vistos.add(c);
    return { cnae: c, principal: a.principal === true, descricao: txt(a.descricao, 300) };
  });
  if (atividades.filter(a => a.principal).length > 1) throw erro('só uma atividade pode ser a principal');
  let area = null;
  if (b.area_m2 != null && b.area_m2 !== '') { area = V.numero(b.area_m2); if (!(area > 0 && area <= 10000000)) throw erro('área do estabelecimento inválida (em m², maior que zero)'); }
  let loteId = null;
  if (im.lote_id != null && im.lote_id !== '') { if (!/^[1-9]\d{0,14}$/.test(String(im.lote_id))) throw erro('identificador do lote inválido'); loteId = Number(im.lote_id); }
  const inscricao = txt(im.inscricao, 60), cadastro = txt(im.cadastro, 60);
  const endereco = {};
  for (const [k, max] of [['logradouro', 160], ['numero', 20], ['complemento', 80], ['bairro', 100], ['cep', 9]]) { const v = txt(en[k], max); if (v) endereco[k] = v; }
  if (endereco.cep && !/^\d{5}-?\d{3}$/.test(endereco.cep)) throw erro('CEP inválido');
  if (loteId == null && !soChave(inscricao) && !soChave(cadastro) && !endereco.logradouro) throw erro('informe o imóvel: a inscrição imobiliária, o cadastro imobiliário ou, na falta deles, o endereço');
  return {
    protocolo, tipo: txt(b.tipo, 60), nome_empresarial: txt(b.nome_empresarial, 200),
    solicitante: { nome: txt(s.nome, 160), documento: conferirDocumento(s.documento), email: conferirEmail(s.email), telefone: txt(s.telefone, 30) },
    imovel: { lote_id: loteId, inscricao, cadastro, endereco }, atividades, area_m2: area, observacao: txt(b.observacao, 1000),
  };
}
/** resumo do pedido, para reconhecer a mesma consulta enviada de novo (mesmo protocolo, mesmos dados) */
function resumoPedido(c) {
  const o = { p: c.protocolo, t: c.tipo, n: c.nome_empresarial, s: c.solicitante, i: { l: c.imovel.lote_id, a: soChave(c.imovel.inscricao), c: soChave(c.imovel.cadastro), e: c.imovel.endereco },
              a: c.atividades.map(a => a.cnae + (a.principal ? '*' : '')).sort(), m: c.area_m2, o: c.observacao };
  return crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
}

/* ── a resposta automática ──────────────────────────────────────────────── */
/** tolerância de desenho: fração do lote que pode ficar fora das zonas (ou numa zona vizinha) sem contar */
const folga = areaLote => Math.max(0.5, areaLote * 0.005);

/**
 * Decide a consulta. c = {
 *   automatica: a resposta automática está ligada no município,
 *   lotes: quantos lotes do cadastro casam com o imóvel informado (0, 1 ou mais),
 *   lote: { id, area_m2 } | null,
 *   zonas: [{ sigla, nome, area_m2, base_legal, tabela: [{ cnae, situacao, condicao, descricao }] }]   (as que tocam o lote),
 *   atividades: [{ cnae, principal }] }
 * Devolve { status, motivo, orientacoes, analise } — a análise traz tudo o que foi considerado, para a tela e para o integrador.
 */
function decidir(c) {
  const analise = { regra: 'resposta automática pela tabela de atividades das zonas cadastradas pelo município', zonas: [], atividades: [], avisos: [] };
  const fim = (status, motivo, orientacoes) => ({ status, motivo: motivo || null, orientacoes: orientacoes || null, analise: Object.assign(analise, { sugestao: status }) });
  const analisar = m => { analise.avisos.push(m); return fim('em_analise', m); };
  if (!c.lote) return analisar(c.lotes > 1 ? 'Há mais de um lote no cadastro com a inscrição informada: a consulta precisa de análise.' : 'O imóvel informado não foi localizado no cadastro do município: a consulta precisa de análise.');
  const A = Number(c.lote.area_m2) || 0, f = folga(A);
  const zonas = (c.zonas || []).filter(z => Number(z.area_m2) > f).sort((a, b) => b.area_m2 - a.area_m2);
  const miudas = (c.zonas || []).filter(z => Number(z.area_m2) <= f && Number(z.area_m2) >= 0.01);
  analise.zonas = zonas.map(z => ({ sigla: z.sigla, nome: z.nome || null, area_m2: Math.round(z.area_m2 * 100) / 100, pct: A > 0 ? Math.round(z.area_m2 / A * 1000) / 10 : 0, base_legal: z.base_legal || null }));
  if (miudas.length) analise.avisos.push('Desconsiderada a sobreposição de ' + miudas.map(z => String(Math.round(z.area_m2 * 100) / 100).replace('.', ',') + ' m² com a zona ' + z.sigla).join(' e de ') +
    ' (tolerância de desenho: 0,5 m² ou 0,5% da área do lote, o que for maior).');
  // situação de cada atividade em cada zona que conta
  const porZona = zonas.map(z => {
    const itens = c.atividades.map(a => { const r = V.regraDaAtividade(z.tabela, a.cnae); return { cnae: a.cnae, situacao: r ? r.situacao : 'nao_previsto', condicao: r ? r.condicao || null : null, regra_cnae: r ? r.cnae : null }; });
    const proibidas = itens.filter(i => i.situacao === 'proibido'), abertas = itens.filter(i => i.situacao === 'permissivel' || i.situacao === 'nao_previsto');
    const res = proibidas.length ? (z.base_legal ? 'indeferir' : 'analisar') : abertas.length ? 'analisar' : 'deferir';
    return { z, itens, proibidas, abertas, res };
  });
  analise.atividades = c.atividades.map((a, i) => ({ cnae: a.cnae, cnae_formatado: V.cnaeFormatado(a.cnae), principal: !!a.principal,
    zonas: porZona.map(p => ({ sigla: p.z.sigla, situacao: p.itens[i].situacao, condicao: p.itens[i].condicao, regra_cnae: p.itens[i].regra_cnae ? V.cnaeFormatado(p.itens[i].regra_cnae) : null })) }));
  if (!c.automatica) return analisar('A resposta automática está desligada neste município: a consulta precisa de análise.');
  if (!zonas.length) return analisar('O lote não está em nenhuma zona cadastrada: a consulta precisa de análise.');
  const coberto = zonas.reduce((s, z) => s + Number(z.area_m2), 0);
  if (A - coberto > f) return analisar('Parte do lote (' + String(Math.round((A - coberto) * 100) / 100).replace('.', ',') + ' m²) está fora das zonas cadastradas: a consulta precisa de análise.');
  const nomeAt = i => V.cnaeFormatado(i.cnae);
  const resultados = new Set(porZona.map(p => p.res));
  if (resultados.size > 1)
    return analisar('O lote está em mais de uma zona (' + zonas.map(z => z.sigla).join(', ') + ') e a tabela de atividades não leva ao mesmo resultado em todas: a lei municipal define qual regra vale, e a consulta precisa de análise.');
  const r = porZona[0].res;
  if (r === 'deferir') {
    const cond = []; porZona.forEach(p => p.itens.forEach(i => { if (i.condicao) cond.push(nomeAt(i) + ' (' + p.z.sigla + '): ' + i.condicao); }));
    return fim('deferido', 'Atividade(s) ' + c.atividades.map(nomeAt).join(', ') + ' permitida(s) na zona ' + zonas.map(z => z.sigla).join(', ') + ', conforme a tabela de atividades cadastrada pelo município.', cond.length ? [...new Set(cond)].join(' · ') : null);
  }
  if (r === 'indeferir')
    return fim('indeferido', porZona.map(p => 'Atividade(s) ' + p.proibidas.map(nomeAt).join(', ') + ' proibida(s) na zona ' + p.z.sigla + (p.z.nome ? ' (' + p.z.nome + ')' : '') + '. Base legal: ' + p.z.base_legal + '.').join(' '));
  // em análise: diz, zona a zona, o que impede a resposta automática
  const m = [];
  porZona.forEach(p => {
    const perm = p.abertas.filter(i => i.situacao === 'permissivel'), sem = p.abertas.filter(i => i.situacao === 'nao_previsto');
    if (p.proibidas.length) m.push('atividade(s) ' + p.proibidas.map(nomeAt).join(', ') + ' proibida(s) na zona ' + p.z.sigla + ', mas a zona não tem a base legal cadastrada para o indeferimento automático');
    if (perm.length) m.push('atividade(s) ' + perm.map(nomeAt).join(', ') + ' permissível(is) na zona ' + p.z.sigla + (perm.some(i => i.condicao) ? ' (' + perm.filter(i => i.condicao).map(i => i.condicao).join('; ') + ')' : ''));
    if (sem.length) m.push('atividade(s) ' + sem.map(nomeAt).join(', ') + ' não prevista(s) na tabela de atividades da zona ' + p.z.sigla);
  });
  return analisar('A consulta precisa de análise: ' + m.join('; ') + '.');
}

/* ── decisão do analista ────────────────────────────────────────────────── */
function conferirDecisao(b) {
  b = obj(b);
  if (b.decisao !== 'deferir' && b.decisao !== 'indeferir') throw erro('informe a decisão: deferir ou indeferir');
  const motivo = txt(b.motivo, 2000), orientacoes = txt(b.orientacoes, 2000);
  if (b.decisao === 'indeferir' && (!motivo || motivo.length < 5)) throw erro('informe o motivo do indeferimento (ao menos 5 caracteres)');
  return { status: b.decisao === 'deferir' ? 'deferido' : 'indeferido', motivo, orientacoes };
}
function conferirMotivo(v, oque) {
  const m = txt(v, 1000);
  if (!m || m.length < 5) throw erro('informe o motivo ' + oque + ' (ao menos 5 caracteres)');
  return m;
}

/* ── o que cada um vê ───────────────────────────────────────────────────── */
/** documento para quem não vê dados pessoais: o CNPJ aparece; o CPF, não */
function documentoVisivel(doc, vePessoais) {
  if (!doc) return { documento: null, restrito: false };
  if (doc.length === 14 || vePessoais) return { documento: P.formatarDoc(doc), restrito: false };
  return { documento: null, restrito: true };
}
/** resposta ao integrador: nada de dado pessoal, só o resultado e o que o fundamenta */
function respostaIntegrador(r) {
  const a = r.analise || {};
  return {
    protocolo: r.protocolo, status: r.status, status_texto: STATUS[r.status], automatica: !!r.automatica, motivo: r.motivo || null, orientacoes: r.orientacoes || null,
    recebida_em: r.recebida_em, decidida_em: r.decidida_em || null,
    imovel: { localizado: r.lote_id != null, lote_id: r.lote_id == null ? null : Number(r.lote_id), zonas: (a.zonas || []).map(z => ({ sigla: z.sigla, nome: z.nome, pct: z.pct, base_legal: z.base_legal })) },
    atividades: (a.atividades || []).map(x => ({ cnae: x.cnae_formatado, principal: x.principal, zonas: x.zonas })),
  };
}

module.exports = { STATUS, ORIGENS, PREFIXO, MAX_ATIVIDADES, soChave, novaChave, formatoChave, resumoChave, chaveConfere, chaveDaRequisicao, conferirProtocolo, conferirConsulta, resumoPedido,
                   folga, decidir, conferirDecisao, conferirMotivo, documentoVisivel, respostaIntegrador };

/**
 * SGA — Processo digital, etapa 2: regras das solicitações que não dependem do banco (server/solicitacao.js)
 *
 * • A solicitação segue a versão ativa do fluxo no momento em que foi aberta (modelo e propriedades congelados).
 * • Começa na primeira tarefa ligada ao início; de cada tarefa saem as opções de tramitação (as ligações de saída; quando
 *   chegam a uma decisão, cada saída da decisão vira uma opção). Chegar a um encerramento fecha a solicitação como deferida
 *   ou indeferida, conforme o encerramento (Planalto nº 124).
 * • Etapa com temporizador: ao entrar, o prazo é marcado; vencido, a solicitação vai sozinha para a fase ligada à saída do
 *   temporizador (Planalto nº 97 e 128).
 * • Permissões do formulário (Planalto nº 101): quem preenche e quem vê, por perfil ou equipe; o administrador sempre pode.
 */
const crypto = require('node:crypto');
const P = require('./processo');

const erro = (status, m) => Object.assign(new Error(m), { status });

function indice(modelo) {
  const m = modelo || {}, nos = new Map(), sai = new Map();
  (m.nos || []).forEach(n => { if (n && n.id != null) nos.set(String(n.id), n); });
  (m.ligacoes || []).forEach(l => { if (!l) return; const de = String(l.de); (sai.get(de) || sai.set(de, []).get(de)).push(l); });
  return { nos, sai };
}
/** primeira tarefa: a ligada direto ao início (uma só) */
function etapaInicial(modelo) {
  const { nos, sai } = indice(modelo), ini = [...nos.values()].find(n => n.tipo === 'inicio'); if (!ini) return null;
  const ds = (sai.get(String(ini.id)) || []).map(l => nos.get(String(l.para))).filter(Boolean);
  return ds.length === 1 && ds[0].tipo === 'tarefa' ? String(ds[0].id) : null;
}
/**
 * opções de tramitação a partir de uma tarefa: [{ id, rotulo, destino, tipo, nome }]. Uma decisão no caminho se abre nas
 * saídas dela (o rótulo junta os nomes das ligações); elementos que o SGA não usa ao tramitar ficam de fora.
 */
function opcoes(modelo, etapaId) {
  const { nos, sai } = indice(modelo), out = [];
  const seguir = (lig, caminho, nomes, vistos) => {
    const d = nos.get(String(lig.para)); if (!d) return;
    const c = caminho.concat(String(lig.id)), r = lig.nome ? nomes.concat(lig.nome) : nomes;
    if (d.tipo === 'tarefa' || d.tipo === 'fim') return out.push({ id: c.join('>'), rotulo: (r.length ? r.join(' › ') + ' → ' : '') + (d.nome || d.id), destino: String(d.id), tipo: d.tipo, nome: d.nome || null });
    if (d.tipo === 'decisao' && !vistos.has(String(d.id)) && vistos.size < 20) {
      const v = new Set(vistos).add(String(d.id)); (sai.get(String(d.id)) || []).forEach(l => seguir(l, c, r, v));
    }
  };
  (sai.get(String(etapaId)) || []).forEach(l => seguir(l, [], [], new Set()));
  return out;
}
/** onde a solicitação fica ao entrar num elemento (tarefa ou encerramento) */
function entrar(modelo, propriedades, destinoId, agora) {
  const { nos } = indice(modelo), d = nos.get(String(destinoId)), props = propriedades || {};
  if (!d || (d.tipo !== 'tarefa' && d.tipo !== 'fim')) throw erro(400, 'destino inválido: escolha uma tarefa ou um encerramento do fluxo');
  if (d.tipo === 'fim') {
    const r = P.resultadoDe(props, d.id); if (!r) throw erro(400, 'o encerramento ' + (d.nome || d.id) + ' não diz se é deferido ou indeferido');
    return { situacao: 'encerrada', etapa_id: String(d.id), equipe_id: null, analista_email: null, prazo_em: null, prazo_destino: null, resultado: r };
  }
  const p = props[d.id] || {}, t = P.temporizadorDe(modelo, d.id, agora);
  return { situacao: 'andamento', etapa_id: String(d.id), equipe_id: p.equipe_id == null ? null : Number(p.equipe_id), analista_email: null,
           prazo_em: t ? t.vence_em : null, prazo_destino: t ? String(t.destino) : null, resultado: null };
}
/** elementos para onde o administrador pode mandar a solicitação à mão: tarefas e encerramentos */
function fases(modelo, propriedades) {
  const props = propriedades || {};
  return [...indice(modelo).nos.values()].filter(n => n.tipo === 'tarefa' || n.tipo === 'fim')
    .map(n => ({ id: String(n.id), tipo: n.tipo, nome: n.nome || null, cor: (props[n.id] || {}).cor || null, resultado: n.tipo === 'fim' ? P.resultadoDe(props, n.id) : null }));
}

/* ── quem pode o quê ─────────────────────────────────────────────────── */
/** quem: { admin, tecnico, email, equipes: [ids das equipes de que é membro] } */
function casa(lista, quem) {
  return (lista || []).some(x => {
    const m = /^(perfil|equipe):(.+)$/.exec(String(x)); if (!m) return false;
    if (m[1] === 'equipe') return (quem.equipes || []).map(String).includes(m[2]);
    return m[2] === 'admin' ? !!quem.admin : m[2] === 'tecnico' ? !!quem.tecnico : m[2] === 'usuario' ? !!quem.email : m[2] === 'cidadao' ? !!quem.cidadao : false;
  });
}
const podePreencher = (perm, quem) => !!quem.admin || !(perm && (perm.preencher || []).length) || casa(perm.preencher, quem);
const podeVerRespostas = (perm, quem) => !!quem.admin || !(perm && (perm.ver || []).length) || casa(perm.ver, quem) || casa(perm.preencher, quem);
/** perfil do usuário entre os do fluxo (o cidadão abre pelo aplicativo: quem = { cidadao: true }) */
const podeAbrir = (perfis, quem) => !!quem.admin || (perfis || []).some(p => (p === 'tecnico' && quem.tecnico) || (p === 'usuario' && !!quem.email) || (p === 'cidadao' && !!quem.cidadao));
/** atua na etapa: administrador; membro da equipe da etapa; sem equipe na etapa, o técnico responsável */
function atuaNaEtapa(sol, quem) {
  if (quem.admin) return true;
  if (sol.situacao !== 'andamento') return false;
  if (sol.equipe_id == null) return !!quem.tecnico;
  return (quem.equipes || []).map(Number).includes(Number(sol.equipe_id));
}
/** analista: membro de alguma equipe, técnico responsável ou administrador (vê as solicitações de todos — Planalto nº 115) */
const ehAnalista = quem => !!quem.admin || !!quem.tecnico || (quem.equipes || []).length > 0;
function podeVer(sol, quem, visualizadores) {
  if (ehAnalista(quem)) return true;
  const e = String(quem.email || '').toLowerCase();
  return !!e && (String(sol.aberta_por_email || '').toLowerCase() === e || (visualizadores || []).map(x => String(x).toLowerCase()).includes(e));
}
/** dados pessoais do requerente e respostas com máscara de CPF ou telefone: administrador, técnico ou quem abriu */
const vePessoais = (sol, quem) => !!quem.admin || !!quem.tecnico || (!!quem.email && String(sol.aberta_por_email || '').toLowerCase() === String(quem.email).toLowerCase());

/* ── requerente, respostas e pesquisa ─────────────────────────────────── */
function conferirRequerente(r) {
  const o = r && typeof r === 'object' ? r : {}, t = (v, n) => { const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, n) : null; };
  const nome = t(o.nome, 160); if (!nome) throw erro(400, 'informe o nome do requerente');
  let cpf = t(o.cpf, 20), tel = t(o.telefone, 20), email = t(o.email, 160);
  if (cpf) { if (!P.cpfValido(cpf)) throw erro(400, 'CPF do requerente inválido'); const d = cpf.replace(/\D/g, ''); cpf = d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9); }
  if (tel) { if (!P.telefoneValido(tel)) throw erro(400, 'telefone do requerente inválido (DDD e número)'); const d = tel.replace(/\D/g, ''); tel = '(' + d.slice(0, 2) + ') ' + d.slice(2, d.length - 4) + '-' + d.slice(-4); }
  if (email) { email = email.toLowerCase(); if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) throw erro(400, 'e-mail do requerente inválido'); }
  return { nome, cpf, telefone: tel, email };
}
const sensivel = c => c.tipo === 'texto' && (c.mascara === 'cpf' || c.mascara === 'telefone');
/** textos da pesquisa por qualquer campo: { busca, busca_pessoal } (o do CPF e do telefone vai também só com os dígitos) */
function textosBusca(campos, valores, extras) {
  const pub = [], pes = [];
  (campos || []).forEach(c => {
    const v = (valores || {})[c.chave || c.id]; if (v == null || v === '') return;
    let s = null;
    if (Array.isArray(v)) s = v.join(' ');
    else if (typeof v === 'object') s = c.tipo === 'arquivo' ? v.nome : c.tipo === 'imovel' ? ((extras || {})[c.chave || c.id] || '') : null;
    else s = String(v);
    if (!s) return;
    if (sensivel(c)) pes.push(s, s.replace(/\D/g, '')); else pub.push(s);
  });
  return { busca: pub.join(' | ').slice(0, 20000) || null, busca_pessoal: pes.join(' | ').slice(0, 2000) || null };
}
/** respostas para quem não vê dados pessoais: CPF e telefone escondidos */
function mascarar(campos, valores) {
  const o = Object.assign({}, valores || {});
  (campos || []).forEach(c => { const k = c.chave || c.id; if (sensivel(c) && o[k] != null && o[k] !== '') o[k] = '•••'; });
  return o;
}
/** posição da solicitação: o primeiro campo de mapa respondido */
function pontoDe(campos, valores) {
  const c = (campos || []).find(x => x.tipo === 'mapa' && valores && valores[x.chave || x.id]);
  return c ? valores[c.chave || c.id] : null;
}
/** código mostrado: ano de abertura e número (2026-000012) */
const codigo = (abertaEm, id) => new Date(abertaEm).getUTCFullYear() + '-' + String(id).padStart(6, '0');
/** número da solicitação a partir do que foi digitado na pesquisa (o código inteiro ou só o número) */
function idDoCodigo(s) { const m = /^\s*(?:\d{4}-)?0*(\d{1,12})\s*$/.exec(String(s || '')); return m ? Number(m[1]) : null; }

/* ── etapa 3: parecer do formulário do requerente, chave do aplicativo, tempos e contagens ── */
/** o requerente corrige o formulário dele (o da primeira etapa) quando o último parecer é "reprovado" e a solicitação anda */
const podeCorrigir = (sol, parecer) => !!sol && sol.situacao === 'andamento' && !!parecer && parecer.situacao === 'reprovado';
const ultimoParecer = lista => (lista && lista.length ? lista[lista.length - 1] : null);
/** chave de acesso do aplicativo: 10 caracteres, sem os que se confundem (0/O, 1/I/L) */
const ALFA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function novaChave() {
  let out = '';
  while (out.length < 10) { const b = crypto.randomBytes(16); for (const x of b) { if (x < 248 && out.length < 10) out += ALFA[x % 31]; } }   // 248 = 8 × 31: sem viés
  return out;
}
const limparChave = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const resumoChave = c => crypto.createHash('sha256').update(limparChave(c)).digest('hex');
function chaveConfere(c, hash) {
  if (limparChave(c).length !== 10 || !/^[0-9a-f]{64}$/.test(String(hash || ''))) return false;
  return crypto.timingSafeEqual(Buffer.from(resumoChave(c), 'hex'), Buffer.from(hash, 'hex'));
}
const ENTRADAS = ['envio', 'tramitacao', 'temporizador', 'fase_manual', 'encerramento'];
/** permanência nas etapas a partir do histórico de UMA solicitação (em ordem): [{ etapa, de, ate, horas }], só as concluídas */
function permanencias(eventos) {
  const out = []; let cur = null;
  (eventos || []).forEach(e => {
    if (!ENTRADAS.includes(e.tipo) || !e.para_etapa) return;
    const em = new Date(e.em);
    if (cur) out.push({ etapa: cur.etapa, de: cur.desde.toISOString(), ate: em.toISOString(), horas: Math.round((em - cur.desde) / 36e3) / 100 });
    cur = e.tipo === 'encerramento' ? null : { etapa: String(e.para_etapa), desde: em };
  });
  return out;
}
/** de uma etapa a outra numa solicitação: a primeira entrada em "a" e a primeira entrada em "b" depois dela (null se nunca entrou em "a") */
function entreEtapas(eventos, a, b) {
  let ini = null;
  for (const e of eventos || []) {
    if (!ENTRADAS.includes(e.tipo) || !e.para_etapa) continue;
    if (!ini && String(e.para_etapa) === String(a)) { ini = new Date(e.em); continue; }
    if (ini && String(e.para_etapa) === String(b)) { const fim = new Date(e.em); return { de: ini.toISOString(), ate: fim.toISOString(), horas: Math.round((fim - ini) / 36e3) / 100 }; }
  }
  return ini ? { de: ini.toISOString(), ate: null, horas: null } : null;   // entrou em "a" e ainda não chegou a "b"
}
/** n, média, mediana, mínimo e máximo (duas casas) */
function estat(nums) {
  const v = (nums || []).filter(x => Number.isFinite(x)).sort((x, y) => x - y), n = v.length; if (!n) return { n: 0, media: null, mediana: null, min: null, max: null };
  const r = x => Math.round(x * 100) / 100, med = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  return { n, media: r(v.reduce((s, x) => s + x, 0) / n), mediana: r(med), min: r(v[0]), max: r(v[n - 1]) };
}
/** contagem das opções escolhidas nos campos de escolha (única e múltipla) de um formulário */
function contarOpcoes(campos, listaValores) {
  return (campos || []).filter(c => c.tipo === 'unica' || c.tipo === 'multipla').map(c => {
    const k = c.chave || c.id, n = Object.fromEntries((c.opcoes || []).map(o => [o, 0])); let respostas = 0;
    (listaValores || []).forEach(v => { const x = v && v[k]; if (x == null || x === '' || (Array.isArray(x) && !x.length)) return; respostas++; (Array.isArray(x) ? x : [x]).forEach(o => { if (o in n) n[o]++; }); });
    return { chave: k, rotulo: c.rotulo, tipo: c.tipo, respostas, contagem: Object.keys(n).map(o => ({ opcao: o, n: n[o] })) };
  });
}

module.exports = { indice, etapaInicial, opcoes, entrar, fases, casa, podePreencher, podeVerRespostas, podeAbrir, atuaNaEtapa, ehAnalista, podeVer, vePessoais,
  conferirRequerente, textosBusca, mascarar, pontoDe, codigo, idDoCodigo, sensivel,
  podeCorrigir, ultimoParecer, novaChave, resumoChave, chaveConfere, permanencias, entreEtapas, estat, contarOpcoes };

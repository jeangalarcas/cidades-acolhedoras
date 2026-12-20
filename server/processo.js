/**
 * SGA — Processo digital e fluxos: regras que não dependem do banco (server/processo.js)
 *
 * • Duração dos temporizadores e do tempo médio: meses, dias, horas e minutos (Planalto nº 96, 97 e 128), guardada no XML
 *   BPMN como duração ISO 8601 (PnMnDTnHnM), como o padrão BPMN 2.0 pede para timeDuration.
 * • Equipes, categorias, grupos de perguntas e formulários: conferência do que o administrador cadastra.
 * • Campos dos formulários (Planalto nº 98 a 103, 125 e 127): texto (com máscara de CPF ou telefone), múltipla escolha,
 *   escolha única, arquivo (PDF ou JPEG), data, ponto no mapa e cadastro imobiliário; grupos de perguntas entram em
 *   sequência; obrigatoriedade do campo, que a etapa do fluxo pode mudar.
 * • Modelo do fluxo (o que o editor BPMN desenhou, em forma de lista): início, tarefas, decisões, temporizadores e fins
 *   (deferido ou indeferido), e as ligações. Ativar exige um modelo sem erro (Planalto nº 95 e 124).
 */
const erro400 = m => Object.assign(new Error(m), { status: 400 });
const COR = /^#[0-9a-fA-F]{6}$/;
const texto = (v, max) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const PERFIS = { admin: 'Administrador', tecnico: 'Técnico responsável', usuario: 'Usuário do sistema', cidadao: 'Cidadão (aplicativo)' };

/* ── duração: meses, dias, horas, minutos ─────────────────────────────────── */
const UNID = ['meses', 'dias', 'horas', 'minutos'];
function duracao(d) {
  if (d == null || d === '') return null;
  const o = {};
  UNID.forEach(k => { const v = d[k] == null || d[k] === '' ? 0 : Number(d[k]); if (!Number.isInteger(v) || v < 0 || v > 100000) throw erro400('duração inválida (' + k + ': número inteiro, zero ou mais)'); o[k] = v; });
  if (!UNID.some(k => o[k] > 0)) return null;
  return o;
}
/** duração → ISO 8601 ("P1M2DT3H4M"); a de zero não existe */
function paraIso(d) {
  const o = duracao(d); if (!o) return null;
  const data = (o.meses ? o.meses + 'M' : '') + (o.dias ? o.dias + 'D' : ''), hora = (o.horas ? o.horas + 'H' : '') + (o.minutos ? o.minutos + 'M' : '');
  return 'P' + data + (hora ? 'T' + hora : '');
}
/** ISO 8601 → duração; aceita só meses, dias, horas e minutos (anos, semanas e segundos não são usados aqui) */
function deIso(s) {
  const m = /^P(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(String(s || '').trim());
  if (!m || s === 'P' || /T$/.test(s)) return null;
  return duracao({ meses: m[1] || 0, dias: m[2] || 0, horas: m[3] || 0, minutos: m[4] || 0 });
}
/** data + duração; meses no calendário (31/01 + 1 mês = último dia de fevereiro) */
function somar(data, d) {
  const o = duracao(d), t = new Date(data); if (!o) return t;
  if (o.meses) { const dia = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + o.meses); const ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(dia, ult)); }
  return new Date(t.getTime() + ((o.dias * 24 + o.horas) * 60 + o.minutos) * 60000);
}
const emMinutos = d => { const o = duracao(d); return o ? ((o.meses * 30 + o.dias) * 24 + o.horas) * 60 + o.minutos : 0; };   // só para comparar (mês = 30 dias)

/* ── equipes e categorias ─────────────────────────────────────────────── */
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
function conferirEquipe(c) {
  if (!c || typeof c !== 'object') throw erro400('envie a equipe');
  const nome = texto(c.nome, 120); if (!nome) throw erro400('informe o nome da equipe');
  const lista = Array.isArray(c.membros) ? c.membros : String(c.membros || '').split(/[\s,;]+/);
  const membros = [...new Set(lista.map(x => String(x).trim().toLowerCase()).filter(Boolean))];
  const ruim = membros.find(x => !EMAIL.test(x)); if (ruim) throw erro400('e-mail inválido: ' + ruim);
  if (membros.length > 200) throw erro400('no máximo 200 membros por equipe');
  return { nome, descricao: texto(c.descricao, 500), membros };
}
function conferirCategoria(c) {
  if (!c || typeof c !== 'object') throw erro400('envie a categoria');
  const nome = texto(c.nome, 120); if (!nome) throw erro400('informe o nome da categoria');
  const cor = c.cor == null || c.cor === '' ? null : String(c.cor).trim(); if (cor != null && !COR.test(cor)) throw erro400('cor inválida (#rrggbb)');
  const pai = c.pai_id == null || c.pai_id === '' ? null : Number(c.pai_id); if (pai != null && !(Number.isInteger(pai) && pai > 0)) throw erro400('categoria principal inválida');
  const ordem = c.ordem == null || c.ordem === '' ? 0 : Number(c.ordem); if (!Number.isInteger(ordem)) throw erro400('ordem inválida');
  return { nome, cor, pai_id: pai, privada: c.privada === true || c.privada === 'true' || c.privada === 1, ordem };
}
/** tipo da imagem do ícone pelo conteúdo: PNG ou JPEG, ou null */
function tipoIcone(buf) {
  if (!buf || buf.length < 8) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

/* ── campos, grupos e formulários ─────────────────────────────────────── */
const TIPOS = { texto: 'Texto simples', multipla: 'Seleção múltipla (checkbox)', unica: 'Seleção única', arquivo: 'Envio de arquivo (PDF ou JPEG)', data: 'Data', mapa: 'Posição no mapa', imovel: 'Cadastro imobiliário (mapa ou pesquisa)' };
const MASCARAS = { cpf: 'CPF', telefone: 'Telefone' };
const ID = /^[a-z][a-z0-9_]{0,39}$/;
const chave = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'c$1').slice(0, 40);
function conferirCampo(c, i) {
  const onde = 'campo ' + (i + 1);
  if (!c || typeof c !== 'object') throw erro400(onde + ': vazio');
  const rotulo = texto(c.rotulo, 200); if (!rotulo) throw erro400(onde + ': informe a pergunta (rótulo)');
  const tipo = String(c.tipo || ''); if (!TIPOS[tipo]) throw erro400(onde + ' (' + rotulo + '): tipo inválido');
  const id = c.id ? String(c.id).trim() : chave(rotulo); if (!ID.test(id)) throw erro400(onde + ' (' + rotulo + '): identificador inválido (letras minúsculas, números e _; começa com letra)');
  const o = { id, rotulo, tipo, obrigatorio: c.obrigatorio === true || c.obrigatorio === 'true', ajuda: texto(c.ajuda, 300) };
  if (tipo === 'texto') { const m = c.mascara == null || c.mascara === '' ? null : String(c.mascara); if (m != null && !MASCARAS[m]) throw erro400(onde + ' (' + rotulo + '): máscara inválida (CPF ou telefone)'); o.mascara = m; }
  if (tipo === 'multipla' || tipo === 'unica') {
    const ops = (Array.isArray(c.opcoes) ? c.opcoes : String(c.opcoes || '').split('\n')).map(x => texto(x, 200)).filter(Boolean);
    if (ops.length < 2) throw erro400(onde + ' (' + rotulo + '): informe ao menos duas opções');
    if (new Set(ops.map(x => x.toLowerCase())).size !== ops.length) throw erro400(onde + ' (' + rotulo + '): opção repetida');
    if (ops.length > 50) throw erro400(onde + ' (' + rotulo + '): no máximo 50 opções');
    o.opcoes = ops;
  }
  return o;
}
function conferirCampos(lista, max = 100) {
  if (!Array.isArray(lista)) throw erro400('envie a lista de campos');
  if (lista.length > max) throw erro400('no máximo ' + max + ' campos');
  const out = lista.map(conferirCampo), vistos = new Set();
  out.forEach(c => { if (vistos.has(c.id)) throw erro400('identificador repetido: ' + c.id); vistos.add(c.id); });
  return out;
}
function conferirGrupo(c) {
  if (!c || typeof c !== 'object') throw erro400('envie o grupo de perguntas');
  const nome = texto(c.nome, 120); if (!nome) throw erro400('informe o nome do grupo');
  const campos = conferirCampos(c.campos, 50); if (!campos.length) throw erro400('o grupo precisa de ao menos uma pergunta');
  return { nome, descricao: texto(c.descricao, 500), campos };
}
/** permissões: quem vê e quem preenche — perfis (perfil:admin…) e equipes (equipe:<id>) */
function conferirPermissoes(p, equipesIds) {
  const lista = (v, nome) => (Array.isArray(v) ? v : []).map(x => String(x)).map(x => {
    const m = /^(perfil|equipe):(.+)$/.exec(x);
    if (!m || (m[1] === 'perfil' && !PERFIS[m[2]]) || (m[1] === 'equipe' && !(equipesIds || []).map(String).includes(m[2]))) throw erro400('permissão inválida em ' + nome + ': ' + x);
    return x;
  });
  const o = { ver: [...new Set(lista(p && p.ver, 'ver'))], preencher: [...new Set(lista(p && p.preencher, 'preencher'))] };
  // quem preenche também vê
  o.preencher.forEach(x => { if (!o.ver.includes(x)) o.ver.push(x); });
  return o;
}
/** formulário: itens são campos ou grupos de perguntas (já cadastrados), em sequência; cada item tem um id próprio */
function conferirFormulario(c, gruposIds, equipesIds) {
  if (!c || typeof c !== 'object') throw erro400('envie o formulário');
  const nome = texto(c.nome, 120); if (!nome) throw erro400('informe o nome do formulário');
  if (!Array.isArray(c.itens) || !c.itens.length) throw erro400('o formulário precisa de ao menos um campo ou grupo');
  if (c.itens.length > 100) throw erro400('no máximo 100 itens');
  const ids = new Set(), itens = c.itens.map((x, i) => {
    if (x && x.grupo_id != null) {
      const g = Number(x.grupo_id); if (!(gruposIds || []).map(Number).includes(g)) throw erro400('item ' + (i + 1) + ': grupo de perguntas não encontrado');
      const id = x.id ? String(x.id) : 'g' + (i + 1); if (!ID.test(id)) throw erro400('item ' + (i + 1) + ': identificador inválido');
      return { id, grupo_id: g };
    }
    return conferirCampo(x, i);
  });
  itens.forEach(x => { if (ids.has(x.id)) throw erro400('identificador repetido: ' + x.id); ids.add(x.id); });
  return { nome, descricao: texto(c.descricao, 500), itens, permissoes: conferirPermissoes(c.permissoes, equipesIds) };
}
/** campos do formulário na ordem, com os grupos abertos (id "item.campo"); grupos: { id: { nome, campos } } */
function expandir(form, grupos) {
  const out = [];
  (form.itens || []).forEach(x => {
    if (x.grupo_id == null) return out.push(Object.assign({}, x, { chave: x.id }));
    const g = grupos && grupos[x.grupo_id];
    if (!g) return;
    g.campos.forEach(c => out.push(Object.assign({}, c, { chave: x.id + '.' + c.id, grupo: { item: x.id, id: x.grupo_id, nome: g.nome } })));
  });
  return out;
}

/* ── respostas ────────────────────────────────────────────────────────── */
function cpfValido(s) {
  const d = String(s || '').replace(/\D/g, ''); if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = n => { let s2 = 0; for (let i = 0; i < n; i++) s2 += Number(d[i]) * (n + 1 - i); const r = (s2 * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}
/** telefone brasileiro com DDD: 10 dígitos (fixo) ou 11 (celular, começa com 9 depois do DDD) */
function telefoneValido(s) {
  const d = String(s || '').replace(/\D/g, '');
  if (!/^[1-9][1-9]\d{8,9}$/.test(d)) return false;
  return d.length === 10 ? /^[2-5]/.test(d[2]) : d[2] === '9';
}
function dataValida(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return false;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
}
const ARQ_TIPOS = ['application/pdf', 'image/jpeg'], ARQ_MAX = 10 * 1024 * 1024;
const vazio = v => v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && !v.length);
/**
 * confere as respostas de um formulário (campos já expandidos). obrigatorios: { chave: true|false } da etapa do fluxo,
 * que troca a obrigatoriedade do formulário. Devolve { erros: { chave: texto }, valores: { chave: valor limpo } }.
 */
function validarRespostas(campos, respostas, obrigatorios) {
  const r = respostas && typeof respostas === 'object' ? respostas : {}, erros = {}, valores = {};
  campos.forEach(c => {
    const k = c.chave || c.id, v = r[k], obrig = obrigatorios && Object.prototype.hasOwnProperty.call(obrigatorios, k) ? !!obrigatorios[k] : !!c.obrigatorio;
    if (vazio(v)) { if (obrig) erros[k] = 'preenchimento obrigatório'; return; }
    switch (c.tipo) {
      case 'texto': {
        const s = String(v).trim(); if (s.length > 2000) { erros[k] = 'texto longo demais'; return; }
        if (c.mascara === 'cpf') { if (!cpfValido(s)) { erros[k] = 'CPF inválido'; return; } const d = s.replace(/\D/g, ''); valores[k] = d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9); return; }
        if (c.mascara === 'telefone') { if (!telefoneValido(s)) { erros[k] = 'telefone inválido (DDD e número)'; return; } const d = s.replace(/\D/g, ''); valores[k] = '(' + d.slice(0, 2) + ') ' + d.slice(2, d.length - 4) + '-' + d.slice(-4); return; }
        valores[k] = s; return;
      }
      case 'multipla': { if (!Array.isArray(v) || v.some(x => !c.opcoes.includes(String(x)))) { erros[k] = 'opção inválida'; return; } valores[k] = c.opcoes.filter(o => v.map(String).includes(o)); return; }
      case 'unica': { if (!c.opcoes.includes(String(v))) { erros[k] = 'opção inválida'; return; } valores[k] = String(v); return; }
      case 'arquivo': {
        if (!v || typeof v !== 'object' || !ARQ_TIPOS.includes(v.tipo)) { erros[k] = 'envie PDF ou JPEG'; return; }
        if (!(Number(v.tamanho) > 0) || Number(v.tamanho) > ARQ_MAX) { erros[k] = 'arquivo vazio ou maior que 10 MB'; return; }
        valores[k] = { nome: texto(v.nome, 200) || 'arquivo', tipo: v.tipo, tamanho: Number(v.tamanho) }; return;
      }
      case 'data': { if (!dataValida(v)) { erros[k] = 'data inválida'; return; } valores[k] = String(v); return; }
      case 'mapa': {
        const lon = Number(v && v.lon), lat = Number(v && v.lat);
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) { erros[k] = 'posição inválida'; return; }
        valores[k] = { lon: Math.round(lon * 1e7) / 1e7, lat: Math.round(lat * 1e7) / 1e7 }; return;
      }
      case 'imovel': { const id = Number(v && v.lote_id); if (!(Number.isInteger(id) && id > 0)) { erros[k] = 'escolha o imóvel no mapa ou pela pesquisa'; return; } valores[k] = { lote_id: id }; return; }
      default: erros[k] = 'tipo de campo desconhecido';
    }
  });
  return { erros, valores };
}

/* ── modelo do fluxo ───────────────────────────────────────────────────── */
const TIPOS_NO = ['inicio', 'tarefa', 'decisao', 'temporizador', 'fim', 'outro'];
/**
 * modelo: { nos: [{ id, tipo, nome, bpmn, anexo_a?, duracao? (ISO) }], ligacoes: [{ id, de, para, nome }] };
 * propriedades: { [id]: { cor, equipe_id, visualizadores[], tempo_medio{}, formulario_id, obrigatorios{}, resultado } };
 * ctx: { equipes: [ids], formularios: { id: [chaves dos campos] } }. Devolve { erros, avisos, resumo }.
 */
function conferirModelo(modelo, propriedades, ctx) {
  const erros = [], avisos = [], m = modelo || {}, props = propriedades || {}, c = ctx || {};
  const nos = Array.isArray(m.nos) ? m.nos : [], lig = Array.isArray(m.ligacoes) ? m.ligacoes : [];
  if (nos.length > 500 || lig.length > 1000) return { erros: ['fluxo grande demais'], avisos, resumo: null };
  const porId = new Map(); nos.forEach(n => { if (n && n.id && TIPOS_NO.includes(n.tipo)) porId.set(String(n.id), n); else erros.push('elemento inválido no modelo'); });
  const nome = n => (n.nome ? '“' + n.nome + '”' : n.id);
  const inicios = nos.filter(n => n.tipo === 'inicio'), fins = nos.filter(n => n.tipo === 'fim'), tarefas = nos.filter(n => n.tipo === 'tarefa');
  if (inicios.length !== 1) erros.push(inicios.length ? 'o fluxo tem mais de um evento de início' : 'falta o evento de início');
  if (!tarefas.length) erros.push('o fluxo precisa de ao menos uma tarefa');
  if (!fins.length) erros.push('falta o evento de encerramento (fim)');
  const sai = new Map(), entra = new Map();
  lig.forEach(l => {
    if (!porId.has(String(l.de)) || !porId.has(String(l.para))) { erros.push('ligação ' + l.id + ' sem origem ou destino'); return; }
    (sai.get(String(l.de)) || sai.set(String(l.de), []).get(String(l.de))).push(String(l.para));
    (entra.get(String(l.para)) || entra.set(String(l.para), []).get(String(l.para))).push(String(l.de));
  });
  nos.filter(n => n.tipo === 'outro').forEach(n => avisos.push('o elemento ' + nome(n) + ' (' + (n.bpmn || 'BPMN') + ') não é usado pelo SGA ao tramitar'));
  // temporizador de borda: anexado a uma tarefa; sai dele a ligação para a fase de destino
  nos.filter(n => n.tipo === 'temporizador').forEach(n => {
    const d = deIso(n.duracao); if (!d) erros.push('o temporizador ' + nome(n) + ' precisa de uma duração (meses, dias, horas ou minutos)');
    if (n.anexo_a != null) { const a = porId.get(String(n.anexo_a)); if (!a || a.tipo !== 'tarefa') erros.push('o temporizador ' + nome(n) + ' tem de estar numa tarefa'); }
    const s = sai.get(String(n.id)) || []; if (s.length !== 1) erros.push('o temporizador ' + nome(n) + ' precisa de exatamente uma ligação para a fase de destino');
    else { const d = porId.get(s[0]); if (d && d.tipo !== 'tarefa' && d.tipo !== 'fim') erros.push('o temporizador ' + nome(n) + ' tem de levar a uma tarefa ou a um encerramento'); }
  });
  // caminhos: do início se chega a tudo; de cada tarefa se chega a um fim (o temporizador de borda sai da tarefa)
  const vizinhos = id => (sai.get(id) || []).concat(nos.filter(n => n.tipo === 'temporizador' && String(n.anexo_a) === id).map(n => String(n.id)));
  const alcance = ini => { const vis = new Set([ini]), fila = [ini]; while (fila.length) vizinhos(fila.shift()).forEach(x => { if (!vis.has(x)) { vis.add(x); fila.push(x); } }); return vis; };
  if (inicios.length === 1) {
    const ini = String(inicios[0].id), vis = alcance(ini);
    const di = (sai.get(ini) || []).map(id => porId.get(id));
    if (!di.length) erros.push('o início não está ligado a nenhuma etapa');
    else if (di.length !== 1 || !di[0] || di[0].tipo !== 'tarefa') erros.push('o início tem de levar direto a uma única tarefa (a primeira etapa da solicitação)');
    nos.forEach(n => { if (!vis.has(String(n.id)) && n.tipo !== 'outro') erros.push('o elemento ' + nome(n) + ' não é alcançado a partir do início'); });
  }
  tarefas.forEach(n => { const v = alcance(String(n.id)); if (![...v].some(id => porId.get(id) && porId.get(id).tipo === 'fim')) erros.push('a tarefa ' + nome(n) + ' não leva a nenhum encerramento'); });
  fins.forEach(n => {
    if ((sai.get(String(n.id)) || []).length) erros.push('o encerramento ' + nome(n) + ' não pode ter saída');
    const r = (props[n.id] || {}).resultado; if (r !== 'deferido' && r !== 'indeferido') erros.push('o encerramento ' + nome(n) + ' precisa dizer se é deferido ou indeferido');
  });
  nos.filter(n => n.tipo === 'decisao').forEach(n => { if ((sai.get(String(n.id)) || []).length < 2) avisos.push('a decisão ' + nome(n) + ' tem menos de duas saídas'); });
  // propriedades de cada elemento
  const equipes = (c.equipes || []).map(String), forms = c.formularios || {};
  Object.keys(props).forEach(id => {
    const p = props[id] || {}, n = porId.get(id); if (!n) { avisos.push('propriedades de um elemento que não está mais no desenho (' + id + ') serão descartadas'); return; }
    if (p.cor != null && p.cor !== '' && !COR.test(p.cor)) erros.push('cor inválida em ' + nome(n));
    if (p.equipe_id != null && p.equipe_id !== '' && !equipes.includes(String(p.equipe_id))) erros.push('equipe não encontrada em ' + nome(n));
    if (p.tempo_medio && n.bpmn !== 'bpmn:UserTask') erros.push('tempo médio só vale para tarefa de usuário (' + nome(n) + ')');
    if (p.tempo_medio) { try { if (!duracao(p.tempo_medio)) erros.push('tempo médio vazio em ' + nome(n)); } catch (e) { erros.push(e.message + ' em ' + nome(n)); } }
    if (p.formulario_id != null && p.formulario_id !== '') {
      const f = forms[String(p.formulario_id)]; if (!f) erros.push('formulário não encontrado em ' + nome(n));
      else Object.keys(p.obrigatorios || {}).forEach(k => { if (!f.includes(k)) erros.push('o campo ' + k + ' não está no formulário de ' + nome(n)); });
    } else if (p.obrigatorios && Object.keys(p.obrigatorios).length) erros.push('obrigatoriedade de campos sem formulário em ' + nome(n));
    if (p.resultado != null && n.tipo !== 'fim') erros.push('só o encerramento é deferido ou indeferido (' + nome(n) + ')');
    if (p.visualizadores && (!Array.isArray(p.visualizadores) || p.visualizadores.some(e => !EMAIL.test(String(e))))) erros.push('visualizador com e-mail inválido em ' + nome(n));
  });
  tarefas.forEach(n => { if (!(props[n.id] || {}).equipe_id) avisos.push('a tarefa ' + nome(n) + ' não tem equipe'); });
  const resumo = { tarefas: tarefas.length, fins: fins.map(n => ({ id: n.id, nome: n.nome || null, resultado: (props[n.id] || {}).resultado || null })), temporizadores: nos.filter(n => n.tipo === 'temporizador').map(n => ({ id: n.id, duracao: deIso(n.duracao), destino: (sai.get(String(n.id)) || [])[0] || null, anexo_a: n.anexo_a || null })) };
  return { erros: [...new Set(erros)], avisos: [...new Set(avisos)], resumo };
}
/** propriedades limpas: só dos elementos que existem e só as chaves conhecidas */
function limparPropriedades(modelo, propriedades) {
  const ids = new Set(((modelo || {}).nos || []).map(n => String(n.id))), out = {};
  Object.keys(propriedades || {}).forEach(id => {
    if (!ids.has(id)) return;
    const p = propriedades[id] || {}, o = {};
    if (p.cor) o.cor = String(p.cor);
    if (p.equipe_id != null && p.equipe_id !== '') o.equipe_id = Number(p.equipe_id);
    if (Array.isArray(p.visualizadores) && p.visualizadores.length) o.visualizadores = [...new Set(p.visualizadores.map(e => String(e).trim().toLowerCase()).filter(Boolean))];
    if (p.tempo_medio) { const d = duracao(p.tempo_medio); if (d) o.tempo_medio = d; }
    if (p.formulario_id != null && p.formulario_id !== '') o.formulario_id = Number(p.formulario_id);
    if (p.obrigatorios && typeof p.obrigatorios === 'object' && Object.keys(p.obrigatorios).length) { o.obrigatorios = {}; Object.keys(p.obrigatorios).forEach(k => { o.obrigatorios[k] = !!p.obrigatorios[k]; }); }
    if (p.resultado === 'deferido' || p.resultado === 'indeferido') o.resultado = p.resultado;
    if (Object.keys(o).length) out[id] = o;
  });
  return out;
}
/** perfis que podem usar o fluxo */
function conferirPerfis(lista) {
  const l = [...new Set((Array.isArray(lista) ? lista : []).map(String))];
  const ruim = l.find(x => !PERFIS[x]); if (ruim) throw erro400('perfil inválido: ' + ruim);
  return l;
}
/** encerramento: resultado do fim alcançado (deferido/indeferido) */
const resultadoDe = (propriedades, fimId) => ((propriedades || {})[fimId] || {}).resultado || null;
/** temporizador de uma etapa: quando vence a partir da entrada e para onde vai */
function temporizadorDe(modelo, etapaId, entradaEm) {
  const t = ((modelo || {}).nos || []).find(n => n.tipo === 'temporizador' && String(n.anexo_a) === String(etapaId));
  if (!t) return null;
  const d = deIso(t.duracao), destino = (((modelo || {}).ligacoes || []).find(l => String(l.de) === String(t.id)) || {}).para || null;
  return d && destino ? { temporizador: t.id, vence_em: somar(entradaEm, d).toISOString(), destino } : null;
}

module.exports = { PERFIS, TIPOS, MASCARAS, duracao, paraIso, deIso, somar, emMinutos, conferirEquipe, conferirCategoria, tipoIcone, conferirCampo, conferirCampos, conferirGrupo,
  conferirPermissoes, conferirFormulario, expandir, cpfValido, telefoneValido, dataValida, validarRespostas, conferirModelo, limparPropriedades, conferirPerfis, resultadoDe, temporizadorDe, chave };

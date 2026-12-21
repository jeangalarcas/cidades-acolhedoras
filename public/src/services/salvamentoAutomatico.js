/**
 * SGA — Salvamento automático (F008: Luiziana nº 15): grava sozinho depois da edição, mostra os estados "salvando", "salvo"
 * e "erro" e tenta de novo, de forma controlada, quando a falha é passageira.
 *
 *   const s = SalvamentoAutomatico.criar({ salvar: async dados => resposta, aoEstado: (estado, info) => {}, espera, tentativas, base })
 *   s.mudou(dados)   nova versão para gravar (espera `espera` ms sem novas mudanças; vale sempre a última versão)
 *   s.agora()        grava já (por exemplo, no botão "Tentar agora" ou quando a rede volta)
 *   s.pendente()     há versão ainda não gravada?        s.parar()   deixa de gravar (a janela fechou, o escopo mudou)
 *   s.concluir()     grava já o que falta e devolve uma promessa com o resultado: { estado: 'salvo' | 'erro' | 'parado', info }
 *
 *   SalvamentoAutomatico.texto(estado, info)  → { texto, classe ('' | 'ok' | 'erro'), tentar }: a frase padrão de cada estado
 *   SalvamentoAutomatico.formulario({ raiz, ler, salvar, estado, tentar, eventos, espera, aoSalvo, comparar, inicial })
 *       liga um formulário: cada mudança dentro de `raiz` (eventos 'change' e, com eventos: ['input', 'change'], também a digitação)
 *       grava sozinha o que `ler()` devolver — { dados } para gravar, ou { falta: 'frase' } quando ainda não dá para gravar
 *       (a frase aparece no lugar do estado). Elementos com data-sem-auto ficam de fora. Voltar ao que já está gravado não envia
 *       nada. Devolve { sv, mudou(), concluir(), gravarAgora() } — gravarAgora() confere e grava já ("Gravar agora").
 *       comparar(dados) → o que conta para "já está gravado" (padrão: os dados inteiros); inicial = os dados já gravados ao abrir,
 *       quando ler() ainda não pode devolvê-los (por exemplo, falta o motivo).
 *
 * `salvar` lança um Error com `status` (0 = sem rede) e, quando a recusa é definitiva, `definitivo: true`.
 * Estados: 'salvando'; 'salvo' { em }; 'erro' { mensagem, status, definitivo, tentativa, de, proximaEm (ms; null = desistiu) }.
 * Nova tentativa só para falha passageira (sem rede, 408, 429, 5xx não definitivos): espera `base` × 2^(n−1) (2, 4, 8, 16 s),
 * até `tentativas` vezes; depois para e espera nova mudança, agora() ou a volta da rede. Recusa (4xx) não tenta de novo.
 * Uma gravação por vez: se mudar enquanto grava, a versão nova é gravada logo depois.
 */
const SalvamentoAutomatico = {
  criar(opcoes) {
    const op = { espera: 600, tentativas: 5, base: 2000 };           // opção não informada (undefined) fica com o padrão
    Object.keys(opcoes || {}).forEach(k => { if (opcoes[k] !== undefined) op[k] = opcoes[k]; });
    const st = { dados: undefined, versao: 0, salva: 0, timer: null, emCurso: false, tent: 0, parada: false, quem: [] };
    const responder = r => { const q = st.quem; st.quem = []; q.forEach(f => f(r)); };     // quem espera em concluir()
    const avisar = (e, info) => { try { if (op.aoEstado) op.aoEstado(e, info || {}); } catch (_) {} };
    const passageira = e => !(e && e.definitivo) && (!e || !e.status || e.status === 408 || e.status === 429 || e.status >= 500);
    const agendar = ms => { clearTimeout(st.timer); st.timer = setTimeout(rodar, ms); };
    async function rodar() {
      st.timer = null;
      if (st.parada || st.emCurso || st.versao === st.salva) return;
      st.emCurso = true; const v = st.versao; let falha = null;
      avisar('salvando');
      let infoSalvo = null;
      try { const r = await op.salvar(st.dados); st.salva = v; st.tent = 0; infoSalvo = { em: new Date(), resposta: r }; if (!st.parada) avisar('salvo', infoSalvo); }
      catch (e) { falha = e || new Error('falha ao salvar'); }
      st.emCurso = false;
      if (st.parada) return responder({ estado: 'parado', info: {} });
      if (falha) {
        const info = { mensagem: falha.message || 'falha ao salvar', status: falha.status == null ? null : falha.status };
        if (!passageira(falha)) { st.tent = 0; avisar('erro', Object.assign(info, { definitivo: true, proximaEm: null })); return responder({ estado: 'erro', info }); }
        st.tent++;
        if (st.tent >= op.tentativas) { const n = st.tent; st.tent = 0; avisar('erro', Object.assign(info, { tentativa: n, de: op.tentativas, proximaEm: null })); return responder({ estado: 'erro', info }); }
        const ms = op.base * Math.pow(2, st.tent - 1);
        avisar('erro', Object.assign(info, { tentativa: st.tent, de: op.tentativas, proximaEm: ms }));
        responder({ estado: 'erro', info });
        return agendar(ms);
      }
      if (st.versao !== st.salva) agendar(st.quem.length ? 0 : op.espera);   // mudou enquanto gravava (quem espera em concluir() não espera de novo)
      else responder({ estado: 'salvo', info: infoSalvo });
    }
    return {
      mudou(dados) { if (st.parada) return; st.dados = dados; st.versao++; st.tent = 0; if (!st.emCurso) agendar(op.espera); },
      agora() { if (st.parada || st.versao === st.salva) return; st.tent = 0; if (!st.emCurso) agendar(0); },
      pendente() { return st.versao !== st.salva; },
      parar() { st.parada = true; clearTimeout(st.timer); st.timer = null; responder({ estado: 'parado', info: {} }); },
      concluir() {
        if (st.parada) return Promise.resolve({ estado: 'parado', info: {} });
        if (st.versao === st.salva) return Promise.resolve({ estado: 'salvo', info: { nada: true } });
        const p = new Promise(ok => st.quem.push(ok));
        st.tent = 0; if (!st.emCurso) agendar(0);
        return p;
      },
    };
  },

  /** a frase de cada estado, igual em todas as telas */
  texto(estado, info) {
    const i = info || {}, hora = d => (d instanceof Date ? d : new Date()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (estado === 'salvando') return { texto: 'Salvando…', classe: '', tentar: false };
    if (estado === 'salvo') return { texto: 'Salvo às ' + hora(i.em) + '.', classe: 'ok', tentar: false };
    if (estado === 'falta') return { texto: i.mensagem || '', classe: 'erro', tentar: false };
    if (estado === 'erro') {
      if (i.definitivo) return { texto: 'Não foi salvo: ' + i.mensagem + '.', classe: 'erro', tentar: false };
      if (i.proximaEm) return { texto: 'Erro ao salvar (' + i.mensagem + '). Nova tentativa em ' + Math.round(i.proximaEm / 1000) + ' s (tentativa ' + i.tentativa + ' de ' + i.de + ').', classe: 'erro', tentar: true };
      return { texto: 'Não foi possível salvar depois de ' + i.de + ' tentativas (' + i.mensagem + ').', classe: 'erro', tentar: true };
    }
    return { texto: '', classe: '', tentar: false };
  },

  /** liga um formulário à gravação automática (ver o topo do arquivo) */
  formulario(o) {
    const pintar = (e, info) => {
      const t = this.texto(e, info), el = typeof o.estado === 'function' ? o.estado() : o.estado, bt = typeof o.tentar === 'function' ? o.tentar() : o.tentar;
      if (el) { el.textContent = t.texto; el.classList.remove('ok', 'erro'); if (t.classe) el.classList.add(t.classe); el.dataset.estado = e; }
      if (bt) bt.hidden = !t.tentar;
    };
    let salvo = null, enviado = null, ultimo = null;      // o que já está no servidor (chave), o último enviado e o último estado mostrado
    const chave = d => (o.comparar ? o.comparar(d) : JSON.stringify(d));
    if (o.inicial !== undefined) salvo = chave(o.inicial);
    else { try { const l0 = o.ler(); if (l0 && l0.dados !== undefined) salvo = chave(l0.dados); } catch (_) {} }
    const sv = this.criar({ espera: o.espera, salvar: o.salvar, aoEstado: (e, info) => {
      ultimo = e; pintar(e, info);
      if (e === 'salvo') { if (!sv.pendente()) salvo = enviado; if (o.aoSalvo) o.aoSalvo(info.resposta); }
    } });
    const mudou = () => {
      let l; try { l = o.ler(); } catch (err) { l = { falta: err.message }; }
      if (!l || l.falta) { ultimo = 'falta'; pintar('falta', { mensagem: (l && l.falta) || '' }); return false; }
      const js = chave(l.dados);
      if (js === salvo && !sv.pendente()) { if (ultimo === 'falta' || ultimo === 'salvando') { ultimo = null; pintar('', {}); } return true; }   // voltou ao que já está gravado: nada a enviar
      if (js === enviado && sv.pendente() && ultimo !== 'falta') return true;      // essa versão já está na fila ou sendo gravada: não envia duas vezes
      enviado = js; ultimo = 'salvando'; pintar('salvando', {}); sv.mudou(l.dados); return true;
    };
    const eventos = o.eventos || ['change'];
    eventos.forEach(ev => o.raiz.addEventListener(ev, e => {
      const t = e.target; if (!t || !t.matches || !t.matches('input,select,textarea') || t.closest('[data-sem-auto]')) return;
      if (ev === 'input' && /^(checkbox|radio|file)$/.test(t.type)) return;       // essas mudam pelo 'change'
      mudou();
    }));
    const bt = typeof o.tentar === 'function' ? o.tentar() : o.tentar;
    if (bt) { bt.hidden = true; bt.onclick = () => sv.agora(); }
    // "Gravar agora": confere o formulário e grava já o que falta; devolve o resultado (estado 'falta' quando ainda não dá para gravar)
    const gravarAgora = () => (mudou() ? sv.concluir() : Promise.resolve({ estado: 'falta', info: {} }));
    return { sv, mudou, concluir: () => sv.concluir(), gravarAgora, pintar };
  },
};
window.SalvamentoAutomatico = SalvamentoAutomatico;

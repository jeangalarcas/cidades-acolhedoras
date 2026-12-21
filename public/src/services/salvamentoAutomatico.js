/**
 * SGA — Salvamento automático (F008: Luiziana nº 15): grava sozinho depois da edição, mostra os estados "salvando", "salvo"
 * e "erro" e tenta de novo, de forma controlada, quando a falha é passageira.
 *
 *   const s = SalvamentoAutomatico.criar({ salvar: async dados => resposta, aoEstado: (estado, info) => {}, espera, tentativas, base })
 *   s.mudou(dados)   nova versão para gravar (espera `espera` ms sem novas mudanças; vale sempre a última versão)
 *   s.agora()        grava já (por exemplo, no botão "Tentar agora" ou quando a rede volta)
 *   s.pendente()     há versão ainda não gravada?        s.parar()   deixa de gravar (a janela fechou, o escopo mudou)
 *
 * `salvar` lança um Error com `status` (0 = sem rede) e, quando a recusa é definitiva, `definitivo: true`.
 * Estados: 'salvando'; 'salvo' { em }; 'erro' { mensagem, status, definitivo, tentativa, de, proximaEm (ms; null = desistiu) }.
 * Nova tentativa só para falha passageira (sem rede, 408, 429, 5xx não definitivos): espera `base` × 2^(n−1) (2, 4, 8, 16 s),
 * até `tentativas` vezes; depois para e espera nova mudança, agora() ou a volta da rede. Recusa (4xx) não tenta de novo.
 * Uma gravação por vez: se mudar enquanto grava, a versão nova é gravada logo depois.
 */
const SalvamentoAutomatico = {
  criar(opcoes) {
    const op = Object.assign({ espera: 600, tentativas: 5, base: 2000 }, opcoes);
    const st = { dados: undefined, versao: 0, salva: 0, timer: null, emCurso: false, tent: 0, parada: false };
    const avisar = (e, info) => { try { if (op.aoEstado) op.aoEstado(e, info || {}); } catch (_) {} };
    const passageira = e => !(e && e.definitivo) && (!e || !e.status || e.status === 408 || e.status === 429 || e.status >= 500);
    const agendar = ms => { clearTimeout(st.timer); st.timer = setTimeout(rodar, ms); };
    async function rodar() {
      st.timer = null;
      if (st.parada || st.emCurso || st.versao === st.salva) return;
      st.emCurso = true; const v = st.versao; let falha = null;
      avisar('salvando');
      try { const r = await op.salvar(st.dados); st.salva = v; st.tent = 0; if (!st.parada) avisar('salvo', { em: new Date(), resposta: r }); }
      catch (e) { falha = e || new Error('falha ao salvar'); }
      st.emCurso = false;
      if (st.parada) return;
      if (falha) {
        const info = { mensagem: falha.message || 'falha ao salvar', status: falha.status == null ? null : falha.status };
        if (!passageira(falha)) { st.tent = 0; return avisar('erro', Object.assign(info, { definitivo: true, proximaEm: null })); }
        st.tent++;
        if (st.tent >= op.tentativas) { const n = st.tent; st.tent = 0; return avisar('erro', Object.assign(info, { tentativa: n, de: op.tentativas, proximaEm: null })); }
        const ms = op.base * Math.pow(2, st.tent - 1);
        avisar('erro', Object.assign(info, { tentativa: st.tent, de: op.tentativas, proximaEm: ms }));
        return agendar(ms);
      }
      if (st.versao !== st.salva) agendar(op.espera);                 // mudou enquanto gravava
    }
    return {
      mudou(dados) { if (st.parada) return; st.dados = dados; st.versao++; st.tent = 0; if (!st.emCurso) agendar(op.espera); },
      agora() { if (st.parada || st.versao === st.salva) return; st.tent = 0; if (!st.emCurso) agendar(0); },
      pendente() { return st.versao !== st.salva; },
      parar() { st.parada = true; clearTimeout(st.timer); st.timer = null; },
    };
  },
};
window.SalvamentoAutomatico = SalvamentoAutomatico;

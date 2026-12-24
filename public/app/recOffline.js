/* SGA Cidadão — recadastramento sem sinal (F145: Planalto nº 49 e Nova Prata NP43): o que fica guardado no aparelho.
   Usa o IndexedDB do navegador, em duas gavetas:
     • planos — a cópia de um plano de trabalho (etapas, lotes e contornos), para abrir o plano sem rede;
     • fila   — o que foi feito sem rede (a etapa de um lote ou o preenchimento do BIC), com a hora do aparelho e uma chave
                própria, à espera do envio.
   Tudo é guardado por e-mail de login: outro usuário no mesmo aparelho não vê nem envia o que não é dele.
   Nada daqui vai ao servidor por conta própria: quem envia é a área do servidor (servidor.js), com o login da pessoa. */
(function () {
  const BANCO = 'sga_rec_offline', VERSAO = 1;
  let banco = null;
  const disponivel = () => { try { return !!window.indexedDB; } catch (_) { return false; } };
  const pedido = r => new Promise((ok, falhou) => { r.onsuccess = () => ok(r.result); r.onerror = () => falhou(r.error || new Error('falha ao guardar no aparelho')); });
  function abrir() {
    if (banco) return banco;
    banco = new Promise((ok, falhou) => {
      const r = indexedDB.open(BANCO, VERSAO);
      r.onupgradeneeded = () => {
        const b = r.result;
        b.createObjectStore('planos', { keyPath: 'k' }).createIndex('email', 'email');
        b.createObjectStore('fila', { keyPath: 'id', autoIncrement: true }).createIndex('email', 'email');
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { banco = null; falhou(r.error || new Error('não foi possível abrir os dados guardados no aparelho')); };
    });
    return banco;
  }
  const gaveta = async (nome, modo) => (await abrir()).transaction(nome, modo || 'readonly').objectStore(nome);
  const dono = email => String(email || '').trim().toLowerCase();
  const chaveDe = (email, plano) => dono(email) + '|' + plano;          // o número do plano é único no SGA; o município vai junto só para a lista

  /** chave do envio: um UUID versão 4, gerado no aparelho */
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* ── cópias dos planos ── */
  /** guardadoEm: quando a cópia veio do servidor (as marcações feitas depois no aparelho não mudam essa hora) */
  async function planoGuardar(email, ibge, municipio, cfg, plano, geo, guardadoEm, bic) {
    const reg = { k: chaveDe(email, plano.id), email: dono(email), ibge: String(ibge), municipio: municipio || '', plano_id: plano.id, guardado_em: guardadoEm || new Date().toISOString(), cfg, plano, geo, bic: bic || null };          // bic: os campos e os valores do BIC do plano, sem os sensíveis
    await pedido((await gaveta('planos', 'readwrite')).put(reg));
    return reg;
  }
  const planoLer = async (email, plano) => (await pedido((await gaveta('planos')).get(chaveDe(email, plano)))) || null;
  const planosDe = async email => (await pedido((await gaveta('planos')).index('email').getAll(dono(email)))).sort((a, b) => String(a.plano.nome).localeCompare(String(b.plano.nome), 'pt-BR'));
  const planoApagar = async (email, plano) => { await pedido((await gaveta('planos', 'readwrite')).delete(chaveDe(email, plano))); };

  /* ── fila do que espera o envio ── */
  async function filaPor(email, ibge, plano, lote, corpo, tipo) {
    const it = { tipo: tipo || 'etapa', email: dono(email), ibge: String(ibge), plano_id: plano.id, plano_nome: plano.nome, lote_id: lote, corpo, chave: uuid(), feito_em: new Date().toISOString(), estado: 'pendente', erro: null, conflito: false };
    it.id = await pedido((await gaveta('fila', 'readwrite')).add(it));
    return it;
  }
  const filaDe = async email => pedido((await gaveta('fila')).index('email').getAll(dono(email)));          // vem na ordem em que entrou (o id cresce)
  /** quantos envios esperam neste aparelho, por e-mail (para avisar quem ainda não entrou) */
  async function filaPorDono() {
    const out = {}; (await pedido((await gaveta('fila')).getAll())).forEach(x => { out[x.email] = (out[x.email] || 0) + 1; });
    return out;
  }
  const filaTirar = async id => { await pedido((await gaveta('fila', 'readwrite')).delete(id)); };
  async function filaMudar(id, campos) {
    const g = await gaveta('fila', 'readwrite'), it = await pedido(g.get(id)); if (!it) return null;
    Object.assign(it, campos); await pedido(g.put(it)); return it;
  }

  /** Envia, em ordem, o que espera o envio deste e-mail. mandar(item) faz o pedido ao servidor e rejeita com { status }.
   *  Sem rede, sessão encerrada, limite de pedidos ou servidor fora do ar: para e deixa o resto para depois.
   *  Recusa do servidor (4xx): o item fica na fila como recusado, com o motivo, e o envio segue com os demais. */
  let enviando = null;
  function filaEnviar(email, mandar) {
    if (enviando) return enviando;
    enviando = (async () => {
      const res = { enviados: 0, recusados: 0, parou: null, itens: [] };
      for (const it of (await filaDe(email)).filter(x => x.estado === 'pendente')) {
        try { await mandar(it); await filaTirar(it.id); res.enviados++; res.itens.push(it); }
        catch (e) {
          if (!e.status || e.status === 401 || e.status === 429 || e.status >= 500) { res.parou = e; break; }
          await filaMudar(it.id, { estado: 'recusado', erro: e.message || 'recusado pelo servidor', conflito: !!(e.dados && e.dados.conflito) }); res.recusados++;
        }
      }
      return res;
    })();
    const fim = () => { enviando = null; };
    enviando.then(fim, fim);
    return enviando;
  }

  window.recOffline = { disponivel, uuid, planoGuardar, planoLer, planosDe, planoApagar, filaPor, filaDe, filaPorDono, filaTirar, filaMudar, filaEnviar };
})();

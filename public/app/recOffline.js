/* SGA Cidadão — recadastramento sem sinal (F145: Planalto nº 49 e Nova Prata NP43): o que fica guardado no aparelho.
   Usa o IndexedDB do navegador, em duas gavetas:
     • planos — a cópia de um plano de trabalho (etapas, lotes e contornos), para abrir o plano sem rede;
     • fila   — o que foi feito sem rede (a etapa de um lote ou o preenchimento do BIC), com a hora do aparelho e uma chave
                própria, à espera do envio;
     • blocos — as imagens do fundo do mapa (camadas base do próprio município) guardadas para um plano (recFundo.js);
     • fotos — as fotos tiradas sem rede, cada uma ligada pela chave a um item da fila; sai junto com o item (enviado ou descartado).
   Tudo é guardado por e-mail de login: outro usuário no mesmo aparelho não vê nem envia o que não é dele.
   Nada daqui vai ao servidor por conta própria: quem envia é a área do servidor (servidor.js), com o login da pessoa. */
(function () {
  const BANCO = 'sga_rec_offline', VERSAO = 3;          // v2: gaveta dos blocos do fundo do mapa; v3: gaveta das fotos que esperam o envio
  let banco = null;
  const TRAVA = 'feche as outras abas do aplicativo, para atualizar os dados guardados no aparelho';
  const disponivel = () => { try { return !!window.indexedDB; } catch (_) { return false; } };
  const pedido = r => new Promise((ok, falhou) => { r.onsuccess = () => ok(r.result); r.onerror = () => falhou(r.error || new Error('falha ao guardar no aparelho')); });
  function abrir() {
    if (banco) return banco;
    banco = new Promise((ok, falhou) => {
      const r = indexedDB.open(BANCO, VERSAO);
      r.onupgradeneeded = () => {          // cria só o que falta: quem já tinha a versão 1 conserva os planos e a fila
        const b = r.result, tem = n => b.objectStoreNames.contains(n);
        if (!tem('planos')) b.createObjectStore('planos', { keyPath: 'k' }).createIndex('email', 'email');
        if (!tem('fila')) b.createObjectStore('fila', { keyPath: 'id', autoIncrement: true }).createIndex('email', 'email');
        if (!tem('blocos')) b.createObjectStore('blocos', { keyPath: 'k' }).createIndex('dono', 'dono');
        if (!tem('fotos')) b.createObjectStore('fotos', { keyPath: 'chave' });
      };
      /* Outra aba do aplicativo, ainda na versão anterior, segura o banco: quem pediu recebe o aviso e os próximos pedidos também (a promessa
         recusada fica em `banco`); este pedido de abertura segue à espera de a outra aba fechar. Abrir de novo não adianta: o novo pedido
         ficaria na fila atrás deste, sem resposta. */
      r.onblocked = () => falhou(new Error(TRAVA));
      r.onsuccess = () => {
        const b = r.result; b.onversionchange = () => { b.close(); banco = null; };          // outra aba com versão mais nova: esta solta o banco
        banco = Promise.resolve(b);          // se o pedido tinha ficado à espera (a outra aba fechou), os próximos pedidos passam
        ok(b);
      };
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
  async function planoGuardar(email, ibge, municipio, cfg, plano, geo, guardadoEm, bic, fundo) {
    // bic: os campos e os valores do BIC do plano, sem os sensíveis; fundo: as camadas base do município cujos blocos estão guardados (recFundo.js)
    const reg = { k: chaveDe(email, plano.id), email: dono(email), ibge: String(ibge), municipio: municipio || '', plano_id: plano.id, guardado_em: guardadoEm || new Date().toISOString(), cfg, plano, geo, bic: bic || null, fundo: fundo || {} };
    await pedido((await gaveta('planos', 'readwrite')).put(reg));
    return reg;
  }
  const planoLer = async (email, plano) => (await pedido((await gaveta('planos')).get(chaveDe(email, plano)))) || null;
  const planosDe = async email => (await pedido((await gaveta('planos')).index('email').getAll(dono(email)))).sort((a, b) => String(a.plano.nome).localeCompare(String(b.plano.nome), 'pt-BR'));
  const planoApagar = async (email, plano) => { await blocosApagar(email, plano); await pedido((await gaveta('planos', 'readwrite')).delete(chaveDe(email, plano))); };          // o fundo do mapa guardado sai junto

  /* ── blocos do fundo do mapa, por plano e por camada ── */
  const chaveBloco = (email, plano, cam, z, x, y) => chaveDe(email, plano) + '|' + cam + '|' + z + '/' + x + '/' + y;
  /** as chaves de uma camada do plano ficam todas entre estes dois limites (':' vem depois de '9' e antes das letras) */
  const faixaDe = (email, plano, cam) => IDBKeyRange.bound(chaveDe(email, plano) + '|' + cam + '|', chaveDe(email, plano) + '|' + cam + '|:', false, true);
  async function blocoGuardar(email, plano, cam, z, x, y, tipo, dados) {
    await pedido((await gaveta('blocos', 'readwrite')).put({ k: chaveBloco(email, plano, cam, z, x, y), dono: chaveDe(email, plano), cam, tipo, dados, bytes: dados.byteLength }));
  }
  const blocoLer = async (email, plano, cam, z, x, y) => (await pedido((await gaveta('blocos')).get(chaveBloco(email, plano, cam, z, x, y)))) || null;
  /** quantos blocos cada camada do plano tem guardados: { <camada>: n } (lê só as chaves, não as imagens) */
  async function blocosContagem(email, plano) {
    const g = await gaveta('blocos'), out = {}, ini = chaveDe(email, plano).length + 1;
    await new Promise((ok, falhou) => {
      const r = g.index('dono').openKeyCursor(IDBKeyRange.only(chaveDe(email, plano)));
      r.onerror = () => falhou(r.error);
      r.onsuccess = () => { const c = r.result; if (!c) return ok(); const cam = String(c.primaryKey).slice(ini).split('|')[0]; out[cam] = (out[cam] || 0) + 1; c.continue(); };
    });
    return out;
  }
  /** apaga os blocos de uma camada do plano, ou de todas (sem `cam`) */
  async function blocosApagar(email, plano, cam) {
    const g = await gaveta('blocos', 'readwrite');
    if (cam != null) return pedido(g.delete(faixaDe(email, plano, cam)));
    await new Promise((ok, falhou) => {
      const r = g.index('dono').openKeyCursor(IDBKeyRange.only(chaveDe(email, plano)));
      r.onerror = () => falhou(r.error);
      r.onsuccess = () => { const c = r.result; if (!c) return ok(); g.delete(c.primaryKey); c.continue(); };
    });
  }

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
  /** tira o item da fila; se é uma foto, a imagem guardada sai junto, na mesma transação */
  async function filaTirar(id) {
    const t = (await abrir()).transaction(['fila', 'fotos'], 'readwrite'), g = t.objectStore('fila');
    const it = await pedido(g.get(id));
    if (it && it.tipo === 'foto') t.objectStore('fotos').delete(it.chave);
    g.delete(id);
    await new Promise((ok, falhou) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => falhou(t.error || new Error('falha ao guardar no aparelho')); });
  }

  /* ── fotos tiradas sem rede (ou com a sessão vencida): a imagem e o item da fila entram juntos, ou nenhum dos dois ── */
  const MAX_FOTOS = 300;          // fotos à espera do envio, por e-mail, neste aparelho: escolha técnica, para caber no aparelho
  async function fotoPor(email, ibge, plano, lote, corpo, tipo, dados, chave) {          // chave: a do envio com rede que não teve resposta (o reenvio leva a mesma)
    const pend = (await filaDe(email)).filter(x => x.tipo === 'foto').length;
    if (pend >= MAX_FOTOS) throw new Error('já há ' + MAX_FOTOS + ' fotos guardadas neste aparelho à espera do envio: envie-as antes de tirar outras');
    const it = { tipo: 'foto', email: dono(email), ibge: String(ibge), plano_id: plano.id, plano_nome: plano.nome, lote_id: lote, corpo, chave: chave || uuid(), feito_em: new Date().toISOString(), estado: 'pendente', erro: null, conflito: false, bytes: dados.byteLength };
    const t = (await abrir()).transaction(['fila', 'fotos'], 'readwrite');
    t.objectStore('fotos').put({ chave: it.chave, tipo, dados });
    const r = t.objectStore('fila').add(it);
    await new Promise((ok, falhou) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => falhou(t.error || new Error('falha ao guardar no aparelho')); });
    it.id = r.result;
    return it;
  }
  /** a imagem de uma foto da fila: { chave, tipo, dados } ou nulo */
  const fotoLer = async chave => (await pedido((await gaveta('fotos')).get(chave))) || null;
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

  window.recOffline = { disponivel, uuid, planoGuardar, planoLer, planosDe, planoApagar, blocoGuardar, blocoLer, blocosContagem, blocosApagar, MAX_FOTOS, fotoPor, fotoLer, filaPor, filaDe, filaPorDono, filaTirar, filaMudar, filaEnviar };
})();

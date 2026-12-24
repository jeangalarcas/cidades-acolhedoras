/**
 * SGA — Aplicativo do cidadão: conta e camadas (F147; Planalto nº 141 e 142; Nova Prata NP36 e NP37) · servidor: server/routes/appCidadao.js
 *
 * Seção da janela "BIC e acesso" (quem tem a permissão de configuração):
 * • abrir ou fechar a criação de conta pelo aplicativo no município e o limite de contas por endereço IP;
 * • escolher as camadas que o aplicativo mostra (do cadastro ou camadas base do município), a ordem, o nome e se começam ligadas.
 * As camadas do cadastro levam ao aplicativo só os campos de "Informações abertas ao público". Tudo grava sozinho (F008).
 */
const AppCidadaoConfig = {
  _C() { return window.CadastroMapa; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(C._API + '/api/app/' + C._ibge + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error((j && j.erro) || ('erro ' + r.status)), { status: r.status, definitivo: r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 });
    return j;
  },
  async montar(alvo) {
    if (!alvo) return;
    const C = this._C(), E = x => C.esc(x);
    let d;
    try { d = await this._req('GET', '/config'); }
    catch (e) { alvo.innerHTML = '<div class="cdt-nota" id="ap-fora">' + E(e.status === 503 ? 'A conta e as camadas do aplicativo ainda não estão habilitadas neste ambiente.' : e.message) + '</div>'; return; }
    const quando = t => E(new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }));
    const RES = { convidado: 'convite enviado', existente: 'e-mail já cadastrado', falha: 'falhou' };
    const opcoes = (c) => '<option value="">— escolha —</option><optgroup label="Camadas do cadastro">' +
        d.opcoes.cadastro.map(o => '<option value="cadastro|' + o.camada + '"' + (c.tipo === 'cadastro' && c.camada === o.camada ? ' selected' : '') + '>' + E(o.rotulo) + '</option>').join('') + '</optgroup>' +
      (d.opcoes.base.length ? '<optgroup label="Camadas base do município">' + d.opcoes.base.map(o => '<option value="base|' + o.id + '"' + (c.tipo === 'base' && Number(c.base_id) === o.id ? ' selected' : '') + '>' + E(o.nome) + ' (' + E(o.tipo.toUpperCase()) + ')</option>').join('') + '</optgroup>' : '');
    const linha = c => '<tr><td style="white-space:nowrap"><button class="cdt-b" data-ap-mv="-1" title="Sobe">↑</button><button class="cdt-b" data-ap-mv="1" title="Desce">↓</button></td>' +
      '<td><select class="ap-qual">' + opcoes(c) + '</select></td><td><input type="text" class="ap-nome" maxlength="60" value="' + E(c.nome || '') + '" placeholder="nome no aplicativo"></td>' +
      '<td style="text-align:center"><input type="checkbox" class="ap-lig"' + (c.ligada ? ' checked' : '') + '></td><td><button class="cdt-b" data-ap-tira title="Tira a camada do aplicativo">✕</button></td></tr>';
    alvo.innerHTML = '<div class="cdt-nota">Com a conta aberta, o aplicativo mostra "Criar conta": a pessoa informa nome e e-mail e recebe um convite para criar a senha. ' +
        'A conta de cidadão não entra no painel: serve para guardar o perfil (nome, data de nascimento e celular), os pedidos de serviço e ver o mapa com as camadas abaixo. ' + E(d.aviso_email) + '</div>' +
      '<div class="bc-msg" id="ap-msg"></div>' +
      '<div class="bc-form" id="ap-conta" style="flex-direction:row;flex-wrap:wrap;align-items:flex-end;gap:8px">' +
        '<label style="flex-direction:row;align-items:center;gap:5px"><input type="checkbox" id="ap-on"' + (d.conta_aberta ? ' checked' : '') + '> criação de conta aberta</label>' +
        '<label>Contas por endereço IP <input type="number" id="ap-lim" min="1" max="100" step="1" value="' + E(d.limite_por_ip) + '" style="width:70px"></label>' +
        '<label>a cada (dias) <input type="number" id="ap-dias" min="1" max="365" step="1" value="' + E(d.periodo_dias) + '" style="width:70px"></label>' +
        '<button class="cdt-b" id="ap-salvar" title="Cada mudança já grava sozinha; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b" id="ap-tentar" hidden>Tentar agora</button></div>' +
      '<div class="cdt-nota" id="ap-resumo">Padrão: ' + d.padrao.limite_por_ip + ' contas por endereço a cada ' + d.padrao.periodo_dias + ' dias. ' +
        (d.definido ? 'Alterado por ' + E(d.atualizado_por || '—') + ' em ' + quando(d.atualizado_em) + '. ' : 'Ainda fechada: nunca foi configurada. ') + '<span id="ap-contas">' + d.contas + '</span> conta(s) de cidadão neste município.</div>' +
      (d.pedidos.length ? '<div style="max-height:180px;overflow:auto"><table class="bc-tab" id="ap-ped"><thead><tr><th>Quando</th><th>E-mail</th><th>Endereço IP</th><th>Resultado</th></tr></thead><tbody>' +
          d.pedidos.map(x => '<tr><td style="white-space:nowrap">' + quando(x.criado_em) + '</td><td>' + E(x.email) + '</td><td>' + E(x.ip) + '</td><td>' + E(RES[x.resultado] || x.resultado) + (x.detalhe ? ' · ' + E(x.detalhe) : '') + '</td></tr>').join('') +
          '</tbody></table></div>' : '<div class="cdt-nota">Nenhum pedido de conta ainda.</div>') +
      '<h4 style="margin:12px 0 4px;font-size:13px">Camadas que o aplicativo mostra</h4>' +
      '<div class="cdt-nota">Na ordem abaixo. As camadas do cadastro aparecem no aplicativo só com os campos de "Informações abertas ao público": ' +
        d.opcoes.cadastro.map(o => E(o.rotulo) + ' (' + (o.campos.length ? E(o.campos.join(', ')) : 'só o desenho') + ')').join('; ') + '. Camada base em GeoTIFF não vai ao aplicativo. Estas camadas aparecem no "Mapa do município" do cidadão e, na área do servidor, no mapa do plano de recadastramento.</div>' +
      '<div style="overflow:auto"><table class="bc-tab" id="ap-cam"><thead><tr><th></th><th>Camada</th><th>Nome no aplicativo</th><th>Começa ligada</th><th></th></tr></thead><tbody>' + d.camadas.map(linha).join('') + '</tbody></table></div>' +
      '<div class="bc-msg" id="ap-cmsg" role="status" aria-live="polite"></div>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="ap-mais">＋ Camada</button><button class="cdt-b" id="ap-csalvar" title="Cada mudança já grava sozinha; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b" id="ap-ctentar" hidden>Tentar agora</button></div>';
    // conta: grava sozinha a cada mudança
    const conta = SalvamentoAutomatico.formulario({
      raiz: alvo.querySelector('#ap-conta'), estado: alvo.querySelector('#ap-msg'), tentar: alvo.querySelector('#ap-tentar'),
      ler: () => {
        const lim = Number(alvo.querySelector('#ap-lim').value), dias = Number(alvo.querySelector('#ap-dias').value);
        if (!Number.isInteger(lim) || !Number.isInteger(dias)) return { falta: 'Use números inteiros no limite e nos dias.' };
        return { dados: { conta_aberta: alvo.querySelector('#ap-on').checked, limite_por_ip: lim, periodo_dias: dias } };
      },
      salvar: dd => this._req('PUT', '/config', dd),
      aoSalvo: r => { const m = alvo.querySelector('#ap-msg'); if (m && r) m.textContent += r.conta_aberta ? ' Criação de conta aberta no aplicativo.' : ' Criação de conta fechada.'; },
    });
    alvo.querySelector('#ap-salvar').onclick = () => conta.gravarAgora();
    // camadas: a lista inteira grava sozinha; linha sem camada escolhida fica de fora até ter uma
    const corpo = alvo.querySelector('#ap-cam tbody');
    const lerCamadas = () => {
      const linhas = [...corpo.querySelectorAll('tr')], lista = [], vistas = new Set();
      for (let i = 0; i < linhas.length; i++) {
        const v = linhas[i].querySelector('.ap-qual').value; if (!v) continue;
        if (vistas.has(v)) return { falta: 'A camada da linha ' + (i + 1) + ' já está na lista: escolha outra ou tire a linha.' };
        vistas.add(v);
        const [tipo, qual] = v.split('|'), nome = linhas[i].querySelector('.ap-nome').value.trim();
        if (nome && (nome.length < 2 || nome.length > 60)) return { falta: 'O nome da linha ' + (i + 1) + ' tem de 2 a 60 caracteres.' };
        lista.push(Object.assign(tipo === 'base' ? { tipo, base_id: Number(qual) } : { tipo, camada: qual }, { nome, ligada: linhas[i].querySelector('.ap-lig').checked }));
      }
      return { dados: { camadas: lista } };
    };
    const chaveDe = c => c.tipo + '|' + (c.tipo === 'base' ? c.base_id : c.camada), nomes = new Map(d.camadas.map(c => [chaveDe(c), c.nome]));     // o nome gravado de cada camada
    const camadas = SalvamentoAutomatico.formulario({
      raiz: alvo.querySelector('#ap-cam'), estado: alvo.querySelector('#ap-cmsg'), tentar: alvo.querySelector('#ap-ctentar'), eventos: ['input', 'change'],
      ler: lerCamadas, salvar: dd => this._req('PUT', '/config/camadas', dd),
      aoSalvo: r => {          // o servidor devolve o nome que ficou (o rótulo da camada, quando o campo estava vazio)
        if (!r || !r.camadas) return;
        r.camadas.forEach(c => nomes.set(chaveDe(c), c.nome));
        const linhas = [...corpo.querySelectorAll('tr')].filter(tr => tr.querySelector('.ap-qual').value);
        r.camadas.forEach((c, i) => { const inp = linhas[i] && linhas[i].querySelector('.ap-nome'); if (inp && !inp.value.trim() && document.activeElement !== inp) inp.value = c.nome; });
      },
    });
    // nome deixado em branco: ao sair do campo, aparece o nome que está gravado (com gravação em curso, quem preenche é o aoSalvo)
    corpo.addEventListener('focusout', e => {
      const inp = e.target && e.target.classList && e.target.classList.contains('ap-nome') ? e.target : null; if (!inp || inp.value.trim() || camadas.sv.pendente()) return;
      const v = inp.closest('tr').querySelector('.ap-qual').value; if (nomes.has(v)) inp.value = nomes.get(v);
    });
    corpo.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const tr = b.closest('tr');
      if (b.dataset.apMv) { const outro = b.dataset.apMv === '-1' ? tr.previousElementSibling : tr.nextElementSibling; if (!outro) return; if (b.dataset.apMv === '-1') corpo.insertBefore(tr, outro); else corpo.insertBefore(outro, tr); }
      else if (b.dataset.apTira !== undefined) tr.remove();
      else return;
      camadas.mudou();
    });
    alvo.querySelector('#ap-mais').onclick = () => {
      if (corpo.querySelectorAll('tr').length >= d.max_camadas) { const m = alvo.querySelector('#ap-cmsg'); m.textContent = 'No máximo ' + d.max_camadas + ' camadas no aplicativo.'; m.classList.add('erro'); return; }
      corpo.insertAdjacentHTML('beforeend', linha({}));
    };
    alvo.querySelector('#ap-csalvar').onclick = () => camadas.gravarAgora();
  },
};
window.AppCidadaoConfig = AppCidadaoConfig;

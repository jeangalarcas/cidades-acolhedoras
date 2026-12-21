/**
 * SGA — Perfis e permissões do município (F018), na janela "BIC e acesso" (só o administrador).
 * O administrador cria perfis (por exemplo "Fiscal", "Cadastrador", "Consulta"), marca o que cada um pode
 * (pesquisar, ver arquivos, anexar, configurar, editar cada camada) e liga cada usuário, pelo e-mail de login, a um perfil.
 * O servidor confere a permissão em cada requisição: a mudança vale na hora. Usuário sem perfil só pesquisa e vê arquivos.
 * Dados pessoais continuam só para o administrador e os técnicos responsáveis (lista acima, na mesma janela).
 */
const PerfisCadastro = {
  _C() { return window.CadastroMapa; },
  _req(metodo, caminho, corpo) { return BicCadastro._req(metodo, caminho, corpo); },

  async montar(alvo, aviso) {
    if (!alvo) return;
    const C = this._C(), E = x => C.esc(x);
    let d;
    try { d = await this._req('GET', '/perfis'); }
    catch (e) { alvo.innerHTML = '<div class="cdt-nota">' + E(e.status === 503 ? 'Os perfis e permissões ainda não estão habilitados neste ambiente.' : e.message) + '</div>'; return; }
    const rot = {}; d.recursos.forEach(r => { rot[r.chave] = r.rotulo; });
    const semPerfil = d.sem_perfil.map(k => rot[k] || k).join('; ');
    const caixas = marcadas => '<div class="pf-rec">' + d.recursos.map(r => '<label title="' + E(r.rotulo) + '"><input type="checkbox" data-rec="' + E(r.chave) + '"' +
      ((marcadas || []).includes(r.chave) ? ' checked' : '') + '> ' + E(r.rotulo) + '</label>').join('') + '</div>';
    const opcoes = sel => '<option value="">— sem perfil (só pesquisa e arquivos) —</option>' + d.perfis.map(p => '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + E(p.nome) + '</option>').join('');
    alvo.innerHTML = '<style>.pf-rec{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:2px 10px;font-size:11.5px;margin:4px 0}.pf-rec label{display:flex;gap:4px;align-items:flex-start;color:#222}' +
        '.pf-perfil{border:1px solid #d6dcd9;border-radius:5px;padding:6px 8px;margin:6px 0;background:#fbfcfb}.pf-perfil summary{cursor:pointer;font-weight:600;color:#223}.pf-perfil .pf-m{font-weight:400;color:#556;font-size:11px}</style>' +
      '<div class="cdt-nota">Cada perfil diz o que o usuário pode fazer neste município; o servidor confere em cada requisição, então a mudança vale na hora. ' +
        'Usuário sem perfil: ' + E(semPerfil) + '. O administrador pode tudo. Ver e alterar dados pessoais continua dependendo da indicação de técnico responsável.</div>' +
      '<div class="bc-msg" id="pf-msg">' + E(aviso || '') + '</div>' +
      (d.perfis.length ? d.perfis.map(p => '<details class="pf-perfil" data-pid="' + p.id + '"><summary>' + E(p.nome) + ' <span class="pf-m">· ' + p.permissoes.length + ' permissões · ' + p.membros.length + ' usuário(s)' +
          (p.atualizado_por ? ' · alterado por ' + E(p.atualizado_por) : '') + '</span></summary>' +
          '<div class="bc-form"><label>Nome <input type="text" class="pf-nome" maxlength="80" value="' + E(p.nome) + '"></label>' +
          '<label>Descrição (opcional) <input type="text" class="pf-desc" maxlength="300" value="' + E(p.descricao || '') + '"></label></div>' + caixas(p.permissoes) +
          '<div class="cdt-nota">Usuários neste perfil: ' + (p.membros.length ? p.membros.map(E).join(', ') : 'nenhum') + '</div>' +
          '<div class="bc-msg pf-estado" role="status" aria-live="polite"></div>' +
          '<div class="cdt-acoes"><button class="cdt-b" data-pf="gravar" title="Cada mudança já grava sozinha; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b pf-tentar" hidden>Tentar agora</button><button class="cdt-b" data-pf="excluir"' + (p.membros.length ? ' disabled title="Mude o perfil dos usuários antes de excluir"' : '') + '>Excluir perfil</button></div></details>').join('')
        : '<div class="cdt-nota">Nenhum perfil criado ainda: todo usuário que não é administrador só pesquisa e vê arquivos.</div>') +
      '<details class="pf-perfil" id="pf-novo"><summary>＋ Novo perfil</summary><div class="bc-form"><label>Nome <input type="text" class="pf-nome" maxlength="80" placeholder="ex.: Fiscal de obras"></label>' +
        '<label>Descrição (opcional) <input type="text" class="pf-desc" maxlength="300"></label></div>' + caixas(d.sem_perfil) +
        '<div class="cdt-acoes"><button class="cdt-b cdt-pri" data-pf="criar">Criar perfil</button></div></details>' +
      '<h4 style="margin:10px 0 2px;font-size:12.5px">Perfil de cada usuário</h4>' +
      '<table class="bc-tab" id="pf-usu"><thead><tr><th>E-mail de login</th><th>Perfil</th><th>Desde</th><th></th></tr></thead><tbody>' +
        (d.usuarios.length ? d.usuarios.map(u => '<tr data-email="' + E(u.email) + '"><td>' + E(u.email) + (u.ja_acessou ? '' : ' <span class="cdt-cinza">(ainda não acessou)</span>') + '</td><td><select class="pf-sel">' + opcoes(u.perfil_id) + '</select></td>' +
            '<td>' + E(u.concedido_por || '') + (u.concedido_em ? ' · ' + E(new Date(u.concedido_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) : '') + '</td><td><button class="cdt-b" data-pf="ligar">Gravar</button></td></tr>').join('')
          : '<tr><td colspan="4" class="cdt-cinza">Nenhum usuário com perfil neste município.</td></tr>') + '</tbody></table>' +
      '<div class="bc-form" style="flex-direction:row;flex-wrap:wrap;align-items:flex-end;gap:8px"><label style="flex:1;min-width:220px">E-mail de login do usuário <input id="pf-email" type="text" maxlength="254" autocomplete="off" placeholder="nome@prefeitura.gov.br"></label>' +
        '<label style="min-width:200px">Perfil <select id="pf-perfil-novo">' + opcoes(null) + '</select></label><button class="cdt-b cdt-pri" data-pf="ligar-novo">Dar o perfil</button></div>' +
      '<h4 style="margin:12px 0 2px;font-size:12.5px">Autocadastro</h4><div id="pf-auto"><div class="cdt-nota">Carregando…</div></div>';
    const msg = (t, erro) => { const m = alvo.querySelector('#pf-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); if (erro) m.scrollIntoView({ block: 'nearest' }); };
    const ler = bloco => ({ nome: bloco.querySelector('.pf-nome').value.trim(), descricao: bloco.querySelector('.pf-desc').value.trim(),
      permissoes: Object.fromEntries([...bloco.querySelectorAll('[data-rec]')].map(c => [c.dataset.rec, c.checked])) });
    const fazer = async (bt, fn, ok) => { bt.disabled = true; try { await fn(); await this.montar(alvo, ok); } catch (e) { bt.disabled = false; msg(e.message, true); } };
    // F008: nome, descrição e permissões de cada perfil gravam sozinhos a cada mudança e valem na próxima ação de cada usuário dele
    const forms = {};
    alvo.querySelectorAll('details[data-pid]').forEach(bloco => {
      forms[bloco.dataset.pid] = SalvamentoAutomatico.formulario({
        raiz: bloco, estado: bloco.querySelector('.pf-estado'), tentar: bloco.querySelector('.pf-tentar'),
        ler: () => { const l = ler(bloco); return l.nome.length < 2 ? { falta: 'O nome do perfil tem de 2 a 80 caracteres.' } : { dados: l }; },
        salvar: dd => this._req('PUT', '/perfil/' + bloco.dataset.pid, dd),
        aoSalvo: r => {
          const sm = bloco.querySelector('summary'), l = ler(bloco), n = Object.values(l.permissoes).filter(Boolean).length;
          if (sm && sm.firstChild) sm.firstChild.textContent = l.nome + ' ';
          const pm = sm && sm.querySelector('.pf-m'); if (pm) pm.textContent = pm.textContent.replace(/^· \d+ permissões/, '· ' + n + ' permissões');
          const e = bloco.querySelector('.pf-estado'); if (e) e.textContent += ' Vale na próxima ação de cada usuário dele.';
        },
      });
    });
    alvo.onclick = ev => {
      const bt = ev.target.closest('[data-pf]'); if (!bt || bt.disabled) return;
      const acao = bt.dataset.pf, bloco = bt.closest('[data-pid]'), linha = bt.closest('tr[data-email]');
      if (acao === 'criar') return fazer(bt, () => this._req('POST', '/perfis', ler(alvo.querySelector('#pf-novo'))), 'Perfil criado.');
      if (acao === 'gravar') return forms[bloco.dataset.pid] && forms[bloco.dataset.pid].gravarAgora();
      if (acao === 'excluir') {
        if (bt.dataset.certo !== '1') { bt.dataset.certo = '1'; bt.textContent = 'Confirmar exclusão'; bt.classList.add('cdt-pri'); return; }
        return fazer(bt, () => this._req('DELETE', '/perfil/' + bloco.dataset.pid), 'Perfil excluído.');
      }
      if (acao === 'ligar') { const v = linha.querySelector('.pf-sel').value;
        return fazer(bt, () => this._req('PUT', '/acesso/usuario', { email: linha.dataset.email, perfil_id: v ? Number(v) : null }), v ? 'Perfil do usuário trocado: vale na hora.' : 'Perfil retirado: o usuário volta a só pesquisar e ver arquivos.'); }
      if (acao === 'ligar-novo') { const v = alvo.querySelector('#pf-perfil-novo').value;
        if (!v) return msg('Escolha o perfil.', true);
        return fazer(bt, () => this._req('PUT', '/acesso/usuario', { email: alvo.querySelector('#pf-email').value.trim(), perfil_id: Number(v) }), 'Perfil dado ao usuário: vale na hora.'); }
    };
    if (C) C._acessoCache = null;     // o próprio administrador volta a ler o acesso na próxima tela
    this._autocadastro(alvo.querySelector('#pf-auto'), d.perfis);
  },

  /** F017: o administrador abre o autocadastro do município, escolhe o perfil de quem se cadastra e o limite por endereço IP */
  async _autocadastro(alvo, perfis, aviso) {
    if (!alvo) return;
    const C = this._C(), E = x => C.esc(x);
    let d;
    try { d = await this._req('GET', '/autocadastro/config'); }
    catch (e) { alvo.innerHTML = '<div class="cdt-nota">' + E(e.status === 503 ? 'O autocadastro ainda não está habilitado neste ambiente.' : e.message) + '</div>'; return; }
    const quando = t => E(new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }));
    const RES = { convidado: 'convite enviado', existente: 'e-mail já cadastrado', falha: 'falhou' };
    alvo.innerHTML = '<div class="cdt-nota">Com o autocadastro aberto, a tela de login mostra “Não tem acesso? Cadastre-se”: a pessoa informa nome e e-mail e recebe um convite para criar a senha. ' +
        'Ela entra só neste município, com o perfil escolhido abaixo, e vê aqui o que todo usuário logado vê (por exemplo, o mapa e as fichas do cadastro, sem dados pessoais). ' +
        'O limite por endereço de internet é conferido no servidor. ' + E(d.aviso_email) + '</div>' +
      '<div class="bc-msg" id="pf-auto-msg">' + E(aviso || '') + '</div>' +
      '<div class="bc-form" style="flex-direction:row;flex-wrap:wrap;align-items:flex-end;gap:8px">' +
        '<label style="flex-direction:row;align-items:center;gap:5px"><input type="checkbox" id="pf-auto-on"' + (d.habilitado ? ' checked' : '') + '> aberto</label>' +
        '<label style="min-width:200px">Perfil de quem se cadastra <select id="pf-auto-perfil"><option value="">— escolha —</option>' +
          perfis.map(p => '<option value="' + p.id + '"' + (p.id === d.perfil_id ? ' selected' : '') + '>' + E(p.nome) + '</option>').join('') + '</select></label>' +
        '<label>Cadastros por endereço IP <input type="number" id="pf-auto-lim" min="1" max="100" step="1" value="' + E(d.limite_por_ip) + '" style="width:70px"></label>' +
        '<label>a cada (dias) <input type="number" id="pf-auto-dias" min="1" max="365" step="1" value="' + E(d.periodo_dias) + '" style="width:70px"></label>' +
        '<button class="cdt-b" id="pf-auto-salvar" title="Cada mudança já grava sozinha; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b" id="pf-auto-tentar" hidden>Tentar agora</button></div>' +
      '<div class="cdt-nota">Padrão: ' + d.padrao.limite_por_ip + ' cadastro por endereço a cada ' + d.padrao.periodo_dias + ' dias (Luiziana nº 21). ' +
        (d.definido ? 'Alterado por ' + E(d.atualizado_por || '—') + ' em ' + quando(d.atualizado_em) + '.' : 'Ainda fechado: nunca foi configurado.') + '</div>' +
      (d.pedidos.length ? '<div style="max-height:200px;overflow:auto"><table class="bc-tab" id="pf-auto-ped"><thead><tr><th>Quando</th><th>E-mail</th><th>Endereço IP</th><th>Resultado</th></tr></thead><tbody>' +
          d.pedidos.map(x => '<tr><td style="white-space:nowrap">' + quando(x.criado_em) + '</td><td>' + E(x.email) + '</td><td>' + E(x.ip) + '</td><td>' + E(RES[x.resultado] || x.resultado) + (x.detalhe ? ' · ' + E(x.detalhe) : '') + '</td></tr>').join('') +
          '</tbody></table></div>' : '<div class="cdt-nota">Nenhum pedido de autocadastro ainda.</div>');
    // F008: grava sozinho a cada mudança (salvando, salvo, erro e novas tentativas); o resultado diz se ficou aberto e com qual perfil
    const form = SalvamentoAutomatico.formulario({
      raiz: alvo.querySelector('#pf-auto-on').closest('.bc-form'), estado: alvo.querySelector('#pf-auto-msg'), tentar: alvo.querySelector('#pf-auto-tentar'),
      ler: () => {
        const v = alvo.querySelector('#pf-auto-perfil').value, lim = Number(alvo.querySelector('#pf-auto-lim').value), dias = Number(alvo.querySelector('#pf-auto-dias').value);
        if (!Number.isInteger(lim) || !Number.isInteger(dias)) return { falta: 'Use números inteiros no limite e nos dias.' };
        return { dados: { habilitado: alvo.querySelector('#pf-auto-on').checked, perfil_id: v ? Number(v) : null, limite_por_ip: lim, periodo_dias: dias } };
      },
      salvar: dd => this._req('PUT', '/autocadastro/config', dd),
      aoSalvo: r => { const m = alvo.querySelector('#pf-auto-msg'); if (m && r) m.textContent += r.habilitado ? ' Autocadastro aberto: quem se cadastrar recebe o perfil ' + r.perfil + '.' : ' Autocadastro fechado.'; },
    });
    alvo.querySelector('#pf-auto-salvar').onclick = () => form.gravarAgora();
  },
};
window.PerfisCadastro = PerfisCadastro;

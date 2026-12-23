/**
 * SGA — Recadastramento: campos do BIC que o aplicativo preenche (F143; Planalto nº 47) · servidor: server/routes/recadastramento.js
 *
 * Seção da janela "BIC e acesso" (quem tem a permissão de configuração): para o lote e para a edificação, uma caixa por campo
 * ATIVO do BIC. Campo marcado aparece no aplicativo, na área do servidor, para o recadastrador preencher nos lotes do plano de
 * trabalho dele. Campo sensível marcado só aparece para quem vê dados pessoais. A escolha grava sozinha (F008).
 */
const BicAppConfig = {
  _C() { return window.CadastroMapa; },
  _form: null,
  async _req(metodo, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(C._API + '/api/recadastramento/' + C._ibge + '/bic-app', { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error((j && j.erro) || ('erro ' + r.status)), { status: r.status, definitivo: r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 });
    return j;
  },
  /** há escolha ainda não gravada nesta seção? (quem recarrega a seção espera) */
  pendente() { return !!(this._form && this._form.sv.pendente()); },
  async montar(alvo) {
    if (!alvo) return;
    const C = this._C(), E = x => C.esc(x);
    let d;
    try { d = await this._req('GET'); }
    catch (e) { this._form = null; alvo.innerHTML = '<div class="cdt-nota" id="ba-fora">' + E(e.status === 503 ? 'A escolha dos campos do aplicativo ainda não está habilitada neste ambiente.' : e.message) + '</div>'; return; }
    const quando = t => E(new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }));
    const TIPOS = (window.BicCadastro && BicCadastro.TIPOS) || {}, NOMES = { lote: 'Lote', edificacao: 'Edificação' };
    const bloco = ent => {
      const l = d.entidades[ent] || [];
      return '<div style="flex:1;min-width:240px"><h4 style="margin:8px 0 4px;font-size:13px">' + NOMES[ent] + ' <span class="cdt-cinza" id="ba-n-' + ent + '">(' + d.marcados[ent] + ' de ' + l.length + ')</span></h4>' +
        (l.length ? '<table class="bc-tab" id="ba-' + ent + '"><thead><tr><th>No aplicativo</th><th>Campo</th><th>Grupo</th><th>Tipo</th></tr></thead><tbody>' +
            l.map(c => '<tr><td style="text-align:center"><input type="checkbox" class="ba-cx" data-ba-ent="' + ent + '" value="' + E(c.chave) + '"' + (c.no_app ? ' checked' : '') + ' aria-label="' + E(c.rotulo) + ' no aplicativo"></td>' +
              '<td>' + E(c.rotulo) + (c.obrigatorio ? ' *' : '') + (c.sensivel ? ' 🔒' : '') + '</td><td>' + E(c.grupo) + '</td><td>' + E(TIPOS[c.tipo] || c.tipo) + '</td></tr>').join('') + '</tbody></table>' +
            '<div class="cdt-acoes"><button class="cdt-b" data-ba-todos="' + ent + '">Marcar todos</button><button class="cdt-b" data-ba-nenhum="' + ent + '">Desmarcar todos</button></div>'
          : '<div class="cdt-nota" id="ba-vazio-' + ent + '">Nenhum campo ativo no BIC ' + (ent === 'lote' ? 'do lote' : 'da edificação') + ': crie os campos acima.</div>') + '</div>';
    };
    alvo.innerHTML = '<div class="cdt-nota">O campo marcado aparece no aplicativo (área do servidor → Recadastramento) para o recadastrador preencher nos lotes do plano de trabalho dele; o que ele grava entra no BIC, com histórico. ' +
        'Campo com 🔒 só aparece no aplicativo para o administrador e para o técnico responsável. Campo com * é obrigatório para quem o vê no aplicativo. O que não está marcado só muda pelo painel.</div>' +
      '<div class="bc-msg" id="ba-msg" role="status" aria-live="polite"></div>' +
      '<div id="ba-form" style="display:flex;flex-wrap:wrap;gap:14px">' + bloco('lote') + bloco('edificacao') + '</div>' +
      '<div class="cdt-acoes"><button class="cdt-b" id="ba-salvar" title="Cada mudança já grava sozinha; este botão grava na hora o que faltar">Gravar agora</button><button class="cdt-b" id="ba-tentar" hidden>Tentar agora</button>' +
        '<button class="cdt-b" id="ba-atualizar" title="Relê os campos do BIC (use depois de criar, renomear ou desativar um campo acima)">Atualizar a lista</button></div>' +
      '<div class="cdt-nota" id="ba-resumo">' + (d.atualizado_em ? 'Escolha alterada por ' + E(d.atualizado_por || '—') + ' em ' + quando(d.atualizado_em) + '. ' : 'Nenhum campo foi marcado ainda. ') +
        (d.envios ? d.envios + (d.envios === 1 ? ' gravação' : ' gravações') + ' do BIC pelo aplicativo neste município; a última em ' + quando(d.ultimo_envio) + '.' : 'Nenhuma gravação do BIC pelo aplicativo ainda.') + '</div>';
    const raiz = alvo.querySelector('#ba-form');
    const ler = () => { const o = { lote: [], edificacao: [] }; raiz.querySelectorAll('.ba-cx:checked').forEach(x => o[x.dataset.baEnt].push(x.value)); return { dados: o }; };
    const contar = () => ['lote', 'edificacao'].forEach(ent => { const n = alvo.querySelector('#ba-n-' + ent); if (n) n.textContent = '(' + raiz.querySelectorAll('.ba-cx[data-ba-ent="' + ent + '"]:checked').length + ' de ' + raiz.querySelectorAll('.ba-cx[data-ba-ent="' + ent + '"]').length + ')'; });
    const form = this._form = SalvamentoAutomatico.formulario({
      raiz, estado: alvo.querySelector('#ba-msg'), tentar: alvo.querySelector('#ba-tentar'), ler, salvar: dd => this._req('PUT', dd),
      aoSalvo: r => { const m = alvo.querySelector('#ba-msg'); if (m && r) m.textContent += ' ' + (r.marcados.lote + r.marcados.edificacao) + ' campo(s) no aplicativo.'; },
    });
    raiz.addEventListener('change', contar);
    alvo.querySelectorAll('[data-ba-todos],[data-ba-nenhum]').forEach(b => { b.onclick = () => {
      const ent = b.dataset.baTodos || b.dataset.baNenhum; raiz.querySelectorAll('.ba-cx[data-ba-ent="' + ent + '"]').forEach(x => { x.checked = !!b.dataset.baTodos; }); contar(); form.mudou(); }; });
    alvo.querySelector('#ba-salvar').onclick = () => form.gravarAgora();
    alvo.querySelector('#ba-atualizar').onclick = async () => { await form.concluir(); this.montar(alvo); };
  },
};
window.BicAppConfig = BicAppConfig;

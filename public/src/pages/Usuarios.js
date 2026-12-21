/**
 * SGA — Usuários (F022 a F024), dentro da página Acessos e Uso (só perfil admin).
 * Lista os usuários do Supabase Auth com situação, perfil de administrador, perfis por município e indicação de técnico;
 * o administrador convida (o próprio usuário cria a senha pelo link do e-mail), ativa e inativa (bloqueio reversível),
 * dá ou tira o perfil de administrador e corrige o nome (grava sozinho ao sair do campo, F008). Tudo passa pelo servidor do SGA, que fala com a API administrativa
 * do Supabase; nenhuma senha passa pelo SGA. Os perfis de cada município ficam na janela "BIC e acesso" do mapa.
 */
const GestaoUsuarios = {
  _e(v) { return AcessosPage._esc(v); },
  async _req(metodo, caminho, corpo) {
    let r;
    try { r = await fetch(Auth._API + '/api/usuarios' + caminho, { method: metodo, signal: AbortSignal.timeout(30000),
      headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, Auth.headers()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (er) { throw Object.assign(new Error(er && er.name === 'TimeoutError' ? 'o servidor não respondeu a tempo' : 'sem conexão com o servidor'), { status: 0 }); }   // o salvamento automático tenta de novo
    const j = await r.json().catch(function () { return {}; });
    if (!r.ok) { const er = new Error(r.status === 401 ? 'Sessão encerrada: entre de novo.' : (j.erro || ('HTTP ' + r.status))); er.status = r.status; throw er; }
    return j;
  },
  async _nomes() {
    if (this._mun) return this._mun;
    try { const r = await fetch(Auth._API + '/api/municipios', { signal: AbortSignal.timeout(15000) }); const l = r.ok ? await r.json() : [];
      this._mun = {}; (Array.isArray(l) ? l : []).forEach(m => { if (m && m.cod_ibge) this._mun[m.cod_ibge] = m.nome; }); }
    catch (_) { this._mun = {}; }
    return this._mun;
  },
  async montar(aviso) {
    const alvo = document.getElementById('ac-usu'); if (!alvo) return;
    const self = this, e = v => self._e(v);
    let d, mun;
    try { [d, mun] = await Promise.all([this._req('GET', ''), this._nomes()]);
      if (!d || !Array.isArray(d.usuarios)) throw new Error('resposta inesperada do servidor'); }
    catch (err) { alvo.innerHTML = '<div class="card"><div style="padding:14px;font-size:12px;color:var(--text-3)">Usuários indisponíveis: ' + e(err.message) + '</div></div>'; return; }
    this._d = d;
    const campo = 'padding:6px 8px;font-size:12px;border:1px solid var(--border);border-radius:6px;background:var(--bg-2,transparent);color:inherit';
    const nomeMun = c => e(mun[c] || c);
    const linha = u => {
      const eu = u.id === d.eu, sit = u.inativo ? '<b style="color:var(--red,#b23b00)">inativo</b>' : (!u.confirmado && u.convidado_em ? 'convite enviado, ainda não entrou' : 'ativo');
      const perf = (u.perfis || []).map(p => nomeMun(p.cod_ibge) + ': ' + e(p.perfil)).concat((u.tecnico_em || []).map(c => nomeMun(c) + ': técnico responsável'));
      return '<tr data-id="' + e(u.id) + '"' + (u.inativo ? ' style="opacity:.6"' : '') + '><td>' + e(u.email) + (eu ? ' <span style="color:var(--text-3)">(você)</span>' : '') + '</td>' +
        '<td><span class="us-nome">' + e(u.nome || '—') + '</span> <button class="btn btn-outline" data-us="nome" style="padding:1px 6px;font-size:11px" title="Corrigir o nome">✎</button></td>' +
        '<td>' + sit + '</td><td>' + (u.admin ? '<b>administrador</b>' : 'usuário') + (u.autocadastro != null && !u.admin ? '<br><span style="color:var(--text-3)">autocadastro, só ' + nomeMun(u.autocadastro) + '</span>' : '') + '</td><td>' + (perf.length ? perf.join('<br>') : '<span style="color:var(--text-3)">—</span>') + '</td>' +
        '<td style="white-space:nowrap">' + (u.ultimo_acesso ? e(AcessosPage._quando(u.ultimo_acesso)) : '<span style="color:var(--text-3)">nunca</span>') + '</td>' +
        '<td style="white-space:nowrap">' + (eu ? '' : '<button class="btn btn-outline" data-us="situacao" style="padding:2px 8px;font-size:11px">' + (u.inativo ? 'Reativar' : 'Inativar') + '</button> ') +
          (eu && u.admin ? '' : '<button class="btn btn-outline" data-us="admin" style="padding:2px 8px;font-size:11px">' + (u.admin ? 'Tirar administrador' : 'Tornar administrador') + '</button>') +
          (u.autocadastro != null && !u.admin ? ' <button class="btn btn-outline" data-us="liberar" style="padding:2px 8px;font-size:11px" title="Deixa de ficar preso ao município do autocadastro">Liberar</button>' : '') + '</td></tr>';
    };
    alvo.innerHTML = '<div class="card" id="us-sec"><div class="card-header"><div class="card-title">Cadastro de usuários (' + d.total + ')</div></div>' +
      '<div style="padding:0 14px 6px;font-size:11px;color:var(--text-3)">Inativar bloqueia a entrada e qualquer ação na hora, sem apagar o usuário nem o que ele registrou; reativar desfaz. ' +
        'O que cada usuário pode fazer em cada município (pesquisa, arquivos, configuração, edição por camada) se define nos perfis, na janela “BIC e acesso” do mapa do município.</div>' +
      '<div id="us-msg" style="padding:0 14px;font-size:12px;min-height:16px">' + e(aviso || '') + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:4px 14px 6px;font-size:12px">' +
        '<input type="search" id="us-filtro" placeholder="Filtrar por e-mail ou nome" style="' + campo + ';min-width:220px"></div>' +
      '<div style="overflow:auto;padding:0 14px"><table class="data-table" style="width:100%;font-size:12px"><thead><tr><th>E-mail de login</th><th>Nome</th><th>Situação</th><th>Perfil geral</th><th>Perfis nos municípios</th><th>Último acesso</th><th></th></tr></thead>' +
        '<tbody id="us-corpo">' + (d.usuarios.length ? d.usuarios.map(linha).join('') : '<tr><td colspan="7" style="color:var(--text-3)">Nenhum usuário.</td></tr>') + '</tbody></table></div>' +
      '<div style="padding:10px 14px 4px;font-size:12px;font-weight:600">Convidar usuário</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 14px 4px;font-size:12px">' +
        '<input type="email" id="us-cemail" maxlength="254" autocomplete="off" placeholder="e-mail de login" style="' + campo + ';min-width:220px">' +
        '<input type="text" id="us-cnome" maxlength="120" autocomplete="off" placeholder="nome (opcional)" style="' + campo + ';min-width:180px">' +
        '<button class="btn btn-outline" id="us-convidar">Enviar convite</button></div>' +
      '<div style="padding:0 14px 14px;font-size:11px;color:var(--text-3)">A pessoa recebe um e-mail com um link e cria a própria senha; nenhuma senha passa pelo SGA nem é enviada em texto. ' + e(d.aviso_email) + '</div></div>';
    const msg = (t, erro) => { const m = alvo.querySelector('#us-msg'); m.textContent = t || ''; m.style.color = erro ? 'var(--red,#b23b00)' : ''; };
    const doId = id => d.usuarios.find(u => u.id === id);
    alvo.querySelector('#us-filtro').oninput = ev => { const q = ev.target.value.trim().toLowerCase();
      alvo.querySelectorAll('#us-corpo tr[data-id]').forEach(tr => { const u = doId(tr.dataset.id); tr.style.display = !q || (u.email + ' ' + (u.nome || '')).toLowerCase().includes(q) ? '' : 'none'; }); };
    alvo.querySelector('#us-corpo').onclick = async ev => {
      const bt = ev.target.closest('[data-us]'); if (!bt || bt.disabled) return;
      const tr = bt.closest('tr'), u = doId(tr.dataset.id), acao = bt.dataset.us;
      if (acao === 'nome') {      // F008: o nome grava sozinho ao sair do campo; Concluir grava o que faltar e fecha
        const cel = bt.parentNode, bo = 'padding:1px 6px;font-size:11px';
        cel.innerHTML = '<input type="text" class="us-in" maxlength="120" value="' + e(u.nome || '') + '" style="' + campo + ';width:160px"> <button class="btn btn-outline" data-us="nome-ok" style="' + bo + '">Gravar</button> <button class="btn btn-outline" data-us="nome-no" style="' + bo + '">Cancelar</button>';
        const fim = gravou => (gravou ? self.montar('Nome de ' + u.email + ' gravado.') : self.montar());
        SalvamentoAutomatico.edicao({ raiz: cel, ok: cel.querySelector('[data-us=nome-ok]'), nao: cel.querySelector('[data-us=nome-no]'), estadoApos: cel.querySelector('[data-us=nome-no]'),
          ler: () => ({ dados: { nome: cel.querySelector('.us-in').value.trim() } }), inicial: { nome: u.nome || '' }, salvar: d => self._req('PUT', '/' + u.id + '/nome', d), concluir: fim });
        cel.querySelector('.us-in').focus(); return;
      }
      if (acao === 'nome-ok' || acao === 'nome-no') return;          // botões do salvamento automático (acima)
      if (bt.dataset.certo !== '1') { bt.dataset.certo = '1'; bt.textContent = 'Confirmar: ' + bt.textContent.toLowerCase(); return; }
      bt.disabled = true;
      try {
        if (acao === 'situacao') { await self._req('PUT', '/' + u.id + '/situacao', { ativo: u.inativo }); return self.montar(u.inativo ? u.email + ' reativado.' : u.email + ' inativado: não entra nem faz nada a partir de agora.'); }
        if (acao === 'liberar') { await self._req('PUT', '/' + u.id + '/liberar'); return self.montar(u.email + ' liberado: deixou de ficar preso ao município do autocadastro.'); }
        if (acao === 'admin') { await self._req('PUT', '/' + u.id + '/admin', { admin: !u.admin }); return self.montar(u.admin ? u.email + ' deixou de ser administrador.' : u.email + ' agora é administrador.'); }
      } catch (err) { bt.disabled = false; msg('Não foi possível: ' + err.message, true); }
    };
    alvo.querySelector('#us-convidar').onclick = async () => {
      const bt = alvo.querySelector('#us-convidar'), email = alvo.querySelector('#us-cemail').value.trim();
      if (!email) return msg('Informe o e-mail de login.', true);
      bt.disabled = true;
      try { await self._req('POST', '/convite', { email, nome: alvo.querySelector('#us-cnome').value.trim() }); await self.montar('Convite enviado para ' + email + '. O link do e-mail leva à tela de criar a senha.'); }
      catch (err) { bt.disabled = false; msg('Convite não enviado: ' + err.message, true); }
    };
  },
};
window.GestaoUsuarios = GestaoUsuarios;

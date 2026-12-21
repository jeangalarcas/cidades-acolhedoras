/**
 * SGA — Política de senha (F014), dentro da página Acessos e Uso (só perfil admin).
 * O administrador define o tamanho mínimo; a tela de login, a nova senha (link por e-mail) e "Alterar minha senha" mostram e
 * conferem a regra. A senha nunca passa pela API do SGA: o navegador fala direto com o Supabase Auth.
 */
const PoliticaSenha = {
  _e(v) { return AcessosPage._esc(v); },
  async montar() {
    const alvo = document.getElementById('ac-seg'); if (!alvo) return;
    const self = this, e = function (v) { return self._e(v); };
    const campo = 'padding:6px 8px;font-size:12px;border:1px solid var(--border);border-radius:6px;background:var(--bg-2,transparent);color:inherit;width:80px';
    let d;
    try {
      const r = await fetch(Auth._API + '/api/seguranca/politica/admin', { headers: Auth.headers(), signal: AbortSignal.timeout(20000) });
      d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.erro || ('HTTP ' + r.status));
    } catch (err) { alvo.innerHTML = '<div class="card"><div style="padding:14px;font-size:12px;color:var(--text-3)">Política de senha indisponível: ' + e(err.message) + '</div></div>'; return; }
    alvo.innerHTML = '<style>#seg-estado.ok{color:#1f6e4a}#seg-estado.erro{color:#b23b00}</style><div class="card" id="seg-sec"><div class="card-header"><div class="card-title">Política de senha</div></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:4px 14px 6px;font-size:12px">' +
        '<label>tamanho mínimo <input type="number" id="seg-min" min="' + d.minimo + '" max="' + d.maximo + '" step="1" value="' + e(d.senha_min) + '" style="' + campo + '"> caracteres</label>' +
        '<button class="btn btn-outline" id="seg-salvar" title="A mudança já grava sozinha; este botão grava na hora">Gravar agora</button><button class="btn btn-outline" id="seg-tentar" hidden>Tentar agora</button>' +
        '<span id="seg-estado" role="status" aria-live="polite" style="font-size:11px"></span></div>' +
      '<div id="seg-info" style="padding:0 14px 14px;font-size:11px;color:var(--text-3)">' +
        'Vale na tela de nova senha (link por e-mail) e em “Alterar minha senha”, que todo usuário abre pelo botão Senha no alto da tela. A senha nunca passa pelo servidor do SGA: ' +
        'para a regra valer também em trocas feitas fora do SGA, use o mesmo tamanho mínimo nas configurações de senha do Supabase Auth. Padrão: ' + e(d.padrao) + ' caracteres.' +
        (d.definido ? ' Definido por ' + e(d.atualizado_por || '—') + ' em ' + e(AcessosPage._quando(d.atualizado_em)) + '.' : ' Ainda não foi definido pelo administrador: vale o padrão.') +
        ' O bloqueio da conta depois de várias senhas erradas depende de um recurso do Supabase Auth que não está no plano contratado; o Supabase limita as tentativas por endereço IP.</div></div>';
    // F008: grava sozinho a cada mudança (salvando, salvo, erro e novas tentativas controladas)
    const estado = alvo.querySelector('#seg-estado');
    const form = SalvamentoAutomatico.formulario({
      raiz: alvo.querySelector('#seg-sec'), estado: estado, tentar: alvo.querySelector('#seg-tentar'),
      ler: function () {
        const n = Number(alvo.querySelector('#seg-min').value);
        if (!Number.isInteger(n) || n < d.minimo || n > d.maximo) return { falta: 'O tamanho mínimo é um número inteiro de ' + d.minimo + ' a ' + d.maximo + '.' };
        return { dados: { senha_min: n } };
      },
      salvar: async function (dd) {
        let r;
        try { r = await fetch(Auth._API + '/api/seguranca/politica', { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, Auth.headers()), body: JSON.stringify(dd), signal: AbortSignal.timeout(20000) }); }
        catch (err) { const x = new Error(err && err.name === 'TimeoutError' ? 'o servidor não respondeu' : 'sem conexão'); x.status = 0; throw x; }
        const j = await r.json().catch(function () { return {}; });
        if (!r.ok) { const x = new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j.erro || ('HTTP ' + r.status))); x.status = r.status; throw x; }
        return j;
      },
      aoSalvo: function (j) { if (estado && j && j.senha_min) estado.textContent += ' Senhas com pelo menos ' + j.senha_min + ' caracteres.'; },
    });
    alvo.querySelector('#seg-salvar').onclick = function () { form.gravarAgora(); };
  },
};
window.PoliticaSenha = PoliticaSenha;

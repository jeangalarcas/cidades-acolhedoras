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
    alvo.innerHTML = '<div class="card" id="seg-sec"><div class="card-header"><div class="card-title">Política de senha</div></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:4px 14px 6px;font-size:12px">' +
        '<label>tamanho mínimo <input type="number" id="seg-min" min="' + d.minimo + '" max="' + d.maximo + '" step="1" value="' + e(d.senha_min) + '" style="' + campo + '"> caracteres</label>' +
        '<button class="btn btn-outline" id="seg-salvar">Salvar</button></div>' +
      '<div id="seg-info" style="padding:0 14px 14px;font-size:11px;color:var(--text-3)">' +
        'Vale na tela de nova senha (link por e-mail) e em “Alterar minha senha”, que todo usuário abre pelo botão Senha no alto da tela. A senha nunca passa pelo servidor do SGA: ' +
        'para a regra valer também em trocas feitas fora do SGA, use o mesmo tamanho mínimo nas configurações de senha do Supabase Auth. Padrão: ' + e(d.padrao) + ' caracteres.' +
        (d.definido ? ' Definido por ' + e(d.atualizado_por || '—') + ' em ' + e(AcessosPage._quando(d.atualizado_em)) + '.' : ' Ainda não foi definido pelo administrador: vale o padrão.') +
        ' O bloqueio da conta depois de várias senhas erradas depende de um recurso do Supabase Auth que não está no plano contratado; o Supabase limita as tentativas por endereço IP.</div></div>';
    alvo.querySelector('#seg-salvar').onclick = async function () {
      const n = Number(alvo.querySelector('#seg-min').value), info = alvo.querySelector('#seg-info');
      if (!Number.isInteger(n) || n < d.minimo || n > d.maximo) { info.textContent = 'O tamanho mínimo é um número inteiro de ' + d.minimo + ' a ' + d.maximo + '.'; return; }
      try {
        const r = await fetch(Auth._API + '/api/seguranca/politica', { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, Auth.headers()), body: JSON.stringify({ senha_min: n }), signal: AbortSignal.timeout(20000) });
        const j = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(j.erro || ('HTTP ' + r.status));
        await self.montar();
        const i2 = document.getElementById('seg-info'); if (i2) i2.innerHTML = 'Salvo: senhas com pelo menos ' + e(j.senha_min) + ' caracteres. ' + i2.innerHTML;
      } catch (err) { info.textContent = 'Não foi possível salvar: ' + err.message; }
    };
  },
};
window.PoliticaSenha = PoliticaSenha;

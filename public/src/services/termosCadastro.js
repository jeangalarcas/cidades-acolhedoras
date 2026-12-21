/**
 * SGA — Consulta pública do mapa e termos de uso (F009), na janela "BIC e acesso" (administrador ou perfil com "configuração").
 * O administrador escreve os termos de uso do município (o SGA não traz texto jurídico pronto), publica versões e abre ou fecha a
 * consulta pública. Cada publicação é uma versão nova: quem aceitou a anterior precisa aceitar de novo. A consulta pública mostra
 * só o que está marcado em "Informações abertas ao público"; anexos e documentos nunca são públicos.
 */
const TermosCadastro = {
  _C() { return window.CadastroMapa; },
  _req(metodo, caminho, corpo) { return BicCadastro._req(metodo, caminho, corpo); },
  async montar(alvo, aviso) {
    if (!alvo) return;
    const C = this._C(), E = x => C.esc(x);
    let d;
    try { d = await this._req('GET', '/termos'); }
    catch (e) { alvo.innerHTML = '<div class="cdt-nota">' + E(e.status === 503 ? 'A consulta pública ainda não está habilitada neste ambiente.' : e.message) + '</div>'; return; }
    const quando = t => E(new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }));
    alvo.innerHTML = '<div class="cdt-nota">A consulta pública mostra, sem login, o mapa dos lotes e a ficha com os campos marcados acima como públicos, e a pesquisa por esses campos. ' +
        'Antes de consultar, a pessoa lê e aceita os termos de uso do município. ' + E(d.guardado) + ' Quem está logado e tem permissão neste município não precisa aceitar.</div>' +
      '<div class="bc-msg" id="tm-msg">' + E(aviso || '') + '</div>' +
      '<div class="cdt-nota" id="tm-sit">Situação: <b>' + (d.aberta ? 'aberta' : 'fechada') + '</b>' +
        (d.termos ? ' · termos em vigor: versão ' + d.termos.versao + ', publicada por ' + E(d.termos.publicado_por || '—') + ' em ' + quando(d.termos.publicado_em) : ' · nenhum termo de uso publicado') +
        (d.aberta ? ' · endereço público: <a href="' + E(d.endereco) + '" target="_blank" rel="noopener" id="tm-url">' + E(d.endereco) + '</a>' : '') + '</div>' +
      '<div class="cdt-acoes"><button class="cdt-b' + (d.aberta ? '' : ' cdt-pri') + '" id="tm-abrir"' + (d.termos ? '' : ' disabled title="Publique os termos de uso antes"') + '>' + (d.aberta ? 'Fechar a consulta pública' : 'Abrir a consulta pública') + '</button></div>' +
      '<div class="bc-form"><label>Termos de uso (' + d.texto_min + ' a ' + d.texto_max.toLocaleString('pt-BR') + ' caracteres; escreva conforme as regras do município)' +
        '<textarea id="tm-texto" rows="8" maxlength="' + d.texto_max + '" style="width:100%;font:inherit;font-size:12px;background:#fff;color:#222;border:1px solid #bbb;border-radius:4px;padding:6px">' + E(d.termos ? d.termos.texto : '') + '</textarea></label></div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="tm-publicar">Publicar ' + (d.termos ? 'nova versão' : 'termos de uso') + '</button></div>' +
      (d.versoes.length ? '<table class="bc-tab" id="tm-versoes"><thead><tr><th>Versão</th><th>Publicada</th><th>Por</th><th>Aceites</th></tr></thead><tbody>' +
          d.versoes.map(v => '<tr><td>' + v.versao + '</td><td>' + quando(v.publicado_em) + '</td><td>' + E(v.publicado_por || '—') + '</td><td>' + v.aceites + '</td></tr>').join('') + '</tbody></table>' : '');
    const msg = (t, erro) => { const m = alvo.querySelector('#tm-msg'); m.textContent = t || ''; m.classList.toggle('erro', !!erro); };
    alvo.querySelector('#tm-publicar').onclick = async () => {
      const bt = alvo.querySelector('#tm-publicar');
      if (d.termos && bt.dataset.certo !== '1') { bt.dataset.certo = '1'; bt.textContent = 'Confirmar: publicar e pedir novo aceite a todos'; return; }
      bt.disabled = true;
      try { const r = await this._req('POST', '/termos', { texto: alvo.querySelector('#tm-texto').value }); await this.montar(alvo, 'Versão ' + r.versao + ' dos termos publicada.' + (r.versao > 1 ? ' Quem aceitou a anterior precisa aceitar de novo.' : '')); }
      catch (e) { bt.disabled = false; msg(e.message, true); }
    };
    alvo.querySelector('#tm-abrir').onclick = async () => {
      const bt = alvo.querySelector('#tm-abrir'); bt.disabled = true;
      try { const r = await this._req('PUT', '/consulta-publica', { aberta: !d.aberta }); await this.montar(alvo, r.aberta ? 'Consulta pública aberta.' : 'Consulta pública fechada.'); }
      catch (e) { bt.disabled = false; msg(e.message, true); }
    };
  },
};
window.TermosCadastro = TermosCadastro;

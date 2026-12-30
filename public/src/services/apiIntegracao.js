/**
 * SGA — API de integração: as chaves dos outros sistemas da prefeitura (F138; Nova Prata NP49) · servidor: server/routes/integracao.js · documentação: /api-integracao.html
 * e os geosserviços WMS e WFS, que usam as mesmas chaves (F031; Treze de Maio nº 39 a 41) · servidor: server/routes/ows.js
 * Só o administrador. A chave aparece uma única vez, quando é criada; no banco fica só o resumo dela.
 */
window.ApiIntegracao = {
  _C() { return window.CadastroMapa; },
  async _req(metodo, caminho, corpo, base) {
    const C = this._C(); let r;
    try { r = await fetch(C._API + (base || '/api/integracao/' + C._ibge + '/chaves') + caminho, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw new Error('sem conexão com o servidor'); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status));
    return j;
  },
  async abrir() {
    const C = this._C(); if (!C || !C._ibge) return;
    let d = document.getElementById('int-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'int-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>API de integração</b><span style="flex:1"></span><button class="cdt-b" id="int-fechar">Fechar</button></div><div class="cdt-folha"><p style="margin:0 0 8px">Outros sistemas da prefeitura, como o de aprovação de projetos, podem consultar o cadastro deste município: lotes, quadras, logradouros, edificações, zoneamento e viabilidade. Só leitura, sem dado pessoal. ' +
      '<a href="/api-integracao.html" target="_blank" rel="noopener">Ver a documentação</a></p><div id="int-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="int-nova"></div><div id="int-corpo"></div><div id="ows-corpo"></div></div></div>';
    d.querySelector('#int-fechar').onclick = () => d.remove();
    if (!C._logado() || !(await C._admin())) { document.getElementById('int-corpo').innerHTML = '<div class="cdt-nota">As chaves são criadas pelo administrador do município.</div>'; return; }
    await Promise.all([this._lista(), this._geo()]);
  },
  _msg(t, erro) { const m = document.getElementById('int-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  async _lista() {
    const el = document.getElementById('int-corpo'), E = x => this._C().esc(x), dt = t => (t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'), br = x => x.split('-').reverse().join('/');
    let r; try { r = await this._req('GET', ''); } catch (e) { return this._msg(e.message, true); } if (!el || !el.isConnected) return;
    const estado = k => (k.revogada_em ? 'revogada em ' + dt(k.revogada_em) : k.valida_ate && k.valida_ate < r.hoje ? 'venceu em ' + br(k.valida_ate) : k.valida_ate ? 'vale até ' + br(k.valida_ate) : 'em uso, sem prazo');
    el.innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0"><label>Sistema <input type="text" id="int-sis" maxlength="80" placeholder="Aprovação de projetos"></label><label>Válida até <input type="date" id="int-val" min="' + E(r.hoje) + '"></label>' +
      '<label title="As colunas que vieram dos arquivos da prefeitura"><input type="checkbox" id="int-atr"> Incluir os atributos importados</label><button class="cdt-b cdt-pri" id="int-criar">Criar chave</button></div><div class="cdt-nota" id="int-aviso" hidden>Confira antes: os atributos importados podem ter nomes de proprietários ou outro dado pessoal, e irão para o outro sistema.</div>' +
      (r.chaves.length ? '<div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%;font-size:12.5px" id="int-tab"><thead><tr>' + ['Sistema', 'Final', 'Situação', 'Atributos', 'Pedidos', 'Último uso', 'Criada', ''].map(t => '<th style="text-align:left;padding:4px 6px;background:#f4f6f5">' + t + '</th>').join('') + '</tr></thead><tbody>' +
        r.chaves.map(k => '<tr data-id="' + k.id + '"' + (k.revogada_em ? ' class="cdt-cinza"' : '') + '>' + [E(k.sistema), '…' + E(k.chave_final), estado(k), k.atributos ? 'sim' : 'não', this._C().num(k.usos, 0), dt(k.ultimo_uso_em), dt(k.criada_em) + '<br>' + E(k.criada_por_email || ''), k.revogada_em ? '' : '<button class="cdt-b" data-rev>Revogar</button>'].map(c => '<td style="padding:4px 6px;border-bottom:1px solid #e3e7e5;vertical-align:top">' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : '<div class="cdt-nota">Nenhuma chave criada.</div>');
    const q = s => el.querySelector(s); q('#int-atr').onchange = e => { q('#int-aviso').hidden = !e.target.checked; };
    q('#int-criar').onclick = async () => {
      q('#int-criar').disabled = true;
      try { const k = await this._req('POST', '', { sistema: q('#int-sis').value, valida_ate: q('#int-val').value, atributos: q('#int-atr').checked }); this._msg('Chave criada.'); this._mostra(k); await this._lista(); } catch (e) { this._msg(e.message, true); q('#int-criar').disabled = false; }
    };
    el.querySelectorAll('[data-rev]').forEach(b => { b.onclick = async () => {
      if (b.dataset.certeza !== '1') { b.dataset.certeza = '1'; b.textContent = 'Confirmar: o sistema perde o acesso'; return; }
      try { await this._req('DELETE', '/' + b.closest('tr').dataset.id); this._msg('Chave revogada.'); await this._lista(); } catch (e) { this._msg(e.message, true); }
    }; });
  },
  /** geosserviços: o endereço para o programa de mapas e o que sai sem chave */
  async _geo(aviso) {
    const el = document.getElementById('ows-corpo'), E = x => this._C().esc(x), base = '/api/ows/' + this._C()._ibge + '/config';
    let g; try { g = aviso || await this._req('GET', '', null, base); if (!Array.isArray(g.camadas)) return; } catch (e) { if (el) el.innerHTML = '<div class="cdt-nota">' + E('Os geosserviços não puderam ser lidos: ' + e.message + '.') + '</div>'; return; } if (!el || !el.isConnected) return;
    el.innerHTML = '<h4 style="margin:18px 0 6px">Geosserviços (WMS e WFS)</h4><p style="margin:0 0 6px">Para abrir o cadastro no QGIS, no ArcGIS ou em outro programa de mapas. O endereço é o mesmo para os dois serviços. No programa, use autenticação básica: qualquer usuário e, como senha, uma chave da lista acima.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px"><input type="text" id="ows-url" readonly aria-label="Endereço dos geosserviços" style="flex:1;min-width:220px;font-family:monospace"><button class="cdt-b" id="ows-copiar">Copiar</button></div>' +
      (g.habilitado ? '<div style="margin-top:10px"><label><input type="checkbox" id="ows-aberto"' + (g.aberto ? ' checked' : '') + '> Atender também sem chave</label><div class="cdt-nota" id="ows-aviso">Sem chave, qualquer pessoa na internet lê as camadas marcadas, sem passar pelos termos da consulta pública. Saem só os campos abertos em “BIC e acesso”.</div>' +
        '<div id="ows-camadas" style="display:grid;gap:3px;margin:6px 0">' + g.camadas.map(c => '<label><input type="checkbox" value="' + E(c.nome) + '"' + (c.aberta ? ' checked' : '') + '> ' + E(c.titulo) + ' <span class="cdt-cinza" style="font-size:12px">' + (c.campos.length ? E(c.campos.join(', ')) : 'só o desenho') + '</span></label>').join('') + '</div><button class="cdt-b cdt-pri" id="ows-gravar">Gravar</button> <span id="ows-msg" role="status" style="font-size:12.5px"></span></div>'
        : '<div class="cdt-nota">A abertura sem chave ainda não foi habilitada neste ambiente. Com chave, o serviço atende.</div>');
    const q = s => el.querySelector(s), u = q('#ows-url'); u.value = g.endereco;
    q('#ows-copiar').onclick = async () => { try { await navigator.clipboard.writeText(u.value); this._msg('Endereço copiado.'); } catch (_) { u.select(); this._msg('Copie com Ctrl+C.', true); } };
    if (!g.habilitado) return;
    const ve = () => { q('#ows-aviso').hidden = q('#ows-camadas').hidden = !q('#ows-aberto').checked; q('#ows-camadas').style.display = q('#ows-aberto').checked ? 'grid' : 'none'; }, diz = (m, erro) => { const s = document.getElementById('ows-msg'); if (s) { s.textContent = m; s.style.color = erro ? '#b23b00' : '#1f6f43'; } }; ve(); q('#ows-aberto').onchange = ve;
    q('#ows-gravar').onclick = async () => {
      const b = q('#ows-gravar'); b.disabled = true;
      try { const r = await this._req('PUT', '', { aberto: q('#ows-aberto').checked, camadas: [...el.querySelectorAll('#ows-camadas input:checked')].map(x => x.value) }, base); await this._geo(r); diz(r.aberto ? 'Gravado: atende sem chave.' : 'Gravado: atende só com chave.'); } catch (e) { b.disabled = false; diz(e.message, true); }
    };
  },
  _mostra(k) {
    const n = document.getElementById('int-nova'); if (!n) return;
    n.innerHTML = '<div style="border:2px solid #1d6b4a;border-radius:6px;padding:10px;margin:8px 0"><b>Copie a chave agora: ela não aparece de novo.</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px"><input type="text" id="int-chave" readonly style="flex:1;min-width:220px;font-family:monospace"><button class="cdt-b" id="int-copiar">Copiar</button><button class="cdt-b" id="int-ok">Já guardei</button></div></div>';
    const i = n.querySelector('#int-chave'); i.value = k.chave; i.select();
    n.querySelector('#int-copiar').onclick = async () => { try { await navigator.clipboard.writeText(i.value); this._msg('Chave copiada.'); } catch (_) { i.select(); this._msg('Copie com Ctrl+C.', true); } };
    n.querySelector('#int-ok').onclick = () => { n.innerHTML = ''; };
  },
};

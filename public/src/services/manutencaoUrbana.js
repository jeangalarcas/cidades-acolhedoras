/**
 * SGA — Arborização e iluminação pública (F183: Nova Prata NP21; F182: Nova Prata NP20) · servidor: server/routes/manutencao.js
 *
 * Uma tela só para os dois módulos: ManutencaoUrbana.arborizacao e ManutencaoUrbana.iluminacao. Os campos, os tipos de chamado e as cores vêm do servidor. No mapa, a
 * parte visível é buscada a cada movimento (até 3.000 itens). O chamado abre pela ficha do item, ou num ponto (plantio, instalação); os chamados marcados viram ordem de
 * serviço, e a conclusão dela diz o que foi feito em cada um. Solicitante é dado pessoal: o servidor só o manda para quem pode ver.
 * O clique no mapa é o do cadastro rural.
 */
window.ManutencaoUrbana = {
  _css() {
    if (document.getElementById('mnt-css')) return;
    const s = document.createElement('style'); s.id = 'mnt-css';
    s.textContent = window.CadastroMapa.escopo('#mnt-modal', ['.mnt-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}', '.mnt-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.mnt-rol{max-height:46vh;overflow:auto}', '.mnt-aba.on{background:#244a7a;color:#fff}',
      'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}', 'td.n,th.n{text-align:right}',
      'select,input[type=text],input[type=date],textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222;max-width:100%;box-sizing:border-box}', 'h4{margin:10px 0 4px;font-size:13.5px}', 'label{display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap}',
      '.mnt-foto{display:inline-block;margin:0 8px 8px 0;text-align:center;font-size:11.5px;vertical-align:top}', '.mnt-foto img{display:block;width:130px;height:98px;object-fit:cover;border:1px solid #bbb;border-radius:4px;background:#eee;cursor:pointer}']) + '.mnt-cor{display:inline-block;width:12px;height:12px;border-radius:50%;vertical-align:middle;border:1px solid #666;margin-right:5px}' +
      '.mnt-leg{background:#fff;color:#222;padding:8px 10px;border-radius:6px;font:12px/1.5 system-ui,sans-serif;max-width:240px;max-height:45vh;overflow:auto;box-shadow:0 1px 5px rgba(0,0,0,.4)}';
    document.head.appendChild(s);
  },
  _criar(chave) {
    const eu = {
      chave, _d: null, _camada: null, _legenda: null, _mapaCam: null, _marcados: new Set(), _f: {},
      SEM_COR: '#90a4ae',
      _C() { return window.CadastroMapa; },
      _m() { const C = this._C(); return C && C._map; },
      esc(x) { return this._C().esc(x); },
      _data(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : ''; },
      _quando(t) { return new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); },
      _n(v) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 }); },
      _cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); },
      get mod() { return this._d.modulo; },
      async _req(metodo, caminho, corpo) {
        const C = this._C(), form = corpo instanceof FormData; let r;
        try { r = await fetch(C._API + '/api/manutencao/' + C._ibge + '/' + chave + caminho, { method: metodo, headers: Object.assign(corpo && !form ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? (form ? corpo : JSON.stringify(corpo)) : undefined }); }
        catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
        let j = null; try { j = await r.json(); } catch (_) {}
        if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status });
        return j;
      },
      _msg(t, erro) { const m = document.getElementById('mnt-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },

      /* ── mapa ────────────────────────────────────────────────────────────── */
      _cor(p) { return this.mod.cores[p.dados[this.mod.cor]] || this.SEM_COR; },
      _nome(p) { return p.dados[this.mod.grupo] || this._cap(this.mod.item); },
      _rotulo(p) { return this._nome(p) + (p.codigo ? ' · ' + p.codigo : ''); },
      mostrar() {
        const m = this._m(); if (!m || !this._d) return; this.tirar(); ManutencaoUrbana._css();
        if (!m.getPane('manutencao')) { m.createPane('manutencao'); m.getPane('manutencao').style.zIndex = 448; }          // acima dos lotes, para o clique
        this._mapaCam = m; this._camada = L.layerGroup().addTo(m); this._legenda = L.control({ position: 'bottomright' });
        this._legenda.onAdd = () => {
          const d = L.DomUtil.create('div', 'mnt-leg'), E = x => this.esc(x), c = this.mod.campos.find(k => k.chave === this.mod.cor); d.id = 'mnt-leg-' + chave; L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
          d.innerHTML = '<b>' + E(this.mod.nome) + '</b><div style="color:#555">' + E(c.rotulo) + '</div>' + '<div data-l="cores"></div>' +
            '<div style="color:#555;margin-top:4px">Contorno preto: chamado em andamento</div><div data-l="conta" role="status"></div><button type="button" data-l="tirar" style="margin-top:4px">Tirar do mapa</button>';
          d.querySelector('[data-l=tirar]').onclick = () => { this.tirar(); const x = document.getElementById('mnt-mapa'); if (x) x.checked = false; }; return d;
        };
        this._legenda.addTo(m); this._mov = () => { clearTimeout(this._tempo); this._tempo = setTimeout(() => this._buscar(), 250); }; m.on('moveend', this._mov); return this._buscar();
      },
      async _buscar() {
        const m = this._mapaCam, cam = this._camada, C = this._C(); if (!m || !cam) return; const b = m.getBounds(), vez = this._vezMapa = (this._vezMapa || 0) + 1; let g, erro = null;
        try { g = await this._req('GET', '/itens?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(6)).join(',')); } catch (e) { erro = e; }
        if (vez !== this._vezMapa || cam !== this._camada) return;          // o mapa andou, ou a camada saiu, enquanto a resposta vinha
        const conta = this._legenda.getContainer().querySelector('[data-l=conta]'); if (erro) { conta.textContent = 'Não foi possível buscar: ' + erro.message + '.'; return; }
        cam.clearLayers(); const tem = new Map();
        for (const f of g.features) {
          const p = f.properties, cor = this._cor(p), n = p.dados[this.mod.cor] || 'Não informado'; tem.set(n, (tem.get(n) || 0) + 1); const l = L.circleMarker([f.geometry.coordinates[1], f.geometry.coordinates[0]], { pane: 'manutencao', radius: 6, color: p.chamados ? '#111111' : cor, weight: p.chamados ? 3 : 1, fillColor: cor, fillOpacity: 0.85 }); l._item = p;
          l.bindTooltip(this.esc(this._rotulo(p)) + (p.endereco ? '<br>' + this.esc(p.endereco) : ''), { sticky: true });
          l.on('click', e => { if (C._captura || (m.pm && m.pm.globalDrawModeEnabled && m.pm.globalDrawModeEnabled())) return; L.DomEvent.stopPropagation(e); setTimeout(() => m.closePopup(), 0); this.abrir({ item: p.id }); });
          cam.addLayer(l);
        }
        this._legenda.getContainer().querySelector('[data-l=cores]').innerHTML = Object.entries(this.mod.cores).concat([['Não informado', this.SEM_COR]]).filter(([n]) => tem.has(n)).map(([n, cor]) => '<div><span class="mnt-cor" style="background:' + this.esc(cor) + '"></span>' + this.esc(n) + ' (' + tem.get(n) + ')</div>').join('');          // só o que está na vista, para a legenda não tomar o mapa
        conta.textContent = g.truncado ? 'Só os primeiros ' + this._n(g.features.length) + ' desta vista: aproxime o mapa.' : g.features.length + ' nesta vista';
      },
      tirar() {
        const m = this._mapaCam; clearTimeout(this._tempo);
        if (m) { try { m.off('moveend', this._mov); m.removeLayer(this._camada); m.removeControl(this._legenda); } catch (_) {} }
        this._camada = this._legenda = this._mapaCam = null;
      },
      _ir(lon, lat) { this.fechar(); if (!this._camada) this.mostrar(); this._m().setView([lat, lon], 18); },

      /* ── janela ──────────────────────────────────────────────────────────── */
      async abrir(alvo) {
        const C = this._C(); if (!C || !C._ibge) return;
        if (!C._logado()) return C._status('Entre com seu usuário para abrir este módulo.', true);
        ManutencaoUrbana._css(); if (this._ibge !== C._ibge) { this.tirar(); this._marcados.clear(); this._f = {}; this._ibge = C._ibge; }
        try { this._d = await this._req('GET', ''); } catch (e) { return C._status((chave === 'iluminacao' ? 'Iluminação pública: ' : 'Arborização: ') + e.message + '.', true); }
        ['arborizacao', 'iluminacao'].forEach(k => ManutencaoUrbana[k]._fimMapa()); let d = document.getElementById('mnt-modal'); if (d) d.remove();
        d = document.createElement('div'); d.id = 'mnt-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
        const abas = [['itens', this._cap(this.mod.itens)], ['chamados', 'Chamados'], ['ordens', 'Ordens de serviço']].concat(this.mod.estoque ? [['estoque', 'Estoque']] : [], [['relatorio', 'Relatório']]);
        d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>' + this.esc(this.mod.nome) + '</b><span style="flex:1"></span><button class="cdt-b" id="mnt-fechar">Fechar</button></div><div class="cdt-folha"><div class="mnt-lin" id="mnt-abas">' + abas.map(([k, t]) => '<button class="cdt-b mnt-aba" data-aba="' + k + '">' + this.esc(t) + '</button>').join('') +
          '</div><div id="mnt-msg" role="status" style="font-size:12.5px;min-height:16px"></div><div id="mnt-corpo"></div></div></div>';
        d.querySelector('#mnt-fechar').onclick = () => this.fechar(); d.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => this._aba(b.dataset.aba); });
        if (!this._camada) this.mostrar();
        return alvo && alvo.item ? this._ficha(alvo.item) : this._aba('itens');
      },
      fechar() { const d = document.getElementById('mnt-modal'); if (d) d.remove(); this._fimMapa(); },
      _ocultar(on) { const d = document.getElementById('mnt-modal'); if (d) d.style.display = on ? 'none' : ''; },
      _el() { return document.getElementById('mnt-corpo'); },
      _op(l, v) { return l.map(([k, t]) => '<option value="' + this.esc(k) + '"' + (String(v == null ? '' : v) === String(k) ? ' selected' : '') + '>' + this.esc(t) + '</option>').join(''); },
      _acende(k, aviso) { document.querySelectorAll('#mnt-abas [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === k)); this._msg(aviso || ''); },
      _aba(k, aviso) {
        this._acende(k, aviso);
        return { itens: () => this._itens(), chamados: () => this._chamados(), ordens: () => this._ordens(), estoque: () => this._estoque(), relatorio: () => this._relatorio() }[k]();
      },
      /** busca e só segue se a tela ainda for a mesma */
      async _busca(p) { const vez = this._vez = (this._vez || 0) + 1; try { const r = await p; return this._el() && vez === this._vez ? r : null; } catch (e) { if (vez === this._vez) this._msg(e.message, true); return null; } },
      /** grava com o botão travado; em erro, mostra e destrava */
      async _grava(b, fazer) { b.disabled = true; try { await fazer(); if (this._camada) this._buscar(); } catch (e) { this._msg(e.message, true); b.disabled = false; } },
      _val(c, v) { return v == null || v === '' ? '' : c.tipo === 'numero' ? this._n(v) : c.tipo === 'data' ? this._data(v) : String(v); },
      _dados(dd) { return this.mod.campos.filter(c => dd && dd[c.chave] != null).map(c => c.rotulo + ': ' + this._val(c, dd[c.chave])).join(' · '); },
      _motivo(titulo, nota, fazer) {
        const cx = document.getElementById('mnt-cxm'); if (!cx) return;
        cx.innerHTML = '<div class="mnt-cx"><b>' + this.esc(titulo) + '</b><div class="cdt-nota">' + this.esc(nota) + '</div><div class="mnt-lin"><label>Motivo <input type="text" id="mnt-mot" maxlength="300" style="width:280px"></label><button class="cdt-b cdt-pri" id="mnt-mok">Confirmar</button><button class="cdt-b" id="mnt-mno">Cancelar</button></div></div>';
        const q = s => cx.querySelector(s); q('#mnt-mot').focus(); cx.scrollIntoView({ block: 'nearest' }); q('#mnt-mno').onclick = () => { cx.innerHTML = ''; }; q('#mnt-mok').onclick = () => this._grava(q('#mnt-mok'), () => fazer(q('#mnt-mot').value.trim()));
      },

      /* ── itens ───────────────────────────────────────────────────────────── */
      async _itens() {
        const el = this._el(), f = this._f, M = this.mod, g = this._d.grava; if (!el) return; this._vez = (this._vez || 0) + 1;
        el.innerHTML = '<div class="mnt-lin">' + (g ? '<button class="cdt-b cdt-pri" id="mnt-novo">＋ ' + (M.artigo === 'a' ? 'Nova ' : 'Novo ') + M.item + '</button>' : '') + '<label><input type="checkbox" id="mnt-mapa"' + (this._camada ? ' checked' : '') + '> Mostrar no mapa</label></div><div class="mnt-lin"><input type="text" id="mnt-q" maxlength="80" placeholder="Código, endereço ou ' + (chave === 'arborizacao' ? 'espécie' : 'lâmpada') + '" aria-label="Procurar" value="' + this.esc(f.q || '') +
          '"><label><input type="checkbox" id="mnt-ret"' + (f.ret ? ' checked' : '') + '> ' + (M.artigo === 'a' ? 'Retiradas' : 'Retirados') + '</label><button class="cdt-b" id="mnt-csv">⬇ CSV</button><span id="mnt-cont" class="cdt-cinza"></span></div><div class="mnt-rol" id="mnt-rol"></div>';
        const q = s => el.querySelector(s), url = apos => '/itens/lista?q=' + encodeURIComponent(f.q || '') + (f.ret ? '&retirados=1' : '') + (apos ? '&apos=' + apos : ''); let todos = [];
        const pinta = r => {
          todos = todos.concat(r.itens); q('#mnt-cont').textContent = this._n(r.total) + ' ' + (r.total === 1 ? M.item : M.itens); q('#mnt-csv').disabled = !r.total;
          q('#mnt-rol').innerHTML = todos.length ? '<table><thead><tr><th>' + this._cap(M.item) + '</th><th>Endereço</th><th>Dados</th><th></th></tr></thead><tbody>' + todos.map(p => '<tr data-id="' + p.id + '"><td><span class="mnt-cor" style="background:' + this._cor(p) + '"></span>' + this.esc(this._nome(p)) + (p.codigo ? ' <span class="cdt-cinza">' + this.esc(p.codigo) + '</span>' : '') +
            '</td><td>' + this.esc(p.endereco || '') + '</td><td class="cdt-cinza">' + this.esc((p.retirado_em ? 'Retirad' + M.artigo + ' em ' + this._data(p.retirado_em) + ' · ' : '') + this._dados(p.dados)) + '</td><td style="white-space:nowrap"><button class="cdt-b" data-a="ficha">Ficha</button> <button class="cdt-b" data-a="ir" title="Ver no mapa" aria-label="Ver no mapa">📍</button></td></tr>').join('') + '</tbody></table>' + (r.proximo ? '<button class="cdt-b" id="mnt-mais">Mostrar mais</button>' : '')
            : '<div class="cdt-nota">' + (f.q || f.ret ? 'Nada encontrado com este filtro.' : 'Nada cadastrado ainda.') + '</div>';
          q('#mnt-rol').querySelectorAll('[data-a]').forEach(b => { const p = todos.find(x => x.id === +b.closest('tr').dataset.id); b.onclick = () => (b.dataset.a === 'ficha' ? this._ficha(p.id) : this._ir(p.lon, p.lat)); });
          if (r.proximo) q('#mnt-mais').onclick = async () => { const x = await this._busca(this._req('GET', url(r.proximo))); if (x) pinta(x); };
        };
        const procura = async () => { f.q = q('#mnt-q').value.trim(); f.ret = q('#mnt-ret').checked; const r = await this._busca(this._req('GET', url())); if (r) { todos = []; pinta(r); } };
        q('#mnt-q').oninput = () => { clearTimeout(this._tq); this._tq = setTimeout(() => { if (el.contains(document.getElementById('mnt-q'))) procura(); }, 300); }; q('#mnt-ret').onchange = procura;
        q('#mnt-mapa').onchange = e => (e.target.checked ? this.mostrar() : this.tirar()); if (g) q('#mnt-novo').onclick = () => this._form(null);
        q('#mnt-csv').onclick = () => this._grava(q('#mnt-csv'), async () => {
          let l = [], apos = null; do { const r = await this._req('GET', url(apos)); l = l.concat(r.itens); apos = r.proximo; } while (apos);
          this._csv(M.itens, [['Código', 'Endereço'].concat(M.campos.map(c => c.rotulo), ['Lote (id)', 'Longitude', 'Latitude', 'Retirad' + M.artigo + ' em'])].concat(l.map(p => [p.codigo, p.endereco].concat(M.campos.map(c => this._val(c, p.dados[c.chave])), [p.lote_id, String(p.lon).replace('.', ','), String(p.lat).replace('.', ','), this._data(p.retirado_em)])))); q('#mnt-csv').disabled = false;
        });
        return procura();
      },
      _csv(nome, linhas) {
        const c = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };          // sem fórmula na planilha
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.map(x => x.map(c).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '') + '-' + this._C()._ibge + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      },
      _form(o) {
        const el = this._el(), E = x => this.esc(x), M = this.mod, dd = (o && o.dados) || {}; let ponto = null, lote = o && o.lote_id ? { id: o.lote_id, rotulo: o.lote || String(o.lote_id) } : null; this._msg(''); this._vez = (this._vez || 0) + 1;
        const campo = c => '<label' + (c.dica ? ' title="' + E(c.dica) + '"' : '') + '>' + E(c.rotulo) + (c.obrigatorio ? ' *' : '') + ' ' + (c.tipo === 'lista' ? '<select data-d="' + c.chave + '">' + this._op([['', 'Não informado']].concat(c.opcoes.map(x => [x, x])), dd[c.chave]) + '</select>' : c.tipo === 'data' ? '<input type="date" data-d="' + c.chave + '" max="' + this._d.hoje + '" value="' + E(dd[c.chave] || '') + '">'
          : '<input type="text" data-d="' + c.chave + '"' + (c.tipo === 'numero' ? ' inputmode="decimal" style="width:80px"' : ' maxlength="' + c.max + '" style="width:220px"') + ' value="' + E(dd[c.chave] == null ? '' : c.tipo === 'numero' ? String(dd[c.chave]).replace('.', ',') : dd[c.chave]) + '">') + '</label>';
        el.innerHTML = '<div class="mnt-lin"><button class="cdt-b" id="mnt-volta">‹ Voltar</button><b>' + (o ? 'Corrigir ' + E(this._rotulo(o)) : 'Cadastrar ' + M.item) + '</b></div><div class="mnt-cx"><div class="mnt-lin"><b>Lugar no mapa' + (o ? '' : ' *') + ':</b> <button class="cdt-b" id="mnt-ponto">Marcar no mapa</button> <span id="mnt-lugar">' + (o ? 'como está' : 'não marcado') + '</span></div><div class="mnt-lin">Lote vinculado: <span id="mnt-lote"></span> <button class="cdt-b" id="mnt-semlote">Tirar o vínculo</button></div>' +
          '<div class="mnt-lin"><label>Código <input type="text" data-c="codigo" maxlength="40" style="width:120px" value="' + E((o && o.codigo) || '') + '"></label><label>Endereço <input type="text" data-c="endereco" maxlength="200" style="width:320px" value="' + E((o && o.endereco) || '') + '"></label></div><div class="mnt-lin">' + M.campos.map(campo).join('') + '</div><label style="display:block">Observação<br><textarea data-c="observacao" maxlength="1000" rows="2" style="width:100%">' + E((o && o.observacao) || '') + '</textarea></label></div><div class="mnt-lin"><button class="cdt-b cdt-pri" id="mnt-ok">Gravar</button></div>';
        const q = s => el.querySelector(s), pl = () => { q('#mnt-lote').textContent = lote ? lote.rotulo : 'nenhum'; q('#mnt-semlote').style.display = lote ? '' : 'none'; }; pl();
        q('#mnt-volta').onclick = () => (o ? this._ficha(o.id) : this._aba('itens')); q('#mnt-semlote').onclick = () => { lote = null; pl(); };
        q('#mnt-ponto').onclick = () => this._clique('Clique no lugar ' + (M.artigo === 'a' ? 'da ' : 'do ') + M.item + '.', async ll => {
          ponto = { lon: ll.lng, lat: ll.lat }; q('#mnt-lugar').textContent = 'marcado'; this._msg('');
          try { const p = await this._req('GET', '/perto?lon=' + ll.lng + '&lat=' + ll.lat); if (!el.contains(q('#mnt-lote'))) return; lote = p.lote; pl(); const e = q('[data-c=endereco]'); if (p.logradouro && !e.value.trim()) e.value = p.logradouro; } catch (e) { this._msg(e.message, true); }
        });
        q('#mnt-ok').onclick = () => this._grava(q('#mnt-ok'), async () => {
          const c = Object.assign({ dados: {}, lote_id: lote ? lote.id : null }, ponto); el.querySelectorAll('[data-c]').forEach(i => { c[i.dataset.c] = i.value.trim(); }); el.querySelectorAll('[data-d]').forEach(i => { c.dados[i.dataset.d] = i.value.trim(); });
          const r = await this._req(o ? 'PUT' : 'POST', o ? '/item/' + o.id : '/itens', c); await this._ficha(r.id, 'Dados gravados.');
        });
      },
      _linhas(l) { return '<tbody>' + l.filter(x => x[1] != null && x[1] !== '').map(([t, v]) => '<tr><th style="width:32%">' + this.esc(t) + '</th><td>' + this.esc(v) + '</td></tr>').join('') + '</tbody>'; },
      _volta(k, rot) { return '<button class="cdt-b" data-volta="' + k + '">‹ ' + rot + '</button>'; },
      _ligaVolta(el) { el.querySelectorAll('[data-volta]').forEach(b => { b.onclick = () => this._aba(b.dataset.volta); }); el.querySelectorAll('[data-cham]').forEach(b => { b.onclick = () => this._chamado(+b.dataset.cham); }); el.querySelectorAll('[data-ordem]').forEach(b => { b.onclick = () => this._ordem(+b.dataset.ordem); }); el.querySelectorAll('[data-item]').forEach(b => { b.onclick = () => this._ficha(+b.dataset.item); }); },
      async _ficha(id, aviso) {
        const i = await this._busca(this._req('GET', '/item/' + id)); if (!i) return; const el = this._el(), M = this.mod, g = this._d.grava, E = x => this.esc(x), vivo = g && !i.retirado_em; this._acende('itens', aviso);
        el.innerHTML = '<div class="mnt-lin">' + this._volta('itens', 'Lista') + '<b id="mnt-nome">' + E(this._rotulo(i)) + '</b><span style="flex:1"></span><button class="cdt-b" id="mnt-ir">📍 Ver no mapa</button>' + (g ? '<button class="cdt-b" id="mnt-ed">Corrigir</button><button class="cdt-b" id="mnt-ex">Excluir</button>' : '') + '</div><div id="mnt-cxm"></div><table id="mnt-dados">' +
          this._linhas([['Retirad' + M.artigo + ' em', this._data(i.retirado_em)], ['Código', i.codigo], ['Endereço', i.endereco], ['Lote vinculado', i.lote]].concat(M.campos.map(c => [c.rotulo, this._val(c, i.dados[c.chave])]), [['Observação', i.observacao]])) + '</table>' + this._htmlFotos(i.fotos, g) +
          '<h4>Chamados (' + i.chamados.length + ')</h4>' + (i.chamados.length ? '<table id="mnt-ichs"><tbody>' + i.chamados.map(h => '<tr><td>nº ' + h.numero + '</td><td>' + E(M.chamados[h.tipo]) + '</td><td>' + E(this._d.sit_chamado[h.situacao]) + '</td><td class="cdt-cinza">' + this._quando(h.aberto_em) + '</td><td><button class="cdt-b" data-cham="' + h.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum chamado.</div>') +
          (vivo ? '<div class="mnt-lin"><button class="cdt-b" id="mnt-ncham">＋ Chamado</button></div><div id="mnt-fcham"></div>' : '') + '<details id="mnt-hist"><summary>Histórico (' + i.historico.length + ')</summary><table><tbody>' + i.historico.map(h => '<tr><td style="white-space:nowrap">' + this._quando(h.em) + '</td><td>' + E(h.acao) + (h.detalhe ? ': ' + E(h.detalhe) : '') + '</td><td class="cdt-cinza">' + E(h.por_email || '') + '</td></tr>').join('') + '</tbody></table></details>';
        const q = s => el.querySelector(s); this._ligaVolta(el); this._ligaFotos(el, '/item/' + id, i.fotos, t => this._ficha(id, t)); q('#mnt-ir').onclick = () => this._ir(i.lon, i.lat); if (!g) return;
        q('#mnt-ed').onclick = () => this._form(i); q('#mnt-ex').onclick = () => this._motivo('Excluir', 'Só para cadastro errado: apaga também as fotos. Se foi retirad' + M.artigo + ', use um chamado.', async m => { await this._req('DELETE', '/item/' + id, { motivo: m }); this._aba('itens', 'Cadastro excluído.'); });
        if (vivo) q('#mnt-ncham').onclick = () => this._formChamado(q('#mnt-fcham'), i);
      },

      /* ── fotos ───────────────────────────────────────────────────────────── */
      _htmlFotos(l, g) {
        return '<h4>Fotos (' + l.length + ')</h4><div id="mnt-fotos">' + l.map(f => '<span class="mnt-foto" data-foto="' + f.id + '"><img alt="' + this.esc(f.nome) + '" title="' + this.esc(f.nome + ' · ' + this._quando(f.enviada_em)) + '">' + this._quando(f.enviada_em) + (g ? '<br><button class="cdt-b" data-fex>Excluir</button>' : '') + '</span>').join('') + '</div>' +
          (g && l.length < this._d.max_fotos ? '<div class="mnt-lin"><input type="file" id="mnt-arq" accept="image/jpeg,image/png,image/webp" aria-label="Foto"><button class="cdt-b" id="mnt-env">Enviar foto</button></div>' : '');
      },
      _ligaFotos(el, base, l, refaz) {
        el.querySelectorAll('[data-foto]').forEach(s => {
          const fid = s.dataset.foto, im = s.querySelector('img'), link = () => this._req('GET', '/foto/' + fid + '/link'); link().then(r => { im.src = r.url; }).catch(() => { im.alt = 'foto indisponível'; });
          im.onclick = async () => { const w = window.open('', '_blank'); try { const r = await link(); if (w) { w.opener = null; w.location = r.url; } } catch (e) { if (w) w.close(); this._msg(e.message, true); } };          // a aba abre no clique, para o navegador não bloquear; o link vence, por isso é pedido de novo
          const x = s.querySelector('[data-fex]'); if (x) x.onclick = () => { if (x.dataset.certeza) return this._grava(x, async () => { await this._req('DELETE', '/foto/' + fid); await refaz('Foto excluída.'); }); x.dataset.certeza = '1'; x.textContent = 'Excluir mesmo?'; };
        });
        const b = el.querySelector('#mnt-env'); if (b) b.onclick = () => {
          const f = el.querySelector('#mnt-arq').files[0]; if (!f) return this._msg('Escolha a foto.', true); if (f.size > 10 * 1024 * 1024) return this._msg('A foto passa do limite de 10 MB.', true);
          const fd = new FormData(); fd.append('arquivo', f, f.name); this._msg('Enviando…'); return this._grava(b, async () => { await this._req('POST', base + '/fotos', fd); await refaz('Foto enviada.'); });
        };
      },

      /* ── chamados ────────────────────────────────────────────────────────── */
      /** item: o chamado é dele; sem item, é num ponto do mapa (plantio, instalação) */
      _formChamado(cx, item) {
        const M = this.mod, d = this._d, tipos = Object.entries(M.chamados).filter(([k]) => M.no_ponto.includes(k) === !item); let ponto = null;
        cx.innerHTML = '<div class="mnt-cx"><div class="mnt-lin"><label>Tipo <select data-h="tipo">' + this._op(tipos) + '</select></label><label>Prioridade <select data-h="prioridade">' + this._op(Object.entries(d.prioridades)) + '</select></label>' + (item ? '' : '<button class="cdt-b" id="mnt-hponto">Marcar no mapa</button> <span id="mnt-hlugar">não marcado</span>') + (!item && chave === 'arborizacao' ? '<label>Espécie a plantar * <input type="text" data-h="especie" maxlength="120"></label>' : '') + '</div>' +
          '<label style="display:block">Descrição<br><textarea data-h="descricao" maxlength="1000" rows="2" style="width:100%"></textarea></label><div class="cdt-nota">Não escreva nomes de pessoas na descrição: ela aparece para todos os usuários.</div>' + (d.pessoais ? '<div class="mnt-lin"><label title="Só o administrador e os técnicos responsáveis veem">Solicitante 🔒 <input type="text" data-h="solicitante" maxlength="160"></label><label title="Só o administrador e os técnicos responsáveis veem">Contato 🔒 <input type="text" data-h="contato" maxlength="120"></label></div>' : '') +
          '<div class="mnt-lin"><button class="cdt-b cdt-pri" id="mnt-hok">Abrir chamado</button><button class="cdt-b" id="mnt-hno">Cancelar</button></div></div>';
        const q = s => cx.querySelector(s); q('#mnt-hno').onclick = () => { cx.innerHTML = ''; };
        if (!item) q('#mnt-hponto').onclick = () => this._clique('Clique no lugar do serviço.', ll => { ponto = { lon: ll.lng, lat: ll.lat }; q('#mnt-hlugar').textContent = 'marcado'; });
        q('#mnt-hok').onclick = () => this._grava(q('#mnt-hok'), async () => { const c = Object.assign({ item_id: item ? item.id : null }, ponto); cx.querySelectorAll('[data-h]').forEach(i => { c[i.dataset.h] = i.value.trim(); }); const r = await this._req('POST', '/chamados', c); await this._chamado(r.id, 'Chamado nº ' + r.numero + ' aberto.'); });
      },
      async _chamados() {
        const f = this._f, M = this.mod, g = this._d.grava, E = x => this.esc(x); if (f.sit === undefined) f.sit = 'aberto';
        const r = await this._busca(this._req('GET', '/chamados?situacao=' + (f.sit || '') + '&tipo=' + (f.tipo || ''))); if (!r) return; const el = this._el(), abertos = new Set(r.chamados.filter(h => h.situacao === 'aberto').map(h => h.id)); for (const x of this._marcados) if (!abertos.has(x)) this._marcados.delete(x);
        el.innerHTML = '<div class="mnt-lin">' + (g ? '<button class="cdt-b" id="mnt-nponto">＋ ' + E(M.no_ponto.map(k => M.chamados[k]).join(' ou ')) + '</button>' : '') + '<select id="mnt-fsit" aria-label="Situação">' + this._op([['', 'Todas as situações']].concat(Object.entries(this._d.sit_chamado)), f.sit) + '</select><select id="mnt-ftipo" aria-label="Tipo">' + this._op([['', 'Todos os tipos']].concat(Object.entries(M.chamados)), f.tipo) + '</select><span class="cdt-cinza" id="mnt-hcont">' + (r.total > r.chamados.length ? 'os ' + r.chamados.length + ' primeiros de ' + this._n(r.total) : r.total + (r.total === 1 ? ' chamado' : ' chamados')) + '</span></div>' +
          '<div class="cdt-nota">Os outros tipos abrem pela ficha ' + (M.artigo === 'a' ? 'da ' : 'do ') + M.item + ': clique ' + (M.artigo === 'a' ? 'nela' : 'nele') + ' no mapa.</div><div id="mnt-fcham"></div><div class="mnt-rol">' + (r.chamados.length ? '<table id="mnt-chs"><thead><tr>' + (g ? '<th></th>' : '') + '<th>Nº</th><th>Serviço</th><th>Lugar</th><th>Situação</th><th></th></tr></thead><tbody>' + r.chamados.map(h => '<tr data-id="' + h.id + '">' + (g ? '<td>' + (h.situacao === 'aberto' ? '<input type="checkbox" data-marca aria-label="Marcar o chamado ' + h.numero + '"' + (this._marcados.has(h.id) ? ' checked' : '') + '>' : '') + '</td>' : '') +
            '<td>' + h.numero + '</td><td>' + E(M.chamados[h.tipo]) + (h.especie ? ': ' + E(h.especie) : '') + (h.prioridade === 'normal' ? '' : ' · <b>' + E(this._d.prioridades[h.prioridade]) + '</b>') + (h.descricao ? '<br><span class="cdt-cinza">' + E(h.descricao) + '</span>' : '') + '</td><td>' + E([h.item_codigo, h.endereco].filter(Boolean).join(' · ')) + '</td><td>' + E(this._d.sit_chamado[h.situacao]) + (h.ordem ? ' <button class="cdt-b" data-ordem="' + h.ordem.id + '">OS ' + h.ordem.numero + '</button>' : '') + '<br><span class="cdt-cinza">' + this._quando(h.aberto_em) + '</span></td><td><button class="cdt-b" data-cham="' + h.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum chamado com este filtro.</div>') + '</div>' +
          (g ? '<div class="mnt-cx" id="mnt-gera"><b>Ordem de serviço com os marcados (<span id="mnt-nmar"></span>)</b><div class="mnt-lin"><label>Equipe <input type="text" data-o="equipe" maxlength="120"></label><label>Previsão <input type="date" data-o="prevista_para" min="' + this._d.hoje + '"></label><label>Observação <input type="text" data-o="observacao" maxlength="1000" style="width:240px"></label><button class="cdt-b cdt-pri" id="mnt-gok">Gerar ordem</button></div></div>' : '');
        const q = s => el.querySelector(s), conta = () => { if (!g) return; q('#mnt-nmar').textContent = this._marcados.size; q('#mnt-gera').style.display = this._marcados.size ? '' : 'none'; }; conta(); this._ligaVolta(el);
        q('#mnt-fsit').onchange = e => { f.sit = e.target.value; this._aba('chamados'); }; q('#mnt-ftipo').onchange = e => { f.tipo = e.target.value; this._aba('chamados'); }; if (!g) return;
        el.querySelectorAll('[data-marca]').forEach(x => { const id = +x.closest('tr').dataset.id; x.onchange = () => { if (x.checked) this._marcados.add(id); else this._marcados.delete(id); conta(); }; });
        q('#mnt-nponto').onclick = () => this._formChamado(q('#mnt-fcham'), null);
        q('#mnt-gok').onclick = () => this._grava(q('#mnt-gok'), async () => { const c = { chamados: [...this._marcados] }; el.querySelectorAll('[data-o]').forEach(i => { c[i.dataset.o] = i.value.trim(); }); const o = await this._req('POST', '/ordens', c); this._marcados.clear(); await this._ordem(o.id, 'Ordem de serviço nº ' + o.numero + ' criada.'); });
      },
      async _chamado(id, aviso) {
        const h = await this._busca(this._req('GET', '/chamado/' + id)); if (!h) return; const el = this._el(), M = this.mod, g = this._d.grava, S = this._d; this._acende('chamados', aviso);
        el.innerHTML = '<div class="mnt-lin">' + this._volta('chamados', 'Chamados') + '<b id="mnt-nome">Chamado nº ' + h.numero + ' · ' + this.esc(M.chamados[h.tipo]) + '</b><span style="flex:1"></span>' + (h.item_id ? '<button class="cdt-b" data-item="' + h.item_id + '">Ficha ' + (M.artigo === 'a' ? 'da ' : 'do ') + M.item + '</button>' : '') + '<button class="cdt-b" id="mnt-ir">📍 Ver no mapa</button>' + (g && h.situacao === 'aberto' ? '<button class="cdt-b" id="mnt-rec">Recusar</button>' : '') + '</div><div id="mnt-cxm"></div><table id="mnt-dados">' +
          this._linhas([['Situação', S.sit_chamado[h.situacao] + (h.fechado_em ? ' em ' + this._data(h.fechado_em) : '')], ['Motivo', h.motivo], ['Prioridade', S.prioridades[h.prioridade]], ['Espécie a plantar', h.especie], ['Endereço', h.endereco], ['Descrição', h.descricao], ['Solicitante 🔒', h.solicitante_restrito ? 'restrito ao administrador e aos técnicos responsáveis' : h.solicitante], ['Contato 🔒', h.contato], ['Aberto', this._quando(h.aberto_em) + (h.aberto_por_email ? ' por ' + h.aberto_por_email : '')]]) + '</table>' +
          (h.ordens.length ? '<h4>Ordens de serviço</h4><table id="mnt-hos"><tbody>' + h.ordens.map(o => '<tr><td>nº ' + o.numero + ' · ' + this.esc(S.sit_ordem[o.situacao]) + (o.feito == null ? '' : o.feito ? ' · feito' : ' · não feito') + (o.nota ? ': ' + this.esc(o.nota) : '') + '</td><td><button class="cdt-b" data-ordem="' + o.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>' : '') + this._htmlFotos(h.fotos, g);
        this._ligaVolta(el); this._ligaFotos(el, '/chamado/' + id, h.fotos, t => this._chamado(id, t)); el.querySelector('#mnt-ir').onclick = () => this._ir(h.lon, h.lat); const r = el.querySelector('#mnt-rec');
        if (r) r.onclick = () => this._motivo('Recusar o chamado', 'Encerra sem fazer o serviço.', async m => { await this._req('PUT', '/chamado/' + id + '/recusar', { motivo: m }); await this._chamado(id, 'Chamado recusado.'); });
      },

      /* ── ordens de serviço ───────────────────────────────────────────────── */
      async _ordens() {
        const r = await this._busca(this._req('GET', '/ordens?situacao=' + (this._f.os || ''))); if (!r) return; const el = this._el(), E = x => this.esc(x), S = this._d.sit_ordem;
        el.innerHTML = '<div class="mnt-lin"><select id="mnt-fos" aria-label="Situação">' + this._op([['', 'Todas as situações']].concat(Object.entries(S)), this._f.os) + '</select></div><div class="mnt-rol">' + (r.ordens.length ? '<table id="mnt-oss"><thead><tr><th>Nº</th><th>Equipe</th><th>Previsão</th><th>Chamados</th><th>Situação</th><th></th></tr></thead><tbody>' + r.ordens.map(o => '<tr><td>' + o.numero + '</td><td>' + E(o.equipe || '') + '</td><td>' + this._data(o.prevista_para) + (o.situacao === 'aberta' && o.prevista_para && o.prevista_para < this._d.hoje ? ' <b>atrasada</b>' : '') + '</td><td>' + o.chamados + '</td><td>' + E(S[o.situacao]) + (o.concluida_em ? ' em ' + this._data(o.concluida_em) : '') + '</td><td><button class="cdt-b" data-ordem="' + o.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhuma ordem de serviço. Marque chamados abertos na aba Chamados para gerar uma.</div>') + '</div>';
        this._ligaVolta(el); el.querySelector('#mnt-fos').onchange = e => { this._f.os = e.target.value; this._aba('ordens'); };
      },
      async _ordem(id, aviso) {
        const o = await this._busca(this._req('GET', '/ordem/' + id)); if (!o) return; const el = this._el(), M = this.mod, E = x => this.esc(x), S = this._d, faz = S.grava && o.situacao === 'aberta'; this._acende('ordens', aviso);
        el.innerHTML = '<div class="mnt-lin">' + this._volta('ordens', 'Ordens') + '<b id="mnt-nome">Ordem de serviço nº ' + o.numero + '</b><span style="flex:1"></span><button class="cdt-b" id="mnt-imp">🖨 Imprimir</button>' + (faz ? '<button class="cdt-b" id="mnt-canc">Cancelar a ordem</button>' : '') + '</div><div id="mnt-cxm"></div><table id="mnt-dados">' +
          this._linhas([['Situação', S.sit_ordem[o.situacao] + (o.concluida_em ? ' em ' + this._data(o.concluida_em) : '')], ['Motivo', o.motivo], ['Equipe', o.equipe], ['Previsão', this._data(o.prevista_para)], ['Observação', o.observacao], ['Criada', this._quando(o.criada_em) + (o.criada_por_email ? ' por ' + o.criada_por_email : '')], ['Material usado', o.materiais.map(m => this._n(m.quantidade) + ' ' + m.unidade + ' de ' + m.nome).join(' · ')]]) + '</table><h4>Chamados</h4><table id="mnt-ochs"><tbody>' +
          o.chamados.map(h => '<tr data-id="' + h.id + '"><td><button class="cdt-b" data-cham="' + h.id + '">nº ' + h.numero + '</button></td><td>' + E(M.chamados[h.tipo]) + (h.especie ? ': ' + E(h.especie) : '') + (h.descricao ? '<br><span class="cdt-cinza">' + E(h.descricao) + '</span>' : '') + '</td><td>' + E([h.item_codigo, h.endereco].filter(Boolean).join(' · ')) + '</td><td>' +
            (faz ? '<select data-res aria-label="Resultado">' + this._op([['', 'Resultado'], ['1', 'Feito'], ['0', 'Não feito']]) + '</select> <input type="text" data-nota maxlength="300" placeholder="Nota" aria-label="Nota">' : h.feito == null ? '' : (h.feito ? 'Feito' : 'Não feito') + (h.nota ? ': ' + E(h.nota) : '')) + '</td></tr>').join('') + '</tbody></table>' +
          (faz ? '<div class="mnt-cx"><b>Concluir</b><div class="mnt-lin"><label>Data do serviço <input type="date" id="mnt-odata" max="' + S.hoje + '" value="' + S.hoje + '"></label><button class="cdt-b" id="mnt-otodos">Tudo feito</button></div>' + (M.estoque ? '<div id="mnt-omat"></div><button class="cdt-b" id="mnt-omais">＋ Material usado</button>' : '') + '<div class="cdt-nota">O que não foi feito volta para os chamados abertos, com a nota.</div><button class="cdt-b cdt-pri" id="mnt-ook">Concluir a ordem</button></div>' : '');
        const q = s => el.querySelector(s); this._ligaVolta(el); q('#mnt-imp').onclick = () => this._imprimir(o); if (!faz) return;
        q('#mnt-canc').onclick = () => this._motivo('Cancelar a ordem', 'Os chamados voltam a ficar abertos.', async m => { await this._req('PUT', '/ordem/' + id + '/cancelar', { motivo: m }); await this._ordem(id, 'Ordem cancelada.'); });
        q('#mnt-otodos').onclick = () => el.querySelectorAll('[data-res]').forEach(s => { s.value = '1'; });
        if (M.estoque) q('#mnt-omais').onclick = async () => {
          let ms; try { ms = (await this._req('GET', '/materiais')).materiais; } catch (e) { return this._msg(e.message, true); } if (!q('#mnt-omat')) return; if (!ms.length) return this._msg('Cadastre o material na aba Estoque.', true);
          const l = document.createElement('div'); l.className = 'mnt-lin'; l.innerHTML = '<select data-mat aria-label="Material">' + this._op(ms.map(m => [m.id, m.nome + ' (há ' + this._n(m.saldo) + ' ' + m.unidade + ')'])) + '</select><input type="text" data-qtd inputmode="decimal" placeholder="Quantidade" aria-label="Quantidade" style="width:100px"><button class="cdt-b">Tirar</button>'; l.querySelector('button').onclick = () => l.remove(); q('#mnt-omat').appendChild(l);
        };
        q('#mnt-ook').onclick = () => {
          const rs = [...el.querySelectorAll('#mnt-ochs tr')].map(t => ({ chamado_id: +t.dataset.id, r: t.querySelector('[data-res]').value, nota: t.querySelector('[data-nota]').value.trim() })); if (rs.some(x => !x.r)) return this._msg('Diga o resultado de cada chamado.', true);
          return this._grava(q('#mnt-ook'), async () => { await this._req('PUT', '/ordem/' + id + '/concluir', { data: q('#mnt-odata').value, resultados: rs.map(x => ({ chamado_id: x.chamado_id, feito: x.r === '1', nota: x.nota })), materiais: [...el.querySelectorAll('#mnt-omat .mnt-lin')].map(l => ({ id: l.querySelector('[data-mat]').value, quantidade: l.querySelector('[data-qtd]').value })) }); await this._ordem(id, 'Ordem concluída.'); });
        };
      },
      _folha(titulo, corpo) {
        const C = this._C(), cid = (window.SGA && SGA.config && SGA.config.municipioAtivo && SGA.config.municipioAtivo.nome) || '', fr = document.createElement('iframe'); fr.id = 'mnt-folha'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; const v = document.getElementById('mnt-folha'); if (v) v.remove(); document.body.appendChild(fr);
        const d = fr.contentDocument; d.open(); d.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + this.esc(titulo) + '</title><style>body{font:12px/1.45 Arial,sans-serif;color:#111;margin:18mm 14mm}h1{font-size:17px;margin:0 0 4px}h2{font-size:13.5px;margin:14px 0 4px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}tr{break-inside:avoid}.n{text-align:right}.ass{margin-top:46px;display:flex;gap:40px}.ass div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}</style></head><body><h1>' + this.esc(titulo) + '</h1><div>' + this.esc([this.mod.nome, cid, 'código IBGE ' + C._ibge].filter(Boolean).join(' · ')) + '</div>' + corpo + '</body></html>'); d.close();
        setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { this._msg('Não foi possível abrir a impressão.', true); } }, 250);
      },
      _imprimir(o) {
        const E = x => this.esc(x), M = this.mod, coord = v => v.toFixed(6).replace('.', ',');
        this._folha('Ordem de serviço nº ' + o.numero, '<p>' + [['Situação', this._d.sit_ordem[o.situacao]], ['Equipe', o.equipe], ['Previsão', this._data(o.prevista_para)], ['Concluída em', this._data(o.concluida_em)], ['Observação', o.observacao]].filter(x => x[1]).map(([t, v]) => '<b>' + t + ':</b> ' + E(v)).join('<br>') + '</p><table><thead><tr><th>Nº</th><th>Serviço</th><th>Lugar</th><th>' + this._cap(M.item) + '</th><th style="width:26%">Resultado</th></tr></thead><tbody>' +
          o.chamados.map(h => '<tr><td>' + h.numero + '</td><td>' + E(M.chamados[h.tipo]) + (h.especie ? ': ' + E(h.especie) : '') + (h.prioridade === 'normal' ? '' : ' (' + E(this._d.prioridades[h.prioridade]) + ')') + (h.descricao ? '<br>' + E(h.descricao) : '') + '</td><td>' + E(h.endereco || '') + '<br>Lat. ' + coord(h.lat) + ' · Long. ' + coord(h.lon) + '</td><td>' + E([h.item_codigo, this._dados(h.item_dados)].filter(Boolean).join(' · ')) + '</td><td>' + (h.feito == null ? '☐ Feito &nbsp; ☐ Não feito' : (h.feito ? 'Feito' : 'Não feito') + (h.nota ? ': ' + E(h.nota) : '')) + '</td></tr>').join('') + '</tbody></table>' +
          (o.materiais.length ? '<h2>Material usado</h2><p>' + o.materiais.map(m => E(this._n(m.quantidade) + ' ' + m.unidade + ' de ' + m.nome)).join('<br>') + '</p>' : '') + '<div class="ass"><div>Responsável pela equipe</div><div>Fiscal do serviço</div></div>');
      },

      /* ── estoque ─────────────────────────────────────────────────────────── */
      async _estoque() {
        const r = await this._busca(this._req('GET', '/materiais')); if (!r) return; const el = this._el(), E = x => this.esc(x), g = this._d.grava, num = v => String(v).replace('.', ',');
        const ed = m => '<tr data-id="' + (m ? m.id : '') + '"><td><input type="text" data-m="nome" maxlength="120" aria-label="Material" placeholder="Novo material" value="' + E(m ? m.nome : '') + '"></td><td><input type="text" data-m="unidade" maxlength="10" aria-label="Unidade" placeholder="un" style="width:56px" value="' + E(m ? m.unidade : '') + '"></td><td class="n">' + (m ? '<b>' + this._n(m.saldo) + '</b>' + (m.saldo < m.minimo ? '<br>abaixo do mínimo' : '') : '') + '</td><td><input type="text" data-m="minimo" inputmode="decimal" aria-label="Mínimo" style="width:70px" value="' + (m ? num(m.minimo) : '') + '"></td><td style="white-space:nowrap"><button class="cdt-b" data-a="ok">' + (m ? 'Gravar' : 'Incluir') + '</button>' + (m ? ' <button class="cdt-b" data-a="mov">Movimentar</button>' : '') + '</td></tr>';
        const so = m => '<tr data-id="' + m.id + '"><td>' + E(m.nome) + '</td><td>' + E(m.unidade) + '</td><td class="n"><b>' + this._n(m.saldo) + '</b>' + (m.saldo < m.minimo ? '<br>abaixo do mínimo' : '') + '</td><td>' + this._n(m.minimo) + '</td><td><button class="cdt-b" data-a="mov">Movimentos</button></td></tr>';
        el.innerHTML = '<div class="cdt-nota">A conclusão da ordem de serviço dá baixa do material usado.</div><table id="mnt-mats"><thead><tr><th>Material</th><th>Unidade</th><th class="n">Saldo</th><th>Mínimo</th><th></th></tr></thead><tbody>' + r.materiais.map(g ? ed : so).join('') + (g ? ed(null) : r.materiais.length ? '' : '<tr><td colspan="5">Nenhum material.</td></tr>') + '</tbody></table><div id="mnt-movs"></div>';
        el.querySelectorAll('#mnt-mats [data-a]').forEach(b => { const tr = b.closest('tr'), id = tr.dataset.id; b.onclick = () => (b.dataset.a === 'mov' ? this._movimentos(r.materiais.find(m => m.id === +id)) : this._grava(b, async () => { const c = {}; tr.querySelectorAll('[data-m]').forEach(i => { c[i.dataset.m] = i.value.trim(); }); await this._req(id ? 'PUT' : 'POST', id ? '/material/' + id : '/materiais', c); await this._aba('estoque', 'Material gravado.'); })); });
      },
      async _movimentos(m) {
        const r = await this._busca(this._req('GET', '/material/' + m.id + '/movimentos')); if (!r) return; const cx = document.getElementById('mnt-movs'), g = this._d.grava; if (!cx) return;
        cx.innerHTML = '<div class="mnt-cx"><b>' + this.esc(m.nome) + '</b>' + (g ? '<div class="mnt-lin"><select id="mnt-vt" aria-label="Movimento">' + this._op([['entrada', 'Entrada'], ['saida', 'Saída']]) + '</select><input type="text" id="mnt-vq" inputmode="decimal" placeholder="Quantidade" aria-label="Quantidade" style="width:100px"><input type="text" id="mnt-vn" maxlength="200" placeholder="Nota fiscal, perda, acerto…" aria-label="Origem ou motivo" style="width:240px"><button class="cdt-b cdt-pri" id="mnt-vok">Lançar</button></div>' : '') +
          (r.movimentos.length ? '<table id="mnt-mlist"><tbody>' + r.movimentos.map(v => '<tr><td>' + this._quando(v.em) + '</td><td class="n">' + (v.delta > 0 ? '+' : '−') + this._n(Math.abs(v.delta)) + ' ' + this.esc(m.unidade) + '</td><td>' + this.esc(v.nota || '') + '</td><td class="cdt-cinza">' + this.esc(v.por_email || '') + '</td></tr>').join('') + '</tbody></table>' : '<div class="cdt-nota">Nenhum movimento.</div>') + '</div>'; cx.scrollIntoView({ block: 'nearest' });
        const b = cx.querySelector('#mnt-vok'); if (b) b.onclick = () => this._grava(b, async () => { const v = s => cx.querySelector(s).value.trim(); await this._req('POST', '/material/' + m.id + '/movimentos', { tipo: v('#mnt-vt'), quantidade: v('#mnt-vq'), nota: v('#mnt-vn') }); await this._aba('estoque', 'Movimento lançado.'); });
      },

      /* ── relatório ───────────────────────────────────────────────────────── */
      async _relatorio() {
        const f = this._f, r = await this._busca(this._req('GET', '/relatorio' + (f.de && f.ate ? '?de=' + f.de + '&ate=' + f.ate : ''))); if (!r) return; const el = this._el(), M = this.mod, E = x => this.esc(x), S = this._d.sit_chamado, n = (t, s) => (r.chamados.find(x => x.tipo === t && x.situacao === s) || { n: 0 }).n, fe = t => r.feitos.find(x => x.tipo === t);
        const tab = (cab, l) => '<table><thead><tr>' + cab.map((c, i) => '<th' + (i ? ' class="n"' : '') + '>' + E(c) + '</th>').join('') + '</tr></thead><tbody>' + l.map(x => '<tr>' + x.map((c, i) => '<td' + (i ? ' class="n"' : '') + '>' + E(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>', sits = Object.keys(S), periodo = this._data(r.de) + ' a ' + this._data(r.ate);
        const cha = [['Tipo'].concat(sits.map(s => S[s]), ['Feitos no período', 'Média de dias até o serviço'])].concat(Object.keys(M.chamados).map(t => [M.chamados[t]].concat(sits.map(s => this._n(n(t, s))), [fe(t) ? this._n(fe(t).n) : '0', fe(t) ? this._n(fe(t).dias) : '—'])));
        const corpo = '<h4>Chamados abertos de ' + periodo + ', pela situação de hoje</h4>' + tab(cha[0], cha.slice(1)) + '<p>' + this._cap(M.itens) + ' retirad' + M.artigo + 's no período: ' + this._n(r.retirados) + '</p>' + r.itens.map(i => '<h4>' + this._cap(M.itens) + ' por ' + E(i.campo.charAt(0).toLowerCase() + i.campo.slice(1)) + '</h4>' + (i.grupos.length ? tab([i.campo, this._cap(M.itens)], i.grupos.map(g => [g.nome, this._n(g.n)])) : '<div class="cdt-nota">Nada cadastrado.</div>')).join('');
        el.innerHTML = '<div class="mnt-lin"><label>De <input type="date" id="mnt-de" value="' + r.de + '"></label><label>até <input type="date" id="mnt-ate" value="' + r.ate + '"></label><button class="cdt-b" id="mnt-rver">Ver</button><button class="cdt-b" id="mnt-rcsv">⬇ CSV</button><button class="cdt-b" id="mnt-rimp">🖨 Imprimir</button></div><div class="mnt-rol" id="mnt-rel">' + corpo + '</div>'; const q = s => el.querySelector(s);
        q('#mnt-rver').onclick = () => { const de = q('#mnt-de').value, ate = q('#mnt-ate').value; if (!de || !ate || de > ate) return this._msg('Informe um período válido.', true); f.de = de; f.ate = ate; return this._aba('relatorio'); };
        q('#mnt-rcsv').onclick = () => this._csv('relatorio-' + chave, [['Período', periodo]].concat(cha, ...r.itens.map(i => [[], [i.campo, this._cap(M.itens)]].concat(i.grupos.map(g => [g.nome, g.n]))))); q('#mnt-rimp').onclick = () => this._folha('Relatório de ' + M.nome.toLowerCase(), corpo.replace(/<(\/?)h4>/g, '<$1h2>'));
      },
    };
    ['_barra', '_clique', '_fimMapa'].forEach(k => { eu[k] = RuralCadastro[k]; });
    return eu;
  },
};
ManutencaoUrbana.arborizacao = ManutencaoUrbana._criar('arborizacao');
ManutencaoUrbana.iluminacao = ManutencaoUrbana._criar('iluminacao');

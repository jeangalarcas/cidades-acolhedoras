/**
 * SGA — Recadastramento, etapa 1: plano de trabalho por recadastrador (F142: Planalto nº 44, 45, 46 e 56) · servidor:
 * server/routes/recadastramento.js
 *
 * • O administrador cria o plano com os lotes da última "Consultar / relatório" (que acha lotes por desenho, entorno, quadra,
 *   logradouro, inscrição ou área), liga o plano a um recadastrador (e-mail de login) e inclui ou tira lotes pelo clique no mapa.
 * • O recadastrador vê os planos dele aqui e na área do servidor do aplicativo (app/servidor.js) e marca a etapa de cada lote:
 *   pendente, visitado, vetorizado, recadastrado ou sem acesso.
 * • Camada no mapa com a etapa de cada lote (do plano ou de todos os planos abertos na tela), com legenda; resumo por etapa
 *   e gráfico do andamento por dia (lotes iniciados e recadastrados).
 * • Dados do plano já criado gravam sozinhos (F008); concluir e reabrir o plano são botões, porque liberam ou prendem os lotes.
 * • Trajeto do aparelho nas visitas (F144: Planalto nº 75; Nova Prata NP44): as posições que o aplicativo registra enquanto o BIC
 *   de um lote é preenchido, em visitas (lista com início, duração, pontos e comprimento) e no mapa, com as gravações do BIC
 *   marcadas. O administrador vê os de todos e pode apagá-los com motivo; o recadastrador vê só os dele.
 */
window.Recadastramento = {
  _cfg: null, _s: { aba: 'lista' }, _camada: null, _legenda: null, _fonte: null, _onMove: null, _onClique: null, _trj: null, _tj: null, _tf: null,
  _C() { return window.CadastroMapa; },
  _m() { const C = this._C(); return C && C._map; },
  esc(x) { return this._C().esc(x); },
  _base() { const C = this._C(); return C._API + '/api/recadastramento/' + C._ibge; },
  async _req(metodo, caminho, corpo) {
    const C = this._C(), cab = C._cab();
    let r;
    try { r = await fetch(this._base() + caminho, { method: metodo, headers: corpo ? Object.assign({ 'Content-Type': 'application/json' }, cab) : cab, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (_) { throw Object.assign(new Error('sem conexão com o servidor'), { status: 0 }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : (j && j.erro) || ('erro ' + r.status)), { status: r.status, dados: j });
    return j;
  },
  _msg(t, erro) { const m = document.getElementById('rec-msg'); if (m) { m.textContent = t || ''; m.style.color = erro ? '#b23b00' : '#1f6f43'; } },
  _etapa(id) { return (this._cfg.etapas.find(e => e.id === id) || { nome: id, cor: '#999' }); },
  _css() {
    if (document.getElementById('rec-css')) return;
    const s = document.createElement('style'); s.id = 'rec-css';
    s.textContent = ['#rec-modal .cdt-folha{width:min(1100px,calc(100% - 24px));padding:12px 14px}', '#rec-modal .rec-cx{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0;background:#fff}',
      '#rec-modal .rec-lin{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0}', '#rec-modal input[type=text],#rec-modal input[type=email],#rec-modal input[type=date],#rec-modal select,#rec-modal textarea{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;background:#fff;color:#222}',
      '#rec-modal table.rec-t{border-collapse:collapse;width:100%;font-size:12.5px}', '#rec-modal .rec-t th,#rec-modal .rec-t td{border-bottom:1px solid #e3e7e5;padding:3px 6px;text-align:left;vertical-align:middle}', '#rec-modal .rec-t th{background:#f4f6f5}',
      '#rec-modal .rec-barra{display:flex;gap:2px;height:14px;border-radius:4px;overflow:hidden;background:#eef1ef;margin:4px 0}', '#rec-modal .rec-barra span{display:block;height:100%}',
      '#rec-modal .rec-leg{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:#333}', '.rec-cor{display:inline-block;width:11px;height:11px;border-radius:2px;vertical-align:middle;margin-right:4px}',
      '#rec-modal .rec-ok{color:#1f6f43}', '#rec-modal .rec-err{color:#b23b00}', '.rec-legenda{background:#fff;padding:6px 8px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:12px;color:#222;line-height:18px}'].join('');
    document.head.appendChild(s);
  },

  /* ── janela ────────────────────────────────────────────────────────────── */
  async abrir(op) {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar o recadastramento.', true);
    this._css();
    try { this._cfg = await this._req('GET', '/config'); }
    catch (e) { return C._status(e.status === 503 ? 'O recadastramento ainda não foi habilitado neste ambiente.' : 'Recadastramento: ' + e.message, true); }
    let d = document.getElementById('rec-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'rec-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    d.innerHTML = '<div class="cdt-jan"><div class="cdt-barra"><b>Recadastramento — planos de trabalho</b><span style="flex:1"></span><button class="cdt-b" id="rec-fechar">Fechar</button></div>' +
      '<div class="cdt-folha"><div id="rec-msg" style="font-size:12.5px;min-height:16px"></div><div id="rec-corpo"></div></div></div>';
    d.querySelector('#rec-fechar').onclick = () => this.fechar();
    if (op && op.novo) return this._formNovo(op.novo);
    if (op && op.plano) return this._plano(op.plano);
    return this._lista();
  },
  fechar() { this._fimClique(); const d = document.getElementById('rec-modal'); if (d) d.remove(); },
  _ocultar(on) { const d = document.getElementById('rec-modal'); if (d) d.style.display = on ? 'none' : ''; },
  _corpo() { return document.getElementById('rec-corpo'); },

  /** barra empilhada por etapa (na ordem das etapas) e a legenda com as quantidades */
  _barra(r) {
    const E = x => this.esc(x), t = r.total || 0;
    return '<div class="rec-barra" role="img" aria-label="' + E(this._cfg.etapas.map(e => e.nome + ': ' + (r.por_etapa[e.id] || 0)).join('; ')) + '">' +
      this._cfg.etapas.filter(e => r.por_etapa[e.id]).map(e => '<span title="' + E(e.nome + ': ' + r.por_etapa[e.id]) + '" style="flex:' + r.por_etapa[e.id] + ';background:' + e.cor + '"></span>').join('') + '</div>' +
      '<div class="rec-leg">' + this._cfg.etapas.map(e => '<span><i class="rec-cor" style="background:' + e.cor + '"></i>' + E(e.nome) + ' <b>' + (r.por_etapa[e.id] || 0) + '</b></span>').join('') +
      '<span>· ' + t + ' lote(s), ' + String(r.recadastrados_pct).replace('.', ',') + '% recadastrados</span></div>';
  },

  /* ── lista de planos ───────────────────────────────────────────────────── */
  async _lista(aviso) {
    const el = this._corpo(), E = x => this.esc(x), adm = this._cfg.admin;
    el.innerHTML = '<div class="cdt-nota">Carregando…</div>';
    let r; try { r = await this._req('GET', '/planos'); } catch (e) { el.innerHTML = ''; return this._msg(e.message, true); }
    const C = window.ConsultaCadastro, n = C && C._res ? C._res.itens.length : 0;
    el.innerHTML = '<div class="rec-cx"><div class="rec-lin"><b>' + (adm ? 'Planos de trabalho do município' : 'Meus planos de trabalho') + '</b><span style="flex:1"></span>' +
      '<button class="cdt-b" id="rec-todos">Mostrar todos os planos abertos no mapa</button></div>' +
      (r.itens.length ? '<table class="rec-t" id="rec-tab"><thead><tr><th>Plano</th><th>Recadastrador</th><th>Prazo</th><th>Situação</th><th style="width:38%">Andamento</th><th></th></tr></thead><tbody>' +
        r.itens.map(p => '<tr data-pid="' + p.id + '"><td><b>' + E(p.nome) + '</b>' + (p.descricao ? '<div class="cdt-cinza">' + E(p.descricao) + '</div>' : '') + '</td><td>' + E(p.recadastrador_email) +
          '</td><td>' + (p.prazo ? E(p.prazo.split('-').reverse().join('/')) : '—') + '</td><td>' + (p.situacao === 'aberto' ? 'aberto' : '<b>concluído</b>') + '</td><td>' + this._barra(p.resumo) +
          '</td><td style="white-space:nowrap"><button class="cdt-b" data-rab="' + p.id + '">Abrir</button></td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">' + (adm ? 'Nenhum plano cadastrado.' : 'Nenhum plano de trabalho para o seu usuário.') + '</div>') +
      (adm ? '<div class="rec-lin"><button class="cdt-b cdt-pri" id="rec-novo"' + (n ? '' : ' disabled') + '>＋ Novo plano com os ' + n + ' lotes da última consulta</button>' +
        (n ? '' : '<span class="cdt-cinza">Para escolher os lotes, use antes o botão “Consultar / relatório” da barra Cadastro (desenho, entorno, quadra, logradouro, inscrição ou área).</span>') + '</div>' : '') + '</div>';
    if (aviso) this._msg(aviso);
    el.querySelectorAll('[data-rab]').forEach(b => { b.onclick = () => this._plano(+b.dataset.rab); });
    el.querySelector('#rec-todos').onclick = () => { this.mostrar('todos'); this._ocultar(true); this._voltarBotao('Voltar aos planos'); };
    if (el.querySelector('#rec-novo')) el.querySelector('#rec-novo').onclick = () => this._formNovo(C._res.itens.map(i => i.id));
  },

  /* ── novo plano (administrador): lotes vindos da consulta ────────────── */
  _formNovo(ids) {
    const el = this._corpo(), q = x => el.querySelector(x);
    if (!this._cfg.admin) return this._msg('Só o administrador cria planos de trabalho.', true);
    el.innerHTML = '<div class="rec-cx" id="rec-nf"><b>Novo plano de trabalho</b> <span class="cdt-cinza">(' + ids.length + ' lote(s) da última consulta)</span>' +
      '<div class="rec-lin"><label>Nome <input type="text" id="rec-nnome" maxlength="120" style="width:260px"></label><label>E-mail de login do recadastrador <input type="email" id="rec-nemail" maxlength="254" style="width:240px"></label>' +
      '<label>Prazo <input type="date" id="rec-nprazo"></label></div><label>Descrição<br><textarea id="rec-ndesc" rows="2" maxlength="1000" style="width:100%"></textarea></label>' +
      '<div class="rec-lin"><button class="cdt-b cdt-pri" id="rec-ncriar">Criar plano</button><button class="cdt-b" id="rec-nvoltar">Voltar</button></div><div id="rec-nocup"></div></div>';
    q('#rec-nvoltar').onclick = () => this._lista();
    const criar = async pular => {
      const c = { nome: q('#rec-nnome').value, recadastrador_email: q('#rec-nemail').value, prazo: q('#rec-nprazo').value, descricao: q('#rec-ndesc').value, lote_ids: ids, pular_ocupados: !!pular };
      try { const r = await this._req('POST', '/planos', c); this._plano(r.id, 'Plano criado com ' + r.incluidos + ' lote(s)' + (r.pulados ? '; ' + r.pulados + ' ficaram de fora porque já estão em outro plano aberto.' : '.')); }
      catch (e) {
        if (e.status === 409 && e.dados && e.dados.ocupados) {
          q('#rec-nocup').innerHTML = '<div class="cdt-aviso">' + this.esc(e.message) + ': ' + e.dados.exemplos.slice(0, 5).map(x => 'lote ' + x.lote_id + ' em “' + this.esc(x.plano) + '”').join(', ') +
            (e.dados.ocupados > 5 ? '…' : '') + '</div><div class="rec-lin"><button class="cdt-b" id="rec-npular">Criar só com os lotes livres</button></div>';
          q('#rec-npular').onclick = () => criar(true); return this._msg('');
        }
        this._msg(e.message, true);
      }
    };
    q('#rec-ncriar').onclick = () => criar(false);
  },

  /* ── um plano: dados, resumo, gráfico, lotes e histórico ──────────────── */
  async _plano(id, aviso) {
    const el = this._corpo(), E = x => this.esc(x), adm = this._cfg.admin;
    let d; try { d = await this._req('GET', '/plano/' + id); } catch (e) { return this._msg(e.message, true); }
    this._d = d; const ab = d.situacao === 'aberto', C = window.ConsultaCadastro, n = C && C._res ? C._res.itens.length : 0;
    const ro = adm ? '' : ' readonly';
    el.innerHTML = '<div class="rec-cx" id="rec-pf"><div class="rec-lin"><button class="cdt-b" id="rec-pvoltar">← Planos</button><b style="font-size:14px">' + E(d.nome) + '</b>' +
        '<span class="' + (ab ? 'rec-ok' : '') + '">' + (ab ? 'aberto' : '<b>concluído</b>') + '</span><span style="flex:1"></span>' +
        '<button class="cdt-b" id="rec-pmapa">Mostrar no mapa</button>' + (adm ? '<button class="cdt-b" id="rec-psit">' + (ab ? 'Concluir o plano' : 'Reabrir o plano') + '</button><button class="cdt-b" id="rec-pex">Excluir</button>' : '') + '</div>' +
      '<div class="rec-lin" id="rec-pdados"><label>Nome <input type="text" id="rec-pnome" maxlength="120" style="width:240px" value="' + E(d.nome) + '"' + ro + '></label>' +
        '<label>Recadastrador <input type="email" id="rec-pemail" maxlength="254" style="width:220px" value="' + E(d.recadastrador_email) + '"' + ro + '></label>' +
        '<label>Prazo <input type="date" id="rec-pprazo" value="' + E(d.prazo || '') + '"' + ro + '></label>' +
        '<label style="flex:1;min-width:240px">Descrição <input type="text" id="rec-pdesc" maxlength="1000" style="width:100%" value="' + E(d.descricao || '') + '"' + ro + '></label></div>' +
      (adm ? '<div class="sa-estado" id="rec-pest" role="status" aria-live="polite"></div>' : '') + '<div id="rec-pconf"></div></div>' +
      '<div class="rec-cx"><b>Andamento</b>' + this._barra(d.resumo) + this._grafico(d.serie, d.resumo.total) + '</div>' +
      // conferência do fiscal (F145, NP50): o resultado mais recente de cada lote, registrado pelo aplicativo
      (d.conferencias && d.conferencias.conferidos ? '<div class="rec-cx" id="rec-pconfs"><b>Conferência do fiscal</b> <span class="cdt-cinza">(' + d.conferencias.conferidos + ' de ' + d.conferencias.total + ' lotes conferidos; vale a mais recente de cada lote)</span><div class="rec-lin">' +
        (this._cfg.conferencias || []).map(k => '<span><i class="rec-cor" style="background:' + k.cor + '"></i>' + E(k.sinal + ' ' + k.nome) + ' <b>' + (k.id === 'sem' ? d.conferencias.sem : d.conferencias.por_resultado[k.id] || 0) + '</b></span>').join('') + '</div></div>' : '') +
      '<div class="rec-cx"><div class="rec-lin"><b>Lotes do plano</b><select id="rec-pfil"><option value="">todas as etapas</option>' + this._cfg.etapas.map(e => '<option value="' + e.id + '">' + E(e.nome) + '</option>').join('') + '</select>' +
        '<input type="text" id="rec-pbusca" placeholder="inscrição ou código" style="width:170px"><span style="flex:1"></span>' +
        (adm && ab ? '<button class="cdt-b" id="rec-pclique">＋ Incluir lotes pelo clique no mapa</button>' + (n ? '<button class="cdt-b" id="rec-pcons">＋ Incluir os ' + n + ' lotes da última consulta</button>' : '') : '') + '</div>' +
        '<div id="rec-plotes"></div></div>' +
      '<details class="rec-cx" id="rec-ptraj"><summary><b>Trajeto do aparelho nas visitas</b> <span class="cdt-cinza">(posições registradas pelo aplicativo enquanto o BIC é preenchido)</span></summary><div id="rec-ptraj-c"></div></details>' +
      '<details class="rec-cx"><summary><b>Histórico do plano</b> <span class="cdt-cinza">(últimos ' + d.eventos.length + ')</span></summary><table class="rec-t"><thead><tr><th>Quando</th><th>Quem</th><th>Lote</th><th>O quê</th></tr></thead><tbody>' +
        d.eventos.map(ev => '<tr><td>' + new Date(ev.em).toLocaleString('pt-BR') + '</td><td>' + E(ev.por_email || '') + '</td><td>' + (ev.lote_id || '') + '</td><td>' + E(this._evento(ev)) + '</td></tr>').join('') + '</tbody></table></details>';
    if (aviso) this._msg(aviso); else this._msg('');
    const q = x => el.querySelector(x);
    q('#rec-pvoltar').onclick = () => this._lista();
    q('#rec-pmapa').onclick = () => { this.mostrar(d.id); this._ocultar(true); this._voltarBotao('Voltar ao plano'); };
    this._lotes();
    q('#rec-pfil').onchange = () => this._lotes(); q('#rec-pbusca').oninput = () => this._lotes();
    this._tf = { lote: '', de: '', ate: '' }; this._tj = null;
    q('#rec-ptraj').addEventListener('toggle', ev => { if (ev.target.open) this._trajetos(); });
    if (!adm) return;
    // dados do plano: gravam sozinhos (F008)
    SalvamentoAutomatico.formulario({ raiz: q('#rec-pdados'), estado: q('#rec-pest'),
      ler: () => ({ dados: { nome: q('#rec-pnome').value, recadastrador_email: q('#rec-pemail').value, prazo: q('#rec-pprazo').value, descricao: q('#rec-pdesc').value, situacao: d.situacao } }),
      salvar: dd => this._req('PUT', '/plano/' + d.id, dd) });
    q('#rec-psit').onclick = async () => {
      try { await this._req('PUT', '/plano/' + d.id, { nome: q('#rec-pnome').value, recadastrador_email: q('#rec-pemail').value, prazo: q('#rec-pprazo').value, descricao: q('#rec-pdesc').value, situacao: ab ? 'concluido' : 'aberto' });
        this._plano(d.id, ab ? 'Plano concluído: os lotes ficam livres para outro plano.' : 'Plano reaberto.'); this._atualizarCamada(); }
      catch (e) { this._msg(e.message, true); }
    };
    q('#rec-pex').onclick = () => {
      const cx = q('#rec-pconf'); cx.innerHTML = '<div class="rec-lin"><label>Motivo da exclusão <input type="text" id="rec-pxmot" maxlength="500" style="width:300px"></label><button class="cdt-b cdt-pri" id="rec-pxok">Excluir o plano</button><button class="cdt-b" id="rec-pxno">Cancelar</button></div>';
      cx.querySelector('#rec-pxno').onclick = () => { cx.innerHTML = ''; };
      cx.querySelector('#rec-pxok').onclick = async () => { try { await this._req('DELETE', '/plano/' + d.id, { motivo: cx.querySelector('#rec-pxmot').value }); this._esconder(); this._lista('Plano excluído; os lotes ficaram livres.'); } catch (e) { this._msg(e.message, true); } };
    };
    if (q('#rec-pclique')) q('#rec-pclique').onclick = () => this._incluirPeloClique(d.id);
    if (q('#rec-pcons')) q('#rec-pcons').onclick = () => this._incluir(d.id, { lote_ids: C._res.itens.map(i => i.id) });
  },
  _evento(ev) {
    const n = k => (k ? this._etapa(k).nome : '');
    if (ev.tipo === 'etapa') return n(ev.etapa_anterior) + ' → ' + n(ev.etapa_nova) + (ev.observacao ? ' (' + ev.observacao + ')' : '') + (ev.lat != null ? ' · posição registrada' : '') +
      (ev.recebido_em ? ' · marcado sem sinal no aparelho; recebido em ' + new Date(ev.recebido_em).toLocaleString('pt-BR') : '');
    if (ev.tipo === 'inclusao') return 'incluído no plano';
    if (ev.tipo === 'retirada') return 'tirado do plano (estava ' + n(ev.etapa_anterior) + ')';
    return (ev.observacao || ev.tipo) + (ev.recebido_em ? ' · feito sem sinal no aparelho; recebido em ' + new Date(ev.recebido_em).toLocaleString('pt-BR') : '');          // foto tirada sem rede (F145)
  },
  async _incluir(id, corpo, pular) {
    try {
      const r = await this._req('POST', '/plano/' + id + '/lotes', Object.assign({ pular_ocupados: !!pular }, corpo));
      await this._plano(id, r.incluidos ? r.incluidos + ' lote(s) incluído(s)' + (r.ja_no_plano ? '; ' + r.ja_no_plano + ' já estavam no plano' : '') + (r.pulados ? '; ' + r.pulados + ' em outro plano ficaram de fora' : '') + '.'
        : (r.ja_no_plano ? 'O lote já está neste plano.' : 'Nenhum lote incluído.'));
      this._atualizarCamada(); return r;
    } catch (e) {
      if (e.status === 409 && e.dados && e.dados.ocupados && corpo.lote_ids && corpo.lote_ids.length > 1) {
        this._msg(e.message + '. ', true); const b = document.createElement('button'); b.className = 'cdt-b'; b.textContent = 'Incluir só os livres';
        b.onclick = () => this._incluir(id, corpo, true); document.getElementById('rec-msg').appendChild(b); return null;
      }
      this._msg(e.message, true); return null;
    }
  },

  /** a conferência mais recente do fiscal num lote: sinal e nome do resultado, a observação, quando e quem */
  _conferencia(k) {
    if (!k) return '';
    const c = (this._cfg.conferencias || []).find(y => y.id === k.resultado) || { sinal: '', nome: k.resultado, cor: '#999' };
    return '<i class="rec-cor" style="background:' + c.cor + '"></i>' + this.esc(c.sinal + ' ' + c.nome) + (k.observacao ? ' — ' + this.esc(k.observacao) : '') +
      ' <span class="cdt-cinza">' + new Date(k.em).toLocaleString('pt-BR') + ' · ' + this.esc(k.por_email || '') + (k.sem_sinal ? ' · sem sinal' : '') + '</span>' +
      (k.desatualizada ? ' <span class="rec-err" title="a etapa ou a observação do lote mudou depois desta conferência">(o lote mudou depois)</span>' : '');
  },
  /** tabela de lotes: etapa e observação gravam ao mudar (o recadastrador e o administrador, com o plano aberto) */
  _lotes() {
    const d = this._d, el = document.getElementById('rec-plotes'); if (!el || !d) return;
    const E = x => this.esc(x), fil = document.getElementById('rec-pfil').value, b = document.getElementById('rec-pbusca').value.trim().toLowerCase();
    const pode = d.pode_marcar, adm = this._cfg.admin && d.situacao === 'aberto';
    const l = d.lotes.filter(x => (!fil || x.etapa === fil) && (!b || (String(x.inscricao || '') + ' ' + String(x.cod_lote || '') + ' ' + x.lote_id).toLowerCase().includes(b)));
    const vis = l.slice(0, 300);
    el.innerHTML = '<table class="rec-t" id="rec-tl"><thead><tr><th>Lote</th><th>Inscrição</th><th>Código</th><th>Etapa</th><th>Observação</th><th>Atualizado</th><th>Conferência do fiscal</th><th></th></tr></thead><tbody>' +
      vis.map(x => '<tr data-lid="' + x.lote_id + '"><td>' + x.lote_id + (x.retirado ? ' <span class="rec-err" title="o lote saiu do cadastro">(retirado do cadastro)</span>' : '') + '</td><td>' + E(x.inscricao || '—') + '</td><td>' + E(x.cod_lote || '—') + '</td>' +
        '<td><i class="rec-cor" style="background:' + this._etapa(x.etapa).cor + '"></i>' + (pode ? '<select data-k="etapa">' + this._cfg.etapas.map(e => '<option value="' + e.id + '"' + (e.id === x.etapa ? ' selected' : '') + '>' + E(e.nome) + '</option>').join('') + '</select>' : E(this._etapa(x.etapa).nome)) + '</td>' +
        '<td>' + (pode ? '<input type="text" data-k="obs" maxlength="500" style="width:180px" value="' + E(x.observacao || '') + '">' : E(x.observacao || '')) + '</td>' +
        '<td class="cdt-cinza">' + (x.atualizado_por_email ? new Date(x.atualizado_em).toLocaleString('pt-BR') + ' · ' + E(x.atualizado_por_email) : '') + ' <span data-k="est"></span></td>' +
        '<td data-k="conf">' + this._conferencia(x.conferencia) + '</td>' +
        '<td style="white-space:nowrap">' + (x.lat != null ? '<button class="cdt-b" data-rver title="Ver no mapa">📍</button>' : '') + (adm ? ' <button class="cdt-b" data-rtirar title="Tirar do plano">Tirar</button>' : '') + '</td></tr>').join('') + '</tbody></table>' +
      (l.length > vis.length ? '<div class="cdt-nota">Mostrando 300 de ' + l.length + ' lotes: use o filtro ou a busca.</div>' : '') + (l.length ? '' : '<div class="cdt-nota">Nenhum lote com este filtro.</div>');
    el.querySelectorAll('tr[data-lid]').forEach(tr => {
      const lid = +tr.dataset.lid, x = d.lotes.find(y => y.lote_id === lid), est = tr.querySelector('[data-k="est"]');
      const gravar = async () => {
        const c = { etapa: tr.querySelector('[data-k="etapa"]').value, observacao: tr.querySelector('[data-k="obs"]').value };
        est.textContent = 'Salvando…'; est.className = '';
        try { const r = await this._req('PUT', '/plano/' + d.id + '/lote/' + lid, c); Object.assign(x, { etapa: c.etapa, observacao: c.observacao.trim() || null });
          est.textContent = r.nada ? '' : 'Salvo às ' + new Date().toLocaleTimeString('pt-BR'); est.className = 'rec-ok';
          if (!r.nada && x.conferencia) { x.conferencia.desatualizada = true; tr.querySelector('[data-k="conf"]').innerHTML = this._conferencia(x.conferencia); }          // a conferência do fiscal falava do lote como estava antes
          tr.querySelector('.rec-cor').style.background = this._etapa(c.etapa).cor; this._pintarLote(lid, c.etapa); }
        catch (e) { est.textContent = 'Não foi salvo: ' + e.message; est.className = 'rec-err'; }
      };
      tr.querySelectorAll('select[data-k], input[data-k]').forEach(i => { i.onchange = gravar; });
      if (tr.querySelector('[data-rver]')) tr.querySelector('[data-rver]').onclick = () => { this.mostrar(d.id, lid); this._ocultar(true); this._voltarBotao('Voltar ao plano'); };
      if (tr.querySelector('[data-rtirar]')) tr.querySelector('[data-rtirar]').onclick = async () => {
        try { await this._req('DELETE', '/plano/' + d.id + '/lote/' + lid); await this._plano(d.id, 'Lote ' + lid + ' tirado do plano.'); this._atualizarCamada(); } catch (e) { this._msg(e.message, true); } };
    });
  },

  /** gráfico do andamento: lotes iniciados (saíram de pendente) e recadastrados, acumulados por dia (Planalto nº 56) */
  _grafico(s, total) {
    if (!s || !s.length || !total) return '';
    const W = 640, H = 190, ml = 40, mr = 110, mt = 10, mb = 26, w = W - ml - mr, h = H - mt - mb, n = s.length;
    const x = i => ml + (n === 1 ? w / 2 : (i / (n - 1)) * w), y = v => mt + h - (v / total) * h, fmt = d => d.slice(8, 10) + '/' + d.slice(5, 7);
    const serie = [['iniciados', 'Iniciados', '#257de0', '5 3'], ['recadastrados', 'Recadastrados', '#0f4a96', '']];
    const ticks = [0, Math.round(total / 2), total];
    let g = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:' + W + 'px;height:auto;font:11px sans-serif" role="img" aria-label="Andamento do plano por dia">';
    ticks.forEach(t => { g += '<line x1="' + ml + '" x2="' + (ml + w) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="#e3e7e5"/><text x="' + (ml - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end" fill="#666">' + t + '</text>'; });
    [0, n - 1].filter((v, i, a) => a.indexOf(v) === i).forEach(i => { g += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 && n > 1 ? 'start' : 'end') + '" fill="#666">' + fmt(s[i].dia) + '</text>'; });
    serie.forEach(([k, nome, cor, traco]) => {
      g += '<polyline fill="none" stroke="' + cor + '" stroke-width="2"' + (traco ? ' stroke-dasharray="' + traco + '"' : '') + ' points="' + s.map((p, i) => x(i) + ',' + y(p[k])).join(' ') + '"/>';
      s.forEach((p, i) => { g += '<circle cx="' + x(i) + '" cy="' + y(p[k]) + '" r="' + (n > 60 ? 2 : 4) + '" fill="' + cor + '" stroke="#fff" stroke-width="1"><title>' + fmt(p.dia) + ' — ' + nome + ': ' + p[k] + ' de ' + total + '</title></circle>'; });
      const u = s[n - 1][k]; g += '<text x="' + (ml + w + 8) + '" y="' + (y(u) + (k === 'iniciados' ? -3 : 11)) + '" fill="#333">' + nome + ': ' + u + '</text>';
    });
    return g + '</svg>';
  },

  /* ── camada no mapa (Planalto nº 46): etapa de cada lote, com legenda ─── */
  /* ── trajeto do aparelho nas visitas (F144) ───────────────────────────────────────────────────────────────────── */
  _duracao(s) { return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : ''); },
  async _trajetos(aviso, erro) {
    const cx = document.getElementById('rec-ptraj-c'), d = this._d, E = x => this.esc(x), f = this._tf; if (!cx || !d) return;
    const qs = ['lote', 'de', 'ate'].filter(k => f[k]).map(k => k + '=' + encodeURIComponent(f[k])).join('&');
    let j;
    try { j = await this._req('GET', '/plano/' + d.id + '/trajetos' + (qs ? '?' + qs : '')); }
    catch (e) {
      if (e.status === 400 && this._tj) { this._tf = this._tj.filtro; const m = cx.querySelector('#rec-tj-msg'); if (m) { m.textContent = e.message; m.style.color = '#b23b00'; } return; }          // filtro recusado: vale o da lista que está na tela
      cx.innerHTML = '<div class="cdt-nota" id="rec-tj-fora">' + E(e.status === 503 ? 'O registro do trajeto ainda não está habilitado neste ambiente.' : e.message) + '</div>'; return;
    }
    this._tj = j; j.filtro = f;
    const quando = t => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }), comp = m => m.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' m';
    cx.innerHTML = '<div class="cdt-nota">O aplicativo registra a posição do aparelho enquanto o BIC de um lote do plano está aberto para preencher e “Minha posição” está ligada, e avisa disso na tela. ' +
        (j.so_os_meus ? 'Você vê só os seus trajetos.' : 'O administrador vê os trajetos de todos; o recadastrador vê só os dele.') + ' Mais de ' + j.pausa_min + ' minutos sem ponto começam outra visita. ' +
        'O comprimento é aproximado: depende da precisão do aparelho.</div>' +
      '<div class="rec-lin" id="rec-tj-filtro"><label>Lote nº <input type="text" id="rec-tj-lote" inputmode="numeric" maxlength="15" style="width:90px" value="' + E(f.lote) + '"></label>' +
        '<label>De <input type="date" id="rec-tj-de" value="' + E(f.de) + '"></label><label>Até <input type="date" id="rec-tj-ate" value="' + E(f.ate) + '"></label>' +
        '<button class="cdt-b" id="rec-tj-filtrar">Filtrar</button><span style="flex:1"></span>' +
        (j.visitas.length || j.envios.length ? '<button class="cdt-b" id="rec-tj-todos">Mostrar todos no mapa</button>' : '') + (j.pode_apagar && j.pontos ? '<button class="cdt-b" id="rec-tj-apagar">Apagar os trajetos…</button>' : '') + '</div>' +
      '<div id="rec-tj-msg" role="status" style="font-size:12px;min-height:16px;color:' + (erro ? '#b23b00' : '#1f6f43') + '">' + E(aviso || '') + '</div><div id="rec-tj-conf"></div>' +
      '<div class="cdt-nota" id="rec-tj-resumo">' + j.visitas.length + (j.visitas.length === 1 ? ' visita' : ' visitas') + ', ' + j.pontos + (j.pontos === 1 ? ' ponto' : ' pontos') + ' e ' + j.envios.length +
        (j.envios.length === 1 ? ' gravação' : ' gravações') + ' do BIC com posição.' + (j.truncado ? ' Só os pontos mais recentes foram trazidos: filtre por lote ou por período.' : '') + '</div>' +
      (j.visitas.length ? '<div style="max-height:260px;overflow:auto"><table class="rec-t" id="rec-tj-tab"><thead><tr><th>Início</th><th>Lote</th><th>Quem</th><th>Duração</th><th>Pontos</th><th>Comprimento</th><th></th></tr></thead><tbody>' +
        j.visitas.map((v, i) => '<tr><td>' + quando(v.inicio) + '</td><td>' + v.lote_id + '</td><td>' + E(v.por_email) + '</td><td>' + this._duracao(v.duracao_s) + '</td><td>' + v.pontos + '</td><td>' + comp(v.comprimento_m) + '</td>' +
          '<td><button class="cdt-b" data-tj-ver="' + i + '">Ver no mapa</button></td></tr>').join('') + '</tbody></table></div>' : '');
    const q = x => cx.querySelector(x);
    q('#rec-tj-filtrar').onclick = () => { this._tf = { lote: q('#rec-tj-lote').value.trim(), de: q('#rec-tj-de').value, ate: q('#rec-tj-ate').value }; this._trajetos(); };
    if (q('#rec-tj-todos')) q('#rec-tj-todos').onclick = () => this._trjNoMapa(null);
    cx.querySelectorAll('[data-tj-ver]').forEach(b => { b.onclick = () => this._trjNoMapa(Number(b.dataset.tjVer)); });
    if (q('#rec-tj-apagar')) q('#rec-tj-apagar').onclick = () => {
      const c = q('#rec-tj-conf'), so = this._tf.lote;
      c.innerHTML = '<div class="rec-lin"><span>' + (so ? 'Apagar os pontos do trajeto do lote ' + E(so) + ' neste plano' : 'Apagar todos os pontos de trajeto deste plano') + ' (não dá para desfazer).</span>' +
        '<label>Motivo <input type="text" id="rec-tj-mot" maxlength="300" style="width:260px"></label><button class="cdt-b cdt-pri" id="rec-tj-apok">Apagar</button><button class="cdt-b" id="rec-tj-apno">Cancelar</button></div>';
      c.querySelector('#rec-tj-apno').onclick = () => { c.innerHTML = ''; };
      c.querySelector('#rec-tj-apok').onclick = async () => {
        try { const r = await this._req('DELETE', '/plano/' + d.id + '/trajetos', so ? { motivo: c.querySelector('#rec-tj-mot').value, lote: so } : { motivo: c.querySelector('#rec-tj-mot').value });
          this._tirarTrajeto(); this._trajetos(r.apagados + (r.apagados === 1 ? ' ponto apagado.' : ' pontos apagados.')); }
        catch (e) { const m = q('#rec-tj-msg'); m.textContent = e.message; m.style.color = '#b23b00'; }
      };
    };
  },
  _tirarTrajeto() { const m = this._m(); if (this._trj && m) m.removeLayer(this._trj); this._trj = null; const l = document.getElementById('rec-leg-trj'); if (l) l.remove(); },
  /** desenha no mapa uma visita (pelo índice na lista) ou todas, sobre os lotes do plano, com as gravações do BIC que têm posição */
  async _trjNoMapa(qual) {
    const m = this._m(), L = window.L, j = this._tj, d = this._d; if (!m || !L || !j || !d) return;
    if (this._fonte !== d.id) await this.mostrar(d.id);
    this._tirarTrajeto();
    const g = this._trj = L.featureGroup().addTo(m), vs = qual == null ? j.visitas : [j.visitas[qual]];
    const hora = t => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
    vs.forEach(v => {
      const n = v.linha.length, passo = Math.ceil(n / 400);          // em visita muito longa, desenha um ponto a cada tantos (a linha passa por todos)
      if (n > 1) L.polyline(v.linha.map(p => [p[1], p[0]]), { color: '#d6336c', weight: 3, opacity: 0.9, className: 'rec-trj-linha', interactive: false }).addTo(g);
      v.linha.forEach((p, i) => {
        const pri = i === 0, ult = i === n - 1; if (!pri && !ult && i % passo) return;
        L.circleMarker([p[1], p[0]], { radius: pri || ult ? 6 : 3, color: '#fff', weight: pri || ult ? 2 : 1, fillColor: pri ? '#2b8a3e' : ult ? '#c92a2a' : '#d6336c', fillOpacity: 1, className: 'rec-trj-ponto' })
          .bindTooltip((pri ? 'Início · ' : ult ? 'Fim · ' : '') + 'Lote ' + v.lote_id + ' · ' + hora(p[2]) + (p[3] != null ? ' · precisão ' + Math.round(p[3]) + ' m' : '') + ' · ' + v.por_email).addTo(g);
      });
    });
    const envios = qual == null ? j.envios : j.envios.filter(e => e.lote_id === vs[0].lote_id && String(e.por_email || '').toLowerCase() === vs[0].por_email);
    envios.forEach(e => L.circleMarker([e.lat, e.lon], { radius: 7, color: '#000', weight: 2, fillColor: '#ffd43b', fillOpacity: 1, className: 'rec-trj-bic' })
      .bindTooltip('BIC gravado · Lote ' + e.lote_id + (e.entidade === 'edificacao' ? ' · edificação ' + e.feicao_id : '') + ' · ' + hora(e.em) + ' · ' + e.campos + (e.campos === 1 ? ' campo' : ' campos') + ' · ' + (e.por_email || '')).addTo(g));
    const leg = document.querySelector('.rec-legenda #rec-ocultar');
    if (leg) leg.insertAdjacentHTML('beforebegin', '<span id="rec-leg-trj"><i class="rec-cor" style="background:#d6336c"></i>Trajeto do aparelho<br><i class="rec-cor" style="background:#2b8a3e"></i>Início da visita<br>' +
      '<i class="rec-cor" style="background:#c92a2a"></i>Fim da visita<br><i class="rec-cor" style="background:#ffd43b"></i>BIC gravado<br></span>');
    if (g.getLayers().length) m.fitBounds(g.getBounds().pad(0.3), { maxZoom: 20 });
    this._ocultar(true); this._voltarBotao('Voltar ao plano');
    this._C()._status(vs.length + (vs.length === 1 ? ' visita' : ' visitas') + ' e ' + envios.length + (envios.length === 1 ? ' gravação' : ' gravações') + ' do BIC no mapa.');
  },

  _estilo(etapa) { const c = this._etapa(etapa).cor; return { color: c, weight: 2, fillColor: c, fillOpacity: 0.55 }; },
  async mostrar(fonte, destaque) {
    const m = this._m(); if (!m || !window.L) return;
    this._esconder(); this._fonte = fonte;
    const L = window.L, self = this;
    this._camada = L.geoJSON(null, { style: f => this._estilo(f.properties.etapa),
      onEachFeature: (f, l) => {
        l.on('click', e => { if (self._onClique) return; L.DomEvent.stopPropagation(e); self._popup(f, l); });
        l.bindTooltip('Lote ' + f.properties.lote_id + ' · ' + this._etapa(f.properties.etapa).nome + (f.properties.plano ? ' · ' + f.properties.plano : ''), { sticky: true });
      } }).addTo(m);
    this._legenda = L.control({ position: 'bottomright' });
    this._legenda.onAdd = () => { const div = L.DomUtil.create('div', 'rec-legenda'); div.innerHTML = '<b>Recadastramento</b><br>' + this._cfg.etapas.map(e => '<i class="rec-cor" style="background:' + e.cor + '"></i>' + this.esc(e.nome)).join('<br>') +
      '<br><button class="cdt-b" id="rec-ocultar" style="margin-top:4px">Ocultar</button>'; L.DomEvent.disableClickPropagation(div); div.querySelector('#rec-ocultar').onclick = () => this._esconder(); return div; };
    this._legenda.addTo(m);
    await this._atualizarCamada(true);
    if (destaque != null) { const l = this._camada.getLayers().find(x => x.feature.properties.lote_id === destaque); if (l) { m.fitBounds(l.getBounds(), { maxZoom: 19 }); l.setStyle({ weight: 4, color: '#000' }); } }
    if (fonte === 'todos') { this._onMove = () => this._atualizarCamada(); m.on('moveend', this._onMove); }
  },
  async _atualizarCamada(enquadrar) {
    const m = this._m(); if (!this._camada || !m) return;
    try {
      let g;
      if (this._fonte === 'todos') { const b = m.getBounds(); g = await this._req('GET', '/camada?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(6)).join(',')); }
      else g = await this._req('GET', '/plano/' + this._fonte + '/geojson');
      this._camada.clearLayers(); this._camada.addData(g);
      if (enquadrar && this._fonte !== 'todos' && this._camada.getLayers().length) m.fitBounds(this._camada.getBounds(), { maxZoom: 18 });
      this._C()._status(g.features.length + ' lote(s) do recadastramento no mapa' + (g.truncado ? ' (limite atingido: aproxime o mapa)' : '') + '.');
    } catch (e) { this._C()._status('Recadastramento: ' + e.message, true); }
  },
  _pintarLote(lid, etapa) { if (!this._camada) return; this._camada.getLayers().forEach(l => { if (l.feature.properties.lote_id === lid) { l.feature.properties.etapa = etapa; l.setStyle(this._estilo(etapa)); } }); },
  _esconder() {
    const m = this._m(); if (this._onMove && m) m.off('moveend', this._onMove); this._onMove = null;
    this._tirarTrajeto();
    if (this._camada && m) m.removeLayer(this._camada); if (this._legenda && m) m.removeControl(this._legenda); this._camada = null; this._legenda = null; this._fonte = null;
  },
  /** popup do lote na camada: a etapa grava ao mudar (recadastrador ou administrador, plano aberto) */
  _popup(f, l) {
    const p = f.properties, pid = p.plano_id || this._fonte, E = x => this.esc(x), pode = this._fonte !== 'todos' ? !!(this._d && this._d.pode_marcar) : true;
    const div = document.createElement('div'); div.style.minWidth = '200px';
    div.innerHTML = '<b>Lote ' + p.lote_id + '</b>' + (p.inscricao ? '<br>Inscrição ' + E(p.inscricao) : '') + (p.plano ? '<br>Plano: ' + E(p.plano) : '') + '<br>' +
      (pode ? '<label>Etapa <select data-k="etapa">' + this._cfg.etapas.map(e => '<option value="' + e.id + '"' + (e.id === p.etapa ? ' selected' : '') + '>' + E(e.nome) + '</option>').join('') + '</select></label><div data-k="est" style="font-size:11px;min-height:14px"></div>'
        : 'Etapa: ' + E(this._etapa(p.etapa).nome)) + '<button class="cdt-b" data-k="ficha" style="margin-top:4px">Ficha do lote</button>';
    if (pode) div.querySelector('select').onchange = async ev => {
      const est = div.querySelector('[data-k="est"]'); est.textContent = 'Salvando…';
      try { await this._req('PUT', '/plano/' + pid + '/lote/' + p.lote_id, { etapa: ev.target.value }); this._pintarLote(p.lote_id, ev.target.value); est.textContent = 'Salvo às ' + new Date().toLocaleTimeString('pt-BR'); est.style.color = '#1f6f43';
        if (this._d && this._d.id === pid) { const x = this._d.lotes.find(y => y.lote_id === p.lote_id); if (x) x.etapa = ev.target.value; } }
      catch (e) { est.textContent = 'Não foi salvo: ' + e.message; est.style.color = '#b23b00'; }
    };
    div.querySelector('[data-k="ficha"]').onclick = () => this._C().abrirLote(p.lote_id);
    l.bindPopup(div).openPopup();
  },
  /** botão flutuante para voltar à janela depois de olhar o mapa */
  _voltarBotao(texto) {
    let b = document.getElementById('rec-volta'); if (b) b.remove();
    b = document.createElement('div'); b.id = 'rec-volta'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<button class="cdt-b cdt-pri">' + this.esc(texto) + '</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    b.querySelector('button').onclick = () => { b.remove(); this._ocultar(false); if (this._d && document.getElementById('rec-pf')) this._plano(this._d.id); };
  },

  /* ── incluir lotes pelo clique (administrador) ─────────────────────────── */
  _fimClique() {
    const C = this._C(), m = this._m(); if (this._onClique && m) m.off('click', this._onClique); this._onClique = null;
    if (C) C._captura = null; if (m) m.getContainer().style.cursor = ''; const b = document.getElementById('rec-barra'); if (b) b.remove();
  },
  _incluirPeloClique(id) {
    const C = this._C(), m = this._m(); this._fimClique(); this.mostrar(id); this._ocultar(true);
    const vb = document.getElementById('rec-volta'); if (vb) vb.remove();
    C._captura = true; m.getContainer().style.cursor = 'crosshair';
    const b = document.createElement('div'); b.id = 'rec-barra'; b.className = 'cdt-res'; b.style.cssText = 'position:absolute;top:10px;left:60px;z-index:1200;padding:6px 10px';
    b.innerHTML = '<b>Clique nos lotes para incluir no plano.</b> <span id="rec-bmsg" style="font-size:12px"></span> <button class="cdt-b cdt-pri" id="rec-bfim">Concluir</button>';
    (document.querySelector('#p-mapa .map-wrap') || document.body).appendChild(b);
    this._onClique = async e => {
      const msg = document.getElementById('rec-bmsg'); if (msg) msg.textContent = 'Incluindo…';
      try { const r = await this._req('POST', '/plano/' + id + '/lotes', { ponto: [e.latlng.lng, e.latlng.lat] });
        if (msg) msg.textContent = r.incluidos ? 'Lote ' + r.lote_ids[0] + ' incluído.' : 'O lote ' + r.lote_ids[0] + ' já está no plano.'; await this._atualizarCamada(); }
      catch (x) { if (msg) msg.textContent = x.message.charAt(0).toUpperCase() + x.message.slice(1) + '.'; }
    };
    m.on('click', this._onClique);
    b.querySelector('#rec-bfim').onclick = () => { this._fimClique(); this._ocultar(false); this._plano(id); };
  },
};

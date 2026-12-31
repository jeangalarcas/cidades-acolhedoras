/**
 * SGA — Carga em massa do boletim cadastral (BIC) e das pessoas por planilha (public/src/services/cargaBoletim.js)
 *
 * Para o administrador e o técnico responsável indicado para o município (a mesma regra dos dados pessoais).
 * 0. Opcional: arquivo .json com a definição dos campos do boletim; cria só os que faltam (pede a permissão de configuração).
 * 1. Arquivo CSV ou XLSX, uma linha por lote; a primeira linha traz os nomes das colunas.
 * 2. Coluna da chave do lote (inscrição, código ou id) e destino de cada coluna: um campo do boletim, um dado da pessoa, ou nada.
 *    Colunas com o mesmo nome da chave de um campo do boletim (ou "pessoa_nome", "pessoa_cpf_cnpj"…) já vêm escolhidas.
 * 3. Conferir (não grava) e 4. Gravar, em partes de 500 linhas, com motivo. Só o que vem preenchido é gravado; nada é apagado.
 * 5. Histórico das cargas, com desfazer.
 * A leitura do arquivo usa o leitor da mesclagem (MesclagemCadastro). Rotas: /api/cadastro/:ibge/carga-boletim/*.
 */
const CargaBoletim = {
  PARTE: 500,
  PESSOA: { nome: 'Nome', cpf_cnpj: 'CPF ou CNPJ', tipo: 'Tipo (F ou J)', papel: 'Papel no lote', percentual: 'Percentual', email: 'E-mail', telefone: 'Telefone', endereco: 'Endereço', observacao: 'Observação' },
  CHAVES: { inscricao: 'Inscrição', cod_lote: 'Código do lote', id: 'Número do lote no SGA (id)' },
  _s: null,
  _C() { return window.CadastroMapa; },
  _M() { return window.MesclagemCadastro; },
  esc(x) { return this._C().esc(x); },
  _n(v) { return this._C().num(v, 0); },
  _msg(t, erro) { const m = document.getElementById('cbl-msg'); if (m) { m.textContent = t || ''; m.className = 'imc-msg' + (erro ? ' erro' : ''); } },
  async _api(metodo, acao, corpo) {
    const C = this._C();
    const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/' + acao, { method: metodo, headers: Object.assign(corpo ? { 'Content-Type': 'application/json' } : {}, C._cab()), body: corpo ? JSON.stringify(corpo) : undefined });
    let o = null; try { o = await r.json(); } catch (_) { /* sem corpo */ }
    if (!r.ok) throw new Error((o && o.erro) || ('o servidor respondeu ' + r.status));
    return o;
  },

  async abrir() {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar o cadastro.', true);
    let eu; try { eu = await this._api('GET', 'permissoes/eu'); } catch (e) { return C._status('Não foi possível conferir o seu acesso agora.', true); }
    if (!eu || !eu.pessoais) return C._status('A carga do boletim e das pessoas é restrita ao administrador e aos técnicos responsáveis indicados para este município.', true);
    this._s = { admin: !!eu.admin };
    let d = document.getElementById('cbl-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'cbl-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    const st = document.createElement('style'); st.textContent = C.escopo('#cbl-modal', ['.imc-passo{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.imc-passo h4{margin:0 0 6px;font-size:13.5px}',
      'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}',
      'select,input[type=text]{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit;max-width:100%}', '.imc-msg{font-size:12.5px;min-height:16px;color:#1f6f43;margin:4px 0}', '.imc-msg.erro{color:#b23b00}',
      '.imc-barra{height:8px;background:#e3e7e5;border-radius:4px;overflow:hidden;margin:6px 0}', '.imc-barra i{display:block;height:100%;background:#257de0;width:0}', '.imc-n{font-variant-numeric:tabular-nums}', '.imc-cinza{color:#667}',
      '.cbl-tab{max-height:240px;overflow:auto}']);
    d.appendChild(st);
    const j = document.createElement('div'); j.className = 'cdt-jan'; d.appendChild(j);
    j.innerHTML = '<div class="cdt-barra"><b>Carga do boletim e das pessoas</b><span style="flex:1"></span><button class="cdt-b" id="cbl-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="cdt-nota">Grava em massa, a partir de uma planilha com uma linha por lote, valores do boletim cadastral (BIC) e pessoas ligadas ao lote (proprietários e outros). O lote é achado por uma chave (inscrição, código ou id). ' +
      'Só o que vem preenchido é gravado: nada é apagado e a geometria não muda. Pessoas e campos sensíveis seguem restritos ao administrador e aos técnicos responsáveis, com registro de acesso.</div>' +
      '<div class="imc-passo"><h4>Campos do boletim</h4><div id="cbl-campos" class="imc-cinza">Lendo os campos…</div>' +
      '<div style="margin-top:6px">Definição de campos (.json), opcional: <input type="file" id="cbl-def" accept=".json,application/json"> <span class="imc-cinza">cria só os campos que faltam; os que existem não mudam</span></div><div id="cbl-def-info"></div></div>' +
      '<div class="imc-passo"><h4>1. Arquivo</h4><input type="file" id="cbl-arq" accept=".csv,.txt,.xlsx"> <span class="imc-cinza">CSV ou XLSX; uma linha por lote; a primeira linha traz os nomes das colunas</span>' +
      '<div style="margin-top:6px"><label>Encoding do CSV <select id="cbl-enc"><option value="utf-8">UTF-8</option><option value="windows-1252">Latin-1 (Windows-1252)</option></select></label> ' +
      '<label>Separador <select id="cbl-sep"><option value="auto">Automático</option><option value=";">Ponto e vírgula (;)</option><option value=",">Vírgula (,)</option><option value="\t">Tabulação</option><option value="|">Barra vertical (|)</option></select></label></div>' +
      '<div id="cbl-info"></div></div><div id="cbl-resto"></div><div class="imc-msg" id="cbl-msg"></div>' +
      '<div class="imc-passo"><h4>Cargas já feitas</h4><div id="cbl-hist" class="imc-cinza">Lendo…</div></div></div>';
    j.querySelector('#cbl-fechar').onclick = () => this.fechar();
    const reler = () => { if (this._s && this._s.file) this._ler(this._s.file); };
    j.querySelector('#cbl-arq').onchange = e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) this._ler(f); };   // o mesmo arquivo, corrigido, pode ser escolhido de novo
    j.querySelector('#cbl-enc').onchange = reler; j.querySelector('#cbl-sep').onchange = reler;
    j.querySelector('#cbl-def').onchange = e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) this._definicao(f); };   // limpa a escolha: o mesmo arquivo pode ser enviado de novo
    await this._campos(); this._historico();
  },
  fechar() { const d = document.getElementById('cbl-modal'); if (d) d.remove(); if (this._s) this._s.parar = true; },

  /* ── campos do boletim ───────────────────────────────────────────────── */
  async _campos() {
    const el = document.getElementById('cbl-campos');
    try {
      const o = await this._api('GET', 'bic/campos/lote'); this._s.campos = (o.campos || []).filter(c => c.ativo !== false);
      const sens = this._s.campos.filter(c => c.sensivel).length;
      if (el) el.innerHTML = this._s.campos.length ? ('O boletim do lote tem <b id="cbl-ncampos">' + this._n(this._s.campos.length) + '</b> campos ativos' + (sens ? ' (' + this._n(sens) + ' sensíveis)' : '') + '.')
        : 'O boletim do lote ainda não tem campos. Envie abaixo a definição de campos ou configure o boletim antes de carregar valores; pessoas podem ser carregadas mesmo assim.';
    } catch (e) { this._s.campos = []; if (el) el.textContent = 'Não foi possível ler os campos do boletim: ' + e.message; }
  },
  async _definicao(file) {
    const info = document.getElementById('cbl-def-info'), E = x => this.esc(x);
    try {
      const j = JSON.parse(await file.text()), lista = Array.isArray(j) ? j : (j && j.campos);
      if (!Array.isArray(lista) || !lista.length) throw new Error('o arquivo precisa trazer a lista "campos"');
      const tem = new Set((this._s.campos || []).map(c => c.chave)), faltam = lista.filter(c => c && !tem.has(c.chave));
      info.innerHTML = '<div style="margin-top:6px">O arquivo define <b>' + this._n(lista.length) + '</b> campos; <b id="cbl-def-faltam">' + this._n(faltam.length) + '</b> ainda não existem no boletim' + (faltam.filter(c => c.sensivel).length ? ' (' + this._n(faltam.filter(c => c.sensivel).length) + ' marcados como sensíveis)' : '') + '. ' +
        (faltam.length ? '<button class="cdt-b pri" id="cbl-def-criar">Criar os campos que faltam</button>' : '') + '</div>' +
        (faltam.length ? '<div class="cbl-tab" style="margin-top:6px"><table><thead><tr><th>Campo</th><th>Grupo</th><th>Tipo</th><th>Sensível</th></tr></thead><tbody>' +
          faltam.slice(0, 300).map(c => '<tr><td>' + E(c.rotulo) + '</td><td>' + E(c.grupo || 'Geral') + '</td><td>' + E(c.tipo) + (c.tipo === 'lista' ? ' (' + (c.opcoes || []).length + ' opções)' : '') + '</td><td>' + (c.sensivel ? 'sim' : '') + '</td></tr>').join('') + '</tbody></table></div>' : '');
      const b = info.querySelector('#cbl-def-criar');
      if (b) b.onclick = async () => {
        b.disabled = true;
        try {
          const r = await this._api('POST', 'carga-boletim/campos', { campos: lista });
          info.innerHTML = '<div class="cdt-nota" id="cbl-def-ok" style="margin-top:6px">Criados ' + this._n(r.criados.length) + ' campos; ' + this._n(r.ja_existiam.length) + ' já existiam e não foram mudados. O boletim do lote ficou com ' + this._n(r.total) + ' campos.</div>';
          await this._campos(); if (this._s.cab) this._passo2();
        } catch (e) { b.disabled = false; this._msg('Não foi possível criar os campos: ' + e.message, true); }
      };
    } catch (e) { info.innerHTML = '<div class="cdt-aviso" style="margin-top:6px">Arquivo de definição inválido: ' + E(e.message) + '</div>'; }
  },

  /* ── leitura do arquivo ──────────────────────────────────────────────── */
  async _ler(file) {
    const M = this._M(), E = x => this.esc(x), info = document.getElementById('cbl-info');
    document.getElementById('cbl-resto').innerHTML = ''; this._msg('Lendo o arquivo…');
    try {
      let linhas;
      if (/\.xlsx$/i.test(file.name)) { const x = await M._xlsx(await file.arrayBuffer()); let f = null; for (const ff of x.folhas) { const l = await x.lerFolha(ff); if (!f || l.length >= 2) { f = ff; linhas = l; } if (l.length >= 2) break; } }
      else {
        const enc = document.getElementById('cbl-enc').value, txt = new TextDecoder(enc).decode(await file.arrayBuffer()).replace(/^\ufeff/, '');
        const sel = document.getElementById('cbl-sep').value; linhas = M._csv(txt, sel === 'auto' ? M._sep(txt) : sel);
      }
      linhas = (linhas || []).filter(l => l && l.some(v => v != null && String(v).trim() !== ''));
      if (linhas.length < 2) throw new Error('o arquivo precisa da linha de nomes das colunas e de pelo menos uma linha de dados');
      const cab = linhas[0].map((c, i) => String(c == null ? '' : c).trim() || ('coluna ' + (i + 1))), dados = linhas.slice(1);
      Object.assign(this._s, { file, arquivo: file.name, cab, dados, conferido: null });
      info.innerHTML = '<table style="margin-top:6px"><tr><th>Arquivo</th><td>' + E(file.name) + '</td></tr><tr><th>Linhas de dados</th><td class="imc-n" id="cbl-nlinhas">' + this._n(dados.length) + '</td></tr><tr><th>Colunas</th><td class="imc-n">' + this._n(cab.length) + '</td></tr></table>';
      this._msg(''); this._passo2();
    } catch (e) { info.innerHTML = ''; this._msg('Não foi possível ler o arquivo: ' + e.message, true); }
  },

  /* ── chave e destino de cada coluna ──────────────────────────────────── */
  _sugestao(nome) {
    const k = this._M()._chave(nome), campos = this._s.campos || [];
    const c = campos.find(x => this._M()._chave(x.chave) === k) || campos.find(x => this._M()._chave(x.rotulo) === k);
    if (c) return 'bic:' + c.chave;
    const p = /^pessoa(\d)?(.+)$/.exec(k);
    if (p) { const campo = Object.keys(this.PESSOA).find(x => this._M()._chave(x) === p[2]); if (campo) return 'pes:' + (p[1] || '1') + ':' + campo; }
    return '';
  },
  _passo2() {
    const s = this._s, E = x => this.esc(x), el = document.getElementById('cbl-resto');
    const iChave = Math.max(0, s.cab.findIndex(c => /^(inscricao|inscricaoimobiliaria|insct|chave)$/.test(this._M()._chave(c))));
    const grupos = {}; (s.campos || []).forEach(c => { (grupos[c.grupo || 'Geral'] = grupos[c.grupo || 'Geral'] || []).push(c); });
    const opBic = Object.keys(grupos).map(g => '<optgroup label="Boletim: ' + E(g) + '">' + grupos[g].map(c => '<option value="bic:' + E(c.chave) + '">' + E(c.rotulo) + (c.sensivel ? ' (sensível)' : '') + '</option>').join('') + '</optgroup>').join('');
    const opPes = [1, 2, 3].map(n => '<optgroup label="Pessoa ' + n + '">' + Object.keys(this.PESSOA).map(k => '<option value="pes:' + n + ':' + k + '">Pessoa ' + n + ': ' + E(this.PESSOA[k]) + '</option>').join('') + '</optgroup>').join('');
    el.innerHTML = '<div class="imc-passo"><h4>2. Chave do lote e destino das colunas</h4>' +
      '<label>Coluna da chave <select id="cbl-col">' + s.cab.map((c, i) => '<option value="' + i + '"' + (i === iChave ? ' selected' : '') + '>' + E(c) + '</option>').join('') + '</select></label> ' +
      '<label>casa com <select id="cbl-chave">' + Object.keys(this.CHAVES).map(k => '<option value="' + k + '">' + E(this.CHAVES[k]) + '</option>').join('') + '</select></label> ' +
      '<label title="Compara só letras e números: 01.02.003 casa com 0102003"><input type="checkbox" id="cbl-alnum" checked> ignorar pontuação</label> ' +
      '<label title="0012 casa com 12"><input type="checkbox" id="cbl-zeros"> ignorar zeros à esquerda</label>' +
      '<div style="margin:6px 0"><label title="Sem isto, a pessoa cujo CPF ou CNPJ não confere é recusada"><input type="checkbox" id="cbl-semdoc"> incluir sem documento a pessoa cujo CPF ou CNPJ não confere (o que veio fica na observação)</label></div>' +
      '<div class="cbl-tab"><table><thead><tr><th>Coluna do arquivo</th><th>Exemplo</th><th>Destino</th></tr></thead><tbody>' +
      s.cab.map((c, i) => '<tr><td>' + E(c) + '</td><td class="imc-cinza">' + E(String((s.dados.find(l => l[i] != null && String(l[i]).trim() !== '') || [])[i] == null ? '' : (s.dados.find(l => l[i] != null && String(l[i]).trim() !== '') || [])[i]).slice(0, 40)) +
        '</td><td><select class="cbl-dest" data-i="' + i + '"><option value="">não usar</option>' + opBic + opPes + '</select></td></tr>').join('') + '</tbody></table></div>' +
      '<div style="margin-top:8px"><span id="cbl-usadas" class="imc-cinza"></span> <button class="cdt-b pri" id="cbl-conferir">3. Conferir</button></div><div class="imc-barra" id="cbl-b1" style="display:none"><i></i></div><div id="cbl-conf"></div></div>';
    const conta = () => { const n = [...el.querySelectorAll('.cbl-dest')].filter(x => x.value).length; el.querySelector('#cbl-usadas').textContent = this._n(n) + ' colunas com destino.'; s.conferido = null; el.querySelector('#cbl-conf').innerHTML = ''; };
    // sugestão de destino: primeiro a coluna com o nome exato da chave de um campo; depois os nomes parecidos, sem repetir destino
    // (habite_se e habitese são campos diferentes e parecem o mesmo nome sem a pontuação)
    const usados = new Set(), sug = s.cab.map(c => { const k = String(c).trim().toLowerCase(), f = (s.campos || []).find(x => x.chave === k); if (!f) return ''; usados.add('bic:' + f.chave); return 'bic:' + f.chave; });
    s.cab.forEach((c, i) => { if (sug[i]) return; const v = this._sugestao(c); if (v && !usados.has(v)) { usados.add(v); sug[i] = v; } });
    el.querySelectorAll('.cbl-dest').forEach(sel => { const v = sug[+sel.dataset.i]; if (v && [...sel.options].some(o => o.value === v)) sel.value = v; sel.onchange = conta; });
    ['cbl-col', 'cbl-chave', 'cbl-alnum', 'cbl-zeros', 'cbl-semdoc'].forEach(id => { el.querySelector('#' + id).onchange = conta; });
    el.querySelector('#cbl-conferir').onclick = () => this.conferir();
    conta();
  },
  /** linhas do arquivo no formato da API, só com o que está preenchido */
  _linhas() {
    const s = this._s, el = document.getElementById('cbl-resto'), col = +el.querySelector('#cbl-col').value;
    const dest = [...el.querySelectorAll('.cbl-dest')].map(x => ({ i: +x.dataset.i, v: x.value })).filter(x => x.v && x.i !== col);
    const rep = dest.map(d => d.v).filter((v, i, a) => a.indexOf(v) !== i);
    if (rep.length) { const o = el.querySelector('.cbl-dest option[value="' + rep[0] + '"]'); throw new Error('duas colunas apontam para o mesmo destino (' + (o ? o.textContent : rep[0]) + '): escolha uma só para cada campo'); }
    if (!dest.length) throw new Error('escolha o destino de pelo menos uma coluna');
    const cheio = v => v != null && String(v).trim() !== '';
    return s.dados.map((l, k) => {
      const o = { n: k + 2, chave: l[col] == null ? '' : String(l[col]), bic: {}, pessoas: [] }, ps = {};
      for (const d of dest) {
        if (!cheio(l[d.i])) continue;
        if (d.v.startsWith('bic:')) o.bic[d.v.slice(4)] = String(l[d.i]);
        else { const [, n, campo] = d.v.split(':'); (ps[n] = ps[n] || {})[campo] = String(l[d.i]); }
      }
      o.pessoas = Object.keys(ps).sort().map(n => ps[n]);
      return o;
    });
  },
  _pedido(linhas, extra) {
    const el = document.getElementById('cbl-resto');
    return Object.assign({ chave_banco: el.querySelector('#cbl-chave').value, mascara: { alnum: el.querySelector('#cbl-alnum').checked, zeros: el.querySelector('#cbl-zeros').checked }, sem_documento: el.querySelector('#cbl-semdoc').checked, linhas }, extra);
  },
  _barra(id, frac) { const b = document.getElementById(id); if (!b) return; b.style.display = ''; b.firstChild.style.width = Math.round(Math.min(1, frac) * 100) + '%'; },
  _soma(t, o) { ['linhas', 'pares', 'sem_par', 'ambiguas', 'repetidas', 'bic_mudam', 'bic_iguais', 'pessoas_novas', 'pessoas_existentes', 'vinculos_novos', 'vinculos_existentes'].forEach(k => { t[k] = (t[k] || 0) + (o[k] || 0); }); t.problemas.push(...(o.lista_problemas || [])); t.cortados += o.problemas_cortados || 0; },

  /* ── conferir ────────────────────────────────────────────────────────── */
  async conferir() {
    const s = this._s, E = x => this.esc(x), conf = document.getElementById('cbl-conf'), b = document.getElementById('cbl-conferir');
    let linhas; try { linhas = this._linhas(); } catch (e) { return this._msg(e.message, true); }
    b.disabled = true; s.parar = false; conf.innerHTML = ''; this._msg('Conferindo… nada é gravado nesta etapa.');
    const t = { problemas: [], cortados: 0 };
    try {
      for (let i = 0; i < linhas.length && !s.parar; i += this.PARTE) { this._soma(t, await this._api('POST', 'carga-boletim/conferir', this._pedido(linhas.slice(i, i + this.PARTE)))); this._barra('cbl-b1', (i + this.PARTE) / linhas.length); }
      if (s.parar) return;
      s.conferido = t; s.linhas = linhas;
      // a mesma pessoa nova pode aparecer em mais de uma parte do arquivo: o total exato sai na gravação
      conf.innerHTML = '<table id="cbl-resumo" style="margin-top:6px"><tr><th>Linhas do arquivo</th><td class="imc-n">' + this._n(t.linhas) + '</td></tr><tr><th>Linhas que casam com um lote</th><td class="imc-n" id="cbl-pares">' + this._n(t.pares) + '</td></tr>' +
        '<tr><th>Sem lote com essa chave</th><td class="imc-n">' + this._n(t.sem_par) + '</td></tr><tr><th>Chave em mais de um lote</th><td class="imc-n">' + this._n(t.ambiguas) + '</td></tr><tr><th>Chave repetida no arquivo</th><td class="imc-n">' + this._n(t.repetidas) + '</td></tr>' +
        '<tr><th>Boletins que mudam</th><td class="imc-n" id="cbl-mudam">' + this._n(t.bic_mudam) + '</td></tr><tr><th>Boletins já iguais</th><td class="imc-n">' + this._n(t.bic_iguais) + '</td></tr>' +
        '<tr><th>Vínculos de pessoa a criar</th><td class="imc-n" id="cbl-vinc">' + this._n(t.vinculos_novos) + '</td></tr><tr><th>Vínculos que já existem</th><td class="imc-n">' + this._n(t.vinculos_existentes) + '</td></tr>' +
        '<tr><th>Avisos e recusas</th><td class="imc-n" id="cbl-nprob">' + this._n(t.problemas.length + t.cortados) + '</td></tr></table>' + this._tabelaProblemas(t) +
        (t.bic_mudam + t.vinculos_novos > 0 ? '<div style="margin-top:8px"><label>Motivo da carga <input type="text" id="cbl-motivo" size="50" maxlength="240" placeholder="ex.: carga inicial do boletim, base de 06/2024"></label> <button class="cdt-b pri" id="cbl-gravar">4. Gravar</button></div><div class="imc-barra" id="cbl-b2" style="display:none"><i></i></div><div id="cbl-fim"></div>'
          : '<div class="cdt-nota" style="margin-top:6px">Nada a gravar: nenhum boletim muda e nenhum vínculo novo.</div>');
      const g = conf.querySelector('#cbl-gravar'); if (g) g.onclick = () => this.gravar();
      const x = conf.querySelector('#cbl-csv'); if (x) x.onclick = () => this._csvProblemas(t);
      this._msg('Conferência pronta. Nada foi gravado.');
    } catch (e) { this._msg('A conferência parou: ' + e.message, true); } finally { b.disabled = false; }
  },
  _tabelaProblemas(t) {
    const E = x => this.esc(x); if (!t.problemas.length) return '';
    const porMotivo = {}; t.problemas.forEach(p => { const m = p.motivo.replace(/“[^”]*”/, '“…”'); porMotivo[m] = (porMotivo[m] || 0) + 1; });
    return '<div class="cbl-tab" style="margin-top:6px"><table><thead><tr><th>Aviso ou recusa</th><th>Linhas</th></tr></thead><tbody>' + Object.keys(porMotivo).sort((a, b) => porMotivo[b] - porMotivo[a]).slice(0, 40).map(m => '<tr><td>' + E(m) + '</td><td class="imc-n">' + this._n(porMotivo[m]) + '</td></tr>').join('') +
      '</tbody></table></div><div style="margin-top:4px"><button class="cdt-b" id="cbl-csv">⬇ Baixar a lista (CSV): linha, chave, parte e motivo</button> <span class="imc-cinza">a lista não traz nome nem documento</span></div>';
  },
  _csvProblemas(t) { this._M()._baixar([['linha', 'chave', 'parte', 'motivo']].concat(t.problemas.map(p => [p.n, p.chave, p.parte, p.motivo])), 'carga-boletim-avisos.csv'); },

  /* ── gravar ──────────────────────────────────────────────────────────── */
  async gravar() {
    const s = this._s, fim = document.getElementById('cbl-fim'), b = document.getElementById('cbl-gravar'), motivo = (document.getElementById('cbl-motivo').value || '').trim();
    if (motivo.length < 5) return this._msg('Informe o motivo da carga (pelo menos 5 caracteres).', true);
    if (!s.conferido || !s.linhas) return this._msg('Confira o arquivo antes de gravar.', true);
    if (!confirm('Gravar a carga?\n\n' + this._n(s.conferido.bic_mudam) + ' boletins mudam e ' + this._n(s.conferido.vinculos_novos) + ' vínculos de pessoa serão criados.\nA carga fica no histórico e pode ser desfeita.')) return;
    b.disabled = true; s.parar = false; this._msg('Gravando…');
    const carga = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
    const t = { problemas: [], cortados: 0 }, g = { boletins: 0, pessoas: 0, vinculos: 0 }; let feitas = 0;
    try {
      for (let i = 0; i < s.linhas.length && !s.parar; i += this.PARTE) {
        const o = await this._api('POST', 'carga-boletim/gravar', this._pedido(s.linhas.slice(i, i + this.PARTE), { carga, motivo }));
        this._soma(t, o); Object.keys(g).forEach(k => { g[k] += o.gravados[k]; }); feitas = Math.min(s.linhas.length, i + this.PARTE); this._barra('cbl-b2', feitas / s.linhas.length);
      }
      fim.innerHTML = '<div class="cdt-nota" id="cbl-ok" style="margin-top:6px">Carga gravada: <b>' + this._n(g.boletins) + '</b> boletins, <b>' + this._n(g.pessoas) + '</b> pessoas novas e <b>' + this._n(g.vinculos) + '</b> vínculos, em ' + this._n(feitas) + ' linhas.' +
        (t.problemas.length ? ' ' + this._n(t.problemas.length + t.cortados) + ' avisos e recusas.' : '') + '</div>';
      s.conferido = null; this._msg('Carga gravada.'); this._historico();
    } catch (e) {
      fim.innerHTML = '<div class="cdt-aviso" style="margin-top:6px">A gravação parou na linha ' + this._n(feitas + 1) + ' do arquivo: ' + this.esc(e.message) + '. O que já entrou (' + this._n(g.boletins) + ' boletins, ' + this._n(g.vinculos) + ' vínculos) está no histórico e pode ser desfeito; repetir a carga não duplica nada.</div>';
      this._msg('A gravação parou.', true); b.disabled = false; this._historico();
    }
  },

  /* ── histórico e desfazer ────────────────────────────────────────────── */
  async _historico() {
    const el = document.getElementById('cbl-hist'), E = x => this.esc(x); if (!el) return;
    try {
      const o = await this._api('GET', 'carga-boletim/historico'), data = v => (v ? new Date(v).toLocaleString('pt-BR') : '');
      el.className = ''; el.innerHTML = o.cargas.length ? '<div class="cbl-tab"><table><thead><tr><th>Quando</th><th>Quem</th><th>Motivo</th><th>Boletins</th><th>Pessoas</th><th>Vínculos</th><th></th></tr></thead><tbody>' + o.cargas.map(c =>
        '<tr><td>' + E(data(c.criado_em)) + '</td><td>' + E(c.usuario_email || '') + '</td><td>' + E(c.motivo) + '</td><td class="imc-n">' + this._n(c.boletins) + '</td><td class="imc-n">' + this._n(c.pessoas) + '</td><td class="imc-n">' + this._n(c.vinculos) + '</td><td>' +
        (c.desfeita_em ? '<span class="imc-cinza">desfeita em ' + E(data(c.desfeita_em)) + ': ' + E(c.desfeita_motivo || '') + '</span>' : '<button class="cdt-b cbl-desf" data-id="' + E(c.id) + '">Desfazer</button>') + '</td></tr>').join('') + '</tbody></table></div>'
        : '<span class="imc-cinza">Nenhuma carga feita neste município.</span>';
      el.querySelectorAll('.cbl-desf').forEach(b => { b.onclick = () => this.desfazer(b.dataset.id); });
    } catch (e) { el.textContent = 'Não foi possível ler o histórico: ' + e.message; }
  },
  async desfazer(id) {
    const motivo = (prompt('Desfazer esta carga?\n\nO boletim de cada lote volta ao que era, menos os que foram alterados depois da carga. Os vínculos criados são encerrados e as pessoas criadas pela carga, sem outro vínculo, são excluídas.\n\nMotivo (pelo menos 5 caracteres):') || '').trim();
    if (!motivo) return; if (motivo.length < 5) return this._msg('Informe o motivo para desfazer (pelo menos 5 caracteres).', true);
    try {
      const r = await this._api('POST', 'carga-boletim/desfazer', { carga: id, motivo });
      this._msg('Carga desfeita: ' + this._n(r.boletins_voltaram) + ' boletins voltaram, ' + this._n(r.boletins_mantidos) + ' foram mantidos por terem sido alterados depois, ' + this._n(r.vinculos_encerrados) + ' vínculos encerrados e ' + this._n(r.pessoas_excluidas) + ' pessoas excluídas.');
      this._historico();
    } catch (e) { this._msg('Não foi possível desfazer: ' + e.message, true); }
  },
};
window.CargaBoletim = CargaBoletim;

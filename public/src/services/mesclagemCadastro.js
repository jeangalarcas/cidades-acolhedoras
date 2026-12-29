/**
 * SGA — Mesclar atributos de planilha numa camada do cadastro, por chave (public/src/services/mesclagemCadastro.js) — só o administrador
 *
 * 1. Arquivo CSV (escolha do encoding — UTF-8 ou Latin-1/Windows-1252 — e do separador) ou XLSX (lido no navegador, sem biblioteca
 *    externa; pode ser baixado como CSV). A primeira linha traz os nomes das colunas.
 * 2. Camada; coluna-chave do arquivo e campo-chave do cadastro (id, campo da camada ou atributo); máscara da chave
 *    (só letras e números, sem zeros à esquerda, distinguir maiúsculas).
 * 3. De que coluna vem cada campo ou atributo; modo incremental (célula vazia não muda nada) ou sincronização completa
 *    (célula vazia apaga o valor ligado). Nos dois modos, nada é excluído e a geometria não muda.
 * 4. Conferir (nada é gravado): pares, sem par, chaves repetidas, recusadas, o que muda, feições sem linha no arquivo.
 * 5. Gravar com motivo, em partes de até 1.000 linhas, todas no histórico com o mesmo grupo; relatório CSV; desfazer.
 * Servidor: server/routes/mesclagem.js e server/mesclagem.js.
 */
window.MesclagemCadastro = {
  LOTE: 1000, MAX_LINHAS: 50000, MAX_BYTES: 7e6,
  _s: null,
  _C() { return window.CadastroMapa; },
  _ent() { return window.TerritoriosCadastro ? TerritoriosCadastro.ENT : { lotes: { rotulo: 'Lotes', campos: { inscricao: 'Inscrição', cod_lote: 'Código do lote' } } }; },
  esc(x) { return this._C().esc(x); },
  _n(v) { return this._C().num(v, 0); },
  _chave(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); },
  _msg(t, erro) { const m = document.getElementById('mcl-msg'); if (m) { m.textContent = t || ''; m.className = 'imc-msg' + (erro ? ' erro' : ''); } },

  async abrir() {
    const C = this._C(); if (!C || !C._ibge) return;
    if (!C._logado()) return C._status('Entre com seu usuário para usar o cadastro.', true);
    if (!(await C._podeAlgumaEdicao())) return C._status('Seu perfil neste município não permite mesclar planilhas no cadastro.', true);
    this._s = null;
    let d = document.getElementById('mcl-modal'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'mcl-modal'; d.className = 'cdt-modal'; document.body.appendChild(d);
    const st = document.createElement('style'); st.textContent = window.CadastroMapa.escopo('#mcl-modal', ['.imc-passo{border:1px solid #d5dbd8;border-radius:6px;padding:8px 10px;margin:8px 0}', '.imc-passo h4{margin:0 0 6px;font-size:13.5px}',
      'table{border-collapse:collapse;width:100%;font-size:12.5px}', 'th,td{border-bottom:1px solid #e3e7e5;padding:4px 6px;text-align:left;vertical-align:top}', 'th{background:#f4f6f5}',
      'select,input[type=text]{padding:4px 6px;border:1px solid #bbb;border-radius:4px;font:inherit}', '.imc-msg{font-size:12.5px;min-height:16px;color:#1f6f43;margin:4px 0}', '.imc-msg.erro{color:#b23b00}',
      '.imc-barra{height:8px;background:#e3e7e5;border-radius:4px;overflow:hidden;margin:6px 0}', '.imc-barra i{display:block;height:100%;background:#257de0;width:0}', '.imc-n{font-variant-numeric:tabular-nums}', '.imc-cinza{color:#667}',
      '.mcl-tab{max-height:220px;overflow:auto}', '.mcl-de{color:#b23b00}', '.mcl-para{color:#1f6f43}']);
    d.appendChild(st);
    const j = document.createElement('div'); j.className = 'cdt-jan'; d.appendChild(j);
    j.innerHTML = '<div class="cdt-barra"><b>Mesclar planilha no cadastro</b><span style="flex:1"></span><button class="cdt-b" id="mcl-fechar">Fechar</button></div><div class="cdt-folha">' +
      '<div class="cdt-nota">Atualiza campos e atributos de uma camada do cadastro a partir de uma planilha, cruzando por uma chave (inscrição, código, id…). Nada é excluído e a geometria não muda. Confira antes de gravar.</div>' +
      '<div class="imc-passo"><h4>1. Arquivo</h4><input type="file" id="mcl-arq" accept=".csv,.txt,.xlsx"> <span class="imc-cinza">CSV ou XLSX; a primeira linha traz os nomes das colunas</span>' +
      '<div style="margin-top:6px"><label>Encoding do CSV <select id="mcl-enc"><option value="utf-8">UTF-8</option><option value="windows-1252">Latin-1 (Windows-1252)</option></select></label> ' +
      '<label>Separador <select id="mcl-sep"><option value="auto">Automático</option><option value=";">Ponto e vírgula (;)</option><option value=",">Vírgula (,)</option><option value="\t">Tabulação</option><option value="|">Barra vertical (|)</option></select></label></div>' +
      '<div id="mcl-info"></div></div><div id="mcl-resto"></div><div class="imc-msg" id="mcl-msg"></div></div>';
    j.querySelector('#mcl-fechar').onclick = () => this.fechar();
    const reler = () => { if (this._s && this._s.file) this._ler(this._s.file); };
    j.querySelector('#mcl-arq').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) this._ler(f); };
    j.querySelector('#mcl-enc').onchange = reler; j.querySelector('#mcl-sep').onchange = reler;
  },
  fechar() { const d = document.getElementById('mcl-modal'); if (d) d.remove(); if (this._s) this._s.parar = true; },

  /* ── leitura: CSV (RFC 4180) e XLSX (zip + XML) ───────────────────────── */
  _sep(txt) {
    const l = txt.split(/\r?\n/).find(x => x.trim() !== '') || '';
    const conta = s => { let n = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (!q && ch === s) n++; } return n; };
    return [';', ',', '\t', '|'].map(s => [s, conta(s)]).sort((a, b) => b[1] - a[1])[0][0];
  },
  _csv(txt, sep) {
    const linhas = []; let lin = [], cel = '', q = false;
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i];
      if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cel += '"'; i++; } else q = false; } else cel += ch; continue; }
      if (ch === '"' && cel === '') q = true;
      else if (ch === sep) { lin.push(cel); cel = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; lin.push(cel); linhas.push(lin); lin = []; cel = ''; }
      else cel += ch;
    }
    if (cel !== '' || lin.length) { lin.push(cel); linhas.push(lin); }
    return linhas.filter(l => l.some(c => String(c).trim() !== ''));
  },
  async _unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('o arquivo não é um XLSX válido');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = {}, dec = new TextDecoder('utf-8');
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('XLSX danificado');
      const met = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const nome = dec.decode(u8.subarray(p + 46, p + 46 + ln));
      out[nome] = { met, tam, off }; p += 46 + ln + lx + lc;
    }
    const ler = async nome => {
      const x = out[nome]; if (!x) return null;
      const ini = x.off + 30 + dv.getUint16(x.off + 26, true) + dv.getUint16(x.off + 28, true), dados = u8.subarray(ini, ini + x.tam);
      if (x.met === 0) return dec.decode(dados);
      if (x.met !== 8) throw new Error('compressão do XLSX não suportada');
      if (typeof DecompressionStream === 'undefined') throw new Error('este navegador não descompacta XLSX; salve a planilha como CSV');
      const s = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dec.decode(await new Response(s).arrayBuffer());
    };
    return { nomes: Object.keys(out), ler };
  },
  async _xlsx(buf) {
    const z = await this._unzip(buf), P = new DOMParser(), xml = t => P.parseFromString(t, 'application/xml');
    const tags = (d, n) => Array.from(d.getElementsByTagNameNS('*', n));
    const wb = xml(await z.ler('xl/workbook.xml') || ''), rels = xml(await z.ler('xl/_rels/workbook.xml.rels') || '<r/>');
    const alvo = {}; tags(rels, 'Relationship').forEach(r => { alvo[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const folhas = tags(wb, 'sheet').map(s => {
      const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let t = alvo[rid] || ''; t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
      return { nome: s.getAttribute('name'), caminho: t };
    });
    if (!folhas.length) throw new Error('nenhuma planilha no arquivo XLSX');
    const ssTxt = await z.ler('xl/sharedStrings.xml'), ss = ssTxt ? tags(xml(ssTxt), 'si').map(si => tags(si, 't').map(t => t.textContent).join('')) : [];
    const col = r => { let n = 0; for (const ch of (r || '').replace(/[0-9]/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
    const lerFolha = async f => {
      const d = xml(await z.ler(f.caminho) || '<x/>'), linhas = [];
      tags(d, 'row').forEach(r => {
        const l = [];
        tags(r, 'c').forEach((c, k) => {
          const t = c.getAttribute('t'), v = tags(c, 'v')[0], i = c.getAttribute('r') ? col(c.getAttribute('r')) : k;
          let s = '';
          if (t === 's') s = v ? (ss[parseInt(v.textContent, 10)] || '') : '';
          else if (t === 'inlineStr') s = tags(c, 't').map(x => x.textContent).join('');
          else if (t === 'b') s = v && v.textContent === '1' ? 'VERDADEIRO' : 'FALSO';
          else s = v ? v.textContent : '';
          while (l.length < i) l.push(''); l[i] = s;
        });
        if (l.some(x => String(x).trim() !== '')) linhas.push(l);
      });
      return linhas;
    };
    return { folhas, lerFolha };
  },
  async _ler(file) {
    const E = x => this.esc(x), info = document.getElementById('mcl-info');
    document.getElementById('mcl-resto').innerHTML = ''; this._msg('Lendo o arquivo…');
    try {
      let linhas, extra = '', folhaSel = this._s && this._s.file === file ? this._s.folha : null, folhas = null;
      const xlsx = /\.xlsx$/i.test(file.name);
      if (xlsx) {
        const x = await this._xlsx(await file.arrayBuffer()); folhas = x.folhas.map(f => f.nome);
        let f = x.folhas.find(ff => ff.nome === folhaSel);
        if (f) linhas = await x.lerFolha(f);
        else for (const ff of x.folhas) { const l = await x.lerFolha(ff); if (!f || l.length >= 2) { f = ff; linhas = l; } if (l.length >= 2) break; }   // sem escolha: a 1ª planilha com dados
        folhaSel = f.nome;
      } else {
        const enc = document.getElementById('mcl-enc').value, txt = new TextDecoder(enc).decode(await file.arrayBuffer()).replace(/^\ufeff/, '');
        let sep = document.getElementById('mcl-sep').value; if (sep === 'auto') sep = this._sep(txt);
        linhas = this._csv(txt, sep);
        extra = '<tr><th>Separador</th><td>' + E({ ';': 'ponto e vírgula', ',': 'vírgula', '\t': 'tabulação', '|': 'barra vertical' }[sep]) + '</td></tr>';
      }
      if (linhas.length < 2) throw new Error('a planilha precisa da linha de nomes e de pelo menos uma linha de dados');
      if (linhas.length - 1 > this.MAX_LINHAS) throw new Error('até ' + this._n(this.MAX_LINHAS) + ' linhas por arquivo');
      const cab = linhas[0].map((c, i) => String(c || '').trim() || ('coluna ' + (i + 1)));
      const vistos = {}; cab.forEach((c, i) => { if (vistos[c]) cab[i] = c + ' (' + (i + 1) + ')'; vistos[c] = 1; });
      const dados = linhas.slice(1).map(l => cab.map((_, i) => l[i] == null ? '' : String(l[i])));
      // acento trocado: arquivo Latin-1 lido como UTF-8 vira "�"; arquivo UTF-8 lido como Latin-1 vira "Ã£"
      const amostraTxt = [cab].concat(dados.slice(0, 500)).flat().join(' ');
      const trocado = xlsx ? null : /\ufffd/.test(amostraTxt) ? 'windows-1252' : /[\u00c2\u00c3][\u0080-\u00bf]/.test(amostraTxt) ? 'utf-8' : null;
      this._s = { file, arquivo: file.name, xlsx, folha: folhaSel, folhas, cab, dados, conferido: null };
      info.innerHTML = '<table><tr><th>Arquivo</th><td>' + E(file.name) + '</td></tr>' + (folhas ? '<tr><th>Planilha</th><td><select id="mcl-folha">' + folhas.map(n => '<option' + (n === folhaSel ? ' selected' : '') + '>' + E(n) + '</option>').join('') + '</select></td></tr>' : '') + extra +
        '<tr><th>Linhas de dados</th><td class="imc-n">' + this._n(dados.length) + '</td></tr><tr><th>Colunas</th><td>' + cab.map(E).join(' · ') + '</td></tr></table>' +
        (trocado ? '<div class="cdt-aviso" style="margin-top:6px">O texto parece ter acento trocado' + (trocado === 'utf-8' ? ' (ex.: "Ã£")' : ' (caracteres "�")') + '. Troque o encoding do CSV para ' + (trocado === 'utf-8' ? 'UTF-8' : 'Latin-1 (Windows-1252)') + '.</div>' : '') +
        (xlsx ? '<div class="imc-cinza" style="margin-top:4px">Datas do Excel aparecem como número de série. <button class="cdt-b" id="mcl-xcsv">⬇ Baixar esta planilha como CSV</button></div>' : '') +
        '<div class="mcl-tab" style="margin-top:6px"><table><thead><tr>' + cab.map(c => '<th>' + E(c) + '</th>').join('') + '</tr></thead><tbody>' +
        dados.slice(0, 5).map(l => '<tr>' + l.map(v => '<td>' + E(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
      if (folhas) info.querySelector('#mcl-folha').onchange = e => { this._s.folha = e.target.value; this._ler(file); };
      if (xlsx) info.querySelector('#mcl-xcsv').onclick = () => this._baixar([cab].concat(dados), file.name.replace(/\.xlsx$/i, '') + (folhas.length > 1 ? '_' + folhaSel : '') + '.csv');
      this._msg('');
      await this._passo2();
    } catch (e) { info.innerHTML = ''; this._msg('Não foi possível ler o arquivo: ' + e.message, true); }
  },
  _baixar(linhas, nome) {
    const q = v => { const t = v == null ? '' : String(v); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const txt = '\ufeff' + linhas.map(l => l.map(q).join(';')).join('\r\n') + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = nome;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  },

  /* ── camada, chave, máscara e colunas ────────────────────────────────── */
  async _campos(camada) {
    const C = this._C(), r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/mesclagem/campos/' + camada, { headers: C._cab() });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error((j && j.erro) || ('erro ' + r.status));
    return j;
  },
  async _passo2() {
    const s = this._s, E = x => this.esc(x), ent = this._ent(), el = document.getElementById('mcl-resto');
    const cams = window.TerritoriosCadastro ? TerritoriosCadastro._entidades() : Object.keys(ent);
    const pista = this._chave(s.arquivo), palp = cams.find(k => pista.includes(this._chave(ent[k].rotulo).slice(0, 5))) || cams[0];
    s.camada = s.camada && cams.includes(s.camada) ? s.camada : palp;
    el.innerHTML = '<div class="imc-passo"><h4>2. Camada e chave</h4><label>Camada <select id="mcl-cam">' + cams.map(k => '<option value="' + k + '"' + (k === s.camada ? ' selected' : '') + '>' + E(ent[k].rotulo) + '</option>').join('') + '</select></label>' +
      '<div id="mcl-chaves" style="margin-top:6px"></div></div><div id="mcl-p3"></div>';
    el.querySelector('#mcl-cam').onchange = e => { s.camada = e.target.value; s.conferido = null; this._passo2(); };
    let info;
    try { info = await this._campos(s.camada); } catch (e) { return this._msg('Camada ' + ent[s.camada].rotulo + ': ' + e.message, true); }
    s.info = info;
    const rot = c => (ent[s.camada].campos || {})[c] || c;
    const opBanco = [['id', 'id (número da feição no SGA)']].concat(info.campos.map(c => [c, rot(c)])).concat(info.atributos.map(a => ['atr:' + a.k, 'atributo ' + a.k]));
    const chk = this._chave, pref = ['inscricao', 'codigo', 'cod_lote', 'sigla', 'nome', 'id'];
    const kb = s.chave_banco && opBanco.some(o => o[0] === s.chave_banco) ? s.chave_banco : (pref.find(p => info.campos.includes(p)) || 'id');
    const sin = (window.ImportacaoCadastro && ImportacaoCadastro.SINONIMOS) || {};
    const casa = (col, campo) => chk(col) === chk(campo) || (sin[campo] || []).includes(chk(col));
    const ka = s.chave_arq != null && s.cab.includes(s.chave_arq) ? s.chave_arq : (s.cab.find(c => casa(c, kb.replace(/^atr:/, ''))) || s.cab[0]);
    document.getElementById('mcl-chaves').innerHTML =
      '<label>Coluna-chave do arquivo <select id="mcl-ka">' + s.cab.map(c => '<option' + (c === ka ? ' selected' : '') + '>' + E(c) + '</option>').join('') + '</select></label> ' +
      '<label>Campo-chave do cadastro <select id="mcl-kb">' + opBanco.map(o => '<option value="' + E(o[0]) + '"' + (o[0] === kb ? ' selected' : '') + '>' + E(o[1]) + '</option>').join('') + '</select></label>' +
      '<div style="margin-top:6px">Máscara da chave: <label><input type="checkbox" id="mcl-m-alnum"' + (s.mascara ? (s.mascara.alnum ? ' checked' : '') : ' checked') + '> só letras e números (tira pontos, traços, barras e espaços)</label> ' +
      '<label><input type="checkbox" id="mcl-m-zeros"' + (s.mascara ? (s.mascara.zeros ? ' checked' : '') : ' checked') + '> ignorar zeros à esquerda</label> ' +
      '<label><input type="checkbox" id="mcl-m-caixa"' + (s.mascara && s.mascara.caixa ? ' checked' : '') + '> distinguir maiúsculas de minúsculas</label></div>' +
      '<div class="imc-cinza" id="mcl-ex"></div><div class="imc-cinza">' + this._n(info.feicoes) + ' feições nesta camada no município.</div>';
    const upd = () => {
      s.chave_arq = document.getElementById('mcl-ka').value; s.chave_banco = document.getElementById('mcl-kb').value;
      s.mascara = { alnum: document.getElementById('mcl-m-alnum').checked, zeros: document.getElementById('mcl-m-zeros').checked, caixa: document.getElementById('mcl-m-caixa').checked };
      const i = s.cab.indexOf(s.chave_arq), ex = s.dados.slice(0, 3).map(l => l[i]).filter(v => v != null && v !== '');
      document.getElementById('mcl-ex').textContent = ex.length ? 'Exemplo da chave depois da máscara: ' + ex.map(v => '"' + v + '" → "' + (this._mascara(v, s.mascara) || '(vazia)') + '"').join(' · ') : '';
      s.conferido = null; this._passo3();
    };
    ['mcl-ka', 'mcl-kb', 'mcl-m-alnum', 'mcl-m-zeros', 'mcl-m-caixa'].forEach(id => { document.getElementById(id).onchange = upd; });
    upd();
  },
  /** a mesma máscara do servidor (server/mesclagem.js), só para mostrar o exemplo */
  _mascara(v, m) {
    let s = String(v == null ? '' : v).trim();
    if (m.alnum) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^0-9A-Za-z]/g, '');
    if (m.zeros) s = s.replace(/^0+(?=.)/, '');
    if (!m.caixa) s = s.toUpperCase();
    return s;
  },
  _passo3() {
    const s = this._s, E = x => this.esc(x), ent = this._ent(), info = s.info, el = document.getElementById('mcl-p3'); if (!el || !info) return;
    const rot = c => (ent[s.camada].campos || {})[c] || c, chk = this._chave, sin = (window.ImportacaoCadastro && ImportacaoCadastro.SINONIMOS) || {};
    const atrs = info.atributos.map(a => a.k);
    s.ligacoes = s.ligacoes || {};
    const sugestao = col => {
      if (col === s.chave_arq) return '';
      const c = info.campos.find(k => chk(col) === chk(k) || (sin[k] || []).includes(chk(col))); if (c && 'atr:' + c !== s.chave_banco && c !== s.chave_banco) return c;
      const a = atrs.find(k => chk(k) === chk(col)); if (a && 'atr:' + a !== s.chave_banco) return 'atr:' + a;
      return '';
    };
    const cols = s.cab.filter(c => c !== s.chave_arq);
    el.innerHTML = '<div class="imc-passo"><h4>3. Colunas e modo</h4><div class="mcl-tab"><table><thead><tr><th>Coluna do arquivo</th><th>Vai para</th><th>Exemplo</th></tr></thead><tbody>' +
      cols.map(c => {
        const v = c in s.ligacoes ? s.ligacoes[c] : sugestao(c), ex = s.dados.slice(0, 3).map(l => l[s.cab.indexOf(c)]).filter(x => x !== '').slice(0, 2);
        const ops = [['', '— não usar —']].concat(info.campos.map(k => [k, 'campo: ' + rot(k)])).concat([['atr:' + c, 'atributo: ' + c]]).concat(atrs.filter(a => a !== c).map(a => ['atr:' + a, 'atributo: ' + a]));
        return '<tr><td>' + E(c) + '</td><td><select data-col="' + E(c) + '">' + ops.map(o => '<option value="' + E(o[0]) + '"' + (o[0] === v ? ' selected' : '') + '>' + E(o[1]) + '</option>').join('') + '</select></td><td class="imc-cinza">' + ex.map(E).join(' · ') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div style="margin-top:6px"><label><input type="radio" name="mcl-modo" value="incremental"' + (s.modo !== 'completa' ? ' checked' : '') + '> <b>Incremental</b>: célula vazia não muda nada</label><br>' +
      '<label><input type="radio" name="mcl-modo" value="completa"' + (s.modo === 'completa' ? ' checked' : '') + '> <b>Sincronização completa</b>: célula vazia apaga o valor do campo ou atributo ligado; as feições sem linha no arquivo são informadas (nada é excluído)</label></div>' +
      '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="mcl-conf">Conferir (não grava)</button></div><div class="imc-barra" id="mcl-b1" style="display:none"><i></i></div><div id="mcl-res"></div></div>';
    el.querySelectorAll('select[data-col]').forEach(sel => { s.ligacoes[sel.dataset.col] = sel.value; sel.onchange = () => { s.ligacoes[sel.dataset.col] = sel.value; s.conferido = null; document.getElementById('mcl-res').innerHTML = ''; }; });
    el.querySelectorAll('input[name=mcl-modo]').forEach(r => { r.onchange = () => { s.modo = r.value; s.conferido = null; document.getElementById('mcl-res').innerHTML = ''; }; });
    s.modo = s.modo || 'incremental';
    el.querySelector('#mcl-conf').onclick = () => this.conferir();
  },
  /** colunas ligadas e linhas no formato compacto do servidor: [[chave, valor1, valor2, …]] */
  _carga() {
    const s = this._s, ligs = Object.keys(s.ligacoes).filter(c => s.ligacoes[c] && c !== s.chave_arq);
    const destinos = ligs.map(c => s.ligacoes[c]), dup = destinos.find((d, i) => destinos.indexOf(d) !== i);
    if (dup) throw new Error('duas colunas vão para o mesmo destino (' + dup.replace(/^atr:/, 'atributo ') + ')');
    if (!destinos.length) throw new Error('ligue pelo menos uma coluna a um campo ou atributo');
    const ik = s.cab.indexOf(s.chave_arq), idx = ligs.map(c => s.cab.indexOf(c));
    return { destinos, linhas: s.dados.map(l => [l[ik]].concat(idx.map(i => l[i]))) };
  },
  _corpo(extra) { const s = this._s; return Object.assign({ camada: s.camada, chave_banco: s.chave_banco, mascara: s.mascara, modo: s.modo }, extra); },
  async _post(acao, corpo) {
    const C = this._C();
    const r = await fetch(C._API + '/api/cadastro/' + C._ibge + '/mesclagem/' + acao, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, C._cab()), body: JSON.stringify(corpo) });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(r.status === 401 ? 'sessão encerrada: entre de novo' : r.status === 403 ? 'só o perfil administrador mescla planilhas' : r.status === 413 ? 'arquivo grande demais para conferir de uma vez' : (j && j.erro) || ('erro ' + r.status));
    return j;
  },

  /* ── conferir ─────────────────────────────────────────────────────────── */
  ROT: { muda: 'Com par e com mudança', igual: 'Com par, sem mudança', sem_par: 'Sem par no cadastro', repetida_arquivo: 'Chave repetida no arquivo (não usadas)',
         repetida_cadastro: 'Chave repetida no cadastro (não usadas)', sem_chave: 'Sem chave', recusada: 'Recusadas pela conferência da camada' },
  async conferir() {
    const s = this._s, E = x => this.esc(x), res = document.getElementById('mcl-res');
    let carga; try { carga = this._carga(); } catch (e) { return this._msg(e.message, true); }
    const corpo = this._corpo(carga);
    if (JSON.stringify(corpo).length > this.MAX_BYTES) return this._msg('O arquivo passa do tamanho que pode ser conferido de uma vez (cerca de 7 MB); divida a planilha ou ligue menos colunas.', true);
    this._msg('Conferindo…'); res.innerHTML = '';
    try {
      const c = await this._post('conferir', corpo); s.conferido = Object.assign(c, { destinos: carga.destinos });
      const nomeD = d => d.startsWith('atr:') ? 'atributo ' + d.slice(4) : ((this._ent()[s.camada].campos || {})[d] || d);
      const motivos = {}; Object.values(c.motivos || {}).forEach(m => { motivos[m] = (motivos[m] || 0) + 1; });
      res.innerHTML = '<div id="mcl-r"><table><thead><tr><th>Linhas do arquivo</th><th class="imc-n">' + this._n(c.linhas) + '</th></tr></thead><tbody>' +
        Object.keys(this.ROT).filter(k => c.conta[k]).map(k => '<tr data-sit="' + k + '"><td>' + E(this.ROT[k]) + '</td><td class="imc-n">' + this._n(c.conta[k]) + '</td></tr>').join('') +
        '<tr data-sit="fora"><td>Feições do cadastro sem linha no arquivo' + (s.modo === 'completa' ? ' (não são excluídas)' : '') + '</td><td class="imc-n">' + this._n(c.sem_par_cadastro.n) + '</td></tr></tbody></table>' +
        (Object.keys(motivos).length ? '<table style="margin-top:6px"><thead><tr><th>Motivo da recusa</th><th>Linhas</th></tr></thead><tbody>' + Object.keys(motivos).map(m => '<tr><td>' + E(m) + '</td><td class="imc-n">' + this._n(motivos[m]) + '</td></tr>').join('') + '</tbody></table>' : '') +
        (Object.keys(c.por_destino).length ? '<table style="margin-top:6px"><thead><tr><th>Campo ou atributo</th><th>Feições que mudam</th></tr></thead><tbody>' + Object.keys(c.por_destino).map(d => '<tr><td>' + E(nomeD(d)) + '</td><td class="imc-n">' + this._n(c.por_destino[d]) + '</td></tr>').join('') + '</tbody></table>' : '') +
        (c.amostra.length ? '<div class="mcl-tab" style="margin-top:6px"><table id="mcl-amostra"><thead><tr><th>Linha</th><th>Feição</th><th>Campo ou atributo</th><th>De</th><th>Para</th></tr></thead><tbody>' +
          c.amostra.slice(0, 50).map(m => m.campos.map((t, k) => '<tr>' + (k ? '<td></td><td></td>' : '<td class="imc-n">' + (m.i + 2) + '</td><td class="imc-n">' + m.id + '</td>') + '<td>' + E(nomeD(t.destino)) + '</td><td class="mcl-de">' + E(t.de == null ? '(vazio)' : t.de) + '</td><td class="mcl-para">' + E(t.para == null ? '(vazio)' : t.para) + '</td></tr>').join('')).join('') +
          '</tbody></table></div><div class="imc-cinza">Linha = número da linha na planilha (a 1 é a dos nomes). ' + (c.conta.muda > 50 ? 'Mostradas as primeiras 50 feições que mudam; todas estão no CSV.' : '') + '</div>' : '') +
        '<div class="cdt-acoes"><button class="cdt-b" id="mcl-ccsv">⬇ Conferência (CSV)</button></div>' +
        (c.conta.muda ? '<div class="imc-passo"><h4>4. Gravar</h4><label>Motivo <input type="text" id="mcl-mot" maxlength="300" style="width:min(100%,380px)" placeholder="ex.: atualização das inscrições pelo cadastro da Fazenda"></label>' +
          '<div class="cdt-acoes"><button class="cdt-b cdt-pri" id="mcl-gravar">Gravar ' + this._n(c.conta.muda) + ' alteração(ões)</button><button class="cdt-b" id="mcl-parar" style="display:none">Parar</button></div>' +
          '<div class="imc-barra" id="mcl-b2" style="display:none"><i></i></div><div id="mcl-fim"></div></div>' : '<div class="cdt-ok" style="margin-top:6px">Nada a gravar: nenhuma feição muda com este arquivo.</div>') + '</div>';
      res.querySelector('#mcl-ccsv').onclick = () => this.csvConferencia();
      if (res.querySelector('#mcl-gravar')) { res.querySelector('#mcl-gravar').onclick = () => this.gravar(); res.querySelector('#mcl-parar').onclick = () => { s.parar = true; }; }
      this._msg('');
    } catch (e) { this._msg('Conferir: ' + e.message, true); }
  },
  csvConferencia() {
    const s = this._s, c = s && s.conferido; if (!c) return;
    const ik = s.cab.indexOf(s.chave_arq), lin = [['linha_na_planilha', 'chave_no_arquivo', 'situacao', 'id_no_cadastro', 'motivo']];
    c.situacoes.forEach((x, i) => lin.push([i + 2, s.dados[i][ik], this.ROT[x] || x, c.ids[i] == null ? '' : c.ids[i], (c.motivos || {})[i] || '']));
    c.sem_par_cadastro.amostra.forEach(x => lin.push(['', x.chave == null ? '' : x.chave, 'Feição do cadastro sem linha no arquivo', x.id, '']));
    if (c.sem_par_cadastro.n > c.sem_par_cadastro.amostra.length) lin.push(['', '', 'mais ' + (c.sem_par_cadastro.n - c.sem_par_cadastro.amostra.length) + ' feições sem linha no arquivo (não listadas)', '', '']);
    this._baixar(lin, 'mesclagem_conferencia_' + s.camada + '_' + this._C()._ibge + '.csv');
  },

  /* ── gravar, relatório e desfazer ────────────────────────────────────── */
  async gravar() {
    const s = this._s, C = this._C(), c = s && s.conferido; if (!c) return this._msg('Confira antes de gravar.', true);
    const motivo = (document.getElementById('mcl-mot').value || '').trim(); if (motivo.length < 5) return this._msg('Informe o motivo (pelo menos 5 caracteres).', true);
    if (!window.confirm('Alterar ' + C.num(c.conta.muda, 0) + ' feição(ões) da camada ' + this._ent()[s.camada].rotulo + '? Cada alteração fica no histórico e pode ser desfeita por aqui.')) return;
    let carga; try { carga = this._carga(); } catch (e) { return this._msg(e.message, true); }
    // vão ao servidor só as linhas que mudam na conferência; o servidor confere de novo cada uma antes de gravar
    const idx = []; c.situacoes.forEach((x, i) => { if (x === 'muda') idx.push(i); });
    const gb = document.getElementById('mcl-gravar'), pb = document.getElementById('mcl-parar'); gb.disabled = true; pb.style.display = ''; s.parar = false;
    const f = { grupo: null, gravadas: [], outras: [], enviadas: 0, total: idx.length, camada: s.camada, motivo };
    this._msg('Gravando…');
    try {
      for (let p = 0; p < idx.length; p += this.LOTE) {
        if (s.parar) break;
        const parte = idx.slice(p, p + this.LOTE);
        const r = await this._post('gravar', this._corpo({ destinos: carga.destinos, linhas: parte.map(i => carga.linhas[i]), motivo, grupo: f.grupo }));
        f.grupo = r.grupo;
        r.gravadas.forEach(x => f.gravadas.push({ i: parte[x.i], id: x.id, destinos: x.destinos }));
        r.alteradas_no_meio.forEach(x => f.outras.push({ i: parte[x.i], id: x.id, sit: 'alterada por outra pessoa durante a gravação (não gravada)' }));
        r.recusadas.forEach(x => f.outras.push({ i: parte[x.i], id: x.id, sit: 'recusada: ' + x.motivo }));
        r.iguais.forEach(i => f.outras.push({ i: parte[i], sit: 'já estava igual' }));
        r.sem_par.concat(r.repetidas, r.sem_chave).forEach(i => f.outras.push({ i: parte[i], sit: 'sem par no cadastro na hora de gravar' }));
        f.enviadas = Math.min(idx.length, p + this.LOTE); this._barra('mcl-b2', f.enviadas / f.total);
      }
      this._msg(s.parar ? 'Parado pelo administrador.' : '');
    } catch (e) { this._msg('Gravação interrompida: ' + e.message + '. O que já foi gravado está no relatório abaixo.', true); }
    pb.style.display = 'none'; s.feito = f;
    this._relatorio();
    C.recarregar(); if (window.TerritoriosCadastro) TerritoriosCadastro.recarregar(); if (window.EdificacoesCadastro && EdificacoesCadastro.recarregar) EdificacoesCadastro.recarregar();
    if (window.ViabilidadeCadastro && ViabilidadeCadastro.recarregar) ViabilidadeCadastro.recarregar();
  },
  _barra(id, frac) { const b = document.getElementById(id); if (!b) return; b.style.display = ''; b.firstChild.style.width = Math.round(Math.min(1, frac) * 100) + '%'; },
  _relatorio() {
    const s = this._s, C = this._C(), E = x => this.esc(x), f = s.feito, el = document.getElementById('mcl-fim'); if (!el) return;
    const nao = f.total - f.enviadas, grupos = {}; f.outras.forEach(x => { grupos[x.sit] = (grupos[x.sit] || 0) + 1; });
    el.innerHTML = '<div class="cdt-ok" style="margin-top:6px" id="mcl-feito">' + C.num(f.gravadas.length, 0) + ' feição(ões) alterada(s) em ' + E(this._ent()[f.camada].rotulo) +
      (f.outras.length ? '; ' + C.num(f.outras.length, 0) + ' não alterada(s)' : '') + (nao ? '; ' + C.num(nao, 0) + ' não enviada(s)' : '') + '.</div>' +
      (f.outras.length ? '<table><thead><tr><th>Situação</th><th>Linhas</th></tr></thead><tbody>' + Object.keys(grupos).map(g => '<tr><td>' + E(g) + '</td><td class="imc-n">' + C.num(grupos[g], 0) + '</td></tr>').join('') + '</tbody></table>' : '') +
      '<div class="cdt-acoes"><button class="cdt-b" id="mcl-csv">⬇ Relatório (CSV)</button>' + (f.grupo && f.gravadas.length ? '<button class="cdt-b" id="mcl-desf">↩ Desfazer esta mesclagem</button>' : '') + '</div><div id="mcl-desf-form"></div>';
    el.querySelector('#mcl-csv').onclick = () => this.csv();
    if (el.querySelector('#mcl-desf')) el.querySelector('#mcl-desf').onclick = () => {
      const fm = document.getElementById('mcl-desf-form');
      fm.innerHTML = '<div class="cdt-aviso" style="margin-top:6px">Volta os campos e atributos alterados por esta mesclagem ao que eram, menos nas feições mexidas depois. Fica no histórico.</div><label>Motivo <input type="text" id="mcl-dmot" maxlength="300" style="width:min(100%,360px)"></label> <button class="cdt-b cdt-pri" id="mcl-dok">Desfazer</button>';
      fm.querySelector('#mcl-dok').onclick = () => this.desfazer(fm.querySelector('#mcl-dmot').value);
    };
  },
  csv() {
    const s = this._s, f = s && s.feito; if (!f) return;
    const ik = s.cab.indexOf(s.chave_arq), nomeD = d => d.startsWith('atr:') ? 'atributo ' + d.slice(4) : d;
    const lin = f.gravadas.map(x => [x.i + 2, s.dados[x.i][ik], 'alterada', x.id, (x.destinos || []).map(nomeD).join(', ')]).concat(f.outras.map(x => [x.i + 2, s.dados[x.i][ik], x.sit, x.id || '', ''])).sort((a, b) => a[0] - b[0]);
    lin.unshift(['linha_na_planilha', 'chave_no_arquivo', 'situacao', 'id_no_cadastro', 'o_que_mudou']);
    lin.push(['# arquivo: ' + s.arquivo + ' · camada: ' + f.camada + ' · grupo: ' + (f.grupo || '') + ' · motivo: ' + f.motivo.replace(/[\r\n]/g, ' ')]);
    this._baixar(lin, 'mesclagem_' + f.camada + '_' + this._C()._ibge + '.csv');
  },
  async desfazer(motivo) {
    const s = this._s, C = this._C(), f = s && s.feito; if (!f || !f.grupo) return;
    motivo = String(motivo || '').trim(); if (motivo.length < 5) return this._msg('Informe o motivo para desfazer (pelo menos 5 caracteres).', true);
    try {
      const r = await this._post('desfazer', { camada: f.camada, grupo: f.grupo, motivo });
      const fm = document.getElementById('mcl-desf-form');
      if (fm) fm.innerHTML = '<div class="cdt-ok" style="margin-top:6px" id="mcl-desfeito">Mesclagem desfeita: ' + C.num(r.desfeitas, 0) + ' feição(ões) voltaram ao que eram' +
        (r.mexidas_depois ? '; ' + C.num(r.mexidas_depois, 0) + ' ficaram como estão porque foram mexidas depois' : '') + (r.fora ? '; ' + C.num(r.fora, 0) + ' já não estavam como a mesclagem deixou' : '') + '.</div>';
      const b = document.getElementById('mcl-desf'); if (b) b.remove();
      this._msg('');
      C.recarregar(); if (window.TerritoriosCadastro) TerritoriosCadastro.recarregar();
    } catch (e) { this._msg('Desfazer: ' + e.message, true); }
  },
};

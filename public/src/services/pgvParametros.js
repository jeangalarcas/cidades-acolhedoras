/**
 * SGA — Planta Genérica de Valores, etapa 2: abas "Parâmetros" e "Simulação de IPTU" (public/src/services/pgvParametros.js)
 *
 * Parâmetros (o sistema não traz valor nenhum; só o administrador grava, os demais leem):
 *   • tipologias de amostra (etapa 3): campos de cada tipo de imóvel (texto, número ou lista; obrigatório), usados no
 *     formulário da amostra e com os mesmos nomes na fórmula de homogeneização;
 *   • CUB do mês de referência por tipologia, estrutura e padrão, com o coeficiente adotado e a fonte;
 *   • coeficientes de depreciação por estado de conservação e faixa de idade aparente;
 *   • homogeneização: fórmula (conferida pelo servidor), tabelas de fatores, lote paradigma e (etapa 4) os tipos de imóvel em
 *     que a fórmula vale, para o cálculo "por tipo de imóvel";
 *   • configuração da simulação: de onde vêm o IPTU atual, o uso do lote e os dados das edificações (BIC ou atributo);
 *   • outorga onerosa (etapa 5): a fórmula da contrapartida, escrita pelo administrador conforme a lei municipal.
 * Simulação de IPTU: alíquotas por uso e zona, percentual do valor venal e limite de aumento digitados pelo usuário;
 * comparativo do IPTU atual com o simulado e o sugerido, somas e CSV. Nada é lançado nem gravado.
 * Usa os auxiliares de window.PgvCadastro (pgvCadastro.js). Servidor: server/routes/pgvParametros.js.
 */
window.PgvParametros = {
  CAMPOS_EDIF: [['tipologia', 'Tipologia'], ['estrutura', 'Tipo de estrutura'], ['padrao', 'Padrão da construção'], ['conservacao', 'Estado de conservação'], ['idade', 'Idade aparente ou ano de construção'], ['area', 'Área construída']],
  _sub: 'cub',
  P() { return window.PgvCadastro; },
  E(x) { return this.P().esc(x); },
  n(v, c) { return this.P()._n(v, c); },
  msg(t, e) { this.P()._msg(t, e); },
  req(m, c, b) { return this.P()._req(m, c, b); },
  _adm() { return !!(this.P()._s && this.P()._s.adm); },
  _sem(e) { return e && e.status === 503 ? '<div class="cdt-aviso">A etapa 2 da planta de valores ainda não foi habilitada neste ambiente.</div>' : '<div class="cdt-aviso">' + this.E(e.message) + '</div>'; },

  /* ── aba Parâmetros ───────────────────────────────────────────────────── */
  async abaParametros() {
    const el = document.getElementById('pgv-corpo'), subs = [['tip', 'Tipologias'], ['cub', 'CUB'], ['dep', 'Depreciação'], ['hom', 'Homogeneização'], ['cfg', 'Configuração do IPTU'], ['out', 'Outorga onerosa']];
    el.innerHTML = '<div class="pgv-lin" id="pgv-subs">' + subs.map(([k, t]) => '<button class="cdt-b' + (k === this._sub ? ' cdt-pri' : '') + '" data-sub="' + k + '">' + t + '</button>').join('') + '</div><div id="pgv-par"></div><div id="pgv-pform"></div>';
    el.querySelectorAll('[data-sub]').forEach(b => { b.onclick = () => { this._sub = b.dataset.sub; this.abaParametros(); }; });
    return ({ tip: () => this._tip(), cub: () => this._cub(), dep: () => this._dep(), hom: () => this._hom(), cfg: () => this._cfg(), out: () => this._out() })[this._sub]();
  },
  /** F008: corrigir um item já gravado grava sozinho a cada mudança; Concluir grava o que faltar, fecha e atualiza a lista */
  _auto(el, ok, nao, corpo, salvar, depois, frase) {
    return SalvamentoAutomatico.edicao({
      raiz: el.firstElementChild, ok: el.querySelector(ok), nao: el.querySelector(nao), ler: () => ({ dados: corpo() }), salvar,
      concluir: async (gravou, r) => { el.innerHTML = ''; if (gravou) { await depois(); this.msg(frase(r)); } },
    });
  },
  _excluir(rota, id, rotulo, depois) {
    const el = document.getElementById('pgv-pform');
    el.innerHTML = '<div class="pgv-caixa"><b>Excluir ' + this.E(rotulo) + '</b><div class="cdt-nota">Sai das listas e dos cálculos, mas fica guardado com quem excluiu e o motivo.</div>' +
      '<div class="pgv-lin"><label>Motivo <input type="text" id="pgv-pxmot" maxlength="300" style="width:300px"></label><button class="cdt-b cdt-pri" id="pgv-pxok">Excluir</button><button class="cdt-b" id="pgv-pxno">Cancelar</button></div></div>';
    el.querySelector('#pgv-pxno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-pxok').onclick = async () => {
      try { await this.req('DELETE', '/' + rota + '/' + id, { motivo: el.querySelector('#pgv-pxmot').value.trim() }); el.innerHTML = ''; this.msg(rotulo.charAt(0).toUpperCase() + rotulo.slice(1) + ' excluída.'); await depois(); }
      catch (e) { this.msg(e.message, true); }
    };
  },

  /* tipologias de amostra */
  async _tip() {
    const el = document.getElementById('pgv-par'), adm = this._adm(), E = x => this.E(x), TIPO = { texto: 'texto', numero: 'número', lista: 'lista' };
    let r; try { r = await this.req('GET', '/tipologias'); } catch (e) { el.innerHTML = this._sem(e); return; }
    this._tips = r.itens; this.P()._s.tipologias = r.itens;
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">Cada tipologia (lote, casa, apartamento…) tem os campos que a amostra daquele tipo deve trazer. O nome do campo é o mesmo usado na fórmula de homogeneização ' +
      '(sem acento e com _ no lugar de espaço: “Idade aparente” vira idade_aparente). Tipos sem tipologia seguem com características livres.</div>' + (adm ? '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-tipnovo">＋ Nova tipologia</button></div>' : '') + '</div>' +
      (r.itens.length ? '<table class="pgv-t" id="pgv-tab-tip"><thead><tr><th>Tipologia</th><th>Campos</th><th></th></tr></thead><tbody>' + r.itens.map(t => '<tr data-id="' + t.id + '"><td>' + E(t.nome) + '</td><td>' +
        (t.campos.map(c => E(c.nome) + ' (' + TIPO[c.tipo] + (c.tipo === 'lista' ? ': ' + E(c.opcoes.join(', ')) : '') + ')' + (c.obrigatorio ? ' *' : '')).join('; ') || '—') + '</td><td style="white-space:nowrap">' +
        (adm ? '<button class="cdt-b" data-ted="' + t.id + '">Editar</button> <button class="cdt-b" data-tex="' + t.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table><div class="cdt-cinza" style="font-size:12px">* obrigatório</div>'
        : '<div class="cdt-nota">Nenhuma tipologia cadastrada.</div>');
    if (el.querySelector('#pgv-tipnovo')) el.querySelector('#pgv-tipnovo').onclick = () => this._formTip(null);
    el.querySelectorAll('[data-ted]').forEach(b => { b.onclick = () => this._formTip(this._tips.find(x => x.id === +b.dataset.ted)); });
    el.querySelectorAll('[data-tex]').forEach(b => { b.onclick = () => this._excluir('tipologia', +b.dataset.tex, 'a tipologia', () => this._tip()); });
  },
  _formTip(x) {
    const el = document.getElementById('pgv-pform'), E = v => this.E(v), o = x || { nome: '', campos: [] };
    const lin = (c = { nome: '', tipo: 'texto', opcoes: [], obrigatorio: false }) => '<div class="pgv-lin" data-campo><input type="text" placeholder="campo (ex.: Idade aparente)" maxlength="60" style="width:180px" value="' + E(c.nome) + '">' +
      '<select>' + [['texto', 'texto'], ['numero', 'número'], ['lista', 'lista']].map(([k, t]) => '<option value="' + k + '"' + (c.tipo === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
      '<input type="text" placeholder="opções da lista, separadas por ;" style="width:220px" value="' + E((c.opcoes || []).join('; ')) + '"><label><input type="checkbox"' + (c.obrigatorio ? ' checked' : '') + '> obrigatório</label></div>';
    el.innerHTML = '<div class="pgv-caixa" id="pgv-ftip"><b>' + (x ? 'Corrigir a tipologia' : 'Nova tipologia') + '</b><div class="pgv-lin"><label>Nome <input type="text" id="pgv-ftnome" maxlength="60" style="width:200px" value="' + E(o.nome) + '"></label></div>' +
      '<div id="pgv-ftcampos">' + o.campos.concat([undefined]).map(c => lin(c)).join('') + '</div><button class="cdt-b" id="pgv-ftmais">＋ campo</button>' +
      '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-ftok">Gravar</button><button class="cdt-b" id="pgv-ftno">Cancelar</button></div></div>';
    el.querySelector('#pgv-ftmais').onclick = () => { const d = document.createElement('div'); d.innerHTML = lin(); el.querySelector('#pgv-ftcampos').appendChild(d.firstChild); };
    const ler = () => ({ nome: el.querySelector('#pgv-ftnome').value.trim(),
      campos: [...el.querySelectorAll('[data-campo]')].map(r => { const i = r.querySelectorAll('input'), t = r.querySelector('select').value; return { nome: i[0].value.trim(), tipo: t, opcoes: t === 'lista' ? i[1].value : undefined, obrigatorio: i[2].checked }; }).filter(c => c.nome) });
    if (x) return this._auto(el, '#pgv-ftok', '#pgv-ftno', ler, d => this.req('PUT', '/tipologia/' + x.id, d), () => this._tip(), () => 'Tipologia “' + ler().nome + '” gravada.');
    el.querySelector('#pgv-ftno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-ftok').onclick = async () => {
      const corpo = ler();
      try { await this.req('POST', '/tipologias', corpo); el.innerHTML = ''; await this._tip(); this.msg('Tipologia “' + corpo.nome + '” gravada.'); }
      catch (e) { this.msg(e.message, true); }
    };
  },

  /* CUB */
  async _cub(ref) {
    const el = document.getElementById('pgv-par'), adm = this._adm(), E = x => this.E(x);
    let r; try { r = await this.req('GET', '/cub' + (ref ? '?referencia=' + encodeURIComponent(ref) : '')); } catch (e) { el.innerHTML = this._sem(e); return; }
    this._cubs = r.itens;
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">Valores do CUB (R$/m²) do mês de referência, por tipologia, tipo de estrutura e padrão da construção, com o coeficiente adotado (1 = sem ajuste). ' +
      'O sistema não traz valores: digite os do boletim do mês, com a fonte. Estrutura em branco vale para qualquer estrutura daquela tipologia e padrão.</div>' +
      '<div class="pgv-lin"><label>Mês <select id="pgv-cubref"><option value="">todos</option>' + r.referencias.map(m => '<option value="' + m + '"' + (m === ref ? ' selected' : '') + '>' + m.split('-').reverse().join('/') + '</option>').join('') + '</select></label>' +
      (adm ? '<button class="cdt-b cdt-pri" id="pgv-cubnovo">＋ Nova linha do CUB</button>' : '') + '</div></div>' +
      (r.itens.length ? '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-cub"><thead><tr><th>Mês</th><th>Tipologia</th><th>Estrutura</th><th>Padrão</th><th>R$/m²</th><th>Coeficiente</th><th>Fonte</th><th></th></tr></thead><tbody>' +
        r.itens.map(x => '<tr data-id="' + x.id + '"><td>' + E(x.referencia.split('-').reverse().join('/')) + '</td><td>' + E(x.tipologia) + '</td><td>' + E(x.estrutura || 'qualquer') + '</td><td>' + E(x.padrao) + '</td><td class="n">' + this.n(x.valor_m2) + '</td><td class="n">' + this.n(x.coeficiente, 4) + '</td><td>' + E(x.fonte || '') + '</td><td style="white-space:nowrap">' +
          (adm ? '<button class="cdt-b" data-ced="' + x.id + '">Editar</button> <button class="cdt-b" data-cex="' + x.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>'
        : '<div class="cdt-nota">Nenhuma linha do CUB cadastrada' + (ref ? ' para este mês' : '') + '.</div>');
    el.querySelector('#pgv-cubref').onchange = e => this._cub(e.target.value || null);
    if (el.querySelector('#pgv-cubnovo')) el.querySelector('#pgv-cubnovo').onclick = () => this._formCub(null);
    el.querySelectorAll('[data-ced]').forEach(b => { b.onclick = () => this._formCub(this._cubs.find(x => x.id === +b.dataset.ced)); });
    el.querySelectorAll('[data-cex]').forEach(b => { b.onclick = () => this._excluir('cub', +b.dataset.cex, 'a linha do CUB', () => this._cub(ref)); });
  },
  _formCub(x) {
    const el = document.getElementById('pgv-pform'), E = v => this.E(v), o = x || { referencia: '', tipologia: '', estrutura: '', padrao: '', valor_m2: null, coeficiente: 1, fonte: '' };
    el.innerHTML = '<div class="pgv-caixa" id="pgv-fcub"><b>' + (x ? 'Corrigir a linha do CUB' : 'Nova linha do CUB') + '</b><div class="pgv-lin">' +
      '<label>Mês <input type="month" id="pgv-fcref" value="' + E(o.referencia) + '"></label><label>Tipologia <input type="text" id="pgv-fctip" maxlength="60" style="width:130px" value="' + E(o.tipologia) + '"></label>' +
      '<label>Estrutura <input type="text" id="pgv-fcest" maxlength="60" style="width:110px" placeholder="qualquer" value="' + E(o.estrutura) + '"></label><label>Padrão <input type="text" id="pgv-fcpad" maxlength="60" style="width:100px" value="' + E(o.padrao) + '"></label></div>' +
      '<div class="pgv-lin"><label>R$/m² <input type="text" id="pgv-fcval" style="width:100px" value="' + E(o.valor_m2 == null ? '' : this.n(o.valor_m2)) + '"></label><label>Coeficiente <input type="text" id="pgv-fccoef" style="width:70px" value="' + E(String(o.coeficiente).replace('.', ',')) + '"></label>' +
      '<label>Fonte <input type="text" id="pgv-fcfon" maxlength="200" style="width:220px" value="' + E(o.fonte || '') + '"></label><button class="cdt-b cdt-pri" id="pgv-fcok">Gravar</button><button class="cdt-b" id="pgv-fcno">Cancelar</button></div></div>';
    const v = id => el.querySelector('#' + id).value.trim();
    const ler = () => ({ referencia: v('pgv-fcref'), tipologia: v('pgv-fctip'), estrutura: v('pgv-fcest'), padrao: v('pgv-fcpad'), valor_m2: v('pgv-fcval'), coeficiente: v('pgv-fccoef'), fonte: v('pgv-fcfon') });
    const frase = r => 'CUB gravado: ' + r.tipologia + ' / ' + (r.estrutura || 'qualquer') + ' / ' + r.padrao + ', R$ ' + this.n(r.valor_m2) + '/m².';
    if (x) return this._auto(el, '#pgv-fcok', '#pgv-fcno', ler, d => this.req('PUT', '/cub/' + x.id, d), () => this._cub(), frase);
    el.querySelector('#pgv-fcno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-fcok').onclick = async () => {
      try { const r = await this.req('POST', '/cub', ler()); el.innerHTML = ''; await this._cub(); this.msg(frase(r)); }
      catch (e) { this.msg(e.message, true); }
    };
  },

  /* depreciação */
  async _dep() {
    const el = document.getElementById('pgv-par'), adm = this._adm(), E = x => this.E(x);
    let r; try { r = await this.req('GET', '/depreciacao'); } catch (e) { el.innerHTML = this._sem(e); return; }
    this._deps = r.itens;
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">Coeficiente que multiplica o valor da edificação (1 = sem depreciação), por estado de conservação e faixa de idade aparente, em anos. ' +
      'O sistema não traz tabela pronta: digite a adotada pelo município, com a fonte. As faixas da mesma conservação não podem se sobrepor.</div>' +
      (adm ? '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-depnovo">＋ Nova faixa</button></div>' : '') + '</div>' +
      (r.itens.length ? '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-dep"><thead><tr><th>Conservação</th><th>Idade de</th><th>até</th><th>Coeficiente</th><th>Fonte</th><th></th></tr></thead><tbody>' +
        r.itens.map(x => '<tr data-id="' + x.id + '"><td>' + E(x.conservacao) + '</td><td class="n">' + x.idade_de + '</td><td class="n">' + (x.idade_ate == null ? 'em diante' : x.idade_ate) + '</td><td class="n">' + this.n(x.coeficiente, 4) + '</td><td>' + E(x.fonte || '') + '</td><td style="white-space:nowrap">' +
          (adm ? '<button class="cdt-b" data-ded="' + x.id + '">Editar</button> <button class="cdt-b" data-dex="' + x.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>'
        : '<div class="cdt-nota">Nenhuma faixa de depreciação cadastrada.</div>');
    if (el.querySelector('#pgv-depnovo')) el.querySelector('#pgv-depnovo').onclick = () => this._formDep(null);
    el.querySelectorAll('[data-ded]').forEach(b => { b.onclick = () => this._formDep(this._deps.find(x => x.id === +b.dataset.ded)); });
    el.querySelectorAll('[data-dex]').forEach(b => { b.onclick = () => this._excluir('depreciacao', +b.dataset.dex, 'a faixa de depreciação', () => this._dep()); });
  },
  _formDep(x) {
    const el = document.getElementById('pgv-pform'), E = v => this.E(v), o = x || { conservacao: '', idade_de: '', idade_ate: '', coeficiente: '', fonte: '' };
    el.innerHTML = '<div class="pgv-caixa" id="pgv-fdep"><b>' + (x ? 'Corrigir a faixa' : 'Nova faixa de depreciação') + '</b><div class="pgv-lin">' +
      '<label>Conservação <input type="text" id="pgv-fdcon" maxlength="60" style="width:130px" value="' + E(o.conservacao) + '"></label><label>Idade de <input type="text" id="pgv-fdde" style="width:50px" value="' + E(o.idade_de) + '"></label>' +
      '<label>até <input type="text" id="pgv-fdate" style="width:50px" placeholder="sem fim" value="' + E(o.idade_ate == null ? '' : o.idade_ate) + '"></label><label>Coeficiente <input type="text" id="pgv-fdcoef" style="width:70px" placeholder="0 a 1" value="' + E(o.coeficiente === '' ? '' : String(o.coeficiente).replace('.', ',')) + '"></label>' +
      '<label>Fonte <input type="text" id="pgv-fdfon" maxlength="200" style="width:180px" value="' + E(o.fonte || '') + '"></label><button class="cdt-b cdt-pri" id="pgv-fdok">Gravar</button><button class="cdt-b" id="pgv-fdno">Cancelar</button></div></div>';
    const v = id => el.querySelector('#' + id).value.trim();
    const ler = () => ({ conservacao: v('pgv-fdcon'), idade_de: v('pgv-fdde'), idade_ate: v('pgv-fdate'), coeficiente: v('pgv-fdcoef'), fonte: v('pgv-fdfon') });
    if (x) return this._auto(el, '#pgv-fdok', '#pgv-fdno', ler, d => this.req('PUT', '/depreciacao/' + x.id, d), () => this._dep(), () => 'Faixa de depreciação gravada.');
    el.querySelector('#pgv-fdno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-fdok').onclick = async () => {
      try { await this.req('POST', '/depreciacao', ler()); el.innerHTML = ''; await this._dep(); this.msg('Faixa de depreciação gravada.'); }
      catch (e) { this.msg(e.message, true); }
    };
  },

  /* homogeneização */
  async _hom() {
    const el = document.getElementById('pgv-par'), adm = this._adm(), E = x => this.E(x);
    let r; try { r = await this.req('GET', '/homogeneizacoes'); } catch (e) { el.innerHTML = this._sem(e); return; }
    this._homs = r.itens; this._homTipos = !!r.tipos_habilitados;
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">A fórmula dá o valor do m² de cada amostra ajustado ao lote paradigma, antes da regressão (escolha a homogeneização na aba Cálculo). ' +
      'Nomes: <b>vu</b> (R$/m² da amostra), <b>valor</b>, <b>area</b>; uma característica numérica da amostra pelo nome (ex.: <b>testada</b>); <b>p_</b>nome = a do lote paradigma; ' +
      '<b>f_</b>tabela e <b>pf_</b>tabela = o fator da tabela para a categoria da amostra e a do paradigma. Contas: + − × ÷ ^ ( ) min(a; b) max(a; b). ' +
      'Exemplo: vu × (pf_topografia ÷ f_topografia) × (p_testada ÷ testada)^0,25</div>' + (adm ? '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-homnovo">＋ Nova homogeneização</button></div>' : '') + '</div>' +
      (r.itens.length ? '<table class="pgv-t" id="pgv-tab-hom"><thead><tr><th>Nome</th><th>Tipos de imóvel</th><th>Fórmula</th><th>Tabelas de fatores</th><th>Lote paradigma</th><th></th></tr></thead><tbody>' +
        r.itens.map(x => '<tr data-id="' + x.id + '"><td>' + E(x.nome) + '</td><td>' + E((x.tipos || []).join('; ') || '—') + '</td><td style="font-family:ui-monospace,Consolas,monospace">' + E(x.formula) + '</td><td>' + E(Object.keys(x.fatores).map(t => t + ' (' + Object.keys(x.fatores[t]).map(c => c + ' ' + String(x.fatores[t][c]).replace('.', ',')).join(', ') + ')').join('; ') || '—') +
          '</td><td>' + E(Object.keys(x.paradigma).map(k => k + ': ' + x.paradigma[k]).join('; ') || '—') + '</td><td style="white-space:nowrap">' + (adm ? '<button class="cdt-b" data-hed="' + x.id + '">Editar</button> <button class="cdt-b" data-hex="' + x.id + '">Excluir</button>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="cdt-nota">Nenhuma homogeneização cadastrada.</div>');
    if (el.querySelector('#pgv-homnovo')) el.querySelector('#pgv-homnovo').onclick = () => this._formHom(null);
    el.querySelectorAll('[data-hed]').forEach(b => { b.onclick = () => this._formHom(this._homs.find(x => x.id === +b.dataset.hed)); });
    el.querySelectorAll('[data-hex]').forEach(b => { b.onclick = () => this._excluir('homogeneizacao', +b.dataset.hex, 'a homogeneização', () => this._hom()); });
  },
  _formHom(x) {
    const el = document.getElementById('pgv-pform'), E = v => this.E(v), o = x || { nome: '', formula: '', fatores: {}, paradigma: {}, observacao: '' };
    const fat = []; Object.keys(o.fatores).forEach(t => Object.keys(o.fatores[t]).forEach(c => fat.push([t, c, String(o.fatores[t][c]).replace('.', ',')])));
    const par = Object.keys(o.paradigma).map(k => [k, String(o.paradigma[k])]);
    const linF = (a = ['', '', '']) => '<div class="pgv-lin" data-fat><input type="text" placeholder="tabela (característica)" style="width:150px" value="' + E(a[0]) + '"><input type="text" placeholder="categoria" style="width:120px" value="' + E(a[1]) + '"><input type="text" placeholder="fator" style="width:70px" value="' + E(a[2]) + '"></div>';
    const linP = (a = ['', '']) => '<div class="pgv-lin" data-par><input type="text" placeholder="característica" style="width:150px" value="' + E(a[0]) + '"><input type="text" placeholder="valor" style="width:120px" value="' + E(a[1]) + '"></div>';
    el.innerHTML = '<div class="pgv-caixa" id="pgv-fhom"><b>' + (x ? 'Corrigir a homogeneização' : 'Nova homogeneização') + '</b>' +
      '<div class="pgv-lin"><label>Nome <input type="text" id="pgv-fhnome" maxlength="120" style="width:240px" value="' + E(o.nome) + '"></label>' +
      (this._homTipos ? '<label>Vale para os tipos de imóvel <input type="text" id="pgv-fhtipos" list="pgv-tipos" style="width:240px" placeholder="ex.: casa; sobrado (separe por ;)" value="' + E((o.tipos || []).join('; ')) + '"></label>' + this.P()._listaTipos() : '') + '</div>' +
      (this._homTipos ? '<div class="cdt-cinza" style="font-size:12px">Com os tipos preenchidos, o cálculo “por tipo de imóvel” usa esta fórmula e estes fatores para as amostras desses tipos.</div>' : '') +
      '<div><label>Fórmula<br><textarea id="pgv-fhform" rows="2" maxlength="1000" style="width:100%;font:13px ui-monospace,Consolas,monospace">' + E(o.formula) + '</textarea></label></div>' +
      '<div class="pgv-lin"><button class="cdt-b" id="pgv-fhconf">Conferir a fórmula</button><span id="pgv-fhres" class="cdt-cinza"></span></div>' +
      '<div><b style="font-size:12.5px">Tabelas de fatores</b> <span class="cdt-cinza">(uma linha por categoria; o nome da tabela é o da característica da amostra)</span><div id="pgv-fhfat">' + fat.concat([['', '', '']]).map(linF).join('') + '</div><button class="cdt-b" id="pgv-fhmaisf">＋ linha</button></div>' +
      '<div><b style="font-size:12.5px">Lote paradigma</b><div id="pgv-fhpar">' + par.concat([['', '']]).map(linP).join('') + '</div><button class="cdt-b" id="pgv-fhmaisp">＋ característica</button></div>' +
      '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-fhok">Gravar</button><button class="cdt-b" id="pgv-fhno">Cancelar</button></div></div>';
    const add = (sel, html) => { const d = document.createElement('div'); d.innerHTML = html; el.querySelector(sel).appendChild(d.firstChild); };
    el.querySelector('#pgv-fhmaisf').onclick = () => add('#pgv-fhfat', linF());
    el.querySelector('#pgv-fhmaisp').onclick = () => add('#pgv-fhpar', linP());
    el.querySelector('#pgv-fhno').onclick = () => { el.innerHTML = ''; };
    el.querySelector('#pgv-fhconf').onclick = async () => {
      const out = el.querySelector('#pgv-fhres');
      try { const r = await this.req('POST', '/formula/conferir', { formula: el.querySelector('#pgv-fhform').value }); out.style.color = '#1f6f43'; out.textContent = 'Fórmula certa. Nomes usados: ' + r.nomes.join(', '); }
      catch (e) { out.style.color = '#b23b00'; out.textContent = e.message; }
    };
    const ler = () => {
      const fatores = {}, paradigma = {};
      el.querySelectorAll('[data-fat]').forEach(r => { const i = r.querySelectorAll('input'), t = i[0].value.trim(), c = i[1].value.trim(), v = i[2].value.trim(); if (!t && !c && !v) return; (fatores[t] = fatores[t] || {})[c] = v; });
      el.querySelectorAll('[data-par]').forEach(r => { const i = r.querySelectorAll('input'); if (i[0].value.trim()) paradigma[i[0].value.trim()] = i[1].value.trim(); });
      const corpo = { nome: el.querySelector('#pgv-fhnome').value.trim(), formula: el.querySelector('#pgv-fhform').value, fatores, paradigma };
      if (el.querySelector('#pgv-fhtipos')) corpo.tipos = el.querySelector('#pgv-fhtipos').value.split(';').map(t => t.trim()).filter(Boolean);
      return corpo;
    };
    const depois = async () => { this.P()._s.homs = null; await this._hom(); }, frase = () => 'Homogeneização “' + ler().nome + '” gravada.';
    if (x) return this._auto(el, '#pgv-fhok', '#pgv-fhno', ler, d => this.req('PUT', '/homogeneizacao/' + x.id, d), depois, frase);
    el.querySelector('#pgv-fhok').onclick = async () => {
      const corpo = ler();
      try { await this.req('POST', '/homogeneizacoes', corpo); el.innerHTML = ''; await depois(); this.msg('Homogeneização “' + corpo.nome + '” gravada.'); }
      catch (e) { this.msg(e.message, true); }
    };
  },

  /* outorga onerosa (etapa 5) */
  async _out() {
    const el = document.getElementById('pgv-par'), adm = this._adm(), E = x => this.E(x);
    let r; try { r = await this.req('GET', '/outorga'); } catch (e) { el.innerHTML = this._sem(e); return; }
    if (!r.habilitado) { el.innerHTML = '<div class="cdt-aviso">A outorga onerosa ainda não foi habilitada neste ambiente.</div>'; return; }
    const c = r.config || { formula: '', base_legal: '', observacao: '' };
    el.innerHTML = '<div class="pgv-caixa" id="pgv-fout"><div class="cdt-nota">Fórmula da contrapartida da outorga onerosa do direito de construir, conforme a lei do município (o sistema não traz nenhuma). ' +
      'O laudo da avaliação calcula o valor com ela. O coeficiente de aproveitamento básico e o máximo vêm dos parâmetros da zona (viabilidade). Nomes que a fórmula pode usar: ' +
      r.nomes.map(n => '<b>' + E(n.nome) + '</b> (' + E(n.rotulo) + ')').join(', ') + '. Contas: + − × ÷ ^ ( ) min(a; b) max(a; b).</div>' +
      '<div><label>Fórmula<br><textarea id="pgv-foform" rows="2" maxlength="1000" style="width:100%;font:13px ui-monospace,Consolas,monospace"' + (adm ? '' : ' readonly') + ' placeholder="ex.: area_adquirivel × vu × 0,5">' + E(c.formula || '') + '</textarea></label></div>' +
      '<div class="pgv-lin"><label>Base legal <input type="text" id="pgv-folei" maxlength="500" style="width:360px"' + (adm ? '' : ' readonly') + ' value="' + E(c.base_legal || '') + '"></label>' +
      '<label>Observação <input type="text" id="pgv-foobs" maxlength="1000" style="width:300px"' + (adm ? '' : ' readonly') + ' value="' + E(c.observacao || '') + '"></label></div>' +
      (r.config ? '<div class="cdt-cinza" style="font-size:12px" id="pgv-foquem">Gravada por ' + E(r.config.atualizado_por_email || '') + ' em ' + new Date(r.config.atualizado_em).toLocaleString('pt-BR') + '</div>' : '<div class="cdt-cinza" style="font-size:12px" id="pgv-foquem">Ainda não há fórmula: o laudo mostra o potencial construtivo, mas não o valor da outorga.</div>') +
      (adm ? '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-fook">Gravar</button></div>' : '') + '</div>';
    if (adm) SalvamentoAutomatico.pagina({         // F008: grava sozinha a cada mudança
      raiz: el.querySelector('#pgv-fout'), botao: el.querySelector('#pgv-fook'),
      ler: () => ({ dados: { formula: el.querySelector('#pgv-foform').value, base_legal: el.querySelector('#pgv-folei').value, observacao: el.querySelector('#pgv-foobs').value } }),
      salvar: d => this.req('PUT', '/outorga', d),
      frase: r => { const q = el.querySelector('#pgv-foquem'); if (q && r) q.textContent = 'Gravada por ' + (r.atualizado_por_email || '') + ' em ' + new Date(r.atualizado_em).toLocaleString('pt-BR'); return 'Fórmula da outorga onerosa gravada.'; },
    });
  },

  /* configuração da simulação */
  async _cfg() {
    const el = document.getElementById('pgv-par'), adm = this._adm(), E = x => this.E(x);
    let r; try { r = await this.req('GET', '/config'); } catch (e) { el.innerHTML = this._sem(e); return; }
    const cfg = r.config, ed = cfg.edificacao || {};
    const sel = (id, ent, atual) => {
      const v = atual ? (atual.origem === 'bic' ? 'bic:' + atual.campo : 'atr') : '';
      return '<select id="' + id + '"' + (adm ? '' : ' disabled') + '><option value="">— não usar —</option>' + r.campos[ent].map(c => '<option value="bic:' + E(c.chave) + '"' + (v === 'bic:' + c.chave ? ' selected' : '') + '>BIC: ' + E(c.rotulo) + (c.sensivel ? ' (restrito)' : '') + '</option>').join('') +
        '<option value="atr"' + (v === 'atr' ? ' selected' : '') + '>atributo da feição…</option></select> <input type="text" id="' + id + '-atr" maxlength="60" placeholder="nome do atributo" style="width:130px;' + (v === 'atr' ? '' : 'display:none') + '" value="' + E(v === 'atr' ? atual.campo : '') + '"' + (adm ? '' : ' disabled') + '>';
    };
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">De onde a simulação de IPTU tira cada dado do cadastro: um campo do BIC ou um atributo da feição (carregado pela mesclagem de planilha). ' +
      'Sem o IPTU atual, a simulação mostra só o valor simulado. Campos marcados como restritos só são usados para o administrador e os técnicos responsáveis.</div>' +
      '<table class="pgv-t" id="pgv-tab-cfg"><tbody><tr><th colspan="2">Lote</th></tr><tr><td>IPTU atual (último lançado)</td><td>' + sel('pgv-cfiptu', 'lote', cfg.iptu_atual) + '</td></tr><tr><td>Uso (para a alíquota por uso)</td><td>' + sel('pgv-cfuso', 'lote', cfg.uso) + '</td></tr>' +
      '<tr><th colspan="2">Edificação</th></tr>' + this.CAMPOS_EDIF.map(([k, t]) => '<tr><td>' + t + (k === 'area' ? ' <span class="cdt-cinza">(sem campo: projeção × pavimentos)</span>' : '') + '</td><td>' + sel('pgv-cfe-' + k, 'edificacao', ed[k]) +
        (k === 'idade' ? ' <select id="pgv-cfcomo"' + (adm ? '' : ' disabled') + '><option value="idade"' + ((ed.idade || {}).como !== 'ano' ? ' selected' : '') + '>em anos</option><option value="ano"' + ((ed.idade || {}).como === 'ano' ? ' selected' : '') + '>ano de construção</option></select>' : '') + '</td></tr>').join('') +
      '<tr><th colspan="2">CUB</th></tr><tr><td>Mês de referência padrão</td><td><input type="month" id="pgv-cfref" value="' + E(cfg.cub_referencia || '') + '"' + (adm ? '' : ' disabled') + '></td></tr></tbody></table>' +
      (cfg.atualizado_em ? '<div class="cdt-cinza" style="font-size:12px">Atualizada por ' + E(cfg.atualizado_por_email || '—') + ' em ' + new Date(cfg.atualizado_em).toLocaleString('pt-BR') + '</div>' : '') +
      (adm ? '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-cfok">Gravar configuração</button></div>' : '') + '</div>';
    el.querySelectorAll('select[id^=pgv-cf]').forEach(s => { const i = el.querySelector('#' + s.id + '-atr'); if (i) s.onchange = () => { i.style.display = s.value === 'atr' ? '' : 'none'; }; });
    const fonte = id => { const v = el.querySelector('#' + id).value; if (!v) return null; if (v === 'atr') return { origem: 'atributo', campo: el.querySelector('#' + id + '-atr').value.trim() }; return { origem: 'bic', campo: v.slice(4) }; };
    if (adm) SalvamentoAutomatico.pagina({
      raiz: el.querySelector('.pgv-caixa'), botao: el.querySelector('#pgv-cfok'),
      ler: () => {
        const edificacao = {}; this.CAMPOS_EDIF.forEach(([k]) => { const f = fonte('pgv-cfe-' + k); if (f) edificacao[k] = f; });
        if (edificacao.idade) edificacao.idade_como = el.querySelector('#pgv-cfcomo').value;
        return { dados: { iptu_atual: fonte('pgv-cfiptu'), uso: fonte('pgv-cfuso'), edificacao, cub_referencia: el.querySelector('#pgv-cfref').value } };
      },
      salvar: d => this.req('PUT', '/config', d), frase: () => 'Configuração gravada.',
    });
  },

  /* ── aba Simulação de IPTU ────────────────────────────────────────────── */
  async abaIptu() {
    const P = this.P(), s = P._s, E = x => this.E(x), el = document.getElementById('pgv-corpo');
    if (!s.setores) { try { s.setores = (await P._cad('GET', '/entidades/setores?por=200')).itens; } catch (_) { s.setores = []; } }
    let cfg = null; try { cfg = (await this.req('GET', '/config')).config; } catch (e) { el.innerHTML = this._sem(e); return; }
    const p = s.iptu = s.iptu || { setor_id: null, cub_referencia: cfg.cub_referencia || '', base: '', limite: '', padrao: '', aliquotas: [], edif: true };
    const linA = (a = {}) => '<div class="pgv-lin" data-aliq><input type="text" placeholder="uso" style="width:130px" value="' + E(a.uso || '') + '"><input type="text" placeholder="zona (sigla)" style="width:90px" value="' + E(a.zona || '') + '"><input type="text" placeholder="alíquota %" style="width:80px" value="' + E(a.aliquota || '') + '"></div>';
    el.innerHTML = '<div class="pgv-caixa"><div class="cdt-nota">Simulação com o valor do m² das seções (faces de quadra) e, se cadastrados, o CUB e a depreciação das edificações. <b>Nada é lançado nem gravado.</b> ' +
      'Valor venal = área do lote × valor do m² da seção de frente + CUB × coeficiente × área construída × depreciação. IPTU = valor venal × percentual da base × alíquota; com limite, o sugerido não passa do IPTU atual mais o limite.</div>' +
      (cfg.iptu_atual ? '' : '<div class="cdt-aviso">Não há valor de IPTU atual configurado (aba Parâmetros → Configuração do IPTU): a simulação mostra só o valor simulado, sem comparação nem limite.</div>') +
      '<div class="pgv-lin"><label>Setor <select id="pgv-isetor"><option value="">todo o município</option>' + s.setores.map(x => '<option value="' + x.id + '"' + (p.setor_id === x.id ? ' selected' : '') + '>' + E((x.codigo ? x.codigo + ' — ' : '') + (x.nome || '')) + '</option>').join('') + '</select></label>' +
      '<label>CUB de <input type="month" id="pgv-iref" value="' + E(p.cub_referencia) + '"></label><label><input type="checkbox" id="pgv-iedif"' + (p.edif ? ' checked' : '') + '> avaliar as edificações</label></div>' +
      '<div class="pgv-lin"><label>Base: % do valor venal <input type="text" id="pgv-ibase" style="width:60px" value="' + E(p.base) + '"></label><label>Limite de aumento % <input type="text" id="pgv-ilim" style="width:60px" placeholder="sem limite" value="' + E(p.limite) + '"></label>' +
      '<label>Alíquota padrão % <input type="text" id="pgv-ipad" style="width:60px" value="' + E(p.padrao) + '"></label></div>' +
      '<div><b style="font-size:12.5px">Alíquotas por uso e/ou zona</b> <span class="cdt-cinza">(vale a linha que casa com mais coisas; sem nenhuma, a padrão)</span><div id="pgv-ialiq">' + p.aliquotas.concat([{}]).map(linA).join('') + '</div><button class="cdt-b" id="pgv-imais">＋ linha</button></div>' +
      '<div class="pgv-lin"><button class="cdt-b cdt-pri" id="pgv-isim">Simular</button></div></div><div id="pgv-ires"></div>';
    el.querySelector('#pgv-imais').onclick = () => { const d = document.createElement('div'); d.innerHTML = linA(); el.querySelector('#pgv-ialiq').appendChild(d.firstChild); };
    el.querySelector('#pgv-isim').onclick = () => this.simular();
    if (s.iptuRes && s.iptuRes._chave === JSON.stringify(this._corpoIptu())) this._mostrarIptu(s.iptuRes);
  },
  _corpoIptu() {
    const P = this.P(), p = P._s.iptu, q = id => document.getElementById(id); if (!q('pgv-ibase')) return {};
    p.setor_id = q('pgv-isetor').value ? +q('pgv-isetor').value : null; p.cub_referencia = q('pgv-iref').value; p.edif = q('pgv-iedif').checked;
    p.base = q('pgv-ibase').value.trim(); p.limite = q('pgv-ilim').value.trim(); p.padrao = q('pgv-ipad').value.trim();
    p.aliquotas = [...document.querySelectorAll('#pgv-ialiq [data-aliq]')].map(r => { const i = r.querySelectorAll('input'); return { uso: i[0].value.trim(), zona: i[1].value.trim(), aliquota: i[2].value.trim() }; }).filter(a => a.uso || a.zona || a.aliquota);
    return { setor_id: p.setor_id, cub_referencia: p.cub_referencia || undefined, incluir_edificacoes: p.edif, base_percentual: p.base, limite_aumento: p.limite, aliquota_padrao: p.padrao, aliquotas: p.aliquotas };
  },
  async simular() {
    const corpo = this._corpoIptu(); this.msg('Simulando…');
    try { const r = await this.req('POST', '/iptu/simular', corpo); r._chave = JSON.stringify(corpo); this.P()._s.iptuRes = r; this.msg(''); this._mostrarIptu(r); }
    catch (e) { this.msg('Simulação: ' + e.message, true); }
  },
  _mostrarIptu(r) {
    const E = x => this.E(x), el = document.getElementById('pgv-ires'), t = r.totais, n = (v, c) => this.n(v, c); if (!el) return;
    const dif = t.comparaveis && t.atual_comparaveis > 0 ? (t.sugerido_comparaveis / t.atual_comparaveis - 1) * 100 : null;
    el.innerHTML = (r.avisos.length ? '<div class="cdt-aviso" id="pgv-iavisos">' + r.avisos.map(E).join('<br>') + '</div>' : '') +
      '<div class="pgv-caixa" id="pgv-itot"><b>Resultado' + (r.setor ? ' — setor ' + E(r.setor.nome || r.setor.codigo) : ' — todo o município') + '</b> <span class="cdt-cinza">(simulação; nada foi gravado)</span>' +
      '<table class="pgv-t" style="margin-top:4px"><tbody>' +
      '<tr><td>Lotes</td><td class="n">' + n(t.lotes, 0) + '</td><td>com IPTU simulado</td><td class="n">' + n(t.com_iptu_simulado, 0) + '</td></tr>' +
      '<tr><td>Valor venal (soma)</td><td class="n">R$ ' + n(t.valor_venal) + '</td><td>IPTU simulado (soma)</td><td class="n">R$ ' + n(t.iptu_simulado) + '</td></tr>' +
      '<tr><td>IPTU sugerido (soma)</td><td class="n">R$ ' + n(t.iptu_sugerido) + '</td><td>lotes limitados pelo aumento</td><td class="n">' + n(t.limitados, 0) + '</td></tr>' +
      '<tr><td>Lotes com IPTU atual e sugerido</td><td class="n">' + n(t.comparaveis, 0) + '</td><td>atual → sugerido (soma desses)</td><td class="n">R$ ' + n(t.atual_comparaveis) + ' → R$ ' + n(t.sugerido_comparaveis) + (dif == null ? '' : ' (' + (dif >= 0 ? '+' : '') + n(dif, 1) + '%)') + '</td></tr>' +
      '</tbody></table><div class="pgv-lin"><button class="cdt-b" id="pgv-icsv">⬇ CSV com todos os lotes</button></div></div>' +
      '<div class="pgv-rol"><table class="pgv-t" id="pgv-tab-iptu"><thead><tr><th>Lote</th><th>Área (m²)</th><th>Seção</th><th>R$/m²</th><th>Terreno</th><th>Edificações</th><th>Valor venal</th><th>Alíquota %</th><th>IPTU atual</th><th>IPTU simulado</th><th>IPTU sugerido</th><th>Diferença</th><th>Avisos</th></tr></thead><tbody>' +
      r.itens.slice(0, 300).map(x => '<tr data-id="' + x.id + '"><td>' + E(x.cod_lote || x.inscricao || x.id) + '</td><td class="n">' + n(x.area) + '</td><td>' + E(x.secao || '—') + '</td><td class="n">' + n(x.valor_m2) + '</td><td class="n">' + n(x.valor_terreno) + '</td><td class="n">' + n(x.valor_edificacoes) +
        '</td><td class="n">' + n(x.valor_venal) + '</td><td class="n">' + n(x.aliquota, 2) + '</td><td class="n">' + n(x.iptu_atual) + '</td><td class="n">' + n(x.iptu_simulado) + '</td><td class="n"><b>' + n(x.iptu_sugerido) + '</b>' + (x.limitado ? ' ⤓' : '') + '</td><td class="n">' + n(x.diferenca) +
        '</td><td class="cdt-cinza">' + E(x.avisos.join('; ')) + '</td></tr>').join('') + '</tbody></table></div>' +
      (r.itens.length > 300 ? '<div class="cdt-nota">Mostrados 300 de ' + n(r.itens.length, 0) + ' lotes; todos estão no CSV.</div>' : '') +
      '<div class="cdt-cinza" style="font-size:12px">⤓ = limitado pelo aumento máximo sobre o IPTU atual.</div>';
    el.querySelector('#pgv-icsv').onclick = () => this._csvIptu(r);
  },
  _csvIptu(r) {
    const P = this.P(), d = v => P._dec(v), t = r.totais;
    const lin = [['lote_id', 'cod_lote', 'inscricao', 'area_m2', 'secao', 'testada_m', 'valor_m2', 'uso', 'zona', 'edificacoes', 'valor_terreno', 'valor_edificacoes', 'valor_venal', 'aliquota_pct', 'iptu_atual', 'iptu_simulado', 'iptu_sugerido', 'limitado', 'diferenca', 'avisos']]
      .concat(r.itens.map(x => [x.id, x.cod_lote || '', x.inscricao || '', d(x.area), x.secao || '', d(x.testada), d(x.valor_m2), x.uso || '', x.zona || '', x.edificacoes, d(x.valor_terreno), d(x.valor_edificacoes), d(x.valor_venal), d(x.aliquota), d(x.iptu_atual), d(x.iptu_simulado), d(x.iptu_sugerido), x.limitado ? 'sim' : '', d(x.diferenca), x.avisos.join('; ')]));
    lin.push(['# totais', '', '', '', '', '', '', '', '', '', '', '', d(t.valor_venal), '', d(t.atual_comparaveis), d(t.iptu_simulado), d(t.iptu_sugerido), t.limitados, '', 'IPTU atual somado só nos ' + t.comparaveis + ' lotes com atual e sugerido']);
    lin.push(['# simulação: base ' + d(r.parametros.base_percentual) + '% do valor venal; limite ' + (r.parametros.limite_aumento == null ? 'sem limite' : d(r.parametros.limite_aumento) + '%') + '; CUB ' + (r.cub_referencia || '—') + '; nada foi lançado nem gravado']);
    P._baixar(lin, 'simulacao_iptu_' + P._C()._ibge + '.csv');
  },
};

/**
 * SGA — Chuva diária medida · últimos 30 dias  (src/components/chuvaDiaria.js)
 * Gráfico de barras, dia a dia, + acumulado do MÊS CORRENTE (dia 1º até hoje).
 * Fonte: /api/ana/chuva-municipio/:cod_ibge (telemetria da ANA; a mesma estação
 * do card Rio / Cota quando ela mede chuva e está a até 20 km da sede, senão a
 * mais próxima). Dia sem leitura aparece como "sem dado" — nunca como zero.
 * Sem biblioteca: HTML/CSS (classes cd-* em components.css), com rolagem horizontal.
 */
const ChuvaDiaria = {
  _API: (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com',
  _cache: {},                       // cod_ibge → { ts, dados }
  _TTL: 10 * 60 * 1000,
  _MESES: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],

  _esc(t) { return (typeof Fmt !== 'undefined' && Fmt.esc) ? Fmt.esc(t) : String(t == null ? '' : t); },
  _nome(t) { return (typeof Fmt !== 'undefined' && Fmt.nome) ? Fmt.nome(t) : String(t || ''); },
  _ddmm(iso) { return iso.slice(8, 10) + '/' + iso.slice(5, 7); },

  _msg(texto, comBotao) {
    return '<div class="cd-msg">' + this._esc(texto)
      + (comBotao ? ' <button class="cd-btn" onclick="ChuvaDiaria.recarregar()">Tentar de novo</button>' : '') + '</div>';
  },

  /* dados da API → HTML do bloco (função pura) */
  html(d) {
    if (!d || !Array.isArray(d.dias)) return this._msg('Chuva medida indisponível no momento (fonte: ANA).', true);
    if (!d.estacao || !d.dias.length) return this._msg(d.aviso || 'Sem estação com chuva medida perto da sede.', false);

    const e = d.estacao, mes = d.mes || {}, esc = t => this._esc(t);
    const max = Math.max.apply(null, d.dias.map(x => x.mm || 0).concat([0]));
    const mesRef = mes.ref || '';
    const hoje = d.hoje || d.dias[d.dias.length - 1].data;

    const barras = d.dias.map((x, i) => {
      const semDado = x.mm == null;
      const atual = x.data.slice(0, 7) === mesRef;
      const eHoje = x.data === hoje;
      const altura = semDado ? 100 : (max > 0 ? Math.round(x.mm / max * 1000) / 10 : 0);
      const dataBR = this._ddmm(x.data) + '/' + x.data.slice(0, 4);
      const dica = semDado
        ? dataBR + ': sem dado (nenhuma leitura válida)'
        : dataBR + ': ' + x.mm + ' mm' + (eHoje ? ' (parcial, dia em curso)' : '') + ' · ' + x.leituras + ' leituras';
      const primeiroDoMes = x.data.slice(8, 10) === '01';
      const mostraMes = i === 0 || primeiroDoMes;
      return '<div class="cd-dia' + (atual ? ' cd-atual' : '') + (semDado ? ' cd-sd' : '') + (eHoje ? ' cd-hoje' : '')
        + (primeiroDoMes && i > 0 ? ' cd-vira' : '') + '" title="' + esc(dica) + '">'
        + '<div class="cd-val">' + (semDado ? 's/d' : (x.mm > 0 ? x.mm : '')) + '</div>'
        + '<div class="cd-col"><div class="cd-barra" style="height:' + altura + '%"></div></div>'
        + '<div class="cd-data">' + x.data.slice(8, 10) + '</div>'
        + '<div class="cd-mesr">' + (mostraMes ? this._MESES[+x.data.slice(5, 7) - 1] : '&nbsp;') + '</div>'
        + '</div>';
    }).join('');

    const nomeMes = mesRef ? this._MESES[+mesRef.slice(5, 7) - 1] + '/' + mesRef.slice(0, 4) : '';
    const periodo = mes.inicio ? this._ddmm(mes.inicio) + ' a ' + this._ddmm(mes.fim) : '';
    const semDadoMes = mes.dias_sem_dado
      ? ' · ' + mes.dias_sem_dado + (mes.dias_sem_dado === 1 ? ' dia sem dado' : ' dias sem dado') : '';
    const mesAnt = d.dias[0].data.slice(0, 7) !== mesRef ? this._MESES[+d.dias[0].data.slice(5, 7) - 1] : null;

    return ''
      + '<div class="cd-cab">'
      +   '<div class="cd-cab-esq">'
      +     '<div class="cd-titulo">Chuva diária medida — últimos 30 dias</div>'
      +     '<div class="cd-origem">Estação ' + esc(this._nome(e.nome)) + (e.operadora ? ' (' + esc(e.operadora) + ')' : '')
      +       (e.municipio ? ' — ' + esc(this._nome(e.municipio)) : '')
      +       (e.dist_km != null ? ' · ' + e.dist_km + ' km da sede' : '')
      +       (e.mesma_da_cota ? ' · mesma do card Rio / Cota' : '') + '</div>'
      +   '</div>'
      +   '<div class="cd-mes" title="Soma dos dias ' + esc(periodo) + ' (zera no dia 1º de cada mês)">'
      +     '<div class="cd-mes-rot">Acumulado ' + esc(nomeMes) + '</div>'
      +     '<div class="cd-mes-val">' + (mes.acumulado_mm != null ? mes.acumulado_mm : '—') + '<span class="cd-un"> mm</span></div>'
      +     '<div class="cd-mes-per">' + esc(periodo) + esc(semDadoMes) + '</div>'
      +   '</div>'
      + '</div>'
      + '<div class="cd-rolagem" tabindex="0" role="img" aria-label="Chuva diária dos últimos 30 dias, em milímetros. Total: '
      +   (d.total_30d_mm != null ? d.total_30d_mm : '—') + ' mm.">'
      +   '<div class="cd-barras">' + barras + '</div>'
      + '</div>'
      + '<div class="cd-rodape">'
      +   '<span><i class="cd-leg cd-leg-atual"></i>' + esc(nomeMes.slice(0, 3)) + '</span>'
      +   (mesAnt ? '<span><i class="cd-leg cd-leg-ant"></i>' + mesAnt + '</span>' : '')
      +   '<span><i class="cd-leg cd-leg-sd"></i>sem dado</span>'
      +   '<span>30 dias: <b>' + (d.total_30d_mm != null ? d.total_30d_mm : '—') + ' mm</b></span>'
      +   '<span>Fonte: ANA (telemetria) · dia civil 0h–24h · hoje parcial'
      +     (d.ultima_leitura ? ', até ' + esc(String(d.ultima_leitura).slice(11, 16)) : '') + '</span>'
      + '</div>';
  },

  _pintar(el, dados) {
    el.innerHTML = this.html(dados);
    const rol = el.querySelector('.cd-rolagem');
    if (rol) rol.scrollLeft = rol.scrollWidth;      // abre mostrando os dias mais recentes
  },

  recarregar() {
    if (!this._ultimo) return;
    delete this._cache[this._ultimo.ibge];
    this.montar(this._ultimo.id, this._ultimo.ibge);
  },

  async montar(id, ibge) {
    const el = document.getElementById(id);
    if (!el || !ibge) return;
    this._ultimo = { id, ibge };
    const c = this._cache[ibge];
    if (c) { this._pintar(el, c.dados); if (Date.now() - c.ts < this._TTL) return; }
    else el.innerHTML = this._msg('Carregando chuva medida dos últimos 30 dias…', false);
    try {
      const r = await fetch(this._API + '/api/ana/chuva-municipio/' + ibge, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const dados = await r.json();
      this._cache[ibge] = { ts: Date.now(), dados };
      const alvo = document.getElementById(id);     // a página pode ter sido redesenhada
      if (alvo && this._ultimo.ibge === ibge) this._pintar(alvo, dados);
    } catch (e) {
      console.warn('[ChuvaDiaria]', e.message);
      const alvo = document.getElementById(id);
      // falha na atualização: mantém o gráfico já exibido; sem gráfico → aviso (nunca dado inventado)
      if (alvo && !c && this._ultimo.ibge === ibge) alvo.innerHTML = this.html(null);
    }
  },
};
window.ChuvaDiaria = ChuvaDiaria;

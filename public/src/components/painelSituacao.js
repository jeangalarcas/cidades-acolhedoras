/**
 * SGA — D2 · PAINEL DE SITUAÇÃO  (src/components/painelSituacao.js)
 * Faixa de KPIs estaduais em tempo real (padrão sala de situação).
 * Fontes 100% reais: /api/ana/resumo (banco) + SGA.alertasAtivos (motor local).
 * Cada KPI de chuva/cota traz a estação e a cidade de origem (08/12/2026).
 */
const PainelSituacao = {
  _API: (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com',

  iniciar() {
    this._fixarAbaixoDaBarra();
    this.carregar();
    setInterval(() => this.carregar(), 5 * 60 * 1000);   // atualiza a cada 5 min
  },

  /* Painel em fluxo normal: rola com o conteúdo e NÃO cobre os
     cabeçalhos fixos das páginas (correção do texto oculto). */
  _fixarAbaixoDaBarra() {
    const el = document.getElementById('painel-situacao');
    if (el) {
      // ancora a faixa imediatamente ABAIXO da topbar, no fluxo normal
      // (corrige KPIs escondidos sob a barra do sistema — 19/07/2026)
      const tb = document.querySelector('.topbar');
      if (tb && tb.parentNode && el.previousElementSibling !== tb)
        tb.insertAdjacentElement('afterend', el);
      el.style.cssText = 'position:relative;z-index:150;';
    }
  },

  async carregar() {
    const el = document.getElementById('painel-situacao');
    if (!el) return;
    try {
      const r = await fetch(this._API + '/api/ana/resumo');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      const alertas = Array.isArray(SGA.alertasAtivos) ? SGA.alertasAtivos.length : 0;
      const corAlerta = alertas > 0 ? 'var(--red)' : 'var(--green-light)';
      const F = window.Fmt || {}, esc = F.esc || (t => t), nome = F.nome || (t => t || '');
      // 4ª linha (texto menor): de onde vem o número — estação, cidade e fonte
      const kpi = (rotulo, valor, sub, cor, origem) => `
        <div class="ps-kpi">
          <div style="font-size:9px;font-weight:700;letter-spacing:.8px;color:var(--text-3);
                      text-transform:uppercase">${rotulo}</div>
          <div style="font-size:24px;font-weight:800;font-family:var(--mono);
                      color:${cor || 'var(--text)'}">${valor}</div>
          <div style="font-size:10px;color:var(--text-2)">${sub || ''}</div>
          ${origem ? `<div class="ps-origem">${origem}</div>` : ''}
        </div>`;
      const un = (t) => '<span style="font-size:12px"> ' + t + '</span>';

      // Chuva máx: acumulado de 24 h da rede CEMADEN, com a estação e a cidade
      const ch = d.chuva_max;
      const kpiChuva = (ch && ch.mm != null)
        ? kpi('Chuva máx (' + (ch.janela || '24h') + ')', ch.mm + un('mm'),
              ch.estacao ? esc(nome(ch.estacao)) + (ch.municipio ? ' — ' + esc(nome(ch.municipio)) : '') : 'estação não informada',
              'var(--blue)', 'acumulado de 24 h · rede ' + esc(ch.rede || 'CEMADEN'))
        : kpi('Chuva máx (24h)', '—', 'sem leitura da rede CEMADEN', 'var(--text-3)');

      // Maior cota = régua mais perto da cota de inundação OFICIAL (% do limiar)
      const cc = d.cota_critica;
      const corPct = !cc ? 'var(--text-3)' : cc.pct_inundacao >= 100 ? 'var(--red)' : cc.pct_inundacao >= 70 ? 'var(--amber)' : 'var(--green-light)';
      const kpiCota = cc
        ? kpi('Maior cota (% do limiar)', cc.cota_m + un('m'),
              '<b style="color:' + corPct + '">' + cc.pct_inundacao + '%</b> da cota de inundação (' + cc.inundacao_m + ' m)',
              corPct,
              esc(nome(cc.estacao)) + (cc.rio ? ' · ' + esc(nome(cc.rio)) : '') + (cc.municipio ? ' — ' + esc(nome(cc.municipio)) : '')
                + ' · limiar SGB/SACE' + (cc.medido_em && window.DataService ? ' · medido ' + DataService.fmtQuando(cc.medido_em) : ''))
        : kpi('Maior cota (% do limiar)', '—', 'sem régua ativa com limiar oficial', 'var(--text-3)');

      el.innerHTML = `
        <div class="ps-linha">
          ${kpi('Alertas ativos', alertas, alertas ? 'município ativo' : 'nenhum alerta em curso', corAlerta)}
          ${kpi('Estações ativas', d.estacoes_ativas + '<span style="font-size:12px;color:var(--text-3)">/' + d.telemetricas + '</span>', 'transmitindo · últimas 12h', 'var(--green-light)')}
          ${kpi('Municípios monitorados', d.municipios_monitorados, 'com estação ativa agora')}
          ${kpiChuva}
          ${kpiCota}
        </div>`;
    } catch (e) {
      el.innerHTML = '';   // painel some em falha — nunca mostra número inventado
      console.warn('[PainelSituacao]', e.message);
    }
  },
};
window.PainelSituacao = PainelSituacao;
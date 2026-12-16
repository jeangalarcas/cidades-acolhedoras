/**
 * SGA — Fluxo de Decisão
 */
const FluxoPage = {
  render() {
    // Modelo de referência do protocolo. NÃO representa evento em curso:
    // nenhuma etapa é marcada como concluída e não há números de envio.
    const etapas = [
      { n:1, titulo:'Detecção',               icone:'📡', status:'pending',
        desc:'Régua, pluviômetro ou aviso oficial ultrapassa o limiar cadastrado.',
        checklist:['Cota do rio × limiar oficial SGB/SACE','Chuva acumulada (CEMADEN/ANA)','Aviso do INMET para o município'] },
      { n:2, titulo:'Validação técnica',      icone:'🔎', status:'pending',
        desc:'O operador confere a leitura na fonte oficial antes de qualquer emissão.',
        checklist:['Leitura confirmada na fonte','Horário da medição conferido','Tendência do rio (subindo/descendo)'] },
      { n:3, titulo:'Registro do alerta',     icone:'🔔', status:'pending',
        desc:'O alerta entra na trilha de auditoria (COBRADE) com nível, fonte e horário.',
        checklist:['Nível na escala DC-RS','Fonte e horário registrados','Defesa Civil municipal comunicada'] },
      { n:4, titulo:'Aviso à população',      icone:'📣', status:'pending',
        desc:'Feito pelos canais oficiais da Defesa Civil. O SGA ainda não envia mensagens.',
        checklist:['Canais oficiais da Defesa Civil','Rádio e imprensa locais','Envio pelo SGA: não implantado'] },
      { n:5, titulo:'Ação da Defesa Civil',   icone:'🛡', status:'pending',
        desc:'Decisão da autoridade municipal conforme o plano de contingência (PLANCON).',
        checklist:['Plano de contingência','Equipes de campo','Serviços de emergência'] },
      { n:6, titulo:'Evacuação assistida',    icone:'🚌', status:'pending',
        desc:'Prioridade a idosos, pessoas com deficiência e áreas de risco mapeadas.',
        checklist:['Rotas de saída','Transporte','Rede socioassistencial (CRAS/SUAS)'] },
      { n:7, titulo:'Ativação de abrigos',    icone:'🏠', status:'pending',
        desc:'Locais listados em "Abrigos e Rotas", a confirmar pela Defesa Civil.',
        checklist:['Abrigos confirmados','Vagas e insumos','Registro das famílias acolhidas'] },
    ];

    return `
    <div class="page" id="p-fluxo">
      <div class="page-header">
        <div>
          <div class="page-title">Fluxo de Decisão</div>
          <div class="page-sub">Protocolo de 7 etapas · modelo de referência — não representa evento em curso</div>
        </div>
        <div class="page-actions">
          <span class="pill pill-gray">Modelo de referência</span>
        </div>
      </div>
      <div class="page-body">
        ${etapas.map(e => `
          <div class="card" style="border-left:4px solid ${
            e.status==='done'?'var(--green-light)':e.status==='active'?'var(--red)':'var(--border)'
          }">
            <div class="card-header">
              <div class="card-title">
                <span style="font-size:18px">${e.icone}</span>
                Etapa ${e.n}: ${e.titulo}
                <span class="pill ${e.status==='done'?'pill-green':e.status==='active'?'pill-red':'pill-gray'}" style="margin-left:6px">
                  ${e.status==='done'?'Concluído':e.status==='active'?'Em andamento':'Etapa do protocolo'}
                </span>
              </div>
            </div>
            <div class="card-body">
              <p style="font-size:12px;color:var(--text-2);margin-bottom:8px">${e.desc}</p>
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                ${e.checklist.map(c => `
                  <span style="font-size:11px;padding:3px 8px;background:var(--bg);border-radius:6px;
                               color:${c.includes('✓')?'var(--green-mid)':'var(--text-3)'}">${c}</span>
                `).join('')}
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>`;
  },
};
window.FluxoPage = FluxoPage;


/**
 * SGA — Sensores & IoT
 */
const SensoresPage = {
  render() {
    const hidro  = SGA.sensoresHidro  || [];
    const pluvio = SGA.sensoresPluvio || [];
    const solo   = SGA.sensoresSolo   || [];
    const totalSensores = hidro.length + pluvio.length + solo.length;
    const info = SGA.sensoresInfo || {};
    const sub = info.bacia
      ? `Bacia ${info.bacia} · ${info.exibFlu}${info.totalFlu > info.exibFlu ? ' de ' + info.totalFlu : ''} réguas · `
        + `${info.exibPlu}${info.totalPlu > info.exibPlu ? ' de ' + info.totalPlu : ''} pluviômetros ANA`
      : 'LoRaWAN + 4G · Atualização a cada 5 min';
    return `
    <div class="page" id="p-sensores">
      <div class="page-header">
        <div>
          <div class="page-title">Sensores & IoT</div>
          <div class="page-sub">${sub}</div>
        </div>
        <div class="page-actions">
          <span class="pill pill-gray">${totalSensores} listados</span>
        </div>
      </div>
      <div class="page-body">

        <div class="tab-row">
          <button class="tab-btn active" onclick="SensoresPage._tab(this,'s-hidro')">💧 Réguas Hidrológicas</button>
          <button class="tab-btn" onclick="SensoresPage._tab(this,'s-pluvio')">🌧 Pluviômetros</button>
          <button class="tab-btn" onclick="SensoresPage._tab(this,'s-solo')">🌱 Solo & Encostas</button>
        </div>

        <!-- RÉGUAS -->
        <div id="s-hidro">
          <div class="g3">
            ${hidro.map(s => `
              <div class="sensor-card" style="border-left:3px solid ${s.col||'var(--border)'}">
                <div class="sc-name">${s.id} — ${s.local}</div>
                ${s.cota != null ? `
                  <div><span class="sc-value" style="color:${s.col}">${s.cota}</span><span class="sc-unit">m</span>${s.tend ? `
                    <span title="Δ ${s.tend.delta} em ${s.tend.horas}h" style="font-size:20px;font-weight:800;margin-left:6px;color:${s.tend.cor}">${s.tend.seta}</span>` : ''}</div>
                  <div class="sc-sub">${s.tend ? `Δ ${s.tend.horas}h: <b style="color:${s.tend.cor}">${s.tend.delta}</b> · ` : ''}Taxa: ${s.taxa}</div>
                  <div class="sc-sub"><span class="pill ${s.status==='Crítico'?'pill-red':s.status==='Alto'?'pill-amber':s.status==='Offline'?'st-off':'st-on'}">${s.status}</span></div>
                  <div class="sc-bar"><div class="sc-fill ${s.status==='Crítico'?'sc-fill-err':s.status==='Alto'?'sc-fill-warn':'sc-fill-ok'}"
                    style="width:${Math.min(s.cota/8*100,100)}%"></div></div>
                  <div class="sparkline" id="sp-${s.id.toLowerCase().replace('-','')}"></div>
                ` : `<div class="sc-sub"><span class="pill st-off">Offline</span></div>`}
              </div>
            `).join('')}
          </div>
        </div>

        <!-- PLUVIÔMETROS -->
        <div id="s-pluvio" style="display:none">
          <div class="g3">
            ${pluvio.map(s => `
              <div class="sensor-card" style="border-left:3px solid ${s.col}">
                <div class="sc-name">${s.id} — ${s.local}</div>
                <div><span class="sc-value" style="color:${s.col}">${s.mmh}</span><span class="sc-unit">mm/h</span></div>
                <div class="sc-sub">Acum. 6h: ${s.acum6h}mm${s.acum24h != null ? ' · 24h: ' + s.acum24h + 'mm' : ''}</div>
                ${s.medidoEm ? `<div class="sc-sub">Última medição: ${s.medidoEm}</div>` : ''}
                <div class="sc-sub"><span class="pill ${s.status==='Crítico'?'pill-red':s.status==='Alto'?'pill-amber':s.status==='Offline'?'st-off':'st-on'}">${s.status}</span></div>
                <div class="sc-bar"><div class="sc-fill ${s.status==='Crítico'?'sc-fill-err':s.status==='Alto'?'sc-fill-warn':'sc-fill-ok'}"
                  style="width:${Math.min(s.mmh/150*100,100)}%"></div></div>
                <div class="sparkline" id="sp-${s.id.toLowerCase().replace('-','')}"></div>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- SOLO -->
        <div id="s-solo" style="display:none">
          <div class="g3">
            ${solo.map(s => `
              <div class="sensor-card" style="border-left:3px solid ${s.status==='Crítico'?'var(--red)':s.status==='Alto'?'var(--amber)':'var(--green-light)'}">
                <div class="sc-name">${s.id} — ${s.local}</div>
                <div><span class="sc-value" style="color:${s.status==='Crítico'?'var(--red)':s.status==='Alto'?'var(--amber)':'var(--green-mid)'}">${s.valor}</span><span class="sc-unit">${s.unidade}</span></div>
                <div class="sc-sub">${s.tipo} · Limiar: ${s.limiar}${s.unidade}</div>
                <div class="sc-sub"><span class="pill ${s.status==='Crítico'?'pill-red':s.status==='Alto'?'pill-amber':'pill-green'}">${s.status}</span></div>
                <div class="sc-bar"><div class="sc-fill ${s.status==='Crítico'?'sc-fill-err':s.status==='Alto'?'sc-fill-warn':'sc-fill-ok'}"
                  style="width:${Math.min(s.valor/s.limiar*80,100)}%"></div></div>
              </div>
            `).join('')}
          </div>
        </div>

      </div>
    </div>`;
  },

  _tab(btn, id) {
    document.querySelectorAll('#p-sensores .tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    ['s-hidro','s-pluvio','s-solo'].forEach(i => {
      const el = document.getElementById(i);
      if (el) el.style.display = i === id ? '' : 'none';
    });
    setTimeout(() => SparklineUtils.renderAll(), 100);
  },
};
window.SensoresPage = SensoresPage;


/**
 * SGA — Integrações
 */
const IntegracoesPage = {
  _integracoes: [
    { nome:'ANA HidroWebService', tipo:'Hidrologia',  tag:'ds-ana',  status:'g', desc:'2.994 estações RS · cota/chuva/vazão ao vivo · token automático (60min)' },
    { nome:'CEMADEN — PED',       tipo:'Pluviometria',tag:'ds-cem',  status:'g', desc:'Pluviômetros oficiais · acumulados 1h–120h por município · token automático (4h)' },
    { nome:'Open-Meteo',          tipo:'Previsão',    tag:'ds-new',  status:'g', desc:'Previsão horária por coordenada do município · ECMWF+GFS' },
    { nome:'INMET',               tipo:'Meteorologia',tag:'ds-inmet',status:'g', desc:'Estações meteorológicas automáticas · condição atual do município' },
    { nome:'MI Social / SAGI',    tipo:'Social',      tag:'ds-cad',  status:'g', desc:'CadÚnico, Bolsa Família e BPC · 497 municípios' },
    { nome:'CadSUAS',             tipo:'Social',      tag:'ds-ibge', status:'g', desc:'CRAS · CREAS · unidades de acolhimento (rede socioassistencial)' },
    { nome:'IBGE',                tipo:'Territorial', tag:'ds-ibge', status:'g', desc:'Malha municipal e centroides oficiais dos 497 municípios' },
    { nome:'OpenStreetMap',       tipo:'Cartografia', tag:'ds-osm',  status:'g', desc:'Mapa base do sistema (tiles OSM)' },
    { nome:'CPRM GeoSGB',         tipo:'Geologia',    tag:'ds-cprm', status:'g', desc:'Setorização de Risco Geológico — serviço oficial ArcGIS do SGB (camada "Setores de risco" do mapa)' },
  ],

  render() {
    return `
    <div class="page" id="p-integracoes">
      <div class="page-header">
        <div>
          <div class="page-title">Integrações de Dados</div>
          <div class="page-sub">${this._integracoes.length} fontes configuradas · esta tela não monitora o estado de cada fonte</div>
        </div>
        <div class="page-actions">
          <span class="pill pill-gray">${this._integracoes.length} fontes</span>
        </div>
      </div>
      <div class="page-body">
        <div class="g3">
          ${this._integracoes.map(i => `
            <div class="int-card ${i.status === 'y' ? 'warn' : 'active'}">
              <div class="int-head">
                <span class="int-name">${i.nome}</span>
              </div>
              <div class="int-desc">${i.desc}</div>
              <div>
                <span class="int-tag ds-badge ${i.tag}">${i.tipo}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>`;
  },
};
window.IntegracoesPage = IntegracoesPage;


/**
 * SGA — ANA HidroWeb
 */
const HidroWebPage = {
  render() {
    const estacoes = SGA.estacoesANA || [];
    const b = (window.SGA && SGA.config && SGA.config.baciaAtiva) || null;
    return `
    <div class="page" id="p-hidroweb">
      <div class="page-header">
        <div>
          <div class="page-title">ANA HidroWeb</div>
          <div class="page-sub">${estacoes.length} estaç${estacoes.length === 1 ? 'ão' : 'ões'} fluviométrica${estacoes.length === 1 ? '' : 's'} · ${b ? 'Bacia ' + b.nome : 'Município ativo'}</div>
        </div>
        <div class="page-actions">
          <span class="ds-badge ds-ana">HidroWeb API</span>
        </div>
      </div>
      <div class="page-body">
        <div class="g2">
          ${estacoes.map((e,i) => `
            <div class="card">
              <div class="card-header">
                <div class="card-title">💧 ${e.nome}</div>
                <span class="pill ${e.status==='Crítico'?'pill-red':e.status==='Alto'?'pill-amber':e.status==='Atenção'?'pill-amber':e.status==='Offline'?'st-off':'st-on'}">${e.status}</span>
              </div>
              <div class="card-body">
                <div class="g2" style="margin-bottom:8px">
                  <div>
                    <div style="font-size:10px;color:var(--text-3)">COTA ATUAL</div>
                    <div style="font-size:24px;font-weight:800;font-family:var(--mono);color:${e.status==='Crítico'?'var(--red)':e.status==='Alto'?'var(--amber)':'var(--green-mid)'}">${e.cota}m</div>
                  </div>
                  <div>
                    <div style="font-size:10px;color:var(--text-3)">VARIAÇÃO${e.janela ? ' (' + e.janela + ')' : ''}</div>
                    <div style="font-size:20px;font-weight:700;font-family:var(--mono);color:${(e.variacao||'').startsWith('+')?'var(--amber)':(e.variacao||'').startsWith('-')?'var(--green-mid)':'var(--text-3)'}">${e.variacao}</div>
                  </div>
                </div>
                <div class="metric-row"><span class="mr-label">Rio</span><span class="mr-value">${e.rio}</span></div>
                <div class="metric-row"><span class="mr-label">Código ANA</span><span class="mr-value mono">${e.cod}</span></div>
                <div class="metric-row"><span class="mr-label">Nível normal</span><span class="mr-value">${e.normal}m</span></div>
                <div class="metric-row"><span class="mr-label">Vazão</span><span class="mr-value">${e.vazao} m³/s</span></div>
                <div style="margin-top:8px;height:30px;display:flex;align-items:flex-end;gap:2px" id="hw-${i}">
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>`;
  },
};
window.HidroWebPage = HidroWebPage;


/**
 * SGA — Geodados & Sistemas Sociais
 */
const GeodadosPage = {
  render() {
    // Blindagem: SGA.social e seus sub-objetos podem não vir populados
    // para todos os municípios. Sem isto, o acesso direto a .toLocaleString()
    // em valor undefined derruba toda a renderização (tela branca).
    const social   = SGA.social || {};
    const cadunico = social.cadunico || {};
    const suas     = social.suas     || {};
    const samu     = social.samu     || {};

    const fmt = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR'));
    const val = (v) => (v == null ? '—' : v);
    // Estes números são CADASTRADOS na tabela de municípios do SGA (não há integração
    // automática com CadÚnico, SUAS ou SAMU): a tela diz isso e mostra a data.
    const dt = social.atualizado_em ? new Date(social.atualizado_em) : null;
    const quando = dt && !isNaN(dt) ? dt.toLocaleDateString('pt-BR') : 'data não registrada';
    const aviso = `<div style="font-size:10px;color:var(--text-3);margin-top:8px">Valor cadastrado no SGA · atualizado em ${quando} · não é integração em tempo real</div>`;

    return `
    <div class="page" id="p-geodados">
      <div class="page-header">
        <div>
          <div class="page-title">Geodados & Sistemas Sociais</div>
          <div class="page-sub">CadÚnico · SUAS · SAMU · CPRM · IBGE</div>
        </div>
      </div>
      <div class="page-body">
        <div class="g3">
          <!-- CadÚnico -->
          <div class="card">
            <div class="card-header"><div class="card-title"><span class="ds-badge ds-cad">CadÚnico</span> Famílias</div></div>
            <div class="card-body">
              <div class="metric-row"><span class="mr-label">Em área de risco</span><span class="mr-value" style="color:var(--red)">${fmt(cadunico.familias_risco)}</span></div>
              <div class="metric-row"><span class="mr-label">Bolsa Família</span><span class="mr-value">${fmt(cadunico.bolsa_familia)}</span></div>
              <div class="metric-row"><span class="mr-label">PCDs e Idosos</span><span class="mr-value" style="color:var(--amber)">${fmt(cadunico.pcds_idosos)}</span></div>
              <div class="metric-row"><span class="mr-label">Crianças</span><span class="mr-value">${fmt(cadunico.criancas)}</span></div>
              ${aviso}
            </div>
          </div>
          <!-- SUAS -->
          <div class="card">
            <div class="card-header"><div class="card-title"><span class="ds-badge ds-suas">SUAS</span> Rede Socioass.</div></div>
            <div class="card-body">
              <div class="metric-row"><span class="mr-label">CRAS</span><span class="mr-value">${val(suas.cras)}</span></div>
              <div class="metric-row"><span class="mr-label">CREAS</span><span class="mr-value">${val(suas.creas)}</span></div>
              <div class="metric-row"><span class="mr-label">Acolhimento</span><span class="mr-value">${val(suas.acolhimento)}</span></div>
              <div class="metric-row"><span class="mr-label">Vagas totais</span><span class="mr-value">${fmt(suas.vagas)}</span></div>
              <div class="metric-row"><span class="mr-label">Profissionais SUAS</span><span class="mr-value">${fmt(suas.assistentes)}</span></div>
              ${aviso}
            </div>
          </div>
          <!-- SAMU -->
          <div class="card">
            <div class="card-header"><div class="card-title"><span class="ds-badge ds-samu">SAMU/CAD</span> Emergência</div></div>
            <div class="card-body">
              <div class="metric-row"><span class="mr-label">Viaturas SAMU</span><span class="mr-value">${val(samu.viaturas)}</span></div>
              <div class="metric-row"><span class="mr-label">Equipes Bombeiros</span><span class="mr-value">${val(samu.equipes_bombeiros)}</span></div>
              <div class="metric-row"><span class="mr-label">Ocorrências (cadastrado)</span><span class="mr-value" style="color:var(--amber)">${val(samu.ocorrencias)}</span></div>
              <div class="metric-row"><span class="mr-label">TMR médio</span><span class="mr-value">${val(samu.tmr_min)}min</span></div>
              <div class="metric-row"><span class="mr-label">Resgates (cadastrado)</span><span class="mr-value">${val(samu.resgates_24h)}</span></div>
              ${aviso}
            </div>
          </div>
        </div>
      </div>
    </div>`;
  },
};
window.GeodadosPage = GeodadosPage;


/**
 * SGA — Análise Preditiva (Índice Heurístico Transparente)
 * ───────────────────────────────────────────────────────────────────────────
 * HONESTIDADE: não existe modelo treinado neste sistema. Esta página calcula,
 * AO VIVO e no navegador, um índice heurístico de pesos fixos sobre dados
 * oficiais (Open-Meteo, CEMADEN/PED, ANA + limiares SGB/SACE) e mostra cada
 * componente com valor bruto, fonte, horário e contribuição — auditável.
 * Sinais sem dado NÃO pontuam: os pesos são renormalizados e isso fica dito.
 */
const IAPage = {
  PESOS: { prev24: 30, prob24: 10, obs24: 25, cota: 30, tendencia: 5 },

  render() {
    return `
    <div class="page" id="p-ia">
      <div class="page-header">
        <div>
          <div class="page-title">Análise Preditiva — Índice Heurístico</div>
          <div class="page-sub">Fórmula aberta sobre dados oficiais · sem modelo treinado · Open-Meteo + CEMADEN + ANA/SGB</div>
        </div>
        <div class="page-actions">
          <span class="ds-badge ds-ai">100% auditável</span>
        </div>
      </div>
      <div class="page-body">
        <div class="g2">
          <div class="card">
            <div class="card-header"><div class="card-title">📊 Índice do município ativo — calculado agora</div></div>
            <div class="card-body" id="ia-calc">
              <div style="font-size:12px;color:var(--text-3);padding:8px">
                Selecione um município para calcular o índice ao vivo.
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><div class="card-title">🧭 Método & limitações — leia antes de usar</div></div>
            <div class="card-body" style="font-size:12px;color:var(--text-2);line-height:1.75">
              <p style="margin:0 0 8px"><b style="color:var(--text-1)">O que é:</b> uma heurística de pesos fixos
                (chuva prevista 24h ${this.PESOS.prev24}% · probabilidade de chuva ${this.PESOS.prob24}% ·
                chuva observada 24h ${this.PESOS.obs24}% · cota vs limiar oficial ${this.PESOS.cota}% ·
                tendência da régua ${this.PESOS.tendencia}%). Cada componente aparece ao lado com valor bruto,
                fonte e horário — a conta inteira é auditável nesta tela.</p>
              <p style="margin:0 0 8px"><b style="color:var(--text-1)">O que NÃO é:</b> não há rede neural nem modelo
                estatístico treinado. Os rótulos "LSTM", "acurácia" e "F1" de versões anteriores eram aspiracionais
                e foram removidos. O "risco base (protótipo)" dos municípios (classes Crítico, Alto…) usa valores sintéticos
                e não deve orientar decisão operacional; o "Índice de risco agora" do painel é outra heurística, com dados de agora.</p>
              <p style="margin:0 0 8px"><b style="color:var(--text-1)">Fontes:</b> previsão Open-Meteo (ECMWF+GFS) por
                coordenada da sede; chuva observada CEMADEN/PED; cota e tendência ANA HidroWeb na estação telemétrica
                mais próxima; limiares oficiais SGB/SACE quando publicados.</p>
              <p style="margin:0"><b style="color:var(--text-1)">Limitações:</b> pesos definidos por julgamento, sem
                calibração estatística nem validação histórica; chuva prevista não é vazão; a estação mais próxima
                pode estar a quilômetros da sede (a distância é exibida); sinais indisponíveis não pontuam e os pesos
                são renormalizados — o índice fica menos informativo e isso é sinalizado.</p>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  },

  async carregar() {
    const alvo = document.getElementById('ia-calc');
    if (!alvo) return;
    const m = SGA.config.municipioAtivo;
    if (!m || !m.cod_ibge) {
      alvo.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:8px">Selecione um município para calcular o índice ao vivo.</div>';
      return;
    }
    alvo.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:8px">Calculando para <b>' + m.nome + '</b> — consultando Open-Meteo, CEMADEN e ANA…</div>';

    const api = (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com';
    const jfetch = u => fetch(api + u).then(r => r.json()).catch(() => null);
    const [cota, prev, acum] = await Promise.all([
      jfetch('/api/ana/cota-municipio/' + m.cod_ibge),
      jfetch('/api/municipio/' + m.cod_ibge + '/previsao'),
      jfetch('/api/cemaden/acumulados?ibge=' + m.cod_ibge),
    ]);

    // tendência da mesma régua usada na cota (Δ na janela de 6h)
    let delta6 = null;
    if (cota && cota.cod_estacao) {
      const s = await jfetch('/api/ana/serie/' + cota.cod_estacao + '?range=HORA_6');
      const ls = (s && s.leituras) || [];
      if (ls.length >= 2) {
        const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
        const p = num(ls[0].Cota_Adotada), u = num(ls[ls.length - 1].Cota_Adotada);
        if (p != null && u != null) delta6 = (u - p) / 100;   // cm → m
      }
    }

    // ── componentes: {rotulo, bruto, fonte, frac 0-1 ou null(sem dado), peso}
    const P = this.PESOS, comp = [];
    const d = (prev && prev.daily) || {};
    const prev24 = Array.isArray(d.precipitation_sum) ? d.precipitation_sum[0] : null;
    comp.push({ rotulo: 'Chuva prevista 24h', peso: P.prev24,
      bruto: prev24 != null ? prev24.toFixed(1) + ' mm' : null,
      fonte: 'Open-Meteo (agora)', frac: prev24 != null ? Math.min(prev24 / 80, 1) : null });

    const prob24 = Array.isArray(d.precipitation_probability_max) ? d.precipitation_probability_max[0] : null;
    comp.push({ rotulo: 'Prob. máx. de chuva 24h', peso: P.prob24,
      bruto: prob24 != null ? prob24 + '%' : null,
      fonte: 'Open-Meteo (agora)', frac: prob24 != null ? prob24 / 100 : null });

    const acums = Array.isArray(acum) ? acum.filter(a => a.acc24hr != null) : [];
    const obs24 = acums.length ? Math.max(...acums.map(a => a.acc24hr)) : null;
    comp.push({ rotulo: 'Chuva observada 24h', peso: P.obs24,
      bruto: obs24 != null ? obs24.toFixed(1) + ' mm (máx. entre ' + acums.length + ' estações)' : null,
      fonte: obs24 != null ? 'CEMADEN/PED' : 'CEMADEN — sem estação no município',
      frac: obs24 != null ? Math.min(obs24 / 80, 1) : null });

    const NIVEIS = { normalidade: 0, atencao: 0.5, alerta: 0.8, inundacao: 1 };
    const temRef = cota && cota.referencia && (cota.referencia.alerta_m != null || cota.referencia.inundacao_m != null);
    const nivRef = cota && cota.nivel_referencia;
    comp.push({ rotulo: 'Cota vs limiar oficial', peso: P.cota,
      bruto: cota && cota.cota_m != null
        ? cota.cota_m + ' m · ' + (temRef ? 'nível: ' + nivRef : 'régua sem limiar SGB')
        : null,
      fonte: cota && cota.cota_m != null
        ? (cota.nome || cota.cod_estacao) + ' (' + (cota.dist_km != null ? cota.dist_km + ' km da sede' : '?') + ') · ANA + SGB/SACE · medição ' + (cota.medido_em || '—')
        : 'ANA — sem leitura',
      frac: (cota && cota.cota_m != null && temRef && NIVEIS[nivRef] != null) ? NIVEIS[nivRef] : null });

    comp.push({ rotulo: 'Tendência da régua (6h)', peso: P.tendencia,
      bruto: delta6 != null ? (delta6 > 0 ? '+' : '') + delta6.toFixed(2) + ' m' : null,
      fonte: 'ANA HidroWeb (janela 6h)',
      frac: delta6 != null ? (delta6 > 0.02 ? 1 : delta6 < -0.02 ? 0 : 0.2) : null });

    // ── índice: soma das contribuições / pesos disponíveis (renormalizado)
    const disp = comp.filter(c => c.frac != null);
    const pesoDisp = disp.reduce((s, c) => s + c.peso, 0);
    const indice = pesoDisp ? Math.round(disp.reduce((s, c) => s + c.frac * c.peso, 0) / pesoDisp * 100) : null;
    const nivel = indice == null ? ['—', 'var(--text-3)']
      : indice >= 70 ? ['Crítico', 'var(--red)'] : indice >= 50 ? ['Alto', 'var(--red)']
      : indice >= 30 ? ['Médio-Alto', 'var(--amber)'] : indice >= 15 ? ['Médio', 'var(--amber)']
      : ['Baixo', 'var(--green-mid)'];

    alvo.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:10px">
        <div style="font-size:34px;font-weight:800;font-family:var(--mono);color:${nivel[1]}">${indice != null ? indice : '—'}<span style="font-size:16px">/100</span></div>
        <div>
          <div style="font-weight:700;color:${nivel[1]}">${nivel[0]}</div>
          <div style="font-size:11px;color:var(--text-3)">${m.nome} · calculado às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} no seu navegador</div>
        </div>
      </div>
      ${comp.map(c => `
        <div class="metric-row" title="${c.fonte}">
          <span class="mr-label">${c.rotulo} <span style="opacity:.6">(peso ${c.peso})</span></span>
          <span class="mr-value">${c.frac != null
            ? (c.bruto || '—') + ' → <b>' + (c.frac * c.peso).toFixed(1) + ' pt</b>'
            : '<span style="color:var(--text-3)">sem dado — não pontua</span>'}</span>
        </div>
        <div style="font-size:10px;color:var(--text-3);margin:-2px 0 6px">${c.fonte}</div>
      `).join('')}
      <div style="font-size:11px;color:var(--text-3);margin-top:8px;border-top:1px solid var(--border);padding-top:8px">
        ${pesoDisp < 100 ? '⚠ Apenas ' + pesoDisp + ' de 100 pontos de peso têm dado disponível — índice renormalizado e menos informativo. ' : ''}
        Heurística transparente — não é previsão de modelo treinado. Confirme sempre nos boletins oficiais (SGB/SACE · Defesa Civil).
      </div>`;
  },
};
window.IAPage = IAPage;


/**
 * SGA — Abrigos & Rotas
 */
/**
 * SGA — Abrigos & Rotas (locais REAIS via OpenStreetMap)
 * ───────────────────────────────────────────────────────────────────────────
 * HONESTIDADE: não inventamos capacidade nem ocupação. Esta página lista
 * LOCAIS CANDIDATOS a abrigo (escolas, ginásios, centros comunitários e
 * abrigos já mapeados) vindos do OpenStreetMap, com distância real e link
 * de navegação. A designação e ativação de abrigos é ato da Defesa Civil.
 *
 * ARQUITETURA (v2): a fonte primária é uma BASE ESTÁTICA estadual
 * (/data/geo/abrigos_rs.geojson — 4.751 locais nomeados extraídos do OSM
 * via Geofabrik em 20/07/2026, já com código IBGE do município). Carrega
 * instantâneo, sem depender dos servidores públicos Overpass, que ficam
 * como ATUALIZAÇÃO OPCIONAL ("ao vivo") via botão.
 */
const AbrigosPage = {
  _cacheIbge: null, _locais: null, _base: null, _fonte: '',
  _BASE_URL: '/data/geo/abrigos_rs.geojson',
  _BASE_DATA: '20/07/2026',
  _MIRRORS: ['https://overpass-api.de/api/interpreter',
             'https://overpass.kumi.systems/api/interpreter',
             'https://overpass.private.coffee/api/interpreter'],
  _TIMEOUT_MS: 20000,   // por espelho — sem isso, um espelho pendurado trava tudo
  _TTL_MS: 24 * 3600e3, // cache por município no sessionStorage (só p/ modo ao vivo)

  render() {
    return `
    <div class="page" id="p-abrigos">
      <div class="page-header">
        <div>
          <div class="page-title">Abrigos & Rotas de Fuga</div>
          <div class="page-sub" id="abr-sub">Locais candidatos a abrigo · fonte OpenStreetMap · designação oficial é da Defesa Civil</div>
        </div>
        <div class="page-actions">
          <span class="pill pill-gray" id="abr-pill">—</span>
        </div>
      </div>
      <div class="page-body">
        <div class="card">
          <div class="card-body" style="font-size:12px;color:var(--text-2);line-height:1.7;padding:10px 14px">
            <b style="color:var(--text-1)">Leia antes de usar:</b> os locais abaixo vêm do OpenStreetMap (dados
            comunitários — podem estar incompletos ou desatualizados) e são <b>candidatos</b>: escolas, ginásios e
            centros comunitários são os tipos mais usados como abrigo em cheias. Capacidade e ocupação não são
            publicadas — não exibimos números inventados (referência de planejamento: padrão Esfera, 3,5 m²/pessoa).
            O link "Como chegar" usa as vias atuais e <b>não considera trechos alagados</b> — em emergência, siga a
            orientação da Defesa Civil (199) e dos Bombeiros (193).
          </div>
        </div>
        <div class="g2" id="abr-lista">
          <div style="font-size:12px;color:var(--text-3);padding:8px">Selecione um município para buscar locais reais.</div>
        </div>
      </div>
    </div>`;
  },

  _dist(la1, lo1, la2, lo2) {
    const R = 6371, dLa = (la2 - la1) * Math.PI / 180, dLo = (lo2 - lo1) * Math.PI / 180;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * Math.PI / 180) * Math.cos(la2 * Math.PI / 180) * Math.sin(dLo / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  _TIPOS: {
    shelter:          ['Abrigo mapeado',     '🏠'],
    community_centre: ['Centro comunitário', '🏢'],
    sports_centre:    ['Ginásio / esportivo','🏟'],
    school:           ['Escola',             '🏫'],
  },

  _publicar(m) {
    // camada "Abrigos" do mapa plota os locais reais
    SGA.abrigos = (this._locais || []).map(l => ({ nome: l.nome, lat: l.lat, lng: l.lng,
      tipo: l.tipo + ' · ' + l.dist_km + ' km da sede (OSM)' }));
    this._renderLista(m);
  },

  async carregar() {
    const alvo = document.getElementById('abr-lista');
    if (!alvo) return;
    const m = SGA.config.municipioAtivo;
    if (!m || m.lat == null || m.lng == null) {
      alvo.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:8px">Selecione um município para buscar locais reais.</div>';
      return;
    }
    if (this._cacheIbge === m.cod_ibge && this._locais) { this._renderLista(m); return; }

    // ── atualização "ao vivo" já feita nesta sessão? usa ela (mais recente que a base)
    try {
      const cc = JSON.parse(sessionStorage.getItem('sga_abrigos_' + m.cod_ibge) || 'null');
      if (cc && cc.t && (Date.now() - cc.t) < this._TTL_MS && Array.isArray(cc.locais) && cc.locais.length) {
        this._locais = cc.locais; this._cacheIbge = m.cod_ibge;
        this._fonte = 'OSM ao vivo (' + new Date(cc.t).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }).slice(0, 17) + ')';
        this._publicar(m); return;
      }
    } catch (_) {}

    // ── FONTE PRIMÁRIA: base estática estadual — instantânea, sem Overpass
    if (!this._base) {
      alvo.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:8px">Carregando base estadual de locais candidatos…</div>';
      try {
        const r = await fetch(this._BASE_URL, { signal: AbortSignal.timeout(15000) });
        if (r.ok) { const gj = await r.json(); this._base = gj.features || []; }
      } catch (_) {}
    }
    if (this._base && this._base.length) {
      const ibge = String(m.cod_ibge);
      this._locais = this._base
        .map(f => {
          const [lng, lat] = f.geometry.coordinates;
          const p = f.properties || {};
          return { nome: p.nome, tipoRaw: p.tipo, ibge: p.ibge, lat, lng,
                   dist_km: +this._dist(m.lat, m.lng, lat, lng).toFixed(1) };
        })
        .filter(l => l.ibge === ibge || l.dist_km <= 12)   // município + vizinhança de 12 km
        .map(l => { const t = this._TIPOS[l.tipoRaw] || ['Local', '📍'];
                    return { nome: l.nome, tipo: t[0], icone: t[1], lat: l.lat, lng: l.lng, dist_km: l.dist_km }; })
        .sort((a, b) => a.dist_km - b.dist_km)
        .slice(0, 40);
      this._cacheIbge = m.cod_ibge;
      this._fonte = 'base OSM de ' + this._BASE_DATA;
      this._publicar(m);
      return;
    }

    // ── fallback: base indisponível → consulta Overpass direto (fluxo antigo)
    this.atualizarAoVivo();
  },

  // Overpass agora é OPCIONAL: botão "atualizar ao vivo" ou fallback da base
  async atualizarAoVivo() {
    const alvo = document.getElementById('abr-lista');
    const m = SGA.config.municipioAtivo;
    if (!alvo || !m || m.lat == null) return;

    // query enxuta (2 blocos — mesma cobertura, ~metade do custo)
    const q = '[out:json][timeout:20];(' +
      'nwr["amenity"~"^(shelter|community_centre|school)$"](around:12000,' + m.lat + ',' + m.lng + ');' +
      'nwr["leisure"="sports_centre"](around:12000,' + m.lat + ',' + m.lng + ');' +
      ');out center 200;';
    let dados = null;
    for (let i = 0; i < this._MIRRORS.length; i++) {
      alvo.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:8px">Atualizando via OpenStreetMap ao redor de <b>' + m.nome + '</b>… servidor ' + (i + 1) + ' de ' + this._MIRRORS.length + ' <span style="opacity:.6">(até 20 s cada)</span></div>';
      try {
        const r = await fetch(this._MIRRORS[i], {
          method: 'POST', body: 'data=' + encodeURIComponent(q),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          signal: AbortSignal.timeout(this._TIMEOUT_MS),   // ← nunca pendurar
        });
        if (r.ok) { dados = await r.json(); break; }
      } catch (_) { /* timeout ou falha → próximo espelho */ }
    }
    if (!dados) {
      if (this._locais && this._locais.length && this._cacheIbge === m.cod_ibge) {
        // já temos a base estática na tela — só avisa e mantém a lista
        this._publicar(m);
        const sub = document.getElementById('abr-sub');
        if (sub) sub.textContent += ' · atualização ao vivo indisponível agora (Overpass sobrecarregado)';
      } else {
        alvo.innerHTML = '<div style="font-size:12px;color:var(--amber);padding:8px">Os servidores públicos do OpenStreetMap (Overpass) estão sobrecarregados agora. ' +
          '<button class="btn btn-outline" style="font-size:11px;margin-left:8px" onclick="AbrigosPage._cacheIbge=null;AbrigosPage.carregar()">↺ Tentar de novo</button></div>';
      }
      return;
    }

    const TIPO = e =>
      e.tags.amenity === 'shelter' ? ['Abrigo mapeado', '🏠'] :
      e.tags.amenity === 'community_centre' ? ['Centro comunitário', '🏢'] :
      e.tags.leisure === 'sports_centre' ? ['Ginásio / esportivo', '🏟'] : ['Escola', '🏫'];
    const vistos = new Set();
    this._locais = (dados.elements || [])
      .filter(e => e.tags && e.tags.name)
      .map(e => {
        const c = e.center || e;
        const [tipo, icone] = TIPO(e);
        return { nome: e.tags.name, tipo, icone, lat: c.lat, lng: c.lon,
                 dist_km: +this._dist(m.lat, m.lng, c.lat, c.lon).toFixed(1) };
      })
      .filter(l => { const k = l.nome + '|' + l.lat.toFixed(3) + '|' + l.lng.toFixed(3);
                     if (vistos.has(k)) return false; vistos.add(k); return true; })
      .sort((a, b) => a.dist_km - b.dist_km)
      .slice(0, 40);
    this._cacheIbge = m.cod_ibge;
    this._fonte = 'OSM ao vivo (agora)';
    try { sessionStorage.setItem('sga_abrigos_' + m.cod_ibge,
      JSON.stringify({ t: Date.now(), locais: this._locais })); } catch (_) {}
    this._publicar(m);
  },

  _renderLista(m) {
    const alvo = document.getElementById('abr-lista');
    if (!alvo) return;
    const ls = this._locais || [];
    const pill = document.getElementById('abr-pill');
    if (pill) { pill.textContent = ls.length + ' locais (OSM)'; pill.className = 'pill ' + (ls.length ? 'pill-green' : 'pill-gray'); }
    const sub = document.getElementById('abr-sub');
    if (sub) sub.textContent = m.nome + ' · município + raio de 12 km da sede · ' + (this._fonte || 'OpenStreetMap') + ' · designação oficial é da Defesa Civil';
    const btnVivo = '<div style="grid-column:1/-1;display:flex;justify-content:flex-end;padding:2px 0">' +
      '<button class="btn btn-outline" style="font-size:11px" onclick="AbrigosPage.atualizarAoVivo()">↺ Atualizar ao vivo (OpenStreetMap)</button></div>';
    if (!ls.length) {
      alvo.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:8px">Nenhum local com nome mapeado no OSM neste município nem num raio de 12 km — isso é uma lacuna do mapeamento comunitário, não ausência de abrigos. Consulte a Defesa Civil municipal (199).</div>' + btnVivo;
      return;
    }
    alvo.innerHTML = btnVivo + ls.map(l => `
      <div class="card">
        <div class="card-header">
          <div class="card-title">${l.icone} ${l.nome}</div>
          <span class="pill pill-gray">${l.dist_km} km</span>
        </div>
        <div class="card-body">
          <div class="metric-row"><span class="mr-label">Tipo</span><span class="mr-value">${l.tipo}</span></div>
          <div class="metric-row"><span class="mr-label">Capacidade</span><span class="mr-value" style="color:var(--text-3)">não publicada — Defesa Civil define</span></div>
          <div class="metric-row"><span class="mr-label">Coordenadas</span><span class="mr-value mono">${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}</span></div>
          <div style="margin-top:8px">
            <a class="btn btn-outline" style="font-size:11px" target="_blank" rel="noopener"
               href="https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}&travelmode=driving">🧭 Como chegar (rota atual — não considera alagamentos)</a>
          </div>
        </div>
      </div>`).join('');
  },
};
window.AbrigosPage = AbrigosPage;


/**
 * SGA — Canais de Emissão
 */
const CanaisPage = {
  _API: (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com',
  _esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch];
    });
  },
  // Canais ainda não implantados: o SGA não envia nada por eles. Números só entram
  // nesta tela quando vêm de envio real (hoje, apenas a notificação no celular).
  _planejados: [
    { nome:'SMS',                  icone:'💬', desc:'Depende de contrato com operadora/integrador' },
    { nome:'WhatsApp',             icone:'🟢', desc:'Depende de conta WhatsApp Business' },
    { nome:'Telegram',             icone:'✈️', desc:'Canal técnico para gestores' },
    { nome:'E-mail institucional', icone:'📧', desc:'Prefeituras e Defesa Civil' },
    { nome:'Rádio / TV',           icone:'📻', desc:'Por convênio com emissoras locais' },
    { nome:'Sirenes',              icone:'🚨', desc:'Depende de equipamento instalado no município' },
  ],
  render() {
    return `
    <div class="page" id="p-canais">
      <div class="page-header">
        <div>
          <div class="page-title">Canais de Emissão</div>
          <div class="page-sub">Só avisos oficiais (INMET e limiares SGB/SACE), com a fonte · os demais canais seguem com a Defesa Civil</div>
        </div>
        <div class="page-actions">
          <span class="pill pill-gray" id="cn-pill">consultando…</span>
        </div>
      </div>
      <div class="page-body">
        <div class="channel-grid">
          <div class="channel-card" id="cn-push">
            <div style="font-size:20px;margin-bottom:4px">📱</div>
            <div class="ch-name">Notificação no celular</div>
            <div class="ch-desc" id="cn-push-desc">App SGA Cidadão e painel · por município</div>
            <div class="ch-status warn" id="cn-push-status">consultando…</div>
            <button class="btn btn-outline" style="margin-top:8px;font-size:10px" onclick="CanaisPage.ativar()">🔔 Receber neste aparelho</button>
            <div id="cn-push-msg" style="font-size:10px;margin-top:6px;color:var(--text-3)"></div>
          </div>
          ${this._planejados.map(c => `
            <div class="channel-card">
              <div style="font-size:20px;margin-bottom:4px">${c.icone}</div>
              <div class="ch-name">${c.nome}</div>
              <div class="ch-desc">${c.desc}</div>
              <div class="ch-status warn">○ Não implantado</div>
            </div>
          `).join('')}
        </div>
        <div class="card" style="margin-top:14px">
          <div class="card-header"><div class="card-title">Últimos avisos enviados por notificação</div></div>
          <div id="cn-ultimos"><div style="padding:14px;font-size:12px;color:var(--text-3)">Abra esta página para carregar.</div></div>
        </div>
      </div>
    </div>`;
  },

  async carregar() {
    var self = this, st = document.getElementById('cn-push-status'), pill = document.getElementById('cn-pill');
    var ult = document.getElementById('cn-ultimos'); if (!st) return;
    var total = this._planejados.length + 1;
    try {
      var r = await fetch(this._API + '/api/push/resumo', { headers: window.Auth ? Auth.headers() : {}, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var d = await r.json();
      st.className = 'ch-status ok';
      st.textContent = '● Em operação · ' + d.aparelhos + ' aparelho(s): ' + d.cidadaos + ' cidadão(s), ' + d.gestores + ' gestor(es) · ' + d.municipios + ' município(s)';
      document.getElementById('cn-push').classList.add('active');
      document.getElementById('cn-push-desc').textContent = d.avisos_30d + ' aviso(s) enviados em 30 dias · ' + d.entregues_30d + ' entrega(s)';
      pill.textContent = '1 de ' + total + ' implantados';
      var quando = function (iso) { var x = new Date(iso); return isNaN(x) ? '—' : x.toLocaleString('pt-BR', { timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }); };
      ult.innerHTML = (d.ultimos || []).length ? d.ultimos.map(function (u) {
        return '<div class="log-row"><span class="log-time" style="width:92px">' + quando(u.criado_em) + '</span>' +
          '<div class="log-body">' + self._esc(u.titulo) + '<div class="log-sub">' + self._esc(u.municipio_nome || '—') + ' · ' +
          self._esc(u.fonte) + ' · ' + u.entregues + ' de ' + u.destinatarios + ' aparelho(s)</div></div></div>';
      }).join('') : '<div style="padding:14px;font-size:12px;color:var(--text-3)">Nenhum aviso enviado até agora.</div>';
    } catch (e) {
      st.className = 'ch-status warn'; st.textContent = '○ Estado indisponível (' + self._esc(e.message) + ')';
      pill.textContent = 'estado não confirmado';
      ult.innerHTML = '<div style="padding:14px;font-size:12px;color:var(--amber)">Não foi possível consultar os envios.</div>';
    }
  },

  /* Gestor: recebe neste aparelho os avisos do município ativo no painel */
  async ativar() {
    var msg = function (t, cor) { var e = document.getElementById('cn-push-msg'); if (e) { e.textContent = t; e.style.color = cor || 'var(--text-3)'; } };
    var m = (window.SGA && SGA.config && SGA.config.municipioAtivo) || null;
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
        return msg('Este navegador não oferece notificações.', 'var(--amber)');
      if (!m || !m.cod_ibge) return msg('Selecione um município no painel antes de ativar.', 'var(--amber)');
      var perm = await Notification.requestPermission();
      if (perm !== 'granted') return msg('Notificações bloqueadas para este site no navegador.', 'var(--amber)');
      msg('Ativando…');
      var reg = await navigator.serviceWorker.register('/app/sw.js');
      // Espera ESTE registro ficar ativo. Não usar navigator.serviceWorker.ready aqui:
      // o sw.js cuida de /app/ e o painel fica fora desse escopo, então "ready" nunca resolve.
      await new Promise(function (ok, falha) {
        if (reg.active) return ok();
        var w = reg.installing || reg.waiting;
        if (!w) return ok();
        var t = setTimeout(function () { falha(new Error('o serviço de notificações demorou a iniciar; toque de novo')); }, 15000);
        w.addEventListener('statechange', function () {
          if (w.state === 'activated') { clearTimeout(t); ok(); }
          else if (w.state === 'redundant') { clearTimeout(t); falha(new Error('o serviço de notificações não pôde ser instalado')); }
        });
      });
      var k = await fetch(this._API + '/api/push/chave-publica').then(function (r) { return r.json(); });
      if (!k.chave) throw new Error(k.erro || 'serviço indisponível');
      var pad = '='.repeat((4 - k.chave.length % 4) % 4);
      var bin = atob((k.chave + pad).replace(/-/g, '+').replace(/_/g, '/'));
      var chave = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
      var sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
      var r = await fetch(this._API + '/api/push/inscrever', { method: 'POST',
        headers: window.Auth ? Auth.headers({ 'Content-Type': 'application/json' }) : { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inscricao: sub.toJSON(), cod_ibge: m.cod_ibge }) });
      var d = await r.json();
      if (!r.ok) throw new Error(d.erro || 'falha no servidor');
      msg('Ativo para ' + d.municipio + '. Uma notificação de confirmação foi enviada.', 'var(--green-mid)');
      this.carregar();
    } catch (e) { msg('Não foi possível ativar: ' + e.message, 'var(--amber)'); }
  },
};
window.CanaisPage = CanaisPage;


/**
 * SGA — Relatórios & Log
 */
const RelatorioPage = {
  _dados: [],
  _API: (window.MunicipioInit && MunicipioInit.API_BASE) || 'https://sga-api-1705.onrender.com',
  _esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch];
    });
  },
  render() {
    return `
    <div class="page" id="p-relatorio">
      <div class="page-header">
        <div>
          <div class="page-title">Relatórios & Log de Eventos</div>
          <div class="page-sub" id="rel-sub">Trilha de auditoria (COBRADE) · alertas registrados pelo SGA</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-outline" onclick="RelatorioPage.carregar()">↺ Atualizar</button>
          <button class="btn btn-outline" onclick="ExportUtils.toCSV(RelatorioPage._csv(),'alertas-sga')">⬇ CSV</button>
          <button class="btn btn-outline" onclick="ExportUtils.printPage()">🖨 Imprimir</button>
        </div>
      </div>
      <div class="page-body">
        <div class="card">
          <div class="card-header"><div class="card-title">📋 Alertas registrados — mais recentes</div></div>
          <div id="rel-log"><div style="padding:16px;text-align:center;font-size:12px;color:var(--text-3)">Abra esta página para carregar o histórico.</div></div>
        </div>
      </div>
    </div>`;
  },
  _csv() {
    return this._dados.map(function (a) {
      var limpa = function (v) { return String(v == null ? '' : v).replace(/[,\r\n]+/g, ' '); };
      return { criado_em: a.criado_em, nivel: a.nivel, cobrade: a.cobrade || '', cod_ibge: a.cod_ibge || '',
               municipio: limpa(a.municipio_nome), titulo: limpa(a.titulo), fonte: limpa(a.fonte_dados) };
    });
  },
  async carregar() {
    var el = document.getElementById('rel-log'); if (!el) return;
    var self = this;
    var aviso = function (t, cor) {
      el.innerHTML = '<div style="padding:16px;text-align:center;font-size:12px;color:' + cor + '">' + t + '</div>';
    };
    aviso('Carregando histórico…', 'var(--text-3)');
    try {
      var r = await fetch(this._API + '/api/registro/alertas?limite=50', { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var d = await r.json();
      this._dados = Array.isArray(d.alertas) ? d.alertas : [];
    } catch (e) {
      this._dados = [];
      return aviso('Histórico indisponível no momento (' + self._esc(e.message) + ').', 'var(--amber)');
    }
    if (!this._dados.length) return aviso('Nenhum alerta registrado.', 'var(--text-3)');
    var cores = { amarelo:'#E6C229', laranja:'#E8842C', vermelho:'#C0392B', roxo:'#7D3C98' };
    var quando = function (iso) {
      var dt = new Date(iso); if (isNaN(dt)) return '—';
      return dt.toLocaleString('pt-BR', { timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
    };
    el.innerHTML = this._dados.map(function (a) {
      return '<div class="log-row">' +
        '<span class="log-time" style="width:92px">' + quando(a.criado_em) + '</span>' +
        '<span class="log-dot" style="background:' + (cores[a.nivel] || 'var(--border)') + '"></span>' +
        '<div class="log-body">' + self._esc(a.titulo) +
          '<div class="log-sub">' + self._esc(a.municipio_nome || 'município não registrado') +
            ' · nível ' + self._esc(a.nivel) + (a.fonte_dados ? ' · ' + self._esc(a.fonte_dados) : '') + '</div>' +
        '</div></div>';
    }).join('');
    var sub = document.getElementById('rel-sub');
    if (sub) sub.textContent = 'Trilha de auditoria (COBRADE) · ' + this._dados.length + ' registros mais recentes';
  },
};
window.RelatorioPage = RelatorioPage;
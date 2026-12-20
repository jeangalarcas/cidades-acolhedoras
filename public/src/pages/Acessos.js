/**
 * SGA — Acessos e Uso (só perfil admin).
 * Lê /api/acessos/resumo, que o servidor só entrega a quem tem perfil admin.
 * Esconder o item do menu é conveniência; a proteção está no servidor.
 * Abaixo, os usuários (src/pages/Usuarios.js) e a auditoria de requisições (src/pages/Auditoria.js).
 */
const AcessosPage = {
  _dias: 30,
  _esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch];
    });
  },
  _quando(iso) {
    var d = new Date(iso); if (isNaN(d)) return '—';
    return d.toLocaleString('pt-BR', { timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', year:'2-digit', hour:'2-digit', minute:'2-digit' });
  },
  _rotulos: { relatos_consulta:'consultou relatos', relato_status:'alterou status de relato' },

  render() {
    return `
    <div class="page" id="p-acessos">
      <div class="page-header">
        <div>
          <div class="page-title">Acessos e Uso</div>
          <div class="page-sub" id="ac-sub">Quem entrou, quando e o que consultou · visível só para o perfil admin</div>
        </div>
        <div class="page-actions">
          <select id="ac-dias" class="btn btn-outline" onchange="AcessosPage.carregar()">
            <option value="7">7 dias</option><option value="30" selected>30 dias</option>
            <option value="90">90 dias</option><option value="365">12 meses</option>
          </select>
          <button class="btn btn-outline" onclick="AcessosPage.carregar()">↺ Atualizar</button>
          <button class="btn btn-outline" onclick="AcessosPage.csv()">⬇ CSV</button>
        </div>
      </div>
      <div class="page-body" id="ac-rolagem">
        <div id="ac-corpo">
          <div class="card"><div style="padding:18px;text-align:center;font-size:12px;color:var(--text-3)">Abra esta página para carregar.</div></div>
        </div>
        <div id="ac-usu" style="margin-top:14px"></div>
        <div id="ac-aud" style="margin-top:14px"></div>
        <div id="ac-seg" style="margin-top:14px"></div>
      </div>
    </div>`;
  },

  _aviso(t, cor) {
    var el = document.getElementById('ac-corpo');
    if (el) el.innerHTML = '<div class="card"><div style="padding:18px;text-align:center;font-size:12px;color:' + (cor || 'var(--text-3)') + '">' + t + '</div></div>';
  },

  async carregar() {
    var self = this, e = function (v) { return self._esc(v); };
    this._dias = parseInt((document.getElementById('ac-dias') || {}).value || '30', 10);
    this._aviso('Carregando…');
    var d;
    try {
      var r = await fetch(Auth._API + '/api/acessos/resumo?dias=' + this._dias, { headers: Auth.headers(), signal: AbortSignal.timeout(20000) });
      if (r.status === 401) return this._aviso('Sessão expirada. Saia e entre novamente.', 'var(--amber)');
      if (r.status === 403) return this._aviso('Acesso restrito ao perfil admin.', 'var(--amber)');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      d = await r.json();
    } catch (err) {
      this._aviso('Relatório indisponível no momento (' + e(err.message) + ').', 'var(--amber)');
      if (window.GestaoUsuarios) GestaoUsuarios.montar();             // F022 a F024: usuários, convite, ativar e inativar
      if (window.AuditoriaRequisicoes) AuditoriaRequisicoes.montar();   // a auditoria de requisições não depende do relatório de acessos
      if (window.PoliticaSenha) PoliticaSenha.montar();
      return;
    }

    var th = 'text-align:left;padding:8px 12px;font-size:10px;letter-spacing:.5px;color:var(--text-3);border-bottom:1px solid var(--border)';
    var td = 'padding:8px 12px;font-size:12px;border-bottom:1px solid var(--border)';
    var tabela = function (cab, linhas, vazio) {
      if (!linhas.length) return '<div style="padding:14px;font-size:12px;color:var(--text-3)">' + vazio + '</div>';
      return '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>' +
        cab.map(function (c) { return '<th style="' + th + '">' + c + '</th>'; }).join('') + '</tr></thead><tbody>' +
        linhas.map(function (l) { return '<tr>' + l.map(function (c) { return '<td style="' + td + '">' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div>';
    };
    var kpi = function (rot, val, sub) {
      return '<div class="mc neutral"><div class="mc-label">' + rot + '</div><div class="mc-value">' + val + '</div><div class="mc-sub">' + sub + '</div></div>';
    };
    var maxDia = Math.max.apply(null, d.por_dia.map(function (x) { return x.logins; }).concat([1]));
    var barras = d.por_dia.map(function (x) {
      return '<div title="' + e(x.dia) + ': ' + x.logins + ' login(s), ' + x.usuarios + ' usuário(s)" style="flex:1;min-width:6px;display:flex;flex-direction:column;justify-content:flex-end;height:70px">' +
        '<div style="height:' + Math.max(2, Math.round(66 * x.logins / maxDia)) + 'px;background:var(--green,#2ecc71);border-radius:2px 2px 0 0;opacity:.85"></div></div>';
    }).join('');
    var telasAbertas = d.usuarios.reduce(function (s, u) { return s + u.telas; }, 0);

    document.getElementById('ac-corpo').innerHTML =
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:14px">' +
        kpi('Logins', d.total_logins, 'nos últimos ' + d.dias + ' dias') +
        kpi('Usuários ativos', d.usuarios_ativos, 'entraram no período') +
        kpi('Telas abertas', telasAbertas, 'navegação registrada') +
        kpi('Consultas a dados pessoais', d.usuarios.reduce(function (s, u) { return s + u.dados_pessoais; }, 0), 'relatos do cidadão (LGPD)') +
      '</div>' +
      '<div class="card" style="margin-bottom:14px"><div class="card-header"><div class="card-title">Logins por dia</div></div>' +
        (d.por_dia.length ? '<div style="display:flex;gap:3px;align-items:flex-end;padding:12px 14px 4px">' + barras + '</div>' +
          '<div style="display:flex;justify-content:space-between;padding:0 14px 12px;font-size:10px;color:var(--text-3)"><span>' +
          e(d.por_dia[0].dia.split('-').reverse().join('/')) + '</span><span>' + e(d.por_dia[d.por_dia.length - 1].dia.split('-').reverse().join('/')) + '</span></div>'
          : '<div style="padding:14px;font-size:12px;color:var(--text-3)">Nenhum acesso registrado no período.</div>') + '</div>' +
      '<div class="card" style="margin-bottom:14px"><div class="card-header"><div class="card-title">Usuários</div></div>' +
        tabela(['USUÁRIO', 'ÚLTIMO ACESSO', 'LOGINS', 'TELAS', 'DADOS PESSOAIS'],
          d.usuarios.map(function (u) { return [e(u.email), self._quando(u.ultimo_acesso), u.logins, u.telas, u.dados_pessoais]; }),
          'Nenhum usuário no período.') + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;margin-bottom:14px">' +
        '<div class="card"><div class="card-header"><div class="card-title">Telas mais abertas</div></div>' +
          tabela(['TELA', 'VEZES'], d.telas.map(function (t) { return [e(t.alvo || '—'), t.n]; }), 'Sem registros.') + '</div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Municípios mais consultados</div></div>' +
          tabela(['MUNICÍPIO', 'VEZES'], d.municipios.map(function (t) { return [e(t.alvo || '—'), t.n]; }), 'Sem registros.') + '</div>' +
      '</div>' +
      '<div class="card"><div class="card-header"><div class="card-title">Consultas a dados pessoais dos relatos</div></div>' +
        tabela(['QUANDO', 'USUÁRIO', 'AÇÃO', 'DETALHE'],
          d.dados_pessoais.map(function (x) { return [self._quando(x.criado_em), e(x.email), e(self._rotulos[x.evento] || x.evento), e(x.alvo || '')]; }),
          'Nenhuma consulta no período.') + '</div>';
    var sub = document.getElementById('ac-sub');
    if (sub) sub.textContent = 'Últimos ' + d.dias + ' dias · registro iniciado na implantação desta tela · visível só para o perfil admin';
    if (window.GestaoUsuarios) GestaoUsuarios.montar();             // F022 a F024: usuários, convite, ativar e inativar
    if (window.AuditoriaRequisicoes) AuditoriaRequisicoes.montar();   // F026: requisições à API, exportação e prazo de guarda
    if (window.PoliticaSenha) PoliticaSenha.montar();                 // F014: tamanho mínimo da senha
  },

  async csv() {
    try {
      var r = await fetch(Auth._API + '/api/acessos/eventos?dias=' + this._dias + '&limite=5000', { headers: Auth.headers(), signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var d = await r.json();
      // sem vírgula/quebra de linha; texto que começaria fórmula na planilha ganha apóstrofo
      var limpa = function (v) { var t = String(v == null ? '' : v).replace(/[,\r\n]+/g, ' '); return /^[=+\-@]/.test(t) ? "'" + t : t; };
      ExportUtils.toCSV(d.eventos.map(function (x) {
        return { criado_em: x.criado_em, email: limpa(x.email), evento: x.evento, alvo: limpa(x.alvo), aparelho: x.aparelho || '' };
      }), 'acessos-sga');
    } catch (err) { alert('Não foi possível exportar: ' + err.message); }
  },
};
window.AcessosPage = AcessosPage;

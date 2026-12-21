/**
 * SGA — Auditoria de requisições (F026), dentro da página Acessos e Uso (só perfil admin).
 * Lê /api/auditoria/*, que o servidor só entrega a quem tem perfil admin: filtrar, exportar em CSV e o prazo de guarda.
 * Cada linha é uma requisição à API: data e hora, IP, método, recurso, duração, status HTTP, se foi autenticada e o e-mail.
 */
const AuditoriaRequisicoes = {
  _e(v) { return AcessosPage._esc(v); },
  _q() {
    var v = function (id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
    var p = new URLSearchParams();
    [['de', 'aud-de'], ['ate', 'aud-ate'], ['email', 'aud-email'], ['ip', 'aud-ip'], ['metodo', 'aud-metodo'], ['status', 'aud-status'], ['recurso', 'aud-recurso'], ['autenticado', 'aud-acesso']]
      .forEach(function (x) { var t = v(x[1]); if (t) p.set(x[0], t); });
    return p;
  },
  _msg(t, cor) { var el = document.getElementById('aud-msg'); if (el) { el.textContent = t || ''; el.style.color = cor || 'var(--text-3)'; } },

  /** monta a seção (uma vez) e carrega o resumo, a lista e o prazo de guarda */
  montar() {
    var alvo = document.getElementById('ac-aud'); if (!alvo) return;
    if (!document.getElementById('aud-sec')) {
      var campo = 'padding:6px 8px;font-size:12px;border:1px solid var(--border);border-radius:6px;background:var(--bg-2,transparent);color:inherit';
      var hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      alvo.innerHTML =
        '<div class="card" id="aud-sec" style="margin-bottom:14px"><div class="card-header"><div class="card-title">Auditoria de requisições</div></div>' +
          '<div style="padding:0 14px 8px;font-size:11px;color:var(--text-3)">Cada requisição à API: data e hora, IP, método, recurso, duração, status HTTP, se foi autenticada e o usuário. O conteúdo enviado, senhas, chaves e parâmetros de busca não são gravados.</div>' +
          '<div id="aud-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;padding:0 14px 10px"></div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 14px 10px">' +
            '<label style="font-size:11px">de <input type="date" id="aud-de" value="' + hoje + '" style="' + campo + '"></label>' +
            '<label style="font-size:11px">até <input type="date" id="aud-ate" value="' + hoje + '" style="' + campo + '"></label>' +
            '<input id="aud-email" placeholder="e-mail" style="' + campo + ';width:150px">' +
            '<input id="aud-ip" placeholder="IP" style="' + campo + ';width:110px">' +
            '<select id="aud-metodo" style="' + campo + '"><option value="">método</option><option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option></select>' +
            '<input id="aud-status" placeholder="status (404, 4xx)" style="' + campo + ';width:110px">' +
            '<input id="aud-recurso" placeholder="recurso (/api/cadastro)" style="' + campo + ';width:170px">' +
            '<select id="aud-acesso" style="' + campo + '"><option value="">todos os acessos</option><option value="sim">autenticados</option><option value="nao">públicos</option></select>' +
            '<button class="btn btn-outline" id="aud-filtrar" onclick="AuditoriaRequisicoes.listar()">Filtrar</button>' +
            '<button class="btn btn-outline" id="aud-csv" onclick="AuditoriaRequisicoes.csv()">⬇ CSV</button>' +
          '</div>' +
          '<div id="aud-msg" style="padding:0 14px 6px;font-size:11px;color:var(--text-3)"></div>' +
          '<div id="aud-tabela"></div>' +
        '</div>' +
        '<div class="card" id="aud-ret-sec"><div class="card-header"><div class="card-title">Prazo de guarda das requisições</div></div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:4px 14px 6px;font-size:12px">' +
            '<label>guardar por <input type="number" id="aud-ret" min="1" max="3650" step="1" style="' + campo + ';width:80px"> dias</label>' +
            '<label>até <input type="number" id="aud-max" min="10000" max="50000000" step="1000" style="' + campo + ';width:110px"> registros</label>' +
            '<button class="btn btn-outline" id="aud-ret-salvar" onclick="AuditoriaRequisicoes.salvarPrazo()">Salvar</button>' +
          '</div>' +
          '<div id="aud-ret-uso" style="padding:0 14px 4px;font-size:12px"></div>' +
          '<div id="aud-ret-info" style="padding:0 14px 14px;font-size:11px;color:var(--text-3)"></div>' +
        '</div>';
    }
    this.resumo(); this.listar(); this.prazo();
  },

  async _get(caminho) {
    var r = await fetch(Auth._API + '/api/auditoria' + caminho, { headers: Auth.headers(), signal: AbortSignal.timeout(30000) });
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(d.erro || ('HTTP ' + r.status));
    return d;
  },

  async resumo() {
    var el = document.getElementById('aud-kpis'); if (!el) return;
    try {
      var d = await this._get('/resumo?dias=7'), f = function (n) { return Number(n || 0).toLocaleString('pt-BR'); };
      var k = function (rot, val, sub) { return '<div class="mc neutral"><div class="mc-label">' + rot + '</div><div class="mc-value">' + val + '</div><div class="mc-sub">' + sub + '</div></div>'; };
      el.innerHTML = k('Requisições', f(d.total), 'últimos 7 dias') + k('Autenticadas', f(d.autenticadas), f(d.usuarios) + ' usuário(s)') +
        k('Públicas', f(d.publicas), f(d.ips) + ' IP(s)') + k('Erros', f(d.s4xx) + ' · ' + f(d.s5xx), '4xx · 5xx');
    } catch (err) { el.innerHTML = ''; this._msg('Resumo indisponível: ' + err.message, 'var(--amber)'); }
  },

  async listar() {
    var self = this, e = function (v) { return self._e(v); }, el = document.getElementById('aud-tabela'); if (!el) return;
    this._msg('Carregando…');
    try {
      var p = this._q(); p.set('limite', '500');
      var d = await this._get('/requisicoes?' + p.toString());
      var th = 'text-align:left;padding:7px 10px;font-size:10px;letter-spacing:.5px;color:var(--text-3);border-bottom:1px solid var(--border)';
      var td = 'padding:6px 10px;font-size:11.5px;border-bottom:1px solid var(--border);white-space:nowrap';
      var cor = function (s) { return s >= 500 ? 'var(--red,#e74c3c)' : s >= 400 ? 'var(--amber,#f2994a)' : 'inherit'; };
      el.innerHTML = !d.itens.length ? '<div style="padding:14px;font-size:12px;color:var(--text-3)">Nenhuma requisição com esses filtros.</div>' :
        '<div style="overflow-x:auto;max-height:420px;overflow-y:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>' +
        ['QUANDO', 'IP', 'MÉTODO', 'RECURSO', 'STATUS', 'DURAÇÃO', 'ACESSO', 'USUÁRIO'].map(function (c) { return '<th style="' + th + '">' + c + '</th>'; }).join('') +
        '</tr></thead><tbody>' + d.itens.map(function (x) {
          return '<tr class="aud-linha">' +
            '<td style="' + td + '">' + e(AcessosPage._quando(x.em)) + '</td>' +
            '<td style="' + td + '" title="' + e(x.ip_cadeia || '') + '">' + e(x.ip || '—') + '</td>' +
            '<td style="' + td + '">' + e(x.metodo) + '</td>' +
            '<td style="' + td + ';white-space:normal;word-break:break-all">' + e(x.recurso) + '</td>' +
            '<td style="' + td + ';color:' + cor(x.status) + '">' + e(x.status) + '</td>' +
            '<td style="' + td + '">' + e(x.duracao_ms) + ' ms</td>' +
            '<td style="' + td + '">' + (x.autenticado ? 'autenticado' : 'público') + '</td>' +
            '<td style="' + td + '">' + e(x.email || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      this._msg(d.itens.length + (d.itens.length >= d.limite ? ' requisições mais recentes (a exportação em CSV traz até 50.000)' : ' requisição(ões)') + ' · passe o mouse no IP para ver a cadeia de encaminhamento (X-Forwarded-For | conexão)');
    } catch (err) { el.innerHTML = ''; this._msg('Lista indisponível: ' + err.message, 'var(--amber)'); }
  },

  async csv() {
    try {
      var p = this._q(); p.set('formato', 'csv');
      var r = await fetch(Auth._API + '/api/auditoria/requisicoes?' + p.toString(), { headers: Auth.headers(), signal: AbortSignal.timeout(60000) });
      if (!r.ok) { var d = await r.json().catch(function () { return {}; }); throw new Error(d.erro || ('HTTP ' + r.status)); }
      var b = await r.blob(), url = URL.createObjectURL(b), a = document.createElement('a');
      a.href = url; a.download = 'auditoria_requisicoes_' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      this._msg('Exportação gerada (a exportação fica registrada nos acessos).');
    } catch (err) { this._msg('Não foi possível exportar: ' + err.message, 'var(--amber)'); }
  },

  async prazo() {
    var self = this, e = function (v) { return self._e(v); }, info = document.getElementById('aud-ret-info'), uso = document.getElementById('aud-ret-uso'),
        inp = document.getElementById('aud-ret'), max = document.getElementById('aud-max'); if (!info || !inp || !max) return;
    var mb = function (b) { b = Number(b || 0); return b < 1048576 ? Math.ceil(b / 1024).toLocaleString('pt-BR') + ' KB' : (b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB'; };
    try {
      var d = await this._get('/config');
      inp.value = d.retencao_dias; max.value = d.max_linhas;
      if (uso) uso.textContent = 'Guardados agora: ' + Number(d.linhas).toLocaleString('pt-BR') + ' registro(s), ' + mb(d.bytes_tabela) + ' (banco inteiro: ' + mb(d.bytes_banco) + ')' +
        (d.mais_antiga ? '; o mais antigo é de ' + AcessosPage._quando(d.mais_antiga) + '.' : '.');
      info.innerHTML = 'Este ajuste não grava sozinho, só no botão Salvar: diminuir o prazo ou o limite apaga registros antigos de forma definitiva. ' +
        'O servidor apaga o que passa do prazo ou do limite de registros, a começar pelo mais antigo. Padrões adotados: ' + e(d.padrao) + ' dias (' + e(d.base_do_padrao) +
        '; se esse prazo se aplica ao município é decisão do contratante) e ' + Number(d.padrao_max_linhas).toLocaleString('pt-BR') +
        ' registros (escolha técnica para a tabela caber no espaço do banco; com mais espaço contratado, o limite pode subir).' +
        (d.definido ? ' Definido por ' + e(d.atualizado_por || '—') + ' em ' + e(AcessosPage._quando(d.atualizado_em)) + '.' : ' Ainda não foi definido pelo administrador: valem os padrões.');
    } catch (err) { info.textContent = 'Prazo indisponível: ' + err.message; }
  },

  async salvarPrazo() {
    var inp = document.getElementById('aud-ret'), max = document.getElementById('aud-max'), info = document.getElementById('aud-ret-info');
    var n = Number(inp && inp.value), m = Number(max && max.value);
    if (!Number.isInteger(n) || n < 1 || n > 3650) { if (info) info.textContent = 'O prazo é um número inteiro de dias, de 1 a 3.650.'; return; }
    if (!Number.isInteger(m) || m < 10000 || m > 50000000) { if (info) info.textContent = 'O limite é um número inteiro de registros, de 10.000 a 50.000.000.'; return; }
    try {
      var r = await fetch(Auth._API + '/api/auditoria/config', { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, Auth.headers()), body: JSON.stringify({ retencao_dias: n, max_linhas: m }), signal: AbortSignal.timeout(120000) });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.erro || ('HTTP ' + r.status));
      await this.prazo();
      if (info) info.innerHTML = 'Salvo: ' + d.retencao_dias + ' dias e até ' + Number(d.max_linhas).toLocaleString('pt-BR') + ' registros · ' + d.removidas + ' registro(s) antigo(s) apagado(s). ' + info.innerHTML;
    } catch (err) { if (info) info.textContent = 'Não foi possível salvar: ' + err.message; }
  },
};
window.AuditoriaRequisicoes = AuditoriaRequisicoes;

/**
 * SGA — Pedidos a servidores externos (server/buscaExterna.js)
 *
 * O navegador não consegue ler a resposta de um serviço WFS, de um GetFeatureInfo ou de um JSON do ArcGIS quando o servidor de origem não
 * libera isso (CORS), o que é o comum. Quem lê é a API, só nos endereços cadastrados pelo administrador e com os pedidos que ela mesma monta.
 *
 * Proteção: o endereço, e cada redirecionamento, precisa ser https e apontar para a internet pública. Endereço da própria máquina, de rede interna ou
 * reservado é recusado depois de resolvido o nome, na mesma resolução usada pela conexão, para um nome não poder "virar" interno no meio do caminho.
 * Numa instalação dentro da prefeitura, o servidor pode estar na rede interna: os endereços dele vão em SERVIDORES_INTERNOS
 * (lista "servidor:porta" separada por vírgula), e só esses são aceitos sem https e em rede interna.
 */
const http = require('http'), https = require('https'), dns = require('dns'), net = require('net');

const MAX = 8 * 1024 * 1024, PRAZO = 15000, SALTOS = 3;

function erro(status, msg) { const e = new Error(msg); e.status = status; return e; }

const fechada = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]].forEach(([r, n]) => fechada.addSubnet(r, n, 'ipv4'));
/** só o bloco 2000::/3 é da internet pública em IPv6; dele saem os que carregam um IPv4 por dentro (6to4, Teredo) e o de documentação */
const publica6 = new net.BlockList(); publica6.addSubnet('2000::', 3, 'ipv6');
[['2001::', 32], ['2001:db8::', 32], ['2002::', 16]].forEach(([r, n]) => fechada.addSubnet(r, n, 'ipv6'));

function ipPublico(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !fechada.check(ip, 'ipv4');
  return v === 6 && publica6.check(ip, 'ipv6') && !fechada.check(ip, 'ipv6');
}

const internos = () => String(process.env.SERVIDORES_INTERNOS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
/** o endereço está na lista de servidores internos da instalação? a porta padrão pode ficar de fora da lista */
function interno(u) {
  const porta = u.port || (u.protocol === 'https:' ? '443' : '80');
  return internos().some(s => s === u.hostname + ':' + porta || (s === u.hostname && !u.port));
}

/** confere um endereço antes de cadastrar ou de pedir; devolve o URL */
function conferir(endereco) {
  let u; try { u = new URL(endereco); } catch (_) { throw erro(400, 'endereço inválido'); }
  if (u.username || u.password) throw erro(400, 'o endereço não pode trazer usuário e senha');
  if (interno(u)) return u;
  if (u.protocol !== 'https:') throw erro(400, 'o endereço precisa começar com https://');
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(h) ? !ipPublico(h) : (h.endsWith('.localhost') || !h.includes('.'))) throw erro(400, 'o endereço aponta para uma rede interna');
  return u;
}

/** resolução de nomes que só entrega endereço público; é a mesma que a conexão usa */
function resolver(nome, op, volta) {
  dns.lookup(nome, Object.assign({}, op, { all: true }), (e, l) => {
    if (e) return volta(e);
    if (!l.length || !l.every(x => ipPublico(x.address))) return volta(erro(400, 'o endereço aponta para uma rede interna'));
    return op.all ? volta(null, l) : volta(null, l[0].address, l[0].family);
  });
}

/** texto na codificação certa: a do cabeçalho, a do começo do XML ou, sem indicação, UTF-8 e, se não for, a latina */
function decodificar(corpo, tipo) {
  const m = /charset=["']?([\w-]+)/i.exec(tipo || '') || /^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(corpo.subarray(0, 200).toString('latin1'));
  if (m) { try { return new TextDecoder(m[1]).decode(corpo); } catch (_) { /* nome de codificação desconhecido: segue a tentativa */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(corpo); } catch (_) { return new TextDecoder('windows-1252').decode(corpo); }
}

/**
 * Pedido a um servidor externo. Devolve { texto, tipo, status }. Sem opções é um GET, que segue até três redirecionamentos e só aceita a resposta 200.
 * op: metodo, corpo e cabecalhos do pedido; qualquerStatus devolve também as respostas de erro; quem é o servidor nas mensagens.
 */
function buscar(endereco, op = {}) {
  const quem = op.quem || 'servidor de mapas', get = !op.metodo || op.metodo === 'GET', max = op.max || MAX, prazo = op.prazo || PRAZO, fim = Date.now() + prazo;
  const ir = (u, saltos) => new Promise((ok, falha) => {
    const livre = interno(u), opc = { method: op.metodo || 'GET', headers: Object.assign({ 'User-Agent': 'SGA-Cidades-Acolhedoras', Accept: '*/*' }, op.cabecalhos, { 'Accept-Encoding': 'identity' }), agent: false };
    if (!livre) opc.lookup = resolver;
    const req = (u.protocol === 'https:' ? https : http).request(u, opc, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.destroy();
        if (!get || op.cabecalhos) return falha(erro(502, 'o ' + quem + ' redirecionou o pedido: informe o endereço final'));          // a credencial não segue para outro endereço
        if (saltos >= SALTOS) return falha(erro(502, 'o ' + quem + ' redirecionou vezes demais'));
        let p; try { p = conferir(new URL(r.headers.location, u).href); } catch (e) { return falha(erro(502, 'o ' + quem + ' redirecionou para um endereço não aceito')); }
        return ok(ir(p, saltos + 1));
      }
      if (r.statusCode !== 200 && !op.qualquerStatus) { r.destroy(); return falha(erro(502, 'o ' + quem + ' respondeu com o erro ' + r.statusCode)); }
      const partes = []; let n = 0;
      r.on('data', b => { n += b.length; if (n > max) { falha(erro(502, 'a resposta do ' + quem + ' é grande demais (mais de ' + Math.round(max / 1048576) + ' MB)' + (op.quem ? '' : ': aproxime o mapa'))); return r.destroy(); } partes.push(b); });
      r.on('end', () => { if (n <= max) ok({ texto: decodificar(Buffer.concat(partes), r.headers['content-type']), tipo: String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase(), status: r.statusCode }); });
      r.on('error', () => falha(erro(502, 'a resposta do ' + quem + ' foi interrompida')));
    });
    req.end(op.corpo == null ? undefined : op.corpo);          // de uma vez, para ir com Content-Length: nem todo webservice aceita o corpo em pedaços
    const t = setTimeout(() => { falha(erro(504, 'o ' + quem + ' demorou demais para responder')); req.destroy(); }, Math.max(1, fim - Date.now()));
    req.on('close', () => clearTimeout(t));
    req.on('error', e => falha(e.status ? e : erro(502, 'não foi possível falar com o ' + quem + (e.code ? ' (' + e.code + ')' : ''))));
  });
  return ir(conferir(endereco), 0);
}

module.exports = { MAX, ipPublico, interno, conferir, resolver, decodificar, buscar };

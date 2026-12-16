/**
 * SGA — Fotos dos relatos com URL assinada (server/fotosAssinadas.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * As fotos do app do cidadão ficam no bucket "relatos" do Supabase Storage, em
 * relatos/{protocolo}/{n}.jpg. Como o protocolo é sequencial, um bucket público
 * deixa qualquer pessoa montar o endereço e abrir as fotos (LGPD).
 *
 * Esta rotina troca a URL de cada foto por uma URL ASSINADA de validade curta,
 * gerada com a service key só para quem já passou pela checagem de gestor.
 * Ela funciona com o bucket público ou privado: se a assinatura falhar, a foto
 * mantém a URL antiga (nada quebra enquanto o bucket ainda for público).
 * Depois de publicar a API, rode docs/migracoes/2026-12-16_relatos_bucket_privado.sql.
 */
const BUCKET = 'relatos';
const VALIDADE_S = 60 * 60;   // 1 hora: tempo de o gestor abrir o relato

/* Caminho da foto dentro do bucket: campo caminho (relatos novos) ou extraído da URL antiga */
function caminhoDaFoto(f) {
  if (!f) return null;
  if (f.caminho) return String(f.caminho);
  const u = String(f.url || '');
  const m = u.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/relatos\/([^?#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * rows: linhas de relatos_cidadao (cada uma com fotos = [{url, caminho?, lat, lng, ts}]).
 * Devolve as mesmas linhas, com f.url trocada pela URL assinada quando der certo.
 */
async function assinarFotos(rows, opts = {}) {
  const base = (opts.base || process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const chave = opts.chave || process.env.SUPABASE_SERVICE_KEY;
  const fetchFn = opts.fetch || fetch;
  if (!base || !chave || !Array.isArray(rows) || !rows.length) return rows;

  const caminhos = [];
  for (const r of rows) for (const f of (Array.isArray(r.fotos) ? r.fotos : [])) {
    const c = caminhoDaFoto(f);
    if (c && !caminhos.includes(c)) caminhos.push(c);
  }
  if (!caminhos.length) return rows;

  let assinadas = {};
  try {
    const resp = await fetchFn(base + '/storage/v1/object/sign/' + BUCKET, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + chave, apikey: chave, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: VALIDADE_S, paths: caminhos }),
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const lista = await resp.json();
    for (const it of (Array.isArray(lista) ? lista : [])) {
      if (it && it.path && it.signedURL && !it.error) {
        const rel = String(it.signedURL);
        assinadas[it.path] = /^https?:\/\//.test(rel) ? rel : encodeURI(base + '/storage/v1' + (rel.startsWith('/') ? '' : '/') + rel);
      }
    }
  } catch (e) {
    console.warn('[fotos] assinatura falhou, mantendo URLs atuais:', e.message);
    return rows;
  }

  for (const r of rows) {
    if (!Array.isArray(r.fotos)) continue;
    r.fotos = r.fotos.map(f => {
      const c = caminhoDaFoto(f);
      return c && assinadas[c] ? { ...f, caminho: c, url: assinadas[c], expira_em_s: VALIDADE_S } : f;
    });
  }
  return rows;
}

module.exports = { assinarFotos, caminhoDaFoto, BUCKET, VALIDADE_S };

/**
 * SGA — Cabeçalhos de segurança da API (F020; Treze de Maio nº 19 e 20) · os do painel ficam em vercel.json · explicação em docs/SEGURANCA.md
 *   Strict-Transport-Security   o navegador só volta por HTTPS, por dois anos (por HTTP, o navegador ignora este cabeçalho: a instalação própria sem certificado segue igual)
 *   X-Content-Type-Options      o navegador não adivinha o tipo do arquivo
 *   X-Frame-Options             nada da API abre dentro de outra página
 *   Referrer-Policy             o endereço da API, que pode ter um código, não vai para outro site
 */
const CABECALHOS = { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };
module.exports = (req, res, next) => { res.set(CABECALHOS); next(); };
module.exports.CABECALHOS = CABECALHOS;

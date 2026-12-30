/**
 * SGA — Confere as dependências da API contra a base de falhas conhecidas (npm audit) e falha se houver uma alta ou crítica que não esteja na lista de aceitas (F020).
 * Roda na rotina seguranca.yml, toda segunda-feira e quando uma dependência muda.
 */
const { spawnSync } = require('child_process'), path = require('path');

/** falhas aceitas: caminho do pacote → por quê e até quando. Só entra o que não tem correção daqui e não é alcançável pela API */
const ACEITAS = {
  'node_modules/gdal-async/node_modules/tar': 'embutido no gdal-async; só abre, na instalação, o binário do GDAL baixado do próprio projeto. Sai quando o gdal-async atualizar',
  'node_modules/tar': 'usado pelo node-gyp só para compilar o gdal-async na instalação, o que não acontece onde há binário pronto',
};
/** separa o relatório do npm em { novas, aceitas }, só alta e crítica */
function separar(relatorio, aceitas = ACEITAS) {
  const r = { novas: [], aceitas: [] };
  for (const [nome, v] of Object.entries(relatorio.vulnerabilities || {})) if (['high', 'critical'].includes(v.severity)) for (const n of v.nodes || [nome]) r[Object.hasOwn(aceitas, n) ? 'aceitas' : 'novas'].push({ pacote: nome, caminho: n, gravidade: v.severity });
  return r;
}
module.exports = { separar, ACEITAS };

if (require.main === module) {
  const s = spawnSync('npm', ['audit', '--omit=dev', '--json'], { cwd: path.join(__dirname, '..', 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); let j = null; try { j = JSON.parse(s.stdout); } catch (_) {}
  if (!j || !j.vulnerabilities) { console.error('O npm audit não respondeu: ' + String(s.stderr || s.stdout).slice(0, 400)); process.exit(2); }
  const { novas, aceitas } = separar(j); aceitas.forEach(x => console.log('aceita: ' + x.caminho + ' (' + x.gravidade + ') — ' + ACEITAS[x.caminho]));
  novas.forEach(x => console.log('::error::' + x.pacote + ' (' + x.gravidade + ') em ' + x.caminho)); console.log(novas.length ? novas.length + ' falha(s) alta(s) ou crítica(s) sem tratamento' : 'nenhuma falha alta ou crítica fora das aceitas'); process.exit(novas.length ? 1 : 0);
}

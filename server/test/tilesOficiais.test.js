// Blocos vetoriais (MVT/PBF) das camadas oficiais (F005): os arquivos de public/data/tiles, lidos pelo leitor do painel
// (public/src/services/tilesVetoriais.js), conferidos com o índice e com as fontes (IBGE e a lista de municípios).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '../..'), T = path.join(RAIZ, 'public/data/tiles');
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(RAIZ, 'public/src/services/tilesVetoriais.js'), 'utf8'), { window: w, TextDecoder });
const MVT = w.MVT;
const ind = JSON.parse(fs.readFileSync(path.join(T, 'indice.json'), 'utf8'));
const lista = k => Object.entries(ind.camadas[k].blocos).flatMap(([z, xs]) => Object.entries(xs).flatMap(([x, ys]) => ys.map(y => [z, x, y])));
const ler = (k, z, x, y) => MVT.ler(fs.readFileSync(path.join(T, k, String(z), String(x), y + '.pbf')));
const fonte = k => JSON.parse(fs.readFileSync(path.join(RAIZ, 'public/data/geo', ind.camadas[k].arquivo), 'utf8')).features;
const idsNoZoom = (k, z) => { const s = new Set(); lista(k).filter(b => b[0] === String(z)).forEach(([zz, x, y]) => ler(k, zz, x, y)[k].feicoes.forEach(f => s.add(f.id))); return s; };

test('índice: as seis camadas, e a lista de blocos é exatamente a dos arquivos gravados', () => {
  assert.deepStrictEqual(Object.keys(ind.camadas), ['uf', 'mun', 'bairros', 'rios', 'massas', 'risco']);
  assert.match(ind.versao, /^[0-9a-f]{12}$/);
  const gravados = [];
  const anda = (dir, rel) => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => e.isDirectory() ? anda(path.join(dir, e.name), rel + e.name + '/') : e.name.endsWith('.pbf') && gravados.push(rel + e.name));
  anda(T, '');
  const doIndice = Object.keys(ind.camadas).flatMap(k => lista(k).map(([z, x, y]) => `${k}/${z}/${x}/${y}.pbf`));
  assert.deepStrictEqual(gravados.sort(), doIndice.sort());
  assert.ok(doIndice.length > 2000);
  for (const k of Object.keys(ind.camadas)) {
    const c = ind.camadas[k], bl = lista(k);
    assert.strictEqual(c.nBlocos, bl.length, k);
    assert.strictEqual(c.bytes, bl.reduce((a, [z, x, y]) => a + fs.statSync(path.join(T, k, z, x, y + '.pbf')).size, 0), k);
    assert.ok(bl.every(([z]) => +z >= c.zmin && +z <= c.zmax), k + ': zoom fora da faixa');
    assert.ok(bl.some(([z]) => +z === c.zmin) && bl.some(([z]) => +z === c.zmax), k + ': faltam o menor ou o maior zoom');
  }
});

test('todo bloco abre no leitor do painel: uma camada, extent 4096, feições com identificador e geometria válida para o MVT', () => {
  let feicoes = 0;
  for (const k of Object.keys(ind.camadas)) for (const [z, x, y] of lista(k)) {
    const d = ler(k, z, x, y), onde = `${k}/${z}/${x}/${y}`;
    assert.deepStrictEqual(Object.keys(d), [k], onde);
    assert.strictEqual(d[k].extent, 4096, onde); assert.strictEqual(d[k].versao, 2, onde);
    assert.ok(d[k].feicoes.length > 0, onde + ': bloco vazio gravado');
    for (const f of d[k].feicoes) {
      feicoes++;
      assert.ok(Number.isInteger(f.id) && f.id >= 1 && f.id <= ind.camadas[k].feicoes, onde + ': id ' + f.id);
      assert.strictEqual(f.tipo, k === 'rios' ? 2 : 3, onde + ': tipo ' + f.tipo);
      assert.ok(f.geom.length > 0, onde + ': feição ' + f.id + ' sem geometria');
      for (const a of f.geom) {
        assert.ok(a.every(p => p[0] >= -64 && p[0] <= 4160 && p[1] >= -64 && p[1] <= 4160), onde + ': ponto fora do bloco e da margem');
        if (f.tipo === 3) { assert.ok(a.length >= 4, onde + ': anel com menos de 4 pontos'); assert.notStrictEqual(MVT.area([a]), 0, onde + ': anel sem área'); }
        else assert.ok(new Set(a.map(p => p.join())).size >= 2, onde + ': linha de um ponto só');
      }
    }
  }
  assert.ok(feicoes > 100000);
});

test('no maior zoom nada se perde: todas as feições de cada fonte aparecem, com os campos da fonte', () => {
  for (const k of ['uf', 'mun', 'bairros', 'rios', 'massas']) {
    const c = ind.camadas[k], src = fonte(k), vistos = new Map();
    assert.strictEqual(src.length, c.feicoes, k);
    lista(k).filter(b => b[0] === String(c.zmax)).forEach(([z, x, y]) => ler(k, z, x, y)[k].feicoes.forEach(f => { if (!vistos.has(f.id)) vistos.set(f.id, f.props); }));
    assert.strictEqual(vistos.size, src.length, k + ': feições no maior zoom');
    for (const [id, props] of vistos) {
      const esperado = Object.fromEntries(Object.entries(src[id - 1].properties).filter(([, v]) => v !== null));     // campo nulo não vai no bloco
      assert.deepStrictEqual(JSON.parse(JSON.stringify(props)), esperado, k + ' ' + id);
    }
    assert.deepStrictEqual(c.campos, [...new Set(src.flatMap(f => Object.keys(f.properties)))], k + ': campos do índice');
  }
});

test('rios: nos zooms pequenos só os mais compridos; do 9 em diante, todos', () => {
  const c = ind.camadas.rios, n = z => idsNoZoom('rios', z);
  assert.deepStrictEqual(c.selecaoKm, { 4: 200, 5: 200, 6: 100, 7: 50, 8: 20 });
  const n5 = n(5), n6 = n(6), n7 = n(7), n8 = n(8), n9 = n(9);
  assert.ok(n5.size < n6.size && n6.size < n7.size && n7.size < n8.size && n8.size < n9.size, [n5.size, n6.size, n7.size, n8.size, n9.size].join(' '));
  for (const [a, b] of [[n5, n6], [n6, n7], [n7, n8], [n8, n9]]) for (const id of a) assert.ok(b.has(id), 'rio que aparece no zoom menor e some no maior: ' + id);
  // um trecho do rio Jacuí (mais de 200 km somados nesta base) está desde o zoom 4; um arroio curto, só do 9 em diante
  const src = fonte('rios'), jacui = src.findIndex(f => f.properties.nome === 'Rio Jacuí') + 1;
  assert.ok(jacui > 0 && idsNoZoom('rios', 4).has(jacui));
  assert.ok(n9.size > 16000 && n5.size < 4000);
});

test('zonas de risco: um círculo por município da lista, com nome, código, nível, cor e população', () => {
  const ms = JSON.parse(fs.readFileSync(path.join(RAIZ, 'public/src/assets/data/municipios_rs.json'), 'utf8')), vistos = new Map();
  lista('risco').filter(b => b[0] === '9').forEach(([z, x, y]) => ler('risco', z, x, y).risco.feicoes.forEach(f => vistos.set(f.id, f.props)));
  assert.strictEqual(vistos.size, ms.length);
  ms.forEach((m, i) => {
    const p = vistos.get(i + 1);
    assert.deepStrictEqual([p.nome, p.cod_ibge, p.nivel, p.nivel_str, p.cor, p.populacao], [m.nome, m.cod_ibge, m.risco.nivel, m.risco.nivel_str, m.risco.cor, m.populacao], m.nome);
    assert.ok(Math.abs(p.score - m.risco.score_ia) < 1e-9, m.nome);
  });
});

test('grade: o bloco do zoom 10 que contém um ponto de Porto Alegre traz, nesse ponto, o município de Porto Alegre', () => {
  const lon = -51.17, lat = -30.05, z = 10, n = 2 ** z, x = Math.floor((lon + 180) / 360 * n), r = lat * Math.PI / 180, yf = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n, y = Math.floor(yf);
  const px = ((lon + 180) / 360 * n - x) * 4096, py = (yf - y) * 4096;
  const achados = ler('mun', z, x, y).mun.feicoes.filter(f => MVT.dentro(px, py, f.geom));
  assert.deepStrictEqual(Array.from(achados, f => f.props.NM_MUN), ['Porto Alegre']);          // Array.from: a lista do leitor vem de outro contexto (vm)
});

// o gerador (scripts/gerar-tiles-oficiais.mjs) usa geojson-vt e vt-pbf, dependências de desenvolvimento da raiz: sem elas instaladas, este teste é pulado
test('os blocos gravados são os que o gerador produz das fontes de hoje', { skip: !fs.existsSync(path.join(RAIZ, 'node_modules/geojson-vt')) && 'geojson-vt não instalado na raiz (npm ci na raiz do repositório)' }, () => {
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts/gerar-tiles-oficiais.mjs'), '--conferir'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
});

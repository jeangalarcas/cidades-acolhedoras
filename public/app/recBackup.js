/* SGA Cidadão — backup, no próprio aparelho, do que foi atualizado ou coletado no recadastramento (F145, parte 4:
   Planalto nº 57 — "Permitir gerar backup no próprio dispositivo móvel dos dados atualizados ou coletados"; Nova Prata
   NP43 — "backup em ZIP").
   Monta um arquivo .zip com o plano como está no aparelho (lotes, etapas, observações e contornos), o BIC guardado (sem os
   campos sensíveis, que nunca ficam no aparelho), os registros que esperam o envio e as fotos tiradas sem rede.
   O ZIP é escrito aqui, sem biblioteca externa, no método "armazenado" (sem compressão — as fotos já são JPEG), conforme a
   especificação do formato (.ZIP File Format Specification, PKWARE APPNOTE): cabeçalho local, diretório central e fim do
   diretório central; nomes em UTF-8 (bit 11 das marcas). Nada daqui vai ao servidor. */
(function () {
  const TABELA = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  /** CRC-32 (o do ZIP) de um Uint8Array */
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = TABELA[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  const texto = s => new TextEncoder().encode(s);
  const bytesDe = d => (typeof d === 'string' ? texto(d) : d instanceof Uint8Array ? d : new Uint8Array(d));
  /** data e hora no formato do MS-DOS (hora local, resolução de 2 s), como o ZIP guarda */
  function dos(d) {
    const a = Math.min(2107, Math.max(1980, d.getFullYear()));
    return { hora: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), data: ((a - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  /** arquivos: [{ nome, dados (texto, ArrayBuffer ou Uint8Array), em (Date) }] → Blob do .zip */
  function zip(arquivos) {
    if (arquivos.length > 65535) throw new Error('arquivos demais para um ZIP simples');
    const partes = [], central = []; let pos = 0;
    arquivos.forEach(a => {
      const nome = texto(a.nome), dados = bytesDe(a.dados), crc = crc32(dados), t = dos(a.em || new Date());
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
      local.setUint16(10, t.hora, true); local.setUint16(12, t.data, true); local.setUint32(14, crc, true); local.setUint32(18, dados.length, true); local.setUint32(22, dados.length, true);
      local.setUint16(26, nome.length, true); local.setUint16(28, 0, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, t.hora, true); c.setUint16(14, t.data, true); c.setUint32(16, crc, true); c.setUint32(20, dados.length, true); c.setUint32(24, dados.length, true);
      c.setUint16(28, nome.length, true); c.setUint32(42, pos, true);          // extra, comentário, disco e atributos ficam em zero
      central.push(c.buffer, nome);
      partes.push(local.buffer, nome, dados); pos += 30 + nome.length + dados.length;
    });
    if (pos > 0xFFFFFFFF) throw new Error('o backup passa de 4 GB: envie as fotos antes de gerar o backup');
    const tamCentral = central.reduce((n, x) => n + (x.byteLength), 0), fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true); fim.setUint32(12, tamCentral, true); fim.setUint32(16, pos, true);
    return new Blob(partes.concat(central, [fim.buffer]), { type: 'application/zip' });
  }
  /** planilha CSV que o Excel abre: ponto e vírgula, aspas dobradas, CRLF e a marca de UTF-8 no começo */
  function csv(linhas) {
    const cel = v => { const s = v == null ? '' : String(v); return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '\uFEFF' + linhas.map(l => l.map(cel).join(';')).join('\r\n') + '\r\n';
  }
  const dois = n => String(n).padStart(2, '0');
  const carimbo = d => d.getFullYear() + dois(d.getMonth() + 1) + dois(d.getDate()) + '-' + dois(d.getHours()) + dois(d.getMinutes());
  const nomeDoArquivo = (planoId, d) => 'sga-recadastramento-plano-' + planoId + '-' + carimbo(d) + '.zip';
  /** o nome de cada foto dentro do ZIP: lote, ordem e o começo da chave do envio */
  const nomeDaFoto = (it, n) => 'fotos/lote-' + it.lote_id + '-' + String(n).padStart(3, '0') + '-' + String(it.chave).slice(0, 8) + '.jpg';

  /** Os arquivos do backup de um plano.
   *  d = { agora (Date), email, municipio, ibge, cfg, plano, geo, bic, fila (itens deste plano), fotos: { <chave>: ArrayBuffer } } */
  function montar(d) {
    const etapa = id => { const e = ((d.cfg && d.cfg.etapas) || []).find(x => x.id === id); return e ? e.nome : id; };
    const conf = id => { const e = ((d.cfg && d.cfg.conferencias) || []).find(x => x.id === id); return e ? e.nome : id; };          // conferência do fiscal (NP50)
    const fila = (d.fila || []).slice().sort((a, b) => a.id - b.id), porLote = {}; let nf = 0;
    const registros = fila.map(it => {
      porLote[it.lote_id] = (porLote[it.lote_id] || 0) + 1;
      const r = { tipo: it.tipo || 'etapa', lote_id: it.lote_id, feito_em: it.feito_em, estado: it.estado, erro: it.erro || null, chave: it.chave, dados: it.corpo };
      if (r.tipo === 'foto') r.arquivo = d.fotos && d.fotos[it.chave] ? nomeDaFoto(it, ++nf) : null;          // nulo: a imagem não está mais no aparelho
      return r;
    });
    const lotes = (d.plano.lotes || []).map(l => ({ lote_id: l.lote_id, cod_lote: l.cod_lote || null, inscricao: l.inscricao || null, etapa: l.etapa, etapa_nome: etapa(l.etapa), observacao: l.observacao || null,
      atualizado_em: l.atualizado_em || null, atualizado_por_email: l.atualizado_por_email || null, retirado: !!l.retirado, a_enviar: porLote[l.lote_id] || 0,
      conferencia: l.conferencia ? { resultado: l.conferencia.resultado, resultado_nome: conf(l.conferencia.resultado), observacao: l.conferencia.observacao || null, em: l.conferencia.em || null, por_email: l.conferencia.por_email || null } : null }));
    // os contornos saem como vieram do servidor (a cor da conferência, que a tela põe em cada contorno, fica de fora)
    const geo = d.geo ? Object.assign({}, d.geo, { features: (d.geo.features || []).map(f => { const pr = Object.assign({}, f.properties); delete pr.conf; return Object.assign({}, f, { properties: pr }); }) }) : { type: 'FeatureCollection', features: [] };
    const p = d.plano, fotosNoZip = registros.filter(r => r.arquivo).length;
    const leia = ['SGA — backup do recadastramento', '',
      'Gerado em: ' + d.agora.toLocaleString('pt-BR'), 'Por: ' + d.email, 'Município: ' + (d.municipio || '') + ' (IBGE ' + d.ibge + ')', 'Plano: ' + p.nome + ' (nº ' + p.id + ')',
      'Lotes no plano: ' + lotes.length, 'Registros à espera do envio (etapas, BIC, fotos e conferências do fiscal): ' + registros.length, 'Fotos neste arquivo: ' + fotosNoZip, '',
      'O que há aqui', '- plano.json: o plano e os lotes como estão neste aparelho (etapa, observação e a conferência do fiscal de cada lote).', '- lotes.csv: os mesmos lotes em planilha.',
      '- lotes.geojson: o contorno dos lotes do plano (SIRGAS 2000).', '- registros-a-enviar.json: o que foi feito neste aparelho e ainda não chegou ao servidor.',
      '- bic.json: o BIC guardado neste aparelho, sem os campos de acesso restrito (eles não ficam no aparelho).', '- fotos/: as fotos tiradas neste aparelho que ainda não chegaram ao servidor.', '',
      'Este arquivo é uma cópia de segurança. Os dados continuam no aplicativo e seguem para o servidor quando houver rede.',
      'Gerar o backup não envia nada ao servidor.', ''].join('\r\n');
    const arqs = [{ nome: 'LEIA-ME.txt', dados: leia },
      { nome: 'plano.json', dados: JSON.stringify({ gerado_em: d.agora.toISOString(), por_email: d.email, municipio: d.municipio || '', cod_ibge: String(d.ibge),
        plano: { id: p.id, nome: p.nome, descricao: p.descricao || null, situacao: p.situacao, prazo: p.prazo || null, recadastrador_email: p.recadastrador_email || null }, guardado_em: d.guardado_em || null, lotes }, null, 1) },
      { nome: 'lotes.csv', dados: csv([['lote', 'codigo', 'inscricao', 'etapa', 'observacao', 'atualizado_em', 'atualizado_por', 'retirado_do_cadastro', 'registros_a_enviar', 'conferencia', 'conferencia_observacao', 'conferencia_em', 'conferencia_por']]
        .concat(lotes.map(l => { const k = l.conferencia || {}; return [l.lote_id, l.cod_lote, l.inscricao, l.etapa_nome, l.observacao, l.atualizado_em, l.atualizado_por_email, l.retirado ? 'sim' : 'nao', l.a_enviar, k.resultado_nome, k.observacao, k.em, k.por_email]; }))) },
      { nome: 'lotes.geojson', dados: JSON.stringify(geo) },
      { nome: 'registros-a-enviar.json', dados: JSON.stringify(registros, null, 1) }];
    if (d.bic) arqs.push({ nome: 'bic.json', dados: JSON.stringify(d.bic, null, 1) });
    registros.filter(r => r.arquivo).forEach(r => arqs.push({ nome: r.arquivo, dados: d.fotos[r.chave], em: new Date(r.feito_em) }));
    arqs.forEach(a => { if (!a.em || isNaN(a.em)) a.em = d.agora; });
    return arqs;
  }
  window.recBackup = { crc32, zip, csv, montar, nomeDoArquivo };
})();

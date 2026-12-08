/**
 * SGA — Formatters
 * Definido aqui como fonte unica — nao duplicar em outros arquivos
 */
const Fmt = {
  date(d) {
    const n=d||new Date(), p=v=>('0'+v).slice(-2);
    return p(n.getDate())+'/'+p(n.getMonth()+1)+'/'+n.getFullYear()+' '+p(n.getHours())+':'+p(n.getMinutes());
  },
  num(v, dec=0) { return Number(v).toLocaleString('pt-BR',{minimumFractionDigits:dec,maximumFractionDigits:dec}); },
  pct(v)  { return Math.round(v)+'%'; },
  cota(v) { return v!=null?v.toFixed(2)+'m':'—'; },
  mmh(v)  { return v!=null?v+'mm/h':'—'; },

  /* Texto vindo de fonte externa → seguro para innerHTML */
  esc(s) {
    return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  },

  /* Nomes da ANA vêm em MAIÚSCULAS: 'PASSO MONTENEGRO' → 'Passo Montenegro' */
  nome(s) {
    if (!s) return '';
    const MINUSCULAS=['de','da','do','das','dos','e'], SIGLAS=['UHE','PCH','CGH','RS','SC','BR','ERS','RSC','II','III','IV'];
    return String(s).trim().split(/(\s+|[-\/·])/).map((p,i)=>{
      if (!p || /^(\s+|[-\/·])$/.test(p)) return p;
      if (SIGLAS.includes(p.toUpperCase())) return p.toUpperCase();
      const m=p.toLowerCase();
      return (i>0 && MINUSCULAS.includes(m)) ? m : m.charAt(0).toUpperCase()+m.slice(1);
    }).join('');
  },

  /* 'AAAA-MM-DDTHH:MM' → '10h' */
  horaCurta(iso) { const h=String(iso||'').slice(11,13); return h ? parseInt(h,10)+'h' : ''; },

  /* Linha de origem do card Rio / Cota: estação, rio, cidade, distância e fonte */
  origemCota(c) {
    if (!c) return '';
    const est=c.estacao||null;
    let id='';
    if (est) id=Fmt.nome(est)+(c.rio?' · '+Fmt.nome(c.rio):'')+(c.municipio?' — '+Fmt.nome(c.municipio):'');
    else if (c.nome) id=Fmt.nome(c.nome);          // API antiga: 'ESTAÇÃO · RIO', sem cidade
    if (!id) return '';
    // horário da leitura exibida: a ANA pode ter linhas mais novas ainda sem cota
    const q=c.cota_m!=null&&c.medido_em?String(c.medido_em).replace('T',' '):'';
    const quando=q.length>=16?' · leitura '+q.slice(8,10)+'/'+q.slice(5,7)+' '+q.slice(11,16):'';
    return 'Estação '+id+(c.dist_km!=null&&!isNaN(c.dist_km)?' · '+c.dist_km+' km da sede':'')+' · ANA'+quando;
  },

  /* Linha de origem dos cards de chuva prevista ('agora' | '6h'): é modelo, não estação */
  origemPrevisao(p, municipio, tipo) {
    if (!p || p.online===false) return 'Open-Meteo indisponível no momento';
    const de=Fmt.horaCurta(p.agora&&p.agora.hora), ate=Fmt.horaCurta(p.proximas6h&&p.proximas6h.ate);
    const quando = tipo==='6h' ? (de&&ate?', '+de+'–'+ate:', próximas 6 h') : (de?' p/ '+de:'');
    return 'Previsão Open-Meteo (modelo)'+quando+' · sede de '+((municipio&&municipio.nome)||'município')+' · sem estação';
  },
};
window.Fmt = Fmt;

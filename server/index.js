require('dotenv').config({ path: '../.env' });
const express = require('express');
const cors    = require('cors');

const app = express();
app.disable('x-powered-by');
app.use(require('./cabecalhos'));   // F020: HSTS e os demais cabeçalhos de segurança, em toda resposta
app.use(cors());
const auditoria = require('./auditoria');
app.use(auditoria.middleware);   // F026: registro de cada requisição (data e hora, IP, método, recurso, duração, status, usuário); nunca o corpo
// A importação do cadastro e a numeração predial recebem corpo grande: lá o corpo só é lido depois de conferir o login ou o perfil
const jsonPadrao = express.json();
app.use((req, res, next) =>
  ((req.method === 'POST' && /^\/api\/cadastro\/\d+\/(importar|numeracoes|numeracao\/medir|importacao\/(conferir|gravar|desfazer)|mesclagem\/(conferir|gravar|desfazer)|carga-boletim\/(campos|conferir|gravar|desfazer))\/?$/.test(req.path)) ||
   (req.method === 'POST' && /^\/api\/rural\/\d+\/imoveis\/importar\/?$/.test(req.path)) ||
   (req.method === 'POST' && /^\/api\/camadas\/\d+\/camada\/\d+\/(feicoes|edicao)\/?$/.test(req.path)) ||
   (/^(POST|PUT)$/.test(req.method) && /^\/api\/documentos\/\d+\/(modelos|modelo\/\d+|previa)\/?$/.test(req.path)) ||
   (/^(POST|PUT)$/.test(req.method) && /^\/api\/processo\/\d+\/(fluxos|fluxo\/\d+)\/?$/.test(req.path)) ||
   (req.method === 'PUT' && /^\/api\/cadastro\/\d+\/zoneamento\/atividades\/?$/.test(req.path))) ? next() : jsonPadrao(req, res, next));

app.use('/api/municipio',  require('./routes/municipio'));
app.use('/api/ana', require('./routes/ana'));
app.use('/api/cemaden',    require('./routes/cemaden'));
app.use('/api/canoas',     require('./routes/canoas'));
app.use('/api/municipios', require('./routes/municipios'));
app.use('/api/registro',   require('./routes/registro'));
app.use('/api/inmet',      require('./routes/inmet'));
app.use('/api/sace', require('./routes/sace'));
app.use('/api/bacias', require('./routes/bacias'));
app.use('/api/monitoramento', require('./routes/monitoramentoTiles'));   // blocos vetoriais (MVT/PBF) do escoamento, das bacias e das manchas (F005)
app.use('/api/cidadao', require('./routes/cidadao'));
app.use('/api/cameras', require('./routes/cameras'));
app.use('/api/acessos', require('./routes/acessos'));
app.use('/api/auditoria', require('./routes/auditoria'));    // auditoria de requisições: consulta, exportação e prazo de guarda (perfil admin)
app.use('/api/seguranca', require('./routes/seguranca'));
app.use('/api/usuarios', require('./routes/usuarios'));      // gestão de usuários pelo Supabase Auth (só admin; nenhuma senha passa aqui)    // política de senha (a senha nunca passa pela API)
app.use('/api/push', require('./routes/push'));
app.use(require('./projeto').bloqueioPublico());           // projeto inativo (F006): consulta pública, autocadastro e aplicativo do cidadão deixam de atender
app.use('/api/projetos', require('./routes/projetos'));     // projeto por município: nome, status, descrição, logotipo e banner da tela de login (F006)
app.use('/api/aparencia', require('./routes/aparencia'));   // aparência e layout do painel por usuário e por município (F007)
app.use('/api/estilos', require('./routes/estilos'));       // estilos do mapa por usuário, com salvamento automático (F008)
app.use('/api/publico', require('./routes/consultaPublica'));            // consulta pública do mapa por URL, com aceite dos termos (F009)
app.use('/api/publico', require('./routes/imagens360').publico);        // imagens 360° das camadas públicas, na consulta pública (F079; Planalto nº 20)
app.use('/api/cadastro', require('./routes/consultaPublica').admin);     // termos de uso e abertura da consulta pública (configuração)
app.use('/api/autocadastro', require('./routes/autocadastro').abertos);   // municípios com o autocadastro aberto (F017)
app.use('/api/cadastro', require('./routes/autocadastro'));  // autocadastro: formulário público (convite por e-mail) e configuração do admin
app.use('/api/cadastro', require('./routes/perfis'));     // perfis e permissões do município (F018)
app.use('/api/cadastro', require('./routes/publico'));    // campos do cadastro abertos ao público (escolha do admin) e ficha pública
app.use('/api/cadastro', require('./routes/anexos'));     // anexos antes: o envio de arquivo é multipart, não JSON
app.use('/api/cadastro', require('./routes/bic'));        // BIC, pessoas e técnicos responsáveis (dados pessoais só para técnico indicado)
app.use('/api/cadastro', require('./routes/numeracao'));  // numeração predial por logradouro
app.use('/api/cadastro', require('./routes/viabilidade')); // zoneamento e consulta de viabilidade
app.use('/api/cadastro', require('./routes/territorios')); // área de gestão das entidades e divisões territoriais (bairros, distritos, setores, loteamentos)
app.use('/api/cadastro', require('./routes/importacao'));  // importar arquivo para o cadastro, com conferência prévia, histórico e desfazer
app.use('/api/cadastro', require('./routes/mesclagem'));   // mesclar atributos de planilha (CSV/XLSX) por chave, com conferência, histórico e desfazer
app.use('/api/cadastro', require('./routes/cargaBoletim'));   // carga em massa do boletim (BIC) e das pessoas por planilha: só administrador e técnico responsável
app.use('/api/cadastro', require('./routes/secoes'));      // propor seções (faces de quadra) a partir das quadras e dos eixos de logradouro
app.use('/api/cadastro', require('./routes/tiles'));      // blocos vetoriais (MVT/PBF) das camadas do cadastro (F005)
app.use('/api/cadastro', require('./routes/unidades3d')); // unidades por pavimento e cena 3D das edificações (F058)
app.use('/api/cadastro', require('./routes/cadastro'));
app.use('/api/temas', require('./routes/temas'));
app.use('/api/street-view', require('./routes/streetView')); // Street View em janela flutuante: chave da Maps Embed API (F078)
app.use('/api/relevo', require('./routes/relevo'));       // modelos de elevação (MDT/MDS) do município
app.use('/api/camadas-base', require('./routes/camadasBase')); // camadas base (ortofotos, WMS, GeoTIFF) do município
app.use('/api/camadas-externas', require('./routes/camadasExternas')); // camadas de outros servidores de mapas: WMS, WFS, ArcGIS e blocos (F032)
app.use('/api/indicadores', require('./routes/indicadores'));     // painel de indicadores: páginas, seções, cards e gráficos configuráveis (F085 a F089)
app.use('/api/busca', require('./routes/busca'));                 // barra de pesquisa geral do mapa (F070)
app.use('/api/pesquisas', require('./routes/pesquisas'));         // pesquisa configurável: camada base e campos escolhidos pelo administrador (F072)
app.use('/api/rasters', require('./routes/rasters'));             // imagens TIFF do município: envio em partes, com retomada (F066), e processamento (F067)
app.use('/api/camadas', require('./routes/camadasPastas'));        // pastas e subpastas das camadas do município e o modo de apresentação (F039)
app.use('/api/camadas', require('./routes/camadasVetoriais'));   // camadas vetoriais do município: importar, exportar, excluir e alterar propriedades (F035)
app.use('/api/camadas', require('./routes/camadasEdicao'));        // edição da geometria dessas camadas pelo editor do mapa (F096)
app.use('/api/camadas', require('./routes/camadasAnexos'));        // anexos das feições dessas camadas (F043)
app.use('/api/pgv',          require('./routes/pgv'));         // planta genérica de valores: amostras, polos, cálculo e modelos salvos
app.use('/api/pgv',          require('./routes/pgvParametros')); // etapa 2: CUB, depreciação, homogeneização, configuração e simulação de IPTU
app.use('/api/pgv',          require('./routes/pgvAvaliacao'));  // etapa 4: avaliação de imóvel pelas amostras num perímetro de interesse
app.use('/api/rural',        require('./routes/rural'));         // cadastro rural e ITR
app.use('/api/processo',     require('./routes/processo'));      // processo digital: fluxos BPMN, formulários, categorias e equipes
app.use('/api/processo',     require('./routes/solicitacoes'));  // processo digital: solicitações que seguem os fluxos ativos
app.use('/api/processo',     require('./routes/solicitacaoApp')); // aplicativo do cidadão: local no mapa, fotos e mensagens das solicitações
app.use('/api/recadastramento', require('./routes/recadastramento')); // recadastramento: plano de trabalho por recadastrador (F142)
app.use('/api/imagens360', require('./routes/imagens360'));           // imagens 360° terrestres e aéreas: camadas, envio, visualizador e melhor foto (F079)
app.use('/api/maquetes', require('./routes/maquetes3d'));           // maquete digital: elementos GLB georreferenciados, posicionamento e acesso por perfil (F060)
app.use('/api/bim', require('./routes/bimIfc'));                    // projetos BIM (IFC) e regras de verificação (IDS) (F061)
app.use('/api/nuvens', require('./routes/nuvemPontos'));             // nuvens de pontos 3D (COPC) do município (F059)
app.use('/api/patrimonio', require('./routes/patrimonio'));          // patrimônio público: bens por finalidade, incorporação, utilidade pública, concessão e documentos (F181)
app.use('/api/documentos', require('./routes/documentos'));          // modelos de documento: editor, imagens, prévia e emissão em PDF (F125 a F127)
app.use('/api/publico', require('./routes/documentos').publico);     // os modelos públicos, na consulta pública
app.use('/api/manutencao', require('./routes/manutencao'));          // arborização e iluminação pública: itens, chamados, ordens de serviço, estoque e fotos (F182, F183)
app.use('/api/cemiterios', require('./routes/cemiterios'));          // cemitérios: quadras, jazigos, sepultamentos e titulares, com o lugar no mapa (F185)
app.use('/api/habitacao', require('./routes/habitacao'));            // social e habitacional: famílias, índice do município, candidatos e mutuários, ocorrências e gráficos (F184)
app.use('/api/ows', require('./routes/ows'));                       // geosserviços WMS e WFS do município, com a chave da API de integração ou só o aberto pelo administrador (F031)
app.use('/api/geoportal', require('./routes/geoportal'));           // geoportal da IDE municipal: camadas abertas, metadados no Perfil MGB 2.0 e o que o administrador escreve deles (F012)
app.use('/api/integracao', require('./routes/integracao'));         // API de leitura do cadastro para outros sistemas da prefeitura, por chave, com o documento OpenAPI (F138)
app.use('/api/redesim', require('./routes/locacional'));            // consultas locacionais da REDESIM: recebimento por chave, resposta pelo zoneamento, lista e mapa (F139)
app.use('/api/app', require('./routes/appCidadao'));               // aplicativo do cidadão: conta, perfil e camadas (F147)
app.use('/api/sinter', require('./routes/sinter'));                 // SINTER/CIB: correspondência dos campos, envio das unidades imobiliárias e gravação do CIB (F140)
app.use('/api/tributario', require('./routes/tributario'));         // sistema tributário: webservice configurável, fila, prioridade e situação de cada cadastro (F137)

const { purgarCacheRelatos, estadoPurga } = require('./purgaCacheFotos');

app.get('/health', (req, res) =>
  res.json({ status: 'ok', ts: new Date(), version: 'SGA v3', municipios: 497, cacheFotos: estadoPurga() })
);

const PORT = process.env.PORT || 4000;
const servidor = app.listen(PORT, () => {
  console.log(`SGA API rodando na porta ${PORT}`);
  auditoria.iniciarLimpeza();   // a cada hora, apaga as requisições que passaram do prazo de guarda ou do limite de registros
  purgarCacheRelatos();   // C03: tira da CDN as fotos de relatos guardadas quando o bucket era público
  // processo digital: a cada minuto, a solicitação com o prazo do temporizador vencido vai sozinha para a fase de destino
  setInterval(() => require('./routes/solicitacoes').vencidosTodos(), 60 * 1000).unref();
  // imagens TIFF: a cada minuto, segue a fila de processamento e retoma o que um servidor interrompido deixou pela metade
  setInterval(() => require('./rasterProcesso').seguir(), 60 * 1000).unref();
  // integração tributária: a cada minuto, os cadastros que mudaram entram na fila e seguem para o sistema tributário do município
  setInterval(() => require('./tributarioFila').seguir(), 60 * 1000).unref();
});
// o proxy do Render reaproveita conexões paradas por até 120 s, e o Node as fecha em 5 s: a que ele reaproveita bem nessa hora cai (502 de vez em quando).
// fonte: https://community.render.com/t/some-percentage-of-requests-are-returning-502/281
servidor.keepAliveTimeout = 125000; servidor.headersTimeout = 130000;

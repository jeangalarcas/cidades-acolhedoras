/**
 * SGA — Mapa OSM + Camadas
 */
const MapaPage = {
  render() {
    return `
    <div class="page" id="p-mapa">
      <div class="page-header">
        <div>
          <div class="page-title">Mapa de Risco</div>
          <div class="page-sub">OpenStreetMap · CPRM GeoSGB · ANA HidroWeb</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-outline" onclick="MapUtils.initMainMap()">↺ Recentrar</button>
          <button class="btn btn-outline" onclick="CamadasMapa.exportarPNG()" title="Baixa a vista atual do mapa como imagem PNG">🖼 Exportar PNG</button>
          <button class="btn btn-outline" onclick="FerramentasMapa.imprimir()" title="Imprimir ou salvar em PDF o mapa como está na tela">🖨 Imprimir mapa</button>
        </div>
      </div>

      <!-- TOOLBAR DE CAMADAS -->
      <div class="map-toolbar">
        <span style="font-size:11px;font-weight:700;color:var(--text-2);margin-right:4px">Camadas:</span>
        <button id="lb-risco"  class="layer-btn on"      onclick="toggleLayer('risco')">🔴 Zonas de risco</button>
        <button id="lb-hidrov" class="layer-btn on-blue"  onclick="toggleLayer('hidrov')">📏 Réguas ANA</button>
        <button id="lb-pluvio" class="layer-btn on-amber" onclick="toggleLayer('pluvio')">🌧 Pluviômetros</button>
        <button id="lb-cprm"   class="layer-btn"         onclick="toggleLayer('cprm')" title="Setorização de Risco Geológico — serviço oficial do SGB/CPRM; clique num setor para ver os dados">🟣 Setores de risco (SGB)</button>
        <button id="lb-abrigo" class="layer-btn"         onclick="toggleLayer('abrigo')">🏠 Abrigos</button>
        <button id="lb-rota"   class="layer-btn"         onclick="toggleLayer('rota')">🟢 Rotas de fuga</button>
        <button id="lb-bacias" class="layer-btn"         onclick="BaciasCamada.toggle()">🌊 Bacias</button>
      </div>

      <!-- CAMADAS OFICIAIS IBGE (desligadas por padrão · carregam sob demanda) -->
      <div class="map-toolbar" style="border-top:none">
        <span style="font-size:11px;font-weight:700;color:var(--text-2);margin-right:4px" title="Fontes: IBGE Malha 2022 · Bairros CD2022 + Censo 2022 · BC250 v2025">IBGE:</span>
        <button id="lg-uf"      class="layer-btn" onclick="GeoOficial.toggle('uf')">🗺 Limite RS</button>
        <button id="lg-mun"     class="layer-btn" onclick="GeoOficial.toggle('mun')">🔲 Municípios</button>
        <button id="lg-bairros" class="layer-btn" onclick="GeoOficial.toggle('bairros')">🏘 Bairros</button>
        <button id="lg-rios"    class="layer-btn" onclick="GeoOficial.toggle('rios')">〰 Rios BC250</button>
        <button id="lg-massas"  class="layer-btn" onclick="GeoOficial.toggle('massas')">🔵 Lagos/Massas</button>
        <button id="of-tiles"   class="layer-btn on-blue" onclick="GeoOficial.alternarTiles()" title="As camadas do IBGE e as Zonas de risco são desenhadas por blocos vetoriais (tiles MVT/PBF): só os blocos da área do mapa são baixados, em vez do arquivo inteiro. Desligado, voltam ao GeoJSON inteiro">🧩 Blocos vetoriais (MVT)</button>
        <span id="of-status" style="font-size:11px;color:#b23b00"></span>
        <span style="font-size:11px;font-weight:700;color:var(--text-2);margin:0 4px 0 10px">GIS:</span>
        <button id="wg-dist" class="layer-btn" onclick="MedirMapa.distancia()" title="Cliques adicionam pontos; duplo clique encerra">📏 Medir distância</button>
        <button id="wg-area" class="layer-btn" onclick="MedirMapa.area()" title="Cliques desenham o polígono; duplo clique fecha">⬛ Medir área</button>
        <button class="layer-btn" onclick="MedirMapa.limpar()">✕</button>
        <button id="wg-camadas" class="layer-btn" onclick="CamadasMapa.abrir()" title="Lista das camadas, ordem, estilo, rótulos, exportação (GeoJSON, KML, Shapefile, DXF, XLSX), mapa base e comparador">🗂 Camadas e estilos</button>
        <button id="wg-cmun" class="layer-btn" onclick="CamadasMunicipio.abrir()" title="Camadas vetoriais gravadas do município: importar arquivo GeoJSON (ou Shapefile .zip) como camada nova, exportar, alterar as propriedades, excluir e ligar no mapa">📥 Camadas do município</button>
        <button id="wg-ext" class="layer-btn" onclick="CamadasExternas.abrir()" title="Camadas de outros servidores de mapas (WMS, WFS, ArcGIS e blocos): ligar, consultar no mapa e ver a legenda; o administrador cadastra os serviços">🌐 Camadas externas</button>
        <button id="wg-pesq" class="layer-btn" onclick="PesquisaMunicipio.abrir()" title="Pesquisas do município: escolha a pesquisa, preencha os campos e veja o resultado em tabela e no mapa; quem configura o cadastro escolhe a camada e os campos de cada uma">🔍 Pesquisar</button>
        <button id="wg-tema" class="layer-btn" onclick="TematicoMapa.abrir()" title="Mapa temático de uma camada: classes, gradiente contínuo, superfície interpolada, cartograma (círculos ou pizzas), calor ou agrupamento, com legenda; os temas podem ser salvos">🎨 Mapa temático</button>
          <button id="wg-sv" class="layer-btn" onclick="CadastroMapa.streetViewNoMapa()" title="Clique no botão e depois num ponto do mapa: abre o Street View do Google naquele ponto">🚶 Street View</button>
          <button id="wg-360" class="layer-btn" onclick="Imagens360.noMapa()" title="Clique no botão e depois num ponto do mapa: abre a imagem 360° mais próxima daquele ponto (das camadas de imagens 360° que você pode ver), olhando para ele">🌐 360°</button>
          <button id="wg-3d" class="layer-btn" onclick="Mapa3D.alternar()" title="Mostra o cadastro em 3D no mesmo lugar do mapa: edificações pela altura (pavimentos) e as unidades (apartamentos, salas, lojas) no pavimento delas; arraste para mover, botão direito ou Ctrl + arrastar para girar e inclinar">🧊 3D</button>
          <button id="wg-cota" class="layer-btn" onclick="RelevoMapa.cotaNoMapa()" title="Clique num ponto do mapa para ler a cota do terreno; um segundo clique dá o desnível, a distância e a inclinação entre os dois pontos. O painel deixa escolher o modelo de elevação: o MDT ou o MDS cadastrado para o município, um arquivo GeoTIFF do seu computador ou o modelo global (cerca de 30 m entre pontos, que não substitui levantamento topográfico)">⛰ Cota / desnível</button>
          <button id="wg-perfil" class="layer-btn" onclick="RelevoMapa.perfilNoMapa()" title="Marque um trajeto por cliques (duplo clique conclui): gráfico do perfil altimétrico, cotas mínima e máxima, subida e descida acumuladas, declividade, tabela e CSV. O painel deixa escolher o modelo de elevação (MDT ou MDS do município, arquivo do computador ou o modelo global); ao trocar o modelo, o perfil do mesmo trajeto é refeito">📈 Perfil altimétrico</button>
          <button id="wg-rota" class="layer-btn" onclick="RotasMapa.abrir()" title="Marque a origem, as paradas e o destino no mapa: a rota pelas vias, com cada segmento, o passo a passo, as rotas sugeridas, a distância total e o tempo estimado">🧭 Rota</button>
          <button id="wg-editar" class="layer-btn" onclick="EditorMapa.abrir()" title="Desenhar e editar pontos, linhas e polígonos: por cliques, por coordenadas ou por azimute e distância; mover, girar, espelhar, unir, dividir, buffer; memorial do polígono desenhado">✏️ Editar / desenhar</button>
        <button class="layer-btn" onclick="FerramentasMapa.abrirImportacao()" title="Abre um GeoJSON ou um Shapefile compactado (.zip com .shp, .dbf e .prj) para ver no mapa; fica só nesta sessão">📂 Importar camada</button>
      </div>

      <!-- CADASTRO IMOBILIÁRIO (só aparece quando o município tem cadastro carregado · exige login) -->
      <div class="map-toolbar" id="cad-toolbar" style="border-top:none;display:none">
        <span style="font-size:11px;font-weight:700;color:var(--text-2);margin-right:4px" title="Lotes, quadras e eixos de logradouro do cadastro do município. Clique num lote para ver a ficha e gerar o memorial descritivo.">Cadastro:</span>
        <button id="cad-quadras"     class="layer-btn" onclick="CadastroMapa.toggle('quadras')" title="Quadras do cadastro (a partir do zoom 14)">▦ Quadras</button>
        <button id="cad-lotes"       class="layer-btn" onclick="CadastroMapa.toggle('lotes')" title="Lotes do cadastro (a partir do zoom 16). Clique num lote para abrir a ficha.">▱ Lotes</button>
        <button id="cad-logradouros" class="layer-btn" onclick="CadastroMapa.toggle('logradouros')" title="Eixos de logradouro do cadastro (a partir do zoom 14)">🛣 Eixos de logradouro</button>
        <button id="cad-tiles" class="layer-btn" style="display:none" onclick="CadastroMapa.alternarTiles()" title="Desenhar lotes, quadras, eixos e edificações por blocos vetoriais (tiles MVT/PBF gerados no banco): aparecem a partir de zooms menores (lotes a partir do 13) e sem limite de feições por tela. O clique no lote abre a ficha. Desligado, volta ao modo normal">🧩 Blocos vetoriais (MVT)</button>
        <input id="cad-q" type="search" name="busca-cadastro" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore placeholder="Inscrição, lote, quadra ou logradouro" aria-label="Buscar no cadastro" onkeydown="if(event.key==='Enter')CadastroMapa.buscar()">
        <button class="layer-btn" onclick="CadastroMapa.buscar()" title="Busca por inscrição imobiliária, código do lote, número da quadra ou nome do logradouro">🔎 Buscar</button>
        <button class="layer-btn" onclick="CadastroMapa.abrirHistorico()" title="Alterações do cadastro: quem, quando, motivo, antes e depois; o administrador pode restaurar">🕘 Histórico</button>
        <button class="layer-btn" onclick="ConsultaCadastro.abrir()" title="Lotes no entorno de um ponto, de um lote ou do desenho, e por quadra, logradouro, inscrição ou área; resultado no mapa e em tabela, com exportação em XLSX, CSV, XML e PDF">📋 Consultar / relatório</button>
        <button class="layer-btn" onclick="AnexosCadastro.abrirArquivos()" title="Arquivos do município: gerais (em pastas) e anexados a lotes e quadras, guardados em local privado">📁 Arquivos</button>
        <button class="layer-btn" onclick="BicCadastro.abrirGestao()" title="Campos do Boletim de Informação Cadastral, técnicos responsáveis (quem pode ver dados pessoais) e registro das consultas">🗂 BIC e acesso</button>
        <button id="cad-edif" class="layer-btn" onclick="EdificacoesCadastro.toggle()" title="Edificações (unidades imobiliárias) do cadastro, pintadas pela situação; a partir do zoom 17. Clique numa edificação para abrir a ficha. Para registrar uma, desenhe o contorno em Editar / desenhar e grave na camada Edificações">🏠 Edificações</button>
        <button class="layer-btn" onclick="EdificacoesCadastro.abrirGestao()" title="Lista das edificações do município por situação (irregulares, em regularização, regulares), com ficha, carta de notificação e CSV">📋 Lista de edificações</button>
        <button id="cad-numeracao" class="layer-btn" onclick="NumeracaoPredial.abrir()" title="Numeração predial por logradouro: clique no eixo; o sistema acha os lotes de frente e o lado par ou ímpar; ajuste a extremidade inicial, os lados, os números iniciais e os lotes; salve para comparar com o cadastro">🔢 Numeração predial</button>
        <button id="cad-zonas" class="layer-btn" onclick="ViabilidadeCadastro.toggle()" title="Zoneamento do município: cada zona com a sigla sobre o polígono e a legenda; a partir do zoom 12. Clique na sigla de uma zona, ou na legenda, para ver os parâmetros. Os polígonos entram por Editar / desenhar, na camada Zoneamento">🏙 Zoneamento</button>
        <button id="cad-divisoes" class="layer-btn" onclick="TerritoriosCadastro.menu(this)" title="Divisões territoriais do cadastro (bairros, distritos, setores e loteamentos) e seções (faces de quadra), com o nome ou o código sobre cada feição (clique para abrir a ficha). Entram por Editar / desenhar → Gravar no cadastro, por importação de arquivo ou, as seções, por “Propor seções nesta área”">🗺 Divisões e seções</button>
        <button id="cad-importar" class="layer-btn" onclick="ImportacaoCadastro.abrir()" title="Importar arquivo para o cadastro (administrador): GeoJSON ou Shapefile .zip para lotes, quadras, logradouros, edificações, zonas, bairros, distritos, setores ou loteamentos; confere antes, grava com motivo e histórico, e pode ser desfeito">📥 Importar para o cadastro</button>
        <button id="cad-mesclar" class="layer-btn" onclick="MesclagemCadastro.abrir()" title="Mesclar planilha no cadastro (administrador): CSV ou XLSX cruzado por chave (inscrição, código, id…) para atualizar campos e atributos de uma camada; confere antes, grava com motivo e histórico, e pode ser desfeito">🔗 Mesclar planilha</button>
        <button id="cad-carga-bol" class="layer-btn" onclick="CargaBoletim.abrir()" title="Carga do boletim e das pessoas (administrador e técnico responsável): planilha CSV ou XLSX com uma linha por lote para gravar em massa os valores do boletim cadastral e os proprietários; confere antes, grava com motivo e histórico, e pode ser desfeita">📥 Carga do boletim</button>
        <button id="cad-pgv" class="layer-btn" onclick="PgvCadastro.abrir()" title="Planta genérica de valores: amostras de mercado no mapa, polos valorizantes, equação do valor do m² pela distância ao polo (R², espúrias, recálculo), valor de cada seção do setor, mapa e relatório; aplicar às seções só pelo administrador, com histórico e desfazer">📈 Planta de valores</button>
        <button id="cad-rural" class="layer-btn" onclick="RuralCadastro.abrir()" title="Cadastro rural e ITR: imóveis rurais com proprietários e dados de INCRA, SIGEF e CAR; uso do solo e valor da terra nua; faixas e alíquotas; cálculo do ITR pelo imóvel ou por um desenho">🌾 Rural e ITR</button>
        <button id="cad-processo" class="layer-btn" onclick="ProcessoDigital.abrir()" title="Processo digital: fluxos de trabalho no editor BPMN, formulários configuráveis, grupos de perguntas, categorias e equipes">🗂 Processo digital</button>
        <button id="cad-recad" class="layer-btn" onclick="Recadastramento.abrir()" title="Recadastramento: planos de trabalho por recadastrador (lotes da consulta ou pelo clique), etapa de cada lote no mapa (pendente, visitado, vetorizado, recadastrado, sem acesso) e gráfico do andamento">🧭 Recadastramento</button>
        <button id="cad-360" class="layer-btn" onclick="Imagens360.abrir()" title="Imagens 360° terrestres e aéreas: camadas (acesso restrito ao perfil, usuários do município ou público), envio das fotos com a posição do GPS, pontos no mapa e visualizador">🌐 Imagens 360°</button>
        <button id="cad-maq" class="layer-btn" onclick="Maquetes3D.abrirJanela()" title="Maquetes digitais: elementos 3D (GLB) georreferenciados, posicionados no mapa 3D (altura, escala, rumo, inclinação e rotação), com acesso por perfil">🏙 Maquetes digitais</button>
        <button id="cad-bim" class="layer-btn" onclick="BimIfc.abrirJanela()" title="Projetos BIM (IFC): visualizador com a árvore de elementos e análise de inconformidades pelas regras oficiais do IFC e pelas regras do município no formato IDS, com exportação em CSV, XLSX, XML e PDF">🏗 Projetos BIM</button>
        <button id="cad-nuv" class="layer-btn" onclick="NuvemPontos.abrirJanela()" title="Nuvens de pontos 3D (COPC) do município: ligar no mapa 3D, ver os blocos, carregar por área de interesse, medir distância, altura, área e volume e tirar perfis">☁ Nuvem de pontos</button>
        <button id="cad-loc" class="layer-btn" onclick="Locacional.abrirJanela()" title="Consultas locacionais da REDESIM: lista com filtro por protocolo, data, solicitante e status, resposta automática pelo zoneamento, deferir ou indeferir com o motivo, e a camada das consultas no mapa">🏢 Consultas REDESIM</button>
        <button id="cad-cib" class="layer-btn" onclick="SinterCib.abrirJanela()" title="SINTER / CIB: o código do Cadastro Imobiliário Brasileiro de cada lote, a lista dos lotes com e sem CIB e, para o administrador, a correspondência dos campos, a conferência, o arquivo e o envio das unidades ao Sinter">🏛 SINTER / CIB</button>
        <button id="cad-trib" class="layer-btn" onclick="TributarioCadastro.abrir()" title="Sistema tributário: a situação de cada cadastro na integração (pendente, atualizado, com erro), os prioritários e, para o administrador, o webservice do fornecedor">🧾 Tributário</button>
        <button id="cad-patri" class="layer-btn" onclick="PatrimonioPublico.abrir()" title="Patrimônio público: os bens imóveis do município no mapa, na cor da finalidade, com dados, incorporação e desincorporação, utilidade pública, concessões e documentos">🏛 Patrimônio público</button>
        <button id="cad-arv" class="layer-btn" onclick="ManutencaoUrbana.arborizacao.abrir()" title="Arborização: as árvores no mapa, com espécie, estado e fotos; chamados de poda, corte, manejo e plantio; ordens de serviço e relatórios">🌳 Arborização</button>
        <button id="cad-luz" class="layer-btn" onclick="ManutencaoUrbana.iluminacao.abrir()" title="Iluminação pública: os postes no mapa, com lâmpada, potência e o lote vinculado; chamados de reparo, instalação, substituição e retirada; ordens de serviço, estoque de material e relatórios">💡 Iluminação pública</button>
        <button id="cad-cem" class="layer-btn" onclick="CemiteriosCadastro.abrir()" title="Cemitérios: quadras e jazigos no mapa, na cor da situação, com os sepultamentos, as saídas, as concessões e os titulares">🪦 Cemitérios</button>
        <button id="cad-hab" class="layer-btn" onclick="HabitacaoCadastro.abrir()" title="Social e habitacional: famílias, índice de vulnerabilidade do município, candidatos e mutuários dos programas, unidades, ocorrências e gráficos (só o administrador e os técnicos responsáveis)">🏘 Social e habitacional</button>
        <button id="cad-doc" class="layer-btn" onclick="DocumentosModelos.abrir()" title="Modelos de documento: editor visual dos PDFs emitidos na ficha de cada feição (textos, imagens, tabelas, mapa e campos da camada), com vários modelos por camada">📄 Modelos de documento</button>
        <button id="cad-api" class="layer-btn" onclick="ApiIntegracao.abrir()" title="API de integração: chaves para outros sistemas da prefeitura, como o de aprovação de projetos, consultarem o cadastro (só leitura), com a documentação">🔌 API de integração</button>
        <button id="cad-gestao" class="layer-btn" onclick="TerritoriosCadastro.gestao()" title="Gestão do cadastro: uma área para cada entidade com geometria (lotes, quadras, logradouros, edificações, zonas, bairros, distritos, setores e loteamentos) para procurar, listar com as medidas, localizar no mapa, abrir, levar ao editor e exportar em CSV">🗂 Gestão do cadastro</button>
        <button class="layer-btn" onclick="ViabilidadeCadastro.abrirGestao()" title="Zonas do município, parâmetros urbanísticos de cada uma e tabela de atividades (CNAE) por zona; o administrador cadastra conforme a lei municipal">📑 Zonas e regras</button>
        <button id="cad-viab" class="layer-btn" onclick="ViabilidadeCadastro.consultar()" title="Consulta de viabilidade pelo zoneamento: clique no lote para ver o que a zona permite edificar, se o lote comporta parcelamento e se a atividade (CNAE) é permitida; com a consulta prévia para imprimir ou salvar em PDF">✅ Viabilidade</button>
        <span id="cad-status" style="font-size:11px;color:var(--text-2)"></span>
      </div>

      <!-- CAMADAS DE CHEIA (BHO/ANA · SGB · IPH-UFRGS · simulação HAND · sob demanda) -->
      <div class="map-toolbar" style="border-top:none">
        <span style="font-size:11px;font-weight:700;color:var(--text-2);margin-right:4px" title="Fontes: BHO 2017 (ANA) · Manchas SGB/CPRM e IPH-UFRGS · Simulação HAND (ANADEM 30m) · CNEFE 2022 (IBGE)">CHEIAS:</span>
        <button id="lc-fluxo"   class="layer-btn" onclick="CamadasCheia.toggleFluxo()" title="Escoamento animado no sentido real do fluxo (topologia BHO/ANA)">🌊 Escoamento</button>
        <button id="lc-manchas" class="layer-btn" onclick="CamadasCheia.toggleManchas()" title="Manchas oficiais por cota de régua — Montenegro, S.S. do Caí, Lajeado, Alegrete, Uruguaiana">🟦 Manchas oficiais</button>
        <button id="lc-hand"    class="layer-btn" onclick="CamadasCheia.toggleSimulada()" title="SIMULAÇÃO HAND (região de Canoas) — não considera diques/bombas">🟪 Simulação (Canoas)</button>
      </div>

      <!-- MAPA + LEGENDA -->
      <div class="map-wrap" style="flex:1;display:flex;flex-direction:column;margin:0;border-radius:0">
        <div id="leaflet-map" style="flex:1"></div>
        <div class="map-legend">
          <div class="map-legend-title" title="Classificação de protótipo com valores sintéticos — não é dado oficial">RISCO BASE (PROTÓTIPO)</div>
          ${[
            ['#7B0000','Crítico (5)'],
            ['#B83A2E','Alto (4)'],
            ['#E8A23A','Médio-Alto (3)'],
            ['#C9B830','Médio (2)'],
            ['#4BAF82','Baixo (1)'],
          ].map(([cor,label]) => `
            <div class="legend-row">
              <div class="legend-dot" style="background:${cor}"></div>
              <span style="font-size:10px">${label}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>`;
  },
};
window.MapaPage = MapaPage;
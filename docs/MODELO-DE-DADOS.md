# Modelo de dados

Gerado do banco por `scripts/modelo-de-dados.js`, com o esquema base do monitoramento (`docker/banco/15-esquema-base.sql`) e todas as migrações aplicadas. Não edite à mão: rode o programa de novo.

- Banco: PostgreSQL com PostGIS. As geometrias usam o tipo `geometry` do padrão OGC Simple Features for SQL e estão registradas em `geometry_columns` e `spatial_ref_sys`.
- Dados geográficos e tabulares ficam no mesmo banco, ligados por chave. `cod_ibge` separa os municípios.
- Guarda: SIRGAS 2000 (EPSG:4674), o sistema oficial do Brasil. O esquema `sga_sfs` oferece as camadas em EPSG:3857, com índice próprio.
- Todas as 46 colunas de geometria têm índice espacial (GiST).
- Atributos importados ficam em `atributos` ou `propriedades` (JSON), com a chave que tinham no arquivo.
- As tabelas do monitoramento climático (municípios, estações, alertas, relatos, bacias, manchas e endereços do CNEFE) são anteriores às migrações e vêm de `docker/banco/15-esquema-base.sql`. As geometrias delas estão em WGS 84 (EPSG:4326).

## Geometrias

| Tabela | Coluna | Tipo | EPSG |
|---|---|---|---|
| `bacias_rs` | `geom` | MULTIPOLYGON | 4326 |
| `cad_bairros` | `geom` | MULTIPOLYGON | 4674 |
| `cad_distritos` | `geom` | MULTIPOLYGON | 4674 |
| `cad_edificacoes` | `geom` | MULTIPOLYGON | 4674 |
| `cad_logradouros` | `geom` | MULTILINESTRING | 4674 |
| `cad_loteamentos` | `geom` | MULTIPOLYGON | 4674 |
| `cad_lotes` | `geom` | MULTIPOLYGON | 4674 |
| `cad_numeracoes` | `eixo` | LINESTRING | 4674 |
| `cad_quadras` | `geom` | MULTIPOLYGON | 4674 |
| `cad_secoes` | `geom` | MULTILINESTRING | 4674 |
| `cad_setores` | `geom` | MULTIPOLYGON | 4674 |
| `cad_unidades` | `geom` | MULTIPOLYGON | 4674 |
| `cad_zonas` | `geom` | MULTIPOLYGON | 4674 |
| `cam_feicoes` | `geom` | GEOMETRY | 4674 |
| `cam_versoes` | `geom` | GEOMETRY | 4674 |
| `cem_cemiterios` | `geom` | POINT, POLYGON, MULTIPOLYGON | 4674 |
| `cem_jazigos` | `geom` | POINT, POLYGON, MULTIPOLYGON | 4674 |
| `cem_quadras` | `geom` | POLYGON, MULTIPOLYGON | 4674 |
| `cnefe_enderecos` | `geom` | POINT | 4326 |
| `cnefe_enderecos_4300406` | `geom` | POINT | 4326 |
| `cnefe_enderecos_4304606` | `geom` | POINT | 4326 |
| `cnefe_enderecos_4311403` | `geom` | POINT | 4326 |
| `cnefe_enderecos_4312401` | `geom` | POINT | 4326 |
| `cnefe_enderecos_4319505` | `geom` | POINT | 4326 |
| `cnefe_enderecos_4322400` | `geom` | POINT | 4326 |
| `estacoes_ana` | `geom` | POINT | 4326 |
| `hab_familias` | `geom` | POINT | 4674 |
| `hidrografia_trechos` | `geom` | LINESTRING | 4326 |
| `i360_imagens` | `geom` | POINT | 4326 |
| `loc_consultas` | `geom` | POINT | 4674 |
| `m3d_elementos` | `geom` | POINT | 4326 |
| `manchas_inundacao` | `geom` | MULTIPOLYGON | 4326 |
| `manchas_simuladas` | `geom` | MULTIPOLYGON | 4326 |
| `mnt_chamados` | `geom` | POINT | 4674 |
| `mnt_itens` | `geom` | POINT | 4674 |
| `pat_bens` | `geom` | POINT, POLYGON, MULTIPOLYGON | 4674 |
| `pgv_amostras` | `geom` | POINT | 4674 |
| `pgv_avaliacao_versoes` | `perimetro` | MULTIPOLYGON | 4674 |
| `pgv_avaliacao_versoes` | `ponto` | POINT | 4674 |
| `pgv_avaliacoes` | `perimetro` | MULTIPOLYGON | 4674 |
| `pgv_avaliacoes` | `ponto` | POINT | 4674 |
| `pgv_polos` | `geom` | POINT | 4674 |
| `proc_solic_locais` | `geom` | POINT | 4674 |
| `proc_solicitacoes` | `geom` | POINT | 4674 |
| `rur_imoveis` | `geom` | MULTIPOLYGON | 4674 |
| `rur_usos` | `geom` | MULTIPOLYGON | 4674 |

## Camadas em EPSG:3857

Visões de leitura do esquema `sga_sfs`, sem os atributos importados.

| Visão | Tipo | EPSG |
|---|---|---|
| `sga_sfs.bairros` | MULTIPOLYGON | 3857 |
| `sga_sfs.camadas_feicoes` | GEOMETRY | 3857 |
| `sga_sfs.distritos` | MULTIPOLYGON | 3857 |
| `sga_sfs.edificacoes` | MULTIPOLYGON | 3857 |
| `sga_sfs.logradouros` | MULTILINESTRING | 3857 |
| `sga_sfs.loteamentos` | MULTIPOLYGON | 3857 |
| `sga_sfs.lotes` | MULTIPOLYGON | 3857 |
| `sga_sfs.quadras` | MULTIPOLYGON | 3857 |
| `sga_sfs.secoes` | MULTILINESTRING | 3857 |
| `sga_sfs.setores` | MULTIPOLYGON | 3857 |
| `sga_sfs.unidades` | MULTIPOLYGON | 3857 |
| `sga_sfs.zonas` | MULTIPOLYGON | 3857 |

## Cadastro territorial

### `cad_3d_config`

Cena 3D do cadastro — altura do pavimento por município (SGA, F058)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `altura_pavimento_m` | numeric(4,2) | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `cad_acessos_pessoais`

Cadastro imobiliário — registro de consultas e alterações de dados pessoais, sem o dado em si (LGPD) (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `usuario_id` | text |  |
| `usuario_email` | text |  |
| `acao` | text | sim |
| `alvo` | text |  |
| `feito_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_anexos`

Cadastro imobiliário — registro dos arquivos anexados a feições e dos arquivos gerais do município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `camada` | text | sim |
| `feicao_id` | bigint |  |
| `pasta` | text |  |
| `nome` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `caminho` | text | sim |
| `descricao` | text |  |
| `enviado_por_id` | text |  |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`

### `cad_bairros`

Cadastro — bairros do município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `codigo` | text |  |
| `nome` | text | sim |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_bic`

Cadastro imobiliário — valores do BIC de cada feição (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `entidade` | text | sim |
| `feicao_id` | bigint | sim |
| `valores` | jsonb | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, entidade, feicao_id)`
- Chave: `PRIMARY KEY (id)`

### `cad_bic_campos`

Cadastro imobiliário — definição dos campos do BIC por município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `entidade` | text | sim |
| `chave` | text | sim |
| `rotulo` | text | sim |
| `grupo` | text | sim |
| `tipo` | text | sim |
| `opcoes` | jsonb | sim |
| `obrigatorio` | boolean | sim |
| `sensivel` | boolean | sim |
| `ordem` | integer | sim |
| `ativo` | boolean | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, entidade, chave)`
- Chave: `PRIMARY KEY (id)`

### `cad_bic_historico`

Cadastro imobiliário — histórico das alterações do BIC (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `entidade` | text | sim |
| `feicao_id` | bigint | sim |
| `motivo` | text | sim |
| `usuario_id` | text |  |
| `usuario_email` | text |  |
| `feito_em` | timestamp with time zone | sim |
| `antes` | jsonb |  |
| `depois` | jsonb |  |

- Chave: `PRIMARY KEY (id)`

### `cad_cargas_boletim`

Cadastro imobiliário — cargas em massa do boletim (BIC) e das pessoas por planilha (SGA, C16)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | uuid | sim |
| `cod_ibge` | integer | sim |
| `motivo` | text | sim |
| `usuario_id` | text |  |
| `usuario_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `linhas` | integer | sim |
| `boletins` | integer | sim |
| `pessoas` | integer | sim |
| `vinculos` | integer | sim |
| `desfeita_em` | timestamp with time zone |  |
| `desfeita_por_email` | text |  |
| `desfeita_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

### `cad_cargas_boletim_itens`

Cadastro imobiliário — o que cada carga em massa fez em cada lote, para poder desfazer (SGA, C16)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `carga_id` | uuid | sim |
| `cod_ibge` | integer | sim |
| `lote_id` | bigint | sim |
| `historico_id` | bigint |  |
| `pessoas_criadas` | bigint[] | sim |
| `vinculos_criados` | bigint[] | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (carga_id) REFERENCES cad_cargas_boletim(id)`

### `cad_consultas_previas`

Consultas prévias de viabilidade emitidas, numeradas por ano (SGA, F164)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `ano` | integer | sim |
| `numero` | integer | sim |
| `lote_id` | bigint | sim |
| `inscricao` | text |  |
| `dados` | jsonb | sim |
| `emitida_por_email` | text |  |
| `emitida_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, ano, numero)`
- Chave: `PRIMARY KEY (id)`

### `cad_distritos`

Cadastro — distritos do município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `codigo` | text |  |
| `nome` | text | sim |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_edificacao_pessoas`

Cadastro imobiliário — vínculo entre edificação ou unidade e pessoa (dado pessoal) (SGA, F135)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `edificacao_id` | bigint | sim |
| `unidade_id` | bigint |  |
| `pessoa_id` | bigint | sim |
| `papel` | text | sim |
| `percentual` | numeric(6,3) |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `encerrado_em` | timestamp with time zone |  |
| `encerrado_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (pessoa_id) REFERENCES cad_pessoas(id)`

### `cad_edificacoes`

Cadastro imobiliário — edificações (unidades imobiliárias) vetorizadas, ligadas ao lote pela posição (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `inscricao` | text |  |
| `cadastro` | text |  |
| `unidade` | text |  |
| `face_quadra` | text |  |
| `numero_predial` | text |  |
| `situacao` | text |  |
| `pavimentos` | text |  |
| `observacao` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_historico`

Cadastro imobiliário — histórico de alterações com motivo, usuário e versões (SGA fase 3)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `camada` | text | sim |
| `feicao_id` | bigint | sim |
| `operacao` | text | sim |
| `motivo` | text | sim |
| `usuario_id` | text |  |
| `usuario_email` | text |  |
| `feito_em` | timestamp with time zone | sim |
| `grupo` | uuid |  |
| `antes` | jsonb |  |
| `depois` | jsonb |  |

- Chave: `PRIMARY KEY (id)`

### `cad_logradouros`

Cadastro imobiliário — eixos de logradouro por município (SGA fase 3)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text |  |
| `tipo` | text |  |
| `situacao` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiLineString,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_lote_pessoas`

Cadastro imobiliário — vínculo entre lote e pessoa (dado pessoal) (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `lote_id` | bigint | sim |
| `pessoa_id` | bigint | sim |
| `papel` | text | sim |
| `percentual` | numeric(6,3) |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `encerrado_em` | timestamp with time zone |  |
| `encerrado_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (pessoa_id) REFERENCES cad_pessoas(id)`

### `cad_loteamentos`

Cadastro — loteamentos do município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `codigo` | text |  |
| `nome` | text | sim |
| `situacao` | text |  |
| `ato` | text |  |
| `observacao` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_lotes`

Cadastro imobiliário — lotes por município (SGA fase 3)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `inscricao` | text |  |
| `cod_lote` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_numeracoes`

Cadastro imobiliário — numerações prediais salvas por logradouro, para consulta e comparação (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `logradouro` | text | sim |
| `tipo` | text |  |
| `comprimento_m` | numeric(10,2) | sim |
| `eixo` | geometry(LineString,4674) | sim |
| `parametros` | jsonb | sim |
| `itens` | jsonb | sim |
| `excluidos` | jsonb | sim |
| `qtd_itens` | integer | sim |
| `observacao` | text |  |
| `criado_por_id` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_permissoes`

Cadastro imobiliário — técnicos responsáveis por município: quem pode ver e alterar dados pessoais (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `usuario_email` | text | sim |
| `usuario_id` | text |  |
| `nivel` | text | sim |
| `observacao` | text |  |
| `concedido_por_email` | text |  |
| `concedido_em` | timestamp with time zone | sim |
| `revogado_em` | timestamp with time zone |  |
| `revogado_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`

### `cad_pessoas`

Cadastro imobiliário — pessoas (dado pessoal: acesso só para técnico responsável) (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `tipo` | text | sim |
| `nome` | text | sim |
| `cpf_cnpj` | text |  |
| `email` | text |  |
| `telefone` | text |  |
| `endereco` | text |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`

### `cad_publico`

Cadastro — campos de cada camada abertos ao acesso sem login, escolhidos pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `camada` | text | sim |
| `campo` | text | sim |
| `publico` | boolean | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge, camada, campo)`

### `cad_quadras`

Cadastro imobiliário — quadras por município (SGA fase 3)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text |  |
| `situacao` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_secoes`

Cadastro — seções (faces de quadra) do município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `codigo` | text | sim |
| `logradouro` | text |  |
| `quadra` | text |  |
| `lado` | text |  |
| `valor_m2` | numeric(14,2) |  |
| `observacao` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiLineString,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_setores`

Cadastro — setores cadastrais do município (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `codigo` | text |  |
| `nome` | text | sim |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `cad_unidades`

Cadastro imobiliário — unidades imobiliárias por pavimento das edificações (SGA, F058)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `edificacao_id` | bigint | sim |
| `pavimento` | smallint | sim |
| `identificacao` | text | sim |
| `tipo` | text | sim |
| `inscricao` | text |  |
| `area_privativa_m2` | numeric(12,2) |  |
| `observacao` | text |  |
| `geom` | geometry(MultiPolygon,4674) |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

### `cad_zona_atividades`

Cadastro — atividades (CNAE) permitidas, permissíveis ou proibidas por zona (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `sigla` | text | sim |
| `cnae` | text | sim |
| `descricao` | text |  |
| `situacao` | text | sim |
| `condicao` | text |  |

- Único: `UNIQUE (cod_ibge, sigla, cnae)`
- Chave: `PRIMARY KEY (id)`

### `cad_zona_regras`

Cadastro — parâmetros urbanísticos de cada zona, digitados pelo administrador conforme a lei municipal (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `sigla` | text | sim |
| `nome` | text |  |
| `parametros` | jsonb | sim |
| `base_legal` | text |  |
| `observacao` | text |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, sigla)`
- Chave: `PRIMARY KEY (id)`

### `cad_zona_vias`

Viabilidade: parâmetros da zona que mudam conforme o tipo da via (SGA, F161)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `sigla` | text | sim |
| `classe` | text | sim |
| `parametros` | jsonb | sim |
| `base_legal` | text |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, sigla, classe)`
- Chave: `PRIMARY KEY (id)`

### `cad_zonas`

Cadastro — polígonos do zoneamento municipal (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `sigla` | text |  |
| `nome` | text |  |
| `atributos` | jsonb | sim |
| `origem` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `geom` | geometry(MultiPolygon,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `mem_confrontantes`

Memorial descritivo: camada auxiliar de onde saem os confrontantes que não estão no cadastro (SGA, F132)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `vetorial_id` | bigint | sim |
| `campo` | text | sim |
| `alcance_m` | numeric(5,2) | sim |
| `antes_dos_lotes` | boolean | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`
- Ligação: `FOREIGN KEY (vetorial_id) REFERENCES cam_camadas(id)`

## Camadas do município

### `cam_anexos`

Arquivos anexados às feições das camadas vetoriais do município (SGA, F043)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `camada_id` | bigint | sim |
| `feicao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `caminho` | text | sim |
| `descricao` | text |  |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES cam_camadas(id)`

### `cam_apresentacao`

Modo de apresentação das camadas do município: lista simples ou pastas e subpastas (SGA, F039)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `modo` | text | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `cam_camadas`

Camadas vetoriais do município, criadas por importação de arquivo (SGA, F035)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `geometria` | text | sim |
| `n_feicoes` | integer | sim |
| `campos` | jsonb | sim |
| `arquivo` | text |  |
| `estado` | text | sim |
| `visivel_inicial` | boolean | sim |
| `zoom_min` | smallint |  |
| `zoom_max` | smallint |  |
| `ordem` | integer | sim |
| `pasta_id` | bigint |  |
| `estilo` | jsonb | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

### `cam_estilos`

Estilo próprio das feições das camadas vetoriais do município (SGA, F043)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `feicao_id` | bigint | sim |
| `camada_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `estilo` | jsonb | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (feicao_id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES cam_camadas(id)`
- Ligação: `FOREIGN KEY (feicao_id) REFERENCES cam_feicoes(id) ON DELETE CASCADE`

### `cam_feicoes`

Feições das camadas vetoriais do município, em SIRGAS 2000, com os atributos do arquivo (SGA, F035)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `camada_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `geom` | geometry(Geometry,4674) | sim |
| `propriedades` | jsonb | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES cam_camadas(id)`

### `cam_historico`

Histórico de alterações das feições das camadas vetoriais do município (SGA, F043)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `camada_id` | bigint | sim |
| `feicao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `operacao` | text | sim |
| `alvo` | text |  |
| `antes` | jsonb | sim |
| `depois` | jsonb | sim |
| `usuario_email` | text |  |
| `feito_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES cam_camadas(id)`
- Ligação: `FOREIGN KEY (feicao_id) REFERENCES cam_feicoes(id) ON DELETE CASCADE`

### `cam_pasta_bases`

Pasta de cada camada base do município (SGA, F039)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `base_id` | bigint | sim |
| `pasta_id` | bigint | sim |
| `cod_ibge` | integer | sim |

- Chave: `PRIMARY KEY (base_id)`
- Ligação: `FOREIGN KEY (base_id) REFERENCES mapa_camadas_base(id) ON DELETE CASCADE`
- Ligação: `FOREIGN KEY (pasta_id) REFERENCES cam_pastas(id) ON DELETE CASCADE`

### `cam_pastas`

Pastas e subpastas das camadas do município: uma árvore para as vetoriais e outra para as camadas base (SGA, F039)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `tipo` | text | sim |
| `nome` | text | sim |
| `pai_id` | bigint |  |
| `ordem` | integer | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (pai_id) REFERENCES cam_pastas(id)`

### `cam_registros`

Registros de atributos vinculados às feições das camadas vetoriais do município (SGA, F038)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `camada_id` | bigint | sim |
| `feicao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `rotulo` | text | sim |
| `dados` | jsonb | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES cam_camadas(id)`
- Ligação: `FOREIGN KEY (feicao_id) REFERENCES cam_feicoes(id) ON DELETE CASCADE`

### `cam_versoes`

Camadas do município: a feição antes de cada alteração da geometria ou exclusão pelo editor (SGA, F096)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `camada_id` | bigint | sim |
| `feicao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `operacao` | text | sim |
| `geom` | geometry(Geometry,4674) | sim |
| `propriedades` | jsonb | sim |
| `registros` | jsonb | sim |
| `estilo` | jsonb |  |
| `motivo` | text |  |
| `usuario_email` | text |  |
| `feito_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES cam_camadas(id)`

## Mapa: imagens de fundo, serviços e temas

### `mapa_camadas_base`

Camadas base (ortofotos, mapas de fundo) do município, configuradas pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `grupo` | text | sim |
| `tipo` | text | sim |
| `url` | text | sim |
| `wms_camadas` | text |  |
| `wms_formato` | text |  |
| `wms_versao` | text |  |
| `transparente` | boolean | sim |
| `oeste` | double precision |  |
| `sul` | double precision |  |
| `leste` | double precision |  |
| `norte` | double precision |  |
| `zoom_min` | integer | sim |
| `zoom_max` | integer | sim |
| `zoom_nativo_max` | integer |  |
| `opacidade` | double precision | sim |
| `brilho` | double precision | sim |
| `contraste` | double precision | sim |
| `saturacao` | double precision | sim |
| `atribuicao` | text |  |
| `observacao` | text |  |
| `ativo` | boolean | sim |
| `ordem` | integer | sim |
| `criado_por_email` | text |  |
| `atualizado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, nome)`
- Chave: `PRIMARY KEY (id)`

### `mapa_camadas_externas`

Camadas de servidores de mapas externos (WMS, WFS, ArcGIS, XYZ), configuradas pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `url` | text | sim |
| `camadas` | text |  |
| `versao` | text |  |
| `cor` | text | sim |
| `opacidade` | double precision | sim |
| `oeste` | double precision |  |
| `sul` | double precision |  |
| `leste` | double precision |  |
| `norte` | double precision |  |
| `zoom_min` | integer | sim |
| `zoom_max` | integer | sim |
| `atribuicao` | text |  |
| `observacao` | text |  |
| `ativo` | boolean | sim |
| `ordem` | integer | sim |
| `criado_por_email` | text |  |
| `atualizado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, nome)`
- Chave: `PRIMARY KEY (id)`

### `mapa_modelos_elevacao`

Modelos de elevação (MDT/MDS) do município, configurados pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `formato` | text | sim |
| `url` | text | sim |
| `codificacao` | text |  |
| `zoom` | integer |  |
| `fonte` | text |  |
| `datum_vertical` | text |  |
| `observacao` | text |  |
| `ativo` | boolean | sim |
| `ordem` | integer | sim |
| `criado_por_email` | text |  |
| `atualizado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, nome)`
- Chave: `PRIMARY KEY (id)`

### `mapa_temas`

Mapas temáticos salvos por município, válidos para todos os usuários (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `camada_id` | text | sim |
| `camada_nome` | text | sim |
| `config` | jsonb | sim |
| `ativo` | boolean | sim |
| `criado_por_id` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## Geosserviços e geoportal

### `geo_metadados`

Metadados das camadas do geoportal, escritos pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `camada` | text | sim |
| `id` | uuid | sim |
| `dados` | jsonb | sim |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (id)`
- Chave: `PRIMARY KEY (cod_ibge, camada)`

### `geo_servicos`

Camadas que os geosserviços WMS e WFS do município servem sem chave, por escolha do administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `aberto` | boolean | sim |
| `camadas` | text[] | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

## Planta genérica de valores

### `pgv_amostras`

PGV — amostras de mercado imobiliário (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `tipo` | text | sim |
| `valor` | numeric(16,2) | sim |
| `area_m2` | numeric(14,2) | sim |
| `valor_unitario` | numeric(14,2) |  |
| `data` | date | sim |
| `fonte` | text |  |
| `situacao` | text | sim |
| `caracteristicas` | jsonb | sim |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `excluida_em` | timestamp with time zone |  |
| `excluida_por_email` | text |  |
| `motivo_exclusao` | text |  |
| `geom` | geometry(Point,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `pgv_avaliacao_versoes`

PGV — versões gravadas de cada avaliação, que não mudam depois (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `avaliacao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `versao` | integer | sim |
| `titulo` | text | sim |
| `lote_id` | bigint |  |
| `dados` | jsonb | sim |
| `resultado` | jsonb |  |
| `ponto` | geometry(Point,4674) | sim |
| `perimetro` | geometry(MultiPolygon,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (avaliacao_id, versao)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (avaliacao_id) REFERENCES pgv_avaliacoes(id)`

### `pgv_avaliacoes`

PGV — avaliações de imóvel pelas amostras de mercado num perímetro de interesse (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `titulo` | text | sim |
| `lote_id` | bigint |  |
| `versao` | integer | sim |
| `dados` | jsonb | sim |
| `resultado` | jsonb |  |
| `ponto` | geometry(Point,4674) | sim |
| `perimetro` | geometry(MultiPolygon,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `pgv_config`

PGV — origem do IPTU atual, do uso e dos dados das edificações para a simulação de IPTU (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `iptu_atual` | jsonb |  |
| `uso` | jsonb |  |
| `edificacao` | jsonb | sim |
| `cub_referencia` | date |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `pgv_cub`

PGV — CUB por mês de referência, tipologia, estrutura e padrão, informado pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `referencia` | date | sim |
| `tipologia` | text | sim |
| `estrutura` | text | sim |
| `padrao` | text | sim |
| `valor_m2` | numeric(14,2) | sim |
| `coeficiente` | numeric(10,4) | sim |
| `fonte` | text |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `pgv_depreciacao`

PGV — coeficientes de depreciação por conservação e idade aparente, informados pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `conservacao` | text | sim |
| `idade_de` | integer | sim |
| `idade_ate` | integer |  |
| `coeficiente` | numeric(8,4) | sim |
| `fonte` | text |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `pgv_hom_tipos`

PGV — homogeneização (fórmula e fatores) de cada tipo de imóvel (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `tipo` | text | sim |
| `chave` | text | sim |
| `homogeneizacao_id` | bigint | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (homogeneizacao_id) REFERENCES pgv_homogeneizacoes(id)`

### `pgv_homogeneizacoes`

PGV — fórmulas de homogeneização, fatores e lote paradigma, informados pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `formula` | text | sim |
| `fatores` | jsonb | sim |
| `paradigma` | jsonb | sim |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `pgv_modelos`

PGV — modelos de cálculo salvos e aplicação às seções (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `polo_id` | bigint | sim |
| `setor_id` | bigint |  |
| `forma` | text | sim |
| `limite_z` | numeric(6,2) | sim |
| `filtros` | jsonb | sim |
| `descartadas` | bigint[] | sim |
| `parametros` | jsonb | sim |
| `resumo_faces` | jsonb |  |
| `aplicado_grupo` | uuid |  |
| `aplicado_em` | timestamp with time zone |  |
| `aplicado_por_email` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (polo_id) REFERENCES pgv_polos(id)`

### `pgv_outorga`

PGV — fórmula da outorga onerosa do direito de construir, configurada pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `formula` | text | sim |
| `base_legal` | text |  |
| `observacao` | text |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `pgv_polos`

PGV — polos valorizantes (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |
| `geom` | geometry(Point,4674) | sim |

- Chave: `PRIMARY KEY (id)`

### `pgv_tipologias`

PGV — tipologias de amostra e os campos de cada uma, definidos pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `campos` | jsonb | sim |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

## Cadastro rural

### `rur_categorias`

Cadastro rural — categorias (zoneamento) do valor da terra nua, com VTN por hectare (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `vtn_ha` | numeric(14,2) | sim |
| `tributavel` | boolean | sim |
| `aproveitavel` | boolean | sim |
| `utilizada` | boolean | sim |
| `cor` | text |  |
| `fonte` | text |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `rur_imoveis`

Cadastro rural — imóveis rurais com geometria e dados de INCRA, SIGEF e CAR (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `codigo` | text | sim |
| `denominacao` | text |  |
| `nirf_cib` | text |  |
| `incra_sncr` | text |  |
| `ccir` | text |  |
| `sigef` | text |  |
| `car_codigo` | text |  |
| `car_situacao` | text |  |
| `matricula` | text |  |
| `area_documental_ha` | numeric(14,4) |  |
| `localidade` | text |  |
| `observacao` | text |  |
| `geom` | geometry(MultiPolygon,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `rur_imovel_pessoas`

Cadastro rural — pessoas ligadas a cada imóvel rural (dado pessoal: acesso restrito) (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `imovel_id` | bigint | sim |
| `pessoa_id` | bigint | sim |
| `papel` | text | sim |
| `percentual` | numeric(6,3) |  |
| `observacao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `encerrado_em` | timestamp with time zone |  |
| `encerrado_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (imovel_id) REFERENCES rur_imoveis(id)`
- Ligação: `FOREIGN KEY (pessoa_id) REFERENCES cad_pessoas(id)`

### `rur_itr_config`

Cadastro rural — faixas de área e de grau de utilização, alíquotas e valor mínimo do ITR (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `faixas_area` | jsonb | sim |
| `faixas_gu` | jsonb | sim |
| `aliquotas` | jsonb | sim |
| `valor_minimo` | numeric(14,2) |  |
| `base_legal` | text |  |
| `observacao` | text |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `rur_usos`

Cadastro rural — geometrias de uso do solo, cada uma numa categoria do valor da terra nua (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `categoria_id` | bigint | sim |
| `descricao` | text |  |
| `geom` | geometry(MultiPolygon,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (categoria_id) REFERENCES rur_categorias(id)`

## Processo digital

### `proc_categorias`

Processo digital — categorias e subcategorias dos fluxos (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `pai_id` | bigint |  |
| `cor` | text |  |
| `privada` | boolean | sim |
| `ordem` | integer | sim |
| `icone` | bytea |  |
| `icone_tipo` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (pai_id) REFERENCES proc_categorias(id)`

### `proc_equipes`

Processo digital — equipes de trabalho dos fluxos (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `membros` | text[] | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`

### `proc_fluxo_versoes`

Processo digital — versões ativadas de cada fluxo (o que os processos seguem) (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `fluxo_id` | bigint | sim |
| `versao` | integer | sim |
| `nome` | text | sim |
| `categoria_id` | bigint |  |
| `perfis` | text[] | sim |
| `xml` | text | sim |
| `propriedades` | jsonb | sim |
| `modelo` | jsonb | sim |
| `ativado_por_email` | text |  |
| `ativado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (fluxo_id, versao)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (fluxo_id) REFERENCES proc_fluxos(id)`

### `proc_fluxos`

Processo digital — fluxos de trabalho (rascunho em edição e versão ativa) (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `categoria_id` | bigint |  |
| `perfis` | text[] | sim |
| `xml` | text |  |
| `propriedades` | jsonb | sim |
| `modelo` | jsonb | sim |
| `versao_ativa` | integer |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (categoria_id) REFERENCES proc_categorias(id)`

### `proc_formularios`

Processo digital — formulários configuráveis (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `itens` | jsonb | sim |
| `permissoes` | jsonb | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`

### `proc_grupos`

Processo digital — grupos de perguntas reutilizáveis nos formulários (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `campos` | jsonb | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`

### `proc_solic_acessos`

Processo digital — chave de acesso (resumo SHA-256) de quem abriu a solicitação pelo aplicativo (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `chave_hash` | text | sim |
| `consentimento_em` | timestamp with time zone | sim |
| `criado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (solicitacao_id)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_arquivos`

Processo digital — arquivos PDF ou JPEG enviados nos formulários das solicitações (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `etapa_id` | text | sim |
| `campo` | text | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `caminho` | text | sim |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_avisos`

Processo digital — aparelhos que pediram aviso no celular sobre uma solicitação (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `endpoint` | text | sim |
| `p256dh` | text | sim |
| `auth` | text | sim |
| `criado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (solicitacao_id, endpoint)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_eventos`

Processo digital — histórico de cada solicitação (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `tipo` | text | sim |
| `de_etapa` | text |  |
| `para_etapa` | text |  |
| `de_analista` | text |  |
| `para_analista` | text |  |
| `texto` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_fotos`

Processo digital — fotos das solicitações (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `largura` | integer |  |
| `altura` | integer |  |
| `caminho` | text | sim |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_locais`

Processo digital — local da solicitação marcado no mapa e endereço de referência (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `solicitacao_id` | bigint | sim |
| `geom` | geometry(Point,4674) | sim |
| `endereco` | text |  |
| `endereco_origem` | text |  |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (solicitacao_id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_mensagens`

Processo digital — mensagens entre o requerente e a prefeitura e mensagens internas dos analistas (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `autor` | text | sim |
| `autor_email` | text |  |
| `privada` | boolean | sim |
| `texto` | text | sim |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_pareceres`

Processo digital — pareceres sobre o formulário do requerente e as correções dele (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `etapa_id` | text | sim |
| `situacao` | text | sim |
| `texto` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solic_respostas`

Processo digital — respostas do formulário de cada etapa de uma solicitação (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `solicitacao_id` | bigint | sim |
| `etapa_id` | text | sim |
| `formulario_id` | bigint |  |
| `valores` | jsonb | sim |
| `busca` | text |  |
| `busca_pessoal` | text |  |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (solicitacao_id, etapa_id)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (solicitacao_id) REFERENCES proc_solicitacoes(id)`

### `proc_solicitacoes`

Processo digital — solicitações que seguem a versão ativa de um fluxo (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `fluxo_id` | bigint | sim |
| `versao` | integer | sim |
| `categoria_id` | bigint |  |
| `situacao` | text | sim |
| `etapa_id` | text |  |
| `etapa_desde` | timestamp with time zone |  |
| `equipe_id` | bigint |  |
| `analista_email` | text |  |
| `prazo_em` | timestamp with time zone |  |
| `prazo_destino` | text |  |
| `resultado` | text |  |
| `requerente_nome` | text |  |
| `requerente_cpf` | text |  |
| `requerente_telefone` | text |  |
| `requerente_email` | text |  |
| `observacoes` | text |  |
| `geom` | geometry(Point,4674) |  |
| `aberta_por_email` | text |  |
| `aberta_em` | timestamp with time zone | sim |
| `enviada_em` | timestamp with time zone |  |
| `atualizada_em` | timestamp with time zone | sim |
| `encerrada_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (fluxo_id) REFERENCES proc_fluxos(id)`

## Consulta locacional

### `loc_consultas`

Consultas locacionais recebidas da REDESIM ou registradas no SGA, com o resultado e a análise (SGA, F139)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `protocolo` | text | sim |
| `origem` | text | sim |
| `tipo` | text |  |
| `recebida_em` | timestamp with time zone | sim |
| `solicitante_nome` | text |  |
| `solicitante_documento` | text |  |
| `solicitante_email` | text |  |
| `solicitante_telefone` | text |  |
| `nome_empresarial` | text |  |
| `inscricao_imobiliaria` | text |  |
| `cadastro_imobiliario` | text |  |
| `endereco` | jsonb | sim |
| `atividades` | jsonb | sim |
| `area_m2` | numeric(12,2) |  |
| `observacao` | text |  |
| `lote_id` | bigint |  |
| `geom` | geometry(Point,4674) |  |
| `status` | text | sim |
| `automatica` | boolean | sim |
| `motivo` | text |  |
| `orientacoes` | text |  |
| `analise` | jsonb | sim |
| `decidida_em` | timestamp with time zone |  |
| `decidida_por_email` | text |  |
| `resumo_pedido` | text | sim |
| `registrada_por_email` | text |  |

- Único: `UNIQUE (cod_ibge, protocolo)`
- Chave: `PRIMARY KEY (id)`

### `loc_eventos`

Histórico das consultas locacionais: recebimento, resposta automática, decisões, reabertura e lote vinculado (SGA, F139)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `consulta_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `tipo` | text | sim |
| `de_status` | text |  |
| `para_status` | text |  |
| `motivo` | text |  |
| `automatico` | boolean | sim |
| `por_email` | text |  |
| `feito_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (consulta_id) REFERENCES loc_consultas(id) ON DELETE CASCADE`

### `loc_integracao`

Consultas locacionais da REDESIM: configuração do recebimento por município; da chave só o resumo SHA-256 (SGA, F139)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `ativa` | boolean | sim |
| `resposta_automatica` | boolean | sim |
| `chave_hash` | text |  |
| `chave_final` | text |  |
| `chave_criada_em` | timestamp with time zone |  |
| `chave_criada_por_email` | text |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

## Recadastramento

### `rec_auditorias`

Recadastramento — conferências do fiscal em cada lote de um plano (aprovado, com ressalva, reprovado); só acrescenta (SGA, F145, NP50)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `plano_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `resultado` | text | sim |
| `observacao` | text |  |
| `etapa_vista` | text |  |
| `lon` | double precision |  |
| `lat` | double precision |  |
| `precisao_m` | real |  |
| `por_email` | text | sim |
| `em` | timestamp with time zone | sim |
| `recebido_em` | timestamp with time zone | sim |
| `sem_sinal` | boolean | sim |
| `chave` | uuid |  |
| `evento_id` | bigint |  |
| `resultado_envio` | jsonb |  |

- Único: `UNIQUE (chave)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (evento_id) REFERENCES rec_eventos(id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

### `rec_bic_campos`

Recadastramento — campos do BIC que o aplicativo preenche, por município e entidade (SGA, F143)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `entidade` | text | sim |
| `chave` | text | sim |
| `no_app` | boolean | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge, entidade, chave)`

### `rec_bic_envios`

Recadastramento — gravações do BIC feitas pelo aplicativo: quem, quando, plano, campos alterados (só as chaves) e posição do aparelho (SGA, F143)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `plano_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `entidade` | text | sim |
| `feicao_id` | bigint | sim |
| `campos` | text[] | sim |
| `lon` | double precision |  |
| `lat` | double precision |  |
| `precisao_m` | double precision |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

### `rec_eventos`

Recadastramento — histórico do plano: inclusões, retiradas e mudanças de etapa (SGA, F142)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `plano_id` | bigint | sim |
| `lote_id` | bigint |  |
| `tipo` | text | sim |
| `etapa_anterior` | text |  |
| `etapa_nova` | text |  |
| `observacao` | text |  |
| `lon` | double precision |  |
| `lat` | double precision |  |
| `precisao_m` | real |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

### `rec_fotos`

Recadastramento — fotos enviadas pelo aplicativo, ligadas ao plano, ao lote e ao anexo do cadastro (SGA, F146)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `plano_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `entidade` | text | sim |
| `feicao_id` | bigint | sim |
| `anexo_id` | bigint | sim |
| `lon` | double precision |  |
| `lat` | double precision |  |
| `precisao_m` | double precision |  |
| `por_email` | text | sim |
| `em` | timestamp with time zone | sim |

- Único: `UNIQUE (anexo_id)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (anexo_id) REFERENCES cad_anexos(id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

### `rec_offline_envios`

Recadastramento — envios adiados do aplicativo (feitos sem sinal e enviados depois), com a hora do aparelho e a do recebimento (SGA, F145)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `plano_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `tipo` | text | sim |
| `chave` | uuid | sim |
| `feito_em` | timestamp with time zone | sim |
| `recebido_em` | timestamp with time zone | sim |
| `por_email` | text |  |
| `evento_id` | bigint |  |
| `resultado` | jsonb | sim |

- Único: `UNIQUE (chave)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (evento_id) REFERENCES rec_eventos(id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

### `rec_plano_lotes`

Recadastramento — lotes do plano de trabalho e a etapa de cada um (SGA, F142)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `plano_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `etapa` | text | sim |
| `observacao` | text |  |
| `ativo` | boolean | sim |
| `incluido_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (plano_id, lote_id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

### `rec_planos`

Recadastramento — plano de trabalho por recadastrador (SGA, F142)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `recadastrador_email` | text | sim |
| `prazo` | date |  |
| `situacao` | text | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

### `rec_trajeto_pontos`

Recadastramento — posições do aparelho durante o preenchimento do BIC pelo aplicativo (dado de localização de pessoa; SGA, F144)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `plano_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `por_email` | text | sim |
| `lon` | double precision | sim |
| `lat` | double precision | sim |
| `precisao_m` | double precision |  |
| `em` | timestamp with time zone | sim |
| `recebido_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (plano_id) REFERENCES rec_planos(id)`

## Manutenção urbana

### `mnt_chamados`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `modulo` | text | sim |
| `numero` | integer | sim |
| `tipo` | text | sim |
| `item_id` | bigint |  |
| `geom` | geometry(Point,4674) | sim |
| `endereco` | text |  |
| `especie` | text |  |
| `descricao` | text |  |
| `prioridade` | text | sim |
| `solicitante` | text |  |
| `contato` | text |  |
| `situacao` | text | sim |
| `motivo` | text |  |
| `fechado_em` | date |  |
| `aberto_por_email` | text |  |
| `aberto_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (item_id) REFERENCES mnt_itens(id)`

### `mnt_envios`

Arborização e iluminação pelo aplicativo de campo

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `chave` | uuid | sim |
| `cod_ibge` | integer | sim |
| `modulo` | text | sim |
| `alvo` | text | sim |
| `resposta` | jsonb |  |
| `feito_em` | timestamp with time zone | sim |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (chave)`

### `mnt_estoque`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `material_id` | bigint | sim |
| `delta` | numeric(12,3) | sim |
| `ordem_id` | bigint |  |
| `nota` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (material_id) REFERENCES mnt_materiais(id)`
- Ligação: `FOREIGN KEY (ordem_id) REFERENCES mnt_ordens(id)`

### `mnt_fotos`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `modulo` | text | sim |
| `item_id` | bigint |  |
| `chamado_id` | bigint |  |
| `nome` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `caminho` | text | sim |
| `enviada_por_email` | text |  |
| `enviada_em` | timestamp with time zone | sim |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (chamado_id) REFERENCES mnt_chamados(id)`
- Ligação: `FOREIGN KEY (item_id) REFERENCES mnt_itens(id)`

### `mnt_historico`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `item_id` | bigint | sim |
| `acao` | text | sim |
| `detalhe` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (item_id) REFERENCES mnt_itens(id)`

### `mnt_itens`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `modulo` | text | sim |
| `codigo` | text |  |
| `endereco` | text |  |
| `observacao` | text |  |
| `dados` | jsonb | sim |
| `lote_id` | bigint |  |
| `retirado_em` | date |  |
| `geom` | geometry(Point,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `mnt_materiais`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `modulo` | text | sim |
| `nome` | text | sim |
| `unidade` | text | sim |
| `minimo` | numeric(12,3) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `mnt_ordem_chamados`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `ordem_id` | bigint | sim |
| `chamado_id` | bigint | sim |
| `feito` | boolean |  |
| `nota` | text |  |

- Chave: `PRIMARY KEY (ordem_id, chamado_id)`
- Ligação: `FOREIGN KEY (chamado_id) REFERENCES mnt_chamados(id)`
- Ligação: `FOREIGN KEY (ordem_id) REFERENCES mnt_ordens(id)`

### `mnt_ordens`

Arborização e iluminação pública

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `modulo` | text | sim |
| `numero` | integer | sim |
| `equipe` | text |  |
| `prevista_para` | date |  |
| `observacao` | text |  |
| `situacao` | text | sim |
| `motivo` | text |  |
| `concluida_em` | date |  |
| `fechada_por_email` | text |  |
| `criada_por_email` | text |  |
| `criada_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## Patrimônio público

### `pat_bens`

Patrimônio público imobiliário do município (SGA, F181)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `finalidade_id` | bigint | sim |
| `nome` | text | sim |
| `codigo` | text |  |
| `categoria` | text |  |
| `matricula` | text |  |
| `endereco` | text |  |
| `area_documental_m2` | numeric(16,2) |  |
| `observacao` | text |  |
| `lote_id` | bigint |  |
| `geom` | geometry(Geometry,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (finalidade_id) REFERENCES pat_finalidades(id)`

### `pat_documentos`

Patrimônio público imobiliário

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `bem_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `caminho` | text | sim |
| `descricao` | text |  |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (bem_id) REFERENCES pat_bens(id)`

### `pat_eventos`

Patrimônio público imobiliário

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `bem_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `tipo` | text | sim |
| `data` | date | sim |
| `fim` | date |  |
| `forma` | text |  |
| `ato` | text | sim |
| `valor` | numeric(16,2) |  |
| `parte` | text |  |
| `observacao` | text |  |
| `encerrado_em` | date |  |
| `motivo_encerramento` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (bem_id) REFERENCES pat_bens(id)`

### `pat_finalidades`

Patrimônio público imobiliário

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `cor` | text | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `pat_historico`

Patrimônio público imobiliário

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `bem_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `acao` | text | sim |
| `detalhe` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (bem_id) REFERENCES pat_bens(id)`

## Cemitérios

### `cem_cemiterios`

Cemitérios

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `endereco` | text |  |
| `observacao` | text |  |
| `geom` | geometry(Geometry,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `cem_historico`

Cemitérios

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cemiterio_id` | bigint | sim |
| `jazigo_id` | bigint |  |
| `cod_ibge` | integer | sim |
| `acao` | text | sim |
| `detalhe` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cemiterio_id) REFERENCES cem_cemiterios(id)`
- Ligação: `FOREIGN KEY (jazigo_id) REFERENCES cem_jazigos(id)`

### `cem_jazigos`

Cemitérios

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cemiterio_id` | bigint | sim |
| `quadra_id` | bigint |  |
| `cod_ibge` | integer | sim |
| `numero` | text | sim |
| `tipo` | text |  |
| `capacidade` | integer |  |
| `interditado` | boolean | sim |
| `concessao` | text |  |
| `concessao_ato` | text |  |
| `concessao_desde` | date |  |
| `concessao_ate` | date |  |
| `observacao` | text |  |
| `geom` | geometry(Geometry,4674) | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cemiterio_id) REFERENCES cem_cemiterios(id)`
- Ligação: `FOREIGN KEY (quadra_id) REFERENCES cem_quadras(id)`

### `cem_quadras`

Cemitérios

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cemiterio_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `geom` | geometry(Geometry,4674) |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cemiterio_id) REFERENCES cem_cemiterios(id)`

### `cem_sepultamentos`

Cemitérios

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `jazigo_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `nascimento` | date |  |
| `falecimento` | date |  |
| `sepultamento` | date | sim |
| `lugar` | text |  |
| `certidao` | text |  |
| `observacao` | text |  |
| `saiu_em` | date |  |
| `destino` | text |  |
| `destino_detalhe` | text |  |
| `foi_para` | bigint |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (foi_para) REFERENCES cem_sepultamentos(id)`
- Ligação: `FOREIGN KEY (jazigo_id) REFERENCES cem_jazigos(id)`

### `cem_titulares`

Cemitérios

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `jazigo_id` | bigint | sim |
| `pessoa_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `papel` | text | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `encerrado_em` | timestamp with time zone |  |
| `encerrado_por_email` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (jazigo_id) REFERENCES cem_jazigos(id)`
- Ligação: `FOREIGN KEY (pessoa_id) REFERENCES cad_pessoas(id)`

## Social e habitacional

### `hab_avaliacoes`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `familia_id` | bigint | sim |
| `criterios_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `data` | date | sim |
| `respostas` | jsonb | sim |
| `indice` | numeric(4,1) | sim |
| `faixa` | text | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (criterios_id) REFERENCES hab_criterios(id)`
- Ligação: `FOREIGN KEY (familia_id) REFERENCES hab_familias(id)`

### `hab_criterios`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `versao` | integer | sim |
| `definicao` | jsonb | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `hab_familias`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `pessoa_id` | bigint | sim |
| `endereco` | text |  |
| `observacao` | text |  |
| `geom` | geometry(Point,4674) |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (pessoa_id) REFERENCES cad_pessoas(id)`

### `hab_inscricoes`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `familia_id` | bigint | sim |
| `programa_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `situacao` | text | sim |
| `inscrita_em` | date | sim |
| `desde` | date | sim |
| `contrato` | text |  |
| `contrato_data` | date |  |
| `valor` | numeric(14,2) |  |
| `prazo_meses` | integer |  |
| `lote_id` | bigint |  |
| `edificacao_id` | bigint |  |
| `unidade` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (familia_id) REFERENCES hab_familias(id)`
- Ligação: `FOREIGN KEY (programa_id) REFERENCES hab_programas(id)`

### `hab_membros`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `familia_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `parentesco` | text | sim |
| `nascimento` | date |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (familia_id) REFERENCES hab_familias(id)`

### `hab_ocorrencias`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `familia_id` | bigint | sim |
| `inscricao_id` | bigint |  |
| `cod_ibge` | integer | sim |
| `data` | date | sim |
| `tipo` | text | sim |
| `descricao` | text |  |
| `sistema` | boolean | sim |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (familia_id) REFERENCES hab_familias(id)`
- Ligação: `FOREIGN KEY (inscricao_id) REFERENCES hab_inscricoes(id)`

### `hab_programas`

Social e habitacional

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `encerrado` | boolean | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## Imagens 360°

### `i360_camadas`

Imagens 360° — camadas do município: tipo, acesso e raio de busca da melhor foto (SGA, F079)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `acesso` | text | sim |
| `raio_busca_m` | numeric(7,1) | sim |
| `descricao` | text |  |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

### `i360_config`

Imagens 360°: ligação com uma camada vetorial, campos de orientação, correção angular e altura da câmera (SGA, F082)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `camada_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `vetorial_id` | bigint |  |
| `campo_imagem` | text |  |
| `campo_direcao` | text |  |
| `campo_inclinacao` | text |  |
| `campo_rotacao` | text |  |
| `correcao_graus` | numeric(6,2) | sim |
| `altura_m` | numeric(6,2) |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (camada_id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES i360_camadas(id)`
- Ligação: `FOREIGN KEY (vetorial_id) REFERENCES cam_camadas(id)`

### `i360_imagens`

Imagens 360° — panoramas equiretangulares com posição, direção e data da foto (SGA, F079)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `camada_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `caminho` | text | sim |
| `tipo` | text | sim |
| `tamanho` | integer | sim |
| `largura` | integer | sim |
| `altura` | integer | sim |
| `geom` | geometry(Point,4326) | sim |
| `altitude_m` | numeric(8,2) |  |
| `direcao_graus` | numeric(5,2) |  |
| `direcao_origem` | text |  |
| `posicao_origem` | text | sim |
| `capturada_em` | timestamp without time zone |  |
| `haov` | numeric(6,2) |  |
| `vaov` | numeric(6,2) |  |
| `voffset` | numeric(6,2) |  |
| `enviado_por_id` | text |  |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES i360_camadas(id)`

### `i360_versoes`

Imagens 360°: conjunto e versão (campanha) de cada camada (SGA, F084)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `camada_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `conjunto` | text | sim |
| `versao` | text | sim |
| `data_ref` | date |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (camada_id)`
- Ligação: `FOREIGN KEY (camada_id) REFERENCES i360_camadas(id)`

## Maquetes 3D

### `m3d_elementos`

Maquete digital — elementos GLB georreferenciados com altura, escala, rumo, inclinação e rotação (SGA, F060)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `maquete_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `caminho` | text | sim |
| `tamanho` | integer | sim |
| `info` | jsonb | sim |
| `geom` | geometry(Point,4326) | sim |
| `altura_m` | numeric(7,2) | sim |
| `escala` | numeric(12,6) | sim |
| `rumo_graus` | numeric(5,2) | sim |
| `inclinacao_graus` | numeric(5,2) | sim |
| `rotacao_graus` | numeric(5,2) | sim |
| `ancora` | text | sim |
| `visivel` | boolean | sim |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (maquete_id) REFERENCES m3d_maquetes(id)`

### `m3d_maquetes`

Maquete digital — maquetes do município e quem vê cada uma (SGA, F060)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `acesso` | text | sim |
| `perfis` | bigint[] | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

## BIM

### `bim_modelos`

Projetos BIM (IFC) do município, abertos no visualizador do SGA (SGA, F061)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `caminho` | text | sim |
| `tamanho` | bigint | sim |
| `esquema` | text | sim |
| `info` | jsonb | sim |
| `enviado_por_email` | text |  |
| `enviado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`

### `bim_regras`

Regras de verificação de projetos BIM no formato IDS 1.0 (buildingSMART) do município (SGA, F061)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `conteudo` | text | sim |
| `info` | jsonb | sim |
| `ativa` | boolean | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `excluido_motivo` | text |  |

- Chave: `PRIMARY KEY (id)`

## Nuvens de pontos

### `pc_nuvens`

Nuvens de pontos 3D (arquivos COPC) do município, cadastradas pelo administrador (SGA, F059)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `url` | text | sim |
| `epsg` | integer |  |
| `z_base` | numeric(8,3) |  |
| `cor` | text | sim |
| `tamanho_ponto` | numeric(3,1) | sim |
| `ativa` | boolean | sim |
| `ordem` | integer | sim |
| `info` | jsonb | sim |
| `criado_por_email` | text |  |
| `atualizado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, nome)`
- Chave: `PRIMARY KEY (id)`

## Imagens georreferenciadas

### `ras_arquivos`

Imagens TIFF georreferenciadas enviadas pelo município (SGA, F066)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tamanho` | bigint | sim |
| `parte_bytes` | integer | sim |
| `impressao` | text | sim |
| `largura` | integer | sim |
| `altura` | integer | sim |
| `bandas` | integer | sim |
| `bits` | integer | sim |
| `epsg` | integer |  |
| `estado` | text | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `concluido_em` | timestamp with time zone |  |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por_email` | text |  |
| `motivo_exclusao` | text |  |

- Chave: `PRIMARY KEY (id)`

### `ras_elevacao`

Modelos digitais de elevação (MDT/MDS) enviados pelo município e guardados no SGA (F068)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `raster_id` | bigint | sim |
| `tipo` | text | sim |
| `fonte` | text |  |
| `datum_vertical` | text |  |
| `minimo` | double precision |  |
| `maximo` | double precision |  |
| `epsg` | integer |  |
| `publicado` | boolean | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (raster_id)`
- Ligação: `FOREIGN KEY (raster_id) REFERENCES ras_arquivos(id) ON DELETE CASCADE`

### `ras_partes`

Partes das imagens TIFF enviadas (SGA, F066)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `raster_id` | bigint | sim |
| `n` | integer | sim |
| `sha256` | text | sim |
| `caminho` | text |  |
| `enviada_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (raster_id, n)`
- Ligação: `FOREIGN KEY (raster_id) REFERENCES ras_arquivos(id) ON DELETE CASCADE`

### `ras_processos`

Processamento das imagens TIFF do município: situação, etapa e percentual (SGA, F067)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `raster_id` | bigint | sim |
| `estado` | text | sim |
| `etapa` | text |  |
| `percentual` | integer | sim |
| `erro` | text |  |
| `tentativas` | integer | sim |
| `chave` | uuid | sim |
| `aprovado_por_email` | text |  |
| `aprovado_em` | timestamp with time zone | sim |
| `iniciado_em` | timestamp with time zone |  |
| `batida_em` | timestamp with time zone |  |
| `terminado_em` | timestamp with time zone |  |
| `oeste` | double precision |  |
| `sul` | double precision |  |
| `leste` | double precision |  |
| `norte` | double precision |  |
| `zoom_max` | integer |  |
| `tiles` | integer |  |
| `cog_bytes` | bigint | sim |
| `tiles_bytes` | bigint | sim |

- Único: `UNIQUE (chave)`
- Chave: `PRIMARY KEY (raster_id)`
- Ligação: `FOREIGN KEY (raster_id) REFERENCES ras_arquivos(id) ON DELETE CASCADE`

### `ras_produtos`

Arquivos gerados no processamento das imagens TIFF: partes do COG e pacotes de tiles WebP (SGA, F067)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `raster_id` | bigint | sim |
| `tipo` | text | sim |
| `n` | integer | sim |
| `caminho` | text | sim |
| `bytes` | integer | sim |

- Chave: `PRIMARY KEY (raster_id, tipo, n)`
- Ligação: `FOREIGN KEY (raster_id) REFERENCES ras_arquivos(id) ON DELETE CASCADE`

### `ras_tiles`

Posição de cada tile WebP nos pacotes (SGA, F067)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `raster_id` | bigint | sim |
| `z` | smallint | sim |
| `x` | integer | sim |
| `y` | integer | sim |
| `pacote` | integer | sim |
| `pos` | integer | sim |
| `tam` | integer | sim |

- Chave: `PRIMARY KEY (raster_id, z, x, y)`
- Ligação: `FOREIGN KEY (raster_id) REFERENCES ras_arquivos(id) ON DELETE CASCADE`

## Modelos de documento

### `doc_imagens`

Modelos de documento

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `tipo` | text | sim |
| `largura` | integer | sim |
| `altura` | integer | sim |
| `bytes` | integer | sim |
| `caminho` | text | sim |
| `enviada_por_email` | text |  |
| `enviada_em` | timestamp with time zone | sim |

- Único: `UNIQUE (caminho)`
- Chave: `PRIMARY KEY (id)`

### `doc_modelos`

Modelos de documento

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `camada` | text | sim |
| `nome` | text | sim |
| `botao` | text | sim |
| `ativo` | boolean | sim |
| `publico` | boolean | sim |
| `ordem` | integer | sim |
| `layout` | jsonb | sim |
| `versao` | integer | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## Sinter e CIB

### `cib_config`

SINTER/CIB: ambiente em uso e correspondência dos campos da unidade imobiliária por município (SGA, F140)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `ambiente` | text | sim |
| `correspondencia` | jsonb | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `cib_envio_itens`

SINTER/CIB: resultado de cada lote em um envio (SGA, F140)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `envio_id` | bigint | sim |
| `lote_id` | bigint | sim |
| `inscricao` | text |  |
| `resultado` | text | sim |
| `cib` | text |  |
| `falhas` | jsonb | sim |
| `mensagem` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (envio_id) REFERENCES cib_envios(id) ON DELETE CASCADE`

### `cib_envios`

SINTER/CIB: envios ao Sinter e arquivos gerados para envio (SGA, F140)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `ambiente` | text | sim |
| `modo` | text | sim |
| `quantidade` | integer | sim |
| `efetivados` | integer | sim |
| `rejeitados` | integer | sim |
| `ja_cadastrados` | integer | sim |
| `arquivo_nome` | text |  |
| `arquivo_sha256` | text |  |
| `observacao` | text |  |
| `por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `cib_eventos`

SINTER/CIB: histórico do CIB de cada lote (SGA, F140)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `lote_id` | bigint | sim |
| `ambiente` | text | sim |
| `evento` | text | sim |
| `antes` | text |  |
| `depois` | text |  |
| `origem` | text | sim |
| `motivo` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `cib_imoveis`

SINTER/CIB: código CIB de cada lote, por ambiente do Sinter (SGA, F140)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `lote_id` | bigint | sim |
| `ambiente` | text | sim |
| `inscricao` | text |  |
| `cib` | text | sim |
| `dv_ok` | boolean | sim |
| `situacao` | text |  |
| `origem` | text | sim |
| `envio_id` | bigint |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, ambiente, cib)`
- Único: `UNIQUE (cod_ibge, lote_id, ambiente)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (envio_id) REFERENCES cib_envios(id) ON DELETE SET NULL`

## Integração tributária

### `trib_cadastros`

Integração tributária: estado de cada cadastro imobiliário (pendente, atualizado, erro) e prioridade (SGA, F137)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `lote_id` | bigint | sim |
| `estado` | text |  |
| `prioritario` | boolean | sim |
| `desde` | timestamp with time zone | sim |
| `tentativas` | integer | sim |
| `proxima_em` | timestamp with time zone |  |
| `enviado_em` | timestamp with time zone |  |
| `protocolo` | text |  |
| `mensagem` | text |  |
| `em_envio_ate` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (cod_ibge, lote_id)`

### `trib_config`

Integração tributária: webservice, correspondência dos campos, início e prioridade por município (SGA, F137)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `ativo` | boolean | sim |
| `inicio` | date |  |
| `prioridade` | text | sim |
| `envio` | jsonb | sim |
| `consulta` | jsonb | sim |
| `campos` | jsonb | sim |
| `varrido_ate` | timestamp with time zone |  |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `trib_eventos`

Integração tributária: envios e mudanças de situação de cada cadastro (SGA, F137)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `lote_id` | bigint | sim |
| `evento` | text | sim |
| `http` | integer |  |
| `protocolo` | text |  |
| `mensagem` | text |  |
| `por_email` | text |  |
| `em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## API de integração

### `int_chaves`

Chaves da API de integração do cadastro; da chave só o resumo SHA-256 (SGA, F138)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `sistema` | text | sim |
| `chave_hash` | text | sim |
| `chave_final` | text | sim |
| `atributos` | boolean | sim |
| `valida_ate` | date |  |
| `criada_por_email` | text |  |
| `criada_em` | timestamp with time zone | sim |
| `revogada_em` | timestamp with time zone |  |
| `revogada_por_email` | text |  |
| `usos` | bigint | sim |
| `ultimo_uso_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`

## Aplicativo do cidadão

### `cid_config`

Aplicativo do cidadão: conta, perfil e camadas

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `conta_aberta` | boolean | sim |
| `limite_por_ip` | integer | sim |
| `periodo_dias` | integer | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `cid_pedidos`

Aplicativo do cidadão: conta, perfil e camadas

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `email` | text | sim |
| `ip` | text | sim |
| `resultado` | text | sim |
| `detalhe` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `cid_perfis`

Aplicativo do cidadão: conta, perfil e camadas

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `usuario_id` | text | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `nascimento` | date |  |
| `celular` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (usuario_id)`

### `cid_solicitacoes`

Aplicativo do cidadão: conta, perfil e camadas

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `usuario_id` | text | sim |
| `solicitacao_id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `vinculada_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (usuario_id, solicitacao_id)`

## Aplicativo

### `app_camadas`

Aplicativo do cidadão: conta, perfil e camadas

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `ordem` | integer | sim |
| `tipo` | text | sim |
| `camada` | text |  |
| `base_id` | bigint |  |
| `nome` | text | sim |
| `ligada` | boolean | sim |
| `criado_por` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## Painel

### `pnl_paginas`

Páginas do painel de indicadores do município, com seções, cards e gráficos (SGA, F085 a F089)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `principal` | boolean | sim |
| `secoes` | jsonb | sim |
| `versao` | integer | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

## Acesso e segurança

### `acessos_log`

SGA: logins, telas e consultas por usuário. Sem IP. Escrita e leitura só pelo servidor.

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `criado_em` | timestamp with time zone | sim |
| `user_id` | uuid | sim |
| `email` | text | sim |
| `evento` | text | sim |
| `alvo` | text |  |
| `aparelho` | text |  |

- Chave: `PRIMARY KEY (id)`

### `seg_autocadastro`

Segurança — autocadastro de usuários por município: habilitado, perfil padrão e limite por endereço IP (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `habilitado` | boolean | sim |
| `perfil_id` | bigint |  |
| `limite_por_ip` | integer | sim |
| `periodo_dias` | integer | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`
- Ligação: `FOREIGN KEY (perfil_id) REFERENCES seg_perfis(id)`

### `seg_autocadastro_pedidos`

Segurança — pedidos de autocadastro (e-mail, IP e resultado) para o limite por endereço IP; apagados depois de 400 dias (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `email` | text | sim |
| `ip` | text | sim |
| `resultado` | text | sim |
| `detalhe` | text |  |
| `criado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `seg_consulta_publica`

Segurança — consulta pública do mapa do município aberta ou fechada (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `aberta` | boolean | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

### `seg_perfis`

Segurança — perfis de acesso de cada município, com as permissões por recurso (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `permissoes` | jsonb | sim |
| `criado_por` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |
| `excluido_em` | timestamp with time zone |  |
| `excluido_por` | text |  |

- Chave: `PRIMARY KEY (id)`

### `seg_politica`

Segurança — política de senha definida pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | smallint | sim |
| `senha_min` | integer | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `seg_termos`

Segurança — termos de uso da consulta pública de cada município, por versão (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `versao` | integer | sim |
| `texto` | text | sim |
| `publicado_por` | text |  |
| `publicado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (cod_ibge, versao)`
- Chave: `PRIMARY KEY (id)`

### `seg_termos_aceites`

Segurança — aceites dos termos de uso: versão, data, IP e o resumo SHA-256 da chave guardada no navegador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `versao` | integer | sim |
| `chave_hash` | text | sim |
| `ip` | text |  |
| `aceito_em` | timestamp with time zone | sim |

- Único: `UNIQUE (chave_hash)`
- Chave: `PRIMARY KEY (id)`

### `seg_usuario_perfis`

Segurança — perfil de cada usuário (e-mail de login) em cada município, com o registro das trocas (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `usuario_email` | text | sim |
| `usuario_id` | text |  |
| `perfil_id` | bigint | sim |
| `concedido_por` | text |  |
| `concedido_em` | timestamp with time zone | sim |
| `revogado_em` | timestamp with time zone |  |
| `revogado_por` | text |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (perfil_id) REFERENCES seg_perfis(id)`

## Auditoria

### `aud_configuracao`

Auditoria — prazo de guarda e limite de registros das requisições, definidos pelo administrador (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | smallint | sim |
| `retencao_dias` | integer | sim |
| `max_linhas` | integer | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `aud_requisicoes`

Auditoria — requisições à API: data e hora, IP, método, recurso, duração, status, autenticado ou público, usuário (SGA)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `em` | timestamp with time zone | sim |
| `ip` | text |  |
| `ip_cadeia` | text |  |
| `metodo` | text | sim |
| `recurso` | text | sim |
| `duracao_ms` | integer | sim |
| `status` | smallint | sim |
| `autenticado` | boolean | sim |
| `usuario_id` | text |  |
| `email` | text |  |

- Chave: `PRIMARY KEY (id)`

## Configuração

### `cfg_aparencia`

Configuração — aparência e layout do painel por usuário e por município (SGA, F007)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `escopo` | text | sim |
| `chave` | text | sim |
| `preferencias` | jsonb | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (escopo, chave)`

### `cfg_estilos_mapa`

Configuração — estilos do mapa (camadas e mapa base) por usuário (SGA, F008)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `usuario_id` | text | sim |
| `camadas` | jsonb | sim |
| `mapa_base` | jsonb |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (usuario_id)`

### `cfg_pesquisas`

Pesquisas configuradas pelo administrador: camada base, campos de busca ligados aos campos reais e colunas do resultado (SGA, F072)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cod_ibge` | integer | sim |
| `nome` | text | sim |
| `camada` | text | sim |
| `campos` | jsonb | sim |
| `colunas` | jsonb | sim |
| `criado_por_email` | text |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (id)`

### `cfg_projeto`

Configuração — projeto por município: nome, status, descrição, URL, acesso e identidade da tela de login (SGA, F006)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `apelido` | text |  |
| `nome` | text | sim |
| `status` | text | sim |
| `descricao` | text |  |
| `acesso` | text | sim |
| `logo` | jsonb |  |
| `banner` | jsonb |  |
| `criado_em` | timestamp with time zone | sim |
| `atualizado_por` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (apelido)`
- Chave: `PRIMARY KEY (cod_ibge)`

### `cfg_vias`

Viabilidade: o campo do logradouro que diz o tipo da via (SGA, F161)

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `campo` | text | sim |
| `atualizado_por_email` | text |  |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (cod_ibge)`

## Avisos no celular

### `push_envios`

SGA: avisos oficiais enviados por notificação (INMET; limiares SGB/SACE). Sem dado pessoal.

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `criado_em` | timestamp with time zone | sim |
| `chave_alerta` | text | sim |
| `cod_ibge` | integer | sim |
| `municipio_nome` | text |  |
| `fonte` | text | sim |
| `nivel` | text |  |
| `titulo` | text | sim |
| `destinatarios` | integer | sim |
| `entregues` | integer | sim |
| `falhas` | integer | sim |

- Único: `UNIQUE (chave_alerta, cod_ibge)`
- Chave: `PRIMARY KEY (id)`

## Monitoramento climático: municípios, alertas e ocorrências

### `alertas`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | integer | sim |
| `municipio_id` | text |  |
| `nivel` | text |  |
| `score` | double precision |  |
| `titulo` | text |  |
| `descricao` | text |  |
| `fontes` | text[] |  |
| `ativo` | boolean |  |
| `criado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (municipio_id) REFERENCES municipios(id)`

### `alertas_emitidos`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `criado_em` | timestamp with time zone | sim |
| `cod_ibge` | integer |  |
| `municipio_nome` | text |  |
| `nivel` | text | sim |
| `cobrade` | text |  |
| `titulo` | text | sim |
| `descricao` | text |  |
| `gatilho` | jsonb |  |
| `fonte_dados` | text |  |
| `encerrado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cobrade) REFERENCES cobrade(codigo)`

### `alertas_territorio`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `territorio_id` | bigint |  |
| `cenario_id` | bigint |  |
| `origem` | text | sim |
| `nivel` | text | sim |
| `mensagem` | text | sim |
| `payload` | jsonb |  |
| `valido_de` | timestamp with time zone | sim |
| `valido_ate` | timestamp with time zone |  |
| `criado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cenario_id) REFERENCES cenarios(id)`
- Ligação: `FOREIGN KEY (territorio_id) REFERENCES territorios(id)`

### `cobrade`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `codigo` | text | sim |
| `denominacao` | text | sim |

- Chave: `PRIMARY KEY (codigo)`

### `equipamentos`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `tipo` | text | sim |
| `nome` | text | sim |
| `endereco` | text |  |
| `bairro` | text |  |
| `territorio_id` | bigint |  |
| `lat` | double precision |  |
| `lon` | double precision |  |
| `telefone` | text |  |
| `capacidade` | integer |  |
| `operacional` | boolean |  |
| `codigo_cnes` | text |  |
| `fonte_coordenadas` | text |  |
| `fonte` | text | sim |
| `fonte_url` | text |  |
| `verificado_em` | date |  |
| `atualizado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (territorio_id) REFERENCES territorios(id)`

### `municipios`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | text | sim |
| `nome` | text | sim |
| `cod_ibge` | integer | sim |
| `lat` | double precision |  |
| `lng` | double precision |  |
| `populacao` | integer |  |
| `mesorregiao` | text |  |
| `microrregiao` | text |  |
| `bacia_hidrografica` | text |  |
| `risco_tipo` | text |  |
| `risco_nivel` | integer |  |
| `risco_nivel_str` | text |  |
| `risco_score_ia` | double precision |  |
| `risco_cor` | text |  |
| `ana_cod` | text |  |
| `cemaden_id` | text |  |
| `monitorado` | boolean |  |
| `updated_at` | timestamp with time zone |  |
| `cad_familias_risco` | integer |  |
| `cad_bolsa_familia` | integer |  |
| `cad_pcds_idosos` | integer |  |
| `cad_criancas` | integer |  |
| `suas_cras` | integer |  |
| `suas_creas` | integer |  |
| `suas_acolhimento` | integer |  |
| `suas_vagas` | integer |  |
| `suas_assistentes` | integer |  |
| `samu_viaturas` | integer |  |
| `samu_equipes_bombeiros` | integer |  |
| `samu_ocorrencias` | integer |  |
| `samu_tmr_min` | integer |  |
| `samu_resgates_24h` | integer |  |
| `social_atualizado_em` | timestamp with time zone |  |
| `bacia_codigo` | text |  |

- Único: `UNIQUE (cod_ibge)`
- Chave: `PRIMARY KEY (id)`

### `ocorrencias`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `criado_em` | timestamp with time zone | sim |
| `cod_ibge` | integer |  |
| `municipio_nome` | text |  |
| `cobrade` | text |  |
| `descricao` | text | sim |
| `status` | text | sim |
| `dados` | jsonb |  |
| `encerrado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cobrade) REFERENCES cobrade(codigo)`

### `rotas_alternativas`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `origem_territorio_id` | bigint |  |
| `destino_tipo` | text | sim |
| `destino_id` | bigint | sim |
| `modo` | text | sim |
| `vias` | text[] | sim |
| `status` | text | sim |
| `observacao` | text |  |
| `fonte` | text |  |
| `atualizado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (origem_territorio_id) REFERENCES territorios(id)`

### `territorios`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `tipo` | text | sim |
| `codigo` | text |  |
| `nome` | text | sim |
| `parent_id` | bigint |  |
| `geom_ref` | text |  |
| `fonte` | text | sim |
| `atualizado_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (parent_id) REFERENCES territorios(id)`

## Monitoramento climático: estações, cotas e sensores

### `cameras_rio`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `slug` | text | sim |
| `nome` | text | sim |
| `municipio_nome` | text | sim |
| `cod_ibge` | integer |  |
| `rio_nome` | text |  |
| `url_pagina` | text | sim |
| `fonte` | text | sim |
| `ativo` | boolean | sim |

- Chave: `PRIMARY KEY (slug)`

### `cotas_referencia`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `codigo_estacao` | text | sim |
| `cota_atencao_cm` | numeric |  |
| `cota_alerta_cm` | numeric |  |
| `cota_inundacao_cm` | numeric |  |
| `fonte` | text | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Chave: `PRIMARY KEY (codigo_estacao)`
- Ligação: `FOREIGN KEY (codigo_estacao) REFERENCES estacoes_ana(codigo)`

### `estacoes_ana`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `codigo` | text | sim |
| `nome` | text |  |
| `tipo` | text |  |
| `latitude` | double precision |  |
| `longitude` | double precision |  |
| `geom` | geometry(Point,4326) |  |
| `altitude` | double precision |  |
| `bacia_codigo` | text |  |
| `sub_bacia_codigo` | text |  |
| `rio_nome` | text |  |
| `municipio_nome` | text |  |
| `uf` | text |  |
| `responsavel_sigla` | text |  |
| `operadora_sigla` | text |  |
| `telemetrica` | boolean |  |
| `cod_ibge` | integer |  |
| `ultima_cota_cm` | double precision |  |
| `ultima_chuva_mm` | double precision |  |
| `ultima_vazao_m3s` | double precision |  |
| `ultima_medicao_em` | timestamp with time zone |  |
| `atualizado_em` | timestamp with time zone |  |
| `categoria` | text |  |
| `cor` | text |  |
| `enriquecido_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (codigo)`

### `leituras_sensores`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | integer | sim |
| `sensor_id` | text |  |
| `municipio_id` | text |  |
| `tipo` | text |  |
| `valor` | double precision |  |
| `unidade` | text |  |
| `status` | text |  |
| `lido_em` | timestamp with time zone |  |

- Chave: `PRIMARY KEY (id)`

## Monitoramento climático: bacias, hidrografia e manchas

### `bacias_rs`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `codigo` | text | sim |
| `nome` | text | sim |
| `regiao` | text | sim |
| `geom` | geometry(MultiPolygon,4326) | sim |

- Chave: `PRIMARY KEY (codigo)`

### `hidrografia_trechos`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cotrecho` | bigint | sim |
| `cocursodag` | text |  |
| `cobacia` | text |  |
| `norio` | text |  |
| `nutrjus` | bigint |  |
| `nuordemcda` | smallint |  |
| `nustrahler` | smallint |  |
| `comp_km` | numeric |  |
| `dominialidade` | text |  |
| `geom` | geometry(LineString,4326) | sim |

- Chave: `PRIMARY KEY (cotrecho)`

### `manchas_impacto`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `tipo` | text | sim |
| `ref` | text | sim |
| `cota_ou_dh` | integer | sim |
| `cod_municipio` | integer | sim |
| `cod_especie` | smallint | sim |
| `qtd` | bigint | sim |

- Chave: `PRIMARY KEY (tipo, ref, cota_ou_dh, cod_municipio, cod_especie)`

### `manchas_inundacao`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `municipio` | text | sim |
| `cod_estacao` | text | sim |
| `cota_cm` | integer | sim |
| `fonte` | text | sim |
| `geom` | geometry(MultiPolygon,4326) | sim |

- Único: `UNIQUE (municipio, cod_estacao, cota_cm)`
- Chave: `PRIMARY KEY (id)`

### `manchas_simuladas`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `regiao` | text | sim |
| `dh_m` | smallint | sim |
| `fonte` | text | sim |
| `geom` | geometry(MultiPolygon,4326) | sim |

- Único: `UNIQUE (regiao, dh_m)`
- Chave: `PRIMARY KEY (id)`

### `municipio_bacia`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_ibge` | integer | sim |
| `bacia_codigo` | text | sim |
| `area_km2` | numeric |  |
| `principal` | boolean | sim |

- Chave: `PRIMARY KEY (cod_ibge, bacia_codigo)`
- Ligação: `FOREIGN KEY (bacia_codigo) REFERENCES bacias_rs(codigo)`

## Monitoramento climático: cenários e indicadores

### `cenario_impactos`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `cenario_id` | bigint |  |
| `dimensao` | text | sim |
| `publico` | text | sim |
| `severidade` | integer |  |
| `descricao` | text | sim |
| `acoes` | jsonb |  |

- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cenario_id) REFERENCES cenarios(id)`

### `cenario_parametros`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cenario_id` | bigint | sim |
| `parametro` | text | sim |
| `valor_base` | numeric |  |
| `valor_min` | numeric |  |
| `valor_max` | numeric |  |
| `unidade` | text |  |
| `fonte` | text |  |

- Chave: `PRIMARY KEY (cenario_id, parametro)`
- Ligação: `FOREIGN KEY (cenario_id) REFERENCES cenarios(id)`

### `cenarios`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `codigo` | text | sim |
| `tipo` | text | sim |
| `nome` | text | sim |
| `descricao` | text |  |
| `gatilho` | jsonb |  |

- Único: `UNIQUE (codigo)`
- Chave: `PRIMARY KEY (id)`

### `indicador_valores`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `territorio_id` | bigint | sim |
| `indicador_id` | bigint | sim |
| `valor` | numeric |  |
| `valor_texto` | text |  |
| `data_ref` | text | sim |
| `status_verificacao` | text | sim |
| `fonte_url` | text |  |
| `verificado_em` | date |  |

- Único: `UNIQUE (territorio_id, indicador_id, data_ref)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (indicador_id) REFERENCES indicadores(id)`
- Ligação: `FOREIGN KEY (territorio_id) REFERENCES territorios(id)`

### `indicadores`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `codigo` | text | sim |
| `nome` | text | sim |
| `unidade` | text | sim |
| `fonte` | text | sim |
| `url_fonte` | text |  |
| `metodologia` | text |  |

- Único: `UNIQUE (codigo)`
- Chave: `PRIMARY KEY (id)`

## Monitoramento climático: relatos do cidadão

### `relatos_cidadao`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `id` | bigint | sim |
| `protocolo` | text | sim |
| `criado_em` | timestamp with time zone | sim |
| `nome` | text | sim |
| `telefone` | text | sim |
| `email` | text |  |
| `consentimento` | boolean | sim |
| `tipo` | text | sim |
| `cobrade` | text |  |
| `descricao` | text |  |
| `respostas` | jsonb |  |
| `endereco` | text |  |
| `cod_ibge` | integer |  |
| `municipio_nome` | text |  |
| `lat` | double precision |  |
| `lng` | double precision |  |
| `fotos` | jsonb |  |
| `status` | text | sim |
| `historico` | jsonb | sim |
| `atualizado_em` | timestamp with time zone | sim |

- Único: `UNIQUE (protocolo)`
- Chave: `PRIMARY KEY (id)`
- Ligação: `FOREIGN KEY (cobrade) REFERENCES cobrade(codigo)`

## Monitoramento climático: endereços do CNEFE (IBGE, Censo 2022)

### `cnefe_enderecos`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_enderecos_4300406`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_enderecos_4304606`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_enderecos_4311403`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_enderecos_4312401`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_enderecos_4319505`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_enderecos_4322400`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_unico_endereco` | bigint | sim |
| `cod_municipio` | integer | sim |
| `cod_setor` | text | sim |
| `cep` | text |  |
| `nv_geo_coord` | smallint | sim |
| `cod_especie` | smallint | sim |
| `cod_tipo_especie` | smallint |  |
| `dsc_estabelecimento` | text |  |
| `geom` | geometry(Point,4326) | sim |
| `id` | bigint | sim |

- Chave: `PRIMARY KEY (cod_municipio, id)`
- Ligação: `FOREIGN KEY (cod_especie) REFERENCES cnefe_especies(cod_especie)`
- Ligação: `FOREIGN KEY (cod_tipo_especie) REFERENCES cnefe_tipo_especie(cod_tipo_especie)`
- Ligação: `FOREIGN KEY (nv_geo_coord) REFERENCES cnefe_nv_geo_coord(nv_geo_coord)`

### `cnefe_especies`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_especie` | smallint | sim |
| `descricao` | text | sim |

- Chave: `PRIMARY KEY (cod_especie)`

### `cnefe_nv_geo_coord`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `nv_geo_coord` | smallint | sim |
| `descricao` | text | sim |

- Chave: `PRIMARY KEY (nv_geo_coord)`

### `cnefe_tipo_especie`

| Coluna | Tipo | Obrigatória |
|---|---|---|
| `cod_tipo_especie` | smallint | sim |
| `descricao` | text | sim |

- Chave: `PRIMARY KEY (cod_tipo_especie)`

# SGA — Integração com o SINTER / CIB

O SINTER (Sistema Nacional de Gestão de Informações Territoriais) é administrado pela Receita Federal. Ele atribui a cada imóvel o
**CIB — Cadastro Imobiliário Brasileiro**. O município envia ao Sinter os dados cadastrais das suas unidades imobiliárias e
incorpora o CIB devolvido ao próprio cadastro.

Este documento descreve o que o SGA faz nessa integração, de onde saiu cada regra e o que depende do município.

## Fontes

Tudo o que o SGA envia e confere segue documentos oficiais, lidos em 22/12/2026:

| Assunto | Documento |
|---|---|
| Campos da unidade imobiliária, serviços, respostas, códigos de falha, domínios, token | Manual Operacional da API de Unidades Imobiliárias do Módulo Urbano do Sinter (Receita Federal / Serpro): <https://docs.receitafederal.gov.br/sinter/literal/> |
| Modalidades de integração, ambientes, perfis e credenciais | Comunicado 001 v6 "Orientações pós-adesão" e página "Integração ao Sinter", no site da Receita Federal |
| Formato do código CIB | IN RFB nº 2.030/2021, art. 4º: 7 caracteres alfanuméricos e 1 dígito verificador ("AAAAAAA-D") |
| Regra do dígito verificador do CIB | Manual de importação da DOI (Receita Federal), tópico 4 |

O manual do Sinter avisa que está em evolução. As tabelas curtas de códigos (tipo de imóvel, tipo arquitetônico, destinação,
padrão construtivo) estão no SGA com a data em que foram lidas; a conferência diz quando um código está fora dessa leitura.

## O que o município precisa fazer no Sinter

1. Aderir ao Convênio Sinter com a Receita Federal (adesão gratuita, pelo Portal de Serviços da Receita, com a conta gov.br do
   prefeito ou do procurador).
2. Indicar os usuários do município. O Módulo Urbano tem três perfis: gestor, transmissor e visualizador.
3. Para o envio direto pelo SGA: obter as credenciais de API (client_id e client_secret) do transmissor, em "Gerenciar
   credenciais", no menu CIB – Módulo Urbano do Sinter.
4. Testar primeiro no ambiente **Testes Prefeituras**. Os códigos gerados nele não são CIBs válidos.

Sem as credenciais, o SGA continua servindo: ele confere os dados, gera o arquivo no formato do Sinter e grava os CIBs que o
município trouxer de lá.

## As quatro modalidades do Sinter e o que o SGA cobre

| Modalidade do Sinter | No SGA |
|---|---|
| Formulários em tela (login gov.br) | Fora do SGA. O SGA mostra o atalho para a tela do ambiente em uso. |
| API para uma única unidade | "Enviar ao Sinter" na ficha do lote, ou um lote só na janela SINTER / CIB. |
| API para até 200 unidades por chamada | "Enviar ao Sinter" na janela, em partes de 200. |
| Arquivo com as unidades (NDJSON dentro de um .zip) | "Gerar o arquivo": o SGA monta o .zip; quem envia é o usuário do município, em "Enviar Arquivo de Imóveis", na tela do Sinter. |

## A unidade imobiliária enviada

A unidade é o **lote** do cadastro, identificado pela **inscrição imobiliária** do lote. É por ela que o Sinter reconhece a
unidade e é por ela que o SGA liga o CIB devolvido ao lote. Lote sem inscrição, ou com a inscrição repetida em outro lote, não
é enviado.

O envio leva três blocos do modelo de dados: `DadosGeraisImovel`, `AreaConstruidaCompl` e `EnderecoImovel`. Os blocos
`Titular`, `ServicoRegistroImovel`, `CartorioNotas`, `ITBI` e `DadosGeo` são opcionais no manual e **não são enviados**:
nenhum dado de pessoa sai do SGA.

### Correspondência dos campos

O administrador escolhe, para cada campo, de onde vem o valor:

| Fonte | O que é |
|---|---|
| Medido pelo SGA | Área do lote no plano UTM (SIRGAS 2000), nome e tipo do eixo de logradouro mais próximo (até 80 m), bairro que contém o lote |
| Campo do BIC do lote | Qualquer campo ativo e não restrito. Campo restrito (dado pessoal) não pode ser fonte. |
| Atributo importado do lote | Coluna que veio do arquivo de origem do cadastro |
| Coluna do lote | Inscrição ou código do lote |
| Valor fixo | O mesmo valor para todos os lotes |

Campos de código e de sim/não aceitam um **de/para**: uma linha por valor do cadastro, na forma `valor do cadastro = código`
(por exemplo `Rua = 250`). A tabela "Tipo de Logradouro" do Sinter tem centenas de códigos e não está embutida no SGA: o
administrador liga cada tipo de logradouro do cadastro ao código oficial, consultando a página do manual. A tela lista os tipos
que existem no cadastro do município.

### Conferência

Antes de qualquer envio, o SGA monta a unidade de cada lote e aplica as regras do modelo de dados:

- obrigatórios sempre: inscrição, tipo do imóvel, área do terreno, "tem bairro", tipo e nome do logradouro e CEP (8 dígitos);
- por tipo de imóvel (1 territorial, 2 predial, 3 bem de características especiais): tipo arquitetônico, destinação, área
  construída, ano de construção, áreas complementares e BICE obrigatórios, opcionais ou que não se informam;
- bairro obrigatório quando "tem bairro" é verdadeiro;
- tamanhos e formatos: textos com o limite do manual, áreas com 4 casas, valores com 2 casas, datas em AAAA-MM-DD.

Duas conferências são do próprio SGA, além do manual: área do terreno igual a zero e inscrição repetida em mais de um lote.

Lote com qualquer problema não é enviado nem entra no arquivo; a tela mostra o motivo de cada um.

Dois campos do manual ficam de fora nesta versão: a data do valor de mercado (o nome do campo diverge entre a página do modelo
e o exemplo do manual) e os blocos opcionais citados acima.

## Envio e gravação do CIB

- **Um lote**: `POST /api/v1/{codigoIbge}/ui` (JSON).
- **Vários**: `POST /api/v1/{codigoIbge}/uis` (NDJSON, uma unidade por linha, até 200 por chamada).
- O SGA pede o token como o Apêndice 1 do manual descreve (client_credentials) e o guarda só na memória, até pouco antes de
  vencer. Erro 5xx ou tempo esgotado: até 3 tentativas. HTTP 429: o envio para e a tela avisa.
- O CIB devolvido para cada inscrição é **gravado sozinho** no lote, com o histórico (quem, quando, de onde veio).
- Unidade que o Sinter diz já estar cadastrada (HTTP 409 ou falha 0006): o SGA consulta pela inscrição
  (`GET /api/v1/{codigoIbge}/ui/{inscricaoImobiliaria}`) e grava o CIB que ela já tem.
- Rejeições aparecem com o campo, o texto e o código da falha devolvidos pelo Sinter.
- O manual não diz em que ordem vem a lista de respostas do envio de várias unidades. O SGA liga cada resposta ao lote pela
  inscrição devolvida; a que vem sem inscrição (rejeitada) só é ligada pela posição quando a ordem da lista confere com a do
  envio. Fora disso, o lote fica "sem resposta" e a tela pede a conferência na tela do Sinter.

O CIB do ambiente de testes fica separado do CIB de produção e aparece marcado como não válido.

### Sem credenciais no servidor

1. Gere o arquivo na janela SINTER / CIB (um .zip com um arquivo NDJSON; cada linha é `{"ui": {...}, "operacao": "I"}`).
2. Envie-o em "Enviar Arquivo de Imóveis", na tela do Sinter, e anote o identificador do envio.
3. Traga os CIBs para o SGA em "Registrar CIB": uma linha por imóvel, com a inscrição e o CIB.

## O código CIB

Sete caracteres do alfabeto de 32 símbolos de Crockford (dígitos e letras, sem I, L, O e U) e um dígito verificador. O SGA
guarda os 8 caracteres sem hífen e mostra como `AAAAAAA-D`.

- Só dígitos nos 7 primeiros: pesos 8, 7, 6, 5, 4, 3, 2; resto da soma por 11; dígito = 11 − resto (resto 0 ou 1 dá 0).
- Com letras: cada caractere vale a sua posição no alfabeto; pesos 4, 3, 9, 5, 7, 1, 8; o resto da soma por 31 é o dígito.
- Exemplos do manual da Receita Federal: `A3N8Z4F-Y` e `J7DNF01-S`.

CIB digitado ou trazido por planilha com dígito que não confere é recusado, a menos que o administrador confirme que conferiu
no Sinter. CIB devolvido pelo próprio Sinter é gravado como veio; se o dígito não conferir, a ficha avisa.

## Conferir no visualizador da Receita Federal

A ficha do lote mostra o CIB e o atalho para o serviço oficial de consulta de imóveis do Sinter
(<https://www.gov.br/pt-br/servicos/consultar-imoveis-no-sinter>), onde a consulta é por CIB ou por município e inscrição.

Com as credenciais no servidor, "Comparar com o Sinter" consulta o imóvel pelo CIB (`GET /api/v1/ui/{cib}`) e mostra, lado a
lado, cada campo no cadastro do município e no Sinter, marcando o que está diferente.

## Credenciais

O client_id e o client_secret ficam **só nas variáveis de ambiente do servidor**, postas por quem administra o servidor:

| Variável | Uso |
|---|---|
| `SINTER_CLIENT_ID` e `SINTER_CLIENT_SECRET` | Credenciais do transmissor, usadas para todos os municípios |
| `SINTER_CLIENT_ID_<código IBGE>` e `SINTER_CLIENT_SECRET_<código IBGE>` | Credenciais de um município; têm preferência sobre as gerais |

O SGA não grava, não mostra e não registra o segredo nem o token. A tela só informa ao administrador se as credenciais existem.
O servidor só fala com os dois endereços oficiais: `https://api.receitafederal.gov.br/prr-sinter` (Testes Prefeituras) e
`https://api.sinter.receitafederal.gov.br` (Produção).

## Quem pode o quê

| Ação | Quem |
|---|---|
| Ver a situação, o CIB na ficha do lote e a lista de lotes com e sem CIB | Usuário com a permissão de pesquisa no município |
| Correspondência, conferência, arquivo, envio, consulta, comparação, CIB digitado ou por planilha, envios | Administrador |

Cada configuração, arquivo, envio, consulta e CIB digitado fica no registro de acessos, sem o CIB, a inscrição nem credencial.

## Rotas do SGA

Todas em `/api/sinter/{código IBGE}`:

| Rota | O que faz |
|---|---|
| `GET /situacao` | Lotes com e sem CIB, ambiente em uso, se a correspondência está pronta |
| `GET /lote/{id}` | CIB do lote (produção e testes) e histórico |
| `GET /lista` | Lotes com e sem CIB, com busca, páginas e CSV |
| `GET` e `PUT /config` | Ambiente e correspondência dos campos |
| `POST /selecao` | Identificadores dos lotes sem CIB, com CIB ou todos |
| `POST /conferir` | Monta e confere até 2.000 lotes; não envia nada |
| `POST /arquivo` | .zip com o NDJSON de inclusão |
| `POST /enviar` | Envia até 200 lotes e grava o CIB devolvido |
| `POST /consultar` | Consulta até 50 inscrições no Sinter e grava o CIB |
| `GET /lote/{id}/comparar` | Cadastro do município × Sinter, campo a campo |
| `PUT` e `DELETE /lote/{id}/cib` | CIB digitado; tirar o CIB |
| `POST /cibs` | CIBs por planilha (até 2.000 linhas) |
| `GET /envios` e `GET /envio/{id}` | Envios feitos e o resultado de cada lote |

Tabelas: migração `docs/migracoes/2026-12-22_sinter_cib.sql`.

## Limites conhecidos

- O SGA foi testado contra um Sinter **imitado**, escrito a partir do manual. Ele ainda não foi exercitado no ambiente Testes
  Prefeituras de verdade, porque isso exige o convênio e as credenciais do município.
- Só inclusão. Alteração e desativação de unidades (operações A e D do manual) não foram feitas.
- A unidade é o lote. Unidades autônomas de condomínio (apartamentos, salas) ainda não são enviadas uma a uma.
- O envio do arquivo .zip pela API e a consulta do processamento do arquivo não foram feitos: o arquivo vai pela tela do Sinter.
- O CEP não está no cadastro do SGA: vem de um campo do BIC, de um atributo importado ou de um valor fixo.

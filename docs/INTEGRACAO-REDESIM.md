# Consultas locacionais da REDESIM no SGA

Este documento descreve a interface que o SGA oferece para **receber consultas de viabilidade locacional**, responder a elas
pelo zoneamento cadastrado pelo município e informar o endereço de um imóvel pela inscrição imobiliária.

## O que é oficial e o que é do SGA

- A REDESIM tem, em cada estado, um **Integrador Estadual**, a cargo da Junta Comercial
  ([Resolução CGSIM nº 61/2020](https://www.gov.br/mdic/pt-br/assuntos/drei/cgsim/arquivos/copy_of_Resoluo612020alteradapela66.pdf), art. 3º, IV).
  O município responde à pesquisa prévia de viabilidade por esse integrador; a resposta negativa traz os motivos e a base legal,
  e a positiva, as orientações e os requisitos (arts. 7º, 9º e 10).
- **A resolução não define o leiaute de troca de dados entre o Integrador Estadual e o sistema do município.** Cada Junta
  Comercial tem a sua interface e a entrega, com as credenciais, ao município que aderiu. Exemplos públicos: a JUCESP informa que
  o sistema próprio do município deve usar a API dela, com manual técnico e credenciais pedidos pelo titular do convênio
  ([roteiro da JUCESP](https://www.facilitasp.sp.gov.br/wp-content/uploads/2025/02/AUTOMACAO-E-ANALISE-DE-VIABILIDADE-LOCACIONAL-v2.pdf));
  no Paraná o integrador é o Empresa Fácil, da Jucepar; no Rio Grande do Sul, o da JucisRS
  ([Resolução CEI-REDESIM nº 02/2017](https://jucisrs.rs.gov.br/upload/arquivos/202303/21155233-resolucao-n-02-de-17-de-09-de-marco-de-2017-regras-para-pesquisa-previa-e-classificacao-de-risco-de-atividade-para-alvara-de-funcionamento-provisorio.pdf)).
- Por isso, **o formato abaixo é próprio do SGA**. Ele não reproduz o leiaute de nenhum integrador. Para ligar o SGA ao
  integrador de um estado é preciso: (1) o município aderir à REDESIM junto à Junta Comercial; (2) obter da Junta a
  documentação técnica e as credenciais; (3) ajustar a ponte entre a interface da Junta e a deste documento (quem chama quem,
  nomes de campos, autenticação). Sem esses três passos, o SGA recebe consultas de qualquer sistema que use este formato e as
  registradas pela própria tela.

## Autenticação

Cada município tem uma **chave de integração**, gerada pelo administrador em *Cadastro → Consultas REDESIM → Integração*.
A chave é mostrada uma única vez; o SGA guarda só o resumo SHA-256. Ela vai em todas as chamadas, num destes cabeçalhos:

```
X-SGA-Chave: sgaloc_…
Authorization: Bearer sgaloc_…
```

- Sem chave ou com chave errada: `401`. Depois de 20 chaves erradas do mesmo endereço em uma hora: `429`.
- Recebimento desligado pelo administrador (ou projeto do município inativo): `403`.
- Gerar outra chave invalida a anterior na hora. Revogar a chave desliga o recebimento.

`{ibge}` é o código IBGE do município, com 7 dígitos. Todas as respostas são JSON em UTF-8.

## 1. Receber uma consulta

`POST /api/redesim/{ibge}/consultas`

```json
{
  "protocolo": "PRP2612345678",
  "tipo": "abertura",
  "nome_empresarial": "Padaria Exemplo LTDA",
  "solicitante": { "nome": "Maria da Silva", "documento": "529.982.247-25", "email": "maria@exemplo.com.br", "telefone": "(54) 99999-0000" },
  "imovel": {
    "inscricao": "01.02.003.0004-000",
    "cadastro": null,
    "lote_id": null,
    "endereco": { "logradouro": "Rua Exemplo", "numero": "10", "complemento": null, "bairro": "Centro", "cep": "95180-000" }
  },
  "atividades": [ { "cnae": "4721-1/02", "principal": true }, { "cnae": "5611-2/01" } ],
  "area_m2": 120.5,
  "observacao": null
}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `protocolo` | sim | 1 a 60 caracteres: letras, números, ponto, traço, barra e sublinhado; começa por letra ou número. Único por município. |
| `atividades` | sim | 1 a 30 itens. `cnae` é a **subclasse** (7 dígitos, com ou sem máscara). No máximo uma `principal`. |
| `imovel` | sim | Ao menos um: `inscricao` (inscrição imobiliária), `cadastro` (cadastro imobiliário da unidade), `lote_id` (o `lote_id` devolvido pela rota 3) ou `endereco.logradouro`. |
| `solicitante.documento` | não | CPF ou CNPJ válido (inclusive o CNPJ alfanumérico). |
| `area_m2` | não | Área do estabelecimento, maior que zero. |
| demais | não | Textos livres; `tipo` até 60 caracteres, `observacao` até 1.000. |

Como o SGA localiza o imóvel: pelo `lote_id`; senão, pela inscrição do lote (a máscara não conta: `01.02.003` = `0102003`);
senão, pela inscrição ou pelo cadastro imobiliário de uma edificação do cadastro. Só com o endereço digitado o imóvel não é
localizado automaticamente.

### Resposta

`201` na primeira vez; `200` com `"repetida": true` quando o mesmo protocolo chega de novo **com os mesmos dados** (o resultado
já dado é devolvido e nada é gravado de novo); `409` quando o protocolo já existe com outros dados; `400` com `erro` quando a
consulta está malformada.

```json
{
  "protocolo": "PRP2612345678",
  "status": "deferido",
  "status_texto": "Deferido",
  "automatica": true,
  "motivo": "Atividade(s) 4721-1/02, 5611-2/01 permitida(s) na zona ZR1, conforme a tabela de atividades cadastrada pelo município.",
  "orientacoes": "5611-2/01 (ZR1): funcionamento até as 22 h",
  "recebida_em": "2026-12-22T12:00:00.000Z",
  "decidida_em": "2026-12-22T12:00:00.000Z",
  "imovel": { "localizado": true, "lote_id": 12345, "zonas": [ { "sigla": "ZR1", "nome": "Zona residencial 1", "pct": 100, "base_legal": "Lei municipal nº …" } ] },
  "atividades": [ { "cnae": "4721-1/02", "principal": true, "zonas": [ { "sigla": "ZR1", "situacao": "permitido", "condicao": null, "regra_cnae": "47" } ] } ],
  "repetida": false
}
```

`status` é `deferido`, `indeferido` ou `em_analise`. A resposta não leva nenhum dado do solicitante.
(Todos os valores dos exemplos deste documento são fictícios; as siglas, os nomes e os textos reais são os que o município cadastrou.)

### Como a resposta automática é decidida

O SGA **não traz regra de uso do solo nenhuma**. Usa só o que o administrador cadastrou em *Zonas e regras*: os polígonos das
zonas, a base legal de cada zona e a tabela de atividades (CNAE) de cada zona, com a situação *permitido*, *permissível* ou
*proibido*. Para cada atividade vale a linha do código mais específico (a subclasse vence a classe, o grupo e a divisão).

| Resultado | Quando |
|---|---|
| **Deferido** | Todas as atividades informadas estão *permitido* na zona do lote. As condições cadastradas vão em `orientacoes`. |
| **Indeferido** | Alguma atividade está *proibido* **e** a zona tem a base legal cadastrada (o motivo cita a base legal). |
| **Em análise** | Todo o resto: imóvel não localizado ou inscrição repetida em mais de um lote; lote fora das zonas ou com parte fora; lote em mais de uma zona quando elas não levam ao mesmo resultado; atividade *permissível* ou não prevista na tabela; atividade *proibido* em zona sem base legal cadastrada; resposta automática desligada pelo administrador. |

Tolerância de desenho: sobreposição com uma zona vizinha, ou parte do lote fora das zonas, de até 0,5 m² ou 0,5% da área do
lote (o que for maior) não conta. As áreas são medidas no plano UTM (SIRGAS 2000).

Uma consulta já respondida não muda quando o zoneamento muda depois.

## 2. Situação de uma consulta

`GET /api/redesim/{ibge}/consulta/{protocolo}` ou `GET /api/redesim/{ibge}/consulta?protocolo={protocolo}`
(a segunda forma serve para protocolo que tem barra)

Devolve o mesmo objeto da resposta acima, com a situação atual. É por aqui que o integrador fica sabendo da decisão do analista
nas consultas que ficaram *em análise* (`automatica` vem `false` e `motivo` traz o que o analista escreveu). `404` se o
protocolo não existe.

O SGA não chama o integrador por conta própria: o envio ativo da decisão depende da interface de cada Junta Comercial.

## 3. Endereço do imóvel pela inscrição

`GET /api/redesim/{ibge}/imovel?inscricao={inscrição}` ou `?cadastro={cadastro imobiliário}`

```json
{
  "encontrado": true,
  "imovel": { "lote_id": 12345, "inscricao": "01020030004000", "cod_lote": "0004", "quadra": "003", "logradouro": "RUA EXEMPLO",
              "numero": "10", "bairro": "Centro", "cep": null, "lat": -29.0, "lon": -51.0, "municipio": "Município Exemplo", "cod_ibge": 4300000 },
  "fonte": "cadastro imobiliário do município no SGA (o CEP não consta do cadastro)"
}
```

- `logradouro`: o eixo de logradouro com nome mais próximo do lote, a até 80 m. `bairro` e `quadra`: os polígonos do cadastro
  que contêm o lote. Sem esses dados no cadastro, o campo vem `null`.
- `numero`: o campo "Número predial" do BIC do lote, se o município o tiver (e ele não for restrito); senão, o número predial da
  edificação do lote, quando todas as numeradas têm o mesmo número.
- `cep`: sempre `null` (o cadastro não guarda CEP).
- `404` se não há imóvel com essa identificação; `409` se ela está em mais de um lote.

## O que o município vê no SGA

Em *Cadastro → Consultas REDESIM*: a lista de todas as consultas, com filtro por protocolo, data, solicitante e status e
exportação em CSV; cada consulta com a análise e o histórico; deferir ou indeferir as que estão em análise (o indeferimento
exige o motivo); vincular o lote quando o imóvel não foi localizado; registrar consulta recebida por outro meio; e a camada das
consultas no mapa, que se atualiza sozinha. CPF, e-mail e telefone do solicitante só aparecem para o administrador e para os
técnicos responsáveis indicados, e cada acesso fica registrado.

# Integração com o sistema tributário

Atende os itens 173 a 179 do edital de Planalto e o NP48 de Nova Prata (webservice). A ligação direta ao banco do fornecedor não foi feita.

Não há um formato nacional para o webservice do sistema tributário municipal: cada fornecedor tem o seu. Por isso o SGA não traz nenhum pronto. O administrador copia do manual do fornecedor o pedido e diz de onde sai cada dado.

## O que é preciso ter do fornecedor

- o endereço do webservice de inclusão ou atualização do cadastro imobiliário (REST ou SOAP), de preferência em um ambiente de teste;
- um exemplo de pedido e um de resposta, com e sem erro;
- a credencial;
- se houver, o webservice de consulta por inscrição.

## Configurar (botão "Tributário" no mapa, aba "Configuração")

1. **Dados do cadastro**: cada campo tem o nome usado no pedido, a origem (lote, valor medido pelo SGA, boletim, atributo importado ou valor fixo), o tipo e, se preciso, o de/para dos códigos. Campo restrito do boletim não pode ser enviado.
2. **Envio**: método, endereço, cabeçalhos e corpo em JSON, XML/SOAP ou formulário, com `{{campo}}` onde entra cada dado. Em JSON, `"{{campo}}"` entra como texto e `{{campo}}` sem aspas entra como número, verdadeiro/falso ou nulo.
3. **Resposta**: é aceita quando o código HTTP é de sucesso, não há falha SOAP e, se informado, o texto de sucesso aparece. O protocolo e a mensagem de erro são lidos pelo caminho informado (`dados.protocolo`; em XML, os nomes dos elementos sem prefixo).
4. **Consulta** (opcional): usada no botão "Comparar" da ficha do lote.
5. **Data de início, prioridade e ligar**: só entram na fila as mudanças feitas a partir da data de início.

"Ver o pedido" mostra o pedido preenchido com um imóvel, sem enviar. "Enviar este imóvel" envia um.

## Credencial

Fica só no servidor da API, na variável `TRIBUTARIO_SEGREDO_<código IBGE>` (na instalação de um município só, `TRIBUTARIO_SEGREDO`), e no pedido é `{{segredo}}` (em cabeçalho ou no corpo; no endereço não é aceita). A tela só informa se ela existe. Se a resposta do fornecedor a repetir, ela é trocada por pontos. Para autenticação básica, a variável guarda o valor já em Base64: `Authorization: Basic {{segredo}}`.

## Como anda

- A cada minuto, com a integração ligada, o SGA lê o histórico do cadastro. O lote que mudou, ou cujo boletim ou edificação mudou, fica **pendente**.
- Até 20 cadastros por minuto seguem, um por pedido, os prioritários antes (ou só eles).
- Aceito, o cadastro fica **atualizado**, com o protocolo. Recusado, fica **pendente com erro** até o cadastro mudar ou alguém o repor na fila.
- Com o serviço fora do ar, a leva para e há nova tentativa em 5, 15, 45, 135 e 405 minutos.
- "Pôr todos os lotes na fila" serve para a carga inicial.

Um sistema tributário na rede interna só é alcançado quando o SGA está instalado nessa rede, com o endereço em `SERVIDORES_INTERNOS`.

## Limites

- Testado contra um sistema tributário imitado (JSON e SOAP), nunca contra o de um fornecedor real. A comprovação pedida no edital depende do acesso ao webservice do município.
- Exclusão de lote não é comunicada ao sistema tributário.
- Não envia proprietário: os dados de pessoas do boletim são restritos.
- O SGA não altera o cadastro com o que lê do sistema tributário: mostra a diferença.

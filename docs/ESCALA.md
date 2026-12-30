# Escala, balanceamento e atualização contínua

Atende Treze de Maio nº 5, 6, 13, 16 e 43. As afirmações sobre os provedores têm a página oficial, conferida em 30/12/2026.

## Como o sistema cresce

| Parte | Guarda estado? | Como aumentar |
|---|---|---|
| Painel e aplicativo | não: são arquivos | rede de distribuição da Vercel; na prefeitura, mais cópias do contêiner `painel` atrás do servidor web |
| API | não: tudo fica no banco | mais cópias iguais, ou uma máquina maior |
| Banco | sim | máquina maior; as consultas de mapa têm índice espacial (`docs/MODELO-DE-DADOS.md`) |
| Arquivos | sim, no Supabase Storage | plano de armazenamento |

O que permite ter várias cópias da API ao mesmo tempo:

- A sessão é do Supabase Auth: qualquer cópia confere o usuário, sem precisar da que o atendeu antes.
- As filas (envio ao sistema tributário, processamento de imagens, prazos dos processos) reservam cada item no banco antes de tratá-lo. Duas cópias não fazem o mesmo item.
- Gravações que podem coincidir travam a linha no banco ou conferem a versão.

O que cada cópia guarda só para si, por pouco tempo: a conferência do login, resumos do cadastro e a contagem dos limites por endereço IP. Com três cópias, o limite por IP nas rotas públicas pode chegar a três vezes o de uma.

## Balanceamento de carga

**Na nuvem (Render)**: a página oficial diz que os pedidos são divididos igualmente entre as cópias em execução. O número fixo de cópias existe em todos os planos; o ajuste automático por processador e memória, a partir do plano Pro ([fonte](https://render.com/docs/scaling)). Hoje a API roda com uma cópia; aumentar é uma mudança no painel do Render, com o custo de cada cópia.

**Na prefeitura (Docker)**:

```bash
docker compose up -d --scale api=3
```

O Nginx do painel consulta o nome da API a cada 10 segundos e divide os pedidos entre as cópias. Uma cópia que cai sai da divisão; não é preciso reiniciar o painel.

**Conexões do banco**: cada cópia abre até 10. O total (cópias × 10) tem de caber no limite do banco (`show max_connections;`).

## Atualização contínua, sem reinstalar

- **Navegador**: não há o que instalar. O painel avisa quando há versão nova.
- **API no Render**: a cópia nova só recebe pedidos depois de responder à conferência de saúde; se não responder, a anterior continua no ar ([fonte](https://render.com/docs/deploys)). Voltar à versão anterior é um botão.
- **Banco**: as migrações só criam (tabelas, índices, visões), então a versão anterior do código segue funcionando durante a troca. A exceção é `2026-12-30_permissoes_base.sql`, que tira da chave pública quatro permissões que nenhum código usa.
- **Docker**: `git pull` e `docker compose up -d --build`. O banco fica no volume e não é apagado.
- A atualização é validada antes em `docs/HOMOLOGACAO.md`.

## O que não foi medido

Não houve teste de carga com muitas pessoas ao mesmo tempo, nem no servidor de uma prefeitura. O tamanho do servidor depende dos dados e do uso: ver os números medidos em `docs/INSTALACAO-DOCKER.md` e acompanhar processador, memória e tempo das consultas nas primeiras semanas.

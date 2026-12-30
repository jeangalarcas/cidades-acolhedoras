# SGA — painel, aplicativo do cidadão e consulta pública (arquivos de public/), servidos pelo Nginx (imagem oficial, versão estável).
# Construir a partir da raiz do repositório:  docker build -f docker/painel/Dockerfile -t sga-painel .
# O Nginx também repassa /api/ para a API (SGA_API_INTERNA), então o navegador fala só com o endereço do painel.
FROM nginx:stable-alpine
COPY public/ /sga/painel/
COPY docker/painel/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 docker/painel/40-sga-enderecos.sh /docker-entrypoint.d/40-sga-enderecos.sh
# NGINX_ENTRYPOINT_LOCAL_RESOLVERS: a imagem oficial lê o servidor de nomes do contêiner e o entrega ao modelo de configuração
ENV SGA_API_INTERNA=http://api:4000 NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
EXPOSE 80

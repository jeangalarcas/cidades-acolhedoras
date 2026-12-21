# SGA — painel, aplicativo do cidadão e consulta pública (arquivos de public/), servidos pelo Nginx (imagem oficial, versão estável).
# Construir a partir da raiz do repositório:  docker build -f docker/painel/Dockerfile -t sga-painel .
# O Nginx também repassa /api/ para a API (SGA_API_INTERNA), então o navegador fala só com o endereço do painel.
FROM nginx:stable-alpine
COPY public/ /sga/painel/
COPY docker/painel/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 docker/painel/40-sga-enderecos.sh /docker-entrypoint.d/40-sga-enderecos.sh
ENV SGA_API_INTERNA=http://api:4000
EXPOSE 80

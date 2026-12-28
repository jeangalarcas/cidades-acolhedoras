# SGA — API (Node.js 24, a mesma versão principal usada no Render). Imagem oficial node (Docker Hub).
# Construir a partir desta pasta:  docker build -t sga-api server
#
# Rede com proxy que troca o certificado (comum em prefeituras): passe a cadeia de certificados como segredo do build,
#   docker build --secret id=ca,src=/caminho/ca.crt -t sga-api server
# Ela só é usada durante o "npm ci" e não fica na imagem.
#
# Debian, e não Alpine: o GDAL do processamento de imagens (gdal-async) vem compilado para a glibc. Ele é baixado do GitHub no "npm ci"; se a rede bloquear
# esse endereço, a API é instalada do mesmo jeito, sem o processamento. O código-fonte que vem junto não é usado e sai da imagem; ficam os
# dados do GDAL e das projeções (a mesma limpeza do script "prune" do pacote).
FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    npm ci --omit=dev --no-audit --no-fund && npm cache clean --force && \
    if [ -d node_modules/gdal-async/deps ]; then cd node_modules/gdal-async/deps && \
      find . -mindepth 1 -maxdepth 1 ! -name libgdal ! -name libproj ! -name libcurl -exec rm -rf {} + && \
      find libgdal libproj -mindepth 2 -maxdepth 2 ! -name data -exec rm -rf {} + && find libcurl -mindepth 1 -maxdepth 1 ! -name cacert.pem -exec rm -rf {} +; fi
COPY . .
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "index.js"]

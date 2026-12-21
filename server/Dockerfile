# SGA — API (Node.js 24, a mesma versão principal usada no Render). Imagem oficial node (Docker Hub).
# Construir a partir desta pasta:  docker build -t sga-api server
#
# Rede com proxy que troca o certificado (comum em prefeituras): passe a cadeia de certificados como segredo do build,
#   docker build --secret id=ca,src=/caminho/ca.crt -t sga-api server
# Ela só é usada durante o "npm ci" e não fica na imagem.
FROM node:24-alpine
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY . .
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "index.js"]

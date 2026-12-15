#!/bin/bash
# ══════════════════════════════════════════════════════════════
# SGA — Setup do Ambiente de Desenvolvimento
# Rio Grande do Sul · Cidades Acolhedoras
# ══════════════════════════════════════════════════════════════

set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${BLUE}"
echo "╔═══════════════════════════════════════════════╗"
echo "║  SGA v3 — Sistema de Gestão e Alertas         ║"
echo "║  Rio Grande do Sul · Cidades Acolhedoras      ║"
echo "╚═══════════════════════════════════════════════╝"
echo -e "${NC}"

# Verifica Node.js
echo -e "${YELLOW}[1/3] Verificando Node.js...${NC}"
if ! command -v node &> /dev/null; then
  echo "Node.js não encontrado. Instale em: https://nodejs.org/"
  exit 1
fi
NODE_VERSION=$(node -v)
echo -e "${GREEN}✓ Node.js ${NODE_VERSION}${NC}"

# Dependências da raiz (servidor estático do painel e scripts)
echo -e "${YELLOW}[2/3] Instalando dependências da raiz...${NC}"
npm install
echo -e "${GREEN}✓ Dependências da raiz instaladas${NC}"

# Dependências da API
echo -e "${YELLOW}[3/3] Instalando dependências da API (server/)...${NC}"
npm --prefix server install
echo -e "${GREEN}✓ Dependências da API instaladas${NC}"

echo ""
echo -e "${GREEN}═══════════════════════════════════════════════${NC}"
echo -e "${GREEN}  ✓ SGA pronto para desenvolvimento${NC}"
echo -e "${GREEN}═══════════════════════════════════════════════${NC}"
echo ""
echo "  Painel (http://localhost:8080):"
echo -e "  ${BLUE}npm run dev${NC}"
echo ""
echo "  API (porta 4000, precisa do arquivo .env na raiz):"
echo -e "  ${BLUE}npm run api${NC}"
echo ""
echo "  Testes da API:"
echo -e "  ${BLUE}npm test${NC}"
echo ""
echo "  Variáveis de ambiente: copie .env.example para .env e preencha."
echo ""

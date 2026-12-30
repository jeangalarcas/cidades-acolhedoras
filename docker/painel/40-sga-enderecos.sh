#!/bin/sh
# SGA — copia os arquivos do painel e troca os endereços escritos no código pelos desta instalação.
# Roda a cada partida do contêiner (docker-entrypoint.d da imagem oficial do Nginx), sempre a partir da cópia original.
#   SGA_API_URL               endereço da API visto pelo navegador; vazio (padrão) = o mesmo endereço do painel (/api/ pelo Nginx)
#   SUPABASE_URL              endereço do Supabase (login e camadas lidas direto pelo navegador); vazio = o do projeto do SGA
#   SGA_AMBIENTE              "homologacao" põe uma faixa de aviso em todas as telas; vazio = produção
#   SUPABASE_PUBLISHABLE_KEY  chave pública (publishable) desse Supabase; vazio = a do projeto do SGA
set -eu
ORIG=/sga/painel
RAIZ=/usr/share/nginx/html
API_PROD='https://sga-api-1705.onrender.com'
SUPA_PROD='https://rprlpowscrnkomzapivy.supabase.co'
CHAVE_PROD='sb_publishable_UAh6fL5eG727al0m0E1Jzw_2AOqeA68'

API="${SGA_API_URL:-}"
SUPA="${SUPABASE_URL:-$SUPA_PROD}"
CHAVE="${SUPABASE_PUBLISHABLE_KEY:-$CHAVE_PROD}"
url_ok() { echo "$1" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._/-]*)?$'; }
if [ -n "$API" ] && ! url_ok "$API"; then echo "SGA: SGA_API_URL inválido: $API" >&2; exit 1; fi
if ! url_ok "$SUPA"; then echo "SGA: SUPABASE_URL inválido: $SUPA" >&2; exit 1; fi
if ! echo "$CHAVE" | grep -Eq '^[A-Za-z0-9_.-]+$'; then echo "SGA: SUPABASE_PUBLISHABLE_KEY inválida" >&2; exit 1; fi
API="${API%/}"; SUPA="${SUPA%/}"

rm -rf "${RAIZ:?}"/*
cp -a "$ORIG"/. "$RAIZ"/
find "$RAIZ" -type f \( -name '*.js' -o -name '*.html' -o -name '*.json' -o -name '*.webmanifest' \) -exec \
  sed -i -e "s#${API_PROD}#${API}#g" -e "s#${SUPA_PROD}#${SUPA}#g" -e "s#${CHAVE_PROD}#${CHAVE}#g" {} +
case "${SGA_AMBIENTE:-}" in
  '') ;;
  homologacao)
    FAIXA='<div role="note" style="position:fixed;left:50%;bottom:0;transform:translateX(-50%);z-index:2147483647;pointer-events:none;background:#b26b00;color:#fff;font:700 12px/1.6 system-ui,sans-serif;padding:0 14px;border-radius:6px 6px 0 0">HOMOLOGAÇÃO · ambiente de teste</div>'
    find "$RAIZ" -type f -name '*.html' -exec sed -i "s~</body>~${FAIXA}</body>~" {} + ;;
  *) echo "SGA: SGA_AMBIENTE inválido: ${SGA_AMBIENTE} (use homologacao ou deixe vazio)" >&2; exit 1 ;;
esac
echo "SGA: painel com a API em '${API:-mesmo endereço do painel}' e o Supabase em ${SUPA}"

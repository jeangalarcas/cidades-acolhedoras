#!/bin/bash
# SGA — aplica as migrações de docs/migracoes/ na ordem de /sga/ordem.txt, uma vez, na criação do banco.
# Roda pelo docker-entrypoint.sh da imagem postgis/postgis (depois do 05-compat-supabase.sql, do 10_postgis.sh e do 15-esquema-base.sql).
# Qualquer erro para a criação do banco (ON_ERROR_STOP): o contêiner não sobe com o banco pela metade.
set -euo pipefail
cd /sga/migracoes
while IFS= read -r arq || [ -n "$arq" ]; do
  arq="${arq%%#*}"; arq="$(echo "$arq" | tr -d '[:space:]')"
  [ -z "$arq" ] && continue
  if [ ! -f "$arq" ]; then echo "migração listada em ordem.txt e ausente: $arq" >&2; exit 1; fi
  echo "SGA: aplicando $arq"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --no-psqlrc --quiet -f "$arq"
done < /sga/ordem.txt
echo "SGA: migrações aplicadas"

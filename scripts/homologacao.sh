#!/bin/bash
# SGA — ambiente de homologação (sandbox): uma instalação separada, na mesma máquina ou em outra, para validar uma atualização antes da produção (F011; docs/HOMOLOGACAO.md).
#   scripts/homologacao.sh subir                          constrói e sobe banco, API e painel com o código desta pasta
#   scripts/homologacao.sh copiar <backup.sql.gz>         troca o banco da homologação pelo do backup, sem as pessoas e com as integrações desligadas
#   scripts/homologacao.sh migrar <arquivo.sql> [...]     aplica as migrações novas, na ordem dada
#   scripts/homologacao.sh conferir                       painel, API, tabelas e segurança por linha
#   scripts/homologacao.sh apagar                         derruba tudo e apaga o banco da homologação
# As variáveis ficam em .env.homologacao.local (modelo: .env.docker.example), que nunca vai para o repositório. Nada aqui toca na instalação de produção.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")/.." && pwd)"; cd "$AQUI"; ENVF="${SGA_ENV_HOMOLOGACAO:-.env.homologacao.local}"; PROJETO=sga-homologacao
para() { echo "homologação: $*" >&2; exit 2; }
[ -f "$ENVF" ] || para "falta o arquivo $ENVF (veja docs/HOMOLOGACAO.md)"
val() { sed -n "s/^$1=//p" "$2" 2>/dev/null | tail -n 1 | sed 's/[[:space:]]*$//'; }
# o que faria a homologação mexer na produção
[ "$(val SGA_AMBIENTE "$ENVF")" = homologacao ] || para "SGA_AMBIENTE tem de ser homologacao em $ENVF"
[ -z "$(val DATABASE_URL "$ENVF")" ] || para "deixe DATABASE_URL vazio: a homologação usa só o banco dela"
IMG="$(val SGA_IMAGEM "$ENVF")"; [ -n "$IMG" ] && [ "$IMG" != sga ] || para "SGA_IMAGEM tem de ser diferente de sga (ex.: sga-homologacao)"
PORTA="$(val SGA_PORTA "$ENVF")"; [[ "$PORTA" =~ ^[0-9]{2,5}$ ]] || para "informe SGA_PORTA"
if [ -f .env ]; then
  P="$(val SGA_PORTA .env)"; [ "$PORTA" != "${P:-8080}" ] || para "a porta $PORTA é a da produção"
  for v in SUPABASE_SERVICE_KEY TRIBUTARIO_SEGREDO SINTER_CLIENT_SECRET POSTGRES_PASSWORD; do x="$(val $v "$ENVF")"; [ -z "$x" ] || [ "$x" != "$(val $v .env)" ] || para "$v é o mesmo da produção"; done
fi
# as variáveis já exportadas no terminal valeriam mais que o arquivo
for v in $(sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p' .env.docker.example) SGA_AMBIENTE SGA_IMAGEM DATABASE_URL; do unset "$v"; done
dc() { docker compose -p "$PROJETO" --env-file "$ENVF" -f docker-compose.yml "$@"; }
sql() { dc exec -T -e PGOPTIONS='-c client_min_messages=error' banco psql -U sga -d sga --no-psqlrc -v ON_ERROR_STOP=1 -qAt "$@"; }
pronta() { for _ in $(seq 1 60); do curl -fsS -o /dev/null --max-time 5 "http://127.0.0.1:$PORTA/api/cadastro/4307906/resumo" 2>/dev/null && return 0; sleep 2; done; return 1; }

case "${1:-}" in
  subir)
    C=--build; [ -z "${SGA_SEM_BUILD:-}" ] || C=--no-build; dc up -d "$C"; pronta || para "a API não respondeu: docker compose -p $PROJETO logs api"
    echo "homologação no ar em http://127.0.0.1:$PORTA" ;;
  copiar)
    ARQ="${2:-}"; [ -f "$ARQ" ] || para "informe o backup (.sql.gz)"
    TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT; gzip -dc "$ARQ" > "$TMP/d.sql"
    tail -n 20 "$TMP/d.sql" | grep -q "PostgreSQL database dump complete" || para "o backup está incompleto"
    dc up -d --no-build banco; for _ in $(seq 1 60); do sql -c 'select 1' > /dev/null 2>&1 && break; sleep 2; done; dc stop api
    sql < docker/banco/05-compat-supabase.sql; sql < scripts/restauracao-antes.sql; grep -q '^CREATE SCHEMA public;' "$TMP/d.sql" || sql -c 'create schema public'
    sql < "$TMP/d.sql" > /dev/null
    { echo "set sga.homologacao = 'sim';"; cat scripts/homologacao-limpar.sql; } | sql
    sql < docs/migracoes/2026-12-30_modelo_sfs.sql > /dev/null || echo "homologação: as visões de docs/MODELO-DE-DADOS.md não foram criadas (o backup é de antes delas)" >&2
    dc up -d --no-build; pronta || para "a API não respondeu com o banco copiado"; echo "homologação: banco copiado, sem as pessoas e com as integrações desligadas" ;;
  migrar)
    shift; [ $# -gt 0 ] || para "informe as migrações, na ordem de docker/banco/ordem.txt"
    for m in "$@"; do [ -f "$m" ] || para "não existe: $m"; echo "homologação: $m"; sql < "$m" > /dev/null; done
    dc restart api > /dev/null 2>&1; pronta || para "a API não respondeu depois das migrações" ;;
  conferir)
    E=0; diz() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FALHA $1: $2" >&2; E=1; fi; }
    diz "painel com a faixa de homologação" "$(curl -fsS --max-time 10 "http://127.0.0.1:$PORTA/index.html" 2>/dev/null | grep -c 'HOMOLOGAÇÃO · ambiente de teste')" 1
    diz "API pelo painel" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "http://127.0.0.1:$PORTA/api/cadastro/4307906/resumo")" 200
    diz "tabelas sem segurança por linha" "$(sql -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity and relname not in ('municipios', 'spatial_ref_sys')")" 0
    diz "acesso dos papéis públicos do Supabase" "$(sql -c "select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name ~ '^(cad|cam|rur|proc|hab|cem|seg|aud|trib|int)_' and grantee in ('anon', 'authenticated')")" 0
    diz "integração tributária ligada" "$(sql -c "select count(*) from public.trib_config where ativo")" 0
    echo "      $(sql -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'") tabelas, $(sql -c 'select count(*) from public.cad_lotes') lotes"
    exit $E ;;
  apagar) dc down -v --remove-orphans; echo "homologação apagada" ;;
  *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac

#!/bin/bash
# SGA — prova que um backup restaura: abre o dump em um banco DESCARTÁVEL e confere tabela por tabela (F021; Treze de Maio nº 49).
#   uso: scripts/testar-restauracao.sh sga-backup-AAAA-MM-DD.sql.gz postgres://postgres:senha@127.0.0.1:5432/teste
# Apaga o esquema public do banco de destino, por isso só aceita um banco na própria máquina. Do conteúdo, só mostra quantidades: o registro da rotina é público, e um
# erro do psql traria a linha com o dado, por isso dele, na parte dos dados, só sai o código (VERBOSITY sqlstate).
set -euo pipefail
ARQ="${1:?informe o dump (.sql.gz)}"; URL="${2:?informe o banco descartável}"
[[ "$URL" =~ ^postgres(ql)?://[^@/]*@(127\.0\.0\.1|localhost)(:[0-9]+)?/[a-z0-9_]+$ ]] || { echo "o destino tem de ser um banco descartável nesta máquina (127.0.0.1 ou localhost)" >&2; exit 2; }
AQUI="$(cd "$(dirname "$0")/.." && pwd)"; export PGOPTIONS="-c client_min_messages=error"; Q=(psql "$URL" --no-psqlrc -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -qAt); TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
gzip -dc "$ARQ" | sed -E '/^\\(un)?restrict [A-Za-z0-9]{20,}$/d' > "$TMP/d.sql"      # \restrict: marca do pg_dump novo, que não vale com o arquivo em duas partes
tail -n 20 "$TMP/d.sql" | grep -q "PostgreSQL database dump complete" || { echo "o dump está incompleto" >&2; exit 1; }
# o que no Supabase já existe antes do esquema public: PostGIS em "extensions", os papéis da API e as funções de sessão
# a imagem oficial do PostGIS já o instala em "public", que será apagado: sai antes, para ser criado em "extensions"
"${Q[@]}" -c "do \$\$ begin if exists (select 1 from pg_extension where extname = 'postgis' and extnamespace <> coalesce(to_regnamespace('extensions'), 0)) then drop extension postgis cascade; end if; end \$\$"
"${Q[@]}" -f "$AQUI/docker/banco/05-compat-supabase.sql"
"${Q[@]}" -f "$AQUI/scripts/restauracao-antes.sql"
grep -q '^CREATE SCHEMA public;' "$TMP/d.sql" || "${Q[@]}" -c 'create schema public'
# a estrutura (até o primeiro COPY) não tem linha de tabela: nela o erro pode sair com a mensagem; dos dados em diante, só o código
L=$(grep -n -m 1 '^COPY ' "$TMP/d.sql" | cut -d: -f1 || true); [ -n "$L" ] || { echo "o dump não tem tabela nenhuma" >&2; exit 1; }
head -n $((L - 1)) "$TMP/d.sql" > "$TMP/e.sql"; { sed -n '/^SET /p;/set_config/p' "$TMP/e.sql"; tail -n +"$L" "$TMP/d.sql"; } > "$TMP/r.sql"
INI=$(date +%s); "${Q[@]}" -v VERBOSITY=terse -f "$TMP/e.sql" > /dev/null; "${Q[@]}" -f "$TMP/r.sql" > /dev/null; FIM=$(date +%s)
# linhas de cada COPY do dump, contra o que ficou no banco
awk '/^COPY public\./ { split($2, a, "."); t = a[2]; n = 0; dentro = 1; next } dentro && /^\\\.$/ { print t "|" n; dentro = 0; next } dentro { n++ }' "$TMP/d.sql" | tr -d '"' | LC_ALL=C sort > "$TMP/esperado"
[ -s "$TMP/esperado" ] || { echo "o dump não tem tabela nenhuma" >&2; exit 1; }
"${Q[@]}" -c "select format('select %L || ''|'' || count(*) from public.%I;', relname, relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'" | "${Q[@]}" | LC_ALL=C sort > "$TMP/obtido"
if ! diff "$TMP/esperado" "$TMP/obtido" > "$TMP/dif"; then echo "a restauração não bate com o backup:" >&2; head -20 "$TMP/dif" >&2; exit 1; fi
SEM=$("${Q[@]}" -c "select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity")
[ -z "$SEM" ] || echo "::warning::tabela sem segurança por linha (RLS): $SEM"
echo "restauração conferida: $(wc -l < "$TMP/obtido") tabelas, $(awk -F'|' '{ s += $2 } END { print s }' "$TMP/obtido") linhas, em $((FIM - INI)) s"

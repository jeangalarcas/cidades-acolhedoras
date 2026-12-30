# SGA — banco PostgreSQL 17 + PostGIS 3.5 (imagem oficial postgis/postgis), criado com o esquema base do monitoramento e as migrações do repositório.
# Construir a partir da raiz do repositório:  docker build -f docker/banco/Dockerfile -t sga-banco .
FROM postgis/postgis:17-3.5
COPY docker/banco/05-compat-supabase.sql /docker-entrypoint-initdb.d/05-compat-supabase.sql
COPY docker/banco/15-esquema-base.sql /docker-entrypoint-initdb.d/15-esquema-base.sql
COPY --chmod=755 docker/banco/20-migracoes.sh /docker-entrypoint-initdb.d/20-migracoes.sh
COPY docker/banco/ordem.txt /sga/ordem.txt
COPY docs/migracoes/ /sga/migracoes/

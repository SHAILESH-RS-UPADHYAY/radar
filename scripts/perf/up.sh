#!/usr/bin/env bash
# A local copy of the schema with realistic row counts, behind PostgREST, for timing the queries the app sends.
# Everything is throwaway and bound to this machine. Slow statements and their plans go to the Postgres log.
#   bash scripts/perf/up.sh                       start (takes about a minute)
#   npx tsx scripts/perf/run.mts                  time the query helpers
#   docker logs radar-migrations-test 2>&1 | grep -A40 "duration:"     the plans of statements over 100 ms
#   docker rm -f radar-migrations-test radar-postgrest-test            stop
set -euo pipefail
KEEP=1 bash scripts/test-migrations.sh
PG=radar-migrations-test
docker exec -i "$PG" psql -U postgres -v ON_ERROR_STOP=1 -q <scripts/perf/seed.sql
for s in "session_preload_libraries = 'auto_explain'" "auto_explain.log_min_duration = '100ms'" \
  "auto_explain.log_analyze = on" "auto_explain.log_buffers = on"; do
  docker exec "$PG" psql -U postgres -q -c "LOAD 'auto_explain'" -c "ALTER SYSTEM SET $s"
done
# PostgREST calls run under an 8 s limit on Supabase.
docker exec "$PG" psql -U postgres -q -c "ALTER ROLE service_role SET statement_timeout = '8s'" -c "SELECT pg_reload_conf()" >/dev/null
docker network create radar-test >/dev/null 2>&1 || true
docker network connect radar-test "$PG" 2>/dev/null || true
docker rm -f radar-postgrest-test >/dev/null 2>&1 || true
docker run -d --name radar-postgrest-test --network radar-test -p 127.0.0.1:3999:3000 \
  -e PGRST_DB_URI="postgres://postgres:test@$PG:5432/postgres" -e PGRST_DB_ANON_ROLE=service_role \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_MAX_ROWS=1000 postgrest/postgrest:v12.2.3 >/dev/null
echo "PostgREST on http://127.0.0.1:3999"

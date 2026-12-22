#!/usr/bin/env bash
# Applies every migration to a throwaway Postgres in Docker, runs each ROLLBACK block and applies that file again,
# then runs supabase/tests/*.sql. It never connects to a real database: the container has no published port.
#   bash scripts/test-migrations.sh           run and remove the container
#   KEEP=1 bash scripts/test-migrations.sh    leave it running (docker exec -it radar-migrations-test psql -U postgres)
set -euo pipefail
NAME=radar-migrations-test
IMAGE=pgvector/pgvector:pg15

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
[ "${KEEP:-}" = 1 ] || trap 'docker rm -f "$NAME" >/dev/null' EXIT
# TCP, not the socket: the image's first-start server listens on the socket only and is then restarted.
for try in $(seq 1 90); do
  docker exec "$NAME" pg_isready -h 127.0.0.1 -U postgres -q && break
  [ "$try" = 90 ] && { echo "Postgres did not start"; docker logs "$NAME" 2>&1 | tail -5; exit 1; }
  sleep 1
done

sql() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
# pg_cron and pg_net exist only on Supabase, and nothing in the schema uses them.
apply() { grep -vE 'CREATE EXTENSION IF NOT EXISTS pg_(cron|net)' "$1" | sql >/dev/null; }

# The roles Supabase creates. service_role skips RLS there too.
sql -c "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;"
# As on Supabase, every role may touch every table in public: row level security is the only barrier.
sql -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
        GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;"

for f in supabase/migrations/*.sql; do
  apply "$f" || { echo "FAILED to apply $f"; exit 1; }
done
echo "applied $(ls supabase/migrations/*.sql | wc -l) migrations"

# A rollback block is the commented SQL under a line that starts "-- ROLLBACK", at the end of the file.
# Newest first, so a file is rolled back before anything it depends on.
for f in $(ls -r supabase/migrations/*.sql); do
  grep -q '^-- ROLLBACK' "$f" || continue
  sed -n '/^-- ROLLBACK/,$p' "$f" | tail -n +2 | sed -E 's/^-- ?//' | sql >/dev/null || { echo "FAILED rollback of $f"; exit 1; }
  echo "rolled back $(basename "$f")"
done
# supabase/tests/before/<file> holds rows from before that migration; the test of the same name checks them after it.
for f in supabase/migrations/*.sql; do
  grep -q '^-- ROLLBACK' "$f" || continue
  rows="supabase/tests/before/$(basename "$f")"
  if [ -e "$rows" ]; then sql <"$rows" >/dev/null || { echo "FAILED rows $rows"; exit 1; }; fi
  apply "$f" || { echo "FAILED to apply $f again"; exit 1; }
  echo "applied again $(basename "$f")"
done

for t in supabase/tests/*.sql; do
  [ -e "$t" ] || continue
  sql <"$t" >/dev/null || { echo "FAILED test $t"; exit 1; }
  echo "passed $(basename "$t")"
done
echo "migrations ok"

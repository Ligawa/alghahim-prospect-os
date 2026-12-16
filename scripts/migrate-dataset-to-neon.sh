#!/usr/bin/env bash
# Copy imported_businesses Supabase -> Neon. Reads connection strings
# from the environment only; never commit them.
#   SUPABASE_DATABASE_URL=postgres://...  (Supabase direct/session pooler)
#   DATASET_DATABASE_URL=postgres://...   (Neon pooled endpoint)
# Requires pg_dump/psql (Postgres 15+ client). Idempotent-ish: loads
# into a staging table, verifies counts, then swaps. Supabase copy
# is left untouched.
set -euo pipefail
: "${SUPABASE_DATABASE_URL:?set SUPABASE_DATABASE_URL}"
: "${DATASET_DATABASE_URL:?set DATASET_DATABASE_URL}"

echo "== Source inventory =="
psql "$SUPABASE_DATABASE_URL" -Atc \
  "select count(*), pg_size_pretty(pg_total_relation_size('public.imported_businesses')) from public.imported_businesses"

echo "== Neon schema =="
psql "$DATASET_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/neon-dataset-schema.sql

echo "== Copy (data only, via staging) =="
psql "$DATASET_DATABASE_URL" -v ON_ERROR_STOP=1 -c \
  "drop table if exists public.imported_businesses_staging;
   create table public.imported_businesses_staging (like public.imported_businesses including defaults);"
pg_dump "$SUPABASE_DATABASE_URL" --data-only --no-owner --no-privileges \
  --table=public.imported_businesses \
  | sed 's/public\.imported_businesses/public.imported_businesses_staging/g' \
  | psql "$DATASET_DATABASE_URL" -v ON_ERROR_STOP=1 -q

echo "== Verify counts match before swap =="
SRC=$(psql "$SUPABASE_DATABASE_URL" -Atc "select count(*) from public.imported_businesses")
DST=$(psql "$DATASET_DATABASE_URL" -Atc "select count(*) from public.imported_businesses_staging")
echo "source=$SRC neon_staging=$DST"
[ "$SRC" = "$DST" ] || { echo "COUNT MISMATCH - aborting, no swap"; exit 1; }

echo "== Swap + analyse =="
psql "$DATASET_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
begin;
drop table public.imported_businesses;
alter table public.imported_businesses_staging rename to imported_businesses;
commit;
SQL
psql "$DATASET_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/neon-dataset-schema.sql
psql "$DATASET_DATABASE_URL" -Atc \
  "analyze public.imported_businesses;
   select count(*), count(*) filter (where quarantine_reason is null),
          pg_size_pretty(pg_total_relation_size('public.imported_businesses'))
   from public.imported_businesses"
echo "Done. Set DATASET_DATABASE_URL in Vercel, redeploy, verify search/counts."
echo "Do NOT delete the Supabase copy until Wilson confirms after verification."

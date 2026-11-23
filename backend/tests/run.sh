#!/usr/bin/env bash
# Runs the chain-index migration against a throwaway local Postgres (16+) with a minimal stand-in for Supabase's
# roles and auth schema, then the behaviour checks. Every check prints PASS or stops the run.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres backend/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=pawtom_migration_test
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f backend/tests/supabase-stub.sql
for m in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$m"; done
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f backend/tests/chain_index.test.sql
# A fresh database for the indexer checks, so their rows do not mix with the ones above.
psql -q -c "drop database $DB" -c "create database $DB"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f backend/tests/supabase-stub.sql
for m in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$m"; done
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f backend/tests/indexer_ingest.test.sql
psql -q -c "drop database $DB"

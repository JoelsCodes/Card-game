#!/usr/bin/env bash
# Applies the migration to a throwaway local Postgres (with a Supabase stub) and runs the RLS checks.
# Usage: supabase/tests/run.sh   (needs Postgres 15+ binaries; run as a user that can start postgres)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
DATA="$(mktemp -d)"
PORT=55432
"$BIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA" -l "$DATA/log" start >/dev/null
trap '"$BIN/pg_ctl" -D "$DATA" stop >/dev/null; rm -rf "$DATA"' EXIT
PSQL=(psql -h "$DATA" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -c 'create database t' >/dev/null
"${PSQL[@]}" -d t -f "$HERE/supabase_stub.sql" >/dev/null
for f in "$HERE"/../migrations/*.sql; do "${PSQL[@]}" -d t -f "$f" >/dev/null; done
"${PSQL[@]}" -d t -f "$HERE/rls_test.sql" 2>&1 >/dev/null | sed -E "s/^psql:[^ ]+ (NOTICE|ERROR): +//"

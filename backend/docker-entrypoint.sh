#!/bin/sh
# Waits for the database and applies migrations before starting the process (disable with RUN_MIGRATIONS=0).
set -e

if [ "${RUN_MIGRATIONS:-1}" = "1" ]; then
  attempt=1
  until alembic upgrade head; do
    if [ "$attempt" -ge 30 ]; then
      echo "Migrations failed after $attempt attempts" >&2
      exit 1
    fi
    echo "Database is not ready, retry $attempt/30..." >&2
    attempt=$((attempt + 1))
    sleep 2
  done
fi

exec "$@"

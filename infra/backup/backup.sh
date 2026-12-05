#!/bin/sh
# Daily PostgreSQL dump: one gzip file per run in /backups; dumps older than BACKUP_KEEP_DAYS days
# are removed. Restore: see README ("Backups").
set -eu

KEEP_DAYS="${BACKUP_KEEP_DAYS:-7}"
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"

backup() {
  stamp="$(date -u +%Y%m%d-%H%M%S)"
  target="/backups/taskwave-${stamp}.sql.gz"
  partial="/backups/.taskwave-${stamp}.sql.gz.part"
  # --clean: the dump drops and recreates objects, so it restores over an existing database
  if pg_dump -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner \
    | gzip > "$partial"; then
    mv "$partial" "$target"
    echo "$(date -u +%FT%TZ) backup written: $target"
  else
    echo "$(date -u +%FT%TZ) backup FAILED, partial file left at $partial" >&2
  fi
  # Dumps older than KEEP_DAYS days
  find /backups -maxdepth 1 -name 'taskwave-*.sql.gz' -mtime +"$((KEEP_DAYS - 1))" -print -delete
}

until pg_isready -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do
  sleep 2
done
while true; do
  backup
  sleep "$INTERVAL"
done

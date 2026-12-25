#!/usr/bin/env bash
# Consistent PostgreSQL backup from the running Savora Compose stack.
# Usage: ./scripts/backup-db.sh            (keeps the newest 14 backups in ./backups)
#        BACKUP_KEEP=30 ./scripts/backup-db.sh
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-backups}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"
mkdir -p "$BACKUP_DIR"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$BACKUP_DIR/savora-$stamp.dump"
tmp="$target.tmp"
trap 'rm -f "$tmp"' EXIT

# pg_dump (custom format) takes a consistent snapshot while the stack is running.
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' >"$tmp"
mv "$tmp" "$target"
chmod 600 "$target"

# Keep only the newest $BACKUP_KEEP snapshots (names sort chronologically).
ls -1t "$BACKUP_DIR"/savora-*.dump 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | xargs -r rm --
echo "Database backup: $target"

#!/usr/bin/env bash
# Consistent SQLite backup from the running Savora Compose stack.
# Usage: ./scripts/backup-db.sh            (keeps the newest 14 backups in ./backups)
#        BACKUP_KEEP=30 ./scripts/backup-db.sh
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-backups}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"
mkdir -p "$BACKUP_DIR"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$BACKUP_DIR/savora-$stamp.db"

# better-sqlite3's online backup API copies a consistent snapshot while the app is running.
docker compose exec -T app node -e '
const Database = require("better-sqlite3");
const db = new Database("/data/savora.db", { readonly: true });
db.backup("/tmp/savora-backup.db")
  .then(() => {
    db.close();
    console.log("backup ok");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
' >/dev/null

docker compose cp app:/tmp/savora-backup.db "$target"
docker compose exec -T app rm -f /tmp/savora-backup.db
chmod 600 "$target"

# Keep only the newest $BACKUP_KEEP snapshots (names sort chronologically).
ls -1t "$BACKUP_DIR"/savora-*.db 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | xargs -r rm --
echo "Database backup: $target"

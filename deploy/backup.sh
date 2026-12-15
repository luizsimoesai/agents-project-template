#!/usr/bin/env bash
# gzip'd pg_dump into /backups.
#   backup.sh         run forever: one dump a day, keeping the newest
#                     $BACKUP_KEEP (the backup service)
#   backup.sh once    one dump before an upgrade (scripts/prod-up.sh); fails if
#                     the dump fails. Named and kept apart from the daily ones
#   backup.sh health  healthy if a daily dump is under 26 h old, or the service
#                     started under 26 h ago and has not produced one yet
set -euo pipefail
# Dumps hold password hashes, encrypted keys and every conversation.
umask 077

DIR="${BACKUP_DIR:-/backups}"
KEEP="${BACKUP_KEEP:-14}"
STARTED=/tmp/backup-started
MAX_AGE_MIN=$((26 * 60))

# dump <prefix>: write <prefix>-<time>.sql.gz and drop the oldest of that prefix.
dump() {
  local name
  name="$DIR/$1-$(date +%F-%H%M%S).sql.gz"
  # Write to a temp file first so a failed dump never looks like a backup.
  if pg_dump --no-owner | gzip > "$name.partial"; then
    mv "$name.partial" "$name"
    echo "backup: wrote $(basename "$name")"
  else
    rm -f "$name.partial"
    echo "backup: pg_dump failed" >&2
    return 1
  fi
  { ls -1t "$DIR/$1"-*.sql.gz 2>/dev/null || true; } | tail -n +"$((KEEP + 1))" | xargs -r rm -f
}

case "${1:-}" in
  health)
    if [ -n "$(find "$DIR" -name 'backend-*.sql.gz' -mmin -"$MAX_AGE_MIN" 2>/dev/null | head -n 1)" ]; then
      exit 0
    fi
    [ -n "$(find "$STARTED" -mmin -"$MAX_AGE_MIN" 2>/dev/null)" ]
    ;;
  once)
    dump pre-upgrade
    ;;
  *)
    touch "$STARTED"
    while true; do
      dump backend || true
      sleep 86400
    done
    ;;
esac

#!/usr/bin/env bash
# Daily gzip'd pg_dump into /backups, keeping the newest $BACKUP_KEEP.
#   backup.sh         run forever (the backup service)
#   backup.sh health  healthy if a dump is under 26 h old, or the service
#                     started under 26 h ago and has not produced one yet
set -euo pipefail
# Dumps hold password hashes, encrypted keys and every conversation.
umask 077

KEEP="${BACKUP_KEEP:-14}"
STARTED=/tmp/backup-started
MAX_AGE_MIN=$((26 * 60))

if [ "${1:-}" = health ]; then
  if [ -n "$(find /backups -name 'backend-*.sql.gz' -mmin -"$MAX_AGE_MIN" 2>/dev/null | head -n 1)" ]; then
    exit 0
  fi
  [ -n "$(find "$STARTED" -mmin -"$MAX_AGE_MIN" 2>/dev/null)" ]
  exit
fi

touch "$STARTED"
while true; do
  name="/backups/backend-$(date +%F-%H%M).sql.gz"
  # Write to a temp file first so a failed dump never looks like a backup.
  if pg_dump --no-owner | gzip > "$name.partial"; then
    mv "$name.partial" "$name"
    echo "backup: wrote $(basename "$name")"
  else
    rm -f "$name.partial"
    echo "backup: pg_dump failed" >&2
  fi
  ls -1t /backups/backend-*.sql.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f
  sleep 86400
done

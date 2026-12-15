#!/usr/bin/env bash
# `make prod-up`: build, back up, then start. The API applies database
# migrations when it starts, and some cannot be undone, so an existing
# database is dumped first.
#   SKIP_BACKUP=1   start without the backup
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PROD_ENV="${PROD_ENV:-$ROOT/.env.prod}"
COMPOSE=(docker compose -f compose.prod.yml --env-file "$PROD_ENV")

scripts/prod-env.sh

# Build while the current version is still serving.
"${COMPOSE[@]}" build

if [ "${SKIP_BACKUP:-}" = 1 ]; then
  echo "Starting without a backup (SKIP_BACKUP=1)."
else
  "${COMPOSE[@]}" up -d --wait postgres
  # Expanded inside the container, which has POSTGRES_USER and POSTGRES_DB.
  # shellcheck disable=SC2016
  has_data=$("${COMPOSE[@]}" exec -T postgres sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select to_regclass('"'users'"') is not null"')
  if [ "$has_data" = t ]; then
    # Nothing may be written between the dump and the migration.
    "${COMPOSE[@]}" stop web backend
    if ! "${COMPOSE[@]}" run --rm --no-deps backup once; then
      "${COMPOSE[@]}" start backend web || true
      echo "Backup failed. Nothing was migrated; the previous version is running again." >&2
      echo "Check the free space in ./backups and the log above, then retry." >&2
      exit 1
    fi
  fi
fi

"${COMPOSE[@]}" up -d

#!/usr/bin/env bash
# Start the dev Postgres (backend/docker-compose.yml) and wait until healthy.
set -euo pipefail
cd "$(dirname "$0")/../backend"

docker compose up -d postgres >/dev/null
for _ in $(seq 1 60); do
  if [ "$(docker compose ps postgres --format '{{.Health}}' 2>/dev/null)" = healthy ]; then
    echo "  ✓ Postgres is healthy on 127.0.0.1:${POSTGRES_PORT:-5432}"
    exit 0
  fi
  sleep 1
done
echo "Postgres did not become healthy in 60s. Check: cd backend && docker compose logs postgres" >&2
exit 1

#!/usr/bin/env bash
# Container entrypoint.
#   serve         generate the Aegra config, migrate, start the API (default)
#   create-admin  create the first admin: create-admin --email … --name …
#   anything else is executed as given (e.g. bash)
set -euo pipefail

cd /app

case "${1:-serve}" in
  serve)
    python -m src.cli.aegra_config
    alembic upgrade head
    exec aegra serve --config /tmp/aegra.generated.json --host 0.0.0.0 --port "${PORT:-2026}"
    ;;
  create-admin)
    shift
    exec python -m src.cli.create_admin "$@"
    ;;
  *)
    exec "$@"
    ;;
esac

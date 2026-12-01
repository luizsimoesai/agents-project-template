#!/usr/bin/env bash
# Used by `make dev`: once the API answers and no account exists yet, point
# the person at the setup wizard and open it (never in CI).
# Usage: scripts/open-setup.sh <api-url> <web-url>
set -uo pipefail
api="$1"
web="$2"

body=""
for _ in $(seq 1 120); do
  body="$(curl -fsS "$api/api/v1/setup/status" 2>/dev/null)" && break
  body=""
  sleep 1
done
[ -n "$body" ] || exit 0
case "$body" in
  *'"needs_admin":true'*) ;;
  *) exit 0 ;;
esac

# Give Vite a moment so the browser does not land on a connection error.
for _ in $(seq 1 30); do
  curl -fsS -o /dev/null "$web" 2>/dev/null && break
  sleep 1
done

echo "No account yet. Opening $web/setup"
[ "${CI:-}" = true ] && exit 0
if command -v open >/dev/null 2>&1; then
  open "$web/setup"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$web/setup" >/dev/null 2>&1 || true
fi
exit 0

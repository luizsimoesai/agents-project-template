#!/usr/bin/env bash
# Smoke test of the production stack, shared by CI (prod-image job) and
# local runs. Uses $PROD_ENV (default .env.prod), creating it with
# DOMAIN=localhost if missing. It creates an admin with a published password,
# so it refuses any DOMAIN other than localhost. Leaves the stack running; `make prod-down`
# (add -v to the compose command to drop data) stops it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PROD_ENV="${PROD_ENV:-$ROOT/.env.prod}"
COMPOSE=(docker compose -f compose.prod.yml --env-file "$PROD_ENV")
EMAIL=smoke-admin@example.com
PASSWORD=smoke-test-password-123
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

if [ ! -f "$PROD_ENV" ]; then
  step "Create $(basename "$PROD_ENV")"
  scripts/prod-env.sh || true
  sed -i.bak 's/^DOMAIN=.*/DOMAIN=localhost/' "$PROD_ENV" && rm -f "$PROD_ENV.bak"
fi
scripts/prod-env.sh
if ! grep -qE '^[[:space:]]*DOMAIN=localhost[[:space:]]*$' "$PROD_ENV"; then
  echo "This smoke test only runs against DOMAIN=localhost: it creates an admin" >&2
  echo "with a known password. Use a scratch file: PROD_ENV=/tmp/smoke.env $0" >&2
  exit 1
fi

step "Build and start (waits for every healthcheck)"
scripts/prod-up.sh
"${COMPOSE[@]}" up -d --wait

step "Project migrations ran in the image"
tables=$("${COMPOSE[@]}" exec -T postgres psql -U backend -d backend -tAc \
  "select to_regclass('users') is not null and to_regclass('llm_models') is not null")
[ "$tables" = t ] || fail "users/llm_models missing"
echo "ok"

step "Only web publishes ports"
"${COMPOSE[@]}" ps --format json | python3 -c '
import json, sys
text = sys.stdin.read().strip()
rows = json.loads(text) if text.startswith("[") else [json.loads(l) for l in text.splitlines() if l]
published = sorted({r["Service"] for r in rows for p in (r.get("Publishers") or []) if p.get("PublishedPort")})
print(published)
sys.exit(0 if published == ["web"] else 1)
' || fail "unexpected published ports"

step "Create the first admin"
ADMIN_EMAIL=$EMAIL ADMIN_PASSWORD=$PASSWORD ADMIN_NAME="Smoke Admin" \
  "${COMPOSE[@]}" run --rm -e ADMIN_EMAIL -e ADMIN_PASSWORD -e ADMIN_NAME backend create-admin

step "Login and refresh over HTTPS"
code=$(curl -sk -c "$JAR" -o /dev/null -w '%{http_code}' -X POST https://localhost/api/v1/auth/login \
  -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")
[ "$code" = 200 ] || fail "login returned $code"
grep -q refresh_token "$JAR" || fail "no refresh cookie"
code=$(curl -sk -b "$JAR" -c "$JAR" -o /dev/null -w '%{http_code}' -X POST https://localhost/api/v1/auth/refresh)
[ "$code" = 200 ] || fail "refresh returned $code"
echo "ok"

step "LangGraph API refuses requests without a token"
code=$(curl -sk -o /dev/null -w '%{http_code}' -X POST https://localhost/langgraph/threads \
  -H 'content-type: application/json' -d '{}')
[ "$code" = 401 ] || fail "POST /threads without a token returned $code"
echo "ok"

step "Running prod-up again backs up the database first"
before=$(find backups -name 'pre-upgrade-*.sql.gz' 2>/dev/null | wc -l)
scripts/prod-up.sh
"${COMPOSE[@]}" up -d --wait
after=$(find backups -name 'pre-upgrade-*.sql.gz' | wc -l)
[ "$after" -gt "$before" ] || fail "no pre-upgrade backup was written"
echo "ok"

# Last: it uses up this machine's sign-in quota for a minute.
step "Sign-in is rate limited through Caddy (429)"
for _ in 1 2 3 4 5 6; do
  code=$(curl -sk -o /dev/null -w '%{http_code}' -X POST https://localhost/api/v1/auth/login \
    -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"wrong-password-123\"}")
done
[ "$code" = 429 ] || fail "6th sign-in in a minute returned $code"
echo "ok"

step "Production guard: COOKIE_SECURE=false refuses to start"
if out=$("${COMPOSE[@]}" run --rm --no-deps -e COOKIE_SECURE=false backend serve 2>&1); then
  fail "backend started with COOKIE_SECURE=false"
fi
grep -q "COOKIE_SECURE must be true" <<<"$out" || fail "guard message missing"
echo "ok"

printf '\nProduction smoke test passed.\n'

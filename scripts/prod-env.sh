#!/usr/bin/env bash
# Prepare .env.prod for `make prod-up`. Never overwrites a value.
#   - missing: create it from .env.prod.example with generated secrets, then
#     stop so DOMAIN can be filled in
#   - present: check the required keys are set (names only, never values)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${PROD_ENV:-$ROOT/.env.prod}"
EXAMPLE="${PROD_ENV_EXAMPLE:-$ROOT/.env.prod.example}"
REQUIRED=(DOMAIN JWT_SECRET_KEY POSTGRES_PASSWORD SECRETS_ENCRYPTION_KEY)

if [ ! -f "$ENV_FILE" ]; then
  python3 "$ROOT/backend/src/cli/env_setup.py" \
    --env "$ENV_FILE" --example "$EXAMPLE" --profile prod
  chmod 600 "$ENV_FILE"
  echo
  echo "Created $ENV_FILE."
  echo "Back up this file somewhere safe: SECRETS_ENCRYPTION_KEY decrypts the"
  echo "provider keys saved in the database and cannot be recovered."
  echo
  echo "Fill DOMAIN in $(basename "$ENV_FILE"), then run make prod-up again."
  exit 1
fi

value_of() {
  grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- \
    | sed -e 's/[[:space:]]*#.*$//' -e 's/^["'\'']//' -e 's/["'\'']$//' -e 's/[[:space:]]*$//'
}

missing=()
for key in "${REQUIRED[@]}"; do
  [ -n "$(value_of "$key")" ] || missing+=("$key")
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "Set these in $(basename "$ENV_FILE"): ${missing[*]}"
  exit 1
fi

#!/usr/bin/env bash
# Isolated E2E stack. Never reads backend/.env and never touches the dev DB.
#   scripts/e2e-up.sh db       recreate the empty E2E Postgres (127.0.0.1:55432)
#   scripts/e2e-up.sh backend  migrate it and run Aegra on 127.0.0.1:2126
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/compose.e2e.yml" -p agents-e2e)

case "${1:-}" in
  db)
    "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
    "${COMPOSE[@]}" up -d --wait
    ;;
  backend)
    # Provider keys from the caller's shell must not leak into the test server.
    while IFS= read -r var; do unset "$var"; done < <(compgen -e | grep -E '_API_KEY$' || true)
    unset DATABASE_URL MODEL MODEL_BASE_URL OLLAMA_BASE_URL

    # Recreated each run; gitignored. Holds the generated .env and aegra.json.
    E2E_TMP="$ROOT/.e2e"
    rm -rf "$E2E_TMP"
    mkdir -p "$E2E_TMP"
    ENV_FILE="$E2E_TMP/.env"
    cd "$ROOT/backend"
    uv run python -m src.cli.env_setup --env "$ENV_FILE" --example .env.example --profile dev >/dev/null
    set_env() {
      grep -v -E "^[[:space:]]*$1=" "$ENV_FILE" > "$ENV_FILE.tmp" || true
      mv "$ENV_FILE.tmp" "$ENV_FILE"
      echo "$1=$2" >> "$ENV_FILE"
    }
    set_env ENV_MODE TEST
    set_env FAKE_LLM_ENABLED true
    set_env POSTGRES_HOST 127.0.0.1
    set_env POSTGRES_PORT 55432
    set_env POSTGRES_USER backend
    set_env POSTGRES_PASSWORD e2e-only-password
    set_env POSTGRES_DB backend
    set_env HOST 127.0.0.1
    set_env PORT 2126
    set_env COOKIE_SECURE false
    set_env RATE_LIMIT_ENABLED false
    set_env MODEL ""
    for key in ANTHROPIC_API_KEY OPENAI_API_KEY OPENROUTER_API_KEY; do set_env "$key" ""; done

    uv run python -m src.cli.aegra_config --out "$E2E_TMP/aegra.json" --origins "http://127.0.0.1:3100"
    APP_ENV_FILE="$ENV_FILE" uv run alembic upgrade head
    # aegra serve loads the .env next to the config: run it from the temp dir.
    cd "$E2E_TMP"
    APP_ENV_FILE="$ENV_FILE" exec uv run --project "$ROOT/backend" \
      aegra serve --config "$E2E_TMP/aegra.json" --host 127.0.0.1 --port 2126
    ;;
  *)
    echo "Usage: $0 db|backend" >&2
    exit 2
    ;;
esac

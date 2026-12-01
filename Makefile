# Single entry point for every project command. Run `make` to list them.
# Compatible with GNU Make 3.81 (the version macOS ships).

SHELL := /bin/bash
.DEFAULT_GOAL := help

BACK := cd backend &&
FRONT := cd frontend &&

# Overridable for tests; read only with grep, never printed.
BACKEND_ENV ?= backend/.env

API_URL ?= http://localhost:2026
WEB_URL ?= http://localhost:3000

# Production stack (compose.prod.yml). PROD_ENV is overridable for a trial run.
PROD_ENV ?= .env.prod
export PROD_ENV
PROD := docker compose -f compose.prod.yml --env-file $(PROD_ENV)

.PHONY: help setup dev dev-back dev-front dev-open db-up db-down migrate migration \
	test lint format check e2e screenshots build reset-db create-admin clean \
	prod-up prod-down prod-logs prod-create-admin

help: ## Show this list of commands
	@printf "Usage: make \033[36m<target>\033[0m\n\n"
	@grep -E '^[a-zA-Z0-9_-]+:.*## ' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*## "} {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

# ---------------------------------------------------------------------------
# First run and day-to-day development
# ---------------------------------------------------------------------------

setup: ## Install everything, generate secrets, start Postgres and migrate (no prompts)
	@scripts/require.sh docker uv node npm
	@echo "→ Backend dependencies"
	@$(BACK) uv sync
	@echo "→ Frontend dependencies"
	@$(FRONT) npm install --no-fund --no-audit
	@echo "→ backend/.env"
	@$(BACK) uv run python -m src.cli.env_setup
	@echo "→ frontend/.env.local"
	@if [ -f frontend/.env.local ]; then echo "  ✓ already exists"; \
	else cp frontend/.env.example frontend/.env.local && echo "  ✓ created from .env.example"; fi
	@echo "→ Database"
	@$(MAKE) --no-print-directory db-up migrate
	@printf "\n\033[33m⚠  Back up SECRETS_ENCRYPTION_KEY from backend/.env somewhere safe (a password manager).\033[0m\n"
	@printf "\033[33m   If it is lost, every provider key stored in the database must be re-entered.\033[0m\n\n"
	@printf "Next: \033[36mmake dev\033[0m\n"

dev: ## Start backend (:2026) and frontend (:3000) together; opens /setup on first run
	@scripts/require.sh docker uv npm
	@$(MAKE) --no-print-directory db-up migrate
	@trap 'kill 0' INT TERM; \
		$(MAKE) --no-print-directory -j3 dev-back dev-front dev-open

dev-back: ## Start only the backend (Aegra on 127.0.0.1:2026)
	@set -o pipefail; $(BACK) uv run aegra dev 2>&1 | awk '{ print "\033[35m[back]\033[0m  " $$0; fflush() }'

dev-front: ## Start only the frontend (Vite on :3000)
	@set -o pipefail; $(FRONT) npm run dev 2>&1 | awk '{ print "\033[34m[front]\033[0m " $$0; fflush() }'

dev-open: ## Open /setup in the browser once the API is up and no account exists
	@scripts/open-setup.sh $(API_URL) $(WEB_URL)

db-up: ## Start Postgres only (127.0.0.1:5432)
	@scripts/require.sh docker
	@scripts/wait-for-postgres.sh

db-down: ## Stop Postgres (data is kept)
	@$(BACK) docker compose stop postgres

migrate: ## Apply this project's migrations (Aegra applies its own on server start)
	@$(BACK) out=$$(uv run alembic upgrade head 2>&1) || { \
		echo "$$out"; \
		if echo "$$out" | grep -q "password authentication failed"; then \
			echo ""; \
			echo "The database volume was created with a different password. Run \`make reset-db\`"; \
			echo "(deletes local data) or restore the old POSTGRES_PASSWORD in backend/.env."; \
		fi; \
		exit 1; }; \
		echo "  ✓ Migrations applied"

migration: ## Create a migration: make migration name="add foo table"
	@if [ -z "$(name)" ]; then echo 'Usage: make migration name="short description"'; exit 1; fi
	@heads=$$($(BACK) uv run alembic heads 2>/dev/null | grep -c .); \
		if [ "$$heads" -gt 1 ]; then \
			echo "This project's migration chain has $$heads heads. Merge them first (alembic merge heads)."; \
			exit 1; fi
	@$(BACK) uv run alembic revision --autogenerate -m "$(name)"

# ---------------------------------------------------------------------------
# Quality
# ---------------------------------------------------------------------------

test: ## Run backend tests with coverage and frontend unit tests
	@$(BACK) uv run pytest --cov=src -q
	@$(FRONT) npm run test:run

lint: ## Lint and type-check backend (ruff, mypy) and frontend (tsc)
	@$(BACK) uv run ruff check
	@$(BACK) uv run ruff format --check
	@$(BACK) uv run mypy .
	@$(FRONT) npx tsc -b

format: ## Format the backend (ruff format + ruff check --fix)
	@$(BACK) uv run ruff format
	@$(BACK) uv run ruff check --fix

check: lint test ## Local CI: lint + test (what CI runs)

e2e: ## Browser tests in an isolated stack (own Postgres :55432, API :2126, web :3100)
	@scripts/require.sh docker uv node npm
	@$(FRONT) npx playwright install chromium
	@scripts/e2e-up.sh db
	@$(FRONT) npx playwright test

screenshots: ## Regenerate README screenshots (isolated E2E stack + a local Ollama chat model)
	@scripts/require.sh docker uv node npm
	@$(FRONT) npx playwright install chromium
	@scripts/e2e-up.sh db
	@$(FRONT) SCREENSHOTS=1 npx playwright test screenshots.spec.ts

build: ## Build the frontend into frontend/dist
	@$(FRONT) npm run build

# ---------------------------------------------------------------------------
# Data and accounts
# ---------------------------------------------------------------------------

reset-db: ## Delete ALL local data and recreate the database (asks for "yes", or FORCE=1)
	@mode=$$(grep -E '^[[:space:]]*ENV_MODE=' "$(BACKEND_ENV)" 2>/dev/null | tail -n 1 \
		| cut -d= -f2 | cut -d'#' -f1 | tr -d ' "' | tr '[:lower:]' '[:upper:]'); \
		if [ "$$mode" = PRODUCTION ] || [ "$$(echo "$${ENV_MODE:-}" | tr '[:lower:]' '[:upper:]')" = PRODUCTION ]; then \
			echo "Refusing to reset: ENV_MODE=PRODUCTION."; exit 1; fi
	@echo "This deletes ALL local data, including Aegra's threads, runs, assistants and checkpoints."
	@if [ "$(FORCE)" != 1 ]; then \
		printf 'Type "yes" to continue: '; read -r answer; \
		if [ "$$answer" != yes ]; then echo "Aborted."; exit 1; fi; fi
	@$(BACK) docker compose down -v
	@$(MAKE) --no-print-directory db-up migrate

create-admin: export ADMIN_EMAIL := $(or $(email),$(ADMIN_EMAIL))
create-admin: export ADMIN_PASSWORD := $(or $(password),$(ADMIN_PASSWORD))
create-admin: export ADMIN_NAME := $(or $(name),$(ADMIN_NAME))
create-admin: ## Create the first admin without a browser: make create-admin email=… password=…
	@$(BACK) uv run python -m src.cli.create_admin

# ---------------------------------------------------------------------------
# Production (Docker + Caddy with automatic HTTPS)
# ---------------------------------------------------------------------------

prod-up: ## Production: build and start (first run creates .env.prod and stops)
	@scripts/require.sh docker python3
	@scripts/prod-env.sh && $(PROD) up -d --build

prod-down: ## Production: stop the stack (data and backups are kept)
	@$(PROD) down

prod-logs: ## Production: follow the logs
	@$(PROD) logs -f --tail=200

prod-create-admin: export ADMIN_EMAIL := $(or $(email),$(ADMIN_EMAIL))
prod-create-admin: export ADMIN_PASSWORD := $(or $(password),$(ADMIN_PASSWORD))
prod-create-admin: export ADMIN_NAME := $(or $(name),$(ADMIN_NAME))
prod-create-admin: ## Production: create the first admin: make prod-create-admin email=… password=…
	@$(PROD) run --rm -e ADMIN_EMAIL -e ADMIN_PASSWORD -e ADMIN_NAME backend create-admin

clean: ## Remove caches and build artifacts
	@rm -rf backend/htmlcov backend/.coverage backend/.pytest_cache backend/.ruff_cache \
		backend/.mypy_cache frontend/dist frontend/tsconfig.tsbuildinfo frontend/tsconfig.*.tsbuildinfo
	@echo "  ✓ Clean"

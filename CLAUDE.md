# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Full-stack LangGraph agent template: FastAPI + [Aegra](https://github.com/aegra/aegra) backend serving both custom REST endpoints and the LangGraph API, with a Vite + React Router SPA frontend. The backend runs on port **2026**; the frontend on port **3000**.

## Commands

Everything runs through the root `Makefile` (`make` lists the targets). Run from the repository root.

```bash
make setup        # deps, backend/.env secrets, frontend/.env.local, Postgres, migrations (idempotent, no prompts)
make dev          # backend :2026 + frontend :3000; opens /setup when no account exists
make dev-back     # backend only (uv run aegra dev — auto-loads backend/.env)
make dev-front    # frontend only
make check        # lint + test (what CI runs)
make lint         # ruff check, ruff format --check, mypy, tsc -b
make format       # ruff format + ruff check --fix
make test         # pytest --cov + vitest run
make e2e          # Playwright in an isolated stack (Postgres :55432, API :2126, web :3100, fake LLM)
make screenshots  # README screenshots via e2e/screenshots.spec.ts (same isolated stack + local Ollama; skipped by make e2e)
make migrate      # this project's alembic chain (Aegra runs its own on server start)
make migration name="add foo"   # refuses when alembic has more than one head
make reset-db     # deletes ALL local data incl. Aegra tables; asks for "yes" (FORCE=1 skips); refuses in PRODUCTION
make create-admin email=… password=… name=…
make prod-up | prod-down | prod-logs | prod-create-admin   # compose.prod.yml (see README)
```

Single backend test file: `cd backend && uv run pytest tests/test_auth_service.py -s -x -vv`. Tests marked `db` need `TEST_DATABASE_URL` (a throwaway Postgres) and are skipped otherwise. `npm run dev` / `npm run test:run` still work inside `frontend/`, but docs only show `make` targets. `taskipy` and `task bootstrap` were removed.

## Architecture

### Request Flow

All traffic flows through a single Aegra server on port 2026:
- `/api/v1/*` → custom FastAPI routes (auth, user CRUD, model catalog)
- `/threads`, `/runs`, `/assistants` → Aegra's LangGraph API (proxied directly)

The frontend's `apiClient` (`frontend/src/lib/api/client.ts`) sends every request with `credentials: "include"` to `VITE_API_URL` (default: `http://localhost:2026`). Route protection is client-side: `RequireAuth` and `RequireGuest` (`frontend/src/components/auth/RouteGuards.tsx`) gate on the in-memory access token.

### Auth Architecture

JWT-based dual-layer auth:
1. **FastAPI layer** (`src/core/security.py`): `get_current_user` dependency validates Bearer tokens for `/api/v1/*` routes. `get_current_admin` extends it with an `is_admin` check.
2. **Aegra/LangGraph layer** (`src/auth/jwt.py`): `@auth.authenticate` validates the same tokens AND re-checks the user exists and `is_active` against the DB on every call. Admins receive `permissions: ["admin", "authenticated"]`.

**Token storage**
- **Access token**: returned in the `/auth/login` response body and held only in memory, in Zustand (`src/lib/store/auth.ts`). It is never written to a cookie or to browser storage.
- **Refresh token**: set by the server as an `HttpOnly; Secure; SameSite=Lax` cookie scoped to `Path=/api/v1/auth`. JS never reads it. The browser includes it automatically on `/auth/refresh` and `/auth/logout` because every fetch sends `credentials: "include"`.
- **Session restore**: on load, `AuthProvider` calls `/auth/refresh` once and renders a loading state until it settles, so no route or guard runs before the session is known. If the backend does not answer within 8 seconds, the routes open as signed out; a late success still restores the session. The fetch is never aborted, because losing a rotated cookie would trigger replay detection.

**Refresh-token rotation with replay detection**: every refresh JWT carries a `jti` claim that must match `users.refresh_jti`. On each `/auth/refresh` the server rotates `refresh_jti`; presenting a stale `jti` (replay / theft) is rejected AND the stored `jti` is cleared, forcing even the legitimate session to re-login.

**Refresh single-flight**: `tryRefresh()` in `client.ts` dedupes concurrent 401s via a module-level promise. `apiClient` also short-circuits — if the store token already differs from the one we sent, it retries with the new token without calling `/refresh` at all.

**Tokens** are signed and checked with PyJWT (HS256). Aegra's handler lives in a file also called `jwt.py`; `import jwt` there is the library.

**Rate limiting** (`src/core/rate_limit.py` via [slowapi](https://github.com/laurents/slowapi)): `/auth/login` 5/min, `/auth/register` 3/min, `/auth/refresh` 10/min, keyed by IP. Behind Caddy, `compose.prod.yml` sets `FORWARDED_ALLOW_IPS=*` so uvicorn takes the client IP from `X-Forwarded-For`. In-memory backend — for multi-instance deployments configure a Redis storage URI. Disabled in tests via `RATE_LIMIT_ENABLED=false` (set in `conftest.py`), except `tests/test_rate_limit.py`, which checks the 429s through the whole app.

**First account becomes admin**: `UserService.register(data, *, as_admin=False)` is the only creation path. Under `pg_advisory_xact_lock(FIRST_ADMIN_LOCK_ID)` (`src/core/locks.py`) it counts users; the first one is admin, later sign-ups are regular users. `POST /api/v1/users` (admin only) and `make create-admin` go through the same method. Admins change roles with `PATCH /users/{id}/role` (requires `current_password`); `_assert_not_last_admin` keeps at least one admin (also on deactivate/delete). SQL promotion is the recovery path (README → Recovery).

**Passwords** are at least 12 characters, at registration and at login.

**Password confirmation**: saving/deleting a provider key and changing a role require `current_password` (`PasswordVerifier` in `src/api/deps.py`, 403 `Password confirmation failed`). The frontend asks with `ConfirmPasswordDialog`.

**422 responses** never echo the submitted body: `main.py` replaces FastAPI's validation handler so `input` (an API key or password) is dropped.

### Onboarding (`/setup`)

- `app_settings` is a singleton row: `onboarding_status` (`pending` → `in_progress` → `done` | `skipped`) and `onboarding_step` (`account`, `providers`, `models`, `assistant`, `summary`). `src/services/setup_service.py` allows only valid transitions (409 otherwise).
- `GET /api/v1/setup/status` is public and returns only `needs_admin`, `onboarding_status`, `onboarding_step`, `has_models` (schema has `extra=forbid`). `progress`, `catalog` and `models` are admin-only.
- On startup outside production the API prints a banner while no user exists (`warn_if_unclaimed` in `src/api/routes/setup.py`).
- `src/cli/create_admin.py` is the no-browser path; `src/cli/env_setup.py` (stdlib only, must not import `Settings`) fills missing secrets for `make setup` and `scripts/prod-env.sh`.

### Provider credentials

- `src/services/credential_service.py`: an environment variable (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `OLLAMA_BASE_URL`) wins over the DB and makes the provider read-only in the UI. DB keys are encrypted with AES-256-GCM (`src/core/crypto.py`, key version byte + nonce, provider name as AAD) using `SECRETS_ENCRYPTION_KEY`. Only masked values (`sk-…a1b2`) leave the server; logs carry names and user ids, never values.
- Each saved credential has a `revision`; `src/agent/model.py` caches built models keyed by `(provider, model, base_url, source, revision, key fingerprint)`, so a changed key takes effect on the next call, also after delete + re-add (which restarts the revision).
- "Test connection" (`src/services/provider_check.py`) runs server-side with fixed error strings.
- `seeds/model_retirements.yaml` lists shutdowns announced by the providers; `ModelRead.retirement` (computed, `src/services/model_retirement.py`) makes Admin → Models warn about saved ones, and `GET /api/v1/models/retiring-usage` (admin) counts the assistants using them, never naming them. Nothing is changed automatically. After the date, `explain_shutdown` (`src/agent/model.py`) turns the provider's 403/404/410 into `ModelShutDownError`; the call is still made, in case the shutdown was postponed. `run-errors.ts` names the model and suggests one from the active catalogue (`findCatalogueReplacement`: the provider's suggestion, else the newest of the same provider and line), or the provider's suggestion when there is none.
- `src/core/url_guard.py` rejects model/provider URLs that resolve to private, loopback, link-local or otherwise non-global addresses when `ENV_MODE=PRODUCTION` (unless `ALLOW_PRIVATE_MODEL_URLS=true`).
- The `fake` provider (`src/agent/fake_model.py`, reply `Hello from the fake model.`; trigger phrases at the top of the file give reasoning blocks, tool calls, a plan, a delegated task, an email to approve, a slow reply or an error) exists only with `ENV_MODE=TEST` + `FAKE_LLM_ENABLED=true`, for E2E.

### Production guards

`Settings._production_guards` refuses to boot with `ENV_MODE=PRODUCTION` unless `COOKIE_SECURE=true`, `SECRETS_ENCRYPTION_KEY` is 32 base64 bytes, `AUTH_TYPE` is not `noop`, `DEBUG=false` and `FAKE_LLM_ENABLED=false`.

### Agent / LangGraph Architecture

Three graphs are registered in `aegra.json`:
- **`basic_agent`** (`src/agent/basic_agent/graph.py`): plain `create_agent` ReAct loop with the tools in `src/agent/basic_agent/tools.py`.
- **`deep_agent`** (`src/agent/deep_agent/graph.py`): `create_deep_agent` with planning + sub-agent tools (`src/agent/deep_agent/tools.py`). DeepAgents 0.7 has no planning by default, so `TodoListMiddleware` is passed explicitly. Subagents do not inherit our middleware: each one must list `SelectedModelSummarization` and `configurable_model`, or it calls the static `DEFAULT_MODEL`. `SelectedModelSummarization` (`src/agent/summarization.py`) replaces DeepAgents' summarization by name: the selected model writes the summary, at 85% of its own window (`context_window` in the catalogue > LangChain's profile > `DEFAULT_CONTEXT_WINDOW` = 32,768). Tests: `tests/test_deep_agent_{delegation,summary}.py`, `frontend/e2e/deep-agent-model.spec.ts`. `tests/test_agent_graphs.py` pins the tools each graph exposes.
- **`approval_agent`** (`src/agent/approval_agent/graph.py`): `create_agent` with `HumanInTheLoopMiddleware`; `send_email` (simulated) waits for Approve or Reject. The demonstration of human approval; keep it separate from the other two.

Shared runtime model selection (`src/agent/model.py`):
- **`Context`** dataclass — injected at runtime; holds `model` (e.g. `"anthropic:claude-sonnet-5-5"` or `"ollama/llama3:8b"`). `model_base_url` is still accepted but ignored: it is client input, and honouring it would send the stored key to any URL a user picks. The default model comes from `MODEL`. Assistants store their model in `context.model` — Aegra rejects `config.configurable` and `context` sent together.
- **`DEFAULT_MODEL`** — the static `model=` of every graph; must equal the `is_default` entry of `seeds/models.yaml` (tested).
- **`resolve_model_config(ctx)`** — returns a `ModelConfig` (provider, model, api_key, base_url, source, revision, context_window): the credential from `CredentialService`, and the base URL with precedence catalogue > credential > `MODEL_BASE_URL`. A model that is not active in the catalogue (and is not `MODEL`) raises `ModelNotAvailableError`. The chat shows these errors readably (`frontend/src/lib/run-errors.ts`; Aegra streams only `<Type>: execution failed`).
- **`configurable_model`** — `@wrap_model_call` middleware (async only). It resolves the config, builds (or fetches from the cache) the `BaseChatModel`, and `request.override(model=...)` swaps it in. Every graph lists `configurable_model` in its middleware, so the static `model=` argument is effectively a placeholder — the middleware is the source of truth.
- **`_split_provider`** — parses both `provider/model` and `provider:model` (first separator wins; `ollama/llama3:8b` keeps `:8b` as part of the model name).
- **`_load(cfg)`** — `init_chat_model(...)` results in an LRU of 32 keyed by the full `ModelConfig` (see Provider credentials). For Ollama it sends `num_ctx` (the catalogue's `context_window`, or `DEFAULT_CONTEXT_WINDOW`) and records the same window in the model's `profile`, which the summary reads; `clear_model_cache()` empties it.

Tool docstrings ARE the prompt the LLM sees — keep them descriptive (inputs, outputs, error formats).

### Thread / Assistant Quirk

Aegra overwrites the `assistant_id` field in thread metadata after each run (tracks last-used). To pin a thread to its original assistant the frontend stores `thread_assistant_id` in metadata instead — see `frontend/src/lib/api/threads.ts` and `frontend/src/lib/hooks/useThreads.ts`.

Aegra authorization (`src/auth/jwt.py`) scopes every thread/assistant operation to `metadata.owner == ctx.user.identity`. Filter handlers are installed for `read`, `update`, `delete`, `search`, and `create_run` on both resources. Without these, any authenticated user could list everyone's threads. `frontend/e2e/isolation.spec.ts` attacks one user's data from another account on the real server: run it after every Aegra upgrade. `aegra.json` keeps `disable_webhooks` (a webhook makes the server call a user-chosen URL) and `disable_mcp` (on by default from Aegra 0.14) set.

### Production layout

`compose.prod.yml` (root): `postgres`, `backend` (image from `backend/Dockerfile`; `docker-entrypoint.sh serve` writes `/tmp/aegra.generated.json` via `src/cli/aegra_config.py` with CORS from `PUBLIC_URL` + `CORS_ORIGINS`, runs `alembic upgrade head`, then `aegra serve`), `web` (Caddy built from `deploy/web.Dockerfile`; serves the SPA and proxies `/api/v1/*` and `/health`, and `/langgraph/*` with the prefix stripped and SSE unbuffered), and `backup` (daily `pg_dump` into `./backups`). `make prod-up` runs `scripts/prod-up.sh`: build, stop `web` and `backend`, `backup.sh once` (`backups/pre-upgrade-*.sql.gz`), start; a failed dump restarts the old version. Only `web` publishes ports. The production frontend is built with `VITE_API_URL=` (same origin) and `VITE_LANGGRAPH_URL=/langgraph`. Secrets live in `.env.prod` (gitignored, created by `scripts/prod-env.sh`); `.dockerignore` files keep every `.env*` out of build contexts. `scripts/ci-prod-smoke.sh` checks the whole stack.

### Frontend Structure

- **Routes**: the tree lives in `src/router.tsx` (React Router data mode); pages and layouts live in `src/routes/`. `RootLayout` wraps everything in `SetupGate`; `/setup` sits outside the auth guards. `AuthLayout` wraps login/signup, `PickerLayout` the assistant selection screen, `ChatLayout` the chat interface, profile and admin. See `frontend/CLAUDE.md` for the gate rules.
- **State**: Zustand for auth (`src/lib/store/auth.ts`), TanStack Query for server state (assistants, threads, users, models).
- **API layer**: `src/lib/api/` modules wrap `apiClient` from `src/lib/api/client.ts`. `apiClient` automatically attaches the Bearer token, sends `credentials: "include"`, and handles 401 → refresh → retry. On refresh failure it throws `ApiAuthError` and navigates to `/login`.
- **Logout**: `src/lib/api/auth.ts` `logout()` calls `POST /auth/logout` (invalidates `refresh_jti` + clears the cookie) then `clearAuth()`.
- **Base URLs**: `API_URL` (`VITE_API_URL`) for `/api/v1/*`; `LANGGRAPH_URL` (`VITE_LANGGRAPH_URL`, defaults to `API_URL`) for threads, assistants and streaming — `apiClient(path, { base: "langgraph" })`. Both accept a path, resolved against the page origin.
- **Errors**: `throwOnError` (`src/lib/api/errors.ts`) reads FastAPI's `{detail}` (string or 422 list) and Aegra's `{error, message}`.
- **Chat**: assistant-ui on the LangGraph SDK. `useChatRuntime` and `conversation.ts` (`src/components/chat/`) are the only code that talks to Aegra; see `frontend/CLAUDE.md`.
- **UI**: shadcn/ui components (Base UI primitives) + Tailwind CSS v4.

### Database

PostgreSQL via SQLAlchemy async (asyncpg driver). Alembic migrations in `backend/migrations/versions/`. Current chain: `95ddd19a5855` → `b3e9f1a2c4d5` → `3189b185e75b` → `c4f7d2a8e1b3` → `d1a7c3e9f2b4` → `e5b2f8a1c6d3` → `f6c3a9b7d2e5`. The `settings.db_url` computed field builds the asyncpg connection string from individual env vars or falls back to `DATABASE_URL`.

**Two independent migration chains share the database.** Aegra (≥0.9.20) runs its *own* bundled migrations on server startup, tracked in the default `alembic_version` table, creating the LangGraph tables (threads, runs, assistants, checkpoints, …). This project's migrations are a *separate* chain — run via `make migrate` (also part of `make setup`, `make dev` and the production entrypoint), tracked in a dedicated `alembic_version_app` table (set via `version_table` in `migrations/env.py`), creating only `users`, `llm_models`, `provider_credentials` and `app_settings`. The separate version table is required: sharing the default makes whichever chain runs second abort with `Can't locate revision`. `include_object` in `env.py` keeps the project chain from touching Aegra-owned tables. Consequence: `aegra dev` alone does **not** create the project tables — `make dev` runs `make migrate` first. (Before Aegra 0.9.20, the buggy `find_alembic_ini` made Aegra run the *project's* alembic.ini at startup, which masked this; a now-removed `_ensure_aegra_tables()` workaround in `env.py` create_all'd the Aegra tables.)

When adding a migration, set `down_revision` to the current `alembic heads` output — otherwise you create a parallel branch in this project's chain and `make migrate` fails with `MultipleHeads` (`make migration` refuses to create one). UUID primary keys default to `gen_random_uuid()` (Postgres 13+ core) — no `uuid-ossp` extension required.

## Key Configuration Files

- `backend/aegra.json` — registers the FastAPI app, LangGraph graphs, CORS, and the JWT auth handler. CORS allows `http://localhost:3000` with `allow_credentials: true` (required for the HttpOnly cookie flow). The image and the E2E stack generate a copy with absolute paths and CORS from the environment (`src/cli/aegra_config.py`); Aegra does not expand env vars in its config.
- `backend/.env` — created by `make setup` from `.env.example`. **Required** (`Settings()` refuses to boot without these): `JWT_SECRET_KEY` (≥32 chars), `POSTGRES_PASSWORD`; `SECRETS_ENCRYPTION_KEY` is required to save provider keys and in production. Provider keys are optional (entered in the browser). `COOKIE_SECURE=false` for HTTP dev.
- `frontend/.env.example` — copied to `.env.local` by `make setup`; `VITE_API_URL` (default `http://localhost:2026`), optional `VITE_LANGGRAPH_URL`.
- `.env.prod.example` — template for `.env.prod` (production compose).
- `backend/pyproject.toml` — ruff strict (`I, F, E, W, PL, PT, FAST`), mypy strict, pytest marker `db`. Tests are excluded from mypy via `[[tool.mypy.overrides]]`.

## Testing notes

- `backend/tests/conftest.py` force-sets `JWT_SECRET_KEY`, `POSTGRES_PASSWORD`, and `RATE_LIMIT_ENABLED=false` at the top of the file (before imports that trigger `Settings()`) so tests are hermetic.
- DB-touching unit tests use `AsyncMock(spec=AsyncSession)` and the `_make_execute_result` helper for `scalar_one_or_none` returns. See `tests/test_auth_service.py` for the pattern.
- Aegra auth handler tests (`tests/test_auth_handler.py`) mock `src.auth.jwt._fetch_active_user` since the real function requires a live Aegra DB.
- Frontend tests use Vitest (`npm run test:run`). The client-refresh tests mock `fetch` and `localStorage`; pay attention to module-level state (`refreshPromise` in `client.ts`) when adding tests. Setup components render through `renderSetup(ui, status?, { gate })` in `src/components/setup/test-utils.tsx`.
- React Compiler memoizes components: a child that receives a react-hook-form `form` object must read errors and values with `useFormState` / `useWatch`, or it will not re-render.
- E2E (`frontend/e2e/`): `make e2e` recreates a tmpfs Postgres (compose project `agents-e2e`), then Playwright starts the API from a generated `.e2e/.env` (fake LLM, no provider keys inherited) and Vite on :3100. `e2e/support/db.ts` `resetDatabase()` empties it between specs. It never reads `backend/.env` or touches the dev database. Every `/setup` step runs axe and a 360 px overflow check.

## Frontend Routing Notes

- `ChatLayout` keys `<main>` by pathname so pages remount when a route param changes. `ChatView` and its runtime keep per-thread state and depend on this. Query-string changes must not remount it: removing `?msg=` happens while the first message is streaming.
- Render at most one `<title>` at a time. React inserts it before the default title from `index.html`, so nested titles conflict. `ChatLayout` owns the dynamic ones.
- The `*` route sits inside `RequireAuth`: unknown URLs send guests to `/login`, not to the 404 page.
- React Compiler runs through `@rolldown/plugin-babel` in `vite.config.ts`, because `@vitejs/plugin-react` 6 has no `babel` option.

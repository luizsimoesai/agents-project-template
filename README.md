# agents-project-template

A production-ready, full-stack template for building AI agents on top of
**[LangGraph](https://langchain-ai.github.io/langgraph/)**,
**[LangChain](https://python.langchain.com/)**, and
**[DeepAgents](https://github.com/langchain-ai/deepagents)**.

> **Go from `git clone` to a secure, multi-user AI agent chat app in minutes — skip the auth, persistence, and UI boilerplate and spend your time on the agent itself.**


## What this project is

Instead of wiring authentication, persistence, model selection, and a chat UI from
scratch every time you start a new agent, clone this template and get a complete,
opinionated foundation that already works end to end:

- **Three ready-to-use agents.** A `basic_agent` built with LangChain's `create_agent`
  ReAct loop (tools + LLM), a `deep_agent` built with **DeepAgents'**
  `create_deep_agent` for planning and sub-agent delegation on complex, multi-step
  tasks, and an `approval_agent` that asks before it acts (its `send_email` is a
  demonstration: nothing is sent). All are exposed through the LangGraph API.
- **A complete chat, on [assistant-ui](https://www.assistant-ui.com).** Streaming, real
  cancellation, editing and regenerating, Markdown with highlighted code, and a UI for
  plans, delegated tasks and approvals.
- **Runtime model selection across providers.** Swap the underlying LLM per assistant
  without touching code — Anthropic, OpenAI, OpenRouter, or a local Ollama model —
  through a LangChain `init_chat_model` layer driven by configuration. Provider keys can
  be entered in the browser and are stored encrypted (AES-256-GCM).
- **Self-hosted LangGraph runtime.** [Aegra](https://github.com/aegra/aegra)
  serves the standard LangGraph API (threads, runs, assistants) alongside custom
  FastAPI routes on a single port, with full streaming support.
- **Production-grade auth & multi-tenancy.** Dual-layer JWT authentication, refresh
  token rotation with replay detection, rate limiting, and per-user authorization so
  every thread and assistant is scoped to its owner.
- **Batteries-included tooling.** PostgreSQL with Alembic migrations, an LLM model
  catalogue with an admin panel, `make setup`, and a browser setup wizard.

The goal is simple: go from `git clone` to a running, secure, multi-user agent chat
application in minutes, then focus your effort on the agent logic that makes your
product unique.

### Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend — Vite + React Router + React 19 (:3000)"]
        UI["Chat UI (assistant-ui) · Assistant picker · Admin panel"]
    end

    subgraph Server["Backend — Aegra server (:2026)"]
        direction TB
        REST["FastAPI REST routes<br/>/api/v1/* — auth, users, model catalogue"]
        LG["LangGraph API<br/>/threads · /runs · /assistants"]

        subgraph Agents["Agents"]
            direction LR
            BASIC["basic_agent<br/>LangChain create_agent (ReAct)"]
            DEEP["deep_agent<br/>DeepAgents create_deep_agent<br/>(planning + sub-agents)"]
            APPROVAL["approval_agent<br/>create_agent + human approval"]
        end

        MODEL["Model layer<br/>LangChain init_chat_model<br/>runtime provider selection"]
    end

    subgraph Providers["LLM providers"]
        ANTH["Anthropic"]
        OAI["OpenAI"]
        OR["OpenRouter"]
        OLL["Ollama (local)"]
    end

    DB[("PostgreSQL<br/>SQLAlchemy + Alembic")]

    UI -->|"JWT · credentials: include"| REST
    UI -->|"streaming (SSE)"| LG
    LG --> Agents
    Agents --> MODEL
    MODEL --> ANTH
    MODEL --> OAI
    MODEL --> OR
    MODEL --> OLL
    REST --> DB
    LG --> DB
```

## Screenshots

**First run: the setup wizard** opens in the browser and walks you from an empty install
to a working chat.

| Create the admin account | Connect a model provider |
|--------------------------|--------------------------|
| ![Setup: account step](assets/screenshots/setup-account.png) | ![Setup: providers step](assets/screenshots/setup-providers.png) |

| Pick models | Ready to chat |
|-------------|---------------|
| ![Setup: models step](assets/screenshots/setup-models.png) | ![Setup: summary](assets/screenshots/setup-summary.png) |

**Everyday use.**

| Chat with streaming | Assistants |
|---------------------|------------|
| ![Chat with a streamed reply from a local Ollama model](assets/screenshots/chat.png) | ![Assistant picker](assets/screenshots/assistant-picker.png) |

| Create an assistant | Sign in |
|---------------------|---------|
| ![New assistant dialog](assets/screenshots/create-assistant.png) | ![Sign-in page](assets/screenshots/login.png) |

**Admin.**

| Provider keys (stored encrypted, shown masked) | Model catalogue |
|------------------------------------------------|-----------------|
| ![Admin: providers](assets/screenshots/admin-providers.png) | ![Admin: models](assets/screenshots/admin-models.png) |

Regenerate them with `make screenshots` (isolated test stack plus a local Ollama chat
model, `qwen3.5:0.8b` by default; set `SCREENSHOT_MODEL` to use another).

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) (running)
- [uv](https://docs.astral.sh/uv/getting-started/installation/)
- [Node.js](https://nodejs.org/) 24 LTS (24.15 or later) with npm; 22.22.2 or later and 26 also work
- `make` (preinstalled on macOS and Linux; on Windows use [WSL](#windows))

---

## Quick start

```bash
git clone git@github.com:luizsimoesai/agents-project-template.git
cd agents-project-template
make setup
make dev
```

`make setup` asks no questions. It installs the backend and frontend dependencies,
creates `backend/.env` with generated secrets (`JWT_SECRET_KEY`, `POSTGRES_PASSWORD`,
`SECRETS_ENCRYPTION_KEY`), creates `frontend/.env.local`, starts PostgreSQL on
`127.0.0.1:5432` and applies the migrations. Running it again never changes a value
that is already set.

`make dev` starts the backend on `127.0.0.1:2026` and the frontend on `:3000`. On the
first run it prints `No account yet. Opening http://localhost:3000/setup` and opens the
browser. Ctrl+C stops both.

The **setup wizard** at `/setup` then walks you through:

1. **Your account.** The first account becomes the admin.
2. **Model providers.** Paste an Anthropic, OpenAI or OpenRouter key, or point to an
   Ollama server. "Test connection" checks it from the server.
3. **Models.** Pick which models people can use, and the default.
4. **Your first assistant** (optional).
5. **Start chatting.**

You can leave at any point: the wizard reopens on the same step, and "Skip setup" sends
you to Admin, where "Resume setup" brings it back.

> `uv run task …` and `task bootstrap` were removed: use `make help`; first-time setup is `make setup`, `make dev`, then the browser.

---

## Commands

Run `make` to list them all.

| Command | What it does |
|---|---|
| `make setup` | Install everything, generate secrets, start Postgres and migrate (no prompts) |
| `make dev` | Start backend and frontend together; opens `/setup` on first run |
| `make dev-back` / `make dev-front` | Start one side only |
| `make db-up` / `make db-down` | Start or stop Postgres (data is kept) |
| `make migrate` | Apply this project's migrations |
| `make migration name="add foo"` | Create a migration (refuses if the chain has two heads) |
| `make test` | Backend tests with coverage, frontend unit tests |
| `make lint` | ruff, mypy and `tsc` |
| `make format` | Format the backend |
| `make check` | `lint` + `test` (what CI runs) |
| `make e2e` | Browser tests in an isolated stack (own Postgres, API and web app; fake LLM) |
| `make screenshots` | Regenerate the README screenshots (isolated stack + a local Ollama model) |
| `make build` | Build the frontend into `frontend/dist` |
| `make reset-db` | Delete **all** local data, including threads and checkpoints (asks for `yes`) |
| `make create-admin email=… password=… name=…` | Create the first admin without a browser |
| `make clean` | Remove caches and build output |
| `make prod-up` / `prod-down` / `prod-logs` / `prod-create-admin` | Production stack, see [Deploying to production](#deploying-to-production) |

### Windows

Make needs [WSL](https://learn.microsoft.com/windows/wsl/install): install it, clone
the repository inside WSL, and run the commands above there. Without Make, these are
the raw equivalents (run from the repository root unless noted):

| Target | Raw commands |
|---|---|
| `setup` | `cd backend && uv sync && uv run python -m src.cli.env_setup && docker compose up -d --wait postgres && uv run alembic upgrade head`, then `cd frontend && npm install && cp .env.example .env.local` |
| `dev` | `cd backend && uv run aegra dev` and, in a second terminal, `cd frontend && npm run dev` |
| `migrate` | `cd backend && uv run alembic upgrade head` |
| `test` | `cd backend && uv run pytest --cov=src`, then `cd frontend && npm run test:run` |
| `lint` | `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy .`, then `cd frontend && npx tsc -b` |
| `create-admin` | `cd backend && uv run python -m src.cli.create_admin --email … --password … --name …` |
| `reset-db` | `cd backend && docker compose down -v && docker compose up -d --wait postgres && uv run alembic upgrade head` |

---

## Security

- **The first account becomes the admin.** Until someone creates it, anyone who can
  reach the app can open `/setup` and take that role. Locally the API listens on
  `127.0.0.1` only. On a server, create the admin before you share the URL
  (`make prod-create-admin`, or open `/setup` yourself right after `make prod-up`); while
  no account exists the API logs a warning on every start. Later sign-ups are regular
  users. Admins can promote others in Admin → Users, and at least one admin always
  remains.
- **Provider keys are encrypted** with AES-256-GCM using `SECRETS_ENCRYPTION_KEY`. They
  are only ever shown masked (`sk-…a1b2`), never logged, and saving or deleting one asks
  for your password again. A key set as an environment variable (`ANTHROPIC_API_KEY`, …)
  wins over one saved in the browser and is read-only there.
- **Back up `SECRETS_ENCRYPTION_KEY`** (a password manager is fine). If it is lost, the
  saved provider keys cannot be decrypted and must be entered again. Keep it apart from
  database backups: a leaked backup alone does not reveal the keys.
- **Passwords** need at least 12 characters.
- **Admins decide which models run and where keys go.** A chat can only use a model
  that is active in Admin → Models (or the `MODEL` default), and the server picks its
  base URL from the catalogue or the provider settings. URLs sent by a client are
  ignored, so no user can send a stored key to a server of their choice.
- **Production guards.** With `ENV_MODE=PRODUCTION` the API refuses to start unless
  `COOKIE_SECURE=true`, `SECRETS_ENCRYPTION_KEY` is valid, `AUTH_TYPE` is not `noop`,
  `DEBUG=false` and the fake test provider is off. Model URLs that point at private or
  internal addresses are rejected (set `ALLOW_PRIVATE_MODEL_URLS=true` for an Ollama on
  your own network).
- **Rate limits** (login, sign-up, refresh, provider changes) are kept in memory, which
  is right for a single API instance. Running several instances needs a shared
  [slowapi](https://github.com/laurents/slowapi) storage such as Redis. Behind the
  production proxy the API reads each client's IP from `X-Forwarded-For`, so limits
  apply per client.
- **Same site.** The refresh token is an `HttpOnly; Secure; SameSite=Lax` cookie, so the
  web app and the API must be on the same domain (or subdomains of one domain). The
  production stack serves both from one domain.

---

## Manual setup

`make setup` is a thin wrapper; to do it by hand:

1. `cd backend && uv sync`, then `cp .env.example .env` and fill `JWT_SECRET_KEY`
   (`openssl rand -hex 32`), `POSTGRES_PASSWORD`, `SECRETS_ENCRYPTION_KEY`
   (`openssl rand -base64 32`) and `COOKIE_SECURE=false` (plain HTTP in dev).
2. `docker compose up -d --wait postgres` and `uv run alembic upgrade head`. This
   creates this project's tables; Aegra creates its own (threads, runs, assistants,
   checkpoints) when the server starts.
3. `uv run aegra dev` (API on `:2026`, docs at `/docs`).
4. `cd ../frontend && cp .env.example .env.local && npm install && npm run dev`.
5. Open <http://localhost:3000>.

---

## Recovery

**Locked out of Admin, or need another admin?** Promote a user directly in the database:

```bash
docker exec -it backend-postgres psql -U backend -d backend \
  -c "UPDATE users SET is_admin = true WHERE email = 'you@example.com';"
```

In production use `docker compose -f compose.prod.yml --env-file .env.prod exec postgres psql -U backend -d backend -c "…"`.

**Start over locally:** `make reset-db` deletes every table, including Aegra's threads,
runs, assistants and checkpoints, then recreates the database. The next visit opens the
setup wizard.

**"The database volume was created with a different password."** `backend/.env` has a
new `POSTGRES_PASSWORD` but the Postgres volume was created with the old one. Restore
the old value, or run `make reset-db` (deletes local data).

---

## Creating an assistant via the API (advanced)

The UI is the easy path. If you'd rather use the raw
[LangGraph API](https://langchain-ai.github.io/langgraph/cloud/reference/api/api_ref/)
that Aegra exposes on the same port, first log in to obtain a token:

```bash
curl -X POST http://localhost:2026/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@example.com", "password": "a-long-password"}'
# → { "access_token": "eyJ...", ... }  (the refresh token is set as an HttpOnly cookie)
```

Then create the assistant (the model goes in `context`; Aegra rejects
`config.configurable` and `context` together) against one of the registered graphs (`basic_agent`,
`deep_agent` or `approval_agent`; see `aegra.json`):

```bash
curl -X POST http://localhost:2026/assistants \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "graph_id": "basic_agent",
    "name": "My Agent",
    "context": {
      "model": "anthropic:claude-sonnet-5-5",
      "system_prompt": "You are a helpful assistant."
    }
  }'
```

Models accept both the `provider/model` and `provider:model` forms, e.g.:
- `"anthropic:claude-sonnet-5-5"`
- `"openai:gpt-6-luna"`
- `"ollama/llama3:8b"` (requires a local Ollama)

The model must be active in Admin → Models (or be the `MODEL` default); otherwise the run
fails with "Model … is not available". A `model_base_url` sent with a run is ignored:
base URLs come from the model catalogue or the provider settings.

**Delegated tasks use the conversation's model.** When `deep_agent` hands work to a
subagent (its `task` tool), the subagent runs on the model selected in the conversation,
with the same key (environment variable first, then Admin → Providers) and the same base
URL rules. Delegations are therefore billed to that model's provider. The subagent keeps
its own system prompt, not the assistant's.

**Long conversations are summarized by the same model.** When a `deep_agent` conversation
reaches 85% of the selected model's context window, that model summarizes the older
messages and continues from the summary; the chat still shows everything. The window is,
in order: `context_window` in Admin → Models, what LangChain knows about the model, or
32,768 tokens.

> **Ollama and memory.** Left alone, Ollama loads models with only 4,096 tokens of context
> on machines with less than 24 GiB of VRAM and silently drops what does not fit, while
> `deep_agent`'s instructions and tools alone take more than that. The template therefore
> asks for the window above (`num_ctx`, 32,768 by default) in every chat, so there is no
> need to set `OLLAMA_CONTEXT_LENGTH`. A larger context takes more memory: `qwen3.5:0.8b`
> went from 1.1 GB to 1.5 GB, and bigger models grow by more. If the model becomes slow or
> does not fit (`ollama ps` shows its size and how much runs on the CPU), edit it in
> **Admin → Models** and lower `context_window`, for example to `16384`. Keep at
> least 8,192 for `deep_agent`: with less, it answers with an error saying the message does
> not fit. `basic_agent` works with less. Also set it for a model whose own limit
> is below 32,768 (`ollama show <model>`), or it will lose the start of long conversations.

---

## Registering a new agent type

The template uses a two-file convention to expose new graphs to the end user:

**1. Register the graph in the backend** (`backend/aegra.json`):

```json
{
  "graphs": {
    "basic_agent": "./src/agent/basic_agent/graph.py:graph",
    "deep_agent":  "./src/agent/deep_agent/graph.py:graph",
    "approval_agent": "./src/agent/approval_agent/graph.py:graph",
    "my_agent":    "./src/agent/my_agent/graph.py:graph"
  }
}
```

**2. Add the description in the frontend** (`frontend/src/lib/graph-types.ts`):

```ts
export const GRAPH_TYPES: GraphType[] = [
  // ... existing entries ...
  {
    graph_id: "my_agent",
    label: "Friendly Name",
    description: "A sentence explaining what this agent does.",
  },
]
```

The assistant creation select uses this array — adding an entry here makes the option immediately available to the end user. If an existing assistant has a `graph_id` not listed here, the badge in the list falls back to displaying the raw `graph_id`.

---

## Adding a UI for a tool

Every tool call already has a UI: its name, arguments, state and, on click, its result. To
give one tool its own component:

**1. Write the component** in `frontend/src/components/chat/tool-uis/`:

```tsx
import type { ToolCallMessagePartProps } from "@assistant-ui/react"
import { ToolFallback } from "./ToolFallback"

export function WeatherCard(props: ToolCallMessagePartProps) {
  const { city } = props.args as { city?: string }
  // Arguments stream in, so they can be incomplete; `result` is undefined until the tool ends.
  if (props.isError || !city) return <ToolFallback {...props} />
  return <p>{city}: {props.result === undefined ? "checking..." : String(props.result)}</p>
}
```

**2. Register it** in `tool-uis/index.ts`, under the name the model sees (the Python
function's name):

```ts
export const toolUIs = { task: SubagentTask, write_todos: TodoList, get_weather: WeatherCard }
```

### Asking for approval

Add LangChain's `HumanInTheLoopMiddleware` to the graph, as
`backend/src/agent/approval_agent/graph.py` does:

```python
HumanInTheLoopMiddleware(
    interrupt_on={"delete_file": {"allowed_decisions": ["approve", "reject"]}}
)
```

The chat shows the tool's arguments with Approve and Reject; no frontend code is needed. The
tool runs only after Approve, the request survives a reload, and sending another message
instead cancels it. Offer only these two decisions: the chat has no form to edit arguments.

A graph that calls LangGraph's `interrupt(value)` itself gets a generic card with the value.
Approve resumes it with `True` and Reject with `False`.

---

## Project stack

| Layer     | Technology                                              |
|-----------|---------------------------------------------------------|
| Backend   | FastAPI + Aegra (self-hosted LangGraph API)             |
| Agents    | LangChain `create_agent` · DeepAgents `create_deep_agent` |
| Models    | LangChain `init_chat_model` (Anthropic · OpenAI · OpenRouter · Ollama) |
| Database  | PostgreSQL + SQLAlchemy + Alembic                       |
| Auth      | JWT — access + refresh, rotation with replay detection  |
| Frontend  | Vite + React Router + React 19 + Tailwind v4            |
| Chat      | assistant-ui on the LangGraph SDK · Shiki               |
| Deploy    | Docker Compose + Caddy (automatic HTTPS) + daily backups |
| Tests     | pytest · Vitest · Playwright (fake LLM, isolated stack)  |

---

## Deploying to production

`compose.prod.yml` runs everything on one server: PostgreSQL, the API, **Caddy** (automatic
HTTPS, serves the web app, proxies `/api/v1` and `/langgraph`) and a daily backup. Only
Caddy publishes ports (80 and 443).

1. **A server and a domain.** Any Linux host with Docker and `python3`; point the
   domain's DNS (A/AAAA record) at it and open ports 80 and 443.
2. **First `make prod-up`.** It creates `.env.prod` with generated secrets and stops.
   Copy `SECRETS_ENCRYPTION_KEY` (or the whole file) somewhere off the server.
3. **Fill `DOMAIN`** in `.env.prod` (e.g. `agents.example.com`), plus any provider keys
   you prefer to manage as environment variables.
4. **`make prod-up` again.** It builds the images, applies the migrations and starts
   everything (on later runs it backs up the database first); Caddy gets the certificate on the first request.
5. **Create the admin before you share the URL:**
   `make prod-create-admin email=you@example.com password='a-long-password' name='You'`,
   or open `https://$DOMAIN/setup` yourself right away. Until an admin exists, whoever
   opens `/setup` first becomes admin.
6. **Finish the wizard** at `https://$DOMAIN` (providers, models, first assistant).

**Backups.** The `backup` service writes `backups/backend-YYYY-MM-DD-HHMM.sql.gz` next
to `compose.prod.yml` once a day and keeps the newest 14 (`BACKUP_KEEP`). `make prod-up`
adds a `pre-upgrade-….sql.gz` before it migrates an existing database, kept apart from
the daily ones. The files are
readable by their owner only: they hold password hashes, encrypted keys and every
conversation. Copy that folder off the server. A manual backup:

```bash
docker compose -f compose.prod.yml --env-file .env.prod exec -T postgres \
  pg_dump -U backend --no-owner backend | gzip > backups/manual-$(date +%F).sql.gz
```

Restore (replaces all current data):

```bash
docker compose -f compose.prod.yml --env-file .env.prod stop web backend backup
docker compose -f compose.prod.yml --env-file .env.prod exec -T postgres dropdb -U backend --force backend
docker compose -f compose.prod.yml --env-file .env.prod exec -T postgres createdb -U backend backend
gunzip -c backups/backend-YYYY-MM-DD-HHMM.sql.gz | \
  docker compose -f compose.prod.yml --env-file .env.prod exec -T postgres \
  psql -U backend -d backend -v ON_ERROR_STOP=1
make prod-up
```

The restored provider keys need the same `SECRETS_ENCRYPTION_KEY` they were saved with.

**Upgrades.** `git pull && make prod-up`; see
[Upgrading an existing install](#upgrading-an-existing-install).

**Logs and stopping.** `make prod-logs`; `make prod-down` stops the stack and keeps the
data.

**Other platforms (Railway, Render, Fly, …).** Deploy `backend/` as a Docker service:
its entrypoint generates the Aegra config, runs the migrations and starts the API on
`$PORT` (default 2026); `create-admin` is a second command of the same image. Set
`ENV_MODE=PRODUCTION`, `COOKIE_SECURE=true`, `AUTH_TYPE=custom`, `JWT_SECRET_KEY`,
`SECRETS_ENCRYPTION_KEY`, `POSTGRES_HOST`/`PORT`/`USER`/`PASSWORD`/`DB`, and
`PUBLIC_URL` (the web app's URL; extra origins go in `CORS_ORIGINS`). Build the
frontend with `VITE_API_URL` set to the API's URL and serve `dist/` with a fallback to
`index.html`. The web app and the API must share a domain (see [Security](#security));
two default subdomains of a hosting platform (e.g. `*.onrender.com`) count as different
sites, so use your own domain.

---

## Upgrading an existing install

Both this project and Aegra migrate the database when the new version starts, and some
of Aegra's migrations cannot be undone. The only way back is a backup, so take one
first. Security notes and changes are in the [changelog](CHANGELOG.md); versions and
breaking changes of the latest upgrade are in
[December 2026](docs/upgrade-2026-12.md).

### 1. Back up

- **Production:** `make prod-up` dumps the database for you (step 2). Keep a copy of
  `.env.prod` off the server: without its `SECRETS_ENCRYPTION_KEY` the saved provider
  keys cannot be read.
- **Local development:**

  ```bash
  docker exec backend-postgres pg_dump -U backend --no-owner backend | gzip > before-upgrade.sql.gz
  ```

- **Another platform, or plain `docker compose up`:** nothing is backed up
  automatically. Take a dump with your provider's tool before deploying.

### 2. Upgrade

```bash
git pull
make prod-up            # production
make setup && make dev  # local development
```

`make prod-up` builds the new images while the old version keeps serving, stops the
web app and the API, writes `backups/pre-upgrade-<time>.sql.gz`, and starts the new
version. If the backup fails, it starts the old version again and migrates nothing.
Expect the app to be offline for the backup plus the API's start. `SKIP_BACKUP=1 make prod-up`
skips the dump.

### 3. Check

- `https://$DOMAIN/health` answers.
- You are still signed in, and an old conversation opens and accepts a new message.
- The LangGraph API refuses anonymous requests (expect `401`):

  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://$DOMAIN/langgraph/threads \
    -H 'content-type: application/json' -d '{}'
  ```

- **Admin → Models** shows no shutdown warning (it also counts the assistants using each
  model). The template never changes saved models:
  add the replacement yourself, then update the assistants that used the old one.

### Going back

Check out the previous version **and** restore the dump taken before the upgrade: the old
code cannot run on a migrated database. The commands are under
[Backups](#deploying-to-production).

---

## Contributing

Contributions are welcome! Whether it's a bug fix, a new agent, or a docs
improvement, here's the flow:

1. **Open an issue first** for anything non-trivial, so we can align on the approach.
2. **Fork** the repo and create a branch from `main` (e.g. `feat/my-change` or `fix/...`).
3. **Make your change** and keep it covered by tests. `make check` runs lint, type-check
   and both test suites; `make e2e` runs the browser tests.
4. **Format** with `make format` before committing.
5. **Open a pull request** describing what changed and why. Keep PRs focused and small
   where possible.

New to the codebase? `CLAUDE.md` (root and `frontend/`) documents the architecture,
conventions, and the quirks worth knowing before you start.

---

## License

Released under the [MIT License](LICENSE) — free to use, modify, and distribute,
including commercially, as long as the copyright notice is retained. See the
[`LICENSE`](LICENSE) file for the full text.

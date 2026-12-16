# Upgrade, December 2026

Record of the dependency upgrade and the move of the chat to assistant-ui: what
changed, why, and what was left out. To upgrade an existing install, follow
[Upgrading an existing install](../README.md#upgrading-an-existing-install).

The work is split into two branches:

1. `chore/backend-security-upgrades`: backend, authentication, model catalogue,
   production scripts. Mergeable on its own.
2. `chore/assistant-ui-and-upgrades`: frontend dependencies and the new chat. It starts
   from `main` once the first branch (v0.2.0) is merged.

Versions were looked up on 2026-12-15. **M** marks a major version, or a 0.x minor
with breaking changes.

## Baseline

Before any change: 412 backend tests passed (1 skipped, needs Postgres), 157
frontend tests and 9 browser tests passed.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Aegra | 0.13.3, not 0.14.0 | 0.14.0 came out the day of the upgrade. What it fixes in thread metadata does not affect this project (see Isolation). |
| Chat adapter | `@assistant-ui/react-langgraph` | Broader feature set than `react-langchain` (0.0.x), which also needs `@langchain/react` 1.x while 2.x is current. Keeps the same `/runs/stream` transport. |
| `deep_agent` planning | `TodoListMiddleware` added explicitly | DeepAgents 0.7 removed `write_todos` from its defaults. |
| Aegra webhooks and MCP | Off (`disable_webhooks`, `disable_mcp` in `aegra.json`) | Nothing here uses them. From Aegra 0.12 on, a webhook makes the server call a URL chosen by any signed-in user, outside `url_guard`. |
| Model catalogue | `claude-sonnet-5-5` (default), `claude-haiku-5-5`, `gpt-6.2-sol`, `gpt-6-luna`; OpenRouter: `anthropic/claude-sonnet-5.5`, `openai/gpt-6-luna` | OpenAI shuts `gpt-4o` and `gpt-4o-mini` down on 2027-01-14. OpenAI and Anthropic ids were checked in their documentation, OpenRouter's in its public API. There is no `gpt-6.2-luna`. |
| JWT library | `python-jose` → PyJWT | No `python-jose` release since May 2025. Same algorithm, claims and key, so sessions survive. |
| Postgres | Stays on 18 | 19 needs a data migration. |
| Python | Stays on 3.12 | Not needed by any upgrade. |

## Backend versions

| Package | Was → now | | Package | Was → now | |
|---|---|---|---|---|---|
| aegra-cli / aegra-api | 0.9.20 → 0.13.3 | M | sqlalchemy | 2.0.49 → 2.1.10 | M |
| langgraph | 1.1.10 → 1.3.3 | | alembic | 1.18.4 → 1.20.1 | |
| langchain | 1.2.18 → 1.7.0 | | pydantic-settings | 2.14.1 → 2.16.4 | |
| langchain-core | 1.4.0 → 1.9.5 | | asyncpg | 0.31.0 → 0.32.0 | |
| deepagents | 0.5.9 → 0.7.53 | M | cryptography | 48.0.0 → 51.0.1 | M |
| langchain-openai | 1.2.1 → 1.8.10 | | httpx | 0.28.1 → 0.29.0 | M |
| langchain-anthropic | 1.4.3 → 1.9.1 | | slowapi | 0.1.9 → 0.1.10 | |
| langchain-ollama | 1.1.0 → 1.2.0 | | bcrypt | 5.0.0 → 5.1.0 | |
| langchain-openrouter | 0.2.3 → 0.3.0 | M | python-multipart | 0.0.28 → 0.0.34 | |
| fastapi (via Aegra) | 0.136.1 → 0.168.1 | M | pyyaml | 6.0.3 → 6.0.5 | |
| starlette (via Aegra) | 0.52.1 → 1.10.0 | M | email-validator | 2.3.0 → 2.4.0 | |
| mypy | 2.1.0 → 2.4.1 | | ruff | 0.15.12 → 0.17.7 | M |
| pytest | 9.0.3 → 9.2.0 | | pytest-asyncio | 1.3.0 → 1.5.0 | |

The old floors were far behind what was installed (`langchain>=0.3.14`); they now
match the tested versions. Aegra is pinned to `~=0.13.3` and DeepAgents to `<0.8`
because their minor releases change behaviour.

## Frontend versions (second branch)

| Package | Was → latest | | Package | Was → latest | |
|---|---|---|---|---|---|
| react / react-dom | 19.2.4 → 19.3.1 | | typescript | 5.9.3 → 7.0.2 | M |
| react-router | 7.18.5 → 8.5.4 | M | vite | 8.3.6 → 8.4.4 | |
| @base-ui/react | 1.3.0 → 1.9.0 | | vitest | 4.1.12 → 5.1.2 | M |
| @langchain/langgraph-sdk | 1.8.2 → 1.18.3 | | jsdom | 29.0.1 → 31.3.0 | M |
| @langchain/core | 1.1.36 → 1.5.5 | | msw | 2.12.14 → 3.0.11 | M |
| @tanstack/react-query | 5.95.2 → 5.108.7 | | @testing-library/jest-dom | 6.9.1 → 8.0.0 | M |
| @hookform/resolvers | 5.2.2 → 7.0.20 | M | @types/node | 20 → 24 | M |
| react-hook-form | 7.72.0 → 7.93.0 | | @rolldown/plugin-babel | 0.2.4 → 0.3.2 | M |
| lucide-react | 1.7.0 → 1.92.0 | | @vitejs/plugin-react | 6.0.1 → 6.3.1 | |
| tailwindcss | 4.2.2 → 4.3.5 | | @playwright/test | 1.65.1 → 1.66.0 | |
| zustand | 5.0.12 → 5.1.0 | | shadcn | 4.23.0 → 4.24.1 | |

The supported Node versions are now declared in `engines` (`package.json`). The limit
comes from jsdom 31: 22.22.2, 24.15 or 26, and later releases of each.

### shadcn components

Every file in `src/components/ui` was compared with the registry
(`npx shadcn add <name> --diff`).

- **Updated:** `button`, `card`, `field` and `table`. Style changes only.
- **Kept as they are:** `select` and `tabs` are this project's own simpler versions,
  `sonner` uses our `ThemeProvider` instead of `next-themes`, and `form` is no longer in
  the registry.
- **Not adopted:** the registry now imports `cn` from a package of the same name, which
  replaces `clsx` and `tailwind-merge`. Ours stays in `src/lib/utils.ts`. When adding a
  component, point that import back to `@/lib/utils`.

## Breaking changes and how they were handled

- **DeepAgents 0.7 dropped `write_todos`, its base prompt and added `delete`.**
  Planning is restored with `TodoListMiddleware`; the leaner prompt is accepted.
  `delete` and the now overwriting `write_file` only touch the virtual files kept
  in the conversation's state. `tests/test_agent_graphs.py` pins each graph's tools,
  so the next change of this kind fails a test.
- **GPT-6 refuses tools on Chat Completions** unless reasoning is off.
  `langchain-openai` switches to the Responses API by itself when tools are present
  (tested). Replies then arrive as content blocks instead of a string; the chat shows the
  text and hides the reasoning.
- **SQLAlchemy 2.1 no longer installs `greenlet` by default.** The dependency is now
  `sqlalchemy[asyncio]`.
- **Aegra runs new migrations on start** (assistant config index, thread TTL table).
  The index migration has no guaranteed way back: take a backup first.

- **jest-dom 8 no longer adds its matcher types to Vitest by itself.** `vitest.setup.ts`
  imports `@testing-library/jest-dom/vitest`. An incremental `tsc -b` can miss this kind of
  error after a dependency change; `npx tsc -b --force` does not.
- **MSW 3 renamed `onUnhandledRequest` to `onUnhandledFrame`.** Three test files use the new
  name, so a request without a mock still fails the test.
- **React Router 8, Vitest 5, jsdom 31 and TypeScript 7** needed no change in the app's code.

## Isolation between users

`frontend/e2e/isolation.spec.ts` signs up two users on the real server and has one
attack the other's threads, runs, assistants, cron jobs and stored items.

- **Aegra 0.9.20 failed it.** Anyone who knew an assistant's id could run another
  user's assistant, system prompt included, through five routes: `/runs`,
  `/runs/wait`, `/runs/stream`, `/runs/crons` and `/threads/{id}/runs`.
- **Aegra 0.13.3 passes**, including the routes added since 0.9.20.
- **The metadata fix in 0.14.0 is not needed here.** On `PATCH /threads/{id}`,
  0.13.3 ignores the filter returned by the auth handler, but still requires
  `user_id` to match the caller, and our filter is exactly that owner.

The limits on sign-in, sign-up and refresh are covered by
`backend/tests/test_rate_limit.py`, written before the upgrade and unchanged by it.

## Delegations and summaries ignored the selected model

Found during the upgrade, present before it. DeepAgents' default `general-purpose`
subagent does not inherit the main agent's middleware, so `task` always called the static
Anthropic model with the environment's key. `deep_agent` now declares that subagent
itself, with `configurable_model`. Its tools and prompt are unchanged.

The automatic summary of long conversations had the same defect, in the main agent too:
DeepAgents ties it to the static model, which wrote the summary and whose window set the
trigger (85% of 1,000,000 tokens). `SelectedModelSummarization`
(`backend/src/agent/summarization.py`) replaces it by name and configures DeepAgents' own
middleware for the selected model on each call. DeepAgents' fallback for an unknown window
is 170,000 tokens, too high for a local model, so ours assumes 32,768. Cost: one more
short database read per model call.

`ChatOllama` accepts `num_ctx`, so the same window is requested from Ollama, which could
otherwise load a model with 4,096 tokens and silently drop the rest. Admins can set it per
model: the new nullable column `llm_models.context_window` (migration `f6c3a9b7d2e5`) wins
over what LangChain reports, for every provider.

## Production

- `make prod-up` now backs up an existing database before migrating it
  (`scripts/prod-up.sh`). Cost: the app is offline while the dump runs.
- Node 22 → 24 LTS in CI and the web image, uv 0.10.0 → 0.13.15 in the backend image.
- GitHub Actions: checkout v4 → v7, setup-node v4 → v7, upload-artifact v4 → v7, setup-uv
  v6 → v10.4.2 (exact, because it no longer publishes moving major tags).

Tested by installing the previous version with Docker, chatting through Ollama, then
running the new `make prod-up` over it: old access and refresh tokens were accepted, a
replayed refresh token was refused, the old conversation opened and continued with a
tool call, and the backup restored into an empty database. With a backup forced to
fail, the old version came back and nothing was migrated.

This project adds one migration, a nullable column (`llm_models.context_window`).

No variable was added to or removed from `backend/.env` or `.env.prod`.

## Chat on assistant-ui

The chat moved from the SDK's `useStream` to assistant-ui (`@assistant-ui/react` 0.15.40,
`@assistant-ui/react-langgraph` 0.14.43, `@assistant-ui/react-markdown` 0.14.27) and Shiki 4.

- **Own components on assistant-ui's primitives**, not the files its registry copies:
  those bring attachments, voice and dictation, and another look.
- **One place for the session.** REST and LangGraph calls share `authFetch`
  (`frontend/src/lib/api/client.ts`): same token, single-flight refresh and redirect.
- **Stop** cancels the run on the server, not only the stream.
- **Edit and regenerate** resume from the checkpoint before the message.
- **Fixed:** the chat replaced a name given by the user after the next answer. It now
  names only conversations without a name.
- **Fixed:** the sidebar's icon links and buttons had no accessible name.
- **Reasoning** is shown collapsed when the model sends it. Nothing asks for it.
- **A model that was shut down:** the message suggests one from the catalogue first.
- `react-markdown` and `@langchain/core` left `package.json`; assistant-ui still installs
  them. `remark-gfm` stays: it is the plugin that gives assistant-ui tables and task lists.
- Code highlighting loads with the first code block, one language at a time, and uses
  Shiki's JavaScript engine instead of WebAssembly.

## Plans, delegated tasks and approvals

- `write_todos` is a checklist and `task` a card. The subagent's text does not reach the
  main conversation: its tokens are not in the stream, only the tool's result is (tested).
- Approvals use the adapter's support for `HumanInTheLoopMiddleware`, in its default
  batched mode. A graph's own `interrupt()` gets a generic card.
- `approval_agent` is a separate graph; `basic_agent` and `deep_agent` did not change.
- Sending a message instead of answering cancels the pending tool call; it does not run.

## Tested on an existing install

The version before v0.2.0 was installed with Docker and used through Ollama, then upgraded
to this branch from its own backup. In a browser, the old conversation opened with its tool
call, continued, regenerated an answer, and stopped a run (`interrupted` in the database).
`scripts/ci-prod-smoke.sh` passed on an empty install. This branch adds no migration and no
environment variable.

Not tested: real conversations with OpenAI and Anthropic, for lack of keys.

## Contrast in the light theme

The brand green as text reached 2.4:1 to 3.2:1 on the light surfaces; WCAG AA asks for
4.5:1. Text now uses `--brand-text`, `#1a6b62` (4.55:1 or more). `#1f7a70` was tried first
and stops at 3.7:1 on the sidebar. Orange and red text have darker tones too, and buttons
dark text on the same green. axe now runs in both themes on every checked page, and
`frontend/e2e/themes.spec.ts` adds the sign-in, picker, profile and admin pages.

## Next steps

- **Cache the model's window.** The summary and the call each read the credential and the
  catalogue entry from the database. Caching the window (or the resolved configuration)
  for the run would save one read per model call; a change in Admin must still apply to
  the next run.
- **Ask Ollama for the model's own limit** (`/api/show`), so a model below 32,768 does not
  need `context_window` set by hand.
- **Aegra 0.14.** Check that `/mcp` stays off (the key is already set and tested),
  the thread values migration, and the stricter run context.
- **shadcn's `cn` package**, to replace `clsx` and `tailwind-merge`.
- **Postgres 19** and a newer Python image.
- **`interrupt_mode="per_call"`**, announced as a future LangChain default.

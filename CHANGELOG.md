# Changelog

Notable changes to this template. To move an existing install to a new version, follow
[Upgrading an existing install](README.md#upgrading-an-existing-install).

## Unreleased

### Fixed

- A wrong email or password shows "Invalid credentials". The sign-in page used to reload
  without saying anything.

## v0.3.0 (2026-12-15)

A new chat, human approval for tools, and current frontend packages.

**To upgrade:** coming from v0.2.0, there is no new migration or environment variable. From
an older version, read the v0.2.0 notes first. Conversations
and assistants from earlier versions open in the new chat. If you customized the chat
components (`ChatMessage` and `ToolCallBadge` are gone), see
[Adding a UI for a tool](README.md#adding-a-ui-for-a-tool).

### Added

- The chat runs on [assistant-ui](https://www.assistant-ui.com): edit a message, regenerate
  an answer, copy answers and code, syntax highlighting, collapsed reasoning, and scrolling
  that stays where you are reading.
- Stop now cancels the run on the server.
- `deep_agent` plans appear as a checklist, and delegated tasks in their own card.
- Tools can wait for a person's approval. The new `approval_agent` shows how, with a
  simulated `send_email`. See [Adding a UI for a tool](README.md#adding-a-ui-for-a-tool).

### Changed

- React Router 7 → 8, TypeScript 5.9 → 7, Vitest 4 → 5, jsdom 29 → 31 and MSW 2 → 3. All
  versions: [docs/upgrade-2026-12.md](docs/upgrade-2026-12.md).
- The message about a model that was shut down suggests a model from your catalogue, and
  the provider's suggestion only when there is no equivalent.

### Fixed

- A conversation keeps the name you gave it. The chat used to replace it after the next
  answer.
- A message the server refuses goes back to the input instead of being lost.
- Text is readable in the light theme: green, orange and red text use darker tones there
  (green is `#1a6b62`), and buttons have dark text on the same green. Details keep
  `#2a9d8f`, and the dark theme keeps its palette.
- Notifications follow the app's theme instead of always being light.
- Sidebar icons and the profile's fields have accessible names.

## v0.2.0 (2026-12-15)

A security and dependency release for the backend. The chat looks the same.

**Before you upgrade:** back up the database (`make prod-up` now does it for you) and keep
a copy of `.env.prod`. Aegra's migrations cannot be undone, so going back means restoring
that backup. No variable was added to or removed from `backend/.env` or `.env.prod`.

### Security

**Upgrade if you run v0.1.0, v0.1.1 or any earlier commit of `main`, and your install has
more than one user.**

The security advisory
[GHSA-vfvc-g29j-j74q](https://github.com/luizsimoesai/agents-project-template/security/advisories/GHSA-vfvc-g29j-j74q)
has the full description and the limits of the SQL query below.

#### A user could run another user's assistant

- **Affected:** this template up to and including v0.1.1, which installs Aegra 0.9.20 or
  older. The cause is in Aegra, which fixed it in
  [0.9.22](https://github.com/aegra/aegra/releases/tag/v0.9.22).
- **Impact:** Aegra did not check who owned the assistant when starting a run. A signed-in
  user who knew an assistant's id could run it, with its owner's system prompt and model,
  and could draw the prompt out through the answers. The id is a random UUID, but it is
  part of the app's URLs. Anonymous requests were refused.
- **Routes:** `/runs`, `/runs/wait`, `/runs/stream` and `/threads/{id}/runs`; also
  `/runs/crons` on Aegra 0.9.18 and later.
- **Fix:** Aegra 0.13.3. `frontend/e2e/isolation.spec.ts` fails on 0.9.20, passes on
  0.13.3, and runs in CI.
- **Was it used?** This query only reads. It lists the runs still in the database that used
  someone else's assistant. Runs of deleted conversations or assistants are not there.

  ```sql
  SELECT r.created_at, r.user_id AS ran_by, a.user_id AS owner, a.name
  FROM runs r JOIN assistant a USING (assistant_id)
  WHERE r.user_id <> a.user_id AND a.user_id <> 'system';
  ```

  If a system prompt held anything secret, replace that secret.

The upgrade also brings in the fixes for other
[Aegra security advisories](https://github.com/aegra/aegra/security/advisories), among
them a server that started **without authentication** when its auth module failed to load
([GHSA-9m3w-47v5-v54c](https://github.com/aegra/aegra/security/advisories/GHSA-9m3w-47v5-v54c),
fixed in 0.12.0) and access to other users' threads through a run's config
([GHSA-6jj8-957m-v2hr](https://github.com/aegra/aegra/security/advisories/GHSA-6jj8-957m-v2hr),
fixed in 0.13.1).

#### Run webhooks are turned off

- **Affected:** no version of this template as published. Aegra only started sending
  webhooks in 0.12.0; up to then it stored the URL of a cron job's webhook and never
  called it. **You are affected if you upgraded Aegra to 0.12.0 or later yourself**, which
  the template's `aegra-api>=0.9.20` allowed.
- **Impact:** any signed-in user could have the server send a request, with the run's
  result, to a URL of their choice. That path does not go through this project's
  `url_guard`.
- **Fix:** `"disable_webhooks": true` under `http` in `backend/aegra.json`. Requests that
  set a webhook now get a 422. If you cannot upgrade yet, add that line.

### Added

- **A clear error in the chat for a model that was shut down**, with its name, the date and
  the replacement its provider suggests, instead of a generic failure.
- **Admin → Models warns about announced shutdowns** and counts the assistants, of every
  user, that still use each model. Nothing is changed automatically.
- **`context_window` per model** (optional, Admin → Models). It adds a nullable column to
  `llm_models`; the migration runs on upgrade and changes no saved value.
- **`make prod-up` backs up an existing database before migrating it.** If the backup
  fails, the old version is started again and nothing is migrated.

### Fixed

- **Delegated tasks use the conversation's model.** The `deep_agent` subagent always
  called `claude-sonnet-4-6` with the `ANTHROPIC_API_KEY` environment variable, whatever
  model was selected, and failed without it. It now resolves the model, key and base URL
  like the main agent. **Delegations are billed to the selected model's provider.**
- **Long `deep_agent` conversations are summarized by the conversation's model**, at 85% of
  that model's context window. The summary used to be written by `claude-sonnet-4-6`, also
  with the environment's key, and only started at 850,000 tokens, past the limit of
  smaller models. If a model's window is unknown, 32,768 tokens is assumed.
- **`deep_agent` works on Ollama without `OLLAMA_CONTEXT_LENGTH`.** Ollama could load a
  model with 4,096 tokens of context, less than the agent's own instructions, and drop the
  rest silently. Chats now ask for 32,768 (`num_ctx`). **Ollama models use more memory**;
  lower `context_window` in Admin → Models if needed.

### Changed

- **The setup wizard offers current models:** Claude Sonnet 5.5 (default), Claude Haiku
  5.5, GPT-6.2 Sol and GPT-6 Luna, plus Sonnet 5.5 and GPT-6 Luna through OpenRouter.
  OpenAI stops serving `gpt-4o` and `gpt-4o-mini`, offered until now, on **2027-01-14**.
  Saved models, assistants and conversations are not changed: if you use one of them, add a
  replacement in Admin → Models and update your assistants before that date.
- Aegra 0.9.20 → 0.13.3, LangChain 1.2 → 1.7, LangGraph 1.1 → 1.3, DeepAgents 0.5 → 0.7.
- Node 24 LTS in CI and the production image (22.22.2 or later also works locally).
- JWTs are handled by PyJWT instead of python-jose. Existing sessions stay valid.
- All versions and breaking changes:
  [docs/upgrade-2026-12.md](docs/upgrade-2026-12.md).

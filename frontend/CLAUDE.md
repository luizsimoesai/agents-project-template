@AGENTS.md

# Frontend notes

Vite + React Router (data mode) + React 19 + Tailwind v4. The repository root `CLAUDE.md` covers the whole stack; this file covers routing and the setup wizard.

## Routes (`src/router.tsx`)

| Path | Page | Guard |
|---|---|---|
| `/setup` | `SetupPage` (wizard) | none — `SetupGate` decides |
| `/login`, `/signup` | `LoginPage`, `SignupPage` in `AuthLayout` | `RequireGuest` |
| `/assistants` | `AssistantPickerPage` in `PickerLayout` | `RequireAuth` |
| `/profile`, `/admin` | in `ChatLayout` | `RequireAuth` (admin page checks `is_admin` itself) |
| `/assistants/:id`, `/assistants/:id/threads`, `/assistants/:id/threads/:threadId` | in `ChatLayout` | `RequireAuth` |
| `*` | `NotFound` | inside `RequireAuth`, so guests go to `/login` |

`RootLayout` wraps every route in `SetupGate`.

## `SetupGate` (`src/components/auth/SetupGate.tsx`)

`AuthProvider` holds rendering until both the session refresh and `GET /api/v1/setup/status` settle (one 8 s timer), so the gate never decides on partial data. Rules, in order:

1. No status (request failed or late): render normally. A late answer re-evaluates.
2. `needs_admin` (no account exists): every path redirects to `/setup`.
3. On `/setup` once an account exists:
   - signed out → `/login`
   - not an admin → `/assistants`
   - `skipped` → `/admin` (where `ResumeSetupBanner` offers "Resume setup")
   - `done` → `?next=` if it is a same-site path (starts with `/`, not `//`), else `/assistants`
   - `pending` / `in_progress` → the wizard
4. Elsewhere, an admin whose setup is `in_progress` is sent back to `/setup`.
5. Regular users are never sent to `/setup`.

The gate is the only thing that leaves `/setup`. Pages change the status (`useSetupProgress`) and let the gate redirect; "Start chatting" first sets `?next=/assistants/<id>/threads`, then marks setup `done`. Navigating from the page as well would race the gate.

## Wizard (`src/routes/SetupPage.tsx`, `src/components/setup/`)

Steps: `account` → `providers` → `models` → `assistant` → `summary` (`WIZARD_STEPS` in `StepIndicator.tsx`). The server stores the current step (`app_settings`), so a reload resumes there; `viewing` in `SetupPage` only tracks "Back". Saving or deleting a provider key opens `ConfirmPasswordDialog`. `AssistantFields` is shared with the Admin assistant form and writes the model to `context.model`.

## Chat (`src/components/chat/`)

- `useChatRuntime.ts` builds assistant-ui's runtime; `conversation.ts` holds the Aegra calls (history, run stream, cancel, checkpoint lookup). The SDK client (`src/lib/api/langgraph.ts`) uses `authFetch`, so token, single-flight refresh and redirect are the same as for REST. Do not add another fetch path.
- The runtime is the only source of messages. The sidebar, names and deletion stay on React Query; `routeThreads` only tells assistant-ui that the route's thread exists.
- Every run, also a regeneration or an approval, sends the currently selected model in `config.configurable`.
- Editing and regenerating branch from the checkpoint before the message (`findCheckpoint`), which throws when there is none: without it the server would append.
- Decide whether an approval is pending from the state's interrupts, never from the thread's status: Aegra also marks a cancelled run `interrupted`.
- assistant-ui exposes only `additional_kwargs.metadata` of a message; `exposeModel` moves `model_id` there for the model chip.
- `Thread.tsx` and `Composer.tsx` are our own, on assistant-ui primitives. `ComposerFrame` is shared with `ChatInput`, which starts a conversation.
- Tool UIs: `tool-uis/index.ts`, by tool name; `ToolFallback` for the rest; `ToolApproval` for any call that waits for approval; `InterruptCard` for pauses no tool call shows.
- Tests: `chat-test-utils.ts` has a fake SDK client and event builders; mock `@/lib/api/langgraph` with it.

## Conventions

- React Compiler is on: a child component given a react-hook-form `form` object reads errors and values with `useFormState` / `useWatch`.
- API errors go through `throwOnError` (`src/lib/api/errors.ts`).
- LangGraph calls use `apiClient(path, { base: "langgraph" })`; the chat uses `langgraphClient`.
- Tests: Vitest (`npm run test:run`) with `renderSetup(ui, status?, { gate })` from `src/components/setup/test-utils.tsx`; Playwright specs in `e2e/` run only through `make e2e`.

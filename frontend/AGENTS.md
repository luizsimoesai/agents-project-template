# Frontend conventions

- Vite, React 19 with React Compiler, React Router (data mode), Tailwind v4, TypeScript 7. Node 22.22.2 or 24.15 and later.
- Code, comments and UI text are in English. UI components are shadcn/ui on Base UI (`src/components/ui`); `cn` comes from `@/lib/utils`.
- Do not write `useMemo` or `useCallback` for speed: React Compiler does it. Do not read refs while rendering.
- Server state is in TanStack Query, the session in Zustand, the open conversation in assistant-ui's runtime. Do not copy one into another.
- All requests go through `apiClient` or `langgraphClient`, which share `authFetch`. The access token stays in memory.
- Green text uses `text-brand-text`, which is darker in the light theme; `#2a9d8f` is for backgrounds, borders and dots.
- Every icon button needs an `aria-label`. The end-to-end tests run axe in both themes and a 360 px overflow check.
- Before you finish, run `make check` from the repository root, and `make e2e` if you touched the chat, the setup or sign-in.
- After a dependency change, type-check with `npx tsc -b --force`: the incremental cache hides errors in packages.

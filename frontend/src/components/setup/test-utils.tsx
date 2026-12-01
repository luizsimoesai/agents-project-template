import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { createMemoryRouter, Outlet, RouterProvider } from "react-router"
import { SetupGate } from "@/components/auth/SetupGate"
import { SETUP_STATUS_KEY } from "@/lib/hooks/useSetup"
import type { SetupStatus } from "@/lib/types"

export function setupStatus(overrides: Partial<SetupStatus> = {}): SetupStatus {
  return {
    needs_admin: false,
    onboarding_status: "in_progress",
    onboarding_step: "providers",
    has_models: false,
    ...overrides,
  }
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

/**
 * Render `ui` at /setup with a pre-seeded status and stub destination routes.
 * `gate: true` wraps everything in SetupGate, which owns leaving /setup.
 */
export function renderSetup(
  ui: React.ReactElement,
  status?: SetupStatus,
  { gate = false }: { gate?: boolean } = {},
) {
  // staleTime: Infinity — the seeded status must not be refetched from the
  // network (a dev server on :2026 would answer). Invalidation still refetches.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  if (status) client.setQueryData(SETUP_STATUS_KEY, status)
  const children = [
    { path: "/setup", element: ui },
    { path: "/admin", element: <p>admin page</p> },
    { path: "/assistants", element: <p>assistants page</p> },
    { path: "/assistants/:id/threads", element: <p>chat page</p> },
  ]
  const router = createMemoryRouter(
    gate
      ? [{ element: <SetupGate><Outlet /></SetupGate>, children }]
      : children,
    { initialEntries: ["/setup"] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { client, router }
}

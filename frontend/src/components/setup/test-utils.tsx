import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { createMemoryRouter, RouterProvider } from "react-router"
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

/** Render `ui` at /setup with a pre-seeded status and an /admin stub route. */
export function renderSetup(ui: React.ReactElement, status?: SetupStatus) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (status) client.setQueryData(SETUP_STATUS_KEY, status)
  const router = createMemoryRouter(
    [
      { path: "/setup", element: ui },
      { path: "/admin", element: <p>admin page</p> },
      { path: "/assistants", element: <p>assistants page</p> },
      { path: "/assistants/:id/threads", element: <p>chat page</p> },
    ],
    { initialEntries: ["/setup"] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { client, router }
}

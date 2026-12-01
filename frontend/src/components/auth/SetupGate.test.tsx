import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router"
import { routes } from "@/router"
import { useAuthStore } from "@/lib/store/auth"
import type { SetupStatus } from "@/lib/types"

const WELCOME = "Welcome! Let's get your agent workspace ready."

const admin = {
  id: "1",
  name: "Ada",
  email: "ada@example.com",
  is_admin: true,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
}
const regular = { ...admin, id: "2", is_admin: false }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

function status(overrides: Partial<SetupStatus>): SetupStatus {
  return {
    needs_admin: false,
    onboarding_status: "done",
    onboarding_step: "summary",
    has_models: true,
    ...overrides,
  }
}

type Who = "guest" | typeof admin | typeof regular

function stub(setup: () => Promise<Response>, who: Who) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/setup/status")) return setup()
      if (url.endsWith("/auth/refresh")) {
        return who === "guest"
          ? json({ detail: "Refresh token cookie missing" }, 401)
          : json({ access_token: "tok", expires_in: 3600 })
      }
      if (url.endsWith("/auth/me")) return json(who)
      return json([])
    }),
  )
}

function renderAt(url: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  const visited: string[] = []
  router.subscribe((state) => visited.push(state.location.pathname))
  render(<RouterProvider router={router} />)
  return { router, visited }
}

describe("SetupGate", () => {
  beforeEach(() => useAuthStore.setState({ accessToken: null, user: null }))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each(["/", "/login", "/signup", "/nope", "/assistants"])(
    "sends %s to /setup while no account exists",
    async (url) => {
      stub(async () => json(status({ needs_admin: true, onboarding_status: "pending" })), "guest")
      const { router, visited } = renderAt(url)
      await screen.findByText(WELCOME)
      expect(router.state.location.pathname).toBe("/setup")
      expect(visited).not.toContain("/login")
    },
  )

  it("sends an admin with setup in progress back to /setup", async () => {
    stub(async () => json(status({ onboarding_status: "in_progress", onboarding_step: "providers" })), admin)
    const { router } = renderAt("/assistants")
    await screen.findByText(WELCOME)
    expect(router.state.location.pathname).toBe("/setup")
  })

  it("sends an admin who skipped setup to Admin, where Resume setup lives", async () => {
    stub(async () => json(status({ onboarding_status: "skipped" })), admin)
    const { router } = renderAt("/setup")
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"))
  })

  it.each([
    ["/setup?next=/assistants/a1/threads", "/assistants/a1/threads"],
    ["/setup?next=//evil.example", "/assistants"],
    ["/setup?next=https://evil.example", "/assistants"],
  ])("a finished setup on %s goes to %s", async (url, target) => {
    stub(async () => json(status({})), admin)
    const { router } = renderAt(url)
    await waitFor(() => expect(router.state.location.pathname).toBe(target))
  })

  it.each([
    ["an admin who finished setup", status({}), admin],
    ["a regular user", status({ onboarding_status: "in_progress" }), regular],
  ] as const)("sends %s away from /setup", async (_label, s, who) => {
    stub(async () => json(s), who)
    const { router } = renderAt("/setup")
    await waitFor(() => expect(router.state.location.pathname).toBe("/assistants"))
  })

  it("sends a guest on /setup to /login once an account exists", async () => {
    stub(async () => json(status({})), "guest")
    const { router } = renderAt("/setup")
    await screen.findByText("Welcome back")
    expect(router.state.location.pathname).toBe("/login")
  })

  it("lets a regular user use the app while an admin is mid-setup", async () => {
    stub(async () => json(status({ onboarding_status: "in_progress" })), regular)
    const { router } = renderAt("/profile")
    await screen.findByText("account details")
    expect(router.state.location.pathname).toBe("/profile")
  })

  it("opens signed-out routes when status never answers", async () => {
    stub(() => new Promise<Response>(() => {}), "guest")
    vi.useFakeTimers()
    const { router, visited } = renderAt("/assistants")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000)
    })
    vi.useRealTimers()
    await screen.findByText("Welcome back")
    expect(router.state.location.pathname).toBe("/login")
    expect(visited.filter((p) => p === "/login")).toHaveLength(1)
  })

  it("opens routes when the status request fails", async () => {
    stub(async () => json({ detail: "boom" }, 500), "guest")
    const { router } = renderAt("/assistants")
    await screen.findByText("Welcome back")
    expect(router.state.location.pathname).toBe("/login")
  })

  it("sends an admin mid-setup who signs in through /login to the wizard", async () => {
    // The login form stores the user (the gate redirects to /setup) and then
    // navigates to /assistants itself; the gate must win (spec §9.5: admin
    // created with make prod-create-admin, then signs in).
    stub(async () => json(status({ onboarding_status: "in_progress", onboarding_step: "providers" })), "guest")
    const fetchMock = vi.mocked(fetch)
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) =>
      String(input).endsWith("/auth/login")
        ? json({ access_token: "tok", expires_in: 3600 })
        : String(input).endsWith("/auth/me")
          ? json(admin)
          : base(input, init),
    )
    const { router } = renderAt("/login")
    await userEvent.type(await screen.findByLabelText("Email"), admin.email)
    await userEvent.type(screen.getByLabelText("Password", { exact: true } as never), "correct-horse-battery")
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }))

    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"))
    expect(await screen.findByRole("heading", { name: "Connect a model provider" })).toBeInTheDocument()
  })
})

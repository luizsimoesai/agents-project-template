import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import SetupPage from "./SetupPage"
import { json, renderSetup, setupStatus } from "@/components/setup/test-utils"
import { useAuthStore } from "@/lib/store/auth"

const ADMIN = { id: "1", name: "Ada", email: "ada@example.com", is_admin: true, is_active: true, created_at: "" }

afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ accessToken: null, user: null })
})

function current() {
  return document.querySelector('[aria-current="step"]')?.textContent
}

describe("SetupPage", () => {
  it("shows the welcome and the account step while no account exists", () => {
    renderSetup(<SetupPage />, setupStatus({ needs_admin: true, onboarding_status: "pending", onboarding_step: "account" }))
    expect(screen.getByText("Welcome! Let's get your agent workspace ready.")).toBeInTheDocument()
    expect(current()).toContain("Account")
    expect(screen.queryByRole("button", { name: "Skip setup" })).not.toBeInTheDocument()
  })

  it.each([
    ["providers", "Providers"],
    ["models", "Models"],
    ["assistant", "First assistant"],
  ] as const)("resumes on the saved %s step", (step, label) => {
    renderSetup(<SetupPage />, setupStatus({ onboarding_step: step }))
    expect(current()).toContain(label)
  })

  it("lists the four steps in order", () => {
    renderSetup(<SetupPage />, setupStatus())
    const items = screen.getAllByRole("listitem").map((li) => li.textContent)
    expect(items.join(" ")).toMatch(/Account.*Providers.*Models.*First assistant/)
  })

  it("Skip setup saves 'skipped' at the current step and opens Admin", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      json(
        setupStatus({
          onboarding_step: "models",
          onboarding_status: String(input).endsWith("/progress") ? "skipped" : "in_progress",
        }),
      ),
    )
    vi.stubGlobal("fetch", fetchMock)
    useAuthStore.setState({ accessToken: "tok", user: ADMIN })
    const { router } = renderSetup(<SetupPage />, setupStatus({ onboarding_step: "models" }), {
      gate: true,
    })
    await userEvent.click(screen.getByRole("button", { name: "Skip setup" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"))
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) =>
      String(u).endsWith("/api/v1/setup/progress"),
    )
    expect(call).toBeDefined()
    const [, init] = call!
    expect(JSON.parse(String(init.body))).toEqual({ status: "skipped", step: "models" })
  })

  it("Continue on Providers saves the Models step", async () => {
    const bodies: unknown[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith("/api/v1/providers")) {
          return json([
            { provider: "openai", source: "env", masked: "sk-…env1", base_url: null, status: "ok", editable: false },
          ])
        }
        if (url.endsWith("/setup/progress")) {
          bodies.push(JSON.parse(String(init?.body)))
          return json(setupStatus({ onboarding_step: "models" }))
        }
        if (url.endsWith("/setup/status")) return json(setupStatus())
        return json([])
      }),
    )
    renderSetup(<SetupPage />, setupStatus())
    await userEvent.click(await screen.findByRole("button", { name: "Continue" }))
    await waitFor(() => expect(bodies).toEqual([{ status: "in_progress", step: "models" }]))
    await waitFor(() => expect(current()).toContain("Models"))
  })

  it("Back on Models shows Providers without saving", async () => {
    const progress: unknown[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes("/setup/catalog")) return json([])
        if (url.endsWith("/api/v1/providers")) return json([])
        if (url.endsWith("/setup/progress")) progress.push(JSON.parse(String(init?.body)))
        if (url.endsWith("/setup/status")) return json(setupStatus({ onboarding_step: "models" }))
        return json([])
      }),
    )
    renderSetup(<SetupPage />, setupStatus({ onboarding_step: "models" }))
    await userEvent.click(await screen.findByRole("button", { name: "Back" }))
    expect(await screen.findByRole("heading", { name: "Connect a model provider" })).toBeInTheDocument()
    expect(current()).toContain("Providers")
    expect(progress).toEqual([])
  })

  it("skipping the assistant moves on to the summary", async () => {
    const progress: unknown[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith("/setup/progress")) {
          const body = JSON.parse(String(init?.body))
          progress.push(body)
          return json(setupStatus({ onboarding_step: body.step }))
        }
        if (url.endsWith("/setup/status")) return json(setupStatus({ onboarding_step: "assistant" }))
        return json([])
      }),
    )
    renderSetup(<SetupPage />, setupStatus({ onboarding_step: "assistant" }))
    await userEvent.click(await screen.findByRole("button", { name: "Skip for now" }))
    expect(await screen.findByRole("heading", { name: "You're all set" })).toBeInTheDocument()
    expect(progress).toEqual([{ status: "in_progress", step: "summary" }])
    expect(screen.queryByRole("button", { name: "Skip setup" })).not.toBeInTheDocument()
  })
})

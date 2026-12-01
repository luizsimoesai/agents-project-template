import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import SetupPage from "./SetupPage"
import { json, renderSetup, setupStatus } from "@/components/setup/test-utils"

afterEach(() => vi.unstubAllGlobals())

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
    const { router } = renderSetup(<SetupPage />, setupStatus({ onboarding_step: "models" }))
    await userEvent.click(screen.getByRole("button", { name: "Skip setup" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"))
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) =>
      String(u).endsWith("/api/v1/setup/progress"),
    )
    expect(call).toBeDefined()
    const [, init] = call!
    expect(JSON.parse(String(init.body))).toEqual({ status: "skipped", step: "models" })
  })
})

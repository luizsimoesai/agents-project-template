import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ResumeSetupBanner } from "./ResumeSetupBanner"
import { json, renderSetup, setupStatus } from "@/components/setup/test-utils"

afterEach(() => vi.unstubAllGlobals())

describe("ResumeSetupBanner", () => {
  it.each(["done", "in_progress"] as const)("is hidden when setup is %s", (s) => {
    vi.stubGlobal("fetch", vi.fn(async () => json(setupStatus({ onboarding_status: s }))))
    renderSetup(<ResumeSetupBanner />, setupStatus({ onboarding_status: s }))
    expect(screen.queryByRole("button", { name: "Resume setup" })).not.toBeInTheDocument()
  })

  it("resumes at the saved step and opens /setup", async () => {
    const skipped = setupStatus({ onboarding_status: "skipped", onboarding_step: "models" })
    const bodies: unknown[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith("/setup/progress")) {
          bodies.push(JSON.parse(String(init?.body)))
          return json({ ...skipped, onboarding_status: "in_progress" })
        }
        return json(skipped)
      }),
    )
    const { router } = renderSetup(<ResumeSetupBanner />, skipped)
    expect(screen.getByText(/Setup isn't finished/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Resume setup" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"))
    expect(bodies).toEqual([{ status: "in_progress", step: "models" }])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useAuthStore } from "@/lib/store/auth"
import { SummaryStep } from "./SummaryStep"
import { json, renderSetup, setupStatus } from "./test-utils"

const PROVIDERS = [
  { provider: "openai", source: "db", masked: "sk-…1234", base_url: null, status: "ok", editable: true },
  { provider: "anthropic", source: "env", masked: "sk-…env1", base_url: null, status: "ok", editable: false },
  { provider: "openrouter", source: "none", masked: null, base_url: null, status: "missing", editable: true },
]
const MODELS = [
  { id: "1", display_name: "GPT-6.2 Sol", model_id: "openai:gpt-6.2-sol", provider: "openai", description: null, base_url: null, is_active: true, is_default: true, created_at: "", updated_at: "" },
  { id: "2", display_name: "GPT-6 Luna", model_id: "openai:gpt-6-luna", provider: "openai", description: null, base_url: null, is_active: true, is_default: false, created_at: "", updated_at: "" },
]

let progress: unknown[] = []
beforeEach(() => {
  progress = []
  useAuthStore.setState({
    accessToken: "tok",
    user: { id: "1", name: "Ada", email: "ada@example.com", is_admin: true, is_active: true, created_at: "" },
  })
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith("/api/v1/providers")) return json(PROVIDERS)
      if (url.endsWith("/api/v1/models")) return json(MODELS)
      if (url.endsWith("/setup/progress")) {
        progress.push(JSON.parse(String(init?.body)))
        return json(setupStatus({ onboarding_status: "done", onboarding_step: "summary" }))
      }
      return json([])
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ accessToken: null, user: null })
})

describe("SummaryStep", () => {
  it("lists account, connected providers, models and the assistant", async () => {
    renderSetup(<SummaryStep assistant={{ id: "asst-1", name: "Helper" }} />)
    expect(screen.getByText("ada@example.com")).toBeInTheDocument()
    expect(await screen.findByText("OpenAI (saved)")).toBeInTheDocument()
    expect(screen.getByText("Anthropic (environment)")).toBeInTheDocument()
    expect(screen.queryByText(/OpenRouter/)).not.toBeInTheDocument()
    expect(await screen.findByText("GPT-6.2 Sol (default)")).toBeInTheDocument()
    expect(screen.getByText("Helper")).toBeInTheDocument()
  })

  it("marks setup done and opens the new assistant's chat", async () => {
    const { router } = renderSetup(
      <SummaryStep assistant={{ id: "asst-1", name: "Helper" }} />,
      setupStatus({ onboarding_step: "summary" }),
      { gate: true },
    )
    await userEvent.click(screen.getByRole("button", { name: "Start chatting" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/assistants/asst-1/threads"))
    expect(progress).toEqual([{ status: "done", step: "summary" }])
  })

  it("says when there is no assistant and goes to /assistants", async () => {
    const { router } = renderSetup(<SummaryStep />, setupStatus({ onboarding_step: "summary" }), {
      gate: true,
    })
    expect(screen.getByText("No assistant yet")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Start chatting" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/assistants"))
  })
})

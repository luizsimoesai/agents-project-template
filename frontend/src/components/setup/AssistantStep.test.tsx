import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AssistantStep } from "./AssistantStep"
import { json, renderSetup } from "./test-utils"

const MODELS = [
  { id: "1", display_name: "GPT-6.2 Sol", model_id: "openai:gpt-6.2-sol", provider: "openai", description: null, base_url: null, is_active: true, is_default: false, created_at: "", updated_at: "" },
  { id: "2", display_name: "GPT-6 Luna", model_id: "openai:gpt-6-luna", provider: "openai", description: null, base_url: null, is_active: true, is_default: true, created_at: "", updated_at: "" },
]

afterEach(() => vi.unstubAllGlobals())

function stub() {
  const posted: Record<string, unknown>[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith("/api/v1/models")) return json(MODELS)
      if (url.endsWith("/assistants") && init?.method === "POST") {
        posted.push(JSON.parse(String(init.body)))
        return json({ assistant_id: "asst-1", name: "Helper" })
      }
      return json([])
    }),
  )
  return posted
}

describe("AssistantStep", () => {
  it("describes each agent type", () => {
    stub()
    renderSetup(<AssistantStep onDone={vi.fn()} />)
    expect(screen.getByRole("radio", { name: /Quick Assistant/ })).toBeChecked()
    expect(screen.getByText(/Plans complex tasks step by step/)).toBeInTheDocument()
  })

  it("creates the assistant with the default model preselected", async () => {
    const posted = stub()
    const onDone = vi.fn()
    renderSetup(<AssistantStep onDone={onDone} />)
    await screen.findAllByText("GPT-6 Luna")
    await userEvent.type(screen.getByLabelText("Name"), "Helper")
    await userEvent.click(screen.getByRole("button", { name: "Create assistant" }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ id: "asst-1", name: "Helper" }))
    const body = posted[0]!
    expect(body.graph_id).toBe("basic_agent")
    // Aegra rejects configurable + context together; the model lives in context.
    expect(body.config).toBeUndefined()
    expect((body.context as Record<string, unknown>).model).toBe("openai:gpt-6-luna")
  })

  it("can be skipped", async () => {
    const posted = stub()
    const onDone = vi.fn()
    renderSetup(<AssistantStep onDone={onDone} />)
    await userEvent.click(screen.getByRole("button", { name: "Skip for now" }))
    expect(onDone).toHaveBeenCalledWith(undefined)
    expect(posted).toHaveLength(0)
  })
})

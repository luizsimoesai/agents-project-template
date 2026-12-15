import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ModelsStep } from "./ModelsStep"
import { json, renderSetup } from "./test-utils"

const CATALOG = [
  { model_id: "openai:gpt-6.2-sol", display_name: "GPT-6.2 Sol", provider: "openai", description: "Flagship", is_default: true, already_added: false },
  { model_id: "openai:gpt-6-luna", display_name: "GPT-6 Luna", provider: "openai", description: null, is_default: false, already_added: true },
]

afterEach(() => vi.unstubAllGlobals())

function stub(catalog = CATALOG) {
  const posted: unknown[] = []
  const urls: string[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      urls.push(url)
      if (url.includes("/setup/catalog")) return json(catalog)
      if (url.endsWith("/setup/models")) {
        posted.push(JSON.parse(String(init?.body)))
        return json([])
      }
      return json([])
    }),
  )
  return { posted, urls }
}

describe("ModelsStep", () => {
  it("pre-checks every model and preselects the catalogue default", async () => {
    stub()
    renderSetup(<ModelsStep onDone={vi.fn()} onBack={vi.fn()} />)
    expect(await screen.findByRole("checkbox", { name: "GPT-6 Luna" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "GPT-6.2 Sol" })).toBeChecked()
    expect(screen.getByRole("radio", { name: "Make GPT-6.2 Sol the default" })).toBeChecked()
  })

  it("saves the selection with the chosen default, then continues", async () => {
    const { posted } = stub()
    const onDone = vi.fn()
    renderSetup(<ModelsStep onDone={onDone} onBack={vi.fn()} />)
    await userEvent.click(await screen.findByRole("radio", { name: "Make GPT-6 Luna the default" }))
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const body = posted[0] as { models: { model_id: string }[]; default_model_id: string }
    expect(body.default_model_id).toBe("openai:gpt-6-luna")
    expect(body.models.map((m) => m.model_id)).toEqual(["openai:gpt-6.2-sol", "openai:gpt-6-luna"])
  })

  it("moves the default when its model is unchecked", async () => {
    const { posted } = stub()
    renderSetup(<ModelsStep onDone={vi.fn()} onBack={vi.fn()} />)
    await userEvent.click(await screen.findByRole("checkbox", { name: "GPT-6.2 Sol" }))
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect((posted[0] as { default_model_id: string }).default_model_id).toBe("openai:gpt-6-luna")
  })

  it("requires at least one model", async () => {
    const { posted } = stub()
    renderSetup(<ModelsStep onDone={vi.fn()} onBack={vi.fn()} />)
    await userEvent.click(await screen.findByRole("checkbox", { name: "GPT-6.2 Sol" }))
    await userEvent.click(screen.getByRole("checkbox", { name: "GPT-6 Luna" }))
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    const error = await screen.findByText("Select at least one model.")
    expect(screen.getByRole("group", { name: "Models" }).getAttribute("aria-describedby")).toContain(error.id)
    expect(posted).toHaveLength(0)
  })

  it("asks for the Ollama model in the catalogue request", async () => {
    const { urls } = stub()
    renderSetup(<ModelsStep ollamaModel="llama3.2" onDone={vi.fn()} onBack={vi.fn()} />)
    await screen.findByRole("checkbox", { name: "GPT-6 Luna" })
    expect(urls.some((u) => u.includes("ollama_model=llama3.2"))).toBe(true)
  })

  it("explains an empty catalogue and offers Back", async () => {
    stub([])
    const onBack = vi.fn()
    renderSetup(<ModelsStep onDone={vi.fn()} onBack={onBack} />)
    expect(await screen.findByText(/No models are available/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Back" }))
    expect(onBack).toHaveBeenCalled()
  })
})

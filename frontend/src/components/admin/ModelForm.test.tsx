import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ModelForm } from "./ModelForm"
import { json, renderSetup } from "@/components/setup/test-utils"
import type { ModelRead } from "@/lib/types"

const OLLAMA: ModelRead = {
  id: "1", display_name: "Qwen", model_id: "ollama:qwen", provider: "ollama",
  description: null, base_url: null, context_window: 16384, is_active: true, is_default: false,
  created_at: "", updated_at: "",
}

function renderForm() {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json(OLLAMA))
  vi.stubGlobal("fetch", fetchMock)
  renderSetup(<ModelForm open onClose={() => {}} model={OLLAMA} />)
  const saved = () => {
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")
    return call && JSON.parse(String(call[1]?.body))
  }
  return { saved }
}

afterEach(() => vi.unstubAllGlobals())

describe("ModelForm context_window", () => {
  it("shows the saved value and sends a new one as a number", async () => {
    const { saved } = renderForm()
    const field = await screen.findByLabelText("context_window")
    expect(field).toHaveValue("16384")

    await userEvent.clear(field)
    await userEvent.type(field, "8192")
    await userEvent.click(screen.getByRole("button", { name: "save" }))

    await waitFor(() => expect(saved()).toMatchObject({ context_window: 8192 }))
  })

  it("clears the value when the field is emptied", async () => {
    const { saved } = renderForm()
    await userEvent.clear(await screen.findByLabelText("context_window"))
    await userEvent.click(screen.getByRole("button", { name: "save" }))

    await waitFor(() => expect(saved()).toMatchObject({ context_window: null }))
  })

  it("refuses a value the server would refuse", async () => {
    const { saved } = renderForm()
    const field = await screen.findByLabelText("context_window")
    await userEvent.clear(field)
    await userEvent.type(field, "512")
    await userEvent.click(screen.getByRole("button", { name: "save" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("from 1024")
    expect(saved()).toBeUndefined()
  })
})

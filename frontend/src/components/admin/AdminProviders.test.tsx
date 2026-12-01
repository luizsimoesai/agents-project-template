import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AdminProviders } from "./AdminProviders"
import { json, renderSetup } from "@/components/setup/test-utils"

afterEach(() => vi.unstubAllGlobals())

const PROVIDERS = [
  { provider: "openai", source: "db", masked: "sk-…1234", base_url: null, status: "ok", editable: true },
  { provider: "anthropic", source: "env", masked: "sk-…env1", base_url: null, status: "ok", editable: false },
]

describe("AdminProviders", () => {
  it("warns to back up the encryption key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(PROVIDERS)))
    renderSetup(<AdminProviders />)
    expect(
      screen.getByText(
        "Keep a copy of SECRETS_ENCRYPTION_KEY. Without it, stored keys cannot be decrypted.",
      ),
    ).toBeInTheDocument()
    expect(await screen.findByText("sk-…1234")).toBeInTheDocument()
  })

  it("changing or removing a key asks for the password", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(PROVIDERS)))
    renderSetup(<AdminProviders />)
    const openai = await screen.findByRole("group", { name: "OpenAI" })
    await userEvent.type(within(openai).getByLabelText("API key"), "sk-new-key-5678")
    await userEvent.click(within(openai).getByRole("button", { name: "Save" }))
    expect(await screen.findByRole("dialog", { name: "Confirm your password" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await userEvent.click(within(openai).getByRole("button", { name: "Remove" }))
    expect(await screen.findByRole("dialog", { name: "Confirm your password" })).toBeInTheDocument()
  })

  it("does not ask for an Ollama model name outside the wizard", async () => {
    const ollama = { provider: "ollama", source: "db", masked: null, base_url: "http://localhost:11434", status: "ok", editable: true }
    vi.stubGlobal("fetch", vi.fn(async () => json([ollama])))
    renderSetup(<AdminProviders />)
    const card = await screen.findByRole("group", { name: "Ollama" })
    expect(within(card).getByLabelText("Server URL")).toBeInTheDocument()
    expect(within(card).queryByLabelText("Model name")).not.toBeInTheDocument()
  })
})

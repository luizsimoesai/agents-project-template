import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { setupServer } from "msw/node"
import { API_URL } from "@/lib/api/client"
import type { ProviderStatus } from "@/lib/types"
import { ProvidersStep } from "./ProvidersStep"
import { renderSetup } from "./test-utils"

const BASE = `${API_URL}/api/v1/providers`

function provider(name: ProviderStatus["provider"], extra: Partial<ProviderStatus> = {}): ProviderStatus {
  return { provider: name, source: "none", masked: null, base_url: null, status: "missing", editable: true, ...extra }
}

let providers: ProviderStatus[] = []
const server = setupServer(
  http.get(BASE, () => HttpResponse.json(providers)),
  http.put(`${BASE}/:name`, async ({ request, params }) => {
    const body = (await request.json()) as { current_password: string; api_key?: string }
    if (body.current_password !== "correct-horse-battery") {
      return HttpResponse.json({ detail: "Password confirmation failed" }, { status: 403 })
    }
    const saved = provider(params.name as ProviderStatus["provider"], {
      source: "db",
      status: "ok",
      masked: `sk-…${body.api_key?.slice(-4)}`,
    })
    providers = providers.map((p) => (p.provider === saved.provider ? saved : p))
    return HttpResponse.json(saved)
  }),
  http.post(`${BASE}/:name/test`, async ({ request }) => {
    const body = (await request.json()) as { api_key?: string }
    return HttpResponse.json(
      body.api_key === "sk-good-key" ? { ok: true, error: null } : { ok: false, error: "Invalid API key" },
    )
  }),
)
beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function card(name: string) {
  return screen.getByRole("group", { name })
}

describe("ProvidersStep", () => {
  it("blocks Continue with an error linked to the provider group", async () => {
    providers = [provider("anthropic"), provider("openai"), provider("openrouter"), provider("ollama")]
    renderSetup(<ProvidersStep onContinue={vi.fn()} />)
    const error = await screen.findByText("Connect at least one provider to continue.")
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled()
    expect(screen.getByRole("group", { name: "Model providers" }).getAttribute("aria-describedby")).toContain(
      error.id,
    )
  })

  it("shows env providers read-only and lets you continue", async () => {
    providers = [provider("anthropic", { source: "env", status: "ok", masked: "sk-…env1", editable: false })]
    const onContinue = vi.fn()
    renderSetup(<ProvidersStep onContinue={onContinue} />)
    const anthropic = await screen.findByRole("group", { name: "Anthropic" })
    expect(within(anthropic).getByText("Configured via environment")).toBeInTheDocument()
    expect(within(anthropic).queryByRole("textbox")).not.toBeInTheDocument()
    expect(within(anthropic).queryByLabelText("API key")).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Continue" }))
    expect(onContinue).toHaveBeenCalled()
  })

  it("tests a key and reports the result", async () => {
    providers = [provider("openai")]
    renderSetup(<ProvidersStep onContinue={vi.fn()} />)
    await screen.findByRole("group", { name: "OpenAI" })
    await userEvent.type(within(card("OpenAI")).getByLabelText("API key"), "sk-bad")
    await userEvent.click(within(card("OpenAI")).getByRole("button", { name: "Test connection" }))
    expect(await within(card("OpenAI")).findByRole("status")).toHaveTextContent("Invalid API key")
    await userEvent.clear(within(card("OpenAI")).getByLabelText("API key"))
    await userEvent.type(within(card("OpenAI")).getByLabelText("API key"), "sk-good-key")
    await userEvent.click(within(card("OpenAI")).getByRole("button", { name: "Test connection" }))
    await waitFor(() => expect(within(card("OpenAI")).getByRole("status")).toHaveTextContent("Connected"))
  })

  it("saving asks for the password, keeps the dialog on a wrong one, then shows the masked key", async () => {
    providers = [provider("openai")]
    renderSetup(<ProvidersStep onContinue={vi.fn()} />)
    await screen.findByRole("group", { name: "OpenAI" })
    await userEvent.type(within(card("OpenAI")).getByLabelText("API key"), "sk-proj-abcd1234")
    await userEvent.click(within(card("OpenAI")).getByRole("button", { name: "Save" }))

    const dialog = await screen.findByRole("dialog", { name: "Confirm your password" })
    await userEvent.type(within(dialog).getByLabelText("Current password"), "wrong-password-1")
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm" }))
    expect(await within(dialog).findByText("Password confirmation failed")).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText("Current password"))
    await userEvent.type(within(dialog).getByLabelText("Current password"), "correct-horse-battery")
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(await within(card("OpenAI")).findByText("sk-…1234")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled()
  })

  it("flags an undecryptable credential", async () => {
    providers = [provider("openai", { source: "db", status: "undecryptable", masked: "…1234" })]
    renderSetup(<ProvidersStep onContinue={vi.fn()} />)
    expect(await screen.findByText("Credential cannot be decrypted, re-enter it.")).toBeInTheDocument()
  })

  it("prefills the Ollama URL and passes the model name on", async () => {
    providers = [provider("ollama", { source: "db", status: "ok", base_url: "http://localhost:11434" })]
    const onContinue = vi.fn()
    renderSetup(<ProvidersStep onContinue={onContinue} />)
    const ollama = await screen.findByRole("group", { name: "Ollama" })
    expect(within(ollama).getByLabelText("Server URL")).toHaveValue("http://localhost:11434")
    await userEvent.type(within(ollama).getByLabelText("Model name"), "llama3.2")
    await userEvent.click(screen.getByRole("button", { name: "Continue" }))
    expect(onContinue).toHaveBeenCalledWith("llama3.2")
  })
})

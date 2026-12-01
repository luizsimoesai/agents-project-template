import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { AssistantForm } from "./AssistantForm"

afterEach(() => vi.unstubAllGlobals())

function renderForm(onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AssistantForm open onClose={onClose} />
    </QueryClientProvider>,
  )
  return onClose
}

describe("AssistantForm (dialog)", () => {
  it("creates an assistant with the chosen type, prompt and a client_id", async () => {
    const bodies: Record<string, unknown>[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") bodies.push(JSON.parse(String(init.body)))
        return new Response(JSON.stringify({ assistant_id: "a1" }), { status: 200 })
      }),
    )
    const onClose = renderForm()
    await userEvent.click(screen.getByRole("radio", { name: /Research Assistant/ }))
    await userEvent.type(screen.getByLabelText("Name"), "Scout")
    await userEvent.type(screen.getByLabelText("System prompt"), "Be brief.")
    await userEvent.click(screen.getByRole("button", { name: "save" }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const body = bodies[0]!
    expect(body.name).toBe("Scout")
    expect(body.graph_id).toBe("deep_agent")
    const context = body.context as Record<string, unknown>
    expect(context.system_prompt).toBe("Be brief.")
    expect(typeof context.client_id).toBe("string")
    expect(body.config).toBeUndefined()
  })

  it("requires a name", async () => {
    renderForm()
    await userEvent.click(screen.getByRole("button", { name: "save" }))
    expect(await screen.findByText("Name is required")).toBeInTheDocument()
  })
})

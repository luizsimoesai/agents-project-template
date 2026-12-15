import { afterEach, describe, expect, it, vi } from "vitest"
import { screen, within } from "@testing-library/react"
import { AdminModelTable } from "./AdminModelTable"
import { json, renderSetup } from "@/components/setup/test-utils"

const BASE = {
  description: null, base_url: null, is_active: true, is_default: false,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", retirement: null,
}
const CURRENT = { ...BASE, id: "1", display_name: "Current", model_id: "openai:gpt-6-luna", provider: "openai" }
const RETIRING = {
  ...BASE, id: "2", display_name: "Old", model_id: "openai:gpt-4o", provider: "openai",
  retirement: {
    date: "2027-01-14", replacement: "gpt-6-luna", shut_down: false,
    source: "https://developers.openai.com/api/docs/deprecations",
  },
}

function renderWith(models: unknown[], usage: unknown[] = []) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) =>
    json(String(input).endsWith("/retiring-usage") ? usage : models),
  )
  vi.stubGlobal("fetch", fetchMock)
  renderSetup(<AdminModelTable />)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe("AdminModelTable", () => {
  it("warns about a saved model with an announced shutdown, and changes nothing", async () => {
    const fetchMock = renderWith([CURRENT, RETIRING])

    const notice = await screen.findByRole("region", { name: "Model shutdowns" })
    expect(notice).toHaveTextContent("openai:gpt-4o: Shuts down Jan 14, 2027")
    expect(notice).toHaveTextContent("gpt-6-luna")
    expect(within(notice).getByRole("link", { name: "announcement" })).toHaveAttribute(
      "href", RETIRING.retirement.source,
    )
    expect(within(screen.getByRole("row", { name: /Old/ })).getByText("Shuts down Jan 14, 2027")).toBeInTheDocument()
    expect(within(screen.getByRole("row", { name: /Current/ })).queryByText(/Shuts? down/)).toBeNull()
    expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true)
  })

  it("counts the assistants on a retiring model, also when it left the catalogue", async () => {
    const usage = (model_id: string, assistants: number) => ({
      model_id, assistants, retirement: RETIRING.retirement,
    })
    renderWith(
      [CURRENT, { ...RETIRING, model_id: "openai/gpt-4o" }],
      [usage("openai:gpt-4o", 3), usage("openai:gpt-4.1", 1)],
    )

    const items = within(await screen.findByRole("region", { name: "Model shutdowns" }))
    await items.findByText(/3 assistants use it/)
    const rows = items.getAllByRole("listitem").map((li) => li.textContent)
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r?.startsWith("openai:gpt-4o:"))).toContain("3 assistants use it.")
    expect(rows.find((r) => r?.startsWith("openai:gpt-4.1:"))).toContain("1 assistant uses it.")
  })

  it("says when no assistant uses it", async () => {
    renderWith([RETIRING])
    expect(await screen.findByText(/No assistant uses it/)).toBeInTheDocument()
  })

  it("uses the past tense after the date", async () => {
    renderWith([{ ...RETIRING, retirement: { ...RETIRING.retirement, shut_down: true } }])
    expect(await screen.findByRole("region", { name: "Model shutdowns" })).toHaveTextContent(
      "openai:gpt-4o: Shut down Jan 14, 2027",
    )
  })

  it("shows no warning otherwise", async () => {
    renderWith([CURRENT])
    await screen.findByText("Current")
    expect(screen.queryByRole("region", { name: "Model shutdowns" })).toBeNull()
  })
})

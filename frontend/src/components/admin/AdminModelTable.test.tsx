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

function renderWith(models: unknown[]) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json(models))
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

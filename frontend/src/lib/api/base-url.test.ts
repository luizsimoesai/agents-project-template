import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("resolveBase", () => {
  it("keeps absolute URLs and strips a trailing slash", async () => {
    const { resolveBase } = await import("./client")
    expect(resolveBase("https://api.example.com/")).toBe("https://api.example.com")
    expect(resolveBase("http://localhost:2026")).toBe("http://localhost:2026")
  })

  it("resolves empty and relative values against the page origin", async () => {
    const { resolveBase } = await import("./client")
    expect(resolveBase("")).toBe(window.location.origin)
    expect(resolveBase("/langgraph/")).toBe(`${window.location.origin}/langgraph`)
  })
})

describe("base URLs", () => {
  it("LangGraph defaults to the API URL", async () => {
    vi.stubEnv("VITE_API_URL", "http://localhost:2026")
    vi.stubEnv("VITE_LANGGRAPH_URL", undefined as unknown as string)
    const { API_URL, LANGGRAPH_URL } = await import("./client")
    expect(LANGGRAPH_URL).toBe(API_URL)
  })

  it("threads and assistants go to the LangGraph base, REST to the API", async () => {
    vi.stubEnv("VITE_API_URL", "")
    vi.stubEnv("VITE_LANGGRAPH_URL", "/langgraph")
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    const { fetchAssistants } = await import("./assistants")
    const { apiClient } = await import("./client")
    await fetchAssistants()
    await apiClient("/api/v1/models")
    const urls = fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))
    expect(urls[0]).toBe(`${window.location.origin}/langgraph/assistants`)
    expect(urls[1]).toBe(`${window.location.origin}/api/v1/models`)
  })
})

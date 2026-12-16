import { beforeEach, describe, expect, it, vi } from "vitest"
import { useAuthStore } from "@/lib/store/auth"
import { langgraphClient } from "./langgraph"

const USER = {
  id: "1", name: "Alice", email: "alice@example.com",
  is_admin: false, is_active: true, created_at: "2026-01-01T00:00:00Z",
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function sse() {
  return new Response('event: values\ndata: {"messages":[]}\n\n', {
    headers: { "Content-Type": "text/event-stream" },
  })
}

/** A server where only `valid` is accepted and a refresh hands out "fresh". */
function server({ valid, refresh = true }: { valid: string; refresh?: boolean }) {
  const runs: RequestInit[] = []
  let refreshes = 0
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input)
    if (url.endsWith("/auth/refresh")) {
      refreshes++
      return refresh ? json({ access_token: "fresh" }) : json({}, 401)
    }
    if (url.endsWith("/auth/me")) return json(USER)
    runs.push(init)
    const { Authorization } = init.headers as Record<string, string>
    return Authorization === `Bearer ${valid}` ? sse() : json({ detail: "expired" }, 401)
  }))
  return { runs, refreshes: () => refreshes }
}

async function run() {
  const events = []
  const stream = langgraphClient.runs.stream("t1", "a1", { input: { messages: [] } })
  for await (const event of stream) events.push(event.event)
  return events
}

beforeEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ accessToken: "old", user: USER })
})

describe("langgraphClient", () => {
  it("sends the current token from the store, and no API key", async () => {
    const api = server({ valid: "old" })
    expect(await run()).toEqual(["values"])
    const headers = api.runs[0]!.headers as Record<string, string>
    expect(headers.Authorization).toBe("Bearer old")
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain("x-api-key")

    useAuthStore.setState({ accessToken: "newer" })
    server({ valid: "newer" })
    expect(await run()).toEqual(["values"])
  })

  it("renews an expired token once for simultaneous runs and repeats them", async () => {
    const api = server({ valid: "fresh" })
    expect(await Promise.all([run(), run()])).toEqual([["values"], ["values"]])
    expect(api.refreshes()).toBe(1)
    expect(api.runs).toHaveLength(4)
    expect(api.runs[2]!.body).toEqual(api.runs[0]!.body)
  })

  it("ends the session when it cannot be renewed", async () => {
    const api = server({ valid: "fresh", refresh: false })
    vi.stubGlobal("location", { href: "", origin: "http://localhost" })
    await expect(run()).rejects.toThrow("Authentication required")
    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(window.location.href).toBe("/login")
    expect(api.runs).toHaveLength(1)
  })
})

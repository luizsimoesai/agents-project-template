import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { http, HttpResponse } from "msw"
import { setupServer } from "msw/node"
import { API_URL } from "./client"
import { deleteProvider, fetchProviders, saveProvider, testProvider } from "./providers"

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: "error" }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const BASE = `${API_URL}/api/v1/providers`

describe("providers API", () => {
  it("fetchProviders GETs the list", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([{ provider: "openai" }])))
    expect(await fetchProviders()).toEqual([{ provider: "openai" }])
  })

  it("saveProvider PUTs snake_case with current_password", async () => {
    let body: unknown
    server.use(
      http.put(`${BASE}/openai`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ provider: "openai" })
      }),
    )
    await saveProvider("openai", { apiKey: "sk-1", currentPassword: "correct-horse-battery" })
    expect(body).toEqual({ api_key: "sk-1", current_password: "correct-horse-battery" })
  })

  it("saveProvider sends base_url for ollama", async () => {
    let body: unknown
    server.use(
      http.put(`${BASE}/ollama`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ provider: "ollama" })
      }),
    )
    await saveProvider("ollama", {
      baseUrl: "http://localhost:11434",
      currentPassword: "correct-horse-battery",
    })
    expect(body).toEqual({
      base_url: "http://localhost:11434",
      current_password: "correct-horse-battery",
    })
  })

  it("deleteProvider sends current_password in a DELETE body", async () => {
    let body: unknown
    server.use(
      http.delete(`${BASE}/openai`, async ({ request }) => {
        body = await request.json()
        return new HttpResponse(null, { status: 204 })
      }),
    )
    await deleteProvider("openai", "correct-horse-battery")
    expect(body).toEqual({ current_password: "correct-horse-battery" })
  })

  it("testProvider POSTs the candidate key", async () => {
    let body: unknown
    server.use(
      http.post(`${BASE}/openai/test`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ ok: false, error: "Invalid API key" })
      }),
    )
    expect(await testProvider("openai", { apiKey: "sk-x" })).toEqual({
      ok: false,
      error: "Invalid API key",
    })
    expect(body).toEqual({ api_key: "sk-x" })
  })

  it("403 detail surfaces", async () => {
    server.use(
      http.put(`${BASE}/openai`, () =>
        HttpResponse.json({ detail: "Password confirmation failed" }, { status: 403 }),
      ),
    )
    await expect(
      saveProvider("openai", { apiKey: "sk-1", currentPassword: "wrong-password-1" }),
    ).rejects.toThrow("Password confirmation failed")
  })
})

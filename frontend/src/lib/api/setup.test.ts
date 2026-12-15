import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { http, HttpResponse } from "msw"
import { setupServer } from "msw/node"
import { API_URL } from "./client"
import { applyModels, fetchCatalog, fetchSetupStatus, updateProgress } from "./setup"
import { useAuthStore } from "@/lib/store/auth"

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: "error" }))
afterEach(() => {
  server.resetHandlers()
  useAuthStore.setState({ accessToken: null, user: null })
})
afterAll(() => server.close())

const STATUS = {
  needs_admin: true,
  onboarding_status: "pending",
  onboarding_step: "account",
  has_models: false,
}

describe("setup API", () => {
  it("fetchSetupStatus is unauthenticated and sends cookies", async () => {
    useAuthStore.setState({ accessToken: "tok", user: null })
    let auth: string | null = "unset"
    server.use(
      http.get(`${API_URL}/api/v1/setup/status`, ({ request }) => {
        auth = request.headers.get("authorization")
        return HttpResponse.json(STATUS)
      }),
    )
    expect(await fetchSetupStatus()).toEqual(STATUS)
    expect(auth).toBeNull()
  })

  it("updateProgress PATCHes status and step", async () => {
    let body: unknown
    server.use(
      http.patch(`${API_URL}/api/v1/setup/progress`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ ...STATUS, onboarding_status: "skipped" })
      }),
    )
    await updateProgress("skipped", "models")
    expect(body).toEqual({ status: "skipped", step: "models" })
  })

  it("fetchCatalog passes ollama_model when given", async () => {
    let url = ""
    server.use(
      http.get(`${API_URL}/api/v1/setup/catalog`, ({ request }) => {
        url = request.url
        return HttpResponse.json([])
      }),
    )
    await fetchCatalog("llama3.2")
    expect(new URL(url).searchParams.get("ollama_model")).toBe("llama3.2")
    await fetchCatalog()
    expect(new URL(url).searchParams.has("ollama_model")).toBe(false)
  })

  it("applyModels sends snake_case body", async () => {
    let body: unknown
    server.use(
      http.post(`${API_URL}/api/v1/setup/models`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json([])
      }),
    )
    const models = [{ model_id: "openai:gpt-6.2-sol", display_name: "GPT-6.2 Sol", provider: "openai" }]
    await applyModels(models, "openai:gpt-6.2-sol")
    expect(body).toEqual({ models, default_model_id: "openai:gpt-6.2-sol" })
  })

  it("surfaces backend detail on error", async () => {
    server.use(
      http.patch(`${API_URL}/api/v1/setup/progress`, () =>
        HttpResponse.json({ detail: "Invalid onboarding transition" }, { status: 409 }),
      ),
    )
    await expect(updateProgress("done", "summary")).rejects.toThrow(
      "Invalid onboarding transition",
    )
  })
})

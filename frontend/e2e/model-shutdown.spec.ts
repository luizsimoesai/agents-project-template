import { createServer } from "node:http"
import { expect, request, test } from "@playwright/test"
import { FAKE_OPENAI_PORT } from "../playwright.config"
import { query, resetDatabase } from "./support/db"
import { ADMIN, completeSetup, login } from "./support/flows"

const API = "http://127.0.0.1:2126"

async function signIn(email: string, password: string) {
  const guest = await request.newContext({ baseURL: API })
  const { access_token } = await (await guest.post("/api/v1/auth/login", { data: { email, password } })).json()
  await guest.dispose()
  return request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${access_token}` } })
}

test.beforeEach(() => resetDatabase())

test("the admin sees how many assistants use a model being shut down", async ({ page }) => {
  await completeSetup(page)
  query(`INSERT INTO llm_models (display_name, model_id, provider, is_active, is_default)
         VALUES ('Old', 'openai:gpt-4o', 'openai', true, false)`)
  const user = { name: "Uma User", email: "uma@example.com", password: ADMIN.password }
  const guest = await request.newContext({ baseURL: API })
  expect((await guest.post("/api/v1/auth/register", { data: user })).status()).toBe(201)
  await guest.dispose()

  // One assistant each: the count covers every user.
  const admin = await signIn(ADMIN.email, ADMIN.password)
  const uma = await signIn(user.email, user.password)
  for (const [who, model] of [[admin, "openai:gpt-4o"], [uma, "openai/gpt-4o"]] as const) {
    const created = await who.post("/assistants", {
      data: { graph_id: "basic_agent", name: "Secret name", context: { model, client_id: model } },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
  }
  expect((await uma.get("/api/v1/models/retiring-usage")).status()).toBe(403)
  const body = await (await admin.get("/api/v1/models/retiring-usage")).text()
  expect(body).not.toContain("Secret name")
  await admin.dispose()
  await uma.dispose()

  // The API sign-in above rotated the browser's session away.
  await login(page, ADMIN.email, ADMIN.password)
  await page.goto("/admin")
  await page.getByRole("tab", { name: /models/i }).click()
  const notice = page.getByRole("region", { name: "Model shutdowns" })
  await expect(notice).toContainText("openai:gpt-4o: Shut")
  await expect(notice).toContainText("2 assistants use it.")
})

test("the chat names a model that was shut down and its replacement", async ({ page }) => {
  // The answer OpenAI gives for a model that no longer exists.
  const openai = createServer((req, res) => {
    req.resume()
    res.writeHead(404, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: { message: "The model does not exist", code: "model_not_found" } }))
  })
  await new Promise<void>((resolve) => openai.listen(FAKE_OPENAI_PORT, "127.0.0.1", resolve))
  try {
    await completeSetup(page)
    const admin = await signIn(ADMIN.email, ADMIN.password)
    const saved = await admin.put("/api/v1/providers/openai", {
      data: { api_key: "sk-test-key-0001", current_password: ADMIN.password },
    })
    expect(saved.status(), await saved.text()).toBe(200)
    await admin.dispose()
    // Shut down on 2026-10-23. The default, so a new conversation starts with it.
    query(`UPDATE llm_models SET is_default = false;
           INSERT INTO llm_models (display_name, model_id, provider, is_active, is_default)
           VALUES ('GPT-4', 'openai:gpt-4', 'openai', true, true)`)
    query(`UPDATE assistant SET context = jsonb_set(context, '{model}', '"openai:gpt-4"') WHERE name = 'E2E Helper'`)

    await login(page, ADMIN.email, ADMIN.password)
    await page.getByText("E2E Helper").first().click()
    await page.getByRole("textbox").fill("Hello")
    await page.getByRole("textbox").press("Enter")

    const alert = page.getByRole("alert")
    await expect(alert).toContainText("openai:gpt-4 was shut down by its provider on Oct 23, 2026")
    await expect(alert).toContainText("the provider suggests gpt-5.6-sol")

    // With a model of the same line in the catalogue, that one is suggested.
    query(`INSERT INTO llm_models (display_name, model_id, provider, is_active, is_default)
           VALUES ('GPT-6.2 Sol', 'openai:gpt-6.2-sol', 'openai', true, false)`)
    await page.reload()
    await page.getByRole("textbox").fill("Hello again")
    await page.getByRole("textbox").press("Enter")
    await expect(alert).toContainText("we suggest openai:gpt-6.2-sol")
  } finally {
    openai.close()
  }
})

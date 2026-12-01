import { expect, test, type Locator, type Page } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { ADMIN, confirmPassword, fakeCard } from "./support/flows"

// Regenerates the README screenshots (make screenshots). Not part of make e2e:
// it needs a local Ollama with a chat model, so the chat shows a real reply.
const OUT = "../assets/screenshots"
const OLLAMA_URL = process.env.SCREENSHOT_OLLAMA_URL ?? "http://localhost:11434"
const MODEL = process.env.SCREENSHOT_MODEL ?? "qwen3.5:0.8b"
// Looks like a key, is not one. Only its masked form ends up on screen.
const DEMO_ANTHROPIC_KEY = "sk-ant-api03-readme-screenshot-only-a1b2"
const QUESTION = "In one short paragraph, what is LangGraph good for?"

test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 (make screenshots)")
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: "dark" })

async function shot(page: Page, name: string, { fullPage = false } = {}) {
  // The fake provider exists only in the test stack; keep it out of the pictures.
  await hide(fakeCard(page))
  await page.waitForTimeout(300) // let transitions settle
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage })
}

async function hide(locator: Locator) {
  for (const el of await locator.all()) await el.evaluate((n: HTMLElement) => (n.style.display = "none"))
}

test("README screenshots", async ({ page, browser, request }) => {
  test.setTimeout(300_000)
  const tags = await request.get(`${OLLAMA_URL}/api/tags`).catch(() => null)
  test.skip(!tags?.ok(), `Ollama is not reachable at ${OLLAMA_URL}`)

  await resetDatabase()

  // 1. Account
  await page.goto("/setup")
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
  await page.getByLabel("Name").fill(ADMIN.name)
  await page.getByLabel("Email").fill(ADMIN.email)
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password)
  await page.getByLabel("Confirm password").fill(ADMIN.password)
  await shot(page, "setup-account")
  await page.getByRole("button", { name: "Create account" }).click()

  // 2. Providers: a real local Ollama (the test stack's catalogue has no cloud models)
  await expect(page.getByRole("heading", { name: "Connect a model provider" })).toBeVisible()
  const ollama = page.getByRole("group", { name: "Ollama" })
  await ollama.getByLabel("Server URL").fill(OLLAMA_URL)
  await ollama.getByLabel("Model name").fill(MODEL)
  await ollama.getByRole("button", { name: "Test connection" }).click()
  await expect(ollama.getByRole("status")).toHaveText("Connected")
  await ollama.getByRole("button", { name: "Save" }).click()
  await expect(await confirmPassword(page, ADMIN.password)).toBeHidden()
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot(page, "setup-providers", { fullPage: true })
  await page.getByRole("button", { name: "Continue" }).click()

  // 3. Models: the local model is the default, so the chat below really runs
  await expect(page.getByRole("heading", { name: "Pick models" })).toBeVisible()
  await expect(page.getByRole("checkbox", { name: MODEL })).toBeChecked()
  await page.getByRole("radio", { name: `Make ${MODEL} (Ollama) the default` }).check()
  // Ollama "cloud" models run remotely; keep the picture to local and hosted ones.
  for (const box of await page.getByRole("checkbox", { name: /-cloud/ }).all()) await box.uncheck()
  await shot(page, "setup-models")
  await page.getByRole("button", { name: "Save and continue" }).click()

  // 4. Assistant → summary → chat
  await expect(page.getByRole("heading", { name: "Create your first assistant" })).toBeVisible()
  await page.getByLabel("Name").fill("Helper")
  await page.getByRole("button", { name: "Create assistant" }).click()
  await expect(page.getByRole("heading", { name: "You're all set" })).toBeVisible()
  await shot(page, "setup-summary")
  await page.getByRole("button", { name: "Start chatting" }).click()
  await expect(page).toHaveURL(/\/assistants\/[^/]+\/threads$/)

  await page.getByPlaceholder("Message... (Enter to send)").fill(QUESTION)
  await page.keyboard.press("Enter")
  await expect(page.getByText(QUESTION)).toBeVisible()
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Stop" })).toBeHidden({ timeout: 180_000 })
  await shot(page, "chat")

  // 5. A second assistant, through the picker's dialog
  await page.goto("/assistants")
  await page.getByText("New assistant").click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Name").fill("Researcher")
  await dialog.getByLabel("Description").fill("Plans, searches and writes long answers")
  await dialog.getByRole("radio", { name: /Research Assistant/ }).check()
  await dialog.getByLabel("System prompt").fill("You research a topic step by step and cite your sources.")
  await shot(page, "create-assistant")
  await dialog.getByRole("button", { name: "save" }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText("Researcher")).toBeVisible()
  await expect(page.getByText("Assistant created")).toBeHidden({ timeout: 15_000 })
  await shot(page, "assistant-picker")

  // 6. Admin
  await page.goto("/admin")
  await page.getByRole("tab", { name: /providers/i }).click()
  await expect(page.getByRole("group", { name: "Ollama" })).toBeVisible()
  // A demo key, to show how saved keys are displayed (masked).
  const anthropic = page.getByRole("group", { name: "Anthropic" })
  await anthropic.getByLabel("API key", { exact: true }).fill(DEMO_ANTHROPIC_KEY)
  await anthropic.getByRole("button", { name: "Save" }).click()
  await expect(await confirmPassword(page, ADMIN.password)).toBeHidden()
  await expect(anthropic.getByText("sk-…a1b2")).toBeVisible()
  await shot(page, "admin-providers", { fullPage: true })
  await page.getByRole("tab", { name: /models/i }).click()
  await expect(page.getByText(MODEL).first()).toBeVisible()
  await shot(page, "admin-models")

  // 7. Sign-in page, in a fresh signed-out session
  const guest = await browser.newPage({
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
  })
  await guest.goto("/login")
  await guest.getByLabel("Email").fill(ADMIN.email)
  await shot(guest, "login")
  await guest.close()
})

import { expect, type Page } from "@playwright/test"
import { checkStep } from "./a11y"

export const ADMIN = { name: "Ada Admin", email: "admin@example.com", password: "correct-horse-battery" }
export const FAKE_KEY = "fake-valid-e2e-0123456789"
export const FAKE_REPLY = "Hello from the fake model."
// Both from backend/src/agent/fake_model.py: asks for the reply as content
// blocks (what OpenAI's Responses API sends), and the reasoning that precedes it.
export const BLOCKS_TRIGGER = "reply in blocks"
export const FAKE_REASONING = "The user said hello, so a greeting fits."

export function fakeCard(page: Page) {
  return page.getByRole("group", { name: "Fake (test only)" })
}

export async function confirmPassword(page: Page, password: string) {
  const dialog = page.getByRole("dialog", { name: "Confirm your password" })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("Current password").fill(password)
  await dialog.getByRole("button", { name: "Confirm" }).click()
  return dialog
}

export async function createAccount(page: Page, { a11y = false } = {}) {
  await page.goto("/setup")
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
  if (a11y) await checkStep(page)
  await page.getByLabel("Name").fill(ADMIN.name)
  await page.getByLabel("Email").fill(ADMIN.email)
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password)
  await page.getByLabel("Confirm password").fill(ADMIN.password)
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByRole("heading", { name: "Connect a model provider" })).toBeVisible()
}

export async function connectFake(page: Page) {
  const card = fakeCard(page)
  await card.getByLabel("API key", { exact: true }).fill(FAKE_KEY)
  await card.getByRole("button", { name: "Save" }).click()
  const dialog = await confirmPassword(page, ADMIN.password)
  await expect(dialog).toBeHidden()
  await expect(card.getByText("…6789")).toBeVisible()
}

/** Account → fake provider → models → assistant → summary → chat. */
export async function completeSetup(page: Page) {
  await createAccount(page)
  await connectFake(page)
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page.getByRole("heading", { name: "Pick models" })).toBeVisible()
  await page.getByRole("button", { name: "Save and continue" }).click()
  await expect(page.getByRole("heading", { name: "Create your first assistant" })).toBeVisible()
  await page.getByLabel("Name").fill("E2E Helper")
  await page.getByRole("button", { name: "Create assistant" }).click()
  await expect(page.getByRole("heading", { name: "You're all set" })).toBeVisible()
  await page.getByRole("button", { name: "Start chatting" }).click()
  await expect(page).toHaveURL(/\/assistants\/[^/]+\/threads$/)
}

export async function login(page: Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: /sign in/i }).click()
  await expect(page).toHaveURL(/\/assistants/)
}

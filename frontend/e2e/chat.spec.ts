import { expect, test, type Page } from "@playwright/test"
import { checkStep } from "./support/a11y"
import { query, resetDatabase } from "./support/db"
import { FAKE_REPLY, completeSetup } from "./support/flows"

// From backend/src/agent/fake_model.py.
const TOOL_TRIGGER = "use the calculator"
const SLOW_TRIGGER = "take your time"
const ERROR_TRIGGER = "fail please"

const composer = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true })

async function send(page: Page, text: string) {
  await composer(page).fill(text)
  await page.keyboard.press("Enter")
}

async function startConversation(page: Page, text: string) {
  await completeSetup(page)
  await send(page, text)
  await expect(page).toHaveURL(/\/threads\/[^/?]+$/)
}

test.beforeEach(() => resetDatabase())

test("shows a tool call and its result, also after a reload", async ({ page }) => {
  await startConversation(page, TOOL_TRIGGER)
  await expect(page.getByText(FAKE_REPLY)).toBeVisible()
  await checkStep(page)
  await page.reload()
  const call = page.getByRole("button", { name: "Tool finished: multiply a: 6, b: 7" })
  await call.click()
  await expect(page.getByText("42", { exact: true })).toBeVisible()
  await expect(page.getByTestId("model-chip")).toHaveText("fake:echo")
})

test("Stop cancels the run on the server and the conversation goes on", async ({ page }) => {
  await startConversation(page, SLOW_TRIGGER)
  await expect(page.getByText(/1 2 3/)).toBeVisible()
  await page.getByRole("button", { name: "Stop" }).click()
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible()
  await expect.poll(() => query("SELECT status FROM runs").trim()).toBe("interrupted")

  await send(page, "Hello again")
  await expect(page.getByText(FAKE_REPLY)).toBeVisible()
})

test("edits the first message and regenerates an answer", async ({ page }) => {
  await startConversation(page, "First version")
  await expect(page.getByText(FAKE_REPLY)).toHaveCount(1)
  await send(page, "Second question")
  await expect(page.getByText(FAKE_REPLY)).toHaveCount(2)

  await page.getByRole("button", { name: "Regenerate answer" }).last().click()
  await expect(page.getByTestId("streaming-cursor")).toHaveCount(0)
  await expect(page.getByText(FAKE_REPLY)).toHaveCount(2)
  await page.reload()
  await expect(page.getByText(FAKE_REPLY)).toHaveCount(2)
  await expect(page.getByText("Second question")).toHaveCount(1)

  const main = page.getByRole("region", { name: "Conversation" })
  await page.getByRole("button", { name: "Edit message" }).first().click()
  await page.getByRole("textbox", { name: "Edit message" }).fill("Corrected version")
  await page.getByRole("button", { name: "Save and resend" }).click()
  await expect(main.getByText(FAKE_REPLY)).toHaveCount(1)
  await page.reload()
  await expect(main.getByText("Corrected version")).toBeVisible()
  await expect(main.getByText(FAKE_REPLY)).toHaveCount(1)
  await expect(main.getByText("First version")).toHaveCount(0)
  await expect(main.getByText("Second question")).toHaveCount(0)
})

test("an expired token is renewed without the user noticing", async ({ page }) => {
  await startConversation(page, "Hello")
  await expect(page.getByText(FAKE_REPLY)).toHaveCount(1)
  // The server refuses the token once, as it does when it expires.
  let refused = 0
  await page.route("**/runs/stream", (route) =>
    refused++ === 0 ? route.fulfill({ status: 401, json: { detail: "expired" } }) : route.fallback(),
  )
  const refresh = page.waitForResponse((r) => r.url().endsWith("/auth/refresh"))
  await send(page, "Still there?")
  expect((await refresh).status()).toBe(200)
  await expect(page.getByText(FAKE_REPLY)).toHaveCount(2)
  await expect(page.getByText("Still there?")).toHaveCount(1)
})

test("a failed run shows a message and keeps a name the user gave", async ({ page }) => {
  await startConversation(page, ERROR_TRIGGER)
  await expect(page.getByRole("alert")).toContainText(/could not answer/i)
  await checkStep(page)
  query(`UPDATE thread SET metadata_json = metadata_json || '{"thread_name": "My own name"}'`)
  await page.reload()
  await send(page, "Hello")
  await expect(page.getByText(FAKE_REPLY)).toBeVisible()
  await expect(page.getByRole("alert")).toHaveCount(0)
  await page.reload()
  await expect(page.getByText("My own name").first()).toBeVisible()
})

test("reading back is not interrupted by new text", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 })
  await startConversation(page, `A long question. ${"Line.\n".repeat(30)} ${SLOW_TRIGGER}`)
  await expect(page.getByText(/1 2 3/)).toBeVisible()
  const view = page.getByRole("region", { name: "Conversation" })
  await view.hover()
  await page.mouse.wheel(0, -2000)
  await expect.poll(() => view.evaluate((e) => e.scrollTop)).toBe(0)
  await expect(page.getByText(/20 21 22/)).toBeAttached()
  expect(await view.evaluate((e) => e.scrollTop)).toBe(0)
  await page.getByRole("button", { name: "Scroll to the latest message" }).click()
  await expect.poll(() => view.evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight)).toBeLessThan(40)
})

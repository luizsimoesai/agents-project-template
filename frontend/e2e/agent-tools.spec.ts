import { expect, test, type Page } from "@playwright/test"
import { checkStep } from "./support/a11y"
import { query, resetDatabase } from "./support/db"
import { FAKE_REPLY, completeSetup } from "./support/flows"

// From backend/src/agent/fake_model.py.
const PLAN_TRIGGER = "make a plan"
const DELEGATE_TRIGGER = "delegate this"
const EMAIL_TRIGGER = "send the email"
const SUBAGENT_REPLY = "Finding from the subagent."
const SENT = "Email to ana@example.com sent (simulated)."

async function startWith(page: Page, graph: string, text: string) {
  await completeSetup(page)
  query(`UPDATE assistant SET graph_id = '${graph}' WHERE name = 'E2E Helper'`)
  await send(page, text)
  await expect(page).toHaveURL(/\/threads\/[^/?]+$/)
}

async function send(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(text)
  await page.keyboard.press("Enter")
}

const answer = (page: Page) => page.getByText(FAKE_REPLY)
const request = (page: Page) => page.getByRole("region", { name: "Approval request: send_email" })

test.beforeEach(() => resetDatabase())

test("deep_agent shows its plan as a checklist", async ({ page }) => {
  await startWith(page, "deep_agent", PLAN_TRIGGER)
  await expect(answer(page)).toBeVisible()
  await expect(page.getByRole("region", { name: "Plan" }).getByRole("listitem")).toHaveText([
    /Done:\s*Read the request/, /In progress:\s*Draft the answer/, /To do:\s*Check the answer/,
  ])
  await checkStep(page)
})

test("a subagent's text stays in its card, while streaming and after a reload", async ({ page }) => {
  let streamed = ""
  page.on("response", async (r) => {
    if (r.url().endsWith("/runs/stream")) streamed = await r.text()
  })
  await startWith(page, "deep_agent", DELEGATE_TRIGGER)
  await expect(answer(page)).toBeVisible()
  const card = page.getByRole("region", { name: "Subagent general-purpose" })
  for (const when of ["streamed", "reloaded"]) {
    await expect(card, when).toContainText("finished")
    await expect(page.getByText(SUBAGENT_REPLY), when).toHaveCount(1)
    await expect(card.getByText(SUBAGENT_REPLY), when).toHaveCount(1)
    await page.reload()
  }
  // Its tokens are not even sent: the text only travels as the tool's result.
  await expect.poll(() => streamed).toContain(SUBAGENT_REPLY)
  const token = (word: string) => new RegExp(`"content":\\s*"${word} "`)
  expect(streamed).toMatch(token("Hello")) // the main agent's
  expect(streamed).not.toMatch(token("Finding"))
  await checkStep(page)
})

test("approving runs the tool once, also after a reload", async ({ page }) => {
  await startWith(page, "approval_agent", EMAIL_TRIGGER)
  await expect(request(page)).toContainText("ana@example.com")
  await checkStep(page)
  await page.reload()
  await request(page).getByRole("button", { name: "Approve" }).click()
  await expect(answer(page)).toBeVisible()
  await expect(request(page)).toHaveCount(0)
  await page.reload()
  const call = page.getByRole("button", { name: /Tool finished: send_email/ })
  await expect(call).toHaveCount(1)
  await call.click()
  await expect(page.getByText(SENT)).toHaveCount(1)
})

test("rejecting does not run the tool", async ({ page }) => {
  await startWith(page, "approval_agent", EMAIL_TRIGGER)
  await request(page).getByRole("button", { name: "Reject" }).click()
  await expect(answer(page)).toBeVisible()
  await page.getByRole("button", { name: /Tool failed: send_email/ }).click()
  await expect(page.getByText(/The tool was not executed/)).toBeVisible()
  await expect(page.getByText(SENT)).toHaveCount(0)
})

test("a new message instead of an answer does not run the tool", async ({ page }) => {
  await startWith(page, "approval_agent", EMAIL_TRIGGER)
  await expect(request(page)).toBeVisible()
  await send(page, "Never mind")
  await expect(answer(page)).toBeVisible()
  await expect(request(page)).toHaveCount(0)
  await page.reload()
  await expect(answer(page)).toBeVisible()
  await expect(request(page)).toHaveCount(0)
  await page.getByRole("button", { name: /send_email/ }).click()
  await expect(page.getByText(SENT)).toHaveCount(0)
})

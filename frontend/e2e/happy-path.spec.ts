import { expect, test } from "@playwright/test"
import { checkStep } from "./support/a11y"
import { resetDatabase } from "./support/db"
import { ADMIN, BLOCKS_TRIGGER, FAKE_KEY, FAKE_REASONING, FAKE_REPLY, createAccount, fakeCard, confirmPassword } from "./support/flows"

test.describe.serial("happy path", () => {
  test.beforeAll(() => resetDatabase())

  test("from an empty install to the first streamed reply", async ({ page }) => {
    const leaks: string[] = []
    page.on("response", async (res) => {
      if (!res.url().includes("/api/v1/")) return
      const body = await res.text().catch(() => "")
      if (body.includes(FAKE_KEY)) leaks.push(res.url())
    })

    for (const path of ["/", "/login", "/signup", "/anything"]) {
      await page.goto(path)
      await expect(page, `${path} → /setup`).toHaveURL(/\/setup$/)
    }

    // 1. Account (+ a11y)
    await createAccount(page, { a11y: true })
    await checkStep(page)

    // 2. Providers: readable error, then Connected, then masked after save
    const card = fakeCard(page)
    const key = card.getByLabel("API key", { exact: true })
    await key.fill("bad-key")
    await card.getByRole("button", { name: "Test connection" }).click()
    await expect(card.getByRole("status")).toHaveText("Invalid API key")
    await key.fill(FAKE_KEY)
    await card.getByRole("button", { name: "Test connection" }).click()
    await expect(card.getByRole("status")).toHaveText("Connected")
    await card.getByRole("button", { name: "Save" }).click()
    await confirmPassword(page, ADMIN.password)
    await expect(card.getByText("fak…6789")).toBeVisible()
    await page.getByRole("button", { name: "Continue" }).click()

    // 3. Models
    await expect(page.getByRole("heading", { name: "Pick models" })).toBeVisible()
    await expect(page.getByRole("checkbox", { name: "Fake Echo" })).toBeChecked()
    await checkStep(page)
    await page.getByRole("button", { name: "Save and continue" }).click()

    // 4. First assistant
    await expect(page.getByRole("heading", { name: "Create your first assistant" })).toBeVisible()
    await checkStep(page)
    await page.getByLabel("Name").fill("E2E Helper")
    await page.getByRole("button", { name: "Create assistant" }).click()

    // 5. Summary → chat
    await expect(page.getByRole("heading", { name: "You're all set" })).toBeVisible()
    await expect(page.getByText("Fake Echo (default)")).toBeVisible()
    await checkStep(page)
    await page.getByRole("button", { name: "Start chatting" }).click()
    await expect(page).toHaveURL(/\/assistants\/[^/]+\/threads$/)

    await page.getByPlaceholder("Message... (Enter to send)").fill("Hello there")
    await page.keyboard.press("Enter")
    await expect(page.getByText(FAKE_REPLY)).toBeVisible({ timeout: 30_000 })

    // Same reply as content blocks: the reasoning stays collapsed.
    await page.getByPlaceholder("Message... (Enter to send)").fill(`Again, ${BLOCKS_TRIGGER}`)
    await page.keyboard.press("Enter")
    await expect(page.getByText(FAKE_REPLY)).toHaveCount(2, { timeout: 30_000 })
    await expect(page.getByText(FAKE_REASONING)).toBeHidden()
    await page.getByText("Reasoning", { exact: true }).click()
    await expect(page.getByText(FAKE_REASONING)).toBeVisible()
    await checkStep(page)
    await page.reload()
    await expect(page.getByText(FAKE_REPLY)).toHaveCount(2)

    expect(leaks, "full key returned by the API").toEqual([])
  })
})

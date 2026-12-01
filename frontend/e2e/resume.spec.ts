import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { createAccount } from "./support/flows"

test.describe.serial("resume", () => {
  test.beforeAll(() => resetDatabase())

  test("reload returns to the saved step; skip and resume from Admin", async ({ page }) => {
    await createAccount(page)
    await page.reload()
    await expect(page.getByRole("heading", { name: "Connect a model provider" })).toBeVisible()
    await expect(page.locator('[aria-current="step"]')).toContainText("Providers")

    await page.getByRole("button", { name: "Skip setup" }).click()
    await expect(page).toHaveURL(/\/admin$/)
    await page.getByRole("button", { name: "Resume setup" }).click()
    await expect(page).toHaveURL(/\/setup$/)
    await expect(page.getByRole("heading", { name: "Connect a model provider" })).toBeVisible()
  })
})

import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"

test.beforeAll(() => resetDatabase())

test("a fresh install sends / to /setup", async ({ page }) => {
  await page.goto("/")
  await expect(page).toHaveURL(/\/setup$/)
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
})

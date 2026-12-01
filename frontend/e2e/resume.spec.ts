import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { ADMIN, createAccount } from "./support/flows"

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

test.describe.serial("admin created outside the browser", () => {
  test.beforeAll(() => resetDatabase())

  test("signing in through /login opens the wizard (make create-admin, then login)", async ({ page }) => {
    const res = await page.request.post("http://127.0.0.1:2126/api/v1/auth/register", {
      data: { name: ADMIN.name, email: ADMIN.email, password: ADMIN.password },
    })
    expect(res.status()).toBe(201)

    await page.goto("/")
    await expect(page).toHaveURL(/\/login$/)
    await page.getByLabel("Email").fill(ADMIN.email)
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password)
    await page.getByRole("button", { name: /sign in/i }).click()
    await expect(page).toHaveURL(/\/setup$/)
    await expect(page.getByRole("heading", { name: "Connect a model provider" })).toBeVisible()
  })
})

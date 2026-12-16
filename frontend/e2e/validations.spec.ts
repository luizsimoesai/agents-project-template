import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { ADMIN, createAccount } from "./support/flows"

test.describe.serial("validations", () => {
  test.beforeAll(() => resetDatabase())

  test("password rules are shown on the fields they belong to", async ({ page }) => {
    await page.goto("/setup")
    await page.getByLabel("Name").fill(ADMIN.name)
    await page.getByLabel("Email").fill(ADMIN.email)
    await page.getByLabel("Password", { exact: true }).fill("short")
    await page.getByLabel("Confirm password").fill("different")
    await page.getByRole("button", { name: "Create account" }).click()

    const password = page.getByLabel("Password", { exact: true })
    await expect(password).toHaveAttribute("aria-invalid", "true")
    await expect(password).toHaveAccessibleDescription(/Password must be at least 12 characters/)
    await expect(page.getByLabel("Confirm password")).toHaveAccessibleDescription(
      "Passwords do not match",
    )
  })

  test("Continue needs a provider", async ({ page }) => {
    await createAccount(page)
    await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled()
    await expect(page.getByRole("group", { name: "Model providers" })).toHaveAccessibleDescription(
      "Connect at least one provider to continue.",
    )
  })
})

test("wrong credentials show why and keep what was typed", async ({ page }) => {
  resetDatabase()
  await createAccount(page)
  await page.context().clearCookies()
  await page.goto("/login")
  await page.getByLabel("Email").fill(ADMIN.email)
  await page.getByLabel("Password", { exact: true }).fill("not-the-right-password")
  await page.getByRole("button", { name: "Sign in" }).click()
  await expect(page.getByText("Invalid credentials")).toBeVisible()
  await expect(page.getByLabel("Email")).toHaveValue(ADMIN.email)
})

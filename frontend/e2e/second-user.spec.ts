import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { completeSetup, login } from "./support/flows"

const BOB = { name: "Bob", email: "bob@example.com", password: "another-long-password" }

test.describe.serial("second user", () => {
  test.beforeAll(() => resetDatabase())

  test("a later sign-up is a regular user without setup or admin", async ({ page, browser }) => {
    await completeSetup(page)

    const context = await browser.newContext()
    const bob = await context.newPage()
    await bob.goto("/signup")
    await bob.getByLabel("Name").fill(BOB.name)
    await bob.getByLabel("Email").fill(BOB.email)
    await bob.getByLabel("Password", { exact: true }).fill(BOB.password)
    await bob.getByLabel("Confirm password").fill(BOB.password)
    await bob.getByRole("button", { name: "Create account" }).click()
    await expect(bob).toHaveURL(/\/login$/)

    await login(bob, BOB.email, BOB.password)
    await bob.goto("/setup")
    await expect(bob).toHaveURL(/\/assistants$/)
    await bob.goto("/admin")
    await expect(bob.getByText("restricted to administrators")).toBeVisible()
    await context.close()
  })
})

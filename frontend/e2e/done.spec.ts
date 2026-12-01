import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { completeSetup } from "./support/flows"

test.describe.serial("done", () => {
  test.beforeAll(() => resetDatabase())

  test("the wizard never comes back after it is finished", async ({ page }) => {
    await completeSetup(page)
    await page.goto("/setup")
    await expect(page).toHaveURL(/\/assistants$/)
    // Let the reload's session refresh finish before navigating again: an
    // interrupted refresh loses the rotated cookie and ends the session.
    await page.reload()
    await expect(page).toHaveURL(/\/assistants$/)
    await expect(page.getByPlaceholder("Message... (Enter to send)").or(page.getByText("E2E Helper"))).toBeVisible()
    await page.goto("/setup")
    await expect(page).toHaveURL(/\/assistants$/)
  })
})

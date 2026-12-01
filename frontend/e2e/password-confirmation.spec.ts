import { expect, test } from "@playwright/test"
import { resetDatabase } from "./support/db"
import { completeSetup, confirmPassword, fakeCard } from "./support/flows"

test.describe.serial("password confirmation", () => {
  test.beforeAll(() => resetDatabase())

  test("changing a key in Admin asks for the password and refuses a wrong one", async ({ page }) => {
    await completeSetup(page)
    await page.goto("/admin")
    await page.getByRole("tab", { name: "providers" }).click()
    const card = fakeCard(page)
    await card.getByLabel("API key", { exact: true }).fill("fake-valid-rotated-0000")
    await card.getByRole("button", { name: "Save" }).click()
    const dialog = await confirmPassword(page, "wrong-password-1")
    await expect(dialog.getByText("Password confirmation failed")).toBeVisible()
    await expect(dialog).toBeVisible()
    // The modal makes the page inert; close it before checking the card.
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await expect(card.getByText("…6789")).toBeVisible()
  })
})

import { expect, test } from "@playwright/test"
import { expectNoSeriousViolations, expectNoSeriousViolationsAsShown } from "./support/a11y"
import { resetDatabase } from "./support/db"
import { completeSetup } from "./support/flows"

// The setup wizard and the chat are checked by their own specs.
test("the remaining pages are accessible in both themes", async ({ page, browser }) => {
  resetDatabase()
  await completeSetup(page)
  await expect(page.getByRole("textbox")).toBeVisible()
  await expectNoSeriousViolations(page)

  await page.goto("/assistants")
  await expect(page.getByText("E2E Helper").first()).toBeVisible()
  await expectNoSeriousViolations(page)

  await page.goto("/profile")
  await expect(page.getByRole("textbox").first()).toBeVisible()
  await expectNoSeriousViolations(page)

  await page.goto("/admin")
  for (const tab of await page.getByRole("tab").all()) {
    await tab.click()
    await expect(page.getByRole("tabpanel")).toBeVisible()
    await expectNoSeriousViolations(page)
  }

  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  const guest = await context.newPage()
  for (const path of ["/login", "/signup"]) {
    await guest.goto(path)
    await expect(guest.getByLabel("Email")).toBeVisible()
    await expectNoSeriousViolations(guest)
  }
  await context.close()
})

test("a failed run is readable after switching to the light theme", async ({ page }) => {
  resetDatabase()
  await completeSetup(page)
  // With the real switch: toasts take their palette from it, not from the page's class.
  await page.getByRole("button", { name: "Light theme" }).click()
  await expect(page.locator("html")).toHaveClass("light")
  await page.getByRole("textbox").fill("fail please")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.locator("[data-sonner-toaster]")).toHaveAttribute("data-sonner-theme", "light")
  // Faded in: axe would measure a colour halfway.
  await expect(page.locator("[data-sonner-toast]")).toHaveCSS("opacity", "1")
  await expectNoSeriousViolationsAsShown(page, "light")
})

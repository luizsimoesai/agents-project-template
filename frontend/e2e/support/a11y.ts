import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"

/** No serious or critical axe violations on the current page. */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  const serious = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`)
  expect(serious).toEqual([])
}

/** At 360 px wide the page must not scroll horizontally. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const original = page.viewportSize()
  await page.setViewportSize({ width: 360, height: 740 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  if (original) await page.setViewportSize(original)
  expect(overflow, "horizontal overflow at 360px").toBeLessThanOrEqual(0)
}

export async function checkStep(page: Page): Promise<void> {
  await expectNoSeriousViolations(page)
  await expectNoHorizontalScroll(page)
}

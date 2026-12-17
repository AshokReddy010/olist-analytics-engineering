import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES: [string, string][] = [
  ["/", "Overview"], ["/sales", "Sales"], ["/orders", "Orders"], ["/delivery", "Delivery"], ["/sellers", "Sellers"],
  ["/customers", "Customers"], ["/products", "Products"], ["/reviews", "Reviews"], ["/acquisition", "Seller acquisition"],
  ["/forecast", "Forecast and what-if"], ["/metrics", "Metrics catalog"], ["/quality", "Data quality"], ["/about", "About this project"],
];

for (const [path, heading] of PAGES) {
  test(`${heading} loads with data, no errors and no serious accessibility issues`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto(`/#${path}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.locator("[role=alert]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
    const serious = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

import { expect, test } from "@playwright/test";

test("global filters live in the URL and change the numbers", async ({ page }) => {
  await page.goto("/#/");
  const orders = page.getByTestId("kpi-orders").locator(".kpi-value");
  const all = await orders.textContent();
  await page.getByLabel("State").selectOption("SP");
  await expect(page).toHaveURL(/state=SP/);
  await expect(orders).not.toHaveText(all ?? "");
  await page.getByRole("link", { name: "Sales" }).click();
  await expect(page).toHaveURL(/#\/sales\?.*state=SP/);
});

test("an order opens in a drawer with its timeline and closes with Escape", async ({ page }) => {
  await page.goto("/#/orders");
  await page.getByRole("row", { name: /Open order/ }).first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "Delivery timeline" })).toBeVisible();
  await expect(drawer.getByText("Purchased")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("the lead-scoring form returns a decile from the live model", async ({ page }) => {
  await page.goto("/#/acquisition");
  await expect(page.getByText(/^Decile \d+$/)).toBeVisible();
  await page.locator("#l-origin").selectOption("email");
  await page.getByRole("button", { name: "Score lead" }).click();
  await expect(page.getByText(/of test-period leads in this decile signed/)).toBeVisible();
});

test("Ctrl+K finds a page and navigates to it", async ({ page }) => {
  await page.goto("/#/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search" }).fill("quality");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Data quality" })).toBeVisible();
});

test("the what-if slider updates the scenario", async ({ page }) => {
  await page.goto("/#/forecast");
  const late = page.getByText(/from \d+\.\d%/).first();
  const before = await late.locator("..").textContent();
  await page.getByLabel(/Move every delivery by/).fill("5");
  await expect(late.locator("..")).not.toHaveText(before ?? "");
});

test("a seller opens with its standards and SCD2 history", async ({ page }) => {
  await page.goto("/#/sellers");
  await page.getByRole("row", { name: /Open seller/ }).first().click();
  await expect(page.getByRole("heading", { name: "Against marketplace standards" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Profile history (SCD type 2)" })).toBeVisible();
});

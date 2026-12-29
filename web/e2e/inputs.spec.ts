import { expect, test, type Page } from "@playwright/test";

/**
 * Every input on every page: each control is used, and after each use the page must show no error box and log
 * no error. Runs against a live server with the real data.
 */

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
});

test.afterEach(async ({ page }) => {
  await expect(page.locator("[role=alert]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
}

async function open(page: Page, path: string) {
  await page.goto(`/#${path}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await settle(page);
}

const ok = async (page: Page) => { await settle(page); await expect(page.locator("[role=alert]")).toHaveCount(0); };

// ---------------- shell ----------------
test("period presets, custom dates, filters and reset", async ({ page }) => {
  await open(page, "/");
  const period = page.locator("#f-period");
  for (const value of await period.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))) {
    await period.selectOption(value);
    await ok(page);
  }
  await expect(page.locator("#f-start")).toBeVisible();
  await page.locator("#f-start").fill("2017-03-05");
  await page.locator("#f-end").fill("2017-09-20");
  await ok(page);
  await expect(page).toHaveURL(/start=2017-03-05/);
  // typing an end before the start swaps them instead of showing an empty page
  await page.locator("#f-end").fill("2017-01-10");
  await ok(page);
  await expect(page).toHaveURL(/start=2017-01-10.*end=2017-03-05|end=2017-03-05.*start=2017-01-10/);
  await page.locator("#f-state").selectOption("RJ");
  await page.locator("#f-cat").selectOption({ index: 3 });
  await page.locator("#f-pay").selectOption("boleto");
  await ok(page);
  await page.getByRole("button", { name: "Reset" }).click();
  await ok(page);
  await expect(page).not.toHaveURL(/state=|category=|payment_type=|start=/);
});

test("links with reversed dates or a lower-case state still work", async ({ page }) => {
  await open(page, "/?start=2018-06-01&end=2017-01-01&state=sp");
  await expect(page.getByTestId("kpi-orders").locator(".kpi-value")).not.toHaveText("–");
});

test("every sidebar link, the theme toggle and the 404 page", async ({ page }) => {
  await open(page, "/");
  const links = page.getByRole("navigation", { name: "Main" }).locator(".nav a");
  const count = await links.count();
  for (let i = 0; i < count; i++) {
    await links.nth(i).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await ok(page);
  }
  const html = page.locator("html");
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await page.goto("/#/no-such-page");
  await expect(page.getByText("This page does not exist")).toBeVisible();
});

test("Ctrl+K: keyboard navigation, order ids, states, metrics and nonsense", async ({ page }) => {
  await open(page, "/orders");
  const firstId = (await page.locator("td .mono-id").first().textContent())!.slice(0, 8);
  // Injection-style text is covered by the API tests; on the hosted site Cloudflare blocks it before the app (403).
  for (const term of [firstId, "rj", "revenue", "health", "zzzz", "%", "ã"]) {
    await page.keyboard.press("Control+k");
    const box = page.getByRole("combobox", { name: "Search" });
    await box.fill(term);
    await page.waitForTimeout(400);
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
  }
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search" }).fill(firstId);
  await expect(page.getByRole("option", { name: /order/i }).first()).toBeVisible();
  await page.getByRole("option", { name: /order/i }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await ok(page);
});

// ---------------- pages ----------------
test("overview: alert links and category bars", async ({ page }) => {
  await open(page, "/?start=2018-01-01");
  const alert = page.locator("a.alert").first();
  await alert.click();
  await ok(page);
  await open(page, "/");
  const canvas = page.getByRole("img", { name: "Ten categories with the most revenue" }).locator("canvas");
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.95);
  await ok(page);
});

test("sales: every measure, grain and split; compare; show all; CSV", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "/sales");
  for (const measure of ["Orders", "Revenue"]) {
    await page.getByRole("group", { name: "Measure" }).getByRole("button", { name: measure }).click();
    for (const split of ["Total", "State", "Payment", "Category"]) {
      await page.getByRole("group", { name: "Split by" }).getByRole("button", { name: split }).click();
      for (const grain of ["Day", "Week", "Quarter", "Month"]) {
        await page.getByRole("group", { name: "Time grain" }).getByRole("button", { name: grain }).click();
        await ok(page);
      }
    }
  }
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByRole("button", { name: "Show top 12" }).click();
  await page.getByLabel("Period A start").fill("2017-02-01");
  await page.getByLabel("Period B end").fill("2018-03-31");
  await ok(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).first().click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
});

test("orders: search, every filter, every sort, paging, drawer", async ({ page }) => {
  await open(page, "/orders");
  const search = page.locator("#o-q");
  await search.fill("zz");
  await expect(page.getByText("Order ids use only 0–9 and a–f.")).toBeVisible();
  await search.fill("");
  await ok(page);
  for (const status of await page.locator("#o-status option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))) {
    await page.locator("#o-status").selectOption(status);
    await ok(page);
  }
  await page.locator("#o-status").selectOption("");
  for (const review of ["1", "3", "5", ""]) {
    await page.locator("#o-review").selectOption(review);
    await ok(page);
  }
  await page.getByLabel("Late only").check();
  await ok(page);
  for (const col of ["Value", "Days", "Vs promise", "Review", "Purchased"]) {
    const btn = page.getByRole("columnheader", { name: col }).getByRole("button");
    await btn.click(); await ok(page);
    await btn.click(); await ok(page);
  }
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Previous" }).click();
  await ok(page);
  await page.getByRole("row", { name: /Open order/ }).first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "Delivery timeline" })).toBeVisible();
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(drawer).toBeHidden();
  const id = (await page.locator("td .mono-id").first().textContent())!.slice(0, 8);
  await search.fill(id.toUpperCase().replace(/[^0-9A-F]/g, "")); // upper case is rejected politely, not an error
  await search.fill(id);
  await ok(page);
  await expect(page.locator("td .mono-id").first()).toContainText(id);
});

test("delivery: map metrics and state clicks", async ({ page }) => {
  await open(page, "/delivery");
  for (const m of ["Late", "Review", "Days"]) {
    await page.getByRole("group", { name: "Map shows" }).getByRole("button", { name: m }).click();
    await ok(page);
  }
  await page.getByRole("button", { name: /^BA / }).click();
  await expect(page).toHaveURL(/state=BA/);
  await ok(page);
  await page.getByRole("button", { name: /^BA / }).click();
  await expect(page).not.toHaveURL(/state=BA/);
});

test("sellers: standings, search, sorting, compare limit, drawer, changed sellers", async ({ page }) => {
  await open(page, "/sellers");
  for (const s of ["At risk", "Attention", "Good", "All"]) {
    await page.getByRole("group", { name: "Standing" }).getByRole("button", { name: s }).click();
    await ok(page);
  }
  await page.getByRole("button", { name: /^Needs attention/ }).click();
  await ok(page);
  await page.getByRole("button", { name: /^Needs attention/ }).click();
  for (const col of ["Orders", "Late ship", "Late delivery", "1–2 ★", "Review", "Revenue"]) {
    await page.getByRole("columnheader", { name: col }).getByRole("button").click();
    await ok(page);
  }
  await page.locator("#s-q").fill("0");
  await ok(page);
  await page.locator("#s-q").fill("");
  await ok(page);
  const boxes = page.getByRole("checkbox", { name: /Compare seller/ });
  for (let i = 0; i < 4; i++) await boxes.nth(i).check();
  await expect(boxes.nth(4)).toBeDisabled();
  await ok(page);
  await expect(page.getByRole("heading", { name: "Comparing 4 sellers" })).toBeVisible();
  await page.getByRole("button", { name: /Remove .* from comparison/ }).first().click();
  await expect(page.getByRole("heading", { name: "Comparing 3 sellers" })).toBeVisible();
  await page.getByRole("row", { name: /Open seller/ }).first().click();
  await expect(page.getByRole("heading", { name: "Against marketplace standards" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("tr.clickable").last().click();
  await expect(page.getByRole("heading", { name: "Profile history (SCD type 2)" })).toBeVisible();
  await ok(page);
});

test("customers: lookup with bad and good ids, customer and order drawers", async ({ page }) => {
  await open(page, "/customers");
  await page.locator("#c-id").fill("not-an-id");
  await page.locator("#c-id").press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await open(page, "/orders");
  await page.getByRole("row", { name: /Open order/ }).first().click();
  await page.getByRole("dialog").getByRole("link", { name: /…/ }).first().click();
  await expect(page.getByRole("heading", { name: "Customers", level: 1 })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.getByRole("dialog").locator("tr.clickable").first().click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Delivery timeline" })).toBeVisible();
  await ok(page);
});

test("products: minimum orders, sorting, category detail, product drawer, back", async ({ page }) => {
  await open(page, "/products");
  for (const n of ["1", "200", "1000", "50"]) {
    await page.locator("#p-min").selectOption(n);
    await ok(page);
  }
  for (const col of ["Review", "Late", "Freight", "Avg price", "Orders", "Revenue"]) {
    await page.getByRole("columnheader", { name: col, exact: true }).getByRole("button").click();
    await ok(page);
  }
  await page.getByRole("row", { name: /^Open / }).first().click();
  await expect(page.getByRole("heading", { name: "Top products" })).toBeVisible();
  await page.locator("tr.clickable").first().click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Units by month" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Back to all categories" }).click();
  await expect(page.getByRole("heading", { name: /categories$/ })).toBeVisible();
  await ok(page);
});

test("reviews: phrases, typed search with accents and symbols, score, late, paging", async ({ page }) => {
  await open(page, "/reviews");
  for (const phrase of ["atraso", "não recebi", "recomendo"]) {
    await page.getByRole("button", { name: new RegExp(`^${phrase}`) }).click();
    await ok(page);
  }
  for (const text of ["entrega", "ótimo", "100%", "'", "😀", "a".repeat(60)]) {
    await page.locator("#r-q").fill(text);
    await page.waitForTimeout(450);
    await ok(page);
  }
  await page.locator("#r-q").fill("");
  for (const s of ["1", "5", ""]) { await page.locator("#r-s").selectOption(s); await ok(page); }
  await page.getByLabel("Late orders only").check();
  await ok(page);
  await page.getByRole("button", { name: "Next" }).click();
  await ok(page);
});

test("reviews: ask a question, examples, 1-2 star filter, cited order opens", async ({ page }) => {
  await open(page, "/reviews");
  await page.locator("#ask-q").fill("o produto não chegou");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await settle(page);
  const hits = page.getByRole("list", { name: "Matching reviews" }).getByRole("listitem");
  await expect(hits).toHaveCount(8);
  await expect(hits.first()).toContainText(/cheg/i);
  for (const q of ["veio diferente do anunciado", "superou minhas expectativas"]) {
    await page.getByRole("group", { name: "Example questions" }).getByRole("button", { name: new RegExp(`^${q}`) }).click();
    await ok(page);
  }
  await page.getByLabel("1–2 stars only").check();
  await ok(page);
  for (const text of ["de e o", "'x", "😀😀", "a".repeat(200)]) {
    await page.locator("#ask-q").fill(text);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await ok(page);
  }
  for (const text of ["'", "😀", " "]) {
    await page.locator("#ask-q").fill(text);
    await expect(page.getByRole("button", { name: "Ask", exact: true })).toBeDisabled();
  }
  await page.getByRole("group", { name: "Example questions" }).getByRole("button", { name: /^o produto não chegou/ }).click();
  await settle(page);
  await hits.first().getByRole("button", { name: /^Open order/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await ok(page);
});

test("acquisition: every channel and day, other page, segments", async ({ page }) => {
  await open(page, "/acquisition");
  await expect(page.getByText(/^Decile \d+$/)).toBeVisible();
  const origins = await page.locator("#l-origin option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  for (const origin of origins) {
    await page.locator("#l-origin").selectOption(origin);
    for (const day of ["Monday", "Saturday"]) {
      await page.locator("#l-day").selectOption(day);
      await page.getByRole("button", { name: "Score lead" }).click();
      await ok(page);
      await expect(page.getByText(/^Decile \d+$/)).toBeVisible();
    }
  }
  await page.locator("#l-page").selectOption("other");
  await page.getByRole("button", { name: "Score lead" }).click();
  await ok(page);
  for (const s of ["Lead type", "Business type", "Segment"]) {
    await page.getByRole("group", { name: "Group by" }).getByRole("button", { name: s }).click();
    await ok(page);
  }
});

test("forecast: slider at both ends and by keyboard", async ({ page }) => {
  await open(page, "/forecast");
  const slider = page.getByLabel(/Move every delivery by/);
  for (const v of ["-10", "10", "0"]) {
    await slider.fill(v);
    await ok(page);
  }
  await slider.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  await ok(page);
  await expect(page.getByText("-3 days")).toBeVisible();
});

test("metrics: every metric, grain and split", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "/metrics");
  const items = page.locator("main ul li button");
  const n = await items.count();
  for (let i = 0; i < n; i++) {
    await items.nth(i).click();
    await ok(page);
    for (const g of ["Quarter", "Year", "Month"]) {
      const b = page.getByRole("group", { name: "Grain" }).getByRole("button", { name: g });
      if (await b.count()) { await b.click(); await ok(page); }
    }
    if (await page.locator("#m-dim").count()) {
      for (const d of await page.locator("#m-dim option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))) {
        await page.locator("#m-dim").selectOption(d);
        await ok(page);
      }
    }
  }
});

test("data quality: status filter, show all, CSV", async ({ page }) => {
  await open(page, "/quality");
  for (const s of ["Warnings", "Passed", "All"]) {
    await page.getByRole("group", { name: "Status" }).getByRole("button", { name: s }).click();
    await ok(page);
  }
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByRole("button", { name: "Show fewer" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toBe("dbt-tests.csv");
});

import { devices, expect, test, type Locator } from "@playwright/test";
import { openPage, PAGES, startSeeded } from "./helpers/seed";

// The phone profile minus its WebKit default, so the spec runs in the project's Chromium.
const iphone = Object.fromEntries(Object.entries(devices["iPhone 13"]).filter(([k]) => k !== "defaultBrowserType"));
test.use(iphone);

test("no page scrolls sideways on a phone", async ({ page }) => {
  test.setTimeout(120_000);
  await startSeeded(page);
  for (const route of PAGES) {
    await openPage(page, route);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, route).toBeLessThanOrEqual(clientWidth);
  }
});

test("hour-grid cells and habit buttons are at least 40x40", async ({ page }) => {
  await startSeeded(page);
  await openPage(page, "day");
  const small: string[] = [];
  const check = async (loc: Locator, what: string) => {
    const n = await loc.count();
    expect(n, `${what} found`).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const b = await loc.nth(i).boundingBox();
      if (b && (b.width < 39.5 || b.height < 39.5)) small.push(`${what} #${i}: ${b.width}x${b.height}`);
    }
  };
  await check(page.getByRole("group", { name: "Hours", exact: true }).getByRole("button"), "hour cell");
  await check(page.getByRole("region", { name: "Habits" }).getByRole("button"), "habit button");
  expect(small).toEqual([]);
});

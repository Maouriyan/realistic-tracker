import { expect, test, type Browser, type Page } from "@playwright/test";

// Fills the made-up demo history (scripts/seed-demo.ts) and saves the README screenshots.
const OUT = "docs/screenshots";
// A fixed mid-morning moment, so the clock, "Now & next" and today's logged hours agree in every run.
const NOW = new Date("2026-12-22T10:40:00-05:00");
test.describe.configure({ mode: "serial" });

async function onboarded(browser: Browser, opts: { width: number; height: number; dark?: boolean; mobile?: boolean }): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    deviceScaleFactor: 2,
    colorScheme: opts.dark ? "dark" : "light",
    isMobile: opts.mobile ?? false,
    hasTouch: opts.mobile ?? false,
    locale: "en-US",
    timezoneId: "America/New_York",
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto("/");
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.evaluate(() => (window as unknown as { __seedDemo(): Promise<unknown> }).__seedDemo());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.waitForTimeout(800);
  return page;
}

async function shot(page: Page, route: string, heading: string, name: string, fullPage = false) {
  await page.goto(`/#${route}`);
  await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  await page.waitForTimeout(2000); // let chart animations finish
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage });
}

test("onboarding", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: "en-US" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("radio", { name: /Working professional/ })).toBeVisible();
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/onboarding.png` });
  await context.close();
});

test("desktop, light", async ({ browser }) => {
  const page = await onboarded(browser, { width: 1440, height: 960 });
  await shot(page, "/", "Dashboard", "dashboard");
  await shot(page, "/day", "Day", "day", true);
  await shot(page, "/week", "Week", "week");
  await shot(page, "/money", "Money", "money");
  await shot(page, "/reports", "Reports", "reports");
  await page.getByRole("tab", { name: "Spending" }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/reports-spending.png` });
  await shot(page, "/journal", "Journal", "journal");
  await shot(page, "/settings", "Settings", "settings");
  await page.context().close();
});

test("desktop, dark", async ({ browser }) => {
  const page = await onboarded(browser, { width: 1440, height: 960, dark: true });
  await shot(page, "/", "Dashboard", "dashboard-dark");
  await page.context().close();
});

test("tablet", async ({ browser }) => {
  const page = await onboarded(browser, { width: 1024, height: 1300 });
  await shot(page, "/", "Dashboard", "tablet-dashboard");
  await page.context().close();
});

test("phone", async ({ browser }) => {
  const page = await onboarded(browser, { width: 390, height: 844, mobile: true });
  await shot(page, "/", "Dashboard", "phone-dashboard");
  await shot(page, "/day", "Day", "phone-day");
  await shot(page, "/money", "Money", "phone-money");
  await page.context().close();
});

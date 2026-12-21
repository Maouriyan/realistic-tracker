import { expect, type Page } from "@playwright/test";

/** Onboarding, driven entirely through the UI (production builds have no window.__rt). */
export async function onboard(page: Page, url: string) {
  await page.goto(url);
  await expect(page).toHaveURL(/#\/welcome$/);
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

export const nav = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

/** Logs 07:00 as Work on the Day page. */
export async function logHour(page: Page) {
  await nav(page, "Day");
  const hours = page.getByRole("region", { name: "Hours" });
  await hours.getByRole("button", { name: /^(07:00|7:00 AM)$/ }).click();
  await page.getByRole("button", { name: "Work", pressed: false, exact: true }).click();
  await expect(page.getByRole("button", { name: "Work", pressed: true, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hours.getByRole("button", { name: /^(07:00|7:00 AM), Work$/ })).toBeVisible();
}

/** Settings → Data → Back up now. Returns the downloaded file's path. */
export async function exportBackup(page: Page) {
  await nav(page, "Settings");
  await page.getByRole("tab", { name: "Data" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Back up now" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^realistic-tracker-backup-\d{4}-\d{2}-\d{2}\.xlsx$/);
  return (await download.path())!;
}

export async function viewReports(page: Page) {
  await nav(page, "Reports");
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
}

/**
 * Collects Content-Security-Policy violations and uncaught errors so a test can assert there were none.
 * Three signals: the browser's securitypolicyviolation event (the only one that sees blocked connects,
 * which emit no request), console "Refused to…" text, and uncaught page errors.
 * Call before the first page.goto.
 */
export async function watchViolations(page: Page) {
  const found: string[] = [];
  await page.exposeFunction("__reportCspViolation", (m: string) => found.push(`securitypolicyviolation: ${m}`));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __reportCspViolation(m: string): void }).__reportCspViolation(
        `${e.violatedDirective} blocked ${e.blockedURI || "inline"}`,
      );
    });
  });
  page.on("console", (m) => {
    if (/Content[- ]Security[- ]Policy|Refused to/i.test(m.text())) found.push(m.text());
  });
  page.on("pageerror", (e) => found.push(`pageerror: ${e.message}`));
  return found;
}

import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { exportBackup, logHour, onboard, viewReports, watchViolations } from "./helpers/flow";

const single = `file://${path.resolve(import.meta.dirname, "../../dist/realistic-tracker.html")}`;
const hosted = "http://localhost:4179/app/";

test.use({ viewport: { width: 1280, height: 900 } });

function record(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  return urls;
}

for (const [name, url] of [["single file", single], ["hosted build", hosted]] as const) {
  test(`${name}: onboarding → day logging → backup export → reports make no request outside the app`, async ({ page }) => {
    const urls = record(page);
    const violations = watchViolations(page);
    await onboard(page, url);
    await logHour(page);
    await exportBackup(page);
    await viewReports(page);
    await page.waitForTimeout(500);

    expect(urls.length).toBeGreaterThan(0);
    const origin = url.startsWith("file:") ? null : new URL(url).origin;
    const stray = urls.filter((u) => {
      if (/^(data|blob):/.test(u)) return false;
      if (origin) return !u.startsWith(`${origin}/`);
      return !u.startsWith("file://");
    });
    expect(stray).toEqual([]);
    expect(violations, "CSP violations or page errors").toEqual([]);
  });
}

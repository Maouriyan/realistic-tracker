import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { exportBackup, logHour, onboard, viewReports, watchViolations } from "./helpers/flow";

const single = `file://${path.resolve(import.meta.dirname, "../../dist/realistic-tracker.html")}`;
const hosted = "http://localhost:4179/app/";

test.use({ viewport: { width: 1280, height: 900 } });

// Context level, not page level: Chromium reports service-worker traffic (sw.js, workbox, precache) only there.
function record(page: Page) {
  const urls: string[] = [];
  page.context().on("request", (r) => urls.push(r.url()));
  return urls;
}

const targets = [
  ["single file", single, "connect-src 'none'"],
  ["hosted build", hosted, "connect-src 'self'"],
] as const;

for (const [name, url, connectSrc] of targets) {
  test(`${name}: onboarding → day logging → backup export → reports make no request outside the app`, async ({ page }) => {
    const urls = record(page);
    const violations = await watchViolations(page);
    await onboard(page, url);
    // Stale-build guard: the page we drove must carry this target's hardened CSP.
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(csp, "loaded page has no CSP meta tag (stale or unhardened build?)").toContain(connectSrc);
    await logHour(page);
    await exportBackup(page);
    await viewReports(page);
    await page.waitForTimeout(500);

    expect(urls.length).toBeGreaterThan(0);
    // Proves the context-level listener sees service-worker traffic, the channel a page listener misses.
    if (!url.startsWith("file:")) expect(urls.some((u) => u.endsWith("/app/sw.js"))).toBe(true);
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

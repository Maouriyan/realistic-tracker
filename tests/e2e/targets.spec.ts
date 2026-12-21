import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { exportBackup, logHour, nav, onboard, watchViolations } from "./helpers/flow";

const dist = path.resolve(import.meta.dirname, "../../dist");
const singleFile = path.join(dist, "realistic-tracker.html");
const singleUrl = `file://${singleFile}`;

test.use({ viewport: { width: 1280, height: 900 } });

test("single file opens from file://, completes onboarding, logs an hour, survives reload", async ({ page }) => {
  await onboard(page, singleUrl);
  await logHour(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Day", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Hours" }).getByRole("button", { name: /^(07:00|7:00 AM), Work$/ })).toBeVisible();
});

test("single file inlines every lazy chunk: no external script, link or chunk import", () => {
  const html = fs.readFileSync(singleFile, "utf8");
  expect(html).not.toMatch(/<script[^>]*\ssrc=/);
  expect(html).not.toMatch(/<link[^>]*\srel="(stylesheet|modulepreload|manifest|icon)"/);
  expect(html).not.toMatch(/import\(\s*["'`]\.{0,2}\/assets\//);
  expect(fs.readdirSync(dist)).not.toContain("assets");
});

test("single file: backup export, restore dialog, calendar import and bank import work from file://", async ({ page }) => {
  const violations = await watchViolations(page);
  await onboard(page, singleUrl);
  const backupPath = await exportBackup(page);

  // restore: reading the file loads the lazy restore chunk
  await page.getByRole("button", { name: "Restore…" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Backup file").setInputFiles(backupPath);
  await expect(dialog.getByRole("row", { name: /^Time categories/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // calendar import: choosing a file loads ical.js
  await page.getByRole("button", { name: "Import calendar" }).click();
  dialog = page.getByRole("dialog", { name: "Import a calendar" });
  const day = new Date();
  const stamp = (h: number) => {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${day.getFullYear()}${p(day.getMonth() + 1)}${p(day.getDate())}T${p(h)}0000`;
  };
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VEVENT", "UID:t1@test",
    `DTSTAMP:${stamp(0)}`, `DTSTART:${stamp(9)}`, `DTEND:${stamp(10)}`, "SUMMARY:Team meeting", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  await dialog.getByLabel("Calendar file").setInputFiles({ name: "cal.ics", mimeType: "text/calendar", buffer: Buffer.from(ics) });
  await expect(dialog.getByText(/Found 1 event between/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // bank import needs an account; then choosing a CSV loads papaparse and reaches the mapping step
  await nav(page, "Money");
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByLabel("Account name").fill("Main bank");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Main bank").first()).toBeVisible();
  await nav(page, "Settings");
  await page.getByRole("tab", { name: "Data" }).click();
  await page.getByRole("button", { name: "Import bank CSV" }).click();
  dialog = page.getByRole("dialog", { name: "Import a bank statement" });
  const csv = "Date,Description,Amount\n2026-12-01,Coffee,-3.50\n2026-12-02,Salary,1000\n";
  await dialog.getByLabel("Statement file").setInputFiles({ name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await dialog.getByLabel("Bank name").fill("Test Bank");
  await dialog.getByLabel("Account", { exact: true }).selectOption({ label: "Main bank" });
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByLabel("Rows to skip above the column names")).toBeVisible();
  await expect(dialog.getByRole("option", { name: "Description" }).first()).toBeAttached();
  expect(violations, "CSP violations or page errors").toEqual([]);
});

test("hosted build served by vite preview at /app/ works offline after first load", async ({ page, context }) => {
  const violations = await watchViolations(page);
  await onboard(page, "http://localhost:4179/app/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // reload once so the page is controlled by the (autoUpdate) service worker
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await logHour(page);
  expect(violations, "CSP violations or page errors").toEqual([]);
});

test("hosted build ships a manifest, icons and separate lazy chunks", async ({ request }) => {
  const res = await request.get("http://localhost:4179/app/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m).toMatchObject({ name: "Realistic Tracker", start_url: "/app/", scope: "/app/" });
  for (const icon of m.icons as { src: string }[]) {
    const src = icon.src.startsWith("/") ? icon.src : `/app/${icon.src}`;
    expect((await request.get(`http://localhost:4179${src}`)).ok()).toBe(true);
  }
  const js = fs.readdirSync(path.join(dist, "app/assets")).filter((f) => f.endsWith(".js"));
  expect(js.length).toBeGreaterThan(3);
});

test("single-file gzipped size < 1.5 MB", () => {
  const gz = gzipSync(fs.readFileSync(singleFile));
  expect(gz.length).toBeLessThan(1.5 * 1024 * 1024);
});

test("dist/_headers and the CSP meta tags agree and carry the security headers", () => {
  const headers = fs.readFileSync(path.join(dist, "_headers"), "utf8");
  const metaCsp = (file: string) =>
    /<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]+)"/.exec(fs.readFileSync(file, "utf8"))?.[1];
  const app = metaCsp(path.join(dist, "app/index.html"));
  const single = metaCsp(singleFile);
  const landing = metaCsp(path.join(dist, "index.html"));
  expect(app).toContain("connect-src 'self'");
  expect(single).toBe(
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; worker-src blob:; form-action 'none'; base-uri 'none'",
  );
  for (const csp of [app, single, landing]) expect(headers).toContain(`Content-Security-Policy: ${csp}`);
  // Cloudflare "pretty URLs" redirect /x.html -> /x, /index.html -> / and /app/index.html -> /app/,
  // so the rules for the served paths must exist as well as the literal ones.
  const rules = headers.split("\n\n").map((b) => b.split("\n")[0]);
  for (const r of ["/", "/index.html", "/app/", "/app/*", "/realistic-tracker", "/realistic-tracker.html"]) expect(rules).toContain(r);
  const cspOf = (rule: string) => headers.split("\n\n").find((b) => b.startsWith(`${rule}\n`))?.match(/Content-Security-Policy: (.*)/)?.[1];
  expect(cspOf("/realistic-tracker")).toBe(cspOf("/realistic-tracker.html"));
  expect(cspOf("/")).toBe(cspOf("/index.html"));
  expect(cspOf("/app/")).toBe(cspOf("/app/*"));
  for (const h of ["X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer", "Permissions-Policy:", "X-Frame-Options: DENY", "frame-ancestors 'none'"]) {
    expect(headers).toContain(h);
  }
});

for (const scheme of ["light", "dark"] as const) {
  test(`landing page has no serious or critical axe violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`file://${path.join(dist, "index.html")}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open the app" })).toHaveAttribute("href", "/app/");
    await expect(page.getByRole("link", { name: "Download the file" })).toHaveAttribute("download", "realistic-tracker.html");
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });
}

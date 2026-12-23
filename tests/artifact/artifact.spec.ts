import { expect, test, type Page } from "@playwright/test";
import { installFakeClaude } from "./fakeClaude";

test.use({ viewport: { width: 1280, height: 900 } });

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

test("onboard, log an hour and a transaction, reload, and it is all still there; a backup saves through Claude", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(installFakeClaude, {});
  await page.goto("/");

  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/Saved privately in your own Claude account/)).toBeVisible();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await nav(page, "Day");
  const hours = page.getByRole("region", { name: "Hours" });
  await hours.getByRole("button", { name: /^(07:00|7:00 AM)$/ }).click();
  await page.getByRole("button", { name: "Work", pressed: false, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(hours.getByRole("button", { name: /^(07:00|7:00 AM), Work$/ })).toBeVisible();

  await nav(page, "Money");
  const tx = page.getByRole("region", { name: "Transactions" });
  await tx.getByRole("button", { name: "Add transaction" }).click();
  const form = tx.getByRole("form", { name: "Add transaction" });
  await form.getByLabel("Amount").fill("42.5");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tx.getByText("$42.50").first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Saved to your Claude account" })).toBeVisible();

  const stored = await page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem("__fakeClaudeDb") || "{}")));
  expect(stored.every((p) => p.startsWith("data/users/u_fake_viewer/"))).toBe(true);
  expect(stored).toEqual(expect.arrayContaining([expect.stringMatching(/\/timeSlots~\d{4}-\d{2}-\d{2}~0$/), expect.stringMatching(/\/transactions~\d{4}-\d{2}~0$/)]));

  await page.reload();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await nav(page, "Day");
  await expect(page.getByRole("region", { name: "Hours" }).getByRole("button", { name: /^(07:00|7:00 AM), Work$/ })).toBeVisible();
  await nav(page, "Money");
  await expect(page.getByRole("region", { name: "Transactions" }).getByText("$42.50").first()).toBeVisible();

  await nav(page, "Settings");
  await page.getByRole("tab", { name: "Data" }).click();
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByText("Backup downloaded")).toBeVisible();
  const saved = await page.evaluate(() => (window as unknown as { __saved: Array<{ filename: string; size: number; head: string }> }).__saved);
  expect(saved).toHaveLength(1);
  expect(saved[0].filename).toMatch(/^realistic-tracker-backup-\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(saved[0].head).toBe("PK"); // a zip, as an .xlsx is
  expect(saved[0].size).toBeGreaterThan(1000);
  expect(errors).toEqual([]);
});

test("signed out, it explains instead of opening", async ({ page }) => {
  await page.addInitScript(installFakeClaude, { signedOut: true });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Open this tracker in Claude while signed in" })).toBeVisible();
});

test("someone else's copy says to make your own instead of opening", async ({ page }) => {
  await page.addInitScript(installFakeClaude, { visitor: true });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This is someone else's copy of the tracker" })).toBeVisible();
});

test("outside Claude, it says where to open it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Open this tracker in Claude" })).toBeVisible();
});

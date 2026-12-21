import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 900 } });

type Rt = { adapter: { put(t: string, r: unknown): Promise<void>; get(t: string, id: string): Promise<{ text?: string } | undefined>; list(t: string): Promise<unknown[]> } };

test("back up, reset, restore the downloaded file with Replace, and the data is back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // seed a journal entry the backup must carry
  await page.evaluate(async () => {
    const { adapter } = (window as unknown as { __rt: Rt }).__rt;
    const at = new Date().toISOString();
    await adapter.put("journal", { id: "j:2026-12-01", date: "2026-12-01", text: "Remember this day", createdAt: at, updatedAt: at });
  });
  const categoryCount = await page.evaluate(async () => (await (window as unknown as { __rt: Rt }).__rt.adapter.list("categories")).length);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("tab", { name: "Data" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Back up now" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^realistic-tracker-backup-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const backupPath = await download.path();

  // reset: needs the word RESET, then lands back on onboarding
  await page.getByRole("button", { name: "Reset everything…" }).click();
  await page.getByLabel(/Type RESET to confirm/).fill("RESET");
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByRole("heading", { name: "Choose a starting point" })).toBeVisible();

  // restore from the last onboarding step
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Restore from a backup instead" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Backup file").setInputFiles(backupPath);
  await dialog.getByLabel(/Replace/).check();
  await expect(dialog.getByRole("row", { name: /Journal/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Apply" }).click();

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  const restored = await page.evaluate(async () => {
    const { adapter } = (window as unknown as { __rt: Rt }).__rt;
    return { journal: (await adapter.get("journal", "j:2026-12-01"))?.text, categories: (await adapter.list("categories")).length };
  });
  expect(restored).toEqual({ journal: "Remember this day", categories: categoryCount });
});
